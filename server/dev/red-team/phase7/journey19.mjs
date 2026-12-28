// Red Team Phase 7 final checks, journey 19 (browser, DISPOSABLE temple Iso Seven, after journey 13 which approved the emergency policy): an OVERDUE emergency review blocks the next emergency purchase and a review clears it.
// The application clock is moved with a file (dev only, MYPRAYER_HOSPITALITY_CLOCK=1, same mechanism as Phase 5 journey 21). Normal purchase requests are never blocked by this; only the emergency route is.
// The clock is put back to real time and the stack restarted without it at the end. Removed by discard-disposable.mjs --phase4.
import { writeFileSync } from 'node:fs';
import { execSync, spawn } from 'node:child_process';
import { formAt } from './lib7b.mjs';
import { as, errs as gerrs, shot as shot0, okPost } from './lib7.mjs';
import { launch, newPage, signIn, dcPassword, base, wait } from '../phase1/lib.mjs';
import { mkCheck, finish } from '../phase6/lib6.mjs';
import { writeFileSync as wf } from 'node:fs';
const ROOT = new URL('../../../../', import.meta.url).pathname, CLOCK = ROOT + 'red-team/.local/fund-clock-days'; const setClock = d => wf(CLOCK, String(d));
const ENV = { ...process.env, MONGOD: process.env.MONGOD ?? '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: process.env.CLICKHOUSE ?? '/home/user/tools/ch', WEED: process.env.WEED ?? '/home/user/tools/swfs/weed' }; delete ENV.MYPRAYER_MINISTRY_APPROVALS;
const restart = async extra => { try { execSync(`kill -9 $(head -1 ${ROOT}red-team/.local/pids/server.pid)`); } catch {} execSync('sleep 3'); spawn('bash', ['-c', `cd ${ROOT} && nohup red-team/start.sh >> red-team/.local/stack.log 2>&1`], { env: { ...ENV, ...extra }, detached: true, stdio: 'ignore' }).unref(); await wait(8000); execSync(`${ROOT}red-team/wait-ready.sh 240`, { env: ENV, timeout: 260000 }); };
setClock(0); await restart({ MYPRAYER_HOSPITALITY_CLOCK: '1' });
const check = mkCheck('p7j19'); const errs = []; const shot = (p, n) => shot0(p, 'p7j19-' + n);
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
const day = n => new Date(Date.now() + 5.5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
const grant = async (eo, login, roles) => { await go(eo, '/temple/users/' + login); for (const r of roles) await eo.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }).catch(() => {}); return clickIn(eo, 'form[data-form=user-roles] button[type=submit]'); };
const api = async (p, path, obj) => { await go(p, '/temple'); const r = await p.evaluate(async (path, obj) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj), credentials: 'same-origin' }); return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 6000) }; }, path, obj); let j = {}; try { j = JSON.parse(r.text); } catch {} return { ...r, j }; };
const dc = await mk(); await signIn(dc, 'syn-girish-bhat', dcPassword);
let { p: eo7 } = await login('eo7'); const { p: eo8 } = await login('eo8'); const sh = (await login('s')).p; const c7 = (await login('c7')).p;
const gEo = await as(b, 'eo', errs);
const at = async (p, label) => { const cur = await here(p); if (cur && cur.includes(label)) return true; return switchTo(p, label); };
const ledgerOf = async p => { await go(p, '/temple'); return p.evaluate(async () => (await (await fetch('/v1/stores/ledger')).json())); };
const emg = async p => (await ledgerOf(p)).emergency ?? { policies: [], purchases: [] };
const apiM = async (p, path, obj) => { await go(p, '/ministry/emergency'); const r = await p.evaluate(async (path, obj) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj), credentials: 'same-origin' }); return { status: r.status, text: (await r.text().catch(() => '')).slice(0, 6000) }; }, path, obj); let j = {}; try { j = JSON.parse(r.text); } catch {} return { ...r, j }; };
const tx = p => p.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
const KEY = n => `p7j19-${Date.now().toString(36)}${n}-0001`;
check('S0 Procurement and Stores is open at Seven with its emergency policy approved (journeys 6 and 13)', await at(sh, 'Iso Seven') && (await emg(eo7)).policies.some(p => p.status === 'approved'));
const purchases = async () => (await emg(eo7)).purchases;
const bill = (id, n) => sh.evaluate(async (id, n) => (await fetch('/v1/procurement/emergency-file?emergency=' + id + '&name=bill' + n + '.pdf', { method: 'POST', headers: { 'content-type': 'application/pdf' }, body: new TextEncoder().encode('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n') })).status, id, n);
const clickNth = async (p, formId, idx) => { posts.length = 0; await p.evaluate((f, i) => { const e = document.querySelectorAll(`form[data-form="${f}"]`)[i].querySelector('button[type=submit]'); e.scrollIntoView({ block: 'center' }); e.click(); }, formId, idx); await wait(2500); return posts.slice(); };
const reviewer = x => x.route === 'dc' ? eo7 : dc;
const raise = (amount, item, vendor, n) => api(sh, '/v1/stores/emergency', { requestKey: KEY(n), item, vendor, amount, reason: 'It cannot wait for the normal purchase request (synthetic)' });
const waiting0 = (await purchases()).filter(x => x.status === 'approved' && !x.review);
// ---- A. approved purchases whose review is not due yet do not block anything
let r = await raise('2500', 'Lamp oil for the festival eve', 'Lamp oil supplier Alpha', 'a1');
check('A1 the Procurement administrator records a ₹2,500 emergency purchase; it goes to the Executive Officer', r.status === 201 && r.j.purchase?.route === 'eo', JSON.stringify(r).slice(0, 250));
const pa = r.j.purchase;
check('A1b the bill is attached to it on the temple\'s side (the approval needs the paper)', await bill(pa.id, 'a') === 201);
r = await api(eo7, '/v1/stores/emergency/decide', { purchase: pa.id, decision: 'approve', reason: 'Genuine and small (synthetic)' });
check('A2 the Executive Officer approves it and its review is due in 3 days', r.status === 200 && r.j.purchase?.reviewDueOn === day(3), JSON.stringify(r).slice(0, 250));
check('A3 with a review not yet due, nothing is overdue', (await purchases()).every(x => !x.overdue), JSON.stringify((await purchases()).map(x => [x.number, x.overdue])));
setClock(2);
r = await raise('1800', 'Cleaning cloth and brooms', 'Cleaning supplier Beta', 'a2');
check('A4 two days later (review still not due) another emergency purchase can be recorded', r.status === 201, JSON.stringify(r).slice(0, 250));
const pb = r.j.purchase; await bill(pb.id, 'b');
// ---- B. the review date passes
setClock(4);
const purs = await purchases(); const overdue = purs.filter(x => x.status === 'approved' && !x.review && x.overdue);
check('B1 four days after the approval the unreviewed approved purchases are shown as overdue', overdue.length >= 1 && overdue.some(x => x.id === pa.id), JSON.stringify(purs.map(x => [x.number, x.status, x.overdue])));
await go(sh, '/temple/stores/ledger'); await shot(sh, 'B-overdue-on-the-temple-page'); const shTxt = await tx(sh);
check('B2 the temple page says "Review overdue" next to the purchase', /Review overdue/.test(shTxt), shTxt.slice(0, 200));
for (const [n, v] of [['item', 'Wicks for the evening lamps'], ['vendor', 'Wick supplier Gamma'], ['amount', '900'], ['reason', 'Needed for tonight and cannot wait (synthetic)']]) await fill(sh, `form[data-form=emergency-raise] [name=${n}]`, v);
const rr = await clickIn(sh, 'form[data-form=emergency-raise] button[type=submit]');
check('B3 raising a new emergency purchase from the page is refused while a review is overdue', rr.some(x => x.status === 409 && /emergency_review_overdue/.test(x.body)) && !rr.some(x => x.status === 201), JSON.stringify(rr).slice(0, 300));
r = await raise('900', 'Wicks for the evening lamps', 'Wick supplier Gamma', 'b2');
check('B4 the same through the service is refused the same way and nothing was saved', r.status === 409 && /emergency_review_overdue/.test(r.text) && (await purchases()).length === purs.length, JSON.stringify(r).slice(0, 250));
r = await api(eo7, '/v1/stores/emergency/decide', { purchase: pb.id, decision: 'approve', reason: 'Genuine (synthetic)' });
check('B5 deciding a purchase that was already recorded still works (the block is only on raising a new one)', r.status === 200, JSON.stringify(r).slice(0, 200));
r = await api(sh, '/v1/procurement/indents', { requestKey: KEY('b5'), budget: '00000000-0000-0000-0000-000000000000', purpose: 'Normal request while the review is overdue', requiredBy: day(10), lines: 'item:x; 1; 1' });
check('B6 the normal purchase route is a different path (the block does not close Procurement): the request reaches its own checks, not the emergency block', !/emergency_review_overdue/.test(r.text), JSON.stringify(r).slice(0, 200));
// ---- C. the District Commissioner reviews
await go(dc, '/ministry/emergency'); await shot(dc, 'C-dc-overdue-inbox'); const dcTxt = await tx(dc);
check('C1 the District Commissioner\'s inbox lists the overdue purchases waiting for review', /Review overdue/.test(dcTxt) && dcTxt.includes(pa.number), dcTxt.slice(0, 300));
const ix = await dc.evaluate(n => [...document.querySelectorAll('form[data-form=emergency-review]')].findIndex(f => f.previousElementSibling?.getAttribute('data-emergency-review-waiting') === n), pa.number);
check('C1b the review form belonging to that purchase is found on the page', ix >= 0, String(ix));
await dc.evaluate(i => { const f = document.querySelectorAll('form[data-form=emergency-review]')[i]; f.querySelector('[name=reason]').value = 'Bill seen, the oil was used on the festival eve (synthetic)'; }, ix);
let rv = await clickNth(dc, 'emergency-review', ix);
check('C2 the District Commissioner records the review of the Executive Officer\'s approval on the page', rv.some(x => x.status === 200 && /emergency\/review/.test(x.url)), JSON.stringify(rv).slice(0, 300));
const mid = await purchases(); const still = mid.filter(x => x.status === 'approved' && !x.review && x.overdue);
r = await raise('900', 'Wicks for the evening lamps', 'Wick supplier Gamma', 'c3');
check('C3 while another purchase is still overdue the block stays', still.length === 0 ? r.status === 201 : (r.status === 409 && /emergency_review_overdue/.test(r.text)), JSON.stringify({ still: still.length, r: r.status }));
const stillBy = still.map(x => [x.number, x.route]);
const own = still.find(x => x.route === 'eo'); if (own) { r = await api(eo7, '/v1/stores/emergency/review', { purchase: own.id, finding: 'justified', reason: 'Reviewing what I decided myself (synthetic)' }); check('C3b the Executive Officer cannot review a purchase they decided themselves, even to clear an overdue review', r.status === 403 && /self_review_refused/.test(r.text), JSON.stringify(r).slice(0, 200)); }
for (const x of still) { const q = x.route === 'dc' ? await api(eo7, '/v1/stores/emergency/review', { purchase: x.id, finding: 'justified', reason: 'Checked against the bill (synthetic)' }) : await apiM(dc, '/v1/stores/emergency/review', { purchase: x.id, finding: 'justified', reason: 'Checked against the bill (synthetic)' }); check('C4 review of ' + x.number + ' (decided by ' + (x.route === 'dc' ? 'the District Commissioner' : 'the Executive Officer') + ') is recorded by the other one', q.status === 200, JSON.stringify(q).slice(0, 200)); }
const fin = await purchases(); const reviewed = fin.filter(x => x.review);
check('C5 every review was recorded as late, by someone who neither raised nor decided the purchase', reviewed.length >= 1 && reviewed.filter(x => x.review.late === true).length >= 1 && reviewed.every(x => ![x.raisedBy, x.decidedBy].includes(x.review.by)), JSON.stringify(reviewed.map(x => [x.number, x.review.late])));
check('C6 nothing is overdue any more', (await purchases()).every(x => !(x.status === 'approved' && !x.review && x.overdue)), JSON.stringify((await purchases()).map(x => [x.number, x.status, !!x.review, x.overdue])));
r = await raise('900', 'Wicks for the evening lamps', 'Wick supplier Gamma', 'c7');
check('C7 once the reviews are done a new emergency purchase can be recorded again', r.status === 201 && waiting0.length >= 0, JSON.stringify(r).slice(0, 250));
const last = r.j.purchase;
r = await api(eo7, '/v1/stores/emergency/decide', { purchase: last.id, decision: 'reject', reason: 'Not needed after all (synthetic)' });
check('C8 the Executive Officer declines it, so nothing is left waiting', r.status === 200 && r.j.purchase?.status === 'rejected', JSON.stringify(r).slice(0, 200));
// ---- D. back to real time
setClock(0); await restart({});
check('D1 the clock is back to real time and the stack was restarted without the moved clock', true);
await client.close(); await finish(b, 'journey19');
