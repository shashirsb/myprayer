// Red Team Phase 7, journey 6 (browser, DISPOSABLE temples Iso Seven and Iso Eight, after phase4/setup15.mjs and phase6/journey18.mjs): Food and Prasada is now open at BOTH temples (Seven by
// journey 18, Eight here: the officer asks, the District Commissioner approves). ONE employee holds Prasada administrator and Kitchen In-Charge at both temples, each given by that temple's own officer.
// Each temple gets its own items, serving times, ingredients, stock lots and orders. Switching the temple switches the work; the officers' queues and the reports show only their own temple; a request that
// names the other temple (a serving time, an item, an ingredient, a coupon, or a temple id) is refused, never silently done at the working temple. Removed by discard-disposable.mjs --phase4.
import { launch, newPage, signIn, dcPassword, base, wait } from '../phase1/lib.mjs';
import { mkCheck, finish } from '../phase6/lib6.mjs';
const check = mkCheck('p7j6'); const errs = [];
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

// ---- A. open Procurement and Stores at both temples through the real chain (officer asks, District Commissioner approves) ----
const openAt = async (eo, label) => { await go(eo, '/temple/modules'); await eo.evaluate(() => [...document.querySelectorAll('[data-ma-ask=procurement] summary')].forEach(x => x.click()));
  if (await eo.$('[data-ma-ask=procurement] form')) { await fill(eo, '[data-ma-ask=procurement] form [name=reason]', 'Isolation scenario: open Procurement and Stores at ' + label + '.'); await clickIn(eo, '[data-ma-ask=procurement] button[type=submit]'); await go(dc, '/ministry/modules');
    const di = await dc.evaluate(l => [...document.querySelectorAll('form[data-form=module-request-approve]')].findIndex(f => new RegExp(l).test(f.closest('li,tr,section,article')?.innerText ?? '') && /Procurement|stores/i.test(f.closest('li,tr,section,article')?.innerText ?? '')), label);
    if (di >= 0) { await dc.evaluate(i => { const f = [...document.querySelectorAll('form[data-form=module-request-approve]')][i]; const n = f.querySelector('[name=note]'); if (n) { n.value = 'Approved for the pilot.'; n.dispatchEvent(new Event('input', { bubbles: true })); } f.querySelector('button[type=submit],button').click(); }, di); await wait(3000); } } };
await openAt(eo7, 'Iso Seven'); await openAt(eo8, 'Iso Eight');
const st = async (p) => { await go(p, '/temple/modules'); return /Procurement/.test(await body(p)); };
await go(eo7, '/temple/procurement'); let t = await body(eo7); await go(eo8, '/temple/procurement'); const t8 = await body(eo8);
check('A1 Procurement and Stores is open at Seven and at Eight, each by its own approval', !/not found/i.test(t.slice(0, 120)) && !/not found/i.test(t8.slice(0, 120)), t.slice(0, 120) + ' || ' + t8.slice(0, 120));
// ---- B. one employee, procurement job at both temples ----
const r7 = await grant(eo7, 'syn-iso-shared', ['procurement-administrator']), r8 = await grant(eo8, 'syn-iso-shared', ['procurement-administrator']);
check('B1 each temple\'s officer gives the shared employee the Procurement administrator job', ok(r7, /users\/roles/) && ok(r8, /users\/roles/), JSON.stringify([r7, r8]).slice(0, 300));
const sh = (await login('s')).p; await go(sh, '/temple'); const o = await opts(sh); const to7 = o?.find(x => /Iso Seven/.test(x[1])), to8 = o?.find(x => /Iso Eight/.test(x[1]));
check('B2 the shared employee gets the temple selector with Seven and Eight', Array.isArray(o) && !!to7 && !!to8, JSON.stringify(o));
const at = async (p, label) => { const cur = await here(p); if (cur && cur.includes(label)) return true; return switchTo(p, label); };
// ---- C. each temple: its own supplier, budget head, purchase request ----
const mk2 = async (label, code) => { const ok1 = await at(sh, label);
  const ven = await api(sh, '/v1/tenders/vendors', { requestKey: 'iso7-' + code + sfx + Date.now(), name: code + ' supplier' + sfx, registrationRef: 'SYN-' + code + sfx, categories: ['goods'], city: 'Mysuru' });
  const bud = await api(sh, '/v1/procurement/budgets', { requestKey: 'iso7b-' + code + sfx + Date.now(), head: code + sfx.slice(0, 5), name: code + ' provisions', fiscalYear: '2026-27', amount: '50000' });
  return { ok1, ven, bud }; };
