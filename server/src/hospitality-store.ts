// Accommodation and food/prasada records and the store contract shared by the in-memory store (dev/hospitality.ts) and MongoDB
// (src/hospitality-mongo.ts). Same rules as the fund-collection store: every state change is a conditional write inside one transaction with
// its evidence (both commit or neither does), and the uniqueness rules are declared once here and enforced by partial unique indexes in
// MongoDB and by the same checks in memory. Inventory counters (room nights, service-slot capacity) carry a version: a write applies only to
// the version it read, so two concurrent bookings of the last room cannot both succeed.
import type { EvidenceInput } from './evidence.ts';
import type { ModuleState } from './registry.ts';

export const hospitalityModules = ['accommodation', 'prasada'] as const;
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
};

// Rate revision for a paid room type or paid offering (tariff convention: proposed by `tariff.propose`, approved by an independent
// `tariff.approve` holder with a current authority instrument; one IST start date; the latest approved revision whose date has arrived applies).
export type RateRevision = {
  id: string; institution: string; jurisdiction?: string; module: HospitalityModule; target: string; targetName: string; amountMinor: number; effectiveFrom: string;
  reason: string; status: 'pending' | 'approved' | 'rejected'; pending?: true; proposedBy: string; proposedAt: string;
  decidedBy?: string; decidedAt?: string; decisionReason?: string; authorityReference?: string; synthetic?: boolean;
};

// ---- Accommodation ----
export type Facility = { id: string; institution: string; jurisdiction?: string; code: string; name: string; location: string; status: 'active' | 'retired';
  createdBy: string; createdAt: string; synthetic?: boolean };
export type RoomType = {
  id: string; institution: string; jurisdiction?: string; facilityId: string; code: string; name: string; units: number; maxGuests: number; charge: 'free' | 'paid';
  status: 'active' | 'retired'; version: number; createdBy: string; createdAt: string; history: HistoryEntry[]; synthetic?: boolean;
};
// One counter per room type and IST night (key `{roomTypeId}|{date}`). booked + blocked never exceeds the room type's units.
export type RoomNight = { key: string; institution: string; roomTypeId: string; date: string; booked: number; blocked: number; version: number };
export type BookingStatus = 'awaiting_payment' | 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled' | 'expired';
export type RoomBooking = {
  id: string; institution: string; jurisdiction?: string; registryCode: string; templeName: string; series: string; seq: number; number: string;
  requestKey: string; fingerprint: string; facilityId: string; facilityName: string; roomTypeId: string; roomTypeName: string;
  checkIn: string; checkOut: string; nights: string[]; rooms: number; guests: number;
  // Guest contact for the front desk. Shown masked in lists; never written to evidence, logs or the reporting mart.
  guest: { name: string; phone: string }; guestDisplay: string;
  charge: 'free' | 'paid'; nightlyRates: { date: string; amountMinor: number; rateId: string }[]; amountMinor: number; payment?: RecordedPayment;
  status: BookingStatus; counter?: string; bookedBy: string; bookedAt: string; businessDay: string;
  checkedIn?: { at: string; by: string; roomLabels: string[] }; checkedOut?: { at: string; by: string; early: boolean; late: boolean; released: string[] };
  cancelled?: { at: string; by: string; reason: string; kind: 'cancelled' | 'no_show'; refundDueMinor: number; released: string[] };
  // Rooms (housekeeping units) occupied by this stay, set at check-in when the room type has registered rooms.
  roomIds?: string[]; paymentExpiresAt?: string; expired?: { at: string; released: string[]; reason: string };
  history: HistoryEntry[]; version: number; policy: AppliedPolicy; synthetic?: boolean;
};
// A block takes rooms out of sale for maintenance or reserved use; it needs an independent `room.block.approve` decision.
export type RoomBlock = {
  id: string; institution: string; jurisdiction?: string; roomTypeId: string; roomTypeName: string; from: string; to: string; nights: string[]; units: number; reason: string;
  status: 'pending' | 'active' | 'rejected' | 'released'; requestedBy: string; requestedAt: string; decidedBy?: string; decidedAt?: string; decisionReason?: string;
  authorityReference?: string; releasedBy?: string; releasedAt?: string; synthetic?: boolean;
};

