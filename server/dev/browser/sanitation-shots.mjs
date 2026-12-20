// Pictures of the Cleanliness and sanitation screens per role from the local preview (dev/browser/sanitation-preview.ts), at laptop and phone size.
// Reports page errors and anything wider than the screen. Usage: OUT=dir node dev/browser/sanitation-shots.mjs /tmp/sanitation-sessions.json [filter]
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(process.env.PUPPETEER_FROM ?? '/Users/shashi/claude/myprayer-approvals/server/package.json');
const puppeteer = require('puppeteer-core');
const { port, sessions, ids, temple } = JSON.parse(readFileSync(process.argv[2] ?? '/tmp/sanitation-sessions.json', 'utf8'));
const base = 'http://localhost:' + port, out = process.env.OUT ?? '/tmp/sanitation-shots', only = new RegExp(process.argv[3] ?? '.');
const sizes = [['laptop', 1280, 800], ['phone', 390, 844]].filter(s => !process.env.SIZE || process.env.SIZE === s[0]);
mkdirSync(out, { recursive: true });
const a = "/temple/sanitation", pt = (id, panel = "") => a + "/" + ids[id] + (panel ? "/" + panel : "");
const screens = (await import('./sanitation-screens.mjs')).screens({ a, pt, ids, temple }).filter(([who, name]) => only.test(who + '-' + name));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--no-sandbox'] });
const problems = [];
for (const [who, name, path] of screens) for (const [size, width, height] of sizes) {
  const page = await browser.newPage();
  await page.setViewport({ width, height });
  if (sessions[who]) { const [n, ...v] = sessions[who].split('='); await page.setCookie({ name: n, value: v.join('='), url: base, secure: true, httpOnly: true, sameSite: 'Strict' }); }
  page.on('pageerror', e => problems.push(`${who} ${name} ${size}: ${e.message}`));
  const r = await page.goto(base + path, { waitUntil: 'networkidle0' });
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  if (wide) problems.push(`${who} ${name} ${size}: wider than the screen`);
  if (r.status() !== 200) problems.push(`${who} ${name} ${size}: status ${r.status()}`);
  await page.screenshot({ path: `${out}/${who}-${name}-${size}.png`, fullPage: true });
  await page.close();
}
await browser.close();
console.log(screens.length * sizes.length, 'pictures in', out);
for (const x of problems) console.log('PROBLEM', x);
