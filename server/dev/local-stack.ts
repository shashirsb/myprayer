import { routedFunds } from '../src/workflow-verification.ts';
// Local Docker demo stack (deploy/local-demo): the demo's synthetic people and fixtures, served by the production module wiring over a
// local MongoDB and a local ClickHouse. Development only, synthetic data only, never a deployed host. Not part of the production image.
//
// The differences from src/main.ts are the ones a laptop demo needs: plain-HTTP localhost origin, the demo's fixture photo verifier (any
// well-formed pair of camera JPEGs passes; no face data exists in this stack), the local payment simulator, refund provider and test
// printer, the demo's logins (seeded with one generated password), and the reporting walkthrough hooks (/v1/dev/mart/*).
import { mongoFunds } from '../src/funds-mongo.ts';
import { mongoHospitality, mongoWorkforce } from '../src/hospitality-mongo.ts';
import { counterInUse } from '../src/counter-in-use.ts';
import { localInsurerSimulator } from '../src/heritage-insurer.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import { localAccountsSandbox } from '../src/hospitality-accounts.ts';
import { makeFunds } from '../src/funds.ts';
import { makeFundCorrections } from '../src/fund-corrections.ts';
import { makeFundImages } from '../src/fund-images.ts';
import { makeFundCertificates } from '../src/fund-certificates.ts';
import { makeFundValuables } from '../src/fund-valuables.ts';
import { makeFundAlerts } from '../src/fund-alerts.ts';
import { makeFundBooks, migrateFunds } from '../src/fund-books.ts';
import { makeFundOnline } from '../src/fund-online.ts';
import { makeHundiSchedule } from '../src/hundi-schedule.ts';
import { loadHeads, makeFundHeads } from '../src/fund-heads.ts';
import { makeHundi } from '../src/hundi.ts';
import { fundPolicyFixtures } from './fund-policy-fixtures.ts';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { MongoClient } from 'mongodb';
import type { Db } from 'mongodb';
import { idleSessionSeconds, makeAccess } from '../src/access.ts';
import { credentialService, hashStaffPassword, mongoCredentials } from '../src/credentials.ts';
import { accessServer } from '../src/http.ts';
import { localPhoto } from '../src/local-photo.ts';
import { mongoStaffPhotos } from '../src/staff-photos.ts';
import { mongoStore } from '../src/mongo.ts';
import { mongoOversight } from '../src/oversight.ts';
import { mongoEvidence } from '../src/evidence-mongo.ts';
import { forwardOutbox } from '../src/evidence.ts';
import type { MartSink } from '../src/evidence.ts';
import { mongoRegistry } from '../src/registry-mongo.ts';
import { makeRegistry } from '../src/registry.ts';
import { mongoTicketing } from '../src/ticketing-mongo.ts';
import { makeTicketing } from '../src/ticketing.ts';
import { mongoOfferings } from '../src/offerings-mongo.ts';
import { makeOfferings } from '../src/offerings.ts';
import { mongoSlots } from '../src/slots-mongo.ts';
import { makeSlots } from '../src/slots.ts';
import { mongoBookings } from '../src/bookings-mongo.ts';
import { makeBookings } from '../src/bookings.ts';
import { mongoPrinting } from '../src/printing-mongo.ts';
import { makePrinting } from '../src/printing.ts';
import { s3ConfigFromEnv, s3ObjectStore } from '../src/object-store.ts';
import { mongoDevices } from '../src/devices-mongo.ts';
import { makeDeviceAdmin } from '../src/device-admin.ts';
import { localTestPrinter, routingAdapter } from '../src/printer-adapter.ts';
import { mongoAdmission } from '../src/admission-mongo.ts';
import { makeAdmission } from '../src/admission.ts';
import { mongoRefunds } from '../src/refunds-mongo.ts';
import { makeRefunds } from '../src/refunds.ts';
import { localRefundProvider } from '../src/refund-provider.ts';
import { makeRitualBookingLink } from '../src/ritual-bookings.ts';
import { localPayoutProvider, localSmsProvider } from '../src/sanitation-simulators.ts';
import { mongoPolicies } from '../src/policy-mongo.ts';
import { mongoPrintAgents } from '../src/print-agent-mongo.ts';
import { makePrintAgents } from '../src/print-agent.ts';
import { makePolicies } from '../src/policy.ts';
import { mongoGateDevices } from '../src/gate-devices-mongo.ts';
import { makeGateDevices } from '../src/gate-devices.ts';
import { makeForwarder } from '../src/outbox-forwarder.ts';
import { mongoForwarderState } from '../src/outbox-forwarder-mongo.ts';
import { clickhouseSink, martDdl, readMart } from '../src/clickhouse.ts';
import { demoLogin, demoPersonas, demoPhone } from './demo.ts';
import { fixtureTemples } from './registry.ts';
import { stackRefusals } from './local-stack-guard.ts';

