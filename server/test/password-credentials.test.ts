// Red Team Phase 2 (IA-G2, IA-G3, IA-G4, IA-G10): password policy, lockout, temporary passwords, change and reset.
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPassword } from '../src/password-policy.ts';
import { credentialService, hashStaffPassword, lockPolicy, temporaryPasswordMs } from '../src/credentials.ts';
import type { AuthState, Credential, CredentialStore } from '../src/credentials.ts';

test('password policy: length, common and context passwords, repetition and identity are refused; sentences pass', () => {
  const ctx = { login: 'syn-arjun-hegde', name: 'Arjun Hegde' };
  assert.equal(checkPassword('short', ctx), 'password_length');
  assert.equal(checkPassword('x'.repeat(257), ctx), 'password_length');
  assert.equal(checkPassword('Password!!!!!!!!!!!!', ctx), 'password_common');
  assert.equal(checkPassword('mytemple20262026', ctx), 'password_common');
  assert.equal(checkPassword('aaaaaaaaaaaaaaaa', ctx), 'password_repetitive');
  assert.equal(checkPassword('abcdefghijklmnop', ctx), 'password_repetitive');
  assert.equal(checkPassword('arjunhegde-is-here-1234', ctx), 'password_contains_identity');
  assert.equal(checkPassword('correct horse battery staple', ctx), null);
  assert.equal(checkPassword('Tulsi-leaves on the east wall', ctx), null);
  assert.equal(checkPassword('same old passphrase here', { ...ctx, previous: ['same old passphrase here'] }), 'password_unchanged');
});

function world() {
  let now = new Date('2026-12-21T10:00:00Z');
  const creds = new Map<string, Credential>();
  const states = new Map<string, AuthState>();
  const fault = { update: false, save: false, redeem: false };
  const store: CredentialStore = {
    async find(field, value) { const c = field === 'login' ? creds.get(value) : undefined; return c ? { ...c } : null; },
    async limit() { return true; }, async issue() {}, async consume() { return null; },
    async create(c) { if (creds.has(c.login)) return false; creds.set(c.login, c); return true; },
    // Like the database: reads and writes yield to other requests (a real round trip), writes are compare-and-set.
    async authState(k) { await Promise.resolve(); await Promise.resolve(); const v = states.get(k); return v ? { ...v } : null; },
    async saveAuthState(k, s, expected) { await Promise.resolve(); if (fault.save) return false; const cur = states.get(k); if ((cur?.v ?? undefined) !== expected) return false; if (s) states.set(k, { ...s, v: (expected ?? 0) + 1 }); else states.delete(k); return true; },
    async redeemRecovery(accountId, digest, patch) { await Promise.resolve(); if (fault.redeem) return false; const c = [...creds.values()].find(x => x.accountId === accountId); if (!c?.recoveryDigests?.includes(digest)) return false; c.recoveryDigests = c.recoveryDigests.filter(d => d !== digest); for (const [k, v] of Object.entries(patch)) { if (v === undefined) delete (c as Record<string, unknown>)[k]; else (c as Record<string, unknown>)[k] = v; } return true; },
    async update(accountId, patch, ifMatch) { await Promise.resolve(); if (fault.update) return false; const c = [...creds.values()].find(x => x.accountId === accountId); if (!c) return false; if (ifMatch && Object.entries(ifMatch).some(([k, v]) => (c as Record<string, unknown>)[k] !== v)) return false; for (const [k, v] of Object.entries(patch)) { if (v === undefined) delete (c as Record<string, unknown>)[k]; else (c as Record<string, unknown>)[k] = v; } return true; },
  };
  const svc = credentialService(store, 'k'.repeat(32), false, () => now);
  return { svc, creds, fault, advance: (ms: number) => { now = new Date(now.getTime() + ms); }, states, now: () => now };
}

test('a handed-over password is temporary: it works once for sign-in, lapses after 24 hours and is refused like a wrong one', async () => {
  const w = world();
  assert.equal(await w.svc.register('a1', 'ravi.kumar', 'a long temporary sentence here', 'Ravi Kumar'), true);
  const proof = await w.svc.password('ravi.kumar', 'a long temporary sentence here');
  assert.equal((proof as { temporary?: boolean }).temporary, true);
  w.advance(temporaryPasswordMs + 1000);
  await assert.rejects(w.svc.password('ravi.kumar', 'a long temporary sentence here'), { status: 401, message: 'first_factor_rejected' });
});

