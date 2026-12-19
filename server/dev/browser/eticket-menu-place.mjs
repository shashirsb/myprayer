// Clicks every e-ticket link in the side menu and checks the chosen row stays at the same height after the page and its job list load
// (assets/staff/menu.js + work.js; regression of b189dbf in 40d201d, 2026-12-19). The cashier's sale page has no side panel by design.
// Usage: start dev/browser/eticket-preview.ts (writes the sessions file), then: node dev/browser/eticket-menu-place.mjs [admin,officer,cashier]
import { readFileSync } from 'node:fs';
import puppeteer from 'puppeteer-core';
const { port, sessions } = JSON.parse(readFileSync(process.env.SESSIONS ?? '/tmp/eticket-sessions.json','utf8'));
const base='http://localhost:'+port, wait=ms=>new Promise(r=>setTimeout(r,ms));
const b = await puppeteer.launch({ executablePath: process.env.CHROME_BIN ?? '/usr/bin/google-chrome', headless:true, args:['--no-sandbox'] });
let bad=0;
for (const who of (process.argv[2]??'admin,officer,cashier').split(',')) {
  const focused = who === 'cashier' ? ['/temple/counter'] : [];
  const p = await b.newPage(); await p.setViewport({width:1280,height:700});
  const [n,v]=sessions[who].split('='); await p.setCookie({name:n,value:v,url:base,secure:true,httpOnly:true,sameSite:'Strict'});
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto(base+'/temple',{waitUntil:'networkidle0'});
  const links = await p.$$eval('#sidebar .nav-group ul a', as => [...new Set(as.map(a=>a.getAttribute('href')).filter(h=>/^\/temple\/(catalogue|slots|counter|counters|reprints|gate|refunds|policies|settings|finance)/.test(h)))]);
  for (const href of links.filter(h => !focused.includes(h))) {
    await p.evaluate(h => { const a=[...document.querySelectorAll('#sidebar .nav-group ul a')].find(x=>x.getAttribute('href')===h); const d=a.closest('details'); if(d) d.open=true; a.scrollIntoView({block:'center',behavior:'instant'}); }, href);
    await wait(400);
    const before = await p.evaluate(h => Math.round([...document.querySelectorAll('#sidebar .nav-group ul a')].find(x=>x.getAttribute('href')===h).getBoundingClientRect().top), href);
    await Promise.all([p.waitForNavigation({waitUntil:'networkidle0'}).catch(()=>{}), p.evaluate(h=>[...document.querySelectorAll('#sidebar .nav-group ul a')].find(x=>x.getAttribute('href')===h).click(), href)]);
    await wait(1200);
    const after = await p.evaluate(h => { const a=[...document.querySelectorAll('#sidebar .nav-group ul a')].find(x=>x.getAttribute('href')===h); return { y: a && Math.round(a.getBoundingClientRect().top), top: Math.round(document.querySelector('#sidebar').scrollTop), q: !!document.querySelector('#sidebar [data-work-queue]') }; }, href);
    const ok = after.y != null && Math.abs(after.y - before) <= 1; if (!ok) bad++;
    console.log(who.padEnd(8), href.padEnd(28), 'row', before, '->', after.y, 'menu scroll', after.top, 'jobs', after.q, ok?'OK':'MOVED');
  }
  await p.close();
}
await b.close(); process.exit(bad?1:0);
