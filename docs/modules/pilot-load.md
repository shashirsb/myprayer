# Pilot load test and alerting (local)

Local only, synthetic data: a local stack (`dev/local-stack.ts`, synthetic roster), its MongoDB replica set and a real local ClickHouse. No live load, no paging, no production services. Harness: `server/dev/pilot-load.ts`; it refuses any base URL other than loopback.

## Reproduce
```
# MongoDB replica set and ClickHouse 24.8.14.39 running locally (loopback), then a fresh stack:
MYPRAYER_DEMO_ROSTER=synthetic MONGODB_DB=myprayer_local_pilot_load PORT=8094 MYPRAYER_OUTBOX_INTERVAL_MS=1000 \
  CLICKHOUSE_URL=http://127.0.0.1:18123/ CLICKHOUSE_USER=ci CLICKHOUSE_PASSWORD=... node dev/local-stack.ts &
PILOT_BASE=http://127.0.0.1:8094 MONGODB_DB=myprayer_local_pilot_load PILOT_STEADY_SECONDS=180 PILOT_PREBOOK=80 \
  PILOT_OUTAGE=stop-start CLICKHOUSE_STOP_CMD=./ch-stop.sh CLICKHOUSE_START_CMD=./ch-start.sh PILOT_ALERT_SCALE=0.1 \
  node dev/pilot-load.ts > pilot-load.json
```
On the Mac Docker stack, the same harness runs against `127.0.0.1:8090`. The outage commands become `docker stop` and `docker start` of the ClickHouse container (see `deploy/local-demo/RUNBOOK-wave-2026-12-05.md`).

## Scenario
- **Temples.** Two synthetic temples (`syn-temple-a`, `syn-temple-b`) with their own counters, gates, offerings, approved tariffs and reviewed offerings. Only two synthetic temples have an independent tariff approver persona.
- **Setup:**
  - module activation through the two-person registry flow
  - offering, tariff and approval, catalogue submission and review
  - slots: a gate slot opening during the run; steady slots later; a 20-place burst slot
- **Pre-booking:** 80 tickets (40 per temple) for the gate slot. Each goes hold → order → simulated payment → face step-up → print on the local test printer.
- **Steady profile** (180 s; defaults, all configurable):

  | Stream | Rate | What it does |
  |---|---|---|
  | Bookings | 2/s | end to end, alternating temples and slots |
  | Public availability reads | 10/s | |
  | Gate scans | 1/s | of pre-booked tickets; 1 in 10 re-presents an admitted ticket, which must be refused |

- **Outage.** The middle third of the steady phase: the ClickHouse server is stopped, then started again (about 60 s).
- **Burst profile (festival opening),** per temple:
  - 60 concurrent single-place holds for the last 20 places
  - 200 concurrent public reads
  - 40 concurrent scans
- **Drain.** The forwarder runs every second; the harness waits until the outbox is empty.
- **Checks:**
  - capacity (held + booked ≤ capacity; held equals the active holds; booked equals the bookings)
  - no ticket admitted twice
  - gapless, unique receipt numbering per temple
  - the evidence hash chain
  - reconciliation of the evidence log with the deduplicated mart (FINAL): no missing, no altered event; raw rows may exceed FINAL while re-sent duplicates are unmerged

Sessions: the product throttles password sign-in to 5 per login per minute, so each role and temple uses one session carrying concurrent requests (virtual counters). Printing uses the local test printer; physical printing is measured separately (`printer-agent.md`).

## Alert rules and thresholds
A monitor samples `/internal/outbox-status` (loopback only) and the harness's own API metrics every 2 s. It evaluates these rules and routes `firing` and `resolved` notifications to a local test sink: an HTTP receiver on loopback that writes JSON lines, with routes `page-test` (critical) and `ticket-test` (warning). Nothing pages anyone.

| Alert | Severity → route | Threshold (production) | For | Rationale |
|---|---|---|---|---|
| OutboxDeliveryFailing | critical → page | 3 consecutive failed forwarder runs | 1 sample | With 5 s → 10 s → 20 s backoff, 3 failures means about 35 s of mart unreachability, more than a transient blip. Matches the forwarder's own `failing` health (`failureAlert` 3). Audit delivery is a compliance control, so it pages. |
| OutboxDeliveryStalled | critical → page | oldest pending event ≥ 900 s | 1 | 15 minutes without delivery breaks the reporting freshness promised to auditors and makes reconciliation windows unreliable. Matches `stallSeconds`. |
| OutboxDeliveryLagging | warning → ticket | oldest pending ≥ 300 s | 2 | 5 minutes behind is visible on dashboards but not yet a control failure. Matches `lagWarnSeconds`. Two samples avoid flapping on one slow batch. |
| OutboxBacklogHigh | warning → ticket | pending ≥ 5 000 | 2 | About 25 minutes of evidence at the measured pilot write rate; the forwarder drains 5 000 rows per run. A growing backlog with low age means a burst; with high age the lag alerts fire as well. |
| ApiLatencyHigh | warning → ticket | staff API p95 over 30 s ≥ 1 500 ms | 3 | Counter and gate staff wait on these calls with a devotee in front of them. Measured local p95 is tens of milliseconds, so 1.5 s means a real degradation, not jitter. |
| ApiErrorsHigh | critical → page | unexpected 5xx or network errors ≥ 1 % over 30 s | 2 | Expected refusals (sold out, already admitted, quota) are excluded; any sustained 5xx at the counter is an outage. |
| CapacityInvariantViolated | critical → page | any slot over capacity or out of balance | 1 | Overselling is the core business invariant; one occurrence pages. |
| EvidenceChainBroken | critical → page | the chain does not verify | 1 | Tamper evidence. |
| MartReconciliationMismatch | critical → page | a missing or altered event after drain | 1 | The mart must equal the evidence log once delivered. |

In this local run the lag thresholds are scaled by `PILOT_ALERT_SCALE=0.1` (30 s lag, 90 s stall). That lets a one-minute outage exercise the lagging and stalled alerts. The scaling is reported in the output and is not a production setting.

## Runbook anchors
- <a id="outbox-delivery-failing"></a>**Outbox delivery failing.** Check ClickHouse reachability and credentials from the app host (`/readyz`, then the forwarder's `lastError` in `/internal/outbox-status`). Events stay pending in MongoDB and nothing is lost. When the mart is back, the forwarder resumes after its backoff; confirm `pending` returns to 0 and run the reconciliation check.
- <a id="outbox-lag"></a>**Outbox lag or backlog.** If `consecutiveFailures` is 0, the forwarder is keeping up slowly. Check the lease holder (a stuck process holds it until expiry), the run interval, and the mart's insert latency. If failures are above 0, follow the failing runbook.
- <a id="api-latency"></a>**API latency.** Check MongoDB (slow queries, replica-set health) and host CPU. Transactions that retry on write conflicts (holds on one slot) raise p95 during bursts; expect that during a festival opening.
- <a id="api-errors"></a>**API errors.** Read the server log for the failing route. A failed evidence write fails the request by design (fail-closed audit).
- <a id="capacity-invariant"></a>**Capacity invariant.** Stop selling for the slot (close it). Compare holds and bookings with the slot counters, and keep the evidence. This should never happen: the counters move only in the same transaction as the hold or booking.
- <a id="reconciliation"></a>**Reconciliation.** Run `src/verify-evidence.ts` and the reconciliation in this harness. A missing event means it is still pending or was dropped by the mart. An altered event means investigate tampering.

## Results
See `claude/integrated-wave-2026-12-05.md` in the project and the `pilot-load.json` delivered with this wave.