test('register refuses a weak temporary password before anything is stored', async () => {
  const w = world();
  await assert.rejects(w.svc.register('a1', 'ravi.kumar', 'Password!!!!!!!!!!!!', 'Ravi Kumar'), { status: 400, message: 'password_common' });
  assert.equal(w.creds.size, 0);
});

test('change replaces the temporary password, checks the new one, and the old one stops working', async () => {
  const w = world();
  await w.svc.register('a1', 'ravi.kumar', 'a long temporary sentence here', 'Ravi Kumar');
  assert.equal(await w.svc.change('a1', 'ravi.kumar', 'Ravi Kumar', 'wrong current password!!', 'my own brand new sentence'), 'password_incorrect');
  assert.equal(await w.svc.change('a1', 'ravi.kumar', 'Ravi Kumar', 'a long temporary sentence here', 'short'), 'password_length');
  assert.equal(await w.svc.change('a1', 'ravi.kumar', 'Ravi Kumar', 'a long temporary sentence here', 'a long temporary sentence here'), 'password_unchanged');
  assert.equal(await w.svc.change('a1', 'ravi.kumar', 'Ravi Kumar', 'a long temporary sentence here', 'my own brand new sentence'), null);
  await assert.rejects(w.svc.password('ravi.kumar', 'a long temporary sentence here'), { status: 401 });
  const proof = await w.svc.password('ravi.kumar', 'my own brand new sentence');
  assert.equal((proof as { temporary?: boolean }).temporary, undefined);
  assert.equal(w.creds.get('ravi.kumar')!.temporaryUntil, undefined);
});

test('lockout: five failures lock the login for 15 minutes, a known and an unknown login answer alike, repeats lock longer, success clears', async () => {
  const w = world();
  await w.svc.register('a1', 'ravi.kumar', 'a long temporary sentence here', 'Ravi Kumar');
  const fail = (login: string) => w.svc.password(login, 'not the password at all').then(() => 'ok', (e: { status: number; message: string }) => e.status + ':' + e.message);
  for (let i = 0; i < lockPolicy.threshold; i++) assert.equal(await fail('ravi.kumar'), '401:first_factor_rejected');
  assert.equal(await fail('ravi.kumar'), '429:retry_later');
  // even the right password is refused while locked
  await assert.rejects(w.svc.password('ravi.kumar', 'a long temporary sentence here'), { status: 429 });
  // an unknown login is throttled in exactly the same way (no enumeration)
  for (let i = 0; i < lockPolicy.threshold; i++) assert.equal(await fail('nobody.here'), '401:first_factor_rejected');
  assert.equal(await fail('nobody.here'), '429:retry_later');
  w.advance(lockPolicy.baseLockMs + 1000);
  assert.equal(await fail('ravi.kumar'), '401:first_factor_rejected');            // lock over, counting again
  for (let i = 0; i < lockPolicy.threshold - 1; i++) await fail('ravi.kumar');
  assert.equal(await fail('ravi.kumar'), '429:retry_later');
  w.advance(lockPolicy.baseLockMs + 1000);                                         // second lock is twice as long: still locked after the base time
  assert.equal(await fail('ravi.kumar'), '429:retry_later');
  w.advance(lockPolicy.baseLockMs);
  await w.svc.password('ravi.kumar', 'a long temporary sentence here');          // success after the lock clears the counters
  assert.equal((await w.svc.lockInfo('ravi.kumar')).lockouts, 0);
});

test('the lock is bounded and failures older than the window do not add up', async () => {
  const w = world();
  await w.svc.register('a1', 'ravi.kumar', 'a long temporary sentence here', 'Ravi Kumar');
  const fail = () => w.svc.password('ravi.kumar', 'nope nope nope nope nope').catch(() => undefined);
  for (let i = 0; i < 4; i++) await fail();
  w.advance(lockPolicy.windowMs + 1000);
  for (let i = 0; i < 4; i++) await fail();                                         // 4 + 4 across two windows: no lock
  await w.svc.password('ravi.kumar', 'a long temporary sentence here');
  for (let round = 0; round < 12; round++) { for (let i = 0; i < lockPolicy.threshold; i++) await fail(); w.advance(lockPolicy.maxLockMs + 1000); }
  const st = [...w.states.values()][0];
  assert.ok(!st || !st.lockedUntil || st.lockedUntil.getTime() - w.now().getTime() <= lockPolicy.maxLockMs);
});

