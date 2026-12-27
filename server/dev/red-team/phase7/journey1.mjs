// Red Team Phase 7, journey 1 (browser only): Procurement and Stores activation (Administrator -> EO -> DC), then the two new golden employees: Storekeeper and Procurement Officer,
// added by the EO through Users & Roles, photographed, first sign-in with a forced password change. Needs the golden stack replayed through Phase 6.
import { launch, as, text, wait, base, shot as shot0, fill, logins, people6, mkCheck, go, watch, results, errs, finish, newPage, signIn } from './lib7.mjs';
const check = mkCheck('p7j1'); const shot = (p, n) => shot0(p, 'p7j1-' + n);
const posts = [];
const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs);
for (const p of [eo, dc, arjun, lakshmi]) watch(p, posts);
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2500); return posts.slice(); };
const fillAll = (p, sel, v) => p.$$eval(sel + ' textarea', (els, v) => els.forEach(e => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }), v);
let r;
if (!process.env.RESUME) {
await go(eo, '/temple/modules'); await shot(eo, 'A0-eo-modules');
check('A1 before any grant the page says nobody holds Procurement administrator and gives the next step', /Nobody holds Procurement administrator/.test(await text(eo)), (await text(eo)).slice(0, 300));
await go(eo, '/temple/users/' + logins.arjun);
await eo.$eval('input[name="roles[]"][value="procurement-administrator"]', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
r = await click(eo, 'form[data-form=user-roles] button[type=submit]');
check('A2 EO gives Arjun the Procurement administrator job through Users & Roles', r.some(x => x.status < 300 && /users\/roles/.test(x.url)), JSON.stringify(r)); await shot(eo, 'A1-role-granted');
await go(lakshmi, '/temple/modules');
check('A3 a worker (Lakshmi) is not offered "Ask to open" for Procurement', !(await lakshmi.$('[data-ma-ask=procurement]')));
await go(arjun, '/temple/modules');
check('A4 Arjun is offered "Ask to open" for Procurement', !!(await arjun.$('[data-ma-ask=procurement]')), 'not offered; new seat reaches a person only at next sign-in');
await arjun.evaluate(() => document.querySelector('[data-ma-ask=procurement] summary')?.click()); await shot(arjun, 'A2-admin-asks');
r = await click(arjun, '[data-ma-ask=procurement] button[type=submit]'); check('A5 Procurement administrator asks to open Procurement (goes to the EO)', r.some(x => x.status < 300 && /modules\/requests/.test(x.url)), JSON.stringify(r));
await go(eo, '/temple/modules'); await shot(eo, 'A3-eo-waiting');
r = await click(eo, 'form[data-form=module-request-eo-approve] button[type=submit]'); check('A6 EO approves and sends to the DC', r.some(x => x.status < 300 && /requests\/eo/.test(x.url)), JSON.stringify(r));
await go(dc, '/ministry/modules'); const dt = await text(dc); await shot(dc, 'A4-dc-decision');
check('A7 DC sees who asked (Arjun Hegde) and the EO approval (Meera Rao) for Procurement', /Procurement/.test(dt) && /Arjun Hegde/.test(dt) && /Meera Rao/.test(dt), dt.slice(0, 300));
r = await click(dc, 'form[data-form=module-request-approve] button[type=submit]'); check('A8 DC approves; Procurement opens', r.some(x => x.status < 300 && /requests\/handle/.test(x.url)), JSON.stringify(r));
await go(eo, '/temple/modules'); await shot(eo, 'A5-eo-modules-open');
check('A9 EO modules page shows Procurement open', /Procurement[\s\S]{0,200}Open/.test(await text(eo)));
}
// ---- the two new employees ----
const photo = async (page, name, login) => {
  await go(page, '/temple/users');
  const href = await page.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, name);
  if (!href) return false; await go(page, href); if (await page.$('[data-has-photo]')) return href;
  const jpg = `/tmp/face-${login}.jpg`; const sp = await b.newPage(); await sp.setViewport({ width: 480, height: 480 });
  await sp.setContent(`<body style="margin:0;background:#e8c9a0"><div style="width:480px;height:480px;position:relative"><div style="position:absolute;left:140px;top:90px;width:200px;height:260px;border-radius:50%;background:#${Math.abs([...login].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)).toString(16).padStart(6, '0').slice(0, 6)}"></div></div></body>`);
  await sp.screenshot({ path: jpg, type: 'jpeg', quality: 90 }); await sp.close();
  const input = await page.$('[data-staff-photo] input[type=file]'); await input.uploadFile(jpg); await wait(900); await page.click('[data-photo-save]'); await wait(2500); return href; };
const changePassword = async (login, temp, next) => { const q = await newPage(b, []); await signIn(q, login, temp); await wait(1200); const i = await q.$$('input[type=password]'); await i[0].type(temp); await i[1].type(next); if (i[2]) await i[2].type(next);
  await q.click('button[type=submit]'); await wait(2500); await q.close(); };
for (const [k, pp] of Object.entries(people6)) { if (process.env.ONLY && k !== process.env.ONLY) continue;
  await go(eo, '/temple/users/new'); await eo.type('input[name=name]', pp.name); await eo.type('input[name=mobile]', pp.mobile); await fill(eo, 'input[name=login]', pp.login); await eo.type('input[name=password]', pp.temp);
  for (const role of pp.roles) await eo.$eval(`input[name="roles[]"][value="${role}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
  posts.length = 0; await shot(eo, 'B-' + k + '-form'); await eo.click('form[data-form=user-add] button[type=submit]'); await wait(2800);
  check(`B1 EO adds ${pp.name} (${pp.roles[0]})`, posts.some(x => x.status < 300 && /staff\/accounts|users/.test(x.url)) || /syn-/.test(await text(eo)), JSON.stringify(posts));
  const href = await photo(eo, pp.name, pp.login); check(`B2 EO adds ${pp.name}'s photo`, !!href);
  await changePassword(pp.login, pp.temp, pp.pass);
}
const sunita = await as(b, 'sunita', errs), prakash = await as(b, 'prakash', errs);
await go(sunita, '/temple'); await shot(sunita, 'B-sunita-home'); const sl = await sunita.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href') + ' | ' + a.innerText.trim().slice(0, 40)));
check('B3 the Storekeeper signs in and is offered stores work', sl.some(l => /stores/i.test(l)), sl.slice(0, 30).join('; '));
await go(prakash, '/temple'); await shot(prakash, 'B-prakash-home'); const pl = await prakash.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href') + ' | ' + a.innerText.trim().slice(0, 40)));
check('B4 the Procurement Officer signs in and is offered procurement work', pl.some(l => /stores|procure/i.test(l)), pl.slice(0, 30).join('; '));
await go(prakash, '/temple/users'); check('B5 the Procurement Officer (administrator seat) cannot open Users & Roles', !/Add a person/.test(await text(prakash)));
await go(sunita, '/temple/stores'); await shot(sunita, 'B-sunita-stores'); check('B6 the Storekeeper opens the stores page', /Procurement and stores|Stores/.test(await text(sunita)));
await finish(b, 'journey1');
