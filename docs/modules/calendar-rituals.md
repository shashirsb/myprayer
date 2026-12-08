# Calendar and ritual fulfilment (module 11, first slice)

Branch `calendar-rituals` from `main` 80aab27 (merge of PR #14). Built independently of Module 10 (PR #15, open when this slice was built);
it is rebased once PR #15 lands. Synthetic data and local services only. Nothing here claims government compliance, pilot readiness or
departmental confirmation; every rule the department must confirm is a labelled demo default (**CR-1 … CR-10**) in
`server/src/rituals-policy.ts` and is shown on the calendar pages.

**Authority used.** The role catalogue in `server/src/roles.ts` is unchanged: `ritual-lead` already holds `ritual.schedule.propose`,
`ritual.work.read` and `ritual.fulfil`; `ritual-worker` holds `ritual.work.read` and `ritual.fulfil`; the executive officer's `slot.configure`
covers temple blackout days; Ministry readers use `oversight.state.read` / `oversight.jurisdiction.read`. The seva catalogue
(`ticketing` items, local offerings and adopted statewide definitions) is read only. The obligations register has no ritual-specific item;
the slice maps to `RN-18.23-audit-trail`, `ENG-outbox-lineage` and `ENG-privacy` (no priest identities or free text to the Ministry).

## The slice

```
approved temple seva ──► schedule (once / daily / weekly, IST) ──► assign eligible priest ──► fulfilled  (assigned priest, or lead on behalf)
                         blackout days skipped or refused          no overlapping ritual       cancelled  (lead, category + reason)
executive officer ──► blackout day (refused while rituals are scheduled that day) ──► lift with a reason
```

| Step | Server (`server/src/rituals.ts`) | Screen (right drawer) |
|---|---|---|
| Calendar | `overview` (window from `?from=`, overdue list, blackout days, schedulable sevas) | `/temple/rituals` |
| Schedule | `schedule` (series `{code}/RSR/n`, occurrences `{code}/RIT/n`; idempotent by request key) | drawer `/temple/rituals/new` |
| Blackout | `declareBlackout`, `liftBlackout` | drawer `/temple/rituals/blackouts` |
| Assign priest | `assign` (eligibility, overlap, reassignment reason) | drawer `/temple/rituals/occurrences/{id}` |
| Fulfil / cancel | `fulfil`, `cancel` | same drawer; series drawer `/temple/rituals/series/{id}` |
| Ministry | `ministryView`, `ministryTemple` (read only) | `/ministry/rituals`, drawer `/ministry/rituals/temples/{id}` |

JSON: `POST /v1/rituals/occurrences`, `/v1/rituals/assign`, `/v1/rituals/fulfil`, `/v1/rituals/cancel`, `/v1/rituals/blackouts`,
`/v1/rituals/blackouts/lift`; `GET /v1/rituals`, `/v1/rituals/occurrence?id=`, `/v1/rituals/series?id=`, `/v1/ministry/rituals`,
`/v1/ministry/rituals/temple?temple=`.

Records live in the hospitality store (same transactions, unique indexes and evidence as modules 6–9): `ritual_occurrences`, `ritual_series`,
`ritual_calendar_days`, `ritual_priest_fences`.

## Rules enforced on the server

- **Temple scope.** Every read and write is checked with the role policy on the record's own temple. Another temple's occurrence, series or
  seva is refused like a missing one, and the refusal is evidenced in the actor's own temple without the foreign reference.
- **Only approved temple sevas.** Seva items of the temple's own catalogue that are approved (local offering approved by the jurisdictional
  reviewer, or an adopted statewide definition still published). Drafts are `seva_not_approved`; darshan items `not_a_seva`.
- **IST.** Days and times are Asia/Kolkata wall clock (`+05:30`); start in 5-minute steps, 15–480 minutes, same day, not in the past, within 90 days.
- **Bounded recurrence.** Once, daily, or weekly on chosen weekdays until an end date; at most 31 occurrences. Blackout days are skipped
  and listed on the series; if every day is blacked out the request is refused (`all_days_blacked_out`). An occurrence of the same seva at the
  same start on any day refuses the whole series (`occurrence_exists`).
- **Blackout days.** Whole day, category and reason. A single ritual on a blackout day is refused (`blackout_day`); a blackout on a day that
  still has scheduled rituals is refused (`rituals_scheduled_on_day`). Every scheduling and blackout write on a day changes that day's fence
  document, so a racing blackout and booking of the same day never both commit.
- **Priests.** Eligible = current assignment at the same temple carrying `ritual.fulfil`, valid until the ritual ends. A priest never holds two
  overlapping rituals at the temple (`priest_unavailable`); assignments of one priest serialize on a per-priest fence and re-check overlap.
  Replacing a priest needs a reason.