test('an authorised person can hand over a new temporary password: checked, 24 hours, locks cleared', async () => {
  const w = world();
  await w.svc.register('a1', 'ravi.kumar', 'a long temporary sentence here', 'Ravi Kumar');
  await w.svc.change('a1', 'ravi.kumar', 'Ravi Kumar', 'a long temporary sentence here', 'my own brand new sentence');
  for (let i = 0; i < 5; i++) await w.svc.password('ravi.kumar', 'nope nope nope nope nope').catch(() => undefined);
  assert.equal(await w.svc.setTemporary('a1', 'ravi.kumar', 'Ravi Kumar', 'ravi kumar new temp one'), 'password_contains_identity');
  assert.equal(await w.svc.setTemporary('a1', 'ravi.kumar', 'Ravi Kumar', 'banyan tree behind the shrine'), null);
  const proof = await w.svc.password('ravi.kumar', 'banyan tree behind the shrine');
  assert.equal((proof as { temporary?: boolean }).temporary, true);
});

test('hash is salted scrypt and length rule still applies', async () => {
  const a = await hashStaffPassword('a long temporary sentence here'), b = await hashStaffPassword('a long temporary sentence here');
  assert.notEqual(a, b);
  await assert.rejects(hashStaffPassword('short'));
});

test('RT2-SEC-01: concurrent wrong passwords are all counted; the lock engages at the threshold however the requests interleave', async () => {
  const w = world();
  await w.svc.register('a1', 'ravi.kumar', 'a long temporary sentence here', 'Ravi Kumar');
  await Promise.allSettled(Array.from({ length: 5 }, () => w.svc.password('ravi.kumar', 'wrong password number one')));
  await assert.rejects(w.svc.password('ravi.kumar', 'a long temporary sentence here'), { status: 429 });          // locked even with the right password
});

test('RT2-SEC-02: a recovery code and a temporary password can each be used by only one of several concurrent requests', async () => {
  const w = world();
  await w.svc.register('dc', 'girish.bhat', 'a long temporary sentence here', 'Girish Bhat');
  const codes = (await w.svc.issueRecoveryCodes('dc'))!;
  const results = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => w.svc.recoverWithCode('girish.bhat', codes[0], 'Fresh quiet sentence number ' + i + ' here', 'Girish Bhat')));
  assert.equal(results.filter(r => r.status === 'fulfilled' && 'accountId' in (r.value as object)).length, 1);
  // two browsers change the same temporary password at once: one wins, the other is told the current password is wrong
  await w.svc.register('a2', 'lakshmi.gowda', 'another long temporary sentence', 'Lakshmi Gowda');
  const changes = await Promise.all([w.svc.change('a2', 'lakshmi.gowda', 'Lakshmi Gowda', 'another long temporary sentence', 'First chosen sentence here 1'), w.svc.change('a2', 'lakshmi.gowda', 'Lakshmi Gowda', 'another long temporary sentence', 'Second chosen sentence here 2')]);
  assert.deepEqual(changes.filter(x => x === null).length, 1);
  assert.deepEqual(changes.filter(x => x === 'password_incorrect').length, 1);
});

test('a lapsed temporary password cannot be used to change the password either', async () => {
  const w = world();
  await w.svc.register('a3', 'ravi.kumar2', 'a long temporary sentence here', 'Ravi Kumar');
  w.advance(temporaryPasswordMs + 1000);
  assert.equal(await w.svc.change('a3', 'ravi.kumar2', 'Ravi Kumar', 'a long temporary sentence here', 'Fresh quiet sentence number 9 here'), 'password_incorrect');
});

