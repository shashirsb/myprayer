import test from 'node:test';
import assert from 'node:assert/strict';
import { templeGuide, templeNav, staffImage } from '../src/temple.ts';
import { ministryNav } from '../src/ministry.ts';
import { guideFor, shell, identityGroup } from '../src/layout.ts';
import { bookingWorld } from './booking-world.ts';

const load = (file: string) => import(new URL('../assets/staff/'+file+'.js',import.meta.url).href);
const { choices, walkthrough } = await load('how');
const { workflowIndex } = await load('journeys');
const { stories, topics, shiftScreens } = await load('guides');

test('each staff navigation group exposes a read-only guide with permitted destinations and valid illustrations',async t=>{
  const groups=new Set<string>();
  const images=new Set<string>();
  const all=new Proxy({}, {get:()=>true});
  for(const workspace of ['temple','ministry'] as const){
    const nav=workspace==='temple'?templeNav(all as Parameters<typeof templeNav>[0]):
      ministryNav({institution:'state',role:'reviewer',permissions:['finance.read','audit.read','inspection.read']},all as Parameters<typeof ministryNav>[1]);
    const html=shell({title:'Review',nav,current:'/'+workspace,main:'',context:{workspace,workspaceLabel:workspace,place:'Test',role:'Reviewer'}});
    for(const g of [...nav.slice(1),identityGroup(workspace)]){
      assert.ok(html.includes('data-how="'+g.id+'"'),g.id);
      groups.add(g.id);
      const links=g.links??[{label:g.label,href:g.href}];
      const names=choices(g.id,workspace==='ministry',links);
      assert.ok(names.length);
      for(const name of names){
        const steps=walkthrough(g.id,name,links);
        assert.ok(steps.length,name);
        for(const s of steps){
          assert.ok(s.done && s.fix && s.items.length && s.title,name);
          if(s.link)assert.ok(links.includes(s.link) && !s.link.href.includes('signout'));
          assert.equal(s.items.length,s.closing?shiftScreens.length:s.samples.length,name);
          images.add(s.art);
        }
      }
    }
  }
  for(const image of images)assert.ok(await staffImage(image),image);
  // With every capability the e-ticketing pages sit in one E-ticketing group; 'counter' (a cashier's own group) and the old 'devices' and
  // 'policies' topics are still used for narrower roles and older links.
  assert.deepEqual(groups,new Set(Object.keys(topics).filter(k=>!['counter','devices','policies'].includes(k))));
  assert.deepEqual(new Set(Object.values(topics).flat()),new Set(workflowIndex.keys()));
  for(const [name,story] of Object.entries(stories))assert.equal((story as unknown[]).length,workflowIndex.get(name).stages.length,name);
  t.diagnostic(groups.size+' navigation groups, '+workflowIndex.size+' workflows, '+images.size+' illustrations');
});

test('cashier sees the complete handover, without a link to restricted gate actions',async ()=>{
  const links=[{label:'Counter',href:'/temple/counter'},{label:'Cash tills',href:'/temple/counter/tills'}];
  const steps=walkthrough('counter',choices('counter',false,links)[0],links);
  assert.equal(steps.length,6);
  assert.equal(steps[4].link,undefined);
  assert.equal(steps[5].link,links[1]);
  assert.deepEqual(steps[5].trail,['E-ticket','Counter','Cash tills','Close shift']);
  assert.equal(shiftScreens.length,7);
  assert.match(shiftScreens[5][2],/Receive cash/);
  assert.equal(choices('accommodation',false,[{label:'Housekeeping'}])[0],'Housekeeping');
  const {h,cashier}=await bookingWorld();
  const page=(await h.request('/temple/counter/tills',cashier.a)).text;
  assert.match(page,/data-how="counter"/);
  assert.doesNotMatch(page,/data-how="gate"/);
  for(const path of ['/staff/how.js','/staff/guides.js'])assert.equal((await h.request(path,cashier.a)).status,200);
});

test('court order help explains Ministry entry and temple compliance without a cross-role action', () => {
  const links = [{label:'Governance',href:'/temple/governance'}];
  assert.equal(choices('governance',false,links)[0], 'Court order');
  const [check, record, report] = walkthrough('governance','Court order',links,'Example contact');
  assert.match(check.who,/Example contact/);
  assert.match(check.fix,/activation/);
  assert.equal(record.actor,'Department secretariat');
  assert.equal(record.link,undefined);
  assert.deepEqual(record.trail,['Ministry','Global administration','Choose a temple','Open temple','Record a court order']);
  assert.equal(report.trail.at(-1),'Directions and compliance');
});

