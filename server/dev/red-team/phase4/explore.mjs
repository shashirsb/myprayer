import { launch, as, text, wait, base, shot } from './lib4.mjs';
const who = process.argv[2] ?? 'arjun'; const paths = process.argv.slice(3);
const b = await launch(); const p = await as(b, who, []);
for (const path of (paths.length ? paths : ['/temple'])) {
  await p.goto(base + path, { waitUntil: 'load' }); await wait(900);
  console.log('=====', who, path, p.url().replace(base, ''));
  console.log((await text(p)).replace(/\n{2,}/g, '\n').slice(0, 1800));
  console.log('LINKS', JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('nav a[href], a[data-opens-drawer]')].map(a => a.getAttribute('href') + '|' + a.innerText.trim().slice(0, 30)).slice(0, 40))));
  await shot(p, 'x-' + who + path.replace(/\W+/g, '-'));
}
await b.close();
