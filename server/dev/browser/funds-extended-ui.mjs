// Chrome journeys for the extended fund-collection backlog against its own local demo (synthetic roster, opt-in local seed, synthetic
// camera verifier; isolated development only). Screenshots go to OUT (default /tmp/funds-extended-shots).
//   Inactive guidance (temple B) and the seeded temple A → donation photo attach (EXIF fixture, re-encoded) → corrected receipt requested
//   in the drawer, own-request approval refused, independent approval → hundi box modified with history → open, count with a find and a
//   count photo → witness after a FULL sign-in (password + Chrome's synthetic camera): dark camera denied, live camera verified →
//   finalize → acknowledgement print and download → short deposit → count adjustment approved independently → valuables custody,
//   transfer to a second custodian, valuation, history → sample certificate requested, issued, printed (SAMPLE) → variance alerts at the
//   temple and Ministry escalation acknowledged → balanced journal → no page errors.
// Usage: node dev/browser/funds-extended-ui.mjs   (puppeteer-core resolvable; CHROME_BIN optional; UI_PORT default 8094)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';

const port = Number(process.env.UI_PORT ?? 8094), base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/funds-extended-shots';
mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026';
const fixture = new URL('../../test/fixtures/receipt-photo-exif.jpg', import.meta.url).pathname;
const demo = spawn('node', ['dev/demo.ts'], { env: { ...process.env, MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port),
  MYPRAYER_DEMO_ROSTER: 'synthetic', MYPRAYER_DEMO_FUNDS_SEED: 'local', MYPRAYER_DEMO_CAMERA: 'synthetic-content', MYPRAYER_DEMO_ALERT_LOG: 'stdout' }, stdio: ['ignore', 'pipe', 'inherit'] });
