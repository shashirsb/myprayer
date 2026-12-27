// Red Team Phase 7, journey 2 (browser, golden temple): the CRITICAL conversion. Kitchen stock received directly in Phase 6 is recognised once by the Stores ledger: unique migration
// reference per kitchen lot, actual remaining quantity only, lot identity and expiry kept, no purchase created, a second run and a page reload create nothing, unknown cost shown as unavailable.
// Needs journey 1 (Procurement and Stores open on the golden temple).
import { launch, as, text, wait, mkCheck, go, watch, results, errs, finish, submitForm, okPost, fullText, shot as shot0 } from './lib7.mjs';
const check = mkCheck('p7j2'); const shot = (p, n) => shot0(p, 'p7j2-' + n);
const posts = []; const b = await launch();
const eo = await as(b, 'eo', errs), kiran = await as(b, 'kiran', errs), sunita = await as(b, 'sunita', errs);
for (const p of [eo, kiran, sunita]) watch(p, posts);
const api = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); return { status: r.status, json: await r.json().catch(() => ({})) }; }, path, body);
// before: the kitchen holds stock that Phase 6 received directly and the ledger has not recognised any of it
const led0 = (await api(eo, '/v1/stores/ledger')).json; const kitchenTotal0 = (led0.rows ?? []).reduce((n, r) => n + r.kitchen, 0), physical0 = (led0.rows ?? []).reduce((n, r) => n + r.physical, 0);
const op0 = (await api(eo, '/v1/stores/opening')).json; const withStock = op0.unrecognised ?? [];
check('A1 before the conversion the kitchen holds Phase 6 stock received directly and nothing is recognised yet', withStock.length > 0 && (op0.rows ?? []).length === 0 && kitchenTotal0 > 0, JSON.stringify(op0).slice(0, 300));
const reqBefore = (await api(eo, '/v1/stores')).json; const prBefore = (reqBefore.requests ?? []).length, grBefore = (reqBefore.receipts ?? []).length;
await go(eo, '/temple/stores/ledger'); await shot(eo, 'A0-ledger-before');
check('A2 the ledger page says Procurement and Stores is active and shows the kitchen stock in the Kitchen column', /Procurement and Stores is active/.test(await fullText(eo)) && await eo.$('[data-ledger-table]') !== null, (await fullText(eo)).slice(0, 300));
check('A3 the storekeeper is not offered the recognise button (approving role only)', (await go(sunita, '/temple/stores/ledger'), !(await sunita.$('form[data-form=opening-recognise]'))));
check('A4 the Kitchen In-Charge is not offered it either', (await go(kiran, '/temple/stores/ledger'), !(await kiran.$('form[data-form=opening-recognise]'))));
await go(eo, '/temple/stores/ledger');
let r = await submitForm(eo, posts, 'opening-recognise', {}, { wait: 3500 });
check('A5 the Executive Officer recognises the Phase 6 kitchen stock once', okPost(r, /stores\/opening/), JSON.stringify(r).slice(0, 400));
await go(eo, '/temple/stores/ledger'); await shot(eo, 'A1-after-first-run');
const n1 = await eo.$eval('[data-opening-count]', e => Number(e.getAttribute('data-opening-count')));
check('A6 every kitchen lot with stock left is recognised (count equals the lots with remaining quantity)', n1 === withStock.length, `recognised ${n1}, lots with stock ${withStock.length}`);
const rep1 = await api(eo, '/v1/stores/opening');
const rows1 = rep1.json.rows ?? [];
check('A7 the reconciliation report lists each lot once with a unique migration reference, original lot code and expiry', rows1.length === n1 && new Set(rows1.map(x => x.migrationRef)).size === n1 && rows1.every(x => x.lotCode && x.expiresOn && x.identityOk), JSON.stringify(rep1).slice(0, 400));
check('A8 the recognised quantity is the actual remaining quantity (received − consumed − discarded), never the original received', rows1.every(x => x.recognisedQty === x.receivedQty - x.consumedQty - x.discardedQty), JSON.stringify(rows1).slice(0, 400));
check('A9 unknown cost is marked unavailable, not invented', rows1.every(x => x.valuation === 'unavailable') && /Not known/.test(await fullText(eo)), JSON.stringify(rows1[0] ?? {}));
const after = (await api(eo, '/v1/stores')).json;
check('A10 no purchase request and no goods receipt was created by the conversion', (after.requests ?? []).length === prBefore && (after.receipts ?? []).length === grBefore, `${prBefore}/${grBefore} -> ${(after.requests ?? []).length}/${(after.receipts ?? []).length}`);
// second run, same page: nothing new
r = await submitForm(eo, posts, 'opening-recognise', {}, { wait: 3500 }); await go(eo, '/temple/stores/ledger');
const n2 = await eo.$eval('[data-opening-count]', e => Number(e.getAttribute('data-opening-count')));
check('A11 a second recognition run creates nothing new (idempotent)', n2 === n1, `${n1} -> ${n2} ${JSON.stringify(r).slice(0, 200)}`);
const rep2 = await api(eo, '/v1/stores/opening');
check('A12 the migration references and recognised quantities are unchanged after the second run', JSON.stringify((rep2.json.rows ?? []).map(x => [x.migrationRef, x.recognisedQty]).sort()) === JSON.stringify(rows1.map(x => [x.migrationRef, x.recognisedQty]).sort()));
// physical stock is unchanged by the conversion: it only recognises what the kitchen already held
const led1 = (await api(eo, '/v1/stores/ledger')).json;
check('A13 total physical stock and kitchen stock are the same before and after the conversion; nothing was added', (led1.rows ?? []).reduce((n, r) => n + r.physical, 0) === physical0 && (led1.rows ?? []).reduce((n, r) => n + r.kitchen, 0) === kitchenTotal0 && (rep1.json.unrecognised ?? []).length === 0, `${physical0}/${kitchenTotal0}`);
await go(eo, '/temple/stores/ledger?ingredient=' + (rows1[0]?.ingredientId ?? '')); await shot(eo, 'A2-ledger-movements');
await finish(b, 'journey2');
