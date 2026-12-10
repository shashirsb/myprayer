// Chrome journey for the estate lifecycle and revenue office (pre-GCP batch 5: M09-01 … M09-03) against its own local demo (synthetic
// roster, estate seed for temples A and B with the batch 5 lifecycle examples; isolated development only): the clerk opens the seeded hall
// auction, records a second bid in the record drawer and is shown why they cannot close it (the server refuses them) → a different appointed
// administrator closes and awards it → the shop lease drawer shows the deed, the held deposit, the arrears notice and the SAMPLE late fee →
// the accountant opens a rent receipt with its QR code, prints the original then a duplicate with a reason → the public verification page
// confirms the receipt without the lessee and rejects a forged code → the accountant imports a mock bank statement; the importer is blocked
// from clearing it, a second accountant clears the unmatched line → the estate journal goes to the local sandbox once; the clerk is refused
// → the record and receipt trails show allowed and refused steps → temple B is refused every temple A record, receipt and statement.
// Departmental values (LR-9 … LR-18) are provisional demo defaults, not policy. Screenshots go to OUT (default /tmp/estate-lifecycle-shots).
// Usage: node dev/browser/estate-lifecycle-ui.mjs   (puppeteer-core must be resolvable; CHROME_BIN optional; UI_PORT default 8094)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8094), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/estate-lifecycle-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_ESTATE_SEED: 'local' }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, error: String(e.stack ?? e.message).slice(0, 900) }); } };
{
  let healthy = false;
  for (let i = 0; i < 80 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(250); }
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
  await page.select('#assignment-form select', assignment);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
  await wait(300);
  return page;
}
const shot = async (page, name, fullPage = false) => { await page.screenshot({ path: `${out}/${name}.png`, fullPage }); shotsTaken.push(name); };
const D = 'dialog[open]';
const submitIn = async (page, formName) => { await page.click(`${D} form[data-form="${formName}"] button[type=submit]`); await wait(1000); };
const formError = (page, formName) => page.$eval(`${D} form[data-form="${formName}"] [data-form-error]`, el => el.textContent).catch(() => '');
const fill = async (page, formName, values) => { for (const [k, v] of Object.entries(values)) { const sel = `${D} form[data-form="${formName}"] [name="${k}"]`; await page.$eval(sel, el => { el.value = ''; }); await page.type(sel, String(v)); } };
const setValue = (page, formName, name, value) => page.$eval(`${D} form[data-form="${formName}"] [name="${name}"]`, (el, v) => { el.value = v; }, value);
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path, body);
const getJson = (page, path) => page.evaluate(async p => { const r = await fetch(p); return { status: r.status, body: await r.json().catch(() => ({})) }; }, path);
const open = (page, url) => page.goto(base + url, { waitUntil: 'load' });
const state = {};

const outcomes = async page => page.$$eval(`${D} [data-event-outcome]`, els => els.map(e => e.dataset.eventOutcome));
const recordLinks = async page => page.$$eval(`${D} a[data-estate-record]`, els => els.map(a => ({ number: a.dataset.estateRecord, href: a.getAttribute('href'), row: a.closest('tr')?.textContent ?? '' })));
const yesterday = new Date(Date.now() + 5.5 * 3_600_000 - 86_400_000).toISOString().slice(0, 10);

