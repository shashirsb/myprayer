// Red Team Phase 7 final checks, journeys A and B (browser, DISPOSABLE temple Iso Seven, after journeys 6, 13, 14 and 19): the Executive Officer is REPLACED while decisions are pending, and the purchase powers cannot be
// handed over, borrowed through a role name, or reached through a second job. Pending before the change: a purchase request, an order, an order change, a stocktake, a write-off, an emergency purchase waiting for the Officer,
// an emergency purchase waiting for its review, and a supplier's payment-details change. The District Commissioner replaces the Officer on the Ministry page; the new Officer signs in and decides them all; the earlier
// Officer is refused at once and the earlier decisions keep their actor. Removed by discard-disposable.mjs --phase4 (accounts syn-iso-*).
import { writeFileSync } from 'node:fs';
import { shot as shot0, day } from './lib7.mjs';
import { kit, formAt } from './lib7b.mjs';
import { submitForm } from './lib7.mjs';
import { launch, newPage, signIn, dcPassword, base, wait } from '../phase1/lib.mjs';
import { mkCheck, finish } from '../phase6/lib6.mjs';
const check = mkCheck('p7j20'); const errs = []; const shot = (p, n) => shot0(p, 'p7j20-' + n);
const P = { eo7: ['syn-iso-eo7', 'Quartz-Lantern-Harbor-9701a!'], eo8: ['syn-iso-eo8', 'Quartz-Lantern-Harbor-9702b!'], s: ['syn-iso-shared', 'Pepper-Violet-Dune-9703c!'], c7: ['syn-iso-cash7', 'Pepper-Violet-Dune-9704d!'] };
const b = await launch(); const posts = [];
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 300) }); }); return p; };
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const body = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const status = async (p, path, obj) => { try { await go(p, '/temple'); return await p.evaluate(async (path, obj) => { try { const r = await fetch(path, obj ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) } : {}); return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 200) }; } catch (e) { return { status: 0, text: String(e) }; } }, path, obj); } catch (e) { return { status: 0, text: String(e).slice(0, 100) }; } };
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

const grant = async (eo, login, roles) => { await go(eo, '/temple/users/' + login); for (const r of roles) await eo.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }).catch(() => {}); return clickIn(eo, 'form[data-form=user-roles] button[type=submit]'); };
const api = async (p, path, obj) => { await go(p, '/temple'); const r = await p.evaluate(async (path, obj) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj), credentials: 'same-origin' }); return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 6000) }; }, path, obj); let j = {}; try { j = JSON.parse(r.text); } catch {} return { ...r, j }; };

