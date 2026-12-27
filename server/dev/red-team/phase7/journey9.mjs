// Red Team Phase 7 round 2, journey 9 (browser, golden temple): weighted-average valuation and the two-step transfer (J09, J10). A new item is bought at two prices and valued by weighted average; an issue and a supplier
// return leave the average unchanged; a cost-less opening lot shows the valuation as incomplete (never zero) until an approver other than the recogniser records the cost; a transfer is dispatched, received short
// by a different storekeeper (difference shown), settled by a third person, refused, cancelled; the total never rises; a second acknowledgement is refused. Needs journeys 1 to 5.
import { launch, as, wait, mkCheck, go, watch, results, errs, finish, submitForm, okPost, fullText, day, formIndex, shot as shot0 } from './lib7.mjs';
import { api, csvOf, parseCsv, money, kit, formAt } from './lib7b.mjs';
const check = mkCheck('p7j9'); const shot = (p, n) => shot0(p, 'p7j9-' + n);
const posts = []; const b = await launch();
const eo = await as(b, 'eo', errs), pr = await as(b, 'prakash', errs), sunita = await as(b, 'sunita', errs), kiran = await as(b, 'kiran', errs), arjun = await as(b, 'arjun', errs);
for (const p of [eo, pr, sunita, kiran, arjun]) watch(p, posts);
const sfx = Date.now().toString(36).slice(-5), K = n => `p7j9-${sfx}-${n}-0001`;
const k = kit({ pr, eo, sunita, kiran }, sfx);
const from = day(-30), to = day(1), rep = kind => `/temple/stores-reports?kind=${kind}&from=${from}&to=${to}`;
const valuation = async name => { const c = await csvOf(eo, rep('valuation') + '&format=csv'); const rows = parseCsv(c.text); return { head: rows[0], row: rows.find(r => r[0] === name), all: rows }; };
// A. weighted-average valuation
const jag = await k.ingredient('Jaggery');
const d1 = await k.deliver(jag, { qty: 10000, rate: '0.40', lot: 'JG-' + sfx + '-A' }), d2 = await k.deliver(jag, { qty: 5000, rate: '0.46', lot: 'JG-' + sfx + '-B' });
check('A1 two deliveries of the same item are bought at 40 paise and 46 paise a gram and counted in', d1.storesLotId && d2.storesLotId, JSON.stringify([d1.receipt?.number, d2.receipt?.number]));
let v = await valuation(jag.name + ' ' + sfx === '' ? '' : jag.name);
check('A2 the valuation report lists the item with 15,000 g on hand, cost known for all of it', !!v.row && Number(v.row[2]) === 15000 && Number(v.row[3]) === 15000 && Number(v.row[4]) === 0, JSON.stringify(v.row));
check('A3 the weighted-average cost is 42 paise a gram (₹0.42) and the value is ₹6,300.00 in whole paise', !!v.row && money(v.row[5]) === 42 && money(v.row[6]) === 630000, JSON.stringify(v.row));
const iss = await api(sunita, '/v1/stores/issues', { storesLot: d1.storesLotId, requestKey: K('iss1'), quantity: 3000, destination: 'kitchen' });
check('A4 the Storekeeper issues 3,000 g to the kitchen', iss.status === 201, JSON.stringify(iss).slice(0, 300));
v = await valuation(jag.name);
check('A5 after the issue the average is unchanged and the value falls to 12,000 g × 42 paise = ₹5,040.00', money(v.row[5]) === 42 && money(v.row[6]) === 504000 && Number(v.row[2]) === 12000, JSON.stringify(v.row));
const ret = await api(sunita, '/v1/stores/returns', { storesLot: d2.storesLotId, requestKey: K('ret1'), quantity: 500, reason: 'Wrong grade, returned to the supplier', supplierRef: 'RET-' + sfx });
v = await valuation(jag.name);
check('A6 a supplier return leaves the average at 42 paise and the value is 11,500 g × 42 = ₹4,830.00', ret.status === 201 && money(v.row[5]) === 42 && money(v.row[6]) === 483000, JSON.stringify([ret.status, v.row]));
await go(eo, rep('valuation')); await shot(eo, 'A1-valuation');
const shown = await eo.$$eval('[data-stores-reports] table tbody tr', r => r.map(x => x.innerText.replace(/\s+/g, ' ')));
check('A7 the report on screen shows the same row as the CSV', shown.some(t => t.includes(jag.name) && t.includes('4,830')), shown.slice(0, 3).join(' | ').slice(0, 300));
const body9 = v.all.slice(1).filter(r => r[0] !== 'Total'), incomplete = body9.some(r => /Incomplete/.test(r[8] ?? ''));
check('A8 stock recognised from before Stores with no known cost keeps the whole valuation incomplete, never valued at zero', incomplete && body9.filter(r => /Incomplete/.test(r[8] ?? '')).every(r => Number(r[4]) > 0), JSON.stringify(body9.filter(r => /Incomplete/.test(r[8] ?? '')).slice(0, 2)));
// B. record the cost of a cost-less opening lot: a different approver from the person who recognised it
const vBefore = await valuation((await api(eo, '/v1/stores/opening')).json.rows.find(x => x.valuation === 'unavailable')?.ingredientName ?? '');
await go(eo, '/temple/stores/ledger'); const costForm = await eo.$('form[data-form=opening-cost]');
const openings = (await api(eo, '/v1/stores/opening')).json.rows ?? []; const target = openings.find(x => x.valuation === 'unavailable');
check('B1 the ledger offers to record a cost for a lot that has none', !!target, JSON.stringify(openings.slice(0, 1)));
let r = await api(eo, '/v1/stores/opening/cost', { opening: target?.id, unitCost: '0.30', reference: 'BILL-' + sfx, reason: 'Cost taken from the original bill (synthetic)' });
check('B2 the person who recognised the stock cannot record its cost', r.status === 403, JSON.stringify(r).slice(0, 200));
await go(arjun, '/temple/stores/ledger'); await shot(arjun, 'B1-opening-cost-form');
r = await submitForm(arjun, posts, 'opening-cost', { opening: { text: target?.ingredientName ?? '' }, unitCost: '0.30', reference: 'BILL-' + sfx, reason: 'Cost taken from the original bill (synthetic)' }, { wait: 3000 });
check('B3 a different approver records the cost of the opening lot', okPost(r, /opening\/cost/), JSON.stringify(r).slice(0, 400));
const vAfter = await valuation(target?.ingredientName ?? '');
check('B4 the quantity with a known cost rose by exactly the recorded lot and the unknown quantity fell by the same amount', vAfter.row && Number(vAfter.row[3]) - Number(vBefore.row[3]) === target.recognisedQty && Number(vBefore.row[4]) - Number(vAfter.row[4]) === target.recognisedQty, JSON.stringify([vBefore.row, vAfter.row]));
// C. two-step transfer
const mover = await k.ingredient('Raisins'); const dm = await k.deliver(mover, { qty: 6000, rate: '1.20', lot: 'RS-' + sfx });
const total = async () => ((await api(eo, '/v1/stores/ledger')).json.rows ?? []).filter(x => x.name === mover.name).reduce((n, x) => n + x.physical, 0);
const t0 = await total();
await go(sunita, '/temple/stores'); await shot(sunita, 'C0-stores');
const disp = await api(sunita, '/v1/stores/transfers', { storesLot: dm.storesLotId, requestKey: K('t1'), quantity: 2000, from: 'main', to: 'annex', reason: 'Stock for the prasada annex' });
check('C1 the Storekeeper dispatches 2,000 g to the annex: it is in transit', disp.status === 201 && disp.json.movement?.status === 'in_transit', JSON.stringify(disp).slice(0, 300));
const mv1 = disp.json.movement; const nth = async (p, id, mv) => formAt(p, id, new RegExp(mv.number.replace(/[/]/g, '\\/'))); const inTransit = async () => (await api(eo, '/v1/stores')).json.movements?.find(m => m.id === mv1.id);
check('C2 total stock of the item has not risen while the transfer is in transit', await total() === t0, `${t0} -> ${await total()}`);
await go(sunita, '/temple/stores'); check('C3 the sender is not offered the receive form for their own transfer', !(await sunita.$('form[data-form=transfer-receive]')));
await go(arjun, '/temple/stores'); await shot(arjun, 'C1-receive-form');
r = await submitForm(arjun, posts, 'transfer-receive', { receivedQty: 1800 }, { wait: 3000, nth: await nth(arjun, 'transfer-receive', mv1) });
check('C4 a different storekeeper (the Module Administrator) acknowledges 1,800 g of the 2,000 g that left', okPost(r, /transfers\/receive/), JSON.stringify(r).slice(0, 400));
let m = await inTransit();
check('C5 the transfer is a discrepancy with 200 g still unaccounted for', m?.status === 'discrepancy' && m?.shortfall === 200, JSON.stringify({ s: m?.status, f: m?.shortfall, r: m?.received }));
r = await api(arjun, '/v1/stores/transfers/receive', { movement: mv1.id, receivedQty: 2000 });
check('C6 a second acknowledgement of the same transfer is refused', r.status === 409, JSON.stringify(r).slice(0, 200));
check('C7 total stock still has not risen, the missing 200 g is still counted at the sender', await total() === t0, `${t0} -> ${await total()}`);
await go(arjun, '/temple/stores'); check('C8 the receiver is not offered the settlement form', !(await arjun.$('form[data-form=stock-transfer-settle]')));
await go(eo, '/temple/stores'); await shot(eo, 'C2-settle');
r = await submitForm(eo, posts, 'stock-transfer-settle', { outcome: 'write_off', reason: 'Spilled in the passage, witnessed (synthetic)' }, { wait: 3000, nth: await nth(eo, 'stock-transfer-settle', mv1) });
check('C9 the Executive Officer settles the difference as a loss in transit', okPost(r, /transfers\/resolve/), JSON.stringify(r).slice(0, 400));
check('C10 the 200 g is written off: total falls by exactly 200 g, never rises', await total() === t0 - 200, `${t0} -> ${await total()}`);
const lot = ((await api(eo, '/v1/stores')).json.recon ?? []).find(x => x.lot.id === dm.storesLotId); check('C11 the lot still reconciles after the transfer and the write-off', lot?.ok === true, JSON.stringify(lot).slice(0, 300));
// refuse and cancel
const t2 = await api(sunita, '/v1/stores/transfers', { storesLot: dm.storesLotId, requestKey: K('t2'), quantity: 500, from: 'main', to: 'annex', reason: 'Second lot of stock for the annex' });
await go(arjun, '/temple/stores'); r = await submitForm(arjun, posts, 'stock-transfer-refuse', { reason: 'Not what the annex ordered (synthetic)' }, { wait: 3000, nth: await nth(arjun, 'stock-transfer-refuse', t2.json.movement) });
check('C12 the receiver refuses a transfer: the stock goes back to the sender, total unchanged', okPost(r, /transfers\/reject/) && await total() === t0 - 200, JSON.stringify(r).slice(0, 300));
const t3 = await api(sunita, '/v1/stores/transfers', { storesLot: dm.storesLotId, requestKey: K('t3'), quantity: 300, from: 'main', to: 'annex', reason: 'Third lot, to be called back' });
await go(sunita, '/temple/stores'); r = await submitForm(sunita, posts, 'stock-transfer-cancel', { reason: 'Wrong item picked, called back (synthetic)' }, { wait: 3000, nth: await nth(sunita, 'stock-transfer-cancel', t3.json.movement) });
check('C13 the sender calls back a transfer that has not arrived: stock returns, total unchanged', okPost(r, /transfers\/cancel/) && await total() === t0 - 200, JSON.stringify(r).slice(0, 300));
check('C14 a transfer already cancelled cannot be received', (await api(arjun, '/v1/stores/transfers/receive', { movement: t3.json.movement?.id })).status === 409);
const ov = (await api(eo, '/v1/stores')).json; check('C15 every lot reconciles after all transfers', (ov.recon ?? []).every(x => x.ok), JSON.stringify((ov.recon ?? []).filter(x => !x.ok)).slice(0, 300));
void t2;
await finish(b, 'journey9');
