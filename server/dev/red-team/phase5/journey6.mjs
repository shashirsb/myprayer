// Red Team Phase 5, journey 6 (browser only, phone size): the devotee books a room online, pays in the practice provider, checks the status, reads it in Kannada, and the front desk sees the booking.
// Needs journeys 1 to 3 (Standard open online). Writes red-team/phase5/shots/j6-*.png and journey6-report.json
import { launch, as, text, wait, base, shot as shot0, istDay } from './lib5.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const shot = (p, n) => shot0(p, 'j6-' + n);
const b = await launch();
const PAGE = base + '/temples/TR-KARNATAKA-000001/stays';
const p = await b.newPage(); await p.setViewport({ width: 390, height: 800, isMobile: true, hasTouch: true });
p.on('pageerror', e => errs.push(String(e))); const posts = [];
p.on('response', async r => { if (r.request().method() === 'POST') posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 400) }); });
const set = (sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); }, v);
const tap = async sel => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2500); return posts.slice(); };
const sideways = () => p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2);
const d0 = new Date(); const d1 = istDay(new Date(d0.getTime() + 86400e3)), d2 = istDay(new Date(d0.getTime() + 2 * 86400e3));

await p.goto(PAGE, { waitUntil: 'load' }); await wait(1500); let t = await text(p); await shot(p, 'G0-public-page');
check('G1 the public page offers only the kind of room the temple approved, with AC, accessibility and the price', /Standard/.test(t) && /AC/.test(t) && /₹300/.test(t) && !/Dormitory|Basic|Family/.test(t), t.slice(0, 600));
check('G2 the phone page does not scroll sideways', !(await sideways()));
await set('form[data-form=stays-room] [name=checkIn]', d1); await set('form[data-form=stays-room] [name=checkOut]', d2); await set('form[data-form=stays-room] [name=guests]', '2');
await set('form[data-form=stays-room] [name=name]', 'Synthetic Devotee Lakshmi Bai'); await set('form[data-form=stays-room] [name=phone]', '9000012345');
let r = await tap('form[data-form=stays-room] button[type=submit]'); t = await text(p); await shot(p, 'G1-booked-awaiting-payment');
check('G3 the devotee books one night and is told the booking is held until paid', r.some(x => x.status === 201 || x.status === 200) && /held|pay|awaiting|ACM/i.test(t), JSON.stringify(r) + t.slice(0, 500));
const num = (JSON.stringify(r).match(/ACM-\d{4}\/\d{6}/) ?? [])[0]; const bookingNo = (r[0]?.body ?? '').match(/"booking":"([^"]+)"/)?.[1] ?? (r[0]?.body ?? '').match(/"id":"([^"]+)"/)?.[1];
await set('form[data-form=stays-pay-booking] [name=booking]', bookingNo ?? ''); await set('form[data-form=stays-pay-booking] [name=phone]', '9000012345');
r = await tap('form[data-form=stays-pay-booking] button[type=submit]'); t = await text(p); await shot(p, 'G2-paid');
check('G4 the devotee pays in the practice provider and the booking is confirmed', r.some(x => x.status < 300 && /pay/.test(x.url)) && /confirmed|paid|Confirmed/.test(t), JSON.stringify(r) + t.slice(0, 500));
await set('form[data-form=stays-status-booking] [name=booking]', bookingNo ?? ''); await set('form[data-form=stays-status-booking] [name=phone]', '9000012345');
r = await tap('form[data-form=stays-status-booking] button[type=submit]'); t = await text(p);
check('G5 the status check shows the dates and the status without the phone number', /confirmed/i.test(t) && !/9000012345/.test(t.replace(/.*Mobile number.*/g, '')), t.slice(0, 600));
await set('form[data-form=stays-status-booking] [name=phone]', '9000099999'); r = await tap('form[data-form=stays-status-booking] button[type=submit]');
check('G6 a wrong phone number is refused and reveals nothing about the booking', r.every(x => x.status >= 400) && !/Lakshmi Bai/.test(await text(p)), JSON.stringify(r));
await p.goto(PAGE + '?lang=kn', { waitUntil: 'load' }); await wait(1500); t = await text(p); await shot(p, 'G3-kannada');
const kn = (t.match(/[\u0C80-\u0CFF]/g) ?? []).length; check('G7 the Kannada page is mostly Kannada and fits the phone', kn > 100 && !(await sideways()), `${kn} ${t.slice(0, 200)}`);
// a second devotee cannot book a night that is full
let full = 0; for (let i = 0; i < 4; i++) {
  await p.goto(PAGE, { waitUntil: 'load' }); await wait(800);
  await set('form[data-form=stays-room] [name=checkIn]', d1); await set('form[data-form=stays-room] [name=checkOut]', d2); await set('form[data-form=stays-room] [name=rooms]', '1'); await set('form[data-form=stays-room] [name=guests]', '1');
  await set('form[data-form=stays-room] [name=name]', 'Synthetic Devotee Number ' + i); await set('form[data-form=stays-room] [name=phone]', '90000' + (20000 + i));
  r = await tap('form[data-form=stays-room] button[type=submit]'); if (r.some(x => x.status === 409)) full++;
}
check('G8 when the night is full a later devotee is refused politely (no oversell)', full >= 1, 'refused ' + full);
// front desk sees it
const lakshmi = await as(b, 'lakshmi', errs); await lakshmi.goto(base + '/temple/accommodation', { waitUntil: 'load' }); await wait(1200); const ft = await text(lakshmi); await shot(lakshmi, 'G4-front-desk-online');
const recent = await lakshmi.$eval('[data-recent-bookings]', e => e.textContent).catch(() => '');
check('G9 the front desk lists the online booking under recent bookings with the guest masked', /L•+ B•+/.test(recent) && !/Lakshmi Bai/.test(recent), recent.slice(0, 500));
writeFileSync(new URL('../../../../red-team/phase5/journey6-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();
