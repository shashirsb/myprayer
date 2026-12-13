// Tenders, Contracts & Works (Module 16) policy: the departmental rules TW-1 … TW-12 as configurable, versioned policy.
//
// Each rule has a PROPOSED value (the engineering default below), a rationale and the approver the department must name. None of these
// values is approved: no departmental order for temple tendering or works contracts is on record (the procurement directions of the High
// Court, obligations register RN-18.74-76, are pending departmental and legal confirmation). The approval mechanism is the Ministry pilot-rule
// path (src/pilot-rules.ts, family TW): a Ministry operator proposes a version with its parameters, a different reviewer recommends, and a third
// person with a current authority instrument records the DEPARTMENT's decision (order reference, date, issuing authority). This system never
// decides on the department's behalf.
//
// Which value applies (tenderSettings below):
//   - an approved version recorded from a departmental order                → that version's parameters ("approved");
//   - an approved version recorded by synthetic accounts in local development → its parameters, labelled "approved-synthetic-fixture";
//   - otherwise the engineering default, labelled "demo-default" (development only).
// Production gate: in production every tender and works write is refused (`tender_rules_pending`) and the module cannot be activated until every
// rule has a non-synthetic approved version for the temple's district. Demo defaults are never production policy.
import { departmental } from './rituals-policy.ts';
import type { RuleSource } from './rituals-policy.ts';

export const tendersPolicyVersion = 'tenders-tw-v1';

export const categoryLabels: [string, string][] = [['works', 'Civil and electrical works'], ['goods', 'Goods'], ['services', 'Services']];
export const unitLabels: [string, string][] = [['cum', 'Cubic metre'], ['sqm', 'Square metre'], ['rm', 'Running metre'], ['nos', 'Number'], ['kg', 'Kilogram'], ['ls', 'Lump sum'], ['day', 'Day']];
export const amendmentKindLabels: [string, string][] = [['time', 'Extension of time'], ['quantity', 'Change in the quantity of an item'], ['item', 'New (extra) item']];

export type TenderSettings = {
  sanctionRequired: boolean; minBidDays: number; longBidDays: number; longBidAboveMinor: number; portalAboveMinor: number; corrigendumMinDays: number;   // TW-1
  vendorVerification: boolean; debarmentMaxDays: number;                                                                                                 // TW-2
  emdPercent: number; minBids: number; lowCompetition: 'justify' | 'retender';                                                                           // TW-3
  minPanelAtOpening: number;                                                                                                                             // TW-4
  minEvaluators: number; abnormalLowPercent: number; conflictDeclaration: boolean;                                                                       // TW-5
  twoSignersAboveMinor: number; maxAboveEstimatePercent: number; signerNotEvaluator: boolean;                                                            // TW-6
  performanceSecurityPercent: number; maxContractDays: number;                                                                                           // TW-7
  maxVariationPercent: number; maxExtensionDays: number;                                                                                                 // TW-8
  milestoneWeightsTotal: boolean; delayGraceDays: number;                                                                                                // TW-9
  contractorAcknowledges: boolean; checkMeasureAboveMinor: number;                                                                                       // TW-10
  retentionPercent: number; billIndependentApproval: boolean;                                                                                           // TW-11
  dlpDays: number; ministryShowsVendors: boolean;                                                                                                        // TW-12
};
type Spec = { label: string } & ({ type: 'int'; min: number; max: number } | { type: 'bool' } | { type: 'enum'; options: [string, string][] });
export type TenderRule = { id: string; title: string; rule: string; rationale: string; approver: string; parameters: Partial<Record<keyof TenderSettings, Spec>> };

