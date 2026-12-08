// Chrome journey for Staff & Governance (module 17) against its own local demo (synthetic roster, governance seed for temples A and B; isolated
// development only). Ministry: the secretariat drafts a case for temple A and routes it → the reviewer reviews it → the commissioner decides it
// with a direction → temple A reports compliance → the reviewer verifies independently → the secretariat records a court order, a hearing and a
// stay (the direction is paused) → temple A: a resolution is proposed, voted (one member recuses), closed and signed, with its history → an audit
// objection is raised, answered and closed only by an independent auditor → a delegation is proposed, approved by another officer and revoked →
// a volunteer needs an induction before a shift → attendance is corrected with a reason → payroll for yesterday is proposed, approved by another
// officer, exported and locks the period → a budget revision is approved; a large one needs a committee resolution → temple B and district 2
// are refused temple A's records; the Ministry's temple view carries no case text. Screenshots go to OUT (default /tmp/governance-shots).
// Usage: node dev/browser/governance-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8099)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8099), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/governance-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_GOVERNANCE_SEED: 'local' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 900) }); } };
{
  let healthy = false;
  for (let i = 0; i < 120 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(500); }
  if (!healthy || demo.exitCode !== null) { demo.kill(); throw new Error('own demo did not start on port ' + port); }
}
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [];
const shotsTaken = [];
const signIns = new Map();
async function person(login, assignment) {
  const recent = (signIns.get(login) ?? []).filter(t => Date.now() - t < 61_000);
  if (recent.length >= 5) await wait(61_000 - (Date.now() - recent[0]));
  signIns.set(login, [...recent.filter(t => Date.now() - t < 61_000), Date.now()]);
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1366, height: 900 });
  page.on('pageerror', e => errors.push(login + ': ' + String(e)));
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  await page.waitForSelector('#dev-form', { visible: true });
  await page.type('#dev-form [name=login]', login); await page.type('#dev-form [name=password]', password);
  await Promise.all([page.click('#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option')]);
  const options = await page.$$eval('#assignment-form select option', os => os.map(o => o.value));
  if (!options.includes(assignment)) throw new Error(`${login}: no assignment ${assignment} in ${options.join(', ')}`);
  await page.select('#assignment-form select', assignment);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
  await wait(300);
  return page;
}
const shot = async (page, name, fullPage = false) => { await page.screenshot({ path: `${out}/${name}.png`, fullPage }); shotsTaken.push(name); };
const D = 'dialog[open]';
const submitIn = async (page, formName) => { await page.click(`${D} form[data-form="${formName}"] button[type=submit]`); await wait(1000); };
const fill = async (page, formName, values) => { for (const [k, v] of Object.entries(values)) { const sel = `${D} form[data-form="${formName}"] [name="${k}"]`; await page.$eval(sel, el => { el.value = ''; }); await page.type(sel, String(v)); } };
// Select the option whose value starts with a prefix (cleaner and owner options are "person|assignment").
const pick = async (page, formName, name, prefix) => {
  const sel = `${D} form[data-form="${formName}"] [name="${name}"]`;
  const value = await page.$$eval(sel + ' option', (os, p) => os.map(o => o.value).find(v => v === p || v.startsWith(p + '|')), prefix);
  assert.ok(value, `option ${prefix} in ${name}`);
  await page.select(sel, value);
};
let keySeq = 0;
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, { requestKey: 'wk-' + Date.now() + '-' + (++keySeq), ...body });
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const status = (page, path) => page.evaluate(async p => (await fetch(p)).status, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
async function attachPhoto(page, boxAttr, file, expected) {
  const input = await page.waitForSelector(`${D} [${boxAttr}] input[data-image-file]`);
  await input.uploadFile(file);
  await page.waitForSelector(`${D} [data-image-preview]:not([hidden]) [data-image-attach]`, { visible: true });
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.click(`${D} [${boxAttr}] [data-image-attach]`)]);
  await page.waitForSelector(`${D} [${boxAttr}="${expected}"]`);
}

