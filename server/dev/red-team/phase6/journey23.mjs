// Red Team Phase 6 round 3, journey 23 (browser, DISPOSABLE temples Iso Seven and Iso Eight, after phase4/setup15.mjs and phase6/journey18.mjs): Food and Prasada is now open at BOTH temples (Seven by
// journey 18, Eight here: the officer asks, the District Commissioner approves). ONE employee holds Prasada administrator and Kitchen In-Charge at both temples, each given by that temple's own officer.
// Each temple gets its own items, serving times, ingredients, stock lots and orders. Switching the temple switches the work; the officers' queues and the reports show only their own temple; a request that
// names the other temple (a serving time, an item, an ingredient, a coupon, or a temple id) is refused, never silently done at the working temple. Removed by discard-disposable.mjs --phase4.
import { launch, newPage, signIn, dcPassword, base, wait } from '../phase1/lib.mjs';
import { mkCheck, finish } from './lib6.mjs';
const check = mkCheck('j23'); const errs = [];
const P = { eo7: ['syn-iso-eo7', 'Quartz-Lantern-Harbor-9701a!'], eo8: ['syn-iso-eo8', 'Quartz-Lantern-Harbor-9702b!'], s: ['syn-iso-shared', 'Pepper-Violet-Dune-9703c!'] };
const b = await launch(); const posts = [];
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 300) }); }); return p; };
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const body = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const status = async (p, path, obj) => { await go(p, '/temple'); return p.evaluate(async (path, obj) => { const r = await fetch(path, obj ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) } : {}); return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 200) }; }, path, obj); };
const clickIn = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2500); return posts.slice(); };
const fill = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const opts = p => p.evaluate(() => { const s = document.querySelector('[data-temple-switcher] select'); return s ? [...s.options].map(o => [o.value, o.textContent.trim(), o.selected]) : null; });
const pick = async (p, label) => { await p.evaluate(w => { const c = [...document.querySelectorAll('button, a, label, [role=button], li, div')].filter(e => e.innerText && e.innerText.includes(w) && !e.innerText.includes('Open workspace')); c.sort((a, b) => a.innerText.length - b.innerText.length); c[0]?.click(); }, label); await wait(600); await p.evaluate(() => [...document.querySelectorAll('button')].find(e => /Open workspace/.test(e.innerText))?.click()); await wait(2800); };
const login = async who => { const p = await mk(); const s = await signIn(p, ...P[who]); await wait(1500); if (!/\/temple/.test(p.url())) await pick(p, 'Synthetic Iso Seven'); return { p, s }; };
const here = async p => { const o = await opts(p); return o?.find(x => x[2])?.[1] ?? null; };
const switchTo = async (p, label) => { await go(p, '/temple'); const o = await opts(p); const t = o?.find(x => x[1].includes(label)); if (!t) return false; await p.select('[data-temple-switcher] select', t[0]); await wait(3000); return (await here(p))?.includes(label); };
import { ok } from '../phase4/lib4.mjs';

const base2 = base; const sfx = process.env.SFX ?? ''; const T7 = 'kar-tm999807', T8 = 'kar-tm999808';
const { MongoClient } = await import('mongodb'); const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const day = n => new Date(Date.now() + 5.5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const grant = async (eo, login, roles) => { await go(eo, '/temple/users/' + login); for (const r of roles) await eo.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }).catch(() => {}); return clickIn(eo, 'form[data-form=user-roles] button[type=submit]'); };
const api = async (p, path, obj) => { await go(p, '/temple'); const r = await p.evaluate(async (path, obj) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj), credentials: 'same-origin' }); return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 6000) }; }, path, obj); let j = {}; try { j = JSON.parse(r.text); } catch {} return { ...r, j }; };
const dc = await mk(); await signIn(dc, 'syn-girish-bhat', dcPassword);
let { p: eo7 } = await login('eo7'); let { p: eo8 } = await login('eo8');
// ---- A. open Food at Eight too ----
await go(eo8, '/temple/modules'); await eo8.evaluate(() => [...document.querySelectorAll('[data-ma-ask=prasada] summary')].forEach(x => x.click()));
if (await eo8.$('[data-ma-ask=prasada] form')) { await fill(eo8, '[data-ma-ask=prasada] form [name=reason]', 'Isolation scenario: open Food and Prasada at Eight as well.'); await clickIn(eo8, '[data-ma-ask=prasada] button[type=submit]'); await go(dc, '/ministry/modules');
  const di = await dc.evaluate(() => [...document.querySelectorAll('form[data-form=module-request-approve]')].findIndex(f => /Iso Eight/.test(f.closest('li,tr,section,article')?.innerText ?? '') && /Food|Prasada|meal/i.test(f.closest('li,tr,section,article')?.innerText ?? '')));
  if (di >= 0) { await dc.evaluate(i => { const f = [...document.querySelectorAll('form[data-form=module-request-approve]')][i]; const n = f.querySelector('[name=note]'); if (n) { n.value = 'Approved for the pilot.'; n.dispatchEvent(new Event('input', { bubbles: true })); } f.querySelector('button[type=submit],button').click(); }, di); await wait(3000); } }
