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
  // Red Team Phase 4: the non-guessable reference printed on the receipt for public verification (/verify/receipt/{ref}); no donor data is behind it.
  verifyRef?: string;
  // Red Team Phase 4: how many times the A4 receipt was printed. The first is the original; every later print is a marked DUPLICATE and earns nothing.
  printCount?: number;
  fund: { id: string; name: string; kind: 'general' | 'designated' };
  amountMinor: number; currency: 'INR'; mode: PaymentMode; paymentReference?: string; paymentSource: 'recorded_offline' | 'simulated' | 'gateway';
  donorKind: 'named' | 'anonymous'; donorDisplay: string; donorId?: string;
  counter: string; cashier: string; shift: string; businessDay: string; issuedAt: string;
  // A donation receipt never admits anyone: there is no QR and no ticket; the gate refuses anything that is not a ticket QR.
  admission: 'none';
  // 'voided': cancelled or replaced through an independently approved correction; the record is kept unchanged otherwise.
  status: 'issued' | 'voided'; remittanceId?: string; reconciledAt?: string;
  image?: FundImage;
  voided?: { at: string; by: string; correctionId: string; reason: string };
  // Approved returns and reversals of the payment (append-only). `returnedMinor` is their total; the receipt itself is never edited or deleted.
  afterReturn?: { correctionId: string; originalNumber: string };
  returnedMinor?: number; returns?: { correctionId: string; type: PaymentReturnType; amountMinor: number; reference: string; effectiveOn: string; at: string; approvedBy: string; afterBanking: boolean }[];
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
  // Returned cheques, reversals and chargebacks of receipts in this deposit (append-only; the deposit itself is never edited).
  adjustments?: { correctionId: string; receiptId: string; receiptNumber: string; type: PaymentReturnType; amountMinor: number; reference: string; at: string }[];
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
// Hundi opening schedule (one per box) and the temple's banking deadline (one per temple): a value in force, a pending proposal, a versioned history.
// The Hundi administrator proposes with a reason, the Executive Officer approves or sends back (an EO's own proposal is approved at once and marked). A pending
// proposal never changes the value in force. A schedule never opens a box; it only says when an opening is expected.
export type ScheduleValue = { enabled: boolean; intervalDays: number; firstDue: string; custodianRole: string };
export type BankingValue = { sameDay: boolean; hours: number };
export type FundSettingValue = Partial<ScheduleValue> & Partial<BankingValue>;
export type FundSetting = {
  id: string; institution: string; jurisdiction?: string; scope: 'hundi_schedule' | 'banking'; boxId?: string; boxCode?: string;
  current?: FundSettingValue; since?: string; carryDue?: string; version: number;
  pending?: { value: FundSettingValue; proposedBy: string; proposedAt: string; reason: string; own?: true };
  history: { at: string; by: string; what: string; reason?: string; value?: FundSettingValue }[]; synthetic?: boolean;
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
  preparedBy: string; preparedRole: string; openedAt: string; expectedSeal: string; sealFound: string; sealIntact: boolean; evidenceRefs: string[]; early?: { reason: string; dueOn: string };
  status: HundiStatus; open?: true; recounts: number;
  count?: { lines: Record<string, number>; totalMinor: number; finds: HundiFind[]; countedAt: string; countedBy: string };
  // A count saved part-way (Save draft) while the box is being counted, so the counting team can close the drawer and carry on later.
  // It is only a working copy: it never reaches the witness, the books or the totals, and it is cleared when the count is sent.
  draft?: { lines: Record<string, number>; totalMinor: number; finds: HundiFind[]; savedAt: string; savedBy: string };
  witnesses: HundiWitness[]; exceptions: HundiException[];
  // Red Team Phase 4: a recount never overwrites the first count: each superseded count is kept here with who signed it and why it was set aside.
  countHistory?: { lines: Record<string, number>; totalMinor: number; countedAt: string; countedBy: string; witnesses: HundiWitness[]; supersededAt: string; reason: string }[];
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
// Module 15 adds 'issued' (out for a ritual under an authorised issue), 'lost' (a loss or theft incident is open) and 'written_off'.
export type ValuableStatus = 'awaiting_custody' | 'in_custody' | 'transfer_pending' | 'disposal_pending' | 'disposed' | 'issued' | 'lost' | 'written_off';
export type HeritageAction = 'intake_recorded' | 'revaluation_proposed' | 'revalued' | 'revaluation_rejected' | 'issue_handed_over' | 'issue_acknowledged' | 'issue_return_offered' | 'issue_returned'
  | 'inspected' | 'incident_reported' | 'incident_recovered' | 'incident_repaired' | 'incident_closed' | 'written_off' | 'insured' | 'insurance_ended';
export type ValuableEvent = { at: string; by: string; action: 'recorded' | 'received' | 'transfer_requested' | 'transferred' | 'transfer_cancelled' | 'valued' | 'verified'
  | 'disposal_requested' | 'disposed' | 'disposal_rejected' | HeritageAction; detail: Record<string, string | number | boolean> };
// Valuation history entry (Module 15): every valuation, revaluation proposal and decision, newest last.
export type ValuationEntry = { valueMinor: number; basis: string; by: string; at: string; kind: 'initial' | 'revaluation'; status: 'applied' | 'pending' | 'rejected';
  previousMinor?: number; changePermille?: number; decidedBy?: string; decidedAt?: string; decisionReason?: string; authorityReference?: string };
export type Valuable = {
  id: string; institution: string; jurisdiction?: string; openingId: string; openingNumber: string; boxCode: string; category: FindCategory; description: string;
  quantity: number; weightMilligrams?: number; evidenceRef?: string; recordedBy: string; recordedAt: string;
  status: ValuableStatus; custodyRef?: string; custodian?: string; custodyAt?: string;
  // Valuables register: per-temple register number, current location, append-only custody history, valuations and verifications.
  registerNumber?: string; location?: string; history?: ValuableEvent[]; version?: number;
  valuation?: { valueMinor: number; basis: string; by: string; at: string }; lastVerifiedAt?: string; intakeKey?: string;
  pendingTransfer?: { to: string; location: string; requestedBy: string; at: string; reason: string; until?: string };
  pendingDisposal?: { method: string; requestedBy: string; at: string; reason: string };
  disposal?: { method: string; approvedBy: string; at: string; reason: string };
  // Module 15 (Jewellery & Heritage). `source` is set for items that entered through a heritage intake (hundi finds have none: their
  // source is the opening). `valuations` is the full history (`valuation` stays the current applied value for the Fund Collection views).
  source?: { kind: 'gift' | 'inventory' | 'transfer-in'; reference: string; intakeNumber: string };
  heritage?: { kind: string; material: string; purity?: string; deity?: string; assetNumber?: string; nameEn?: string; nameKn?: string; dimensions?: string; acquiredOn?: string; photographyRestricted?: boolean };
  condition?: 'good' | 'fair' | 'worn' | 'damaged';
  valuations?: ValuationEntry[];
  pendingRevaluation?: true;
  issue?: { id: string; number: string; recipient: string; dueBack: string };
  openIncident?: { id: string; number: string; kind: string };
  lastInspectedAt?: string;
  // Phase 9: an asset-level hold (suspension or restoration) makes the item unavailable for ritual issue while the record stays intact; restoration records; temporary custody.
  hold?: { kind: 'suspended' | 'restoration'; reason: string; by: string; at: string; ref?: string };
  restorations?: HeritageRestoration[];
  tempCustody?: { from: string; until: string; reason: string; at: string };
  giftLine?: string;
  writtenOff?: { incidentId: string; approvedBy: string; at: string };
  synthetic?: boolean;
};

// ---- Phase 9 (red team): restoration and conservation, and precious gift lots from Fund Collection. ----
export type HeritageRestoration = {
  id: string; number: string; requestKey: string; kind: 'internal' | 'external'; reason: string; conditionBefore?: string; proposedBy: string; proposedAt: string;
  status: 'proposed' | 'authorised' | 'rejected' | 'in_progress' | 'returned' | 'verified' | 'cancelled'; conservator?: string; dueBack?: string; procurementRef?: string;
  authorisation?: { by: string; at: string; reason: string; authorityReference: string; decision: 'authorised' | 'rejected' };
  started?: { by: string; at: string; weightMilligrams?: number; condition: string };
  completed?: { by: string; at: string; weightMilligrams?: number; condition: string; note: string };
  verification?: { by: string; at: string; note: string };
  history: HeritageHistory[];
};
export type GiftLine = { line: number; kind: string; material: string; description: string; quantity: number; weightMilligrams?: number; valuableId?: string; registerNumber?: string };
export type HeritageGift = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; donorKind: 'named' | 'anonymous'; donorDisplay: string; receiptRef?: string; occasion: string;
  recordedBy: string; recordedAt: string; lines: GiftLine[]; status: 'recorded' | 'transferred'; transferredBy?: string; transferredAt?: string; version: number;
  history: HeritageHistory[]; synthetic?: boolean;
};