// ---- Food / prasada ----
export type Offering = {
  id: string; institution: string; jurisdiction?: string; code: string; name: string; kind: 'prasada' | 'meal'; unit: string; charge: 'free' | 'paid'; perReservationLimit: number;
  status: 'active' | 'retired'; createdBy: string; createdAt: string; synthetic?: boolean;
};
// Service slot: one offering on one IST date and time window, with its capacity (stock). allocated + 0 never exceeds capacity.
export type ServiceSlot = {
  id: string; institution: string; jurisdiction?: string; offeringId: string; offeringName: string; date: string; start: string; end: string;
  capacity: number; allocated: number; fulfilled: number; version: number; status: 'open' | 'closed'; createdBy: string; createdAt: string; history: HistoryEntry[]; synthetic?: boolean;
};
export type CouponStatus = 'awaiting_payment' | 'reserved' | 'partially_fulfilled' | 'fulfilled' | 'cancelled' | 'expired';
export type Coupon = {
  id: string; institution: string; jurisdiction?: string; registryCode: string; templeName: string; series: string; seq: number; number: string;
  requestKey: string; fingerprint: string; slotId: string; offeringId: string; offeringName: string; kind: Offering['kind']; unit: string; date: string; window: string;
  quantity: number; fulfilledQuantity: number; charge: 'free' | 'paid'; unitAmountMinor: number; amountMinor: number; rateId?: string; payment?: RecordedPayment;
  status: CouponStatus; counter?: string; issuedBy: string; issuedRole: string; issuedAt: string; businessDay: string;
  fulfilments: { id: string; requestKey: string; quantity: number; at: string; by: string; counter?: string; batches?: { batchId: string; batchCode: string; quantity: number }[] }[];
  cancelled?: { at: string; by: string; reason: string; releasedQuantity: number; refundDueMinor: number };
  paymentExpiresAt?: string; expired?: { at: string; releasedQuantity: number; reason: string };
  history: HistoryEntry[]; version: number; policy: AppliedPolicy; synthetic?: boolean;
};

// ---------------- Housekeeping (src/housekeeping.ts) ----------------
export type RoomStatus = 'ready' | 'occupied' | 'dirty' | 'cleaning' | 'inspection' | 'maintenance' | 'out_of_service';
export type Room = {
  id: string; institution: string; jurisdiction?: string; roomTypeId: string; roomTypeName: string; label: string; status: RoomStatus; version: number;
  bookingId?: string; outOfService?: { from: string; to: string; nights: string[]; reason: string; by: string; at: string }; fault?: { note: string; by: string; at: string };
  history: HistoryEntry[]; createdBy: string; createdAt: string; synthetic?: boolean;
};
export type TaskStatus = 'open' | 'assigned' | 'in_progress' | 'cleaned' | 'passed' | 'failed' | 'resolved' | 'cancelled';
export type HousekeepingTask = {
  id: string; institution: string; jurisdiction?: string; roomId: string; roomLabel: string; kind: 'turnover' | 'maintenance'; sourceKey: string; bookingId?: string;
  status: TaskStatus; assignedTo?: string; cleanedBy?: string; note?: string; version: number; createdBy: string; createdAt: string; updatedAt: string;
  history: HistoryEntry[]; synthetic?: boolean;
};

// ---------------- Kitchen operations (src/kitchen.ts) ----------------
export type Ingredient = { id: string; institution: string; jurisdiction?: string; code: string; name: string; unit: 'g' | 'ml' | 'piece'; status: 'active' | 'retired';
  createdBy: string; createdAt: string; synthetic?: boolean };
export type StockLot = {
  id: string; institution: string; jurisdiction?: string; ingredientId: string; ingredientName: string; unit: Ingredient['unit']; lotCode: string; supplier: string;
  receivedQty: number; remaining: number; expiresOn: string; receivedBy: string; receivedAt: string; version: number; status: 'available' | 'depleted' | 'discarded';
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
};

// ---------------- Online payments (src/hospitality-payments.ts) ----------------
export type PaymentOrderStatus = 'pending' | 'captured' | 'failed' | 'expired' | 'captured_late' | 'refund_pending' | 'refunded' | 'refund_failed';
export type PaymentOrder = {
  id: string; institution: string; jurisdiction?: string; target: 'booking' | 'coupon'; targetId: string; number: string; module: HospitalityModule;
  amountMinor: number; currency: 'INR'; status: PaymentOrderStatus; createdBy: string; createdAt: string; expiresAt: string; updatedAt: string; version: number;
  providerRef?: string; capturedAt?: string; reason?: string; settlementId?: string;
  refund?: { key: string; amountMinor: number; status: 'pending' | 'refunded' | 'failed'; providerRef?: string; requestedBy: string; at: string; error?: string };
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
  id: string; institution: string; jurisdiction?: string; kind: 'settlement_mismatch' | 'late_capture' | 'refund_failed' | 'export_failed'; sourceId: string; amountMinor: number;
  status: 'open' | 'resolved'; raisedAt: string; raisedBy: string; detail: string; resolvedBy?: string; resolvedAt?: string; resolution?: string; pending?: true; synthetic?: boolean;
};
export type AccountsMap = {
  id: string; institution: string; jurisdiction?: string; version: number; accounts: Record<string, string>; destination: 'local-sandbox' | 'departmental';
  status: 'proposed' | 'approved' | 'rejected'; pending?: true; proposedBy: string; proposedAt: string; reason: string; decidedBy?: string; decidedAt?: string; decisionReason?: string; synthetic?: boolean;
};
export type AccountsExport = { id: string; institution: string; key: string; entryIds: string[]; totalMinor: number; mapVersion: number; destination: string;
  status: 'sent' | 'failed'; destinationRef?: string; error?: string; by: string; at: string; synthetic?: boolean };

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
export type PurchaseRequestStatus = 'pending' | 'approved' | 'rejected' | 'partially_received' | 'received';
export type PurchaseRequest = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string;
  ingredientId: string; ingredientName: string; unit: Ingredient['unit']; quantity: number; purpose: string; requiredBy: string;
  status: PurchaseRequestStatus; requestedBy: string; requestedAt: string;
  decision?: { outcome: 'approved' | 'rejected'; by: string; at: string; reason: string; authorityReference: string };
  // Cumulative over every goods receipt against this request: received (= accepted + rejected) never exceeds quantity (PS-2);
  // status is 'received' once the received quantity reaches the approved quantity, whatever was rejected.
  receivedQty: number; acceptedQty: number; rejectedQty: number; receiptIds: string[];
  version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
