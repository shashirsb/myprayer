// M19-02 (pre-GCP batch 10): institutional notices (IN-15) and publication media files (IN-16). Synthetic data, local SMS simulator, in-process
// private object store. Clock: Sunday 2027-01-10 10:00 IST.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { demoApprover, demoLogin, demoSanitationAccountant } from '../dev/demo.ts';
import { institutionalDefaults, institutionalRuleIds, institutionalSettings, validateInstitutionalParameters } from '../src/institutional-policy.ts';
import { sniffMedia } from '../src/institutional-media.ts';
import { institutionalWorld } from './institutional-world.ts';

type F = Awaited<ReturnType<typeof institutionalWorld>>;
const notes = (f: F) => [...f.h.hospitalityStore.data.ritualNotifications.values()].filter(n => n.module === 'institutional');
const texts = { title_kn: 'ಪ್ರಕಟಣೆ', summary_kn: 'ದೇವಾಲಯದ ಸಂಕ್ಷಿಪ್ತ ವಿವರ ಸಾರ್ವಜನಿಕರಿಗಾಗಿ', title_en: 'Temple publication', summary_en: 'A short public description of the publication' };
const pdf = (n = 2048) => Buffer.concat([Buffer.from('%PDF-1.7\n% synthetic test document\n'), Buffer.alloc(n, 0x20), Buffer.from('\n%%EOF\n')]);
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const scheme = async (f: F) => {
  const x = (await f.ok(f.req('/v1/institutional/schemes', f.p.officer.a, { requestKey: f.key('sch'), code: 'SCH' + f.key('c').slice(-3).toUpperCase(), name: 'Synthetic merit scholarship', description: 'Support for deserving students of the temple community',
    budget: 20000, maxAward: 15000, incomeCeiling: 200000, classes: 'Class 10', windowFrom: f.day(-1), windowTo: f.day(30) }))).scheme;
  return (await f.ok(f.req('/v1/institutional/schemes/decide', f.p.approver.a, { scheme: x.id, decision: 'approve', reason: 'Synthetic approval' }), 200)).scheme as { id: string };
};

test('IN-15 and IN-16 are configurable rules on the production gate; SMS channel cannot replace the inbox', () => {
  assert.ok(institutionalRuleIds.includes('IN-15') && institutionalRuleIds.includes('IN-16'));
  const prod = institutionalSettings([], true);
  assert.equal(prod.productionReady, false);
  assert.ok(prod.missing.includes('IN-15') && prod.missing.includes('IN-16'));
  assert.deepEqual(validateInstitutionalParameters('IN-15', { noticeChannels: ['sms'] }), { error: 'invalid_parameters', field: 'noticeChannels' });
  assert.ok('parameters' in validateInstitutionalParameters('IN-16', { mediaStorage: false, publicMediaDownload: false, mediaRetentionDays: 30 }));
  assert.equal(institutionalDefaults.noticeChannels.includes('in-app'), true);
});

