// Red Team Phase 7 round 2, journey 14 (browser, DISPOSABLE temples Iso Seven and Iso Eight, after phase4/setup15, phase6/journey18, phase7/journey6): staff changes and separation of duties at work (J16).
// A supplier's payment details are changed on the page and only an independent approver can accept them (the full number is never shown); delegating the purchase-approval power is refused because the
// officer's order does not allow handing it over; a person who holds the buying job cannot approve their own request; a storekeeper is suspended while a delivery is waiting for its count, cannot finish it,
// and the delivery is counted in by the second person; the work resumes after reinstatement without a duplicate. Removed by discard-disposable.mjs --phase4.
import { writeFileSync } from 'node:fs';
import { shot as shot0, day } from './lib7.mjs';
import { kit } from './lib7b.mjs';
import { launch, newPage, signIn, dcPassword, base, wait } from '../phase1/lib.mjs';
import { mkCheck, finish } from '../phase6/lib6.mjs';
const check = mkCheck('p7j14'); const errs = []; const shot = (p, n) => shot0(p, 'p7j14-' + n);
const P = { eo7: ['syn-iso-eo7', 'Quartz-Lantern-Harbor-9701a!'], eo8: ['syn-iso-eo8', 'Quartz-Lantern-Harbor-9702b!'], s: ['syn-iso-shared', 'Pepper-Violet-Dune-9703c!'], c7: ['syn-iso-cash7', 'Pepper-Violet-Dune-9704d!'] };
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

const grant = async (eo, login, roles) => { await go(eo, '/temple/users/' + login); for (const r of roles) await eo.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }).catch(() => {}); return clickIn(eo, 'form[data-form=user-roles] button[type=submit]'); };
const api = async (p, path, obj) => { await go(p, '/temple'); const r = await p.evaluate(async (path, obj) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj), credentials: 'same-origin' }); return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 6000) }; }, path, obj); let j = {}; try { j = JSON.parse(r.text); } catch {} return { ...r, j }; };

