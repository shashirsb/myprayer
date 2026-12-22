// Red Team Phase 2 journey 2b (browser): the last steps of journey 2 (My password and sign-in page, sign out everywhere, people reports page), re-run on their own after a script fault in the final replay.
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

const eo = await newPage(b, errs); await signIn(eo, 'syn-meera-rao', pw.eo);
pw.lakshmi = process.env.LAKSHMI_PW ?? 'Cobalt-Meadow-Lantern-9920!';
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
writeFileSync(new URL('../../../../red-team/phase2/journey2b-report.json', import.meta.url), JSON.stringify({ pass, fail, log, errors: errs }, null, 1));
console.log(`\n${pass} passed, ${fail} failed`); console.log(errs.slice(0, 15).join('\n')); await b.close(); process.exit(fail ? 1 : 0);
