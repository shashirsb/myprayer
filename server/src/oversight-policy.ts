// Government oversight (module 18) policy: the departmental rules OV-1 … OV-10 as configurable, versioned policy.
//
// Each rule has a PROPOSED value (the engineering default below), a rationale and the approver the department must name. None of these values is
// approved: no departmental order for module 18 is on record, and the product and roles blueprints are not in the repository. The approval mechanism
// is the Ministry pilot-rule path (src/pilot-rules.ts, family OV): a Ministry operator proposes a version with its parameters, a different reviewer
// recommends, and a third person with a current authority instrument records the DEPARTMENT's decision (order reference, date, issuing authority).
// This system never decides on the department's behalf.
//
// Which value applies (oversightSettings below):
//   - an approved version recorded from a departmental order                → that version's parameters ("approved");
//   - an approved version recorded by synthetic accounts in local development → its parameters, labelled "approved-synthetic-fixture";
//   - otherwise the engineering default, labelled "demo-default" (development only).
// Production gate: in production every oversight write is refused (`oversight_rules_pending`) and the module cannot be activated until every rule has
// a non-synthetic approved version for the temple's district. Demo defaults are never production policy.
export const oversightPolicyVersion = 'oversight-ov-v1';

// The red-flag signals. Each reads records that other modules already keep (nothing is copied or re-entered).
export const flagKindLabels: [string, string][] = [
  ['finding_overdue', 'Inspection or audit finding unanswered past its deadline (Staff & Governance)'],
  ['direction_overdue', 'Court-order or case direction not complied with by its deadline (Staff & Governance)'],
  ['inspection_stale', 'No departmental inspection recorded for a long time (Staff & Governance)'],
  ['committee_expired', 'Managing committee term ended and no committee or administrator is in force (Staff & Governance)'],
  ['grievance_overdue', 'Several devotee grievances unanswered past their response deadline (Devotee grievances)'],
  ['sanitation_action_overdue', 'Sanitation corrective action overdue (Cleanliness and sanitation)'],
  ['maintenance_overdue', 'Maintenance work order overdue (Asset register and maintenance)'],
  ['rent_overdue', 'Temple rent demand unpaid past its due date (Property and leases)'],
  // Pre-GCP batch 2 (M18-03): sources added after module 18.
  ['amenity_refund_overdue', 'Devotee refund for a cancelled amenity service not paid within the period (Pilgrim amenities)'],
  ['works_milestone_overdue', 'Works contract milestone not completed past its due day (Tenders, contracts and works)'],
  ['works_bill_unpaid', 'Approved contractor bill not paid within the period (Tenders, contracts and works)'],
  ['heritage_return_overdue', 'Temple valuable issued for a ritual not returned past its due time (Jewellery and heritage)'],
  ['heritage_discrepancy_overdue', 'Valuables discrepancy unanswered past its due day (Jewellery and heritage)'],
  ['heritage_cover_lapsed', 'Insurance cover of temple valuables ended with no cover in force (Jewellery and heritage)'],
];
export const flagStatusLabels: [string, string][] = [['open', 'Open'], ['responded', 'Responded, awaiting closure'], ['closed', 'Closed'], ['dismissed', 'Dismissed']];
export const levelLabels = ['Temple (executive officer)', 'District officers', 'State officers'];
export const exportKindLabels: [string, string][] = [['flags', 'Red flags'], ['remediations', 'Remediation steps'], ['evidence', 'Evidence chain events for flags']];
export const notifyEventLabels: [string, string][] = [
  ['flag_raised', 'Red flag raised (to the temple\'s executive officer)'], ['flag_escalated', 'Red flag escalated (to the officers of the new level and the executive officer)'],
  ['flag_responded', 'Temple response recorded (to the officers of the flag\'s level)'], ['flag_returned', 'Response returned (to the temple\'s executive officer)'],
  ['flag_closed', 'Red flag closed or dismissed (to the executive officer)'], ['remediation_set', 'Remediation step set (to the executive officer)'],
  ['remediation_overdue', 'Remediation step overdue (to the officers of the flag\'s level)'], ['visit_scheduled', 'Follow-up visit scheduled (to the inspector and the executive officer)'],
  ['visit_missed', 'Follow-up visit missed (to the officers of the flag\'s level)'], ['export_requested', 'Evidence export requested (to the approving officers)'], ['export_decided', 'Evidence export decided (to the requester)'],
];
export const channelLabels: [string, string][] = [['in-app', 'In-app inbox'], ['sms', 'SMS (through the delivery adapter)']];

