// Ritual operations rules RX-1 … RX-5 (pre-GCP batch 8): M11-02 partial-day blackouts and synthetic priest remuneration; M11-03 endowment sevas,
// seva materials and the promised-versus-performed report. Every value is a PROPOSED engineering default with a rationale and the approver the
// department must name; none is approved. Family RX on the Ministry pilot-rule path (src/pilot-rules.ts through src/extra-rule-families.ts);
// production refuses every write of src/ritual-ops.ts (`ritual_ops_rules_pending`) until each rule has a departmental approved version for the
// temple's district. The account codes below are a synthetic mapping for local verification, not the department's chart of accounts.
import { blackoutCategoryLabels } from './rituals-policy.ts';
import { ruleFamily } from './rule-family.ts';
import type { FamilyRule } from './rule-family.ts';

export type RitualOpsSettings = {
  windowsAllowed: boolean; windowMinMinutes: number; windowsPerDay: number; windowCategories: string[]; refuseWindowWhenScheduled: boolean;   // RX-1
  remunerationEnabled: boolean; maxRateRupees: number; onBehalfPayable: boolean; payoutMaxAttempts: number; payoutBackoffSeconds: number;       // RX-2
  endowmentHorizonDays: number; endowmentShiftDays: number; recordPerformanceOnFulfil: boolean;                                                // RX-3
  materialsTracked: boolean; materialVariancePercent: number; issueBeforeStartHours: number;                                                   // RX-4
  reportMaxDays: number; ministryShowsSevaNames: boolean;                                                                                       // RX-5
};
export const ritualOpsDefaults: RitualOpsSettings = {
  windowsAllowed: true, windowMinMinutes: 15, windowsPerDay: 4, windowCategories: blackoutCategoryLabels.map(([k]) => k), refuseWindowWhenScheduled: true,
  remunerationEnabled: true, maxRateRupees: 5000, onBehalfPayable: true, payoutMaxAttempts: 5, payoutBackoffSeconds: 60,
  endowmentHorizonDays: 90, endowmentShiftDays: 7, recordPerformanceOnFulfil: true,
  materialsTracked: true, materialVariancePercent: 10, issueBeforeStartHours: 48,
  reportMaxDays: 92, ministryShowsSevaNames: true,
};
const commissioner = 'the Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
export const ritualOpsRules: FamilyRule<RitualOpsSettings>[] = [
  { id: 'RX-1', title: 'Partial-day blackouts',
    rule: 'The executive officer may close the temple to rituals for part of a day (a time window with a category and reason, at least a minimum length, a limited number per day); no ritual may be scheduled or moved into a window; a window is refused while scheduled rituals overlap it (cancel or move them first); it is lifted with a reason. A whole-day blackout still covers the whole day.',
    rationale: 'Grahana, abhisheka for the main deity and processions close the sanctum for hours, not days; refusing over scheduled rituals keeps them from being silently dropped.',
    approver: 'Executive officer of each temple; categories by ' + commissioner,
    parameters: { windowsAllowed: { label: 'Partial-day blackouts allowed', type: 'bool' }, windowMinMinutes: { label: 'Shortest window (minutes)', type: 'int', min: 5, max: 720 },
      windowsPerDay: { label: 'Windows per day', type: 'int', min: 1, max: 12 }, windowCategories: { label: 'Window categories', type: 'list', options: blackoutCategoryLabels, minItems: 1 },
      refuseWindowWhenScheduled: { label: 'Refuse a window over scheduled rituals', type: 'bool' } } },
  { id: 'RX-2', title: 'Priest remuneration (synthetic payouts only)',
    rule: 'The executive officer proposes a per-performance rate for a seva from a date; a finance approver (not the proposer, with an authority instrument covering the amount) approves it. Each month the accountant prepares a statement per priest from the rituals they fulfilled (or that were recorded on their behalf, when allowed) at the rate in force on the ritual day; every ritual is paid at most once. A finance approver who is neither the preparer nor the priest approves; the accountant releases the payout, which is idempotent by statement and retried with backoff; a paid statement posts one journal entry.',
    rationale: 'Remuneration follows the fulfilment record; two-person control on rates and payouts; one claim per ritual prevents double payment.',
    approver: commissioner + ' with the finance officer the department names',
    parameters: { remunerationEnabled: { label: 'Remuneration statements enabled', type: 'bool' }, maxRateRupees: { label: 'Highest rate per performance (rupees)', type: 'int', min: 1, max: 100000 },
      onBehalfPayable: { label: 'Pay rituals recorded on the priest\'s behalf', type: 'bool' }, payoutMaxAttempts: { label: 'Payout attempts', type: 'int', min: 1, max: 20 },
      payoutBackoffSeconds: { label: 'First payout retry after (seconds)', type: 'int', min: 5, max: 3600 } } },
  { id: 'RX-3', title: 'Endowment sevas',
    rule: 'The ritual lead links a funded endowment of the temple (module 5) to one of its approved sevas at a fixed time; the endowment\'s yearly or monthly obligation days within a horizon are scheduled as rituals through the normal calendar rules; a due day that is blacked out moves to the next open day within a limit, and is otherwise reported as not scheduled; a fulfilled ritual is recorded as a performance of the endowment, once per day.',
    rationale: 'Endowment donors are promised the seva in perpetuity; scheduling from the obligation and recording performance from fulfilment makes the promise auditable.',
    approver: commissioner,
    parameters: { endowmentHorizonDays: { label: 'Schedule endowment days this far ahead (days)', type: 'int', min: 7, max: 400 },
      endowmentShiftDays: { label: 'Move a blacked-out due day by at most (days)', type: 'int', min: 0, max: 30 },
      recordPerformanceOnFulfil: { label: 'Record the endowment performance when the ritual is fulfilled', type: 'bool' } } },
  { id: 'RX-4', title: 'Seva materials',
    rule: 'The executive officer keeps, per seva, the materials one performance needs (stores items and quantities). The storekeeper issues materials for a scheduled ritual from a stores lot (quality-passed, not expired, enough at the location), up to a window before the start; the requirement of the coming rituals is forecast; issues beyond the standard by more than a tolerance are flagged.',
    rationale: 'Pooja materials are temple stock; issuing against the ritual keeps stores and rituals reconciled and shows waste.',
    approver: 'Executive officer of each temple',
    parameters: { materialsTracked: { label: 'Track seva materials', type: 'bool' }, materialVariancePercent: { label: 'Flag issues above the standard by (percent)', type: 'int', min: 0, max: 200 },
      issueBeforeStartHours: { label: 'Issue no earlier than (hours before the start)', type: 'int', min: 1, max: 720 } } },
  { id: 'RX-5', title: 'Promised-versus-performed reporting',
    rule: 'Temple readers see, for a bounded window, every promised ritual (scheduled occurrences and endowment obligation days) against what was performed, cancelled (by category), overdue or missed, per seva and per endowment, with an export. Ministry readers in scope see the counts per temple, never priests or donors.',
    rationale: 'The department and donors need to know that what the temple promised was performed.',
    approver: commissioner,
    parameters: { reportMaxDays: { label: 'Longest report window (days)', type: 'int', min: 7, max: 366 }, ministryShowsSevaNames: { label: 'Ministry sees seva names', type: 'bool' } } },
];
export const ritualOpsFamily = ruleFamily('RX', 'ritual-ops-rx-v1', ritualOpsRules, ritualOpsDefaults,
  (id, p) => id === 'RX-1' && (p.windowMinMinutes as number) % 5 ? 'windowMinMinutes' : null);

// Synthetic journal mapping (local verification only; the department's chart of accounts decides the real codes).
export const ritualAccounts = { remuneration: { debit: ['5310', 'Priest remuneration (seva performances)'], credit: ['1120', 'Bank: payout account'] } } as const;
export const ritualMapVersion = 'rx-map-v1-synthetic';

export const ritualOpsPermissions = {
  windows: 'slot.configure', rateDraft: 'slot.configure', materialsProfile: 'slot.configure',
  rateApprove: 'adjustment.approve', statementPrepare: 'finance.reconcile', statementApprove: 'adjustment.approve', payoutRelease: 'contract.payment.release',
  endowment: 'ritual.schedule.propose', issue: 'stores.issue.record',
  read: ['ritual.schedule.propose', 'slot.configure', 'temple.operations.read', 'audit.read', 'finance.reconcile'],
  ownStatements: 'ritual.work.read',
  ministry: ['oversight.state.read', 'oversight.jurisdiction.read'],
};
