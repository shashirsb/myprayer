// Red Team Phase 7, journey 3 (browser, golden temple): Stores to Kitchen from a real production plan (J14 to J16). The Kitchen In-Charge plans tomorrow's Annadanam lunch and asks for rice;
// the EO approves (not the requester); the Storekeeper receives the delivery (held until a different person counts it); the kitchen counts it; ingredients are requested from the plan, reserved
// first-expiring-first, issued, acknowledged by the kitchen; cooking consumes the issue; unused rice is returned and quality-checked by a different person; waste is recorded; the request closes
// only when issued = used + returned + waste. Needs journeys 1 and 2.
import { launch, as, text, wait, mkCheck, go, watch, results, errs, finish, submitForm, okPost, fullText, day, shot as shot0 } from './lib7.mjs';
const check = mkCheck('p7j3'); const shot = (p, n) => shot0(p, 'p7j3-' + n);
const posts = []; const b = await launch();
const eo = await as(b, 'eo', errs), kiran = await as(b, 'kiran', errs), sunita = await as(b, 'sunita', errs), arjun = await as(b, 'arjun', errs);
for (const p of [eo, kiran, sunita, arjun]) watch(p, posts);
const api = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); return { status: r.status, json: await r.json().catch(() => ({})) }; }, path, body);
const sfx = process.env.SFX ?? '', rows = async () => ((await api(eo, '/v1/stores/ledger')).json.rows ?? []);
const riceRow = async () => (await rows()).find(r => r.name === 'Rice' + sfx);
let r;
// 1. the plan: Phase 6 left the Annadanam lunch plan open (250 plates planned, 200 cooked); this journey draws the rice for it from stores
const led00 = (await api(eo, '/v1/stores/ledger')).json; const plan0 = (led00.plans ?? []).find(p => p.offeringName === 'Annadanam lunch' + sfx);
check('A1 an open production plan for the Annadanam lunch exists (from Phase 6)', !!plan0, JSON.stringify((led00.plans ?? []).map(p => p.offeringName)));
const per = plan0?.menu?.find(m => m.ingredientName === 'Rice' + sfx)?.perUnit ?? 120, need = (plan0?.plannedQty ?? 250) * per;
// the page helper: forms of the stores flow live on the request page, the stores page or the ledger page
const onAny = async (p, formId, values, urls, opts = {}) => { for (const u of urls) { await go(p, u); if (await p.$(`form[data-form=${formId}]`)) return submitForm(p, posts, formId, values, { wait: 3000, ...opts }); } return { missing: ['no form ' + formId + ' on ' + urls.join(',')], posts: [] }; };
const reqPage = async () => { const q = ((await api(eo, '/v1/stores')).json.requests ?? []).find(x => x.ingredientName === 'Rice' + sfx && x.quantity === 40000); return q ? '/temple/stores/requests/' + q.id : '/temple/stores'; };
const before = await riceRow(); const stores0 = before?.stores ?? 0;
// 2. purchase request through the page
await go(kiran, '/temple/stores/requests/new'); await shot(kiran, 'A1-request-form');
r = await submitForm(kiran, posts, 'request-create', { kind: 'kitchen', ingredient: { text: 'Rice' + sfx }, quantity: 40000, purpose: 'Rice for the Annadanam lunch next day', requiredBy: day(2) });
check('B1 the Kitchen In-Charge asks to buy 40,000 g of rice', okPost(r, /stores\/requests/), JSON.stringify(r).slice(0, 500));
const state = async () => (await api(eo, '/v1/stores')).json; let st = await state();
const mine = (st.requests ?? []).find(x => x.ingredientName === 'Rice' + sfx && x.quantity === 40000 && x.status === 'pending');
check('B2 the request is waiting for a decision', !!mine, JSON.stringify((st.requests ?? []).slice(0, 2)).slice(0, 300));
await go(kiran, await reqPage()); check('B3 the requester sees no Approve button for their own request', !(await kiran.$('form[data-form=request-approve]')));
await go(eo, await reqPage()); await shot(eo, 'B1-eo-request');
r = await submitForm(eo, posts, 'request-approve', {}, { wait: 3000 }); check('B4 the Executive Officer approves the request', okPost(r, /requests\/decide/), JSON.stringify(r).slice(0, 400));
// 3. delivery: Storekeeper receives, count held until a different person counts
await go(sunita, await reqPage()); await shot(sunita, 'C1-storekeeper');
r = await submitForm(sunita, posts, 'receipt-record', { supplier: 'Synthetic Rice Traders', supplierRef: 'DC-P7-RICE-1', supplierLot: 'P7-RICE-' + (sfx || '1'), receivedQty: 40000, acceptedQty: 40000, rejectedQty: 0, expiresOn: day(20) }, { wait: 3000 });
check('C2 the Storekeeper records the delivery (batch and expiry)', okPost(r, /stores\/receipts/), JSON.stringify(r).slice(0, 500));
let led = (await api(eo, '/v1/stores/ledger')).json; const g = (led.verifications ?? []).find(x => x.supplierLot.startsWith('P7-RICE'));
check('C3 the delivery is held: waiting for an independent count, not yet available', !!g && g.status === 'pending', JSON.stringify(led.verifications ?? []).slice(0, 300));
const rr = await riceRow(); check('C4 the held rice is quarantined in the ledger, not available', rr.quarantined >= 40000 && rr.available <= (before?.available ?? 0), JSON.stringify(rr));
await go(sunita, '/temple/stores/ledger'); check('C5 the person who received it is not offered the count form', !(await sunita.$('form[data-form=receipt-verify]')));
const lotId = (led.storesLots ?? []).find(l => l.supplierLot.startsWith('P7-RICE'))?.id;
const early = await api(sunita, '/v1/stores/issues', { storesLot: lotId, quantity: 1000, requestKey: 'p7j3-early-issue-0001' });
check('C6 issuing before the count is refused', early.status >= 400 && /delivery_awaiting_verification|stock/.test(JSON.stringify(early.json)), JSON.stringify(early.json).slice(0, 200));
await go(kiran, '/temple/stores/ledger'); await shot(kiran, 'C2-count-form');
r = await submitForm(kiran, posts, 'receipt-verify', { counted: 40000, reason: 'Counted against the delivery challan (synthetic)' }, { wait: 3000 });
check('C7 the Kitchen In-Charge counts the delivery in: 40,000 g confirmed', okPost(r, /receipts\/verify/), JSON.stringify(r).slice(0, 400));
const r2 = await riceRow(); check('C8 the rice is now available to issue', r2.available >= 40000 && r2.quarantined === (rr.quarantined - 40000), JSON.stringify(r2));
// 4. material request from the plan, reservation, issue, acknowledgement
await go(kiran, '/temple/stores/ledger');
r = await submitForm(kiran, posts, 'material-create', { plan: { text: 'Annadanam lunch' } }, { wait: 3000 }); check('D1 the Kitchen In-Charge requests the ingredients of the planned meal', okPost(r, /stores\/material/), JSON.stringify(r).slice(0, 500));
led = (await api(eo, '/v1/stores/ledger')).json; let mr = (led.requests ?? []).find(x => x.status === 'requested');
check('D2 the request needs plan quantity × per-plate rice', mr?.lines?.[0]?.required === need, JSON.stringify(mr?.lines ?? []).slice(0, 300));
r = await onAny(sunita, 'material-reserve', {}, ['/temple/stores/ledger']);
check('D3 the Storekeeper checks availability and reserves, earliest expiry first', okPost(r, /material\/reserve/), JSON.stringify(r).slice(0, 400));
const afterRes = await riceRow(); check('D4 reserving lowers available but not physical stock', afterRes.reserved === need && afterRes.physical === r2.physical, JSON.stringify(afterRes));
r = await onAny(sunita, 'material-issue', {}, ['/temple/stores/ledger']); check('D5 the Storekeeper issues the reserved rice to the kitchen', okPost(r, /stores\/issues/), JSON.stringify(r).slice(0, 400));
st = await state(); const iss = (st.issues ?? []).find(i => i.ingredientName === 'Rice' + sfx && i.quantity === need && !i.ack);
check('D6 the issue waits for the kitchen to acknowledge what arrived', !!iss, JSON.stringify((st.issues ?? []).slice(0, 2)).slice(0, 300));
await go(sunita, '/temple/stores'); check('D7 the storekeeper cannot acknowledge their own issue', !(await sunita.$('form[data-form=issue-acknowledge]')));
r = await onAny(kiran, 'issue-acknowledge', { receivedQty: need }, ['/temple/stores', await reqPage()]); check('D8 the Kitchen In-Charge acknowledges the quantity that arrived', okPost(r, /issues\/acknowledge/), JSON.stringify(r).slice(0, 400));
const afterIss = await riceRow(); check('D9 physical stock is unchanged by the issue: stores −15,000, kitchen +15,000, reserved 0', afterIss.physical === r2.physical && afterIss.stores === r2.stores - need && afterIss.kitchen === r2.kitchen + need && afterIss.reserved === 0, JSON.stringify(afterIss) + ' vs ' + JSON.stringify(r2));
// 5. cook 40 plates (plan has 50 left): the batch uses the earliest-expiring kitchen lot, which is the one stores just issued; the rest is returned and wasted
const cook = 40, used = cook * per, waste = 1200, back = need - used - waste;
await go(kiran, '/temple/kitchen'); const planLink = await kiran.evaluate(() => { const all = [...document.querySelectorAll('a[href]')].filter(a => /plans\/[0-9a-f-]{36}/.test(a.getAttribute('href'))); const hit = all.find(a => { let n = a; for (let i = 0; i < 4 && n; i++, n = n.parentElement) if (/Annadanam lunch/.test(n.innerText)) return true; return false; }); return hit?.getAttribute('href') ?? null; });
check('E0 the kitchen board links to the Annadanam plan', !!planLink, String(planLink));
await go(kiran, planLink); r = await submitForm(kiran, posts, 'batch-produce', { quantity: cook }, { wait: 3500 }); check(`E1 the Kitchen In-Charge cooks ${cook} plates`, okPost(r, /kitchen\/batches/), JSON.stringify(r).slice(0, 500));
const mrs = (await api(eo, '/v1/stores/material?id=' + mr.id)).json;
check('E2 consumption by the batch is what the plan says (plates × per plate) and the rest is still with the kitchen', mrs.lines?.[0]?.consumed === used && mrs.lines?.[0]?.stillInKitchen === need - used, JSON.stringify(mrs.lines ?? []).slice(0, 300));
r = await onAny(kiran, 'material-return', { quantity: back }, ['/temple/stores/ledger']); check('E3 the kitchen returns the unused rice', okPost(r, /material\/return/), JSON.stringify(r).slice(0, 400));
const quarant = await riceRow(); check('E4 the returned rice waits for a quality check: quarantined, not available', quarant.quarantined >= back, JSON.stringify(quarant));
await go(kiran, '/temple/stores/ledger'); check('E5 the person who returned it cannot verify it', !(await kiran.$('form[data-form=material-verify]')));
r = await onAny(arjun, 'material-verify', { outcome: 'restock', reason: 'Dry, sealed, within date (synthetic check)' }, ['/temple/stores/ledger']);
check('E6 a different person (module administrator) checks quality and restocks it', okPost(r, /material\/verify/), JSON.stringify(r).slice(0, 400));
r = await onAny(kiran, 'material-waste', { quantity: waste, reason: 'Spilled while carrying (synthetic)' }, ['/temple/stores/ledger']); check('E7 the kitchen records the waste with a reason', okPost(r, /material\/waste/), JSON.stringify(r).slice(0, 400));
const rec = (await api(eo, '/v1/stores/material?id=' + mr.id)).json;
check('E8 issued = used + returned + waste, nothing left in the kitchen, ready to close', rec.lines?.[0]?.issued === need && rec.lines[0].consumed === used && rec.lines[0].returned === back && rec.lines[0].waste === waste && rec.lines[0].stillInKitchen === 0 && rec.canClose === true, JSON.stringify(rec.lines ?? []).slice(0, 300));
r = await onAny(kiran, 'material-close', {}, ['/temple/stores/ledger']); check('E9 the request closes only now', okPost(r, /material\/close/), JSON.stringify(r).slice(0, 300));
const fin = await riceRow(); check('E10 the stores balance is the delivery minus the issue plus the restocked return', fin.stores === r2.stores - need + back, JSON.stringify(fin) + ' ' + (r2.stores - need + back));
const mv = (await api(eo, '/v1/stores/ledger?ingredient=' + fin.ingredientId)).json.detail?.movements ?? [];
check('E11 every movement of rice is in the history with a running balance ending on today\'s stores balance', mv.length >= 3 && mv.at(-1).balance === fin.stores, JSON.stringify(mv.slice(-4)).slice(0, 400));
const ovr = (await api(eo, '/v1/stores')).json; check('E12 every stores lot reconciles (accepted = on hand + issued + returned + written off)', (ovr.recon ?? []).every(x => x.ok), JSON.stringify((ovr.recon ?? []).filter(x => !x.ok)).slice(0, 300));
await finish(b, 'journey3');
