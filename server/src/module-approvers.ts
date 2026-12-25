// Module approvers (owner's decision, Shashi 2026-12-15): the Executive Officer approves everything by default. The EO may hand one module's
// approvals to a named administrator (an accommodation administrator decides room blocks and room rates, for example). The EO keeps the
// power: when that person is away, or nobody has been named, the EO decides. There is still one line of review: whichever of the two
// decides, nobody approves it again.
//
// Mechanism: an acting assignment from the EO (access.delegate, the existing acting-officer path) carrying the EO's decision powers and
// `modules`. roleDecision refuses a module-limited assignment for any operation outside those modules, and for any check that names no
// module, so a handed-over power never reaches another module. The handover needs the EO's delegable authority instruments and ends on a
// date the EO chooses (never after the EO's own term or instrument). Pilot rule AL-2, an owner decision awaiting the department.
export type ApprovalModule = { key: string; label: string; prefixes: string[] };

// Operation names start with their module's area (src/*.ts `operation(session, '<area>.<action>')`).
export const approvalModules: ApprovalModule[] = [
  { key: 'ticketing', label: 'E-tickets, darshan and seva', prefixes: ['ticketing', 'catalogue', 'refund', 'queue'] },
  { key: 'donations', label: 'Donations and hundi', prefixes: ['funds', 'hundi', 'giving', 'receipt', 'bank', 'upi'] },
  { key: 'accommodation', label: 'Accommodation', prefixes: ['accommodation', 'housekeeping', 'hospitality', 'stay'] },
  { key: 'prasada', label: 'Food and prasada', prefixes: ['prasada', 'kitchen', 'hospitality'] },
  { key: 'procurement', label: 'Procurement and stores', prefixes: ['procurement', 'stores', 'maintenance'] },
  { key: 'assets', label: 'Assets and maintenance', prefixes: ['assets'] },
  { key: 'estate', label: 'Temple property and leases', prefixes: ['estate'] },
  { key: 'grievances', label: 'Devotee support and grievances', prefixes: ['grievance', 'assist'] },
  { key: 'rituals', label: 'Calendar and rituals', prefixes: ['ritual'] },
  { key: 'sanitation', label: 'Cleanliness and sanitation', prefixes: ['sanitation'] },
  { key: 'festivals', label: 'Festival control', prefixes: ['festival'] },
  { key: 'amenities', label: 'Pilgrim amenities', prefixes: ['amenity'] },
  { key: 'heritage', label: 'Jewellery and heritage', prefixes: ['heritage'] },
  { key: 'tenders', label: 'Tenders, contracts and works', prefixes: ['tender', 'works'] },
  { key: 'governance', label: 'Staff and governance', prefixes: ['governance', 'staffing', 'governance-automation', 'contract-labour'] },
  { key: 'institutions', label: 'Temple institutions', prefixes: ['institutional'] },
];
export const isApprovalModule = (key: unknown): key is string => typeof key === 'string' && approvalModules.some(m => m.key === key);
export const moduleLabel = (key: string) => approvalModules.find(m => m.key === key)?.label ?? key;

// The modules an operation belongs to (several when an area is shared, e.g. hospitality rates serve accommodation and prasada).
export function modulesOfAction(action: string): string[] {
  const area = action.split('.')[0];
  return approvalModules.filter(m => m.prefixes.includes(area)).map(m => m.key);
}
// Resource field for roleDecision: the module limit is met when the assignment covers any module of the operation. Returned as the
// assignment's own covered module (or the first module of the action) so roleDecision can compare one value.
export function moduleFor(action: string, assignment?: { modules?: string[] } | null): string | undefined {
  const mods = modulesOfAction(action);
  return assignment?.modules?.find(m => mods.includes(m)) ?? mods[0];
}

// The EO decision powers that can be handed over (all of the EO's temple decisions; staff grants stay with the EO).
export const handoverExcluded = new Set(['staff.assignment.approve']);

export const moduleApproverRule = { id: 'AL-2', title: 'Module approvers',
  rule: 'The Executive Officer approves by default and may name an administrator to approve one module. The EO still decides when that person is away.',
  status: 'Owner decision (2026-12-15); awaiting the department' } as const;
