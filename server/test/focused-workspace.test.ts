import test from 'node:test';
import assert from 'node:assert/strict';
import { hospitalityWorld } from './hospitality-world.ts';
import { buildRoster } from '../dev/roster.ts';
import { demoLogin } from '../dev/demo.ts';
import { allRoles, assignmentWorkspace } from '../src/roles.ts';
import { staffImage } from '../src/temple.ts';
import { shell } from '../src/layout.ts';

const links = (html:string) => [...html.matchAll(/<a href="([^"]+)"/g)].map(m=>m[1].replaceAll('&amp;','&'));
const tasks = (html:string)=>html.match(/<div id="task-menu">([\s\S]*?)<\/div>/)?.[1] ?? '';

test('each role can use focused mode across its authorized module pages',async t=>{
  const { h }=await hospitalityWorld({activate:{accommodation:['a'],prasada:['a'],rituals:['a'],sanitation:['a'],
    governance:['a'],festivals:['a'],amenities:['a'],heritage:['a'],estate:['a'],oversight:['a'],tenders:['a'],
    mantapa:['a'],publications:['a'],education:['a'],goshala:['a'],scholarships:['a'],affiliates:['a']}});
  await h.enable('syn-temple-a','active',['darshan','seva']);
  const roles=new Set<string>(), paths=new Set<string>(), errors:string[]=[];
  let count=0;
  for(const assignment of buildRoster().superUser.assignments){
    if(roles.has(assignment.role)) continue;
    roles.add(assignment.role);
    h.advance(61000);
    const cookie=await h.signIn(demoLogin,assignment.id);
    const root='/'+assignmentWorkspace(assignment.role);
    const services=await h.request(root+'?desk=services',cookie);
    const sidebar=services.text.match(/<nav class="sidebar"[^]*?<\/nav>/)?.[0] ?? '';
    assert.ok(sidebar,assignment.role);
    const urls=new Set([root,root+'?desk=tasks',root+'?desk=services',root+'?desk=guides',...links(sidebar)]);
    for(const url of urls){
      if(!/^\/(temple|ministry|audit)\b/.test(url)) continue;
      const result=await h.request(url,cookie);
      const label=assignment.role+' '+url;
      if(result.status!==200) {errors.push(label+' '+result.status);continue;}
      const html=result.text;
      if(!html.includes('cashier-home') && (html.match(/data-toggle-(?:task|sales)\b/g)??[]).length!==1) errors.push(label+' layout');
      for(const href of links(tasks(html))) if(!urls.has(href)) errors.push(label+' unexpected shortcut '+href);
      if(!html.includes('approval-bell')||!html.includes('sign-in?signout'))errors.push(label+' missing account controls');
      if (!html.includes('popovertarget="assignment-card"') || !html.includes('id="assignment-card" popover')) errors.push(label+' assignment');
      const shortcuts = tasks(html).split('class="task-destinations"')[1];
      if (shortcuts && links(shortcuts).length !== (shortcuts.match(/<img /g) ?? []).length) errors.push(label+' illustrations');
      paths.add(url);count++;
    }
  }
  t.diagnostic(roles.size+' roles, '+paths.size+' destinations, '+count+' authorized page checks');
  assert.deepEqual(roles,new Set(allRoles()));
  assert.ok(paths.size>60);
  assert.deepEqual(errors,[]);
});

test('focused shortcuts keep the selected temple and only the current module’s granted actions',()=>{
  const render=(current:string)=>shell({title:'Review',current,main:'<h1>Review</h1>',context:{workspace:'ministry',
    workspaceLabel:'Ministry',role:'Reviewer',place:'District'},nav:[
    {id:'governance',label:'Cases & orders',icon:'case',links:[{href:'/ministry?manage=abc&task=case',label:'Cases'},{href:'/ministry?manage=abc&task=order',label:'Orders'}]},
    {id:'other',label:'Other',icon:'help',href:'/ministry/registry'}]});
  const menu=tasks(render('/ministry?manage=abc&task=case'));
  assert.match(menu,/Cases &amp; orders/);
  assert.match(menu,/aria-current="page">Cases/);
  assert.ok(links(menu).includes('/ministry?manage=abc&task=order'));
  assert.ok(links(menu).includes('/ministry?manage=abc&desk=services'));
  assert.ok(links(menu).every(link=>link.startsWith('/ministry?manage=abc')));
});

