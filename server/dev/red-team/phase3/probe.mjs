import { launch, as, text, wait, base } from './lib3.mjs';
const b = await launch(); const day = new Date(Date.now()+5.5*3600e3).toISOString().slice(0,10);
const eo = await as(b,'eo');
await eo.goto(base+`/temple/reports/register?report=summary&module=eticket&from=${day}&to=${day}`,{waitUntil:'load'}); await wait(1200);
const r = await eo.evaluate(()=>{ const s=document.querySelector('[data-report-sheet],.report-sheet,[data-sheet]')||[...document.querySelectorAll('*')].find(e=>/Prepared by/.test(e.textContent||'')&&e.children.length<40); return s? {tag:s.tagName+'.'+s.className, text:s.textContent.replace(/\s+/g,' ').slice(0,900), kn:(s.textContent.match(/[\u0C80-\u0CFF]/g)||[]).length}:null; });
console.log(JSON.stringify(r)); 
await b.close();
