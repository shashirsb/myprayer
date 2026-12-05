// Local infrastructure smoke test for MongoDB Atlas Search ($search) and Vector Search ($vectorSearch) on the local
// mongodb/mongodb-atlas-local image (mongod + mongot). Synthetic documents and fixed 4-dimension test vectors; a scratch collection in
// its own database, recreated on every run. Development only; refuses anything but a loopback or Compose-service host.
//   MONGODB_URI='mongodb://mongo:27017/?directConnection=true' node dev/search-smoke.ts
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';

const uri = process.env.MONGODB_URI ?? '';
const hosts = uri.startsWith('mongodb://') ? uri.slice(10).replace(/^[^@/]*@/, '').split(/[/?]/)[0].split(',') : [];
if (!hosts.length || hosts.some(h => !/^(localhost|127\.0\.0\.1|[a-z][a-z0-9-]{0,62})(:\d+)?$/.test(h))) throw new Error('search smoke refused: MONGODB_URI must be a local mongodb:// URI');
if (process.env.MYPRAYER_ENVIRONMENT === 'production' || process.env.NODE_ENV === 'production') throw new Error('development only');

const docs = [
  { _id: 'syn-offering-1', title: 'Morning abhisheka for the deity', body: 'Synthetic offering: milk and water abhisheka at sunrise', vector: [1, 0, 0, 0] },
  { _id: 'syn-offering-2', title: 'Evening lamp offering', body: 'Synthetic offering: deepa aarti with lamps after sunset', vector: [0, 1, 0, 0] },
  { _id: 'syn-offering-3', title: 'Festival annadana meal', body: 'Synthetic offering: community meal served on festival days', vector: [0, 0, 1, 0] },
  { _id: 'syn-offering-4', title: 'Special archana with flowers', body: 'Synthetic offering: archana with flowers and name recitation', vector: [0.9, 0.1, 0, 0] },
];
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
const deadline = Number(process.env.SEARCH_SMOKE_TIMEOUT_MS ?? 180000);

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15000 });
await client.connect();
const result: Record<string, unknown> = {};
try {
  const build = await client.db('admin').command({ buildInfo: 1 });
  result.mongoVersion = build.version;
  result.modules = build.modules;
  const db = client.db('myprayer_local_search_smoke');
  await db.collection('offerings').drop().catch(() => undefined);
  const col = db.collection<{ _id: string; title: string; body: string; vector: number[] }>('offerings');
  await col.insertMany(docs);
  await col.createSearchIndex({ name: 'text', definition: { mappings: { dynamic: false, fields: { title: { type: 'string' }, body: { type: 'string' } } } } });
  await col.createSearchIndex({ name: 'vectors', type: 'vectorSearch', definition: { fields: [{ type: 'vector', path: 'vector', numDimensions: 4, similarity: 'cosine' }] } });
  const started = Date.now();
  // Index builds are asynchronous: wait until both report queryable, then until the queries see all four documents.
  for (;;) {
    const indexes = await col.listSearchIndexes().toArray() as { name: string; status?: string; queryable?: boolean }[];
    if (indexes.length === 2 && indexes.every(i => i.queryable === true)) break;
    if (Date.now() - started > deadline) throw new Error('search indexes not queryable: ' + JSON.stringify(indexes.map(i => ({ name: i.name, status: i.status, queryable: i.queryable }))));
    await wait(1000);
  }
  result.indexesQueryableAfterMs = Date.now() - started;
  let text: { _id: string; score: number }[] = [], vector: { _id: string; score: number }[] = [];
  for (;;) {
    text = await col.aggregate<{ _id: string; score: number }>([
      { $search: { index: 'text', text: { query: 'abhisheka', path: ['title', 'body'] } } },
      { $project: { _id: 1, score: { $meta: 'searchScore' } } }]).toArray();
    vector = await col.aggregate<{ _id: string; score: number }>([
      { $vectorSearch: { index: 'vectors', path: 'vector', queryVector: [1, 0, 0, 0], numCandidates: 10, limit: 3 } },
      { $project: { _id: 1, score: { $meta: 'vectorSearchScore' } } }]).toArray();
    if (text.length >= 1 && vector.length === 3) break;
    if (Date.now() - started > deadline) break;
    await wait(1000);
  }
  // Full-text: only the abhisheka document matches the word.
  assert.deepEqual(text.map(d => d._id), ['syn-offering-1'], '$search returned ' + JSON.stringify(text));
  // Vector: [1,0,0,0] is identical to offering 1 (cosine 1), close to offering 4, orthogonal to the others.
  assert.deepEqual(vector.slice(0, 2).map(d => d._id), ['syn-offering-1', 'syn-offering-4'], '$vectorSearch returned ' + JSON.stringify(vector));
  assert.ok(vector[0].score > vector[1].score && vector[1].score > vector[2].score, 'vector scores not descending');
  result.search = { ok: true, top: text[0]._id, score: Number(text[0].score.toFixed(4)) };
  result.vectorSearch = { ok: true, order: vector.map(d => d._id), scores: vector.map(d => Number(d.score.toFixed(4))) };
  result.ok = true;
} catch (error) {
  result.ok = false;
  result.error = String(error instanceof Error ? error.message : error).slice(0, 600);
  process.exitCode = 1;
} finally {
  await client.close();
  console.log(JSON.stringify({ event: 'search_smoke', ...result }));
}
