// Pictures of every donations and hundi screen, with a synthetic record in each state, for each role at laptop and phone size, on its own
// local demo. Also reports page errors, missing form errors and anything wider than the screen.
// Usage: CHROME_BIN=… OUT=dir node dev/browser/funds-shots.mjs [filter]      (KEEP=1 leaves the demo running until Ctrl-C)
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const port = Number(process.env.UI_PORT ?? 8195), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/funds-shots', only = new RegExp(process.argv[2] ?? '.');
const sizes = [['laptop', 1280, 800], ['phone', 390, 844]].filter(s => !process.env.SIZE || process.env.SIZE === s[0]);
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026', wait = ms => new Promise(r => setTimeout(r, ms));
const demo = spawn('node', ['dev/demo.ts'], { stdio: 'ignore', env: { ...process.env, MYPRAYER_MINISTRY_APPROVALS: 'cascade', MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development',
  PORT: String(port), MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_FUNDS_SEED: 'local' } });
process.on('exit', () => demo.kill());
for (let i = 0; ; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { /* starting */ } if (i > 100 || demo.exitCode !== null) throw new Error('demo did not start'); await wait(250); }

// ---- Sign-in: one session per person, moved from seat to seat. ----
const cookies = new Map();
async function post(path, cookie, body) {
  const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: base, cookie }, body: JSON.stringify(body) });
  const next = (r.headers.getSetCookie?.() ?? []).find(v => v.startsWith('__Host-myp_session=') && !v.includes('Max-Age=0;'))?.split(';')[0];
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(path + ' ' + r.status + ' ' + JSON.stringify(data));
  return { data, cookie: next };
}
async function seat(login, assignment) {
  if (!cookies.has(login)) cookies.set(login, (await post('/v1/dev/sign-in', '', { login, password })).cookie);
  cookies.set(login, (await post('/v1/assignment', cookies.get(login), { assignment })).cookie);
  return cookies.get(login);
}
const A = '@temple-a', people = {
  counter: ['demo', 'donation-counter-worker' + A], cashier: ['demo', 'cashier' + A], hundi: ['demo', 'hundi-counter' + A], accountant: ['demo', 'accountant' + A], officer: ['demo', 'executive-officer' + A], auditor: ['demo', 'auditor' + A],
  reviewer: ['demo-finance-approver', 'finance-approver' + A], admin: ['demo-tariff-approver', 'appointed-administrator' + A], custodian: ['demo-asset-custodian', 'asset-custodian' + A],
  custodian2: ['demo-second-custodian', 'asset-custodian' + A], valuer: ['demo-asset-valuer', 'asset-valuer' + A], operator: ['demo-registry-operator', 'registry-operator@syn-state'], approver: ['demo-registry-approver', 'registry-approver@syn-state@syn-dist-1'],
  other: ['demo', 'donation-counter-worker@temple-b'], mfinance: ['demo', 'ministry-finance-reviewer@state'],
};
let k = 0, current = {};
const as = async (who, path, body) => { const [login, where] = people[who]; if (current[login] !== where) { await seat(login, where); current[login] = where; } return (await post(path, cookies.get(login), body)).data; };
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()), key = p => p + '-key-' + String(++k).padStart(8, '0');

