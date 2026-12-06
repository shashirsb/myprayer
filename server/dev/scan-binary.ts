// Lists every binary (BSON binData) value stored in a database: collection, field path and count. Used to verify that no image bytes
// are kept in MongoDB. Development only.
//   MONGODB_URI=... MONGODB_DB=myprayer_local_ui2 node dev/scan-binary.ts
import { Binary, MongoClient } from 'mongodb';
import type { Db } from 'mongodb';

export async function binaryFields(db: Db) {
  const found = new Map<string, number>();
  const walk = (collection: string, value: unknown, path: string) => {
    if (value instanceof Binary || Buffer.isBuffer(value) || value instanceof Uint8Array) { const k = collection + ' ' + path; found.set(k, (found.get(k) ?? 0) + 1); return; }
    if (Array.isArray(value)) { value.forEach(v => walk(collection, v, path + '[]')); return; }
    if (value && typeof value === 'object' && !(value instanceof Date) && value.constructor?.name !== 'ObjectId' && value.constructor?.name !== 'Decimal128') {
      for (const [k, v] of Object.entries(value)) walk(collection, v, path ? path + '.' + k : k);
    }
  };
  for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
    for await (const doc of db.collection(name).find({}, { promoteBuffers: false })) walk(name, doc, '');
  }
  return [...found.entries()].map(([field, count]) => ({ field, count })).sort((a, b) => a.field.localeCompare(b.field));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const client = new MongoClient(process.env.MONGODB_URI!);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB!);
  const result = await binaryFields(db);
  const collections = (await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name).sort();
  console.log(JSON.stringify({ database: db.databaseName, collections: collections.length, imageCollections: collections.filter(c => /image|photo/.test(c)), binaryFields: result }, null, 1));
  await client.close();
}
