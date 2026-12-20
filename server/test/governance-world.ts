// The Staff & Governance (module 17) world shared by the role contract (test/governance-ui-contract.test.ts) and the local screen preview:
// a test temple with one record in every state a case, court order, committee, resolution, meeting, finding, inspection, delegation, shift,
// payroll or budget screen can show, and a signed-in session for every role that opens a module-17 page (temple roles and Ministry roles).
// Synthetic data only. Clock: 2027-01-10 10:00 IST, then three days later for the overdue records (sessions are signed in again).
import { demoLogin, demoRegistryApprover, demoRegistryOperator, demoApprover, demoCleaner, demoCommitteeChair, demoCommitteeMembers, demoCrewOne, demoGovAuditor, demoGovCommissioner, demoGovInspector, demoGovParishat, demoGovReviewer,
  demoGovSanctioner, demoGovSecondAuditor, demoGovSecondReviewer, demoGovSecretariat, demoGrantApprover, demoOvAssistant, demoOvAuditor, demoOvDeputy, demoOvStateReader,
  demoSanitationAccountant, demoSanitationSupervisor, demoSecondCleaner, demoTrustee } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';

export type Names = Map<string, string>;

export async function governanceWorld() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], governance: ['a', 'b'] } });
  const { h, ok } = w;
  const names: Names = new Map();
  const n = (id: string, label: string) => { names.set(id, '{' + label + '}'); return id; };
  const sign = async () => {
    w.minute();
    const s: Record<string, string> = {};
    s.secretariat = await h.signIn(demoGovSecretariat, 'department-secretariat@syn-state');
    s.reviewer = await h.signIn(demoGovReviewer, 'jurisdiction-reviewer@syn-state@syn-dist-1');
    s.commissioner = await h.signIn(demoGovCommissioner, 'hrice-commissioner@syn-state');
    w.minute();
    s.secondReviewer = await h.signIn(demoGovSecondReviewer, 'jurisdiction-reviewer@syn-state@syn-dist-1');
    s.reviewerOtherDistrict = await h.signIn(demoGovReviewer, 'jurisdiction-reviewer@syn-state@syn-dist-2');
    s.sanctioner = await h.signIn(demoGovSanctioner, 'sanctioner@syn-state@syn-dist-1');
    w.minute();
    s.parishat1 = await h.signIn(demoGovParishat[0], 'state-parishat-member@syn-state');
    s.parishat2 = await h.signIn(demoGovParishat[1], 'state-parishat-member@syn-state');
    w.minute();
    s.parishat3 = await h.signIn(demoGovParishat[2], 'state-parishat-member@syn-state');
    s.inspector = await h.signIn(demoGovInspector, 'inspector@syn-state@syn-dist-1');
    s.deputy = await h.signIn(demoOvDeputy, 'deputy-commissioner@syn-state@syn-dist-1');
    w.minute();
    s.ministryAuditor = await h.signIn(demoOvAuditor, 'ministry-auditor@syn-state@syn-dist-1');
    s.assistant = await h.signIn(demoOvAssistant, 'assistant-commissioner@syn-state@syn-dist-1');
    s.stateReader = await h.signIn(demoOvStateReader, 'state-oversight-reader@syn-state');
    w.minute();
    s.chair = await h.signIn(demoCommitteeChair, 'committee-chair@temple-a');
    s.member1 = await h.signIn(demoCommitteeMembers[0], 'committee-member@temple-a');
    s.member2 = await h.signIn(demoCommitteeMembers[1], 'committee-member@temple-a');
    w.minute();
    s.trustee = await h.signIn(demoTrustee, 'trustee@temple-a');
    s.auditor = await h.signIn(demoGovAuditor, 'auditor@temple-a');
    s.secondAuditor = await h.signIn(demoGovSecondAuditor, 'auditor@temple-a');
    w.minute();
    s.grant = await h.signIn(demoGrantApprover, 'grant-approver@temple-a');
    s.supervisor = await h.signIn(demoSanitationSupervisor, 'module-supervisor@temple-a');
    s.accountant = await h.signIn(demoSanitationAccountant, 'accountant@temple-a');
    w.minute();
    s.admin = await h.signIn(demoApprover, 'appointed-administrator@temple-a');
    s.worker = await h.signIn(demoCleaner, 'housekeeper@temple-a');
    s.crew = await h.signIn(demoCrewOne, 'housekeeper@temple-a').catch(() => s.worker);
    w.minute();
    s.officer = await h.signIn(demoLogin, 'executive-officer@temple-a'); s.officerB = await h.signIn(demoLogin, 'executive-officer@temple-b');
    w.minute();
    s.cashier = await h.signIn(demoLogin, 'cashier@temple-a'); s.gate = await h.signIn(demoLogin, 'gate-verifier@temple-a'); s.kitchen = await h.signIn(demoLogin, 'kitchen-lead@temple-a');
    s.operator = await h.signIn(demoRegistryOperator, 'registry-operator@syn-state'); s.approver = await h.signIn(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
    w.minute();
    s.ministryFinance = await h.signIn(demoLogin, 'ministry-finance-reviewer@state');
    s.supervisorB = await h.signIn(demoSanitationSupervisor, 'module-supervisor@temple-b');
    return s;
  };
  let s = await sign();
  const req = h.request;
  const dir = (text: string, days = 14, who = 'temple') => `${text} | ${days} | ${who}`;

  // ---- Government cases in every status. ----
  const draftCase = (fields: Record<string, unknown> = {}) => ok(req('/v1/governance/cases', s.secretariat, { requestKey: w.next('case'), temple: w.temple('a'), kind: 'management-dispute',
    subject: 'Dispute over offering counts', summary: 'Synthetic summary of a management dispute for testing.', ...fields }));
  const route = (c: string) => ok(req('/v1/governance/cases/route', s.secretariat, { requestKey: w.next('r'), case: c, reviewer: demoGovReviewer, note: 'Synthetic routing' }), 200);
  const review = (c: string, recommendation: string) => ok(req('/v1/governance/cases/review', s.reviewer, { requestKey: w.next('rv'), case: c, findings: 'Synthetic findings recorded by the reviewer', recommendation }), 200);
  const caseDraft = (await draftCase({ subject: 'Draft: complaint about the hundi count' })).case; n(caseDraft.id, 'case draft');
  const caseRouted = (await draftCase({ subject: 'Routed: dispute over festival accounts' })).case; await route(caseRouted.id); n(caseRouted.id, 'case routed');
  const caseReviewed = (await draftCase({ subject: 'Reviewed: dispute over offering counts' })).case; await route(caseReviewed.id); await review(caseReviewed.id, 'direct'); n(caseReviewed.id, 'case reviewed');
  const caseDecided = (await draftCase({ subject: 'Decided: temple to file accounts' })).case; await route(caseDecided.id); await review(caseDecided.id, 'direct');
  const decidedOut = await ok(req('/v1/governance/cases/decide', s.commissioner, { requestKey: w.next('d'), case: caseDecided.id, outcome: 'direct',
    orderText: 'Synthetic order directing the temple to file accounts', directions: dir('File the offering accounts', 14) }), 200); n(caseDecided.id, 'case decided');
  const caseWithdrawn = (await draftCase({ subject: 'Withdrawn: petition on archana rates', kind: 'petition' })).case;
  await ok(req('/v1/governance/cases/withdraw', s.secretariat, { case: caseWithdrawn.id, reason: 'Petitioner withdrew the request' }), 200); n(caseWithdrawn.id, 'case withdrawn');

  // ---- A committee constituted by an order after parishat advice (the case waits for advice first). ----
  const caseCommittee = (await draftCase({ kind: 'committee-constitution', subject: 'Constitute the management committee of Temple A', summary: 'Synthetic proposal to constitute a management committee.' })).case;
  await route(caseCommittee.id); await review(caseCommittee.id, 'approve'); n(caseCommittee.id, 'case advice');
  const advicePage = { pending: caseCommittee.id };
  for (const who of [s.parishat1, s.parishat2, s.parishat3]) await ok(req('/v1/governance/cases/advise', who, { case: caseCommittee.id, vote: 'for', note: 'Synthetic advice' }), 200);
  const constituted = await ok(req('/v1/governance/cases/decide', s.commissioner, { requestKey: w.next('d'), case: caseCommittee.id, outcome: 'approve',
    orderText: 'Synthetic order constituting the management committee', termMonths: '12',
    members: `${demoCommitteeChair}|chair\n${demoCommitteeMembers[0]}|member\n${demoCommitteeMembers[1]}|member\n${demoTrustee}|trustee` }), 200);
  const committee = (await ok(req('/v1/governance/committee?id=' + constituted.case.decision.committeeId, s.secretariat), 200)).committee; n(committee.id, 'committee');
  void advicePage;

  const caseAdvice = (await draftCase({ temple: w.temple('b'), kind: 'committee-constitution', subject: 'Constitute the management committee of Temple B', summary: 'Synthetic proposal to constitute a management committee.' })).case;
  await route(caseAdvice.id); await review(caseAdvice.id, 'approve'); n(caseAdvice.id, 'case advice');
  await ok(req('/v1/governance/cases/advise', s.parishat1, { case: caseAdvice.id, vote: 'for', note: 'Synthetic advice' }), 200);

  // ---- Court orders: in force with a direction reported and verified, in force with an open direction, stayed (direction paused), vacated. ----
  const court = async (num: string, extra: Record<string, unknown> = {}) => ok(req('/v1/governance/court-orders', s.secretariat, { requestKey: w.next('co'), temple: w.temple('a'), court: 'Synthetic High Court',
    courtCaseNumber: 'WP ' + num + '/2026', kind: 'interim', orderDate: w.today, parties: 'Synthetic petitioner v. State', summary: 'Synthetic interim order directing an inspection of accounts.', ...extra }));
  const orderDone = await court('101', { directions: dir('Produce the accounts for inspection', 10) }); n(orderDone.order.id, 'order complied'); n(orderDone.directions[0].id, 'direction verified');
  await ok(req('/v1/governance/directions/report', s.officer, { direction: orderDone.directions[0].id, text: 'Synthetic accounts produced to the inspecting officer.' }), 200);
  const reportedStatus = (await ok(req('/v1/governance/direction?id=' + orderDone.directions[0].id, s.officer), 200)).direction.status;
  if (reportedStatus === 'reported') await ok(req('/v1/governance/directions/verify', s.reviewer, { direction: orderDone.directions[0].id, outcome: 'accepted', note: 'Synthetic evidence seen and accepted' }), 200);
  const orderOpen = await court('102', { directions: dir('Display the tariff board at the counters', 3) }); n(orderOpen.order.id, 'order in force'); n(orderOpen.directions[0].id, 'direction open');
  const orderReported = await court('105', { directions: dir('Repair the broken railing at the queue complex', 12) }); n(orderReported.order.id, 'order reported'); n(orderReported.directions[0].id, 'direction reported');
  await ok(req('/v1/governance/directions/report', s.officer, { direction: orderReported.directions[0].id, text: 'Synthetic railing repaired and photographed.' }), 200);
  const orderStayed = await court('103', { directions: dir('Hand over the keys register', 20) }); n(orderStayed.order.id, 'order stayed'); n(orderStayed.directions[0].id, 'direction paused');
  await ok(req('/v1/governance/court-orders/link', s.secretariat, { order: orderStayed.order.id, kind: 'committee', ref: committee.number }), 200);
  await ok(req('/v1/governance/court-orders/hearing', s.secretariat, { order: orderStayed.order.id, date: w.day(30), purpose: 'Arguments on the interim relief' }), 200);
  await ok(req('/v1/governance/court-orders/hearing', s.secretariat, { order: orderStayed.order.id, date: w.today, purpose: 'First hearing', outcome: 'Adjourned to the date above' }), 200);
  const orderVacated = await court('104'); n(orderVacated.order.id, 'order vacated');
  await ok(req('/v1/governance/court-orders/change', s.secretariat, { requestKey: w.next('st'), order: orderVacated.order.id, to: 'vacated', laterOrderRef: 'IA 90/2026', laterOrderDate: w.today, note: 'Synthetic vacation' }), 200);
  // Resolutions and meetings are made before the stay (a stayed committee holds them).
  w.minute();
  const resolution = async (title: string) => (await ok(req('/v1/governance/resolutions', s.officer, { requestKey: w.next('res'), kind: 'routine', title, text: 'Synthetic resolution adopting the plan.' }))).resolution;
  const resEffective = await resolution('Annual maintenance plan'); n(resEffective.id, 'resolution effective');
  for (const who of [s.member1, s.chair, s.trustee, s.member2]) await ok(req('/v1/governance/resolutions/vote', who, { resolution: resEffective.id, vote: 'for' }), 200);
  await ok(req('/v1/governance/resolutions/sign', s.chair, { resolution: resEffective.id }), 200);
  const resPassed = await resolution('Repainting of the prakara walls'); n(resPassed.id, 'resolution passed');
  for (const who of [s.member1, s.chair, s.trustee]) await ok(req('/v1/governance/resolutions/vote', who, { resolution: resPassed.id, vote: 'for' }), 200);
  await ok(req('/v1/governance/resolutions/vote', s.member2, { resolution: resPassed.id, vote: 'recused', interest: 'Synthetic relative is the contractor' }), 200);
  const resVoting = await resolution('New lighting for the outer hall'); n(resVoting.id, 'resolution voting');
  await ok(req('/v1/governance/resolutions/vote', s.member1, { resolution: resVoting.id, vote: 'for' }), 200);
  const resProposed = await resolution('Purchase of a second generator'); n(resProposed.id, 'resolution proposed');
  const meet = (path: string, who: string, body: Record<string, unknown>) => req('/v1/governance/meetings' + path, who, { requestKey: w.next('mt'), ...body });
  const present = `${demoCommitteeChair},${demoCommitteeMembers[0]},${demoTrustee}`;
  const meetNoQuorum = (await ok(meet('', s.officer, { date: w.today, venue: 'Synthetic temple hall', agenda: 'Annual maintenance plan' }))).meeting; n(meetNoQuorum.id, 'meeting no quorum');
  await ok(meet('/hold', s.officer, { meeting: meetNoQuorum.id, present: demoCommitteeChair, minutes: 'Adjourned for want of quorum' }), 200);
  const meetSigned = (await ok(meet('', s.officer, { date: w.today, venue: 'Synthetic temple hall', agenda: 'Annual maintenance plan\nStaff rotas' }))).meeting; n(meetSigned.id, 'meeting signed');
  await ok(meet('/hold', s.officer, { meeting: meetSigned.id, present, minutes: 'Resolved to take up the plan next week.' }), 200);
  await ok(meet('/minutes', s.officer, { meeting: meetSigned.id, minutes: 'Resolved to take up the plan at the next meeting.' }), 200);
  const fu = (await ok(meet('/followups', s.officer, { meeting: meetSigned.id, text: 'Obtain three quotations', owner: demoCommitteeMembers[0], dueOn: w.day(2) }), 200)).meeting;
  await ok(meet('/followups', s.officer, { meeting: meetSigned.id, text: 'File the report', owner: demoTrustee, dueOn: w.day(2) }), 200);
  await ok(meet('/followups/done', s.member1, { meeting: meetSigned.id, followUp: fu.followUps[0].id, note: 'Three quotations attached to the file' }), 200);
  await ok(meet('/sign', s.chair, { meeting: meetSigned.id }), 200);
  const meetHeld = (await ok(meet('', s.officer, { date: w.today, venue: 'Synthetic temple hall', agenda: 'Review of the festival plan' }))).meeting; n(meetHeld.id, 'meeting held unsigned');
  await ok(meet('/hold', s.officer, { meeting: meetHeld.id, present, minutes: 'Synthetic review minutes.' }), 200);
  const meetOpen = (await ok(meet('', s.officer, { date: w.today, venue: 'Synthetic temple hall', agenda: 'Festival arrangements' }))).meeting; n(meetOpen.id, 'meeting today');
  const meetScheduled = (await ok(meet('', s.officer, { date: w.day(10), venue: 'Synthetic temple hall', agenda: 'Budget for the next year' }))).meeting; n(meetScheduled.id, 'meeting scheduled');
  await ok(req('/v1/governance/court-orders/change', s.secretariat, { requestKey: w.next('st'), order: orderStayed.order.id, to: 'stayed', laterOrderRef: 'IA 5/2026', laterOrderDate: w.today, note: 'Synthetic stay' }), 200);

  // ---- Audit objections and an inspection. ----
  const finding = async (text: string, extra: Record<string, unknown> = {}) => (await ok(req('/v1/governance/findings', s.auditor, { requestKey: w.next('f'), category: 'receipts', severity: 'moderate', text, ...extra }))).finding;
  const fOpen = await finding('Receipts register not reconciled for a week.', { amount: '1500' }); n(fOpen.id, 'finding open');
  const fAnswered = await finding('Voucher missing for the festival tent hire.', { category: 'expenditure' }); n(fAnswered.id, 'finding answered');
  await ok(req('/v1/governance/findings/respond', s.officer, { finding: fAnswered.id, text: 'Synthetic voucher traced and attached.' }), 200);
  const fClosed = await finding('Cash book not signed daily.', { category: 'cash-and-bank', severity: 'minor' }); n(fClosed.id, 'finding closed');
  await ok(req('/v1/governance/findings/respond', s.officer, { finding: fClosed.id, text: 'Synthetic cash book now signed daily.' }), 200);
  await ok(req('/v1/governance/findings/close', s.secondAuditor, { finding: fClosed.id, outcome: 'close', note: 'Cash book checked' }), 200);
  const fOverdue = await finding('Stores register not kept up to date.', { category: 'procurement', severity: 'serious', responseDays: '1' }); n(fOverdue.id, 'finding overdue');
  const inspected = await ok(req('/v1/governance/inspections', s.inspector, { requestKey: w.next('i'), temple: w.temple('a'), scope: 'Annual inspection of the offices', summary: 'Synthetic summary of the inspection visit.',
    findings: 'records | minor | Visitor register not signed daily' }));
  n(inspected.inspection.id, 'inspection');

  // ---- Staffing: org, workers, shifts, attendance, delegations, budgets, contract labour. ----
  const post = (path: string, who: string, body: Record<string, unknown> = {}) => req('/v1/staffing/' + path, who, { requestKey: w.next('k'), ...body });
  const unit = (await ok(post('org/units', s.officer, { code: 'ADM', name: 'Administration' }))).org; n(unit.id, 'unit');
  const boss = (await ok(post('org/positions', s.officer, { code: 'SUP', name: 'Superintendent', parent: unit.id }))).org; n(boss.id, 'position boss');
  const clerk = (await ok(post('org/positions', s.officer, { code: 'CLK', name: 'Clerk', parent: unit.id, reportsTo: boss.id }))).org; n(clerk.id, 'position clerk');
  await ok(post('org/hold', s.officer, { position: clerk.id, person: demoCleaner }), 200);
  const worker = async (code: string, category: string, fields: Record<string, unknown> = {}) => (await ok(post('workers', s.officer, { code, name: 'Synthetic ' + code, category, ...fields }))).worker;
  const wStaff = await worker('STF1', 'staff', { person: demoCleaner }); n(wStaff.id, 'worker staff');
  const wCrew = await worker('CRW1', 'contractor', { person: demoCrewOne }); n(wCrew.id, 'worker contractor');
  const wVol = await worker('VOL1', 'volunteer'); n(wVol.id, 'worker volunteer');
  const wIdle = await worker('STF2', 'staff', { person: demoSecondCleaner }); n(wIdle.id, 'worker inactive');
  await ok(post('workers/induct', s.supervisor, { worker: wVol.id, topics: 'Crowd safety and conduct' }), 200);
  await ok(post('workers/status', s.officer, { worker: wIdle.id, status: 'inactive' }), 200);
  const shift = async (fields: Record<string, unknown> = {}) => (await ok(post('shifts', s.supervisor, { date: w.today, start: '06:00', end: '10:00', post: 'Gate queue', capacity: 3, ...fields }))).shift;
  const shDraft = await shift({ date: w.day(2), post: 'Prasada hall' }); n(shDraft.id, 'shift draft');
  const shPub = await shift({ needsInduction: 'true' }); n(shPub.id, 'shift published');
  for (const x of [wStaff, wCrew, wVol]) await ok(post('shifts/assign', s.supervisor, { shift: shPub.id, worker: x.id }), 200);
  await ok(post('shifts/publish', s.supervisor, { shift: shPub.id }), 200);
  const att = (await ok(post('attendance', s.supervisor, { shift: shPub.id, worker: wStaff.id, status: 'present' }))).attendance; n(att.id, 'attendance corrected');
  const shOpen = await shift({ date: w.day(2), post: 'Prasada counter' }); n(shOpen.id, 'shift open');
  await ok(post('shifts/assign', s.supervisor, { shift: shOpen.id, worker: wCrew.id }), 200);
  await ok(post('shifts/publish', s.supervisor, { shift: shOpen.id }), 200);
  const shNext = await shift({ date: w.day(1), post: 'Evening aarti' }); n(shNext.id, 'shift tomorrow');
  await ok(post('shifts/assign', s.supervisor, { shift: shNext.id, worker: wStaff.id }), 200);
  await ok(post('shifts/publish', s.supervisor, { shift: shNext.id }), 200);
  await ok(post('attendance', s.supervisor, { shift: shPub.id, worker: wCrew.id, status: 'late', minutes: 180 }));
  await ok(post('attendance', s.supervisor, { shift: shPub.id, worker: wVol.id, status: 'absent' }));
  await ok(post('attendance/correct', s.supervisor, { attendance: att.id, status: 'late', minutes: 200, reason: 'Gate log shows arrival at 06:40' }), 200);
  const delegate = (fields: Record<string, unknown> = {}) => post('delegations', s.officer, { delegate: demoCleaner, actions: 'slot.configure', from: w.today, to: w.day(30), instrumentKind: 'order',
    instrumentReference: 'SYN-ORD-' + w.next('o').slice(-4), instrumentDate: w.today, reason: 'Synthetic acting arrangement during leave', ...fields });
  const dActive = (await ok(delegate())).delegation; n(dActive.id, 'delegation active');
  await ok(post('delegations/decide', s.grant, { delegation: dActive.id, decision: 'approve', note: 'Instrument checked' }), 200);
  await ok(post('delegations/activate', s.officer, { delegation: dActive.id }), 200);
  const dApproved = (await ok(delegate({ delegate: demoCrewOne, from: w.day(90), to: w.day(100) }))).delegation; n(dApproved.id, 'delegation approved');
  await ok(post('delegations/decide', s.grant, { delegation: dApproved.id, decision: 'approve', note: 'Instrument checked' }), 200);
  const dProposed = (await ok(delegate({ delegate: demoSecondCleaner, from: w.day(40), to: w.day(60) }))).delegation; n(dProposed.id, 'delegation proposed');
  const dRevoked = (await ok(delegate({ delegate: demoCrewOne, from: w.day(70), to: w.day(80) }))).delegation; n(dRevoked.id, 'delegation revoked');
  await ok(post('delegations/revoke', s.officer, { delegation: dRevoked.id, reason: 'Officer returned early' }), 200);
  const budget = (fields: Record<string, unknown> = {}) => post('budgets', s.admin, { period: 'FY2026-27', from: '2027-04-01', to: '2028-03-31', reason: 'Synthetic annual budget',
    lines: 'SAL|Salaries and wages|120000\nMNT|Maintenance|80000\nPRS|Prasada ingredients|60000', ...fields });
  const bSuperseded = (await ok(budget())).budget; n(bSuperseded.id, 'budget superseded');
  await ok(post('budgets/decide', s.officer, { budget: bSuperseded.id, decision: 'approve', note: 'Within the temple limit' }), 200);
  const bRejected = (await ok(budget({ requestKey: w.next('k'), lines: 'SAL|Salaries and wages|200000\nMNT|Maintenance|80000\nPRS|Prasada ingredients|60000', reason: 'Synthetic mid-year revision' }))).budget; n(bRejected.id, 'budget rejected');
  await ok(post('budgets/decide', s.officer, { budget: bRejected.id, decision: 'reject', note: 'Returned for committee approval' }), 200);
  const bApproved = (await ok(budget({ requestKey: w.next('k'), lines: 'SAL|Salaries and wages|125000\nMNT|Maintenance|80000\nPRS|Prasada ingredients|60000', reason: 'Synthetic small revision' }))).budget; n(bApproved.id, 'budget approved');
  await ok(post('budgets/decide', s.officer, { budget: bApproved.id, decision: 'approve', note: 'Minor revision' }), 200);
  const bProposed = (await ok(budget({ requestKey: w.next('k'), period: 'FY2027-28', from: '2028-04-01', to: '2029-03-31', reason: 'Synthetic next-year budget' }))).budget; n(bProposed.id, 'budget proposed');
  const cl = (path: string, who: string, body: Record<string, unknown> = {}) => req('/v1/contract-labour/' + path, who, { requestKey: w.next('cl'), ...body });
  const labour = (await ok(cl('budgets', s.admin, { period: 'FY2026-27', from: '2027-01-01', to: '2027-03-31', amount: '10000', rates: 'CLEAN | Cleaner | 750\nMASON | Mason | 1100', reason: 'Synthetic contract labour budget' }))).budget; n(labour.id, 'labour budget');
  await ok(cl('budgets/decide', s.officer, { budget: labour.id, decision: 'approve', note: 'Within the temple limit' }), 200);
  const labourNext = (await ok(cl('budgets', s.admin, { period: 'FY2027-28', from: '2027-04-01', to: '2027-06-30', amount: '20000', rates: 'CLEAN | Cleaner | 800', reason: 'Synthetic next contract labour budget' }))).budget; n(labourNext.id, 'labour budget proposed');
  await req('/v1/governance-automation/actuals/map', s.accountant, { requestKey: w.next('ga'), budget: bApproved.id, map: 'MNT=5010,5020' });
  const engagement = (await ok(cl('engage', s.officer, { firm: 'Synthetic Facility Services', worker: 'Synthetic cleaner', trade: 'CLEAN', from: '2027-01-11', to: '2027-01-14' }))).engagement; n(engagement.id, 'engagement');

  // ---- Three days on: findings and follow-ups are overdue, the past day can be paid. Sessions are signed in again. ----
  h.advance(3 * 86_400_000 + 60_000);
  await h.hospitality.governance.sweep();
  h.resetSessions();
  s = await sign();
  await ok(post('attendance', s.supervisor, { shift: shNext.id, worker: wStaff.id, status: 'present' }));
  const pIssued = (await ok(post('payroll', s.accountant, { from: w.today, to: w.today }))).payroll; n(pIssued.id, 'payroll issued');
  await ok(post('payroll/decide', s.officer, { payroll: pIssued.id, decision: 'approve', note: 'Totals checked against the roster' }), 200);
  const sim = h.hospitality.payrollReceiverSim!;
  sim.script('fail', 'next', 'reject:STF1', 'drop:VOL1', 'totals', 'next');
  const ga = (path: string, who: string, body: Record<string, unknown> = {}) => req('/v1/governance-automation/' + path, who, body);
  await ok(ga('payroll/send', s.accountant, { payroll: pIssued.id }), 201);
  await ok(ga('payroll/send', s.accountant, { payroll: pIssued.id }), 201);
  const payroll = (await ok(post('payroll', s.accountant, { from: w.day(1), to: w.day(1) }))).payroll; n(payroll.id, 'payroll proposed');

  const records = { caseDraft, caseRouted, caseReviewed, caseDecided, caseWithdrawn, caseCommittee, committee, orderDone, orderReported, orderOpen, orderStayed, orderVacated, decidedOut,
    resEffective, resPassed, resVoting, resProposed, meetNoQuorum, meetSigned, meetHeld, meetOpen, meetScheduled, caseAdvice, fOpen, fAnswered, fClosed, fOverdue, inspection: inspected.inspection,
    unit, boss, clerk, wStaff, wCrew, wVol, wIdle, shDraft, shPub, shOpen, shNext, att, dActive, dApproved, dProposed, dRevoked, bSuperseded, bRejected, bApproved, bProposed, labour, labourNext, engagement, payroll, pIssued };
  return { w, h, names, sessions: s, records, post, temple: w.temple('a'), today: w.today, day: w.day, sign };
}