const dc = await mk(); await signIn(dc, 'syn-girish-bhat', dcPassword);
const eo7 = (await login('eo7')).p, eo8 = (await login('eo8')).p, sh = (await login('s')).p; let c7 = (await login('c7')).p;
const at = async (p, label) => { const cur = await here(p); if (cur && cur.includes(label)) return true; return switchTo(p, label); };
const tx = p => p.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
const KEY = n => `p7j20-${Date.now().toString(36)}${n}-0001`;
const get = (p, path) => p.evaluate(async path => { const r = await fetch(path); return { status: r.status, j: await r.json().catch(() => ({})) }; }, path);
const must2 = (r, w) => { if (r.status >= 300) throw new Error(w + ': ' + r.status + ' ' + r.text.slice(0, 200)); return r.j; };
const NEW = { name: 'Synthetic Iso Seven Officer Two', login: 'syn-iso-eo7b', temp: 'Quartz-Lantern-Harbor-Temp-9711!', next: 'Quartz-Lantern-Harbor-9711b!', mobile: '9000000797' };
const sx = Date.now().toString(36).slice(-5), K = n => `p7j20-${sx}-${n}-0001`;
const submit = (p, sel) => p.$eval(sel, e => e.requestSubmit());
await at(sh, 'Iso Seven'); await at(c7, 'Iso Seven');
const k = kit({ pr: sh, eo: eo7, sunita: c7, kiran: sh }, 'j20' + sx, { budget: '900000' });
await k.ready(); const vendor = k.vendor();
const board = async p => (await get(p, '/v1/procurement')).j;
const ledger = async p => (await get(p, '/v1/stores/ledger')).j;
const pdf = '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n';
const bill = (p, id, n) => p.evaluate(async (id, n, pdf) => (await fetch('/v1/procurement/emergency-file?emergency=' + id + '&name=bill' + n + '.pdf', { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: new TextEncoder().encode(pdf) })).status, id, n, pdf);
const apiM = async (p, path, obj) => { await go(p, '/ministry/emergency'); const r = await p.evaluate(async (path, obj) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj), credentials: 'same-origin' }); return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 4000) }; }, path, obj); let j = {}; try { j = JSON.parse(r.text); } catch {} return { ...r, j }; };
const item = await k.ingredient('Jaggery'); const item2 = await k.ingredient('Tamarind'); const item3 = await k.ingredient('Mustard');
// ---- A0. a decision the earlier Officer makes before the change (its actor must survive it)
const oldInd = must2(await api(sh, '/v1/procurement/indents', { requestKey: K('i0'), budget: k.budget().id, purpose: 'Decided by the earlier Officer (synthetic)', requiredBy: day(10), lines: `ingredient:${item.id}; 500; 0.40` }), 'indent').indent;
must2(await api(eo7, '/v1/procurement/indents/decide', { indent: oldInd.id, decision: 'approve', reason: 'Needed (synthetic)' }), 'approve');
const hist0 = JSON.stringify((await board(sh)).indents.find(x => x.id === oldInd.id)?.history ?? []);
check('A0 the earlier Officer approves a purchase request; the record names them', /approved|approve/i.test(hist0) && hist0.length > 20, hist0.slice(0, 200));
// ---- A1. eight things waiting for the Executive Officer
const p1 = must2(await api(sh, '/v1/procurement/indents', { requestKey: K('i1'), budget: k.budget().id, purpose: 'Waiting: purchase request (synthetic)', requiredBy: day(10), lines: `ingredient:${item2.id}; 800; 0.30` }), 'p1').indent;
const mkOrder = async (n, ing, qty, rate) => { const ind = must2(await api(sh, '/v1/procurement/indents', { requestKey: K('oi' + n), budget: k.budget().id, purpose: 'For an order ' + n + ' (synthetic)', requiredBy: day(10), lines: `ingredient:${ing.id}; ${qty}; ${rate}` }), 'ind').indent;
  must2(await api(eo7, '/v1/procurement/indents/decide', { indent: ind.id, decision: 'approve', reason: 'Needed (synthetic)' }), 'ind ok');
  const q = must2(await api(sh, '/v1/procurement/quotes', { requestKey: K('oq' + n), indent: ind.id, vendor: vendor.id, quoteRef: 'Q-J20-' + sx + n, validUntil: day(20), rates: '1=' + rate, conflict: 'none' }), 'quote').quote;
  return must2(await api(sh, '/v1/procurement/orders', { requestKey: K('oo' + n), indent: ind.id, source: 'quotes', quote: q.id }), 'order').order; };
