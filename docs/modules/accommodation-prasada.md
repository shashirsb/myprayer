# Accommodation and food/prasada service (module 6)

Branch `accommodation-food` (from `fund-collection` cecf03f), local only. Synthetic data, payments recorded offline, local services. Nothing
here claims government compliance or pilot readiness; every engineering choice that needs the department is listed under **Pending
departmental confirmation** (HX-1 … HX-8).

**Authority used.** The project blueprint and roles blueprint documents were not found in the repository or the project files. The role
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
| Audit lineage | `traceHospitality` | `/audit/hospitality?ref=…`, `GET /v1/audit/hospitality?ref=…` |

Stores: `src/hospitality-store.ts` (contract and unique field sets), `dev/hospitality.ts` (in-memory, demo and tests), `src/hospitality-mongo.ts`
(MongoDB transactions, unique indexes). Wiring: `dev/demo.ts`, `dev/local-stack.ts`, and `src/main.ts` behind `MYPRAYER_HOSPITALITY=enabled`,
refused in production until the HX rules are signed off.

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

**Payments** are recorded offline (cash, UPI or card with a reference; cash refuses one). The quoted amount, when given, must match the
server's price (`charge_changed`). No online payment and no accounts posting (HX-7).

**Evidence and telemetry.** Every allowed and refused action is appended to the shared hash-chained evidence log with its outbox row in the
same transaction, and forwarded to the reporting mart. Evidence carries numbers, amounts, nights, counters and rate IDs, never guest names or
phones. The auditor's lineage page traces a booking or coupon by number through rate approval, payment, check-in/out, serving, cancellation
and refusals.

## Pending departmental confirmation

HX-1 … HX-8 in `server/src/hospitality-policy.ts` (`hospitalityPending`, shown on the Ministry page): stay limits, cancellation and refund,
guest identity data, who configures, rate approval, coupon limits and service-date rule, offline payments, room blocks.

## Local validation (2026-12-07)

| Check | Command | Result |
|---|---|---|
| Type check | `cd server && npx tsc --noEmit` | clean |
| Unit, journey and isolation tests | `node --test test/*.test.ts` | 271 tests: 270 pass, 0 fail, 1 skipped (thermal printer simulator, deferred) |
| MongoDB replica set 8.0 and 7.0 | `MONGODB_URI='mongodb://127.0.0.1:PORT/?replicaSet=rs0&directConnection=true' node dev/mongo-hospitality-check.ts` | 10/10 each (20 bookings racing for 3 rooms, overlapping stays, retries, release once, forced interleaving, unit decrease race, 30 coupons for 25 places, concurrent serving, paid cancel, isolation, chain) |
| Local ClickHouse 24.8 mart | same command with `CLICKHOUSE_URL=http://127.0.0.1:8123 CLICKHOUSE_USER CLICKHOUSE_PASSWORD` | 11/11 each; 132 events reconcile event for event and per temple; 85 allowed and 47 refused hospitality events; no guest names or phones in the mart |
| Chrome journeys | `node dev/browser/hospitality-ui.mjs` | 11/11, 25 screenshots |
| Regression | `dev/mongo-funds-check.ts` (with local S3), `dev/mongo-receipt-image-check.ts`, `dev/browser/funds-ui.mjs`, `lifecycle-ui.mjs`, `test-ui.mjs` | 15/15, pass, 11/11, 3/3, 4/8 (the same 4 drawer checks fail on the fund-collection baseline) |

## Not built

Online payment, accounts posting, identity-document capture, housekeeping workflow, public self-service booking pages (public availability
counts only), printed coupon/booking slips through the counter printer (the drawer shows the record; printing reuses module 4 once wanted),
notifications to guests.
