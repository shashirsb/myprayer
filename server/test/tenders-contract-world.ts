// The Tenders, Contracts & Works world shared by the role contract (test/tenders-ui-contract.test.ts) and the local screen preview
// (dev/browser/tenders-preview.ts): a test temple with a record in every state a module-16 screen can show, and a signed-in session for every role
// that opens those pages. Synthetic data only. Clock: Sunday 2027-01-10 10:00 IST at the start (test/tenders-world.ts), then three jumps forward:
// the bids open (day 9), the works start (day 10), and a milestone falls late (day 13).
//
// Tender codes TND-1 … TND-12 are the ones the demo roster binds panel members, sanctioners and vendor staff to (dev/demo.ts tenderCodes):
//   TND-13 open for bids; TND-1 bids opened, panel checking          TND-2 evaluated, large (first of two signatures given)   TND-3 contract in progress (everything on it)
//   TND-4 contract completed                   TND-5 awarded, award challenged (open)                    TND-6 awarded, rate contract executed
//   TND-7 contract drafted, vendor accepted    TND-8 contract drafted, waiting for the vendor            TND-9 two envelopes, technical opening done
//   TND-10 contract closed                     TND-11 evaluated with a single bid (low competition)      TND-12 awarded, challenge dismissed, rate contract draft
import { demoApprover, demoModuleAdmin, demoTenderPanel } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { istDay } from '../src/settlement.ts';
import { addDays, istInstant } from '../src/hospitality-core.ts';
import { tendersWorld } from './tenders-world.ts';

export type Names = Map<string, string>;
type Any = Record<string, any>;

