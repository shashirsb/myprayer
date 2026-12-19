// Procurement extensions (pre-GCP batch 4: M07-01, M07-03, M16-01, M16-02, M16-03, M08-03, M12-02) as configurable, versioned policy.
//
// Each PX rule has a PROPOSED value (the engineering default below), a rationale and the approver the department must name. None is approved:
// no departmental order for temple purchasing, supplier payment, tax treatment, e-procurement or maintenance billing is on record. The approval
// mechanism is the Ministry pilot-rule path (src/pilot-rules.ts, family PX): a Ministry operator proposes a version with its parameters, a
// different reviewer recommends, and a third person with a current authority instrument records the DEPARTMENT's decision (order reference,
// date, issuing authority). This system never decides on the department's behalf.
//
// Which value applies (procurementSettings below): an approved departmental version → "approved"; an approved version recorded by synthetic
// accounts in local development → "approved-synthetic-fixture"; otherwise the engineering default, "demo-default" (development only).
// Production gate: the 'procurement' and 'maintenance' modules cannot be activated, and every write here is refused (`procurement_rules_pending`),
// until every PX rule has a non-synthetic approved version for the temple's district. Tax percentages are SYNTHETIC placeholders, not tax advice.
import { departmental } from './rituals-policy.ts';
import type { RuleSource } from './rituals-policy.ts';

export const procurementPolicyVersion = 'procurement-px-v1';

export type ProcurementSettings = {
  maxIndentLines: number; budgetHardStop: boolean;                                                                   // PX-1
  budgetIndependentApproval: boolean;                                                                                // PX-2
  minQuotes: number; singleQuoteBelowMinor: number; quoteCeilingMinor: number; lowestUnlessJustified: boolean;      // PX-3
  poApproverNotPreparer: boolean;                                                                                    // PX-4
  rateTolerancePercent: number; quantityTolerancePercent: number; taxToleranceMinor: number;                         // PX-5
  paymentApproverNotRecorder: boolean;                                                                               // PX-6
  gstGoodsPercent: number; gstServicesPercent: number; gstWorksPercent: number; tdsWorksPercent: number; tdsSuppliesPercent: number; worksTaxOnBills: boolean; // PX-7
  postToJournal: boolean;                                                                                            // PX-8
  vendorSideBidding: boolean; auctionMinDecrementPercent: number; auctionExtensionMinutes: number; auctionMaxExtensions: number; // PX-9
  rateContractMaxDays: number; concessionMinIncrementPercent: number; concessionMaxYears: number;                    // PX-10
  clarificationCloseDays: number; standstillDays: number; securityCoversDlp: boolean;                                // PX-11
  maintenanceWarrantyDays: number; maintenanceBillCeilingMinor: number;                                              // PX-12
  sanitationOnboardingRequired: boolean;                                                                             // PX-13
};
type Spec = { label: string } & ({ type: 'int'; min: number; max: number } | { type: 'bool' });
export type ProcurementRule = { id: string; title: string; rule: string; rationale: string; approver: string; parameters: Partial<Record<keyof ProcurementSettings, Spec>> };

export const procurementDefaults: ProcurementSettings = {
  maxIndentLines: 20, budgetHardStop: true,
  budgetIndependentApproval: true,
  minQuotes: 3, singleQuoteBelowMinor: 25_000_00, quoteCeilingMinor: 5_00_000_00, lowestUnlessJustified: true,
  poApproverNotPreparer: true,
  rateTolerancePercent: 0, quantityTolerancePercent: 0, taxToleranceMinor: 100,
  paymentApproverNotRecorder: true,
  gstGoodsPercent: 5, gstServicesPercent: 18, gstWorksPercent: 18, tdsWorksPercent: 2, tdsSuppliesPercent: 0, worksTaxOnBills: true,
  postToJournal: true,
  vendorSideBidding: true, auctionMinDecrementPercent: 1, auctionExtensionMinutes: 5, auctionMaxExtensions: 6,
  rateContractMaxDays: 365, concessionMinIncrementPercent: 1, concessionMaxYears: 3,
  clarificationCloseDays: 3, standstillDays: 7, securityCoversDlp: true,
  maintenanceWarrantyDays: 90, maintenanceBillCeilingMinor: 5_00_000_00,
  sanitationOnboardingRequired: true,
};
const moneyKeys = new Set<keyof ProcurementSettings>(['singleQuoteBelowMinor', 'quoteCeilingMinor', 'taxToleranceMinor', 'maintenanceBillCeilingMinor']);

