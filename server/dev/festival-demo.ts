// Opt-in local demo seed for festival control (module 13), through the real services: the module activated at temples A and B by the two-person
// Ministry decision; FE-1 … FE-13 approved as labelled SYNTHETIC FIXTURES (order reference SYNTHETIC-FIXTURE/FE-n, never departmental, never
// production-eligible) at their proposed values; at temple A a three-day festival ("Synthetic Rathotsava (demo)") planned five days ago, approved by a
// different person and live now, with shifts for the marshals and volunteers around the current time, a revised notice, a count and an incident; at
// temple B a draft plan. Never in tests or production: MYPRAYER_DEMO_FESTIVAL_SEED=local with the local demo flags.
import type { FundAccess } from '../src/fund-core.ts';
import { festivalDefaults, festivalRules } from '../src/festival-policy.ts';
import { addDays, istInstant } from '../src/hospitality-core.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityServicesOptions } from '../src/hospitality-services.ts';
import type { HospitalityStore } from '../src/hospitality-store.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { assignmentFor, state } from './roster.ts';

export function demoFestivalSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_FESTIVAL_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}
type Temple = { id: string; stateScope: string; jurisdiction: string };
type People = { operator: string; approver: string; decider: string; officer: string; planApprover: string; control: string; marshal: string; secondMarshal: string; volunteer: string };

