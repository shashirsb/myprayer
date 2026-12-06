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
}) as FundPolicy;

// Rules that engineering chose for the local pilot and that the department must confirm (reported with every policy view).
export const pendingConfirmation: { id: string; rule: string }[] = [
  { id: 'FC-1', rule: 'Fund heads (general and designated) and their mapping to the departmental chart of accounts (register RN-18.88).' },
  { id: 'FC-2', rule: 'Who may witness a hundi count, how many independent witnesses are required, and whether an outside (Ministry or bank) witness is mandatory.' },
  { id: 'FC-3', rule: 'Who registers hundi boxes and applies seals; seal number format and custody of spare seals.' },
  { id: 'FC-4', rule: 'Who reviews seal discrepancies, witness disputes and remittance variances, with which authority instrument and amount ceilings.' },
  { id: 'FC-5', rule: 'Variance tolerance for remittances (pilot: none; every variance is reviewed).' },
  { id: 'FC-6', rule: 'Donation receipt numbering series, donor fields to collect (name, phone, address) and any statutory certificate (e.g. income-tax) fields; PAN is not collected.' },
  { id: 'FC-7', rule: 'Donation receipt cancellation/void rules (not built in this slice).' },
  { id: 'FC-8', rule: 'Valuables (gold, silver, jewellery, foreign currency) handling: the departmental valuables register is not built; finds are recorded and handed to an asset custodian (register VS-valuables-reporting).' },
  { id: 'FC-9', rule: 'Ministry visibility of fund collection: aggregates per temple only (no donor details); which Ministry roles see it.' },
  { id: 'FC-10', rule: 'Acceptance of withdrawn-but-legal-tender notes (₹2000) and handling of soiled or counterfeit notes found in a hundi.' },
];

// The policy for a temple: its fixture if one is configured, otherwise the pilot defaults. Invalid fixtures fail closed (null).
export function policyFor(institution: string, fixtures: Record<string, Partial<FundPolicy>> = {}): FundPolicy | null {
  const own = fixtures[institution];
  if (!own) return defaultFundPolicy;
  const merged: FundPolicy = {
    ...defaultFundPolicy, ...own, source: 'project-fixture',
    donation: { ...defaultFundPolicy.donation, ...own.donation }, hundi: { ...defaultFundPolicy.hundi, ...own.hundi }, remittance: { ...defaultFundPolicy.remittance, ...own.remittance },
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
    && p.hundi.witnessPermissions.length > 0 && Number.isSafeInteger(p.hundi.varianceToleranceMinor) && p.hundi.varianceToleranceMinor >= 0;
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
