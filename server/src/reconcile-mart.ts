// Operator/CI check: compares the Mongo evidence chain with the ClickHouse mart (deduplicated). Prints counts only.
//   node src/reconcile-mart.ts            -> exit 0 only when every event is in the mart with the same hash
//   node src/reconcile-mart.ts --replay   -> first marks all events pending again (duplicate-delivery test), then exits
import { MongoClient } from 'mongodb';
import { readMart } from './clickhouse.ts';
import { mongoEvidence } from './evidence-mongo.ts';
import { reconcileMart } from './evidence.ts';

const need = (name: string) => { const v = process.env[name]; if (!v) { console.error('Missing ' + name); process.exit(2); } return v; };
const client = new MongoClient(need('MONGODB_URI'), { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  if (process.argv.includes('--replay')) {
    const n = (await client.db(need('MONGODB_DB')).collection('staff_evidence').updateMany({}, { $set: { 'outbox.status': 'pending' } })).modifiedCount;
    console.log(JSON.stringify({ replayMarked: n }));
  } else {
    const events = await (await mongoEvidence(client.db(need('MONGODB_DB')))).all();
    const rows = await readMart(need('CLICKHOUSE_URL'), need('CLICKHOUSE_USER'), process.env.CLICKHOUSE_PASSWORD ?? '', process.env.CLICKHOUSE_ALLOW_INSECURE_HTTP === 'development-only');
    const report = reconcileMart(events, rows);
    console.log(JSON.stringify({ events: events.length, martRows: rows.length, missing: report.missing.length, altered: report.altered.length, consistent: report.consistent }));
    process.exitCode = report.consistent && rows.length === events.length ? 0 : 1;
  }
} catch { console.error('reconcile_failed'); process.exitCode = 2; } finally { await client.close(); }