export async function tendersContractWorld() {
  process.env.MYPRAYER_DEMO_MANY_TENDERS = '1';   // binds TND-7 … TND-14 as well (dev/demo.ts); other rosters keep six
  const x = await tendersWorld({ activate: { tenders: ['a', 'b'], procurement: ['a'] } });
  const { w, h, ok, req, who, day } = x;
  const names: Names = new Map();
  const n = (id: string, label: string) => { names.set(id, '{' + label + '}'); return id; };
  const BIG = 'PLINTH; Plinth repair; cum; 600; 2000\nPAINT; Wall painting; sqm; 100; 100';   // ₹12,10,000: two award signers
  const R = (t: Any) => t.id as string;

  // The EO of an EO-final one-line temple (the laptop shape) signs in again after every jump of the clock.
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  { const a = { ...assignmentFor('executive-officer', place, h.clock().getTime(), true, true), id: 'executive-officer-final@temple-a' }; (h as Any).accounts.get(demoApprover)!.assignments.push(a); }
  const eo = async () => { w.minute(); return h.signIn(demoApprover, 'executive-officer-final@temple-a'); };

  // ---- Vendors in every state. ----
  const v1 = await x.vendor(1), v2 = await x.vendor(2), v3 = await x.vendor(3);
  n(v1, 'vendor one'); n(v2, 'vendor two'); n(v3, 'vendor three');
  const registered = async (k: number, ref: string) => (await ok(req('/v1/tenders/vendors', await who.officer(), { requestKey: w.next('ven'), name: 'Synthetic Builders ' + k, registrationRef: ref, city: 'Hassan', categories: 'works' }))).vendor as Any;
  const vPending = await registered(4, 'SYN-REG-3004'); n(vPending.id, 'vendor pending');
  const vDebarred = await registered(5, 'SYN-REG-3005'); n(vDebarred.id, 'vendor debarred');
  await ok(req('/v1/tenders/vendors/verify', await who.sanction(), { vendor: vDebarred.id, outcome: 'verified', note: 'Synthetic verification' }), 200);
  await ok(req('/v1/tenders/vendors/debar', await who.sanction2(), { vendor: vDebarred.id, until: day(300), reason: 'Synthetic debarment for the contract world' }), 200);
  const vRejected = await registered(6, 'SYN-REG-3006'); n(vRejected.id, 'vendor rejected');
  await ok(req('/v1/tenders/vendors/verify', await who.sanction(), { vendor: vRejected.id, outcome: 'rejected', note: 'Synthetic rejection of the papers' }), 200);

  // ---- Tenders before the bids close. ----
  const route = async (t: Any) => ok(req('/v1/tenders/route', await who.officer(), { tender: t.id }), 200);
  const sanction = async (t: Any, big = false) => ok(req('/v1/tenders/sanction', big ? await eo() : await who.sanction(), { tender: t.id, decision: 'approve', reason: 'Synthetic sanction of the estimate' }), 200);
  const publish = async (t: Any) => ok(req('/v1/tenders/publish', await who.officer(), { tender: t.id }), 200);
  const live = async (code: string, fields: Any = {}, two = false) => { const t = await x.create({ code, title: 'Synthetic work ' + code, ...fields }); if (two) await ok(req('/v1/tenders/envelopes', await who.officer(), { tender: t.id, envelopes: 'two' }), 200); await route(t); await sanction(t, !!fields.items); await publish(t); return x.fresh(t.id); };
  const draft = await x.create({ code: 'TND-D1', title: 'Gopura lighting (draft)' }); n(draft.id, 'tender draft');
  const routed = await x.create({ code: 'TND-R1', title: 'Kitchen roof sheeting (waiting for sanction)' }); await route(routed); n(routed.id, 'tender routed');
  const sanctioned = await x.create({ code: 'TND-S1', title: 'Ghat steps repair (sanctioned)' }); await route(sanctioned); await sanction(sanctioned); n(sanctioned.id, 'tender sanctioned');
  const open1 = await live('TND-13', { title: 'Compound wall painting (open for bids)', bidDueDay: day(20) }); n(open1.id, 'tender open for bids');
  const b1 = (await ok(x.bid(open1, v1, 1))).bid, b2 = (await ok(x.bid(open1, v2, 0.9))).bid, b3 = (await ok(x.bid(open1, v3, 1.1))).bid; n(b1.id, 'bid sealed'); n(b2.id, 'bid sealed 2'); n(b3.id, 'bid withdrawn');
  await ok(req('/v1/tenders/bids/withdraw', await who.officer(), { bid: b3.id, reason: 'Synthetic withdrawal by the vendor' }), 200);
  await ok(req('/v1/tenders/corrigendum', await who.officer(), { tender: open1.id, bidDueDay: day(22), bidDueTime: '15:00', reason: 'Synthetic extension of the due date' }), 200);
  const cancelled = await x.create({ code: 'TND-X1', title: 'Flag mast (cancelled)' }); await ok(req('/v1/tenders/cancel', await who.officer(), { tender: cancelled.id, reason: 'Synthetic cancellation of the tender' }), 200); n(cancelled.id, 'tender cancelled');
  const cancelled2 = await x.create({ code: 'TND-X3', title: 'Temple bell frame (cancelled, not yet retendered)' }); await ok(req('/v1/tenders/cancel', await who.officer(), { tender: cancelled2.id, reason: 'Synthetic cancellation of the tender' }), 200); n(cancelled2.id, 'tender cancelled 2');
  const retender = (await ok(req('/v1/tenders/retender', await who.officer(), { tender: cancelled.id, requestKey: w.next('rt'), code: 'TND-X2', bidDueDay: day(30), bidDueTime: '15:00' }))).tender as Any; n(retender.id, 'tender retender');
  // Tenders whose bids close on day 9 (bound codes: panel, signers and vendor staff).
  const items: Record<string, string> = { 'TND-2': BIG };
  const due: Record<string, Any> = {};
  const factors: Record<string, number[]> = { 'TND-11': [1] };
  for (const code of ['TND-1', 'TND-2', 'TND-3', 'TND-4', 'TND-5', 'TND-6', 'TND-7', 'TND-8', 'TND-9', 'TND-10', 'TND-11', 'TND-12']) {
    const t = await live(code, { title: 'Synthetic work ' + code, ...(items[code] ? { items: items[code] } : {}) }, code === 'TND-9');
    if (code === 'TND-1') {
      const ask = async (question: string) => (await ok(req('/v1/tenders/clarifications', await who.vendor(0, code), { tender: t.id, requestKey: w.next('clr'), question }))).clarification as Any;
      const answered = await ask('Is lime mortar required for the plinth?'); await ok(req('/v1/tenders/clarifications/answer', await who.officer(), { clarification: answered.id, answer: 'Lime mortar as per the heritage norms (synthetic)' }), 200);
      n((await ask('Can the work start before the festival ends?')).id, 'question open');
    }
    due[code] = t; n(t.id, 'tender ' + code);
  }
  // Two envelopes need a technical envelope on every bid; the others are plain bids at 1.0, 0.9 and 1.1 of the estimate (vendor two is the lowest).
  const bids: Record<string, Any[]> = {};
  for (const [code, t] of Object.entries(due)) {
    const list: Any[] = []; bids[code] = list;
    for (const [i, f] of (factors[code] ?? [1, 0.9, 1.1]).entries()) {
      const tech = code === 'TND-9' ? { technicalRef: 'TECH-SYN-' + i, technicalSummary: 'Synthetic technical envelope: experience and equipment list' } : {};
      list.push((await ok(x.bid({ ...t, emdMinor: t.emdMinor } as never, [v1, v2, v3][i]!, f, tech))).bid);
    }
  }

  // ---- Day 9: the bids open; the panel checks; awards are signed. ----
  const openAt = async (t: Any) => ok(x.open(t as never, t.code), 200);
  const first = due['TND-1']!;
  await x.at(first.bidDueAt.slice(0, 10), '15:30');
  for (const code of Object.keys(due)) await ok(req('/v1/tenders/open', await who.officer(), { tender: due[code]!.id, present: [demoTenderPanel[0], demoTenderPanel[1]].join('\n') }), 200);
  void openAt;
  const finalised = async (code: string, qualified: boolean[] = [true, true, true]) => {
    const t = due[code]!;
    await x.declare(t as never, [0, 1]);
    for (const [i, b] of bids[code]!.entries()) await x.evaluate(t as never, b.id, qualified[i] ?? true, [0, 1]);
    await ok(req('/v1/tenders/evaluations/finalise', await who.panel(0, code), { tender: t.id }), 200);
  };
  // TND-1: the panel is still checking (declarations made, one bid marked).
  await x.declare(first as never, [0, 1]); await x.evaluate(first as never, bids['TND-1']![0]!.id, true, [0]);
  // TND-9: two envelopes, technical opening done, still to evaluate.
  // Evaluated: TND-2 (two signers), TND-11 (one bid); awarded: the rest that need a contract or a challenge.
  for (const code of ['TND-2', 'TND-3', 'TND-4', 'TND-5', 'TND-6', 'TND-7', 'TND-8', 'TND-10', 'TND-11', 'TND-12']) await finalised(code);
  const awardOf = async (code: string, session?: string) => ok(req('/v1/tenders/award', session ?? await who.signer(0, code), { tender: due[code]!.id, decision: 'approve', reason: 'Synthetic award approval', justification: 'Only one bid was received; the price is within the estimate' }), 200);
  await awardOf('TND-2');   // the first of two signatures
  for (const code of ['TND-3', 'TND-4', 'TND-5', 'TND-6', 'TND-7', 'TND-8', 'TND-10', 'TND-12']) await awardOf(code);
  const fresh = async (code: string) => x.fresh(due[code]!.id);

  // ---- Challenges and rate contracts (before any contract is drafted on those tenders). ----
  const challenge = async (code: string, grounds: string) => (await ok(req('/v1/tenders/challenges', await who.vendor(0, code), { tender: due[code]!.id, requestKey: w.next('chl'), grounds }))).challenge as Any;
  const open5 = await challenge('TND-5', 'The lowest bid ignored the lime mortar specification published in the clarification'); n(open5.id, 'challenge open');
  const done12 = await challenge('TND-12', 'The award does not account for the corrigendum issued on the due date');
  await ok(req('/v1/tenders/challenges/decide', await who.signer(1, 'TND-12'), { challenge: done12.id, outcome: 'dismissed', reason: 'Synthetic dismissal: the corrigendum was published to every bidder' }), 200); n(done12.id, 'challenge dismissed');
  const rateOf = async (code: string) => (await ok(req('/v1/tenders/rate-contracts', await who.officer(), { tender: due[code]!.id, requestKey: w.next('rc'), validFrom: day(11), validTo: day(180), ceilings: 'PLINTH=20\nPAINT=200' }))).rateContract as Any;
  const rcDone = await rateOf('TND-6'); n(rcDone.id, 'rate contract executed');
  await ok(req('/v1/tenders/rate-contracts/execute', await who.signer(1, 'TND-6'), { rateContract: rcDone.id, reason: 'Synthetic execution of the rate contract' }), 200);
  const rcDraft = await rateOf('TND-12'); n(rcDraft.id, 'rate contract draft');
  // A concession by forward auction, with one bid (closes today).
  const conc = (await ok(req('/v1/tenders/concessions', await who.officer(), { requestKey: w.next('con'), code: 'TND-12', title: 'Flower stall licence near the east gate', space: 'East gate stall 3 (synthetic)', estateRef: 'PRP-SYN-7', reserveFee: 10000, years: 2, closesDay: day(15), closesTime: '18:00' }))).concession as Any; n(conc.id, 'concession');
  await ok(req('/v1/tenders/concessions/bid', await who.vendor(1, 'TND-12'), { concession: conc.id, fee: 10200 }), 200);

  // ---- Contracts: drafted, accepted, executed. ----
  const mk = async (code: string, fields: Any = {}) => x.contract(await fresh(code), fields);
  const accept = async (code: string, c: Any) => ok(req('/v1/works/contracts/accept', await who.vendor(1, code), { contract: c.id, signatory: 'Synthetic Builders 2', signRef: 'SIGN-SYN-' + code }), 200);
  const execute = async (code: string, c: Any) => ok(req('/v1/works/contracts/execute', await who.signer(1, code), { contract: c.id, reason: 'Synthetic execution' }), 200);
  const cDraft = await mk('TND-8'); n(cDraft.id, 'contract drafted');
  const cAccepted = await mk('TND-7'); await accept('TND-7', cAccepted); n(cAccepted.id, 'contract accepted');
  const c3 = await mk('TND-3', { milestones: 'Plinth repair; ' + day(11) + '; 40\nPainting; ' + day(60) + '; 40\nHandover; ' + day(120) + '; 20' }); await accept('TND-3', c3); await execute('TND-3', c3); n(c3.id, 'contract in progress');
  const c4 = await mk('TND-4'); await accept('TND-4', c4); await execute('TND-4', c4); n(c4.id, 'contract completed');
  const c10 = await mk('TND-10'); await accept('TND-10', c10); await execute('TND-10', c10); n(c10.id, 'contract closed');

  // ---- Day 10: the works. ----
  await x.at(day(10), '11:00');
  const site = async (c: Any, code: string, progress: Record<string, number>, certify: string[]) => {
    const v = (await x.contractView(c.id, await who.officer())).contract;
    for (const m of v.milestones as Any[]) {
      const p = progress[m.name]; if (p === undefined) continue;
      await ok(req('/v1/works/milestones/progress', await who.engineer(), { contract: c.id, milestone: m.id, progress: p, note: 'Synthetic site progress' }), 200);
      if (p >= 100 && (certify.includes(m.name) || certify.includes('+' + m.name))) await ok(req('/v1/works/milestones/claim', await who.vendor(1, code), { contract: c.id, milestone: m.id }), 200);
      if (certify.includes(m.name)) await ok(req('/v1/works/milestones/certify', await who.certifier(), { contract: c.id, milestone: m.id, decision: 'certify', note: 'Synthetic certification' }), 200);
    }
    return v;
  };
  // TND-3: milestone one claimed, milestone two half done, handover not started.
  const v3c = await site(c3, 'TND-3', { 'Plinth repair': 100, Painting: 100 }, ['+Plinth repair']);
  void v3c;
  const meas = async (c: Any, code: string, item: string, q: number, loc: string) => (await ok(req('/v1/works/measurements', await who.engineer(), { contract: c.id, requestKey: w.next('msr'), itemCode: item, quantity: q, day: day(10), location: loc }))).measurement as Any;
  const mRecorded = await meas(c3, 'TND-3', 'PAINT', 20, 'East wall'); n(mRecorded.id, 'measurement recorded');
  const mAck = await meas(c3, 'TND-3', 'PAINT', 15, 'South wall'); await ok(req('/v1/works/measurements/acknowledge', await who.vendor(1, 'TND-3'), { measurement: mAck.id }), 200); n(mAck.id, 'measurement acknowledged');
  const mRej = await meas(c3, 'TND-3', 'PAINT', 10, 'West wall'); await ok(req('/v1/works/measurements/acknowledge', await who.vendor(1, 'TND-3'), { measurement: mRej.id }), 200);
  await ok(req('/v1/works/measurements/check', await who.certifier(), { measurement: mRej.id, outcome: 'rejected', note: 'Synthetic rejection: wrong wall' }), 200); n(mRej.id, 'measurement rejected');
  const mCert = await meas(c3, 'TND-3', 'PLINTH', 3, 'North plinth'); await ok(req('/v1/works/measurements/acknowledge', await who.vendor(1, 'TND-3'), { measurement: mCert.id }), 200);
  await ok(req('/v1/works/measurements/check', await who.certifier(), { measurement: mCert.id, outcome: 'certified', note: 'Synthetic check measurement' }), 200); n(mCert.id, 'measurement certified');
  // A bill on the certified measurement, approved and paid; a second certified measurement billed in a second bill waiting for approval.
  const finance = async () => who.finance();
  const bill1 = (await ok(req('/v1/works/bills', await who.accountant(), { contract: c3.id, requestKey: w.next('wb'), kind: 'running' }))).bill as Any; n(bill1.id, 'bill paid');
  await ok(req('/v1/works/bills/decide', await finance(), { bill: bill1.id, decision: 'approve', reason: 'Synthetic approval of the bill' }), 200);
  await ok(req('/v1/works/bills/release', await who.accountant(), { bill: bill1.id }), 200);
  const billed = async (q: number, loc: string, label: string, then?: (b: Any) => Promise<unknown>) => {
    const mm = await meas(c3, 'TND-3', 'PLINTH', q, loc); await ok(req('/v1/works/measurements/acknowledge', await who.vendor(1, 'TND-3'), { measurement: mm.id }), 200);
    await ok(req('/v1/works/measurements/check', await who.certifier(), { measurement: mm.id, outcome: 'certified', note: 'Synthetic check measurement' }), 200);
    const b = (await ok(req('/v1/works/bills', await who.accountant(), { contract: c3.id, requestKey: w.next('wb'), kind: 'running' }))).bill as Any; n(b.id, label);
    if (then) await then(b);
    return b;
  };
  const bill2 = await billed(2, 'North plinth, second course', 'bill approved', async b => ok(req('/v1/works/bills/decide', await finance(), { bill: b.id, decision: 'approve', reason: 'Synthetic approval of the bill' }), 200));
  const bill4 = await billed(1, 'North plinth, third course', 'bill rejected', async b => ok(req('/v1/works/bills/decide', await finance(), { bill: b.id, decision: 'reject', reason: 'Synthetic rejection: wrong quantity' }), 200));
  const bill3 = await billed(1, 'North plinth, fourth course', 'bill recorded');
  void bill4;
  // Amendments: one waiting, one approved, one rejected.
  const amend = async (fields: Any) => (await ok(req('/v1/works/amendments', await who.officer(), { contract: c3.id, requestKey: w.next('amd'), ...fields }))).amendment as Any;
  const aApproved = await amend({ kind: 'time', newEndDay: day(140), reason: 'Rain delay on site' }); n(aApproved.id, 'amendment approved');
  await ok(req('/v1/works/amendments/decide', await who.signer(1, 'TND-3'), { amendment: aApproved.id, decision: 'approve', reason: 'Synthetic approval of the extension' }), 200);
  const aRejected = await amend({ kind: 'time', newEndDay: day(150), reason: 'A second delay without proof' }); n(aRejected.id, 'amendment rejected');
  await ok(req('/v1/works/amendments/decide', await who.signer(1, 'TND-3'), { amendment: aRejected.id, decision: 'reject', reason: 'Synthetic rejection: no proof' }), 200);
  const aPending = await amend({ kind: 'quantity', itemCode: 'PAINT', quantity: 110, reason: 'More wall area than measured at tender' }); n(aPending.id, 'amendment pending');
  // Defects are reported in the defect liability period of a completed contract (TND-4, below).
  // Earnest money of the awarded tender is released for the losing bids; the performance security is recorded.
  await ok(req('/v1/tenders/securities/performance', await who.officer(), { contract: c3.id, reference: 'BG-SYN-003', amount: ((await x.contractView(c3.id, await who.officer())).contract.securityMinor) / 100, validUntil: day(600) }), 201);

  // TND-4: complete (every milestone certified, no measurement waiting), with the defect period set to zero days so it can close today (TW-12).
  await x.rule('TW-12', { dlpDays: 0, ministryShowsVendors: true });
  // Two rule versions in flight for the Ministry pages: TW-3 proposed (waiting for a review), TW-5 reviewed (waiting for the department's decision).
  { const m0 = await x.ministry();
    const propose = async (rule: string, parameters: Any) => (await ok(req('/v1/hospitality/rules/propose', m0.operator, { rule, jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for ' + rule + ' (local verification only).', parameters, reason: 'Synthetic fixture' }))).version as Any;
    await propose('TW-3', { emdPercent: 2, minBids: 3, lowCompetition: 'justify' });
    const v5 = await propose('TW-5', { minEvaluators: 2, abnormalLowPercent: 20, conflictDeclaration: true });
    await ok(req('/v1/hospitality/rules/review', m0.approver, { version: v5.id, recommendation: 'approve', note: 'Synthetic review' }), 200); }
  const finish = async (c: Any, code: string) => {
    const v = (await x.contractView(c.id, await who.officer())).contract;
    for (const m of v.milestones as Any[]) {
      await ok(req('/v1/works/milestones/progress', await who.engineer(), { contract: c.id, milestone: m.id, progress: 100, note: 'Synthetic site progress' }), 200);
      await ok(req('/v1/works/milestones/claim', await who.vendor(1, code), { contract: c.id, milestone: m.id }), 200);
      await ok(req('/v1/works/milestones/certify', await who.certifier(), { contract: c.id, milestone: m.id, decision: 'certify', note: 'Synthetic certification' }), 200);
    }
    await ok(req('/v1/works/contracts/complete', await who.certifier(), { contract: c.id, note: 'Synthetic completion certificate' }), 200);
  };
  await finish(c4, 'TND-4');
  const report = async (description: string) => (await ok(req('/v1/works/defects', await who.engineer(), { contract: c4.id, requestKey: w.next('def'), description, location: 'North plinth', dueDay: day(40) }))).defect as Any;
  const defect = await report('Hairline crack in the new plinth plaster'); n(defect.id, 'defect open');
  const fixed = await report('Paint peeling on the east wall of the plinth'); n(fixed.id, 'defect rectified');
  await ok(req('/v1/works/defects/rectify', await who.vendor(1, 'TND-4'), { defect: fixed.id, note: 'Scraped, primed and repainted the east wall' }), 200);
  await finish(c10, 'TND-10');

  // ---- Day 13: a milestone of the running contract is now late. ----
  await x.at(day(13), '11:00');
  await ok(req('/v1/works/contracts/close', await who.certifier(), { contract: c10.id, note: 'Synthetic closure after the defect period' }), 200);

  // ---- Roles: the EO of an EO-final one-line temple (the laptop shape), and the module administrator. ----
  w.minute();
  const seat = (login: string, role: string, id: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true, true), id }; (h as Any).accounts.get(login)!.assignments.push(a); return a.id; };
  const eoFinal = await eo();
  w.minute();
  const administrator = await h.signIn(demoModuleAdmin, seat(demoModuleAdmin, 'tenders-administrator', 'tenders-administrator@temple-a'));
  const m = await x.ministry();
  const sessions: Record<string, string> = {
    administrator, finalOfficer: eoFinal, executiveOfficer: await who.exec(), sanction: await who.sanction(), officer: await who.officer(), officerB: await who.officer('b'),
    panel: await who.panel(0, 'TND-1'), panelSecond: await who.panel(1, 'TND-1'), panelOther: await who.panel(2, 'TND-9'),
    signer: await who.signer(0, 'TND-2'), signerSecond: await who.signer(1, 'TND-3'), signerSmall: await who.signer(2, 'TND-2'),
    contractor: await who.vendor(1, 'TND-3'), contractorBid: await who.vendor(0, 'TND-1'), contractorChallenger: await who.vendor(0, 'TND-5'), contractorAccept: await who.vendor(1, 'TND-8'), contractorOpen: await who.vendor(0, 'TND-13'), contractorDefect: await who.vendor(1, 'TND-4'), contractorConcession: await who.vendor(0, 'TND-12'),
    engineer: await who.engineer(), certifier: await who.certifier(), accountant: await who.accountant(), finance: await who.finance(),
    cashier: w.cashier,
    ministryOperator: m.operator, ministryApprover: m.approver, ministryRuleDecider: m.ruleDecider, ministry1: m.d1, ministry2: m.d2, ministryState: m.state,
  };
  const records = { draft, routed, sanctioned, open1, cancelled, cancelled2, retender, b1, b2, b3, vPending, vDebarred, vRejected, open5, done12, rcDone, rcDraft, conc,
    cDraft, cAccepted, c3, c4, c10, mRecorded, mAck, mRej, mCert, bill1, bill2, bill3, aApproved, aRejected, aPending, defect, tender1: due['TND-1']!, tender2: due['TND-2']!, tender3: due['TND-3']!, tender4: due['TND-4']!, tender5: due['TND-5']!,
    tender6: due['TND-6']!, tender7: due['TND-7']!, tender8: due['TND-8']!, tender9: due['TND-9']!, tender10: due['TND-10']!, tender11: due['TND-11']!, tender12: due['TND-12']!,
    v1: { id: v1 }, v2: { id: v2 }, v3: { id: v3 } } as Record<string, Any>;
  void istInstant; void istDay; void addDays; void R;
  return { x, h, w, names, sessions, records, temple: w.temple('a'), code: w.code('a'), today: istDay(h.clock()) };
}
export type TendersContractWorld = Awaited<ReturnType<typeof tendersContractWorld>>;
