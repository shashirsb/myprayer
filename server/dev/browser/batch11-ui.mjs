// Chrome journeys for pre-GCP batch 11 against an own local demo (synthetic roster, isolated development only; UI_PORT default 8411):
//   1 SH-01 bank reconciliation: an accountant pastes a synthetic statement in the page form; lines show matched, duplicate and unmatched; the
//     importer gets no review forms; a second accountant excludes the duplicate in the page; temple B's accountant sees nothing of A
//   2 SH-05 assistive helpers: the help desk runs triage on a complaint from the page; the suggestion is labelled and changes nothing; the desk
//     overrides it with a reason; the grievance officer cannot run helpers
//   3 batch 6 donation print: a donation is issued, the counter worker passes the print step-up and prints from the page; a second copy needs
//     a reason and prints DUPLICATE; temple B's counter worker is refused
//   4 audit: the temple auditor sees the batch 11 events of temple A only, chain intact, no complaint text or narration
// Screenshots go to OUT (default /tmp/batch11-shots).
// Usage: node dev/browser/batch11-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8411), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/batch11-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 900) }); } };
{
  let healthy = false;
  for (let i = 0; i < 80 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(250); }
  if (!healthy || demo.exitCode !== null) { demo.kill(); throw new Error('own demo did not start on port ' + port); }
}
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [], shotsTaken = [];
const signIns = new Map();
async function person(login, assignment) {
  const recent = (signIns.get(login) ?? []).filter(t => Date.now() - t < 61_000);
  if (recent.length >= 5) await wait(61_500 - (Date.now() - recent[0]));
  signIns.set(login, [...recent.filter(t => Date.now() - t < 61_000), Date.now()]);
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1366, height: 900 });
  page.on('pageerror', e => errors.push(login + ': ' + String(e)));
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  await page.waitForSelector('#dev-form', { visible: true });
  await page.type('#dev-form [name=login]', login); await page.type('#dev-form [name=password]', password);
  await Promise.all([page.click('#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option')]);
  await page.select('#assignment-form select', assignment);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
  await wait(300);
  return page;
}
const shot = async (page, name, fullPage = true) => { await page.screenshot({ path: `${out}/${name}.png`, fullPage }); shotsTaken.push(name); };
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const ok = async (reply, status = [200, 201]) => { const r = await reply; assert.ok(status.includes(r.status), JSON.stringify(r)); return r.body; };
const submit = async (page, formName, scope = 'body') => { await page.click(`${scope} form[data-form="${formName}"] button[type=submit]`); await wait(1500); };
const fill = async (page, selector, value) => { await page.$eval(selector, el => { el.value = ''; }); await page.type(selector, String(value)); };
const statusOf = (page, sel, attr) => page.$eval(sel, (el, a) => el.dataset[a], attr).catch(() => null);

