// Opt-in local demo seed for Government Oversight (module 18), through the real services: the oversight module activated at temples A and B by the
// two-person Ministry decision; OV-1 … OV-10 approved as labelled SYNTHETIC FIXTURES (order reference SYNTHETIC-FIXTURE/OV-n, never departmental,
// never production-eligible) at their proposed values. Overdue rent demands are written straight into the store as backdated synthetic records, and the
// scans and sweeps run at earlier clocks so that the flags have real ages: at A one flag is answered with a remediation plan (one step reported, a follow-up
// visit booked) and two are escalated to the state officers; at B two flags are with the district officers; an evidence export awaits approval.
// Never in tests or production: MYPRAYER_DEMO_OVERSIGHT_SEED=local with the local demo flags.
import { randomUUID } from 'node:crypto';
import type { FundAccess } from '../src/fund-core.ts';
import { addDays } from '../src/hospitality-core.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityServicesOptions } from '../src/hospitality-services.ts';
import type { HospitalityStore } from '../src/hospitality-store.ts';
import { oversightDefaults, oversightRules } from '../src/oversight-policy.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { assignmentFor, state } from './roster.ts';

export function demoOversightSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_OVERSIGHT_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}
type Temple = { id: string; stateScope: string; jurisdiction: string };
export type OversightPeople = { operator: string; approver: string; decider: string; officer: string; deputy: string; inspector: string; auditor: string };

