// Real-ClickHouse acceptance for the reporting mart (synthetic data, local services only). Exercises the production code paths in
// src/clickhouse.ts (martDdl, clickhouseSink, readMart with FINAL) against a live server, fed from the real MongoDB outbox:
//   1. a burst of synthetic evidence over two temples in a scratch MongoDB database (mixed allowed and refused outcomes)
//   2. the contract DDL in a scratch ClickHouse database
//   3. delivery through clickhouseSink with an outage (3 failed requests: forwarder stops, events stay pending) and a lost
//      acknowledgement (the INSERT lands, the response is lost: rows are sent again)
//   4. FINAL reads: event IDs equal MongoDB's exactly; raw rows show the re-sent duplicates the engine collapses
//   5. a full replay (all outbox rows pending again): FINAL still equals MongoDB; after OPTIMIZE ... FINAL the stored rows equal it too
//   6. temple-scoped totals (count by institution, action, outcome) from ClickHouse FINAL equal MongoDB's, and martTotals agrees
// Usage (see deploy/wave2/clickhouse-lineage-local.sh for the container wrapper):
//   CLICKHOUSE_URL=http://127.0.0.1:8123 CLICKHOUSE_USER=ci CLICKHOUSE_PASSWORD=… MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' \
//     node dev/clickhouse-lineage-check.ts
import assert from 'node:assert/strict';
import { MongoClient } from 'mongodb';
import { clickhouseSink, martDdl, readMart } from '../src/clickhouse.ts';
import { forwardOutbox, reconcileMart } from '../src/evidence.ts';
import type { MartRow } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { martTotals } from '../src/lineage.ts';

const env = (k: string) => { const v = process.env[k]; if (v === undefined) throw new Error(k + ' required'); return v; };
const [chUrl, chUser, chPassword, mongoUri] = [env('CLICKHOUSE_URL'), env('CLICKHOUSE_USER'), process.env.CLICKHOUSE_PASSWORD ?? '', env('MONGODB_URI')];
const host = new URL(chUrl).hostname;
if (!['127.0.0.1', 'localhost'].includes(host)) throw new Error('local ClickHouse only (127.0.0.1 or localhost)');
const stamp = Date.now();
const chDb = 'myprayer_lineage_check_' + stamp;
const auth = 'Basic ' + Buffer.from(chUser + ':' + chPassword).toString('base64');
const sql = async (query: string, database?: string) => {
  const url = new URL(chUrl); url.searchParams.set('query', query); if (database) url.searchParams.set('database', database);
  const r = await fetch(url, { method: 'POST', headers: { authorization: auth } });
  const text = await r.text();
  if (!r.ok) throw new Error(`clickhouse ${r.status}: ${text.slice(0, 300)}`);
  return text;
};
const rowsOf = (text: string) => text.split('\n').filter(Boolean).map(l => JSON.parse(l));
const endpoint = (() => { const u = new URL(chUrl); u.searchParams.set('database', chDb); return u.toString(); })();
const results: { step: string; ok: boolean; detail?: unknown }[] = [];
const step = async (name: string, run: () => Promise<unknown>) => {
  try { results.push({ step: name, ok: true, detail: await run() }); }
  catch (error) { results.push({ step: name, ok: false, detail: String((error as Error).stack ?? error).slice(0, 600) }); throw error; }
};