// ---- Module 15: Jewellery & Heritage. ----
export type HeritageHistory = { at: string; by: string; action: string; detail?: Record<string, string | number | boolean> };
export type HeritageIssueStatus = 'requested' | 'authorised' | 'rejected' | 'cancelled' | 'handed_over' | 'issued' | 'return_offered' | 'returned' | 'lost';
export type HeritageIssue = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; valuableId: string; registerNumber: string;
  purpose: string; occasion: string; occurrenceRef?: string; nonRitualReason?: string; recipient: string; requestedBy: string; requestedAt: string; outAt: string; dueBack: string;
  status: HeritageIssueStatus; open?: true; version: number;
  authorisation?: { by: string; at: string; reason: string; authorityReference: string; decision: 'authorised' | 'rejected' };
  handover?: { by: string; at: string; weightMilligrams?: number; condition: string };
  acknowledgement?: { by: string; at: string };
  returnOffer?: { by: string; at: string; note: string };
  receipt?: { by: string; at: string; weightMilligrams?: number; condition: string; note: string; discrepancyIds: string[] };
  overdueAt?: string; history: HeritageHistory[]; synthetic?: boolean;
};
export type InspectionLine = { valuableId: string; registerNumber: string; expected: { location?: string; weightMilligrams?: number; condition?: string; status: string; custodian?: string };
  outcome?: 'present' | 'missing' | 'out_on_issue'; weightMilligrams?: number; condition?: string; location?: string; note?: string; recordedAt?: string; discrepancyIds?: string[] };
