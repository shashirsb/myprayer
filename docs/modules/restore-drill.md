# SH-04 backup and restore drill (development only)

`server/dev/restore-drill.ts` rehearses a full loss and restore on disposable synthetic data. It creates `myprayer_drill_*` databases and a temporary backup directory, and removes both at the end. It refuses to run when `MYPRAYER_ENVIRONMENT` or `NODE_ENV` is `production`.

    MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/restore-drill.ts

What it proves (each step timed, non-zero exit on any failure):

1. Seed two synthetic temples through the real services (amenity points, paid bookings, a consented SMS, a cancellation, a refund, journal entries, evidence).
2. Logical backup: canonical EJSON per collection, index definitions, SHA-256 manifest.
3. Loss: the source database is dropped.
4. Restore into a new database, after the manifest is verified.
5. Every collection has the same count, content hash and indexes (unique and partial included).
6. The evidence chain verifies on the restored database.
7. The amenity journal balances and equals the source trial balance; refunds payable reconciles.
8. The restored application works: a replayed request returns the original booking, a new booking takes the next number, temple B is unchanged and invisible to temple A, and an unsubscribe link issued before the loss still works.
9. A tampered backup (one changed document, or a changed manifest) is refused before anything is written.

Results (2026-12-09, local Docker): 9/9 steps on Mongo 8.0 and 7.0. Backup about 0.3 s, restore about 3.3 s, verify about 0.3 s on this data size. Logs are in the project files under `pre-gcp-batch-2/logs/sh04-restore-drill-*.json`.

Not covered, and still departmental or infrastructure decisions (RN-18.91): the production backup design (immutable, geo-redundant, NIC or empanelled hosting), retention, recovery time and point objectives, key custody for the HMAC keys that the unsubscribe links and check codes depend on, and a drill against the managed database itself. The drill shows the application data and indexes survive a logical backup and restore; it does not replace a provider snapshot test.

## Migration rehearsal and bounded load test (pre-GCP batch 3)

`server/dev/migration-rehearsal.ts` seeds a disposable `myprayer_migr_*` database with the earlier release (default `acf192e`, checked out as a detached worktree under `/tmp`), starts this checkout on it twice, exercises the new features on the earlier records, and finally opens the upgraded database with the earlier code again.

    MONGODB_URI='mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' node dev/migration-rehearsal.ts [--from <commit>]

It checks that every document the earlier release wrote is unchanged, that every earlier index is kept, and that a second start changes nothing. It also checks that new operations work on earlier records: QC, transfer and count on an earlier stores lot, and a cancellation refund on an earlier booking. An export that failed under the earlier release is retried and followed by a new export, and no journal entry may reach the destination twice. The evidence chain must verify across both releases, and the earlier code must still read the upgraded database.

Finding (fixed in the same batch): a batch that failed before export claims existed left its entries unclaimed. Retrying it under its key sent the entries but did not mark them, so the next export sent them again. The retry now claims them, and refuses with `export_entry_claimed_elsewhere` if another batch already carried one.

Known rollback limit: the earlier code reports a lot with an approved count adjustment as not reconciled (`acceptedEqualsOnHandPlusIssued`), because it does not know about count adjustments. It still reads everything else.

`server/dev/load-test.ts` is a bounded load test at the service layer over a real replica set, with no HTTP. It is capped at 64 in flight, 2,000 bookings per temple and 300 s. By default it runs two temples at once with 24 in flight:
- 800 vehicle-service bookings per temple, across 3 services at the AM-10 pilot ceiling of 200 a day, with 10% retries under the same key;
- 300 stores issues per temple, asking for 3,000 ml from a 2,000 ml lot;
- 60 reads of the stores view per temple.

It checks:
- bookings never exceed capacity, numbers are unique, and every retry returns the original booking;
- issues never exceed the lot;
- each temple's journal balances and equals the fees taken;
- each temple sees only its own records;
- the evidence chain verifies.

These are latency figures for sizing evidence on a laptop container, not a production capacity claim.