test('the welcome action prioritises urgent work, approvals and the current role’s duties', async () => {
  const { suggestedWork } = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);
  const kitchen = { label: 'Kitchen', href: '/temple/kitchen', start: 'Check meal counts.', secondary: false };
  const reviews = [ { label: 'Assets', secondary: true }, kitchen ];
  const assets = { module: 'Assets', priority: 'due', href: '/temple/assets' };
  const meals = { module: 'Kitchen', priority: 'due', href: '/temple/kitchen' };
  const approvals = [{ module: 'Stores', href: '/temple/stores', label: 'Confirm', count: 1 }];
  const urgent = { ...assets, priority: 'urgent' };
  assert.equal(suggestedWork({ reviews, rows: [assets] }).detail, kitchen.start);
  assert.equal(suggestedWork({ reviews, rows: [assets, meals] }), meals);
  assert.equal(suggestedWork({ reviews, rows: [assets, meals], approvals }).href, approvals[0].href);
  assert.equal(suggestedWork({ reviews, rows: [urgent, meals], approvals }), urgent);
  assert.equal(suggestedWork({ reviews: [], rows: [assets] }), assets);
});

test('assignment details are escaped, optional and illustrated alongside work shortcuts', async () => {
  const html = shell({title:'Sales', current:'/temple/counter', main:'', nav:[], context:{
    workspace:'temple', workspaceLabel:'Temple', role:'Cashier', place:'Lotus & Co',
    assignment:{station:'Counter <2>', shift:'Morning'}
  }});
  const card = html.split('<section id="assignment-card"')[1].split('</section>')[0];
  assert.match(card,/print-counter/);
  assert.match(card,/Lotus &amp; Co/);
  assert.match(card,/Counter &lt;2&gt;/);
  assert.match(card,/Morning/);
  assert.doesNotMatch(card,/Work order|Jurisdiction|<dt>Case/);
  assert.match(card,/data-assignment-list/);
  assert.doesNotMatch(card,/sign-in/);
  const pictures = [...(card + tasks(html)).matchAll(/src="\/staff\/art\/([^"]+)"/g)];
  assert.equal(pictures.length,4);   // My tasks was merged into Today (Shashi 2026-12-19)
  for (const [,name] of pictures) assert.ok((await staffImage(name))?.body.length, name);
});

test('supervisor work ignores unrelated queues and takes eligible decisions straight to the record', async () => {
  const {supervisorPlan} = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);
  const tills = '/temple/counter/tills';
  const routes = [tills, '/temple/catalogue', '/temple/reprints', '/temple/accommodation'];
  const opening = {title:'Give starting cash',href:tills};
  const data = {opening,rows:[{priority:'due',label:'Rooms',href:'/temple/accommodation'}]};
  const plan = supervisorPlan(data,routes);
  assert.equal(plan.step.href,tills);
  assert.deepEqual(plan.shortcuts.map((s:{href:string})=>s.href),['/temple/catalogue','/temple/reprints']);
  const review = {href:'/temple/reprints#approval-one',label:'Reprint'};
  assert.equal(supervisorPlan({...data,approvals:[review]},routes).step.href,review.href);
  assert.equal(supervisorPlan({...data,approvals:[review]},[tills]).step.href,tills);
  assert.equal(supervisorPlan(data,[]),null);
  assert.equal(supervisorPlan({...data,rows:[{href:tills,label:'Receive cash',priority:'due',action:'Review'}]},routes).step.title,'Receive cash');
});

