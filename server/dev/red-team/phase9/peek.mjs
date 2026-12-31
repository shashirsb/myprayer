import { launch, as, text, go, errs, fullText } from '/home/user/p9/server/dev/red-team/phase9/lib9.mjs';
const b = await launch(); const who = process.argv[2], path = process.argv[3];
const p = await as(b, who, errs); await go(p, path); console.log((await text(p)).slice(0, 2500));
console.log(await p.evaluate(() => [...document.querySelectorAll('form[data-form]')].map(f => f.getAttribute('data-form')).join(',')));
console.log(await p.evaluate(() => [...document.querySelectorAll('[data-ma-ask]')].map(f => f.getAttribute('data-ma-ask')).join(',')));
console.log(await p.evaluate(() => [...document.querySelectorAll("a[href]")].map(a => a.getAttribute("href")).filter(h => /heritage/.test(h) && !/^\/temple\/heritage(\/(new|register|valuation|rituals|inspections|insurance|incidents|history|notifications|gifts))?$/.test(h)).slice(0, 10).join(" ")));
await b.close(); process.exit(0);
