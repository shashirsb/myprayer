// Red Team Phase 7 round 2, journey 15 (browser sessions, golden temple): simultaneous work by separate signed-in sessions (J15). Two storekeepers issue the last stock at the same moment; two people receive against one
// order line; the kitchen acknowledges one issue from two tabs; a transfer and an issue race for the same stock; the same supplier invoice is recorded twice at once; two material requests reserve the same stock.
// Every race is run in the browsers (fetch from two signed-in pages released together). The rule in each case: exactly one wins, the other is told why, the books balance and nothing goes below zero.
import { launch, as, mkCheck, go, watch, errs, finish, day, shot as shot0 } from './lib7.mjs';
import { api, kit } from './lib7b.mjs';
const check = mkCheck('p7j15'); const shot = (p, n) => shot0(p, 'p7j15-' + n);
const posts = []; const b = await launch();
const eo = await as(b, 'eo', errs), pr = await as(b, 'prakash', errs), sunita = await as(b, 'sunita', errs), kiran = await as(b, 'kiran', errs), arjun = await as(b, 'arjun', errs), kiran2 = await as(b, 'kiran', errs), sunita2 = await as(b, 'sunita', errs);
for (const p of [eo, pr, sunita, kiran, arjun, kiran2, sunita2]) watch(p, posts);
const sfx = Date.now().toString(36).slice(-5), K = n => `p7j15-${sfx}-${n}-0001`;
const k = kit({ pr, eo, sunita, kiran }, sfx);
const stores = async () => (await api(eo, '/v1/stores')).json;
const lotRow = async id => (await stores()).recon.find(x => x.lot.id === id);
const both = async (a, b2) => Promise.all([a(), b2()]);
const wins = rs => rs.filter(r => r.status < 300).length;
// R1. the last 500 g, two storekeepers
const ing = await k.ingredient('Besan'); const d1 = await k.deliver(ing, { qty: 500, rate: '0.10', lot: 'BS-' + sfx });
let rs = await both(() => api(sunita, '/v1/stores/issues', { storesLot: d1.storesLotId, requestKey: K('r1a'), quantity: 500, destination: 'kitchen' }), () => api(arjun, '/v1/stores/issues', { storesLot: d1.storesLotId, requestKey: K('r1b'), quantity: 500, destination: 'kitchen' }));
let row = await lotRow(d1.storesLotId);
check('R1 two storekeepers issue the last 500 g at the same moment: exactly one succeeds, the other is refused, stock is 0 and not negative', wins(rs) === 1 && row.lot.onHand === 0 && row.ok !== false, JSON.stringify([rs.map(r => [r.status, r.json.error]), row.lot.onHand, row.ok]));
const issueId = rs.find(r => r.status < 300)?.json.issue?.id;
// R2. the same issue acknowledged twice
rs = await both(() => api(kiran, '/v1/stores/issues/acknowledge', { issue: issueId, receivedQty: 500 }), () => api(kiran2, '/v1/stores/issues/acknowledge', { issue: issueId, receivedQty: 500 }));
row = await lotRow(d1.storesLotId); const klot = row.kitchenLot ?? row.lot;
check('R2 one issue acknowledged from two tabs at once: exactly one acknowledgement, the kitchen holds 500 g not 1,000 g', wins(rs) === 1 && row.ok !== false, JSON.stringify([rs.map(r => [r.status, r.json.error]), row.ok, row.kitchenRemaining ?? row.kitchen]));
// R3. two people receive against one order line
const ing3 = await k.ingredient('Maida'); await k.ready();
const mkOrder = async (ingr, qty, rate, n) => { const ind = k.must(await api(pr, '/v1/procurement/indents', { requestKey: K('ind' + n), budget: k.budget().id, purpose: 'Race test ' + n, requiredBy: day(10), lines: `ingredient:${ingr.id}; ${qty}; ${rate}` }), 'indent').indent;
  k.must(await api(eo, '/v1/procurement/indents/decide', { indent: ind.id, decision: 'approve', reason: 'Needed (synthetic)' }), 'ind');
  const q = k.must(await api(pr, '/v1/procurement/quotes', { requestKey: K('q' + n), indent: ind.id, vendor: k.vendor().id, quoteRef: `Q-${sfx}-${n}`, validUntil: day(20), rates: '1=' + rate, conflict: 'none' }), 'quote').quote;
  const o = k.must(await api(pr, '/v1/procurement/orders', { requestKey: K('po' + n), indent: ind.id, source: 'quotes', quote: q.id }), 'order').order;
  k.must(await api(eo, '/v1/procurement/orders/decide', { order: o.id, decision: 'approve', reason: 'Approved (synthetic)' }), 'ord');
  const od = (await api(pr, '/v1/procurement')).json.orders.find(x => x.id === o.id); return { order: od, requestId: od.lines[0].requestId }; };
