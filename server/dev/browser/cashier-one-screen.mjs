// Cashier sell screen on one screen (mockup approved 2026-12-19): sells a ticket in the focused view and checks the page never scrolls
// at each laptop size, and the Pending sales panel opens and closes. Usage: start dev/browser/eticket-preview.ts, then:
// node dev/browser/cashier-one-screen.mjs   (SIZES=1512x700,1366x650 WHO=cashier)
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const { port, sessions } = JSON.parse(readFileSync(process.env.SESSIONS ?? '/tmp/eticket-sessions.json','utf8'));
const base='http://localhost:'+port, wait=ms=>new Promise(r=>setTimeout(r,ms));
let bad=0;
const b = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless:true, args:['--no-sandbox'] });
for (const [w,h] of (process.env.SIZES ?? '1512x700,1366x650').split(',').map(s=>s.split('x').map(Number))) {
const p = await b.newPage(); await p.setViewport({width:w,height:h});
const [n,v]=sessions[process.env.WHO??'cashier'].split('='); await p.setCookie({name:n,value:v,url:base,secure:true,httpOnly:true,sameSite:'Strict'});
p.on('pageerror', e => console.log('ERR', e.message)); p.on('console', m => m.type()==='error' && console.log('CONSOLE', m.text()));
const H = async tag => { const r = await p.evaluate(()=>({H:document.documentElement.scrollHeight, inner:innerHeight})); const ok = r.H <= r.inner; if (!ok) bad++; console.log(w+'x'+h, tag.padEnd(8), 'page', r.H, 'window', r.inner, ok ? 'OK' : 'SCROLLS'); }
await p.goto(base+'/temple/counter',{waitUntil:'networkidle0'});
await p.click('.qp-tile'); await wait(200);
await p.evaluate(()=>[...document.querySelectorAll('.qp-keys button')].find(x=>x.textContent==='2').click()); await wait(200);
await H('choose'); 
await p.click('.qp-strip-tools button'); await wait(300);
await H('panel'); 
await p.keyboard.press('Escape'); await wait(200);
if (!await p.evaluate(()=>!document.querySelector('[data-sales-desk]').hasAttribute('data-tools-open'))) { bad++; console.log('panel did not close'); }
await p.click('.qp-checkout button[type=submit]'); await wait(2500);
await H('payment'); 
const sim = await p.$('[data-form=simulate-captured] button');
if (sim) { await sim.click(); await wait(3000); await H('paid');  }
await p.close();
}
await b.close(); process.exit(bad ? 1 : 0);
