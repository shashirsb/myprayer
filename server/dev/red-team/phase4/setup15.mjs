// Red Team Phase 4 round 2, disposable multi-temple setup (idempotent): two disposable temples (kar-tm999807 "Iso Seven", kar-tm999808 "Iso Eight") each with its own EO,
// and ONE governed employee (syn-iso-shared) who is created by Iso Seven's EO with a photo, signs in normally, and is then brought into Iso Eight by that temple's EO.
// Removed by: node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4. Usage: MYPRAYER_MINISTRY_APPROVALS=cascade node dev/red-team/phase4/setup15.mjs
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { launch, newPage, signIn, dcPassword, base, wait } from '../phase1/lib.mjs';
export const T = n => ({ id: 'kar-tm99980' + n, name: n === 7 ? 'Synthetic Iso Seven' : 'Synthetic Iso Eight', official_kn: 'ಪರೀಕ್ಷಾ ಪ್ರತ್ಯೇಕ ದೇವಾಲಯ ' + n, itms: 'TM99980' + n, internal_tid: '99980' + n, source_url: 'https://itms.kar.nic.in/synthetic/TM99980' + n, muzrai_grade: 'C', main_deity_normalized: 'Ganesha', main_swamy_en: 'Synthetic iso ' + n, district: 'Mysuru', taluk: 'Mysuru', revenue_village: 'Synthetic Village 9' + n, address_verified: n + ' Isolation Road, Mysuru (fictional)', address_raw_itms: n + ' Isolation Road, Mysuru', pincode: '570003', reason: 'Disposable Red Team isolation scenario ' + n });
export const P = {
  eo7: { name: 'Iso Seven Officer', login: 'syn-iso-eo7', temp: 'Quartz-Lantern-Harbor-Temp-9701!', next: 'Quartz-Lantern-Harbor-9701a!', mobile: '9000001701' },
  eo8: { name: 'Iso Eight Officer', login: 'syn-iso-eo8', temp: 'Quartz-Lantern-Harbor-Temp-9702!', next: 'Quartz-Lantern-Harbor-9702b!', mobile: '9000001702' },
  s: { name: 'Iso Shared Employee', login: 'syn-iso-shared', temp: 'Pepper-Violet-Dune-Temp-9703x', next: 'Pepper-Violet-Dune-9703c!', mobile: '9000001703' },
  c7: { name: 'Iso Seven Cashier', login: 'syn-iso-cash7', temp: 'Pepper-Violet-Dune-Temp-9704x', next: 'Pepper-Violet-Dune-9704d!', mobile: '9000001704' },
};
const results = []; const check = (n, ok, i = '') => { results.push({ name: n, ok: !!ok, ...(ok ? {} : { info: String(i).slice(0, 400) }) }); console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : '::' + String(i).slice(0, 300)); };
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const errs = [];
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
const fill = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const submit = (p, sel) => p.$eval(sel, e => e.requestSubmit());
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(1000); };
const inOk = r => !!r.camera && /\/(temple|ministry|staff)/.test(r.url);
const changePassword = async (pp) => { const q = await mk(); await signIn(q, pp.login, pp.temp); await wait(1200); const i = await q.$$('input[type=password]'); if (i.length < 2) { await q.close(); return; } await i[0].type(pp.temp); await i[1].type(pp.next); if (i[2]) await i[2].type(pp.next); await q.click('button[type=submit]'); await wait(2500); await q.close(); };
const photo = async (page, pp) => { await go(page, '/temple/users');
  const href = await page.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, pp.name);
  if (!href) return false; await go(page, href); if (await page.$('[data-has-photo]')) return true;
  const jpg = `/tmp/face-${pp.login}.jpg`; const sp = await b.newPage(); await sp.setViewport({ width: 480, height: 480 });
  await sp.setContent(`<body style="margin:0;background:#e8c9a0"><div style="width:480px;height:480px;position:relative"><div style="position:absolute;left:140px;top:90px;width:200px;height:260px;border-radius:50%;background:#${Math.abs([...pp.login].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)).toString(16).padStart(6, '0').slice(0, 6)}"></div></div></body>`);
  await sp.screenshot({ path: jpg, type: 'jpeg', quality: 90 }); await sp.close();
  const input = await page.$('[data-staff-photo] input[type=file]'); await input.uploadFile(jpg); await wait(900); await page.click('[data-photo-save]'); await wait(2500); return true; };
const addPerson = async (page, pp, roles) => { await go(page, '/temple/users/new'); await page.type('input[name=name]', pp.name); await page.type('input[name=mobile]', pp.mobile); await fill(page, 'input[name=login]', pp.login); await page.type('input[name=password]', pp.temp);
  for (const r of roles) await page.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.click('form[data-form=user-add] button[type=submit]'); await wait(2800); };
