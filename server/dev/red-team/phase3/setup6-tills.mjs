// Red Team Phase 3 (tills): adds an Accountant (Priya Nair) and an appointed administrator (Suresh Iyer) to disposable Temple Six through the EO's governed user workflow. Run after setup6.mjs.
// (Original header: a second temple with its own EO (hand-over allowed by the DC's order), administrator, two cashiers and a gate worker.
// Same display names as the golden temple (Meera Rao, Arjun Hegde, Lakshmi Gowda, Ravi Kumar) plus Kavya Shetty; different logins (syn-six-*). Removed by dev/red-team/discard-disposable.mjs --phase3.
// Usage: node dev/red-team/phase3/setup6.mjs   (golden stack running, MYPRAYER_MINISTRY_APPROVALS=cascade)
import { launch, newPage, signIn, dcPassword, base, wait, shot as shot0, fill, sixPw, sixLogins } from './lib3.mjs';
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
const results = []; const check = (n, ok, i = '') => { results.push({ name: n, ok: !!ok, ...(ok ? {} : { info: String(i).slice(0, 400) }) }); console.log(ok ? 'PASS' : 'FAIL', n, ok ? '' : '::' + String(i).slice(0, 300)); };
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const errs = [];
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(1000); };
const T0 = 0; const ID = 'kar-tm999806';
const people = [
  { key: 'priya', name: 'Priya Nair', mobile: '9000000615', roles: ['accountant'] },
  { key: 'suresh', name: 'Suresh Iyer', mobile: '9000000616', roles: ['appointed-administrator'] },
];
const temp = k => 'Quartz-Lantern-Harbor-Temp-' + (sixPw[k].match(/\d{4}/)[0]) + '!';
const changePassword = async (login, from, to) => { const q = await mk(); await signIn(q, login, from); await wait(1200); const i = await q.$$('input[type=password]'); await i[0].type(from); await i[1].type(to); if (i[2]) await i[2].type(to); await q.click('button[type=submit]'); await wait(2500); await q.close(); };
try {
  const eo = await mk(); const se = await signIn(eo, sixLogins.eo, sixPw.eo); check('T0 The Temple Six EO signs in', !!se.camera && /\/temple/.test(se.url), JSON.stringify(se));
  for (const p of people) {
    await go(eo, '/temple/users/new'); await eo.type('input[name=name]', p.name); await eo.type('input[name=mobile]', p.mobile); await fill(eo, 'input[name=login]', sixLogins[p.key]); await eo.type('input[name=password]', temp(p.key));
    for (const r of p.roles) await eo.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
    if (p.roles.includes('appointed-administrator')) await eo.type('input[name="ref.appointed-administrator"]', 'SIX-FINANCE-DESK-2026');
    await eo.click('form[data-form=user-add] button[type=submit]'); await wait(2800);
    // photo for the face check
    await go(eo, '/temple/users'); const href = await eo.evaluate(l => [...document.querySelectorAll('a[href^="/temple/users/"]')].map(a => a.getAttribute('href')).find(h => h.endsWith('/' + l)), sixLogins[p.key]);
    if (href) { await go(eo, href); if (!(await eo.$('[data-has-photo]'))) { const jpg = `/tmp/face-${sixLogins[p.key]}.jpg`; const sp = await b.newPage(); await sp.setViewport({ width: 480, height: 480 }); const col = Math.abs([...sixLogins[p.key]].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)).toString(16).padStart(6, '0').slice(0, 6);
      await sp.setContent(`<body style="margin:0;background:#e8c9a0"><div style="width:480px;height:480px;position:relative"><div style="position:absolute;left:140px;top:90px;width:200px;height:260px;border-radius:50%;background:#${col}"></div></div></body>`); await sp.screenshot({ path: jpg, type: 'jpeg', quality: 90 }); await sp.close();
      const input = await eo.$('[data-staff-photo] input[type=file]'); await input.uploadFile(jpg); await wait(900); await eo.click('[data-photo-save]'); await wait(2500); } }
    await changePassword(sixLogins[p.key], temp(p.key), sixPw[p.key]);
    const acc = await db.collection('staff_accounts').findOne({ id: sixLogins[p.key] }); check(`S4 ${p.name} (${sixLogins[p.key]}) exists with seat(s) ${p.roles.join(', ')}`, acc?.assignments?.filter(a => !a.revoked && a.institution === ID).length === p.roles.length, JSON.stringify(acc?.assignments?.map(a => [a.role, a.institution])));
  }
} catch (e) { check('ERR crashed', false, e.stack); }
writeFileSync(new URL('../../../../red-team/phase3/setup6-tills-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 20) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close();
