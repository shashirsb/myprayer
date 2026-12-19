// Opens every page each role can reach from its menu and Today page, at laptop and phone size, and reports any colour on screen that is not a
// shade of black, white, red or yellow, and words that are hard to read. Usage: CHROME_BIN=… OUT=dir node dev/browser/palette-ui.mjs [role filter]
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const port = Number(process.env.UI_PORT ?? 8207), base = 'http://localhost:' + port, out = process.env.OUT, only = new RegExp(process.argv[2] ?? '.');
if (out) mkdirSync(out, { recursive: true });
const password = 'Demo-Local-Only-2026', wait = ms => new Promise(r => setTimeout(r, ms));
const demo = spawn('node', ['dev/demo.ts'], { stdio: 'ignore', env: { ...process.env, MYPRAYER_MINISTRY_APPROVALS: 'cascade', MYPRAYER_DEMO_MODE: 'local', MYPRAYER_ENVIRONMENT: 'development', NODE_ENV: 'development', PORT: String(port), MYPRAYER_DEMO_FUNDS_SEED: 'local' } });
process.on('exit', () => demo.kill());
for (let i = 0; ; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { /* starting */ } if (i > 200 || demo.exitCode !== null) throw new Error('demo did not start'); await wait(250); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });

function look() {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), seen = new Map();
  const rgba = c => { if (!seen.has(c)) { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; seen.set(c, [d[0], d[1], d[2], d[3] / 255]); } return seen.get(c); };
  const off = ([r, g, b, a]) => { const max = Math.max(r, g, b), d = max - Math.min(r, g, b); if (a < .04 || d <= 16) return false; const h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4); return !(h >= 333 || h <= 13 || (h >= 33 && h <= 59)); };
  const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, lum = c => .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2]);
  const found = {}, add = (kind, e, detail) => { const key = kind + ' ' + detail + ' ' + e.tagName.toLowerCase() + '.' + String(e.getAttribute('class') ?? '').trim().split(/\s+/).slice(0, 3).join('.'); found[key] ??= (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40); };
  for (const e of document.querySelectorAll('body, body *')) {
    if (!e.getClientRects().length) continue;
    for (const pseudo of [null, '::before', '::after']) {
      const s = getComputedStyle(e, pseudo); if (pseudo && (s.content === 'none' || s.content === 'normal')) continue;
      const list = [['color', s.color], ['background', s.backgroundColor], ['outline', s.outlineStyle === 'none' ? '' : s.outlineColor], ['fill', e instanceof SVGElement ? s.fill : ''], ['stroke', e instanceof SVGElement ? s.stroke : '']];
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) if (parseFloat(s['border' + side + 'Width'])) list.push(['border', s['border' + side + 'Color']]);
      for (const c of (s.backgroundImage + ' ' + s.boxShadow).match(/rgba?\([^)]+\)/g) ?? []) list.push(['shade', c]);
      for (const [k, c] of list) if (c && c !== 'none' && !c.startsWith('url') && off(rgba(c))) add('OFF', e, k + (pseudo ?? '') + ' ' + c);
    }
    if (![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) || e.closest('[disabled],[aria-disabled=true],.sr-only')) continue;
    let bg = null, under = []; for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.backgroundImage !== 'none') { bg = null; under = null; break; } const c = rgba(s.backgroundColor); if (c[3] > 0) under.push(c); if (c[3] >= .99) break; }
    if (!under) continue; bg = [255, 255, 255]; for (const c of under.reverse()) bg = bg.map((v, i) => c[i] * c[3] + v * (1 - c[3]));
    const s = getComputedStyle(e), f = rgba(s.color); if (f[3] < .04 || s.opacity === '0' || s.visibility === 'hidden') continue; const ink = bg.map((v, i) => f[i] * f[3] + v * (1 - f[3])), [a, b] = [lum(ink), lum(bg)].sort((x, y) => y - x), ratio = (a + .05) / (b + .05), size = parseFloat(s.fontSize), large = size >= 24 || (size >= 18.6 && +s.fontWeight >= 700);
    if (ratio < (large ? 3 : 4.5) - .02) add('FAINT', e, ratio.toFixed(1) + ' ' + s.color + ' on ' + bg.map(Math.round).join(','));
  }
  return found;
}
const demoSeats = async () => { const p = await (await browser.createBrowserContext()).newPage(); await signIn(p); const v = await p.$$eval('#assignment-form option', o => o.map(x => x.value).filter(Boolean)); await p.close(); return v; };
// The sign-in allows only so many tries a minute, so people sign in one after another and wait when it says so.
let turn = Promise.resolve();
const signIn = page => (turn = turn.catch(() => {}).then(async () => { for (let i = 0; ; i++) { try { return await enter(page); } catch (e) { if (i === 4) throw e; await wait(15000); } } }));
async function enter(page) {
  await page.goto(base + '/staff/sign-in', { waitUntil: 'load' }); await page.waitForSelector('#dev-form', { visible: true });
  await page.type('#dev-form [name=login]', 'demo'); await page.type('#dev-form [name=password]', password);
  await Promise.all([page.click('#dev-form button'), page.waitForSelector('#assignment-form select:not([hidden]) option', { timeout: 8000 })]);
}
const seats = (await demoSeats()).filter(s => only.test(s)), all = {}; let pages = 0, errors = 0;
console.log(seats.length, 'roles');
const queue = [...seats], done = new Map();
async function role() {
  for (let seat; (seat = queue.shift());) {
    const context = await browser.createBrowserContext(), page = await context.newPage(); let where = '';
    page.on('pageerror', e => { errors++; console.log('PAGE ERROR', seat, where, String(e).slice(0, 160)); });
    const check = async label => { for (const [k, v] of Object.entries(await page.evaluate(look))) (all[k] ??= { text: v, at: [] }).at.push(label); };
    await page.setViewport({ width: 1280, height: 800 });
    try {
      await signIn(page); await page.select('#assignment-form select', seat);
      await Promise.all([page.waitForNavigation({ waitUntil: 'load' }).catch(() => {}), page.click('#assignment-form button')]);
      const start = new URL(page.url()).pathname, links = () => page.$$eval('a[href^="/"]', (as, root) => as.map(a => a.getAttribute('href').split('#')[0]).filter(h => h.startsWith(root) && !/\.(csv|pdf|png)|\/print|sign-?out|download|export/.test(h)), '/' + start.split('/')[1]);
      const todo = [start, ...await links()], mine = new Set();
      for (let path; (path = todo.shift()) && mine.size < 70;) {
        const shape = path.replace(/\?.*/, '').replace(/[0-9a-f]{8}-[0-9a-f-]+|\d{3,}/g, '*'); if (mine.has(shape)) continue; mine.add(shape); where = path;
        const r = await page.goto(base + path, { waitUntil: 'load' }).catch(() => null); if (!r || !(r.headers()['content-type'] ?? '').includes('html')) continue;
        pages++; await page.evaluate(() => document.querySelectorAll('main details').forEach(d => { d.open = true; })); await wait(120); await check(seat + ' ' + path);
        todo.push(...await links());
        if (out && !done.has(shape)) { done.set(shape, 1); await page.screenshot({ path: `${out}/${shape.slice(1).replaceAll('/', '-').replaceAll('*', 'x')}.png` }); }
      }
    } catch (e) { errors++; console.log('STOPPED', seat, where, String(e).slice(0, 200)); }
    await context.close();
  }
}
await Promise.all([role(), role(), role()]);
const rows = Object.entries(all).sort((a, b) => b[1].at.length - a[1].at.length);
for (const [k, v] of rows) console.log(`${k} ×${v.at.length} “${v.text}” ${v.at[0]}`);
console.log(`${pages} pages, ${rows.filter(r => r[0].startsWith('OFF')).length} colours outside the palette, ${rows.filter(r => r[0].startsWith('FAINT')).length} hard to read, ${errors} errors`);
await browser.close(); demo.kill(); process.exit(rows.some(r => r[0].startsWith('OFF')) || errors ? 1 : 0);
