// Burst-write stress for the MongoDB evidence chain and outbox (local replica set, synthetic data only).
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/evidence-stress.ts [rounds] [concurrency] [perRound] [processes]
// With processes > 1, that many separate Node processes (like several server instances) write to ONE shared chain at the same time.
// Each round fires `perRound` appends with up to `concurrency` in flight, mixing plain appends (refusals are evidenced this way) with
// appends inside transactions that also write a business document (the way every allowed ticketing action is evidenced), over two
// temples. Afterwards it verifies: every call succeeded, the chain verifies end to end (seq 1..N, previous hashes, content hashes),
// event IDs are unique, each event has exactly one pending outbox row, and every committed business document has exactly one event
// (and vice versa: no evidence for a rolled-back write). Prints one JSON line per round plus a summary; exits 1 on any failure.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { verifyChain } from '../src/evidence.ts';
import type { EvidenceInput } from '../src/evidence.ts';
import { transactionRunner } from '../src/registry-mongo.ts';

const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required (a local replica set)');
const [rounds, concurrency, perRound, processes] = [Number(process.argv[2] ?? 5), Number(process.argv[3] ?? 64), Number(process.argv[4] ?? 400), Number(process.argv[5] ?? 1)];
const child = !!process.env.STRESS_DB;
const client = new MongoClient(uri, { maxPoolSize: Math.max(100, concurrency * 2) });
await client.connect();
const dbName = process.env.STRESS_DB ?? 'myprayer_evidence_stress_' + Date.now();
const db = client.db(dbName);
const evidence = await mongoEvidence(db);
const transaction = transactionRunner(db);
const business = db.collection<{ id: string; institution: string }>('stress_business');
const temples = ['syn-temple-a', 'syn-temple-b'];
const input = (i: number, kind: 'plain' | 'tx', id: string): EvidenceInput => ({
  actor: 'syn-stress-' + (i % 7), action: kind === 'tx' ? 'synthetic.stress.write' : 'synthetic.stress.refusal', outcome: kind === 'tx' ? 'allowed' : 'denied',
  reason: kind === 'tx' ? undefined : 'synthetic_refusal', institution: temples[i % 2], record: id, policyVersion: 'syn-stress-1', at: new Date(),
});

const failures: string[] = [];
const summary = { rounds, concurrency, perRound, processes, calls: 0, failed: 0, maxMs: 0, totalMs: 0 };
const latencies: number[] = [];
if (processes > 1 && !child) {
  // Parent: the children write; the parent only verifies the shared chain afterwards.
  const self = fileURLToPath(import.meta.url);
  const results = await Promise.all(Array.from({ length: processes }, (_, p) => new Promise<{ calls: number; failed: number; maxMs: number; totalMs: number; failures: string[]; latencies: number[] }>((resolve, reject) =>
    execFile(process.execPath, [self, String(rounds), String(concurrency), String(perRound)], { env: { ...process.env, STRESS_DB: dbName, STRESS_PROCESS: String(p) }, maxBuffer: 1 << 24 },
      (error, stdout) => { const last = stdout.trim().split('\n').at(-1)!; try { resolve(JSON.parse(last).child); } catch { reject(error ?? new Error(stdout)); } }))));
  for (const r of results) { summary.calls += r.calls; summary.failed += r.failed; summary.maxMs = Math.max(summary.maxMs, r.maxMs); summary.totalMs = Math.max(summary.totalMs, r.totalMs); failures.push(...r.failures); latencies.push(...r.latencies); }
}
for (let round = 1; round <= (processes > 1 && !child ? 0 : rounds); round++) {
  let next = 0, failed = 0, maxMs = 0;
  const started = Date.now();
  const worker = async () => {
    for (let i = next++; i < perRound; i = next++) {
      const id = randomUUID(), kind = i % 3 === 0 ? 'plain' : 'tx';
      const t0 = Date.now();
      try {
        if (kind === 'plain') await evidence.append(input(i, kind, id));
        else await transaction(async session => {
          await business.insertOne({ id, institution: temples[i % 2] }, { session });
          await evidence.append(input(i, kind, id), session);
        });
      } catch (error) { failed++; failures.push(`round ${round} #${i} ${kind}: ${(error as Error).constructor.name} ${(error as Error).message}`.slice(0, 200)); }
      maxMs = Math.max(maxMs, Date.now() - t0); latencies.push(Date.now() - t0);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  const ms = Date.now() - started;
  summary.calls += perRound; summary.failed += failed; summary.maxMs = Math.max(summary.maxMs, maxMs); summary.totalMs += ms;
  if (!child) console.log(JSON.stringify({ round, calls: perRound, failed, ms, maxCallMs: maxMs, perSecond: Math.round(perRound / (ms / 1000)) }));
}
if (child) {
  console.log(JSON.stringify({ child: { ...summary, failures, latencies } }));
  await client.close();
  process.exit(0);
}

// Integrity after all rounds.
const events = await evidence.all();
const chain = verifyChain(events);
const ids = new Set(events.map(e => e.id));
const outbox = await db.collection('staff_evidence').aggregate([{ $group: { _id: '$outbox.status', n: { $sum: 1 } } }]).toArray();
const committed = await business.find({}).toArray();
const txEvents = events.filter(e => e.action === 'synthetic.stress.write');
const committedIds = new Set(committed.map(d => d.id));
const orphanEvidence = txEvents.filter(e => !committedIds.has(e.record!)).length;
const missingEvidence = committed.filter(d => txEvents.filter(e => e.record === d.id).length !== 1).length;
const perTemple = Object.fromEntries(temples.map(t => [t, events.filter(e => e.institution === t).length]));
const integrity = {
  events: events.length, expected: summary.calls - summary.failed, chain, uniqueIds: ids.size === events.length,
  outbox: Object.fromEntries(outbox.map(o => [o._id, o.n])), committedWrites: committed.length, orphanEvidence, missingEvidence, perTemple,
};
const ok = summary.failed === 0 && chain.ok && integrity.uniqueIds && events.length === integrity.expected && orphanEvidence === 0 && missingEvidence === 0
  && integrity.outbox.pending === events.length && !integrity.outbox.sent;
console.log(JSON.stringify({ mongo: (await db.admin().command({ buildInfo: 1 })).version, summary: { ...summary, perSecond: Math.round(summary.calls / (summary.totalMs / 1000)) }, latencyMs: (() => { const l = [...latencies].sort((a, b) => a - b), q = (p: number) => l[Math.min(l.length - 1, Math.floor(p * l.length))]; return { p50: q(0.5), p95: q(0.95), p99: q(0.99), max: l.at(-1) }; })(), policy: (await import('../src/evidence-mongo.ts')).contention, integrity, ok }));
if (failures.length) console.log(JSON.stringify({ firstFailures: failures.slice(0, 5), distinct: [...new Set(failures.map(f => f.replace(/^round \d+ #\d+ /, '')))] }));
await db.dropDatabase();
await client.close();
process.exit(ok ? 0 : 1);