await go(eo8, '/temple/modules'); let t = await body(eo8); 
check('A1 Food and Prasada is open at Eight (at least "1 Open"), as it already is at Seven', /\b[1-9]\d* Open\b/.test(t), t.slice(0, 200));
await go(eo7, '/temple/modules'); t = await body(eo7); check('A2 it is still open at Seven (separate approvals, one for each temple)', /\b[1-9]\d* Open\b/.test(t));
// ---- B. one employee, food jobs at both temples, each given by that temple's officer ----
let r = await grant(eo7, 'syn-iso-shared', ['prasada-administrator', 'kitchen-lead']); const r8 = await grant(eo8, 'syn-iso-shared', ['prasada-administrator', 'kitchen-lead']);
check('B1 each temple\'s officer gives the shared employee the Prasada administrator and Kitchen In-Charge jobs', ok(r, /users\/roles/) && ok(r8, /users\/roles/), JSON.stringify([r, r8]));
const sh = (await login('s')).p; await go(sh, '/temple'); let o = await opts(sh); const to7 = o?.find(x => /Iso Seven/.test(x[1])), to8 = o?.find(x => /Iso Eight/.test(x[1]));
check('B2 the shared employee gets the temple selector with Seven and Eight', Array.isArray(o) && o.length === 2 && !!to7 && !!to8, JSON.stringify(o));
const at = async (p, label) => { const cur = await here(p); if (cur && cur.includes(label)) return true; return switchTo(p, label); };
// ---- C. each temple: its own item, serving time, ingredient, stock, order ----
const mkFor = async (label, tid, code, name, ing) => {
  const ok1 = await at(sh, label);
  const off = await api(sh, '/v1/prasada/offerings', { code: code + sfx, name: name + sfx, kind: 'prasada', unit: 'box', charge: 'free', serviceClass: 'free_prasada', perReservationLimit: 3 });
  const slot = await api(sh, '/v1/prasada/slots', { offering: off.j.offering?.id, date: day(1), start: '10:00', end: '10:45', capacity: 5 });
  const ingr = await api(sh, '/v1/kitchen/ingredients', { code: ing + sfx, name: ing + ' stock' + sfx, unit: 'g' });
  const lot = await api(sh, '/v1/kitchen/lots', { ingredient: ingr.j.ingredient?.id, lotCode: 'ISO-' + code + sfx + Date.now() % 1000, supplier: 'Synthetic Mills', sourceReference: 'DN/' + code + '/' + sfx + '1', quantity: 5000, expiresOn: day(30) });
  const ord = await api(sh, '/v1/prasada/orders', { requestKey: 'iso-' + code + sfx + Date.now(), lines: [{ slot: slot.j.slot?.id, quantity: 2 }] });
  return { ok1, off, slot, ingr, lot, ord };
};
const S = await mkFor('Iso Seven', T7, 'SVN', 'Seven laddu', 'Jaggery'), E = await mkFor('Iso Eight', T8, 'EGT', 'Eight laddu', 'Sugar');
check('C1 at Seven the employee adds an item, a serving time, an ingredient and a stock lot, and gives a coupon', S.ok1 && S.off.status === 201 && S.slot.status === 201 && S.ingr.status === 201 && S.lot.status === 201 && S.ord.status < 300, JSON.stringify([S.off.status, S.slot.status, S.ingr.status, S.lot.status, S.ord.status, S.ord.text]).slice(0, 400));
check('C2 after switching to Eight she does the same there, with other names', E.ok1 && E.off.status === 201 && E.slot.status === 201 && E.ingr.status === 201 && E.lot.status === 201 && E.ord.status < 300, JSON.stringify([E.off.status, E.slot.status, E.ingr.status, E.lot.status, E.ord.status, E.ord.text]).slice(0, 400));
const rec = async (c, id) => db.collection(c).findOne({ id });
check('C3 every record is stored with its own temple: item, serving time, ingredient, lot and order', (await rec('prasada_offerings', S.off.j.offering?.id))?.institution === T7 && (await rec('prasada_offerings', E.off.j.offering?.id))?.institution === T8 && (await rec('prasada_service_slots', S.slot.j.slot?.id))?.institution === T7 && (await rec('prasada_service_slots', E.slot.j.slot?.id))?.institution === T8 && (await rec('kitchen_ingredients', S.ingr.j.ingredient?.id))?.institution === T7 && (await rec('kitchen_ingredients', E.ingr.j.ingredient?.id))?.institution === T8 && (await db.collection('prasada_coupons').countDocuments({ slotId: S.slot.j.slot?.id, institution: T7 })) === 1 && (await db.collection('prasada_coupons').countDocuments({ slotId: E.slot.j.slot?.id, institution: T8 })) === 1, 'see database');
// ---- D. switching changes what the employee sees ----
await at(sh, 'Iso Seven'); await go(sh, '/temple/prasada/setup'); let a = await body(sh); await at(sh, 'Iso Eight'); await go(sh, '/temple/prasada/setup'); let b8 = await body(sh);
check('D1 the setup screen at Seven lists Seven\'s item and not Eight\'s; after switching, the reverse', /Seven laddu/.test(a) && !/Eight laddu/.test(a) && /Eight laddu/.test(b8) && !/Seven laddu/.test(b8), `${a.includes('Seven laddu')} ${a.includes('Eight laddu')} ${b8.includes('Seven laddu')} ${b8.includes('Eight laddu')}`);
await at(sh, 'Iso Seven'); await go(sh, '/temple/kitchen/stock'); a = await sh.content(); await at(sh, 'Iso Eight'); await go(sh, '/temple/kitchen/stock'); b8 = await sh.content();
check('D2 stock at Seven shows Seven\'s ingredient only; at Eight, Eight\'s only', /Jaggery stock/.test(a) && !/Sugar stock/.test(a) && /Sugar stock/.test(b8) && !/Jaggery stock/.test(b8), `${/Jaggery stock/.test(a)} ${/Sugar stock/.test(a)} ${/Jaggery stock/.test(b8)} ${/Sugar stock/.test(b8)}`);
// ---- E. approvals, queues and reports ----
await at(sh, 'Iso Seven'); const price = async (label, offId, amount) => { await at(sh, label); return api(sh, '/v1/prasada/offerings', { code: 'PD' + label.slice(-5).trim() + sfx, name: label + ' paid item' + sfx, kind: 'prasada', unit: 'box', charge: 'paid', serviceClass: 'paid_prasada', perReservationLimit: 2 }); };
const pi7 = await price('Iso Seven'), pi8 = await price('Iso Eight');
const ask = async (label, off, amt) => { await at(sh, label); return api(sh, '/v1/hospitality/rates', { module: 'prasada', target: off, amount: amt, effectiveFrom: day(1), reason: 'Price (synthetic)', requestKey: 'iso-r-' + label.slice(-5).trim() + sfx + Date.now() }); };
const k7 = await ask('Iso Seven', pi7.j.offering?.id, '30'), k8 = await ask('Iso Eight', pi8.j.offering?.id, '45');
await go(eo7, '/temple/prasada/setup'); const q7 = await body(eo7); await go(eo8, '/temple/prasada/setup'); const q8 = await body(eo8);
check('E1 each officer\'s queue shows only their own temple\'s price ask (₹30 at Seven, ₹45 at Eight)', k7.status < 300 && k8.status < 300 && /Seven paid item/.test(q7) && !/Eight paid item/.test(q7) && /Eight paid item/.test(q8) && !/Seven paid item/.test(q8), `${k7.status} ${k8.status}`);
const decide7 = await api(eo8, '/v1/hospitality/rates/decide', { rate: k7.j.rate?.id, decision: 'approve', reason: 'Checked (synthetic)' });
check('E2 Eight\'s officer cannot decide Seven\'s price ask (refused, still waiting)', decide7.status >= 400 && decide7.status !== 500 && (await rec('hospitality_rate_revisions', k7.j.rate?.id))?.status === 'pending', JSON.stringify(decide7).slice(0, 200));
const rep = async (p) => { await go(p, `/temple/food-reports?kind=coupons&from=${day(0)}&to=${day(2)}`); return body(p); }; const rp7 = await rep(eo7), rp8 = await rep(eo8);
check('E3 the food report at Seven shows Seven\'s coupon and not Eight\'s; at Eight the reverse', /Seven laddu/.test(rp7) && !/Eight laddu/.test(rp7) && /Eight laddu/.test(rp8) && !/Seven laddu/.test(rp8), `${rp7.slice(0, 150)} || ${rp8.slice(0, 150)}`);
// ---- F. forged and conflicting temple identifiers ----
await at(sh, 'Iso Eight'); const before = await db.collection('prasada_service_slots').findOne({ id: S.slot.j.slot?.id });
const f1 = await api(sh, '/v1/prasada/orders', { requestKey: 'iso-f1-' + sfx + Date.now(), lines: [{ slot: S.slot.j.slot?.id, quantity: 1 }] });
const f2 = await api(sh, '/v1/prasada/offerings', { code: 'FRG' + sfx, name: 'Forged' + sfx, kind: 'prasada', unit: 'box', charge: 'free', serviceClass: 'free_prasada', perReservationLimit: 2, institution: T7 });
const f3 = await api(sh, '/v1/prasada/slots', { offering: S.off.j.offering?.id, date: day(1), start: '12:00', end: '12:45', capacity: 5 });
const f4 = await api(sh, '/v1/kitchen/lots', { ingredient: S.ingr.j.ingredient?.id, lotCode: 'FORGED' + sfx, supplier: 'x', sourceReference: 'DN/F/1' + sfx, quantity: 100, expiresOn: day(30) });
const seven1 = (await db.collection('prasada_coupons').find({ slotId: S.slot.j.slot?.id }).toArray())[0];
const f5 = await api(sh, '/v1/prasada/fulfil', { coupon: seven1?.id, requestKey: 'iso-f5-' + sfx + Date.now() });
const after = await db.collection('prasada_service_slots').findOne({ id: S.slot.j.slot?.id });
check('F1 working at Eight, an order for Seven\'s serving time is refused (not redirected, not recorded)', f1.status >= 400 && f1.status !== 500 && before.allocated === after.allocated && (await db.collection('prasada_coupons').countDocuments({ institution: T8, slotId: S.slot.j.slot?.id })) === 0, JSON.stringify(f1).slice(0, 200));
check('F2 an item that names Seven\'s temple id while working at Eight is refused with "temple mismatch", nothing is stored', f2.status === 409 && /temple_mismatch/.test(f2.text) && (await db.collection('prasada_offerings').countDocuments({ code: 'FRG' + sfx })) === 0, JSON.stringify(f2).slice(0, 200));
check('F3 a serving time for Seven\'s item, a stock lot for Seven\'s ingredient and serving Seven\'s coupon are each refused from Eight', f3.status >= 400 && f3.status !== 500 && f4.status >= 400 && f4.status !== 500 && f5.status >= 400 && f5.status !== 500, JSON.stringify([f3.status, f4.status, f5.status]));
check('F4 Seven\'s data is unchanged by all of it (one coupon, same count, no new serving time or lot)', (await db.collection('prasada_coupons').countDocuments({ institution: T7 })) === 1 && (await db.collection('prasada_service_slots').countDocuments({ institution: T7, offeringId: S.off.j.offering?.id })) === 1 && (await db.collection('kitchen_stock_lots').countDocuments({ lotCode: 'FORGED' + sfx })) === 0, 'database');
// all 19 reports at each temple name only that temple's own data
const kinds19 = ['meals', 'annadanam', 'sales', 'classes', 'orders', 'batches', 'reconciliation', 'quality', 'wastage', 'shelf', 'uncollected', 'refunds', 'closures', 'online', 'compliance', 'kitchen', 'limits', 'exceptions', 'ministry'];
let leaks = [], blanks = [];
for (const k of kinds19) { for (const [p, mine, other, tname] of [[eo7, 'Seven', 'Eight', 'Synthetic Iso Seven'], [eo8, 'Eight', 'Seven', 'Synthetic Iso Eight']]) { await go(p, `/temple/food-reports?kind=${k}&from=${day(0)}&to=${day(2)}&format=print`); const tx = await body(p); if (new RegExp(other + ' (laddu|paid item)|' + (other === 'Seven' ? 'Jaggery' : 'Sugar') + ' stock', 'i').test(tx)) leaks.push([k, mine]); if (!tx.includes(tname)) blanks.push([k, mine]); } }
check('F5 all 19 reports at each temple carry that temple\'s own name and nothing of the other temple\'s items or stock', leaks.length === 0 && blanks.length === 0, JSON.stringify([leaks, blanks]));
// ---- G. a person who holds a seat at only one temple ----
const eo8try = await api(eo8, '/v1/prasada/orders', { requestKey: 'iso-g1-' + sfx + Date.now(), lines: [{ slot: S.slot.j.slot?.id, quantity: 1 }] });
check('G1 Eight\'s officer, who works only at Eight, cannot touch Seven\'s serving time either', eo8try.status >= 400 && eo8try.status !== 500, JSON.stringify(eo8try).slice(0, 200));
await client.close(); await finish(b, 'journey23');
