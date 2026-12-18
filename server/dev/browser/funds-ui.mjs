// Chrome journeys for fund collection against its own local demo (synthetic roster; isolated development only):
//   Ministry activation (two people) → donation in the right drawer → duplicate retry → printable receipt → donor details by purpose →
//   reconciliation with a variance → self-review refused → independent review; sealed box → open → count → self-witness refused →
//   wrong-total refused → witness → finalize and reseal → short remittance → variance review → custody of a find; auditor lineage;
//   refused access; ticketing pages still load. Screenshots go to OUT (default /tmp/funds-shots).
// Usage: node dev/browser/funds-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8093)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8093), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/funds-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port), MYPRAYER_DEMO_ROSTER: 'synthetic' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.message).slice(0, 400) }); } };
{
  let healthy = false;
  for (let i = 0; i < 80 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(250); }
  if (!healthy || demo.exitCode !== null) { demo.kill(); throw new Error('own demo did not start on port ' + port); }
}
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [];
// One browser context (own cookie jar) per person; assignments are switched through the product's "My assignment" page.
async function person(login, assignment) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1366, height: 900 });
  page.on('pageerror', e => errors.push(login + ': ' + String(e)));
  page.on('dialog', d => d.accept().catch(() => {}));   // the shell asks before leaving an edited form
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  await page.waitForSelector('#dev-form', { visible: true });
  await page.type('#dev-form [name=login]', login); await page.type('#dev-form [name=password]', password);
  await Promise.all([page.click('#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option')]);
  await page.select('#assignment-form select', assignment);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
  await wait(300);
  return page;
}
async function switchTo(page, assignment) {
  await page.goto(base + '/staff/sign-in?manage', { waitUntil: 'load' });
  await page.waitForSelector('#assignment-form select:not([hidden]) option');
  await page.select('#assignment-form select', assignment);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
  await wait(300);
}
const shot = (page, name) => page.screenshot({ path: `${out}/${name}.png`, fullPage: false });
const setValue = (page, selector, value) => page.$eval(selector, (el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); }, value);
// Sections the page keeps folded are opened first, as a person would, so hidden fields can be reached.
const unfold = page => page.$$eval('main details:not([open]), dialog[open] details:not([open])', all => { for (const d of all) d.open = true; });
const submitIn = async (page, scope, formName) => { await unfold(page); await page.click(`${scope} form[data-form="${formName}"] button[type=submit]`); await wait(900); };
const formError = (page, scope, formName) => page.$eval(`${scope} form[data-form="${formName}"] [data-form-error]`, el => el.textContent);
const text = page => page.evaluate(() => document.body.innerText);
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }, path, body);
// Forms inside a table row (Ministry page): scope by the row of a temple.
const rowScope = temple => `section:has([data-funds-temple="${temple}"])`;

