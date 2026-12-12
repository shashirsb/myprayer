// Run from server with node dev/render-ui-preview.mjs. Only synthetic, read-only HTML is exported.
import {hospitalityWorld} from '../test/hospitality-world.ts';
import {preview} from './ui-preview.mjs';
import {staffImage} from '../src/temple.ts';
import {readFile,writeFile} from 'node:fs/promises';
const {demo,request,officer,reviewer,drawerUrl,signIn}=await preview();
const ministry=await signIn('jurisdiction-reviewer@state@dist-1');
const pages=[],images=new Map(),records={};
async function add(label,path,session,role,read=request){
 if(pages.some(page=>page.path===path && page.role===role)) return;
 const html=(await read(path,session)).text;
 const title=html.match(/<aside data-drawer[^>]*>[\s\S]*?<h2[^>]*>([^<]+)/)?.[1] || html.match(/<title>(.*?) · /)?.[1];
 if(!label) label=role+' · '+(title||path);
 for(const [,id] of html.matchAll(/href="#([\w-]+)"/g)) {
   if(!html.includes('id="'+id+'"'))throw new Error('Missing target '+id+' in '+path);
 }
 if(role==='Public'){
   for(const [,target] of html.matchAll(/data-result-target="\[(data-[a-z-]+)\]"/g)){
     if(!html.includes('<div '+target+' ') || html.includes(' data-result="'))throw Error('Invalid result container on '+path);
   }
 }
 const sidebar=html.match(/<nav class="sidebar"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
 if(sidebar && (sidebar.match(/aria-current="page"/g)??[]).length!==1)throw Error('Expected one active link on '+role+' '+path);
 const body=html.match(/<body([^>]*)>([\s\S]*?)<\/body>/);
 if(!body || (role!=='login' && !html.includes('<main')))throw new Error(label);
 let markup=body[2].replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replaceAll(/src="\/staff\/art\/([^"]+)"/g,'data-art-src="$1"').replaceAll(/<form\b[^>]*>/g,tag=>tag.replace(/action="[^"]*"/g,'')).replaceAll('type="password"','type="password" disabled');
 for(const [,name] of markup.matchAll(/data-art-src="([^"]+)"/g))if(!images.has(name)){
 const img=await staffImage(name);if(img)images.set(name,'data:'+img.type+';base64,'+img.body.toString('base64'));
 }
 const commands=JSON.parse(html.match(/<script type="application\/json" id="app-commands">([\s\S]*?)<\/script>/)?.[1]??'[]');
 if(sidebar&&!commands.length)throw Error('Missing search destinations for '+path);
 pages.push({label,path,role,markup,commands,lang:html.match(/<html lang="([^"]+)"/)?.[1]||'en',cls:body[1].match(/class="([^"]+)"/)?.[1]||(role==='Public'?'public-preview':'app')});
 console.log(label,markup.length);
}
const cashier=await signIn('cashier@temple-a');
for(const [role,session,home] of [['Officer',officer,'/temple'],['Approver',reviewer,'/temple'],['Cashier',cashier,'/temple'],['Ministry',ministry,'/ministry']]){
 await add(role+' · Overview',home,session,role);
 const nav=pages.at(-1).markup.match(/<nav class="sidebar"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
 if(!nav) throw new Error('Missing navigation for '+role);
 if(role==='Ministry') {
   await add('Ministry · Inspections due','/ministry/districts?status=due',session,role);
   await add('Ministry · Temples with exceptions','/ministry/districts?status=exceptions',session,role);
 }
 if(role==='Officer'||role==='Approver') await add(role+' · Lotus Archana',drawerUrl,session,role);
 if(role==='Officer') {
   await add(role+' · Booking slots',drawerUrl+'/slots',session,role);
   await add(role+' · Grievances (ಕನ್ನಡ)','/temple/grievances?lang=kn',session,role);
 }
 for(const [,path] of nav.matchAll(/href="(\/(?:temple|ministry)[^"]*)"/g)){
   await add('',path.replaceAll('&amp;','&'),session,role);
 }
 // Collect the same role-specific row details from the isolated demo; no live data or POST handlers.
 const entries=records[role]={};
 // Visit newly added full pages too, since their tables can link to further details.
 for(const page of pages){
   if(page.role!==role)continue;
   for(const [,rows] of page.markup.matchAll(/<tbody[^>]*>([\s\S]*?)<\/tbody>/g)){
     for(const [tag] of rows.matchAll(/<a [^>]*data-opens-drawer[^>]*>/g)){
       const path=tag.match(/href="(\/(?:temple|ministry)\/[^"]+)"/)?.[1]?.replaceAll('&amp;','&');
       if(!path || entries[path] || pages.some(p=>p.role===role && p.path===path))continue;
       const html=(await request(path,session)).text;
       const aside=html.match(/<aside data-drawer([^>]*)>([\s\S]*?)<\/aside>/);
       if(!aside){
         // Some record routes intentionally return a full workspace page.
         await add('',path,session,role,async()=>({text:html}));
         continue;
       }
       const markup=aside[2].replace(/<script\b[^>]*>[\s\S]*?<\/script>/g,'').replace(/<form\b[^>]*>/g,'<form autocomplete="off">');
       entries[path]={size:aside[1].match(/data-size="([^"]+)"/)?.[1],markup};
     }
   }
 }
 console.log(role,'record previews',Object.keys(entries).length);
}
const base='/temples/'+encodeURIComponent(demo.registryStore.temples.get('syn-temple-a').registryCode);
for(const [label,slug] of [['Tickets','tickets'],['Grievances (ಕನ್ನಡ)','grievances'],['Grievances (English)','grievances?lang=en'],['Stays','stays'],['Giving','giving'],['Amenities','amenity-booking'],['Ticket queue','queue?area=tickets'],['Amenity queue','queue?area=amenities']]){
 const path=base+'/'+slug;
 await add('Public · '+label,path,'','Public');
 if(slug==='grievances')pages.at(-1).path+='?lang=kn';
 if(slug==='tickets'){
   const today=pages.at(-1).markup.match(/aria-current="date"><time datetime="([^"]+)"/)[1];
   pages.at(-1).alias=path;
   pages.at(-1).path+='?date='+today;
   for(const [,date] of pages.at(-1).markup.matchAll(/href="\?date=([0-9-]+)"/g)){
     await add('Public · Tickets · '+date,path+'?date='+date,'','Public');
   }
 }
}
// The default demo leaves hospitality closed. Exercise its active state in an isolated synthetic temple.
const stay=await hospitalityWorld({activate:{accommodation:['a'],prasada:['a']}});
await stay.rooms('a');
await stay.kitchenSetup('a');
await add('Public · Rooms and prasada · Available','/temples/'+encodeURIComponent(stay.code('a'))+'/stays?from='+stay.today,'','Public',stay.h.request);
for(const page of pages.filter(p=>p.role==='Public')){
 const menu=page.markup.match(/<nav class="service-nav"[^>]*>([\s\S]*?)<\/nav>/)?.[1];
 if(!menu && !page.path.includes('/queue?'))throw Error('Missing service menu '+page.path);
 if(menu && ((menu.match(/aria-current="page"/g)??[]).length!==1 || (menu.match(/<a href=/g)??[]).length!==4))throw Error('Incorrect menu '+page.path);
 for(const [,target] of page.markup.matchAll(/href="(\/temples\/[^"]+)"/g)){
   if(!pages.some(p=>p.path===target||p.alias===target))throw Error('Missing public link '+target);
 }
}
await add('Sign-in · Layout only','/staff/sign-in','','login');
// Include only the local calculation, keeping all network and submission handlers out of the preview.
const devotee=await readFile('assets/public/devotee.js','utf8');
const estimate=devotee.match(/function ticketEstimate\(root\) \{[\s\S]*?\n\}/)[0];
const fields=devotee.match(/function serviceFields\(root\) \{[\s\S]*?\n\}/)[0];
// Reuse the live search UI with the current synthetic role's destinations. Omit storage and global handlers.
const paletteSource=await readFile('assets/staff/palette.js','utf8');
const searchUI=paletteSource.slice(paletteSource.indexOf('const icons ='),paletteSource.indexOf('// Remember only')) +
  paletteSource.slice(paletteSource.indexOf('// ---- Fuzzy'),paletteSource.indexOf("document.addEventListener('click'"));
