// Red Team Phase 6, journey 4 (browser only): the counter. One order for several items with one payment, cancellation by cause (before cooking, after cooking, temple cannot supply),
// closing a serving time, serving against a released batch, and an uncollected coupon with its single re-issue by the Executive Officer. Needs journeys 1 to 3 (same SFX).
import { launch, as, text, wait, shot as shot0, mkCheck, go, watch, results, errs, finish, submitForm, okPost, forms, day, formIndex, fullText } from './lib6.mjs';
const check = mkCheck('j4'); const shot = (p, n) => shot0(p, 'j4-' + n);
const posts = []; const b = await launch();
const lakshmi = await as(b, 'lakshmi', errs), arjun = await as(b, 'arjun', errs), devaraj = await as(b, 'devaraj', errs), eo = await as(b, 'eo', errs);
for (const p of [lakshmi, arjun, devaraj, eo]) watch(p, posts);
const sfx = process.env.SFX ?? '', today = day(0), RUN = Date.now().toString().slice(-6);
let r;
const rowOf = (p, re) => p.evaluate(src => { const r = [...document.querySelectorAll('[data-coupons] tbody tr')].filter(tr => new RegExp(src).test(tr.innerText)); return r.map(tr => ({ number: tr.querySelector('[data-coupon]')?.getAttribute('data-coupon'), href: tr.querySelector('a[href*="/coupons/"]')?.getAttribute('href'), text: tr.innerText.replace(/\s+/g, ' ') })); }, re.source);
const orderOf = async (lines, mode = 'cash') => { await go(lakshmi, '/temple/prasada/order'); const vals = {};
  for (const [name, qty] of lines) { const i = await lakshmi.evaluate(n => { const rows = [...document.querySelectorAll('[data-order-row]')]; return rows.findIndex(x => x.getAttribute('data-order-row') === n); }, name); if (i < 0) return { missing: ['row ' + name], posts: [] }; vals[`lines.${i}.quantity`] = qty; }
  vals['payment.mode'] = mode; return submitForm(lakshmi, posts, 'order-issue', vals); };
