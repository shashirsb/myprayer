// Devotee support and grievances (module 10): Kannada and English complaints from a temple's public page and from the help desk → a
// reference and a private access code (the predictable reference alone shows nothing) → triage and assignment to an authorised grievance
// officer with a response deadline → overdue and escalated cases for the supervisor → the response and resolution the devotee sees;
// internal notes stay internal; complaint text and contact details never reach evidence or the reporting mart. Temple isolation, Ministry
// jurisdiction with restricted detail, retries, conflicting status changes, status-check lockout, the module gate and retention.
// Clock: 2027-01-10 10:00 IST (test/hospitality-world.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoGrievanceOfficer, demoHelpdesk, demoLogin, demoSecondGrievanceOfficer } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';
import type { T } from './hospitality-world.ts';

const hour = 3_600_000;
const kannada = 'ಬೆಳಗಿನ ಪ್ರಸಾದ ವಿತರಣೆಯಲ್ಲಿ ಸರತಿ ಸಾಲು ತುಂಬಾ ಉದ್ದವಾಗಿತ್ತು ಮತ್ತು ಹಿರಿಯರಿಗೆ ಕುಳಿತುಕೊಳ್ಳಲು ಸ್ಥಳವಿರಲಿಲ್ಲ.';
const english = 'The queue display at the main gate showed the wrong waiting time this morning.';

async function grievanceWorld(activate: T[] = ['a', 'b']) {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [] } });
  const h = w.h;
  const setModule = async (t: T, state: string, approver = w.approver) => {
    const proposed = await h.request('/v1/hospitality/module/propose', w.operator, { temple: w.temple(t), module: 'grievances', state, reason: 'Synthetic module change' });
    assert.equal(proposed.status, 201, proposed.text);
    assert.equal(proposed.json().drawerUrl, '/ministry/grievances');
    const decided = await h.request('/v1/hospitality/module/decide', approver, { change: proposed.json().change.id, decision: 'approve', reason: 'Synthetic approval' });
    assert.equal(decided.status, 200, decided.text);
  };
  for (const t of activate) await setModule(t, 'active');
  w.minute();
  const desk = { a: await h.signIn(demoHelpdesk, 'helpdesk-operator@temple-a'), b: await h.signIn(demoHelpdesk, 'helpdesk-operator@temple-b') };
  const officer = { a: await h.signIn(demoGrievanceOfficer, 'grievance-officer@temple-a'), b: await h.signIn(demoGrievanceOfficer, 'grievance-officer@temple-b') };
  const officer2 = await h.signIn(demoSecondGrievanceOfficer, 'grievance-officer@temple-a');
  const otherOfficer = await h.signIn(demoLogin, 'grievance-officer@temple-a');   // demo-operator, a grievance officer at A but not the assignee
  const ministry1 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1');
  const ministry2 = await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2');
  w.minute();
  const eo = w.officer;                                                                // executive-officer at A and B (temple oversight)
  const assignee = (who = demoGrievanceOfficer, t: T = 'a') => `${who}|grievance-officer@temple-${t}`;
  const publicSubmit = (t: T, fields: Record<string, unknown> = {}) => h.request('/v1/public/temples/' + encodeURIComponent(w.code(t)) + '/grievances', '',
    { requestKey: w.next('pub'), language: 'en', category: 'darshan', description: english, ...fields });
  const status = (t: T, reference: string, accessCode: string) => h.request('/v1/public/temples/' + encodeURIComponent(w.code(t)) + '/grievances/status', '', { reference, accessCode });
  const record = (fields: Record<string, unknown> = {}, who = desk.a) => h.request('/v1/grievances/cases', who, { requestKey: w.next('grv'), channel: 'help-desk', language: 'en',
    category: 'cleanliness', description: 'Washrooms near the north gate were not cleaned during the evening rush.', ...fields });
  const detail = async (id: string, who = desk.a) => (await w.ok(h.request('/v1/grievances/case?id=' + id, who), 200)).case;
  const assign = async (id: string, fields: Record<string, unknown> = {}, who = desk.a) => {
    const c = await detail(id, who === desk.b ? desk.b : desk.a).catch(() => ({ version: 1, category: 'darshan', priority: 'normal' }));
    return h.request('/v1/grievances/cases/assign', who, { case: id, version: c.version, category: c.category, priority: c.priority, assignee: assignee(), ...fields });
  };
  const respond = (id: string, version: number, fields: Record<string, unknown> = {}, who = officer.a) => h.request('/v1/grievances/cases/respond', who,
    { case: id, version, requestKey: w.next('grs'), text: 'Thank you. An extra counter now opens at 7 am and the supervisor checks the queue.', ...fields });
  const resolve = (id: string, version: number, fields: Record<string, unknown> = {}, who = officer.a) => h.request('/v1/grievances/cases/resolve', who,
    { case: id, version, requestKey: w.next('grz'), outcome: 'resolved', summary: 'Extra counter opened and the queue checked on three mornings.', ...fields });
  const caseOf = async (reference: string) => (await h.hospitalityStore.find('grievances', { number: reference }))[0];
  const events = async () => (await h.events()).filter(e => e.action.startsWith('grievance.'));
  // After the clock moves on by days, staff sessions have expired: sign the same people in again (same assignments).
  const renew = async () => {
    const fresh = async (login: string, assignment: string) => {
      const auth = await h.request('/v1/dev/sign-in', '', { login, password: h.password });
      assert.equal(auth.status, 200, auth.text);
      const selected = await h.request('/v1/assignment', auth.cookie, { assignment });
      assert.equal(selected.status, 200, selected.text);
      return selected.cookie;
    };
    x.desk.a = await fresh(demoHelpdesk, 'helpdesk-operator@temple-a'); x.desk.b = await fresh(demoHelpdesk, 'helpdesk-operator@temple-b');
    x.officer.a = await fresh(demoGrievanceOfficer, 'grievance-officer@temple-a'); x.officer.b = await fresh(demoGrievanceOfficer, 'grievance-officer@temple-b');
    x.officer2 = await fresh(demoSecondGrievanceOfficer, 'grievance-officer@temple-a');
    x.eo.a = await fresh(demoLogin, 'executive-officer@temple-a'); x.ministry1 = await fresh(demoLogin, 'jurisdiction-reviewer@state@dist-1');
    x.ministry2 = await fresh(demoLogin, 'jurisdiction-reviewer@state@dist-2'); x.otherOfficer = await fresh(demoLogin, 'grievance-officer@temple-a');
  };
  const x = { w, h, setModule, desk, officer, officer2, otherOfficer, ministry1, ministry2, eo, assignee, publicSubmit, status, record, detail, assign, respond, resolve, caseOf, events, renew };
  return x;
}

