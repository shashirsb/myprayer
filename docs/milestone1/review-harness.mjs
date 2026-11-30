// Local-only review harness (not part of the repo). Synthetic accounts, in-memory store, stub photo evidence.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,join} from 'node:path';
import puppeteer from 'puppeteer-core';
const R='/home/claude/myprayer/';
const {makeAccess}=await import(R+'server/src/access.ts');
const {accessServer}=await import(R+'server/src/http.ts');
const {developmentAssignments}=await import(R+'server/src/roles.ts');
const now=new Date(Date.now()-1000);
const mk=(id,assignments,extra={})=>({id,personId:id,enabled:true,enrollment:'enr-'+id,assignments,...extra});
const A=(id,role,permissions,x={})=>({id,role,permissions,institution:'kabbalamma',jurisdiction:'ka-dist-test',validFrom:now,...x});
const accounts={
 deputy:mk('deputy',[A('dc','deputy-commissioner',['oversight.jurisdiction.read','government.case.review'],{institution:'ka-state-test',caseId:'case-1'})]),
 state:mk('state',[A('sr','state-oversight-reader',['oversight.state.read'],{institution:'ka-state-test'})]),
 cashier:mk('cashier',[A('c','cashier',['ticket.lookup','ticket.issue'],{station:'counter-01'})]),
 contractor:mk('contractor',[A('w','works-contractor',['work.order.read','work.order.submit'],{workOrderId:'wo-123'})]),
 tester:mk('tester',developmentAssignments('kabbalamma','ka-dist-test'),{developmentTester:true}),
};
const sessions=new Map(),attempts=new Map(),used=new Set(),audit=[],photo=new Map();
const store={account:async id=>accounts[id]??null,
 newAttempt:async a=>{attempts.set(a.key,a);return true},
 consumeAttempt:async(k,d)=>{const v=attempts.get(k);if(!v||v.expiresAt<=d||used.has(k))return null;used.add(k);return v},
 newSession:async s=>{sessions.set(s.key,s)},session:async(k,d)=>{const v=sessions.get(k);return v&&v.expiresAt>d?v:null},
 rotateSession:async(k,s)=>{sessions.delete(k);sessions.set(s.key,s);return true},deleteSession:async k=>{sessions.delete(k)},audit:async e=>{audit.push(e)}};
const providers={primary:async p=>({accountId:p,receipt:p+Math.random(),method:'password',authenticatedAt:new Date()}),
 startPhoto:async(attemptId,enrollment)=>{const id='cap-'+attemptId;photo.set(id,{attemptId,photoId:id,enrollment,liveness:true,match:true});return{id,captureUrl:'#'}},
 photoResult:async id=>photo.get(id)};
const access=makeAccess(store,providers,true);
const oversight={list:async()=>[
 {id:'t1',name:'Kabbalamma Temple',institution:'kabbalamma',jurisdiction:'ka-dist-test',stateScope:'ka-state-test',inspection:'Due',exceptions:2},
 {id:'t2',name:'Sample Temple B',institution:'t2',jurisdiction:'ka-dist-test',stateScope:'ka-state-test',inspection:'Current',exceptions:0}]};
const api=accessServer(access,'http://localhost:8081',oversight,undefined,true).listen(8081);
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.jpg':'image/jpeg'};
const site=createServer(async(q,s)=>{try{const p=q.url.split('?')[0];const f=join(R,'site',p==='/'?'index.html':p);const b=await readFile(f);s.writeHead(200,{'content-type':mime[extname(f)]??'application/octet-stream'});s.end(b)}catch{s.writeHead(404);s.end()}}).listen(8082);
async function login(who,assignment){const o=await access.startVerified(()=>providers.primary(who));const r=await access.complete(o.attempt);let s=r.session;if(assignment)s=await access.select(s,assignment);return s}
const browser=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
const report=[];
async function shoot(name,url,{who,assignment,vp,steps}={}){
 for(const [label,size] of [['desktop',{width:1440,height:900}],['mobile',{width:390,height:844,isMobile:true,deviceScaleFactor:2}]]){
  if(vp&&vp!==label)continue;
  const ctx=await browser.createBrowserContext();const page=await ctx.newPage();await page.setViewport(size);
  const fails=[];page.on('requestfailed',r=>fails.push(r.url()));page.on('response',r=>{if(r.status()>=400)fails.push(r.status()+' '+r.url())});
  if(who){const s=await login(who,assignment);await page.setCookie({name:'__Host-myp_session',value:s,url:'http://localhost:8081',path:'/',secure:true,httpOnly:true,sameSite:'Strict'})}
  await page.goto(url,{waitUntil:'load'});await new Promise(r=>setTimeout(r,800));if(steps)await steps(page);
  const imgs=await page.$$eval('img',a=>a.map(i=>({src:i.getAttribute('src'),ok:i.complete&&i.naturalWidth>0,nat:i.naturalWidth+'x'+i.naturalHeight,shown:Math.round(i.getBoundingClientRect().width)+'x'+Math.round(i.getBoundingClientRect().height),fit:getComputedStyle(i).objectFit,alt:i.alt})));
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
  const file=`shots2/${name}-${label}.png`;await page.screenshot({path:'/home/claude/harness/'+file,fullPage:false});const focus=[];for(let i=0;i<12;i++){await page.keyboard.press('Tab');focus.push(await page.evaluate(()=>{const e=document.activeElement;return e&&e!==document.body?(e.tagName+(e.id?'#'+e.id:'')+':'+(e.textContent||e.getAttribute('aria-label')||'').trim().slice(0,24)+(getComputedStyle(e).outlineStyle!=='none'?' [outline]':'')):'body'}))}
  
  
  report.push({name,label,url,images:imgs,horizontalOverflow:overflow,failedRequests:fails,tabOrder:[...new Set(focus)]});await ctx.close();}}
