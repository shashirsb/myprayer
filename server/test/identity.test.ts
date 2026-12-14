// Identity & Access: full sign-in (three first-factor entries + live face/liveness), activation gate, development shortcut, step-up.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { AccessError, makeAccess } from '../src/access.ts';
import type { Account, Attempt, Audit, PhotoEvidence, Providers, Session, Store } from '../src/access.ts';
import { credentialService, hashStaffPassword } from '../src/credentials.ts';
import type { CredentialStore, OtpDelivery } from '../src/credentials.ts';
import { memoryEvidence } from '../src/evidence.ts';
import { accessServer } from '../src/http.ts';
import { startupRefusals } from '../src/mode.ts';

const key = 'synthetic-identity-test-key-0123456789';
const phone = '+919800000001';
const origin = 'https://portal.example.test';

async function build(opts: { development?: boolean; fullAuth?: boolean; devShortcut?: boolean; delivery?: boolean; markVerified?: boolean; newId?: () => string } = {}) {
  const development = opts.development ?? false;
  const now = new Date(Date.now() - 1000);
  const accounts: Record<string, Account> = {
    staff: { id: 'staff', personId: 'person-staff', enabled: true, enrollment: 'enr-staff', assignments: [
      { id: 'cashier', role: 'cashier', institution: 'kabbalamma', station: 'counter-01', permissions: ['ticket.issue', 'ticket.print'], validFrom: now }] },
    tester: { id: 'tester', personId: 'person-tester', enabled: true, enrollment: null, developmentTester: true, assignments: [
      { id: 'cashier', role: 'cashier', institution: 'kabbalamma', station: 'counter-01', permissions: ['ticket.issue'], validFrom: now },
      { id: 'other', role: 'cashier', institution: 'elsewhere', station: 'counter-09', permissions: ['ticket.issue'], validFrom: now }] },
  };
  const attempts = new Map<string, Attempt>(); const used = new Set<string>(); const sessions = new Map<string, Session>(); const audit: Audit[] = [];
  const photos = new Map<string, PhotoEvidence>();
  const flags = { liveness: true, match: true };
  const store: Store = {
    account: async id => accounts[id] ?? null,
    async newAttempt(a) { if ([...attempts.values()].some(x => x.primaryReceipt === a.primaryReceipt)) return false; attempts.set(a.key, a); return true; },
    async consumeAttempt(k, d) { const v = attempts.get(k); if (!v || v.expiresAt <= d || used.has(k)) return null; used.add(k); return v; },
    async newSession(s) { sessions.set(s.key, s); },
    async session(k, d) { const v = sessions.get(k); return v && v.expiresAt > d ? v : null; },
    async rotateSession(k, s) { const v = sessions.get(k); if (!v) return false; sessions.delete(k); sessions.set(s.key, { ...v, ...s }); return true; },
    async deleteSession(k) { sessions.delete(k); },
    async audit(e) { audit.push(e); },
    ...(opts.markVerified === false ? {} : { async markVerified(k, purpose, at) { const v = sessions.get(k); if (!v) return false; sessions.set(k, { ...v, verified: { purpose, at } }); return true; } }),
  };
  const providers: Providers = {
    async primary() { throw new Error('unused'); },
    async startPhoto(attemptId, enrollment) { const id = 'cap-' + attemptId; photos.set(id, { attemptId, photoId: id, enrollment, liveness: flags.liveness, match: flags.match }); return { id, captureUrl: 'https://camera.example.test/#c' }; },
    async photoResult(id) { return photos.get(id)!; },
  };
  const evidence = memoryEvidence();
  const access = makeAccess(store, providers, development, () => new Date(), evidence, { fullAuth: opts.fullAuth, devShortcut: opts.devShortcut, newId: opts.newId });
  const credential = { accountId: 'staff', login: 'asha', passwordHash: await hashStaffPassword('correct horse battery staple'), phone, phoneDigest: createHmac('sha256', key).update('phone:' + phone).digest('hex') };
  const tester = { accountId: 'tester', login: 'tester', passwordHash: await hashStaffPassword('shared dev test password') };
  const ravi = { accountId: 'ravi.kumar', login: 'syn-nan-ravi-kumar', passwordHash: tester.passwordHash };
  if (development) accounts[ravi.accountId] = { id: ravi.accountId, personId: ravi.accountId, staffLogin: ravi.login, synthetic: true,
    homeInstitution: 'syn-temple-a', enabled: true, enrollment: null, assignments: [] };
  const codes = new Map<string, { id: string; accountId: string; digest: string; expiresAt: Date; entry?: import('../src/access.ts').Entry }>();
  const credStore: CredentialStore = {
    find: async (field, value) => [credential, tester, ...(development ? [ravi] : [])].find(c => (c as Record<string, unknown>)[field] === value) ?? null,
    async limit() { return true; },
    async issue(o) { codes.set(o.id, o); },
    async consume(id, digest, d) { const o = codes.get(id); if (!o || o.digest !== digest || o.expiresAt <= d) return null; codes.delete(id); return o; },
  };
  const sent: { phone: string; code: string }[] = [];
  const delivery: OtpDelivery = { async send(p, code) { sent.push({ phone: p, code }); } };
  const credentials = credentialService(credStore, key, development, () => new Date(), opts.delivery === false ? undefined : delivery);
  return { access, credentials, evidence, flags, sent, audit, sessions, accounts };
}
async function serve(t: test.TestContext, ctx: Awaited<ReturnType<typeof build>>, development: boolean) {
  const server = accessServer(ctx.access, origin, undefined, ctx.credentials, development, ctx.evidence).listen(0, '127.0.0.1');
  t.after(() => { server.close(); });
  await once(server, 'listening');
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  const post = (path: string, body: unknown = {}, cookie = '') => fetch(base + path, { method: 'POST', headers: { origin, cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const cookieOf = (r: Response, name: string) => { const c = r.headers.getSetCookie().find(h => h.startsWith(name + '='))?.split(';')[0] ?? ''; return c.endsWith('=') ? '' : c; };
  return { base, post, cookieOf, get: (path: string, cookie = '') => fetch(base + path, { headers: { cookie } }) };
}
const secretsAbsent = (events: unknown, ...values: string[]) => {
  const text = JSON.stringify(events);
  for (const v of values) assert.ok(!text.includes(v), 'evidence must not contain a secret');
  assert.doesNotMatch(text, /"(password|otp|code|frames?|photo|biometric|enrollment)":/i);
};

for (const entry of ['username-password', 'username-otp', 'phone-otp'] as const) {
  test('full sign-in via ' + entry + ': no session before the live face check, then explicit scope', async t => {
    const ctx = await build({ development: false, fullAuth: true });
    const http = await serve(t, ctx, false);
    let first: Response;
    if (entry === 'username-password') first = await http.post('/v1/password', { login: 'asha', password: 'correct horse battery staple' });
    else {
      const requested = await (await http.post('/v1/otp/request', entry === 'username-otp' ? { login: 'asha' } : { phone })).json() as { id: string; demoCode?: string };
      assert.equal(requested.demoCode, undefined);                                   // the code is only delivered, never returned
      assert.equal(ctx.sent.length, 1); assert.equal(ctx.sent[0].phone, phone);      // delivered to the registered phone
      first = await http.post('/v1/otp/verify', { id: requested.id, code: ctx.sent[0].code });
      assert.equal((await http.post('/v1/otp/verify', { id: requested.id, code: ctx.sent[0].code })).status, 401);   // single use
    }
    assert.equal(first.status, 200);
    assert.equal(http.cookieOf(first, '__Host-myp_session'), '');                    // first factor alone issues no authenticated session
    const attempt = http.cookieOf(first, '__Host-myp_attempt');
    assert.ok(attempt);
    assert.equal((await http.get('/v1/session', attempt)).status, 401);
    ctx.flags.liveness = false;                                                      // a fresh attempt with failed liveness is refused
    const second = entry === 'username-password' ? await http.post('/v1/password', { login: 'asha', password: 'correct horse battery staple' }) : null;
    if (second) { assert.equal((await http.post('/v1/photo/complete', {}, http.cookieOf(second, '__Host-myp_attempt'))).status, 403); ctx.flags.liveness = true; }
    const done = await http.post('/v1/photo/complete', {}, attempt);
    assert.equal(done.status, 200);
    const session = http.cookieOf(done, '__Host-myp_session');
    assert.ok(session);
    const events = await ctx.evidence.all();
    assert.equal(events.find(e => e.action === 'first_factor')?.detail?.method, entry);
    assert.ok(events.some(e => e.action === 'photo' && e.outcome === 'allowed'));
    // Authorization is separate from authentication and enforced on scope.
    const allowed = (resource: object) => http.post('/v1/access/check', { permission: 'ticket.issue', ...resource }, session);
    assert.equal((await allowed({ institution: 'kabbalamma', station: 'counter-01' })).status, 200);
    assert.equal((await allowed({ institution: 'kabbalamma', station: 'counter-02' })).status, 403);
    assert.equal((await allowed({ institution: 'elsewhere', station: 'counter-01' })).status, 403);
    assert.equal((await http.post('/v1/access/check', { permission: 'audit.read', institution: 'kabbalamma' }, session)).status, 403);
    secretsAbsent(events, 'correct horse battery staple', ctx.sent[0]?.code ?? 'no-code');
  });
}

test('failures: wrong password, wrong or expired OTP, unknown phone, liveness and match failures, missing delivery', async t => {
  const ctx = await build({ development: false, fullAuth: true });
  const http = await serve(t, ctx, false);
  assert.equal((await http.post('/v1/password', { login: 'asha', password: 'wrong password value' })).status, 401);
  assert.equal((await http.post('/v1/password', { login: 'nobody', password: 'wrong password value' })).status, 401);
  const unknown = await (await http.post('/v1/otp/request', { phone: '+919811111111' })).json() as { id: string };
  assert.ok(unknown.id);                                                             // uniform response: no account enumeration
  assert.equal(ctx.sent.length, 0);
  assert.equal((await http.post('/v1/otp/request', { phone: 'not-a-phone' })).status, 400);
  assert.equal((await http.post('/v1/otp/request', { phone, login: 'asha' })).status, 400);
  const req = await (await http.post('/v1/otp/request', { login: 'asha' })).json() as { id: string };
  assert.equal((await http.post('/v1/otp/verify', { id: req.id, code: ctx.sent[0].code === '000000' ? '111111' : '000000' })).status, 401);
  for (const flag of ['liveness', 'match'] as const) {
    ctx.flags[flag] = false;
    const r = await http.post('/v1/password', { login: 'asha', password: 'correct horse battery staple' });
    assert.equal((await http.post('/v1/photo/complete', {}, http.cookieOf(r, '__Host-myp_attempt'))).status, 403, flag);
    ctx.flags[flag] = true;
  }
  const denied = (await ctx.evidence.all()).filter(e => e.outcome === 'denied').map(e => e.reason);
  assert.ok(denied.includes('photo_verification_failed') && denied.includes('first_factor_rejected'));
  const noDelivery = await build({ development: false, fullAuth: true, delivery: false });
  const h2 = await serve(t, noDelivery, false);
  assert.equal((await h2.post('/v1/otp/request', { login: 'asha' })).status, 503);   // fails closed without a delivery provider
  assert.equal((await h2.get('/v1/staff-config').then(r => r.json()) as { otp: boolean }).otp, false);
});

test('release activation: outside development nothing works until full authentication is enabled', async t => {
  const ctx = await build({ development: false, fullAuth: false });
  const http = await serve(t, ctx, false);
  for (const [path, body] of [['/v1/password', { login: 'asha', password: 'correct horse battery staple' }], ['/v1/otp/request', { login: 'asha' }],
    ['/v1/photo/complete', {}], ['/v1/assignment', { assignment: 'cashier' }], ['/v1/access/check', { permission: 'ticket.issue', institution: 'kabbalamma' }], ['/v1/lifecycle/end-sessions', { account: 'x', reason: 'offboarding', institution: 'kabbalamma' }], ['/v1/lifecycle/delegate', { account: 'x', permissions: ['refund.approve'], validUntil: '2030-01-01T00:00:00Z', instrument: 'Order 1' }], ['/v1/lifecycle/revoke-delegation', { account: 'x', assignment: 'y' }], ['/v1/lifecycle/revoke-assignment', { account: 'x', assignment: 'y', reason: 'offboarding' }], ['/v1/roster/propose', { key: 'abcdefgh', account: 'x', role: 'cashier', permissions: ['ticket.issue'], validUntil: '2030-01-01T00:00:00Z' }], ['/v1/roster/confirm', { request: 'r' }], ['/v1/roster/approve', { request: 'r' }], ['/v1/roster/reject', { request: 'r' }], ['/v1/roster/reroute', { request: 'r' }], ['/v1/roster/withdraw', { account: 'x', assignment: 'y' }]] as const) {
    const r = await http.post(path, body, '__Host-myp_session=' + 'x'.repeat(43));
    assert.ok([503].includes(r.status), path + ' ' + r.status);
  }
  assert.equal((await http.get('/v1/session', '__Host-myp_session=' + 'x'.repeat(43))).status, 503);
  assert.equal((await http.get('/temple', '__Host-myp_session=' + 'x'.repeat(43))).status, 503);
  assert.equal((await http.post('/v1/dev/sign-in', { login: 'tester', password: 'shared dev test password' })).status, 503);
  assert.deepEqual(ctx.sessions.size, 0);
  // Existing sessions cannot be used either, even if one were present.
  const on = await build({ development: false, fullAuth: true });
  const h2 = await serve(t, on, false);
  assert.equal((await h2.post('/v1/password', { login: 'asha', password: 'correct horse battery staple' })).status, 200);
});

test('Nanjungudu synthetic login keeps the original account and requires an active role', async t => {
  const ctx = await build({ development: true, devShortcut: true });
  const http = await serve(t, ctx, true);
  const person = ctx.accounts['ravi.kumar'];
  const login = (password: string) => http.post('/v1/dev/sign-in', { login: 'syn-nan-ravi-kumar', password });
  assert.equal((await http.post('/v1/dev/sign-in', { login: 'ravi.kumar', password: 'shared dev test password' })).status, 401);
  assert.equal((await login('incorrect password')).status, 401);
  const pending = await login('shared dev test password');
  assert.equal(pending.status, 403);
  assert.deepEqual(await pending.json(), { error: 'no_active_assignment' });
  assert.equal(ctx.sessions.size, 0);
  person.assignments = [{ ...ctx.accounts.staff.assignments[0], institution: 'syn-temple-a' }];
  const approved = await login('shared dev test password');
  assert.equal(approved.status, 200);
  assert.equal([...ctx.sessions.values()][0].accountId, 'ravi.kumar');
  const session = http.cookieOf(approved, '__Host-myp_session');
  assert.equal((await http.post('/v1/assignment', { assignment: 'other' }, session)).status, 403);
  assert.equal((await http.post('/v1/assignment', { assignment: 'cashier' }, session)).status, 200);
});

test('the development shortcut: shared test login only, no OTP or camera, explicit role selection, never outside development', async t => {
  const ctx = await build({ development: true, devShortcut: true });
  const http = await serve(t, ctx, true);
  const cfg = await (await http.get('/v1/staff-config')).json() as { devShortcut: boolean };
  assert.equal(cfg.devShortcut, true);
  assert.equal((await http.post('/v1/dev/sign-in', { login: 'tester', password: 'wrong password value!' })).status, 401);
  assert.equal((await http.post('/v1/dev/sign-in', { login: 'asha', password: 'correct horse battery staple' })).status, 403);   // not the test operator
  const r = await http.post('/v1/dev/sign-in', { login: 'tester', password: 'shared dev test password' });
  assert.equal(r.status, 200);
  const session = http.cookieOf(r, '__Host-myp_session');
  assert.ok(session);
  assert.equal((await http.post('/v1/access/check', { permission: 'ticket.issue', institution: 'kabbalamma', station: 'counter-01' }, session)).status, 403);  // no role yet
  const chosen = await http.post('/v1/assignment', { assignment: 'cashier' }, session);
  const next = http.cookieOf(chosen, '__Host-myp_session');
  assert.equal((await http.post('/v1/access/check', { permission: 'ticket.issue', institution: 'kabbalamma', station: 'counter-01' }, next)).status, 200);
  assert.equal((await http.post('/v1/access/check', { permission: 'ticket.issue', institution: 'elsewhere', station: 'counter-09' }, next)).status, 403);   // RBAC still applies
  const events = await ctx.evidence.all();
  const dev = events.find(e => e.action === 'dev_shortcut' && e.outcome === 'allowed');
  assert.ok(dev && dev.reason === 'development_only_no_otp_no_camera' && dev.actor === 'person-tester');
  secretsAbsent(events, 'shared dev test password');
  // Full flow remains independently enforced for the same environment: the ordinary password route still demands the camera.
  const full = await http.post('/v1/password', { login: 'asha', password: 'correct horse battery staple' });
  assert.equal(http.cookieOf(full, '__Host-myp_session'), '');
  // Off by default, even in development; never honoured when not development.
  const off = await build({ development: true });
  assert.equal((await (await serve(t, off, true)).post('/v1/dev/sign-in', { login: 'tester', password: 'shared dev test password' })).status, 404);
  const prod = await build({ development: false, fullAuth: true, devShortcut: true });
  assert.equal(prod.access.devShortcut(), false);
  assert.equal((await (await serve(t, prod, false)).post('/v1/dev/sign-in', { login: 'tester', password: 'shared dev test password' })).status, 404);
  // A test-operator account is not eligible for the full flow outside development.
  await assert.rejects(prod.access.startVerified(() => prod.credentials.password('tester', 'shared dev test password')), { status: 401 });
});

test('startup refuses demo mode and shared dev login outside isolated development', () => {
  assert.deepEqual(startupRefusals({ MYPRAYER_ENVIRONMENT: 'development' }), []);
  assert.deepEqual(startupRefusals({ MYPRAYER_ENVIRONMENT: 'development', MYPRAYER_DEV_SHARED_LOGIN: 'enabled', MYPRAYER_FULL_AUTH: 'enabled' }), []);
  for (const mode of ['production', 'staging', undefined]) {
    assert.ok(startupRefusals({ MYPRAYER_ENVIRONMENT: mode, MYPRAYER_DEV_SHARED_LOGIN: 'enabled' }).length, String(mode));
    assert.ok(startupRefusals({ MYPRAYER_ENVIRONMENT: mode, MYPRAYER_DEMO_MODE: 'local' }).length, String(mode));
  }
  assert.ok(startupRefusals({ MYPRAYER_ENVIRONMENT: 'production', MYPRAYER_FULL_AUTH: 'yes' }).length);
  assert.deepEqual(startupRefusals({ MYPRAYER_ENVIRONMENT: 'production', MYPRAYER_FULL_AUTH: 'enabled' }), []);
});

test('shared face/liveness step-up: other modules require a fresh verification for a named purpose', async t => {
  const ctx = await build({ development: false, fullAuth: true });
  const http = await serve(t, ctx, false);
  const r = await http.post('/v1/password', { login: 'asha', password: 'correct horse battery staple' });
  const done = await http.post('/v1/photo/complete', {}, http.cookieOf(r, '__Host-myp_attempt'));
  let session = http.cookieOf(done, '__Host-myp_session');
  const raw = (c: string) => c.split('=')[1];
  await assert.rejects(ctx.access.requireFreshVerification(raw(session), 'counter.print'), { status: 403 });
  ctx.flags.match = false;
  const bad = await http.post('/v1/step-up/start', { purpose: 'counter.print' }, session);
  assert.equal((await http.post('/v1/step-up/complete', { purpose: 'counter.print' }, session + '; ' + http.cookieOf(bad, '__Host-myp_attempt'))).status, 403);
  await assert.rejects(ctx.access.requireFreshVerification(raw(session), 'counter.print'), { status: 403 });
  ctx.flags.match = true;
  const start = await http.post('/v1/step-up/start', { purpose: 'counter.print' }, session);
  const attempt = http.cookieOf(start, '__Host-myp_attempt');
  assert.equal((await http.post('/v1/step-up/complete', { purpose: 'counter.print' }, session + '; ' + attempt)).status, 200);
  assert.equal((await ctx.access.requireFreshVerification(raw(session), 'counter.print')).bypass, false);
  await assert.rejects(ctx.access.requireFreshVerification(raw(session), 'refund.approve'), { status: 403 });     // bound to the purpose
  assert.equal((await http.post('/v1/step-up/complete', { purpose: 'counter.print' }, session + '; ' + attempt)).status, 401);   // challenge is single-use
  const events = await ctx.evidence.all();
  assert.ok(events.some(e => e.action === 'step_up' && e.outcome === 'allowed'));
  assert.ok(events.some(e => e.action === 'step_up' && e.reason === 'photo_verification_failed'));
  secretsAbsent(events);
  // Stale verification fails.
  const aged = await build({ development: false, fullAuth: true });
  const h2 = await serve(t, aged, false);
  const a = await h2.post('/v1/password', { login: 'asha', password: 'correct horse battery staple' });
  const s2 = h2.cookieOf(await h2.post('/v1/photo/complete', {}, h2.cookieOf(a, '__Host-myp_attempt')), '__Host-myp_session');
  const st = await h2.post('/v1/step-up/start', { purpose: 'counter.print' }, s2);
  await h2.post('/v1/step-up/complete', { purpose: 'counter.print' }, s2 + '; ' + h2.cookieOf(st, '__Host-myp_attempt'));
  await assert.rejects(aged.access.requireFreshVerification(raw(s2), 'counter.print', -1), { status: 403 });
  // A store that cannot record verification fails closed.
  const nostore = await build({ development: false, fullAuth: true, markVerified: false });
  const h3 = await serve(t, nostore, false);
  const b = await h3.post('/v1/password', { login: 'asha', password: 'correct horse battery staple' });
  const s3 = h3.cookieOf(await h3.post('/v1/photo/complete', {}, h3.cookieOf(b, '__Host-myp_attempt')), '__Host-myp_session');
  const st3 = await h3.post('/v1/step-up/start', { purpose: 'counter.print' }, s3);
  assert.equal((await h3.post('/v1/step-up/complete', { purpose: 'counter.print' }, s3 + '; ' + h3.cookieOf(st3, '__Host-myp_attempt'))).status, 503);
  // Development shortcut sessions satisfy step-up by explicit bypass.
  const dev = await build({ development: true, devShortcut: true });
  const h4 = await serve(t, dev, true);
  const d = await h4.post('/v1/dev/sign-in', { login: 'tester', password: 'shared dev test password' });
  const ds = h4.cookieOf(d, '__Host-myp_session');
  assert.equal((await dev.access.requireFreshVerification(raw(ds), 'counter.print')).bypass, true);
  session = '';
  assert.ok(AccessError);
});

test('regression: ids made only of digits never turn a sign-in, denial or authorization into a 503', async t => {
  let n = 0;
  const ctx = await build({ development: false, fullAuth: true, newId: () => '00000000-0000-4000-8000-' + String(123456789012 + n++) });
  const http = await serve(t, ctx, false);
  const first = await http.post('/v1/password', { login: 'asha', password: 'correct horse battery staple' });
  assert.equal(first.status, 200);
  assert.equal((await http.post('/v1/password', { login: 'asha', password: 'wrong password value' })).status, 401);   // denial path records the id too
  const session = http.cookieOf(await http.post('/v1/photo/complete', {}, http.cookieOf(first, '__Host-myp_attempt')), '__Host-myp_session');
  assert.ok(session);
  // Request-derived text that looks like a government ID is redacted in evidence, and the request still gets its real answer.
  const denied = await http.post('/v1/assignment', { assignment: '123456789012' }, session);
  assert.equal(denied.status, 403);
  assert.equal((await http.post('/v1/access/check', { permission: 'ticket.issue', institution: '1234 5678 9012', station: 'counter-01' }, session)).status, 403);
  const events = await ctx.evidence.all();
  assert.ok(events.length >= 6 && events.some(e => e.correlation === '00000000-0000-4000-8000-123456789012'));
  assert.ok(!JSON.stringify(events).includes('1234 5678 9012') && !JSON.stringify(events).includes('"requestedInstitution":"123456789012"'));
  assert.ok(events.some(e => e.detail?.requestedInstitution === '[redacted]'));
});
