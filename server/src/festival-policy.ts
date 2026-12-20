// Festival Control (Module 13) policy: the departmental rules FE-1 … FE-13 as configurable, versioned policy.
//
// Each rule has a PROPOSED value (the engineering default below), a rationale and the approver the department must name. None of these
// values is approved: no departmental order for festival control is on record. The approval mechanism is the Ministry pilot-rule path
// (src/pilot-rules.ts, family FE): a Ministry operator proposes a version with its parameters, a different reviewer recommends, and a third
// person with a current authority instrument records the DEPARTMENT's decision (order reference, date, issuing authority). This system never
// decides on the department's behalf.
//
// Which value applies (festivalSettings below):
//   - an approved version recorded from a departmental order                → that version's parameters ("approved");
//   - an approved version recorded by synthetic accounts in local development → its parameters, labelled "approved-synthetic-fixture"
//     (used only to verify the mechanism locally; never production-eligible);
//   - otherwise the engineering default, labelled "demo-default" (development only).
// Production gate: in production every festival write is refused (`festival_rules_pending`) and the module cannot be activated until every
// rule has a non-synthetic approved version for the temple's district. Demo defaults are never production policy.
import { departmental } from './rituals-policy.ts';
import type { RuleSource } from './rituals-policy.ts';

export const festivalPolicyVersion = 'festival-fe-v1';

// Fixed vocabularies (the rules choose subsets).
export const zoneKindLabels: [string, string][] = [['gate', 'Entry or exit gate'], ['queue', 'Darshan queue'], ['hall', 'Hall or mantapa'], ['ground', 'Open ground'],
  ['parking', 'Parking and shuttle bay'], ['dining', 'Annadana dining hall']];
export const counterKindLabels: [string, string][] = [['ticket', 'Darshan and seva tickets'], ['prasada', 'Prasada'], ['donation', 'Donations'], ['help-desk', 'Help desk'],
  ['lost-found', 'Lost and found'], ['cloak-room', 'Cloak room and footwear']];
export const queueActionLabels: [string, string][] = [['hold-entry', 'Hold entry at the zone\'s gate'], ['divert', 'Divert to another zone or route'], ['open-counter', 'Open a standby counter'],
  ['announce', 'Public announcement'], ['resume', 'Resume normal entry']];
export const incidentCategoryLabels: [string, string][] = [['medical', 'Medical'], ['lost-person', 'Lost or found person'], ['crowd-pressure', 'Crowd pressure or crush risk'],
  ['fire', 'Fire or smoke'], ['security', 'Security'], ['sanitation', 'Sanitation or water'], ['structure', 'Structure, barricade or electrical'], ['lost-property', 'Lost property'], ['other', 'Other']];
export const severityLabels: [string, string][] = [['critical', 'Critical (life or safety)'], ['high', 'High'], ['normal', 'Normal']];
export const languageLabels: [string, string][] = [['kn', 'Kannada'], ['en', 'English']];
export const staffKindLabels: [string, string][] = [['volunteer', 'Volunteers'], ['crowd-worker', 'Crowd marshals'], ['any', 'Any temple staff']];
export const notifyEventLabels: [string, string][] = [['plan_submitted', 'Plan submitted, approval due (to approvers)'], ['plan_decided', 'Plan approved or returned (to the executive officer)'],
  ['shift_assigned', 'Shift assigned (to the person)'], ['zone_red', 'Zone at red level (to the control room)'], ['incident_reported', 'Incident reported (to the control room)'],
  ['incident_escalated', 'Incident escalated (control room, then the executive officer)'], ['sanitation_requested', 'Festival sanitation request (to sanitation supervisors)'],
  ['notice_published', 'Revised notice published (to staff on shift)'], ['review_submitted', 'After-action review submitted (to approvers)']];
export const channelLabels: [string, string][] = [['in-app', 'In-app inbox'], ['sms', 'SMS (through the delivery adapter)']];