// Money parameters are whole rupees in the rule forms and paise (minor units) in the settings.
export const tenderDefaults: TenderSettings = {
  sanctionRequired: true, minBidDays: 7, longBidDays: 15, longBidAboveMinor: 20_00_000_00, portalAboveMinor: 1_00_000_00, corrigendumMinDays: 3,
  vendorVerification: true, debarmentMaxDays: 1095,
  emdPercent: 2, minBids: 3, lowCompetition: 'justify',
  minPanelAtOpening: 2,
  minEvaluators: 2, abnormalLowPercent: 20, conflictDeclaration: true,
  twoSignersAboveMinor: 10_00_000_00, maxAboveEstimatePercent: 10, signerNotEvaluator: true,
  performanceSecurityPercent: 5, maxContractDays: 730,
  maxVariationPercent: 10, maxExtensionDays: 180,
  milestoneWeightsTotal: true, delayGraceDays: 0,
  contractorAcknowledges: true, checkMeasureAboveMinor: 0,
  retentionPercent: 5, billIndependentApproval: true,
  dlpDays: 365, ministryShowsVendors: true,
};
const moneyKeys = new Set<keyof TenderSettings>(['longBidAboveMinor', 'portalAboveMinor', 'twoSignersAboveMinor', 'checkMeasureAboveMinor']);