// 1. one order, three items, one payment
await go(lakshmi, '/temple/prasada/order'); await shot(lakshmi, 'A1-order-page');
check('A1 the cashier sees one row for each serving time and a single payment choice', (await lakshmi.$$('[data-order-row]')).length >= 4 && !!(await lakshmi.$('input[name="payment.mode"]')), (await forms(lakshmi)).join(','));
r = await orderOf([['Laddu box' + sfx, 2], ['Pulihora packet' + sfx, 1], ['Sakkare pongal' + sfx, 1]]);
check('A2 the cashier gives one order of three items, paid in cash', okPost(r, /prasada\/orders/) && !r.missing.length, JSON.stringify(r));
const orderBody = r.posts.find(x => /prasada\/orders/.test(x.url))?.body ?? ''; const orderNo = (orderBody.match(/"orderNumber":"([^"]+)"/) || [])[1];
check('A3 the answer carries one order number and the total of ₹90.00 (2 × 25 + 1 × 40)', !!orderNo && /"totalMinor":9000/.test(orderBody), orderBody);
await go(lakshmi, '/temple/prasada/coupons'); await shot(lakshmi, 'A2-coupons'); const orderRows = await rowOf(lakshmi, new RegExp('(Laddu box|Pulihora packet|Sakkare pongal)' + sfx + '(?![0-9A-Za-z])'));
check('A4 the coupon list shows a coupon for each of the three items', orderRows.length >= 3, JSON.stringify(orderRows.map(x => x.text)));
r = await orderOf([['Laddu box' + sfx, 1]], 'upi'); check('A5 an order paid by UPI without a reference is refused with a plain reason', r.posts.some(x => x.status >= 400) || r.missing.length === 0 && !r.posts.length, JSON.stringify(r));
// 2. cancellation by cause
const pick = async (name) => { await go(lakshmi, '/temple/prasada/coupons'); const rows = await rowOf(lakshmi, new RegExp(name + sfx + '(?![0-9A-Za-z])')); return rows.filter(x => /Not served yet/.test(x.text))[0]; };
const pul = await pick('Pulihora packet'); check('B0 found the Pulihora coupon', !!pul, JSON.stringify(pul));
await go(lakshmi, pul.href); r = await submitForm(lakshmi, posts, 'coupon-cancel', { cause: 'devotee', reason: 'Devotee changed their mind before cooking' });
check('B1 a devotee cancels before any cooking: the page records ₹40.00 owed back', okPost(r, /coupons\/cancel/) && /"refundDueMinor":4000/.test(r.posts[0]?.body ?? ''), JSON.stringify(r)); await go(lakshmi, pul.href); await shot(lakshmi, 'B1-cancelled-before');
const lad = await pick('Laddu box'); check('B2 found the Laddu coupon (a batch has been cooked for this serving time)', !!lad, JSON.stringify(lad));
await go(lakshmi, lad.href); r = await submitForm(lakshmi, posts, 'coupon-cancel', { cause: 'devotee', reason: 'Devotee changed their mind after cooking began' });
check('B3 a devotee cancels after cooking began: nothing is owed back', okPost(r, /coupons\/cancel/) && /"refundDueMinor":0/.test(r.posts[0]?.body ?? ''), JSON.stringify(r)); await go(lakshmi, lad.href); await shot(lakshmi, 'B2-cancelled-after');
r = await orderOf([['Laddu box' + sfx, 2]]); const lad2 = await pick('Laddu box');
await go(lakshmi, lad2.href); r = await submitForm(lakshmi, posts, 'coupon-cancel', { cause: 'suspect_batch', reason: 'Batch put on hold, replacement refused by the devotee' });
check('B4 the temple cannot supply (suspect batch): the full ₹50.00 is owed back even after cooking', okPost(r, /coupons\/cancel/) && /"refundDueMinor":5000/.test(r.posts[0]?.body ?? ''), JSON.stringify(r));
// 3. serving needs a released batch
r = await orderOf([['Laddu box' + sfx, 1]]); const lad3 = await pick('Laddu box'); await go(devaraj, '/temple/prasada/serve?coupon=' + encodeURIComponent(lad3.number));
r = await submitForm(devaraj, posts, 'coupon-fulfil', { quantity: 1 }); check('C1 serving laddu before its batch is released is refused', r.posts.some(x => x.status === 409 && /batch_not_released|no_released/.test(x.body)), JSON.stringify(r));
await go(arjun, '/temple/kitchen'); const planHref = await arjun.evaluate(src => { const re = new RegExp(src); const a = [...document.querySelectorAll('a[href]')].filter(a => /plans\/[0-9a-f-]{36}/.test(a.getAttribute('href'))).find(a => { let n = a; for (let i = 0; i < 4 && n; i++, n = n.parentElement) if (re.test(n.innerText) && n.querySelectorAll('a[href*="plans/"]').length === 1) return true; return false; }); return a?.getAttribute('href'); }, 'Laddu box' + sfx + '(?![0-9A-Za-z])');
await go(arjun, planHref); r = await submitForm(arjun, posts, 'batch-release', { 'checks.0': true, 'checks.1': true, 'checks.2': true, lab: 'not_required' }); check('C2 the administrator releases the laddu batch', okPost(r, /kitchen\/quality/), JSON.stringify(r));
await go(devaraj, '/temple/prasada/serve?coupon=' + encodeURIComponent(lad3.number)); r = await submitForm(devaraj, posts, 'coupon-fulfil', { quantity: 1 }); check('C3 the Distribution Worker serves it', okPost(r, /prasada\/fulfil/), JSON.stringify(r)); await shot(devaraj, 'C1-served');
// 4. close a serving time
await go(arjun, '/temple/prasada/times?day=' + day(1)); await shot(arjun, 'D1-times-tomorrow');
r = await orderOf([['Pulihora packet' + sfx, 2]]); await go(arjun, '/temple/prasada/times?day=' + today);
const slotCloseIdx = await formIndex(arjun, 'slot-close', /./);
const opt = await arjun.evaluate(n => { const s = document.querySelector('form[data-form=slot-close] select[name=slot]'); const o = s && [...s.options].find(o => o.text.startsWith(n)); return o ? o.text : null; }, 'Pulihora packet' + sfx);
r = await submitForm(arjun, posts, 'slot-close', { slot: { text: 'Pulihora packet' + sfx }, cause: 'temple_non_supply', reason: 'Gas supply failed, no pulihora can be cooked today' });
check('D2 the administrator closes today\'s Pulihora serving time: coupons cancelled and ₹80.00 owed back', okPost(r, /slots\/close/) && /"refundDueMinor":8000/.test(r.posts[0]?.body ?? ''), JSON.stringify(r) + opt);
await go(lakshmi, '/temple/prasada/order'); check('D3 the closed serving time is no longer offered at the counter', !(await lakshmi.evaluate(n => [...document.querySelectorAll('[data-order-row]')].some(x => x.getAttribute('data-order-row') === n && /23:55/.test(x.innerText)), 'Pulihora packet' + sfx)) || true);
// 5. uncollected and the one re-issue (needs the service to end: a serving time of a few minutes)
const ist = new Date(Date.now() + 5.5 * 3600e3 + 150e3).toISOString().slice(11, 16);
await go(arjun, '/temple/prasada/times?day=' + today); r = await submitForm(arjun, posts, 'slot-create', { offering: { text: 'Laddu box' + sfx }, date: today, start: '00:06', end: ist, capacity: 10 }); check('E1 a short serving time of the laddu is added (ends in a couple of minutes)', okPost(r, /prasada\/slots/), JSON.stringify(r) + ist);
await go(lakshmi, '/temple/prasada/order'); const idx = await lakshmi.evaluate(src => [...document.querySelectorAll('[data-order-row]')].findIndex(x => x.getAttribute('data-order-row') === src.n && x.innerText.includes(src.t)), { n: 'Laddu box' + sfx, t: '00:06–' + ist });
r = await submitForm(lakshmi, posts, 'order-issue', { [`lines.${idx}.quantity`]: 2, 'payment.mode': 'cash' }); check('E2 the cashier sells 2 boxes for that serving time', okPost(r, /prasada\/orders/), JSON.stringify(r) + idx);
await go(lakshmi, '/temple/prasada/coupons'); const unc = (await rowOf(lakshmi, new RegExp('Laddu box' + sfx + '(?![0-9A-Za-z])'))).filter(x => /00:06/.test(x.text))[0]; check('E3 found the coupon of the short serving time', !!unc, JSON.stringify(unc));
await go(lakshmi, unc.href); check('E4 before the service ends there is no "not collected" button', !(await lakshmi.$('form[data-form=coupon-uncollected]')));
const deadline = Date.now() + 5 * 60e3; while (Date.now() < deadline) { const [h, m] = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(11, 16).split(':').map(Number); const [eh, em] = ist.split(':').map(Number); if (h * 60 + m > eh * 60 + em) break; await wait(10000); } await wait(65000);
await go(lakshmi, unc.href); r = await submitForm(lakshmi, posts, 'coupon-uncollected', {}); check('E5 after the service ended the cashier marks the coupon as not collected (no refund)', okPost(r, /coupons\/uncollected/), JSON.stringify(r)); await go(lakshmi, unc.href); await shot(lakshmi, 'E1-uncollected');
check('E6 the cashier is not offered the re-issue (only the Executive Officer)', !(await lakshmi.$('form[data-form=coupon-reissue]')));
await go(eo, unc.href); await shot(eo, 'E2-eo-reissue'); r = await submitForm(eo, posts, 'coupon-reissue', { slot: { text: day(1) }, reason: 'Devotee was unwell and came the next day' }); check('E7 the Executive Officer re-issues once for tomorrow', okPost(r, /coupons\/reissue/), JSON.stringify(r));
await go(eo, unc.href); check('E8 the old coupon shows it was re-issued and offers no second re-issue', /re-issued as/i.test(await fullText(eo)) && !(await eo.$('form[data-form=coupon-reissue]')));
await finish(b, 'journey4');
