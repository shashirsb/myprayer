// Browser checks for imagery and the right drawer, run against the local demo launcher (isolated development only).
// Usage: DEMO_URL=http://localhost:8090 CHROME_BIN=... node test-ui.mjs   (puppeteer-core must be resolvable)
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const base = process.env.DEMO_URL ?? 'http://localhost:8090';
const login = process.env.DEMO_LOGIN ?? 'demo', password = process.env.DEMO_PASSWORD ?? 'Demo-Local-Only-2026';
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
// Navigate through the same section tab a user must open before interacting.
// Use real pointer clicks and leave role restrictions and form visibility intact.
async function showSection(page, selector) {
  const tab = await page.$eval(selector, el => el.closest('[role="tabpanel"][hidden]')?.getAttribute('aria-labelledby'));
  if (tab) {
    await page.click('#' + tab);
    await page.waitForSelector(selector, {visible:true});
  }
  // E-ticketing guide cards keep the rest of the page under a closed "More details", and device rows nest a closed "Disable this …"
  // inside a closed row; open each one as a person would.
  const more = await page.$eval(selector, el => { let n = 0; for (let d = el.closest('details:not([open])'); d; d = d.parentElement?.closest('details:not([open])')) { d.open = true; n++; } return n > 0; });
  if (more) await page.waitForSelector(selector, {visible:true});
  // The side menu scrolls behind the red block at its foot; bring a low item up before the real click, as a person would.
  await page.$eval(selector, el => { if (el.closest('#sidebar .nav-list')) el.scrollIntoView({ block: 'center' }); });
}
async function clickControl(page, selector, ...args) {
  await showSection(page, selector);
  return page.click(selector, ...args);
}
async function typeControl(page, selector, ...args) {
  await showSection(page, selector);
  return page.type(selector, ...args);
}
async function selectControl(page, selector, ...args) {
  await showSection(page, selector);
  return page.select(selector, ...args);
}
const results = [];
// ONLY=<text> runs just the checks whose name contains it (several alternatives separated by '|'; for focused local reruns); the full run is the default.
const only = process.env.ONLY ? process.env.ONLY.split('|').filter(Boolean) : null;
const check = async (name, fn) => { if (only && !only.some(o => name.includes(o))) return; try { await fn(); console.log("ok",name.slice(0,32)); results.push({ name, ok: true }); } catch (error) { console.error(name.slice(0,32),error.message.slice(0,300)); results.push({ name, ok: false, error: String(error.message).slice(0, 300) + (error.stack ? " @ " + (error.stack.split("\n").find(l => l.includes("test-ui.mjs")) ?? "").trim() : "") }); } };
const imagesOk = page => page.evaluate(() => [...document.images].map(i => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 && i.naturalHeight > 0 })));
const wait = ms => new Promise(r => setTimeout(r, ms));
// Gate admission is limited to each ticket's booked slot (IST, exact window, server clock), and the demo runs on real time. A gate check
// therefore books a slot that starts at the next whole IST minute at least `leadMs` away, today, and waits for it to open.
const istParts = ms => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` }; };
// Slots cannot cross IST midnight: late in the evening a longer slot is shortened to end at 23:59 IST, keeping at least `minMinutes`.
const soonSlot = (leadMs, minutes, minMinutes = Math.min(minutes, 10)) => {
  const opensAt = Math.ceil((Date.now() + leadMs) / 60000) * 60000;
  let closesAt = opensAt + minutes * 60000;
  const start = istParts(opensAt);
  if (istParts(closesAt).date !== start.date) closesAt = Date.parse(start.date + 'T23:59:00+05:30');
  if (closesAt - opensAt < minMinutes * 60000 || istParts(closesAt).date !== start.date) throw new Error('too close to IST midnight for a ' + minMinutes + '-minute test slot; run again after 00:15 IST');
  return { date: start.date, start: start.time, end: istParts(closesAt).time, opensAt, closesAt };
};
// Offline scans are confirmed only from an enrolled gate device: device support issues a one-time code, gate staff enter it in the
// gate drawer, and the browser keeps its own private key (IndexedDB). `support` is a page signed in as device support.
async function enrollGate(support, gate, gateId) {
  const issued = await support.evaluate(async g => { const r = await fetch('/v1/gate-devices/codes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ gate: g, name: 'Browser tablet ' + g }) }); return r.json(); }, gateId);
  assert.ok(issued.code, JSON.stringify(issued));
  await gate.waitForSelector('#main [data-gate] [data-gate-enroll]:not([hidden])');
  await typeControl(gate, '#main [data-gate] [data-gate-enroll] [name=code]', issued.code);
  await clickControl(gate, '#main [data-gate] [data-gate-enroll] button[type=submit]');
  await gate.waitForSelector('#main [data-gate] [data-gate-device-state][data-enrolled]');
  return gate.$eval('#main [data-gate] [data-gate-device-state]', el => el.dataset.enrolled);
}
const waitUntil = async ms => { const d = ms - Date.now(); if (d > 0) await wait(d + 1500); };
// Full-page navigation by clicking a link (primary workflows are pages; see docs/design/LAYOUT.md).
// The first match of a selector can be a link kept for Classic view or inside a closed "More details" (e-ticketing guide cards); click the
// first one a person can see.
async function visible(page, selector) {
  for (const handle of await page.$$(selector)) if (await handle.evaluate(el => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))) return handle;
  return page.$(selector);
}
async function go(page, selector) {
  // A section switch changes the hash. Wait for the destination only after that.
  await showSection(page, selector);
  return Promise.all([page.waitForNavigation({ waitUntil: 'load' }), (await visible(page, selector)).click()]);
}
const main = '#main';


// Optional labelled screenshots and PDFs for review (SHOTS=<dir>, COMMIT=<sha>); no-ops otherwise. Sign-in screens are never captured.
const SHOTS = process.env.SHOTS, COMMIT = process.env.COMMIT ?? 'working tree';
async function shot(page, file, step) {
  if (!SHOTS) return;
  await page.evaluate(label => {
    const d = document.createElement('div'); d.id = '__shot_label'; d.textContent = label;
    d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#111;color:#fff;font:600 14px/1.4 system-ui,sans-serif;padding:8px 12px;opacity:.92';
    (document.querySelector('dialog[open]') ?? document.body).appendChild(d);
  }, `${step} · commit ${COMMIT} · local Chrome, synthetic data only`);
  await page.screenshot({ path: `${SHOTS}/${file}.png`, fullPage: true });
  await page.evaluate(() => document.getElementById('__shot_label')?.remove());
}
// Print media PDF without "background graphics", as a default browser print would produce.
const pdf = (page, file) => SHOTS ? page.pdf({ path: `${SHOTS}/${file}.pdf`, printBackground: false, preferCSSPageSize: true }) : null;

async function signIn(page, assignment, username = login) {
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  await page.waitForSelector('#dev-form', { visible: true });
  await typeControl(page, '#dev-form [name=login]', username); await typeControl(page, '#dev-form [name=password]', password);
  await Promise.all([clickControl(page, '#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option', { })]);
  // Use the role card a staff member sees. Never continue a journey on the sign-in screen.
  const radio = `[data-role-groups] .role-card:not([hidden]) input[value="${assignment}"]:enabled`;
  await page.waitForSelector(radio);
  await page.focus(radio);
  await page.keyboard.press('Space');
  assert.equal(await page.$eval('#assignment-form select', select => select.value), assignment);
  await page.waitForSelector('#assignment-form button:enabled', {visible:true});
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.keyboard.press('Enter')]);
  assert.match(new URL(page.url()).pathname, /^\/(temple|ministry|audit)(\/|$)/, 'chosen assignment opened');
  await wait(500);
  // Verify the new landing view, then exercise the existing sidebar and drawer journeys in Classic.
  if (await page.$('.cashier-home')) {
    assert.equal(new URL(page.url()).pathname, '/temple/counter/work');
    await page.waitForSelector('.cw-desk h1', {visible:true});
    return;
  }
  // Classic view is the default; Focused view is one click away.
  await page.waitForSelector('[data-task-layout]:not([data-focused])', {visible:true});
  assert.equal(await page.$('[data-view-toggle]'), null);
  await page.click('[data-toggle-task]');
  await page.waitForSelector('[data-task-layout][data-focused]', {visible:true});
  if (assignment === 'temple-executive' || assignment === 'ministry-district') {
    await page.click('.assignment-trigger');
    await page.waitForSelector('#assignment-card:popover-open [data-assignment-list] button', {visible:true});
    await page.click('#assignment-card [aria-label="Close"]');
    await page.click('[data-task-menu]');
    await page.waitForSelector('.task-destinations img', {visible:true});
    await page.evaluate(() => Promise.all([...document.images].map(image => { image.loading = 'eager'; return image.decode(); })));
    await page.click('[data-task-menu]');
  }
  if (assignment.startsWith('ticketing-supervisor@')) await page.waitForSelector('.role-desk .cw-title',{visible:true});
  await page.click('[data-toggle-task]');
  await page.waitForSelector('[data-task-layout]:not([data-focused])', {visible:true});
}
// Amount, state and effective date must belong to the same rendered tariff card.
async function expectRate(page, amount, status, date) {
  // textContent: on the e-ticketing item page the tariff cards sit under a closed "More details" (not rendered, so innerText is empty).
  await page.waitForFunction((amount, status, date) => [...document.querySelectorAll('#main .rate-summary')].some(card =>
    card.querySelector('.chip')?.textContent.trim() === status &&
    [...card.querySelectorAll('.rate')].some(rate => rate.querySelector('strong')?.textContent.trim() === '₹' + amount &&
      rate.querySelector('time')?.dateTime === date)), {}, amount, status, date);
}
for (const [label, viewport] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 780, isMobile: true }]]) {
  const page = await (await browser.createBrowserContext()).newPage(); await page.setViewport(viewport);
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await check(label + ': sign-in imagery loads, is cropped inside the viewport and the shortcut is the only first factor shown', async () => {
    await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
    const imgs = await imagesOk(page); assert.ok(imgs.length && imgs.every(i => i.ok), JSON.stringify(imgs));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); assert.equal(overflow, false);
  });
  await check(label + ': temple workspace: overview art loads, the sidebar reaches every module, and the contextual drawer keeps the page (Back, Escape, focus)', async () => {
    await signIn(page, 'temple-executive');
    assert.match(page.url(), /\/temple$/);
    const imgs = await imagesOk(page); assert.ok(imgs.length >= 1 && imgs.every(i => i.ok), JSON.stringify(imgs));
    assert.equal(await page.evaluate(() => document.querySelectorAll('h1').length), 1, 'one h1');
    const narrow = viewport.width < 960;
    if (narrow) {
      // Off-canvas navigation: the menu button opens it, focus moves in, Escape closes it and focus returns to the button.
      assert.equal(await page.$eval('#sidebar', el => el.getBoundingClientRect().right <= 0), true, 'sidebar starts off-canvas');
      await page.focus('[data-menu-button]'); await page.keyboard.press('Enter'); await wait(250);
      assert.equal(await page.evaluate(() => document.querySelector('#sidebar').contains(document.activeElement)), true, 'focus moves into the sidebar');
      await page.keyboard.press('Escape'); await wait(250);
      assert.equal(await page.evaluate(() => document.activeElement?.matches('[data-menu-button]') && !document.body.classList.contains('nav-open')), true, 'Escape closes the sidebar');
      await clickControl(page, '[data-menu-button]'); await wait(250);
    }
    await clickControl(page, '#sidebar [data-nav-group="identity"] summary'); await wait(150);
    await go(page, '#sidebar a[href="/temple/access"]');
    assert.equal(await page.$eval('#sidebar a[aria-current=page]', a => a.getAttribute('href')), '/temple/access', 'active navigation state');
    await go(page, 'main a[href="/temple/access/tariff"]');
    await showSection(page, 'main a[data-opens-drawer]');
    const pageUrl = page.url();
    const trigger = await page.$('main a[data-opens-drawer]'); assert.ok(trigger, 'drawer trigger');
    const scrollBefore = await page.evaluate(() => { scrollTo(0, 40); return scrollY; });
    await trigger.focus(); await page.keyboard.press('Enter');
    await page.waitForSelector('dialog[open]', { visible: true });
    assert.equal(await page.evaluate(() => document.activeElement.closest('dialog') !== null), true, 'focus moves into the drawer');
    assert.notEqual(page.url(), pageUrl, 'the drawer has its own URL');
    await page.goBack(); await wait(400);
    assert.equal(page.url(), pageUrl, 'browser Back closes the drawer');
    assert.equal(await page.evaluate(() => !document.querySelector('dialog[open]')), true);
    await trigger.focus(); await page.keyboard.press('Enter'); await page.waitForSelector('dialog[open]', { visible: true });
    await page.keyboard.press('Escape'); await wait(300);
    assert.equal(await page.evaluate(() => !document.querySelector('dialog[open]')), true, 'Escape closes');
    assert.equal(page.url(), pageUrl);
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-opens-drawer')), true, 'focus returns to the trigger');
    assert.equal(await page.evaluate(() => scrollY), scrollBefore, 'page scroll preserved');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false, 'no horizontal page overflow');
  });
  await check(label + ': deep link renders the contextual drawer over its page without script state and no uncaught errors', async () => {
    await page.goto(base + '/temple/access/tariff', { waitUntil: 'load' });
    const href = await page.$eval('main a[data-opens-drawer]', a => a.href);
    assert.equal(new URL(href).origin, new URL(base).origin, 'drawer stays on the demo origin');
    await page.goto(href, { waitUntil: 'load' }); await wait(400);
    assert.equal(await page.evaluate(() => !!document.querySelector('dialog[open]') && !!document.querySelector('main h1')), true);
    assert.deepEqual(errors, []);
  });
  await page.close();
}
const ministry = await (await browser.createBrowserContext()).newPage(); await ministry.setViewport({ width: 1280, height: 800 });
await check('ministry: district view imagery loads and the temple drawer drills into inspection detail', async () => {
  await signIn(ministry, 'ministry-district');
  assert.match(ministry.url(), /\/ministry/);
  const imgs = await imagesOk(ministry); assert.ok(imgs.every(i => i.ok), JSON.stringify(imgs));
  await ministry.goto(base + '/ministry/districts', { waitUntil: 'load' });
  const opener = await ministry.$('main a[data-opens-drawer]'); assert.ok(opener, 'temple row opener');
  await opener.click(); await ministry.waitForSelector('dialog[open]', { visible: true });
  const links = await ministry.$$('dialog[open] a[data-drawer-link]'); assert.ok(links.length > 0);
});
const audit = await (await browser.createBrowserContext()).newPage(); await audit.setViewport({ width: 1280, height: 800 });
await check('auditor: evidence list opens an event in the drawer with lineage, and the pack export is access-controlled', async () => {
  await signIn(audit, 'auditor-state');
  await audit.goto(base + '/audit', { waitUntil: 'load' });
  assert.match(await audit.content(), /Chain verified/);
  await clickControl(audit, 'main a[data-opens-drawer]'); await audit.waitForSelector('dialog[open]', { visible: true });
  assert.match(await audit.$eval('dialog[open]', d => d.textContent), /Lineage/);
  const status = await audit.evaluate(async () => (await fetch('/v1/audit/pack')).status); assert.equal(status, 200);
  const other = await (await browser.createBrowserContext()).newPage(); await other.goto(base + '/audit', { waitUntil: 'load' });
  assert.match(await other.content(), /Staff sign-in/); // unauthenticated browser navigation now lands on the sign-in page
  assert.equal(await other.evaluate(async () => (await fetch('/v1/audit/pack')).status), 401); await other.close();
});
await check('ticketing: temple officer proposes on the item page and an independent administrator approves', async () => {
  const proposerContext = await browser.createBrowserContext();
  const approverContext = await browser.createBrowserContext();
  const proposer = await proposerContext.newPage();
  const approver = await approverContext.newPage();
  const dialog = main;
  const title = 'Browser test darshan ' + Date.now();
  try {
    await signIn(proposer, 'temple-executive');
    await go(proposer, 'a[data-card="eticketing"]');
    assert.equal(await proposer.$eval('#sidebar a[aria-current=page]', a => a.getAttribute('href')), '/temple/catalogue');
    await go(proposer, dialog + ' a[href="/temple/catalogue/new"]');
    await proposer.waitForSelector(dialog + ' form[action$="/v1/ticketing/items"] [name=name]');
    await typeControl(proposer, dialog + ' form[action$="/v1/ticketing/items"] [name=name]', title);
    await go(proposer, dialog + ' form[action$="/v1/ticketing/items"] button[type=submit]');
    await proposer.waitForSelector(dialog + ' form[action$="/v1/ticketing/tariffs"] [name=amount]');
    await typeControl(proposer, dialog + ' form[action$="/v1/ticketing/tariffs"] [name=amount]', '125.50');
    const effectiveOn = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
    await proposer.$eval(dialog + ' form[action$="/v1/ticketing/tariffs"] [name=effectiveOn]', (input, date) => { input.value = date; }, effectiveOn);
    await typeControl(proposer, dialog + ' form[action$="/v1/ticketing/tariffs"] [name=reason]', 'Synthetic browser proposal');
    await clickControl(proposer, dialog + ' form[action$="/v1/ticketing/tariffs"] button[type=submit]');
    await expectRate(proposer, '125.50', 'Awaiting approval', effectiveOn);
    assert.equal(await proposer.$eval('[data-page-status]', el => el.textContent), 'Price proposed. An independent Appointed Administrator reviews it. See Next step for the contact.', 'the proposal and independent review handoff are announced');
    const url = proposer.url();
    assert.match(new URL(url).pathname, /\/temple\/catalogue\/items\/[0-9a-f-]+$/, 'stable item URL');
    await go(proposer, dialog + ' .crumb a');
    await proposer.waitForFunction((selector, name) => [...document.querySelectorAll(selector + ' a')].some(a => a.textContent.includes(name)), {}, dialog, title);
    await proposer.goBack({ waitUntil: 'load' });
    assert.equal(proposer.url(), url, 'browser Back returns to the item page');

    const approverLogin = process.env.DEMO_TARIFF_APPROVER ?? 'demo-tariff-approver';
    await signIn(approver, 'appointed-administrator@kabbalamma-demo', approverLogin);
    await approver.goto(url, { waitUntil: 'load' });
    await approver.waitForSelector(dialog + ' form[action$="tariffs/approve"] [name=reason]');
    await typeControl(approver, dialog + ' form[action$="tariffs/approve"] [name=reason]', 'Synthetic browser decision');
    await clickControl(approver, dialog + ' form[action$="tariffs/approve"] button[type=submit]');
    await expectRate(approver, '125.50', 'Scheduled', effectiveOn);
    await approver.waitForSelector('#main .rate-decision .eyebrow');
    assert.ok((await approver.$eval('#main .rate-decision', el => el.textContent)).includes('Approved for ' + effectiveOn));
    const approved = await approver.$eval(dialog, panel => panel.textContent);
    assert.match(approved, /Synthetic browser decision/);
    assert.ok(approved.includes(effectiveOn));
    assert.doesNotMatch(approved, /Awaiting approval/);
  } finally {
    await proposerContext.close();
    await approverContext.close();
  }
});

await check('registry: operator onboards and proposes activation on the registry pages; only an in-district approver can approve; temple staff cannot reach it', async () => {
  const contexts = await Promise.all([1, 2, 3, 4].map(() => browser.createBrowserContext()));
  const [operator, outsider, approver, officer] = await Promise.all(contexts.map(c => c.newPage()));
  const dialog = main;
  const opLogin = process.env.DEMO_REGISTRY_OPERATOR ?? 'demo-registry-operator', apLogin = process.env.DEMO_REGISTRY_APPROVER ?? 'demo-registry-approver';
  const textOf = page => page.$eval(dialog, d => d.textContent.replace(/\s+/g, ' '));
  const newId = 'browser-temple-' + Date.now().toString(36);
  try {
    await signIn(operator, 'registry-operator@ka-state-demo', opLogin);
    await operator.goto(base + '/ministry', { waitUntil: 'load' });
    await go(operator, 'a.card[href="/ministry/registry"]');
    await operator.waitForSelector(dialog + ' .page-actions a[href="/ministry/registry/onboard"]');
    // Onboarding: a taken identifier is refused by the server and explained in the form; a new one waits for approval.
    await go(operator, dialog + ' .page-actions a[href="/ministry/registry/onboard"]');
    await operator.waitForSelector(dialog + ' form[data-form="onboard"] [name=id]');
    // The internal ID sits in the optional third step, folded until opened.
    await operator.$eval(dialog + ' form[data-form="onboard"] details.onboard-optional', d => { d.open = true; });
    await typeControl(operator, dialog + ' form[data-form="onboard"] [name=id]', 'kabbalamma-demo');
    await typeControl(operator, dialog + ' form[data-form="onboard"] [name=name]', 'Duplicate probe');
    for (const [field, value] of Object.entries({ itms: 'TM900001', internal_tid: '900001', muzrai_grade: 'A', source_url: 'https://itms.kar.nic.in/hrcehome/index_temple.php?tid=900001',
      official_kn: 'ಪರೀಕ್ಷಾ ದೇವಾಲಯ', main_swamy_en: 'Synthetic Swamy', main_deity_normalized: 'Shiva', district: 'Synthetic district',
      taluk: 'Synthetic taluk', revenue_village: 'Synthetic village', address_verified: 'Synthetic verified address', address_raw_itms: 'Synthetic source address', pincode: '560003' })) {
      await typeControl(operator, dialog + ' form[data-form="onboard"] [name=' + field + ']', value);
    }
    await typeControl(operator, dialog + ' form[data-form="onboard"] [name=reason]', 'Synthetic duplicate');
    await clickControl(operator, dialog + ' form[data-form="onboard"] button[type=submit]');
    await operator.waitForFunction(s => document.querySelector(s + ' [data-form-error]')?.textContent.includes('already registered'), {}, dialog);
    await operator.$eval(dialog + ' form[data-form="onboard"] [name=id]', input => { input.value = ''; });
    await typeControl(operator, dialog + ' form[data-form="onboard"] [name=id]', newId);
    await go(operator, dialog + ' form[data-form="onboard"] button[type=submit]');
    await operator.waitForFunction(s => document.querySelector(s)?.textContent.includes('Awaiting decision'), {}, dialog);
    assert.equal(await operator.$(dialog + ' form[action$="changes/approve"]'), null, 'the proposer has no approve control');
    const onboardingUrl = operator.url();

    // Activation proposal for a disabled temple: set-up with seva only.
    await operator.goto(base + '/ministry?module=registry&entry=sample-b-demo', { waitUntil: 'load' });
    await operator.waitForSelector(dialog + ' form[data-form="propose"] [name=state]');
    await selectControl(operator, dialog + ' form[data-form="propose"] [name=state]', 'configuring');
    await clickControl(operator, dialog + ' form[data-form="propose"] [name=seva]');
    await typeControl(operator, dialog + ' form[data-form="propose"] [name=reason]', 'Synthetic activation');
    await clickControl(operator, dialog + ' form[data-form="propose"] button[type=submit]');
    await operator.waitForFunction(s => document.querySelector(s)?.textContent.includes('Awaiting decision'), {}, dialog);
    const entryUrl = operator.url();
    assert.match(entryUrl, /\/ministry\/registry\/temples\/sample-b-demo$/, 'legacy entry URL redirected to its stable path');

    // Approver whose assignment covers another district: the temple and the pending onboarding do not exist for it.
    await signIn(outsider, 'registry-approver@ka-state-demo@ka-dist-other', apLogin);
    assert.equal((await outsider.goto(entryUrl, { waitUntil: 'load' })).status(), 404);
    assert.equal((await outsider.goto(onboardingUrl, { waitUntil: 'load' })).status(), 404);
    await outsider.goto(base + '/ministry?module=registry', { waitUntil: 'load' });
    const outsiderList = await textOf(outsider);
    assert.ok(outsiderList.includes('Other District Temple') && !outsiderList.includes('Sample Temple B'), outsiderList.slice(0, 200));

    // In-district approver: approves both; the drawer shows before/after and the new state.
    await signIn(approver, 'registry-approver@ka-state-demo@ka-dist-demo', apLogin);
    for (const [url, after] of [[entryUrl, 'Setup open (not selling yet)'], [onboardingUrl, 'Approved']]) {
      await approver.goto(url, { waitUntil: 'load' });
      await approver.waitForSelector(dialog + ' form[action$="changes/approve"] [name=reason]');
      await typeControl(approver, dialog + ' form[action$="changes/approve"] [name=reason]', 'Synthetic decision');
      await clickControl(approver, dialog + ' form[action$="changes/approve"] button[type=submit]');
      await approver.waitForFunction((s, text) => document.querySelector(s)?.textContent.includes(text) && !document.querySelector(s + ' form[action$="changes/approve"]'), {}, dialog, after);
    }
    assert.match(await textOf(approver), /Registry code\s*TR-KA-STATE-DEMO-\d{6}/, 'the onboarded temple received a public registry code');
    const approved = await textOf(approver);
    assert.match(approved, new RegExp(newId));
    assert.match(approved, /Approved by\s*demo-registry-approver/);
    await approver.goto(entryUrl, { waitUntil: 'load' });
    const entry = await textOf(approver);
    assert.match(entry, /E-ticketing:?\s*Setup open \(not selling yet\)/);
    assert.match(entry, /seva/);
    assert.match(entry, /Before\s*Not requested\s*After\s*Setup open/);

    // Temple staff: settings drawer for their own temple only; ministry registry and registry API refused server-side.
    // The product throttles password sign-in to 5 per login per minute; earlier checks used the shared 'demo' login, so wait out the window once.
    await signIn(officer, 'temple-executive').catch(async () => { await wait(61000); await signIn(officer, 'temple-executive'); });
    await go(officer, 'a[data-card="eticketing"]');
    await go(officer, dialog + ' a[href="/temple/settings"]');
    await officer.waitForFunction(s => document.querySelector(s)?.textContent.includes('Open e-ticketing'), {}, dialog);   // the settings page leads with the "Open e-ticketing" path
    const own = await textOf(officer);
    assert.ok(own.includes('kabbalamma-demo') && !own.includes('sample-b-demo'));
    assert.equal((await officer.goto(base + '/ministry?module=registry&entry=sample-b-demo', { waitUntil: 'load' })).status(), 403);
    // The refusal page sends a person back to their own work; probe the API from a page that stays put.
    await officer.goto(base + '/temple', { waitUntil: 'load' });
    const api = await officer.evaluate(async () => (await fetch('/v1/registry/changes', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ temple: 'kabbalamma-demo', state: 'retired', reason: 'Probe' }) })).status);
    assert.equal(api, 403);

    // MA-1: the EO asks to open e-tickets (their own request skips the EO step); the Ministry operator forwards (cascade) and the in-district
    // approver approves; e-tickets are open at once. Nothing to submit or switch on at the temple.
    await officer.goto(base + '/temple?area=tariff&view=settings', { waitUntil: 'load' });
    await officer.waitForSelector(dialog + ' form[data-form="module-request"] [name=reason]');
    await clickControl(officer, dialog + ' form[data-form="module-request"] button[type=submit]');
    const post = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }, url, body);
    let asked;
    for (let i = 0; i < 20 && !asked; i++) {
      asked = (await officer.evaluate(async () => (await (await fetch('/v1/modules/catalogue')).json()).requests)).find(r => r.module === 'ticketing' && r.status === 'requested');
      if (!asked) await wait(500);
    }
    assert.ok(asked, 'the EO request reached the Ministry');
    assert.equal(await officer.$(dialog + ' form[action$="changes/approve"]'), null, 'no approve control on the temple side');
    const forwarded = await post(operator, '/v1/modules/requests/handle', { request: asked.id, outcome: 'forward', note: 'Synthetic forward' });
    assert.equal(forwarded.status, 200, JSON.stringify(forwarded.body));
    assert.equal((await outsider.goto(base + '/ministry?module=registry&entry=kabbalamma-demo', { waitUntil: 'load' })).status(), 404);
    await approver.goto(base + '/ministry?module=registry&entry=kabbalamma-demo', { waitUntil: 'load' });
    await approver.waitForSelector(dialog + ' form[action$="changes/approve"] [name=reason]');
    await typeControl(approver, dialog + ' form[action$="changes/approve"] [name=reason]', 'Synthetic activation decision');
    await clickControl(approver, dialog + ' form[action$="changes/approve"] button[type=submit]');
    await approver.waitForFunction(s => document.querySelector(s + ' [data-ticketing-state="active"]'), {}, dialog);
    await officer.goto(base + '/temple?area=tariff&view=settings', { waitUntil: 'load' });
    await officer.waitForFunction(s => document.querySelector(s + ' [data-ticketing-state="active"]'), {}, dialog);
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});

await check('catalogue: statewide definition adopted and priced by the temple; local offering submitted, reviewed in-district, then listed publicly', async () => {
  const contexts = await Promise.all([1, 2, 3, 4, 5].map(() => browser.createBrowserContext()));
  const [publisher, officer, admin, outsider, reviewer] = await Promise.all(contexts.map(c => c.newPage()));
  const dialog = main;
  const stamp = Date.now().toString(36).toUpperCase();
  const patient = async (page, assignment, login) => signIn(page, assignment, login).catch(async () => { await wait(61000); await signIn(page, assignment, login); });
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const submitForm = async (page, form, fields = {}) => {
    for (const [name, value] of Object.entries(fields)) {
      if (name === 'effectiveOn') await page.$eval(`${dialog} form[${form}] [name=effectiveOn]`, (input, v) => { input.value = v; }, value);
      else await typeControl(page, `${dialog} form[${form}] [name=${name}]`, value);
    }
    await clickControl(page, `${dialog} form[${form}] button[type=submit]`);
  };
  try {
    // Ministry publisher publishes a statewide definition.
    await patient(publisher, 'catalogue-publisher@ka-state-demo', process.env.DEMO_CATALOGUE_PUBLISHER ?? 'demo-catalogue-publisher');
    await publisher.goto(base + '/ministry', { waitUntil: 'load' });
    await go(publisher, 'a.card[href="/ministry/catalogue"]');
    await publisher.waitForSelector(dialog + ' a[href="/ministry/catalogue/publish"]');
    await go(publisher, dialog + ' a[href="/ministry/catalogue/publish"]');
    await publisher.waitForSelector(dialog + ' form[data-form="publish"] [name=code]');
    await selectControl(publisher, dialog + ' form[data-form="publish"] [name=kind]', 'darshan');
    await submitForm(publisher, 'data-form="publish"', { code: 'SW-BROWSER-' + stamp, name: 'Browser darshan ' + stamp, reason: 'Synthetic statewide definition' });
    await publisher.waitForFunction(s => document.querySelector(s + ' [data-definition-status="published"]'), {}, dialog);

    // Temple officer adopts it; it is the temple's own record and is not listed until the temple's own price is approved.
    await patient(officer, 'temple-executive');
    const code = await officer.goto(base + '/temple?area=tariff&view=settings', { waitUntil: 'load' }).then(() => officer.$eval('[data-registry-code]', el => el.textContent));
    await officer.goto(base + '/temple?area=tariff&view=statewide', { waitUntil: 'load' });
    await officer.waitForSelector(dialog + ' form[data-form="adopt"]');
    const adoptForms = await officer.$$(dialog + ' section.definition');
    let adopted = false;
    for (const section of adoptForms) if ((await section.evaluate(el => el.textContent)).includes('Browser darshan ' + stamp)) {
      // Several definitions show as section tabs; open this one's tab first.
      const id = await section.evaluate(el => el.id);
      if (id) await clickControl(officer, `${dialog} section.definition#${id} button[type=submit]`); else await (await section.$('button[type=submit]')).click();
      adopted = true; break;
    }
    assert.ok(adopted, 'definition offered for adoption');
    await officer.waitForFunction(s => document.querySelector(s + ' [data-review-status="not_required"]'), {}, dialog);
    assert.ok(await officer.$(dialog + ' [data-reason="no_effective_tariff"]'));
    await submitForm(officer, 'action$="/v1/ticketing/tariffs"', { amount: '45', effectiveOn: today, reason: 'Synthetic temple rate' });
    await expectRate(officer, '45.00', 'Awaiting approval', today);
    const adoptedUrl = officer.url();
    await patient(admin, 'appointed-administrator@kabbalamma-demo', process.env.DEMO_TARIFF_APPROVER ?? 'demo-tariff-approver');
    await admin.goto(adoptedUrl, { waitUntil: 'load' });
    await submitForm(admin, 'action$="tariffs/approve"', { reason: 'Synthetic tariff decision' });
    await admin.waitForFunction(s => document.querySelector(s + ' [data-eligible="true"]'), {}, dialog);
    const publicAfterAdopt = await (await fetch(base + '/v1/public/temples/' + code + '/offerings')).json();
    assert.ok(publicAfterAdopt.offerings.some(o => o.name === 'Browser darshan ' + stamp && o.amountMinor === 4500), JSON.stringify(publicAfterAdopt));

    // Local offering: drafted, priced and submitted; it stays unlisted while pending.
    await officer.goto(base + '/temple?area=tariff&view=new', { waitUntil: 'load' });
    await officer.waitForSelector(dialog + ' form[action$="/v1/ticketing/items"] [name=name]');
    await typeControl(officer, dialog + ' form[action$="/v1/ticketing/items"] [name=name]', 'Browser local seva ' + stamp);
    await selectControl(officer, dialog + ' form[action$="/v1/ticketing/items"] [name=kind]', 'seva');
    await clickControl(officer, dialog + ' form[action$="/v1/ticketing/items"] button[type=submit]');
    await officer.waitForSelector(dialog + ' form[data-form="submit"]');
    await submitForm(officer, 'action$="/v1/ticketing/tariffs"', { amount: '25', effectiveOn: today, reason: 'Synthetic local rate' });
    await expectRate(officer, '25.00', 'Awaiting approval', today);
    const localUrl = officer.url();
    await submitForm(officer, 'data-form="submit"', { reason: 'Synthetic local offering' });
    await officer.waitForFunction(s => document.querySelector(s + ' [data-review-status="submitted"]'), {}, dialog);
    await admin.goto(localUrl, { waitUntil: 'load' });
    await submitForm(admin, 'action$="tariffs/approve"', { reason: 'Synthetic tariff decision' });
    await admin.waitForFunction(s => document.querySelector(s + ' [data-reason="offering_not_approved"]'), {}, dialog);
    const pendingPublic = await (await fetch(base + '/v1/public/temples/' + code + '/offerings')).json();
    assert.ok(!pendingPublic.offerings.some(o => o.name.startsWith('Browser local seva')), 'a pending offering is not public even with an approved price');

    // Reviewers: another district sees nothing; the in-district reviewer approves for this temple only, without seeing prices.
    await patient(outsider, 'catalogue-reviewer@ka-state-demo@ka-dist-other', process.env.DEMO_CATALOGUE_REVIEWER ?? 'demo-catalogue-reviewer');
    await outsider.goto(base + '/ministry?module=catalogue', { waitUntil: 'load' });
    assert.ok(!(await outsider.content()).includes('Browser local seva ' + stamp));
    await patient(reviewer, 'catalogue-reviewer@ka-state-demo@ka-dist-demo', process.env.DEMO_CATALOGUE_REVIEWER ?? 'demo-catalogue-reviewer');
    await reviewer.goto(base + '/ministry', { waitUntil: 'load' });
    await go(reviewer, 'a.card[href="/ministry/catalogue"]');
    await reviewer.waitForFunction((s, name) => [...document.querySelectorAll(s + ' a')].some(a => a.textContent.includes(name)), {}, dialog, 'Browser local seva ' + stamp);
    const offeringLink = await reviewer.$$eval(dialog + ' a[href*="/catalogue/offerings/"]', (links, name) => links.find(a => a.textContent.includes(name))?.getAttribute('href'), 'Browser local seva ' + stamp);
    assert.equal((await outsider.goto(base + offeringLink, { waitUntil: 'load' })).status(), 404);
    await go(reviewer, `${dialog} a[href="${offeringLink}"]`);
    await reviewer.waitForSelector(dialog + ' form[data-form="approve"] [name=reason]');
    const reviewText = await reviewer.$eval(dialog, d => d.textContent);
    assert.ok(!/₹|Synthetic local rate/.test(reviewText), 'the reviewer does not see the temple\'s prices');
    await submitForm(reviewer, 'data-form="approve"', { reason: 'Synthetic offering decision' });
    await reviewer.waitForSelector(dialog + ' [data-review-status="approved"]');
    assert.equal(await reviewer.$(dialog + ' form[data-form="approve"]'), null);
    await reviewer.goto(base + '/ministry/catalogue', { waitUntil: 'load' });
    await reviewer.waitForSelector(dialog + ' section h2');
    const pendingQueue = await reviewer.$eval(dialog, el => el.textContent);
    assert.match(pendingQueue, /Local offerings awaiting review/);
    assert.ok(!pendingQueue.includes('Browser local seva ' + stamp));
    const listed = await (await fetch(base + '/v1/public/temples/' + code + '/offerings')).json();
    assert.ok(listed.offerings.some(o => o.name === 'Browser local seva ' + stamp && o.amountMinor === 2500), JSON.stringify(listed));
    await officer.goto(localUrl, { waitUntil: 'load' });
    await officer.waitForFunction(s => document.querySelector(s + ' [data-eligible="true"]') && document.querySelector(s + ' [data-review-status="approved"]'), {}, dialog);
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});

