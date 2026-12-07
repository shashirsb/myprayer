// Procurement and stores (module 7, first slice) policy. Pilot defaults for local acceptance only: each value listed in `storesPending` needs
// departmental confirmation before production. Tendering, supplier payments and accounting postings are outside this slice.
export const storesPolicyVersion = 'stores-pilot-defaults-v1';

export const storesPolicy = {
  version: storesPolicyVersion, source: 'pilot-default' as const,
  // Largest quantity in one purchase request (in the ingredient's unit) and how far ahead the required date may be.
  maxQuantity: 10_000_000, maxLeadDays: 180,
  // Over-receipt is judged on RECEIVED quantity: the cumulative received quantity (accepted + rejected) of a request never exceeds the approved
  // quantity, and no tolerance above approval is allowed. Replacing rejected goods needs a new request (any replacement or tolerance rule is PS-2).
  overReceiptBasis: 'received' as const, overReceiptTolerance: 0,
  // Expiry is optional at receipt (non-perishables); when given it must not be in the past. A lot whose expiry has passed is not issued.
  expiryRequired: false,
  // Kitchen lots fed from stores keep the supplier lot code; a lot without an expiry is held in the kitchen with this sentinel date.
  noExpirySentinel: '9999-12-31',
  permissions: {
    raise: 'purchase.request.raise', approve: 'purchase.request.approve', receive: 'stores.receipt.record', issue: 'stores.issue.record',
    // Temple-side readers of the stores page and lineage (approval powers are checked as "could decide someone else's request").
    read: ['purchase.request.raise', 'purchase.request.approve', 'stores.receipt.record', 'stores.issue.record', 'meal.stock.record', 'temple.operations.read', 'audit.read'],
    // Ministry readers: aggregates and lineage only for temples inside the assignment's state and (when set) jurisdiction.
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read', 'finance.oversight.read'],
  },
};
export type StoresPolicy = typeof storesPolicy;

// Engineering defaults awaiting departmental confirmation (shown on the stores pages; none is claimed as approved).
export const storesPending: { id: string; rule: string }[] = [
  { id: 'PS-1', rule: 'Roles: kitchen lead or executive officer raises a purchase request (purchase.request.raise); the appointed administrator approves or rejects with a reason and a current authority instrument (purchase.request.approve), never their own request; the storekeeper (asset custodian, stores.receipt.record and stores.issue.record) receives goods and issues to the kitchen.' },
  { id: 'PS-2', rule: 'Over-receipt: the cumulative received quantity (accepted plus rejected) of a request may not exceed the approved quantity, with no tolerance. Rejected quantity counts as received and is returned to the supplier; a replacement needs a new request. Any replacement allowance or tolerance above approval is for the department.' },
  { id: 'PS-3', rule: 'Expiry: optional at receipt; a past expiry is refused at receipt, and a lot whose expiry has passed is not issued. One supplier lot per ingredient carries one supplier and one expiry.' },
  { id: 'PS-4', rule: 'Issues: stores issue only to the temple kitchen, only accepted quantity on hand, one supplier lot per issue; the kitchen lot keeps the supplier lot code and is consumed first-expiring-first by production batches.' },
  { id: 'PS-5', rule: 'Value limits: purchase requests carry no price in this slice, so authority instruments are checked without an amount; value-based approval limits, tendering, supplier payment and accounting postings are not built.' },
  { id: 'PS-6', rule: 'Module gate: stores actions run while the temple\'s prasada module is active (receipts also while it is suspended); a separate Ministry activation for procurement is not built.' },
];
