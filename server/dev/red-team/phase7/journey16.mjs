// Red Team Phase 7 round 2, journey 16 (browser, golden temple): "Today's work" for each person who works in Stores (J17). Ten real conditions are created (an approved request to receive, a delivery to count, stock to send, an issue to
// confirm, a transfer in transit, a transfer difference, a return without its credit note, a count waiting for a decision, an open stocktake, a pending purchase request) and each person's work list is read on the page:
// every card appears for the people who can act on it and for nobody else, never for the person who made the thing, and each card's button opens something that exists (no dead end).
import { launch, as, mkCheck, go, watch, errs, finish, day, shot as shot0, fullText } from './lib7.mjs';
import { api, kit } from './lib7b.mjs';
const check = mkCheck('p7j16'); const shot = (p, n) => shot0(p, 'p7j16-' + n);
const posts = []; const b = await launch();
const eo = await as(b, 'eo', errs), pr = await as(b, 'prakash', errs), sunita = await as(b, 'sunita', errs), kiran = await as(b, 'kiran', errs), arjun = await as(b, 'arjun', errs);
for (const p of [eo, pr, sunita, kiran, arjun]) watch(p, posts);
const sfx = Date.now().toString(36).slice(-5), K = n => `p7j16-${sfx}-${n}-0001`;
const k = kit({ pr, eo, sunita, kiran }, sfx);
const work = async p => { await go(p, '/temple/stores'); return p.evaluate(() => [...document.querySelectorAll('[data-work]')].map(e => e.getAttribute('data-work'))); };
const has = (w, kind, tail) => w.some(x => x.startsWith(kind + ':') && (!tail || x.includes(tail)));
// conditions
const ing = await k.ingredient('Wheat');
// 1. a delivery received by Arjun, waiting for a count by someone else
await k.ready();
const mkOrder = async (qty, rate, n) => { const ind = k.must(await api(pr, '/v1/procurement/indents', { requestKey: K('ind' + n), budget: k.budget().id, purpose: 'Work list ' + n, requiredBy: day(10), lines: `ingredient:${ing.id}; ${qty}; ${rate}` }), 'indent').indent;
  k.must(await api(eo, '/v1/procurement/indents/decide', { indent: ind.id, decision: 'approve', reason: 'Needed (synthetic)' }), 'ind');
  const q = k.must(await api(pr, '/v1/procurement/quotes', { requestKey: K('q' + n), indent: ind.id, vendor: k.vendor().id, quoteRef: `Q-${sfx}-${n}`, validUntil: day(20), rates: '1=' + rate, conflict: 'none' }), 'quote').quote;
  const o = k.must(await api(pr, '/v1/procurement/orders', { requestKey: K('po' + n), indent: ind.id, source: 'quotes', quote: q.id }), 'order').order;
  k.must(await api(eo, '/v1/procurement/orders/decide', { order: o.id, decision: 'approve', reason: 'Approved (synthetic)' }), 'ord');
  const od = (await api(pr, '/v1/procurement')).json.orders.find(x => x.id === o.id); return od.lines[0].requestId; };
