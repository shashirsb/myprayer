// SH-04 (pre-GCP batch 3): schema-migration rehearsal on disposable synthetic data. Development only: it creates a `myprayer_migr_*` database
// and a detached git worktree of the earlier release, and removes the database at the end.
//   MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/migration-rehearsal.ts [--from acf192e]
// Phases, each run as its own process against the same database:
//   1. seed (earlier release's code): two temples, amenity points, services and paid bookings, a stores request, receipt and issue, an
//      approved account map, hospitality journal entries and one export that failed at the destination (left for a retry), evidence.
//   2. upgrade (this checkout): open the database the way the server starts (store constructors build indexes; registry migration and
//      backfill), twice. Every document written by the earlier release is unchanged; every earlier index is still there; new indexes and
//      collections exist; the second start changes nothing.
//   3. exercise (this checkout): new features act on earlier records (QC, transfer and count on an earlier stores lot; cancel and refund of an
//      earlier booking), the earlier failed export is retried under its key and a new export follows, and no journal entry reaches the
//      destination twice; the evidence chain verifies across both releases; temple B is unchanged.
//   4. rollback read (earlier release's code): the earlier code still opens the upgraded database, reads the stores, amenities and accounts
//      views, and verifies the evidence chain. What it reports about records it does not understand is listed.
// Prints the results as JSON and exits non-zero on any failure.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { EJSON } from 'bson';
import { MongoClient } from 'mongodb';
import type { Db, Document } from 'mongodb';

if (process.env.MYPRAYER_ENVIRONMENT === 'production' || process.env.NODE_ENV === 'production') throw new Error('development only');
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI required (a local replica set)');
const phase = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'drive';
const here = resolve(import.meta.dirname, '..');

