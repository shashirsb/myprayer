// The Devotee support and grievances world shared by the role contract (test/grievance-ui-contract.test.ts), the approvals and crawl checks
// (test/grievance-approvals.test.ts) and the local screen preview: a test temple with a case in every state a screen can show (new and not yet
// sent to an officer, with an officer, answered, closed, late, late and shown to the EO, reopened on appeal), lost property (kept, waiting for a
// second person, handed over), lost-item reports (open, matched), missing people (a child still missing and escalated, one found, one back with
// family, one closed), helpline callbacks, complaint lists (waiting, approved, rejected), public-source blocks (waiting, in force), attachments,
// feedback, and a signed-in session for every role that opens these pages. Synthetic data only. Clock: Wednesday 2027-01-13 at the end.
import { demoGrantApprover, demoGrievanceOfficer, demoHelpdesk, demoLogin, demoModuleAdmin, demoRegistryApprover, demoRegistryOperator, demoSecondGrievanceOfficer } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { phone, supportWorld } from './grievance-support-world.ts';

export type Names = Map<string, string>;
const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001', 'hex').toString('base64');
const hour = 3_600_000;

export async function grievanceContractWorld() {
  const x = await supportWorld();
  const { w, h } = x;
  const names: Names = new Map();
  const n = (id: string, label: string) => { names.set(id, '{' + label + '}'); return id; };
  const ok = w.ok;
  // h.signIn remembers its sessions; after the clock moves on they have expired, so sign in again without the cache.
  const fresh = async (login: string, assignment: string) => {
    const auth = await h.request('/v1/dev/sign-in', '', { login, password: h.password });
    if (auth.status !== 200) throw new Error('sign-in ' + login + ': ' + auth.text);
    const selected = await h.request('/v1/assignment', auth.cookie, { assignment });
    if (selected.status !== 200) throw new Error('assignment ' + assignment + ': ' + selected.text);
    return selected.cookie;
  };
  const sign = async () => {
    w.minute();
    x.desk.a = await fresh(demoHelpdesk, 'helpdesk-operator@temple-a'); x.desk.b = await fresh(demoHelpdesk, 'helpdesk-operator@temple-b');
    x.officer.a = await fresh(demoGrievanceOfficer, 'grievance-officer@temple-a'); x.officer.b = await fresh(demoGrievanceOfficer, 'grievance-officer@temple-b');
    x.officer2 = await fresh(demoSecondGrievanceOfficer, 'grievance-officer@temple-a');
    w.minute();
    x.desk2 = await fresh(demoLogin, 'helpdesk-operator@temple-a');
    x.eo.a = await fresh(demoLogin, 'executive-officer@temple-a');
  };
  const record = async (fields: Record<string, unknown> = {}) => (await ok(h.request('/v1/grievances/cases', x.desk.a, { requestKey: w.next('grv'), channel: 'help-desk', language: 'en',
    category: 'cleanliness', description: 'Washrooms near the north gate were not cleaned during the evening rush.', ...fields }))).case as { id: string; number: string; version: number };
  const assign = async (id: string, fields: Record<string, unknown> = {}, who = x.desk.a) => {
    const d = await x.detail(id, who);
    return ok(h.request('/v1/grievances/cases/assign', who, { case: id, version: d.version, category: d.category, priority: d.priority, assignee: x.assignee(), ...fields }), 200);
  };
  const respond = async (id: string, who = x.officer.a) => { const d = await x.detail(id); return ok(h.request('/v1/grievances/cases/respond', who, { case: id, version: d.version, requestKey: w.next('grs'),
    text: 'Thank you. The washrooms are now cleaned every two hours and the supervisor signs the sheet.' }), 200); };
  const resolve = async (id: string, who = x.officer.a) => { const d = await x.detail(id); return ok(h.request('/v1/grievances/cases/resolve', who, { case: id, version: d.version, requestKey: w.next('grz'),
    outcome: 'resolved', summary: 'Cleaning sheet introduced and checked for a week.' }), 200); };

  // ---- Time-shifted cases first: one late and shown to the EO, one late (the clock moves on, staff sign in again). ----
  await sign();
  const cEscalated = await record({ description: 'The drinking water point at the north gate had no water for the whole morning.' });
  await assign(cEscalated.id, { priority: 'urgent' });
  h.advance(30 * hour);
  await sign();
  const cLate = await record({ description: 'The shoe stand near the east gate charged more than the displayed rate.', category: 'staff-conduct' });
  await assign(cLate.id, { priority: 'urgent' });
  h.advance(43 * hour);
  await sign();

  // ---- Cases in every other state, at the final time. ----
  const publicNew = await ok(x.submit('a', { description: 'The queue display at the main gate showed the wrong waiting time this morning.', contactKind: 'phone', contact: phone, consent: 'yes' }));
  const cNew = await x.caseOf(publicNew.reference);
  const cNewPlain = await record({ description: 'No ramp was open for wheelchairs at the south entrance during the festival.', category: 'safety', contactKind: 'none' });
  const cWithOfficer = await record({ description: 'The prasada counter closed early and many devotees were turned away.', category: 'prasada', name: 'Synthetic Devotee Hegde', contactKind: 'phone', contact: phone, consent: 'yes' });
  await assign(cWithOfficer.id);
  const cAnswered = await record({ description: 'The seva ticket counter did not give a receipt for the cash paid.', category: 'seva' });
  await assign(cAnswered.id); await respond(cAnswered.id);
  const resolvedPublic = await x.resolved({ contactKind: 'phone', contact: phone, consent: 'yes', category: 'darshan', description: 'The darshan queue barrier was broken near the second gate for two days.' });
  const cClosed = resolvedPublic.case;
  const cOther = await record({ description: 'The accommodation block key was not returned by the previous guests.', category: 'accommodation' });
  await assign(cOther.id, { assignee: x.assignee(demoSecondGrievanceOfficer) });
  // A closed case that the devotee appealed: it is open again for a different officer (a fresh deadline).
  const appealed = await x.resolved({ contactKind: 'phone', contact: phone, consent: 'yes', category: 'donations', description: 'The hundi receipt showed a smaller amount than the devotee paid at the counter.' });
  await ok(x.pub('a', 'appeal', { reference: appealed.reference, accessCode: appealed.accessCode, requestKey: w.next('apl'), reason: 'The amount on the receipt is still wrong.' }));
  await ok(x.pub('a', 'feedback', { reference: resolvedPublic.reference, accessCode: resolvedPublic.accessCode, rating: '4', comment: 'Answered in two days, thank you' }));
  await ok(x.post('attachments', x.desk.a, { case: cWithOfficer.id, name: 'queue.png', content: png }));
  const cAppealed = appealed.case;
  // A note by the officer for the staff.
  await ok(h.request('/v1/grievances/cases/notes', x.officer.a, { case: cWithOfficer.id, requestKey: w.next('gnt'), text: 'Called the counter in charge, will visit the hall today.' }), 201);
  // Another temple's case (never seen at temple A).
  const otherTemple = await ok(x.submit('b', { description: 'The temple B shoe stand token was not returned after darshan.' }));

  // ---- Lost property, lost persons, the helpline, lists and blocks. ----
  const found = (fields: Record<string, unknown>) => ok(x.post('found-items', x.desk.a, { foundAt: 'Queue complex, gate 2', storage: 'Help desk locker 4', ...fields }));
  const bag = (await found({ description: 'Black cloth bag with a steel tiffin box', category: 'bag' })).item;
  const ring = (await found({ description: 'Gold ring with a red stone', category: 'jewellery', foundAt: 'Main shrine steps', storage: 'Strong room tray 2', estimatedRupees: '20000' })).item;
  const phoneItem = (await found({ description: 'Blue mobile phone with a cracked screen', category: 'phone' })).item;
  const watch = (await found({ description: 'Silver watch with a leather strap', category: 'jewellery', estimatedRupees: '15000' })).item;
  await ok(x.post('found-items/claim', x.desk.a, { item: ring.id, claimantName: 'Synthetic Owner Rao', descriptionMatched: 'yes', identityKind: 'photo-identity-seen', identityChecked: 'yes' }), 200);   // waits for a second person
  await ok(x.post('found-items/claim', x.desk.a, { item: watch.id, claimantName: 'Synthetic Owner Pai', descriptionMatched: 'yes', identityKind: 'photo-identity-seen', identityChecked: 'yes' }), 200);
  await ok(x.post('found-items/release', x.desk2, { item: watch.id }), 200);                                                                                                  // handed over
  const lostOpen = (await ok(x.post('lost-reports', x.desk.a, { description: 'Red umbrella with a wooden handle', category: 'other', lostAt: 'East gate', lostOn: w.today, reporterName: 'Synthetic Devotee Nayak', reporterPhone: phone, consent: 'yes' }))).report;
  const lostMatched = (await ok(x.post('lost-reports', x.desk.a, { description: 'Black bag with a tiffin box', category: 'bag', lostAt: 'Queue complex', lostOn: w.today, reporterName: 'Synthetic Devotee Shetty', reporterPhone: phone, consent: 'yes' }))).report;
  await ok(x.post('lost-reports/match', x.desk.a, { report: lostMatched.id, item: bag.id }), 200);
  const missing = (fields: Record<string, unknown>) => ok(x.post('missing', x.desk.a, { kind: 'adult', name: 'Synthetic Person', description: 'Grey shirt and white dhoti', lastSeenAt: 'Prasada hall entrance', reporterName: 'Synthetic Relative Kumar', reporterPhone: phone, consent: 'yes', ...fields }));
  const mAdultFound = (await missing({ name: 'Synthetic Adult Murthy', ageYears: '45' })).report;
  await ok(x.post('missing/found', x.desk.a, { record: mAdultFound.id, foundAt: 'Near the east gate police booth' }), 200);
  const mReunited = (await missing({ kind: 'child', name: 'Synthetic Child Ravi', ageYears: '6', description: 'Green shirt, black slippers' })).report;
  await ok(x.post('missing/found', x.desk.a, { record: mReunited.id, foundAt: 'Near the tank' }), 200);
  await ok(x.post('missing/reunite', x.desk2, { record: mReunited.id, guardianName: 'Synthetic Parent Kumar', relation: 'Father', identityKind: 'photo-identity-seen', identityChecked: 'yes' }), 200);
  const mClosed = (await missing({ name: 'Synthetic Adult Bhat', ageYears: '60' })).report;
  await ok(x.post('missing/close', x.desk.a, { record: mClosed.id, reason: 'The family found them at the lodge' }), 200);
  const mChild = (await missing({ kind: 'child', name: 'Synthetic Child Anu', ageYears: '7', description: 'Yellow frock, black slippers' })).report;
  const mElder = (await missing({ kind: 'elderly', name: 'Synthetic Elder Shenoy', ageYears: '78', description: 'White shirt, walking stick' })).report;
  const ivr = await ok(x.pub('a', 'ivr', { caller: '9000000001', input: '2#' }), 200);
  const ivr2 = await ok(x.pub('a', 'ivr', { caller: '9000000002', input: '2#' }), 200);
  const callbacks = (await ok(h.request('/v1/grievances/support', x.desk.a), 200)).callbacks as { id: string }[];
  await ok(x.post('callbacks/close', x.desk.a, { callback: callbacks[callbacks.length - 1].id, outcome: 'answered' }), 200);
  const exWaiting = (await ok(x.post('exports', x.desk.a, { from: w.today, to: w.today }))).export;
  const exApproved = (await ok(x.post('exports', x.desk.a, { from: w.today, to: w.today }))).export;
  await ok(x.post('exports/decide', x.eo.a, { export: exApproved.id, decision: 'approve', reason: 'Monthly review' }), 200);
  const exRejected = (await ok(x.post('exports', x.desk.a, { from: w.today, to: w.today }))).export;
  await ok(x.post('exports/decide', x.eo.a, { export: exRejected.id, decision: 'reject', reason: 'Not needed this month' }), 200);
  const blockWaiting = (await ok(x.post('blocks', x.desk.a, { case: cNew.id, reason: 'Repeated abusive submissions from this source' }))).block;
  // One source can have one open block at a time, so the block in force belongs to temple B (its own source and help desk).
  const caseB = await x.caseOf(otherTemple.reference);
  const deskB2 = await fresh(demoLogin, 'helpdesk-operator@temple-b');
  const blockActive = (await ok(x.post('blocks', x.desk.b, { case: caseB.id, reason: 'Repeated abusive submissions from this source' }))).block;
  await ok(x.post('blocks/decide', deskB2, { block: blockActive.id, decision: 'approve', reason: 'Checked the five cases' }), 200);
  // The child still missing for more than the escalation minutes is escalated to the control room.
  h.advance(31 * 60_000);
  await h.hospitality.sweep();
  await sign();

  const records: Record<string, { id: string }> = { cEscalated, cLate, cNew, cNewPlain, cWithOfficer, cAnswered, cClosed, cOther, cAppealed, bag, ring, phoneItem, watch, lostOpen, lostMatched, mAdultFound, mReunited, mClosed, mChild, mElder,
    exWaiting, exApproved, exRejected, blockWaiting, blockActive, callOpen: callbacks[0], callClosed: callbacks[callbacks.length - 1] };
  for (const [k, v] of Object.entries(records)) n(v.id, k);
  void ivr; void ivr2; void otherTemple;

  // ---- The roles a live temple runs on: the EO of an EO-final one-line temple (decides lost property and blocks), the grievance administrator, an auditor, the Ministry. ----
  const place = { institution: w.temple('a'), jurisdiction: 'syn-dist-1' };
  const seat = (login: string, role: string) => { const a = { ...assignmentFor(role, place, h.clock().getTime(), true, true), id: role + '@final' }; h.accounts.get(login)!.assignments.push(a); return a.id; };
  w.minute();
  const finalOfficer = await fresh(demoGrantApprover, seat(demoGrantApprover, 'executive-officer'));
  const administrator = await fresh(demoModuleAdmin, seat(demoModuleAdmin, 'grievance-administrator'));
  w.minute();
  const sessions: Record<string, string> = {
    deskA: x.desk.a, desk2: x.desk2, deskB: x.desk.b, officerA: x.officer.a, officer2: x.officer2, officerB: x.officer.b, eo: x.eo.a, otherEo: await fresh(demoLogin, 'executive-officer@temple-b'), finalOfficer, administrator,
    auditor: await fresh(demoLogin, 'auditor@temple-a'), cashier: await fresh(demoLogin, 'cashier@temple-a'), ministry1: await fresh(demoLogin, 'jurisdiction-reviewer@state@dist-1'),
    ministry2: await fresh(demoLogin, 'jurisdiction-reviewer@state@dist-2'), operator: await fresh(demoRegistryOperator, 'registry-operator@syn-state'), regApprover: await fresh(demoRegistryApprover, 'registry-approver@syn-state@syn-dist-1'),
  };
  return { x, h, w, names, sessions, records, temple: w.temple('a'), code: w.code('a'), today: w.today, publicNew, resolvedPublic, appealed, cAppealed };
}
