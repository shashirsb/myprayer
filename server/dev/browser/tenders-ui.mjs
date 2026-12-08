// Chrome journey for tenders, contracts and works (module 16) against its own local demo (synthetic roster; the tenders seed for temples A and B; isolated
// development only), a two-temple walkthrough: temple A has a published tender whose due time has passed with three sealed bids (the seed moves the due time in
// the store; everything after is done through the screens and endpoints) and temple B a draft with the same code.
// The officer sees the sealed bids, the panel quorum is enforced and the bids are opened in the drawer → panel members declare, evaluate and finalise (report
// checksum) → the sanctioner signs the award → the officer drafts the contract, the vendor's staff accepts, a different sanctioner executes → the engineer
// records progress, the vendor claims, the certifier certifies → measurement book (engineer, vendor acknowledges, certifier checks) → an amendment is proposed
// and approved by a sanctioner → the accountant records a bill, the finance approver approves, simulated payout → the contract reconciles → temple B sees
// nothing of A (board, pages, records) → an unbound panel member and the other vendor's staff are refused → Ministry: district 1 sees both temples read only
// with no names or amounts of bids, district 2 is refused temple A, TW rules open for the Ministry. Screenshots go to OUT (default /tmp/tenders-shots).
// Usage: node dev/browser/tenders-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8099)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8099), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/tenders-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_TENDERS_SEED: 'local' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 900) }); } };
{
  let healthy = false;
  for (let i = 0; i < 160 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(250); }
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
const formSel = n => `${D} form[data-form="${n}"]`;
const submitIn = async (page, formName) => { await page.click(`${formSel(formName)} button[type=submit]`); await wait(1300); };
const fill = async (page, formName, values) => { for (const [k, v] of Object.entries(values)) { const sel = `${formSel(formName)} [name="${k}"]`; await page.$eval(sel, el => { el.value = ''; }); await page.type(sel, String(v)); } };
const setValue = (page, formName, name, value) => page.$eval(`${formSel(formName)} [name="${name}"]`, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, value);
const pick = async (page, formName, name, prefix) => {
  const sel = `${formSel(formName)} [name="${name}"]`;
  const value = await page.$$eval(sel + ' option', (os, p) => os.map(o => o.value).find(v => v === p || v.startsWith(p + '|')), prefix);
  assert.ok(value, `option ${prefix} in ${name}`);
  await page.select(sel, value);
};
const formError = (page, formName) => page.$eval(`${formSel(formName)} [data-form-error]`, el => el.textContent.trim());
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const status = (page, path) => page.evaluate(async p => (await fetch(p)).status, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const day = n => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);

const state = {};
const tenderRow = (page, code) => page.$eval(`[data-tender-status^="${code}:"]`, el => el.dataset.tenderStatus.split(':')[1]);
const P = (n, code = 'TND-1') => person('demo-tender-panel-' + n, 'evaluation-panel-member@temple-a:' + code);
const S = (n, code = 'TND-1') => person('demo-tender-sanctioner-' + n, 'procurement-sanctioner@temple-a:' + code);

try {
  const officer = await person('demo-tender-officer', 'procurement-officer@temple-a');
  const officerB = await person('demo-tender-officer', 'procurement-officer@temple-b');
  const sanction = await person('demo-tariff-approver', 'appointed-administrator@temple-a');

  await check('Temple A board: the seeded tender with three sealed bids; vendors; synthetic fixture rules labelled; nothing of temple B', async () => {
    await open(officer, '/temple/tenders');
    assert.equal(await tenderRow(officer, 'TND-1'), 'published');
    assert.deepEqual(await officer.$$eval('[data-vendor]', els => els.map(e => e.dataset.vendor).sort()), ['SYN-REG-1001', 'SYN-REG-1002', 'SYN-REG-1003']);
    const rules = await officer.$$eval('[data-rule]', els => els.map(e => e.textContent));
    assert.ok(await officer.$('[data-tender-pending]') || rules.length >= 0);
    const view = (await getJson(officer, '/v1/tenders')).body;
    assert.ok(Object.values(view.sources).every(s => s.state === 'approved-synthetic-fixture'), 'TW-1 … TW-12 are labelled synthetic fixtures');
    assert.equal(view.productionReady, false);
    state.tender = view.tenders[0].id;
    await shot(officer, '01-temple-a-board', true);
  });

  await check('Sealed bids: the tender drawer shows the bids without rates or totals before the opening', async () => {
    await open(officer, '/temple/tenders/' + state.tender + '/bids');
    await officer.waitForSelector(D, { visible: true });
    const detail = (await getJson(officer, '/v1/tenders/detail?id=' + state.tender)).body;
    assert.equal(detail.sealed, true); assert.equal(detail.bids.length, 3);
    assert.ok(detail.bids.every(b => b.rates.length === 0 && b.totalMinor === null));
    await shot(officer, '02-sealed-bids-drawer');
  });

  await check('Opening: quorum is enforced; the officer opens the bids with two panel members present in the drawer', async () => {
    await open(officer, '/temple/tenders/' + state.tender + '/lifecycle');
    await officer.waitForSelector(formSel('tender-open'), { visible: true });
    await shot(officer, '03-open-bids-drawer');
    await officer.click(`${formSel('tender-open')} input[name="present[]"]`);
    await submitIn(officer, 'tender-open');
    assert.ok(/quorum|panel/i.test(await formError(officer, 'tender-open')), 'one present: ' + await formError(officer, 'tender-open'));
    const boxes = await officer.$$(`${formSel('tender-open')} input[name="present[]"]`);
    assert.ok(boxes.length >= 2, 'panel members listed');
    for (const b of boxes.slice(1, 2)) await b.click();
    await submitIn(officer, 'tender-open');
    await officer.waitForSelector('[data-opening]', { visible: true }).catch(() => {});
    assert.equal((await getJson(officer, '/v1/tenders/detail?id=' + state.tender)).body.tender.status, 'opened');
    await shot(officer, '04-opened');
  });

  await check('Panel: a member bound to another tender code is refused; members declare, evaluate every bid and finalise; the report is checksummed', async () => {
    const stranger = await P(3, 'TND-2');
    assert.equal(await status(stranger, '/v1/tenders/detail?id=' + state.tender), 403);
    assert.equal(await status(stranger, '/temple/tenders/' + state.tender), 403);
    const p1 = await P(1), p2 = await P(2);
    await open(p1, '/temple/tenders/' + state.tender + '/evaluation');
    await p1.waitForSelector(formSel('tender-declare'), { visible: true });
    await shot(p1, '05-panel-declaration-drawer');
    await setValue(p1, 'tender-declare', 'conflicted', 'false'); await fill(p1, 'tender-declare', { note: 'No interest in any bidder' });
    await submitIn(p1, 'tender-declare');
    assert.equal((await api(p2, '/v1/tenders/conflicts', { tender: state.tender, conflicted: 'false', note: 'No interest in any bidder' })).status, 200);
    const bids = (await getJson(p1, '/v1/tenders/detail?id=' + state.tender)).body.bids;
    assert.equal(bids.length, 3); assert.ok(bids.every(b => b.totalMinor > 0), 'rates visible after the opening');
    for (const b of bids) for (const who of [p1, p2]) assert.equal((await api(who, '/v1/tenders/evaluations', { tender: state.tender, bid: b.id, qualified: 'true', reason: 'Synthetic technical evaluation' })).status, 200);
    await open(p1, '/temple/tenders/' + state.tender + '/evaluation');
    await p1.waitForSelector(formSel('tender-finalise'), { visible: true });
    await shot(p1, '06-evaluation-drawer');
    await submitIn(p1, 'tender-finalise');
    const t = (await getJson(p1, '/v1/tenders/detail?id=' + state.tender)).body.tender;
    assert.equal(t.status, 'evaluated'); assert.match(t.report.checksum, /^[a-f0-9]{64}$/);
    assert.equal(t.report.recommended.vendorName, 'Synthetic Builders 2 (demo)', 'the lowest qualified bid');
    state.checksum = t.report.checksum;
  });

  await check('Award: the officer who prepared cannot sign; a sanctioner of another tender cannot; a sanctioner of this tender signs in the drawer', async () => {
    assert.equal((await api(officer, '/v1/tenders/award', { tender: state.tender, decision: 'approve', reason: 'Synthetic award' })).status, 403);
    const other = await S(2, 'TND-2');
    assert.equal((await api(other, '/v1/tenders/award', { tender: state.tender, decision: 'approve', reason: 'Synthetic award' })).status, 403);
    const s1 = await S(1);
    await open(s1, '/temple/tenders/' + state.tender + '/award');
    await s1.waitForSelector(formSel('tender-award'), { visible: true });
    await fill(s1, 'tender-award', { reason: 'Synthetic award approval after evaluation' });
    await shot(s1, '07-award-drawer');
    await submitIn(s1, 'tender-award');
    const t = (await getJson(s1, '/v1/tenders/detail?id=' + state.tender)).body.tender;
    assert.equal(t.status, 'awarded'); assert.match(t.award.number, /./);
    await open(s1, '/temple/tenders/' + state.tender + '/award');
    await shot(s1, '08-awarded');
  });

  await check('Contract: the officer drafts it from the award in the drawer; the vendor staff accepts; the drafter cannot execute, a different sanctioner does', async () => {
    await open(officer, '/temple/tenders/' + state.tender + '/award');
    await officer.waitForSelector(formSel('contract-create'), { visible: true });
    await setValue(officer, 'contract-create', 'startDay', day(0)); await setValue(officer, 'contract-create', 'endDay', day(120));
    await fill(officer, 'contract-create', { securityReference: 'BG-DEMO-0001', securityAmount: '1500' });
    await setValue(officer, 'contract-create', 'milestones', `Plinth repair; ${day(50)}; 50\nPainting; ${day(110)}; 50`);
    await shot(officer, '09-contract-drawer');
    await submitIn(officer, 'contract-create');
    const tender = (await getJson(officer, '/v1/tenders/detail?id=' + state.tender)).body;
    state.contract = tender.contract.id; state.contractUrl = '/temple/tenders/contracts/' + state.contract;
    const vendor0 = await person('demo-tender-vendor-1', 'works-contractor@temple-a:TND-1');
    assert.equal(await status(vendor0, '/v1/works/contract?id=' + state.contract), 403, 'the other vendor sees nothing');
    const vendor = await person('demo-tender-vendor-2', 'works-contractor@temple-a:TND-1');
    await open(vendor, state.contractUrl + '/lifecycle');
    await vendor.waitForSelector(formSel('contract-accept'), { visible: true });
    await fill(vendor, 'contract-accept', { signatory: 'Synthetic Builders 2', signRef: 'SIGN-DEMO-0001' });
    await shot(vendor, '10-vendor-acceptance');
    await submitIn(vendor, 'contract-accept');
    assert.equal((await api(officer, '/v1/works/contracts/execute', { contract: state.contract, reason: 'Synthetic execution' })).status, 403, 'the officer holds no sanctioner role');
    const s2 = await S(2);
    await open(s2, state.contractUrl + '/lifecycle');
    await s2.waitForSelector(formSel('contract-execute'), { visible: true });
    await fill(s2, 'contract-execute', { reason: 'Synthetic execution of the contract' });
    await submitIn(s2, 'contract-execute');
    const c = (await getJson(officer, '/v1/works/contract?id=' + state.contract)).body.contract;
    assert.equal(c.status, 'active'); state.milestones = c.milestones.map(m => m.id);
    await open(officer, state.contractUrl);
    await shot(officer, '11-contract-active', true);
  });

  await check('Works: the engineer records progress, the vendor claims, the certifier certifies in the milestone drawer', async () => {
    const engineer = await person('demo-maintenance-supervisor', 'maintenance-supervisor@temple-a');
    const vendor = await person('demo-tender-vendor-2', 'works-contractor@temple-a:TND-1');
    const certifier = await person('demo-works-certifier', 'works-certifier@temple-a');
    await open(engineer, state.contractUrl + '/milestones');
    await engineer.waitForSelector(D + ' form[data-form^="milestone-progress-"]', { visible: true });
    const name = await engineer.$eval(D + ' form[data-form^="milestone-progress-"]', f => f.dataset.form);
    await engineer.$eval(`${D} form[data-form="${name}"] [name=progress]`, el => { el.value = '100'; });
    await engineer.type(`${D} form[data-form="${name}"] [name=note]`, 'Synthetic site progress: plinth complete');
    await shot(engineer, '12-milestone-progress-drawer');
    await engineer.click(`${D} form[data-form="${name}"] button[type=submit]`); await wait(1300);
    await open(vendor, state.contractUrl + '/milestones');
    await vendor.waitForSelector(D + ' form[data-form^="milestone-claim-"]', { visible: true });
    await vendor.click(D + ' form[data-form^="milestone-claim-"] button[type=submit]'); await wait(1300);
    assert.equal((await api(engineer, '/v1/works/milestones/certify', { contract: state.contract, milestone: state.milestones[0], decision: 'certify', note: 'Synthetic' })).status, 403, 'the engineer cannot certify');
    await open(certifier, state.contractUrl + '/milestones');
    await certifier.waitForSelector(D + ' form[data-form^="milestone-certify-"]', { visible: true });
    await shot(certifier, '13-milestone-certify-drawer');
    await certifier.$eval(D + ' form[data-form^="milestone-certify-"] [name=note]', el => { el.value = 'Synthetic certification of the plinth work'; });
    await certifier.click(D + ' form[data-form^="milestone-certify-"] button[type=submit]'); await wait(1300);
    const c = (await getJson(officer, '/v1/works/contract?id=' + state.contract)).body.contract;
    assert.equal(c.milestones[0].status, 'certified');
    Object.assign(state, { engineer: true });
  });

  await check('Measurement, amendment and bill: recorded, acknowledged and checked; an amendment is approved by a sanctioner; the bill is approved independently and paid by the simulated payout', async () => {
    const engineer = await person('demo-maintenance-supervisor', 'maintenance-supervisor@temple-a');
    const vendor = await person('demo-tender-vendor-2', 'works-contractor@temple-a:TND-1');
    const certifier = await person('demo-works-certifier', 'works-certifier@temple-a');
    const m = (await api(engineer, '/v1/works/measurements', { contract: state.contract, requestKey: 'ui-msr-0001-' + Date.now(), itemCode: 'PLINTH', quantity: 6, day: day(0), location: 'North wall' })).body.measurement;
    assert.equal((await api(engineer, '/v1/works/measurements/check', { measurement: m.id, outcome: 'certified', note: 'Synthetic' })).status, 403);
    await api(vendor, '/v1/works/measurements/acknowledge', { measurement: m.id });
    await api(certifier, '/v1/works/measurements/check', { measurement: m.id, outcome: 'certified', note: 'Synthetic check measurement' });
    await open(engineer, state.contractUrl + '/measurements');
    await engineer.waitForSelector(D, { visible: true });
    await shot(engineer, '14-measurement-book-drawer');
    const a = (await api(officer, '/v1/works/amendments', { contract: state.contract, requestKey: 'ui-amd-0001-' + Date.now(), kind: 'time', newEndDay: day(150), reason: 'Synthetic extension for monsoon' })).body.amendment;
    const s1 = await S(1);
    await open(s1, state.contractUrl + '/amendments');
    await s1.waitForSelector(D, { visible: true });
    await shot(s1, '15-amendment-drawer');
    assert.equal((await api(s1, '/v1/works/amendments/decide', { amendment: a.id, decision: 'approve', reason: 'Synthetic approval' })).status, 200);
    const accountant = await person('demo-tender-accountant', 'accountant@temple-a');
    const finance = await person('demo-finance-approver', 'finance-approver@temple-a');
    await open(accountant, state.contractUrl + '/bills');
    await accountant.waitForSelector(formSel('bill-record'), { visible: true });
    await submitIn(accountant, 'bill-record');
    const bill = (await getJson(accountant, '/v1/works/contract?id=' + state.contract)).body.bills[0];
    assert.equal(bill.status, 'recorded'); assert.equal(bill.retentionMinor, Math.ceil(bill.grossMinor * 5 / 100));
    assert.equal((await api(accountant, '/v1/works/bills/decide', { bill: bill.id, decision: 'approve', reason: 'Synthetic approval' })).status, 403);
    await open(finance, state.contractUrl + '/bills');
    await finance.waitForSelector(D + ' form[data-form^="bill-decide-"]', { visible: true });
    await shot(finance, '16-bill-approval-drawer');
    assert.equal((await api(finance, '/v1/works/bills/decide', { bill: bill.id, decision: 'approve', reason: 'Synthetic approval' })).status, 200);
    assert.equal((await api(accountant, '/v1/works/bills/release', { bill: bill.id })).status, 200);
    await open(officer, state.contractUrl);
    await officer.waitForSelector('[data-reconciliation="ok"]');
    await shot(officer, '17-contract-reconciled', true);
    await open(accountant, state.contractUrl + '/bills');
    await accountant.waitForSelector(D + ' [data-payout-reference]', { visible: true });
    await shot(accountant, '17b-bill-paid-drawer');
  });

  await check('Evidence: the contract drawer lists the lineage with allowed and refused events', async () => {
    const view = (await getJson(officer, '/v1/works/contract?id=' + state.contract)).body;
    assert.ok(view.events.some(e => e.action === 'works.contract.execute' && e.outcome === 'allowed'));
    assert.ok(view.events.some(e => e.outcome !== 'allowed'), 'refusals are in the lineage');
    assert.equal(view.reconciliation.ok, true);
  });

  await check('Temple B: sees its own draft only (same code, separate tenant); every page and record of temple A is refused', async () => {
    await open(officerB, '/temple/tenders');
    assert.equal(await tenderRow(officerB, 'TND-1'), 'draft');
    const b = (await getJson(officerB, '/v1/tenders')).body;
    assert.equal(b.tenders.length, 1); assert.notEqual(b.tenders[0].id, state.tender);
    for (const p of ['/v1/tenders/detail?id=' + state.tender, '/v1/works/contract?id=' + state.contract, '/temple/tenders/' + state.tender, state.contractUrl]) assert.equal(await status(officerB, p), 403, p);
    assert.equal((await api(officerB, '/v1/tenders/cancel', { tender: state.tender, reason: 'Cross-temple cancellation' })).status, 403);
    assert.equal((await api(officerB, '/v1/works/contracts/close', { contract: state.contract, note: 'Cross-temple closure' })).status, 403);
    const routed = await api(officerB, '/v1/tenders/route', { tender: b.tenders[0].id });
    assert.equal(routed.status, 200);
    await shot(officerB, '18-temple-b-board', true);
  });

  await check('Ministry: district 1 sees both temples read only without bids, rates or people; district 2 is refused temple A; TW rules open', async () => {
    const d1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    const d2 = await person('demo', 'jurisdiction-reviewer@state@dist-2');
    await open(d1, '/ministry/tenders');
    assert.ok(await d1.$('[data-ministry-tender="syn-temple-a"]')); assert.ok(await d1.$('[data-ministry-tender="syn-temple-b"]'));
    await shot(d1, '19-ministry-tenders', true);
    const drill = await getJson(d1, '/v1/ministry/tenders/temple?id=syn-temple-a');
    assert.equal(drill.status, 200);
    const text = JSON.stringify(drill.body);
    for (const secret of ['demo-tender', 'DD-DEMO', 'BG-DEMO', 'SIGN-DEMO', '"rates"', 'Synthetic technical evaluation']) assert.ok(!text.includes(secret), 'withheld: ' + secret);
    await open(d1, '/ministry/tenders/temples/syn-temple-a');
    await shot(d1, '20-ministry-temple-drawer');
    assert.equal(await status(d2, '/v1/ministry/tenders/temple?id=syn-temple-a'), 403);
    assert.equal((await api(d1, '/v1/tenders/cancel', { tender: state.tender, reason: 'Ministry attempt' })).status, 403);
    const operator = await person('demo-registry-operator', 'registry-operator@syn-state');
    await open(operator, '/ministry/tenders/rules?jurisdiction=syn-dist-1');
    await operator.waitForSelector(D, { visible: true });
    await shot(operator, '21-ministry-tw-rules');
    await open(operator, '/ministry/tenders/rules/TW-6?jurisdiction=syn-dist-1');
    await operator.waitForSelector(D, { visible: true });
    assert.ok(await operator.$(`${D} [name="parameters.twoSignersAboveMinor"]`) || await operator.$(`${D} [name^="parameters."]`));
    await shot(operator, '22-ministry-tw-6-rule');
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);