// ---------------- Phase code: imports the release under REHEARSAL_ROOT (its server folder). ----------------
async function load(root: string) {
  const m = async (p: string) => import(pathToFileURL(join(root, p)).href);
  const [evidence, registry, hosp, services, roster, fixtures, refund, sms, settlement, evidenceCore] = await Promise.all([
    m('src/evidence-mongo.ts'), m('src/registry-mongo.ts'), m('src/hospitality-mongo.ts'), m('src/hospitality-services.ts'), m('dev/roster.ts'), m('dev/registry.ts'),
    m('src/refund-provider.ts'), m('src/sanitation-simulators.ts'), m('src/settlement.ts'), m('src/evidence.ts')]);
  return { mongoEvidence: evidence.mongoEvidence, mongoRegistry: registry.mongoRegistry, mongoHospitality: hosp.mongoHospitality, mongoWorkforce: hosp.mongoWorkforce,
    makeHospitalityServices: services.makeHospitalityServices, assignmentFor: roster.assignmentFor, temples: roster.temples, fixtureTemples: fixtures.fixtureTemples,
    localRefundProvider: refund.localRefundProvider, localSmsProvider: sms.localSmsProvider, istDay: settlement.istDay, verifyChain: evidenceCore.verifyChain };
}
// Destination that records every batch it accepts in the rehearsal database (so phases in different processes can count sends); `fail` makes
// it refuse sends with a transient error.
function destination(db: Db, fail = false) {
  return { name: 'local-sandbox' as const, async send(batch: { key: string; entries: { sourceKey: string }[] }) {
    if (fail) return { ok: false as const, error: 'synthetic_destination_outage' };
    const log = db.collection('rehearsal_destination_log');
    const earlier = await log.findOne({ key: batch.key });
    if (!earlier) await log.insertOne({ key: batch.key, sourceKeys: batch.entries.map(e => e.sourceKey), at: new Date().toISOString() });
    return { ok: true as const, ref: 'SBX-' + createHash('sha256').update(batch.key).digest('hex').slice(0, 10) };
  } };
}
async function app(root: string, db: Db, failDestination = false) {
  const L = await load(root);
  const [A, B] = L.temples;
  const ministry = (role: string, jurisdiction?: string) => L.assignmentFor(role, { institution: 'syn-state', ...(jurisdiction ? { jurisdiction } : {}) });
  const at = (role: string, place: unknown, station: string) => { const a = L.assignmentFor(role, place); return { ...a, id: a.id + '@' + station, station }; };
  const people: Record<string, { personId: string; assignment: unknown }> = {
    operator: { personId: 'syn-registry-operator', assignment: ministry('registry-operator') },
    approver1: { personId: 'syn-registry-approver', assignment: ministry('registry-approver', 'syn-dist-1') },
    officerA: { personId: 'syn-executive-officer', assignment: L.assignmentFor('executive-officer', A) },
    approverA: { personId: 'syn-appointed-administrator', assignment: L.assignmentFor('appointed-administrator', A) },
    supervisorA: { personId: 'syn-amenity-supervisor', assignment: L.assignmentFor('module-supervisor', A) },
    parkingA: { personId: 'syn-parking-attendant', assignment: at('cashier', A, 'syn-parking-01') },
    accountantA: { personId: 'syn-accountant', assignment: L.assignmentFor('accountant', A) },
    financeA: { personId: 'syn-finance-approver', assignment: L.assignmentFor('finance-approver', A) },
    kitchenA: { personId: 'syn-kitchen-lead', assignment: L.assignmentFor('kitchen-lead', A) },
    keeperA: { personId: 'syn-asset-custodian', assignment: L.assignmentFor('asset-custodian', A) },
    keeper2A: { personId: 'syn-asset-custodian-2', assignment: L.assignmentFor('asset-custodian', A) },
    officerB: { personId: 'syn-executive-officer', assignment: L.assignmentFor('executive-officer', B) },
    approverB: { personId: 'syn-appointed-administrator', assignment: L.assignmentFor('appointed-administrator', B) },
    supervisorB: { personId: 'syn-amenity-supervisor', assignment: L.assignmentFor('module-supervisor', B) },
    parkingB: { personId: 'syn-parking-attendant', assignment: at('cashier', B, 'syn-parking-01') },
    keeperB: { personId: 'syn-asset-custodian-b', assignment: L.assignmentFor('asset-custodian', B) },
  };
  const access = { activeActor: async (session: string) => ({ ...people[session], synthetic: true }) };
  const evidence = await L.mongoEvidence(db);
  const registryStore = await L.mongoRegistry(db, evidence);
  const store = await L.mongoHospitality(db, evidence);
  const services = L.makeHospitalityServices(store, access, { refunds: L.localRefundProvider(), ritualDelivery: L.localSmsProvider(), registry: registryStore, evidenceLog: evidence,
    workforce: L.mongoWorkforce(db), grievanceKey: Buffer.alloc(32, 9), destination: destination(db, failDestination) });
  return { L, A, B, people, evidence, registryStore, store, services };
}
const accounts = { cashOnHand: 'SYN-1100', settlementReceivable: 'SYN-1300', bank: 'SYN-1200', accommodationIncome: 'SYN-4100', prasadaIncome: 'SYN-4200',
  refundsPayable: 'SYN-2100', gatewayFees: 'SYN-5100', suspense: 'SYN-2900' };