export type FestivalSettings = {
  planApproval: boolean; maxFestivalDays: number; minLeadDays: number; reapproveAmendments: boolean; goLiveEarlyDays: number;          // FE-1
  maxProcessionsPerDay: number; maxWaypoints: number; marshalRequired: boolean; diversionRequired: boolean;                           // FE-2
  maxGatePerHour: number; headroomPercent: number; mealWithinSlots: boolean; varianceAlertPercent: number;                             // FE-3
  counterKinds: string[]; maxTemporaryCounters: number; counterCloseGraceHours: number;                                                 // FE-4
  maxShiftHours: number; minRestHours: number; checkInGraceMinutes: number; staffSeeOnlyOwn: boolean;                                   // FE-5
  amberPercent: number; redPercent: number; redWaitMinutes: number; countStaleMinutes: number; queueActions: string[];                  // FE-6
  accessibleRouteRequired: boolean; accessibleShuttleRequired: boolean; maxDeparturesPerDay: number;                                    // FE-7
  noticeIndependentPublish: boolean; noticeLanguages: string[]; publicNotices: boolean; minContacts: number;                            // FE-8
  sanitationResponseMinutes: number; minRoundsPerAreaPerDay: number;                                                                    // FE-9
  incidentCategories: string[]; ackCriticalMinutes: number; ackHighMinutes: number; ackNormalMinutes: number; escalateLevel2Minutes: number; ministryCritical: boolean; // FE-10
  ministryWindowDays: number; ministryShowsNames: boolean;                                                                              // FE-11
  reviewDueDays: number; reviewApproval: boolean; minFindings: number;                                                                  // FE-12
  notifyEvents: string[]; channels: string[]; maxAttempts: number; backoffSeconds: number;                                              // FE-13
};
type Spec = { label: string } & ({ type: 'int'; min: number; max: number } | { type: 'bool' } | { type: 'list'; options: [string, string][]; minItems: number });
export type FestivalRule = { id: string; title: string; rule: string; rationale: string; approver: string; parameters: Partial<Record<keyof FestivalSettings, Spec>> };

export const festivalDefaults: FestivalSettings = {
  planApproval: true, maxFestivalDays: 12, minLeadDays: 3, reapproveAmendments: true, goLiveEarlyDays: 1,
  maxProcessionsPerDay: 4, maxWaypoints: 15, marshalRequired: true, diversionRequired: true,
  maxGatePerHour: 3000, headroomPercent: 15, mealWithinSlots: true, varianceAlertPercent: 20,
  counterKinds: counterKindLabels.map(([k]) => k), maxTemporaryCounters: 12, counterCloseGraceHours: 2,
  maxShiftHours: 6, minRestHours: 8, checkInGraceMinutes: 15, staffSeeOnlyOwn: true,
  amberPercent: 70, redPercent: 90, redWaitMinutes: 90, countStaleMinutes: 20, queueActions: queueActionLabels.map(([k]) => k),
  accessibleRouteRequired: true, accessibleShuttleRequired: true, maxDeparturesPerDay: 96,
  noticeIndependentPublish: true, noticeLanguages: ['kn', 'en'], publicNotices: true, minContacts: 2,
  sanitationResponseMinutes: 60, minRoundsPerAreaPerDay: 2,
  incidentCategories: incidentCategoryLabels.map(([k]) => k), ackCriticalMinutes: 5, ackHighMinutes: 15, ackNormalMinutes: 60, escalateLevel2Minutes: 30, ministryCritical: true,
  ministryWindowDays: 30, ministryShowsNames: false,
  reviewDueDays: 14, reviewApproval: true, minFindings: 1,
  notifyEvents: notifyEventLabels.map(([k]) => k), channels: ['in-app', 'sms'], maxAttempts: 5, backoffSeconds: 60,
};

