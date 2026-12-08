// Governance, government cases and court orders (module 13) policy: the departmental rules GV-1 … GV-12 as configurable, versioned policy.
//
// Each rule has a PROPOSED value (the engineering default below), a rationale and the approver the department must name. None of these
// values is approved: no departmental order for module 13 is on record, and the product and roles blueprints are not in the repository. The
// approval mechanism is the Ministry pilot-rule path (src/pilot-rules.ts, family GV): a Ministry operator proposes a version with its
// parameters, a different reviewer recommends, and a third person with a current authority instrument records the DEPARTMENT's decision
// (order reference, date, issuing authority). This system never decides on the department's behalf.
//
// Which value applies (governanceSettings below):
//   - an approved version recorded from a departmental order                → that version's parameters ("approved");
//   - an approved version recorded by synthetic accounts in local development → its parameters, labelled "approved-synthetic-fixture";
//   - otherwise the engineering default, labelled "demo-default" (development only).
// Production gate: in production every governance write is refused (`governance_rules_pending`) and the module cannot be activated until every
// rule has a non-synthetic approved version for the temple's district. Demo defaults are never production policy, and nothing here is a legal
// position on the Karnataka Hindu Religious Institutions and Charitable Endowments Act or on any court order.
export const governancePolicyVersion = 'governance-gv-v1';

// Fixed vocabularies (the rules choose subsets).
export const caseKindLabels: [string, string][] = [
  ['court-order-compliance', 'Court order compliance'], ['management-dispute', 'Management dispute or complaint about the temple administration'],
  ['committee-constitution', 'Constitution of the managing committee'], ['administrator-appointment', 'Appointment of an administrator'],
  ['resolution-sanction', 'Sanction of a committee resolution'], ['audit-objection', 'Audit objection not settled by the temple'],
  ['inspection-follow-up', 'Follow-up of an inspection finding'], ['petition', 'Petition or representation'],
];
export const resolutionKindLabels: [string, string][] = [
  ['routine', 'Routine administration'], ['budget', 'Annual budget or revised estimate'], ['property-alienation', 'Sale, exchange or long lease of temple property'],
  ['lease-over-limit', 'Lease above the temple\'s own limit'], ['major-works', 'Major works or construction'], ['staff', 'Staff appointment or pay'], ['other', 'Other'],
];
export const committeeKindLabels: [string, string][] = [['management-committee', 'Managing committee'], ['trust-board', 'Board of trustees']];
export const seatLabels: [string, string][] = [['chair', 'Chairperson'], ['member', 'Member'], ['trustee', 'Trustee']];
export const outcomeLabels: [string, string][] = [['approve', 'Approve'], ['reject', 'Reject'], ['direct', 'Issue directions'], ['no-action', 'Close without action']];
export const courtKindLabels: [string, string][] = [['interim', 'Interim order'], ['final', 'Final order or judgment']];
export const courtStatusLabels: [string, string][] = [['in-force', 'In force'], ['stayed', 'Stayed by a later order'], ['modified', 'Modified by a later order'], ['vacated', 'Vacated or set aside'], ['disposed', 'Disposed (complied and closed)']];
export const severityLabels: [string, string][] = [['serious', 'Serious'], ['moderate', 'Moderate'], ['minor', 'Minor']];
export const findingCategoryLabels: [string, string][] = [
  ['cash-and-bank', 'Cash and bank'], ['receipts', 'Receipts and collections'], ['expenditure', 'Expenditure and vouchers'], ['assets', 'Assets and valuables'],
  ['procurement', 'Procurement and stores'], ['leases', 'Property and leases'], ['rituals', 'Rituals and services'], ['facilities', 'Facilities, cleanliness and safety'], ['records', 'Registers and records'], ['other', 'Other'],
];
export const recommendationLabels: [string, string][] = [['open-case', 'Open a government case'], ['direct-temple', 'Direct the temple to act (findings carry the deadlines)'], ['no-action', 'No further action']];
export const linkKindLabels: [string, string][] = [['property', 'Temple property (estate register number)'], ['lease', 'Lease (lease number)'], ['asset', 'Asset (asset register number)'], ['case', 'Government case (case number)'], ['committee', 'Managing committee (committee number)']];
export const notifyEventLabels: [string, string][] = [
  ['case_routed', 'Case routed for review (to the reviewer)'], ['case_reviewed', 'Case reviewed, decision due (to the deciding officers)'], ['advice_due', 'Parishat advice requested (to the members)'],
  ['order_issued', 'Order issued on a case (to the temple\'s executive officer)'], ['direction_due', 'Direction approaching its deadline (to whoever must comply)'],
  ['direction_overdue', 'Direction overdue, escalated (level 1 the docket officers, level 2 the state officers)'], ['compliance_reported', 'Compliance reported, verification due (to the docket officers)'],
  ['resolution_vote', 'Resolution open for voting (to the members)'], ['resolution_sign', 'Resolution passed, signature due (to the signers)'], ['term_ending', 'Committee term ending (to the executive officer and the docket officers)'],
  ['shift_published', 'Shift published or cancelled (to the assigned workers who have accounts)'], ['delegation_decided', 'Delegation approved, rejected or revoked (to the delegate and the delegator)'], ['payroll_due', 'Payroll period proposed, approval due (to the approving office)'],
  ['meeting_scheduled', 'Committee meeting scheduled (to the members)'], ['followup_due', 'Meeting follow-up action due or overdue (to its owner)'],
  ['finding_due', 'Inspection or audit finding to answer (to the executive officer)'], ['finding_overdue', 'Finding overdue (to the docket officers or the inspector)'],
];
export const channelLabels: [string, string][] = [['in-app', 'In-app inbox'], ['sms', 'SMS (through the delivery adapter)']];

