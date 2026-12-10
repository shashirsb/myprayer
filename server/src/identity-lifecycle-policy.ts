// Identity and access lifecycle rules IA-1 … IA-4 (M01-01, M01-02, M17-02; pre-GCP batch 7): officer replacement with reassignment of pending
// work, committee succession, privileged access reviews with conflict detection, and offboarding approvals. Every value is a PROPOSED engineering
// default with a rationale and the approver the department must name; none is approved. Family IA on the pilot-rule path; production refuses
// the gated actions (`identity_rules_pending`) until each has a departmental approved version for the temple's district.
import { ruleFamily } from './rule-family.ts';
import type { FamilyRule } from './rule-family.ts';

export const pendingWorkLabels: [string, string][] = [['workOrders', 'Maintenance work orders assigned to the person'], ['tasks', 'Housekeeping tasks assigned to the person'],
  ['rounds', 'Sanitation rounds assigned to the person'], ['caseReviews', 'Governance cases routed to the person for review'], ['discrepancies', 'Heritage discrepancies owned by the person'],
  ['findings', 'Inspection findings owned by the person'], ['grievances', 'Devotee grievances assigned to the person']];
export const conflictLabels: [string, string][] = [['cash-and-approval', 'Collects cash and approves adjustments at the same temple'], ['custody-and-valuation', 'Holds custody and values the same register'],
  ['propose-and-approve-rules', 'Proposes and approves registry or rule changes'], ['payroll-propose-and-approve', 'Proposes and approves payroll or budgets'],
  ['instrument-without-role', 'Holds an authority instrument for a permission the role does not grant'], ['instrument-expired', 'Authority instrument expired while the assignment is current'],
  ['overlapping-instruments', 'Two current instruments for the same permission with different limits']];
export type IdentityLifecycleSettings = {
  replacementNeedsApproval: boolean; reassignKinds: string[]; endOutgoingAssignment: boolean;              // IA-1
  lapseUnfinishedVotes: boolean; cancelScheduledMeetings: boolean;                                         // IA-2
  reviewIntervalDays: number; conflictChecks: string[]; reviewerIndependent: boolean;                      // IA-3
  offboardingApprovals: number; offboardEndsSessions: boolean;                                             // IA-4
};
const commissioner = 'the Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
export const identityLifecycleDefaults: IdentityLifecycleSettings = {
  replacementNeedsApproval: true, reassignKinds: pendingWorkLabels.map(([k]) => k), endOutgoingAssignment: true,
  lapseUnfinishedVotes: true, cancelScheduledMeetings: true,
  reviewIntervalDays: 90, conflictChecks: conflictLabels.map(([k]) => k), reviewerIndependent: true,
  offboardingApprovals: 2, offboardEndsSessions: true,
};
export const identityLifecycleRules: FamilyRule<IdentityLifecycleSettings>[] = [
  { id: 'IA-1', title: 'Officer replacement and pending work',
    rule: 'When an officer is replaced (transfer, retirement, suspension), the replacement is proposed with the government order and approved by a different registry approver. On the effective day the outgoing assignment ends, the successor\'s assignment begins, and the listed kinds of pending work move to the successor; work the successor may not do is listed for the temple to route by hand.',
    rationale: 'Work routed to a person who has left stalls silently; moving it with the office keeps deadlines owned.', approver: commissioner,
    parameters: { replacementNeedsApproval: { label: 'Second registry approver', type: 'bool' }, reassignKinds: { label: 'Pending work moved', type: 'list', options: pendingWorkLabels, minItems: 0 }, endOutgoingAssignment: { label: 'End the outgoing assignment', type: 'bool' } } },
  { id: 'IA-2', title: 'Committee succession',
    rule: 'When a new committee or administrator supersedes the old one, resolutions the old committee had not finished voting lapse and must be proposed again, and its scheduled meetings are cancelled. Open follow-ups stay open and are shown to the successor.',
    rationale: 'A vote begun by members who no longer hold office cannot bind the temple.', approver: commissioner,
    parameters: { lapseUnfinishedVotes: { label: 'Unfinished votes lapse', type: 'bool' }, cancelScheduledMeetings: { label: 'Scheduled meetings are cancelled', type: 'bool' } } },
  { id: 'IA-3', title: 'Privileged access reviews',
    rule: 'Every privileged assignment (one that can approve, decide, administer access or handle cash) at a temple is reviewed at least every set number of days by a reviewer who does not hold it. The listed conflicts are flagged. A reviewer keeps an assignment with a reason or asks for it to end through offboarding.',
    rationale: 'Separation of duties erodes as people collect roles; a periodic review with named conflicts is the control auditors expect.', approver: commissioner + ' with the department\'s IT security officer',
    parameters: { reviewIntervalDays: { label: 'Review every (days)', type: 'int', min: 7, max: 365 }, conflictChecks: { label: 'Conflicts flagged', type: 'list', options: conflictLabels, minItems: 1 }, reviewerIndependent: { label: 'Reviewer may not review own assignments', type: 'bool' } } },
  { id: 'IA-4', title: 'Offboarding approvals',
    rule: 'Ending an assignment early (offboarding, transfer, suspension) is requested by an access administrator and takes effect after the set number of approvals by other people (1 = the request itself suffices). The person\'s sessions end with it.',
    rationale: 'A single administrator should not be able to remove an officer from a temple alone; nor should leavers keep access while paperwork travels.', approver: commissioner,
    parameters: { offboardingApprovals: { label: 'Approvals needed (including the request)', type: 'int', min: 1, max: 3 }, offboardEndsSessions: { label: 'End the person\'s sessions', type: 'bool' } } },
];
export const identityLifecycleFamily = ruleFamily('IA', 'identity-ia-v1', identityLifecycleRules, identityLifecycleDefaults);
