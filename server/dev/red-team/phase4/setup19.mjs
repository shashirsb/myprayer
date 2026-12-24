// Red Team Phase 4 final validation: disposable governance scenario (idempotent). One disposable temple (kar-tm999809 "Synthetic Governance Nine") whose Executive Officer holds the
// Ministry's order marked "may be handed over" with a limit of Rs 5,000 per decision, plus an administrator, two cashiers (each with a counter) and Fund Collection opened through the real
// workflow (Administrator -> EO -> DC). Removed by: node dev/red-team/discard-disposable.mjs --confirm-red-team-local --phase4. Usage: MYPRAYER_MINISTRY_APPROVALS=cascade node dev/red-team/phase4/setup19.mjs
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { launch, newPage, signIn, dcPassword, base, wait } from '../phase1/lib.mjs';
export const ID = 'kar-tm999809';
export const T = { name: 'Synthetic Governance Nine', official_kn: 'ಪರೀಕ್ಷಾ ಆಡಳಿತ ದೇವಾಲಯ 9', itms: 'TM999809', internal_tid: '999809', source_url: 'https://itms.kar.nic.in/synthetic/TM999809', muzrai_grade: 'C', main_deity_normalized: 'Ganesha', main_swamy_en: 'Synthetic governance', district: 'Mysuru', taluk: 'Mysuru', revenue_village: 'Synthetic Village 99', address_verified: '9 Governance Road, Mysuru (fictional)', address_raw_itms: '9 Governance Road, Mysuru', pincode: '570004', reason: 'Disposable Red Team governance scenario' };
export const P = {
  a: { name: 'Governance Officer A', login: 'syn-gov-eo-a', temp: 'Quartz-Lantern-Harbor-Temp-9901!', next: 'Quartz-Lantern-Harbor-9901a!', mobile: '9000001901' },
  b: { name: 'Governance Officer B', login: 'syn-gov-eo-b', temp: 'Quartz-Lantern-Harbor-Temp-9902!', next: 'Quartz-Lantern-Harbor-9902b!', mobile: '9000001902' },
  admin: { name: 'Governance Administrator', login: 'syn-gov-admin', temp: 'Marble-Falcon-River-Temp-9903x', next: 'Marble-Falcon-River-9903c!', mobile: '9000001903' },
  c1: { name: 'Governance Cashier One', login: 'syn-gov-cash1', temp: 'Pepper-Violet-Dune-Temp-9904x', next: 'Pepper-Violet-Dune-9904d!', mobile: '9000001904' },
  c2: { name: 'Governance Acting Cashier', login: 'syn-gov-cash2', temp: 'Pepper-Violet-Dune-Temp-9905x', next: 'Pepper-Violet-Dune-9905e!', mobile: '9000001905' },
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
const grantCashier = async (eo, login, counter) => { await go(eo, '/temple/users/' + login); await eo.$eval('input[name="roles[]"][value="cashier"]', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }); await eo.select('select[name="station.cashier"]', counter); await eo.$eval('form[data-form=user-roles] button[type=submit]', e => e.click()); await wait(2800); };
const seats = async login => ((await db.collection('staff_accounts').findOne({ id: login }))?.assignments ?? []).filter(a => !a.revoked);
const pending = async q => db.collection(q).find({}).sort({ _id: -1 }).limit(1).toArray();
try {
  const dc = await mk(); const s0 = await signIn(dc, 'syn-girish-bhat', dcPassword); check('G0 the DC signs in', inOk(s0), JSON.stringify(s0));
  if (!(await db.collection('temple_registry').findOne({ id: ID }))) {
    await go(dc, '/ministry/registry/onboard'); for (const [k, v] of Object.entries(T)) await fill(dc, `form [name=${k}]`, v); await dc.click('form button[type=submit]'); await wait(2500);
    await fill(dc, 'form[action="/v1/registry/changes/approve"] [name=reason]', 'Disposable governance scenario: checked.'); await submit(dc, 'form[action="/v1/registry/changes/approve"]'); await wait(2500);
  }
  check('G1 the temple exists', !!(await db.collection('temple_registry').findOne({ id: ID })));
  if (!(await db.collection('staff_accounts').findOne({ id: P.a.login }))) {
    await go(dc, '/ministry/registry/temples/' + ID); { const f = 'form[action="/v1/staff/accounts"]:not(:has([name=replace]))'; for (const k of ['name', 'login', 'password', 'enrollment', 'mobile']) await fill(dc, `${f} [name=${k}]`, k === 'enrollment' ? 'syn-enrollment-' + P.a.login : k === 'password' ? P.a.temp : P.a[k]); await submit(dc, f); await wait(2500); }
    await go(dc, '/ministry/registry/temples/' + ID); { const nn = 'form[action="/v1/registry/officer"]:not(:has([name=replace]))'; await fill(dc, nn + ' [name=nominee]', P.a.login); await fill(dc, nn + ' [name=reason]', 'Disposable governance EO'); await submit(dc, nn); await wait(2500); }
    await go(dc, '/ministry/registry/temples/' + ID); const F = 'form[action="/v1/registry/changes/approve"]';
    for (const [k, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-GOV-1', orderUntil: '2031-12-21', orderLimit: '5000', reason: 'Order recorded with a limit of 5,000 per decision.' })) await fill(dc, `${F} [name=${k}]`, v).catch(() => {});
    await dc.$eval(`${F} [name=orderDelegable]`, e => { e.checked = true; e.dispatchEvent(new Event('change', { bubbles: true })); }); await submit(dc, F); await wait(2800);
    await changePassword(P.a);
  }
  const eoSeat = (await seats(P.a.login)).find(a => a.role === 'executive-officer');
  check('G2 the Executive Officer holds the order: handover allowed, limit 5,000 per decision', !!eoSeat?.authority?.length && eoSeat.authority.every(g => g.delegable === true && g.maximumAmountMinor === 500000), JSON.stringify(eoSeat?.authority?.slice(0, 2)));
  const eo = await mk(); const se = await signIn(eo, P.a.login, P.a.next); check('G3 the officer signs in', inOk(se), JSON.stringify(se));
  if (!(await db.collection('staff_accounts').findOne({ id: P.admin.login }))) {
    await addPerson(eo, P.admin, ['hundi-administrator', 'ticketing-administrator']); await photo(eo, P.admin); await changePassword(P.admin);
    await addPerson(eo, P.c1, ['hundi-counter']); await photo(eo, P.c1); await changePassword(P.c1);
    await addPerson(eo, P.c2, ['hundi-counter']); await photo(eo, P.c2); await changePassword(P.c2);
  }
  const adm = await mk(); const sa = await signIn(adm, P.admin.login, P.admin.next); check('G4 the administrator signs in', inOk(sa), JSON.stringify(sa));
  // two counters (the ticketing administrator), then the cashier jobs
  for (const name of ['Governance counter 1', 'Governance counter 2']) {
    if (!(await db.collection('ticketing_counters').findOne({ institution: ID, name }).catch(() => null))) { await go(adm, '/temple/counters'); await fill(adm, 'form[data-form=counter-create] input[name=name]', name); await adm.$eval('form[data-form=counter-create] button[type=submit]', e => e.click()); await wait(2500); }
  }
  const counters = await db.collection('ticketing_counters').find({ institution: ID }).sort({ name: 1 }).toArray().catch(() => []);
  check('G5 two counters exist', counters.length >= 2, JSON.stringify(counters.map(c => [c.id, c.name])));
  if (!(await seats(P.c1.login)).some(a => a.role === 'cashier')) await grantCashier(eo, P.c1.login, counters[0].id);
  if (!(await seats(P.c2.login)).some(a => a.role === 'cashier')) await grantCashier(eo, P.c2.login, counters[1].id);
  check('G6 both cashiers hold the Cashier job', (await seats(P.c1.login)).some(a => a.role === 'cashier') && (await seats(P.c2.login)).some(a => a.role === 'cashier'));
  // Fund Collection: Administrator asks, EO approves, DC approves
  if (!(await db.collection('fund_module_settings').findOne({ templeId: ID, state: 'active' }))) {
    await go(adm, '/temple/modules'); await adm.evaluate(() => [...document.querySelectorAll('[data-ma-ask=funds] summary')].forEach(x => x.click()));
    if (await adm.$('[data-ma-ask=funds] form [name=reason]')) await fill(adm, '[data-ma-ask=funds] form [name=reason]', 'Governance scenario: open donations and hundi.');
    await adm.$eval('[data-ma-ask=funds] button[type=submit]', e => e.click()); await wait(2500);
    await go(eo, '/temple/modules'); await eo.evaluate(() => [...document.querySelectorAll('[data-ma-eo="funds:active"] summary')].forEach(x => x.click()));
    await fill(eo, '[data-ma-eo="funds:active"] form[data-form=module-request-eo-approve] textarea[name=note]', 'Checked.'); await eo.$eval('[data-ma-eo="funds:active"] form[data-form=module-request-eo-approve] button[type=submit]', e => e.click()); await wait(2500);
    await go(dc, '/ministry/modules'); if (await dc.$('form[data-form=module-request-approve] [name=note]')) await fill(dc, 'form[data-form=module-request-approve] [name=note]', 'Approved.');
    await dc.$eval('form[data-form=module-request-approve] button[type=submit]', e => e.click()); await wait(2800);
  }
  check('G7 Fund Collection is open at the governance temple', !!(await db.collection('fund_module_settings').findOne({ templeId: ID, state: 'active' })));
} catch (e) { check('ERR setup crashed', false, e.stack); }
writeFileSync(new URL('../../../../red-team/phase4/setup19-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 20) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await client.close();