// The effective settings (one value per parameter); the GV rules below each own a subset of these keys.
export type GovernanceSettings = {
  caseKinds: string[];                                                                                              // GV-1
  reviewDays: number; reviewerDiffersFromDrafter: boolean;                                                         // GV-2
  decisionDays: number; deciderDiffersFromReviewer: boolean; adviceKinds: string[];                                // GV-3
  adviceQuorum: number; adviceMajorityPercent: number; adviceDays: number; departureNeedsReason: boolean;            // GV-4
  defaultComplianceDays: number; stayPausesDeadlines: boolean; complianceVerification: boolean;                       // GV-5
  reminderDaysBefore: number; escalateAfterDays: number;                                                          // GV-6
  maxTermMonths: number; termNoticeDays: number; maxMembers: number; administratorOnExpiry: boolean;                  // GV-7
  quorumPercent: number; passPercent: number; recusalOnConflict: boolean; sanctionKinds: string[]; votingDays: number; // GV-8
  inspectionIntervalDays: number; findingResponseDays: number;                                                    // GV-9
  auditResponseDays: number; auditCloserDiffersFromRecorder: boolean; escalateAuditAfterDays: number;                  // GV-10
  templeSeesCaseNotes: boolean; ministryShowsMemberNames: boolean;                                                // GV-11
  notifyEvents: string[]; channels: string[]; maxAttempts: number; backoffSeconds: number;                          // GV-12
  maxDelegationDays: number; delegationNeedsApproval: boolean; allowCourtAppointment: boolean;                      // GV-13
  volunteerInductionRequired: boolean; inductionValidDays: number; workerCategories: string[];                      // GV-14
  maxShiftHours: number; minRestHours: number; correctionWindowDays: number; payrollFormat: string;                  // GV-15
  budgetCommitteeAboveLakh: number; budgetRevisionPercent: number; budgetApproverDiffersFromProposer: boolean;     // GV-16
};
type Spec = { label: string } & ({ type: 'int'; min: number; max: number } | { type: 'bool' } | { type: 'list'; options: [string, string][]; minItems: number });
export type GovernanceRule = { id: string; title: string; rule: string; rationale: string; approver: string; parameters: Partial<Record<keyof GovernanceSettings, Spec>> };

