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
  status: 'issued'; remittanceId?: string; reconciledAt?: string;
  policy: AppliedFundPolicy; synthetic?: boolean;
};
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
  synthetic?: boolean;
};

export type HundiSeal = { number: string; appliedAt: string; appliedBy: string };
export type HundiBox = {
  id: string; institution: string; jurisdiction?: string; code: string; location: string; fund: { id: string; name: string; kind: 'general' | 'designated' };
  status: 'active' | 'retired'; seal: HundiSeal; sealHistory: HundiSeal[]; openOpeningId?: string; version: number; createdBy: string; createdAt: string; synthetic?: boolean;
};
export type HundiExceptionKind = 'seal_discrepancy' | 'witness_dispute' | 'remittance_variance';
export type HundiException = {
  id: string; kind: HundiExceptionKind; status: 'open' | 'accepted' | 'recount' | 'rejected'; raisedBy: string; raisedAt: string; detail: string;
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
  version: number; policy: AppliedFundPolicy; synthetic?: boolean;
};
export type Valuable = {
  id: string; institution: string; jurisdiction?: string; openingId: string; openingNumber: string; boxCode: string; category: FindCategory; description: string;
  quantity: number; weightMilligrams?: number; evidenceRef?: string; recordedBy: string; recordedAt: string;
  status: 'awaiting_custody' | 'in_custody'; custodyRef?: string; custodian?: string; custodyAt?: string; synthetic?: boolean;
};

export type Kinds = {
  modules: FundModule; changes: FundModuleChange; donations: DonationReceipt; donors: DonorDetail; remittances: Remittance;
  boxes: HundiBox; openings: HundiOpening; valuables: Valuable;
};
export type Kind = keyof Kinds;
// Natural key of each kind (the `id` field, except module settings, keyed by temple).
export const keyField: { [K in Kind]: keyof Kinds[K] & string } = {
  modules: 'templeId', changes: 'id', donations: 'id', donors: 'id', remittances: 'id', boxes: 'id', openings: 'id', valuables: 'id',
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
  valuables: [['id']],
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
export function matches(doc: Record<string, unknown>, filter: Filter): boolean {
  return Object.entries(filter).every(([field, want]) => {
    const have = doc[field];
    if (want === null) return have === undefined || have === null;
    if (Array.isArray(want)) return want.includes(have);
    if (want && typeof want === 'object' && ('$gte' in want || '$lte' in want)) {
      const range = want as { $gte?: string; $lte?: string };
      return typeof have === 'string' && (range.$gte === undefined || have >= range.$gte) && (range.$lte === undefined || have <= range.$lte);
    }
    return have === want;
  });
}
