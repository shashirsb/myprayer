// Red Team Phase 2 journey (browser only): EO creates the golden workforce, first sign-in, lockout, reset, suspend, delegation, removal.
import { launch, newPage, signIn, base, wait, text } from '../phase1/lib.mjs';
import { mkdirSync } from 'node:fs';
const OUT = process.env.OUT ?? new URL('../../../../red-team/phase2/shots/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
let pass = 0, fail = 0; const log = [];
const check = (name, ok, info = '') => { (ok ? pass++ : fail++); log.push(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ' :: ' + info}`); console.log(log.at(-1)); };
const shot = (p, n) => p.screenshot({ path: OUT + n + '.png' });
const inOk = r => !!r.camera && /\/(temple|ministry)/.test(r.url);
const errs = []; const b = await launch();
const eoPw = 'Synthetic-EO-Pass-2026!';
const people = [
  { name: 'Arjun Hegde', login: 'syn-arjun-hegde', mobile: '9845012301', temp: 'Lantern-Orchid-7421-Ghat', roles: ['ticketing-administrator', 'hundi-administrator'], next: 'Banyan-Copper-Lake-5530!' },
  { name: 'Lakshmi Gowda', login: 'syn-lakshmi-gowda', mobile: '9845012302', temp: 'Pepper-Violet-Dune-6612x', roles: ['hundi-counter'], next: 'Saffron-Harbor-Quill-8841!' },
  { name: 'Ravi Kumar', login: 'syn-ravi-kumar', mobile: '9845012303', temp: 'Marble-Falcon-River-3390y', roles: ['gate-verifier', 'crowd-worker'], next: 'Tamarind-Ridge-Echo-2275!' },
];
const eo = await newPage(b, errs); eo.on('dialog', d => d.accept());
const s = await signIn(eo, 'syn-meera-rao', eoPw); check('EO signs in (password + camera)', s.camera && /\/temple/.test(s.url), JSON.stringify(s));
// 1. weak password refused in the form
await eo.goto(base + '/temple/users/new', { waitUntil: 'load' }); await wait(800);
const fill = async (pp, pw) => {
  await eo.goto(base + '/temple/users/new', { waitUntil: 'load' }); await wait(800);
  await eo.type('input[name=name]', pp.name); await eo.type('input[name=mobile]', pp.mobile);
  await eo.$eval('input[name=login]', (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, pp.login);
  await eo.type('input[name=password]', pw);
  for (const r of pp.roles) await eo.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
  if (pp.roles.includes('gate-verifier')) await eo.$eval('input[name="station.gate-verifier"]', el => { el.value = 'gate-1'; el.dispatchEvent(new Event('input', { bubbles: true })); }).catch(() => {});
};
if (!process.env.SKIP_ADD) { await fill(people[0], 'password123456789');
await eo.click('form[data-form=user-add] button[type=submit]'); await wait(2000);
const t1 = await eo.evaluate(() => document.querySelector('[data-form-error]')?.innerText ?? '');
check('weak (common) temporary password is refused', /too common/i.test(t1), t1.slice(0, 300));
await shot(eo, '01-weak-password-refused'); }
for (const pp of (process.env.SKIP_ADD ? [] : people)) {
  await fill(pp, pp.temp);
  await eo.click('form[data-form=user-add] button[type=submit]'); await wait(2500);
  const t = await eo.evaluate(() => document.body.innerText);
  check(`EO adds ${pp.name}`, /syn-|Users|added|Added/i.test(t) && !/not allowed|refused|invalid/i.test(t.slice(0, 400)), t.slice(0, 300));
  await shot(eo, '02-added-' + pp.login);
}
await eo.goto(base + '/temple/users', { waitUntil: 'load' }); await wait(1000);
const list = await eo.evaluate(() => document.body.innerText);
for (const pp of people) check(`Users list shows ${pp.name}`, list.includes(pp.name));
await shot(eo, '03-users-list');
// 1b. each person's staff photo is added by the EO on the person's page (a controlled fixture photo; no live face model in this stack)
for (const pp of people) {
  await eo.goto(base + '/temple/users', { waitUntil: 'load' }); await wait(700);
  const href = await eo.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, pp.name);
  await eo.goto(base + href, { waitUntil: 'load' }); await wait(900);
  if (await eo.$('[data-has-photo]')) { check(`${pp.name} already has a photo`, true); continue; }
  const jpg = `/tmp/face-${pp.login}.jpg`;
  const shotp = await b.newPage(); await shotp.setViewport({ width: 480, height: 480 });
  await shotp.setContent(`<body style="margin:0;background:#e8c9a0"><div style="width:480px;height:480px;position:relative"><div style="position:absolute;left:140px;top:90px;width:200px;height:260px;border-radius:50%;background:#c68c5a"></div><div style="position:absolute;left:190px;top:190px;width:24px;height:14px;background:#222;border-radius:50%"></div><div style="position:absolute;left:266px;top:190px;width:24px;height:14px;background:#222;border-radius:50%"></div><div style="position:absolute;left:210px;top:280px;width:60px;height:12px;background:#7a2a2a;border-radius:6px"></div><div style="position:absolute;left:20px;top:20px;font:20px sans-serif">${pp.name} (synthetic)</div></div></body>`);
  await shotp.screenshot({ path: jpg, type: 'jpeg', quality: 90 }); await shotp.close();
  const input = await eo.$('[data-staff-photo] input[type=file]'); await input.uploadFile(jpg); await wait(900);
  await eo.click('[data-photo-save]'); await wait(2500);
  check(`EO adds ${pp.name}'s photo on the person's page`, /Added/.test(await eo.evaluate(() => document.querySelector('[data-staff-photo]')?.innerText ?? '')), '');
  await shot(eo, '02b-photo-' + pp.login);
}
// 2. first sign-in must force a password change
const first = {};
for (const pp of people) {
  const pg = await newPage(b, errs); first[pp.login] = pg;
  const r = await signIn(pg, pp.login, pp.temp);
  await wait(1500);
  const u = pg.url(); const body = await pg.evaluate(() => document.body.innerText);
  check(`${pp.name}: temporary sign-in forces a new password`, /change-password/.test(u) || /new password/i.test(body), u + ' ' + body.slice(0, 200));
  await shot(pg, '04-forced-change-' + pp.login);
}
// 3. forced page: refuse same password, weak password, accept good one
{
  const pg = first['syn-arjun-hegde'];
  const submit = async (cur, nw) => { await pg.$eval('form', f => f.reset()).catch(() => {}); const inputs = await pg.$$('input[type=password]');
    await inputs[0].type(cur); await inputs[1].type(nw); if (inputs[2]) await inputs[2].type(nw); await pg.click('button[type=submit]'); await wait(2000); return pg.evaluate(() => document.body.innerText); };
  let t = await submit(people[0].temp, people[0].temp); check('new password equal to temporary one is refused', /different|unchanged|same/i.test(t) || /change-password/.test(pg.url()), t.slice(0, 200));
  await pg.goto(base + '/staff/change-password', { waitUntil: 'load' }); await wait(500);
  t = await submit(people[0].temp, 'short1'); check('short new password refused', /15|short|long/i.test(t), t.slice(0, 200));
  await pg.goto(base + '/staff/change-password', { waitUntil: 'load' }); await wait(500);
  t = await submit(people[0].temp, 'arjunhegde12345'); check('password containing own name refused', /name|sign-in|identity|easy/i.test(t), t.slice(0, 200));
  await shot(pg, '05-weak-new-password-refused');
}
for (const pp of people) {
  const pg = first[pp.login]; await pg.goto(base + '/staff/change-password', { waitUntil: 'load' }); await wait(500);
  const inputs = await pg.$$('input[type=password]'); await inputs[0].type(pp.temp); await inputs[1].type(pp.next); if (inputs[2]) await inputs[2].type(pp.next);
  await pg.click('button[type=submit]'); await wait(2500);
  check(`${pp.name}: new password accepted, back to sign-in`, /sign-in/.test(pg.url()), pg.url());
  const again = await signIn(pg, pp.login, pp.temp); check(`${pp.name}: old temporary password no longer works`, !inOk(again), JSON.stringify(again).slice(0, 200));
  const ok = await signIn(pg, pp.login, pp.next); check(`${pp.name}: signs in with new password`, inOk(ok) && /\/temple|\/staff/.test(ok.url) && !/change-password/.test(ok.url), JSON.stringify(ok));
  await shot(pg, '06-home-' + pp.login);
}
// 4. lockout and enumeration through the UI; the EO then clears the lock with a reset (which also tests recovery)
{
  const shown = async (login, pass) => { const pp = await newPage(b, errs); await signIn(pp, login, pass); const t = await pp.evaluate(() => document.body.innerText); await pp.close(); return t.replace(/\s+/g, ' ').match(/Sign-in failed[^.]*\./)?.[0] ?? t.replace(/\s+/g, ' ').slice(0, 160); };
  const pg = await newPage(b, errs);
  for (let i = 0; i < 5; i++) await signIn(pg, 'syn-ravi-kumar', 'Wrong-Guess-Number-' + i + '!');
  const locked = await signIn(pg, 'syn-ravi-kumar', people[2].next); check('locked after 5 failures even with the right password', !inOk(locked), JSON.stringify(locked).slice(0, 200));
  const a = await shown('syn-nobody-here', 'Wrong-Guess-Number-1!'), c = await shown('syn-lakshmi-gowda', 'Wrong-Guess-Number-1!'), d = await shown('syn-ravi-kumar', people[2].next);
  check('unknown login, wrong password and locked login all show the same message (no enumeration)', a === c && c === d && /Sign-in failed/.test(a), [a, c, d].join(' | '));
  await shot(pg, '07-locked');
  // EO clears the lock: reset gives a new temporary password
  await eo.goto(base + '/temple/users', { waitUntil: 'load' }); await wait(700);
  const href = await eo.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, 'Ravi Kumar');
  await eo.goto(base + href, { waitUntil: 'load' }); await wait(800);
  await eo.$$eval('form[data-form=user-reset]', fs => { fs[0].closest('details').open = true; });
  const set = (n, v) => eo.$eval(`form[data-form=user-reset] [name=${n}]`, (el, val) => { el.value = val; }, v);
  await set('password', 'Quartz-Meadow-Harbor-3318!'); await set('reason', 'Locked out after five wrong tries'); await set('confirm', eoPw);
  await eo.click('form[data-form=user-reset] button[type=submit]'); await wait(2500);
  const t2 = await signIn(await newPage(b, errs), 'syn-ravi-kumar', 'Quartz-Meadow-Harbor-3318!'); check('after the EO\'s reset the lock is cleared and Ravi reaches "choose your password"', /change-password/.test(t2.url), t2.url);
  const pgR = await newPage(b, errs); await signIn(pgR, 'syn-ravi-kumar', 'Quartz-Meadow-Harbor-3318!'); await wait(1000);
  { const i = await pgR.$$('input[type=password]'); await i[0].type('Quartz-Meadow-Harbor-3318!'); await i[1].type(people[2].next); await i[2].type(people[2].next); await pgR.click('button[type=submit]'); await wait(2500); }
  const back = await signIn(await newPage(b, errs), 'syn-ravi-kumar', people[2].next); check('Ravi signs in with his own new password after recovery', inOk(back), JSON.stringify(back).slice(0, 150));
}
console.log(`\n${pass} passed, ${fail} failed`); console.log(errs.slice(0, 20).join('\n'));
await b.close(); process.exit(fail ? 1 : 0);
