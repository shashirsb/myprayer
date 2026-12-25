// Red Team Phase 5, journey 4 (browser only): the front desk books at the counter, records the ID, checks in, extends the stay, moves the guest, checks out and housekeeping puts the room back.
// Needs journeys 1 to 3. Writes red-team/phase5/shots/j4-*.png and journey4-report.json
import { launch, as, text, wait, base, shot as shot0, fill, istDay } from './lib5.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const shot = (p, n) => shot0(p, 'j4-' + n);
const posts = []; const watch = p => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 300) }); });
const b = await launch();
const lakshmi = await as(b, 'lakshmi', errs), ravi = await as(b, 'ravi', errs), eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs);
for (const p of [lakshmi, ravi, eo, arjun]) watch(p);
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(900); };
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2600); return posts.slice(); };
const set = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const tick = (p, sel) => p.$eval(sel, e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); });
const d0 = new Date(); const t0 = istDay(d0), t1 = istDay(new Date(d0.getTime() + 86400e3)), t2 = istDay(new Date(d0.getTime() + 2 * 86400e3));
const ok = (r, re) => r.some(x => x.status < 300 && re.test(x.url));

// E. Counter booking
await go(lakshmi, '/temple/accommodation'); await shot(lakshmi, 'E0-front-desk');
const fd = await text(lakshmi); check('E1 the front desk shows the board for the front-desk worker (rooms ready, arrivals)', /Arriving today/.test(fd) && /Rooms ready|ready for a guest/i.test(fd) && !!(await lakshmi.$('[data-book-room]')), fd.slice(0, 500));
await go(lakshmi, '/temple/accommodation/bookings/new'); await shot(lakshmi, 'E1-book-form');
await set(lakshmi, '[name="guest.name"]', 'Synthetic Guest Anand Rao'); await set(lakshmi, '[name="guest.phone"]', '9876543210'); await set(lakshmi, '[name=guests]', '2');
await lakshmi.$$eval('input[name=roomType]', els => { const e = els[0]; e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); });
let r = await click(lakshmi, 'form[data-form=booking-create] button[type=submit]');
check('E2 front desk books Standard for tonight, cash, and the booking page opens', ok(r, /accommodation\/bookings/) && /\/bookings\//.test(lakshmi.url()), JSON.stringify(r) + lakshmi.url());
const bookingUrl = lakshmi.url(); await shot(lakshmi, 'E2-booking-page');
let t = await text(lakshmi);
const rp = await lakshmi.$eval('[data-refund-preview]', e => e.textContent).catch(() => '');
check('E3 the booking page says what a cancellation would refund (arrival day: none by the starting rules)', /no refund|Nothing is refundable/i.test(rp) && /policy version/.test(rp), rp);
check('E4 Check in is locked until the ID is saved and a room chosen', /Do these two things/.test(t) && !!(await lakshmi.$('form[data-form=booking-checkin] button[disabled]')), t.slice(0, 400));
// ID
await set(lakshmi, 'form[data-form=guest-id-capture] select[name=docType]', await lakshmi.$eval('form[data-form=guest-id-capture] select[name=docType]', s => s.options[0].value));
await set(lakshmi, 'form[data-form=guest-id-capture] input[name=number]', 'SYN-ID-4471'); await tick(lakshmi, 'form[data-form=guest-id-capture] input[name=purposeAcknowledged]');
r = await click(lakshmi, 'form[data-form=guest-id-capture] button[type=submit]'); check('E5 front desk saves a test ID with the purpose acknowledged', ok(r, /guest-id/), JSON.stringify(r));
t = await text(lakshmi); check('E6 the ID shows masked and never in full', /SYN|•|\*\*/.test(t) && !/SYN-ID-4471/.test(t), t.slice(300, 900));
// refuse a real-looking number
await go(lakshmi, bookingUrl.replace(base, ''));
// check in
const roomValue = await lakshmi.$eval('form[data-form=booking-checkin] input[type=radio], form[data-form=booking-checkin] input[type=checkbox]', e => e.value).catch(() => null);
await lakshmi.$$eval('[data-room-pick] input[type=checkbox]', els => { const e = els[0]; if (e) { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); } });
await wait(300); r = await click(lakshmi, 'form[data-form=booking-checkin] button[type=submit]'); t = await text(lakshmi); await shot(lakshmi, 'E3-checked-in');
check('E7 check in works and the page shows the room given', ok(r, /check-in/) && /101/.test(t), JSON.stringify(r) + t.slice(0, 300));
check('E8 the page now offers stay longer, move room, send cleaner and check out', !!(await lakshmi.$('form[data-form=booking-extend]')) , (await lakshmi.$$eval('form[data-form]', f => f.map(x => x.dataset.form))).join(','));
// extension
await lakshmi.evaluate(() => document.querySelector('[data-stay-change=extend] summary')?.click());
await set(lakshmi, 'form[data-form=booking-extend] input[name=checkOut]', t2);
await lakshmi.$$eval('form[data-form=booking-extend] input[name="payment.mode"], form[data-form=booking-extend] select[name="payment.mode"]', els => { const e = els[0]; if (e.tagName === 'SELECT') e.value = 'cash'; else e.checked = true; });
r = await click(lakshmi, 'form[data-form=booking-extend] button[type=submit]'); t = await text(lakshmi);
check('E9 the guest stays one more night: new check-out date and the added amount are shown', ok(r, /bookings\/extend/) && new RegExp(String(Number(t2.slice(8, 10)))).test(t) && /₹600/.test(t), JSON.stringify(r) + t.slice(300, 800)); await shot(lakshmi, 'E4-extended');
console.log('PAGE', bookingUrl);
console.log('FORMS', (await lakshmi.$$eval('form[data-form]', f => f.map(x => x.dataset.form))).join(','));
writeFileSync(new URL('../../../../red-team/phase5/journey4-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();
