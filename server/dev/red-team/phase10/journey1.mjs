// Red Team Phase 10, journey 1 (browser, golden temple): the golden temple grows by three people. The EO adds the Sanitation Supervisor and two Cleaning Attendants through Users & Roles (photographed, forced
// password change at first sign-in); the Supervisor (Sanitation administrator) asks to open Cleanliness and sanitation (Administrator -> EO -> DC); the roles are checked: an attendant has no Users & Roles,
// no inspection, no shift planning and no devotee reports. Needs the golden replayed through Phase 8 and the Phase 10 build running.
import { launch, as, text, wait, base, shot as shot0, fill, logins, people10, mkCheck, go, watch, results, errs, finish10, newPage, signIn, must, api } from './lib10.mjs';
const check = mkCheck('p10j1'); const shot = (p, n) => shot0(p, 'p10j1-' + n);
const posts = []; const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs);
for (const p of [eo, dc]) watch(p, posts);
const click = async (p, sel) => { posts.length = 0; await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await wait(2500); return posts.slice(); };
const photo = async (page, name, login) => {
  await go(page, '/temple/users');
  const href = await page.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/new/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, name);
  if (!href) return false; await go(page, href); if (await page.$('[data-has-photo]')) return href;
  const jpg = `/tmp/face-${login}.jpg`; const sp = await b.newPage(); await sp.setViewport({ width: 480, height: 480 });
  await sp.setContent(`<body style="margin:0;background:#e8c9a0"><div style="width:480px;height:480px;position:relative"><div style="position:absolute;left:140px;top:90px;width:200px;height:260px;border-radius:50%;background:#${(Math.abs([...login].reduce((a, c) => a * 31 + c.charCodeAt(0), 7)) % 0xffffff).toString(16).padStart(6, '0')}"></div></div></body>`);
  await sp.screenshot({ path: jpg, type: 'jpeg', quality: 90 }); await sp.close();
  const input = await page.$('[data-staff-photo] input[type=file]'); await input.uploadFile(jpg); await wait(900); await page.click('[data-photo-save]'); await wait(2500); return href; };
const changePassword = async (login, temp, next) => { const q = await newPage(b, []); await signIn(q, login, temp); await wait(1200); const i = await q.$$('input[type=password]'); await i[0].type(temp); await i[1].type(next); if (i[2]) await i[2].type(next);
  await q.click('button[type=submit]'); await wait(2500); await q.close(); };
const existing = await (async () => { await go(eo, '/temple/users'); return await text(eo); })();
for (const [k, pp] of Object.entries(people10)) {
  if (existing.includes(pp.name)) { check(`B0 ${pp.name} is already on the people list (a rerun on a golden that has them)`, true); continue; }
  await go(eo, '/temple/users/new'); await eo.type('input[name=name]', pp.name); await eo.type('input[name=mobile]', pp.mobile); await fill(eo, 'input[name=login]', pp.login); await eo.type('input[name=password]', pp.temp);
  const found = [];
  for (const role of pp.roles) { const ok = await eo.$eval(`input[name="roles[]"][value="${role}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); return true; }).catch(() => false); found.push(ok); }
  check(`A0 Users & Roles offers ${pp.roles[0]} as its own role`, found.every(Boolean), JSON.stringify(found));
  posts.length = 0; await shot(eo, 'B-' + k + '-form'); await eo.click('form[data-form=user-add] button[type=submit]'); await wait(2800);
  check(`B1 EO adds ${pp.name} (${pp.roles[0]})`, posts.some(x => x.status < 300 && /staff\/accounts|users/.test(x.url)) || /syn-/.test(await text(eo)), JSON.stringify(posts));
  const href = await photo(eo, pp.name, pp.login); check(`B2 EO adds ${pp.name}'s photo`, !!href);
  await changePassword(pp.login, pp.temp, pp.pass);
}
// A golden that already has the Supervisor without the administrator role: the EO adds it on the person's page (Users & Roles).
{ await go(eo, '/temple/users'); const href = await eo.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/new/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, people10.supervisor.name);
  if (href) { await go(eo, href); const has = await eo.$eval('input[name="roles[]"][value="sanitation-administrator"]', e => e.checked).catch(() => null);
    if (has === false) { await eo.$eval('input[name="roles[]"][value="sanitation-administrator"]', e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); }); posts.length = 0; await eo.click('form[data-form=user-roles] button[type=submit]'); await wait(2800); check('B6 the EO gives the Supervisor the Sanitation administrator role on the person page', posts.some(x => x.status < 300 && /users\/roles/.test(x.url)), JSON.stringify(posts)); } } }
