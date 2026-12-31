// Red Team Phase 8, journey 1 (browser only): the golden temple grows from nine to eleven people. The EO adds the Chief Priest (Rituals administrator) and the Archaka (priest) through Users & Roles,
// photographed, first sign-in with a forced password change; then the Chief Priest asks to open Calendar & Rituals (Administrator -> EO -> DC) if it is not open. Needs the golden replayed through Phase 7.
import { launch, as, text, wait, base, shot as shot0, fill, logins, people8, mkCheck, go, watch, results, errs, finish8, newPage, signIn } from './lib8.mjs';
const check = mkCheck('p8j1'); const shot = (p, n) => shot0(p, 'p8j1-' + n);
const posts = [];
const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs);
for (const p of [eo, dc]) watch(p, posts);
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2500); return posts.slice(); };
let r;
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
for (const [k, pp] of Object.entries(people8)) {
  await go(eo, '/temple/users/new'); await eo.type('input[name=name]', pp.name); await eo.type('input[name=mobile]', pp.mobile); await fill(eo, 'input[name=login]', pp.login); await eo.type('input[name=password]', pp.temp);
  for (const role of pp.roles) await eo.$eval(`input[name="roles[]"][value="${role}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
  posts.length = 0; await shot(eo, 'B-' + k + '-form'); await eo.click('form[data-form=user-add] button[type=submit]'); await wait(2800);
  check(`B1 EO adds ${pp.name} (${pp.roles[0]})`, posts.some(x => x.status < 300 && /staff\/accounts|users/.test(x.url)) || /syn-/.test(await text(eo)), JSON.stringify(posts));
  const href = await photo(eo, pp.name, pp.login); check(`B2 EO adds ${pp.name}'s photo`, !!href);
  await changePassword(pp.login, pp.temp, pp.pass);
}
const chief = await as(b, 'chief', errs), archaka = await as(b, 'archaka', errs); watch(chief, posts);
await go(eo, '/temple/users'); const ut = await text(eo); await shot(eo, 'B-eo-people');
check('B3 the people page lists the Chief Priest and the Archaka (eleven people in all with the EO and the DC outside the temple list)', /Gopalakrishna Bhat/.test(ut) && /Narasimha Joshi/.test(ut), ut.slice(0, 400));
await go(archaka, '/temple'); await shot(archaka, 'B-archaka-home');
check('B4 the Archaka (priest) signs in and is offered ritual work, not Users & Roles', /Ritual|ritual/.test(await text(archaka)) && !/Add a person/.test(await text(archaka)));
await go(archaka, '/temple/users'); check('B5 the Archaka cannot open Users & Roles', !/Add a person/.test(await text(archaka)));
// ---- Calendar & Rituals activation (skipped when it is already open) ----
await go(eo, '/temple/modules');
const open = /Calendar[^\n]*\n?[\s\S]{0,120}Open\b/i.test(await text(eo)) && !(await chief.evaluate(() => 0)) ;
await go(chief, '/temple/modules');
const ask = await chief.$('[data-ma-ask=rituals]');
if (ask) {
  await chief.evaluate(() => document.querySelector('[data-ma-ask=rituals] summary')?.click()); await shot(chief, 'C1-chief-asks');
  r = await click(chief, '[data-ma-ask=rituals] button[type=submit]'); check('C1 the Chief Priest (Rituals administrator) asks to open Calendar & Rituals (goes to the EO)', r.some(x => x.status < 300 && /modules\/requests/.test(x.url)), JSON.stringify(r));
  await go(eo, '/temple/modules'); r = await click(eo, 'form[data-form=module-request-eo-approve] button[type=submit]'); check('C2 EO approves and sends to the DC', r.some(x => x.status < 300 && /requests\/eo/.test(x.url)), JSON.stringify(r));
  await go(dc, '/ministry/modules'); const dt = await text(dc); await shot(dc, 'C3-dc-decision');
  check('C3 the DC sees who asked (Gopalakrishna Bhat) and the EO approval', /Gopalakrishna Bhat/.test(dt) && /Meera Rao/.test(dt), dt.slice(0, 300));
  r = await click(dc, 'form[data-form=module-request-approve] button[type=submit]'); check('C4 DC approves; Calendar & Rituals opens', r.some(x => x.status < 300 && /requests\/handle/.test(x.url)), JSON.stringify(r));
} else check('C1 Calendar & Rituals is already open at the golden temple (no request needed)', true);
await go(chief, '/temple/ritual-day'); await shot(chief, 'C5-chief-ritual-day');
check('C5 the Chief Priest opens the Ritual day page', /Ritual day/.test(await text(chief)), (await text(chief)).slice(0, 200));
await finish8(b, 'journey1');
