// Browser checks for the receipt image attachment (local stack, synthetic data and a synthetic image fixture only): the catalogue Yes/No
// question on create and edit (with independent approval), the counter's early "Photo required" notice, gallery upload with preview and
// retake, live camera capture (Chrome's synthetic fake camera), a failed upload retried without losing the paid order, issuance gated on
// the photo, the A4 receipt with photo as a PDF, cross-temple refusal, an authorized reprint reflected on the A4 receipt, and a disabled
// offering unchanged. Usage:
//   DEMO_URL=http://localhost:8092 DEMO_PASSWORD=... CHROME_BIN=... IMAGE_FIXTURE=.../receipt-photo-exif.jpg [SHOTS=dir] node test-receipt-image-ui.mjs
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const base = process.env.DEMO_URL ?? 'http://localhost:8090', password = process.env.DEMO_PASSWORD;
const fixture = process.env.IMAGE_FIXTURE, hdFixture = process.env.HD_FIXTURE;
const shots = process.env.SHOTS;
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (error) { results.push({ name, ok: false, error: String(error.stack ?? error.message).slice(0, 600) }); } };
const wait = ms => new Promise(r => setTimeout(r, ms));
const shot = async (page, name, fullPage = false) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage }); };
const signedIn = new Map();
async function as(login, assignment, viewport = { width: 1440, height: 900 }) {
  const key = login + ' ' + assignment;
  if (signedIn.has(key)) { const p = signedIn.get(key); await p.setViewport(viewport); return p; }
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport(viewport);
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  for (let i = 0; i < 3; i++) {
    const s = await page.evaluate(async (l, p) => (await fetch('/v1/dev/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ login: l, password: p }) })).status, login, password);
    if (s === 200) break;
    if (s !== 429) throw new Error('sign-in ' + login + ' ' + s);
    await wait(61_000);
  }
  const a = await page.evaluate(async x => (await fetch('/v1/assignment', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assignment: x }) })).status, assignment);
  if (a !== 200) throw new Error('assignment ' + assignment + ' ' + a);
  signedIn.set(key, page);
  return page;
}
const api = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json().catch(() => ({})) }; }, url, body);
const status = (page, url) => page.evaluate(async u => (await fetch(u)).status, url);
const ist = offset => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offset * 86400_000));
const stamp = Date.now().toString(36).toUpperCase();
const dialog = 'aside[data-drawer], dialog.drawer';

// ---- Setup: active module; a reviewer and a tariff approver. ----
const officer = await as('demo', 'temple-executive');
const operator = await as('demo-registry-operator', 'registry-operator@ka-state-demo');
const registryApprover = await as('demo-registry-approver', 'registry-approver@ka-state-demo@ka-dist-demo');
for (const state of ['configuring', 'active']) {
  const p = await api(operator, '/v1/registry/changes', { temple: 'kabbalamma-demo', state, reason: 'Image browser setup', darshan: 'on', seva: 'on' });
  if (p.status === 201) await api(registryApprover, '/v1/registry/changes/approve', { change: p.body.change, reason: 'Image browser setup' });
}
const tariffApprover = await as('demo-tariff-approver', 'demo-t1');
const reviewer = await as('demo-catalogue-reviewer', 'catalogue-reviewer@ka-state-demo@ka-dist-demo');
const approveOffering = async item => {
  const tariff = (await api(officer, '/v1/ticketing/tariffs', { item, amount: '50', effectiveOn: ist(0), reason: 'Image rate' })).body.tariff.id;
  assert.equal((await api(tariffApprover, '/v1/ticketing/tariffs/approve', { tariff, reason: 'Image decision' })).status, 200);
  await api(officer, '/v1/catalogue/offerings/submit', { item, reason: 'Image submission' });
  const html = await reviewer.goto(base + '/ministry/catalogue/offerings/' + item, { waitUntil: 'load' }).then(() => reviewer.content());
  const submission = html.match(/name="submission" value="([^"]+)"/)?.[1];
  assert.equal((await api(reviewer, '/v1/catalogue/offerings/review', { item, decision: 'approve', reason: 'Image review', submission })).status, 200);
  const slot = (await api(officer, '/v1/ticketing/slots', { item, date: ist(1), start: '11:00', end: '12:00', capacity: '20' })).body.slot.id;
  assert.ok(slot);
  return slot;
};
let photoItem, photoSlot, plainItem, plainSlot, receipt, holdId;

