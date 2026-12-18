// Photos and documents of an ornament (Shashi 2026-12-18): the intake form uploads a photo or PDF first and names it; the item keeps it;
// more can be added from the item drawer. Reads are private to the temple; another person's or another temple's upload cannot be named.
import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { heritageWorld } from './heritage-world.ts';

const jpeg = (seed: number) => encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => ((Math.floor(i / 3) % 320) * 255 / 320 + seed * 37) & 255) }, 85);
const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
type W = Awaited<ReturnType<typeof heritageWorld>>;
const upload = (w: W, who: string, body: Buffer, type: string, q: Record<string, string> = {}) => w.h.raw('/v1/heritage/evidence?' + new URLSearchParams({ name: 'gift deed.pdf', ...q }), who, body, type);

test('intake: a photo and a PDF chosen in the form are uploaded first, then linked to the new ornament', async () => {
  const w = await heritageWorld();
  const photo = await upload(w, w.p.clerk.a, jpeg(1), 'image/jpeg', { name: 'necklace.jpg' });
  assert.equal(photo.status, 201, photo.text);
  const doc = await upload(w, w.p.clerk.a, pdf, 'application/pdf');
  assert.equal(doc.status, 201, doc.text);
  const [p1, d1] = [photo.json().file, doc.json().file];
  assert.equal(p1.key, undefined, 'the storage key is never returned');
  assert.deepEqual([p1.status, p1.contentType, d1.contentType, d1.name], ['unlinked', 'image/jpeg', 'application/pdf', 'gift deed.pdf']);
  // The same photo again (a retry) returns the copy already held.
  assert.equal((await upload(w, w.p.clerk.a, jpeg(1), 'image/jpeg')).json().replayed, true);
  // The uploader can see an unlinked file; another custodian and the other temple cannot.
  assert.equal((await w.h.raw(`/temple/heritage-records/evidence/${p1.id}/file`, w.p.clerk.a)).status, 200);
  assert.equal((await w.h.raw(`/temple/heritage-records/evidence/${p1.id}/file`, w.p.clerk.b)).status, 403);
  // No reference text: the photo satisfies the evidence rule.
  const r = await w.ok(w.intake({ evidenceRef: '', evidenceFiles: `${p1.id},${d1.id}` }), 201);
  const item = await w.ok(w.req('/v1/heritage/item?id=' + r.valuable.id, w.p.clerk.a));
  assert.deepEqual(item.files.map((f: any) => [f.id, f.status, f.registerNumber]), [[p1.id, 'linked', r.valuable.registerNumber], [d1.id, 'linked', r.valuable.registerNumber]]);
  assert.equal(item.can.addFile, true);
  // Reads: readers of the temple; a PDF is sent as a download; never the other temple or the Ministry.
  const img = await w.h.raw(`/temple/heritage-records/evidence/${p1.id}/file`, w.p.valuer.a);
  assert.equal(img.status, 200, img.text);
  assert.equal(img.headers['content-type'], 'image/jpeg');
  const file = await w.h.raw(`/temple/heritage-records/evidence/${d1.id}/file`, w.p.custodian2.a);
  assert.equal(file.headers['content-type'], 'application/pdf');
  assert.match(String(file.headers['content-disposition']), /^attachment; filename="gift-deed.pdf"/);
  assert.equal((await w.h.raw(`/temple/heritage-records/evidence/${p1.id}/file`, w.p.clerk.b)).status, 403);
  assert.equal((await w.h.raw(`/temple/heritage-records/evidence/${p1.id}/file`, w.p.ministry1)).status, 403);
  // A linked file cannot be named again by another intake.
  await w.refused(w.intake({ evidenceRef: '', evidenceFiles: p1.id }), 400, 'invalid_evidence_file');
  // Screens: the intake form has the picker; the item drawer shows both files and the Upload form.
  const form = await w.h.request('/temple/heritage/new', w.p.clerk.a);
  assert.match(form.text, /data-hx-files data-required/);
  assert.match(form.text, /Choose photo or PDF from files/);
  assert.doesNotMatch(form.text, /Evidence reference: photograph/);
  const drawer = await w.h.request('/temple/heritage/items/' + r.valuable.id, w.p.clerk.a);
  assert.match(drawer.text, /data-item-files="2"/);
  assert.match(drawer.text, /data-hx-add/);
});

