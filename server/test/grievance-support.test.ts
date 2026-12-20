// Pre-GCP batch 5, M10-01 … M10-04: lost property and persons with restricted handover; attachments (type from content, limits, who may
// open them); appeals that reopen for a different officer; one feedback per case; exports approved by a second person with oversight; abuse
// controls on the public page; one-time codes by SMS for status and recovery; the simulated helpline; status SMS on opt-in; assisted
// recovery at the help desk. Two temples, RBAC refusals and evidence without personal data. Clock: 2027-01-10 10:00 IST.
import assert from 'node:assert/strict';
import test from 'node:test';
import { demoLogin, demoSecondGrievanceOfficer } from '../dev/demo.ts';
import { supportFamily, supportRuleIds } from '../src/grievance-rules.ts';
import { english, phone, supportWorld } from './grievance-support-world.ts';

const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6300010000050001', 'hex').toString('base64');
const pdf = Buffer.from('%PDF-1.4\n% synthetic\n').toString('base64');

test('M10-01 lost property: found items, lost reports and matching; checked handover; valuables need a second person; unclaimed only after the period', async () => {
  const x = await supportWorld();
  const { w, h } = x;
  const item = (await w.ok(x.post('found-items', x.desk.a, { description: 'Black cloth bag with a steel tiffin box', category: 'bag', foundAt: 'Queue complex, gate 2', storage: 'Help desk locker 4' }))).item;
  assert.match(item.number, /\/FND\/000001$/); assert.equal(item.status, 'stored'); assert.equal(item.data.valuable, false);
  const ring = (await w.ok(x.post('found-items', x.desk.a, { description: 'Gold ring with a red stone', category: 'jewellery', foundAt: 'Main shrine steps', storage: 'Strong room tray 2', estimatedRupees: '20000' }))).item;
  assert.equal(ring.data.valuable, true);
  const report = (await w.ok(x.post('lost-reports', x.desk.a, { description: 'Black bag with a tiffin box', category: 'bag', lostAt: 'Queue complex', lostOn: w.today, reporterName: 'Synthetic Devotee Shetty', reporterPhone: phone, consent: 'yes' }))).report;
  await w.ok(x.post('lost-reports/match', x.desk.a, { report: report.id, item: item.id }), 200);
  // Identity is checked (kind of proof only, never a number); without it the handover is refused.
  assert.equal((await x.post('found-items/claim', x.desk.a, { item: item.id, claimantName: 'Synthetic Devotee Shetty', descriptionMatched: 'yes' })).json().error, 'identity_check_required');
  const handed = (await w.ok(x.post('found-items/claim', x.desk.a, { item: item.id, claimantName: 'Synthetic Devotee Shetty', descriptionMatched: 'yes', identityKind: 'photo-identity-seen', identityChecked: 'yes' }), 200)).item;
  assert.equal(handed.status, 'handed_over');
  assert.equal((await x.post('found-items/claim', x.desk2, { item: item.id, claimantName: 'Someone Else', descriptionMatched: 'yes', identityKind: 'known-to-staff', identityChecked: 'yes' })).json().error, 'item_already_handed_over');
  // A valuable waits for a second help-desk person; the person who checked the claim cannot release it.
  const pending = (await w.ok(x.post('found-items/claim', x.desk.a, { item: ring.id, claimantName: 'Synthetic Owner Rao', descriptionMatched: 'yes', identityKind: 'photo-identity-seen', identityChecked: 'yes' }), 200)).item;
  assert.equal(pending.status, 'release_pending');
  const self = await x.post('found-items/release', x.desk.a, { item: ring.id });
  assert.equal(self.status, 403); assert.equal(self.json().error, 'self_review_refused');
  assert.equal((await w.ok(x.post('found-items/release', x.desk2, { item: ring.id }), 200)).item.status, 'handed_over');
  // Temple isolation and roles: temple B's help desk and a grievance officer cannot act on temple A's items.
  assert.equal((await x.post('found-items/claim', x.desk.b, { item: ring.id, claimantName: 'X Y', descriptionMatched: 'yes', identityKind: 'known-to-staff', identityChecked: 'yes' })).status, 403);
  assert.equal((await x.post('found-items', x.officer.a, { description: 'Umbrella', category: 'other', foundAt: 'East gate', storage: 'Locker 1' })).status, 403);
  // Unclaimed disposal only after GR-9's period (30 days, provisional).
  const umbrella = (await w.ok(x.post('found-items', x.desk.a, { description: 'Blue umbrella', category: 'other', foundAt: 'East gate', storage: 'Locker 1' }))).item;
  assert.equal((await x.post('found-items/dispose', x.desk.a, { item: umbrella.id, reason: 'Unclaimed for the period' })).json().error, 'not_yet_unclaimed');
  // Oversight sees items without descriptions or names; the help desk sees everything.
  const eoView = await w.ok(h.request('/v1/grievances/support', x.eo.a), 200);
  assert.equal(eoView.found.length, 3); assert.equal(eoView.found[0].data.description, undefined); assert.equal(eoView.lost.length, 0);
  const deskView = await w.ok(h.request('/v1/grievances/support', x.desk.a), 200);
  assert.equal(deskView.lost[0].status, 'matched');
  assert.equal((await w.ok(h.request('/v1/grievances/support', x.desk.b), 200)).found.length, 0, 'temple B sees none of temple A');
  const trail = JSON.stringify(await x.events('grievance.found.'));
  assert.ok(!trail.includes('Shetty') && !trail.includes('Rao') && !trail.includes(phone) && !trail.includes('tiffin'), 'no names, numbers or descriptions in evidence');
});

