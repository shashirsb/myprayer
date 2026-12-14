// Calendar and ritual fulfilment (module 11) policy: the departmental rules CR-1 … CR-12 as configurable, versioned policy.
//
// Each rule has a PROPOSED value (the engineering default below), a rationale and the approver the department must name. None of these
// values is approved: no departmental order for module 11 is on record. The approval mechanism is the Ministry pilot-rule path
// (src/pilot-rules.ts, family CR): a Ministry operator proposes a version with its parameters, a different reviewer recommends, and a third
// person with a current authority instrument records the DEPARTMENT's decision (order reference, date, issuing authority). This system never
// decides on the department's behalf.
//
// Which value applies (ritualSettings below):
//   - an approved version recorded from a departmental order                → that version's parameters ("approved");
//   - an approved version recorded by synthetic accounts in local development → its parameters, labelled "approved-synthetic-fixture"
//     (used only to verify the mechanism locally; never production-eligible);
//   - otherwise the engineering default, labelled "demo-default" (development only).
// Production gate: in production every ritual write is refused (`ritual_rules_pending`) and the module cannot be activated until every rule
// has a non-synthetic approved version for the temple's district. Demo defaults are never production policy.
export const ritualsPolicyVersion = 'rituals-cr-v2';

// Fixed vocabularies (the rules choose subsets).
export const blackoutCategoryLabels: [string, string][] = [['grahana', 'Grahana (eclipse) closure'], ['shuddhi', 'Shuddhi or samprokshana'], ['festival-closure', 'Festival closure for regular sevas'],
  ['repairs', 'Repairs or renovation'], ['administrative', 'Administrative or court direction'], ['other', 'Other']];
export const cancelCategoryLabels: [string, string][] = [['priest-unavailable', 'Priest unavailable'], ['temple-closure', 'Temple closure'], ['scheduled-in-error', 'Scheduled in error'],
  ['devotee-request', 'Devotee request'], ['festival-change', 'Festival date changed'], ['other', 'Other']];
export const repeatLabels: [string, string][] = [['once', 'Once'], ['daily', 'Every day until'], ['weekly', 'Every week on the chosen weekdays until'],
  ['festival', 'On the days of a festival (utsava) from an approved calendar source'], ['tithi', 'On every occurrence of a tithi in the adopted panchanga until']];
export const weekdayLabels: [string, string][] = [['1', 'Mon'], ['2', 'Tue'], ['3', 'Wed'], ['4', 'Thu'], ['5', 'Fri'], ['6', 'Sat'], ['0', 'Sun']];
// Priest qualification codes (demo vocabulary; the department names the real ones, CR-5).
export const qualificationLabels: [string, string][] = [['agama-shaiva', 'Shaiva agama'], ['agama-pancharatra', 'Vaishnava agama (Pancharatra)'], ['agama-vaikhanasa', 'Vaishnava agama (Vaikhanasa)'],
  ['veda-rudram', 'Vedic recitation: Sri Rudram'], ['archane-sahasranama', 'Sahasranama archane'], ['homa', 'Homa'], ['utsava-procession', 'Utsava and procession rites']];
// Tithi names used by calendar sources (the 15 tithis of each paksha, plus purnima and amavasya).
export const tithiNames = ['prathama', 'dwitiya', 'tritiya', 'chaturthi', 'panchami', 'shashthi', 'saptami', 'ashtami', 'navami', 'dashami', 'ekadashi', 'dwadashi', 'trayodashi', 'chaturdashi',
  'purnima', 'amavasya'];
export const notifyEventLabels: [string, string][] = [['assigned', 'Priest assigned'], ['unassigned', 'Priest replaced (to the previous priest)'], ['rescheduled', 'Ritual moved to another time'],
  ['cancelled', 'Ritual cancelled'], ['refund_review', 'Refunds waiting for review after a cancellation']];
export const channelLabels: [string, string][] = [['in-app', 'In-app inbox'], ['sms', 'SMS (through the delivery adapter)']];
export const sourceKindLabels: [string, string][] = [['panchanga', 'Statewide panchanga (tithi and festival dates)'], ['utsava', 'Temple utsava calendar']];

