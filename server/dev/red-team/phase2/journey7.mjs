// Red Team Phase 2 journey 7 (browser, DISPOSABLE): the Executive Officer post moves from one person to another, and a removed person is rehired.
// Approvals belong to the ROLE: a request that waits for the EO when the officer is replaced is decided by the new officer. Everything runs in a
// disposable temple (kar-tm999790) with disposable people that dev/red-team/discard-disposable.mjs removes again; business steps use the browser.
// Run after Phase 0/1 and Phase 2 journeys on the same stack. Writes red-team/phase2/journey7-report.json.
import { MongoClient } from 'mongodb';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, newPage, signIn, dcPassword, base, wait } from '../phase1/lib.mjs';
const OUT = new URL('../../../../red-team/phase2/shots/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const log = []; let pass = 0, fail = 0;
const check = (id, name, ok, info = '') => { (ok ? pass++ : fail++); log.push({ id, name, ok: !!ok, info: ok ? '' : String(info).slice(0, 400) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : ' :: ' + String(info).slice(0, 400)}`); };
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const errs = [];
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
const inOk = r => !!r.camera && /\/(temple|ministry)/.test(r.url);
const body = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const fill = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const submit = (p, sel) => p.$eval(sel, e => e.requestSubmit());
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const shot = (p, n) => p.screenshot({ path: OUT + n + '.png' });
const ID = 'kar-tm999790';
const T = { name: 'Synthetic Lifecycle Temple', official_kn: 'ಪರೀಕ್ಷಾ ಜೀವನಚಕ್ರ ದೇವಾಲಯ', itms: 'TM999790', internal_tid: '999790', source_url: 'https://itms.kar.nic.in/synthetic/TM999790', muzrai_grade: 'C',
  main_deity_normalized: 'Ganesha', main_swamy_en: 'Synthetic lifecycle', district: 'Mysuru', taluk: 'Mysuru', revenue_village: 'Synthetic Village 3',
  address_verified: '3 Lifecycle Road, Mysuru (fictional)', address_raw_itms: '3 Lifecycle Road, Mysuru', pincode: '570002', reason: 'Disposable Red Team lifecycle scenario' };
const P = {
  a: { name: 'Lifecycle Officer A', login: 'syn-lifecycle-eo-a', temp: 'Quartz-Lantern-Harbor-Temp-7001!', next: 'Quartz-Lantern-Harbor-7001a!', mobile: '9000000791' },
  b: { name: 'Lifecycle Officer B', login: 'syn-lifecycle-eo-b', temp: 'Quartz-Lantern-Harbor-Temp-7002!', next: 'Quartz-Lantern-Harbor-7002b!', mobile: '9000000792' },
  admin: { name: 'Lifecycle Administrator', login: 'syn-lifecycle-admin', temp: 'Marble-Falcon-River-Temp-7003!', next: 'Marble-Falcon-River-7003c!', mobile: '9000000793' },
  worker: { name: 'Lifecycle Worker', login: 'syn-lifecycle-worker', temp: 'Pepper-Violet-Dune-Temp-7004x', next: 'Pepper-Violet-Dune-7004d!', mobile: '9000000794' },
  pending: { name: 'Lifecycle Pending Person', login: 'syn-lifecycle-pending', temp: 'Saffron-Harbor-Quill-Temp-7005!', mobile: '9000000795' },
};
const changePassword = async (login, temp, next) => { const q = await mk(); await signIn(q, login, temp); await wait(1200); const i = await q.$$('input[type=password]'); await i[0].type(temp); await i[1].type(next); if (i[2]) await i[2].type(next);
  await q.click('button[type=submit]'); await wait(2500); await q.close(); };
const photo = async (page, name, login) => { // the EO adds a controlled fixture photo on the person's page (this stack has no live face model)
  await go(page, '/temple/users');
  const href = await page.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, name);
  if (!href) return false; await go(page, href); if (await page.$('[data-has-photo]')) return href;
  const jpg = `/tmp/face-${login}.jpg`; const sp = await b.newPage(); await sp.setViewport({ width: 480, height: 480 });
  await sp.setContent(`<body style="margin:0;background:#e8c9a0"><div style="width:480px;height:480px;position:relative"><div style="position:absolute;left:140px;top:90px;width:200px;height:260px;border-radius:50%;background:#${Math.abs([...login].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)).toString(16).padStart(6, '0').slice(0, 6)}"></div></div></body>`);
  await sp.screenshot({ path: jpg, type: 'jpeg', quality: 90 }); await sp.close();
  const input = await page.$('[data-staff-photo] input[type=file]'); await input.uploadFile(jpg); await wait(900); await page.click('[data-photo-save]'); await wait(2500); return href; };
const addPerson = async (page, pp, roles) => { await go(page, '/temple/users/new'); await page.type('input[name=name]', pp.name); await page.type('input[name=mobile]', pp.mobile);
  await fill(page, 'input[name=login]', pp.login); await page.type('input[name=password]', pp.temp);
  for (const r of roles) await page.$eval(`input[name="roles[]"][value="${r}"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await page.click('form[data-form=user-add] button[type=submit]'); await wait(2800); };
const personHref = async (page, name) => { await go(page, '/temple/users'); return page.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, name); };
try {
  const dc = await mk(); const s = await signIn(dc, 'syn-girish-bhat', dcPassword); check('L00', 'The DC signs in', inOk(s), JSON.stringify(s));
  // 1. temple and first officer (EO A), through the DC's forms
  await go(dc, '/ministry/registry/onboard'); for (const [k, v] of Object.entries(T)) await fill(dc, `form [name=${k}]`, v); await dc.click('form button[type=submit]'); await wait(2500);
  await fill(dc, 'form[action="/v1/registry/changes/approve"] [name=reason]', 'Disposable lifecycle scenario: checked.'); await submit(dc, 'form[action="/v1/registry/changes/approve"]'); await wait(2500);
  check('L01', 'DC onboards the disposable temple', !!await db.collection('temple_registry').findOne({ id: ID }));
  const addOfficer = async (pp, extra = '') => { await go(dc, '/ministry/registry/temples/' + ID); if (extra) await dc.$eval('[data-replace-officer]', e => { e.open = true; });
    const f = extra ? 'form[data-form=officer-person-replace-add]' : 'form[action="/v1/staff/accounts"]:not([data-form=officer-person-replace-add])';
    for (const k of ['name', 'login', 'password', 'enrollment']) await fill(dc, `${f} [name=${k}]`, k === 'enrollment' ? 'syn-enrollment-' + pp.login : pp[k === 'password' ? 'temp' : k]);
    for (const k of ['mobile']) await fill(dc, `${f} [name=${k}]`, pp.mobile).catch(() => {}); await submit(dc, f); await wait(2500); };
  await addOfficer(P.a);
  await go(dc, '/ministry/registry/temples/' + ID); { const n = 'form[action="/v1/registry/officer"]'; await fill(dc, n + ' [name=nominee]', P.a.login); await fill(dc, n + ' [name=reason]', 'Disposable first EO'); await submit(dc, n); await wait(2500); }
  await go(dc, '/ministry/registry/temples/' + ID); { const F = 'form[action="/v1/registry/changes/approve"]'; for (const [k, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-LIFECYCLE-1', orderUntil: '2031-12-21', reason: 'Disposable order recorded.' })) await fill(dc, `${F} [name=${k}]`, v).catch(() => {}); await submit(dc, F); await wait(2500); }
  const firstChanges = await db.collection('temple_registry_changes').find({ templeId: ID, kind: 'officer' }).toArray();
  check('L02', 'Officer A is appointed with the DC\'s order', (await db.collection('temple_registry').findOne({ id: ID })).firstOfficer === P.a.login && firstChanges.length === 1, JSON.stringify(firstChanges.map(c => c.status)));
  await changePassword(P.a.login, P.a.temp, P.a.next);
  const eoA = await mk(); const sa = await signIn(eoA, P.a.login, P.a.next); check('L03', 'Officer A signs in with the permanent password', inOk(sa), JSON.stringify(sa));
  // 2. officer A adds an administrator (photo + password change) and a worker (photo)
  await addPerson(eoA, P.admin, ['staff-administrator', 'hundi-administrator']); await addPerson(eoA, P.worker, ['hundi-counter']);
  await go(eoA, '/temple/users'); const t = await body(eoA); check('L04', 'Officer A has added the administrator and the worker', t.includes(P.admin.name) && t.includes(P.worker.name), t.slice(0, 300));
  const adminHref = await photo(eoA, P.admin.name, P.admin.login); const workerHref = await photo(eoA, P.worker.name, P.worker.login); check('L05', 'Photos added on the people\'s pages', !!adminHref && !!workerHref);
  await changePassword(P.admin.login, P.admin.temp, P.admin.next);
  const adm = await mk(); const sd = await signIn(adm, P.admin.login, P.admin.next); check('L06', 'The administrator signs in', inOk(sd), JSON.stringify(sd));
  // 3. the administrator sends a new person to the EO: a request that WAITS for the EO role
  await addPerson(adm, P.pending, ['hundi-counter']); await go(adm, '/temple/users'); const at = await body(adm);
  check('L07', 'The administrator\'s request waits for the Executive Officer', at.includes(P.pending.name) && !(await adm.$('form[data-form=user-approve]')), at.slice(0, 300));
  await go(eoA, '/temple/users'); check('L08', 'Officer A sees the waiting request as a card', !!(await eoA.$('[data-user-request]')), (await body(eoA)).slice(0, 200)); await shot(eoA, 'l08-eo-a-sees-request');
  // 4. REHIRE: officer A removes the worker (own password), then gives the person a role again on the same page; one identity, history kept
  await go(eoA, workerHref); await fill(eoA, 'form[data-form=user-remove] [name=confirm]', P.a.next); await eoA.click('form[data-form=user-remove] button[type=submit]'); await wait(900); await eoA.click('[data-modal-confirm]').catch(() => {}); await wait(2800);
  const removed = await db.collection('staff_accounts').findOne({ id: P.worker.login }); check('L09', 'Removal ends the worker\'s role (account and history kept)', removed && removed.assignments.every(a => a.revoked), JSON.stringify(removed?.assignments?.map(a => a.revoked)));
  await go(eoA, workerHref); await shot(eoA, 'l09-after-removal'); const rolesForm = 'form[data-form=user-roles]';
  const hasForm = !!(await eoA.$(rolesForm)); check('L10', 'A removed person\'s page still offers "give roles" (rehire)', hasForm, (await body(eoA)).slice(0, 300));
  if (hasForm) { await eoA.$eval(`${rolesForm} input[name="roles[]"][value="hundi-counter"]`, el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }); await submit(eoA, rolesForm); await wait(2800); }
  const rehired = await db.collection('staff_accounts').find({ $or: [{ id: P.worker.login }, { personId: P.worker.login }] }).toArray();
  check('L11', 'Rehire reuses the same person: still one account, a new active role next to the old ended one', rehired.length === 1 && rehired[0].assignments.some(a => !a.revoked && a.role === 'hundi-counter') && rehired[0].assignments.some(a => a.revoked), JSON.stringify(rehired.map(a => a.assignments.map(x => [x.role, !!x.revoked]))));
  await shot(eoA, 'l11-after-rehire');
  // 5. REPLACE the EO: the DC adds officer B and nominates; the nomination is approved with the department order
  const sessionBefore = await eoA.evaluate(async () => (await fetch('/v1/session')).status);
  await addOfficer(P.b, 'replace');
  await go(dc, '/ministry/registry/temples/' + ID); await dc.$eval('[data-replace-officer]', e => { e.open = true; }); { const n = 'form[action="/v1/registry/officer"]:has([name=replace])'; await fill(dc, n + ' [name=nominee]', P.b.login); await fill(dc, n + ' [name=reason]', 'Officer A transferred; officer B takes the post'); await shot(dc, 'l12-replace-form'); await submit(dc, n); await wait(2500); }
  const pend = await db.collection('temple_registry_changes').findOne({ templeId: ID, kind: 'officer', status: 'pending' });
  check('L12', 'The replacement is proposed and waits (nothing changes before approval)', pend?.proposed?.replaces === P.a.login && (await db.collection('temple_registry').findOne({ id: ID })).firstOfficer === P.a.login && sessionBefore === 200, JSON.stringify(pend?.proposed));
  const meanwhile = await eoA.evaluate(async () => (await fetch('/v1/session')).status); check('L13', 'Until approval officer A keeps working', meanwhile === 200, meanwhile);
  await go(dc, '/ministry/registry/temples/' + ID); { const F = 'form[action="/v1/registry/changes/approve"]'; for (const [k, v] of Object.entries({ orderReference: 'SYNTHETIC-GO-LIFECYCLE-2', orderUntil: '2031-12-21', reason: 'Replacement order recorded.' })) await fill(dc, `${F} [name=${k}]`, v).catch(() => {}); await submit(dc, F); await wait(2800); }
  const temple = await db.collection('temple_registry').findOne({ id: ID });
  check('L14', 'On approval the post moves to officer B and officer A is kept in the history', temple.firstOfficer === P.b.login && temple.formerOfficers?.[0]?.personId === P.a.login, JSON.stringify({ f: temple.firstOfficer, former: temple.formerOfficers }));
  const oldAcc = await db.collection('staff_accounts').findOne({ id: P.a.login });
  check('L15', 'Officer A\'s executive-officer seat has ended and his open sessions with it', oldAcc.assignments.filter(a => a.institution === ID && a.role === 'executive-officer').every(a => a.revoked) && (oldAcc.sessionEpoch ?? 0) > 0, JSON.stringify(oldAcc.assignments.map(a => [a.role, a.revoked])));
  const after = await eoA.evaluate(async () => (await fetch('/v1/session')).status); check('L16', 'Officer A\'s open browser session is refused at once', after === 401 || after === 403, after);
  await go(eoA, '/temple/users'); check('L17', 'Officer A can no longer open the temple\'s people page', !/Lifecycle Pending Person/.test(await body(eoA)), (await body(eoA)).slice(0, 200));
  const again = await signIn(await mk(), P.a.login, P.a.next); check('L18', 'Officer A cannot reach the temple by signing in again', !(inOk(again) && /\/temple\/users/.test(again.url)), JSON.stringify(again).slice(0, 200));
  await shot(dc, 'l14-dc-after-replacement'); await go(dc, '/ministry/registry/temples/' + ID); const dt = await body(dc);
  check('L19', 'The Ministry page names the earlier officer and the history is intact', /Earlier executive officers/.test(dt) && dt.includes(P.a.login), dt.slice(0, 300));
  const origChange = await db.collection('temple_registry_changes').findOne({ id: firstChanges[0].id });
  check('L20', 'The original appointment record still names officer A and its approval', origChange.proposed.nominee === P.a.login && origChange.status === 'approved' && origChange.decision?.order?.reference === 'SYNTHETIC-GO-LIFECYCLE-1', JSON.stringify(origChange.decision));
  // 6. officer B, hired into the EO role, sees every waiting approval and decides the administrator's request
  await changePassword(P.b.login, P.b.temp, P.b.next);
  const eoB = await mk(); const sb = await signIn(eoB, P.b.login, P.b.next); check('L21', 'Officer B signs in as the Executive Officer', inOk(sb) && /\/temple/.test(sb.url), JSON.stringify(sb));
  await go(eoB, '/temple/users'); const card = await eoB.$('[data-user-request]'); check('L22', 'Officer B sees the request that was waiting for the EO role', !!card, (await body(eoB)).slice(0, 300)); await shot(eoB, 'l22-eo-b-sees-request');
  if (card) { await eoB.click('[data-user-request] form[data-form=user-approve] button[type=submit]'); await wait(2800); }
  const person = await db.collection('staff_accounts').findOne({ id: P.pending.login });
  check('L23', 'Officer B approves it: the person now holds the role', !!person?.assignments?.some(a => !a.revoked && a.role === 'hundi-counter'), JSON.stringify(person?.assignments?.map(a => [a.role, a.revoked])));
} catch (e) { check('ERR', 'journey crashed', false, e.stack); }
writeFileSync(new URL('../../../../red-team/phase2/journey7-report.json', import.meta.url), JSON.stringify({ pass, fail, log, errors: errs.slice(0, 40) }, null, 1));
console.log(`\n${pass} passed, ${fail} failed`); await client.close(); await b.close(); process.exit(fail ? 1 : 0);