export const governanceDefaults: GovernanceSettings = {
  caseKinds: caseKindLabels.map(([k]) => k),
  reviewDays: 15, reviewerDiffersFromDrafter: true,
  decisionDays: 30, deciderDiffersFromReviewer: true, adviceKinds: ['committee-constitution', 'administrator-appointment', 'resolution-sanction'],
  adviceQuorum: 3, adviceMajorityPercent: 51, adviceDays: 14, departureNeedsReason: true,
  defaultComplianceDays: 30, stayPausesDeadlines: true, complianceVerification: true,
  reminderDaysBefore: 7, escalateAfterDays: 7,
  maxTermMonths: 36, termNoticeDays: 60, maxMembers: 15, administratorOnExpiry: true,
  quorumPercent: 50, passPercent: 51, recusalOnConflict: true, sanctionKinds: ['property-alienation', 'lease-over-limit', 'major-works'], votingDays: 7,
  inspectionIntervalDays: 180, findingResponseDays: 30,
  auditResponseDays: 30, auditCloserDiffersFromRecorder: true, escalateAuditAfterDays: 30,
  templeSeesCaseNotes: false, ministryShowsMemberNames: false,
  notifyEvents: notifyEventLabels.map(([k]) => k), channels: ['in-app', 'sms'], maxAttempts: 5, backoffSeconds: 60,
  maxDelegationDays: 90, delegationNeedsApproval: true, allowCourtAppointment: true,
  volunteerInductionRequired: true, inductionValidDays: 365, workerCategories: ['priest', 'staff', 'contractor', 'volunteer'],
  maxShiftHours: 12, minRestHours: 8, correctionWindowDays: 30, payrollFormat: 'demo-csv',
  budgetCommitteeAboveLakh: 5, budgetRevisionPercent: 10, budgetApproverDiffersFromProposer: true,
};
export const workerCategoryLabels: [string, string][] = [['priest', 'Priest'], ['staff', 'Temple staff'], ['contractor', 'Contract worker'], ['volunteer', 'Volunteer']];

