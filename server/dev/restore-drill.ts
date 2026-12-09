// SH-04 (pre-GCP batch 2): backup and restore drill on disposable synthetic data. Development only: every database this script touches is created
// by it under a `myprayer_drill_` name and dropped at the end; the backup file lives in a fresh temporary directory that is removed afterwards.
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/restore-drill.ts
// Steps (each timed): seed two temples through the real services (amenity points, paid vehicle-service bookings, a consented SMS, a cancellation,
// a refund, journal entries, evidence) → fingerprint every collection and its indexes → logical backup (canonical EJSON, one line per document,
// plus index definitions and a SHA-256 manifest) → drop the source database (the loss) → restore into a new database → verify:
//   - the manifest checks out and every collection's count and content hash match the source;
//   - every index (unique and partial ones included) is back, so request-key replays and temple-unique numbers still hold;
//   - the evidence chain verifies; the amenity journal balances and equals the source's trial balance; refunds payable still reconciles;
//   - the restored application works: a replayed request returns the original booking, a new booking takes the next number (none reused),
//     temple B's records are unchanged and temple A's services cannot see them;
//   - a tampered backup (one changed document) is detected by the manifest before it is restored.
// Prints the timings (backup, restore, verify: the restore time objective on this data size) and exits non-zero on any failure.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EJSON } from 'bson';
import { MongoClient } from 'mongodb';
import type { Db, Document } from 'mongodb';
import { verifyChain } from '../src/evidence.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { trialBalance } from '../src/hospitality-accounts.ts';
import { hospitalityCollections, mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { localRefundProvider } from '../src/refund-provider.ts';
import { localSmsProvider } from '../src/sanitation-simulators.ts';
import { fixtureTemples } from './registry.ts';
import { assignmentFor, temples } from './roster.ts';

if (process.env.MYPRAYER_ENVIRONMENT === 'production' || process.env.NODE_ENV === 'production') throw new Error('development only');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required (a local replica set)');
const client = new MongoClient(uri, { maxPoolSize: 20 });
await client.connect();
const hello = await client.db('admin').command({ hello: 1 });
assert.ok(hello.setName, 'MONGODB_URI must point at a replica set');
const stamp = Date.now();
const srcName = 'myprayer_drill_src_' + stamp, dstName = 'myprayer_drill_restored_' + stamp, badName = 'myprayer_drill_tampered_' + stamp;
const dir = mkdtempSync(join(tmpdir(), 'myprayer-drill-'));
const results: { step: string; ok: boolean; ms: number; detail?: unknown; error?: string }[] = [];
const step = async <T>(name: string, fn: () => Promise<T>) => {
  const started = Date.now();
  try { const detail = await fn(); results.push({ step: name, ok: true, ms: Date.now() - started, ...(detail !== undefined ? { detail } : {}) }); return detail; }
  catch (error) { results.push({ step: name, ok: false, ms: Date.now() - started, error: String((error as Error).stack ?? error).slice(0, 1200) }); throw error; }
};

// ---- Application wiring over one database (the same wiring as the Mongo checks: synthetic roster, local providers). ----
const [A, B] = temples;
const ministry = (role: string, jurisdiction?: string) => assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
const at = (role: string, place: typeof A | typeof B, station: string): Assignment => { const a = assignmentFor(role, place); return { ...a, id: a.id + '@' + station, station }; };
const people: Record<string, { personId: string; assignment: Assignment }> = {
  officerA: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', A) },
  approverA: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', A) },
  supervisorA: { personId: 'syn-amenity-supervisor', assignment: assignmentFor('module-supervisor', A) },
  parkingA: { personId: 'syn-parking-attendant', assignment: at('cashier', A, 'syn-parking-01') },
  accountantA: { personId: 'syn-accountant', assignment: assignmentFor('accountant', A) },
  officerB: { personId: 'syn-executive-officer', assignment: assignmentFor('executive-officer', B) },
  approverB: { personId: 'syn-appointed-administrator', assignment: assignmentFor('appointed-administrator', B) },
  supervisorB: { personId: 'syn-amenity-supervisor', assignment: assignmentFor('module-supervisor', B) },
  parkingB: { personId: 'syn-parking-attendant', assignment: at('cashier', B, 'syn-parking-01') },
  operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator') },
  approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
  approver2: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-2') },
};
const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) as never };
const grievanceKey = Buffer.alloc(32, 9);
async function app(db: Db) {
  const evidence = await mongoEvidence(db);
  const registryStore = await mongoRegistry(db, evidence);
  const store = await mongoHospitality(db, evidence);
  const services = makeHospitalityServices(store, access as never, { refunds: localRefundProvider(), ritualDelivery: localSmsProvider(), registry: registryStore, evidenceLog: evidence,
    workforce: mongoWorkforce(db), grievanceKey });
  return { evidence, store, services };
}

