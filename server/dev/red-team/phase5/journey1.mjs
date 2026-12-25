// Red Team Phase 5, journey 1 (browser only): Accommodation activation Administrator -> EO -> DC, with a decline and a resubmission.
// Needs the golden stack with E-ticketing and Online Booking replayed. Writes red-team/phase5/shots/j1-*.png and journey1-report.json
import { launch, as, text, wait, base, shot as shot0, fill, logins } from './lib5.mjs';
import { writeFileSync } from 'node:fs';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 400) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 200)); };
const shot = (p, n) => shot0(p, 'j1-' + n);
const posts = []; const watch = p => p.on('response', async r => { if (r.request().method() === 'POST' && /\/v1\//.test(r.url())) posts.push({ status: r.status(), url: r.url().replace(base, ''), body: (await r.text().catch(() => '')).slice(0, 200) }); });
const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs);
for (const p of [eo, dc, arjun, lakshmi]) watch(p);
const go = async (p, path) => { await p.goto(path.startsWith('http') ? path : base + path, { waitUntil: 'load' }); await wait(900); };
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2500); return posts.slice(); };
const fillAll = (p, sel, v) => p.$$eval(sel + ' textarea', (els, v) => els.forEach(e => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }), v);

const RESUME = !!process.env.RESUME; let r; const arj = arjun;
if (!RESUME) {
await go(eo, '/temple/modules'); await shot(eo, 'A0-eo-modules');
check('A1 before any grant the page says nobody holds Accommodation administrator and gives the next step', /Nobody holds Accommodation administrator/.test(await text(eo)));
await go(eo, '/temple/users/' + logins.arjun);
await eo.$eval('input[name="roles[]"][value="accommodation-administrator"]', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
r = await click(eo, 'form[data-form=user-roles] button[type=submit]');
check('A2 EO gives Arjun the Accommodation administrator job through Users & Roles', r.some(x => x.status < 300 && /users\/roles/.test(x.url)), JSON.stringify(r)); await shot(eo, 'A1-role-granted');
await go(lakshmi, '/temple/modules');
check('A3 a worker (Lakshmi) is not offered "Ask to open" for Accommodation', !(await lakshmi.$('[data-ma-ask=accommodation]')));
await go(arjun, '/temple/modules');
check('A4 Arjun is now offered "Ask to open" for Accommodation (needs sign-in refresh if not)', !!(await arjun.$('[data-ma-ask=accommodation]')), 'not offered; new seat reaches a person only at next sign-in');

await go(arj, '/temple/modules'); await arj.evaluate(() => document.querySelector('[data-ma-ask=accommodation] summary').click()); await shot(arj, 'A2-admin-asks');
r = await click(arj, '[data-ma-ask=accommodation] button[type=submit]'); check('A5 Accommodation administrator asks to open Accommodation (goes to the EO)', r.some(x => x.status < 300 && /modules\/requests/.test(x.url)), JSON.stringify(r));
await go(arj, '/temple/modules'); const t1 = await text(arj);
check('A6 a second request while one is open is not offered', !(await arj.$('[data-ma-ask=accommodation] button[type=submit]')), t1.slice(0, 200));
await go(eo, '/temple/modules'); await shot(eo, 'A3-eo-waiting');
r = await click(eo, 'form[data-form=module-request-eo-approve] button[type=submit]'); check('A7 EO approves and sends to the DC', r.some(x => x.status < 300 && /requests\/eo/.test(x.url)), JSON.stringify(r));
}
await go(dc, '/ministry/modules'); const dt = await text(dc); await shot(dc, 'A4-dc-decision');
check('A8 DC sees who asked (Arjun Hegde) and the EO approval (Meera Rao)', /asks to open Accommodation/.test(dt) && /Arjun Hegde/.test(dt) && /Meera Rao/.test(dt));
await fillAll(dc, 'form[data-form=module-request-decline]', 'Pilot rehearsal: please add the intended guest houses and resubmit.');
r = await click(dc, 'form[data-form=module-request-decline] button[type=submit]'); check('A9 DC declines with a reason (rejection path)', r.some(x => x.status < 300 && /requests\/handle/.test(x.url)), JSON.stringify(r));
await go(arj, '/temple/modules'); const t2 = await text(arj); await shot(arj, 'A5-declined-visible');
check('A10 the administrator sees the decline and the reason, Accommodation is still not open', /rehearsal|resubmit/i.test(t2) && !(await arj.$('a[href="/temple/accommodation"]')), t2.slice(0, 300));
await arj.evaluate(() => document.querySelector('[data-ma-ask=accommodation] summary')?.click());
r = await click(arj, '[data-ma-ask=accommodation] button[type=submit]'); check('A11 administrator asks again (resubmission)', r.some(x => x.status < 300 && /modules\/requests/.test(x.url)), JSON.stringify(r));
await go(eo, '/temple/modules'); r = await click(eo, 'form[data-form=module-request-eo-approve] button[type=submit]'); check('A12 EO approves the resubmission', r.some(x => x.status < 300 && /requests\/eo/.test(x.url)), JSON.stringify(r));
await go(dc, '/ministry/modules'); r = await click(dc, 'form[data-form=module-request-approve] button[type=submit]'); check('A13 DC approves; Accommodation opens', r.some(x => x.status < 300 && /requests\/handle/.test(x.url)), JSON.stringify(r));
await go(arj, '/temple'); await shot(arj, 'A6-admin-home-open');
const links = await arj.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href') + ' | ' + a.innerText.trim().slice(0, 40)));
check('A14 Accommodation menu appears for the administrator', links.some(l => /accommodation|rooms|stay/i.test(l)), links.slice(0, 40).join('; '));
await go(eo, '/temple/modules'); await shot(eo, 'A7-eo-modules-open');
check('A15 EO modules page shows Accommodation open', /Accommodation[\s\S]{0,200}Open/.test(await text(eo)));
await go(lakshmi, '/temple'); await shot(lakshmi, 'A8-worker-home');
check('A16 the cashier desk does not show Accommodation tools she was not given', !/Front desk|Rooms and prices/i.test((await text(lakshmi)).replace(/Services not open yet[\s\S]*/, '')));
console.log('LINKS', links.join(' ; ').slice(0, 1500));
writeFileSync(new URL('../../../../red-team/phase5/journey1-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close();
