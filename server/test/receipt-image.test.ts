// Receipt image attachment: the catalogue's "Image attachment required?" setting (create/edit, Yes/No, default No, independent approval for
// approved offerings) is snapshotted onto each receipt; issuance of originals is refused until one image is attached; the image is validated,
// metadata-stripped and private to the issuing temple; replacement is possible until issuance; the A4 receipt with photo follows the existing
// authorization, reprint and audit rules; the thermal ticket path is unchanged. Synthetic data and a synthetic image fixture only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { crc32, deflateSync } from 'node:zlib';
import { demoTicketingSupervisor } from '../dev/demo.ts';
import { currentSubmission } from '../src/offerings.ts';
import { encodeJpeg, processReceiptImage, receiptImageBudget } from '../src/receipt-image-process.ts';
import { bookingWorld } from './booking-world.ts';
import type { T } from './booking-world.ts';

const fixture = readFileSync(new URL('./fixtures/receipt-photo-exif.jpg', import.meta.url));
// A synthetic PNG (gradient) with a tEXt metadata chunk that must not survive.
function png(width: number, height: number, seed = 0, text = 'SYNTHETIC-PNG-TEXT-CHUNK') {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body) >>> 0, 8 + data.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = y * (width * 3 + 1) + 1 + x * 3;
    rows[o] = (x * 255 / width + seed) & 255; rows[o + 1] = (y * 255 / height) & 255; rows[o + 2] = (seed * 7) & 255;
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    chunk('tEXt', Buffer.from('Comment\0' + text, 'latin1')), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

// A synthetic "HD phone photo": 4032 x 3024 stored sideways with EXIF orientation 6 (rotate 90° clockwise to view) and fake GPS text.
function hdPhoto() {
  const width = 3024, height = 4032, rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const o = (y * width + x) * 3, band = Math.floor(x / 378);
    const grain = ((x * 7919 + y * 104729) ^ (x * y)) & 31;   // sensor-like grain, so it compresses like a photo
    rgb[o] = ((band * 37 + (y >> 4)) & 223) + grain; rgb[o + 1] = ((x * 223 / width) | 0) + grain; rgb[o + 2] = y < 200 ? 255 : ((y * 223 / height) | 0) + grain;   // top rows mark "up" in storage
  }
  const jpeg = encodeJpeg({ width, height, rgb }, 92);
  const tiff = Buffer.alloc(26); tiff.write('MM', 0, 'latin1'); tiff.writeUInt16BE(42, 2); tiff.writeUInt32BE(8, 4); tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(0x0112, 10); tiff.writeUInt16BE(3, 12); tiff.writeUInt32BE(1, 14); tiff.writeUInt16BE(6, 18);
  const exif = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff, Buffer.from('SYNTHETIC-GPS-12.9716N-77.5946E', 'latin1')]);
  const app1 = Buffer.alloc(4); app1[0] = 0xff; app1[1] = 0xe1; app1.writeUInt16BE(exif.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), app1, exif, jpeg.subarray(2)]);
}

test('processing: an HD upload is decoded, turned upright, downscaled into the A4 box at 150 dpi, re-encoded within budget, metadata gone; small images are never upscaled', () => {
  const hd = hdPhoto();
  assert.ok(hd.length > 1_000_000, String(hd.length));
  const out = processReceiptImage(hd, 'image/jpeg');
  assert.ok(!('refused' in out));
  if ('refused' in out) return;
  assert.deepEqual([out.source.width, out.source.height, out.source.orientation], [3024, 4032, 6]);
  // Upright it is 4032 x 3024 (landscape): fitted to 992 x 620 px (168 x 105 mm at 150 dpi) keeping the aspect ratio.
  assert.deepEqual([out.width, out.height], [827, 620]);
  assert.deepEqual([receiptImageBudget.maxWidth, receiptImageBudget.maxHeight], [992, 620]);
  assert.ok(out.bytes.length <= receiptImageBudget.maxStoredBytes && out.bytes.length * 5 < hd.length, `${hd.length} -> ${out.bytes.length}`);
  assert.doesNotMatch(out.bytes.toString('latin1'), /SYNTHETIC|Exif/);
  // The stored copy decodes again (round trip) as a baseline JPEG of the same size; it is not grown on a second pass.
  const again = processReceiptImage(out.bytes, 'image/jpeg');
  assert.ok(!('refused' in again) && again.width === 827 && again.height === 620);
  const small = processReceiptImage(fixture, 'image/jpeg');
  assert.ok(!('refused' in small) && small.width === 640 && small.height === 480);
  const pngOut = processReceiptImage(png(200, 120), 'image/png');
  assert.ok(!('refused' in pngOut) && pngOut.width === 200 && pngOut.height === 120 && pngOut.contentType === 'image/jpeg');
});