export { stackRefusals };

type Env = Record<string, string | undefined>;

// Refuses a database that holds anything but this stack's synthetic people (a guard against pointing the demo at a real database).
async function assertSyntheticOnly(db: Db) {
  const real = await db.collection('staff_accounts').findOne({ developmentTester: { $ne: true }, synthetic: { $ne: true } }, { projection: { _id: 0, id: 1 } });
  if (real) throw new Error('local stack refused: the database contains a non-synthetic staff account');
}

// Idempotent seed: demo accounts are replaced on every start (their assignments start "now"); credentials get the stack's password;
// registry records, temple summaries, counters and printers are inserted only when absent, so approved changes survive restarts.
export async function seedLocalStack(db: Db, env: Env, password: string) {
  await assertSyntheticOnly(db);
  const { account, accounts, extraLogins, deviceFixture, oversightTemples } = demoPersonas(env);
  for (const a of accounts.values()) await db.collection('staff_accounts').replaceOne({ id: a.id }, { ...a } as never, { upsert: true });
  const passwordHash = await hashStaffPassword(password);
  await db.collection('staff_credentials').replaceOne({ login: demoLogin }, { accountId: account.id, login: demoLogin, passwordHash, demoOtpPhone: demoPhone, synthetic: true }, { upsert: true });
  for (const login of extraLogins) await db.collection('staff_credentials').replaceOne({ login }, { accountId: login, login, passwordHash, synthetic: true }, { upsert: true });
  const insertMissing = async (collection: string, docs: object[], key: (d: never) => object) => {
    let inserted = 0;
    for (const doc of docs) {
      const r = await db.collection(collection).updateOne(key(doc as never), { $setOnInsert: { ...doc } }, { upsert: true });
      inserted += r.upsertedCount;
    }
    return inserted;
  };
  return {
    accounts: accounts.size,
    registry: await insertMissing('temple_registry', fixtureTemples(), (d: { id: string }) => ({ id: d.id })),
    temples: await insertMissing('ministry_temple_summary', oversightTemples, (d: { id: string; stateScope: string }) => ({ id: d.id, stateScope: d.stateScope })),
    counters: await insertMissing('ticketing_counters', deviceFixture.counters, (d: { institution: string; id: string }) => ({ institution: d.institution, id: d.id })),
    printers: await insertMissing('ticketing_printers', deviceFixture.printers, (d: { institution: string; id: string }) => ({ institution: d.institution, id: d.id })),
  };
}

