// MongoDB accommodation and food/prasada store (same shape as src/funds-mongo.ts). Every write runs in a replica-set transaction with its
// evidence; uniqueness is enforced by partial unique indexes from the shared declaration in hospitality-store.ts. Inventory counters are
// updated only at the version that was read, and a concurrent writer of the same counter document makes MongoDB raise a write conflict that
// aborts and retries the whole transaction, so availability is re-read and overbooking is impossible.
import { Long, MongoServerError } from 'mongodb';
import type { ClientSession, Collection, Db, Document } from 'mongodb';
import type { mongoEvidence } from './evidence-mongo.ts';
import { mongoFilter } from './funds-mongo.ts';
import { keyField, uniqueSets } from './hospitality-store.ts';
import type { HospitalityStore, HospitalityTx, Kind, Kinds } from './hospitality-store.ts';
import { transactionRunner } from './registry-mongo.ts';
import type { Workforce } from './assets.ts';

class DuplicateAfterSnapshot extends Error { constructor() { super('duplicate_after_snapshot'); } }
export const hospitalityCollections: Record<Kind, string> = {
  modules: 'hospitality_module_settings', changes: 'hospitality_module_changes', rates: 'hospitality_rate_revisions',
  facilities: 'accommodation_facilities', roomTypes: 'accommodation_room_types', nights: 'accommodation_room_nights', bookings: 'accommodation_bookings', blocks: 'accommodation_blocks',
  offerings: 'prasada_offerings', slots: 'prasada_service_slots', coupons: 'prasada_coupons',
  rooms: 'accommodation_rooms', tasks: 'housekeeping_tasks', ingredients: 'kitchen_ingredients', lots: 'kitchen_stock_lots', plans: 'kitchen_production_plans',
  batches: 'kitchen_production_batches', payments: 'hospitality_payment_orders', paymentEvents: 'hospitality_payment_events', journal: 'hospitality_journal',
  deposits: 'hospitality_cash_deposits', settlements: 'hospitality_provider_settlements', exceptions: 'hospitality_accounts_exceptions', accountMaps: 'hospitality_account_maps',
  exports: 'hospitality_accounts_exports', guestIds: 'accommodation_guest_ids', slips: 'hospitality_slip_jobs', reprints: 'hospitality_slip_reprints', rules: 'hospitality_pilot_rules',
  purchaseRequests: 'stores_purchase_requests', goodsReceipts: 'stores_goods_receipts', storesLots: 'stores_lots', storeIssues: 'stores_issues',
  assets: 'asset_register', assetVerifications: 'asset_verifications', assetEvidence: 'asset_evidence', workOrders: 'asset_work_orders',
  properties: 'estate_properties', leases: 'estate_leases', rentDemands: 'estate_rent_demands', rentReceipts: 'estate_rent_receipts', estateJournal: 'estate_journal',
  grievances: 'grievance_cases', grievanceChecks: 'grievance_status_checks',
  estateRecords: 'estate_lifecycle_records', supportRecords: 'grievance_support_records',
  ritualOccurrences: 'ritual_occurrences', ritualBookingOutcomes: 'ritual_booking_outcomes', ritualPrasadaEntitlements: 'ritual_prasada_entitlements', ritualLeaves: 'ritual_leaves', ritualConcessions: 'ritual_concessions', ritualSubstitutions: 'ritual_substitutions', ritualSeries: 'ritual_series', ritualDays: 'ritual_calendar_days', ritualPriestDays: 'ritual_priest_days',
  ritualSources: 'ritual_calendar_sources', ritualAdoptions: 'ritual_calendar_adoptions', ritualQualifications: 'ritual_qualifications', ritualSevaProfiles: 'ritual_seva_profiles',
  ritualNotifications: 'ritual_notifications',
  noticeConsents: 'notice_consents', floatRequests: 'ticket_float_requests', counterTills: 'ticket_counter_tills', storeMovements: 'stores_movements', vendorPayments: 'vendor_payments', storeItems: 'stores_items', materialRequests: 'stores_material_requests', storeOpeningBalances: 'stores_opening_balances', storeDisposals: 'stores_disposals', stocktakes: 'stores_stocktakes',
  procBudgets: 'procurement_budgets', procIndents: 'procurement_indents', procQuotes: 'procurement_quotes', procOrders: 'procurement_orders', procInvoices: 'procurement_invoices',
  procJournal: 'procurement_journal', procOnboarding: 'procurement_onboarding', rateContracts: 'tender_rate_contracts', concessions: 'tender_concessions',
  tenderClarifications: 'tender_clarifications', tenderChallenges: 'tender_challenges', tenderSecurities: 'tender_securities', worksDefects: 'works_defects',
  maintBills: 'maintenance_bills', maintReworks: 'maintenance_reworks',
  assetValuations: 'asset_valuations', assetDepreciationRuns: 'asset_depreciation_runs', assetDisposals: 'asset_disposals', assetTransfers: 'asset_transfers',
  assetSchedules: 'asset_schedules', assetSpares: 'asset_spares', assetSpareMoves: 'asset_spare_moves', assetTags: 'asset_tags',
  heritageAppraisals: 'heritage_appraisals', heritageEvidence: 'heritage_evidence', deityHomeDeities: 'deity_home_deities', deityHomeVisits: 'deity_home_visits', deityHomeDays: 'deity_home_days', heritageImports: 'heritage_imports', heritageNotices: 'heritage_notices', heritageJournal: 'heritage_journal', heritageArchives: 'heritage_archives',
  govActualMaps: 'governance_actual_maps', govMartRuns: 'governance_mart_runs', payrollTransmissions: 'governance_payroll_transmissions',
  successions: 'identity_successions', accessReviews: 'identity_access_reviews', offboardings: 'identity_offboardings',
  ovPacks: 'oversight_packs', ovDisclosures: 'oversight_disclosures', ovAccessReviews: 'oversight_access_reviews',
  moduleRequests: 'registry_module_requests', moduleImpacts: 'registry_module_impacts', templeProfiles: 'registry_temple_profiles', templeLogos: 'registry_temple_logos', stayChanges: 'stay_changes',
  festivalBroadcasts: 'festival_broadcasts', festivalAnnouncements: 'festival_announcements', festivalPriceLists: 'festival_price_lists', festivalSales: 'festival_sales',
  festivalCounterCloses: 'festival_counter_closes', festivalJournal: 'festival_journal', festivalFeeds: 'festival_feeds', festivalFeedReadings: 'festival_feed_readings',
  festivalCalendarReviews: 'festival_calendar_reviews', festivalForecasts: 'festival_forecasts', festivalReferrals: 'festival_referrals',
  ritualRates: 'ritual_rates', ritualStatements: 'ritual_remuneration_statements', ritualPayClaims: 'ritual_pay_claims', ritualEndowmentLinks: 'ritual_endowment_links',
  ritualMaterialProfiles: 'ritual_material_profiles', ritualMaterialIssues: 'ritual_material_issues', ritualJournal: 'ritual_journal',
  bankStatements: 'bank_statements', bankLines: 'bank_statement_lines', helperSuggestions: 'assistive_suggestions', foodEvidence: 'food_compliance_evidence', quotationFiles: 'procurement_quotation_files', emergencyPolicies: 'procurement_emergency_policies', emergencyPurchases: 'procurement_emergency_purchases', foodCompliance: 'food_compliance', foodSettings: 'food_settings', kitchenEntries: 'kitchen_entries', mealSponsors: 'meal_sponsors',
  sanitationAreas: 'sanitation_areas', sanitationChecklists: 'sanitation_checklists', sanitationRounds: 'sanitation_rounds', sanitationSeries: 'sanitation_series',
  sanitationActions: 'sanitation_corrective_actions', sanitationEvidence: 'sanitation_evidence',
  sanitationContracts: 'sanitation_contracts', sanitationInvoices: 'sanitation_invoices', sanitationItems: 'sanitation_items', sanitationMoves: 'sanitation_stock_moves',
  sanitationSensors: 'sanitation_sensors', sanitationReadings: 'sanitation_sensor_readings', sanitationReports: 'sanitation_public_reports', sanitationShifts: 'sanitation_shifts', sanitationRecords: 'sanitation_records',
  govCases: 'governance_cases', govCourtOrders: 'governance_court_orders', govDirections: 'governance_directions', govCommittees: 'governance_committees',
  govAppointments: 'governance_appointments', govResolutions: 'governance_resolutions', govMeetings: 'governance_meetings', govInspections: 'governance_inspections', govFindings: 'governance_findings',
  staffOrg: 'staff_org', staffDelegations: 'staff_delegations', staffWorkers: 'staff_workers', staffShifts: 'staff_shifts', staffAttendance: 'staff_attendance', staffPayroll: 'staff_payroll', staffBudgets: 'staff_budgets', labourBudgets: 'contract_labour_budgets', labourEngagements: 'contract_labour_engagements',
  festivals: 'festival_plans', festivalShifts: 'festival_shifts', festivalStaffDays: 'festival_staff_days', festivalCounts: 'festival_counts', festivalActions: 'festival_queue_actions',
  instHalls: 'institutional_halls', instHallDays: 'institutional_hall_days', instProgrammes: 'institutional_programmes', instPublications: 'institutional_publications', instCourses: 'institutional_courses',
  instEnrolments: 'institutional_enrolments', instSessions: 'institutional_sessions', instAnimals: 'institutional_animals', instFeed: 'institutional_feed', instProduce: 'institutional_produce',
  instSponsorships: 'institutional_sponsorships', instSchemes: 'institutional_schemes', instApplications: 'institutional_applications', instAffiliates: 'institutional_affiliates',
  instCards: 'institutional_public_cards', instJournal: 'institutional_journal',
  ovFlags: 'oversight_flags', ovRemediations: 'oversight_remediations', ovVisits: 'oversight_visits', ovExports: 'oversight_exports',
  festivalIncidents: 'festival_incidents', festivalNotices: 'festival_notices', festivalRequests: 'festival_sanitation_requests', festivalDepartures: 'festival_departures', festivalReviews: 'festival_reviews',
  tenderVendors: 'tender_vendors', tenders: 'tenders', tenderBids: 'tender_bids', worksContracts: 'works_contracts', worksAmendments: 'works_amendments',
  worksMeasurements: 'works_measurements', worksBills: 'works_bills',
  amenityPoints: 'amenity_points', amenityDeposits: 'amenity_deposits', amenityHandovers: 'amenity_handovers', amenityVisits: 'amenity_visits', amenitySlots: 'amenity_tonsure_slots',
  amenityAppointments: 'amenity_tonsure_appointments', amenityVehicles: 'amenity_parking_passes', amenityServices: 'amenity_vehicle_services', amenityServiceDays: 'amenity_vehicle_service_days',
  amenityServiceBookings: 'amenity_vehicle_service_bookings', refundApprovals: 'refund_approvals', amenityRoutes: 'amenity_routes', amenityJournal: 'amenity_journal',
  // Pre-GCP batch 6.
  ticketBookings: 'ticket_online_bookings', ticketQuotas: 'ticket_online_quotas', offeringRevisions: 'ticket_offering_revisions', offeringReReviews: 'ticket_offering_rereviews', ticketClosures: 'ticket_closures', ticketWaitlist: 'ticket_waitlist', queueTokens: 'queue_tokens', receiptTemplates: 'receipt_templates', givingIntents: 'giving_intents', givingPledges: 'giving_pledges', endowments: 'giving_endowments', sponsorships: 'giving_sponsorships', donationPrints: 'donation_prints', publicStays: 'public_stays', guestDocuments: 'guest_documents', roomDeposits: 'room_deposits', mealDispatches: 'meal_dispatches', publicAmenityBookings: 'public_amenity_bookings',
};
const hidden = { projection: { _id: 0 } };