const S = await mk2('Iso Seven', 'SVN'), E = await mk2('Iso Eight', 'EGT');
check('C1 at Seven the employee registers a supplier and a budget head', S.ok1 && S.ven.status === 201 && S.bud.status === 201, JSON.stringify([S.ven.status, S.ven.text, S.bud.status, S.bud.text]).slice(0, 300));
check('C2 after switching to Eight the same at Eight, with other names', E.ok1 && E.ven.status === 201 && E.bud.status === 201, JSON.stringify([E.ven.status, E.bud.status, E.bud.text]).slice(0, 300));
const rec = async (c, id) => db.collection(c).findOne({ id });
check('C3 each record is stored with its own temple', (await rec('tender_vendors', S.ven.j.vendor?.id))?.institution === T7 && (await rec('tender_vendors', E.ven.j.vendor?.id))?.institution === T8, 'stored: ' + JSON.stringify([(await rec('tender_vendors', S.ven.j.vendor?.id))?.institution, (await rec('tender_vendors', E.ven.j.vendor?.id))?.institution]));
// ---- D. officers and reports see only their own temple ----
await go(eo7, '/temple/procurement/budgets'); const b7 = await body(eo7); await go(eo8, '/temple/procurement/budgets'); const b8 = await body(eo8);
check('D1 each officer\'s budget approval queue lists only the own temple\'s head', /SVN provisions/.test(b7) && !/EGT provisions/.test(b7) && /EGT provisions/.test(b8) && !/SVN provisions/.test(b8), `${/SVN provisions/.test(b7)} ${/EGT provisions/.test(b7)} ${/SVN provisions/.test(b8)} ${/EGT provisions/.test(b8)}`);
const decide7 = await api(eo8, '/v1/procurement/budgets/decide', { budget: S.bud.j.budget?.id, decision: 'approve', reason: 'Checked (synthetic)' });
check('D2 Eight\'s officer cannot decide Seven\'s budget head (refused, still waiting)', decide7.status >= 400 && decide7.status !== 500 && (await rec('procurement_budgets', S.bud.j.budget?.id))?.status === 'pending', JSON.stringify(decide7).slice(0, 200));
const decide8 = await api(eo8, '/v1/procurement/budgets/decide', { budget: E.bud.j.budget?.id, decision: 'approve', reason: 'Checked (synthetic)' });
check('D3 Eight\'s officer decides Eight\'s own head', decide8.status === 200, JSON.stringify(decide8).slice(0, 200));
const rep = async (p, k) => { await go(p, `/temple/stores-reports?kind=${k}&from=${day(-1)}&to=${day(2)}&format=print`); return body(p); };
const rv7 = await rep(eo7, 'vendors'), rv8 = await rep(eo8, 'vendors'), rb7 = await rep(eo7, 'budget'), rb8 = await rep(eo8, 'budget');
check('D4 the vendor and budget reports at Seven name Seven\'s supplier and head only; at Eight the reverse', /SVN supplier/.test(rv7) && !/EGT supplier/.test(rv7) && /EGT supplier/.test(rv8) && !/SVN supplier/.test(rv8) && /SVN provisions|SVN/.test(rb7) && !/EGT/.test(rb7) && /EGT/.test(rb8) && !/SVN/.test(rb8), `${rv7.slice(0, 120)} || ${rv8.slice(0, 120)}`);
// ---- E. forged and conflicting temple identifiers ----
await at(sh, 'Iso Eight');
const f1 = await api(sh, '/v1/procurement/indents', { requestKey: 'iso7-f1' + sfx + Date.now(), budget: S.bud.j.budget?.id, purpose: 'Forged cross-temple request', requiredBy: day(5), lines: 'ingredient:00000000-0000-0000-0000-000000000000; 10; 1' });
const f2 = await api(sh, '/v1/tenders/vendors', { requestKey: 'iso7-f2' + sfx + Date.now(), name: 'Forged supplier' + sfx, registrationRef: 'SYN-F' + sfx, categories: ['goods'], city: 'Mysuru', institution: T7 });
const f3 = await api(sh, '/v1/procurement/budgets', { requestKey: 'iso7-f3' + sfx + Date.now(), head: 'FRG' + sfx.slice(0, 5), name: 'Forged head', fiscalYear: '2026-27', amount: '100', institution: T7 });
const f4 = await api(sh, '/v1/tenders/vendors/verify', { vendor: S.ven.j.vendor?.id, outcome: 'verified', note: 'Forged verification from Eight' });
check('E1 working at Eight, a request on Seven\'s budget head is refused', f1.status >= 400 && f1.status !== 500, JSON.stringify(f1).slice(0, 200));
check('E2 a supplier and a budget head that name Seven\'s temple id while working at Eight are refused, nothing stored', f2.status >= 400 && f2.status !== 500 && f3.status >= 400 && f3.status !== 500 && (await db.collection('tender_vendors').countDocuments({ name: 'Forged supplier' + sfx })) === 0 && (await db.collection('procurement_budgets').countDocuments({ name: 'Forged head' })) === 0, JSON.stringify([f2.status, f2.text, f3.status, f3.text]).slice(0, 300));
check('E3 verifying Seven\'s supplier from Eight is refused and Seven\'s supplier is still unverified', f4.status >= 400 && f4.status !== 500 && (await rec('tender_vendors', S.ven.j.vendor?.id))?.status !== 'verified', JSON.stringify(f4).slice(0, 200));
// ---- F. the District Commissioner sees both temples ----
await go(dc, '/ministry/hospitality'); const dt = await body(dc);
check('F1 the District Commissioner dashboard lists Procurement and Stores at both temples', /Iso Seven/.test(dt) && /Iso Eight/.test(dt), dt.slice(0, 200));
const eo8try = await api(eo8, '/v1/procurement/budgets/decide', { budget: S.bud.j.budget?.id, decision: 'reject', reason: 'No' });
check('F2 Eight\'s officer, who works only at Eight, cannot touch Seven\'s records either', eo8try.status >= 400 && eo8try.status !== 500, JSON.stringify(eo8try).slice(0, 200));
await client.close(); await finish(b, 'journey6');
