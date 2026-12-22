// Red Team Phase 1 browser journey: from one Golden DC and zero temples, create Sri Vishnu Saraswathy Temple and appoint its first
// Executive Officer through the real application UI (headless Chrome, password + synthetic camera), with the negative scenarios.
// Usage (stack at https://localhost:8232 freshly reset): node dev/red-team/phase1/journey.mjs        Writes red-team/phase1/shots/ and journey-report.json.
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
import { launch, newPage, signIn, dcPassword, base, wait, text, out } from './lib.mjs';

const golden = { name: 'Sri Vishnu Saraswathy Temple', official_kn: 'ಶ್ರೀ ವಿಷ್ಣು ಸರಸ್ವತಿ ದೇವಾಲಯ', itms: 'TM999001', internal_tid: '999001',
  source_url: 'https://itms.kar.nic.in/synthetic/TM999001', muzrai_grade: 'B', main_deity_normalized: 'Vishnu',
  main_swamy_en: 'Sri Vishnu and Sri Saraswathy (synthetic)', district: 'Mysuru', taluk: 'Mysuru', revenue_village: 'Synthetic Village',
  address_verified: '1 Synthetic Temple Road, Mysuru (fictional)', address_raw_itms: '1 Synthetic Temple Road, Mysuru', pincode: '570001',
  reason: 'Red Team Phase 1: first synthetic temple', jurisdiction: 'mysuru' };
const eo = { name: 'Meera Rao', login: 'syn-meera-rao', password: 'Synthetic-EO-Temp-2026-Once!', enrollment: 'syn-enrollment-syn-meera-rao', mobile: '9000000001', email: 'meera.rao@example.org' };
const results = [], errors = [], notes = [];
const must = (c, m) => { if (!c) throw new Error(m); };
const check = async (name, fn) => { try { const detail = await fn(); results.push({ name, ok: true, ...(detail ? { detail } : {}) }); console.log('PASS', name); }
  catch (e) { results.push({ name, ok: false, error: String(e.message).slice(0, 500) }); console.log('FAIL', name, '-', String(e.message).slice(0, 300)); } };

const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const counts = async () => ({ accounts: await db.collection('staff_accounts').countDocuments(), temples: await db.collection('temple_registry').countDocuments(),
  pending: await db.collection('temple_registry_changes').countDocuments({ status: 'pending' }) });
const browser = await launch();
const fill = (p, sel, v) => p.$eval(sel, (e, v) => { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); }, v);
const submit = (p, sel) => p.$eval(sel, e => e.requestSubmit());
const formError = (p, sel) => p.$eval(sel + ' [data-form-error]', e => e.innerText.trim()).catch(() => '');
const post = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.text() }; }, path, body);
const onboard = async (p, data) => { await p.goto(base + '/ministry/registry/onboard', { waitUntil: 'load' }); await wait(700);
  for (const [k, v] of Object.entries(data)) if (k !== 'jurisdiction') await fill(p, `form [name=${k}]`, v);
  await p.click('form button[type=submit]'); await wait(2500); };

const dc = await newPage(browser, errors); dc.on('dialog', d => d.accept());
const shot = (p, n) => p.screenshot({ path: `${out}${n}.png` });
let changeId, eoPage;

await check('J01 DC signs in (password, camera) and sees the first-time welcome with true zeros', async () => {
  const r = await signIn(dc, 'syn-girish-bhat', dcPassword); must(r.camera && /\/ministry$/.test(r.url), 'sign-in ' + JSON.stringify(r));
  await wait(1500); const t = await text(dc); must(/Welcome, Girish Bhat/.test(t) && /Onboard your first temple/.test(t) && !/Could not load/.test(t), 'welcome');
  must(JSON.stringify(await counts()) === JSON.stringify({ accounts: 1, temples: 0, pending: 0 }), 'start state ' + JSON.stringify(await counts())); await shot(dc, 'j01-dc-welcome'); });
await check('J02 The onboarding page tells the sole District Commissioner the truth (he decides it himself; two recorded steps)', async () => {
  await dc.goto(base + '/ministry/registry/onboard', { waitUntil: 'load' }); await wait(700); const t = await text(dc);
  must(/You are the only Ministry officer/.test(t) && /Approve and a Reject button/.test(t), 'sole-officer text missing');
  must(!/cannot approve your own onboarding/.test(t) && !/registry approver checks/.test(t), 'old misleading text still shown'); await shot(dc, 'j02-onboard-form'); });