test('M10-01 lost persons: restricted details for a child, escalation after the provisional minutes, reunion by a second person with a checked guardian, erasure', async () => {
  const x = await supportWorld();
  const { w, h } = x;
  const child = (await w.ok(x.post('missing', x.desk.a, { kind: 'child', name: 'Synthetic Child Anu', ageYears: '7', description: 'Yellow frock, black slippers', lastSeenAt: 'Prasada hall entrance',
    reporterName: 'Synthetic Parent Kumar', reporterPhone: phone, consent: 'yes' }))).report;
  assert.equal(child.restricted, true);
  const eoView = await w.ok(h.request('/v1/grievances/support', x.eo.a), 200);
  assert.equal(eoView.missing[0].data.name, undefined, 'oversight never sees the child\'s details'); assert.equal(eoView.missing[0].data.kind, 'child');
  assert.equal((await h.request('/v1/grievances/support/record?id=' + child.id, x.desk.b)).status, 403);
  // Escalation after GR-10's 30 minutes (provisional), once.
  w.h.advance(31 * 60_000);
  const swept = await h.hospitality.sweep();
  assert.equal(swept.support.escalated, 1);
  assert.equal((await h.hospitality.sweep()).support.escalated, 0);
  assert.equal((await w.ok(h.request('/v1/grievances/support', x.desk.a), 200)).missing[0].escalated, true);
  await w.ok(x.post('missing/found', x.desk.a, { record: child.id, foundAt: 'Near the east gate police booth' }), 200);
  assert.equal((await x.post('missing/reunite', x.desk2, { record: child.id, guardianName: 'Synthetic Parent Kumar', relation: 'Father' })).json().error, 'identity_check_required');
  const self = await x.post('missing/reunite', x.desk.a, { record: child.id, guardianName: 'Synthetic Parent Kumar', relation: 'Father', identityKind: 'photo-identity-seen', identityChecked: 'yes' });
  assert.equal(self.json().error, 'self_review_refused', 'the person who found the child does not also hand over');
  const done = (await w.ok(x.post('missing/reunite', x.desk2, { record: child.id, guardianName: 'Synthetic Parent Kumar', relation: 'Father', identityKind: 'photo-identity-seen', identityChecked: 'yes' }), 200)).report;
  assert.equal(done.status, 'reunited');
  // Personal details are erased after GR-10's period (backdated here instead of waiting 30 days).
  await h.hospitalityStore.transact(async tx => { const r = (await tx.get('supportRecords', child.id))!; await tx.update('supportRecords', child.id, { version: r.version }, { data: { ...r.data, reunion: { ...r.data.reunion, at: '2026-11-01T00:00:00.000Z' } }, version: r.version + 1 }); });
  assert.equal((await h.hospitality.sweep()).support.erased, 1);
  const erased = (await h.hospitalityStore.get('supportRecords', child.id))!;
  assert.equal(erased.data.name, undefined); assert.equal(erased.data.reporterPhone, undefined); assert.ok(erased.data.erasedAt);
  const trail = JSON.stringify(await x.events('grievance.missing.'));
  assert.ok(!trail.includes('Anu') && !trail.includes('Kumar') && !trail.includes(phone));
});

