// Red Team Phase 6 round 2, journey 14 (browser, golden temple): races. Real simultaneous requests from separate signed-in browser sessions: two counters take the last portion; a basket with one
// unavailable item takes nothing; two workers serve the same coupon; prepared, reserved and served stock stay distinct. Needs journeys 1 to 3.
import { launch, as, mkCheck, go, watch, finish, submitForm, okPost, fullText, day } from './lib6.mjs';
const check = mkCheck('j14'); const posts = []; const b = await launch(); const sfx = process.env.SFX ?? ''; const e = [];
const arjun = await as(b, 'arjun', e), l1 = await as(b, 'lakshmi', e), l2 = await as(b, 'lakshmi', e), d1p = await as(b, 'devaraj', e), d2p = await as(b, 'devaraj', e);
for (const p of [arjun, l1, l2, d1p, d2p]) watch(p, posts);
const post = (p, url, body) => p.evaluate(async (url, body) => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, url, body);
const key = n => `race-${n}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
await go(arjun, '/temple/prasada/setup');
const mk = async (code, name, cap) => { const o = await post(arjun, '/v1/prasada/offerings', { code: code + sfx, name: name + sfx, kind: 'prasada', unit: 'packet', charge: 'free', serviceClass: 'free_prasada', perReservationLimit: 3 });
  const id = o.body.offering?.id; if (!id) return { err: o }; const s = await post(arjun, '/v1/prasada/slots', { offering: id, date: day(0), start: '00:05', end: '23:55', capacity: cap }); return { id, slot: s.body.slot?.id, status: s.status, err: s.body }; };
const last = await mk('RLAST', 'Last-portion prasada', 1), other = await mk('ROTH', 'Other prasada', 5);
check('A1 two items with serving times are set up (one has a single portion left)', !!last.slot && !!other.slot, JSON.stringify([last.err, other.err]).slice(0, 300));
await go(l1, '/temple/prasada/order'); await go(l2, '/temple/prasada/order');
// 1. two counters, the last portion, at the same instant
const [r1, r2] = await Promise.all([post(l1, '/v1/prasada/orders', { requestKey: key(1), lines: [{ slot: last.slot, quantity: 1 }] }), post(l2, '/v1/prasada/orders', { requestKey: key(2), lines: [{ slot: last.slot, quantity: 1 }] })]);
const wins = [r1, r2].filter(r => r.status === 201), losses = [r1, r2].filter(r => r.status === 409 && /no_availability/.test(JSON.stringify(r.body)));
check('B1 two counters ask for the last portion at the same instant: exactly one gets it, the other is told there is none left', wins.length === 1 && losses.length === 1, JSON.stringify([r1.status, r2.status, r1.body.error, r2.body.error]));
await go(arjun, '/temple/prasada/times?day=' + day(0)); let t = await fullText(arjun); const m = new RegExp('Last-portion prasada' + sfx + '\\s*00:05–23:55\\s*1\\s*1\\s*0\\s*0').test(t);
check('B2 the serving time shows room for 1, given 1, served 0, left 0 (reserved stock is not served stock)', m, t.slice(t.indexOf('Last-portion prasada' + sfx), t.indexOf('Last-portion prasada' + sfx) + 120));
// 2. a basket where one item is no longer available takes nothing
const basket = await post(l1, '/v1/prasada/orders', { requestKey: key(3), lines: [{ slot: other.slot, quantity: 2 }, { slot: last.slot, quantity: 1 }] });
check('C1 a basket with one unavailable item is refused as a whole', basket.status === 409, JSON.stringify(basket.body).slice(0, 200));
await go(arjun, '/temple/prasada/times?day=' + day(0)); t = await fullText(arjun); const idx = t.indexOf('Other prasada' + sfx);
check('C2 the other item in that basket was not taken (given stays 0)', /Other prasada\d*\s*00:05–23:55\s*5\s*0\s*0\s*5/.test(t.slice(idx, idx + 100)), t.slice(idx, idx + 100));
// 3. the same request twice at once makes one coupon
const k = key(4); const [d1, d2] = await Promise.all([post(l1, '/v1/prasada/orders', { requestKey: k, lines: [{ slot: other.slot, quantity: 1 }] }), post(l1, '/v1/prasada/orders', { requestKey: k, lines: [{ slot: other.slot, quantity: 1 }] })]);
const sameNumber = d1.body.coupons?.[0]?.number && d1.body.coupons[0].number === d2.body.coupons?.[0]?.number;
check('D1 the same order sent twice at the same instant (a double tap) makes one coupon', d1.status < 300 && d2.status < 300 && sameNumber, JSON.stringify([d1.status, d2.status, d1.body.coupons?.[0]?.number, d2.body.coupons?.[0]?.number]));
// 4. two workers serve the same one-portion coupon at once
const coupon = d1.body.coupons?.[0]?.id, cnum = d1.body.coupons?.[0]?.number; await go(d1p, '/temple/prasada/serve?coupon=' + encodeURIComponent(cnum)); await go(d2p, '/temple/prasada/serve?coupon=' + encodeURIComponent(cnum));
const [f1, f2] = await Promise.all([post(d1p, '/v1/prasada/fulfil', { coupon, requestKey: key(5) }), post(d2p, '/v1/prasada/fulfil', { coupon, requestKey: key(6) })]);
const served = [f1, f2].filter(r => r.status === 200), refused = [f1, f2].filter(r => r.status >= 400);
check('E1 two sessions of the distribution worker (one worker is assigned at the golden temple; two disposable workers are used in the multi-temple journey) serve the same coupon at the same instant: it is served once and the second is refused', served.length === 1 && refused.length === 1, JSON.stringify([f1.status, f2.status, f1.body.error, f2.body.error]));
await go(arjun, '/temple/prasada/times?day=' + day(0)); t = await fullText(arjun); const j = t.indexOf('Other prasada' + sfx);
check('E2 the serving time shows given 1 and served 1 (stock reserved and served are counted apart)', /Other prasada\d*\s*00:05–23:55\s*5\s*1\s*1\s*4/.test(t.slice(j, j + 100)), t.slice(j, j + 100));
await finish(b, 'journey14');