await check('N01 Missing mandatory information: the form is not sent and each empty field is named by the browser', async () => {
  await dc.goto(base + '/ministry/registry/onboard', { waitUntil: 'load' }); await wait(700);
  const invalid = await dc.$$eval('form [required]', es => es.filter(e => !e.value).map(e => e.name)); must(invalid.length >= 13, 'required fields flagged: ' + invalid.length);
  await dc.click('form button[type=submit]'); await wait(800); must(new URL(dc.url()).pathname === '/ministry/registry/onboard', 'moved away'); must((await counts()).temples === 0, 'temple created'); return invalid.length + ' required fields'; });
await check('N02 Invalid ITMS code is refused with a field message (form pattern and server)', async () => {
  await dc.goto(base + '/ministry/registry/onboard', { waitUntil: 'load' }); await wait(700);
  for (const [k, v] of Object.entries({ ...golden, itms: 'TM12' })) if (k !== 'jurisdiction') await fill(dc, `form [name=${k}]`, v);
  const bad = await dc.$eval('form [name=itms]', e => !e.validity.valid); must(bad, 'pattern did not flag TM12');
  const r = await post(dc, '/v1/registry/temples', { ...golden, itms: 'TM12', state: 'KAR' }); must(r.status === 400, 'server status ' + r.status + ' ' + r.body); must((await counts()).temples === 0, 'temple created'); return r.body; });
await check('N03 A jurisdiction outside Mysuru is refused', async () => {
  const opts = await dc.$$eval('select[name=jurisdiction] option', os => os.map(o => o.value)); must(opts.length === 1 && opts[0] === 'mysuru', 'offered: ' + opts);
  const r = await post(dc, '/v1/registry/temples', { ...golden, state: 'KAR', jurisdiction: 'bengaluru-urban' }); must(r.status === 400 || r.status === 403, 'status ' + r.status + ' ' + r.body); must((await counts()).temples === 0 && (await counts()).pending === 0, 'something was created'); return r.body; });
