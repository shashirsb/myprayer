// Opt-in local demo seed for pilgrim amenities (module 14), through the real services: the module activated at temples A and B by the two-person
// Ministry decision; AM-1 … AM-12 approved as labelled SYNTHETIC FIXTURES (order reference SYNTHETIC-FIXTURE/AM-n, never departmental, never
// production-eligible) at their proposed values; at temple A a footwear stand, a cloak room, a phone deposit, a bathing ghat, a rest hall, a tonsure
// hall, a parking lot and a vehicle-service desk, opened by the supervisor, with fees approved by a different person, deposits held under the
// attendant's custody, barbers on duty, an appointment and a walk-in, parked vehicles, an approved vehicle service with a booking, a published
// padayatra route and a pending fee proposal; at temple B a footwear stand with one deposit (to show the tenant boundary). Demo points are open
// around the clock so the local walkthrough works at any hour. Never in tests or production: MYPRAYER_DEMO_AMENITIES_SEED=local with the local flags.
import type { FundAccess } from '../src/fund-core.ts';
import { amenityDefaults, amenityRules } from '../src/amenities-policy.ts';
import { addDays } from '../src/hospitality-core.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityServicesOptions } from '../src/hospitality-services.ts';
import type { HospitalityStore } from '../src/hospitality-store.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { assignmentFor, state } from './roster.ts';

export function demoAmenitiesSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_AMENITIES_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}
type Temple = { id: string; stateScope: string; jurisdiction: string };
type People = { operator: string; approver: string; decider: string; officer: string; feeApprover: string; supervisor: string; attendant: string; parking: string; barber: string; secondBarber: string };
export const amenityStationsSeeded = { counter: 'syn-amenity-01', second: 'syn-amenity-02', parking: 'syn-parking-01' } as const;

