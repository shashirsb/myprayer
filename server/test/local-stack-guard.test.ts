import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stackRefusals } from '../dev/local-stack-guard.ts';

const ok = {
  MYPRAYER_DEMO_MODE: 'local-stack', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: '8090',
  PORTAL_ORIGIN: 'http://localhost:8090', MYPRAYER_LISTEN_HOST: '0.0.0.0', DEMO_PASSWORD: 'Local-0123456789abcdef',
  MONGODB_URI: 'mongodb://myprayer:secret@mongo:27017/?directConnection=true&authSource=admin', MONGODB_DB: 'myprayer_local_demo',
  CLICKHOUSE_URL: 'http://clickhouse:8123/', CLICKHOUSE_USER: 'myprayer',
};

test('local stack guard: the Compose configuration starts; each unsafe setting refuses', () => {
  assert.deepEqual(stackRefusals(ok, true), []);
  assert.deepEqual(stackRefusals({ ...ok, MYPRAYER_LISTEN_HOST: '127.0.0.1', MONGODB_URI: 'mongodb://127.0.0.1:27017/?replicaSet=rs0', CLICKHOUSE_URL: 'http://127.0.0.1:18123/' }, false), []);
  const refused = (patch: Record<string, string | undefined>, inContainer = true) => stackRefusals({ ...ok, ...patch }, inContainer).length > 0;
  assert.ok(refused({ MYPRAYER_DEMO_MODE: 'local' }));
  assert.ok(refused({ MYPRAYER_ENVIRONMENT: 'production' }));
  assert.ok(refused({ NODE_ENV: 'production' }));
  assert.ok(refused({ MONGODB_URI: 'mongodb+srv://user:pw@cluster0.example.mongodb.net/' }));
  assert.ok(refused({ MONGODB_URI: 'mongodb://db.example.com:27017/' }));
  assert.ok(refused({ MONGODB_URI: 'mongodb://mongo:27017,10.0.0.5:27017/' }));
  assert.ok(refused({ MONGODB_DB: 'myprayer' }));
  assert.ok(refused({ CLICKHOUSE_URL: 'https://abc.clickhouse.cloud:8443/' }));
  assert.ok(refused({ CLICKHOUSE_URL: 'http://ch.internal.example:8123/' }));
  assert.ok(refused({ PORTAL_ORIGIN: 'https://portal.example.org' }));
  assert.ok(refused({ MYPRAYER_LISTEN_HOST: '0.0.0.0' }, false));
  assert.ok(refused({ DEMO_PASSWORD: 'short' }));
  assert.ok(refused({ STAFF_CREDENTIAL_HMAC_KEY: 'x'.repeat(40) }));
  assert.ok(refused({ K_SERVICE: 'svc' }));
});
