// Cleanliness and sanitation (module 12) policy: the departmental rules SN-1 … SN-12 as configurable, versioned policy.
//
// Each rule has a PROPOSED value (the engineering default below), a rationale and the approver the department must name. None of these
// values is approved: no departmental order for module 12 is on record. The approval mechanism is the Ministry pilot-rule path
// (src/pilot-rules.ts, family SN): a Ministry operator proposes a version with its parameters, a different reviewer recommends, and a third
// person with a current authority instrument records the DEPARTMENT's decision (order reference, date, issuing authority). This system never
// decides on the department's behalf.
//
// Which value applies (sanitationSettings below):
//   - an approved version recorded from a departmental order                → that version's parameters ("approved");
//   - an approved version recorded by synthetic accounts in local development → its parameters, labelled "approved-synthetic-fixture"
//     (used only to verify the mechanism locally; never production-eligible);
//   - otherwise the engineering default, labelled "demo-default" (development only).
// Production gate: in production every sanitation write is refused (`sanitation_rules_pending`) and the module cannot be activated until
// every rule has a non-synthetic approved version for the temple's district. Demo defaults are never production policy.
export const sanitationPolicyVersion = 'sanitation-sn-v1';

// Fixed vocabularies (the rules choose subsets).
export const areaCategoryLabels: [string, string][] = [['sanctum-surrounds', 'Sanctum surrounds and prakara'], ['queue-complex', 'Queue complex and darshan lines'],
  ['toilets', 'Toilets and wash areas'], ['kitchen', 'Kitchen and annadana hall'], ['prasada-counter', 'Prasada counters'], ['accommodation', 'Accommodation blocks'],
  ['water-points', 'Drinking water points'], ['open-grounds', 'Open grounds and parking'], ['waste-yard', 'Waste collection yard']];
export const severityLabels: [string, string][] = [['critical', 'Critical (health or safety risk)'], ['major', 'Major'], ['minor', 'Minor']];
export const repeatLabels: [string, string][] = [['once', 'Once'], ['daily', 'Every day until'], ['weekly', 'Every week on the chosen weekdays until']];
export const weekdayLabels: [string, string][] = [['1', 'Mon'], ['2', 'Tue'], ['3', 'Wed'], ['4', 'Thu'], ['5', 'Fri'], ['6', 'Sat'], ['0', 'Sun']];
export const cancelCategoryLabels: [string, string][] = [['area-closed', 'Area closed'], ['scheduled-in-error', 'Scheduled in error'], ['festival-change', 'Festival or crowd plan changed'], ['other', 'Other']];
export const reopenCategoryLabels: [string, string][] = [['devotee-complaint', 'Devotee complaint'], ['later-finding', 'Later finding on the same round'], ['audit-finding', 'Audit or inspection finding'], ['other', 'Other']];
export const notifyEventLabels: [string, string][] = [['round_assigned', 'Round assigned (to the cleaner)'], ['inspection_due', 'Round submitted, inspection due (to supervisors)'],
  ['action_assigned', 'Corrective action assigned (to its owner)'], ['reinspection_due', 'Corrective actions done, reinspection due (to supervisors)'],
  ['escalation', 'Overdue escalation (supervisors, then the executive officer)'], ['reopened', 'Round reopened (to supervisors)'],
  ['sensor_breach', 'Sensor threshold breached, inspection or action opened (to supervisors)'], ['public_report', 'Devotee reported an unclean area, inspection opened (to supervisors)'], ['shift_planned', 'Cleaning shift planned (to the attendant)'], ['shift_handover', 'Unfinished rounds handed over (to the next attendant and supervisors)'], ['shift_absent', 'Attendant marked absent, replacement needed (to supervisors)'], ['invoice_recorded', 'Contractor invoice matched, approval due (to finance approvers)'],
  ['payout_failed', 'Simulated payout failed permanently or ran out of attempts (to the accounts staff)'], ['low_stock', 'Cleaning consumable at or below its low-stock level (to storekeepers)'],
  ['water_restricted', 'Drinking-water test failed, water point restricted (to supervisors and the executive officer)'], ['pest_critical', 'Critical pest report (to supervisors)'],
  ['hazard_escalation', 'Hazard reported; manual entry is never assigned (to supervisors and the executive officer)']];