export async function seedOversight(store: HospitalityStore, options: HospitalityServicesOptions, temples: Temple[], p: OversightPeople) {
  const clock = options.clock ?? (() => new Date());
  const now = clock(), today = istDay(now);
  const [a, b] = temples;
  if (!a || !b || (await store.find('ovFlags', { institution: a.id })).length) return { temples: temples.slice(0, 2).map(t => t.id) };
  const day = (n: number) => new Date(now.getTime() + n * 86_400_000);
  const since = day(-30);
  const backdate = (x: Assignment): Assignment => ({ ...x, validFrom: since, ...(x.authority ? { authority: x.authority.map(g => ({ ...g, validFrom: since })) } : {}) });
  const as = (role: string, place: Parameters<typeof assignmentFor>[1]) => backdate(assignmentFor(role, place));
  const actors: Record<string, unknown> = { operator: { personId: p.operator, assignment: as('registry-operator', { institution: state }), synthetic: true },
    decider: { personId: p.decider, assignment: as('registry-approver', { institution: state }), synthetic: true } };
  for (const t of temples.slice(0, 2)) {
    const ministry = { institution: state, jurisdiction: t.jurisdiction };
    actors['approver@' + t.jurisdiction] = { personId: p.approver, assignment: { ...as('registry-approver', ministry), id: 'registry-approver@' + t.jurisdiction }, synthetic: true };
    actors['deputy@' + t.jurisdiction] = { personId: p.deputy, assignment: as('deputy-commissioner', ministry), synthetic: true };
    actors['auditor@' + t.jurisdiction] = { personId: p.auditor, assignment: as('ministry-auditor', ministry), synthetic: true };
    actors['officer@' + t.id] = { personId: p.officer, assignment: as('executive-officer', { institution: t.id, jurisdiction: t.jurisdiction }), synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const at = (when: Date) => makeHospitalityServices(store, access, { ...options, clock: () => when });
  let n = 0;
  const k = (x: string) => `demo-ov-${x}-${++n}`;
  // 1. Module activation and OV-1 … OV-10 as labelled synthetic fixtures (propose, review by a different person, decide by a third).
  const setup = at(day(-17));
  for (const t of temples.slice(0, 2)) {
    const change = await setup.accommodation.core.proposeModule('operator', { temple: t.id, module: 'oversight', state: 'active', reason: 'Seeded: government oversight pilot (synthetic)' });
    await setup.accommodation.core.decideModule('approver@' + t.jurisdiction, { change: change.id, decision: 'approve', reason: 'Seeded: approved for the local pilot (synthetic)' });
  }
  for (const jurisdiction of [...new Set(temples.slice(0, 2).map(t => t.jurisdiction))]) {
    for (const r of oversightRules) {
      const v = await setup.rules.propose('operator', { rule: r.id, jurisdiction, text: `SYNTHETIC FIXTURE (local demo only, not a departmental rule): ${r.rule}`.slice(0, 1200),
        parameters: Object.fromEntries(Object.keys(r.parameters).map(key => [key, (oversightDefaults as unknown as Record<string, unknown>)[key]])), reason: 'Synthetic fixture for local verification' });
      await setup.rules.review('approver@' + jurisdiction, { version: v.id, recommendation: 'approve', note: 'Synthetic fixture review' });
      await setup.rules.decide('decider', { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + r.id, orderDate: addDays(today, -17), authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture, local demo only' });
    }
  }
  // 2. Overdue rent demands (backdated synthetic records): days late today are 51, 81 and 136 at A; 48 and 66 at B. OV-1 flags at 30 days.
  const demand = (t: Temple, late: number, tag: string) => store.transact(async tx => {
    await tx.insert('rentDemands', { id: randomUUID(), institution: t.id, jurisdiction: t.jurisdiction, number: 'SYN/RD/' + tag, seq: ++n, requestKey: 'demo-ov-rent-' + tag.padStart(6, '0'), leaseId: 'demo-lease-' + tag, leaseNumber: 'SYN-LEASE-' + tag,
      propertyId: 'demo-prop-' + tag, propertyNumber: 'SYN-PROP-' + tag, period: '2026-11', dueOn: addDays(today, -late), amountMinor: 450000, receivedMinor: 0, receiptIds: [], status: 'open', raisedBy: 'synthetic', raisedAt: day(-late).toISOString(), version: 1, synthetic: true } as never);
  });
  await demand(a, 51, 'A1'); await demand(a, 81, 'A2'); await demand(a, 136, 'A3'); await demand(b, 48, 'B1'); await demand(b, 66, 'B2');
  // 3. Timeline. A is scanned 16 days ago, B 10 days ago; sweeps 8 days ago and today move the unanswered flags up.
  await at(day(-16)).oversight.scan('deputy@' + a.jurisdiction, { temple: a.id });
  const early = at(day(-14));
  const flagsA = (await store.find('ovFlags', { institution: a.id })).sort((x, y) => x.seq - y.seq);
  const answered = flagsA.find(f => f.subject.number === 'SYN/RD/A1') ?? flagsA[0];
  const reply = await early.oversight.respond('officer@' + a.id, { flag: answered.id, requestKey: k('resp'), text: 'Synthetic response: the tenant has been served notice and a payment plan is agreed.',
    remediation: 'Collect the first instalment of the arrears | 6\nRecord the payment plan in the lease file | 12' });
  await at(day(-9)).oversight.reportRemediation('officer@' + a.id, { remediation: reply.remediations[0].id, text: 'Synthetic report: the first instalment was collected and receipted.' });
  await at(day(-8)).oversight.sweep();
  await at(day(-10)).oversight.scan('deputy@' + b.jurisdiction, { temple: b.id });
  await at(day(-8)).oversight.sweep();
  await at(day(0)).oversight.sweep();
  const g = at(day(0));
  // 4. A follow-up visit for the answered flag (the district deputy books it; an inspector would record it), and an evidence export awaiting approval.
  await g.oversight.acknowledge('deputy@' + a.jurisdiction, { flag: answered.id, note: 'Synthetic: the plan is reasonable; the first step will be verified on site.' }).catch(() => undefined);
  await g.oversightExports.request('auditor@' + a.jurisdiction, { requestKey: k('exp'), kind: 'flags', purpose: 'Synthetic audit of overdue rent flags in the district for the quarter', status: 'live' });
  return { temples: [a.id, b.id] };
}
