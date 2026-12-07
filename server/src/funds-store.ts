// Fund collection records and the store contract shared by the in-memory store (dev/funds.ts) and MongoDB (src/funds-mongo.ts).
// Every state change is a conditional write inside one transaction with its evidence: both commit or neither does. Uniqueness rules
// (idempotency keys, receipt numbers, remittance references, one open opening per box, one pending module change per temple) are
// declared once here and enforced by unique indexes in MongoDB and by the same checks in memory.
import type { EvidenceInput } from './evidence.ts';
import type { FindCategory, PaymentMode } from './fund-policy.ts';
import type { ModuleState } from './registry.ts';

export type AppliedFundPolicy = { version: string; source: string };

export type FundModule = { templeId: string; stateScope: string; jurisdiction: string; state: ModuleState; version: number; updatedAt: string; lastChangeId?: string; synthetic?: boolean };
export type FundModuleChange = {
  id: string; templeId: string; stateScope: string; jurisdiction: string; from: ModuleState; to: ModuleState; baseVersion: number; reason: string;
  proposedBy: string; proposedAt: string; status: 'pending' | 'approved' | 'rejected'; pending?: true;
  decidedBy?: string; decidedAt?: string; decisionReason?: string; authorityReference?: string; synthetic?: boolean;
};

export type DonationReceipt = {
  id: string; institution: string; jurisdiction?: string; registryCode: string; templeName: string; series: string; seq: number; number: string;
  requestKey: string; fingerprint: string;
  fund: { id: string; name: string; kind: 'general' | 'designated' };
  amountMinor: number; currency: 'INR'; mode: PaymentMode; paymentReference?: string; paymentSource: 'recorded_offline' | 'simulated';
  donorKind: 'named' | 'anonymous'; donorDisplay: string; donorId?: string;
  counter: string; cashier: string; shift: string; businessDay: string; issuedAt: string;
  // A donation receipt never admits anyone: there is no QR and no ticket; the gate refuses anything that is not a ticket QR.
  admission: 'none';
  // 'voided': cancelled or replaced through an independently approved correction; the record is kept unchanged otherwise.
  status: 'issued' | 'voided'; remittanceId?: string; reconciledAt?: string;
  image?: FundImage;
  voided?: { at: string; by: string; correctionId: string; reason: string };
  // Void-and-reissue lineage (both directions). A replacement keeps the original's counter, cashier and business day.
  replaces?: { id: string; number: string }; replacedBy?: { id: string; number: string }; reissuedBy?: string; correctionId?: string;
  // Sample statutory certificate covering this receipt (one active certificate per receipt).
  certificateId?: string;
  policy: AppliedFundPolicy; synthetic?: boolean;
};
// Optional photo attached to a donation receipt or a hundi count: re-encoded copy in private object storage under an opaque key.
export type FundImage = { key: string; version: number; contentType: 'image/jpeg'; size: number; width: number; height: number; sha256: string; attachedBy: string; attachedAt: string };
export type FundImageObject = { key: string; institution: string; owner: string; state: 'pending' | 'referenced' | 'retired' | 'deleting' | 'deleted'; createdAt: string; updatedAt: string };
// Donor details live apart from the receipt: read only by role and stated purpose, every read audited, never in evidence or the mart.
export type DonorDetail = { id: string; institution: string; receiptId: string; name: string; phone?: string; address?: string; createdAt: string; synthetic?: boolean };

export type RemittanceStatus = 'matched' | 'variance_review' | 'variance_accepted' | 'rejected';
export type Remittance = {
  id: string; institution: string; jurisdiction?: string; reference: string; kind: 'bank_deposit' | 'settlement'; depositedOn: string;
  amountMinor: number; receiptIds: string[]; receiptsTotalMinor: number; varianceMinor: number; status: RemittanceStatus; active?: true;
  createdBy: string; createdAt: string; policy: AppliedFundPolicy;
  // Hundi deposits share the reference space with donation remittances (one deposit slip is never used twice); their variance is
  // decided through the opening's exception, not the donation review.
  source?: 'hundi'; openingId?: string;
  review?: { by: string; at: string; decision: 'accept' | 'reject'; reason: string; authorityReference?: string };
  // Receipts replaced through an approved correction after reconciliation (append-only; receiptIds stays as recorded).
  substitutions?: { from: string; fromNumber: string; to: string; toNumber: string; at: string; correctionId: string }[];
  synthetic?: boolean;
};

