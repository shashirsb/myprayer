// Temple property and lease revenue (module 9) rules LR-1 … LR-18 as configurable, versioned policy (pre-GCP batch 5).
//
// LR-1 … LR-8 are the first slice's pilot defaults (src/estate-policy.ts, fixed values). LR-9 … LR-18 add the lease lifecycle (auctions, deeds,
// deposits, renewal, closure), revenue (revisions, SAMPLE late fees and taxes, notices, encroachment and eviction-case links) and the revenue
// office (QR receipts, simulated printing, mock bank reconciliation, journal export). Every value below is a PROPOSED engineering default with its
// rationale and the approver the department must name; none is approved. Approval runs through the Ministry pilot-rule path (family LR). The
// late fee and tax values are SAMPLE figures only: they are not the department's rates and make no claim about any tax liability.
// Production gate: the estate module cannot be activated in production until every LR rule has a departmental (non-synthetic) approved version.
import { estatePending, estatePolicy } from './estate-policy.ts';
import { ruleFamily } from './rule-family.ts';
import type { FamilyRule } from './rule-family.ts';

export const estateRulesVersion = 'estate-lr-v2';
const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
const finance = 'Finance and accounts wing of the department (with the ' + commissioner + ')';
const legal = 'Legal cell of the department, with the ' + commissioner;

export type EstateSettings = {
  minimumBidders: number; bidIncrementPercent: number; auctionDays: number;                                              // LR-9
  deedBeforeFirstDemand: boolean; sampleStampDutyPercent: number;                                                         // LR-10
  depositMonths: number; depositRefundSeparateApprover: boolean;                                                          // LR-11
  renewalWindowMonths: number; renewalMaxEscalationPercent: number;                                                       // LR-12
  depositOffsetsArrears: boolean; closureNeedsApprover: boolean;                                                          // LR-13
  revisionMaxPercent: number; revisionMinMonthsApart: number;                                                             // LR-14
  sampleLateFeePercent: number; lateFeeAfterDays: number;                                                                  // LR-15
  sampleGstPercent: number; gstKinds: string[];                                                                           // LR-16
  arrearsNoticeAfterDays: number; encroachmentComplyDays: number;                                                         // LR-17
  receiptQr: boolean; bankMatchToleranceRupees: number; exportOnlyWhenReconciled: boolean;                                 // LR-18
};
export const estateDefaults: EstateSettings = {
  minimumBidders: 2, bidIncrementPercent: 5, auctionDays: 15,
  deedBeforeFirstDemand: false, sampleStampDutyPercent: 5,
  depositMonths: 3, depositRefundSeparateApprover: true,
  renewalWindowMonths: 3, renewalMaxEscalationPercent: 10,
  depositOffsetsArrears: true, closureNeedsApprover: true,
  revisionMaxPercent: 15, revisionMinMonthsApart: 12,
  sampleLateFeePercent: 2, lateFeeAfterDays: 30,
  sampleGstPercent: 18, gstKinds: ['shop', 'building', 'hall'],
  arrearsNoticeAfterDays: 30, encroachmentComplyDays: 15,
  receiptQr: true, bankMatchToleranceRupees: 0, exportOnlyWhenReconciled: true,
};