const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
const finance = commissioner + ', with the Finance Department (KTPP Act and Rules and the GFR, where they apply)';
const tax = finance + ' and the department\'s tax adviser (GST and income-tax TDS treatment of a temple)';
const int = (label: string, min: number, max: number): Spec => ({ label, type: 'int', min, max });
const bool = (label: string): Spec => ({ label, type: 'bool' });
export const procurementRules: ProcurementRule[] = [
  { id: 'PX-1', title: 'Multi-line indents and budget heads',
    rule: 'A kitchen lead or executive officer raises an indent of one or more lines (an ingredient for the kitchen, a sanitation consumable or other goods such as bulbs, pooja items and stationery), each with a quantity and an estimated rate, charged to an approved budget head of the financial year. A different person with purchase approval power and a current authority instrument covering the estimate approves or rejects it with a reason. With the hard stop on, an order that would take a head past its allotment is refused.',
    rationale: 'Every purchase must be needed, estimated, approved by an independent authority and funded by an approved budget.', approver: finance,
    parameters: { maxIndentLines: int('Most lines in one indent', 1, 100), budgetHardStop: bool('Refuse orders beyond the budget allotment') } },
  { id: 'PX-2', title: 'Budget allotment',
    rule: 'The accountant records the allotment of a budget head for a financial year; a different person with purchase approval power and an authority instrument covering the amount approves it. Commitments (approved orders) and spending (approved invoices) are tracked against the allotment.',
    rationale: 'Allotments are the ceiling on commitments; separating recording from approval prevents a self-granted budget.', approver: finance,
    parameters: { budgetIndependentApproval: bool('Allotment approved by a different person') } },
  { id: 'PX-3', title: 'Quotations and source selection',
    rule: 'Below a ceiling an order is placed on quotations from verified vendors of the temple register: at least a minimum number, or one below a small value. Above the ceiling the order must come from an awarded tender or a current rate contract. The lowest compliant quotation is chosen unless a written justification is recorded.',
    rationale: 'Competitive quotations below the tender threshold and open tendering above it.', approver: finance,
    parameters: { minQuotes: int('Minimum quotations', 1, 10), singleQuoteBelowMinor: int('A single quotation is enough below (rupees)', 0, 10_00_000), quoteCeilingMinor: int('Tender or rate contract needed above (rupees)', 0, 1_00_00_000),
      lowestUnlessJustified: bool('Lowest quotation unless justified') } },
  { id: 'PX-4', title: 'Purchase orders',
    rule: 'The procurement officer prepares a priced purchase order from the selected quotation, tender award or rate contract. A different person with purchase approval power and an authority instrument covering the order value (with tax) approves it, never the preparer or the indent raiser. Approval commits the budget and opens each ingredient and other-goods line for goods receipt in stores.',
    rationale: 'A priced, independently approved order is the basis of receipt, invoice matching and payment.', approver: finance,
    parameters: { poApproverNotPreparer: bool('Approver is not the preparer or raiser') } },
  { id: 'PX-5', title: 'Supplier invoice and three-way match',
    rule: 'The accountant records the supplier invoice against the order. Each line is matched to the order (rate) and to the goods receipts (accepted quantity not yet invoiced), and the tax to the computed tax. Any difference beyond the tolerances, a duplicate invoice reference or a line not on the order is an exception: an exception cannot be approved for payment; it is rejected with a reason so that the supplier issues a corrected invoice.',
    rationale: 'Pay only for what was ordered, received and accepted, at the ordered price.', approver: finance,
    parameters: { rateTolerancePercent: int('Rate tolerance (percent)', 0, 10), quantityTolerancePercent: int('Quantity tolerance (percent)', 0, 10), taxToleranceMinor: int('Tax rounding tolerance (rupees)', 0, 100) } },
  { id: 'PX-6', title: 'Approval and payment',
    rule: 'A finance approver with an authority instrument covering the payable amount approves a matched invoice, never the person who recorded it. The accountant releases the payment through the payment adapter (simulated here, idempotent by invoice); a failure leaves the invoice approved for a retry.',
    rationale: 'Separation of recording, approval and release of payments.', approver: finance,
    parameters: { paymentApproverNotRecorder: bool('Approver is not the recorder') } },
  { id: 'PX-7', title: 'Tax (synthetic placeholders)',
    rule: 'GST is computed on each invoice line at the percentage for its category (goods, services, works) and recorded as input tax; income-tax TDS is withheld from contractor and works payments at the set percentage. Works bills carry the same tax breakdown. These percentages are synthetic placeholders: the department and its tax adviser must confirm the treatment (exemptions, GST-TDS, reverse charge).',
    rationale: 'Tax must be computed, recorded and withheld consistently; the actual treatment is a departmental decision.', approver: tax,
    parameters: { gstGoodsPercent: int('GST on goods (percent)', 0, 28), gstServicesPercent: int('GST on services (percent)', 0, 28), gstWorksPercent: int('GST on works (percent)', 0, 28),
      tdsWorksPercent: int('TDS on works and contractors (percent)', 0, 10), tdsSuppliesPercent: int('TDS on supplies (percent)', 0, 10), worksTaxOnBills: bool('Tax breakdown on works bills') } },
  { id: 'PX-8', title: 'Journal postings',
    rule: 'Approved invoices, works bills, maintenance bills and sanitation invoices post balanced entries to the procurement journal (expense or inventory, input tax, payables, TDS payable) and payments post payable against bank, in the same transaction as the change. Account codes are demo defaults until the departmental chart of accounts is supplied (FX-1); nothing is exported to a live ledger.',
    rationale: 'Every payable and payment must reach the books once, and only once.', approver: finance, parameters: { postToJournal: bool('Post to the procurement journal') } },
  { id: 'PX-9', title: 'Vendor-side bidding, two envelopes and reverse auctions',
    rule: 'A vendor\'s own staff, bound to the tender and linked to the verified vendor, submit the vendor\'s sealed bid. A two-envelope tender is opened in two steps: technical envelopes first (quotes stay sealed) for the panel\'s technical evaluation, then, once every bid is technically evaluated, the financial envelopes of the technically qualified bids only. A reverse auction among the qualified bidders lowers prices in steps of at least a set percentage; a bid in the last minutes extends the close by a set time, a limited number of times.',
    rationale: 'Bidders act for themselves; price is not seen before technical qualification; auctions are fair and cannot be sniped.', approver: finance,
    parameters: { vendorSideBidding: bool('Vendors submit their own bids'), auctionMinDecrementPercent: int('Smallest auction step (percent)', 1, 20), auctionExtensionMinutes: int('Extension on a late bid (minutes)', 1, 30),
      auctionMaxExtensions: int('Most extensions', 0, 20) } },
  { id: 'PX-10', title: 'Rate contracts and concessions',
    rule: 'A rate contract is concluded from an awarded tender at the award rates for a validity period (at most a set number of days) and ceiling quantities; it is executed by a sanctioner of the tender who did not draft it. Purchase orders call off against it within validity and ceilings. A concession (space or service licence) is let by forward auction from a reserve fee in steps of at least a set percentage, for at most a set number of years, and awarded by a sanctioner who did not draft it.',
    rationale: 'Repeat purchases at tendered rates; revenue concessions at the best price obtained in open competition.', approver: finance,
    parameters: { rateContractMaxDays: int('Longest rate contract (days)', 30, 1095), concessionMinIncrementPercent: int('Smallest concession bid step (percent)', 1, 20), concessionMaxYears: int('Longest concession (years)', 1, 10) } },
  { id: 'PX-11', title: 'Clarifications, challenges, securities and warranty',
    rule: 'Bidders may ask for clarification until a set number of days before the due time; every answer is published to all bidders without naming who asked. A bidder may challenge the award within the standstill days; no contract is drafted while a challenge is open, and a person with purchase approval power who did not sign the award decides it. Earnest money of unsuccessful bidders is released after the award; it may be forfeited with a reason by a sanctioner. The performance security must remain valid until the defect liability period ends. Defects reported during that period must be rectified and verified before retention is released or the contract closed.',
    rationale: 'Transparency to all bidders, a remedy before the contract binds, and protection of the temple during warranty.', approver: finance,
    parameters: { clarificationCloseDays: int('Clarifications close before the due time (days)', 0, 15), standstillDays: int('Standstill after the award (days)', 0, 30), securityCoversDlp: bool('Security valid to the end of the defect liability period') } },
  { id: 'PX-12', title: 'Maintenance contractor bills',
    rule: 'Under a separate Ministry activation (maintenance billing), the contractor\'s staff assigned to a signed-off work order bill it once (labour and materials, with an invoice reference); the maintenance supervisor verifies it (not the contractor); a finance approver with an authority instrument covering the amount approves it (not the verifier); the accountant releases the payment through the payment adapter (simulated). A defect found within the warranty days after sign-off is reworked at the contractor\'s cost: it cannot be billed, and an unpaid bill on that order is held until the rework is verified.',
    rationale: 'Pay only for verified repairs, once; rework within warranty is not paid again.', approver: commissioner + ', with the department\'s engineering wing',
    parameters: { maintenanceWarrantyDays: int('Warranty after sign-off (days)', 0, 730), maintenanceBillCeilingMinor: int('Largest single maintenance bill (rupees)', 1, 1_00_00_000) } },
  { id: 'PX-13', title: 'Sanitation purchasing and contractor onboarding',
    rule: 'Sanitation consumables are bought through the indent, purchase order and receipt path; receipt adds to the sanitation store. A sanitation contractor is onboarded before engagement: synthetic PAN and GSTIN formats, labour licence and insurance valid on the day, and a bank account confirmed by a (simulated) penny-drop, approved by a different person. Once procurement is active at a temple, a sanitation engagement for an un-onboarded vendor is refused. Sanitation invoices post to the procurement journal with input tax.',
    rationale: 'One controlled buying path for all stores, and contractors vetted before they work at the temple.', approver: commissioner + ', with the Labour Department for contract labour compliance',
    parameters: { sanitationOnboardingRequired: bool('Onboarding needed before a sanitation engagement') } },
];
export const procurementRuleIds = procurementRules.map(r => r.id);
export const procurementPending = procurementRules.map(r => ({ id: r.id, rule: r.rule }));

