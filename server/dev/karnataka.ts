// Local development only. The ten-person budget belongs to these two fixtures only.
import { moduleAdministrators } from '../src/module-administrators.ts';
import { randomUUID } from 'node:crypto';
import { syntheticPhoto } from './sanitation-demo.ts';
import { createDemo } from './demo.ts';
import { assignmentFor, state } from './roster.ts';
import { allRoles, isMinistryRole } from '../src/roles.ts';
import { makeRegistry } from '../src/registry.ts';
import { makeTicketing } from '../src/ticketing.ts';
import { makeOfferings, currentSubmission } from '../src/offerings.ts';
import { memoryOfferings } from './offerings.ts';
import { makeSlots } from '../src/slots.ts';
import { makeBookings, signCallback } from '../src/bookings.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { makeFunds } from '../src/funds.ts';
import { fundPolicyFixtures } from './fund-policy-fixtures.ts';
import { istDay } from '../src/settlement.ts';
import { addDays } from '../src/hospitality-core.ts';
import type { Account } from '../src/access.ts';
import { fixtureTemples } from './registry.ts';

const established = 'syn-temple-a', fresh = 'syn-temple-b';
const first = Date.parse('2025-12-01T00:00:00+05:30');
const teams = [
  ['Raghavendra Hegde','Shobha Murthy','Prakash Gowda','Deepa Kulkarni','Manjunath Shetty','Nandini Rao','Suresh Bhat','Kavitha Naik','Harish Kamat','Asha Patil'],
  ['Venkatesh Gowda','Lakshmi Hegde','Shankar Murthy','Anitha Rao','Ganesh Bhat','Suma Shetty','Nagaraj Patil','Preethi Kulkarni','Ramesh Naik','Geetha Kamat'],
];
const bundles = [
  'executive-officer committee-chair',
  'appointed-administrator grant-approver procurement-sanctioner',
  'ticketing-supervisor module-supervisor sanitation-supervisor temple-sponsor accommodation-supervisor maintenance-supervisor ' + Object.keys(moduleAdministrators).join(' '),
  'cashier donation-counter-worker print-operator helpdesk-operator',
  'ritual-lead ritual-worker volunteer',
  'accountant hundi-counter auditor committee-member',
  'asset-custodian procurement-officer maintenance-worker works-contractor vendor-roster-sponsor',
  'accommodation-worker housekeeper cleaning-attendant kitchen-lead meal-worker',
  'access-administrator photo-enrollment-operator device-support crowd-worker gate-verifier grievance-officer',
  'finance-approver works-certifier asset-valuer evaluation-panel-member trustee',
].map(s => s.split(' '));
const ministry = ['Chandrashekar Rao','Lalitha Bhat','Mohan Shetty','Sudha Gowda','Vinay Hegde','Roopa Naik'];
export function karnatakaRoster(now: Date) {
  const today = istDay(now);
  const temples = fixtureTemples().filter(t => [established,fresh].includes(t.id)).map(t => {
    const active = t.id === established;
    const createdAt = active ? new Date(first).toISOString() : now.toISOString();
    return { ...t, name: active ? 'Nanjungudu Temple' : 'Kabballamma Temple', createdAt, updatedAt: createdAt,
      jurisdiction: active ? 'syn-dist-1' : 'syn-dist-2',
      ticketing: active ? { ...t.ticketing, state: 'active' as const } : t.ticketing };
  });
  const users: Account[] = [];
  function person(name: string, prefix: string, roles: string[], institution: string, jurisdiction?: string) {
    const staffLogin = 'syn-' + prefix + '-' + name.toLowerCase().replace(' ', '-');
    const start = institution === fresh ? Date.parse(today + 'T00:00:00+05:30') : first;
    const assignments = roles.map(role => ({ ...assignmentFor(role, { institution, ...(jurisdiction ? { jurisdiction } : {}) }, start + 86400000,true), validFrom: new Date(start) }));
    users.push({ id: staffLogin, personId: staffLogin, staffLogin, displayName: name, enabled: true, synthetic: true, enrollment: null, assignments });
  }
  for (const [i,t] of temples.entries()) teams[i].forEach((n,j) => person(n, i ? 'kab' : 'nan', bundles[j], t.id, t.jurisdiction));
  const groups = ministry.map(() => [] as string[]);
  allRoles().filter(isMinistryRole).forEach((r,i) => groups[({'registry-operator':0,'registry-approver':1,'catalogue-reviewer':2,'catalogue-publisher':3} as Record<string, number>)[r] ?? (i%groups.length)].push(r));
  groups.forEach((roles,i) => {
    person(ministry[i], 'kar', roles, state);
    const a = users.at(-1)!;
    a.assignments = a.assignments.flatMap(x => x.permissions.includes('oversight.jurisdiction.read') ||
      ['registry-approver','catalogue-reviewer','jurisdiction-reviewer','district-parishat-member','sanctioner','inspector'].includes(x.role)
      ? ['syn-dist-1','syn-dist-2'].map(jurisdiction => ({ ...x, jurisdiction, id: x.id + '@' + jurisdiction,
        // Rule SA-1 (proposed, awaiting the department): the synthetic first-hire instrument covers this district only.
        ...(x.authority ? { authority: x.authority.map(g => g.permission === 'staff.assignment.approve' ? { ...g, jurisdictions: [jurisdiction] } : g) } : {}) })) : [x]);
  });
  for (const t of temples) {
    const here = users.filter(u => u.assignments.some(a => a.institution === t.id));
    if (here.length > 10 || here.filter(u => u.assignments.some(a=>a.role==='executive-officer')).length !== 1 ||
        allRoles().some(r => !isMinistryRole(r) && !here.some(u=>u.assignments.some(a=>a.role===r)))) throw Error('Incomplete fixture roster');
  }
  return { users, temples };
}

