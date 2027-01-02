// One place that wires the accommodation and food/prasada services together (used by src/main.ts, dev/demo.ts, dev/local-stack.ts and
// the tests), so the hooks between them are the same everywhere:
//   - a cancelled online-paid booking or coupon is refunded through the payment provider (after the cancellation commits);
//   - check-in asks the guest ID service whether the approved rule makes an ID mandatory;
//   - prasada fulfilment draws from kitchen batches (inside src/prasada.ts) and every money movement posts to the hospitality journal.
// Online payments exist only when a provider secret and a refund provider are given; the payment option in the forms appears only then.
import { testOnlineOpen } from './test-switches.ts';
import { moduleKey } from './hospitality-store.ts';
import { makeAccommodation } from './accommodation.ts';
import { makeStayGovernance } from './stay-governance.ts';
import type { FundAccess } from './fund-core.ts';
import { makeGuestIds } from './guest-id.ts';
import { makeHospitalityAccounts } from './hospitality-accounts.ts';
import type { AccountsDestination } from './hospitality-accounts.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import { makeHospitalityPayments } from './hospitality-payments.ts';
import { makeRefundApprovals } from './refund-approvals.ts';
import { makeHospitalitySlips } from './hospitality-slips.ts';
import type { HospitalityStore } from './hospitality-store.ts';
import { makeHousekeeping } from './housekeeping.ts';
import { makeKitchen } from './kitchen.ts';
import { makeFoodCompliance } from './food-compliance.ts';
import { makeFoodSponsorship } from './food-sponsorship.ts';
import { makePilotRules } from './pilot-rules.ts';
import { makePrasada } from './prasada.ts';
import { makeStores } from './stores.ts';
import { makeStoresOps } from './stores-ops.ts';
import { makeStoresLedger } from './stores-ledger.ts';
import { makeEmergencyProcurement } from './emergency-procurement.ts';
import { makeQuotationEvidence } from './quotation-evidence.ts';
import { makeStoresStocktake } from './stores-stocktake.ts';
import { makeVendorPayments } from './vendor-payment.ts';
import { makeProcurement, makeProcurementContext } from './procurement.ts';
import { makeTenderMarket } from './tenders-market.ts';
import { makeTenderControls } from './tenders-controls.ts';
import { makeMaintenanceBills } from './maintenance-bills.ts';
import { makeAssets } from './assets.ts';
import { makeAssetLifecycle } from './assets-lifecycle.ts';
import { makeEstate } from './estate.ts';
import { makeEstateLifecycle } from './estate-lifecycle.ts';
import { makeEstateRevenue } from './estate-revenue.ts';
import { makeGrievanceSupport } from './grievance-support.ts';
import { makeGrievances } from './grievances.ts';
import { makeRituals } from './rituals.ts';
import { makeDeityVisits } from './deity-visits.ts';
import { makeSanitation } from './sanitation.ts';
import { makeGovernance } from './governance-bodies.ts';
import { makeStaffing } from './staffing.ts';
import { makeFestival } from './festival.ts';
import { makeFestivalOps } from './festival-ops.ts';
import { makeFestivalReview } from './festival-review.ts';
import { makeOversight, makeOversightContext } from './oversight-flags.ts';
import { makeOversightPacks } from './oversight-packs.ts';
import { makeModuleCatalogue, makeModuleGuard } from './module-catalogue.ts';
import { makeTempleIdentity } from './temple-identity.ts';
import { makeOversightViews } from './oversight-views.ts';
import { makeOversightExports } from './oversight-exports.ts';
import { makeTenders } from './tenders.ts';
import type { PortalSeam } from './tenders.ts';
import { makeWorks } from './works.ts';
import { makeHeritage } from './heritage.ts';
import { makeHeritageOps } from './heritage-ops.ts';
import { makeHeritageReports } from './heritage-reports.ts';
import { makeHeritagePhase9 } from './heritage-phase9.ts';
import { disposalGates } from './fund-valuables.ts';
import { makeBankSettlement } from './bank-settlement.ts';
import { makeReports } from './reports.ts';
import { makeAssistiveHelpers } from './assistive-helpers.ts';
import { makeGovernanceAutomation, payrollReceiverSimulator } from './governance-automation.ts';
import { makeIdentityLifecycle } from './identity-lifecycle.ts';
import type { MartRowLike, PayrollReceiver } from './governance-automation.ts';
import { heritageNoticeSimulator, makeHeritageRecords } from './heritage-records.ts';
import type { HeritageNoticeChannel } from './heritage-records.ts';
import type { HeritageInsurer } from './heritage-insurer.ts';
import type { FundStore } from './funds-store.ts';
import { makeAmenities } from './amenities.ts';
import { makeDevoteeNotices } from './devotee-notices.ts';
import { agencyReferralSimulator, makeExtensionContext, makeFestivalExtensions, publicAddressSimulator } from './festival-extensions.ts';
import type { AgencyChannel, PublicAddress } from './festival-extensions.ts';
import { makeFestivalPlanning } from './festival-planning.ts';
import type { DevoteeNotices } from './devotee-notices.ts';
import { makeAmenityOps } from './amenities-ops.ts';
import { makeCounterTills } from './counter-tills.ts';
import type { TillOptions } from './counter-tills.ts';
import type { RitualCatalogue, RitualBookingLink, RitualDelivery } from './rituals.ts';
import type { Workforce } from './assets.ts';
import type { ObjectStore } from './object-store.ts';
import type { EvidenceEvent } from './evidence.ts';
import type { DeviceStore } from './devices.ts';
import type { PrinterAdapter } from './printer-adapter.ts';
import type { RefundProvider } from './refund-provider.ts';
import type { PayoutProvider, PayoutSeam, SmsProvider } from './sanitation-simulators.ts';
import { makeContext as makeInstitutionalContext, makeInstitutional } from './institutional.ts';
import type { InstitutionalOptions } from './institutional.ts';
import { makeMantapa } from './institutional-mantapa.ts';
import { makeContent } from './institutional-content.ts';
import { makeEducation } from './institutional-education.ts';
import { makeGoshala } from './institutional-goshala.ts';
import { makeScholarships } from './institutional-scholarships.ts';
import { withEoOwn } from './institutional-eo-wrap.ts';
import { makeInstitutionalNotices } from './institutional-notices.ts';
import { makeInstitutionalMedia } from './institutional-media.ts';
import { makeFundNotices } from './fund-notices.ts';
import { makeSanitationContracts } from './sanitation-contracts.ts';
import { makeSanitationSensors } from './sanitation-sensors.ts';
import { makeSanitationReports } from './sanitation-reports.ts';
import { makeSanitationShifts } from './sanitation-shifts.ts';
import { makeSanitationStock } from './sanitation-stock.ts';
import { makeSanitationMaterials } from './sanitation-materials.ts';
import { makeSanitationRegisters } from './sanitation-registers.ts';
import { makeSanitationPack } from './sanitation-pack.ts';
import { makeRitualOps } from './ritual-ops.ts';
import { makeRitualLifecycle } from './ritual-lifecycle.ts';
import { makeRitualPrasada } from './ritual-prasada.ts';
import { makeRitualLeave } from './ritual-leave.ts';
import { makeRitualConcessions } from './ritual-concessions.ts';
import { makeRitualMaterials } from './ritual-materials.ts';
import { makeSanitationInsights } from './sanitation-insights.ts';
import { makePublicTickets } from './public-tickets.ts';
import { makeOfferingRevisions } from './offering-revisions.ts';
import { makeTicketClosures } from './ticket-closures.ts';
import { makeTicketWaitlist } from './ticket-waitlist.ts';
import { makeQueueTokens } from './queue-tokens.ts';
import { makeReceiptTemplates } from './receipt-templates.ts';
import { makePublicDeity } from './public-deity.ts';
import { makePublicStays } from './public-stays.ts';
import { makeGuestDocuments } from './guest-documents.ts';
import { makeStayOperations } from './stay-operations.ts';
import { makeAmenityPrebooking } from './amenity-prebooking.ts';
import { makeOnlineGiving } from './online-giving.ts';
import { makeDonationPrints } from './donation-print.ts';
import type { GivingLink } from './online-giving.ts';
import type { CatalogueWrite } from './offering-revisions.ts';
import type { TicketLink } from './public-tickets.ts';

