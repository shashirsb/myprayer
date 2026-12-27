// Red Team Phase 6 round 2, journey 17 (browser, golden temple, controlled failure injection): outages and restarts.
// A. the network drops after the request reached the server: the same request key brings back the same coupon, the same serving and the same cancellation, never a second one.
// B. the server is killed (kill -9) while the Executive Officer records a payment reversal and a worker serves at the same time: after the restart each coupon is in one clear state,
//    the serving time's counts add up, and the repeated requests change nothing.
// Payment-provider outage cases (failed, pending, late, repeated) for coupons are covered by the practice-payment flow in journey 5; storage outage does not apply: the food registration and
// the kitchen delivery keep a number and no uploaded document. Usage (golden, after journeys 1 to 3): node dev/red-team/phase6/journey17.mjs
import { MongoClient } from 'mongodb';
import { execSync, spawn } from 'node:child_process';
import { launch, as, wait, base, mkCheck, go, watch, finish, submitForm, okPost, fullText, day } from './lib6.mjs';
const check = mkCheck('j17'); const posts = []; const e = [];
const ROOT = new URL('../../../../', import.meta.url).pathname; const LOCAL = ROOT + 'red-team/.local';
const ENV = { ...process.env, MONGOD: process.env.MONGOD ?? '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: process.env.CLICKHOUSE ?? '/home/user/tools/ch', WEED: process.env.WEED ?? '/home/user/tools/swfs/weed' }; delete ENV.MYPRAYER_MINISTRY_APPROVALS;
const killServer = () => { try { execSync(`kill -9 $(head -1 ${LOCAL}/pids/server.pid)`); } catch {} };
const restartServer = async () => { spawn('bash', ['-c', `cd ${ROOT} && nohup red-team/start.sh >> ${LOCAL}/stack.log 2>&1`], { env: ENV, detached: true, stdio: 'ignore' }).unref(); await wait(8000); execSync(`${ROOT}red-team/wait-ready.sh 240`, { env: ENV, timeout: 260000 }); };
const sfx = process.env.SFX ?? '';
let b = await launch(); let arjun, eo, lakshmi, devaraj;
const sig = async () => { arjun = await as(b, 'arjun', e); eo = await as(b, 'eo', e); lakshmi = await as(b, 'lakshmi', e); devaraj = await as(b, 'devaraj', e); for (const p of [arjun, eo, lakshmi, devaraj]) watch(p, posts); };
await sig();
const post = async (p, path, data) => { for (let i = 0; ; i++) { try { await p.goto(base + '/temple', { waitUntil: 'load' }); await wait(300); return await p.evaluate(async (path, data) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, data); } catch (x) { if (i > 3) return { status: 0, body: { error: String(x).slice(0, 100) } }; await wait(2000); } } };
const name = 'Outage packet' + sfx; let r;
await go(arjun, '/temple/prasada/setup'); const o = await post(arjun, '/v1/prasada/offerings', { code: 'OUTP' + sfx, name, kind: 'prasada', unit: 'packet', charge: 'paid', serviceClass: 'paid_prasada', perReservationLimit: 4 });
check('A0 a paid item is added', o.status === 201, JSON.stringify(o).slice(0, 200));
await go(arjun, '/temple/prasada/setup'); r = await submitForm(arjun, posts, 'rate-propose', { target: { text: name }, amount: '10', effectiveFrom: day(0), reason: 'Price (synthetic)' }); await go(eo, '/temple/prasada');
let i = await eo.evaluate(n => [...document.querySelectorAll('form[data-form=rate-approve]')].findIndex(f => (f.closest('tr,li,section')?.innerText ?? '').replace(/\s+/g, ' ').includes(n)), name); if (i < 0) { await go(eo, '/temple/prasada/setup'); i = await eo.evaluate(n => [...document.querySelectorAll('form[data-form=rate-approve]')].findIndex(f => (f.closest('tr,li,section')?.innerText ?? '').replace(/\s+/g, ' ').includes(n)), name); }
r = await submitForm(eo, posts, 'rate-approve', { reason: 'Checked (synthetic)' }, { nth: Math.max(i, 0) }); check('A1 its price ₹10 is approved', okPost(r, /rates\/decide/), JSON.stringify(r).slice(0, 200));
const s = await post(arjun, '/v1/prasada/slots', { offering: o.body.offering?.id, date: day(0), start: '00:05', end: '23:55', capacity: 40 }); const sid = s.body.slot?.id; check('A2 its serving time is added', s.status === 201 && !!sid, JSON.stringify(s).slice(0, 200));
// A. lost responses
const key = 'out-' + Date.now(); const q1 = await post(lakshmi, '/v1/prasada/orders', { requestKey: key, lines: [{ slot: sid, quantity: 2 }], payment: { mode: 'cash' } }); const q2 = await post(lakshmi, '/v1/prasada/orders', { requestKey: key, lines: [{ slot: sid, quantity: 2 }], payment: { mode: 'cash' } });
check('B1 the network drops after the order was made: the same request brings back the same coupon (no second coupon, no second payment)', q1.status === 201 && q2.status === 200 && q1.body.coupons?.[0]?.number === q2.body.coupons?.[0]?.number, JSON.stringify([q1.status, q2.status, q1.body.coupons?.[0]?.number, q2.body.coupons?.[0]?.number]));
const k = q1.body.coupons[0]; await go(devaraj, '/temple/prasada/serve?coupon=' + encodeURIComponent(k.number)); const fk = 'outf-' + Date.now(); const f1 = await post(devaraj, '/v1/prasada/fulfil', { coupon: k.id, requestKey: fk, quantity: 1 }); const f2 = await post(devaraj, '/v1/prasada/fulfil', { coupon: k.id, requestKey: fk, quantity: 1 });
check('B2 the same serving request sent twice serves one packet only', f1.status === 200 && f2.status === 200 && f2.body.coupon?.fulfilledQuantity === 1, JSON.stringify([f1.status, f2.status, f2.body.coupon?.fulfilledQuantity]));
const c1 = await post(lakshmi, '/v1/prasada/coupons/cancel', { coupon: k.id, reason: 'Kitchen ran short (synthetic)', cause: 'temple_non_supply' }); const c2 = await post(lakshmi, '/v1/prasada/coupons/cancel', { coupon: k.id, reason: 'Kitchen ran short (synthetic)', cause: 'temple_non_supply' });
check('B3 the same cancellation sent twice refunds once (₹10.00 for the one unserved packet)', c1.status === 200 && c2.status === 200 && c1.body.coupon?.cancelled?.refundDueMinor === 1000 && c2.body.replayed === true, JSON.stringify([c1.status, c2.status, c1.body.coupon?.cancelled?.refundDueMinor, c2.body.replayed]));
// B. kill the server during a reversal and a serving
const k2o = await post(lakshmi, '/v1/prasada/orders', { requestKey: 'out2-' + Date.now(), lines: [{ slot: sid, quantity: 2 }], payment: { mode: 'cash' } }); const kk = k2o.body.coupons[0];
const k3o = await post(lakshmi, '/v1/prasada/orders', { requestKey: 'out3-' + Date.now(), lines: [{ slot: sid, quantity: 2 }], payment: { mode: 'cash' } }); const k3 = k3o.body.coupons[0];
await go(devaraj, '/temple/prasada/serve?coupon=' + encodeURIComponent(k3.number)); await eo.goto(base + '/temple', { waitUntil: 'load' }); await go(devaraj, '/temple/prasada/serve?coupon=' + encodeURIComponent(k3.number));
const rev = eo.evaluate(async id => { try { const r = await fetch('/v1/prasada/coupons/reverse', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ coupon: id, reason: 'Chargeback reported (synthetic)' }) }); return r.status; } catch { return 'cut'; } }, kk.id);
const srv = devaraj.evaluate(async id => { try { const r = await fetch('/v1/prasada/fulfil', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ coupon: id, requestKey: 'outk-fixed', quantity: 1 }) }); return r.status; } catch { return 'cut'; } }, k3.id);
await wait(40); killServer(); const raced = await Promise.race([Promise.all([rev, srv]), wait(15000).then(() => 'timeout')]);
await restartServer(); await b.close(); b = await launch(); await sig();
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const coup = async id => db.collection('prasada_coupons').findOne({ id }); const c = (await coup(kk.id)); 
check('C1 after the restart the reversed coupon is in one clear state: either not reversed or reversed, with nothing half done', c && ((!c.paymentReversed && c.status === 'reserved') || (c.paymentReversed && c.status === 'cancelled')), JSON.stringify([raced, c?.status, !!c?.paymentReversed]).slice(0, 300));
await go(eo, '/temple/prasada/coupons/' + kk.id); const again = await post(eo, '/v1/prasada/coupons/reverse', { coupon: kk.id, reason: 'Chargeback reported (synthetic)' }); const c3 = await coup(kk.id);
check('C2 repeating the reversal ends with it recorded exactly once', c3?.paymentReversed && (again.status === 200 || again.status === 409), JSON.stringify([again.status, !!c3?.paymentReversed]));
const s3a = await post(devaraj, '/v1/prasada/fulfil', { coupon: k3.id, requestKey: 'outk-fixed', quantity: 1 }); const c4 = await coup(k3.id);
check('C3 repeating the interrupted serving request serves exactly one packet (not two, not none)', c4?.fulfilledQuantity === 1 && s3a.status === 200, JSON.stringify([s3a.status, c4?.fulfilledQuantity]));
const slotDoc = await db.collection('prasada_service_slots').findOne({ id: sid }); const live = (await db.collection('prasada_coupons').find({ slotId: sid }).toArray()).reduce((n, x) => n + x.quantity - (x.status === 'cancelled' ? (x.cancelled?.releasedQuantity ?? 0) : 0), 0);
check('C4 the serving time\'s given count equals the quantity on its coupons less what was released (stock reserved, served and released add up)', slotDoc?.allocated === live, JSON.stringify([slotDoc?.allocated, live]));
await client.close(); await finish(b, 'journey17');
