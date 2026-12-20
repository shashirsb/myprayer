// Read-only pictures of the Property and leases (module 9) screens on the laptop app, per person, at laptop and phone size.
// Signs in with the laptop's test sign-in (/v1/dev/sign-in), blocks every request except GET and the sign-in itself, so nothing can be saved.
// Writes a picture per page, the page text (text/*.txt) and a problems list (checks.json): colours that are not black/white/red/yellow, raw codes,
// anything wider than the screen. Usage: OUT=dir node dev/browser/estate-shots.mjs [filter]
import { mkdirSync, writeFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const base = 'https://localhost:9443', out = process.env.OUT ?? '/tmp/estate-shots', only = new RegExp(process.argv[2] ?? '.');
const sizes = [['', 1280, 800], ['phone-', 390, 844]];
const people = [
  ['01-ministry-dc', 'syn-girish-bhat', 'ministry', 'deputy-commissioner@state@syn-dist-1'],
  ['03-eo', 'syn-ramachandra-upadhyaya', 'temple'], ['04-administrator', 'syn-lakshmi-narayan-rao', 'temple'], ['05-estate-clerk', 'syn-prasanna-karanth', 'temple'],
  ['06-accountant', 'syn-chandrika-pai', 'temple'], ['07-no-estate-role', 'syn-ravi-salian', 'temple'],
];
const fake = 'no-such-record';
const temple = 'syn-sri-vishnu-sagara';
const pagesFor = kind => kind === 'ministry'
  ? [['home', '/ministry'], ['estate', '/ministry/estate'], ['estate-temple', '/ministry/estate/temples/' + temple], ['estate-temple-unknown', '/ministry/estate/temples/' + fake]]
  : [['home', '/temple'], ['estate', '/temple/estate'], ['estate-milestones', '/temple/estate?milestones=1'], ['properties', '/temple/estate/properties'], ['leases', '/temple/estate/leases'], ['rent', '/temple/estate/rent'], ['new', '/temple/estate/new'], ['bank', '/temple/estate/bank'],
     ['property-unknown', '/temple/estate/properties/' + fake], ['lease-unknown', '/temple/estate/leases/' + fake], ['demand-unknown', '/temple/estate/demands/' + fake],
     ['record-unknown', '/temple/estate/records/' + fake], ['receipt-unknown', '/temple/estate/receipts/' + fake]];
mkdirSync(out + '/text', { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--ignore-certificate-errors'] });
const checks = {};
const rawCode = /\bsyn-[a-z0-9-]+|\b[a-z]+\.[a-z]+\.[a-z]+\b|permission_denied|not_found|\(40[0-9]\)|\b[A-Z]{2}-\d{1,2}\b|\b20\d\d-\d\d-\d\d\b/g;
for (const [who, login, kind, seat] of people) for (const [prefix, width, height] of sizes) {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ width, height });
  await page.setRequestInterception(true);
  page.on('request', r => (r.method() === 'GET' || /\/v1\/(dev\/sign-in|assignment)$/.test(r.url())) ? r.continue() : r.abort());
  await page.goto(base + '/staff/sign-in', { waitUntil: 'domcontentloaded' });
  const s = await page.evaluate(async l => (await fetch('/v1/dev/sign-in', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: l }) })).status, login);
  if (s === 200 && seat) await page.evaluate(async a => (await fetch('/v1/assignment', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assignment: a }) })).status, seat);
  if (s !== 200) { checks[who + prefix] = { signIn: s }; await context.close(); continue; }
  for (const [name, path] of pagesFor(kind).filter(([n]) => only.test(who + '-' + n))) {
    const r = await page.goto(base + path, { waitUntil: 'networkidle0' });
    const id = `${who}-${prefix}${name}`;
    const info = await page.evaluate(rawCode => {
      const bad = [];
      const ok = c => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c); if (!m || m[4] === '0') return true; const [r, g, b] = [+m[1], +m[2], +m[3]]; const grey = Math.max(r, g, b) - Math.min(r, g, b) < 24; const yellow = r > 200 && g > 140 && r - b > 90 && r >= g; const red = r > 120 && g < 90 && b < 90; return grey || yellow || red; };
      for (const el of document.querySelectorAll('body *')) { const cs = getComputedStyle(el); if (cs.display === 'none') continue; for (const p of ['color', 'backgroundColor', 'borderTopColor', 'outlineColor']) { const v = cs[p]; if (!ok(v)) { bad.push(el.tagName + '.' + el.className + ' ' + p + ' ' + v); break; } } }
      const text = document.body.innerText;
      const main = document.querySelector('main')?.innerText ?? text;
      return { bad: bad.slice(0, 6), wide: document.documentElement.scrollWidth > innerWidth + 1, raw: [...new Set(main.match(new RegExp(rawCode, 'g')) ?? [])], text };
    }, rawCode.source.replace(/\\/g, '\\'));
    checks[id] = { status: r.status(), wide: info.wide, colours: info.bad, raw: info.raw };
    if (!prefix) writeFileSync(`${out}/text/${who}-${name}.txt`, info.text);
    await page.screenshot({ path: `${out}/${id}.png`, fullPage: true });
    if (name === 'estate' || name === 'estate-temple') {  // every fold open, and the text of any drawer
      await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
      await page.screenshot({ path: `${out}/${who}-${prefix}${name}-opened.png`, fullPage: true });
    }
    if (!prefix && ['new', 'bank'].includes(name)) writeFileSync(`${out}/text/${who}-${name}-drawer.txt`, await page.evaluate(() => [...document.querySelectorAll('dialog, [role=dialog], aside.drawer, .drawer')].map(d => d.innerText).join('\n----\n')));
    if (name === 'estate' || name === 'home') {  // the opened side menu
      const b = await page.$('[data-menu-button]');
      if (b && await b.isVisible?.() !== false) { await b.click().catch(() => {}); await new Promise(r => setTimeout(r, 400)); await page.screenshot({ path: `${out}/${who}-${prefix}${name}-menu.png`, fullPage: false }); }
    }
  }
  await context.close();
}
await browser.close();
writeFileSync(out + '/checks.json', JSON.stringify(checks, null, 1));
console.log(Object.keys(checks).length, 'page checks in', out);
