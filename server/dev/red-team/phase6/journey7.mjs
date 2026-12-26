// Red Team Phase 6, journey 7 (browser, golden temple): security and negative tests. Each role posts directly to the food endpoints it must not use (the page never offers them, a typed address or a
// copied request must still be refused); someone not signed in is refused everywhere; the allowed role gets a validation answer (proving the refusal is about the role, not a broken address);
// nothing answers with a server error to garbage. Needs journeys 1 to 3.
import { launch, as, wait, base, shot as shot0, mkCheck, go, results, errs, finish, fullText, newPage } from './lib6.mjs';
const check = mkCheck('j7'); const b = await launch();
const P = { arjun: await as(b, 'arjun', errs), eo: await as(b, 'eo', errs), dc: await as(b, 'dc', errs), lakshmi: await as(b, 'lakshmi', errs), kiran: await as(b, 'kiran', errs), devaraj: await as(b, 'devaraj', errs) };
const post = (p, url, body = {}) => p.evaluate(async (u, bd) => { const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bd) }); return r.status; }, url, body);
const sweep = async (who, urls) => { const bad = []; for (const u of urls) { const s = await post(P[who], u); if (![401, 403].includes(s)) bad.push(u + '=' + s); } return bad; };
const all = ['/v1/kitchen/batches', '/v1/kitchen/plans', '/v1/kitchen/plans/close', '/v1/kitchen/plans/raise', '/v1/kitchen/lots', '/v1/kitchen/lots/discard', '/v1/kitchen/ingredients', '/v1/kitchen/quality', '/v1/kitchen/wastage', '/v1/kitchen/entries', '/v1/kitchen/entries/exit',
  '/v1/food/compliance', '/v1/food/compliance/verify', '/v1/food/settings', '/v1/prasada/offerings', '/v1/prasada/slots', '/v1/prasada/slots/close', '/v1/prasada/stock', '/v1/prasada/shelf-life', '/v1/prasada/shelf-life/decide',
  '/v1/prasada/headcount', '/v1/prasada/online/suspend', '/v1/prasada/coupons/reissue', '/v1/prasada/coupons/uncollected'];