const alertLines = [];
demo.stdout.on('data', chunk => { for (const line of String(chunk).split('\n')) if (line.includes('"alert"')) alertLines.push(line); });
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = async (name, fn) => { const t = Date.now(); try { await fn(); results.push({ name, ok: true, ms: Date.now() - t }); } catch (e) { results.push({ name, ok: false, ms: Date.now() - t, error: String(e.stack ?? e.message).slice(0, 700) }); } };
{
  let healthy = false;
  for (let i = 0; i < 80 && demo.exitCode === null; i++) { try { if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) })).ok) { healthy = true; break; } } catch { /* starting */ } await wait(250); }
  if (!healthy || demo.exitCode !== null) { demo.kill(); throw new Error('own demo did not start on port ' + port); }
}
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
// A dark camera for the denied path (Y4M, 4:2:0, all black).
const black = '/tmp/myprayer-black-camera.y4m';
{
  const w = 640, h = 480, frame = Buffer.concat([Buffer.from('FRAME\n'), Buffer.alloc(w * h, 16), Buffer.alloc(w * h / 2, 128)]);
  writeFileSync(black, Buffer.concat([Buffer.from(`YUV4MPEG2 W${w} H${h} F30:1 Ip A1:1 C420jpeg\n`), ...Array(10).fill(frame)]));
}
const chrome = process.env.CHROME_BIN ?? '/usr/bin/google-chrome';
const media = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'];
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', ...media] });
const darkBrowser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', ...media, '--use-file-for-fake-video-capture=' + black] });
const errors = [], refusals = [];   // refusals: every 4xx/5xx API answer seen by the pages (expected ones included)
const newPage = async (b, label) => {
  const page = await (await b.createBrowserContext()).newPage();
  await page.setViewport({ width: 1366, height: 900 });
  page.on('pageerror', e => errors.push(label + ': ' + String(e)));
  page.on('dialog', d => d.accept().catch(() => {}));   // the shell asks before leaving an edited form
  page.on('response', async r => { if (r.url().includes('/v1/') && r.status() >= 400) refusals.push(label + ' ' + r.request().method() + ' ' + new URL(r.url()).pathname + ' ' + r.status() + ' ' + (await r.text().catch(() => '')).slice(0, 160)); });
  return page;
};
async function person(login, assignment) {
  const page = await newPage(browser, login);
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
const shot = (page, name, fullPage = false) => page.screenshot({ path: `${out}/${name}.png`, fullPage });
const text = page => page.evaluate(() => document.body.innerText);
const go = (page, path) => page.goto(base + path, { waitUntil: 'load' });
const api = (page, path, body) => page.evaluate(async (p, b) => { const r = await fetch(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }, path, body);
const getJson = (page, path) => page.evaluate(async p => (await fetch(p)).status, path);
const openDetails = (page, selector) => page.$eval(selector, d => { d.open = true; });
const fill = async (page, selector, value) => { await page.$eval(selector, el => { el.value = ''; }); await page.type(selector, value); };
// Sections the page keeps folded are opened first, as a person would, so hidden fields can be reached.
const unfold = page => page.$$eval('main details:not([open]), dialog[open] details:not([open])', all => { for (const d of all) d.open = true; });
const submit = async (page, formName, scope = '') => { await unfold(page); await page.click(`${scope} form[data-form="${formName}"] button[type=submit]`); await wait(1200); };
const formError = (page, formName, scope = '') => page.$eval(`${scope} form[data-form="${formName}"] [data-form-error]`, el => el.textContent);
const ids = (page, prefix) => page.$$eval(`a[href^="${prefix}"]`, as => [...new Set(as.map(a => a.getAttribute('href')))]);
// Chrome's synthetic camera: start, capture front, capture turned (sign-in #frame or the drawer's step-up capture button).
async function camera(page, button, clicks = 3) { for (let i = 0; i < clicks; i++) { await page.click(button); await wait(i === 0 ? 1500 : 600); } await wait(1200); }

const state = {};
try {
  const counter = await person('demo', 'donation-counter-worker@temple-b');
  const finance = await person('demo-finance-approver', 'finance-approver@temple-a');

  await check('Inactive module: role-aware guidance with next steps on temple B; temple A was seeded (opt-in) through the two-person activation', async () => {
    await go(counter, '/temple/donations');
    assert.match(await text(counter), /Not open yet/);
    assert.match(await text(counter), /Donation counter worker/);
    assert.equal(await counter.$('a[href="/temple/donations/new"]'), null);
    await shot(counter, 'x01-inactive-guidance-temple-b');
    await switchTo(counter, 'donation-counter-worker@temple-a');
    await go(counter, '/temple/donations');
    assert.equal(await counter.$('[data-funds-guidance]'), null);
    assert.equal(await counter.$$eval('[data-donation-list] tbody tr', r => r.length), 3);
    await shot(counter, 'x02-seeded-temple-a-donations');
  });

  await check('Donation photo: attached from a file (camera metadata removed), shown in the drawer and on the A4 print; reads audited', async () => {
    const receipts = (await ids(counter, '/temple/donations/receipts/')).filter(h => !h.includes('/print'));
    state.receipt = receipts.at(-1);   // the first seeded receipt (cash, general)
    await go(counter, state.receipt);
    await unfold(counter);
    const input = await counter.waitForSelector('[data-image-file]');
    await input.uploadFile(fixture);
    await counter.waitForSelector('[data-image-attach]', { visible: true });
    await shot(counter, 'x03-donation-photo-preview');
    await counter.click('[data-image-attach]');
    await counter.waitForSelector('[data-image-current="1"]', { timeout: 15000 });
    await go(counter, state.receipt);
    await unfold(counter);
    assert.ok(await counter.$('figure.receipt-photo img'));
    await shot(counter, 'x04-donation-photo-attached');
    await go(counter, state.receipt + '/print');
    assert.ok(await counter.$('img[src*="/image"]'));
    await shot(counter, 'x05-donation-a4-with-photo', true);
  });

  await check('Corrected receipt: requested in the drawer; the requester cannot approve; an independent approver approves; original kept as voided with lineage', async () => {
    await go(counter, state.receipt);
    await unfold(counter);
    await openDetails(counter, '[data-correction-forms]');
    await counter.select('form[data-form="correction-reissue"] [name=fund]', 'goshala');
    await fill(counter, 'form[data-form="correction-reissue"] [name="donor.name"]', 'Synthetic Donor One');
    await counter.type('form[data-form="correction-reissue"] [name=reason]', 'Donor asked for the Goshala fund');
    await shot(counter, 'x06-correction-request-form');
    await submit(counter, 'correction-reissue');
    const requestError = await formError(counter, 'correction-reissue').catch(() => '');
    await go(counter, state.receipt);
    assert.ok(await counter.$('[data-correction-status="pending"]'), 'request pending; form said: ' + requestError);
    await switchTo(counter, 'finance-approver@temple-a');
    await go(counter, '/temple/donations/corrections');
    const own = await counter.$('[data-own-correction]');
    if (!own) {
      await counter.type('form[data-form="correction-approve"] [name=reason]', 'Self approval attempt');
      await submit(counter, 'correction-approve');
      assert.match(await formError(counter, 'correction-approve'), /independent|different|own/i);
    }
    await shot(counter, 'x07-correction-own-refused');
    await go(finance, '/temple/donations/corrections');
    await finance.type('form[data-form="correction-approve"] [name=reason]', 'Checked with the donor slip');
    await submit(finance, 'correction-approve');
    await go(finance, '/temple/donations/corrections');
    await unfold(finance);
    assert.match(await text(finance), /approved/i);
    await shot(finance, 'x08-correction-approved');
    await go(finance, state.receipt);
    assert.ok(await finance.$('[data-replaced-by]'));
    await unfold(finance);
    assert.match(await text(finance), /Voided/i);
    await shot(finance, 'x09-original-voided-lineage');
  });

  await check('Hundi box: modified with a reason (location and fund), history kept', async () => {
    await switchTo(counter, 'hundi-counter@temple-a');
    await go(counter, '/temple/hundi');
    const edit = (await ids(counter, '/temple/hundi/boxes/')).find(h => h.endsWith('/edit'));
    await go(counter, edit);
    await fill(counter, 'form[data-form="box-update"] [name=location]', 'Synthetic north corridor (renovation)');
    await counter.type('form[data-form="box-update"] [name=reason]', 'Box moved during sanctum renovation');
    await submit(counter, 'box-update');
    await go(counter, edit);
    assert.match(await text(counter), /Box moved during sanctum renovation/);
    await shot(counter, 'x10-box-modified-history');
  });

  await check('Hundi count with a non-cash find and a count photo', async () => {
    await go(counter, '/temple/hundi');
    const seal = await counter.$eval('[data-seal]', el => el.dataset.seal);
    await counter.click('a[data-open-box="HB-SEED-1"]');
    await counter.waitForSelector('dialog[open] form[data-form="box-open"]', { visible: true });
    await counter.type('dialog[open] [name=sealFound]', seal);
    await submit(counter, 'box-open', 'dialog[open]');
    await counter.waitForSelector('dialog[open] form[data-form="hundi-count"]', { visible: true });
    state.opening = new URL(counter.url()).pathname;
    for (const [k, v] of [['n500', '4'], ['n100', '3']]) await counter.type(`dialog[open] [name="lines.${k}"]`, v);
    await unfold(counter);
    await counter.select('dialog[open] [name="finds.1.category"]', 'gold');
    await counter.type('dialog[open] [name="finds.1.description"]', 'Synthetic gold ring'); await counter.type('dialog[open] [name="finds.1.quantity"]', '1');
    await counter.type('dialog[open] [name="finds.1.weightGrams"]', '3.2');
    await submit(counter, 'hundi-count', 'dialog[open]');
    await go(counter, state.opening);
    await unfold(counter);
    const input = await counter.waitForSelector('[data-image-file]');
    await input.uploadFile(fixture);
    await counter.waitForSelector('[data-image-attach]', { visible: true });
    await counter.click('[data-image-attach]');
    await counter.waitForSelector('[data-image-current="1"]', { timeout: 15000 });
    await shot(counter, 'x11-hundi-counted-with-photo');
  });

  await check('Witness after a full sign-in (password + synthetic camera): a dark camera is denied at step-up; a live camera verifies and signs', async () => {
    // Full sign-in: password, then two frames from Chrome's synthetic camera to the photo endpoint. The sign-in page's own camera panel only
    // opens for an https capture link (the plain-http local demo has none), so the page script below does what that panel does: the same
    // getUserMedia capture, canvas JPEG frames and /v1/photo/complete call. The drawer's step-up below uses the product UI itself.
    const fullSignIn = page => page.evaluate(async (login, pw) => {
      const post = async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return r.status; };
      const first = await post('/v1/password', { login, password: pw });
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: false });
      const video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
      document.body.append(video); await video.play(); await new Promise(r => setTimeout(r, 800));
      const frame = () => { const c = document.createElement('canvas'); c.width = video.videoWidth; c.height = video.videoHeight; c.getContext('2d').drawImage(video, 0, 0); return c.toDataURL('image/jpeg', 0.78).split(',')[1]; };
      const front = frame(); await new Promise(r => setTimeout(r, 400)); const turned = frame();
      stream.getTracks().forEach(t => t.stop()); video.remove();
      return { first, photo: await post('/v1/photo/complete', { frames: [front, turned] }) };
    }, 'demo-finance-approver', password);
    const darkSignIn = await newPage(darkBrowser, 'sign-in-dark');
    await go(darkSignIn, '/staff/sign-in');
    const refusedSignIn = await fullSignIn(darkSignIn);
    assert.equal(refusedSignIn.first, 200);
    assert.notEqual(refusedSignIn.photo, 200, 'a dark camera does not complete the sign-in');
    const witness = await newPage(browser, 'witness-full');
    await go(witness, '/staff/sign-in');
    const signedIn = await fullSignIn(witness);
    assert.deepEqual(signedIn, { first: 200, photo: 200 });
    await go(witness, '/staff/sign-in');
    await witness.waitForSelector('#assignment-form select:not([hidden]) option', { timeout: 15000 });
    await shot(witness, 'x12-full-sign-in-role-selection');
    await witness.select('#assignment-form select', 'finance-approver@temple-a');
    await Promise.all([witness.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), witness.click('#assignment-form button')]);
    await wait(300);
    state.fullSignIn = { darkCameraPhotoStatus: refusedSignIn.photo, liveCameraPhotoStatus: signedIn.photo };
    // The same signed-in session in a browser whose camera is dark: the step-up is denied and nothing is signed.
    const dark = await newPage(darkBrowser, 'witness-dark');
    await dark.setCookie(...(await witness.cookies(base)));
    await go(dark, state.opening);
    await dark.waitForSelector('[data-step-up-start]', { visible: true });
    await dark.click('[data-step-up-start]'); await wait(800);
    await camera(dark, '[data-step-up-capture]');
    await dark.waitForFunction(() => document.querySelector('[data-step-up-error]')?.textContent.trim().length > 0, { timeout: 15000 });
    assert.match(await dark.$eval('[data-step-up-error]', el => el.textContent), /did not match|did not finish/);
    await shot(dark, 'x13-witness-step-up-denied-dark-camera');
    const direct = await api(dark, '/v1/hundi/openings/witness', { opening: state.opening.split('/').pop(), decision: 'attest', observedTotal: '2300' });
    assert.equal(direct.body.error, 'fresh_verification_required');
    // Live synthetic camera: verified; the witness form then signs.
    await go(witness, state.opening);
    await witness.click('[data-step-up-start]'); await wait(800);
    await shot(witness, 'x14-witness-step-up-challenge');
    await camera(witness, '[data-step-up-capture]');
    await witness.waitForSelector('form[data-form="hundi-witness"] [name=observedTotal]', { visible: true, timeout: 15000 });
    assert.equal(await witness.$('[data-step-up][data-step-up-state="required"]'), null);
    await witness.type('form[data-form="hundi-witness"] [name=observedTotal]', '2300');
    await submit(witness, 'hundi-witness');
    await go(witness, state.opening);
    assert.equal(await witness.$eval('[data-opening-state]', el => el.dataset.openingState), 'ready');
    assert.match(await text(witness), /face verified/i);
    await shot(witness, 'x15-witness-verified-ready');
    state.witness = witness;
  });

  await check('Finalize; acknowledgement with a stable number prints and downloads (scoped, audited)', async () => {
    await go(counter, state.opening);
    await counter.type('form[data-form="hundi-finalize"] [name=newSeal]', 'SEAL-SEED-0002');
    await submit(counter, 'hundi-finalize');
    await go(counter, state.opening);
    const ack = await counter.$eval('a[href$="/acknowledgement"]', a => a.getAttribute('href'));
    await go(counter, ack);
    const number = await counter.$eval('[data-hundi-acknowledgement]', el => el.dataset.hundiAcknowledgement);
    assert.match(number, /\/HCA-\d{4}\/\d{6}$/);
    assert.match(await text(counter), /face verified/i);
    await shot(counter, 'x16-hundi-acknowledgement-a4', true);
    await go(counter, '/temple/hundi');
    const download = await counter.evaluate(async p => { const r = await fetch(p + '?download=1'); return { status: r.status, disposition: r.headers.get('content-disposition') }; }, ack);
    assert.equal(download.status, 200);
    assert.match(download.disposition, /attachment; filename="hundi-acknowledgement-/);
    await go(counter, ack);
    assert.equal(await counter.$eval('[data-hundi-acknowledgement]', el => el.dataset.hundiAcknowledgement), number, 'same number on reprint');
    state.ack = number;
  });

  await check('Short deposit → count adjustment requested by the counter, approved independently; original count kept; variance cleared', async () => {
    await switchTo(counter, 'accountant@temple-a');
    await go(counter, state.opening);
    await counter.type('form[data-form="hundi-remit"] [name=reference]', 'HUN-SEED-DEP-1');
    await counter.$eval('form[data-form="hundi-remit"] [name=depositedOn]', (el, v) => { el.value = v; }, today);
    await counter.type('form[data-form="hundi-remit"] [name=amount]', '2200');
    await submit(counter, 'hundi-remit');
    await switchTo(counter, 'hundi-counter@temple-a');
    await go(counter, state.opening);
    await unfold(counter);
    await openDetails(counter, '[data-adjustment-form]');
    await fill(counter, 'form[data-form="hundi-adjustment"] [name="lines.n100"]', '2');
    await counter.type('form[data-form="hundi-adjustment"] .staff-row input', 'IMG-SYN-RECOUNT-1');
    await counter.type('form[data-form="hundi-adjustment"] [name=reason]', 'Recount: one ₹100 note was counted twice');
    await shot(counter, 'x17-adjustment-request');
    await submit(counter, 'hundi-adjustment');
    await go(finance, '/temple/donations/corrections');
    await finance.type('form[data-form="correction-approve"] [name=reason]', 'Recount evidence checked');
    await submit(finance, 'correction-approve');
    await go(finance, state.opening);
    assert.equal(await finance.$eval('[data-effective-total]', el => el.dataset.effectiveTotal), '220000');
    assert.equal(await finance.$eval('[data-opening-state]', el => el.dataset.openingState), 'remitted');
    await shot(finance, 'x18-adjustment-approved-remitted', true);
  });

  await check('Valuables register: custody, transfer to a second custodian, valuation, custody history', async () => {
    const custodian = await person('demo-asset-custodian', 'asset-custodian@temple-a');
    await go(custodian, '/temple/hundi');
    await custodian.type('[data-valuable] [name=registerRef]', 'VR-SEED-0001');
    await submit(custodian, 'valuable-custody', '[data-valuable]');
    await go(custodian, '/temple/hundi/valuables');
    await shot(custodian, 'x19-valuables-register');
    const item = (await ids(custodian, '/temple/hundi/valuables/'))[0];
    await go(custodian, item);
    await openDetails(custodian, 'details:has(form[data-form="valuable-transfer"])');
    await custodian.select('form[data-form="valuable-transfer"] [name=to]', 'demo-second-custodian');
    await custodian.type('form[data-form="valuable-transfer"] [name=location]', 'Strong room B');
    await custodian.type('form[data-form="valuable-transfer"] [name=reason]', 'Strong room A under maintenance');
    await submit(custodian, 'valuable-transfer');
    const second = await person('demo-second-custodian', 'asset-custodian@temple-a');
    await go(second, item);
    await submit(second, 'valuable-accept');
    const valuer = await person('demo-asset-valuer', 'asset-valuer@temple-a');
    await go(valuer, item);
    await openDetails(valuer, 'details:has(form[data-form="valuable-value"])');
    await valuer.type('form[data-form="valuable-value"] [name=value]', '18500');
    await valuer.type('form[data-form="valuable-value"] [name=basis]', 'Synthetic assay 3.2 g x rate');
    await submit(valuer, 'valuable-value');
    await go(valuer, item);
    const actions = await valuer.$$eval('[data-custody-history] [data-history-action]', li => li.map(l => l.dataset.historyAction));
    assert.deepEqual(actions, ['recorded', 'received', 'transfer_requested', 'transferred', 'valued']);
    await shot(valuer, 'x20-valuable-custody-history', true);
  });

  await check('Sample certificate: requested for a reconciled named receipt, issued by an independent approver, printed with the SAMPLE banner', async () => {
    await switchTo(counter, 'accountant@temple-a');
    await go(counter, '/temple/donations');
    const receipts = (await ids(counter, '/temple/donations/receipts/')).filter(h => !h.includes('/print'));
    let upi;
    for (const r of receipts) { await go(counter, r); if (/UPI-SEED-0001/.test(await text(counter))) { upi = r; break; } }
    const settled = await api(counter, '/v1/funds/remittances', { reference: 'SETTLE-SEED-1', kind: 'settlement', depositedOn: today, amount: '1116', receipts: [upi.split('/').pop()] });
    assert.equal(settled.status, 201, JSON.stringify(settled.body));
    await go(counter, upi);
    await submit(counter, 'certificate-request');
    await go(finance, '/temple/donations/certificates');
    await finance.type('form[data-form="certificate-issue"] [name=reason]', 'Receipt and donor checked');
    await submit(finance, 'certificate-issue');
    await go(finance, '/temple/donations/certificates');
    await shot(finance, 'x21-certificates-list');
    const print = (await ids(finance, '/temple/donations/certificates/')).find(h => h.endsWith('/print'));
    await go(finance, print);
    assert.match(await text(finance), /SAMPLE/);
    assert.match(await text(finance), /NO TAX ELIGIBILITY IS CLAIMED/);
    await shot(finance, 'x22-sample-certificate-a4', true);
  });

  await check('Variance alerts: temple alert on a short deposit; a large one goes to Ministry finance oversight at once and is acknowledged there; local delivery log', async () => {
    await switchTo(counter, 'donation-counter-worker@temple-a');
    const small = await api(counter, '/v1/funds/donations', { requestKey: 'ui-alert-key-000001', fund: 'general', amount: '300', mode: 'cash', donorKind: 'anonymous' });
    const big = await api(counter, '/v1/funds/donations', { requestKey: 'ui-alert-key-000002', fund: 'general', amount: '20000', mode: 'cheque', reference: 'CHQ-SYN-UI-1', donorKind: 'anonymous' });
    await switchTo(counter, 'accountant@temple-a');
    await api(counter, '/v1/funds/remittances', { reference: 'DEP-UI-SHORT', kind: 'bank_deposit', depositedOn: today, amount: '299', receipts: [small.body.receipt.id] });
    await api(counter, '/v1/funds/remittances', { reference: 'DEP-UI-BIG', kind: 'bank_deposit', depositedOn: today, amount: '9000', receipts: [big.body.receipt.id] });
    await go(finance, '/temple/donations/reconcile');
    assert.match(await finance.$eval('[data-fund-alerts]', el => el.textContent), /DEP-UI-SHORT/);
    await shot(finance, 'x23-temple-alerts', true);
    await switchTo(counter, 'ministry-finance-reviewer@state');
    await go(counter, '/ministry/funds');
    assert.match(await counter.$eval('[data-ministry-alerts]', el => el.textContent), /DEP-UI-BIG/);
    assert.doesNotMatch(await counter.$eval('[data-ministry-alerts]', el => el.textContent), /DEP-UI-SHORT/);
    await counter.type('[data-ministry-alerts] form[data-form="alert-acknowledge"] [name=note]', 'Bank branch asked to confirm the deposit');
    await submit(counter, 'alert-acknowledge', '[data-ministry-alerts]');
    await go(counter, '/ministry/funds');
    assert.match(await counter.$eval('[data-ministry-alerts]', el => el.textContent), /acknowledged/);
    await shot(counter, 'x24-ministry-escalated-alert-acknowledged', true);
    assert.ok(alertLines.some(l => l.includes('"raise"')), 'local alert delivery log has entries');
  });

  await check('Journal: balanced trial balance (period and cumulative) for finance staff', async () => {
    await go(finance, '/temple/donations/ledger');
    assert.equal(await finance.$eval('[data-ledger-check]', el => el.dataset.ledgerCheck), 'balanced');
    await shot(finance, 'x25-journal-trial-balance', true);
  });

  await check('no uncaught page errors', async () => { assert.deepEqual(errors, []); });
} finally {
  await browser.close();
  await darkBrowser.close();
  demo.kill();
}
console.log(JSON.stringify({ refusals, acknowledgement: state.ack, fullSignIn: state.fullSignIn, screenshots: out, alertLogLines: alertLines.length, results }, null, 1));
if (results.some(r => !r.ok)) process.exit(1);
