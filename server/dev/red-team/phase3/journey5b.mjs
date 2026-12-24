// Red Team Phase 3, journey 5b (browser only): a devotee books online, the sale shares the counter inventory, then Online booking is switched off and on again.
// Usage (after journey 5): node dev/red-team/phase3/journey5b.mjs   Writes red-team/phase3/shots/j5b-*.png and journey5b-report.json
import { launch, as, newPage, text, wait, base, shot as shot0, fill, jsClick } from './lib3.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 300)); };
const shot = (p, n) => shot0(p, 'j5b-' + n);
const code = 'TR-KARNATAKA-000001';
const dayLabel = iso => { const d = new Date(iso + 'T00:00:00Z'); return ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][d.getUTCMonth()]; };
const tomorrow = new Date(Date.now() + 5.5 * 3600e3 + 86400e3).toISOString().slice(0, 10);
const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs);
const devotee = await newPage(b, errs);
const T = async p => (await text(p)).replace(/\n+/g, ' | ');
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const pubUrl = `/temples/${code}/tickets?date=${tomorrow}`;
const submitForm = (p, sel, reason) => p.evaluate((sel, reason) => { const f = document.querySelector(sel); if (!f) return false; const r = f.querySelector('[name=reason]'); if (r) r.value = reason; f.querySelector('button[type=submit]').click(); return true; }, sel, reason);

const soldOn = async () => { await go(arjun, '/temple/catalogue'); const h = await arjun.evaluate(() => [...document.querySelectorAll('a')].find(a => a.innerText.trim() === 'General darshan' && /catalogue\/items\/[0-9a-f-]+$/.test(a.getAttribute('href')))?.getAttribute('href')); await go(arjun, h + '/slots'); const tx = await T(arjun); return { tx, sold: +((tx.match(new RegExp(dayLabel(tomorrow) + '[\\s|]*Whole day[\\s|]*No limit[\\s|]*(\\d+)?[\\s|]*No limit')) ?? [])[1] ?? (tx.includes(dayLabel(tomorrow)) ? 0 : NaN)) }; };
const before = await soldOn();
// ---- D. A devotee books online
await go(devotee, pubUrl); await shot(devotee, 'D1-public');
await devotee.evaluate(() => { document.querySelector('form.book input[name=slot], form[data-form=book] input[name=slot], input[name=slot]').click(); });
await devotee.evaluate(() => { const f = document.querySelector('input[name=slot]').form; const set = (n, v) => { const e = f.querySelector(`[name="${n}"]`); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }; set('paid', '2'); set('phone', '9000000001'); });
await shot(devotee, 'D2-form-filled');
await devotee.evaluate(() => document.querySelector('input[name=slot]').form.querySelector('button[type=submit]').click()); await wait(3500);
let t = await T(devotee); await shot(devotee, 'D3-booked'); const bookingText = t;
const booking = (t.match(/(TR-KARNATAKA-000001\/[A-Z]+\/\d+|BK[-/A-Z0-9]+)/) ?? [])[1];
check('D1 a devotee books 2 places of General darshan online and gets a booking number and a payment step', /Pay \(simulated\)|Local payment simulator/.test(t) && /Booking|booking/.test(t), t.slice(0, 700));
await devotee.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /Pay \(simulated\)/.test(x.innerText) && x.offsetParent); b?.click(); }); await wait(4000);
t = await T(devotee); await shot(devotee, 'D4-paid');
check('D2 after the simulated payment the page shows the paid booking with its tickets', /paid|Paid|confirmed|Confirmed/.test(t) && /MPT1|ticket/i.test(t), t.slice(0, 800));
const bookingNo = (t.match(/Booking(?: number)?\s*\|?\s*([A-Z0-9/-]{6,})/i) ?? [])[1];
const after = await soldOn(); await shot(arjun, 'D5-slots');
check('D3 the administrator\'s days page counts the 2 online places against tomorrow\'s day (shared inventory)', after.sold === before.sold + 2, `${before.sold} -> ${after.sold}`);
console.log('booking text', JSON.stringify(bookingText.slice(0, 600)));

