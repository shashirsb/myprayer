# Temple registry, onboarding and ticketing module lifecycle

Part of the temple ticketing journey (modules 2-4). Synthetic data only. **Authority rules here are illustrative engineering defaults**, not confirmed legal or departmental positions.

**Source note.** The *Master Product and Build Blueprint* and the *Roles and Responsibilities Blueprint* were not reachable from the build session. This slice follows the repo's distilled references and the owner's written review notes of 2026-12-01 (19:31, 19:32 and 19:49 IST). Anything the blueprint may state differently is listed under *Open decisions*.

## Tenant boundary
Each temple is a separate tenant keyed by its permanent internal ID.
- Every read and write takes the temple from the caller's active assignment on the server. Client-supplied IDs are only lookup keys; the loaded record's own temple decides.
- A reference to another temple's record answers exactly as a missing record does (404, or 403 `permission_denied`). The body may name a temple, but temple-side steps always act on the caller's own temple.
- **Cross-tenant attempts are evidenced under the actor's own temple**, with `detail.crossTenant = true` and a `referenceDigest` (the first 16 hex characters of the SHA-256 of the supplied reference). No record ID, name, price, state or other field of the other temple is stored. Temple audit views and exports (`audit.inScope`: event institution equals the auditor's temple) therefore carry neither temple's private fields to the other.
- Ministry registry views show registry facts and change history only, within the caller's state and, where the assignment has one, its jurisdiction.

## Identifiers
| Field | Rule |
|---|---|
| `id` | **Immutable internal ID.** It is the institution value already used by assignments, catalogue records, tariffs and evidence. Unique index `stable_temple_id`; never updated. |
| `registryCode` | **Public registry code**, e.g. `TR-SYN-STATE-000004`. Allocated once, when onboarding is approved (or by the backfill or migration), from a per-state counter. Unique index `public_registry_code`. |
| `externalIds` | Codes issued elsewhere, kept as `{scheme, value}`: `government` (entered at onboarding or found on a seeded summary) and `oversight-summary` (the seeded summary ID). Unique per scheme and value (`external_ids`); they never replace `id` or `registryCode`. |

## Module lifecycle (blueprint names)
| State | Meaning | Staff catalogue and tariff writes | Public eligibility |
|---|---|---|---|
| `not_requested` | Before any request (the earlier `disabled`) | refused `ticketing_disabled` | no |
| `requested` | Executive Officer requested the module | refused `ticketing_not_configured` | no |
| `configuring` | Setup saved; staff drafts allowed (the earlier `setup`) | allowed for enabled kinds | no |
| `awaiting_approval` | Setup submitted; independent Ministry decision pending | allowed for enabled kinds (kinds frozen) | no |
| `active` | Approved (the earlier `live`) | allowed for enabled kinds | only with the offering rules |
| `suspended` | Suspended by Ministry decision | refused `ticketing_suspended` | no |
| `retired` | Retired by Ministry decision | refused `ticketing_retired` | no |

Reads are never gated, so existing records stay visible in every state.

**Executive Officer module selector** (same temple only; permission `registry.module.request` on `executive-officer`):
- **Request:** `not_requested`/`retired` → `requested`.
- **Save setup:** `requested`/`configuring` → `configuring`, setting the service kinds.
- **Submit:** `configuring` → `awaiting_approval`. This opens an `activation` change that only a different person holding `registry.approve`, with a current instrument and jurisdiction over the temple, can approve (→ `active`) or reject (→ `configuring`). The EO can withdraw it (→ `configuring`).
- None of these steps can make the module active.

**Ministry module changes** (`registry.propose` then `registry.approve`, two people):
- not requested or requested → configuring or retired
- configuring → active or retired
- active → suspended or retired
- suspended → active, configuring or retired
- retired → configuring
- a kind change within configuring, active or suspended

**Reject and withdraw:**
- Rejection needs the approver's authority and scope, and is refused for the proposer (`self_approval`).
- Withdrawal is only by the proposer, while they still hold the proposing power in scope.
- Both close the change as `rejected` or `withdrawn`, keep it in history, free the one-pending-change lock (`one_pending_change_per_temple`) and are evidenced.

## Linearization with catalogue and tariff writes
- Every item create, tariff proposal and tariff approval re-checks the gate inside its own MongoDB transaction, using a conditional `$inc writeFence` on the temple's registry record. The filter is `ticketing.state ∈ {configuring, awaiting_approval, active}` and `ticketing.kinds ∋ kind`.
- Because the fence writes the same record that every registry transition writes, a concurrent transition and catalogue write conflict. Whichever commits second re-runs on the new state, so a write that read the old settings is refused (`decidedInTransaction: true`) instead of committing after the transition.
- The in-memory demo stores share one serial queue for the same effect.
- Replica-set evidence (`server/dev/mongo-ticketing-check.ts`) covers two cases:
  - a forced interleaving: snapshot taken, suspension commits, then the fence → refused
  - two continuous write bursts spanning a kind removal and a suspension; no allowed write has an evidence sequence after the transition

