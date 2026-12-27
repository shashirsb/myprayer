// Red Team Phase 6 round 3, journey 25 (browser, golden temple): the golden handover. The temple finishes on the approved three-step price route (Administrator, Executive Officer, District Commissioner),
// with the Kitchen In-Charge and the Distribution Worker kept, every earlier module still open, and a price made on this final route to show that it works. Runs LAST, after journeys 1 to 24 (journey 10
// leaves the temple on the short route). Needs journeys 1 to 3.
import { MongoClient } from 'mongodb';
import { launch, as, mkCheck, go, watch, errs, finish, submitForm, okPost, fullText, day } from './lib6.mjs';
const check = mkCheck('j25'); const posts = []; const b = await launch(); const sfx = process.env.SFX ?? Date.now().toString(36).slice(-4);
const arjun = await as(b, 'arjun', errs), eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs); for (const p of [arjun, eo, dc]) watch(p, posts);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
await go(arjun, '/temple/prasada/setup'); const onShort = !!(await arjun.$('form[data-form=rate-propose]'));
if (onShort) {
  await go(eo, '/temple/prasada/setup'); let r = await submitForm(eo, posts, 'tariff-route-ask', { reason: 'Final route for the golden temple: three steps (synthetic)' }); check('A1 the Executive Officer asks for the three-step price route', okPost(r, /governance\/propose/), JSON.stringify(r).slice(0, 300));
  await go(dc, '/ministry/hospitality'); const di = await dc.evaluate(() => [...document.querySelectorAll('form[data-form="stay-change-approve"]')].findIndex(f => /three steps/.test(f.closest('li')?.innerText ?? '')));
  r = await submitForm(dc, posts, 'stay-change-approve', { reason: 'Approved as the final route (synthetic)' }, { nth: Math.max(di, 0) }); check('A2 the District Commissioner approves it', okPost(r, /governance\/decide/), JSON.stringify(r).slice(0, 300));
} else check('A1 the temple is already on the three-step route', true);
await go(arjun, '/temple/prasada/setup'); check('B1 the administrator is offered "Ask for a price" with an approval reference and not the short form', !!(await arjun.$('form[data-form=meal-tariff-ask]')) && !(await arjun.$('form[data-form=rate-propose]')));
const routeChange = (await db.collection('stay_changes').find({ institution: 'kar-tm999001', kind: 'tariff_route' }).sort({ _id: -1 }).limit(1).toArray())[0]; check('B2 the latest price-route change on record is approved and says "Executive Officer, then District Commissioner" (the administrator\'s form agrees, B1)', routeChange?.status === 'approved' && routeChange?.payload?.route === 'eo_then_dc', JSON.stringify(routeChange ?? null).slice(0, 300));
// a price made on the final route
await go(arjun, '/temple/prasada/setup'); const name = 'Final route item' + sfx;
let r = await arjun.evaluate(async (name, sfx) => (await fetch('/v1/prasada/offerings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'FIN' + sfx, name, kind: 'prasada', unit: 'box', charge: 'paid', serviceClass: 'paid_prasada', perReservationLimit: 3 }) })).status, name, sfx);
check('C1 a new paid item is added', r === 201 || r === 409, String(r));
await go(arjun, '/temple/prasada/setup'); r = await submitForm(arjun, posts, 'meal-tariff-ask', { offering: { text: name }, amount: '55', effectiveFrom: day(1), reference: 'ORD/2026/J25-1', reason: 'Final route price (synthetic)' }, { wait: 3000 }); check('C2 the administrator asks for ₹55 with an order reference', okPost(r, /governance\/propose/), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada/setup'); r = await submitForm(eo, posts, 'tariff-approve', { reason: 'Reviewed (synthetic)' }); check('C3 the Executive Officer reviews it', okPost(r, /governance\/decide/), JSON.stringify(r).slice(0, 300));
// the District Commissioner approves every waiting "Final route item" price (an earlier run of this journey may have left one), with a reference
let r4 = null; for (let n = 0; n < 6; n++) { await go(dc, '/ministry/hospitality'); const pi = await dc.evaluate(() => [...document.querySelectorAll('form[data-form="stay-change-approve"]')].findIndex(f => /New price for Final route item/.test(f.closest('li')?.innerText ?? ''))); if (pi < 0) break;
  r4 = await submitForm(dc, posts, 'stay-change-approve', { reason: 'Approved with reference (synthetic)', reference: 'DC/ORD/2026/J25-1' }, { nth: pi }); }
check('C4 the District Commissioner approves it (with a reference)', !!r4 && okPost(r4, /governance\/decide/), JSON.stringify(r4 ?? null).slice(0, 300));
const off = await db.collection('prasada_offerings').findOne({ institution: 'kar-tm999001', name }); const rate = off && await db.collection('hospitality_rate_revisions').findOne({ target: off.id, status: 'approved' }); check('C5 the price is approved on the three-step route (₹55.00)', rate?.amountMinor === 5500, JSON.stringify(rate ?? null).slice(0, 200));
// people and modules
await go(eo, '/temple/users'); const t = await fullText(eo);
check('D1 the golden people are all there: Meera Rao, Arjun Hegde, Lakshmi Gowda, Ravi Kumar, Kiran Shetty (Kitchen In-Charge) and Devaraj Naik (Distribution Worker)', ['Meera Rao', 'Arjun Hegde', 'Lakshmi Gowda', 'Ravi Kumar', 'Kiran Shetty', 'Devaraj Naik'].every(n => t.includes(n)), t.slice(0, 300));
await go(eo, '/temple/modules'); const m = await fullText(eo);
check('D2 every module opened by earlier phases is still open (5 open: E-tickets, Online Booking, Fund Collection, Accommodation, Food and Prasada)', ['E-tickets', 'Donations', 'Accommodation', 'Prasada'].every(x => new RegExp(x, 'i').test(m)) && /\b([5-9]|\d{2,})\s*Open/.test(m), m.slice(0, 400));
const temples = await db.collection('temple_registry').countDocuments({}); check('D3 one temple, as handed over from Phase 1 (disposable temples removed)', temples === 1, String(temples));
await client.close(); await finish(b, 'journey25');