export type OversightSettings = {
  flagKinds: string[]; findingOverdueDays: number; directionOverdueDays: number; inspectionStaleDays: number; committeeExpiredDays: number;
  grievanceOverdueCount: number; grievanceOverdueHours: number; sanitationActionOverdueDays: number; maintenanceOverdueDays: number; rentOverdueDays: number;   // OV-1
  amenityRefundOverdueDays: number; worksMilestoneOverdueDays: number; worksBillUnpaidDays: number; heritageReturnOverdueDays: number; heritageDiscrepancyOverdueDays: number; heritageCoverLapsedDays: number;                                                         // OV-1 (batch 2)
  highSeverityFactor: number; criticalIsHigh: boolean;                                                                                                       // OV-2
  respondDays: number; returnRespondDays: number;                                                                                                            // OV-3
  escalateToDistrictAfterDays: number; escalateToStateAfterDays: number; managerEscalation: boolean;                                                        // OV-4
  reflagCooldownDays: number; keepClearedFlagsOpen: boolean;                                                                                                // OV-5
  closerDiffersFromResponder: boolean; closeNeedsVerifiedRemediation: boolean; remediationDays: number; verifierDiffersFromCreator: boolean;                // OV-6
  visitMaxLeadDays: number; visitGraceDays: number; unsatisfactoryVisitEscalates: boolean;                                                                 // OV-7
  exportKinds: string[]; exportRowLimit: number; exportExpiryHours: number; exportMaxDownloads: number; exportShowActors: boolean;                         // OV-8
  dashboardWindowDays: number; drillDownLimit: number; templeSeesLevel: boolean;                                                                           // OV-9
  notifyEvents: string[]; channels: string[]; maxAttempts: number; backoffSeconds: number;                                                                 // OV-10
};
type Spec = { label: string } & ({ type: 'int'; min: number; max: number } | { type: 'bool' } | { type: 'list'; options: [string, string][]; minItems: number });
export type OversightRule = { id: string; title: string; rule: string; rationale: string; approver: string; parameters: Partial<Record<keyof OversightSettings, Spec>> };

export const oversightDefaults: OversightSettings = {
  flagKinds: flagKindLabels.map(([k]) => k), findingOverdueDays: 7, directionOverdueDays: 3, inspectionStaleDays: 180, committeeExpiredDays: 1,
  grievanceOverdueCount: 3, grievanceOverdueHours: 24, sanitationActionOverdueDays: 3, maintenanceOverdueDays: 7, rentOverdueDays: 30,
  amenityRefundOverdueDays: 7, worksMilestoneOverdueDays: 14, worksBillUnpaidDays: 30, heritageReturnOverdueDays: 1, heritageDiscrepancyOverdueDays: 7, heritageCoverLapsedDays: 1,
  highSeverityFactor: 3, criticalIsHigh: true,
  respondDays: 7, returnRespondDays: 3,
  escalateToDistrictAfterDays: 7, escalateToStateAfterDays: 7, managerEscalation: true,
  reflagCooldownDays: 14, keepClearedFlagsOpen: true,
  closerDiffersFromResponder: true, closeNeedsVerifiedRemediation: true, remediationDays: 14, verifierDiffersFromCreator: true,
  visitMaxLeadDays: 30, visitGraceDays: 3, unsatisfactoryVisitEscalates: true,
  exportKinds: exportKindLabels.map(([k]) => k), exportRowLimit: 500, exportExpiryHours: 48, exportMaxDownloads: 2, exportShowActors: false,
  dashboardWindowDays: 30, drillDownLimit: 100, templeSeesLevel: true,
  notifyEvents: notifyEventLabels.map(([k]) => k), channels: ['in-app', 'sms'], maxAttempts: 5, backoffSeconds: 60,
};

