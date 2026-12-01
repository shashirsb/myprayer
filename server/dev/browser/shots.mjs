import puppeteer from 'puppeteer-core';
const base = process.env.DEMO_URL ?? 'http://localhost:8090', out = process.env.OUT ?? '/tmp/shots';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const wait = ms => new Promise(r => setTimeout(r, ms));
const only = process.env.ONLY;
for (const [label, vp] of [['desktop', { width: 1280, height: 800 }], ['mobile', { width: 390, height: 780, isMobile: true, deviceScaleFactor: 2 }]].filter(([l]) => !only || l === only)) {
  for (const [id, name] of [['temple-executive', 'temple'], ['ministry-district', 'ministry'], ['auditor-temple', 'audit'], ['counter', 'counter']]) {
    await wait(13000);
    const page = await (await browser.createBrowserContext()).newPage(); await page.setViewport(vp);
    await page.goto(base + '/staff/sign-in', { waitUntil: 'load' });
    if (name === 'temple') await page.screenshot({ path: `${out}/${label}-1-signin.png` });
    await page.waitForSelector('#dev-form', { visible: true });
    await page.type('#dev-form [name=login]', 'demo'); await page.type('#dev-form [name=password]', 'Demo-Local-Only-2026');
    await Promise.all([page.click('#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option', {})]);
    await wait(400);
    if (name === 'temple') await page.screenshot({ path: `${out}/${label}-2-role.png` });
    await page.select('#assignment-form select', id);
    await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
    await wait(700); await page.screenshot({ path: `${out}/${label}-3-${name}.png` });
    await page.close();
  }
}
await browser.close();