const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
const finance = commissioner + ', with the Finance Department for procurement thresholds (KTPP Act and Rules, where they apply)';
const engineering = commissioner + ', with the department\'s engineering wing (or the PWD) for measurement and quality';
export const tenderRules: TenderRule[] = [
  { id: 'TW-1', title: 'Tender preparation, sanction and publication',
    rule: 'The procurement officer drafts a tender (category, bill of quantities with estimated rates, estimate, bid due date in Asia/Kolkata time) and routes it. A different person with sanction power and a current authority instrument covering the estimate sanctions it. It is then published with a bid period of at least the minimum days (longer above a value) and, above a value, on the e-procurement portal (simulated here). A corrigendum before the due date can only extend the due date by at least a set number of days from the day it is issued.',
    rationale: 'Sanctioned estimates and an adequate, published bid period are the basis of open competition; corrigenda must not shorten the time bidders have.',
    approver: finance,
    parameters: { sanctionRequired: { label: 'Independent sanction before publication', type: 'bool' }, minBidDays: { label: 'Minimum bid period (days)', type: 'int', min: 1, max: 60 },
      longBidDays: { label: 'Bid period above the value below (days)', type: 'int', min: 1, max: 90 }, longBidAboveMinor: { label: 'Longer bid period above (rupees)', type: 'int', min: 0, max: 100_00_00_000 },
      portalAboveMinor: { label: 'Publish on the e-procurement portal above (rupees)', type: 'int', min: 0, max: 100_00_00_000 }, corrigendumMinDays: { label: 'A corrigendum leaves at least (days)', type: 'int', min: 1, max: 30 } } },
  { id: 'TW-2', title: 'Vendor register and debarment',
    rule: 'Vendors are registered per temple with their categories and a registration reference. A different person with sanction power verifies a registration before the vendor can bid. A vendor can be debarred for a stated period (up to a maximum) with a reason and a current authority instrument; a debarred or unverified vendor cannot bid, and a debarment cannot be lifted early by the person who imposed it.',
    rationale: 'Only verified, eligible vendors should compete; debarment must be traceable to an authority.',
    approver: commissioner,
    parameters: { vendorVerification: { label: 'Registration verified by a different person', type: 'bool' }, debarmentMaxDays: { label: 'Longest debarment (days)', type: 'int', min: 30, max: 3650 } } },
  { id: 'TW-3', title: 'Bid intake and earnest money',
    rule: 'Bids are recorded only from verified vendors of the tender category, before the due time, one live bid per vendor (a bid can be withdrawn and replaced before the due time). Each bid quotes a rate for every item of the bill of quantities and carries an earnest money reference of at least a share of the estimate. Bids stay sealed (no quote is shown or recorded in the audit detail) until the opening. With fewer bids than the minimum the tender is either retendered or the award needs a recorded justification.',
    rationale: 'Sealed, complete bids from eligible vendors and a known rule for weak competition protect against collusion and later disputes.',
    approver: finance,
    parameters: { emdPercent: { label: 'Earnest money (% of the estimate)', type: 'int', min: 0, max: 10 }, minBids: { label: 'Minimum bids for normal competition', type: 'int', min: 1, max: 10 },
      lowCompetition: { label: 'With fewer bids', type: 'enum', options: [['justify', 'Award only with a recorded justification'], ['retender', 'Retender (no award)']] } } },
  { id: 'TW-4', title: 'Bid opening',
    rule: 'Bids are opened after the due time, in the presence of at least a minimum number of evaluation panel members assigned to the tender, recorded with the time and the members present. Quotes become visible to the panel and the officers only from the opening.',
    rationale: 'A witnessed opening after the deadline is the control that makes sealed bidding meaningful.',
    approver: commissioner, parameters: { minPanelAtOpening: { label: 'Panel members present at opening', type: 'int', min: 1, max: 7 } } },
  { id: 'TW-5', title: 'Evaluation',
    rule: 'Each panel member assigned to the tender declares any conflict of interest (a conflicted member is recused) and records a technical result for each bid with a reason. A bid is technically qualified when most of the members who evaluated it found it so. The evaluation is finalised by a panel member when at least the minimum number of members evaluated every bid; qualified bids are ranked by evaluated price (lowest first), quotes far below the estimate are flagged as abnormally low, and the report is sealed with a checksum.',
    rationale: 'A documented, independent and reproducible evaluation is what the award decision relies on.',
    approver: commissioner,
    parameters: { minEvaluators: { label: 'Members who must evaluate every bid', type: 'int', min: 1, max: 7 }, abnormalLowPercent: { label: 'Flag quotes below the estimate by more than (%)', type: 'int', min: 5, max: 60 },
      conflictDeclaration: { label: 'Conflict-of-interest declaration before evaluating', type: 'bool' } } },
  { id: 'TW-6', title: 'Award approval and signers',
    rule: 'The award to the lowest qualified bid is approved by procurement sanctioners assigned to the tender, each with a current authority instrument covering the award value: one signer, or two different signers above a value. A signer may not have drafted, routed or sanctioned the tender or (where set) evaluated it. An award more than a set share above the estimate is refused (retender). Every signature records a reason and the instrument; the award is documented with the evaluation report checksum.',
    rationale: 'Separation between those who prepare, evaluate and decide, with more signers for larger values, is the core procurement control.',
    approver: finance,
    parameters: { twoSignersAboveMinor: { label: 'Two signers above (rupees)', type: 'int', min: 0, max: 100_00_00_000 }, maxAboveEstimatePercent: { label: 'Award at most above the estimate (%)', type: 'int', min: 0, max: 50 },
      signerNotEvaluator: { label: 'Signers may not be panel evaluators', type: 'bool' } } },
  { id: 'TW-7', title: 'Contract execution',
    rule: 'The contract follows the award (same vendor, items, rates and value), has a start and end date within a maximum period, milestones and a performance security of at least a share of the value. The vendor\'s acceptance is recorded (signatory and a simulated e-sign reference); a procurement sanctioner assigned to the tender who did not draft the contract executes it with a current authority instrument.',
    rationale: 'The contract must not drift from the award; security and dual signature bind both sides.',
    approver: commissioner,
    parameters: { performanceSecurityPercent: { label: 'Performance security (% of the value)', type: 'int', min: 0, max: 20 }, maxContractDays: { label: 'Longest contract period (days)', type: 'int', min: 30, max: 1825 } } },
  { id: 'TW-8', title: 'Contract amendments (variations)',
    rule: 'An amendment (extension of time, change of quantity, extra item at an agreed rate) is proposed with a reason and approved by a different procurement sanctioner assigned to the tender whose instrument covers the revised value. The cumulative change in value may not exceed a share of the original value and extensions a number of days; beyond that a new tender is needed. Approved amendments version the contract; the original stays in the history.',
    rationale: 'Unbounded variations are the usual way around a tender; limits and independent approval keep them honest.',
    approver: finance,
    parameters: { maxVariationPercent: { label: 'Cumulative variation at most (% of the original value)', type: 'int', min: 0, max: 50 }, maxExtensionDays: { label: 'Total extension at most (days)', type: 'int', min: 0, max: 730 } } },
  { id: 'TW-9', title: 'Works milestones',
    rule: 'Milestones have a due date within the contract period and a weight; the weights add up to 100 where required. The site engineer records progress, the contractor claims completion of a milestone, and a works certifier (not the person who recorded its progress) certifies it. A milestone not certified by its due date plus a grace is shown as delayed, also to the Ministry.',
    rationale: 'Milestones make progress visible and delays attributable.',
    approver: engineering,
    parameters: { milestoneWeightsTotal: { label: 'Milestone weights must total 100', type: 'bool' }, delayGraceDays: { label: 'Grace before a milestone counts as delayed (days)', type: 'int', min: 0, max: 60 } } },
  { id: 'TW-10', title: 'Measurement book',
    rule: 'The site engineer records measurements against contract items (date, location, quantity). The contractor acknowledges them where required. A works certifier who did not record them check-measures and certifies (possibly a smaller quantity) or rejects them, with a current authority instrument covering the value. The certified quantity of an item never exceeds its contract quantity including approved amendments.',
    rationale: 'Payment follows only measured, independently checked work within the contracted quantities.',
    approver: engineering,
    parameters: { contractorAcknowledges: { label: 'Contractor acknowledges before check-measurement', type: 'bool' }, checkMeasureAboveMinor: { label: 'Check-measure every entry above (rupees; 0 = all)', type: 'int', min: 0, max: 1_00_00_000 } } },
  { id: 'TW-11', title: 'Running bills, retention and payment',
    rule: 'The accountant records a running bill from all certified measurements not yet billed (each measurement on one bill only), with a retention share held back. A different finance approver with a current authority instrument approves it, and the accountant releases the payment through the payment adapter (simulated here, idempotent by bill). Retention is released by a final bill after the defect liability period.',
    rationale: 'Bills tied to certified measurements, independent approval and retention are the standard protections for works payments.',
    approver: finance,
    parameters: { retentionPercent: { label: 'Retention (% of each running bill)', type: 'int', min: 0, max: 20 }, billIndependentApproval: { label: 'Independent approval of bills', type: 'bool' } } },
  { id: 'TW-12', title: 'Completion, defect liability and oversight',
    rule: 'A works certifier issues the completion certificate only when every milestone is certified and no measurement is awaiting check. The defect liability period runs from completion; the contract closes after it, with retention released. Ministry readers with state or jurisdiction oversight see, read only, tenders and contracts of temples in their scope: status, values, bids received, signers, variations, delays and payments; vendor names where allowed, never bid quotes before opening or personal details.',
    rationale: 'Completion must reflect the record; oversight needs volumes and exceptions, which award transparency allows.',
    approver: commissioner,
    parameters: { dlpDays: { label: 'Defect liability period (days)', type: 'int', min: 0, max: 1825 }, ministryShowsVendors: { label: 'Ministry sees vendor names of awards', type: 'bool' } } },
];
export const tenderRuleIds = tenderRules.map(r => r.id);
export const tendersPending = tenderRules.map(r => ({ id: r.id, rule: r.rule }));

