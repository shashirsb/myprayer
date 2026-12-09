# Accommodation and food/prasada service (module 6)

Branch `accommodation-food` (from `fund-collection` cecf03f, which is not yet in `main`; both ship in one draft PR). Synthetic data, local
services, a local test payment provider and a local accounts sandbox. Nothing here claims government compliance, pilot readiness or any
departmental confirmation; everything that needs the department, a provider or hardware is listed under **Departmental, provider and
hardware gates**.

**Authority used.** The project blueprint and the roles blueprint documents were not found in the repository, the project files or Drive
(the obligations register cites the roles blueprint of 25 November 2026 by section only). The role
catalogue in `server/src/roles.ts` (`room.*`, `meal.*`, `slot.configure`, `tariff.*` permissions) and `docs/compliance/obligations-register.json`
were used as the authority; anything they leave open is a reversible pilot default in `server/src/hospitality-policy.ts`.

## What is built

| Area | Server | Screens |
|---|---|---|
| Module enablement | `src/hospitality-core.ts` `proposeModule` / `decideModule` | Ministry → Accommodation and prasada (`/ministry/hospitality`) |
| Rates (tariff convention) | `proposeRate` / `decideRate` / `rateOn` | Rates section on both temple pages; propose in the setup drawers |
| Accommodation setup | `src/accommodation.ts` `createFacility`, `createRoomType`, `updateRoomType` | `/temple/accommodation`, drawer `/temple/accommodation/setup` |
| Bookings | `book`, `booking`, `lookup`, `checkIn`, `checkOut`, `cancel`, `availability` | drawers `/temple/accommodation/bookings/new`, `/bookings/{id}`; `/temple/accommodation/lookup` |
| Room blocks | `requestBlock`, `decideBlock`, `releaseBlock` | Room blocks section; request in the setup drawer |
| Prasada setup and stock | `src/prasada.ts` `createOffering`, `createSlot`, `recordStock` | `/temple/prasada`, drawer `/temple/prasada/setup` |
| Coupons and counter | `issue`, `coupon`, `fulfil`, `cancel` | drawers `/temple/prasada/issue`, `/temple/prasada/coupons/{id}`; "Serve at this counter" form |
| Public availability | `publicAvailability` (counts only) | `GET /v1/public/temples/{code}/accommodation/availability`, `/prasada/availability` |
| Ministry aggregates | `ministryView` | `/ministry/hospitality` |
| Housekeeping | `src/housekeeping.ts` | `/temple/accommodation/housekeeping`, task and room drawers |
| Kitchen operations | `src/kitchen.ts` | `/temple/kitchen`, stock, new-plan and plan drawers |
| Online payments (test provider) | `src/hospitality-payments.ts` | payment section in the booking and coupon drawers |
| Accounts (journal seam) | `src/hospitality-accounts.ts` | `/temple/hospitality-accounts` |
| Guest ID capture | `src/guest-id.ts` | guest ID section in the booking drawer |
| Booking and prasada slips | `src/hospitality-slips.ts`, `src/escpos.ts` | slips section in the booking and coupon drawers |
| Pilot rules HX-1 … HX-8 | `src/pilot-rules.ts` | `/ministry/hospitality/rules`, rule drawer |
| Audit lineage | `traceHospitality` | `/audit/hospitality?ref=…`, `GET /v1/audit/hospitality?ref=…` |

Stores: `src/hospitality-store.ts` (contract and unique field sets), `dev/hospitality.ts` (in-memory, demo and tests), `src/hospitality-mongo.ts`
(MongoDB transactions, unique indexes). Services are assembled in `src/hospitality-services.ts`; routes in `src/hospitality-http.ts`; pages in
`src/hospitality-ops-pages.ts`. Wiring: `dev/demo.ts`, `dev/local-stack.ts`, and `src/main.ts` behind `MYPRAYER_HOSPITALITY=enabled`,
refused in production until the HX rules are recorded as approved.

## Rules enforced on the server

