// Red Team Phase 6, journey 5 (browser only): selling paid prasada online. Before approval the devotee cannot buy a paid item; the administrator asks, the Executive Officer approves, the District
// Commissioner approves; a devotee on a phone (Kannada) buys several items in one order with one payment; the Executive Officer pauses it at once and the paid coupons stay valid; it is then
// opened again through the same chain. Needs journeys 1 to 3 (same SFX).
import { launch, as, text, wait, base, newPage, shot as shot0, mkCheck, go, watch, results, errs, finish, submitForm, okPost, forms, day, formIndex, fullText } from './lib6.mjs';
const check = mkCheck('j5'); const shot = (p, n) => shot0(p, 'j5-' + n);
const posts = []; const b = await launch();
const arjun = await as(b, 'arjun', errs), eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), lakshmi = await as(b, 'lakshmi', errs);
for (const p of [arjun, eo, dc, lakshmi]) watch(p, posts);
const sfx = process.env.SFX ?? '', CODE = 'TR-KARNATAKA-000001', laddu = new RegExp('Laddu box' + sfx + '(?![0-9A-Za-z])');
let r;
const devotee = async (lang = 'en') => { const p = await b.newPage(); await p.setViewport({ width: 390, height: 844, isMobile: true, deviceScaleFactor: 2 }); p.on('console', m => { if (m.type() === 'error' && !/Content Security Policy|Failed to load resource/.test(m.text())) errs.push('devotee: ' + m.text().slice(0, 150)); });
  watch(p, posts); await p.goto(`${base}/temples/${CODE}/stays${lang === 'kn' ? '?lang=kn' : ''}`, { waitUntil: 'load' }); await wait(1200); return p; };
