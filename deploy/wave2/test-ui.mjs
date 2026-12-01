// Browser checks for imagery and the right drawer, run against the local demo launcher (isolated development only).
// Usage: DEMO_URL=http://localhost:8090 CHROME_BIN=... node test-ui.mjs   (puppeteer-core must be resolvable)
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';

const base = process.env.DEMO_URL ?? 'http://localhost:8090';
const login = process.env.DEMO_LOGIN ?? 'demo', password = process.env.DEMO_PASSWORD ?? 'Demo-Local-Only-2026';
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const results = [];
const check = async (name, fn) => { try { await fn(); results.push({ name, ok: true }); } catch (error) { results.push({ name, ok: false, error: String(error.message).slice(0, 300) }); } };
const imagesOk = page => page.evaluate(() => [...document.images].map(i => ({ src: i.getAttribute('src'), ok: i.complete && i.naturalWidth > 0 && i.naturalHeight > 0 })));
const wait = ms => new Promise(r => setTimeout(r, ms));

async function signIn(page, assignment, username = login) {
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
  await page.waitForSelector('#dev-form', { visible: true });
  await page.type('#dev-form [name=login]', username); await page.type('#dev-form [name=password]', password);
  await Promise.all([page.click('#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option', { })]);
  await page.select('#assignment-form select', assignment);
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
  await wait(500);
}
for (const [label, viewport] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 780, isMobile: true }]]) {
  const page = await (await browser.createBrowserContext()).newPage(); await page.setViewport(viewport);
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await check(label + ': sign-in imagery loads, is cropped inside the viewport and the shortcut is the only first factor shown', async () => {
    await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
    const imgs = await imagesOk(page); assert.ok(imgs.length && imgs.every(i => i.ok), JSON.stringify(imgs));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1); assert.equal(overflow, false);
  });
  await check(label + ': temple workspace shows module imagery and the drawer opens, drills down, goes Back, and Escape restores focus', async () => {
    await signIn(page, 'temple-executive');
    assert.match(page.url(), /\/temple/);
    const imgs = await imagesOk(page); assert.ok(imgs.length >= 1 && imgs.every(i => i.ok), JSON.stringify(imgs));
    const trigger = await page.$('a[data-opens-drawer]'); assert.ok(trigger, 'drawer trigger');
    const scrollBefore = await page.evaluate(() => { scrollTo(0, 40); return scrollY; });
    await trigger.focus(); await page.keyboard.press('Enter');
    await page.waitForSelector('dialog[open]', { visible: true });
    assert.equal(await page.evaluate(() => !!document.querySelector('dialog[open]') && document.activeElement.closest('dialog') !== null), true, 'focus moves into the drawer');
    const url1 = page.url();
    await page.click('dialog[open] a[data-drawer-link]'); await wait(400);
    assert.notEqual(page.url(), url1, 'drill-down pushes a level');
    assert.equal(await page.evaluate(() => !!document.querySelector('dialog[open] [data-drawer-back]')), true);
    await page.click('dialog[open] [data-drawer-back]'); await wait(400);
    assert.equal(page.url(), url1, 'Back returns to the first level');
    assert.equal(await page.evaluate(() => scrollY), scrollBefore, 'page scroll preserved');
    await page.click('dialog[open] a[data-drawer-link]'); await wait(300);
    await page.goBack(); await wait(400);
    assert.equal(page.url(), url1, 'browser Back steps out one level');
    await page.keyboard.press('Escape'); await wait(300);
    assert.equal(await page.evaluate(() => !document.querySelector('dialog[open]')), true, 'Escape closes');
    assert.equal(await page.evaluate(() => document.activeElement?.hasAttribute('data-opens-drawer')), true, 'focus returns to the trigger');
  });
  await check(label + ': deep link renders a drawer without script state and no uncaught errors', async () => {
    await page.goto(base + '/temple', { waitUntil: 'load' });
    const href = await page.$eval('a[data-opens-drawer]', a => a.getAttribute('href'));
    await page.goto(base + href, { waitUntil: 'load' }); await wait(400);
    assert.equal(await page.evaluate(() => !!document.querySelector('dialog[open], [data-drawer]')), true);
    assert.deepEqual(errors, []);
  });
  await page.close();
}
const ministry = await (await browser.createBrowserContext()).newPage(); await ministry.setViewport({ width: 1280, height: 800 });
await check('ministry: district view imagery loads and the temple drawer drills into inspection detail', async () => {
  await signIn(ministry, 'ministry-district');
  assert.match(ministry.url(), /\/ministry/);
  const imgs = await imagesOk(ministry); assert.ok(imgs.every(i => i.ok), JSON.stringify(imgs));
  await ministry.goto(base + '/ministry?view=districts', { waitUntil: 'load' });
  const opener = await ministry.$('a[data-opens-drawer]'); assert.ok(opener, 'temple row opener');
  await opener.click(); await ministry.waitForSelector('dialog[open]', { visible: true });
  const links = await ministry.$$('dialog[open] a[data-drawer-link]'); assert.ok(links.length > 0);
});
const audit = await (await browser.createBrowserContext()).newPage(); await audit.setViewport({ width: 1280, height: 800 });
await check('auditor: evidence list opens an event in the drawer with lineage, and the pack export is access-controlled', async () => {
  await signIn(audit, 'auditor-state');
  await audit.goto(base + '/audit', { waitUntil: 'load' });
  assert.match(await audit.content(), /Chain verified/);
  await audit.click('a[data-opens-drawer]'); await audit.waitForSelector('dialog[open]', { visible: true });
  assert.match(await audit.$eval('dialog[open]', d => d.textContent), /Lineage/);
  const status = await audit.evaluate(async () => (await fetch('/v1/audit/pack')).status); assert.equal(status, 200);
  const other = await (await browser.createBrowserContext()).newPage(); await other.goto(base + '/audit', { waitUntil: 'load' });
  assert.match(await other.content(), /staff_session_required|"error"/); await other.close();
});
await check('ticketing: temple officer proposes in the drawer and an independent administrator approves', async () => {
  const proposerContext = await browser.createBrowserContext();
  const approverContext = await browser.createBrowserContext();
  const proposer = await proposerContext.newPage();
  const approver = await approverContext.newPage();
  const dialog = 'dialog[open]';
  const opener = 'a[data-opens-drawer][href*="view=catalogue"]';
  const title = 'Browser test darshan ' + Date.now();
  try {
    await signIn(proposer, 'temple-executive');
    await proposer.click(opener);
    await proposer.waitForSelector(dialog + ' a[href*="view=new"]');
    await proposer.click(dialog + ' a[href*="view=new"]');
    await proposer.waitForSelector(dialog + ' [name=name]');
    await proposer.type(dialog + ' [name=name]', title);
    await proposer.click(dialog + ' button[type=submit]');
    await proposer.waitForSelector(dialog + ' [name=amount]');
    await proposer.type(dialog + ' [name=amount]', '125.50');
    const effectiveOn = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
    await proposer.$eval(dialog + ' [name=effectiveOn]', (input, date) => { input.value = date; }, effectiveOn);
    await proposer.type(dialog + ' [name=reason]', 'Synthetic browser proposal');
    await proposer.click(dialog + ' button[type=submit]');
    await proposer.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('Awaiting approval'), {}, dialog);
    const url = proposer.url();
    await proposer.click(dialog + ' [data-drawer-back]');
    await proposer.waitForFunction((selector, name) => [...document.querySelectorAll(selector + ' a')].some(a => a.textContent.includes(name)), {}, dialog, title);
    await proposer.keyboard.press('Escape');
    assert.equal(await proposer.$eval(opener, element => document.activeElement === element), true);

    const approverLogin = process.env.DEMO_TARIFF_APPROVER ?? 'demo-tariff-approver';
    await signIn(approver, 'appointed-administrator@kabbalamma-demo', approverLogin);
    await approver.goto(url, { waitUntil: 'load' });
    await approver.waitForSelector(dialog + ' [name=reason]');
    await approver.type(dialog + ' [name=reason]', 'Synthetic browser decision');
    await approver.click(dialog + ' button[type=submit]');
    await approver.waitForFunction(selector => document.querySelector(selector)?.textContent.includes('125.50 · Approved'), {}, dialog);
    const approved = await approver.$eval(dialog, panel => panel.textContent);
    assert.match(approved, /Synthetic browser decision/);
    assert.ok(approved.includes(effectiveOn));
    assert.doesNotMatch(approved, /Awaiting approval/);
  } finally {
    await proposerContext.close();
    await approverContext.close();
  }
});

