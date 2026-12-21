import { createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Db } from 'mongodb';
import { MongoServerError } from 'mongodb';
import { AccessError } from './access.ts';
import type { Entry, PrimaryProof } from './access.ts';

const derive = promisify(scrypt);
const otpLifetime = 180000;
// phone is the registered E.164 number used only for OTP delivery; phoneDigest = HMAC(phone) is the lookup key for phone + OTP.
type Credential = { accountId: string; login: string; passwordHash?: string; demoOtpPhone?: string; phone?: string; phoneDigest?: string };
type Otp = { id: string; accountId: string; digest: string; expiresAt: Date; entry?: Entry };
// SMS/voice delivery belongs to Identity & Access. No provider is integrated yet: without one, real OTP requests fail closed.
export interface OtpDelivery { send(phone: string, code: string): Promise<void> }
const e164 = /^\+[1-9][0-9]{7,14}$/;
export interface CredentialStore {
  find(field: 'login' | 'demoOtpPhone' | 'phoneDigest', value: string): Promise<Credential | null>;
  limit(key: string, now: Date, maximum: number): Promise<boolean>;
  issue(otp: Otp): Promise<void>;
  consume(id: string, digest: string, now: Date): Promise<Otp | null>;
  // Add a staff member: stores a new login. False when the login is taken. Absent => adding staff is unavailable.
  create?(credential: Credential): Promise<boolean>;
}

export async function hashStaffPassword(password: string) {
  if (password.length < 15 || password.length > 256) throw new Error('Password length must be 15 to 256 characters');
  const salt = randomBytes(16);
  return salt.toString('hex') + ':' + (await derive(password, salt, 64) as Buffer).toString('hex');
}

export async function passwordMatches(password: string, stored: string | undefined) {
  const valid = typeof stored === 'string' && /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(stored);
  const [salt, hash] = (valid ? stored! : '0'.repeat(32) + ':' + '0'.repeat(128)).split(':');
  const actual = await derive(password, Buffer.from(salt, 'hex'), 64) as Buffer;
  return timingSafeEqual(actual, Buffer.from(hash, 'hex')) && valid;
}

