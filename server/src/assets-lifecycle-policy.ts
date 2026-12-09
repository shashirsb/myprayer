// Asset lifecycle rules MA-9 … MA-14 (M08-01, M08-02, M08-04; pre-GCP batch 7): valuation and depreciation, disposal, transfers, preventive
// maintenance and spare parts, QR tags and evidence retention. Every value below is a PROPOSED engineering default with a rationale and the
// approver the department must name; none is approved. They travel on the Ministry pilot-rule path (family MA, src/pilot-rules.ts) and resolve
// through src/rule-family.ts: production refuses every lifecycle write (`asset_lifecycle_rules_pending`) until each rule has a departmental
// (non-synthetic) approved version for the temple's district. MA-1 … MA-8 (src/assets-policy.ts) are the first slice's fixed defaults.
import { ruleFamily } from './rule-family.ts';
import type { FamilyRule } from './rule-family.ts';

export const disposalMethodLabels: [string, string][] = [['auction', 'Public auction'], ['scrap', 'Sale as scrap'], ['donation', 'Donation to another institution'],
  ['write-off', 'Write-off (lost, destroyed or beyond repair)']];
export const depreciationMethodLabels: [string, string][] = [['straight-line', 'Straight line'], ['written-down', 'Written-down value']];

export type AssetLifecycleSettings = {
  depreciationMethod: string[]; usefulLifeYears: number; residualPercent: number; valuationNeedsApproval: boolean;            // MA-9
  disposalMethods: string[]; proceedsReferenceRequired: boolean;                                                               // MA-10
  interTempleTransfers: boolean; transferAcceptDays: number;                                                                   // MA-11
  preventiveLeadDays: number; minIntervalDays: number;                                                                         // MA-12
  sparesOnlyToAssignedOrders: boolean; reorderAlerts: boolean;                                                                 // MA-13
  unlinkedEvidenceDays: number; evidenceRetentionYears: number; tagReissueNeedsReason: boolean;                                // MA-14
};
const commissioner = 'the Commissioner, Hindu Religious Institutions and Charitable Endowments (or the officer the department names)';
export const assetLifecycleDefaults: AssetLifecycleSettings = {
  depreciationMethod: ['straight-line'], usefulLifeYears: 10, residualPercent: 5, valuationNeedsApproval: true,
  disposalMethods: disposalMethodLabels.map(([k]) => k), proceedsReferenceRequired: true,
  interTempleTransfers: true, transferAcceptDays: 14,
  preventiveLeadDays: 7, minIntervalDays: 7,
  sparesOnlyToAssignedOrders: true, reorderAlerts: true,
  unlinkedEvidenceDays: 7, evidenceRetentionYears: 8, tagReissueNeedsReason: true,
};
export const assetLifecycleRules: FamilyRule<AssetLifecycleSettings>[] = [
  { id: 'MA-9', title: 'Valuation and depreciation', rule: 'The independent valuer records an acquisition value or revaluation with its basis; a finance approver with a current instrument (never the valuer) approves it before it applies. Depreciation is straight line over a useful life of 10 years to a 5% residual value, run once per financial year (April to March) by the accountant.',
    rationale: 'Book values must come from an independent valuation and a named method so that disposals, insurance and audit use one figure.', approver: commissioner + ', with the temple accounts officer',
    parameters: { depreciationMethod: { label: 'Depreciation method', type: 'list', options: depreciationMethodLabels, minItems: 1 }, usefulLifeYears: { label: 'Useful life (years)', type: 'int', min: 1, max: 60 },
      residualPercent: { label: 'Residual value (%)', type: 'int', min: 0, max: 50 }, valuationNeedsApproval: { label: 'Valuations need approval', type: 'bool' } } },
  { id: 'MA-10', title: 'Disposal', rule: 'The custodian proposes a disposal (auction, scrap, donation or write-off) with a reason; an asset with an open work order cannot be disposed. A finance approver with an instrument covering the book value (never the proposer) approves. Auction and scrap need the proceeds receipt reference. A disposed asset keeps its number and history and is never reused.',
    rationale: 'Temple property leaves the register only on a recorded, independently approved decision with its proceeds traced.', approver: commissioner,
    parameters: { disposalMethods: { label: 'Allowed methods', type: 'list', options: disposalMethodLabels, minItems: 1 }, proceedsReferenceRequired: { label: 'Proceeds reference for sales', type: 'bool' } } },
  { id: 'MA-11', title: 'Transfers', rule: 'Moves between locations of one temple are dispatched by one custodian and received by another. A transfer to another temple is proposed by the custodian, approved by a finance approver of the sending temple, and accepted by a custodian of the receiving temple, which registers it under its own number with the book value; a proposal not accepted in 14 days lapses.',
    rationale: 'Custody must never be ambiguous while an asset is in transit, and the receiving temple must take it into its own register.', approver: commissioner,
    parameters: { interTempleTransfers: { label: 'Transfers between temples allowed', type: 'bool' }, transferAcceptDays: { label: 'Days to accept a transfer', type: 'int', min: 1, max: 90 } } },
  { id: 'MA-12', title: 'Preventive maintenance', rule: 'The maintenance supervisor sets a schedule per asset (task and interval of at least 7 days). Work orders for schedules due within 7 days are generated once per due date (never while another order is open on the asset); the next due date follows from the due date, not the completion date.',
    rationale: 'Planned upkeep must be visible as ordinary work orders with the same assignment, evidence and sign-off rules as repairs.', approver: 'Executive officer of each temple',
    parameters: { preventiveLeadDays: { label: 'Lead time (days)', type: 'int', min: 0, max: 60 }, minIntervalDays: { label: 'Shortest interval (days)', type: 'int', min: 1, max: 365 } } },
  { id: 'MA-13', title: 'Spare parts', rule: 'The storekeeper (asset custodian) keeps a spares register with a reorder level; spares are issued only to an assigned open work order, never by its assignee, and returns come back to stock. Items at or below the reorder level are flagged.',
    rationale: 'Spares used on a repair must be traceable to the order that consumed them.', approver: 'Executive officer of each temple',
    parameters: { sparesOnlyToAssignedOrders: { label: 'Issue only to assigned orders', type: 'bool' }, reorderAlerts: { label: 'Flag reorder levels', type: 'bool' } } },
  { id: 'MA-14', title: 'QR tags and evidence retention', rule: 'Each asset carries at most one active QR tag with a random code; reissue retires the earlier tag with a reason. A scan opens the asset only for that temple\'s staff (or the assignee of its open order). Unused evidence uploads are purged after 7 days; linked evidence is kept 8 years after disposal or transfer, unless an administrator places a legal hold.',
    rationale: 'Tags must not reveal temple property to the public, and photo evidence must be kept as long as audit needs it and no longer.', approver: commissioner + ', with the records officer',
    parameters: { unlinkedEvidenceDays: { label: 'Unused uploads kept (days)', type: 'int', min: 1, max: 90 }, evidenceRetentionYears: { label: 'Evidence kept after disposal (years)', type: 'int', min: 1, max: 30 },
      tagReissueNeedsReason: { label: 'Reason needed to reissue a tag', type: 'bool' } } },
];
export const assetLifecycleFamily = ruleFamily('MA', 'assets-lifecycle-ma-v1', assetLifecycleRules, assetLifecycleDefaults,
  (id, p) => id === 'MA-10' && !(p.disposalMethods as string[]).includes('write-off') ? 'disposalMethods' : null);   // a lost asset must always be writable off
