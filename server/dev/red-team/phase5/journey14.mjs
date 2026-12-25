// Red Team Phase 5, journey 14 (browser only): true simultaneous requests. Two front desk devices and a devotee race for the last room; two devices race for the last dormitory bed;
// an extension races a new booking; a room just checked out cannot be given to the next guest before it is cleaned and checked. Exactly one winner every time.
// Needs journeys 1 to 8. Writes red-team/phase5/shots/j14-*.png and journey14-report.json
import { launch, as, text, wait, base, shot as shot0, istDay } from './lib5.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const b = await launch();
const desk1 = await as(b, 'lakshmi', errs), desk2 = await as(b, 'lakshmi', errs); // the same receptionist on two devices
const pub = await b.newPage(); await pub.goto(base + '/temples/TR-KARNATAKA-000001/stays', { waitUntil: 'load' }); await wait(1000);
const day = n => istDay(new Date(Date.now() + (n + Number(process.env.OFF ?? 0)) * 86400e3));
const api = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; }, path, body);
await desk1.goto(base + '/temple/accommodation/bookings/new', { waitUntil: 'load' }); await wait(900); await desk2.goto(base + '/temple/accommodation/bookings/new', { waitUntil: 'load' }); await wait(900);
const typeIds = await desk1.$$eval('input[name=roomType]', els => Object.fromEntries(els.map(e => [(e.closest('label')?.innerText ?? e.parentElement?.innerText ?? '').split('\n')[0].trim().replace(/\s+/g, ' '), e.value])));
const idOf = name => Object.entries(typeIds).find(([k]) => k.startsWith(name))?.[1];
const SFX = process.env.SFX ?? ''; let n = 0; const rk = () => 'race14-' + SFX + Date.now() + '-' + (++n);
const counter = (p, rt, from, to, rooms = 1, guestName = 'Synthetic Race Guest') => api(p, '/v1/accommodation/bookings', { requestKey: rk(), roomType: rt, checkIn: from, checkOut: to, rooms, guests: rooms, guest: { name: guestName + ' ' + (++n), phone: '98765' + String(10000 + n) }, payment: { mode: 'cash' } });
const online = (rt, from, to) => api(pub, '/v1/public/temples/TR-KARNATAKA-000001/stays/book-room', { requestKey: rk(), roomType: rt, checkIn: from, checkOut: to, rooms: 1, guests: 2, name: 'Synthetic Online Racer ' + (++n), phone: '90000' + String(40000 + n) });
const idOfBooking = r => (r.json.booking ?? r.json).id;
check('S0 the booking form lists the kinds of room for both devices', !!idOf('Standard') && !!idOf('Dormitory') && !!idOf('Family') && !!idOf('Basic'), JSON.stringify(typeIds));

// A. last Standard room: two devices and a devotee, four rounds
const std = idOf('Standard');
let wins = [];
for (let round = 0; round < 4; round++) {
  const from = day(30 + round), to = day(31 + round);
  const fill = await counter(desk1, std, from, to, 3);
  const res = await Promise.all([counter(desk1, std, from, to), counter(desk2, std, from, to), online(std, from, to)]);
  wins.push(res.map(x => x.status).join('/') + (fill.status < 300 ? '' : ' (fill failed ' + fill.status + ')'));
  check(`A${round + 1} round ${round + 1}: exactly one of two front desk devices and one devotee gets the last Standard room`, fill.status < 300 && res.filter(x => x.status < 300).length === 1 && res.filter(x => x.status === 409).length === 2, JSON.stringify(res.map(x => x.status + ' ' + (x.json.error ?? ''))));
}
// B. dormitory: last bed
const dorm = idOf('Dormitory');
for (let round = 0; round < 2; round++) {
  const from = day(40 + round), to = day(41 + round);
  const f1 = await counter(desk1, dorm, from, to, 4), f2 = await counter(desk1, dorm, from, to, 3), fill = { status: Math.max(f1.status, f2.status) };
  const res = await Promise.all([counter(desk1, dorm, from, to), counter(desk2, dorm, from, to)]);
  check(`B${round + 1} dormitory round ${round + 1}: seven of eight beds taken, two devices race for the last bed, one wins`, fill.status < 300 && res.filter(x => x.status < 300).length === 1 && res.filter(x => x.status === 409).length === 1, JSON.stringify([fill.status, ...res.map(x => x.status + ' ' + (x.json.error ?? ''))]));

}
// C. extension against a new booking for the last Family room
const fam = idOf('Family');
const A = await counter(desk1, fam, day(50), day(51)), C = await counter(desk1, fam, day(51), day(52));
check('C0 two Family bookings on consecutive nights (two rooms in all)', A.status < 300 && C.status < 300, JSON.stringify([A.status, C.status]));
const [ext, other] = await Promise.all([api(desk1, '/v1/accommodation/bookings/extend', { booking: idOfBooking(A), checkOut: day(52), payment: { mode: 'cash' } }), counter(desk2, fam, day(51), day(52))]);
check('C1 an extension and a new booking race for the same night: one wins, the other is told', [ext.status < 300, other.status < 300].filter(Boolean).length === 1, JSON.stringify([ext.status, ext.json.error, other.status, other.json.error]));
// D. checkout then immediate booking before cleaning
const basic = idOf('Basic');
const today0 = istDay(new Date()), tomorrow0 = istDay(new Date(Date.now() + 86400e3));
const first = await counter(desk1, basic, today0, tomorrow0);
check('D0 a Basic room is booked for today', first.status < 300, JSON.stringify(first));
const ci = await api(desk1, '/v1/accommodation/bookings/check-in', { booking: idOfBooking(first), roomLabels: '1' });
const co = ci.status < 300 ? await api(desk1, '/v1/accommodation/bookings/check-out', { booking: idOfBooking(first) }) : ci;
check('D1 the guest is checked in and out in one go', ci.status < 300 && co.status < 300, JSON.stringify([ci, co]).slice(0, 400));
const next = await counter(desk2, basic, today0, tomorrow0, 3);
check('D2 giving all three Basic rooms to the next guest today is refused while room 1 is not cleaned and checked (rooms_not_ready)', next.status === 409 && /rooms_not_ready|no_availability/.test(next.json.error ?? ''), JSON.stringify(next));
writeFileSync(new URL('../../../../red-team/phase5/journey14-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), rounds: wins, results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();
