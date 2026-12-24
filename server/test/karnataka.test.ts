import assert from 'node:assert/strict';
import test from 'node:test';
import { karnatakaData } from '../dev/karnataka-data.ts';
import { verifyChain } from '../src/evidence.ts';
import type { EvidenceEvent } from '../src/evidence.ts';
import { usersPage } from '../src/users-page.ts';
import { harness } from './demo-harness.ts';
import { demoLogin } from '../dev/demo.ts';
import { hospitalityModules } from '../src/hospitality-store.ts';

test('Users & Roles is scoped to roster readers and the active temple officer', async () => {
  const h=await harness();
  const eo=await h.signIn(demoLogin,'executive-officer@temple-a');
  const page=await h.request('/temple/users',eo);
  assert.equal(page.status,200,page.text.slice(0,240));
  assert.match(page.text,/data-users-roles/);
  assert.doesNotMatch(page.text,/passwordHash|demo-enrollment|temple-b\b/);
  const cashier=await h.signIn(demoLogin,'cashier@temple-a');
  assert.ok([403,404].includes((await h.request('/temple/users',cashier)).status));
});

test('Karnataka development fixtures keep one temple clean and populate every module of the other',async()=>{
  const now=new Date();
  const {users,temples,data,photos}=await karnatakaData(now);
  const station=users.flatMap(user=>user.assignments).find(a=>a.role==='cashier' && a.institution===temples[0].id)?.station;
  assert.ok(station);
  assert.deepEqual(data.get('ticketing_counters')?.map(c=>[c.institution,c.id,c.status]),[[temples[0].id,station,'active']]);
  assert.deepEqual(data.get('ticketing_printers')?.map(p=>[p.institution,p.counterId,p.adapter]),[[temples[0].id,station,'local-test']]);
  assert.deepEqual(temples.map(t=>t.name),['Nanjungudu Temple','Kabballamma Temple']);
  assert.equal(new Set(users.map(u=>u.staffLogin)).size,users.length);
  for(const t of temples){
    const team=users.filter(u=>u.assignments.some(a=>a.institution===t.id));
    assert.equal(team.length,10);
    assert.equal(team.filter(u=>u.assignments.some(a=>a.role==='executive-officer')).length,1);
    assert.ok(team.every(u=>u.displayName && u.assignments.length>1 && u.assignments.every(a=>a.institution===t.id)));
    const view=team.map(u=>({accountId:u.id,name:u.displayName!,person:u.personId,login:u.staffLogin,enabled:true,self:false,
      roles:u.assignments.map(a=>({assignmentId:a.id,role:a.role,permissions:a.permissions,start:a.validFrom,status:'Active',station:a.station,end:a.validUntil,delegatedBy:undefined,vendor:undefined}))}));
    const page=usersPage({temple:t.name,users:view},'all','Executive Officer').page();
    assert.match(page,/1 of 10 users shown/);
    assert.ok(page.includes(team[0].displayName!) && !page.includes(team[1].displayName!));
  }
  for(const [name,rows] of data) if(!['staff_accounts','temple_registry','ministry_temple_summary'].includes(name))
    assert.doesNotMatch(JSON.stringify(rows),/syn-temple-b|syn-kab-|TR-SYN-STATE-000002/,name);
  assert.equal(temples[1].ticketing.state,'not_requested');
  assert.equal(data.get('hospitality_module_settings')!.length,hospitalityModules.filter(m=>m!=='onlinebooking').length);   // Online booking stays off until the EO asks and the DC approves
  for(const name of ['ticketing_receipts','accommodation_bookings','prasada_coupons','kitchen_production_batches','fund_donation_receipts','asset_work_orders','procurement_orders','maintenance_bills','staff_shifts','tenders','hundi_boxes'])
    assert.ok(data.get(name)?.length,name);
  const sales=data.get('ticketing_receipts')!;
  assert.equal(sales[0].slot.date,'2025-12-01');
  assert.ok(now.getTime()-Date.parse(sales.at(-1)!.issuedAt)<8*86400000);
  assert.ok(photos.length);
  assert.ok(verifyChain(data.get('staff_evidence')!.map(({outbox, ...e})=>e) as EvidenceEvent[]).ok);
});

test('statewide staff assignments survive MongoDB serialization without a null jurisdiction', async () => {
  const { BSON } = await import('mongodb');
  const { karnatakaRoster } = await import('../dev/karnataka.ts');
  const { assertSafe } = await import('../src/evidence.ts');
  const { users } = karnatakaRoster(new Date());
  const assignments = users.flatMap(a=>a.assignments);
  const roundTrip = BSON.deserialize(BSON.serialize({assignments}, {ignoreUndefined:false})).assignments as typeof assignments;
  for (const a of roundTrip) {
    assertSafe({ at:new Date(), action:'assignment', actor:'synthetic', outcome:'allowed', correlation:'test',
      policyVersion:'test', assignmentId:a.id, role:a.role, institution:a.institution, jurisdiction:a.jurisdiction });
    if (a.institution !== 'syn-state') assert.ok(a.jurisdiction);
  }
  assert.equal(roundTrip.filter(a=>a.institution==='syn-state' && !('jurisdiction' in a)).length,8);
});
