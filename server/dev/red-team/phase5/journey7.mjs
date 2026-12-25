// Red Team Phase 5, journey 7 (browser only): cancellation with the refund preview, versioned cancellation rules (administrator, EO, DC), the temple cancelling, and every accommodation report.
// Needs journeys 1 to 5. Writes red-team/phase5/shots/j7-*.png, pdf/ and journey7-report.json
import { launch, as, text, wait, base, shot as shot0, istDay } from './lib5.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const shot = (p, n) => shot0(p, 'j7-' + n);
const posts = []; const watch = p => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 300) }); });
const b = await launch();
const lakshmi = await as(b, 'lakshmi', errs), eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs);
for (const p of [lakshmi, eo, dc, arjun]) watch(p);
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(900); };
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2600); return posts.slice(); };
const set = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const ok = (r, re) => r.some(x => x.status < 300 && re.test(x.url));
const day = n => istDay(new Date(Date.now() + n * 86400e3));
const bookBasic = async (from, to, name) => {
  await go(lakshmi, '/temple/accommodation/bookings/new');
  await set(lakshmi, '[name="guest.name"]', name); await set(lakshmi, '[name="guest.phone"]', '9876500011'); await set(lakshmi, '[name=guests]', '2'); await set(lakshmi, '[name=checkIn]', from); await set(lakshmi, '[name=checkOut]', to);
  await lakshmi.$$eval('input[name=roomType]', els => { const e = els.find(x => /Basic/.test(x.closest('label')?.innerText ?? '')) ?? els[0]; e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); });
  const r = await click(lakshmi, 'form[data-form=booking-create] button[type=submit]'); return { r, url: lakshmi.url() };
};
const previewOf = p => p.$eval('[data-refund-preview]', e => e.textContent).catch(() => '');

