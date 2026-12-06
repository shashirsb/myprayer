# Temple slots, capacity and booking holds

Fourth slice of the temple ticketing journey. No payment provider, ticket issue, gate, print or refund. Synthetic data only. **Roles and rules are illustrative engineering defaults.**

## Records (each carries the permanent temple ID and the owning offering)
- **Slot** (`ticketing_slots`): `institution`, `itemId`, kind, IST `date`, `start`/`end` (HH:MM), `capacity`, `held`, `open`/`closed` and `version`. Unique per temple, offering, date and start (`one_slot_per_item_start`).
- **Hold** (`ticketing_holds`):
  - `institution`, `itemId`, `slotId` and quantity
  - status: `active`, `released` or `expired`
  - the request key (unique per temple: `idempotent_request_key`) and a payload digest
  - an immutable price snapshot, an offering snapshot and a slot snapshot
  - `expiresAt` (default 600 s, `MYPRAYER_HOLD_SECONDS` 60–3600)

## Who
- **Configure slots:** the Executive Officer of the temple, holding `slot.configure` (illustrative). Slots can be added in configuring, awaiting approval or active, for an enabled kind. Capacity can be changed, or a slot closed or reopened, but never below the places held.
- **Create and release holds:** counter staff with `ticket.issue` at their assigned station (role `cashier`), own temple only.
- **Expiry:** a system sweep (actor `system:hold-expiry`) every 30 s in the server, and before each new hold on the same slot.
- **Tenant boundary:** another temple's slot or hold answers exactly like a missing one, and the attempt is evidenced under the actor's own temple with a reference digest.

## New commitments: one transaction per hold
1. If the request key exists for this temple: the same payload returns the original hold (`replayed: true`, evidenced, nothing incremented). A different payload is refused with `request_key_reused`.
2. **Module fence:** a conditional write to the temple's registry record requiring `active` and the kind enabled. A concurrent suspension or kind removal conflicts, and the loser re-runs on the new state.
3. **Statewide instances:** a conditional write to the definition requiring `published`.
4. **Capacity in the database:** `held += quantity` applies only while the slot is open and `held + quantity ≤ capacity`. Otherwise the result is `slot_sold_out` or `slot_closed`.
5. The evidence and the hold insert are written in the same transaction. A concurrent duplicate key aborts its whole transaction, including the increment, and returns the original hold.

Before the transaction, the offering must pass the **single eligibility rule** (`offeringEligibility`) for the slot's date. That rule requires the right tenant, an active module, an enabled kind, an approved offering or a published statewide definition, and a tariff in effect.

## Start boundary
- Every slot stores `startsAt`: its IST date and start time as an absolute instant (IST is UTC+05:30, no daylight saving). Slots stored before this change are given one at start-up.
- **From the start instant on**, a slot is not listed in public availability and takes no new hold. At exactly the start instant it counts as started.
- The hold transaction re-reads the clock **inside** the transaction, after any wait and on every retry, and its capacity update also matches only `startsAt > now`. A hold that passed its checks before the start but reaches the database after it is refused (`slot_started`).
- A slot whose start has already passed cannot be created.
- **Expiry is capped at the start:** `expiresAt = min(created + hold duration, startsAt)`.
- A retried request returns the original hold unchanged and never extends it. Existing holds remain on record and releasable; the sweep closes them at their expiry (at the latest, the start).

## Price rule (effective date)
- **Unit price:** the latest tariff that is **approved when the hold is created** and **effective on or before the slot's date** (IST). This is the visit-date rule.
- **Snapshot:** it is copied into the hold as tariff ID, amount, effective date, approver and rule.
- **No repricing:** a tariff approved later, even one effective on or before the slot date, applies only to **new** holds. Existing holds are never recomputed.
- **Public availability** shows the same visit-date price for each slot.

## Expiry and release
Both close a hold only while it is `active`, in one transaction that also returns exactly `quantity` places to the slot. The slot's `held` can never go below zero; the transaction aborts instead. A sweep racing a release, or several sweeps, close each hold once. Places in lapsed but unswept holds are shown as available, and the next hold on that slot sweeps them first.

## Suspension and kind removal
New slots and new holds are refused (`ticketing_suspended`, `service_kind_not_enabled`, `offering_not_eligible`). This is decided inside the transaction when the change races the request. Existing slots and holds are **kept unchanged** for recovery. Holds still expire, and staff can release them; releasing returns the places.

## Public availability
`GET /v1/public/temples/<registryCode>/availability?date=YYYY-MM-DD` covers one temple and one date. It lists only offerings that pass the eligibility rule for that date, and only open slots. Fields: offering name, kind, date, start, end, remaining places, and price (visit-date rule). No internal IDs, holds or staff data.

## Open decisions
1. Hold duration (600 s default), the maximum quantity per hold (10) and the capacity bounds (1–10000).
2. Whether holds should also come from a public devotee flow (needs devotee identity and abuse controls) instead of the counter only.
3. Whether a suspension should actively release open holds. Today they are kept for recovery and expire normally.
5. Slot overlap across different offerings, and per-day temple-wide limits, are not modelled.
