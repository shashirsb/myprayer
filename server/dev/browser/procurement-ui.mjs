// Chrome journey for pre-GCP batch 4 (M07-01, M07-03, M16-02/03, M08-03, M12-02 screens) against its own local demo (synthetic roster, simulated
// payouts; isolated development only). Setup through the APIs (two-person module activation: tenders, prasada and procurement at temple A, tenders
// only at temple B; a verified goods vendor; an ingredient; a published tender). Then in the browser:
//   accountant records a budget head (form) → the kitchen lead has no budget form → the approver approves it (form) → the kitchen lead raises an
//   indent (form) → the approver approves it → the buyer records a quotation and prepares the order (forms) → the approver approves the order →
//   storekeeper receipt (API) → an invoice at the wrong rate becomes an exception, the corrected one matches → the accountant cannot approve
//   (refused) → finance approves (form) → the accountant releases the simulated payment (form) → the journal is balanced → the order's lineage
//   shows allowed and refused events → temple B sees nothing of A and is refused on A's records and on procurement writes → tender market: the
//   bidder's staff ask a clarification (form), the officer answers (form), the public notice shows it without the asker, staff bound to another
//   tender get nothing → the maintenance bills page shows the separate module gate.
// Screenshots go to OUT (default /tmp/procurement-shots).
// Usage: node dev/browser/procurement-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8095)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8095), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/procurement-shots';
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
const ist = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + n * 86400000));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const errors = [], shotsTaken = [];
async function as(login, assignment) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 1440, height: 900 });
  page.on('pageerror', e => errors.push(login + ': ' + String(e)));
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  for (let i = 0; i < 3; i++) {
    const s = await page.evaluate(async (l, p) => (await fetch('/v1/dev/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: l, password: p }) })).status, login, password);
    if (s === 200) break;
    if (s !== 429 || i === 2) throw new Error('sign-in ' + login + ' ' + s);
    await wait(61_000);
  }
  const a = await page.evaluate(async x => (await fetch('/v1/assignment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assignment: x }) })).status, assignment);
  if (a !== 200) throw new Error('assignment ' + assignment + ' ' + a);
  return page;
}
const api = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, url, body);
const getJson = (page, url) => page.evaluate(async u => { const r = await fetch(u); return { status: r.status, body: await r.json().catch(() => ({})) }; }, url);
const status = (page, url) => page.evaluate(async u => (await fetch(u)).status, url);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const shot = async (page, name, fullPage = true) => { await page.screenshot({ path: `${out}/${name}.png`, fullPage }); shotsTaken.push(name); };
const ok = async (reply, codes = [200, 201]) => { const r = await reply; assert.ok(codes.includes(r.status), JSON.stringify(r)); return r.body; };
const has = async (page, selector) => !!(await page.$(selector));
// Fill a drawer form (inputs, textareas and selects by name) and submit it; resolves after the page settles.
async function submit(page, form, values = {}) {
  const sel = `form[data-form="${form}"]`;
  await page.waitForSelector(sel);
  // A record with several actions shows them as tabs; open the one that holds this form.
  await page.$eval(sel, el => { const panel = el.closest('[role=tabpanel][hidden]'); if (panel) document.getElementById(panel.getAttribute('aria-labelledby'))?.click(); });
  await page.waitForSelector(sel, { visible: true });
  for (const [k, v] of Object.entries(values)) {
    if (k === 'rates') {
      for (const pair of v.split('\n')) {
        const [n, rate] = pair.split('=');
        await page.type(`${sel} [data-line="${n}"]`, rate);
      }
      continue;
    }
    if (k === 'lines' && form === 'indent-raise') {
      // One row per line: item; quantity; rate, and for other goods also name; unit. Name and unit show only once other goods are chosen.
      for (const [n, line] of v.split('\n').entries()) {
        const [item, quantity, rate, name, unit] = line.split(';').map(x => x.trim());
        if (n) await page.click(`${sel} .staff-rows > button`);
        const row = (await page.$$(`${sel} .staff-row`))[n];
        await (await row.$('select')).select(item);
        const fields = [];
        for (const el of await row.$$('input,select')) if (await el.evaluate(x => !x.disabled && !x.closest('[hidden]'))) fields.push(el);
        assert.equal(fields.length, name ? 5 : 3);
        const cells = name ? [item, name, unit, quantity, rate] : [item, quantity, rate];
        for (const [i, field] of fields.entries()) {
          if (i === 0) continue;
          if (await field.evaluate(el => el.tagName === 'SELECT')) await field.select(cells[i]); else await field.type(cells[i]);
        }
      }
      if (v.includes('goods:')) await shot(page, 'g02-ask-to-buy-mixed', false);
      continue;
    }
    if (k === 'lines') {
      const cells = v.split(/[=@+]/).map(x => x.trim());
      const fields = await page.$$(`${sel} .staff-row :is(input,select)`);
      assert.equal(fields.length, cells.length);
      for (const [i,field] of fields.entries()) {
        if (await field.evaluate(el => el.tagName === 'SELECT')) await field.select(cells[i]);
        else await field.type(cells[i]);
      }
      continue;
    }
    const f = `${sel} [name="${k}"]:enabled`; // a form may hold one field per kind of goods; only the chosen kind's is enabled
    const [tag, type] = await page.$eval(f, el => [el.tagName, el.type]);
    if (tag === 'SELECT') await page.select(f, String(v));
    else if (type === 'date' || type === 'time') await page.$eval(f, (el, x) => { el.value = x; }, String(v));
    else { await page.$eval(f, el => { el.value = ''; }); await page.type(f, String(v)); }
  }
  await page.click(`${sel} button[type=submit]`);
  await wait(1500);
  return page.$eval(`${sel} [data-form-error]`, el => el.textContent.trim()).catch(() => '');
}
const state = {};

try {
  // ---- Setup (APIs) ----
  const operator = await as('demo-registry-operator', 'registry-operator@syn-state');
  const regApprover = await as('demo-registry-approver', 'registry-approver@syn-state@syn-dist-1');
  const activate = async (temple, module) => {
    const change = (await ok(api(operator, '/v1/hospitality/module/propose', { temple, module, state: 'active', reason: 'Batch 4 journey setup' }))).change;
    await ok(api(regApprover, '/v1/hospitality/module/decide', { change: change.id, decision: 'approve', reason: 'Batch 4 journey setup' }));
  };
  for (const m of ['tenders', 'prasada', 'procurement']) await activate('syn-temple-a', m);
  await activate('syn-temple-b', 'tenders');
  const kitchen = await as('demo', 'kitchen-lead@temple-a');
  const approver = await as('demo-tariff-approver', 'appointed-administrator@temple-a');
  const buyer = await as('demo-tender-officer', 'procurement-officer@temple-a');
  const accountant = await as('demo-tender-accountant', 'accountant@temple-a');
  const finance = await as('demo-finance-approver', 'finance-approver@temple-a');
  const keeper = await as('demo-asset-custodian', 'asset-custodian@temple-a');
  const vendor = (await ok(api(buyer, '/v1/tenders/vendors', { requestKey: 'b4-ui-ven-0001', name: 'Synthetic Supplies 1', registrationRef: 'SYN-REG-3001', city: 'Mysuru', categories: 'goods' }))).vendor;
  await ok(api(approver, '/v1/tenders/vendors/verify', { vendor: vendor.id, outcome: 'verified', note: 'Synthetic verification' }));
  const rice = (await ok(api(kitchen, '/v1/kitchen/ingredients', { code: 'RICEB4', name: 'Synthetic rice', unit: 'g' }))).ingredient;
  state.vendor = vendor.id; state.rice = rice.id;

  await check('budget head: the accountant records it in the drawer; the kitchen lead has no form; the approver approves it', async () => {
    await open(kitchen, '/temple/procurement/budgets');
    assert.equal(await has(kitchen, 'form[data-form="budget-record"]'), false);
    await open(accountant, '/temple/procurement/budgets');
    await shot(accountant, 'p01-budget-drawer');
    assert.equal(await submit(accountant, 'budget-record', { head: 'KITCHEN', name: 'Kitchen provisions', fiscalYear: '2026-27', amount: '40000' }), '');
    await open(approver, '/temple/procurement/budgets');
    assert.equal(await submit(approver, 'budget-decide', { decision: 'approve', reason: 'Synthetic allotment approval' }), '');
    await open(accountant, '/temple/procurement');
    assert.ok(await has(accountant, '[data-budget="KITCHEN"]'));
    await shot(accountant, 'p02-board-budget-approved');
  });

  await check('indent, quotation and priced order through the drawers; the raiser cannot approve their own indent', async () => {
    await open(kitchen, '/temple/procurement/indents');
    assert.equal(await submit(kitchen, 'indent-raise', { purpose: 'Anna dana rice for the week', requiredBy: ist(10), lines: `ingredient:${rice.id}; 10000; 0.50` }), '');
    const board = (await getJson(accountant, '/v1/procurement')).body;
    state.indent = board.indents[0].id;
    assert.equal(await has(kitchen, 'form[data-form="indent-decide"]'), false);
    assert.equal((await api(kitchen, '/v1/procurement/indents/decide', { indent: state.indent, decision: 'approve', reason: 'Own indent' })).status, 403);
    await open(approver, '/temple/procurement/indents');
    await shot(approver, 'p03-indent-to-approve');
    assert.equal(await submit(approver, 'indent-decide', { indent: state.indent, decision: 'approve', reason: 'Synthetic indent approval' }), '');
    await open(buyer, '/temple/procurement/indents');
    assert.equal(await submit(buyer, 'quote-record', { indent: state.indent, vendor: vendor.id, quoteRef: 'Q-SYN-0001', conflict: 'none', validUntil: ist(20), rates: '1=0.50' }), '');
    const q = (await getJson(accountant, '/v1/procurement')).body.quotes[0];
    await open(buyer, '/temple/procurement/indents');
    assert.equal(await submit(buyer, 'order-prepare', { indent: state.indent, source: 'quotes', quote: q.id }), '');
    await open(approver, '/temple/procurement/indents');
    assert.equal(await submit(approver, 'order-decide', { decision: 'approve', reason: 'Single quotation below the value' }), '');
    const o = (await getJson(accountant, '/v1/procurement')).body.orders[0];
    assert.equal(o.status, 'approved'); assert.deepEqual([o.netMinor, o.taxMinor], [500000, 25000]);
    state.order = o.id;
    await open(accountant, '/temple/procurement');
    await shot(accountant, 'p04-board-order-approved');
  });

  await check('three-way match: the wrong rate is an exception; the corrected invoice matches; the accountant cannot approve; finance approves; payment released', async () => {
    const o = (await getJson(accountant, '/v1/procurement/order?id=' + state.order)).body.order;
    await ok(api(keeper, '/v1/stores/receipts', { request: o.lines[0].requestId, requestKey: 'b4-ui-grn-0001', supplier: 'Synthetic Supplies 1', supplierRef: 'DC-SYN-1', supplierLot: 'RL-1', receivedQty: 10000, acceptedQty: 10000, rejectedQty: 0 }));
    await open(accountant, '/temple/procurement/invoices');
    assert.equal(await submit(accountant, 'invoice-record', { order: state.order, vendorInvoiceRef: 'SI-SYN-BAD', invoiceDay: ist(0), lines: '1=10000@0.55+275' }), '');
    await open(accountant, '/temple/procurement');
    assert.ok(await has(accountant, '[data-invoice$=":exception"]'));
    await shot(accountant, 'p05-invoice-exception');
    await open(accountant, '/temple/procurement/invoices');
    assert.equal(await submit(accountant, 'invoice-record', { order: state.order, vendorInvoiceRef: 'SI-SYN-GOOD', invoiceDay: ist(0), lines: '1=10000@0.50+250' }), '');
    const inv = (await getJson(accountant, '/v1/procurement')).body.invoices.find(i => i.vendorInvoiceRef === 'SI-SYN-GOOD');
    assert.equal(inv.status, 'matched');
    state.invoice = inv.id;
    assert.equal(await has(accountant, 'form[data-form="invoice-decide"]'), false);
    assert.equal((await api(accountant, '/v1/procurement/invoices/decide', { invoice: inv.id, decision: 'approve', reason: 'Own approval' })).status, 403);
    await open(finance, '/temple/procurement/invoices');
    assert.equal(await submit(finance, 'invoice-decide', { invoice: inv.id, decision: 'approve', reason: 'Three-way match clean' }), '');
    await open(accountant, '/temple/procurement/invoices');
    assert.equal(await submit(accountant, 'invoice-release', { invoice: inv.id }), '');
    const b = (await getJson(accountant, '/v1/procurement')).body;
    assert.equal(b.invoices.find(i => i.id === inv.id).status, 'paid');
    assert.equal(b.journalBalanced, true);
    assert.deepEqual(b.journal.map(e => e.kind).sort(), ['supplier_invoice', 'supplier_payment']);
    await open(accountant, '/temple/procurement');
    assert.ok(await has(accountant, '[data-invoice$=":paid"]'));
    await shot(accountant, 'p06-paid-and-journal');
  });

  // GK-1 (Shashi 2026-12-19): procurement is for every kind of goods, not only the kitchen.
  const words = (page, sel) => page.$eval(sel, el => el.innerText);
  await check('any goods, quick request: an LED request has no kitchen words for the storekeeper', async () => {
    const eo = await as('demo', 'executive-officer@temple-a');
    await open(eo, '/temple/stores/requests/new');
    await eo.waitForSelector('[data-kind-switch]', { visible: true });
    await shot(eo, 'g01-new-request', false);
    assert.equal(await submit(eo, 'request-create', { kind: 'electrical', item: 'LED tube 20W', quantity: '12', purpose: 'Corridor lights' }), '');
    const r = (await getJson(eo, '/v1/stores')).body.requests.find(x => x.ingredientName === 'LED tube 20W');
    assert.ok(r);
    await ok(api(approver, '/v1/stores/requests/decide', { request: r.id, decision: 'approve', reason: 'Needed for the corridor' }));
    await open(keeper, '/temple/stores/requests/' + r.id);
    assert.doesNotMatch(await words(keeper, '[data-request-path]'), /kitchen/i);
    await shot(keeper, 'g03-receive-tubes', false);
  });

  await check('any goods, priced order: rice and LED bulbs on one order, then the bulbs are handed out', async () => {
    await open(kitchen, '/temple/procurement/indents');
    assert.equal(await submit(kitchen, 'indent-raise', { purpose: 'Rice and hall lights', requiredBy: ist(10), lines: `ingredient:${rice.id}; 1000; 0.50\ngoods:electrical; 40; 90; LED bulb 9W; piece` }), '');
    const ind = (await getJson(accountant, '/v1/procurement')).body.indents.find(i => i.purpose === 'Rice and hall lights');
    assert.deepEqual(ind.lines.map(l => [l.kind, l.name, l.unit, l.quantity]), [['ingredient', 'Synthetic rice', 'g', 1000], ['goods', 'LED bulb 9W', 'piece', 40]]);
    await ok(api(approver, '/v1/procurement/indents/decide', { indent: ind.id, decision: 'approve', reason: 'Within the budget' }));
    const q = (await ok(api(buyer, '/v1/procurement/quotes', { requestKey: 'gk-ui-qot-0001', indent: ind.id, vendor: vendor.id, quoteRef: 'Q-GK-1', conflict: 'none', validUntil: ist(20), rates: { 1: '0.50', 2: '90' } }))).quote;
    const po = (await ok(api(buyer, '/v1/procurement/orders', { requestKey: 'gk-ui-ord-0001', indent: ind.id, quote: q.id }))).order;
    const lines = (await ok(api(approver, '/v1/procurement/orders/decide', { order: po.id, decision: 'approve', reason: 'Within the budget' }))).order.lines;
    const receive = (n, qty, lot) => ok(api(keeper, '/v1/stores/receipts', { request: lines[n].requestId, requestKey: 'gk-ui-grn-000' + n, supplier: 'Synthetic Supplies 1', supplierRef: 'DC-GK-' + n, supplierLot: lot, receivedQty: qty, acceptedQty: qty, rejectedQty: 0 }));
    await receive(0, 1000, 'RL-GK');
    const lot = (await receive(1, 40, '')).receipt.storesLotId;
    // The order knows the delivery came, so the accountant is asked for the bill.
    await open(accountant, '/temple/procurement');
    assert.ok(await has(accountant, `[data-work="bill:${ind.number}"]`));
    await open(accountant, '/temple/procurement/orders/' + po.id);
    await shot(accountant, 'g04-order-received', false);
    await open(keeper, '/temple/stores/lots/' + lot);
    assert.equal(await submit(keeper, 'goods-handout', { quantity: '40', handedTo: 'Electrician Ravi, main hall' }), '');
    const iss = (await getJson(keeper, '/v1/stores')).body.issues.find(i => i.storesLotId === lot);
    await open(keeper, '/temple/stores/lineage?ref=' + encodeURIComponent(iss.number));
    await keeper.waitForSelector('[data-lineage-root]');
    const trace = await keeper.$eval('[data-lineage-root]', el => el.parentElement.innerText);
    assert.match(trace, /Electrician Ravi/);
    assert.doesNotMatch(trace, /kitchen|cooked|every gram/i);
    await shot(keeper, 'g05-trace-bulbs', false);
    await keeper.setViewport({ width: 390, height: 844 });
    await open(keeper, '/temple/stores');
    assert.equal(await keeper.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false);
    await shot(keeper, 'g06-stores-phone', false);
    await keeper.setViewport({ width: 1440, height: 900 });
  });

  await check('order lineage: the drawer shows the audit trail with allowed and refused events', async () => {
    await open(accountant, '/temple/procurement/orders/' + state.order);
    await accountant.waitForSelector('[data-order-events]');
    const text = await accountant.$eval('[data-order-events]', el => el.textContent);
    assert.match(text, /procurement\.order\.approve/); assert.match(text, /procurement\.invoice\.pay/); assert.match(text, /denied/);
    await shot(accountant, 'p07-order-lineage');
  });

  await check('temple B: nothing of temple A on its board; refused on A\'s order and invoice; procurement writes refused (module not active)', async () => {
    const accountantB = await as('demo-tender-accountant', 'accountant@temple-b');
    const financeB = await as('demo-finance-approver', 'finance-approver@temple-b');
    await open(accountantB, '/temple/procurement');
    assert.equal(await has(accountantB, '[data-order]'), false);
    assert.ok(await has(accountantB, '[data-procurement-module]'));
    await shot(accountantB, 'p08-temple-b-board');
    assert.equal(await status(accountantB, '/v1/procurement/order?id=' + state.order), 404);
    assert.equal((await api(financeB, '/v1/procurement/invoices/decide', { invoice: state.invoice, decision: 'reject', reason: 'Not my temple' })).status, 403);
    const w = await api(accountantB, '/v1/procurement/budgets', { requestKey: 'b4-ui-bgt-b-001', head: 'KITCHEN', name: 'Kitchen', amount: 1000 });
    assert.equal(w.body.error, 'procurement_module_not_active');
  });

  await check('tender market: a bidder\'s staff ask a clarification, the officer answers in the drawer; the public notice shows it without the asker', async () => {
    const sanction = approver;
    const t = (await ok(api(buyer, '/v1/tenders', { requestKey: 'b4-ui-tnd-0001', code: 'TND-1', title: 'Repair of the prakara wall', scope: 'Repair the plinth and repaint the outer wall (synthetic).', category: 'works',
      items: 'PLINTH; Plinth repair; cum; 10; 2000\nPAINT; Wall painting; sqm; 100; 100', bidDueDay: ist(9), bidDueTime: '15:00' }))).tender;
    await ok(api(buyer, '/v1/tenders/route', { tender: t.id }));
    await ok(api(sanction, '/v1/tenders/sanction', { tender: t.id, decision: 'approve', reason: 'Synthetic sanction of the estimate' }));
    await ok(api(buyer, '/v1/tenders/publish', { tender: t.id }));
    await ok(api(buyer, '/v1/tenders/vendors', { requestKey: 'b4-ui-ven-0002', name: 'Synthetic Builders 1', registrationRef: 'SYN-REG-1001', city: 'Mysuru', categories: 'works' }));
    const vs = (await getJson(buyer, '/v1/tenders/vendors')).body;
    const builder = (vs.vendors ?? vs).find?.(v => v.registrationRef === 'SYN-REG-1001');
    if (builder) await ok(api(sanction, '/v1/tenders/vendors/verify', { vendor: builder.id, outcome: 'verified', note: 'Synthetic verification' }));
    state.tender = t.id;
    const staff = await as('demo-tender-vendor-1', 'works-contractor@temple-a:TND-1');
    await open(staff, '/temple/tender-market/tender/' + t.id);
    await shot(staff, 'p09-bidder-controls');
    assert.equal(await submit(staff, 'clarification-ask', { question: 'Is lime mortar required for the plinth repair?' }), '');
    await open(buyer, '/temple/tender-market/tender/' + t.id);
    const form = await buyer.$eval('form[data-form^="clarification-answer-"]', el => el.dataset.form);
    assert.equal(await submit(buyer, form, { answer: 'Yes: lime mortar as per the heritage norms (synthetic).' }), '');
    await open(buyer, '/temple/tender-market/tender/' + t.id);
    assert.match(await buyer.$eval('[data-clarifications]', el => el.textContent), /lime mortar as per the heritage norms/);
    await shot(buyer, 'p10-officer-answered');
    const pub = await fetch(base + '/v1/public/temples/' + (await getJson(buyer, '/v1/procurement')).body.temple.registryCode + '/tenders').then(r => r.json());
    const notice = pub.tenders.find(x => x.title === 'Repair of the prakara wall');
    assert.equal(notice.clarifications.length, 1);
    assert.ok(!JSON.stringify(pub).includes('demo-tender-vendor'));
    const other = await as('demo-tender-vendor-1', 'works-contractor@temple-a:TND-2');
    await open(other, '/temple/tender-market/tender/' + t.id);
    assert.equal(await has(other, 'form[data-form="clarification-ask"]'), false);
    assert.equal(await status(other, '/v1/procurement/tender-controls?tender=' + t.id), 403);
  });

  await check('maintenance bills page: the separate module gate is shown; the accountant has no bill to pay yet', async () => {
    await open(accountant, '/temple/procurement/maintenance');
    assert.ok(await has(accountant, '[data-maintenance-module="not_requested"]'));
    await shot(accountant, 'p11-maintenance-gate');
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 900) });
} finally {
  await browser.close();
  demo.kill();
}
console.log(JSON.stringify({ state, results, shots: shotsTaken, pageErrors: errors }, null, 1));
if (results.some(r => !r.ok) || errors.length) process.exit(1);
