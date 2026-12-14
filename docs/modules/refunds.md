# Refunds and settlement reconciliation

Scope:
- refunding a paid booking, or a payment captured without a booking, through a local synthetic refund provider
- a settlement ledger
- reconciliation statements with exception reports (RN-18.16-18-reconciliation)

Out of scope: real payment providers, cash drawers. Evidence lineage into the reporting mart is covered in `lineage.md`; these policy defaults are listed for production review in `refund-policy-review.md`.

Authority rules are illustrative.

## Flow
1. **Request.** `POST /v1/refunds/request {order, reason}` needs `refund.request` (cashier, accountant) in the order's temple.
   - A reason of 5–300 characters is required.
   - The order must be `paid` (a booking) or `captured_unfulfilled` (a captured payment without a booking).
   - At most one open refund per order (unique index `one_open_refund_per_order`). Concurrent requests create one refund; the others get 409 `refund_exists`.
2. **Decide.** `POST /v1/refunds/decide {refund, decision, note}` needs `refund.approve`, an authority action:
   - same temple
   - an authority instrument covering the amount (recorded as `authorityReference`)
   - never the requester (`self_approval_refused`)
   - A rejection needs a reason.
   - A refund is decided once; concurrent approvals produce one decision.
3. **Approval of a booking refund.** One transaction:
   - revokes every ticket of the receipt (`status: refunded`)
   - revokes the receipt
   - returns the places to the slot
   - moves the order to `refunding` and the refund to `processing`
   - writes the evidence
   If any ticket was admitted, the approval is refused (`ticket_already_admitted`).
4. **Race with admission.** Admission and approval are conditional writes on the same tickets, so whichever commits first wins: an admitted ticket blocks the refund, and a refunded ticket is refused at the gate. A ticket is never both admitted and refunded.
5. **Processing.**
   - The provider is asked with the refund ID as its idempotency key.
   - Completion is a conditional change `processing → refunded`. It writes the payout to the settlement ledger once (unique index `one_payout_per_refund`) and moves the order to `refunded`.
   - A decline or a lost response leaves the refund `failed`, still approved. `POST /v1/refunds/retry {refund}` (refund approver) asks again; the provider returns the first payout if it already paid. Retries, including concurrent ones, never pay out or record twice.
6. **After a refund.**
   - Originals of the receipt can't be printed (`receipt_refunded`).
   - Reprints are refused (`ticket_refunded`).
   - Public receipt verification shows `status: refunded`.
   - The gate refuses the tickets (`refunded`).

Every refused action is evidenced with its reason: under the actor's own temple, without the other temple's details for cross-temple attempts.

## Settlement ledger and reconciliation
- **Ledger** (`settlement_ledger`): one entry per money movement, written in the same transaction as the movement.
  - **Collection:** each captured payment, booked or not, when the callback is applied. Unique per order: `one_collection_per_order`.
  - **Refund payout:** when the refund completes.
  - Each entry carries temple, counter (the cashier's station), cashier, shift, service (offering), IST business day, and fulfilment (`booked` / `unfulfilled`).
- **Statement** (the accountant's `finance.reconcile`, temple-scoped): right drawer, Finance card.
  - Covers one IST day or a range, with gross collections, refunds and net.
  - Broken down by day × counter × shift, by cashier, and by service.
- **Checks:**
  - ledger collections = captured payment events (booked + late-unfulfilled)
  - ledger refunds = completed refund payouts
- **Exception reports:**
  - captured payments without a booking not yet refunded
  - open refunds (pending, processing, failed)
  - refunds paid out, with reasons
  - refunds rejected

## Policy choices not settled by the blueprint (defaults used; flagged for Shashi)
1. **Partial refunds:** not supported. A refund covers the whole order. The ledger and refund model carry amounts, so a later partial refund (per ticket) can be added.
2. **Eligibility after admission:** no refund once any ticket of the order has been admitted (request and approval refuse).
3. **Refund window:** none enforced. A refund can be requested after the slot has started, unless a ticket was admitted.
4. **Places on refund:** returned to sale (the slot's booked count goes down).
5. **Attribution:** a refund counts on the IST day it is paid out, against the original order's counter, cashier, shift and service.
6. **Shift definition:** the assignment's own `shift` when set; otherwise the default IST schedule, morning before 12:00 and evening from 12:00.
7. **Business day:** the IST calendar day (00:00–24:00).
8. **Suspension:** refunds continue while ticketing is suspended, with the same controls.
9. **Fees and charges:** none deducted.

## Providers
- `src/refund-provider.ts` `localRefundProvider` is synthetic: no money moves.
- It is idempotent by key, and can be scripted to `decline` or `timeout_after_payout`.
- The server uses it only with the local payment simulator, which is refused in production. Without a provider, the refund endpoints are not available.

## Tests
- `test/refunds.test.ts`:
  - end to end, from paid booking to refunded ticket refused at the gate
  - the redemption/refund race, both orders
  - idempotency: concurrent requests, approvals and retries; decline; lost response
  - captured-but-unfulfilled
  - reconciliation by temple, counter, shift and day at fixed IST times
  - audited refusals
  - suspension
- The journey TODO "refund approved independently and reconciles to the counter, shift and day statements".
- Replica-set checks: forced interleavings both ways, idempotency, unique indexes, rollback, unfulfilled, statement recomputed from the database, ledger invariants.
- Chrome walkthrough.

## Two approvals for every refund (decided by Shashi, 2026-12-14)

At a temple where the Executive Officer decides (any EO-final assignment there), every refund needs two approvals before money moves:

1. **Finance check**: a finance approver or workflow verifier (`verify.refunds`), never the person who asked for the refund.
2. **Final decision**: the Executive Officer (`refund.approve`), never the requester or the checker.

Where it applies:

- Ticket, seva and ritual refunds (`/v1/refunds/*`, including gateway UPI refunds): the request always waits for the check (Services → Verification queue), even when no checker is assigned yet; it is never combined with the request.
- Online room and meal refunds (cancellations and late captures): held as `refund_pending` and decided on Hospitality accounts (`/v1/hospitality/payments/refund-check|refund-decide`); nothing is sent to the provider before the EO approves.
- Counter cash refunds for rooms and meals, pilgrim vehicle service refunds, lease security deposits and hall hire refunds: the first Pay records a request and pays nothing; after the check and the EO's approval the same Pay pays exactly the approved amount once (`src/refund-approvals.ts`, `/v1/refund-approvals/check|decide`, queue on Hospitality accounts).

Temples without an EO-final assignment keep their earlier single independent approval. This is a product decision; the department has not confirmed it.