if(!searchUI.includes('function openPalette('))throw Error('Missing search implementation');
// Check each role's menu against the generated preview and the same matcher used by the dialog.
const matchPages=new Function('document',searchUI+';return routes=>items(routes,[]).filter(i=>i.href).map(item=>[item,searchResults(items(routes,[]),item.label,"Pages")]);')({querySelectorAll:()=>[]});
const menus=new Set();
for(const page of pages.filter(p=>p.commands.length)){
 const key=page.role+JSON.stringify(page.commands);
 if(menus.has(key))continue;
 menus.add(key);
 for(const [item,hits] of matchPages(page.commands)){
   if(!hits.some(hit=>hit.item.href===item.href))throw Error('Missing search result '+item.href);
   if(item.href!=='/staff/sign-in?manage' && !pages.some(p=>p.role===page.role&&p.path===item.href))throw Error('Missing preview destination '+item.href);
 }
}
const drawerSource=await readFile('assets/staff/drawer.js','utf8');
const drawerUI=drawerSource.slice(drawerSource.indexOf('function recordLinks('),drawerSource.indexOf('function siblings('))+
  drawerSource.slice(drawerSource.indexOf('function sizeFor('),drawerSource.indexOf('const skeleton ='));
const tableUI=paletteSource.slice(paletteSource.indexOf('function tableParam('),paletteSource.indexOf('function saveTableParam('))+
  paletteSource.slice(paletteSource.indexOf('const cellValue ='),paletteSource.indexOf('// ---- Empty states:'));