test('staff notices: approvals, publishing and awards reach the right people once, never the initiator, only at their own temple', async () => {
  const f = await institutionalWorld();
  const { ok, req, p, h } = f;
  // A hall proposed by the officer: the approver is told, the proposer is not.
  const proposed = (await ok(req('/v1/institutional/halls', p.officer.a, { requestKey: f.key('hal'), code: 'HN1', name: 'Synthetic Kalyana Mantapa', capacity: 300, tariff: 20000 }))).hall;
  const swept = await h.hospitality.institutionalNotices.sweep();
  assert.ok(swept.staff > 0, JSON.stringify(swept));
  assert.equal((await h.hospitality.institutionalNotices.sweep()).staff, 0, 'idempotent');
  await Promise.all([h.hospitality.institutionalNotices.sweep(), h.hospitality.institutionalNotices.sweep()]);
  const hallNotes = notes(f).filter(n => n.kind === 'hall_proposed' && n.subjectId === proposed.id);
  assert.ok(hallNotes.some(n => n.recipient === demoApprover && n.channel === 'in-app'));
  assert.ok(hallNotes.some(n => n.recipient === demoApprover && n.channel === 'sms'));
  assert.ok(hallNotes.every(n => n.recipient !== demoLogin && n.recipient !== 'demo-operator'), 'the proposer is not asked to approve their own hall');
  assert.equal(new Set(hallNotes.map(n => n.dedupeKey)).size, hallNotes.length);
  // Inbox for the approver; temple B's approver sees none of temple A's notices and cannot mark them.
  const inbox = await req('/v1/notices/institutional', p.approver.a);
  assert.equal(inbox.status, 200, inbox.text);
  const mine = inbox.json().notifications as { id: string; kind: string }[];
  assert.ok(mine.some(n => n.kind === 'hall_proposed'));
  assert.equal((await req('/v1/notices/institutional', p.approver.b)).json().notifications.length, 0);
  assert.equal((await req('/v1/notices/institutional/read', p.approver.b, { notification: mine[0].id })).status, 404);
  assert.equal((await req('/v1/notices/institutional/read', p.approver.a, { notification: mine[0].id })).status, 200);
  const page = await req('/temple/notices/institutions', p.approver.a);
  assert.equal(page.status, 200, page.text);
  assert.match(page.text, /data-institutional-notices/);
  assert.match(page.text, /data-institutional-notice-log/);
  assert.match((await req('/temple/institutions', p.officer.a)).text, /data-institutional-notices-link/);
  // A teacher (no full read) sees their own inbox but no delivery log.
  const teacher = await req('/v1/notices/institutional', p.teacher.a);
  assert.equal(teacher.status, 200, teacher.text);
  assert.equal(teacher.json().log, null);
  // Approve the hall: no new approval notice for it after it is active.
  await ok(req('/v1/institutional/halls/decide', p.approver.a, { hall: proposed.id, decision: 'approve', reason: 'Synthetic approval' }), 200);
  // A verified application: the approver is asked to decide (not the verifier or recorder); an award asks the accountant to disburse.
  const x = await scheme(f);
  const a = (await ok(req('/v1/institutional/applications', p.helpdesk.a, { scheme: x.id, requestKey: f.key('app'), applicantName: 'Synthetic Applicant', dob: '2010-06-01', guardianName: 'Synthetic Guardian',
    guardianPhone: '9000022222', school: 'Synthetic High School', className: 'Class 10', income: 120000, docType1: 'income-certificate', docRef1: 'SYN-INC-1', docType2: 'school-letter', docRef2: 'SYN-SCH-1' }))).application;
  await ok(req('/v1/institutional/applications/verify', p.supervisor.a, { application: a.id, outcome: 'verified', note: 'Documents checked' }), 200);
  await h.hospitality.institutionalNotices.sweep();
  const ver = notes(f).filter(n => n.kind === 'application_verified' && n.subjectId === a.id);
  assert.ok(ver.some(n => n.recipient === demoApprover));
  assert.ok(ver.every(n => n.recipient !== 'demo-institution-supervisor' && n.recipient !== 'demo-helpdesk'));
  await ok(req('/v1/institutional/applications/award', p.approver.a, { application: a.id, amount: 10000, payee: 'institution', reason: 'Merit and need' }), 200);
  await h.hospitality.institutionalNotices.sweep();
  assert.ok(notes(f).some(n => n.kind === 'award_disburse' && n.subjectId === a.id && n.recipient === demoSanitationAccountant));
  // No income, document references or applicant name in any notice.
  const all = JSON.stringify(notes(f));
  for (const secret of ['Synthetic Applicant', 'SYN-INC-1', '1,20,000', '120000']) assert.equal(all.includes(secret), false, secret);
  // Evidence of queueing; delivery of staff SMS through the simulator.
  assert.ok((await h.events()).some(e => e.action === 'institutional.notice.queue' && e.record === proposed.id));
  await h.hospitality.sweep();
  assert.ok(notes(f).filter(n => n.channel === 'sms').every(n => n.status === 'sent'));
});

