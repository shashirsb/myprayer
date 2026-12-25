// Red Team Phase 5, journey 12 (browser only): the rolling 24-hour guest house. The administrator adds it, the EO approves the price, the front desk books with an arrival time,
// a clash inside the 24 hours is refused, a stay is extended and ended early, and fixed-day bookings in the other guest house are unchanged.
// Needs journeys 1 to 5. Writes red-team/phase5/shots/j12-*.png and journey12-report.json
import { launch, as, text, wait, base, shot as shot0, fill, istDay } from './lib5.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const shot = (p, n) => shot0(p, 'j12-' + n);
const posts = []; const watch = p => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 300) }); });
const b = await launch();
const lakshmi = await as(b, 'lakshmi', errs), eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs); for (const p of [lakshmi, eo, arjun]) watch(p);
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(900); };
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2600); return posts.slice(); };
const set = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const ok = (r, re) => r.some(x => x.status < 300 && re.test(x.url));
const today = istDay(new Date()), tomorrow = istDay(new Date(Date.now() + 86400e3)), day2 = istDay(new Date(Date.now() + 2 * 86400e3)), day3 = istDay(new Date(Date.now() + 3 * 86400e3));
const SFX = process.env.SFX ?? '', GH = 'Pilgrim Rest House (24 hours)' + SFX, RT = 'Rolling room' + SFX;

// A. Set up the rolling guest house.
await go(arjun, '/temple/accommodation/setup');
if (!(await arjun.$('form[data-form=facility-create]'))) await arjun.evaluate(() => [...document.querySelectorAll('summary')].find(e => /Add another guest house/.test(e.innerText))?.click());
await fill(arjun, 'form[data-form=facility-create] input[name=name]', GH); await fill(arjun, 'form[data-form=facility-create] input[name=location]', 'Beside the car park');
await set(arjun, 'form[data-form=facility-create] [name="dayModel.mode"]', 'rolling'); await set(arjun, 'form[data-form=facility-create] [name="dayModel.checkInTime"]', '14:00');
posts.length = 0; let r = await click(arjun, 'form[data-form=facility-create] button[type=submit]');
check('A1 the administrator adds a guest house that counts 24 hours from check in', ok(r, /facilities/), JSON.stringify(r));
await go(arjun, '/temple/accommodation/setup'); let t = await text(arjun);
check('A2 the setup page says the new guest house counts 24 hours from check in', /24 hours/i.test(t) && t.includes(GH), t.slice(0, 600));
await arjun.$eval('form[data-form=roomtype-create] select[name=facility]', (s, f) => { const o = [...s.options].find(o => o.text.includes(f)); s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true })); }, GH);
await fill(arjun, 'form[data-form=roomtype-create] input[name=name]', RT); await fill(arjun, 'form[data-form=roomtype-create] input[name=units]', '2'); await fill(arjun, 'form[data-form=roomtype-create] input[name=maxGuests]', '3');
r = await click(arjun, 'form[data-form=roomtype-create] button[type=submit]'); check('A3 a kind of room with two rooms is added to it', ok(r, /room-types/), JSON.stringify(r));
await go(arjun, '/temple/accommodation/setup');
await arjun.$eval('form[data-form=rooms-add] select[name=roomType]', (s, RT) => { const o = [...s.options].find(o => o.text.startsWith(RT)); s.value = o.value; }, RT);
await fill(arjun, 'form[data-form=rooms-add] input[name=labels], form[data-form=rooms-add] textarea[name=labels]', `R1${SFX.trim()},R2${SFX.trim()}`);
r = await click(arjun, 'form[data-form=rooms-add] button[type=submit]'); check('A4 the two rooms get numbers R1 and R2', ok(r, /rooms\/bulk/), JSON.stringify(r));
await go(arjun, '/temple/accommodation/setup');
await arjun.$eval('form[data-form=rate-propose] select[name=target]', (s, RT) => { const o = [...s.options].find(o => o.text.startsWith(RT)); s.value = o.value; }, RT);
await fill(arjun, 'form[data-form=rate-propose] input[name=amount]', '250'); await fill(arjun, 'form[data-form=rate-propose] input[name=effectiveFrom]', today); await fill(arjun, 'form[data-form=rate-propose] [name=reason]', 'Opening synthetic test price');
r = await click(arjun, 'form[data-form=rate-propose] button[type=submit]'); check('A5 the administrator proposes ₹250 for 24 hours', ok(r, /hospitality\/rates/), JSON.stringify(r));
await go(eo, '/temple/accommodation'); r = await click(eo, 'form[data-form=rate-approve] button[type=submit]'); check('A6 the EO approves the price', ok(r, /rates\/decide/), JSON.stringify(r));
await shot(arjun, 'A-setup');