export type HeritageInspection = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; inspector: string; startedAt: string; dueItems: number;
  status: 'open' | 'submitted' | 'countersigned' | 'returned'; open?: true; lines: InspectionLine[]; version: number;
  submittedAt?: string; countersign?: { by: string; at: string; note: string; authorityReference: string; decision: 'countersigned' | 'returned' };
  history: HeritageHistory[]; synthetic?: boolean;
};
export type DiscrepancyKind = 'missing' | 'weight_variance' | 'condition_worse' | 'location_mismatch' | 'return_mismatch';
export type HeritageDiscrepancy = {
  id: string; institution: string; jurisdiction?: string; number: string; sourceKey: string; source: { kind: 'inspection' | 'return'; id: string; number: string };
  valuableId: string; registerNumber: string; kind: DiscrepancyKind; facts: Record<string, string | number>; owner: string; raisedAt: string; dueDay: string;
  status: 'open' | 'responded' | 'closed'; open?: true; escalation?: 'temple' | 'ministry'; escalatedAt?: string; valueMinor?: number; version: number;
  response?: { by: string; at: string; explanation: string; action: 'explained' | 'corrected' | 'incident'; incidentId?: string };
  closure?: { by: string; at: string; reason: string; authorityReference: string };
  history: HeritageHistory[]; synthetic?: boolean;
};
export type HeritageCoverage = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; insurer: string; insurerName: string; startDay: string; endDay: string;
  sumInsuredMinor: number; premiumMinor: number; items: string[]; status: 'proposed' | 'approved' | 'rejected' | 'bound' | 'renewed' | 'cancelled'; version: number;
  proposedBy: string; proposedAt: string; renewalOf?: string; renewedBy?: string;
  approval?: { by: string; at: string; reason: string; authorityReference: string; decision: 'approved' | 'rejected' };
  binding?: { by: string; at: string; policyReference: string; insurerRef: string };
  history: HeritageHistory[]; synthetic?: boolean;
};
export type HeritageIncident = {
  id: string; institution: string; jurisdiction?: string; number: string; requestKey: string; valuableId: string; registerNumber: string; kind: 'loss' | 'theft' | 'damage';
  discoveredAt: string; reportedBy: string; reportedAt: string; lateReport: boolean; description: string; policeReference?: string; priorStatus: ValuableStatus; issueId?: string;
  status: 'reported' | 'investigating' | 'recovered' | 'repaired' | 'closure_pending' | 'closed' | 'written_off'; open?: true; version: number;
  notes: { by: string; at: string; note: string }[];
  claim?: { coverageId: string; coverageNumber: string; insurerRef: string; amountMinor: number; lodgedBy: string; lodgedAt: string; status: 'lodged' | 'settled' | 'repudiated'; settledMinor?: number; decidedAt?: string };
  recovery?: { by: string; at: string; condition: string; weightMilligrams?: number; note: string };
  repair?: { by: string; at: string; condition: string; workReference: string; note: string };
  proposal?: { by: string; at: string; outcome: 'recovered' | 'repaired' | 'no_loss' | 'written_off'; reason: string };
  closure?: { by: string; at: string; outcome: string; reason: string; authorityReference: string };
  escalation?: 'ministry'; history: HeritageHistory[]; synthetic?: boolean;
};

