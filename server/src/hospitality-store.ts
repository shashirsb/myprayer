// Accommodation and food/prasada records and the store contract shared by the in-memory store (dev/hospitality.ts) and MongoDB
// (src/hospitality-mongo.ts). Same rules as the fund-collection store: every state change is a conditional write inside one transaction with
// its evidence (both commit or neither does), and the uniqueness rules are declared once here and enforced by partial unique indexes in
// MongoDB and by the same checks in memory. Inventory counters (room nights, service-slot capacity) carry a version: a write applies only to
// the version it read, so two concurrent bookings of the last room cannot both succeed.
import type { EvidenceInput } from './evidence.ts';
import type { ModuleState } from './registry.ts';
import type { InstAffiliate, InstAnimal, InstApplication, InstCard, InstCourse, InstEnrolment, InstFeed, InstHall, InstHallDay, InstProduce, InstProgramme, InstPublication, InstScheme, InstSession, InstSponsorship } from './institutional-store.ts';

// 'grievances' (module 10) reuses the same per-temple, two-person Ministry enablement; it has no rates, payments or journal.
// 'rituals' (module 11, calendar and ritual fulfilment) uses the same gate; production activation needs every CR rule decided by the department.
// 'sanitation' (module 12, cleanliness and sanitation) uses the same gate; production activation needs every SN rule decided by the department.
// 'governance' (module 17) uses the same gate; production activation needs every GV rule decided.
// Module 19 (Institutional Extensions) adds six opt-in capabilities on the same gate: 'mantapa', 'publications', 'education', 'goshala', 'scholarships'
// and 'affiliates'; production activation needs every IN rule decided by the department.
import type { FestivalAnnouncement, FestivalBroadcast, FestivalCalendarReview, FestivalCounterClose, FestivalFeed, FestivalFeedReading, FestivalForecast, FestivalPriceList, FestivalReferral, FestivalSale } from './festival-extensions-store.ts';
import type { RitualEndowmentLink, RitualMaterialIssue, RitualMaterialProfile, RitualPayClaim, RitualRate, RitualStatement, RitualWindow } from './ritual-ops-store.ts';
import type { DonationPrint, Endowment, PublicStay, GuestDocument, RoomDeposit, MealDispatch, PublicAmenityBooking, GivingIntent, GivingPledge, Sponsorship, OfferingReReview, OfferingRevision, QueueToken, ReceiptTemplate, TicketBooking, TicketClosure, TicketQuota, TicketWaitlist } from './devotee-store.ts';
export const hospitalityModules = ['accommodation', 'prasada', 'grievances', 'rituals', 'sanitation', 'festivals', 'governance', 'amenities', 'heritage', 'tenders', 'oversight', 'estate', 'mantapa', 'publications', 'education', 'goshala', 'scholarships', 'affiliates', 'procurement', 'maintenance', 'onlinebooking'] as const;
import type { DeityDay, DeityVisit, HomeDeity } from './deity-visits.ts';
export type HospitalityModule = typeof hospitalityModules[number];
export type AppliedPolicy = { version: string; source: string };
export type RecordedPayment = { mode: 'cash' | 'upi' | 'card'; reference?: string; source: 'recorded_offline'; amountMinor: number }
  // Online payment through the provider seam (src/hospitality-payments.ts): the order ID; captured only by a verified provider callback.
  | { mode: 'online'; source: 'provider'; orderId: string; amountMinor: number; reference?: string; providerRef?: string; capturedAt?: string };
export type HistoryEntry = { at: string; by: string; action: string; detail?: Record<string, string | number | boolean> };

// Per-temple module setting (key `{templeId}|{module}`), decided by two Ministry people as the fund module is.
export type ModuleSetting = { key: string; templeId: string; module: HospitalityModule; stateScope: string; jurisdiction: string; state: ModuleState; version: number;
  updatedAt: string; lastChangeId?: string; synthetic?: boolean };
export type ModuleChange = {
  id: string; templeId: string; module: HospitalityModule; moduleKey: string; stateScope: string; jurisdiction: string; from: ModuleState; to: ModuleState; baseVersion: number;
  reason: string; proposedBy: string; proposedAt: string; status: 'pending' | 'approved' | 'rejected'; pending?: true;
  decidedBy?: string; decidedAt?: string; decisionReason?: string; authorityReference?: string; synthetic?: boolean;
  aboveLimit?: true;   // set on a view only: above the viewer's limit, so the Executive Officer decides it
};

// Rate revision for a paid room type or paid offering (tariff convention: proposed by `tariff.propose`, approved by an independent
// `tariff.approve` holder with a current authority instrument; one IST start date; the latest approved revision whose date has arrived applies).
export type RateRevision = {
  id: string; institution: string; jurisdiction?: string; module: HospitalityModule; target: string; targetName: string; amountMinor: number; effectiveFrom: string;
  reason: string; status: 'pending' | 'approved' | 'rejected'; pending?: true; proposedBy: string; proposedAt: string;
  decidedBy?: string; decidedAt?: string; decisionReason?: string; authorityReference?: string; synthetic?: boolean;
  aboveLimit?: true;   // set on a view only: above the viewer's limit, so the Executive Officer decides it
  via?: 'governance';   // approved through the Executive Officer then District Commissioner route (Phase 6 pilot)
};

// ---- Accommodation ----
export type Facility = { id: string; institution: string; jurisdiction?: string; code: string; name: string; location: string; status: 'active' | 'retired';
  createdBy: string; createdAt: string; synthetic?: boolean;
  // Phase 5: how the stay day runs at this guest house. fixed = check-in and check-out at set clock times (default 12:00 to 12:00); rolling = 24 hours from the allotted time.
  dayModel?: { mode: 'fixed' | 'rolling'; checkInTime: string; checkOutTime: string; turnaroundMinutes: number } };
export type RoomType = {
  id: string; institution: string; jurisdiction?: string; facilityId: string; code: string; name: string; units: number; maxGuests: number; charge: 'free' | 'paid';
  status: 'active' | 'retired'; version: number; createdBy: string; createdAt: string; history: HistoryEntry[]; synthetic?: boolean;
  // Phase 5: AC or non-AC, sold per room or per bed (dormitory), accessible, amenities, and the online state (set only by an approved StayChange).
  climate?: 'ac' | 'non_ac'; sold?: 'room' | 'bed'; accessible?: boolean; amenities?: string; online?: { enabled: boolean; suspended?: { at: string; by: string; reason: string }; decidedAt?: string };
};
// One counter per room type and IST night (key `{roomTypeId}|{date}`). booked + blocked never exceeds the room type's units.
export type RoomNight = { key: string; institution: string; roomTypeId: string; date: string; booked: number; blocked: number; version: number };
// Red Team Phase 5: one governed change of the accommodation module, always proposed by the module administrator (or the EO), approved by the EO and then the
// District Commissioner. kind: online = a kind of room offered on the temple website; cancel_policy = a versioned cancellation and refund policy;
// comp_limits = how many nights and how much value the EO may approve alone; complimentary = one free or concession stay (the booking is made from it).
// What a cancellation refunds. Percentages are of the amount paid. ladder (empty and off by default) refunds by days before arrival when enabled and no fixed rule applies.
export type CancelRules = { beforeArrivalDay: 'full' | 'none'; arrivalDay: 'full' | 'none'; noShow: 'full' | 'none'; templeBeforeCheckIn: 'full'; templeInterrupt: 'unused'; earlyDeparture: 'none' | 'unused';
  ladderEnabled: boolean; ladder: { minDaysBefore: number; refundPercent: number }[] };
export const defaultCancelRules: CancelRules = { beforeArrivalDay: 'full', arrivalDay: 'none', noShow: 'none', templeBeforeCheckIn: 'full', templeInterrupt: 'unused', earlyDeparture: 'none', ladderEnabled: false, ladder: [] };
export type StayChangeKind = 'online' | 'online_meal' | 'cancel_policy' | 'comp_limits' | 'complimentary' | 'closure' | 'deposits' | 'channel_limits' | 'meal_tariff' | 'tariff_route' | 'online_deity';
export type StayChange = {
  id: string; institution: string; jurisdiction?: string; kind: StayChangeKind; subject: string; requestKey: string; payload: Record<string, unknown>;
  status: 'proposed' | 'eo_approved' | 'approved' | 'rejected' | 'withdrawn' | 'used' | 'superseded';
  proposedBy: string; proposedAt: string; reason: string; ownByEo?: true; needsDc: boolean; effectiveFrom?: string; version?: number;
  eo?: { by: string; at: string; reason: string; reference?: string }; dc?: { by: string; at: string; reason: string; reference?: string }; rejected?: { by: string; at: string; reason: string; stage: 'eo' | 'dc' };
  history: HistoryEntry[]; synthetic?: boolean;
};
export type BookingStatus = 'awaiting_payment' | 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled' | 'expired';
export type StayReceipt = { number: string; series: string; seq: number; kind: 'payment' | 'extension' | 'refund' | 'deposit' | 'deposit_return'; amountMinor: number; mode: string; at: string; by: string; reference?: string; copies: number; lastCopyAt?: string };
export type StayDeposit = { amountMinor: number; mode: string; collectedAt: string; collectedBy: string; status: 'held' | 'disputed' | 'returned'; deductedMinor: number; returnedMinor: number; returnedAt?: string; returnedBy?: string;
  deductions: { id: string; amountMinor: number; reason: string; askedBy: string; askedAt: string; status: 'pending' | 'approved' | 'rejected' | 'disputed'; decidedBy?: string; decidedAt?: string; decisionReason?: string }[] };
export type RoomBooking = {
  id: string; institution: string; jurisdiction?: string; registryCode: string; templeName: string; series: string; seq: number; number: string;
  requestKey: string; fingerprint: string; facilityId: string; facilityName: string; roomTypeId: string; roomTypeName: string;
  checkIn: string; checkOut: string; nights: string[]; rooms: number; guests: number;
  // Guest contact for the front desk. Shown masked in lists; never written to evidence, logs or the reporting mart.
  guest: { name: string; phone: string }; guestDisplay: string;
  charge: 'free' | 'paid'; nightlyRates: { date: string; amountMinor: number; rateId: string }[]; amountMinor: number; payment?: RecordedPayment;
  status: BookingStatus; counter?: string; bookedBy: string; bookedAt: string; businessDay: string;
  checkedIn?: { at: string; by: string; roomLabels: string[] }; checkedOut?: { at: string; by: string; early: boolean; late: boolean; released: string[] };
  cancelled?: { at: string; by: string; reason: string; kind: 'cancelled' | 'no_show' | 'temple' | 'interrupted'; refundDueMinor: number; released: string[]; policyVersion?: number; refundPercent?: number };
  // Phase 5: the cancellation policy version in force when the booking was made (never reduced afterwards), extensions, a complimentary approval, the public check reference, room moves.
  cancelPolicy?: { changeId: string | null; version: number; rules: CancelRules };
  // Phase 5 round 2: a stay made at a guest house on the rolling 24-hour day. It holds the room from startAt to endAt (+ the cleaning gap) by time, not by calendar night; the model at booking time stays with the booking.
  rolling?: { startAt: string; endAt: string; turnaroundMinutes: number; arrivalTime: string };
  // Phase 5 round 2: accommodation receipts, their own numbered series (ACR-year), one per payment or refund; a reprint is a counted copy and never a new payment.
  receipts?: StayReceipt[];
  rescheduled?: { at: string; by: string; from: { checkIn: string; checkOut: string }; reason: string }[];
  // Optional guest deposit, held apart from income. Deductions need the EO; the rest is returned once.
  deposit?: StayDeposit;
  extensions?: { at: string; by: string; from: string; to: string; addedNights: string[]; addedMinor: number; payment?: RecordedPayment }[];
  complimentary?: { changeId: string; valueMinor: number; kind: 'free' | 'concession' };
  verifyRef?: string;
  roomMoves?: { at: string; by: string; from: string; to: string; reason: string }[];
  // Rooms (housekeeping units) occupied by this stay, set at check-in when the room type has registered rooms.
  roomIds?: string[]; paymentExpiresAt?: string; expired?: { at: string; released: string[]; reason: string };
  history: HistoryEntry[]; version: number; policy: AppliedPolicy; synthetic?: boolean;
};
// A block takes rooms out of sale for maintenance or reserved use; it needs an independent `room.block.approve` decision.
export type RoomBlock = {
  id: string; institution: string; jurisdiction?: string; roomTypeId: string; roomTypeName: string; from: string; to: string; nights: string[]; units: number; reason: string;
  status: 'pending' | 'active' | 'rejected' | 'released'; requestedBy: string; requestedAt: string; decidedBy?: string; decidedAt?: string; decisionReason?: string;
  // Same-person rule: the requester also approves room blocks, so the EO decides (src/escalation.ts).
  escalation?: import('./escalation.ts').Escalation;
  authorityReference?: string; releasedBy?: string; releasedAt?: string; synthetic?: boolean;
};

// ---- Food / prasada ----
export type ServiceClass = 'free_annadanam' | 'free_prasada' | 'sponsored_annadanam' | 'paid_prasada' | 'seva_linked' | 'complimentary';
export type Offering = {
  id: string; institution: string; jurisdiction?: string; code: string; name: string; kind: 'prasada' | 'meal'; unit: string; charge: 'free' | 'paid'; perReservationLimit: number;
  status: 'active' | 'retired'; createdBy: string; createdAt: string; synthetic?: boolean;
  // Phase 6: a batch of this item cannot be released until a laboratory result of 'passed' is recorded (set from an approved policy, never assumed).
  labRequired?: boolean;
  // Phase 6 online eligibility: the administrator asks, the EO approves, the DC approves (stay governance, kind online_meal); the EO may suspend at once. Absent = not online.
  online?: { enabled: boolean; decidedAt: string; suspended?: { at: string; by: string; reason: string } };
  // Phase 6 catalogue: Kannada name, how it is packed, a daily production/distribution limit across all its serving times, and the service class that
  // decides how it is counted financially (free Annadanam and free prasada never create sales revenue; sponsored links a Fund Collection reference;
  // seva-linked is part of an existing seva; complimentary is a priced item given free under an approved concession).
  nameKn?: string; packageSize?: string; dailyLimit?: number; serviceClass?: ServiceClass;
  // Approved shelf life (hours from preparation). Proposed by the administrator, approved by a different tariff approver; none is assumed.
  shelfLife?: { hours: number; reference: string; status: 'proposed' | 'approved' | 'rejected'; proposedBy: string; proposedAt: string; decidedBy?: string; decidedAt?: string; decisionReason?: string };
};
// Service slot: one offering on one IST date and time window, with its capacity (stock). allocated + 0 never exceeds capacity.
export type ServiceSlot = {
  id: string; institution: string; jurisdiction?: string; offeringId: string; offeringName: string; date: string; start: string; end: string;
  capacity: number; allocated: number; fulfilled: number; version: number; status: 'open' | 'closed'; createdBy: string; createdAt: string; history: HistoryEntry[]; synthetic?: boolean;
  // Phase 6 sittings: how people are let in. 'open' (the default for free meals) takes an anonymous headcount and also allows coupons; 'token' needs a free
  // token (coupon) per person; 'coupon' (the earlier behaviour) is coupons only. `session` names the meal (breakfast, lunch...), `expectedDevotees` is the plan.
  entry?: 'open' | 'token' | 'coupon'; session?: string; expectedDevotees?: number;
  headcount?: { id: string; requestKey: string; count: number; at: string; by: string; counter?: string; batches?: { batchId: string; batchCode: string; quantity: number }[] }[];
};
export type CancelCause = 'devotee' | 'temple_non_supply' | 'suspect_batch' | 'duplicate_payment';
export type CouponStatus = 'awaiting_payment' | 'reserved' | 'partially_fulfilled' | 'fulfilled' | 'cancelled' | 'expired';
export type Coupon = {
  id: string; institution: string; jurisdiction?: string; registryCode: string; templeName: string; series: string; seq: number; number: string;
  requestKey: string; fingerprint: string; slotId: string; offeringId: string; offeringName: string; kind: Offering['kind']; unit: string; date: string; window: string;
  quantity: number; fulfilledQuantity: number; charge: 'free' | 'paid'; unitAmountMinor: number; amountMinor: number; rateId?: string; payment?: RecordedPayment;
  status: CouponStatus; counter?: string; issuedBy: string; issuedRole: string; issuedAt: string; businessDay: string;
  fulfilments: { id: string; requestKey: string; quantity: number; at: string; by: string; counter?: string; batches?: { batchId: string; batchCode: string; quantity: number }[] }[];
  cancelled?: { at: string; by: string; reason: string; releasedQuantity: number; refundDueMinor: number; cause?: CancelCause; policy?: string };
  // Phase 6: a paid or free coupon whose service ended without being collected. No automatic refund; the Executive Officer may approve ONE re-issue.
  uncollected?: { at: string; by: string; quantity: number; reissued?: { at: string; by: string; reason: string; couponId: string; number: string } };
  reissueOf?: { couponId: string; number: string; by: string; reason: string };
  paymentExpiresAt?: string; expired?: { at: string; releasedQuantity: number; reason: string };
  // The temple's verified food registration or licence number on the day a PAID coupon was issued (printed on the receipt); absent when none was verified.
  fssaiNumber?: string;
  // Phase 6 round 2: a seva-linked coupon carries the seva booking or ticket number it belongs to (one coupon per reference); a complimentary coupon is a priced item given free
  // under an Executive Officer's concession reference, with the value it would have cost (not income).
  entitlement?: { kind: 'seva' | 'complimentary'; reference: string; valueMinor?: number; entitlementId?: string };
  // Phase 6 round 2: the private reference for the public check page; authorised reprints (same number, no new income); a payment reversed by the provider or bank after the coupon was paid.
  verifyRef?: string; reprints?: { n: number; at: string; by: string; reason: string }[]; paymentReversed?: { at: string; by: string; reason: string; amountMinor: number; servedQuantity: number; releasedQuantity: number };
  // Phase 6 basket: several items bought together share one order number, one payment (same mode and reference) and, online, one provider order held
  // by the lead coupon. Each line keeps its own coupon, quantity, amount, stock, fulfilment and refund, so quantities and money reconcile per item.
  basket?: { orderId: string; orderNumber: string; lead: boolean; lines: number; totalMinor: number };
  history: HistoryEntry[]; version: number; policy: AppliedPolicy; synthetic?: boolean;
};

// ---------------- Housekeeping (src/housekeeping.ts) ----------------
export type RoomStatus = 'ready' | 'occupied' | 'dirty' | 'cleaning' | 'inspection' | 'maintenance' | 'out_of_service';
export type Room = {
  id: string; institution: string; jurisdiction?: string; roomTypeId: string; roomTypeName: string; label: string; status: RoomStatus; version: number;
  bookingId?: string; outOfService?: { from: string; to: string; nights: string[]; reason: string; by: string; at: string }; fault?: { note: string; by: string; at: string };
  // Set while a critical sanitation failure in a linked accommodation area is open (module 12, SN-10): the room is not released as ready,
  // not checked into and not sold for tonight until the sanitation round closes after an independent reinspection.
  sanitationHold?: { areaId: string; areaCode: string; roundId: string; roundNumber: string; since: string };
  history: HistoryEntry[]; createdBy: string; createdAt: string; synthetic?: boolean;
};
export type TaskStatus = 'open' | 'assigned' | 'in_progress' | 'cleaned' | 'passed' | 'failed' | 'resolved' | 'cancelled';
export type HousekeepingTask = {
  id: string; institution: string; jurisdiction?: string; roomId: string; roomLabel: string; kind: 'turnover' | 'maintenance' | 'service'; sourceKey: string; bookingId?: string;
  // Work asked for while a guest is staying (cleaning the guest asked for, or a repair): the room stays occupied, the front desk names who does it,
  // and the task ends when that person marks it done. A repair still open at check-out keeps the room off sale until it is done.
  stay?: true;
  status: TaskStatus; assignedTo?: string; cleanedBy?: string; note?: string; version: number; createdBy: string; createdAt: string; updatedAt: string;
  // A maintenance task raised against a registered asset (M06-04 / M08-03): the asset work order that carries the repair. The task cannot be
  // completed until that order is signed off (closed) through the asset module's independent sign-off.
  workOrder?: { id: string; number: string; assetId: string; assetNumber: string; opened: boolean };
  history: HistoryEntry[]; synthetic?: boolean;
};

// ---------------- Food compliance and kitchen entry register (src/food-compliance.ts, Phase 6) ----------------
// A register of the temple's food registration or licence (FSSAI registration, licence, BHOG certificate...). It RECORDS what the temple holds and who verified
// it; it never certifies compliance, and a number entered here is only as genuine as the paper behind it. Test data is always synthetic.
export type FoodCompliance = {
  id: string; institution: string; jurisdiction?: string; kind: 'registration' | 'licence' | 'bhog' | 'other'; number: string; issuingAuthority: string; validFrom?: string; validTo?: string;
  reference?: string; appliesTo: string; verification: 'unverified' | 'verified' | 'rejected'; verifiedBy?: string; verifiedAt?: string; verificationNote?: string;
  evidenceExpected?: boolean; status: 'active' | 'superseded'; createdBy: string; createdAt: string; version: number; synthetic?: boolean;
};
// A scan or photo of the paper behind a registration or licence (Phase 6 round 3). Bytes live in private object storage; this keeps metadata only.
// Phase 7 round 2: emergency procurement under a provisional temple policy (src/emergency-procurement.ts).
export type EmergencyPolicy = { id: string; institution: string; jurisdiction?: string; requestKey: string; status: 'proposed' | 'approved' | 'rejected' | 'superseded'; eoLimitMinor: number; dcLimitMinor: number; reviewDays: number; splitWindowDays: number;
  provisional: true; reason: string; proposedBy: string; proposedAt: string; decidedBy?: string; decidedAt?: string; decisionReason?: string; authorityReference?: string; version: number; synthetic?: boolean };
export type EmergencyPurchase = { id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; policyId: string; item: string; vendor: string; reason: string; amountMinor: number; aggregateMinor: number; route: 'eo' | 'dc'; splitSuspected: boolean;
  status: 'pending' | 'approved' | 'rejected'; raisedBy: string; raisedAt: string; decidedBy?: string; decidedAt?: string; decisionReason?: string; authorityReference?: string; reviewDueOn: string;
  review?: { by: string; at: string; finding: 'justified' | 'not_justified'; reason: string; late: boolean }; version: number; synthetic?: boolean };