export const breachActionLabels: [string, string][] = [['inspection', 'Open an inspection for the supervisors'], ['corrective-action', 'Open a corrective action for a named owner']];
export const sensorKindLabels: [string, string][] = [['odour', 'Odour (ppm)'], ['bin-fill', 'Waste bin fill (%)'], ['water-level', 'Water or drain level (cm)'], ['footfall', 'Footfall (people per hour)'], ['humidity', 'Humidity (%)']];
// Plausible physical range per sensor kind: a reading outside it is invalid (a faulty or tampered device), not a breach.
export const sensorRanges: Record<string, { min: number; max: number }> = { odour: { min: 0, max: 1000 }, 'bin-fill': { min: 0, max: 100 }, 'water-level': { min: 0, max: 500 }, footfall: { min: 0, max: 100_000 }, humidity: { min: 0, max: 100 } };
// Public cleanliness reports (Phase 10, DD-300..): categories a devotee may choose, the public-facing area categories and the abuse limits. All PROPOSED pilot values.
export const reportCategoryLabels: [string, string][] = [['dirty', 'Dirty or littered'], ['smell', 'Bad smell'], ['no-water', 'No water or tap not working'],
  ['blocked', 'Blocked or overflowing drain or toilet'], ['bins', 'Bins full or missing'], ['pests', 'Pests seen'], ['other', 'Something else']];
export const publicAreaCategories = ['sanctum-surrounds', 'queue-complex', 'toilets', 'prasada-counter', 'water-points', 'open-grounds'];
export const reportLimits = { perSourcePerHour: 5, duplicateMinutes: 30, descriptionMax: 300, photoMaxBytes: 262_144, failedChecksPerHour: 10 };
export const shiftLimits = { horizonDays: 60, earlyCheckInMinutes: 30, minMinutes: 60, maxMinutes: 720 };
export const channelLabels: [string, string][] = [['in-app', 'In-app inbox'], ['sms', 'SMS (through the delivery adapter)']];

// The effective settings (one value per parameter); the SN rules below each own a subset of these keys.
export type SanitationSettings = {
  areaCategories: string[]; roomLinkCategories: string[];                                                           // SN-1
  checklistApproval: boolean; maxChecklistItems: number;                                                            // SN-2
  minuteStep: number; horizonDays: number; maxRoundsPerSeries: number; minDueMinutes: number; maxDueMinutes: number; // SN-3
  cleanerSeesOnlyOwn: boolean; photoItemsRequirePhoto: boolean; completionGraceMinutes: number;                     // SN-4
  inspectionWindowMinutes: number; failEvidence: string; nonCriticalFailuresAllowed: number;                        // SN-5
  criticalHours: number; majorHours: number; minorHours: number; maintenanceViaWorkOrder: boolean;                  // SN-6
  escalateLevel1Minutes: number; escalateLevel2Minutes: number;                                                     // SN-7
  reinspectorDiffersFromInspector: boolean; reinspectionPhotoRequired: boolean;                                     // SN-8
  reopenWindowDays: number; reopenCategories: string[];                                                             // SN-9
  holdRoomsOnCritical: boolean;                                                                                     // SN-10
  ministryWindowDays: number; ministryShowsNames: boolean;                                                          // SN-11
  notifyEvents: string[]; channels: string[]; maxAttempts: number; backoffSeconds: number;                          // SN-12
  crewsEnabled: boolean; contractApproval: boolean; maxContractDays: number; maxRatePerRoundMinor: number;         // SN-13
  invoiceWindowDays: number; invoiceToleranceMinor: number; payoutMaxAttempts: number; payoutBackoffSeconds: number; // SN-14
  consumablesEnabled: boolean; maxMoveQuantity: number; returnWindowHours: number; maxAdjustmentQuantity: number;   // SN-15
  sensorsEnabled: boolean; maxReadingAgeMinutes: number; futureSkewMinutes: number; breachSamples: number;         // SN-16
  breachCooldownMinutes: number; breachActions: string[];
};
type Spec = { label: string } & ({ type: 'int'; min: number; max: number } | { type: 'bool' } | { type: 'enum'; options: [string, string][] } | { type: 'list'; options: [string, string][]; minItems: number });
export type SanitationRule = { id: string; title: string; rule: string; rationale: string; approver: string; parameters: Partial<Record<keyof SanitationSettings, Spec>> };