// The effective settings (one value per parameter); the CR rules below each own a subset of these keys.
export type RitualSettings = {
  requireCatalogueApproval: boolean; allowStatewideAdopted: boolean;                                                   // CR-1
  minuteStep: number; minDuration: number; maxDuration: number; defaultDuration: number; horizonDays: number;           // CR-2
  maxOccurrencesPerSeries: number; repeats: string[]; clash: string;                                                    // CR-3
  blackoutHorizonDays: number; blackoutCategories: string[]; refuseBlackoutWhenScheduled: boolean;                       // CR-4
  requireQualifications: boolean; qualificationCodes: string[]; leadMayAssignSelf: boolean;                              // CR-5
  bufferMinutes: number; crossTemple: boolean;                                                                           // CR-6
  fulfilmentWindowDays: number; onBehalf: boolean;                                                                       // CR-7
  cancelCategories: string[]; refundOnCancel: boolean; closeSlotsOnCancel: boolean; rescheduleWithBookings: boolean;     // CR-8
  ministryWindowDays: number; ministryShowsPriests: boolean;                                                             // CR-9
  workerSeesTempleCalendar: boolean;                                                                                     // CR-10
  sourceKinds: string[]; requireAdoption: boolean;                                                                       // CR-11
  notifyEvents: string[]; channels: string[]; maxAttempts: number; backoffSeconds: number;                               // CR-12
};
type Spec = { label: string } & ({ type: 'int'; min: number; max: number } | { type: 'bool' } | { type: 'enum'; options: [string, string][] } | { type: 'list'; options: [string, string][]; minItems: number });
export type RitualRule = { id: string; title: string; rule: string; rationale: string; approver: string; parameters: Partial<Record<keyof RitualSettings, Spec>> };

export const ritualDefaults: RitualSettings = {
  requireCatalogueApproval: true, allowStatewideAdopted: true,
  minuteStep: 5, minDuration: 15, maxDuration: 480, defaultDuration: 60, horizonDays: 90,
  maxOccurrencesPerSeries: 31, repeats: ['once', 'daily', 'weekly', 'festival', 'tithi'], clash: 'refuse-series',
  blackoutHorizonDays: 365, blackoutCategories: blackoutCategoryLabels.map(([k]) => k), refuseBlackoutWhenScheduled: true,
  requireQualifications: true, qualificationCodes: qualificationLabels.map(([k]) => k), leadMayAssignSelf: true,
  bufferMinutes: 0, crossTemple: true,
  fulfilmentWindowDays: 7, onBehalf: true,
  cancelCategories: cancelCategoryLabels.map(([k]) => k), refundOnCancel: true, closeSlotsOnCancel: true, rescheduleWithBookings: false,
  ministryWindowDays: 30, ministryShowsPriests: false,
  workerSeesTempleCalendar: false,
  sourceKinds: ['panchanga', 'utsava'], requireAdoption: true,
  notifyEvents: notifyEventLabels.map(([k]) => k), channels: ['in-app', 'sms'], maxAttempts: 5, backoffSeconds: 60,
};