// ---- E. A second devotee booking is left unpaid, then Online booking is switched off
await go(devotee, pubUrl);
await devotee.evaluate(() => { const f = document.querySelector('input[name=slot]').form; document.querySelector('input[name=slot]').click(); const set = (n, v) => { const e = f.querySelector(`[name="${n}"]`); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }; set('paid', '1'); set('phone', '9000000002'); f.querySelector('button[type=submit]').click(); }); await wait(3500);
t = await T(devotee); const holdNo = (t.match(/(TR-KARNATAKA-000001\/[A-Z]+\/\d+)/) ?? [])[1];
check('E0 a second booking is made and left unpaid (a reservation exists)', /Pay \(simulated\)/.test(t), t.slice(0, 500));
await go(eo, '/temple/modules');
await eo.evaluate(() => { const f = [...document.querySelectorAll('form')].find(f => /onlinebooking/.test(f.innerHTML) && /to=suspended|name="to" value="suspended"/.test(f.outerHTML + [...f.elements].map(e => e.name + '=' + e.value).join(','))); f.closest('details')?.setAttribute('open', ''); const r = f.querySelector('[name=reason]'); if (r) r.value = 'Pausing online booking for a check'; f.querySelector('button[type=submit]').click(); }); await wait(3000);
await go(dc, '/ministry/modules'); t = await T(dc); check('E1 the EO\'s request to close Online booking reaches the DC', /Online booking/.test(t), t.slice(0, 500));
await dc.evaluate(() => { const f = [...document.querySelectorAll('form[data-form=module-request-approve]')].find(f => /Online booking/i.test(f.closest('tr,li,section,div')?.innerText ?? '')) ?? document.querySelector('form[data-form=module-request-approve]'); const rr = f.querySelector('[name=reason]'); if (rr) rr.value = 'Approved'; f.querySelector('button[type=submit]').click(); }); await wait(3500);
let pr = await devotee.evaluate(async () => { const r = await fetch(location.pathname); return { status: r.status, body: (await r.text()).slice(0, 2000) }; });
check('E2 once the DC approves, the public page says online booking is not open', pr.status === 409 && /Online booking is not open/.test(pr.body), pr.status);
pr = await devotee.evaluate(async (code) => { const r = await fetch(`/v1/public/temples/${code}/tickets/book`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slot: 'x', requestKey: 'rk-' + Date.now(), paid: 1, phone: '9000000003' }) }); return { status: r.status, body: (await r.text()).slice(0, 300) }; }, code);
check('E3 a new booking is refused by the server, not just hidden', pr.status === 409 && /online_booking_not_open/.test(pr.body), JSON.stringify(pr));
await devotee.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /Pay \(simulated\)/.test(x.innerText)); b?.click(); }); await wait(4000);
t = await T(devotee); await shot(devotee, 'E1-pay-after-disable');
check('E4 the unpaid reservation made before the switch-off can still be paid and settles (no payment is dropped)', /paid|Paid|confirmed|Confirmed/.test(t) && !/not open/.test(t.slice(0, 200)), t.slice(0, 600));
pr = await devotee.evaluate(async (code, no) => { const r = await fetch(`/v1/public/temples/${code}/tickets/recover`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ number: no, phone: '9000000002' }) }); return { status: r.status, body: (await r.text()).slice(0, 300) }; }, code, holdNo);
check('E5 an existing booking can still be found by number and phone while Online booking is off', pr.status === 200, JSON.stringify(pr));
const lakCounter = await as(b, 'lakshmi', errs); await go(lakCounter, '/temple/counter');
check('E6 counter sales continue: the cashier still sees the sale tiles', await lakCounter.evaluate(() => document.querySelectorAll('button.qp-tile').length) >= 3, (await T(lakCounter)).slice(0, 300));

// ---- F. Switch it on again
await go(eo, '/temple/modules'); t = await T(eo);
await eo.evaluate(() => { const f = [...document.querySelectorAll('form')].find(f => /onlinebooking/.test(f.innerHTML) && /to=active/.test([...f.elements].map(e => e.name + '=' + e.value).join(','))); const r = f.querySelector('[name=reason]'); if (r) r.value = 'Ready again'; f.querySelector('button[type=submit]').click(); }); await wait(3000);
await go(dc, '/ministry/modules'); await dc.evaluate(() => { const f = document.querySelector('form[data-form=module-request-approve]'); const rr = f.querySelector('[name=reason]'); if (rr) rr.value = 'Approved'; f.querySelector('button[type=submit]').click(); }); await wait(3500);
pr = await devotee.evaluate(async (code, day) => { const r = await fetch(`/v1/public/temples/${code}/tickets?date=${day}`); return { status: r.status, body: (await r.text()).slice(0, 2500) }; }, code, tomorrow);
check('F1 after the DC approves again, online booking is back and the approved offering is offered', pr.status === 200 && /General darshan/.test(pr.body), JSON.stringify(pr).slice(0, 300));
writeFileSync(new URL('../../../../red-team/phase3/journey5b-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close();
