// Devotee support and grievances (module 10) rules GR-1 … GR-18 as configurable, versioned policy (pre-GCP batch 5).
//
// GR-1 … GR-8 are the first slice's pilot defaults (src/grievance-policy.ts). GR-9 … GR-18 add lost property and lost persons, attachments,
// appeals and reopening, feedback, exports, abuse controls, the simulated helpline/IVR with OTP status and SMS notices, assisted recovery and the
// Kannada staff labels. Every value is a PROPOSED engineering default with its rationale and the approver the department must name; none is
// approved. Approval runs through the Ministry pilot-rule path (family GR); demo defaults are never production policy.
import { grievancePending } from './grievance-policy.ts';
import { ruleFamily } from './rule-family.ts';
import type { FamilyRule } from './rule-family.ts';

export const supportRulesVersion = 'grievance-gr-v2';
const commissioner = 'Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
const temple = 'Executive officer of each temple, within limits set by the ' + commissioner;
const police = commissioner + ', with the district police for missing persons';

export const attachmentTypes: [string, string][] = [['image/jpeg', 'JPEG photo'], ['image/png', 'PNG image'], ['application/pdf', 'PDF document']];
export type SupportSettings = {
  unclaimedDays: number; valuableThresholdRupees: number; valuableTwoPersonHandover: boolean; claimantIdCheck: boolean;      // GR-9
  missingEscalateMinutes: number; guardianIdCheck: boolean; personDetailsDays: number;                                     // GR-10
  maxAttachmentKb: number; attachmentTypes: string[]; maxAttachmentsPerCase: number;                                       // GR-11
  appealWindowDays: number; appealToDifferentOfficer: boolean; maxAppeals: number;                                         // GR-12
  feedbackWindowDays: number;                                                                                              // GR-13
  exportApproval: boolean; exportIncludesText: boolean;                                                                    // GR-14
  maxPublicPerHour: number; duplicateWindowHours: number; blockNeedsSecondPerson: boolean;                                 // GR-15
  otpDigits: number; otpMinutes: number; otpMaxAttempts: number; otpPerDay: number; statusSms: boolean;                   // GR-16
  recoveryNeedsOtp: boolean;                                                                                               // GR-17
};
export const supportDefaults: SupportSettings = {
  unclaimedDays: 30, valuableThresholdRupees: 5000, valuableTwoPersonHandover: true, claimantIdCheck: true,
  missingEscalateMinutes: 30, guardianIdCheck: true, personDetailsDays: 30,
  maxAttachmentKb: 512, attachmentTypes: attachmentTypes.map(([k]) => k), maxAttachmentsPerCase: 5,
  appealWindowDays: 30, appealToDifferentOfficer: true, maxAppeals: 1,
  feedbackWindowDays: 30,
  exportApproval: true, exportIncludesText: false,
  maxPublicPerHour: 5, duplicateWindowHours: 24, blockNeedsSecondPerson: true,
  otpDigits: 6, otpMinutes: 10, otpMaxAttempts: 3, otpPerDay: 5, statusSms: true,
  recoveryNeedsOtp: true,
};
const first: Record<string, [string, string, string]> = {
  'GR-1': ['Categories', 'Categories route complaints and set the first deadline.', temple],
  'GR-2': ['Response deadlines', 'Devotees need a known time for a first answer.', commissioner],
  'GR-3': ['Roles', 'The help desk routes; only the assigned officer answers; overseers see metadata only.', commissioner],
  'GR-4': ['Escalation', 'Overdue cases must reach someone who can act.', commissioner],
  'GR-5': ['Retention', 'Personal data is kept only as long as needed to answer the devotee.', commissioner],
  'GR-6': ['Ministry oversight', 'Oversight needs deadlines and outcomes, not devotee identities.', commissioner],
  'GR-7': ['Private status', 'The access code keeps a case private to the devotee who raised it.', commissioner],
  'GR-8': ['Languages', 'Devotees must be able to complain in Kannada; the wording needs language review.', commissioner],
};
export const supportRules: FamilyRule<SupportSettings>[] = [
  ...grievancePending.map(p => ({ id: p.id, title: first[p.id]?.[0] ?? p.id, rule: p.rule, rationale: first[p.id]?.[1] ?? '', approver: first[p.id]?.[2] ?? commissioner, parameters: {} })),
  { id: 'GR-9', title: 'Lost property',
    rule: 'The help desk records found items (description, where and when found, finder, storage place) and lost-item reports from devotees, and links a report to a found item. An item is handed over only to a claimant who describes it and shows identity (the kind of ID and its last four characters are recorded, never the full number); items above a value threshold need a second staff member to witness the handover. Items unclaimed after a set number of days are listed for disposal under the temple\'s procedure.',
    rationale: 'Items go back to their owners and nobody else; witnessed handover of valuables protects staff and devotees.',
    approver: temple,
    parameters: { unclaimedDays: { label: 'Unclaimed after (days)', type: 'int', min: 1, max: 365 }, valuableThresholdRupees: { label: 'Valuable above (rupees)', type: 'int', min: 0, max: 1000000 },
      valuableTwoPersonHandover: { label: 'Valuables need a witness at handover', type: 'bool' }, claimantIdCheck: { label: 'Claimant identity is checked', type: 'bool' } } },
  { id: 'GR-10', title: 'Lost and found persons',
    rule: 'A report of a missing person (child, elderly person or anyone separated) is recorded with a description and last-seen place; details of minors and vulnerable persons are visible only to the help desk. Unresolved reports escalate to the control room and police after a set number of minutes (simulated alert). A person found is handed over only to a guardian whose identity is checked and recorded (ID kind and last four characters). Personal details are erased a set number of days after closure.',
    rationale: 'Speed matters in reuniting families; restricted details and checked handover protect children and vulnerable people.',
    approver: police,
    parameters: { missingEscalateMinutes: { label: 'Escalate after (minutes)', type: 'int', min: 5, max: 240 }, guardianIdCheck: { label: 'Guardian identity is checked', type: 'bool' },
      personDetailsDays: { label: 'Erase personal details after (days)', type: 'int', min: 1, max: 365 } } },
  { id: 'GR-11', title: 'Attachments',
    rule: 'A devotee (with the access code) or the help desk may attach photos or documents to a case, up to a size, type and count limit; the file type is checked from its content, and only the help desk and the assigned officer can open attachments. Attachments are never sent to the audit chain or the reporting mart.',
    rationale: 'Evidence helps resolve complaints; limits and content checks keep the store safe.',
    approver: commissioner,
    parameters: { maxAttachmentKb: { label: 'Largest attachment (KB)', type: 'int', min: 16, max: 5120 }, attachmentTypes: { label: 'Allowed types', type: 'list', options: attachmentTypes, minItems: 1 },
      maxAttachmentsPerCase: { label: 'Attachments per case', type: 'int', min: 1, max: 20 } } },
  { id: 'GR-12', title: 'Appeals and reopening',
    rule: 'Within a set number of days of resolution the devotee (with the access code) or the help desk on their behalf may appeal once (or up to a set number of times) with a reason. The case reopens and must be assigned to a different officer from the one who resolved it.',
    rationale: 'An independent second look builds trust and corrects wrong outcomes.',
    approver: commissioner,
    parameters: { appealWindowDays: { label: 'Appeal within (days)', type: 'int', min: 1, max: 180 }, appealToDifferentOfficer: { label: 'Appeal goes to a different officer', type: 'bool' },
      maxAppeals: { label: 'Appeals per case', type: 'int', min: 0, max: 5 } } },
  { id: 'GR-13', title: 'Feedback',
    rule: 'After resolution the devotee may rate the handling (1 to 5) once, with an optional comment, within a set number of days. Ratings are reported as counts and averages; comments are seen only by the help desk.',
    rationale: 'Feedback shows where the service works and where it does not.',
    approver: temple,
    parameters: { feedbackWindowDays: { label: 'Feedback within (days)', type: 'int', min: 1, max: 180 } } },
  { id: 'GR-14', title: 'Exports',
    rule: 'The help desk requests an export of case metadata for a period (references, categories, dates, statuses, outcomes); where the rule requires, a different person with oversight approves it before it can be downloaded. Complaint text and contacts are never exported unless the rule allows text.',
    rationale: 'Reports leave the system only with approval and without personal data.',
    approver: commissioner,
    parameters: { exportApproval: { label: 'Exports need a second person\'s approval', type: 'bool' }, exportIncludesText: { label: 'Exports include complaint text', type: 'bool' } } },
  { id: 'GR-15', title: 'Abuse controls',
    rule: 'The public page accepts at most a set number of complaints per hour from one source (a keyed hash of the network address, never stored in clear); an identical complaint from the same source within a window is treated as a duplicate. The help desk may block a source for abusive use, with a reason, confirmed by a second person.',
    rationale: 'Keeps the channel open for genuine devotees without recording who they are.',
    approver: commissioner,
    parameters: { maxPublicPerHour: { label: 'Public complaints per source per hour', type: 'int', min: 1, max: 100 }, duplicateWindowHours: { label: 'Duplicate window (hours)', type: 'int', min: 1, max: 168 },
      blockNeedsSecondPerson: { label: 'A block needs a second person', type: 'bool' } } },
  { id: 'GR-16', title: 'Helpline, OTP status and SMS notices',
    rule: 'Calls to the helpline (simulated IVR) can record a complaint by help-desk staff or read the status of a case by reference and a one-time code sent by SMS to the number on the case. One-time codes have a set number of digits, expire after a set time and allow a set number of attempts; a number receives at most a set number of codes per day. Where the devotee consented, a status change sends an SMS notice (simulated provider; DLT templates pending).',
    rationale: 'Devotees without internet can follow their complaint; codes and limits keep status private.',
    approver: commissioner,
    parameters: { otpDigits: { label: 'Code digits', type: 'int', min: 4, max: 8 }, otpMinutes: { label: 'Code valid (minutes)', type: 'int', min: 1, max: 30 }, otpMaxAttempts: { label: 'Attempts per code', type: 'int', min: 1, max: 10 },
      otpPerDay: { label: 'Codes per number per day', type: 'int', min: 1, max: 20 }, statusSms: { label: 'SMS on status change (with consent)', type: 'bool' } } },
  { id: 'GR-17', title: 'Accessibility and assisted recovery',
    rule: 'The public grievance page meets the accessibility checks recorded for it (language, labels, keyboard use, status announcements, contrast in the shared style). A devotee who lost the access code can have it sent again by SMS to the number on the case, at the help desk, after a one-time code check where the rule requires it; the help desk never reads the code aloud.',
    rationale: 'Elderly and disabled devotees must be able to use the service; recovery must not let others take over a case.',
    approver: commissioner,
    parameters: { recoveryNeedsOtp: { label: 'Recovery needs a one-time code', type: 'bool' } } },
  { id: 'GR-18', title: 'Kannada labels for staff screens',
    rule: 'Help-desk and officer screens offer Kannada labels for statuses, categories, priorities and actions. The Kannada wording is an engineering draft that needs departmental language review before use.',
    rationale: 'Staff work in Kannada; reviewed labels avoid mistakes.',
    approver: commissioner, parameters: {} },
];
export const supportFamily = ruleFamily<SupportSettings>('GR', supportRulesVersion, supportRules, supportDefaults);
export const supportRuleIds = supportFamily.ids;
export const supportRulesPending = supportFamily.pending;
export const validateSupportParameters = supportFamily.validate;