// Corrections: void or void-and-reissue of a donation receipt, or an adjustment of a finalized hundi count. Requested by one person,
// decided by an independent approver; the original record is never edited beyond its voided/adjusted marker.
export type CorrectionKind = 'donation_void' | 'donation_reissue' | 'hundi_adjustment' | 'payment_return';
// A payment that came back after the receipt was issued (a cheque dishonoured after banking, an electronic payment reversed, a card charged back). Partial when the amount is
// less than what is left. The receipt and its bank deposit stay as they were; an approved return adds a linked adjustment and the books post a reversing entry.
export type PaymentReturnType = 'returned_cheque' | 'payment_reversal' | 'chargeback';
export type PaymentReturn = { type: PaymentReturnType; amountMinor: number; reference: string; evidenceRef: string; effectiveOn: string; remittanceId?: string; replacement?: { id: string; number: string; by: string; at: string } };
export type DonationProposal = { fund: { id: string; name: string; kind: 'general' | 'designated' }; amountMinor: number; mode: PaymentMode; paymentReference?: string;
  donorKind: 'named' | 'anonymous'; donorDisplay: string };
export type Correction = {
  id: string; institution: string; jurisdiction?: string; kind: CorrectionKind; target: string; targetNumber: string;
  status: 'pending' | 'approved' | 'rejected'; pending?: true; requestedBy: string; requestedRole: string; requestedAt: string; reason: string;
  changedFields: string[]; donation?: DonationProposal; donorId?: string;
  hundi?: { lines: Record<string, number>; totalMinor: number; deltaMinor: number; evidenceRefs: string[] }; payment?: PaymentReturn;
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
  source: { kind: 'remittance_variance' | 'seal_discrepancy' | 'witness_dispute' | 'hundi_remittance_variance' | 'valuable_missing' | 'receipt_sequence_gap' | 'receipt_out_of_sequence' | 'deposit_overdue' | 'hundi_deposit_overdue' | 'hundi_opening_overdue'; id: string; ref: string; exceptionId?: string };
  amountMinor?: number; level: 'temple' | 'ministry'; status: 'open' | 'acknowledged' | 'resolved'; open?: true;
  raisedAt: string; escalatedAt?: string; acknowledged?: { by: string; at: string; note: string }; resolvedAt?: string; synthetic?: boolean;
};

// Double-entry journal (integer paise). Every entry balances; corrections are reversals, never edits.
export type JournalLine = { account: string; name: string; fund?: string; debitMinor: number; creditMinor: number };
export type JournalEntry = {
  id: string; institution: string; jurisdiction?: string; sourceKey: string; kind: string; businessDay: string; postedAt: string; postedBy: string;
  lines: JournalLine[]; totalMinor: number; reversalOf?: string; refs: Record<string, string>; memo: string; policy: AppliedFundPolicy; migrated?: true; synthetic?: boolean;
  exportId?: string;   // SH-02: the export batch that carried it
};
// SH-02 (pre-GCP batch 2): an export of fund journal entries to the accounts destination (local sandbox only: pilot codes, FX-1 pending).
export type FundLedgerExport = { id: string; institution: string; key: string; entryIds: string[]; totalMinor: number; destination: string; policyVersion: string;
  status: 'sending' | 'sent' | 'failed' | 'rejected'; destinationRef?: string; error?: string; by: string; at: string; synthetic?: boolean };

// Temple-managed funds (TF-1, Shashi 2026-12-19): the temple's own funds and changes to the starter funds, and the requests that make them.
export type FundHead = {
  id: string; institution: string; jurisdiction?: string; fundId: string; name: string; purpose: string; incomeCode: string; kind: 'general' | 'designated';
  state: 'active' | 'stopped'; origin: 'starter' | 'temple'; version: number; createdBy: string; createdAt: string;
  history: { at: string; by: string; what: string; request: string }[]; synthetic?: boolean;
};
export type FundHeadRequestType = 'add' | 'rename' | 'stop' | 'restart';
export type FundHeadRequest = {
  id: string; institution: string; jurisdiction?: string; type: FundHeadRequestType; fundId: string; fundName: string; name?: string; purpose?: string; incomeCode?: string; reason?: string;
  status: 'pending' | 'approved' | 'returned' | 'withdrawn'; pending?: true; requestedBy: string; requestedRole: string; requestedAt: string;
  decidedBy?: string; decidedAt?: string; decisionNote?: string; eoOwn?: true; synthetic?: boolean;
};