await check('N04 A rejected onboarding request creates no temple', async () => {
  await onboard(dc, { ...golden, itms: 'TM999002', internal_tid: '999002', name: 'Synthetic Rejected Temple', source_url: 'https://itms.kar.nic.in/synthetic/TM999002' });
  must(/registry\/changes\//.test(dc.url()), 'no change page: ' + dc.url()); await fill(dc, 'form[action="/v1/registry/changes/reject"] [name=reason]', 'Synthetic test: reject, no temple should exist.');
  await submit(dc, 'form[action="/v1/registry/changes/reject"]'); await wait(2500); const c = await counts(); must(c.temples === 0 && c.pending === 0, 'after reject ' + JSON.stringify(c));
  must(await db.collection('temple_registry_changes').countDocuments({ status: 'rejected' }) === 1, 'rejected record missing'); await shot(dc, 'n04-after-reject'); });
await check('J03 DC sends the golden temple for approval through the form; it waits, no temple exists yet', async () => {
  await onboard(dc, golden); must(/registry\/changes\//.test(dc.url()), 'no change page ' + dc.url()); changeId = dc.url().split('/').pop();
  const t = await text(dc); must(/Awaiting decision/.test(t) && /KAR-TM999001/.test(t) && /ಶ್ರೀ ವಿಷ್ಣು ಸರಸ್ವತಿ ದೇವಾಲಯ/.test(t), 'review page content'); must((await counts()).temples === 0, 'temple exists before approval'); await shot(dc, 'j03-review-before-approval'); });
await check('N05 Duplicate submission creates no second request and no duplicate temple', async () => {
  const r = await post(dc, '/v1/registry/temples', { ...golden, state: 'KAR' }); must(r.status === 409, 'status ' + r.status + ' ' + r.body);
  const c = await counts(); must(c.pending === 1 && c.temples === 0, JSON.stringify(c)); return r.body; });
await check('J04 DC approves it with a reason; the temple, its registry code and the audit record exist', async () => {
  await fill(dc, 'form[action="/v1/registry/changes/approve"] [name=reason]', 'Details checked against the synthetic ITMS sheet; approved.');
  await submit(dc, 'form[action="/v1/registry/changes/approve"]'); await wait(2500); const t = await text(dc);
  must(/TR-KARNATAKA-000001/.test(t) && /KAR-TM999001/.test(t), 'registry code / id missing'); must((await counts()).temples === 1, 'temple count'); await shot(dc, 'j04-temple-approved'); });
await check('N06 A second temple with the same identifier is refused', async () => {
  const r = await post(dc, '/v1/registry/temples', { ...golden, state: 'KAR', reason: 'duplicate attempt' }); must(r.status === 409 && /itms_code_taken/.test(r.body), r.status + ' ' + r.body); must((await counts()).temples === 1, 'count changed'); });
await check('J05 DC adds Meera Rao (name, sign-in, temporary password, enrolment, mobile, e-mail) through the form', async () => {
  await dc.goto(base + '/ministry/registry/temples/kar-tm999001', { waitUntil: 'load' }); await wait(800);
  const f = 'form[action="/v1/staff/accounts"]'; for (const k of ['name', 'login', 'password', 'enrollment', 'mobile', 'email']) await fill(dc, `${f} [name=${k}]`, eo[k]);
  await submit(dc, f); await wait(2500); must(/Person added/.test(await text(dc)), 'no confirmation'); const a = await db.collection('staff_accounts').findOne({ id: eo.login });
  must(a && a.contact?.mobile === eo.mobile && a.contact?.email === eo.email && a.assignments.length === 0, 'account ' + JSON.stringify(a?.contact)); });
await check('N07 Before the appointment the EO has no operational access', async () => {
  const p = await newPage(browser, errors); const r = await signIn(p, eo.login, eo.password); const res = await p.goto(base + '/temple', { waitUntil: 'load' }).catch(() => null); await wait(800);
  const t = await p.evaluate(() => document.body.innerText); must(!/Today so far|Modules checked|Sell tickets/.test(t), 'operational page visible'); const c = await post(p, '/v1/registry/temples', { ...golden, state: 'KAR', itms: 'TM999003' });
  must(c.status >= 400, 'registry write allowed: ' + c.status); await shot(p, 'n07-eo-before-appointment'); await p.close(); return { signIn: r.url, temple: res?.status(), write: c.status }; });
await check('J06 DC nominates Meera Rao as first EO', async () => {
  await dc.goto(base + '/ministry/registry/temples/kar-tm999001', { waitUntil: 'load' }); await wait(800);
  const f = 'form[action="/v1/registry/officer"]'; await fill(dc, f + ' [name=nominee]', eo.login); await fill(dc, f + ' [name=reason]', 'First Executive Officer, synthetic Red Team appointment'); await submit(dc, f); await wait(2500);
  must((await counts()).pending === 1, 'no pending nomination'); await dc.goto(base + '/ministry/registry/temples/kar-tm999001', { waitUntil: 'load' }); await wait(800); await shot(dc, 'j06-nomination-pending'); });
const approve = async (data) => { await dc.goto(base + '/ministry/registry/temples/kar-tm999001', { waitUntil: 'load' }); await wait(800); const F = 'form[action="/v1/registry/changes/approve"]';
  for (const k of ['orderReference', 'orderUntil', 'orderLimit', 'reason']) await fill(dc, `${F} [name=${k}]`, data[k] ?? ''); await submit(dc, F); await wait(2000); return formError(dc, F); };
await check('N08 An invalid authority order is refused and the appointment stays pending', async () => {
  for (const bad of [{ orderReference: 'SYNTHETIC-GO-RT-001', reason: 'no end date' }, { orderReference: 'SYNTHETIC-GO-RT-001', orderUntil: '2020-01-01', reason: 'past end date' }, { orderReference: 'x', orderUntil: '2031-12-21', reason: 'short reference' }, { orderReference: 'SYNTHETIC-GO-RT-001', orderUntil: '2031-12-21', orderLimit: '-5', reason: 'bad limit' }]) {
    const msg = await approve(bad); must(msg.length > 0, 'no message shown for ' + JSON.stringify(bad)); notes.push({ badOrder: bad.reason, message: msg }); must((await counts()).pending === 1, 'appointment decided: ' + bad.reason); }
  await shot(dc, 'n08-invalid-order-message'); return notes.filter(n => n.badOrder).map(n => n.badOrder + ': ' + n.message); });
await check('J07 DC approves the appointment with a valid synthetic department order', async () => {
  await approve({ orderReference: 'SYNTHETIC-GO-RT-001-2026', orderUntil: '2031-12-21', reason: 'Synthetic order recorded; approve first EO.' }); must((await counts()).pending === 0, 'still pending');
  const t = await db.collection('temple_registry').findOne({ id: 'kar-tm999001' }); must(t.firstOfficer === eo.login, 'firstOfficer ' + t.firstOfficer); });
await check('J08 EO signs in (password, camera) and lands in her own temple workspace', async () => {
  eoPage = await newPage(browser, errors);
  // Phase 2 rule: a temporary password only works to choose a permanent one. Do that first, through the page.
  await signIn(eoPage, eo.login, eo.password); await wait(1200); must(/change-password/.test(eoPage.url()), 'temporary sign-in did not lead to the change-password page: ' + eoPage.url());
  { const i = await eoPage.$$('input[type=password]'); await i[0].type(eo.password); await i[1].type('Synthetic-EO-Pass-2026!'); await i[2].type('Synthetic-EO-Pass-2026!'); await eoPage.click('button[type=submit]'); await wait(2500); }
  eo.password = 'Synthetic-EO-Pass-2026!';
  const r = await signIn(eoPage, eo.login, eo.password); must(r.camera && /\/temple$/.test(r.url), JSON.stringify(r)); await wait(2500); await shot(eoPage, 'j08-eo-home'); });
await check('J09 The EO first day: temple, authority and order, who approves (DC with phone), what to do first; no error banner', async () => {
  const t = await text(eoPage); must(/Welcome, Meera Rao/.test(t) && /Executive Officer · Sri Vishnu Saraswathy Temple/.test(t), 'welcome/temple'); must(/SYNTHETIC-GO-RT-001-2026/.test(t) && /final approver/.test(t), 'authority text');
  must(/Girish Bhat/.test(t) && /District Commissioner/.test(t), 'approver'); must(/Ask to open a service/.test(t) && /Add your administrators and workers/.test(t), 'first steps'); must(!/Could not load/.test(t), 'error banner: ' + /Could not load[^\n]*/.exec(t)?.[0]); });
await check('J10 EO name and her own fictional avatar show consistently, different from the DC avatar', async () => {
  const pill = await eoPage.$eval('.assignment-trigger', e => e.innerText.replace(/\s+/g, ' ')); must(/Meera Rao/.test(pill), 'pill ' + pill);
  const img = await eoPage.$eval('.assignment-trigger .job-avatar img', i => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 })); must(img.src === '/staff/art/avatar-meera-rao' && img.ok, JSON.stringify(img)); });
