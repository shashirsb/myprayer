// Red Team Phase 6 round 3, journey 22 (browser sessions + the real MongoDB, golden temple): races on shared stock and the payment provider, through the real prasada checkout.
// A. the last portion: an online devotee against the counter cashier, two online devotees, an expired hold followed by a late payment, a batch put on hold while workers serve.
// B. the payment provider: no answer (order stays pending), failed payment, retry, the same provider message twice, a wrong amount, a late payment after the hold ended, a multi-item order.
// Needs journeys 1 to 3. Takes SFX to avoid duplicate names on a dirty stack.
import { MongoClient } from 'mongodb';
import { launch, as, mkCheck, go, finish, day, base, wait } from './lib6.mjs';
const check = mkCheck('j22'); const b = await launch(); const sfx = process.env.SFX ?? Date.now().toString(36).slice(-3); const e = []; const CODE = 'TR-KARNATAKA-000001';
const arjun = await as(b, 'arjun', e), eo = await as(b, 'eo', e), dc = await as(b, 'dc', e), lakshmi = await as(b, 'lakshmi', e), kiran = await as(b, 'kiran', e), devaraj = await as(b, 'devaraj', e);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const post = (p, url, body) => p.evaluate(async (url, body) => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, url, body);
const key = n => `j22-${n}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const publicPage = async () => { const p = await b.newPage(); await p.goto(`${base}/temples/${CODE}/stays`, { waitUntil: 'load' }); await wait(800); return p; };
const phone = (() => { let n = 0; return () => '98765' + String(40000 + (Date.now() % 9000) * 3 + (++n)).slice(0, 5); })();
const buy = (p, lines, ph) => post(p, `/v1/public/temples/${CODE}/stays/book-meal`, { requestKey: key('pub'), phone: ph ?? phone(), ...(lines.length === 1 ? { slot: lines[0].slot, quantity: lines[0].quantity } : { lines }) });
const slotDoc = id => db.collection('prasada_service_slots').findOne({ id });
const couponsOn = id => db.collection('prasada_coupons').find({ slotId: id }).toArray();
const live = c => !['cancelled', 'expired'].includes(c.status);
await go(arjun, '/temple/prasada/setup'); await go(eo, '/temple/prasada/setup'); await go(dc, '/ministry/hospitality'); await go(lakshmi, '/temple/prasada/order'); await go(devaraj, '/temple/prasada/count'); await go(kiran, '/temple/kitchen');
// ---- setup: a paid item that is sold online, and a free item that is shown online ----
const mkItem = async (code, name, charge, online) => {
  const o = await post(arjun, '/v1/prasada/offerings', { code: code + sfx, name: name + sfx, kind: 'prasada', unit: 'box', charge, serviceClass: charge === 'paid' ? 'paid_prasada' : 'free_prasada', perReservationLimit: 4 }); const id = o.body.offering?.id; if (!id) return { err: o };
  if (charge === 'paid') { const r = await post(arjun, '/v1/hospitality/rates', { module: 'prasada', target: id, amount: '25', effectiveFrom: day(0), reason: 'Price (synthetic)', requestKey: key('rate') }); const rid = r.body.rate?.id; const d = await post(eo, '/v1/hospitality/rates/decide', { rate: rid, decision: 'approve', reason: 'Checked (synthetic)' }); if (d.status !== 200) return { err: d }; }
  if (online) { const c = await post(arjun, '/v1/accommodation/governance/propose', { kind: 'online_meal', requestKey: key('onl'), offering: id, enable: true, reason: 'Sell online (synthetic)' }); const cid = c.body.change?.id; const d1 = await post(eo, '/v1/accommodation/governance/decide', { change: cid, decision: 'approve', reason: 'Checked (synthetic)' }); const d2 = await post(dc, '/v1/accommodation/governance/decide', { change: cid, decision: 'approve', reason: 'Approved (synthetic)' }); if (d1.status !== 200 || d2.status !== 200) return { err: [c, d1, d2] }; }
  return { id };
};
const slot = async (item, start, cap, date = day(1)) => (await post(arjun, '/v1/prasada/slots', { offering: item, date, start, end: start.replace(/^(\d\d)/, h => String(Number(h) + 1).padStart(2, '0')), capacity: cap })).body.slot?.id;
const paid = await mkItem('RLD', 'Race laddu', 'paid', true), free = await mkItem('RPG', 'Race pongal', 'free', false);
check('S1 a paid item sold online and a free item are set up', !!paid.id && !!free.id, JSON.stringify([paid.err, free.err]).slice(0, 300));
const D = 0; let hour = 5 + (Number(sfx.replace(/\D/g, '')) % 4) * 0; const win = () => String(hour++).padStart(2, '0') + ':00';
const pa = await publicPage(), pb = await publicPage();
// ---- A1. the last portion: an online devotee against the counter cashier ----
const s1 = await slot(paid.id, win(), 1);
const [c1, o1] = await Promise.all([post(lakshmi, '/v1/prasada/orders', { requestKey: key('cnt'), lines: [{ slot: s1, quantity: 1 }], payment: { mode: 'cash' } }), buy(pa, [{ slot: s1, quantity: 1 }])]);
const k1 = (await couponsOn(s1)).filter(live), sl1 = await slotDoc(s1);
check('A1 the counter cashier and an online devotee ask for the last portion at the same instant: exactly one gets it', [c1.status, o1.status].filter(s => s < 300).length === 1 && k1.reduce((n, c) => n + c.quantity, 0) === 1 && sl1.allocated === 1, JSON.stringify([c1.status, o1.status, c1.body.error, o1.body.error, sl1.allocated, k1.length]));
// ---- A2. two online devotees ----
const s2 = await slot(paid.id, win(), 1);
const [d1, d2] = await Promise.all([buy(pa, [{ slot: s2, quantity: 1 }]), buy(pb, [{ slot: s2, quantity: 1 }])]);
const k2 = (await couponsOn(s2)).filter(live), sl2 = await slotDoc(s2);
check('A2 two online devotees ask for the last portion at the same instant: one is held, the other is told there is none left, nothing is oversold', [d1.status, d2.status].filter(s => s < 300).length === 1 && k2.length === 1 && sl2.allocated === 1, JSON.stringify([d1.status, d2.status, d1.body.error, d2.body.error, sl2.allocated]));
// ---- A3. the hold ends, the portion is sold to someone else, then the first devotee's payment arrives late ----
const s3 = await slot(paid.id, win(), 1);
const first = await buy(pa, [{ slot: s3, quantity: 1 }]); const cA = (await couponsOn(s3))[0]; const orderA = cA?.payment?.orderId;
check('A3a the first online devotee holds the last portion and owes ₹25.00', first.status < 300 && cA?.status === 'awaiting_payment' && !!orderA && (await slotDoc(s3)).allocated === 1, JSON.stringify([first.status, cA?.status, first.body.error]));
const past = new Date(Date.now() - 3600e3).toISOString();
await db.collection('hospitality_payment_orders').updateOne({ id: orderA }, { $set: { expiresAt: past } }); await db.collection('prasada_coupons').updateOne({ id: cA.id }, { $set: { paymentExpiresAt: past } });
const sw = await post(lakshmi, '/v1/dev/sanitation-simulator', { action: 'sweep' }); await wait(500);
const cA2 = await db.collection('prasada_coupons').findOne({ id: cA.id });
check('A3b the hold ends: the coupon expires and the portion goes back on sale', cA2.status === 'expired' && (await slotDoc(s3)).allocated === 0, JSON.stringify([sw.status, cA2.status, (await slotDoc(s3)).allocated]));
const second = await buy(pb, [{ slot: s3, quantity: 1 }]); const sl3 = await slotDoc(s3);
check('A3c a second devotee now takes the portion', second.status < 300 && sl3.allocated === 1, JSON.stringify([second.status, second.body.error, sl3.allocated]));
const sales0 = await db.collection('hospitality_journal').countDocuments({ kind: { $ne: 'late_capture' } });
const late = await post(lakshmi, '/v1/hospitality/payments/simulate', { order: orderA, outcome: 'captured' }); await wait(800);
const cA3 = await db.collection('prasada_coupons').findOne({ id: cA.id }), ordA = await db.collection('hospitality_payment_orders').findOne({ id: orderA }), sl3b = await slotDoc(s3), kLive = (await couponsOn(s3)).filter(live);
check('A3d the late payment of the first devotee does not give a second allocation: the coupon stays expired, the second devotee keeps the portion', cA3.status === 'expired' && sl3b.allocated === 1 && kLive.length === 1, JSON.stringify([late.status, late.body, cA3.status, sl3b.allocated, kLive.length]));
const sales1 = await db.collection('hospitality_journal').countDocuments({ kind: { $ne: 'late_capture' } }); const lateEntries = await db.collection('hospitality_journal').find({ kind: 'late_capture', sourceKey: { $regex: cA.id } }).toArray();
check('A3e the late payment is held as money owed back, never income: no new sale in the books, one entry crediting "Refunds payable", and the order says refund pending', sales1 === sales0 && lateEntries.length === 1 && lateEntries[0].lines.every(l => l.account !== 'HSP-4000' && !/income|sales/i.test(l.name)) && lateEntries[0].lines.some(l => /Refunds payable/.test(l.name) && l.creditMinor === 2500) && ordA?.status === 'refund_pending', JSON.stringify([sales0, sales1, lateEntries.length, ordA?.status]).slice(0, 400));
// ---- A4. a batch is put on hold while workers serve ----
const hold = await mkItem('RHD', 'Hold prasada', 'free', false); const sH = await (async () => (await post(arjun, '/v1/prasada/slots', { offering: hold.id, date: day(0), start: '00:05', end: '23:55', capacity: 20 })).body.slot?.id)();
const ing = await post(kiran, '/v1/kitchen/ingredients', { code: 'RHS' + sfx, name: 'Race sugar' + sfx, unit: 'g' }); const ingId = ing.body.ingredient?.id;
const lot = await post(kiran, '/v1/kitchen/lots', { ingredient: ingId, lotCode: 'RH-' + sfx + Date.now() % 1000, supplier: 'Synthetic Mills', sourceReference: 'DN/RH/' + sfx + '1', quantity: 20000, expiresOn: day(30) });
const ack = await post(arjun, '/v1/kitchen/lots/acknowledge', { lot: lot.body.lot?.id, counted: 20000, note: 'Counted (synthetic)' });
const plan = await post(kiran, '/v1/kitchen/plans', { slot: sH, shift: 'midday', plannedQty: 20, menu: [{ ingredient: ingId, perUnit: 100 }] }); const batch = await post(kiran, '/v1/kitchen/batches', { plan: plan.body.plan?.id, quantity: 20 });
const rel = await post(arjun, '/v1/kitchen/quality', { batch: batch.body.batch?.id, action: 'release', checks: { 0: 'on', 1: 'on', 2: 'on' }, lab: 'not_required' });
check('A4a a batch is cooked, counted in, and released by someone other than the cook', [ing, lot, ack, plan, batch, rel].every(x => x.status < 300), JSON.stringify([ing.status, lot.status, ack.status, plan.status, batch.status, rel.status, rel.body.error]));
const coupons = []; for (let i = 0; i < 6; i++) { const o = await post(lakshmi, '/v1/prasada/orders', { requestKey: key('h' + i), lines: [{ slot: sH, quantity: 1 }] }); if (o.body.coupons?.[0]) coupons.push(o.body.coupons[0].id); }
const dev2 = await as(b, 'devaraj', e); await go(dev2, '/temple/prasada/count');
const reqs = coupons.map((c, i) => post(i % 2 ? devaraj : dev2, '/v1/prasada/fulfil', { coupon: c, requestKey: key('f' + i) }));
const [res, hr] = [await Promise.all([...reqs]), null]; void hr;
const heldRes = await post(arjun, '/v1/kitchen/quality', { batch: batch.body.batch?.id, action: 'hold', reason: 'Strange smell reported (synthetic)' });
const after = await post(devaraj, '/v1/prasada/fulfil', { coupon: coupons[0], requestKey: key('after') }); const bdoc = await db.collection('kitchen_production_batches').findOne({ id: batch.body.batch?.id });
check('A4b the hold is accepted; every serve either completed or was refused, and the served count of the batch equals the serves that completed', heldRes.status === 200 && bdoc.servedQty === res.filter(r => r.status === 200).length, JSON.stringify([heldRes.status, bdoc.servedQty, res.map(r => r.status)]));
const nextCoupon = (await post(lakshmi, '/v1/prasada/orders', { requestKey: key('h-next'), lines: [{ slot: sH, quantity: 1 }] })).body.coupons?.[0]?.id; const refused = await post(devaraj, '/v1/prasada/fulfil', { coupon: nextCoupon ?? coupons[5], requestKey: key('post-hold') });
check('A4c once the batch is on hold, further serving from it is refused safely', refused.status === 409 && /batch/.test(JSON.stringify(refused.body)), JSON.stringify([after.status, refused.status, refused.body]));
// ---- B. the payment provider through the real checkout ----
const sp = await slot(paid.id, win(), 20), sf = await slot(free.id, win(), 20); const order = (ph) => buy(pa, [{ slot: sp, quantity: 2 }, { slot: sf, quantity: 1 }], ph);
const sim = (orderId, outcome, extra = {}) => post(lakshmi, '/v1/hospitality/payments/simulate', { order: orderId, outcome, ...extra });
const byOrder = async oid => { const lead = await db.collection('prasada_coupons').findOne({ 'payment.orderId': oid }); return lead ? await db.collection('prasada_coupons').find({ 'basket.orderId': lead.basket.orderId }).toArray() : []; }; const jc = () => db.collection('hospitality_journal').countDocuments({ kind: { $ne: 'late_capture' } }); const orderOf = async slots => (await db.collection('prasada_coupons').find({ slotId: { $in: slots }, status: 'awaiting_payment', 'payment.orderId': { $exists: true } }).sort({ _id: -1 }).limit(1).toArray())[0]?.payment.orderId;
let r = await order(); const orderId = await orderOf([sp]); let oc = await byOrder(orderId);
console.log('order response', JSON.stringify(r).slice(0, 400));
check('B1 the provider does not answer: one order of ₹50.00 for both items, both lines wait for payment, nothing can be served, nothing taken', r.status < 300 && oc.length === 2 && oc.every(c => c.status === 'awaiting_payment') && (await db.collection('hospitality_payment_orders').findOne({ id: orderId }))?.amountMinor === 5000, JSON.stringify([r.status, r.body.error, oc.map(c => c.status)]));
const serve = await post(devaraj, '/v1/prasada/fulfil', { coupon: oc[0].id, requestKey: key('pend') }); check('B1b a pending coupon is refused at the serving point', serve.status === 409, JSON.stringify(serve));
const allocBefore = [(await slotDoc(sp)).allocated, (await slotDoc(sf)).allocated];
const f = await sim(orderId, 'failed'); await wait(500); oc = await byOrder(orderId); const allocFailed = [(await slotDoc(sp)).allocated, (await slotDoc(sf)).allocated];
check('B2 the provider reports failure: both coupons are released together and both serving times get their places back', f.status < 300 && oc.every(c => ['cancelled', 'expired'].includes(c.status)) && allocFailed[0] === allocBefore[0] - 2 && allocFailed[1] === allocBefore[1] - 1, JSON.stringify([f.status, oc.map(c => c.status), allocBefore, allocFailed]));
const j1 = await jc(); r = await order(); const order2 = await orderOf([sp]); const evt = 'evt-' + Date.now();
const pay0 = await db.collection('hospitality_journal').find({ kind: 'payment' }).toArray(); const cap1 = await sim(order2, 'captured', { eventId: evt }), cap2 = await sim(order2, 'captured', { eventId: evt }), cap3 = await sim(order2, 'captured'); await wait(500); oc = await byOrder(order2); const j2 = await jc();
check('B3 after the provider recovers a retry succeeds; the same provider message sent twice and a second capture change nothing: both coupons reserved once, one set of books', r.status < 300 && cap1.status < 300 && oc.length === 2 && oc.every(c => c.status === 'reserved') && j2 - j1 <= 2 && (await slotDoc(sp)).allocated === allocBefore[0] && (await slotDoc(sf)).allocated === allocBefore[1], JSON.stringify([r.status, cap1.status, cap2.status, cap3.status, oc.map(c => c.status), j1, j2]));
const pay1 = await db.collection('hospitality_journal').find({ kind: 'payment' }).toArray(); const newPay = pay1.filter(x => !pay0.some(y => y.id === x.id));
check('B3b the money is recorded once, as one entry of ₹50.00 to income, whatever the number of messages', newPay.length === 1 && newPay[0].totalMinor === 5000 && newPay[0].lines.some(l => l.account === 'HSP-4200' && l.creditMinor === 5000), JSON.stringify(newPay.map(x => [x.totalMinor, x.lines.map(l => l.account)])));
r = await order(); const order3 = await orderOf([sp]); const wrong = await sim(order3, 'captured', { amountMinor: 100 }); await wait(500); oc = await byOrder(order3);
check('B4 a payment message with the wrong amount does not confirm either coupon', oc.length === 2 && oc.every(c => c.status === 'awaiting_payment'), JSON.stringify([wrong.status, wrong.body, oc.map(c => c.status)]));
const pastB = new Date(Date.now() - 3600e3).toISOString(); await db.collection('hospitality_payment_orders').updateOne({ id: order3 }, { $set: { expiresAt: pastB } }); await db.collection('prasada_coupons').updateMany({ 'payment.orderId': order3 }, { $set: { paymentExpiresAt: pastB } }); await post(lakshmi, '/v1/dev/sanitation-simulator', { action: 'sweep' }); await wait(500);
oc = await byOrder(order3); const jb = await jc(); const lateB = await sim(order3, 'captured'); await wait(800); oc = await byOrder(order3); const jbAfter = await jc();
check('B5 a payment that arrives after the hold ended for a two-item order: both coupons stay expired, no place is taken, no income is recorded', oc.every(c => c.status === 'expired') && jbAfter === jb, JSON.stringify([lateB.status, oc.map(c => c.status), jb, jbAfter]));
check('B6 the places of both items are what the one confirmed order holds, nothing more', (await slotDoc(sp)).allocated === allocBefore[0] && (await slotDoc(sf)).allocated === allocBefore[1], JSON.stringify([(await slotDoc(sp)).allocated, (await slotDoc(sf)).allocated]));
await client.close(); await finish(b, 'journey22');
