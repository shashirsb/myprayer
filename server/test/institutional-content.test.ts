// Publications, permitted media, affiliated institutions and the staff-to-public publishing path (IN-3, IN-10, IN-11, IN-12).
import assert from 'node:assert/strict';
import test from 'node:test';
import { institutionalWorld } from './institutional-world.ts';

const SHA = 'a'.repeat(64);
const texts = { title_kn: 'ಪ್ರಕಟಣೆ', summary_kn: 'ದೇವಾಲಯದ ಸಂಕ್ಷಿಪ್ತ ವಿವರ ಸಾರ್ವಜನಿಕರಿಗಾಗಿ', title_en: 'Temple publication', summary_en: 'A short public description of the publication' };

async function publication(f: Awaited<ReturnType<typeof institutionalWorld>>, fields: Record<string, unknown> = {}) {
  return (await f.ok(f.req('/v1/institutional/publications', f.p.officer.a, { requestKey: f.key('pub'), title: 'Stotra collection', kind: 'audio', language: 'kn', author: 'Synthetic Author', summary: 'Recorded stotras sung by the temple choir',
    mediaName: 'stotra.mp3', mediaMime: 'audio/mpeg', mediaSizeBytes: 4_000_000, mediaSha256: SHA, ...fields }))).publication as { id: string; status: string };
}
const rights = (f: Awaited<ReturnType<typeof institutionalWorld>>, id: string, fields: Record<string, unknown> = {}) => f.req('/v1/institutional/publications/rights', f.p.officer.a,
  { publication: id, basis: 'owner-permission', holder: 'Synthetic Choir Trust', evidenceRef: 'SYN-PERM-001', grantedOn: f.w.today, expiresOn: f.day(200), ...fields });

test('media needs recorded permission and an independent clearing before it can be public', async () => {
  const f = await institutionalWorld();
  const { ok, req, p } = f;
  const pub = await publication(f);
  assert.equal(pub.status, 'draft');
  // Clearing refuses without permission, and the author cannot clear.
  const none = await req('/v1/institutional/publications/clear', p.approver.a, { publication: pub.id, decision: 'clear', reason: 'No permission yet' });
  assert.equal(none.status, 409); assert.equal(none.json().error, 'media_permission_required');
  assert.equal((await req('/v1/institutional/publications/clear', p.officer.a, { publication: pub.id, decision: 'clear', reason: 'Self' })).status, 403);
  // Permission rules: not in the past, bounded in length, with an evidence reference.
  assert.equal((await rights(f, pub.id, { expiresOn: f.day(-1) })).status, 400);
  assert.equal((await rights(f, pub.id, { expiresOn: f.day(4000) })).json().error, 'permission_too_long');
  assert.equal((await rights(f, pub.id, { evidenceRef: '' })).json().error, 'evidence_reference_required');
  await ok(rights(f, pub.id), 200);
  const cleared = (await ok(req('/v1/institutional/publications/clear', p.approver.a, { publication: pub.id, decision: 'clear', reason: 'Permission verified' }), 200)).publication;
  assert.equal(cleared.status, 'cleared');
  // Media type and size are checked.
  assert.equal((await req('/v1/institutional/publications', p.officer.a, { requestKey: f.key('pub'), title: 'Bad media', kind: 'audio', language: 'kn', author: 'Author', summary: 'Summary of the media', mediaName: 'x.exe', mediaMime: 'application/x-msdownload', mediaSizeBytes: 10, mediaSha256: SHA })).json().error, 'media_type_not_allowed');
  assert.equal((await req('/v1/institutional/publications', p.officer.a, { requestKey: f.key('pub'), title: 'Huge media', kind: 'video', language: 'kn', author: 'Author', summary: 'Summary of the media', mediaName: 'x.mp4', mediaMime: 'video/mp4', mediaSizeBytes: 9_000_000_000, mediaSha256: SHA })).json().error, 'media_too_large');
});