test('M10-02 attachments: from the public page with the access code or by the help desk; type from content; limits; only the help desk and the assigned officer open them', async () => {
  const x = await supportWorld();
  const { w, h } = x;
  const r = await w.ok(x.submit('a'));
  const c = await x.caseOf(r.reference);
  assert.equal((await x.pub('a', 'attachments', { reference: r.reference, accessCode: 'AAAA-AAAA-AAAA', requestKey: w.next('att'), name: 'queue.png', content: png })).status, 404);
  const added = await w.ok(x.pub('a', 'attachments', { reference: r.reference, accessCode: r.accessCode, requestKey: w.next('att'), name: 'queue.png', content: png }));
  assert.equal(added.attached, true);
  // A text file named .png is refused: the type comes from the content.
  assert.equal((await x.pub('a', 'attachments', { reference: r.reference, accessCode: r.accessCode, requestKey: w.next('att'), name: 'fake.png', content: Buffer.from('hello').toString('base64') })).json().error, 'attachment_type_not_allowed');
  assert.equal((await x.pub('a', 'attachments', { reference: r.reference, accessCode: r.accessCode, requestKey: w.next('att'), name: 'big.pdf', content: Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(600 * 1024)]).toString('base64') })).json().error, 'attachment_too_large');
  await w.ok(x.post('attachments', x.desk.a, { case: c.id, name: 'letter.pdf', content: pdf }));
  const facts = await w.ok(h.request('/v1/grievances/support/case?id=' + c.id, x.desk.a), 200);
  assert.equal(facts.attachments.length, 2); assert.equal(facts.attachments[0].contentType, 'image/png');
  const file = await h.request('/v1/grievances/support/attachment?id=' + facts.attachments[0].id, x.desk.a);
  assert.equal(file.status, 200);
  // Oversight sees only that there are attachments; an officer not assigned and temple B are refused.
  const eoFacts = await w.ok(h.request('/v1/grievances/support/case?id=' + c.id, x.eo.a), 200);
  assert.equal(eoFacts.attachments.length, 0); assert.equal(eoFacts.attachmentCount, 2);
  assert.equal((await h.request('/v1/grievances/support/attachment?id=' + facts.attachments[0].id, x.officer.a)).status, 403);
  assert.equal((await h.request('/v1/grievances/support/attachment?id=' + facts.attachments[0].id, x.eo.a)).status, 403);
  assert.equal((await h.request('/v1/grievances/support/attachment?id=' + facts.attachments[0].id, x.desk.b)).status, 403);
  const d = await x.detail(c.id);
  await w.ok(h.request('/v1/grievances/cases/assign', x.desk.a, { case: c.id, version: d.version, category: d.category, priority: d.priority, assignee: x.assignee() }), 200);
  assert.equal((await h.request('/v1/grievances/support/attachment?id=' + facts.attachments[0].id, x.officer.a)).status, 200, 'the assigned officer opens it');
  // Count limit (GR-11: 5, provisional).
  for (let i = 0; i < 3; i++) await w.ok(x.post('attachments', x.desk.a, { case: c.id, name: `scan-${i}.pdf`, content: pdf }));
  assert.equal((await x.post('attachments', x.desk.a, { case: c.id, name: 'six.pdf', content: pdf })).json().error, 'too_many_attachments');
  const opened = (await x.events('grievance.attachment.open')).filter(e => e.outcome === 'allowed');
  assert.equal(opened.length, 2);
});

