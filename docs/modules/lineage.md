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

## Burst writes on the evidence chain
All temples share one linear chain: a global `seq`, previous hashes, and the outbox in the same document, with temple scoping applied when read. Every append therefore competes for the same head. Before this change, a plain append retried 20 times back to back and then failed with `Evidence append contention`. Under a burst (`dev/evidence-stress.ts`, 64 in flight) about 2% of calls failed. The chain stayed intact, so this was a liveness failure, not a safety one. The fix (`src/evidence-mongo.ts`) changes only the retry and scheduling. The chain format, hashing, outbox and indexes are unchanged.
- **Plain appends** (refusals are evidenced this way) from one process go through one lane, so they never race each other.
- **Contention retries** use jittered exponential backoff (2 ms doubling to a 200 ms cap) within a 20 s time budget, replacing the fixed 20 attempts. This applies to plain appends and to every transaction runner.
- **Evidenced transactions** are bounded to 4 in flight per process (`MYPRAYER_EVIDENCE_TX_IN_FLIGHT`), served first come, first served. They commit one at a time on the head anyway. Running more at once only multiplied write conflicts, which the driver retries internally without backoff. The bound is a semaphore, not a lock, so a paused transaction (as in the race tests) does not stop the others.
- **Tests:** `test/evidence-contention.test.ts` for the policy; the replica-set check "burst writes" (240 appends, 64 in flight); and the repeatable stress command:
  `MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0' node dev/evidence-stress.ts <rounds> <in-flight> <per-round> <processes>`
- **Pilot limits (owner decision, 2026-12-04).** This release keeps the shared evidence chain. The measured local figures below are the pilot limits; they are not production capacity claims. Measured on the 4 December 2026 workspace runs, synthetic data, commit b59b6c6:
  | Load | MongoDB | Evidenced writes per second | p99 latency | Worst call | Failures |
  |---|---|---|---|---|---|
  | 1 server process, 64 concurrent writers | 8.3.7 | 158–168 | 1.3–1.5 s | 1.8 s | 0 / 6,000 |
  | 3 server processes, 64 each (192 concurrent) | 8.3.7 | 100–121 | 5.3–6.6 s | 7.2 s | 0 / 5,400 |
  | same two loads | 7.0.34 | 156–207 | ≤ 4.3 s | 4.5 s | 0 / 3,800 |

  For planning, treat **about 100 evidenced writes per second across all temples, with p99 latency up to about 7 s at that load**, as the pilot ceiling. A representative pilot load test on production-like hardware should confirm or replace these numbers.
- **Per-temple chains are deferred.** They will not be built until both of these hold:
  1. A representative load test shows the shared chain is a bottleneck.
  2. The design for the auditor verifier and the mart migration (per-temple `seq`, cross-chain ordering, the mart's ORDER BY and reconciliation) is written and reviewed.
- **Still open:** a single chain caps throughput for all temples combined (about 100 evidenced writes per second locally with 3 processes). Per-temple chains would lift that, but they change auditor verification and the mart's `seq`, so they are a design decision, not part of this fix.

## Real ClickHouse harness
`deploy/wave2/clickhouse-lineage-local.sh` starts the repo's pinned `clickhouse/clickhouse-server:24.8-alpine` on 127.0.0.1 with throwaway credentials and runs `server/dev/clickhouse-lineage-check.ts`. That check covers the contract DDL, the production `clickhouseSink` with an outage and a lost acknowledgement, `readMart` FINAL compared event for event with MongoDB, a full replay plus `OPTIMIZE ... FINAL`, and temple-scoped totals compared with MongoDB. It exits 2 with `BLOCKED` when the image is not present locally.

## Real ClickHouse acceptance: pending
This stays open until `deploy/wave2/clickhouse-lineage-local.sh` passes against a disposable localhost instance of the pinned `clickhouse/clickhouse-server:24.8-alpine`, on synthetic data. Owner clarification, 2026-12-04: this means local only, never a cloud, staging or production ClickHouse. In the build workspace, Docker starts, but the image pull is refused by the workspace egress proxy: `registry-1.docker.io` is not on the allowlist (`Forbidden (agent proxy: no rule or network setting allows this host)`). The check can run in any approved local Docker environment where the image is available.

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
