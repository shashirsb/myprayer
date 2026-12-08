// Opt-in local demo seed for Staff & Governance (module 17), through the real services: the governance module activated at temples A and B by the
// two-person Ministry decision; GV-1 … GV-16 approved as labelled SYNTHETIC FIXTURES (order reference SYNTHETIC-FIXTURE/GV-n, never
// departmental, never production-eligible) at their proposed values. Temple A: a managing committee constituted by a government order after
// parishat advice; a resolution voted and signed; a court order with a direction, a stay and a reported compliance; an audit objection answered
// and a second finding awaiting the answer; staffing: units and positions, a delegation, workers and volunteers, a published shift with
// attendance, and an approved budget. Temple B: a decided case with a direction, an inspection finding, a published shift, a proposed budget.
// Never in tests or production: MYPRAYER_DEMO_GOVERNANCE_SEED=local with the local demo flags.
import type { FundAccess } from '../src/fund-core.ts';
import { governanceDefaults, governanceRules } from '../src/governance-policy.ts';
import { addDays } from '../src/hospitality-core.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityServicesOptions } from '../src/hospitality-services.ts';
import type { HospitalityStore } from '../src/hospitality-store.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { assignmentFor, state } from './roster.ts';

export function demoGovernanceSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_GOVERNANCE_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}
type Temple = { id: string; stateScope: string; jurisdiction: string };
export type GovernancePeople = { operator: string; approver: string; decider: string; officer: string; admin: string; grant: string; supervisor: string; accountant: string; staff: string; crew: string;
  secretariat: string; reviewer: string; commissioner: string; parishat: string[]; chair: string; members: string[]; trustee: string; inspector: string; auditor: string; secondAuditor: string };