const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
export const ritualRules: RitualRule[] = [
  { id: 'CR-1', title: 'Who schedules, and which sevas',
    rule: 'The ritual lead schedules occurrences of the temple\'s own sevas that are approved in the catalogue (a local offering approved by the jurisdictional reviewer, or an adopted statewide definition that is still published). No tariff or active ticketing module is needed.',
    rationale: 'Rituals are performed whether or not devotees book; scheduling only approved sevas keeps the calendar consistent with the published catalogue.',
    approver: commissioner, parameters: { requireCatalogueApproval: { label: 'Only catalogue-approved sevas', type: 'bool' }, allowStatewideAdopted: { label: 'Adopted statewide sevas may be scheduled', type: 'bool' } } },
  { id: 'CR-2', title: 'Time rules',
    rule: 'Asia/Kolkata wall-clock dates and times; start in fixed minute steps; a ritual lasts between a minimum and a maximum and ends the day it starts; never in the past; at most a horizon ahead.',
    rationale: 'Temple timings are local; a bounded horizon keeps the calendar reviewable and matches the slot planning window.',
    approver: 'Executive officer of each temple, within limits set by the ' + commissioner,
    parameters: { minuteStep: { label: 'Start-time step (minutes)', type: 'int', min: 1, max: 60 }, minDuration: { label: 'Shortest ritual (minutes)', type: 'int', min: 5, max: 240 },
      maxDuration: { label: 'Longest ritual (minutes)', type: 'int', min: 15, max: 720 }, defaultDuration: { label: 'Default duration (minutes)', type: 'int', min: 5, max: 720 },
      horizonDays: { label: 'Scheduling horizon (days)', type: 'int', min: 7, max: 400 } } },
  { id: 'CR-3', title: 'Recurrence',
    rule: 'Once, daily, weekly on chosen weekdays, on the days of a festival, or on every occurrence of a tithi, until an end date; a maximum number of occurrences per request; blackout days are skipped; a clash with an existing occurrence of the same seva at the same start refuses the whole request.',
    rationale: 'Bounded series keep a mistake small; refusing on clash avoids silent partial schedules.',
    approver: commissioner,
    parameters: { maxOccurrencesPerSeries: { label: 'Occurrences per request', type: 'int', min: 1, max: 120 },
      repeats: { label: 'Repeat kinds allowed', type: 'list', options: repeatLabels, minItems: 1 },
      clash: { label: 'On a clash', type: 'enum', options: [['refuse-series', 'Refuse the whole request'], ['skip-day', 'Skip the clashing day']] } } },
  { id: 'CR-4', title: 'Blackout dates',
    rule: 'The executive officer declares a whole-day temple blackout with a category and reason, up to a horizon ahead; refused while rituals are still scheduled that day (cancel them first); lifted with a reason.',
    rationale: 'Closures (grahana, shuddhi, court directions) must stop scheduling and must not silently drop rituals already planned.',
    approver: 'Executive officer of each temple; categories by the ' + commissioner,
    parameters: { blackoutHorizonDays: { label: 'Blackout horizon (days)', type: 'int', min: 30, max: 730 },
      blackoutCategories: { label: 'Blackout categories', type: 'list', options: blackoutCategoryLabels, minItems: 1 },
      refuseBlackoutWhenScheduled: { label: 'Refuse a blackout on a day with scheduled rituals', type: 'bool' } } },
  { id: 'CR-5', title: 'Priest eligibility and qualifications',
    rule: 'A priest is eligible when their current assignment at the same temple carries ritual.fulfil for the whole ritual, and they hold every qualification the seva requires (recorded by the executive officer, verified by a different staff-assignment approver, not revoked, valid on the ritual day).',
    rationale: 'Agama and sampradaya requirements differ by seva and temple; two-person verification keeps the qualification register trustworthy.',
    approver: commissioner + ', on the advice of the agama experts the department names',
    parameters: { requireQualifications: { label: 'Check seva qualifications', type: 'bool' },
      qualificationCodes: { label: 'Qualification codes in use', type: 'list', options: qualificationLabels, minItems: 1 },
      leadMayAssignSelf: { label: 'The ritual lead may assign themselves', type: 'bool' } } },
  { id: 'CR-6', title: 'Overlap',
    rule: 'A priest never holds two rituals whose times overlap, at the same temple or at another temple where they also serve, with a buffer between rituals. Another temple\'s ritual is never disclosed: the refusal only says the priest is unavailable elsewhere.',
    rationale: 'Priests serve several temples; double booking harms the ritual; tenant privacy forbids showing another temple\'s calendar.',
    approver: commissioner,
    parameters: { bufferMinutes: { label: 'Buffer between rituals (minutes)', type: 'int', min: 0, max: 180 }, crossTemple: { label: 'Check other temples too', type: 'bool' } } },
  { id: 'CR-7', title: 'Fulfilment',
    rule: 'Recorded once by the assigned priest, or by the ritual lead on their behalf with a note, from the start until a window after the end; never edited. Rituals past their end with no outcome are listed as overdue.',
    rationale: 'A short window keeps the record contemporaneous; recording on behalf covers priests without a device.',
    approver: 'Executive officer of each temple', parameters: { fulfilmentWindowDays: { label: 'Recording window after the end (days)', type: 'int', min: 0, max: 60 },
      onBehalf: { label: 'The ritual lead may record on the priest\'s behalf', type: 'bool' } } },
  { id: 'CR-8', title: 'Cancellation, rescheduling, devotee bookings and refunds',
    rule: 'The ritual lead cancels with a category and reason. Devotee booking slots of the same seva that overlap the ritual are closed, and every paid booking on them gets a full refund request in the existing refund workflow (decided by an independent finance approver, paid through the payment adapter). A ritual with paid bookings cannot be moved to another time; it is cancelled and rebooked.',
    rationale: 'Devotees must not lose money when the temple cancels; the existing refund approval keeps the two-person control on payouts.',
    approver: commissioner + ' with the finance officer the department names',
    parameters: { cancelCategories: { label: 'Cancellation categories', type: 'list', options: cancelCategoryLabels, minItems: 1 },
      refundOnCancel: { label: 'Open refund requests for paid bookings', type: 'bool' }, closeSlotsOnCancel: { label: 'Close the matching booking slots', type: 'bool' },
      rescheduleWithBookings: { label: 'Allow moving a ritual that has paid bookings', type: 'bool' } } },
  { id: 'CR-9', title: 'Ministry oversight',
    rule: 'Ministry readers with state or jurisdiction oversight see, read only and for temples in their scope, counts and occurrence lists for a window around today, blackout days by category, and never free-text reasons or (unless allowed) priest identities.',
    rationale: 'Oversight needs volumes and exceptions, not personal data.',
    approver: commissioner, parameters: { ministryWindowDays: { label: 'Window around today (days)', type: 'int', min: 7, max: 120 }, ministryShowsPriests: { label: 'Show priest identities', type: 'bool' } } },
  { id: 'CR-10', title: 'Temple visibility',
    rule: 'Ritual workers see only the rituals assigned to them; the ritual lead, executive officer, temple operations readers and auditors see the whole temple calendar.',
    rationale: 'Least privilege for staff who only perform rituals.',
    approver: 'Executive officer of each temple', parameters: { workerSeesTempleCalendar: { label: 'Ritual workers see the whole temple calendar', type: 'bool' } } },
  { id: 'CR-11', title: 'Panchanga and utsava calendar sources',
    rule: 'Tithi and festival dates come only from approved calendar sources: a statewide panchanga imported by a Ministry operator and approved by a different registry approver, adopted by the temple\'s executive officer; or a temple utsava calendar submitted by the executive officer and approved by the jurisdictional reviewer. Every occurrence scheduled from a source keeps its provenance (source number, edition, checksum, entry).',
    rationale: 'Festival dates drive many rituals and bookings; provenance makes every date traceable to an approved source.',
    approver: commissioner + ' (statewide panchanga) and the jurisdictional reviewer (temple utsava)',
    parameters: { sourceKinds: { label: 'Source kinds accepted', type: 'list', options: sourceKindLabels, minItems: 1 }, requireAdoption: { label: 'Temples must adopt a panchanga edition', type: 'bool' } } },
  { id: 'CR-12', title: 'Notifications',
    rule: 'Assignment, replacement, rescheduling and cancellation are notified to the priests concerned, and refunds opened by a cancellation to the temple\'s refund approvers, in the in-app inbox and (where configured) through the delivery adapter, at most once per change, retried with backoff up to a limit.',
    rationale: 'Priests must know about changes in time; deduplication avoids repeated messages on retries.',
    approver: 'Executive officer of each temple; channels by the ' + commissioner,
    parameters: { notifyEvents: { label: 'Events notified', type: 'list', options: notifyEventLabels, minItems: 0 }, channels: { label: 'Channels', type: 'list', options: channelLabels, minItems: 1 },
      maxAttempts: { label: 'Delivery attempts', type: 'int', min: 1, max: 20 }, backoffSeconds: { label: 'First retry after (seconds)', type: 'int', min: 5, max: 3600 } } },
];
export const ritualRuleIds = ritualRules.map(r => r.id);
// Shown on the pages: every rule with its proposed value (none is approved by the department).
export const ritualsPending = ritualRules.map(r => ({ id: r.id, rule: r.rule }));