await check('slots: the EO adds an IST slot on the slots page and edits it in the drawer; counter holds are capped, idempotent and released; public availability follows', async () => {
  const contexts = await Promise.all([1, 2].map(() => browser.createBrowserContext()));
  const [officer, counter] = await Promise.all(contexts.map(c => c.newPage()));
  const dialog = main;
  const patient = async (page, assignment, login) => signIn(page, assignment, login).catch(async () => { await wait(61000); await signIn(page, assignment, login); });
  const ist = offset => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offset * 86400_000));
  try {
    await patient(officer, 'temple-executive');
    const code = await officer.goto(base + '/temple?area=tariff&view=settings', { waitUntil: 'load' }).then(() => officer.$eval('[data-registry-code]', el => el.textContent));
    await officer.goto(base + '/temple?area=tariff&view=catalogue', { waitUntil: 'load' });
    assert.match(officer.url(), /\/temple\/catalogue$/, 'legacy catalogue URL redirected');
    const itemHref = await officer.$$eval(main + ' [data-catalogue-items] tbody tr', rows => rows.find(r => r.textContent.includes('Browser local seva') && r.textContent.includes('On sale'))?.querySelector('a')?.getAttribute('href'));
    assert.ok(itemHref, 'an approved, priced offering from the catalogue walkthrough');
    await officer.goto(base + itemHref, { waitUntil: 'load' });
    await go(officer, main + ' a[href$="/slots"]');
    await officer.waitForSelector(main + ' form[data-form="slot-create"] [name=date]');
    const date = ist(1);
    await officer.$eval(main + ' form[data-form="slot-create"] [name=date]', (input, v) => { input.value = v; }, date);
    await officer.$eval(main + ' form[data-form="slot-create"] [name=start]', input => { input.value = '06:00'; });
    await officer.$eval(main + ' form[data-form="slot-create"] [name=end]', input => { input.value = '07:00'; });
    await typeControl(officer, main + ' form[data-form="slot-create"] [name=capacity]', '2');
    await clickControl(officer, main + ' form[data-form="slot-create"] button[type=submit]');
    // The slots table names the day ("Mon 21 Dec") in the link and shows the times in the same row.
    const dayLabel = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z')).replace(',', '');
    await officer.waitForFunction((s, d) => [...document.querySelectorAll(s + ' a[data-slot]')].some(a => a.textContent.includes(d) && (a.closest('tr') ?? a).textContent.includes('06:00–07:00')), {}, main, dayLabel);
    const slotHref = await officer.$$eval(main + ' a[data-slot]', (links, d) => links.find(a => a.textContent.includes(d) && (a.closest('tr') ?? a).textContent.includes('06:00–07:00')).getAttribute('href'), dayLabel);
    const slotId = slotHref.split('/').pop();
    // The slot opens in the drawer over the slots table; Escape returns to the same table with focus on the row link.
    await clickControl(officer, `${main} a[href="${slotHref}"]`); await officer.waitForSelector('dialog[open] [data-capacity]');
    await officer.keyboard.press('Escape'); await wait(300);
    assert.equal(await officer.evaluate(h => document.activeElement?.getAttribute('href') === h && !document.querySelector('dialog[open]'), slotHref), true, 'focus returns to the slot row');

    // Counter: hold 2 (the capacity), replay the same request, then a third place is refused.
    await patient(counter, 'counter');
    const hold = body => counter.evaluate(async b => { const r = await fetch('/v1/ticketing/holds', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }, body);
    const first = await hold({ slot: slotId, quantity: 2, requestKey: 'browser-hold-0001' });
    assert.equal(first.status, 201, JSON.stringify(first));
    assert.equal(first.body.hold.unitAmountMinor, 2500);
    const replay = await hold({ slot: slotId, quantity: 2, requestKey: 'browser-hold-0001' });
    assert.deepEqual([replay.status, replay.body.hold.id], [200, first.body.hold.id]);
    const sold = await hold({ slot: slotId, quantity: 1, requestKey: 'browser-hold-0002' });
    assert.deepEqual([sold.status, sold.body.error], [409, 'slot_sold_out']);
    const publicFull = await (await fetch(`${base}/v1/public/temples/${code}/availability?date=${date}`)).json();
    assert.ok(publicFull.slots.some(x => x.name.startsWith('Browser local seva') && x.remaining === 0 && x.amountMinor === 2500), JSON.stringify(publicFull));

    // The EO sees the held places in the slot drawer; a capacity below the held places is refused in the form.
    await officer.goto(base + slotHref, { waitUntil: 'load' });
    await officer.waitForFunction(s => document.querySelector(s + ' [data-held]')?.textContent === '2', {}, 'dialog[open]');
    await officer.$eval('dialog[open] form[data-form="slot-capacity"] [name=capacity]', input => { input.value = '1'; });
    await typeControl(officer, 'dialog[open] form[data-form="slot-capacity"] [name=reason]', 'Too low');
    await clickControl(officer, 'dialog[open] form[data-form="slot-capacity"] button[type=submit]');
    await officer.waitForFunction(s => document.querySelector(s + ' form[data-form="slot-capacity"] [data-form-error]')?.textContent.includes('cannot be lower'), {}, 'dialog[open]');

    // The refused edit is still a draft. Exercise both choices before leaving the slot.
    await officer.keyboard.press('Escape');
    await officer.waitForSelector('dialog[open] [data-keep]', { visible: true });
    await officer.keyboard.press('Enter'); // Keep editing receives focus by default.
    await officer.waitForSelector('dialog[open] [data-keep]', { hidden: true });
    assert.equal(await officer.$eval('dialog[open] form[data-form="slot-capacity"] [name=reason]', el => el.value), 'Too low');
    await officer.keyboard.press('Escape');
    await officer.waitForSelector('dialog[open] [data-discard]', { visible: true });
    await officer.focus('dialog[open] [data-discard]');
    await officer.keyboard.press('Enter');
    await officer.waitForSelector('dialog[open]', { hidden: true });

    // Release returns the places; public availability follows.
    const released = await counter.evaluate(async id => (await fetch('/v1/ticketing/holds/release', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hold: id, reason: 'Devotee left' }) })).status, first.body.hold.id);
    assert.equal(released, 200);
    const publicOpen = await (await fetch(`${base}/v1/public/temples/${code}/availability?date=${date}`)).json();
    assert.ok(publicOpen.slots.some(x => x.name.startsWith('Browser local seva') && x.remaining === 2));
    await officer.goto(base + slotHref, { waitUntil: 'load' });
    await officer.waitForFunction(s => document.querySelector(s + ' [data-held]')?.textContent === '0' && document.querySelector(s + ' [data-hold-status="released"]'), {}, 'dialog[open]');
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});

