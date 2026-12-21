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
  // Wrong credentials are refused by the store itself (tenant-scoped access is the application's job; the bucket is private and keyed by random ids).
  const wrong = s3ObjectStore({ endpoint: 'http://127.0.0.1:8333', bucket: 'redteam-local', region: 'us-east-1', accessKeyId: 'red-team-local-access-key', secretAccessKey: 'not-the-secret', allowInsecureHttp: true });
  say('S6 a client with wrong credentials cannot read the object', await wrong.get(key).then(g => !g, () => true));
  // History is preserved: a replacement is a NEW key (keys are random ids and never reused), so the earlier attachment is still readable and unchanged.
  const key2 = key.replace('c0de', 'c0df'), body2 = Buffer.from('red-team-canary-replacement-' + 'y'.repeat(1000));
  await store.put(key2, body2, 'image/jpeg'); const first = await store.get(key), second = await store.get(key2);
  say('S7 a second attachment does not disturb the first (history kept), content types preserved', !!first && first.body.equals(body) && !!second && second.body.equals(body2) && first.contentType === 'image/jpeg' && second.contentType === 'image/jpeg');
  await store.delete(key2); say('S8 a deleted object is gone and deleting again is harmless', !await store.exists(key2) && await store.delete(key2).then(() => true, () => false));
  say('S9 the key shape is validated before anything is written (no path tricks)', await store.put('receipt-images/v1/../../etc/passwd', body, 'image/jpeg').then(() => false, () => true));
} else if (mode === 'get') {
  const got = await store.get(key); say('S4 the object written before the restart is still there', !!got && got.body.equals(body));
} else if (mode === 'delete') { await store.delete(key); say('S5 canary deleted (idempotent)', !await store.exists(key)); await store.delete(key); }
