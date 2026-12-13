import type { Kinds as Hospitality } from './hospitality-store.ts';

import type { Kinds as Funds } from './funds-store.ts';
type Kinds = Hospitality & Pick<Funds,'heritageIssues'|'heritageCoverages'|'heritageInspections'|'corrections'>;
type Kind = keyof Kinds;
// Each rule covers one decision on a particular version of a business record.
// Witnesses, physical inspections, statutory reviews and quorum votes stay in their own services.
function step<K extends Kind>(kind:K, workflow:string, status:Kinds[K] extends {status:infer S}?S:never,
  maker:keyof Kinds[K] & string, decision:string) {
  return {kind,workflow,status,maker,decision,permission:'verify.'+kind};
}
const policy='policy.approve', purchase='purchase.request.approve', finance='adjustment.approve',
  payment='contract.payment.approve', tariff='tariff.approve', access='staff.assignment.approve';
export const checks = [
  step('heritageIssues','Heritage custody','requested','requestedBy',policy),
  step('heritageCoverages','Heritage insurance','proposed','proposedBy',finance),
  step('heritageInspections','Heritage inspection','submitted','inspector',policy),
  step('corrections','Receipt correction','pending','requestedBy',finance),
  step('rates','Rate','pending','proposedBy',tariff),
  step('blocks','Room block','pending','requestedBy','room.block.approve'),
  step('accountMaps','Account mapping','proposed','proposedBy',finance),
  step('reprints','Printed slip','pending','requestedBy','ticket.reprint.approve'),
  step('purchaseRequests','Supplies','pending','requestedBy',purchase),
  step('leases','Property','proposed','proposedBy','estate.lease.approve'),
  step('sanitationChecklists','Cleaning setup','pending','draftedBy',policy),
  step('sanitationContracts','Cleaning contract','pending','draftedBy',policy),
  step('sanitationInvoices','Cleaning invoice','matched','recordedBy',payment),
  step('staffDelegations','Delegation','proposed','proposedBy',access),
  step('staffPayroll','Payroll','proposed','generatedBy',policy),
  step('staffBudgets','Budget','proposed','proposedBy',policy),
  step('festivals','Festival','pending','submittedBy',policy),
  step('festivalReviews','Festival review','pending','submittedBy',policy),
  step('festivalPriceLists','Festival counter','draft','draftedBy',policy),
  step('tenders','Tender','routed','draftedBy',purchase),
  step('worksAmendments','Works amendment','pending','proposedBy','tender.award'),
  step('worksBills','Works bill','recorded','recordedBy',payment),
  step('amenityServices','Pilgrim service setup','pending','proposedBy',policy),
  step('instHalls','Hall setup','proposed','proposedBy',policy),
  step('instSchemes','Scholarship scheme','proposed','proposedBy',policy),
  step('instCards','Public card','draft','authoredBy',policy),
  step('instPublications','Publication','draft','createdBy',policy),
  step('instAffiliates','Affiliate listing','draft','createdBy',policy),
  step('storeMovements','Stock count','pending_approval','by',purchase),
  step('procBudgets','Procurement budget','pending','recordedBy',purchase),
  step('procIndents','Purchase request','pending','raisedBy',purchase),
  step('procOrders','Purchase order','pending','preparedBy',purchase),
  step('procInvoices','Invoice','matched','recordedBy',payment),
  step('procOnboarding','Vendor onboarding','pending','recordedBy',purchase),
  step('ticketClosures','Service closure','proposed','proposedBy',policy),
  step('receiptTemplates','Receipt template','submitted','draftedBy',policy),
  step('endowments','Endowment','proposed','proposedBy',policy),
  step('assetValuations','Asset value','pending','by',finance),
  step('assetDisposals','Asset disposal','proposed','proposedBy',finance),
  step('assetTransfers','Asset transfer','proposed','proposedBy',finance),
  step('successions','Officer succession','proposed','proposedBy',access),
  step('ritualStatements','Ritual statement','prepared','preparedBy',finance),
  step('ritualRates','Ritual rate','pending','proposedBy',tariff),
];
export const tariffCheck = {kind:'tariffs',workflow:'Offering',status:'pending',maker:'proposedBy',decision:tariff,permission:'verify.tariffs'} as const;
export const counterChecks = [
  {kind:'refunds',workflow:'Refund',status:'pending',maker:'requestedBy',decision:'refund.approve',permission:'verify.refunds'},
  {kind:'reprintRequests',workflow:'Reprint',status:'pending',maker:'requestedBy',decision:'ticket.reprint.approve',permission:'verify.reprintRequests'},
  {kind:'gateExceptions',workflow:'Admission exception',status:'pending',maker:'requestedBy',decision:'admission.exception.approve',permission:'verify.gateExceptions'},
  {kind:'policies',workflow:'Temple policy',status:'proposed',maker:'proposedBy',decision:policy,permission:'verify.policies'},
] as const;
export function verificationFor(workflow:string,label:string) {
  if (workflow==='Purchase') return byKind.get(label==='Review'?'procIndents':'procOrders');
  if (workflow==='Offering') return label==='Rate review'?tariffCheck:undefined;
  if (workflow==='Tender' && label!=='Sanction' || workflow==='Festival counter' && label!=='Review') return;
  return [...checks,...counterChecks].find(rule=>rule.workflow===workflow);
}
export type Check = typeof checks[number] | typeof counterChecks[number] | typeof tariffCheck;
export const fundKinds = new Set(['heritageIssues','heritageCoverages','heritageInspections','corrections']);
export const byKind = new Map<string,Check>(checks.map(rule=>[rule.kind,rule]));
