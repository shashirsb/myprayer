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
