// The Government oversight (module 18) world shared by the role contract (test/oversight-ui-contract.test.ts) and the local screen preview: two test temples
// (module on), a red flag in every state a screen can show, follow-up visits, evidence exports, monthly packs with a disclosure, a privileged access review,
// two rule versions in flight and a session for every role that opens those pages. Synthetic data only.
// Clock: Sunday 2027-01-10 10:00 IST at the start (test/hospitality-world.ts); the flags are raised on that day, a second batch three days later, and the
// world ends on day 8 (responses overdue, a visit missed, a step overdue).
//
// Flags of temple A (rent unpaid, each its own demand):
//   F1 open, answer overdue at the end        F2 answered, two steps to do (one overdue)      F3 answered, steps reported, visit booked ahead
//   F4 answered, steps verified, ready to close   F5 answered and accepted                     F6 answered, waiting for the officer
//   F7 sent back, open again                  F8 closed (resolved)                            F9 dismissed
//   F10 raised to the district by hand        F11 visit unsatisfactory, raised          F12 condition cleared, still to close
//   F13 visit not recorded, now missed        F14 raised on day 3, answer not due yet; temple B has one flag (F15).
import { demoApprover, demoGovInspector, demoLogin, demoOvAssistant, demoOvAuditor, demoOvDeputy, demoOvSecondDeputy, demoOvSecondInspector, demoOvStateReader, demoGovCommissioner, demoRegistryApprover, demoRegistryOperator } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { randomUUID } from 'node:crypto';
import { addDays } from '../src/hospitality-core.ts';
import { istDay } from '../src/settlement.ts';
import { hospitalityWorld } from './hospitality-world.ts';

export type Names = Map<string, string>;
type Any = Record<string, any>;
const DAY = 86_400_000;