**Temple scope.** Every action goes through `roleDecision` on the record's own temple (the shared `fundCore` helpers). Another temple's record
is refused like a missing one, by ID or by number, and the refusal is evidenced in the actor's own temple with only a digest of the reference.

**Module enablement.** Accommodation and prasada are separate modules per temple, off until a Ministry `registry.propose` holder proposes and
a different `registry.approve` holder with jurisdiction approves. States `not_requested → active ⇄ suspended → retired`. Every write re-checks
the state inside its transaction. While suspended, existing guests can still check out and bookings and coupons can be cancelled.

**Rates.** Paid room types and offerings are sold only at an approved rate: proposed by `tariff.propose`, approved by a different
`tariff.approve` holder (self-review refused), effective from one IST date; the latest approved rate on or before a date applies. A booking
freezes the nightly rates and their revision IDs; a rate approved later never changes it.

**Accommodation inventory.** Rooms are counted per room type and IST night (`accommodation_room_nights`, versioned counters). A booking holds
every night from arrival to the night before departure in one transaction, or nothing (`no_availability`). Every inventory change also bumps
the room type's version, so a unit decrease and bookings serialize. Units can never drop below what is booked or blocked. Limits: HX-1.

**Room readiness (same-day sale).** For a room type with a registered room roster, tonight is sold only against a room that can be checked
into today. Same-day availability (staff grid, public counts, and the booking transaction) deducts, beyond the night counters, units without a
registered room and registered rooms that are not ready and not already held tonight (dirty, cleaning, awaiting inspection, inspected but not
released, maintenance, still occupied past their stay, or out of service on another date). An occupied room whose booking holds tonight, or an
out-of-service room whose period covers tonight, is already in the counters and is not deducted twice. A same-day booking that only
readiness prevents is refused `409 rooms_not_ready`; a full night stays `409 no_availability`. Future nights keep counter availability, and
room types without a roster keep the earlier behaviour. A fault bumps the room type's version so it serializes with same-day bookings.
Regression: `server/test/accommodation-room-readiness.test.ts` (fixes the 2026-12-07 acceptance finding: a dirty room accepted a same-day
booking).

**Bookings.** Number `{registry code}/ACM-{year}/{seq}` per temple, allocated inside the transaction. Idempotent by request key (same key and
content returns the same booking with `replayed: true`; other content is refused `request_key_reused`). Guest name and phone only; lists,
Ministry and audit views show initials. Check-in from the arrival date; check-out early releases the nights from today; late check-out is
flagged. Cancellation before arrival releases every night once and records the refund due; on or after arrival it is a no-show (HX-2).

**Room blocks** need an independent `room.block.approve` decision and cannot exceed free rooms; release restores the nights (HX-8).

**Prasada.** Offerings are free or paid with a per-coupon limit; service slots have a capacity (stock) that the kitchen lead can change but
never below what is issued. Coupons (`{registry code}/PRS-{year}/{seq}`) are idempotent by request key, limited per coupon and by capacity.
Serving happens only on the service date, never beyond the remaining quantity, and is idempotent per serving request key; an empty quantity
at the counter serves everything still unserved, and a fully served coupon is refused `already_fulfilled`. Cancelling releases the unserved
quantity once; for paid coupons cancelled before the window ends, the unserved part becomes refund due (HX-6).

**Payments** are recorded offline (cash, UPI or card with a reference; cash refuses one) or, where online payments are enabled, through
the payment provider seam (below). The quoted amount, when given, must match the server's price (`charge_changed`).

**Evidence and telemetry.** Every allowed and refused action is appended to the shared hash-chained evidence log with its outbox row in the
same transaction, and forwarded to the reporting mart. Evidence carries numbers, amounts, nights, counters and rate IDs, never guest names or
phones. The auditor's lineage page traces a booking or coupon by number through rate approval, payment, check-in/out, serving, cancellation
and refusals.

## Workstreams completed in this PR

