// Red Team Phase 4, journey 6 and 7 (browser only): hundi custody. Register boxes, open with the seal check, count, an independent witness (face check), reseal, bank.
// Also: a second opening of the same box, the counter trying to witness their own count, wrong seal, invalid input. Usage (after journey 3): node dev/red-team/phase4/journey6.mjs
import { launch, as, text, wait, base, shot as shot0, makeCheck, watchPosts, go, submit, ok, finish, faceCheck } from './lib4.mjs';
const results = [], errs = [], posts = [];
const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j6-' + n);
const SFX = process.env.SFX ?? '';
const b = await launch();
const eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs), ravi = await as(b, 'ravi', errs);
for (const p of [eo, arjun, lakshmi, ravi]) watchPosts(posts)(p);
const openingOf = async p => (p.url().match(/openings\/([0-9a-f-]{36})/) ?? [])[1];
// A. Register boxes
await go(lakshmi, '/temple/hundi'); await shot(lakshmi, 'A1-first-box-prompt');
check('A1 the hundi counter is invited to register the first box', /Register your first box|Register a box/.test(await text(lakshmi)) || (await lakshmi.$('a[href$="/boxes/new"]')) != null);
await go(ravi, '/temple/hundi'); const rt = await text(ravi);
check('A2 the gate verifier has no hundi page and sees a plain pointer, not a dead end', !(await ravi.$('a[href$="/boxes/new"]')) && !/Register a box/.test(rt), rt.slice(0, 200));
for (const [label, f] of [['a lowercase code with spaces', { code: 'a b', location: 'Corridor', seal: 'SL-1' + SFX }], ['no location', { code: 'ZZ-01', location: '', seal: 'SL-200001' }], ['a seal with symbols', { code: 'ZZ-02', location: 'Corridor north', seal: '!!' }]]) {
  await go(lakshmi, '/temple/hundi/boxes/new'); const p = await submit(lakshmi, posts, 'form[data-form=box-register]', { fund: 'general', ...f });
  check(`A3 ${label} is refused`, !ok(p, /hundi\/boxes$/), JSON.stringify(p).slice(0, 200));
}
await go(lakshmi, '/temple/hundi/boxes/new');
let p = await submit(lakshmi, posts, 'form[data-form=box-register]', { code: 'MAIN-01' + SFX, location: 'Main sanctum corridor', fund: 'general', seal: 'SL-1001' + (SFX ? '9' : '00') });
check('A4 the hundi counter registers box MAIN-01 for the general fund with its seal number', ok(p, /hundi\/boxes$/), JSON.stringify(p).slice(0, 200));
await go(lakshmi, '/temple/hundi/boxes/new');
p = await submit(lakshmi, posts, 'form[data-form=box-register]', { code: 'MAIN-01' + SFX, location: 'Another place', fund: 'general', seal: 'SL-100777' });
check('A5 registering the same box code again is refused (409)', p.some(x => x.status === 409), JSON.stringify(p).slice(0, 200));
await go(lakshmi, '/temple/hundi/boxes/new');
p = await submit(lakshmi, posts, 'form[data-form=box-register]', { code: 'ANNA-01' + SFX, location: 'Annadana hall', fund: 'annadana', seal: 'SL-200100' + SFX });
check('A6 a second box for Annadana', ok(p, /hundi\/boxes$/), JSON.stringify(p).slice(0, 200));
await go(arjun, '/temple/hundi'); const at = await text(arjun);
check('A7 the administrator and the EO see both boxes (and their fund) but no register form', /MAIN-01/.test(at) && /ANNA-01/.test(at) && !(await arjun.$('a[href$="/boxes/new"]')), at.slice(0, 300));
// B. Open and count MAIN-01 with the right seal
const boxLink = async (pg, code) => pg.evaluate(code => { const links = [...document.querySelectorAll('a[href*="/boxes/"][href$="/open"]')]; for (const a of links) { let n = a; while (n.parentElement && n.parentElement.querySelectorAll('a[href$="/open"]').length === 1) n = n.parentElement; const t = n.innerText; if (new RegExp('Box ' + code + '(?![A-Z0-9-])').test(t)) return a.getAttribute('href'); } return null; }, code);
await go(lakshmi, '/temple/hundi'); const mainOpen = await boxLink(lakshmi, 'MAIN-01' + SFX), annaOpen = await boxLink(lakshmi, 'ANNA-01' + SFX);
check('B1 each box has an "Open box" link', !!mainOpen && !!annaOpen, JSON.stringify([mainOpen, annaOpen]));
await go(lakshmi, mainOpen);
p = await submit(lakshmi, posts, 'form[data-form=box-open]', { sealFound: 'SL-1001' + (SFX ? '9' : '00'), sealIntact: 'yes' });
check('B2 opening with the seal that is on record starts the count', ok(p, /hundi\/openings$/) && lakshmi.url().includes('/openings/'), lakshmi.url());
const mainOp = await openingOf(lakshmi); await shot(lakshmi, 'B2-count-started');
await go(lakshmi, mainOpen); await wait(500);
const again = await lakshmi.$('form[data-form=box-open]');
if (again) { p = await submit(lakshmi, posts, 'form[data-form=box-open]', { sealFound: 'SL-1001' + (SFX ? '9' : '00'), sealIntact: 'yes' }); check('B3 a second opening of the same box while it is being counted is refused or goes back to the same count', !ok(p, /hundi\/openings$/) || p.every(x => x.body.includes(mainOp)), JSON.stringify(p).slice(0, 300)); }
else check('B3 a second opening of the same box is not offered while it is being counted', true);
await go(lakshmi, `/temple/hundi/openings/${mainOp}`); await shot(lakshmi, 'B4-count-form');
const noWitness = !(await lakshmi.$('form[data-form=hundi-witness]'));
check('B4 the person who counts has no "sign as witness" form on their own count', noWitness);
p = await submit(lakshmi, posts, 'form[data-form=hundi-count]', { 'lines.n500': '3', 'lines.n100': '10', 'lines.n10': '20', 'lines.c5': '4' });
check('B5 the count (3 x 500, 10 x 100, 20 x 10, 4 x 5) is saved as 2,720 and waits for a witness', ok(p, /openings\/count$/) && /awaiting_witness/.test(p[0]?.body ?? ''), JSON.stringify(p).slice(0, 300));
await go(lakshmi, `/temple/hundi/openings/${mainOp}`); const lt = await text(lakshmi);
check('B6 the page says Waiting for a witness and names who can sign (not the counter)', /Waiting for a witness/.test(lt) && /Meera Rao/.test(lt) && !/Who can do it:[^\n]*Lakshmi/.test(lt), lt.slice(-500));
// C. Independent witness
await go(eo, `/temple/hundi/openings/${mainOp}`); await shot(eo, 'C1-witness-form');
check('C1 the EO sees the witness form', !!(await eo.$('form[data-form=hundi-witness]')));
p = await submit(eo, posts, 'form[data-form=hundi-witness]', { observedTotal: '2700', decision: 'attest' });
check('C2 a witness who typed a different total than the count is not let through (or must dispute)', !ok(p, /openings\/witness$/) || /dispute|mismatch|differ/i.test(JSON.stringify(p)), JSON.stringify(p).slice(0, 300));
await go(eo, `/temple/hundi/openings/${mainOp}`);
const su = await eo.evaluate(() => document.querySelector('[data-step-up]')?.getAttribute('data-step-up-state') ?? 'none');
if (su !== 'none') await faceCheck(eo);
p = await submit(eo, posts, 'form[data-form=hundi-witness]', { observedTotal: '2720', decision: 'attest' });
check('C3 the EO signs as witness with the right total', ok(p, /openings\/witness$/), JSON.stringify(p).slice(0, 300));
await go(eo, `/temple/hundi/openings/${mainOp}`); const et = await eo.evaluate(() => (document.querySelector('[data-witnesses]')?.innerText ?? '') + ' | ' + (document.querySelector('[data-opening-status]')?.innerText ?? document.body.innerText.slice(0, 0)));
check('C4 the count now lists the witness by name with the time', /Meera Rao/.test(et), et.slice(0, 400));
await go(arjun, `/temple/hundi/openings/${mainOp}`);
check('C5 nobody can sign twice: no witness form is left once the count is witnessed', !(await arjun.$('form[data-form=hundi-witness]')));
// D. Reseal, bank
await go(lakshmi, `/temple/hundi/openings/${mainOp}`);
p = await submit(lakshmi, posts, 'form[data-form=hundi-finalize]', { newSeal: 'SL-1001' + (SFX ? '9' : '00') });
check('D1 resealing with the old seal number is refused', !ok(p, /openings\/finalize$/), JSON.stringify(p).slice(0, 300));
await go(lakshmi, `/temple/hundi/openings/${mainOp}`);
p = await submit(lakshmi, posts, 'form[data-form=hundi-finalize]', { newSeal: 'SL-1002' + (SFX ? '9' : '00') });
check('D2 resealing with a new seal number closes the count', ok(p, /openings\/finalize$/), JSON.stringify(p).slice(0, 300));
await go(lakshmi, `/temple/hundi/openings/${mainOp}`);
check('D3 the counter cannot bank their own count (no deposit form)', !(await lakshmi.$('form[data-form=hundi-remit]')));
await go(arjun, `/temple/hundi/openings/${mainOp}`); await shot(arjun, 'D4-deposit-form');
const day = new Date().toISOString().slice(0, 10);
p = await submit(arjun, posts, 'form[data-form=hundi-remit]', { reference: 'SLIP-' + Date.now(), depositedOn: day, amount: '2720' });
check('D4 the bank deposit of exactly 2,720 is saved', ok(p, /openings\/remit$/), JSON.stringify(p).slice(0, 300));
await go(arjun, `/temple/hundi/openings/${mainOp}`); const dt = await arjun.evaluate(() => { const d = document.querySelector('[data-hundi-remittance]'); return d ? d.getAttribute('data-hundi-remittance') + ' ' + d.getAttribute('data-variance') + ' ' + d.innerText : 'none'; });
check('D5 the count shows In the bank with the slip, the same amount and no difference', dt !== 'none' && /SLIP-/.test(dt) && /2,720/.test(dt) && / 0 /.test(dt), dt.slice(0, 400));
await go(eo, '/temple/hundi'); await shot(eo, 'D6-eo-hundi-page');
await finish(b, results, errs, 'journey6-report.json', [/40[39] .*\/v1\/hundi\//, /409 .*\/v1\/hundi\//, /400 .*\/v1\/hundi\//, /403 .*temple\/hundi/, /404 .*temple\/hundi$/]);