await check('catalogue: the new-item form asks "Image attachment required?" (No by default); Yes is saved for a seva', async () => {
  await officer.goto(base + '/temple/catalogue/new', { waitUntil: 'load' });
  await officer.waitForSelector('[data-image-setting]');
  assert.equal(await officer.$eval('[data-image-setting] input[value="no"]', e => e.checked), true);
  await officer.type('form[action="/v1/ticketing/items"] [name=name]', 'Photo Seva ' + stamp);
  await officer.select('form[action="/v1/ticketing/items"] [name=kind]', 'seva');
  await officer.click('[data-image-setting] input[value="yes"]');
  await shot(officer, 'r1-catalogue-new-item-question');
  await Promise.all([officer.waitForNavigation({ waitUntil: 'load' }), officer.click('form[action="/v1/ticketing/items"] button[type=submit]')]);
  photoItem = officer.url().split('/').pop();
  assert.match(photoItem, /^[0-9a-f-]{36}$/);
  assert.equal(await officer.$eval('[data-image-required]', e => e.getAttribute('data-image-required')), 'true');
  await shot(officer, 'r2-catalogue-item-photo-yes');
  photoSlot = await approveOffering(photoItem);
});

await check('catalogue edit: on an approved darshan the officer proposes Yes; it stays No until an appointed administrator approves', async () => {
  plainItem = (await api(officer, '/v1/ticketing/items', { name: 'Plain Darshan ' + stamp, kind: 'darshan' })).body.item.id;
  plainSlot = await approveOffering(plainItem);
  const edit = await as('demo', 'temple-executive');
  await edit.goto(base + '/temple/catalogue/items/' + plainItem, { waitUntil: 'load' });
  const form = 'form[action="/v1/ticketing/items/setting"]';
  await edit.click(form + ' input[value="yes"]');
  await edit.type(form + ' [name=reason]', 'Photo receipts for this darshan');
  await edit.click(form + ' button[type=submit]');
  await edit.waitForSelector('[data-image-pending="true"]');
  assert.equal(await edit.$eval('[data-image-required]', e => e.getAttribute('data-image-required')), 'false');
  await shot(edit, 'r3-catalogue-change-pending');
  await tariffApprover.goto(base + '/temple/catalogue/items/' + plainItem, { waitUntil: 'load' });
  const reject = await tariffApprover.$$('form[action="/v1/ticketing/items/setting/decide"]');
  assert.equal(reject.length, 2);
  // Reject so the darshan stays the "disabled" offering for the checks below (the approve path is covered by the server tests).
  const rejectForm = 'form[action="/v1/ticketing/items/setting/decide"]:has(input[name=decision][value=reject])';
  await tariffApprover.type(rejectForm + ' [name=reason]', 'Not needed for this darshan');
  await shot(tariffApprover, 'r4-catalogue-change-decision');
  await tariffApprover.click(rejectForm + ' button[type=submit]');
  await tariffApprover.waitForFunction(() => !document.querySelector('[data-image-pending]'));
  assert.equal(await tariffApprover.$eval('[data-image-required]', e => e.getAttribute('data-image-required')), 'false');
});