const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
const secretary = 'Secretary to Government, Revenue (Muzrai) Department (or the officer the department names)';
export const governanceRules: GovernanceRule[] = [
  { id: 'GV-1', title: 'Case files and dockets',
    rule: 'Government cases about a temple are opened only in the listed kinds. Every case belongs to a docket; only officers whose Identity & Access assignment is bound to that docket draft, route, review, advise on or decide it. A case is numbered permanently per state and never deleted; a withdrawn case keeps its record.',
    rationale: 'Case-bound assignments keep each officer to the files they are assigned, and permanent numbers keep the record traceable for courts and audit.',
    approver: secretary, parameters: { caseKinds: { label: 'Case kinds in use', type: 'list', options: caseKindLabels, minItems: 1 } } },
  { id: 'GV-2', title: 'Routing and review',
    rule: 'The secretariat routes a drafted case to a reviewer bound to its docket and holding the temple\'s jurisdiction. The reviewer records findings and a recommendation within the review period. The reviewer may not be the person who drafted the case.',
    rationale: 'An independent examination before a decision is the department\'s usual file discipline.',
    approver: commissioner, parameters: { reviewDays: { label: 'Review period (days)', type: 'int', min: 1, max: 90 }, reviewerDiffersFromDrafter: { label: 'Reviewer differs from the drafter', type: 'bool' } } },
  { id: 'GV-3', title: 'Decision and orders',
    rule: 'A case is decided only by an officer bound to its docket with decision power and a current authority instrument, never the drafter (and, when set, never the reviewer). The decision issues a numbered order with its text and any directions with deadlines. Kinds listed here need the parishat\'s advice on record first.',
    rationale: 'Statutory decisions need a named competent authority; separation from the drafter and reviewer guards against a single person deciding a file they built.',
    approver: secretary, parameters: { decisionDays: { label: 'Decision period after review (days)', type: 'int', min: 1, max: 180 },
      deciderDiffersFromReviewer: { label: 'Decider differs from the reviewer', type: 'bool' }, adviceKinds: { label: 'Case kinds needing parishat advice', type: 'list', options: caseKindLabels, minItems: 0 } } },
  { id: 'GV-4', title: 'Parishat advice',
    rule: 'When a case needs the parishat\'s advice, members bound to the docket each vote once (for, against or abstain) within the advice period. Advice is recorded when the quorum of votes is reached; it is favourable when the share of "for" among for-and-against reaches the majority. A decision that departs from the advice must give its reasons.',
    rationale: 'The Act provides for advisory bodies at state and district level; votes and the quorum must be traceable.',
    approver: secretary, parameters: { adviceQuorum: { label: 'Quorum (votes)', type: 'int', min: 1, max: 25 }, adviceMajorityPercent: { label: 'Majority for favourable advice (%)', type: 'int', min: 50, max: 100 },
      adviceDays: { label: 'Advice period (days)', type: 'int', min: 1, max: 60 }, departureNeedsReason: { label: 'Departing from advice needs reasons', type: 'bool' } } },
  { id: 'GV-5', title: 'Court orders register',
    rule: 'Every court order concerning a temple is entered in the register with the court, the case number, the order date, the date received and its directions, each with an owner (temple or department) and a deadline. A later order that stays, modifies or vacates it is recorded against it; a stay pauses the deadlines of open directions. Compliance reported for a direction counts only once an officer bound to the order\'s docket verifies it.',
    rationale: 'Court-order traceability is a release criterion; deadlines missed through a lost order or an unrecorded stay expose the department to contempt.',
    approver: commissioner + ' with the Law Department', parameters: { defaultComplianceDays: { label: 'Default compliance period (days)', type: 'int', min: 1, max: 365 },
      stayPausesDeadlines: { label: 'A stay pauses open directions', type: 'bool' }, complianceVerification: { label: 'Compliance needs verification', type: 'bool' } } },
  { id: 'GV-6', title: 'Deadlines and escalation',
    rule: 'Whoever must comply is reminded the set number of days before a deadline. An open direction past its deadline escalates at once to the officers of its docket (level 1) and, after the set number of days, to the state officers (level 2).',
    rationale: 'Escalation turns a silent miss into an owned item before a court hearing.',
    approver: commissioner, parameters: { reminderDaysBefore: { label: 'Reminder before the deadline (days)', type: 'int', min: 0, max: 60 }, escalateAfterDays: { label: 'Level 2 after (days overdue)', type: 'int', min: 0, max: 180 } } },
  { id: 'GV-7', title: 'Managing committee terms',
    rule: 'A temple\'s managing committee or board of trustees is constituted only by a government order naming its members, its chairperson and its term (at most the set months). One committee is in force at a time; a new constitution supersedes the old. Notice goes out the set days before the term ends. When the term ends with no successor, the temple is shown as needing an administrator, appointed by a government order; an appointed administrator acts in place of the committee.',
    rationale: 'Committee term end and administrator appointment are the governance gaps named in the roles blueprint cross-check.',
    approver: secretary, parameters: { maxTermMonths: { label: 'Longest term (months)', type: 'int', min: 6, max: 60 }, termNoticeDays: { label: 'Notice before the term ends (days)', type: 'int', min: 7, max: 180 },
      maxMembers: { label: 'Most members', type: 'int', min: 3, max: 25 }, administratorOnExpiry: { label: 'Expiry without successor needs an administrator', type: 'bool' } } },
  { id: 'GV-8', title: 'Committee resolutions',
    rule: 'The executive officer places a resolution before the committee; members vote once each (for, against, abstain, or recused with a declared interest) within the voting period. It passes when the quorum of members took part and "for" reaches the pass share of for-and-against. A passed resolution takes effect when a signer (the chairperson or trustee bound to the committee, or the appointed administrator) other than the proposer signs it under a current authority instrument. Resolutions of the listed kinds also need the government\'s sanction through a case.',
    rationale: 'Voting, quorum, recusal and countersignature are what an auditor checks before accepting a committee decision.',
    approver: commissioner, parameters: { quorumPercent: { label: 'Quorum (% of members)', type: 'int', min: 1, max: 100 }, passPercent: { label: 'Pass share of for-and-against (%)', type: 'int', min: 50, max: 100 },
      recusalOnConflict: { label: 'Members with an interest must recuse', type: 'bool' }, sanctionKinds: { label: 'Kinds needing government sanction', type: 'list', options: resolutionKindLabels, minItems: 0 },
      votingDays: { label: 'Voting period (days)', type: 'int', min: 1, max: 30 } } },
  { id: 'GV-9', title: 'Inspections',
    rule: 'A departmental inspector inspects each temple of the jurisdiction at least once in the set interval, records the visit and its findings (category, severity) and the temple answers each finding within the response period. An inspector closes a finding after reading the answer, or returns it. The inspector may recommend a government case.',
    rationale: 'Regular inspection with answered findings is the department\'s primary oversight of temple administration.',
    approver: commissioner, parameters: { inspectionIntervalDays: { label: 'Inspect at least every (days)', type: 'int', min: 30, max: 730 }, findingResponseDays: { label: 'Temple answers within (days)', type: 'int', min: 1, max: 180 } } },
  { id: 'GV-10', title: 'Audit findings',
    rule: 'The temple\'s auditor, bound to an audit engagement, records audit objections with the amount involved and a response deadline. The temple answers each with the action taken. An auditor with closing power and a current authority instrument closes it, never the person who answered and, when set, never the auditor who raised it. Objections still open the set days after their deadline are escalated to the department, which may open a case.',
    rationale: 'Audit objections settled by the person who raised or answered them are not independent; unsettled objections must reach the department.',
    approver: commissioner + ' with the audit authority the department names', parameters: { auditResponseDays: { label: 'Temple answers within (days)', type: 'int', min: 1, max: 180 },
      auditCloserDiffersFromRecorder: { label: 'Closer differs from the auditor who raised it', type: 'bool' }, escalateAuditAfterDays: { label: 'Escalate after (days overdue)', type: 'int', min: 0, max: 365 } } },
  { id: 'GV-11', title: 'Visibility',
    rule: 'The temple sees the cases about it, the orders and directions issued to it, and its own committee, resolutions and findings; internal case notes (review findings, advice votes) are shown to the temple only when set. Ministry readers outside a docket see counts, statuses and deadlines for temples in their scope; members\' names only when set.',
    rationale: 'File notes are deliberative; temples need what they must act on.',
    approver: secretary, parameters: { templeSeesCaseNotes: { label: 'Temple sees internal case notes', type: 'bool' }, ministryShowsMemberNames: { label: 'Ministry readers see member names', type: 'bool' } } },
  { id: 'GV-12', title: 'Notifications',
    rule: 'Routing, review, advice requests, orders, deadlines, overdue escalations, compliance reports, votes, signatures, term endings and findings notify the people concerned, once per change and channel, with retries for SMS through the delivery adapter.',
    rationale: 'Deadlines are only met when people know about them.',
    approver: 'Executive officer of each temple; channels by the ' + commissioner, parameters: { notifyEvents: { label: 'Events that notify', type: 'list', options: notifyEventLabels, minItems: 0 },
      channels: { label: 'Channels', type: 'list', options: channelLabels, minItems: 1 }, maxAttempts: { label: 'SMS attempts', type: 'int', min: 1, max: 20 }, backoffSeconds: { label: 'First SMS retry after (seconds)', type: 'int', min: 5, max: 86400 } } },
  { id: 'GV-13', title: 'Organization and delegation',
    rule: 'The executive officer records the temple\'s units, positions and reporting lines. A delegation lets one named officer act for another for listed actions only: a subset of the delegator\'s own permissions, within the same temple, ending on a stated date no later than the delegator\'s own assignment, never delegated onward. It takes effect only after an independent officer with approval power accepts it against an authority instrument, and the delegator or the approver may revoke it at any time. A delegate appointed by a court or government order is recorded against that order.',
    rationale: 'Acting arrangements must be explicit, bounded and traceable to the instrument that allows them; an unbounded or self-approved delegation defeats the separation of duties.',
    approver: secretary, parameters: { maxDelegationDays: { label: 'Longest delegation (days)', type: 'int', min: 1, max: 365 }, delegationNeedsApproval: { label: 'Independent approval before a delegation takes effect', type: 'bool' },
      allowCourtAppointment: { label: 'Court or government appointments may be recorded without a delegator', type: 'bool' } } },
  { id: 'GV-14', title: 'Workforce and volunteers',
    rule: 'The temple records its priests, staff, contract workers and volunteers against the identity and qualification records that already exist. A volunteer may be rostered only after a recorded induction that is still valid.',
    rationale: 'Posts in a temple carry safety and conduct duties; induction makes the volunteers\' eligibility a recorded fact.',
    approver: commissioner, parameters: { volunteerInductionRequired: { label: 'Induction required before a volunteer is rostered', type: 'bool' }, inductionValidDays: { label: 'Induction valid for (days)', type: 'int', min: 30, max: 1825 },
      workerCategories: { label: 'Worker categories in use', type: 'list', options: workerCategoryLabels, minItems: 1 } } },
  { id: 'GV-15', title: 'Shifts, attendance and payroll export',
    rule: 'Shifts are scheduled, published and assigned to eligible workers with a limit on hours and a minimum rest between a worker\'s shifts. Attendance and absences are recorded against the shift; a correction keeps the original, states a reason and is allowed only within the correction window and before the period is exported. An approved period may be exported for payroll by a finance officer; the export carries totals and the source attendance records. No pay is calculated or paid by this system.',
    rationale: 'Payroll must be traceable to attendance that cannot be silently changed; rest and hour limits protect workers.',
    approver: commissioner, parameters: { maxShiftHours: { label: 'Longest shift (hours)', type: 'int', min: 1, max: 24 }, minRestHours: { label: 'Minimum rest between shifts (hours)', type: 'int', min: 0, max: 24 },
      correctionWindowDays: { label: 'Attendance may be corrected for (days)', type: 'int', min: 0, max: 180 } } },
  { id: 'GV-16', title: 'Budgets',
    rule: 'The executive officer proposes the temple\'s budget for a period as line items. A budget above the stated amount is approved only after a passed and signed committee resolution of the kind "budget"; any budget needs an approver other than the proposer. A revision that changes the approved total by more than the stated percentage needs a fresh committee resolution; every revision needs approval again. Actual spending shown beside a budget is read from the temple\'s accounting and procurement records.',
    rationale: 'Spending limits and committee approval keep budget control with the body that answers for the temple. The thresholds are provisional until the department decides them.',
    approver: commissioner, parameters: { budgetCommitteeAboveLakh: { label: 'Committee resolution needed above (₹ lakh)', type: 'int', min: 0, max: 99999 }, budgetRevisionPercent: { label: 'Revision needing fresh approval above (%)', type: 'int', min: 0, max: 100 },
      budgetApproverDiffersFromProposer: { label: 'Approver differs from the proposer', type: 'bool' } } },
];
export const governanceRuleIds = governanceRules.map(r => r.id);
export const governancePending = governanceRules.map(r => ({ id: r.id, rule: r.rule }));

