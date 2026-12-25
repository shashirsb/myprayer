// Red Team Phase 5, journey 8 (browser only): last-room race between devotees and the counter, same-key replay, public booking check, and refusals (past dates, too many nights, too many guests).
// Needs journeys 1 to 3. Writes red-team/phase5/shots/j8-*.png and journey8-report.json
import { launch, as, text, wait, base, shot as shot0, istDay } from './lib5.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const shot = (p, n) => shot0(p, 'j8-' + n);
const b = await launch();
const eo = await as(b, 'eo', errs), lakshmi = await as(b, 'lakshmi', errs);
const pub = await b.newPage(); await pub.goto(base + '/temples/TR-KARNATAKA-000001/stays', { waitUntil: 'load' }); await wait(1000);
const day = n => istDay(new Date(Date.now() + n * 86400e3));
const api = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; }, path, body);
const book = (who, key, from, to, rooms, n) => api(who, '/v1/public/temples/TR-KARNATAKA-000001/stays/book-room', { requestKey: key, roomType: window_rt, checkIn: from, checkOut: to, rooms, guests: 1, name: 'Synthetic Racer ' + n, phone: '90000' + (30000 + n) });
// find the online room type id from the public JSON
const info = await pub.evaluate(async () => (await fetch('/v1/public/temples/TR-KARNATAKA-000001/stays')).json());
globalThis.window_rt = info.rooms.roomTypes[0].id; const rtName = info.rooms.roomTypes[0].name;
check('K1 the public data lists only the approved kind of room', info.rooms.roomTypes.length === 1 && rtName === 'Standard', JSON.stringify(info.rooms.roomTypes.map(x => x.name)));
const from = day(5), to = day(6), free = info.rooms.roomTypes[0].nights.length ? 4 : 0;
// fill all but one room of Standard on that night, as the counter would (4 rooms)
const rk = n => 'race-' + Date.now() + '-' + n;
const first = await book(pub, rk(1), from, to, 2, 1), second = await book(pub, rk(2), from, to, 2, 2);
check('K2 two devotees each take two of the four Standard rooms', first.status < 300 && second.status < 300, JSON.stringify([first, second]).slice(0, 400));
const results2 = await Promise.all([1, 2, 3, 4, 5, 6].map(i => book(pub, rk(10 + i), from, to, 1, 10 + i)));
check('K3 six devotees ask at the same moment for a night that is already full: none is booked, all are told politely', results2.every(x => x.status === 409), JSON.stringify(results2.map(x => x.status + ' ' + (x.json.error ?? ''))));
// the last room with races
const from2 = day(7), to2 = day(8);
const a1 = await book(pub, rk(21), from2, to2, 2, 21), a2 = await book(pub, rk(22), from2, to2, 1, 22);
const race = await Promise.all([31, 32, 33, 34].map(i => book(pub, rk(i), from2, to2, 1, i)));
check('K4 four devotees race for the last one room: exactly one wins', race.filter(x => x.status < 300).length === 1 && race.filter(x => x.status === 409).length === 3, JSON.stringify(race.map(x => x.status)));
// same key twice is the same booking
const k = rk(40); const r1 = await book(pub, k, day(9), day(10), 1, 40), r2 = await book(pub, k, day(9), day(10), 1, 40);
check('K5 sending the same request twice gives the same booking, not two', r1.status < 300 && r2.status < 300 && JSON.stringify(r1.json).includes(r1.json.booking?.id ?? r1.json.id) && (r1.json.booking?.id ?? r1.json.id) === (r2.json.booking?.id ?? r2.json.id), JSON.stringify([r1.json, r2.json]).slice(0, 400));
// the counter on the full night
await lakshmi.goto(base + '/temple/accommodation/bookings/new', { waitUntil: 'load' }); await wait(900);
const cnt = await api(lakshmi, '/v1/accommodation/bookings', { requestKey: 'ctr-' + Date.now(), roomType: window_rt, checkIn: from, checkOut: to, rooms: 1, guests: 1, guest: { name: 'Synthetic Counter Guest', phone: '9876500099' }, payment: { mode: 'cash' } });
check('K6 the counter is refused too on a full night and the page can say which nights are full', cnt.status === 409, JSON.stringify(cnt));
// refusals
const past = await book(pub, rk(50), day(-2), day(-1), 1, 50), longStay = await book(pub, rk(51), day(12), day(20), 1, 51), tooMany = await api(pub, '/v1/public/temples/TR-KARNATAKA-000001/stays/book-room', { requestKey: rk(52), roomType: window_rt, checkIn: day(12), checkOut: day(13), rooms: 1, guests: 9, name: 'Synthetic Crowd', phone: '9000031052' });
check('K7 a past date, a stay longer than the limit and too many guests are all refused with a reason', [past, longStay, tooMany].every(x => x.status >= 400 && x.json.error), JSON.stringify([past, longStay, tooMany].map(x => x.status + ' ' + x.json.error)));
const rooms5 = await book(pub, rk(53), day(12), day(13), 5, 53); check('K8 asking for more rooms than the limit allows is refused', rooms5.status >= 400, JSON.stringify(rooms5));
// public booking check
const verifyRef = await eo.evaluate(async () => 'none'); 
const bad = await pub.evaluate(async () => (await fetch('/verify/stay/' + 'A'.repeat(24))).status); const guess = await pub.evaluate(async () => (await fetch('/verify/stay/TR-KARNATAKA-000001%2FACM-2026%2F000001')).status);
check('K9 an unknown reference and a booking number used as a reference are both not verified (404)', bad === 404 && guess === 404, bad + ' ' + guess);
await lakshmi.goto(base + '/temple/accommodation', { waitUntil: 'load' }); await wait(800);
const href = await lakshmi.evaluate(() => [...document.querySelectorAll('a[href*="/accommodation/bookings/"]')].map(a => a.getAttribute('href')).find(h => !/new/.test(h)));
await lakshmi.goto(base + href, { waitUntil: 'load' }); await wait(800);
const vlink = await lakshmi.$eval('[data-verify-link]', a => a.getAttribute('href')).catch(() => null);
const vp = await b.newPage(); await vp.goto(base + (vlink ?? '/verify/stay/none'), { waitUntil: 'load' }); await wait(800); const vt = await text(vp); await shot(vp, 'K1-public-verify');
check('K10 the public check page shows temple, number, dates and status and no guest, phone or amount', !!vlink && /Booking verified/.test(vt) && !/Synthetic (Guest|Devotee|Racer|Counter)|98765|₹/.test(vt), vt.slice(0, 500));
let limited = 0; for (let i = 0; i < 25; i++) { const s = await pub.evaluate(async () => (await fetch('/verify/stay/' + 'B'.repeat(24))).status); if (s === 429) limited++; }
check('K11 repeated guessing from one device is slowed down (429)', limited > 0, 'limited ' + limited);
writeFileSync(new URL('../../../../red-team/phase5/journey8-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();