export const sanitationDefaults: SanitationSettings = {
  areaCategories: areaCategoryLabels.map(([k]) => k), roomLinkCategories: ['accommodation'],
  checklistApproval: true, maxChecklistItems: 20,
  minuteStep: 15, horizonDays: 60, maxRoundsPerSeries: 62, minDueMinutes: 15, maxDueMinutes: 480,
  cleanerSeesOnlyOwn: true, photoItemsRequirePhoto: true, completionGraceMinutes: 30,
  inspectionWindowMinutes: 120, failEvidence: 'photo-or-note', nonCriticalFailuresAllowed: 0,
  criticalHours: 4, majorHours: 24, minorHours: 72, maintenanceViaWorkOrder: true,
  escalateLevel1Minutes: 30, escalateLevel2Minutes: 240,
  reinspectorDiffersFromInspector: false, reinspectionPhotoRequired: true,
  reopenWindowDays: 7, reopenCategories: reopenCategoryLabels.map(([k]) => k),
  holdRoomsOnCritical: true,
  ministryWindowDays: 30, ministryShowsNames: false,
  notifyEvents: notifyEventLabels.map(([k]) => k), channels: ['in-app', 'sms'], maxAttempts: 5, backoffSeconds: 60,
  crewsEnabled: true, contractApproval: true, maxContractDays: 365, maxRatePerRoundMinor: 500_000,
  invoiceWindowDays: 30, invoiceToleranceMinor: 0, payoutMaxAttempts: 5, payoutBackoffSeconds: 60,
  consumablesEnabled: true, maxMoveQuantity: 10_000, returnWindowHours: 72, maxAdjustmentQuantity: 100,
  sensorsEnabled: true, maxReadingAgeMinutes: 15, futureSkewMinutes: 2, breachSamples: 2, breachCooldownMinutes: 30, breachActions: breachActionLabels.map(([k]) => k),
};

