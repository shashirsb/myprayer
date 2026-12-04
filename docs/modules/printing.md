# Ticket printing and reprints

Scope: printing tickets for a paid receipt, and replacing an issued ticket through an approved reprint.
Out of scope:
- printer and device integration, and step-up identity at the printer
- gate redemption
- refunds

Authority rules are illustrative. The owner's decisions (2026-12-03/04) are recorded below.

## Owner decisions
- For any ticket type, the counter enters a number of tickets and prints that many in one go.
- Originals per receipt are capped at the paid quantity across all print runs. For example, with 5 paid the cashier can print 5 together, or 3 now and 2 later.
- Each original has its own ticket number and QR.
- Once all originals are issued, any replacement must go through the reprint workflow.
- A reprint needs a recorded reason and a different authorized approver.
- Every reprint carries the DUPLICATE background watermark.
- An approved reprint immediately invalidates every earlier QR for that ticket. Only the newest copy can be used at the gate.

## Originals
- `POST /v1/ticketing/prints {receipt, count, requestKey}` needs `ticket.print` in the receipt's temple, on a station-bound assignment.
- The cap is claimed with one conditional increment on the receipt: `originalsPrinted + count <= quantity`.
  - A run that would exceed it returns 409 `print_cap_reached`. It is evidenced with what was already printed and what remains.
  - Concurrent runs can't exceed the cap: the database decides, and a run that loses re-reads on the fresh state.
- Numbers are `<receipt number>-<n>`, where `n` is 1…quantity.
  - Unique indexes: `ticket_number` (temple + number) and `one_original_per_position` (receipt + n).
- `requestKey` makes a run idempotent: the same key and count return the same batch. The same key with a different count returns 409 `request_key_reused`.

## Print jobs (open once)
- A run of originals, or an approved reprint, opens once at `/temple/print?batch=…` (or `?reprint=…`). Opening is a conditional claim, so concurrent opens render once.
- A second opening shows a refusal page. A lost or spoiled ticket needs a reprint.
- A run opened after one of its tickets was reprinted prints only the tickets still on their original copy.
- Layout: one ticket per page (105 × 148 mm), never split across pages. The QR is vector and prints at 42 mm.

## Reprints
1. **Request.** `POST /v1/ticketing/reprints {ticket, reason}` needs `ticket.reprint.request`.
   - A reason of 5–300 characters is required.
   - There is at most one pending request per ticket. This is enforced by the partial unique index `one_pending_reprint_per_ticket`; a second request returns 409 `reprint_pending`.
2. **Decide.** `POST /v1/ticketing/reprints/decide {request, decision: approve|reject, note}` needs `ticket.reprint.approve`. This is an authority action:
   - The approver must hold a valid authority instrument, which is recorded as `authorityReference`.
   - The approver must be a different person from the requester. A requester gets 403 `self_approval_refused`, which is audited.
   - A rejection needs a reason.
   - A request can be decided once. Concurrent approvals produce one new copy; the others get 409 `reprint_not_pending`.
3. **Switch-over.** Approval moves the ticket from copy n to copy n+1, with a new copy ID and QR, in the same transaction as the decision and its evidence.
   - The evidence lists `invalidatedCopies` (1…n).
   - Before the commit the old QR still verifies; after it the old QR is void. Two copies are never valid at the same time.

## QR and verification
- Ticket token: `MPT1.<base64url {t: registry code, n: ticket number, k: ticket id, c: copy, i: copy id}>.<HMAC-SHA256>`, signed with `MYPRAYER_QR_SECRET`.
- `GET /v1/public/temples/<code>/receipts/verify?qr=…` accepts both receipt and ticket tokens.
  - A ticket token is valid only while its copy is the ticket's current copy.
  - A replaced copy returns `{valid: false, reason: "superseded"}`.
  - A valid ticket returns safe fields only: number, receipt number, temple, offering, kind, date and time, ticket i of n, copy, duplicate, and issuedAt.
- The receipt QR proves payment and is not an admission pass. The gate slice will admit on ticket QRs only.

## Watermark
- Every copy after the first carries a DUPLICATE watermark across the whole ticket background, showing the copy number and the reprint time in IST. It also has a boxed label: "DUPLICATE · copy n · reprinted … · earlier copies are void".
- The watermark is an SVG layer behind the content, not a CSS background, so it prints even with the browser's "background graphics" option off. This was checked by printing to PDF without background graphics.
- The QR keeps its own white quiet zone on top, so the watermark doesn't affect scanning.

## Roles (illustrative)
- `cashier` now includes `ticket.print` and `ticket.reprint.request`, so the counter can print as the owner described.
- `ticketing-supervisor` approves.
- The demo adds `demo-ticketing-supervisor`, a separate person.

## Tests
- `test/printing.test.ts`
- 3 converted journey TODOs: out-of-scope print, reprint reason/approval/mark, no self-approval
- replica-set checks in `dev/mongo-ticketing-check.ts`:
  - cap and concurrency
  - forced interleaving at the claim
  - rollback
  - unique indexes
  - concurrent reprint requests and approvals
  - forced switch-over interleaving
  - concurrent print-job opens
  - two temples
- Chrome walkthrough in `deploy/wave2/test-ui.mjs`.

## Open items
- Named counter printers and face/liveness step-up before printing (journey TODO).
- Gate redemption: admit once, on the current copy only.
- Suspension behaviour: while ticketing is suspended, printing and reprints of already-paid tickets still work, because they serve devotees who have paid. Flag this if it should be blocked.
