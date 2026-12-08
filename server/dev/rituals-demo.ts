// Opt-in local demo seed for the calendar and ritual fulfilment (module 11), through the real services: the module activated at temples A
// and B by the two-person Ministry decision; CR-1 … CR-12 approved as labelled SYNTHETIC FIXTURES (order reference SYNTHETIC-FIXTURE/CR-n,
// never departmental, never production-eligible) at their proposed values; a synthetic panchanga edition (not astronomical) approved by a
// different registry approver and adopted by both temples; temple A's synthetic utsava calendar approved by the jurisdictional reviewer;
// priest qualifications recorded and verified by a different approver, and the qualifications each seva requires; then rituals (scheduled by
// the ritual lead, priests assigned without overlap, a blackout day skipped by a recurrence, a festival series and an ekadashi series from the
// calendar sources, one ritual fulfilled, one left overdue and one cancelled). Never in tests or production: MYPRAYER_DEMO_RITUALS_SEED=local
// with the local demo flags.
//
// The seva catalogue fixture writes approved catalogue entries directly into the in-memory catalogue (as the ticketing seed fixtures do),
// labelled with the synthetic fixture reviewer; the catalogue approval itself is module 3's journey and is not repeated here.
import { randomUUID } from 'node:crypto';
import type { FundAccess } from '../src/fund-core.ts';
import { addDays } from '../src/hospitality-core.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityServicesOptions } from '../src/hospitality-services.ts';
import type { HospitalityStore } from '../src/hospitality-store.ts';
import { istDay } from '../src/settlement.ts';
import type { CatalogueItem } from '../src/ticketing.ts';
import { ritualDefaults, ritualRules } from '../src/rituals-policy.ts';
import type { Assignment } from '../src/roles.ts';
import { assignmentFor, state } from './roster.ts';
import { panchangaProposal, utsavaProposal } from './rituals-fixtures.ts';

export function demoRitualsSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_RITUALS_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}

type Temple = { id: string; stateScope: string; jurisdiction: string };
export const fixtureReviewer = 'synthetic-catalogue-fixture';
// Synthetic sevas per temple: approved local offerings, one still in draft, and a darshan (not a seva). Idempotent by name.
export const sevaPlan: Record<number, { name: string; kind: 'seva' | 'darshan'; approved: boolean }[]> = {
  0: [{ name: 'Rudrabhisheka (synthetic)', kind: 'seva', approved: true }, { name: 'Sahasranama archane (synthetic)', kind: 'seva', approved: true },
    { name: 'Kalyanotsava (synthetic, awaiting review)', kind: 'seva', approved: false }, { name: 'Special darshan (synthetic)', kind: 'darshan', approved: true }],
  1: [{ name: 'Kumkumarchane (synthetic)', kind: 'seva', approved: true }],
};
export function fixtureSevas(items: Map<string, CatalogueItem>, temples: Temple[], at = new Date().toISOString()) {
  const out: Record<string, Record<string, CatalogueItem>> = {};
  for (const [i, t] of temples.slice(0, 2).entries()) {
    out[t.id] = {};
    for (const p of sevaPlan[i]) {
      const existing = [...items.values()].find(x => x.institution === t.id && x.name === p.name);
      const item: CatalogueItem = existing ?? { id: randomUUID(), institution: t.id, jurisdiction: t.jurisdiction, kind: p.kind, name: p.name, source: 'local', createdBy: fixtureReviewer, createdAt: at,
        review: p.approved ? { status: 'approved', history: [{ action: 'approve', by: fixtureReviewer, at, reason: 'Synthetic catalogue fixture (local demo only)', eventId: 'synthetic-fixture' }] }
          : { status: 'draft', history: [] } };
      items.set(item.id, item);
      out[t.id][p.name] = item;
    }
  }
  return out;
}

