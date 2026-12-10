// Chrome journey for jewellery and heritage (module 15) against its own local demo (synthetic roster; heritage seed for temples A and B; isolated
// development only): the clerk records an intake in the right drawer and may not take custody of it → a different custodian does → a valuer values it →
// the seeded ritual issue is authorised by an administrator (the requester, as administrator, is refused) → the custodian hands it over → the priest sees
// only that item, acknowledges and hands it back → the custodian receives it at a lighter weight, which raises a discrepancy → the discrepancy is answered
// and closed by a different approver → an inspection is run, submitted and countersigned by someone else → an accountant proposes cover, a different
// approver approves it, the (simulated) insurer binds it → the seeded damage incident is repaired by the custodian and closed by the approver, not the
// custodian → temple B sees only its own item and is refused temple A's pages and records → Ministry: district 1 sees both temples read only (no names, no
// descriptions), district 2 is refused temple A, the JH rules open for the Ministry.
// Screenshots go to OUT (default /tmp/heritage-shots).
// Usage: node dev/browser/heritage-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8099)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8099), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/heritage-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_HERITAGE_SEED: 'local' }, stdio: 'ignore' });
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

try {
  const clerk = await person('demo-asset-custodian', 'asset-custodian@temple-a');
  const custodian = await person('demo-second-custodian', 'asset-custodian@temple-a');
  const valuer = await person('demo-asset-valuer', 'asset-valuer@temple-a');
  const officer = await person('demo', 'executive-officer@temple-a');
  const selfAdmin = await person('demo', 'appointed-administrator@temple-a');
  const admin = await person('demo-tariff-approver', 'appointed-administrator@temple-a');
  const finance = await person('demo-finance-approver', 'finance-approver@temple-a');
  const accountant = await person('demo', 'accountant@temple-a');
  const priest = await person('demo-priest', 'ritual-worker@temple-a');
  const priest2 = await person('demo-second-priest', 'ritual-worker@temple-a');
  const clerkB = await person('demo-asset-custodian', 'asset-custodian@temple-b');
  const valuerB = await person('demo-asset-valuer', 'asset-valuer@temple-b');
  const reg = async page => (await getJson(page, '/v1/heritage')).body;
  const byText = (r, text) => r.items.find(i => i.description.includes(text));
  const wantDrawer = (page, sel) => page.waitForSelector(`${D} ${sel}`, { visible: true });

  await check('Temple A register: seeded items with values and cover, JH rules labelled synthetic fixtures, nothing of temple B', async () => {
    await open(clerk, '/temple/heritage');
    await clerk.waitForSelector('[data-heritage-items]');
    const items = await clerk.$$eval('[data-heritage-item]', els => els.map(e => e.dataset.heritageItem));
    assert.equal(items.length, 4);
    const rules = await clerk.$$eval('[data-heritage-rules-note] li', els => els.map(e => e.textContent));
    assert.equal(rules.length, 13); assert.ok(rules.every(t => /synthetic/i.test(t)), rules.join('|'));   // JH-1..JH-13 (JH-11..13 from pre-GCP batch 7)
    const r = await reg(clerk);
    Object.assign(state, { kiritam: byText(r, 'kiritam').id, lamp: byText(r, 'deepa lamp').id, kavacha: byText(r, 'kavacha').id, issue: r.issues[0].id, incident: r.incidents[0].id, coverage: r.coverages[0].id });
    await shot(clerk, '01-temple-a-register', true);
  });

  await check('Intake: the clerk records a gift in the new-intake drawer; the clerk cannot take custody of it; a different custodian can', async () => {
    await open(clerk, '/temple/heritage');
    await clerk.click('[data-new-intake]');
    await clerk.waitForSelector(formSel('heritage-intake'), { visible: true });
    await fill(clerk, 'heritage-intake', { reference: 'GIFT-UI-001', description: 'Synthetic gold chain for the goddess (UI)', quantity: '1', weight: '64.250', evidenceRef: 'EVD-UI-001' });
    await pick(clerk, 'heritage-intake', 'kind', 'deity-ornament'); await pick(clerk, 'heritage-intake', 'material', 'gold');
    await shot(clerk, '02-intake-drawer');
    await submitIn(clerk, 'heritage-intake');
    const r = await reg(clerk);
    const chain = byText(r, 'gold chain');
    assert.ok(chain && chain.status === 'awaiting_custody', JSON.stringify(chain));
    state.chain = chain.id;
    await open(clerk, '/temple/heritage/items/' + chain.id);
    await wantDrawer(clerk, 'table');
    assert.equal((await clerk.$$(formSel('valuable-custody'))).length, 0, 'the recorder has no custody form');
    assert.equal((await api(clerk, '/v1/hundi/valuables/custody', { valuable: chain.id, registerRef: chain.registerNumber, location: 'Strongroom' })).status, 403);
    await shot(clerk, '03-intake-item-clerk-no-custody');
    await open(custodian, '/temple/heritage/items/' + chain.id);
    await custodian.waitForSelector(formSel('valuable-custody'), { visible: true });
    await fill(custodian, 'valuable-custody', { registerRef: chain.registerNumber });
    await submitIn(custodian, 'valuable-custody');
    assert.equal((await getJson(custodian, '/v1/heritage/item?id=' + chain.id)).body.valuable.status, 'in_custody');
    await shot(custodian, '04-custody-taken');
  });

  await check('Valuation: the custodian has no valuation form; the valuer values; a large revaluation waits and the valuer cannot approve it, the finance approver can', async () => {
    await open(custodian, '/temple/heritage/items/' + state.chain);
    await custodian.waitForSelector(D);
    assert.equal((await custodian.$$(formSel('heritage-value'))).length, 0, 'the custodian does not value');
    await open(valuer, '/temple/heritage/items/' + state.chain);
    await valuer.waitForSelector(formSel('heritage-value'), { visible: true });
    await fill(valuer, 'heritage-value', { value: '25000', basis: 'Synthetic assay and weight valuation (UI)' });
    await submitIn(valuer, 'heritage-value');
    assert.equal((await getJson(valuer, '/v1/heritage/item?id=' + state.chain)).body.valuable.valuation.valueMinor, 2_500_000);
    await open(valuer, '/temple/heritage/items/' + state.chain);
    await valuer.waitForSelector(formSel('heritage-value'), { visible: true });
    await fill(valuer, 'heritage-value', { value: '32000', basis: 'Synthetic re-assay after cleaning (UI)' });
    await submitIn(valuer, 'heritage-value');
    const pending = (await getJson(valuer, '/v1/heritage/item?id=' + state.chain)).body.valuable;
    assert.ok(pending.pendingRevaluation); assert.equal(pending.valuation.valueMinor, 2_500_000);
    await open(valuer, '/temple/heritage/items/' + state.chain);
    await valuer.waitForSelector(D);
    assert.equal((await valuer.$$(formSel('heritage-revaluation-decide'))).length, 0, 'the valuer cannot approve their own revaluation');
    await shot(valuer, '05-revaluation-pending');
    await open(finance, '/temple/heritage/items/' + state.chain);
    await finance.waitForSelector(formSel('heritage-revaluation-decide'), { visible: true });
    await fill(finance, 'heritage-revaluation-decide', { reason: 'Re-assay report checked (synthetic)' });
    await submitIn(finance, 'heritage-revaluation-decide');
    assert.equal((await getJson(finance, '/v1/heritage/item?id=' + state.chain)).body.valuable.valuation.valueMinor, 3_200_000);
    await shot(finance, '06-revaluation-approved');
  });

  await check('Ritual issue: the requester as administrator is refused; a different administrator authorises; the custodian hands over; the priest sees only that item and acknowledges', async () => {
    await open(selfAdmin, '/temple/heritage/issues/' + state.issue);
    await selfAdmin.waitForSelector(D);
    assert.equal((await selfAdmin.$$(formSel('heritage-issue-authorise'))).length, 0, 'no authorise form for the requester');
    assert.equal((await api(selfAdmin, '/v1/heritage/issues/authorise', { issue: state.issue, decision: 'authorise', reason: 'Synthetic self authorisation' })).status, 403);
    await shot(selfAdmin, '07-issue-requester-cannot-authorise');
    await open(admin, '/temple/heritage/issues/' + state.issue);
    await admin.waitForSelector(formSel('heritage-issue-authorise'), { visible: true });
    await fill(admin, 'heritage-issue-authorise', { reason: 'Authorised for the procession (synthetic)' });
    await submitIn(admin, 'heritage-issue-authorise');
    assert.equal((await getJson(admin, '/v1/heritage/detail?kind=issue&id=' + state.issue)).body.doc.status, 'authorised');
    await shot(admin, '08-issue-authorised');
    await open(priest, '/temple/heritage/issues/' + state.issue);
    await priest.waitForSelector(D);
    assert.equal((await priest.$$(formSel('heritage-issue-handover'))).length, 0, 'the recipient does not hand over');
    await open(custodian, '/temple/heritage/issues/' + state.issue);
    await custodian.waitForSelector(formSel('heritage-issue-handover'), { visible: true });
    await fill(custodian, 'heritage-issue-handover', { weight: '412.500' });
    await submitIn(custodian, 'heritage-issue-handover');
    await shot(custodian, '09-issue-handed-over');
    await open(priest, '/temple/heritage');
    await priest.waitForSelector('[data-heritage-recipient-only]');
    assert.equal((await priest.$$('[data-heritage-items]')).length, 0);
    assert.equal((await priest.$$('[data-heritage-issue]')).length, 1);
    await shot(priest, '10-priest-sees-only-issued-item');
    assert.ok([403, 404].includes(await status(priest2, '/temple/heritage/issues/' + state.issue)), 'another priest does not see it');
    await open(priest, '/temple/heritage/issues/' + state.issue);
    await priest.waitForSelector(formSel('heritage-issue-acknowledge'), { visible: true });
    await submitIn(priest, 'heritage-issue-acknowledge');
    assert.equal((await getJson(priest, '/v1/heritage/detail?kind=issue&id=' + state.issue)).body.doc.status, 'issued');
  });

  await check('Return: the priest hands back; the custodian receives it lighter and worn, which raises a discrepancy; the owner answers and a different approver closes it', async () => {
    await open(priest, '/temple/heritage/issues/' + state.issue);
    await priest.waitForSelector(formSel('heritage-issue-return'), { visible: true });
    await fill(priest, 'heritage-issue-return', { note: 'Returned after the procession' });
    await submitIn(priest, 'heritage-issue-return');
    await open(custodian, '/temple/heritage/issues/' + state.issue);
    await custodian.waitForSelector(formSel('heritage-issue-receive'), { visible: true });
    await fill(custodian, 'heritage-issue-receive', { weight: '405.000', note: 'A stone is loose and the weight is down' });
    await setValue(custodian, 'heritage-issue-receive', 'condition', 'worn');
    await shot(custodian, '11-receive-drawer');
    await submitIn(custodian, 'heritage-issue-receive');
    const r = await reg(custodian);
    const d = r.discrepancies.find(x => x.status === 'open');
    assert.ok(d, 'a discrepancy was raised'); state.discrepancy = d.id;
    await open(custodian, '/temple/heritage/discrepancies/' + d.id);
    await custodian.waitForSelector(formSel('heritage-discrepancy-respond'), { visible: true });
    await setValue(custodian, 'heritage-discrepancy-respond', 'action', 'corrected');
    await fill(custodian, 'heritage-discrepancy-respond', { explanation: 'Stone re-set by the temple goldsmith and re-weighed' });
    await shot(custodian, '12-discrepancy-respond');
    await submitIn(custodian, 'heritage-discrepancy-respond');
    await open(custodian, '/temple/heritage/discrepancies/' + d.id);
    await custodian.waitForSelector(D);
    assert.equal((await custodian.$$(formSel('heritage-discrepancy-decide'))).length, 0, 'the owner cannot close their own discrepancy');
    await open(finance, '/temple/heritage/discrepancies/' + d.id);
    await finance.waitForSelector(formSel('heritage-discrepancy-decide'), { visible: true });
    await setValue(finance, 'heritage-discrepancy-decide', 'decision', 'close');
    await fill(finance, 'heritage-discrepancy-decide', { reason: 'Correction verified against the register' });
    await submitIn(finance, 'heritage-discrepancy-decide');
    assert.equal((await getJson(finance, '/v1/heritage/detail?kind=discrepancy&id=' + d.id)).body.doc.status, 'closed');
    await shot(finance, '13-discrepancy-closed');
  });

  await check('Inspection: the custodian is refused (holds items); the valuer inspects every line, submits; the inspector cannot countersign; an administrator does', async () => {
    assert.equal((await api(custodian, '/v1/heritage/inspections', { requestKey: 'ui-insp-custodian-1', scope: 'all' })).status, 403);
    await open(valuer, '/temple/heritage/inspections/new');
    await valuer.waitForSelector(formSel('heritage-inspection-start'), { visible: true });
    await setValue(valuer, 'heritage-inspection-start', 'scope', 'all');
    await shot(valuer, '14-inspection-start');
    await submitIn(valuer, 'heritage-inspection-start');
    const r = await reg(valuer);
    const insp = r.inspections.find(i => i.status === 'open'); assert.ok(insp); state.inspection = insp.id;
    const detail = (await getJson(valuer, '/v1/heritage/detail?kind=inspection&id=' + insp.id)).body.doc;
    for (const l of detail.lines) {
      const res = await api(valuer, '/v1/heritage/inspections/line', { inspection: insp.id, valuable: l.valuableId, outcome: 'present', condition: 'good', weight: l.expected.weightMilligrams ? (l.expected.weightMilligrams / 1000).toFixed(3) : '1.000', location: 'Synthetic strongroom' });
      assert.equal(res.status, 200, JSON.stringify(res));
    }
    await open(valuer, '/temple/heritage/inspections/' + insp.id);
    await valuer.waitForSelector(formSel('heritage-inspection-submit'), { visible: true });
    await shot(valuer, '15-inspection-lines');
    await submitIn(valuer, 'heritage-inspection-submit');
    assert.equal((await getJson(valuer, '/v1/heritage/detail?kind=inspection&id=' + insp.id)).body.doc.status, 'submitted');
    await open(valuer, '/temple/heritage/inspections/' + insp.id);
    await valuer.waitForSelector(D);
    assert.equal((await valuer.$$(formSel('heritage-inspection-countersign'))).length, 0);
    await open(admin, '/temple/heritage/inspections/' + insp.id);
    await admin.waitForSelector(formSel('heritage-inspection-countersign'), { visible: true });
    await fill(admin, 'heritage-inspection-countersign', { note: 'Countersigned after the strongroom check (synthetic)' });
    await submitIn(admin, 'heritage-inspection-countersign');
    assert.equal((await getJson(admin, '/v1/heritage/detail?kind=inspection&id=' + insp.id)).body.doc.status, 'countersigned');
    await shot(admin, '16-inspection-countersigned');
  });

  await check('Insurance: the accountant proposes cover for the lamp and chain; the proposer cannot approve; the finance approver does; binding records a simulated policy', async () => {
    await open(accountant, '/temple/heritage/coverages/new');
    await accountant.waitForSelector(formSel('heritage-coverage-propose'), { visible: true });
    await fill(accountant, 'heritage-coverage-propose', { sumInsured: '45000', premium: '700' });
    await setValue(accountant, 'heritage-coverage-propose', 'startDay', day(-1)); await setValue(accountant, 'heritage-coverage-propose', 'endDay', day(300));
    await pick(accountant, 'heritage-coverage-propose', 'insurer', 'SYN-INSURER-1');
    for (const id of [state.lamp, state.chain]) await accountant.click(`${formSel('heritage-coverage-propose')} input[name="items[]"][value="${id}"]`);
    await shot(accountant, '17-coverage-propose');
    await submitIn(accountant, 'heritage-coverage-propose');
    const c = (await reg(accountant)).coverages.find(x => x.status === 'proposed'); assert.ok(c); state.cover2 = c.id;
    await open(accountant, '/temple/heritage/coverages/' + c.id);
    await accountant.waitForSelector(D);
    assert.equal((await accountant.$$(formSel('heritage-coverage-decide'))).length, 0, 'the proposer cannot approve');
    await open(finance, '/temple/heritage/coverages/' + c.id);
    await finance.waitForSelector(formSel('heritage-coverage-decide'), { visible: true });
    await fill(finance, 'heritage-coverage-decide', { reason: 'Sum insured matches valuations (synthetic)' });
    await submitIn(finance, 'heritage-coverage-decide');
    await open(accountant, '/temple/heritage/coverages/' + c.id);
    await accountant.waitForSelector(formSel('heritage-coverage-bind'), { visible: true });
    await submitIn(accountant, 'heritage-coverage-bind');
    const bound = (await getJson(accountant, '/v1/heritage/detail?kind=coverage&id=' + c.id)).body.doc;
    assert.equal(bound.status, 'bound'); assert.match(bound.binding.policyReference, /^SYN-POL/);
    await shot(accountant, '18-coverage-bound-simulated');
  });

  await check('Incident: the seeded damage is repaired by the custodian, who cannot close it; the finance approver closes it; the item is back in good condition', async () => {
    await open(custodian, '/temple/heritage/incidents/' + state.incident);
    await custodian.waitForSelector(formSel('heritage-incident-repair'), { visible: true });
    await fill(custodian, 'heritage-incident-repair', { workReference: 'WO-UI-001', note: 'Dent removed by the temple goldsmith' });
    await submitIn(custodian, 'heritage-incident-repair');
    await open(custodian, '/temple/heritage/incidents/' + state.incident);
    await custodian.waitForSelector(D);
    assert.equal((await custodian.$$(formSel('heritage-incident-close'))).length, 0, 'the custodian cannot close');
    await shot(custodian, '19-incident-repaired');
    await open(finance, '/temple/heritage/incidents/' + state.incident);
    await finance.waitForSelector(formSel('heritage-incident-close'), { visible: true });
    await setValue(finance, 'heritage-incident-close', 'outcome', 'repaired');
    await fill(finance, 'heritage-incident-close', { reason: 'Repair verified against the register (synthetic)' });
    await submitIn(finance, 'heritage-incident-close');
    assert.equal((await getJson(finance, '/v1/heritage/detail?kind=incident&id=' + state.incident)).body.doc.status, 'closed');
    await shot(finance, '20-incident-closed');
  });

  await check('Temple B: sees only its own item; temple A pages and records are refused; a foreign valuation changes nothing', async () => {
    await open(clerkB, '/temple/heritage');
    await clerkB.waitForSelector('[data-heritage-items]');
    assert.equal((await clerkB.$$('[data-heritage-item]')).length, 1);
    await shot(clerkB, '21-temple-b-register', true);
    for (const path of ['/temple/heritage/items/' + state.kiritam, '/temple/heritage/issues/' + state.issue, '/temple/heritage/incidents/' + state.incident, '/temple/heritage/coverages/' + state.coverage]) assert.ok([403, 404].includes(await status(clerkB, path)), path);
    for (const path of ['/v1/heritage/item?id=' + state.kiritam, '/v1/heritage/detail?kind=issue&id=' + state.issue]) assert.ok([403, 404].includes(await status(clerkB, path)), path);
    const before = (await getJson(valuer, '/v1/heritage/item?id=' + state.kiritam)).body.valuable.valuation.valueMinor;
    const res = await api(valuerB, '/v1/heritage/valuation', { valuable: state.kiritam, value: '49000', basis: 'Synthetic foreign valuation' });
    assert.ok([403, 404].includes(res.status), JSON.stringify(res));
    assert.equal((await getJson(valuer, '/v1/heritage/item?id=' + state.kiritam)).body.valuable.valuation.valueMinor, before);
  });

  await check('Ministry: district 1 sees both temples read only without names or descriptions; district 2 is refused temple A; the JH rules open', async () => {
    const d1 = await person('demo', 'jurisdiction-reviewer@state@dist-1');
    await open(d1, '/ministry/heritage');
    await d1.waitForSelector('[data-ministry-heritage]', { visible: true }).catch(() => undefined);
    const rows = await d1.$$eval('[data-ministry-heritage]', els => els.map(e => e.dataset.ministryHeritage));
    assert.ok(rows.some(r => r.startsWith('syn-temple-a')) && rows.some(r => r.startsWith('syn-temple-b')), rows.join());
    await shot(d1, '22-ministry-district-1', true);
    await open(d1, '/ministry/heritage/temples/syn-temple-a');
    await d1.waitForSelector(D);
    const text = await d1.$eval(D, el => el.textContent);
    for (const hidden of ['demo-second-custodian', 'demo-asset-custodian', 'demo-asset-valuer', 'demo-priest', 'kiritam', 'goddess']) assert.ok(!text.includes(hidden), 'Ministry sees no ' + hidden);
    assert.equal((await d1.$$(`${D} form[method="post"]`)).length, 0, 'read only');
    await shot(d1, '23-ministry-temple-a-read-only');
    const d2 = await person('demo', 'jurisdiction-reviewer@state@dist-2');
    assert.ok([403, 404].includes((await d2.goto(base + '/ministry/heritage/temples/syn-temple-a')).status()));
    await shot(d2, '24-ministry-district-2-refused-temple-a');
    const operator = await person('demo-registry-operator', 'registry-operator@syn-state');
    await open(operator, '/ministry/heritage/rules?jurisdiction=syn-dist-1');
    await wantDrawer(operator, '[data-heritage-rules]');
    assert.equal((await operator.$$(`${D} [data-rule-status]`)).length, 13);   // JH-1..JH-13
    await shot(operator, '25-ministry-jh-rules');
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);