const sup = await as(b, 'supervisor', errs), att = await as(b, 'attendant', errs); watch(sup, posts);
await go(eo, '/temple/users'); const ut = await text(eo); await shot(eo, 'B-eo-people');
check('B3 the people page lists the three new employees', ['Rangaswamy Naik', 'Savitha Poojary', 'Manjula Devi'].every(n => ut.includes(n)), ut.slice(0, 300));
await go(att, '/temple'); await shot(att, 'B-attendant-home');
check('B4 the Cleaning Attendant signs in and is offered cleaning work, not Users & Roles', /clean/i.test(await text(att)) && !/Add a person/.test(await text(att)));
await go(att, '/temple/users'); check('B5 the Cleaning Attendant cannot open Users & Roles', !/Add a person/.test(await text(att)));
// ---- Cleanliness and sanitation activation (skipped when it is already open) ----
await go(sup, '/temple/modules');
const ask = await sup.$('[data-ma-ask=sanitation]');
if (ask) {
  await sup.evaluate(() => document.querySelector('[data-ma-ask=sanitation] summary')?.click()); await shot(sup, 'C1-supervisor-asks');
  let r = await click(sup, '[data-ma-ask=sanitation] button[type=submit]'); check('C1 the Sanitation Supervisor (Sanitation administrator) asks to open Cleanliness and sanitation (goes to the EO)', r.some(x => x.status < 300 && /modules\/requests/.test(x.url)), JSON.stringify(r));
  await go(eo, '/temple/modules'); r = await click(eo, 'form[data-form=module-request-eo-approve] button[type=submit]'); check('C2 EO approves and sends to the DC', r.some(x => x.status < 300 && /requests\/eo/.test(x.url)), JSON.stringify(r));
  await go(dc, '/ministry/modules'); const dt = await text(dc); await shot(dc, 'C3-dc-decision');
  check('C3 the DC sees who asked (Rangaswamy Naik) and the EO approval', /Rangaswamy Naik/.test(dt) && /Meera Rao/.test(dt), dt.slice(0, 300));
  r = await click(dc, 'form[data-form=module-request-approve] button[type=submit]'); check('C4 DC approves; Cleanliness and sanitation opens', r.some(x => x.status < 300 && /requests\/handle/.test(x.url)), JSON.stringify(r));
} else check('C1 Cleanliness and sanitation is already open at the golden temple (no request needed)', true);
await go(sup, '/temple/sanitation'); await shot(sup, 'C5-supervisor-board');
const st = await text(sup);
check('C5 the Supervisor opens the cleaning board and sees the new pages', /Registers/.test(st) && /Shifts/.test(st) && /Cleaning materials/.test(st), st.slice(0, 300));
await go(att, '/temple/sanitation'); const at = await text(att);
check('C6 the Attendant sees their own work and no inspection or planning controls', !/Schedule rounds/.test(at) && !/Cleanliness reports/.test(at), at.slice(0, 300));
for (const [path, why] of [['/temple/sanitation/reports', 'devotee reports'], ['/temple/sanitation/shifts', 'planning']]) { await go(att, path); const t = await text(att); check(`C7 the Attendant has no ${why} controls (${path})`, !/Plan the shift|data-public-reports/.test(t) && !/Reference.*Received/.test(t), t.slice(0, 200)); }
await finish10(b, 'journey1');
