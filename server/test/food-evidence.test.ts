// Phase 6 round 3: the paper behind a food registration (scan, photo or PDF). Stored privately, readable only by the temple's own people, never faked
// when storage fails, and a record whose paper was expected cannot be verified until a file is held.
import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { hospitalityWorld } from './hospitality-world.ts';

const jpeg = (seed: number) => encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => ((Math.floor(i / 3) % 320) * 255 / 320 + seed * 37) & 255) }, 85);
const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

test('food registration paper: upload, private read, invalid files, storage outage and verification', async () => {
  const w = await hospitalityWorld();
  await w.kitchenSetup('a', 10);
  const admin = await w.verifier();
  const rec = (await w.ok(w.h.request('/v1/food/compliance', admin, { kind: 'licence', number: 'SYN-LIC-9001', issuingAuthority: 'Synthetic food authority', appliesTo: 'Temple kitchen', validFrom: w.day(-5), validTo: w.day(300), evidenceExpected: true }))).record;
  assert.equal(rec.evidenceExpected, true);
  const upload = (who: string, body: Buffer, type: string, q: Record<string, string> = {}) => w.h.raw('/v1/food/evidence?' + new URLSearchParams({ record: rec.id, name: 'licence scan.pdf', ...q }), who, body, type);
  const verify = () => w.h.request('/v1/food/compliance/verify', w.rateApprover.a, { record: rec.id, decision: 'verify', reason: 'Checked against the paper certificate' });
  // Nothing is held yet: the paper was expected, so it cannot be verified.
  assert.equal((await verify()).json().error, 'evidence_missing');
  // Storage down: refused clearly, nothing stored, still not verifiable.
  w.h.imageObjects.failNext = op => op === 'put';
  const down = await upload(admin, pdf, 'application/pdf');
  assert.equal(down.status, 503); assert.equal(down.json().error, 'image_storage_unavailable');
  w.h.imageObjects.failNext = undefined;
  assert.equal((await verify()).json().error, 'evidence_missing');
  // Invalid files.
  assert.equal((await upload(admin, Buffer.from('not a pdf at all'), 'application/pdf')).status, 415);
  assert.equal((await upload(admin, Buffer.from('plain text'), 'text/plain')).status, 415);
  assert.equal((await upload(admin, Buffer.alloc(5 * 1024 * 1024 + 10, 1), 'application/pdf')).status, 413);
  assert.equal((await w.h.raw('/v1/food/evidence?record=00000000-0000-4000-8000-000000000000', admin, pdf, 'application/pdf')).status, 403);
  // A good file, then the same file again (a retry) holds one copy.
  const first = await upload(admin, pdf, 'application/pdf');
  assert.equal(first.status, 201, first.text);
  const f = first.json().file; assert.equal(f.key, undefined, 'the storage key is never returned'); assert.equal(f.recordId, rec.id);
  assert.equal((await upload(admin, pdf, 'application/pdf')).json().replayed, true);
  const photo = await upload(admin, jpeg(2), 'image/jpeg', { name: 'photo.jpg' });
  assert.equal(photo.status, 201, photo.text);
  // Reads: the temple's own people; not the other temple.
  const read = await w.h.raw(`/temple/kitchen/compliance/evidence/${f.id}/file`, w.rateApprover.a);
  assert.equal(read.status, 200); assert.equal(read.headers['content-type'], 'application/pdf');
  assert.equal((await w.h.raw(`/temple/kitchen/compliance/evidence/${f.id}/file`, w.rateApprover.b)).status, 403);
  assert.equal((await w.h.raw(`/temple/kitchen/compliance/evidence/${f.id}/file`, w.desk.a)).status, 403);
  // Another temple's administrator cannot add to this temple's record.
  assert.equal((await w.h.raw('/v1/food/evidence?' + new URLSearchParams({ record: rec.id }), w.rateApprover.b, pdf, 'application/pdf')).status, 403);
  // Now it can be verified.
  assert.equal((await verify()).status, 200);
});

import { randomUUID } from 'node:crypto';
import { foodEvidenceKeyPattern } from '../src/object-store.ts';
test('food evidence: the key the service writes is one the real object store accepts (found on the live stack, where the store checks key shapes)', () => {
  assert.ok(foodEvidenceKeyPattern.test(`food-evidence/v1/${randomUUID()}.pdf`));
  assert.ok(foodEvidenceKeyPattern.test(`food-evidence/v1/${randomUUID()}.jpg`));
  assert.ok(!foodEvidenceKeyPattern.test('food-evidence/v1/../secrets.pdf'));
});