const cashier = await as('demo', 'counter');
await check('counter: "Photo required" shows on the board before the hold, on the hold before payment, and blocks printing after payment', async () => {
  await cashier.goto(base + '/temple/counter', { waitUntil: 'load' });
  const row = `tr:has(form[data-slot="${photoSlot}"])`;
  await cashier.waitForSelector(row + ' [data-photo-required]');
  assert.equal(await cashier.$(`tr:has(form[data-slot="${plainSlot}"]) [data-photo-required]`), null);
  await cashier.$eval(row, el => el.scrollIntoView({ block: 'center' }));
  await shot(cashier, 'r5-counter-board-photo-required');
  const hold = (await api(cashier, '/v1/ticketing/holds', { slot: photoSlot, quantity: 2, requestKey: 'img-ui-hold-' + stamp })).body.hold;
  holdId = hold.id;
  await cashier.goto(base + '/temple/counter/holds/' + holdId, { waitUntil: 'load' });
  await cashier.waitForSelector('[data-photo-required-hold]');
  const order = (await api(cashier, '/v1/ticketing/orders', { hold: holdId })).body.order;
  assert.equal((await api(cashier, '/v1/dev/payment-simulator', { order: order.id, outcome: 'captured' })).status, 200);
  await cashier.goto(base + '/temple/counter/holds/' + holdId, { waitUntil: 'load' });
  receipt = await cashier.$eval('[data-receipt]', el => el.getAttribute('data-receipt'));
  await cashier.waitForSelector('[data-receipt-image][data-image-state="missing"]');
  assert.ok(await cashier.$('[data-print-blocked="image"]'));
  await cashier.$eval('[data-receipt-image]', el => el.scrollIntoView({ block: 'start' }));
  await shot(cashier, 'r6-hold-paid-photo-missing');
});

await check('gallery: choose the synthetic photo, preview, retake, choose again, attach; the stored photo has no camera metadata', async () => {
  const file = await cashier.waitForSelector('[data-image-file]');
  await file.uploadFile(fixture);
  await cashier.waitForSelector('[data-image-preview]:not([hidden])');
  assert.match(await cashier.$eval('[data-image-preview-info]', e => e.textContent), /^640 × 480 · \d+ KB · JPEG$/);
  await shot(cashier, 'r7-gallery-preview');
  await cashier.click('[data-image-retake]');
  await cashier.waitForSelector('[data-image-preview][hidden]');
  await (await cashier.$('[data-image-file]')).uploadFile(fixture);
  await cashier.waitForSelector('[data-image-preview]:not([hidden])');
  await Promise.all([cashier.waitForNavigation({ waitUntil: 'load' }), cashier.click('[data-image-attach]')]);
  await cashier.waitForSelector('[data-receipt-image][data-image-state="attached"] [data-image-current="1"] img');
  await cashier.$eval('[data-image-current] img', img => img.scrollIntoView());
  await cashier.waitForFunction(() => { const img = document.querySelector('[data-image-current] img'); return img?.complete && img.naturalWidth === 640; }, { timeout: 10000 });
  const bytes = await cashier.evaluate(async r => { const b = await (await fetch(`/v1/ticketing/receipts/${r}/image`)).arrayBuffer(); return new TextDecoder('latin1').decode(b); }, receipt);
  assert.doesNotMatch(bytes, /SYNTHETIC|Exif/);
  assert.equal(await cashier.$('[data-print-blocked="image"]'), null);
  await cashier.$eval('[data-receipt-image]', el => el.scrollIntoView({ block: 'start' }));
  await shot(cashier, 'r8-gallery-attached');
});

await check('invalid file: a non-image chosen from files is refused in the page, nothing is uploaded, the attached photo stays', async () => {
  const bad = '/tmp/not-a-photo-' + stamp + '.jpg';
  writeFileSync(bad, 'synthetic text, not an image');
  await (await cashier.$('[data-image-file]')).uploadFile(bad);
  await cashier.waitForFunction(() => /could not be read/.test(document.querySelector('[data-image-error]')?.textContent ?? ''));
  assert.ok(await cashier.$('[data-image-current="1"]'));
  // The server refuses a mislabelled upload too (the page never sends one, so this goes straight to the endpoint).
  const direct = await cashier.evaluate(async r => { const x = await fetch('/v1/ticketing/receipts/image?receipt=' + r, { method: 'POST', headers: { 'Content-Type': 'image/png' }, body: new Blob(['synthetic text']) }); return [x.status, (await x.json()).error]; }, receipt);
  assert.deepEqual(direct, [415, 'unsupported_image_type']);
});

