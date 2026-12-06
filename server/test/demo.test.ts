import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { demoRefusals } from '../dev/guard.ts';
import { demoDefaultPassword, demoLogin, demoPerson, demoPhone, startDemo } from '../dev/demo.ts';

const local = { MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development' };
const jpeg = '/9j/' + 'A'.repeat(40);

test('demo mode is opt-in and refuses every deployed or real-data configuration', async () => {
  assert.deepEqual(demoRefusals(local), []);
  assert.deepEqual(demoRefusals({ ...local, PORTAL_ORIGIN: 'http://localhost:8090' }), []);
  const unsafe: Record<string, string>[] = [
    {}, { MYPRAYER_ENVIRONMENT: 'development' }, { MYPRAYER_DEMO_MODE: 'true', MYPRAYER_ENVIRONMENT: 'development' },
    { ...local, MYPRAYER_ENVIRONMENT: 'staging' }, { ...local, MYPRAYER_ENVIRONMENT: 'production' }, { ...local, NODE_ENV: 'production' },
    { ...local, MONGODB_URI: 'mongodb://x' }, { ...local, MONGODB_DB: 'real' }, { ...local, PHOTO_PROVIDER_ORIGIN: 'https://photo.example' },
    { ...local, PHOTO_REFERENCE_DIR: '/run/enrollments' }, { ...local, STAFF_CREDENTIAL_HMAC_KEY: 'k'.repeat(40) },
    { ...local, K_SERVICE: 'myprayer' }, { ...local, GOOGLE_CLOUD_PROJECT: 'p' }, { ...local, KUBERNETES_SERVICE_HOST: '10.0.0.1' },
    { ...local, PORTAL_ORIGIN: 'https://myprayer.example.org' },
  ];
  for (const env of unsafe) {
    assert.ok(demoRefusals(env).length > 0, JSON.stringify(env));
    await assert.rejects(startDemo(env, 0), /Demo mode refused/);
  }
});

test('the production image and entry point cannot reach the demo launcher or fixture verifier', async () => {
  const [dockerfile, ignore, main, release] = await Promise.all([
    readFile(new URL('../Dockerfile', import.meta.url), 'utf8'), readFile(new URL('../.dockerignore', import.meta.url), 'utf8'),
    readFile(new URL('../src/main.ts', import.meta.url), 'utf8'),
    readFile(new URL('../../.github/workflows/backend-release.yml', import.meta.url), 'utf8').catch(() => ''),
  ]);
  assert.doesNotMatch(dockerfile, /COPY\s+(dev|\.)\b/);
  assert.match(ignore, /^dev\/$/m);
  assert.doesNotMatch(main, /dev\/|demo|fixture/i);
  assert.doesNotMatch(release, /MYPRAYER_DEMO_MODE|MYPRAYER_DEV_SHARED_LOGIN|DEMO_PASSWORD/);
});

test('demo operator: password and OTP still need the photo step, then every view needs an explicit assignment', async t => {
  const { server, audit, origin, password } = await startDemo(local, 0);
  t.after(() => { server.close(); });
  assert.equal(password, demoDefaultPassword);
  const post = (path: string, body: object, cookie = '') => fetch(origin + path, { method: 'POST', headers: { 'content-type': 'application/json', origin, cookie }, body: JSON.stringify(body) });
  const get = (path: string, cookie = '') => fetch(origin + path, { headers: { cookie }, redirect: 'manual' });
  const cookieOf = (response: Response, name: string) => response.headers.getSetCookie().find(h => h.startsWith(name + '='))!.split(';')[0];

  assert.equal((await post('/v1/password', { login: demoLogin, password: 'wrong-password-value' })).status, 401);
  async function signIn(method: 'password' | 'otp') {
    let start: Response;
    if (method === 'password') start = await post('/v1/password', { login: demoLogin, password });
    else {
      const otp = await (await post('/v1/otp/request', { phone: demoPhone })).json() as { id: string; demoCode: string };
      start = await post('/v1/otp/verify', { id: otp.id, code: otp.demoCode });
    }
    assert.equal(start.status, 200);
    const attempt = cookieOf(start, '__Host-myp_attempt');
    // No session from the first factor alone, and none without camera frames.
    assert.equal((await get('/v1/session')).status, 401);
    assert.equal((await post('/v1/photo/complete', {}, attempt)).status, 403);
    // The failed attempt is consumed: a fresh first factor is required.
    assert.equal((await post('/v1/photo/complete', { frames: [jpeg, jpeg] }, attempt)).status, 401);
    const fresh = method === 'password' ? await post('/v1/password', { login: demoLogin, password }) : await (async () => {
      const otp = await (await post('/v1/otp/request', { phone: demoPhone })).json() as { id: string; demoCode: string };
      return post('/v1/otp/verify', { id: otp.id, code: otp.demoCode });
    })();
    const done = await post('/v1/photo/complete', { frames: [jpeg, jpeg] }, cookieOf(fresh, '__Host-myp_attempt'));
    assert.equal(done.status, 200);
    assert.equal((await done.json() as { needsAssignment: boolean }).needsAssignment, true);
    return cookieOf(done, '__Host-myp_session');
  }
  const session = await signIn('password');
  await signIn('otp');

  // Before choosing, there is no active assignment and no workspace.
  assert.equal((await (await get('/v1/session', session)).json() as { active: unknown }).active, null);
  assert.equal((await get('/temple', session)).status, 403);
  assert.equal((await get('/ministry', session)).status, 403);
  const profile = await (await get('/v1/session', session)).json() as { assignments: { id: string; workspace: string }[] };
  assert.deepEqual(profile.assignments.map(a => a.id).sort(), ['accounts', 'auditor-state', 'auditor-temple', 'contractor', 'counter', 'device-support', 'gate', 'ministry-district', 'ministry-state', 'temple-executive']);

  const select = async (cookie: string, assignment: string) => {
    const response = await post('/v1/assignment', { assignment }, cookie);
    assert.equal(response.status, 200);
    return cookieOf(response, '__Host-myp_session');
  };
  let current = await select(session, 'ministry-state');
  assert.equal((await get('/ministry', current)).status, 200);
  assert.equal((await get('/temple', current)).status, 403);
  assert.equal((await get('/ministry', session)).status, 401); // old token rotated out
  current = await select(current, 'ministry-district');
  const district = await (await get('/ministry/districts', current)).text();
  assert.match(district, /Kabbalamma Temple \(demo\)/);
  assert.match(district, /Sample Temple B \(demo\)/);
  assert.doesNotMatch(district, /Other District Temple/);
  current = await select(current, 'temple-executive');
  assert.equal((await get('/temple', current)).status, 200);
  assert.equal((await get('/ministry', current)).status, 403);
  current = await select(current, 'counter');
  assert.equal((await post('/v1/access/check', { permission: 'ticket.issue', institution: 'kabbalamma-demo', station: 'counter-demo-01' }, current)).status, 200);
  assert.equal((await post('/v1/access/check', { permission: 'ticket.issue', institution: 'kabbalamma-demo', station: 'counter-demo-02' }, current)).status, 403);
  assert.equal((await post('/v1/access/check', { permission: 'ticket.issue', institution: 'sample-b-demo', station: 'counter-demo-01' }, current)).status, 403);
  assert.equal((await post('/v1/access/check', { permission: 'refund.approve', institution: 'kabbalamma-demo' }, current)).status, 403);
  current = await select(current, 'contractor');
  assert.equal((await post('/v1/access/check', { permission: 'ticket.issue', institution: 'kabbalamma-demo', station: 'counter-demo-01' }, current)).status, 403);
  assert.equal((await post('/v1/assignment', { assignment: 'nonexistent' }, current)).status, 403);

  // Audit keeps the one real actor and names the assignment in force.
  const events = audit.filter(event => event.event === 'authorization' || event.event === 'assignment');
  assert.ok(events.length >= 8);
  assert.ok(events.every(event => event.actor === demoPerson));
  assert.ok(audit.some(event => event.event === 'authorization' && event.outcome === 'allowed' && event.assignmentId === 'counter'));
  assert.doesNotMatch(JSON.stringify(audit), new RegExp(demoDefaultPassword));
});

test('sign-in from another address than the configured origin is refused, and the refusal names the address to open', async t => {
  const { server, origin, password } = await startDemo(local, 0);
  t.after(() => { server.close(); });
  const other = origin.replace('localhost', '127.0.0.1');
  const attempt = (from: string) => fetch(origin + '/v1/dev/sign-in', { method: 'POST', headers: { 'content-type': 'application/json', origin: from }, body: JSON.stringify({ login: demoLogin, password }) });
  for (const from of [other, origin.replace(/:\d+$/, ':8090')]) {
    const refused = await attempt(from);
    assert.equal(refused.status, 403);
    assert.deepEqual(await refused.json(), { error: 'origin_denied', expectedOrigin: origin });
    assert.equal(refused.headers.getSetCookie().length, 0, 'no cookie is set on a refused origin');
  }
  assert.equal((await attempt(origin)).status, 200);
});