export async function seedAmenities(store: HospitalityStore, options: HospitalityServicesOptions, temples: Temple[], people: People) {
  const clock = options.clock ?? (() => new Date());
  const now = clock(), today = istDay(now);
  const [a, b] = temples;
  if (!a || !b || (await store.find('amenityPoints', { institution: a.id })).length) return { temples: temples.slice(0, 2).map(t => t.id) };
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
    for (const [k, person, role] of [['officer', people.officer, 'executive-officer'], ['feeApprover', people.feeApprover, 'appointed-administrator'], ['supervisor', people.supervisor, 'module-supervisor'],
      ['barber', people.barber, 'ritual-worker']] as const) actors[k + '@' + t.id] = { personId: person, assignment: as(role, place), synthetic: true };
    // Counter attendants: the cashier role bound to the amenity station (the assignment ids match the demo personas in dev/demo.ts).
    const cashier = as('cashier', place);
    actors['attendant@' + t.id] = { personId: people.attendant, assignment: { ...cashier, station: amenityStationsSeeded.counter }, synthetic: true };
    actors['attendant2@' + t.id] = { personId: people.attendant, assignment: { ...cashier, id: cashier.id + '@amenity-02', station: amenityStationsSeeded.second }, synthetic: true };
    actors['parking@' + t.id] = { personId: people.parking, assignment: { ...cashier, station: amenityStationsSeeded.parking }, synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const workforce = options.workforce ? async (institution: string) => (await options.workforce!(institution)).map(acc => ({ ...acc, assignments: acc.assignments.map(backdate) })) : undefined;
  const at = (when: Date) => makeHospitalityServices(store, access, { ...options, ...(workforce ? { workforce } : {}), clock: () => when });
  let n = 0;
  const k = (p: string) => `demo-seed-${p}-${++n}`;
  const past = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const setup = at(past(3));
  // 1. Module activation (two-person Ministry decision) at A and B.
  for (const t of temples.slice(0, 2)) {
    const change = await setup.accommodation.core.proposeModule('operator', { temple: t.id, module: 'amenities', state: 'active', reason: 'Seeded: pilgrim amenities pilot (synthetic)' });
    await setup.accommodation.core.decideModule('approver@' + t.jurisdiction, { change: change.id, decision: 'approve', reason: 'Seeded: approved for the local pilot (synthetic)' });
  }
  // 2. AM-1 … AM-12 at their proposed values as labelled synthetic fixtures (propose, review by a different person, decide by a third).
  for (const jurisdiction of [...new Set(temples.slice(0, 2).map(t => t.jurisdiction))]) {
    for (const r of amenityRules) {
      const v = await setup.rules.propose('operator', { rule: r.id, jurisdiction, text: `SYNTHETIC FIXTURE (local demo only, not a departmental rule): ${r.rule}`.slice(0, 1200),
        parameters: Object.fromEntries(Object.keys(r.parameters).map(key => [key, (amenityDefaults as unknown as Record<string, unknown>)[key]])), reason: 'Synthetic fixture for local verification' });
      await setup.rules.review('approver@' + jurisdiction, { version: v.id, recommendation: 'approve', note: 'Synthetic fixture review' });
      await setup.rules.decide('decider', { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + r.id, orderDate: addDays(today, -3),
        authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision for the local demo' });
    }
  }
  // 3. Points at temple A (registered by the officer, opened by the supervisor), fees approved by a different person.
  const officer = 'officer@' + a.id, sup = 'supervisor@' + a.id, feeApprover = 'feeApprover@' + a.id;
  const hours = { opens: '00:00', closes: '23:59' };
  const point = async (t: Temple, fields: Record<string, unknown>) => {
    const p = (await setup.amenities.registerPoint('officer@' + t.id, { requestKey: k('amp'), location: 'East gate', station: amenityStationsSeeded.counter, ...hours, reason: 'Seeded amenity point (synthetic)', ...fields })).point;
    return (await setup.amenities.setStatus('supervisor@' + t.id, { point: p.id, status: 'open', reason: 'Seeded: opened for the demo' })).point;
  };
  const fee = async (p: { id: string }, unit: string, amount: string) => {
    await setup.amenities.proposeFee(officer, { point: p.id, unit, amount, reason: 'Seeded fee (synthetic)' });
    await setup.amenities.decideFee(feeApprover, { point: p.id, decision: 'approve', note: 'Seeded: fee approved (synthetic)' });
  };
  const fw = await point(a, { code: 'FW-A1', kind: 'footwear', name: 'East gate footwear stand', capacity: 200, accessible: 'true' });
  const cl = await point(a, { code: 'CL-A1', kind: 'baggage', name: 'Cloak room', capacity: 60 });
  const ph = await point(a, { code: 'PH-A1', kind: 'phone', name: 'Mobile phone deposit', capacity: 100, station: amenityStationsSeeded.second });
  const ghat = await point(a, { code: 'BG-A1', kind: 'bathing', name: 'Pushkarini bathing ghat', location: 'Temple tank', capacity: 40 });
  const rest = await point(a, { code: 'RH-A1', kind: 'rest', name: 'Pilgrim rest hall', location: 'North street', capacity: 60, accessible: 'true' });
  const hall = await point(a, { code: 'TN-A1', kind: 'tonsure', name: 'Kalyana katte', location: 'South corridor', capacity: 6 });
  const lot = await point(a, { code: 'PK-A1', kind: 'parking', name: 'Parking field', location: 'Outer ring road', classes: 'two-wheeler:120, car:60, bus:8', station: amenityStationsSeeded.parking });
  const desk = await point(a, { code: 'VS-A1', kind: 'vehicle', name: 'Vahana pooja mantapa', location: 'Parking field', station: amenityStationsSeeded.parking });
  await fee(cl, 'item', '10');
  await fee(lot, 'car', '30');
  await fee(lot, 'bus', '100');
  await fee(lot, 'two-wheeler', '10');
  await fee(rest, 'person', '20');
  // A pending fee proposal (the approval workflow in the Fees drawer).
  await setup.amenities.proposeFee(officer, { point: fw.id, unit: 'token', amount: '2', reason: 'Seeded: proposed token fee (synthetic)' });
  // 4. Today at the counters.
  const run = at(now);
  const attendant = 'attendant@' + a.id, attendant2 = 'attendant2@' + a.id, parking = 'parking@' + a.id;
  await run.amenities.takeCharge(attendant, { point: fw.id });
  await run.amenities.takeCharge(attendant, { point: cl.id });
  await run.amenities.takeCharge(attendant2, { point: ph.id });
  for (const [items, description] of [[2, 'Two pairs of sandals'], [1, 'One pair of shoes'], [4, 'Family footwear in a cloth bag']] as const)
    await run.amenities.deposit(attendant, { point: fw.id, requestKey: k('adp'), items, description });
  await run.amenities.deposit(attendant, { point: cl.id, requestKey: k('adp'), items: 1, description: 'Blue suitcase with a red tag', payment: { mode: 'cash' } });
  await run.amenities.deposit(attendant2, { point: ph.id, requestKey: k('adp'), items: 1, description: 'One phone, black cover', seal: 'SEAL-DEMO-0001' });
  await run.amenityOps.visits.enter(attendant, { point: rest.id, persons: 3, requestKey: k('avs'), payment: { mode: 'upi', reference: 'SYNUPI000001' } });
  await run.amenityOps.visits.enter(attendant, { point: ghat.id, persons: 5, requestKey: k('avs') });
  // Tonsure: two barbers on duty today and tomorrow; a walk-in in the chair of the first barber; an appointment later (today if a slot is left).
  for (const d of [today, addDays(today, 1)]) await run.amenities.setBarbers(sup, { point: hall.id, day: d, barbers: [people.barber, people.secondBarber].join('\n') });
  // (No walk-in slot is open in the last half hour before midnight; the seed then skips it.)
  const walkIn = await run.amenityOps.tonsure.book(attendant, { point: hall.id, requestKey: k('atn'), walkIn: 'true', persons: 1, devoteeName: 'Synthetic devotee (walk-in)' }).catch(() => null);
  if (walkIn) await run.amenityOps.tonsure.checkIn(attendant, { appointment: walkIn.appointment.id, barber: people.barber });
  const nowMin = Math.floor(((now.getTime() + 19_800_000) % 86_400_000) / 60_000), next = Math.ceil((nowMin + 60) / 30) * 30;
  const later = next + 30 <= 23 * 60 + 59 ? { day: today, start: String(Math.floor(next / 60)).padStart(2, '0') + ':' + String(next % 60).padStart(2, '0') } : { day: addDays(today, 1), start: '06:00' };
  await run.amenityOps.tonsure.book(attendant, { point: hall.id, requestKey: k('atn'), ...later, persons: 1, devoteeName: 'Synthetic devotee (appointment)', phone: '9000030001' });
  // Parking and a vehicle service approved by a different person, with a booking for today.
  await run.amenityOps.parking.park(parking, { point: lot.id, vehicleClass: 'car', plate: 'KA 01 MP 1001', requestKey: k('apk'), payment: { mode: 'cash' } });
  await run.amenityOps.parking.park(parking, { point: lot.id, vehicleClass: 'bus', plate: 'KA 09 F 2002', requestKey: k('apk'), payment: { mode: 'upi', reference: 'SYNUPI000002' } });
  const sv = (await setup.amenityOps.services.proposeService(officer, { point: desk.id, requestKey: k('avc'), code: 'VAHANA-POOJA', name: 'Vahana pooja', description: 'Blessing of a new vehicle at the mantapa',
    vehicleClasses: 'two-wheeler,car', durationMinutes: 20, dailyCapacity: 20, amount: '101', reason: 'Seeded: requested by devotees (synthetic)' })).service;
  await setup.amenityOps.services.decideService(feeApprover, { service: sv.id, decision: 'approve', note: 'Seeded: service approved (synthetic)' });
  await run.amenityOps.services.book(parking, { service: sv.id, requestKey: k('avb'), day: today, vehicleClass: 'car', plate: 'KA 05 MP 3003', devoteeName: 'Synthetic devotee', payment: { mode: 'cash' } });
  // Routes: a padayatra route published by a different person; a shuttle drafted, awaiting publication.
  const route = (await setup.amenityOps.routes.draft(officer, { requestKey: k('art'), code: 'PADA-1', kind: 'walking', name: 'Padayatra route from the river ghat', from: 'River ghat', to: 'East gate',
    waypoints: 'River ghat\nRest shelter (water, shade)\nCar street\nEast gate', distanceKm: '3.5', stepFree: 'true', facilities: 'water,toilets,first-aid,shade', notes: 'Shade and water every 500 m. Wheelchairs at the east gate help desk.' })).route;
  await setup.amenityOps.routes.publish(feeApprover, { route: route.id });
  await setup.amenityOps.routes.draft(officer, { requestKey: k('art'), code: 'SHUTTLE-RLY', kind: 'shuttle', name: 'Railway station shuttle', from: 'Railway station', to: 'Parking field',
    departures: '06:00\n08:00\n10:00\n16:00\n18:00', notes: 'Free shuttle (synthetic)' });
  // 5. Temple B: a footwear stand with one deposit (tenant boundary).
  const fwB = await point(b, { code: 'FW-B1', kind: 'footwear', name: 'Main gate footwear stand', location: 'Main gate', capacity: 100 });
  await run.amenities.takeCharge('attendant@' + b.id, { point: fwB.id });
  await run.amenities.deposit('attendant@' + b.id, { point: fwB.id, requestKey: k('adp'), items: 2, description: 'Two pairs of sandals' });
  return { temples: temples.slice(0, 2).map(t => t.id), points: { footwear: fw.id, cloak: cl.id, phone: ph.id, ghat: ghat.id, rest: rest.id, tonsure: hall.id, parking: lot.id, vehicle: desk.id, footwearB: fwB.id } };
}
