// Red Team Phase 5, journey 10 (browser only): isolation between temples. Needs the Phase 4 disposable temples (dev/red-team/phase4/setup15.mjs) and journeys 1 to 8.
// The Iso Seven and Iso Eight officers try the golden temple's rooms, bookings, reports and governance; the golden staff try theirs; the public pages do not mix.
import { launch, as, text, wait, base, shot as shot0 } from './lib5.mjs';
import { newPage, signIn } from '../phase1/lib.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 400)); };
const shot = (p, n) => shot0(p, 'j10-' + n);
const b = await launch();
const eo7 = await newPage(b, errs); const s7 = await signIn(eo7, 'syn-iso-eo7', 'Quartz-Lantern-Harbor-9701a!');
const eo8 = await newPage(b, errs); const s8 = await signIn(eo8, 'syn-iso-eo8', 'Quartz-Lantern-Harbor-9702b!');
check('M1 both disposable officers sign in', !!s7.camera && !!s8.camera);
const gold = await as(b, 'eo', errs), lakshmi = await as(b, 'lakshmi', errs);
await lakshmi.goto(base + '/temple/accommodation', { waitUntil: 'load' }); await wait(900);
const hrefs = await lakshmi.evaluate(() => [...new Set([...document.querySelectorAll('a[href*="/accommodation/bookings/"]')].map(a => a.getAttribute('href')).filter(h => !/new/.test(h)))]);
const goldBooking = hrefs[0];
const get = (p, path) => p.evaluate(async path => { const r = await fetch(path); return { status: r.status, text: (await r.text()).slice(0, 4000) }; }, path);
for (const [who, p] of [['Iso Seven', eo7], ['Iso Eight', eo8]]) {
  await p.goto(base + '/temple', { waitUntil: 'load' }); await wait(800);
  const bk = await get(p, goldBooking); check(`M2 ${who}'s officer cannot open a booking of the golden temple by its address`, bk.status === 404 || !/Synthetic Guest|Stay details/.test(bk.text), bk.status + ' ' + bk.text.slice(0, 200));
  const rp = await get(p, '/temple/stay-reports?kind=register&format=csv'); check(`M3 ${who}'s register report holds no golden booking`, !/ACM-2026/.test(rp.text), rp.status + ' ' + rp.text.slice(0, 200));
  const gv = await get(p, '/temple/accommodation/governance'); check(`M4 ${who}'s officer sees no golden online tick, rules or waiting asks`, !/Saraswathy Guest House|Standard/.test(gv.text), gv.status + ' ' + gv.text.slice(0, 200));
  const post = await p.evaluate(async id => { const r = await fetch('/v1/accommodation/bookings/cancel', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ booking: id, reason: 'Trying another temple' }) }); return r.status; }, goldBooking.split('/').pop());
  check(`M5 ${who}'s officer cannot cancel a golden booking by sending its id`, post >= 400 && post !== 500, 'status ' + post);
}
const iso = await b.newPage(); await iso.goto(base + '/temples/TR-KARNATAKA-000001/stays', { waitUntil: 'load' }); await wait(800);
const regs = await iso.evaluate(async () => (await (await fetch('/v1/public/temples/TR-KARNATAKA-000001/stays')).json()).temple.registryCode);
check('M6 the public stays page of the golden temple names only the golden temple', regs === 'TR-KARNATAKA-000001' && !/Iso/.test(await text(iso)));
const isoPub = await get(iso, '/v1/public/temples/TR-KARNATAKA-999807/stays'); check('M7 a disposable temple that never opened Accommodation offers no rooms publicly', isoPub.status === 404 || !/Standard/.test(isoPub.text), isoPub.status + ' ' + isoPub.text.slice(0, 200));
const gbook = await gold.evaluate(async () => (await fetch('/temple/stay-reports?kind=register&format=csv')).text()); check('M8 the golden officer register holds no disposable-temple booking', !/999807|999808/.test(gbook));
check('M9 the golden officer cannot reach the disposable temples\' rooms pages', (await get(gold, '/temple/accommodation/governance?temple=kar-tm999807')).text.indexOf('Iso') < 0);
await shot(eo7, 'M1-iso7-home');
writeFileSync(new URL('../../../../red-team/phase5/journey10-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();
