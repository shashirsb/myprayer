// Phase 7 round 2: the paper behind a quotation. Private storage, buyer-only upload, procurement-only read, invalid files, cross-temple refusal, storage outage leaves nothing, retry holds one copy.
import assert from 'node:assert/strict';
import test from 'node:test';
import { quotationEvidenceKeyPattern } from '../src/object-store.ts';
import { randomUUID } from 'node:crypto';
import { encodeJpeg } from '../src/receipt-image-process.ts';
import { procurementWorld } from './procurement-world.ts';

const jpeg = (seed: number) => encodeJpeg({ width: 320, height: 240, rgb: Uint8Array.from({ length: 320 * 240 * 3 }, (_, i) => ((Math.floor(i / 3) % 320) * 255 / 320 + seed * 37) & 255) }, 85);
const pdf = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');

test('quotation paper: buyer uploads, procurement staff read, invalid files and storage outage are refused, another temple is refused', async () => {
  const p = await procurementWorld({ procurement: ['a', 'b'] });
  const { req, ok, who, w } = p;
  const budgetId = await p.budget(40000);
  const rice = await p.ingredient('RICE', 'g');
  const v1 = await p.vendor(1);
  const indent = (await ok(p.indent(budgetId, `ingredient:${rice.id}; 1000; 0.20`))).indent;
  await p.approveIndent(indent.id);
  const q = (await ok(p.quote(indent.id, v1, { 1: '0.20' }))).quote;
  const upload = (who_: string, body: Buffer, type: string, extra: Record<string, string> = {}) => w.h.raw('/v1/procurement/quotation-file?' + new URLSearchParams({ quotation: q.id, name: 'quote scan.pdf', ...extra }), who_, body, type);
  const buyer = await who.buyer();
  w.h.imageObjects.failNext = op => op === 'put';
  const down = await upload(buyer, pdf, 'application/pdf');
  assert.equal(down.status, 503); assert.equal(down.json().error, 'image_storage_unavailable');
  w.h.imageObjects.failNext = undefined;
  assert.equal((await upload(buyer, Buffer.from('not a pdf'), 'application/pdf')).status, 415);
  assert.equal((await upload(buyer, Buffer.from('plain'), 'text/plain')).status, 415);
  assert.equal((await upload(buyer, Buffer.alloc(5 * 1024 * 1024 + 10, 1), 'application/pdf')).status, 413);
  assert.equal((await upload(await who.kitchen(), pdf, 'application/pdf')).status, 403, 'only a buyer attaches');
  assert.equal((await w.h.raw('/v1/procurement/quotation-file?quotation=00000000-0000-4000-8000-000000000000&name=x.pdf', await who.buyer(), pdf, 'application/pdf')).status, 404, 'an unknown quotation is not found, not a server fault');
  assert.equal((await upload(await who.buyer('b'), pdf, 'application/pdf')).status, 403, 'another temple cannot attach');
  const first = await upload(buyer, pdf, 'application/pdf');
  assert.equal(first.status, 201, first.text); const f = first.json().file;
  assert.equal(f.key, undefined, 'the storage key is never returned');
  assert.equal((await upload(buyer, pdf, 'application/pdf')).json().replayed, true, 'a retry holds one copy');
  const ph = await upload(buyer, jpeg(3), 'image/jpeg', { name: 'photo.jpg' }); assert.equal(ph.status, 201, ph.text);
  const read = await w.h.raw(`/temple/quotation-file/${f.id}`, await who.accountant());
  assert.equal(read.status, 200); assert.equal(read.headers['content-type'], 'application/pdf');
  assert.equal((await w.h.raw(`/temple/quotation-file/${f.id}`, await who.accountant('b'))).status, 403, 'another temple cannot read');
  assert.equal((await w.h.raw(`/temple/quotation-file/${f.id}`, await who.kitchen())).status, 403, 'a kitchen worker cannot read');
  const board = await ok(req('/v1/procurement', await who.buyer()), 200);
  assert.equal(board.quotationFiles.filter((x: { quoteId: string }) => x.quoteId === q.id).length, 2);
  assert.ok(!JSON.stringify(board).includes('quotation-evidence/'), 'no storage key in the board');
});
test('quotation evidence key shape is one the real object store accepts', () => {
  assert.ok(quotationEvidenceKeyPattern.test(`quotation-evidence/v1/${randomUUID()}.pdf`));
  assert.ok(!quotationEvidenceKeyPattern.test('quotation-evidence/v1/../x.pdf'));
});