// ---- One record in every state. ----
const give = async (amount, fields = {}) => (await as('counter', '/v1/funds/donations', { requestKey: key('don'), fund: 'general', amount, mode: 'cash', donorKind: 'named', donor: { name: 'Ananya Hegde', phone: '9000012345' }, ...fields })).receipt;
const bank = async (receipts, amount, reference) => (await as('accountant', '/v1/funds/remittances', { reference, kind: 'bank_deposit', depositedOn: today, amount, receipts: receipts.map(r => r.id) })).remittance;
const plain = await give('1001', { fund: 'annadana' }), asked = await give('251'), short = await give('500'), banked = await give('2500'), cert = await give('1100'), cert2 = await give('900'), gone = await give('75');
await as('counter', '/v1/funds/corrections', { receipt: asked.id, action: 'reissue', fund: 'annadana', amount: '251.00', mode: 'cash', donorKind: 'named', 'donor': { name: 'Ananya Hegde' }, reason: 'The donor asked for Annadana' });
const voided = (await as('counter', '/v1/funds/corrections', { receipt: gone.id, action: 'void', reason: 'Entered twice by mistake' })).correction;
await as('reviewer', '/v1/funds/corrections/decide', { correction: voided.id, decision: 'approve', reason: 'Checked the register' });
const shortDeposit = await bank([short], '450', 'DEP-119'), exact = await bank([banked, cert, cert2], '4500', 'DEP-118');
await as('accountant', '/v1/funds/certificates', { receipt: cert.id });
const issued = (await as('accountant', '/v1/funds/certificates', { receipt: cert2.id })).certificate;
await as('reviewer', '/v1/funds/certificates/decide', { certificate: issued.id, decision: 'issue', reason: 'Receipt checked' });
const opened = {};
const box = async (code, location, fields) => {
  const b = (await as('hundi', '/v1/hundi/boxes', { code, location, fund: 'general', seal: 'S-' + code })).box;
  if (fields) opened[code] = (await as('hundi', '/v1/hundi/openings', { box: b.id, requestKey: key('hun'), sealFound: b.seal.number, sealIntact: 'yes', ...fields })).opening;
  return b;
};
const count = (o, lines, extra = {}) => as('hundi', '/v1/hundi/openings/count', { opening: o.id, lines, ...extra });
const sign = (o, total, extra = {}) => as('admin', '/v1/hundi/openings/witness', { opening: o.id, decision: 'attest', observedTotal: total, ...extra });
const close = o => as('hundi', '/v1/hundi/openings/finalize', { opening: o.id, newSeal: 'N-' + (++k) });
const sealed = await box('HUNDI3', 'Goshala');
await box('HUNDI4', 'East gate', {}); await count(opened.HUNDI4, { n500: '100', n2000: '1' }, { intent: 'draft' });
await box('HUNDI002', 'Main shrine', {}); await count(opened.HUNDI002, { n500: '100', n2000: '1', n50: '100' }, { finds: [{ category: 'gold', description: 'Gold ring', quantity: '1', weightGrams: '10' }] });
await box('HUNDI1', 'Main shrine, left side', {}); await count(opened.HUNDI1, { n500: '15' }); await sign(opened.HUNDI1, '7500');
await box('HUNDI5', 'South gate', { sealIntact: 'no', note: 'Thread was cut on one side' }); await count(opened.HUNDI5, { n100: '40' });
await box('HUNDI6', 'Kitchen', {}); await count(opened.HUNDI6, { n500: '114' }); await as('reviewer', '/v1/hundi/openings/witness', { opening: opened.HUNDI6.id, decision: 'dispute', observedTotal: '56500', reason: 'One 500 note less' });
await box('HUNDI7', 'North gate', {}); await count(opened.HUNDI7, { n500: '24', n100: '3' }, { finds: [['gold', 'Gold ring', '10'], ['silver', 'Silver lamp', '410'], ['jewellery', 'Necklace', '24'], ['other', 'Copper plate', '90']].map(([category, description, weightGrams]) => ({ category, description, quantity: '1', weightGrams })) });
await sign(opened.HUNDI7, '12300'); await close(opened.HUNDI7);
await box('HUNDI8', 'Temple tank', {}); await count(opened.HUNDI8, { n500: '15' }); await sign(opened.HUNDI8, '7500'); await close(opened.HUNDI8);
await as('accountant', '/v1/hundi/openings/remit', { opening: opened.HUNDI8.id, reference: 'HDEP-19', depositedOn: today, amount: '7450' });
const item = {};
{
  const html = await (await fetch(base + '/temple/hundi/valuables', { headers: { cookie: cookies.get('demo') } })).text();
  for (const name of ['Gold ring', 'Silver lamp', 'Necklace', 'Copper plate']) item[name] = html.split('<tr>').find(r => r.includes(name))?.match(/valuables\/([0-9a-f-]{36})/)?.[1];
}
for (const name of ['Silver lamp', 'Necklace', 'Copper plate']) await as('custodian', '/v1/hundi/valuables/custody', { valuable: item[name], registerRef: 'VR-14-' + (++k), location: 'Strong room A' });
await as('custodian', '/v1/hundi/valuables/transfer', { valuable: item['Silver lamp'], to: 'demo-second-custodian', location: 'Strong room B', reason: 'Strong room A is being repaired' });
await as('custodian', '/v1/hundi/valuables/disposal', { valuable: item['Copper plate'], method: 'returned_to_owner', reason: 'The owner brought the bill' });
await as('operator', '/v1/funds/module/propose', { temple: 'syn-temple-b', state: 'active', reason: 'The temple is ready to start' });