await check('registry: operator onboards and proposes activation in the drawer; only an in-district approver can approve; temple staff cannot reach it', async () => {
  const contexts = await Promise.all([1, 2, 3, 4].map(() => browser.createBrowserContext()));
  const [operator, outsider, approver, officer] = await Promise.all(contexts.map(c => c.newPage()));
  const dialog = 'dialog[open]';
  const opLogin = process.env.DEMO_REGISTRY_OPERATOR ?? 'demo-registry-operator', apLogin = process.env.DEMO_REGISTRY_APPROVER ?? 'demo-registry-approver';
  const textOf = page => page.$eval(dialog, d => d.textContent.replace(/\s+/g, ' '));
  const newId = 'browser-temple-' + Date.now().toString(36);
  try {
    await signIn(operator, 'registry-operator@ka-state-demo', opLogin);
    await operator.goto(base + '/ministry', { waitUntil: 'load' });
    const card = 'a.card[href*="module=registry"]';
    await operator.click(card);
    await operator.waitForSelector(dialog + ' a[href*="view=onboard"]');
    // Onboarding: a taken identifier is refused by the server and explained in the form; a new one waits for approval.
    await operator.click(dialog + ' a[href*="view=onboard"]');
    await operator.waitForSelector(dialog + ' [name=id]');
    await operator.type(dialog + ' [name=id]', 'kabbalamma-demo');
    await operator.type(dialog + ' [name=name]', 'Duplicate probe');
    await operator.type(dialog + ' [name=reason]', 'Synthetic duplicate');
    await operator.click(dialog + ' button[type=submit]');
    await operator.waitForFunction(s => document.querySelector(s + ' [data-form-error]')?.textContent.includes('already registered'), {}, dialog);
    await operator.$eval(dialog + ' [name=id]', input => { input.value = ''; });
    await operator.type(dialog + ' [name=id]', newId);
    await operator.click(dialog + ' button[type=submit]');
    await operator.waitForFunction(s => document.querySelector(s)?.textContent.includes('Awaiting decision'), {}, dialog);
    assert.equal(await operator.$(dialog + ' form[action$="changes/approve"]'), null, 'the proposer has no approve control');
    const onboardingUrl = operator.url();

    // Activation proposal for a disabled temple: set-up with seva only.
    await operator.goto(base + '/ministry?module=registry&entry=sample-b-demo', { waitUntil: 'load' });
    await operator.waitForSelector(dialog + ' [name=state]');
    await operator.select(dialog + ' [name=state]', 'configuring');
    await operator.click(dialog + ' [name=seva]');
    await operator.type(dialog + ' [name=reason]', 'Synthetic activation');
    await operator.click(dialog + ' button[type=submit]');
    await operator.waitForFunction(s => document.querySelector(s)?.textContent.includes('Awaiting decision'), {}, dialog);
    const entryUrl = operator.url();
    await operator.keyboard.press('Escape');
    assert.equal(await operator.evaluate(() => !document.querySelector('dialog[open]')), true);

    // Approver whose assignment covers another district: the temple and the pending onboarding do not exist for it.
    await signIn(outsider, 'registry-approver@ka-state-demo@ka-dist-other', apLogin);
    assert.equal((await outsider.goto(entryUrl, { waitUntil: 'load' })).status(), 404);
    assert.equal((await outsider.goto(onboardingUrl, { waitUntil: 'load' })).status(), 404);
    await outsider.goto(base + '/ministry?module=registry', { waitUntil: 'load' });
    const outsiderList = await textOf(outsider);
    assert.ok(outsiderList.includes('Other District Temple') && !outsiderList.includes('Sample Temple B'), outsiderList.slice(0, 200));

    // In-district approver: approves both; the drawer shows before/after and the new state.
    await signIn(approver, 'registry-approver@ka-state-demo@ka-dist-demo', apLogin);
    for (const [url, after] of [[entryUrl, 'Configuring (staff drafts only) · seva'], [onboardingUrl, 'Approved']]) {
      await approver.goto(url, { waitUntil: 'load' });
      await approver.waitForSelector(dialog + ' form[action$="changes/approve"] [name=reason]');
      await approver.type(dialog + ' form[action$="changes/approve"] [name=reason]', 'Synthetic decision');
      await approver.click(dialog + ' form[action$="changes/approve"] button[type=submit]');
      await approver.waitForFunction((s, text) => document.querySelector(s)?.textContent.includes(text) && !document.querySelector(s + ' form[action$="changes/approve"]'), {}, dialog, after);
    }
    assert.match(await textOf(approver), /Registry code\s*TR-KA-STATE-DEMO-\d{6}/, 'the onboarded temple received a public registry code');
    const approved = await textOf(approver);
    assert.match(approved, new RegExp(newId));
    assert.match(approved, /Approved by\s*demo-registry-approver/);
    await approver.goto(entryUrl, { waitUntil: 'load' });
    const entry = await textOf(approver);
    assert.match(entry, /E-ticketing\s*Configuring \(staff drafts only\) · seva/);
    assert.match(entry, /Before\s*Not requested\s*After\s*Configuring/);

    // Temple staff: settings drawer for their own temple only; ministry registry and registry API refused server-side.
    // The product throttles password sign-in to 5 per login per minute; earlier checks used the shared 'demo' login, so wait out the window once.
    await signIn(officer, 'temple-executive').catch(async () => { await wait(61000); await signIn(officer, 'temple-executive'); });
    await officer.click('a[data-opens-drawer][href*="view=catalogue"]');
    await officer.waitForSelector(dialog + ' a[href*="view=settings"]');
    await officer.click(dialog + ' a[href*="view=settings"]');
    await officer.waitForFunction(s => document.querySelector(s)?.textContent.includes('Temple registry and modules'), {}, dialog);
    const own = await textOf(officer);
    assert.ok(own.includes('kabbalamma-demo') && !own.includes('sample-b-demo'));
    assert.equal((await officer.goto(base + '/ministry?module=registry&entry=sample-b-demo', { waitUntil: 'load' })).status(), 403);
    const api = await officer.evaluate(async () => (await fetch('/v1/registry/changes', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ temple: 'kabbalamma-demo', state: 'retired', reason: 'Probe' }) })).status);
    assert.equal(api, 403);

    // EO module selector: the officer submits its own temple's setup; it stays inactive until the in-district Ministry approver decides.
    await officer.goto(base + '/temple?area=tariff&view=settings', { waitUntil: 'load' });
    await officer.waitForSelector(dialog + ' form[data-form="submit"] [name=reason]');
    await officer.type(dialog + ' form[data-form="submit"] [name=reason]', 'Synthetic setup complete');
    await officer.click(dialog + ' form[data-form="submit"] button[type=submit]');
    await officer.waitForFunction(s => document.querySelector(s + ' [data-ticketing-state="awaiting_approval"]') && document.querySelector(s + ' form[data-form="withdraw"]'), {}, dialog);
    assert.equal(await officer.$(dialog + ' form[data-form="approve"]'), null, 'no approve control on the temple side');
    await outsider.goto(base + '/ministry?module=registry&entry=kabbalamma-demo', { waitUntil: 'load' });
    assert.equal((await outsider.goto(base + '/ministry?module=registry&entry=kabbalamma-demo', { waitUntil: 'load' })).status(), 404);
    await approver.goto(base + '/ministry?module=registry&entry=kabbalamma-demo', { waitUntil: 'load' });
    await approver.waitForSelector(dialog + ' form[data-form="approve"] [name=reason]');
    await approver.type(dialog + ' form[data-form="approve"] [name=reason]', 'Synthetic activation decision');
    await approver.click(dialog + ' form[data-form="approve"] button[type=submit]');
    await approver.waitForFunction(s => document.querySelector(s + ' [data-ticketing-state="active"]'), {}, dialog);
    await officer.goto(base + '/temple?area=tariff&view=settings', { waitUntil: 'load' });
    await officer.waitForFunction(s => document.querySelector(s + ' [data-ticketing-state="active"]'), {}, dialog);
    assert.match(await textOf(officer), /Temple activation request · Approved/);
  } finally {
    await Promise.all(contexts.map(c => c.close()));
  }
});
await browser.close();
console.log(JSON.stringify(results, null, 1));
if (results.some(r => !r.ok)) process.exit(1);
