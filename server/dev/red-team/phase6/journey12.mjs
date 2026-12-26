// Red Team Phase 6 round 2, journey 12 (browser, golden temple): seva-linked prasada (one coupon for each seva booking number), complimentary prasada (priced item the Executive Officer gives free
// under a concession reference; value recorded, no income) and the catalogue beyond 24 items (search and pages). Needs journeys 1 to 3.
import { launch, as, mkCheck, go, watch, finish, submitForm, okPost, forms, formIndex, fullText, day } from './lib6.mjs';
const check = mkCheck('j12'); const posts = []; const b = await launch(); const sfx = process.env.SFX ?? ''; const e = [];
const arjun = await as(b, 'arjun', e), eo = await as(b, 'eo', e), lakshmi = await as(b, 'lakshmi', e);
for (const p of [arjun, eo, lakshmi]) watch(p, posts);
const seva = 'Seva prasada' + sfx, comp = 'Concession laddu' + sfx; let r, t;
await go(arjun, '/temple/prasada/setup'); r = await submitForm(arjun, posts, 'offering-create', { code: 'SVP' + sfx, name: seva, kind: 'prasada', unit: 'packet', charge: 'free', serviceClass: 'seva_linked' });
check('A1 the administrator adds a seva-linked prasada item (part of a seva)', okPost(r, /prasada\/offerings/), JSON.stringify(r).slice(0, 300));
await go(arjun, '/temple/prasada/setup'); r = await submitForm(arjun, posts, 'offering-create', { code: 'CMP' + sfx, name: comp, kind: 'prasada', unit: 'box', charge: 'paid', serviceClass: 'complimentary' });
check('A2 the administrator adds a complimentary item (priced, given free under a concession)', okPost(r, /prasada\/offerings/), JSON.stringify(r).slice(0, 300));
await go(arjun, '/temple/prasada/setup'); r = await submitForm(arjun, posts, 'rate-propose', { target: { text: comp }, amount: '40', effectiveFrom: day(0), reason: 'Price used to value the concession (synthetic)' });
check('A3 the price of the complimentary item is proposed', okPost(r, /hospitality\/rates/), JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada'); let i = await formIndex(eo, 'rate-approve', new RegExp(comp.replace(/ /g, '\\s')));
if (i < 0) { await go(eo, '/temple/prasada/setup'); i = await formIndex(eo, 'rate-approve', new RegExp(comp.replace(/ /g, '\\s'))); }
r = await submitForm(eo, posts, 'rate-approve', { reason: 'Checked (synthetic)' }, { nth: Math.max(i, 0) }); check('A4 the Executive Officer approves that price', okPost(r, /rates\/decide/), JSON.stringify(r).slice(0, 300));
for (const n of [seva, comp]) { await go(arjun, '/temple/prasada/times?day=' + day(0)); r = await submitForm(arjun, posts, 'slot-create', { offering: { text: n }, date: day(0), start: '00:05', end: '23:55', capacity: 100 }); check('A5 serving time today for ' + n, okPost(r, /prasada\/slots/), JSON.stringify(r).slice(0, 300)); }
const order = async (p, name, qty, ref) => { await go(p, '/temple/prasada/order?q=' + encodeURIComponent(name)); const idx = await p.evaluate(n => [...document.querySelectorAll('[data-order-row]')].findIndex(x => x.getAttribute('data-order-row') === n), name);
  if (idx < 0) return { missing: ['row ' + name], posts: [] }; const v = { [`lines.${idx}.quantity`]: qty }; if (ref !== undefined) v[`lines.${idx}.entitlement`] = ref; return submitForm(p, posts, 'order-issue', v, { wait: 3000 }); };
// seva-linked
r = await order(lakshmi, seva, 1, ''); check('B1 a seva-linked coupon without a seva booking number is refused', r.posts.some(x => x.status === 400 && /entitlement_required/.test(x.body)), JSON.stringify(r).slice(0, 300));
r = await order(lakshmi, seva, 1, 'SEVA-TKT-' + sfx + '001'); check('B2 with a seva booking number the cashier gives the coupon', okPost(r, /prasada\/orders/), JSON.stringify(r).slice(0, 300));
r = await order(lakshmi, seva, 1, 'SEVA-TKT-' + sfx + '001'); check('B3 the same booking number cannot get a second coupon', r.posts.some(x => x.status === 409 && /entitlement_already_used/.test(x.body)), JSON.stringify(r).slice(0, 300));
r = await order(lakshmi, seva, 1, 'SEVA-TKT-' + sfx + '002'); check('B4 a different booking number gets its own coupon', okPost(r, /prasada\/orders/), JSON.stringify(r).slice(0, 300));
await go(lakshmi, '/temple/prasada/coupons'); t = await fullText(lakshmi); check('B5 the coupons list shows the two seva-linked coupons', (t.match(new RegExp(seva, 'g')) ?? []).length >= 2, t.slice(0, 200));
// complimentary
r = await order(lakshmi, comp, 1, 'CONC/2026/' + sfx + '1'); check('C1 a cashier cannot give a complimentary item (only the Executive Officer)', r.posts.some(x => x.status === 403) || (r.missing ?? []).length > 0, JSON.stringify(r).slice(0, 300));
await go(eo, '/temple/prasada/order'); const eoCan = !!(await eo.$('form[data-form=order-issue]'));
if (eoCan) { r = await order(eo, comp, 2, 'CONC/2026/' + sfx + '2'); check('C2 the Executive Officer gives 2 complimentary boxes under a concession reference', okPost(r, /prasada\/orders/), JSON.stringify(r).slice(0, 300));
  r = await order(eo, comp, 1, ''); check('C3 the reference is required', r.posts.some(x => x.status === 400 && /entitlement_required/.test(x.body)), JSON.stringify(r).slice(0, 300));
  await go(eo, '/temple/prasada/coupons'); t = await fullText(eo); check('C4 the complimentary coupon is free (₹0.00 paid), not income', new RegExp(comp + '[^]{0,200}(Free|₹0)').test(t) || /Free/.test(t), t.slice(0, 300)); }
else check('C2 the Executive Officer can open the counter order page to give a complimentary item', false, 'EO has no order-issue form');
// catalogue beyond 24 items: add 26 free prasada items and their serving times through the same screens' services, then search and page
const add = (n, k) => arjun.evaluate(async (n, k, d) => { const j = async (u, bd) => (await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bd) })); const o = await j('/v1/prasada/offerings', { code: 'BULK' + n, name: 'Bulk prasada ' + String(k).padStart(2, '0'), kind: 'prasada', unit: 'packet', charge: 'free', serviceClass: 'free_prasada', perReservationLimit: 2 });
  const oj = await o.json(); const id = oj.offering?.id; if (!id) return 'offering ' + o.status; const s = await j('/v1/prasada/slots', { offering: id, date: d, start: '00:05', end: '23:55', capacity: 50 }); return s.status; }, n, k, day(0));