export async function mongoHospitality(db: Db, evidence: Awaited<ReturnType<typeof mongoEvidence>>, clock: () => Date = () => new Date(),
  hooks: { beforeCommit?: (tx: HospitalityTx) => Promise<void> } = {}): Promise<HospitalityStore> {
  const coll = <K extends Kind>(kind: K) => db.collection(hospitalityCollections[kind]) as unknown as Collection<Document>;
  const counters = db.collection<{ _id: string; seq: number }>('hospitality_number_counters');
  await Promise.all((Object.keys(uniqueSets) as Kind[]).flatMap(kind => uniqueSets[kind].map(fields => coll(kind).createIndex(
    Object.fromEntries(fields.map(f => [f, 1])), { unique: true, name: 'unique_' + fields.join('_'), ...(fields.length > 1 || fields[0] !== keyField[kind]
      ? { partialFilterExpression: Object.fromEntries(fields.map(f => [f, { $exists: true }])) } : {}) }))));
  await Promise.all([
    coll('floatRequests').createIndex({ institution: 1, day: 1, pending: 1 }),
    coll('bookings').createIndex({ institution: 1, checkIn: 1 }), coll('bookings').createIndex({ institution: 1, status: 1, checkOut: 1 }),
    coll('bookings').createIndex({ institution: 1, 'guest.phone': 1 }), coll('nights').createIndex({ institution: 1, date: 1 }),
    coll('slots').createIndex({ institution: 1, date: 1 }), coll('coupons').createIndex({ institution: 1, date: 1 }), coll('coupons').createIndex({ slotId: 1 }),
    coll('rates').createIndex({ target: 1, status: 1 }), coll('rooms').createIndex({ roomTypeId: 1 }), coll('tasks').createIndex({ institution: 1, status: 1 }),
    coll('lots').createIndex({ ingredientId: 1, status: 1 }), coll('batches').createIndex({ slotId: 1 }), coll('payments').createIndex({ status: 1, expiresAt: 1 }),
    coll('journal').createIndex({ institution: 1, businessDay: 1 }), coll('guestIds').createIndex({ status: 1, retainUntil: 1 }), coll('rules').createIndex({ rule: 1, status: 1 }), coll('changes').createIndex({ templeId: 1, status: 1 }), coll('blocks').createIndex({ institution: 1, status: 1 }),
    coll('purchaseRequests').createIndex({ institution: 1, status: 1 }), coll('goodsReceipts').createIndex({ requestId: 1 }), coll('storeIssues').createIndex({ storesLotId: 1 }),
    coll('assets').createIndex({ institution: 1, status: 1 }), coll('assetVerifications').createIndex({ assetId: 1 }), coll('assetEvidence').createIndex({ assetId: 1, status: 1 }),
    coll('workOrders').createIndex({ institution: 1, status: 1 }), coll('workOrders').createIndex({ assetId: 1 }),
    coll('properties').createIndex({ institution: 1, seq: 1 }), coll('leases').createIndex({ institution: 1, status: 1 }), coll('leases').createIndex({ propertyId: 1 }),
    coll('rentDemands').createIndex({ institution: 1, status: 1 }), coll('rentReceipts').createIndex({ demandId: 1 }), coll('rentReceipts').createIndex({ institution: 1, leaseId: 1 }),
    coll('estateJournal').createIndex({ institution: 1, businessDay: 1 }),
    coll('grievances').createIndex({ institution: 1, status: 1, responseDueAt: 1 }), coll('grievances').createIndex({ status: 1, 'resolution.at': 1 }),
    coll('ritualOccurrences').createIndex({ institution: 1, day: 1, status: 1 }), coll('ritualOccurrences').createIndex({ institution: 1, priestId: 1, day: 1 }),
    coll('ritualOccurrences').createIndex({ seriesId: 1 }), coll('ritualBookingOutcomes').createIndex({ institution: 1, occurrenceId: 1 }), coll('ritualPrasadaEntitlements').createIndex({ institution: 1, occurrenceId: 1 }), coll('ritualLeaves').createIndex({ institution: 1, personId: 1 }), coll('ritualConcessions').createIndex({ institution: 1, occurrenceId: 1 }), coll('ritualSubstitutions').createIndex({ institution: 1, occurrenceId: 1 }), coll('ritualDays').createIndex({ institution: 1, day: 1 }),
    coll('ritualOccurrences').createIndex({ impactPending: 1 }, { sparse: true }), coll('ritualSources').createIndex({ stateScope: 1, status: 1 }),
    coll('ritualQualifications').createIndex({ institution: 1, personId: 1 }), coll('ritualNotifications').createIndex({ status: 1, nextAttemptAt: 1 }),
    coll('ritualNotifications').createIndex({ institution: 1, recipient: 1, createdAt: -1 }), coll('ritualNotifications').createIndex({ consentKey: 1, status: 1 }),
    coll('sanitationRounds').createIndex({ institution: 1, day: 1 }), coll('sanitationRounds').createIndex({ institution: 1, status: 1 }), coll('sanitationRounds').createIndex({ areaId: 1, day: 1 }),
    coll('sanitationActions').createIndex({ institution: 1, status: 1 }), coll('sanitationActions').createIndex({ roundId: 1 }), coll('sanitationActions').createIndex({ workOrderId: 1 }, { sparse: true }),
    coll('sanitationEvidence').createIndex({ roundId: 1, status: 1 }), coll('sanitationInvoices').createIndex({ institution: 1, status: 1 }), coll('sanitationInvoices').createIndex({ status: 1, 'payout.nextAttemptAt': 1 }),
    coll('sanitationMoves').createIndex({ itemId: 1, at: 1 }), coll('sanitationMoves').createIndex({ roundId: 1 }, { sparse: true }), coll('sanitationReadings').createIndex({ sensorId: 1, seq: -1 }),
    coll('amenityPoints').createIndex({ institution: 1, kind: 1 }), coll('amenityDeposits').createIndex({ pointId: 1, status: 1 }), coll('amenityDeposits').createIndex({ institution: 1, status: 1 }),
    coll('amenityVisits').createIndex({ pointId: 1, inside: 1 }), coll('amenityAppointments').createIndex({ pointId: 1, day: 1 }), coll('amenityAppointments').createIndex({ institution: 1, status: 1 }),
    coll('amenityVehicles').createIndex({ pointId: 1, status: 1 }), coll('amenityServiceBookings').createIndex({ serviceId: 1, day: 1 }), coll('amenityHandovers').createIndex({ pointId: 1, createdAt: -1 }),
    coll('festivals').createIndex({ institution: 1, status: 1 }), coll('festivalShifts').createIndex({ festivalId: 1, day: 1 }), coll('festivalCounts').createIndex({ festivalId: 1, zone: 1, at: -1 }),
    coll('festivalIncidents').createIndex({ festivalId: 1, status: 1 }), coll('festivalIncidents').createIndex({ institution: 1, status: 1 }), coll('festivalNotices').createIndex({ festivalId: 1, topic: 1 }),
    coll('festivalRequests').createIndex({ festivalId: 1, status: 1 }), coll('festivalDepartures').createIndex({ festivalId: 1 }), coll('festivalActions').createIndex({ festivalId: 1, at: -1 }),
    coll('sanitationContracts').createIndex({ institution: 1, status: 1 }), coll('sanitationChecklists').createIndex({ institution: 1, code: 1, status: 1 }),
    coll('govCases').createIndex({ institution: 1, status: 1 }), coll('govCases').createIndex({ stateScope: 1, docket: 1, status: 1 }),
    coll('govCourtOrders').createIndex({ institution: 1, status: 1 }), coll('govDirections').createIndex({ institution: 1, status: 1, dueOn: 1 }), coll('govDirections').createIndex({ sourceId: 1 }),
    coll('govResolutions').createIndex({ institution: 1, status: 1 }), coll('govMeetings').createIndex({ institution: 1, date: 1 }), coll('govFindings').createIndex({ institution: 1, status: 1, dueOn: 1 }), coll('govInspections').createIndex({ institution: 1, visitedOn: 1 }),
    coll('staffShifts').createIndex({ institution: 1, date: 1 }), coll('staffAttendance').createIndex({ institution: 1, date: 1 }), coll('staffDelegations').createIndex({ institution: 1, status: 1 }),
    coll('govCommittees').createIndex({ institution: 1, status: 1 }),
    coll('instHallDays').createIndex({ institution: 1, day: 1 }), coll('instProgrammes').createIndex({ institution: 1, day: 1 }), coll('instProgrammes').createIndex({ hallId: 1, day: 1 }),
    coll('instEnrolments').createIndex({ courseId: 1, status: 1 }), coll('instSessions').createIndex({ courseId: 1, day: 1 }), coll('instAnimals').createIndex({ institution: 1, status: 1 }),
    coll('instFeed').createIndex({ institution: 1, day: 1 }), coll('instProduce').createIndex({ institution: 1, day: 1 }), coll('instSponsorships').createIndex({ institution: 1, to: 1 }),
    coll('instApplications').createIndex({ schemeId: 1, status: 1 }), coll('instApplications').createIndex({ institution: 1, status: 1 }), coll('instCards').createIndex({ institution: 1, status: 1 }),
    coll('instCards').createIndex({ sourceId: 1, status: 1 }), coll('instJournal').createIndex({ institution: 1, businessDay: 1 }), coll('instAffiliates').createIndex({ institution: 1, reviewDue: 1 }),
    coll('ovFlags').createIndex({ institution: 1, status: 1 }), coll('ovFlags').createIndex({ stateScope: 1, jurisdiction: 1, status: 1 }), coll('ovRemediations').createIndex({ flagId: 1 }),
    coll('ovRemediations').createIndex({ institution: 1, status: 1, dueOn: 1 }), coll('ovVisits').createIndex({ flagId: 1 }), coll('ovVisits').createIndex({ institution: 1, status: 1, scheduledOn: 1 }),
    coll('ovExports').createIndex({ stateScope: 1, requestedBy: 1 }),
    coll('tenders').createIndex({ institution: 1, status: 1 }), coll('tenderBids').createIndex({ tenderId: 1, status: 1 }), coll('worksContracts').createIndex({ institution: 1, status: 1 }),
    coll('worksMeasurements').createIndex({ contractId: 1, status: 1 }), coll('worksBills').createIndex({ contractId: 1, status: 1 }), coll('worksAmendments').createIndex({ contractId: 1 }),
  ]);
  const transaction = transactionRunner(db);
  const byKey = <K extends Kind>(kind: K, key: string) => ({ [keyField[kind]]: key });
  const update = (unset?: string[], set: object = {}) => ({ ...(Object.keys(set).length ? { $set: set } : {}), ...(unset?.length ? { $unset: Object.fromEntries(unset.map(f => [f, ''])) } : {}) });
  const tx = (session: ClientSession): HospitalityTx => ({
    now: () => clock(),
    get: async (kind, key) => (await coll(kind).findOne(byKey(kind, key), { ...hidden, session })) as never,
    find: async (kind, filter) => (await coll(kind).find(mongoFilter(filter), { ...hidden, session }).limit(5000).toArray()) as never,
    // A duplicate-key error aborts the whole server-side transaction, so a duplicate is detected by reading first (in the transaction's
    // snapshot). A competitor that commits after the snapshot makes the insert fail; the transaction is then retried from the start
    // (DuplicateAfterSnapshot below), and the retry sees the competitor's document and returns 'duplicate' without aborting.
    async insert(kind, doc) {
      const d = doc as Record<string, unknown>;
      for (const fields of uniqueSets[kind]) {
        if (!fields.every(f => d[f] !== undefined)) continue;
        if (await coll(kind).findOne(Object.fromEntries(fields.map(f => [f, d[f]])), { session, projection: { _id: 1 } })) return 'duplicate';
      }
      try { await coll(kind).insertOne({ ...(doc as object) }, { session, forceServerObjectId: true }); return 'saved'; }
      catch (error) { if (error instanceof MongoServerError && error.code === 11000) throw new DuplicateAfterSnapshot(); throw error; }
    },
    async update(kind, key, expect, set, unset) {
      const change = update(unset, set as object);
      if (!Object.keys(change).length) return !!await coll(kind).findOne({ ...byKey(kind, key), ...mongoFilter(expect) }, { session, projection: { _id: 1 } });
      return (await coll(kind).updateOne({ ...byKey(kind, key), ...mongoFilter(expect) }, change, { session })).matchedCount === 1;
    },
    async updateMany(kind, keys, expect, set, unset) {
      const change = update(unset, set as object);
      const filter = { [keyField[kind]]: { $in: keys }, ...mongoFilter(expect) };
      if (!Object.keys(change).length) return coll(kind).countDocuments(filter, { session });
      return (await coll(kind).updateMany(filter, change, { session })).matchedCount;
    },
    async nextNumber(institution, series) {
      // 64-bit counter: MongoDB refuses an $inc past 2^63-1 and a number past 2^53-1 is refused here, so a series never wraps or repeats (Phase 5).
      const next = await counters.findOneAndUpdate({ _id: institution + '|' + series }, { $inc: { seq: Long.fromNumber(1) } },
        { upsert: true, returnDocument: 'after', promoteLongs: false, session }).catch(error => { throw /Failed to apply \$inc/.test(String((error as Error)?.message)) ? new Error('receipt_series_exhausted') : error; });
      const seq = next!.seq as unknown;
      const value = Long.isLong(seq) ? seq.toBigInt() : BigInt(seq as number);
      if (value < 1n || value > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('receipt_series_exhausted');
      return Number(value);
    },
    async append(event) { await evidence.append(event, session); },
  });
  return {
    async transact(run) {
      for (let attempt = 0; ; attempt++) {
        try { return await transaction(async session => { const t = tx(session); const result = await run(t); await hooks.beforeCommit?.(t); return result; }); }
        catch (error) { if (error instanceof DuplicateAfterSnapshot && attempt < 5) continue; throw error; }
      }
    },
    get: async (kind, key) => (await coll(kind).findOne(byKey(kind, key), hidden)) as Kinds[typeof kind] | null as never,
    find: async (kind, filter, limit = 5000) => (await coll(kind).find(mongoFilter(filter), hidden).limit(limit).toArray()) as never,
    async record(event) { await evidence.append(event); },
  };
}

// Temple workforce for module 8 custodian and assignee choices: enabled staff accounts holding an assignment at the institution (bounded).
export const mongoWorkforce = (db: Db): Workforce => async institution => (await db.collection('staff_accounts')
  .find({ enabled: true, 'assignments.institution': institution }, { projection: { _id: 0, personId: 1, enabled: 1, assignments: 1, developmentTester: 1, suspended: 1 } }).toArray()) as never;