async function seed(root: string, db: Db) {
  const { L, A, B, people, services, store } = await app(root, db, true);
  const byPerson = new Map<string, unknown[]>();
  for (const p of Object.values(people)) byPerson.set(p.personId, [...(byPerson.get(p.personId) ?? []), p.assignment]);
  await db.collection('staff_accounts').insertMany([...byPerson].map(([personId, assignments]) => ({ id: personId, personId, enabled: true, synthetic: true, assignments })));
  await db.collection('temple_registry').insertMany(L.fixtureTemples(new Date().toISOString()).map((t: Document) => ({ ...t })));
  const core = services.accommodation.core, ops = services.amenityOps;
  for (const t of [A, B]) for (const module of ['amenities', 'prasada']) {
    const change = await core.proposeModule('operator', { temple: t.institution, module, state: 'active', reason: 'Synthetic module change' });
    await core.decideModule('approver1', { change: change.id, decision: 'approve', reason: 'Synthetic approval' });
  }
  const today = L.istDay(new Date());
  const made: Record<string, unknown> = {};
  for (const [w, t] of [['A', A], ['B', B]] as const) {
    const p = (await services.amenities.registerPoint('officer' + w, { requestKey: 'migr-point-' + w + '-0001', name: 'Synthetic parking desk', location: 'East gate', station: 'syn-parking-01',
      opens: '00:00', closes: '23:59', reason: 'Synthetic registration', code: 'VS-' + w, kind: 'vehicle' })).point;
    await services.amenities.setStatus('supervisor' + w, { point: p.id, status: 'open', reason: 'Synthetic opening' });
    const sv = (await ops.services.proposeService('officer' + w, { point: p.id, requestKey: 'migr-svc-' + w + '-0001', code: 'VP-' + w, name: 'Vahana pooja', description: 'Blessing', vehicleClasses: 'car',
      durationMinutes: 20, dailyCapacity: 50, amount: '101', reason: 'Synthetic' })).service;
    await ops.services.decideService('approver' + w, { service: sv.id, decision: 'approve', note: 'Synthetic approval' });
    const bookings = [];
    for (let i = 0; i < 4; i++) bookings.push((await ops.services.book('parking' + w, { service: sv.id, requestKey: `migr-book-${w}-${String(i).padStart(4, '0')}`, day: today, vehicleClass: 'car',
      plate: `KA0${i}MG${w}${1000 + i}`, devoteeName: 'Rehearsal Devotee ' + i, payment: { mode: 'cash' } })).booking.id);
    made[w] = { service: sv.id, bookings };
  }
  // Stores (temple A): ingredient, request, independent approval, receipt by supplier lot, issue to the kitchen.
  const ingredient = (await services.kitchen.createIngredient('kitchenA', { code: 'GHEE', name: 'Ghee', unit: 'ml' })).id;
  const request = (await services.stores.createRequest('kitchenA', { requestKey: 'migr-pr-000001', ingredient, quantity: 3000, purpose: 'Rehearsal request', requiredBy: today })).request;
  await services.stores.decideRequest('approverA', { request: request.id, decision: 'approve', reason: 'Synthetic approval' });
  const receipt = (await services.stores.receive('keeperA', { request: request.id, requestKey: 'migr-grn-000001', supplier: 'Synthetic Dairy', supplierRef: 'INV-MIGR-1', supplierLot: 'GH-MIGR-1',
    receivedQty: 3000, acceptedQty: 3000, rejectedQty: 0 })).receipt;
  await services.stores.issue('keeperA', { storesLot: receipt.storesLotId, quantity: 500, requestKey: 'migr-iss-000001' });
  // Accounts (temple A): an approved map; legacy-shaped hospitality journal entries (through the earlier store layer); an export that failed.
  const map = await services.accounts.proposeMap('accountantA', { accounts, destination: 'local-sandbox', reason: 'Synthetic chart for sandbox' });
  await services.accounts.decideMap('financeA', { map: map.id, decision: 'approve', reason: 'Sandbox chart approved' });
  const now = new Date().toISOString();
  await store.transact(async (tx: { insert(kind: string, doc: Document): Promise<unknown> }) => {
    for (let i = 0; i < 3; i++) await tx.insert('journal', { id: crypto.randomUUID(), institution: A.institution, jurisdiction: A.jurisdiction, sourceKey: 'migr-payment|' + i, kind: 'payment',
      module: 'shared', businessDay: today, postedAt: now, postedBy: 'syn-accountant', lines: [{ account: 'SYN-1100', debitMinor: 10_100, creditMinor: 0 }, { account: 'SYN-4100', debitMinor: 0, creditMinor: 10_100 }],
      totalMinor: 10_100, refs: { rehearsal: String(i) }, memo: 'Rehearsal entry', mapVersion: 'pilot', synthetic: true });
  });
  await services.accounts.exportEntries('accountantA', { requestKey: 'migr-exp-000001' }).catch((e: Error) => { if (!/export_failed|destination/.test(e.message)) throw e; });
  const exports = await store.find('exports', { institution: A.institution }, 10);
  assert.deepEqual(exports.map((e: { status: string }) => e.status), ['failed']);
  return { made, lot: receipt.storesLotId, ingredient, failedExport: exports[0].id };
}

