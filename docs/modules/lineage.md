# Audit lineage into the reporting mart (last ticketing journey item)

Local slice on synthetic data. It reuses the existing staff evidence chain, the per-event outbox and the mart contract (`src/evidence.ts`, `src/evidence-mongo.ts`, `src/clickhouse.ts`). It adds no new evidence types and no dependencies.

## What an auditor can do
- **Trace one booking by receipt number** (`GET /v1/audit/lineage?receipt=…`, page `/audit/lineage?receipt=…` in the right drawer). The trace (`src/lineage.ts` `traceReceipt`) uses only the evidence chain:
  - **Upstream** from the hold: the slot, the offering (item create, submit, catalogue approval) and the tariff (proposal, approval).
  - **Downstream**: order, payment callback, receipt, print runs and dispatch jobs, reprint request, approval and print, gate scans, refund request, decision and payout (`refund.process`).
  - **Refused actions** on any of those records: wrong printer or exhausted paid quantity, self-approval, superseded, reused or refunded tickets at the gate, a refund after admission, and so on.
  - Links follow recorded identifiers (`record`, `orderId`, `holdId`, `receiptId`, `ticketId`, `jobId`, `batchId`, `refundId`, ticket numbers). Slot, item and tariff are upstream anchors only, so other bookings of the same slot are never pulled in.
- **Check each step.** The trace recomputes each step's hash and, with a mart, checks that the row is there with the same hash. It reports missing and altered rows.
- **Reconcile reporting totals** (`GET /v1/audit/reporting`, also on the lineage page). `martTotals` counts the temple's events by action and outcome in the mart, deduplicated by `event_id` as ClickHouse `FINAL` reads it, and compares them with the source chain up to the mart's high-water mark. A gap below the mark is a mismatch. Newer events show as "not yet delivered".
- **Money.** The mart carries no amounts by contract. Money reconciles in the settlement statement (refund slice): ledger collections equal captured payments, and ledger payouts equal completed refunds. The lineage trace shows the evidence on both sides (`payment.callback`, `refund.process`), and the journey test checks that the ledger holds one collection and one payout for the traced order.

## Access
- Same rule as the audit pack. The case-bound `audit.read` assignment is needed, events are filtered to the auditor's institution and jurisdiction, the whole chain is verified, and each read is itself recorded (`authorize:audit.read`).
- Another temple's receipt answers exactly like a missing one (404).
- Cashiers, accountants and gate staff are refused (403).

## Delivery guarantees (tested)
- **Outage.** The forwarder retries row by row and stops after two consecutive failures, leaving the rest pending in the same MongoDB document as the event. A later run resumes in sequence order.
- **Lost acknowledgement.** Rows that reached the mart but were not marked sent are sent again. The mart is idempotent by `event_id` (`ReplacingMergeTree ORDER BY event_id`, read with `FINAL`), so it keeps one row per event.
- **Full replay.** Every outbox row is marked pending and forwarded again, for example after a mart restore. The mart still holds exactly one row per event, totals still match, and raw arrivals show the duplicates the mart collapsed.
- **Tampering.** A changed event fails its own hash. A lost or altered mart row is reported by the trace and by `reconcileMart`, and a lost row makes the totals mismatch.

## Local controls (demo only)
`POST /v1/dev/mart/forward {failNext}` and `POST /v1/dev/mart/replay` drive delivery to the in-memory mart in the local demo. They exist only in `dev/demo.ts`. In `src/main.ts`, lineage and reporting read the shared mart through `readMart` when `CLICKHOUSE_URL` is configured.

## Not verified locally
Live ClickHouse was not run. ClickHouse is not on conda-forge, the official download host is blocked from this workspace, and the embedded `chdb` package needs owner approval. The ClickHouse DDL, the HTTP sink and the `FINAL` read are therefore unexercised. Everything above runs against the in-memory mart with the same idempotent-by-`event_id` contract, and against the real MongoDB outbox on 8.3.7 and 7.0.34 replica sets.

## Tests
- `test/ticketing-journey.todo.test.ts`: the former TODO "lineage: every step above is reconstructable…" now passes. It covers two bookings in one slot (one refunded, one admitted with a refund refused after admission), an interrupted and resumed delivery, a full replay, the auditor's trace with all stages, temple B and cashier refusals, and the ledger.
- `test/lineage.test.ts`:
  - outage plus lost acknowledgement at three positions, then a full replay
  - detection of a lost row, an altered row and a tampered event
  - temple scope and role refusals on both endpoints and the page
- `dev/mongo-ticketing-check.ts`: the MongoDB outbox delivered with an outage and a lost acknowledgement, then a full replay. Reconciliation is exact, totals match per temple, and a refunded booking is traced.
- Chrome: the refund walkthrough ends with the temple auditor's lineage page after an interrupted delivery and a replay.
