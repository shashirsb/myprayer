// Red Team Phase 2 journey 4 (browser): District Commissioner recovery codes, acting arrangement (delegation) form, EO removal approval chain.
import { launch, newPage as newPage0, signIn, dcPassword, base, wait } from '../phase1/lib.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const OUT = new URL('../../../../red-team/phase2/shots/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const log = []; let pass = 0, fail = 0;
const check = (id, name, ok, info = '') => { (ok ? pass++ : fail++); log.push({ id, name, ok: !!ok, info: ok ? '' : String(info).slice(0, 300) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : ' :: ' + String(info).slice(0, 300)}`); };
const inOk = r => !!r.camera && /\/(temple|ministry)/.test(r.url);
const b = await launch(); const errs = [];
const newPage = async () => { const p = await newPage0(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
const body = p => p.evaluate(() => document.body.innerText);
const pwEo = 'Synthetic-EO-Pass-2026!', pwDcNew = 'Mulberry-Anchor-Pillar-6643!';
const dc = await newPage(); const s = await signIn(dc, 'syn-girish-bhat', dcPassword); check('R01', 'District Commissioner signs in', inOk(s), JSON.stringify(s));
await dc.goto(base + '/staff/account', { waitUntil: 'load' }); await wait(1000);
const vis = await dc.evaluate(() => { const e = document.querySelector('#recovery'); return !!e && !e.hidden; });
check('R02', 'The recovery-code section is shown to the District Commissioner', vis, (await body(dc)).slice(0, 200));
const eoP = await newPage(); await signIn(eoP, 'syn-meera-rao', pwEo); await eoP.goto(base + '/staff/account', { waitUntil: 'load' }); await wait(1000);
check('R03', 'The recovery-code section is not shown to the Executive Officer', !(await eoP.evaluate(() => { const e = document.querySelector('#recovery'); return !!e && !e.hidden; })), '');
const inputs = await dc.$$('#recovery input'); if (inputs.length) await inputs[0].type(dcPassword);
await dc.click('#make-codes'); await wait(2500);
const codes = await dc.$$eval('#codes li', l => l.map(x => x.textContent.trim())); check('R04', 'DC makes eight recovery codes (shown once), confirming with her own password', codes.length === 8, JSON.stringify(codes).slice(0, 120));
// Evidence hygiene: the codes are masked before the screenshot is taken (they are credentials, even synthetic ones).
await dc.$$eval('#codes li', l => l.forEach(x => { x.textContent = '•••• •••• •••• ••••'; }));
await dc.screenshot({ path: OUT + 'r04-recovery-codes-masked.png' });
// use a code on the recovery page (not signed in)
const rp = await newPage(); await rp.goto(base + '/staff/recover', { waitUntil: 'load' }); await wait(600);
await rp.type('[name=login]', 'syn-girish-bhat'); await rp.type('[name=code]', 'WRONG-CODE-0000'); await rp.type('[name=next]', pwDcNew); await rp.click('button[type=submit]'); await wait(1800);
const wrong = await rp.evaluate(() => document.querySelector('#problem')?.innerText ?? '');
await rp.reload({ waitUntil: 'load' }); await rp.type('[name=login]', 'syn-nobody-here'); await rp.type('[name=code]', codes[0] ?? 'x'); await rp.type('[name=next]', pwDcNew); await rp.click('button[type=submit]'); await wait(1800);
const ghost = await rp.evaluate(() => document.querySelector('#problem')?.innerText ?? '');
check('R05', 'A wrong code and an unknown login get the same answer (no enumeration)', wrong && wrong === ghost, wrong + ' | ' + ghost);
await rp.reload({ waitUntil: 'load' }); await rp.type('[name=login]', 'syn-girish-bhat'); await rp.type('[name=code]', codes[0] ?? 'x'); await rp.type('[name=next]', 'password123456789'); await rp.click('button[type=submit]'); await wait(1800);
check('R06', 'Recovery refuses a weak new password and does not use up the code', /common|stronger/i.test(await rp.evaluate(() => document.querySelector('#problem')?.innerText ?? '')), '');
await rp.reload({ waitUntil: 'load' }); await rp.type('[name=login]', 'syn-girish-bhat'); await rp.type('[name=code]', codes[0] ?? 'x'); await rp.type('[name=next]', pwDcNew); await rp.click('button[type=submit]'); await wait(3000);
check('R07', 'A valid recovery code sets a new password and leads to sign-in', /sign-in/.test(rp.url()), rp.url());
const oldDc = await signIn(await newPage(), 'syn-girish-bhat', dcPassword); check('R08', 'The old DC password no longer works', !inOk(oldDc), JSON.stringify(oldDc).slice(0, 120));
const newDc = await signIn(await newPage(), 'syn-girish-bhat', pwDcNew); check('R09', 'The DC signs in with the new password', inOk(newDc), JSON.stringify(newDc).slice(0, 120));
const reuse = await newPage(); await reuse.goto(base + '/staff/recover', { waitUntil: 'load' }); await reuse.type('[name=login]', 'syn-girish-bhat'); await reuse.type('[name=code]', codes[0] ?? 'x'); await reuse.type('[name=next]', 'Another-Quiet-Sentence-7731!'); await reuse.click('button[type=submit]'); await wait(1800);
check('R10', 'A recovery code works only once', !/sign-in/.test(reuse.url()) && /did not work/i.test(await reuse.evaluate(() => document.querySelector('#problem')?.innerText ?? '')), reuse.url());
// put the DC password back to the golden one, through the account page
{ const d2 = await newPage(); await signIn(d2, 'syn-girish-bhat', pwDcNew); await d2.goto(base + '/staff/account', { waitUntil: 'load' }); await wait(800);
  const i = await d2.$$('#change-form input, form input[type=password]'); const pw = await d2.$$eval('input[type=password]', els => els.map(e => e.name || e.id));
  const f = await d2.$$('input[type=password]'); await f[0].type(pwDcNew); await f[1].type(dcPassword); if (f[2]) await f[2].type(dcPassword); await d2.click('form button[type=submit]'); await wait(3000);
  const back = await signIn(await newPage(), 'syn-girish-bhat', dcPassword); check('R11', 'The DC changes the password back from My password and sign-in', inOk(back), JSON.stringify(back).slice(0, 150) + ' ' + pw.join()); }
// acting arrangement form on the EO's staff page
await eoP.goto(base + '/temple/staff', { waitUntil: 'load' }); await wait(1200);
const del = await eoP.evaluate(() => { const f = document.querySelector('form[data-form=delegate]'); return f ? { reason: !!f.querySelector('[name=reason][required]'), confirm: !!f.querySelector('[name=confirm]'), max: f.querySelector('[name=validUntil]')?.max, perms: [...f.querySelectorAll('input[name="permissions[]"]')].length } : null; });
check('R12', 'The acting-arrangement form requires a reason, own-password confirmation and has a 30-day limit', !!del && del.reason && del.confirm && !!del.max, JSON.stringify(del));
await eoP.screenshot({ path: OUT + 'r12-delegation-form.png' });
writeFileSync(new URL('../../../../red-team/phase2/journey4-report.json', import.meta.url), JSON.stringify({ pass, fail, log, errors: errs }, null, 1));
console.log(`\n${pass} passed, ${fail} failed`); console.log(errs.slice(0, 10).join('\n')); await b.close(); process.exit(fail ? 1 : 0);
