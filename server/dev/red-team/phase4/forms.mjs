import { launch, as, wait, base } from './lib4.mjs';
const who = process.argv[2]; const b = await launch(); const p = await as(b, who, []);
for (const path of process.argv.slice(3)) {
  await p.goto(base + path, { waitUntil: 'load' }); await wait(1000);
  console.log('=====', path, '->', p.url().replace(base, ''));
  console.log(JSON.stringify(await p.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.getAttribute('data-form') + ' {' + [...f.querySelectorAll('input,select,textarea')].filter(i => i.type !== 'hidden').map(i => i.name + (i.required ? '*' : '') + (i.tagName === 'SELECT' ? '[' + [...i.options].map(o => o.value).join(',') + ']' : '')).join(', ') + '}'), null, 0)));
}
await b.close();