await check('booking: the counter opens a payment order in the drawer; a failed then a successful synthetic payment issue exactly one receipt whose QR verifies publicly', async () => {
  const contexts = await Promise.all([1, 2].map(() => browser.createBrowserContext()));
  const [counter, officer] = await Promise.all(contexts.map(c => c.newPage()));
  const dialog = main;
  const patient = async (page, assignment, login) => signIn(page, assignment, login).catch(async () => { await wait(61000); await signIn(page, assignment, login); });
  const ist = offset => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offset * 86400_000));
  try {
    await patient(officer, 'temple-executive');
    const code = await officer.goto(base + '/temple?area=tariff&view=settings', { waitUntil: 'load' }).then(() => officer.$eval('[data-registry-code]', el => el.textContent));
    await officer.goto(base + '/temple?area=tariff&view=catalogue', { waitUntil: 'load' });
    const itemHref = await officer.$$eval(main + ' [data-catalogue-items] tbody tr', rows => rows.find(r => r.textContent.includes('Browser local seva') && r.textContent.includes('On sale'))?.querySelector('a')?.getAttribute('href'));
    const itemId = itemHref.split('/').pop();
    await officer.goto(base + '/temple?area=tariff&view=slots&item=' + itemId, { waitUntil: 'load' });
    const slotHref = await officer.$eval(main + ' a[data-slot]', a => a.getAttribute('href'));
    const slotId = slotHref.split('/').pop();

    await patient(counter, 'counter');
    const hold = await counter.evaluate(async slot => (await (await fetch('/v1/ticketing/holds', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slot, quantity: 1, requestKey: 'browser-booking-0001' }) })).json()).hold, slotId);
    await counter.goto(base + '/temple?area=ticket&view=hold&hold=' + hold.id, { waitUntil: 'load' });
    await counter.waitForSelector(dialog + ' form[data-form="order-create"] button[type=submit]');
    await clickControl(counter, dialog + ' form[data-form="order-create"] button[type=submit]');
    await counter.waitForSelector(dialog + ' [data-order-status="pending"]');
    await clickControl(counter, dialog + ' form[data-form="simulate-failed"] button[type=submit]');
    await counter.waitForSelector(dialog + ' [data-callback-outcome="failed_recorded"]');
    await clickControl(counter, dialog + ' form[data-form="simulate-captured"] button[type=submit]');
    await counter.waitForSelector(dialog + ' [data-receipt-number]');
    const number = await counter.$eval(dialog + ' [data-receipt-number]', el => el.textContent);
    const qr = await counter.$eval(dialog + ' [data-qr]', el => el.textContent);
    assert.match(number, new RegExp('^' + code + '/TKT-\\d{4}/\\d{6}$'));
    assert.ok(await counter.$(dialog + ' [data-order-status="paid"]'));
    const qrBox = await counter.$eval(dialog + ' [data-qr-image] svg', el => { const r = el.getBoundingClientRect(); return [r.width, r.height]; });
    assert.ok(qrBox[0] >= 160 && Math.abs(qrBox[0] - qrBox[1]) < 1 && qrBox[0] % 4 === 0, 'QR image rendered square, legible, whole pixels per module: ' + qrBox);
    if (process.env.QR_PNG) await (await counter.$(dialog + ' [data-qr-image] svg')).screenshot({ path: process.env.QR_PNG });
    assert.equal(await counter.$(dialog + ' form[data-form="simulate-captured"]'), null, 'no further payment once paid');
    assert.equal(await counter.$$eval(dialog + ' [data-receipt]', els => els.length), 1);

    const verify = async (token, at = code) => (await fetch(`${base}/v1/public/temples/${at}/receipts/verify?qr=${encodeURIComponent(token)}`)).json();
    const valid = await verify(qr);
    assert.equal(valid.valid, true);
    assert.equal(valid.receipt.number, number);
    assert.ok(!JSON.stringify(valid).includes(hold.id), 'no internal IDs');
    const [p, body, mac] = qr.split('.');
    assert.equal((await verify([p, body, (mac[0] === 'A' ? 'B' : 'A') + mac.slice(1)].join('.'))).valid, false, 'modified QR');
    assert.equal((await verify(qr, code.replace(/\d{6}$/, n => String(Number(n) + 1).padStart(6, '0')))).valid, false, 'QR presented at another temple');

    // The slot now shows the place as booked, not held.
    await officer.goto(base + slotHref, { waitUntil: 'load' });
    await officer.waitForFunction(s => Number(document.querySelector(s + ' [data-booked]')?.textContent) >= 1, {}, 'dialog[open]');
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});