const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
const district = commissioner + ', with the district administration and police for crowd and traffic matters';
export const festivalRules: FestivalRule[] = [
  { id: 'FE-1', title: 'Festival plans and approval',
    rule: 'The executive officer drafts a festival plan (dates in Asia/Kolkata time, optionally linked to an approved temple utsava or adopted panchanga entry) and submits it a minimum number of days before the first day. A different person with policy approval power and a current authority instrument approves or returns it. An amendment to an approved plan sends it back for approval; the plan can go live from a set number of days before its first day and is closed by the control room or the executive officer.',
    rationale: 'Large gatherings need a reviewed plan; independent approval and re-approval of amendments keep the plan that operations follow the plan that was approved.',
    approver: commissioner,
    parameters: { planApproval: { label: 'Independent approval before going live', type: 'bool' }, maxFestivalDays: { label: 'Longest festival (days)', type: 'int', min: 1, max: 30 },
      minLeadDays: { label: 'Submit at least (days before the first day)', type: 'int', min: 0, max: 60 }, reapproveAmendments: { label: 'Amendments to an approved plan need approval again', type: 'bool' },
      goLiveEarlyDays: { label: 'May go live up to (days before the first day)', type: 'int', min: 0, max: 3 } } },
  { id: 'FE-2', title: 'Processions',
    rule: 'Each procession has a day, a start and end time inside the festival, an ordered route of waypoints, a named marshal from the temple staff and (where required) an accessible diversion route for people who cannot use the procession route. It may be tied to a scheduled ritual occurrence of the same day. A bounded number of processions per day.',
    rationale: 'Processions are the highest-risk crowd movements; a known route, a responsible marshal and an accessible alternative are the minimum.',
    approver: district,
    parameters: { maxProcessionsPerDay: { label: 'Processions per day', type: 'int', min: 1, max: 20 }, maxWaypoints: { label: 'Waypoints per route', type: 'int', min: 2, max: 40 },
      marshalRequired: { label: 'A named marshal is required', type: 'bool' }, diversionRequired: { label: 'An accessible diversion route is required', type: 'bool' } } },
  { id: 'FE-3', title: 'Gate and meal capacity',
    rule: 'For each festival day the plan sets the throughput of each gate zone (people per hour, never above the safe maximum less the headroom) and the meals planned for each prasada or annadana offering. A meal plan may not exceed the capacity of the offering\'s approved service slots that day when the rule requires it (checked before going live). Counted crowds above the plan by more than the variance are flagged.',
    rationale: 'Capacity planned below the physical limit with headroom, and meal plans tied to real service capacity, keep the plan honest.',
    approver: district,
    parameters: { maxGatePerHour: { label: 'Safe maximum per gate (people per hour)', type: 'int', min: 100, max: 20000 }, headroomPercent: { label: 'Headroom below the safe maximum (%)', type: 'int', min: 0, max: 50 },
      mealWithinSlots: { label: 'Meal plans within approved slot capacity', type: 'bool' }, varianceAlertPercent: { label: 'Flag counts above plan by (%)', type: 'int', min: 5, max: 100 } } },
  { id: 'FE-4', title: 'Temporary counters',
    rule: 'The plan lists temporary counters (kind, location, station code, opening window per day). The control room opens and closes them; a counter may not open outside its window and must close within a grace period after it. Staff are placed at a counter through the existing station assignments (Identity & Access), which the plan shows but never grants.',
    rationale: 'Temporary counters handle money and prasada; they need a defined window and named stations so receipts stay traceable.',
    approver: commissioner,
    parameters: { counterKinds: { label: 'Counter kinds allowed', type: 'list', options: counterKindLabels, minItems: 1 }, maxTemporaryCounters: { label: 'Temporary counters per festival', type: 'int', min: 1, max: 50 },
      counterCloseGraceHours: { label: 'Close within (hours after the window)', type: 'int', min: 0, max: 24 } } },
  { id: 'FE-5', title: 'Volunteer and staff shifts',
    rule: 'Shifts have a post (zone, counter or procession), a time, a head count and the kind of person (volunteer, crowd marshal or any staff). Only the control room assigns people with a current temple assignment; a shift is at most a set length, a person needs a set rest between shifts and is never on two overlapping shifts at this or any other temple (no detail of the other temple is revealed). The person checks in within a grace period and checks out; volunteers and marshals see only their own shifts.',
    rationale: 'Fatigue and double-booking are the usual failures of volunteer rosters; check-in shows who is actually on post.',
    approver: 'Executive officer of each temple, within limits set by the ' + commissioner,
    parameters: { maxShiftHours: { label: 'Longest shift (hours)', type: 'int', min: 2, max: 12 }, minRestHours: { label: 'Rest between shifts (hours)', type: 'int', min: 0, max: 24 },
      checkInGraceMinutes: { label: 'Check in within (minutes of the start)', type: 'int', min: 0, max: 60 }, staffSeeOnlyOwn: { label: 'Volunteers and marshals see only their own shifts', type: 'bool' } } },
  { id: 'FE-6', title: 'Crowd and queue coordination',
    rule: 'Crowd marshals record the count (and queue wait) in each zone. A count at or above the amber or red share of the zone capacity, or a wait above the red limit, sets the level; red notifies the control room. The control room records queue actions (hold entry, divert, open a standby counter, announce, resume) with a reason; a held zone stays held until resumed. A zone without a count for longer than the stale limit is shown as stale.',
    rationale: 'Thresholds agreed in advance turn counts into timely action; every action is recorded with its reason.',
    approver: district,
    parameters: { amberPercent: { label: 'Amber at (% of capacity)', type: 'int', min: 30, max: 95 }, redPercent: { label: 'Red at (% of capacity)', type: 'int', min: 50, max: 120 },
      redWaitMinutes: { label: 'Red when the wait exceeds (minutes)', type: 'int', min: 15, max: 480 }, countStaleMinutes: { label: 'Count is stale after (minutes)', type: 'int', min: 5, max: 120 },
      queueActions: { label: 'Queue actions allowed', type: 'list', options: queueActionLabels, minItems: 2 } } },
  { id: 'FE-7', title: 'Shuttles and accessible routes',
    rule: 'The plan lists shuttle services (route, stops, departures per day, vehicle capacity, whether the vehicle is accessible) and accessible routes (step-free, wheelchair availability, assistance point). Where required the plan has at least one accessible route and one accessible shuttle before going live. The control room records each departure as run, delayed or cancelled.',
    rationale: 'Elderly and disabled devotees must be able to reach darshan; published accessible options and a real departure record make that checkable.',
    approver: district,
    parameters: { accessibleRouteRequired: { label: 'An accessible route is required', type: 'bool' }, accessibleShuttleRequired: { label: 'An accessible shuttle is required (when shuttles run)', type: 'bool' },
      maxDeparturesPerDay: { label: 'Departures per shuttle per day', type: 'int', min: 1, max: 300 } } },
  { id: 'FE-8', title: 'Control room contacts and notices',
    rule: 'The plan lists control-room contacts (desk, person, phone, hours); a minimum number is needed before going live. Public notices are written in the required languages; publishing is done by a person other than the drafter where required. A revised notice is a new version of the same topic: publishing it supersedes the earlier version, which stays in the history. Published notices, shuttles and accessible routes appear on the temple\'s public festival page where allowed.',
    rationale: 'Devotees act on the latest notice; versioned, independently published notices avoid conflicting instructions.',
    approver: commissioner,
    parameters: { noticeIndependentPublish: { label: 'Publisher differs from the drafter', type: 'bool' }, noticeLanguages: { label: 'Languages every notice needs', type: 'list', options: languageLabels, minItems: 1 },
      publicNotices: { label: 'Public festival page', type: 'bool' }, minContacts: { label: 'Control-room contacts needed', type: 'int', min: 1, max: 10 } } },
  { id: 'FE-9', title: 'Sanitation coordination',
    rule: 'The control room asks the sanitation supervisors (Cleanliness and sanitation) for a round in a cleaning area by a time. A sanitation supervisor links a round of that area starting no later than the time asked; the request follows the round to closure. A request not linked within the response time escalates. Before going live, each cleaning area linked to a festival zone has a minimum number of rounds scheduled per festival day.',
    rationale: 'Festival crowds multiply sanitation load; requests tie the control room to the existing sanitation workflow instead of a parallel one.',
    approver: commissioner,
    parameters: { sanitationResponseMinutes: { label: 'Link a round within (minutes)', type: 'int', min: 15, max: 720 }, minRoundsPerAreaPerDay: { label: 'Rounds per linked area per festival day', type: 'int', min: 0, max: 12 } } },
  { id: 'FE-10', title: 'Incidents and escalation',
    rule: 'Crowd marshals and the control room log incidents (category, severity, zone, description). The control room is notified at once (and, for a critical incident, the executive officer) and acknowledges within a time by severity; an incident not acknowledged in time escalates to level 1 (control room reminder) and to level 2 (executive officer) after a further interval, and the control room may escalate by hand with a reason. Resolution needs an outcome note. Critical incidents are counted on the Ministry view.',
    rationale: 'Fast acknowledgement and a clear escalation ladder are what make an incident log useful during a festival.',
    approver: district,
    parameters: { incidentCategories: { label: 'Incident categories', type: 'list', options: incidentCategoryLabels, minItems: 3 }, ackCriticalMinutes: { label: 'Acknowledge critical within (minutes)', type: 'int', min: 1, max: 60 },
      ackHighMinutes: { label: 'Acknowledge high within (minutes)', type: 'int', min: 1, max: 120 }, ackNormalMinutes: { label: 'Acknowledge normal within (minutes)', type: 'int', min: 5, max: 480 },
      escalateLevel2Minutes: { label: 'Level 2 after level 1 (minutes)', type: 'int', min: 5, max: 1440 }, ministryCritical: { label: 'Critical incidents counted for the Ministry', type: 'bool' } } },
  { id: 'FE-11', title: 'Ministry oversight',
    rule: 'Ministry readers with state or jurisdiction oversight see, read only and for temples in their scope, festivals in a window around today: status, days, zones at red, incidents by severity and escalation, request and review status; never descriptions, phone numbers or (unless allowed) staff names.',
    rationale: 'Oversight needs volumes and exceptions, not personal data.',
    approver: commissioner, parameters: { ministryWindowDays: { label: 'Window around today (days)', type: 'int', min: 7, max: 120 }, ministryShowsNames: { label: 'Show staff names', type: 'bool' } } },
  { id: 'FE-12', title: 'After-action review',
    rule: 'After a festival closes the executive officer writes an after-action review within a set number of days: figures are computed from the record (counts, red periods, queue actions, incidents and response times, shifts filled and checked in, shuttles run, meals served against plan, sanitation requests), with findings that each have an owner and a due date. A different person with policy approval power approves it; the approved review is sealed with a checksum.',
    rationale: 'Lessons recorded against the actual record, independently approved, improve the next festival.',
    approver: commissioner,
    parameters: { reviewDueDays: { label: 'Review due within (days after closing)', type: 'int', min: 1, max: 60 }, reviewApproval: { label: 'Independent approval', type: 'bool' },
      minFindings: { label: 'Findings needed', type: 'int', min: 0, max: 20 } } },
  { id: 'FE-13', title: 'Notifications',
    rule: 'Plan decisions, shift assignments, red zones, incidents and escalations, sanitation requests, published notices and reviews are notified to the people concerned in the in-app inbox and (where configured) through the delivery adapter, at most once per change, retried with backoff up to a limit.',
    rationale: 'People must learn of work and risks in time; deduplication avoids repeated messages on retries.',
    approver: 'Executive officer of each temple; channels by the ' + commissioner,
    parameters: { notifyEvents: { label: 'Events notified', type: 'list', options: notifyEventLabels, minItems: 0 }, channels: { label: 'Channels', type: 'list', options: channelLabels, minItems: 1 },
      maxAttempts: { label: 'Delivery attempts', type: 'int', min: 1, max: 20 }, backoffSeconds: { label: 'First retry after (seconds)', type: 'int', min: 5, max: 3600 } } },
];
export const festivalRuleIds = festivalRules.map(r => r.id);
export const festivalPending = festivalRules.map(r => ({ id: r.id, rule: r.rule }));

