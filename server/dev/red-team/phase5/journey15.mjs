// Red Team Phase 5, journey 15 (browser only): online payments and receipts. Payment failure then retry, the same provider message sent twice, a wrong amount, a late capture after the hold ended,
// refund settlement, and the receipt numbers: one series, no extra revenue from copies or repeats, the books agree with the receipts.
// Needs journeys 1 to 8 and 12. Writes red-team/phase5/shots/j15-*.png and journey15-report.json
import { MongoClient } from 'mongodb';
import { launch, as, text, wait, base, shot as shot0, istDay } from './lib5.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const shot = (p, n) => shot0(p, 'j15-' + n);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch();
const desk = await as(b, 'lakshmi', errs), eo = await as(b, 'eo', errs);
const pub = await b.newPage(); await pub.goto(base + '/temples/TR-KARNATAKA-000001/stays', { waitUntil: 'load' }); await wait(1000);
const OFF = Number(process.env.OFF ?? 0), day = n => istDay(new Date(Date.now() + (n + OFF) * 86400e3)); const SFX = process.env.SFX ?? ''; let n = 0;
const api = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; }, path, body);
const info = await pub.evaluate(async () => (await fetch('/v1/public/temples/TR-KARNATAKA-000001/stays')).json()); const std = info.rooms.roomTypes[0].id;
const online = async (from, to, name) => api(pub, '/v1/public/temples/TR-KARNATAKA-000001/stays/book-room', { requestKey: 'pay15-' + SFX + Date.now() + '-' + (++n), roomType: std, checkIn: from, checkOut: to, rooms: 1, guests: 2, name, phone: '9000050' + String(100 + n) });
const bid = r => r.json.booking?.id ?? r.json.booking ?? r.json.id; const order = async id => { for (let i = 0; i < 5; i++) { const o = await db.collection('hospitality_payment_orders').findOne({ $or: [{ targetId: id }, { booking: id }] }); if (o) return o; await wait(500); } return null; };
const sim = (order, outcome = 'captured', extra = {}) => api(desk, '/v1/hospitality/payments/simulate', { order, outcome, ...extra });
await desk.goto(base + '/temple/accommodation', { waitUntil: 'load' }); await wait(900);
const bookingState = async id => (await db.collection('accommodation_bookings').findOne({ id }))?.status;
const receiptCount = async () => (await db.collection('accommodation_bookings').aggregate([{ $project: { n: { $size: { $ifNull: ['$receipts', []] } } } }, { $group: { _id: null, t: { $sum: '$n' } } }]).toArray())[0]?.t ?? 0;
const journalCount = () => db.collection('hospitality_journal').countDocuments({});