- **Fulfilment and cancellation.** Fulfilment once, by the assigned priest (others get `not_assigned_priest`) or by the ritual lead on behalf
  with a note, from the start until 7 days after the end. Cancellation by the ritual lead with a category and reason frees the priest and the
  seva time (the unique `slotKey`+`live` key is released). Rituals past their end with no outcome are listed as overdue.
- **Retries and races.** Every write is idempotent by request key (same content replays, other content `request_key_reused`); occurrence
  updates are conditional on the version read in the same transaction.

## Audit and oversight

Every allowed and refused action goes to the shared evidence chain (`ritual.occurrence.schedule`, `ritual.series.create`,
`ritual.priest.assign`, `ritual.occurrence.fulfil`, `ritual.occurrence.cancel`, `ritual.blackout.declare`, `ritual.blackout.lift`, and the
reads `ritual.calendar.read`, `ritual.occurrence.read`, `ritual.series.read`, `ritual.oversight.read`, `ritual.oversight.temple.read`) and through
the outbox to the reporting mart. The occurrence drawer shows its trail, refusals included.

Ministry readers see, for temples in their state and jurisdiction only and read only: counts of scheduled, unassigned, fulfilled, cancelled and
overdue rituals, blackout days by category, and the occurrence list without priest identities or free-text reasons. No forms.

## Departmental decisions (demo defaults, not approved)

| ID | Demo default |
|---|---|
| CR-1 | Ritual lead schedules approved temple sevas; no tariff or active ticketing module needed |
| CR-2 | IST wall clock; 5-minute steps; 15–480 minutes, same day; not in the past; 90 days ahead |
| CR-3 | Once/daily/weekly until an end date, at most 31 occurrences; blackout days skipped; any clash refuses the series |
| CR-4 | Executive officer declares whole-day blackouts (6 demo categories) up to a year ahead; refused while rituals are scheduled; lift with reason |
| CR-5 | Eligible priest = current ritual worker or ritual lead at the temple, valid until the ritual ends; no agama/sampradaya qualification |
| CR-6 | No overlap at the same temple, 0-minute buffer; other temples not checked |
| CR-7 | Fulfilment once by the assigned priest or by the lead on behalf with a note; window start → end + 7 days; overdue listing |
| CR-8 | Cancellation by the lead with category and reason; devotee bookings and tickets are not changed |
| CR-9 | Ministry: counts and occurrence lists in scope, no priest identities or reasons |
| CR-10 | Ritual workers see only their own rituals; lead, executive officer, operations readers and auditors see the whole calendar |

## Local demo

`MYPRAYER_DEMO_MODE=local MYPRAYER_ENVIRONMENT=development NODE_ENV=development MYPRAYER_DEMO_ROSTER=synthetic MYPRAYER_DEMO_RITUALS_SEED=local PORT=8090 node dev/demo.ts`
(from `server/`), then http://localhost:8090/staff/sign-in (local demo password; sign-in only from exactly that origin). The seed adds a
synthetic seva catalogue fixture (temple A: two approved sevas, one draft, one darshan item; temple B: one approved seva) inserted directly
into the local catalogue store, then for temple A yesterday's performed, overdue and cancelled rituals, a grahana blackout in three days, a daily
evening archane for a week that skips it and a weekly Mon/Thu abhisheka; for temple B a daily kumkumarchane.

Logins: `demo` with `ritual-lead@temple-a` or `@temple-b` (schedule, assign, cancel), `demo` with `executive-officer@temple-a` (blackout days),
`demo-priest` / `demo-second-priest` (ritual workers, own rituals only), `demo-visiting-priest` (temple A, assignment ends in three days), and
Ministry `demo` with `jurisdiction-reviewer@state@dist-1` (temples A and B), `@dist-2` (refused) or `state-oversight-reader@state`.

## Checks

- `node --test test/rituals.test.ts` (recurrence helper, journey, overlap and eligibility, isolation and Ministry scope, retries and races)
- `MONGODB_URI=… [CLICKHOUSE_URL=…] node dev/mongo-rituals-check.ts` (real replica set: racing series on one slot, racing blackout versus
  scheduling, racing assignments of one priest, forced interleaving, retries, isolation, evidence chain, mart reconciliation)
- `node dev/browser/rituals-ui.mjs` (Chrome journey with screenshots)

## Not built

Panchanga or tithi-based dates and festival (utsava) programmes, priest qualifications by agama or sampradaya, priest pools and overlap across
temples, devotee notifications, linking cancellations to devotee bookings, tickets or refunds, priest remuneration, partial-day blackouts, and
a module activation gate for the calendar.
