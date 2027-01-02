// Jewellery & Heritage (Module 15) policy: the departmental rules JH-1 … JH-10 as configurable, versioned policy.
//
// Each rule has a PROPOSED value (the engineering default below), a rationale and the approver the department must name. None of these
// values is approved: no departmental order on temple jewellery and heritage custody is on record in this project. The approval mechanism is
// the Ministry pilot-rule path (src/pilot-rules.ts, family JH): a Ministry operator proposes a version with its parameters, a different
// reviewer recommends, and a third person with a current authority instrument records the DEPARTMENT's decision (order reference, date and
// issuing authority). This system never decides on the department's behalf.
//
// Which value applies (heritageSettings below):
//   - an approved version recorded from a departmental order                  → that version's parameters ("approved");
//   - an approved version recorded by synthetic accounts in local development  → its parameters, labelled "approved-synthetic-fixture"
//     (used only to verify the mechanism locally; never production-eligible);
//   - otherwise the engineering default, labelled "demo-default" (development only).
// Production gate: in production every heritage write is refused (`heritage_rules_pending`) and the module cannot be activated until every
// rule has a non-synthetic approved version for the temple's district. Demo defaults are never production policy.
import { departmental } from './rituals-policy.ts';
import type { RuleSource } from './rituals-policy.ts';

export const heritagePolicyVersion = 'heritage-jh-v1';

// Fixed vocabularies (the rules choose subsets).
export const heritageKindLabels: [string, string][] = [['deity-ornament', 'Deity ornament (abharana)'], ['ritual-vessel', 'Ritual vessel or lamp'], ['crown-kavacha', 'Crown, kavacha or armour'],
  ['coin', 'Coin or medal'], ['artefact', 'Heritage artefact'], ['textile', 'Heritage textile'], ['idol-sculpture', 'Idol or heritage sculpture'],
  ['manuscript', 'Historical manuscript'], ['document', 'Historical document or record'], ['other', 'Other valuable']];
// Phase 9 (DD-131): which kinds and materials need a weight. Metals, gems and coins are weighed; manuscripts, documents, textiles, stone and wood are described and measured instead.
export const weighedMaterials = ['gold', 'silver', 'gold-gem', 'silver-gem', 'bronze', 'copper', 'gem'];
export const unweighedKinds = ['manuscript', 'document', 'textile', 'idol-sculpture'];
export const needsWeight = (kind: string, material: string) => weighedMaterials.includes(material) && !unweighedKinds.includes(kind);
export const materialLabels: [string, string][] = [['gold', 'Gold'], ['silver', 'Silver'], ['gold-gem', 'Gold with gems'], ['silver-gem', 'Silver with gems'], ['bronze', 'Bronze or panchaloha'],
  ['copper', 'Copper or brass'], ['gem', 'Loose gems or pearls'], ['textile', 'Textile with zari'], ['stone', 'Stone'], ['wood', 'Wood'], ['palm-leaf', 'Palm leaf'], ['paper', 'Paper or parchment'], ['other', 'Other']];
export const intakeSourceLabels: [string, string][] = [['gift', 'Gift by a devotee (with gift deed or receipt reference)'], ['inventory', 'Existing temple inventory (legacy register entry)'],
  ['transfer-in', 'Transferred from another institution under an order']];
export const conditionLabels: [string, string][] = [['good', 'Good'], ['fair', 'Fair (normal wear)'], ['worn', 'Worn (needs attention)'], ['damaged', 'Damaged']];
export const conditionRank: Record<string, number> = { good: 0, fair: 1, worn: 2, damaged: 3 };
export const incidentKindLabels: [string, string][] = [['loss', 'Loss (cannot be found)'], ['theft', 'Theft or suspected theft'], ['damage', 'Damage']];
export const notifyEventLabels: [string, string][] = [['issue_requested', 'Ritual issue requested (to authorisers)'], ['issue_authorised', 'Issue authorised (to the custodian and the recipient)'],
  ['return_overdue', 'Return overdue (to the custodian and authorisers)'], ['discrepancy_raised', 'Discrepancy raised (to its owner)'], ['discrepancy_escalated', 'Discrepancy escalated (to approvers)'],
  ['incident_reported', 'Loss or damage reported (to custodians and approvers)'], ['coverage_proposed', 'Insurance cover proposed (to approvers)'], ['coverage_expiring', 'Insurance renewal due (to accountants)'], ['revaluation_pending', 'Revaluation awaiting approval (to approvers)']];