## Evidence
- **Actions:** `registry.temple.onboard.{propose,approve,reject}`, `registry.ticketing.{propose,approve,reject}`, `registry.module.{request,setup,submit}`, `registry.module.activation.{approve,reject}`, `registry.change.withdraw`, `registry.temple.{read,list,backfill,migrate}` and `registry.change.read`.
- **Each event records:** actor, role and assignment; temple and jurisdiction; state scope; before and after state and kinds; versions; redacted reasons; the authority reference; and a link to the proposal.
- **Input validation:** only validated input reaches evidence. An invalid requested state is recorded as `invalid`, an invalid jurisdiction or ID is omitted, and an empty value is omitted.

## Compatibility and migration
- **`migrate()`** runs at start, before the backfill. It is idempotent and evidenced as `registry.temple.migrate`. It maps records written by `26925f8` (`disabled`/`setup`/`live` → `not_requested`/`configuring`/`active`) and issues a missing `registryCode`. Counters are first raised to the highest code already issued, so fixture or earlier codes never clash.
- **`backfill()`** is insert-only, idempotent and evidenced. It covers temples from seeded oversight summaries and institutions already holding catalogue items. A temple with catalogue records gets `configuring` with both kinds, the drafting ability it had; every other temple gets `not_requested`. Nothing becomes active, and no item is approved or published.
- Catalogue-only legacy institutions get `stateScope: 'unscoped'`.

## Open decisions (illustrative defaults awaiting the owner or the blueprint)
1. The transition table above, and whether `active` should require at least one eligible offering.
2. Two-person approval for suspension and retirement; a court order may need a faster route.
3. Single-step EO request and setup, with no Ministry acknowledgement of `requested`.
4. The registry code format (`TR-<STATE>-NNNNNN`) and its per-state sequence.
5. The state scope for catalogue-only legacy institutions (`unscoped`).
6. Cross-tenant attempts are visible only to the actor's temple. A state-level security view of attempts against a temple is not built.

## Pre-GCP batch 7: module catalogue, temple identity, suspension impact (M02-01, M02-02, M02-03)

Rules RG-1 … RG-3 (`server/src/registry-policy.ts`) are provisional engineering proposals on the Ministry pilot-rule path; they change behaviour only
through an approved version (a synthetic fixture in development).

**M02-01 shared module catalogue** (`server/src/module-catalogue.ts`, page `/temple/modules`, Ministry `/ministry/modules`). The executive officer
sees every hospitality module with its state, what it does, the setup records already made, how many of its rules are decided, any pending
Ministry change, its dated commitments and a preview of each possible change (what activation still needs; what suspension or retirement
affects). Ticketing stays in the registry flow above and is shown read-only. The EO requests activation, suspension or retirement
(`registry.module.request`, one open request per module); a Ministry registry operator forwards it as the usual two-person module change or
declines it. RG-1 lists five recommended dependencies (rituals→ticketing, festivals→sanitation, tenders→governance, heritage→governance,
scholarships→education). **None is enforced by default**: enforcing them broke 70+ existing fixtures that activate modules alone, and the modules
work (with less function) without them, so the department names the binding ones. An enforced dependency refuses activation
(`module_dependency_inactive`) and refuses suspending or retiring the module another active module depends on (`module_has_active_dependents`).
The checks run inside the approving decision's transaction (`moduleGuard` hook in `hospitality-core.ts`).

**M02-02 temple identity** (`server/src/temple-identity.ts`). Names of the temple, campuses and shrines and the deities in every RG-2 language
(proposed: English and Kannada; each value must be in its own script, so English copied into the Kannada field is refused). The EO
(`temple.publish`) drafts and submits; a Ministry `registry.approve` holder with jurisdiction, not the drafter, publishes. Published versions are
never edited: a new one supersedes, and a rollback publishes an earlier version's content as a new version with a reason and (RG-2) the same
approval. Public: `/temple-identity/<temple>?lang=kn` and `/v1/public/temple-identity/<temple>`.

**M02-03 suspension and retirement impact.** Dated commitments from today (room bookings, ritual occurrences, amenity appointments and vehicle
service bookings, hall programmes, festivals) are counted in the catalogue and in an impact assessment a Ministry officer acknowledges for a
pending suspension or retirement. With RG-3's acknowledgement on (proposed default: advisory) the approval is refused without a current
acknowledged assessment (`impact_assessment_required`, `impact_assessment_stale`) or when the commitments changed since
(`impact_changed_since_assessment`). Retirement is refused while future commitments remain (`module_has_future_commitments`, default on).
Reactivation from suspension records the commitments that fell inside the suspension for follow-up. Production refuses EO requests and identity
drafts until RG is departmentally approved; module decisions themselves keep working with the defaults.

Tests: `server/test/module-catalogue.test.ts` (5).
