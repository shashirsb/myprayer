// Operator check: verifies the stored evidence chain end to end and prints its head. Prints counts only, never event contents.
import { MongoClient } from 'mongodb';
import { mongoEvidence } from './evidence-mongo.ts';
import { verifyChain } from './evidence.ts';

const uri = process.env.MONGODB_URI; const name = process.env.MONGODB_DB;
if (!uri || !name) { console.error('Missing MONGODB_URI or MONGODB_DB'); process.exit(2); }
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const log = await mongoEvidence(client.db(name));
  const events = await log.all();
  const chain = verifyChain(events);
  const pending = (await log.pending(100000)).length;
  const indexes = (await client.db(name).collection('staff_evidence').indexes()).map(i => (i.name ?? '') + (i.unique ? ':unique' : ''));
  console.log(JSON.stringify({ events: events.length, chainOk: chain.ok, head: events.at(-1)?.hash ?? null, outboxPending: pending, indexes }));
  process.exitCode = chain.ok ? 0 : 1;
} catch { console.error('verify_evidence_failed'); process.exitCode = 2; } finally { await client.close(); }