async function imageWorld(today = false) {
  const w = await bookingWorld({ capacity: 40, gate: today });
  const { h } = w;
  const supervisor = await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a');
  // An approved local offering of temple t with "Image attachment required?" set at creation.
  const offering = async (t: T, name: string, kind: 'darshan' | 'seva', required: 'yes' | 'no') => {
    const created = await h.request('/v1/ticketing/items', w.officer[t], { name, kind, imageAttachmentRequired: required });
    assert.equal(created.status, 201, created.text);
    const item = created.json().item.id as string;
    await w.price(t, item, '25');
    await h.request('/v1/catalogue/offerings/submit', w.officer[t], { item, reason: 'Synthetic submission' });
    const decided = await h.request('/v1/catalogue/offerings/review', w.reviewer, { item, decision: 'approve', reason: 'Synthetic review', submission: currentSubmission(h.ticketingStore.items.get(item)!) });
    assert.equal(decided.status, 200, decided.text);
    return item;
  };
  const paid = async (t: T, slot: string, quantity = 2) => {
    const hold = await w.hold(t, quantity, slot);
    const order = await w.order(t, hold.id);
    assert.equal((await w.capture(t, order)).json().outcome, 'booked');
    return { hold, receipt: [...h.bookingStore.receiptsById.values()].find(r => r.orderId === order.id)! };
  };
  const receiptOf = (id: string) => h.bookingStore.receiptsById.get(id) as ReturnType<typeof h.bookingStore.receiptsById.get> & { originalsPrinted?: number };
  const attach = (who: string, receipt: string, body: Buffer, type = 'image/jpeg') => h.raw('/v1/ticketing/receipts/image?receipt=' + receipt, who, body, type);
  let k = 0;
  const print = (who: string, receipt: string, count: number, key = 'img-print-' + (++k)) =>
    h.request('/v1/ticketing/prints', who, { receipt, count, requestKey: key, printer: 'syn-printer-01' });
  const verify = async (who = w.cashier.a) => assert.equal((await h.stepUp(who, 'print:syn-counter-01')).status, 200);
  const events = async (action: string) => (await h.events()).filter(e => e.action === action);
  return { ...w, supervisor, offering, paid, receiptOf, attach, print, verify, events };
}

test('catalogue: "Image attachment required?" defaults to No for new seva and darshan items, accepts Yes, refuses other values; existing items read as No', async () => {
  const w = await imageWorld();
  const plain = await w.h.request('/v1/ticketing/items', w.officer.a, { name: 'Evening Seva', kind: 'seva' });
  assert.equal(plain.json().item.imageAttachmentRequired, false);
  const yes = await w.h.request('/v1/ticketing/items', w.officer.a, { name: 'Abhisheka Seva', kind: 'seva', imageAttachmentRequired: 'yes' });
  assert.equal(yes.json().item.imageAttachmentRequired, true);
  const darshan = await w.h.request('/v1/ticketing/items', w.officer.a, { name: 'Special Darshan', kind: 'darshan', imageAttachmentRequired: 'no' });
  assert.equal(darshan.json().item.imageAttachmentRequired, false);
  assert.equal((await w.h.request('/v1/ticketing/items', w.officer.a, { name: 'Bad', kind: 'seva', imageAttachmentRequired: 'maybe' })).status, 400);
  // The pre-existing offering of the booking world has no setting: it reads as No on its page and on the counter board.
  const page = await w.h.request('/temple/catalogue/items/' + w.item.a, w.officer.a);
  assert.match(page.text, /data-image-required="false"/);
  const form = await w.h.request('/temple/catalogue/new', w.officer.a);
  assert.match(form.text, /Image attachment required\?/);
  assert.match(form.text, /name="imageAttachmentRequired" value="no" checked/);
  const created = (await w.events('ticketing.item.create')).filter(e => e.outcome === 'allowed').map(e => e.detail?.imageAttachmentRequired);
  assert.deepEqual(created.slice(-3), [false, true, false]);
});