// 1. before approval
let d = await devotee(); await shot(d, 'A1-public-before'); let t = await fullText(d);
check('A1 before approval the public page offers the free prasada but not the paid laddu', /Sakkare pongal/.test(t) && !laddu.test(t), t.slice(0, 400));
const direct = await d.evaluate(async (code) => { const slot = document.querySelector('select[name=slot] option')?.value; const r = await fetch(`/v1/public/temples/${code}/stays/book-meal`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slot: 'f3a7b3be-07ba-4396-bc49-310c42aed153', quantity: 1, phone: '9876500123', requestKey: 'direct-' + Date.now() }) }); return [r.status, (await r.text()).slice(0, 80)]; }, CODE);
check('A2 a direct request for a paid item that is not approved online is refused', direct[0] >= 400, JSON.stringify(direct)); await d.close();
// 2. ask, EO, DC
await go(arjun, '/temple/prasada/setup'); let i = await formIndex(arjun, 'meal-online-ask', laddu); check('B0 the administrator sees the "Ask to sell online" row for the laddu', i >= 0, await forms(arjun));
await shot(arjun, 'B1-online-card');
r = await submitForm(arjun, posts, 'meal-online-ask', { reason: 'Devotees far away want to order laddu for the festival' }, { nth: i }); check('B1 the administrator asks to sell the laddu online (goes to the EO)', okPost(r, /governance\/propose/), JSON.stringify(r));
await go(arjun, '/temple/prasada/setup'); check('B2 the administrator sees "Waiting for the Executive Officer" and cannot approve', /Waiting for the Executive Officer/.test(await fullText(arjun)) && !(await arjun.$('form[data-form=meal-online-approve]')));
await go(eo, '/temple/prasada/setup'); await shot(eo, 'B2-eo-decision'); i = await formIndex(eo, 'meal-online-approve', laddu); check('B3 the Executive Officer sees the ask with Approve and Turn down', i >= 0 && (await forms(eo)).includes('meal-online-reject'), await forms(eo));
r = await submitForm(eo, posts, 'meal-online-approve', { reason: 'Reviewed: the kitchen can meet online demand' }, { nth: i }); check('B4 the Executive Officer approves (goes to the District Commissioner)', okPost(r, /governance\/decide/), JSON.stringify(r));
d = await devotee(); check('B5 still not offered online: the District Commissioner has not approved yet', !laddu.test(await fullText(d))); await d.close();
await go(dc, '/ministry/hospitality'); await shot(dc, 'B3-dc-card'); t = await fullText(dc);
check('B6 the District Commissioner sees "Sell online: Laddu box" for this temple with the reason', /Sell online/.test(t) && laddu.test(t), t.slice(0, 500));
const di = await dc.evaluate(src => [...document.querySelectorAll('form[data-form="stay-change-approve"]')].findIndex(f => new RegExp(src).test(f.closest('li')?.innerText ?? '')), laddu.source);
r = await submitForm(dc, posts, 'stay-change-approve', { reason: 'Approved for online sale (synthetic)' }, { nth: Math.max(di, 0) }); check('B7 the District Commissioner approves', okPost(r, /governance\/decide/), JSON.stringify(r));
// 3. the devotee buys an order of several items, in Kannada
d = await devotee('kn'); await shot(d, 'C1-public-kannada'); t = await fullText(d);
check('C1 the laddu is now offered, with its Kannada name, price and pack size', /ಲಡ್ಡು/.test(t) && /₹25\.00/.test(t) && /box of 4/.test(t), t.slice(0, 500));
const rows = await d.evaluate(() => [...document.querySelectorAll('[data-basket-row]')].map(x => x.getAttribute('data-basket-row')));
const idx = (n) => d.evaluate(src => [...document.querySelectorAll('[data-basket-row]')].findIndex(x => new RegExp(src).test(x.getAttribute('data-basket-row'))), n);
const li = await idx(laddu.source), pi = await idx('Sakkare pongal' + sfx + '(?![0-9A-Za-z])');
r = await submitForm(d, posts, 'stays-basket', { [`lines.${li}.quantity`]: 2, [`lines.${pi}.quantity`]: 1, phone: '9876500123' }, { wait: 3500 }); await shot(d, 'C2-order-placed');
const body = r.posts.find(x => /book-meal/.test(x.url))?.body ?? '';
check('C2 the devotee places one order: laddu 2 and pongal 1; one number, total ₹50.00, waiting for payment', okPost(r, /book-meal/) && /"totalMinor":5000/.test(body) && /awaiting_payment/.test(body), JSON.stringify(r).slice(0, 500));
const pay = await d.$('form[data-form=stays-pay-coupon]'); check('C3 the page offers the practice payment (this stack has no live provider)', !!pay);
if (pay) { r = await submitForm(d, posts, 'stays-pay-coupon', { phone: '9876500123' }, { wait: 3500 }); await shot(d, 'C3-paid'); check('C4 one payment confirms both lines of the order', okPost(r, /\/pay/) && /reserved/.test(r.posts.find(x => /\/pay/.test(x.url))?.body ?? ''), JSON.stringify(r).slice(0, 400)); }
await go(lakshmi, '/temple/prasada/coupons'); const online = await lakshmi.evaluate(src => [...document.querySelectorAll('[data-coupons] tbody tr')].filter(tr => new RegExp(src).test(tr.innerText) && /Not served yet/.test(tr.innerText)).length, laddu.source);
check('C5 the counter staff see the paid online coupons as ready to serve', online >= 1, online);
await d.close();
// 4. pause at once
await go(eo, '/temple/prasada/setup'); i = await formIndex(eo, 'meal-online-suspend', laddu); check('D0 the Executive Officer sees "Pause at once" for the laddu', i >= 0, await forms(eo));
r = await submitForm(eo, posts, 'meal-online-suspend', { reason: 'Kitchen closed for cleaning this afternoon' }, { nth: i }); check('D1 the Executive Officer pauses online sale at once (no District Commissioner step)', okPost(r, /online\/suspend/), JSON.stringify(r));
d = await devotee(); await shot(d, 'D1-paused-public'); check('D2 the public page no longer offers the laddu', !laddu.test(await fullText(d))); await d.close();
await go(eo, '/temple/prasada/setup'); check('D3 the item shows "Paused by the Executive Officer"', /Paused by the Executive Officer/.test(await fullText(eo)));
await go(lakshmi, '/temple/prasada/coupons'); check('D4 coupons already paid stay valid after the pause', await lakshmi.evaluate(src => [...document.querySelectorAll('[data-coupons] tbody tr')].some(tr => new RegExp(src).test(tr.innerText) && /Not served yet/.test(tr.innerText)), laddu.source));
// 5. open again through the same chain
await go(arjun, '/temple/prasada/setup'); i = await formIndex(arjun, 'meal-online-ask', laddu); r = await submitForm(arjun, posts, 'meal-online-ask', { reason: 'Kitchen reopened, demand is high' }, { nth: i }); check('E1 the administrator asks to sell again', okPost(r, /governance\/propose/), JSON.stringify(r));
await go(eo, '/temple/prasada/setup'); i = await formIndex(eo, 'meal-online-approve', laddu); r = await submitForm(eo, posts, 'meal-online-approve', { reason: 'Reviewed again' }, { nth: i }); check('E2 the Executive Officer approves', okPost(r, /governance\/decide/), JSON.stringify(r));
await go(dc, '/ministry/hospitality'); const dj = await dc.evaluate(src => [...document.querySelectorAll('form[data-form="stay-change-approve"]')].findIndex(f => new RegExp(src).test(f.closest('li')?.innerText ?? '')), laddu.source);
r = await submitForm(dc, posts, 'stay-change-approve', { reason: 'Approved to resume' }, { nth: Math.max(dj, 0) }); check('E3 the District Commissioner approves it again', okPost(r, /governance\/decide/), JSON.stringify(r));
d = await devotee(); check('E4 the laddu is offered online again', laddu.test(await fullText(d))); await shot(d, 'E1-public-again'); await d.close();
await finish(b, 'journey5');
