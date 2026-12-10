// Fund collection policy (docs/modules/fund-collection.md). Pilot defaults for local acceptance only: every value marked in `pendingConfirmation`
// needs departmental confirmation before production. A temple can carry its own policy (project fixtures, dev/fund-policy-fixtures.ts); the
// version applied is recorded on every receipt, opening and remittance, so a later change never re-judges an earlier record.

export const fundPolicyVersion = 'funds-pilot-defaults-v1';

export type FundAccount = { id: string; name: string; kind: 'general' | 'designated' };
export type PaymentMode = 'cash' | 'upi' | 'card' | 'cheque' | 'demand_draft' | 'bank_transfer';
export const paymentModes: readonly PaymentMode[] = ['cash', 'upi', 'card', 'cheque', 'demand_draft', 'bank_transfer'];
// Denominations in paise. Notes first, then coins. The ₹2000 note is withdrawn from circulation but remains legal tender (flagged).
export const denominations = [
  { key: 'n2000', label: '₹2000 note', paise: 200_000 }, { key: 'n500', label: '₹500 note', paise: 50_000 }, { key: 'n200', label: '₹200 note', paise: 20_000 },
  { key: 'n100', label: '₹100 note', paise: 10_000 }, { key: 'n50', label: '₹50 note', paise: 5_000 }, { key: 'n20', label: '₹20 note', paise: 2_000 },
  { key: 'n10', label: '₹10 note', paise: 1_000 }, { key: 'c20', label: '₹20 coin', paise: 2_000 }, { key: 'c10', label: '₹10 coin', paise: 1_000 },
  { key: 'c5', label: '₹5 coin', paise: 500 }, { key: 'c2', label: '₹2 coin', paise: 200 }, { key: 'c1', label: '₹1 coin', paise: 100 },
] as const;
export const findCategories = ['gold', 'silver', 'jewellery', 'foreign_currency', 'cheque_or_instrument', 'other'] as const;
export type FindCategory = typeof findCategories[number];

export type FundPolicy = {
  version: string;
  source: 'pilot-default' | 'project-fixture';
  funds: FundAccount[];
  donation: {
    modes: PaymentMode[];
    minAmountMinor: number;
    maxAmountMinor: number;
    // Non-cash modes need the instrument or transaction reference recorded at the counter (offline/simulated only in this build).
    referenceRequired: PaymentMode[];
    // Named donations: a phone number is optional; anonymous donations keep no donor details at all.
    donorPhoneRequired: boolean;
  };
  hundi: {
    // Independent witnesses who must attest a count before it can be finalized (never the preparer, never twice the same person).
    witnessesRequired: number;
    // A witness must hold at least one of these permissions at the same temple (role requirement; pilot mapping of the blueprint roles).
    witnessPermissions: string[];
    // Witness sign-off requires a fresh face/liveness step-up on the witness's own session (full sign-in; the development shortcut bypasses it).
    witnessStepUp: boolean;
    // Exceptions (seal discrepancy, witness dispute, remittance variance) are decided by a reviewer holding this authority permission.
    reviewerPermission: string;
    // Remittance differences up to this amount are recorded as matched (the variance stays on record); larger ones are exceptions.
    // Pilot: 0, so every difference goes to an independent reviewer.
    varianceToleranceMinor: number;
  };
  remittance: {
    reviewerPermission: string;
  };
  // Optional photos: on a donation receipt (e.g. the cheque or the offering) and on a hundi count (e.g. the count sheet).
  images: { donation: 'optional' | 'off'; hundi: 'optional' | 'off' };
  // Corrections (void, void-and-reissue, count adjustment): who may request and which authority decides (never the requester).
  corrections: { requestPermissions: string[]; approverPermission: string };
  // Sample statutory donation certificate. A local sample only: the format, wording, registration and eligibility are departmental decisions.
  taxCertificate: {
    enabled: boolean; scheme: string; registrationReference: string; eligibleFunds: string[]; eligibleModes: PaymentMode[];
    // Cash donations above this amount are not certified (illustrative pilot input, not a statement of law).
    cashLimitMinor: number; financialYearStartMonth: number; requesterPermission: string; approverPermission: string;
  };
  // Alert escalation for open variances and exceptions: raised to the temple reviewer at once, escalated to Ministry finance oversight
  // after this many hours or at once when the amount is at least ministryAmountMinor.
  escalation: { escalateAfterHours: number; ministryAmountMinor: number };
  // Variance notices (FX-2, pre-GCP batch 10): which alert changes notify whom and through which channels. Temple notices go to holders of
  // `templePermissions` at the temple; escalations also notify Ministry holders of `ministryPermission` whose scope covers the temple. SMS is
  // queued only where a delivery adapter exists (development: the local SMS simulator). Pilot values, pending the department (FX-2).
  notices: { channels: ('in-app' | 'sms')[]; events: ('raise' | 'escalate' | 'resolve')[]; templePermissions: string[]; ministryPermission: string; lookbackHours: number;
    maxAttempts: number; backoffSeconds: number };
  // Valuables register: who values items and who approves disposal; how often items must be physically verified.
  valuables: { valuerPermission: string; dispositionApproverPermission: string; verifierPermissions: string[]; verificationIntervalDays: number; dispositionMethods: string[] };
  // Chart of accounts for double-entry posting (codes illustrative, pending the departmental chart: FC-1).
  ledger: { accounts: Record<LedgerKey, string>; fundIncome: Record<string, string> };
};
export type LedgerKey = 'cashOnHand' | 'instrumentsInHand' | 'settlementReceivable' | 'hundiCash' | 'bank' | 'varianceSuspense' | 'varianceAccepted' | 'hundiIncome';
export const ledgerNames: Record<LedgerKey, string> = {
  cashOnHand: 'Cash on hand (donation counters)', instrumentsInHand: 'Cheques and DDs in hand', settlementReceivable: 'Settlements receivable (UPI, card, transfer)',
  hundiCash: 'Hundi cash in custody', bank: 'Bank', varianceSuspense: 'Remittance variance suspense', varianceAccepted: 'Remittance variances accepted', hundiIncome: 'Hundi offerings',
};

