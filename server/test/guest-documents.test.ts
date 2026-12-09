// M06-02 (pre-GCP batch 6): guest identity document pictures: synthetic samples only under the fixture policy, re-encoded and sealed in
// private object storage (ciphertext only), metadata-only lists, viewing with a stated reason and a one-time grant for that person,
// temple isolation, RBAC, retention erasure (object deleted) and evidence without pixels or numbers.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { verifyChain } from '../src/evidence.ts';
import { hospitalityWorld } from './hospitality-world.ts';

const sample = readFileSync(new URL('../dev/samples/guest-docs/synthetic-id-card-a.png', import.meta.url));
const sampleB = readFileSync(new URL('../dev/samples/guest-docs/synthetic-id-card-b.png', import.meta.url));

test('guest document: synthetic sample, sealed in object storage, reason-bound one-time view, isolation, retention erasure', async () => {
  const w = await hospitalityWorld();
  const { h } = w;
  const r = await w.rooms('a', 2);
  const booking = (await w.ok(w.book('a', r.paid.id))).booking;
  const url = (q: Record<string, string>) => '/v1/accommodation/guest-documents?' + new URLSearchParams({ booking: booking.id, docType: 'synthetic-id-card', sample: 'synthetic', ...q });
  // Fixture policy: only declared synthetic samples; allowed document types only; image types checked.
  assert.equal((await h.raw(url({ sample: '' }), w.desk.a, sample, 'image/png')).json().error, 'synthetic_fixture_only');
  assert.equal((await h.raw(url({ docType: 'passport' }), w.desk.a, sample, 'image/png')).json().error, 'doc_type_not_allowed');
  assert.equal((await h.raw(url({}), w.desk.a, Buffer.from('not an image at all'), 'image/png')).status, 415);
  // Another temple's desk cannot attach to temple A's booking; a housekeeper lacks the permission.
  assert.equal((await h.raw(url({}), w.desk.b, sample, 'image/png')).status, 403);
  assert.equal((await h.raw(url({}), w.housekeeper, sample, 'image/png')).status, 403);
  const attached = await h.raw(url({}), w.desk.a, sample, 'image/png');
  assert.equal(attached.status, 201, attached.text);
  const doc = attached.json().document;
  assert.equal(doc.status, 'held');
  // Retry with the same picture by the same person is a replay; a different picture is refused.
  assert.equal((await h.raw(url({}), w.desk.a, sample, 'image/png')).status, 200);
  assert.equal((await h.raw(url({}), w.desk.a, sampleB, 'image/png')).json().error, 'guest_document_already_attached');
  // Only ciphertext in the object store: not a PNG or JPEG, and not the uploaded bytes.
  const stored = (await h.hospitalityStore.get('guestDocuments', doc.id))!;
  assert.match(stored.objectKey, /^guest-documents\/v1\/[0-9a-f-]{36}\.bin$/);
  const object = h.imageObjects.objects.get(stored.objectKey)!;
  assert.ok(object && object.contentType === 'application/octet-stream');
  assert.notEqual(object.body.subarray(0, 3).toString('hex'), 'ffd8ff');
  assert.notEqual(object.body.subarray(0, 4).toString('hex'), '89504e47');
  // Lists: metadata only, own temple only.
  const page = await h.request('/temple/devotee/guest-documents', w.supervisor);
  assert.equal(page.status, 200, page.text);
  assert.match(page.text, new RegExp(`data-guest-doc-status="${booking.number.replace(/\//g, '\\/')}:held"`));
  assert.doesNotMatch(page.text, /<img[^>]+guest-documents/);
  // Viewing: the desk (no reveal permission) is refused; the supervisor needs a reason; the grant opens the picture once, for them only.
  assert.equal((await h.request('/v1/accommodation/guest-documents/view', w.desk.a, { document: doc.id, reason: 'Police verification request' })).status, 403);
  assert.equal((await h.request('/v1/accommodation/guest-documents/view', w.supervisor, { document: doc.id })).json().error, 'reason_required');
  assert.equal((await h.raw('/temple/devotee/guest-documents/' + doc.id + '/image', w.supervisor)).status, 403, 'no picture without a reason');
  const viewed = await h.request('/v1/accommodation/guest-documents/view', w.supervisor, { document: doc.id, reason: 'Police verification request 42' });
  assert.equal(viewed.status, 200, viewed.text);
  const grant = new URL(viewed.json().drawerUrl, 'http://x').searchParams.get('grant')!;
  assert.match((await h.request(viewed.json().drawerUrl, w.supervisor)).text, /data-guest-doc-image/);
  assert.equal((await h.raw(`/temple/devotee/guest-documents/${doc.id}/image?grant=${grant}`, w.desk.a)).status, 403, 'the grant is bound to the person');
  const img = await h.raw(`/temple/devotee/guest-documents/${doc.id}/image?grant=${grant}`, w.supervisor);
  assert.equal(img.status, 200);
  assert.equal(img.headers['content-type'], 'image/jpeg');
  assert.equal(img.headers['cache-control'], 'no-store, private');
  assert.equal(img.body.subarray(0, 3).toString('hex'), 'ffd8ff', 're-encoded JPEG after unsealing');
  assert.equal((await h.raw(`/temple/devotee/guest-documents/${doc.id}/image?grant=${grant}`, w.supervisor)).status, 403, 'one read per reason');
  // Evidence: attach, view (redacted reason), read; no pixels or digests of the picture in clear; chain intact.
  const events = await h.events();
  assert.ok(events.some(e => e.action === 'accommodation.guest_doc.attach' && e.outcome === 'allowed' && e.detail?.sealed === true));
  assert.ok(events.some(e => e.action === 'accommodation.guest_doc.view' && e.outcome === 'allowed'));
  assert.ok(events.some(e => e.action === 'accommodation.guest_doc.read' && e.outcome === 'allowed'));
  assert.ok(events.some(e => e.action === 'accommodation.guest_doc.attach' && e.reason === 'synthetic_fixture_only'));
  assert.ok(!JSON.stringify(events).includes(stored.imageDigest));
  // Retention: check-out + 30 days (DS-9 proposed). The sweep deletes the object and erases the record once.
  h.advance(33 * 86_400_000);
  const [first, second] = [await h.hospitality.sweep(), await h.hospitality.sweep()];
  assert.equal(first.guestDocumentsErased.purged, 1);
  assert.equal(second.guestDocumentsErased.purged, 0);
  assert.equal(h.imageObjects.objects.has(stored.objectKey), false, 'object deleted');
  const erased = (await h.hospitalityStore.get('guestDocuments', doc.id))!;
  assert.deepEqual([erased.status, erased.imageDigest, erased.seal.iv], ['purged', '', '']);
  assert.ok((await h.events()).some(e => e.action === 'accommodation.guest_doc.purge' && e.detail?.objectDeleted === true));
  assert.equal(verifyChain(await h.events()).ok, true);
});