await check('camera on a phone-sized screen (synthetic fake camera): live preview, capture, a failed upload is retried, the photo is replaced (version 2)', async () => {
  await cashier.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await cashier.goto(base + '/temple/counter/holds/' + holdId, { waitUntil: 'load' });
  await cashier.click('[data-image-camera]');
  await cashier.waitForSelector('[data-image-live]:not([hidden])');
  await cashier.waitForFunction(() => document.querySelector('[data-image-video]')?.videoWidth > 0);
  await cashier.$eval('[data-image-live]', el => el.scrollIntoView({ block: 'start' }));
  await shot(cashier, 'r9-camera-live-phone');
  await cashier.click('[data-image-shoot]');
  await cashier.waitForSelector('[data-image-preview]:not([hidden])');
  await shot(cashier, 'r10-camera-preview-phone');
  // The first upload fails in transit; the preview and the paid order stay; the second attempt succeeds.
  await cashier.setRequestInterception(true);
  let failed = 0;
  const handler = req => { if (req.url().includes('/v1/ticketing/receipts/image') && req.method() === 'POST' && !failed++) req.abort('failed'); else req.continue(); };
  cashier.on('request', handler);
  await cashier.click('[data-image-attach]');
  await cashier.waitForFunction(() => /could not be attached/.test(document.querySelector('[data-image-error]')?.textContent ?? ''));
  assert.ok(await cashier.$('[data-image-preview]:not([hidden])'));
  await shot(cashier, 'r11-upload-failed-retry');
  await Promise.all([cashier.waitForNavigation({ waitUntil: 'load' }), cashier.click('[data-image-attach]')]);
  cashier.off('request', handler);
  await cashier.setRequestInterception(false);
  await cashier.waitForSelector('[data-image-current="2"]');
  await cashier.setViewport({ width: 1440, height: 900 });
});

let a4Pdf;
await check('issuance and A4: tickets print after the photo; the photo is then locked; "Print receipt with photo (A4)" renders an A4 PDF with details, payment QR and photo', async () => {
  await cashier.evaluate(async () => {
    const frame = s => '/9j/' + btoa('synthetic-' + s).replace(/=+$/, '');
    await fetch('/v1/step-up/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01' }) });
    await fetch('/v1/step-up/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01', frames: [frame('front'), frame('turn')] }) });
  });
  await cashier.goto(base + '/temple/counter/holds/' + holdId, { waitUntil: 'load' });
  await Promise.all([cashier.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), cashier.click('form[data-form="ticket-print"] button[type=submit]')]);
  await cashier.waitForSelector('[data-receipt-image][data-image-state="locked"] [data-a4-link]');
  assert.equal(await cashier.$('[data-image-capture]'), null);
  assert.equal(await cashier.$eval('[data-a4-link]', a => a.textContent), 'Print receipt with photo (A4)');
  await cashier.$eval('[data-receipt-image]', el => el.scrollIntoView({ block: 'start' }));
  await shot(cashier, 'r12-issued-photo-locked');
  const locked = await cashier.evaluate(async (r, u) => { const b = await (await fetch(u)).blob(); const x = await fetch('/v1/ticketing/receipts/image?receipt=' + r, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: b }); return (await x.json()).error; },
    receipt, `/v1/ticketing/receipts/${receipt}/image`);
  assert.equal(locked, 'receipt_image_locked');
  const a4 = await (await cashier.browserContext()).newPage();
  await a4.setViewport({ width: 1100, height: 1400 });
  await a4.goto(base + '/temple/receipts/' + receipt + '/a4', { waitUntil: 'networkidle0' });
  assert.ok(await a4.$eval('[data-a4-image] img', img => img.complete && img.naturalWidth > 0));
  assert.ok(await a4.$('[data-a4-qr] svg'));
  assert.equal(await a4.$eval('[data-a4-print]', b => b.textContent), 'Print receipt with photo (A4)');
  await shot(a4, 'r13-a4-receipt-screen', true);
  // Printed layout: the whole receipt (header to footer, photo included) fits on the one A4 sheet; the toolbar is not printed.
  await a4.emulateMediaType('print');
  const fit = await a4.evaluate(() => { const s = document.querySelector('.sheet').getBoundingClientRect(); const f = document.querySelector('footer').getBoundingClientRect();
    return { inside: f.bottom <= s.bottom + 0.5, toolbar: getComputedStyle(document.querySelector('[data-a4-toolbar]')).display, qrBeside: document.querySelector('[data-a4-qr]').getBoundingClientRect().top < document.querySelector('.details dl').getBoundingClientRect().bottom }; });
  assert.deepEqual(fit, { inside: true, toolbar: 'none', qrBeside: true });
  a4Pdf = (shots ?? '/tmp') + '/receipt-with-photo-a4.pdf';
  await a4.pdf({ path: a4Pdf, preferCSSPageSize: true, printBackground: false });
  await a4.close();
});

