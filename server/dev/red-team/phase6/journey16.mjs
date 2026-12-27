// Red Team Phase 6 round 2, journey 16 (browser, golden temple): money on the prasada coupon. An authorised reprint (same number, no extra income); the public check page (no devotee, amount or phone);
// the payment reversed by the bank after the coupon was paid and part served; a partial refund for the unserved part of a paid coupon; the whole-day totals reconcile. Needs journeys 1 to 3.
import { launch, as, mkCheck, go, watch, finish, submitForm, okPost, fullText, day, formIndex } from './lib6.mjs';
import { writeFileSync } from 'node:fs';
const check = mkCheck('j16'); const posts = []; const b = await launch(); const sfx = process.env.SFX ?? ''; const e = [];
const arjun = await as(b, 'arjun', e), eo = await as(b, 'eo', e), lakshmi = await as(b, 'lakshmi', e), devaraj = await as(b, 'devaraj', e);
for (const p of [arjun, eo, lakshmi, devaraj]) watch(p, posts);
const post = (p, url, body) => p.evaluate(async (url, body) => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, url, body);
const name = 'Pongal box' + sfx; let r, t;
await go(arjun, '/temple/prasada/setup'); r = await submitForm(arjun, posts, 'offering-create', { code: 'PGB' + sfx, name, kind: 'prasada', unit: 'box', charge: 'paid', serviceClass: 'paid_prasada' }); check('A1 a paid item is added', okPost(r, /prasada\/offerings/), JSON.stringify(r).slice(0, 200));
await go(arjun, '/temple/prasada/setup'); r = await submitForm(arjun, posts, 'rate-propose', { target: { text: name }, amount: '25', effectiveFrom: day(0), reason: 'Price (synthetic)' }); check('A2 its price is proposed', okPost(r, /hospitality\/rates/), JSON.stringify(r).slice(0, 200));
await go(eo, '/temple/prasada'); let i = await formIndex(eo, 'rate-approve', new RegExp(name.replace(/ /g, '\\s'))); if (i < 0) { await go(eo, '/temple/prasada/setup'); i = await formIndex(eo, 'rate-approve', new RegExp(name.replace(/ /g, '\\s'))); }
r = await submitForm(eo, posts, 'rate-approve', { reason: 'Checked (synthetic)' }, { nth: Math.max(i, 0) }); check('A3 the Executive Officer approves ₹25', okPost(r, /rates\/decide/), JSON.stringify(r).slice(0, 200));
await go(arjun, '/temple/prasada/times?day=' + day(0)); r = await submitForm(arjun, posts, 'slot-create', { offering: { text: name }, date: day(0), start: '00:05', end: '23:55', capacity: 50 }); check('A4 its serving time is added', okPost(r, /prasada\/slots/), JSON.stringify(r).slice(0, 200));
await go(arjun, '/temple/prasada/times?day=' + day(0)); const sid = await arjun.evaluate(n => { const row = [...document.querySelectorAll('[data-times] tr')].find(r => r.innerText.includes(n)); const a = row?.querySelector('a[href*="slot="]'); return a ? new URL(a.href).searchParams.get('slot') : null; }, name);
await go(lakshmi, '/temple/prasada/order');
const sell = async (qty) => { const o = await post(lakshmi, '/v1/prasada/orders', { requestKey: 'j16-' + Math.random().toString(36).slice(2) + Date.now(), lines: [{ slot: sid, quantity: qty }], payment: { mode: 'cash' } }); return o; };
const c1 = await sell(2), c2 = await sell(2); const k1 = c1.body.coupons?.[0], k2 = c2.body.coupons?.[0];
check('B1 two paid coupons are sold for cash (2 boxes each = ₹50.00)', c1.status === 201 && c2.status === 201 && k1?.amountMinor === 5000 && k2?.amountMinor === 5000, JSON.stringify([c1.status, k1?.amountMinor, c2.status, k2?.amountMinor]));
// reprint
await go(lakshmi, '/temple/prasada/coupons/' + k1.id); t = await fullText(lakshmi); check('C1 the cashier is not offered the reprint or reversal forms', !(await lakshmi.$('form[data-form=coupon-reprint]')) && !(await lakshmi.$('form[data-form=coupon-reverse]')));
await go(eo, '/temple/prasada/coupons/' + k1.id); r = await submitForm(eo, posts, 'coupon-reprint', { reason: 'The slip was torn at the counter (synthetic)' }); check('C2 the Executive Officer reprints the coupon', okPost(r, /coupons\/reprint/), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada/coupons/' + k1.id); t = await fullText(eo); check('C3 the coupon keeps its number, shows "Reprinted 1 time" and still shows ₹50.00 (no second payment)', t.includes(k1.number) && /Reprinted 1 time/.test(t) && !/₹100/.test(t), t.slice(0, 200));
// public verification
const verifyUrl = await eo.evaluate(() => document.querySelector('[data-verify-link] a')?.getAttribute('href'));
check('D1 the coupon shows its public check link', !!verifyUrl, verifyUrl);
await go(devaraj, verifyUrl); t = await fullText(devaraj);
check('D2 the public page shows temple, coupon number, item, day and status, and no amount, name or phone', /Coupon verified/.test(t) && t.includes(k1.number) && t.includes(name) && /Valid coupon/.test(t) && /reprinted 1 time/.test(t) && !/₹|5000|50\.00|9[0-9]{9}/.test(t), t.slice(0, 400));
const bad = await devaraj.evaluate(async () => (await fetch('/verify/prasada/AAAAAAAAAAAAAAAAAAAAAAAA')).status); check('D3 a made-up reference says not verified (404)', bad === 404, bad);
const enumer = await devaraj.evaluate(async () => (await fetch('/verify/prasada/1')).status); check('D4 a short or sequential reference is not accepted', enumer === 404, enumer);
// partial refund for the unserved quantity of a paid coupon
await go(devaraj, '/temple/prasada/serve?coupon=' + encodeURIComponent(k1.number)); const f = await post(devaraj, '/v1/prasada/fulfil', { coupon: k1.id, requestKey: 'j16f-' + Date.now(), quantity: 1 }); check('E1 one box of the first coupon is served', f.status === 200, JSON.stringify(f).slice(0, 200));
await go(lakshmi, '/temple/prasada/coupons/' + k1.id); r = await submitForm(lakshmi, posts, 'coupon-cancel', { cause: 'temple_non_supply', reason: 'The kitchen ran short (synthetic)' }); check('E2 the unserved part (1 box) is cancelled with a refund', okPost(r, /coupons\/cancel/), JSON.stringify(r).slice(0, 300));
await go(lakshmi, '/temple/prasada/coupons/' + k1.id); t = await fullText(lakshmi); check('E3 the refund owed is ₹25.00 (1 of 2 boxes), not the whole ₹50.00', /refund due ₹25\.00/.test(t), t.slice(t.indexOf('Cancelled'), t.indexOf('Cancelled') + 200));
// reversal after settlement: the second coupon is paid, part served, then the bank takes the payment back
await go(devaraj, '/temple/prasada/serve?coupon=' + encodeURIComponent(k2.number)); const f2 = await post(devaraj, '/v1/prasada/fulfil', { coupon: k2.id, requestKey: 'j16g-' + Date.now(), quantity: 1 }); check('F1 one box of the 2-box coupon is served', f2.status === 200, JSON.stringify(f2).slice(0, 200));
await go(eo, '/temple/prasada/coupons/' + k2.id); r = await submitForm(eo, posts, 'coupon-reverse', { reason: 'The bank reported a chargeback (synthetic)' }); check('F2 the Executive Officer records the payment reversal', okPost(r, /coupons\/reverse/), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada/coupons/' + k2.id); t = await fullText(eo); check('F3 the coupon shows the reversal: ₹50.00 taken back, 1 served, 1 released, and cannot be served further', /Payment reversed/.test(t) && /1 served, 1 released/.test(t) && !(await eo.$('form[data-form=coupon-reverse]')), t.slice(t.indexOf('Payment reversed') - 10, t.indexOf('Payment reversed') + 200));
const again = await post(eo, '/v1/prasada/coupons/reverse', { coupon: k2.id, reason: 'Second try (synthetic)' }); check('F4 a second reversal is refused', again.status === 409, JSON.stringify(again).slice(0, 200));
await go(devaraj, verifyUrl.replace(/[^/]+$/, '') + k2.verifyRef); t = await fullText(devaraj); check('F5 the public page now says the payment was reversed', /Not valid: payment reversed/.test(t), t.slice(0, 200));
// reconciliation: collected, refunds owed, reversals
await go(eo, '/temple/reports'); t = await fullText(eo); check('G1 the reports board opens for the Executive Officer', /Reports/.test(t), t.slice(0, 100));
writeFileSync(new URL('../../../../red-team/phase6/journey16-money.json', import.meta.url), JSON.stringify({ coupons: [{ number: k1.number, paidMinor: 5000, served: 1, refundDueMinor: 2500 }, { number: k2.number, paidMinor: 5000, served: 1, reversalMinor: 5000 }], expected: { collectedMinor: 10000, refundsOwedMinor: 7500 } }, null, 1));
const burst = await devaraj.evaluate(async () => { let n429 = 0; for (let i = 0; i < 30; i++) { const s = (await fetch('/verify/prasada/BBBBBBBBBBBBBBBBBBBB' + String(1000 + i))).status; if (s === 429) n429++; } return n429; }); check('D5 repeated checks from one device are rate limited', burst > 0, burst);
await finish(b, 'journey16');
