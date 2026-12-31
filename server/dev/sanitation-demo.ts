// Opt-in local demo seed for cleanliness and sanitation (module 12), through the real services: the module activated at temples A and B by
// the two-person Ministry decision; SN-1 … SN-12 approved as labelled SYNTHETIC FIXTURES (order reference SYNTHETIC-FIXTURE/SN-n, never
// departmental, never production-eligible) at their proposed values; cleaning areas (temple A's accommodation block linked to three registered
// rooms, its toilet block linked to a registered asset); checklists drafted by the executive officer and approved by a different person with
// policy approval power; then rounds across yesterday and the coming week: one passed and closed (then reopened today on a devotee
// complaint), one failed with a cleaning action and a repair through a maintenance work order, one with a critical failure that holds the
// accommodation rooms and whose action is now overdue, one missed, and at temple B a round taken through failure, correction and independent
// reinspection to closure. The escalation sweep runs at the end. Photos are synthetic generated images. Never in tests or production:
// MYPRAYER_DEMO_SANITATION_SEED=local with the local demo flags.
import type { FundAccess } from '../src/fund-core.ts';
import { addDays, istInstant } from '../src/hospitality-core.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityServicesOptions } from '../src/hospitality-services.ts';
import type { HospitalityStore } from '../src/hospitality-store.ts';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import type { Assignment } from '../src/roles.ts';
import { sanitationDefaults, sanitationRules } from '../src/sanitation-policy.ts';
import { istDay } from '../src/settlement.ts';
import { assignmentFor, state } from './roster.ts';

export function demoSanitationSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_SANITATION_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}
// A synthetic photo (generated gradient, no camera, no location).
export const syntheticPhoto = (seed: number) => encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => ((Math.floor(i / 3) % 320) * 255 / 320 + seed * 37) & 255) }, 85);

type Temple = { id: string; stateScope: string; jurisdiction: string };
type People = { operator: string; approver: string; decider: string; officer: string; checklistApprover: string; supervisor: string; inspector: string; cleaner: string;
  secondCleaner: string; clerk: string; maintenance: string; crew?: string; accountant?: string; financeApprover?: string; crewCode?: string; crewVendor?: string };
export const sanitationChecklistsFixture: Record<string, { title: string; items: string }> = {
  SANCTUM: { title: 'Sanctum surrounds and prakara (synthetic)', items: 'Prakara floor swept and mopped; photo\nNo oil or flower waste near the steps\nDrains around the sanctum clear; critical\nLamps and stands wiped' },
  TOILET: { title: 'Toilet and wash block (synthetic)', items: 'Floors dry and clean; photo\nSoap and water available; critical\nTaps and flush working\nWaste bins emptied' },
  ROOMS: { title: 'Accommodation block corridors and rooms (synthetic)', items: 'Corridors swept and mopped\nNo pest activity in rooms; critical\nBathrooms cleaned and dry; photo\nLinen store tidy' },
  QUEUE: { title: 'Queue complex (synthetic)', items: 'Railings wiped\nFloor swept and mopped; photo\nDrinking water points clean; critical' },
};