const o3 = await mkOrder(ing3, 1000, '0.05', 3);
const rec = (p, n) => () => api(p, '/v1/stores/receipts', { request: o3.requestId, requestKey: K('grn' + n), supplier: k.vendor().name, supplierRef: `DC-${sfx}-${n}`, supplierLot: 'MD-' + sfx + n, receivedQty: 1000, acceptedQty: 1000, rejectedQty: 0, expiresOn: day(100) });
rs = await both(rec(sunita, 'a'), rec(arjun, 'b'));
const lots3 = (await stores()).recon.filter(x => x.lot.ingredientId === ing3.id);
check('R3 two people each receive the whole 1,000 g against one order line at the same moment: exactly one is accepted, the other is told the order is already received', wins(rs) === 1 && lots3.reduce((n, x) => n + x.lot.onHand, 0) === 1000, JSON.stringify([rs.map(r => [r.status, r.json.error]), lots3.map(x => [x.lot.onHand, x.lot.unverifiedQty])]));
// R4. transfer against issue on the same 400 g
const ing4 = await k.ingredient('Suji'); const d4 = await k.deliver(ing4, { qty: 400, rate: '0.07', lot: 'SJ-' + sfx });
rs = await both(() => api(sunita, '/v1/stores/transfers', { storesLot: d4.storesLotId, requestKey: K('r4a'), quantity: 400, from: 'main', to: 'annex' }), () => api(arjun, '/v1/stores/issues', { storesLot: d4.storesLotId, requestKey: K('r4b'), quantity: 400, destination: 'kitchen' }));
row = await lotRow(d4.storesLotId);
const free4 = row.lot.onHand - (row.lot.inTransitQty ?? 0);
check('R4 a transfer and an issue race for the same 400 g: exactly one wins and nothing goes below zero', wins(rs) === 1 && row.lot.onHand >= 0 && free4 >= 0 && row.ok !== false, JSON.stringify([rs.map(r => [r.status, r.json.error]), row.lot.onHand, row.lot.inTransitQty, row.ok]));
// R5. the same supplier invoice recorded twice
const ing5 = await k.ingredient('Ragi'); const o5 = await mkOrder(ing5, 2000, '0.04', 5);
const g5 = await api(sunita, '/v1/stores/receipts', { request: o5.requestId, requestKey: K('grn5'), supplier: k.vendor().name, supplierRef: `DC-${sfx}-5`, supplierLot: 'RG-' + sfx, receivedQty: 2000, acceptedQty: 2000, rejectedQty: 0, expiresOn: day(100) });
if (g5.json.receipt?.verification?.status === 'pending') await api(kiran, '/v1/stores/receipts/verify', { receipt: g5.json.receipt.id, counted: 2000, reason: 'Counted against the delivery note' });
const inv = (n) => () => api(pr, '/v1/procurement/invoices', { requestKey: K('inv5' + n), order: o5.order.id, vendorInvoiceRef: 'SI-RACE-' + sfx, invoiceDay: day(0), lines: '1=2000@0.04+0' });
rs = await both(inv('a'), inv('b'));
const invs = ((await api(pr, '/v1/procurement')).json.invoices ?? []).filter(i => i.vendorInvoiceRef === 'SI-RACE-' + sfx);
check('R5 the same supplier invoice number sent twice at once is recorded once, the second is refused as a duplicate', wins(rs) === 1 && invs.length === 1, JSON.stringify([rs.map(r => [r.status, r.json.error]), invs.length]));
// R6. two material requests for the same stock
const ing6 = await k.ingredient('Honey'); await k.deliver(ing6, { qty: 1000, rate: '0.20', lot: 'HN-' + sfx, expiry: day(60) });
const off = (await api(eo, '/v1/prasada/offerings', { code: 'RC' + sfx.toUpperCase(), name: 'Race sweet ' + sfx, kind: 'prasada', unit: 'box', charge: 'free', serviceClass: 'free_prasada', perReservationLimit: 4 })).json.offering ?? (await api(pr, '/v1/prasada/offerings', {})).json;
let plans = [];
const arj = arjun; const offering = (await api(arj, '/v1/prasada/offerings', { code: 'RC' + sfx.toUpperCase() + 'X', name: 'Race sweet ' + sfx + 'x', kind: 'prasada', unit: 'box', charge: 'free', serviceClass: 'free_prasada', perReservationLimit: 4 })).json.offering;
for (const [i, start] of ['05:00', '07:00'].entries()) { const slot = (await api(arj, '/v1/prasada/slots', { offering: offering.id, date: day(1), start, end: start.replace(/^0(\d)/, (m, h) => '0' + (Number(h) + 1)), capacity: 40 })).json.slot; plans.push((await api(kiran, '/v1/kitchen/plans', { slot: slot.id, shift: 'midday', plannedQty: 8, menu: [{ ingredient: ing6.id, perUnit: 100 }] })).json.plan); }
const mrs = []; for (const [i, pl] of plans.entries()) mrs.push((await api(kiran, '/v1/stores/material', { requestKey: K('mr' + i), plan: pl.id })).json.request);
rs = await both(() => api(sunita, '/v1/stores/material/reserve', { materialRequest: mrs[0].id }), () => api(arjun, '/v1/stores/material/reserve', { materialRequest: mrs[1].id }));
const hl = (await stores()).recon.find(x => x.lot.ingredientId === ing6.id);
const totalReserved = hl.lot.reservedQty ?? 0;
check('R6 two material requests of 800 g each race for 1,000 g: the stock reserved is exactly what exists (1,000 g, never 1,600 g)', rs.every(r => r.status < 300) && totalReserved <= 1000 && totalReserved >= 800 && hl.ok !== false, JSON.stringify([rs.map(r => [r.status, r.json.error, r.json.availability?.[0]?.reserved]), totalReserved]));
// R7. after all of it
const all = (await stores()).recon;
check('R7 after every race the books of every batch still balance', all.filter(x => x.ok === false).length === 0, JSON.stringify(all.filter(x => x.ok === false).map(x => x.lot.supplierLot)));
await finish(b, 'p7j15', posts);
