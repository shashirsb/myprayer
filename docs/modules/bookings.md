# Bookings, synthetic payment callbacks and tickets/receipts

Scope: turn an eligible counter hold into a paid booking with exactly one ticket/receipt. There is no real payment provider: the only callback source is the local payment simulator, and it carries synthetic data only.
Out of scope: real payment integrations, gate redemption, printing/reprint, and refunds.

## Flow

1. **Order.** A counter user with `ticket.issue` in the hold's temple creates a payment order for an active, unexpired hold (`POST /v1/ticketing/orders`, or *Create payment order* in the hold drawer).
   - The order copies the hold's frozen `totalMinor` and currency, so the price can't change afterwards.
   - There is one order per hold (unique index `one_order_per_hold`). Repeating the request returns the same order.
   - A hold in another temple returns 403 and is evidenced under the actor's own temple.
2. **Callback.** `POST /v1/payments/simulator/callback` receives a raw JSON body `{eventId, orderId, temple, amountMinor, currency, status: captured|failed, occurredAt}` and the header `x-myprayer-signature` (hex HMAC-SHA256 of the raw body with `MYPRAYER_PAYMENT_SECRET`).
   - An invalid signature returns 401 `signature_invalid` and is evidenced. A malformed body returns 400.
   - Everything below runs in one transaction.
3. **Confirmation.** This runs in the same transaction as the callback, in this order:
   - Re-check the module and definition fences.
   - Convert the hold, which must be `active` with `expiresAt > now` on a fresh clock.
   - Move capacity: `held -= q`, `booked += q`, under the condition `held >= q`.
   - Take the next per-temple number.
   - Insert the booking and the receipt.
   - Mark the order paid.
   - Record the evidence `ticketing.receipt.issue` and `payment.callback`.
   - Any failure rolls the whole transaction back. A concurrent change triggers a retry on a fresh clock, up to 3 attempts.

Capacity invariant: `held + booked ≤ capacity`. Holds, the capacity update and availability all count `booked`. A converted hold is never expired or released, so a place can't be returned twice.

## Callback outcomes (every event is retained in `payment_events` and evidenced)

| Outcome | When | Effect |
|---|---|---|
| `booked` | bound, captured, hold active and unexpired | booking and receipt issued |
| replay (`replayed: true`) | same `eventId` and identical body | the original outcome is returned; nothing changes |
| 409 `event_id_reused` | same `eventId`, different body | refused and evidenced |
| `rejected` / `order_not_found`, `tenant_mismatch`, `amount_mismatch` | order unknown, temple code not the order's temple, or amount/currency differs from the order | order unchanged |
| `failed_recorded` | status `failed` | order `failed`; the hold keeps running to its expiry |
| `duplicate_capture` | a second distinct capture for an already paid order | no second booking |
| `late_unfulfilled` (`hold_expired`, `hold_not_active`, `module_closed`, `definition_closed`) | captured after the hold lapsed or the module or definition closed | order `captured_unfulfilled`; **no capacity is taken or resurrected**; queued for refund handling (module 5) |

## Numbering

`<registryCode>/TKT-<IST year>/<seq, 6 digits>`, with one counter per temple and series in `ticketing_receipt_counters`.
- The counter is incremented inside the confirmation transaction, so a rollback doesn't consume a number.
- Unique indexes `receipt_number_per_series` and `receipt_number` reject duplicates in the database.
- Two temples number independently.

## QR and public verification

- The QR token is `MPQ1.<base64url {t: registryCode, n: number, r: receiptId}>.<base64url HMAC-SHA256>`, signed with `MYPRAYER_QR_SECRET`.
- Verification uses `GET /v1/public/receipts/verify?qr=…` or, bound to a temple, `/v1/public/temples/<code>/receipts/verify?qr=…`.
  - It returns `valid: false` for a modified token, an unknown receipt, or a token presented at another temple.
  - A valid token returns only: number, temple {registryCode, name}, offering name, kind, date, start, end, quantity, total, issuedAt and status. Internal IDs, institution IDs, order and payment data are not returned.
- The drawer shows the receipt number, the QR image and the token text. The QR is an inline SVG built from the module matrix of `qrcode-generator` 2.0.4 (MIT, no dependencies; approved by the owner on 2026-12-03), with error correction M and a 4-module quiet zone. The markup contains no script, link or token text.

## Configuration and gating

- Bookings are enabled only when `MYPRAYER_QR_SECRET` and `MYPRAYER_PAYMENT_SECRET` (each at least 32 characters) are set.
- The simulator endpoints (`/v1/payments/simulator/callback`, `/v1/dev/payment-simulator`) need `MYPRAYER_PAYMENT_SIMULATOR=on` and are refused in production.
- The local demo generates random secrets per process.

## Tests

- `test/bookings.test.ts`
- the four former TODOs in `test/ticketing-journey.todo.test.ts`
- the replica-set checks in `dev/mongo-ticketing-check.ts`: rollback, contention, callbacks, a forced expiry/confirmation interleaving, two-temple numbering and QR
- the Chrome walkthrough in `deploy/wave2/test-ui.mjs`

## Open decisions

- Refund and reconciliation workflow for `captured_unfulfilled` orders (module 5).
- Real provider integration: webhook authentication, provider order IDs and settlement.
- Gate redemption states for receipts.
- Print slice (owner requirement, 2026-12-03): for every ticket type, the print step asks for the number of tickets and prints them in one go. Each printed ticket gets its own ticket number (and QR) under the paid receipt; the count can't exceed the paid quantity, and a reprint is recorded and marked as such.