export const defaultFundPolicy: FundPolicy = Object.freeze({
  version: fundPolicyVersion,
  source: 'pilot-default',
  funds: [
    { id: 'general', name: 'General fund', kind: 'general' },
    { id: 'annadana', name: 'Annadana fund', kind: 'designated' },
    { id: 'jeernoddhara', name: 'Jeernoddhara (renovation) fund', kind: 'designated' },
    { id: 'goshala', name: 'Goshala fund', kind: 'designated' },
  ],
  donation: {
    modes: [...paymentModes], minAmountMinor: 100, maxAmountMinor: 100_000_000,
    referenceRequired: ['upi', 'card', 'cheque', 'demand_draft', 'bank_transfer'], donorPhoneRequired: false,
  },
  hundi: {
    witnessesRequired: 1,
    // Executive officer / appointed administrator, accountant, finance approver (case-bound powers such as audit.read are not used here).
    witnessPermissions: ['temple.operations.read', 'finance.reconcile', 'adjustment.approve'],
    witnessStepUp: true,
    reviewerPermission: 'adjustment.approve',
    varianceToleranceMinor: 0,
  },
  remittance: { reviewerPermission: 'adjustment.approve' },
  images: { donation: 'optional', hundi: 'optional' },
  corrections: { requestPermissions: ['donation.receipt.issue', 'finance.reconcile', 'hundi.count.record'], approverPermission: 'adjustment.approve' },
  taxCertificate: {
    enabled: true, scheme: 'Sample donation certificate (format pending departmental confirmation)', registrationReference: 'SYN-REGISTRATION-PENDING',
    eligibleFunds: ['general', 'annadana', 'jeernoddhara', 'goshala'], eligibleModes: [...paymentModes], cashLimitMinor: 200_000, financialYearStartMonth: 4,
    requesterPermission: 'finance.reconcile', approverPermission: 'adjustment.approve',
  },
  escalation: { escalateAfterHours: 48, ministryAmountMinor: 1_000_000 },
  notices: { channels: ['in-app', 'sms'], events: ['raise', 'escalate', 'resolve'], templePermissions: ['adjustment.approve', 'finance.reconcile'], ministryPermission: 'finance.oversight.read',
    lookbackHours: 72, maxAttempts: 5, backoffSeconds: 60 },
  valuables: { valuerPermission: 'asset.valuation.record', dispositionApproverPermission: 'adjustment.approve', verifierPermissions: ['asset.custody.record', 'asset.valuation.record', 'audit.read'],
    verificationIntervalDays: 90, dispositionMethods: ['deposited_to_treasury', 'transferred_to_department', 'returned_to_owner', 'auctioned_with_sanction'] },
  ledger: {
    accounts: { cashOnHand: '1100', instrumentsInHand: '1110', settlementReceivable: '1120', hundiCash: '1150', bank: '1200', varianceSuspense: '2900', varianceAccepted: '4900', hundiIncome: '4200' },
    fundIncome: { general: '4100', annadana: '4110', jeernoddhara: '4120', goshala: '4130' },
  },
}) as FundPolicy;

