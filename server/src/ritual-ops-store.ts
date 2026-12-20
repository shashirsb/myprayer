// Pre-GCP batch 8: records of the ritual operations features (M11-02, M11-03), kept in the hospitality store (src/hospitality-store.ts registers
// each kind, its key field and its unique field sets; src/hospitality-mongo.ts names the collections). Types only. Partial-day blackout windows
// live on the module 11 calendar day (RitualDay.windows) so the day's version fence serializes them with scheduling.
import type { AppliedPolicy, HistoryEntry } from './hospitality-store.ts';

// ---------------- M11-02 partial-day blackouts (RX-1) ----------------
// A window [from, to) of IST wall-clock time on one calendar day in which no ritual may be scheduled or moved. Lifted windows stay listed.
export type RitualWindow = {
  id: string; from: string; to: string; category: string; reason: string; by: string; role: string; at: string; requestKey: string;
  lifted?: { by: string; at: string; reason: string; requestKey: string };
  // A closure proposed by someone other than the Executive Officer waits for the Executive Officer ('proposed'); it closes the time only once approved. No status: in force
  // (declared by the Executive Officer, or declared before approval was asked for).
  status?: 'proposed' | 'approved' | 'rejected'; decision?: { by: string; role: string; at: string; outcome: 'approved' | 'rejected'; note: string };
};

// ---------------- M11-02 priest remuneration (RX-2) ----------------
// A per-performance rate of one seva from a date ({registry code}/RRT/000001): proposed by the executive officer, decided by a finance approver.
// One open (pending) proposal per seva (`openKey`). The rate in force on a day is the latest approved one whose start has arrived.
export type RitualRate = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string; itemId: string; itemName: string;
  amountMinor: number; effectiveFrom: string; reason: string; status: 'pending' | 'approved' | 'rejected'; openKey?: string;
  proposedBy: string; proposedRole: string; proposedAt: string;
  decision?: { by: string; role: string; at: string; outcome: 'approved' | 'rejected'; note: string };
  version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
export type RitualStatementLine = { occurrenceId: string; number: string; itemId: string; itemName: string; day: string; onBehalf: boolean; rateId: string; rateNumber: string; amountMinor: number };
export type RitualPayout = {
  state: 'pending' | 'sending' | 'paid' | 'failed'; attempts: number; maxAttempts: number; nextAttemptAt: string; leaseUntil?: string; reference?: string;
  releasedBy: string; releasedAt: string; log: { at: string; attempt: number; outcome: 'paid' | 'retry' | 'failed'; error?: string }[];
};
// One priest's remuneration statement for one month ({registry code}/PRM/000001). While it is not paid or rejected it holds the open key of the
// priest and month (one live statement at a time; a later supplementary statement picks up rituals fulfilled after it).
export type RitualStatement = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string; priestId: string; month: string;
  lines: RitualStatementLine[]; excluded: { occurrenceId: string; number: string; reason: string }[]; amountMinor: number;
  status: 'prepared' | 'approved' | 'rejected' | 'paid' | 'payout_failed'; openKey?: string;
  preparedBy: string; preparedRole: string; preparedAt: string;
  decision?: { by: string; role: string; at: string; outcome: 'approved' | 'rejected'; note: string };
  payout?: RitualPayout; journalId?: string; paidAt?: string;
  version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};
// The claim of one fulfilled ritual by a statement (`key` = occurrence id): a ritual is paid at most once. A rejected statement releases its
// claims (statementId cleared, `live` removed) so a new statement can take them.
export type RitualPayClaim = { key: string; institution: string; statementId: string; statementNumber: string; live?: true; version: number };

// ---------------- M11-03 endowment sevas (RX-3) ----------------
// A funded endowment (module 5, src/online-giving.ts) linked to one seva at a fixed time ({registry code}/ESV/000001). One active link per
// endowment (`liveKey`). `dues` records every obligation day handled: scheduled (with the ritual) or not scheduled (with the reason).
export type RitualEndowmentDue = { due: string; day?: string; occurrenceId?: string; occurrenceNumber?: string; outcome: 'scheduled' | 'not_scheduled'; reason?: string; at: string };
export type RitualEndowmentLink = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string;
  endowmentId: string; endowmentNumber: string; obligation: { every: 'year' | 'month'; month?: number; day: number; text: string };
  itemId: string; itemName: string; start: string; durationMinutes: number; status: 'active' | 'ended'; liveKey?: string;
  dues: RitualEndowmentDue[]; performed: { occurrenceId: string; day: string; at: string }[];
  createdBy: string; createdRole: string; createdAt: string; ended?: { by: string; at: string; reason: string };
  version: number; history: HistoryEntry[]; policy: AppliedPolicy; synthetic?: boolean;
};

// ---------------- M11-03 seva materials (RX-4) ----------------
// The materials one performance of a seva needs (`key` = temple|seva), from the temple's stores items (module 7 ingredients).
export type RitualMaterialProfile = {
  key: string; institution: string; jurisdiction?: string; itemId: string; itemName: string;
  materials: { ingredientId: string; name: string; unit: string; perPerformance: number }[];
  version: number; updatedBy: string; updatedAt: string; history: HistoryEntry[]; synthetic?: boolean;
};
// One issue of one material from a stores lot for one ritual ({registry code}/RMI/000001). The stores lot keeps the issue under
// `ritualIssues` and counts it in `ritualIssuedQty` (src/stores.ts reconciles accepted = on hand + issued + ritual issued + returned).
export type RitualMaterialIssue = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; fingerprint: string;
  occurrenceId: string; occurrenceNumber: string; itemId: string; ingredientId: string; name: string; unit: string;
  storesLotId: string; supplierLot: string; location: string; quantity: number; standardQty: number; overStandard: boolean; note?: string;
  issuedBy: string; issuedRole: string; issuedAt: string; synthetic?: boolean;
};