export type HundiSeal = { number: string; appliedAt: string; appliedBy: string };
export type HundiBox = {
  id: string; institution: string; jurisdiction?: string; code: string; location: string; fund: { id: string; name: string; kind: 'general' | 'designated' };
  status: 'active' | 'retired'; seal: HundiSeal; sealHistory: HundiSeal[]; openOpeningId?: string; version: number; createdBy: string; createdAt: string;
  // Modifications (location, fund for future openings, retirement): previous and new values with the reason, append-only.
  history?: { at: string; by: string; reason: string; from: { location: string; fund: string; status: string }; to: { location: string; fund: string; status: string } }[];
  synthetic?: boolean;
};
export type HundiExceptionKind = 'seal_discrepancy' | 'witness_dispute' | 'remittance_variance';
export type HundiException = {
  id: string; kind: HundiExceptionKind; status: 'open' | 'accepted' | 'recount' | 'rejected' | 'superseded' | 'resolved'; raisedBy: string; raisedAt: string; detail: string;
  evidenceRefs?: string[]; amountMinor?: number; decidedBy?: string; decidedAt?: string; decisionReason?: string; authorityReference?: string;
};
export type HundiFind = { category: FindCategory; description: string; quantity: number; weightMilligrams?: number; evidenceRef?: string; valuableId: string };
export type HundiWitness = { personId: string; role: string; at: string; stepUp: 'verified' | 'bypass'; observedTotalMinor: number };
export type HundiStatus = 'counting' | 'awaiting_witness' | 'ready' | 'finalized' | 'remitted';
export type HundiOpening = {
  id: string; institution: string; jurisdiction?: string; series: string; seq: number; number: string; requestKey: string;
  boxId: string; boxCode: string; fund: HundiBox['fund'];
  preparedBy: string; preparedRole: string; openedAt: string; expectedSeal: string; sealFound: string; sealIntact: boolean; evidenceRefs: string[];
  status: HundiStatus; open?: true; recounts: number;
  count?: { lines: Record<string, number>; totalMinor: number; finds: HundiFind[]; countedAt: string; countedBy: string };
  witnesses: HundiWitness[]; exceptions: HundiException[];
  finalizedAt?: string; finalizedBy?: string; newSeal?: string;
  remittance?: { reference: string; depositedOn: string; amountMinor: number; varianceMinor: number; status: 'matched' | 'variance_review' | 'variance_accepted'; by: string; at: string };
  // Stable identifier of the printable count and remittance acknowledgement, assigned at finalization.
  acknowledgementNumber?: string;
  image?: FundImage;
  // Approved count adjustments after finalization (append-only; the witnessed count stays as recorded). The last one is the effective total.
  adjustments?: HundiAdjustment[];
  version: number; policy: AppliedFundPolicy; synthetic?: boolean;
};
export type HundiAdjustment = { id: string; correctionId: string; lines: Record<string, number>; totalMinor: number; deltaMinor: number; requestedBy: string; approvedBy: string; at: string;
  reason: string; evidenceRefs: string[] };
// The total that counts after approved adjustments (the witnessed count otherwise).
export const effectiveTotal = (o: HundiOpening) => o.adjustments?.length ? o.adjustments[o.adjustments.length - 1].totalMinor : o.count?.totalMinor ?? 0;
export type ValuableStatus = 'awaiting_custody' | 'in_custody' | 'transfer_pending' | 'disposal_pending' | 'disposed';
export type ValuableEvent = { at: string; by: string; action: 'recorded' | 'received' | 'transfer_requested' | 'transferred' | 'transfer_cancelled' | 'valued' | 'verified'
  | 'disposal_requested' | 'disposed' | 'disposal_rejected'; detail: Record<string, string | number | boolean> };
