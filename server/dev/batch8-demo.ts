// Opt-in local demo seed for pre-GCP batch 8 (M11-02, M11-03, M12-01), on top of the ritual and sanitation seeds and through the real services:
// RX-1 … RX-5 and SX-1 … SX-2 approved as labelled SYNTHETIC FIXTURES (order reference SYNTHETIC-FIXTURE/<rule>, never departmental, never
// production-eligible) at their proposed values; at temple A a partial-day window (two days ahead, 09:00 to 11:00), a priest rate for
// Rudrabhisheka proposed by the executive officer and approved by a different finance approver, a seva material profile (camphor from a
// synthetic stores lot), and a funded synthetic endowment linked to Rudrabhisheka with its obligation days scheduled through the calendar.
// The stores lot, its ingredient and the endowment are synthetic fixtures written directly (their own modules' journeys are not repeated).
// Never in tests or production: MYPRAYER_DEMO_BATCH8_SEED=local with the local demo flags (and MYPRAYER_DEMO_RITUALS_SEED=local).
import { randomUUID } from 'node:crypto';
import type { Endowment } from '../src/devotee-store.ts';
import type { FundAccess } from '../src/fund-core.ts';
import { addDays } from '../src/hospitality-core.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityServicesOptions } from '../src/hospitality-services.ts';
import type { HospitalityStore, Ingredient, StoresLot } from '../src/hospitality-store.ts';
import { ritualOpsDefaults, ritualOpsRules } from '../src/ritual-ops-policy.ts';
import { sanitationInsightDefaults, sanitationInsightRules } from '../src/sanitation-insights-policy.ts';
import { istDay } from '../src/settlement.ts';
import type { Assignment } from '../src/roles.ts';
import { assignmentFor, state } from './roster.ts';

export function demoBatch8SeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_BATCH8_SEED === 'local' && env.MYPRAYER_DEMO_RITUALS_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local'
    && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}

