// Red Team stack: the local stack (dev/local-stack.ts) with the Golden DC as its only seed. Refuses anything that is not the dedicated
// Red Team ports and database, so it can never reach the laptop stack (9443, myprayer_laptop) or a deployed system.
import { startLocalStack } from '../local-stack.ts';
import { goldenDc, seedGoldenDc } from './golden-dc.ts';

export function redTeamRefusals(env: Record<string, string | undefined>): string[] {
  const r: string[] = [];
  if (env.MYPRAYER_REDTEAM !== '1') r.push('MYPRAYER_REDTEAM must be 1');
  if (env.MONGODB_DB !== 'myprayer_local_redteam') r.push('MONGODB_DB must be myprayer_local_redteam');
  if (!/^mongodb:\/\/127\.0\.0\.1:27117\//.test(env.MONGODB_URI ?? '')) r.push('MONGODB_URI must be mongodb://127.0.0.1:27117/...');
  if (!/^http:\/\/127\.0\.0\.1:8223\/?$/.test(env.CLICKHOUSE_URL ?? '')) r.push('CLICKHOUSE_URL must be http://127.0.0.1:8223');
  if (env.PORT !== '8231') r.push('PORT must be 8231');
  if (env.PORTAL_ORIGIN !== 'https://localhost:8232') r.push('PORTAL_ORIGIN must be https://localhost:8232 (the local TLS proxy in front of port 8231)');
  if (env.MYPRAYER_OBJECT_STORE_ENDPOINT && env.MYPRAYER_OBJECT_STORE_ENDPOINT !== 'http://127.0.0.1:8333') r.push('MYPRAYER_OBJECT_STORE_ENDPOINT must be unset or the local object store http://127.0.0.1:8333');
  for (const name of ['RAZORPAY_KEY_ID', 'SMTP_URL', 'SMS_PROVIDER_URL']) if (env[name]) r.push(name + ' must be unset');
  return r;
}

if (import.meta.main) {
  const refusals = redTeamRefusals(process.env);
  if (refusals.length) { console.error('Red Team stack refused: ' + refusals.join('; ')); process.exit(1); }
  startLocalStack({ ...process.env, MYPRAYER_DEMO_FORWARDER: process.env.MYPRAYER_DEMO_FORWARDER ?? 'on' }, seedGoldenDc).then(({ origin, seeded }) => {
    console.log(JSON.stringify({ event: 'redteam_stack_ready', origin, seeded, login: goldenDc.login }));
    console.log('RED TEAM STACK: one synthetic District Commissioner, no temples. Sign in at ' + origin + '/staff/sign-in');
  }, error => { console.error(String(error instanceof Error ? error.message : error)); process.exitCode = 1; });
}
