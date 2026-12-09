# Counter holds, staff roster and lifecycle pages

Local wave on synthetic data. These are pages only: every rule is the existing server rule (`slots.ts`, `access.ts`), and each page reads through a scoped, evidenced service view.

## Counter (`/temple/counter`)
- **Who.** Cashiers (`ticket.issue`, station-bound) see their own temple's open, eligible slots for the next 7 IST days, with remaining places, price and a hold form per slot (1–10 places, at most what remains). Below that they see the temple's active holds, with release (reason required) and links to each hold page for payment, receipt, printing, reprint and refund.
- **Other roles.** Supervisors and others with counter access but without `ticket.issue` keep the hold lookup. Gate staff have no counter page (404). Another temple's slots are never listed; holding them is refused (403).
- **Retries.** Each page load mints a request key per hold form. A retried submission (double click, lost answer) returns the same hold (`replayed`); a changed payload under that key is refused (`request_key_reused`).
- **Rules unchanged:**
  - holds are capped at the slot start
  - expired holds are reclaimed exactly once before the next hold on the slot (the board flags them as expired)
  - concurrent holds never oversell (`slot_sold_out`)
- **Audit.** Board reads are evidenced (`ticketing.counter.read`).

## Staff and roster (`/temple/staff`, under Identity & Access)
- **Who.** Holders of a roster or staff-lifecycle permission see a view scoped by `access.rosterView`:

  | Permission | Sees |
  |---|---|
  | `staff.roster.read` | every assignment and roster request at the temple |
  | Deciders (`roster.confirm`, `staff.assignment.approve`) | the requests they can act on |
  | Proposers (`staff.invite`) | what they proposed |
  | Supervisors (`staff.session.end`) | station-bound counter and gate staff only, for counter handover |
  | Vendor sponsors (`roster.propose`) | only workers on their own contract and their own requests |

  Contract references show only to roster readers and the owning vendor. Reads are evidenced (`roster_read`); no permission gets 403, also evidenced.
- **Actions** post to the existing endpoints:
  - propose: counter and gate roles, permissions, station, end date, and contract data for vendors
  - confirm, approve, reject, re-route, withdraw
  - end sessions (counter handover, transfer, suspension, offboarding)
  - end assignment
  - delegate an acting assignment; withdraw it
- **Separation of duties** is unchanged: the proposer, confirmer and approver are different people, and the approver needs an authority instrument.
- **Demo logins:** `demo-access-admin` proposes, `demo-temple-sponsor` confirms, `demo-grant-approver` approves.
- **Without a roster store** (the in-memory demo), the page says so instead of listing nothing.

## Tests
- `server/test/counter-page.test.ts`:
  - own temple only; supervisor and gate refusals
  - form keys, retry, `request_key_reused`
  - five racing holds for one place
  - expiry flag and reclaim; release once
  - staff page visibility
- `server/test/lifecycle-roster.test.ts`: roster view scopes per role, contract visibility, decider queues, refusal evidenced (plus the existing workflow tests)
- Chrome: `deploy/wave2/test-ui.mjs` counter and roster checks

## Counter cash tills (`/temple/counter/tills`, M04-02, pre-GCP batch 2)
Local, synthetic data. Service `server/src/counter-tills.ts`, page `server/src/till-view.ts`, store kind `counterTills` (Mongo `ticket_counter_tills`).
- **Float.** A ticketing supervisor (`staff.session.end`) issues an opening float to one cashier at one counter; never to themselves; within the float limit; idempotent by request key. One live till per counter and one per cashier (unique indexes).
- **Accept.** Only that cashier, at that counter (`ticket.issue`), counts the float. With blind counts the cashier does not see the amount first. A match opens the till; a mismatch is `float_disputed` and the supervisor cancels and issues again.
- **Cash sales.** At order creation the cashier chooses cash, UPI or card (optional). Cash needs the cashier's open till at that counter (`till_not_open`). The order and its settlement ledger entry carry `tender` and `till`.
- **Close.** The cashier counts the cash, as a total or by denomination; both must agree if both are given. Expected cash is the float, plus the till's cash collections in the ledger, minus its cash refunds. The variance is recorded and cash orders stop.
- **Handover.** A supervisor other than the cashier receives the cash and counts it. With blind counts they do not see the cashier's count first.
  - Matching count, variance within tolerance: `closed`.
  - Matching count, variance over tolerance: `variance_review`.
  - Differing count: `handover_disputed`.
  The counter is then free for the next float.
- **Variance.** A finance approver (`adjustment.approve`) accepts a variance with a reason. The approver needs an authority instrument covering the amount and is never the cashier or the receiver.
- **Day view.** Supervisors, accountants and finance approvers see the following; cashiers see only their own tills:
  - tills of an IST day with totals;
  - late cash: cash captured after a till closed (an order taken before the close but paid after it);
  - tills left open from earlier days;
  - cash collections without a till.
- **Policy.** Kind `counter_till` on the Policies page: float limit, tolerance and blind counts. The pilot default is an engineering proposal: Rs 5,000, Rs 0, blind. Production applies only a signed-off version; otherwise every till write is refused with `policy_not_signed_off`.
- **Evidence.** `ticketing.till.*`, both allowed and refused.
- **Open, departmental:**
  - the cash-handling rules themselves (float, tolerance, who bears a shortage);
  - posting shortages and excesses to the journal (chart of accounts, FX-1);
  - cash refunds at the ticket counter (refunds are paid through the refund provider);
  - bank deposit of ticket cash.
- **Production wiring.** `src/main.ts` gives the till service the policy and ledger, but bookings there do not yet require a till for cash. Cash orders there are reported as "cash without a till".
- **Tests:**
  - `server/test/counter-tills.test.ts`;
  - `server/dev/mongo-tills-check.ts`, 5/5 on Mongo 8.0 and 7.0: racing issues, accepts and receipts; close over ledger cash; the independent decision; the evidence chain; temple isolation.
