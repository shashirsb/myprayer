// Checks the Red Team stack's local object store with the application's own S3 client (src/object-store.ts).
//   node dev/red-team/s3-check.mjs put     writes a small canary object (a receipt-image key) and reads it back, and confirms anonymous reads are refused
//   node dev/red-team/s3-check.mjs get     after a stop/start: the canary written earlier is still there (the store keeps its data until reset.sh)
//   node dev/red-team/s3-check.mjs delete  removes the canary
// Exit 0 on success. Reads the connection settings the stack's start.sh uses (loopback only).
import { s3ObjectStore } from '../../src/object-store.ts';
const store = s3ObjectStore({ endpoint: 'http://127.0.0.1:8333', bucket: 'redteam-local', region: 'us-east-1', accessKeyId: 'red-team-local-access-key',
  secretAccessKey: 'red-team-local-secret-synthetic-only', allowInsecureHttp: true });
const key = 'receipt-images/v1/00000000-0000-4000-8000-00000000c0de.jpg', body = Buffer.from('red-team-canary-' + 'x'.repeat(2000));
const mode = process.argv[2] ?? 'put';
const say = (name, ok, detail = '') => { console.log(ok ? 'PASS' : 'FAIL', name, detail); if (!ok) process.exitCode = 1; };
if (mode === 'put') {
  await store.ensureBucket(); await store.put(key, body, 'image/jpeg');
  const got = await store.get(key); say('S1 object written and read back with the application\'s S3 client', !!got && got.body.equals(body) && got.contentType === 'image/jpeg');
  say('S2 an anonymous read is refused', [401, 403].includes(await store.anonymousStatus(key)), String(await store.anonymousStatus(key)));
  say('S3 exists() is true and a missing key is false', await store.exists(key) && !await store.exists(key.replace('c0de', 'dead')));
} else if (mode === 'get') {
  const got = await store.get(key); say('S4 the object written before the restart is still there', !!got && got.body.equals(body));
} else if (mode === 'delete') { await store.delete(key); say('S5 canary deleted (idempotent)', !await store.exists(key)); await store.delete(key); }