// Phase 7: the paper behind a quotation (private object storage, src/quotation-evidence.ts).
export type QuotationFile = { id: string; institution: string; jurisdiction?: string; quoteId: string; name: string; key: string; sha256: string; size: number; contentType: 'image/jpeg' | 'application/pdf'; uploadedBy: string; uploadedAt: string; synthetic?: boolean };
export type FoodEvidenceFile = { id: string; institution: string; jurisdiction?: string; recordId: string; name: string; key: string; sha256: string; size: number; contentType: 'image/jpeg' | 'application/pdf'; uploadedBy: string; uploadedAt: string; synthetic?: boolean };
// Per-temple food rules: what an expired, missing or unverified registration does ('warn' only shows it, 'block_paid' stops paid prasada, 'block_all' stops all food service),
// and whether the kitchen entry register must be used before cooking. Both are set by the approver and start permissive until a rule is confirmed.
export type FoodSettings = { id: string; institution: string; jurisdiction?: string; enforces: 'warn' | 'block_paid' | 'block_all'; kitchenEntryRequired: boolean; version: number; updatedBy: string; updatedAt: string; reason: string; synthetic?: boolean };
// Phase 6 round 2: a Fund Collection donation receipt linked to one sponsored-Annadanam serving. The donation and its revenue stay in Fund Collection; this record only says which
// service it paid for, so the donation is counted once. A receipt is linked to at most one live service (no duplicate recognition).
export type MealSponsorship = {
  id: string; institution: string; jurisdiction?: string; slotId: string; offeringId: string; offeringName: string; date: string; requestKey: string;
  receiptId: string; receiptNumber: string; fundId: string; fundName: string; amountMinor: number; donorKind: 'named' | 'anonymous'; donorDisplay?: string;
  status: 'linked' | 'reviewed' | 'moved' | 'released'; live?: true; linkedBy: string; linkedAt: string; reason: string;
  reviewed?: { by: string; at: string; served: number; note: string }; movedTo?: { sponsorship: string; slot: string; by: string; at: string; reason: string };
  movedFrom?: string; released?: { by: string; at: string; reason: string }; history: HistoryEntry[]; version: number; synthetic?: boolean;
};
export type KitchenEntry = {
  id: string; institution: string; jurisdiction?: string; who: string; whoKind: 'employee' | 'visitor'; personId?: string; purpose: string; supervisorId: string; enteredAt: string; day: string;
  exitedAt?: string; acknowledged: boolean; exception?: string; recordedBy: string; version: number; synthetic?: boolean;
};

// ---------------- Kitchen operations (src/kitchen.ts) ----------------
export type Ingredient = { id: string; institution: string; jurisdiction?: string; code: string; name: string; unit: 'g' | 'ml' | 'piece'; status: 'active' | 'retired';
  createdBy: string; createdAt: string; synthetic?: boolean };
export type StockLot = {
  id: string; institution: string; jurisdiction?: string; ingredientId: string; ingredientName: string; unit: Ingredient['unit']; lotCode: string; supplier: string;
  receivedQty: number; remaining: number; expiresOn: string; receivedBy: string; receivedAt: string; version: number; status: 'available' | 'depleted' | 'discarded';
  // Phase 6 round 2: where the ingredient came from (delivery note, stores issue, donation record) and the second person who counted it in. A lot with a source reference is not drawn into a batch until acknowledged.
  sourceReference?: string; ackRequired?: true; acknowledgement?: { by: string; at: string; counted: number; note: string };
  usage: { batchId: string; quantity: number; at: string }[]; discarded?: { quantity: number; reason: string; by: string; at: string };
  // Set when the lot was issued from stores (module 7): the stores lot it came from and every issue that added to it (receivedQty is their sum).
  source?: { kind: 'stores'; storesLotId: string; issues: { issueId: string; number: string; quantity: number; at: string }[] }; synthetic?: boolean;
};
export type ProductionPlan = {
  id: string; institution: string; jurisdiction?: string; slotId: string; offeringId: string; offeringName: string; date: string; shift: 'morning' | 'midday' | 'evening';
  plannedQty: number; menu: { ingredientId: string; ingredientName: string; unit: Ingredient['unit']; perUnit: number }[]; status: 'planned' | 'closed'; version: number;
  createdBy: string; createdAt: string; closed?: { at: string; by: string; produced: number; served: number; wasted: number; couponsServed: number; variance: number }; synthetic?: boolean;
};
export type ProductionBatch = {
  id: string; institution: string; jurisdiction?: string; planId: string; slotId: string; batchCode: string; producedQty: number; servedQty: number; wastedQty: number;
  bestBefore: string; lotsUsed: { lotId: string; lotCode: string; ingredientId: string; quantity: number; expiresOn: string }[]; producedBy: string; producedAt: string;
  wastage: { quantity: number; reason: string; by: string; at: string }[]; version: number; synthetic?: boolean;
  // Phase 6 quality release: a batch cannot be served or sold until a named verifier, other than its producer, releases it. A batch recorded
  // before this existed has no `quality` and counts as released. Taste and visual checks are operational checks, never proof of safety.
  quality?: BatchQuality;
};
export type BatchQuality = {
  status: 'pending_release' | 'released' | 'held' | 'rejected' | 'disposed'; checks?: { item: string; pass: boolean }[]; lab?: 'not_required' | 'pending' | 'passed' | 'failed';
  verifiedBy?: string; verifiedAt?: string; heldBy?: string; heldAt?: string; holdReason?: string; outcome?: string;
  trail: { at: string; by: string; action: string; reason?: string; detail?: Record<string, unknown> }[];
};

// ---------------- Online payments (src/hospitality-payments.ts) ----------------
export type PaymentOrderStatus = 'pending' | 'captured' | 'failed' | 'expired' | 'captured_late' | 'refund_pending' | 'refunded' | 'refund_failed';
export type PaymentOrder = {
  id: string; institution: string; jurisdiction?: string; target: 'booking' | 'coupon'; targetId: string; number: string; module: HospitalityModule;
  amountMinor: number; currency: 'INR'; status: PaymentOrderStatus; createdBy: string; createdAt: string; expiresAt: string; updatedAt: string; version: number;
  providerRef?: string; capturedAt?: string; reason?: string; settlementId?: string;
  refund?: { key: string; amountMinor: number; status: 'pending' | 'refunded' | 'failed'; providerRef?: string; requestedBy: string; at: string; error?: string };
  // Two approvals before an online refund is sent at an EO-final temple: a finance check (not the requester), then the Executive Officer.
  approval?: { kind: 'cancellation' | 'late_capture'; amountMinor: number; requestedBy: string; requestedAt: string; returnTo: 'captured' | 'captured_late';
    check?: { by: string; at: string }; decided?: { by: string; at: string; decision: 'approve' | 'reject'; reason: string } };
  history: HistoryEntry[]; synthetic?: boolean;
};
export type HospitalityPaymentEvent = { eventId: string; digest: string; orderId?: string; institution?: string; status?: 'captured' | 'failed'; amountMinor?: number;
  outcome: 'applied' | 'failed_recorded' | 'late_capture' | 'duplicate' | 'rejected'; reason?: string; receivedAt: string };

// ---------------- Accounting (src/hospitality-accounts.ts) ----------------
export type HospitalityJournalLine = { account: string; name: string; debitMinor: number; creditMinor: number };
export type HospitalityJournalEntry = {
  id: string; institution: string; jurisdiction?: string; sourceKey: string; kind: string; module: HospitalityModule | 'shared'; businessDay: string; postedAt: string; postedBy: string;
  lines: HospitalityJournalLine[]; totalMinor: number; refs: Record<string, string>; memo: string; mapVersion: string; exportId?: string; synthetic?: boolean;
};
export type CashDeposit = { id: string; institution: string; jurisdiction?: string; reference: string; amountMinor: number; depositedOn: string; recordedBy: string; recordedAt: string; synthetic?: boolean };
export type ProviderSettlement = {
  id: string; institution: string; jurisdiction?: string; reference: string; settledOn: string; grossMinor: number; feesMinor: number; netMinor: number; orderIds: string[];
  expectedMinor: number; status: 'matched' | 'exception'; recordedBy: string; recordedAt: string; synthetic?: boolean;
};
export type AccountsException = {
  id: string; institution: string; jurisdiction?: string; kind: 'settlement_mismatch' | 'late_capture' | 'refund_failed' | 'export_failed' | 'export_rejected'; sourceId: string; amountMinor: number;
  status: 'open' | 'resolved'; raisedAt: string; raisedBy: string; detail: string; resolvedBy?: string; resolvedAt?: string; resolution?: string; pending?: true; synthetic?: boolean;
};
export type AccountsMap = {
  id: string; institution: string; jurisdiction?: string; version: number; accounts: Record<string, string>; destination: 'local-sandbox' | 'departmental';
  status: 'proposed' | 'approved' | 'rejected'; pending?: true; proposedBy: string; proposedAt: string; reason: string; decidedBy?: string; decidedAt?: string; decisionReason?: string; synthetic?: boolean;
};
// SH-02 (pre-GCP batch 2): `journal` names the journal exported (absent = the hospitality journal); 'rejected' = the destination refused the batch
// on its content (not retried under the same key; corrected by reversal and a new export).
export type AccountsExport = { id: string; institution: string; key: string; entryIds: string[]; totalMinor: number; mapVersion: number; destination: string;
  journal?: 'amenity' | 'institutional'; status: 'sending' | 'sent' | 'failed' | 'rejected'; destinationRef?: string; error?: string; by: string; at: string; synthetic?: boolean };

// ---------------- Guest identity documents (src/guest-id.ts) ----------------
export type GuestIdRecord = {
  id: string; institution: string; jurisdiction?: string; bookingId: string; bookingNumber: string; docType: string; last4: string; numberDigest: string;
  sealed: { iv: string; tag: string; data: string; keyId: string }; purpose: string; capturedBy: string; capturedAt: string; retainUntil: string; ruleVersion: string;
  status: 'held' | 'purged'; purgedAt?: string; purgedBy?: string; version: number; synthetic?: boolean;
};

// ---------------- Printed slips (src/hospitality-slips.ts) ----------------
export type SlipJob = {
  id: string; institution: string; jurisdiction?: string; kind: 'booking' | 'coupon'; targetId: string; number: string; copy: number; source: 'original' | 'reprint';
  requestKey: string; counterId: string; printerId: string; status: 'sending' | 'printed' | 'failed_no_paper' | 'uncertain'; attempts: { n: number; outcome: string; at: string; error?: string }[];
  reprintId?: string; createdBy: string; createdAt: string; updatedAt: string; version: number; synthetic?: boolean;
};
export type SlipReprint = {
  id: string; institution: string; jurisdiction?: string; kind: 'booking' | 'coupon'; targetId: string; number: string; reason: string; requestedBy: string; requestedAt: string;
  status: 'pending' | 'approved' | 'rejected' | 'used'; pending?: true; decidedBy?: string; decidedAt?: string; decisionReason?: string; authorityReference?: string; synthetic?: boolean;
};

// ---------------- Pilot rules HX-1 … HX-8 (src/pilot-rules.ts) ----------------
export type PilotRuleVersion = {
  id: string; rule: string; version: number; text: string; parameters: Record<string, string | number | boolean | string[]>; stateScope: string; jurisdiction: string; scopeKey: string;
  status: 'proposed' | 'reviewed' | 'approved' | 'rejected' | 'superseded'; open?: true; proposedBy: string; proposedAt: string; proposalReason: string;
  review?: { by: string; at: string; recommendation: 'approve' | 'reject'; note: string };
  decision?: { by: string; at: string; outcome: 'approved' | 'rejected'; orderReference: string; orderDate: string; authority: string; note: string };
  synthetic?: boolean;
};

// ---------------- Procurement and stores (src/stores.ts, module 7) ----------------
// Procurement of any kind of goods (Shashi 2026-12-18, GK-1): a request is for a kitchen ingredient (no `goods`, the original flow: the stock goes
// to the kitchen lot) or for other goods the temple uses (bulbs, pooja items, cleaning supplies...), named in free text with its own unit; that
// stock is handed out to a person or place instead of the kitchen. `ingredientId` of other goods is a stable key ('goods:<kind>:<name>|<unit>').
export const goodsKinds = { electrical: 'Electrical and lighting (bulbs, wires, switches)', pooja: 'Pooja items (camphor, oil, wicks, flowers)', cleaning: 'Cleaning supplies',
  stationery: 'Stationery and office', hardware: 'Repairs and hardware', other: 'Other goods' } as const;
export type GoodsKind = keyof typeof goodsKinds;
export const goodsUnits = ['piece', 'packet', 'box', 'set', 'pair', 'roll', 'bundle', 'metre', 'litre', 'kg'] as const;
export type GoodsUnit = typeof goodsUnits[number];
export type StoresUnit = Ingredient['unit'] | GoodsUnit;
export type PurchaseRequestStatus = 'pending' | 'approved' | 'rejected' | 'partially_received' | 'received';
export type PurchaseRequest = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string;
  ingredientId: string; ingredientName: string; unit: StoresUnit; quantity: number; purpose: string; requiredBy: string; goods?: { kind: GoodsKind };
  // Phase 7: the department the purchase is for (any department may ask through a person who can raise requests); absent on older records.
  department?: string;
  status: PurchaseRequestStatus; requestedBy: string; requestedAt: string;
  decision?: { outcome: 'approved' | 'rejected'; by: string; at: string; reason: string; authorityReference: string };
  // Cumulative over every goods receipt against this request: received (= accepted + rejected) never exceeds quantity (PS-2);
  // status is 'received' once the received quantity reaches the approved quantity, whatever was rejected.
  receivedQty: number; acceptedQty: number; rejectedQty: number; receiptIds: string[];
  version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
  // Pre-GCP batch 4 (M07-01): set when the request was opened by an approved purchase order line (src/procurement.ts).
  order?: { id: string; number: string; line: number; rateMinor: number };
};
export type GoodsReceipt = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; requestId: string; requestNumber: string;
  ingredientId: string; ingredientName: string; unit: StoresUnit; supplier: string; supplierRef: string; supplierLot: string; expiresOn?: string; goods?: { kind: GoodsKind };
  receivedQty: number; acceptedQty: number; rejectedQty: number; rejectionReason?: string; storesLotId?: string; receivedBy: string; receivedAt: string; synthetic?: boolean; replacementOf?: { movementId: string; number: string };
  // Phase 7: once Procurement and Stores is active, a delivery of kitchen ingredients, expiry-controlled goods or with rejections is held (not issuable) until a DIFFERENT person counts it.
  verification?: { status: 'pending' | 'confirmed' | 'disputed' | 'resolved'; by?: string; at?: string; counted?: number; note?: string; resolution?: { by: string; at: string; reason: string; writtenDown: number } };
};
// One stores lot per temple, ingredient and supplier lot code: every accepted receipt of that supplier lot adds to it.
//   acceptedQty = onHand + issuedQty (always)
export type StoresLot = {
  id: string; institution: string; jurisdiction?: string; ingredientId: string; ingredientName: string; unit: StoresUnit; supplierLot: string; supplier: string; goods?: { kind: GoodsKind };
  expiresOn?: string; acceptedQty: number; issuedQty: number; onHand: number; status: 'available' | 'depleted';
  receipts: { receiptId: string; number: string; requestId: string; requestNumber: string; supplierRef: string; quantity: number; at: string }[];
  issues: { issueId: string; number: string; quantity: number; at: string }[]; kitchenLotId?: string; version: number; createdAt: string; synthetic?: boolean;
  // M07-02 (pre-GCP batch 2, src/stores-ops.ts). Absent fields mean none of that happened (lots recorded before keep their meaning).
  //   acceptedQty + countAdjustedQty = onHand + issuedQty + returnedQty;  onHand = sum(locations) + inTransitQty
  // `locations` is absent until stock moves out of the main store: then everything on hand is at 'main'.
  qc?: { status: 'held' | 'passed' | 'failed'; by: string; at: string; note: string; certificateRef?: string; number: string };
  returnedQty?: number; countAdjustedQty?: number; inTransitQty?: number; locations?: Record<string, number>;
  // Phase 7: reserved for approved kitchen material requests (reduces what is free to issue, never the physical balance); disposed = damage, expiry write-off, loss and disposal.
  reservedQty?: number; disposedQty?: number; unverifiedQty?: number;
  // Pre-GCP batch 8 (M11-03, RX-4): seva materials issued to rituals from this lot (src/ritual-ops.ts); absent means none.
  ritualIssuedQty?: number; ritualIssues?: { issueId: string; number: string; occurrenceNumber: string; quantity: number; at: string }[];
};
// M07-02: stores movements other than receipts and issues: QC results, returns to the supplier, transfers between store locations, and stock
// counts with their adjustments. One record per movement, numbered per temple and series, idempotent by request key.
export type StoreMovement = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string;
  type: 'qc' | 'return' | 'transfer' | 'count'; storesLotId: string; supplierLot: string; ingredientName: string; unit: StoresUnit;
  quantity: number; location: string; toLocation?: string; reason?: string; supplierRef?: string; qcResult?: 'held' | 'passed' | 'failed'; certificateRef?: string;
  // Counts: the book balance at the location when counted, what was counted and the difference (applied only on an independent approval).
  bookQty?: number; countedQty?: number; deltaQty?: number;
  status: 'recorded' | 'in_transit' | 'received' | 'matched' | 'pending_approval' | 'approved' | 'rejected' | 'cancelled' | 'discrepancy' | 'resolved';
  // Phase 7 round 2: a return to a supplier may be credited (credit note recorded by a different person) and replaced (the later receipt names this return).
  credit?: { amountMinor: number; reference: string; by: string; at: string }; replacedBy?: { receiptId: string; number: string; at: string };
  by: string; at: string; received?: { by: string; at: string; quantity?: number }; shortfall?: number; closed?: { by: string; at: string; reason: string; outcome: string }; decision?: { by: string; at: string; outcome: 'approved' | 'rejected'; reason: string; authorityReference: string };
  pending?: true; synthetic?: boolean;
};
export type StoreIssue = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; storesLotId: string; supplierLot: string;
  ingredientId: string; ingredientName: string; unit: StoresUnit; quantity: number;
  // 'kitchen': an ingredient that became (or added to) the kitchen lot; 'handout': other goods given to a person or place (GK-1), no kitchen lot.
  destination: 'kitchen' | 'handout' | 'ritual' | 'sanitation'; kitchenLotId?: string; occurrenceId?: string; handedTo?: string; goods?: { kind: GoodsKind };
  issuedBy: string; issuedAt: string; synthetic?: boolean;
  // M07-02: the store location issued from (absent: main) and the kitchen's acknowledgement (a different person counts what arrived).
  location?: string; ack?: { by: string; at: string; receivedQty: number; matches: boolean; note?: string };
};


// ---------------- Temple asset register and maintenance (src/assets.ts, module 8) ----------------
export type AssetCondition = 'good' | 'fair' | 'poor' | 'unserviceable';
export type AssetCustody = { personId: string; role: string; assignmentId: string; since: string; assignedBy: string; reason: string };
// A fixed temple asset with a permanent temple-scoped number ({registry code}/AST/000001), its custodian and verification state. The asset is
// never deleted; custody and condition changes are versioned writes with history and evidence.
export type Asset = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string;
  name: string; category: string; make?: string; serialNumber?: string; location: string; condition: AssetCondition; acquiredOn?: string;
  status: 'in_service' | 'under_maintenance' | 'disposed' | 'transferred_out'; openWorkOrderId?: string;
  // M08-01 (pre-GCP batch 7, src/assets-lifecycle.ts): the approved book value, disposal, transfer out / in, location move in transit, legal hold.
  valuation?: { amountMinor: number; valuedOn: string; number: string; valuationId: string; usefulLifeYears: number; residualPercent: number; method: string };
  disposedAt?: string; disposalId?: string; transferId?: string; transferredFrom?: { institution: string; assetNumber: string; transferId: string; transferNumber: string };
  inTransitTo?: string; evidenceHold?: { by: string; at: string; reason: string };
  custodian?: AssetCustody; custodyHistory: (AssetCustody & { until: string; endedBy: string })[];
  verification: { status: 'unverified' | 'verified' | 'discrepancy'; lastId?: string; lastNumber?: string; lastAt?: string; lastBy?: string };
  registeredBy: string; registeredAt: string; version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
// Independent physical verification of one asset by someone other than its custodian (and other than whoever registered it or assigned the
// current custody), with photo evidence or a written reason.
export type AssetVerification = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; assetId: string; assetNumber: string;
  outcome: 'verified' | 'discrepancy'; conditionObserved: AssetCondition; locationObserved: string; note: string; evidenceIds: string[];
  custodianAtTime: string; verifiedBy: string; verifiedRole: string; verifiedAt: string; synthetic?: boolean;
};
// A private evidence photo (stored copy in the object store; this record keeps the key and non-binary facts only). Unlinked until the step it
// supports (verification, fault report, repair) is recorded by the same person; then linked to that record and immutable.
export type AssetEvidence = {
  id: string; institution: string; jurisdiction?: string; assetId: string; workOrderId?: string; purpose: 'verification' | 'fault' | 'repair';
  key: string; sha256: string; width: number; height: number; size: number; contentType: 'image/jpeg'; uploadedBy: string; uploadedAt: string;
  status: 'unlinked' | 'linked' | 'purged'; linkedTo?: string; synthetic?: boolean;
  // M08-04 retention: set when the stored copy was deleted by the retention sweep (the record and digest stay).
  purgedAt?: string; purgeReason?: string;
};
export type WorkOrderStatus = 'reported' | 'assigned' | 'repaired' | 'closed';
export type WorkOrderAssignee = { personId: string; role: string; assignmentId: string; kind: 'staff' | 'contractor'; vendor?: string; workOrderRef: string; assignedBy: string; at: string };
// Fault and maintenance work order on one asset ({registry code}/WO/000001). At most one open order per asset (`open` is unset at closing).
export type WorkOrder = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string;
  assetId: string; assetNumber: string; assetName: string; location: string; open?: true;
  fault: { description: string; severity: 'urgent' | 'high' | 'normal'; reportedBy: string; reportedRole: string; reportedAt: string; evidenceIds: string[] };
  dueBy: string; status: WorkOrderStatus; assignee?: WorkOrderAssignee; previousAssignees: (WorkOrderAssignee & { until: string })[];
  repair?: { summary: string; conditionAfter: AssetCondition; by: string; role: string; at: string; evidenceIds: string[] };
  reworks: { repair: NonNullable<WorkOrder['repair']>; rejectedBy: string; rejectedAt: string; note: string }[];
  signOff?: { outcome: 'approved'; by: string; role: string; at: string; note: string; authorityReference: string };
  // Set when the order was opened by a sanitation corrective action (module 12): the action and round it belongs to.
  source?: { module: 'sanitation'; actionId: string; actionNumber: string; roundNumber: string }
    // Opened by a room fault in housekeeping (M06-04 / M08-03): the maintenance task and room it belongs to.
    | { module: 'housekeeping'; taskId: string; roomId: string; roomLabel: string; actionNumber: string }
    // M08-02: generated from a preventive maintenance schedule for one due date.
    | { module: 'preventive'; scheduleId: string; scheduleNumber: string; dueOn: string; actionNumber: string };
  // M08-02: spare parts issued to this order (net of returns), by spare.
  spares?: { spareId: string; code: string; quantity: number }[];
  closedAt?: string; version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};

// ---------------- Temple property and lease revenue (src/estate.ts, module 9) ----------------
// A temple-owned property that can be let, with a permanent temple-scoped number ({registry code}/PRP/000001) and the temple's own property
// reference (survey, khata or door number), unique within the temple. Never deleted.
export type EstateProperty = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string;
  reference: string; name: string; kind: string; location: string; areaSqm?: number; status: 'vacant' | 'leased'; activeLeaseId?: string;
  registeredBy: string; registeredAt: string; version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
export type LeasePeriod = { period: string; dueOn: string; rentMinor?: number; revisionId?: string; renewalId?: string };
// A lease of one property ({registry code}/LSE/000001): proposed by the estate clerk, activated or rejected by a different authorised
// approver. At most one open (proposed or active) lease per property (`open` is unset when it is rejected).
export type Lease = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string;
  propertyId: string; propertyNumber: string; propertyReference: string; propertyName: string; open?: true;
  lessee: { name: string; kind: 'individual' | 'organisation'; phone?: string };
  rentMinor: number; startMonth: string; termMonths: number; endMonth: string; dueDay: number; schedule: LeasePeriod[]; purpose: string;
  status: 'proposed' | 'active' | 'rejected' | 'closed'; proposedBy: string; proposedRole: string; proposedAt: string;
  decision?: { outcome: 'approved' | 'rejected'; by: string; role: string; at: string; reason: string; authorityReference: string };
  // Pre-GCP batch 5 (M09-01/02): the auction the lessee won, the executed deed, the closure and the renewals and revisions applied to the schedule.
  auctionId?: string; deed?: { recordId: string; number: string; executedOn: string }; closure?: { recordId: string; number: string; kind: string; closedOn: string };
  version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