test('catalogue edit: a draft changes at once; an approved offering needs an independent approver; one pending change; cross-temple refused; audited', async () => {
  const w = await imageWorld();
  const draft = (await w.h.request('/v1/ticketing/items', w.officer.a, { name: 'Draft Seva', kind: 'seva' })).json().item.id;
  const direct = await w.h.request('/v1/ticketing/items/setting', w.officer.a, { item: draft, imageAttachmentRequired: 'yes', reason: 'Photo needed for this seva' });
  assert.equal(direct.status, 200, direct.text);
  assert.deepEqual([direct.json().setting.applied, w.h.ticketingStore.items.get(draft)!.imageAttachmentRequired], [true, true]);
  // Approved offering: proposal by the executive officer, still No until an appointed administrator approves.
  const approved = w.item.a;
  assert.equal((await w.h.request('/v1/ticketing/items/setting', w.officer.a, { item: approved, imageAttachmentRequired: 'no', reason: 'No change' })).status, 409);
  assert.equal((await w.h.request('/v1/ticketing/items/setting', w.officer.a, { item: approved, imageAttachmentRequired: 'yes', reason: '' })).status, 400);
  assert.equal((await w.h.request('/v1/ticketing/items/setting', w.officer.b, { item: approved, imageAttachmentRequired: 'yes', reason: 'Other temple' })).status, 403);
  const proposed = await w.h.request('/v1/ticketing/items/setting', w.officer.a, { item: approved, imageAttachmentRequired: 'yes', reason: 'Photo receipts for darshan' });
  assert.deepEqual([proposed.status, proposed.json().setting.applied, proposed.json().setting.pending], [200, false, true]);
  assert.equal(w.h.ticketingStore.items.get(approved)!.imageAttachmentRequired ?? false, false);
  assert.equal((await w.h.request('/v1/ticketing/items/setting', w.officer.a, { item: approved, imageAttachmentRequired: 'yes', reason: 'Again' })).json().error, 'setting_change_pending');
  // The proposer cannot decide; another temple's administrator cannot decide; the cashier cannot decide.
  assert.equal((await w.h.request('/v1/ticketing/items/setting/decide', w.officer.a, { item: approved, decision: 'approve', reason: 'Self' })).status, 403);
  assert.equal((await w.h.request('/v1/ticketing/items/setting/decide', w.admin.b, { item: approved, decision: 'approve', reason: 'Other temple' })).status, 403);
  assert.equal((await w.h.request('/v1/ticketing/items/setting/decide', w.cashier.a, { item: approved, decision: 'approve', reason: 'Cashier' })).status, 403);
  const page = await w.h.request('/temple/catalogue/items/' + approved, w.admin.a);
  assert.match(page.text, /data-image-pending="true"/);
  assert.match(page.text, /Approve setting change/);
  const ok = await w.h.request('/v1/ticketing/items/setting/decide', w.admin.a, { item: approved, decision: 'approve', reason: 'Approved under authority' });
  assert.equal(ok.status, 200, ok.text);
  assert.deepEqual([w.h.ticketingStore.items.get(approved)!.imageAttachmentRequired, w.h.ticketingStore.items.get(approved)!.pendingSetting], [true, undefined]);
  assert.equal((await w.h.request('/v1/ticketing/items/setting/decide', w.admin.a, { item: approved, decision: 'approve', reason: 'Twice' })).json().error, 'no_setting_change_pending');
  // A rejected change leaves the value in effect.
  await w.h.request('/v1/ticketing/items/setting', w.officer.a, { item: approved, imageAttachmentRequired: 'no', reason: 'Back to no photo' });
  const rejected = await w.h.request('/v1/ticketing/items/setting/decide', w.admin.a, { item: approved, decision: 'reject', reason: 'Keep photos' });
  assert.deepEqual([rejected.status, w.h.ticketingStore.items.get(approved)!.imageAttachmentRequired], [200, true]);
  const decisions = (await w.events('ticketing.item.setting.decide')).filter(e => e.outcome === 'allowed').map(e => [e.detail?.decision, e.detail?.proposedBy !== e.actor]);
  assert.deepEqual(decisions, [['approve', true], ['reject', true]]);
});

