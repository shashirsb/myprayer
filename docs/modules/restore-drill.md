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