test('local offering guide separates tariff, temple submission and Ministry decision',()=>{
  const links=[{label:'Setup and catalogue',href:'/temple/catalogue'}];
  const steps=walkthrough('eticketing','Offering',links);
  assert.deepEqual(steps.map((s:{actor:string})=>s.actor),['Executive Officer','Executive Officer','Appointed Administrator','Executive Officer','Catalogue Reviewer','Executive Officer']);
  assert.match(steps[2].done,/does not submit/);
  assert.equal(steps[3].trail.at(-1),'Submit for Ministry review');
  assert.equal(steps[4].trail[0],'Ministry');
  assert.equal(steps[4].link,undefined);
  assert.equal(choices('catalogue',true,[{label:'Review queue'}])[0],'Offering');
});

test('all registered tasks, including final and optional stages, stay reachable from their own guide',async t=>{
  const { guideActions,relatedActions }=await import('../src/guide-actions.ts');
  const { taskCards,stageButtons,stageNotes,ticketTasks }=await load('guides');
  let stages=0;
  for(const [group,names] of Object.entries(topics) as [string,string[]][]) {
    for(const ministry of [true,false]) {
      const tasks=choices(group,ministry,[]);
      assert.equal(tasks.length,new Set(tasks).size);
      for(const name of names) assert.ok(tasks.includes(name),group+' / '+name);
      for(const name of tasks) {
        const cards=walkthrough(group,name,[]);
        const actions=[...guideActions[name],...(relatedActions[name]??[])];
        if(name!=='Review and follow up') assert.ok(actions.length>=cards.length,name);
        if(workflowIndex.has(name)) assert.ok(cards.length>=workflowIndex.get(name).stages.length,name);
        for(const card of cards) assert.ok(card.items.length && card.done && card.fix && card.art,name);
      }
    }
  }
  for(const [name,route] of workflowIndex) {
    stages+=route.stages.length;
    route.stages.forEach((label:string,index:number)=>{
      assert.ok(stories[name]?.[index] || taskCards[name]?.[index] || stageButtons[name]?.[label]?.length ||
        stageNotes[name]?.[label],name+' needs an example, screen action or check for '+label);
    });
    for(const label of Object.keys(stageButtons[name]??{}))assert.ok(route.stages.includes(label),name+' / '+label);
  }
  for(const group of ['eticketing','counter']) {
    for(const name of ticketTasks) assert.ok(choices(group,false,[]).includes(name),name);
  }
  for(const [name,cards] of Object.entries(taskCards) as [string,unknown[]][])
    assert.ok(cards.length<=guideActions[name].length+(relatedActions[name]?.length??0),name);
  t.diagnostic(stages+' registered stages');
});

test('close till preserves all seven examples, independent receipt and conditional finance review',async()=>{
  const {describeRoles}=await import('../src/guide-roles.ts');
  const links=[{label:'Counter',href:'/temple/counter'},{label:'Cash tills',href:'/temple/counter/tills'}];
  const steps=walkthrough('counter','Close till',links);
  assert.deepEqual(steps.flatMap((step:{items:unknown[];screenStart:number})=>step.items.map((_,i)=>step.screenStart+i)),shiftScreens.map((_:unknown,i:number)=>i));
  assert.ok(steps.every((s:{link:unknown})=>s.link===links[1]));
  assert.equal(walkthrough('counter','Close till',links.slice(0,1))[0].link,undefined);
  assert.match(steps[1].done,/Closing/);
  assert.match(steps[2].done,/Finance/);
  const data=describeRoles('counter','Close till',new Map([['counter',['cashier']]]),{role:'cashier',permissions:['ticket.issue']})!;
  assert.deepEqual(data.steps.map(s=>s.current),[true,true,false,false]);
  assert.ok(data.steps[2].roles.includes('ticketing-supervisor'));
  assert.deepEqual(data.steps[3].roles,['finance-approver','hundi-administrator']);
  assert.ok(choices('accommodation',false,[]).includes('Housekeeping'));
  assert.deepEqual(walkthrough('accommodation','Housekeeping',[]).at(-1).buttons,['Release as ready']);
  assert.equal(walkthrough('counter','Ticketing activation',links).at(-1).trail[0],'Ministry');
});