test('frontline My work desks: ready state names the job, a closed module names who acts next, side pages never stand in', async () => {
  const {rolePlan, roleDesks} = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);
  const {roleDeskRoles} = await import('../src/temple.ts');
  assert.deepEqual([...roleDeskRoles].sort(), Object.keys(roleDesks).filter(r => !r.startsWith('ministry-') && !['registry-operator','registry-approver','catalogue-publisher','catalogue-reviewer','deputy-commissioner','assistant-commissioner','jurisdiction-reviewer','sanctioner','inspector','district-parishat-member','state-parishat-member','hrice-commissioner','department-secretariat','state-oversight-reader'].includes(r)).sort());
  const gate = rolePlan({role:'gate-verifier',names:{'gate-verifier':'Ravi Kumar'}},['/temple/gate','/temple/gate/exceptions']);
  assert.equal(gate.step.title,'Scan tickets');
  assert.equal(gate.step.status,'Welcome, Ravi');
  assert.deepEqual(gate.shortcuts.map((s:{href:string})=>s.href),['/temple/gate/exceptions']);
  assert.equal(rolePlan({role:'gate-verifier'},['/temple/access']),null);
  assert.equal(rolePlan({role:'cashier'},['/temple/counter']),null);
  const closed = {label:'Accommodation',href:'/temple/accommodation',next:'The Executive Officer needs to request activation.',owners:['executive-officer']};
  const desk = rolePlan({role:'accommodation-worker',setup:[closed]},['/temple/accommodation','/temple/accommodation/housekeeping','/temple/devotee']);
  assert.equal(desk.step.title,'Accommodation is not open yet');
  assert.equal(desk.step.owner,'executive-officer');
  assert.ok(desk.step.waiting);
  assert.deepEqual(desk.shortcuts.map((s:{note?:string})=>s.note),['Not open yet','Not open yet',undefined]);
  const rooms = {...closed,href:'/temple/accommodation/housekeeping'};
  const cleaner = rolePlan({role:'cleaning-attendant',setup:[rooms]},['/temple/accommodation/housekeeping','/temple/sanitation']);
  assert.equal(cleaner.step.href,'/temple/sanitation');
  assert.equal(cleaner.step.title,'Clean your areas');
  const hundi = rolePlan({role:'hundi-counter',rows:[{href:'/temple/hundi',label:'Openings to count',priority:'due',count:2,action:'Count'}]},['/temple/hundi','/temple/hundi/valuables']);
  assert.equal(hundi.step.title,'Openings to count');
  const urgent = rolePlan({role:'kitchen-lead',rows:[{href:'/temple/stores#issues',module:'Stores',label:'Stock ran out',priority:'urgent',count:1,action:'View'}]},['/temple/kitchen','/temple/stores']);
  assert.equal(urgent.step.title,'Stock ran out');
});

test('wave 2 desks: urgent core work comes first, notices and live-festival counts never become the job', async () => {
  const {rolePlan} = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);
  const lead = rolePlan({role:'ritual-lead',rows:[
    {href:'/temple/heritage#register',module:'Heritage',label:'Underinsured items',priority:'urgent',count:1,action:'Check cover'},
    {href:'/temple/rituals#overdue',module:'Rituals',label:'Overdue rituals',priority:'urgent',count:1,action:'Review rituals'}]},['/temple/rituals','/temple/heritage']);
  assert.equal(lead.step.title,'Overdue rituals');
  const worker = rolePlan({role:'ritual-worker',rows:[{href:'/temple/rituals',label:'Unread notices',priority:'due',count:17}]},['/temple/rituals']);
  assert.equal(worker.step.title,'Perform today’s rituals');
  assert.equal(worker.art,'scene-rituals');
  const crowd = rolePlan({role:'crowd-worker',rows:[{href:'/temple/festivals#plans',label:'Live festivals',priority:'due',count:1}]},['/temple/festivals']);
  assert.equal(crowd.step.title,'Manage the crowd');
});

test('wave 3 office desks: approvals lead, and status counts such as published shifts are not shown as waiting work', async () => {
  const {rolePlan} = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);
  const shifts = {href:'/temple/staffing',label:'Published shifts today',priority:'due',count:1};
  const admin = rolePlan({role:'access-administrator',rows:[shifts]},['/temple/staff','/temple/staffing']);
  assert.equal(admin.step.title,'Keep staff access right');
  assert.equal(admin.shortcuts.find((s:{href:string})=>s.href==='/temple/staffing').note,undefined);
  const approver = rolePlan({role:'finance-approver',approvals:[{href:'/temple/refunds#r1',label:'Refund ₹200'}]},['/temple/refunds']);
  assert.equal(approver.step.title,'Refund ₹200');
  assert.equal(approver.step.action,'Review request');
});

