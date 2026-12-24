import { launch, as, wait, base } from '/home/user/myprayer/server/dev/red-team/phase4/lib4.mjs';
const b = await launch(); const p = await as(b, process.argv[2], []);
for (const path of process.argv.slice(3)) { await p.goto(base + path, { waitUntil: 'load' }); await wait(1000); console.log('=====', path, '->', p.url().replace(base,'')); console.log((await p.evaluate(() => document.querySelector('main')?.innerText ?? document.body.innerText)).slice(0, 2500)); console.log(JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('form,[data-form],a[href*=hundi]')].map(f => f.tagName + ':' + (f.getAttribute('data-form') ?? f.getAttribute('href'))).slice(0,30)))); }
await b.close();