// Validate and complete a proposed parameter set for one rule: every parameter of the rule, missing ones take the proposed default.
export function validateRitualParameters(ruleId: string, raw: Record<string, unknown>): { parameters: Record<string, string | number | boolean | string[]> } | { error: string; field?: string } {
  const rule = ritualRules.find(r => r.id === ruleId);
  if (!rule) return { error: 'invalid_rule' };
  const out: Record<string, string | number | boolean | string[]> = {};
  for (const [key, spec] of Object.entries(rule.parameters) as [keyof RitualSettings, Spec][]) {
    const v = raw[key], d = ritualDefaults[key];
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
  if (ruleId === 'CR-2') {
    const p = out as unknown as RitualSettings;
    if (p.minDuration > p.maxDuration || p.defaultDuration < p.minDuration || p.defaultDuration > p.maxDuration || p.defaultDuration % p.minuteStep) return { error: 'invalid_parameters', field: 'defaultDuration' };
  }
  if (ruleId === 'CR-3' && !(out.repeats as string[]).includes('once')) return { error: 'invalid_parameters', field: 'repeats' };
  return { parameters: out };
}

export type RuleSource = { state: 'approved' | 'approved-synthetic-fixture' | 'demo-default'; version?: number; orderReference?: string; orderDate?: string; authority?: string };
type ApprovedVersion = { rule: string; version: number; status: string; parameters?: Record<string, unknown>; synthetic?: boolean; decision?: { orderReference: string; orderDate: string; authority: string } };
// A recorded approval counts as departmental only when it was recorded by real (non-synthetic) accounts.
export const departmental = (v: ApprovedVersion) => v.status === 'approved' && !v.synthetic && !/^SYNTHETIC/i.test(v.decision?.orderReference ?? '');
// Effective settings from the approved versions of one district (the latest approved version of each rule).
export function ritualSettings(approved: ApprovedVersion[], production: boolean) {
  const settings = { ...ritualDefaults } as Record<string, unknown>;
  const sources: Record<string, RuleSource> = {};
  const missing: string[] = [];
  for (const rule of ritualRules) {
    const v = approved.filter(x => x.rule === rule.id && x.status === 'approved').sort((a, b) => b.version - a.version)[0];
    const usable = v && (departmental(v) || !production);
    if (!v || !departmental(v)) missing.push(rule.id);
    if (usable) {
      const checked = validateRitualParameters(rule.id, (v.parameters ?? {}) as Record<string, unknown>);
      if ('parameters' in checked) Object.assign(settings, checked.parameters);
      sources[rule.id] = { state: departmental(v) ? 'approved' : 'approved-synthetic-fixture', version: v.version, ...(v.decision ? { orderReference: v.decision.orderReference, orderDate: v.decision.orderDate, authority: v.decision.authority } : {}) };
    } else sources[rule.id] = { state: 'demo-default' };
  }
  return { settings: settings as RitualSettings, sources, missing, productionReady: missing.length === 0, policy: { version: ritualsPolicyVersion,
    source: missing.length === 0 ? 'approved' as const : Object.values(sources).some(s => s.state !== 'demo-default') ? 'mixed' as const : 'demo-default' as const } };
}

// Role permissions (Identity & Access catalogue in src/roles.ts; no new roles or permissions).
export const ritualsPolicy = {
  version: ritualsPolicyVersion, timeZone: 'Asia/Kolkata',
  permissions: {
    // The ritual lead schedules, reschedules, assigns priests and cancels.
    schedule: 'ritual.schedule.propose', assign: 'ritual.schedule.propose', cancel: 'ritual.schedule.propose',
    fulfil: 'ritual.fulfil',
    // Temple calendar configuration (blackouts, panchanga adoption, temple utsava sources, seva qualification requirements).
    blackout: 'slot.configure', configure: 'slot.configure',
    // Priest qualifications: recorded by a staff-assignment proposer, verified by a different staff-assignment approver.
    qualifyRecord: 'staff.assignment.propose', qualifyVerify: 'staff.assignment.approve',
    // Statewide panchanga sources: Ministry registry operator proposes, a different registry approver decides; temple utsava sources are
    // approved by the jurisdictional catalogue reviewer.
    sourcePropose: 'registry.propose', sourceApprove: 'registry.approve', utsavaApprove: 'catalogue.offering.review',
    read: ['ritual.schedule.propose', 'slot.configure', 'temple.operations.read', 'audit.read'],
    assigned: ['ritual.work.read'],
    // Refund approvers of the temple are notified when a cancellation opens refunds.
    refundApprove: 'refund.approve',
    refundCheck: 'verify.refunds',
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read'],
  },
};
export type RitualsPolicy = typeof ritualsPolicy;
