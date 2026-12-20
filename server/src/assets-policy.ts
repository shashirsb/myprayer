// Temple asset register and maintenance (module 8, first slice) policy. Pilot defaults for local acceptance only: every value listed in
// `assetsPending` needs departmental confirmation before production. Valuation, depreciation, disposal, movable valuables (already in the
// hundi valuables register), estates and leases are outside this slice.
export const assetsPolicyVersion = 'assets-pilot-defaults-v1';

export const assetsPolicy = {
  version: assetsPolicyVersion, source: 'pilot-default' as const,
  // Fixed-asset categories and condition grades (MA-1).
  categories: [
    ['kitchen-equipment', 'Kitchen equipment'], ['electrical', 'Electrical installation'], ['plumbing', 'Plumbing and water'], ['furniture', 'Furniture and fittings'],
    ['it-equipment', 'IT and office equipment'], ['sound-and-lighting', 'Sound and lighting'], ['vehicle', 'Vehicle'], ['building-fixture', 'Building fixture'], ['other', 'Other fixed asset'],
  ] as [string, string][],
  conditions: ['good', 'fair', 'poor', 'unserviceable'] as const,
  // A verification older than this is due again (MA-3).
  verificationIntervalDays: 180,
  // Days from the fault report to the work order's due date, by severity; an open order past its due date is overdue (MA-4).
  dueDays: { urgent: 1, high: 3, normal: 7 } as Record<'urgent' | 'high' | 'normal', number>,
  // A repair is recorded with at least this many evidence photos (MA-5). Verification needs a photo or a written reason.
  repairPhotosRequired: 1,
  maxPhotosPerStep: 4,
  permissions: {
    // The blueprint's "Storekeeper / asset custodian / estate clerk" registers assets and assigns custody (MA-2).
    register: 'asset.custody.record', custody: 'asset.custody.record',
    // Independent verifiers: another custodian / estate clerk, or the independent valuer (MA-3).
    verify: ['asset.custody.record', 'asset.valuation.record'],
    // Who may report a fault on an asset of their temple (MA-4).
    report: ['asset.read', 'asset.custody.record', 'work.order.assign', 'meal.stock.record', 'room.task.assign', 'room.task.complete', 'temple.operations.read'],
    assign: 'work.order.assign',
    // Temple staff (maintenance-worker) or a contractor (works-contractor); both are bound to assigned work by Identity & Access.
    repair: ['work.order.complete', 'work.order.submit'],
    // Sign-off by an authorised engineer with a current authority instrument, never the person who did the repair (MA-6).
    signOff: 'work.order.certify',
    // Temple-side readers of the full register (approval powers are checked as "could decide someone else's work").
    // The kitchen lead (meal.stock.record) is no longer a register reader: like every temple worker they report faults and see the assets they look after (Shashi 2026-12-20).
    read: ['asset.read', 'asset.custody.record', 'asset.valuation.record', 'work.order.assign', 'work.order.certify', 'room.task.assign',
      'temple.operations.read', 'audit.read'],
    // Assigned-work readers: see only the work orders assigned to them, never the register.
    assigned: ['work.order.read', 'work.order.complete', 'work.order.submit'],
    // Ministry: verification status and overdue work for temples inside the assignment's state and (when set) jurisdiction (MA-7).
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read'],
  },
};
export type AssetsPolicy = typeof assetsPolicy;

// Engineering defaults awaiting departmental confirmation (shown on the asset pages; none is claimed as approved).
export const assetsPending: { id: string; rule: string }[] = [
  { id: 'MA-1', rule: 'Register: fixed assets only, in nine demo categories with four condition grades (good, fair, poor, unserviceable); the asset number {registry code}/AST/000001 is permanent and never reused; a serial number, when given, is unique within the temple.' },
  { id: 'MA-2', rule: 'Custody: the asset custodian / estate clerk (asset.custody.record) registers assets and assigns the custodian, who must hold a current temple assignment and may not be the clerk assigning it; contractors cannot hold custody.' },
  { id: 'MA-3', rule: 'Verification: by a second custodian or the independent valuer, never the current custodian, nor the person who registered the asset or assigned the current custody; a photo or a written reason is required (a discrepancy always needs a reason); due again after 180 days.' },
  { id: 'MA-4', rule: 'Faults: reported by any temple worker (not contractors) on an asset of their own temple, who then see only the assets they look after and the faults they reported; one open work order per asset; due in 1 (urgent), 3 (high) or 7 (normal) days.' },
  { id: 'MA-5', rule: 'Work: the maintenance supervisor assigns an order to a maintenance worker or a works contractor whose assignment is bound to work orders (and, for a contractor, an active contract and roster entry); only the current assignee can see the order and record the repair, with at least one photo.' },
  { id: 'MA-6', rule: 'Sign-off: an authorised engineer (works certifier) with a current authority instrument, never the person who did the repair or the assignee, approves to close the order or sends it back for rework; no value limits apply in this slice.' },
  { id: 'MA-7', rule: 'Oversight: Ministry readers with state or jurisdiction oversight see verification status and overdue work per temple in their scope only; evidence photos stay with the temple and are not shown to the Ministry.' },
  { id: 'MA-8', rule: 'Evidence photos are processed like receipt photos (metadata removed, resized, private object storage, audited reads); retention of evidence photos and of unused uploads is not decided.' },
];
