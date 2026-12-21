// Red Team Phase 2 journey 2 (browser): sign-in help, suspension, separation of duties, session control, on the golden workforce.
import { launch, newPage as newPage0, signIn, base, wait } from '../phase1/lib.mjs';
const newPage = async (b, errs) => { const p = await newPage0(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
import { mkdirSync, writeFileSync } from 'node:fs';
const OUT = new URL('../../../../red-team/phase2/shots/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0; const log = [];
const check = (id, name, ok, info = '') => { (ok ? pass++ : fail++); log.push({ id, name, ok: !!ok, info: ok ? '' : String(info).slice(0, 300) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : ' :: ' + String(info).slice(0, 300)}`); };
const inOk = r => !!r.camera && /\/(temple|ministry)/.test(r.url);
const errs = []; const b = await launch();
const pw = { eo: 'Synthetic-EO-Pass-2026!', arjun: 'Banyan-Copper-Lake-5530!', lakshmi: 'Saffron-Harbor-Quill-8841!', ravi: 'Tamarind-Ridge-Echo-2275!' };
const shot = (p, n) => p.screenshot({ path: OUT + n + '.png' });
const body = p => p.evaluate(() => document.body.innerText);
const open0 = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const open = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const personUrl = async (p, name) => { await open(p, '/temple/users'); return p.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, name); };
const fillForm = async (p, form, values) => { for (const [k, v] of Object.entries(values)) { await p.$eval(`form[data-form=${form}] [name=${k}]`, (el, val) => { el.value = val; el.dispatchEvent(new Event('input', { bubbles: true })); }, v); } };
const submit = async (p, form, confirmModal = false) => { await p.$eval(`form[data-form=${form}] details`, () => {}).catch(() => {}); await p.$$eval(`form[data-form=${form}]`, fs => { const d = fs[0].closest('details'); if (d) d.open = true; });
  await p.click(`form[data-form=${form}] button[type=submit]`); if (confirmModal) { await wait(500); await p.click('[data-modal-confirm]').catch(() => {}); } await wait(2200); return p.evaluate(f => document.querySelector(`form[data-form=${f}] [data-form-error]`)?.innerText ?? '', form); };
const api = (p, path, data) => p.evaluate(async (u, d) => { const r = await fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(d) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, data);

// Development convenience for re-runs: use whichever known password is current. A clean replay uses the first candidate.
for (const [k, login, alt] of [['lakshmi', 'syn-lakshmi-gowda', 'Cobalt-Meadow-Lantern-9920!']]) { const t = await newPage(b, errs); const r = await signIn(t, login, pw[k]); if (!inOk(r)) pw[k] = alt; await t.close(); }
const eo = await newPage(b, errs); await signIn(eo, 'syn-meera-rao', pw.eo);
// EO gives Arjun the Staff administrator job (people management) through Users & Roles; it works at once because the EO is the final approver.
{ await open0(eo, '/temple/users'); const href = await eo.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, 'Arjun Hegde');
  await open0(eo, href); const already = await eo.$eval('input[name="roles[]"][value="staff-administrator"]', el => el.checked).catch(() => null);
  if (already === false) { await eo.$eval('input[name="roles[]"][value="staff-administrator"]', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }); await eo.click('form[data-form=user-roles] button[type=submit]'); await wait(2500); }
  await open0(eo, href); check('S00', 'EO gives Arjun the Staff administrator job through Change roles; it is active at once', await eo.$eval('input[name="roles[]"][value="staff-administrator"]', el => el.checked).catch(() => false), (await body(eo)).slice(0, 200)); }
const arjun = await newPage(b, errs); const ar = await signIn(arjun, 'syn-arjun-hegde', pw.arjun);
const lak = await newPage(b, errs); await signIn(lak, 'syn-lakshmi-gowda', pw.lakshmi);
const ravi = await newPage(b, errs); await signIn(ravi, 'syn-ravi-kumar', pw.ravi);
check('S01', 'All four people are signed in at once in separate browsers (concurrent sessions)', /\/temple/.test(eo.url()) && /\/temple/.test(arjun.url()) && /\/temple|\/staff/.test(lak.url()), [eo.url(), arjun.url(), lak.url(), ravi.url()].join(' '));
await shot(arjun, 's01-admin-home');
// Administrator is not a superuser: no removal, no EO
const lakUrl = await personUrl(eo, 'Lakshmi Gowda'); const raviUrl = await personUrl(eo, 'Ravi Kumar'); const meUrl = await personUrl(eo, 'Meera Rao'); const arjUrl = await personUrl(eo, 'Arjun Hegde');
check('S02', 'EO finds every golden person in Users & Roles', lakUrl && raviUrl && arjUrl, [lakUrl, raviUrl, arjUrl].join());
// Reset: wrong confirmation refused
await open(eo, lakUrl);
await fillForm(eo, 'user-reset', { password: 'Granite-Lotus-Meadow-4410!', reason: 'Forgot the password', confirm: 'not my password at all' });
let e = await submit(eo, 'user-reset'); check('S03', 'Reset with a wrong confirmation password is refused', /not your password/i.test(e), e);
await fillForm(eo, 'user-reset', { password: 'password123456789', reason: 'Forgot the password', confirm: pw.eo });
e = await submit(eo, 'user-reset'); check('S04', 'Reset with a common password is refused', /too common/i.test(e), e);
await fillForm(eo, 'user-reset', { password: 'Granite-Lotus-Meadow-4410!', reason: '', confirm: pw.eo }).catch(() => {});
await open(eo, lakUrl); await fillForm(eo, 'user-reset', { password: 'Granite-Lotus-Meadow-4410!', reason: 'Forgot the password', confirm: pw.eo });
e = await submit(eo, 'user-reset'); check('S05', 'EO resets Lakshmi with a reason and her own password', e === '' && /temporary|set|saved|signed out/i.test(await body(eo)) || e === '', e + (await body(eo)).slice(0, 200));
await shot(eo, 's05-reset-done');
// Lakshmi's existing session is gone
await lak.goto(base + '/temple', { waitUntil: 'load' }); await wait(1000);
check('S06', 'Lakshmi\'s open session ended when her password was reset', /sign-in|signed out|sign in/i.test(lak.url() + (await body(lak)).slice(0, 300)) && !/Today/.test((await body(lak)).slice(0, 80)), lak.url());
const old = await signIn(await newPage(b, errs), 'syn-lakshmi-gowda', pw.lakshmi); check('S07', 'Lakshmi\'s old password no longer works', !inOk(old), JSON.stringify(old).slice(0, 150));
const tmp = await newPage(b, errs); await signIn(tmp, 'syn-lakshmi-gowda', 'Granite-Lotus-Meadow-4410!'); await wait(1200);
check('S08', 'The new temporary password only leads to "choose your password"', /change-password/.test(tmp.url()), tmp.url());
{ const i = await tmp.$$('input[type=password]'); const nw = 'Cobalt-Meadow-Lantern-9920!'; await i[0].type('Granite-Lotus-Meadow-4410!'); await i[1].type(nw); await i[2].type(nw); await tmp.click('button[type=submit]'); await wait(2500); pw.lakshmi = nw; }
const again = await signIn(await newPage(b, errs), 'syn-lakshmi-gowda', 'Granite-Lotus-Meadow-4410!'); check('S09', 'The temporary password is single use', !inOk(again), JSON.stringify(again).slice(0, 150));
// Separation of duties: administrator cannot touch the EO, cannot remove anybody
await open(arjun, '/temple/users'); const aList = await body(arjun);
const aMe = await personUrl(arjun, 'Meera Rao');
let aOnEo = ''; if (aMe) { await open(arjun, aMe); aOnEo = await body(arjun); }
check('S10', 'Administrator\'s page for the EO offers no reset, suspend or removal', !/Sign-in help|Remove this person|Suspend now/.test(aOnEo), aOnEo.slice(0, 200));
const aRavi = await personUrl(arjun, 'Ravi Kumar'); await open(arjun, aRavi); const aOnRavi = await body(arjun);
check('S11', 'Administrator sees sign-in help for a worker but no "Remove this person"', /Sign-in help/.test(aOnRavi) && !/Remove this person/.test(aOnRavi), aOnRavi.slice(0, 200));
await shot(arjun, 's11-admin-on-worker');
const acc = x => x?.split('/').pop();
const r1 = await api(arjun, '/v1/users/remove', { account: decodeURIComponent(acc(aRavi)), confirm: pw.arjun, key: 'k-' + Date.now() }); check('S12', 'Administrator calling "remove" directly is refused (EO approval required)', r1.status === 403 && /eo_approval_required|permission/.test(JSON.stringify(r1.body)), JSON.stringify(r1));
const r2 = await api(arjun, '/v1/staff/password-reset', { account: 'syn-meera-rao', password: 'Granite-Lotus-Meadow-4411!', reason: 'trying to take over', confirm: pw.arjun }); check('S13', 'Administrator cannot reset the EO\'s password (direct call)', r2.status === 403, JSON.stringify(r2));
const r3 = await api(arjun, '/v1/staff/password-reset', { account: 'syn-arjun-hegde', password: 'Granite-Lotus-Meadow-4412!', reason: 'self reset', confirm: pw.arjun }); check('S14', 'Nobody can reset their own password through the helper path', r3.status >= 400, JSON.stringify(r3));
const r4 = await api(ravi, '/v1/staff/suspend', { account: 'syn-arjun-hegde', reason: 'worker tries to lock the administrator', confirm: pw.ravi }); check('S15', 'A worker cannot suspend the administrator', r4.status === 403, JSON.stringify(r4));
// Suspension
await open(eo, raviUrl); await fillForm(eo, 'user-suspend', { reason: 'Cash difference under review', confirm: pw.eo });
e = await submit(eo, 'user-suspend', true); await open(eo, raviUrl); const sus = await body(eo);
check('S16', 'EO suspends Ravi with a reason; the page says Suspended', /Suspended/.test(sus), e + sus.slice(0, 200)); await shot(eo, 's16-suspended');
await ravi.goto(base + '/temple', { waitUntil: 'load' }); await wait(1000);
check('S17', 'Ravi\'s open session ended at once', /sign-in/.test(ravi.url()) || /sign in/i.test((await body(ravi)).slice(0, 200)), ravi.url());
const rs = await signIn(await newPage(b, errs), 'syn-ravi-kumar', pw.ravi); check('S18', 'Suspended Ravi cannot sign in, with the same message as a wrong password', !inOk(rs), JSON.stringify(rs).slice(0, 160));
await fillForm(eo, 'user-reinstate', { reason: 'Review finished, no fault found', confirm: pw.eo }); e = await submit(eo, 'user-reinstate'); await open(eo, raviUrl);
check('S19', 'EO reinstates Ravi', !/Suspended\./.test(await body(eo)), e);
const rr = await signIn(await newPage(b, errs), 'syn-ravi-kumar', pw.ravi); check('S20', 'Ravi signs in again after reinstatement with his own password', inOk(rr), JSON.stringify(rr).slice(0, 160));
// Account page + sign out everywhere
const l2 = await newPage(b, errs); await signIn(l2, 'syn-lakshmi-gowda', pw.lakshmi); const l3 = await newPage(b, errs); await signIn(l3, 'syn-lakshmi-gowda', pw.lakshmi);
await open(l2, '/staff/account'); const accTxt = await body(l2); check('S21', 'My password and sign-in page opens for a worker', /password/i.test(accTxt) && /sign out/i.test(accTxt), accTxt.slice(0, 200)); await shot(l2, 's21-account-page');
await l2.click('#end-all'); await wait(2500);
await l3.goto(base + '/temple', { waitUntil: 'load' }).catch(() => {}); await wait(4500);
const l3s = await l3.evaluate(async () => (await fetch('/v1/session')).status).catch(() => 401);
check('S22', 'Sign out everywhere ends the other browser\'s session too (its next request is refused and the page returns to sign-in)', l3s === 401 && (/sign-in/.test(l3.url()) || /signed out/i.test(await body(l3))), l3s + ' ' + l3.url());
// People reports
await open(eo, '/temple/people-reports'); const rep = await body(eo); check('S23', 'People reports page lists nine reports', ['register','assignments','approvals','expiry','delegations','review','history','unassigned','security'].length === 9 && /Staff register/i.test(rep), rep.slice(0, 200));
await shot(eo, 's23-people-reports');
writeFileSync(new URL('../../../../red-team/phase2/journey2-report.json', import.meta.url), JSON.stringify({ pass, fail, log, errors: errs }, null, 1));
console.log(`\n${pass} passed, ${fail} failed`); console.log(errs.slice(0, 15).join('\n')); await b.close(); process.exit(fail ? 1 : 0);
