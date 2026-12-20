// Colour and contrast check for the Temple institutions screens: reuses look() from palette-ui.mjs on every picture in dev/browser/institutions-screens.mjs. Needs the preview running (dev/browser/institutions-preview.ts).
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(process.env.PUPPETEER_FROM ?? '/Users/shashi/claude/myprayer-approvals/server/package.json');
const puppeteer = require('puppeteer-core');
const src = readFileSync(new URL('./palette-ui.mjs', import.meta.url), 'utf8');
const look = src.slice(src.indexOf('function look()'), src.indexOf('const demoSeats'));
const { port, sessions, ids, temple } = JSON.parse(readFileSync('/tmp/institutions-sessions.json', 'utf8'));
const base = 'http://localhost:' + port;
const screens = (await import('./institutions-screens.mjs')).screens({ i: '/temple/institutions', ids, temple });
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--no-sandbox'] });
const all = new Map();
for (const [who, name, path] of screens) for (const w of [1280, 390]) {
  const page = await browser.newPage(); await page.setViewport({ width: w, height: 800 });
  if (sessions[who]) { const [n, ...v] = sessions[who].split('='); await page.setCookie({ name: n, value: v.join('='), url: base, secure: true, httpOnly: true, sameSite: 'Strict' }); }
  await page.goto(base + path, { waitUntil: 'networkidle0' });
  const found = await page.evaluate(`(${look})()`);
  for (const [k, v] of Object.entries(found)) { if (!all.has(k)) all.set(k, `${who}/${name}/${w}: ${v}`); }
  await page.close();
}
await browser.close();
for (const [k, v] of all) console.log(k, '←', v);
console.log(all.size ? 'PALETTE PROBLEMS: ' + all.size : 'palette clean');