export type HospitalityServicesOptions = HospitalityOptions & {
  // Module 12 follow-up: the payout seam for contractor invoices (development and tests: the local simulator; none in production).
  sanitationPayout?: PayoutSeam;
  // Development and demo only: the local SMS and payout simulators, so staff screens and checks can script failures and deliver receipts.
  sanitationSimulators?: { sms: SmsProvider; payout: PayoutProvider };
  // Payment provider seam (development: the local test provider and simulator; no live provider is configured in this codebase).
  paymentSecret?: string; refunds?: RefundProvider; simulator?: boolean;
  // Accounts destination (development: the local sandbox; the departmental destination is not supplied, FX-1).
  destination?: AccountsDestination;
  // Guest ID sealing key (32 bytes) and whether the synthetic fixture policy applies (development only).
  guestIdKey?: Buffer; syntheticIdPolicy?: boolean;
  // Counter printing for slips (same devices and adapters as tickets).
  devices?: DeviceStore; adapter?: PrinterAdapter; printVerification?: (session: string, station: string) => Promise<unknown>;
  // Procurement and stores lineage reads the shared evidence chain (allowed and refused events of the traced records) when given.
  evidenceLog?: { all(): Promise<EvidenceEvent[]> };
  // Module 8 (asset register and maintenance): private evidence photo storage and the temple workforce (custodian and assignee choices).
  images?: ObjectStore; workforce?: Workforce;
  // M06-02: private object storage for sealed guest document pictures (defaults to `images`).
  guestDocs?: ObjectStore;
  // Module 10 (devotee grievances): key for the private status access codes (32 bytes; development may pass a per-process key).
  grievanceKey?: Buffer;
  // Module 11 (calendar and ritual fulfilment): read-only access to the temple's seva catalogue (the priests come from `workforce`).
  catalogue?: RitualCatalogue;
  // Module 11: the link to devotee seva bookings and the existing refund workflow (cancellations close slots and request refunds), and the
  // outbound notification delivery adapter (development: the local test delivery; production has none configured, so only in-app).
  ritualBookings?: RitualBookingLink; ritualDelivery?: RitualDelivery;
  // SH-03: one devotee-notice service shared with the seva counter (bookings record consent through it). Built here when absent.
  devoteeNotices?: DevoteeNotices;
  // Pre-GCP batch 6 (M05-01): fund collection's receipt issue for captured synthetic online gifts.
  giving?: GivingLink;
  // Module 19 (institutional extensions): the simulated scholarship payout rail and link checker (development and tests: built-in simulators; none in production).
  institutionalPayout?: InstitutionalOptions['payout']; institutionalLinkCheck?: InstitutionalOptions['linkCheck'];
  // Module 16: the e-procurement portal seam (development and tests: the in-process simulator; none configured in production) and the workforce reads (panel and sanctioners).
  tenderPortal?: PortalSeam;
  // Module 15 (Jewellery & Heritage): the fund-collection store that holds the valuables register it extends (heritage is off without it) and the
  // simulated insurer (development only; no insurer is configured in production).
  heritageFunds?: FundStore; heritageInsurer?: HeritageInsurer;
  // M15-02 (pre-GCP batch 7): the external notice channel for heritage incidents (development: the in-process simulator; none in production).
  heritageNoticeChannel?: HeritageNoticeChannel;
  // M17-01 / M17-03 (pre-GCP batch 7): the reporting mart reader (ClickHouse in deployment) and the payroll receiver (development: the simulator).
  mart?: { rows(): Promise<MartRowLike[]> }; payrollReceiver?: PayrollReceiver;
  // M04-02: ticket-counter cash tills read the temple's counter_till policy and the ticket settlement ledger.
  tillPolicies?: TillOptions['policies']; ticketLedger?: TillOptions['ledger'];
  // Pre-GCP batch 6 (M03-01, M03-03, M03-04): the ticketing stores and services behind public booking, closures and waitlists.
  tickets?: TicketLink;
  // UPI for online giving (src/upi-collect.ts): resolved at use, since the UPI layer is built after these services.
  upiCollect?: () => import('./upi-collect.ts').UpiCollect | undefined;
  // M03-02: catalogue writes for approved offering revisions (the ticketing store's compare-and-set settings write).
  catalogueWrite?: CatalogueWrite;
  // Pre-GCP batch 9 (M13-01, M13-03): the public-address and agency referral adapters (development and tests: built-in simulators; none in production).
  festivalPublicAddress?: PublicAddress; festivalAgency?: AgencyChannel;
};