export async function seedFestival(store: HospitalityStore, options: HospitalityServicesOptions, temples: Temple[], people: People) {
  const clock = options.clock ?? (() => new Date());
  const now = clock(), today = istDay(now);
  const [a, b] = temples;
  if (!a || !b || (await store.find('festivals', { institution: a.id })).length) return { temples: temples.slice(0, 2).map(t => t.id) };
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
    for (const [k, person, role] of [['officer', people.officer, 'executive-officer'], ['planApprover', people.planApprover, 'appointed-administrator'], ['control', people.control, 'module-supervisor']] as const)
      actors[k + '@' + t.id] = { personId: person, assignment: as(role, place), synthetic: true };
    actors['marshal@' + t.id] = { personId: people.marshal, assignment: as('crowd-worker', place), synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const workforce = options.workforce ? async (institution: string) => (await options.workforce!(institution)).map(acc => ({ ...acc, assignments: acc.assignments.map(backdate) })) : undefined;
  const at = (when: Date) => makeHospitalityServices(store, access, { ...options, ...(workforce ? { workforce } : {}), clock: () => when });
  let n = 0;
  const k = (p: string) => `demo-seed-${p}-${++n}`;
  const past = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const setup = at(past(6));
  // 1. Module activation (two-person Ministry decision) at A and B.
  for (const t of temples.slice(0, 2)) {
    const change = await setup.accommodation.core.proposeModule('operator', { temple: t.id, module: 'festivals', state: 'active', reason: 'Seeded: festival control pilot (synthetic)' });
    await setup.accommodation.core.decideModule('approver@' + t.jurisdiction, { change: change.id, decision: 'approve', reason: 'Seeded: approved for the local pilot (synthetic)' });
  }
  // 2. FE-1 … FE-13 at their proposed values as labelled synthetic fixtures (propose, review by a different person, decide by a third).
  for (const jurisdiction of [...new Set(temples.slice(0, 2).map(t => t.jurisdiction))]) {
    for (const r of festivalRules) {
      const v = await setup.rules.propose('operator', { rule: r.id, jurisdiction, text: `SYNTHETIC FIXTURE (local demo only, not a departmental rule): ${r.rule}`.slice(0, 1200),
        parameters: Object.fromEntries(Object.keys(r.parameters).map(key => [key, (festivalDefaults as unknown as Record<string, unknown>)[key]])), reason: 'Synthetic fixture for local verification' });
      await setup.rules.review('approver@' + jurisdiction, { version: v.id, recommendation: 'approve', note: 'Synthetic fixture review' });
      await setup.rules.decide('decider', { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + r.id, orderDate: addDays(today, -6),
        authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision for the local demo' });
    }
  }
  // 3. Temple A: a three-day festival planned five days ago, approved four days ago, live now.
  const drafting = at(past(5));
  const officer = 'officer@' + a.id;
  let f = (await drafting.festival.create(officer, { requestKey: k('fes'), code: 'RATHA-DEMO', name: 'Synthetic Rathotsava (demo)', startDay: today, endDay: addDays(today, 2), reason: 'Seeded: annual car festival (synthetic)' })).festival;
  const add = async (section: string, fields: Record<string, unknown>) => { f = (await drafting.festival.amend(officer, { festival: f.id, section, version: f.version, ...fields })).festival; };
  await add('zones', { code: 'GATE-E', name: 'East gate', kind: 'gate', capacity: 600 });
  await add('zones', { code: 'MANTAPA', name: 'Utsava mantapa', kind: 'hall', capacity: 400, accessible: 'true' });
  await add('zones', { code: 'QUEUE-1', name: 'Darshan queue', kind: 'queue', capacity: 1000 });
  await add('zones', { code: 'CAR-ST', name: 'Car street', kind: 'ground', capacity: 3000 });
  for (const d of [today, addDays(today, 1), addDays(today, 2)]) await add('gates', { zone: 'GATE-E', day: d, perHour: 1200 });
  await add('processions', { day: today, name: 'Ratha yatra', start: '16:00', end: '19:00', route: 'East gate\nCar street\nTemple', diversion: 'East gate\nService lane\nTemple', marshal: people.marshal });
  await add('counters', { code: 'EXTRA-1', name: 'Extra ticket counter', kind: 'ticket', location: 'East gate', from: '06:00', to: '20:00' });
  await add('shuttles', { code: 'SHUTTLE-1', name: 'Parking shuttle', stops: 'Parking field\nEast gate', departures: '07:00\n09:00\n11:00\n15:00', capacity: 20, accessible: 'true' });
  await add('routes', { code: 'STEP-FREE-1', name: 'Step-free route', from: 'East gate', to: 'Sanctum', stepFree: 'true', wheelchairs: 4, assistancePoint: 'Help desk at the east gate' });
  await add('contacts', { desk: 'Control room', name: 'Control room officer', phone: '9000010001', hours: '24 hours' });
  await add('contacts', { desk: 'Medical aid', name: 'First-aid post', phone: '9000010002', hours: '06:00-22:00' });
  await drafting.festival.submit(officer, { festival: f.id, version: f.version });
  await at(past(4)).festival.decidePlan('planApprover@' + a.id, { festival: f.id, decision: 'approve', note: 'Seeded: plan approved (synthetic)' });
  const run = at(now);
  await run.festival.goLive('control@' + a.id, { festival: f.id });
  // Shifts around the current time (a 6-hour block containing now), the marshal at the east gate; a second marshal's post is left to the control room.
  const hour = Number(new Date(now.getTime() + 19_800_000).toISOString().slice(11, 13)), from = Math.floor(hour / 6) * 6;
  const hh = (x: number) => String(x).padStart(2, '0') + ':00';
  const shift = (await run.festivalOps.createShift('control@' + a.id, { festival: f.id, requestKey: k('shf'), day: today, start: hh(from), end: from + 6 >= 24 ? '23:59' : hh(from + 6), postKind: 'zone', postRef: 'GATE-E', staffKind: 'crowd-worker', headcount: 2 })).shift;
  await run.festivalOps.assign('control@' + a.id, { shift: shift.id, person: people.marshal });
  await run.festivalOps.createShift('control@' + a.id, { festival: f.id, requestKey: k('shf'), day: addDays(today, 1), start: '06:00', end: '12:00', postKind: 'zone', postRef: 'MANTAPA', staffKind: 'volunteer', headcount: 4 });
  // A notice, published by a different person, then revised; a count and an incident.
  const texts = { title_kn: 'ಪಾರ್ಕಿಂಗ್ ಸ್ಥಳ', body_kn: 'ವಾಹನ ನಿಲುಗಡೆಯನ್ನು ಪೂರ್ವ ದ್ವಾರದ ಬಳಿ ಒದಗಿಸಲಾಗಿದೆ.', title_en: 'Parking', body_en: 'Parking is provided near the east gate.' };
  const notice = (await run.festivalOps.draftNotice('control@' + a.id, { festival: f.id, requestKey: k('ntc'), topic: 'PARKING', ...texts })).notice;
  await run.festivalOps.publishNotice(officer, { notice: notice.id });
  await run.festivalOps.count('control@' + a.id, { festival: f.id, requestKey: k('cnt'), zone: 'GATE-E', count: 430, waitMinutes: 25 });
  await run.festivalOps.reportIncident('marshal@' + a.id, { festival: f.id, requestKey: k('inc'), category: 'lost-person', severity: 'high', zone: 'CAR-ST', description: 'A child separated from the family near the car street (synthetic)' }).catch(() => undefined);
  // 4. Temple B: a draft plan (shows the temple scope: nothing of A appears here).
  const b0 = at(past(5)), officerB = 'officer@' + b.id;
  const fb = (await b0.festival.create(officerB, { requestKey: k('fes'), code: 'UTSAVA-DEMO', name: 'Synthetic Utsava (demo)', startDay: addDays(today, 6), endDay: addDays(today, 7), reason: 'Seeded: annual utsava (synthetic)' })).festival;
  await b0.festival.amend(officerB, { festival: fb.id, section: 'zones', version: fb.version, code: 'MAIN-GATE', name: 'Main gate', kind: 'gate', capacity: 500 });
  if (options.ritualDelivery) await run.rituals.deliver();
  void istInstant;
  return { temples: temples.slice(0, 2).map(t => t.id), festivals: { a: f.id, b: fb.id } };
}
