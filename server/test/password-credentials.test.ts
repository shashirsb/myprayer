// Red Team Phase 2 (IA-G2, IA-G3, IA-G4, IA-G10): password policy, lockout, temporary passwords, change and reset.
import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPassword } from '../src/password-policy.ts';
import { credentialService, hashStaffPassword, lockPolicy, temporaryPasswordMs } from '../src/credentials.ts';
import type { AuthState, CredentialStore } from '../src/credentials.ts';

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
  const creds = new Map<string, { accountId: string; login: string; passwordHash?: string; temporaryUntil?: Date }>();
  const states = new Map<string, AuthState>();
  const store: CredentialStore = {
    async find(field, value) { return field === 'login' ? creds.get(value) ?? null : null; },
    async limit() { return true; }, async issue() {}, async consume() { return null; },
    async create(c) { if (creds.has(c.login)) return false; creds.set(c.login, c); return true; },
    async authState(k) { return states.get(k) ?? null; },
    async saveAuthState(k, s) { if (s) states.set(k, s); else states.delete(k); },
    async update(accountId, patch) { const c = [...creds.values()].find(x => x.accountId === accountId); if (!c) return false; for (const [k, v] of Object.entries(patch)) { if (v === undefined) delete (c as Record<string, unknown>)[k]; else (c as Record<string, unknown>)[k] = v; } return true; },
  };
  const svc = credentialService(store, 'k'.repeat(32), false, () => now);
  return { svc, creds, advance: (ms: number) => { now = new Date(now.getTime() + ms); }, states, now: () => now };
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