**Housekeeping** (`housekeeping.ts`, `room.*` permissions). Individual rooms are registered per room type, never above its units. Check-in
occupies ready rooms; check-out creates one turnover task per room (retry-safe, unique per source). Tasks are assigned, started, completed and
inspected by someone other than the cleaner; a `room.ready.release` holder releases the room to ready only after a passed inspection. A fault
sends a non-occupied room to maintenance and then inspection. A supervisor can take a room out of service for dated nights, which blocks
those nights in the same inventory counters bookings use; returning it early releases the remaining nights. Every step is a versioned
conditional write with evidence; another temple's rooms are refused like missing ones.

**Kitchen operations** (`kitchen.ts`, `meal.*`). Ingredients and received lots with expiry; expired lots cannot be drawn and are discarded with
a reason. Production plans per service slot (menu rows), batches drawing on lots FIFO by expiry and never beyond what remains, wastage with a
reason, plan close with yields. Serving a coupon draws on the slot's batches inside the coupon transaction and the fulfilment records the
batch codes, so a served portion traces back to its lots.

**Online payments** (`hospitality-payments.ts`). Through the existing provider abstraction with the **local test provider and simulator
only**. Booking or coupon issue in online mode opens a payment order and holds the room nights or coupon places until it expires (sweep every
30 s releases expired holds once). The provider callback (`/v1/hospitality/payments/callback`) is HMAC-SHA256 signed, amount-checked and
idempotent; replays are evidenced. Cancellation of a paid order requests the refund through the provider seam once, with retry. No live
provider is configured: `main.ts` enables online mode only with the payment simulator and a configured secret, and the simulator is refused
in production. No real charge, card or UPI data is used anywhere.

**Accounts** (`hospitality-accounts.ts`). Every payment, refund due, refund paid, cash deposit and settlement exception is posted as a
balanced journal entry (unique per source) on **pilot account codes**. Cash deposits never exceed holdings, also under concurrency. A
departmental account map is proposed and independently approved; exports restate lines into the approved map and go to a destination
adapter. Only the local accounts sandbox destination exists (development only); no live entry is posted anywhere.

**Guest ID capture** (`guest-id.ts`). Off until an approved HX-3 version names document types, mandatory fields, purpose and retention. In
development a synthetic policy accepts **SYN-prefixed fixture numbers only**. Numbers are sealed (AES-256-GCM, `MYPRAYER_GUEST_ID_KEY`
required outside development), lists show type and last four, reveal needs `room.guest.id.reveal` plus a reason and is evidenced without the
value; records are purged after the retention. No ID value or image enters evidence, logs, receipts, slips, the mart or screenshots
(the browser journey refuses to take a screenshot while a number is on screen). No document image capture is built.

**Printed slips** (`hospitality-slips.ts`). Booking and prasada slips print through the module-4 device and printer adapter at the actor's
counter, with the same print verification. One original per slip; an uncertain outcome must go through reprint; reprints need an
independent `ticket.reprint.approve` decision, print once and carry "DUPLICATE (COPY n)". Verified with the local test printer and the
ESC/POS simulator only; **no physical printer was used**.

**Pilot rules** (`pilot-rules.ts`). HX-1 … HX-8 per pilot jurisdiction: propose (`registry.propose`), review by a different
`registry.approve` holder, and a recorded decision by a third `registry.approve` holder with a current authority instrument, carrying the
department's order reference, order date (not in the future) and issuing authority. One open version per rule; approval supersedes the
previous version. Until all eight are approved, production module activation is refused (`pilot_rules_pending`). The system records the
department's decision; it never makes it. Tests and the browser journey record only **synthetic** decisions (`SYN-…` order references).

## Departmental, provider and hardware gates

None of these has been supplied or confirmed. The approval authority built in is a Ministry `registry.approve` holder with jurisdiction over
the pilot district and a current authority instrument; the department must confirm that this is the right authority.

