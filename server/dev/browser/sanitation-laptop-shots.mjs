// Read-only pictures of the Cleanliness and sanitation (module 12) pages on the laptop (https://localhost:9443) for each person.
// Signs in with the laptop's test sign-in (the password file lives inside the laptop's staff container), changes nothing, and writes PNGs plus crawl notes.
// Usage: NODE_EXTRA_CA_CERTS=~/.myprayer-laptop-batches-1-11/tls/localhost.pem OUT=dir node dev/browser/sanitation-laptop-shots.mjs "login[@@assignment]" ...
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const puppeteer = createRequire(process.env.PUPPETEER_FROM ?? '/Users/shashi/claude/myprayer-approvals/server/package.json')('puppeteer-core');
const o = 'https://localhost:9443', out = process.env.OUT ?? '/tmp/sanitation-laptop';
mkdirSync(out, { recursive: true });
const mine = /^\/(temple\/sanitation|ministry\/sanitation)(\/|$|\?)/;
async function login(who, assignment) {
  const r = await fetch(o + '/v1/dev/sign-in', { method: 'POST', headers: { origin: o, 'content-type': 'application/json' }, body: JSON.stringify({ login: who }) });
  if (r.status !== 200) return null;
  let c = r.headers.getSetCookie().map(x => x.split(';')[0]).find(x => x.startsWith('__Host-myp_session='));
  if (assignment) { const a = await fetch(o + '/v1/assignment', { method: 'POST', headers: { origin: o, cookie: c, 'content-type': 'application/json' }, body: JSON.stringify({ assignment }) });
    c = a.headers.getSetCookie().map(x => x.split(';')[0]).find(x => x.startsWith('__Host-myp_session=')) ?? c; }
  return c;
}
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true,
  args: ['--ignore-certificate-errors-spki-list=/Q8hmFADIEilv6cx9Bv7S4A0Y+VKufLbz4vc2Vfv6nA='] });
const notes = [];
for (const spec of process.argv.slice(2)) {
  const [who, asg] = spec.split('@@');
  const c = await login(who, asg); if (!c) { notes.push(`${who}: cannot sign in`); continue; }
  const [n, ...v] = c.split('=');
  const seen = new Set(), queue = ['/temple/sanitation', '/temple/sanitation/decisions', '/temple/sanitation/rounds', '/temple/sanitation/actions', '/temple/sanitation/areas', '/temple/sanitation/checklists', '/temple/sanitation/schedule', '/temple/sanitation/contracts', '/temple/sanitation/stock', '/temple/sanitation/notifications', '/temple/sanitation/report', '/temple/sanitation/areas/new', '/ministry/sanitation', '/ministry/sanitation/rules?jurisdiction=syn-dist-1'];
  while (queue.length && seen.size < 40) {
    const p = queue.shift().split('#')[0]; if (seen.has(p)) continue; seen.add(p);
    const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 800 });
    await page.setCookie({ name: n, value: v.join('='), url: o, secure: true, httpOnly: true, sameSite: 'Strict' });
    page.on('pageerror', e => notes.push(`${who} ${p}: page error ${e.message}`));
    const r = await page.goto(o + p, { waitUntil: 'networkidle0' });
    const status = r.status();
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
    if (wide) notes.push(`${who} ${p}: wider than the screen`);
    if (status === 200) {
      for (const h of await page.$$eval('a[href^="/"]', as => as.map(a => a.getAttribute('href')))) if (mine.test(h.replaceAll('&amp;', '&')) && !/[?&]from=/.test(h)) queue.push(h);
      await page.screenshot({ path: `${out}/${who.replace('syn-', '')}${p.replace(/[^a-z0-9]+/gi, '_')}.png`, fullPage: true });
    } else notes.push(`${who} ${p}: status ${status}`);
    await page.close();
  }
}
await browser.close();
writeFileSync(out + '/shots-notes.txt', notes.join('\n') + '\n');
console.log(notes.join('\n'));