export function validateTenderParameters(ruleId: string, raw: Record<string, unknown>): { parameters: Record<string, string | number | boolean | string[]> } | { error: string; field?: string } {
  const rule = tenderRules.find(r => r.id === ruleId);
  if (!rule) return { error: 'invalid_rule' };
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [key, spec] of Object.entries(rule.parameters) as [keyof TenderSettings, Spec][]) {
    const v = raw[key];
    const money = moneyKeys.has(key);
    if (v === undefined || v === '') { out[key] = money ? (tenderDefaults[key] as number) / 100 : tenderDefaults[key] as never; continue; }
    if (spec.type === 'int') {
      const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,10}$/.test(v.trim()) ? Number(v.trim()) : NaN;
      if (!Number.isInteger(n) || n < spec.min || n > spec.max) return { error: 'invalid_parameters', field: key };
      out[key] = n;
    } else if (spec.type === 'bool') {
      if (v !== true && v !== false && v !== 'true' && v !== 'false') return { error: 'invalid_parameters', field: key };
      out[key] = v === true || v === 'true';
    } else {
      if (typeof v !== 'string' || !spec.options.some(([k]) => k === v)) return { error: 'invalid_parameters', field: key };
      out[key] = v;
    }
  }
  if (ruleId === 'TW-1' && (out.longBidDays as number) < (out.minBidDays as number)) return { error: 'invalid_parameters', field: 'longBidDays' };
  return { parameters: out };
}