// Rules that engineering chose for the local pilot and that the department must confirm (reported with every policy view).
export const pendingConfirmation: { id: string; rule: string }[] = [
  { id: 'FC-1', rule: 'Fund heads (general and designated) and their mapping to the departmental chart of accounts (register RN-18.88).' },
  { id: 'FC-2', rule: 'Who may witness a hundi count, how many independent witnesses are required, and whether an outside (Ministry or bank) witness is mandatory.' },
  { id: 'FC-3', rule: 'Who registers hundi boxes and applies seals; seal number format and custody of spare seals.' },
  { id: 'FC-4', rule: 'Who reviews seal discrepancies, witness disputes and remittance variances, with which authority instrument and amount ceilings.' },
  { id: 'FC-5', rule: 'Variance tolerance for remittances (pilot: none; every variance is reviewed).' },
  { id: 'FC-6', rule: 'Donation receipt numbering series, donor fields to collect (name, phone, address) and the statutory certificate: format, wording, registration reference, eligible funds and modes, cash limit, financial year and donor identifiers. The built certificate is a local SAMPLE that claims no tax eligibility; PAN is not collected.' },
  { id: 'FC-7', rule: 'Donation receipt void and void-and-reissue rules (built: requested by counter or finance staff, approved by an independent adjustment approver; remitted receipts may be reissued only with the same amount and mode; certified receipts need the certificate revoked first) and hundi count adjustments after finalization.' },
  { id: 'FC-8', rule: 'Valuables (gold, silver, jewellery, foreign currency) register: numbering, custody transfer, valuation, verification interval (pilot 90 days) and disposal methods and sanction (built as a local register; register VS-valuables-reporting).' },
  { id: 'FC-9', rule: 'Ministry visibility of fund collection: aggregates per temple only (no donor details); which Ministry roles see it.' },
  { id: 'FC-10', rule: 'Acceptance of withdrawn-but-legal-tender notes (₹2000) and handling of soiled or counterfeit notes found in a hundi.' },
];
// Further engineering choices in this build that need an external decision (reported with FC-1..FC-10; none blocks local testing).
export const pendingExternal: { id: string; rule: string }[] = [
  { id: 'FX-1', rule: 'Chart-of-accounts codes and posting rules for donations, hundi, remittances and variances (pilot codes 1100-4900), and how the journal feeds the departmental accounting system.' },
  { id: 'FX-2', rule: 'Variance alert thresholds and recipients (pilot: temple reviewer at once; Ministry finance oversight after 48 hours or at ₹10,000), and the notice channels: built locally as in-app notices plus SMS through the local simulator only (pilot: raise, escalation and resolution to the temple\'s adjustment approvers and accountants; escalations also to Ministry finance oversight in scope). Whether SMS or e-mail is used, which provider, and the recipients are departmental decisions; no live channel is configured.' },
  { id: 'FX-3', rule: 'Photo retention period and access for donation and hundi photos; whether a donation photo may show the donor.' },
];