test('wave 4 leader desks: decisions, then overdue work anywhere, then setup the leader must start; the rest is listed with counts', async () => {
  const {rolePlan} = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);
  const routes = ['/temple/grievances','/temple/estate','/temple/accommodation','/temple/policies'];
  const rows = [{href:'/temple/grievances#open-cases',module:'Devotee grievances',label:'Overdue grievances',priority:'urgent',count:2,action:'Review cases'},
    {href:'/temple/estate#demands',module:'Property and leases',label:'Overdue rent demands',priority:'urgent',count:6,action:'Review demands'},
    {href:'/temple/rituals',module:'Rituals',label:'Unread notices',priority:'due',count:18}];
  const setup = [{label:'Accommodation',href:'/temple/accommodation',next:'The Executive Officer needs to request activation.',owners:['executive-officer']}];
  const eo = rolePlan({role:'executive-officer',rows,setup},routes);
  assert.equal(eo.step.title,'Overdue grievances');
  assert.deepEqual(eo.shortcuts.slice(0,2).map((s:{label:string;note:string})=>s.label+' '+s.note),['Overdue rent demands 6 overdue','Open Accommodation Needs you']);
  assert.equal(rolePlan({role:'executive-officer',setup},routes).step.title,'Accommodation is not open yet');
  const lease = {href:'/temple/estate/leases/1',label:'Lease 2'};
  assert.equal(rolePlan({role:'appointed-administrator',rows,approvals:[lease]},routes).step.href,lease.href);
  assert.equal(rolePlan({role:'executive-officer'},routes).step.title,'Nothing needs you right now');
  assert.equal(rolePlan({role:'auditor'},[]).step.href,'/audit');
});

test('wave 5 Ministry desks: each role sees only its own queues, read-only roles follow up instead of act', async () => {
  const {rolePlan} = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);
  const rows = [{href:'/ministry/grievances',module:'Grievances',label:'Overdue grievances',priority:'urgent',count:3,action:'Review'},
    {href:'/ministry/estate',module:'Estate',label:'Overdue rent demands',priority:'urgent',count:9,action:'Review'}];
  const routes = ['/ministry/grievances','/ministry/estate','/ministry/registry','/ministry/funds','/ministry/districts'];
  const operator = rolePlan({role:'registry-operator',rows},routes);
  assert.equal(operator.step.title,'Keep the temple registry up to date');
  assert.equal(operator.step.href,'/ministry/modules');
  assert.equal(rolePlan({role:'deputy-commissioner',rows},routes).step.title,'Overdue grievances');
  const reader = rolePlan({role:'state-oversight-reader',rows},routes);
  assert.equal(reader.step.status,'To follow up');
  assert.equal(reader.step.action,'View');
  assert.equal(rolePlan({role:'ministry-finance-reviewer',rows},routes).step.title,'Overdue rent demands');
});

test('a closed module never stands ahead of work in an open one; a side page with nothing waiting never stands in', async () => {
  const {rolePlan} = await import(new URL('../assets/staff/journeys.js', import.meta.url).href);
  const staffing = {label:'Staff and budgets',href:'/temple/staffing',next:'The Executive Officer needs to request activation.',owners:['executive-officer']};
  const sup = rolePlan({role:'module-supervisor',setup:[staffing]},['/temple/staffing','/temple/festivals']);
  assert.equal(sup.step.href,'/temple/festivals');
  assert.ok(!sup.step.waiting);
  assert.equal(sup.shortcuts.find((s:{href:string})=>s.href==='/temple/staffing').note,'Not open yet');
  const funds = {label:'Donations and hundi',href:'/temple/hundi',next:'The Executive Officer needs to request activation.',owners:['executive-officer']};
  const counter = rolePlan({role:'hundi-counter',setup:[funds],rows:[{href:'/temple/hundi',label:'Openings to count',priority:'urgent',count:1,action:'Count'}]},['/temple/hundi']);
  assert.ok(counter.step.waiting);
});