| Gate | What the department, provider or operator must supply | Blocks |
|---|---|---|
| HX-1 Stay limits | Maximum nights, booking horizon, rooms per booking | Production activation |
| HX-2 Cancellation | Refund rule before/after arrival, no-show, early departure | Production activation |
| HX-3 Guest identity | Whether ID is collected; allowed document types; mandatory fields; purpose; retention period; legal basis and notice | Live ID capture, production activation |
| HX-4 Who configures | Confirm EO configures and kitchen lead records stock | Production activation |
| HX-5 Rates | Confirm tariff convention and approver | Production activation |
| HX-6 Coupons | Per-coupon limit, advance window, service-date rule, refund of unserved quantity | Production activation |
| HX-7 Payments | Approved payment provider, its live configuration, credentials and callback secret; whether online payment is allowed | Live online payment |
| HX-8 Room blocks | Who approves and releases blocks | Production activation |
| FX-1 Chart of accounts | Departmental account codes and the accounts destination (system and format) | Live accounts export |
| Physical printers | Validation of booking and prasada slips on the counter thermal printers (Windows 11 Pro, 80 mm) | Counter use of slips |
| Guest ID key | A 32-byte sealing key held by operations (`MYPRAYER_GUEST_ID_KEY`) | Any non-development deployment |

## Local validation (2026-12-07, final code)

What used fixtures, the simulator or the sandbox: all data is synthetic; payments use the local test provider and simulator; accounts export
to the local sandbox; guest IDs are SYN-prefixed fixtures under the synthetic policy; slips print to the local test printer/ESC/POS
simulator; pilot-rule decisions are synthetic. MongoDB, ClickHouse and S3-compatible storage are disposable local containers.

| Check | Command | Result |
|---|---|---|
| Type check | `cd server && npx tsc --noEmit` | clean |
| Full suite | `node --test test/*.test.ts` | 290 tests: 289 pass, 0 fail, 1 skipped (thermal printer simulator test, deferred since module 4) |
| MongoDB 8.0.38 and 7.0.48 replica sets with local ClickHouse 24.8.14.39 | `MONGODB_URI=… CLICKHOUSE_URL=http://127.0.0.1:8123 … node dev/mongo-hospitality-check.ts` | 18/18 each; 240 mart events reconcile per temple, allowed and refused; no guest names, phones or ID numbers in the mart |
| Regression on both MongoDB versions | `dev/mongo-funds-check.ts` (with local S3), `dev/mongo-receipt-image-check.ts`, `dev/mongo-ticketing-check.ts` | 15/15, 4/4, 48/48 on each |
| Chrome journeys | `dev/browser/hospitality-ops-ui.mjs`, `hospitality-ui.mjs` | 8/8 (21 screenshots), 11/11 |
| Chrome regression | `funds-ui.mjs`, `funds-extended`, `lifecycle-ui.mjs`; `roster-ui.mjs`, `test-ui.mjs` | pass; roster-ui and test-ui (4/8 drawer checks) fail identically on the baseline 82b2e18, so not from this work |

## Not built

Public self-service booking pages (public availability counts only), guest notifications, document image capture, a live payment provider
integration, a live accounts destination, and physical printer validation.

## Journal reversals, rejected batches and one receiver (pre-GCP batch 2, SH-02)

- `POST /v1/hospitality/accounts/reverse` `{journal: hospitality|amenity|institutional, entry, reason}`: posts a contra entry (`kind: reversal`, sourceKey `reversal|{original}`, unique) and never edits the original, which may already be exported. Needs adjustment approval through the role decision with the poster as initiator; the poster cannot reverse their own entry; a reversal is not reversed. The reversal goes out with the next export.
- Export takes `journal` (default hospitality). The amenity and institutional journals carry demo codes, so they export only to the local sandbox (`journal_codes_not_approved` otherwise); batches carry the journal name.
- A destination may reject a batch on content (`rejected`): the export is recorded as `rejected` with an `export_rejected` exception, the same request key is refused (`export_rejected_use_new_key`), and the entries stay unexported for a corrected export under a new key. A temporary failure still retries under the same key. The local sandbox rejects unbalanced or empty entries and a source key already received in another batch.
- Tests: `server/test/journal-reversals.test.ts`; Mongo race check in `server/dev/mongo-amenities-check.ts` (concurrent reversals post one contra entry).
- Not built: a departmental receiver (needs its interface, credentials and approved chart, FX-1), and reversals through the UI (API only).
