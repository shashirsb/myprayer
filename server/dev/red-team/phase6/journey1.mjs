// Red Team Phase 6, journey 1 (browser only): Food and prasada activation (Administrator -> EO -> DC), then the two new golden employees: Kitchen In-Charge and Distribution Worker,
// added by the EO through Users & Roles, photographed, first sign-in with a forced password change. Needs the golden stack replayed through Phase 5 journey 1.
import { launch, as, text, wait, base, shot as shot0, fill, logins, people6, mkCheck, go, watch, results, errs, finish, newPage, signIn } from './lib6.mjs';
const check = mkCheck('j1'); const shot = (p, n) => shot0(p, 'j1-' + n);
const posts = [];
const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs), lakshmi = await as(b, 'lakshmi', errs);
for (const p of [eo, dc, arjun, lakshmi]) watch(p, posts);
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2500); return posts.slice(); };
const fillAll = (p, sel, v) => p.$$eval(sel + ' textarea', (els, v) => els.forEach(e => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }), v);
let r;
if (!process.env.RESUME) {
await go(eo, '/temple/modules'); await shot(eo, 'A0-eo-modules');
check('A1 before any grant the page says nobody holds Prasada administrator and gives the next step', /Nobody holds Prasada administrator/.test(await text(eo)), (await text(eo)).slice(0, 300));
await go(eo, '/temple/users/' + logins.arjun);
await eo.$eval('input[name="roles[]"][value="prasada-administrator"]', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
r = await click(eo, 'form[data-form=user-roles] button[type=submit]');
check('A2 EO gives Arjun the Prasada administrator job through Users & Roles', r.some(x => x.status < 300 && /users\/roles/.test(x.url)), JSON.stringify(r)); await shot(eo, 'A1-role-granted');
await go(lakshmi, '/temple/modules');
check('A3 a worker (Lakshmi) is not offered "Ask to open" for Food and prasada', !(await lakshmi.$('[data-ma-ask=prasada]')));
await go(arjun, '/temple/modules');
check('A4 Arjun is offered "Ask to open" for Food and prasada', !!(await arjun.$('[data-ma-ask=prasada]')), 'not offered; new seat reaches a person only at next sign-in');
await arjun.evaluate(() => document.querySelector('[data-ma-ask=prasada] summary')?.click()); await shot(arjun, 'A2-admin-asks');
r = await click(arjun, '[data-ma-ask=prasada] button[type=submit]'); check('A5 Prasada administrator asks to open Food and prasada (goes to the EO)', r.some(x => x.status < 300 && /modules\/requests/.test(x.url)), JSON.stringify(r));
await go(eo, '/temple/modules'); await shot(eo, 'A3-eo-waiting');
r = await click(eo, 'form[data-form=module-request-eo-approve] button[type=submit]'); check('A6 EO approves and sends to the DC', r.some(x => x.status < 300 && /requests\/eo/.test(x.url)), JSON.stringify(r));
await go(dc, '/ministry/modules'); const dt = await text(dc); await shot(dc, 'A4-dc-decision');
check('A7 DC sees who asked (Arjun Hegde) and the EO approval (Meera Rao) for Food and prasada', /Food and prasada/.test(dt) && /Arjun Hegde/.test(dt) && /Meera Rao/.test(dt), dt.slice(0, 300));
r = await click(dc, 'form[data-form=module-request-approve] button[type=submit]'); check('A8 DC approves; Food and prasada opens', r.some(x => x.status < 300 && /requests\/handle/.test(x.url)), JSON.stringify(r));
await go(eo, '/temple/modules'); await shot(eo, 'A5-eo-modules-open');
check('A9 EO modules page shows Food and prasada open', /Food and prasada[\s\S]{0,200}Open/.test(await text(eo)));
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
for (const [k, pp] of Object.entries(people6)) {
  await go(eo, '/temple/users/new'); await eo.type('input[name=name]', pp.name); await eo.type('input[name=mobile]', pp.mobile); await fill(eo, 'input[name=login]', pp.login); await eo.type('input[name=password]', pp.temp);
  for (const role of pp.roles) await eo.$eval(`input[name="roles[]"][value="${role}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
  posts.length = 0; await shot(eo, 'B-' + k + '-form'); await eo.click('form[data-form=user-add] button[type=submit]'); await wait(2800);
  check(`B1 EO adds ${pp.name} (${pp.roles[0]})`, posts.some(x => x.status < 300 && /staff\/accounts|users/.test(x.url)) || /syn-/.test(await text(eo)), JSON.stringify(posts));
  const href = await photo(eo, pp.name, pp.login); check(`B2 EO adds ${pp.name}'s photo`, !!href);
  await changePassword(pp.login, pp.temp, pp.pass);
}
const kiran = await as(b, 'kiran', errs), devaraj = await as(b, 'devaraj', errs);
await go(kiran, '/temple'); await shot(kiran, 'B-kiran-home'); const kl = await kiran.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href') + ' | ' + a.innerText.trim().slice(0, 40)));
check('B3 the Kitchen In-Charge signs in and is offered kitchen and prasada work', kl.some(l => /kitchen|prasada/i.test(l)), kl.slice(0, 30).join('; '));
await go(devaraj, '/temple'); await shot(devaraj, 'B-devaraj-home'); const dl = await devaraj.evaluate(() => [...document.querySelectorAll('a[href]')].map(a => a.getAttribute('href') + ' | ' + a.innerText.trim().slice(0, 40)));
check('B4 the Distribution Worker signs in and is offered meal serving only', dl.some(l => /prasada|meal|serve/i.test(l)) && !dl.some(l => /kitchen\/compliance|users/i.test(l)), dl.slice(0, 30).join('; '));
await go(devaraj, '/temple/users'); check('B5 the Distribution Worker cannot open Users & Roles', !/Add a person/.test(await text(devaraj)));
await go(lakshmi, '/temple'); check('B6 the cashier desk does not show kitchen tools she was not given', !/Kitchen compliance|Count meals/i.test(await text(lakshmi)));
await finish(b, 'journey1');