export const noticeRecipientLabels: [string, string][] = [['police', 'Police station (theft and loss)'], ['insurer', 'Insurer (items under cover)'], ['ministry', 'Ministry (above the escalation value, and every write-off)']];

export type HeritageSettings = {
  intakeKinds: string[]; weightRequired: boolean; evidenceRefRequired: boolean;                                                      // JH-1
  revaluationIntervalMonths: number; revaluationApprovalPercent: number; revaluationAlwaysApproved: boolean;                         // JH-2
  issueAuthorisation: boolean; maxIssueHours: number; issueValueLimitRupees: number;                                                // JH-3
  weightTolerancePermille: number; overdueGraceHours: number; conditionCheckOnReturn: boolean;                                       // JH-4
  inspectionIntervalDays: number; inspectionCountersign: boolean; inspectorMayHoldItems: boolean;                                    // JH-5
  discrepancyResponseDays: number; discrepancyEscalationDays: number; ministryEscalationRupees: number;                              // JH-6
  insureAboveRupees: number; renewalNoticeDays: number; coverageApproval: boolean; underInsuranceAlert: boolean;                     // JH-7
  incidentKinds: string[]; policeReferenceForTheft: boolean; reportWithinHours: number; writeOffApproval: boolean;                    // JH-8
  ministryShowsValues: boolean; ministryShowsDescriptions: boolean;                                                                  // JH-9
  notifyEvents: string[];                                                                                                            // JH-10
  // Pre-GCP batch 7 (src/heritage-records.ts): appraisal attachments and staged imports (JH-11), write-off postings and external notices
  // (JH-12), archives (JH-13).
  appraisalAboveRupees: number; appraisalMaxAgeDays: number; importMaxRows: number; importReviewIndependent: boolean;                // JH-11
  postWriteOffs: boolean; noticeRecipients: string[]; noticeMaxAttempts: number;                                                     // JH-12
  archiveAfterDays: number; archiveRetentionYears: number;                                                                           // JH-13
  // Red Team Phase 9 (DD-139): disposal, sale, melting or permanent removal stay disabled until the department's order is recorded.
  disposalEnabled: boolean;                                                                                                          // JH-14
};
type Spec = { label: string } & ({ type: 'int'; min: number; max: number } | { type: 'bool' } | { type: 'list'; options: [string, string][]; minItems: number });
export type HeritageRule = { id: string; title: string; rule: string; rationale: string; approver: string; parameters: Partial<Record<keyof HeritageSettings, Spec>> };

export const heritageDefaults: HeritageSettings = {
  intakeKinds: heritageKindLabels.map(([k]) => k), weightRequired: true, evidenceRefRequired: true,
  revaluationIntervalMonths: 36, revaluationApprovalPercent: 10, revaluationAlwaysApproved: false,
  issueAuthorisation: true, maxIssueHours: 48, issueValueLimitRupees: 2500000,
  weightTolerancePermille: 5, overdueGraceHours: 2, conditionCheckOnReturn: true,
  inspectionIntervalDays: 90, inspectionCountersign: true, inspectorMayHoldItems: false,
  discrepancyResponseDays: 7, discrepancyEscalationDays: 7, ministryEscalationRupees: 100000,
  insureAboveRupees: 100000, renewalNoticeDays: 30, coverageApproval: true, underInsuranceAlert: true,
  incidentKinds: incidentKindLabels.map(([k]) => k), policeReferenceForTheft: true, reportWithinHours: 24, writeOffApproval: true,
  ministryShowsValues: true, ministryShowsDescriptions: false,
  notifyEvents: notifyEventLabels.map(([k]) => k),
  appraisalAboveRupees: 500000, appraisalMaxAgeDays: 30, importMaxRows: 200, importReviewIndependent: true,
  postWriteOffs: true, noticeRecipients: noticeRecipientLabels.map(([k]) => k), noticeMaxAttempts: 3,
  archiveAfterDays: 90, archiveRetentionYears: 30,
  disposalEnabled: false,
};