test('staff walkthrough separates account, counter, verification, EO and optional district review', async () => {
  const temple = {label:'Staff and roster',href:'/temple/staff'};
  const ministry = {label:'Staff approvals',href:'/ministry/first-hires'};
  const steps = walkthrough('identity','Staff access',[temple]);
  assert.equal(steps.length,5);
  assert.equal(steps[0].section,'add-staff');
  assert.match(steps[0].done,/No role yet/);
  assert.match(steps[1].items[0][1],/Propose a role.*counter/);
  assert.equal(steps[2].actor,'Temple Sponsor');
  assert.match(steps[3].items[1][1],/Approve and send to Ministry/);
  assert.equal(steps[4].link,undefined);
  const district = walkthrough('first-hires','Staff access',[ministry]);
  assert.equal(district[3].link,undefined);
  assert.equal(district[4].link,ministry);
  assert.equal(district[4].actor,'District Commissioner');
  const {liveStages}=await load('journeys');
  for(const [status,index] of [['proposed',2],['confirmed',3],['ministry',4],['approved',undefined],['ministry_approved',undefined]]) {
    const plan=liveStages('Staff access',status);
    assert.equal(plan.find((s:{next:boolean})=>s.next)?.index,index);
    assert.equal(plan[4].optional,true);
    assert.equal(plan[4].done,status==='ministry_approved');
  }
});

test('every module page names its guide, with or without a menu entry',()=>{
  const full=templeNav(new Proxy({}, {get:(_,k)=>k==='closed'?undefined:true}) as Parameters<typeof templeNav>[0]);
  for(const g of full) {
    if(g.id==='overview')continue;
    for(const href of [g.href,...(g.links??[]).map(l=>l.href)]) if(href) {
      const guide=guideFor(full,href);
      assert.equal(guide?.id,g.id,href);
      assert.ok(topics[guide!.id],href);
      assert.equal(guideFor(full,href+'/some-record')?.id,g.id,href);
    }
  }
  assert.equal(guideFor(full,'/temple'),undefined);
  assert.deepEqual(guideFor(full,'/temple/ritual-operations'),{id:'rituals',label:'Calendar & Rituals',page:'Ritual operations'});
  assert.deepEqual(guideFor(full,'/temple/deity-visits/book?deity=x'),{id:'rituals',label:'Calendar & Rituals',page:'Deity Home Booking'});
  // Also for a role whose menu does not list the module.
  const caps={} as Parameters<typeof templeGuide>[0];
  for(const [path,id] of [['/temple/procurement/new','stores'],['/temple/festival-extensions','festivals'],['/temple/tender-market','tenders'],['/temple/bank-reconciliation','refunds'],
    ['/temple/heritage-records','heritage'],['/temple/governance-automation','governance'],['/temple/sanitation-locations','sanitation'],['/temple/identity-lifecycle','identity']])
    assert.equal(templeGuide(caps,path)?.id,id,path);
  const html=shell({title:'Closed',nav:full.filter(g=>g.id!=='rituals'),guide:guideFor(full,'/temple/rituals'),current:'/temple/rituals',main:'',
    context:{workspace:'temple',workspaceLabel:'temple',place:'Test',role:'Reviewer'}});
  assert.match(html,/<body[^>]*data-guide="rituals" data-guide-label="Calendar &amp; Rituals" data-guide-page="Ritual calendar today"/);
  assert.doesNotMatch(html,/data-how="rituals"/);
});

test('the deity booking guide links to its own page and still explains itself without a menu entry',()=>{
  const links=[{label:'Ritual calendar',href:'/temple/rituals'},{label:'Deity Home Booking',href:'/temple/deity-visits'}];
  for(const s of walkthrough('rituals','Deity home visit',links))assert.equal(s.link,links[1]);
  for(const s of walkthrough('rituals','Ritual',links))assert.equal(s.link,links[0]);
  for(const name of choices('rituals',false,[]))for(const s of walkthrough('rituals',name,[]))assert.equal(s.link,undefined,name);
});
