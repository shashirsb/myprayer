# ClickHouse audit mart: operating notes (documentation only; nothing is provisioned)

Owner approved self-hosting open-source ClickHouse on GCP for the single end-of-project deployment. These notes are a starting point to be
confirmed by measurement. The DDL (`server/src/clickhouse.ts`) and the HTTP sink have never run against a real ClickHouse; the packaged run is pending.

## What was measured locally
* A typical authorization evidence event is about 730 bytes of JSON in the MongoDB evidence log (1,000 synthetic events, measured, including the hash chain).
* The mart row keeps 21 columns without the event detail, so it is smaller; columnar compression on repeated strings (actor, role, institution, action) typically gives
  several-fold reduction, but the actual ratio is **unmeasured** until real ClickHouse runs.
* Real event rates are unknown. No production traffic exists. Capacity below is therefore a method, not a forecast.

## Sizing method
Daily raw volume = events per day x ~0.75 KB. Example with explicit assumptions: 200 counters x 600 authorized actions per day, plus sign-ins and
reads, about 150,000 events per day, about 110 MB per day raw, about 40 GB per year raw before compression. Replace these numbers with pilot measurements.
At this scale the workload is small for ClickHouse; the dominant cost is operational, not compute.

**Starting recommendation (to be validated):** one VM, 4 vCPU, 16 GB RAM (for example an `e2-standard-4` or `n2-standard-4`), 200 GB SSD persistent disk
for data, a separate boot disk, in the same region as the application. ClickHouse itself advises generous RAM for production; do not go below 16 GB.
Resize only on measured evidence: insert latency, merge backlog (`system.merges`), part count per partition, query p95 for `FINAL` reads used by reconciliation, and disk growth.
A single node means a restart is an outage for the mart only; the application keeps writing to the MongoDB outbox and the forwarder catches up (tested with fakes).

## Network isolation
* Private IP only; no public address. Firewall allows the application's forwarder and the reconciliation job on the HTTP(S) port, and the analyst network on the query port; deny everything else, including the native port from outside.
* TLS on the HTTP interface (the sink refuses plain http outside development). Separate users: write-only insert user for the forwarder, read-only user for analysts and reconciliation, an admin user not used by the application. Passwords from the secret manager, not environment files.
* Dedicated VPC subnet and service account with no project-wide roles; OS login and no password SSH. No outbound internet except package and monitoring endpoints.

## Pilot deployment (co-located, private)
The release deploys ClickHouse on the existing VM as described in `deploy/release/README.md` ("Private ClickHouse"): dedicated Docker network, no published port, HTTPS only with a private CA that the application validates, one application login limited to the mart table, memory capped. This is the agreed pilot compromise on the shared 8 GB VM; the sizing and dedicated-host advice above still applies before real volume.

## Backups and recovery
* The MongoDB evidence log is the system of record; the mart can be rebuilt from it (`reconcileMart`). That is the primary recovery path and should be rehearsed.
* Also schedule persistent-disk snapshots (daily) and ClickHouse native backups to a bucket with retention agreed with the department (the retention period is an open register item, `ENG-records-retention`).
* Restore drill before go-live: restore a snapshot into a scratch VM, run reconciliation, confirm zero missing, duplicate or altered rows.

## Operational readiness checklist (all pending)
1. Run the packaged DDL, insert, retry, duplicate and reconcile checks (`deploy/wave2/extended-checks.sh`) against a real ClickHouse.
2. Load test with a replay of synthetic events at 10x the assumed rate; record insert latency, merge backlog and memory.
3. Alerts: forwarder failures (`mart_forward_failed`), outbox depth, reconciliation drift, disk above 70%, merges falling behind, failed logins to the admin user.
4. Patching and version pin policy; a documented upgrade and rollback; named on-call owner.
5. Data-protection review: the mart holds person identifiers, roles and institutions, never credentials, OTPs or biometric material (guard tested).