export function validateProcurementParameters(ruleId: string, raw: Record<string, unknown>): { parameters: Record<string, string | number | boolean | string[]> } | { error: string; field?: string } {
  const rule = procurementRules.find(r => r.id === ruleId);
  if (!rule) return { error: 'invalid_rule' };
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [key, spec] of Object.entries(rule.parameters) as [keyof ProcurementSettings, Spec][]) {
    const v = raw[key];
    const money = moneyKeys.has(key);
    if (v === undefined || v === '') { out[key] = money ? (procurementDefaults[key] as number) / 100 : procurementDefaults[key] as never; continue; }
    if (spec.type === 'int') {
      const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,10}$/.test(v.trim()) ? Number(v.trim()) : NaN;
      if (!Number.isInteger(n) || n < spec.min || n > spec.max) return { error: 'invalid_parameters', field: key };
      out[key] = n;
    } else {
      if (v !== true && v !== false && v !== 'true' && v !== 'false') return { error: 'invalid_parameters', field: key };
      out[key] = v === true || v === 'true';
    }
  }
  return { parameters: out };
}

type ApprovedVersion = { rule: string; version: number; status: string; parameters?: Record<string, unknown>; synthetic?: boolean; decision?: { orderReference: string; orderDate: string; authority: string } };
export function procurementSettings(approved: ApprovedVersion[], production: boolean) {
  const settings = { ...procurementDefaults } as Record<string, unknown>;
  const sources: Record<string, RuleSource> = {};
  const missing: string[] = [];
  for (const rule of procurementRules) {
    const v = approved.filter(x => x.rule === rule.id && x.status === 'approved').sort((a, b) => b.version - a.version)[0];
    const usable = v && (departmental(v) || !production);
    if (!v || !departmental(v)) missing.push(rule.id);
    if (usable) {
      const checked = validateProcurementParameters(rule.id, (v.parameters ?? {}) as Record<string, unknown>);
      if ('parameters' in checked) for (const [k, val] of Object.entries(checked.parameters)) settings[k] = moneyKeys.has(k as keyof ProcurementSettings) ? (val as number) * 100 : val;
      sources[rule.id] = { state: departmental(v) ? 'approved' : 'approved-synthetic-fixture', version: v.version, ...(v.decision ? { orderReference: v.decision.orderReference, orderDate: v.decision.orderDate, authority: v.decision.authority } : {}) };
    } else sources[rule.id] = { state: 'demo-default' };
  }
  return { settings: settings as ProcurementSettings, sources, missing, productionReady: missing.length === 0, policy: { version: procurementPolicyVersion,
    source: missing.length === 0 ? 'approved' as const : Object.values(sources).some(s => s.state !== 'demo-default') ? 'mixed' as const : 'demo-default' as const } };
}

