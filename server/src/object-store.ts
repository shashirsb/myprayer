// Private object storage for receipt images. MongoDB keeps only the durable object key; bytes live here. Two backends:
//  - s3ObjectStore: any S3-compatible service (path-style requests, AWS Signature V4, signed with node:crypto over fetch; no SDK).
//    Requests are always authenticated; objects are written without ACLs, so a private bucket stays private. No URLs (public or
//    pre-signed) are produced: the application reads the object and serves it through its own authorized endpoint.
//  - memoryObjectStore: the in-process demo and unit tests.
import { createHash, createHmac } from 'node:crypto';

export interface ObjectStore {
  readonly kind: string;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<{ body: Buffer; contentType: string } | null>;
  delete(key: string): Promise<void>;   // idempotent: deleting a missing key succeeds
  exists(key: string): Promise<boolean>;
}
export class ObjectStoreError extends Error {}
// Keys: opaque, durable, never derived from user input or receipt numbers.
export const keyPattern = /^receipt-images\/v1\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.jpg$/;
// Pre-GCP batch 6 (M06-02): sealed guest identity document pictures (ciphertext only; src/guest-documents.ts).
export const guestDocKeyPattern = /^guest-documents\/v1\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.bin$/;

// Pre-GCP batch 10 (IN-16): institutional publication media files (opaque bytes; the type is kept on the record).
export const institutionalMediaKeyPattern = /^institutional-media\/v1\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.bin$/;
// Photos (re-encoded JPEG) and PDF documents of a heritage ornament (src/heritage-records.ts uploadEvidence).
export const quotationEvidenceKeyPattern = /^quotation-evidence\/v1\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:jpg|pdf)$/;
export const foodEvidenceKeyPattern = /^food-evidence\/v1\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:jpg|pdf)$/;
export const heritageEvidenceKeyPattern = /^heritage-evidence\/v1\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:jpg|pdf)$/;
export function memoryObjectStore(): ObjectStore & { objects: Map<string, { body: Buffer; contentType: string }>; failNext?: (op: string, key: string) => boolean } {
  const objects = new Map<string, { body: Buffer; contentType: string }>();
  const store = {
    kind: 'memory', objects, failNext: undefined as undefined | ((op: string, key: string) => boolean),
    async put(key: string, body: Buffer, contentType: string) {
      if (store.failNext?.('put', key)) throw new ObjectStoreError('object_store_put_failed');
      objects.set(key, { body: Buffer.from(body), contentType });
    },
    async get(key: string) {
      if (store.failNext?.('get', key)) throw new ObjectStoreError('object_store_get_failed');
      const o = objects.get(key); return o ? { body: Buffer.from(o.body), contentType: o.contentType } : null;
    },
    async delete(key: string) {
      if (store.failNext?.('delete', key)) throw new ObjectStoreError('object_store_delete_failed');
      objects.delete(key);
    },
    async exists(key: string) { return objects.has(key); },
  };
  return store;
}

export type S3Config = { endpoint: string; bucket: string; region: string; accessKeyId: string; secretAccessKey: string; allowInsecureHttp?: boolean };
export function s3ConfigFromEnv(env: NodeJS.ProcessEnv, development: boolean): S3Config | undefined {
  const endpoint = env.MYPRAYER_OBJECT_STORE_ENDPOINT;
  if (!endpoint) return undefined;
  const need = (name: string) => { const v = env[name]; if (!v) throw new Error(name + ' is required with MYPRAYER_OBJECT_STORE_ENDPOINT'); return v; };
  return { endpoint, bucket: need('MYPRAYER_OBJECT_STORE_BUCKET'), region: env.MYPRAYER_OBJECT_STORE_REGION ?? 'us-east-1',
    accessKeyId: need('MYPRAYER_OBJECT_STORE_ACCESS_KEY_ID'), secretAccessKey: need('MYPRAYER_OBJECT_STORE_SECRET_ACCESS_KEY'),
    // Plain HTTP only for a loopback development store.
    allowInsecureHttp: development && env.MYPRAYER_OBJECT_STORE_ALLOW_INSECURE_HTTP === 'development-only' };
}

const sha256hex = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest();
const encodeKey = (key: string) => key.split('/').map(part => encodeURIComponent(part).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())).join('/');