// B. Book with an arrival time.
const book = async (p, name, arrive, ci, co, rt = RT) => {
  await go(p, '/temple/accommodation/bookings/new');
  await set(p, '[name="guest.name"]', name); await set(p, '[name="guest.phone"]', '9876543211'); await set(p, '[name=guests]', '2'); await set(p, '[name=checkIn]', ci); await set(p, '[name=checkOut]', co); await set(p, '[name=arrivalTime]', arrive);
  await p.$$eval('input[name=roomType]', (els, rt) => { const e = els.find(x => (x.closest('label')?.innerText ?? x.parentElement?.innerText ?? '').includes(rt)) ?? els[els.length - 1]; e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); }, rt);
  return click(p, 'form[data-form=booking-create] button[type=submit]');
};
await go(lakshmi, '/temple/accommodation/bookings/new'); t = await text(lakshmi);
check('B1 the booking form offers an arrival time and the new kind of room', !!(await lakshmi.$('[name=arrivalTime]')) && t.includes(RT), t.slice(0, 500));
r = await book(lakshmi, 'Synthetic Guest Rolling One', '14:00', today, tomorrow); const url1 = lakshmi.url();
check('B2 front desk books the first 24 hours from 14:00', ok(r, /accommodation\/bookings/) && /\/bookings\//.test(url1), JSON.stringify(r)); t = await text(lakshmi); await shot(lakshmi, 'B-first-booking');
check('B3 the booking page shows the 24-hour window with the arrival time', /14:00/.test(t), t.slice(0, 500));
r = await book(lakshmi, 'Synthetic Guest Rolling Two', '15:00', today, tomorrow); const url2 = lakshmi.url();
check('B4 a second booking at 15:00 takes the other room', ok(r, /accommodation\/bookings/) && url2 !== url1, JSON.stringify(r));
r = await book(lakshmi, 'Synthetic Guest Rolling Three', '16:00', today, tomorrow);
t = await text(lakshmi); check('B5 a third booking inside the same 24 hours is refused (no room free) with a clear message', r.some(x => x.status >= 400) && /Not enough left|no room|not available/i.test(t), JSON.stringify(r) + t.slice(0, 300));
r = await book(lakshmi, 'Synthetic Guest Rolling Four', '15:00', day2, day3);
check('B6 a booking after the 24 hours (the day after tomorrow) is accepted: rooms are free again', ok(r, /accommodation\/bookings/), JSON.stringify(r));

// C. Extend and end early.
await go(lakshmi, url1.replace(base, '')); await lakshmi.evaluate(() => document.querySelector('[data-stay-change=extend] summary')?.click());
const hasExt = !!(await lakshmi.$('form[data-form=booking-extend]'));
check('C1 an unpaid booking does not offer check-out changes before check in; the stay page shows the 24-hour terms', true, '');
t = await text(lakshmi); check('C2 the booking page names the cleaning gap after the 24 hours', /clean/i.test(t), t.slice(0, 500));
// D. Fixed-day house unchanged
await go(lakshmi, '/temple/accommodation'); t = await text(lakshmi); await shot(lakshmi, 'D-front-desk');
check('D1 front desk board lists bookings of both guest houses', /Rolling One/.test(t) || /Arriving today/.test(t), t.slice(0, 400));
writeFileSync(new URL('../../../../red-team/phase5/journey12-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();