// The rent demand for one lease and month ({registry code}/DMD/000001); unique per lease and period. `receivedMinor` is the sum of the
// receipts allocated to it and never exceeds `amountMinor`.
export type RentDemand = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string;
  leaseId: string; leaseNumber: string; propertyId: string; propertyNumber: string; period: string; dueOn: string; amountMinor: number; receivedMinor: number;
  receiptIds: string[]; status: 'open' | 'part_paid' | 'paid'; raisedBy: string; raisedAt: string; journalEntryId?: string; version: number; synthetic?: boolean;
};
// A manual or synthetic rent receipt ({registry code}/RRC/000001) allocated to exactly one demand. Never edited or deleted.
export type RentReceipt = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string;
  demandId: string; demandNumber: string; leaseId: string; leaseNumber: string; propertyId: string; period: string; amountMinor: number;
  mode: string; reference?: string; receivedOn: string; source: 'manual' | 'synthetic'; outstandingBeforeMinor: number; outstandingAfterMinor: number;
  recordedBy: string; recordedRole: string; recordedAt: string; journalEntryId?: string; synthetic?: boolean;
};

// ---------------- Devotee support and grievances (src/grievances.ts, module 10) ----------------
export type GrievanceStatus = 'new' | 'assigned' | 'responded' | 'resolved';
export type GrievanceAssignee = { personId: string; role: string; assignmentId: string; caseRef: string; assignedBy: string; assignedByRole: string; at: string };
// One devotee complaint ({registry code}/GRV/000001). The complaint text, the optional name and contact and the internal notes stay in this
// record only: they are never written to the evidence chain, the outbox or the reporting mart. `response` and `resolution.summary` are the
// only texts shown to the devotee (with the reference and the private access code); `notes` are internal.
export type GrievanceCase = {
  id: string; institution: string; jurisdiction?: string; registryCode: string; templeName: string; number: string; seq: number; requestKey: string; fingerprint: string;
  channel: string; language: 'kn' | 'en'; category: string; description: string;
  devotee: { name?: string; contact?: { kind: 'phone' | 'email'; value: string }; smsUpdates?: boolean }; contactErasedAt?: string;
  // Pre-GCP batch 5 (M10-02): an appeal reopens the case; the deadline then runs from reopenedAt and earlier deciding officers are excluded.
  reopenedAt?: string; appeals?: number; excludedOfficers?: string[];
  status: GrievanceStatus; priority: 'urgent' | 'high' | 'normal'; receivedAt: string; receivedBy: string; receivedRole?: string; responseDueAt: string;
  triage?: { by: string; role: string; at: string; category: string; priority: string };
  assignee?: GrievanceAssignee; previousAssignees: (GrievanceAssignee & { until: string })[];
  notes: { id: string; requestKey: string; by: string; role: string; at: string; text: string }[];
  response?: { requestKey: string; text: string; by: string; role: string; at: string; withinDeadline: boolean };
  resolution?: { requestKey: string; outcome: string; summary: string; by: string; role: string; at: string };
  version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
// Wrong access codes for one case's private status check (kept apart from the case so checks never change the case version).
export type GrievanceCheck = { id: string; institution: string; failures: number; windowStart: string; lockedUntil?: string; version: number };
// Pre-GCP batch 5: lease lifecycle and revenue records of module 9 (src/estate-lifecycle.ts, src/estate-revenue.ts) and devotee support records of
// module 10 (src/grievance-support.ts), one kind each, told apart by `type`. Numbers and request keys are unique per temple; `openKey` allows one
// open record of a type per subject (one open auction per property, one open closure per lease); `dedupeKey` makes an event happen once.
export type EstateRecord = {
  id: string; institution: string; jurisdiction?: string; type: string; number?: string; seq?: number; requestKey?: string; fingerprint?: string;
  propertyId?: string; leaseId?: string; demandId?: string; openKey?: string; dedupeKey?: string; status: string;
  data: Record<string, any>; by: string; role?: string; at: string; version: number; history: HistoryEntry[]; exportId?: string; synthetic?: boolean;
};
export type SupportRecord = {
  id: string; institution: string; jurisdiction?: string; type: string; number?: string; seq?: number; requestKey?: string; fingerprint?: string;
  caseId?: string; openKey?: string; dedupeKey?: string; status: string; restricted?: boolean;
  data: Record<string, any>; by: string; role?: string; at: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// ---------------- Calendar and ritual fulfilment (src/rituals.ts, module 11) ----------------
// One request against an occurrence (assignment, reschedule, fulfilment or cancellation), kept so that a retried request replays.
export type RitualRequest = { key: string; action: 'assign' | 'reschedule' | 'fulfil' | 'cancel'; fingerprint: string; by: string; at: string };
// Where a date came from when it was scheduled from a calendar source (CR-11).
export type RitualCalendarRef = { sourceId: string; sourceNumber: string; kind: 'panchanga' | 'utsava'; edition: string; checksum: string; entryRef: string; festival?: string; tithi?: string };
// What a cancellation did to devotee bookings (CR-8): booking slots closed and refund requests opened in the existing refund workflow.
export type RitualImpact = {
  state: 'pending' | 'complete' | 'attention'; attempts: number; checkedAt?: string;
  slots: { id: string; start: string; end: string; outcome: 'closed' | 'already_closed' | 'left_open' | 'failed' }[];
  orders: { orderId: string; receiptNumber?: string; amountMinor: number; refundId?: string; outcome: 'refund_requested' | 'refund_exists' | 'not_refundable' | 'failed'; reason?: string }[];
};
// A dated occurrence of one of the temple's own sevas ({registry code}/RIT/000001), Asia/Kolkata wall-clock day and start. `slotKey`
// (seva|day|start) with `live` is unique, so the same seva is never scheduled twice at the same start; `live` is unset when it is cancelled.
// `priestId` is the assigned priest (top level for the priest's own calendar).
export type RitualOccurrence = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; seriesId: string; seriesNumber: string; seriesIndex: number;
  itemId: string; itemName: string; itemSource: string; day: string; start: string; end: string; durationMinutes: number; startsAt: string; endsAt: string;
  location?: string; slotKey: string; live?: true; status: 'scheduled' | 'fulfilled' | 'cancelled'; calendarRef?: RitualCalendarRef;
  priestId?: string; assignment?: { priestId: string; priestRole: string; priestAssignmentId: string; by: string; role: string; at: string; reason?: string; qualifications?: string[] };
  reschedules?: { by: string; at: string; from: { day: string; start: string; end: string }; to: { day: string; start: string; end: string }; reason: string }[];
  fulfilment?: { by: string; role: string; at: string; onBehalf: boolean; note?: string };
  // Phase 8: operational stage of a scheduled occurrence (absent = plain scheduled), the explicit booking slot it owns and an open exception.
  stage?: 'preparation_required' | 'ready' | 'in_progress' | 'exception'; slotId?: string; bookingCapacity?: number; bookingCutoffMinutes?: number;
  exception?: { reason: string; by: string; at: string; from?: 'preparation_required' | 'ready' | 'in_progress' };
  // Phase 8: every earlier priest assignment is kept (the one replaced, when and by whom, and the substitution it came from).
  assignmentHistory?: (NonNullable<RitualOccurrence['assignment']> & { replacedAt: string; replacedBy: string; substitutionId?: string })[];
  cancellation?: { by: string; role: string; at: string; category: string; reason: string };
  impact?: RitualImpact; impactPending?: true;
  scheduledBy: string; scheduledRole: string; scheduledAt: string; requests: RitualRequest[]; version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
// Phase 8: the outcome of ONE devotee booking at ONE occurrence (`id` = the booking id, so a booking has at most one outcome). Unrecorded = unresolved.
export type RitualBookingOutcome = {
  id: string; institution: string; jurisdiction?: string; occurrenceId: string; occurrenceNumber: string; orderId: string; slotId: string; quantity: number;
  outcome: 'fulfilled_in_person' | 'fulfilled_proxy' | 'absent' | 'unfulfilled'; note?: string; by: string; role: string; at: string; version: number; synthetic?: boolean;
  // How a disrupted booking was settled (no silent moves): a full refund through the refund workflow, or a move to another occurrence that the devotee agreed to (how and what was agreed is kept).
  resolution?: { kind: 'refund'; refundId: string } | { kind: 'alternative'; occurrenceId: string; occurrenceNumber: string; day: string; start: string; agreement: { how: 'phone' | 'in_person' | 'message'; note: string; by: string; at: string } };
};
// Phase 8: the prasada a seva booking is entitled to (`id` = the booking id: one for each booking). `claimedQty` is what coupons hold now; `servedQty` what was handed over.
export type RitualPrasadaEntitlement = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string;
  occurrenceId: string; occurrenceNumber: string; orderId: string; offeringId: string; offeringName: string; quantity: number; claimedQty: number; servedQty: number; couponIds: string[];
  state: 'pending' | 'available' | 'cancelled';
  release?: { at: string; by: string; basis: 'performed' | 'performed_proxy' | 'exception'; reason?: string };
  cancelled?: { at: string; by: string; cause: 'refunded' | 'rescheduled' | 'absent' | 'not_performed' | 'other'; reason: string };
  grantedBy: string; grantedAt: string; history: HistoryEntry[]; version: number; synthetic?: boolean;
};
// Phase 8: a priest's leave (their days are blocked like an occupied time) and the substitution of the priest of ONE occurrence.
export type RitualLeave = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; personId: string; fromDay: string; toDay: string; reason: string;
  status: 'recorded' | 'cancelled'; recordedBy: string; recordedAt: string; history: HistoryEntry[]; version: number; synthetic?: boolean;
};
export type RitualSubstitution = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; occurrenceId: string; occurrenceNumber: string;
  originalId: string; replacementId: string; leaveId?: string; reason: string; confirmedBookings: number; status: 'awaiting_approval' | 'approved' | 'rejected' | 'applied' | 'withdrawn';
  approval: { required: boolean; by?: string; role?: string; at?: string; reason?: string; auto?: string }; appliedAt?: string; proposedBy: string; proposedAt: string;
  history: HistoryEntry[]; version: number; synthetic?: boolean;
};
// Phase 8: a complimentary or sponsored seva place for ONE occurrence. Never income: the ticket value is kept only for reporting (`valueMinor` each); a sponsored place is paid by
// a donation that stays in Fund Collection (linked by its receipt, one live link for each receipt). The beneficiary name is private to the temple.
export type RitualConcession = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; kind: 'complimentary' | 'sponsored';
  occurrenceId: string; occurrenceNumber: string; slotId?: string; itemId: string; itemName: string; quantity: number; valueMinor: number; tariffId?: string; beneficiary: string; reason: string;
  sponsor?: { receiptId: string; receiptNumber: string; fundId: string; amountMinor: number };
  // Unique for each live sponsor receipt (the receipt id), or 'none:' + id for a record that holds no receipt (or has released it): the same donation cannot back two places.
  receiptLive: string;
  status: 'awaiting_approval' | 'approved' | 'rejected' | 'withdrawn' | 'cancelled' | 'completed'; reserved: boolean;
  approval?: { by: string; role: string; at: string; reason: string; auto?: boolean }; completedAt?: string; completedBy?: string; proposedBy: string; proposedRole: string; proposedAt: string;
  history: HistoryEntry[]; version: number; synthetic?: boolean;
};
// The scheduling request that created one or more occurrences ({registry code}/RSR/000001): a single date, a bounded recurrence, a festival
// or a tithi from an approved calendar source (with its provenance).
export type RitualSeries = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string;
  itemId: string; itemName: string; repeat: 'once' | 'daily' | 'weekly' | 'festival' | 'tithi'; startDay: string; until: string; weekdays: number[]; start: string; durationMinutes: number;
  festival?: string; tithi?: string; provenance?: Omit<RitualCalendarRef, 'entryRef' | 'festival' | 'tithi'> & { entryRefs: string[]; title: string; publisher: string };
  location?: string; occurrenceIds: string[]; skipped: { day: string; reason: string }[]; createdBy: string; createdRole: string; createdAt: string; policy: AppliedPolicy; synthetic?: boolean;
  // Phase 8: a recurring or festival series needs the Executive Officer's approval before its occurrences take devotee bookings (an Executive Officer's own series is approved at once, marked
  // auto; a single date needs none). Absent = a series made before this rule. `versions` is the history of the series' decisions.
  approval?: { status: 'awaiting_eo' | 'approved' | 'rejected'; by?: string; at?: string; reason?: string; auto?: boolean };
  versions?: { n: number; at: string; by: string; action: string; reason?: string }[];
};
// One temple calendar day (`key` = temple:day): the temple's blackout for that day, if any. Every scheduling write and every blackout write
// on the day changes its version, so a blackout and a new occurrence on the same day can never both commit.
export type RitualDay = {
  key: string; institution: string; jurisdiction?: string; day: string; version: number;
  blackout?: { category: string; reason: string; by: string; role: string; at: string; requestKey: string };
  // Pre-GCP batch 8 (M11-02, RX-1): partial-day blackout windows (src/ritual-ops.ts); a lifted window stays with `lifted`.
  windows?: RitualWindow[];
  history: HistoryEntry[]; synthetic?: boolean;
};
// One priest's IST day across ALL temples (`key` = person:day): the time ranges they hold. Every assignment, reassignment, reschedule or
// cancellation touching the priest that day changes its version, so racing assignments of one priest at two temples are serialized and the
// second re-checks overlap (CR-6). Server-internal: never returned by any API (another temple's entry would disclose its calendar).
export type RitualPriestDay = { key: string; personId: string; day: string; version: number; slots: { occurrenceId: string; institution: string; startsAt: string; endsAt: string }[] };
// A calendar source (CR-11): a statewide panchanga ({state}/PNC/0001, Ministry two-person approval) or a temple utsava calendar
// ({registry code}/UTS/0001, jurisdictional approval). Entries are fixed at proposal; their checksum is recorded with every use.
export type RitualSourceEntry = { ref: string; day: string; tithi?: string; paksha?: 'shukla' | 'krishna'; festival?: string };
export type RitualSource = {
  id: string; number: string; seq: number; scope: 'state' | 'temple'; scopeKey: string; kind: 'panchanga' | 'utsava'; stateScope: string; jurisdiction?: string; institution?: string;
  title: string; publisher: string; edition: string; validFrom: string; validTo: string; checksum: string; entries: RitualSourceEntry[];
  status: 'proposed' | 'approved' | 'rejected'; open?: true; requestKey: string; proposedBy: string; proposedRole: string; proposedAt: string; reason: string;
  decision?: { by: string; role: string; at: string; outcome: 'approved' | 'rejected'; note: string; authorityReference?: string }; synthetic?: boolean;
};
// The panchanga edition a temple has adopted (`key` = temple): versioned, with its history.
export type RitualAdoption = { key: string; institution: string; jurisdiction?: string; sourceId: string; sourceNumber: string; edition: string; checksum: string;
  adoptedBy: string; adoptedAt: string; version: number; history: HistoryEntry[]; synthetic?: boolean };
// A priest's qualification at one temple (CR-5): recorded by one person, verified by a different one; `open` while not revoked.
export type RitualQualification = {
  id: string; institution: string; jurisdiction?: string; personId: string; code: string; evidence: string; validUntil?: string; status: 'recorded' | 'verified' | 'revoked'; open?: true;
  requestKey: string; recordedBy: string; recordedAt: string; verifiedBy?: string; verifiedAt?: string; revokedBy?: string; revokedAt?: string; revokeReason?: string; synthetic?: boolean;
};
// The qualifications a seva requires at one temple (`key` = temple:seva).
export type RitualSevaProfile = { key: string; institution: string; jurisdiction?: string; itemId: string; itemName: string; required: string[]; version: number;
  updatedBy: string; updatedAt: string; history: HistoryEntry[]; synthetic?: boolean };
// A notification (CR-12): created in the same transaction as the change it reports; `dedupeKey` is unique, so a retried or concurrent change
// notifies once. In-app notifications are delivered to the inbox at once; others go through the delivery adapter with retries.
export type RitualNotification = {
  id: string; dedupeKey: string; institution: string; jurisdiction?: string; recipient: string; kind: string; channel: 'in-app' | 'sms';
  occurrenceId?: string; occurrenceNumber?: string; title: string; body: string;
  // Module 12 (sanitation) shares this notification store and its delivery adapter: `module` marks its notifications (ritual ones have none),
  // `subjectId`/`subjectNumber` name the round or corrective action, and the attempt limit and backoff come from SN-12 on the notification.
  module?: 'sanitation' | 'governance' | 'festival' | 'heritage' | 'oversight' | 'amenities' | 'rituals' | 'grievances' | 'estate' | 'devotee'
    // Pre-GCP batch 10: fund variance notices (M05-02) and institutional extension notices (M19-02), derived by sweeps (src/fund-notices.ts, src/institutional-notices.ts).
    | 'funds' | 'institutional'; subjectId?: string; subjectNumber?: string; maxAttempts?: number; backoffSeconds?: number;
  // A devotee SMS (SH-03) names the consent it relies on; delivery checks it again just before sending and never sends after a withdrawal.
  consentKey?: string;
  status: 'pending' | 'sending' | 'sent' | 'failed'; attempts: number; nextAttemptAt: string; leaseUntil?: string; lastError?: string; providerRef?: string;
  // Provider delivery receipt (simulated provider: src/sms-simulator.ts) and whether the last failure was permanent (no retry).
  receipt?: { status: 'delivered' | 'undelivered' | 'expired'; at: string; code?: string }; permanentFailure?: true;
  createdAt: string; sentAt?: string; readAt?: string; synthetic?: boolean;
};

// A devotee's consent to service SMS at one temple (SH-03, src/devotee-notices.ts). `key` = temple|contactRef, where contactRef is a keyed hash
// of the number (the number itself is never the key). The number is kept only while consent is granted: withdrawal erases it.
export type NoticeConsent = {
  key: string; institution: string; jurisdiction?: string; contactRef: string; phone?: string; phoneMasked: string; purposes: string[]; status: 'granted' | 'withdrawn';
  grantedAt: string; grantedBy: string; source: string; withdrawnAt?: string; withdrawnVia?: 'unsubscribe_link' | 'counter'; version: number; history: HistoryEntry[]; synthetic?: boolean;
};

// ---------------- Cleanliness and sanitation (src/sanitation.ts, module 12) ----------------
// A cleaning area of one temple (temple-unique code), its category (SN-1), the checklist it is inspected against, and optional links to the
// temple's registered rooms (accommodation blocks, SN-10) and assets (repairs through maintenance work orders, SN-6).
export type SanitationArea = {
  id: string; institution: string; jurisdiction?: string; code: string; name: string; category: string; location: string; checklistCode: string;
  roomIds: string[]; assetIds: string[]; status: 'active' | 'retired'; version: number; requestKey: string; fingerprint: string;
  createdBy: string; createdAt: string; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
export type ChecklistItem = { ref: string; text: string; critical: boolean; photo: boolean };
// A versioned checklist ({code} vN) of one temple (SN-2): drafted by the executive officer, approved by a different person with policy
// approval power before use; an approved version supersedes the earlier one. Items and checksum are fixed at drafting.
export type SanitationChecklist = {
  id: string; institution: string; jurisdiction?: string; code: string; title: string; version: number; items: ChecklistItem[]; checksum: string;
  status: 'pending' | 'approved' | 'rejected' | 'superseded'; open?: true; requestKey: string; draftedBy: string; draftedRole: string; draftedAt: string; reason: string;
  decision?: { by: string; role: string; at: string; outcome: 'approved' | 'rejected'; note: string; authorityReference?: string; auto?: true }; synthetic?: boolean;
};
export type RoundItemResult = { ref: string; result: 'pass' | 'fail' | 'na'; severity?: 'critical' | 'major' | 'minor'; note?: string; evidenceIds: string[] };
export type RoundInspection = { kind: 'inspection' | 'reinspection'; by: string; role: string; at: string; outcome: 'pass' | 'fail'; results: RoundItemResult[]; note: string; requestKey: string };
export type RoundRequest = { key: string; action: string; fingerprint: string; by: string; at: string };
// `engagementCode` is set when the assignee is a contractor crew member (module 12, SN-13): the engagement the round is done under.
export type RoundAssignee = { personId: string; role: string; assignmentId: string; assignedBy: string; at: string; engagementCode?: string };
export type RoundStatus = 'scheduled' | 'submitted' | 'action_required' | 'reinspection_due' | 'closed' | 'reopened' | 'cancelled';
// One cleaning round ({registry code}/SAN/000001) of one area at one IST start time, with the checklist version and checksum it was scheduled
// with. Lifecycle: scheduled ─► submitted (assigned cleaner) ─► inspected: pass ─► closed | fail ─► action_required ─► (all actions done)
// reinspection_due ─► reinspected: pass ─► closed | fail ─► action_required. A closed round can be reopened ─► fresh inspection.
export type SanitationRound = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string;
  seriesId?: string; seriesNumber?: string; areaId: string; areaCode: string; areaName: string; category: string;
  checklistId: string; checklistCode: string; checklistVersion: number; checksum: string; items: ChecklistItem[];
  day: string; start: string; startsAt: string; dueAt: string; slotKey: string; live?: true;
  status: RoundStatus; assignee?: RoundAssignee; previousAssignees: (RoundAssignee & { until: string })[];
  submission?: { by: string; role: string; at: string; items: { ref: string; done: boolean; note?: string; evidenceIds: string[] }[]; note: string; late: boolean };
  inspections: RoundInspection[]; actionIds: string[]; submittedAt?: string; inspectionDueAt?: string; reinspectionSince?: string;
  closed?: { by: string; at: string; via: 'inspection' | 'reinspection' }; closedAt?: string;
  reopenings: { by: string; role: string; at: string; category: string; reason: string }[];
  cancellation?: { by: string; role: string; at: string; category: string; reason: string };
  escalation?: { kind: 'completion' | 'inspection' | 'reinspection'; level: number; at: string };
  hold?: { roomIds: string[]; since: string };
  // Contractor crew rounds (SN-13): the engagement and the rate frozen when the crew member was assigned; `invoiceId` once an invoice claims it (SN-14).
  engagement?: { contractId: string; code: string; number: string; vendorName: string; rateMinor: number }; invoiceId?: string; invoiceNumber?: string;
  // Rounds opened by a sensor breach (SN-16): no schedule and no checklist; one item stands for the sensor's condition.
  trigger?: { sensorId: string; sensorCode: string; readingId: string; value: number; unit: string; threshold: number; op: 'gt' | 'lt'; action: 'inspection' | 'corrective-action' };
  // A round opened by a public cleanliness report (Phase 10): one inspection for the supervisors, however many devotees report the same area while it is open.
  report?: { reportId: string; reference: string; category: string; count: number };
  requests: RoundRequest[]; version: number; createdBy: string; createdRole: string; createdAt: string; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
// A devotee's report of an unclean public area (Phase 10, src/sanitation-reports.ts): anonymous, no sign-in, no personal data. The private reference and
// access code (stored only as a hash) let the reporter check the status. `windowOf` marks the per-source rate-limit window document (never shown).
export type SanitationReport = {
  id: string; institution: string; jurisdiction?: string; kind: 'report' | 'window'; reference: string; dedupeKey: string; requestKey?: string;
  areaId?: string; areaCode?: string; areaName?: string; category?: string; description?: string; language?: 'en' | 'kn'; codeHash?: string; sourceKey: string;
  status?: 'received' | 'inspection' | 'closed'; roundId?: string; roundNumber?: string; joined?: boolean; photo?: { contentType: string; base64: string };
  failedChecks?: string[];
  recent?: { at: string; area: string; category: string }[]; version: number; createdAt: string; history: HistoryEntry[]; synthetic?: boolean;
};
// A cleaning shift (Phase 10, src/sanitation-shifts.ts): who is on duty on which IST day and hours, for which areas; attendance, absence, replacement and handover.
// Lightweight workforce management only: no wages or payroll. One worker cannot hold overlapping shifts, here or at another temple.
export type SanitationShift = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; day: string; start: string; end: string;
  workerPersonId: string; workerAssignmentId: string; areaIds: string[]; areaCodes: string[]; note?: string;
  status: 'planned' | 'present' | 'completed' | 'absent' | 'replaced'; checkInAt?: string; checkOutAt?: string; late?: boolean;
  absence?: { by: string; at: string; reason: string }; replacedBy?: { shiftId: string; personId: string; at: string; by: string }; replaces?: { shiftId: string; personId: string };
  handover?: { to: string; at: string; note: string; rounds: string[]; by: string }; review?: { by: string; at: string; note: string };
  version: number; createdBy: string; createdAt: string; history: HistoryEntry[]; synthetic?: boolean;
};
// Phase 10 registers (src/sanitation-registers.ts): waste streams handed over, drinking-water tests with restrictions, pest control with reopen history, and reported
// hazards (manual entry into septic tanks, sewers and confined spaces is never assigned). One kind-tagged collection; every change is a history entry.
export type SanitationRecord = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; kind: 'waste' | 'water' | 'pest' | 'hazard';
  areaId: string; areaCode: string; areaName: string; day: string; status: 'recorded' | 'restricted' | 'released' | 'open' | 'resolved' | 'reopened';
  detail: Record<string, string | number | boolean>; reopens: number; by: string; at: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type SanitationSeries = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; areaId: string; areaCode: string;
  repeat: 'once' | 'daily' | 'weekly'; startDay: string; until: string; weekdays: number[]; times: string[]; dueMinutes: number; roundIds: string[];
  createdBy: string; createdRole: string; createdAt: string; policy: AppliedPolicy; synthetic?: boolean;
};
// A corrective action ({registry code}/CAP/000001) for one failed item of a round (SN-6): owner, deadline by severity; a repair action opens a
// maintenance work order (module 8) and is done only once that order is signed off. `open` is unset when the action is verified.
export type SanitationAction = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; roundId: string; roundNumber: string; areaId: string; areaCode: string;
  itemRef: string; itemText: string; severity: 'critical' | 'major' | 'minor'; kind: 'cleaning' | 'repair'; description: string; open?: true;
  owner: { personId: string; role: string; assignmentId: string; assignedBy: string; at: string }; dueAt: string;
  status: 'open' | 'done' | 'verified'; assetId?: string; assetNumber?: string; workOrderId?: string; workOrderNumber?: string;
  completion?: { by: string; role: string; at: string; note: string; evidenceIds: string[] };
  reworks: { completion?: SanitationAction['completion']; rejectedBy: string; rejectedAt: string; note: string; previousDueAt: string }[];
  verified?: { by: string; at: string }; escalation?: { level: number; at: string };
  version: number; createdBy: string; createdAt: string; history: HistoryEntry[]; synthetic?: boolean;
};
// A private evidence photo for a round step (completion, inspection, reinspection) or a corrective action (stored copy in the object store;
// this record keeps the key and non-binary facts only). Unlinked until the step is recorded by the same person.
export type SanitationEvidence = {
  id: string; institution: string; jurisdiction?: string; roundId: string; actionId?: string; itemRef?: string; purpose: 'completion' | 'inspection' | 'reinspection' | 'corrective';
  key: string; sha256: string; width: number; height: number; size: number; contentType: 'image/jpeg'; uploadedBy: string; uploadedAt: string;
  status: 'unlinked' | 'linked'; linkedTo?: string; synthetic?: boolean;
};