export function credentialService(store: CredentialStore, key: string, development: boolean, clock = () => new Date(), delivery?: OtpDelivery) {
  const hmac = (value: string) => createHmac('sha256', key).update(value).digest('hex');
  async function throttle(label: string, maximum: number) {
    if (!await store.limit(hmac(label), clock(), maximum)) throw new AccessError(429, 'retry_later');
  }
  function proof(accountId: string, method: PrimaryProof['method']): PrimaryProof {
    return {accountId, method, receipt: 'myp-' + randomBytes(32).toString('base64url'), authenticatedAt: clock()};
  }
  return {
    async password(login: string, password: string) {
      login = login.trim().toLowerCase();
      await throttle('password:all', 100);
      await throttle('password:' + login, 5);
      const staff = await store.find('login', login);
      if (!await passwordMatches(password, staff?.passwordHash) || !staff) throw new AccessError(401, 'first_factor_rejected');
      return { ...proof(staff.accountId, 'password'), entry: 'username-password' as Entry };
    },
    otpAvailable: () => !!delivery || development,
    async requestOtp(target: { login?: string; phone?: string }) {
      const phone = target.phone?.trim();
      const login = target.login?.trim().toLowerCase();
      if (!!phone === !!login) throw new AccessError(400, 'login_or_phone_required');
      // Numbers in this reserved demo namespace never leave MyPrayer.
      if (phone && /^demo-[0-9]{6}$/.test(phone)) {
        if (!development) throw new AccessError(404, 'not_found');
        await throttle('otp:send:' + phone, 3);
        const staff = await store.find('demoOtpPhone', phone);
        const id = randomBytes(24).toString('base64url');
        if (!staff) return { id };
        const demoCode = randomInt(0, 1000000).toString().padStart(6, '0');
        await store.issue({ id, accountId: staff.accountId, digest: hmac(id + ':' + demoCode), expiresAt: new Date(clock().getTime() + otpLifetime), entry: 'phone-otp' });
        return { id, demoCode };
      }
      if (phone && !e164.test(phone)) throw new AccessError(400, 'phone_format_invalid');
      if (!delivery) throw new AccessError(503, 'otp_delivery_unavailable');
      await throttle('otp:send:all', 200);
      await throttle('otp:send:' + (phone ?? 'login:' + login), 3);
      const staff = phone ? await store.find('phoneDigest', hmac('phone:' + phone)) : await store.find('login', login!);
      const id = randomBytes(24).toString('base64url');
      // Uniform response whether or not the account exists, so requests cannot enumerate staff.
      if (!staff?.phone) return { id };
      const code = randomInt(0, 1000000).toString().padStart(6, '0');
      await store.issue({ id, accountId: staff.accountId, digest: hmac(id + ':' + code), expiresAt: new Date(clock().getTime() + otpLifetime), entry: phone ? 'phone-otp' : 'username-otp' });
      await delivery.send(staff.phone, code).catch(() => { console.error('otp_delivery_failed'); });
      return { id };
    },
    async verifyOtp(id: string, code: string) {
      if (!delivery && !development) throw new AccessError(404, 'not_found');
      if (!/^[A-Za-z0-9_-]{32}$/.test(id) || !/^\d{6}$/.test(code)) throw new AccessError(401, 'first_factor_rejected');
      await throttle('otp:verify:' + id, 5);
      const verified = await store.consume(id, hmac(id + ':' + code), clock());
      if (!verified) throw new AccessError(401, 'first_factor_rejected');
      return { ...proof(verified.accountId, 'otp'), entry: verified.entry ?? 'phone-otp' };
    },
    // Add a staff member: the temporary password the adding officer hands over privately. Same length rule as every staff password.
    canRegister: () => !!store.create,
    async register(accountId: string, login: string, password: string) {
      if (!store.create) return false;
      if (await store.find('login', login)) return false;
      return store.create({ accountId, login, passwordHash: await hashStaffPassword(password) });
    },
  };
}

export async function mongoCredentials(db: Db): Promise<CredentialStore> {
  const credentials = db.collection<Credential>('staff_credentials');
  const codes = db.collection<Otp>('staff_demo_otp');
  const limits = db.collection<{ _id: string; count: number; expiresAt: Date }>('staff_auth_limits');
  await Promise.all([
    credentials.createIndex({login:1}, {unique:true}),
    credentials.createIndex({demoOtpPhone:1}, {unique:true,sparse:true}),
    credentials.createIndex({phoneDigest:1}, {unique:true,sparse:true}),
    codes.createIndex({id:1}, {unique:true}),
    codes.createIndex({expiresAt:1}, {expireAfterSeconds:0}),
    limits.createIndex({expiresAt:1}, {expireAfterSeconds:0}),
  ]);
  return {
    find: (field, value) => credentials.findOne({[field]:value}),
    async limit(key, now, maximum) {
      const minute = Math.floor(now.getTime() / 60000);
      const _id = key + ':' + minute;
      // Two requests can race to create the first counter for a minute: the loser retries against the existing document
      // instead of being treated as rate-limited.
      for (let attempt = 0; attempt < 4; attempt++) {
        try {
          return !!await limits.findOneAndUpdate(
            {_id, count: {$lt:maximum}},
            {$inc:{count:1}, $setOnInsert:{expiresAt:new Date((minute+2)*60000)}},
            {upsert:true, returnDocument:'after'},
          );
        } catch (error) {
          if (!(error instanceof MongoServerError && error.code === 11000)) throw error;
          const existing = await limits.findOne({_id});
          if (existing && existing.count >= maximum) return false;
        }
      }
      return false;
    },
    async issue(otp) { await codes.insertOne(otp); },
    consume: (id, digest, now) => codes.findOneAndDelete({id,digest,expiresAt:{$gt:now}}),
    async create(credential) {
      try { await credentials.insertOne({ ...credential }); return true; }
      catch (error) { if (error instanceof MongoServerError && error.code === 11000) return false; throw error; }
    },
  };
}