test('snapshot: the receipt keeps the setting it was sold under; a later catalogue change applies only to new orders', async () => {
  const w = await imageWorld(true);
  const item = await w.offering('a', 'Photo Seva', 'seva', 'yes');
  const slot = (await w.h.request('/v1/ticketing/slots', w.officer.a, { item, date: w.day(0), start: '08:00', end: '09:00', capacity: '20' })).json().slot.id;
  // The counter board shows the requirement before the hold is made, and the hold page before payment.
  const board = await w.h.request('/temple/counter', w.cashier.a);
  assert.match(board.text, /Photo Seva <span class="muted">seva<\/span> <span data-photo-required/);
  const before = await w.paid('a', slot);
  assert.equal(before.receipt.imageRequired, true);
  const holdPage = await w.h.request('/temple/counter/holds/' + before.hold.id, w.cashier.a);
  assert.match(holdPage.text, /data-photo-required-hold/);
  assert.match(holdPage.text, /data-image-state="missing"/);
  assert.match(holdPage.text, /data-print-blocked="image"/);
  await w.h.request('/v1/ticketing/items/setting', w.officer.a, { item, imageAttachmentRequired: 'no', reason: 'Photos no longer needed' });
  assert.equal((await w.h.request('/v1/ticketing/items/setting/decide', w.admin.a, { item, decision: 'approve', reason: 'Approved' })).status, 200);
  const after = await w.paid('a', slot);
  assert.equal(after.receipt.imageRequired, undefined);
  assert.equal(w.receiptOf(before.receipt.id)!.imageRequired, true);
  await w.verify();
  assert.equal((await w.print(w.cashier.a, before.receipt.id, 1)).json().error, 'receipt_image_required');
  assert.equal((await w.print(w.cashier.a, after.receipt.id, 2)).status, 201);
  // A disabled offering's receipt cannot take an image and shows no photo section.
  assert.equal((await w.attach(w.cashier.a, after.receipt.id, fixture)).json().error, 'image_not_required');
  assert.doesNotMatch((await w.h.request('/temple/counter/holds/' + after.hold.id, w.cashier.a)).text, /data-receipt-image/);
});

