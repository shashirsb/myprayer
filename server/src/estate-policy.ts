// Temple property and lease revenue (module 9, first slice) policy. Pilot defaults for local acceptance only: every value listed in
// `estatePending` needs departmental confirmation before production. Auctions and tenders for leases, legal execution of lease deeds,
// eviction, rent escalation, deposits, GST, interest on arrears and live payment collection are outside this slice.
export const estatePolicyVersion = 'estate-pilot-defaults-v1';

export const estatePolicy = {
  version: estatePolicyVersion, source: 'pilot-default' as const,
  // Kinds of temple-owned property that can be let (LR-1).
  kinds: [
    ['shop', 'Shop or kiosk'], ['building', 'Building or part of a building'], ['hall', 'Hall or kalyana mantapa'], ['house', 'Residential house'],
    ['agricultural-land', 'Agricultural land'], ['vacant-land', 'Vacant site'], ['other', 'Other property'],
  ] as [string, string][],
  // Lease terms (LR-2): monthly rent in paise, term in whole months starting on the first of a month, rent due on a fixed day of each month.
  rent: { minimumMinor: 100, maximumMinor: 100_000_000 },
  term: { minimumMonths: 1, maximumMonths: 60, earliestStartMonthsBack: 12, latestStartMonthsAhead: 6 },
  dueDay: { minimum: 1, maximum: 28, default: 5 },
  // A demand is outstanding after its due date plus this many days (LR-6); ageing buckets for arrears, in days past due.
  graceDays: 0,
  ageing: [[1, 30], [31, 90], [91, Infinity]] as [number, number][],
  // Manual or synthetic receipt modes (LR-5). No live payment provider is called in this slice.
  receiptModes: [['cash', 'Cash at the temple office'], ['upi', 'UPI (reference recorded)'], ['bank-transfer', 'Bank transfer (reference recorded)'], ['cheque', 'Cheque or DD (number recorded)']] as [string, string][],
  // Journal account codes (LR-7): DEMO DEFAULTS pending the departmental chart of accounts (FX-1). They are NOT departmental codes.
  accounts: {
    cashOnHand: { code: '1105-DEMO', name: 'Cash on hand (demo default)' },
    bank: { code: '1110-DEMO', name: 'Bank, UPI and cheques in clearing (demo default)' },
    rentReceivable: { code: '1230-DEMO', name: 'Lease rent receivable (demo default)' },
    rentIncome: { code: '4410-DEMO', name: 'Lease rent income (demo default)' },
    // Pre-GCP batch 5 (LR-11, LR-15, LR-16): deposits are a liability, late fees income, sample taxes payable. DEMO DEFAULTS pending FX-1.
    depositLiability: { code: '2310-DEMO', name: 'Lease security deposits held (demo default)' },
    taxPayable: { code: '2350-DEMO', name: 'Tax on rent payable, SAMPLE (demo default)' },
    lateFeeIncome: { code: '4415-DEMO', name: 'Late fees on rent (demo default)' },
  },
  permissions: {
    // The blueprint's "Storekeeper / asset custodian / estate clerk" position registers property, proposes leases and raises demands (LR-1, LR-2, LR-4).
    register: 'estate.lease.record', propose: 'estate.lease.record', demand: 'estate.lease.record',
    // Lease activation by an appointed administrator with a current authority instrument, never the proposer (LR-3).
    approve: 'estate.lease.approve',
    // Shashi, 2026-12-20: "There is no limit. There is no limit for year for lease." A lease approver (the EO, or an appointed administrator) approves any rent;
    // the amount limit on the authority instrument is NOT applied to lease, renewal, revision or auction decisions. The instrument itself, a different
    // approver than the proposer and the audit trail still apply. This is a decision, not a demo default.
    approvalAmountLimit: false,
    // Rent receipts recorded by the temple accountant (LR-5).
    receipt: 'estate.rent.collect',
    // Temple-side readers (approval powers are checked as "could decide someone else's work").
    read: ['estate.lease.record', 'estate.lease.approve', 'estate.rent.collect', 'finance.reconcile', 'temple.operations.read', 'audit.read'],
    // Ministry: arrears and reconciliation summaries for temples inside the assignment's state and (when set) jurisdiction (LR-8).
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read', 'finance.oversight.read'],
  },
};
export type EstatePolicy = typeof estatePolicy;

// Engineering defaults awaiting departmental confirmation (shown on the estate pages; none is claimed as approved).
export const estatePending: { id: string; rule: string }[] = [
  { id: 'LR-1', rule: 'Property register: the estate clerk (estate.lease.record) registers temple-owned property in seven demo kinds; the property number {registry code}/PRP/000001 is permanent and never reused; the temple\'s own property reference (survey, khata or door number) is unique within the temple.' },
  { id: 'LR-2', rule: 'Lease proposal: by the estate clerk, with the lessee, a fixed monthly rent, a term of 1 to 60 whole months starting on the first of a month (up to 12 months back for existing tenancies) and rent due on a day from 1 to 28; one open lease per property. Auctions, deeds, deposits, renewal and closure follow LR-9 to LR-13.' },
  { id: 'LR-3', rule: 'Activation: an appointed administrator with estate.lease.approve and a current authority instrument covering the monthly rent approves or rejects; never the person who proposed it.' },
  { id: 'LR-4', rule: 'Demands: the estate clerk raises one demand per lease and month of the term, for the agreed monthly rent, only once the month has begun, at the rent the schedule shows for that month (LR-14 revisions, LR-12 renewals); late fees and taxes are separate charges (LR-15, LR-16).' },
  { id: 'LR-5', rule: 'Receipts: the accountant (estate.rent.collect) records manual or synthetic receipts (cash, UPI, bank transfer, cheque) against a demand; part payments are allowed, a receipt can never exceed what is still outstanding, and receipts are never edited or deleted. No live payment collection.' },
  { id: 'LR-6', rule: 'Arrears: a demand is overdue from the day after its due date (no grace period) until fully received; ageing buckets 1–30, 31–90 and over 90 days.' },
  { id: 'LR-7', rule: 'Accounting: a demand debits lease rent receivable and credits lease rent income; a receipt debits cash or bank and credits the receivable. The account codes 1105/1110/1230/4410-DEMO are demo defaults pending the departmental chart of accounts (FX-1).' },
  { id: 'LR-8', rule: 'Oversight: Ministry readers with state, jurisdiction or finance oversight see, for temples in their scope only, property and lease numbers, rents, amounts demanded, received, outstanding and overdue, and whether the temple reconciles; never the lessee\'s name or phone, or receipt references.' },
];