const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
const withFinance = commissioner + ', with the department\'s finance and audit wing';
export const heritageRules: HeritageRule[] = [
  { id: 'JH-1', title: 'Intake into the jewellery and heritage register',
    rule: 'Every jewellery and heritage item enters the temple\'s valuables register with a permanent register number: hundi finds at finalization (Fund Collection), and gifts, existing inventory or transfers from another institution through an intake recorded by an asset custodian with the source reference, kind, material, quantity, weight (where the rule requires it) and an evidence reference (photo or register page). A different asset custodian takes the item into custody before anything else can happen to it.',
    rationale: 'One register with permanent numbers and two people at intake is the base of every later custody, valuation and audit check.',
    approver: commissioner,
    parameters: { intakeKinds: { label: 'Kinds of items registered', type: 'list', options: heritageKindLabels, minItems: 1 }, weightRequired: { label: 'Weight required at intake', type: 'bool' },
      evidenceRefRequired: { label: 'Evidence reference (photo or register page) required', type: 'bool' } } },
  { id: 'JH-2', title: 'Valuation and revaluation',
    rule: 'An asset valuer who neither holds nor recorded the item records each valuation with its basis. Every valuation is kept in the item\'s valuation history. An item is due for revaluation after a set number of months; a revaluation that changes the recorded value by more than a set percentage (or every revaluation, where the rule says so) applies only after a different person with adjustment approval power and a current authority instrument approves it.',
    rationale: 'Values drive insurance, escalation and write-off decisions; an independent, approved revaluation history prevents quiet changes.',
    approver: withFinance,
    parameters: { revaluationIntervalMonths: { label: 'Revalue every (months)', type: 'int', min: 6, max: 120 }, revaluationApprovalPercent: { label: 'Approval needed when the value changes by more than (%)', type: 'int', min: 0, max: 100 },
      revaluationAlwaysApproved: { label: 'Every revaluation needs approval', type: 'bool' } } },
  { id: 'JH-3', title: 'Authorised ritual issue',
    rule: 'An item leaves custody for a ritual only on an issue request (purpose, occasion, named priest who holds a current ritual assignment at the temple, return by) authorised by a person with policy approval power and a current authority instrument who is neither the requester, the custodian nor the recipient. An issue may not last longer than a set number of hours; items above a set value need the authoriser\'s instrument to cover that value.',
    rationale: 'Ornaments are most at risk when they leave the strongroom; an independent authorisation for a named person and a fixed return time limits that risk.',
    approver: commissioner,
    parameters: { issueAuthorisation: { label: 'Independent authorisation required', type: 'bool' }, maxIssueHours: { label: 'Longest issue (hours)', type: 'int', min: 1, max: 240 },
      issueValueLimitRupees: { label: 'Issue value checked against the authoriser\'s limit above (₹)', type: 'int', min: 0, max: 100000000 } } },
  { id: 'JH-4', title: 'Handover and return checks',
    rule: 'The custodian hands the item over and the named recipient acknowledges it (two signatures). On return the recipient hands it back and the custodian receives it, recording the weight and condition. A weight outside the tolerance or a worse condition raises a discrepancy at once. A return not received by the due time plus a grace period is flagged overdue and notified.',
    rationale: 'Two signatures at each transition and a weight and condition check on return make substitution or damage visible immediately.',
    approver: commissioner,
    parameters: { weightTolerancePermille: { label: 'Weight tolerance (parts per thousand)', type: 'int', min: 0, max: 50 }, overdueGraceHours: { label: 'Overdue after the due time plus (hours)', type: 'int', min: 0, max: 48 },
      conditionCheckOnReturn: { label: 'Condition recorded on every return', type: 'bool' } } },
  { id: 'JH-5', title: 'Periodic inventory and condition inspection',
    rule: 'Every item in custody is physically inspected at least once per interval. An inspection lists the items in scope with their expected location, weight and condition; the inspector records each one as present, missing or out on issue, with the weight and condition found. The inspector may not hold any item in scope unless the rule allows it. A submitted inspection is countersigned by a different person with policy approval power where the rule requires it.',
    rationale: 'Regular, independent inspections are how a register stays true to the strongroom.',
    approver: withFinance,
    parameters: { inspectionIntervalDays: { label: 'Inspect every (days)', type: 'int', min: 7, max: 730 }, inspectionCountersign: { label: 'Countersignature required', type: 'bool' },
      inspectorMayHoldItems: { label: 'Inspector may hold items in scope', type: 'bool' } } },
  { id: 'JH-6', title: 'Discrepancy follow-up',
    rule: 'Each discrepancy (missing item, weight outside tolerance, worse condition, wrong location, mismatch on return) has the item\'s custodian as owner and a response due date. The owner records an explanation and action; a person with adjustment approval power who is neither the owner nor the responder closes it or sends it back. A discrepancy without a response by the due date escalates to approvers, and to the Ministry after a further interval or at once when the item\'s value reaches the Ministry threshold; a missing item also raises the shared valuables alert.',
    rationale: 'A discrepancy that nobody owns is the usual way losses go unreported.',
    approver: withFinance,
    parameters: { discrepancyResponseDays: { label: 'Response due within (days)', type: 'int', min: 1, max: 60 }, discrepancyEscalationDays: { label: 'Ministry escalation after a further (days)', type: 'int', min: 1, max: 60 },
      ministryEscalationRupees: { label: 'Ministry at once for items valued at or above (₹)', type: 'int', min: 0, max: 100000000 } } },
  { id: 'JH-7', title: 'Insurance coverage and renewal',
    rule: 'Items valued above a set amount are covered by an insurance policy recorded against them (insurer, period, sum insured, items). An accountant proposes cover or its renewal; a different person with adjustment approval power approves it; the policy is then bound with the insurer (simulated in this build). Renewal is due a set number of days before the end; expired cover and uninsured items above the amount are flagged; cover whose sum insured is below the recorded value of its items is flagged as under-insured.',
    rationale: 'Cover that lapses or falls behind revaluations is discovered only after a loss unless the register tracks it.',
    approver: withFinance,
    parameters: { insureAboveRupees: { label: 'Insure items valued above (₹)', type: 'int', min: 0, max: 100000000 }, renewalNoticeDays: { label: 'Renewal due (days before the end)', type: 'int', min: 7, max: 120 },
      coverageApproval: { label: 'Independent approval of cover', type: 'bool' }, underInsuranceAlert: { label: 'Flag under-insurance', type: 'bool' } } },
  { id: 'JH-8', title: 'Loss and damage incidents',
    rule: 'Any custodian, priest or inspector reports a loss, theft or damage within a set number of hours, with the police complaint reference for a theft where the rule requires it. A lost or stolen item leaves the usable register at once (no issue, transfer or disposal); a damaged item cannot be issued until the incident closes. The incident runs through investigation, insurance claim (simulated insurer), recovery or repair, to closure: a person with adjustment approval power who neither reported it nor holds the item closes it, and a write-off needs that approval, with the approver\'s authority instrument covering the item\'s value where the rule says so.',
    rationale: 'A clear incident record from report to recovery or write-off is what auditors and courts ask for after a loss.',
    approver: commissioner + ', with the police for theft',
    parameters: { incidentKinds: { label: 'Incident kinds', type: 'list', options: incidentKindLabels, minItems: 2 }, policeReferenceForTheft: { label: 'Police complaint reference required for theft', type: 'bool' },
      reportWithinHours: { label: 'Report within (hours of discovery)', type: 'int', min: 1, max: 168 }, writeOffApproval: { label: 'Write-off is checked against the approver\'s authority limit for the item\'s value', type: 'bool' } } },
  { id: 'JH-9', title: 'Ministry oversight',
    rule: 'Ministry readers with state or jurisdiction oversight see, read only and for temples in their scope, register counts, total recorded value (where allowed), items out on issue and overdue, inspections due, open and escalated discrepancies, incidents by kind and stage, and insurance status. Item descriptions, people\'s names and police references stay with the temple unless the rule allows descriptions.',
    rationale: 'Oversight needs volumes and exceptions; detailed descriptions of temple jewellery are a security risk outside the temple.',
    approver: commissioner, parameters: { ministryShowsValues: { label: 'Show recorded values', type: 'bool' }, ministryShowsDescriptions: { label: 'Show item descriptions', type: 'bool' } } },
  { id: 'JH-10', title: 'Notifications',
    rule: 'Issue requests and authorisations, overdue returns, discrepancies and escalations, incidents, renewals due and revaluations awaiting approval are notified in the in-app inbox to the people concerned, at most once per change.',
    rationale: 'People must learn of custody work and risks in time; deduplication avoids repeated messages on retries.',
    approver: 'Executive officer of each temple, within limits set by the ' + commissioner,
    parameters: { notifyEvents: { label: 'Events notified', type: 'list', options: notifyEventLabels, minItems: 0 } } },
  { id: 'JH-11', title: 'Appraisal attachments and staged inventory import',
    rule: 'A valuation above ₹5,00,000 needs the valuer\'s appraisal certificate attached (a photo or scan, kept privately for the temple) no older than 30 days. A legacy inventory register is imported in batches of up to 200 rows: an asset custodian stages the rows, every row is validated against JH-1, and a different custodian or valuer reviews the batch before the valid rows enter the register as existing inventory awaiting independent custody.',
    rationale: 'High values need documentary support, and a bulk import must be checked by a second person before it creates permanent register numbers.',
    approver: withFinance,
    parameters: { appraisalAboveRupees: { label: 'Appraisal attachment needed above (₹)', type: 'int', min: 0, max: 100000000 }, appraisalMaxAgeDays: { label: 'Appraisal attachment valid for (days)', type: 'int', min: 1, max: 365 },
      importMaxRows: { label: 'Rows per import batch', type: 'int', min: 1, max: 1000 }, importReviewIndependent: { label: 'A different person reviews an import', type: 'bool' } } },
  { id: 'JH-12', title: 'Write-off postings and external notices',
    rule: 'A write-off posts one balanced journal entry at the recorded value (heritage loss against the heritage items account), and a settled claim posts the recovery (insurance receivable against insurance recovery), each once. A theft or loss is notified to the police station, an item under cover to the insurer, and an incident above the escalation value or any write-off to the Ministry, through the notice channel, at most once each, retried up to 3 times. The account codes are demo codes until the chart of accounts is decided (FX-1).',
    rationale: 'Losses must reach the books and the authorities that act on them, once and traceably.',
    approver: withFinance,
    parameters: { postWriteOffs: { label: 'Post write-offs and recoveries to the journal', type: 'bool' }, noticeRecipients: { label: 'Notice recipients', type: 'list', options: noticeRecipientLabels, minItems: 0 },
      noticeMaxAttempts: { label: 'Delivery attempts per notice', type: 'int', min: 1, max: 10 } } },
  { id: 'JH-13', title: 'Heritage archive',
    rule: 'Closed incidents, countersigned inspections, returned issues and written-off or disposed items older than 90 days are sealed into the heritage archive by an asset custodian: a numbered bundle with a SHA-256 of every record and of the bundle, chained to the previous bundle. Any later change to an archived record is detected on verification. Archives are kept 30 years.',
    rationale: 'Heritage custody records are evidence for decades; a sealed, chained archive shows they were not altered after closure.',
    approver: commissioner + ', with the records officer',
    parameters: { archiveAfterDays: { label: 'Archive closed records after (days)', type: 'int', min: 0, max: 3650 }, archiveRetentionYears: { label: 'Keep archives for (years)', type: 'int', min: 1, max: 100 } } },
  { id: 'JH-14', title: 'Disposal, sale, melting or permanent removal',
    rule: 'No jewellery or heritage item is sold, melted, auctioned, handed to another body or otherwise permanently removed unless the department has ordered it for this temple. Until an approved version of this rule switches disposal on, every disposal request is refused and a damage incident cannot be written off. Written-off, lost or disposed items stay in the register with their whole history.',
    rationale: 'Sacred and precious assets are not the temple\'s to dispose of freely; the pilot never invents a disposal policy.',
    approver: withFinance,
    parameters: { disposalEnabled: { label: 'Disposal is permitted by departmental order', type: 'bool' } } },
];
export const heritageRuleIds = heritageRules.map(r => r.id);
export const heritagePending = heritageRules.map(r => ({ id: r.id, rule: r.rule }));