await shoot('01-public-landing','http://localhost:8082/');
await shoot('02-public-staff-login-wave1','http://localhost:8082/#login');
await shoot('03-staff-sign-in','http://localhost:8081/staff/sign-in');
await shoot('04-ministry-state','http://localhost:8081/ministry',{who:'state',assignment:'sr'});
await shoot('05-ministry-district-drawer','http://localhost:8081/ministry?view=districts&module=registry',{who:'deputy',assignment:'dc'});
await shoot('06-temple-cashier','http://localhost:8081/temple',{who:'cashier',assignment:'c'});
await shoot('07-temple-drawer','http://localhost:8081/temple?area=ticket',{who:'cashier',assignment:'c'});
await shoot('08-contractor','http://localhost:8081/temple',{who:'contractor',assignment:'w'});

const journeys=[];
async function journey(name,url,who,assignment,openSel,vp){
 const ctx=await browser.createBrowserContext();const page=await ctx.newPage();await page.setViewport(vp);
 const s=await login(who,assignment);await page.setCookie({name:'__Host-myp_session',value:s,url:'http://localhost:8081',path:'/',secure:true,httpOnly:true,sameSite:'Strict'});
 await page.goto(url,{waitUntil:'load'});await new Promise(r=>setTimeout(r,500));
 const href=await page.$eval(openSel,e=>e.getAttribute('href'));
 await page.focus(openSel);await page.keyboard.press('Enter');await page.waitForSelector('aside[data-drawer]');await new Promise(r=>setTimeout(r,600));
 const opened=await page.evaluate(()=>({inDrawer:!!document.activeElement.closest('aside'),tag:document.activeElement.tagName,text:document.activeElement.textContent.slice(0,20),bgInert:document.querySelector('main').inert&&document.querySelector('header').inert}));
 // tab cycle stays inside drawer
 const tabs=[];for(let i=0;i<4;i++){await page.keyboard.press('Tab');tabs.push(await page.evaluate(()=>!!document.activeElement.closest('aside')))}
 await page.screenshot({path:'/home/claude/harness/shots2/'+name+'-drawer-open-'+(vp.isMobile?'mobile':'desktop')+'.png'});
 await page.keyboard.press('Escape');await new Promise(r=>setTimeout(r,800));
 const closed=await page.evaluate(()=>({drawer:!!document.querySelector('aside[data-drawer]'),focusHref:document.activeElement.getAttribute('href'),url:location.pathname+location.search}));
 journeys.push({name,viewport:vp.isMobile?'mobile':'desktop',openedHref:href,opened,tabsStayInDrawer:tabs.every(Boolean),afterEscape:closed,focusReturned:closed.focusHref===href&&!closed.drawer});await ctx.close();}
for(const vp of [{width:1440,height:900},{width:390,height:844,isMobile:true,deviceScaleFactor:2}]){
 await journey('temple','http://localhost:8081/temple','cashier','c','a[data-opens-drawer]',vp);
 await journey('ministry-district','http://localhost:8081/ministry?view=districts','deputy','dc','a.card[data-opens-drawer]',vp);
 await journey('ministry-temple','http://localhost:8081/ministry?view=districts','deputy','dc','td a[data-opens-drawer]',vp);
}
await (await import('node:fs/promises')).writeFile('/home/claude/harness/journeys.json',JSON.stringify(journeys,null,1));
const dev=await access.startVerified(()=>providers.primary('tester'));const dc=await access.complete(dev.attempt);
report.push({name:'dev-tester-needs-explicit-role',needsAssignment:dc.needsAssignment,profileActive:(await access.profile(dc.session)).active});
await (await import('node:fs/promises')).writeFile('/home/claude/harness/report2.json',JSON.stringify(report,null,1));
await browser.close();api.close();site.close();process.exit(0);
