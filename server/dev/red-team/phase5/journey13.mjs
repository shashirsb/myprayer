// Red Team Phase 5, journey 13 (browser only): emergency closure of a guest house. The administrator asks, the EO decides, every affected stay is listed with its refund,
// the front desk-side officer moves one stay to another kind of room, cancels one with a refund, tells guests (simulated SMS) and the EO opens the guest house again. Nothing is ever cancelled by itself.
// Needs journeys 1 to 5. Writes red-team/phase5/shots/j13-*.png and journey13-report.json
import { launch, as, text, wait, base, shot as shot0, fill, istDay } from './lib5.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const shot = (p, n) => shot0(p, 'j13-' + n);
const posts = []; const watch = p => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 300) }); });
const b = await launch();
const lakshmi = await as(b, 'lakshmi', errs), eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs), dc = await as(b, 'dc', errs); for (const p of [lakshmi, eo, arjun, dc]) watch(p);
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(900); };
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2600); return posts.slice(); };
const set = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const ok = (r, re) => r.some(x => x.status < 300 && re.test(x.url));
const OFF = Number(process.env.OFF ?? 70), SFX = process.env.SFX ?? '';
const d = n => istDay(new Date(Date.now() + (n + OFF) * 86400e3));
const book = async (name, type, ci, co, guests = 2) => {
  await go(lakshmi, '/temple/accommodation/bookings/new');
  await set(lakshmi, '[name="guest.name"]', name); await set(lakshmi, '[name="guest.phone"]', '9876543212'); await set(lakshmi, '[name=guests]', String(guests)); await set(lakshmi, '[name=checkIn]', ci); await set(lakshmi, '[name=checkOut]', co);
  await lakshmi.$$eval('input[name=roomType]', (els, t) => { const e = els.find(x => (x.closest('label')?.innerText ?? x.parentElement?.innerText ?? '').includes(t)); if (e) { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); } }, type);
  const r = await click(lakshmi, 'form[data-form=booking-create] button[type=submit]'); return { r, url: lakshmi.url() };
};
const A = await book('Synthetic Closure Guest One'+SFX, 'Standard', d(5), d(7)); const B = await book('Synthetic Closure Guest Two'+SFX, 'Family', d(5), d(6), 3); const C = await book('Synthetic Closure Guest Three'+SFX, 'Standard', d(9), d(10));
check('A1 three future stays are booked at the Saraswathy Guest House (two in the closing days, one after)', [A, B, C].every(x => ok(x.r, /accommodation\/bookings/)), JSON.stringify([A.r, B.r, C.r]).slice(0, 400));
// B. Ask and decide
await go(arjun, '/temple/accommodation/closures'); let t = await text(arjun); await shot(arjun, 'B0-closures-page');
check('B1 the administrator sees the closure page with a clear promise that nothing is cancelled by asking', /Nothing is cancelled when you ask/.test(t), t.slice(0, 400));
await arjun.$eval('form[data-form=stay-closure] select[name=facility]', s => { const o = [...s.options].find(o => o.text.includes('Saraswathy')); s.value = o.value; });
await set(arjun, 'form[data-form=stay-closure] [name=from]', d(5)); await set(arjun, 'form[data-form=stay-closure] [name=to]', d(8)); await set(arjun, 'form[data-form=stay-closure] [name=reason]', 'Synthetic roof repair, unsafe for guests');
let r = await click(arjun, 'form[data-form=stay-closure] button[type=submit]'); check('B2 the administrator asks to close the guest house for three days', ok(r, /governance\/propose/), JSON.stringify(r));
t = await text(arjun); check('B3 nothing is cancelled while the ask waits: the stays are still confirmed', /Waiting/.test(t) && !/Cancelled/.test(t.slice(0, 600)), t.slice(0, 500));
await go(eo, '/temple/accommodation/closures'); await set(eo, 'form[data-form=stay-change-approve] [name=reason]', 'Roof is unsafe').catch(() => {});
await shot(eo, 'B1-eo-decides');
r = await click(eo, 'form[data-form=stay-change-approve] button[type=submit]'); check('B4 the EO approves the closure (the EO decides it; the administrator cannot)', ok(r, /governance\/decide/), JSON.stringify(r));
await go(eo, '/temple/accommodation/closures'); t = await text(eo); await shot(eo, 'B2-cases');
const caseLines = await eo.$$eval('[data-closure-case]', els => els.map(e => e.innerText.replace(/\s+/g, ' ').slice(0, 160))); const mine = caseLines.filter(x => x.includes(d(5)) || x.includes(d(6)));
check('B5 two stays inside the closed days are listed with room, dates and refund; the stay after is not', mine.length === 2 && mine.every(x => /refund/i.test(x) || /Cancel and refund/.test(x) || /confirmed/.test(x)) && !caseLines.some(x => x.includes(d(9))), JSON.stringify(caseLines).slice(0, 600));
// C. New bookings in the closed days are refused
const X = await book('Synthetic Closure Late Guest'+SFX, 'Standard', d(6), d(7));
check('C1 a new booking inside the closed days is refused (closed_for_dates)', X.r.some(x => x.status >= 400 && /closed_for_dates/.test(x.body)) || /closed/i.test(await text(lakshmi)), JSON.stringify(X.r));
await go(eo, '/temple/accommodation/closures');
r = await click(eo, 'form[data-form=closure-notify] button[type=submit]'); t = await text(eo); check('E1 the EO tells the guests (simulated SMS, nothing real is sent)', ok(r, /closures\/notify/), JSON.stringify(r));
await go(eo, '/temple/accommodation/closures'); t = await text(eo); await shot(eo, 'B3-told');
check('E2 the guests are marked as told', /Told/.test(t), t.slice(0, 500));
// D. Resolve each stay
await go(arjun, '/temple/accommodation/closures'); t = await text(arjun);
const moved = await arjun.$('form[data-form=closure-reassign]');
check('D0 each confirmed stay offers other kinds of room, and says when the price differs', !!moved && /price differs/.test(await arjun.$eval('form[data-form=closure-reassign]', f => f.innerText)), t.slice(0, 300));
if (moved) { await arjun.$eval('form[data-form=closure-reassign] select[name=roomType]', s => { s.selectedIndex = Math.max(0, s.options.length - 1); }); await set(arjun, 'form[data-form=closure-reassign] [name=reason]', 'Guest agreed to the other building'); }
r = moved ? await click(arjun, 'form[data-form=closure-reassign] button[type=submit]') : [];
check('D1 moving to a kind of room with a different price is refused, nothing changes (price_differs); a same-price move is covered by the unit test', r.some(x => x.status === 409 && /price_differs/.test(x.body)), JSON.stringify(r));
await go(arjun, '/temple/accommodation/closures'); await set(arjun, 'form[data-form=closure-cancel] [name=reason]', 'Guest chose a refund');
r = await click(arjun, 'form[data-form=closure-cancel] button[type=submit]'); check('D2 the administrator cancels one stay with a refund because the guest asked', ok(r, /closures\/resolve/), JSON.stringify(r));
await go(arjun, '/temple/accommodation/closures'); await set(arjun, 'form[data-form=closure-cancel] [name=reason]', 'Guest chose a refund too'); r = await click(arjun, 'form[data-form=closure-cancel] button[type=submit]'); check('D2b and the other one the same way', ok(r, /closures\/resolve/), JSON.stringify(r));
t = await text(arjun); check('D3 the page shows the refund due and no stay is left unresolved', /refund/i.test(t) && /No stay is affected now|0 stay\(s\) still affected/.test(t), t.slice(0, 600)); await shot(arjun, 'D-resolved');
// E. Notify and reopen
await go(dc, '/ministry/hospitality'); t = await text(dc); check('E3 the DC page shows the closure in its dashboard', /clos/i.test(t), t.slice(0, 500));
await set(eo, 'form[data-form=closure-reopen] [name=reason]', 'Repair finished and checked').catch(() => {});
await go(eo, '/temple/accommodation/closures'); await set(eo, 'form[data-form=closure-reopen] [name=reason]', 'Repair finished and checked'); r = await click(eo, 'form[data-form=closure-reopen] button[type=submit]');
check('E4 the EO opens the guest house again and new bookings are accepted', ok(r, /closures\/reopen/), JSON.stringify(r));
const Y = await book('Synthetic Reopened Guest'+SFX, 'Standard', d(6), d(7)); check('E5 a booking inside the old closed days is accepted after reopening', ok(Y.r, /accommodation\/bookings/), JSON.stringify(Y.r));
writeFileSync(new URL('../../../../red-team/phase5/journey13-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();