test('devotee SMS: only with consent recorded at the counter, with an unsubscribe link, and never after withdrawal', async () => {
  const f = await institutionalWorld();
  const { ok, req, p, h } = f;
  const g = await f.hall({ tariff: 10000 });
  const withConsent = await f.booked(g, { day: f.day(40), smsConsent: 'on', organiserPhone: '9000011111' });
  const without = await f.booked(g, { day: f.day(41), organiserPhone: '9000033333' });
  for (const prg of [withConsent, without]) await ok(req('/v1/institutional/programmes/payments', p.accountant.a, { programme: prg.id, kind: 'advance', amount: 3000, mode: 'cash' }), 200);
  const swept = await h.hospitality.institutionalNotices.sweep();
  assert.equal(swept.devotee, 1, JSON.stringify(swept));
  const sms = notes(f).filter(n => n.consentKey);
  assert.equal(sms.length, 1);
  assert.equal(sms[0].kind, 'programme_confirmed');
  assert.equal(sms[0].subjectId, withConsent.id);
  assert.match(sms[0].body, /To stop these messages: \/unsubscribe#/);
  assert.equal(JSON.stringify(notes(f)).includes('9000033333'), false, 'no consent, no SMS');
  assert.ok((await h.events()).some(e => e.action === 'institutional.programme.book' && e.detail?.smsConsent === true));
  await h.hospitality.sweep();
  const sent = h.smsProvider.inspect('syn-temple-a').filter(m => m.title.includes(withConsent.number));
  assert.equal(sent.length, 1);
  assert.ok(sent[0].to.startsWith('SIM+000-'), 'simulator numbers only');
  // The delivery log masks the devotee's number.
  const log = (await req('/v1/notices/institutional', p.officer.a)).json().log as { kind: string; recipient: string; devotee: boolean }[];
  const row = log.find(l => l.kind === 'programme_confirmed')!;
  assert.ok(row.devotee && row.recipient.includes('••'), row.recipient);
  // The organiser unsubscribes with the link; a later cancellation is not texted.
  const token = sms[0].body.split('/unsubscribe#')[1].trim();
  const r = await h.request('/v1/public/notices/unsubscribe', '', { token });
  assert.equal(r.status, 200);
  assert.equal(r.json().withdrawn, true);
  await ok(req('/v1/institutional/programmes/cancel', p.officer.a, { programme: withConsent.id, reason: 'Family request' }), 200);
  const after = await h.hospitality.institutionalNotices.sweep();
  assert.equal(after.devotee, 0);
  assert.ok(after.suppressed >= 1, "the cancellation is suppressed");
  assert.equal(notes(f).filter(n => n.kind === 'programme_cancelled').length, 0);
  // Scholarship: consent at application, award decided and disbursement texted to the guardian.
  const x = await scheme(f);
  const a = (await ok(req('/v1/institutional/applications', p.helpdesk.a, { scheme: x.id, requestKey: f.key('app'), applicantName: 'Synthetic Applicant', dob: '2010-06-01', guardianName: 'Synthetic Guardian',
    guardianPhone: '9000044444', smsConsent: true, school: 'Synthetic High School', className: 'Class 10', income: 120000, docType1: 'income-certificate', docRef1: 'SYN-INC-1', docType2: 'school-letter', docRef2: 'SYN-SCH-1' }))).application;
  await ok(req('/v1/institutional/applications/verify', p.supervisor.a, { application: a.id, outcome: 'verified', note: 'Documents checked' }), 200);
  await ok(req('/v1/institutional/applications/award', p.approver.a, { application: a.id, amount: 10000, payee: 'institution', reason: 'Merit and need' }), 200);
  await ok(req('/v1/institutional/applications/disburse', p.accountant.a, { application: a.id, amount: 10000, mode: 'bank-transfer' }), 200);
  await h.hospitality.institutionalNotices.sweep();
  const guardian = notes(f).filter(n => n.consentKey && n.subjectId === a.id).map(n => n.kind).sort();
  assert.deepEqual(guardian, ['application_decided', 'disbursement']);
  assert.ok(notes(f).filter(n => n.subjectId === a.id && n.consentKey).every(n => !n.body.includes('Synthetic Applicant') && !n.body.includes('SYN-INC')));
});

test('notices: nothing for a capability that is not active, nothing older than the look-back', async () => {
  const f = await institutionalWorld({ activate: { mantapa: ['a'], scholarships: [] } });
  const { ok, req, p, h } = f;
  const r = await req('/v1/institutional/schemes', p.officer.a, { requestKey: f.key('sch'), code: 'SCHOFF', name: 'Scheme while inactive', description: 'Prepared before the capability is active', budget: 1000, maxAward: 500, incomeCeiling: 100000, classes: 'Class 10', windowFrom: f.day(0), windowTo: f.day(10) });
  assert.equal(r.status, 201, r.text);   // setup may be prepared while the capability is not active
  await h.hospitality.institutionalNotices.sweep();
  assert.equal(notes(f).filter(n => n.kind === 'scheme_proposed').length, 0, 'scholarships is not active: no notice');
  await ok(req('/v1/institutional/halls', p.officer.a, { requestKey: f.key('hal'), code: 'HOLD', name: 'Old hall', capacity: 100, tariff: 5000 }));
  await f.jump(80 * 3_600_000);
  await h.hospitality.institutionalNotices.sweep();
  assert.equal(notes(f).filter(n => n.kind === 'hall_proposed').length, 0, 'older than the 72-hour look-back');
});

test('media files: content-checked upload to private storage, staff download, public download only from a published card, deleted after retention', async () => {
  const f = await institutionalWorld();
  const { ok, req, p, h, w } = f;
  const upload = (pub: string, body: Buffer, type = 'application/pdf', who = p.officer.a, key = f.key('med')) => h.raw(`/v1/institutional/publications/media?publication=${pub}&requestKey=${key}&name=synthetic.pdf`, who, body, type);
  // A draft without a described file takes the uploaded file's description.
  const draft = (await ok(req('/v1/institutional/publications', p.officer.a, { requestKey: f.key('pub'), title: 'Sthala purana', kind: 'book', language: 'kn', author: 'Synthetic Author', summary: 'The temple history in a short booklet' }))).publication;
  assert.equal(sniffMedia(pdf()), 'application/pdf');
  const fake = Buffer.from('MZ not a pdf at all, an executable in disguise');
  const wrong = await upload(draft.id, fake);
  assert.equal(wrong.status, 415, wrong.text);
  assert.equal(wrong.json().error, 'media_type_not_allowed');
  assert.equal((await upload(draft.id, pdf(), 'image/png')).json().error, 'media_type_mismatch');
  assert.equal((await upload(draft.id, Buffer.concat([pdf(), Buffer.alloc(6 * 1024 * 1024)]))).status, 413);
  assert.equal((await upload(draft.id, pdf(), 'application/pdf', p.supervisor.a)).status, 403, 'only the executive officer catalogues media');
  assert.equal((await upload(draft.id, pdf(), 'application/pdf', p.officer.b)).status, 403, 'another temple');
  const file = pdf(4096), key = f.key('med');
  const stored = await upload(draft.id, file, 'application/pdf', p.officer.a, key);
  assert.equal(stored.status, 201, stored.text);
  const pub = stored.json().publication;
  assert.equal(pub.media.sha256, sha(file));
  assert.match(pub.media.stored.key, /^institutional-media\/v1\/[0-9a-f-]{36}\.bin$/);
  assert.ok(h.imageObjects.objects.has(pub.media.stored.key));
  assert.equal((await upload(draft.id, file, 'application/pdf', p.officer.a, key)).status, 200, 'replay');
  assert.equal((await upload(draft.id, pdf(10), 'application/pdf')).json().error, 'media_already_stored');
  assert.equal(h.imageObjects.objects.size >= 1, true);
  // Staff download (attachment), audited; another temple is refused; the drawer shows the stored file.
  const dl = await h.raw('/temple/institutions/publication/' + draft.id + '/media', p.supervisor.a);
  assert.equal(dl.status, 200, dl.text);
  assert.equal(sha(dl.body), sha(file));
  assert.match(String(dl.headers['content-disposition']), /^attachment/);
  assert.equal((await h.raw('/temple/institutions/publication/' + draft.id + '/media', p.officer.b)).status, 403);
  assert.ok((await h.events()).some(e => e.action === 'institutional.publication.media.read' && e.record === draft.id));
  assert.match((await req('/temple/institutions/publication/' + draft.id, p.officer.a)).text, /data-media-stored/);
  // A catalogued description must match exactly.
  const described = (await ok(req('/v1/institutional/publications', p.officer.a, { requestKey: f.key('pub'), title: 'Stotra booklet', kind: 'book', language: 'kn', author: 'Synthetic Author', summary: 'Stotras of the temple in print',
    mediaName: 'stotra.pdf', mediaMime: 'application/pdf', mediaSizeBytes: file.length, mediaSha256: sha(file) }))).publication;
  assert.equal((await upload(described.id, pdf(4095))).json().error, 'media_checksum_mismatch');
  // Public download only once the cleared publication has a published card.
  await ok(req('/v1/institutional/publications/rights', p.officer.a, { publication: draft.id, basis: 'temple-authored', holder: 'Synthetic Temple Trust', evidenceRef: 'SYN-PERM-002', grantedOn: w.today, expiresOn: f.day(200) }), 200);
  await ok(req('/v1/institutional/publications/clear', p.approver.a, { publication: draft.id, decision: 'clear', reason: 'Permission verified' }), 200);
  const card = (await ok(req('/v1/institutional/cards', p.officer.a, { requestKey: f.key('crd'), source: { kind: 'publication', id: draft.id }, ...texts }))).card;
  assert.equal((await h.raw('/v1/public/institutions/media/' + card.id, '')).status, 404, 'a draft card offers nothing');
  await ok(req('/v1/institutional/cards/publish', p.approver.a, { card: card.id }), 200);
  const pubDl = await h.raw('/v1/public/institutions/media/' + card.id, '');
  assert.equal(pubDl.status, 200, pubDl.text);
  assert.equal(sha(pubDl.body), sha(file));
  assert.match(String(pubDl.headers['content-disposition']), /^attachment/);
  const publicPage = await req('/temples/' + w.code('a') + '/institutions', '');
  assert.match(publicPage.text, /data-public-media/);
  // Withdrawal: the card goes, the public download stops, staff keep it until retention ends, then the file is deleted.
  await ok(req('/v1/institutional/publications/withdraw', p.officer.a, { publication: draft.id, reason: 'Superseded edition' }), 200);
  assert.equal((await h.raw('/v1/public/institutions/media/' + card.id, '')).status, 404);
  assert.equal((await upload(draft.id, file)).json().error, 'publication_withdrawn');
  assert.equal((await h.hospitality.institutionalMedia.sweep()).erased, 0);
  await f.jump(366 * 86_400_000);
  assert.equal((await h.hospitality.institutionalMedia.sweep()).erased, 1);
  assert.equal(h.imageObjects.objects.has(pub.media.stored.key), false);
  const after = h.hospitalityStore.data.instPublications.get(draft.id)!;
  assert.ok(after.media?.erasedAt && !after.media.stored);
  assert.ok((await h.events()).some(e => e.action === 'institutional.publication.media.erase' && e.record === draft.id));
});
