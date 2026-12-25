// Red Team Phase 5, journey 3 (browser only): staff jobs for the front desk and housekeeping, price approval EO then DC, and the online tick chain for one kind of room.
// Needs journeys 1 and 2. Writes red-team/phase5/shots/j3-*.png and journey3-report.json
import { launch, as, text, wait, base, shot as shot0, fill, logins, istDay } from './lib5.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 400) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 300)); };
const shot = (p, n) => shot0(p, 'j3-' + n);
const posts = []; const watch = p => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 200) }); });
const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs);
for (const p of [eo, dc, arjun]) watch(p);
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(900); };
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2500); return posts.slice(); };
const fillIn = (p, sel, v) => p.$$eval(sel, (els, v) => els.slice(0, 1).forEach(e => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }), v);
const today = istDay(new Date());

const pub = await b.newPage();
const LATE = !!process.env.FROM_D11;
if (!LATE) {
// B. The EO gives the front desk job to Lakshmi and the housekeeper job to Ravi (golden stays at five people).
for (const [who, role, label] of [['lakshmi', 'accommodation-worker', 'front desk'], ['ravi', 'housekeeper', 'housekeeper']]) {
  await go(eo, '/temple/users/' + logins[who]);
  const found = await eo.$eval(`input[name="roles[]"][value="${role}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); return true; }).catch(() => false);
  if (!found) { check(`B1 EO can give ${who} the ${label} job`, false, (await text(eo)).slice(0, 300)); continue; }
  const r = await click(eo, 'form[data-form=user-roles] button[type=submit]');
  check(`B1 EO gives ${who} the ${label} job through Users & Roles`, r.some(x => x.status < 300 && /users\/roles/.test(x.url)), JSON.stringify(r));
}
// C. Prices: EO approves each (the EO's own step), then the DC.
await go(eo, '/temple/accommodation'); await shot(eo, 'C0-eo-prices-waiting');
let n = 0;
for (let i = 0; i < 4; i++) {
  await go(eo, '/temple/accommodation');
  if (!(await eo.$('form[data-form=rate-approve]'))) break;
  const r = await click(eo, 'form[data-form=rate-approve] button[type=submit]'); if (r.some(x => x.status < 300 && /rates\/decide/.test(x.url))) n++;
}
check('C1 EO approves the four prices', n === 4, 'approved ' + n);
await go(eo, '/temple/accommodation'); await shot(eo, 'C1-eo-after');
await go(dc, '/ministry/hospitality'); await shot(dc, 'C2-dc-hospitality'); const dt = await text(dc);
check('C2 the DC sees the prices waiting with who asked and who approved', /Standard|Family|Basic|Dormitory/.test(dt) && /Arjun Hegde/.test(dt), dt.slice(0, 400));
n = 0;
for (let i = 0; i < 4; i++) {
  await go(dc, '/ministry/hospitality');
  if (!(await dc.$('form[data-form=rate-approve]'))) break;
  const r = await click(dc, 'form[data-form=rate-approve] button[type=submit]'); if (r.some(x => x.status < 300 && /rates\/decide/.test(x.url))) n++;
}
check('C3 the DC approves the four prices', n === 4, 'approved ' + n + ' ' + (await text(dc)).slice(0, 300));
await go(arjun, '/temple/accommodation/setup'); const st = await text(arjun); await shot(arjun, 'C3-prices-live');
check('C4 the administrator sees the prices in force and no price is waiting', /₹300/.test(st) && !/waiting for approval/i.test(st), st.slice(0, 400));
await go(arjun, '/temple/accommodation'); const fd = await text(arjun);
check('C5 front desk no longer says prices wait for approval', !/prices are waiting/.test(fd), fd.slice(0, 500));
check('C6 the EO front desk does not claim rooms lack numbers when they have them', !/have no room numbers yet/.test(await (async () => { await go(eo, '/temple/accommodation'); return text(eo); })()), (await text(eo)).slice(0, 600));

// D. Online tick: administrator asks for Standard, EO approves, DC approves; suspend; resume.
await go(arjun, '/temple/accommodation/governance'); await shot(arjun, 'D0-governance-admin'); const g0 = await text(arjun);
check('D1 every kind of room starts counter only', (g0.match(/Counter only/g) ?? []).length >= 4, g0.slice(0, 500));
await arjun.$eval('[data-online-kind] button[type=submit]', e => e.scrollIntoView());
const target = await arjun.$$eval('[data-online-kind]', els => els.find(e => /Standard/.test(e.innerText))?.dataset.onlineKind);
await fillIn(arjun, `[data-online-kind="${target}"] input[name=reason]`, 'Ready for devotees to book online');
let r = await click(arjun, `[data-online-kind="${target}"] form[data-form=stay-online-open] button[type=submit]`);
check('D2 administrator asks to open Standard online', r.some(x => x.status === 201 && /governance\/propose/.test(x.url)), JSON.stringify(r));
await go(arjun, '/temple/accommodation/governance'); const g1 = await text(arjun); await shot(arjun, 'D1-waiting-eo');
check('D3 the ask shows as waiting for the Executive Officer, with a withdraw button and no approve button', /Waiting for the Executive Officer/.test(g1) && !!(await arjun.$('form[data-form=stay-change-withdraw]')) && !(await arjun.$('form[data-form=stay-change-approve]')), g1.slice(0, 500));
await go(eo, '/temple/accommodation/governance'); await shot(eo, 'D2-eo-decides');
await fillIn(eo, 'form[data-form=stay-change-approve] input[name=reason]', 'Rooms and price are ready');
r = await click(eo, 'form[data-form=stay-change-approve] button[type=submit]'); check('D4 EO approves and it goes to the DC', r.some(x => x.status < 300 && /governance\/decide/.test(x.url)), JSON.stringify(r));
await go(dc, '/ministry/hospitality'); await shot(dc, 'D3-dc-card'); const d1 = await text(dc);
check('D5 the DC sees a waiting card naming the temple and the request', /Accommodation changes waiting for you/.test(d1) && /online booking/i.test(d1), d1.slice(0, 600));
await fillIn(dc, 'form[data-form=stay-change-approve] input[name=reason]', 'Approved for the pilot');
r = await click(dc, 'form[data-form=stay-change-approve] button[type=submit]'); check('D6 the DC approves', r.some(x => x.status < 300 && /governance\/decide/.test(x.url)), JSON.stringify(r));
await go(arjun, '/temple/accommodation/governance'); const g2 = await text(arjun); await shot(arjun, 'D4-open-online');
check('D7 Standard is open online, the other kinds stay counter only', /Standard[^\n]*\n?[^\n]*Open online/.test(g2) && (g2.match(/Counter only/g) ?? []).length >= 3, g2.slice(0, 700));
// public page lists only the approved kind
await pub.goto(base + '/temples/TR-KARNATAKA-000001/stays', { waitUntil: 'load' }); await wait(1200); const pt = await text(pub); await shot(pub, 'D5-public-stays');
check('D8 the public stays page offers only Standard', /Standard/.test(pt) && !/Family|Basic|Dormitory/.test(pt), pt.slice(0, 500));
// EO suspends at once
await go(eo, '/temple/accommodation/governance');
await fillIn(eo, 'form[data-form=stay-online-suspend] input[name=reason]', 'Water supply problem in the guest house');
r = await click(eo, 'form[data-form=stay-online-suspend] button[type=submit]'); check('D9 the EO pauses Standard online at once', r.some(x => x.status < 300 && /suspend-online/.test(x.url)), JSON.stringify(r));
await pub.goto(base + '/temples/TR-KARNATAKA-000001/stays', { waitUntil: 'load' }); await wait(1200); const pt2 = await text(pub); await shot(pub, 'D6-public-paused');
check('D10 the public page no longer offers Standard', !/Standard/.test(pt2), pt2.slice(0, 400));
}
let r; await go(arjun, '/temple/accommodation/governance'); await fillIn(arjun, 'form[data-form=stay-online-open] input[name=reason]', 'Water supply restored');
r = await click(arjun, 'form[data-form=stay-online-open] button[type=submit]'); check('D11 administrator asks to open it again', r.some(x => x.status === 201), JSON.stringify(r));
await go(eo, '/temple/accommodation/governance'); await fillIn(eo, 'form[data-form=stay-change-approve] input[name=reason]', 'Supply restored, checked');
await click(eo, 'form[data-form=stay-change-approve] button[type=submit]');
await go(dc, '/ministry/hospitality'); await fillIn(dc, 'form[data-form=stay-change-approve] input[name=reason]', 'Resume approved');
r = await click(dc, 'form[data-form=stay-change-approve] button[type=submit]'); check('D12 resume needs EO and DC and the DC approves it', r.some(x => x.status < 300 && /governance\/decide/.test(x.url)), JSON.stringify(r));
await pub.goto(base + '/temples/TR-KARNATAKA-000001/stays', { waitUntil: 'load' }); await wait(1200);
check('D13 Standard is bookable online again', /Standard/.test(await text(pub)));
writeFileSync(new URL('../../../../red-team/phase5/journey3-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();