// Creates the mart table in the local ClickHouse (the same DDL the lineage check and CI use).
export async function ensureMart(url: string, user: string, password: string, fetcher: typeof fetch = fetch) {
  const target = new URL(url);
  const response = await fetcher(target, { method: 'POST', body: martDdl, headers: { authorization: 'Basic ' + Buffer.from(user + ':' + password).toString('base64') }, signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('mart_ddl_failed_' + response.status);
}

// `seed` lets a caller (the Red Team stack, dev/red-team/stack.ts) replace the demo fixtures with its own, smaller seed.
export async function startLocalStack(env: Env = process.env, seed: (db: Db, env: Env, password: string) => Promise<unknown> = seedLocalStack) {
  const refusals = stackRefusals(env, existsSync('/.dockerenv'));
  if (refusals.length) throw new Error('Local stack refused: ' + refusals.join('; '));
  const port = Number(env.PORT ?? 8090);
  const origin = env.PORTAL_ORIGIN ?? 'http://localhost:' + port;
  const password = env.DEMO_PASSWORD!;
  const client = new MongoClient(env.MONGODB_URI!, { serverSelectionTimeoutMS: 15000, retryWrites: true, writeConcern: { w: 'majority' } });
  await client.connect();
  const db = client.db(env.MONGODB_DB!);
  const seeded = await seed(db, env, password);
  const chUrl = env.CLICKHOUSE_URL!, chUser = env.CLICKHOUSE_USER!, chPassword = env.CLICKHOUSE_PASSWORD ?? '';
  await ensureMart(chUrl, chUser, chPassword);

  const [store, oversight, credentials, evidence] = await Promise.all([mongoStore(db), mongoOversight(db), mongoCredentials(db), mongoEvidence(db)]);
  // Controlled fixture verifier, as in the in-memory demo: no face data exists in this stack.
  // Staff photos uploaded through Users & Roles are stored in the database (no face model here: the controlled fixture verifier above accepts them).
  const uploaded: { photos?: Awaited<ReturnType<typeof mongoStaffPhotos>> } = {};
  const staffPhotos = await mongoStaffPhotos(db); uploaded.photos = staffPhotos;
  const providers = localPhoto(new URL(origin), '/nonexistent', async () => true, uploaded);
  const access = makeAccess(store, providers, true, () => new Date(), evidence, { fullAuth: true, devShortcut: true, staffPhotos, idleSeconds: env.MYPRAYER_IDLE_SECONDS ? Number(env.MYPRAYER_IDLE_SECONDS) : idleSessionSeconds, maxDelegationDays: 30, mustChangePassword: async login => !!(await credentials.find('login', login))?.temporaryUntil, ...(env.MYPRAYER_JOIN_SEATS === '0' ? { joinSeats: false } : {}) });
  const registryStore = await mongoRegistry(db, evidence);
  // As in src/main.ts: insert-only compatibility migration and backfill; also aligns registry code counters with the seeded temples.
  await registryStore.migrate();
  await registryStore.backfill();
  const registry = makeRegistry(registryStore, access);
  const ticketingStore = await mongoTicketing(db, evidence);
  const ticketing = makeTicketing(ticketingStore, access, registry);
  const offeringStore = await mongoOfferings(db, evidence);
  const offerings = makeOfferings(offeringStore, ticketingStore, registryStore, access);
  const slotStore = await mongoSlots(db, evidence);
  const devices = await mongoDevices(db, evidence);
  const slots = makeSlots(slotStore, ticketingStore, registryStore, offeringStore, access, { devices });
  // Per-start secrets: QR codes and payment callbacks from an earlier start no longer verify (a restart is a new demo day).
  const secrets = { qrSecret: env.MYPRAYER_QR_SECRET ?? randomBytes(32).toString('hex'), paymentSecret: env.MYPRAYER_PAYMENT_SECRET ?? randomBytes(32).toString('hex') };
  const bookingStore = await mongoBookings(db, evidence);
  const bookings = makeBookings(bookingStore, slotStore, registryStore, access, { devices, ...secrets, simulator: true, notices: { recordConsentNow: c => hospitality.notices.recordConsentNow(c) },
    tills: { cashTill: (institution, counter, personId, at) => hospitality.tills.cashTill(institution, counter, personId, at) } });
  const testPrinter = localTestPrinter();
  const printAgentStore = await mongoPrintAgents(db, evidence);
  const printAgents = makePrintAgents(printAgentStore, devices, access);
  // Receipt images: private S3-compatible object storage (MYPRAYER_OBJECT_STORE_*; local MinIO in development). Without it, attaching a
  // receipt image is refused (image_storage_unavailable); nothing falls back to MongoDB.
  const objectConfig = s3ConfigFromEnv(env, true);
  const images = objectConfig ? s3ObjectStore(objectConfig) : undefined;
  if (images) await images.ensureBucket();
  const printing = makePrinting(await mongoPrinting(db, evidence), registryStore, access, devices, routingAdapter({ 'local-test': testPrinter, 'escpos-agent': printAgents.adapter }), { qrSecret: secrets.qrSecret, testPrinter, images });
  if (images) setInterval(() => { void printing.sweepImageObjects().catch(() => console.error('image_sweep_failed')); }, 60_000).unref();
  const policies = makePolicies(await mongoPolicies(db, evidence), access, { registry: registryStore });
  const admission = makeAdmission(await mongoAdmission(db, evidence), registryStore, access, { qrSecret: secrets.qrSecret, policies });
  const gateDevices = makeGateDevices(await mongoGateDevices(db, evidence), access, admission, { registry: registryStore });
  const refundProvider = localRefundProvider();
  const refundStore = await mongoRefunds(db, evidence);
  const refunds = Object.assign(makeRefunds(refundStore, access, refundProvider, { policies, registry: registryStore }), { scriptProvider: (outcome: string) => refundProvider.script(outcome as never) });
  const staffAt = async (institution: string) => {
    const now = new Date();
    const holders = await db.collection<{ personId: string; assignments: { institution: string; station?: string; role: string; revoked?: boolean; validUntil?: Date }[] }>('staff_accounts')
      .find({ enabled: true, assignments: { $elemMatch: { institution, station: { $exists: true } } } }, { projection: { _id: 0, personId: 1, assignments: 1 } }).limit(500).toArray();
    return holders.flatMap(a => a.assignments.filter(x => x.institution === institution && x.station && !x.revoked && (!x.validUntil || x.validUntil > now))
      .map(x => ({ personId: a.personId, role: x.role, station: x.station! })));
  };
  const deviceAdmin = makeDeviceAdmin(devices, access, { catalogue: ticketingStore, staffAt, printerWaiting: async (institution: string, printer: string) => (await printAgentStore.queue(institution, printer)).filter(j => j.status === 'queued' || j.status === 'leased' || j.status === 'dispatching').length, inUse: counterInUse({ holds: i => slotStore.holds(i), staffAt,
    // Late-bound: the hospitality store is built below (before any request).
    tills: (institution, counter) => hospitalityStore.find('counterTills', { institution, counter, open: true }) }) });

  const sink = clickhouseSink(chUrl, chUser, chPassword, fetch, true);
  const forwarder = makeForwarder({ source: evidence, store: await mongoForwarderState(db), sink,
    log: line => (line.event === 'outbox_alert' ? console.error : console.log)(JSON.stringify(line)) });
  // Reporting reads the real local ClickHouse (FINAL). The walkthrough hooks drive delivery on demand; failNext makes the next N
  // deliveries fail before reaching ClickHouse, as an outage would, leaving the rest pending.
  const reporting = {
    rows: () => readMart(chUrl, chUser, chPassword, true),
    dev: {
      async forward(failNext = 0) {
        let failures = failNext;
        const flaky: MartSink = { async write(rows) { if (failures > 0) { failures--; throw new Error('simulated_mart_outage'); } await sink.write(rows); } };
        let sent = 0, error: string | undefined;
        for (let round = 0; round < 1000; round++) {
          const result = await forwardOutbox(evidence, flaky, 50);
          sent += result.sent; error = result.error ?? error;
          if (!result.sent && !result.failed) break;
          if (result.failed) break;
        }
        return { sent, pending: (await evidence.stats()).pending, ...(error ? { error } : {}) };
      },
      async replay() {
        const r = await db.collection('staff_evidence').updateMany({}, { $set: { 'outbox.status': 'pending' } });
        return r.modifiedCount;
      },
    },
  };
  // Fund collection over MongoDB transactions (same wiring as the demo; synthetic policy fixtures).
  // Red Team and local only: a file holding a number of days moves the fund clock forward, so schedules and banking deadlines can be exercised in a browser without waiting.
  const clockFile = env.MYPRAYER_FUNDS_CLOCK_FILE;
  // MYPRAYER_FUNDS_CLOCK_STORE=1 also dates the stored records (receipt days, opening times) by that clock; without it only the operations' own time moves.
  const fundClock = clockFile ? () => { let days = 0; try { days = Number(readFileSync(clockFile, 'utf8').trim()) || 0; } catch { /* no file: real time */ } return new Date(Date.now() + days * 86_400_000); } : undefined;
  const fundStore = routedFunds(await mongoFunds(db, evidence, env.MYPRAYER_FUNDS_CLOCK_STORE ? fundClock : undefined),access.verificationStaff);
  const fundOptions = { registry: registryStore, policies: fundPolicyFixtures, ...(fundClock ? { clock: fundClock } : {}) };
  const funds = { donations: makeFunds(fundStore, access, fundOptions), hundi: makeHundi(fundStore, access, fundOptions),
    corrections: makeFundCorrections(fundStore, access, fundOptions), images: makeFundImages(fundStore, access, { ...fundOptions, ...(images ? { images } : {}) }),
    certificates: makeFundCertificates(fundStore, access, fundOptions), valuables: makeFundValuables(fundStore, access, fundOptions),
    alerts: makeFundAlerts(fundStore, access, { ...fundOptions, alertLog: line => console.log(JSON.stringify({ fundAlert: line })) }), books: makeFundBooks(fundStore, access, fundOptions), heads: makeFundHeads(fundStore, access, fundOptions), online: makeFundOnline(fundStore, access, fundOptions), schedule: makeHundiSchedule(fundStore, access, fundOptions),
    devAlertSweep: true };
  console.log(JSON.stringify({ fundMigration: await migrateFunds(fundStore, fundOptions) }));
  await loadHeads(fundStore);
  setInterval(() => { void funds.alerts.sweep().catch(() => console.error('fund_alert_sweep_failed')); void funds.images.sweep().catch(() => console.error('fund_image_sweep_failed')); }, 60_000).unref();
  // Accommodation and food/prasada over MongoDB transactions (same wiring as the demo).
  // MYPRAYER_HOSPITALITY_CLOCK=1: accommodation and prasada follow the same moved clock (Red Team: no-show and arrival-day journeys in a browser).
  const hospitalityClock = env.MYPRAYER_HOSPITALITY_CLOCK ? fundClock : undefined;
  const hospitalityStore = await mongoHospitality(db, evidence, hospitalityClock);
  // Local simulators behind the shared notification outbox (SMS) and contractor payouts (module 12): in-process, no network, synthetic numbers and references.
  const smsProvider = localSmsProvider(), payoutProvider = localPayoutProvider();
  const hospitality = makeHospitalityServices(hospitalityStore, access, { ...(hospitalityClock ? { clock: hospitalityClock } : {}), registry: registryStore, onlinePayments: true, paymentSecret: secrets.paymentSecret,
    refunds: localRefundProvider(), simulator: true, destination: localAccountsSandbox(), guestIdKey: randomBytes(32), grievanceKey: randomBytes(32), syntheticIdPolicy: true, devices,
    adapter: routingAdapter({ 'local-test': testPrinter, 'escpos-agent': printAgents.adapter }), printVerification: (session, station) => access.requirePrintVerification(session, station), evidenceLog: evidence,
    ...(images ? { images } : {}), workforce: mongoWorkforce(db),
    // Module 15: jewellery and heritage extends the fund valuables register; the insurer is the local simulator (as in src/main.ts in development).
    heritageFunds: fundStore, heritageInsurer: localInsurerSimulator(() => new Date()),
    catalogue: { item: id => ticketingStore.item(id), list: scope => ticketingStore.list(scope), definition: id => offeringStore.definition(id), revisions: it => ticketingStore.revisions(it) }, catalogueWrite: ticketingStore,
    // Module 11: cancellations close seva slots and request refunds (local synthetic refund provider); notifications use the local test delivery.
    ritualBookings: makeRitualBookingLink({ slots: slotStore, bookings: bookingStore, refunds, refundStore }), ritualDelivery: smsProvider,
    // Public online ticketing (as src/main.ts wires it): the Red Team stack needs it for the Online booking journeys.
    tickets: { slots: slotStore, expireDue: (filter: { slotId?: string }) => slots.expireDue(filter), items: ticketingStore, definition: (id: string) => offeringStore.definition(id), bookings, bookingStore, refunds },
    tillPolicies: policies, ticketLedger: (institution, from, to) => refundStore.ledger(institution, from, to),
    // Online giving (Phase 4): the per-fund tick is the gate; receipts come from fund collection.
    giving: { funds: (id: string) => funds.online.openFunds(id), moduleActive: async (id: string) => (await funds.donations.module(id)).state === 'active',
      issue: (input: Parameters<typeof funds.donations.issueSystemDonation>[0], evidence: Parameters<typeof funds.donations.issueSystemDonation>[1]) => funds.donations.issueSystemDonation(input, evidence) },
    sanitationPayout: payoutProvider, sanitationSimulators: { sms: smsProvider, payout: payoutProvider } });
  setInterval(() => { void hospitality.sweep().catch(() => console.error('hospitality_sweep_failed')); }, 30_000).unref();
  const server = accessServer(access, origin, oversight, credentialService(credentials, randomBytes(32).toString('hex'), true), true, evidence,
    async () => { await db.command({ ping: 1 }); return true; }, ticketing, registry, offerings, slots, bookings, printing, admission, refunds, reporting,
    deviceAdmin, gateDevices, () => forwarder.status(), policies, printAgents, funds, hospitality);
  if (env.MYPRAYER_DEMO_FORWARDER !== 'off') forwarder.start(Number(env.MYPRAYER_OUTBOX_INTERVAL_MS ?? 3000));
  setInterval(() => { slots.expireDue().catch(() => console.error('hold_expiry_failed')); }, 30_000).unref();
  const host = env.MYPRAYER_LISTEN_HOST ?? '127.0.0.1';
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(port, host, () => { server.off('error', reject); resolve(); }); });
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => { void forwarder.stop().finally(() => server.close(() => { void client.close(); })); });
  }
  const build = await db.admin().command({ buildInfo: 1 });
  const receiptImageStore = objectConfig ? `s3 ${objectConfig.endpoint}/${objectConfig.bucket} (private)` : 'none: attaching receipt images is refused';
  return { server, client, db, origin, seeded, mongoVersion: String(build.version), forwarder, receiptImageStore };
}

if (import.meta.main) {
  startLocalStack().then(({ origin, seeded, mongoVersion, receiptImageStore }) => {
    console.log(JSON.stringify({ event: 'local_stack_ready', origin, mongoVersion, seeded, receiptImageStore }));
    console.log('LOCAL STACK: synthetic data only, fixture photo verifier, local test printer. Never run this on a deployed host.');
    console.log('Open ' + origin + '/staff/sign-in  (logins and password: see the .demo-login file next to compose.yaml)');
  }, error => { console.error(String(error instanceof Error ? error.message : error)); process.exitCode = 1; });
}