export function validateGovernanceParameters(ruleId: string, raw: Record<string, unknown>): { parameters: Record<string, string | number | boolean | string[]> } | { error: string; field?: string } {
  const rule = governanceRules.find(r => r.id === ruleId);
  if (!rule) return { error: 'invalid_rule' };
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [key, spec] of Object.entries(rule.parameters) as [keyof GovernanceSettings, Spec][]) {
    const v = raw[key], d = governanceDefaults[key];
    if (v === undefined || v === '') { out[key] = d as never; continue; }
    if (spec.type === 'int') {
      const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,6}$/.test(v.trim()) ? Number(v.trim()) : NaN;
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
  return { parameters: out };
}

export type RuleSource = { state: 'approved' | 'approved-synthetic-fixture' | 'demo-default'; version?: number; orderReference?: string; orderDate?: string; authority?: string };
type ApprovedVersion = { rule: string; version: number; status: string; parameters?: Record<string, unknown>; synthetic?: boolean; decision?: { orderReference: string; orderDate: string; authority: string } };
export const departmental = (v: ApprovedVersion) => v.status === 'approved' && !v.synthetic && !/^SYNTHETIC/i.test(v.decision?.orderReference ?? '');
export function governanceSettings(approved: ApprovedVersion[], production: boolean) {
  const settings = { ...governanceDefaults } as Record<string, unknown>;
  const sources: Record<string, RuleSource> = {};
  const missing: string[] = [];
  for (const rule of governanceRules) {
    const v = approved.filter(x => x.rule === rule.id && x.status === 'approved').sort((a, b) => b.version - a.version)[0];
    const usable = v && (departmental(v) || !production);
    if (!v || !departmental(v)) missing.push(rule.id);
    if (usable) {
      const checked = validateGovernanceParameters(rule.id, (v.parameters ?? {}) as Record<string, unknown>);
      if ('parameters' in checked) Object.assign(settings, checked.parameters);
      sources[rule.id] = { state: departmental(v) ? 'approved' : 'approved-synthetic-fixture', version: v.version, ...(v.decision ? { orderReference: v.decision.orderReference, orderDate: v.decision.orderDate, authority: v.decision.authority } : {}) };
    } else sources[rule.id] = { state: 'demo-default' };
  }
  return { settings: settings as GovernanceSettings, sources, missing, productionReady: missing.length === 0, policy: { version: governancePolicyVersion,
    source: missing.length === 0 ? 'approved' as const : Object.values(sources).some(s => s.state !== 'demo-default') ? 'mixed' as const : 'demo-default' as const } };
}