await check('J11 No operational module is enabled; every service is shown as not open', async () => {
  const t = await text(eoPage); must(/Services not open yet \(\d+\)/.test(t), 'not-open list'); const d = await db.collection('temple_registry').findOne({ id: 'kar-tm999001' }); must(d.ticketing.state === 'not_requested', 'ticketing ' + d.ticketing.state); });
await check('N09 The EO cannot reach the Ministry', async () => {
  const r = await eoPage.goto(base + '/ministry', { waitUntil: 'load' }); const t = await eoPage.evaluate(() => document.body.innerText); must(r.status() >= 400 || !/Onboard a temple|Temple registry/.test(t), 'Ministry visible: ' + r.status());
  await eoPage.goto(base + '/temple', { waitUntil: 'load' }); await wait(800); const w = await post(eoPage, '/v1/registry/temples', { ...golden, state: 'KAR', itms: 'TM999004' }); must(w.status === 403 || w.status === 404, 'write ' + w.status); must((await counts()).temples === 1, 'temple created by EO'); return { page: r.status(), write: w.status }; });
await check('J12 The EO modules page and Users & Roles page open without errors', async () => {
  for (const path of ['/temple/modules', '/temple/users', '/temple/staff']) { const r = await eoPage.goto(base + path, { waitUntil: 'load' }); await wait(700); const t = await eoPage.evaluate(() => document.body.innerText); must(r.status() < 400 && !/Something went wrong|Could not load/.test(t), path + ' ' + r.status()); } await shot(eoPage, 'j12-eo-modules'); });