export function validateHeritageParameters(ruleId: string, raw: Record<string, unknown>): { parameters: Record<string, string | number | boolean | string[]> } | { error: string; field?: string } {
  const rule = heritageRules.find(r => r.id === ruleId);
  if (!rule) return { error: 'invalid_rule' };
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [key, spec] of Object.entries(rule.parameters) as [keyof HeritageSettings, Spec][]) {
    const v = raw[key], d = heritageDefaults[key];
    if (v === undefined || v === '') { out[key] = d as never; continue; }
    if (spec.type === 'int') {
      const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,9}$/.test(v.trim()) ? Number(v.trim()) : NaN;
      if (!Number.isInteger(n) || n < spec.min || n > spec.max) return { error: 'invalid_parameters', field: key };
      out[key] = n;
    } else if (spec.type === 'bool') {
      if (v !== true && v !== false && v !== 'true' && v !== 'false') return { error: 'invalid_parameters', field: key };
      out[key] = v === true || v === 'true';
    } else {
      const list = (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map(x => String(x).trim()).filter(Boolean);
      if (list.some(x => !spec.options.some(([k]) => k === x)) || new Set(list).size < spec.minItems) return { error: 'invalid_parameters', field: key };
      out[key] = [...new Set(list)];
    }
  }
  // Loss and theft are always reportable (a register cannot refuse to record a missing ornament).
  if (ruleId === 'JH-8' && !(['loss', 'theft'] as string[]).every(k => (out.incidentKinds as string[]).includes(k))) return { error: 'invalid_parameters', field: 'incidentKinds' };
  return { parameters: out };
}

