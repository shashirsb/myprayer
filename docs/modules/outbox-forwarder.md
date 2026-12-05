# Scheduled audit outbox forwarder and monitoring

`src/outbox-forwarder.ts` (state stores: in memory and `src/outbox-forwarder-mongo.ts`). It drives the existing pipeline:
- the evidence outbox, where pending rows sit in the same document as their event
- `forwardOutbox`, which delivers in sequence order, retries row by row, and leaves failures pending with their attempts counted
- the mart sink, which is idempotent by `event_id`

It replaces the earlier 5-second timer in `src/main.ts`, which had only a per-process "busy" flag. Local only, synthetic data. The real ClickHouse check stays pending (see `lineage.md`).

## Behaviour
- **Scheduling.** `start(intervalMs)` runs again after each run ends (`MYPRAYER_OUTBOX_INTERVAL_MS`, default 5000), so runs never overlap in one process. Concurrent `runOnce()` calls join the run in flight. Errors never stop the schedule. `stop()` waits for the run in flight (on SIGTERM and SIGINT).
- **One forwarder across processes.** The MongoDB collection `outbox_forwarder` holds one document per forwarder, with a lease (owner, expiry):
  - It is taken with a conditional upsert: the lease must be free, expired or already ours.
  - A run that cannot take the lease skips (`lease_held`).
  - The lease is renewed after every batch (default lease 30 s, batches of 100, at most 50 batches per run).
  - A run that loses its lease stops, and its outcome isn't recorded (`lease_lost`). The outcome is written only while the lease is held, so it is fenced.
- **Restart.** A process that dies holding the lease is taken over once the lease expires. Rows it wrote but never marked sent are sent again, and the mart keeps one row per `event_id`. Rows it had not written stay pending.
- **Reporting-database outages.** A run that cannot deliver stops at once, and the rows stay pending. The next attempt waits with exponential backoff: 5 s doubling to a 5-minute cap, with ±25% jitter. Consecutive failures, the last error and the next attempt time are stored, so a restarted process keeps the backoff (`backing_off`). The first successful run clears them.
- **Monitoring.** The status covers aggregates only, never event content:
  - pending count and the oldest pending event (sequence, time, age in seconds)
  - last run, last success, rows sent last run and in total
  - consecutive failures, last error, next attempt
  - the lease holder and its expiry
  - health: `ok`, `lagging` (oldest pending ≥ 5 min), `stalled` (≥ 15 min), `failing` (≥ 3 consecutive failures) or `not_configured` (no mart)
- **Where status is visible:**
  - **Logs.** One JSON line per run (`outbox_forward`). Health changes log `outbox_alert` (to stderr) or `outbox_recovered`.
  - **Local status endpoint.** `GET /internal/outbox-status` exists only when `MYPRAYER_OUTBOX_STATUS=loopback`. It answers only a direct loopback connection with no `X-Forwarded-For`, `Forwarded` or `X-Real-IP` header, since behind a reverse proxy every caller would look local. Otherwise it returns 404.
  - **Command line.** `MONGODB_URI=… MONGODB_DB=myprayer node dev/outbox-status.ts` prints the status. Its exit code is 2 when the forwarder is failing or stalled.
- **Paused former owner.** One that resumes after a takeover may still write rows, which the mart collapses by `event_id`. Marking a row sent twice is harmless.

## Tests
- **`test/outbox-forwarder.test.ts`** (9), on the in-memory test mart:
  - delivery in order and batches; idle when empty
  - outage backoff sequence (5, 10, 20, 40, 80, 160, 300, 300 s), skips while backing off, one alert, recovery, jitter bounds
  - an outage mid-run
  - restart: a dead lease holder taken over after expiry, re-sent rows collapsed, backoff kept across a restart
  - overlapping runs, in one process (joined) and across forwarders (lease held), with no duplicate writes
  - lease loss
  - monitoring thresholds, and no event content in the status
  - the schedule, with no overlap and running through failures
  - the status endpoint: loopback only, proxy headers refused
- **`dev/forwarder-check.ts`**, on a real replica set, with a MongoDB-backed test mart (same contract):
  - three forwarder processes on one outbox while events keep arriving, plus a 2.5 s mart outage
  - the process **holding the lease is killed with SIGKILL**
  - verified: every event delivered exactly once in the mart view; no two processes ever wrote at overlapping times; failures and backoff recorded during the outage; no other process wrote before the dead holder's lease expired, then delivery continued; pending count and oldest age visible throughout and back to zero; chain intact

## Not yet
- Live ClickHouse (pending, local only; `deploy/wave2/clickhouse-lineage-local.sh`).
- Hooking the alert lines and the status into a real monitoring system (pilot operations).
