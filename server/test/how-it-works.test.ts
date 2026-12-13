import test from 'node:test';
import assert from 'node:assert/strict';
import { templeNav, staffImage } from '../src/temple.ts';
import { ministryNav } from '../src/ministry.ts';
import { shell, identityGroup } from '../src/layout.ts';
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
  assert.deepEqual(groups,new Set(Object.keys(topics)));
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
