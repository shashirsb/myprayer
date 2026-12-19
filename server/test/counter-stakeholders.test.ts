// Exercise the HTML returned for each independent synthetic assignment through the staff HTTP handler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './demo-harness.ts';
import { demoLogin, demoApprover, demoFinanceApprover, demoTicketingSupervisor, demoRegistryOperator,
  demoRegistryApprover, demoCataloguePublisher, demoCatalogueReviewer } from '../dev/demo.ts';

test('ticketing stakeholders can open the pages needed for their handoff', async () => {
  const h = await harness();
  await h.enable('syn-temple-a','active',['darshan','seva']);
  const desks: [string,string,string[]][] = [
    [demoRegistryOperator,'registry-operator@syn-state',['registry']],
    [demoRegistryApprover,'registry-approver@syn-state@syn-dist-1',['registry']],
    [demoCataloguePublisher,'catalogue-publisher@syn-state',['catalogue','catalogue/publish']],
    [demoCatalogueReviewer,'catalogue-reviewer@syn-state@syn-dist-1',['catalogue']],
    [demoLogin,'executive-officer@temple-a',['catalogue','catalogue/new','settings','policies']],
    [demoApprover,'appointed-administrator@temple-a',['catalogue','policies']],
    [demoLogin,'device-support@temple-a',['devices']],
    [demoTicketingSupervisor,'ticketing-supervisor@temple-a',['counter','counter/tickets','counter/tills','reprints','devices','gate/exceptions','refunds']],
    [demoLogin,'cashier@temple-a',['counter/work','counter','counter/tills','refunds']],
    [demoLogin,'print-operator@temple-a',['counter']],
    [demoLogin,'gate-verifier@temple-a',['gate','gate/exceptions']],
    [demoLogin,'accountant@temple-a',['finance','counter/tills','refunds']],
    [demoFinanceApprover,'finance-approver@temple-a',['refunds','counter/tills']]
  ];
  const failures:string[]=[];
  for(const [login,assignment,pages] of desks){
    h.advance(61000);
    const cookie=await h.signIn(login,assignment);
    const base=assignment.includes('@syn-state') ? '/ministry/' : '/temple/';
    for(const path of pages){
      const {status,text}=await h.request(base+path,cookie);
      if(status!==200 || !text.includes('<h1')) failures.push(assignment+' '+path+' '+status);
      if (path !== 'counter/work') {
        const controls = text.match(/data-toggle-(?:sales|task)\b/g) ?? [];
        assert.equal(controls.length,1,assignment+' '+path+' needs exactly one layout switch');
        if (!text.includes('data-toggle-sales')) assert.ok(text.includes('aria-controls="task-menu"'));
      }
      if (path==='refunds' && assignment.startsWith('ticketing-supervisor')) assert.ok(text.includes('Sale reference'));
      if (path==='counter' && !assignment.startsWith('cashier')) assert.ok(text.includes('Find a sale') && !text.includes('data-selling'));
      if (path==='counter') assert.equal(text.includes('data-toggle-sales'),assignment.startsWith('cashier'));
      if (path==='counter/work') assert.ok(text.includes('No slots open today'));
      if (path==='counter/tills' && assignment.startsWith('ticketing-supervisor')) assert.ok(text.includes('data-till-pair'));
    }
  }
  assert.deepEqual(failures,[]);
});

test('cashier layout toggles in place, persists only for this work scope and tolerates disabled storage', async () => {
  // The camera modules register cleanup listeners when imported. No camera is started.
  const listeners = {addEventListener(){},querySelectorAll(){return []}};
  const stubs = {document:listeners,window:listeners,addEventListener(){},MutationObserver:class {observe(){}}};
  const descriptors = Object.getOwnPropertyDescriptors(globalThis);
  let salesLayout: (desk:object, scope:string, storage:()=>object) => void;
  try {
    Object.assign(globalThis,stubs);
    ({salesLayout}=await import(new URL('../assets/staff/quick-print.js',import.meta.url).href));
  } finally {
    for(const key of Object.keys(stubs)) {
      if(descriptors[key]) Object.defineProperty(globalThis,key,descriptors[key]);
      else Reflect.deleteProperty(globalThis,key);
    }
  }
  const prefs = new Map<string,string>();
  const storage = () => ({getItem:(k:string)=>prefs.get(k),setItem:(k:string,v:string)=>prefs.set(k,v)});
  function render(scope:string,store=storage) {
    let click = () => {};
    const toggle = {textContent:'',addEventListener(event:string,fn:()=>void){assert.equal(event,'click');click=fn;}};
    const bar = {hidden:true,querySelector:()=>toggle};
    const desk = {focused:false,querySelector:()=>bar,toggleAttribute(name:string,on:boolean){assert.equal(name,'data-focused');this.focused=on;}};
    salesLayout(desk,scope,store);
    assert.equal(bar.hidden,false);
    return {desk,toggle,click};
  }
  const a=render('a');
  assert.equal(a.desk.focused,true);
  assert.equal(a.toggle.textContent,'Classic view');
  a.click();
  assert.equal(a.toggle.textContent,'Focused view');
  assert.equal(render('a').desk.focused,false);
  assert.equal(render('b').desk.focused,true);
  a.click();
  assert.equal(render('a').desk.focused,true);
  const noStorage=render('c',()=>{throw Error('storage disabled');});
  noStorage.click();
  assert.equal(noStorage.desk.focused,false);
});