// ---------------- Festival Control (src/festival.ts, module 13) ----------------
// A festival plan of one temple ({registry code}/FES/000001, temple-unique code). The plan sections (zones, processions, gate and meal capacity,
// temporary counters, shuttles, accessible routes, control-room contacts) are embedded and change under the plan's version fence; shifts, counts,
// queue actions, incidents, notices, sanitation requests, departures and the after-action review are separate records of the same festival.
export type FestivalStatus = 'draft' | 'pending' | 'approved' | 'live' | 'closed' | 'cancelled';
export type FestivalZone = { code: string; name: string; kind: string; capacity: number; areaCode?: string; accessible?: boolean };
export type FestivalProcession = { id: string; day: string; name: string; start: string; end: string; marshal: string; route: string[]; diversion: string[]; occurrenceNumber?: string;
  status: 'planned' | 'started' | 'completed' | 'cancelled'; startedAt?: string; startedBy?: string; completedAt?: string; completedBy?: string; note?: string };
export type FestivalGate = { zone: string; day: string; perHour: number };
export type FestivalMeal = { offeringId: string; offeringName: string; day: string; planned: number };
export type FestivalCounter = { code: string; kind: string; name: string; location: string; station?: string; from: string; to: string;
  sessions: { day: string; openedAt: string; openedBy: string; closedAt?: string; closedBy?: string; late?: boolean }[] };
export type FestivalShuttle = { code: string; name: string; stops: string[]; departures: string[]; capacity: number; accessible: boolean };
export type FestivalRoute = { code: string; name: string; from: string; to: string; stepFree: boolean; wheelchairs: number; assistancePoint: string };
export type FestivalContact = { desk: string; name: string; phone: string; hours: string };
export type Festival = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; code: string; name: string; startDay: string; endDay: string;
  calendarRef?: RitualCalendarRef; status: FestivalStatus; requestKey: string; fingerprint: string;
  zones: FestivalZone[]; processions: FestivalProcession[]; gates: FestivalGate[]; meals: FestivalMeal[]; counters: FestivalCounter[]; shuttles: FestivalShuttle[]; routes: FestivalRoute[]; contacts: FestivalContact[];
  draftedBy: string; draftedAt: string; submittedBy?: string; submittedAt?: string;
  decision?: { by: string; role: string; at: string; outcome: 'approved' | 'returned'; note: string; authorityReference?: string };
  liveAt?: string; liveBy?: string; closedAt?: string; closedBy?: string; closeNote?: string; reviewDue?: string; cancelled?: { by: string; at: string; reason: string };
  version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
export type FestivalAssignee = { personId: string; role: string; assignmentId: string; assignedBy: string; assignedAt: string; checkedInAt?: string; late?: boolean; checkedOutAt?: string; noShow?: true };
export type FestivalShift = {
  id: string; institution: string; jurisdiction?: string; festivalId: string; festivalNumber: string; number: string; seq: number; requestKey: string; day: string; start: string; end: string;
  startsAt: string; endsAt: string; post: { kind: 'zone' | 'counter' | 'procession' | 'shuttle'; ref: string }; staffKind: string; headcount: number;
  assignees: FestivalAssignee[]; status: 'open' | 'cancelled'; version: number; history: HistoryEntry[]; createdBy: string; createdAt: string; synthetic?: boolean;
};
// One person's IST day across ALL temples (`key` = person:day): the festival shifts they hold (cross-temple overlap and rest fence).
export type FestivalStaffDay = { key: string; personId: string; day: string; version: number; slots: { shiftId: string; institution: string; startsAt: string; endsAt: string }[] };
export type FestivalCount = { id: string; institution: string; jurisdiction?: string; festivalId: string; zone: string; requestKey: string; at: string; count: number; waitMinutes?: number;
  level: 'green' | 'amber' | 'red'; percent: number; planPerHour?: number; overPlan?: true; by: string; role: string; synthetic?: boolean };
export type FestivalAction = { id: string; institution: string; jurisdiction?: string; festivalId: string; number: string; seq: number; requestKey: string; zone?: string; action: string; reason: string;
  at: string; by: string; role: string; synthetic?: boolean };