const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
const secretary = 'Secretary to Government, Revenue (Muzrai) Department (or the officer the department names)';
export const oversightRules: OversightRule[] = [
  { id: 'OV-1', title: 'Red-flag rules and thresholds',
    rule: 'The department watches each temple that has government oversight active for the listed signals, read from records the temple already keeps. A signal raises a red flag when its threshold is reached; thresholds are set here, never by temples. Each live signal on one subject is one flag (a repeated scan updates it rather than raising another).',
    rationale: 'Thresholds are policy choices that decide which temples are called out; they belong to the department, and the signals reuse existing records so nothing is entered twice.',
    approver: commissioner, parameters: {
      flagKinds: { label: 'Signals in use', type: 'list', options: flagKindLabels, minItems: 1 },
      findingOverdueDays: { label: 'Finding overdue by (days)', type: 'int', min: 1, max: 365 }, directionOverdueDays: { label: 'Direction overdue by (days)', type: 'int', min: 1, max: 365 },
      inspectionStaleDays: { label: 'No inspection for (days)', type: 'int', min: 30, max: 1095 }, committeeExpiredDays: { label: 'Committee term ended for (days)', type: 'int', min: 1, max: 365 },
      grievanceOverdueCount: { label: 'Overdue grievances that raise a flag (count)', type: 'int', min: 1, max: 500 }, grievanceOverdueHours: { label: 'Grievance overdue by (hours)', type: 'int', min: 1, max: 720 },
      sanitationActionOverdueDays: { label: 'Sanitation action overdue by (days)', type: 'int', min: 1, max: 365 }, maintenanceOverdueDays: { label: 'Work order overdue by (days)', type: 'int', min: 1, max: 365 },
      rentOverdueDays: { label: 'Rent unpaid past due by (days)', type: 'int', min: 1, max: 365 },
      amenityRefundOverdueDays: { label: 'Amenity refund unpaid for (days)', type: 'int', min: 1, max: 365 },
      worksMilestoneOverdueDays: { label: 'Works milestone overdue by (days)', type: 'int', min: 1, max: 365 },
      worksBillUnpaidDays: { label: 'Approved works bill unpaid for (days)', type: 'int', min: 1, max: 365 },
      heritageReturnOverdueDays: { label: 'Issued valuable not returned for (days past due)', type: 'int', min: 1, max: 60 },
      heritageDiscrepancyOverdueDays: { label: 'Valuables discrepancy unanswered for (days past due)', type: 'int', min: 1, max: 365 },
      heritageCoverLapsedDays: { label: 'Valuables insurance lapsed for (days)', type: 'int', min: 1, max: 365 } } },
  { id: 'OV-2', title: 'Flag severity',
    rule: 'A flag is high when the subject is overdue by at least the factor times the threshold, or (where set) when the subject is itself critical (a serious finding, a critical sanitation action, an urgent work order). All other flags are medium.',
    rationale: 'Severity orders the officers\' attention; the factor and the treatment of critical items are the department\'s call.',
    approver: commissioner, parameters: { highSeverityFactor: { label: 'High when overdue by this many times the threshold', type: 'int', min: 2, max: 20 }, criticalIsHigh: { label: 'Critical subjects are always high', type: 'bool' } } },
  { id: 'OV-3', title: 'Temple response',
    rule: 'The temple\'s executive officer answers a flag within the response period, stating what was done or will be done and, where needed, a remediation plan. A response the department returns must be answered again within the return period.',
    rationale: 'A flag without a recorded answer cannot be closed; the periods set how fast the department expects an answer.',
    approver: commissioner, parameters: { respondDays: { label: 'Response period (days)', type: 'int', min: 1, max: 90 }, returnRespondDays: { label: 'Period after a returned response (days)', type: 'int', min: 1, max: 60 } } },
  { id: 'OV-4', title: 'Escalation beyond the executive officer',
    rule: 'A flag still unanswered after the district period moves to the district officers of the temple\'s jurisdiction, and after the state period moves to the state officers. Officers at a level may also escalate by hand with a reason. An escalation notifies the officers of the new level and the temple, once.',
    rationale: 'An unanswered flag must reach someone with authority over the executive officer; the periods and the ladder are the department\'s chain of command.',
    approver: secretary, parameters: { escalateToDistrictAfterDays: { label: 'Unanswered for this long moves to the district officers (days)', type: 'int', min: 1, max: 90 },
      escalateToStateAfterDays: { label: 'Unanswered at district level for this long moves to the state officers (days)', type: 'int', min: 1, max: 90 }, managerEscalation: { label: 'Escalate automatically', type: 'bool' } } },
  { id: 'OV-5', title: 'Deduplication and re-flagging',
    rule: 'One live flag exists per temple, signal and subject. After a flag is closed or dismissed the same signal on the same subject is not flagged again until the cooldown has passed, and then a new flag records the earlier one. A flag whose condition has cleared stays open until an officer closes it.',
    rationale: 'Officers must not be flooded with copies, and a cleared condition still needs a recorded decision.',
    approver: commissioner, parameters: { reflagCooldownDays: { label: 'Cooldown after closure (days)', type: 'int', min: 0, max: 365 }, keepClearedFlagsOpen: { label: 'A cleared flag stays open until closed by an officer', type: 'bool' } } },
  { id: 'OV-6', title: 'Closure and remediation',
    rule: 'A flag is closed (resolved) or dismissed (not a problem) by an officer holding the closing power under a current authority instrument, who is not the person who answered it. A flag cannot be closed while a remediation step is unverified. Remediation steps carry a deadline and are verified by an inspector who did not raise them.',
    rationale: 'Separating the answer from the closure, and tying closure to verified remediation, keeps a flag from being closed on the temple\'s word alone.',
    approver: commissioner, parameters: { closerDiffersFromResponder: { label: 'Closer differs from the person who answered', type: 'bool' }, closeNeedsVerifiedRemediation: { label: 'Closure needs every remediation step verified', type: 'bool' },
      remediationDays: { label: 'Default remediation period (days)', type: 'int', min: 1, max: 365 }, verifierDiffersFromCreator: { label: 'Verifier differs from whoever set the step', type: 'bool' } } },
  { id: 'OV-7', title: 'Follow-up inspection visits',
    rule: 'An officer schedules a follow-up visit by an inspector of the jurisdiction within the lead period. The inspector records the outcome and, for each remediation step, whether it is verified or returned. A visit not recorded within the grace period after its date is marked missed and its officers notified. An unsatisfactory visit escalates the flag where set.',
    rationale: 'Remediation is only credible when a departmental inspector confirms it on the ground.',
    approver: commissioner, parameters: { visitMaxLeadDays: { label: 'Visit within (days from scheduling)', type: 'int', min: 1, max: 180 }, visitGraceDays: { label: 'Missed after (days past the visit date)', type: 'int', min: 0, max: 30 },
      unsatisfactoryVisitEscalates: { label: 'An unsatisfactory visit escalates the flag', type: 'bool' } } },
  { id: 'OV-8', title: 'Controlled evidence exports',
    rule: 'An evidence export is requested with a purpose by an authorised officer, approved by a different officer holding a current authority instrument, generated only from records within the requester\'s own scope, downloadable only by the requester, until the expiry and up to the download limit, with a checksum. Exports carry record numbers and roles, not names; people appear only as role titles unless the department decides otherwise.',
    rationale: 'Exports leave the system; each needs an accountable purpose, an independent approver and a traceable copy.',
    approver: secretary + ' with the Law Department', parameters: { exportKinds: { label: 'Export kinds allowed', type: 'list', options: exportKindLabels, minItems: 1 }, exportRowLimit: { label: 'Row limit', type: 'int', min: 10, max: 5000 },
      exportExpiryHours: { label: 'Hours the approved export stays available', type: 'int', min: 1, max: 720 }, exportMaxDownloads: { label: 'Downloads allowed', type: 'int', min: 1, max: 20 },
      exportShowActors: { label: 'Show the identifiers of the people who acted', type: 'bool' } } },
  { id: 'OV-9', title: 'Dashboards and drill-down',
    rule: 'Dashboards show counts only for temples within the viewer\'s own state or district scope; a temple sees its own flags only. A count opens the list of records it counts, and each record opens its evidence. Lists are limited in length.',
    rationale: 'Scope on aggregates is as strict as scope on records: a number must never reveal a temple outside the viewer\'s scope.',
    approver: commissioner, parameters: { dashboardWindowDays: { label: 'Trend window (days)', type: 'int', min: 7, max: 365 }, drillDownLimit: { label: 'Rows in a drill-down list', type: 'int', min: 10, max: 500 },
      templeSeesLevel: { label: 'The temple sees the level its flag has reached', type: 'bool' } } },
  { id: 'OV-10', title: 'Notifications',
    rule: 'Notices in the listed events go to the people named, in-app and (where a delivery adapter is configured) by SMS, once per person, channel and change, with retries. Notices carry record numbers only, never free text or names.',
    rationale: 'Escalation and follow-up depend on the right person being told; the content stays minimal.',
    approver: commissioner, parameters: { notifyEvents: { label: 'Events that notify', type: 'list', options: notifyEventLabels, minItems: 0 }, channels: { label: 'Channels', type: 'list', options: channelLabels, minItems: 1 },
      maxAttempts: { label: 'Delivery attempts', type: 'int', min: 1, max: 20 }, backoffSeconds: { label: 'Retry backoff (seconds)', type: 'int', min: 1, max: 86400 } } },
];
export const oversightRuleIds = oversightRules.map(r => r.id);
export const oversightPending = oversightRules.map(r => ({ id: r.id, rule: r.rule }));