const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
const health = commissioner + ', on the standards of the health and sanitation authority the department names';
export const sanitationRules: SanitationRule[] = [
  { id: 'SN-1', title: 'Areas and categories',
    rule: 'Each temple registers its cleaning areas with a temple-unique code, a category from the departmental list and a location. Accommodation-block areas may be linked to the temple\'s registered rooms; other areas may list the registered assets found there.',
    rationale: 'A fixed category list makes rounds and failures comparable across temples; links to rooms and assets let a failure reach room readiness and maintenance.',
    approver: commissioner,
    parameters: { areaCategories: { label: 'Area categories in use', type: 'list', options: areaCategoryLabels, minItems: 1 },
      roomLinkCategories: { label: 'Categories that may link registered rooms', type: 'list', options: areaCategoryLabels, minItems: 0 } } },
  { id: 'SN-2', title: 'Checklists and their versions',
    rule: 'The executive officer writes versioned checklists (items, each marked critical or not and photo-required or not). A version is used only after a different person with policy approval power and a current authority instrument approves it; an approved version supersedes the earlier one, and rounds keep the version and checksum they were scheduled with.',
    rationale: 'Checklists are the standard every round is judged by; an independent approval and frozen versions keep that standard reviewable.',
    approver: health,
    parameters: { checklistApproval: { label: 'Independent approval before use', type: 'bool' }, maxChecklistItems: { label: 'Items per checklist', type: 'int', min: 3, max: 60 } } },
  { id: 'SN-3', title: 'Scheduling rounds',
    rule: 'The sanitation supervisor schedules one-off or recurring rounds (daily, or weekly on chosen weekdays, at one or more times of day) in Asia/Kolkata time, with a due time after the start; never in the past, at most a horizon ahead and a maximum number of rounds per request; one live round per area and start time.',
    rationale: 'Frequencies differ by area (toilets several times a day, grounds daily); bounded series keep mistakes small.',
    approver: health,
    parameters: { minuteStep: { label: 'Start-time step (minutes)', type: 'int', min: 5, max: 60 }, horizonDays: { label: 'Scheduling horizon (days)', type: 'int', min: 7, max: 120 },
      maxRoundsPerSeries: { label: 'Rounds per request', type: 'int', min: 1, max: 200 }, minDueMinutes: { label: 'Shortest time to complete (minutes)', type: 'int', min: 5, max: 240 },
      maxDueMinutes: { label: 'Longest time to complete (minutes)', type: 'int', min: 30, max: 1440 } } },
  { id: 'SN-4', title: 'Performing a round',
    rule: 'Only the assigned cleaner (housekeeping staff) records the round, item by item, once it has started; a record made after its due time plus the grace period is accepted but marked late. Photo-required items need a photo. Cleaners see only the rounds and corrective actions assigned to them.',
    rationale: 'A contemporaneous record by the person who did the work, with photos where the checklist asks for them.',
    approver: 'Executive officer of each temple, within limits set by the ' + commissioner,
    parameters: { cleanerSeesOnlyOwn: { label: 'Cleaners see only their own work', type: 'bool' }, photoItemsRequirePhoto: { label: 'Photo-required items need a photo', type: 'bool' },
      completionGraceMinutes: { label: 'Grace after the due time (minutes)', type: 'int', min: 0, max: 240 } } },
  { id: 'SN-5', title: 'Inspection',
    rule: 'A supervisor who did not clean the area inspects each item within a window after submission: pass, fail (with a severity) or not applicable. A failure needs evidence; a critical failure always fails the round, and so does any other failure beyond the allowance.',
    rationale: 'Independent inspection is the control that makes the cleaning record trustworthy.',
    approver: health,
    parameters: { inspectionWindowMinutes: { label: 'Inspect within (minutes after submission)', type: 'int', min: 15, max: 1440 },
      failEvidence: { label: 'Evidence for a failed item', type: 'enum', options: [['photo', 'A photo'], ['photo-or-note', 'A photo or a written note']] },
      nonCriticalFailuresAllowed: { label: 'Non-critical failures that still pass the round', type: 'int', min: 0, max: 10 } } },
  { id: 'SN-6', title: 'Corrective actions',
    rule: 'Every failed item becomes a corrective action with a named owner of the temple and a deadline by severity. Cleaning actions are done by their owner with a note and photo; repairs to a registered asset open a maintenance work order (module 8) and are done only when that order is signed off.',
    rationale: 'Clear owners and deadlines close the loop; repairs stay in the maintenance workflow with its own independent sign-off.',
    approver: health,
    parameters: { criticalHours: { label: 'Critical: deadline (hours)', type: 'int', min: 1, max: 72 }, majorHours: { label: 'Major: deadline (hours)', type: 'int', min: 1, max: 168 },
      minorHours: { label: 'Minor: deadline (hours)', type: 'int', min: 1, max: 720 }, maintenanceViaWorkOrder: { label: 'Repairs open a maintenance work order', type: 'bool' } } },
  { id: 'SN-7', title: 'Overdue escalation',
    rule: 'A round not submitted by its due time plus grace, an inspection not done within its window and a corrective action past its deadline are overdue. After the first interval the temple\'s sanitation supervisors are notified (level 1); after the second, the executive officer (level 2). Each level is recorded once.',
    rationale: 'Missed cleaning and open hazards must reach someone with authority in time.',
    approver: 'Executive officer of each temple; levels by the ' + commissioner,
    parameters: { escalateLevel1Minutes: { label: 'Level 1 after overdue (minutes)', type: 'int', min: 0, max: 1440 }, escalateLevel2Minutes: { label: 'Level 2 after overdue (minutes)', type: 'int', min: 15, max: 10080 } } },
  { id: 'SN-8', title: 'Reinspection and closure',
    rule: 'A round with failures closes only after every corrective action is done and an independent reinspection passes each failed item. The reinspector is never the cleaner, an action owner or the person who did the corrective work; optionally also not the first inspector. A failed reinspection sends the action back with a new deadline.',
    rationale: 'Closure must be confirmed by someone who did not do the work.',
    approver: health,
    parameters: { reinspectorDiffersFromInspector: { label: 'Reinspector differs from the first inspector', type: 'bool' }, reinspectionPhotoRequired: { label: 'Reinspection of a critical item needs a photo', type: 'bool' } } },
  { id: 'SN-9', title: 'Reopening',
    rule: 'The sanitation supervisor or the executive officer may reopen a closed round within a window, with a category and reason; it then needs a fresh independent inspection and, if that fails, corrective action and reinspection again.',
    rationale: 'Complaints and later findings must be able to reopen a closed record without editing history.',
    approver: 'Executive officer of each temple', parameters: { reopenWindowDays: { label: 'Reopen within (days after closure)', type: 'int', min: 0, max: 90 },
      reopenCategories: { label: 'Reopen categories', type: 'list', options: reopenCategoryLabels, minItems: 1 } } },
  { id: 'SN-10', title: 'Accommodation readiness hold',
    rule: 'A critical failure in an accommodation-block area puts its linked rooms on hold: they cannot be released as ready, checked into or sold for tonight until the round closes after reinspection.',
    rationale: 'Guests must not be placed in rooms with an open health or safety finding.',
    approver: commissioner, parameters: { holdRoomsOnCritical: { label: 'Hold linked rooms on a critical failure', type: 'bool' } } },
  { id: 'SN-11', title: 'Ministry oversight',
    rule: 'Ministry readers with state or jurisdiction oversight see, read only and for temples in their scope, counts of rounds, on-time completion, first-time pass, failures by severity, open and overdue corrective actions and escalations for a window around today; never free text, photos or (unless allowed) staff names.',
    rationale: 'Oversight needs volumes and exceptions, not personal data.',
    approver: commissioner, parameters: { ministryWindowDays: { label: 'Window around today (days)', type: 'int', min: 7, max: 120 }, ministryShowsNames: { label: 'Show staff names', type: 'bool' } } },
  { id: 'SN-12', title: 'Notifications',
    rule: 'Round assignment, inspection due, corrective action assignment, reinspection due, escalations and reopening are notified to the people concerned, in the in-app inbox and (where configured) through the delivery adapter, at most once per change, retried with backoff up to a limit.',
    rationale: 'People must know about work and deadlines in time; deduplication avoids repeated messages on retries.',
    approver: 'Executive officer of each temple; channels by the ' + commissioner,
    parameters: { notifyEvents: { label: 'Events notified', type: 'list', options: notifyEventLabels, minItems: 0 }, channels: { label: 'Channels', type: 'list', options: channelLabels, minItems: 1 },
      maxAttempts: { label: 'Delivery attempts', type: 'int', min: 1, max: 20 }, backoffSeconds: { label: 'First retry after (seconds)', type: 'int', min: 5, max: 3600 } } },
  { id: 'SN-13', title: 'Contractor crews',
    rule: 'A temple may engage a contractor crew for cleaning areas it names. The executive officer records the engagement (vendor, areas, rate per verified round, period); a different person with policy approval power and a current authority instrument approves it. Crew members are contracted workers with a current assignment bound to the engagement. A crew member is assigned rounds only in the engagement\'s areas while it is active, records the round like any cleaner, and the round is verified by the same independent inspection and reinspection; the crew never verifies its own work.',
    rationale: 'Outsourced cleaning must be scoped, approved and verified exactly like departmental cleaning before it can be paid for.',
    approver: commissioner,
    parameters: { crewsEnabled: { label: 'Contractor crews allowed', type: 'bool' }, contractApproval: { label: 'Independent approval of an engagement', type: 'bool' },
      maxContractDays: { label: 'Longest engagement (days)', type: 'int', min: 7, max: 1095 }, maxRatePerRoundMinor: { label: 'Highest rate per round (paise)', type: 'int', min: 100, max: 10000000 } } },
  { id: 'SN-14', title: 'Invoices and payouts',
    rule: 'A contractor invoice is recorded by the temple\'s accounts staff against verified (closed) rounds of the engagement only, each round on at most one invoice, within a window of its verification, and the invoice total must equal the engagement rate times the rounds (within a tolerance). A different person with payment approval power, a current authority instrument and a sufficient limit approves it. Payment goes out only after approval, through the payment provider with an idempotent reference; a failure is retried with backoff up to a limit and then needs a person. Everything is reconciled.',
    rationale: 'Three-way matching (engagement, verified work, invoice) with a separate approver keeps payment tied to work that was independently verified.',
    approver: commissioner,
    parameters: { invoiceWindowDays: { label: 'Invoice within (days after verification)', type: 'int', min: 1, max: 365 }, invoiceToleranceMinor: { label: 'Amount tolerance (paise)', type: 'int', min: 0, max: 100000 },
      payoutMaxAttempts: { label: 'Payout attempts', type: 'int', min: 1, max: 20 }, payoutBackoffSeconds: { label: 'First payout retry after (seconds)', type: 'int', min: 5, max: 86400 } } },
  { id: 'SN-15', title: 'Cleaning consumables',
    rule: 'Cleaning consumables (for example phenyl, disinfectant, brooms, bags) are items with a unit and a low-stock level. The storekeeper records receipts (with the supplier lot) and issues stock to a sanitation round; the round\'s cleaner records what was consumed; unused stock is returned to the store within a window. The storekeeper may correct a count with a reason up to a limit. Stock can never go below zero; every movement is kept and reconciles.',
    rationale: 'Consumables are a recurring cost with leakage risk; lineage from receipt to round to consumption makes use reviewable.',
    approver: commissioner,
    parameters: { consumablesEnabled: { label: 'Consumables stock in use', type: 'bool' }, maxMoveQuantity: { label: 'Largest single movement (units)', type: 'int', min: 1, max: 1000000 },
      returnWindowHours: { label: 'Return unused stock within (hours)', type: 'int', min: 1, max: 720 }, maxAdjustmentQuantity: { label: 'Largest count correction (units)', type: 'int', min: 0, max: 100000 } } },
  { id: 'SN-16', title: 'Sensor inputs',
    rule: 'Registered sensor devices (odour, bin fill, water or drain level, footfall, humidity) are tied to one cleaning area of one temple and send sequenced readings. Readings outside the physical range, older than a maximum age, too far in the future or replayed with a different value are rejected; an identical replay is accepted once. A configured number of consecutive readings past the threshold opens, at most once per cooldown, either an inspection for the supervisors or a corrective action for a named owner. A person always closes it: the round is closed only by an independent reinspection.',
    rationale: 'Sensors can prompt attention sooner than the schedule, but only people verify cleanliness.',
    approver: health,
    parameters: { sensorsEnabled: { label: 'Sensor inputs in use', type: 'bool' }, maxReadingAgeMinutes: { label: 'Oldest accepted reading (minutes)', type: 'int', min: 1, max: 1440 },
      futureSkewMinutes: { label: 'Clock skew allowed (minutes)', type: 'int', min: 0, max: 30 }, breachSamples: { label: 'Consecutive breaching readings', type: 'int', min: 1, max: 20 },
      breachCooldownMinutes: { label: 'Cooldown between breaches of one sensor (minutes)', type: 'int', min: 0, max: 1440 }, breachActions: { label: 'Breach actions allowed', type: 'list', options: breachActionLabels, minItems: 1 } } },
];
export const sanitationRuleIds = sanitationRules.map(r => r.id);
// Shown on the pages: every rule with its proposed value (none is approved by the department).
export const sanitationPending = sanitationRules.map(r => ({ id: r.id, rule: r.rule }));

