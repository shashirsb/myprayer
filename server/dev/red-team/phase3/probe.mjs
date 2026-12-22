import { launch, as, text, wait, base, shot, fill } from './lib3.mjs';
const b = await launch(); const l = await as(b,'lakshmi');
await l.goto(base+'/temple/counter',{waitUntil:'load'}); await wait(1200);
await l.evaluate(()=>[...document.querySelectorAll('button.qp-tile')].find(x=>/Archana/.test(x.innerText)).click()); await wait(400);
console.log(await l.evaluate(()=>[...document.querySelectorAll('button')].filter(x=>x.offsetParent&&/^(\d|C|⌫)$/.test(x.innerText.trim())).map(x=>x.innerText.trim()+':'+x.className+':'+(x.dataset.key||x.getAttribute('data-digit')||''))));
for (const d of ['1','0']) { await l.evaluate(d=>[...document.querySelectorAll('button')].find(x=>x.offsetParent&&x.innerText.trim()===d).click(), d); await wait(300); console.log(d, (await text(l)).replace(/\n+/g,' | ').match(/How many people\?[^|]*\|[^|]*\|/)?.[0]); }
await shot(l,'probe-keypad'); console.log((await text(l)).replace(/\n+/g,' | ').slice(400,900));
await b.close();
