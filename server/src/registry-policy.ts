// Temple registry rules RG-1 … RG-3 (M02-01, M02-02, M02-03; pre-GCP batch 7): module dependencies, bilingual temple identity publication and
// rollback, and the impact of suspending or retiring a module on dated commitments. Every value is a PROPOSED engineering default with a rationale
// and the approver the department must name; none is approved. Family RG on the Ministry pilot-rule path (src/pilot-rules.ts); production refuses
// the gated actions (`registry_rules_pending`) until each rule has a departmental approved version for the temple's district.
import { ruleFamily } from './rule-family.ts';
import type { FamilyRule } from './rule-family.ts';

// "a>b": module a can be active only while module b is active at the same temple (ticketing is the registry's own module).
export const dependencyLabels: [string, string][] = [
  ['rituals>ticketing', 'Rituals need ticketing (seva bookings are sold through it)'],
  ['festivals>sanitation', 'Festival control needs sanitation (festival sanitation requests)'],
  ['tenders>governance', 'Tenders and works need governance (committee approval of awards)'],
  ['heritage>governance', 'Jewellery and heritage needs governance (committee decisions and court holds)'],
  ['scholarships>education', 'Scholarships need religious education (the courses and students)'],
];
export const languageLabels: [string, string][] = [['en', 'English'], ['kn', 'Kannada'], ['ta', 'Tamil'], ['te', 'Telugu'], ['hi', 'Hindi']];
export type RegistrySettings = {
  dependencies: string[];                                                                                   // RG-1
  languages: string[]; identityApproverIndependent: boolean; rollbackNeedsApproval: boolean;               // RG-2
  impactAckRequired: boolean; assessmentValidHours: number; retireWithFutureCommitments: boolean;           // RG-3
};
const commissioner = 'the Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
// Defaults keep every module decision working as before until the department decides: no dependency is enforced (the five above are shown to the
// executive officer and the Ministry as recommended) and the impact acknowledgement is advisory. Retirement with future commitments is refused.
export const recommendedDependencies = dependencyLabels.map(([k]) => k);
export const registryDefaults: RegistrySettings = {
  dependencies: [],
  languages: ['en', 'kn'], identityApproverIndependent: true, rollbackNeedsApproval: true,
  impactAckRequired: false, assessmentValidHours: 72, retireWithFutureCommitments: false,
};
export const registryRules: FamilyRule<RegistrySettings>[] = [
  { id: 'RG-1', title: 'Module dependencies',
    rule: 'A module is activated only while every module it depends on is active at the temple, and a module is suspended or retired only after the modules that depend on it are. The executive officer sees the dependencies, the setup still missing and the effect of activation before requesting a module; the Ministry decides as before.',
    rationale: 'A module that relies on another (seva bookings on ticketing, tender awards on committees) loses part of its function when the other is off. Proposed: the department names which of the five recommended dependencies are binding; until then none is enforced and all five are shown as recommended.', approver: commissioner,
    parameters: { dependencies: { label: 'Dependencies in force', type: 'list', options: dependencyLabels, minItems: 0 } } },
  { id: 'RG-2', title: 'Bilingual temple identity, publication and rollback',
    rule: 'The temple\'s public identity (names of the temple, its campuses and shrines, and the presiding deities) is published in every required language. The executive officer drafts a version; a Ministry registry approver other than the drafter publishes it. A published version is never edited; rolling back publishes an earlier version again as a new version, with a reason and (if the rule says so) the same approval.',
    rationale: 'Devotees read the temple in their language, and a wrong public identity must be reversible without losing what was published.', approver: commissioner + ' with the department\'s official-language cell',
    parameters: { languages: { label: 'Required languages', type: 'list', options: languageLabels, minItems: 1 }, identityApproverIndependent: { label: 'Approver differs from drafter', type: 'bool' },
      rollbackNeedsApproval: { label: 'Rollback needs approval', type: 'bool' } } },
  { id: 'RG-3', title: 'Suspension and retirement impact on commitments',
    rule: 'Before a module is suspended or retired, the dated commitments it holds from today (room bookings, ritual occurrences, amenity appointments and service bookings, hall programmes, festivals) are assessed and the assessment is acknowledged by the Ministry; a decision is refused if the commitments changed since or the assessment is too old. A module is not retired while it still holds future commitments unless the rule says so. On reactivation, the commitments that fell inside the suspension are listed for follow-up.',
    rationale: 'Turning a module off strands people who booked; the department should see who before deciding and follow up after. Proposed: the assessment is always shown and recorded; requiring it before a decision with commitments (recommended: on) is switched on by the department once Ministry staff use the impact step.', approver: commissioner,
    parameters: { impactAckRequired: { label: 'Impact assessment must be acknowledged', type: 'bool' }, assessmentValidHours: { label: 'Assessment valid for (hours)', type: 'int', min: 1, max: 720 },
      retireWithFutureCommitments: { label: 'Allow retirement with future commitments', type: 'bool' } } },
];
export const registryFamily = ruleFamily('RG', 'registry-rg-v1', registryRules, registryDefaults);