export function validateOversightParameters(ruleId: string, raw: Record<string, unknown>): { parameters: Record<string, string | number | boolean | string[]> } | { error: string; field?: string } {
  const rule = oversightRules.find(r => r.id === ruleId);
  if (!rule) return { error: 'invalid_rule' };
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const k of Object.keys(raw)) if (!(k in rule.parameters)) return { error: 'invalid_parameters', field: k };
  for (const [key, spec] of Object.entries(rule.parameters) as [keyof OversightSettings, Spec][]) {
    const v = raw[key], d = oversightDefaults[key];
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
export function oversightSettings(approved: ApprovedVersion[], production: boolean) {
  const settings = { ...oversightDefaults } as Record<string, unknown>;
  const sources: Record<string, RuleSource> = {};
  const missing: string[] = [];
  for (const rule of oversightRules) {
    const v = approved.filter(x => x.rule === rule.id && x.status === 'approved').sort((a, b) => b.version - a.version)[0];
    const usable = v && (departmental(v) || !production);
    if (!v || !departmental(v)) missing.push(rule.id);
    if (usable) {
      const checked = validateOversightParameters(rule.id, (v.parameters ?? {}) as Record<string, unknown>);
      if ('parameters' in checked) Object.assign(settings, checked.parameters);
      sources[rule.id] = { state: departmental(v) ? 'approved' : 'approved-synthetic-fixture', version: v.version, ...(v.decision ? { orderReference: v.decision.orderReference, orderDate: v.decision.orderDate, authority: v.decision.authority } : {}) };
    } else sources[rule.id] = { state: 'demo-default' };
  }
  return { settings: settings as OversightSettings, sources, missing, productionReady: missing.length === 0, policy: { version: oversightPolicyVersion,
    source: missing.length === 0 ? 'approved' as const : Object.values(sources).some(s => s.state !== 'demo-default') ? 'mixed' as const : 'demo-default' as const } };
}

// Role permissions (Identity & Access catalogue in src/roles.ts). The blueprint documents were not available; this mapping is an engineering proposal
// listed for confirmation with OV-1 … OV-10. The new permissions are added to existing roles; no new role is created.
export const oversightPolicy = {
  version: oversightPolicyVersion, timeZone: 'Asia/Kolkata',
  permissions: {
    // Temple: the executive officer answers flags and reports remediation; holders of temple operations read their own temple's flags.
    respond: 'oversight.flag.respond', templeRead: ['oversight.flag.respond', 'temple.operations.read'],
    // Ministry officers (deputy and assistant commissioners, jurisdiction reviewers, the commissioner): acknowledge, return, direct, escalate, schedule visits.
    act: 'oversight.flag.act',
    // Closing or dismissing a flag is an authority action: a current instrument and a person other than the one who answered.
    close: 'oversight.flag.close',
    // Inspectors record follow-up visits (the existing inspection power).
    inspect: 'inspection.record',
    // Exports: requested by officers and auditors, approved by an officer holding an instrument.
    exportRequest: 'oversight.export.request', exportApprove: 'oversight.export.approve',
    // Ministry readers of the dashboards (existing oversight reads).
    ministryRead: ['oversight.state.read', 'oversight.jurisdiction.read'],
  },
};
export type OversightPolicy = typeof oversightPolicy;