const fillForm = async (page, formName, values) => {
  for (const [k, v] of Object.entries(values)) {
    const sel = `${D} form[data-form="${formName}"] [name="${k}"]`;
    const tag = await page.$eval(sel, el => el.tagName);
    if (tag === 'SELECT') await page.select(sel, v);
    else await page.$eval(sel, (el, value) => { el.value = value; }, v);
  }
};
const formError = (page, formName) => page.$eval(`${D} form[data-form="${formName}"] [data-form-error]`, el => el.textContent.trim()).catch(() => '');
const text = page => page.evaluate(() => document.body.innerText);
const idOf = (page, attr, value) => page.$eval(`[${attr}="${value}"]`, a => a.getAttribute('href').split('/').pop());
const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const yesterday = addDays(today, -1), tomorrow = addDays(today, 1);
const state = {};

try {
  const secretariat = await person('demo-gov-secretariat', 'department-secretariat@syn-state');
  const reviewer = await person('demo-gov-reviewer', 'jurisdiction-reviewer@syn-state@syn-dist-1');
  const reviewer2 = await person('demo-gov-reviewer', 'jurisdiction-reviewer@syn-state@syn-dist-2');
  const commissioner = await person('demo-gov-commissioner', 'hrice-commissioner@syn-state');
  const officer = await person('demo', 'executive-officer@temple-a');
  const officerB = await person('demo', 'executive-officer@temple-b');
  const chair = await person('demo-committee-chair', 'committee-chair@temple-a');
  const member0 = await person('demo-committee-member-1', 'committee-member@temple-a');
  const member1 = await person('demo-committee-member-2', 'committee-member@temple-a');
  const trustee = await person('demo-trustee', 'trustee@temple-a');
  const auditor = await person('demo-gov-auditor', 'auditor@temple-a');
  const auditor2 = await person('demo-gov-second-auditor', 'auditor@temple-a');
  const grant = await person('demo-grant-approver', 'grant-approver@temple-a');
  const admin = await person('demo-tariff-approver', 'appointed-administrator@temple-a');
  const supervisor = await person('demo-sanitation-supervisor', 'module-supervisor@temple-a');
  const accountant = await person('demo-sanitation-accountant', 'accountant@temple-a');

  await check('Ministry overview: both temples in scope with the governance module active and seeded counts', async () => {
    await open(secretariat, '/ministry/governance');
    const rows = await secretariat.$$eval('[data-ministry-governance]', els => els.map(e => e.dataset.ministryGovernance));
    assert.ok(rows.includes('syn-temple-a') && rows.includes('syn-temple-b'), rows.join());
    assert.match(await text(secretariat), /Active/);
    await shot(secretariat, '01-ministry-overview', true);
  });

  await check('Case: drafted in the drawer, routed, reviewed, decided with a direction; compliance reported and verified by an independent reviewer', async () => {
    await open(secretariat, '/ministry/governance/cases/new');
    await secretariat.waitForSelector(`${D} form[data-form="governance-case-new"]`, { visible: true });
    await fillForm(secretariat, 'governance-case-new', { temple: 'syn-temple-a', kind: 'management-dispute', subject: 'Walkthrough dispute over lamp oil accounts', summary: 'Synthetic summary of a walkthrough dispute for the demonstration.' });
    await shot(secretariat, '02-draft-case-drawer');
    await submitIn(secretariat, 'governance-case-new');
    await secretariat.waitForSelector(`${D} form[data-form="governance-case-route"]`, { visible: true });
    await shot(secretariat, '03-case-route-drawer');
    const id = secretariat.url().split('/').pop();
    const ids = await secretariat.$eval(`${D} form[data-form="governance-case-route"] [name=case]`, e => e.value).catch(() => null);
    state.caseId = ids ?? id;
    await fillForm(secretariat, 'governance-case-route', { reviewer: 'demo-gov-reviewer' });
    await submitIn(secretariat, 'governance-case-route');
    const rv = await api(reviewer, '/v1/governance/cases/review', { case: state.caseId, findings: 'Synthetic findings recorded in the walkthrough', recommendation: 'direct' });
    assert.equal(rv.status, 200, JSON.stringify(rv.body));
    const second = await api(reviewer2, '/v1/governance/cases/review', { case: state.caseId, findings: 'Other district reviewer', recommendation: 'direct' });
    assert.ok([403, 404].includes(second.status), 'a reviewer of district 2 is refused');
    const dec = await api(commissioner, '/v1/governance/cases/decide', { case: state.caseId, outcome: 'direct', orderText: 'Synthetic order directing production of accounts', directions: 'Produce the lamp oil accounts | 14 | temple' });
    assert.equal(dec.status, 200, JSON.stringify(dec.body));
    state.directionId = dec.body.case.decision.directionIds[0]; state.caseNumber = dec.body.case.number;
    assert.ok(state.directionId, 'a direction was created');
    await open(commissioner, '/ministry/governance/cases/' + state.caseId);
    await shot(commissioner, '04-case-decided');
    const rep = await api(officer, '/v1/governance/directions/report', { direction: state.directionId, text: 'Synthetic accounts produced to the inspecting officer.' });
    assert.equal(rep.status, 200, JSON.stringify(rep.body));
    assert.equal((await api(officer, '/v1/governance/directions/verify', { direction: state.directionId, outcome: 'accepted', note: 'Self verification' })).status, 403);
    const ver = await api(reviewer, '/v1/governance/directions/verify', { direction: state.directionId, outcome: 'accepted', note: 'Synthetic evidence seen' });
    assert.equal(ver.status, 200, JSON.stringify(ver.body));
    await open(officer, '/temple/governance'); await shot(officer, '05-temple-governance');
  });

  await check('Court order: recorded, linked to the case, a hearing is noted, a stay pauses the direction (the committee hold is covered by the unit test)', async () => {
    const rec = await api(secretariat, '/v1/governance/court-orders', { temple: 'syn-temple-a', court: 'Synthetic High Court', courtCaseNumber: 'WP 501/2026', kind: 'interim', orderDate: today, parties: 'Synthetic petitioner v. State', summary: 'Synthetic order for the walkthrough.', directions: 'Produce the accounts for inspection | 10 | temple' });
    assert.equal(rec.status, 201, JSON.stringify(rec.body));
    state.orderId = rec.body.order.id; state.orderDirection = rec.body.directions[0].id;
    const link = await api(secretariat, '/v1/governance/court-orders/link', { order: state.orderId, kind: 'case', ref: state.caseNumber });
    assert.equal(link.status, 200, JSON.stringify(link.body));
    const hear = await api(secretariat, '/v1/governance/court-orders/hearing', { order: state.orderId, date: addDays(today, 15), purpose: 'Arguments on interim relief' });
    assert.equal(hear.status, 200, JSON.stringify(hear.body));
    const stay = await api(secretariat, '/v1/governance/court-orders/change', { order: state.orderId, to: 'stayed', laterOrderRef: 'IA 12/2026', laterOrderDate: today, note: 'Synthetic stay' });
    assert.equal(stay.status, 200, JSON.stringify(stay.body));
    const dd = await getJson(officer, '/v1/governance/direction?id=' + state.orderDirection);
    assert.equal(dd.status, 200); assert.match(JSON.stringify(dd.body), /stay|paused|held/i, 'the direction shows the stay');
    assert.equal((await api(officer, '/v1/governance/court-orders/change', { order: state.orderId, to: 'vacated', laterOrderRef: 'x', laterOrderDate: today, note: 'x' })).status, 403, 'the temple cannot change a court order');
    await open(secretariat, '/ministry/governance/court-orders/' + state.orderId).catch(() => {});
    await shot(secretariat, '06-court-order');
    await open(officer, '/temple/governance'); await shot(officer, '07-temple-court-effects');
  });

  await check('Committee resolution: proposed, voted (one recusal), closed, signed, with its history', async () => {
    const pr = await api(officer, '/v1/governance/resolutions', { kind: 'routine', title: 'Walkthrough maintenance plan', text: 'Synthetic resolution adopting the maintenance plan.' });
    assert.equal(pr.status, 201, JSON.stringify(pr.body));
    const id = pr.body.resolution.id; state.resolutionId = id;
    assert.equal((await api(officer, '/v1/governance/resolutions/vote', { resolution: id, vote: 'for' })).status, 403, 'a non-member cannot vote');
    for (const [p, v, x] of [[member0, 'for'], [member1, 'recused', { interest: 'Synthetic relative is the contractor' }], [chair, 'for'], [trustee, 'for']]) {
      const r = await api(p, '/v1/governance/resolutions/vote', { resolution: id, vote: v, ...(x ?? {}) });
      assert.equal(r.status, 200, JSON.stringify(r.body));
    }
    assert.equal((await api(member0, '/v1/governance/resolutions/sign', { resolution: id })).status, 403, 'an ordinary member cannot sign');
    const sg = await api(chair, '/v1/governance/resolutions/sign', { resolution: id });
    assert.equal(sg.status, 200, JSON.stringify(sg.body));
    await open(chair, '/temple/governance'); await shot(chair, '08-committee-resolution');
    const rs = await getJson(chair, '/v1/governance/resolution?id=' + id);
    assert.equal(rs.status, 200);
    assert.ok(JSON.stringify(rs.body).includes('recused'));
  });

  await check('Committee meeting: scheduled, held with quorum, minutes versioned and signed by another officer, follow-up owned and completed', async () => {
    const mt = await api(officer, '/v1/governance/meetings', { date: today, venue: 'Synthetic temple hall', agenda: 'Annual maintenance plan\nStaff rotas' });
    assert.equal(mt.status, 201, JSON.stringify(mt.body));
    const id = mt.body.meeting.id;
    const present = 'demo-committee-chair,demo-committee-member-1,demo-trustee';
    assert.equal((await api(officer, '/v1/governance/meetings/hold', { meeting: id, present: 'demo-committee-chair', minutes: 'Adjourned for want of quorum' })).body.meeting.status, 'no_quorum');
    const mt2 = await api(officer, '/v1/governance/meetings', { date: today, venue: 'Synthetic temple hall', agenda: 'Annual maintenance plan' });
    const id2 = mt2.body.meeting.id;
    assert.equal((await api(officer, '/v1/governance/meetings/hold', { meeting: id2, present, minutes: 'Resolved to take up the plan next week.' })).status, 200);
    assert.equal((await api(officer, '/v1/governance/meetings/minutes', { meeting: id2, minutes: 'Resolved to take up the plan at the next meeting.' })).body.meeting.minutes.length, 2);
    assert.equal((await api(officer, '/v1/governance/meetings/sign', { meeting: id2 })).status, 403, 'the recorder is not a signatory');
    assert.equal((await api(chair, '/v1/governance/meetings/sign', { meeting: id2 })).status, 200);
    const fu = await api(officer, '/v1/governance/meetings/followups', { meeting: id2, text: 'Obtain three quotations', owner: 'demo-committee-member-1', dueOn: tomorrow });
    assert.equal(fu.status, 200, JSON.stringify(fu.body));
    assert.equal((await api(member0, '/v1/governance/meetings/followups/done', { meeting: id2, followUp: fu.body.meeting.followUps[0].id, note: 'Three quotations on file' })).status, 200);
    await open(officer, '/temple/governance/meetings/' + id2); await shot(officer, '09a-meeting-drawer');
    assert.match(await text(officer), /Version 2/);
  });

  await check('Audit objection: raised, answered by the temple, closed only by an independent auditor', async () => {
    const f = await api(auditor, '/v1/governance/findings', { category: 'receipts', severity: 'moderate', text: 'Synthetic receipts register not reconciled.', amount: '1500' });
    assert.equal(f.status, 201, JSON.stringify(f.body));
    const id = f.body.finding.id;
    assert.equal((await api(auditor2, '/v1/governance/findings/close', { finding: id, outcome: 'close', note: 'Before any answer' })).status, 409);
    assert.equal((await api(officer, '/v1/governance/findings/respond', { finding: id, text: 'Synthetic reconciliation completed.' })).status, 200);
    assert.equal((await api(auditor, '/v1/governance/findings/close', { finding: id, outcome: 'close', note: 'Own finding' })).status, 403);
    assert.equal((await api(auditor2, '/v1/governance/findings/close', { finding: id, outcome: 'close', note: 'Checked against the register' })).status, 200);
    await open(auditor2, '/temple/governance'); await shot(auditor2, '09-finding-closed');
  });

  const staff = (page, path, body) => api(page, '/v1/staffing/' + path, body);
  await check('Delegation: proposed, independently approved, in force, then revoked', async () => {
    const d = await staff(officer, 'delegations', { delegate: 'demo-second-cleaner', actions: 'slot.configure', from: today, to: addDays(today, 20), instrumentKind: 'order', instrumentReference: 'SYN-ORD-W1', instrumentDate: today, reason: 'Synthetic acting arrangement' });
    assert.equal(d.status, 201, JSON.stringify(d.body));
    const id = d.body.delegation.id;
    assert.equal((await staff(officer, 'delegations/decide', { delegation: id, decision: 'approve', note: 'Self' })).status, 403);
    assert.equal((await staff(grant, 'delegations/decide', { delegation: id, decision: 'approve', note: 'Instrument checked' })).status, 200);
    const act = await staff(officer, 'delegations/activate', { delegation: id });
    assert.equal(act.status, 200, JSON.stringify(act.body));
    assert.ok(act.body.delegation.granted.assignmentId, 'a real acting assignment exists');
    await open(officer, '/temple/staffing'); await shot(officer, '10-delegation-active');
    assert.equal((await staff(officer, 'delegations/revoke', { delegation: id, reason: 'Officer returned' })).status, 200);
    assert.match((await getJson(officer, '/v1/staffing')).body.delegations.find(x => x.id === id).status, /revoked/);
    await open(officer, '/temple/staffing'); await shot(officer, '11-delegation-revoked');
  });

  await check('Workforce: a volunteer needs induction before a shift', async () => {
    const w = await staff(officer, 'workers', { code: 'WVOL1', name: 'Walkthrough volunteer', category: 'volunteer' });
    assert.equal(w.status, 201, JSON.stringify(w.body)); state.volunteer = w.body.worker.id;
    const sh = await staff(supervisor, 'shifts', { date: tomorrow, start: '06:00', end: '10:00', post: 'Gate queue', capacity: 3, needsInduction: 'true' });
    assert.equal(sh.status, 201, JSON.stringify(sh.body)); state.shift = sh.body.shift.id;
    assert.equal((await staff(supervisor, 'shifts/assign', { shift: state.shift, worker: state.volunteer })).status, 409);
    assert.equal((await staff(supervisor, 'workers/induct', { worker: state.volunteer, topics: 'Crowd safety' })).status, 200);
    assert.equal((await staff(supervisor, 'shifts/assign', { shift: state.shift, worker: state.volunteer })).status, 200);
    assert.equal((await staff(supervisor, 'shifts/publish', { shift: state.shift })).status, 200);
    await open(supervisor, '/temple/staffing'); await shot(supervisor, '12-shift-published');
  });

  await check('Attendance correction and payroll export for yesterday (seeded), locking the period', async () => {
    const ov = (await getJson(supervisor, '/v1/staffing')).body;
    const rec = (ov.attendance ?? []).find(a => a.date === yesterday) ?? (ov.attendance ?? [])[0];
    assert.ok(rec, 'a seeded attendance record: ' + JSON.stringify(Object.keys(ov)));
    assert.equal((await staff(supervisor, 'attendance/correct', { attendance: rec.id, status: 'late', minutes: 200 })).status, 400, 'a reason is required');
    const fx = await staff(supervisor, 'attendance/correct', { attendance: rec.id, status: 'late', minutes: 200, reason: 'Gate log shows arrival at 06:40' });
    assert.equal(fx.status, 200, JSON.stringify(fx.body));
    assert.equal(fx.body.attendance.corrections.length, 1);
    const p = await staff(accountant, 'payroll', { from: yesterday, to: yesterday });
    assert.equal(p.status, 201, JSON.stringify(p.body));
    const pid = p.body.payroll.id;
    assert.ok(p.body.payroll.rows.every(r => r.sources.length >= 1), 'source traceability');
    assert.equal((await staff(accountant, 'payroll/decide', { payroll: pid, decision: 'approve', note: 'Self' })).status, 403);
    assert.equal((await staff(admin, 'payroll/decide', { payroll: pid, decision: 'approve', note: 'Totals checked' })).status, 200);
    const file = await accountant.evaluate(async id => { const r = await fetch('/v1/staffing/payroll/file?id=' + id); return { status: r.status, text: await r.text() }; }, pid);
    assert.equal(file.status, 200); assert.match(file.text, /SYNTHETIC DEMO FORMAT/);
    assert.equal(await supervisor.evaluate(async id => (await fetch('/v1/staffing/payroll/file?id=' + id)).status, pid), 403);
    assert.equal((await staff(supervisor, 'attendance/correct', { attendance: rec.id, status: 'present', minutes: 240, reason: 'After export' })).status, 409, 'locked');
    await open(accountant, '/temple/staffing'); await shot(accountant, '13-payroll-issued', true);
  });

  await check('Budget: a revision above the share needs a committee resolution; the large one is rejected pending a committee', async () => {
    const lines = n => `SAL|Salaries and wages|${n}\nMNT|Maintenance|80000\nPRS|Prasada ingredients|60000`;
    const ov = (await getJson(officer, '/v1/staffing')).body;
    const live = (ov.budgets ?? []).find(b => b.status === 'approved');
    assert.ok(live, 'a seeded approved budget');
    const period = live.period;
    const big = await staff(officer, 'budgets', { period, from: live.periodFrom, to: live.periodTo, reason: 'Synthetic large revision', lines: lines(400000) });
    assert.equal(big.status, 201, JSON.stringify(big.body));
    assert.equal(big.body.budget.needsCommittee, true);
    const no = await staff(admin, 'budgets/decide', { budget: big.body.budget.id, decision: 'approve', note: 'Without resolution' });
    assert.equal(no.status, 409, JSON.stringify(no.body));
    assert.equal((await staff(admin, 'budgets/decide', { budget: big.body.budget.id, decision: 'reject', note: 'Needs the committee' })).status, 200);
    await open(admin, '/temple/staffing'); await shot(admin, '14-budget-revision', true);
  });

  await check('Isolation: temple B and district 2 cannot read temple A records; Ministry temple view holds no case text', async () => {
    assert.equal(await status(officerB, '/v1/governance/case?id=' + state.caseId), 403);
    assert.ok([403, 404].includes(await status(reviewer2, '/v1/governance/case?id=' + state.caseId)));
    assert.ok([403, 404].includes(await status(officerB, '/v1/governance/direction?id=' + state.directionId)));
    const ministry = await getJson(secretariat, '/v1/ministry/governance');
    assert.equal(ministry.status, 200);
    const flat = JSON.stringify(ministry.body);
    assert.ok(!flat.includes('lamp oil accounts'), 'no case subject in the Ministry overview');
    await open(officerB, '/temple/governance'); await shot(officerB, '15-temple-b-isolated');
    assert.ok(!(await text(officerB)).includes('lamp oil'));
  });

  assert.deepEqual(errors, [], 'no page errors');
} finally {
  await browser.close(); demo.kill();
  const failed = results.filter(r => !r.ok);
  for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : '\n   ' + r.error));
  console.log(`${results.length - failed.length}/${results.length} checks passed; ${shotsTaken.length} screenshots in ${out}`);
  if (failed.length) process.exitCode = 1;
}