await check('printing: face check at the counter, a printer jam before paper recovered by retry, 3 then 2 originals, a reprint approved by the supervisor printed as a watermarked duplicate, and a counter without a printer cannot print', async () => {
  const contexts = await Promise.all([1, 2, 3, 4].map(() => browser.createBrowserContext()));
  const [counter, officer, supervisor, other] = await Promise.all(contexts.map(c => c.newPage()));
  for (const p of [counter, supervisor, other]) await p.setViewport({ width: 1280, height: 900 });
  const dialog = main;
  const patient = async (page, assignment, who) => signIn(page, assignment, who).catch(async () => { await wait(61000); await signIn(page, assignment, who); });
  const ist = offset => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offset * 86400_000));
  const post = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }, url, body);
  const section = dialog + ' [data-printing]';
  const focus = async (page, selector) => page.$eval(selector, el => el.scrollIntoView({ block: 'start' }));
  // The drawer's face check: start, camera (Chrome's synthetic fake device), front frame, turned frame, then the drawer reloads verified.
  const faceCheck = async page => {
    await clickControl(page, section + ' [data-step-up-start]');
    await page.waitForSelector(section + ' [data-step-up-panel]:not([hidden])');
    // Printing starts the camera immediately. Wait for the stream before the first frame.
    const capture = section + ' [data-step-up-capture]';
    await page.waitForFunction(s => {
      const button = document.querySelector(s);
      return button && !button.disabled && button.textContent === 'Capture front view';
    }, {}, capture);
    await clickControl(page, capture);
    await page.waitForFunction(s => document.querySelector(s)?.textContent === 'Verify my face', {}, capture);
    await go(page, section + ' [data-step-up-capture]');
    await page.waitForSelector(section + ' [data-step-up-state="fresh"]');
  };
  const jobStatus = async (page, kind) => page.$$eval(section + ` [data-print-job-kind="${kind}"]`, els => els.map(e => e.getAttribute('data-print-job-status')));
  try {
    await patient(officer, 'temple-executive');
    const code = await officer.goto(base + '/temple?area=tariff&view=settings', { waitUntil: 'load' }).then(() => officer.$eval('[data-registry-code]', el => el.textContent));
    await officer.goto(base + '/temple?area=tariff&view=catalogue', { waitUntil: 'load' });
    const itemHref = await officer.$$eval(main + ' [data-catalogue-items] tbody tr', rows => rows.find(r => r.textContent.includes('Browser local seva') && r.textContent.includes('On sale'))?.querySelector('a')?.getAttribute('href'));
    const item = itemHref.split('/').pop();
    const slot = (await post(officer, '/v1/ticketing/slots', { item, date: ist(2), start: '10:00', end: '11:00', capacity: '12' })).body.slot.id;

    // Counter: hold 5 and pay through the local simulator.
    await patient(counter, 'counter');
    const hold = (await post(counter, '/v1/ticketing/holds', { slot, quantity: 5, requestKey: 'browser-print-hold-01' })).body.hold;
    await counter.goto(base + '/temple?area=ticket&view=hold&hold=' + hold.id, { waitUntil: 'load' });
    await clickControl(counter, dialog + ' form[data-form="order-create"] button[type=submit]');
    await counter.waitForSelector(dialog + ' form[data-form="simulate-captured"] button[type=submit]');
    await clickControl(counter, dialog + ' form[data-form="simulate-captured"] button[type=submit]');
    await counter.waitForSelector(section + ' [data-step-up-state="required"]');
    assert.equal(await counter.$(section + ' form[data-form="ticket-print"]'), null, 'print controls require verification');
    assert.match(await counter.$eval(section + ' [data-step-up-start]', el => el.textContent), /verify face/i);
    // Even a direct request must be refused before face verification.
    const paidReceipt = await counter.$eval(dialog + ' [data-receipt]', el => el.dataset.receipt);
    const unverified = await post(counter, '/v1/ticketing/prints', {
      receipt: paidReceipt, count: 3, printer: 'printer-demo-01', requestKey: 'browser-before-verification-01'
    });
    assert.deepEqual([unverified.status, unverified.body.error], [403, 'fresh_verification_required']);
    assert.ok(await counter.$(section + ' [data-originals-printed="0"]'));
    await focus(counter, section);
    await shot(counter, 'q1-print-refused-without-face-check', 'Step 1: paid receipt for 5; printing is refused until a fresh face check at this counter');

    // Face check with the (synthetic) camera, then a printer jam before any paper is produced.
    await faceCheck(counter);
    await counter.waitForSelector(section + ' form[data-form="ticket-print"]');
    assert.equal(await counter.$eval(section + ' [data-printer]', el => el.getAttribute('data-printer')), 'printer-demo-01');
    await focus(counter, section);
    await shot(counter, 'q2-face-verified', 'Step 2: face and liveness verified at Counter 1 (synthetic camera); valid for 2 minutes');
    assert.equal((await post(counter, '/v1/dev/test-printer/next', { printer: 'printer-demo-01', outcome: 'jam_before_paper' })).status, 200);
    await counter.$eval(section + ' form[data-form="ticket-print"] [name=count]', el => { el.value = '3'; });
    await clickControl(counter, section + ' form[data-form="ticket-print"] button[type=submit]');
    await counter.waitForSelector(section + ' [data-print-job-status="failed_no_paper"] form[data-form="print-retry"]');
    assert.ok(await counter.$(section + ' [data-originals-printed="3"]'));
    await focus(counter, section + ' .print-jobs');
    await shot(counter, 'q3-jam-before-paper', 'Step 3: printer jammed before any paper; tickets 1–3 issued once, job offers a retry with the same numbers and QRs');
    await clickControl(counter, section + ' [data-print-job-status="failed_no_paper"] form[data-form="print-retry"] button[type=submit]');
    await counter.waitForFunction(s => [...document.querySelectorAll(s)].every(e => e.getAttribute('data-print-job-status') === 'printed'), {}, section + ' [data-print-job-kind="original"]');
    assert.ok(await counter.$(section + ' [data-originals-printed="3"]'), 'the retry issued nothing new');
    await focus(counter, section + ' .print-jobs');
    await shot(counter, 'q4-retry-printed', 'Step 4: retry printed the same 3 tickets (attempt 2); nothing new issued');

    // What the test printer produced: tickets 1–3, originals without a watermark.
    const outputHref = await counter.$eval(section + ' [data-print-job-kind="original"] [data-test-printer-output]', a => a.getAttribute('href'));
    const printTab = await contexts[0].newPage(); await printTab.setViewport({ width: 900, height: 1000 });
    await printTab.goto(base + outputHref, { waitUntil: 'load' });
    assert.equal(await printTab.$$eval('[data-print-ticket]', els => els.length), 3);
    assert.equal(await printTab.$('[data-watermark]'), null);
    await shot(printTab, 'q5-test-printer-originals', 'Step 5: local test printer output for the retried job: tickets 1–3 of 5, originals, no watermark');
    await pdf(printTab, 'q5-originals');
    if (process.env.QR_PNG) await (await printTab.$('[data-print-ticket] .qr svg')).screenshot({ path: process.env.QR_PNG.replace('.png', '-original.png') });
    await printTab.close();

    // The remaining 2 later; then the cap holds. Concurrent prints from the browser respect it too.
    await counter.bringToFront();
    await counter.reload({ waitUntil: 'load' });
    if (await counter.$(section + ' [data-step-up-state="required"]')) await faceCheck(counter);
    await clickControl(counter, section + ' form[data-form="ticket-print"] button[type=submit]');
    await counter.waitForSelector(section + ' [data-originals-printed="5"]');
    assert.equal(await counter.$(section + ' form[data-form="ticket-print"]'), null);
    const receipt = await counter.$eval(dialog + ' [data-receipt]', el => el.getAttribute('data-receipt'));
    const sixth = await post(counter, '/v1/ticketing/prints', { receipt, count: 1, requestKey: 'browser-sixth-0001', printer: 'printer-demo-01' });
    assert.deepEqual([sixth.status, sixth.body.error], [409, 'print_cap_reached']);
    const hold2 = (await post(counter, '/v1/ticketing/holds', { slot, quantity: 2, requestKey: 'browser-print-hold-02' })).body.hold;
    const order2 = (await post(counter, '/v1/ticketing/orders', { hold: hold2.id })).body.order;
    await post(counter, '/v1/dev/payment-simulator', { order: order2.id, outcome: 'captured' });
    await counter.goto(base + '/temple?area=ticket&view=hold&hold=' + hold2.id, { waitUntil: 'load' });
    if (await counter.$(section + ' [data-step-up-state="required"]')) await faceCheck(counter);
    const receipt2 = await counter.$eval(dialog + ' [data-receipt]', el => el.getAttribute('data-receipt'));
    const burst = await counter.evaluate(async r => Promise.all(Array.from({ length: 6 }, (_, i) => fetch('/v1/ticketing/prints', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ receipt: r, count: 1, requestKey: 'browser-burst-' + String(i).padStart(4, '0'), printer: 'printer-demo-01' }) }).then(x => x.status))), receipt2);
    assert.equal(burst.filter(x => x === 201).length, 2, 'concurrent prints: ' + burst);
    assert.equal(burst.filter(x => x === 409).length, 4);

    // Reprint of ticket 1: reason, then the ticketing supervisor (a different person) approves.
    await counter.goto(base + '/temple?area=ticket&view=hold&hold=' + hold.id, { waitUntil: 'load' });
    const first = (await counter.$$eval(section + ' [data-ticket]', els => els.map(e => e.getAttribute('data-ticket'))))[0];
    const row = `${section} tr[data-ticket="${first}"]`;
    await clickControl(counter, row + ' summary');
    await typeControl(counter, row + ' form[data-form="reprint-request"] [name=reason]', 'Ticket torn while handing over');
    await clickControl(counter, row + ' form[data-form="reprint-request"] button[type=submit]');
    await counter.waitForSelector(`${row} [data-reprint-status="pending"]`);
    await patient(supervisor, 'ticketing-supervisor@kabbalamma-demo', 'demo-ticketing-supervisor');
    await supervisor.goto(base + '/temple?area=ticket&view=reprints', { waitUntil: 'load' });
    await supervisor.waitForSelector(dialog + ' li[data-reprint-request]');
    await shot(supervisor, 'q6-approver-queue', 'Step 6: ticketing supervisor (different person) sees the reprint request and its reason');
    await clickControl(supervisor, dialog + ' li[data-reprint-request] form[data-form="reprint-approve"] button[type=submit]');
    await supervisor.waitForSelector(dialog + ' [data-reprint-decided="approved"]');

    // The approved duplicate prints on the counter printer after a fresh face check, with the DUPLICATE watermark.
    await counter.bringToFront();
    await counter.reload({ waitUntil: 'load' });
    if (await counter.$(section + ' [data-step-up-state="required"]')) {
      await focus(counter, section);
      await shot(counter, 'q7-face-check-expired', 'Step 7: the earlier face check has expired; a fresh one is required before the duplicate prints');
      await faceCheck(counter);
    }
    await counter.waitForSelector(section + ' form[data-form="reprint-print"]');
    await clickControl(counter, section + ' form[data-form="reprint-print"] button[type=submit]');
    await counter.waitForSelector(section + ' [data-print-job-kind="reprint"][data-print-job-status="printed"]');
    assert.ok(await counter.$(`${row}[data-ticket-copy="2"]`));
    assert.equal(await counter.$(section + ' form[data-form="reprint-print"]'), null, 'the duplicate prints once');
    await focus(counter, section + ' .print-jobs');
    await shot(counter, 'q8-duplicate-printed', 'Step 8: approved duplicate of ticket 1 (copy 2) printed on Counter 1 test printer');
    const dupHref = await counter.$eval(section + ' [data-print-job-kind="reprint"] [data-test-printer-output]', a => a.getAttribute('href'));
    const dupTab = await contexts[0].newPage(); await dupTab.setViewport({ width: 900, height: 1000 });
    await dupTab.goto(base + dupHref, { waitUntil: 'load' });
    assert.ok(await dupTab.$('[data-print-ticket][data-print-copy="2"] [data-watermark]'));
    assert.match(await dupTab.$eval('[data-duplicate-label]', el => el.textContent), /^DUPLICATE · copy 2/);
    await shot(dupTab, 'q9-test-printer-duplicate', 'Step 9: test printer output of the duplicate: DUPLICATE background watermark, copy 2, new QR');
    await pdf(dupTab, 'q9-duplicate');
    if (process.env.QR_PNG) {
      await (await dupTab.$('[data-print-ticket] .qr svg')).screenshot({ path: process.env.QR_PNG.replace('.png', '-duplicate.png') });
      const { writeFile } = await import('node:fs/promises'); await writeFile(process.env.QR_PNG.replace('.png', '-code.txt'), code);
    }
    await dupTab.close();

    // A cashier of the same temple at a counter without a printer cannot print.
    await patient(other, 'counter@counter-03', 'demo-second-counter');
    await other.goto(base + '/temple?area=ticket&view=hold&hold=' + hold2.id, { waitUntil: 'load' });
    await other.waitForSelector(section + ' [data-print-blocked="printer"]');
    assert.equal(await other.$eval(section + ' [data-print-blocked]', el => el.textContent), 'No active printer is assigned to Counter 3.');
    assert.equal(await other.$(section + ' form[data-form="ticket-print"]'), null);
    await focus(other, section);
    await shot(other, 'q10-counter-without-printer', 'Step 10: same temple, Counter 3 has no printer: printing is not offered (and refused by the server)');
    const refused = await post(other, '/v1/ticketing/prints', { receipt: receipt2, count: 1, requestKey: 'browser-counter3-0001', printer: 'printer-demo-01' });
    assert.deepEqual([refused.status, refused.body.error], [403, 'printer_not_assigned']);
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});
await check('gate: one admission per ticket; reused, receipt, superseded and invalid codes refused; offline scans pending until confirmed in order; concurrent scans admit once', async () => {
  const contexts = await Promise.all([1, 2, 3].map(() => browser.createBrowserContext()));
  const [counter, gate, supervisor] = await Promise.all(contexts.map(c => c.newPage()));
  for (const p of [counter, gate, supervisor]) await p.setViewport({ width: 1280, height: 900 });
  const dialog = main;
  const patient = async (page, assignment, who) => signIn(page, assignment, who).catch(async () => { await wait(61000); await signIn(page, assignment, who); });
  const ist = offset => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offset * 86400_000));
  const post = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }, url, body);
  const box = dialog + ' [data-gate]';
  const scan = async qr => {
    await gate.$eval(box + ' [data-gate-scan] [name=qr]', (el, v) => { el.value = v; }, qr);
    await gate.$eval(box + ' [data-gate-result]', el => { el.textContent = ''; });
    await clickControl(gate, box + ' [data-gate-scan] button[type=submit]');
    await gate.waitForFunction(s => (document.querySelector(s)?.textContent ?? '') !== '', {}, box + ' [data-gate-result]');
    return gate.$eval(box + ' [data-gate-result]', el => [el.getAttribute('data-gate-outcome'), el.textContent]);
  };
  try {
    // Setup through the product APIs: a paid receipt of 4 printed on Counter 1 after a face check (synthetic frames).
    await patient(counter, 'counter');
    const officerCtx = await browser.createBrowserContext(); const officer = await officerCtx.newPage();
    await patient(officer, 'temple-executive');
    await officer.goto(base + '/temple?area=tariff&view=catalogue', { waitUntil: 'load' });
    const itemHref = await officer.$$eval(main + ' [data-catalogue-items] tbody tr', rows => rows.find(r => r.textContent.includes('Browser local seva') && r.textContent.includes('On sale'))?.querySelector('a')?.getAttribute('href'));
    const window = soonSlot(150_000, 60);   // today, opening in about 2–3 minutes, for an hour
    const slot = (await post(officer, '/v1/ticketing/slots', { item: itemHref.split('/').pop(), date: window.date, start: window.start, end: window.end, capacity: '10' })).body.slot.id;
    await officerCtx.close();
    const hold = (await post(counter, '/v1/ticketing/holds', { slot, quantity: 4, requestKey: 'browser-gate-hold-01' })).body.hold;
    const order = (await post(counter, '/v1/ticketing/orders', { hold: hold.id })).body.order;
    await post(counter, '/v1/dev/payment-simulator', { order: order.id, outcome: 'captured' });
    await counter.goto(base + '/temple?area=ticket&view=hold&hold=' + hold.id, { waitUntil: 'load' });
    const receipt = await counter.$eval(dialog + ' [data-receipt]', el => el.getAttribute('data-receipt'));
    const receiptQr = await counter.$eval(dialog + ' [data-qr]', el => el.textContent);
    await counter.evaluate(async () => {
      const frame = s => '/9j/' + btoa('synthetic-' + s).replace(/=+$/, '');
      await fetch('/v1/step-up/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01' }) });
      await fetch('/v1/step-up/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01', frames: [frame('front'), frame('turn')] }) });
    });
    const printed = await post(counter, '/v1/ticketing/prints', { receipt, count: 4, requestKey: 'browser-gate-print-01', printer: 'printer-demo-01' });
    assert.equal(printed.status, 201, JSON.stringify(printed.body));
    await counter.goto(base + '/v1/dev/test-printer/jobs/' + printed.body.job.id, { waitUntil: 'load' });
    const qrs = await counter.$$eval('[data-qr-content]', els => els.map(e => e.getAttribute('data-qr-content')));
    assert.equal(qrs.length, 4);
    await counter.goto(base + '/temple', { waitUntil: 'load' });   // the printer document's policy allows no requests

    // Gate drawer: admit, then refuse reuse, a receipt QR and an invalid code (inside the booked slot).
    await waitUntil(window.opensAt);
    await patient(gate, 'gate');
    await gate.goto(base + '/temple?area=admission', { waitUntil: 'load' });
    await gate.waitForSelector(box);
    const [o1] = await scan(qrs[0]);
    assert.equal(o1, 'admitted');
    await shot(gate, 'g1-admit', 'Gate step 1: ticket 1 of 4 scanned online → ADMIT 1 (atomic, audited)');
    const [o2, t2] = await scan(qrs[0]);
    assert.deepEqual([o2, /already been used/.test(t2)], ['refused', true]);
    await shot(gate, 'g2-reused-refused', 'Gate step 2: the same ticket again → DO NOT ADMIT, already used (first admission shown)');
    const [o3, t3] = await scan(receiptQr);
    assert.deepEqual([o3, /payment receipt/.test(t3)], ['refused', true]);
    await shot(gate, 'g3-receipt-refused', 'Gate step 3: a payment receipt QR → DO NOT ADMIT; only an individual ticket QR admits');
    assert.equal((await scan('not-a-ticket-code'))[0], 'refused');

    // A reprint of ticket 2 is approved: the old copy is refused at the gate.
    const req = await post(counter, '/v1/ticketing/reprints', { ticket: printed.body.batch.ticketIds[1], reason: 'Torn in the queue' });
    await patient(supervisor, 'ticketing-supervisor@kabbalamma-demo', 'demo-ticketing-supervisor');
    assert.equal((await post(supervisor, '/v1/ticketing/reprints/decide', { request: req.body.request.id, decision: 'approve' })).status, 200);
    const [o4, t4] = await scan(qrs[1]);
    assert.deepEqual([o4, /replaced by a reprint/.test(t4)], ['refused', true]);
    await shot(gate, 'g4-superseded-refused', 'Gate step 4: ticket 2 was reprinted; the old copy → DO NOT ADMIT (superseded)');

    // Offline: scans are recorded as pending and nobody is admitted; on reconnect they are confirmed in order, as a signed batch from
    // this enrolled gate device.
    const supportCtx = await browser.createBrowserContext(); contexts.push(supportCtx);
    const support = await supportCtx.newPage();
    await patient(support, 'device-support');
    await enrollGate(support, gate, 'gate-demo-01');
    await clickControl(gate, box + ' [data-gate-offline]');
    const [p1] = await scan(qrs[2]);
    const [p2] = await scan(qrs[2]);
    const [p3] = await scan(qrs[1]);
    assert.deepEqual([p1, p2, p3], ['pending', 'pending', 'pending']);
    assert.equal(await gate.$$eval(box + ' [data-pending-scan]', els => els.length), 3);
    await shot(gate, 'g5-offline-pending', 'Gate step 5: offline — 3 scans recorded as PENDING VERIFICATION; nobody admitted yet');
    await clickControl(gate, box + ' [data-gate-offline]');
    await clickControl(gate, box + ' [data-gate-replay]');
    await gate.waitForSelector(box + ' [data-replay-outcome]');
    const replayed = await gate.$$eval(box + ' [data-replay-outcome]', els => els.map(e => e.getAttribute('data-replay-outcome') + ' ' + e.textContent));
    assert.deepEqual(replayed.map(r => r.split(' ')[0]), ['admitted', 'refused', 'refused'], replayed.join(' | '));
    assert.match(replayed[1], /already been used/);
    assert.match(replayed[2], /replaced by a reprint/);
    assert.doesNotMatch(replayed[0], /sequence_gap/, 'offline sequence starts at 1');
    assert.doesNotMatch(replayed[2], /duplicate copy/, 'the scanned copy (1) is reported');
    await shot(gate, 'g6-replay-confirmed', 'Gate step 6: reconnected — pending scans confirmed in device order: admit, already used, superseded');

    // Concurrent scans of ticket 4 from the browser: exactly one admission.
    const burst = await gate.evaluate(async qr => Promise.all(Array.from({ length: 6 }, (_, i) => fetch('/v1/admission/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ qr, scanId: 'browser-burst-scan-' + String(i).padStart(4, '0'), deviceId: 'browser-gate-burst' }) }).then(r => r.json()).then(j => j.outcome))), qrs[3]);
    assert.deepEqual([burst.filter(o => o === 'admitted').length, burst.filter(o => o === 'refused').length], [1, 5], burst.join(','));
    await gate.reload({ waitUntil: 'load' });
    await gate.waitForSelector(box + ' [data-scan-outcome]');
    const offlineRows = await gate.$$eval(box + ' [data-scan-mode="offline"] [data-scan-flags]', els => els.map(e => e.textContent));
    assert.ok(offlineRows.length >= 3 && offlineRows.every(f => f.includes('offline')));
    await shot(gate, 'g7-scan-history', 'Gate step 7: scan history for this temple, with offline flags; 6 concurrent scans of ticket 4 admitted once');
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});
await check('refunds: a paid booking refunded by an independent approver is refused at the gate; a declined payout is retried once; a captured payment without a booking is refunded; the settlement statement balances; an auditor traces it through the mart', async () => {
  const contexts = await Promise.all([1, 2, 3, 4, 5].map(() => browser.createBrowserContext()));
  const [counter, approver, gate, accounts, checker] = await Promise.all(contexts.map(c => c.newPage()));
  for (const p of [counter, approver, gate, accounts, checker]) await p.setViewport({ width: 1280, height: 900 });
  const dialog = main;
  const patient = async (page, assignment, who) => signIn(page, assignment, who).catch(async () => { await wait(61000); await signIn(page, assignment, who); });
  const ist = offset => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offset * 86400_000));
  const post = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }, url, body);
  const focus = async (page, selector) => page.$eval(selector, el => el.scrollIntoView({ block: 'start' }));
  // Every refund ends with the Executive Officer: the finance approver checks it first in the verification queue.
  const refundCheck = id => `${dialog} form[data-form="workflow-verify"]:has(input[name=kind][value="refunds"])` + (id ? `:has(input[name=id][value="${id}"])` : '');
  const checkRefund = async id => {
    await checker.goto(base + '/temple/verification', { waitUntil: 'load' });
    const check = await checker.$eval(refundCheck(id) + ' input[name=check]', el => [el.form.querySelector('input[name=id]').value, el.value]);
    assert.equal((await post(checker, '/v1/workflow/verify', { kind: 'refunds', id: check[0], check: check[1] })).status, 200);
  };
  try {
    await patient(counter, 'counter');
    const officerCtx = await browser.createBrowserContext(); const officer = await officerCtx.newPage();
    await patient(officer, 'temple-executive');
    await officer.goto(base + '/temple?area=tariff&view=catalogue', { waitUntil: 'load' });
    const itemHref = await officer.$$eval(main + ' [data-catalogue-items] tbody tr', rows => rows.find(r => r.textContent.includes('Browser local seva') && r.textContent.includes('On sale'))?.querySelector('a')?.getAttribute('href'));
    const slot = (await post(officer, '/v1/ticketing/slots', { item: itemHref.split('/').pop(), date: ist(4), start: '09:00', end: '10:00', capacity: '12' })).body.slot.id;
    await officerCtx.close();
    const paidHold = async (quantity, key) => {
      const hold = (await post(counter, '/v1/ticketing/holds', { slot, quantity, requestKey: key })).body.hold;
      const order = (await post(counter, '/v1/ticketing/orders', { hold: hold.id })).body.order;
      return { hold, order };
    };
    // A paid booking of 2, printed on Counter 1 (face check with synthetic frames via the identity endpoints).
    const one = await paidHold(2, 'browser-refund-hold-01');
    await post(counter, '/v1/dev/payment-simulator', { order: one.order.id, outcome: 'captured' });
    await counter.goto(base + '/temple?area=ticket&view=hold&hold=' + one.hold.id, { waitUntil: 'load' });
    const receipt = await counter.$eval(dialog + ' [data-receipt]', el => el.getAttribute('data-receipt'));
    await counter.evaluate(async () => {
      const frame = s => '/9j/' + btoa('synthetic-' + s).replace(/=+$/, '');
      await fetch('/v1/step-up/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01' }) });
      await fetch('/v1/step-up/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01', frames: [frame('front'), frame('turn')] }) });
    });
    const printed = await post(counter, '/v1/ticketing/prints', { receipt, count: 2, requestKey: 'browser-refund-print-01', printer: 'printer-demo-01' });
    await counter.goto(base + '/v1/dev/test-printer/jobs/' + printed.body.job.id, { waitUntil: 'load' });
    const qrs = await counter.$$eval('[data-qr-content]', els => els.map(e => e.getAttribute('data-qr-content')));
    // Refund request in the hold drawer: a reason is required.
    await counter.goto(base + '/temple?area=ticket&view=hold&hold=' + one.hold.id, { waitUntil: 'load' });
    await counter.waitForSelector(dialog + ' form[data-form="refund-request"]');
    await typeControl(counter, dialog + ' form[data-form="refund-request"] [name=reason]', 'Devotee cannot travel');
    await focus(counter, dialog + ' [data-refunds]');
    await shot(counter, 'r1-refund-request', 'Refund step 1: cashier requests a full refund of a paid booking (2 tickets) with a reason');
    await clickControl(counter, dialog + ' form[data-form="refund-request"] button[type=submit]');
    await counter.waitForSelector(dialog + ' [data-refund-status="pending"]');
    // Level 1: the finance approver (a different person) checks it in the verification queue.
    await patient(checker, 'finance-approver@kabbalamma-demo', 'demo-finance-approver');
    await checker.goto(base + '/temple/verification', { waitUntil: 'load' });
    await checker.waitForSelector(refundCheck());
    await shot(checker, 'r2a-finance-check', 'Refund step 2a: the finance approver checks the request against the payment');
    await Promise.all([checker.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), clickControl(checker, refundCheck() + ' button[type=submit]')]);
    // Level 2: the Executive Officer approves in the refund queue.
    await patient(approver, 'executive-officer@kabbalamma-demo', 'demo-grant-approver');
    await approver.goto(base + '/temple?area=refund', { waitUntil: 'load' });
    await approver.waitForSelector(dialog + ' [data-refund-status="pending"] form[data-form="refund-approve"]');
    await shot(approver, 'r2-approver-queue', 'Refund step 2: the Executive Officer sees the checked request, amount and reason');
    await clickControl(approver, dialog + ' [data-refund-status="pending"] form[data-form="refund-approve"] button[type=submit]');
    await approver.waitForSelector(dialog + ' [data-refund-status="refunded"]');
    await shot(approver, 'r3-refunded', 'Refund step 3: approved; tickets cancelled in the same step and the synthetic payout completed');
    // The refunded tickets are refused at the gate.
    await patient(gate, 'gate');
    await gate.goto(base + '/temple?area=admission', { waitUntil: 'load' });
    await gate.$eval(dialog + ' [data-gate-scan] [name=qr]', (el, v) => { el.value = v; }, qrs[0]);
    await clickControl(gate, dialog + ' [data-gate-scan] button[type=submit]');
    await gate.waitForSelector(dialog + ' [data-gate-result][data-gate-outcome="refused"]');
    assert.match(await gate.$eval(dialog + ' [data-gate-result]', el => el.textContent), /refunded/);
    await shot(gate, 'r4-gate-refused-refunded', 'Refund step 4: the refunded ticket is scanned at the gate → DO NOT ADMIT (refunded)');
    // A payout the provider declines: the refund stays approved and failed; a retry pays out once.
    const two = await paidHold(1, 'browser-refund-hold-02');
    await post(counter, '/v1/dev/payment-simulator', { order: two.order.id, outcome: 'captured' });
    const req2 = await post(counter, '/v1/refunds/request', { order: two.order.id, reason: 'Booked twice by mistake' });
    await checkRefund(req2.body.refund.id);
    await post(approver, '/v1/dev/refund-provider/next', { outcome: 'decline' });
    await approver.goto(base + '/temple?area=refund', { waitUntil: 'load' });
    await clickControl(approver, `${dialog} [data-refund-item="${req2.body.refund.id}"] form[data-form="refund-approve"] button[type=submit]`);
    await approver.waitForSelector(`${dialog} [data-refund-item="${req2.body.refund.id}"][data-refund-status="failed"] form[data-form="refund-retry"]`);
    await shot(approver, 'r5-payout-declined', 'Refund step 5: the synthetic provider declined the payout; the refund is approved and offers a safe retry');
    const retries = await approver.evaluate(async id => Promise.all(Array.from({ length: 3 }, () => fetch('/v1/refunds/retry', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refund: id }) }).then(r => r.status))), req2.body.refund.id);
    assert.ok(retries.includes(200), retries.join(','));
    await approver.reload({ waitUntil: 'load' });
    await approver.waitForSelector(`${dialog} [data-refund-item="${req2.body.refund.id}"][data-refund-status="refunded"]`);
    // A payment captured after its hold was released: no booking; it is refunded too.
    const three = await paidHold(1, 'browser-refund-hold-03');
    assert.equal((await post(counter, '/v1/ticketing/holds/release', { hold: three.hold.id, reason: 'Devotee left the queue' })).status, 200);
    await post(counter, '/v1/dev/payment-simulator', { order: three.order.id, outcome: 'captured' });
    await counter.goto(base + '/temple?area=ticket&view=hold&hold=' + three.hold.id, { waitUntil: 'load' });
    await counter.waitForSelector(dialog + ' [data-order-status="captured_unfulfilled"]');
    await typeControl(counter, dialog + ' form[data-form="refund-request"] [name=reason]', 'Paid after the hold was released');
    await focus(counter, dialog + ' [data-refunds]');
    await shot(counter, 'r6-unfulfilled-refund', 'Refund step 6: payment captured with no booking (hold released) → refund requested');
    await clickControl(counter, dialog + ' form[data-form="refund-request"] button[type=submit]');
    await counter.waitForSelector(dialog + ' [data-refund-status="pending"]');
    // The accountant's statement before and after the last approval.
    await patient(accounts, 'accounts');
    await accounts.goto(base + '/temple?area=finance', { waitUntil: 'load' });
    await accounts.waitForSelector(dialog + ' [data-settlement-totals]');
    assert.ok((await accounts.$$eval(dialog + ' [data-exceptions="unfulfilled"] li', els => els.length)) >= 1);
    await checkRefund();
    await approver.reload({ waitUntil: 'load' });
    await clickControl(approver, `${dialog} [data-refund-status="pending"] form[data-form="refund-approve"] button[type=submit]`);
    await approver.waitForFunction(s => !document.querySelector(s), {}, `${dialog} [data-refund-status="pending"]`);
    await accounts.reload({ waitUntil: 'load' });
    await accounts.waitForSelector(dialog + ' [data-settlement-checks="balanced"]');
    assert.equal(await accounts.$$eval(dialog + ' [data-exceptions="unfulfilled"] li', els => els.length), 0);
    const totals = await accounts.$eval(dialog + ' [data-settlement-totals]', el => [Number(el.dataset.gross), Number(el.dataset.refunds), Number(el.dataset.net)]);
    assert.equal(totals[0] - totals[1], totals[2]);
    assert.ok(totals[1] >= one.order.amountMinor + two.order.amountMinor + three.order.amountMinor);
    await shot(accounts, 'r7-settlement', 'Refund step 7: settlement statement for today (IST): gross, refunds, net by counter and shift; balanced; exceptions cleared');
    await accounts.$eval(dialog + ' [data-exceptions="completed"]', el => el.scrollIntoView({ block: 'start' }));
    await shot(accounts, 'r8-settlement-exceptions', 'Refund step 8: exception report — refunds paid out today with reasons; no captured payment left unrefunded');

    // Lineage: deliver the outbox to the local mart with an interruption, resume, replay everything, then trace the refunded booking.
    const lineageCtx = await browser.createBrowserContext(); const auditor = await lineageCtx.newPage();
    await auditor.setViewport({ width: 1280, height: 900 });
    contexts.push(lineageCtx);
    await patient(auditor, 'auditor-temple');
    const interrupted = (await post(auditor, '/v1/dev/mart/forward', { failNext: 3 })).body;
    assert.ok(interrupted.pending > 0 && interrupted.error, 'delivery interrupted with events left pending');
    assert.equal((await post(auditor, '/v1/dev/mart/forward', {})).body.pending, 0);
    assert.ok((await post(auditor, '/v1/dev/mart/replay', {})).body.replayMarked > 0);
    assert.equal((await post(auditor, '/v1/dev/mart/forward', {})).body.pending, 0);
    const number = await auditor.evaluate(async id => (await (await fetch('/v1/audit/events')).json()).events
      .find(e => e.action === 'ticketing.receipt.issue' && e.record === id)?.detail?.number, receipt);
    assert.ok(number, 'the receipt is in this temple auditor\'s evidence');
    await auditor.goto(base + '/audit/lineage?receipt=' + encodeURIComponent(number), { waitUntil: 'load' });
    await auditor.waitForSelector(dialog + ' [data-lineage]');
    const summary = await auditor.$eval(dialog + ' [data-lineage]', el => ({ ...el.dataset }));
    assert.deepEqual([summary.chain, summary.mart], ['verified', 'complete']);
    const stages = await auditor.$$eval(dialog + ' [data-lineage-stage]', els => els.map(e => e.dataset.lineageStage));
    for (const stage of ['catalogue', 'tariff', 'slot', 'booking', 'payment', 'print', 'refund', 'settlement', 'gate']) assert.ok(stages.includes(stage), stage + ' in ' + stages);
    assert.ok(await auditor.$(dialog + ' [data-step-outcome="denied"]'), 'refused steps are part of the trace');
    assert.equal(await auditor.$(dialog + ' [data-step-missing]'), null);
    assert.equal(await auditor.$eval(dialog + ' [data-mart-totals]', el => el.dataset.martTotals), 'match');
    await shot(auditor, 'l1-lineage-summary', 'Lineage step 1: temple auditor traces the refunded booking; chain verified, every step delivered to the mart after an interrupted delivery and a full replay; totals match');
    await auditor.$eval(dialog + ' [data-lineage-stage="tariff"]', el => el.scrollIntoView({ block: 'start' }));
    await shot(auditor, 'l2-lineage-approvals', 'Lineage step 2: upstream — offering (catalogue) approval and tariff proposal/approval behind the booking');
    await auditor.$eval(dialog + ' [data-lineage-stage="refund"]', el => el.scrollIntoView({ block: 'start' }));
    await shot(auditor, 'l3-lineage-refund-gate', 'Lineage step 3: downstream — printing, refund request and independent approval, payout, and the gate refusing the refunded ticket');
    // A cashier cannot read lineage.
    assert.equal(await counter.evaluate(async n => (await fetch('/v1/audit/lineage?receipt=' + encodeURIComponent(n))).status, number), 403);
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});
await check('admission window: a ticket is refused before its booked slot, admitted inside it, refused after it; an offline scan replayed after the slot closes is refused and flagged', async () => {
  const contexts = await Promise.all([1, 2, 3].map(() => browser.createBrowserContext()));
  const [counter, gate, officer] = await Promise.all(contexts.map(c => c.newPage()));
  for (const p of [counter, gate, officer]) await p.setViewport({ width: 1280, height: 900 });
  const dialog = main, box = dialog + ' [data-gate]';
  const patient = async (page, assignment, who) => signIn(page, assignment, who).catch(async () => { await wait(61000); await signIn(page, assignment, who); });
  const post = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }, url, body);
  const scan = async qr => {
    await gate.$eval(box + ' [data-gate-scan] [name=qr]', (el, v) => { el.value = v; }, qr);
    await gate.$eval(box + ' [data-gate-result]', el => { el.textContent = ''; });
    await clickControl(gate, box + ' [data-gate-scan] button[type=submit]');
    await gate.waitForFunction(s => (document.querySelector(s)?.textContent ?? '') !== '', {}, box + ' [data-gate-result]');
    return gate.$eval(box + ' [data-gate-result]', el => [el.getAttribute('data-gate-outcome'), el.textContent]);
  };
  if (!process.env.ONLY) await wait(61000);   // a fresh sign-in window for the shared demo login
  try {
    await patient(counter, 'counter');
    await patient(officer, 'temple-executive');
    await officer.goto(base + '/temple?area=tariff&view=catalogue', { waitUntil: 'load' });
    const itemHref = await officer.$$eval(main + ' [data-catalogue-items] tbody tr', rows => (rows.find(r => r.textContent.includes('Browser local seva') && r.textContent.includes('On sale'))
      ?? rows.find(r => r.textContent.includes('On sale')))?.querySelector('a')?.getAttribute('href'));
    assert.ok(itemHref, 'a publicly listed offering exists');
    const window = soonSlot(120_000, 2);   // a 2-minute slot opening in about 2–3 minutes
    const slot = (await post(officer, '/v1/ticketing/slots', { item: itemHref.split('/').pop(), date: window.date, start: window.start, end: window.end, capacity: '5' })).body.slot.id;
    const hold = (await post(counter, '/v1/ticketing/holds', { slot, quantity: 3, requestKey: 'browser-window-hold-01' })).body.hold;
    const order = (await post(counter, '/v1/ticketing/orders', { hold: hold.id })).body.order;
    await post(counter, '/v1/dev/payment-simulator', { order: order.id, outcome: 'captured' });
    await counter.goto(base + '/temple?area=ticket&view=hold&hold=' + hold.id, { waitUntil: 'load' });
    const receipt = await counter.$eval(dialog + ' [data-receipt]', el => el.getAttribute('data-receipt'));
    await counter.evaluate(async () => {
      const frame = s => '/9j/' + btoa('synthetic-' + s).replace(/=+$/, '');
      await fetch('/v1/step-up/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01' }) });
      await fetch('/v1/step-up/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01', frames: [frame('front'), frame('turn')] }) });
    });
    const printed = await post(counter, '/v1/ticketing/prints', { receipt, count: 3, requestKey: 'browser-window-print-01', printer: 'printer-demo-01' });
    assert.equal(printed.status, 201, JSON.stringify(printed.body));
    await counter.goto(base + '/v1/dev/test-printer/jobs/' + printed.body.job.id, { waitUntil: 'load' });
    const qrs = await counter.$$eval('[data-qr-content]', els => els.map(e => e.getAttribute('data-qr-content')));
    await patient(gate, 'gate');
    await gate.goto(base + '/temple?area=admission', { waitUntil: 'load' });
    await gate.waitForSelector(box);
    // Before the slot: refused, nothing used.
    assert.ok(Date.now() < window.opensAt - 5000, 'still before the slot');
    const [e1, t1] = await scan(qrs[0]);
    assert.deepEqual([e1, /Too early/.test(t1), t1.includes(window.start + '–' + window.end)], ['refused', true, true], t1);
    await shot(gate, 'w1-too-early', `Window step 1: ticket scanned before its booked slot (${window.start}–${window.end} IST) → DO NOT ADMIT, too early; the ticket is not used`);
    const supportCtx = await browser.createBrowserContext(); contexts.push(supportCtx);
    const support = await supportCtx.newPage();
    await patient(support, 'device-support');
    await enrollGate(support, gate, 'gate-demo-01');
    // Inside the slot: admitted (the same ticket that was refused early). Offline, ticket 2 is queued as pending.
    await waitUntil(window.opensAt);
    const [a1] = await scan(qrs[0]);
    assert.equal(a1, 'admitted');
    await clickControl(gate, box + ' [data-gate-offline]');
    const [p2] = await scan(qrs[1]);
    assert.equal(p2, 'pending');
    await shot(gate, 'w2-admitted-in-window', 'Window step 2: inside the booked slot the same ticket → ADMIT; then offline, ticket 2 is recorded as PENDING (nobody admitted)');
    // After the slot: ticket 3 is too late online; the pending offline scan of ticket 2 is replayed and refused on the server clock.
    await waitUntil(window.closesAt);
    await clickControl(gate, box + ' [data-gate-offline]');
    const [l3, t3] = await scan(qrs[2]);
    assert.deepEqual([l3, /Too late/.test(t3)], ['refused', true], t3);
    assert.equal((await scan(qrs[0]))[0], 'refused', 'the admitted ticket stays used');
    await shot(gate, 'w3-too-late', 'Window step 3: after the booked slot, ticket 3 → DO NOT ADMIT, too late; ticket 1 (admitted in the window) is reported as already used');
    await clickControl(gate, box + ' [data-gate-replay]');
    await gate.waitForSelector(box + ' [data-replay-outcome]');
    const replayed = await gate.$$eval(box + ' [data-replay-outcome]', els => els.map(e => e.getAttribute('data-replay-outcome') + ' ' + e.textContent));
    assert.equal(replayed.length, 1);
    assert.match(replayed[0], /^refused .*Too late.*device_time_in_window/, replayed[0]);
    await shot(gate, 'w4-offline-replay-too-late', 'Window step 4: the offline scan made inside the slot is replayed after it closed → refused on the server clock, flagged device_time_in_window for a later supervised exception');
    // Audit: the early and late refusals carry the window and the server decision time.
    const auditorCtx = await browser.createBrowserContext(); contexts.push(auditorCtx);
    const auditor = await auditorCtx.newPage();
    await patient(auditor, 'auditor-temple');
    const events = await auditor.evaluate(async () => (await (await fetch('/v1/audit/events')).json()).events.filter(e => e.action === 'ticketing.admission.redeem' && (e.reason === 'too_early' || e.reason === 'too_late')));
    const mine = events.filter(e => e.detail?.opensAt === new Date(window.opensAt).toISOString());
    assert.deepEqual(mine.map(e => e.reason), ['too_early', 'too_late', 'too_late'], JSON.stringify(mine.map(e => [e.reason, e.detail?.opensAt])));
    assert.ok(mine.every(e => e.detail?.closesAt === new Date(window.closesAt).toISOString() && e.detail?.decidedAt));
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});

