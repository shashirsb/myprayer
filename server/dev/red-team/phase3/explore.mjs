import { launch, as, text, links, wait, base, shot } from './lib3.mjs';
const [who, ...paths] = process.argv.slice(2);
const b = await launch(); const p = await as(b, who);

for (const path of paths) { await p.goto(base + path, { waitUntil: 'load' }); await wait(1200); console.log('\n=== ' + path + ' -> ' + p.url()); console.log((await text(p)).slice(0, 3500)); }
await b.close();