export function validateFestivalParameters(ruleId: string, raw: Record<string, unknown>): { parameters: Record<string, string | number | boolean | string[]> } | { error: string; field?: string } {
  const rule = festivalRules.find(r => r.id === ruleId);
  if (!rule) return { error: 'invalid_rule' };
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [key, spec] of Object.entries(rule.parameters) as [keyof FestivalSettings, Spec][]) {
    const v = raw[key], d = festivalDefaults[key];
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
  if (ruleId === 'FE-6' && (out.amberPercent as number) >= (out.redPercent as number)) return { error: 'invalid_parameters', field: 'redPercent' };
  if (ruleId === 'FE-6' && !(out.queueActions as string[]).includes('resume')) return { error: 'invalid_parameters', field: 'queueActions' };
  if (ruleId === 'FE-10' && !((out.ackCriticalMinutes as number) <= (out.ackHighMinutes as number) && (out.ackHighMinutes as number) <= (out.ackNormalMinutes as number))) return { error: 'invalid_parameters', field: 'ackCriticalMinutes' };
  return { parameters: out };
}

type ApprovedVersion = { rule: string; version: number; status: string; parameters?: Record<string, unknown>; synthetic?: boolean; decision?: { orderReference: string; orderDate: string; authority: string } };
export function festivalSettings(approved: ApprovedVersion[], production: boolean) {
  const settings = { ...festivalDefaults } as Record<string, unknown>;
  const sources: Record<string, RuleSource> = {};
  const missing: string[] = [];
  for (const rule of festivalRules) {
    const v = approved.filter(x => x.rule === rule.id && x.status === 'approved').sort((a, b) => b.version - a.version)[0];
    const usable = v && (departmental(v) || !production);
    if (!v || !departmental(v)) missing.push(rule.id);
    if (usable) {
      const checked = validateFestivalParameters(rule.id, (v.parameters ?? {}) as Record<string, unknown>);
      if ('parameters' in checked) Object.assign(settings, checked.parameters);
      sources[rule.id] = { state: departmental(v) ? 'approved' : 'approved-synthetic-fixture', version: v.version, ...(v.decision ? { orderReference: v.decision.orderReference, orderDate: v.decision.orderDate, authority: v.decision.authority } : {}) };
    } else sources[rule.id] = { state: 'demo-default' };
  }
  return { settings: settings as FestivalSettings, sources, missing, productionReady: missing.length === 0, policy: { version: festivalPolicyVersion,
    source: missing.length === 0 ? 'approved' as const : Object.values(sources).some(s => s.state !== 'demo-default') ? 'mixed' as const : 'demo-default' as const } };
}