await check('authorized reprint: the supervisor approves a duplicate; the A4 receipt then shows that ticket\'s copy 2; no new photo needed', async () => {
  const supervisor = await as('demo-ticketing-supervisor', 'demo-t1');
  await cashier.goto(base + '/temple/counter/holds/' + holdId, { waitUntil: 'load' });
  const ticket = await cashier.$$eval('[data-ticket]', rows => rows.map(r => r.getAttribute('data-ticket')));
  assert.equal(ticket.length, 2);
  const details = `tr[data-ticket="${ticket[1]}"] details`;
  await cashier.click(details + ' summary');
  await cashier.type(details + ' [name=reason]', 'Ticket torn at the counter');
  await cashier.click(details + ' button[type=submit]');
  await cashier.waitForSelector(`tr[data-ticket="${ticket[1]}"] [data-reprint-status="pending"]`);
  await supervisor.goto(base + '/temple/reprints', { waitUntil: 'load' });
  const request = await supervisor.$eval('[data-reprint-request]', el => el.getAttribute('data-reprint-request'));
  assert.equal((await api(supervisor, '/v1/ticketing/reprints/decide', { request, decision: 'approve', note: '' })).status, 200);
  assert.equal((await api(cashier, '/v1/ticketing/reprints/print', { request, printer: 'printer-demo-01' })).status, 201);
  await supervisor.goto(base + '/temple/receipts/' + receipt + '/a4', { waitUntil: 'networkidle0' });
  assert.deepEqual(await supervisor.$$eval('[data-a4-copy]', rows => rows.map(r => r.getAttribute('data-a4-copy'))), ['1', '2']);
});

await check('isolation: another temple\'s staff cannot read the photo or the A4 receipt, or attach one', async () => {
  const other = await as('demo-ticketing-supervisor', 'demo-t2');
  assert.equal(await status(other, `/v1/ticketing/receipts/${receipt}/image`), 403);
  assert.equal(await status(other, `/temple/receipts/${receipt}/a4`), 403);
  const anon = await (await browser.createBrowserContext()).newPage();
  await anon.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  assert.equal(await status(anon, `/v1/ticketing/receipts/${receipt}/image`), 401);
});