type Temple = { id: string; stateScope: string; jurisdiction: string };
type People = { operator: string; approver: string; decider: string; officer: string; lead: string; financeApprover: string };
export async function seedBatch8(store: HospitalityStore, options: HospitalityServicesOptions, temples: Temple[], people: People) {
  const clock = options.clock ?? (() => new Date());
  const at = clock(), today = istDay(at), iso = at.toISOString();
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
    actors['officer@' + t.id] = { personId: people.officer, assignment: as('executive-officer', place), synthetic: true };
    actors['lead@' + t.id] = { personId: people.lead, assignment: as('ritual-lead', place), synthetic: true };
    actors['finance@' + t.id] = { personId: people.financeApprover, assignment: as('finance-approver', place), synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const svc = makeHospitalityServices(store, access, options);
  const [a] = temples;
  if ((await store.find('ritualRates', { institution: a.id })).length) return { temples: temples.map(t => t.id) };
  let n = 0;
  const k = (p: string) => `demo-seed-b8-${p}-${++n}`;
  // 1. RX and SX rules at their proposed values (labelled synthetic fixtures).
  const families = [{ rules: ritualOpsRules, defaults: ritualOpsDefaults }, { rules: sanitationInsightRules, defaults: sanitationInsightDefaults }] as const;
  for (const jurisdiction of [...new Set(temples.map(t => t.jurisdiction))]) {
    for (const f of families) for (const r of f.rules) {
      const v = await svc.rules.propose('operator', { rule: r.id, jurisdiction, text: `SYNTHETIC FIXTURE (local demo only, not a departmental rule): ${r.rule}`.slice(0, 1200),
        parameters: Object.fromEntries(Object.keys(r.parameters).map(key => [key, (f.defaults as Record<string, unknown>)[key]])), reason: 'Synthetic fixture for local verification' });
      await svc.rules.review('approver@' + jurisdiction, { version: v.id, recommendation: 'approve', note: 'Synthetic fixture review' });
      await svc.rules.decide('decider', { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + r.id, orderDate: today,
        authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision for the local demo' });
    }
  }
  const sevas = (await svc.ritualOps.overview('officer@' + a.id)).sevas as { id: string; name: string }[];
  const rudra = sevas.find(s => s.name.startsWith('Rudrabhisheka'));
  if (!rudra) return { temples: temples.map(t => t.id), skipped: 'no Rudrabhisheka seva (ritual seed missing)' };
  // 2. A partial-day window two days ahead (09:00 to 11:00, clear of the seeded rituals).
  await svc.ritualOps.declareWindow('officer@' + a.id, { requestKey: k('win'), day: addDays(today, 2), from: '09:00', to: '11:00', category: 'grahana', reason: 'Grahana sparsha kala (synthetic date for the demo)' });
  // 3. A priest rate (two people).
  const rate = await svc.ritualOps.proposeRate('officer@' + a.id, { requestKey: k('rrt'), seva: rudra.id, amount: '501', effectiveFrom: addDays(today, -30), reason: 'Synthetic rate for the local demo' });
  await svc.ritualOps.decideRate('finance@' + a.id, { rate: rate.rate.id, outcome: 'approved', note: 'Synthetic approval for the local demo' });
  // 4. Seva materials: a synthetic camphor ingredient and stores lot, two pieces per Rudrabhisheka.
  const ingredient: Ingredient = { id: randomUUID(), institution: a.id, jurisdiction: a.jurisdiction, code: 'CAMPHOR', name: 'Camphor (synthetic)', unit: 'piece', status: 'active', createdBy: 'synthetic-fixture', createdAt: iso, synthetic: true };
  const lot: StoresLot = { id: randomUUID(), institution: a.id, jurisdiction: a.jurisdiction, ingredientId: ingredient.id, ingredientName: ingredient.name, unit: 'piece', supplierLot: 'SYN-CAMPHOR-1',
    supplier: 'Synthetic Pooja Stores', acceptedQty: 200, issuedQty: 0, onHand: 200, status: 'available',
    receipts: [{ receiptId: randomUUID(), number: 'SYN/GRN/B8-1', requestId: randomUUID(), requestNumber: 'SYN/PR/B8-1', supplierRef: 'SYN', quantity: 200, at: iso }], issues: [], version: 1, createdAt: iso, synthetic: true } as StoresLot;
  await store.transact(async tx => { await tx.insert('ingredients', ingredient); await tx.insert('storesLots', lot); });
  await svc.ritualOps.setMaterial('officer@' + a.id, { seva: rudra.id, ingredient: ingredient.id, perPerformance: '2' });
  // 5. A funded synthetic endowment (monthly, on the day after tomorrow's date) linked to Rudrabhisheka; obligation days scheduled.
  const day = Number(addDays(today, 5).slice(8, 10));
  const endowment: Endowment = { id: randomUUID(), institution: a.id, jurisdiction: a.jurisdiction, number: 'SYN/END/B8-1', requestKey: k('end'), fingerprint: 'synthetic-b8', fund: 'general', corpusMinor: 5_000_000,
    donorMasked: 'S•••••• D••••', obligation: { text: 'Rudrabhisheka every month (synthetic)', every: 'month', day: Math.min(day, 28) }, status: 'funded', proposedBy: 'synthetic-fixture', proposedAt: iso,
    performances: [], version: 1, history: [], policy: { version: 'ds', source: 'demo-default' }, synthetic: true } as Endowment;
  await store.transact(async tx => { await tx.insert('endowments', endowment); });
  const link = await svc.ritualOps.linkEndowment('lead@' + a.id, { requestKey: k('esv'), endowment: endowment.id, seva: rudra.id, start: '05:30', durationMinutes: '45' });
  await svc.ritualOps.generate('lead@' + a.id, { link: link.link.id });
  return { temples: temples.map(t => t.id), rate: rate.rate.number, link: link.link.number };
}
