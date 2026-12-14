// In-memory local UI demo. Use the same request handler and login flows as the acceptance tests.
import { Readable } from 'node:stream';
import { execFile } from 'node:child_process';
import { createDemo, startDemo, demoLogin, demoApprover, demoCatalogueReviewer, demoRegistryOperator, demoRegistryApprover } from './demo.ts';
import { currentSubmission } from '../src/offerings.ts';
import { localDay } from '../src/ticketing.ts';

export async function preview(live = false) {
  const env = { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development',
    MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_FUNDS_SEED: 'local', MYPRAYER_DEMO_STORES_SEED: 'local' };
  for (const module of ['ASSETS','ESTATE','GRIEVANCES','RITUALS','GOVERNANCE','OVERSIGHT','FESTIVAL','TENDERS','AMENITIES','HERITAGE']) {
    env['MYPRAYER_DEMO_' + module + '_SEED'] = 'local';
  }
  env.MYPRAYER_DEMO_INSTITUTIONS = 'local';
  const demo = live ? await startDemo(env, Number(process.env.PORT ?? 8090)) : await createDemo(env, 'http://localhost:' + (process.env.PORT ?? 8090));
  const { server, origin, password } = demo;
  const request = (url, cookie = '', data) => new Promise((resolve, reject) => {
    const req = Object.assign(Readable.from(data ? [Buffer.from(JSON.stringify(data))] : []), {
      url, method: data ? 'POST' : 'GET', headers: { cookie, origin, 'content-type': 'application/json' },
    });
    let status, session;
    server.emit('request', req, {
      writeHead(code, headers) {
        status = code;
        const cookies = headers['set-cookie'];
        if (Array.isArray(cookies)) session = cookies.find(c => c.startsWith('__Host-myp_session=') && !c.includes('Max-Age=0;'))?.split(';')[0];
      },
      end(content) {
        if (status >= 400) return reject(new Error(url + ' returned ' + status + ' ' + String(content).slice(0,100)));
        resolve({ cookie: session, text: String(content) });
      },
    });
  });
  async function signIn(assignment, login = demoLogin) {
    const auth = await request('/v1/dev/sign-in', '', { login, password });
    return (await request('/v1/assignment', auth.cookie, { assignment })).cookie;
  }
  const temple = demo.registryStore.temples.get('syn-temple-a');
  demo.registryStore.temples.set(temple.id, { ...temple, name: 'Lotus' });
  const operator = await signIn('registry-operator@syn-state', demoRegistryOperator);
  const approver = await signIn('registry-approver@syn-state@syn-dist-1', demoRegistryApprover);
  const { change } = JSON.parse((await request('/v1/registry/changes', operator, {
    temple: temple.id, state: 'active', seva: 'on', darshan: 'on', reason: 'Enable the local catalogue preview.',
  })).text);
  await request('/v1/registry/changes/approve', approver, { change, reason: 'Enable synthetic offerings.' });
  const officer = await signIn('executive-officer@temple-a');
  const reviewer = await signIn('appointed-administrator@temple-a', demoApprover);
  const { item, drawerUrl } = JSON.parse((await request('/v1/ticketing/items', officer, { name: 'Lotus Archana', kind: 'seva' })).text);
  const ministry = await signIn('catalogue-reviewer@syn-state@syn-dist-1', demoCatalogueReviewer);
  await request('/v1/catalogue/offerings/submit', officer, { item: item.id, reason: 'Review Lotus Archana for the public catalogue.' });
  const submission = currentSubmission(demo.ticketingStore.items.get(item.id));
  await request('/v1/catalogue/offerings/review', ministry, { item: item.id, decision: 'approve', submission, reason: 'Approved for the synthetic catalogue.' });
  const now = Date.now();
  const proposal = async (amount, day, reason) => JSON.parse((await request('/v1/ticketing/tariffs', officer, {
    item: item.id, amount, effectiveOn: localDay(new Date(now + day * 86400000)), reason,
  })).text).tariff;
  const current = await proposal('500.00', 0, 'Test the Lotus administrator’s ₹500 inclusive approval limit for Archana.');
  await request('/v1/ticketing/tariffs/approve', reviewer, { tariff: current.id, reason: 'Approve the ₹500 Lotus Archana tariff at the appointed limit.' });
  await request('/v1/ticketing/slots', officer, { item: item.id, date: localDay(new Date(now + 86400000)), start: '09:00', end: '10:00', capacity: '50' });
  // A slot still open today, so the counter has something to sell whenever the preview starts (until 23:30 IST).
  const ist = new Date(now + 330 * 60000), minutes = ist.getUTCHours() * 60 + ist.getUTCMinutes();
  const start = Math.ceil((minutes + 1) / 5) * 5, hhmm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  if (start <= 23 * 60 + 30) await request('/v1/ticketing/slots', officer, { item: item.id, date: localDay(new Date(now)), start: hhmm(start), end: '23:59', capacity: '50' }).catch(() => undefined);
  await proposal('501.00', 1, 'Lotus Archana pilot. Verify the ₹500 per-ticket approval limit.');
  return { demo, request, signIn, officer, reviewer, drawerUrl };
}
if (import.meta.main) {
  try {
    const { demo, drawerUrl } = await preview(true);
    const url = demo.origin + '/staff/sign-in';
    console.log('MyPrayer • synthetic data only\n' + url + '\nTest username: ' + demoLogin + '\nTest password: ' + demo.password);
    console.log('Choose Executive officer, Lotus.\n' + demo.origin + drawerUrl + '\nKeep this window open. Press Ctrl+C to stop.');
    if (process.platform === 'darwin') execFile('/usr/bin/open', [url], error => { if (error) console.error(error.message); });
  } catch (error) { console.error(error.message); process.exit(1); }
}