export async function seedGovernance(store: HospitalityStore, options: HospitalityServicesOptions, temples: Temple[], p: GovernancePeople) {
  const clock = options.clock ?? (() => new Date());
  const now = clock(), today = istDay(now);
  const [a, b] = temples;
  if (!a || !b || (await store.find('govCases', { institution: a.id })).length) return { temples: temples.slice(0, 2).map(t => t.id) };
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const backdate = (x: Assignment): Assignment => ({ ...x, validFrom: since, ...(x.authority ? { authority: x.authority.map(g => ({ ...g, validFrom: since })) } : {}) });
  const as = (role: string, place: Parameters<typeof assignmentFor>[1]) => backdate(assignmentFor(role, place));
  const actors: Record<string, unknown> = { operator: { personId: p.operator, assignment: as('registry-operator', { institution: state }), synthetic: true },
    decider: { personId: p.decider, assignment: as('registry-approver', { institution: state }), synthetic: true },
    secretariat: { personId: p.secretariat, assignment: as('department-secretariat', { institution: state }), synthetic: true },
    commissioner: { personId: p.commissioner, assignment: as('hrice-commissioner', { institution: state }), synthetic: true },
    ...Object.fromEntries(p.parishat.map((id, i) => ['parishat' + i, { personId: id, assignment: as('state-parishat-member', { institution: state }), synthetic: true }])) };
  for (const t of temples.slice(0, 2)) {
    const place = { institution: t.id, jurisdiction: t.jurisdiction }, ministry = { institution: state, jurisdiction: t.jurisdiction };
    actors['approver@' + t.jurisdiction] = { personId: p.approver, assignment: { ...as('registry-approver', ministry), id: 'registry-approver@' + t.jurisdiction }, synthetic: true };
    actors['reviewer@' + t.id] = { personId: p.reviewer, assignment: as('jurisdiction-reviewer', ministry), synthetic: true };
    actors['inspector@' + t.id] = { personId: p.inspector, assignment: as('inspector', ministry), synthetic: true };
    for (const [k, person, role] of [['officer', p.officer, 'executive-officer'], ['admin', p.admin, 'appointed-administrator'], ['grant', p.grant, 'grant-approver'], ['supervisor', p.supervisor, 'module-supervisor'],
      ['accountant', p.accountant, 'accountant'], ['chair', p.chair, 'committee-chair'], ['member0', p.members[0], 'committee-member'], ['member1', p.members[1], 'committee-member'], ['trustee', p.trustee, 'trustee'],
      ['auditor', p.auditor, 'auditor'], ['auditor2', p.secondAuditor, 'auditor']] as const) actors[k + '@' + t.id] = { personId: person, assignment: as(role, place), synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const workforce = options.workforce ? async (institution: string) => (await options.workforce!(institution)).map(acc => ({ ...acc, assignments: acc.assignments.map(backdate) })) : undefined;
  const at = (when: Date) => makeHospitalityServices(store, access, { ...options, ...(workforce ? { workforce } : {}), clock: () => when });
  let n = 0;
  const k = (x: string) => `demo-gov-${x}-${++n}`;
  const setup = at(new Date(now.getTime() - 3 * 86_400_000));
  // 1. Module activation and GV-1 … GV-16 as labelled synthetic fixtures (propose, review by a different person, decide by a third).
  for (const t of temples.slice(0, 2)) {
    const change = await setup.accommodation.core.proposeModule('operator', { temple: t.id, module: 'governance', state: 'active', reason: 'Seeded: governance pilot (synthetic)' });
    await setup.accommodation.core.decideModule('approver@' + t.jurisdiction, { change: change.id, decision: 'approve', reason: 'Seeded: approved for the local pilot (synthetic)' });
  }
  for (const jurisdiction of [...new Set(temples.slice(0, 2).map(t => t.jurisdiction))]) {
    for (const r of governanceRules) {
      const v = await setup.rules.propose('operator', { rule: r.id, jurisdiction, text: `SYNTHETIC FIXTURE (local demo only, not a departmental rule): ${r.rule}`.slice(0, 1200),
        parameters: Object.fromEntries(Object.keys(r.parameters).map(key => [key, (governanceDefaults as unknown as Record<string, unknown>)[key]])), reason: 'Synthetic fixture for local verification' });
      await setup.rules.review('approver@' + jurisdiction, { version: v.id, recommendation: 'approve', note: 'Synthetic fixture review' });
      await setup.rules.decide('decider', { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + r.id, orderDate: addDays(today, -3), authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision for the local demo' });
    }
  }
  const g = at(now);
  // 2. Temple A: the managing committee by a government order (case → review → parishat advice → decision).
  const gov = g.governance.cases, bodies = g.governance;
  const c1 = (await gov.draft('secretariat', { requestKey: k('case'), temple: a.id, kind: 'committee-constitution', subject: 'Constitute the managing committee of Synthetic Temple A', summary: 'Synthetic case to constitute a managing committee.' })).case;
  await gov.route('secretariat', { requestKey: k('route'), case: c1.id, reviewer: p.reviewer });
  await gov.review('reviewer@' + a.id, { requestKey: k('rv'), case: c1.id, findings: 'Synthetic findings supporting the committee proposed by the department.', recommendation: 'approve' });
  for (let i = 0; i < p.parishat.length; i++) await gov.advise('parishat' + i, { case: c1.id, vote: 'for', note: 'Synthetic advice' });
  await gov.decide('commissioner', { requestKey: k('dec'), case: c1.id, outcome: 'approve', orderText: 'Synthetic order constituting the managing committee of Synthetic Temple A.', termMonths: '12',
    members: `${p.chair}|chair\n${p.members[0]}|member\n${p.members[1]}|member\n${p.trustee}|trustee` });
  const res = (await bodies.proposeResolution('officer@' + a.id, { requestKey: k('res'), kind: 'routine', title: 'Adopt the annual maintenance plan (synthetic)', text: 'Synthetic resolution adopting the annual maintenance plan for the temple.' })).resolution;
  await bodies.vote('chair@' + a.id, { resolution: res.id, vote: 'for' });
  await bodies.vote('member0@' + a.id, { resolution: res.id, vote: 'for' });
  await bodies.vote('member1@' + a.id, { resolution: res.id, vote: 'recused', interest: 'Synthetic relative of a contractor' });
  await bodies.vote('trustee@' + a.id, { resolution: res.id, vote: 'for' });
  await bodies.sign('chair@' + a.id, { resolution: res.id });
  // 3. A court order with a direction, a stay and compliance; findings.
  const co = (await gov.recordCourtOrder('secretariat', { requestKey: k('co'), temple: a.id, court: 'Synthetic High Court', courtCaseNumber: 'WP 4321/2026', kind: 'interim', orderDate: addDays(today, -2), parties: 'Synthetic petitioner v. State',
    summary: 'Synthetic interim order directing the temple to produce its accounts.', directions: 'Produce the temple accounts for inspection | 10 | temple\nFile an affidavit of compliance | 20 | temple' }));
  await gov.report('officer@' + a.id, { direction: co.directions[0].id, text: 'Synthetic accounts produced to the inspecting officer.' });
  await gov.changeCourtOrder('secretariat', { requestKey: k('stay'), order: co.order.id, to: 'stayed', laterOrderRef: 'IA 12/2026', laterOrderDate: today, note: 'Synthetic stay of the second direction pending hearing.' });
  const f1 = (await bodies.recordAuditFinding('auditor@' + a.id, { requestKey: k('f'), category: 'receipts', severity: 'moderate', text: 'Synthetic receipts register not reconciled for a week.', amount: '1500' })).finding;
  await bodies.respond('officer@' + a.id, { finding: f1.id, text: 'Synthetic reconciliation completed and attached.' });
  await bodies.closeFinding('auditor2@' + a.id, { finding: f1.id, outcome: 'close', note: 'Reconciliation checked against the register' });
  await bodies.recordAuditFinding('auditor@' + a.id, { requestKey: k('f'), category: 'cash-and-bank', severity: 'serious', text: 'Synthetic cash book not signed by the officer on three days.', amount: '8000' });
  // 4. Temple B: a decided case with a direction and an inspection finding.
  const c2 = (await gov.draft('secretariat', { requestKey: k('case'), temple: b.id, kind: 'management-dispute', subject: 'Dispute over offering counts at Synthetic Temple B', summary: 'Synthetic management dispute for the demonstration.' })).case;
  await gov.route('secretariat', { requestKey: k('route'), case: c2.id, reviewer: p.reviewer });
  await gov.review('reviewer@' + b.id, { requestKey: k('rv'), case: c2.id, findings: 'Synthetic findings: counts need a second signatory.', recommendation: 'direct' });
  await gov.decide('commissioner', { requestKey: k('dec'), case: c2.id, outcome: 'direct', orderText: 'Synthetic order directing a second signatory for offering counts.', directions: 'Introduce a second signatory for offering counts | 15 | temple' });
  await bodies.recordInspection('inspector@' + b.id, { requestKey: k('ins'), temple: b.id, scope: 'Annual inspection of registers (synthetic)', summary: 'Synthetic inspection of registers and records.', findings: 'records | minor | Visitor register not signed daily' });
  // 5. Staffing at A and B.
  const s = at(now), st = s.staffing;
  for (const t of [a, b]) {
    const unit = (await st.createUnit('officer@' + t.id, { requestKey: k('u'), code: 'ADM', name: 'Administration' })).org;
    const boss = (await st.createPosition('officer@' + t.id, { requestKey: k('pos'), code: 'SUP', name: 'Superintendent', parent: unit.id })).org;
    const clerk = (await st.createPosition('officer@' + t.id, { requestKey: k('pos'), code: 'CLK', name: 'Clerk', parent: unit.id, reportsTo: boss.id })).org;
    await st.holdPosition('officer@' + t.id, { position: clerk.id, person: p.staff });
    const staff = (await st.registerWorker('officer@' + t.id, { requestKey: k('w'), code: 'STF1', name: 'Synthetic staff member', category: 'staff', person: p.staff, position: clerk.id })).worker;
    const crew = (await st.registerWorker('officer@' + t.id, { requestKey: k('w'), code: 'CRW1', name: 'Synthetic contract worker', category: 'contractor', person: p.crew })).worker;
    const v1 = (await st.registerWorker('officer@' + t.id, { requestKey: k('w'), code: 'VOL1', name: 'Synthetic volunteer (inducted)', category: 'volunteer' })).worker;
    await st.registerWorker('officer@' + t.id, { requestKey: k('w'), code: 'VOL2', name: 'Synthetic volunteer (not yet inducted)', category: 'volunteer' });
    const yd = at(new Date(now.getTime() - 86_400_000)).staffing;
    await yd.recordInduction('supervisor@' + t.id, { worker: v1.id, topics: 'Crowd safety, conduct and first aid (synthetic)' });
    // Yesterday's shift with attendance, so a payroll export for yesterday can be proposed and approved today.
    const prev = (await yd.createShift('supervisor@' + t.id, { requestKey: k('sh'), date: addDays(today, -1), start: '06:00', end: '10:00', post: 'Prasada hall (synthetic)', capacity: 3 })).shift;
    for (const w of [staff, crew, v1]) await yd.assignWorker('supervisor@' + t.id, { shift: prev.id, worker: w.id });
    await yd.publishShift('supervisor@' + t.id, { shift: prev.id });
    await yd.recordAttendance('supervisor@' + t.id, { requestKey: k('att'), shift: prev.id, worker: staff.id, status: 'present' });
    await yd.recordAttendance('supervisor@' + t.id, { requestKey: k('att'), shift: prev.id, worker: crew.id, status: 'present' });
    await yd.recordAttendance('supervisor@' + t.id, { requestKey: k('att'), shift: prev.id, worker: v1.id, status: 'late', minutes: '150' });
    const sh = (await st.createShift('supervisor@' + t.id, { requestKey: k('sh'), date: today, start: '00:00', end: '01:00', post: 'Gate queue (synthetic)', capacity: 3, needsInduction: 'true' })).shift;
    for (const w of [staff, crew, v1]) await st.assignWorker('supervisor@' + t.id, { shift: sh.id, worker: w.id });
    await st.publishShift('supervisor@' + t.id, { shift: sh.id });
    await st.recordAttendance('supervisor@' + t.id, { requestKey: k('att'), shift: sh.id, worker: staff.id, status: 'present' });
    await st.recordAttendance('supervisor@' + t.id, { requestKey: k('att'), shift: sh.id, worker: crew.id, status: 'late', minutes: '40' });
    await st.recordAttendance('supervisor@' + t.id, { requestKey: k('att'), shift: sh.id, worker: v1.id, status: 'absent' });
    const bud = (await st.proposeBudget('officer@' + t.id, { requestKey: k('bud'), period: 'FY2026-27', from: '2027-04-01', to: '2028-03-31', reason: 'Synthetic annual budget', lines: 'SAL | Salaries and wages | 120000\nMNT | Maintenance | 80000\nPRS | Prasada ingredients | 60000' })).budget;
    if (t === a) await st.decideBudget('admin@' + t.id, { budget: bud.id, decision: 'approve', note: 'Within the temple\'s own limit (synthetic)' });
  }
  const del = (await st.proposeDelegation('officer@' + a.id, { requestKey: k('del'), delegate: p.staff, actions: 'slot.configure', from: today, to: addDays(today, 30), instrumentKind: 'order', instrumentReference: 'SYN-ORD-1', instrumentDate: today, reason: 'Synthetic acting arrangement during leave' })).delegation;
  await st.decideDelegation('grant@' + a.id, { delegation: del.id, decision: 'approve', note: 'Instrument checked (synthetic)' });
  return { temples: [a.id, b.id] };
}