// Role permissions (Identity & Access catalogue in src/roles.ts; no new roles or permissions). The blueprint documents were not available; this
// mapping is an engineering proposal listed for confirmation with GV-1 … GV-12. Every case permission is case-bound in src/roles.ts: the
// officer's assignment must carry the record's docket as its case reference.
export const governancePolicy = {
  version: governancePolicyVersion, timeZone: 'Asia/Kolkata',
  permissions: {
    // Department secretariat: drafts cases, records court orders and their later orders, routes cases, reports compliance with directions
    // the department owns.
    draft: 'government.case.draft', route: 'government.case.route',
    // Reviewers (jurisdiction reviewer, deputy and assistant commissioners, commissioner, sanctioner) review cases and verify compliance.
    review: 'government.case.review',
    // Deciding officers (commissioner, deputy and assistant commissioners, sanctioner): authority action with a current instrument.
    decide: 'government.case.decide',
    // Parishat members (state and district) advise; committee members vote on resolutions (both governance.case.vote, case-bound).
    vote: 'governance.case.vote', sign: 'governance.case.sign', bodyRead: 'governance.case.read',
    // Temple side: the executive officer places resolutions (policy.propose) and answers directions and findings (temple operations).
    propose: 'policy.propose', comply: 'temple.operations.read',
    // Inspectors (Ministry, jurisdiction): record inspections and close inspection findings; recommend cases.
    inspect: 'inspection.record', recommend: 'inspection.recommend', inspectRead: 'inspection.read',
    // Temple auditors bound to an audit engagement: raise and close audit objections (closing is an authority action).
    auditRecord: 'audit.finding.record', auditClose: 'audit.finding.close',
    // Temple readers of the governance page.
    read: ['temple.operations.read', 'policy.propose', 'governance.case.read', 'audit.read', 'audit.finding.record'],
    // Ministry readers (oversight counts) in addition to the case officers.
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read', 'inspection.read', 'audit.read'],
    officer: ['government.case.draft', 'government.case.route', 'government.case.review', 'government.case.decide', 'governance.case.vote', 'governance.case.read'],
  },
};
export type GovernancePolicy = typeof governancePolicy;