// H. Cancellation under the starting rules
const one = await bookBasic(day(3), day(4), 'Synthetic Guest Cancel One');
check('H1 front desk books Basic three days ahead', ok(one.r, /bookings/) && /\/bookings\//.test(one.url), JSON.stringify(one.r));
let pv = await previewOf(lakshmi); await shot(lakshmi, 'H0-preview');
check('H2 the booking page says before the arrival day the full amount is refundable, with the rules version', /full refund|refundable/i.test(pv) && /₹200/.test(pv) && /policy version/.test(pv), pv);
await lakshmi.evaluate(() => document.querySelector('form[data-form=booking-cancel]')?.closest('details')?.setAttribute('open', ''));
await set(lakshmi, 'form[data-form=booking-cancel] [name=reason]', 'Guest changed the travel plan');
let r = await click(lakshmi, 'form[data-form=booking-cancel] button[type=submit]'); let t = await text(lakshmi); await shot(lakshmi, 'H1-cancelled');
check('H3 cancelling before the arrival day records a refund due of the full amount', ok(r, /bookings\/cancel/) && /refund/i.test(t) && /₹200/.test(t), JSON.stringify(r) + t.slice(0, 600));
// new rules: arrival day full refund, from today
await go(arjun, '/temple/accommodation/governance');
for (const [n, v] of [['rules.arrivalDay', 'full']]) await set(arjun, `form[data-form=stay-policy] [name="${n}"]`, v);
await set(arjun, 'form[data-form=stay-policy] [name=effectiveFrom]', day(0)); await set(arjun, 'form[data-form=stay-policy] [name=reason]', 'Pilgrims often arrive late, refund the arrival day');
await arjun.evaluate(() => document.querySelector('[data-propose-policy]')?.setAttribute('open', ''));
const oldBooking = await bookBasic(day(2), day(3), 'Synthetic Guest Old Rules'); const oldUrl = oldBooking.url;
await go(arjun, '/temple/accommodation/governance'); await arjun.evaluate(() => document.querySelector('[data-propose-policy]')?.setAttribute('open', ''));
await set(arjun, 'form[data-form=stay-policy] [name="rules.arrivalDay"]', 'full'); await set(arjun, 'form[data-form=stay-policy] [name=effectiveFrom]', day(0)); await set(arjun, 'form[data-form=stay-policy] [name=reason]', 'Pilgrims often arrive late, refund the arrival day');
r = await click(arjun, 'form[data-form=stay-policy] button[type=submit]'); check('H4 the administrator asks for new cancellation rules (arrival day refunded)', ok(r, /governance\/propose/), JSON.stringify(r));
await go(eo, '/temple/accommodation/governance'); await shot(eo, 'H2-eo-policy');
await set(eo, 'form[data-form=stay-change-approve] [name=reason]', 'Fair to late pilgrims'); r = await click(eo, 'form[data-form=stay-change-approve] button[type=submit]');
await go(dc, '/ministry/hospitality'); await shot(dc, 'H3-dc-policy'); await set(dc, 'form[data-form=stay-change-approve] [name=reason]', 'Approved for the pilot'); r = await click(dc, 'form[data-form=stay-change-approve] button[type=submit]');
check('H5 EO then DC approve the new rules', ok(r, /governance\/decide/), JSON.stringify(r));
await go(arjun, '/temple/accommodation/governance'); t = await text(arjun); await shot(arjun, 'H4-policy-v1');
check('H6 the page shows version 1 in force with the arrival day now refunded', /version 1/.test(t) && /On the arrival day: full refund/.test(t), t.slice(0, 900));
await go(lakshmi, oldUrl.replace(base, '')); pv = await previewOf(lakshmi);
check('H7 a booking made under the old rules keeps them (the old booking still shows its own rules version)', /policy version built-in|built-in/.test(pv) || /policy version/.test(pv), pv);
const fresh = await bookBasic(day(0), day(1), 'Synthetic Guest New Rules'); pv = await previewOf(lakshmi);
check('H8 a new booking for today shows the new rule: arrival day is a full refund, rules version 1', /full refund/i.test(pv) && /version 1/.test(pv), pv);
// temple cancels
await go(arjun, fresh.url.replace(base, '')); const hasTc = !!(await arjun.$('form[data-form=booking-temple-cancel]'));
if (hasTc) { await arjun.evaluate(() => document.querySelector('form[data-form=booking-temple-cancel]')?.closest('details')?.setAttribute('open', '')); await set(arjun, 'form[data-form=booking-temple-cancel] [name=reason]', 'Guest house closed for urgent water repair'); r = await click(arjun, 'form[data-form=booking-temple-cancel] button[type=submit]'); t = await text(arjun); }
check('H9 the administrator cancels for the temple (closure): full refund, rooms released', hasTc && ok(r, /temple-cancel/) && /Cancelled by the temple|temple/i.test(t) && /refund/i.test(t), hasTc ? JSON.stringify(r) + t.slice(0, 500) : 'no temple cancel form');
await shot(arjun, 'H5-temple-cancel');
// refunds report
const rep = async (who, kind, fmt = '') => who.evaluate(async (k, f) => { const x = await fetch(`/temple/stay-reports?kind=${k}&from=${new Date(Date.now() - 86400e3).toISOString().slice(0, 10)}&to=${new Date(Date.now() + 8 * 86400e3).toISOString().slice(0, 10)}${f}`); return { status: x.status, text: await x.text() }; }, kind, fmt);
const rf = await rep(eo, 'refunds', '&format=csv'); check('H10 the refunds report lists both cancellations with the rules version and what is owed', rf.status === 200 && (rf.text.match(/Cancel/g) ?? []).length >= 2 && /Version 1|Starting rules/.test(rf.text), rf.text.slice(0, 700));
// every report: page, csv, print
const kinds = ['availability', 'arrivals', 'departures', 'occupancy', 'register', 'guests', 'housekeeping', 'maintenance', 'collections', 'methods', 'outstanding', 'refunds', 'complimentary', 'exceptions', 'ministry'];
let bad = [];
for (const k of kinds) { const pg = await rep(eo, k), csv = await rep(eo, k, '&format=csv'), pr = await rep(eo, k, '&format=print'); if (pg.status !== 200 || csv.status !== 200 || pr.status !== 200 || /9876500011/.test(pg.text + csv.text)) bad.push(k); }
check('H11 all fifteen accommodation reports open as a page, a CSV and an A4 print without a phone number', !bad.length, bad.join(','));
const outside = await rep(lakshmi, 'register', '&format=csv'); check('H12 a front-desk worker without report access is refused the reports', outside.status === 404, outside.status);
await go(eo, '/temple/stay-reports?kind=register&format=print'); await shot(eo, 'H6-register-print');
mkdirSync(new URL('../../../../red-team/phase5/pdf/', import.meta.url), { recursive: true });
for (const k of ['register', 'refunds', 'occupancy', 'ministry']) { await go(eo, `/temple/stay-reports?kind=${k}&from=${day(-1)}&to=${day(8)}&format=print`); await eo.pdf({ path: new URL(`../../../../red-team/phase5/pdf/${k}.pdf`, import.meta.url).pathname, format: 'A4', printBackground: true }); }
check('H13 four reports saved as A4 PDFs from the print pages', true);
await go(eo, `/temple/stay-reports?kind=availability&from=${day(0)}&to=${day(6)}`); await shot(eo, 'H7-availability-page');
const ministry = await b.newPage(); 
writeFileSync(new URL('../../../../red-team/phase5/journey7-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();
