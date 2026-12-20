// Decisions above a role's limit (owner decision, Shashi 2026-12-20): a role with a ₹50,000 limit per decision is no longer shown an Approve or Certify
// control on something above that amount. The item goes to the Executive Officer (limit ₹1 crore), and the page of the lower role says so in plain words.
// The limits themselves are unchanged. Services compute the record ids this person holds the power for but not at the record's amount (`above`).
export const aboveLimitWords = 'This is above your approval limit. The Executive Officer decides it.';
export const aboveLimitNote = `<small data-above-limit>${aboveLimitWords}</small>`;