try {
  const dc = await mk(); const s = await signIn(dc, 'syn-girish-bhat', dcPassword); check('S0 the DC signs in', inOk(s), JSON.stringify(s));
  for (const n of [7, 8]) {
    const t = T(n), pp = n === 7 ? P.eo7 : P.eo8;
    if (!(await db.collection('temple_registry').findOne({ id: t.id }))) {
      await go(dc, '/ministry/registry/onboard'); for (const [k, v] of Object.entries(t)) if (k !== 'id') await fill(dc, `form [name=${k}]`, v); await dc.click('form button[type=submit]'); await wait(2500);
      await fill(dc, 'form[action="/v1/registry/changes/approve"] [name=reason]', 'Disposable isolation scenario: checked.'); await submit(dc, 'form[action="/v1/registry/changes/approve"]'); await wait(2500);
    }
    check(`S1.${n} temple ${t.id} exists`, !!(await db.collection('temple_registry').findOne({ id: t.id })));
    if (!(await db.collection('staff_accounts').findOne({ id: pp.login }))) {
      await go(dc, '/ministry/registry/temples/' + t.id); { const f = 'form[action="/v1/staff/accounts"]:not(:has([name=replace]))'; for (const k of ['name', 'login', 'password', 'enrollment', 'mobile']) await fill(dc, `${f} [name=${k}]`, k === 'enrollment' ? 'syn-enrollment-' + pp.login : k === 'password' ? pp.temp : pp[k]); await submit(dc, f); await wait(2500); }
      await go(dc, '/ministry/registry/temples/' + t.id); { const nn = 'form[action="/v1/registry/officer"]:not(:has([name=replace]))'; await fill(dc, nn + ' [name=nominee]', pp.login); await fill(dc, nn + ' [name=reason]', 'Disposable isolation EO'); await submit(dc, nn); await wait(2500); }
      await go(dc, '/ministry/registry/temples/' + t.id); const F = 'form[action="/v1/registry/changes/approve"]'; for (const [k, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-ISO-' + n, orderUntil: '2031-12-21', reason: 'Order recorded.' })) await fill(dc, `${F} [name=${k}]`, v).catch(() => {}); await submit(dc, F); await wait(2800);
      await changePassword(pp);
    }
  }
  const e7 = await mk(), e8 = await mk(); const s7 = await signIn(e7, P.eo7.login, P.eo7.next), s8 = await signIn(e8, P.eo8.login, P.eo8.next);
  check('S2 both Executive Officers sign in', inOk(s7) && inOk(s8), JSON.stringify([s7, s8]));
  if (!(await db.collection('staff_accounts').findOne({ id: P.s.login }))) {
    await addPerson(e7, P.s, ['hundi-administrator', 'ticketing-administrator', 'hundi-counter']); await photo(e7, P.s); await changePassword(P.s);
    await addPerson(e7, P.c7, ['hundi-counter']); await photo(e7, P.c7); await changePassword(P.c7);
  }
  let seats = ((await db.collection('staff_accounts').findOne({ id: P.s.login }))?.assignments ?? []).filter(a => !a.revoked);
  check('S3 the employee is created through the Executive Officer with three seats at Iso Seven', seats.filter(a => a.institution === T(7).id).length === 3, JSON.stringify(seats.map(a => [a.role, a.institution])));
  if (!seats.some(a => a.institution === T(8).id)) {
    await go(e8, '/temple/users/new'); await e8.evaluate(() => document.querySelector('[data-bring-person] details').open = true);
    await fill(e8, 'form[data-form=user-bring] [name=login]', P.s.login); for (const r of ['hundi-administrator', 'ticketing-administrator', 'hundi-counter']) await e8.$eval(`form[data-form=user-bring] input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
    await e8.click('form[data-form=user-bring] button[type=submit]'); await wait(3000);
  }
  seats = ((await db.collection('staff_accounts').findOne({ id: P.s.login }))?.assignments ?? []).filter(a => !a.revoked);
  check('S4 the same account (one person) now has seats at both temples', seats.some(a => a.institution === T(7).id) && seats.some(a => a.institution === T(8).id) && (await db.collection('staff_accounts').countDocuments({ id: P.s.login })) === 1, JSON.stringify(seats.map(a => [a.role, a.institution])));
  const sp = await mk(); const ss = await signIn(sp, P.s.login, P.s.next); check('S5 the employee signs in normally (face check done)', inOk(ss) || /pick|workspace|temple/i.test(ss.url), JSON.stringify(ss));
} catch (e) { check('ERR setup crashed', false, e.stack); }
writeFileSync(new URL('../../../../red-team/phase4/setup15-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 20) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close();
