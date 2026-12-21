// Fail-closed gate for the local Docker demo stack (dev/local-stack.ts). Every condition must hold; anything else refuses to start.
// Local means: development mode, a plain-HTTP localhost origin, and MongoDB/ClickHouse addressed by loopback or by a single-label
// Compose service name (never a dotted, SRV or cloud host), in a database whose name marks it as this stack's.
const localHost = (host: string) => host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || /^[a-z][a-z0-9-]{0,62}$/.test(host);

export function stackRefusals(env: Record<string, string | undefined>, inContainer: boolean): string[] {
  const refusals: string[] = [];
  if (env.MYPRAYER_DEMO_MODE !== 'local-stack') refusals.push('MYPRAYER_DEMO_MODE must be exactly "local-stack"');
  if (env.MYPRAYER_ENVIRONMENT !== 'development') refusals.push('MYPRAYER_ENVIRONMENT must be "development"');
  if (env.NODE_ENV === 'production') refusals.push('NODE_ENV must not be "production"');
  for (const name of ['PHOTO_PROVIDER_ORIGIN', 'PHOTO_PROVIDER_TOKEN', 'PHOTO_REFERENCE_DIR', 'STAFF_CREDENTIAL_HMAC_KEY', 'MYPRAYER_DEV_SHARED_LOGIN']) {
    if (env[name]) refusals.push(name + ' is set; the local stack uses its own fixtures');
  }
  for (const name of ['K_SERVICE', 'GOOGLE_CLOUD_PROJECT', 'GCLOUD_PROJECT', 'GCE_METADATA_HOST', 'KUBERNETES_SERVICE_HOST', 'AWS_EXECUTION_ENV', 'ECS_CONTAINER_METADATA_URI']) {
    if (env[name]) refusals.push(name + ' indicates a cloud deployment');
  }
  // The Red Team stack (dev/red-team/stack.ts) is reached through a local TLS proxy so the real sign-in flow (HTTPS camera link) runs unchanged.
  const redTeamTls = env.MYPRAYER_REDTEAM === '1' && env.PORTAL_ORIGIN === 'https://localhost:8232';
  if (env.PORTAL_ORIGIN && !redTeamTls && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(env.PORTAL_ORIGIN)) refusals.push('PORTAL_ORIGIN must be a plain-HTTP localhost origin');
  const port = Number(env.PORT ?? 8090);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) refusals.push('PORT must be 1024-65535');
  const listen = env.MYPRAYER_LISTEN_HOST ?? '127.0.0.1';
  if (!['127.0.0.1', 'localhost', '::1'].includes(listen) && !(listen === '0.0.0.0' && inContainer)) refusals.push('MYPRAYER_LISTEN_HOST must be loopback (0.0.0.0 only inside a container, published on 127.0.0.1)');
  const password = env.DEMO_PASSWORD ?? '';
  if (password.length < 16) refusals.push('DEMO_PASSWORD must be set (16+ characters; the launcher generates one)');
  const uri = env.MONGODB_URI ?? '';
  if (!uri) refusals.push('MONGODB_URI is required');
  else if (!uri.startsWith('mongodb://')) refusals.push('MONGODB_URI must be a plain mongodb:// URI (no SRV or cloud hosts)');
  else {
    const hosts = uri.slice('mongodb://'.length).replace(/^[^@/]*@/, '').split(/[/?]/)[0].split(',');
    if (!hosts.length || hosts.some(h => !localHost(h.replace(/:\d+$/, '')))) refusals.push('MONGODB_URI hosts must be loopback or a Compose service name');
  }
  if (!/^myprayer_local_[a-z0-9_]{1,40}$/.test(env.MONGODB_DB ?? '')) refusals.push('MONGODB_DB must start with "myprayer_local_"');
  try {
    const ch = new URL(env.CLICKHOUSE_URL ?? '');
    if (ch.protocol !== 'http:' || !localHost(ch.hostname)) refusals.push('CLICKHOUSE_URL must be plain HTTP to loopback or a Compose service name');
    if (!env.CLICKHOUSE_USER) refusals.push('CLICKHOUSE_USER is required');
  } catch { refusals.push('CLICKHOUSE_URL is required'); }
  return refusals;
}