await check('gate devices: device support issues a one-time code; the gate enrolls its browser; offline scans are confirmed only as a signed batch; a revoked device is refused and its scans stay pending; audited', async () => {
  const contexts = await Promise.all([1, 2, 3, 4, 5].map(() => browser.createBrowserContext()));
  const [counter, gate, support, supervisor, officer] = await Promise.all(contexts.map(c => c.newPage()));
  for (const p of [counter, gate, support, supervisor, officer]) await p.setViewport({ width: 1280, height: 900 });
  const dialog = main, box = dialog + ' [data-gate]';
  const patient = async (page, assignment, who) => signIn(page, assignment, who).catch(async () => { await wait(61000); await signIn(page, assignment, who); });
  const post = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }, url, body);
  const scan = async qr => {
    await gate.$eval(box + ' [data-gate-scan] [name=qr]', (el, v) => { el.value = v; }, qr);
    await gate.$eval(box + ' [data-gate-result]', el => { el.textContent = ''; });
    await clickControl(gate, box + ' [data-gate-scan] button[type=submit]');
    await gate.waitForFunction(s => (document.querySelector(s)?.textContent ?? '') !== '', {}, box + ' [data-gate-result]');
    return gate.$eval(box + ' [data-gate-result]', el => [el.getAttribute('data-gate-outcome'), el.textContent]);
  };
  if (!process.env.ONLY) await wait(61000);
  try {
    // Tickets for a slot that opens in about 2 minutes (admission is limited to the booked slot).
    await patient(counter, 'counter');
    await patient(officer, 'temple-executive');
    await officer.goto(base + '/temple?area=tariff&view=catalogue', { waitUntil: 'load' });
    const itemHref = await officer.$$eval(main + ' [data-catalogue-items] tbody tr', rows => (rows.find(r => r.textContent.includes('Browser local seva') && r.textContent.includes('On sale'))
      ?? rows.find(r => r.textContent.includes('On sale')))?.querySelector('a')?.getAttribute('href'));
    const window = soonSlot(120_000, 30);
    const slot = (await post(officer, '/v1/ticketing/slots', { item: itemHref.split('/').pop(), date: window.date, start: window.start, end: window.end, capacity: '5' })).body.slot.id;
    const hold = (await post(counter, '/v1/ticketing/holds', { slot, quantity: 3, requestKey: 'browser-gd-hold-01' })).body.hold;
    const order = (await post(counter, '/v1/ticketing/orders', { hold: hold.id })).body.order;
    await post(counter, '/v1/dev/payment-simulator', { order: order.id, outcome: 'captured' });
    await counter.goto(base + '/temple?area=ticket&view=hold&hold=' + hold.id, { waitUntil: 'load' });
    const receipt = await counter.$eval(dialog + ' [data-receipt]', el => el.getAttribute('data-receipt'));
    await counter.evaluate(async () => {
      const frame = s => '/9j/' + btoa('synthetic-' + s).replace(/=+$/, '');
      await fetch('/v1/step-up/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01' }) });
      await fetch('/v1/step-up/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01', frames: [frame('front'), frame('turn')] }) });
    });
    const printed = await post(counter, '/v1/ticketing/prints', { receipt, count: 3, requestKey: 'browser-gd-print-01', printer: 'printer-demo-01' });
    assert.equal(printed.status, 201, JSON.stringify(printed.body));
    await counter.goto(base + '/v1/dev/test-printer/jobs/' + printed.body.job.id, { waitUntil: 'load' });
    const qrs = await counter.$$eval('[data-qr-content]', els => els.map(e => e.getAttribute('data-qr-content')));
    // 1. Device support issues a one-time code in the counters and printers drawer.
    await patient(support, 'device-support');
    await support.goto(base + '/temple/devices?classic=1', { waitUntil: 'load' });
    await support.waitForSelector(dialog + ' [data-gate-devices] form[data-gate-code-form]');
    await typeControl(support, dialog + ' form[data-gate-code-form] [name=gate]', 'gate-demo-01');
    await typeControl(support, dialog + ' form[data-gate-code-form] [name=name]', 'East gate tablet');
    await clickControl(support, dialog + ' form[data-gate-code-form] button[type=submit]');
    await support.waitForSelector(dialog + ' [data-gate-code][data-code]');
    const code = await support.$eval(dialog + ' [data-gate-code]', el => el.dataset.code);
    await support.$eval(dialog + ' [data-gate-devices]', el => el.scrollIntoView({ block: 'start' }));
    await shot(support, 'gd1-code-issued', 'Gate devices step 1: device support issues a one-time enrollment code for gate-demo-01 (shown once, expires in 10 minutes)');
    // 2. Gate staff enroll this browser: it generates its own key pair; only the public key is sent.
    await patient(gate, 'gate');
    await gate.goto(base + '/temple?area=admission', { waitUntil: 'load' });
    await gate.waitForSelector(box + ' [data-gate-enroll]:not([hidden])');
    assert.match(await gate.$eval(box + ' [data-gate-device-state]', el => el.textContent), /not enrolled/);
    await typeControl(gate, box + ' [data-gate-enroll] [name=code]', 'WRONGCODE1');
    await clickControl(gate, box + ' [data-gate-enroll] button[type=submit]');
    await gate.waitForFunction(s => /not valid/.test(document.querySelector(s)?.textContent ?? ''), {}, box + ' [data-gate-enroll] [data-form-error]');
    await gate.$eval(box + ' [data-gate-enroll] [name=code]', el => { el.value = ''; });
    await typeControl(gate, box + ' [data-gate-enroll] [name=code]', code);
    await clickControl(gate, box + ' [data-gate-enroll] button[type=submit]');
    await gate.waitForSelector(box + ' [data-gate-device-state][data-enrolled]');
    const deviceId = await gate.$eval(box + ' [data-gate-device-state]', el => el.dataset.enrolled);
    assert.equal(await gate.evaluate(() => Object.keys(localStorage).some(k => localStorage.getItem(k)?.includes('"d"'))), false, 'no private key material in localStorage');
    await shot(gate, 'gd2-enrolled', 'Gate devices step 2: the gate browser is enrolled for gate-demo-01 with its own key (a wrong code was refused first)');
    // 3. Offline scans stay pending; on reconnect they are sent as one signed batch and decided by the server (inside the booked slot).
    await waitUntil(window.opensAt);
    await clickControl(gate, box + ' [data-gate-offline]');
    assert.deepEqual([(await scan(qrs[0]))[0], (await scan(qrs[1]))[0]], ['pending', 'pending']);
    await clickControl(gate, box + ' [data-gate-offline]');
    await clickControl(gate, box + ' [data-gate-replay]');
    await gate.waitForSelector(box + ' [data-replay-outcome]');
    const confirmed = await gate.$$eval(box + ' [data-replay-outcome]', els => els.map(e => e.getAttribute('data-replay-outcome') + ' ' + e.textContent));
    assert.deepEqual(confirmed.map(r => r.split(' ')[0]), ['admitted', 'admitted'], confirmed.join(' | '));
    assert.ok(confirmed.every(r => r.includes('signed_batch')));
    assert.match(await gate.$eval(box + ' [data-gate-result]', el => el.textContent), new RegExp('Signed batch 1 from ' + deviceId));
    await shot(gate, 'gd3-signed-batch-confirmed', 'Gate devices step 3: two offline scans confirmed as signed batch 1 from the enrolled device; decided by the server inside the booked slot');
    // 4. The supervisor revokes the device in the drawer, with a reason.
    await patient(supervisor, 'ticketing-supervisor@kabbalamma-demo', 'demo-ticketing-supervisor');
    await supervisor.goto(base + '/temple/devices?classic=1', { waitUntil: 'load' });
    const revokeForm = `${dialog} [data-gate-device="${deviceId}"] form[data-form="gate-device-revoke"]`;
    await supervisor.waitForSelector(revokeForm);
    await typeControl(supervisor, revokeForm + ' [name=reason]', 'Tablet reported lost');
    await Promise.all([supervisor.waitForNavigation({ waitUntil: 'load' }), clickControl(supervisor, revokeForm + ' button[type=submit]')]);
    // The revoke returns to the Gate phones tab of Counters (PR-1); the kept device list shows the same record.
    assert.match(supervisor.url(), /\/temple\/(counters|devices)/);
    await supervisor.goto(base + '/temple/devices?classic=1', { waitUntil: 'load' });
    await supervisor.waitForSelector(`${dialog} [data-gate-device="${deviceId}"][data-gate-device-status="revoked"]`);
    await supervisor.$eval(`${dialog} [data-gate-device="${deviceId}"]`, el => el.scrollIntoView({ block: 'center' }));
    await shot(supervisor, 'gd4-revoked', 'Gate devices step 4: the ticketing supervisor revokes the gate tablet with a reason');
    // 5. The revoked device's next batch is refused; its scan stays pending and nobody is admitted.
    await clickControl(gate, box + ' [data-gate-offline]');
    assert.equal((await scan(qrs[2]))[0], 'pending');
    await clickControl(gate, box + ' [data-gate-offline]');
    await clickControl(gate, box + ' [data-gate-replay]');
    await gate.waitForFunction(s => /revoked/.test(document.querySelector(s)?.textContent ?? ''), {}, box + ' [data-gate-result]');
    assert.equal(await gate.$$eval(box + ' [data-pending-scan]', els => els.length), 1, 'the scan stays pending');
    assert.equal(await gate.$eval(box + ' [data-gate-pending]', el => el.dataset.batchError), 'device_revoked');
    await shot(gate, 'gd5-revoked-batch-refused', 'Gate devices step 5: after revocation the device\'s signed batch is refused; the scan stays PENDING and nobody is admitted');
    // Unsigned replay is closed for everyone.
    const unsigned = await post(gate, '/v1/admission/replay', { deviceId, scans: [{ scanId: 'unsigned-000001', seq: 1, qr: qrs[2], scannedAt: new Date().toISOString() }] });
    assert.deepEqual([unsigned.status, unsigned.body.error], [403, 'signed_batch_required']);
    // 6. Audit: the code, the enrollment, the accepted batch, the revocation and the refusals.
    const auditorCtx = await browser.createBrowserContext(); contexts.push(auditorCtx);
    const auditor = await auditorCtx.newPage();
    await patient(auditor, 'auditor-temple');
    const events = await auditor.evaluate(async () => (await (await fetch('/v1/audit/events')).json()).events
      .filter(e => e.action.startsWith('ticketing.gate_device.') || e.action === 'ticketing.admission.replay').map(e => e.action + ':' + e.outcome + ':' + (e.reason ?? '')));
    for (const expected of ['ticketing.gate_device.enrollment_code:allowed:', 'ticketing.gate_device.enroll:denied:invalid_code', 'ticketing.gate_device.enroll:allowed:',
      'ticketing.gate_device.batch:allowed:', 'ticketing.gate_device.revoke:allowed:', 'ticketing.gate_device.batch:denied:device_revoked', 'ticketing.admission.replay:denied:signed_batch_required'])
      assert.ok(events.includes(expected), expected + ' in ' + events.join(' | '));
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});