import { routedStore, verificationDesk } from './workflow-verification.ts';
export function makeHospitalityServices(store: HospitalityStore, access: FundAccess, options: HospitalityServicesOptions) {
  const verification = verificationDesk(store,access,options.clock ?? (()=>new Date()),options.heritageFunds);
  if (options.workforce) store=routedStore(store,options.workforce);
  const online = !!(options.onlinePayments && options.paymentSecret && options.refunds);
  // M02-01/M02-03 (pre-GCP batch 7): module dependency and commitment checks inside every approving module decision.
  const refundApprovals = makeRefundApprovals(store, access, options);
  const base: HospitalityServicesOptions = { ...options, onlinePayments: online, moduleGuard: makeModuleGuard(options), refundApprovals };
  const payments = options.paymentSecret && options.refunds
    ? makeHospitalityPayments(store, access, { ...base, paymentSecret: options.paymentSecret, refunds: options.refunds, workforce: options.workforce, online, simulator: !!options.simulator && !options.production })
    : undefined;
  const guestIds = makeGuestIds(store, access, base);
  const stayGovernance = makeStayGovernance(store, access, base);
  const accommodation = makeAccommodation(store, access, base, {
    onCancelled: async booking => payments?.refundCancelled(booking),
    requireGuestId: (tx, booking) => guestIds.requireAtCheckIn(tx, booking),
  });
  const grievances = makeGrievances(store, access, base);
  const notices = options.devoteeNotices ?? makeDevoteeNotices(store, options.grievanceKey, options.clock ?? (() => new Date()));
  const support = makeGrievanceSupport(store, access, { ...base, notices, grievances });
  const rituals = makeRituals(store, access, { ...base, bookings: options.ritualBookings, delivery: options.ritualDelivery, notices: options.ritualDelivery ? notices : undefined });
  // Module 12: cleanliness and sanitation (areas, checklist versions, rounds, inspections, corrective actions, reinspection, escalation).
  const sanitation = makeSanitation(store, access, { ...base, delivery: options.ritualDelivery, payout: options.sanitationPayout });
  const governance = makeGovernance(store, access, { ...base, delivery: options.ritualDelivery });
  const staffing = makeStaffing(governance.ctx);
  // M17-01..03 (pre-GCP batch 7): automatic budget actuals, governance mart reconciliation, payroll receiver reconciliation.
  const payrollReceiverSim = options.production ? undefined : payrollReceiverSimulator();
  const governanceAutomation = makeGovernanceAutomation(store, access, { ...base, evidenceLog: options.evidenceLog, mart: options.mart, receiver: options.production ? undefined : options.payrollReceiver ?? payrollReceiverSim });
  // M01-01, M01-02, M17-02 (pre-GCP batch 7): officer replacement with pending work, committee succession, access reviews, offboarding approvals.
  const identity = makeIdentityLifecycle(store, access, { ...base, workforce: options.workforce, heritageFunds: options.heritageFunds });
  // Pre-GCP batch 4: procurement context (shared by procurement, tender market and controls, works tax/journal maintenance bills, sanitation onboarding and journal).
  const procurementCtx = makeProcurementContext(store, access, { ...base, payout: options.sanitationPayout, evidenceLog: options.evidenceLog });
  const sanitationContracts = makeSanitationContracts(store, access, { ...base, payout: options.sanitationPayout }, sanitation.ctx, procurementCtx);
  const sanitationStock = makeSanitationStock(store, access, base, sanitation.ctx);
  const sanitationMaterials = makeSanitationMaterials(store, access, base, sanitation.ctx);
  const sanitationRegisters = makeSanitationRegisters(store, access, base, sanitation.ctx);
  const sanitationPack = makeSanitationPack(store, access, base, sanitation.ctx);
  const sanitationSensors = makeSanitationSensors(store, access, base, sanitation.ctx);
  const sanitationReports = makeSanitationReports(store, access, base, sanitation.ctx);
  const sanitationShifts = makeSanitationShifts(store, access, base, sanitation.ctx);
  // Pre-GCP batch 8: ritual operations (M11-02 partial-day blackouts and priest remuneration, M11-03 endowment sevas, materials, promised vs
  // performed; src/ritual-ops.ts) and sanitation insights (M12-01 location report and repeat failures; src/sanitation-insights.ts).
  // Phase 8: occurrence stages, the explicit booking slot and per-booking outcomes (src/ritual-lifecycle.ts).
  const ritualPrasada = makeRitualPrasada(store, access, { ...base, bookings: options.ritualBookings });
  const ritualConcessions = makeRitualConcessions(store, access, { ...base, bookings: options.ritualBookings, catalogue: options.catalogue }, options.heritageFunds);
  const ritualLeave = makeRitualLeave(store, access, { ...base, bookings: options.ritualBookings });
  const ritualLifecycle = makeRitualLifecycle(store, access, { ...base, bookings: options.ritualBookings });
  const ritualMaterials = makeRitualMaterials(store, access, base);
  const ritualOps = makeRitualOps(store, access, { ...base, schedule: (s, b) => rituals.schedule(s, b), payout: options.sanitationPayout });
  const sanitationInsights = makeSanitationInsights(store, access, base);
  // Deity Home Booking (Calendar & Rituals): deities sent to devotees' houses, charged per day (src/deity-visits.ts).
  const deityVisits = makeDeityVisits(store, access, base);
  // Module 13: Festival Control (plans, shifts, counts, incidents, notices, sanitation requests, shuttles, after-action review).
  const festival = makeFestival(store, access, { ...base, delivery: options.ritualDelivery });
  const festivalOps = makeFestivalOps(festival.ctx);
  const festivalReview = makeFestivalReview(festival.ctx);
  // Pre-GCP batch 9: devotee notice broadcasts, simulated public address, counter sales, attendance feeds (M13-01); calendar-version impact review (M13-02);
  // demand forecast and simulated agency referrals (M13-03). Simulators only outside production.
  const festivalPaSim = options.production ? undefined : publicAddressSimulator(), festivalAgencySim = options.production ? undefined : agencyReferralSimulator();
  const festivalExtCtx = makeExtensionContext(festival.ctx, { notices: options.ritualDelivery ? notices : undefined, simulator: !options.production,
    publicAddress: options.production ? undefined : options.festivalPublicAddress ?? festivalPaSim, agency: options.production ? undefined : options.festivalAgency ?? festivalAgencySim });
  const festivalExtensions = makeFestivalExtensions(festivalExtCtx);
  const festivalPlanning = makeFestivalPlanning(festivalExtCtx);
  // Module 19: Institutional Extensions (kalyana mantapa, publications and media, religious education, goshala, scholarships, affiliated institutions, public cards).
  const institutionalContext = makeInstitutionalContext(store, access, { ...base, payout: options.institutionalPayout, linkCheck: options.institutionalLinkCheck,
    notices: options.ritualDelivery ? notices : undefined });
  // Pre-GCP batch 10 (M19-02): institutional notices (IN-15) and publication media files (IN-16); (M05-02) fund variance notices (FX-2) through the same outbox.
  const institutionalNotices = makeInstitutionalNotices(institutionalContext, { notices: options.ritualDelivery ? notices : undefined, delivery: options.ritualDelivery, workforce: options.workforce });
  const institutionalMedia = makeInstitutionalMedia(institutionalContext, options.images);
  const fundNotices = options.heritageFunds ? makeFundNotices(store, access, { ...base, funds: options.heritageFunds, delivery: options.ritualDelivery, workforce: options.workforce }) : undefined;
  const institutional = makeInstitutional(institutionalContext);
  const mantapa0 = makeMantapa(institutionalContext), content0 = makeContent(institutionalContext), education0 = makeEducation(institutionalContext);
  const goshala0 = makeGoshala(institutionalContext), scholarships0 = makeScholarships(institutionalContext);
  const mantapa = withEoOwn.mantapa(institutionalContext, mantapa0), content = withEoOwn.content(institutionalContext, content0), education = withEoOwn.education(institutionalContext, education0);
  const goshala = withEoOwn.goshala(institutionalContext, goshala0), scholarships = withEoOwn.scholarships(institutionalContext, scholarships0);
  // Module 18: government oversight (red flags, escalation, remediation and follow-up visits, dashboards, controlled exports).
  const oversightCtx = makeOversightContext(store, access, { ...base, delivery: options.ritualDelivery, heritageFunds: options.heritageFunds });
  const oversight = makeOversight(oversightCtx);
  const oversightViews = makeOversightViews(oversightCtx, oversight);
  const oversightExports = makeOversightExports(oversightCtx);
  const oversightPacks = makeOversightPacks(oversightCtx);
  // M02-01..03 (pre-GCP batch 7): shared module catalogue, EO module requests, impact assessments; bilingual temple identity with rollback.
  const moduleCatalogue = makeModuleCatalogue(store, access, { ...base, proposeModule: (session, body) => accommodation.core.proposeModule(session, body),
    decideModule: (session, body) => accommodation.core.decideModule(session, body) });
  const templeIdentity = makeTempleIdentity(store, access, base);
  // Module 16: Tenders, Contracts & Works (vendors, tenders, sealed bids, evaluation, award, contracts, amendments, milestones, measurement, bills).
  const tenders = makeTenders(store, access, { ...base, portal: options.tenderPortal, payout: options.sanitationPayout });
  const works = makeWorks(tenders.ctx, procurementCtx);
  // Module 15: Jewellery & Heritage extends the fund-collection valuables register (src/heritage.ts, src/heritage-ops.ts).
  const heritage = options.heritageFunds ? makeHeritage(options.heritageFunds, access, { clock: options.clock, registry: options.registry, hospitality: store, production: options.production,
    workforce: options.workforce, insurer: options.production ? undefined : options.heritageInsurer, evidenceLog: options.evidenceLog }) : undefined;
  const heritageOps = heritage ? makeHeritageOps(heritage.ctx) : undefined;
  const heritage9 = heritage ? makeHeritagePhase9(heritage.ctx) : undefined;
  const heritageReports = heritage ? makeHeritageReports(heritage.ctx) : undefined;
  // DD-139: the disposal ban belongs to Jewellery and heritage: a temple that has not opened that module keeps the Fund Collection register as it was.
  if (heritage && options.heritageFunds) disposalGates.set(options.heritageFunds, async institution => (await heritage.ctx.moduleState(institution)) !== 'active' || (await heritage.ctx.settingsOf(await heritage.ctx.templeOf(institution))).settings.disposalEnabled);
  // M15-01..03 (pre-GCP batch 7): appraisals, staged import, write-off and claim postings, external notices, archives (src/heritage-records.ts).
  const heritageNoticeSim = options.production ? undefined : heritageNoticeSimulator();
  const heritageRecords = heritage ? makeHeritageRecords(heritage, heritage.ctx, { images: options.images, channel: options.production ? undefined : options.heritageNoticeChannel ?? heritageNoticeSim }) : undefined;
  if (heritage && heritageOps && heritageRecords) {
    // Valuations above the JH-11 threshold rest on a current appraisal document; postings and notices follow a closure or claim decision.
    heritage.ctx.appraisalLookup.current = heritageRecords.currentAppraisal;
    heritage.ctx.evidenceFiles.check = heritageRecords.intakeFiles; heritage.ctx.evidenceFiles.link = heritageRecords.linkIntakeFiles; heritage.ctx.evidenceFiles.list = heritageRecords.filesOf;
    const close = heritageOps.closeIncident, decide = heritageOps.decideClaim, report = heritageOps.reportIncident;
    heritageOps.closeIncident = async (session, body) => { const r = await close(session, body); await heritageRecords.settleIncident(r.id).catch(() => undefined); return r; };
    heritageOps.decideClaim = async (session, body) => { const r = await decide(session, body); await heritageRecords.settleIncident(r.id).catch(() => undefined); return r; };
    heritageOps.reportIncident = async (session, body) => { const r = await report(session, body); const id = (r as { incident?: { id: string } }).incident?.id; if (id) await heritageRecords.settleIncident(id).catch(() => undefined); return r; };
  }
  // Module 14: Pilgrim Amenities (deposits with claim tokens, bathing and rest, tonsure, parking, vehicle services, routes).
  // SH-03: devotee service SMS (consent, unsubscribe link, delivery-time check) through the shared notification store and adapter.
  const amenities = makeAmenities(store, access, { ...base, notices: options.ritualDelivery ? notices : undefined });
  const amenityOps = makeAmenityOps(amenities.ctx);
  // Pre-GCP batch 4: procurement (budgets, indents, quotations, orders, invoices, payments, onboarding) on its own module gate.
  const prasada = makePrasada(store, access, base, { onCancelled: async coupon => payments?.refundCancelled(coupon) });
  // Pre-GCP batch 6: devotee services. Mobile-number digests use the grievance key (32 bytes outside development).
  const devoteeBase = { ...base, contactKey: options.grievanceKey, tickets: options.tickets ? { ...options.tickets, notices: options.ritualDelivery ? notices : undefined } : undefined };
  const ticketClosures = makeTicketClosures(store, access, { ...devoteeBase, notices });
  const publicTickets = makePublicTickets(store, access, { ...devoteeBase, closureNotices: ticketClosures.publicNotices });
  const ticketWaitlist = makeTicketWaitlist(store, access, { ...devoteeBase, publicTickets });
  const queueTokens = makeQueueTokens(store, access, devoteeBase);
  const receiptTemplates = makeReceiptTemplates(store, access, devoteeBase);
  const donationPrints = makeDonationPrints(store, access, { ...devoteeBase, funds: options.heritageFunds, devices: options.devices, adapter: options.adapter, printVerification: options.printVerification, templates: receiptTemplates });
  const onlineGiving = makeOnlineGiving(store, access, { ...devoteeBase, giving: options.giving, simulator: options.simulator, upi: options.upiCollect });
  const publicDeity = makePublicDeity(store, access, { ...devoteeBase, deityVisits });
  const publicStays = makePublicStays(store, access, { ...devoteeBase, accommodation, governance: stayGovernance, prasada, notices: options.ritualDelivery ? notices : undefined, upi: options.tickets?.upi,
    simulate: payments && options.simulator && !options.production ? (orderId, outcome) => payments.simulateOrder(orderId, outcome) : undefined });
  const guestDocuments = makeGuestDocuments(store, access, { ...devoteeBase, guestIds, objects: options.guestDocs ?? options.images });
  const stayOperations = makeStayOperations(store, access, devoteeBase);
  const amenityPrebooking = makeAmenityPrebooking(store, access, { ...devoteeBase, amenityOps, notices: options.ritualDelivery ? notices : undefined });
  const offeringRevisions = makeOfferingRevisions(store, access, { ...devoteeBase, catalogue: options.catalogueWrite });
  return {
    verification, accommodation, stayGovernance, prasada, payments, guestIds,
    housekeeping: makeHousekeeping(store, access, base),
    kitchen: makeKitchen(store, access, base),
    foodCompliance: makeFoodCompliance(store, access, base, options.images),
    foodSponsorship: makeFoodSponsorship(store, access, base, options.heritageFunds),
    accounts: makeHospitalityAccounts(store, access, base),
    slips: makeHospitalitySlips(store, access, { ...base, templates: receiptTemplates }),
    rules: makePilotRules(store, access, base),
    // Module 7: procurement and stores feeding the kitchen lots (src/stores.ts).
    stores: makeStores(store, access, base),
    // M07-02: quality checks, returns, transfers, stock counts and issue acknowledgement (src/stores-ops.ts).
    storesOps: makeStoresOps(store, access, base),
    // Red Team Phase 7: catalogue, ledger view, material requests, disposal, opening balance (src/stores-ledger.ts).
    storesLedger: makeStoresLedger(store, access, base),
    storesStocktake: makeStoresStocktake(store, access, base),
    emergency: makeEmergencyProcurement(store, access, base),
    quotationEvidence: makeQuotationEvidence(store, access, base, options.images),
    vendorPayments: makeVendorPayments(store, access, base),
    // Pre-GCP batch 4 (M07-01, M07-03, M12-02): src/procurement.ts.
    procurementCtx, procurement: makeProcurement(procurementCtx),
    // Module 8: temple asset register, custody, verification and maintenance work orders (src/assets.ts).
    assets: makeAssets(store, access, base),
    // M08-01/02/04 (pre-GCP batch 7): valuation, depreciation, disposal, transfers, preventive schedules, spares, QR tags, evidence retention.
    assetLifecycle: makeAssetLifecycle(store, access, base),
    heritageRecords, heritageNoticeSim, governanceAutomation, payrollReceiverSim, identity,
    // SH-01 (pre-GCP batch 11): shared bank-statement reconciliation across the module journals (src/bank-settlement.ts).
    bankSettlement: makeBankSettlement(store, access, base),
    // Reports & Analytics: every module's transactions and collection summaries by period (read only, src/reports.ts).
    reports: makeReports(store, access, { ...base, devices: options.devices, funds: options.heritageFunds, bookings: options.tickets?.bookingStore, ritualBookings: options.ritualBookings, ticketLedger: options.ticketLedger }),
    // SH-05 (pre-GCP batch 11): provisional assistive helpers with labelled local fixtures and staff review (src/assistive-helpers.ts).
    assistive: makeAssistiveHelpers(store, access, base),
    // Module 9: temple property, leases, rent demands, receipts and reconciliation (src/estate.ts).
    estate: makeEstate(store, access, base),
    // Pre-GCP batch 5 (M09-01 … M09-03): lease lifecycle and revenue office (src/estate-lifecycle.ts, src/estate-revenue.ts).
    estateLifecycle: makeEstateLifecycle(store, access, base),
    estateRevenue: makeEstateRevenue(store, access, { ...base, receiptKey: options.grievanceKey }),
    // Pre-GCP batch 5 (M10-01 … M10-04): lost property and persons, attachments, appeals, feedback, exports, abuse controls, helpline/IVR, OTP, notices.
    support,
    // Module 10: devotee complaints, triage and assignment, responses and resolution, Ministry overdue oversight (src/grievances.ts).
    grievances,
    // Module 11: seva occurrences, temple blackout dates, priest assignment and fulfilment (src/rituals.ts).
    rituals,
    // Module 12: cleanliness and sanitation rounds, inspections and corrective actions (src/sanitation.ts).
    sanitation, sanitationContracts, sanitationStock, sanitationMaterials, sanitationRegisters, sanitationPack, sanitationSensors, sanitationReports, sanitationShifts,
    // Pre-GCP batch 8.
    ritualOps, ritualLifecycle, ritualPrasada, ritualLeave, ritualConcessions, ritualMaterials, sanitationInsights, deityVisits,
    // Module 17: Staff & Governance (cases, court orders, committees, resolutions, inspections, audit findings).
    governance, staffing,
    // Module 13: Festival Control.
    festival, festivalOps, festivalReview, amenities, amenityOps, notices, refundApprovals,
    // Pre-GCP batch 9: Festival Control extensions and their local simulators.
    festivalExtensions, festivalPlanning, festivalPaSim, festivalAgencySim,
    // M04-02: ticket-counter cash tills (float, close, handover, variance).
    tills: makeCounterTills(store, access, { ...base, policies: options.tillPolicies, ledger: options.ticketLedger, quantities: options.tickets?.bookingStore?.quantities }),
    // Module 19: Institutional Extensions.
    institutional, mantapa, content, education, goshala, scholarships,
    // Pre-GCP batch 10: institutional notices and media files; fund variance notices (only where fund collection is wired).
    institutionalNotices, institutionalMedia, fundNotices,
    // Module 18: government oversight.
    oversight, oversightViews, oversightExports, oversightPacks, moduleCatalogue, templeIdentity,
    // Module 16: Tenders, Contracts & Works.
    tenders, works,
    // Pre-GCP batch 4 (M16-01): vendor-side bids, two envelopes, reverse auctions, rate contracts, concessions (src/tenders-market.ts).
    tenderMarket: makeTenderMarket(tenders.ctx, procurementCtx),
    // Pre-GCP batch 4 (M16-03): clarifications, award challenges, securities, retender, defect liability (src/tenders-controls.ts).
    tenderControls: makeTenderControls(tenders.ctx, procurementCtx),
    // Pre-GCP batch 4 (M08-03): maintenance contractor bills, simulated payout and warranty rework on the 'maintenance' module gate.
    maintenanceBills: makeMaintenanceBills(procurementCtx),
    // Module 15: Jewellery & Heritage.
    heritage, heritageOps, heritage9, heritageReports,
    // Pre-GCP batch 6: devotee services.
    // The Online booking switch (only the EO asks, the DC approves): devotee tickets, giving, deity and paid prasada bookings are open to the
    // public only while the temple's 'onlinebooking' module is active. Unknown temples answer true so the pages keep their own not-found.
    async onlineBookingOpen(code: string): Promise<boolean> {
      // Only test code can arm this (src/test-switches.ts), so older module tests need not repeat the EO-asks, DC-approves journey.
      if (testOnlineOpen() && !options.production) return true;
      const temple = await options.registry?.byCode?.(code);
      if (!temple) return true;
      return (await store.get('modules', moduleKey(temple.id, 'onlinebooking')))?.state === 'active';
    },
    publicTickets, offeringRevisions, ticketClosures, ticketWaitlist, queueTokens, receiptTemplates, onlineGiving, donationPrints, publicStays, publicDeity, guestDocuments, stayOperations, amenityPrebooking,
    online, sanitationSimulators: options.production ? undefined : options.sanitationSimulators,
    // Background sweeps (payment expiry, guest ID retention); the servers call this on an interval.
    async sweep() {
      const expired = payments ? await payments.expireDue() : null;
      const purged = await guestIds.purgeDue();
      const guestDocumentsErased = await guestDocuments.purgeDue();
      const grievanceContactsErased = await grievances.purgeDue();
      const supportWork = await support.sweep();   // pre-GCP batch 5: status SMS (queued before the ritual delivery below), escalation, retention
      // Pre-GCP batch 10: notices are queued before the ritual sweep below delivers the outbox.
      const batch10 = { fundNotices: fundNotices ? await fundNotices.sweep() : null, institutionalNotices: await institutionalNotices.sweep(), institutionalMedia: await institutionalMedia.sweep() };
      const ritualWork = await rituals.sweep();
      const batch8Work = { ritualOps: await ritualOps.sweep(), sanitationInsights: await sanitationInsights.sweep() };   // pre-GCP batch 8
      const sanitationWork = await sanitation.sweep();
      const sanitationPayouts = await sanitationContracts.sweep();
      const governanceWork = { ...await governance.sweep(), staffing: await staffing.sweep(), automation: await governanceAutomation.sweep(), succession: await identity.sweep() };
      const festivalWork = { ...await festivalOps.sweep(), extensions: await festivalExtensions.sweep(), planning: await festivalPlanning.sweep() };
      const institutionalWork = await institutional.sweep();
      const oversightWork = await oversight.sweep();
      const amenityWork = await amenityOps.sweep(at => amenities.sweepDeposits(at));
      const heritageWork = heritageOps ? { ...await heritageOps.sweep(), records: heritageRecords ? await heritageRecords.sweep() : null } : null;
      const devoteeWork = options.tickets ? { tickets: await publicTickets.sweep(), closures: await ticketClosures.sweep(), waitlist: await ticketWaitlist.sweep(), giving: await onlineGiving.sweep() } : null;
      const staysWork = await publicStays.sweep();
      const deityHolds = await publicDeity.sweep();
      return { support: supportWork, devotee: devoteeWork, stays: staysWork, deityHolds, guestDocumentsErased, heritage: heritageWork, expired, purged, grievanceContactsErased, rituals: ritualWork, batch8: batch8Work, sanitation: sanitationWork, sanitationPayouts, governance: governanceWork, festival: festivalWork, amenities: amenityWork, oversight: oversightWork, institutional: institutionalWork, batch10 };
    },
  };
}
export type HospitalityServices = ReturnType<typeof makeHospitalityServices>;