test('intake: evidence still required; files of another person or temple, bad PDFs and too many files are refused', async () => {
  const w = await heritageWorld();
  await w.refused(w.intake({ evidenceRef: '' }), 400, 'evidence_reference_required');
  // The register page text alone still satisfies the rule (CSV import and older forms).
  await w.ok(w.intake({ evidenceRef: 'REG-VOL3-P41' }), 201);
  const theirs = (await upload(w, w.p.custodian2.a, jpeg(3), 'image/jpeg')).json().file;
  await w.refused(w.intake({ evidenceRef: '', evidenceFiles: theirs.id }), 400, 'invalid_evidence_file');
  const otherTemple = (await upload(w, w.p.clerk.b, jpeg(4), 'image/jpeg')).json().file;
  await w.refused(w.intake({ evidenceRef: '', evidenceFiles: otherTemple.id }), 400, 'invalid_evidence_file');
  await w.refused(w.intake({ evidenceRef: '', evidenceFiles: 'not-an-id' }), 400, 'invalid_evidence_file');
  const fake = await upload(w, w.p.clerk.a, Buffer.from('hello, not a pdf'), 'application/pdf');
  assert.equal(fake.status, 415, fake.text);
  assert.equal((await upload(w, w.p.clerk.a, Buffer.from('text'), 'text/plain')).status, 415);
  // A valuer (no custody permission) cannot upload for an intake; a priest cannot either.
  assert.equal((await upload(w, w.p.valuer.a, jpeg(5), 'image/jpeg')).status, 403);
  assert.equal((await upload(w, w.p.priest.a, jpeg(5), 'image/jpeg')).status, 403);
  const five = [];
  for (let i = 10; i < 15; i++) five.push((await upload(w, w.p.clerk.a, jpeg(i), 'image/jpeg')).json().file.id);
  await w.refused(w.intake({ evidenceRef: '', evidenceFiles: five.join(',') }), 400, 'invalid_evidence_file');
  // A retried intake (same request key) links the files once.
  const key = w.next('jhi');
  const first = await w.ok(w.intake({ requestKey: key, evidenceRef: '', evidenceFiles: five[0] }), 201);
  const again = await w.ok(w.intake({ requestKey: key, evidenceRef: '', evidenceFiles: five[0] }), 200);
  assert.equal(again.replayed, true);
  assert.equal(again.valuable.id, first.valuable.id);
});

test('item drawer: a custodian or valuer adds a photo to an existing ornament; other temples cannot', async () => {
  const w = await heritageWorld();
  const v = await w.received();
  const added = await upload(w, w.p.valuer.a, jpeg(7), 'image/jpeg', { valuable: v.id, name: 'after-cleaning.jpg' });
  assert.equal(added.status, 201, added.text);
  assert.equal(added.json().file.status, 'linked');
  assert.equal(added.json().drawerUrl, '/temple/heritage/items/' + v.id);
  assert.equal((await upload(w, w.p.clerk.b, jpeg(8), 'image/jpeg', { valuable: v.id })).status, 403);
  assert.equal((await upload(w, w.p.priest.a, jpeg(8), 'image/jpeg', { valuable: v.id })).status, 403);
  const item = await w.ok(w.req('/v1/heritage/item?id=' + v.id, w.p.clerk.a));
  assert.equal(item.files.length, 1);
  const event = [...await w.h.events()].reverse().find(e => e.action === 'heritage.evidence.upload' && e.outcome === 'allowed');
  assert.equal(event?.detail?.metadataRemoved, true);
});

test('the S3 store client accepts the keys heritage photos and documents are saved under', async () => {
  const { s3ObjectStore } = await import('../src/object-store.ts');
  const sent: string[] = [];
  const stub = (async (url: URL | string) => { sent.push(String(url)); return new Response('', { status: 200 }); }) as typeof fetch;
  const store = s3ObjectStore({ endpoint: 'https://store.example.test', bucket: 'synthetic-bucket', region: 'us-east-1', accessKeyId: 'SYNKEY', secretAccessKey: 'SYNSECRET' }, stub);
  const id = '0f1e2d3c-4b5a-4968-8776-655443322110';
  await store.put(`heritage-evidence/v1/${id}.jpg`, Buffer.from('x'), 'image/jpeg');
  await store.put(`heritage-evidence/v1/${id}.pdf`, Buffer.from('%PDF-'), 'application/pdf');
  assert.equal(sent.length, 2);
  await assert.rejects(store.put(`heritage-evidence/v1/${id}.exe`, Buffer.from('x'), 'application/octet-stream'), /object_key_invalid/);
});