test('RT2-SEC-04: the screening list covers common passwords, and Kannada and other scripts are not rejected for their script', () => {
  assert.equal(checkPassword('films+pic+galeries', {}), 'password_common');
  assert.equal(checkPassword('ದೇವಾಲಯದ ಸೇವಕ ಸುರಕ್ಷಿತ ಪದ', {}), null);
  assert.equal(checkPassword('ಶ್ರೀ ವಿಷ್ಣು ಸರಸ್ವತಿ ದೇವಾಲಯ 2026', { login: 'syn-ravi-kumar', name: 'Ravi Kumar' }), null);
  assert.equal(checkPassword('सुरक्षित मंदिर पासवर्ड वाक्य', {}), null);
});

test('fail closed: when the credential write fails, no success is reported and the old credential stays in force', async () => {
  const w = world();
  await w.svc.register('a1', 'ravi.kumar', 'a long temporary sentence here', 'Ravi Kumar');
  const before = w.creds.get('ravi.kumar')!.passwordHash;
  w.fault.update = true;
  assert.equal(await w.svc.setTemporary('a1', 'ravi.kumar', 'Ravi Kumar', 'a brand new temporary phrase'), 'unavailable');
  assert.equal(await w.svc.issueRecoveryCodes('a1'), null, 'codes are never shown when they could not be stored');
  assert.notEqual(await w.svc.change('a1', 'ravi.kumar', 'Ravi Kumar', 'a long temporary sentence here', 'another long fresh sentence'), null, 'change is not reported as done');
  w.fault.update = false;
  assert.equal(w.creds.get('ravi.kumar')!.passwordHash, before, 'nothing changed');
  await w.svc.password('ravi.kumar', 'a long temporary sentence here');                                   // the old password still works
  await assert.rejects(w.svc.password('ravi.kumar', 'a brand new temporary phrase'), { status: 401 });   // the one that "failed" does not
});

test('fail closed: if a failed sign-in cannot be recorded, the attempt is refused, never waved through', async () => {
  const w = world();
  await w.svc.register('a1', 'ravi.kumar', 'a long temporary sentence here', 'Ravi Kumar');
  w.fault.save = true;                                                                                        // every write of the lock record loses its race
  await assert.rejects(w.svc.password('ravi.kumar', 'wrong guess number one'), { status: 503, message: 'retry_later' });
  w.fault.save = false;
  await w.svc.password('ravi.kumar', 'a long temporary sentence here');                                   // and the account is not damaged
});

test('fail closed: a recovery code whose redemption write fails is refused and is not lost or reusable', async () => {
  const w = world();
  await w.svc.register('a1', 'dc.girish', 'a long temporary sentence here', 'DC');
  const codes = await w.svc.issueRecoveryCodes('a1') as string[];
  w.fault.redeem = true;
  const refused = await w.svc.recoverWithCode('dc.girish', codes[0], 'a very new recovery passphrase').catch(e => e);
  assert.ok(refused instanceof Error || (refused !== null && refused !== undefined && typeof refused !== 'object'), 'refused');
  w.fault.redeem = false;
  assert.equal(w.creds.get('dc.girish')!.recoveryDigests?.length, 8, 'no code was spent');
  assert.ok(await w.svc.recoverWithCode('dc.girish', codes[0], 'a very new recovery passphrase'), 'the same code works once the write succeeds');
  await assert.rejects(w.svc.recoverWithCode('dc.girish', codes[0], 'yet another passphrase here'));          // and only once
});

test('a temporary password cannot be used to sign in again after the change, even when both happen at once', async () => {
  const w = world();
  await w.svc.register('a1', 'ravi.kumar', 'a long temporary sentence here', 'Ravi Kumar');
  const [signIn, change] = await Promise.allSettled([w.svc.password('ravi.kumar', 'a long temporary sentence here'), w.svc.change('a1', 'ravi.kumar', 'Ravi Kumar', 'a long temporary sentence here', 'my own permanent sentence')]);
  assert.equal(change.status, 'fulfilled');
  if (signIn.status === 'fulfilled') assert.equal((signIn.value as { temporary?: boolean }).temporary, true, 'a sign-in that raced the change still carries the temporary flag, so it can only lead to the change page');
  await assert.rejects(w.svc.password('ravi.kumar', 'a long temporary sentence here'), { status: 401 });
  assert.equal((await w.svc.password('ravi.kumar', 'my own permanent sentence') as { temporary?: boolean }).temporary, undefined);
});