try {
  const operator = await person('demo-registry-operator', 'registry-operator@syn-state');
  const approver = await person('demo-registry-approver', 'registry-approver@syn-state@syn-dist-1');
  const acc = await person('demo', 'accountant@temple-a');
  const acc2 = await person('demo-sanitation-accountant', 'accountant@temple-a');
  const accB = await person('demo', 'accountant@temple-b');
  const desk = await person('demo-helpdesk', 'helpdesk-operator@temple-a');
  const officer = await person('demo-grievance-officer', 'grievance-officer@temple-a');
  const counter = await person('demo', 'donation-counter-worker@temple-a');
  const counterB = await person('demo', 'donation-counter-worker@temple-b');
  const auditor = await person('demo', 'auditor@temple-a');

  await check('1 SH-01: statement pasted in the page; matched, duplicate, unmatched lines; importer cannot review; another accountant excludes the duplicate; temple B sees nothing', async () => {
    // Book side: a cash deposit recorded through the accounts API would need cash takings first; the journey uses the estate office instead:
    // a UPI rent receipt posts a bank movement in the estate journal (real flow, synthetic data).
    const clerk = await person('demo-asset-custodian', 'asset-custodian@temple-a');
    const estateAdmin = await person('demo-tariff-approver', 'appointed-administrator@temple-a');
    const change = (await ok(api(operator, '/v1/hospitality/module/propose', { temple: 'syn-temple-a', module: 'estate', state: 'active', reason: 'Synthetic pilot activation' }))).change;
    await ok(api(approver, '/v1/hospitality/module/decide', { change: change.id, decision: 'approve', reason: 'Synthetic approval' }));
    const p = (await ok(api(clerk, '/v1/estate/properties', { requestKey: 'b11-prp-' + Date.now(), reference: 'SYN-B11-1', name: 'Shop No. 11, car street', kind: 'shop', location: 'Car street' }))).property;
    const month = today.slice(0, 7);
    const l = (await ok(api(clerk, '/v1/estate/leases', { property: p.id, requestKey: 'b11-lse-' + Date.now(), lesseeName: 'Synthetic Flower Stores', lesseeKind: 'organisation', purpose: 'Flower shop', rent: '4500', startMonth: month, termMonths: '6', dueDay: '5' }))).lease;
    await ok(api(estateAdmin, '/v1/estate/leases/decide', { lease: l.id, decision: 'approve', reason: 'Approved under the synthetic instrument' }));
    const d = (await ok(api(clerk, '/v1/estate/demands', { requestKey: 'b11-dmd-' + Date.now(), lease: l.id, period: month }))).demand;
    const receipt = (await ok(api(acc, '/v1/estate/receipts', { requestKey: 'b11-rr-' + Date.now(), demand: d.id, amount: '4500', mode: 'upi', reference: 'UPI-B11-1', receivedOn: today }))).receipt;
    await open(acc, '/temple/bank-reconciliation');
    assert.equal(await statusOf(acc, '[data-bk-rules]', 'bkRules'), 'pending');
    await fill(acc, 'form[data-form="bank-import"] [name=statementRef]', 'SYN-B11-STMT-1');
    await fill(acc, 'form[data-form="bank-import"] [name=lines]', [`${today},CR,4500,${receipt.number},B11-TXN-1,UPI RENT`, `${today},CR,4500,${receipt.number},B11-TXN-1,UPI RENT (again)`, `${today},CR,123,UNKNOWN-1,B11-TXN-2,BY CLG`].join('\n'));
    await submit(acc, 'bank-import');
    await shot(acc, '01-bank-statement-imported');
    assert.equal(await statusOf(acc, '[data-line-status^="1:"]', 'lineStatus'), '1:matched');
    assert.equal(await statusOf(acc, '[data-line-status^="2:"]', 'lineStatus'), '2:duplicate');
    assert.equal(await statusOf(acc, '[data-line-status^="3:"]', 'lineStatus'), '3:unmatched');
    assert.equal(await acc.$('form[data-form="bank-exclude"]'), null, 'the importer gets no review forms');
    const st = (await getJson(acc, '/v1/bank')).body.statement;
    await open(acc2, '/temple/bank-reconciliation/statements/' + st.id);
    const row = 'tr:has([data-line-status^="2:"])';
    await fill(acc2, `${row} form[data-form="bank-exclude"] [name=reason]`, 'Same bank transaction sent twice in the file');
    await submit(acc2, 'bank-exclude', row);
    await open(acc2, '/temple/bank-reconciliation/statements/' + st.id);
    assert.equal(await statusOf(acc2, '[data-line-status^="2:"]', 'lineStatus'), '2:excluded');
    await shot(acc2, '02-bank-duplicate-excluded');
    await open(accB, '/temple/bank-reconciliation');
    assert.equal(await accB.$('[data-statement]'), null, 'temple B sees no statement of A');
    await shot(accB, '03-bank-temple-b');
  });

  await check('2 SH-05: the help desk runs triage from the page; labelled suggestion, case unchanged; override with a reason; the officer cannot run helpers', async () => {
    const change = (await ok(api(operator, '/v1/hospitality/module/propose', { temple: 'syn-temple-a', module: 'grievances', state: 'active', reason: 'Synthetic pilot activation' }))).change;
    await ok(api(approver, '/v1/hospitality/module/decide', { change: change.id, decision: 'approve', reason: 'Synthetic approval' }));
    const c = (await ok(api(desk, '/v1/grievances/cases', { requestKey: 'b11-grv-' + Date.now(), channel: 'help-desk', language: 'en', category: 'other', description: 'A guard at the east gate demanded a bribe to let us in early.' }))).case;
    await open(desk, '/temple/assistive-helpers');
    assert.ok(await desk.$('[data-assist-note]'));
    assert.match(await statusOf(desk, '[data-helper-eval^="grievance-triage:"]', 'helperEval'), /:pass$/);
    const row = `tr:has(form[data-form="assist-triage"] input[value="${c.id}"])`;
    await submit(desk, 'assist-triage', row);
    await open(desk, '/temple/assistive-helpers');
    assert.equal(await statusOf(desk, `[data-suggestion-status="${c.number}:grievance-triage:pending"]`, 'suggestionStatus'), `${c.number}:grievance-triage:pending`);
    assert.match(await desk.$eval(`[data-suggestion="${c.number}:grievance-triage"]`, el => el.textContent), /Conduct of temple staff/);
    await shot(desk, '04-assist-suggestion');
    const caseNow = (await getJson(desk, '/v1/grievances/case?id=' + c.id)).body.case;
    assert.equal(caseNow.category, 'other', 'the suggestion changed nothing');
    const srow = `tr:has([data-suggestion="${c.number}:grievance-triage"])`;
    await desk.select(`${srow} form[data-form="assist-override"] select[name=priority]`, 'urgent');
    await fill(desk, `${srow} form[data-form="assist-override"] [name=reason]`, 'Bribe demands are treated as urgent at this temple');
    await submit(desk, 'assist-override', srow);
    await open(desk, '/temple/assistive-helpers');
    assert.ok(await desk.$(`[data-suggestion-status="${c.number}:grievance-triage:overridden"]`));
    await shot(desk, '05-assist-overridden');
    assert.equal((await api(officer, '/v1/assist/suggest', { helper: 'grievance-triage', case: c.id })).status, 403);
  });

  await check('3 batch 6 donation print from the page: original, duplicate needs a reason, temple B refused', async () => {
    const fundOp = await person('demo-registry-operator', 'registry-operator@syn-state');
    await open(fundOp, '/ministry/funds');
    const scope = 'section:has([data-funds-temple="syn-temple-a"])';
    await fill(fundOp, `${scope} form[data-form="funds-module-propose"] [name=reason]`, 'Pilot activation for temple A');
    await submit(fundOp, 'funds-module-propose', scope);
    await open(approver, '/ministry/funds');
    await fill(approver, `${scope} form[data-form="funds-module-approve"] [name=reason]`, 'Approved for the local pilot');
    await submit(approver, 'funds-module-approve', scope);
    const r = (await ok(api(counter, '/v1/funds/donations', { requestKey: 'b11-don-' + Date.now(), fund: 'general', amount: '1001', mode: 'cash', donorKind: 'named', donor: { name: 'Synthetic Donor Journey', phone: '9876500131' } }))).receipt;
    // Print step-up (the development face check takes synthetic frames).
    const frame = s => '/9j/' + Buffer.from('synthetic-frame-' + s).toString('base64').replace(/=+$/, '');
    const start = await ok(api(counter, '/v1/step-up/start', { purpose: 'print:syn-counter-01' }));
    // The start call set the attempt cookie in this browser; complete sends it back with the two frames.
    if (!start.satisfied) await ok(api(counter, '/v1/step-up/complete', { purpose: 'print:syn-counter-01', frames: [frame('front'), frame('turn')] }));
    await open(counter, '/temple/devotee/donation-prints/' + r.id);
    assert.ok(await counter.$('[data-preview="donation"]'), 'preview of the 80 mm slip');
    await fill(counter, 'form[data-form="donation-print"] [name=printer]', 'syn-printer-01');
    await submit(counter, 'donation-print');
    await open(counter, '/temple/devotee/donation-prints/' + r.id);
    const first = await statusOf(counter, '[data-print-status^="1:"]', 'printStatus');
    assert.equal(first, '1:printed', 'printed after the step-up: ' + first);
    await shot(counter, '06-donation-printed');
    assert.ok(await counter.$('form[data-form="donation-print"] [name=reason]'), 'a second copy asks why');
    await fill(counter, 'form[data-form="donation-print"] [name=printer]', 'syn-printer-01');
    await fill(counter, 'form[data-form="donation-print"] [name=reason]', 'Devotee asked for a second copy');
    await submit(counter, 'donation-print');
    await open(counter, '/temple/devotee/donation-prints/' + r.id);
    assert.equal(await statusOf(counter, '[data-print-status^="2:"]', 'printStatus'), '2:printed');
    await shot(counter, '07-donation-duplicate');
    const b = await counterB.goto(base + '/temple/devotee/donation-prints/' + r.id, { waitUntil: 'load' });
    assert.equal(b.status(), 403);
  });

  await check('4 audit: temple A auditor sees batch 11 events of A only, chain intact, no complaint text or narration', async () => {
    const r = (await getJson(auditor, '/v1/audit/events')).body;
    assert.equal(r.chainOk, true);
    const ev = r.events;
    assert.ok(ev.some(e => e.action === 'bank.statement.import' && e.outcome === 'allowed'));
    assert.ok(ev.some(e => e.action === 'bank.line.review' && e.outcome === 'allowed'));
    assert.ok(ev.some(e => e.action === 'assist.suggest' && e.outcome === 'allowed'));
    assert.ok(ev.some(e => e.action === 'assist.suggest' && e.outcome === 'denied'));
    assert.ok(ev.every(e => !e.institution || e.institution === 'syn-temple-a'));
    const text = JSON.stringify(ev);
    for (const s of ['demanded a bribe', 'UPI RENT', 'Synthetic Donor Journey', '9876500131']) assert.equal(text.includes(s), false, s);
    await open(auditor, '/audit?action=bank.line.review');
    await shot(auditor, '08-audit-bank-review');
  });
} finally {
  await browser.close();
  demo.kill();
}
console.log(JSON.stringify({ results, errors, shots: shotsTaken, out }, null, 1));
if (results.some(r => !r.ok) || errors.length) process.exit(1);