test('grievance journey: Kannada and English public intake, help-desk intake, private status, assignment, overdue follow-up, response, resolution and lineage', async () => {
  const x = await grievanceWorld();
  const { w, h } = x;
  // 1. Public page in Kannada (default) and English; the categories are labelled demo defaults.
  const page = await h.request('/temples/' + encodeURIComponent(w.code('a')) + '/grievances');
  assert.equal(page.status, 200); assert.match(page.text, /<html lang="kn">/); assert.match(page.text, /ಭಕ್ತರ ಸಹಾಯ ಮತ್ತು ದೂರುಗಳು/); assert.match(page.text, /data-demo-note/);
  assert.match((await h.request('/temples/' + encodeURIComponent(w.code('a')) + '/grievances?lang=en')).text, /Devotee help and complaints/);
  assert.equal((await h.request('/temples/NO-SUCH-TEMPLE/grievances')).status, 404);
  // 2. A Kannada complaint with an optional phone (consent needed), an English one without any personal data.
  assert.equal((await x.publicSubmit('a', { language: 'kn', description: kannada, contactKind: 'phone', contact: '9000011111' })).json().error, 'contact_consent_required');
  const kn = await w.ok(x.publicSubmit('a', { language: 'kn', category: 'prasada', description: kannada, name: 'ಸಂಶ್ಲೇಷಿತ ಭಕ್ತ', contactKind: 'phone', contact: '+91 90000 11111', consent: 'yes', requestKey: 'pub-fixed-key-0001' }));
  assert.match(kn.reference, new RegExp('^' + w.code('a') + '/GRV/000001$')); assert.match(kn.accessCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(kn.status, 'received'); assert.equal(kn.responseDueAt, new Date(h.clock().getTime() + 168 * hour).toISOString(), 'normal priority: 7 days (GR-2)');
  const replay = await x.publicSubmit('a', { language: 'kn', category: 'prasada', description: kannada, name: 'ಸಂಶ್ಲೇಷಿತ ಭಕ್ತ', contactKind: 'phone', contact: '+91 90000 11111', consent: 'yes', requestKey: 'pub-fixed-key-0001' });
  assert.equal(replay.status, 200); assert.equal(replay.json().reference, kn.reference); assert.equal(replay.json().accessCode, kn.accessCode); assert.equal(replay.json().replayed, true);
  const en = await w.ok(x.publicSubmit('a', { category: 'safety', description: 'Wheelchair access to the inner queue was blocked by barricades.' }));
  assert.equal(en.responseDueAt, new Date(h.clock().getTime() + 24 * hour).toISOString(), 'safety is urgent by default: 24 hours');
  for (const [fields, error] of [[{ description: 'short' }, 'description_required'], [{ category: 'lost-property' }, 'invalid_category'], [{ language: 'fr' }, 'invalid_language'],
    [{ contactKind: 'phone', contact: '12345', consent: 'yes' }, 'invalid_contact'], [{ requestKey: '' }, 'request_key_required']] as const) {
    assert.equal((await x.publicSubmit('a', fields)).json().error, error);
  }
  // 3. Help desk records an English complaint for a devotee; the access code is returned once to hand over.
  const recorded = await w.ok(x.record());
  assert.match(recorded.reference, /\/GRV\/000003$/); assert.equal(recorded.case.channel, 'help-desk'); assert.match(recorded.drawerUrl, /\?issued=1$/);
  assert.match((await h.request(recorded.drawerUrl, x.desk.a)).text, new RegExp(`data-access-code="${recorded.accessCode}"`));
  assert.doesNotMatch((await h.request(recorded.drawerUrl, x.officer.a)).text, /data-access-code=/, 'only the person who recorded it sees the code again');
  assert.equal((await x.record({ channel: 'public-web' })).json().error, 'invalid_channel');
  assert.equal((await x.record({}, x.officer.a)).status, 403, 'grievance officers do not record intake');
  // 4. Private status: the reference alone (or a wrong code) shows nothing; reference and code show the public status only.
  const wrong = await x.status('a', kn.reference, 'AAAA-AAAA-AAAA');
  assert.equal(wrong.status, 404); assert.equal(wrong.json().error, 'not_found');
  assert.equal((await x.status('a', w.code('a') + '/GRV/000099', kn.accessCode)).json().error, 'not_found', 'an unknown reference answers the same');
  assert.equal((await x.status('b', kn.reference, kn.accessCode)).status, 404, 'a reference checked on another temple\'s page');
  const seen = await w.ok(x.status('a', kn.reference, kn.accessCode.toLowerCase().replaceAll('-', ' ')), 200);
  assert.equal(seen.status, 'received'); assert.equal(seen.response, null); assert.equal(seen.categoryLabel.kn, 'ಪ್ರಸಾದ ಮತ್ತು ಊಟ');
  assert.ok(!JSON.stringify(seen).includes(kannada) && !JSON.stringify(seen).includes('90000') && !JSON.stringify(seen).includes('ಸಂಶ್ಲೇಷಿತ ಭಕ್ತ'), 'no complaint text or personal data in the status');
  // 5. The temple page: the help desk sees text and the masked contact; the executive officer sees metadata only.
  const knCase = await x.caseOf(kn.reference);
  const deskView = await x.detail(knCase.id);
  assert.equal(deskView.description, kannada); assert.equal(deskView.contact.display, '••••••1111'); assert.equal(deskView.devoteeName, 'ಸಂಶ್ಲೇಷಿತ ಭಕ್ತ');
  const eoView = await x.detail(knCase.id, x.eo.a);
  assert.equal(eoView.description, undefined); assert.equal(eoView.contact, undefined, 'temple oversight sees no text or contact');
  assert.equal((await w.ok(h.request('/v1/grievances/case?id=' + knCase.id + '&contact=1', x.desk.a), 200)).case.contact.display, '9000011111');
  assert.equal((await h.request('/v1/grievances/case?id=' + knCase.id + '&contact=1', x.eo.a)).status, 403);
  // 6. Triage and assignment: an authorised officer only; the deadline follows the priority from intake.
  assert.equal((await x.assign(knCase.id, { assignee: `${demoHelpdesk}|helpdesk-operator@temple-a` })).json().error, 'assignee_not_eligible');
  assert.equal((await x.assign(knCase.id, { assignee: x.assignee(demoGrievanceOfficer, 'b') })).json().error, 'assignee_not_eligible', 'an officer of another temple');
  assert.equal((await x.assign(knCase.id, {}, x.officer.a)).status, 403, 'officers do not assign');
  const assigned = await w.ok(x.assign(knCase.id, { priority: 'high' }), 200);
  assert.equal(assigned.case.status, 'assigned'); assert.equal(assigned.case.assignee.personId, demoGrievanceOfficer); assert.equal(assigned.case.assignee.caseRef, 'syn-case-1');
  assert.equal(assigned.case.responseDueAt, new Date(Date.parse(knCase.receivedAt) + 72 * hour).toISOString(), 'high priority: 72 hours from intake');
  // The officer now sees the text; another grievance officer of the temple does not, and cannot respond.
  assert.equal((await x.detail(knCase.id, x.officer.a)).description, kannada);
  assert.equal((await x.detail(knCase.id, x.otherOfficer)).description, undefined);
  const notMine = await x.respond(knCase.id, assigned.case.version, {}, x.otherOfficer);
  assert.equal(notMine.status, 403); assert.equal(notMine.json().error, 'not_case_assignee');
  // Internal note: visible to staff, never to the devotee.
  await w.ok(h.request('/v1/grievances/cases/notes', x.officer.a, { case: knCase.id, requestKey: 'gnt-fixed-key-0001', text: 'Spoke to the prasada counter supervisor; internal only.' }));
  // 7. Overdue: 73 hours later the unanswered case is overdue for the supervisor who assigned it; 48 hours more and it is escalated.
  h.advance(73 * hour);
  await x.renew();
  const deskPage = await w.ok(h.request('/v1/grievances', x.desk.a), 200);
  const od = deskPage.overdue.find((c: { id: string }) => c.id === knCase.id);
  assert.ok(od && od.assignedByMe && !od.escalated, 'overdue for the assigning supervisor');
  assert.ok(deskPage.overdue.some((c: { number: string }) => c.number === en.reference), 'the unassigned urgent case is overdue too');
  h.advance(48 * hour);
  await x.renew();
  const eoPage = await w.ok(h.request('/v1/grievances', x.eo.a), 200);
  assert.ok(eoPage.overdue.find((c: { id: string }) => c.id === knCase.id).escalated, 'escalated to the executive officer');
  assert.match((await h.request('/temple/grievances/cases', x.eo.a)).text, /data-grievance-due="[^"]+:overdue:escalated"/);
  // 8. Response (late) and resolution by the assigned officer; the devotee sees both, not the note.
  const v = (await x.detail(knCase.id, x.officer.a)).version;
  const answered = await w.ok(x.respond(knCase.id, v, { requestKey: 'grs-fixed-key-0001', text: 'ಕ್ಷಮಿಸಿ. ಬೆಳಿಗ್ಗೆ 7 ಗಂಟೆಗೆ ಹೆಚ್ಚುವರಿ ಕೌಂಟರ್ ತೆರೆಯಲಾಗಿದೆ ಮತ್ತು ಹಿರಿಯರಿಗೆ ಆಸನಗಳನ್ನು ಇಡಲಾಗಿದೆ.' }), 200);
  assert.equal(answered.case.status, 'responded'); assert.equal(answered.case.response.withinDeadline, false);
  assert.equal((await x.resolve(knCase.id, v)).json().error, 'case_changed', 'a stale version is refused');
  const resolved = await w.ok(x.resolve(knCase.id, answered.case.version), 200);
  assert.equal(resolved.case.status, 'resolved');
  const final = await w.ok(x.status('a', kn.reference, kn.accessCode), 200);
  assert.equal(final.status, 'resolved'); assert.match(final.response.text, /ಹೆಚ್ಚುವರಿ ಕೌಂಟರ್/); assert.equal(final.resolution.outcome, 'resolved');
  assert.ok(!JSON.stringify(final).includes('internal only'), 'internal notes never reach the devotee');
  // 9. Lineage: allowed and refused actions on the evidence chain by case, public steps as anonymous; the trail is shown in the drawer.
  const ev = await x.events();
  const on = (action: string, record: string, outcome = 'allowed') => ev.filter(e => e.action === action && e.record === record && e.outcome === outcome);
  assert.equal(on('grievance.case.submit', knCase.id).length, 2, 'submission and its replay');
  assert.equal(on('grievance.case.submit', knCase.id)[0].actorType, 'anonymous');
  assert.equal(on('grievance.case.status', knCase.id, 'denied')[0].reason, 'access_code_mismatch');
  assert.ok(on('grievance.case.assign', knCase.id, 'denied').some(e => e.reason === 'assignee_not_eligible'));
  assert.equal(on('grievance.case.respond', knCase.id, 'denied')[0].reason, 'not_case_assignee');
  assert.equal(on('grievance.case.resolve', knCase.id, 'denied')[0].reason, 'case_changed');
  for (const a of ['grievance.case.assign', 'grievance.case.note', 'grievance.case.respond', 'grievance.case.resolve', 'grievance.contact.read']) assert.equal(on(a, knCase.id).length, 1, a);
  const drawer = (await w.ok(h.request('/v1/grievances/case?id=' + knCase.id, x.desk.a), 200)).events;
  assert.ok(drawer.some((e: { outcome: string; reason: string }) => e.outcome === 'denied' && e.reason === 'not_case_assignee'));
  assert.match((await h.request('/temple/grievances/cases/' + knCase.id, x.desk.a)).text, /data-event-outcome="grievance.case.respond:refused:not_case_assignee"/);
  // 10. No complaint text, note, response or contact anywhere in evidence or the mart.
  await h.reporting.dev.forward();
  const rows = await h.reporting.rows();
  const all = JSON.stringify(await h.events()) + JSON.stringify(rows);
  for (const secret of [kannada, 'ಸಂಶ್ಲೇಷಿತ ಭಕ್ತ', '9000011111', '11111', 'internal only', 'Wheelchair access', 'Washrooms near', 'ಹೆಚ್ಚುವರಿ ಕೌಂಟರ್', 'Extra counter opened']) {
    assert.ok(!all.includes(secret), 'not in evidence or mart: ' + secret);
  }
  for (const a of ['grievance.case.submit', 'grievance.case.assign', 'grievance.case.respond', 'grievance.case.resolve', 'grievance.case.status']) assert.ok(rows.some(r => r.action === a), 'mart ' + a);
  assert.ok(rows.some(r => r.action === 'grievance.case.status' && r.outcome === 'denied'));
  // 11. Pages.
  assert.match((await h.request('/temple/grievances', x.desk.a)).text, /data-grievance-counts="3\|2\|1\|1\|1"/);
  assert.match((await h.request('/temple/grievances/new', x.desk.a)).text, /data-form="grievance-record"/);
  assert.match((await h.request('/temple/grievances/cases/' + (await x.caseOf(en.reference)).id, x.desk.a)).text, /data-form="grievance-assign"/);
});

test('isolation and Ministry jurisdiction: own temple only; overdue cases and audit history without personal data, refused outside the jurisdiction', async () => {
  const x = await grievanceWorld();
  const { w, h } = x;
  const a = await w.ok(x.publicSubmit('a', { language: 'kn', description: kannada, contactKind: 'email', contact: 'devotee.synthetic@example.org', consent: 'yes' }));
  const b = await w.ok(x.publicSubmit('b', { description: english }));
  const caseA = await x.caseOf(a.reference), caseB = await x.caseOf(b.reference);
  await w.ok(x.assign(caseA.id), 200);
  // Temple B staff see only B and cannot read or act on A's case (refused like a missing one, evidenced in their own temple).
  const ownB = await w.ok(h.request('/v1/grievances', x.desk.b), 200);
  assert.deepEqual(ownB.cases.map((c: { id: string }) => c.id), [caseB.id]);
  assert.equal((await h.request('/v1/grievances/case?id=' + caseA.id, x.desk.b)).status, 403);
  assert.equal((await h.request('/temple/grievances/cases/' + caseA.id, x.desk.b)).status, 403);
  assert.equal((await x.assign(caseA.id, { assignee: x.assignee(demoGrievanceOfficer, 'b') }, x.desk.b)).status, 403);
  assert.equal((await x.respond(caseA.id, 2, {}, x.officer.b)).status, 403);
  assert.equal((await h.request('/v1/grievances/cases/notes', x.desk.b, { case: caseA.id, requestKey: w.next('gnt'), text: 'cross temple note' })).status, 403);
  const refused = (await x.events()).filter(e => e.outcome === 'denied' && e.institution === w.temple('b') && e.detail?.crossTenant === true);
  assert.ok(refused.length >= 4, 'cross-temple attempts are evidenced in the actor\'s own temple');
  assert.equal((await h.request('/v1/grievances', w.gate)).status, 403, 'staff without grievance permissions have no page');
  // Ministry, 4 days later: district 1 sees A and B overdue; restricted rows only.
  h.advance(8 * 24 * hour);
  await x.renew();
  const m1 = await w.ok(h.request('/v1/ministry/grievances', x.ministry1), 200);
  const rowA = m1.rows.find((r: { temple: { id: string } }) => r.temple.id === w.temple('a'));
  assert.equal(rowA.counts.overdue, 1); assert.equal(rowA.overdue[0].number, a.reference); assert.equal(rowA.overdue[0].assigneeRole, 'grievance-officer');
  assert.ok(m1.rows.some((r: { temple: { id: string }; counts: { overdue: number } }) => r.temple.id === w.temple('b') && r.counts.overdue === 1));
  const drill = await w.ok(h.request('/v1/ministry/grievances/case?id=' + caseA.id, x.ministry1), 200);
  assert.ok(drill.history.some((e: { action: string }) => e.action === 'grievance.case.assign'));
  assert.ok(drill.history.some((e: { role: string }) => e.role === 'devotee (public page)'));
  const leak = JSON.stringify(m1) + JSON.stringify(drill);
  for (const secret of [kannada, 'devotee.synthetic', demoGrievanceOfficer, demoHelpdesk]) assert.ok(!leak.includes(secret), 'Ministry sees no ' + secret);
  // District 2 sees neither temple and is refused A's case; temple staff have no Ministry view; the Ministry has no temple view.
  const m2 = await w.ok(h.request('/v1/ministry/grievances', x.ministry2), 200);
  assert.ok(!m2.rows.some((r: { temple: { id: string } }) => r.temple.id === w.temple('a') || r.temple.id === w.temple('b')));
  assert.equal((await h.request('/v1/ministry/grievances/case?id=' + caseA.id, x.ministry2)).status, 403);
  assert.equal((await h.request('/ministry/grievances/cases/' + caseA.id, x.ministry2)).status, 403);
  assert.equal((await h.request('/v1/ministry/grievances', x.desk.a)).status, 403);
  assert.equal((await h.request('/v1/grievances', x.ministry1)).status, 403);
  assert.ok((await x.events()).some(e => e.action === 'grievance.oversight.case.read' && e.outcome === 'denied'));
  // A case that is not overdue is not open to the Ministry.
  const fresh = await w.ok(x.publicSubmit('a', { description: english }));
  assert.equal((await h.request('/v1/ministry/grievances/case?id=' + (await x.caseOf(fresh.reference)).id, x.ministry1)).json().error, 'case_not_overdue');
  // Pages.
  assert.match((await h.request('/ministry/grievances', x.ministry1)).text, /data-ministry-grievance-overdue-list/);
  assert.match((await h.request('/ministry/grievances/cases/' + caseA.id, x.ministry1)).text, /data-ministry-grievance-history/);
});

test('retries and conflicts: idempotent intake and decisions; reassignment versus response; racing resolutions; stale versions refused', async () => {
  const x = await grievanceWorld();
  const { w, h } = x;
  // Racing identical public submissions (same key): one case.
  const body = { requestKey: 'pub-race-key-0001', language: 'en', category: 'darshan', description: english };
  const url = '/v1/public/temples/' + encodeURIComponent(w.code('a')) + '/grievances';
  const [p1, p2, p3] = await Promise.all([h.request(url, '', body), h.request(url, '', body), h.request(url, '', body)]);
  assert.deepEqual([p1.status, p2.status, p3.status].sort(), [200, 200, 201]);
  assert.equal(new Set([p1, p2, p3].map(p => p.json().reference)).size, 1);
  assert.equal((await h.request(url, '', { ...body, description: english + ' Changed.' })).json().error, 'request_key_reused');
  // Racing help-desk intakes with one key: one case.
  const key = { requestKey: 'grv-race-key-0001' };
  const [r1, r2] = await Promise.all([x.record(key), x.record(key)]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 201]); assert.equal(r1.json().case.id, r2.json().case.id); assert.equal(r1.json().accessCode, r2.json().accessCode);
  const c = await x.caseOf(p1.json().reference);
  // Two supervisors assign the same version to different officers at once: one wins, the other is told the case changed.
  const [s1, s2] = await Promise.all([x.assign(c.id), x.assign(c.id, { assignee: x.assignee(demoSecondGrievanceOfficer) })]);
  assert.deepEqual([s1.status, s2.status].sort(), [200, 409]);
  assert.equal([s1, s2].find(s => s.status === 409)!.json().error, 'case_changed');
  const winner = [s1, s2].find(s => s.status === 200)!.json().case;
  // Repeating the winning assignment replays.
  const again = await h.request('/v1/grievances/cases/assign', x.desk.a, { case: c.id, version: 1, category: winner.category, priority: winner.priority, assignee: winner.assignee.personId + '|' + winner.assignee.assignmentId });
  assert.equal(again.status, 200); assert.equal(again.json().replayed, true);
  // Make the first officer the assignee, then reassign while that officer responds with the version they saw: exactly one wins.
  const current = await x.detail(c.id);
  const first = await w.ok(h.request('/v1/grievances/cases/assign', x.desk.a, { case: c.id, version: current.version, category: current.category, priority: current.priority, assignee: x.assignee() }), 200);
  const seenByOfficer = first.case.version;
  const [re, rs] = await Promise.all([h.request('/v1/grievances/cases/assign', x.desk.a, { case: c.id, version: seenByOfficer, category: first.case.category, priority: first.case.priority, assignee: x.assignee(demoSecondGrievanceOfficer) }),
    x.respond(c.id, seenByOfficer)]);
  const outcomes = [re.status, rs.status].sort();
  assert.deepEqual(outcomes, [200, 409].includes(re.status) && [200, 403, 409].includes(rs.status) ? outcomes : [-1], `${re.status} ${re.text} / ${rs.status} ${rs.text}`);
  assert.equal([re, rs].filter(r => r.status === 200).length, 1, 'either the reassignment or the response, never both');
  const after = await x.detail(c.id);
  if (rs.status === 200) { assert.equal(after.status, 'responded'); assert.equal(re.json().error, 'case_already_responded'); }
  else { assert.equal(after.assignee.personId, demoSecondGrievanceOfficer); assert.ok(['not_case_assignee', 'case_changed'].includes(rs.json().error)); }
  // Make sure the case is responded by whoever is assigned now, then: a replayed response returns the same result; racing resolutions resolve once.
  let responder = x.officer.a;
  if (after.status !== 'responded') {
    responder = x.officer2;
    await w.ok(x.respond(c.id, after.version, { requestKey: 'grs-fixed-key-0002' }, responder), 200);
    const replayed = await x.respond(c.id, after.version, { requestKey: 'grs-fixed-key-0002' }, responder);
    assert.equal(replayed.status, 200); assert.equal(replayed.json().replayed, true);
  }
  const v = (await x.detail(c.id)).version;
  assert.equal((await x.respond(c.id, v, {}, responder)).json().error, 'case_already_responded');
  const racing = await Promise.all([1, 2, 3].map(i => x.resolve(c.id, v, { requestKey: 'grz-race-key-000' + i }, responder)));
  assert.deepEqual(racing.map(r => r.status).sort(), [200, 409, 409]);
  assert.ok(racing.filter(r => r.status === 409).every(r => r.json().error === 'case_resolved'));
  assert.equal((await x.assign(c.id)).json().error, 'case_resolved');
  assert.equal((await h.request('/v1/grievances/cases/notes', x.desk.a, { case: c.id, requestKey: w.next('gnt'), text: 'too late' })).json().error, 'case_resolved');
  // Exactly one resolution event allowed; the refused ones are evidenced.
  const ev = (await x.events()).filter(e => e.record === c.id);
  assert.equal(ev.filter(e => e.action === 'grievance.case.resolve' && e.outcome === 'allowed').length, 1);
  assert.equal(ev.filter(e => e.action === 'grievance.case.resolve' && e.outcome === 'denied' && e.reason === 'case_resolved').length, 2);
});