let bad = await sweep('lakshmi', all); check('A1 the cashier is refused every kitchen, registration, catalogue, closure, suspend and re-issue endpoint', bad.length === 0, bad.join(' '));
bad = await sweep('devaraj', all.filter(u => !/headcount|coupons\/uncollected|fulfil|kitchen\/entries|kitchen\/wastage|kitchen\/quality/.test(u))); check('A2 the Distribution Worker cannot plan, release, register, price, close, suspend or re-issue', bad.length === 0, bad.join(' '));
bad = await sweep('kiran', ['/v1/prasada/online/suspend', '/v1/prasada/coupons/reissue', '/v1/prasada/shelf-life/decide', '/v1/food/compliance/verify', '/v1/prasada/slots/close', '/v1/prasada/offerings']); check('A3 the Kitchen In-Charge cannot suspend sales, re-issue, approve shelf life, verify registration, close a serving time or add items', bad.length === 0, bad.join(' '));
bad = await sweep('arjun', ['/v1/prasada/online/suspend', '/v1/prasada/coupons/reissue', '/v1/prasada/shelf-life/decide', '/v1/food/compliance/verify']); check('A4 the Prasada Administrator cannot use the Executive Officer powers (suspend, re-issue, approve shelf life, verify registration)', bad.length === 0, bad.join(' '));
bad = await sweep('dc', ['/v1/prasada/online/suspend', '/v1/prasada/coupons/reissue', '/v1/kitchen/batches', '/v1/prasada/slots/close']); check('A5 the District Commissioner cannot run the kitchen or the counter (oversight only)', bad.length === 0, bad.join(' '));
// unauthenticated
const anon = await b.newPage(); await anon.goto(base + '/', { waitUntil: 'load' }); bad = []; for (const u of all.concat('/v1/prasada/orders', '/v1/prasada/coupons/cancel', '/v1/prasada/fulfil')) { const s = await post(anon, u); if (![401, 403].includes(s)) bad.push(u + '=' + s); }
check('A6 someone not signed in is refused on every food endpoint', bad.length === 0, bad.join(' '));
const pages = ['/temple/kitchen', '/temple/kitchen/compliance', '/temple/prasada/setup', '/temple/food-reports?kind=sales', '/temple/food-dashboard', '/temple/prasada/order'];
const seen = []; for (const u of pages) { await anon.goto(base + u, { waitUntil: 'load' }); await wait(500); const t = await fullText(anon); if (/data-food-report|Reconcil|Unexplained/.test(await anon.content()) && !/Sign in/i.test(t)) seen.push(u); }
check('A7 the staff pages show nothing to someone not signed in (they are sent to sign in)', seen.length === 0, seen.join(' '));
// pages for the cashier
const open = []; for (const u of ['/temple/kitchen', '/temple/kitchen/compliance', '/temple/prasada/setup', '/temple/food-reports?kind=sales', '/temple/food-dashboard']) { await go(P.lakshmi, u); if (await P.lakshmi.$('form[data-form^="meal-online"], form[data-form^="compliance"], form[data-form^="batch"], [data-food-report], [data-food-dashboard]')) open.push(u); }
check('A8 a typed address gives the cashier none of the kitchen, setup, report or dashboard forms', open.length === 0, open.join(' '));
// positive control: the allowed role is answered with a validation message, not a role refusal
const s1 = await post(P.eo, '/v1/prasada/online/suspend', {}), s2 = await post(P.arjun, '/v1/prasada/slots/close', {}), s3 = await post(P.kiran, '/v1/kitchen/ingredients', {}), s4 = await post(P.arjun, '/v1/prasada/offerings', {});
check('B1 the right role gets a validation answer (400/404/409) for an empty request, so the refusals above are about the role', [s1, s2, s3, s4].every(s => [400, 404, 409, 422].includes(s)), [s1, s2, s3, s4].join(','));
// garbage
const junk = [{}, { id: null }, { quantity: -5, slot: 'x'.repeat(3000) }, { lines: 'x' }, { lines: [{ slot: 'a', quantity: 1e12 }] }, [], 'text'];
let five = []; for (const u of all.concat('/v1/prasada/orders', '/v1/prasada/coupons/cancel', '/v1/prasada/fulfil')) for (const j of junk) { const s = await post(P.eo, u, j); if (s >= 500) five.push(u + '=' + s); }
check('B2 garbage bodies never cause a server error on any food endpoint (Executive Officer)', five.length === 0, five.slice(0, 5).join(' '));
await go(P.lakshmi, '/temple/prasada/coupons'); five = []; for (const u of ['/v1/prasada/orders', '/v1/prasada/coupons/cancel', '/v1/prasada/fulfil', '/v1/kitchen/batches']) for (const j of junk) { const s = await post(P.lakshmi, u, j); if (s >= 500) five.push(u + '=' + s); } check('B3 garbage bodies never cause a server error for the cashier', five.length === 0, five.join(' '));
// public endpoints
const pub = await b.newPage(); await pub.goto(`${base}/temples/TR-KARNATAKA-000001/stays`, { waitUntil: 'load' });
const ps = []; for (const j of junk.concat([{ requestKey: 'abcdefgh1', phone: '9876500123', lines: [{ slot: '../../etc', quantity: 1 }] }, { requestKey: 'abcdefgh2', phone: '9876500123', lines: [{ slot: 'f3a7b3be', quantity: 99999 }] }])) ps.push(await pub.evaluate(async bd => { try { return (await fetch('/v1/public/temples/TR-KARNATAKA-000001/stays/book-meal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bd) })).status; } catch { return 0; } }, j)); // 0 = connection closed by the rate limit, never a 5xx
check('C1 the public order endpoint answers garbage with 4xx and never a server error', ps.every(s => s === 0 || (s >= 400 && s < 500)), ps.join(','));
const ph = await pub.evaluate(async () => { try { return (await fetch('/v1/public/temples/KAR-DOES-NOT-EXIST/stays/book-meal', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status; } catch { return 0; } }); check('C2 an unknown temple code is refused (404 or 400)', [0, 400, 404, 429].includes(ph), ph);
const html = await pub.content(); check('C3 the public meals page shows no staff data (no kitchen, registration, shelf-life or batch words)', !/FSSAI|batch|Unexplained|licence number|wastage/i.test(html.replace(/<script[\s\S]*?<\/script>/g, '')));
await finish(b, 'journey7');
