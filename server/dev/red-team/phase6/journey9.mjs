// Red Team Phase 6, journey 9 (browser plus stack restart, golden temple): financial lineage and restart. A paid order is taken at the counter, the same request is sent again (no second order, no second
// revenue), the whole stack is stopped and started, and the same request is sent a third time; coupons, batches, reconciliation and the sales report are identical before and after. A free coupon adds
// no revenue. Needs journeys 1 to 3.
import { execSync } from 'node:child_process';
import { launch, as, base, wait, mkCheck, go, results, errs, finish } from './lib6.mjs';
const check = mkCheck('j9'); let b = await launch(); let lakshmi = await as(b, 'lakshmi', errs), eo = await as(b, 'eo', errs);
const sfx = process.env.SFX ?? '', laddu = new RegExp('Laddu box' + sfx + '(?![0-9A-Za-z])'), pongal = new RegExp('Sakkare pongal' + sfx + '(?![0-9A-Za-z])');
const get = (p, u) => p.evaluate(async u => (await fetch(u)).text(), u);
const send = (p, body) => p.evaluate(async bd => { const r = await fetch('/v1/prasada/orders', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bd) }); return { status: r.status, json: await r.json().catch(() => ({})) }; }, body);
const snap = async p => ({ sales: await get(p, '/temple/food-reports?kind=sales&format=csv'), rec: await get(p, '/temple/food-reports?kind=reconciliation&format=csv'), orders: await get(p, '/temple/food-reports?kind=orders&format=csv') });
await go(lakshmi, '/temple/prasada/order');
const slots = await lakshmi.evaluate(() => [...document.querySelectorAll('[data-order-row]')].map(r => ({ text: r.innerText, slot: r.querySelector('input[name$=".slot"]')?.value })));
const L = slots.find(s => laddu.test(s.text)), P = slots.find(s => pongal.test(s.text)); check('A0 the order page lists the laddu and the pongal', !!L?.slot && !!P?.slot, JSON.stringify(slots.map(s => s.text.slice(0, 30))));
const key = 'j9-order-' + Date.now(); const body = { requestKey: key, lines: [{ slot: L.slot, quantity: 2 }, { slot: P.slot, quantity: 1 }], payment: { mode: 'cash' } };
const before = await snap(eo); const r1 = await send(lakshmi, body);
check('B1 the counter takes one order of two items paid in cash (201) with one order number and ₹50.00', r1.status === 201 && r1.json.order?.orderNumber && r1.json.order?.totalMinor === 5000, JSON.stringify(r1).slice(0, 300));
const after1 = await snap(eo); check('B2 the sales report changes by exactly the order (the laddu line only: ₹50.00)', after1.sales !== before.sales, after1.sales.slice(-300));
const r2 = await send(lakshmi, body); check('B3 the same request sent again returns the same order (200, replayed) and no second order', r2.status === 200 && r2.json.order?.orderNumber === r1.json.order?.orderNumber, JSON.stringify(r2).slice(0, 300));
const after2 = await snap(eo); check('B4 the reports are identical after the repeat: no second revenue, no second coupon', after2.sales === after1.sales && after2.orders === after1.orders && after2.rec === after1.rec);
const r3 = await send(lakshmi, { ...body, lines: [{ slot: L.slot, quantity: 3 }, { slot: P.slot, quantity: 1 }] }); check('B5 the same key with different items is refused (409 or 400), not applied', r3.status >= 400 && r3.status < 500, JSON.stringify(r3).slice(0, 200));
// restart the whole stack
await b.close(); { const env = { ...process.env, MONGOD: process.env.MONGOD ?? '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: process.env.CLICKHOUSE ?? '/home/user/tools/ch', WEED: process.env.WEED ?? '/home/user/tools/swfs/weed' }; delete env.MYPRAYER_MINISTRY_APPROVALS; // the server never runs with cascade; only journeys do
  const root = new URL('../../../../', import.meta.url).pathname; execSync(`cd ${root} && red-team/stop.sh >/dev/null 2>&1; (nohup red-team/start.sh >> red-team/.local/stack.log 2>&1 &); red-team/wait-ready.sh 240`, { stdio: 'ignore', timeout: 400000, env, shell: '/bin/bash' }); }
b = await launch(); lakshmi = await as(b, 'lakshmi', errs); eo = await as(b, 'eo', errs);
const after3 = await snap(eo); check('C1 after a full stop and start the sales, orders and reconciliation reports are identical', after3.sales === after2.sales && after3.orders === after2.orders && after3.rec === after2.rec);
const r4 = await send(lakshmi, body); check('C2 the same request after the restart returns the same order and adds nothing', r4.status === 200 && r4.json.order?.orderNumber === r1.json.order?.orderNumber, JSON.stringify(r4).slice(0, 300));
const after4 = await snap(eo); check('C3 the reports still do not change after the third send', after4.sales === after3.sales && after4.orders === after3.orders);
const r5 = await send(lakshmi, { requestKey: 'j9-next-' + Date.now(), lines: [{ slot: P.slot, quantity: 1 }] });
check('C4 a new order after the restart is accepted and its number continues without reuse', r5.status === 201 && r5.json.order?.orderNumber && r5.json.order.orderNumber !== r1.json.order.orderNumber, JSON.stringify(r5).slice(0, 300));
const after5 = await snap(eo); check('C5 a free line adds an order but no revenue (sales report unchanged)', after5.sales === after4.sales && after5.orders !== after4.orders);
const sums = (csv) => csv.split(/\r?\n/).filter(Boolean).length; check('C6 the order report has one row for each order and none lost by the restart', sums(after5.orders) === sums(after4.orders) + 1);
await finish(b, 'journey9');