export async function generateKarnataka(now: Date, secrets?: { paymentSecret: string; qrSecret: string }, preview?: {origin:string;password:string}) {
  const { users, temples } = karnatakaRoster(now);
  const temple = temples[0];
  const env: Record<string,string> = { MYPRAYER_DEMO_MODE:'local', MYPRAYER_ENVIRONMENT:'development', MYPRAYER_DEMO_ROSTER:'synthetic', MYPRAYER_DEMO_INSTITUTIONS:'local' };
  for (const k of 'AMENITIES ASSETS ESTATE FESTIVAL FUNDS GOVERNANCE GRIEVANCES HERITAGE OVERSIGHT RITUALS SANITATION STORES TENDERS'.split(' ')) env['MYPRAYER_DEMO_'+k+'_SEED']='local';
  let at = now, running=false;
  const clock = () => running ? new Date() : at;
  if(preview) env.DEMO_PASSWORD=preview.password;
  const d = await createDemo(env, preview?.origin ?? 'http://localhost:8090', clock);
  const { registryStore: registry, hospitalityStore: store, ticketingStore, fundStore } = d;
  registry.temples.set(temple.id, temple);
  const actor = async (role: string) => {
    const institution = isMinistryRole(role) ? state : established;
    const user = users.find(u=>u.assignments.some(a=>a.institution===institution && a.role===role))!;
    return { personId: user.personId, assignment: user.assignments.find(a=>a.role===role)!, synthetic:true };
  };
  const access = { activeActor: actor };
  const tickets = makeTicketing(ticketingStore, access, makeRegistry(registry, access, clock), clock);
  const catalogue = memoryOfferings(d.evidence, ticketingStore.items, registry.serial, () => true);
  const slots = makeSlots(d.slotStore, ticketingStore, registry, catalogue, access, {clock});
  const offers = makeOfferings(catalogue, ticketingStore, registry, access, clock);
  const bookings = makeBookings(d.bookingStore, d.slotStore, registry, access, { clock, ...secrets ?? d.bookingSecrets, simulator:true });
  const h = makeHospitalityServices(store, access, { clock, registry, images:d.imageObjects, workforce:async institution=> users.filter(a=>a.assignments.some(x=>x.institution===institution)) });
  const funds = makeFunds(fundStore, access, { clock, registry, policies: fundPolicyFixtures });
  const supervisor = 'ticketing-supervisor', setup = 'module-supervisor', eo = 'executive-officer', cashier = 'cashier', desk = 'accommodation-worker', meal = 'meal-worker';
  const reason = 'Synthetic historical opening for Nanjungudu Temple';
  at = new Date(first + 3600000);
  const item = await tickets.create(supervisor,{name:'Morning Darshan',kind:'darshan'});
  const price = await tickets.propose(supervisor,{item:item.id,amount:'50',effectiveOn:istDay(at),reason});
  await tickets.approve(eo,{tariff:price.id,reason});
  await offers.submit(eo,{item:item.id,reason});
  await offers.decide('catalogue-reviewer',{item:item.id,submission:currentSubmission(ticketingStore.items.get(item.id)!),decision:'approve',reason});
  const core = h.accommodation.core;
  for (const module of ['accommodation','procurement','maintenance'] as const) if ((await core.moduleOf(established,module)).state !== 'active') {
    const change = await core.proposeModule("registry-operator",{temple:established,module,state:"active",reason});
    await core.decideModule("registry-approver",{change:change.id,decision:"approve",reason});
  }
  const offering = await h.prasada.createOffering(setup,{code:'ANNA',name:'Anna dana lunch',kind:'meal',unit:'plate',charge:'free',perReservationLimit:5});
  const facility = await h.accommodation.createFacility(setup,{code:'GUEST',name:'Pilgrim rest house',location:'East gate'});
  const room = await h.accommodation.createRoomType(setup,{facility:facility.id,code:'FAMILY',name:'Family room',units:4,maxGuests:4,charge:'free'});
  const cook = 'kitchen-lead', buyer = 'procurement-officer', approver = eo;
  const rice = await h.kitchen.createIngredient(cook,{code:'RICE',name:'Sona masuri rice',unit:'g'});
  const guests = ['Srinivas Rao','Shilpa Shetty','Mahesh Hegde','Gayathri Bhat','Ravi Gowda','Uma Kulkarni'];
  let n = 0;
  for (let day = '2025-12-01'; day <= istDay(now); day = addDays(day, 7)) {
    at = new Date(day+'T05:00:00+05:30');
    if (at > now) break;
    const qty = 1 + n++ % 4;
    const slot = await slots.createSlot(supervisor,{ item:item.id, date:day, start:'06:00',end:'08:00',capacity:'100' });
    const { hold } = await slots.createHold(cashier,{slot:slot.id,quantity:qty,requestKey:randomUUID()});
    const order = await bookings.createOrder(cashier,{hold:hold.id});
    const raw = JSON.stringify({eventId:'evt_'+randomUUID().replaceAll('-',''),currency:'INR',status:'captured',occurredAt:at.toISOString(),orderId:order.id,temple:temple.registryCode,amountMinor:order.amountMinor});
    await bookings.callback(raw,signCallback((secrets ?? d.bookingSecrets).paymentSecret,raw));
    await funds.issueDonation('donation-counter-worker',{ requestKey:randomUUID(), fund:n%2?'general':'annadana',amount:String(100*qty+1),mode:'cash',donorKind:'named',donor:{name:guests[n%6]} });
    const { booking } = await h.accommodation.book(desk,{requestKey:randomUUID(),roomType:room.id,checkIn:day,checkOut:addDays(day,1),rooms:1,guests:qty,guest:{name:guests[n%6],phone:'9000012345'}});
    await h.accommodation.checkIn(desk,{booking:booking.id,roomLabels:'201'});
    const lunch = await h.prasada.createSlot(setup,{offering:offering.id,date:day,start:'06:00',end:'22:00',capacity:100});
    // Phase 7: with Procurement and Stores active the kitchen receives stock only through stores: request, approval, delivery, independent count, issue, acknowledgement.
    { const keeper = 'asset-custodian';
      const pr = (await h.stores.createRequest(cook,{requestKey:randomUUID(),ingredient:rice.id,quantity:1000,purpose:'Weekly rice for Anna dana',requiredBy:addDays(day,2)})).request;
      await h.stores.decideRequest(approver,{request:pr.id,decision:'approve',reason});
      const g = (await h.stores.receive(keeper,{request:pr.id,requestKey:randomUUID(),supplier:'Mysuru Rice Cooperative',supplierRef:'DN-'+n,supplierLot:'RICE-'+n,receivedQty:1000,acceptedQty:1000,rejectedQty:0,expiresOn:addDays(day,5)})).receipt;
      await h.storesLedger.verifyReceipt(cook,{receipt:g.id,counted:1000,note:'Counted on delivery'});
      const iss = (await h.stores.issue(keeper,{storesLot:g.storesLotId,quantity:1000,requestKey:randomUUID()})).issue;
      await h.storesOps.acknowledge(cook,{issue:iss.id,receivedQty:1000}); }
    const plan = await h.kitchen.createPlan(cook,{slot:lunch.id,shift:'midday',plannedQty:qty,menu:[{ingredient:rice.id,perUnit:100}]});
    at = new Date(day+'T12:00:00+05:30');
    if(at > now) break;
    const made = await h.kitchen.produce(cook,{plan:plan.id,quantity:qty});
    // Phase 6: a batch is served only after someone other than its cook releases it.
    await h.kitchen.quality(setup,{batch:made.id,action:'release',checks:{0:'on',1:'on',2:'on'},lab:'not_required'});
    const { coupon } = await h.prasada.issue(meal,{requestKey:randomUUID(),slot:lunch.id,quantity:qty});
    at = new Date(day+'T12:30:00+05:30');
    if (at <= now) {
      await h.prasada.fulfil(meal,{coupon:coupon.number,requestKey:randomUUID()});
      await h.accommodation.checkOut(desk,{booking:booking.id});
    }
  }
  at = now;
  await slots.closeEnded();
  const today = istDay(now), p = h.procurement;
  const {vendor} = await h.tenders.registerVendor(buyer,{requestKey:randomUUID(),name:'Mysuru Rice Cooperative',registrationRef:'SYN-REG-3159',city:'Mysuru',categories:'goods'});
  await h.tenders.verifyVendor(approver,{vendor:vendor.id,outcome:'verified',note:'Synthetic local verification'});
  const {budget} = await p.recordBudget('accountant',{requestKey:randomUUID(),head:'KITCHEN',name:'Kitchen provisions',amount:40000});
  await p.decideBudget(approver,{budget:budget.id,decision:'approve',reason});
  const {indent} = await p.raiseIndent(cook,{requestKey:randomUUID(),budget:budget.id,purpose:'Anna dana rice for the week',requiredBy:addDays(today,10),lines:'ingredient:'+rice.id+'; 10000; 0.50'});
  await p.decideIndent(approver,{indent:indent.id,decision:'approve',reason});
  const {quote} = await p.recordQuote(buyer,{requestKey:randomUUID(),indent:indent.id,vendor:vendor.id,quoteRef:'Q-SYN-3159',conflict:'none',validUntil:addDays(today,20),rates:{1:'0.50'}});
  const {order} = await p.prepareOrder(buyer,{requestKey:randomUUID(),indent:indent.id,quote:quote.id});
  await p.decideOrder(approver,{order:order.id,decision:'approve',reason:'Single quotation below the value'});
  const worker = await actor('works-contractor');
  const wo = [...store.data.workOrders.values()].find(x=>x.institution===established)!;
  await h.assets.assign('maintenance-supervisor',{workOrder:wo.id,assignee:worker.personId+'|'+worker.assignment.id});
  await h.assets.attachEvidence('works-contractor',{purpose:'repair',workOrder:wo.id},'image/jpeg',syntheticPhoto(69));
  await h.assets.recordRepair('works-contractor',{workOrder:wo.id,summary:'Serviced faulty components and tested operation',conditionAfter:'good'});
  await h.assets.signOff('works-certifier',{workOrder:wo.id,decision:'approve',note:'Verified after service at the temple'});
  await h.maintenanceBills.submit('works-contractor',{workOrder:wo.id,requestKey:randomUUID(),vendorInvoiceRef:'INV-SYN-3159',labour:4000,materials:1000});
  for (let i=1;i<=7;i++) await slots.createSlot(supervisor,{item:item.id,date:addDays(today,i),start:'06:00',end:'08:00',capacity:'100'});
  running=!!preview;
  return { d, users, temples, item, price, n };
}
