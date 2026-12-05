// Local MongoDB replica-set check for the receipt image feature's store rules (development only, synthetic data, throwaway database):
// catalogue setting compare-and-set and pending change; receipt image attach (version CAS, blob replace, locked at issuance, refunded);
// originals not claimable while a required image is missing; object round trip through private S3-compatible storage; no binary in MongoDB.
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/mongo-receipt-image-check.ts
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { MongoClient } from 'mongodb';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { processReceiptImage } from '../src/receipt-image-process.ts';
import type { ProcessedImage } from '../src/receipt-image-process.ts';
import { s3ConfigFromEnv, s3ObjectStore } from '../src/object-store.ts';
import { binaryFields } from './scan-binary.ts';
import { mongoPrinting } from '../src/printing-mongo.ts';
import { mongoTicketing } from '../src/ticketing-mongo.ts';
import type { CatalogueItem } from '../src/ticketing.ts';
import type { EvidenceInput } from '../src/evidence.ts';
import type { ReceiptImage } from '../src/bookings.ts';

if (process.env.MYPRAYER_ENVIRONMENT === 'production' || process.env.NODE_ENV === 'production') throw new Error('development only');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required');
const s3Config = s3ConfigFromEnv(process.env, true);
if (!s3Config) throw new Error('MYPRAYER_OBJECT_STORE_* required (local private S3-compatible storage)');
const client = new MongoClient(uri);
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const db = client.db('myprayer_image_check_' + Date.now());
const results: { name: string; ok: boolean; error?: string }[] = [];
const check = async (name: string, fn: () => Promise<void>) => {
  try { await fn(); results.push({ name, ok: true }); } catch (error) { results.push({ name, ok: false, error: String((error as Error).stack ?? error).slice(0, 600) }); }
};
try {
  const evidence = await mongoEvidence(db);
  const ev = (action: string, record: string): EvidenceInput => ({ actor: 'syn-check', action, outcome: 'allowed', record, correlation: randomUUID(), at: new Date(),
    policyVersion: 'check', institution: 'syn-temple-a' } as unknown as EvidenceInput);
  await db.collection('temple_registry').insertOne({ id: 'syn-temple-a', ticketing: { state: 'active', kinds: ['darshan', 'seva'] }, writeFence: 0 });
  const ticketing = await mongoTicketing(db, evidence);
  const printing = await mongoPrinting(db, evidence);

  await check('catalogue setting: version compare-and-set, pending set and cleared', async () => {
    const item: CatalogueItem = { id: randomUUID(), institution: 'syn-temple-a', kind: 'seva', name: 'Check Seva', source: 'local', review: { status: 'draft', history: [] },
      imageAttachmentRequired: false, settingsVersion: 0 };
    assert.equal(await ticketing.create(item, ev('ticketing.item.create', item.id)), 'saved');
    assert.equal(await ticketing.settings(item, { imageAttachmentRequired: true }, ev('ticketing.item.setting.propose', item.id), 'seva'), 'saved');
    assert.equal(await ticketing.settings(item, { imageAttachmentRequired: false }, ev('ticketing.item.setting.propose', item.id), 'seva'), 'conflict');   // stale version 0
    const v1 = (await ticketing.item(item.id))!;
    assert.deepEqual([v1.imageAttachmentRequired, v1.settingsVersion], [true, 1]);
    const pending = { imageAttachmentRequired: false, proposedBy: 'syn-officer', proposedAt: new Date().toISOString(), reason: 'Check' };
    assert.equal(await ticketing.settings(v1, { pendingSetting: pending }, ev('ticketing.item.setting.propose', item.id), 'seva'), 'saved');
    const v2 = (await ticketing.item(item.id))!;
    assert.deepEqual([v2.pendingSetting?.imageAttachmentRequired, v2.imageAttachmentRequired, v2.settingsVersion], [false, true, 2]);
    // Two decisions racing on the same version: exactly one is saved.
    const decided = await Promise.all([1, 2].map(() => ticketing.settings(v2, { pendingSetting: undefined, imageAttachmentRequired: false }, ev('ticketing.item.setting.decide', item.id), 'seva')));
    assert.deepEqual(decided.sort(), ['conflict', 'saved']);
    const v3 = (await ticketing.item(item.id))!;
    assert.deepEqual([v3.pendingSetting, v3.imageAttachmentRequired, v3.settingsVersion], [undefined, false, 3]);
    // A legacy item without settingsVersion matches version 0.
    const legacy = { id: randomUUID(), institution: 'syn-temple-a', kind: 'darshan', name: 'Legacy', source: 'local' } as CatalogueItem;
    await db.collection('ticketing_items').insertOne({ ...legacy });
    assert.equal(await ticketing.settings(legacy, { imageAttachmentRequired: true }, ev('ticketing.item.setting.propose', legacy.id), 'darshan'), 'saved');
  });

  const objects = s3ObjectStore(s3Config);
  await objects.ensureBucket();
  const processed = processReceiptImage(readFileSync(new URL('../test/fixtures/receipt-photo-exif.jpg', import.meta.url)), 'image/jpeg') as ProcessedImage;
  const at = () => new Date().toISOString();
  const meta = (key: string, version: number): ReceiptImage => ({ key, version, contentType: 'image/jpeg', size: processed.bytes.length, width: processed.width,
    height: processed.height, sha256: processed.sha256, attachedBy: 'syn-cashier', attachedAt: at() });
  const newKey = () => `receipt-images/v1/${randomUUID()}.jpg`;
  const upload = async (receiptId: string) => {
    const key = newKey();
    await printing.trackImageObject({ key, institution: 'syn-temple-a', receiptId, state: 'pending', createdAt: at(), updatedAt: at() });
    await objects.put(key, processed.bytes, 'image/jpeg');
    return key;
  };

  await check('receipt image on MongoDB + private S3: key-only reference; CAS; replaced object retired; referenced object cannot be claimed; locked after issuance', async () => {
    const receipts = db.collection('ticketing_receipts');
    const id = randomUUID();
    await receipts.insertOne({ id, institution: 'syn-temple-a', quantity: 2, imageRequired: true, number: 'R-CHECK-1' });
    assert.equal(await printing.transact(tx => tx.claimOriginals(id, 1)), null);
    const k1 = await upload(id);
    assert.deepEqual(await printing.transact(tx => tx.attachImage(id, 0, meta(k1, 1))), { result: 'saved' });
    // A second writer with the same expected version: refused; its pending tracking update is rolled back.
    const k2 = await upload(id);
    await assert.rejects(printing.transact(tx => tx.attachImage(id, 0, meta(k2, 1))), /receipt_image_changed_meanwhile/);
    assert.equal((await printing.imageObject(k2))!.state, 'pending');
    assert.equal(await printing.claimImageObject(k2, ['pending'], at()), true);
    await objects.delete(k2); await printing.forgetImageObject(k2);
    // Replace: k3 referenced, k1 retired; the referenced key cannot be claimed for deletion.
    const k3 = await upload(id);
    assert.deepEqual(await printing.transact(tx => tx.attachImage(id, 1, meta(k3, 2))), { result: 'saved', retired: k1 });
    assert.deepEqual([(await printing.imageObject(k1))!.state, (await printing.imageObject(k3))!.state], ['retired', 'referenced']);
    assert.equal(await printing.claimImageObject(k3, ['pending', 'referenced', 'retired', 'deleting'], at()), false);
    assert.equal(await printing.claimImageObject(k1, ['retired'], at()), true);
    await objects.delete(k1); await printing.forgetImageObject(k1);
    assert.deepEqual([await objects.exists(k1), await objects.exists(k3)], [false, true]);
    // Bytes round trip through object storage; the bucket refuses anonymous reads.
    assert.ok((await objects.get(k3))!.body.equals(processed.bytes));
    assert.equal(await objects.anonymousStatus(k3), 403);
    // Issuance locks the reference.
    assert.equal(await printing.transact(tx => tx.claimOriginals(id, 1)), 1);
    const k4 = await upload(id);
    assert.deepEqual(await printing.transact(tx => tx.attachImage(id, 2, meta(k4, 3))), { result: 'locked' });
    assert.equal((await printing.receipt(id))!.image!.key, k3);
    // A fresh pending upload is not sweepable before the cutoff; after it, it is (and nothing references it).
    assert.equal(await printing.claimImageObject(k4, ['pending'], at(), new Date(Date.now() - 60_000).toISOString()), false);
    assert.equal(await printing.claimImageObject(k4, ['pending'], at(), new Date(Date.now() + 1000).toISOString()), true);
    await objects.delete(k4); await printing.forgetImageObject(k4);
    await objects.delete(k3);   // throwaway bucket content
  });

  await check('receipt image: concurrent attaches on one version, exactly one wins, the reference points at a stored object', async () => {
    const id = randomUUID();
    await db.collection('ticketing_receipts').insertOne({ id, institution: 'syn-temple-a', quantity: 1, imageRequired: true });
    const keys = await Promise.all([1, 2, 3].map(() => upload(id)));
    const outcomes = await Promise.all(keys.map(key => printing.transact(tx => tx.attachImage(id, 0, meta(key, 1))).then(r => r.result).catch(e => 'refused:' + (e as Error).message)));
    assert.equal(outcomes.filter(o => o === 'saved').length, 1, JSON.stringify(outcomes));
    const ref = (await printing.receipt(id))!.image!.key;
    assert.ok(await objects.exists(ref));
    for (const key of keys) assert.equal((await printing.imageObject(key))!.state, key === ref ? 'referenced' : 'pending');
    for (const key of keys) await objects.delete(key);
  });

  await check('no binary values in any collection of the check database', async () => {
    const found = await binaryFields(db);
    assert.deepEqual(found, []);
  });
} finally {
  await db.dropDatabase();
  await client.close();
}
for (const r of results) console.log(JSON.stringify(r));
console.log(JSON.stringify({ passed: results.filter(r => r.ok).length, failed: results.filter(r => !r.ok).length }));
if (results.some(r => !r.ok)) process.exit(1);
