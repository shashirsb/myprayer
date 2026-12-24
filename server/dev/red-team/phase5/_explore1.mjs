import { launch, as, text, wait, base, logins } from './lib5.mjs';
const b = await launch(); const errs=[];
const p = await as(b, 'eo', errs); await p.goto(base + '/temple/users/' + logins.arjun, { waitUntil: 'load' }); await wait(1000);
console.log(await p.evaluate(() => [...document.querySelectorAll('input[name="roles[]"]')].map(e=>e.value+(e.checked?'*':'')+' '+(e.closest('label')?.innerText||'').trim().slice(0,50))));
console.log(await p.evaluate(() => [...document.querySelectorAll('form')].map(f=>f.getAttribute('data-form')||f.getAttribute('action'))));
await b.close();