type ApprovedVersion = { rule: string; version: number; status: string; parameters?: Record<string, unknown>; synthetic?: boolean; decision?: { orderReference: string; orderDate: string; authority: string } };
export function tenderSettings(approved: ApprovedVersion[], production: boolean) {
  const settings = { ...tenderDefaults } as Record<string, unknown>;
  const sources: Record<string, RuleSource> = {};
  const missing: string[] = [];
  for (const rule of tenderRules) {
    const v = approved.filter(x => x.rule === rule.id && x.status === 'approved').sort((a, b) => b.version - a.version)[0];
    const usable = v && (departmental(v) || !production);
    if (!v || !departmental(v)) missing.push(rule.id);
    if (usable) {
      const checked = validateTenderParameters(rule.id, (v.parameters ?? {}) as Record<string, unknown>);
      if ('parameters' in checked) for (const [k, val] of Object.entries(checked.parameters)) settings[k] = moneyKeys.has(k as keyof TenderSettings) ? (val as number) * 100 : val;
      sources[rule.id] = { state: departmental(v) ? 'approved' : 'approved-synthetic-fixture', version: v.version, ...(v.decision ? { orderReference: v.decision.orderReference, orderDate: v.decision.orderDate, authority: v.decision.authority } : {}) };
    } else sources[rule.id] = { state: 'demo-default' };
  }
  return { settings: settings as TenderSettings, sources, missing, productionReady: missing.length === 0, policy: { version: tendersPolicyVersion,
    source: missing.length === 0 ? 'approved' as const : Object.values(sources).some(s => s.state !== 'demo-default') ? 'mixed' as const : 'demo-default' as const } };
}
// Current settings in the rule-form units (money in rupees), for the proposal form.
export const tenderFormDefaults = Object.fromEntries(Object.entries(tenderDefaults).map(([k, v]) => [k, moneyKeys.has(k as keyof TenderSettings) ? (v as number) / 100 : v]));

// Role permissions (Identity & Access catalogue in src/roles.ts; no new roles and no new permissions). The tender roles were already in the
// catalogue from the role blueprint (procurement-officer, evaluation-panel-member and procurement-sanctioner, with tender.evaluate and tender.award
// bound to one case: here the tender's code); the works and finance roles are those of Modules 8 and 12. This mapping is an engineering proposal
// listed for confirmation with TW-1 … TW-12.
export const tendersPolicy = {
  version: tendersPolicyVersion, timeZone: 'Asia/Kolkata',
  permissions: {
    // Procurement officer: vendors, tender drafts, bills of quantities, corrigenda, contract drafts, amendments, milestones.
    draft: 'tender.draft',
    // Procurement officer: route for sanction, publish, record and withdraw bids, record the opening, cancel.
    route: 'tender.route',
    // Appointed administrator: sanction of the estimate before publication, vendor verification and debarment (authority instrument with a limit).
    sanction: 'purchase.request.approve',
    // Evaluation panel member bound to the tender (case = tender code): conflict declaration, technical evaluation, finalising the report.
    evaluate: 'tender.evaluate',
    // Procurement sanctioner bound to the tender: award signatures, contract execution, amendment approval (authority instrument with a limit).
    award: 'tender.award',
    // Site engineer (maintenance supervisor): milestone progress and measurement book entries.
    engineer: 'work.order.assign',
    // Contractor's staff (works-contractor bound to the tender code, linked to the vendor): acknowledge measurements, claim milestones and completion.
    contractor: 'work.order.submit',
    // Works certifier: check-measurement, milestone certification, completion certificate (authority instrument with a limit).
    certify: 'work.order.certify',
    // Accountant and finance approver: running and final bills, approval and simulated payment release.
    billRecord: 'contract.invoice.record', billApprove: 'contract.payment.approve', billRelease: 'contract.payment.release',
    // Readers of the temple's tender and works board (approval powers read as "could decide someone else's record").
    read: ['procurement.review', 'tender.draft', 'tender.route', 'purchase.request.approve', 'temple.operations.read', 'work.order.assign', 'work.order.certify', 'contract.invoice.record', 'contract.payment.approve', 'contract.payment.release'],
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read'],
  },
} as const;

export type { RuleSource };