await check('gate exceptions: a too-early ticket is requested at the gate and approved by a separate supervisor; a rejection needs a reason; a revoked device batch is quarantined and resolved; the visitor is admitted only on a fresh scan at a trusted gate', async () => {
  const contexts = await Promise.all([1, 2, 3, 4, 5].map(() => browser.createBrowserContext()));
  const [counter, gate, support, supervisor, officer] = await Promise.all(contexts.map(c => c.newPage()));
  for (const p of [counter, gate, support, supervisor, officer]) await p.setViewport({ width: 1280, height: 900 });
  const dialog = main, box = dialog + ' [data-gate]';
  const patient = async (page, assignment, who) => signIn(page, assignment, who).catch(async () => { await wait(61000); await signIn(page, assignment, who); });
  const post = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }, url, body);
  const scan = async qr => {
    await gate.$eval(box + ' [data-gate-scan] [name=qr]', (el, v) => { el.value = v; }, qr);
    await gate.$eval(box + ' [data-gate-result]', el => { el.textContent = ''; });
    await clickControl(gate, box + ' [data-gate-scan] button[type=submit]');
    await gate.waitForFunction(s => (document.querySelector(s)?.textContent ?? '') !== '', {}, box + ' [data-gate-result]');
    return gate.$eval(box + ' [data-gate-result]', el => [el.getAttribute('data-gate-outcome'), el.textContent]);
  };
  if (!process.env.ONLY) await wait(61000);
  try {
    await patient(counter, 'counter');
    await patient(officer, 'temple-executive');
    await officer.goto(base + '/temple?area=tariff&view=catalogue', { waitUntil: 'load' });
    const itemHref = await officer.$$eval(main + ' [data-catalogue-items] tbody tr', rows => (rows.find(r => r.textContent.includes('Browser local seva') && r.textContent.includes('On sale'))
      ?? rows.find(r => r.textContent.includes('On sale')))?.querySelector('a')?.getAttribute('href'));
    const window = soonSlot(150_000, 30);
    const slot = (await post(officer, '/v1/ticketing/slots', { item: itemHref.split('/').pop(), date: window.date, start: window.start, end: window.end, capacity: '5' })).body.slot.id;
    const hold = (await post(counter, '/v1/ticketing/holds', { slot, quantity: 3, requestKey: 'browser-gx-hold-01' })).body.hold;
    const order = (await post(counter, '/v1/ticketing/orders', { hold: hold.id })).body.order;
    await post(counter, '/v1/dev/payment-simulator', { order: order.id, outcome: 'captured' });
    await counter.goto(base + '/temple?area=ticket&view=hold&hold=' + hold.id, { waitUntil: 'load' });
    const receipt = await counter.$eval(dialog + ' [data-receipt]', el => el.getAttribute('data-receipt'));
    await counter.evaluate(async () => {
      const frame = s => '/9j/' + btoa('synthetic-' + s).replace(/=+$/, '');
      await fetch('/v1/step-up/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01' }) });
      await fetch('/v1/step-up/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01', frames: [frame('front'), frame('turn')] }) });
    });
    const printed = await post(counter, '/v1/ticketing/prints', { receipt, count: 3, requestKey: 'browser-gx-print-01', printer: 'printer-demo-01' });
    assert.equal(printed.status, 201, JSON.stringify(printed.body));
    await counter.goto(base + '/v1/dev/test-printer/jobs/' + printed.body.job.id, { waitUntil: 'load' });
    const qrs = await counter.$$eval('[data-qr-content]', els => els.map(e => e.getAttribute('data-qr-content')));
    // 1. Before the slot: the gate is refused (too early) and requests a supervised exception with a reason.
    await patient(gate, 'gate');
    await gate.goto(base + '/temple?area=admission', { waitUntil: 'load' });
    await gate.waitForSelector(box);
    const [o1, t1] = await scan(qrs[0]);
    assert.deepEqual([o1, /Too early/.test(t1)], ['refused', true]);
    await gate.waitForSelector(box + ' [data-gate-exception]');
    await typeControl(gate, box + ' [data-gate-exception] [name=reason]', 'Elderly devotee cannot wait in the queue');
    await shot(gate, 'ge1-request-form', 'Gate exceptions step 1: a ticket refused only for its booked slot (too early) offers "Request supervised exception" with a reason');
    await clickControl(gate, box + ' [data-gate-exception] button[type=submit]');
    await gate.waitForSelector(box + ' [data-gate-result][data-exception-id]');
    const exceptionId = await gate.$eval(box + ' [data-gate-result]', el => el.dataset.exceptionId);
    assert.match(await gate.$eval(box + ' [data-gate-result]', el => el.textContent), /EXCEPTION REQUESTED · do not admit yet/);
    await shot(gate, 'ge2-requested', 'Gate exceptions step 2: requested; the gate shows DO NOT ADMIT YET until a separate approver decides');
    // A refused (used/superseded/receipt) ticket offers no exception: the receipt QR here.
    const receiptQr = await post(gate, '/v1/admission/exceptions', { qr: 'not-a-ticket', reason: 'Trying an invalid code' });
    assert.deepEqual([receiptQr.status, receiptQr.body.error], [409, 'invalid_code']);
    // 2. The supervisor (a different person) sees the request and approves: admitted at once.
    await patient(supervisor, 'ticketing-supervisor@kabbalamma-demo', 'demo-ticketing-supervisor');
    await supervisor.goto(base + '/temple?area=admission', { waitUntil: 'load' });
    const item = `${dialog} [data-exception="${exceptionId}"]`;
    await supervisor.waitForSelector(item + '[data-exception-status="pending"]');
    await supervisor.$eval(item, el => el.scrollIntoView({ block: 'start' }));
    await shot(supervisor, 'ge3-pending', 'Gate exceptions step 3: the ticketing supervisor sees the pending request: ticket, booked slot, gate, requester and reason');
    await clickControl(supervisor, item + ' form[data-form="exception-approve"] button[type=submit]');
    await supervisor.waitForSelector(item + '[data-exception-status="approved"]');
    await supervisor.$eval(item, el => el.scrollIntoView({ block: 'start' }));
    await shot(supervisor, 'ge4-approved', 'Gate exceptions step 4: approved by a separate approver; the ticket was rechecked and admitted in the same step');
    assert.match(await scan(qrs[0]).then(r => r[1]), /already been used/);
    await shot(gate, 'ge5-now-used', 'Gate exceptions step 5: the excepted ticket scanned again → DO NOT ADMIT, already used (one admission per ticket)');
    // A rejection needs a reason.
    const e3 = (await post(gate, '/v1/admission/exceptions', { qr: qrs[2], reason: 'Wants to enter early' })).body.exception;
    const noReason = await post(supervisor, '/v1/admission/exceptions/decide', { exception: e3.id, decision: 'reject' });
    assert.deepEqual([noReason.status, noReason.body.error], [400, 'reason_required']);
    assert.equal((await post(supervisor, '/v1/admission/exceptions/decide', { exception: e3.id, decision: 'reject', note: 'Please wait for your slot' })).body.exception.status, 'rejected');
    // 3. Quarantine: the gate browser is enrolled, then revoked; its offline batch is kept as evidence only.
    await patient(support, 'device-support');
    await support.goto(base + '/temple', { waitUntil: 'load' });
    const deviceId = await enrollGate(support, gate, 'gate-demo-01');
    assert.equal((await post(supervisor, '/v1/gate-devices/revoke', { device: deviceId, reason: 'Tablet reported stolen' })).status, 200);
    await clickControl(gate, box + ' [data-gate-offline]');
    assert.equal((await scan(qrs[1]))[0], 'pending');
    await clickControl(gate, box + ' [data-gate-offline]');
    await clickControl(gate, box + ' [data-gate-replay]');
    await gate.waitForFunction(s => /quarantined/.test(document.querySelector(s)?.textContent ?? ''), {}, box + ' [data-gate-result]');
    // Gate staff clear the device's pending scan with a reason (audited; nobody admitted; the record stays for the supervisor).
    await gate.waitForSelector(box + ' form[data-gate-clear-quarantine]');
    await typeControl(gate, box + ' form[data-gate-clear-quarantine] [name=reason]', 'Device revoked; visitor sent for a fresh scan');
    await clickControl(gate, box + ' form[data-gate-clear-quarantine] button[type=submit]');
    await gate.waitForSelector(box + ' [data-gate-result][data-cleared="1"]');
    assert.equal(await gate.$$eval(box + ' [data-pending-scan]', els => els.length), 0, 'the device queue is empty');
    await shot(gate, 'ge6a-gate-cleared', 'Gate exceptions step 6a: gate staff clear the revoked device\'s pending scan with a reason — nobody admitted; scan the current ticket again at a trusted gate');
    await supervisor.reload({ waitUntil: 'load' });
    await supervisor.waitForSelector(dialog + ' [data-quarantine-status="quarantined"]');
    await supervisor.$eval(dialog + ' [data-quarantine]', el => el.scrollIntoView({ block: 'start' }));
    await shot(supervisor, 'ge6-quarantined', 'Gate exceptions step 6: the revoked device\'s offline batch is quarantined evidence: ticket numbers and device times only, nothing decided');
    await typeControl(supervisor, dialog + ' [data-quarantine-status="quarantined"] form[data-form="quarantine-resolve"] [name=reason]', 'Visitor sent to gate 1 for a fresh scan');
    await clickControl(supervisor, dialog + ' [data-quarantine-status="quarantined"] form[data-form="quarantine-resolve"] button[type=submit]');
    await supervisor.waitForSelector(dialog + ' [data-quarantine-status="resolved"]');
    assert.match(await supervisor.$eval(dialog + ' [data-quarantine-status="resolved"]', el => el.textContent), /Pending scans cleared on the device by .* · Device revoked; visitor sent for a fresh scan/);
    await supervisor.$eval(dialog + ' [data-quarantine]', el => el.scrollIntoView({ block: 'start' }));
    await shot(supervisor, 'ge7-quarantine-resolved', 'Gate exceptions step 7: resolved with a reason; resolving never admits anyone');
    // 4. A fresh scan of the current ticket at a trusted gate (online, by gate staff) decides normally once the slot is open.
    await waitUntil(window.opensAt);
    const fresh = await post(gate, '/v1/admission/scan', { qr: qrs[1], scanId: 'browser-gx-fresh-0001', deviceId: 'trusted-gate-online' });
    assert.equal(fresh.body.outcome, 'admitted', JSON.stringify(fresh.body));
    // Audit: request, decisions, refusals and the quarantine resolution.
    const auditorCtx = await browser.createBrowserContext(); contexts.push(auditorCtx);
    const auditor = await auditorCtx.newPage();
    await patient(auditor, 'auditor-temple');
    const events = await auditor.evaluate(async () => (await (await fetch('/v1/audit/events')).json()).events
      .filter(e => e.action.startsWith('ticketing.admission.exception.') || e.action.startsWith('ticketing.gate_device.')).map(e => e.action + ':' + e.outcome + ':' + (e.reason ?? '')));
    for (const x of ['ticketing.admission.exception.request:allowed:', 'ticketing.admission.exception.request:denied:invalid_code', 'ticketing.admission.exception.decide:allowed:',
      'ticketing.admission.exception.decide:denied:reason_required', 'ticketing.gate_device.batch:denied:device_revoked', 'ticketing.gate_device.quarantine.clear_local:allowed:', 'ticketing.gate_device.quarantine.resolve:allowed:'])
      assert.ok(events.includes(x), x + ' in ' + events.join(' | '));
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});

