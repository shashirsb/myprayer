// Oversight pack, disclosure and privileged-review rules OP-1 … OP-3 (M18-02; pre-GCP batch 7): sealed monthly oversight packs per district,
// public aggregate disclosures drawn from a released pack, and periodic review of who holds and uses the oversight privileges. Every value is
// a PROPOSED engineering default with a rationale and the approver the department must name; none is approved. Family OP on the Ministry
// pilot-rule path (src/pilot-rules.ts); production refuses the gated actions (`oversight_pack_rules_pending`) until each rule has a
// departmental approved version for the district.
import { ruleFamily } from './rule-family.ts';
import type { FamilyRule } from './rule-family.ts';

export const packSectionLabels: [string, string][] = [['flags', 'Red flags raised, closed and live at month end'], ['remediation', 'Remediation steps and follow-up visits'],
  ['exports', 'Evidence exports issued'], ['temples', 'Per-temple counts']];
export type OversightPackSettings = {
  packFromDay: number; packSections: string[]; packApproverIndependent: boolean;                                  // OP-1
  suppressBelow: number; disclosureShowsTemples: boolean; disclosureApproverIndependent: boolean;                 // OP-2
  reviewIntervalDays: number; usageWindowDays: number; downloadAlert: number; sameRequesterAlert: number; dormantIsFinding: boolean; // OP-3
};
const commissioner = 'the Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
export const oversightPackDefaults: OversightPackSettings = {
  packFromDay: 1, packSections: packSectionLabels.map(([k]) => k), packApproverIndependent: true,
  suppressBelow: 5, disclosureShowsTemples: false, disclosureApproverIndependent: true,
  reviewIntervalDays: 90, usageWindowDays: 90, downloadAlert: 5, sameRequesterAlert: 3, dormantIsFinding: true,
};
export const oversightPackRules: FamilyRule<OversightPackSettings>[] = [
  { id: 'OP-1', title: 'Monthly oversight packs',
    rule: 'After a month ends, an officer of the district prepares the month\'s oversight pack from the records (counts only, no free text, no names). The pack is sealed with a SHA-256 checksum and released only when a different officer holding the approval power approves it. A released pack is never changed; a corrected pack supersedes it with a reason, and both stay readable.',
    rationale: 'A monthly figure the Ministry relies on must be reproducible and must not change after it is reported; a second officer confirms it before release.', approver: commissioner,
    parameters: { packFromDay: { label: 'Prepare from day of the next month', type: 'int', min: 1, max: 28 }, packSections: { label: 'Sections', type: 'list', options: packSectionLabels, minItems: 1 },
      packApproverIndependent: { label: 'Approver differs from preparer', type: 'bool' } } },
  { id: 'OP-2', title: 'Public disclosures of oversight figures',
    rule: 'A public disclosure is drawn only from a released pack: aggregate counts of flags, remediation and visits. Counts above zero but below the suppression threshold are shown as "fewer than N"; temple names are shown only if the department says so. Exports, access and people are never disclosed. A disclosure is published only after a different officer approves it, and can be withdrawn with a reason.',
    rationale: 'Publishing oversight figures builds trust, but small counts for one temple can identify individuals; suppression and an independent approval protect both.', approver: commissioner + ' with the department\'s public information officer',
    parameters: { suppressBelow: { label: 'Suppress counts below', type: 'int', min: 1, max: 50 }, disclosureShowsTemples: { label: 'Show per-temple counts', type: 'bool' },
      disclosureApproverIndependent: { label: 'Approver differs from preparer', type: 'bool' } } },
  { id: 'OP-3', title: 'Review of privileged oversight access',
    rule: 'At least every review interval, an officer or Ministry auditor reviews every Ministry assignment in the district that can act on, close or export oversight records, with its use in the usage window: exports requested, approved and downloaded, flags closed and read. Many downloads, repeated approvals of one requester and unused privileges are findings. Each holder is retained or recommended for removal by a reviewer who is not that holder.',
    rationale: 'Oversight privileges reach every temple of a district; periodic review with usage evidence catches over-broad, idle and colluding access.', approver: commissioner + ' with the department\'s IT security officer',
    parameters: { reviewIntervalDays: { label: 'Review at least every (days)', type: 'int', min: 7, max: 365 }, usageWindowDays: { label: 'Usage window (days)', type: 'int', min: 7, max: 365 },
      downloadAlert: { label: 'Downloads in the window that raise a finding', type: 'int', min: 1, max: 1000 }, sameRequesterAlert: { label: 'Approvals of one requester that raise a finding', type: 'int', min: 1, max: 1000 },
      dormantIsFinding: { label: 'An unused privilege is a finding', type: 'bool' } } },
];
export const oversightPackFamily = ruleFamily('OP', 'oversight-op-v1', oversightPackRules, oversightPackDefaults);