// Validate and complete a proposed parameter set for one rule: every parameter of the rule, missing ones take the proposed default.
export function validateSanitationParameters(ruleId: string, raw: Record<string, unknown>): { parameters: Record<string, string | number | boolean | string[]> } | { error: string; field?: string } {
  const rule = sanitationRules.find(r => r.id === ruleId);
  if (!rule) return { error: 'invalid_rule' };
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [key, spec] of Object.entries(rule.parameters) as [keyof SanitationSettings, Spec][]) {
    const v = raw[key], d = sanitationDefaults[key];
    if (v === undefined || v === '') { out[key] = d as never; continue; }
    if (spec.type === 'int') {
      const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,6}$/.test(v.trim()) ? Number(v.trim()) : NaN;
      if (!Number.isInteger(n) || n < spec.min || n > spec.max) return { error: 'invalid_parameters', field: key };
      out[key] = n;
    } else if (spec.type === 'bool') {
      if (v !== true && v !== false && v !== 'true' && v !== 'false') return { error: 'invalid_parameters', field: key };
      out[key] = v === true || v === 'true';
    } else if (spec.type === 'enum') {
      if (typeof v !== 'string' || !spec.options.some(([k]) => k === v)) return { error: 'invalid_parameters', field: key };
      out[key] = v;
    } else {
      const list = (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).map(x => String(x).trim()).filter(Boolean);
      if (list.some(x => !spec.options.some(([k]) => k === x)) || new Set(list).size < spec.minItems) return { error: 'invalid_parameters', field: key };
      out[key] = [...new Set(list)];
    }
  }
  if (ruleId === 'SN-3' && (out.minDueMinutes as number) > (out.maxDueMinutes as number)) return { error: 'invalid_parameters', field: 'minDueMinutes' };
  if (ruleId === 'SN-7' && (out.escalateLevel1Minutes as number) >= (out.escalateLevel2Minutes as number)) return { error: 'invalid_parameters', field: 'escalateLevel2Minutes' };
  if (ruleId === 'SN-6' && !((out.criticalHours as number) <= (out.majorHours as number) && (out.majorHours as number) <= (out.minorHours as number))) return { error: 'invalid_parameters', field: 'criticalHours' };
  return { parameters: out };
}