async function upgrade(root: string, db: Db) {
  // The server's start-up path for these stores: constructors (indexes), registry migration and backfill.
  const { registryStore } = await app(root, db);
  const migrated = await registryStore.migrate();
  const backfilled = await registryStore.backfill();
  return { registryMigrated: migrated.length, registryBackfilled: backfilled.length };
}

async function exercise(root: string, db: Db, seeded: { made: Record<string, { bookings: string[] }>; lot: string }) {
  const { L, A, B, services, store, evidence } = await app(root, db);
  const out: Record<string, unknown> = {};
  // Stores: new M07-02 operations on a lot written by the earlier release.
  await services.storesOps.qualityCheck('kitchenA', { storesLot: seeded.lot, result: 'passed', note: 'Rehearsal check', requestKey: 'migr-qc-000001' });
  const trf = (await services.storesOps.dispatchTransfer('keeperA', { storesLot: seeded.lot, from: 'main', to: 'annex', quantity: 300, requestKey: 'migr-trf-000001' })).movement;
  await services.storesOps.receiveTransfer('keeper2A', { movement: trf.id });
  const cnt = (await services.storesOps.count('keeper2A', { storesLot: seeded.lot, location: 'annex', counted: 290, reason: 'Rehearsal count', requestKey: 'migr-cnt-000001' })).movement;
  await services.storesOps.decideCount('approverA', { movement: cnt.id, decision: 'approve', reason: 'Rehearsal approval' });
  const recon = (await services.stores.overview('keeperA')).recon.find((r: { lot: { id: string } }) => r.lot.id === seeded.lot);
  assert.equal(recon.ok, true, JSON.stringify(recon.checks));
  out.storesLot = { onHand: recon.onHand, ok: recon.ok };
  // Amenities: a batch-2 cancellation refund on a booking made by the earlier release.
  const booking = seeded.made.A.bookings[0];
  await services.amenityOps.services.cancel('parkingA', { booking, reason: 'Devotee could not come' });
  await services.amenityOps.refunds.pay('accountantA', { booking, via: 'cash' });
  const ledger = await services.amenityOps.refunds.ledger(A.institution);
  assert.equal(ledger.reconciled, true);
  // Accounts: retry the earlier failed export under its key, then a new export; no entry may reach the destination twice.
  const retried = await services.accounts.exportEntries('accountantA', { requestKey: 'migr-exp-000001' });
  assert.equal(retried.export.status, 'sent');
  const again = await services.accounts.exportEntries('accountantA', { requestKey: 'migr-exp-000002' }).then((r: { export: { entryIds: string[] } }) => r.export.entryIds.length, (e: Error) => e.message);
  const sent = (await db.collection('rehearsal_destination_log').find({}).toArray()).flatMap(d => d.sourceKeys as string[]);
  const twice = sent.filter((k, i) => sent.indexOf(k) !== i);
  out.exports = { retriedEntries: retried.export.entryIds.length, nextExport: again, sentSourceKeys: sent.length, sentTwice: twice };
  assert.deepEqual(twice, [], 'a journal entry reached the destination twice');
  const unexported = (await store.find('journal', { institution: A.institution }, 1000)).filter((e: { exportId?: string }) => !e.exportId).length;
  assert.equal(unexported, 0, 'retried entries carry their export');
  // Evidence chain across both releases; temple B untouched by temple A's work.
  const chain = L.verifyChain(await evidence.all());
  assert.equal(chain.ok, true, JSON.stringify(chain));
  const bBookings = await store.find('amenityServiceBookings', { institution: B.institution }, 100);
  out.templeB = { bookings: bBookings.length, cancelled: bBookings.filter((b: { status: string }) => b.status === 'cancelled').length };
  assert.deepEqual(out.templeB, { bookings: 4, cancelled: 0 });
  assert.equal((await store.find('amenityServiceBookings', { institution: A.institution }, 100)).filter((b: { status: string }) => b.status === 'cancelled').length, 1);
  out.evidenceEvents = (await evidence.all()).length;
  return out;
}

