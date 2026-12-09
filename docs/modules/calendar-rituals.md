# Calendar and ritual fulfilment (module 11)

Branch `calendar-rituals` from `main` 2db59f2 (merge of PR #15). Synthetic data and local services only. Nothing here claims government
compliance, pilot readiness or departmental confirmation. The twelve departmental rules **CR-1 … CR-12** are configurable policy in
`server/src/rituals-policy.ts`. Each one has a proposed value, a rationale and a named approver. **None has a departmental decision yet.**
Production activation of the module is refused (`ritual_rules_pending`) until every rule is decided by the department.

**Authority used.** The role catalogue in `server/src/roles.ts` is unchanged.

| Who | Permission | What it allows |
|---|---|---|
| Ritual lead | `ritual.schedule.propose` | Schedules, assigns, reschedules and cancels |
| Assigned priest | `ritual.fulfil` | Records the ritual as performed |
| Executive officer | `slot.configure` | Blackout days, utsava calendars, panchanga adoption, seva requirements |
| Executive officer | `staff.assignment.propose` | Records qualifications |
| Grant approver, a different person | `staff.assignment.approve` | Verifies qualifications |
| Ministry registry operator | `registry.propose` | Proposes panchanga editions and CR rule versions |
| Registry approvers | `registry.approve` | Review and decide panchanga editions and CR rule versions |
| Jurisdictional catalogue reviewer | `catalogue.offering.review` | Decides temple utsava calendars |
| Temple finance approver | `refund.approve` | Decides refunds in the existing refund workflow |

The seva catalogue is read only.

## Scope checklist

| Item | Where | Status |
|---|---|---|
| Dated occurrences of approved temple sevas, once/daily/weekly, IST, bounded | `rituals.ts` `schedule` | built (first slice) |
| Whole-day blackouts, skipped or refused, with a day fence against races | `declareBlackout`, `liftBlackout` | built (first slice) |
| Fulfilment by the assigned priest or on behalf, cancellation with a reason, overdue list | `fulfil`, `cancel` | built (first slice) |
| Festival (utsava) and tithi dates from approved, configurable calendar sources with provenance | `rituals-calendar.ts`, `schedule` (`repeat=festival\|tithi`) | built |
| Priest qualifications and eligibility checks at assignment | `recordQualification`, `verifyQualification`, `revokeQualification`, `setSevaProfile`, `assign` | built |
| Concurrency-safe cross-temple overlap for the same priest, preserving tenant privacy | `occupy` (shared `ritual_priest_days` fence) | built |
| Notifications for assignment, reassignment, reschedule, cancellation and refund review; local delivery, deduplication, retries | `notify`, `deliver`, `localRitualDelivery` | built |
| Cancellation closes devotee seva slots and opens refunds through the existing refund workflow; idempotent, audited and reconciled | `settle`, `ritual-bookings.ts`, `refunds.requestForTempleCancellation`, `reconciliation` | built |
| Rescheduling (refused while paid bookings are attached, CR-8) | `reschedule` | built |
| CR-1 … CR-12 as configurable policy with an approval mechanism and a production gate | `rituals-policy.ts`, `pilot-rules.ts` (CR family), `hospitality-core.ts` | built; departmental decisions pending |

## Flow

```
Ministry: panchanga edition (operator) ─► decided by a different registry approver ─► adopted by the temple (executive officer)
Temple:   utsava calendar (executive officer) ─► decided by the jurisdictional catalogue reviewer
Ritual lead: schedule (once / daily / weekly / festival / tithi) ─► assign a qualified priest (no overlap here or at any other temple)
          ─► priest notified ─► fulfilled, or rescheduled (no paid bookings), or cancelled
Cancel ─► seva booking slots at that time closed ─► refund requested per paid booking ─► finance approver notified
          ─► independent approval in Refunds (local synthetic provider) ─► reconciliation shows it reconciled
```

| Step | Screen (right drawer) | JSON |
|---|---|---|
| Calendar, rules in effect, festivals, adopted panchanga | `/temple/rituals` | `GET /v1/rituals` |
| Schedule (festival links prefill it) | `/temple/rituals/new` | `POST /v1/rituals/occurrences` |
| Occurrence: assign, move, fulfil, cancel, bookings, refunds, provenance, trail | `/temple/rituals/occurrences/{id}` | `POST /v1/rituals/assign`, `/reschedule`, `/fulfil`, `/cancel` |
| Calendar sources | `/temple/rituals/sources`, `/ministry/rituals/sources` | `POST /v1/rituals/sources`, `/sources/decide`, `/sources/adopt` |
| Qualifications and seva requirements | `/temple/rituals/qualifications` | `POST /v1/rituals/qualifications`, `/verify`, `/revoke`, `/v1/rituals/seva-profiles` |
| Notifications (own inbox; delivery log for calendar readers) | `/temple/rituals/notifications` | `GET /v1/rituals/notifications`, `POST /v1/rituals/notifications/read` |
| Cancellations and refunds reconciliation | `/temple/rituals/reconciliation` | `GET /v1/rituals/reconciliation` |
| Rules CR-1 … CR-12 (propose, review, decide) | `/ministry/rituals/rules` | `POST /v1/hospitality/rules/propose`, `/review`, `/decide` |
| Ministry oversight (read only) | `/ministry/rituals` | `GET /v1/ministry/rituals`, `/v1/ministry/rituals/temple` |

Some people reach only part of the calendar:

- Refund approvers reach only their notifications.
- Staff-assignment approvers reach only the qualifications drawer.

Records are kept in the hospitality store, in these MongoDB collections:

- `ritual_occurrences`, `ritual_series`, `ritual_calendar_days`
- `ritual_priest_days`
- `ritual_calendar_sources`, `ritual_calendar_adoptions`
- `ritual_qualifications`, `ritual_seva_profiles`
- `ritual_notifications`

## Rules enforced on the server

**Temple scope.** Another temple's records are refused as if they were missing, and the refusal is evidenced in the actor's own temple.

**Calendar sources (CR-11).**
- Entries are fixed when a source is proposed: at most 800 entries, each `date; tithi; paksha; festival`, inside the validity period. They are numbered `day#n` and checksummed with SHA-256.
- Statewide panchanga editions are numbered `{state}/PNC/n`. A different registry approver with an authority instrument decides them. The proposer cannot decide.
- The temple's executive officer adopts one edition (versioned).
- Temple utsava calendars are numbered `{code}/UTS/n`. The jurisdictional catalogue reviewer decides them, and other temples never see them.
- Tithi series use the adopted edition. Festival series use the named, approved source.
- Every occurrence keeps `calendarRef`: source number, edition, checksum and entry. Every series keeps its `provenance`, which is also in the evidence.

**Qualifications (CR-5).**
- A qualification is recorded with evidence and an optional expiry. A different staff-assignment approver verifies it. It can be revoked with a reason.
- The executive officer sets the qualifications each seva requires.
- At assignment, the required, verified and unexpired codes are re-read inside the transaction. A priest without them is refused with `priest_not_qualified`.
- The assignment records the codes it was checked against.
- Whether a lead may assign themself is configurable.

**Overlap (CR-6).**
- Each priest-day has one fence document (`personId:day`) that is shared across temples. Every assignment, reassignment, reschedule and release changes it, so racing assignments at A and B serialize.
- The buffer between rituals is configurable.
- A conflict at the same temple names the conflicting ritual (`priest_unavailable`).
- A conflict at another temple returns only `priest_unavailable_elsewhere`. The refusal is evidenced at the requesting temple, without any reference to the other temple. The fence is server-internal and never returned.

**Notifications (CR-12).**
- Notifications are written in the same transaction as the change, one per recipient, channel and change. They have a unique `dedupeKey`, so a replayed request adds nothing.
- In-app notifications are immediate.
- SMS-channel notifications exist only when a delivery adapter is configured; only the local test adapter exists.
  - Delivery claims each notification with a conditional lease and sends it with the notification ID as the provider key.
  - Retries use exponential backoff (60 s × 2^n) up to 5 attempts, then the notification is `failed`.
  - Each attempt is evidenced (`ritual.notification.deliver`).
  - A lost response is not delivered twice.

**Cancellation and refunds (CR-8).**
- Cancelling marks the impact as pending in the same transaction.
- It then settles at once, and the sweep retries any settlement that has not completed:
  1. Seva booking slots of the same seva overlapping the ritual's time are closed (`ticketing.slot.update`, source `ritual.cancellation`).
  2. Each paid order gets a refund request through `refunds.requestForTempleCancellation`.
- A refund request is idempotent:
  - An existing open, processing or refunded refund is recognized.
  - There is one open refund per order (unique index).
  - The refund window does not apply to a temple cancellation.
  - An admitted ticket is refused.
  - Missing refund policy gives `policy_not_signed_off`.
- The temple's refund approvers get a `refund_review` notification. Approval is the existing independent step, and payout goes through the local synthetic refund provider only.
- Reconciliation lists every cancelled ritual with bookings, with:
  - amounts, refund states and totals;
  - exceptions: `impact_not_settled`, `slot_still_open`, `paid_without_refund`, `amount_mismatch`, `refund_rejected`, `refund_failed` and `not_refundable`.
- A ritual with paid bookings cannot be moved (`devotee_bookings_attached`) unless CR-8 allows it.

**Production gate.** When `production` is set:
- Every write is refused with `ritual_rules_pending` unless every CR rule has a departmental decision.
- Module activation is refused the same way.
- A decision counts as departmental only if it was not recorded by a synthetic account and its order reference does not start with `SYNTHETIC`.
- In production, a rule without a departmental decision is listed as missing, and its synthetic fixture value is not applied.

**Module gate.** The two-person Ministry decision activates the module per temple (`rituals`). Fulfilment and cancellation stay allowed while the module is suspended.

## Departmental decisions (CR-1 … CR-12)

Every value below is a **proposal**. It applies as a labelled demo default outside production. Locally it can be approved as a **synthetic fixture**, using order reference `SYNTHETIC-FIXTURE/CR-n` and synthetic accounts. That is not a departmental decision.

A rule is recorded by:
1. Proposal by a Ministry registry operator.
2. Review by a different registry approver.
3. A decision with order reference, date and issuing authority by a third person holding an authority instrument.

**All twelve still need the department.**

"The Commissioner" below means the Commissioner, Hindu Religious Institutions and Charitable Endowments, or the officer the department names.

| ID | Rule | Proposed value | Required approver |
|---|---|---|---|
| CR-1 | Who schedules, and which sevas | Ritual lead; only catalogue-approved temple sevas; adopted statewide definitions allowed | The Commissioner |
| CR-2 | Time rules | 5-minute steps, 15–480 min (default 60), same day, 90 days ahead, IST | The temple's executive officer, within limits the Commissioner sets |
| CR-3 | Recurrence | once / daily / weekly / festival / tithi; at most 31 per series; a clash refuses the series | The Commissioner |
| CR-4 | Blackout dates | Whole day, up to 365 days ahead; 6 categories; refused while rituals are scheduled | The temple's executive officer; categories by the Commissioner |
| CR-5 | Priest eligibility and qualifications | Verified qualifications required; 7 qualification codes; the lead may assign themself | The Commissioner, advised by agama experts the department names |
| CR-6 | Overlap | No overlap at any temple; 0-minute buffer | The Commissioner |
| CR-7 | Fulfilment | Until 7 days after the end; the lead may record on behalf with a note | The temple's executive officer |
| CR-8 | Cancellation, rescheduling, bookings and refunds | 6 categories; close slots; refund paid bookings; no rescheduling with paid bookings | The Commissioner, with the finance officer the department names |
| CR-9 | Ministry oversight | ±30-day window; counts and lists without priest identities or free text | The Commissioner |
| CR-10 | Temple visibility | Priests see only their own rituals | The temple's executive officer |
| CR-11 | Calendar sources | Panchanga and utsava sources; adoption required for panchanga | The Commissioner (panchanga) and the jurisdictional reviewer (utsava) |
| CR-12 | Notifications | All five events; in-app and SMS; 5 attempts, 60 s backoff | The temple's executive officer; channels by the Commissioner |

The rationale of each rule is in `ritualRules` and on the Ministry rules drawer.

## Local demo

From `server/`, run:

```
MYPRAYER_DEMO_MODE=local MYPRAYER_ENVIRONMENT=development NODE_ENV=development MYPRAYER_DEMO_ROSTER=synthetic MYPRAYER_DEMO_RITUALS_SEED=local PORT=8090 node dev/demo.ts
```

Then open http://localhost:8090/staff/sign-in with the local demo password. Sign-in works only from exactly that origin.

The seed goes through the real services. It sets up:
- the module, active at temples A and B;
- CR-1 … CR-12 as synthetic fixtures at their proposed values;
- a synthetic panchanga edition (`dev/rituals-fixtures.ts`), labelled **not astronomical**, adopted by A and B;
- temple A's synthetic utsava calendar (Brahmotsava, Rathotsava);
- verified qualifications, and the requirements for Rudrabhisheka and Sahasranama archane;
- the first-slice rituals;
- a Brahmotsava festival series and an ekadashi series.

Logins:

| Login | Assignment | Role in the demo |
|---|---|---|
| `demo` | `ritual-lead@temple-a` or `@temple-b` | Ritual lead |
| `demo` | `executive-officer@temple-a` | Executive officer |
| `demo-priest`, `demo-second-priest` | ritual worker | Priests |
| `demo-grant-approver` | `grant-approver@temple-a` | Verifies qualifications |
| `demo-finance-approver` | `finance-approver@temple-a` | Decides refunds |
| `demo-registry-operator` | `registry-operator@syn-state` | Proposes panchanga editions and rules |
| `demo` | `registry-approver@state` | Decides panchanga editions and rules |
| `demo-registry-approver` | `registry-approver@syn-state@syn-dist-1` | Reviews rules |
| `demo-catalogue-reviewer` | catalogue reviewer | Decides utsava calendars |
| `demo` | `jurisdiction-reviewer@state@dist-1` | Ministry oversight |

To book a seva for the cancellation journey:
1. Activate ticketing for temple A (registry change).
2. The executive officer proposes a price, and `demo-tariff-approver` approves it.
3. Create a slot.
4. The cashier holds and orders, then pays with `/v1/dev/payment-simulator`.

`dev/browser/rituals-ui.mjs` does all of this.

## Checks

| Check | What it covers |
|---|---|
| `node --test test/rituals*.test.ts` | First slice; CR rules and the production gate; sources; qualifications; cross-temple races; notifications; booking/refund settlement; the demo seed |
| `MONGODB_URI=… [CLICKHOUSE_URL=…] node dev/mongo-rituals-check.ts` | First-slice races; cross-temple racing assignments; notification deduplication and concurrent delivery; concurrent settlement against the MongoDB ticketing and refund stores; mart reconciliation |
| `node dev/browser/rituals-ui.mjs` | Chrome journey across two temples (35 screenshots) |

## Not built

- Notifying devotees: bookings carry no devotee contact, so refund approvers are notified instead.
- A live SMS or messaging provider: only the local test adapter exists, and production has none configured, so notifications stay in-app.
- Astronomical panchanga computation: editions are entered from an approved publisher.
- Priest remuneration.
- Partial-day blackouts.
- Payouts through live payment rails.

## Devotee SMS on cancellation (pre-GCP batch 2, M11-01)

The seva counter may take the devotee's number with an explicit yes (`phone` and `noticeConsent: true` on the order; consent through the shared devotee-notice service, SH-03). When the temple cancels a ritual, settling the impact queues one SMS per consenting order (`module: 'rituals'`, kind `ritual_cancelled`, mentioning the refund request), never twice; delivery and unsubscribe are shared with SH-03. Devotee messages do not appear in the staff delivery log. Test: `server/test/rituals-devotee-notices.test.ts`. Not built: reschedule notices (rescheduling with paid bookings is refused, CR-8), public self-service consent.
