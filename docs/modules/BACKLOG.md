# MyPrayer module order and backlog (owner decision, 2026-11-30)

1. **Identity & Access** (merged in PR #8): staff identities and enrollment, credentials and OTP delivery, sessions, roles and
   assignments, server-side authorization policy, access audit events, shared face/liveness verification; role-specific Ministry and Temple workspaces.
2. Temple registry, onboarding and per-temple module settings.
3. Darshan and seva catalogue, approval, slots, e-ticket issue and gate verification.
4. Counter assignments, receipt/ticket print and audited reprint.
5. Fund collection, receipts, refunds and reconciliation.
6. Accommodation and food/prasada service.

Modules 2-4 are designed and released as one temple ticketing journey after the whole journey passes locally. Acceptance spec:
`server/test/ticketing-journey.todo.test.ts`. The tariff slice implements a scoped darshan and seva staff catalogue and two-person tariff approval. The remaining 12 acceptance scenarios stay open. Modules 5-6 stay in the backlog.

Tariff decisions require an explicitly assigned `tariff.approve` permission on the appointed administrator role, a current authority instrument, and an independent person in the same temple scope. This is the first engineering routing rule. Departmental approval routes remain pending confirmation. Each proposal has one calendar start date in IST. The latest approved revision whose date has arrived is effective; pending revisions never set the rate. Proposed and approved revisions retain their reasons and actor references.

The staff audit chain and existing outbox record `ticketing.catalogue.read`, `ticketing.item.create`, `ticketing.tariff.propose`, and `ticketing.tariff.approve`. Item and tariff IDs link the records, and approval evidence links to the proposal event. Mutations require MongoDB transactions on a replica set or sharded cluster. Auditors see events through their existing temple scope. The local demo uses two synthetic accounts and in-memory data.
Throughout: role-scoped telemetry and lineage, approved imagery and the right drawer, evidence recorded per the obligations register.
