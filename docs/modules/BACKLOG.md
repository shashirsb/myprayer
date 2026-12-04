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
Registry slice (module 2 scope for this journey): permanent temple IDs, Ministry onboarding and per-temple ticketing module settings (state and service kinds), two-person and jurisdiction-scoped, with catalogue and tariff writes gated by module state. Design, compatibility backfill, open decisions and the catalogue-approval slice that must follow are in `docs/modules/registry.md`. Every temple is a separate tenant keyed by its permanent ID; each later slice carries the same server-side boundary and two-temple isolation tests.

Publication slice: statewide definitions (versioned, adopted per temple as temple-owned records) and temple-specific local offerings with independent jurisdictional Ministry review, plus the single eligibility rule every catalogue read or publication surface uses (`docs/modules/catalogue.md`). Slots slice: temple-owned IST slots and capacity, and expiring, idempotent counter holds with a frozen price snapshot (`docs/modules/slots.md`). Booking slice: an active, unexpired hold becomes a booking only through an authenticated payment callback (local simulator only). Capacity moves from held to booked exactly once, the held tariff is frozen, and exactly one receipt is issued with per-temple numbering and a signed QR that verifies publicly with safe fields only (`docs/modules/bookings.md`). Printing slice: originals per receipt capped at the paid quantity across print runs (one number and QR per ticket), one-time print jobs, and approved reprints with a recorded reason, a different authorized approver, the DUPLICATE background watermark and immediate invalidation of earlier QRs (`docs/modules/printing.md`). Next: gate verification (redemption against the current ticket copy), named counter printers with step-up, then refunds of captured-but-unfulfilled payments under module 5.

Throughout: role-scoped telemetry and lineage, approved imagery and the right drawer, evidence recorded per the obligations register.