export async function oversightContractWorld() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], oversight: ['a', 'b'] } });
  const h = w.h as Any;
  const names: Names = new Map();
  const n = (id: string, label: string) => { names.set(id, '{' + label + '}'); return id; };
  const ok = async (reply: Promise<{ status: number; text: string; json: () => Any }>, status = 200) => w.ok(reply as never, status) as Promise<Any>;
  const sign = (login: string, assignment: string) => h.signIn(login, assignment) as Promise<string>;
  const refresh = async () => (w.minute(), {
    deputy: await sign(demoOvDeputy, 'deputy-commissioner@syn-state@syn-dist-1'),
    secondDeputy: await sign(demoOvSecondDeputy, 'deputy-commissioner@syn-state@syn-dist-1'),
    deputy2: await sign(demoOvDeputy, 'deputy-commissioner@syn-state@syn-dist-2'),
    assistant: await sign(demoOvAssistant, 'assistant-commissioner@syn-state@syn-dist-1'),
    auditor: await sign(demoOvAuditor, 'ministry-auditor@syn-state@syn-dist-1'),
    reader: await sign(demoOvStateReader, 'state-oversight-reader@syn-state'),
    commissioner: await sign(demoGovCommissioner, 'hrice-commissioner@syn-state'),
    inspector: await sign(demoOvSecondInspector, 'inspector@syn-state@syn-dist-1'),
    otherInspector: await sign(demoGovInspector, 'inspector@syn-state@syn-dist-1'),
    eoA: await sign(demoLogin, 'executive-officer@temple-a'),
    eoB: await sign(demoLogin, 'executive-officer@temple-b'),
  });
  let who = await refresh();
  const wait = async (days: number) => { h.advance(days * DAY); h.resetSessions(); who = await refresh(); return who; };
  let k = 0;
  const rent = (temple: string, late: number, tag = String(++k)) => h.hospitalityStore.transact(async (tx: Any) => {
    await tx.insert('rentDemands', { id: randomUUID(), institution: temple, number: 'SYN/RD/' + tag, seq: k, requestKey: 'rent-key-' + tag.padStart(6, '0'), leaseId: 'lease-' + tag, leaseNumber: 'L-' + tag, propertyId: 'p-' + tag,
      propertyNumber: 'P-' + tag, period: '2026-12', dueOn: addDays(w.today, -late), amountMinor: 500000 + k * 10000, receivedMinor: 0, receiptIds: [], status: 'open', raisedBy: 'synthetic', raisedAt: new Date(h.clock()).toISOString(), version: 1, synthetic: true });
  });
  const scan = async (session = who.deputy) => (await ok(h.request('/v1/oversight/scan', session, {}))) as Any;
  const flagList = async (session = who.deputy, query = '') => (await ok(h.request('/v1/oversight/flags' + query, session))).flags as Any[];
  const flag = async (id: string, session = who.deputy) => (await ok(h.request('/v1/oversight/flag?id=' + id, session))) as Any;
  // The department's rule values: OV-4 escalates after 20 days here, so that an unanswered flag stays at the temple, overdue, when the world ends.
  const rule = async (id: string, parameters: Any, finish: 'proposed' | 'reviewed' | 'decided') => {
    const op = await sign(demoRegistryOperator, 'registry-operator@syn-state');
    const ap = await sign(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1');
    const dec = await sign(demoLogin, 'registry-approver@state');
    const v = (await ok(h.request('/v1/hospitality/rules/propose', op, { rule: id, jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for ' + id + ' (local verification only).', parameters, reason: 'Synthetic fixture' }), 201)).version as Any;
    if (finish === 'proposed') return v;
    await ok(h.request('/v1/hospitality/rules/review', ap, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }));
    if (finish === 'reviewed') return v;
    return (await ok(h.request('/v1/hospitality/rules/decide', dec, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + id, orderDate: w.today, authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' }))).version as Any;
  };
  await rule('OV-4', { escalateToDistrictAfterDays: 20, escalateToStateAfterDays: 20, managerEscalation: true }, 'decided');

  // ---- Day 0: the rents, the scan, and every state a flag can be in. ----
  const late = [40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52];
  const demands = [] as string[];
  for (let i = 0; i < late.length; i++) demands.push('A' + (i + 1));
  for (let i = 0; i < late.length; i++) await rent(w.temple('a'), late[i]!, demands[i]);
  await rent(w.temple('b'), 60, 'B1');
  await scan();
  const all = await flagList(who.deputy);
  const byTag = (tag: string) => all.find(f => f.subject?.number === 'SYN/RD/' + tag)!;
  const F: Record<string, Any> = {};
  for (let i = 0; i < late.length; i++) { F['F' + (i + 1)] = byTag(demands[i]!); n(F['F' + (i + 1)].id, 'flag F' + (i + 1)); }
  const ans = (session: string, id: string, extra: Any = {}) => ok(h.request('/v1/oversight/flags/respond', session, { flag: id, requestKey: w.next('rs'), text: 'Synthetic response: the rent will be collected this week.', ...extra }), 201);
  const steps = async (id: string) => (await flag(id)).remediations as Any[];
  const report = async (id: string, text = 'Synthetic report: step completed and documented.') => { for (const s of await steps(id)) await ok(h.request('/v1/oversight/remediations/report', who.eoA, { remediation: s.id, text })); };
  const visit = async (id: string, on: string) => (await ok(h.request('/v1/oversight/visits', who.deputy, { flag: id, requestKey: w.next('v'), scheduledOn: on, inspector: demoOvSecondInspector, remediations: (await steps(id)).map(s => s.id) }), 201)).visit as Any;
  const record = async (v: Any, id: string, outcome: string, result: string) => ok(h.request('/v1/oversight/visits/record', who.inspector, { visit: v.id, outcome, note: 'Synthetic visit note: checked on site', results: (await steps(id)).map(s => `${s.id} | ${result} | Seen on site`).join('\n') }));

  // F2: answered with two steps to do (the first falls due in 4 days, the second in 14).
  await ans(who.eoA, F.F2!.id, { remediation: 'Collect the first instalment | 4\nIssue a receipt for it | 14' });
  // F3: steps reported, a visit booked ahead.
  await ans(who.eoA, F.F3!.id, { remediation: 'Collect the arrears | 5' }); await report(F.F3!.id); const v3 = await visit(F.F3!.id, addDays(w.today, 12)); n(v3.id, 'visit ahead');
  // F4: steps verified in a visit today: the flag is ready to close.
  await ans(who.eoA, F.F4!.id, { remediation: 'Collect the arrears | 5' }); await report(F.F4!.id); const v4 = await visit(F.F4!.id, w.today); n(v4.id, 'visit done'); await record(v4, F.F4!.id, 'satisfactory', 'verified');
  // F5: answered and accepted. F6: answered, waiting for the officer.
  await ans(who.eoA, F.F5!.id); await ok(h.request('/v1/oversight/flags/acknowledge', who.deputy, { flag: F.F5!.id, note: 'Synthetic acknowledgement' }));
  await ans(who.eoA, F.F6!.id);
  // F7: answered, then sent back.
  await ans(who.eoA, F.F7!.id); await ok(h.request('/v1/oversight/flags/return', who.deputy, { flag: F.F7!.id, note: 'Synthetic: state the amount collected' }));
  // F8 closed as resolved, F9 dismissed.
  await ans(who.eoA, F.F8!.id); await ok(h.request('/v1/oversight/flags/close', who.commissioner, { flag: F.F8!.id, outcome: 'resolved', note: 'Synthetic: the rent was collected and checked' }));
  await ans(who.eoA, F.F9!.id); await ok(h.request('/v1/oversight/flags/close', who.commissioner, { flag: F.F9!.id, outcome: 'dismissed', note: 'Synthetic dismissal after review' }));
  // F10: raised to the district by hand.
  await ok(h.request('/v1/oversight/flags/escalate', who.deputy, { flag: F.F10!.id, note: 'Synthetic: the executive officer is unreachable' }));
  // F11: an unsatisfactory visit sends the step back and raises the flag.
  await ans(who.eoA, F.F11!.id, { remediation: 'Collect the arrears | 9' }); await report(F.F11!.id); const v11 = await visit(F.F11!.id, w.today); await record(v11, F.F11!.id, 'unsatisfactory', 'returned'); n(v11.id, 'visit unsatisfactory');
  // F12: the condition clears (the demand is paid) and a scan notes it.
  await h.hospitalityStore.transact(async (tx: Any) => { const d = (await tx.find('rentDemands', { institution: w.temple('a') })).find((x: Any) => x.number === 'SYN/RD/A12'); await tx.update('rentDemands', d.id, { version: d.version }, { status: 'paid', receivedMinor: d.amountMinor, version: d.version + 1 }); });
  await scan();
  // F13: a visit that nobody records (booked for tomorrow).
  await ans(who.eoA, F.F13!.id, { remediation: 'Collect the arrears | 6' }); await report(F.F13!.id); const v13 = await visit(F.F13!.id, addDays(w.today, 1)); n(v13.id, 'visit missed');

  // ---- Rule versions in flight: OV-1 proposed (waits for a review), OV-2 reviewed (waits for the department's decision). ----
  await rule('OV-1', { rentOverdueDays: 25 }, 'proposed');
  await rule('OV-2', { highSeverityFactor: 4 }, 'reviewed');

  // ---- Day 3: one more flag, not yet due. ----
  await wait(3);
  await rent(w.temple('a'), 38, 'A14');
  await scan();
  F.F14 = (await flagList(who.deputy)).find(f => f.subject?.number === 'SYN/RD/A14')!; n(F.F14.id, 'flag F14');
  const b1 = (await flagList(who.eoB)).find(f => f.institution === w.temple('b'))!; n(b1.id, 'flag temple B');

  // ---- Day 8: answers overdue, a step overdue, the visit missed. ----
  await wait(5);
  const swept = await h.hospitality.oversight.sweep();
  void swept;

  // ---- Evidence exports of district 1 (the ones approved on day 0 would have expired). ----
  const requestX = (session: string, extra: Any = {}) => ok(h.request('/v1/oversight/exports', session, { requestKey: w.next('x'), kind: 'flags', purpose: 'Synthetic audit of overdue rent flags', ...extra }), 201);
  const decideX = (session: string, id: string, outcome = 'approved') => ok(h.request('/v1/oversight/exports/decide', session, { export: id, outcome, note: 'Synthetic decision note' }));
  const xWaiting = (await requestX(who.auditor, { kind: 'remediations' })).export; n(xWaiting.id, 'export waiting');
  const xApproved = (await requestX(who.auditor)).export; await decideX(who.deputy, xApproved.id); n(xApproved.id, 'export approved');
  const xGot = (await requestX(who.auditor, { kind: 'evidence' })).export; await decideX(who.deputy, xGot.id); n(xGot.id, 'export downloaded');
  await h.request('/v1/oversight/exports/download?id=' + xGot.id, who.auditor);
  const xRejected = (await requestX(who.auditor, { purpose: 'Synthetic request that is turned down' })).export; await decideX(who.deputy, xRejected.id, 'rejected'); n(xRejected.id, 'export rejected');
  const xWithdrawn = (await requestX(who.auditor, { purpose: 'Synthetic request that is withdrawn' })).export; await decideX(who.deputy, xWithdrawn.id);
  await ok(h.request('/v1/oversight/exports/revoke', who.auditor, { export: xWithdrawn.id, note: 'Synthetic: the file is not needed any more' })); n(xWithdrawn.id, 'export withdrawn');
  const xOwn = (await requestX(who.deputy, { purpose: 'Synthetic export that the deputy asked for' })).export; n(xOwn.id, 'export of the deputy');

  // ---- Monthly packs, a published disclosure, a drafted one, and a privileged access review. ----
  const pack = (await ok(h.request('/v1/oversight/packs', who.assistant, { month: '2026-12', requestKey: w.next('pk') }), 201)).pack as Any; n(pack.id, 'pack released');
  await ok(h.request('/v1/oversight/packs/decide', who.deputy, { pack: pack.id, outcome: 'approved', note: 'Synthetic release' }));
  const pack2 = (await ok(h.request('/v1/oversight/packs', who.assistant, { month: '2026-11', requestKey: w.next('pk') }), 201)).pack as Any; n(pack2.id, 'pack prepared');
  const d1 = (await ok(h.request('/v1/oversight/disclosures', who.assistant, { pack: pack.id, requestKey: w.next('ds') }), 201)).disclosure as Any; n(d1.id, 'disclosure published');
  await ok(h.request('/v1/oversight/disclosures/decide', who.deputy, { disclosure: d1.id, outcome: 'approved', note: 'Synthetic publish' }));
  const pack3 = (await ok(h.request('/v1/oversight/packs', who.assistant, { month: '2026-10', requestKey: w.next('pk') }), 201)).pack as Any; n(pack3.id, 'pack for disclosure');
  await ok(h.request('/v1/oversight/packs/decide', who.deputy, { pack: pack3.id, outcome: 'approved', note: 'Synthetic release' }));
  const d2 = (await ok(h.request('/v1/oversight/disclosures', who.assistant, { pack: pack3.id, requestKey: w.next('ds') }), 201)).disclosure as Any; n(d2.id, 'disclosure drafted');
  const review = (await ok(h.request('/v1/oversight/access-reviews', who.auditor, { requestKey: w.next('rv') }), 201)).review as Any; n(review.id, 'access review');
  const item = (review.items as Any[]).find(i => i.personId === demoOvAssistant);
  if (item) await ok(h.request('/v1/oversight/access-reviews/decide', who.deputy, { review: review.id, item: item.ref, outcome: 'retain', note: 'Synthetic decision: the privilege is in use for the packs.' }));

  // ---- A module change waiting for a decision (temple B: switch oversight off). ----
  const op = await sign(demoRegistryOperator, 'registry-operator@syn-state');
  await ok(h.request('/v1/hospitality/module/propose', op, { temple: w.temple('b'), module: 'oversight', state: 'suspended', reason: 'Synthetic module change waiting for a decision' }), 201);

  // ---- The roles a live temple runs on: EO-final, the administrator, and the Ministry's registry people. ----
  w.minute();
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string, id: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true, true), id }; h.accounts.get(login)!.assignments.push(a); return a.id; };
  const finalOfficer = await sign(demoApprover, seat(demoApprover, 'executive-officer', 'executive-officer-final@temple-a'));
  w.minute();
  const administrator = await sign(demoApprover, 'appointed-administrator@temple-a');
  who = await refresh(); w.minute();
  const sessions: Record<string, string> = {
    executiveOfficer: who.eoA, finalOfficer, administrator, executiveOfficerB: who.eoB, cashier: await sign(demoLogin, 'cashier@temple-a'),
    deputy: who.deputy, secondDeputy: who.secondDeputy, deputyOtherDistrict: who.deputy2, assistant: who.assistant, auditor: who.auditor, stateReader: who.reader, commissioner: who.commissioner,
    inspector: who.inspector, otherInspector: who.otherInspector,
    registryOperator: await sign(demoRegistryOperator, 'registry-operator@syn-state'), registryApprover: await sign(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1'), ruleDecider: await sign(demoLogin, 'registry-approver@state'),
  };
  const records = { ...F, b1, v3, v4, v11, v13, xWaiting, xApproved, xGot, xRejected, xWithdrawn, xOwn, pack, pack2, pack3, d1, d2, review } as Record<string, Any>;
  return { h, w, names, sessions, records, temple: w.temple('a'), templeB: w.temple('b'), today: istDay(h.clock()) };
}
export type OversightContractWorld = Awaited<ReturnType<typeof oversightContractWorld>>;