// Tax categories and synthetic tax computation (PX-7). Amounts in paise; GST rounded half up per line; TDS on the taxable value.
export type TaxCategory = 'goods' | 'services' | 'works';
export const gstPercentOf = (s: ProcurementSettings, c: TaxCategory) => c === 'goods' ? s.gstGoodsPercent : c === 'services' ? s.gstServicesPercent : s.gstWorksPercent;
export const pct = (amount: number, percent: number) => Math.round(amount * percent / 100);

// Demo-default chart for the procurement journal (FX-1 pending). Codes end in -DEMO and are never exported.
export const procurementAccounts = {
  inventory: { code: '1310-DEMO', name: 'Stores inventory (demo default)' },
  consumables: { code: '5120-DEMO', name: 'Sanitation consumables expense (demo default)' },
  sanitationServices: { code: '5130-DEMO', name: 'Sanitation contract services (demo default)' },
  repairs: { code: '5210-DEMO', name: 'Repairs and maintenance (demo default)' },
  worksCapital: { code: '1520-DEMO', name: 'Capital works in progress (demo default)' },
  gstInput: { code: '1420-DEMO', name: 'GST input tax (demo default, synthetic rates)' },
  payables: { code: '2110-DEMO', name: 'Supplier and contractor payables (demo default)' },
  retention: { code: '2130-DEMO', name: 'Retention money held (demo default)' },
  tdsPayable: { code: '2240-DEMO', name: 'TDS payable (demo default, synthetic rates)' },
  bank: { code: '1110-DEMO', name: 'Bank (demo default)' },
} as const;
export type ProcurementAccount = keyof typeof procurementAccounts;
export const procurementMapVersion = 'procurement-demo-default';
export type { RuleSource };
