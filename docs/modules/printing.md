# Ticket printing and reprints

Scope: printing tickets for a paid receipt on the cashier's own counter printer after a fresh face/liveness check, and replacing an issued ticket through an approved reprint.
Out of scope:
- real printer hardware (only a local test printer adapter exists)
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
- Printing happens only on a printer assigned to the cashier's own counter in the same temple, after a fresh face/liveness check (2026-12-04).
- Allowed and refused print actions are audited.
- The ticketing supervisor stays the independent reprint approver.
- **Suspension** (2026-12-04): while a temple's ticketing module is suspended, authorized cashiers may still print originals, and request, approve and print reprints, for tickets already paid for. Every control still applies: the paid-quantity cap, counter/printer, face/liveness, reprint approval and audit. New bookings remain blocked: no new holds, and a payment captured during suspension is recorded as late/unfulfilled without taking places.
- **Gate (later slice):** only an individual ticket QR is an admission credential. The receipt QR proves payment only.

## Counter, printer and face check (every print action)
Originals, approved duplicates and retries all pass the same gate. Each refusal is evidenced under the actor's own temple with its reason, and nothing is claimed or written.
1. **Counter.** The cashier's assignment `station` must be an active counter of the receipt's temple (`ticketing_counters`, unique per temple). Otherwise: 403 `counter_not_assigned`.
2. **Printer.** The printer named in the request must be an active printer of that temple, assigned to that counter (`ticketing_printers`). Otherwise: 403 `printer_not_assigned`.
   - A printer of another counter, another temple, or a disabled or unknown printer is refused the same way.
   - A retry must come from the job's own counter (`counter_mismatch`).
3. **Face/liveness step-up.** The existing identity mechanism (`/v1/step-up/start` and `/complete`, purpose `print:<counter>`) must have verified this session for this counter within the last 120 seconds.
   - Missing returns `fresh_verification_required`; expired returns `stale_verification`.
   - A failed face check, a check for another counter, or a check for another purpose does not count.
   - Development-shortcut sessions do not skip this step-up (other purposes keep their development bypass).
   - The drawer has a "Verify face to print" camera panel; tests use synthetic camera frames only.
   - Allowed print evidence records the counter, the printer and `stepUpVerifiedAt`.

## Print jobs and recovery
- A print is a job (`ticketing_print_jobs`).
  - Originals: the paid-quantity claim, the tickets, the batch and the job (status `sending`) commit together.
  - Duplicates: an approved reprint is claimed for dispatch once (`dispatched`, unique index `one_job_per_reprint`), and its job commits with that claim.
- The job is then sent to the printer adapter. Every attempt is recorded (`attempts`: sent / printed / failed / unknown), along with `ticketing.ticket.print.dispatch` evidence.
  - `printed`: done.
  - `failed_no_paper`: the printer failed before producing any paper (jam before feed, offline). The cashier can retry from the same counter through the same gate.
    - A retry sends the same tickets, numbers and QRs. It doesn't claim originals again or issue new numbers.
    - It is a conditional status change, so concurrent retries dispatch once.
    - If a ticket was replaced by a reprint meanwhile, the job isn't retried (`ticket_changed`).
  - `uncertain`: the printer gave no answer, or the adapter crashed, so paper may exist. It is never retried (`print_outcome_unknown_use_reprint`); a missing ticket is replaced through the reprint workflow.
- If the process stops between the job commit and the printer's answer, the job stays `sending` and isn't retryable. That is the safe default, since paper may exist.

## Local test printer (development only)
- `src/printer-adapter.ts` `localTestPrinter` reaches no device. It keeps what it "printed" in memory (optionally `MYPRAYER_TEST_PRINTER_SPOOL`), and can be scripted to fail next: `jam_before_paper`, `offline` or `no_response`.
- The demo uses it with synthetic counters and printers: counter 01 and 02 each have a printer, counter 03 has none.
- The server uses it only with `MYPRAYER_TEST_PRINTER=local`, and refuses it in production. Without an adapter, printing returns 503 `printer_unavailable`.
- Dev endpoints (own temple only):
  - `GET /v1/dev/test-printer/jobs/<job>` shows the received document.
  - `POST /v1/dev/test-printer/next {printer, outcome}` scripts the next outcome.

## Originals
- `POST /v1/ticketing/prints {receipt, count, requestKey, printer}` needs `ticket.print` in the receipt's temple and the counter/printer/face gate above.
- The cap is claimed with one conditional increment on the receipt: `originalsPrinted + count <= quantity`.
  - A run that would exceed it returns 409 `print_cap_reached`. It is evidenced with what was already printed and what remains.
  - Concurrent runs can't exceed the cap: the database decides, and a run that loses re-reads on the fresh state.
- Payment capture reserves one lifetime serial per paid admission in the temple and offering. Ticket numbers use `<registry code>/<permanent offering code>/<serial>`, with at least eleven digits. The offering code is assigned on its first sale (D or S, first receipt year and sequence). Receipt accounting retains its annual series. Receipts issued before this change print as `<receipt number>-<n>`.
  - Unique indexes: `ticket_number` (temple + number) and `one_original_per_position` (receipt + n).
- `requestKey` makes a run idempotent: the same key and count return the same batch. The same key with a different count returns 409 `request_key_reused`.

## Printed document
- One ticket per page (105 × 148 mm), never split across pages. The QR is vector and prints at 42 mm.
- The browser print page from the previous slice has been removed: all printing goes through the counter printer gate.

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

## Approved duplicate printing
- `POST /v1/ticketing/reprints/print {request, printer}` needs `ticket.print` and the same gate.
- It applies only to an approved reprint whose ticket is still on the approved copy.
- It prints once (409 `reprint_already_printed` afterwards).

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
- **Counter and printer setup:** there is no administration UI yet; counters and printers come from fixtures.
- **Real printer adapters:** a real adapter must report "failed before paper" only when it can guarantee no paper was produced.
- **Gate redemption:** admit once, on the current copy only, ticket QRs only.