const dc = await mk(); await signIn(dc, 'syn-girish-bhat', dcPassword);
const eo7 = (await login('eo7')).p, eo8 = (await login('eo8')).p, sh = (await login('s')).p; let c7 = (await login('c7')).p;
const at = async (p, label) => { const cur = await here(p); if (cur && cur.includes(label)) return true; return switchTo(p, label); };
const tx = p => p.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
const KEY = n => `p7j14-${Date.now().toString(36)}${n}-0001`;
const get = (p, path) => p.evaluate(async path => { const r = await fetch(path); return { status: r.status, j: await r.json().catch(() => ({})) }; }, path);
const must2 = (r, w) => { if (r.status >= 300) throw new Error(w + ': ' + r.status + ' ' + r.text.slice(0, 200)); return r.j; };
const EOPW = P.eo7[1];
await at(sh, 'Iso Seven');
// ---- A. a supplier's payment details
const k = kit({ pr: sh, eo: eo7, sunita: c7, kiran: sh }, 'j14' + Date.now().toString(36).slice(-4), { budget: '40000' });
await k.ready(); const vendor = k.vendor();
await go(sh, '/temple/stores/ledger'); await shot(sh, 'A0-vendor-payment');
const acct = '9' + String(Date.now()).slice(-8) + '012';
for (const [n, v] of [['vendor', vendor.id], ['account', acct], ['ifsc', 'SYNB0001234'], ['holder', 'Synthetic Supplies Seven'], ['reason', 'First approved bank destination (synthetic)']]) await fill(sh, `form[data-form=vendor-payment-propose] [name=${n}]`, v);
let r = await clickIn(sh, 'form[data-form=vendor-payment-propose] button[type=submit]');
check('A1 the Procurement administrator proposes the supplier\'s payment details on the page', r.some(x => x.status === 201 && /vendor-payments/.test(x.url)) && !r.some(x => x.body.includes(acct)), JSON.stringify(r).slice(0, 300));
const pay = (await get(sh, '/v1/procurement/vendor-payments')).j.vendors?.find(v => v.id === vendor.id);
const pend = JSON.stringify(pay?.history ?? pay ?? {});
check('A2 the pending change shows only the last four digits, never the full number', new RegExp(acct.slice(-4)).test(pend) && !pend.includes(acct), pend.slice(0, 300));
await go(sh, '/temple/stores/ledger'); const shTxt = await tx(sh);
check('A3 the proposer is not offered the approval and the page shows the number masked', !(await sh.$('form[data-form=vendor-payment-approve]')) && !shTxt.includes(acct), shTxt.length + '');
const payId = (pay.changes ?? pay.pending ?? [pay.pendingChange]).filter(Boolean)[0]?.id ?? (await db.collection('vendor_payments').findOne({ vendorId: vendor.id, status: 'pending' }))?.id;
r = await api(sh, '/v1/procurement/vendor-payments/decide', { payment: payId, decision: 'approve', reason: 'My own change' });
check('A4 the person who proposed it cannot approve it', r.status === 403, JSON.stringify(r).slice(0, 200));
r = await api(eo8, '/v1/procurement/vendor-payments/decide', { payment: payId, decision: 'approve', reason: 'Not my temple' });
check('A5 Eight\'s officer cannot approve Seven\'s supplier change', r.status === 403 || r.status === 404, JSON.stringify(r).slice(0, 200));
await go(eo7, '/temple/stores/ledger'); await shot(eo7, 'A1-vendor-payment-approval'); const eoTxt = await tx(eo7);
check('A6 Seven\'s Executive Officer sees the change with the last four digits, the bank code and the proposer\'s reason', eoTxt.includes(acct.slice(-4)) && /First approved bank destination/.test(eoTxt) && /SYNB0001234/.test(eoTxt) && !eoTxt.includes(acct), eoTxt.slice(0, 120));
await fill(eo7, 'form[data-form=vendor-payment-approve] [name=reason]', 'Matches the bank letter on file (synthetic)');
r = await clickIn(eo7, 'form[data-form=vendor-payment-approve] button[type=submit]');
check('A7 the Executive Officer approves it on the page', r.some(x => x.status === 200 && /vendor-payments\/decide/.test(x.url)), JSON.stringify(r).slice(0, 300));
r = await api(sh, '/v1/procurement/vendor-payments', { requestKey: KEY('a8'), vendor: vendor.id, account: acct, ifsc: 'SYNB0001234', holder: 'Synthetic Supplies Seven', reason: 'Same details again' });
check('A8 sending the same details again is refused as unchanged', r.status === 409 && /payment_details_unchanged/.test(r.text), JSON.stringify(r).slice(0, 200));
// ---- B. delegation and own approvals
const tomorrow = new Date(Date.now() + 86400e3).toISOString();
r = await api(eo7, '/v1/lifecycle/delegate', { account: 'syn-iso-shared', permissions: ['purchase.request.approve'], validUntil: tomorrow, instrument: 'Cover while the officer is away SYN-J14', reason: 'Purchase approvals during leave (synthetic)', confirm: EOPW });
check('B1 the Executive Officer cannot hand the purchase-approval power to the shared employee because the department\'s order does not allow handing over', r.status >= 400 && r.status < 500, JSON.stringify(r).slice(0, 300));
const bud = await api(sh, '/v1/procurement/budgets', { requestKey: KEY('b2'), head: 'DEL' + Date.now().toString(36).slice(-4).toUpperCase(), name: 'Delegation test head', fiscalYear: '2026-27', amount: '5000' });
const bid = bud.j.budget?.id;
r = await api(sh, '/v1/procurement/budgets/decide', { budget: bid, decision: 'approve', reason: 'Approve my own head' });
check('B2 the Procurement administrator who made a budget head cannot approve it, even though one person holds both buying and other jobs', r.status === 403, JSON.stringify(r).slice(0, 200));
r = await api(c7, '/v1/procurement/budgets/decide', { budget: bid, decision: 'approve', reason: 'A storekeeper is not an approver' });
check('B3 the storekeeper cannot approve it either', r.status === 403, JSON.stringify(r).slice(0, 200));
await api(eo7, '/v1/procurement/budgets/decide', { budget: bid, decision: 'reject', reason: 'Only a test head (synthetic)' });
// ---- C. the storekeeper is suspended while a delivery waits for its count
const g1 = await grant(eo7, 'syn-iso-cash7', ['asset-custodian']);
check('C0 the Executive Officer gives the cashier the Storekeeper job (or they already hold it)', ok(g1, /users\/roles/) || g1.some(x => /no_change/.test(x.body)), JSON.stringify(g1).slice(0, 200));
c7 = (await login('c7')).p; await at(c7, 'Iso Seven');
const ing = await k.ingredient('Rice'), K2 = k;
// order approved, delivery recorded by c7, counting waits for the second person
const n = Date.now().toString(36).slice(-4);
const ind = must2(await api(sh, '/v1/procurement/indents', { requestKey: KEY('c1'), budget: k.budget().id, purpose: 'Delivery for the suspension test', requiredBy: day(10), lines: `ingredient:${ing.id}; 3000; 0.02` }), 'indent').indent;
must2(await api(eo7, '/v1/procurement/indents/decide', { indent: ind.id, decision: 'approve', reason: 'Needed (synthetic)' }), 'approve indent');
const q = must2(await api(sh, '/v1/procurement/quotes', { requestKey: KEY('c2'), indent: ind.id, vendor: vendor.id, quoteRef: 'Q-J14-' + n, validUntil: day(20), rates: '1=0.02', conflict: 'none' }), 'quote').quote;
const o = must2(await api(sh, '/v1/procurement/orders', { requestKey: KEY('c3'), indent: ind.id, source: 'quotes', quote: q.id }), 'order').order;
must2(await api(eo7, '/v1/procurement/orders/decide', { order: o.id, decision: 'approve', reason: 'Approved (synthetic)' }), 'approve order');
const order = (await get(sh, '/v1/procurement')).j.orders.find(x => x.id === o.id);
const grn = await api(c7, '/v1/stores/receipts', { request: order.lines[0].requestId, requestKey: KEY('c4'), supplier: vendor.name, supplierRef: 'DC-J14-' + n, supplierLot: 'RC-J14-' + n, receivedQty: 3000, acceptedQty: 3000, rejectedQty: 0, expiresOn: day(100) });
check('C1 the storekeeper records the delivery of 3,000 g; it waits for a second person\'s count', grn.status === 201 && grn.j.receipt?.verification?.status === 'pending', JSON.stringify(grn).slice(0, 300));
const rid = grn.j.receipt?.id;
r = await api(eo7, '/v1/staff/suspend', { account: 'syn-iso-cash7', reason: 'Under review while a delivery is open (synthetic)', confirm: EOPW });
check('C2 the Executive Officer suspends the storekeeper\'s account', r.status === 200, JSON.stringify(r).slice(0, 250));
const after = await get(c7, '/v1/stores');
check('C3 the suspended storekeeper\'s open session no longer works', after.status === 401 || after.status === 403, JSON.stringify(after).slice(0, 150));
const c7b = await mk(); const si = await signIn(c7b, ...P.c7); await wait(1500);
check('C4 and they cannot sign in again', !/\/temple/.test(c7b.url()) || !si.camera, c7b.url());
r = await api(c7, '/v1/stores/receipts/verify', { receipt: rid, counted: 3000, reason: 'Counting while suspended' });
check('C5 a suspended person cannot count the delivery in', r.status >= 400, JSON.stringify(r).slice(0, 200));
r = await api(sh, '/v1/stores/receipts/verify', { receipt: rid, counted: 3000, reason: 'Counted against the delivery note, seals intact (synthetic)' });
check('C6 the second person counts it in and the batch becomes available once', r.status === 200, JSON.stringify(r).slice(0, 250));
const ledg = (await get(eo7, '/v1/stores')).j; const lots = ledg.recon.filter(x => x.lot.supplierLot === 'RC-J14-' + n);
check('C7 exactly one batch of 3,000 g exists for the delivery and its books balance', lots.length === 1 && lots[0].lot.onHand === 3000 && lots[0].ok !== false, JSON.stringify(lots.map(x => [x.lot.onHand, x.ok])));
r = await api(eo7, '/v1/staff/reinstate', { account: 'syn-iso-cash7', reason: 'Review finished, no fault found (synthetic)', confirm: EOPW });
check('C8 the Executive Officer reinstates the storekeeper', r.status === 200, JSON.stringify(r).slice(0, 200));
c7 = (await login('c7')).p; await at(c7, 'Iso Seven');
r = await api(c7, '/v1/stores/receipts/verify', { receipt: rid, counted: 3000, reason: 'Counting again' });
check('C9 the reinstated storekeeper can work again, and counting the same delivery twice is refused', r.status === 409 || r.status === 403, JSON.stringify(r).slice(0, 200));
const again = (await get(eo7, '/v1/stores')).j.recon.filter(x => x.lot.supplierLot === 'RC-J14-' + n);
check('C10 no second batch appeared', again.length === 1 && again[0].lot.onHand === 3000, JSON.stringify(again.map(x => x.lot.onHand)));
await client.close(); await finish(b, 'journey14');
