# Pilgrim Amenities (Module 14)

Branch `pilgrim-amenities` from `main` 2e1ca94 (after Festival Control, PR #19, and Staff & Governance, PR #20). Local only: synthetic fixtures and
local services, no SMS, no payment rails, no credentials. Nothing here claims departmental approval.

Twelve departmental rules, **AM-1 … AM-12**, live in `server/src/amenities-policy.ts` with proposed values, rationale and the approver each needs.
They are decided through the Ministry pilot-rule path (family AM: propose, review, decide). A decision recorded by synthetic accounts is labelled
`approved-synthetic-fixture` and is never production eligible. In production every amenity write and the module activation are refused
(`amenity_rules_pending`) until each rule has a non-synthetic approved version. The module key is `amenities` on the hospitality module gate
(two-person Ministry activation).

## Scope built

| Area | Where |
|---|---|
| Amenity points (footwear, cloak room, phone, bathing ghat, rest hall, tonsure hall, parking, vehicle services), hours, status, fees approved by a different person (AM-1) | `src/amenities.ts` |
| Deposits with claim token and check code (HMAC of the deposit id, shown once to the issuer, never stored), wrong-code lock, return (AM-2); sealed phone pouches (AM-3) | `src/amenities.ts` |
| Lost-token claims decided by the supervisor (AM-4); unclaimed sweep and disposal proposed and decided by different people (AM-5) | `src/amenities.ts` |
| Custody, handover with blind count, disputes, supervisor takeover (AM-6) | `src/amenities.ts` |
| Bathing and rest entries within capacity, overstay flags (AM-7); tonsure slots, walk-ins, barber roster, check-in, completion, no-shows, contact erasure (AM-8) | `src/amenities-ops.ts` |
| Parking per vehicle class, one pass per plate, matching-plate exit, lost pass, plate erasure (AM-9); vehicle services configured per temple, approved before offered, daily capacity (AM-10) | `src/amenities-ops.ts` |
| Routes and shuttles, published by a different person, revisions; Festival Control shuttles and accessible routes shown read only; public page (AM-11) | `src/amenities-ops.ts`, `GET /v1/public/temples/{code}/amenities` |
| Ministry oversight, jurisdiction scoped, counts only (AM-12) | `/ministry/amenities`, `/v1/ministry/amenities*` |
| Right-drawer pages, temple and Ministry navigation | `src/amenities-pages.ts`, `temple.ts`, `ministry.ts` |

Reused: hospitality store and module gate, Identity & Access assignments (station-bound counters), evidence chain and lineage, pilot rules,
Festival Control (shuttles and accessible routes of approved or live festivals). No new roles or permissions.

## Role mapping (engineering proposal; blueprint not in repo)

| Who | Permission | Does |
|---|---|---|
| Executive officer | `slot.configure` | Registers points, capacity and hours, proposes fees, drafts vehicle services and routes |
| Approver (a different person) | `tariff.approve`, `policy.approve` | Approves fees, services, disposals; publishes routes |
| Amenity supervisor (module supervisor) | `module.tasks.assign` | Opens and closes points, barber roster, lost tokens and passes, handover disputes and takeover |
| Attendant (cashier bound to an amenity station) | `ticket.issue` | Deposits, returns, entries, appointments, parking at their own station's points only |
| Barber (ritual worker) | `ritual.fulfil` | Sees and completes their own checked-in appointments |
| Ministry | `oversight.*` | Counts only, no tokens, plates, names or text |

## Walkthrough

```
cd server
MYPRAYER_DEMO_MODE=local MYPRAYER_DEMO_ROSTER=synthetic MYPRAYER_DEMO_AMENITIES_SEED=local node dev/demo.ts
```
Password `Demo-Local-Only-2026`. Logins: `demo-amenity-attendant` (stations 01 and 02), `demo-second-attendant`, `demo-parking-attendant`,
`demo-amenity-supervisor`, `demo-barber`, `demo-second-barber`, plus the existing officer (`demo`) and approver personas. Temple A gets one point of
every kind (open around the clock for the demo), fees, deposits, barbers, parked vehicles, a vehicle service and routes; temple B a footwear stand.

## Checks

- `npx tsc --noEmit`; `node --test test/*.test.ts` (amenities: 23 tests in five files)
- `MONGODB_URI=… node dev/mongo-amenities-check.ts` (13 checks; `CLICKHOUSE_URL` adds reconciliation)
- `node dev/browser/amenities-ui.mjs` (Chrome, two temples, Ministry districts, AM rules; 10 checks, 19 screenshots)

## Decisions needed before activation

AM-1 points and fees, AM-2 claim tokens, AM-3 phones, AM-4 lost tokens, AM-5 unclaimed items and disposal, AM-6 custody and handover, AM-7 bathing
and rest, AM-8 tonsure, AM-9 parking, AM-10 vehicle services, AM-11 routes and public information, AM-12 Ministry oversight. Also: the role mapping
above, whether fees post to the temple journal, how refunds for cancelled services are paid, and how the check-code key is managed in production.

## Fee posting to the temple journal (pre-GCP batch 1)

Each collected fee (deposit, bathing or rest visit, tonsure check-in, parking pass, vehicle service booking) posts one balanced entry in the
same transaction as its record: cash to cash on hand (`1105-DEMO`), UPI and card to bank clearing (`1110-DEMO`), credit pilgrim amenity
fee income (`4530-DEMO`). Entries are unique per temple and source (`amenityJournal`, Mongo `amenity_journal`), so retries and concurrent
duplicates post once and a refused charge posts nothing. The codes are demo defaults until the department supplies its chart of accounts
(FX-1); nothing is exported. Whether fees post at all is the AM-1 parameter `postFeesToJournal` (proposed: yes); the department decides.
Accountants see these entries, read only and with their own trial balance, on the hospitality accounts page beside the institutional
journal. Tests: `test/amenities-journal.test.ts`; MongoDB: `dev/mongo-amenities-check.ts` (fee journal under concurrency).

## Cancellation refunds (M14-02, pre-GCP batch 2; demo policy only)

Cancelling a paid vehicle-service booking makes a refund due and, when the fee was posted, reverses it in the same transaction (Dr amenity
fee income, Cr amenity refunds payable `2410-DEMO`). An accounts holder (`finance.reconcile`) of the temple pays it from the hospitality
accounts page or `POST /v1/amenities/services/bookings/refund` (`via` cash, provider or bank with a reference): Dr refunds payable, Cr cash or
bank, once per booking. The provider path claims the refund (`requested`), calls the refund provider with the booking as idempotency key
outside the transaction, then records `paid`, `failed` (declined, retryable) or `unknown` (answer lost, retryable; the provider never pays
twice for one key). AM-10 parameters (proposed, departmental decision pending): `refundPayoutModes` (proposed cash and provider) and
`refundSeparatePayer` (proposed yes: the canceller cannot pay). `amenityOps.refunds.ledger` reconciles refunds payable with open refunds.
Locally only the synthetic refund provider exists. Tests: `test/amenities-refunds.test.ts`; MongoDB: `dev/mongo-amenities-check.ts`.

## Not built

Online pre-booking by devotees, SMS or call-out displays, export of the amenity journal, ANPR cameras or barrier hardware, printed token hardware.

## Devotee SMS with consent and unsubscribe (pre-GCP batch 2, SH-03)

- A vehicle-service booking may carry the devotee's number only with `noticeConsent: true` (the devotee's explicit yes at the counter) and only where an SMS delivery adapter is configured (`notice_consent_required`, `notices_not_available`, `invalid_phone` otherwise).
- Consent lives in `noticeConsents` (Mongo `notice_consents`, unique `key` = temple|keyed hash of the number). The booking keeps only the masked number and the consent key; evidence never holds the number.
- Cancellation and refund payment each queue one SMS (unique dedupe key) in the shared notification store; delivery is the shared adapter (lease, retry, backoff, provider idempotency by key) and re-checks consent just before sending.
- Every SMS ends with a personal link `/unsubscribe#<token>`. The token is a keyed MAC over temple|contact reference: it names no number and cannot be forged or moved to another temple. `POST /v1/public/notices/unsubscribe` (anonymous, idempotent) withdraws consent, erases the number from the consent and all its notices, and cancels pending ones. A later booking needs a fresh yes.
- Code: `server/src/devotee-notices.ts`; tests `server/test/devotee-notices.test.ts`; Mongo check in `server/dev/mongo-amenities-check.ts`.
- Not decided (department): message wording and languages, DLT template registration and sender ID, retention of withdrawn-consent records. No live SMS provider is configured.
