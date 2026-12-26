// Red Team Phase 6 round 2, journey 10 (browser, golden temple): prasada prices on the governed route (ChatGPT ruling): the District Commissioner turns on "administrator, Executive Officer, District Commissioner";
// a price then needs a reference, the Executive Officer reviews, the District Commissioner approves with a reference; the short route is refused while it is on; the temple goes back to the short route
// through the same chain and the short route works again. Needs journeys 1 to 3.
import { launch, as, base, wait, mkCheck, go, watch, results, errs, finish, submitForm, okPost, forms, formIndex, fullText, day } from './lib6.mjs';
const check = mkCheck('j10'); const posts = []; const b = await launch(); const sfx = process.env.SFX ?? '';
const arjun = await as(b, 'arjun', errs), eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs);
for (const p of [arjun, eo, dc]) watch(p, posts);
const name = 'Payasa cup' + sfx; let r;
await go(arjun, '/temple/prasada/setup'); r = await submitForm(arjun, posts, 'offering-create', { code: 'PAYASA' + sfx, name, kind: 'prasada', unit: 'cup', charge: 'paid', serviceClass: 'paid_prasada', nameKn: 'ಪಾಯಸ', perReservationLimit: 4 });
check('A1 a new paid item is added (it has no price yet)', okPost(r, /prasada\/offerings/), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada/setup'); let t = await fullText(eo); check('A2 the Executive Officer sees "Two steps" as the way prices are approved today', /Two steps: the administrator asks/.test(t), t.slice(0, 200));
// short route first: the administrator asks, the EO decides
await go(arjun, '/temple/prasada/setup'); r = await submitForm(arjun, posts, 'rate-propose', { target: { text: name }, amount: '30', effectiveFrom: day(0), reason: 'First price for the counter, synthetic' });
check('A3 on the short route the administrator asks for ₹30 and it goes to the Executive Officer', okPost(r, /hospitality\/rates/), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada'); let i = await formIndex(eo, 'rate-approve', new RegExp(name.replace(/ /g, '\\s')));
if (i < 0) { await go(eo, '/temple/prasada/setup'); i = await formIndex(eo, 'rate-approve', new RegExp(name.replace(/ /g, '\\s'))); }
r = await submitForm(eo, posts, 'rate-approve', { reason: 'Checked against the price list (synthetic)' }, { nth: Math.max(i, 0) }); check('A4 the Executive Officer decides it (short route)', okPost(r, /rates\/decide/), JSON.stringify(r).slice(0, 300));
// ask for the governed route
await go(eo, '/temple/prasada/setup'); r = await submitForm(eo, posts, 'tariff-route-ask', { reason: 'Pilot: prices should be seen by the District Commissioner (synthetic)' });
check('B1 the Executive Officer asks for the three-step price route (goes to the District Commissioner)', okPost(r, /governance\/propose/), JSON.stringify(r).slice(0, 300));
await go(arjun, '/temple/prasada/setup'); t = await fullText(arjun); check('B2 nothing changes until the District Commissioner approves: the administrator still sees the short form', !!(await arjun.$('form[data-form=rate-propose]')) && !(await arjun.$('form[data-form=meal-tariff-ask]')));
await go(dc, '/ministry/hospitality'); t = await fullText(dc); check('B3 the District Commissioner sees "Approve prasada prices in three steps"', /Approve prasada prices in three steps/.test(t), t.slice(0, 300));
const di = await dc.evaluate(() => [...document.querySelectorAll('form[data-form="stay-change-approve"]')].findIndex(f => /three steps/.test(f.closest('li')?.innerText ?? '')));
r = await submitForm(dc, posts, 'stay-change-approve', { reason: 'Approved for the pilot (synthetic)' }, { nth: Math.max(di, 0) }); check('B4 the District Commissioner approves the three-step route', okPost(r, /governance\/decide/), JSON.stringify(r).slice(0, 300));
await go(arjun, '/temple/prasada/setup'); check('C1 the administrator now sees "Ask for a price" with an approval reference, and not the short form', !!(await arjun.$('form[data-form=meal-tariff-ask]')) && !(await arjun.$('form[data-form=rate-propose]')));
const direct = await arjun.evaluate(async () => (await fetch('/v1/hospitality/rates', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ module: 'prasada', target: '00000000-0000-4000-8000-000000000000', amount: '99', effectiveFrom: new Date().toISOString().slice(0, 10), reason: 'Trying the short route', requestKey: 'j10-direct-0001' }) })).status);
check('C2 a direct request for a price on the short route is refused', direct >= 400, direct);
r = await submitForm(arjun, posts, 'meal-tariff-ask', { offering: { text: name }, amount: '35', effectiveFrom: day(1), reference: 'ORD/2026/J10-1', reason: 'Festival price (synthetic)' }, { wait: 3000 });
check('C3 the administrator asks for ₹35 with an order reference (goes to the Executive Officer)', okPost(r, /governance\/propose/), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada/setup'); t = await fullText(eo); await go(eo, '/temple/prasada/setup');
check('C4 the Executive Officer sees the price, its reference and Approve / Turn down', /ORD\/2026\/J10-1/.test(t) && !!(await eo.$('form[data-form=tariff-approve]')), t.slice(0, 300));
r = await submitForm(eo, posts, 'tariff-approve', { reason: 'Reviewed against the festival costs (synthetic)' }); check('C5 the Executive Officer reviews and sends it on (not yet a price)', okPost(r, /governance\/decide/) && /eo_approved/.test(r.posts.find(x => /decide/.test(x.url))?.body ?? ''), JSON.stringify(r).slice(0, 300));
await go(arjun, '/temple/prasada/setup'); t = await fullText(arjun); check('C6 the price is still not in force: the administrator sees it waiting for the District Commissioner', /Waiting for the District Commissioner/.test(t));
await go(dc, '/ministry/hospitality'); t = await fullText(dc); check('C7 the District Commissioner sees the price with its reference', /New price for Payasa/.test(t) && /ORD\/2026\/J10-1/.test(t), t.slice(0, 300));
const pi = await dc.evaluate(() => [...document.querySelectorAll('form[data-form="stay-change-approve"]')].findIndex(f => /New price for Payasa/.test(f.closest('li')?.innerText ?? '')));
r = await submitForm(dc, posts, 'stay-change-approve', { reason: 'Approved (synthetic)' }, { nth: Math.max(pi, 0) }); check('C8 the District Commissioner cannot approve without an approval reference', !okPost(r, /governance\/decide/), JSON.stringify(r).slice(0, 300));
r = await submitForm(dc, posts, 'stay-change-approve', { reason: 'Approved for the festival (synthetic)', reference: 'DC/ORD/2026/J10-1' }, { nth: Math.max(pi, 0) }); check('C9 with a reference the District Commissioner approves: it is now a price', okPost(r, /governance\/decide/) && /"final":true/.test(r.posts.find(x => /decide/.test(x.url))?.body ?? ''), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada/setup'); t = await fullText(eo); check('C10 the approved price is no longer waiting on the items page (the item keeps ₹30.00 until the new price starts tomorrow)', !/Waiting for the District Commissioner/.test(t) && /₹30\.00/.test(t), t.slice(0, 200));
// turn down path
r = await submitForm(arjun, posts, 'meal-tariff-ask', { offering: { text: name }, amount: '60', effectiveFrom: day(2), reference: 'ORD/2026/J10-2', reason: 'Too high, synthetic test' }, { wait: 3000 }).catch(e => ({ posts: [], missing: [String(e)] }));
await go(eo, '/temple/prasada/setup'); r = await submitForm(eo, posts, 'tariff-reject', { reason: 'Too high for the cost (synthetic)' }); check('D1 the Executive Officer can turn a price down; no price is made', okPost(r, /governance\/decide/), JSON.stringify(r).slice(0, 300));
await go(arjun, '/temple/prasada/setup'); check('D2 the turned-down price is shown as turned down', /Turned down/.test(await fullText(arjun)));
// back to the short route
await go(eo, '/temple/prasada/setup'); r = await submitForm(eo, posts, 'tariff-route-ask', { reason: 'Pilot over (synthetic)' }); check('E1 the Executive Officer asks to go back to two steps', okPost(r, /governance\/propose/), JSON.stringify(r).slice(0, 300));
await go(dc, '/ministry/hospitality'); const bi = await dc.evaluate(() => [...document.querySelectorAll('form[data-form="stay-change-approve"]')].findIndex(f => /at the Executive Officer/.test(f.closest('li')?.innerText ?? '')));
r = await submitForm(dc, posts, 'stay-change-approve', { reason: 'Pilot over (synthetic)' }, { nth: Math.max(bi, 0) }); check('E2 the District Commissioner approves going back', okPost(r, /governance\/decide/), JSON.stringify(r).slice(0, 300));
await go(arjun, '/temple/prasada/setup'); check('E3 the administrator has the short form again', !!(await arjun.$('form[data-form=rate-propose]')) && !(await arjun.$('form[data-form=meal-tariff-ask]')));
await finish(b, 'journey10');