// ---- Fingerprints: per collection, the count and a hash of every document in canonical EJSON, in _id order; and the index definitions. ----
const canonical = (d: Document) => EJSON.stringify(d, { relaxed: false });
async function fingerprint(db: Db) {
  const out: Record<string, { count: number; sha256: string; indexes: string[] }> = {};
  for (const { name } of (await db.listCollections({}, { nameOnly: true }).toArray()).sort((a, b) => a.name.localeCompare(b.name))) {
    const docs = await db.collection(name).find({}).sort({ _id: 1 }).toArray();
    const h = createHash('sha256');
    for (const d of docs) h.update(canonical(d) + '\n');
    const indexes = (await db.collection(name).indexes()).map(i => JSON.stringify({ key: i.key, unique: !!i.unique, partial: i.partialFilterExpression ?? null })).sort();
    out[name] = { count: docs.length, sha256: h.digest('hex'), indexes };
  }
  return out;
}

// ---- Logical backup and restore. ----
type Manifest = { database: string; takenAt: string; mongo: string; collections: Record<string, { count: number; sha256: string; indexes: Document[] }>; fileSha256: string };
async function backup(db: Db, file: string) {
  const lines: string[] = [];
  const collections: Manifest['collections'] = {};
  for (const { name } of (await db.listCollections({}, { nameOnly: true }).toArray()).sort((a, b) => a.name.localeCompare(b.name))) {
    const docs = await db.collection(name).find({}).sort({ _id: 1 }).toArray();
    const h = createHash('sha256');
    for (const d of docs) { const line = canonical(d); h.update(line + '\n'); lines.push(JSON.stringify({ c: name }) + '\t' + line); }
    collections[name] = { count: docs.length, sha256: h.digest('hex'), indexes: (await db.collection(name).indexes()).filter(i => i.name !== '_id_') };
  }
  const body = lines.join('\n') + '\n';
  writeFileSync(file, body);
  const manifest: Manifest = { database: db.databaseName, takenAt: new Date().toISOString(), mongo: (await client.db('admin').command({ buildInfo: 1 })).version, collections,
    fileSha256: createHash('sha256').update(body).digest('hex') };
  writeFileSync(file + '.manifest.json', JSON.stringify(manifest, null, 1));
  return { bytes: body.length, documents: lines.length, collections: Object.keys(collections).length };
}
// Restores only a backup whose file hash and per-collection hashes match its manifest; otherwise refuses before writing anything.
async function restore(file: string, db: Db) {
  const manifest = JSON.parse(readFileSync(file + '.manifest.json', 'utf8')) as Manifest;
  const body = readFileSync(file, 'utf8');
  if (createHash('sha256').update(body).digest('hex') !== manifest.fileSha256) throw new Error('backup_file_hash_mismatch');
  const byCollection = new Map<string, Document[]>();
  const hashes = new Map<string, ReturnType<typeof createHash>>();
  for (const raw of body.split('\n').filter(Boolean)) {
    const tab = raw.indexOf('\t');
    const { c } = JSON.parse(raw.slice(0, tab)) as { c: string };
    const line = raw.slice(tab + 1);
    (hashes.get(c) ?? hashes.set(c, createHash('sha256')).get(c)!).update(line + '\n');
    (byCollection.get(c) ?? byCollection.set(c, []).get(c)!).push(EJSON.parse(line, { relaxed: false }) as Document);
  }
  for (const [name, m] of Object.entries(manifest.collections)) {
    const got = m.count ? hashes.get(name)?.digest('hex') : createHash('sha256').digest('hex');
    if ((byCollection.get(name)?.length ?? 0) !== m.count || got !== m.sha256) throw new Error('backup_collection_mismatch:' + name);
  }
  for (const [name, m] of Object.entries(manifest.collections)) {
    await db.createCollection(name);
    for (const i of m.indexes) {
      const { key, name: indexName, v: _v, ns: _ns, ...rest } = i as Document & { key: Document; name: string };
      await db.collection(name).createIndex(key, { ...rest, name: indexName });
    }
    const docs = byCollection.get(name) ?? [];
    for (let k = 0; k < docs.length; k += 1000) await db.collection(name).insertMany(docs.slice(k, k + 1000), { ordered: true });
  }
  return { collections: Object.keys(manifest.collections).length, documents: [...byCollection.values()].reduce((t, d) => t + d.length, 0) };
}