const first: Record<string, [string, string, string]> = {
  'LR-1': ['Property register', 'A permanent number makes every lease, demand and receipt traceable to one property; the temple reference ties it to the land records.', commissioner],
  'LR-2': ['Lease proposal and term', 'Fixed terms and due days make demands predictable and checkable.', commissioner],
  'LR-3': ['Independent activation', 'The person who negotiates a lease must not also activate it.', commissioner],
  'LR-4': ['Rent demands', 'One demand per month prevents double billing and makes arrears visible.', finance],
  'LR-5': ['Rent receipts', 'Receipts that can only reduce what is outstanding keep money and records in step.', finance],
  'LR-6': ['Arrears and ageing', 'Ageing tells the temple and the Ministry which arrears need action first.', finance],
  'LR-7': ['Accounting codes', 'Each business event posts once, balanced, in the same transaction; the codes await the departmental chart (FX-1).', finance],
  'LR-8': ['Ministry oversight', 'Oversight needs amounts and exceptions, not lessee identities.', commissioner],
};
export const estateRules: FamilyRule<EstateSettings>[] = [
  ...estatePending.map(p => ({ id: p.id, title: first[p.id]?.[0] ?? p.id, rule: p.rule, rationale: first[p.id]?.[1] ?? '', approver: first[p.id]?.[2] ?? commissioner, parameters: {} })),
  { id: 'LR-9', title: 'Lease auctions',
    rule: 'A vacant property may be let by public auction. The estate clerk opens the auction with a reserve monthly rent, the term and a closing day; bids are recorded with the bidder and the amount; each bid must reach the reserve and beat the highest bid by a set increment. A different authorised approver closes the auction: with fewer bidders than the minimum it fails; otherwise the highest bidder wins and the clerk proposes the lease to the winner at no less than the winning bid. No other lease can be proposed for the property while an auction is open.',
    rationale: 'Open competition sets a fair rent for temple property; independent closing prevents a pre-arranged result.',
    approver: commissioner,
    parameters: { minimumBidders: { label: 'Minimum bidders for a valid auction', type: 'int', min: 1, max: 10 }, bidIncrementPercent: { label: 'Each bid beats the highest by (%)', type: 'int', min: 0, max: 50 },
      auctionDays: { label: 'Longest auction (days)', type: 'int', min: 1, max: 90 } } },
  { id: 'LR-10', title: 'Lease deeds',
    rule: 'The executed lease deed of an active lease is recorded once: the deed number, the date of execution, the sub-registrar office and registration number where registered, the stamp duty paid (SAMPLE percentage of a year\'s rent shown for checking) and a hash of the scanned deed. Where the rule requires it, no rent demand is raised before the deed is recorded.',
    rationale: 'The deed is the temple\'s legal title to the rent; recording it against the lease avoids leases running without a deed.',
    approver: legal,
    parameters: { deedBeforeFirstDemand: { label: 'Rent is demanded only after the deed is recorded', type: 'bool' }, sampleStampDutyPercent: { label: 'SAMPLE stamp duty for the check (% of a year\'s rent)', type: 'int', min: 0, max: 20 } } },
  { id: 'LR-11', title: 'Security deposits',
    rule: 'The estate clerk demands a refundable security deposit of a set number of months\' rent once a lease is active; the accountant records its receipt (posted as a deposit liability, not income). At closure the deposit first settles any arrears; the balance is refunded by the accountant after the closure is approved, never by the person who requested the closure.',
    rationale: 'A deposit protects the temple against unpaid rent and damage; separating refund from closure request prevents self-dealing.',
    approver: finance,
    parameters: { depositMonths: { label: 'Deposit (months of rent)', type: 'int', min: 0, max: 12 }, depositRefundSeparateApprover: { label: 'The refund is paid by someone other than the closure requester', type: 'bool' } } },
  { id: 'LR-12', title: 'Renewal',
    rule: 'Within a window before the term ends, the estate clerk proposes a renewal for a number of months at a new rent no more than a set escalation above the current rent; a different authorised approver approves it, and the new months are added to the lease schedule at the new rent.',
    rationale: 'Renewal keeps a good tenant without re-auction while capping increases agreed without competition.',
    approver: commissioner,
    parameters: { renewalWindowMonths: { label: 'Renewal can be proposed in the last (months)', type: 'int', min: 1, max: 12 }, renewalMaxEscalationPercent: { label: 'Highest increase at renewal (%)', type: 'int', min: 0, max: 100 } } },
  { id: 'LR-13', title: 'Closure',
    rule: 'A lease is closed on expiry, surrender or termination. The estate clerk requests closure with the closing date and reason; months after it are dropped from the schedule. A different authorised approver approves it. Where the rule allows, the deposit held settles the oldest arrears first (a deposit-adjustment receipt per demand). The property becomes vacant; remaining arrears stay as receivable for recovery.',
    rationale: 'A recorded, approved closure ends billing cleanly and accounts for the deposit and arrears.',
    approver: commissioner,
    parameters: { depositOffsetsArrears: { label: 'The deposit settles arrears at closure', type: 'bool' }, closureNeedsApprover: { label: 'Closure needs a different authorised approver', type: 'bool' } } },
  { id: 'LR-14', title: 'Rent revisions',
    rule: 'The estate clerk proposes a revised monthly rent from a month that has no demand yet, with a reason; it may not exceed a set percentage change and must be a set number of months after the start or the last revision. A different authorised approver approves it, and later months of the schedule are demanded at the revised rent.',
    rationale: 'Periodic revision keeps rent fair; caps and spacing stop ad hoc changes.',
    approver: commissioner,
    parameters: { revisionMaxPercent: { label: 'Largest change per revision (%)', type: 'int', min: 0, max: 100 }, revisionMinMonthsApart: { label: 'Months between revisions', type: 'int', min: 1, max: 60 } } },
  { id: 'LR-15', title: 'Late fees (SAMPLE)',
    rule: 'When a demand is still outstanding a set number of days after it fell due, the estate clerk may assess a late fee of a SAMPLE percentage of the outstanding amount, once for each further period of that many days. The fee is a separate charge, posted as late-fee income, and paid like rent.',
    rationale: 'A late fee encourages timely payment; the rate is the department\'s to set.',
    approver: finance,
    parameters: { sampleLateFeePercent: { label: 'SAMPLE late fee (% of outstanding)', type: 'int', min: 0, max: 10 }, lateFeeAfterDays: { label: 'Assessed after (days past due)', type: 'int', min: 1, max: 180 } } },
  { id: 'LR-16', title: 'Taxes on rent (SAMPLE)',
    rule: 'For property kinds the rule names, the estate clerk may assess a tax charge on a rent demand at a SAMPLE percentage, once per demand; it is posted as tax payable (never as temple income) and collected like rent. The figure is a sample for checking the flow; it is not advice on any tax liability.',
    rationale: 'Commercial lets may attract tax; recording it apart from rent keeps temple income correct.',
    approver: finance,
    parameters: { sampleGstPercent: { label: 'SAMPLE tax (%)', type: 'int', min: 0, max: 28 }, gstKinds: { label: 'Property kinds taxed', type: 'list', options: estatePolicy.kinds, minItems: 0 } } },
  { id: 'LR-17', title: 'Notices, encroachment and eviction cases',
    rule: 'The estate clerk issues numbered notices (arrears after a set number of days past due, renewal, revision, closure and encroachment) and records their dispatch and acknowledgement (simulated post or hand delivery). An encroachment on temple property is recorded with location, extent and a photo hash; a notice gives a set number of days to comply; an unresolved encroachment, or a lease ended for default, is linked to an eviction or recovery case in Staff & Governance by its case number. This system starts no legal action.',
    rationale: 'Recorded notices are the basis of any recovery; linking the case keeps the property and the litigation together.',
    approver: legal,
    parameters: { arrearsNoticeAfterDays: { label: 'Arrears notice after (days past due)', type: 'int', min: 1, max: 365 }, encroachmentComplyDays: { label: 'Days given to remove an encroachment', type: 'int', min: 1, max: 180 } } },
  { id: 'LR-18', title: 'Receipts, bank reconciliation and accounts export',
    rule: 'Each rent receipt carries a QR code that anyone can verify against the temple\'s record (number, amount, period, date; never the lessee). Receipts are printed on the simulated printer: the first print is the original, every later print is a numbered duplicate with a reason. The accountant imports the bank statement (mock in this system) and lines are matched to non-cash receipts by reference and amount, cash by deposit day; unmatched lines are cleared by a different person with a reason. The estate journal is exported to the accounts receiver (local sandbox only until FX-1), only when the temple reconciles if the rule says so.',
    rationale: 'Verifiable receipts deter fake receipts; bank matching proves the money arrived; export feeds the temple books.',
    approver: finance,
    parameters: { receiptQr: { label: 'Receipts carry a verification QR code', type: 'bool' }, bankMatchToleranceRupees: { label: 'Bank match tolerance (rupees)', type: 'int', min: 0, max: 100 },
      exportOnlyWhenReconciled: { label: 'Export only when the temple reconciles', type: 'bool' } } },
];
export const estateFamily = ruleFamily<EstateSettings>('LR', estateRulesVersion, estateRules, estateDefaults);
export const estateRuleIds = estateFamily.ids;
export const estateRulesPending = estateFamily.pending;
export const validateEstateParameters = estateFamily.validate;