type ApprovedVersion = { rule: string; version: number; status: string; parameters?: Record<string, unknown>; synthetic?: boolean; decision?: { orderReference: string; orderDate: string; authority: string } };
export function heritageSettings(approved: ApprovedVersion[], production: boolean) {
  const settings = { ...heritageDefaults } as Record<string, unknown>;
  const sources: Record<string, RuleSource> = {};
  const missing: string[] = [];
  for (const rule of heritageRules) {
    const v = approved.filter(x => x.rule === rule.id && x.status === 'approved').sort((a, b) => b.version - a.version)[0];
    const usable = v && (departmental(v) || !production);
    if (!v || !departmental(v)) missing.push(rule.id);
    if (usable) {
      const checked = validateHeritageParameters(rule.id, (v.parameters ?? {}) as Record<string, unknown>);
      if ('parameters' in checked) Object.assign(settings, checked.parameters);
      sources[rule.id] = { state: departmental(v) ? 'approved' : 'approved-synthetic-fixture', version: v.version, ...(v.decision ? { orderReference: v.decision.orderReference, orderDate: v.decision.orderDate, authority: v.decision.authority } : {}) };
    } else sources[rule.id] = { state: 'demo-default' };
  }
  return { settings: settings as HeritageSettings, sources, missing, productionReady: missing.length === 0, policy: { version: heritagePolicyVersion,
    source: missing.length === 0 ? 'approved' as const : Object.values(sources).some(s => s.state !== 'demo-default') ? 'mixed' as const : 'demo-default' as const } };
}