async function rollbackRead(root: string, db: Db, seeded: { lot: string }) {
  const { L, A, services, evidence } = await app(root, db);
  const out: Record<string, unknown> = {};
  const stores = await services.stores.overview('keeperA');
  const lot = stores.recon.find((r: { lot: { id: string } }) => r.lot.id === seeded.lot);
  out.storesLotAsSeenByEarlierCode = { onHand: lot.onHand, ok: lot.ok, failedChecks: Object.entries(lot.checks).filter(([, v]) => !v).map(([k]) => k) };
  const acc = await services.accounts.overview('accountantA');
  out.accountsAsSeenByEarlierCode = { exports: acc.exports.length, unexported: acc.unexported };
  await services.amenityOps.overview('supervisorA');
  out.amenityOverviewReadable = true;
  out.evidenceChain = L.verifyChain(await evidence.all()).ok;
  assert.equal(out.evidenceChain, true);
  return out;
}

// ---------------- Fingerprints (driver). ----------------
const canonical = (d: Document) => EJSON.stringify(d, { relaxed: false });
async function fingerprint(db: Db) {
  const out: Record<string, { docs: Map<string, string>; indexes: string[] }> = {};
  for (const { name } of await db.listCollections({}, { nameOnly: true }).toArray()) {
    if (name === 'rehearsal_destination_log') continue;
    const docs = new Map<string, string>();
    for (const d of await db.collection(name).find({}).toArray()) docs.set(canonical({ _id: d._id }), createHash('sha256').update(canonical(d)).digest('hex'));
    out[name] = { docs, indexes: (await db.collection(name).indexes()).map(i => JSON.stringify({ key: i.key, unique: !!i.unique, partial: i.partialFilterExpression ?? null })).sort() };
  }
  return out;
}

async function runPhase(name: string, root: string, dbName: string, extra: Record<string, unknown> = {}) {
  const r = spawnSync(process.execPath, [join(here, 'dev', 'migration-rehearsal.ts'), name], { env: { ...process.env, REHEARSAL_ROOT: root, REHEARSAL_DB: dbName,
    REHEARSAL_INPUT: JSON.stringify(extra) }, encoding: 'utf8', timeout: 300_000 });
  const last = (r.stdout ?? '').trim().split('\n').pop() ?? '';
  try { const parsed = JSON.parse(last); if (parsed.error) throw new Error(parsed.error); return parsed.result; }
  catch (e) { throw new Error(`${name} failed (exit ${r.status}): ${(e as Error).message}\n${(r.stderr ?? '').slice(-1500)}`); }
}