// Role permissions (Identity & Access catalogue in src/roles.ts; no new roles and no new permissions). The role blueprint documents are not
// in the repository; this mapping is an engineering proposal listed for confirmation with FE-1 … FE-13.
export const festivalPolicy = {
  version: festivalPolicyVersion, timeZone: 'Asia/Kolkata',
  permissions: {
    // Executive officer: drafts plans, processions, capacity, counters, shuttles, routes, contacts, zones, shifts, notices and the review.
    configure: 'slot.configure',
    // An independent approver of plans and after-action reviews (policy approval with a current authority instrument; never the drafter).
    approve: 'policy.approve',
    // Festival control room (module-supervisor): live operations (go live and close, shift assignment, queue actions, counters, procession and
    // shuttle progress, incidents, notices, sanitation requests). The same permission lets a sanitation supervisor link a round (Module 12).
    control: 'module.tasks.assign',
    // The review of a PA announcement, the independent publishing of a notice and the decision on a counter void (festival.decide): the control room as
    // before, and the EO of an EO-final one-line temple, who gains no other control-room power (go live, shifts, incidents, counters).
    decide: 'festival.decide',
    // Crowd marshals (crowd-worker): counts and incident reports.
    report: 'incident.report',
    // Volunteers and crowd marshals: their own shifts, check-in and check-out, notices, routes, shuttles and contacts.
    staff: 'queue.task.read',
    // Readers of the whole festival board.
    read: ['slot.configure', 'module.tasks.assign', 'temple.operations.read'],
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read'],
  },
} as const;

export type { RuleSource };