test('a public card goes live only after a different person publishes it, and edits withdraw it', async () => {
  const f = await institutionalWorld({ activate: { publications: ['a', 'b'], affiliates: ['a', 'b'], mantapa: ['a', 'b'] } });
  const { ok, req, p, w } = f;
  const code = w.code('a');
  const pub = await publication(f);
  await ok(rights(f, pub.id), 200);
  await ok(req('/v1/institutional/publications/clear', p.approver.a, { publication: pub.id, decision: 'clear', reason: 'Permission verified' }), 200);
  // Nothing is public before a card is approved.
  const before = await ok(req('/v1/public/temples/' + code + '/institutions', ''), 200);
  assert.deepEqual(before.sections ?? {}, {});
  const card = (await ok(req('/v1/institutional/cards', p.officer.a, { requestKey: f.key('crd'), source: { kind: 'publication', id: pub.id }, ...texts }))).card;
  assert.equal(card.status, 'draft');
  assert.deepEqual((await ok(req('/v1/public/temples/' + code + '/institutions', ''), 200)).sections ?? {}, {}, 'a draft is not public');
  // The author cannot publish; a person without approval power cannot; a different approver can; the other temple's approver cannot.
  assert.equal((await req('/v1/institutional/cards/publish', p.officer.a, { card: card.id })).status, 403);
  assert.equal((await req('/v1/institutional/cards/publish', p.supervisor.a, { card: card.id })).status, 403);
  assert.equal((await req('/v1/institutional/cards/publish', p.approver.b, { card: card.id })).status, 403);
  const live = (await ok(req('/v1/institutional/cards/publish', p.approver.a, { card: card.id }), 200)).card;
  assert.equal(live.status, 'published');
  const view = await ok(req('/v1/public/temples/' + code + '/institutions', ''), 200);
  assert.equal(view.open, true);
  assert.equal(view.sections.publications.length, 1);
  const body = JSON.stringify(view);
  for (const secret of ['Synthetic Author', pub.id, 'Synthetic Choir Trust', 'SYN-PERM-001', SHA, 'requestKey']) assert.ok(!body.includes(secret), 'public view must not carry ' + secret);
  // The HTML page shows the same and no script.
  const html = await req('/temples/' + code + '/institutions', '');
  assert.equal(html.status, 200);
  assert.match(html.text, /data-public-card/); assert.ok(!/<script/i.test(html.text));
  // The other temple shows nothing of this card.
  const other = await ok(req('/v1/public/temples/' + w.code('b') + '/institutions', ''), 200);
  assert.deepEqual(other.sections ?? {}, {});
  // Withdrawing the publication withdraws its card in the same step.
  await ok(req('/v1/institutional/publications/withdraw', p.officer.a, { publication: pub.id, reason: 'Permission withdrawn by owner' }), 200);
  assert.deepEqual((await ok(req('/v1/public/temples/' + code + '/institutions', ''), 200)).sections ?? {}, {});
});

test('a marriage booking is never public and a cultural programme needs a card', async () => {
  const f = await institutionalWorld();
  const { ok, req, p, hall, booked, day } = f;
  const g = await hall();
  const wedding = await booked(g, { day: day(40) });
  const refused = await req('/v1/institutional/cards', p.officer.a, { requestKey: f.key('crd'), source: { kind: 'programme', id: wedding.id }, ...texts });
  assert.equal(refused.status, 409, refused.text);
  assert.equal(refused.json().error, 'marriage_never_public');
  const concert = await booked(g, { day: day(41), kind: 'cultural', title: 'Synthetic concert' });
  const card = (await ok(req('/v1/institutional/cards', p.officer.a, { requestKey: f.key('crd'), source: { kind: 'programme', id: concert.id }, ...texts }))).card;
  await ok(req('/v1/institutional/cards/publish', p.approver.a, { card: card.id }), 200);
  const view = await ok(req('/v1/public/temples/' + f.w.code('a') + '/institutions', ''), 200);
  assert.equal(view.sections.programmes.length, 1);
  assert.ok(!JSON.stringify(view).includes('Synthetic Organiser') && !JSON.stringify(view).includes('9000012345'));
  // Rescheduling the programme withdraws its card until it is approved again.
  await ok(req('/v1/institutional/programmes/reschedule', p.officer.a, { programme: concert.id, day: day(42), start: '10:00', end: '12:00', reason: 'Date change' }), 200);
  assert.deepEqual((await ok(req('/v1/public/temples/' + f.w.code('a') + '/institutions', ''), 200)).sections ?? {}, {});
});

