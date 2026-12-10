// Governance automation rules GA-1 … GA-4 (M17-01, M17-02, M17-03; pre-GCP batch 7): automatic budget actuals from posted journals and issued
// payroll, evidence-to-mart reconciliation, payroll receiver reconciliation, and court-order holds on records in other modules. Every value is a
// PROPOSED engineering default with a rationale and the approver the department must name; none is approved. Family GA on the Ministry
// pilot-rule path (src/pilot-rules.ts); production refuses the gated actions (`governance_automation_rules_pending`) until each has a
// departmental approved version for the temple's district.
import { ruleFamily } from './rule-family.ts';
import type { FamilyRule } from './rule-family.ts';

export const journalSourceLabels: [string, string][] = [['journal', 'Hospitality and seva journal'], ['amenityJournal', 'Pilgrim amenities journal'], ['estateJournal', 'Estate and lease journal'],
  ['instJournal', 'Institutional extensions journal'], ['heritageJournal', 'Heritage write-off and claims journal']];
export const holdKindLabels: [string, string][] = [['asset', 'Registered assets (valuation, disposal and transfer)'], ['committee', 'Committees (proposals and signing)'],
  ['property', 'Estate properties (reported; enforced by the estate module)'], ['lease', 'Leases (reported; enforced by the estate module)']];
export type GovernanceAutomationSettings = {
  autoActuals: boolean; actualJournals: string[];                                                            // GA-1
  martToleranceEvents: number; martCheckDays: number;                                                         // GA-2
  receiverMaxAttempts: number; rejectedRowsNeedApprover: boolean; receiverTotalsMustMatch: boolean;           // GA-3
  holdKinds: string[];                                                                                        // GA-4
};
const commissioner = 'the Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
export const governanceAutomationDefaults: GovernanceAutomationSettings = {
  autoActuals: true, actualJournals: journalSourceLabels.map(([k]) => k),
  martToleranceEvents: 0, martCheckDays: 1,
  receiverMaxAttempts: 3, rejectedRowsNeedApprover: true, receiverTotalsMustMatch: true,
  holdKinds: holdKindLabels.map(([k]) => k),
};
export const governanceAutomationRules: FamilyRule<GovernanceAutomationSettings>[] = [
  { id: 'GA-1', title: 'Automatic budget actuals',
    rule: 'Actual spending against an approved budget line is taken from posted journal entries of the temple within the budget period, for the account codes the accountant maps to that line (net debits), Each entry is counted once per line; manual actuals stay possible with a source reference.',
    rationale: 'Actuals copied by hand drift from the books; reading the posted journals keeps the budget view and the accounts on the same numbers.', approver: commissioner,
    parameters: { autoActuals: { label: 'Collect actuals automatically', type: 'bool' }, actualJournals: { label: 'Journals read', type: 'list', options: journalSourceLabels, minItems: 1 } } },
  { id: 'GA-2', title: 'Governance evidence and reporting-mart reconciliation',
    rule: 'Every governance and staffing evidence event of a temple must reach the reporting mart (ClickHouse) unchanged. A reconciliation compares the chain with the mart; more missing or altered events than the tolerance marks the run as an exception for the auditor.',
    rationale: 'The Ministry reads governance figures from the mart; a gap or alteration must be visible before anyone relies on it.', approver: commissioner + ' with the department\'s IT security officer',
    parameters: { martToleranceEvents: { label: 'Missing or altered events tolerated', type: 'int', min: 0, max: 100 }, martCheckDays: { label: 'Check at least every (days)', type: 'int', min: 1, max: 31 } } },
  { id: 'GA-3', title: 'Payroll receiver reconciliation',
    rule: 'An issued payroll export is sent to the payroll receiver (simulated until the department names one) at most the set number of attempts. The receiver\'s acknowledgement is reconciled row by row and in total against the export; rows the receiver rejects, and any totals mismatch, are exceptions that a finance approver other than the sender resolves.',
    rationale: 'A file accepted only in part silently drops people from payroll; row-level reconciliation makes the gap visible and owned.', approver: commissioner + ' with the department\'s finance officer',
    parameters: { receiverMaxAttempts: { label: 'Send attempts', type: 'int', min: 1, max: 10 }, rejectedRowsNeedApprover: { label: 'Exceptions resolved by a different finance approver', type: 'bool' }, receiverTotalsMustMatch: { label: 'Totals must match exactly', type: 'bool' } } },
  { id: 'GA-4', title: 'Court-order holds across modules',
    rule: 'While a court order linked to a record is stayed (a status-quo direction), the record is held: the listed modules refuse changes to it (asset valuation, disposal and transfer; committee proposals and signing) until the order is lifted, vacated or disposed of.',
    rationale: 'A stay recorded in governance must bind the module where the record is changed, or the department breaches the court\'s status quo without knowing it.', approver: commissioner + ' on the advice of the department\'s legal officer',
    parameters: { holdKinds: { label: 'Records held', type: 'list', options: holdKindLabels, minItems: 1 } } },
];
export const governanceAutomationFamily = ruleFamily('GA', 'governance-ga-v1', governanceAutomationRules, governanceAutomationDefaults);
