import assert from 'node:assert/strict';
import { execFileSync, execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { martDdl } from '../src/clickhouse.ts';

const release = join(import.meta.dirname, '..', '..', 'deploy', 'release');
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

test('the DDL embedded in host-setup.sh is the DDL the application ships', () => {
  const text = readFileSync(join(release, 'host-setup.sh'), 'utf8');
  const embedded = text.split('# MART_DDL_BEGIN\n')[1]!.split('# MART_DDL_END')[0]!;
  assert.equal(norm(embedded), norm(martDdl));
});

// A real HTTPS server signed by a throwaway CA stands in for the private ClickHouse; the SAME check script remote-deploy.sh runs inside the candidate runs here.
const dir = mkdtempSync(join(tmpdir(), 'mart-tls-'));
const sh = (cmd: string) => execFileSync('bash', ['-ec', cmd], { cwd: dir, stdio: 'pipe' });
function ca(name: string) { sh(`openssl genrsa -out ${name}.key 2048 2>/dev/null; openssl req -x509 -new -key ${name}.key -sha256 -days 2 -subj "/CN=${name}" -out ${name}.crt`); }
function leaf(name: string, signer: string, san: string) {
  sh(`openssl genrsa -out ${name}.key 2048 2>/dev/null; openssl req -new -key ${name}.key -subj "/CN=${name}" -out ${name}.csr; printf 'subjectAltName=${san}\\nextendedKeyUsage=serverAuth\\n' > ${name}.ext; openssl x509 -req -in ${name}.csr -CA ${signer}.crt -CAkey ${signer}.key -CAcreateserial -days 2 -sha256 -extfile ${name}.ext -out ${name}.crt 2>/dev/null`);
}
ca('goodca'); ca('otherca'); leaf('good', 'goodca', 'DNS:localhost'); leaf('wrongname', 'goodca', 'DNS:some-other-host'); leaf('foreign', 'otherca', 'DNS:localhost');

// Sourcing remote-deploy.sh for the check script must be free of deployment side effects and must work unprivileged with no live directories. The fixture runs it with
// a scrubbed environment, scratch paths that do not exist, no PORTAL_ORIGIN, and recording stubs for every command that could touch a host. Any call is a failure.
const livePaths = ['/var/lib/myprayer', '/etc/myprayer', '/etc/nginx/myprayer-upstream.conf'];
const existedBefore = livePaths.map(path => existsSync(path));
const stubs = join(dir, 'stubs'), calls = join(dir, 'calls.log'); mkdirSync(stubs); writeFileSync(calls, '');
for (const name of ['mkdir', 'docker', 'nginx', 'curl', 'chown', 'chmod', 'install', 'sudo', 'tee', 'rm', 'cp', 'mv', 'touch', 'systemctl', 'sleep']) {
  writeFileSync(join(stubs, name), `#!/bin/sh\necho "${name} $*" >> "${calls}"\nexit 99\n`, { mode: 0o755 });
}
const absent = (name: string) => join(dir, 'absent', name);
const sourceEnv = { PATH: stubs + ':' + dirname(process.execPath) + ':/usr/bin:/bin', HOME: dir, REMOTE_DEPLOY_SOURCE_ONLY: '1',
  STATE_DIR: absent('state'), UPSTREAM_FILE: absent('upstream.conf'), ENV_FILE: absent('runtime.env'), ENROLLMENTS: absent('enrollments'), CA_FILE: absent('ca.crt') };
const script = execFileSync('bash', ['-c', `source ${JSON.stringify(join(release, 'remote-deploy.sh'))}; mart_check_js`], { encoding: 'utf8', env: sourceEnv });
test('sourcing remote-deploy.sh has no deployment side effects: no command run, no directory made, no variable required, caller options untouched', () => {
  assert.match(script, /mart_url_not_https/);
  assert.equal(readFileSync(calls, 'utf8'), '', 'no host command was invoked while sourcing');
  for (const path of ['state', 'upstream.conf', 'runtime.env', 'enrollments', 'ca.crt']) assert.ok(!existsSync(absent(path)), path + ' must not be created');
  assert.deepEqual(livePaths.map(path => existsSync(path)), existedBefore, 'no live host directory appeared');
  const options = execFileSync('bash', ['-c', `source ${JSON.stringify(join(release, 'remote-deploy.sh'))}; case $- in *e*) echo errexit;; *) echo plain;; esac`], { encoding: 'utf8', env: sourceEnv }).trim();
  assert.equal(options, 'plain', 'the caller shell keeps its own options');
  const executed = spawnSync('bash', [join(release, 'remote-deploy.sh'), 'deploy', '/nonexistent.tar', 'sha'], { encoding: 'utf8', env: { ...sourceEnv, REMOTE_DEPLOY_SOURCE_ONLY: '' } });
  assert.notEqual(executed.status, 0); assert.match(executed.stderr, /PORTAL_ORIGIN required/, 'executing still demands PORTAL_ORIGIN before doing anything');
  assert.equal(readFileSync(calls, 'utf8'), '', 'a refused execution still touched nothing'); assert.ok(!existsSync(absent('state')));
});
const checkFile = join(dir, 'check.mjs'); writeFileSync(checkFile, script);

async function withServer(cert: string, fn: (port: number) => Promise<void>) {
  const server = createServer({ key: readFileSync(join(dir, `${cert}.key`)), cert: readFileSync(join(dir, `${cert}.crt`)) }, (req, res) => {
    const ok = req.headers.authorization === 'Basic ' + Buffer.from('myprayer_app:right-password').toString('base64');
    const q = new URL(req.url ?? '/', 'https://x').searchParams.get('query') ?? '';
    if (!ok) { res.writeHead(401).end('Code: 516 auth failed'); return; }
    if (!q.includes('myprayer_audit_events')) { res.writeHead(404).end('unknown table'); return; }
    res.writeHead(200).end('42\n');
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  try { await fn((server.address() as AddressInfo).port); } finally { server.close(); }
}
function check(url: string, extra: Record<string, string>, password = 'right-password') {
  const env: Record<string, string> = { PATH: process.env.PATH ?? '', CLICKHOUSE_URL: url, CLICKHOUSE_USER: 'myprayer_app', CLICKHOUSE_PASSWORD: password, ...extra };
  return new Promise<{ status: number | null; out: string; err: string }>(resolve => {
    execFile(process.execPath, [checkFile], { env, encoding: 'utf8' }, (error, stdout, stderr) => resolve({ status: error ? (typeof error.code === 'number' ? error.code : -1) : 0, out: stdout.trim(), err: stderr.trim() }));
  });
}

test('the mart check passes only with a trusted CA, a matching name, the right login and the table', async () => {
  await withServer('good', async port => {
    const url = `https://localhost:${port}`; const ca = { NODE_EXTRA_CA_CERTS: join(dir, 'goodca.crt') };
    const good = await check(url, ca); assert.deepEqual([good.status, good.out], [0, '42']);
    const noCa = await check(url, {}); assert.equal(noCa.status, 5); assert.match(noCa.err, /mart_unreachable_(UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT)/);
    const wrongCa = await check(url, { NODE_EXTRA_CA_CERTS: join(dir, 'otherca.crt') }); assert.equal(wrongCa.status, 5);
    const bad = await check(url, ca, 'wrong'); assert.equal(bad.status, 4); assert.equal(bad.err, 'mart_query_failed_401'); assert.ok(!/wrong/.test(bad.err + bad.out));
    const viaIp = await check(`https://127.0.0.1:${port}`, ca); assert.equal(viaIp.status, 5);   // SAN is DNS:localhost only, so an IP must not validate
    const http = await check(`http://localhost:${port}`, ca); assert.deepEqual([http.status, http.err], [3, 'mart_url_not_https']);
    const insecure = await check(url, { NODE_TLS_REJECT_UNAUTHORIZED: '0' }); assert.equal(insecure.status, 0, 'documents why readiness() forbids this variable');
  });
  await withServer('wrongname', async port => { const r = await check(`https://localhost:${port}`, { NODE_EXTRA_CA_CERTS: join(dir, 'goodca.crt') }); assert.equal(r.status, 5); assert.match(r.err, /ERR_TLS_CERT_ALTNAME_INVALID/); });
  await withServer('foreign', async port => { const r = await check(`https://localhost:${port}`, { NODE_EXTRA_CA_CERTS: join(dir, 'goodca.crt') }); assert.equal(r.status, 5); });
});

test('the application never relaxes certificate validation itself', () => {
  for (const f of ['clickhouse.ts', 'main.ts', 'reconcile-mart.ts']) {
    const text = readFileSync(join(import.meta.dirname, '..', 'src', f), 'utf8');
    assert.ok(!/rejectUnauthorized|NODE_TLS_REJECT_UNAUTHORIZED/.test(text), `${f} must not disable TLS verification`);
  }
});

// The ClickHouse request code of the Docker harness (sql_js in test-private-clickhouse.sh), run for real against a local HTTPS server with a long, multi-row answer.
test('the harness request returns the full untouched body when asked, and folds and cuts it otherwise', async () => {
  const js = execFileSync('bash', ['-c', `eval "$(sed -n '/^sql_js()/,/^}/p' ${JSON.stringify(join(release, 'test-private-clickhouse.sh'))})"; sql_js`], { encoding: 'utf8' });
  assert.match(js, /process\.env\.F === '1'/);
  const jsFile = join(dir, 'sql.mjs'); writeFileSync(jsFile, js);
  const rows = Array.from({ length: 12 }, (_, i) => `GRANT SELECT ON default.table_${i} TO myprayer_app`).join('\n') + '\n';
  assert.ok(rows.length > 400, 'the fixture answer is longer than the default cut');
  let seen: { auth?: string; body: string } | undefined;
  const server = createServer({ key: readFileSync(join(dir, 'good.key')), cert: readFileSync(join(dir, 'good.crt')) }, (req, res) => {
    let body = ''; req.on('data', c => { body += c; }); req.on('end', () => { seen = { auth: req.headers.authorization, body }; res.writeHead(200).end(rows); });
  });
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  const port = (server.address() as AddressInfo).port;
  const run = (full: boolean) => new Promise<string>((resolve, reject) => execFile(process.execPath, [jsFile], { encoding: 'utf8', env: { PATH: process.env.PATH ?? '', NODE_EXTRA_CA_CERTS: join(dir, 'goodca.crt'), H: 'localhost', PORT: String(port), U: 'u', P: 'p', S: 'SHOW GRANTS FOR u', F: full ? '1' : '0' } },
    (error, stdout, stderr) => error ? reject(new Error(stderr)) : resolve(stdout)));
  try {
    const full = await run(true);
    assert.equal(full, '200 ' + rows + '\n', 'full mode: status, one space, the body exactly as sent (newlines kept, nothing cut), then console.log newline');
    assert.equal((full.match(/GRANT /g) ?? []).length, 12, 'every grant row is present');
    assert.equal(seen?.body, 'SHOW GRANTS FOR u'); assert.equal(seen?.auth, 'Basic ' + Buffer.from('u:p').toString('base64'));
    const folded = (await run(false)).trimEnd();
    assert.ok(!folded.includes('\n') && folded.length <= 204, 'default mode folds whitespace and cuts at 200 characters of body');
  } finally { server.close(); }
});
