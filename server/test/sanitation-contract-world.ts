// The Cleanliness and sanitation world shared by the role contract (test/sanitation-ui-contract.test.ts) and the local screen preview
// (dev/browser/sanitation-preview.ts): a test temple with a record in every state a sanitation screen can show (checklists waiting, approved, sent
// back and replaced; areas with rooms and assets; rounds scheduled, late, awaiting inspection, being fixed, awaiting a recheck, closed, reopened and
// cancelled; fixes open, done and verified, one of them a repair; contractor engagements, invoices and payouts; supplies; sensors; messages), and
// a signed-in session for every role that opens those pages. Synthetic data only. Clock: Sunday 2027-01-10 10:00 IST at the start.
import { demoGrantApprover, demoModuleAdmin, demoRegistryApprover, demoRegistryOperator } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { addDays } from '../src/hospitality-core.ts';
import { syntheticPhoto } from '../dev/sanitation-demo.ts';
import { opsWorld } from './sanitation-ops-world.ts';

export type Names = Map<string, string>;

export async function sanitationContractWorld() {
  const x = await opsWorld();
  const { w, h, ok } = x;
  const names: Names = new Map();
  const n = (id: string, label: string) => { names.set(id, '{' + label + '}'); return id; };
  const today = w.today;

  // ---- Checklists: approved v1, one waiting for approval, one sent back. ----
  const toilet = await x.checklist('a');                                   // TOILET v1, approved
  n(toilet.id, 'checklist approved');
  const rooms = await x.checklist('a', 'ROOMS', 'Corridors swept; photo\nNo pest activity; critical\nLinen store tidy');
  const rejected = (await ok(h.request('/v1/sanitation/checklists', x.drafter.a, { requestKey: w.next('chk'), code: 'KITCHEN', title: 'Synthetic kitchen checklist', items: 'Counters wiped\nDrains clear; critical', reason: 'Synthetic kitchen checklist' }))).checklist;
  await ok(h.request('/v1/sanitation/checklists/decide', x.approver.a, { checklist: rejected.id, decision: 'reject', note: 'Needs a photo item (synthetic)' }), 200);
  n(rejected.id, 'checklist sent back');
  const waiting = (await ok(h.request('/v1/sanitation/checklists', x.drafter.a, { requestKey: w.next('chk'), code: 'TOILET', title: 'Synthetic toilet checklist, new version', items: 'Floors dry and clean; photo\nSoap and water available; critical\nTaps and flush working\nWaste bins emptied\nMirrors wiped', reason: 'Added the mirrors' }))).checklist;
  n(waiting.id, 'checklist waiting');

  // ---- Areas: a toilet block, a guest block with a room, a water point with an asset, one retired. ----
  const rt = await w.rooms('a', 1);
  const room = (await ok(h.request('/v1/accommodation/rooms', w.officer.a, { roomType: rt.paid.id, label: '201' }))).room;
  const asset = (await ok(h.request('/v1/assets/register', x.clerk, { requestKey: w.next('ast'), name: 'Water cooler', category: 'plumbing', location: 'North gate', condition: 'fair', serialNumber: 'SYN-WC-' + w.next('s').slice(-6) }))).asset;
  const mk = (fields: Record<string, unknown>) => x.area('a', fields);
  const toiletArea = await mk({ code: 'TOILET-N', name: 'North gate toilets', checklistCode: 'TOILET' });
  const block = await mk({ code: 'BLOCK-A', name: 'Guest house block', category: 'accommodation', checklistCode: 'ROOMS', rooms: [room.id], location: 'Guest house' });
  const water = await mk({ code: 'WATER-1', name: 'North drinking water point', category: 'water-points', checklistCode: 'TOILET', assets: [asset.id], location: 'North gate' });
  const grounds = await mk({ code: 'GROUND-1', name: 'Outer grounds', category: 'open-grounds', checklistCode: 'TOILET', location: 'Car park side' });
  const kitchenArea = await mk({ code: 'KITCH-1', name: 'Annadana hall', category: 'kitchen', checklistCode: 'TOILET', location: 'Behind the kitchen' });
  const old = await mk({ code: 'OLD-1', name: 'Old well yard', category: 'open-grounds', checklistCode: 'TOILET', location: 'West side' });
  await ok(h.request('/v1/sanitation/areas/update', x.officer.a, { area: old.id, version: old.version, status: 'retired', reason: 'Yard closed (synthetic)' }), 200);
  for (const [a, label] of [[toiletArea, 'area toilets'], [block, 'area guest block'], [water, 'area water'], [grounds, 'area grounds'], [kitchenArea, 'area kitchen'], [old, 'area retired']] as const) n(a.id, label);

  // ---- Rounds. Start 10:15 today (the clock is at 10:00 until the rounds have started). ----
  const cleaner = await x.pick('demo-cleaner');
  const at = (a: { id: string }, fields: Record<string, unknown> = {}) => x.once(a.id, { assignee: cleaner, times: '10:15', dueMinutes: '30', ...fields });
  const rSub = await at(toiletArea);                                       // recorded, awaiting inspection
  const rFix = await at(block);                                            // inspected: fixes open
  const rDone = await at(grounds);                                         // fixes done, awaiting recheck
  const rClosed = await at(kitchenArea);                                   // closed
  const rRepair = await at(water);                                         // a repair through a work order
  const rLate = await x.once(toiletArea.id, { assignee: cleaner, times: '10:30', dueMinutes: '15' });   // never cleaned: overdue
  const rLater = await x.once(grounds.id, { assignee: cleaner, times: '17:00', dueMinutes: '60' });       // later today
  const rFree = await x.once(kitchenArea.id, { times: '16:00', dueMinutes: '60' });                       // nobody has it yet
  const rCancel = await x.once(water.id, { assignee: cleaner, times: '15:00', dueMinutes: '60' });
  await ok(h.request('/v1/sanitation/rounds/cancel', x.supervisor.a, { round: rCancel.id, category: 'area-closed', reason: 'Water point closed for repair (synthetic)' }), 200);
  const rOther = await x.once(block.id, { assignee: cleaner, times: '13:00', dueMinutes: '60', date: addDays(today, 1) });
  x.minutes(20);                                                            // 10:20: the 10:15 rounds have started
  const recSub = await x.record(rSub);
  const recFix = await x.record(rFix);
  const recDone = await x.record(rDone);
  const recClosed = await x.record(rClosed);
  const recRepair = await x.record(rRepair);

  // Inspections: closed round, rounds with fixes (a repair among them), a critical failure that holds the room.
  await ok(x.inspect(recClosed), 200);
  const own = await x.pick('demo-cleaner', x.supervisor.a, 'owners');
  const maint = await x.pick('demo-maintenance-supervisor', x.supervisor.a, 'owners');
  const insFix = await ok(x.inspect(recFix, { i2: { owner: own, itemNote: 'Cockroaches seen in the bathroom' }, i3: { severity: 'minor', owner: own, itemNote: 'Linen store not cleaned' } }), 200);
  const insDone = await ok(x.inspect(recDone, { i3: { severity: 'major', owner: own, itemNote: 'Standing water by the drain' } }), 200);
  const insRepair = await ok(x.inspect(recRepair, { i3: { severity: 'major', owner: maint, kind: 'repair', asset: asset.id, itemNote: 'Cooler tap leaking' } }), 200);
  const [fixCritical, fixMinor] = insFix.actions as { id: string }[];
  const fixDone = insDone.actions[0] as { id: string };
  await ok(x.photo({ purpose: 'corrective', action: fixDone.id }, x.cleaner.a, 4));
  await ok(x.complete(fixDone.id), 200);                                  // done: the round waits for a recheck
  n(fixCritical.id, 'fix open critical'); n(fixMinor.id, 'fix open minor'); n(fixDone.id, 'fix done'); n(insRepair.actions[0].id, 'fix repair');
  // A round reopened after it closed (a devotee complaint), and one closed after a recheck.
  const rReopen = await at(toiletArea, { times: '10:45', dueMinutes: '30' });
  x.minutes(30);
  const recReopen = await x.record(rReopen);
  await ok(x.inspect(recReopen), 200);
  await ok(h.request('/v1/sanitation/rounds/reopen', x.supervisor.a, { round: rReopen.id, requestKey: w.next('reo'), category: 'devotee-complaint', reason: 'A devotee reported a smell at the north toilets' }), 200);

  // ---- Contractor engagements, crew rounds, invoices and payouts. ----
  const contract = await x.engagement('a', [grounds.id, kitchenArea.id]);
  n(contract.id, 'engagement active');
  const draftedContract = (await ok(h.request('/v1/sanitation/contracts', x.drafter.a, { requestKey: w.next('ctr'), code: 'SYN-CREW-9', vendorName: 'Second Synthetic Services', vendorRef: 'SYN-VND-9',
    areas: [toiletArea.id], ratePerRoundMinor: 15000, validFrom: addDays(today, -1), validTo: addDays(today, 30), reason: 'Synthetic second engagement' }), 201)).contract;
  n(draftedContract.id, 'engagement waiting');
  await x.closedCrewRound(grounds.id); await x.closedCrewRound(kitchenArea.id);
  const inv1 = (await ok(x.invoice(contract.id, 50000, 'VND-INV-001'), 201)).invoice;            // paid
  await ok(x.decideInvoice(inv1.id), 200);
  await ok(x.release(inv1.id), 200);
  x.h.advance(61_000);
  await x.demo.hospitality.sanitationContracts.sweep();
  await x.closedCrewRound(grounds.id); await x.closedCrewRound(kitchenArea.id);
  const inv2 = (await ok(x.invoice(contract.id, 50000, 'VND-INV-002'), 201)).invoice;            // payout failed
  await ok(x.decideInvoice(inv2.id), 200);
  x.payout.script('permanent');
  await ok(x.release(inv2.id), 200);
  await x.closedCrewRound(grounds.id);
  const inv3 = (await ok(x.invoice(contract.id, 25000, 'VND-INV-003'), 201)).invoice;            // waiting for the finance approver
  await x.closedCrewRound(kitchenArea.id);
  const inv4 = (await ok(x.invoice(contract.id, 25000, 'VND-INV-004'), 201)).invoice;            // approved, ready to pay
  await ok(x.decideInvoice(inv4.id), 200);
  for (const [i, label] of [[inv1, 'invoice paid'], [inv2, 'invoice payout failed'], [inv3, 'invoice waiting'], [inv4, 'invoice approved']] as const) n(i.id, label);

  // ---- Supplies: one item well stocked and issued to a round, one low. ----
  const phenyl = (await ok(h.request('/v1/sanitation/stock/items', x.storekeeper.a, { requestKey: w.next('itm'), code: 'PHENYL', name: 'Phenyl floor cleaner', unit: 'litre', lowStockAt: 5 }), 201)).item;
  const brooms = (await ok(h.request('/v1/sanitation/stock/items', x.storekeeper.a, { requestKey: w.next('itm'), code: 'BROOM', name: 'Brooms', unit: 'piece', lowStockAt: 10 }), 201)).item;
  await ok(h.request('/v1/sanitation/stock/receive', x.storekeeper.a, { requestKey: w.next('rcv'), item: phenyl.id, quantity: 40, supplierLot: 'LOT-2027-001' }), 201);
  await ok(h.request('/v1/sanitation/stock/receive', x.storekeeper.a, { requestKey: w.next('rcv'), item: brooms.id, quantity: 6, supplierLot: 'LOT-2027-002' }), 201);
  await ok(h.request('/v1/sanitation/stock/issue', x.storekeeper.a, { requestKey: w.next('iss'), item: phenyl.id, round: rLate.id, quantity: 10 }), 201);
  await ok(h.request('/v1/sanitation/stock/consume', x.cleaner.a, { requestKey: w.next('con'), item: phenyl.id, round: rLate.id, quantity: 4 }), 201);
  n(phenyl.id, 'item phenyl'); n(brooms.id, 'item brooms');

  // ---- A sensor that has breached twice (a round opened by it) and one that is quiet. ----
  const sensorKey = (async (code: string, fields: Record<string, unknown>) => {
    const r = await ok(h.request('/v1/sanitation/sensors', x.officer.a, { requestKey: w.next('sen'), code, name: 'Synthetic sensor ' + code, kind: 'bin-fill', area: grounds.id, op: 'gt', threshold: 80, severity: 'major', action: 'inspection', ...fields }), 201);
    return { sensor: r.sensor as { id: string }, key: r.deviceKey as string };
  });
  const s1 = await sensorKey('BIN-1', {}), s2 = await sensorKey('BIN-2', { area: kitchenArea.id, action: 'corrective-action', owner: own });
  const stamp = () => new Date(h.clock().getTime()).toISOString();
  await x.reading(s1.key, { seq: 1, value: 40, measuredAt: stamp() });
  await x.reading(s1.key, { seq: 2, value: 90, measuredAt: stamp() });
  await x.reading(s1.key, { seq: 3, value: 92, measuredAt: stamp() });
  await x.reading(s2.key, { seq: 1, value: 30, measuredAt: stamp() });
  n(s1.sensor.id, 'sensor breached'); n(s2.sensor.id, 'sensor quiet');

  // ---- Time moves on: the 10:30 round is never cleaned and becomes overdue; messages are delivered. ----
  x.minutes(75);                                                              // 12:05
  await x.demo.hospitality.sweep();
  await x.demo.hospitality.rituals.deliver();
  const ids: Record<string, string> = { toiletArea: toiletArea.id, block: block.id, water: water.id, grounds: grounds.id, kitchenArea: kitchenArea.id, old: old.id,
    rSub: rSub.id, rFix: rFix.id, rDone: rDone.id, rClosed: rClosed.id, rRepair: rRepair.id, rLate: rLate.id, rLater: rLater.id, rFree: rFree.id, rCancel: rCancel.id, rReopen: rReopen.id, rOther: rOther.id,
    toilet: toilet.id, rooms: rooms.id, rejected: rejected.id, waiting: waiting.id, fixCritical: fixCritical.id, fixMinor: fixMinor.id, fixDone: fixDone.id, fixRepair: insRepair.actions[0].id,
    contract: contract.id, draftedContract: draftedContract.id, inv1: inv1.id, inv2: inv2.id, inv3: inv3.id, inv4: inv4.id, phenyl: phenyl.id, brooms: brooms.id, s1: s1.sensor.id, s2: s2.sensor.id };
  for (const [k, id] of Object.entries(ids)) if (!names.has(id)) names.set(id, '{' + k + '}');

  // ---- The roles a live temple runs on: the sanitation administrator and the EO with final decisions (the laptop temple). ----
  w.minute();
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true, true), id: role + '@final' }; h.accounts.get(login)!.assignments.push(a); return a.id; };
  const administrator = await h.signIn(demoModuleAdmin, seat(demoModuleAdmin, 'sanitation-administrator'));
  const finalOfficer = await h.signIn(demoGrantApprover, seat(demoGrantApprover, 'executive-officer'));
  w.minute();
  // Ministry rule path: one version proposed (waits for a reviewer), one reviewed (waits for the department's decision).
  const operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state');
  const regApprover = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
  const propose = async (rule: string) => (await ok(h.request('/v1/hospitality/rules/propose', operator, { rule, jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for ' + rule + ' (local verification only).', parameters: {}, reason: 'Synthetic fixture' }))).version;
  await propose('SN-2');
  const v3 = await propose('SN-3');
  await ok(h.request('/v1/hospitality/rules/review', regApprover, { version: v3.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
  const sessions: Record<string, string> = {
    administrator, finalOfficer, officer: x.officer.a, approver: x.approver.a, self: x.selfDraftApprover, supervisor: x.supervisor.a, inspector: x.inspector.a, accSupervisor: x.accSupervisor,
    cleaner: x.cleaner.a, secondCleaner: x.second.a, crew: x.crew.a, crew2: x.crew2.a, outsider: x.outsider.a, accountant: x.accountant.a, financeApprover: x.financeApprover.a,
    storekeeper: x.storekeeper.a, maintenance: x.maintenance, worker: x.worker, otherTempleSupervisor: x.supervisor.b, otherOfficer: x.officer.b,
    ministry1: x.ministry1, ministry2: x.ministry2, state: x.state, ruleDecider: x.ruleDecider, operator, regApprover,
  };
  const records = { toilet, rooms, rejected, waiting, toiletArea, block, water, grounds, kitchenArea, old, rSub, rFix, rDone, rClosed, rRepair, rLate, rLater, rFree, rCancel, rReopen, rOther,
    fixCritical, fixMinor, fixDone, fixRepair: insRepair.actions[0] as { id: string }, contract, draftedContract, inv1, inv2, inv3, inv4, phenyl, brooms, s1: s1.sensor, s2: s2.sensor };
  return { x, h, w, names, sessions, records, temple: w.temple('a'), code: w.code('a'), today, ids };
}