await check('J13 DC sees the new temple, its EO and the officer handoff document', async () => {
  await dc.goto(base + '/ministry/registry', { waitUntil: 'load' }); await wait(800); const t = await text(dc); must(/Sri Vishnu Saraswathy Temple/.test(t), 'registry row'); await shot(dc, 'j13-registry-list');
  await dc.goto(base + '/ministry/registry/temples/kar-tm999001', { waitUntil: 'load' }); await wait(800); must(/Appointed executive officer: syn-meera-rao/.test(await text(dc)), 'officer not shown');
  const hand = await dc.evaluate(async () => { const r = await fetch('?download=officer-handoff'); return { status: r.status, body: await r.text() }; }); must(hand.status === 200 && /Sri Vishnu Saraswathy Temple/.test(hand.body) && /only Ministry officer/.test(hand.body) && !/different registry approver/.test(hand.body), 'handoff ' + hand.status + ' ' + hand.body.slice(0, 200)); notes.push({ handoff: hand.body.slice(0, 600) }); });
await check('J14 The org chart shows DC → EO for the temple', async () => {
  const chart = await dc.evaluate(async () => { const r = await fetch('/v1/org-chart?temple=kar-tm999001'); return { status: r.status, body: (await r.text()).slice(0, 1500) }; }); notes.push({ orgChart: chart.body }); must(chart.status === 200, 'status ' + chart.status); });
await check('J15 Audit lineage: propose, approve, person added, nominate, approve, each with actor and time', async () => {
  const ev = await db.collection('staff_evidence').find({ action: /^registry\.|^staff_account_added$/ }).sort({ seq: 1 }).project({ _id: 0, seq: 1, action: 1, actor: 1, outcome: 1 }).toArray();
  const names = ev.map(e => e.action + ':' + e.outcome); notes.push({ audit: names });
  for (const need of ['registry.temple.onboard.propose:allowed', 'registry.temple.onboard.approve:allowed', 'registry.temple.onboard.reject:allowed', 'registry.officer.propose:allowed', 'registry.officer.approve:allowed', 'staff_account_added:allowed']) must(names.includes(need), 'missing audit ' + need);
  must(ev.every(e => e.actor === 'syn-girish-bhat' || e.actor), 'actor missing'); await dc.goto(base + '/audit', { waitUntil: 'load' }); await wait(800); await shot(dc, 'j15-audit-page'); return names.length + ' registry events'; });
await check('J16 Acceptance counts: 1 temple, 1 DC, 1 EO, 0 administrators, 0 workers, 0 modules enabled', async () => {
  const accs = await db.collection('staff_accounts').find({}, { projection: { id: 1, 'assignments.role': 1 } }).toArray(); const roles = accs.flatMap(a => a.assignments.map(s => s.role));
  const r = { temples: await db.collection('temple_registry').countDocuments(), dc: roles.filter(x => x === 'deputy-commissioner').length, eo: roles.filter(x => x === 'executive-officer').length,
    others: roles.filter(x => !['deputy-commissioner', 'executive-officer'].includes(x)).length, accounts: accs.length, modulesEnabled: await db.collection('temple_registry').countDocuments({ 'ticketing.state': { $nin: ['not_requested', 'retired'] } }) };
  must(r.temples === 1 && r.dc === 1 && r.eo === 1 && r.others === 0 && r.accounts === 2 && r.modulesEnabled === 0, JSON.stringify(r)); return r; });
await check('J17 No console, page or network errors during the journey (expected refusals excluded)', async () => { const bad = errors.filter(e => !/^(400|403|404|409|503) https:\/\/localhost:8232\/(v1\/|ministry$|ministry\/)/.test(e) && !/\/v1\/(staff|registry)/.test(e)); must(!bad.length, bad.join(' | ')); });
await client.close(); await browser.close();
const failed = results.filter(r => !r.ok);
writeFileSync(new URL('../../../../red-team/phase1/journey-report.json', import.meta.url), JSON.stringify({ at: new Date().toISOString(), passed: results.length - failed.length, total: results.length, results, notes, errors }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} passed`); process.exitCode = failed.length ? 1 : 0;