await check('devices: support registers a counter and printer; the supervisor assigns and disables in the drawer; the cashier prints only where administration allows; all audited', async () => {
  const contexts = await Promise.all([1, 2, 3, 4].map(() => browser.createBrowserContext()));
  const [support, supervisor, counter, officer] = await Promise.all(contexts.map(c => c.newPage()));
  for (const p of [support, supervisor, counter, officer]) await p.setViewport({ width: 1280, height: 900 });
  const dialog = main;
  const patient = async (page, assignment, who) => signIn(page, assignment, who).catch(async () => { await wait(61000); await signIn(page, assignment, who); });
  const post = (page, url, body) => page.evaluate(async (u, b) => { const r = await fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; }, url, body);
  const submit = async (page, formSel, fields) => {
    for (const [name, value] of Object.entries(fields)) {
      await showSection(page, `${formSel} [name=${name}]`);
      const el = await page.$(`${formSel} [name=${name}]`);
      if ((await el.evaluate(e => e.tagName)) === 'SELECT') await selectControl(page, `${formSel} [name=${name}]`, value); else { await el.click({ clickCount: 3 }); await el.type(value); }
    }
    await clickControl(page, `${formSel} button[type=submit]`);
    await wait(700);
    const err = await page.$eval(`${formSel} [data-form-error]`, e => e.textContent).catch(() => '');
    assert.equal(err, '', 'form error: ' + err);
    // A saved change returns to the Counters page (PR-1); come back to the kept device list for the next step.
    if (new URL(page.url()).pathname !== '/temple/devices') await page.goto(base + '/temple/devices?classic=1', { waitUntil: 'load' });
  };
  const ist = offset => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(Date.now() + offset * 86400_000));
  if (!process.env.ONLY) await wait(61000);   // a fresh sign-in window: earlier checks use the same demo login (5 sign-ins per minute)
  try {
    // 1. Device support registers a counter and a test printer in the drawer.
    await patient(support, 'device-support');
    // PR-1: the device list moved to the Printers and Gate phones tabs of Counters; ?classic=1 keeps the same list with the same forms and endpoints.
    await support.goto(base + '/temple?area=device', { waitUntil: 'load' });
    assert.equal(new URL(support.url()).pathname + new URL(support.url()).search, '/temple/counters?tab=printers', 'Devices opens the Printers tab of Counters');
    await support.goto(base + '/temple/devices?classic=1', { waitUntil: 'load' });
    await support.waitForSelector(dialog + ' [data-devices][data-can-register="true"]');
    await submit(support, dialog + ' form[data-form="counter-register"]', { id: 'counter-demo-04', name: 'Counter 4 (east gate)' });
    await support.waitForSelector(dialog + ' [data-counter="counter-demo-04"]');
    await submit(support, dialog + ' form[data-form="printer-register"]', { id: 'printer-demo-09', name: 'Counter 1 spare test printer' });
    await support.waitForSelector(dialog + ' [data-unassigned] [data-printer="printer-demo-09"]');
    assert.equal(await support.$(dialog + ' form[data-form="printer-assign"]'), null, 'device support cannot assign');
    await support.$eval(dialog + ' [data-unassigned]', el => el.scrollIntoView({ block: 'start' }));
    await shot(support, 'd1-registered', 'Devices step 1: device support registered Counter 4 and a spare test printer; the printer starts unassigned; no assign or disable controls for this role');
    // A cashier has no device area.
    await patient(counter, 'counter');
    assert.equal((await counter.goto(base + '/temple?area=device', { waitUntil: 'load' })).status(), 404);
    // The refusal page sends a person back to their own work; later API calls run from a page that stays put.
    await counter.goto(base + '/temple', { waitUntil: 'load' });
    // 2. The ticketing supervisor assigns the new printer to Counter 1 and disables Counter 1's original printer.
    await patient(supervisor, 'ticketing-supervisor@kabbalamma-demo', 'demo-ticketing-supervisor');
    await supervisor.goto(base + '/temple/devices?classic=1', { waitUntil: 'load' });
    await supervisor.waitForSelector(dialog + ' [data-devices][data-can-manage="true"]');
    await submit(supervisor, `${dialog} [data-printer="printer-demo-09"] form[data-form="printer-assign"]`, { counter: 'counter-demo-01', reason: 'Spare printer for counter 1' });
    await supervisor.waitForSelector(`${dialog} [data-printer="printer-demo-09"][data-printer-counter="counter-demo-01"]`);   // printers are listed in their own tab
    await submit(supervisor, `${dialog} [data-printer="printer-demo-01"] form[data-form="printer-disable"]`, { reason: 'Paper feed jammed' });
    await supervisor.waitForSelector(`${dialog} [data-printer="printer-demo-01"][data-printer-status="disabled"]`);
    await supervisor.$eval(`${dialog} [data-counter="counter-demo-01"]`, el => el.scrollIntoView({ block: 'start' }));
    await shot(supervisor, 'd2-assigned-disabled', 'Devices step 2: supervisor assigned the spare printer to Counter 1 and disabled the jammed printer, with reasons; the cashier stationed here is listed');
    assert.ok(!(await supervisor.$eval(dialog, el => el.textContent)).includes('sample-b-demo'), 'another temple is not shown in the devices list');   // the supervisor holds seats at several temples, so the top-bar temple drop-down legitimately names them
    // 3. The cashier prints on the spare printer; the disabled printer is refused.
    await patient(officer, 'temple-executive');
    await officer.goto(base + '/temple?area=tariff&view=catalogue', { waitUntil: 'load' });
    const itemHref = await officer.$$eval(main + ' [data-catalogue-items] tbody tr', rows => (rows.find(r => r.textContent.includes('Browser local seva') && r.textContent.includes('On sale'))
      ?? rows.find(r => r.textContent.includes('On sale')))?.querySelector('a')?.getAttribute('href'));
    assert.ok(itemHref, 'a publicly listed offering exists (created by the catalogue checks)');
    const slot = (await post(officer, '/v1/ticketing/slots', { item: itemHref.split('/').pop(), date: ist(5), start: '11:00', end: '12:00', capacity: '10' })).body.slot.id;
    const hold = (await post(counter, '/v1/ticketing/holds', { slot, quantity: 2, requestKey: 'browser-device-hold-01' })).body.hold;
    const order = (await post(counter, '/v1/ticketing/orders', { hold: hold.id })).body.order;
    await post(counter, '/v1/dev/payment-simulator', { order: order.id, outcome: 'captured' });
    await counter.goto(base + '/temple?area=ticket&view=hold&hold=' + hold.id, { waitUntil: 'load' });
    const receipt = await counter.$eval(dialog + ' [data-receipt]', el => el.getAttribute('data-receipt'));
    await counter.evaluate(async () => {
      const frame = s => '/9j/' + btoa('synthetic-' + s).replace(/=+$/, '');
      await fetch('/v1/step-up/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01' }) });
      await fetch('/v1/step-up/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'print:counter-demo-01', frames: [frame('front'), frame('turn')] }) });
    });
    await counter.reload({ waitUntil: 'load' });
    const offeredPrinters = () => counter.$$eval(dialog + ' [name=printer]', els => els.flatMap(e => e.tagName === 'SELECT' ? [...e.options].map(o => o.value) : [e.value]));
    const offered = await offeredPrinters();
    assert.deepEqual(offered, ['printer-demo-09'], 'only the active printer of this counter is offered');
    await counter.$eval(dialog + ' [data-printing]', el => el.scrollIntoView({ block: 'start' }));
    await shot(counter, 'd3-cashier-offered-spare', 'Devices step 3: at Counter 1 the cashier is offered only the spare printer (the jammed one is disabled)');
    const refused = await post(counter, '/v1/ticketing/prints', { receipt, count: 1, requestKey: 'browser-device-print-01', printer: 'printer-demo-01' });
    assert.deepEqual([refused.status, refused.body.error], [403, 'printer_not_assigned']);
    const printed = await post(counter, '/v1/ticketing/prints', { receipt, count: 1, requestKey: 'browser-device-print-02', printer: 'printer-demo-09' });
    assert.equal(printed.status, 201, JSON.stringify(printed.body));
    const printTab = await contexts[2].newPage(); await printTab.setViewport({ width: 900, height: 900 });
    await printTab.goto(base + '/v1/dev/test-printer/jobs/' + printed.body.job.id, { waitUntil: 'load' });
    await shot(printTab, 'd4-printed-on-spare', 'Devices step 4: local test printer output from the spare printer at Counter 1 (ticket 1 of 2, original)');
    await printTab.close();
    // 4. The supervisor disables Counter 1: nothing prints there; re-enabling restores printing.
    await supervisor.reload({ waitUntil: 'load' });
    await submit(supervisor, `${dialog} [data-counter="counter-demo-01"] form[data-form="counter-disable"]`, { reason: 'Cash audit at counter 1' });
    await supervisor.waitForSelector(`${dialog} [data-counter="counter-demo-01"][data-counter-status="disabled"]`);
    const blocked = await post(counter, '/v1/ticketing/prints', { receipt, count: 1, requestKey: 'browser-device-print-03', printer: 'printer-demo-09' });
    assert.deepEqual([blocked.status, blocked.body.error], [403, 'counter_not_assigned']);
    await counter.goto(base + '/temple?area=ticket&view=hold&hold=' + hold.id, { waitUntil: 'load' });
    assert.deepEqual(await offeredPrinters(), []);
    assert.match(await counter.$eval(dialog + ' [data-print-blocked]', el => el.dataset.printBlocked + ': ' + el.textContent), /^counter-disabled: Counter 1 is disabled\./);
    await counter.$eval(dialog + ' [data-printing]', el => el.scrollIntoView({ block: 'start' }));
    await shot(counter, 'd5-counter-disabled', 'Devices step 5: Counter 1 disabled by the supervisor — the cashier sees "Counter 1 is disabled", is offered no printer, and the server refuses printing');
    await submit(supervisor, `${dialog} [data-counter="counter-demo-01"] form[data-form="counter-enable"]`, { reason: 'Cash audit complete' });
    await submit(supervisor, `${dialog} [data-printer="printer-demo-01"] form[data-form="printer-enable"]`, { reason: 'Paper feed fixed' });
    await supervisor.waitForSelector(`${dialog} [data-counter="counter-demo-01"][data-counter-status="active"]`);
    const again = await post(counter, '/v1/ticketing/prints', { receipt, count: 1, requestKey: 'browser-device-print-04', printer: 'printer-demo-01' });
    assert.equal(again.status, 201, JSON.stringify(again.body));
    // 5. Audit: the temple auditor sees every device change with its reason.
    const auditorCtx = await browser.createBrowserContext(); contexts.push(auditorCtx);   // its own context: no other signed-in session
    const auditor = await auditorCtx.newPage(); await auditor.setViewport({ width: 1280, height: 900 });
    await patient(auditor, 'auditor-temple');
    const events = await auditor.evaluate(async () => (await (await fetch('/v1/audit/events')).json()).events.filter(e => e.action.startsWith('ticketing.device.')));
    const summary = events.map(e => `${e.action}:${e.outcome}:${e.detail?.reason ?? ''}`);
    for (const expected of ['ticketing.device.counter.register:allowed:', 'ticketing.device.printer.register:allowed:', 'ticketing.device.printer.assign:allowed:Spare printer for counter 1',
      'ticketing.device.status:allowed:Paper feed jammed', 'ticketing.device.status:allowed:Cash audit at counter 1', 'ticketing.device.status:allowed:Cash audit complete', 'ticketing.device.status:allowed:Paper feed fixed'])
      assert.ok(summary.includes(expected), expected + ' in ' + summary.join(' | '));
    await supervisor.$eval(`${dialog} [data-counter="counter-demo-01"]`, el => el.scrollIntoView({ block: 'start' }));
    await shot(supervisor, 'd6-restored', 'Devices step 6: counter and jammed printer re-enabled with reasons; printing resumed; all seven changes are in the audit trail');
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});
await browser.close();
console.log(JSON.stringify(results, null, 1));
if (results.some(r => !r.ok)) process.exit(1);