// The policy for a temple: its fixture if one is configured, otherwise the pilot defaults. Invalid fixtures fail closed (null).
export function policyFor(institution: string, fixtures: Record<string, Partial<FundPolicy>> = {}): FundPolicy | null {
  const own = fixtures[institution];
  if (!own) return defaultFundPolicy;
  const merged: FundPolicy = {
    ...defaultFundPolicy, ...own, source: 'project-fixture',
    donation: { ...defaultFundPolicy.donation, ...own.donation }, hundi: { ...defaultFundPolicy.hundi, ...own.hundi }, remittance: { ...defaultFundPolicy.remittance, ...own.remittance },
    images: { ...defaultFundPolicy.images, ...own.images }, corrections: { ...defaultFundPolicy.corrections, ...own.corrections },
    taxCertificate: { ...defaultFundPolicy.taxCertificate, ...own.taxCertificate }, escalation: { ...defaultFundPolicy.escalation, ...own.escalation },
    valuables: { ...defaultFundPolicy.valuables, ...own.valuables },
    ledger: { accounts: { ...defaultFundPolicy.ledger.accounts, ...own.ledger?.accounts }, fundIncome: { ...defaultFundPolicy.ledger.fundIncome, ...own.ledger?.fundIncome } },
    funds: own.funds ?? defaultFundPolicy.funds,
  };
  return validPolicy(merged) ? merged : null;
}

export function validPolicy(p: FundPolicy): boolean {
  return typeof p.version === 'string' && /^[\w.-]{1,60}$/.test(p.version)
    && p.funds.length > 0 && p.funds.some(f => f.kind === 'general') && new Set(p.funds.map(f => f.id)).size === p.funds.length
    && p.funds.every(f => /^[a-z0-9-]{2,40}$/.test(f.id) && f.name.length > 0)
    && p.donation.modes.length > 0 && p.donation.modes.every(m => paymentModes.includes(m))
    && Number.isSafeInteger(p.donation.minAmountMinor) && p.donation.minAmountMinor > 0 && Number.isSafeInteger(p.donation.maxAmountMinor) && p.donation.maxAmountMinor >= p.donation.minAmountMinor
    && Number.isInteger(p.hundi.witnessesRequired) && p.hundi.witnessesRequired >= 1 && p.hundi.witnessesRequired <= 5
    && p.hundi.witnessPermissions.length > 0 && Number.isSafeInteger(p.hundi.varianceToleranceMinor) && p.hundi.varianceToleranceMinor >= 0
    && p.corrections.requestPermissions.length > 0 && !p.corrections.requestPermissions.includes(p.corrections.approverPermission)
    && p.taxCertificate.eligibleModes.every(m => paymentModes.includes(m)) && Number.isSafeInteger(p.taxCertificate.cashLimitMinor) && p.taxCertificate.cashLimitMinor >= 0
    && Number.isInteger(p.taxCertificate.financialYearStartMonth) && p.taxCertificate.financialYearStartMonth >= 1 && p.taxCertificate.financialYearStartMonth <= 12
    && p.taxCertificate.requesterPermission !== p.taxCertificate.approverPermission
    && p.escalation.escalateAfterHours > 0 && Number.isSafeInteger(p.escalation.ministryAmountMinor) && p.escalation.ministryAmountMinor > 0
    && p.notices.channels.includes('in-app') && p.notices.channels.every(c => c === 'in-app' || c === 'sms') && p.notices.templePermissions.length > 0
    && Number.isInteger(p.notices.lookbackHours) && p.notices.lookbackHours > 0 && Number.isInteger(p.notices.maxAttempts) && p.notices.maxAttempts >= 1 && p.notices.maxAttempts <= 10
    && p.valuables.verificationIntervalDays > 0 && p.valuables.dispositionMethods.length > 0
    // Every account code is distinct and every fund maps to its own income account (a balanced journal needs an unambiguous chart).
    && Object.values(p.ledger.accounts).every(c => /^[0-9A-Z-]{2,12}$/.test(c)) && p.funds.every(f => /^[0-9A-Z-]{2,12}$/.test(p.ledger.fundIncome[f.id] ?? ''))
    && new Set([...Object.values(p.ledger.accounts), ...p.funds.map(f => p.ledger.fundIncome[f.id])]).size === Object.keys(p.ledger.accounts).length + p.funds.length;
}
// Financial year label (e.g. 2026-27) for an IST day, from the policy's start month.
export function financialYear(day: string, startMonth: number) {
  const [y, m] = day.split('-').map(Number);
  const start = m >= startMonth ? y : y - 1;
  return startMonth === 1 ? String(start) : `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

// Rupees as typed (digits, optional 1-2 decimals) to integer paise. No floating point anywhere.
export function toPaise(value: unknown): number | null {
  if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
  if (typeof value !== 'string') return null;
  const m = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(value.trim().replaceAll(',', ''));
  if (!m) return null;
  const paise = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(paise) ? paise : null;
}
export const rupees = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