type People = { lead: string; officer: string; priest: string; secondPriest: string; operator: string; approver: string; decider: string; reviewer: string; grantApprover: string };
export async function seedRituals(store: HospitalityStore, options: HospitalityServicesOptions, items: Map<string, CatalogueItem>, temples: Temple[], people: People) {
  const clock = options.clock ?? (() => new Date());
  const sevas = fixtureSevas(items, temples, clock().toISOString());
  const at = clock(), today = istDay(at);
  // The seed acts up to 3 days in the past; synthetic roster assignments (and their authority instruments) start 24 h ago, so the seed's own
  // copies start 30 days ago.
  const since = new Date(at.getTime() - 30 * 86_400_000);
  const backdate = (a: Assignment): Assignment => ({ ...a, validFrom: since, ...(a.authority ? { authority: a.authority.map(x => ({ ...x, validFrom: since })) } : {}) });
  const as = (role: string, place: Parameters<typeof assignmentFor>[1]) => backdate(assignmentFor(role, place));
  const actors: Record<string, unknown> = {
    operator: { personId: people.operator, assignment: as('registry-operator', { institution: state }), synthetic: true },
    decider: { personId: people.decider, assignment: as('registry-approver', { institution: state }), synthetic: true },
  };
  for (const t of temples) {
    const place = { institution: t.id, jurisdiction: t.jurisdiction };
    actors['approver@' + t.jurisdiction] = { personId: people.approver, assignment: { ...as('registry-approver', { institution: state, jurisdiction: t.jurisdiction }), id: 'registry-approver@' + t.jurisdiction }, synthetic: true };
    actors['reviewer@' + t.jurisdiction] = { personId: people.reviewer, assignment: { ...as('catalogue-reviewer', { institution: state, jurisdiction: t.jurisdiction }), id: 'catalogue-reviewer@' + t.jurisdiction }, synthetic: true };
    actors['lead@' + t.id] = { personId: people.lead, assignment: as('ritual-lead', place), synthetic: true };
    actors['officer@' + t.id] = { personId: people.officer, assignment: as('executive-officer', place), synthetic: true };
    actors['priest@' + t.id] = { personId: people.priest, assignment: as('ritual-worker', place), synthetic: true };
    actors['grants@' + t.id] = { personId: people.grantApprover, assignment: as('grant-approver', place), synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const workforce = options.workforce ? async (institution: string) => (await options.workforce!(institution)).map(acc => ({ ...acc, assignments: acc.assignments.map(backdate) })) : undefined;
  const back = (days: number) => makeHospitalityServices(store, access, { ...options, ...(workforce ? { workforce } : {}), clock: () => new Date(at.getTime() - days * 86_400_000) });
  const now = makeHospitalityServices(store, access, options).rituals;
  let n = 0;
  const k = (p: string) => `demo-seed-${p}-${++n}`;
  const [a, b] = temples;
  if ((await store.find('ritualOccurrences', { institution: a.id })).length) return { temples: temples.slice(0, 2).map(t => t.id) };
  const A = sevas[a.id], B = sevas[b.id];
  const setup = back(3);
  // 1. Module activation (two-person Ministry decision) at A and B.
  for (const t of temples.slice(0, 2)) {
    const change = await setup.accommodation.core.proposeModule('operator', { temple: t.id, module: 'rituals', state: 'active', reason: 'Seeded: ritual calendar pilot (synthetic)' });
    await setup.accommodation.core.decideModule('approver@' + t.jurisdiction, { change: change.id, decision: 'approve', reason: 'Seeded: approved for the local pilot (synthetic)' });
  }
  // 2. CR-1 … CR-12 at their proposed values as labelled synthetic fixtures (propose, review by a different person, decide by a third).
  for (const jurisdiction of [...new Set(temples.slice(0, 2).map(t => t.jurisdiction))]) {
    for (const r of ritualRules) {
      const v = await setup.rules.propose('operator', { rule: r.id, jurisdiction, text: `SYNTHETIC FIXTURE (local demo only, not a departmental rule): ${r.rule}`.slice(0, 1200),
        parameters: Object.fromEntries(Object.keys(r.parameters).map(key => [key, (ritualDefaults as Record<string, unknown>)[key]])), reason: 'Synthetic fixture for local verification' });
      await setup.rules.review('approver@' + jurisdiction, { version: v.id, recommendation: 'approve', note: 'Synthetic fixture review' });
      await setup.rules.decide('decider', { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + r.id, orderDate: addDays(today, -3),
        authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision for the local demo' });
    }
  }
  // 3. Calendar sources: a synthetic statewide panchanga edition (not astronomical), approved and adopted by A and B; A's utsava calendar.
  const pnc = await setup.rituals.config.proposeSource('operator', panchangaProposal(addDays(today, -30), 150, k('pnc')));
  await setup.rituals.config.decideSource('decider', { source: pnc.source.id, decision: 'approve', note: 'Synthetic fixture edition approved for the local demo' });
  for (const t of temples.slice(0, 2)) await setup.rituals.config.adoptSource('officer@' + t.id, { source: pnc.source.id, reason: 'Adopting the synthetic state edition (demo)' });
  const uts = await setup.rituals.config.proposeSource('officer@' + a.id, utsavaProposal(today, k('uts'), 5));
  await setup.rituals.config.decideSource('reviewer@' + a.jurisdiction, { source: uts.source.id, decision: 'approve', note: 'Synthetic utsava calendar approved for the local demo' });
  // 4. Qualifications (recorded by the executive officer, verified by the staff-assignment approver) and seva requirements at A.
  const qualify = async (t: Temple, person: string, code: string) => {
    const q = await setup.rituals.config.recordQualification('officer@' + t.id, { requestKey: k('qal'), person, code, evidence: 'SYN-CERT-' + code.toUpperCase() });
    await setup.rituals.config.verifyQualification('grants@' + t.id, { qualification: q.qualification.id });
  };
  for (const code of ['agama-shaiva', 'veda-rudram', 'archane-sahasranama']) await qualify(a, people.priest, code);
  await qualify(a, people.secondPriest, 'archane-sahasranama');
  await setup.rituals.config.setSevaProfile('officer@' + a.id, { seva: A['Rudrabhisheka (synthetic)'].id, required: ['agama-shaiva', 'veda-rudram'] });
  await setup.rituals.config.setSevaProfile('officer@' + a.id, { seva: A['Sahasranama archane (synthetic)'].id, required: ['archane-sahasranama'] });
  // Temple A, yesterday: one ritual performed, one left without an outcome (overdue), one cancelled.
  const past = back(2).rituals;
  const y = addDays(today, -1);
  const done = await past.schedule('lead@' + a.id, { requestKey: k('rit'), seva: A['Rudrabhisheka (synthetic)'].id, date: y, start: '07:00', durationMinutes: '60', location: 'Garbhagriha' });
  await past.assign('lead@' + a.id, { occurrence: done.occurrences[0].id, priest: people.priest, requestKey: k('asg') });
  const missed = await past.schedule('lead@' + a.id, { requestKey: k('rit'), seva: A['Sahasranama archane (synthetic)'].id, date: y, start: '18:00', durationMinutes: '30' });
  await past.assign('lead@' + a.id, { occurrence: missed.occurrences[0].id, priest: people.secondPriest, requestKey: k('asg') });
  const dropped = await past.schedule('lead@' + a.id, { requestKey: k('rit'), seva: A['Sahasranama archane (synthetic)'].id, date: y, start: '06:00', durationMinutes: '30' });
  await now.fulfil('priest@' + a.id, { occurrence: done.occurrences[0].id, requestKey: k('ful'), note: 'Performed with abhisheka dravya as usual (synthetic)' });
  await past.cancel('lead@' + a.id, { occurrence: dropped.occurrences[0].id, requestKey: k('cnl'), category: 'priest-unavailable', reason: 'No priest available for the early slot (synthetic)' });
  // Temple A, ahead: a grahana blackout in three days; the evening archane every day for a week skips it; Rudrabhisheka on Mondays and Thursdays.
  await now.declareBlackout('officer@' + a.id, { requestKey: k('blk'), day: addDays(today, 3), category: 'grahana', reason: 'Grahana closure (synthetic date for the demo)' });
  const evening = await now.schedule('lead@' + a.id, { requestKey: k('rit'), seva: A['Sahasranama archane (synthetic)'].id, date: addDays(today, 1), start: '18:00', durationMinutes: '30',
    repeat: 'daily', until: addDays(today, 7), location: 'Main mantapa' });
  const weekly = await now.schedule('lead@' + a.id, { requestKey: k('rit'), seva: A['Rudrabhisheka (synthetic)'].id, date: addDays(today, 1), start: '07:00', durationMinutes: '60',
    repeat: 'weekly', until: addDays(today, 21), weekdays: ['1', '4'], location: 'Garbhagriha' });
  for (const [i, o] of evening.occurrences.slice(0, 3).entries()) await now.assign('lead@' + a.id, { occurrence: o.id, priest: i % 2 ? people.secondPriest : people.priest, requestKey: k('asg') });
  if (weekly.occurrences[0]) await now.assign('lead@' + a.id, { occurrence: weekly.occurrences[0].id, priest: people.priest, requestKey: k('asg') });
  // Temple B: the morning kumkumarchane for five days, the first one assigned.
  const morning = await now.schedule('lead@' + b.id, { requestKey: k('rit'), seva: B['Kumkumarchane (synthetic)'].id, date: addDays(today, 1), start: '08:00', durationMinutes: '45',
    repeat: 'daily', until: addDays(today, 5) });
  await now.assign('lead@' + b.id, { occurrence: morning.occurrences[0].id, priest: people.priest, requestKey: k('asg') });
  // Temple A, from the calendar sources: the Brahmotsava evening procession on each festival day, and Rudrabhisheka on every ekadashi.
  const fest = await now.schedule('lead@' + a.id, { requestKey: k('rit'), seva: A['Sahasranama archane (synthetic)'].id, repeat: 'festival', festivalPick: uts.source.id + '|Brahmotsava (synthetic)',
    date: today, start: '19:00', durationMinutes: '90', location: 'Utsava mantapa' });
  if (fest.occurrences[0]) await now.assign('lead@' + a.id, { occurrence: fest.occurrences[0].id, priest: people.priest, requestKey: k('asg') });
  await now.schedule('lead@' + a.id, { requestKey: k('rit'), seva: A['Rudrabhisheka (synthetic)'].id, repeat: 'tithi', tithi: 'ekadashi', date: addDays(today, 1), until: addDays(today, 60),
    start: '06:00', durationMinutes: '45', location: 'Garbhagriha' });
  return { temples: temples.slice(0, 2).map(t => t.id) };
}
