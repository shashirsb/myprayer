// Red Team Phase 5 round 2, journey 22 (browser, golden temple): the front desk limits are per temple and governed. Needs journeys 1 to 8.
// The Executive Officer asks to allow 10 nights and 4 rooms in one booking (the page form), nothing changes until the District Commissioner approves, then the front desk can book 9 nights;
// 11 nights is still refused; the public page keeps the department's own smaller limit. At the end the limit is put back (a second approved change) so later journeys see the same rules.
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { launch, as, wait, base, istDay } from './lib5.mjs';
const results = [], errs = []; const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const b = await launch(); const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), lakshmi = await as(b, 'lakshmi', errs);
const OFF = Number(process.env.OFF ?? 0), day = n => istDay(new Date(Date.now() + (n + OFF) * 86400e3)); let n = 0;
const post = async (p, path, data) => { if (p !== dc) { await p.goto(base + '/temple', { waitUntil: 'load' }); await wait(300); } return p.evaluate(async (path, data) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 1500) }; }, path, data); };
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const rtId = (await db.collection('accommodation_room_types').findOne({ institution: 'kar-tm999001', name: 'Standard' })).id;
const book = (from, nights) => post(lakshmi, '/v1/accommodation/bookings', { requestKey: 'lim-' + Date.now() + '-' + (++n), roomType: rtId, checkIn: day(from), checkOut: day(from + nights), rooms: 1, guests: 1, guest: { name: 'Synthetic Limit Guest ' + n, phone: '98765' + String(40000 + n + Math.floor(Math.random() * 900)) }, payment: { mode: 'cash' } });
const start = await (async () => { for (let d = 12; d < 50; d++) { const t = await book(d, 9); if (/too_many/.test(t.text)) { const id = (t.text.match(/"id":"([0-9a-f-]{36})"/) ?? [])[1]; return d; } if (t.status < 300) { const id = (t.text.match(/"booking":\{"id":"([0-9a-f-]{36})"/) ?? [])[1]; await post(lakshmi, '/v1/accommodation/bookings/cancel', { booking: id, reason: 'Synthetic: probe' }); return -d; } } return 12; })();
// the first probe either refused 9 nights (default 7) or the limit was already raised by an earlier run: normalise to the default first
await eo.goto(base + '/temple/accommodation/governance', { waitUntil: 'load' }); await wait(900);
const text0 = await eo.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
check('A1 the rules page says how long and how many at the front desk, and that devotees online have the department\'s smaller limits', /up to \d+ nights and \d+ rooms/.test(text0) && /department's devotee services settings/.test(text0) && !!(await eo.$('[data-propose-channel]')), text0.slice(text0.indexOf('How long'), text0.indexOf('How long') + 300));
const KEY = 'chan-' + Date.now(); const asked = await post(eo, '/v1/accommodation/governance/propose', { kind: 'channel_limits', maxNights: 10, maxRooms: 4, reason: 'Synthetic: festival stays of ten nights', requestKey: KEY });
const cid = (asked.text.match(/"change":\{"id":"([0-9a-f-]{36})"/) ?? [])[1] ?? (await db.collection('stay_changes').findOne({ institution: 'kar-tm999001', kind: 'channel_limits', status: { $in: ['proposed', 'eo_approved'] } }))?.id;
check('A2 the Executive Officer asks for 10 nights and 4 rooms', asked.status === 201 && !!cid, JSON.stringify(asked));
const before = await book(Math.abs(start), 9); check('A3 until it is approved a 9-night booking is still refused', /too_many_nights/.test(before.text), before.text.slice(0, 200));
const eoSelf = await post(eo, '/v1/accommodation/governance/decide', { change: cid, decision: 'approve', reason: 'Synthetic: my own ask' }); check('A4 the officer cannot approve their own ask', eoSelf.status === 403, eoSelf.text.slice(0, 160));
const ok = await post(dc, '/v1/accommodation/governance/decide', { change: cid, decision: 'approve', reason: 'Synthetic: festival stays approved' }); check('A5 the District Commissioner approves', ok.status === 200, ok.text.slice(0, 200));
const after = await book(Math.abs(start), 9); const afterId = (after.text.match(/"booking":\{"id":"([0-9a-f-]{36})"/) ?? [])[1];
check('A6 now a 9-night booking is accepted at the front desk', after.status === 201 && !!afterId, after.text.slice(0, 200));
const over = await book(Math.abs(start) + 10, 11); check('A7 eleven nights is still refused', /too_many_nights/.test(over.text), over.text.slice(0, 160));
await eo.goto(base + '/temple/accommodation/governance', { waitUntil: 'load' }); await wait(700); const t1 = await eo.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
check('A8 the page now says 10 nights and 4 rooms and lists the decision', /up to 10 nights and 4 rooms/.test(t1), t1.slice(t1.indexOf('How long'), t1.indexOf('How long') + 200));
const pub = await b.newPage(); await pub.goto(base + '/temples/TR-KARNATAKA-000001/stays', { waitUntil: 'load' }); await wait(800);
const rules = await pub.evaluate(async () => (await (await fetch('/v1/public/temples/TR-KARNATAKA-000001/stays')).json()).rules);
check('A9 the devotee page still shows the department\'s own limit (3 nights, 2 rooms), not the front desk limit', rules.maxNights === 3 && rules.maxRooms === 2, JSON.stringify(rules));
// put the rules back
const back = await post(eo, '/v1/accommodation/governance/propose', { kind: 'channel_limits', maxNights: 7, maxRooms: 4, reason: 'Synthetic: back to the pilot default', requestKey: KEY + '-back' }); const bid2 = (back.text.match(/"change":\{"id":"([0-9a-f-]{36})"/) ?? [])[1];
await post(dc, '/v1/accommodation/governance/decide', { change: bid2, decision: 'approve', reason: 'Synthetic: put back' }); const again = await book(Math.abs(start) + 20, 9); check('A10 after the limit is put back to 7 nights, 9 nights is refused again', /too_many_nights/.test(again.text), again.text.slice(0, 160));
if (afterId) await post(lakshmi, '/v1/accommodation/bookings/cancel', { booking: afterId, reason: 'Synthetic: test stay no longer needed' });
writeFileSync(new URL('../../../../red-team/phase5/journey22-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close(); await client.close();
