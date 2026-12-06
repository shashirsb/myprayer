// After a local run: where receipt image bytes are (object storage only) and whether every reference resolves. Development only.
//   MONGODB_URI=... MONGODB_DB=... MYPRAYER_OBJECT_STORE_*=... node dev/receipt-image-storage-report.ts
import { MongoClient } from 'mongodb';
import { s3ConfigFromEnv, s3ObjectStore } from '../src/object-store.ts';
import { binaryFields } from './scan-binary.ts';

const client = new MongoClient(process.env.MONGODB_URI!);
await client.connect();
const db = client.db(process.env.MONGODB_DB!);
const objects = s3ObjectStore(s3ConfigFromEnv(process.env, true)!);
const receipts = await db.collection('ticketing_receipts').find({ image: { $exists: true } }, { projection: { _id: 0, id: 1, image: 1 } }).toArray();
const tracked = await db.collection('ticketing_receipt_image_objects').find({}, { projection: { _id: 0 } }).toArray();
const references = [];
for (const r of receipts) {
  const stored = await objects.get(r.image.key);
  references.push({ receipt: r.id.slice(0, 8), key: r.image.key, version: r.image.version, metadataFields: Object.keys(r.image).sort().join(','),
    size: r.image.size, objectBytes: stored?.body.length ?? null, matches: !!stored && stored.body.length === r.image.size, anonymous: await objects.anonymousStatus(r.image.key) });
}
const states = tracked.reduce((m, t) => ({ ...m, [t.state]: (m[t.state] ?? 0) + 1 }), {} as Record<string, number>);
const collections = (await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name);
console.log(JSON.stringify({ database: db.databaseName, receiptsWithImage: receipts.length, references, trackedObjectStates: states,
  brokenReferences: references.filter(r => !r.matches).length, imageLikeCollections: collections.filter(c => /image|photo|blob/i.test(c)).sort(),
  binaryFields: await binaryFields(db) }, null, 1));
await client.close();