const publicCSS=(await readFile('assets/public/grievance.css','utf8')+await readFile('assets/public/devotee.css','utf8')).replaceAll(/@import[^;]+;/g,'');
const tokens=await readFile('assets/staff/tokens.css','utf8');
let css=await readFile('assets/staff/app.css','utf8');
for(const [,name] of css.matchAll(/url\(['"]?\/staff\/art\/([a-z0-9-]+)['"]?\)/g)){
 const img=await staffImage(name);if(img)css=css.replaceAll('/staff/art/'+name,'data:'+img.type+';base64,'+img.body.toString('base64'));
}
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'"><title>MyPrayer · Local preview</title><style>${tokens}</style><style id="staffStyle">${css}</style><style id="publicStyle" media="not all">${publicCSS}</style><style>
#previewTools{width:min(490px,94vw);border:1px solid var(--line);box-shadow:var(--shadow-2);padding:16px;border-radius:10px;background:white;color:var(--ink)}
#previewTools::backdrop{background:#10182840}
#previewTools select,#previewTools input{font:inherit;padding:6px;width:100%;margin:12px 0}
#previewTools button{min-height:28px;padding:4px 10px;float:right}
#previewMessage{display:block;font-size:12px;color:var(--ink-2)}
#previewBack{position:fixed;right:10px;bottom:10px;z-index:500}
body.app #previewBack{display:block}
@media(max-width:699px){body.app #previewBack{display:block}}
</style></head><body class="app"><dialog id="previewTools"><button id="dismiss">Close</button><strong>MyPrayer preview</strong><input type="search" id="lookup" aria-label="Filter screens" placeholder="Search by screen or role"><select size="10" aria-label="Preview screen" id="screens">${pages.map((p,i)=>'<option value="'+i+'">'+p.label+'</option>').join('')}</select><span id="previewMessage">Read-only · Synthetic data</span></dialog><button id="previewBack">Screens</button><div id="screen" style="display:contents">${pages[0].markup.replaceAll(/data-art-src="([^"]+)"/g,(_,name)=>'src="'+images.get(name)+'"').replace('data-export-tariffs hidden','data-export-tariffs')}</div><script>
const pages=${JSON.stringify(pages).replaceAll('<','\\u003c')};
const art=${JSON.stringify(Object.fromEntries(images))};
${searchUI}
${tableUI}
${drawerUI}
${drawerSource.slice(drawerSource.indexOf('function changed('),drawerSource.indexOf('// Track edit revisions'))}
watchForms(()=>{});
${drawerSource.slice(drawerSource.indexOf('let fieldNoteId'),drawerSource.indexOf('function revealFormError('))}
${drawerSource.slice(drawerSource.indexOf('function railPosition('),drawerSource.indexOf('function syncMenu('))}
const records=${JSON.stringify(records).replaceAll('<','\\u003c')};
let previewDrawer=null;
function showRecord(link){
 const data=records[pages[picker.value].role];
 const entry=data?.[link.getAttribute('href')];
 if(!entry)return false;
 const list=recordLinks(link).filter(a=>data[a.getAttribute('href')]);
 const move=delta=>{
   const index=list.indexOf(link);
   if(index>=0 && list[index+delta])showRecord(list[index+delta]);
 };
 const panel=previewDrawer??document.createElement('dialog');
 if(!previewDrawer){
   panel.className='drawer';
   document.body.append(panel);
   previewDrawer=panel;
 }
 view.querySelectorAll('[data-row-current]').forEach(row=>row.removeAttribute('data-row-current'));
 link.closest('tr')?.setAttribute('data-row-current','');
 panel.innerHTML='<div class="drawer-layer"><div class="drawer-scroll">'+entry.markup+'</div></div>';
 panel.dataset.size=sizeFor(entry,panel);
 panel.querySelectorAll('form').forEach(form=>{
   form.onsubmit=e=>e.preventDefault();
   form.querySelectorAll('input,textarea,select,button').forEach(el=>el.disabled=true);
 });
 recordControls(panel,list,link.href,move);
 const heading=panel.querySelector('h2');
 panel.setAttribute('aria-label',heading?.textContent||'Record');
 const close=()=>{
   panel.close();panel.remove();previewDrawer=null;
   link.closest('tr')?.removeAttribute('data-row-current');
   link.focus();
 };
 panel.oncancel=e=>{e.preventDefault();close()};
 panel.onclick=e=>{
   e.stopPropagation();
   const target=e.target.closest('button,a');
   if(target?.closest('.record-nav'))return;
   if(target)e.preventDefault();
   if(e.target===panel || target?.matches('[data-drawer-back],[data-drawer-close]'))close();
 };
 panel.onkeydown=e=>{
   if(e.metaKey||e.ctrlKey||e.altKey)return;
   if(e.key==='j'||e.key==='k'){e.preventDefault();move(e.key==='j'?1:-1)}
 };
 if(!panel.open)panel.showModal();
 if(heading){heading.tabIndex=-1;heading.focus()}
 return true;
}
function previewSearch(){
 const page=pages[picker.value];
 if(!page?.commands.length || tools.open) return false;
 const entries=items(page.commands,[]).filter(item=>item.kind!=='key');
 openPalette('',entries,path=>{
   if(path==='/staff/sign-in?manage'){tools.showModal();lookup.focus();return}
   const next=pages.findIndex(p=>p.path===path&&p.role===page.role);
   if(next>=0)show(next);
   else {msg.textContent='This destination needs the live app.';tools.showModal();lookup.focus()}
 });
 return true;
}
const picker=document.querySelector('#screens'), view=document.querySelector('#screen'), msg=document.querySelector('#previewMessage');
const tools=document.querySelector('#previewTools'), lookup=document.querySelector('#lookup');
function filterScreens(){
 const query=lookup.value.toLowerCase().trim().split(/\\s+/);
 for(const option of picker.options)option.hidden=!query.every(word=>option.text.toLowerCase().includes(word));
}
lookup.oninput=filterScreens;
lookup.onkeydown=e=>{
 if(e.key==='Enter'){
   e.preventDefault();
   const first=Array.from(picker.options).find(o=>!o.hidden);
   if(first)show(+first.value);
 }
};
const money=paise=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(paise/100);
${estimate}
${fields}
let collapsed=false;
function syncNavigation(){
 const pane=view.querySelector('#sidebar');
 if(!pane)return;
 const mobile=innerWidth<960, rail=!mobile && collapsed;
 if(!mobile)document.body.classList.remove('nav-open');
 const open=document.body.classList.contains('nav-open');
 document.body.classList.toggle('nav-collapsed',rail);
 pane.inert=mobile&&!open;
 mobileMenu(pane,open,()=>{
   document.body.classList.remove('nav-open');
   syncNavigation();
   view.querySelector('[data-menu-button]').focus();
 });
 view.querySelector('[data-menu-button]').setAttribute('aria-expanded',String(mobile?open:!rail));
 view.querySelector('[data-scrim]').hidden=!open;
 for(const group of pane.querySelectorAll('details.nav-group')){
   if(rail && !group.dataset.rail){group.dataset.rail=String(group.open);group.open=true}
   if(!rail && group.dataset.rail){group.open=group.dataset.rail==='true';delete group.dataset.rail}
 }
 const link=pane.querySelector('[aria-current=page]');
 const current=rail?(link?.closest('.nav-group')?.querySelector('summary')??link):link;
 if(!mobile && current && (current.getBoundingClientRect().bottom>pane.getBoundingClientRect().bottom || current.getBoundingClientRect().top<pane.getBoundingClientRect().top))
   pane.scrollTop+=current.getBoundingClientRect().top-pane.getBoundingClientRect().top-pane.clientHeight/2;
}
window.addEventListener('resize',syncNavigation);
function show(i){
 if(document.body.classList.contains('nav-open'))view.querySelector('[data-nav-close]')?.click();
 tools.close();lookup.value="";filterScreens();
 const page=pages[i];picker.value=i;
 document.querySelector('#staffStyle').media=page.role==='Public'?'not all':'all';
 document.querySelector('#publicStyle').media=page.role==='Public'?'all':'not all';
 document.documentElement.lang=page.lang;
 document.body.className=page.cls;view.innerHTML=page.markup;
 syncNavigation();
 const tickets=view.querySelector('.ticket-page');
 if(tickets)ticketEstimate(tickets);
 const services=view.querySelector('.service-page');
 if(services)serviceFields(services);
 view.querySelectorAll('[data-art-src]').forEach(el=>{if(art[el.dataset.artSrc])el.src=art[el.dataset.artSrc]});
 if(page.commands.length)enhanceTables(new URLSearchParams(),()=>{});
 view.querySelectorAll('form').forEach(form=>{form.onsubmit=e=>e.preventDefault();form.autocomplete='off'});
 const filter=view.querySelector('.overview input[type=search][name=q]');
 if(filter){
   const results=view.querySelectorAll('.overview-module,.ministry-directory a,.cards .card');
   filter.oninput=()=>{
     const terms=filter.value.toLowerCase().trim().split(/\\s+/);
     let hits=0;
     for(const link of results){
       const hit=terms.every(term=>link.textContent.toLowerCase().includes(term));
       link.style.display=hit?'':'none';
       if(hit) hits++;
     }
     for(const list of view.querySelectorAll('.overview-grid,.ministry-directory,.cards')){
       const group=list.matches('.overview-grid')?list.parentElement:list;
       group.style.display=Array.from(list.children).some(el=>el.style.display!=='none')?'':'none';
     }
     const title=filter.closest('.section-head').querySelector('h2');
     title.textContent=(page.role==='Ministry'?'Oversight modules':'Modules')+' ('+hits+')';
   };
 }
 if(page.role==='login')view.querySelectorAll('input,button').forEach(el=>el.disabled=true);
 const exp=view.querySelector('[data-export-tariffs]');if(exp)exp.hidden=false;
 if(navigator.platform.includes('Mac'))view.querySelectorAll('[data-mod-key]').forEach(el=>el.textContent='⌘K');
 msg.textContent='Read-only · Synthetic data';window.scrollTo(0,0);
}
view.addEventListener('change',event=>{
 const select=event.target;
 if(!select.matches('[data-form="hold-create"] select[name=quantity]'))return;
 const total=select.form.querySelector('[data-unit-minor]');
 total.value=new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(Number(total.dataset.unitMinor)*Number(select.value)/100);
});
picker.onchange=()=>show(+picker.value);
picker.onkeydown=e=>{if(e.key==='Enter' && picker.value){e.preventDefault();show(+picker.value)}};
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented)return;
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();if(previewDrawer||palette||previewSearch())return;if(!tools.open)tools.showModal();lookup.focus()}
});
document.addEventListener('click',e=>{
 if(e.target.closest('.nav-collapsed #sidebar summary')){e.preventDefault();return}
 const control=e.target.closest('a,button,[data-scrim]'); if(!control)return;
 if(control.matches('[data-nav-close]')||control.closest('dialog.palette,dialog.drawer'))return;
 if(control.matches('[data-opens-drawer]')&&showRecord(control)){e.preventDefault();return}
 if(control.matches('[data-palette-open]')){e.preventDefault();previewSearch();return}
 if(control.matches('.record-toggle,.clear-table-filter,button.sort'))return;
 if(control.id==='dismiss'){tools.close();return}
 if(control.matches('a[href^="#"]') || control.matches('.pending-link'))return;
 if(control.matches('[data-menu-button],[data-scrim]')){
 if(innerWidth<960){if(document.body.classList.contains('nav-open')){view.querySelector('[data-nav-close]').click();return}document.body.classList.add('nav-open')}else collapsed=!collapsed;
 syncNavigation();return}
 if(control.type==='submit' && control.form?.matches('[data-drawer-form]')){
   e.preventDefault();
   if(!control.form.reportValidity())return;
   msg.textContent='The fields pass browser validation. Saving requires the live app.';
   tools.showModal();lookup.focus();return;
 }
 if(control.type==='reset'||control.closest('#previewTools')||control.closest('.overview form[role=search]'))return;
 e.preventDefault();
 let path=control.getAttribute('href');
 if(path?.startsWith('?date='))path=pages[picker.value].path.split('?')[0]+path;
 const role=path?.startsWith('/temples/')?'Public':pages[picker.value].role;
 const next=pages.findIndex(p=>(p.path===path||p.alias===path)&&p.role===role);
 if(next>=0){show(next);return}
 msg.textContent=path==='/staff/sign-in?manage'||control.id==='previewBack'||control.matches('[data-palette-open]')?'Read-only · Choose a screen to preview.':'This action needs the live app. Choose another screen to preview.';
 tools.showModal();lookup.focus();
});
show(0);
</script></body></html>`;
if(html.includes(demo.password)||html.includes('__Host-myp_session='))throw Error('Unexpected session data');
new Function(html.split('<script>').pop().split('</script>')[0]);
await writeFile('../MyPrayer-Preview.html',html);
console.log(pages.length,images.size,html.length)
