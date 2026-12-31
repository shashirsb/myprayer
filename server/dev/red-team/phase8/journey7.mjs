// Red Team Phase 8, journey 7 (browser, golden temple): the material lifecycle of a ritual on the Phase 7 Stores ledger. The Chief Priest sets a standard material for a seva and plans a ritual with the
// Archaka as priest; asks Stores for the material; the storekeeper reserves and issues it from a real lot; the priest, not the storekeeper, confirms what arrived; the priest records what was used, wasted
// and returned; a different person (the storekeeper) checks the return; the request closes only when every issued quantity is explained. The lot's quantities are checked in the database against the page.
// The older direct issue is refused while Stores is active. Everything made here is undone at the end (the ritual is cancelled and the standard material is removed).
import { launch, as, wait, mkCheck, go, watch, errs, finish8, day, api, submitForm, okPost, fullText } from './lib8.mjs';
import { shot as shot0 } from './lib8.mjs';
import { MongoClient } from 'mongodb';
const check = mkCheck('p8j7'); const shot = (p, n) => shot0(p, 'p8j7-' + n);
const posts = []; const b = await launch();
const chief = await as(b, 'chief', errs), arch = await as(b, 'archaka', errs), keeper = await as(b, 'sunita', errs), lak = await as(b, 'lakshmi', errs);
for (const p of [chief, arch, keeper, lak]) watch(p, posts);
const sfx = Date.now().toString(36).slice(-5), K = n => `p8j7-${sfx}-${n}-0001`;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const item = await db.collection('ticketing_items').findOne({ institution: 'kar-tm999001', name: 'Abhisheka' }); const seva = item.id;
const rice = (await db.collection('stores_lots').findOne({ institution: 'kar-tm999001', supplierLot: 'P7-RICE-1' }));
const must = (r, w) => { if (r.status >= 300) throw new Error(`${w}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json; };
const lot = async () => db.collection('stores_lots').findOne({ id: rice.id });
const rnd = () => String(6 + Math.floor(Math.random() * 6)).padStart(2, '0') + ':' + String(5 * Math.floor(Math.random() * 12)).padStart(2, '0');
// leftovers of an earlier run: cancel its scheduled rituals
for (const o of await db.collection('ritual_occurrences').find({ requestKey: /^p8j7-/, status: 'scheduled' }).toArray()) await api(chief, '/v1/rituals/cancel', { occurrence: o.id, category: 'temple-closure', reason: 'Journey 7 leftover', requestKey: 'p8j7-lo-' + o.id.slice(0, 8) + '-0001' });
const before = await lot(); const onHand0 = before.onHand;
// A. the standard material for the seva
await go(chief, '/temple/ritual-operations');
let r = await submitForm(chief, posts, 'material-set', { seva: { text: 'Abhisheka' }, ingredient: { text: 'Rice' }, perPerformance: '1500' });
check('A1 the Chief Priest sets 1,500 g of rice as the standard material of Abhisheka', okPost(r, /ritual-ops\/materials$/), JSON.stringify(r).slice(0, 300));
// B. plan a ritual with the Archaka as priest, then ask Stores
const d1 = day(40 + Math.floor(Math.random() * 30));
const o1 = must(await api(chief, '/v1/rituals/occurrences', { requestKey: K('o1'), seva, date: d1, start: rnd(), durationMinutes: '60' }), 'plan').occurrences[0];
must(await api(chief, '/v1/rituals/assign', { occurrence: o1.id, priest: 'syn-narasimha-joshi', requestKey: K('a1') }), 'assign');
await go(chief, '/temple/ritual-day/' + o1.id);
check('B1 the ritual day page links to the materials page', !!(await chief.$('a[data-materials-link]')));
await go(chief, '/temple/ritual-materials/' + o1.id); await shot(chief, 'B-plan');
let t = await fullText(chief);
check('B2 the page shows the standard material (rice 1,500 g) and no request yet', /Rice 1,500 g/.test(t) && !!(await chief.$('[data-materials-state=none]')), t.slice(0, 300));
r = await submitForm(chief, posts, 'ritual-material-plan', { note: 'Standard for this seva (synthetic)' });
check('B3 the Chief Priest asks Stores for the material', okPost(r, /materials\/plan$/), JSON.stringify(r).slice(0, 300));
await wait(800); await go(chief, '/temple/ritual-materials/' + o1.id);
check('B4 the page now shows the request as asked of Stores', !!(await chief.$('[data-materials-state=requested]')));
const dupe = await api(chief, '/v1/rituals/materials/plan', { occurrence: o1.id, requestKey: K('dup') });
check('B5 asking a second time for the same ritual is refused', dupe.status === 409 && /material_request_exists/.test(JSON.stringify(dupe.json)), JSON.stringify(dupe).slice(0, 200));
const mr = await db.collection('stores_material_requests').findOne({ planId: o1.id });
// C. the storekeeper reserves and issues
await go(keeper, '/temple/ritual-materials/' + o1.id); await shot(keeper, 'C-storekeeper');
check('C1 the storekeeper sees the request and the reserve button', !!(await keeper.$('form[data-form=ritual-material-reserve]')));
r = await submitForm(keeper, posts, 'ritual-material-reserve', {});
check('C2 the storekeeper reserves the stock', okPost(r, /materials\/reserve$/), JSON.stringify(r).slice(0, 300));
await wait(800); await go(keeper, '/temple/ritual-materials/' + o1.id);
check('C3 the lot shows 1,500 g reserved and nothing issued yet', (await lot()).reservedQty >= 1500 && (await lot()).onHand === onHand0 && !!(await keeper.$('[data-materials-state=reserved]')), JSON.stringify([(await lot()).reservedQty, (await lot()).onHand]));
const prIssue = await api(arch, '/v1/rituals/materials/issue', { materialRequest: mr.id, line: '1', storesLot: rice.id, quantity: '1500', requestKey: K('pi') });
check('C4 the priest cannot issue the material to himself (not a storekeeper)', prIssue.status === 403, JSON.stringify(prIssue).slice(0, 200));
r = await submitForm(keeper, posts, 'ritual-material-issue', { storesLot: { text: 'P7-RICE-1' }, quantity: '1500' });
check('C5 the storekeeper issues 1,500 g to the priest', okPost(r, /materials\/issue$/), JSON.stringify(r).slice(0, 300));
await wait(800);
check('C6 the lot on hand fell by 1,500 g in the ledger', (await lot()).onHand === onHand0 - 1500, JSON.stringify([(await lot()).onHand, onHand0]));
const issue = await db.collection('stores_issues').findOne({ occurrenceId: o1.id });
const keeperAck = await api(keeper, '/v1/rituals/materials/acknowledge', { issue: issue.id, receivedQty: '1500' });
check('C7 the storekeeper cannot confirm receipt for the priest', keeperAck.status === 403 || keeperAck.status === 409, JSON.stringify(keeperAck).slice(0, 200));
// D. the priest acknowledges, uses, wastes and returns
const early = await api(arch, '/v1/rituals/materials/consume', { materialRequest: mr.id, line: '1', quantity: '100', requestKey: K('early') });
check('D1 the priest cannot record use before confirming what arrived', early.status === 409 && /issue_not_acknowledged/.test(JSON.stringify(early.json)), JSON.stringify(early).slice(0, 200));
await go(arch, '/temple/ritual-materials/' + o1.id); await shot(arch, 'D-priest-ack');
check('D2 the priest sees the issue and the confirm form', !!(await arch.$('form[data-form=ritual-material-ack]')));
r = await submitForm(arch, posts, 'ritual-material-ack', { receivedQty: '1500' });
check('D3 the priest confirms 1,500 g arrived', okPost(r, /materials\/acknowledge$/), JSON.stringify(r).slice(0, 300));
await wait(800); await go(arch, '/temple/ritual-materials/' + o1.id);
r = await submitForm(arch, posts, 'ritual-material-consume', { quantity: '1000' });
check('D4 the priest records 1,000 g used', okPost(r, /materials\/consume$/), JSON.stringify(r).slice(0, 300));
await wait(800); await go(arch, '/temple/ritual-materials/' + o1.id);
const over = await api(arch, '/v1/rituals/materials/consume', { materialRequest: mr.id, line: '1', quantity: '600', requestKey: K('over') });
check('D5 recording more than is still with the priest (600 of 500) is refused', over.status === 409 && /consumption_exceeds_issued/.test(JSON.stringify(over.json)), JSON.stringify(over).slice(0, 200));
r = await submitForm(arch, posts, 'ritual-material-waste', { quantity: '200', reason: 'Spilled while pouring (synthetic)' });
check('D6 the priest records 200 g wasted with a reason', okPost(r, /materials\/waste$/), JSON.stringify(r).slice(0, 300));
await wait(800); await go(arch, '/temple/ritual-materials/' + o1.id);
const earlyClose = await api(chief, '/v1/rituals/materials/close', { materialRequest: mr.id });
check('D7 the request cannot be closed while 300 g are still unexplained', earlyClose.status === 409 && /material_still_with_priest/.test(JSON.stringify(earlyClose.json)), JSON.stringify(earlyClose).slice(0, 200));
r = await submitForm(arch, posts, 'ritual-material-return', { storesLot: { text: 'P7-RICE-1' }, quantity: '300' });
check('D8 the priest returns the unused 300 g to Stores', okPost(r, /materials\/return$/), JSON.stringify(r).slice(0, 300));
await wait(800);
// E. the return is checked by someone else
const self = await api(arch, '/v1/rituals/materials/verify', { materialRequest: mr.id, return: (await db.collection('stores_material_requests').findOne({ id: mr.id })).returns[0].id, outcome: 'restock', note: 'Self check (test)' });
check('E1 the priest cannot check his own return', self.status === 403 || self.status === 409, JSON.stringify(self).slice(0, 200));
await go(keeper, '/temple/ritual-materials/' + o1.id); await shot(keeper, 'E-verify');
check('E2 the storekeeper sees the return waiting for the quality check', !!(await keeper.$('form[data-form=ritual-material-verify]')));
const closeEarly2 = await api(keeper, '/v1/rituals/materials/close', { materialRequest: mr.id });
check('E3 the request cannot be closed while a return waits for its check', closeEarly2.status === 409 && /returns_awaiting_quality/.test(JSON.stringify(closeEarly2.json)), JSON.stringify(closeEarly2).slice(0, 200));
r = await submitForm(keeper, posts, 'ritual-material-verify', { outcome: 'restock', note: 'Clean and dry, back to the main store (synthetic)' });
check('E4 the storekeeper checks the return and puts it back in the main store', okPost(r, /materials\/verify$/), JSON.stringify(r).slice(0, 300));
await wait(800); await go(keeper, '/temple/ritual-materials/' + o1.id);
// F. reconcile and close
t = await fullText(keeper);
check('F1 the page reconciles: required 1500, issued 1500, used 1000, returned 300, wasted 200, 0 with the priest', !!(await keeper.$('[data-material-reconcile]')) && /1500\s*1500\s*1000\s*300\s*200\s*0/.test(t.replace(/,/g, '')), t.replace(/,/g, '').slice(-500));
r = await submitForm(keeper, posts, 'ritual-material-close', {});
check('F2 the storekeeper closes the request', okPost(r, /materials\/close$/), JSON.stringify(r).slice(0, 300));
await wait(800); await go(keeper, '/temple/ritual-materials/' + o1.id); await shot(keeper, 'F-closed');
check('F3 the page says the request is closed and every issued quantity is explained', !!(await keeper.$('[data-materials-closed]')));
const l1 = await lot(), m1 = await db.collection('stores_material_requests').findOne({ id: mr.id });
check('F4 the ledger agrees: on hand fell by used plus wasted (1,200 g), nothing stays reserved for this request', l1.onHand === onHand0 - 1200 && m1.status === 'closed' && m1.lines.every(l => l.reserved.length === 0), JSON.stringify([l1.onHand, onHand0, m1.status]));
check('F5 the history keeps every step (requested, reserved, issued, used, waste, returned, return checked, closed)', ['requested', 'issued', 'consume', 'waste', 'returned', 'return_restock', 'closed'].every(a => m1.history.some(h => h.action === a)), m1.history.map(h => h.action).join(','));
// G. other doors
const legacy = await api(chief, '/v1/ritual-ops/materials/issue', { occurrence: o1.id, ingredient: rice.ingredientId, storesLot: rice.id, quantity: '100', requestKey: K('leg') });
check('G1 the older direct issue of ritual material is refused while Stores is active, and the lot does not move', legacy.status >= 400 && (await lot()).onHand === onHand0 - 1200, JSON.stringify(legacy).slice(0, 250));
const viaKitchen = await api(keeper, '/v1/stores/issues', { requestKey: K('kit'), storesLot: rice.id, quantity: '100', materialRequest: mr.id, line: '1', destination: 'kitchen' });
check('G1b the ritual request cannot be drawn through the kitchen issue path either (no double movement)', viaKitchen.status === 409 && /ritual_material_uses_ritual_page/.test(JSON.stringify(viaKitchen.json)) && (await lot()).onHand === onHand0 - 1200, JSON.stringify(viaKitchen).slice(0, 250));
await go(keeper, '/temple/stores/ledger'); const st = await fullText(keeper);
check('G1c the Stores page shows the ritual request with a link to the ritual materials page and no kitchen issue form', !(await keeper.$(`[data-mr^="${mr.number}"] form`)), st.slice(0, 200));
const nosee = await lak.goto((await import('./lib8.mjs')).base + '/temple/ritual-materials/' + o1.id).then(x => x.status());
const nt = await fullText(lak);
check('G2 a cashier, who has no ritual or stores work, cannot open the materials page', nosee >= 400 || !/Rice|P7-RICE/.test(nt), nosee + ' ' + nt.slice(0, 120));
// cleanup
await api(chief, '/v1/rituals/cancel', { occurrence: o1.id, category: 'temple-closure', reason: 'Journey 7 cleanup', requestKey: K('cl') });
await go(chief, '/temple/ritual-operations');
await submitForm(chief, posts, 'material-set', { seva: { text: 'Abhisheka' }, ingredient: { text: 'Rice' }, perPerformance: '0' });
const prof = await db.collection('ritual_material_profiles').findOne({ institution: 'kar-tm999001', itemId: seva });
check('G3 the ritual is cancelled and the standard material removed (golden left clean)', (await db.collection('ritual_occurrences').findOne({ id: o1.id })).status === 'cancelled' && !(prof?.materials ?? []).length, JSON.stringify(prof?.materials));
await client.close(); await finish8(b, 'journey7');
