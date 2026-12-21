// After stop.sh + start.sh: both people sign in again with their own passwords and see their own workspaces; the temple and EO are still there.
import { launch, newPage, signIn, dcPassword, base, wait, text, out } from './lib.mjs';
const b = await launch(); let ok = true; const say = (n, c, d = '') => { ok &&= c; console.log(c ? 'PASS' : 'FAIL', n, d); };
const dc = await newPage(b), eo = await newPage(b);
const r1 = await signIn(dc, 'syn-girish-bhat', dcPassword); say('RS1 DC signs in again after the restart', r1.camera && /\/ministry$/.test(r1.url), r1.url);
await dc.goto(base + '/ministry/registry', { waitUntil: 'load' }); await wait(800); say('RS2 DC still sees the temple in the registry', /Sri Vishnu Saraswathy Temple/.test(await text(dc)));
await dc.goto(base + '/ministry/registry/temples/kar-tm999001', { waitUntil: 'load' }); await wait(800); say('RS3 the temple page still shows the registry code and the first officer', /TR-KARNATAKA-000001/.test(await text(dc)) && /syn-meera-rao/.test(await text(dc)));
await dc.screenshot({ path: out + 'rs-dc-temple-after-restart.png' });
const r2 = await signIn(eo, 'syn-meera-rao', 'Synthetic-EO-Pass-2026!'); say('RS4 EO signs in again after the restart', r2.camera && /\/temple$/.test(r2.url), r2.url);
await wait(2500); const t = await text(eo); say('RS5 EO still sees the first-day panel with her order and the District Commissioner', /SYNTHETIC-GO-RT-001-2026/.test(t) && /Girish Bhat/.test(t) && !/Could not load/.test(t));
await eo.screenshot({ path: out + 'rs-eo-home-after-restart.png' });
await b.close(); process.exitCode = ok ? 0 : 1;