test('affiliated institutions: a link check, an independent review, no clinical data, and the card follows the link', async () => {
  const f = await institutionalWorld();
  const { ok, req, p } = f;
  const body = { requestKey: f.key('aff'), code: 'CHR1', name: 'Synthetic Charitable Hospital', kind: 'hospital', operatedBy: 'trust', registrationRef: 'SYN-REG-77', linkUrl: 'https://hospital.example.org/info', services: 'Visitor information\nHealth awareness camps',
    summary_kn: 'ಟ್ರಸ್ಟ್ ನಡೆಸುವ ಆಸ್ಪತ್ರೆಯ ಮಾಹಿತಿ ಇಲ್ಲಿದೆ', summary_en: 'Information about the trust-run hospital' };
  // Clinical fields are refused and the refusal keeps only the field names.
  const clinical = await req('/v1/institutional/affiliates', p.officer.a, { ...body, requestKey: f.key('aff'), diagnosis: 'Synthetic diagnosis text' });
  assert.equal(clinical.status, 400); assert.equal(clinical.json().error, 'clinical_data_not_accepted');
  const ev = (await f.events()).filter(e => e.reason === 'clinical_data_not_accepted').pop();
  assert.ok(ev && !JSON.stringify(ev).includes('Synthetic diagnosis text'));
  // Only https links to public hosts.
  for (const linkUrl of ['http://hospital.example.org', 'https://127.0.0.1/x', 'https://user:pw@hospital.example.org', 'javascript:alert(1)']) assert.equal((await req('/v1/institutional/affiliates', p.officer.a, { ...body, requestKey: f.key('aff'), code: 'BAD' + f.key('x').slice(-3).toUpperCase(), linkUrl })).json().error, 'invalid_public_link');
  const aff = (await ok(req('/v1/institutional/affiliates', p.officer.a, body))).affiliate;
  // Review needs a passing link check first and a different person.
  assert.equal((await req('/v1/institutional/affiliates/review', p.approver.a, { affiliate: aff.id, decision: 'approve', reason: 'Looks right' })).json().error, 'link_check_required');
  assert.equal((await ok(req('/v1/institutional/affiliates/check', p.supervisor.a, { affiliate: aff.id }), 200)).affiliate.linkCheck.result, 'ok');
  assert.equal((await req('/v1/institutional/affiliates/review', p.officer.a, { affiliate: aff.id, decision: 'approve', reason: 'Self review' })).status, 403);
  await ok(req('/v1/institutional/affiliates/review', p.approver.a, { affiliate: aff.id, decision: 'approve', reason: 'Registration and link verified' }), 200);
  const card = (await ok(req('/v1/institutional/cards', p.officer.a, { requestKey: f.key('crd'), source: { kind: 'affiliate', id: aff.id }, ...texts }))).card;
  await ok(req('/v1/institutional/cards/publish', p.approver.a, { card: card.id }), 200);
  const view = await ok(req('/v1/public/temples/' + f.w.code('a') + '/institutions', ''), 200);
  assert.equal(view.sections.affiliates[0].link, 'https://hospital.example.org/info');
  // Changing the link withdraws the card; a failing simulated check keeps it withdrawn.
  await ok(req('/v1/institutional/affiliates', p.officer.a, { ...body, affiliate: aff.id, linkUrl: 'https://hospital-down.example.org/info' }), 200);
  assert.deepEqual((await ok(req('/v1/public/temples/' + f.w.code('a') + '/institutions', ''), 200)).sections ?? {}, {});
  assert.equal((await ok(req('/v1/institutional/affiliates/check', p.supervisor.a, { affiliate: aff.id }), 200)).affiliate.linkCheck.result, 'failed');
});

test('a published card can be withdrawn by the temple at any time, with a reason, and can be re-approved after a revision', async () => {
  const f = await institutionalWorld();
  const { ok, req, p, w } = f;
  const pub = await publication(f, { kind: 'book', mediaName: undefined, mediaMime: undefined, mediaSizeBytes: undefined, mediaSha256: undefined });
  await ok(req('/v1/institutional/publications/clear', p.approver.a, { publication: pub.id, decision: 'clear', reason: 'No media; cleared' }), 200);
  const card = (await ok(req('/v1/institutional/cards', p.officer.a, { requestKey: f.key('crd'), source: { kind: 'publication', id: pub.id }, ...texts }))).card;
  await ok(req('/v1/institutional/cards/publish', p.approver.a, { card: card.id }), 200);
  const code = w.code('a');
  assert.equal((await ok(req('/v1/public/temples/' + code + '/institutions', ''), 200)).sections.publications.length, 1);
  assert.equal((await req('/v1/institutional/cards/withdraw', p.officer.a, { card: card.id })).status, 400, 'a reason is required');
  assert.equal((await req('/v1/institutional/cards/withdraw', p.teacher.a, { card: card.id, reason: 'Not allowed' })).status, 403);
  await ok(req('/v1/institutional/cards/withdraw', p.officer.a, { card: card.id, reason: 'Wording to be revised' }), 200);
  assert.deepEqual((await ok(req('/v1/public/temples/' + code + '/institutions', ''), 200)).sections ?? {}, {});
  // A revised card is a new revision and needs a different person again.
  const revised = (await ok(req('/v1/institutional/cards', p.officer.a, { requestKey: f.key('crd'), source: { kind: 'publication', id: pub.id }, ...texts, title_en: 'Revised title' }))).card;
  assert.equal(revised.revision, card.revision + 1);
  await ok(req('/v1/institutional/cards/publish', p.approver.a, { card: revised.id }), 200);
  const view = await ok(req('/v1/public/temples/' + code + '/institutions', ''), 200);
  assert.equal(view.sections.publications.length, 1); assert.equal(view.sections.publications[0].revision, revised.revision);
});