export type GoodsReceipt = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; requestId: string; requestNumber: string;
  ingredientId: string; ingredientName: string; unit: Ingredient['unit']; supplier: string; supplierRef: string; supplierLot: string; expiresOn?: string;
  receivedQty: number; acceptedQty: number; rejectedQty: number; rejectionReason?: string; storesLotId?: string; receivedBy: string; receivedAt: string; synthetic?: boolean;
};
// One stores lot per temple, ingredient and supplier lot code: every accepted receipt of that supplier lot adds to it.
//   acceptedQty = onHand + issuedQty (always)
export type StoresLot = {
  id: string; institution: string; jurisdiction?: string; ingredientId: string; ingredientName: string; unit: Ingredient['unit']; supplierLot: string; supplier: string;
  expiresOn?: string; acceptedQty: number; issuedQty: number; onHand: number; status: 'available' | 'depleted';
  receipts: { receiptId: string; number: string; requestId: string; requestNumber: string; supplierRef: string; quantity: number; at: string }[];
  issues: { issueId: string; number: string; quantity: number; at: string }[]; kitchenLotId?: string; version: number; createdAt: string; synthetic?: boolean;
};
export type StoreIssue = {
  id: string; institution: string; jurisdiction?: string; number: string; seq: number; requestKey: string; fingerprint: string; storesLotId: string; supplierLot: string;
  ingredientId: string; ingredientName: string; unit: Ingredient['unit']; quantity: number; destination: 'kitchen'; kitchenLotId: string;
  issuedBy: string; issuedAt: string; synthetic?: boolean;
};

export type Kinds = {
  modules: ModuleSetting; changes: ModuleChange; rates: RateRevision;
  facilities: Facility; roomTypes: RoomType; nights: RoomNight; bookings: RoomBooking; blocks: RoomBlock;
  offerings: Offering; slots: ServiceSlot; coupons: Coupon;
  rooms: Room; tasks: HousekeepingTask; ingredients: Ingredient; lots: StockLot; plans: ProductionPlan; batches: ProductionBatch;
  payments: PaymentOrder; paymentEvents: HospitalityPaymentEvent; journal: HospitalityJournalEntry; deposits: CashDeposit; settlements: ProviderSettlement;
  exceptions: AccountsException; accountMaps: AccountsMap; exports: AccountsExport; guestIds: GuestIdRecord; slips: SlipJob; reprints: SlipReprint; rules: PilotRuleVersion;
  purchaseRequests: PurchaseRequest; goodsReceipts: GoodsReceipt; storesLots: StoresLot; storeIssues: StoreIssue;
};
export type Kind = keyof Kinds;
export const keyField: { [K in Kind]: keyof Kinds[K] & string } = {
  modules: 'key', changes: 'id', rates: 'id', facilities: 'id', roomTypes: 'id', nights: 'key', bookings: 'id', blocks: 'id', offerings: 'id', slots: 'id', coupons: 'id',
  rooms: 'id', tasks: 'id', ingredients: 'id', lots: 'id', plans: 'id', batches: 'id', payments: 'id', paymentEvents: 'eventId', journal: 'id', deposits: 'id',
  settlements: 'id', exceptions: 'id', accountMaps: 'id', exports: 'id', guestIds: 'id', slips: 'id', reprints: 'id', rules: 'id',
  purchaseRequests: 'id', goodsReceipts: 'id', storesLots: 'id', storeIssues: 'id',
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