// Role permissions (Identity & Access catalogue in src/roles.ts; no new roles and no new permissions). The role blueprint documents are not
// in the repository; this mapping is an engineering proposal listed for confirmation with JH-1 … JH-10.
export const heritagePolicy = {
  version: heritagePolicyVersion, timeZone: 'Asia/Kolkata',
  permissions: {
    // Asset custodians: intake, custody, handover and receipt on return, discrepancy responses, recovery and repair records.
    custody: 'asset.custody.record',
    // Asset valuers: valuations and revaluations, and periodic inspections (never of items they hold).
    value: 'asset.valuation.record',
    inspect: ['asset.valuation.record', 'asset.custody.record'],
    // Finance approvers: revaluation approval, cover approval, discrepancy closure and incident closure or write-off (authority instrument, never the initiator).
    approve: 'adjustment.approve',
    // Appointed administrators: ritual issue authorisation and inspection countersignature (policy approval with a current authority instrument).
    authorise: 'policy.approve',
    // Ritual leads and executive officers request an issue for a ritual; priests (ritual workers and leads) receive and return it.
    requestIssue: ['ritual.schedule.propose', 'slot.configure'],
    recipient: 'ritual.fulfil',
    // Accountants propose and bind cover, and lodge claims with the (simulated) insurer.
    insure: 'finance.reconcile',
    // Who may report a loss or damage.
    report: ['asset.custody.record', 'asset.valuation.record', 'ritual.fulfil'],
    // Readers of the whole register.
    read: ['asset.read', 'asset.custody.record', 'asset.valuation.record', 'adjustment.approve', 'policy.approve', 'finance.reconcile', 'temple.operations.read', 'ritual.schedule.propose', 'audit.read'],
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read', 'finance.oversight.read'],
  },
} as const;

export type { RuleSource };
