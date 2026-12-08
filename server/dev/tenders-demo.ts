// Opt-in local demo seed for tenders, contracts and works (module 16), through the real services: the module activated at temples A and B by the
// two-person Ministry decision; TW-1 … TW-12 approved as labelled SYNTHETIC FIXTURES (order reference SYNTHETIC-FIXTURE/TW-n, never departmental, never
// production-eligible) at their proposed values; at each temple three verified synthetic vendors; at temple A a tender (code TND-1) sanctioned and
// published with three sealed bids whose due time has been moved into the past (ready to be opened by the panel), and at B a draft tender (code TND-1 as well,
// to show that tenants are separate). The rest of the journey (open, evaluate, award, contract, works) is done in the screens. Never in tests or production: MYPRAYER_DEMO_TENDERS_SEED=local with the local demo flags.
import type { FundAccess } from '../src/fund-core.ts';
import { addDays, istInstant } from '../src/hospitality-core.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityServicesOptions } from '../src/hospitality-services.ts';
import type { HospitalityStore } from '../src/hospitality-store.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { tenderDefaults, tenderRules } from '../src/tenders-policy.ts';
import { assignmentFor, state } from './roster.ts';

export function demoTendersSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_TENDERS_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}
type Temple = { id: string; stateScope: string; jurisdiction: string };
type People = { operator: string; approver: string; decider: string; officer: string; sanctioner: string; vendorRefs: string[] };

export async function seedTenders(store: HospitalityStore, options: HospitalityServicesOptions, temples: Temple[], people: People) {
  const clock = options.clock ?? (() => new Date());
  const now = clock(), today = istDay(now);
  const [a, b] = temples;
  if (!a || !b || (await store.find('tenders', { institution: a.id })).length) return { temples: temples.slice(0, 2).map(t => t.id) };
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
    actors['officer@' + t.id] = { personId: people.officer, assignment: as('procurement-officer', place), synthetic: true };
    actors['sanction@' + t.id] = { personId: people.sanctioner, assignment: as('appointed-administrator', place), synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const workforce = options.workforce ? async (institution: string) => (await options.workforce!(institution)).map(acc => ({ ...acc, assignments: acc.assignments.map(backdate) })) : undefined;
  const at = (when: Date) => makeHospitalityServices(store, access, { ...options, ...(workforce ? { workforce } : {}), clock: () => when });
  let n = 0;
  const k = (p: string) => `demo-seed-${p}-${String(++n).padStart(4, '0')}`;
  const past = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const setup = at(past(6));
  for (const t of temples.slice(0, 2)) {
    const change = await setup.accommodation.core.proposeModule('operator', { temple: t.id, module: 'tenders', state: 'active', reason: 'Seeded: tenders and works pilot (synthetic)' });
    await setup.accommodation.core.decideModule('approver@' + t.jurisdiction, { change: change.id, decision: 'approve', reason: 'Seeded: approved for the local pilot (synthetic)' });
  }
  for (const jurisdiction of [...new Set(temples.slice(0, 2).map(t => t.jurisdiction))]) {
    for (const r of tenderRules) {
      const v = await setup.rules.propose('operator', { rule: r.id, jurisdiction, text: `SYNTHETIC FIXTURE (local demo only, not a departmental rule): ${r.rule}`.slice(0, 1200),
        parameters: Object.fromEntries(Object.keys(r.parameters).map(key => [key, (tenderDefaults as unknown as Record<string, unknown>)[key]])), reason: 'Synthetic fixture for local verification' });
      await setup.rules.review('approver@' + jurisdiction, { version: v.id, recommendation: 'approve', note: 'Synthetic fixture review' });
      await setup.rules.decide('decider', { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + r.id, orderDate: addDays(today, -6),
        authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision for the local demo' });
    }
  }
  const early = at(past(5));
  const vendorIds: Record<string, string[]> = {};
  for (const t of temples.slice(0, 2)) {
    vendorIds[t.id] = [];
    for (const [i, ref] of people.vendorRefs.entries()) {
      const { vendor } = await early.tenders.registerVendor('officer@' + t.id, { requestKey: k('ven'), name: `Synthetic Builders ${i + 1} (demo)`, registrationRef: ref, city: 'Mysuru', categories: 'works,services' });
      await early.tenders.verifyVendor('sanction@' + t.id, { vendor: vendor.id, outcome: 'verified', note: 'Seeded: verified (synthetic)' });
      vendorIds[t.id]!.push(vendor.id);
    }
  }
  const items = 'PLINTH; Plinth repair; cum; 10; 2000\nPAINT; Wall painting; sqm; 100; 100';
  const draft = async (svc: ReturnType<typeof at>, t: Temple, code: string, title: string, days: number) => (await svc.tenders.createTender('officer@' + t.id, { requestKey: k('tnd'), code, title,
    scope: 'Repair the plinth and repaint the outer wall of the prakara (synthetic demo).', category: 'works', items, bidDueDay: addDays(today, days), bidDueTime: '15:00' })).tender;
  // Temple A: sanctioned, published and three sealed bids recorded in the normal way; then (seed only, directly in the store, not evidenced) the due time is moved to
  // two days ago so that the panel can open the bids now. The tests and the Mongo check never take this shortcut.
  const published = await draft(early, a, 'TND-1', 'Repair of the prakara wall (demo)', 9);
  await early.tenders.routeTender('officer@' + a.id, { tender: published.id });
  await early.tenders.sanctionTender('sanction@' + a.id, { tender: published.id, decision: 'approve', reason: 'Seeded: estimate sanctioned (synthetic)' });
  await early.tenders.publishTender('officer@' + a.id, { tender: published.id });
  for (const [i, f] of [0.95, 0.9, 1.05].entries())
    await early.tenders.recordBid('officer@' + a.id, { tender: published.id, vendor: vendorIds[a.id]![i], requestKey: k('bid'), rates: { PLINTH: String(Math.round(2000 * f)), PAINT: String(Math.round(100 * f)) }, emdReference: 'DD-DEMO-000' + (i + 1), emdAmount: 600 });
  await store.transact(async tx => {
    const t = await tx.get('tenders', published.id);
    if (t) await tx.update('tenders', t.id, { version: t.version }, { bidDueAt: istInstant(addDays(today, -2), '15:00').toISOString(), version: t.version + 1 });
  });
  // Temple B: a draft with the same tender code (separate tenant).
  await draft(early, b, 'TND-1', 'Repair of the prakara wall (demo, draft)', 9);
  return { temples: temples.slice(0, 2).map(t => t.id), tender: published.number };
}