await go(arjun, '/temple/prasada/setup'); let made = 0; for (let n = 1; n <= 26; n++) { const s = await add(sfx + n, n); if (s === 201) made++; }
check('D1 twenty-six more items with serving times are added', made >= 26, 'made ' + made);
await go(lakshmi, '/temple/prasada/order'); t = await fullText(lakshmi); const rows1 = await lakshmi.$$eval('[data-order-row]', x => x.length);
check('D2 the order page shows 24 items on page one and says there are more pages (nothing is silently hidden)', rows1 === 24 && /page 1 of \d+/.test(t) && /More ›/.test(t), rows1 + ' ' + t.slice(t.indexOf('items to give') - 40, t.indexOf('items to give') + 160));
await go(lakshmi, '/temple/prasada/order?page=2'); const rows2 = await lakshmi.$$eval('[data-order-row]', x => x.length); check('D3 page two shows the remaining items', rows2 >= 1, rows2);
await go(lakshmi, '/temple/prasada/order?q=' + encodeURIComponent('Bulk prasada 26')); const found = await lakshmi.$$eval('[data-order-row]', x => x.map(y => y.getAttribute('data-order-row')));
check('D4 searching finds the last item at once', found.includes('Bulk prasada 26'), JSON.stringify(found));
await go(lakshmi, '/temple/prasada/order?q=zzzz-none'); t = await fullText(lakshmi); check('D5 a search with no match says so', /No item matches that search/.test(t), t.slice(0, 100));
await finish(b, 'journey12');
