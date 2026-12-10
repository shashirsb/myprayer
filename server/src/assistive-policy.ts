// Assistive helper rules AI-1 … AI-3 (SH-05, pre-GCP batch 11). The blueprint's list of AI helpers was not available to engineering; Shashi chose
// (2026-12-10) a helper framework with two PROVISIONAL helpers (grievance triage and duplicate-complaint suggestions) until the list is confirmed.
// Every value below is a proposed engineering default with its rationale and the approver the department must name; none is approved. Family
// AI on the pilot-rule path; production refuses helper runs (`assistive_rules_pending`) until each rule has a departmental approved version.
import { ruleFamily } from './rule-family.ts';
import type { FamilyRule } from './rule-family.ts';

export const helperLabels: [string, string][] = [['grievance-triage', 'Grievance triage: suggested category and priority'], ['grievance-duplicates', 'Duplicate complaints: open cases that look the same']];
export type AssistiveSettings = {
  enabledHelpers: string[]; minimumAccuracyPercent: number;        // AI-1
  suggestionExpiryDays: number;                                    // AI-2
  duplicateSimilarityPercent: number; duplicateWindowDays: number; // AI-3
};
const commissioner = 'the Commissioner, Hindu Religious Institutions and Charitable Endowments, with the department\'s IT and data-protection officers (or the officers the department names)';
export const assistiveDefaults: AssistiveSettings = {
  enabledHelpers: helperLabels.map(([k]) => k), minimumAccuracyPercent: 80,
  suggestionExpiryDays: 7,
  duplicateSimilarityPercent: 50, duplicateWindowDays: 14,
};
export const assistiveRules: FamilyRule<AssistiveSettings>[] = [
  { id: 'AI-1', title: 'Which helpers run, and how good they must be',
    rule: 'Only the listed helpers run. Each is measured on the labelled synthetic evaluation set shipped with its version; a helper whose accuracy is below the set percentage is refused. A new helper version is measured again before it runs.',
    rationale: 'A suggestion staff learn to trust must be measured before use, and measured again whenever it changes.', approver: commissioner,
    parameters: { enabledHelpers: { label: 'Helpers enabled', type: 'list', options: helperLabels, minItems: 0 }, minimumAccuracyPercent: { label: 'Minimum accuracy on the labelled set (%)', type: 'int', min: 50, max: 100 } } },
  { id: 'AI-2', title: 'Staff review of every suggestion',
    rule: 'A suggestion changes nothing by itself. Staff who may do the work accept, override (with the value they chose and a reason) or dismiss it; an undecided suggestion expires after the set days. Decisions are kept to measure the helper in use.',
    rationale: 'The decision stays with an accountable person; recorded overrides show where the helper is wrong.', approver: commissioner,
    parameters: { suggestionExpiryDays: { label: 'Undecided suggestions expire after (days)', type: 'int', min: 1, max: 30 } } },
  { id: 'AI-3', title: 'What a helper may read',
    rule: 'A helper reads only records of the temple of the person running it, and only the text the task needs: phone numbers, e-mail addresses and names are removed first. Nothing leaves the server; no outside model is called. Duplicate suggestions compare open cases received within the set days and above the set similarity.',
    rationale: 'Complaint text can hold personal details; a local, temple-scoped helper with redacted input keeps them where they are.', approver: commissioner,
    parameters: { duplicateSimilarityPercent: { label: 'Duplicate similarity (%)', type: 'int', min: 20, max: 95 }, duplicateWindowDays: { label: 'Compare cases received within (days)', type: 'int', min: 1, max: 90 } } },
];
export const assistiveFamily = ruleFamily('AI', 'assistive-ai-v1', assistiveRules, assistiveDefaults);