export type Valuable = {
  id: string; institution: string; jurisdiction?: string; openingId: string; openingNumber: string; boxCode: string; category: FindCategory; description: string;
  quantity: number; weightMilligrams?: number; evidenceRef?: string; recordedBy: string; recordedAt: string;
  status: ValuableStatus; custodyRef?: string; custodian?: string; custodyAt?: string;
  // Valuables register: per-temple register number, current location, append-only custody history, valuations and verifications.
  registerNumber?: string; location?: string; history?: ValuableEvent[]; version?: number;
  valuation?: { valueMinor: number; basis: string; by: string; at: string }; lastVerifiedAt?: string;
  pendingTransfer?: { to: string; location: string; requestedBy: string; at: string; reason: string };
  pendingDisposal?: { method: string; requestedBy: string; at: string; reason: string };
  disposal?: { method: string; approvedBy: string; at: string; reason: string };
  synthetic?: boolean;
};

// Corrections: void or void-and-reissue of a donation receipt, or an adjustment of a finalized hundi count. Requested by one person,
// decided by an independent approver; the original record is never edited beyond its voided/adjusted marker.
export type CorrectionKind = 'donation_void' | 'donation_reissue' | 'hundi_adjustment';
export type DonationProposal = { fund: { id: string; name: string; kind: 'general' | 'designated' }; amountMinor: number; mode: PaymentMode; paymentReference?: string;
  donorKind: 'named' | 'anonymous'; donorDisplay: string };
export type Correction = {
  id: string; institution: string; jurisdiction?: string; kind: CorrectionKind; target: string; targetNumber: string;
  status: 'pending' | 'approved' | 'rejected'; pending?: true; requestedBy: string; requestedRole: string; requestedAt: string; reason: string;
  changedFields: string[]; donation?: DonationProposal; donorId?: string;
  hundi?: { lines: Record<string, number>; totalMinor: number; deltaMinor: number; evidenceRefs: string[] };
  decidedBy?: string; decidedAt?: string; decisionReason?: string; authorityReference?: string; result?: { id: string; number: string };
  synthetic?: boolean;
};

// Sample statutory donation certificate (local output; format and eligibility pending departmental confirmation).
export type TaxCertificate = {
  id: string; institution: string; jurisdiction?: string; receiptId: string; receiptNumber: string; amountMinor: number; fund: string; mode: PaymentMode;
  financialYear: string; status: 'requested' | 'issued' | 'declined' | 'revoked'; active?: true;
  requestedBy: string; requestedAt: string; series?: string; seq?: number; number?: string; issuedBy?: string; issuedAt?: string; authorityReference?: string;
  closed?: { by: string; at: string; reason: string }; policy: AppliedFundPolicy; synthetic?: boolean;
};

// Variance and exception alerts, raised and escalated locally (temple reviewer first, then Ministry finance oversight).
export type FundAlert = {
  id: string; institution: string; jurisdiction?: string; sourceKey: string;
  source: { kind: 'remittance_variance' | 'seal_discrepancy' | 'witness_dispute' | 'hundi_remittance_variance' | 'valuable_missing'; id: string; ref: string; exceptionId?: string };
  amountMinor?: number; level: 'temple' | 'ministry'; status: 'open' | 'acknowledged' | 'resolved'; open?: true;
  raisedAt: string; escalatedAt?: string; acknowledged?: { by: string; at: string; note: string }; resolvedAt?: string; synthetic?: boolean;
};

// Double-entry journal (integer paise). Every entry balances; corrections are reversals, never edits.
export type JournalLine = { account: string; name: string; fund?: string; debitMinor: number; creditMinor: number };
export type JournalEntry = {
  id: string; institution: string; jurisdiction?: string; sourceKey: string; kind: string; businessDay: string; postedAt: string; postedBy: string;
  lines: JournalLine[]; totalMinor: number; reversalOf?: string; refs: Record<string, string>; memo: string; policy: AppliedFundPolicy; migrated?: true; synthetic?: boolean;
};

