// The Festival Control world shared by the role contract (test/festival-ui-contract.test.ts) and the local screen preview: a test temple with a
// festival in every state a festival screen can show (draft, awaiting approval, approved, live, closed) and a signed-in session for every role
// that opens those pages. Synthetic data only. Clock: Sunday 2027-01-10 10:00 IST at the start (test/hospitality-world.ts).
import { demoGrantApprover, demoModuleAdmin } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { festivalWorld } from './festival-world.ts';

export type Names = Map<string, string>;
const DAY = 86_400_000;

export async function festivalContractWorld() {
  const f = await festivalWorld();
  const { ok, req, p, w, h } = f;
  const names: Names = new Map();
  const n = (id: string, label: string) => { names.set(id, '{' + label + '}'); return id; };

  // ---- Plans waiting before the clock moves: a draft, one awaiting approval, two approved (one goes live, one is closed early). ----
  const draft = await f.create({ code: 'FES-DRAFT', name: 'Draft festival', startDay: f.day(30), endDay: f.day(31) }); n(draft.id, 'festival draft');
  const filled = await f.fill(draft); void filled;
  let pend = await f.create({ code: 'FES-PEND', name: 'Pending festival', startDay: f.day(20), endDay: f.day(21) }); n(pend.id, 'festival pending');
  pend = await f.fill(pend); pend = await f.gates(pend); pend = await f.procession(pend);
  await ok(req('/v1/festival/plans/submit', p.officer.a, { festival: pend.id, version: pend.version }), 200);
  const approved = await f.approved({ code: 'FES-OK', name: 'Approved festival', startDay: f.day(8), endDay: f.day(9) }); n(approved.id, 'festival approved');
  const liveA = await f.approved({ code: 'FES-LIVE', name: 'Live festival' });
  const closedA = await f.approved({ code: 'FES-DONE', name: 'Closed festival' });
  await f.jump(3 * DAY);
  const live = await f.goLive(liveA); n(live.id, 'festival live');
  const closed = await f.goLive(closedA); n(closed.id, 'festival closed');

  // ---- The live festival: shifts, a count, a problem, a cleaning request, a notice, an announcement and a price list waiting. ----
  const s1 = await f.shift(live, { headcount: 2 }); n(s1.id, 'shift one');
  await ok(f.assign(s1, 'demo-marshal'), 200);
  const s3 = await f.shift(live, { headcount: 1, staffKind: 'volunteer', postRef: 'HALL1', start: '14:00', end: '19:00' }); n(s3.id, 'shift three');
  await ok(f.assign(s3, 'demo-volunteer'), 200);
  const s2 = await f.shift(live, { headcount: 1, postRef: 'Q1', start: '13:00', end: '18:00' }); n(s2.id, 'shift two');
  await f.at(live.startDay, '07:05');
  await ok(req('/v1/festival/shifts/attend', p.marshal.a, { shift: s1.id, direction: 'in' }), 200);
  await ok(f.count(live, 'GATE1', 560), 201);
  const inc = (await ok(req('/v1/festival/incidents', p.marshal.a, { festival: live.id, requestKey: w.next('inc'), category: 'medical', severity: 'high', zone: 'GATE1', description: 'A devotee felt dizzy at the east gate (synthetic)' }))).incident; n(inc.id, 'incident open');
  const detail = await f.detail(live.id);
  const area = (await ok(req('/v1/festival/choices', p.control.a), 200)).areas?.[0];
  if (area) await req('/v1/festival/sanitation', p.control.a, { festival: live.id, requestKey: w.next('san'), area: area.id, day: live.startDay, time: '13:00', reason: 'Extra cleaning after the procession' });
  const notice = (await ok(req('/v1/festival/notices', p.control.a, { festival: live.id, requestKey: w.next('ntc'), topic: 'PARKING', title_kn: 'ಪಾರ್ಕಿಂಗ್ ಸ್ಥಳ', body_kn: 'ಪೂರ್ವ ದ್ವಾರದ ಬಳಿ ವಾಹನ ನಿಲುಗಡೆ ಲಭ್ಯವಿದೆ.', title_en: 'Parking', body_en: 'Parking is available near the east gate.' }))).notice; n(notice.id, 'notice draft');
  const pa = await req('/v1/festival/announcements', p.control.a, { festival: live.id, requestKey: w.next('fpa'), zones: 'GATE1,Q1', priority: 'routine', text_kn: 'ದಯವಿಟ್ಟು ಸಾಲಿನಲ್ಲಿ ನಿಲ್ಲಿ', text_en: 'Please keep to the queue lines', reason: 'Queue building at the gate' });
  if (pa.status === 200 || pa.status === 201) n(pa.json().announcement.id, 'announcement waiting');
  const pl = await req('/v1/festival/prices', p.officer.a, { festival: live.id, requestKey: w.next('fpl'), items: 'DARSHAN|Special darshan|ticket|100\nLADDU|Laddu prasada|prasada|25' });
  if (pl.status === 200 || pl.status === 201) n(pl.json().priceList.id, 'price list draft');
  // The closed festival: closed early with a review waiting for approval.
  await ok(req('/v1/festival/plans/close', p.control.a, { festival: closed.id, note: 'Closing the festival early', early: 'yes' }), 200);
  const rv = await ok(req('/v1/festival/reviews', p.officer.a, { festival: closed.id, requestKey: w.next('rev'), summary: 'The festival ran safely and the gates stayed calm (synthetic).', findings: `Add a second marshal at the east gate | demo-festival-control | ${f.day(10)}` }));
  await ok(req('/v1/festival/reviews/submit', p.officer.a, { review: rv.review.id }), 200); n(rv.review.id, 'review waiting');
  void detail;

  // ---- The roles a live temple runs on (EO-final, one line of review, like the laptop temple). ----
  w.minute();
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true, true), id: role + '@final' }; h.accounts.get(login)!.assignments.push(a); return a.id; };
  const administrator = await h.signIn(demoModuleAdmin, seat(demoModuleAdmin, 'festival-administrator'));
  const finalOfficer = await h.signIn(demoGrantApprover, seat(demoGrantApprover, 'executive-officer'));
  w.minute();
  const sessions: Record<string, string> = {
    administrator, finalOfficer, officer: p.officer.a, approver: p.approver.a, self: p.self, control: p.control.a, marshal: p.marshal.a, marshal2: p.marshal2.a, volunteer: p.volunteer.a, volunteer2: p.volunteer2.a,
    otherOfficer: p.officer.b, ministry1: p.ministry1, ministry2: p.ministry2, state: p.state, operator: p.operator, regApprover: p.regApprover, ruleDecider: p.ruleDecider,
  };
  const records = { draft, pend, approved, live, closed, s1, s2, inc, notice };
  return { f, h, w, names, sessions, records, temple: w.temple('a'), today: w.today };
}