test('M10-02 appeals and feedback: one feedback per case; an appeal reopens the case for a different officer with a fresh deadline; appeals are limited', async () => {
  const x = await supportWorld();
  const { w, h } = x;
  const { reference, accessCode, case: c } = await x.resolved({ contactKind: 'phone', contact: phone, consent: 'yes' });
  assert.equal((await x.pub('a', 'feedback', { reference, accessCode, rating: '6' })).json().error, 'invalid_rating');
  await w.ok(x.pub('a', 'feedback', { reference, accessCode, rating: '2', comment: 'Answer came late' }));
  assert.equal((await x.pub('a', 'feedback', { reference, accessCode, rating: '5' })).json().error, 'feedback_already_recorded');
  const key = w.next('apl');
  const appealed = await w.ok(x.pub('a', 'appeal', { reference, accessCode, requestKey: key, reason: 'The display was wrong again the next day.' }));
  assert.equal(appealed.status, 'received'); assert.match(appealed.appeal, /\/APL\/000001$/);
  assert.equal((await x.pub('a', 'appeal', { reference, accessCode, requestKey: key, reason: 'The display was wrong again the next day.' })).json().replayed, true);
  const reopened = await x.caseOf(reference);
  assert.equal(reopened.status, 'new'); assert.equal(reopened.appeals, 1); assert.ok(reopened.reopenedAt); assert.equal(reopened.response, undefined);
  assert.deepEqual(reopened.excludedOfficers, [c.resolution!.by]);
  const status = await w.ok(h.request('/v1/public/temples/' + encodeURIComponent(w.code('a')) + '/grievances/status', '', { reference, accessCode }), 200);
  assert.equal(status.reopened, true);
  // The officer who decided first is excluded; another officer takes it with a deadline from the reopening.
  let d = await x.detail(c.id);
  const same = await h.request('/v1/grievances/cases/assign', x.desk.a, { case: c.id, version: d.version, category: d.category, priority: d.priority, assignee: x.assignee() });
  assert.equal(same.json().error, 'appeal_needs_different_officer');
  await w.ok(h.request('/v1/grievances/cases/assign', x.desk.a, { case: c.id, version: d.version, category: d.category, priority: d.priority, assignee: x.assignee(demoSecondGrievanceOfficer) }), 200);
  assert.equal((await x.caseOf(reference)).responseDueAt, new Date(Date.parse(reopened.reopenedAt!) + 168 * 3_600_000).toISOString());
  d = await x.detail(c.id);
  await w.ok(h.request('/v1/grievances/cases/respond', x.officer2, { case: c.id, version: d.version, requestKey: w.next('grs'), text: 'Second look: the display controller was replaced today.' }), 200);
  d = await x.detail(c.id);
  await w.ok(h.request('/v1/grievances/cases/resolve', x.officer2, { case: c.id, version: d.version, requestKey: w.next('grz'), outcome: 'resolved', summary: 'Controller replaced; checked daily.' }), 200);
  assert.equal((await x.pub('a', 'appeal', { reference, accessCode, requestKey: w.next('apl'), reason: 'Still not happy with the answer.' })).json().error, 'appeal_limit_reached');
  // Feedback again after the second resolution is allowed once (a new round).
  await w.ok(x.pub('a', 'feedback', { reference, accessCode, rating: '4' }));
  const summary = (await w.ok(h.request('/v1/grievances/support', x.desk.a), 200)).feedback;
  assert.equal(summary.count, 2); assert.equal(summary.average, 3); assert.equal(summary.comments.length, 1);
  assert.equal((await w.ok(h.request('/v1/grievances/support', x.eo.a), 200)).feedback.comments.length, 0, 'comments only for the help desk');
});

test('M10-02 exports and abuse controls: metadata export approved by a second person with oversight; hourly limit, duplicate window and two-person blocks per source', async () => {
  const x = await supportWorld();
  const { w, h } = x;
  const first = await w.ok(x.submit('a'));
  for (let i = 0; i < 4; i++) await w.ok(x.submit('a', { description: english + ' Visit ' + (i + 2) + '.' }));
  assert.equal((await x.submit('a', { description: 'Another distinct complaint about the lighting near the tank.' })).json().error, 'too_many_complaints');
  w.h.advance(61 * 60_000);
  assert.equal((await x.submit('a')).json().error, 'duplicate_complaint', 'the same complaint again within the window');
  assert.equal((await x.submit('b')).status, 201, 'another temple is counted separately');
  // Block the source of a public case: proposed by one help-desk person, approved by another.
  w.minute();
  const desk = await h.signIn('demo-helpdesk', 'helpdesk-operator@temple-a');
  const desk2 = await h.signIn(demoLogin, 'helpdesk-operator@temple-a');
  const c = await x.caseOf(first.reference);
  const block = (await w.ok(x.post('blocks', desk, { case: c.id, reason: 'Repeated abusive submissions from this source' }))).block;
  assert.equal(block.status, 'proposed'); assert.equal(block.data.source, undefined, 'the source hash is not returned');
  assert.equal((await x.post('blocks/decide', desk, { block: block.id, decision: 'approve', reason: 'Self approval attempt' })).json().error, 'self_review_refused');
  await w.ok(x.post('blocks/decide', desk2, { block: block.id, decision: 'approve', reason: 'Checked the five cases' }), 200);
  const blocked = await x.submit('a', { description: 'A new complaint after the block was approved.' });
  assert.equal(blocked.status, 403); assert.equal(blocked.json().error, 'source_blocked');
  await w.ok(x.post('blocks/decide', desk, { block: block.id, decision: 'lift', reason: 'Block reviewed and lifted' }), 200);
  assert.equal((await x.submit('a', { description: 'A new complaint after the block was lifted.' })).status, 201);
  // Export: requested by the help desk; the requester cannot approve; the executive officer approves; metadata only.
  const ex = (await w.ok(x.post('exports', desk, { from: w.today, to: w.today }))).export;
  assert.equal(ex.status, 'requested');
  assert.equal((await h.request('/v1/grievances/support/export?id=' + ex.id, desk)).json().error, 'export_not_approved');
  assert.equal((await x.post('exports/decide', desk, { export: ex.id, decision: 'approve', reason: 'Self' })).status, 403);
  await w.ok(x.post('exports/decide', w.officer.a, { export: ex.id, decision: 'approve', reason: 'Monthly review' }), 200);
  const csv = await h.request('/v1/grievances/support/export?id=' + ex.id, desk);
  assert.equal(csv.status, 200); assert.match(csv.text, /^reference,category,priority/); assert.ok(!csv.text.includes('queue display'), 'no complaint text');
  assert.equal(csv.text.trim().split('\n').length, 1 + 6, 'six temple A cases today, none of temple B');
  assert.equal((await h.request('/v1/grievances/support/export?id=' + ex.id, x.desk.b)).status, 403);
});