const toReceive = await mkOrder(1000, '0.05', 1);                                    // approved, nothing received yet
const rq2 = await mkOrder(500, '0.05', 2);
const g2 = k.must(await api(arjun, '/v1/stores/receipts', { request: rq2, requestKey: K('grn2'), supplier: k.vendor().name, supplierRef: 'DC-' + sfx + '-2', supplierLot: 'WH-' + sfx + '-V', receivedQty: 500, acceptedQty: 500, rejectedQty: 0, expiresOn: day(100) }), 'receipt');
const d3 = await k.deliver(ing, { qty: 3000, rate: '0.06', lot: 'WH-' + sfx + '-S' });                 // counted stock, never issued: "send to the kitchen"
const d4 = await k.deliver(ing, { qty: 1500, rate: '0.06', lot: 'WH-' + sfx + '-I' });
const iss = k.must(await api(sunita, '/v1/stores/issues', { storesLot: d4.storesLotId, requestKey: K('iss'), quantity: 700, destination: 'kitchen' }), 'issue');   // waits for the kitchen to confirm
const d5 = await k.deliver(ing, { qty: 2000, rate: '0.06', lot: 'WH-' + sfx + '-T' });
const tr = k.must(await api(sunita, '/v1/stores/transfers', { storesLot: d5.storesLotId, requestKey: K('tr'), quantity: 600, from: 'main', to: 'annex' }), 'transfer');     // in transit
const d6 = await k.deliver(ing, { qty: 2000, rate: '0.06', lot: 'WH-' + sfx + '-D' });
const tr2 = k.must(await api(sunita, '/v1/stores/transfers', { storesLot: d6.storesLotId, requestKey: K('tr2'), quantity: 500, from: 'main', to: 'annex' }), 'transfer 2');
k.must(await api(arjun, '/v1/stores/transfers/receive', { movement: tr2.movement.id, receivedQty: 450 }), 'receive 450');                                             // 50 g difference
const d7 = await k.deliver(ing, { qty: 1000, rate: '0.06', lot: 'WH-' + sfx + '-R' });
k.must(await api(sunita, '/v1/stores/returns', { storesLot: d7.storesLotId, requestKey: K('ret'), quantity: 200, reason: 'Wrong grade, back to the supplier', supplierRef: 'RET-' + sfx }), 'return');   // no credit note yet
const d8 = await k.deliver(ing, { qty: 1200, rate: '0.06', lot: 'WH-' + sfx + '-C' });
k.must(await api(sunita, '/v1/stores/counts', { storesLot: d8.storesLotId, requestKey: K('cnt'), counted: 1100, location: 'main', reason: 'Shelf count after spillage (synthetic)' }), 'count');    // waits for a decision
const d9 = await k.deliver(ing, { qty: 800, rate: '0.06', lot: 'WH-' + sfx + '-K' });
k.must(await api(sunita, '/v1/stores/stocktakes', { requestKey: K('stk'), ingredient: ing.id, location: 'main' }), 'stocktake');                                                          // open stocktake
const ind10 = k.must(await api(pr, '/v1/procurement/indents', { requestKey: K('ind10'), budget: k.budget().id, purpose: 'Waiting for the Executive Officer', requiredBy: day(10), lines: `ingredient:${ing.id}; 100; 0.05` }), 'indent 10');
const W = { sunita: await work(sunita), arjun: await work(arjun), kiran: await work(kiran), eo: await work(eo), prakash: await work(pr) };
await shot(sunita, 'sunita-work'); await shot(kiran, 'kiran-work'); await shot(eo, 'eo-work');
check('W1 the people who may count a delivery (the Kitchen In-Charge, the Module Administrator, the Executive Officer) are asked to count the one Arjun received, the Storekeeper who may not is not', has(W.kiran, 'verify') && has(W.eo, 'verify') && !has(W.sunita, 'verify'), JSON.stringify(W.sunita));
check('W2 the Storekeeper is offered the approved request to receive and the counted stock to send to the kitchen', has(W.sunita, 'receive') && has(W.sunita, 'send', sfx), JSON.stringify(W.sunita));
check('W3 the person who dispatched the transfer is not asked to receive it; the Module Administrator is', !has(W.sunita, 'transfer') && has(W.arjun, 'transfer'), JSON.stringify([W.sunita, W.arjun]));
check('W4 the Kitchen In-Charge is asked to confirm what arrived from stores and is not shown the storekeeper\'s receive cards', has(W.kiran, 'confirm') && !has(W.kiran, 'receive'), JSON.stringify(W.kiran));
check('W5 the Storekeeper who made the issue is not asked to confirm it', !has(W.sunita, 'confirm'), JSON.stringify(W.sunita));
check('W6 the Executive Officer is asked to decide the count and to settle the transfer difference', has(W.eo, 'count') && has(W.eo, 'settle'), JSON.stringify(W.eo));
check('W7 the person who made the count is not asked to decide it', !has(W.sunita, 'count'), JSON.stringify(W.sunita));
check('W8 the credit note is offered to people who can record it, not to the one who made the return', (has(W.arjun, 'credit') || has(W.prakash, 'credit')) && !has(W.sunita, 'credit'), JSON.stringify([W.arjun, W.prakash]));
check('W9 the open stocktake is offered to the people who count and approve', has(W.sunita, 'stocktake') && has(W.eo, 'stocktake'), JSON.stringify([W.sunita, W.eo]));
check('W10 the Procurement Officer, who cannot approve counts or acknowledge kitchen issues, is not shown those cards (but is offered the credit notes and transfers their job covers)', !has(W.prakash, 'count') && !has(W.prakash, 'confirm') && !has(W.prakash, 'settle'), JSON.stringify(W.prakash));
// each card's button opens a page that exists
const dead = [];
for (const [name, p] of [['sunita', sunita], ['kiran', kiran], ['eo', eo], ['arjun', arjun]]) { await go(p, '/temple/stores');
  const links = await p.evaluate(() => [...document.querySelectorAll('[data-work] a[href]')].map(a => a.getAttribute('href')));
  for (const l of [...new Set(links)].filter(x => x.startsWith('/') && x.split('#')[0])) { const st = await p.evaluate(async h => { try { return (await fetch(h)).status; } catch (e) { return -1; } }, l.split('#')[0]); if (st >= 400 || st < 0) dead.push([name, l, st]); } }
check('W11 every card button on every person\'s list opens a page that exists', dead.length === 0, JSON.stringify(dead));
// the work disappears when it is done
const kn = await api(kiran, '/v1/stores/issues/acknowledge', { issue: iss.issue?.id, receivedQty: 700 });
check('W12 the Kitchen In-Charge confirms the issue and the card is gone', kn.status < 300 && !has(await work(kiran), 'confirm', iss.issue?.number), JSON.stringify([kn.status, kn.json.error]));
const vr = await api(kiran, '/v1/stores/receipts/verify', { receipt: g2.receipt?.id, counted: 500, reason: 'Counted against the delivery note' });
check('W13 the Kitchen In-Charge counts the delivery and the card is gone for everyone, the stock appears to the Storekeeper as "send to the kitchen"', vr.status < 300 && !has(await work(kiran), 'verify', g2.receipt?.number) && !has(await work(eo), 'verify', g2.receipt?.number) && has(await work(sunita), 'send', sfx + '-V'), JSON.stringify([vr.status, vr.json.error]));
await finish(b, 'p7j16', posts);