// Red Team Phase 4: online giving of one fund (src/fund-online.ts). Off until the Executive Officer and the District Commissioner approve.
export type FundOnline = {
  id: string; institution: string; jurisdiction?: string; fundId: string; enabled: boolean; version: number; decidedAt?: string;
  pending?: { enable: boolean; resume?: true; proposedBy: string; proposedAt: string; reason: string; eo?: { by: string; at: string; reason: string; own?: true } };
  suspended?: { by: string; at: string; reason: string }; history: { at: string; by: string; what: string }[]; synthetic?: boolean;
};

export type Kinds = {
  modules: FundModule; changes: FundModuleChange; donations: DonationReceipt; donors: DonorDetail; remittances: Remittance;
  boxes: HundiBox; openings: HundiOpening; valuables: Valuable;
  corrections: Correction; certificates: TaxCertificate; alerts: FundAlert; journal: JournalEntry; imageObjects: FundImageObject; ledgerExports: FundLedgerExport;
  heritageIssues: HeritageIssue; heritageGifts: HeritageGift; heritageInspections: HeritageInspection; heritageDiscrepancies: HeritageDiscrepancy; heritageCoverages: HeritageCoverage; heritageIncidents: HeritageIncident;
  fundHeads: FundHead; fundHeadRequests: FundHeadRequest; fundOnline: FundOnline; fundSettings: FundSetting;
};
export type Kind = keyof Kinds;
// Natural key of each kind (the `id` field, except module settings, keyed by temple).
export const keyField: { [K in Kind]: keyof Kinds[K] & string } = {
  modules: 'templeId', changes: 'id', donations: 'id', donors: 'id', remittances: 'id', boxes: 'id', openings: 'id', valuables: 'id',
  corrections: 'id', certificates: 'id', alerts: 'id', journal: 'id', imageObjects: 'key', ledgerExports: 'id',
  heritageIssues: 'id', heritageGifts: 'id', heritageInspections: 'id', heritageDiscrepancies: 'id', heritageCoverages: 'id', heritageIncidents: 'id',
  fundHeads: 'id', fundHeadRequests: 'id', fundOnline: 'id', fundSettings: 'id',
};
// Unique field sets. A set applies only to records that have every field (partial index semantics).
export const uniqueSets: { [K in Kind]: string[][] } = {
  modules: [['templeId']],
  changes: [['id'], ['templeId', 'pending']],
  donations: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['verifyRef']],
  donors: [['id'], ['receiptId']],
  // A reference is used by at most one active remittance (a rejected one frees it for the corrected entry).
  remittances: [['id'], ['institution', 'reference', 'active']],
  boxes: [['id'], ['institution', 'code']],
  openings: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['boxId', 'open']],
  valuables: [['id'], ['institution', 'registerNumber'], ['institution', 'intakeKey'], ['institution', 'giftLine']],
  // One pending correction per record; one active (requested or issued) certificate per receipt; one open alert per source;
  // one journal entry per business event (idempotent posting and migration retries).
  corrections: [['id'], ['target', 'pending']],
  certificates: [['id'], ['receiptId', 'active'], ['institution', 'number']],
  alerts: [['id'], ['institution', 'sourceKey', 'open']],
  journal: [['id'], ['institution', 'sourceKey']],
  imageObjects: [['key']],
  ledgerExports: [['id'], ['institution', 'key']],
  // Module 15: one open issue and one open incident per item; idempotent request keys; one discrepancy per source line and kind; one open
  // inspection per temple; one renewal per cover.
  heritageGifts: [['id'], ['institution', 'requestKey'], ['institution', 'number']],
  heritageIssues: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['valuableId', 'open']],
  heritageInspections: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['institution', 'open']],
  heritageDiscrepancies: [['id'], ['institution', 'number'], ['institution', 'sourceKey']],
  heritageCoverages: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['renewalOf']],
  heritageIncidents: [['id'], ['institution', 'requestKey'], ['institution', 'number'], ['valuableId', 'open']],
  // TF-1: one fund per id and income account per temple; one pending request per fund.
  fundHeads: [['id'], ['institution', 'incomeCode']],
  fundHeadRequests: [['id'], ['institution', 'fundId', 'pending']],
  fundOnline: [['id']],
  fundSettings: [['id']],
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