let ok = true;
try {
  // ---- 1. Seed the source on two temples through the real services. ----
  const src = client.db(srcName);
  const byPerson = new Map<string, Assignment[]>();
  for (const p of Object.values(people)) byPerson.set(p.personId, [...(byPerson.get(p.personId) ?? []), p.assignment]);
  await src.collection('staff_accounts').insertMany([...byPerson].map(([personId, assignments]) => ({ id: personId, personId, enabled: true, synthetic: true, assignments })));
  await src.collection('temple_registry').insertMany(fixtureTemples(new Date().toISOString()).map(t => ({ ...t })));
  const before = await step('seed two temples through the services (synthetic)', async () => {
    const { services } = await app(src);
    const ops = services.amenityOps;
    for (const [t, approver] of [[A, 'approver1'], [B, 'approver1']] as const) {
      const change = await services.accommodation.core.proposeModule('operator', { temple: t.institution, module: 'amenities', state: 'active', reason: 'Synthetic module change' });
      await services.accommodation.core.decideModule(approver, { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
    }
    const today = istDay(new Date());
    const made: Record<string, { service: string; bookings: { id: string; number: string; requestKey: string }[] }> = {};
    for (const [w, t] of [['A', A], ['B', B]] as const) {
      const p = (await services.amenities.registerPoint('officer' + w, { requestKey: 'drill-point-' + w + '-0001', name: 'Synthetic parking desk', location: 'East gate', station: 'syn-parking-01',
        opens: '00:00', closes: '23:59', reason: 'Synthetic registration', code: 'VS-' + w, kind: 'vehicle' })).point;
      await services.amenities.setStatus('supervisor' + w, { point: p.id, status: 'open', reason: 'Synthetic opening' });
      const sv = (await ops.services.proposeService('officer' + w, { point: p.id, requestKey: 'drill-svc-' + w + '-0001', code: 'VP-' + w, name: 'Vahana pooja', description: 'Blessing', vehicleClasses: 'car',
        durationMinutes: 20, dailyCapacity: 50, amount: '101', reason: 'Synthetic' })).service;
      await ops.services.decideService('approver' + w, { service: sv.id, decision: 'approve', note: 'Synthetic approval' });
      made[w] = { service: sv.id, bookings: [] };
      for (let i = 0; i < 6; i++) {
        const requestKey = `drill-book-${w}-${String(i).padStart(4, '0')}`;
        const b = (await ops.services.book('parking' + w, { service: sv.id, requestKey, day: today, vehicleClass: 'car', plate: `KA0${i}DR${w}${1000 + i}`, devoteeName: 'Drill Devotee ' + i,
          payment: { mode: 'cash' }, ...(i === 0 ? { phone: '98000000' + String(10 + i), noticeConsent: true } : {}) })).booking;
        made[w].bookings.push({ id: b.id, number: b.number, requestKey });
      }
    }
    await ops.services.cancel('parkingA', { booking: made.A.bookings[0].id, reason: 'Devotee could not come' });
    await ops.refunds.pay('accountantA', { booking: made.A.bookings[0].id, via: 'cash' });
    await ops.services.cancel('parkingA', { booking: made.A.bookings[1].id, reason: 'Devotee could not come' });   // refund left due
    return made;
  }) as Record<string, { service: string; bookings: { id: string; number: string; requestKey: string }[] }>;
  const srcPrint = await fingerprint(src);
  const srcApp = await app(src);
  const srcJournal = trialBalance(await srcApp.store.find('amenityJournal', { institution: A.institution }, 10000));
  const srcLedger = await srcApp.services.amenityOps.refunds.ledger(A.institution);
  const srcChain = verifyChain(await srcApp.evidence.all());
  assert.equal(srcChain.ok, true);

  // ---- 2. Backup, 3. loss, 4. restore into a new database. ----
  const file = join(dir, 'backup.ejsonl');
  await step('logical backup with manifest', () => backup(src, file));
  await step('loss: drop the source database', async () => { await src.dropDatabase(); return { dropped: srcName }; });
  const dst = client.db(dstName);
  await step('restore into a new database (manifest verified first)', () => restore(file, dst));

  // ---- 5. Verify. ----
  await step('every collection: same count, same content hash, same indexes', async () => {
    const got = await fingerprint(dst);
    assert.deepEqual(Object.keys(got), Object.keys(srcPrint));
    for (const [name, f] of Object.entries(srcPrint)) assert.deepEqual(got[name], f, name);
    return { collections: Object.keys(got).length, documents: Object.values(got).reduce((t, f) => t + f.count, 0) };
  });
  const restored = await app(dst);
  await step('evidence chain verifies on the restored database', async () => {
    const events = await restored.evidence.all();
    const chain = verifyChain(events);
    assert.equal(chain.ok, true);
    return { events: events.length };
  });
  await step('journal balanced and equal to the source; refunds payable reconciles', async () => {
    const tb = trialBalance(await restored.store.find('amenityJournal', { institution: A.institution }, 10000));
    assert.equal(tb.balanced, true);
    assert.deepEqual(tb, srcJournal);
    const ledger = await restored.services.amenityOps.refunds.ledger(A.institution);
    assert.deepEqual([ledger.payableMinor, ledger.reconciled, ledger.open.length], [srcLedger.payableMinor, srcLedger.reconciled, srcLedger.open.length]);
    return { payableMinor: ledger.payableMinor };
  });
  await step('restored application: replay returns the original, a new booking takes the next number, temple B unchanged', async () => {
    const ops = restored.services.amenityOps, today = istDay(new Date());
    const first = before.A.bookings[2];
    const replay = await ops.services.book('parkingA', { service: before.A.service, requestKey: first.requestKey, day: today, vehicleClass: 'car', plate: 'KA02DRA1002', devoteeName: 'Drill Devotee 2',
      payment: { mode: 'cash' } });
    assert.deepEqual([replay.replayed, replay.booking.id], [true, first.id]);
    const fresh = (await ops.services.book('parkingA', { service: before.A.service, requestKey: 'drill-book-A-after', day: today, vehicleClass: 'car', plate: 'KA09DRA9999', devoteeName: 'After restore',
      payment: { mode: 'cash' } })).booking;
    const numbers = before.A.bookings.map(b => b.number);
    assert.ok(!numbers.includes(fresh.number), 'no number reused');
    const seq = (s: string) => Number(s.split('/').at(-1));
    assert.equal(seq(fresh.number), Math.max(...numbers.map(seq)) + 1, 'numbering continues');
    const bCount = await dst.collection(hospitalityCollections.amenityServiceBookings).countDocuments({ institution: B.institution });
    assert.equal(bCount, before.B.bookings.length);
    await assert.rejects(ops.services.cancel('parkingA', { booking: before.B.bookings[0].id, reason: 'Cross-temple attempt' }));
    // The unsubscribe link from before the loss still works after the restore (same key, same records).
    const [notice] = await dst.collection(hospitalityCollections.ritualNotifications).find({ module: 'amenities' }).toArray();
    const token = decodeURIComponent(String(notice.body).split('/unsubscribe#')[1]);
    assert.equal((await restored.services.notices.unsubscribe(token)).withdrawn, true);
    return { newNumber: fresh.number };
  });
  await step('tampered backup is refused before anything is written', async () => {
    const body = readFileSync(file, 'utf8').split('\n');
    const i = body.findIndex(l => l.includes('"amountMinor"'));
    body[i] = body[i].replace(/"amountMinor":\{"\$numberInt":"(\d+)"\}/, (_m, v) => `"amountMinor":{"$numberInt":"${Number(v) + 100}"}`);
    writeFileSync(file, body.join('\n'));
    await assert.rejects(restore(file, client.db(badName)), /backup_file_hash_mismatch/);
    // Even with a forged file hash, the per-collection hash catches it.
    const manifest = JSON.parse(readFileSync(file + '.manifest.json', 'utf8')) as Manifest;
    manifest.fileSha256 = createHash('sha256').update(body.join('\n')).digest('hex');
    writeFileSync(file + '.manifest.json', JSON.stringify(manifest));
    await assert.rejects(restore(file, client.db(badName)), /backup_collection_mismatch/);
    assert.equal((await client.db(badName).listCollections().toArray()).length, 0, 'nothing written');
    return { refused: 2 };
  });
} catch {
  ok = false;
} finally {
  for (const name of [srcName, dstName, badName]) await client.db(name).dropDatabase().catch(() => undefined);
  rmSync(dir, { recursive: true, force: true });
  await client.close();
}
const total = (names: string[]) => results.filter(r => names.some(n => r.step.startsWith(n))).reduce((t, r) => t + r.ms, 0);
console.log(JSON.stringify({ mongo: hello.setName, results, timings: { backupMs: total(['logical backup']), restoreMs: total(['restore into']),
  verifyMs: total(['every collection', 'evidence chain', 'journal balanced', 'restored application']) } }, null, 1));
if (!ok || results.some(r => !r.ok)) process.exit(1);