const client = new MongoClient(mongoUri);
await client.connect();
const db = client.db('myprayer_lineage_ch_' + stamp);
try {
  const evidence = await mongoEvidence(db);
  const temples = ['syn-temple-a', 'syn-temple-b'];
  const version = (await sql('SELECT version()')).trim();
  await step('synthetic burst into the MongoDB evidence chain', async () => {
    await Promise.all(Array.from({ length: 240 }, (_, i) => evidence.append({
      actor: 'syn-ch-' + (i % 5), action: ['ticketing.hold.create', 'payment.callback', 'ticketing.admission.redeem', 'refund.decide'][i % 4],
      outcome: i % 5 === 0 ? 'denied' : 'allowed', reason: i % 5 === 0 ? 'synthetic_refusal' : undefined, institution: temples[i % 2],
      record: 'syn-record-' + i, policyVersion: 'syn-ch-1', at: new Date(Date.UTC(2026, 11, 4, 4, 0, i % 60)),
    })));
    return { events: (await evidence.all()).length };
  });
  await step('contract DDL in a scratch ClickHouse database', async () => {
    await sql('CREATE DATABASE ' + chDb);
    await sql(martDdl, chDb);
    // Background merges on this scratch table are stopped until the explicit merge step: ReplacingMergeTree collapses duplicates
    // whenever parts merge, so a raw count taken after a merge could no longer show the re-sent rows (first Mac run, 2026-12-05).
    await sql('SYSTEM STOP MERGES ' + chDb + '.myprayer_audit_events');
    return { version, mergesStopped: true, engine: rowsOf(await sql(`SELECT engine, sorting_key FROM system.tables WHERE database = '${chDb}' AND name = 'myprayer_audit_events' FORMAT JSONEachRow`))[0] };
  });
  // Delivery through the production sink with an injected outage and a lost acknowledgement (the request is really sent).
  let calls = 0;
  const lostAck: string[] = [];   // event ids stored by the INSERT whose response was lost; they must be re-sent
  const flakyFetch: typeof fetch = async (input, init) => {
    calls++;
    if (calls >= 3 && calls <= 5) throw new TypeError('fetch failed (injected outage)');
    const response = await fetch(input, init);
    if (calls === 7) {
      if (!response.ok) throw new Error('the request chosen for the lost acknowledgement was rejected: ' + response.status);
      lostAck.push(...String(init?.body ?? '').split('\n').filter(Boolean).map(line => String(JSON.parse(line).event_id)));
      throw new TypeError('fetch failed (injected: response lost after the INSERT)');
    }
    return response;
  };
  const sink = clickhouseSink(endpoint, chUser, chPassword, flakyFetch, true);
  const drain = async () => { for (;;) { const r = await forwardOutbox(evidence, sink, 40); if (!r.sent || r.failed) return r; } };
  const pending = () => db.collection('staff_evidence').countDocuments({ 'outbox.status': 'pending' });
  await step('outage stops the forwarder with events left pending; later runs resume', async () => {
    const first = await drain();
    assert.ok(first.failed && await pending() > 0);
    const left = await pending();
    for (let run = 0; run < 10 && await pending(); run++) await drain();
    assert.equal(await pending(), 0);
    return { firstError: first.error, pendingAfterOutage: left, requests: calls };
  });
  const events = await evidence.all();
  const finalRows = () => readMart(endpoint, chUser, chPassword, true);
  const rawCount = async () => Number((await sql('SELECT count() FROM myprayer_audit_events', chDb)).trim());
  await step('FINAL read equals MongoDB event for event; the lost acknowledgement left raw duplicates', async () => {
    const final = await finalRows();
    const check = reconcileMart(events, final);
    assert.deepEqual([check.missing, check.duplicates, check.altered, final.length], [[], 0, [], events.length]);
    assert.deepEqual(final.map(r => String(r.event_id)).sort(), events.map(e => e.id).sort());
    const raw = await rawCount();
    // The retry really inserted again: exactly the rows of the request whose acknowledgement was lost are stored twice (merges are
    // stopped, so nothing has collapsed them yet), and no other event is duplicated.
    const twice = rowsOf(await sql('SELECT event_id, count() AS n FROM myprayer_audit_events GROUP BY event_id HAVING n > 1 ORDER BY event_id FORMAT JSONEachRow', chDb));
    assert.ok(lostAck.length > 0, 'a request lost its acknowledgement');
    assert.deepEqual(twice.map(r => String(r.event_id)), [...lostAck].sort(), 'the re-sent rows are stored twice until merged (raw ' + raw + ', events ' + events.length + ')');
    assert.ok(twice.every(r => Number(r.n) === 2), 'each re-sent row is stored exactly twice');
    assert.equal(raw, events.length + lostAck.length);
    return { events: events.length, finalRows: final.length, rawRows: raw, resentStoredTwice: lostAck.length };
  });
  await step('full replay: FINAL still equals MongoDB; OPTIMIZE FINAL merges the stored rows down to one per event', async () => {
    await db.collection('staff_evidence').updateMany({}, { $set: { 'outbox.status': 'pending' } });
    const good = clickhouseSink(endpoint, chUser, chPassword, fetch, true);
    for (;;) { const r = await forwardOutbox(evidence, good, 100); if (!r.sent) break; }
    const rawBefore = await rawCount();
    const final = await finalRows();
    assert.equal(reconcileMart(events, final).consistent, true);
    assert.equal(final.length, events.length);
    assert.ok(rawBefore > events.length, 'the full replay is stored again until merged');
    await sql('SYSTEM START MERGES ' + chDb + '.myprayer_audit_events');
    await sql('OPTIMIZE TABLE myprayer_audit_events FINAL', chDb);
    const rawAfter = await rawCount();
    assert.equal(rawAfter, events.length);
    return { rawBeforeMerge: rawBefore, rawAfterMerge: rawAfter };
  });
  await step('temple-scoped totals: ClickHouse FINAL counts by institution, action and outcome equal MongoDB', async () => {
    const ch = rowsOf(await sql('SELECT institution, action, outcome, count() AS n FROM myprayer_audit_events FINAL GROUP BY institution, action, outcome ORDER BY institution, action, outcome FORMAT JSONEachRow', chDb))
      .map(r => `${r.institution}|${r.action}|${r.outcome}|${r.n}`);
    const mongo = (await db.collection('staff_evidence').aggregate([{ $group: { _id: { i: '$institution', a: '$action', o: '$outcome' }, n: { $sum: 1 } } }]).toArray())
      .map(r => `${r._id.i}|${r._id.a}|${r._id.o}|${r.n}`).sort();
    assert.deepEqual(ch, mongo);
    const full = rowsOf(await sql('SELECT event_id, seq, hash, institution, action, outcome FROM myprayer_audit_events FINAL FORMAT JSONEachRow', chDb)) as MartRow[];
    for (const t of temples) assert.equal(martTotals(events, full, t).matches, true, t);
    return { groups: ch.length, perTemple: Object.fromEntries(temples.map(t => [t, events.filter(e => e.institution === t).length])) };
  });
} finally {
  await sql('DROP DATABASE IF EXISTS ' + chDb).catch(() => undefined);
  await db.dropDatabase().catch(() => undefined);
  await client.close();
  console.log(JSON.stringify({ clickhouse: chUrl, results }, null, 1));
}
if (results.some(r => !r.ok)) process.exit(1);