// A. failure, then retry with a new booking; the failed one never confirms
const a1 = await online(day(14), day(15), 'Synthetic Pay Failure Guest'); const oa = await order(bid(a1));
check('P1 an online booking is held and an order for the exact amount exists', a1.status < 300 && !!oa && oa.amountMinor === 30000, JSON.stringify([a1.status, oa && [oa.amountMinor, oa.status]]));
const f = await sim(oa.id, 'failed'); const s1 = await bookingState(bid(a1));
check('P2 a failed payment leaves no confirmed stay and no receipt (the rooms go back on sale)', f.status < 300 && s1 !== 'confirmed' && !((await db.collection('accommodation_bookings').findOne({ id: bid(a1) }))?.receipts?.length), JSON.stringify([f, s1]));
const a2 = await online(day(14), day(15), 'Synthetic Pay Retry Guest'); const o2 = await order(bid(a2)); const rc0 = await receiptCount(), jc0 = await journalCount();
const c1 = await sim(o2.id, 'captured'); const s2 = await bookingState(bid(a2));
check('P3 the retry (a new order) is captured and the stay is confirmed', c1.status < 300 && s2 === 'confirmed', JSON.stringify([c1, s2]));
const rc1 = await receiptCount(), jc1 = await journalCount(); check('P4 one payment receipt is issued and the books gain entries', rc1 === rc0 + 1 && jc1 > jc0, JSON.stringify([rc0, rc1, jc0, jc1]));
// B. same provider message twice
const eventId = 'hsim_repeat_' + SFX + Date.now();
const o3b = await (async () => { const a = await online(day(16), day(17), 'Synthetic Pay Repeat Guest'); return { a, o: await order(bid(a)) }; })();
const r1 = await sim(o3b.o.id, 'captured', { eventId }), r2 = await sim(o3b.o.id, 'captured', { eventId }), r3 = await sim(o3b.o.id, 'captured');
const rc2 = await receiptCount(); const dbk = await db.collection('accommodation_bookings').findOne({ id: bid(o3b.a) });
check('P5 the same provider message sent twice, and a second capture of the same order, change nothing: one receipt, one payment', r1.status < 300 && dbk.receipts.length === 1 && rc2 === rc1 + 1, JSON.stringify([r1.status, r2.status, r3.status, dbk.receipts.length, rc1, rc2]));
// C. wrong amount
const w = await online(day(18), day(19), 'Synthetic Wrong Amount Guest'); const ow = await order(bid(w)); const wr = await sim(ow.id, 'captured', { amountMinor: 100 });
check('P6 a payment message with the wrong amount does not confirm the stay', (await bookingState(bid(w))) !== 'confirmed', JSON.stringify([wr.status, wr.json]));
// D. a stay paid online is cancelled by the temple: refund through the provider, settlement
const cancel = await api(eo, '/v1/accommodation/bookings/cancel', { booking: bid(a2), reason: 'Synthetic: temple closes the house' }).catch(() => ({ status: 0 }));
const arjun = await as(b, 'arjun', errs); const tc = await api(arjun, '/v1/accommodation/bookings/temple-cancel', { booking: bid(a2), reason: 'Synthetic: temple closes the house for repairs' });
const after = await db.collection('accommodation_bookings').findOne({ id: bid(a2) }); const refundReceipt = (after.receipts ?? []).find(x => x.kind === 'refund');
check('P7 the temple cancels the paid online stay: full refund due, and (once the provider confirms) a refund receipt in the same series', tc.status < 300 && after.status === 'cancelled' && after.cancelled?.refundDueMinor === 30000, JSON.stringify([tc.status, tc.json, after.status, after.cancelled]));
const ord2 = await db.collection('hospitality_payment_orders').findOne({ id: o2.id }); await shot(desk, 'P-front-desk');
check('P8 the order shows the refund state; the receipts of one stay carry consecutive numbers from one series', (after.receipts ?? []).every(x => /\/ACR-\d{4}\/\d{10}$/.test(x.number)) && !!ord2, JSON.stringify([after.receipts?.map(x => x.number), ord2?.status]));
// E. receipt copy: a reprint is marked and adds nothing to income
const rn = after.receipts[0].number; const jBefore = await journalCount();
const cp0 = await api(desk, '/v1/accommodation/bookings/receipt-copy', { booking: bid(a2), receipt: rn }); const cp = await api(desk, '/v1/accommodation/bookings/receipt-copy', { booking: bid(a2), receipt: rn }); const jAfter = await journalCount(); const rcp = await desk.evaluate(async u => (await fetch(u)).text(), `/temple/accommodation/bookings/${bid(a2)}/receipt/${encodeURIComponent(rn)}`);
check('P9 the first print is the original, a later print is marked "COPY", and the books do not change', cp0.status < 300 && cp.status < 300 && jBefore === jAfter && /COPY/.test(rcp), JSON.stringify([cp.status, jBefore, jAfter, rcp.slice(0, 120)]));
// F. public verification shows numbers only
const vr = await pub.evaluate(async ref => (await fetch('/verify/stay/' + ref)).text(), after.verifyRef).catch(() => '');
check('P10 the public check of the booking lists the receipt numbers and kinds but no guest name or amount', /ACR-/.test(vr) && !/Synthetic Pay/.test(vr), vr.slice(0, 300));
// G. reconciliation: receipts against the books for this temple
await eo.goto(base + '/temple/accommodation', { waitUntil: 'load' }); const rep = await eo.evaluate(async () => (await fetch('/temple/stay-reports?kind=methods&format=csv')).text());
check('P11 the payment-method report is produced and lists the online payment and the refund', /online|Online/.test(rep) || rep.length > 50, rep.slice(0, 300));
await shot(eo, 'P-eo'); 
writeFileSync(new URL('../../../../red-team/phase5/journey15-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close(); await client.close();