export type Kinds = {
  modules: FundModule; changes: FundModuleChange; donations: DonationReceipt; donors: DonorDetail; remittances: Remittance;
  boxes: HundiBox; openings: HundiOpening; valuables: Valuable;
  corrections: Correction; certificates: TaxCertificate; alerts: FundAlert; journal: JournalEntry; imageObjects: FundImageObject;
};
export type Kind = keyof Kinds;
// Natural key of each kind (the `id` field, except module settings, keyed by temple).
export const keyField: { [K in Kind]: keyof Kinds[K] & string } = {
  modules: 'templeId', changes: 'id', donations: 'id', donors: 'id', remittances: 'id', boxes: 'id', openings: 'id', valuables: 'id',
  corrections: 'id', certificates: 'id', alerts: 'id', journal: 'id', imageObjects: 'key',
};
// Unique field sets. A set applies only to records that have every field (partial index semantics).
export const uniqueSets: { [K in Kind]: string[][] } = {
  modules: [['templeId']],
  changes: [['id'], ['templeId', 'pending']],
  donations: [['id'], ['institution', 'requestKey'], ['institution', 'number']],
  donors: [['id'], ['receiptId']],
  // A reference is used by at most one active remittance (a rejected one frees it for the corrected entry).
  remittances: [['id'], ['institution', 'reference', 'active']],
  boxes: [['id'], ['institution', 'code']],
  openings: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['boxId', 'open']],
  valuables: [['id'], ['institution', 'registerNumber']],
  // One pending correction per record; one active (requested or issued) certificate per receipt; one open alert per source;
  // one journal entry per business event (idempotent posting and migration retries).
  corrections: [['id'], ['target', 'pending']],
  certificates: [['id'], ['receiptId', 'active'], ['institution', 'number']],
  alerts: [['id'], ['institution', 'sourceKey', 'open']],
  journal: [['id'], ['institution', 'sourceKey']],
  imageObjects: [['key']],
};
// Conditions: field equals value; an array means "one of"; null means "absent".
export type Expect = Record<string, unknown>;
export type Filter = Record<string, unknown>;

export interface FundTx {
  now(): Date;
  get<K extends Kind>(kind: K, key: string): Promise<Kinds[K] | null>;
  find<K extends Kind>(kind: K, filter: Filter): Promise<Kinds[K][]>;
  // 'duplicate': a unique field set is already taken (the write did not happen).
  insert<K extends Kind>(kind: K, doc: Kinds[K]): Promise<'saved' | 'duplicate'>;
  // Conditional update of one record; false when it does not exist or a condition does not hold.
  update<K extends Kind>(kind: K, key: string, expect: Expect, set: Partial<Kinds[K]>, unset?: string[]): Promise<boolean>;
  // Conditional update of many records by key; returns how many changed.
  updateMany<K extends Kind>(kind: K, keys: string[], expect: Expect, set: Partial<Kinds[K]>, unset?: string[]): Promise<number>;
  nextNumber(institution: string, series: string): Promise<number>;
  append(event: EvidenceInput): Promise<void>;
}
export interface FundStore {
  transact<T>(run: (tx: FundTx) => Promise<T>): Promise<T>;
  get<K extends Kind>(kind: K, key: string): Promise<Kinds[K] | null>;
  find<K extends Kind>(kind: K, filter: Filter, limit?: number): Promise<Kinds[K][]>;
  record(event: EvidenceInput): Promise<void>;
}

// Shared matcher (memory store and tests): the same semantics as the MongoDB filters built in funds-mongo.ts.
// A dotted field ('image.version') reads a nested value, as MongoDB does.
const valueAt = (doc: Record<string, unknown>, field: string) => field.split('.').reduce<unknown>((v, k) => v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined, doc);
export function matches(doc: Record<string, unknown>, filter: Filter): boolean {
  return Object.entries(filter).every(([field, want]) => {
    const have = field.includes('.') ? valueAt(doc, field) : doc[field];
    if (want === null) return have === undefined || have === null;
    if (Array.isArray(want)) return want.includes(have);
    if (want && typeof want === 'object' && ('$gte' in want || '$lte' in want)) {
      const range = want as { $gte?: string; $lte?: string };
      return typeof have === 'string' && (range.$gte === undefined || have >= range.$gte) && (range.$lte === undefined || have <= range.$lte);
    }
    return have === want;
  });
}
