import { launch, as, go, errs } from '/home/user/p9/server/dev/red-team/phase9/lib9.mjs';
const b = await launch(); const p = await as(b, 'eo', errs); await go(p, '/temple/users/new');
console.log(await p.evaluate(() => [...document.querySelectorAll('form[data-form=user-add] input,form[data-form=user-add] select,form[data-form=user-add] textarea')].map(e => e.name).filter(n => /order|ref\.appointed|ref\.finance/.test(n)).join(' ')));
await b.close(); process.exit(0);
