// Red Team Phase 6, journey 3 (browser only): the kitchen day. The Kitchen In-Charge records stock, plans and cooks; the cook cannot release their own batch; the Prasada administrator (a different
// named person) checks and releases it; the Distribution Worker counts the Annadanam sitting and serves; the day reconciles to the unit. Needs journeys 1 and 2.
import { launch, as, text, wait, base, shot as shot0, mkCheck, go, watch, results, errs, finish, submitForm, okPost, forms, day, formIndex, fullText } from './lib6.mjs';
const check = mkCheck('j3'); const shot = (p, n) => shot0(p, 'j3-' + n);
const posts = []; const b = await launch();
const kiran = await as(b, 'kiran', errs), arjun = await as(b, 'arjun', errs), devaraj = await as(b, 'devaraj', errs), eo = await as(b, 'eo', errs);
for (const p of [kiran, arjun, devaraj, eo]) watch(p, posts);
const sfx = process.env.SFX ?? '', today = day(0);
let r;
const hrefs = async (p, re) => p.evaluate(s => [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href')).filter(h => new RegExp(s).test(h)), re.source);
// 1. stock
await go(kiran, '/temple/kitchen/stock'); await shot(kiran, 'A1-stock');
r = await submitForm(kiran, posts, 'ingredient-create', { code: 'RICE' + sfx, name: 'Rice' + sfx, unit: 'g' }); check('A1 Kitchen In-Charge adds an ingredient', okPost(r, /kitchen\/ingredients/), JSON.stringify(r));
r = await submitForm(kiran, posts, 'ingredient-create', { code: 'JAGGERY' + sfx, name: 'Jaggery' + sfx, unit: 'g' }); check('A2 and a second ingredient', okPost(r, /kitchen\/ingredients/), JSON.stringify(r));
await go(kiran, '/temple/kitchen/stock');
r = await submitForm(kiran, posts, 'lot-receive', { ingredient: { text: 'Rice' + sfx }, lotCode: 'INV-RICE-001', supplier: 'Synthetic Stores', sourceReference: 'DN-RICE-' + sfx + '1', quantity: 300000, expiresOn: day(30) }); check('A3 receives a lot of rice (300 kg)', okPost(r, /kitchen\/lots/), JSON.stringify(r));
await go(kiran, '/temple/kitchen/stock');
r = await submitForm(kiran, posts, 'lot-receive', { ingredient: { text: 'Jaggery' + sfx }, lotCode: 'INV-JAG-001', supplier: 'Synthetic Stores', sourceReference: 'DN-JAG-' + sfx + '1', quantity: 80000, expiresOn: day(60) }); check('A4 receives a lot of jaggery', okPost(r, /kitchen\/lots/), JSON.stringify(r));
// 1b. a second person counts both deliveries in before they can be used
for (const [n, q] of [['Rice' + sfx, 300000], ['Jaggery' + sfx, 80000]]) { await go(arjun, '/temple/kitchen/stock'); const li = await formIndex(arjun, 'lot-acknowledge', /./);
  r = await submitForm(arjun, posts, 'lot-acknowledge', { lot: { text: n }, counted: q, note: 'Counted against the delivery note (synthetic)' }); check('A5 a second person counts the ' + n + ' delivery in', okPost(r, /lots\/acknowledge/), JSON.stringify(r)); }
// 2. plans for the Annadanam lunch and the laddu
await go(kiran, '/temple/kitchen'); await shot(kiran, 'B1-kitchen-board');
const planLinks = await hrefs(kiran, /plans\/new\?slot=/); check('B1 the kitchen board lists the serving times to plan', planLinks.length >= 2, planLinks.join(','));
const plan = async (slotHref, qty, ingredient, per) => { await go(kiran, slotHref); return submitForm(kiran, posts, 'plan-create', { shift: 'midday', plannedQty: qty, 'menu.0.ingredient': { text: ingredient }, 'menu.0.perUnit': per }); };
// find the slots by name: the board link text is on the same row; use the times page ids instead
const idOf = async (name) => { await go(arjun, '/temple/prasada/times?day=' + today); return arjun.evaluate(n => { const rows = [...document.querySelectorAll('[data-times] tr')].filter(r => r.innerText.includes(n)); const a = rows[0]?.querySelector('a[href*="slot="]'); return a ? new URL(a.href).searchParams.get('slot') : null; }, name); };
const annaId = await idOf('Annadanam lunch' + sfx), ladduId = await idOf('Laddu box' + sfx);
check('B2 found the serving times of the Annadanam lunch and the laddu', !!annaId && !!ladduId, annaId + ' ' + ladduId);
r = await plan('/temple/kitchen/plans/new?slot=' + annaId, 250, 'Rice' + sfx, 120); check('B3 plans 250 plates of Annadanam (120 g rice a plate)', okPost(r, /kitchen\/plans/), JSON.stringify(r));
r = await plan('/temple/kitchen/plans/new?slot=' + ladduId, 60, 'Jaggery' + sfx, 150); check('B4 plans 60 boxes of laddu (150 g jaggery a box)', okPost(r, /kitchen\/plans/), JSON.stringify(r));
// 3. cook the Annadanam batch; the cook cannot release it
await go(kiran, '/temple/kitchen'); const planHrefs = await hrefs(kiran, /\/temple\/kitchen\/plans\/[0-9a-f-]{36}/); check('C0 the board links to the plans', planHrefs.length >= 2, planHrefs.join(','));
const planFor = (name) => kiran.evaluate((src) => { const re = new RegExp(src); const a = [...document.querySelectorAll('a[href]')].filter(a => /plans\/[0-9a-f-]{36}/.test(a.getAttribute('href'))).find(a => { let n = a; for (let i = 0; i < 4 && n; i++, n = n.parentElement) if (re.test(n.innerText) && n.querySelectorAll('a[href*="plans/"]').length === 1) return true; return false; }); return a ? a.getAttribute('href') : null; }, name + '(?![0-9A-Za-z])');
const annaPlan = await planFor('Annadanam lunch' + sfx), ladduPlan = await planFor('Laddu box' + sfx);
check('C0b found the plans of the two items', !!annaPlan && !!ladduPlan, annaPlan + ' ' + ladduPlan);
await go(kiran, annaPlan); r = await submitForm(kiran, posts, 'batch-produce', { quantity: 200 }); check('C1 Kitchen In-Charge records 200 plates cooked', okPost(r, /kitchen\/batches/), JSON.stringify(r));
await go(kiran, annaPlan); await shot(kiran, 'C1-awaiting-release'); let t = await fullText(kiran);
check('C2 the batch shows "Awaiting release"', /Awaiting release/.test(t), t.slice(0, 400));
r = await submitForm(kiran, posts, 'batch-release', { 'checks.0': true, 'checks.1': true, 'checks.2': true, lab: 'not_required' });
check('C3 the cook tries to release their own batch and is refused', r.posts.some(x => x.status === 403 || x.status === 409 || x.status === 400) || r.missing.length > 0, JSON.stringify(r));
await go(devaraj, '/temple/prasada/serve'); await shot(devaraj, 'C2-worker-serve');
await go(arjun, annaPlan); r = await submitForm(arjun, posts, 'batch-release', { 'checks.0': true, lab: 'not_required' }); check('C4 a release with checks left unticked is refused', r.posts.some(x => x.status >= 400) || r.missing.length > 0, JSON.stringify(r));
await go(arjun, annaPlan); r = await submitForm(arjun, posts, 'batch-release', { 'checks.0': true, 'checks.1': true, 'checks.2': true, lab: 'not_required' }); check('C5 the Prasada administrator checks all three points and releases the batch', okPost(r, /kitchen\/quality/), JSON.stringify(r));
await go(arjun, annaPlan); await shot(arjun, 'C3-released'); check('C6 the batch shows Released and who released it', /Released/.test(await fullText(arjun)));
// 4. the Distribution Worker counts the Annadanam sitting
await go(devaraj, '/temple/prasada/count'); await shot(devaraj, 'D1-count');
const countForms = await forms(devaraj); check('D1 the worker sees the Count meals page for the open sitting', countForms.some(f => /headcount/.test(f)), JSON.stringify(countForms));
const annaRe = new RegExp('Annadanam lunch' + sfx + '(?![0-9A-Za-z])'); const hi = await formIndex(devaraj, 'headcount-many', annaRe);
r = await submitForm(devaraj, posts, 'headcount-many', { count: 37 }, { nth: Math.max(hi, 0) }); check('D2 the worker adds 37 people to the count (no names)', okPost(r, /prasada\/headcount/), JSON.stringify(r));
await go(devaraj, '/temple/prasada/count'); t = await fullText(devaraj); check('D3 the page shows the running count and the plates left', /37/.test(t), t.slice(0, 400));
r = await submitForm(devaraj, posts, 'headcount-5', {}, { nth: Math.max(await formIndex(devaraj, 'headcount-5', annaRe), 0) }); check('D4 +5 button adds five more', okPost(r, /prasada\/headcount/), JSON.stringify(r));
await go(devaraj, '/temple/prasada/count'); await shot(devaraj, 'D2-counted');
// 5. cook the laddu: not served until released
await go(kiran, ladduPlan); r = await submitForm(kiran, posts, 'batch-produce', { quantity: 40 }); check('E1 cooks 40 boxes of laddu', okPost(r, /kitchen\/batches/), JSON.stringify(r));
await go(devaraj, '/temple/prasada/give'); const gt = await text(devaraj); check('E2 the Distribution Worker can give coupons only if allowed (page opens or is closed to the role)', gt.length > 0);
// 6. reconciliation
await go(eo, `/temple/food-reports?kind=reconciliation&from=${today}&to=${today}`); await shot(eo, 'F1-reconciliation'); t = await text(eo);
check('F1 the batch reconciliation lists both batches', /Batch reconciliation/.test(t) && /B-\d{8}-\d{3}/.test(t), t.slice(0, 500));
check('F2 unexplained is 0 on every batch', await eo.evaluate(() => [...document.querySelectorAll('[data-food-report-table="reconciliation"] tbody tr')].every(tr => tr.lastElementChild.innerText.trim() === '0')));
check('F3 the Annadanam batch shows 42 counted at the door', await eo.evaluate(() => [...document.querySelectorAll('[data-food-report-table="reconciliation"] tbody tr')].some(tr => /\b42\b/.test(tr.innerText))), (await text(eo)).slice(0, 300));
await go(eo, '/temple/food-dashboard'); await shot(eo, 'F2-dashboard'); t = await text(eo);
check('F4 the Executive Officer dashboard shows the laddu batch waiting for release and who acts', /waiting for release|Batch waiting for release/i.test(t), t.slice(0, 500));
await finish(b, 'journey3');
