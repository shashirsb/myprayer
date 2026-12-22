// Red Team Phase 2 journey 8 (browser, DISPOSABLE): one person at several temples. Shashi's requirement (2026-12-22): an EO, or anybody, can be
// assigned to more than one temple; approvals belong to the role at each temple; a temple drop-down appears automatically for people with
// more than one temple. Two disposable temples (kar-tm999791, kar-tm999792), removed again by dev/red-team/discard-disposable.mjs.
// Writes red-team/phase2/journey8-report.json.
import { MongoClient } from 'mongodb';
import { mkdirSync, writeFileSync } from 'node:fs';
import { launch, newPage, signIn, dcPassword, base, wait } from '../phase1/lib.mjs';
const OUT = new URL('../../../../red-team/phase2/shots/', import.meta.url).pathname; mkdirSync(OUT, { recursive: true });
const log = []; let pass = 0, fail = 0;
const check = (id, name, ok, info = '') => { (ok ? pass++ : fail++); log.push({ id, name, ok: !!ok, info: ok ? '' : String(info).slice(0, 500) }); console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${ok ? '' : ' :: ' + String(info).slice(0, 500)}`); };
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const errs = [];
const mk = async () => { const p = await newPage(b, errs); p.on('dialog', d => d.accept().catch(() => {})); return p; };
const inOk = r => !!r.camera && /\/(temple|ministry|staff)/.test(r.url);
const body = p => p.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
const fill = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const submit = (p, sel) => p.$eval(sel, e => e.requestSubmit());
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(1100); };
const shot = (p, n) => p.screenshot({ path: OUT + n + '.png' });
const mkTemple = (n, itms, name) => ({ name, official_kn: 'ಪರೀಕ್ಷಾ ದೇವಾಲಯ ' + n, itms, internal_tid: itms.slice(2), source_url: 'https://itms.kar.nic.in/synthetic/' + itms, muzrai_grade: 'C',
  main_deity_normalized: 'Ganesha', main_swamy_en: 'Synthetic multi ' + n, district: 'Mysuru', taluk: 'Mysuru', revenue_village: 'Synthetic Village ' + n,
  address_verified: n + ' Multi Road, Mysuru (fictional)', address_raw_itms: n + ' Multi Road, Mysuru', pincode: '570002', reason: 'Disposable Red Team multi-temple scenario ' + n });
const T4 = { id: 'kar-tm999791', ...mkTemple(4, 'TM999791', 'Synthetic Multi Temple Four') }, T5 = { id: 'kar-tm999792', ...mkTemple(5, 'TM999792', 'Synthetic Multi Temple Five') };
const P = {
  eo: { name: 'Multi Officer', login: 'syn-multi-eo', temp: 'Quartz-Lantern-Harbor-Temp-8001!', next: 'Quartz-Lantern-Harbor-8001a!', mobile: '9000000881' },
  eo5: { name: 'Second Temple Officer', login: 'syn-multi-eo-five', temp: 'Quartz-Lantern-Harbor-Temp-8002!', next: 'Quartz-Lantern-Harbor-8002b!', mobile: '9000000882' },
  worker: { name: 'Multi Worker', login: 'syn-multi-worker', temp: 'Pepper-Violet-Dune-Temp-8003x', next: 'Pepper-Violet-Dune-8003d!', mobile: '9000000883' },
};
const changePassword = async (pp) => { const q = await mk(); await signIn(q, pp.login, pp.temp); await wait(1200); const i = await q.$$('input[type=password]'); await i[0].type(pp.temp); await i[1].type(pp.next); if (i[2]) await i[2].type(pp.next);
  await q.click('button[type=submit]'); await wait(2500); await q.close(); };
const photo = async (page, pp) => { await go(page, '/temple/users');
  const href = await page.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, pp.name);
  if (!href) return null; await go(page, href); if (await page.$('[data-has-photo]')) return href;
  const jpg = `/tmp/face-${pp.login}.jpg`; const sp = await b.newPage(); await sp.setViewport({ width: 480, height: 480 });
  await sp.setContent(`<body style="margin:0;background:#e8c9a0"><div style="width:480px;height:480px;position:relative"><div style="position:absolute;left:140px;top:90px;width:200px;height:260px;border-radius:50%;background:#${Math.abs([...pp.login].reduce((a, c) => a * 31 + c.charCodeAt(0) | 0, 7)).toString(16).padStart(6, '0').slice(0, 6)}"></div></div></body>`);
  await sp.screenshot({ path: jpg, type: 'jpeg', quality: 90 }); await sp.close();
  const input = await page.$('[data-staff-photo] input[type=file]'); await input.uploadFile(jpg); await wait(900); await page.click('[data-photo-save]'); await wait(2500); return href; };
const personHref = async (page, name) => { await go(page, '/temple/users'); return page.evaluate(n => { const rows = [...document.querySelectorAll('tr, li, article, .ur-row')].filter(r => r.innerText.includes(n)); for (const r of rows.reverse()) { const a = [...r.querySelectorAll('a[href^="/temple/users/"]')].find(x => !/\/new$/.test(x.getAttribute('href'))); if (a) return a.getAttribute('href'); } return null; }, name); };
const post = (p, path, bodyObj) => p.evaluate(async (path, bodyObj) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(bodyObj) }); return { status: r.status, body: (await r.text()).slice(0, 300) }; }, path, bodyObj);
const seatsOf = async login => (await db.collection('staff_accounts').findOne({ id: login }))?.assignments ?? [];
const pickTemple = async (p, which) => { await p.evaluate(w => { const cands = [...document.querySelectorAll('button, a, label, [role=button], li, div')].filter(e => e.innerText && e.innerText.includes('Synthetic Multi Temple ' + w) && !e.innerText.includes('Open workspace')); cands.sort((a, b) => a.innerText.length - b.innerText.length); cands[0]?.click(); }, which); await wait(600);
  await p.evaluate(() => [...document.querySelectorAll('button')].find(e => /Open workspace/.test(e.innerText))?.click()); await wait(2800); };
const options = p => p.evaluate(() => { const s = document.querySelector('[data-temple-switcher] select'); return s ? [...s.options].map(o => o.textContent.trim()) : null; });
try {
  const dc = await mk(); const s = await signIn(dc, 'syn-girish-bhat', dcPassword); check('M00', 'The DC signs in', inOk(s), JSON.stringify(s));
  // 1. two temples; the same person (Multi Officer) is nominated EO of BOTH by the DC
  const onboard = async t => { await go(dc, '/ministry/registry/onboard'); for (const [k, v] of Object.entries(t)) if (k !== 'id') await fill(dc, `form [name=${k}]`, v); await dc.click('form button[type=submit]'); await wait(2500);
    await fill(dc, 'form[action="/v1/registry/changes/approve"] [name=reason]', 'Disposable multi-temple scenario: checked.'); await submit(dc, 'form[action="/v1/registry/changes/approve"]'); await wait(2500); };
  await onboard(T4); await onboard(T5);
  check('M01', 'Two disposable temples are onboarded', !!await db.collection('temple_registry').findOne({ id: T4.id }) && !!await db.collection('temple_registry').findOne({ id: T5.id }));
  await go(dc, '/ministry/registry/temples/' + T4.id); { const f = 'form[action="/v1/staff/accounts"]:not(:has([name=replace]))'; for (const k of ['name', 'login', 'password', 'enrollment', 'mobile']) await fill(dc, `${f} [name=${k}]`, k === 'enrollment' ? 'syn-enrollment-' + P.eo.login : P.eo[k === 'password' ? 'temp' : k]); await submit(dc, f); await wait(2500); }
  const appoint = async (t, ref) => { await go(dc, '/ministry/registry/temples/' + t.id); const n = 'form[action="/v1/registry/officer"]:not(:has([name=replace]))'; await fill(dc, n + ' [name=nominee]', P.eo.login); await fill(dc, n + ' [name=reason]', 'Disposable EO for ' + t.name); await submit(dc, n); await wait(2500);
    await go(dc, '/ministry/registry/temples/' + t.id); const F = 'form[action="/v1/registry/changes/approve"]'; for (const [k, v] of Object.entries({ orderReference: ref, orderUntil: '2031-12-21', reason: 'Order recorded.' })) await fill(dc, `${F} [name=${k}]`, v).catch(() => {}); await submit(dc, F); await wait(2800); };
  await appoint(T4, 'SYNTHETIC-GO-MULTI-4'); await appoint(T5, 'SYNTHETIC-GO-MULTI-5');
  const eoSeats = (await seatsOf(P.eo.login)).filter(a => a.role === 'executive-officer' && !a.revoked);
  check('M02', 'The same person is Executive Officer of both temples (one account, two seats, each with the DC\'s order)', eoSeats.length === 2 && new Set(eoSeats.map(a => a.institution)).size === 2 && eoSeats.every(a => a.authority?.length), JSON.stringify(eoSeats.map(a => [a.institution, a.authority?.length])));
  await changePassword(P.eo);
  // 2. the EO signs in: two temples -> choose one; the drop-down appears with both temples
  const eo = await mk(); const se = await signIn(eo, P.eo.login, P.eo.next); await wait(1500);
  const bodyText = await body(eo); await shot(eo, 'm03-two-temple-sign-in');
  check('M03', 'A person with two temples is asked which temple to work in (or lands in one with the drop-down)', inOk(se) && (/Synthetic Multi Temple (Four|Five)/.test(bodyText)), se.url + ' ' + bodyText.slice(0, 200));
  const placePick = 'picker';
  if (!/\/temple/.test(eo.url())) await pickTemple(eo, 'Four');
  await go(eo, '/temple'); const opts = await options(eo);
  check('M04', 'The temple drop-down is shown automatically and lists both temples', Array.isArray(opts) && opts.length === 2 && opts.some(o => /Four/.test(o)) && opts.some(o => /Five/.test(o)), JSON.stringify(opts));
  await shot(eo, 'm04-temple-dropdown');
  // 3. EO adds the worker at temple Four, with a photo; worker changes password
  await eo.select('[data-temple-switcher] select', (await eo.$$eval('[data-temple-switcher] option', os => os.map(o => [o.value, o.textContent]))).find(x => /Four/.test(x[1]))[0]).catch(() => {}); await wait(2500);
  await go(eo, '/temple/users/new'); await eo.type('input[name=name]', P.worker.name); await eo.type('input[name=mobile]', P.worker.mobile); await fill(eo, 'input[name=login]', P.worker.login); await eo.type('input[name=password]', P.worker.temp);
  await eo.$eval('input[name="roles[]"][value="hundi-counter"]', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); }); await eo.click('form[data-form=user-add] button[type=submit]'); await wait(2800);
  await photo(eo, P.worker); await changePassword(P.worker);
  const w4 = (await seatsOf(P.worker.login)).filter(a => !a.revoked);
  check('M05', 'The worker is added at Temple Four with one seat', w4.length === 1 && w4[0].institution === T4.id, JSON.stringify(w4.map(a => [a.role, a.institution])));
  // 4. EO at Temple Five brings the same worker in (same identity), a different role there
  await eo.select('[data-temple-switcher] select', (await eo.$$eval('[data-temple-switcher] option', os => os.map(o => [o.value, o.textContent]))).find(x => /Five/.test(x[1]))[0]); await wait(2800);
  const five = await body(eo); check('M06', 'Switching in the drop-down moves the whole workspace to Temple Five', /Synthetic Multi Temple Five/.test(five), five.slice(0, 200));
  await go(eo, '/temple/users/new'); await eo.evaluate(() => document.querySelector('[data-bring-person] details').open = true);
  await fill(eo, 'form[data-form=user-bring] [name=login]', P.worker.login); await eo.$eval('form[data-form=user-bring] input[name="roles[]"][value="crowd-worker"]', el => { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); });
  await eo.click('form[data-form=user-bring] button[type=submit]'); await wait(3000); await shot(eo, 'm06-bring-person');
  const wAll = (await seatsOf(P.worker.login)).filter(a => !a.revoked); const accounts = await db.collection('staff_accounts').countDocuments({ id: P.worker.login });
  check('M07', 'The worker now has a seat at each temple on the SAME account (no duplicate person)', accounts === 1 && wAll.length === 2 && new Set(wAll.map(a => a.institution)).size === 2, JSON.stringify(wAll.map(a => [a.role, a.institution])));
  const ghost = await post(eo, '/v1/users/bring', { login: 'syn-nobody-at-all', roles: ['crowd-worker'], key: 'x1', validUntil: '2027-12-01' });
  check('M08', 'Looking up a person who does not exist is refused without detail', ghost.status === 403, JSON.stringify(ghost));
  // 5. worker signs in: two temples, the drop-down; switching; permissions differ per temple
  const wp = await mk(); const sw = await signIn(wp, P.worker.login, P.worker.next); await wait(1500);
  if (!/\/temple/.test(wp.url())) await pickTemple(wp, 'Four');
  await go(wp, '/temple'); const wopts = await options(wp); await shot(wp, 'm09-worker-dropdown');
  check('M09', 'The worker (two temples) sees the temple drop-down', Array.isArray(wopts) && wopts.length === 2, JSON.stringify(wopts) + ' ' + wp.url());
  const hundiFour = await wp.evaluate(async () => (await fetch('/temple/hundi', { redirect: 'manual' })).status);
  const optVals = await wp.$$eval('[data-temple-switcher] option', os => os.map(o => [o.value, o.textContent]));
  await wp.select('[data-temple-switcher] select', optVals.find(x => /Five/.test(x[1]))[0]); await wait(2800);
  const hundiFive = await wp.evaluate(async () => (await fetch('/temple/hundi', { redirect: 'manual' })).status);
  check('M10', 'Permissions differ by temple: hundi counter work at Four, not at Five', hundiFour === 200 && hundiFive !== 200, hundiFour + ' / ' + hundiFive);
  // 6. TWO TABS: a form opened for Temple Four must not submit after the same person switched to Temple Five in another tab
  const eoCtx = eo.browserContext(); const tab1 = await eoCtx.newPage(); await tab1.setViewport({ width: 1366, height: 900 });
  const eoOpts = await eo.$$eval('[data-temple-switcher] option', os => os.map(o => [o.value, o.textContent]));
  await eo.select('[data-temple-switcher] select', eoOpts.find(x => /Four/.test(x[1]))[0]); await wait(2800);
  await go(tab1, '/temple/users/new'); await tab1.type('input[name=name]', 'Wrong Temple Person'); await tab1.type('input[name=mobile]', '9000000889'); await fill(tab1, 'input[name=login]', 'syn-multi-wrong'); await tab1.type('input[name=password]', 'Orchid-Basalt-Tide-8899x');
  await eo.select('[data-temple-switcher] select', eoOpts.find(x => /Five/.test(x[1]))[0]); await wait(2800);     // the other tab switches to Five
  await tab1.click('form[data-form=user-add] button[type=submit]'); await wait(2500); const stale = await tab1.evaluate(() => document.querySelector('[data-form-error]')?.innerText ?? document.body.innerText.slice(0, 200));
  check('M11', 'A form opened for Temple Four is refused after the session moved to Temple Five (no cross-temple submit)', /switched|temple|Reload/i.test(stale) && !(await db.collection('staff_accounts').findOne({ id: 'syn-multi-wrong' })), stale);
  await shot(tab1, 'm11-stale-form'); await tab1.close();
  // 7. seat-level pause at Four by Four's EO: only that seat; the worker keeps Five and is not signed out
  await eo.select('[data-temple-switcher] select', eoOpts.find(x => /Four/.test(x[1]))[0]); await wait(2800);
  const wh = await personHref(eo, P.worker.name); await go(eo, wh);
  await eo.evaluate(() => document.querySelector('[data-pause-roles] details')?.setAttribute('open', ''));
  await fill(eo, '[data-pause-roles] form[data-form=seat-suspend] [name=reason]', 'Cash difference, under review'); await fill(eo, '[data-pause-roles] form[data-form=seat-suspend] [name=confirm]', P.eo.next);
  await eo.click('[data-pause-roles] form[data-form=seat-suspend] button[type=submit]'); await wait(900); await eo.click('[data-modal-confirm]').catch(() => {}); await wait(2800);
  const sa = await seatsOf(P.worker.login); const four = sa.find(a => a.institution === T4.id), fiveSeat = sa.find(a => a.institution === T5.id);
  check('M12', 'Pausing one role acts on that seat only: Four paused, Five untouched, account not suspended', !!four?.suspended && !fiveSeat?.suspended && !(await db.collection('staff_accounts').findOne({ id: P.worker.login })).suspended, JSON.stringify(sa.map(a => [a.institution, !!a.suspended])));
  await go(wp, '/temple'); const stillIn = await wp.evaluate(async () => (await fetch('/v1/session')).status); check('M13', 'The worker\'s live session at Temple Five is not ended', stillIn === 200, stillIn);
  await wp.reload({ waitUntil: 'load' }); await wait(1500); const afterPause = await options(wp); check('M14', 'With one temple left active, the drop-down disappears', afterPause === null, JSON.stringify(afterPause));
  await go(eo, wh); await eo.evaluate(() => document.querySelector('[data-pause-roles] details[open]')?.setAttribute('open', ''));
  await fill(eo, '[data-pause-roles] form[data-form=seat-reinstate] [name=reason]', 'Reviewed and cleared'); await fill(eo, '[data-pause-roles] form[data-form=seat-reinstate] [name=confirm]', P.eo.next);
  await eo.click('[data-pause-roles] form[data-form=seat-reinstate] button[type=submit]'); await wait(2800);
  await wp.reload({ waitUntil: 'load' }); await wait(1500); const afterResume = await options(wp); check('M15', 'Resuming the role brings Temple Four back into the drop-down', Array.isArray(afterResume) && afterResume.length === 2, JSON.stringify(afterResume));
  // 8. identity-level actions on a two-temple person are the DC's, not one temple's EO
  const reset = await post(eo, '/v1/staff/password-reset', { account: P.worker.login, reason: 'Forgot the password', password: 'Marble-Falcon-River-Temp-8810!', confirm: P.eo.next });
  const susp = await post(eo, '/v1/staff/suspend', { account: P.worker.login, reason: 'Urgent review needed', confirm: P.eo.next });
  check('M16', 'A single temple\'s EO cannot reset or suspend the whole identity of a two-temple person', reset.status === 403 && susp.status === 403 && /identity_authority_required/.test(reset.body + susp.body), JSON.stringify([reset, susp]));
  const bad = await post(eo, '/v1/staff/seat-suspend', { account: P.worker.login, assignment: (sa.find(a => a.institution === T5.id)).id, reason: 'Not my temple to pause', confirm: P.eo.next });
  check('M17', 'Temple Four\'s EO cannot pause the worker\'s seat at Temple Five', bad.status === 403, JSON.stringify(bad));
  // 9. TRANSFER / removal during a live session: Four ends the worker's seat; the live session at Four is refused, Five still works, no sign-out
  await go(wp, '/temple'); const optv = await wp.$$eval('[data-temple-switcher] option', os => os.map(o => [o.value, o.textContent])); await wp.select('[data-temple-switcher] select', optv.find(x => /Four/.test(x[1]))[0]); await wait(2800);
  await go(eo, wh); await fill(eo, 'form[data-form=user-remove] [name=confirm]', P.eo.next); await eo.click('form[data-form=user-remove] button[type=submit]'); await wait(900); await eo.click('[data-modal-confirm]').catch(() => {}); await wait(3000);
  const sb = await seatsOf(P.worker.login);
  check('M18', 'Four releases the worker: only the Four seat ends, the Five seat stays', sb.find(a => a.institution === T4.id)?.revoked === true && !sb.find(a => a.institution === T5.id)?.revoked, JSON.stringify(sb.map(a => [a.institution, !!a.revoked])));
  const live = await wp.evaluate(async () => (await fetch('/temple/hundi', { redirect: 'manual' })).status); check('M19', 'The live session working in Four is refused at once after the seat ends', live !== 200, live);
  await wp.goto(base + '/temple', { waitUntil: 'load' }); await wait(1500); const afterRemove = await options(wp); const text = await body(wp);
  check('M20', 'Temple Four disappears from the choices; the person still reaches Temple Five without signing in again', afterRemove === null && (/Synthetic Multi Temple Five/.test(text) || /\/temple/.test(wp.url())), JSON.stringify(afterRemove) + ' ' + wp.url() + ' ' + text.slice(0, 160));
  const idAfter = await db.collection('staff_accounts').countDocuments({ id: P.worker.login }); check('M21', 'Same identity throughout: one account, full history kept (two seats on record)', idAfter === 1 && sb.length === 2, idAfter);
} catch (e) { check('ERR', 'journey crashed', false, e.stack); }
writeFileSync(new URL('../../../../red-team/phase2/journey8-report.json', import.meta.url), JSON.stringify({ pass, fail, log, errors: errs.slice(0, 40) }, null, 1));
console.log(`\n${pass} passed, ${fail} failed`); await client.close(); await b.close(); process.exit(fail ? 1 : 0);
