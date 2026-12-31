import { localPhoto } from './local-photo.ts';
import { localFaceCheck, mongoStaffPhotos } from './staff-photos.ts';
import { MongoClient } from 'mongodb';
import { credentialService, mongoCredentials } from './credentials.ts';
import { idleSessionSeconds, makeAccess } from './access.ts';
import { accessServer } from './http.ts';
import { mongoOversight } from './oversight.ts';
import { mongoStore } from './mongo.ts';
import { startupRefusals } from './mode.ts';
import { syntheticPresent } from './leftover-guard.ts';
import { mongoEvidence } from './evidence-mongo.ts';
import { mongoTicketing } from './ticketing-mongo.ts';
import { makeTicketing } from './ticketing.ts';
import { mongoRegistry } from './registry-mongo.ts';
import { makeRegistry } from './registry.ts';
import { makeOfferings } from './offerings.ts';
import { mongoOfferings } from './offerings-mongo.ts';
import { makeSlots } from './slots.ts';
import { counterInUse } from './counter-in-use.ts';
import { mongoSlots } from './slots-mongo.ts';
import { makeBookings } from './bookings.ts';
import { mongoBookings } from './bookings-mongo.ts';
import { makePrinting } from './printing.ts';
import { mongoPrinting } from './printing-mongo.ts';
import { s3ConfigFromEnv, s3ObjectStore } from './object-store.ts';
import { mongoDevices } from './devices-mongo.ts';
import { makeDeviceAdmin } from './device-admin.ts';
import { makeGateDevices } from './gate-devices.ts';
import { mongoPolicies } from './policy-mongo.ts';
import { mongoPrintAgents } from './print-agent-mongo.ts';
import { makePrintAgents } from './print-agent.ts';
import { makePolicies } from './policy.ts';
import { mongoGateDevices } from './gate-devices-mongo.ts';
import { localTestPrinter, routingAdapter } from './printer-adapter.ts';
import { makeAdmission } from './admission.ts';
import { mongoAdmission } from './admission-mongo.ts';
import { makeRefunds } from './refunds.ts';
import { mongoRefunds } from './refunds-mongo.ts';
import { localRefundProvider } from './refund-provider.ts';
import { makeRitualBookingLink } from './ritual-bookings.ts';
import { makeForwarder } from './outbox-forwarder.ts';
import { mongoForwarderState } from './outbox-forwarder-mongo.ts';
import { clickhouseSink, readMart } from './clickhouse.ts';
import { httpsOrigin, httpsProviders } from './providers.ts';
import { routedFunds } from './workflow-verification.ts';
import { mongoFunds } from './funds-mongo.ts';
import { makeFunds } from './funds.ts';
import { makeFundCorrections } from './fund-corrections.ts';
import { makeFundImages } from './fund-images.ts';
import { makeFundCertificates } from './fund-certificates.ts';
import { makeFundValuables } from './fund-valuables.ts';
import { makeFundAlerts } from './fund-alerts.ts';
import { makeFundBooks, migrateFunds } from './fund-books.ts';
import { makeFundOnline } from './fund-online.ts';
import { makeHundiSchedule } from './hundi-schedule.ts';
import { loadHeads, makeFundHeads } from './fund-heads.ts';
import { makeHundi } from './hundi.ts';
import { mongoHospitality, mongoWorkforce } from './hospitality-mongo.ts';
import { localPayoutProvider } from './sanitation-simulators.ts';
import { localInsurerSimulator } from './heritage-insurer.ts';
import { makeHospitalityServices } from './hospitality-services.ts';
import { localAccountsSandbox } from './hospitality-accounts.ts';

function required(name: string) {
  const value = process.env[name];
  if (!value) throw new Error('Missing ' + name);
  return value;
}