export async function seedSanitation(store: HospitalityStore, options: HospitalityServicesOptions, temples: Temple[], people: People) {
  const clock = options.clock ?? (() => new Date());
  const now = clock(), today = istDay(now), y = addDays(today, -1);
  const [a, b] = temples;
  if (!a || !b || (await store.find('sanitationAreas', { institution: a.id })).length) return { temples: temples.slice(0, 2).map(t => t.id) };
  // The seed acts up to 3 days in the past; synthetic roster assignments start 24 h ago, so the seed's own copies start 30 days ago.
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const backdate = (x: Assignment): Assignment => ({ ...x, validFrom: since, ...(x.authority ? { authority: x.authority.map(g => ({ ...g, validFrom: since })) } : {}) });
  const as = (role: string, place: Parameters<typeof assignmentFor>[1]) => backdate(assignmentFor(role, place));
  const actors: Record<string, unknown> = {
    operator: { personId: people.operator, assignment: as('registry-operator', { institution: state }), synthetic: true },
    decider: { personId: people.decider, assignment: as('registry-approver', { institution: state }), synthetic: true },
  };
  for (const t of temples.slice(0, 2)) {
    const place = { institution: t.id, jurisdiction: t.jurisdiction };
    actors['approver@' + t.jurisdiction] = { personId: people.approver, assignment: { ...as('registry-approver', { institution: state, jurisdiction: t.jurisdiction }), id: 'registry-approver@' + t.jurisdiction }, synthetic: true };
    for (const [k, person, role] of [['officer', people.officer, 'executive-officer'], ['admin', people.checklistApprover, 'appointed-administrator'], ['supervisor', people.supervisor, 'sanitation-supervisor'],
      ['inspector', people.inspector, 'sanitation-supervisor'], ['cleaner', people.cleaner, 'cleaning-attendant'], ['cleaner2', people.secondCleaner, 'cleaning-attendant'], ['clerk', people.clerk, 'asset-custodian'],
      ['maintenance', people.maintenance, 'maintenance-supervisor'], ...(people.accountant ? [['accountant', people.accountant, 'accountant'] as const] : []),
      ...(people.financeApprover ? [['finance', people.financeApprover, 'finance-approver'] as const] : [])] as const) actors[k + '@' + t.id] = { personId: person, assignment: as(role, place), synthetic: true };
    // The contract crew member: a works-contractor assignment bound to the engagement code, linked to the vendor and an active roster entry.
    if (people.crew && people.crewCode && people.crewVendor) actors['crew@' + t.id] = { personId: people.crew, synthetic: true, assignment: { ...as('works-contractor', place), workOrderId: people.crewCode,
      contract: { vendor: people.crewVendor, rosterRef: 'SYN-ROSTER-' + people.crewCode, sponsorInstitution: t.id, endsOn: new Date(now.getTime() + 365 * 86_400_000), rosterActive: true, duties: ['cleaning rounds under the engagement'] } } };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const workforce = options.workforce ? async (institution: string) => (await options.workforce!(institution)).map(acc => ({ ...acc, assignments: acc.assignments.map(backdate) })) : undefined;
  const at = (when: Date) => makeHospitalityServices(store, access, { ...options, ...(workforce ? { workforce } : {}), clock: () => when });
  const ist = (day: string, hhmm: string) => istInstant(day, hhmm);
  let n = 0, photo = 0;
  const k = (p: string) => `demo-sanitation-${p}-${++n}`;
  const setup = at(new Date(now.getTime() - 3 * 86_400_000));
  // 1. Module activation (two-person Ministry decision) at A and B.
  for (const t of temples.slice(0, 2)) {
    const change = await setup.accommodation.core.proposeModule('operator', { temple: t.id, module: 'sanitation', state: 'active', reason: 'Seeded: sanitation pilot (synthetic)' });
    await setup.accommodation.core.decideModule('approver@' + t.jurisdiction, { change: change.id, decision: 'approve', reason: 'Seeded: approved for the local pilot (synthetic)' });
  }
  // 2. SN-1 … SN-12 at their proposed values as labelled synthetic fixtures (propose, review by a different person, decide by a third).
  for (const jurisdiction of [...new Set(temples.slice(0, 2).map(t => t.jurisdiction))]) {
    for (const r of sanitationRules) {
      const v = await setup.rules.propose('operator', { rule: r.id, jurisdiction, text: `SYNTHETIC FIXTURE (local demo only, not a departmental rule): ${r.rule}`.slice(0, 1200),
        parameters: Object.fromEntries(Object.keys(r.parameters).map(key => [key, (sanitationDefaults as unknown as Record<string, unknown>)[key]])), reason: 'Synthetic fixture for local verification' });
      await setup.rules.review('approver@' + jurisdiction, { version: v.id, recommendation: 'approve', note: 'Synthetic fixture review' });
      await setup.rules.decide('decider', { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + r.id, orderDate: addDays(today, -3),
        authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision for the local demo' });
    }
  }
  // 3. Temple A's accommodation block (facility, room type, three rooms) and a registered water cooler in the toilet block.
  const facility = await setup.accommodation.createFacility('officer@' + a.id, { code: 'SYN-YATRI', name: 'Yatri nivas (synthetic)', location: 'North gate' });
  const roomType = await setup.accommodation.createRoomType('officer@' + a.id, { facility: facility.id, code: 'SYN-DBL', name: 'Double room (synthetic)', units: '3', maxGuests: '2', charge: 'free' });
  const rooms = [];
  for (const label of ['101', '102', '103']) rooms.push(await setup.housekeeping.registerRoom('officer@' + a.id, { roomType: roomType.id, label }));
  const { asset } = await setup.assets.register('clerk@' + a.id, { requestKey: k('ast'), name: 'Drinking water cooler (synthetic)', category: 'plumbing', location: 'Toilet block, north gate', condition: 'fair', serialNumber: 'SYN-WC-0201' });
  // 4. Checklists (drafted by the executive officer, approved by a different person with policy approval power) and areas.
  const approved: Record<string, string> = {};
  for (const t of temples.slice(0, 2)) for (const code of t === a ? ['SANCTUM', 'TOILET', 'ROOMS'] : ['QUEUE', 'SANCTUM']) {
    const f = sanitationChecklistsFixture[code];
    const { checklist } = await setup.sanitation.draftChecklist('officer@' + t.id, { requestKey: k('chk'), code, title: f.title, items: f.items, reason: 'Seeded: first version for the pilot (synthetic)' });
    // The Executive Officer's own draft is approved at once and marked; only another person's draft waits for a decision.
    if (checklist.status === 'pending') await setup.sanitation.decideChecklist('admin@' + t.id, { checklist: checklist.id, decision: 'approve', note: 'Seeded: approved for use (synthetic)' });
    approved[t.id + code] = checklist.id;
  }
  const area = async (t: Temple, body: Record<string, unknown>) => (await setup.sanitation.createArea('officer@' + t.id, { requestKey: k('area'), ...body })).area;
  const sanctum = await area(a, { code: 'SANCTUM-1', name: 'Sanctum prakara', category: 'sanctum-surrounds', location: 'Inner prakara', checklistCode: 'SANCTUM' });
  const toilet = await area(a, { code: 'TOILET-N', name: 'North gate toilet block', category: 'toilets', location: 'North gate', checklistCode: 'TOILET', assets: [asset.id] });
  const block = await area(a, { code: 'ACC-YATRI', name: 'Yatri nivas rooms', category: 'accommodation', location: 'North gate', checklistCode: 'ROOMS', rooms: rooms.map(r => r.id) });
  const queue = await area(b, { code: 'QUEUE-1', name: 'Darshan queue complex', category: 'queue-complex', location: 'East entrance', checklistCode: 'QUEUE' });
  await area(b, { code: 'SANCTUM-1', name: 'Sanctum prakara', category: 'sanctum-surrounds', location: 'Inner prakara', checklistCode: 'SANCTUM' });

  // Helpers on a clock at a given IST time yesterday or today.
  const svc = (day: string, hhmm: string) => at(ist(day, hhmm)).sanitation;
  const once = async (t: Temple, areaId: string, day: string, start: string, who: string | null, dueMinutes = 60) =>
    (await svc(addDays(day, -1), '20:00').schedule('supervisor@' + t.id, { requestKey: k('sch'), area: areaId, repeat: 'once', date: day, times: start, dueMinutes: String(dueMinutes),
      ...(who ? { assignee: who } : {}) })).rounds[0];
  const photos = async (s: ReturnType<typeof svc>, who: string, q: Record<string, string>) => { await s.attachEvidence(who, q, 'image/jpeg', syntheticPhoto(++photo)); };
  const submit = async (t: Temple, round: { id: string; items: { ref: string; photo: boolean }[] }, day: string, hhmm: string, who: string, notDone: Record<string, string> = {}) => {
    const s = svc(day, hhmm);
    for (const i of round.items.filter(x => x.photo && !notDone[x.ref])) await photos(s, who + '@' + t.id, { purpose: 'completion', round: round.id, item: i.ref });
    const body: Record<string, unknown> = { round: round.id, requestKey: k('sub'), note: 'Seeded record (synthetic)' };
    for (const i of round.items) { if (notDone[i.ref]) body['itemNote.' + i.ref] = notDone[i.ref]; else body['done.' + i.ref] = 'yes'; }
    return (await s.submit(who + '@' + t.id, body)).round;
  };
  const inspect = async (t: Temple, round: { id: string; items: { ref: string }[] }, day: string, hhmm: string, who: string, fails: Record<string, Record<string, string>> = {}) => {
    const body: Record<string, unknown> = { round: round.id, requestKey: k('ins') };
    for (const i of round.items) {
      const f = fails[i.ref];
      body['result.' + i.ref] = f ? 'fail' : 'pass';
      if (f) for (const [key, value] of Object.entries(f)) body[key + '.' + i.ref] = value;
    }
    return svc(day, hhmm).inspect(who + '@' + t.id, body);
  };
  const owner = async (t: Temple, person: string) => (await svc(today, '00:00').choices('supervisor@' + t.id)).owners.find(o => o.personId === person)!;
  const cleanerOf = async (t: Temple, person: string) => { const c = (await svc(today, '00:00').choices('supervisor@' + t.id)).cleaners.find(x => x.personId === person)!; return c.personId + '|' + c.assignmentId; };
  const cleanerA = await cleanerOf(a, people.cleaner), cleaner2A = await cleanerOf(a, people.secondCleaner), cleaner2B = await cleanerOf(b, people.secondCleaner);
  const ownerOf = async (t: Temple, person: string) => { const o = await owner(t, person); return o.personId + '|' + o.assignmentId; };

  // Temple A, yesterday. Sanctum 06:00: recorded and passed (closed); reopened today on a devotee complaint.
  const r1 = await once(a, sanctum.id, y, '06:00', cleanerA);
  await submit(a, r1, y, '06:40', 'cleaner');
  await inspect(a, r1, y, '07:30', 'inspector');
  await at(now).sanitation.reopen('supervisor@' + a.id, { round: r1.id, requestKey: k('reo'), category: 'devotee-complaint', reason: 'Seeded: devotee reported oil spill on the prakara steps (synthetic)' });
  // Toilet block 07:00: soap missing (critical, cleaning by the cleaner) and the taps not working (repair through a maintenance work order).
  const r2 = await once(a, toilet.id, y, '07:00', cleanerA);
  await submit(a, r2, y, '07:50', 'cleaner');
  await inspect(a, r2, y, '09:00', 'inspector', {
    i2: { owner: await ownerOf(a, people.cleaner), itemNote: 'Soap dispensers empty at two basins (synthetic finding)' },
    i3: { severity: 'minor', owner: await ownerOf(a, people.maintenance), kind: 'repair', asset: asset.id, itemNote: 'Cooler tap leaking, flush in stall 2 not working (synthetic)' } });
  // Accommodation block 08:00: pest activity found (critical) → rooms held; the action owned by the second cleaner is now overdue.
  const r3 = await once(a, block.id, y, '08:00', cleaner2A);
  await submit(a, r3, y, '08:45', 'cleaner2');
  await inspect(a, r3, y, '10:00', 'inspector', { i2: { owner: await ownerOf(a, people.secondCleaner), itemNote: 'Cockroaches seen in room 102 bathroom (synthetic finding)' } });
  // Sanctum 18:00: never recorded (missed, escalated by the sweep).
  await once(a, sanctum.id, y, '18:00', cleanerA);
  // Temple B, yesterday: queue complex failed, corrected by the second cleaner, reinspected by the supervisor and closed.
  const q1 = await once(b, queue.id, y, '06:00', cleaner2B);
  await submit(b, q1, y, '06:50', 'cleaner2');
  const failed = await inspect(b, q1, y, '08:00', 'inspector', { i1: { severity: 'major', owner: await ownerOf(b, people.secondCleaner), itemNote: 'Railings sticky near the entrance (synthetic finding)' } });
  const fix = failed.actions[0];
  await photos(svc(y, '11:00'), 'cleaner2@' + b.id, { purpose: 'corrective', action: fix.id });
  await svc(y, '11:05').completeAction('cleaner2@' + b.id, { action: fix.id, note: 'Railings washed and wiped down (synthetic)' });
  await svc(y, '12:00').reinspect('supervisor@' + b.id, { round: q1.id, requestKey: k('rei'), ['result.' + fix.itemRef]: 'pass', note: 'Railings clean (synthetic)' });

  // ---- Operations (module 12 follow-up): contractor engagement and crew rounds, invoices and simulated payouts, consumables, sensors, SMS. All synthetic. ----
  const operations: Record<string, unknown> = {};
  if (people.crew && people.crewCode && people.crewVendor && people.accountant && people.financeApprover) {
    const eng = async (t: Temple, areas: string[]) => {
      const c = (await setup.sanitationContracts.draft('officer@' + t.id, { requestKey: k('ctr'), code: people.crewCode, vendorName: 'Synthetic Cleaning Services (fixture)', vendorRef: people.crewVendor, areas,
        ratePerRoundMinor: 25000, validFrom: addDays(today, -2), validTo: addDays(today, 60), reason: 'Seeded: contract crew engagement (synthetic)' })).contract;
      return c.status === 'pending' ? (await setup.sanitationContracts.decideContract('admin@' + t.id, { contract: c.id, decision: 'approve', note: 'Seeded: approved for the local pilot (synthetic)' })).contract : c;
    };
    const engA = await eng(a, [toilet.id, sanctum.id]), engB = await eng(b, [queue.id]);
    const crewOf = async (t: Temple) => { const c = (await svc(today, '00:00').choices('supervisor@' + t.id)).crew.find(x => x.personId === people.crew)!; return c.personId + '|' + c.assignmentId; };
    const crewRound = async (t: Temple, areaId: string, hhmm: string, closeAt: string) => {
      const r = await once(t, areaId, y, hhmm, await crewOf(t));
      const [h, m] = hhmm.split(':').map(Number);
      await submit(t, r, y, `${String(h).padStart(2, '0')}:${String(m + 40).padStart(2, '0')}`, 'crew');
      await inspect(t, r, y, closeAt, 'inspector');
      return r;
    };
    const ca = [await crewRound(a, toilet.id, '12:00', '13:30'), await crewRound(a, toilet.id, '14:00', '15:30'), await crewRound(a, toilet.id, '16:00', '17:30')];
    await crewRound(b, queue.id, '12:00', '13:30');
    const fin = (when: Date) => at(when);
    // Temple A: the first two rounds invoiced, approved by a different person and paid through the simulated payout; the third left unbilled for the demo.
    const invA = (await fin(now).sanitationContracts.recordInvoice('accountant@' + a.id, { requestKey: k('inv'), contract: engA.id, vendorInvoiceRef: 'SYN-INV-0001', amountMinor: 50000, rounds: [ca[0].id, ca[1].id] })).invoice;
    await fin(now).sanitationContracts.decideInvoice('finance@' + a.id, { invoice: invA.id, decision: 'approve', note: 'Seeded: matched to the verified rounds (synthetic)' });
    await fin(now).sanitationContracts.release('accountant@' + a.id, { invoice: invA.id });
    // Temple B: an invoice matched and awaiting approval.
    const invB = (await fin(now).sanitationContracts.recordInvoice('accountant@' + b.id, { requestKey: k('inv'), contract: engB.id, vendorInvoiceRef: 'SYN-INV-0002', amountMinor: 25000 })).invoice;
    // Consumables.
    const stock = fin(now).sanitationStock;
    const item = async (t: Temple, code: string, name: string, unit: string, low: number, qty: number) => {
      const i = (await stock.createItem('clerk@' + t.id, { requestKey: k('itm'), code, name, unit, lowStockAt: low })).item;
      await stock.receive('clerk@' + t.id, { requestKey: k('rcv'), item: i.id, quantity: qty, supplierLot: 'SYN-LOT-' + code });
      return i;
    };
    const phenyl = await item(a, 'PHENYL', 'Phenyl floor cleaner (synthetic)', 'litre', 5, 10);
    await item(a, 'BROOM', 'Soft broom (synthetic)', 'piece', 2, 12);
    await item(a, 'BAGS', 'Waste bags (synthetic)', 'packet', 10, 40);
    await item(b, 'PHENYL', 'Phenyl floor cleaner (synthetic)', 'litre', 5, 20);
    await stock.issue('clerk@' + a.id, { requestKey: k('iss'), item: phenyl.id, round: r2.id, quantity: 8 });
    await stock.consume('cleaner@' + a.id, { requestKey: k('con'), item: phenyl.id, round: r2.id, quantity: 5 });
    // Sensors and their readings through the device entry point (keys are returned once; printed by the launcher for local device feeds).
    const sensors = fin(now).sanitationSensors;
    const sensorA = await sensors.register('officer@' + a.id, { requestKey: k('sen'), code: 'BIN-N01', name: 'Bin fill, north gate (synthetic)', kind: 'bin-fill', area: toilet.id, op: 'gt', threshold: 80, severity: 'major', action: 'inspection' });
    const sensorB = await sensors.register('officer@' + b.id, { requestKey: k('sen'), code: 'ODOUR-Q1', name: 'Odour, queue complex (synthetic)', kind: 'odour', area: queue.id, op: 'gt', threshold: 300, severity: 'major',
      action: 'corrective-action', owner: await ownerOf(b, people.secondCleaner) });
    const feed = async (key: string, seq: number, value: number) => sensors.ingest(key, { seq, value, measuredAt: new Date(now.getTime() - (10 - seq) * 1000).toISOString() });
    for (const [seq, value] of [[1, 42], [2, 85], [3, 91]] as const) await feed(sensorA.deviceKey!, seq, value);
    for (const [seq, value] of [[1, 120], [2, 410], [3, 420]] as const) await feed(sensorB.deviceKey!, seq, value);
    Object.assign(operations, { engagements: { a: engA.id, b: engB.id }, invoices: { paidA: invA.id, matchedB: invB.id }, sensorKeys: { 'BIN-N01@a': sensorA.deviceKey, 'ODOUR-Q1@b': sensorB.deviceKey }, items: { phenyl: phenyl.id } });
  }

  // The coming week: sanctum twice a day for a week at A (the cleaner), the rooms block each morning (unassigned), the queue complex daily at B.
  const ahead = svc(today, '00:00');
  const tomorrow = addDays(today, 1);
  await ahead.schedule('supervisor@' + a.id, { requestKey: k('sch'), area: sanctum.id, repeat: 'daily', date: tomorrow, until: addDays(today, 7), times: '06:00,14:00', dueMinutes: '60', assignee: cleanerA });
  await ahead.schedule('supervisor@' + a.id, { requestKey: k('sch'), area: block.id, repeat: 'daily', date: tomorrow, until: addDays(today, 4), times: '09:00', dueMinutes: '90' });
  await ahead.schedule('supervisor@' + b.id, { requestKey: k('sch'), area: queue.id, repeat: 'daily', date: tomorrow, until: addDays(today, 7), times: '07:00', dueMinutes: '60', assignee: cleaner2B });
  // Escalation sweep as of now (overdue rounds and actions move to supervisors and the executive officer).
  await makeHospitalityServices(store, access, { ...options, ...(workforce ? { workforce } : {}) }).sanitation.sweep();
  // Deliver the SMS copies through the local provider (inspectable there, with receipts arriving later).
  if (options.ritualDelivery) await at(clock()).rituals.deliver();
  return { temples: temples.slice(0, 2).map(t => t.id), areas: { sanctum: sanctum.id, toilet: toilet.id, block: block.id, queue: queue.id }, rooms: rooms.map(r => r.id), operations };
}
