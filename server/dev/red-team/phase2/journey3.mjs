// Red Team Phase 2 journey 3 (browser): idle expiry and the two-minute warning. Needs the stack started with MYPRAYER_IDLE_SECONDS=75.
import { launch, newPage, signIn, base, wait } from '../phase1/lib.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
const OUT = new URL('../../../../red-team/phase2/shots/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const log = []; let pass = 0, fail = 0;
const check = (id, name, ok, info = '') => { (ok ? pass++ : fail++); log.push({ id, name, ok: !!ok, info: ok ? '' : String(info).slice(0, 300) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : ' :: ' + String(info).slice(0, 300)}`); };
const b = await launch(); const errs = [];
const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {}));
const r = await signIn(p, 'syn-meera-rao', 'Synthetic-EO-Pass-2026!'); check('T01', 'EO signs in', /\/temple/.test(r.url), r.url);
const t0 = await p.evaluate(() => fetch('/v1/session/timing').then(x => x.json())); check('T02', 'Session timing reports idle and absolute limits', t0.idleSeconds === 75 || /idle/i.test(JSON.stringify(t0)), JSON.stringify(t0));
await wait(5000); await p.screenshot({ path: OUT + 't02-warning.png' });
const shown = await p.evaluate(() => { const b = document.querySelector('#session-warning'); return !!b && !b.hidden; });
check('T03', 'Warning with "Stay signed in" appears when the session is within two minutes of ending', shown, 'no banner');
await p.click('#session-stay').catch(() => {}); await wait(1500);
await wait(60000);                                               // 60 s after the click: still inside the 75 s idle window? the click restarted it, so yes
await p.goto(base + '/temple', { waitUntil: 'load' }); await wait(800);
check('T04', 'Pressing "Stay signed in" kept the session alive', /\/temple/.test(p.url()) && !/sign-in/.test(p.url()), p.url());
await wait(85000);                                               // idle longer than 75 s without touching anything (polling does not count)
await p.goto(base + '/temple', { waitUntil: 'load' }); await wait(1200);
check('T05', 'After 75 idle seconds the session has ended and the person is sent to sign in', /sign-in/.test(p.url()) || /signed out/i.test(await p.evaluate(() => document.body.innerText)), p.url());
await p.screenshot({ path: OUT + 't05-idle-expired.png' });
writeFileSync(new URL('../../../../red-team/phase2/journey3-report.json', import.meta.url), JSON.stringify({ pass, fail, log }, null, 1));
console.log(`\n${pass} passed, ${fail} failed`); await b.close(); process.exit(fail ? 1 : 0);