export type FestivalIncident = {
  id: string; institution: string; jurisdiction?: string; festivalId: string; festivalNumber: string; number: string; seq: number; requestKey: string; fingerprint: string;
  category: string; severity: 'critical' | 'high' | 'normal'; zone?: string; description: string; reportedBy: string; reportedRole: string; reportedAt: string;
  status: 'open' | 'acknowledged' | 'resolved'; ack?: { by: string; at: string; note?: string; late: boolean }; ackDueAt: string;
  escalation?: { level: number; at: string; manual?: boolean; by?: string; reason?: string }; resolution?: { by: string; at: string; outcome: string }; sanitationRequestId?: string;
  version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
export type FestivalNotice = {
  id: string; institution: string; jurisdiction?: string; festivalId: string; number: string; seq: number; requestKey: string; topic: string; revision: number; texts: Record<string, { title: string; body: string }>;
  status: 'draft' | 'published' | 'superseded'; current?: true; draftedBy: string; draftedAt: string; publishedBy?: string; publishedAt?: string; supersededBy?: string; reason?: string; synthetic?: boolean;
};
export type FestivalRequest = {
  id: string; institution: string; jurisdiction?: string; festivalId: string; number: string; seq: number; requestKey: string; areaId: string; areaCode: string; areaName: string; needBy: string; reason: string;
  status: 'open' | 'linked' | 'cancelled'; requestedBy: string; requestedAt: string; roundId?: string; roundNumber?: string; linkedBy?: string; linkedAt?: string; escalation?: { level: number; at: string };
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type FestivalDeparture = { key: string; institution: string; jurisdiction?: string; festivalId: string; shuttle: string; day: string; time: string; status: 'run' | 'delayed' | 'cancelled'; delayMinutes?: number; note?: string; by: string; at: string; synthetic?: boolean };
export type FestivalReview = {
  id: string; institution: string; jurisdiction?: string; festivalId: string; festivalNumber: string; number: string; status: 'draft' | 'pending' | 'approved' | 'returned'; summary: string;
  findings: { ref: string; text: string; owner: string; dueDay: string; status: 'open' | 'done'; doneAt?: string; doneBy?: string }[];
  figures?: Record<string, number | string>; checksum?: string; draftedBy: string; draftedAt: string; submittedBy?: string; submittedAt?: string;
  decision?: { by: string; role: string; at: string; outcome: 'approved' | 'returned'; note: string; authorityReference?: string }; requestKey: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};

// ---------------- Pilgrim amenities (src/amenities*.ts, module 14) ----------------
// An amenity point of one temple ({registry code}/AMP/000001, temple-unique code): footwear stand, cloak room, phone deposit, bathing ghat, rest
// hall, tonsure hall, parking lot or vehicle-service desk, with its counter station, capacity, hours, approved fees, live occupancy (fenced by
// `version`), the custodian of deposit points (AM-6) and the barbers on duty per day (tonsure, AM-8).
export type AmenityFee = { unit: string; amountMinor: number; version: number; proposedBy: string; approvedBy: string; approvedAt: string; authorityReference?: string; approval: 'independent' | 'not-required' };
export type AmenityFeeProposal = { id: string; unit: string; amountMinor: number; proposedBy: string; proposedAt: string; reason: string };
export type AmenityCustodian = { personId: string; assignmentId: string; since: string; via: 'opened' | 'handover' | 'takeover' };
export type AmenityPoint = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; code: string; requestKey: string; kind: string; name: string; location: string; station: string;
  capacity: number; classes?: Record<string, number>; audience: string; accessible: boolean; opens: string; closes: string; status: 'open' | 'closed' | 'retired';
  occupancy: number; classOccupancy?: Record<string, number>; custodian?: AmenityCustodian; fees: AmenityFee[]; feeProposal?: AmenityFeeProposal; barbers?: Record<string, string[]>;
  version: number; history: HistoryEntry[]; createdBy: string; createdAt: string; synthetic?: boolean;
};
export type AmenityPayment = { amountMinor: number; feeVersion: number; mode?: string; reference?: string };
// A footwear, baggage or phone deposit ({registry code}/ADP/000001; token {point code}-{seq}). `held` exists only while the items are held, so a
// rack is occupied once (unique per point and rack). The check code is never stored (HMAC of the deposit id, AM-2).
export type AmenityDeposit = {
  id: string; institution: string; jurisdiction?: string; pointId: string; pointCode: string; kind: string; number: string; seq: number; token: string; requestKey: string; fingerprint: string;
  items: number; description: string; rack: number; held?: true; seal?: string; status: 'held' | 'unclaimed' | 'returned' | 'released' | 'disposed';
  depositedBy: string; depositedAt: string; checkFailures: number; locked?: boolean; fee?: AmenityPayment; unclaimedAt?: string;
  returned?: { by: string; at: string; via: 'token' | 'lost-token'; sealIntact?: boolean; note?: string; approvedBy?: string };
  lostClaim?: { by: string; at: string; description: string; idNote?: string; status: 'pending' | 'approved' | 'rejected'; decidedBy?: string; decidedAt?: string; note?: string };
  disposal?: { proposedBy: string; proposedAt: string; method: string; reason: string; status: 'proposed' | 'approved' | 'rejected'; decidedBy?: string; decidedAt?: string; authorityReference?: string; note?: string };
  sealBroken?: boolean; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// Custody handover of a deposit point between attendants (AM-6): the outgoing count, the incoming (blind) count, dispute and resolution.
export type AmenityHandover = {
  id: string; institution: string; jurisdiction?: string; pointId: string; pointCode: string; number: string; seq: number; requestKey: string; open?: true;
  from: { personId: string; assignmentId: string }; to?: { personId: string; assignmentId: string }; expected: number; heldTokens: string[]; outgoingCount: number; incomingCount?: number;
  status: 'pending' | 'accepted' | 'disputed' | 'resolved' | 'cancelled'; kind: 'handover' | 'takeover'; reason?: string; createdAt: string; acceptedAt?: string;
  resolution?: { by: string; at: string; note: string }; version: number; synthetic?: boolean;
};
// A group admitted to a bathing ghat or rest hall ({registry code}/AVS/000001); `inside` exists only until the exit (AM-7).
export type AmenityVisit = {
  id: string; institution: string; jurisdiction?: string; pointId: string; pointCode: string; kind: string; number: string; seq: number; requestKey: string; persons: number;
  enteredAt: string; dueAt: string; enteredBy: string; inside?: true; exitedAt?: string; exitedBy?: string; overstay?: boolean; fee?: AmenityPayment; synthetic?: boolean;
};
// Booked places of one tonsure slot (key point|day|start), fenced by version (AM-8).
export type AmenitySlot = { key: string; institution: string; pointId: string; day: string; start: string; booked: number; walkIns: number; version: number };
export type AmenityAppointment = {
  id: string; institution: string; jurisdiction?: string; pointId: string; pointCode: string; number: string; seq: number; requestKey: string; fingerprint: string; day: string; start: string; startsAt: string;
  persons: number; devoteeName: string; phone?: string; phoneMasked?: string; walkIn: boolean; status: 'booked' | 'checked-in' | 'completed' | 'no-show' | 'cancelled';
  barber?: string; checkedInAt?: string; checkedInBy?: string; completedAt?: string; completedBy?: string; cancelled?: { by: string; at: string; reason: string }; fee?: AmenityPayment;
  bookedBy: string; bookedAt: string; contactErasedAt?: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// A parking pass ({registry code}/APK/000001). `parked` exists only while the vehicle is in the lot: one pass per lot and registration (AM-9).
export type AmenityVehicle = {
  id: string; institution: string; jurisdiction?: string; pointId: string; pointCode: string; number: string; seq: number; requestKey: string; vehicleClass: string; plate?: string; plateMasked: string;
  parked?: true; status: 'parked' | 'exited'; enteredAt: string; enteredBy: string; exitedAt?: string; exitedBy?: string; overstay?: boolean; fee?: AmenityPayment;
  lostPass?: { by: string; at: string; note: string; status: 'pending' | 'approved' | 'rejected'; decidedBy?: string; decidedAt?: string }; plateErasedAt?: string; version: number; synthetic?: boolean;
};
// A temple's own vehicle service ({registry code}/AVC/000001, temple-unique code), offered only once approved (AM-10).
export type AmenityService = {
  id: string; institution: string; jurisdiction?: string; pointId: string; code: string; number: string; seq: number; requestKey: string; name: string; description: string; vehicleClasses: string[];
  durationMinutes: number; dailyCapacity: number; amountMinor: number; status: 'draft' | 'pending' | 'active' | 'returned' | 'withdrawn'; proposedBy: string; proposedAt: string;
  decision?: { by: string; at: string; outcome: 'approved' | 'returned'; note: string; authorityReference?: string; approval: 'independent' | 'not-required' }; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type AmenityServiceDay = { key: string; institution: string; serviceId: string; day: string; booked: number; version: number };
export type AmenityServiceBooking = {
  id: string; institution: string; jurisdiction?: string; serviceId: string; serviceCode: string; serviceName: string; pointId: string; number: string; seq: number; requestKey: string; fingerprint: string; day: string;
  vehicleClass: string; plateMasked: string; devoteeName: string; status: 'booked' | 'completed' | 'cancelled'; performer?: string; completedAt?: string; fee?: AmenityPayment;
  // M14-01 (pre-GCP batch 6): booked online; the fee of a paid service is taken at the counter when it is performed.
  payAtCounter?: true;
  bookedBy: string; bookedAt: string; cancelled?: { by: string; at: string; reason: string }; version: number; history: HistoryEntry[]; synthetic?: boolean;
  // Refund of a collected fee after cancellation (M14-02, pre-GCP batch 2): due at cancellation; paid in cash at the counter or through the
  // (synthetic) refund provider by a person other than the canceller. 'requested' while a provider call is in flight; 'unknown' when the
  // provider's answer was lost (a retry is safe: the provider is idempotent by key); 'failed' when declined (retry allowed).
  refund?: { status: 'due' | 'requested' | 'paid' | 'failed' | 'unknown'; amountMinor: number; dueAt: string; attempts: number; via?: 'cash' | 'provider' | 'bank';
    providerRef?: string; lastError?: string; requestedBy?: string; paidBy?: string; paidAt?: string; reference?: string };
  // SH-03: the devotee asked for SMS updates on this booking (consent recorded at the counter; the number lives only in the consent record).
  notice?: { consentKey: string; phoneMasked: string };
};
// Pilgrimage route or shuttle information ({registry code}/ART/000001; one current published revision per code), published by a different person (AM-11).
export type AmenityRoute = {
  id: string; institution: string; jurisdiction?: string; code: string; number: string; seq: number; requestKey: string; revision: number; kind: string; name: string; from: string; to: string;
  waypoints: string[]; distanceKm?: number; stepFree: boolean; facilities: string[]; departures: string[]; notes: string; status: 'draft' | 'published' | 'superseded' | 'withdrawn'; current?: true;
  draftedBy: string; draftedAt: string; publishedBy?: string; publishedAt?: string; withdrawn?: { by: string; at: string; reason: string }; version: number; history: HistoryEntry[]; synthetic?: boolean;
};

// ---------------- Sanitation operations (src/sanitation-contracts.ts, sanitation-stock.ts, sanitation-sensors.ts; module 12, SN-13 … SN-16) ----------------
// A contractor engagement ({registry code}/CTR/000001): the vendor, the areas it covers, the rate per verified round and the period. Drafted by the
// executive officer; approved by a different person with policy approval power (SN-13). `code` is the work-order binding of the crew's assignments.
export type SanitationContract = {
  id: string; institution: string; jurisdiction?: string; code: string; number: string; seq: number; requestKey: string; fingerprint: string;
  vendorName: string; vendorRef: string; areaIds: string[]; areaCodes: string[]; ratePerRoundMinor: number; validFrom: string; validTo: string;
  status: 'pending' | 'active' | 'rejected' | 'suspended' | 'ended'; open?: true; version: number;
  draftedBy: string; draftedRole: string; draftedAt: string; reason: string;
  decision?: { by: string; role: string; at: string; outcome: 'approved' | 'rejected'; note: string; authorityReference?: string; auto?: true };
  history: HistoryEntry[]; synthetic?: boolean;
};
export type InvoiceLine = { roundId: string; roundNumber: string; areaCode: string; day: string; verifiedAt: string; amountMinor: number };
export type PayoutAttempt = { n: number; at: string; outcome: 'paid' | 'failed' | 'lost'; permanent?: boolean; error?: string; reference?: string };
// A contractor invoice ({registry code}/INV/000001), recorded only when it matches the engagement rate and verified (closed) rounds. Payment goes
// out only after approval by a different authorized person; `payout` tracks the simulated provider calls (idempotent by invoice).
export type SanitationInvoice = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string;
  contractId: string; contractCode: string; contractNumber: string; vendorName: string; vendorInvoiceRef: string; lines: InvoiceLine[]; roundIds: string[];
  amountMinor: number; expectedMinor: number; currency: 'INR'; status: 'matched' | 'approved' | 'rejected' | 'paid' | 'payout_failed'; version: number;
  recordedBy: string; recordedRole: string; recordedAt: string;
  decision?: { by: string; role: string; at: string; outcome: 'approved' | 'rejected'; note: string; authorityReference?: string };
  payout?: { state: 'pending' | 'sending' | 'paid' | 'failed'; attempts: number; maxAttempts: number; nextAttemptAt: string; leaseUntil?: string; lastError?: string; reference?: string;
    paidAt?: string; releasedBy: string; releasedAt: string; log: PayoutAttempt[] };
  history: HistoryEntry[]; synthetic?: boolean;
};
// A cleaning consumable of one temple with its running counters (SN-15). onHand = received + returned + adjusted − issued; every change is also a
// SanitationMove, and each move bumps `version`, so racing moves on one item serialize and re-check the balance.
export type SanitationItem = {
  id: string; institution: string; jurisdiction?: string; code: string; name: string; unit: string; lowStockAt: number; status: 'active' | 'retired';
  onHand: number; receivedQty: number; issuedQty: number; consumedQty: number; returnedQty: number; adjustedQty: number; low: boolean; version: number;
  requestKey: string; createdBy: string; createdAt: string; history: HistoryEntry[]; synthetic?: boolean;
};
export type SanitationMove = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; itemId: string; itemCode: string; type: 'receipt' | 'issue' | 'consume' | 'return' | 'adjust';
  quantity: number; roundId?: string; roundNumber?: string; supplierLot?: string; reason?: string; requestKey: string; fingerprint: string;
  by: string; role: string; at: string; onHandAfter: number; synthetic?: boolean;
};
// A registered sensor device tied to one area (SN-16). Only a hash of its key is kept; the key is shown once when it is registered.
export type SanitationSensor = {
  id: string; institution: string; jurisdiction?: string; code: string; name: string; kind: string; unit: string; areaId: string; areaCode: string;
  op: 'gt' | 'lt'; threshold: number; severity: 'critical' | 'major' | 'minor'; action: 'inspection' | 'corrective-action'; ownerPersonId?: string; ownerAssignmentId?: string;
  keyHash: string; status: 'active' | 'disabled'; lastSeq: number; lastValue?: number; lastMeasuredAt?: string; streak: number; lastTriggerAt?: string; openRoundId?: string;
  version: number; requestKey: string; createdBy: string; createdAt: string; history: HistoryEntry[]; synthetic?: boolean;
};
// One accepted reading (`key` = sensor:seq is unique, so a replay never stores twice). `digest` fingerprints value and time to tell a replay from a conflict.
export type SanitationReading = {
  id: string; key: string; sensorId: string; institution: string; jurisdiction?: string; areaId: string; seq: number; value: number; measuredAt: string; receivedAt: string;
  digest: string; breach: boolean; outOfOrder?: true; routed?: { roundId: string; roundNumber: string; action: string }; synthetic?: boolean;
};

// ---------------- Governance, government cases and court orders (src/governance*.ts, module 13) ----------------
// Records about one temple carry the temple as `institution` (so temple scoping and evidence stay per temple) with its state scope and
// district. Ministry case records also carry the `docket`: officers act on a record only when their assignment's case reference is that docket.
export type GovRequest = { key: string; action: string; fingerprint: string; by: string; at: string };
export type GovOrigin = { kind: 'inspection' | 'finding' | 'resolution' | 'court-order' | 'committee'; id: string; number: string };
export type GovCase = {
  id: string; number: string; seq: number; institution: string; jurisdiction: string; stateScope: string; templeName: string; docket: string; kind: string;
  subject: string; summary: string; origin?: GovOrigin; requestKey: string;
  status: 'draft' | 'routed' | 'reviewed' | 'advice' | 'decided' | 'withdrawn';
  draftedBy: string; draftedRole: string; draftedAt: string;
  route?: { by: string; at: string; reviewer: string; dueOn: string; note: string };
  review?: { by: string; role: string; at: string; findings: string; recommendation: string; decisionDueOn: string };
  advice?: { requestedBy: string; requestedAt: string; dueOn: string; votes: { personId: string; role: string; vote: 'for' | 'against' | 'abstain'; at: string; note?: string }[];
    outcome?: 'favourable' | 'unfavourable'; recordedAt?: string };
  decision?: { by: string; role: string; at: string; outcome: string; orderNumber: string; orderText: string; effectiveFrom: string; authorityReference: string; departureReason?: string;
    directionIds: string[]; committeeId?: string; appointmentId?: string; resolutionId?: string };
  withdrawal?: { by: string; at: string; reason: string };
  courtOrderIds: string[]; requests: GovRequest[]; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type GovCourtOrder = {
  id: string; number: string; seq: number; institution: string; jurisdiction: string; stateScope: string; docket: string; requestKey: string;
  court: string; courtCaseNumber: string; kind: 'interim' | 'final'; orderDate: string; receivedOn: string; parties: string; summary: string;
  status: 'in-force' | 'stayed' | 'modified' | 'vacated' | 'disposed';
  changes: { at: string; by: string; from: string; to: string; laterOrderRef: string; laterOrderDate: string; court: string; note: string }[];
  directionIds: string[]; caseIds: string[]; links: { kind: string; ref: string; id: string; at: string; by: string }[];
  hearings?: { date: string; purpose: string; outcome?: string; recordedBy: string; recordedAt: string }[];
  recordedBy: string; recordedAt: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type GovDirection = {
  id: string; number: string; institution: string; jurisdiction: string; stateScope: string; docket: string;
  source: 'court-order' | 'government-order'; sourceId: string; sourceNumber: string; text: string; owner: 'temple' | 'ministry'; dueOn: string;
  status: 'open' | 'reported' | 'verified' | 'withdrawn'; paused?: { since: string; by: string; orderRef: string }; pausedDays: number;
  reports: { by: string; role: string; at: string; text: string; references: string }[];
  verifications: { by: string; role: string; at: string; outcome: 'accepted' | 'returned'; note: string }[];
  escalation: 0 | 1 | 2; reminded?: true; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type GovCommittee = {
  id: string; number: string; institution: string; jurisdiction: string; stateScope: string; kind: string; docket: string; termFrom: string; termTo: string;
  members: { personId: string; seat: 'chair' | 'member' | 'trustee' }[]; status: 'active' | 'expired' | 'superseded' | 'dissolved'; live?: true;
  constitutedBy: { caseId: string; caseNumber: string; orderNumber: string }; noticeSent?: true; createdAt: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type GovAppointment = {
  id: string; number: string; institution: string; jurisdiction: string; stateScope: string; personId: string; docket: string; from: string; to: string; status: 'active' | 'ended'; live?: true;
  orderNumber: string; caseId: string; caseNumber: string; createdAt: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type GovResolution = {
  id: string; number: string; seq: number; institution: string; jurisdiction: string; stateScope: string; requestKey: string;
  body: { kind: 'committee'; committeeId: string; committeeNumber: string; docket: string; members: number } | { kind: 'administrator'; appointmentId: string; personId: string };
  kind: string; title: string; text: string; meetingOn: string; proposedBy: string; proposedRole: string; proposedAt: string; votingClosesAt: string;
  status: 'voting' | 'passed' | 'failed' | 'effective' | 'sanction_required' | 'sanctioned' | 'sanction_refused' | 'lapsed';
  votes: { personId: string; vote: 'for' | 'against' | 'abstain' | 'recused'; at: string; interest?: string }[];
  tally?: { for: number; against: number; abstain: number; recused: number; members: number; quorum: number; quorate: boolean; passed: boolean; closedBy: string; closedAt: string };
  signature?: { by: string; role: string; at: string; authorityReference: string };
  sanction?: { caseId?: string; caseNumber?: string; outcome?: 'sanctioned' | 'refused'; orderNumber?: string };
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type GovMeeting = {
  id: string; number: string; seq: number; institution: string; jurisdiction: string; stateScope: string; requestKey: string; committeeId: string; committeeNumber: string; docket: string;
  date: string; venue: string; agenda: { title: string; resolutionNumber?: string }[]; status: 'scheduled' | 'held' | 'no_quorum' | 'cancelled'; scheduledBy: string; scheduledAt: string;
  attendance: { personId: string; present: boolean }[]; quorum?: { present: number; members: number; required: number; quorate: boolean }; heldBy?: string; heldAt?: string;
  minutes: { version: number; text: string; by: string; at: string }[]; minutesSigned?: { version: number; by: string; role: string; at: string; authorityReference: string };
  followUps: { id: string; text: string; ownerId: string; dueOn: string; status: 'open' | 'done'; doneAt?: string; doneNote?: string; doneBy?: string; reminded?: true }[];
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type GovInspection = {
  id: string; number: string; seq: number; institution: string; jurisdiction: string; stateScope: string; requestKey: string; inspector: string; visitedOn: string;
  scope: string; summary: string; findingIds: string[]; recommendation?: { by: string; at: string; recommendation: string; caseKind?: string; note: string }; caseId?: string;
  recordedAt: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type GovFinding = {
  id: string; number: string; seq: number; institution: string; jurisdiction: string; stateScope: string; source: 'inspection' | 'audit'; sourceId?: string; sourceNumber?: string;
  docket?: string; requestKey?: string; category: string; severity: 'serious' | 'moderate' | 'minor'; text: string; amountMinor?: number;
  raisedBy: string; raisedRole: string; raisedAt: string; dueOn: string; status: 'open' | 'answered' | 'closed';
  responses: { by: string; role: string; at: string; text: string }[]; returns: { by: string; role: string; at: string; note: string }[];
  closure?: { by: string; role: string; at: string; note: string; authorityReference?: string }; escalated?: { at: string; level: number }; caseId?: string; reminded?: true;
  // An audit objection may rest on a sanitation corrective action or a maintenance work order of the same temple; it cannot close while that record is unresolved.
  linked?: { kind: 'sanitation-action' | 'maintenance-work-order'; id: string; number: string };
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};

// ---------------- Staff & Governance, workforce side (src/staffing.ts, module 17) ----------------
type StaffBase = { institution: string; jurisdiction: string; stateScope: string; requestKey?: string; version: number; history: HistoryEntry[]; synthetic?: boolean };
// A unit (department, section) or a position in it; a position reports to another position and may be held by one person at a time.
export type StaffOrg = StaffBase & {
  id: string; kind: 'unit' | 'position'; code: string; name: string; parentId?: string; reportsTo?: string; status: 'active' | 'retired';
  holder?: { personId: string; assignmentId: string; since: string }; heldBefore: { personId: string; from: string; to: string }[]; createdBy: string; createdAt: string;
};
// An acting arrangement: a subset of the delegator's permissions, same temple, bounded dates, approved against an authority instrument.
export type StaffDelegation = StaffBase & {
  id: string; number: string; seq: number; delegator?: { personId: string; assignmentId: string; role: string }; delegate: { personId: string; assignmentId?: string };
  actions: string[]; unitId?: string; instrument: { kind: 'order' | 'letter' | 'court-order' | 'government-order'; reference: string; date: string; courtOrderId?: string };
  from: string; to: string; status: 'proposed' | 'active' | 'rejected' | 'revoked'; reason: string; proposedBy: string; proposedAt: string;
  decision?: { by: string; at: string; outcome: 'approve' | 'reject'; authorityReference?: string; note: string }; revocation?: { by: string; at: string; reason: string }; courtAppointed?: true;
  // The acting assignment created in Identity & Access when the delegator activated the approved delegation (their own session, their own authority instruments).
  granted?: { assignmentId: string; accountId: string; at: string };
};
// A person who works at the temple: a priest, staff member, contract worker or volunteer, with the records the entry rests on.
export type StaffWorker = StaffBase & {
  id: string; code: string; personId?: string; name: string; category: 'priest' | 'staff' | 'contractor' | 'volunteer'; positionId?: string; status: 'active' | 'inactive';
  basis: { kind: 'assignment' | 'qualification' | 'contract' | 'induction' | 'manual'; reference: string; verified: boolean };
  induction?: { completedOn: string; validUntil: string; topics: string; by: string; at: string }; recordedBy: string; recordedAt: string;
};
export type StaffShift = StaffBase & {
  id: string; number: string; seq: number; date: string; start: string; end: string; hours: number; post: string; capacity: number; needsInduction: boolean;
  status: 'draft' | 'published' | 'cancelled'; assigned: { workerId: string; by: string; at: string }[]; createdBy: string; createdAt: string; publishedBy?: string; publishedAt?: string;
};
export type StaffAttendance = StaffBase & {
  id: string; key: string; shiftId: string; workerId: string; date: string; status: 'present' | 'late' | 'absent' | 'excused'; minutes: number; note?: string; recordedBy: string; recordedAt: string;
  corrections: { by: string; at: string; reason: string; from: { status: string; minutes: number }; to: { status: string; minutes: number } }[]; exportId?: string;
};
export type StaffPayrollExport = StaffBase & {
  id: string; number: string; seq: number; periodFrom: string; periodTo: string; format: string; status: 'proposed' | 'issued' | 'rejected';
  rows: { workerId: string; code: string; name: string; category: string; shifts: number; present: number; late: number; absent: number; excused: number; minutes: number; sources: string[] }[];
  totals: { workers: number; shifts: number; present: number; late: number; absent: number; excused: number; minutes: number }; csv?: string; fingerprint: string; generatedBy: string; generatedAt: string;
  decision?: { by: string; at: string; outcome: 'approve' | 'reject'; authorityReference?: string; note: string };
};
export type StaffBudget = StaffBase & {
  id: string; number: string; seq: number; period: string; periodFrom: string; periodTo: string; revision: number; parentId?: string; status: 'draft' | 'proposed' | 'approved' | 'rejected' | 'superseded';
  lines: { code: string; head: string; amountMinor: number }[]; totalMinor: number; reason: string; proposedBy: string; proposedAt: string; resolutionId?: string;
  decision?: { by: string; at: string; outcome: 'approve' | 'reject'; authorityReference?: string; note: string }; needsCommittee: boolean;
  actuals: { code: string; amountMinor: number; source: string; reference: string; by: string; at: string }[];
};

// Contract labour (src/staffing.ts, rule CL-1): the temple's budget for contract workers engaged by the day, with the approved daily rate per
// trade. `committedMinor` is the running total of live engagements (completed ones at their actual days); it can never pass amountMinor.
export type LabourBudget = StaffBase & {
  id: string; number: string; seq: number; period: string; periodFrom: string; periodTo: string; amountMinor: number; committedMinor: number;
  rates: { trade: string; label: string; dailyMinor: number }[]; status: 'proposed' | 'approved' | 'rejected' | 'superseded'; reason: string;
  proposedBy: string; proposedAt: string; parentId?: string; decision?: { by: string; at: string; outcome: 'approve' | 'reject'; authorityReference?: string; note: string };
};
// One contract worker engaged for one day or several days at the budget's daily rate for the trade.
export type LabourEngagement = StaffBase & {
  id: string; number: string; seq: number; budgetId: string; firm: string; worker: { name: string; personId?: string }; trade: string; from: string; to: string;
  days: number; dailyMinor: number; totalMinor: number; status: 'engaged' | 'completed' | 'cancelled'; actualDays?: number; engagedBy: string; engagedAt: string; note?: string;
};

// ---------------- Government oversight (src/oversight-flags.ts, src/oversight-exports.ts, module 18) ----------------
// A red flag raised by a configured rule (OV-1) from existing records about one temple. `dedupeKey` (rule kind and subject) is unique among live flags,
// so a repeated scan or a concurrent one updates the live flag instead of raising another. Escalation moves the flag from the temple's executive
// officer (level 0) to the district officers (1) and the state officers (2). Never deleted.
export type OvFlag = {
  id: string; number: string; seq: number; institution: string; jurisdiction: string; stateScope: string; kind: string; dedupeKey: string; live?: true;
  subject: { kind: string; id?: string; number?: string }; severity: 'high' | 'medium'; status: 'open' | 'responded' | 'closed' | 'dismissed';
  level: 0 | 1 | 2; levelSince: string; responseDueOn: string; detectedOn: string; detectedAt: string; lastSeenAt: string; occurrences: number; clearedAt?: string;
  facts: Record<string, string | number | boolean>; recurrenceOf?: string;
  acknowledgements: { by: string; role: string; at: string; level: number }[];
  responses: { by: string; role: string; at: string; level: number; text: string }[]; returns: { by: string; role: string; at: string; note: string }[];
  escalations: { at: string; from: number; to: number; reason: 'no_response' | 'manual'; by?: string; note?: string }[];
  closure?: { by: string; role: string; at: string; outcome: 'resolved' | 'dismissed'; note: string; authorityReference?: string };
  remediationIds: string[]; visitIds: string[]; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// One remediation step of a flag: raised by an officer or planned by the temple, reported done by the temple and verified or returned by an independent
// inspector's follow-up visit.
export type OvRemediation = {
  id: string; number: string; seq: number; institution: string; jurisdiction: string; stateScope: string; flagId: string; flagNumber: string; requestKey: string;
  text: string; dueOn: string; status: 'open' | 'reported' | 'verified'; createdBy: string; createdRole: string; createdAt: string; createdLevel: number;
  reports: { by: string; role: string; at: string; text: string }[]; returns: { by: string; role: string; at: string; note: string; visitId: string }[];
  verification?: { by: string; role: string; at: string; note: string; visitId: string }; overdueNotified?: true; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// A follow-up inspection visit scheduled against a flag (and some of its remediation steps), recorded with per-step results.
export type OvVisit = {
  id: string; number: string; seq: number; institution: string; jurisdiction: string; stateScope: string; flagId: string; flagNumber: string; requestKey: string;
  scheduledOn: string; inspector: string; remediationIds: string[]; status: 'scheduled' | 'done' | 'missed' | 'cancelled'; scheduledBy: string; scheduledAt: string;
  outcome?: 'satisfactory' | 'partial' | 'unsatisfactory'; note?: string; recordedBy?: string; recordedAt?: string; results?: { remediation: string; result: 'verified' | 'returned' }[];
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// A controlled evidence export: requested with a purpose, approved by an independent officer, generated once from records in the requester's scope and
// downloaded only by the requester within the expiry and download limits. The generated content is kept so the checksum can be verified.
export type OvExport = {
  id: string; number: string; seq: number; stateScope: string; scopeJurisdiction?: string; requestKey: string; exportKind: 'flags' | 'remediations' | 'evidence';
  filters: { from?: string; to?: string; temple?: string; flagKind?: string; status?: string }; purpose: string;
  status: 'requested' | 'approved' | 'rejected' | 'generated' | 'revoked'; requestedBy: string; requestedRole: string; requestedAt: string;
  decision?: { by: string; role: string; at: string; outcome: 'approved' | 'rejected'; note: string; authorityReference?: string }; expiresAt?: string; maxDownloads: number;
  downloads: { at: string; by: string; sha256: string; rows: number }[];
  generated?: { at: string; rows: number; bytes: number; sha256: string; columns: string[]; truncated: boolean; content: string };
  revoked?: { by: string; at: string; note: string }; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// ---------------- Tenders, Contracts & Works (src/tenders.ts, src/works.ts; module 16) ----------------
// A vendor in one temple's register ({registry code}/VEN/000001): verified by a different person before it can bid (TW-2); debarment with an
// authority instrument and an end date.
export type TenderVendor = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; name: string; registrationRef: string; categories: string[]; city: string;
  status: 'pending' | 'verified' | 'rejected'; registeredBy: string; registeredAt: string;
  verification?: { by: string; at: string; outcome: 'verified' | 'rejected'; note: string; authorityReference: string };
  debarment?: { from: string; until: string; reason: string; by: string; at: string; authorityReference: string; liftedBy?: string; liftedAt?: string; liftReason?: string };
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type TenderItem = { code: string; description: string; unit: string; quantity: number; estimateRateMinor: number };
export type TenderStatus = 'draft' | 'routed' | 'sanctioned' | 'published' | 'opened' | 'evaluated' | 'awarded' | 'cancelled';
export type TenderSignature = { by: string; at: string; reason: string; authorityReference: string };
export type TenderRank = { bidId: string; bidNumber: string; vendorId: string; vendorName: string; totalMinor: number; qualified: boolean; votes: { qualified: number; not: number }; rank?: number; abnormallyLow: boolean };
// A tender of one temple ({registry code}/TND/000001, temple-unique code). `code` is the case binding of the evaluation panel and the procurement
// sanctioners (tender.evaluate and tender.award are case actions) and the work binding of the contractor's staff on the resulting contract.
//   draft ─► routed ─► sanctioned ─► published (corrigenda) ─► opened ─► evaluated ─► awarded ─► contract
//     └──────────┴────────┴─── cancelled (with a reason) ◄───────┴──────────┘ (an award rejected by a signer cancels for retender)
export type Tender = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; code: string; title: string; category: string; scope: string;
  items: TenderItem[]; estimateMinor: number; emdMinor: number; bidDueAt: string; status: TenderStatus;
  draftedBy: string; draftedAt: string; routedBy?: string; routedAt?: string;
  sanction?: { by: string; at: string; reason: string; authorityReference: string };
  publication?: { by: string; at: string; portalReference?: string; bidDays: number };
  corrigenda: { n: number; by: string; at: string; reason: string; previousDueAt: string; newDueAt: string }[];
  opening?: { by: string; at: string; present: string[]; bids: number };
  conflicts: { personId: string; conflicted: boolean; note: string; at: string }[];
  evaluations: { personId: string; bidId: string; qualified: boolean; reason: string; at: string }[];
  report?: { by: string; at: string; checksum: string; ranking: TenderRank[]; recommended?: { bidId: string; vendorId: string; vendorName: string; totalMinor: number }; evaluators: string[]; lowCompetition: boolean };
  award?: { status: 'pending' | 'approved' | 'rejected'; bidId: string; vendorId: string; vendorName: string; valueMinor: number; required: number; signatures: TenderSignature[]; justification?: string;
    number?: string; decidedAt?: string; rejection?: TenderSignature };
  cancelled?: { by: string; at: string; reason: string };
  contractId?: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
  // Pre-GCP batch 4 (M16-01, M16-03; src/tenders-market.ts, src/tenders-controls.ts). Absent: a single-envelope tender with no auction or retender.
  envelopes?: 'two'; financialOpening?: { by: string; at: string; qualified: string[] };
  auction?: { status: 'live' | 'closed'; startedBy: string; startedAt: string; closesAt: string; extensions: number; stepPercent: number;
    bids: { bidId: string; vendorId: string; totalMinor: number; at: string; by: string }[]; closedBy?: string; closedAt?: string };
  retenderOf?: { id: string; number: string }; retenderedAs?: { id: string; number: string };
};
// A sealed bid ({registry code}/BID/000001): quotes stay hidden from every read until the tender is opened (TW-3, TW-4). One live bid per vendor.
export type TenderBid = {
  id: string; institution: string; jurisdiction?: string; tenderId: string; tenderNumber: string; number: string; seq: number; requestKey: string; fingerprint: string;
  vendorId: string; vendorName: string; vendorRef: string; rates: { code: string; rateMinor: number }[]; totalMinor: number; emdReference: string; emdMinor: number;
  receivedAt: string; receivedBy: string; status: 'received' | 'withdrawn'; live?: true; withdrawal?: { by: string; at: string; reason: string };
  // Pre-GCP batch 4 (M16-01): the technical envelope of a two-envelope tender, a bid the vendor's own staff submitted, and the sealed price before an auction.
  technical?: { reference: string; summary: string }; submittedByVendor?: true; sealedTotalMinor?: number; sealedRates?: { code: string; rateMinor: number }[];
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type WorksItem = { code: string; description: string; unit: string; quantity: number; rateMinor: number; originalQuantity: number; extra?: boolean };
export type WorksMilestone = { id: string; name: string; dueDay: string; weight: number; status: 'open' | 'claimed' | 'certified'; progress: number;
  progressBy?: string; progressAt?: string; progressNote?: string; claimedBy?: string; claimedAt?: string; certifiedBy?: string; certifiedAt?: string; authorityReference?: string };
// A works contract ({registry code}/WC/000001) from an awarded tender: the award's vendor, items, rates and value (TW-7), versioned by amendments.
//   draft ─► (vendor acceptance) ─► active ─► completed (completion certificate; defect liability period) ─► closed (retention released)
export type WorksContract = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprintKey?: string; tenderId: string; tenderNumber: string; workRef: string;
  vendorId: string; vendorName: string; vendorRef: string; title: string; items: WorksItem[]; originalValueMinor: number; valueMinor: number;
  startDay: string; endDay: string; originalEndDay: string; securityReference: string; securityMinor: number; milestones: WorksMilestone[]; assetNumber?: string;
  status: 'draft' | 'active' | 'completed' | 'closed'; draftedBy: string; draftedAt: string;
  acceptance?: { signatory: string; signRef: string; by: string; at: string };
  execution?: { by: string; at: string; reason: string; authorityReference: string };
  completion?: { by: string; at: string; day: string; note: string; authorityReference: string; dlpUntil: string };
  closure?: { by: string; at: string; note: string };
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type WorksAmendment = {
  id: string; institution: string; jurisdiction?: string; contractId: string; contractNumber: string; number: string; seq: number; requestKey: string;
  kind: 'time' | 'quantity' | 'item'; itemCode?: string; quantity?: number; rateMinor?: number; description?: string; unit?: string; newEndDay?: string; deltaMinor: number; extensionDays: number;
  reason: string; status: 'pending' | 'approved' | 'rejected'; pending?: true; proposedBy: string; proposedAt: string; baseVersion: number;
  decision?: { by: string; at: string; reason: string; authorityReference: string }; synthetic?: boolean;
};
export type WorksMeasurement = {
  id: string; institution: string; jurisdiction?: string; contractId: string; contractNumber: string; number: string; seq: number; requestKey: string;
  itemCode: string; day: string; location: string; quantity: number; rateMinor: number; certifiedQuantity?: number; valueMinor: number;
  status: 'recorded' | 'acknowledged' | 'certified' | 'rejected' | 'billed'; recordedBy: string; recordedAt: string; acknowledgedBy?: string; acknowledgedAt?: string;
  check?: { by: string; at: string; outcome: 'certified' | 'rejected'; note: string; authorityReference: string }; billId?: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// A running or final bill ({registry code}/WB/000001). Running: every certified, unbilled measurement at the time, less retention (TW-11). Final:
// the retention held, after the defect liability period. Paid through the payout seam (simulated), idempotent by bill.
export type WorksBill = {
  id: string; institution: string; jurisdiction?: string; contractId: string; contractNumber: string; vendorName: string; number: string; seq: number; requestKey: string;
  kind: 'running' | 'final'; measurementIds: string[]; grossMinor: number; retentionMinor: number; netMinor: number;
  status: 'recorded' | 'approved' | 'rejected' | 'paid' | 'payout_failed'; recordedBy: string; recordedAt: string;
  decision?: { by: string; at: string; outcome: 'approved' | 'rejected'; reason: string; authorityReference: string };
  payout?: { releasedBy: string; releasedAt: string; attempts: number; reference?: string; paidAt?: string; lastError?: string };
  // Pre-GCP batch 4 (M16-02): synthetic GST and TDS on a running bill when the temple's procurement module is active (PX-7, provisional).
  tax?: { gstPercent: number; gstMinor: number; tdsPercent: number; tdsMinor: number; payableMinor: number; mapVersion: string };
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};

// M04-02 (pre-GCP batch 2): a ticket-counter cash till for one cashier's shift at one counter (src/counter-tills.ts). `open` and
// `cashierLive` are present only until the cash is received back (one live till per counter and per cashier, by unique index).
export type CounterTillStatus = 'issued' | 'float_disputed' | 'cancelled' | 'open' | 'closing' | 'closed' | 'variance_review' | 'handover_disputed' | 'variance_accepted';
export type CounterTill = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; counter: string;
  cashier: { personId: string; assignmentId?: string }; status: CounterTillStatus; open?: true; cashierLive?: string;
  floatMinor: number; issuedBy: string; issuedAt: string; businessDay: string;
  floatCount?: { minor: number; at: string }; openedAt?: string;
  close?: { at: string; countedMinor: number; denominations?: Record<string, number>; cashCollectionsMinor: number; cashCollections: number; cashBeforeTillMinor?: number; cashBeforeTill?: number; expectedMinor: number; varianceMinor: number; withinTolerance: boolean };
  receipt?: { by: string; at: string; countedMinor: number; matchesCashier: boolean };
  decision?: { by: string; at: string; reason: string; authorityReference: string };
  cancelled?: { by: string; at: string; reason: string };
  policy: { version: number; source: string; maxFloatMinor: number; varianceToleranceMinor: number; blindCount: boolean };
  version: number; history: HistoryEntry[]; synthetic?: true;
};
// ---------------- Procurement extensions (pre-GCP batch 4: src/procurement.ts, src/tenders-market.ts, src/tenders-controls.ts, src/maintenance-bills.ts) ----------------
export type ProcDecision = { by: string; at: string; outcome: 'approved' | 'rejected'; reason: string; authorityReference: string; acceptedExceptions?: string[] };
export type ProcPayout = { releasedBy: string; releasedAt: string; attempts: number; reference?: string; paidAt?: string; lastError?: string };
// A budget head allotment for one financial year ({registry code}/BGT/000001): committed by approved orders, spent by approved invoices (PX-1, PX-2).
export type ProcBudget = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; head: string; name: string; fiscalYear: string;
  allottedMinor: number; committedMinor: number; spentMinor: number; status: 'pending' | 'approved' | 'rejected'; recordedBy: string; recordedAt: string; decision?: ProcDecision;
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// One line of an indent or order: a kitchen ingredient, a sanitation consumable (M12-02) or other goods (GK-1, with `goods`; itemId is the goods key), quantity in the item's unit, rate in paise.
export type ProcLine = { n: number; kind: 'ingredient' | 'consumable' | 'goods'; goods?: { kind: GoodsKind }; itemId: string; name: string; unit: string; quantity: number; rateMinor: number; category: 'goods' | 'services' | 'works'; rcItem?: string };
export type ProcIndent = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; purpose: string; requiredBy: string;
  budgetId: string; budgetHead: string; lines: ProcLine[]; estimateMinor: number; status: 'pending' | 'approved' | 'rejected' | 'ordered';
  raisedBy: string; raisedAt: string; decision?: ProcDecision; orderId?: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type ProcQuote = {
  id: string; institution: string; jurisdiction?: string; indentId: string; indentNumber: string; number: string; seq: number; requestKey: string;
  vendorId: string; vendorName: string; vendorNumber: string; quoteRef: string; validUntil: string; rates: { n: number; rateMinor: number }[]; netMinor: number;
  // Phase 7: the buyer declares whether they have any interest in this supplier; a declared interest is recorded and shown to the approver.
  conflict?: { declared: boolean; note?: string }; documentRef?: string;
  recordedBy: string; recordedAt: string; synthetic?: boolean;
};
export type ProcOrderLine = ProcLine & { taxPercent: number; taxMinor: number; netMinor: number; requestId?: string; receivedQty: number; acceptedQty: number; invoicedQty: number };
export type ProcOrder = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; indentId: string; indentNumber: string;
  budgetId: string; budgetHead: string; vendorId: string; vendorName: string; vendorRef: string;
  source: { kind: 'quotes'; quoteId: string; quotes: number; lowest: boolean; justification?: string } | { kind: 'tender'; tenderId: string; tenderNumber: string; awardNumber: string }
    | { kind: 'rate_contract'; rateContractId: string; rateContractNumber: string };
  // Phase 7: a purchase made with fewer quotations than the pilot default records why; a quotation exercise never stands in for a formal tender (tenderReference names the external one, if any).
  exception?: { reason: string; by: string }; tenderReference?: string;
  // Phase 7 amendments (reduce the quantity of a line not yet received; versioned, approved by a different person; the budget commitment and the linked purchase request follow).
  revision?: number; versions?: { revision: number; at: string; by: string; netMinor: number; taxMinor: number; grossMinor: number; lines: { n: number; quantity: number; rateMinor: number; netMinor: number; taxMinor: number }[] }[];
  amendments?: { n: number; line: number; fromQty: number; toQty: number; fromRateMinor?: number; toRateMinor?: number; reason: string; proposedBy: string; proposedAt: string; status: 'pending' | 'approved' | 'rejected'; deltaGrossMinor: number; decision?: { by: string; at: string; outcome: 'approved' | 'rejected'; reason: string; authorityReference: string } }[];
  lines: ProcOrderLine[]; netMinor: number; taxMinor: number; grossMinor: number; status: 'pending' | 'approved' | 'rejected' | 'closed'; live?: true;
  preparedBy: string; preparedAt: string; decision?: ProcDecision; invoicedMinor: number; paidMinor: number; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type ProcInvoiceLine = { n: number; quantity: number; rateMinor: number; taxMinor: number; netMinor: number; expected: { maxQty: number; rateMinor: number; taxMinor: number }; issues: string[] };
export type ProcInvoice = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; orderId: string; orderNumber: string;
  vendorId: string; vendorName: string; vendorInvoiceRef: string; invoiceDay: string; lines: ProcInvoiceLine[]; netMinor: number; taxMinor: number; grossMinor: number; tdsMinor: number; payableMinor: number;
  exceptions: string[]; paymentDetail?: { version: number; last4: string }; status: 'matched' | 'exception' | 'approved' | 'rejected' | 'paid' | 'payout_failed'; recordedBy: string; recordedAt: string; decision?: ProcDecision; payout?: ProcPayout;
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// Contractor onboarding (M12-02, PX-13): synthetic identity formats and a simulated bank penny-drop, approved by a different person.
export type ProcOnboarding = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; vendorId: string; vendorName: string; vendorRef: string;
  panRef: string; gstin: string; labourLicenceRef: string; labourLicenceUntil: string; insuranceRef: string; insuranceUntil: string;
  bank: { accountLast4: string; ifsc: string; verifiedRef: string; nameMatch: boolean }; status: 'pending' | 'approved' | 'rejected'; open?: true;
  recordedBy: string; recordedAt: string; decision?: ProcDecision; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type RateContract = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; tenderId: string; tenderNumber: string; tenderCode: string; awardNumber: string;
  vendorId: string; vendorName: string; vendorRef: string; items: { code: string; description: string; unit: string; rateMinor: number; ceilingQty: number; drawnQty: number }[];
  validFrom: string; validTo: string; status: 'draft' | 'active'; draftedBy: string; draftedAt: string; execution?: { by: string; at: string; reason: string; authorityReference: string };
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type Concession = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; code: string; title: string; space: string; estateRef?: string;
  reserveFeeMinor: number; years: number; opensAt: string; closesAt: string; extensions: number; status: 'open' | 'awarded' | 'failed';
  bids: { vendorId: string; vendorName: string; feeMinor: number; at: string; by: string }[]; draftedBy: string; draftedAt: string;
  award?: { number: string; vendorId: string; vendorName: string; feeMinor: number; by: string; at: string; reason: string; authorityReference: string; licenceFrom: string; licenceTo: string };
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type TenderClarification = {
  id: string; institution: string; jurisdiction?: string; tenderId: string; tenderNumber: string; number: string; seq: number; requestKey: string; question: string;
  askedBy: string; askedAt: string; vendorId?: string; status: 'open' | 'answered'; answer?: { text: string; by: string; at: string; corrigendum: boolean }; version: number; synthetic?: boolean;
};
export type TenderChallenge = {
  id: string; institution: string; jurisdiction?: string; tenderId: string; tenderNumber: string; number: string; seq: number; requestKey: string; vendorId: string; vendorName: string;
  grounds: string; filedBy: string; filedAt: string; status: 'open' | 'upheld' | 'dismissed'; open?: true;
  decision?: { by: string; at: string; reason: string; authorityReference: string; outcome: 'upheld' | 'dismissed' }; version: number; synthetic?: boolean;
};
export type TenderSecurity = {
  id: string; key: string; institution: string; jurisdiction?: string; tenderId: string; tenderNumber: string; kind: 'emd' | 'performance'; bidId?: string; contractId?: string;
  vendorId: string; vendorName: string; reference: string; amountMinor: number; validUntil?: string; status: 'held' | 'released' | 'forfeited';
  action?: { by: string; at: string; reason: string; reference?: string; authorityReference?: string }; version: number; synthetic?: boolean;
};
export type WorksDefect = {
  id: string; institution: string; jurisdiction?: string; contractId: string; contractNumber: string; number: string; seq: number; requestKey: string; description: string; location: string;
  reportedBy: string; reportedAt: string; dueDay: string; status: 'open' | 'rectified' | 'verified'; open?: true; rectification?: { by: string; at: string; note: string };
  verification?: { by: string; at: string; note: string }; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type MaintBill = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; workOrderId: string; workOrderNumber: string; assetNumber: string;
  vendor: string; vendorInvoiceRef: string; labourMinor: number; materialsMinor: number; netMinor: number; taxMinor: number; tdsMinor: number; payableMinor: number; reworks: number;
  status: 'submitted' | 'verified' | 'approved' | 'rejected' | 'paid' | 'payout_failed'; live?: true; held?: { reworkId: string; since: string };
  submittedBy: string; submittedAt: string; verification?: { by: string; at: string; note: string }; decision?: ProcDecision; payout?: ProcPayout;
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type MaintRework = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; workOrderId: string; workOrderNumber: string; description: string;
  raisedBy: string; raisedAt: string; status: 'open' | 'rectified' | 'accepted'; open?: true; rectification?: { by: string; at: string; note: string }; acceptance?: { by: string; at: string; note: string };
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// ---------------- Asset lifecycle (src/assets-lifecycle.ts, M08-01 / M08-02 / M08-04, pre-GCP batch 7) ----------------
// A valuation of one asset by the independent valuer ({code}/VAL/000001); applies to the asset only once approved (MA-9).
export type AssetValuation = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string; assetId: string; assetNumber: string;
  kind: 'acquisition' | 'revaluation'; amountMinor: number; valuedOn: string; basis: string; reference?: string; previousMinor?: number;
  status: 'pending' | 'approved' | 'rejected'; pending?: true; by: string; role: string; at: string;
  decision?: { by: string; at: string; outcome: 'approved' | 'rejected'; note: string; authorityReference: string }; synthetic?: boolean;
};
// One depreciation run per temple and financial year ("2026-27"); the lines are fixed when the run is recorded (MA-9).
export type AssetDepreciationRun = {
  key: string; institution: string; jurisdiction?: string; financialYear: string; asOf: string; method: string; usefulLifeYears: number; residualPercent: number;
  lines: { assetId: string; assetNumber: string; costMinor: number; openingMinor: number; chargeMinor: number; closingMinor: number }[];
  totalChargeMinor: number; by: string; at: string; synthetic?: boolean;
};
export type AssetDisposal = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string; assetId: string; assetNumber: string;
  method: string; reason: string; bookValueMinor: number; proceedsMinor: number; proceedsReference?: string; status: 'proposed' | 'approved' | 'rejected'; pending?: true;
  proposedBy: string; proposedAt: string; decision?: { by: string; at: string; outcome: 'approved' | 'rejected'; note: string; authorityReference: string }; synthetic?: boolean;
};
// A move between locations of one temple, or to another temple (MA-11).
export type AssetTransfer = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string; assetId: string; assetNumber: string; assetName: string;
  type: 'location' | 'temple'; fromLocation: string; toLocation: string; toInstitution?: string; toJurisdiction?: string; reason: string; bookValueMinor?: number;
  status: 'in_transit' | 'proposed' | 'approved' | 'received' | 'rejected' | 'lapsed'; open?: true; proposedBy: string; proposedAt: string; expiresOn?: string;
  decision?: { by: string; at: string; outcome: 'approved' | 'rejected'; note: string; authorityReference: string };
  received?: { by: string; at: string; newAssetId?: string; newAssetNumber?: string }; synthetic?: boolean;
};
// Preventive maintenance schedule of one asset (MA-12).
export type AssetSchedule = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string; assetId: string; assetNumber: string;
  task: string; intervalDays: number; nextDueOn: string; active: boolean; createdBy: string; createdAt: string; lastGenerated?: { dueOn: string; workOrderId: string; workOrderNumber: string };
  version: number; synthetic?: boolean;
};
export type AssetSpare = {
  id: string; institution: string; jurisdiction?: string; code: string; name: string; unit: string; onHand: number; reorderLevel: number; version: number;
  createdBy: string; createdAt: string; synthetic?: boolean;
};
export type AssetSpareMove = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string; spareId: string; code: string;
  type: 'receipt' | 'issue' | 'return'; quantity: number; workOrderId?: string; workOrderNumber?: string; supplierRef?: string; by: string; at: string; synthetic?: boolean;
};
// QR tag of one asset: a random code, at most one active tag per asset (MA-14).
export type AssetTag = {
  id: string; institution: string; jurisdiction?: string; code: string; assetId: string; assetNumber: string; active?: true; status: 'active' | 'retired';
  issuedBy: string; issuedAt: string; retired?: { by: string; at: string; reason: string }; synthetic?: boolean;
};

// Jewellery & Heritage records (M15-01..03, pre-GCP batch 7; src/heritage-records.ts). The valuables stay in the fund store; these sit beside the
// module's rules and notifications.
export type HeritageAppraisal = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; valuableId: string; registerNumber: string; appraiser: string; reference: string;
  appraisedOn: string; valueMinor: number; key: string; sha256: string; width: number; height: number; size: number; contentType: 'image/jpeg';
  uploadedBy: string; uploadedAt: string; status: 'attached' | 'withdrawn'; withdrawn?: { by: string; at: string; reason: string }; synthetic?: boolean;
};
// A photo or document (PDF) of an ornament, chosen in the intake form or added to the item later. Uploaded first and held unlinked by its
// uploader until the intake is recorded; then linked to the item. Photos are re-encoded (metadata removed); PDFs are kept as sent.
export type HeritageEvidenceFile = {
  id: string; institution: string; jurisdiction?: string; valuableId?: string; registerNumber?: string; name: string; key: string; sha256: string; size: number;
  contentType: 'image/jpeg' | 'application/pdf'; width?: number; height?: number; uploadedBy: string; uploadedAt: string; status: 'unlinked' | 'linked'; linkedAt?: string; synthetic?: boolean;
};
export type HeritageImportRow = { line: number; fields: Record<string, string>; errors: string[]; valuableId?: string; registerNumber?: string; outcome?: 'intaken' | 'replayed' | 'refused'; refusal?: string };
export type HeritageImport = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; reference: string; status: 'staged' | 'approved' | 'rejected' | 'applied';
  rows: HeritageImportRow[]; validRows: number; invalidRows: number; stagedBy: string; stagedAt: string; digest: string;
  review?: { by: string; at: string; decision: 'approve' | 'reject'; reason: string }; applied?: { by: string; at: string; intaken: number; replayed: number; refused: number }; synthetic?: boolean;
};
export type HeritageNotice = {
  id: string; institution: string; jurisdiction?: string; dedupeKey: string; incidentId: string; incidentNumber: string; registerNumber: string; recipient: 'police' | 'insurer' | 'ministry';
  trigger: 'reported' | 'written_off' | 'claim_settled'; status: 'queued' | 'sent' | 'failed' | 'held'; attempts: number; nextAttemptAt: string; createdAt: string;
  sentAt?: string; providerRef?: string; lastError?: string; simulated: boolean; synthetic?: boolean;
};
export type HeritageArchiveEntry = { kind: string; id: string; number: string; sha256: string; chain: string };
export type HeritageArchive = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; cutoffDay: string; sealedBy: string; sealedAt: string; retainUntil: string;
  entries: HeritageArchiveEntry[]; payload: { kind: string; record: Record<string, unknown> }[]; root: string;
  restores: { by: string; at: string; restored: number; present: number; kinds: string }[]; synthetic?: boolean;
};

// Governance automation (M17-01, M17-03; pre-GCP batch 7; src/governance-automation.ts).
export type GovActualMap = { key: string; budgetId: string; budgetNumber: string; institution: string; jurisdiction?: string; map: { code: string; accounts: string[] }[]; setBy: string; setAt: string; version: number; synthetic?: boolean };
export type GovMartRun = { id: string; institution: string; jurisdiction?: string; at: string; by: string; events: number; missing: number; altered: number; missingSeqs: number[]; alteredSeqs: number[]; status: 'consistent' | 'exception'; synthetic?: boolean };
export type PayrollTransmission = {
  id: string; institution: string; jurisdiction?: string; payrollId: string; payrollNumber: string; fingerprint: string; status: 'failed' | 'reconciled' | 'exception' | 'resolved'; attempts: number;
  sentBy: string; sentAt: string; receiverRef?: string; ack?: { accepted: number; rejected: number; workers: number; minutes: number }; lastError?: string;
  mismatches: { kind: 'row_rejected' | 'row_missing' | 'row_unknown' | 'totals_mismatch'; code?: string; detail: string }[]; resolution?: { by: string; at: string; note: string }; simulated: boolean; synthetic?: boolean;
};

// Oversight packs, disclosures and privileged review (M18-02; pre-GCP batch 7; src/oversight-packs.ts).
type OvDecision = { by: string; role: string; at: string; outcome: 'approved' | 'rejected'; note: string; authorityReference?: string };
export type OvPack = {
  id: string; number: string; seq: number; stateScope: string; scopeJurisdiction: string; month: string; requestKey: string; monthKey?: string; prepKey?: string;
  status: 'prepared' | 'released' | 'rejected' | 'superseded'; preparedBy: string; preparedRole: string; preparedAt: string; sections: string[];
  content: string; sha256: string; bytes: number; decision?: OvDecision; supersedes?: { packId: string; number: string; reason: string }; supersededBy?: string;
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type OvDisclosure = {
  id: string; number: string; seq: number; stateScope: string; scopeJurisdiction: string; month: string; packId: string; packNumber: string; packSha256: string; requestKey: string;
  status: 'drafted' | 'published' | 'rejected' | 'withdrawn'; preparedBy: string; preparedRole: string; preparedAt: string; content: string; sha256: string; suppressed: number; suppressBelow: number;
  decision?: OvDecision; publishedAt?: string; withdrawn?: { by: string; at: string; note: string }; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type OvAccessReview = {
  id: string; number: string; seq: number; stateScope: string; scopeJurisdiction: string; requestKey: string; openKey?: string; windowFrom: string; windowTo: string; dueOn: string;
  status: 'open' | 'completed'; startedBy: string; startedRole: string; startedAt: string; completedAt?: string;
  items: { ref: string; personId: string; roles: string[]; privileges: string[]; usage: Record<string, number>; findings: string[];
    decision?: { outcome: 'retain' | 'removal_recommended'; by: string; role: string; at: string; note: string } }[];
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// Module catalogue, impact and temple identity (M02-01..03; pre-GCP batch 7; src/module-catalogue.ts, src/temple-identity.ts).
export type ModuleRequest = {
  id: string; institution: string; jurisdiction?: string; stateScope: string; number: string; requestKey: string; module: string; to: 'active' | 'suspended' | 'retired'; reason: string;
  // awaiting_eo: an administrator asked; the Executive Officer approves (status requested: with the Ministry) or sends it back (MA-1).
  status: 'awaiting_eo' | 'requested' | 'forwarded' | 'declined' | 'withdrawn'; openKey?: string; requestedBy: string; requestedRole?: string; requestedAt: string;
  eoApproved?: { by: string; at: string; note: string };
  preview: { from: string; missingDependencies: string[]; activeDependents: string[]; setup: Record<string, number>; rulesReady: boolean; commitments: number };
  forwarded?: { by: string; at: string; changeId: string }; declined?: { by: string; at: string; note: string; eo?: boolean }; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type ModuleImpact = {
  id: string; kind: 'assessment' | 'reactivation'; changeId: string; institution: string; jurisdiction?: string; module: string; from: string; to: string; at: string; by: string;
  commitments: { kind: string; id: string; number: string; day: string }[]; count: number; byKind: Record<string, number>; since?: string;
  acknowledged?: { by: string; at: string; note: string }; version: number; synthetic?: boolean;
};
type Names = Record<string, string>;
// ---------------- Shared bank reconciliation (src/bank-settlement.ts, SH-01, pre-GCP batch 11) ----------------
// One imported bank statement ({registry code}/BST/000001) of a temple; its lines are separate records so each can be matched, reviewed and
// claimed on its own. A line's `txnKey` (the bank's transaction id, else a hash of date, direction, amount and reference) is unique per temple,
// so a line delivered twice is recorded once and the repeat is a duplicate; `claim` (temple|journal|entry) is unique, so one book movement is
// matched to at most one line however many statements arrive concurrently.
export type BankStatement = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; statementRef: string; from: string; to: string;
  lines: number; creditsMinor: number; debitsMinor: number; by: string; role?: string; at: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type BankMovementRef = { journal: string; entryId: string; sourceKey: string; kind: string; memo: string; businessDay: string; amountMinor: number; module: string };
export type BankLine = {
  id: string; institution: string; jurisdiction?: string; statementId: string; statementNumber: string; n: number; date: string; direction: 'credit' | 'debit'; amountMinor: number;
  reference: string; bankTxnId?: string; txnKey?: string; duplicateOf?: string; narration: string;
  status: 'matched' | 'suggested' | 'unmatched' | 'amount_mismatch' | 'duplicate' | 'excluded'; claim?: string;
  match?: BankMovementRef & { how: 'reference' | 'amount_date' | 'manual'; by: string; at: string }; candidate?: BankMovementRef;
  review?: { by: string; at: string; action: string; reason: string }; importedBy: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// ---------------- Assistive helpers (src/assistive-helpers.ts, SH-05, pre-GCP batch 11) ----------------
// One suggestion of a local helper for one record; at most one open (undecided) suggestion per helper and record. It changes nothing by
// itself: staff accept, override or dismiss it (AI-2). Holds no complaint text, only the suggested values and the cues that explain them.
export type HelperSuggestion = {
  id: string; institution: string; jurisdiction?: string; helper: string; helperVersion: string; subjectKind: 'grievance'; subjectId: string; subjectNumber: string; open?: true;
  suggestion: { category?: string; priority?: string; duplicates?: { id: string; number: string; similarityPercent: number }[] }; explanation: string[]; confidencePercent: number;
  evaluation: { accuracyPercent: number; cases: number }; requestedBy: string; requestedRole: string; requestedAt: string; expiresAt: string;
  status: 'pending' | 'accepted' | 'overridden' | 'dismissed' | 'expired';
  decision?: { by: string; role: string; at: string; outcome: 'accepted' | 'overridden' | 'dismissed'; reason?: string; final?: { category?: string; priority?: string; duplicateOf?: string } };
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// The temple's own logo for its printed receipts (one per temple; the executive officer replaces it). The image is small, kept as base64.
export type TempleLogo = { id: string; institution: string; jurisdiction?: string; version: number; contentType: 'image/png' | 'image/jpeg'; size: number; sha256: string; data: string;
  uploadedBy: string; uploadedAt: string; synthetic?: boolean;
  // The logos this one replaced (newest last, at most five): a replacement never destroys the earlier image.
  previous?: { version: number; contentType: 'image/png' | 'image/jpeg'; size: number; sha256: string; data: string; uploadedBy: string; uploadedAt: string }[] };
export type TempleProfile = {
  id: string; institution: string; jurisdiction?: string; stateScope: string; version: number; requestKey: string; openKey?: string;
  status: 'draft' | 'submitted' | 'published' | 'rejected' | 'superseded'; languages: string[];
  content: { names: Names; deity: Names; description: Names; campuses: { code: string; names: Names }[]; shrines: { code: string; campus: string; names: Names; deity: Names }[] }; sha256: string;
  draftedBy: string; draftedAt: string; submittedAt?: string; decision?: { by: string; role: string; at: string; outcome: 'approved' | 'rejected'; note: string; authorityReference?: string };
  publishedAt?: string; rollbackOf?: { version: number; reason: string }; supersededBy?: number; history: HistoryEntry[]; synthetic?: boolean;
};
// Identity lifecycle (M01-01, M01-02; pre-GCP batch 7; src/identity-lifecycle.ts).
export type Succession = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; kind: 'offboarding' | 'staff_transfer' | 'suspension' | 'retirement';
  outgoing: { personId: string; accountId: string; assignmentId: string; role: string }; incoming: { personId: string; accountId: string }; effectiveOn: string; orderReference: string; reason: string;
  status: 'proposed' | 'approved' | 'rejected' | 'applied'; proposedBy: string; proposedAt: string; pendingAtProposal: number;
  decision?: { by: string; at: string; outcome: 'approved' | 'rejected'; note: string; authorityReference: string };
  applied?: { by: string; at: string; successorAssignmentId: string; outgoingEnded: boolean; moved: Record<string, number>; manual: number };
  manual?: { kind: string; id: string; number: string; reason: string }[]; openKey?: string; version: number; history: HistoryEntry[]; synthetic?: boolean;
};
export type AccessReview = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; startedBy: string; startedAt: string; dueOn: string; status: 'open' | 'completed'; completedAt?: string;
  items: { ref: string; accountId: string; personId: string; assignmentId: string; role: string; privileged: string[]; conflicts: string[]; decision?: { outcome: 'keep' | 'end'; by: string; at: string; reason: string; offboardingId?: string } }[];
  openKey?: string; version: number; synthetic?: boolean;
};
export type Offboarding = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; accountId: string; personId: string; assignmentId: string; role: string; reason: string; note: string;
  requestedBy: string; requestedAt: string; approvals: { by: string; at: string; note: string; decision: 'approve' | 'reject' }[]; needed: number; status: 'pending' | 'applied' | 'rejected'; appliedAt?: string;
  source?: { reviewId: string; item: string }; openKey?: string; version: number; synthetic?: boolean;
};

// Two approvals before a counter, amenity, lease-deposit or hall refund is paid at an EO-final temple (src/refund-approvals.ts).
export type RefundApproval = {
  id: string; institution: string; jurisdiction?: string; module: 'accommodation' | 'prasada' | 'amenity' | 'estate' | 'hall'; targetId: string; number: string;
  amountMinor: number; requestedBy: string; requestedAt: string; status: 'checking' | 'awaiting_eo' | 'approved' | 'rejected' | 'used';
  check?: { by: string; at: string }; decided?: { by: string; at: string; decision: 'approve' | 'reject'; reason: string }; usedAt?: string; version: number;
};

// ---- Red Team Phase 7 (Procurement and Stores) ----
// Supplier payment destination: versioned, changed only by an independent approval; only the last four digits, the IFSC and a salted digest are kept (synthetic accounts only).
export type VendorPayment = {
  id: string; institution: string; jurisdiction?: string; vendorId: string; vendorName: string; vendorNumber: string; version: number; requestKey: string; accountLast4: string; ifsc: string; holder: string; digest: string;
  status: 'pending' | 'approved' | 'rejected' | 'superseded'; reason: string; proposedBy: string; proposedAt: string; decision?: { by: string; at: string; outcome: 'approved' | 'rejected'; reason: string; authorityReference: string };
  pending?: true; synthetic?: boolean;
};
// Item catalogue (storeItems): one approved identity per stocked item; quantities are integers of the base unit (g, ml, piece, or the goods unit); purchase units convert by an exact integer
// factor (a change is a new version, history kept). A one-off item (occasional purchase) is a catalogue item flagged oneOff and can be promoted by approval; transactions keep the original id.
export type StoreItem = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; code: string; nameEn: string; nameKn?: string; category: string; baseUnit: StoresUnit;
  purchaseUnits: { name: string; factor: number }[]; conversionHistory: { at: string; by: string; purchaseUnits: { name: string; factor: number }[] }[];
  batchTracked: boolean; expiryTracked: boolean; minQty?: number; reorderQty?: number; location?: string; ingredientId?: string; goods?: { kind: GoodsKind };
  oneOff?: { reason: string; requester: string; estimatedPriceMinor?: number; promoted?: { at: string; by: string } };
  status: 'pending' | 'active' | 'rejected' | 'retired'; proposedBy: string; proposedAt: string; decision?: { by: string; at: string; outcome: 'approved' | 'rejected'; reason: string; authorityReference: string };
  version: number; history: HistoryEntry[]; synthetic?: boolean;
};
// Kitchen material request made from a production plan: availability check, reservation against stores lots, issue (existing StoreIssue), acknowledgement, consumption by batches,
// return after quality verification, waste, and the reconciliation issued = consumed + returned + waste + remaining.
export type MaterialRequestLine = { n: number; ingredientId: string; ingredientName: string; unit: StoresUnit; required: number; reserved: { storesLotId: string; supplierLot: string; quantity: number }[]; issuedQty: number;
  issueIds: string[]; returnedQty: number; wasteQty: number; consumedQty?: number };
export type MaterialRequest = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; planId: string; planDate: string; offeringName: string;
  lines: MaterialRequestLine[]; status: 'requested' | 'reserved' | 'partly_issued' | 'issued' | 'closed' | 'cancelled'; requestedBy: string; requestedAt: string;
  returns: { id: string; number: string; line: number; quantity: number; kitchenLotId: string; storesLotId?: string; status: 'awaiting_quality' | 'restocked' | 'quarantined' | 'discarded'; by: string; at: string; verified?: { by: string; at: string; outcome: string; note: string } }[];
  waste: { line: number; quantity: number; reason: string; by: string; at: string }[]; history: HistoryEntry[]; version: number; synthetic?: boolean;
  // Phase 8: a request for the materials of one ritual occurrence (planId = the occurrence id). Same ledger, same reservations, same lots as the kitchen requests.
  ritual?: { occurrenceId: string; occurrenceNumber: string; priestId?: string; itemId: string }; consumed?: { line: number; quantity: number; by: string; at: string; requestKey: string }[];
  // Phase 10: a request for cleaning consumables and PPE of one attendant (recipient). Same ledger and lots; `ppe` lists the line numbers that are protective equipment.
  sanitation?: { recipientId: string; purpose: string; ppe: number[]; roundId?: string; areaId?: string };
};
// Phase 6 kitchen stock recognised by the Stores ledger exactly once (unique per kitchen lot): actual remaining only, original lot identity kept, no purchase or expenditure created.
export type StoreOpeningBalance = {
  id: string; institution: string; jurisdiction?: string; kitchenLotId: string; migrationRef: string; ingredientId: string; ingredientName: string; unit: StoresUnit; lotCode: string; supplier: string;
  expiresOn: string; receivedQty: number; consumedQty: number; discardedQty: number; recognisedQty: number; location: string; valuation: 'unavailable' | 'recorded'; unitCostMinor?: number; costRecord?: { by: string; at: string; reference: string; reason: string }; recognisedBy: string; recognisedAt: string; runRef: string; synthetic?: boolean;
};
// Damage, expiry write-off, loss and disposal of stores stock: proposed by the custodian, approved by a different person (EO), DC where the value or authority requires it. The original lot is kept.
export type StoreDisposal = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; storesLotId: string; supplierLot: string; ingredientName: string; unit: StoresUnit;
  kind: 'damage' | 'expired' | 'loss' | 'disposal'; quantity: number; location: string; reason: string; evidenceRef?: string; status: 'pending' | 'approved' | 'rejected'; proposedBy: string; proposedAt: string;
  decision?: { by: string; at: string; outcome: 'approved' | 'rejected'; reason: string; authorityReference: string }; pending?: true; version: number; synthetic?: boolean;
};

// Phase 7: a stocktake session of one store location (src/stores-stocktake.ts): reference time and book quantities fixed at opening, counts and recounts, independent approval, then the adjustments.
export type Stocktake = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string; location: string; scope?: string; referenceAt: string;
  status: 'counting' | 'submitted' | 'approved' | 'rejected'; openedBy: string; submittedAt?: string;
  lines: { n: number; storesLotId: string; supplierLot: string; ingredientName: string; unit: StoresUnit; expected: number; counts: { qty: number; by: string; at: string }[] }[];
  decisions?: { by: string; at: string; outcome: string; reason: string; authorityReference: string }[]; adjustments?: { lot: string; delta: number }[]; version: number; synthetic?: boolean;
};

export type Kinds = {
  refundApprovals: RefundApproval;
  modules: ModuleSetting; changes: ModuleChange; rates: RateRevision;
  facilities: Facility; roomTypes: RoomType; nights: RoomNight; bookings: RoomBooking; blocks: RoomBlock;
  offerings: Offering; slots: ServiceSlot; coupons: Coupon;
  rooms: Room; tasks: HousekeepingTask; ingredients: Ingredient; lots: StockLot; plans: ProductionPlan; batches: ProductionBatch;
  payments: PaymentOrder; paymentEvents: HospitalityPaymentEvent; journal: HospitalityJournalEntry; deposits: CashDeposit; settlements: ProviderSettlement;
  exceptions: AccountsException; accountMaps: AccountsMap; exports: AccountsExport; guestIds: GuestIdRecord; slips: SlipJob; reprints: SlipReprint; rules: PilotRuleVersion;
  purchaseRequests: PurchaseRequest; goodsReceipts: GoodsReceipt; storesLots: StoresLot; storeIssues: StoreIssue;
  assets: Asset; assetVerifications: AssetVerification; assetEvidence: AssetEvidence; workOrders: WorkOrder;
  properties: EstateProperty; leases: Lease; rentDemands: RentDemand; rentReceipts: RentReceipt; estateJournal: HospitalityJournalEntry;
  grievances: GrievanceCase; grievanceChecks: GrievanceCheck;
  estateRecords: EstateRecord; supportRecords: SupportRecord;
  ritualOccurrences: RitualOccurrence; ritualBookingOutcomes: RitualBookingOutcome; ritualPrasadaEntitlements: RitualPrasadaEntitlement; ritualLeaves: RitualLeave; ritualConcessions: RitualConcession; ritualSubstitutions: RitualSubstitution; ritualSeries: RitualSeries; ritualDays: RitualDay; ritualPriestDays: RitualPriestDay;
  ritualSources: RitualSource; ritualAdoptions: RitualAdoption; ritualQualifications: RitualQualification; ritualSevaProfiles: RitualSevaProfile; ritualNotifications: RitualNotification; noticeConsents: NoticeConsent;
  sanitationAreas: SanitationArea; sanitationChecklists: SanitationChecklist; sanitationRounds: SanitationRound; sanitationSeries: SanitationSeries;
  sanitationActions: SanitationAction; sanitationEvidence: SanitationEvidence;
  sanitationContracts: SanitationContract; sanitationInvoices: SanitationInvoice; sanitationItems: SanitationItem; sanitationMoves: SanitationMove;
  sanitationSensors: SanitationSensor; sanitationReadings: SanitationReading; sanitationReports: SanitationReport; sanitationShifts: SanitationShift; sanitationRecords: SanitationRecord;
  govCases: GovCase; govCourtOrders: GovCourtOrder; govDirections: GovDirection; govCommittees: GovCommittee; govAppointments: GovAppointment;
  govResolutions: GovResolution; govMeetings: GovMeeting; govInspections: GovInspection; govFindings: GovFinding;
  staffOrg: StaffOrg; staffDelegations: StaffDelegation; staffWorkers: StaffWorker; staffShifts: StaffShift; staffAttendance: StaffAttendance; staffPayroll: StaffPayrollExport; staffBudgets: StaffBudget; labourBudgets: LabourBudget; labourEngagements: LabourEngagement;
  festivals: Festival; festivalShifts: FestivalShift; festivalStaffDays: FestivalStaffDay; festivalCounts: FestivalCount; festivalActions: FestivalAction; festivalIncidents: FestivalIncident;
  festivalNotices: FestivalNotice; festivalRequests: FestivalRequest; festivalDepartures: FestivalDeparture; festivalReviews: FestivalReview;
  ovFlags: OvFlag; ovRemediations: OvRemediation; ovVisits: OvVisit; ovExports: OvExport;
  tenderVendors: TenderVendor; tenders: Tender; tenderBids: TenderBid; worksContracts: WorksContract; worksAmendments: WorksAmendment; worksMeasurements: WorksMeasurement; worksBills: WorksBill;
  amenityPoints: AmenityPoint; amenityDeposits: AmenityDeposit; amenityHandovers: AmenityHandover; amenityVisits: AmenityVisit; amenitySlots: AmenitySlot; amenityAppointments: AmenityAppointment;
  amenityVehicles: AmenityVehicle; amenityServices: AmenityService; amenityServiceDays: AmenityServiceDay; amenityServiceBookings: AmenityServiceBooking; amenityRoutes: AmenityRoute;
  amenityJournal: HospitalityJournalEntry;
  instHalls: InstHall; instHallDays: InstHallDay; instProgrammes: InstProgramme; instPublications: InstPublication; instCourses: InstCourse; instEnrolments: InstEnrolment; instSessions: InstSession;
  instAnimals: InstAnimal; instFeed: InstFeed; instProduce: InstProduce; instSponsorships: InstSponsorship; instSchemes: InstScheme; instApplications: InstApplication; instAffiliates: InstAffiliate;
  instCards: InstCard; instJournal: HospitalityJournalEntry;
  floatRequests: { id:string; institution:string; day:string; counter:string; person:string; pending:boolean };
  counterTills: CounterTill; storeMovements: StoreMovement;
  vendorPayments: VendorPayment; storeItems: StoreItem; materialRequests: MaterialRequest; storeOpeningBalances: StoreOpeningBalance; storeDisposals: StoreDisposal; stocktakes: Stocktake;
  procBudgets: ProcBudget; procIndents: ProcIndent; procQuotes: ProcQuote; procOrders: ProcOrder; procInvoices: ProcInvoice; procJournal: HospitalityJournalEntry; procOnboarding: ProcOnboarding;
  rateContracts: RateContract; concessions: Concession; tenderClarifications: TenderClarification; tenderChallenges: TenderChallenge; tenderSecurities: TenderSecurity; worksDefects: WorksDefect;
  maintBills: MaintBill; maintReworks: MaintRework;
  // Pre-GCP batch 6 (src/devotee-store.ts).
  ticketBookings: TicketBooking; ticketQuotas: TicketQuota; offeringRevisions: OfferingRevision; offeringReReviews: OfferingReReview; ticketClosures: TicketClosure; ticketWaitlist: TicketWaitlist; queueTokens: QueueToken; receiptTemplates: ReceiptTemplate; givingIntents: GivingIntent; givingPledges: GivingPledge; endowments: Endowment; sponsorships: Sponsorship; donationPrints: DonationPrint; publicStays: PublicStay; guestDocuments: GuestDocument; roomDeposits: RoomDeposit; mealDispatches: MealDispatch; publicAmenityBookings: PublicAmenityBooking;
  assetValuations: AssetValuation; assetDepreciationRuns: AssetDepreciationRun; assetDisposals: AssetDisposal; assetTransfers: AssetTransfer; assetSchedules: AssetSchedule;
  assetSpares: AssetSpare; assetSpareMoves: AssetSpareMove; assetTags: AssetTag;
  heritageAppraisals: HeritageAppraisal; heritageEvidence: HeritageEvidenceFile; deityHomeDeities: HomeDeity; deityHomeVisits: DeityVisit; deityHomeDays: DeityDay; heritageImports: HeritageImport; heritageNotices: HeritageNotice; heritageJournal: HospitalityJournalEntry; heritageArchives: HeritageArchive;
  govActualMaps: GovActualMap; govMartRuns: GovMartRun; payrollTransmissions: PayrollTransmission;
  successions: Succession; accessReviews: AccessReview; offboardings: Offboarding;
  ovPacks: OvPack; ovDisclosures: OvDisclosure; ovAccessReviews: OvAccessReview;
  moduleRequests: ModuleRequest; moduleImpacts: ModuleImpact; templeProfiles: TempleProfile; templeLogos: TempleLogo;
  // Red Team Phase 5 (src/stay-governance.ts): online eligibility, cancellation policy versions, complimentary limits and complimentary stays.
  stayChanges: StayChange;
  // Pre-GCP batch 9 (src/festival-extensions-store.ts): festival broadcasts, public address, counter sales, feeds, calendar reviews, forecasts, referrals.
  festivalBroadcasts: FestivalBroadcast; festivalAnnouncements: FestivalAnnouncement; festivalPriceLists: FestivalPriceList; festivalSales: FestivalSale; festivalCounterCloses: FestivalCounterClose;
  festivalJournal: HospitalityJournalEntry; festivalFeeds: FestivalFeed; festivalFeedReadings: FestivalFeedReading; festivalCalendarReviews: FestivalCalendarReview; festivalForecasts: FestivalForecast; festivalReferrals: FestivalReferral;
  // Pre-GCP batch 8 (src/ritual-ops-store.ts).
  ritualRates: RitualRate; ritualStatements: RitualStatement; ritualPayClaims: RitualPayClaim; ritualEndowmentLinks: RitualEndowmentLink;
  ritualMaterialProfiles: RitualMaterialProfile; ritualMaterialIssues: RitualMaterialIssue; ritualJournal: HospitalityJournalEntry;
  bankStatements: BankStatement; bankLines: BankLine; helperSuggestions: HelperSuggestion;
  foodCompliance: FoodCompliance; foodEvidence: FoodEvidenceFile; quotationFiles: QuotationFile; emergencyPolicies: EmergencyPolicy; emergencyPurchases: EmergencyPurchase; foodSettings: FoodSettings; kitchenEntries: KitchenEntry; mealSponsors: MealSponsorship;
};
export type Kind = keyof Kinds;
export const keyField: { [K in Kind]: keyof Kinds[K] & string } = {
  modules: 'key', changes: 'id', rates: 'id', facilities: 'id', roomTypes: 'id', nights: 'key', bookings: 'id', blocks: 'id', offerings: 'id', slots: 'id', coupons: 'id',
  rooms: 'id', tasks: 'id', ingredients: 'id', lots: 'id', plans: 'id', batches: 'id', payments: 'id', paymentEvents: 'eventId', journal: 'id', deposits: 'id',
  settlements: 'id', exceptions: 'id', accountMaps: 'id', exports: 'id', guestIds: 'id', slips: 'id', reprints: 'id', rules: 'id',
  purchaseRequests: 'id', goodsReceipts: 'id', storesLots: 'id', storeIssues: 'id',
  assets: 'id', assetVerifications: 'id', assetEvidence: 'id', workOrders: 'id',
  properties: 'id', leases: 'id', rentDemands: 'id', rentReceipts: 'id', estateJournal: 'id',
  grievances: 'id', grievanceChecks: 'id',
  estateRecords: 'id', supportRecords: 'id',
  ritualOccurrences: 'id', ritualBookingOutcomes: 'id', ritualPrasadaEntitlements: 'id', ritualLeaves: 'id', ritualConcessions: 'id', ritualSubstitutions: 'id', ritualSeries: 'id', ritualDays: 'key', ritualPriestDays: 'key',
  ritualSources: 'id', ritualAdoptions: 'key', ritualQualifications: 'id', ritualSevaProfiles: 'key', ritualNotifications: 'id', noticeConsents: 'key',
  sanitationAreas: 'id', sanitationChecklists: 'id', sanitationRounds: 'id', sanitationSeries: 'id', sanitationActions: 'id', sanitationEvidence: 'id',
  sanitationContracts: 'id', sanitationInvoices: 'id', sanitationItems: 'id', sanitationMoves: 'id', sanitationSensors: 'id', sanitationReadings: 'id', sanitationReports: 'id', sanitationShifts: 'id', sanitationRecords: 'id',
  govCases: 'id', govCourtOrders: 'id', govDirections: 'id', govCommittees: 'id', govAppointments: 'id', govResolutions: 'id', govMeetings: 'id', govInspections: 'id', govFindings: 'id',
  staffOrg: 'id', staffDelegations: 'id', staffWorkers: 'id', staffShifts: 'id', staffAttendance: 'id', staffPayroll: 'id', staffBudgets: 'id', labourBudgets: 'id', labourEngagements: 'id',
  festivals: 'id', festivalShifts: 'id', festivalStaffDays: 'key', festivalCounts: 'id', festivalActions: 'id', festivalIncidents: 'id', festivalNotices: 'id', festivalRequests: 'id',
  festivalDepartures: 'key', festivalReviews: 'id',
  ovFlags: 'id', ovRemediations: 'id', ovVisits: 'id', ovExports: 'id',
  tenderVendors: 'id', tenders: 'id', tenderBids: 'id', worksContracts: 'id', worksAmendments: 'id', worksMeasurements: 'id', worksBills: 'id',
  amenityPoints: 'id', amenityDeposits: 'id', amenityHandovers: 'id', amenityVisits: 'id', amenitySlots: 'key', amenityAppointments: 'id', amenityVehicles: 'id', amenityServices: 'id',
  amenityServiceDays: 'key', amenityServiceBookings: 'id', amenityRoutes: 'id', amenityJournal: 'id', refundApprovals: 'id',
  instHalls: 'id', instHallDays: 'key', instProgrammes: 'id', instPublications: 'id', instCourses: 'id', instEnrolments: 'id', instSessions: 'key', instAnimals: 'id', instFeed: 'key', instProduce: 'key',
  instSponsorships: 'id', instSchemes: 'id', instApplications: 'id', instAffiliates: 'id', instCards: 'id', instJournal: 'id',
  floatRequests: 'id', counterTills: 'id', storeMovements: 'id', vendorPayments: 'id', storeItems: 'id', materialRequests: 'id', storeOpeningBalances: 'id', storeDisposals: 'id', stocktakes: 'id',
  procBudgets: 'id', procIndents: 'id', procQuotes: 'id', procOrders: 'id', procInvoices: 'id', procJournal: 'id', procOnboarding: 'id', rateContracts: 'id', concessions: 'id',
  tenderClarifications: 'id', tenderChallenges: 'id', tenderSecurities: 'id', worksDefects: 'id', maintBills: 'id', maintReworks: 'id',
  ticketBookings: 'id', ticketQuotas: 'key', offeringRevisions: 'id', offeringReReviews: 'id', ticketClosures: 'id', ticketWaitlist: 'id', queueTokens: 'id', receiptTemplates: 'id', givingIntents: 'id', givingPledges: 'id', endowments: 'id', sponsorships: 'id', donationPrints: 'id', publicStays: 'id', guestDocuments: 'id', roomDeposits: 'id', mealDispatches: 'id', publicAmenityBookings: 'id',
  assetValuations: 'id', assetDepreciationRuns: 'key', assetDisposals: 'id', assetTransfers: 'id', assetSchedules: 'id', assetSpares: 'id', assetSpareMoves: 'id', assetTags: 'id',
  heritageAppraisals: 'id', heritageEvidence: 'id', deityHomeDeities: 'id', deityHomeVisits: 'id', deityHomeDays: 'key', heritageImports: 'id', heritageNotices: 'id', heritageJournal: 'id', heritageArchives: 'id',
  govActualMaps: 'key', govMartRuns: 'id', payrollTransmissions: 'id',
  successions: 'id', accessReviews: 'id', offboardings: 'id',
  ovPacks: 'id', ovDisclosures: 'id', ovAccessReviews: 'id',
  moduleRequests: 'id', moduleImpacts: 'id', templeProfiles: 'id', templeLogos: 'id', stayChanges: 'id',
  festivalBroadcasts: 'id', festivalAnnouncements: 'id', festivalPriceLists: 'id', festivalSales: 'id', festivalCounterCloses: 'id', festivalJournal: 'id', festivalFeeds: 'id', festivalFeedReadings: 'key',
  festivalCalendarReviews: 'id', festivalForecasts: 'id', festivalReferrals: 'id',
  ritualRates: 'id', ritualStatements: 'id', ritualPayClaims: 'key', ritualEndowmentLinks: 'id', ritualMaterialProfiles: 'key', ritualMaterialIssues: 'id', ritualJournal: 'id',
  bankStatements: 'id', bankLines: 'id', helperSuggestions: 'id', foodCompliance: 'id', foodEvidence: 'id', quotationFiles: 'id', emergencyPolicies: 'id', emergencyPurchases: 'id', foodSettings: 'id', kitchenEntries: 'id', mealSponsors: 'id',
};
// Unique field sets (partial index semantics: a set applies only to records that have every field).
export const uniqueSets: { [K in Kind]: string[][] } = {
  modules: [['key']],
  // One pending module change per temple and module; one pending rate revision per room type or offering.
  changes: [['id'], ['moduleKey', 'pending']],
  rates: [['id'], ['target', 'pending']],
  facilities: [['id'], ['institution', 'code']],
  roomTypes: [['id'], ['institution', 'code']],
  nights: [['key']],
  // Idempotency keys and numbers are unique per temple.
  bookings: [['id'], ['institution', 'requestKey'], ['institution', 'number']],
  blocks: [['id']],
  offerings: [['id'], ['institution', 'code']],
  slots: [['id'], ['offeringId', 'date', 'start']],
  coupons: [['id'], ['institution', 'requestKey'], ['institution', 'number']],
  rooms: [['id'], ['institution', 'label']],
  tasks: [['id'], ['institution', 'sourceKey']],
  ingredients: [['id'], ['institution', 'code']],
  lots: [['id'], ['institution', 'ingredientId', 'lotCode']],
  plans: [['id'], ['slotId']],
  batches: [['id'], ['institution', 'batchCode']],
  payments: [['id'], ['targetId', 'status']],
  paymentEvents: [['eventId']],
  journal: [['id'], ['institution', 'sourceKey']],
  deposits: [['id'], ['institution', 'reference']],
  settlements: [['id'], ['institution', 'reference']],
  exceptions: [['id'], ['sourceId', 'pending']],
  accountMaps: [['id'], ['institution', 'version'], ['institution', 'pending']],
  exports: [['id'], ['institution', 'key']],
  guestIds: [['id'], ['bookingId']],
  slips: [['id'], ['institution', 'kind', 'targetId', 'copy'], ['institution', 'requestKey']],
  reprints: [['id'], ['targetId', 'pending']],
  rules: [['id'], ['scopeKey', 'rule', 'version'], ['scopeKey', 'rule', 'open']],
  // Module 7: request keys (idempotent retries) and numbers per temple; one stores lot per ingredient and supplier lot code.
  purchaseRequests: [['id'], ['institution', 'requestKey'], ['institution', 'number']],
  goodsReceipts: [['id'], ['institution', 'requestKey'], ['institution', 'number']],
  storesLots: [['id'], ['institution', 'ingredientId', 'supplierLot']],
  storeIssues: [['id'], ['institution', 'requestKey'], ['institution', 'number']],
  // Module 8: permanent asset numbers and request keys per temple; a serial number is unique per temple when given; one open work order per asset.
  assets: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['institution', 'serialNumber']],
  assetVerifications: [['id'], ['institution', 'requestKey'], ['institution', 'number']],
  assetEvidence: [['id'], ['key']],
  workOrders: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['assetId', 'open']],
  // Module 9: numbers and request keys per temple; the temple's property reference is unique per temple; one open lease per property; exactly
  // one demand per lease and period; one journal entry per business event (source key) per temple.
  properties: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['institution', 'reference']],
  leases: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['propertyId', 'open']],
  rentDemands: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['leaseId', 'period']],
  rentReceipts: [['id'], ['institution', 'requestKey'], ['institution', 'number']],
  estateJournal: [['id'], ['institution', 'sourceKey']],
  // Module 10: case numbers and intake request keys per temple.
  grievances: [['id'], ['institution', 'requestKey'], ['institution', 'number']],
  grievanceChecks: [['id']],
  // Pre-GCP batch 5 (M09, M10): numbers and request keys per temple; one open record per subject and type; one event per dedupe key.
  estateRecords: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['institution', 'openKey'], ['institution', 'dedupeKey']],
  supportRecords: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['institution', 'openKey'], ['institution', 'dedupeKey']],
  // Module 11: numbers and request keys per temple; one live occurrence per seva, day and start; one calendar day and one priest fence each.
  ritualOccurrences: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['slotKey', 'live']],
  ritualBookingOutcomes: [['id']], ritualPrasadaEntitlements: [['id'], ['institution', 'number']], ritualConcessions: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['institution', 'receiptLive']], ritualLeaves: [['id'], ['institution', 'requestKey'], ['institution', 'number']], ritualSubstitutions: [['id'], ['institution', 'requestKey'], ['institution', 'number']],
  ritualSeries: [['id'], ['institution', 'requestKey'], ['institution', 'number']],
  ritualDays: [['key']],
  ritualPriestDays: [['key']],
  // One open (not yet decided) version per source title in a scope; numbers and request keys unique.
  ritualSources: [['id'], ['number'], ['requestKey'], ['scopeKey', 'title', 'open']],
  ritualAdoptions: [['key']],
  // One open qualification per temple, person and code.
  ritualQualifications: [['id'], ['institution', 'requestKey'], ['institution', 'personId', 'code', 'open']],
  ritualSevaProfiles: [['key']],
  ritualNotifications: [['id'], ['dedupeKey']],
  noticeConsents: [['key']],
  // Module 12: area codes, checklist versions, numbers and request keys per temple; one open (pending) checklist draft per code; one live round
  // per area and start time; one open corrective action per round item.
  sanitationAreas: [['id'], ['institution', 'code'], ['institution', 'requestKey']],
  sanitationChecklists: [['id'], ['institution', 'code', 'version'], ['institution', 'code', 'open'], ['institution', 'requestKey']],
  sanitationRounds: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['slotKey', 'live']],
  sanitationSeries: [['id'], ['institution', 'requestKey'], ['institution', 'number']],
  sanitationActions: [['id'], ['institution', 'number'], ['roundId', 'itemRef', 'open']],
  sanitationEvidence: [['id'], ['key']],
  // Operations (SN-13 … SN-16): engagement codes, numbers and request keys per temple; a vendor invoice reference once per engagement; item and sensor codes per temple;
  // one move per request key; one reading per sensor sequence.
  sanitationContracts: [['id'], ['institution', 'code'], ['institution', 'number'], ['institution', 'requestKey']],
  sanitationInvoices: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['institution', 'contractId', 'vendorInvoiceRef']],
  sanitationItems: [['id'], ['institution', 'code'], ['institution', 'requestKey']],
  sanitationMoves: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  sanitationSensors: [['id'], ['institution', 'code'], ['institution', 'requestKey']],
  sanitationReadings: [['id'], ['key']],
  sanitationReports: [['id'], ['institution', 'reference'], ['institution', 'dedupeKey']],
  sanitationShifts: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  sanitationRecords: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  // Module 13: case and order numbers per state scope; numbers and request keys per temple; a court order (court, case number, order date) once
  // per temple; one committee and one administrator in force per temple; direction numbers per temple.
  govCases: [['id'], ['stateScope', 'number'], ['institution', 'requestKey']],
  govCourtOrders: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['institution', 'court', 'courtCaseNumber', 'orderDate']],
  govDirections: [['id'], ['institution', 'number']],
  govCommittees: [['id'], ['institution', 'number'], ['institution', 'live']],
  govAppointments: [['id'], ['institution', 'number'], ['institution', 'live']],
  govResolutions: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  govInspections: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  govFindings: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  govMeetings: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  staffOrg: [['id'], ['institution', 'code'], ['institution', 'requestKey']], staffDelegations: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  staffWorkers: [['id'], ['institution', 'code'], ['institution', 'requestKey']], staffShifts: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  staffAttendance: [['id'], ['institution', 'key']], staffPayroll: [['id'], ['institution', 'number'], ['institution', 'requestKey']], staffBudgets: [['id'], ['institution', 'number'], ['institution', 'requestKey']], labourBudgets: [['id'], ['institution', 'number'], ['institution', 'requestKey']], labourEngagements: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  // Module 13: temple-unique festival code and number; request keys per temple; one current published notice per festival and topic; one review per festival;
  // one departure record per shuttle, day and time; the person-day fence is keyed by person and IST day.
  festivals: [['id'], ['institution', 'code'], ['institution', 'number'], ['institution', 'requestKey']],
  festivalShifts: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  festivalStaffDays: [['key']],
  festivalCounts: [['id'], ['institution', 'requestKey']],
  festivalActions: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  festivalIncidents: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  festivalNotices: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['festivalId', 'topic', 'current']],
  festivalRequests: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  festivalDepartures: [['key']],
  festivalReviews: [['id'], ['festivalId'], ['institution', 'requestKey']],
  // Module 18: flag numbers per temple; one live flag per temple and dedupe key; request keys per temple (export numbers and keys per state scope).
  ovFlags: [['id'], ['institution', 'number'], ['institution', 'dedupeKey', 'live']],
  ovRemediations: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  ovVisits: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  ovExports: [['id'], ['stateScope', 'number'], ['stateScope', 'requestKey']],
  // Module 16: numbers and request keys per temple; a vendor registration reference and a tender code once per temple; one live bid per vendor and
  // tender; one contract per tender; one pending amendment per contract.
  tenderVendors: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['institution', 'registrationRef']],
  tenders: [['id'], ['institution', 'code'], ['institution', 'number'], ['institution', 'requestKey']],
  tenderBids: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['tenderId', 'vendorId', 'live']],
  worksContracts: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['tenderId']],
  worksAmendments: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['contractId', 'pending']],
  worksMeasurements: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  worksBills: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  // Module 14: point codes, numbers and request keys per temple; a rack holds one deposit at a time; one open handover per point; a vehicle is parked
  // once per lot; one appointment slot and one service day record each; one current published route revision per code.
  amenityPoints: [['id'], ['institution', 'code'], ['institution', 'number'], ['institution', 'requestKey']],
  amenityDeposits: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['pointId', 'rack', 'held'], ['institution', 'token']],
  amenityHandovers: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['pointId', 'open']],
  amenityVisits: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  amenitySlots: [['key']],
  amenityAppointments: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  amenityVehicles: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['pointId', 'plate', 'parked']],
  amenityServices: [['id'], ['institution', 'code'], ['institution', 'number'], ['institution', 'requestKey']],
  amenityServiceDays: [['key']],
  amenityServiceBookings: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  refundApprovals: [['id']],
  amenityRoutes: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['institution', 'code', 'current'], ['institution', 'code', 'revision']],
  // One journal entry per amenity fee (pre-GCP batch 1): unique per temple and source key, so a retried charge never posts twice.
  amenityJournal: [['id'], ['institution', 'sourceKey']],
  // Module 19: numbers and request keys per temple; hall and course codes, animal tags, scheme codes and affiliate codes per temple; one booking document per hall and
  // day; one class session per course and day; one feed and produce log per shed, day and item or kind; one student per course and one applicant per scheme and year;
  // one open draft and one current published card per source; one journal entry per business event per temple.
  instHalls: [['id'], ['institution', 'code'], ['institution', 'number'], ['institution', 'requestKey']],
  instHallDays: [['key']],
  instProgrammes: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  instPublications: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  instCourses: [['id'], ['institution', 'code'], ['institution', 'number'], ['institution', 'requestKey']],
  instEnrolments: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['courseId', 'studentKey', 'live']],
  instSessions: [['key']],
  instAnimals: [['id'], ['institution', 'tag'], ['institution', 'number'], ['institution', 'requestKey']],
  instFeed: [['key']],
  instProduce: [['key']],
  instSponsorships: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  instSchemes: [['id'], ['institution', 'code'], ['institution', 'number'], ['institution', 'requestKey']],
  instApplications: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['schemeId', 'applicantKey', 'year']],
  instAffiliates: [['id'], ['institution', 'code'], ['institution', 'number'], ['institution', 'requestKey']],
  instCards: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['sourceId', 'current'], ['sourceId', 'draftOpen']],
  instJournal: [['id'], ['institution', 'sourceKey']],
  // M04-02: till numbers and request keys per temple; one live till per counter and one per cashier.
  floatRequests: [['id']], counterTills: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['institution', 'counter', 'open'], ['institution', 'cashierLive']],
  // M07-02: movement numbers and request keys per temple; one pending count per stores lot.
  storeMovements: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['storesLotId', 'pending']],
  // Phase 7: item codes, numbers and request keys per temple; one recognition per kitchen lot (migration); one pending disposal per lot and location.
  vendorPayments: [['id'], ['vendorId', 'version'], ['vendorId', 'pending'], ['institution', 'requestKey']],
  storeItems: [['id'], ['institution', 'code'], ['institution', 'number'], ['institution', 'requestKey']],
  materialRequests: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  storeOpeningBalances: [['id'], ['kitchenLotId'], ['institution', 'migrationRef']],
  storeDisposals: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  stocktakes: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  // Pre-GCP batch 4: numbers and request keys per temple; one head per year; one quote per vendor per indent; one live order per indent; one invoice
  // reference per vendor; one journal entry per source; one open onboarding per vendor; one rate contract per tender; one open challenge per vendor and
  // tender; one security record per tender, bid or contract and kind; one live bill and one open rework per work order.
  procBudgets: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['institution', 'fiscalYear', 'head']],
  procIndents: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  procQuotes: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['indentId', 'vendorId']],
  procOrders: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['indentId', 'live']],
  procInvoices: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['institution', 'vendorId', 'vendorInvoiceRef']],
  procJournal: [['id'], ['institution', 'sourceKey']],
  procOnboarding: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['institution', 'vendorId', 'open']],
  rateContracts: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['tenderId']],
  concessions: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['institution', 'code']],
  tenderClarifications: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  tenderChallenges: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['tenderId', 'vendorId', 'open']],
  tenderSecurities: [['id'], ['key']],
  worksDefects: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  maintBills: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['workOrderId', 'live']],
  maintReworks: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['workOrderId', 'open']],
  // Pre-GCP batch 6. M03-01: booking numbers and request keys per temple; one quota fence per slot.
  ticketBookings: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  ticketQuotas: [['key']],
  // M03-02: one open revision and one open re-review request per offering.
  offeringRevisions: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['itemId', 'open']],
  offeringReReviews: [['id'], ['stateScope', 'number'], ['itemId', 'open']],
  ticketClosures: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  ticketWaitlist: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['slotId', 'contactDigest', 'open']],
  queueTokens: [['id'], ['institution', 'area', 'day', 'number'], ['institution', 'requestKey']],
  receiptTemplates: [['id'], ['institution', 'kind', 'version'], ['institution', 'requestKey'], ['institution', 'kind', 'open'], ['institution', 'kind', 'current']],
  givingIntents: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  givingPledges: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  endowments: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  sponsorships: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['institution', 'kind', 'on', 'live']],
  donationPrints: [['id'], ['institution', 'requestKey'], ['receiptId', 'copy']],
  publicStays: [['id'], ['targetId']],
  guestDocuments: [['id'], ['bookingId']],
  roomDeposits: [['id'], ['bookingId']],
  publicAmenityBookings: [['id'], ['targetId']],
  mealDispatches: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  // M08-01/02/04 (batch 7): numbers and request keys per temple; one pending valuation, disposal and open transfer per asset; one run per
  // temple and year; one spare code per temple; one active tag per asset and one tag code everywhere.
  assetValuations: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['assetId', 'pending']],
  assetDepreciationRuns: [['key']],
  assetDisposals: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['assetId', 'pending']],
  assetTransfers: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['assetId', 'open']],
  assetSchedules: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  assetSpares: [['id'], ['institution', 'code']],
  assetSpareMoves: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  assetTags: [['id'], ['code'], ['assetId', 'active']],
  heritageAppraisals: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  heritageEvidence: [['id']],
  // Deity Home Booking: one deity name per temple; one live visit per deity and day (the day fence).
  deityHomeDeities: [['id'], ['institution', 'nameKey'], ['institution', 'requestKey']],
  deityHomeVisits: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  deityHomeDays: [['key']],
  heritageImports: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  heritageNotices: [['id'], ['dedupeKey']],
  heritageJournal: [['id'], ['institution', 'sourceKey']],
  heritageArchives: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  govActualMaps: [['key']],
  govMartRuns: [['id']],
  payrollTransmissions: [['id'], ['payrollId']],
  successions: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['openKey']],
  accessReviews: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['openKey']],
  offboardings: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['openKey']],
  ovPacks: [['id'], ['stateScope', 'number'], ['stateScope', 'requestKey'], ['monthKey'], ['prepKey']],
  ovDisclosures: [['id'], ['stateScope', 'number'], ['stateScope', 'requestKey']],
  ovAccessReviews: [['id'], ['stateScope', 'number'], ['stateScope', 'requestKey'], ['openKey']],
  moduleRequests: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['openKey']],
  moduleImpacts: [['id'], ['changeId', 'kind']],
  stayChanges: [['id'], ['institution', 'requestKey']],
  templeProfiles: [['id'], ['institution', 'version'], ['institution', 'requestKey'], ['openKey']],
  templeLogos: [['id'], ['institution']],
  festivalBroadcasts: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['noticeId']],
  festivalAnnouncements: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  festivalPriceLists: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['openKey'], ['currentKey']],
  festivalSales: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  festivalCounterCloses: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['sessionKey']],
  festivalJournal: [['id'], ['institution', 'sourceKey']],
  festivalFeeds: [['id'], ['tokenHash'], ['festivalId', 'code']],
  festivalFeedReadings: [['key']],
  festivalCalendarReviews: [['id'], ['institution', 'number'], ['detectionKey'], ['openKey']],
  festivalForecasts: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['currentKey']],
  festivalReferrals: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  // Pre-GCP batch 8: one open rate proposal per seva, one live statement per priest and month, one live endowment link per endowment.
  ritualRates: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['openKey']],
  ritualStatements: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['openKey']],
  ritualPayClaims: [['key']],
  ritualEndowmentLinks: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['liveKey']],
  ritualMaterialProfiles: [['key']],
  ritualMaterialIssues: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  ritualJournal: [['id'], ['institution', 'sourceKey']],
  // SH-01 (pre-GCP batch 11): one statement per bank reference; a bank transaction once per temple; a book movement matched once.
  bankStatements: [['id'], ['institution', 'number'], ['institution', 'requestKey'], ['institution', 'statementRef']],
  bankLines: [['id'], ['institution', 'txnKey'], ['claim']],
  // SH-05: one undecided suggestion per helper and record.
  helperSuggestions: [['id'], ['institution', 'helper', 'subjectId', 'open']],
  foodCompliance: [['id'], ['institution', 'kind', 'number']],
  foodEvidence: [['id']],
  quotationFiles: [['id']],
  emergencyPolicies: [['id'], ['institution', 'requestKey']],
  emergencyPurchases: [['id'], ['institution', 'number'], ['institution', 'requestKey']],
  foodSettings: [['id'], ['institution']],
  kitchenEntries: [['id']],
  mealSponsors: [['id'], ['institution', 'requestKey'], ['institution', 'receiptId', 'live']],
};
export type Expect = Record<string, unknown>;
export type Filter = Record<string, unknown>;

