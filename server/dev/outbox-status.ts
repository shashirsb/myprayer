// Local operator view of the audit outbox forwarder: pending count, oldest pending age, last success, failures, lease holder, health.
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' MONGODB_DB=myprayer node dev/outbox-status.ts
// Reads the database only (aggregates; no event content). Health assumes a mart is configured (the server reports not_configured itself).
import { MongoClient } from 'mongodb';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { makeForwarder } from '../src/outbox-forwarder.ts';
import { mongoForwarderState } from '../src/outbox-forwarder-mongo.ts';

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required');
const client = new MongoClient(uri);
await client.connect();
try {
  const db = client.db(process.env.MONGODB_DB ?? 'myprayer');
  const status = await makeForwarder({ source: await mongoEvidence(db), store: await mongoForwarderState(db), sink: { async write() { throw new Error('read only'); } } }).status();
  console.log(JSON.stringify(status, null, 1));
  process.exitCode = status.health === 'failing' || status.health === 'stalled' ? 2 : 0;
} finally { await client.close(); }