test('M10-03 one-time codes, helpline and status SMS: codes are hashed, expire, are attempt- and rate-limited; status SMS only on opt-in; the simulated IVR', async () => {
  const x = await supportWorld();
  const { w, h } = x;
  const r = await w.ok(x.submit('a', { contactKind: 'phone', contact: phone, consent: 'yes', smsUpdates: 'yes' }));
  const plain = await w.ok(x.submit('a', { description: 'No contact given: the hall fan near the seva counter is broken.' }));
  // Status SMS on opt-in (through the shared devotee-notice outbox, with an unsubscribe link); none for the case without opt-in.
  const swept = await h.hospitality.sweep();
  assert.equal(swept.support.statusQueued, 1);
  const statusSms = x.sms.inspect('syn-temple-a').filter(m => m.body.includes(r.reference));
  assert.equal(statusSms.length, 1); assert.match(statusSms[0].body, /Received/); assert.match(statusSms[0].body, /\/unsubscribe#/);
  assert.equal((await h.hospitality.sweep()).support.statusQueued, 0, 'once per status');
  // Code for status: same answer with or without a mobile on the case; the code arrives by SMS and is stored only as a hash.
  const asked = await w.ok(x.pub('a', 'code', { reference: r.reference, purpose: 'status' }), 200);
  assert.equal(asked.sent, true);
  assert.deepEqual(await w.ok(x.pub('a', 'code', { reference: plain.reference, purpose: 'status' }), 200), asked);
  const text = x.lastSms();
  const code = /code for complaint [^ ]+ is (\d{6})/.exec(text)![1];
  const stored = (await h.hospitalityStore.find('supportRecords', { type: 'challenge' })).find(c => c.status === 'issued')!;
  assert.ok(!JSON.stringify(stored).includes(code), 'the code is never stored in clear');
  const wrong = code === '000000' ? '111111' : '000000';
  assert.equal((await x.pub('a', 'code/verify', { reference: r.reference, purpose: 'status', code: wrong })).json().error, 'code_invalid');
  const status = await w.ok(x.pub('a', 'code/verify', { reference: r.reference, purpose: 'status', code }), 200);
  assert.equal(status.status, 'received'); assert.equal(status.reference, r.reference);
  assert.equal((await x.pub('a', 'code/verify', { reference: r.reference, purpose: 'status', code })).json().error, 'code_invalid', 'one use');
  // Attempts: three wrong codes exhaust a code.
  await w.ok(x.pub('a', 'code', { reference: r.reference, purpose: 'status' }), 200);
  for (let i = 0; i < 2; i++) assert.equal((await x.pub('a', 'code/verify', { reference: r.reference, purpose: 'status', code: wrong })).json().error, 'code_invalid');
  assert.equal((await x.pub('a', 'code/verify', { reference: r.reference, purpose: 'status', code: wrong })).json().error, 'code_attempts_exhausted');
  // Expiry after GR-16's 10 minutes.
  await w.ok(x.pub('a', 'code', { reference: r.reference, purpose: 'recovery' }), 200);
  const late = /is (\d{6})/.exec(x.lastSms())![1];
  w.h.advance(11 * 60_000);
  assert.equal((await x.pub('a', 'code/verify', { reference: r.reference, purpose: 'recovery', code: late })).json().error, 'code_expired');
  // Recovery: the access code goes by SMS to the number on the case; never in the response.
  await w.ok(x.pub('a', 'code', { reference: r.reference, purpose: 'recovery' }), 200);
  const rec = /is (\d{6})/.exec(x.lastSms())![1];
  const recovered = await w.ok(x.pub('a', 'code/verify', { reference: r.reference, purpose: 'recovery', code: rec }), 200);
  assert.ok(!JSON.stringify(recovered).includes(r.accessCode));
  assert.ok(x.lastSms().includes(r.accessCode));
  // Daily limit (GR-16: 5 codes per case per day, provisional): four so far, one more, then refused.
  await w.ok(x.pub('a', 'code', { reference: r.reference, purpose: 'status' }), 200);
  assert.equal((await x.pub('a', 'code', { reference: r.reference, purpose: 'status' })).json().error, 'too_many_codes');
  // Simulated IVR: menu, status only for the caller's own number (with a code), callback requests for the help desk.
  const menu = await w.ok(x.pub('a', 'ivr', { caller: phone, input: '' }), 200);
  assert.equal(menu.simulated, true); assert.match(menu.prompt.kn, /ಸಹಾಯವಾಣಿ/);
  const seq = String(Number(r.reference.split('/').at(-1)));
  assert.match((await w.ok(x.pub('a', 'ivr', { caller: '9000000001', input: `1*${seq}#` }), 200)).prompt.en, /could not find/);
  const cb = await w.ok(x.pub('a', 'ivr', { caller: '9000000001', input: '2#' }), 200);
  assert.match(cb.callback, /\/CBK\/000001$/);
  assert.equal((await w.ok(x.pub('a', 'ivr', { caller: '9000000001', input: '2#' }), 200)).replayed, true, 'one open callback per caller');
  const view = await w.ok(h.request('/v1/grievances/support', x.desk.a), 200);
  assert.equal(view.callbacks.length, 1); assert.equal(view.callbacks[0].data.callerPhone, undefined); assert.equal(view.callbacks[0].data.caller, '••••••0001');
  assert.equal((await w.ok(h.request('/v1/grievances/support/callback-number?id=' + view.callbacks[0].id, x.desk.a), 200)).number, '9000000001');
  assert.equal((await h.request('/v1/grievances/support/callback-number?id=' + view.callbacks[0].id, x.desk.b)).status, 403);
  const closed = (await w.ok(x.post('callbacks/close', x.desk.a, { callback: view.callbacks[0].id, outcome: 'answered' }), 200)).callback;
  assert.equal(closed.data.callerPhone, undefined, 'the number is erased when the callback is closed');
  const trail = JSON.stringify(await x.events());
  assert.ok(!trail.includes(phone) && !trail.includes(code) && !trail.includes(r.accessCode), 'no number, code or access code in evidence');
});

test('M10-04 assisted recovery: the help desk asks for a code to the number on the case; the devotee reads it out; the access code goes by SMS only', async () => {
  const x = await supportWorld();
  const { w, h } = x;
  const r = await w.ok(x.submit('a', { contactKind: 'phone', contact: phone, consent: 'yes' }));
  const none = await w.ok(x.submit('a', { description: 'No contact: the shoe stand token counter was closed at noon.' }));
  const c = await x.caseOf(r.reference), n = await x.caseOf(none.reference);
  assert.equal((await x.post('recovery', x.desk.a, { case: n.id })).json().error, 'no_phone_on_case');
  assert.equal((await x.post('recovery', x.officer.a, { case: c.id })).status, 403, 'grievance officers do not recover codes');
  assert.equal((await x.post('recovery', x.desk.b, { case: c.id })).status, 403, 'temple B cannot');
  const asked = await w.ok(x.post('recovery', x.desk.a, { case: c.id }), 200);
  assert.equal(asked.needsCode, true); assert.equal(asked.sentTo, '••••••1234');
  const code = /is (\d{6})/.exec(x.lastSms())![1];
  assert.equal((await x.post('recovery/verify', x.desk.a, { case: c.id, code: code === '123456' ? '654321' : '123456' })).json().error, 'code_invalid');
  const done = await w.ok(x.post('recovery/verify', x.desk.a, { case: c.id, code }), 200);
  assert.equal(done.resent, true); assert.ok(!JSON.stringify(done).includes(r.accessCode), 'the access code never reaches the staff screen');
  assert.ok(x.lastSms().includes(r.accessCode));
  const ev = await x.events('grievance.recovery.');
  assert.deepEqual(ev.map(e => e.action + ':' + e.outcome), ['grievance.recovery.request:denied', 'grievance.recovery.request:denied', 'grievance.recovery.request:denied', 'grievance.recovery.request:allowed',
    'grievance.recovery.verify:denied', 'grievance.recovery.verify:allowed']);
});

test('M10 rules: GR-9 … GR-18 are proposed values; a synthetic fixture changes behaviour; production refuses the module until every GR rule is departmental', async () => {
  for (const r of supportFamily.rules) assert.ok(r.title && r.rule && r.approver, r.id);
  assert.deepEqual(supportFamily.validate('GR-16', { otpDigits: '2' }), { error: 'invalid_parameters', field: 'otpDigits' });
  assert.deepEqual(supportFamily.settings([], true).missing, supportRuleIds);
  const x = await supportWorld();
  const { w, h } = x;
  const view = await w.ok(h.request('/v1/grievances/support', x.desk.a), 200);
  assert.equal(view.productionReady, false); assert.equal(view.sources['GR-15'].state, 'demo-default'); assert.equal(view.settings.maxPublicPerHour, 5);
  w.minute();
  const decider = await h.signIn(demoLogin, 'registry-approver@state');
  const v = (await w.ok(h.request('/v1/hospitality/rules/propose', w.operator, { rule: 'GR-15', jurisdiction: 'syn-dist-1', text: 'Synthetic fixture text for GR-15 (local verification only).',
    reason: 'Synthetic fixture', parameters: { maxPublicPerHour: '2', duplicateWindowHours: '1', blockNeedsSecondPerson: 'true' } }))).version;
  await w.ok(h.request('/v1/hospitality/rules/review', w.approver, { version: v.id, recommendation: 'approve', note: 'Synthetic review' }), 200);
  await w.ok(h.request('/v1/hospitality/rules/decide', decider, { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/GR-15', orderDate: w.today,
    authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision' }), 200);
  const after = await w.ok(h.request('/v1/grievances/support', x.desk.a), 200);
  assert.equal(after.sources['GR-15'].state, 'approved-synthetic-fixture'); assert.equal(after.settings.maxPublicPerHour, 2); assert.equal(after.productionReady, false);
  await w.ok(x.submit('a')); await w.ok(x.submit('a', { description: english + ' Second.' }));
  assert.equal((await x.submit('a', { description: english + ' Third.' })).json().error, 'too_many_complaints');
  // Production: the module cannot be activated while any GR rule lacks a departmental decision.
  const { memoryHospitality } = await import('../dev/hospitality.ts');
  const { fixtureTemples, memoryRegistry } = await import('../dev/registry.ts');
  const { assignmentFor, temples } = await import('../dev/roster.ts');
  const { memoryEvidence } = await import('../src/evidence.ts');
  const { makeHospitalityServices } = await import('../src/hospitality-services.ts');
  const evidence = memoryEvidence();
  const registry = memoryRegistry(evidence, fixtureTemples());
  const store = memoryHospitality(evidence, registry.serial);
  const [A] = temples;
  const actors: Record<string, unknown> = {
    operator: { personId: 'syn-operator', assignment: assignmentFor('registry-operator', { institution: 'syn-state' }), synthetic: true },
    approver: { personId: 'syn-approver', assignment: assignmentFor('registry-approver', { institution: 'syn-state', jurisdiction: A.jurisdiction }), synthetic: true },
  };
  const p = makeHospitalityServices(store, { activeActor: async (s: string) => actors[s] as never }, { registry, production: true, clock: () => new Date('2027-01-10T04:30:00Z') });
  const change = await p.accommodation.core.proposeModule('operator', { temple: A.institution, module: 'grievances', state: 'active', reason: 'Synthetic production check' });
  await assert.rejects(p.accommodation.core.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Synthetic' }), (e: unknown) => JSON.stringify(e).includes('grievance_rules_pending') || String(e).includes('grievance_rules_pending'));
  // The simulated IVR is absent in production.
  await assert.rejects(p.support.ivr('SYN-TEMPLE-A', { caller: phone, input: '' }));
});

test('M10 screens: support drawer and record drawers by role, case support section, Kannada staff labels (GR-18 draft)', async () => {
  const x = await supportWorld();
  const { w, h } = x;
  const item = (await w.ok(x.post('found-items', x.desk.a, { description: 'Gold chain in a red pouch', category: 'jewellery', foundAt: 'Main shrine steps', storage: 'Strong room tray 1', estimatedRupees: '30000' }))).item;
  const child = (await w.ok(x.post('missing', x.desk.a, { kind: 'child', name: 'Synthetic Child Ravi', description: 'Green shirt', lastSeenAt: 'Tank steps', reporterName: 'Synthetic Mother Lata', reporterPhone: phone, consent: 'yes' }))).report;
  const desk = (await h.request('/temple/grievances/found', x.desk.a)).text + (await h.request('/temple/grievances/missing', x.desk.a)).text;
  assert.match(desk, /data-form="found-record"/); assert.match(desk, /data-form="missing-record"/); assert.match(desk, /data-missing-status="[^"]+:open"/);
  const eo = (await h.request('/temple/grievances/missing', x.eo.a)).text + (await h.request('/temple/grievances/found', x.eo.a)).text;
  assert.doesNotMatch(eo, /data-form="found-record"/); assert.doesNotMatch(eo, /Ravi|Lata/); assert.match(eo, /data-missing-report/);
  assert.match((await h.request('/temple/grievances/support/' + child.id, x.desk.a)).text, /Synthetic Child Ravi/);
  const eoChild = (await h.request('/temple/grievances/support/' + child.id, x.eo.a)).text;
  assert.doesNotMatch(eoChild, /Ravi/); assert.match(eoChild, /data-restricted/);
  assert.equal((await h.request('/temple/grievances/support/' + item.id, x.desk.b)).status, 403);
  await w.ok(x.post('found-items/claim', x.desk.a, { item: item.id, claimantName: 'Synthetic Owner', descriptionMatched: 'yes', identityKind: 'photo-identity-seen', identityChecked: 'yes' }), 200);
  const itemPage = (await h.request('/temple/grievances/support/' + item.id, x.desk.a)).text;
  assert.match(itemPage, /data-release-blocked/);
  assert.match(itemPage, /data-grievance-events/); assert.match(itemPage, /data-event-outcome="grievance\.found\.claim:allowed"/);
  assert.doesNotMatch(itemPage.split('data-grievance-events')[1], /Synthetic Owner|Gold chain/, 'the trail has no names or descriptions');
  assert.match((await h.request('/temple/grievances/support/' + item.id, x.desk2)).text, /data-form="found-release"/);
  // Case drawer: the help desk sees attachments and the recovery and block forms; oversight sees only the count.
  const r = await w.ok(x.submit('a', { contactKind: 'phone', contact: phone, consent: 'yes' }));
  const c = await x.caseOf(r.reference);
  await w.ok(x.pub('a', 'attachments', { reference: r.reference, accessCode: r.accessCode, requestKey: w.next('att'), name: 'photo.png', content: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==' }));
  const deskCase = (await h.request('/temple/grievances/cases/' + c.id, x.desk.a)).text;
  assert.match(deskCase, /data-case-attachments/); assert.match(deskCase, /data-form="case-recovery"/); assert.match(deskCase, /data-form="case-block"/);
  const eoCase = (await h.request('/temple/grievances/cases/' + c.id, x.eo.a)).text;
  assert.match(eoCase, /data-case-attachment-count="1"/); assert.doesNotMatch(eoCase, /data-form="case-recovery"/);
  // Kannada labels on request, flagged as a draft.
  const kn = (await h.request('/temple/grievances/cases?lang=kn', x.desk.a)).text;
  assert.match(kn, /ಭಕ್ತರ ಸಹಾಯ ಮತ್ತು ದೂರುಗಳು/); assert.match(kn, /data-staff-kannada/); assert.match(kn, /ತೆರೆದ ದೂರುಗಳು/); assert.match(kn, /data-staff-lang="en"/);
  assert.doesNotMatch((await h.request('/temple/grievances/cases', x.desk.a)).text, /ತೆರೆದ ದೂರುಗಳು/);
});

test('M10-04 public page accessibility markup: announced and focusable results, errors with ids, labelled code, recovery and case forms in both languages', async () => {
  const x = await supportWorld();
  const { w, h } = x;
  for (const lang of ['kn', 'en']) {
    const page = (await h.request('/temples/' + encodeURIComponent(w.code('a')) + '/grievances' + (lang === 'en' ? '?lang=en' : ''))).text;
    assert.match(page, new RegExp(`<html lang="${lang}"`));
    assert.match(page, /<div data-result role="status" tabindex="-1">/); assert.match(page, /<div data-status-result role="status" tabindex="-1">/);
    for (const id of ['grievance-error', 'status-error', 'code-error', 'recover-error', 'attach-error', 'appeal-error', 'feedback-error']) assert.match(page, new RegExp(`id="${id}"`), id);
    for (const id of ['code-reference', 'code-value', 'recover-reference', 'recover-code', 'attach-file', 'appeal-reason', 'feedback-comment', 'smsUpdates']) assert.match(page, new RegExp(`<label for="${id}">`), id);
    assert.match(page, /<fieldset><legend>/);
  }
});
