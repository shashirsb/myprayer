import { launch, newPage, signIn, base, wait } from '../phase1/lib.mjs';
const b = await launch(); const errs = []; const p = await newPage(b, errs);
await signIn(p, 'syn-iso-eo8', 'Quartz-Lantern-Harbor-9702b!'); await wait(1500);
await p.goto(base + '/temple/hundi', { waitUntil: 'load' }); await wait(1000);
const t = await p.evaluate(() => document.querySelector('[data-hundi-schedule]')?.innerText ?? 'NO SECTION');
console.log(p.url(), t.slice(0, 2200));
await b.close();
