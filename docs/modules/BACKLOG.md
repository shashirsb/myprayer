# MyPrayer module order and backlog (owner decision, 2026-11-30)

1. **Identity & Access** (current milestone; draft PR #8): staff identities and enrollment, credentials and OTP delivery, sessions, roles and
   assignments, server-side authorization policy, access audit events, shared face/liveness verification; role-specific Ministry and Temple workspaces.
2. Temple registry, onboarding and per-temple module settings.
3. Darshan and seva catalogue, approval, slots, e-ticket issue and gate verification.
4. Counter assignments, receipt/ticket print and audited reprint.
5. Fund collection, receipts, refunds and reconciliation.
6. Accommodation and food/prasada service.

Modules 2-4 are designed and released as one temple ticketing journey after the whole journey passes locally. Acceptance spec:
`server/test/ticketing-journey.todo.test.ts` (all items are `todo`; nothing there is implemented). Modules 5-6 stay in the backlog while module 1 is open.
Throughout: role-scoped telemetry and lineage, approved imagery and the right drawer, evidence recorded per the obligations register.