const client = new MongoClient(uri, { maxPoolSize: 20 });
await client.connect();
if (phase !== 'drive') {
  const db = client.db(process.env.REHEARSAL_DB!);
  const root = process.env.REHEARSAL_ROOT!, input = JSON.parse(process.env.REHEARSAL_INPUT ?? '{}');
  try {
    const result = phase === 'seed' ? await seed(root, db) : phase === 'upgrade' ? await upgrade(root, db) : phase === 'exercise' ? await exercise(root, db, input) : await rollbackRead(root, db, input);
    console.log(JSON.stringify({ result }));
  } catch (error) { console.log(JSON.stringify({ error: String((error as Error).stack ?? error).slice(0, 1500) })); process.exitCode = 1; }
  await client.close();
} else {
  const from = process.argv.includes('--from') ? process.argv[process.argv.indexOf('--from') + 1] : 'acf192e';
  const repo = resolve(here, '..');
  const head = execFileSync('git', ['-C', repo, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  const oldTree = '/tmp/myprayer-rehearsal-' + from;
  if (!existsSync(oldTree)) execFileSync('git', ['-C', repo, 'worktree', 'add', '--detach', oldTree, from], { stdio: 'ignore' });
  const oldRoot = join(oldTree, 'server');
  if (!existsSync(join(oldRoot, 'node_modules'))) symlinkSync(join(here, 'node_modules'), join(oldRoot, 'node_modules'));
  const dbName = 'myprayer_migr_' + Date.now();
  const db = client.db(dbName);
  const steps: { step: string; ok: boolean; ms: number; detail?: unknown; error?: string }[] = [];
  const step = async <T>(name: string, fn: () => Promise<T>) => {
    const started = Date.now();
    try { const detail = await fn(); steps.push({ step: name, ok: true, ms: Date.now() - started, ...(detail !== undefined ? { detail } : {}) }); return detail; }
    catch (error) { steps.push({ step: name, ok: false, ms: Date.now() - started, error: String((error as Error).message ?? error).slice(0, 1500) }); throw error; }
  };
  const mongo = (await client.db('admin').command({ buildInfo: 1 })).version;
  try {
    const seeded = await step(`seed with the earlier release (${from})`, () => runPhase('seed', oldRoot, dbName)) as { lot: string; made: unknown };
    const before = await fingerprint(db);
    await step(`upgrade: start this checkout (${head}) on the earlier database`, () => runPhase('upgrade', here, dbName));
    const after = await fingerprint(db);
    await step('earlier documents unchanged; earlier indexes kept; new collections and indexes listed', async () => {
      const changed: string[] = [], missing: string[] = [], lostIndexes: string[] = [];
      for (const [name, f] of Object.entries(before)) {
        const now = after[name];
        if (!now) { missing.push(name); continue; }
        for (const [id, hash] of f.docs) { const h = now.docs.get(id); if (h === undefined) missing.push(name + ' ' + id); else if (h !== hash) changed.push(name + ' ' + id); }
        for (const i of f.indexes) if (!now.indexes.includes(i)) lostIndexes.push(name + ' ' + i);
      }
      assert.deepEqual({ changed, missing, lostIndexes }, { changed: [], missing: [], lostIndexes: [] });
      const newCollections = Object.keys(after).filter(n => !before[n]).sort();
      const newIndexes = Object.entries(after).flatMap(([n, f]) => f.indexes.filter(i => !before[n]?.indexes.includes(i)).map(i => n + ' ' + i));
      return { earlierCollections: Object.keys(before).length, earlierDocuments: Object.values(before).reduce((t, f) => t + f.docs.size, 0), newCollections, newIndexes: newIndexes.length };
    });
    await step('second start changes nothing (idempotent)', async () => {
      await runPhase('upgrade', here, dbName);
      const again = await fingerprint(db);
      for (const [name, f] of Object.entries(after)) {
        assert.deepEqual([...again[name].docs].sort(), [...f.docs].sort(), name);
        assert.deepEqual(again[name].indexes, f.indexes, name);
      }
      assert.deepEqual(Object.keys(again).sort(), Object.keys(after).sort());
    });
    await step('new features on earlier records; earlier failed export retried; no entry sent twice; evidence chain verifies', () => runPhase('exercise', here, dbName, seeded));
    await step(`rollback read: the earlier release (${from}) opens the upgraded database`, () => runPhase('rollback', oldRoot, dbName, seeded));
  } catch { /* recorded in steps */ }
  finally { await db.dropDatabase().catch(() => {}); await client.close(); }
  console.log(JSON.stringify({ mongo, from, to: head, database: dbName, steps }, null, 1));
  if (steps.some(s => !s.ok)) process.exitCode = 1;
}