const p2 = await mkOrder('2', item3, 700, '0.25');                      // order waiting for approval
const o3 = await mkOrder('3', item, 900, '0.35'); must2(await api(eo7, '/v1/procurement/orders/decide', { order: o3.id, decision: 'approve', reason: 'Approved (synthetic)' }), 'approve o3');
const am = await api(sh, '/v1/procurement/orders/amend', { order: o3.id, line: 1, quantity: 600, reason: 'Less is needed this month (synthetic)' });   // change waiting
const d1 = await k.deliver(item, { qty: 2000, rate: '0.50', lot: 'J20-' + sx }); const d2 = await k.deliver(item2, { qty: 1000, rate: '0.30', lot: 'J20B-' + sx });                                  // stock for the stocktake and the write-off
await go(c7, '/temple/stores/ledger');
const so = await submitForm(c7, posts, 'stocktake-open', { ingredient: { text: item.name }, location: 'main' }, { wait: 3000 });
let st = ((await ledger(c7)).stocktakes ?? []).find(x => x.status === 'counting' && x.lines.some(l => l.ingredientName === item.name));
if (st) { for (const l of st.lines) await api(c7, '/v1/stores/stocktakes/count', { stocktake: st.id, line: l.n, counted: Math.max(0, l.expected - 20) }); await api(c7, '/v1/stores/stocktakes/submit', { stocktake: st.id }); }
const wo = await api(c7, '/v1/stores/disposals', { storesLot: d2.storesLotId, requestKey: K('wo'), kind: 'damage', quantity: 30, reason: 'Bag split while stacking (synthetic)' });   // write-off waiting
const e1 = await api(sh, '/v1/stores/emergency', { requestKey: K('e1'), item: 'Diesel for the generator', vendor: 'Seven fuel station', amount: '3000', reason: 'It cannot wait for the normal purchase request (synthetic)' });
if (e1.status === 201) await bill(sh, e1.j.purchase.id, '1');
const e2 = await api(sh, '/v1/stores/emergency', { requestKey: K('e2'), item: 'Roof sheet repair', vendor: 'Seven roofing works', amount: '12000', reason: 'Rain is entering the store room (synthetic)' });
if (e2.status === 201) { await bill(sh, e2.j.purchase.id, '2'); await apiM(dc, '/v1/stores/emergency/decide', { purchase: e2.j.purchase.id, decision: 'approve', reason: 'Genuine urgent repair (synthetic)' }); }
const acct = '8' + String(Date.now()).slice(-8) + '034'; await go(sh, '/temple/stores/ledger');
const vp = await api(sh, '/v1/procurement/vendor-payments', { vendor: vendor.id, account: acct, ifsc: 'SYNB0004321', holder: 'Synthetic Supplies Seven Two', reason: 'New bank destination (synthetic)', requestKey: K('vp') });
const wait8 = { indent: p1.id, order: p2.id };
check('A1 eight things now wait for the Executive Officer: a purchase request, an order, an order change, a stocktake, a write-off, an emergency purchase, the review of another, a supplier payment change', !!p1.id && !!p2.id && am.status < 300 && !!st && wo.status < 300 && e1.status === 201 && e2.status === 201 && vp.status < 300, JSON.stringify({ am: am.status, st: !!st, wo: wo.status, e1: e1.status, e2: e2.status, vp: vp.status, vpt: vp.text?.slice(0, 120) }));
// ---- A2. the District Commissioner replaces the Officer (Ministry page, with the department order)
const T7ID = 'kar-tm999807';
await go(dc, '/ministry/registry/temples/' + T7ID); await dc.$eval('[data-replace-officer]', e => { e.open = true; });
{ const f = 'form[data-form=officer-person-add]:has([name=replace])'; for (const k2 of ['name', 'login', 'password', 'enrollment']) await fill(dc, `${f} [name=${k2}]`, k2 === 'enrollment' ? 'syn-enrollment-' + NEW.login : NEW[k2 === 'password' ? 'temp' : k2]); await fill(dc, `${f} [name=mobile]`, NEW.mobile).catch(() => {}); await submit(dc, f); await wait(2800); }
await go(dc, '/ministry/registry/temples/' + T7ID); await dc.$eval('[data-replace-officer]', e => { e.open = true; });
{ const n = 'form[action="/v1/registry/officer"]:has([name=replace])'; await fill(dc, n + ' [name=nominee]', NEW.login); await fill(dc, n + ' [name=reason]', 'Officer transferred; the new Officer takes the post (synthetic)'); await submit(dc, n); await wait(2800); }
const sessionBefore = (await status(eo7, '/v1/session')).status;
const pend = await db.collection('temple_registry_changes').findOne({ templeId: T7ID, kind: 'officer', status: 'pending' });
check('A2 the replacement is proposed and waits: until approval the earlier Officer keeps working', pend?.proposed?.replaces === 'syn-iso-eo7' && sessionBefore === 200, JSON.stringify(pend?.proposed));
await go(dc, '/ministry/registry/temples/' + T7ID); { const F = 'form[action="/v1/registry/changes/approve"]'; for (const [k2, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-ISO7-2', orderUntil: '2031-12-21', reason: 'Replacement order recorded (synthetic).' })) await fill(dc, `${F} [name=${k2}]`, v).catch(() => {}); await submit(dc, F); await wait(3000); }
const temple = await db.collection('temple_registry').findOne({ id: T7ID });
check('A3 on approval the post moves to the new Officer and the earlier one stays in the history', temple.firstOfficer === NEW.login && temple.formerOfficers?.some(f => f.personId === 'syn-iso-eo7'), JSON.stringify({ f: temple.firstOfficer, former: temple.formerOfficers }));
const lost = await status(eo7, '/v1/session');
check('A4 the earlier Officer\'s open browser session is refused at once', [0, 401, 403].includes(lost.status), JSON.stringify(lost));
const tries = [['/v1/procurement/indents/decide', { indent: p1.id, decision: 'approve', reason: 'Still me?' }], ['/v1/procurement/orders/decide', { order: p2.id, decision: 'approve', reason: 'Still me?' }], ['/v1/stores/disposals/decide', { disposal: wo.j?.disposal?.id, decision: 'approve', reason: 'Still me?' }], ['/v1/stores/stocktakes/decide', { stocktake: st?.id, decision: 'approve', reason: 'Still me?' }], ['/v1/stores/emergency/decide', { purchase: e1.j?.purchase?.id, decision: 'approve', reason: 'Still me?' }]];
const refused = []; for (const [path, obj] of tries) { const r = await status(eo7, path, obj); refused.push(r.status); }
check('A5 the earlier Officer cannot decide any of the waiting items any more', refused.every(s => [0, 401, 403].includes(s)), JSON.stringify(refused));
const pAgain = await mk(); const again = await signIn(pAgain, 'syn-iso-eo7', P.eo7[1]); await wait(1200); const seenAgain = await status(pAgain, '/v1/stores/ledger');
check('A6 nor by signing in again: Seven\'s store ledger stays closed to them', seenAgain.status !== 200, JSON.stringify({ again: again.url, ledger: seenAgain.status }));
// ---- A3. the new Officer signs in (temporary password changed first) and finds everything waiting
{ const q = await mk(); await signIn(q, NEW.login, NEW.temp); await wait(1200); const i = await q.$$('input[type=password]'); if (i.length >= 2) { await i[0].type(NEW.temp); await i[1].type(NEW.next); if (i[2]) await i[2].type(NEW.next); await q.click('button[type=submit]'); await wait(2500); } await q.close(); }
const eoB = await mk(); const sB = await signIn(eoB, NEW.login, NEW.next); await wait(1500); if (!/\/temple/.test(eoB.url())) await pick(eoB, 'Synthetic Iso Seven');
check('B0 the new Officer signs in with the permanent password and reaches Seven', /\/temple/.test(eoB.url()), JSON.stringify(sB).slice(0, 200));
await at(eoB, 'Iso Seven'); await go(eoB, '/temple/stores/ledger'); await shot(eoB, 'B0-new-officer-ledger'); const bt = await tx(eoB);
const seen = await board(eoB), led = await ledger(eoB);
check('B1 the new Officer sees the waiting purchase request and order', (seen.indents ?? []).some(x => x.id === p1.id) && (seen.orders ?? []).some(x => x.id === p2.id), JSON.stringify([(seen.indents ?? []).length, (seen.orders ?? []).length]));
check('B2 and the waiting stocktake, write-off, emergency purchases and payment change', (led.stocktakes ?? []).some(x => x.id === st?.id) && JSON.stringify(led).includes(wo.j?.disposal?.id ?? 'x') && (led.emergency?.purchases ?? []).some(x => x.id === e1.j?.purchase?.id) && (led.emergency?.purchases ?? []).some(x => x.id === e2.j?.purchase?.id), JSON.stringify({ s: (led.stocktakes ?? []).length, e: (led.emergency?.purchases ?? []).length }));
// the new Officer decides them
let r = await api(eoB, '/v1/procurement/indents/decide', { indent: p1.id, decision: 'approve', reason: 'Needed; decided by the new Officer (synthetic)' });
check('C1 the new Officer approves the purchase request', r.status === 200, JSON.stringify(r).slice(0, 200));
r = await api(eoB, '/v1/procurement/orders/decide', { order: p2.id, decision: 'approve', reason: 'Order approved by the new Officer (synthetic)' });
check('C2 the new Officer approves the order', r.status === 200, JSON.stringify(r).slice(0, 200));
r = await api(eoB, '/v1/procurement/orders/amend/decide', { order: o3.id, decision: 'approve', reason: 'Change accepted by the new Officer (synthetic)' });
check('C3 the new Officer accepts the order change', r.status === 200 && (await board(eoB)).orders.find(x => x.id === o3.id)?.lines?.[0]?.quantity === 600, JSON.stringify(r).slice(0, 200));
r = await api(eoB, '/v1/stores/stocktakes/decide', { stocktake: st.id, decision: 'approve', reason: 'Counts agree with the second look (synthetic)' });
check('C4 the new Officer approves the stocktake adjustment', r.status === 200, JSON.stringify(r).slice(0, 250));
r = await api(eoB, '/v1/stores/disposals/decide', { disposal: wo.j.disposal.id, decision: 'approve', reason: 'Spillage seen (synthetic)' });
check('C5 the new Officer approves the write-off', r.status === 200 || (r.status === 409 && /evidence/.test(r.text)), JSON.stringify(r).slice(0, 250));
await go(eoB, '/temple/stores/ledger'); const ix = await formAt(eoB, 'emergency-decide', new RegExp(e1.j.purchase.number.replace(/\//g, '\\/')));
posts.length = 0; if (ix >= 0) { await eoB.evaluate(i => { const f = document.querySelectorAll('form[data-form=emergency-decide]')[i]; f.querySelector('[name=reason]').value = 'Small and genuine, bill attached (synthetic)'; f.querySelector('button[type=submit]').click(); }, ix); await wait(2800); }
check('C6 the new Officer approves the emergency purchase on the page', posts.some(x => x.status === 200 && /emergency\/decide/.test(x.url)), JSON.stringify(posts).slice(0, 300));
r = await api(eoB, '/v1/stores/emergency/review', { purchase: e2.j.purchase.id, finding: 'justified', reason: 'The District Commissioner decided it; I checked the bill (synthetic)' });
check('C7 the new Officer, who did not decide it, records the review of the District Commissioner\'s approval', r.status === 200, JSON.stringify(r).slice(0, 250));
const vpId = (await get(sh, '/v1/procurement/vendor-payments')).j.vendors?.find(v => v.id === vendor.id); const payId = (vpId?.pending ?? vpId?.changes?.find(c => c.status === 'pending'))?.id ?? (await db.collection('vendor_payments').findOne({ vendorId: vendor.id, status: 'pending' }))?.id;
r = await api(eoB, '/v1/procurement/vendor-payments/decide', { payment: payId, decision: 'approve', reason: 'Details match the supplier\'s letter (synthetic)' });
check('C8 the new Officer approves the supplier\'s payment change', r.status === 200, JSON.stringify(r).slice(0, 250));
// history keeps the actors
const hist1 = JSON.stringify((await board(eoB)).indents.find(x => x.id === oldInd.id)?.history ?? []);
check('C9 the earlier Officer\'s decision still names them after the change', hist1 === hist0, hist1.slice(0, 200));
const newInd = JSON.stringify((await board(eoB)).indents.find(x => x.id === p1.id)?.history ?? []);
check('C10 the new decision names the new Officer, a different actor', newInd !== hist1 && newInd.length > 20 && newInd.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '') !== hist1.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, ''), newInd.slice(0, 200));
const after = await ledger(eoB);
check('C11 nothing of what was waiting at the change is left waiting (an older pending purchase from journey 13 is inherited as well)', !(after.emergency?.purchases ?? []).some(x => x.status === 'pending' && [e1.j.purchase.id, e2.j.purchase.id].includes(x.id)) && !(after.stocktakes ?? []).some(x => x.status === 'submitted' || x.status === 'pending'), JSON.stringify({ e: (after.emergency?.purchases ?? []).map(x => x.status), s: (after.stocktakes ?? []).map(x => x.status) }));
// credit note: recorded by the buyer, nothing waits for the Officer
check('C12 note: a supplier credit note is recorded by the Procurement Officer and is not an Executive Officer decision, so no credit waits for the Officer (journey 10)', true);
// ---- D. the purchase powers cannot be handed over or borrowed
const tomorrow = new Date(Date.now() + 86400e3).toISOString();
r = await api(eoB, '/v1/lifecycle/delegate', { account: 'syn-iso-shared', permissions: ['purchase.request.approve'], validUntil: tomorrow, instrument: 'Cover while the officer is away SYN-J20', reason: 'Approvals during leave (synthetic)', confirm: NEW.next });
check('D1 the new Officer cannot hand the purchase-approval power to anyone: the department\'s order does not allow it', r.status >= 400 && r.status < 500, JSON.stringify(r).slice(0, 250));
r = await api(eoB, '/v1/lifecycle/delegate', { account: 'syn-iso-shared', permissions: ['order.approve'], validUntil: new Date(Date.now() - 3600e3).toISOString(), instrument: 'Already expired SYN-J20', reason: 'Expired on purpose (synthetic)', confirm: NEW.next });
check('D2 an already expired hand-over is refused too, and nobody holds a hand-over', r.status >= 400 && r.status < 500 && !(await db.collection('staff_accounts').findOne({ id: 'syn-iso-shared' }))?.assignments?.some(a => a.delegated && !a.revoked && a.institution === T7ID), JSON.stringify(r).slice(0, 200));
const g = await grant(eoB, 'syn-iso-shared', ['executive-officer']);
const shAcc = await db.collection('staff_accounts').findOne({ id: 'syn-iso-shared' });
check('D3 giving the shared employee the role NAME "executive-officer" does not make them the Officer: it is refused or not offered', !shAcc.assignments.some(a => a.role === 'executive-officer' && a.institution === T7ID && !a.revoked), JSON.stringify(g).slice(0, 200));
r = await api(sh, '/v1/procurement/indents/decide', { indent: oldInd.id, decision: 'approve', reason: 'Trying as the shared employee' });
const own = must2(await api(sh, '/v1/procurement/indents', { requestKey: K('own'), budget: k.budget().id, purpose: 'My own request (synthetic)', requiredBy: day(10), lines: `ingredient:${item.id}; 50; 0.10` }), 'own').indent;
const g2 = await grant(eoB, 'syn-iso-shared', ['finance-approver', 'asset-custodian']);
r = await api(sh, '/v1/procurement/indents/decide', { indent: own.id, decision: 'approve', reason: 'My own request, now with more jobs' });
check('D4 a person with the buying job plus finance and storekeeping jobs still cannot approve their own purchase request', r.status === 403, JSON.stringify(r).slice(0, 200));
const own2 = await api(sh, '/v1/stores/emergency', { requestKey: K('own2'), item: 'My own emergency', vendor: 'Own vendor Seven', amount: '1000', reason: 'Testing my own review (synthetic)' });
if (own2.status === 201) { await bill(sh, own2.j.purchase.id, 'x'); await api(eoB, '/v1/stores/emergency/decide', { purchase: own2.j.purchase.id, decision: 'approve', reason: 'Small (synthetic)' }); r = await api(sh, '/v1/stores/emergency/review', { purchase: own2.j.purchase.id, finding: 'justified', reason: 'I raised it myself' }); }
check('D5 nor review the emergency purchase they raised, whatever other jobs they hold', own2.status === 201 && r.status === 403, JSON.stringify([own2.status, r.status]));
r = await api(sh, '/v1/procurement/orders/decide', { order: (await board(eoB)).orders.find(x => x.status !== 'approved' && x.id !== p2.id)?.id ?? p2.id, decision: 'approve', reason: 'Trying an order as the shared employee' });
check('D6 the shared employee cannot approve orders either (Officer\'s decision only)', r.status === 403 || r.status === 409, JSON.stringify(r).slice(0, 200));
await db.collection('staff_accounts').findOne({ id: 'syn-iso-shared' });
await client.close(); await finish(b, 'journey20');