export function s3ObjectStore(config: S3Config, request: typeof fetch = fetch, clock: () => Date = () => new Date()): ObjectStore & { ensureBucket(): Promise<void>; anonymousStatus(key: string): Promise<number> } {
  const base = new URL(config.endpoint);
  if (base.protocol !== 'https:' && !(config.allowInsecureHttp && base.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname))) {
    throw new Error('Object store endpoint must use HTTPS (plain HTTP only for a loopback development store)');
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(config.bucket)) throw new Error('Invalid object store bucket name');
  async function send(method: string, key: string | null, body?: Buffer, headers: Record<string, string> = {}) {
    const path = '/' + config.bucket + (key === null ? '' : '/' + encodeKey(key));
    const url = new URL(path, base);
    const now = clock();
    const amzDate = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const day = amzDate.slice(0, 8);
    const payloadHash = sha256hex(body ?? '');
    const all: Record<string, string> = { ...headers, host: url.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
    const names = Object.keys(all).map(n => n.toLowerCase()).sort();
    const lower = Object.fromEntries(Object.entries(all).map(([k, v]) => [k.toLowerCase(), v.trim()]));
    const canonical = [method, path.split('/').map(p => p).join('/'), '', names.map(n => n + ':' + lower[n]).join('\n') + '\n', names.join(';'), payloadHash].join('\n');
    const scope = `${day}/${config.region}/s3/aws4_request`;
    const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256hex(canonical)].join('\n');
    const signingKey = hmac(hmac(hmac(hmac('AWS4' + config.secretAccessKey, day), config.region), 's3'), 'aws4_request');
    const signature = createHmac('sha256', signingKey).update(toSign).digest('hex');
    const authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`;
    const { host: _host, ...sent } = lower;
    void _host;
    try {
      return await request(url, { method, headers: { ...sent, authorization }, body: body ? new Uint8Array(body) : undefined, redirect: 'error', signal: AbortSignal.timeout(15000) });
    } catch {
      // The error never includes the request (it would carry the signature) or any object content.
      throw new ObjectStoreError('object_store_unreachable');
    }
  }
  const check = (key: string) => { if (!keyPattern.test(key) && !guestDocKeyPattern.test(key) && !institutionalMediaKeyPattern.test(key) && !heritageEvidenceKeyPattern.test(key) && !foodEvidenceKeyPattern.test(key) && !quotationEvidenceKeyPattern.test(key)) throw new ObjectStoreError('object_key_invalid'); };
  return {
    kind: 's3',
    async put(key, body, contentType) {
      check(key);
      const r = await send('PUT', key, body, { 'content-type': contentType, 'content-length': String(body.length) });
      await r.arrayBuffer().catch(() => undefined);
      if (r.status !== 200) throw new ObjectStoreError('object_store_put_failed_' + r.status);
    },
    async get(key) {
      check(key);
      const r = await send('GET', key);
      if (r.status === 404) { await r.arrayBuffer().catch(() => undefined); return null; }
      if (r.status !== 200) { await r.arrayBuffer().catch(() => undefined); throw new ObjectStoreError('object_store_get_failed_' + r.status); }
      return { body: Buffer.from(await r.arrayBuffer()), contentType: r.headers.get('content-type') ?? 'application/octet-stream' };
    },
    async delete(key) {
      check(key);
      const r = await send('DELETE', key);
      await r.arrayBuffer().catch(() => undefined);
      if (r.status !== 204 && r.status !== 200 && r.status !== 404) throw new ObjectStoreError('object_store_delete_failed_' + r.status);
    },
    async exists(key) {
      check(key);
      const r = await send('HEAD', key);
      await r.arrayBuffer().catch(() => undefined);
      if (r.status === 200) return true;
      if (r.status === 404) return false;
      throw new ObjectStoreError('object_store_head_failed_' + r.status);
    },
    // Development setup: create the bucket if missing (private: no policy, no ACL).
    async ensureBucket() {
      const head = await send('HEAD', null);
      await head.arrayBuffer().catch(() => undefined);
      if (head.status === 200) return;
      const made = await send('PUT', null);
      await made.arrayBuffer().catch(() => undefined);
      if (made.status !== 200) throw new ObjectStoreError('object_store_bucket_failed_' + made.status);
    },
    // Privacy check: an unauthenticated read of an object (expected 403).
    async anonymousStatus(key) {
      check(key);
      const r = await request(new URL('/' + config.bucket + '/' + encodeKey(key), base), { method: 'GET', redirect: 'error' });
      await r.arrayBuffer().catch(() => undefined);
      return r.status;
    },
  };
}
