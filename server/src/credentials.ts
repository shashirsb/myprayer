import { createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { Db } from 'mongodb';
import { MongoServerError } from 'mongodb';
import { AccessError } from './access.ts';
import type { Entry, PrimaryProof } from './access.ts';
import { checkPassword } from './password-policy.ts';
import type { PasswordRefusal } from './password-policy.ts';

const derive = promisify(scrypt);
const otpLifetime = 180000;
const recoveryAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// phone is the registered E.164 number used only for OTP delivery; phoneDigest = HMAC(phone) is the lookup key for phone + OTP.
// temporaryUntil: a password handed over by an officer is single use and lapses after 24 hours (IA-G3); the person must replace it at first sign-in.
// recoveryDigests: single-use recovery codes (hashed) for the one account nobody above can reset (the sole District Commissioner).
export type Credential = { accountId: string; login: string; passwordHash?: string; demoOtpPhone?: string; phone?: string; phoneDigest?: string;
  temporaryUntil?: Date; passwordChangedAt?: Date; recoveryDigests?: string[] };
// Sign-in failure state per login (known or not, so the answer never says whether an account exists).
export type AuthState = { count: number; windowStart: Date; lockedUntil?: Date; lockouts: number; lastLockout?: Date; v?: number };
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
  // IA-G2/G3: persistent lockout state and credential changes. Optional so simple stores (tests, fixtures) keep working; the service then keeps state in memory.
  authState?(key: string): Promise<AuthState | null>;
  // saveAuthState is a compare-and-set: `expected` is the version read with the state (undefined when there was none). False when another request got there first.
  saveAuthState?(key: string, state: AuthState | null, expected?: number): Promise<boolean>;
  // `ifMatch` makes the change conditional on the stored values still being what the caller read (a concurrent change makes it return false).
  update?(accountId: string, patch: Partial<Credential>, ifMatch?: Partial<Credential>): Promise<boolean>;
  // Uses one recovery code and sets the new password in ONE atomic step; false when the code was already used.
  redeemRecovery?(accountId: string, digest: string, patch: Partial<Credential>): Promise<boolean>;
}
// Sign-in policy (provisional, red-team/DEPARTMENTAL-DECISIONS.md SE-1): 5 failures within 15 minutes lock the login for 15 minutes; each repeat
// lockout (within a day of the last) doubles the lock, up to 4 hours. A temporary password lasts 24 hours.
export const lockPolicy = { threshold: 5, windowMs: 15 * 60000, baseLockMs: 15 * 60000, maxLockMs: 4 * 3600000, memoryMs: 24 * 3600000 };
export const temporaryPasswordMs = 24 * 3600000;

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
  const memoryState = new Map<string, AuthState>();
  const getState = async (k: string) => store.authState ? store.authState(k) : memoryState.get(k) ?? null;
  const putState = async (k: string, st: AuthState | null, expected?: number): Promise<boolean> => {
    if (store.saveAuthState) return store.saveAuthState(k, st, expected);
    const current = memoryState.get(k);
    if ((current?.v ?? undefined) !== expected) return false;
    if (st) memoryState.set(k, { ...st, v: (expected ?? 0) + 1 }); else memoryState.delete(k);
    return true;
  };
  const stateKey = (login: string) => 'signin:' + hmac('login:' + login);
  // Lock check first, failure recording after: both run for unknown logins too, so a locked login and an unknown one answer alike.
  async function assertNotLocked(login: string) {
    const st = await getState(stateKey(login));
    if (st?.lockedUntil && st.lockedUntil > clock()) throw new AccessError(429, 'retry_later');
  }
  // Failures are counted with compare-and-set and a retry, so concurrent wrong passwords (several browsers, several server processes) cannot overwrite
  // each other's counter: five concurrent failures always reach the threshold.
  async function recordFailure(login: string) {
    const k = stateKey(login);
    for (let attempt = 0; attempt < 12; attempt++) {
      const now = clock();
      const read = await getState(k);
      let st: AuthState = read ? { ...read } : { count: 0, windowStart: now, lockouts: 0 };
      if (now.getTime() - st.windowStart.getTime() > lockPolicy.windowMs) st = { ...st, count: 0, windowStart: now };
      if (st.lastLockout && now.getTime() - st.lastLockout.getTime() > lockPolicy.memoryMs) st = { ...st, lockouts: 0 };
      st.count += 1;
      if (st.count >= lockPolicy.threshold) {
        const ms = Math.min(lockPolicy.maxLockMs, lockPolicy.baseLockMs * 2 ** st.lockouts);
        st = { count: 0, windowStart: now, lockouts: st.lockouts + 1, lastLockout: now, lockedUntil: new Date(now.getTime() + ms) };
      }
      delete st.v;
      if (await putState(k, st, read?.v)) return st;
    }
    // Could not win the race 12 times in a row: fail closed by locking the login for the base period. The lock itself must be recorded: when even
    // that write cannot be made, the sign-in attempt is refused outright (the caller never treats an unrecorded failure as harmless).
    for (let attempt = 0; attempt < 5; attempt++) {
      const now = clock();
      const read = await getState(k);
      if (await putState(k, { count: 0, windowStart: now, lockouts: (read?.lockouts ?? 0) + 1, lastLockout: now, lockedUntil: new Date(now.getTime() + lockPolicy.baseLockMs) }, read?.v)) return null;
    }
    throw new AccessError(503, 'retry_later');
  }
  const clearFailures = async (login: string) => { const k = stateKey(login); await putState(k, null, (await getState(k))?.v); };
  function proof(accountId: string, method: PrimaryProof['method']): PrimaryProof {
    return {accountId, method, receipt: 'myp-' + randomBytes(32).toString('base64url'), authenticatedAt: clock()};
  }
  return {
    async password(login: string, password: string) {
      login = login.trim().toLowerCase();
      // Backstop against floods across all logins (a high ceiling so one script cannot shut every sign-in); the per-login lock below is the real control.
      await throttle('password:all', 1200);
      await assertNotLocked(login);
      const staff = await store.find('login', login);
      const matches = await passwordMatches(password, staff?.passwordHash) && !!staff;
      // A temporary password that has lapsed is refused exactly like a wrong one.
      const lapsed = !!staff?.temporaryUntil && new Date(staff.temporaryUntil) <= clock();
      if (!matches || lapsed) { await recordFailure(login); throw new AccessError(401, 'first_factor_rejected'); }
      await clearFailures(login);
      return { ...proof(staff!.accountId, 'password'), entry: 'username-password' as Entry, ...(staff!.temporaryUntil ? { temporary: true } : {}) };
    },
    // Replace the password after proving the current one (first sign-in replaces the temporary one). Returns the refusal reason or null.
    async change(accountId: string, login: string, name: string | undefined, current: string, next: string): Promise<PasswordRefusal | 'password_incorrect' | 'unavailable' | null> {
      if (!store.update) return 'unavailable';
      login = login.trim().toLowerCase();
      await assertNotLocked(login);
      const staff = await store.find('login', login);
      const lapsed = !!staff?.temporaryUntil && new Date(staff.temporaryUntil) <= clock();
      if (!staff || staff.accountId !== accountId || lapsed || !await passwordMatches(current, staff.passwordHash)) { await recordFailure(login); return 'password_incorrect'; }
      const refusal = checkPassword(next, { login, name, previous: [current] });
      if (refusal) return refusal;
      // Conditional on the password still being the one just checked: of two concurrent changes (two browsers using the same temporary password) only one wins.
      if (!await store.update(accountId, { passwordHash: await hashStaffPassword(next), temporaryUntil: undefined, passwordChangedAt: clock() }, { passwordHash: staff.passwordHash })) return 'password_incorrect';
      await clearFailures(login);
      return null;
    },
    // An authorised person hands over a new temporary password (recovery by hierarchy); it lapses in 24 hours and must be replaced at first sign-in.
    async setTemporary(accountId: string, login: string, name: string | undefined, password: string): Promise<PasswordRefusal | 'unavailable' | null> {
      if (!store.update) return 'unavailable';
      const refusal = checkPassword(password, { login, name });
      if (refusal) return refusal;
      // The new password is reported as handed over only when the credential really changed; otherwise the old password stays in force.
      if (!await store.update(accountId, { passwordHash: await hashStaffPassword(password), temporaryUntil: new Date(clock().getTime() + temporaryPasswordMs) })) return 'unavailable';
      await clearFailures(login.trim().toLowerCase());
      return null;
    },
    // Recovery for the one account nobody above can reset (the sole District Commissioner): eight single-use codes, shown once, stored only as digests.
    async issueRecoveryCodes(accountId: string, count = 8): Promise<string[] | null> {
      if (!store.update) return null;
      const codes = Array.from({ length: count }, () => Array.from({ length: 16 }, () => recoveryAlphabet[randomInt(recoveryAlphabet.length)]).join(''));
      // Codes are shown only when they were stored: a failed write must never leave the person holding codes that do not work.
      if (!await store.update(accountId, { recoveryDigests: codes.map(c => hmac('recovery:' + accountId + ':' + c)) })) return null;
      return codes;
    },
    // Uses one code to choose a new password (same checks). Throttled like sign-in; unknown logins and wrong codes answer alike. Returns the account id on success.
    async recoverWithCode(login: string, code: string, next: string, name?: string): Promise<{ accountId: string } | { refusal: PasswordRefusal }> {
      login = login.trim().toLowerCase();
      await throttle('password:all', 1200);
      await assertNotLocked(login);
      const staff = await store.find('login', login);
      const digest = hmac('recovery:' + (staff?.accountId ?? '-') + ':' + code.replace(/[\s-]/g, '').toUpperCase());
      const valid = !!staff && !!store.update && !!staff.recoveryDigests?.includes(digest);
      if (!valid) { await recordFailure(login); throw new AccessError(401, 'first_factor_rejected'); }
      const refusal = checkPassword(next, { login, name });
      if (refusal) return { refusal };
      const patch = { passwordHash: await hashStaffPassword(next), temporaryUntil: undefined, passwordChangedAt: clock() };
      // Using the code and setting the password are one atomic step: two requests with the same code cannot both succeed.
      const done = store.redeemRecovery ? await store.redeemRecovery(staff!.accountId, digest, patch)
        : await store.update!(staff!.accountId, { ...patch, recoveryDigests: staff!.recoveryDigests!.filter(d => d !== digest) }, { passwordHash: staff!.passwordHash });
      if (!done) { await recordFailure(login); throw new AccessError(401, 'first_factor_rejected'); }
      await clearFailures(login);
      return { accountId: staff!.accountId };
    },
    // Fresh authentication for a privileged change: the signed-in person types their own password again. Counts toward lockout like a sign-in.
    async confirm(login: string, password: string) {
      login = login.trim().toLowerCase();
      await assertNotLocked(login);
      const staff = await store.find('login', login);
      if (!await passwordMatches(password, staff?.passwordHash) || !staff) { await recordFailure(login); throw new AccessError(403, 'fresh_authentication_failed'); }
      await clearFailures(login);
    },
    // Lock state for the security report (never a password or a hash).
    async lockInfo(login: string) { const st = await getState(stateKey(login.trim().toLowerCase())); return { locked: !!st?.lockedUntil && st.lockedUntil > clock(), until: st?.lockedUntil, lockouts: st?.lockouts ?? 0 }; },
    async unlock(login: string) { await clearFailures(login.trim().toLowerCase()); },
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
    async register(accountId: string, login: string, password: string, name?: string) {
      if (!store.create) return false;
      if (await store.find('login', login)) return false;
      const refusal = checkPassword(password, { login, name });
      if (refusal) throw new AccessError(400, refusal);
      return store.create({ accountId, login, passwordHash: await hashStaffPassword(password), temporaryUntil: new Date(clock().getTime() + temporaryPasswordMs) });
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
    async authState(key) { const d = await limits.findOne({ _id: key }) as unknown as { state?: AuthState; v?: number } | null; return d?.state ? { ...d.state, v: d.v ?? 0 } : null; },
    async saveAuthState(key, state, expected) {
      const col = limits as unknown as { deleteOne(f: object): Promise<{ deletedCount: number }>; insertOne(d: object): Promise<unknown>; updateOne(f: object, u: object): Promise<{ matchedCount: number }> };
      if (!state) { const gone = await col.deleteOne(expected === undefined ? { _id: key } : { _id: key, v: expected }); return expected === undefined || gone.deletedCount === 1; }
      const expiresAt = new Date(Date.now() + 48 * 3600000);
      if (expected === undefined) {
        try { await col.insertOne({ _id: key, count: 0, v: 1, state, expiresAt }); return true; }
        catch (error) { if (error instanceof MongoServerError && error.code === 11000) return false; throw error; }
      }
      return (await col.updateOne({ _id: key, v: expected }, { $set: { state, v: expected + 1, expiresAt } })).matchedCount === 1;
    },
    async update(accountId, patch, ifMatch) {
      const $set: Record<string, unknown> = {}, $unset: Record<string, ''> = {};
      for (const [k, v] of Object.entries(patch)) { if (v === undefined) $unset[k] = ''; else $set[k] = v; }
      const r = await credentials.updateOne({ accountId, ...(ifMatch ?? {}) } as never, { ...(Object.keys($set).length ? { $set } : {}), ...(Object.keys($unset).length ? { $unset } : {}) } as never);
      return r.matchedCount === 1;
    },
    async redeemRecovery(accountId, digest, patch) {
      const $set: Record<string, unknown> = {}, $unset: Record<string, ''> = {};
      for (const [k, v] of Object.entries(patch)) { if (v === undefined) $unset[k] = ''; else $set[k] = v; }
      const r = await credentials.updateOne({ accountId, recoveryDigests: digest } as never, { $pull: { recoveryDigests: digest }, ...(Object.keys($set).length ? { $set } : {}), ...(Object.keys($unset).length ? { $unset } : {}) } as never);
      return r.matchedCount === 1;
    },
    async issue(otp) { await codes.insertOne(otp); },
    consume: (id, digest, now) => codes.findOneAndDelete({id,digest,expiresAt:{$gt:now}}),
    async create(credential) {
      try { await credentials.insertOne({ ...credential }); return true; }
      catch (error) { if (error instanceof MongoServerError && error.code === 11000) return false; throw error; }
    },
  };
}