async function launch() {
  const mode = required('MYPRAYER_ENVIRONMENT');
  if (!['development', 'staging', 'production'].includes(mode) || (mode === 'development' && process.env.NODE_ENV === 'production')) {
    throw new Error('Invalid deployment environment');
  }
  const refusals = startupRefusals(process.env);
  if (refusals.length) { console.error('staff_access_refused: ' + refusals.join('; ')); throw new Error('refused'); }
  const local = process.env.PHOTO_MODE === 'opencv';
  const origin = httpsOrigin(required('PORTAL_ORIGIN'));
  // Staff photos uploaded in Users & Roles (PH-1) are read through this holder once the database is open. Local camera stack only.
  const uploaded: { photos?: import('./local-photo.ts').UploadedPhotos } = {};
  const providers = local ? localPhoto(origin, required('PHOTO_REFERENCE_DIR'), undefined, uploaded) : httpsProviders(
    undefined,
    { url: httpsOrigin(required('PHOTO_PROVIDER_ORIGIN')), token: required('PHOTO_PROVIDER_TOKEN') },
    httpsOrigin(required('PHOTO_CAPTURE_ORIGIN')),
  );
  const port = Number(process.env.PORT ?? '8080');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid port');
  const db = new MongoClient(required('MONGODB_URI'), { serverSelectionTimeoutMS: 8000, retryWrites: true, writeConcern: { w: 'majority' } });
  try {
    await db.connect();
    const database = db.db(required('MONGODB_DB'));
    // Outside development, synthetic data must be removed (see src/cutover.ts) before the service starts.
    if (mode !== 'development' && await syntheticPresent(database)) { console.error('staff_access_refused: synthetic data present'); throw new Error('refused'); }
    const key = required('STAFF_CREDENTIAL_HMAC_KEY');
    if (Buffer.byteLength(key) < 32) throw new Error('Credential HMAC key must have at least 32 bytes');
    const [store, oversight, credentials, evidence] = await Promise.all([mongoStore(database), mongoOversight(database), mongoCredentials(database), mongoEvidence(database)]);
    // Optional policy value: seconds of inactivity before a session ends. Unset means no idle limit (the blueprint gives none).
    const idle = process.env.MYPRAYER_IDLE_SECONDS ? Number(process.env.MYPRAYER_IDLE_SECONDS) : undefined;
    if (idle !== undefined && (!Number.isInteger(idle) || idle < 30 || idle > 86400)) throw new Error('Invalid idle timeout');
    const staffPhotos = local ? await mongoStaffPhotos(database, localFaceCheck()) : undefined;
    uploaded.photos = staffPhotos;
    const access = makeAccess(store, providers, mode === 'development', () => new Date(), evidence, {
      mustChangePassword: async login => !!(await credentials.find('login', login))?.temporaryUntil,
      ...(staffPhotos ? { staffPhotos } : {}),
      fullAuth: process.env.MYPRAYER_FULL_AUTH === 'enabled', devShortcut: process.env.MYPRAYER_DEV_SHARED_LOGIN === 'enabled', idleSeconds: idle ?? idleSessionSeconds, maxDelegationDays: process.env.MYPRAYER_MAX_DELEGATION_DAYS ? Number(process.env.MYPRAYER_MAX_DELEGATION_DAYS) : 30,
    });
    const registryStore = await mongoRegistry(database, evidence);
    // Compatibility backfill: insert-only registry records for pre-registry temples (see src/registry.ts). Idempotent; evidenced per insert.
    const migrated = await registryStore.migrate();
    const backfilled = await registryStore.backfill();
    if (migrated.length || backfilled.length) console.log(JSON.stringify({ registryMigrated: migrated.length, registryBackfill: backfilled.length }));
    const registry = makeRegistry(registryStore, access);
    const ticketingStore = await mongoTicketing(database, evidence);
    const ticketing = makeTicketing(ticketingStore, access, registry);
    const offeringStore = await mongoOfferings(database, evidence);
    const offerings = makeOfferings(offeringStore, ticketingStore, registryStore, access);
    const holdSeconds = process.env.MYPRAYER_HOLD_SECONDS ? Number(process.env.MYPRAYER_HOLD_SECONDS) : undefined;
    if (holdSeconds !== undefined && (!Number.isInteger(holdSeconds) || holdSeconds < 60 || holdSeconds > 3600)) throw new Error('Invalid hold duration');
    const slotStore = await mongoSlots(database, evidence);
    const devices = await mongoDevices(database, evidence);
    const slots = makeSlots(slotStore, ticketingStore, registryStore, offeringStore, access, { devices, holdSeconds });
    // Bookings need both keys. The local payment simulator is development/staging only and is refused in production.
    const simulator = process.env.MYPRAYER_PAYMENT_SIMULATOR === 'on';
    if (simulator && mode === 'production') throw new Error('Payment simulator is not allowed in production');
    const bookingStore = process.env.MYPRAYER_QR_SECRET && process.env.MYPRAYER_PAYMENT_SECRET ? await mongoBookings(database, evidence) : undefined;
    const tillLink: { cashTill?: (institution: string, counter: string, personId: string, at: Date) => Promise<import('./counter-tills.ts').CashCheck> } = {};
    const bookings = bookingStore
      ? makeBookings(bookingStore, slotStore, registryStore, access,
        { devices, qrSecret: process.env.MYPRAYER_QR_SECRET!, paymentSecret: process.env.MYPRAYER_PAYMENT_SECRET!, simulator,
          // M04-02 (batch 3): cash into the cashier's open till where the counter_till policy requires it (hospitality is built below).
          tills: { cashTill: (institution, counter, personId, at) => tillLink.cashTill ? tillLink.cashTill(institution, counter, personId, at) : Promise.resolve({ required: false, till: null }) } })
      : undefined;
    // Printing needs a printer adapter. Only the local test printer exists; it is refused in production and off unless asked for.
    if (process.env.MYPRAYER_TEST_PRINTER === 'local' && mode === 'production') throw new Error('The local test printer is not allowed in production');
    const testPrinter = process.env.MYPRAYER_TEST_PRINTER === 'local' ? localTestPrinter() : undefined;
    // Expiry sweep: each expired hold closes once and returns its places once (closeHold is conditional on status 'active').
    const closeEnded = () => slots.closeEnded().catch(() => console.error('slot_closure_failed'));
    void closeEnded();
    setInterval(closeEnded, 30_000).unref();
    setInterval(() => { slots.expireDue().catch(() => console.error('hold_expiry_failed')); }, 30_000).unref();
    // Counters and printers: one store for printing and for their administration (changes are evidenced in the same transaction).
    const staffAt = async (institution: string) => {
      const now = new Date();
      const holders = await database.collection<{ personId: string; enabled: boolean; assignments: { institution: string; station?: string; role: string; revoked?: boolean; validUntil?: Date }[] }>('staff_accounts')
        .find({ enabled: true, assignments: { $elemMatch: { institution, station: { $exists: true } } } }, { projection: { _id: 0, personId: 1, assignments: 1 } }).limit(500).toArray();
      return holders.flatMap(a => a.assignments.filter(x => x.institution === institution && x.station && !x.revoked && (!x.validUntil || x.validUntil > now))
        .map(x => ({ personId: a.personId, role: x.role, station: x.station! })));
    };
    // Versioned refund and gate-exception policies. Outside development only production-signed-off versions apply (none exist yet).
    // ESC/POS print agents only when explicitly enabled (local and pilot validation); otherwise printing is unchanged.
    const printAgentStore = bookings && process.env.MYPRAYER_PRINT_AGENTS === 'enabled' ? await mongoPrintAgents(database, evidence) : undefined;
    const printAgents = printAgentStore ? makePrintAgents(printAgentStore, devices, access) : undefined;
    const policies = bookings ? makePolicies(await mongoPolicies(database, evidence), access, { registry: registryStore, production: mode !== 'development' }) : undefined;
    const admission = bookings ? makeAdmission(await mongoAdmission(database, evidence), registryStore, access, { qrSecret: process.env.MYPRAYER_QR_SECRET!, policies }) : undefined;
    // Gate devices: enrolled gate browsers upload signed batches of offline scans, decided by the admission service.
    const gateDevices = admission ? makeGateDevices(await mongoGateDevices(database, evidence), access, admission, { registry: registryStore }) : undefined;
    // Plain HTTP to ClickHouse is accepted only in development (the isolated CI stack); anything else needs HTTPS.
    const forwarder = makeForwarder({ source: evidence, store: await mongoForwarderState(database),
      sink: process.env.CLICKHOUSE_URL ? clickhouseSink(process.env.CLICKHOUSE_URL, required('CLICKHOUSE_USER'), process.env.CLICKHOUSE_PASSWORD ?? '', fetch,
        mode === 'development' && process.env.CLICKHOUSE_ALLOW_INSECURE_HTTP === 'development-only') : undefined,
      log: line => (line.event === 'outbox_alert' ? console.error : console.log)(JSON.stringify(line)) });
    // Receipt images live only in private S3-compatible object storage (MYPRAYER_OBJECT_STORE_*); without it attaching is refused.
    const objectConfig = s3ConfigFromEnv(process.env, mode === 'development');
    const images = objectConfig ? s3ObjectStore(objectConfig) : undefined;
    // M04-01: the ticket template comes from the hospitality services, built below (late-bound link).
    const templateLink: { active?: (institution: string, kind: 'ticket') => Promise<{ header: string[]; footer: string[]; label: string } | null> } = {};
    const printing = bookings ? makePrinting(await mongoPrinting(database, evidence), registryStore, access, devices,
      printAgents ? routingAdapter({ ...(testPrinter ? { 'local-test': testPrinter } : {}), 'escpos-agent': printAgents.adapter }) : testPrinter, { qrSecret: process.env.MYPRAYER_QR_SECRET!, testPrinter, images, templates: templateLink }) : undefined;
    // Unreferenced receipt-image objects (replaced, or uploads whose reference was never written) are deleted by a periodic sweep.
    if (printing && images) setInterval(() => { void printing.sweepImageObjects().catch(() => console.error('image_sweep_failed')); }, 60_000).unref();
    // Fund collection (docs/modules/fund-collection.md) runs on pilot-default policy that awaits departmental confirmation. It is wired only
    // when explicitly enabled and never in production; each temple still needs a Ministry two-person activation of the fund module.
    if (process.env.MYPRAYER_FUNDS === 'enabled' && mode === 'production') throw new Error('Fund collection is not allowed in production before policy sign-off');
    const fundStore = process.env.MYPRAYER_FUNDS === 'enabled' ? routedFunds(await mongoFunds(database, evidence),mongoWorkforce(database)) : undefined;
    const fundOptions = { registry: registryStore };
    // Alerts become notices in the shared outbox (in-app, and SMS via the local simulator only; FX-2, src/fund-notices.ts).
    const funds = fundStore ? { donations: makeFunds(fundStore, access, fundOptions), hundi: makeHundi(fundStore, access, fundOptions),
      corrections: makeFundCorrections(fundStore, access, fundOptions), images: makeFundImages(fundStore, access, { ...fundOptions, ...(images ? { images } : {}) }),
      certificates: makeFundCertificates(fundStore, access, fundOptions), valuables: makeFundValuables(fundStore, access, fundOptions),
      alerts: makeFundAlerts(fundStore, access, { ...fundOptions, alertLog: line => console.log(JSON.stringify({ fundAlert: line })) }), books: makeFundBooks(fundStore, access, fundOptions), heads: makeFundHeads(fundStore, access, fundOptions), online: makeFundOnline(fundStore, access, fundOptions), schedule: makeHundiSchedule(fundStore, access, fundOptions) } : undefined;
    if (fundStore && funds) {
      // Records written before this release get journal entries, acknowledgement and register numbers (idempotent; safe to rerun).
      console.log(JSON.stringify({ fundMigration: await migrateFunds(fundStore, fundOptions) }));
      // TF-1: every temple's own funds, so pick lists read them from the first request.
      await loadHeads(fundStore);
      setInterval(() => { void funds.alerts.sweep().catch(() => console.error('fund_alert_sweep_failed')); void funds.images.sweep().catch(() => console.error('fund_image_sweep_failed')); }, 60_000).unref();
    }
    // Accommodation and food/prasada (docs/modules/accommodation-prasada.md) run on pilot-default policy awaiting departmental confirmation (HX-1..HX-8).
    // Wired only when explicitly enabled and never in production; each temple still needs a Ministry two-person activation per module.
    if (process.env.MYPRAYER_HOSPITALITY === 'enabled' && mode === 'production') throw new Error('Accommodation and prasada are not allowed in production before policy sign-off');
    const hospitalityStore = process.env.MYPRAYER_HOSPITALITY === 'enabled' ? await mongoHospitality(database, evidence) : undefined;
    // Online payment: only the local test provider with the payment simulator (development/staging); no live provider is configured (HX-7).
    // Accounts: the local sandbox destination in development only; the departmental destination is not supplied (FX-1).
    // Guest ID: a 32-byte sealing key from MYPRAYER_GUEST_ID_KEY (base64) is required outside development; development may use a throwaway
    // key and the synthetic ID policy. Live capture outside development needs an approved HX-3 version.
    const guestIdKey = process.env.MYPRAYER_GUEST_ID_KEY ? Buffer.from(process.env.MYPRAYER_GUEST_ID_KEY, 'base64') : undefined;
    if (hospitalityStore && mode !== 'development' && guestIdKey?.length !== 32) throw new Error('MYPRAYER_GUEST_ID_KEY (32 bytes, base64) is required for accommodation outside development');
    // Devotee grievances (module 10): a 32-byte key from MYPRAYER_GRIEVANCE_KEY (base64) for the private status access codes, required outside
    // development (development falls back to a per-process key, so codes do not survive a restart).
    const grievanceKey = process.env.MYPRAYER_GRIEVANCE_KEY ? Buffer.from(process.env.MYPRAYER_GRIEVANCE_KEY, 'base64') : undefined;
    if (hospitalityStore && mode !== 'development' && grievanceKey?.length !== 32) throw new Error('MYPRAYER_GRIEVANCE_KEY (32 bytes, base64) is required for devotee grievances outside development');
    // Refunds need a refund provider; only the local synthetic one exists, and only with the local payment simulator (never in production).
    const refundStore = bookings && simulator ? await mongoRefunds(database, evidence) : undefined;
    const refunds = refundStore ? makeRefunds(refundStore, access, localRefundProvider(), { policies, registry: registryStore }) : undefined;
    // Module 11: a cancelled ritual closes its seva slots and requests refunds through the refund workflow, only where refunds exist (never in
    // production today). No outbound notification adapter is configured, so notifications stay in-app.
    const ritualBookings = refunds && refundStore && bookingStore ? makeRitualBookingLink({ slots: slotStore, bookings: bookingStore, refunds, refundStore }) : undefined;
    const hospitality = hospitalityStore ? makeHospitalityServices(hospitalityStore, access, { registry: registryStore, production: mode === 'production', grievanceKey,
      onlinePayments: simulator && !!process.env.MYPRAYER_PAYMENT_SECRET, paymentSecret: process.env.MYPRAYER_PAYMENT_SECRET, refunds: simulator ? localRefundProvider() : undefined, simulator,
      sanitationPayout: mode === 'development' ? localPayoutProvider() : undefined,
      destination: mode === 'development' ? localAccountsSandbox() : undefined, guestIdKey, syntheticIdPolicy: mode === 'development', devices,
      adapter: printAgents ? routingAdapter({ ...(testPrinter ? { 'local-test': testPrinter } : {}), 'escpos-agent': printAgents.adapter }) : testPrinter,
      printVerification: (session, station) => access.requirePrintVerification(session, station), evidenceLog: evidence,
      // M17-01 (pre-GCP batch 7): governance evidence ↔ reporting-mart reconciliation reads the mart when ClickHouse is configured.
      mart: process.env.CLICKHOUSE_URL ? { rows: () => readMart(process.env.CLICKHOUSE_URL!, required('CLICKHOUSE_USER'), process.env.CLICKHOUSE_PASSWORD ?? '',
        mode === 'development' && process.env.CLICKHOUSE_ALLOW_INSECURE_HTTP === 'development-only') } : undefined,
      // Module 15: jewellery and heritage extends the fund-collection valuables register (off without MYPRAYER_FUNDS); the insurer is simulated, development only.
      ...(fundStore ? { heritageFunds: fundStore } : {}), ...(mode === 'development' ? { heritageInsurer: localInsurerSimulator(() => new Date()) } : {}),
      // Module 8: asset evidence photos in the same private object storage as receipt photos (refused without it); custodian and assignee choices.
      ...(images ? { images } : {}), workforce: mongoWorkforce(database),
      // Module 11: the ritual calendar reads the temple's seva catalogue (and adopted statewide definitions); it never writes it.
      catalogue: { item: id => ticketingStore.item(id), list: scope => ticketingStore.list(scope), definition: id => offeringStore.definition(id), revisions: it => ticketingStore.revisions(it) }, ritualBookings,
      // M04-02: ticket-counter tills (writes refused in production until a counter_till policy version is signed off).
      tillPolicies: policies, ...(refundStore ? { ticketLedger: (institution: string, from: string, to: string) => refundStore.ledger(institution, from, to) } : {}),
      catalogueWrite: ticketingStore,
      // Pre-GCP batch 6 (M03-01/03/04): public and assisted booking, closures and waitlists over the same slot inventory (only where bookings exist).
      // Pre-GCP batch 6 (M05-01): online gifts issue fund-collection receipts (only where fund collection is enabled).
      ...(funds ? { giving: { funds: (id: string) => funds.online.openFunds(id), moduleActive: async (id: string) => (await funds.donations.module(id)).state === 'active',
        issue: (input: Parameters<typeof funds.donations.issueSystemDonation>[0], evidence: Parameters<typeof funds.donations.issueSystemDonation>[1]) => funds.donations.issueSystemDonation(input, evidence) } } : {}),
      ...(bookings && bookingStore ? { tickets: { slots: slotStore, expireDue: (filter: { slotId?: string }) => slots.expireDue(filter), items: ticketingStore, definition: (id: string) => offeringStore.definition(id), bookings, bookingStore, ...(refunds ? { refunds } : {}) } } : {}) }) : undefined;
    if (hospitality) templateLink.active = (institution, kind) => hospitality.receiptTemplates.active(institution, kind);
    if (hospitality) tillLink.cashTill = (institution, counter, personId, at) => hospitality.tills.cashTill(institution, counter, personId, at);
    if (hospitality) setInterval(() => { void hospitality.sweep().catch(() => console.error('hospitality_sweep_failed')); }, 30_000).unref();
    // A request that fails after its answer was chosen (for example a sign-out while a page is still loading) must not stop the whole site.
    // Error class and code only: messages can carry connection or record details.
    process.on('unhandledRejection', error => console.error('staff_unhandled_rejection', error instanceof Error ? error.name : typeof error, (error as { code?: unknown; message?: unknown })?.code ?? ''));
    const server = accessServer(access, origin.origin, oversight,
      credentialService(credentials, key, mode === 'development'), mode === 'development', evidence,
      async () => { await database.command({ ping: 1 }); await evidence.pending(1); return true; }, ticketing, registry, offerings, slots, bookings,
      printing,
      admission,
      refunds,
      // Auditor lineage and reporting reconciliation read the shared mart deduplicated (FINAL) when it is configured.
      process.env.CLICKHOUSE_URL ? { rows: () => readMart(process.env.CLICKHOUSE_URL!, required('CLICKHOUSE_USER'), process.env.CLICKHOUSE_PASSWORD ?? '',
        mode === 'development' && process.env.CLICKHOUSE_ALLOW_INSECURE_HTTP === 'development-only') } : undefined,
      bookings ? makeDeviceAdmin(devices, access, { catalogue: ticketingStore, staffAt, ...(printAgentStore ? { printerWaiting: async (institution: string, printer: string) => (await printAgentStore.queue(institution, printer)).filter(j => j.status === 'queued' || j.status === 'leased' || j.status === 'dispatching').length, } : {}), inUse: counterInUse({ holds: i => slotStore.holds(i), staffAt,
        tills: hospitalityStore ? (institution, counter) => hospitalityStore.find('counterTills', { institution, counter, open: true }) : undefined }) }) : undefined, gateDevices,
      process.env.MYPRAYER_OUTBOX_STATUS === 'loopback' ? () => forwarder.status() : undefined, policies, printAgents, funds, hospitality);
    // Scheduled forwarding to the shared mart (src/outbox-forwarder.ts): one forwarder at a time across processes (lease), backoff
    // across restarts on mart outages, monitoring of pending count and oldest pending age. Without CLICKHOUSE_URL events stay queued
    // durably and the status reports not_configured.
    if (process.env.CLICKHOUSE_URL) forwarder.start(Number(process.env.MYPRAYER_OUTBOX_INTERVAL_MS ?? 5000));
    // Assignment expiry evidence: once per assignment, retried until written.
    const sweeper = setInterval(() => { void access.sweepExpired().catch(() => console.error('expiry_sweep_failed')); }, 60000);
    sweeper.unref();
    server.on('error', () => {
      console.error('staff_access_listener_failed');
      void db.close().finally(() => { process.exitCode = 1; });
    });
    server.listen(port, '0.0.0.0');
    for (const signal of ['SIGTERM', 'SIGINT'] as const) {
      process.once(signal, () => { clearInterval(sweeper); void forwarder.stop().finally(() => server.close(() => { void db.close(); })); });
    }
  } catch (error) {
    await db.close();
    throw error;
  }
}

launch().catch(() => {
  // Driver errors can contain connection details.
  console.error('staff_access_start_failed');
  process.exitCode = 1;
});