export type RuleSource = { state: 'approved' | 'approved-synthetic-fixture' | 'demo-default'; version?: number; orderReference?: string; orderDate?: string; authority?: string };
type ApprovedVersion = { rule: string; version: number; status: string; parameters?: Record<string, unknown>; synthetic?: boolean; decision?: { orderReference: string; orderDate: string; authority: string } };
// A recorded approval counts as departmental only when it was recorded by real (non-synthetic) accounts.
export const departmental = (v: ApprovedVersion) => v.status === 'approved' && !v.synthetic && !/^SYNTHETIC/i.test(v.decision?.orderReference ?? '');
// Effective settings from the approved versions of one district (the latest approved version of each rule).
export function sanitationSettings(approved: ApprovedVersion[], production: boolean) {
  const settings = { ...sanitationDefaults } as Record<string, unknown>;
  const sources: Record<string, RuleSource> = {};
  const missing: string[] = [];
  for (const rule of sanitationRules) {
    const v = approved.filter(x => x.rule === rule.id && x.status === 'approved').sort((a, b) => b.version - a.version)[0];
    const usable = v && (departmental(v) || !production);
    if (!v || !departmental(v)) missing.push(rule.id);
    if (usable) {
      const checked = validateSanitationParameters(rule.id, (v.parameters ?? {}) as Record<string, unknown>);
      if ('parameters' in checked) Object.assign(settings, checked.parameters);
      sources[rule.id] = { state: departmental(v) ? 'approved' : 'approved-synthetic-fixture', version: v.version, ...(v.decision ? { orderReference: v.decision.orderReference, orderDate: v.decision.orderDate, authority: v.decision.authority } : {}) };
    } else sources[rule.id] = { state: 'demo-default' };
  }
  return { settings: settings as SanitationSettings, sources, missing, productionReady: missing.length === 0, policy: { version: sanitationPolicyVersion,
    source: missing.length === 0 ? 'approved' as const : Object.values(sources).some(s => s.state !== 'demo-default') ? 'mixed' as const : 'demo-default' as const } };
}