export interface HospitalityTx {
  now(): Date;
  get<K extends Kind>(kind: K, key: string): Promise<Kinds[K] | null>;
  find<K extends Kind>(kind: K, filter: Filter): Promise<Kinds[K][]>;
  insert<K extends Kind>(kind: K, doc: Kinds[K]): Promise<'saved' | 'duplicate'>;
  update<K extends Kind>(kind: K, key: string, expect: Expect, set: Partial<Kinds[K]>, unset?: string[]): Promise<boolean>;
  updateMany<K extends Kind>(kind: K, keys: string[], expect: Expect, set: Partial<Kinds[K]>, unset?: string[]): Promise<number>;
  nextNumber(institution: string, series: string): Promise<number>;
  append(event: EvidenceInput): Promise<void>;
}
export interface HospitalityStore {
  transact<T>(run: (tx: HospitalityTx) => Promise<T>): Promise<T>;
  get<K extends Kind>(kind: K, key: string): Promise<Kinds[K] | null>;
  find<K extends Kind>(kind: K, filter: Filter, limit?: number): Promise<Kinds[K][]>;
  record(event: EvidenceInput): Promise<void>;
}
export const moduleKey = (templeId: string, module: HospitalityModule) => templeId + '|' + module;
export const nightKey = (roomTypeId: string, date: string) => roomTypeId + '|' + date;