try {
  const clerk = await person('demo-asset-custodian', 'asset-custodian@temple-a');
  const approver = await person('demo-tariff-approver', 'appointed-administrator@temple-a');
  const accountant = await person('demo', 'accountant@temple-a');
  const accountant2 = await person('demo-sanitation-accountant', 'accountant@temple-a');
  const clerkB = await person('demo-asset-custodian', 'asset-custodian@temple-b');
  const accountantB = await person('demo', 'accountant@temple-b');
  const overview = (await getJson(clerk, '/v1/estate')).body;
  const hall = overview.properties.find(p => p.kind === 'hall'), garden = overview.properties.find(p => p.kind === 'agricultural-land');
  const shop = overview.leases.find(l => l.status === 'active' && /Flowers/.test(l.lessee?.name ?? ''));
  assert.ok(hall && garden && shop, 'seeded hall, garden and shop lease');

  await check('M09-01 auction: the clerk records a second bid in the record drawer; as the opener they see the block and the server refuses them', async () => {
    await open(clerk, '/temple/estate/properties/' + hall.id);
    await clerk.waitForSelector(`${D} [data-property-detail]`, { visible: true });
    const auction = (await recordLinks(clerk)).find(r => /Auction/.test(r.row));
    assert.ok(auction, 'auction listed in the property drawer');
    state.auctionUrl = auction.href; state.auctionId = auction.href.split('/').pop();
    await shot(clerk, '01-hall-property-lifecycle', true);
    await open(clerk, state.auctionUrl);
    await clerk.waitForSelector(`${D} [data-estate-record-detail$=":auction:open"]`, { visible: true });
    assert.equal(await clerk.$$eval(`${D} [data-auction-bids] tbody tr`, rows => rows.length), 1);
    await fill(clerk, 'bid-record', { bidderName: 'Synthetic Function Services', amount: '16500' });
    await shot(clerk, '02-auction-bid-filled');
    await submitIn(clerk, 'bid-record');
    await open(clerk, state.auctionUrl);
    await clerk.waitForSelector(`${D} [data-auction-bids]`, { visible: true });
    assert.equal(await clerk.$$eval(`${D} [data-auction-bids] tbody tr`, rows => rows.length), 2);
    assert.ok(await clerk.$(`${D} [data-decide-blocked]`), 'opener sees why they cannot decide');
    assert.equal(await clerk.$(`${D} form[data-form="auction-approve"]`), null);
    const refused = await api(clerk, '/v1/estate/auctions/close', { auction: state.auctionId, decision: 'close', reason: 'Closing my own auction' });
    assert.equal(refused.status, 403, JSON.stringify(refused.body));
    await shot(clerk, '03-auction-two-bids-blocked', true);
  });

  await check('M09-01 auction: a different appointed administrator closes and awards it to the highest bidder', async () => {
    await open(approver, state.auctionUrl);
    await approver.waitForSelector(`${D} form[data-form="auction-approve"]`, { visible: true });
    await fill(approver, 'auction-approve', { reason: 'Two bidders; highest bid above the reserve (synthetic)' });
    await submitIn(approver, 'auction-approve');
    await open(approver, state.auctionUrl);
    await approver.waitForSelector(`${D} [data-estate-record-detail$=":auction:awarded"]`, { visible: true });
    assert.match(await approver.$eval(`${D} [data-auction-winner]`, el => el.textContent), /Synthetic Function Services/);
    const o = await outcomes(approver);
    for (const x of ['estate.auction.bid:allowed', 'estate.auction.awarded:allowed']) assert.ok(o.includes(x), x + ' in ' + o.join(','));
    assert.ok(o.some(x => x.startsWith('estate.auction.close:refused:')), 'the clerk refusal is in the trail: ' + o.join(','));
    await shot(approver, '04-auction-awarded-trail', true);
  });

  await check('M09-01/02 shop lease drawer: deed, held deposit, arrears notice and SAMPLE late fee; garden encroachment reported', async () => {
    await open(clerk, '/temple/estate/leases/' + shop.id);
    await clerk.waitForSelector(`${D} [data-lease-lifecycle]`, { visible: true });
    assert.equal(await clerk.$eval(`${D} [data-lease-deed]`, el => el.dataset.leaseDeed), 'SYN-DEED-0001');
    const rows = (await recordLinks(clerk)).map(r => r.row).join(' | ');
    for (const kind of ['Security deposit', 'Notice', 'Charge (SAMPLE)']) assert.ok(rows.includes(kind), kind + ' in ' + rows);
    assert.match(await clerk.$eval(D, el => el.textContent), /SAMPLE/);
    state.receiptHref = await clerk.$eval(`${D} a[data-receipt]`, a => a.getAttribute('href'));
    await shot(clerk, '05-shop-lease-lifecycle', true);
    await open(clerk, '/temple/estate/properties/' + garden.id);
    await clerk.waitForSelector(`${D} [data-property-detail]`, { visible: true });
    const enc = (await recordLinks(clerk)).find(r => /Encroachment/.test(r.row));
    assert.ok(enc); state.encroachmentUrl = enc.href;
    await open(clerk, enc.href);
    await clerk.waitForSelector(`${D} [data-estate-record-detail*=":encroachment:"]`, { visible: true });
    await shot(clerk, '06-garden-encroachment', true);
  });

  await check('M09-03 receipt drawer: QR code, original then a numbered duplicate with a reason; the clerk cannot print', async () => {
    await open(accountant, state.receiptHref);
    await accountant.waitForSelector(`${D} [data-receipt-qr] svg`, { visible: true });
    state.qr = await accountant.$eval(`${D} [data-qr]`, el => el.textContent);
    state.receiptId = state.receiptHref.split('/').pop();
    assert.match(state.qr, /^\/verify\/rent-receipt\?r=.+&t=[A-Za-z0-9_-]{16}$/);
    await submitIn(accountant, 'receipt-print');
    await open(accountant, state.receiptHref);
    await accountant.waitForSelector(`${D} form[data-form="receipt-print"] [name=reason]`, { visible: true });
    await fill(accountant, 'receipt-print', { reason: 'Lessee asked for a second copy (synthetic)' });
    await submitIn(accountant, 'receipt-print');
    await open(accountant, state.receiptHref);
    await accountant.waitForSelector(`${D} [data-receipt-prints]`, { visible: true });
    assert.equal(await accountant.$$eval(`${D} [data-receipt-prints] tbody tr`, r => r.length), 2);
    assert.match(await accountant.$eval(`${D} [data-receipt-prints]`, el => el.textContent), /Duplicate/);
    const clerkPrint = await api(clerk, '/v1/estate/receipts/print', { receipt: state.receiptId, reason: 'Clerk print attempt' });
    assert.equal(clerkPrint.status, 403);
    await shot(accountant, '07-receipt-qr-prints', true);
  });

  await check('M09-03 public verification page: genuine receipt without the lessee; a forged code is not verified', async () => {
    const page = await (await browser.createBrowserContext()).newPage();
    page.on('pageerror', e => errors.push('public: ' + String(e)));
    await page.setViewport({ width: 420, height: 900 });
    await open(page, state.qr);
    const verified = await page.$eval('[data-receipt-verified]', el => el.dataset.receiptVerified);
    assert.notEqual(verified, 'no');
    assert.doesNotMatch(await page.$eval('body', el => el.textContent), /Synthetic Flowers/);
    await shot(page, '08-public-receipt-verified', true);
    await open(page, state.qr.replace(/t=[^&]+$/, 't=AAAAAAAAAAAAAAAA'));
    assert.equal(await page.$eval('[data-receipt-verified]', el => el.dataset.receiptVerified), 'no');
    await shot(page, '09-public-receipt-forged', true);
  });

  await check('M09-03 mock bank statement: the importer is blocked from clearing; a second accountant clears the line; the clerk cannot import', async () => {
    await open(accountant, '/temple/estate/bank');
    await accountant.waitForSelector(`${D} form[data-form="statement-import"]`, { visible: true });
    await fill(accountant, 'statement-import', { statementRef: 'SYN-STMT-UI-01', lines: `${yesterday},250.00,SYN-UNKNOWN-UI,Unidentified credit` });
    await shot(accountant, '10-statement-import-filled');
    await submitIn(accountant, 'statement-import');
    await open(accountant, '/temple/estate/bank');
    await accountant.waitForSelector(`${D} [data-statement-status="${''}"], ${D} [data-statement-status]`, { visible: true });
    const status = await accountant.$$eval(`${D} [data-statement-status]`, els => els.map(e => e.dataset.statementStatus));
    assert.ok(status.some(s => s.endsWith(':exceptions')), status.join(','));
    state.statementHref = await accountant.$eval(`${D} a[data-statement]`, a => a.getAttribute('href'));
    await open(accountant, state.statementHref);
    await accountant.waitForSelector(`${D} [data-clear-blocked]`, { visible: true });
    await shot(accountant, '11-statement-importer-blocked', true);
    assert.equal((await api(clerk, '/v1/estate/bank/statements', { requestKey: 'stm-ui-clerk-0001', statementRef: 'SYN-STMT-UI-02', lines: `${yesterday},1.00,X1,Clerk` })).status, 403);
    await open(accountant2, state.statementHref);
    await accountant2.waitForSelector(`${D} form[data-form="line-clear-1"]`, { visible: true });
    await accountant2.select(`${D} form[data-form="line-clear-1"] [name=action]`, 'exclude');
    await fill(accountant2, 'line-clear-1', { reason: 'Hundi deposit, not estate money (synthetic)' });
    await submitIn(accountant2, 'line-clear-1');
    await open(accountant2, '/temple/estate/bank');
    await accountant2.waitForSelector(`${D} [data-statement-status]`, { visible: true });
    const after = await accountant2.$$eval(`${D} [data-statement-status]`, els => els.map(e => e.dataset.statementStatus));
    assert.ok(after.every(s => s.endsWith(':reconciled')), after.join(','));
    await shot(accountant2, '12-statement-reconciled', true);
  });

  await check('M09-03 journal export to the local sandbox once; the clerk is refused; nothing left unexported', async () => {
    assert.equal((await api(clerk, '/v1/estate/exports', { requestKey: 'exp-ui-clerk-0001' })).status, 403);
    await open(accountant, '/temple/estate/bank');
    await accountant.waitForSelector(`${D} form[data-form="estate-export"]`, { visible: true });
    await submitIn(accountant, 'estate-export');
    await open(accountant, '/temple/estate/bank');
    await accountant.waitForSelector(`${D} [data-export-status]`, { visible: true });
    const st = await accountant.$$eval(`${D} [data-export-status]`, els => els.map(e => e.dataset.exportStatus));
    assert.deepEqual(st, ['sent']);
    assert.equal((await getJson(accountant, '/v1/estate/bank')).body.unexported, 0);
    assert.equal((await api(accountant, '/v1/estate/exports', { requestKey: 'exp-ui-again-0001' })).body.error, 'nothing_to_export');
    await shot(accountant, '13-journal-exported', true);
  });

  await check('Receipt drawer after printing: original and duplicate copies listed with who printed them', async () => {
    await open(accountant, state.receiptHref);
    await accountant.waitForSelector(`${D} [data-receipt-detail]`, { visible: true });
    const text = await accountant.$eval(D, el => el.textContent);
    assert.match(text, /Original/); assert.match(text, /Duplicate/);
    await shot(accountant, '14-receipt-after-prints', true);
  });

  await check('Temple B: refused temple A auction, encroachment, receipt and statement (403), and its own estate shows none of them', async () => {
    for (const [page, url] of [[clerkB, state.auctionUrl], [clerkB, state.encroachmentUrl], [accountantB, state.receiptHref], [accountantB, state.statementHref]]) {
      assert.equal((await page.goto(base + url)).status(), 403, url);
    }
    await shot(accountantB, '15-temple-b-refused-statement');
    assert.equal((await api(clerkB, '/v1/estate/auctions/bids', { auction: state.auctionId, requestKey: 'bid-ui-b-0001', bidderName: 'Other Temple', amount: '20000' })).status, 403);
    await open(clerkB, '/temple/estate');
    const text = await clerkB.$eval('main', el => el.textContent);
    assert.doesNotMatch(text, /Kalyana mantapa|Arecanut garden|Synthetic Flowers/);
    await shot(clerkB, '16-temple-b-estate', true);
  });
  assert.deepEqual(errors, [], 'no page errors');
} catch (error) {
  results.push({ name: 'journey aborted', ok: false, error: String(error.stack ?? error).slice(0, 800) });
} finally {
  await browser.close(); demo.kill();
  console.log(JSON.stringify({ state, results, shots: shotsTaken, pageErrors: errors }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);