// Role permissions (Identity & Access catalogue in src/roles.ts; no new roles). The blueprint documents were not available; this mapping is an
// engineering proposal listed for confirmation with SN-1 … SN-16. Modules 7 and 9 added permissions to existing roles the same way.
//   crew:      works-contractor (assignment bound to the engagement code as its work order) records rounds assigned to the crew;
//   invoices:  accountant records, finance-approver approves (authority action, amount limit, never the recorder), accountant releases;
//   stock:     asset-custodian (the storekeeper position of module 7) receives, issues and corrects; the round's cleaner records consumption;
//   sensors:   executive officer registers devices (slot.configure); the device itself authenticates with its own key.
export const sanitationPolicy = {
  version: sanitationPolicyVersion, timeZone: 'Asia/Kolkata',
  permissions: {
    // Executive officer: areas and checklist drafts.
    configure: 'slot.configure',
    // An independent approver of checklist versions (policy approval with a current authority instrument; never the drafter).
    approveChecklist: 'policy.approve',
    // Sanitation supervisor (sanitation-supervisor, Phase 10): schedules, assigns, cancels, inspects, reinspects and reopens. Accommodation
    // supervisors and generic module supervisors no longer hold sanitation powers.
    schedule: 'sanitation.work.assign', inspect: ['sanitation.round.inspect'], reopen: ['sanitation.work.assign', 'slot.configure'],
    // Cleaners (cleaning-attendant): record the rounds assigned to them and complete corrective actions they own.
    // Only the Executive Officer closes a manual-entry hazard; a restricted water point is released by a supervisor or the EO who did not record the test.
    hazardClose: ['sanitation.hazard.close'], waterRelease: ['sanitation.round.inspect', 'sanitation.water.release'],
    perform: 'sanitation.task.perform',
    // Corrective-action owners may be cleaners, supervisors or the maintenance supervisor (repairs through a work order).
    owner: ['sanitation.task.perform', 'sanitation.work.assign', 'work.order.assign'],
    read: ['sanitation.work.assign', 'slot.configure', 'temple.operations.read', 'audit.read'],
    assigned: ['sanitation.task.read', 'sanitation.task.perform', 'work.order.assign', 'work.order.submit'],
    // Contractor crew members (works-contractor, bound to an engagement) record the rounds assigned to them (module 8's contractor permission).
    crewPerform: 'work.order.submit',
    // Invoices and payouts (SN-14): accounts staff record and release; a finance approver with a limit approves.
    invoiceRecord: 'contract.invoice.record', paymentApprove: 'contract.payment.approve', paymentRelease: 'contract.payment.release',
    // Consumables (SN-15): the storekeeper (module 7 permissions) receives, issues and corrects; the cleaner records consumption.
    stockReceive: 'stores.receipt.record', stockIssue: 'stores.issue.record',
    // Phase 10: cleaning staff request consumables and PPE on the Stores ledger; the storekeeper issues them.
    materialsRequest: 'sanitation.materials.request',
    // Level-2 escalation goes to the executive officer (temple operations).
    escalateTo: 'temple.operations.read',
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read'],
  },
};
export type SanitationPolicy = typeof sanitationPolicy;

// The executive officer's own requests need no second person: they are approved at once and the record says so (Shashi, 2026-12-20).
export const eoAutoNote = 'Approved automatically: requested by the Executive Officer';
export const isEoRequester = (op: { actor: { assignment?: { role?: string } | null } }) => op.actor.assignment?.role === 'executive-officer';