let receipt = {}, opening = {};
try {
  const operator = await person('demo-registry-operator', 'registry-operator@syn-state');
  const approver = await person('demo-registry-approver', 'registry-approver@syn-state@syn-dist-1');
  const demo1 = await person('demo', 'donation-counter-worker@temple-a');
  const finance = await person('demo-finance-approver', 'finance-approver@temple-a');
  const custodian = await person('demo-asset-custodian', 'asset-custodian@temple-a');

  await check('Ministry: activation is proposed by one person and approved by another; the temple workspace is refused until then', async () => {
    await demo1.goto(base + '/temple/donations', { waitUntil: 'load' });
    assert.match(await text(demo1), /Not open yet/);
    assert.equal(await demo1.$('form[data-form="donation-issue"]'), null);
    await operator.goto(base + '/ministry/funds', { waitUntil: 'load' });
    await shot(operator, '01-ministry-before');
    await operator.type(`${rowScope('syn-temple-a')} form[data-form="funds-module-propose"] [name=reason]`, 'Pilot activation for temple A');
    await submitIn(operator, rowScope('syn-temple-a'), 'funds-module-propose');
    assert.match(await operator.$eval(rowScope('syn-temple-a'), el => el.textContent), /Proposed: Not switched on → On/);
    assert.equal(await operator.$(`${rowScope('syn-temple-a')} form[data-form="funds-module-approve"]`), null, 'the proposer gets no approve button');
    await approver.goto(base + '/ministry/funds', { waitUntil: 'load' });
    await approver.type(`${rowScope('syn-temple-a')} form[data-form="funds-module-approve"] [name=reason]`, 'Approved for the local pilot');
    await submitIn(approver, rowScope('syn-temple-a'), 'funds-module-approve');
    assert.equal(await approver.$eval(`${rowScope('syn-temple-a')} [data-funds-state]`, el => el.dataset.fundsState), 'active');
    await shot(approver, '02-ministry-activated');
  });

  await check('Donation: recorded in the right drawer, receipt with no admission; a duplicate retry returns the same receipt', async () => {
    await demo1.goto(base + '/temple/donations', { waitUntil: 'load' });
    await demo1.click('a[href="/temple/donations/new"]');
    await demo1.waitForSelector('dialog[open] form[data-form="donation-issue"]', { visible: true });
    await demo1.select('dialog[open] [name=fund]', 'annadana');
    await demo1.type('dialog[open] [name=amount]', '1001.50');
    await demo1.type('dialog[open] [name="donor.name"]', 'Ananya Synthetic');
    await demo1.type('dialog[open] [name="donor.phone"]', '9000012345');
    assert.ok(await demo1.$eval('dialog[open] [name=reference]', el => el.disabled && !el.getClientRects().length), 'cash omits the reference');
    await shot(demo1, '03-donation-drawer');
    const body = await demo1.$eval('dialog[open] form[data-form="donation-issue"]', f => ({ requestKey: f.requestKey.value, fund: f.fund.value, amount: f.amount.value, mode: f.mode.value,
      reference: '', donorKind: 'named', donor: { name: f['donor.name'].value, phone: f['donor.phone'].value, address: '' } }));
    await submitIn(demo1, 'dialog[open]', 'donation-issue');
    await demo1.waitForSelector('dialog[open] [data-receipt-number]', { visible: true });
    receipt = await demo1.$eval('dialog[open] [data-receipt-number]', el => ({ number: el.dataset.receiptNumber, amount: el.dataset.receiptAmount }));
    assert.equal(receipt.amount, '100150');
    assert.match(await demo1.$eval('dialog[open]', d => d.textContent), /None\. A donation receipt is not a darshan or seva ticket/);
    assert.match(await demo1.$eval('dialog[open]', d => d.textContent), /A••• S•••/);
    await shot(demo1, '04-donation-receipt-drawer');
    receipt.id = new URL(demo1.url()).pathname.split('/').pop();
    // Network retry of the same submission (same request key): same receipt, nothing new issued.
    const retry = await api(demo1, '/v1/funds/donations', body);
    assert.deepEqual([retry.status, retry.body.replayed, retry.body.receipt.number], [200, true, receipt.number]);
    // Anonymous UPI donation through the drawer.
    await demo1.goto(base + '/temple/donations/new', { waitUntil: 'load' });
    await demo1.waitForSelector('dialog[open] form[data-form="donation-issue"]', { visible: true });
    await demo1.type('dialog[open] [name=amount]', '251');
    await demo1.select('dialog[open] [name=mode]', 'upi');
    await demo1.waitForSelector('dialog[open] .upi-collect', { visible: true });
    await demo1.type('dialog[open] [name="donor.name"]', 'Synthetic donor');
    await submitIn(demo1, 'dialog[open]', 'donation-issue');
    assert.match(await demo1.$eval('dialog[open]', d => d.innerText), /Show the UPI QR code and wait until the payment is received/, 'UPI without a verified payment is refused with a message');
    assert.equal(await demo1.$('dialog[open] [data-receipt-number]'), null, 'no receipt without the payment');
    await demo1.$$eval('dialog[open] .upi-collect button', bs => bs.find(b => /Show UPI QR code/.test(b.textContent)).click());
    await demo1.waitForSelector('dialog[open] [data-upi-collect=open] .btn-secondary', { visible: true });
    await demo1.$eval('dialog[open] [data-upi-collect=open] .btn-secondary', b => b.click());
    await demo1.waitForSelector('dialog[open] .upi-paid', { visible: true });
    await demo1.click('dialog[open] [name=donorKind][value=anonymous]');
    assert.deepEqual(await demo1.$$eval('dialog[open] [name^="donor."]', fields =>
      fields.map(el => el.disabled && !el.getClientRects().length)), [true, true, true], 'anonymous receipts omit personal fields');
    assert.match(await demo1.$eval('dialog[open] [data-donation-preview]', el => el.textContent), /₹251.00 · UPI · Anonymous/);
    await submitIn(demo1, 'dialog[open]', 'donation-issue');
    await demo1.waitForSelector('dialog[open] [data-receipt-number]', { visible: true });
    await demo1.goto(base + '/temple/donations', { waitUntil: 'load' });
    assert.equal(await demo1.$$eval('[data-donation-list] tbody tr', rows => rows.length), 2);
    await shot(demo1, '05-donations-page');
  });

  await check('Side panel: Org chart, How it works with the people responsible, search, menu and the phone menu all open from every page', async () => {
    // The service never names development test accounts, and this demo has no others. Two made-up people in the service's own shape stand in.
    const named = await demo1.evaluateOnNewDocument(() => {
      const real = window.fetch;
      window.fetch = async (url, options) => {
        const response = await real(url, options);
        if (!String(url).startsWith('/v1/guide-roles?') || !response.ok) return response;
        const data = await response.json();
        const owners = data.steps.map(step => (step.allRoles ? [] : step.roles).map(role => ({ role, contacts: role === data.current ? [{ name: 'Bhagya Kamath' }, { name: 'Anil Shenoy', you: true }] : [] })));
        return new Response(JSON.stringify({ ...data, owners }), { status: 200, headers: { 'content-type': 'application/json' } });
      };
    });
    await demo1.goto(base + '/temple/donations', { waitUntil: 'load' });
    const press = selector => demo1.$eval(selector, el => el.click());
    const closed = () => demo1.waitForFunction(() => !document.querySelector('dialog[open]'));
    await press('.side-foot [data-org-chart-open]');
    await demo1.waitForSelector('#org-chart[open] .oc-tile[data-module]');
    await press('#org-chart .oc-close'); await closed();
    await press('.side-foot [data-side-guide]');
    await demo1.waitForSelector('dialog.how[open] .step-people .step-person strong');
    const steps = await demo1.$$eval('dialog.how .how-cards > button', cards => cards.map(c => ({ people: [...c.querySelectorAll('.step-people > .step-person')].map(p => [p.querySelector('strong').textContent, p.querySelector('small').textContent]), yours: 'yours' in c.dataset })));
    assert.ok(steps.some(s => s.yours && s.people[0][0].endsWith('(you)') && s.people[0][1] === 'Donation Counter Worker'), JSON.stringify(steps));
    await shot(demo1, '04b-how-it-works-people');
    await demo1.keyboard.press('Escape'); await closed();
    await demo1.waitForFunction(() => document.activeElement.hasAttribute('data-side-guide'), { timeout: 5000 });   // focus returns to the button
    await press('.side-foot [data-palette-open]');
    await demo1.waitForSelector('dialog.staff-search[open] input');
    await demo1.keyboard.press('Escape'); await demo1.keyboard.press('Escape'); await closed();
    await press('[data-menu-button]');
    assert.equal(await demo1.evaluate(() => document.body.classList.contains('nav-collapsed')), true, 'Menu folds the panel');
    await press('[data-menu-button]');
    assert.equal(await demo1.$eval('.side-out', a => a.getAttribute('href')), '/staff/sign-in?signout');
    // A page without its own guide falls back to the page of all guides.
    await demo1.goto(base + '/temple', { waitUntil: 'load' });
    await Promise.all([demo1.waitForNavigation({ waitUntil: 'load' }), press('.side-foot [data-side-guide]')]);
    assert.equal(new URL(demo1.url()).searchParams.get('desk'), 'guides');
    await demo1.setViewport({ width: 390, height: 844 });
    await demo1.goto(base + '/temple/donations', { waitUntil: 'load' });
    assert.equal(await demo1.$eval('#sidebar', n => n.inert), true);
    await press('[data-menu-button]');
    assert.equal(await demo1.$eval('#sidebar', n => n.inert), false);
    assert.ok(await demo1.evaluate(() => document.activeElement.hasAttribute('data-nav-close')));
    await wait(250); await shot(demo1, '04c-phone-menu');
    await press('.side-foot [data-side-guide]');
    await demo1.waitForSelector('dialog.how[open] .step-people'); await shot(demo1, '04d-phone-how-it-works');
    await demo1.keyboard.press('Escape'); await closed();
    await press('[data-nav-close]');
    assert.equal(await demo1.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'the page fits the phone');
    await demo1.setViewport({ width: 1366, height: 900 });
    await demo1.removeScriptToEvaluateOnNewDocument(named.identifier);
  });

  await check('Donor details only with a stated purpose; the printable A4 receipt says it confers no admission', async () => {
    await demo1.goto(base + '/temple/donations/receipts/' + receipt.id, { waitUntil: 'load' });
    assert.doesNotMatch(await text(demo1), /Ananya Synthetic/);
    await demo1.select('[data-donor-reveal] [name=purpose]', 'donor_request');
    await Promise.all([demo1.waitForNavigation({ waitUntil: 'load' }), demo1.click('[data-donor-reveal] button')]);
    await wait(400);
    assert.match(await text(demo1), /Ananya Synthetic/);
    await shot(demo1, '06-donor-details-purpose');
    await demo1.goto(base + '/temple/donations/receipts/' + receipt.id + '/print', { waitUntil: 'load' });
    assert.match(await text(demo1), /confers no darshan, seva or any other admission/);
    await shot(demo1, '07-donation-receipt-a4');
  });

  await check('Reconciliation: a short bank deposit goes to variance review; self-review is refused; an independent reviewer accepts', async () => {
    await switchTo(demo1, 'accountant@temple-a');
    await demo1.goto(base + '/temple/donations/reconcile', { waitUntil: 'load' });
    await demo1.click(`[data-remit-receipt="${receipt.number}"]`);
    await demo1.type('form[data-form="remittance-record"] [name=reference]', 'DEP-SYN-0001');
    await setValue(demo1, 'form[data-form="remittance-record"] [name=depositedOn]', today);
    await demo1.type('form[data-form="remittance-record"] [name=amount]', '1000');
    await submitIn(demo1, 'main', 'remittance-record');
    assert.match(await demo1.$eval('[data-remittances]', el => el.textContent), /DEP-SYN-0001.*Difference being checked/s);
    await shot(demo1, '08-reconcile-variance');
    // The same person under the finance-approver role cannot review their own remittance.
    await switchTo(demo1, 'finance-approver@temple-a');
    await demo1.goto(base + '/temple/donations/reconcile', { waitUntil: 'load' });
    await demo1.click('a[data-remittance="DEP-SYN-0001"]');
    await demo1.waitForSelector('dialog[open] [data-own-remittance]', { visible: true });
    assert.equal(await demo1.$('dialog[open] form[data-form="remittance-accept"]'), null, 'no decision form for the person who recorded it');
    const remittance = new URL(demo1.url()).pathname.split('/').pop();
    const selfReview = await api(demo1, '/v1/funds/remittances/review', { remittance, decision: 'accept', reason: 'Self review attempt' });
    assert.deepEqual([selfReview.status, selfReview.body.error], [403, 'self_review_refused']);
    await shot(demo1, '09-self-review-refused');
    await finance.goto(base + '/temple/donations/reconcile', { waitUntil: 'load' });
    await finance.click('a[data-remittance="DEP-SYN-0001"]');
    await finance.waitForSelector('dialog[open] form[data-form="remittance-accept"]', { visible: true });
    await finance.type('dialog[open] form[data-form="remittance-accept"] [name=reason]', 'Bank deposit short by 1.50; counter note attached');
    await submitIn(finance, 'dialog[open]', 'remittance-accept');
    await finance.goto(base + '/temple/donations/reconcile', { waitUntil: 'load' });
    assert.match(await finance.$eval('[data-remittances]', el => el.textContent), /Difference accepted/);
    assert.equal(await finance.$eval('[data-reconcile-totals]', el => el.dataset.reconciled), '100150');
    await shot(finance, '10-reconcile-accepted');
  });

  await check('Hundi: register a sealed box, open it, count by denomination with a non-cash find', async () => {
    await switchTo(demo1, 'hundi-counter@temple-a');
    await demo1.goto(base + '/temple/hundi', { waitUntil: 'load' });
    await demo1.click('a[href="/temple/hundi/boxes/new"]');
    await demo1.waitForSelector('dialog[open] form[data-form="box-register"]', { visible: true });
    await demo1.type('dialog[open] [name=code]', 'HB-01'); await demo1.type('dialog[open] [name=location]', 'Synthetic main shrine');
    await demo1.type('dialog[open] [name=seal]', 'SEAL-2026-0001');
    await Promise.all([demo1.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), demo1.click('dialog[open] form[data-form="box-register"] button[type=submit]')]);
    await wait(500);
    await demo1.click('a[data-open-box="HB-01"]');
    await demo1.waitForSelector('dialog[open] form[data-form="box-open"]', { visible: true });
    await demo1.type('dialog[open] [name=sealFound]', 'SEAL-2026-0001');
    await shot(demo1, '11-hundi-open-drawer');
    await submitIn(demo1, 'dialog[open]', 'box-open');
    await demo1.waitForSelector('dialog[open] form[data-form="hundi-count"]', { visible: true });
    opening.url = new URL(demo1.url()).pathname;
    for (const [k, v] of [['n500', '12'], ['n200', '5'], ['n100', '9'], ['n10', '4'], ['c5', '6']]) await demo1.type(`dialog[open] [name="lines.${k}"]`, v);
    await unfold(demo1);
    await demo1.select('dialog[open] [name="finds.1.category"]', 'silver');
    await demo1.type('dialog[open] [name="finds.1.description"]', 'Silver anklet'); await demo1.type('dialog[open] [name="finds.1.quantity"]', '1');
    await demo1.type('dialog[open] [name="finds.1.weightGrams"]', '18.5');
    await submitIn(demo1, 'dialog[open]', 'hundi-count');
    // 12 x 500 + 5 x 200 + 9 x 100 + 4 x 10 + 6 x 5 = 7,970.00
    assert.equal(await demo1.$eval('dialog[open] [data-count-total]', el => el.dataset.countTotal), '797000');
    assert.ok(await demo1.$('dialog[open] [data-self-witness]'), 'the counter is told a different person must witness');
    // Screens show a short number; the audit trail is looked up by the full one.
    await demo1.goto(base + '/temple/hundi', { waitUntil: 'load' });
    opening.number = await demo1.$eval(`a[data-opening][href="${opening.url}"]`, el => el.dataset.opening);
    await demo1.goto(base + opening.url, { waitUntil: 'load' });
    await shot(demo1, '12-hundi-counted');
  });

  await check('Hundi witness: the counter (in any role) is refused, a wrong total is refused, an independent witness attests', async () => {
    await switchTo(demo1, 'executive-officer@temple-a');
    await demo1.goto(base + opening.url, { waitUntil: 'load' });
    assert.equal(await demo1.$('form[data-form="hundi-witness"]'), null, 'no witness form for the preparer');
    const id = opening.url.split('/').pop();
    const self = await api(demo1, '/v1/hundi/openings/witness', { opening: id, decision: 'attest', observedTotal: '7970' });
    assert.deepEqual([self.status, self.body.error], [403, 'self_witness_refused']);
    await finance.goto(base + opening.url, { waitUntil: 'load' });
    await finance.waitForSelector('form[data-form="hundi-witness"]', { visible: true });
    await finance.type('form[data-form="hundi-witness"] [name=observedTotal]', '7900');
    await submitIn(finance, 'dialog[open]', 'hundi-witness');
    assert.match(await formError(finance, 'dialog[open]', 'hundi-witness'), /differs from the count/);
    await shot(finance, '13-witness-mismatch');
    await finance.$eval('form[data-form="hundi-witness"] [name=observedTotal]', el => { el.value = '7970'; });
    await submitIn(finance, 'dialog[open]', 'hundi-witness');
    await finance.goto(base + opening.url, { waitUntil: 'load' });
    assert.equal(await finance.$eval('[data-opening-state]', el => el.dataset.openingState), 'ready');
    await shot(finance, '14-witnessed-ready');
  });

  await check('Hundi: finalize and reseal; a short deposit raises a variance exception decided by an independent reviewer; the find goes to custody', async () => {
    await switchTo(demo1, 'hundi-counter@temple-a');
    await demo1.goto(base + opening.url, { waitUntil: 'load' });
    await demo1.type('form[data-form="hundi-finalize"] [name=newSeal]', 'SEAL-2026-0002');
    await submitIn(demo1, 'dialog[open]', 'hundi-finalize');
    await demo1.goto(base + '/temple/hundi', { waitUntil: 'load' });
    assert.ok(await demo1.$('[data-seal="SEAL-2026-0002"]'), 'box resealed');
    await switchTo(demo1, 'accountant@temple-a');
    await demo1.goto(base + opening.url, { waitUntil: 'load' });
    await demo1.type('form[data-form="hundi-remit"] [name=reference]', 'HUN-DEP-0001');
    await setValue(demo1, 'form[data-form="hundi-remit"] [name=depositedOn]', today);
    await demo1.type('form[data-form="hundi-remit"] [name=amount]', '7950');
    await submitIn(demo1, 'dialog[open]', 'hundi-remit');
    await demo1.goto(base + opening.url, { waitUntil: 'load' });
    assert.equal(await demo1.$eval('[data-hundi-remittance]', el => el.dataset.variance), '-2000');
    assert.ok(await demo1.$('[data-exception="remittance_variance"][data-exception-status="open"]'));
    await shot(demo1, '15-remittance-variance');
    await finance.goto(base + opening.url, { waitUntil: 'load' });
    await finance.type('[data-exception="remittance_variance"] form[data-form="exception-accept"] [name=reason]', 'One soiled ₹20 note refused by the bank (synthetic)');
    await finance.click('[data-exception="remittance_variance"] form[data-form="exception-accept"] button[type=submit]');
    await wait(900);
    await finance.goto(base + opening.url, { waitUntil: 'load' });
    assert.equal(await finance.$eval('[data-opening-state]', el => el.dataset.openingState), 'remitted');
    await shot(finance, '16-variance-accepted-remitted');
    await custodian.goto(base + '/temple/hundi', { waitUntil: 'load' });
    await custodian.type('[data-valuable] [name=registerRef]', 'VR-SYN-2026-001');
    await submitIn(custodian, '[data-valuable]', 'valuable-custody');
    await custodian.goto(base + '/temple/hundi', { waitUntil: 'load' });
    assert.equal(await custodian.$('[data-valuable]'), null);
    await shot(custodian, '17-hundi-page-after-custody');
  });

  await check('Auditor: funds lineage of the receipt and the opening from the evidence chain, including refusals', async () => {
    await switchTo(demo1, 'auditor@temple-a');
    await demo1.goto(base + '/audit/funds?ref=' + encodeURIComponent(opening.number), { waitUntil: 'load' });
    const rows = await demo1.$$eval('[data-funds-trail] tbody tr', trs => trs.map(t => t.textContent));
    assert.ok(rows.some(r => /hundi\.count\.witness.*denied: self_witness_refused/.test(r)), rows.join('\n'));
    assert.ok(rows.some(r => /hundi\.exception\.accept/.test(r)));
    await shot(demo1, '18-audit-funds-lineage');
    await demo1.goto(base + '/audit/funds?ref=' + encodeURIComponent(receipt.number), { waitUntil: 'load' });
    const rrows = await demo1.$$eval('[data-funds-trail] tbody tr', trs => trs.map(t => t.textContent));
    assert.ok(rrows.some(r => /funds\.remittance\.review.*self_review_refused/.test(r)) && rrows.some(r => /funds\.remittance\.accept/.test(r)), rrows.join('\n'));
  });

  await check('Refused access: roles without fund powers get no pages or navigation; Ministry sees aggregates only', async () => {
    await switchTo(demo1, 'gate-verifier@temple-a');
    const res = await demo1.goto(base + '/temple/donations', { waitUntil: 'load' });
    assert.equal(res.status(), 404);
    await demo1.goto(base + '/temple', { waitUntil: 'load' });
    assert.doesNotMatch(await text(demo1), /Donations and hundi/);
    await switchTo(demo1, 'donation-counter-worker@temple-b');
    const foreign = await demo1.goto(base + '/temple/donations/receipts/' + receipt.id, { waitUntil: 'load' });
    assert.equal(foreign.status(), 403);
    await approver.goto(base + '/ministry/funds', { waitUntil: 'load' });
    const page = await text(approver);
    assert.doesNotMatch(page, /Ananya/);
    await shot(approver, '19-ministry-aggregates');
  });

  await check('Ticketing and identity pages still load for their roles', async () => {
    await switchTo(demo1, 'cashier@temple-a');
    assert.equal((await demo1.goto(base + '/temple/counter', { waitUntil: 'load' })).status(), 200);
    await switchTo(demo1, 'executive-officer@temple-a');
    assert.equal((await demo1.goto(base + '/temple/catalogue', { waitUntil: 'load' })).status(), 200);
    assert.equal((await demo1.goto(base + '/temple/access', { waitUntil: 'load' })).status(), 200);
    await demo1.goto(base + '/temple', { waitUntil: 'load' });
    assert.match(await text(demo1), /Donations and hundi/);
    await shot(demo1, '20-temple-overview-eo');
  });
  await check('no uncaught page errors', async () => { assert.deepEqual(errors, []); });
} finally {
  await browser.close();
  demo.kill();
}
console.log(JSON.stringify({ receipt: receipt.number, opening: opening.number, screenshots: out, results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);