test('issuance: refused until an image is attached (order stays paid and resumable); gallery JPEG stripped of metadata; replay, replace, then locked at issuance; quota and idempotency kept', async () => {
  const w = await imageWorld();
  const item = await w.offering('a', 'Photo Darshan', 'darshan', 'yes');
  const slot = (await w.h.request('/v1/ticketing/slots', w.officer.a, { item, date: w.day(1), start: '10:00', end: '11:00', capacity: '20' })).json().slot.id;
  const { receipt, hold } = await w.paid('a', slot, 3);
  await w.verify();
  const refused = await w.print(w.cashier.a, receipt.id, 3, 'img-refused-1');
  assert.deepEqual([refused.status, refused.json().error], [409, 'receipt_image_required']);
  assert.equal(w.receiptOf(receipt.id)!.originalsPrinted ?? 0, 0);
  assert.equal([...w.h.printStore.ticketsById.values()].filter(t => t.receiptId === receipt.id).length, 0);
  // An upload that fails (invalid bytes) leaves the paid receipt untouched; the cashier retries with a valid image.
  assert.equal((await w.attach(w.cashier.a, receipt.id, Buffer.from('not an image'))).json().error, 'unsupported_image_type');
  const first = await w.attach(w.cashier.a, receipt.id, fixture);
  assert.equal(first.status, 201, first.text);
  assert.deepEqual([first.json().image.version, first.json().image.width, first.json().image.height, first.json().image.contentType], [1, 640, 480, 'image/jpeg']);
  // MongoDB (here the receipt record) holds only the object key and metadata; the bytes are in the private object store.
  const stored = w.receiptOf(receipt.id)!.image!;
  assert.match(stored.key, /^receipt-images\/v1\/[0-9a-f-]{36}\.jpg$/);
  assert.deepEqual(Object.keys(stored).sort(), ['attachedAt', 'attachedBy', 'contentType', 'height', 'key', 'sha256', 'size', 'version', 'width']);
  const object = w.h.imageObjects.objects.get(stored.key)!;
  assert.equal(object.body.length, stored.size);
  assert.doesNotMatch(object.body.toString('latin1'), /SYNTHETIC|Exif|TRAILING/);
  assert.equal(w.h.printStore.imageObjects.get(stored.key)!.state, 'referenced');
  // The same image again is a replay (no new version or object); a different image replaces it before issuance and the old object goes.
  const again = await w.attach(w.cashier.a, receipt.id, fixture);
  assert.deepEqual([again.status, again.json().replayed, again.json().image.version], [200, true, 1]);
  assert.equal(w.h.imageObjects.objects.size, 1);
  const replaced = await w.attach(w.cashier.a, receipt.id, png(320, 240, 9), 'image/png');
  assert.deepEqual([replaced.status, replaced.json().image.version, replaced.json().image.contentType], [201, 2, 'image/jpeg']);
  assert.equal(w.h.imageObjects.objects.has(stored.key), false);
  assert.equal(w.h.printStore.imageObjects.has(stored.key), false);
  const current = w.receiptOf(receipt.id)!.image!;
  assert.deepEqual([...w.h.imageObjects.objects.keys()], [current.key]);
  assert.doesNotMatch(w.h.imageObjects.objects.get(current.key)!.body.toString('latin1'), /tEXt|SYNTHETIC/);
  // Issuance: 2 now, replay of the same request key, 1 later; the image is locked after the first original.
  const printed = await w.print(w.cashier.a, receipt.id, 2, 'img-print-fixed');
  assert.equal(printed.status, 201, printed.text);
  assert.equal((await w.print(w.cashier.a, receipt.id, 2, 'img-print-fixed')).status, 200);
  const locked = await w.attach(w.cashier.a, receipt.id, fixture);
  assert.deepEqual([locked.status, locked.json().error], [409, 'receipt_image_locked']);
  assert.equal((await w.print(w.cashier.a, receipt.id, 1)).status, 201);
  assert.equal((await w.print(w.cashier.a, receipt.id, 1)).json().error, 'print_cap_reached');
  assert.equal(w.receiptOf(receipt.id)!.originalsPrinted, 3);
  const issue = (await w.events('ticketing.ticket.print')).filter(e => e.outcome === 'allowed' && e.record !== receipt.id && e.detail?.receiptId === receipt.id && !e.detail?.replay);
  assert.ok(issue.length === 2 && issue.every(e => e.detail?.imageVersion === 2));
  // The thermal/test-printer document of the originals carries no image.
  const job = printed.json().job.id;
  assert.doesNotMatch(w.h.testPrinter.latest(job)!.document, /<img|receipts\/[^"]+\/image/);
  const page = await w.h.request('/temple/counter/holds/' + hold.id, w.cashier.a);
  assert.match(page.text, /data-image-state="locked"/);
  assert.match(page.text, /data-a4-link/);
  assert.match(page.text, /Print receipt with photo \(A4\)/);
  // Audit: attach, replay and refusals are recorded with size, dimensions and a digest prefix, never image content.
  const attaches = await w.events('ticketing.receipt.image.attach');
  assert.deepEqual(attaches.filter(e => e.outcome === 'allowed').map(e => [e.detail?.imageVersion, !!e.detail?.replay]), [[1, false], [1, true], [2, false]]);
  assert.ok(attaches.filter(e => e.outcome === 'denied').map(e => e.reason).includes('receipt_image_locked'));
  const all = JSON.stringify(await w.h.events());
  assert.doesNotMatch(all, /\/9j\/|iVBORw0K|SYNTHETIC-GPS|SYNTHETIC-PNG/);
  // No binary value anywhere in the stored receipt records.
  const binary = (v: unknown): boolean => Buffer.isBuffer(v) || ArrayBuffer.isView(v) || (!!v && typeof v === 'object' && Object.values(v).some(binary));
  assert.equal([...w.h.bookingStore.receiptsById.values()].some(binary), false);
});

test('invalid images: missing, wrong type, type mismatch, corrupt, too large, too small are refused and audited without content', async () => {
  const w = await imageWorld();
  const item = await w.offering('a', 'Photo Seva', 'seva', 'yes');
  const slot = (await w.h.request('/v1/ticketing/slots', w.officer.a, { item, date: w.day(1), start: '12:00', end: '13:00', capacity: '20' })).json().slot.id;
  const { receipt } = await w.paid('a', slot, 1);
  const corrupt = Buffer.from(fixture); corrupt.fill(0x00, 200, 2000);
  const truncated = fixture.subarray(0, 1200);
  const progressive = readFileSync(new URL('./fixtures/receipt-photo-progressive.jpg', import.meta.url));
  const huge = Buffer.concat([fixture.subarray(0, fixture.length - 2), Buffer.alloc(5 * 1024 * 1024), Buffer.from([0xff, 0xd9])]);
  const cases: [string, Buffer, string, number, string][] = [
    ['missing', Buffer.alloc(0), 'image/jpeg', 400, 'image_missing'],
    ['text file', Buffer.from('hello'), 'text/plain', 415, 'unsupported_image_type'],
    ['gif type', Buffer.from('GIF89a'), 'image/gif', 415, 'unsupported_image_type'],
    ['declared PNG, JPEG bytes', fixture, 'image/png', 400, 'image_type_mismatch'],
    ['truncated JPEG', truncated, 'image/jpeg', 400, 'invalid_image'],
    ['corrupt JPEG', corrupt, 'image/jpeg', 400, 'invalid_image'],
    ['over 5 MB', huge, 'image/jpeg', 413, 'image_too_large'],
    ['8 x 8 PNG', png(8, 8), 'image/png', 400, 'image_dimensions'],
    ['progressive JPEG', progressive, 'image/jpeg', 415, 'unsupported_image_encoding'],
  ];
  for (const [label, body, type, status, error] of cases) {
    const r = await w.attach(w.cashier.a, receipt.id, body, type);
    assert.deepEqual([r.status, r.json().error], [status, error], label);
  }
  assert.equal(w.receiptOf(receipt.id)!.image, undefined);
  const denied = (await w.events('ticketing.receipt.image.attach')).filter(e => e.outcome === 'denied').map(e => e.reason);
  assert.deepEqual(denied, cases.map(c => c[4]));
  assert.doesNotMatch(JSON.stringify(await w.h.events()), /\/9j\/|hello|GIF89a/);
});

test('privacy: image and A4 only for authorized staff of the issuing temple; other temples and roles refused; reads audited; private headers', async () => {
  const w = await imageWorld();
  const item = await w.offering('a', 'Photo Darshan', 'darshan', 'yes');
  const slot = (await w.h.request('/v1/ticketing/slots', w.officer.a, { item, date: w.day(1), start: '14:00', end: '15:00', capacity: '20' })).json().slot.id;
  const { receipt } = await w.paid('a', slot, 2);
  // Another temple's cashier cannot attach, read or print; the executive officer (no ticket permissions) cannot read.
  assert.equal((await w.attach(w.cashier.b, receipt.id, fixture)).status, 403);
  assert.equal((await w.attach(w.officer.a, receipt.id, fixture)).status, 403);
  assert.equal((await w.attach(w.cashier.a, receipt.id, fixture)).status, 201);
  const image = '/v1/ticketing/receipts/' + receipt.id + '/image';
  for (const who of [w.cashier.b, w.officer.a, w.admin.b]) assert.equal((await w.h.raw(image, who)).status, 403);
  assert.equal((await w.h.raw(image, '')).status, 401);
  const read = await w.h.raw(image, w.cashier.a);
  assert.equal(read.status, 200);
  assert.deepEqual([read.headers['content-type'], read.headers['cache-control'], read.headers['x-content-type-options']], ['image/jpeg', 'no-store, private', 'nosniff']);
  assert.deepEqual([...read.body.subarray(0, 3)], [0xff, 0xd8, 0xff]);
  assert.equal((await w.h.raw(image, w.supervisor)).status, 200);
  assert.equal((await w.h.raw('/temple/receipts/' + receipt.id + '/a4', w.cashier.b)).status, 403);
  assert.equal((await w.h.raw('/v1/ticketing/receipts/not-an-id/image', w.cashier.a)).status, 403);
  const reads = await w.events('ticketing.receipt.image.read');
  assert.deepEqual(reads.map(e => e.outcome), ['denied', 'denied', 'denied', 'allowed', 'allowed', 'denied']);
  assert.ok(reads.filter(e => e.outcome === 'denied').slice(0, 3).every(e => e.reason === 'temple_scope_mismatch' || e.reason === 'permission_denied'));
});

test('A4 receipt with photo: after issuance only; receipt details, payment QR, photo and ticket numbers, no admission QR; an authorized reprint shows the copy in force', async () => {
  const w = await imageWorld();
  const item = await w.offering('a', 'Photo Seva', 'seva', 'yes');
  const slot = (await w.h.request('/v1/ticketing/slots', w.officer.a, { item, date: w.day(1), start: '16:00', end: '17:00', capacity: '20' })).json().slot.id;
  const { receipt } = await w.paid('a', slot, 2);
  const a4 = '/temple/receipts/' + receipt.id + '/a4';
  assert.equal((await w.h.raw(a4, w.cashier.a)).json().error, 'receipt_image_missing');
  await w.attach(w.cashier.a, receipt.id, fixture);
  assert.equal((await w.h.raw(a4, w.cashier.a)).json().error, 'tickets_not_issued');
  await w.verify();
  assert.equal((await w.print(w.cashier.a, receipt.id, 2)).status, 201);
  const page = await w.h.raw(a4, w.cashier.a);
  assert.equal(page.status, 200, page.text);
  assert.match(String(page.headers['content-security-policy']), /img-src 'self'/);
  assert.match(page.text, /Print receipt with photo \(A4\)/);
  assert.match(page.text, new RegExp(`data-a4-number>${receipt.number}<`));
  assert.match(page.text, new RegExp(`data-qr-content="${receipt.qr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
  assert.match(page.text, /<img src="\/v1\/ticketing\/receipts\/[^"]+\/image\?v=1"/);
  assert.doesNotMatch(page.text, /MPT1\./);
  assert.deepEqual([...page.text.matchAll(/data-a4-copy="(\d+)"/g)].map(m => m[1]), ['1', '1']);
  // Authorized reprint of ticket 2 (cashier requests, supervisor approves): the A4 receipt shows copy 2 in force; no new image is needed.
  const ticket = [...w.h.printStore.ticketsById.values()].find(t => t.receiptId === receipt.id && t.index === 2)!;
  const request = await w.h.request('/v1/ticketing/reprints', w.cashier.a, { ticket: ticket.id, reason: 'Ticket damaged at counter' });
  assert.equal(request.status, 201, request.text);
  assert.equal((await w.h.request('/v1/ticketing/reprints/decide', w.supervisor, { request: request.json().request.id, decision: 'approve', note: '' })).status, 200);
  assert.equal((await w.h.request('/v1/ticketing/reprints/print', w.cashier.a, { request: request.json().request.id, printer: 'syn-printer-01' })).status, 201);
  const after = await w.h.raw(a4, w.supervisor);
  assert.deepEqual([...after.text.matchAll(/data-a4-copy="(\d+)"/g)].map(m => m[1]), ['1', '2']);
  const views = (await w.events('ticketing.receipt.a4.view')).filter(e => e.outcome === 'allowed');
  assert.deepEqual(views.map(e => e.detail?.copies), [['1', '1'], ['1', '2']]);
});

test('object storage: a failed write leaves no reference and is retryable; concurrent and late (after issuance) attaches leave exactly the referenced object; a failed delete is swept later; the sweeper never deletes a referenced image', async () => {
  const w = await imageWorld();
  const store = w.h.imageObjects;
  const tracked = w.h.printStore.imageObjects;
  const item = await w.offering('a', 'Photo Seva', 'seva', 'yes');
  const slot = (await w.h.request('/v1/ticketing/slots', w.officer.a, { item, date: w.day(1), start: '18:00', end: '19:00', capacity: '20' })).json().slot.id;
  const { receipt } = await w.paid('a', slot, 2);
  // 1. Object storage refuses the write: 503, nothing referenced, nothing left behind; the paid receipt is unchanged and the retry works.
  store.failNext = op => op === 'put';
  const down = await w.attach(w.cashier.a, receipt.id, fixture);
  assert.deepEqual([down.status, down.json().error], [503, 'image_storage_unavailable']);
  store.failNext = undefined;
  assert.deepEqual([w.receiptOf(receipt.id)!.image, store.objects.size, tracked.size], [undefined, 0, 0]);
  assert.equal((await w.attach(w.cashier.a, receipt.id, fixture)).status, 201);
  // 2. Two different images at the same moment: one wins; the loser's object is removed; the reference points at a stored object.
  const both = await Promise.all([w.attach(w.cashier.a, receipt.id, png(300, 200, 1), 'image/png'), w.attach(w.cashier.a, receipt.id, png(300, 200, 2), 'image/png')]);
  assert.deepEqual(both.map(r => r.status).sort(), [201, 409]);
  const ref = w.receiptOf(receipt.id)!.image!;
  assert.deepEqual([[...store.objects.keys()], ref.version], [[ref.key], 2]);
  // 3. The replaced object cannot be deleted right now: it stays 'retired' (unreferenced) and the sweeper removes it later.
  store.failNext = op => op === 'delete';
  assert.equal((await w.attach(w.cashier.a, receipt.id, png(300, 200, 3), 'image/png')).status, 201);
  store.failNext = undefined;
  const latest = w.receiptOf(receipt.id)!.image!;
  assert.deepEqual([store.objects.size, tracked.get(ref.key)?.state, tracked.get(latest.key)?.state], [2, 'deleting', 'referenced']);
  // 4. An upload whose reference was never written (process stopped after the object write): pending, swept after the cutoff only.
  const orphan = 'receipt-images/v1/00000000-0000-4000-8000-000000000001.jpg';
  await w.h.printStore.trackImageObject({ key: orphan, institution: 'syn-temple-a', receiptId: receipt.id, state: 'pending', createdAt: w.h.clock().toISOString(), updatedAt: w.h.clock().toISOString() });
  await store.put(orphan, Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg');
  assert.deepEqual(await w.h.printing.sweepImageObjects(), { deleted: 1 });       // the stuck 'deleting' one; the fresh pending one is kept
  assert.ok(store.objects.has(orphan));
  w.h.advance(16 * 60_000);
  assert.deepEqual(await w.h.printing.sweepImageObjects(), { deleted: 1 });
  assert.deepEqual([...store.objects.keys()], [latest.key]);
  // The referenced object survives any sweep and any claim attempt.
  assert.equal(await w.h.printStore.claimImageObject(latest.key, ['pending', 'referenced', 'retired', 'deleting'], w.h.clock().toISOString()), false);
  assert.deepEqual(await w.h.printing.sweepImageObjects(0), { deleted: 0 });
  // 5. Issuance, then a late attach: refused as locked before anything is written; the issued receipt keeps its object.
  await w.verify();
  assert.equal((await w.print(w.cashier.a, receipt.id, 2)).status, 201);
  const late = await w.attach(w.cashier.a, receipt.id, png(300, 200, 4), 'image/png');
  assert.deepEqual([late.status, late.json().error], [409, 'receipt_image_locked']);
  assert.deepEqual([[...store.objects.keys()], [...tracked.keys()]], [[latest.key], [latest.key]]);
  // 6. Reads come from object storage; a missing object is reported, never served as something else.
  assert.equal((await w.h.raw('/v1/ticketing/receipts/' + receipt.id + '/image', w.cashier.a)).status, 200);
  store.failNext = op => op === 'get';
  assert.equal((await w.h.raw('/v1/ticketing/receipts/' + receipt.id + '/image', w.cashier.a)).json().error, 'image_storage_unavailable');
  store.failNext = undefined;
});

test('every A4 paper carries the Government of Karnataka heading', async () => {
  const { readFile } = await import('node:fs/promises');
  for (const f of ['../src/fund-view.ts', '../src/fund-extra-view.ts', '../src/receipt-a4-view.ts', '../src/reports-sheet.ts']) {
    const src = await readFile(new URL(f, import.meta.url), 'utf8');
    assert.ok(src.includes('stateHeader') || src.includes('/staff/art/karnataka-emblem'), f);
  }
  const { stateHeader } = await import('../src/state-header.ts');
  assert.match(stateHeader, /ಕರ್ನಾಟಕ[\s\S]*karnataka-emblem[\s\S]*ಸರ್ಕಾರ[\s\S]*ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು/);
});
