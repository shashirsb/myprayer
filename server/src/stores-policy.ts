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
    read: ['finance.review', 'procurement.review', 'purchase.request.raise', 'purchase.request.approve', 'stores.receipt.record', 'stores.issue.record', 'meal.stock.record', 'temple.operations.read', 'audit.read'],
    // Ministry readers: aggregates and lineage only for temples inside the assignment's state and (when set) jurisdiction.
    ministry: ['oversight.state.read', 'oversight.jurisdiction.read', 'finance.oversight.read'],
  },
};
export type StoresPolicy = typeof storesPolicy;

// Engineering defaults awaiting departmental confirmation (shown on the stores pages; none is claimed as approved).
export const storesPending: { id: string; rule: string }[] = [
  { id: 'PS-1', rule: 'Roles: kitchen lead, procurement administrator or executive officer raises a purchase request (purchase.request.raise); the appointed administrator approves or rejects with a reason and a current authority instrument (purchase.request.approve), never their own request; the storekeeper (asset custodian, stores.receipt.record and stores.issue.record) receives goods, issues ingredients to the kitchen and hands out other goods.' },
  { id: 'PS-2', rule: 'Over-receipt: the cumulative received quantity (accepted plus rejected) of a request may not exceed the approved quantity, with no tolerance. Rejected quantity counts as received and is returned to the supplier; a replacement needs a new request. Any replacement allowance or tolerance above approval is for the department.' },
  { id: 'PS-3', rule: 'Expiry: optional at receipt; a past expiry is refused at receipt, and a lot whose expiry has passed is not issued. One supplier lot per ingredient carries one supplier and one expiry.' },
  { id: 'PS-4', rule: 'Issues: kitchen ingredients go only to the temple kitchen (other goods are handed out, PS-11), only accepted quantity on hand, one supplier lot per issue; the kitchen lot keeps the supplier lot code and is consumed first-expiring-first by production batches.' },
  { id: 'PS-5', rule: 'Value limits: purchase requests carry no price in this slice, so authority instruments are checked without an amount; value-based approval limits, tendering, supplier payment and accounting postings are not built.' },
  { id: 'PS-7', rule: 'Quality check of kitchen ingredients (pre-GCP batch 2, proposed): the kitchen lead (meal.hygiene.record), never a person who received the lot, records hold, pass or fail with a note and an optional certificate reference. A held or failed lot is not issued; a failed lot can only be returned to the supplier. Which goods need a check, by whom (a QC unit or laboratory) and in what time are for the department.' },
  { id: 'PS-8', rule: 'Returns to the supplier (proposed): the storekeeper records a numbered return with the quantity, location, reason and optional supplier reference; the stock leaves stores. Credit notes, replacements and supplier payment effects are not built.' },
  { id: 'PS-9', rule: 'Transfers and counts (proposed): stock moves between store locations of one temple in two steps (dispatched by one storekeeper, received at the destination by another). A storekeeper counts a lot at a location; a difference is applied only on approval by a different person with purchase.request.approve and an authority instrument, and only if the book at that location has not moved since the count. Count frequency, blind counting and write-off limits are for the department.' },
  { id: 'PS-10', rule: 'Kitchen issue acknowledgement (proposed): the kitchen lead (meal.stock.record), never the issuer, records the quantity that arrived for each issue; a short receipt needs a note and is shown as an exception. How a shortage is investigated and written off is for the department.' },
  { id: 'PS-6', rule: 'Module gate: kitchen-ingredient actions run while the temple\'s prasada module is active (receipts also while it is suspended). Other goods (GK-1) run while the prasada or the procurement module is active.' },
  { id: 'PS-11', rule: 'Other goods (GK-1, Shashi 2026-12-18, proposed): a purchase request may be for goods other than kitchen ingredients (electrical and lighting, pooja items, cleaning supplies, stationery, repairs and hardware, other), named in free text with a unit from a fixed list. It is approved and received like an ingredient (the bill number stands in for a missing batch number) and handed out by the storekeeper to a named person or place; it never reaches the kitchen. Which kinds need a quotation, a price or a value limit is for the department (PS-5).' },
];