// ---- The screens. ----
const d = '/temple/donations', h = '/temple/hundi', o = x => h + '/openings/' + opened[x].id, v = x => h + '/valuables/' + item[x];
const screens = [
  ['counter', 'donations', d], ['counter', 'donation-new', d + '/new'], ['counter', 'donation-upi', d + '/new', 'upi'], ['counter', 'donation-cheque', d + '/new', 'cheque'], ['counter', 'receipt', d + '/receipts/' + plain.id], ['counter', 'receipt-fix', d + '/receipts/' + plain.id, 'unfold'],
  ['counter', 'corrections', d + '/corrections'], ['cashier', 'donations-cashier', d],
  ['hundi', 'hundi', h], ['hundi', 'box-new', h + '/boxes/new'], ['hundi', 'box-edit', h + '/boxes/' + sealed.id + '/edit'], ['hundi', 'box-open', h + '/boxes/' + sealed.id + '/open'], ['hundi', 'count', o('HUNDI4')], ['hundi', 'count-finds', o('HUNDI4'), 'unfold'],
  ['hundi', 'count-waiting', o('HUNDI002')], ['hundi', 'reseal', o('HUNDI1')], ['hundi', 'count-closed', o('HUNDI7')], ['hundi', 'count-fix', o('HUNDI7'), 'unfold'],
  ['admin', 'hundi-admin', h], ['admin', 'witness', o('HUNDI002')], ['admin', 'witness-dispute', o('HUNDI002'), 'dispute'], ['reviewer', 'decide-seal', o('HUNDI5')], ['reviewer', 'decide-count', o('HUNDI6')], ['reviewer', 'decide-hundi-deposit', o('HUNDI8')],
  ['reviewer', 'deposits-reviewer', d + '/reconcile'], ['reviewer', 'decide-deposit', d + '/remittances/' + shortDeposit.id], ['reviewer', 'decide-corrections', d + '/corrections'], ['reviewer', 'certificates', d + '/certificates'], ['reviewer', 'decide-disposal', v('Copper plate')],
  ['accountant', 'deposits', d + '/reconcile'], ['accountant', 'deposits-more', d + '/reconcile', 'unfold'], ['accountant', 'deposit-exact', d + '/remittances/' + exact.id], ['accountant', 'bank-hundi', o('HUNDI7')], ['accountant', 'ledger', d + '/ledger'],
  ['custodian', 'valuables', h + '/valuables'], ['custodian', 'custody', v('Gold ring')], ['custodian', 'valuable', v('Necklace'), 'unfold'], ['custodian2', 'receive', v('Silver lamp')], ['valuer', 'value', v('Necklace'), 'unfold'],
  ['admin', 'notices', '/temple/notices/funds'], ['officer', 'donations-officer', d], ['other', 'not-open', d],
  ['auditor', 'audit', '/audit/funds?ref=' + encodeURIComponent(plain.number)], ['approver', 'ministry', '/ministry/funds'], ['operator', 'ministry-operator', '/ministry/funds', 'unfold'], ['mfinance', 'ministry-notices', '/ministry/notices/funds'],
].filter(s => only.test(s[1]) || only.test(s[0]));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
let bad = 0;
for (const [who, name, path, act] of screens) {
  const [login, where] = people[who];
  if (current[login] !== where) { await seat(login, where); current[login] = where; }
  const context = await browser.createBrowserContext(), page = await context.newPage(), [cn, cv] = cookies.get(login).split(/=(.*)/s);
  page.on('pageerror', e => { bad++; console.log('PAGE ERROR', name, String(e)); });
  page.on('dialog', x => x.accept().catch(() => {}));
  await page.setCookie({ name: cn, value: cv, url: base, path: '/', secure: true, httpOnly: true });
  for (const [size, width, height] of sizes) {
    await page.setViewport({ width, height });
    const response = await page.goto(base + path, { waitUntil: 'load' });
    if (response.status() !== 200) { bad++; console.log('STATUS', response.status(), name, path); }
    await wait(500);
    const scope = await page.$('dialog[open]') ? 'dialog[open]' : 'main';
    if (act === 'unfold') await page.$$eval(scope + ' details:not([open])', all => { for (const x of all) x.open = true; });
    if (act === 'upi' || act === 'cheque') {
      await page.type('dialog[open] [name=amount]', '501'); await page.select('dialog[open] [name=mode]', act); await wait(500);
      if (act === 'upi') { await page.evaluate(() => [...document.querySelectorAll('dialog[open] .upi-collect button')].find(b => /Show UPI QR/.test(b.textContent))?.click()); await wait(900); }
    }
    if (act === 'dispute') { await page.click('dialog[open] [name=decision][value=dispute]'); await wait(200); }
    await page.screenshot({ path: `${out}/${name}-${size}.png` });
    // The whole form, when it is taller than the window.
    const tall = await page.evaluate(() => { const s = document.querySelector('dialog[open] .drawer-scroll'); return s ? s.scrollHeight + 2 : document.documentElement.scrollHeight; });
    if (tall > height + 20) { await page.setViewport({ width, height: Math.min(tall, 3600) }); await wait(250); await page.screenshot({ path: `${out}/${name}-${size}-full.png` }); await page.setViewport({ width, height }); }
    const wide = await page.evaluate(() => { const s = document.querySelector('dialog[open] .drawer-scroll'); return Math.max(document.documentElement.scrollWidth - innerWidth, s ? s.scrollWidth - s.clientWidth : 0); });
    if (wide > 1) { bad++; console.log('TOO WIDE', name, size, wide, await page.evaluate(() => [...document.querySelectorAll('dialog[open] *, main *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).slice(0, 4).map(e => e.tagName + '.' + e.className).join(' | '))); }
  }
  await context.close();
}
await browser.close();
console.log(screens.length, 'screens,', bad, 'problems');
if (process.env.KEEP) { console.log('demo kept on', base); await new Promise(() => {}); }
demo.kill(); process.exit(bad ? 1 : 0);
