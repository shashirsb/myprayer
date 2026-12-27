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
// 1. tomorrow's plan for Annadanam lunch (100 plates, 150 g of rice a plate = 15,000 g)
await go(arjun, '/temple/prasada/times?day=' + day(1));
const slotId = await arjun.evaluate(() => { const rowsEl = [...document.querySelectorAll('[data-times] tr')].filter(r => r.innerText.includes('Annadanam lunch')); const a = rowsEl[0]?.querySelector('a[href*="slot="]'); return a ? new URL(a.href).searchParams.get('slot') : null; });
check('A1 tomorrow\'s Annadanam lunch serving time exists', !!slotId, String(slotId));
await go(kiran, '/temple/kitchen/plans/new?slot=' + slotId);
r = await submitForm(kiran, posts, 'plan-create', { shift: 'midday', plannedQty: 100, 'menu.0.ingredient': { text: 'Rice' + sfx }, 'menu.0.perUnit': 150 });
check('A2 the Kitchen In-Charge plans 100 plates (150 g of rice each)', okPost(r, /kitchen\/plans/), JSON.stringify(r).slice(0, 400));
const before = await riceRow(); const stores0 = before?.stores ?? 0;
// 2. purchase request through the page
await go(kiran, '/temple/stores/requests/new'); await shot(kiran, 'A1-request-form');
r = await submitForm(kiran, posts, 'request-create', { kind: 'kitchen', ingredient: { text: 'Rice' + sfx }, quantity: 40000, purpose: 'Rice for the Annadanam lunch next day', requiredBy: day(2) });
check('B1 the Kitchen In-Charge asks to buy 40,000 g of rice', okPost(r, /stores\/requests/), JSON.stringify(r).slice(0, 500));
const state = async () => (await api(eo, '/v1/stores')).json; let st = await state();
const mine = (st.requests ?? []).find(x => x.ingredientName === 'Rice' + sfx && x.quantity === 40000 && x.status === 'pending');
check('B2 the request is waiting for a decision', !!mine, JSON.stringify((st.requests ?? []).slice(0, 2)).slice(0, 300));
await go(kiran, '/temple/stores'); check('B3 the requester sees no Approve button for their own request', !(await kiran.$('form[data-form=request-approve]')));
await go(eo, '/temple/stores'); await shot(eo, 'B1-eo-stores');
r = await submitForm(eo, posts, 'request-approve', {}, { wait: 3000 }); check('B4 the Executive Officer approves the request', okPost(r, /requests\/decide/), JSON.stringify(r).slice(0, 400));
// 3. delivery: Storekeeper receives, count held until a different person counts
await go(sunita, '/temple/stores'); await shot(sunita, 'C1-storekeeper');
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
r = await submitForm(kiran, posts, 'receipt-verify', { counted: 40000, note: 'Counted against the delivery challan (synthetic)' }, { wait: 3000 });
check('C7 the Kitchen In-Charge counts the delivery in: 40,000 g confirmed', okPost(r, /receipts\/verify/), JSON.stringify(r).slice(0, 400));
const r2 = await riceRow(); check('C8 the rice is now available to issue', r2.available >= 40000 && r2.quarantined === (rr.quarantined - 40000), JSON.stringify(r2));
// 4. material request from the plan, reservation, issue, acknowledgement
await go(kiran, '/temple/stores/ledger');
r = await submitForm(kiran, posts, 'material-create', { plan: { text: 'Annadanam lunch' } }, { wait: 3000 }); check('D1 the Kitchen In-Charge requests the ingredients of the planned meal', okPost(r, /stores\/material/), JSON.stringify(r).slice(0, 500));
led = (await api(eo, '/v1/stores/ledger')).json; let mr = (led.requests ?? []).find(x => x.status === 'requested');
check('D2 the request needs 15,000 g of rice (100 plates × 150 g)', mr?.lines?.[0]?.required === 15000, JSON.stringify(mr?.lines ?? []).slice(0, 300));
await go(sunita, '/temple/stores/ledger'); r = await submitForm(sunita, posts, 'material-reserve', {}, { wait: 3000 });
check('D3 the Storekeeper checks availability and reserves, earliest expiry first', okPost(r, /material\/reserve/), JSON.stringify(r).slice(0, 400));
const afterRes = await riceRow(); check('D4 reserving lowers available but not physical stock', afterRes.reserved === 15000 && afterRes.physical === r2.physical, JSON.stringify(afterRes));
await go(sunita, '/temple/stores/ledger'); await shot(sunita, 'D1-issue-form');
r = await submitForm(sunita, posts, 'material-issue', {}, { wait: 3000 }); check('D5 the Storekeeper issues the reserved rice to the kitchen', okPost(r, /stores\/issues/), JSON.stringify(r).slice(0, 400));
st = await state(); const iss = (st.issues ?? []).find(i => i.ingredientName === 'Rice' + sfx && i.quantity === 15000 && !i.ack);
check('D6 the issue waits for the kitchen to acknowledge what arrived', !!iss, JSON.stringify((st.issues ?? []).slice(0, 2)).slice(0, 300));
await go(sunita, '/temple/stores'); check('D7 the storekeeper cannot acknowledge their own issue', !(await sunita.$('form[data-form=issue-acknowledge]')));
await go(kiran, '/temple/stores'); r = await submitForm(kiran, posts, 'issue-acknowledge', { receivedQty: 15000 }, { wait: 3000 }); check('D8 the Kitchen In-Charge acknowledges the 15,000 g that arrived', okPost(r, /issues\/acknowledge/), JSON.stringify(r).slice(0, 400));
const afterIss = await riceRow(); check('D9 physical stock is unchanged by the issue: stores −15,000, kitchen +15,000, reserved 0', afterIss.physical === r2.physical && afterIss.stores === r2.stores - 15000 && afterIss.kitchen === r2.kitchen + 15000 && afterIss.reserved === 0, JSON.stringify(afterIss) + ' vs ' + JSON.stringify(r2));
// 5. cook less than planned (80 plates = 12,000 g): 3,000 g left over, returned 2,000 and 1,000 wasted
await go(kiran, '/temple/kitchen'); const planHref = await kiran.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')).find(h => /plans\/[0-9a-f-]{36}/.test(h) && true));
const planLink = await kiran.evaluate(() => { const all = [...document.querySelectorAll('a[href]')].filter(a => /plans\/[0-9a-f-]{36}/.test(a.getAttribute('href'))); const hit = all.find(a => { let n = a; for (let i = 0; i < 4 && n; i++, n = n.parentElement) if (/Annadanam lunch/.test(n.innerText) && n.innerText.includes(new Date(Date.now() + 86400e3 + 5.5 * 3600e3).toISOString().slice(0, 10))) return true; return false; }); return hit?.getAttribute('href') ?? null; });
check('E0 the kitchen board links to tomorrow\'s plan', !!planLink || !!planHref, String(planLink));
await go(kiran, planLink ?? planHref); r = await submitForm(kiran, posts, 'batch-produce', { quantity: 80 }, { wait: 3500 }); check('E1 the Kitchen In-Charge cooks 80 plates', okPost(r, /kitchen\/batches/), JSON.stringify(r).slice(0, 500));
await go(kiran, '/temple/stores/ledger'); await shot(kiran, 'E1-after-cooking');
const mrs = (await api(eo, '/v1/stores/material?id=' + mr.id)).json;
check('E2 consumption by the batch: 12,000 g used, 3,000 g still with the kitchen', mrs.lines?.[0]?.consumed === 12000 && mrs.lines?.[0]?.stillInKitchen === 3000, JSON.stringify(mrs.lines ?? []).slice(0, 300));
r = await submitForm(kiran, posts, 'material-return', { quantity: 2000 }, { wait: 3000 }); check('E3 the kitchen returns 2,000 g of unused rice', okPost(r, /material\/return/), JSON.stringify(r).slice(0, 400));
const quarant = await riceRow(); check('E4 the returned rice waits for a quality check: quarantined, not available', quarant.quarantined >= 2000, JSON.stringify(quarant));
await go(kiran, '/temple/stores/ledger'); check('E5 the person who returned it cannot verify it', !(await kiran.$('form[data-form=material-verify]')));
await go(arjun, '/temple/stores/ledger'); r = await submitForm(arjun, posts, 'material-verify', { outcome: 'restock', note: 'Dry, sealed, within date (synthetic check)' }, { wait: 3000 });
check('E6 a different person (module administrator) checks quality and restocks it', okPost(r, /material\/verify/), JSON.stringify(r).slice(0, 400) + ' ' + (await arjun.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.dataset.form).join(','))));
await go(kiran, '/temple/stores/ledger'); r = await submitForm(kiran, posts, 'material-waste', { quantity: 1000, reason: 'Spilled while carrying (synthetic)' }, { wait: 3000 }); check('E7 the kitchen records 1,000 g as waste with a reason', okPost(r, /material\/waste/), JSON.stringify(r).slice(0, 400));
const rec = (await api(eo, '/v1/stores/material?id=' + mr.id)).json;
check('E8 issued 15,000 = used 12,000 + returned 2,000 + waste 1,000, nothing left in the kitchen', rec.lines?.[0]?.issued === 15000 && rec.lines[0].consumed === 12000 && rec.lines[0].returned === 2000 && rec.lines[0].waste === 1000 && rec.lines[0].stillInKitchen === 0 && rec.canClose === true, JSON.stringify(rec.lines ?? []).slice(0, 300));
await go(kiran, '/temple/stores/ledger'); r = await submitForm(kiran, posts, 'material-close', {}, { wait: 3000 }); check('E9 the request closes only now', okPost(r, /material\/close/), JSON.stringify(r).slice(0, 300));
const fin = await riceRow(); check('E10 the stores balance is the delivery minus the issue plus the restocked return', fin.stores === r2.stores - 15000 + 2000, JSON.stringify(fin));
const mv = (await api(eo, '/v1/stores/ledger?ingredient=' + fin.ingredientId)).json.detail?.movements ?? [];
check('E11 every movement of rice is in the history with a running balance ending on today\'s stores balance', mv.length >= 3 && mv.at(-1).balance === fin.stores, JSON.stringify(mv.slice(-4)).slice(0, 400));
const ovr = (await api(eo, '/v1/stores')).json; check('E12 every stores lot reconciles (accepted = on hand + issued + returned + written off)', (ovr.recon ?? []).every(x => x.ok), JSON.stringify((ovr.recon ?? []).filter(x => !x.ok)).slice(0, 300));
await finish(b, 'journey3');
