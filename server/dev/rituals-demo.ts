// Opt-in local demo seed for the calendar and ritual fulfilment (module 11): a synthetic seva catalogue fixture for two temples and ritual
// occurrences created through the real services (scheduled by the ritual lead, priests assigned without overlap, a blackout day declared by
// the executive officer and skipped by a recurrence, one ritual fulfilled, one left overdue and one cancelled). Never in tests or production:
// MYPRAYER_DEMO_RITUALS_SEED=local with the local demo flags.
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
import { assignmentFor } from './roster.ts';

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

type People = { lead: string; officer: string; priest: string; secondPriest: string };
export async function seedRituals(store: HospitalityStore, options: HospitalityServicesOptions, items: Map<string, CatalogueItem>, temples: Temple[], people: People) {
  const clock = options.clock ?? (() => new Date());
  const sevas = fixtureSevas(items, temples, clock().toISOString());
  const actors: Record<string, unknown> = {};
  for (const t of temples) {
    const place = { institution: t.id, jurisdiction: t.jurisdiction };
    actors['lead@' + t.id] = { personId: people.lead, assignment: assignmentFor('ritual-lead', place), synthetic: true };
    actors['officer@' + t.id] = { personId: people.officer, assignment: assignmentFor('executive-officer', place), synthetic: true };
    actors['priest@' + t.id] = { personId: people.priest, assignment: assignmentFor('ritual-worker', place), synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const at = clock(), today = istDay(at);
  // Two days back: the rituals of yesterday are scheduled and assigned then (the service never schedules into the past).
  // The synthetic roster's assignments start 24 hours ago, so the seed's own copies are backdated for the past-dated scheduling only.
  const workforce = options.workforce ? async (institution: string) => (await options.workforce!(institution)).map(acc => ({ ...acc,
    assignments: acc.assignments.map(x => ({ ...x, validFrom: new Date(Math.min(new Date(x.validFrom).getTime(), at.getTime() - 3 * 86_400_000)) })) })) : undefined;
  const back = (days: number) => makeHospitalityServices(store, access, { ...options, ...(workforce ? { workforce } : {}), clock: () => new Date(at.getTime() - days * 86_400_000) }).rituals;
  const now = makeHospitalityServices(store, access, options).rituals;
  let n = 0;
  const k = (p: string) => `demo-seed-${p}-${++n}`;
  const [a, b] = temples;
  if ((await store.find('ritualOccurrences', { institution: a.id })).length) return { temples: temples.slice(0, 2).map(t => t.id) };
  const A = sevas[a.id], B = sevas[b.id];
  // Temple A, yesterday: one ritual performed, one left without an outcome (overdue), one cancelled.
  const past = back(2);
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
  return { temples: temples.slice(0, 2).map(t => t.id) };
}
