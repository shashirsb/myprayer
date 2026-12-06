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
export type RecordedPayment = { mode: 'cash' | 'upi' | 'card'; reference?: string; source: 'recorded_offline'; amountMinor: number };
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
export type BookingStatus = 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled';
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
export type CouponStatus = 'reserved' | 'partially_fulfilled' | 'fulfilled' | 'cancelled';
export type Coupon = {
  id: string; institution: string; jurisdiction?: string; registryCode: string; templeName: string; series: string; seq: number; number: string;
  requestKey: string; fingerprint: string; slotId: string; offeringId: string; offeringName: string; kind: Offering['kind']; unit: string; date: string; window: string;
  quantity: number; fulfilledQuantity: number; charge: 'free' | 'paid'; unitAmountMinor: number; amountMinor: number; rateId?: string; payment?: RecordedPayment;
  status: CouponStatus; counter?: string; issuedBy: string; issuedRole: string; issuedAt: string; businessDay: string;
  fulfilments: { id: string; requestKey: string; quantity: number; at: string; by: string; counter?: string }[];
  cancelled?: { at: string; by: string; reason: string; releasedQuantity: number; refundDueMinor: number };
  history: HistoryEntry[]; version: number; policy: AppliedPolicy; synthetic?: boolean;
};

export type Kinds = {
  modules: ModuleSetting; changes: ModuleChange; rates: RateRevision;
  facilities: Facility; roomTypes: RoomType; nights: RoomNight; bookings: RoomBooking; blocks: RoomBlock;
  offerings: Offering; slots: ServiceSlot; coupons: Coupon;
};
export type Kind = keyof Kinds;
export const keyField: { [K in Kind]: keyof Kinds[K] & string } = {
  modules: 'key', changes: 'id', rates: 'id', facilities: 'id', roomTypes: 'id', nights: 'key', bookings: 'id', blocks: 'id', offerings: 'id', slots: 'id', coupons: 'id',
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
