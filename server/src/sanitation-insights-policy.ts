// Sanitation reporting rules SX-1 and SX-2 (pre-GCP batch 8, M12-01): the repeat-failure metric and the location report. Every value is a PROPOSED
// engineering default with a rationale and the approver the department must name; none is approved. Family SX on the Ministry pilot-rule path
// (src/pilot-rules.ts through src/extra-rule-families.ts). These are reads, so production does not refuse them: until the department decides,
// every report states that its thresholds are proposed values (and which rules are missing), and the repeat-failure notices are not sent.
import { ruleFamily } from './rule-family.ts';
import type { FamilyRule } from './rule-family.ts';

export const repeatScopeLabels: [string, string][] = [['inspection', 'First inspections'], ['reinspection', 'Reinspections']];
export type SanitationInsightSettings = {
  repeatThreshold: number; repeatWindowDays: number; repeatScopes: string[]; notifyOnRepeat: boolean;   // SX-1
  locationReportMaxDays: number; ministryShowsLocations: boolean; minRoundsForRate: number;              // SX-2
};
export const sanitationInsightDefaults: SanitationInsightSettings = {
  repeatThreshold: 2, repeatWindowDays: 30, repeatScopes: ['inspection', 'reinspection'], notifyOnRepeat: true,
  locationReportMaxDays: 92, ministryShowsLocations: true, minRoundsForRate: 1,
};
const commissioner = 'the Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
export const sanitationInsightRules: FamilyRule<SanitationInsightSettings>[] = [
  { id: 'SX-1', title: 'Repeat failures',
    rule: 'A checklist item of one area that fails in at least a threshold number of different rounds within a rolling window (first inspections and, when chosen, reinspections) is a repeat failure. The temple report and the Ministry drill-down count repeat failures per area and location; supervisors and the executive officer are told once per repeat in the in-app inbox.',
    rationale: 'A defect that keeps coming back points to a cause that cleaning alone does not fix (a leak, a missing bin, an under-staffed shift).',
    approver: 'Executive officer of each temple, within limits set by ' + commissioner,
    parameters: { repeatThreshold: { label: 'Failures that make a repeat', type: 'int', min: 2, max: 10 }, repeatWindowDays: { label: 'Rolling window (days)', type: 'int', min: 7, max: 180 },
      repeatScopes: { label: 'Inspections counted', type: 'list', options: repeatScopeLabels, minItems: 1 }, notifyOnRepeat: { label: 'Tell supervisors about a new repeat', type: 'bool' } } },
  { id: 'SX-2', title: 'Location report',
    rule: 'Temple readers see, for a bounded window, every location (the place named on its areas) with its areas, rounds due, submitted, late and missed, first-time pass rate, failed items by severity, open and overdue actions, rooms on hold and repeat failures, with an export. Ministry readers in scope see the same figures per location, without names, notes or photos.',
    rationale: 'Supervisors plan by place (a prakara, a queue complex, a guest block), not by checklist.',
    approver: commissioner,
    parameters: { locationReportMaxDays: { label: 'Longest report window (days)', type: 'int', min: 7, max: 366 }, ministryShowsLocations: { label: 'Ministry sees location names', type: 'bool' },
      minRoundsForRate: { label: 'Inspections needed before a pass rate is shown', type: 'int', min: 1, max: 50 } } },
];
export const sanitationInsightFamily = ruleFamily('SX', 'sanitation-sx-v1', sanitationInsightRules, sanitationInsightDefaults);