test('Nanjungudu EO-final roster: each ticketing route is focused or denied for every role',async()=>{
  const {karnatakaRoster}=await import('../dev/karnataka.ts');
  const {assignmentFor}=await import('../dev/roster.ts');
  const h=await harness();
  const {users,temples}=karnatakaRoster(h.clock());
  const temple=temples[0];
  h.registryStore.temples.set(temple.id,temple);
  const verifier='syn-verifier';
  users.push({id:verifier,staffLogin:verifier,personId:verifier,enabled:true,synthetic:true,enrollment:null,
    assignments:[assignmentFor('workflow-verifier',{institution:temple.id,jurisdiction:temple.jurisdiction},h.clock().getTime(),true)]});
  h.useDirectory(users,temples.map(t=>({id:t.id,institution:t.id,name:t.name,jurisdiction:t.jurisdiction,stateScope:t.stateScope,inspection:'Current',exceptions:0})));
  // Requests follow redirects. The EO's gate link goes to exception review, never the scanner.
  // ED-1 (Shashi 2026-12-19): only the EO approves reprints at an EO-final temple, so the supervisor and administrator have no Reprints or Gate exceptions page.
  const allow:Record<string,string>={
    // Reprints and gate exceptions: the ticketing supervisor decides; the EO only those escalated by the same-person rule.
    'executive-officer':'catalogue catalogue/statewide settings policies counter counter/tills reprints gate gate/exceptions refunds verification staff',
    // First-level refund check (verify.refunds): sees the refunds it checks, never the approve button.
    'appointed-administrator':'catalogue catalogue/statewide settings policies refunds verification',
    'ticketing-supervisor':'catalogue catalogue/new catalogue/statewide settings policies counter counter/tickets counter/tills devices refunds staff',
    cashier:'policies counter counter/work counter/tills refunds',
    'print-operator':'counter',accountant:'policies counter/tills refunds finance',
    'device-support':'devices','gate-verifier':'gate gate/exceptions','workflow-verifier':'refunds verification',
    // First-level refund check (two approvals, the EO final; owner's decision 2026-12-14).
    'finance-approver':'refunds verification',
    'access-administrator':'counter/tills staff','photo-enrollment-operator':'staff',
    'grant-approver':'staff','temple-sponsor':'staff','vendor-roster-sponsor':'staff',
    'deputy-commissioner':'registry first-hires','registry-operator':'registry','registry-approver':'registry',
    'assistant-commissioner':'registry','jurisdiction-reviewer':'registry',
    'catalogue-reviewer':'catalogue','catalogue-publisher':'catalogue catalogue/publish',
    // MA-1: the e-ticket administrator does the ticketing supervisor's and device support's work; the staff administrator the access administrator's.
    'ticketing-administrator':'catalogue catalogue/new catalogue/statewide settings policies counter counter/tickets counter/tills devices refunds staff',
    'staff-administrator':'counter/tills staff',
    'hundi-administrator':'policies counter/tills refunds finance verification',
  };
  const checked=new Set<string>();
  for(const user of users) for(const a of user.assignments){
    if((a.institution!==temple.id && a.institution!==temple.stateScope) || (a.jurisdiction && a.jurisdiction!==temple.jurisdiction)) continue;
    h.advance(61000);
    const cookie=await h.signIn(user.id,a.id);
    const ministry=a.institution===temple.stateScope;
    const paths=ministry?'catalogue catalogue/publish registry first-hires':'catalogue catalogue/new catalogue/statewide settings policies counter counter/work counter/tickets counter/tills reprints devices gate gate/exceptions refunds finance verification staff';
    const expected=(allow[a.role]??'').split(' ');
    checked.add(a.role);
    for(const path of paths.split(' ')){
      const label=a.role+' '+path;
      const r=await h.request((ministry?'/ministry/':'/temple/')+path,cookie);
      if(!expected.includes(path)){
        assert.ok([403,404].includes(r.status),label+' must be denied, got '+r.status);
        continue;
      }
      assert.equal(r.status,200,label+' must be allowed');
      assert.match(r.text,/data-toggle-task|data-toggle-sales|cashier-home/,label);
      if(a.role==='photo-enrollment-operator'){
        assert.match(r.text,/data-form="staff-enrollment"/);
        assert.doesNotMatch(r.text,/data-recruits|data-form="(?:staff-add|roster-propose)"/);
      }
      if(path==='counter' && a.role==='cashier') assert.match(r.text,/data-needs-print-enrollment/);
      if(path==='gate' && a.role==='executive-officer') {
        assert.equal((await h.once('/temple/gate',cookie)).location,'/temple/gate/exceptions');
        assert.doesNotMatch(r.text,/data-gate data-station/);
      }
    }
  }
  const {allRoles}=await import('../src/roles.ts');
  assert.deepEqual(checked,new Set([...allRoles(),'workflow-verifier']));
  for(const role of Object.keys(allow)) assert.ok(checked.has(role),role);
});