test('status-check lockout, module gate and retention: five wrong codes lock a reference; intake needs an active module; contacts erased after resolution', async () => {
  const x = await grievanceWorld(['a']);
  const { w, h } = x;
  const a = await w.ok(x.publicSubmit('a', { contactKind: 'phone', contact: '9000022222', consent: 'yes', name: 'Synthetic Pilgrim' }));
  for (let i = 0; i < 5; i++) assert.equal((await x.status('a', a.reference, 'ZZZZ-ZZZZ-ZZZZ')).status, 404);
  const locked = await x.status('a', a.reference, a.accessCode);
  assert.equal(locked.status, 429); assert.equal(locked.json().error, 'status_check_locked', 'even the right code waits while locked');
  h.advance(16 * 60_000);
  assert.equal((await x.status('a', a.reference, a.accessCode)).status, 200, 'unlocked after 15 minutes');
  // Module gate: temple B was never activated; public and help-desk intake refused there. Suspending A stops intake but not case handling.
  const closed = await x.publicSubmit('b');
  assert.equal(closed.status, 409); assert.equal(closed.json().error, 'grievances_module_not_active');
  assert.match((await h.request('/temples/' + encodeURIComponent(w.code('b')) + '/grievances')).text, /data-closed/);
  assert.equal((await x.record({}, x.desk.b)).json().error, 'grievances_module_not_active');
  await x.setModule('a', 'suspended');
  assert.equal((await x.publicSubmit('a')).json().error, 'grievances_module_not_active');
  const c = await x.caseOf(a.reference);
  const assigned = await w.ok(x.assign(c.id), 200);
  const responded = await w.ok(x.respond(c.id, assigned.case.version), 200);
  await w.ok(x.resolve(c.id, responded.case.version), 200);
  // Retention (GR-5): 181 days after resolution the name and contact are erased by the sweep, once, with a service event.
  assert.equal(await h.hospitality.grievances.purgeDue(), 0);
  h.advance(181 * 24 * hour);
  assert.equal(await h.hospitality.grievances.purgeDue(), 1);
  assert.equal(await h.hospitality.grievances.purgeDue(), 0);
  const erased = await x.caseOf(a.reference);
  assert.deepEqual(erased.devotee, {}); assert.ok(erased.contactErasedAt);
  const ev = (await x.events()).filter(e => e.action === 'grievance.contact.erase');
  assert.equal(ev.length, 1); assert.equal(ev[0].actorType, 'service');
  assert.equal((await w.ok(x.status('a', a.reference, a.accessCode), 200)).status, 'resolved', 'the devotee can still read the outcome');
});