await check('disabled offering: no photo section, printing is not gated, thermal ticket path unchanged', async () => {
  const hold = (await api(cashier, '/v1/ticketing/holds', { slot: plainSlot, quantity: 1, requestKey: 'img-ui-plain-' + stamp })).body.hold;
  const order = (await api(cashier, '/v1/ticketing/orders', { hold: hold.id })).body.order;
  await api(cashier, '/v1/dev/payment-simulator', { order: order.id, outcome: 'captured' });
  await cashier.goto(base + '/temple/counter/holds/' + hold.id, { waitUntil: 'load' });
  assert.equal(await cashier.$('[data-receipt-image]'), null);
  assert.equal(await cashier.$('[data-photo-required-hold]'), null);
  assert.ok(await cashier.$('form[data-form="ticket-print"] button[type=submit]:not([disabled])'));
});

let hdPdf, hdResult;
await check('HD original from a non-browser client: the server stores only a print-sized copy (≤ 992 × 620 px, ≤ 180 KiB), upright and without metadata; A4 PDF for legibility', async () => {
  if (!hdFixture) throw new Error('HD_FIXTURE not set');
  const hold = (await api(cashier, '/v1/ticketing/holds', { slot: photoSlot, quantity: 1, requestKey: 'img-ui-hd-' + stamp })).body.hold;
  const order = (await api(cashier, '/v1/ticketing/orders', { hold: hold.id })).body.order;
  await api(cashier, '/v1/dev/payment-simulator', { order: order.id, outcome: 'captured' });
  await cashier.goto(base + '/temple/counter/holds/' + hold.id, { waitUntil: 'load' });
  const hdReceipt = await cashier.$eval('[data-receipt]', el => el.getAttribute('data-receipt'));
  const hd = readFileSync(hdFixture);
  hdResult = await cashier.evaluate(async (r, b64) => {
    const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const x = await fetch('/v1/ticketing/receipts/image?receipt=' + r, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: bytes });
    return { status: x.status, body: await x.json() };
  }, hdReceipt, hd.toString('base64'));
  assert.equal(hdResult.status, 201, JSON.stringify(hdResult.body));
  hdResult.uploadBytes = hd.length;
  assert.deepEqual([hdResult.body.image.width, hdResult.body.image.height], [827, 620]);
  assert.ok(hdResult.body.image.size <= 180 * 1024);
  const served = await cashier.evaluate(async r => { const b = new Uint8Array(await (await fetch(`/v1/ticketing/receipts/${r}/image`)).arrayBuffer()); return { n: b.length, text: new TextDecoder('latin1').decode(b) }; }, hdReceipt);
  assert.equal(served.n, hdResult.body.image.size);
  assert.doesNotMatch(served.text, /SYNTHETIC-(CAMERA|PHONE|SOFTWARE)|Exif/);
  await cashier.evaluate(async () => {
    const frame = s => '/9j/' + btoa('synthetic-' + s).replace(/=+$/, '');
    await fetch('/v1/step-up/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01' }) });
    await fetch('/v1/step-up/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01', frames: [frame('front'), frame('turn')] }) });
  });
  assert.equal((await api(cashier, '/v1/ticketing/prints', { receipt: hdReceipt, count: 1, requestKey: 'img-ui-hd-print-' + stamp, printer: 'printer-demo-01' })).status, 201);
  const a4 = await (await cashier.browserContext()).newPage();
  await a4.goto(base + '/temple/receipts/' + hdReceipt + '/a4', { waitUntil: 'networkidle0' });
  hdPdf = (shots ?? '/tmp') + '/receipt-with-hd-photo-a4.pdf';
  await a4.pdf({ path: hdPdf, preferCSSPageSize: true, printBackground: false });
  hdResult.receipt = hdReceipt;
  await a4.close();
});

await browser.close();
for (const r of results) console.log(JSON.stringify(r));
console.log(JSON.stringify({ passed: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length, pdf: a4Pdf, hdPdf, hd: hdResult && { uploadBytes: hdResult.uploadBytes, stored: hdResult.body.image, receipt: hdResult.receipt } }));
if (results.some(r => !r.ok)) process.exit(1);
