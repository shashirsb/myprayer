# Temple registry, onboarding and ticketing module settings

Second slice of the temple ticketing journey (modules 2-4), built on the tariff slice (`0717d13`). Synthetic data only. Nothing here is a confirmed legal or departmental position.

**Source note.** The *Master Product and Build Blueprint* and the *Roles and Responsibilities Blueprint* were not reachable from the build session (not in the repo, the project or Drive). This slice follows the repo's distilled references (`docs/identity-access/blueprint-cross-check.md`, `rbac-acceptance-matrix.md`, the obligations register) and the owner's written clarifications of 2026-12-01. Every rule below that the blueprint may state differently is listed under *Open decisions*.

## Tenant boundary (owner requirement, 2026-12-01)
Each temple is a separate tenant keyed by its permanent temple ID, the `institution` value that assignments, catalogue items, tariffs and evidence already use.
- Every read and write takes the temple from the caller's active assignment on the server. A client-supplied temple, item or tariff ID is only a lookup key, and the loaded record's own temple decides.
- A reference to another temple's record answers exactly as a missing record does (404, or 403 `permission_denied`). The attempt is evidenced against the targeted temple, with the caller's own temple in `detail.assignmentInstitution`.
- Uniqueness is per temple: two temples may use the same item names and the same tariff dates.
- Audit views are temple-scoped (`audit.inScope`): a temple auditor sees only events whose `institution` is that temple.
- Ministry registry views show registry facts and change history only, for temples in the caller's state and, where the assignment has one, its jurisdiction. They show no catalogue, tariff or other operational record.
- Tests: `server/test/registry.test.ts` (two-temple isolation, in-memory) and `server/dev/mongo-ticketing-check.ts` (the same boundary on a MongoDB replica set). Later slices must carry the same boundary and add the same two-temple tests.

## Registry record (`temple_registry`)
| Field | Rule |
|---|---|
| `id` | Permanent temple ID (`^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$`), unique index `stable_temple_id`, never updated |
| `name`, `jurisdiction`, `stateScope` | Set at onboarding |
| `ticketing.state` | `disabled` → `setup`; `setup` → `live` or `disabled`; `live` → `suspended`; `suspended` → `live`, `setup` or `disabled` |
| `ticketing.kinds` | Subset of `darshan`, `seva`; at least one unless disabled |
| `version`, `lastChangeId`, `origin` | Version increments on every applied change; origin is `onboarding`, `backfill` or `fixture` |

## Workflow (reuses Identity & Access primitives)
- **Propose:** `registry.propose` (role `registry-operator`), for a new temple or a ticketing change.
- **Approve:** `registry.approve` (role `registry-approver`). This is an existing authority action, so it needs a current instrument and a different person (`self_approval`).
- **Scope:** the resource is `{ institution: temple.stateScope, jurisdiction: temple.jurisdiction }`, so a jurisdiction-bound approver decides only for its own district. Registry decisions carry no amount, recorded as `amountMinor: 0` so instruments with a ceiling still apply.
- **One open change per temple:** enforced by a partial unique index, `one_pending_change_per_temple`. Approval applies only if the temple version still equals the proposal's base version; otherwise it is refused with `registry_changed_since_proposal`.
- **Atomicity:** proposal plus its evidence, and approval plus the registry write plus its evidence, are each one MongoDB transaction. A failed commit is evidenced separately as `write_unconfirmed`.
- **Evidence:** `registry.temple.onboard.propose|approve`, `registry.ticketing.propose|approve`, `registry.temple.read|list`, `registry.change.read` and `registry.temple.backfill`. Each records actor, role, assignment, temple, jurisdiction and state scope, before and after state and kinds, versions, redacted reasons, the authority reference and a link to the proposal event. Refusals carry the reason and the caller's own scope.

## Effect on the catalogue and tariffs (`ticketingRefusal`)
| State | Item create, tariff propose, tariff approve | Catalogue and tariff reads |
|---|---|---|
| no registry record | refused `ticketing_not_registered` | allowed |
| disabled | refused `ticketing_disabled` | allowed (records kept) |
| setup, live | allowed for enabled kinds; other kinds refused `service_kind_not_enabled` | allowed |
| suspended | refused `ticketing_suspended` | allowed |

Refusals are evidenced with the state and the enabled kinds. **`live` publishes nothing in this slice.** There is no public or booking surface yet, and per the owner's clarification an offering becomes public only after its own Ministry approval (next slice).

## Compatibility with temples that existed before the registry
`mongoRegistry(...).backfill()` runs at server start. It is insert-only, idempotent and evidenced per insert (actor `system:registry-backfill`).
- **Sources:** `ministry_temple_summary` (seeded temples) and institutions already holding `ticketing_items` (tariff slice).
- **Rule:** a temple that already has catalogue records gets `setup` with both kinds, which keeps exactly the staff ability it had. Every other temple gets `disabled`. No temple is set `live`, and no existing record is changed, published or approved.
- **Catalogue records with no oversight summary:** these get `stateScope: 'unscoped'`. Temple staff keep their set-up access, but no ministry scope can manage them until a state scope is assigned (open decision 4).
- **Fixtures:** the local demo and `dev/seed.ts` use fixture records instead (Temple A `setup`, Temples B and C `disabled`, `kabbalamma-demo` `setup`). The seed is insert-only, and reset removes only synthetic registry records and changes.

## Open decisions (engineering defaults, awaiting owner or blueprint confirmation)
1. The transition graph above, and whether `live` should also require at least one approved offering and tariff.
2. Two-person approval for every module change, including suspension. A court-ordered suspension may need a faster route.
3. Whether temple staff may request module changes. Today the Ministry proposes and the temple sees a read-only view.
4. The state scope for catalogue-only legacy institutions (`unscoped`).
5. A module change is checked when a catalogue write starts, not inside the same transaction. A suspension that commits during an in-flight proposal can let that one proposal through; the evidence order shows it.
6. Rejecting or withdrawing a pending change is not built. A wrong proposal stays pending until approved, which blocks new changes for that temple.

## Next slice: catalogue approval (before slots or booking)
Owner clarification, 2026-12-01, against what this slice covers:
| Requirement | Status |
|---|---|
| Permanent unique temple ID; per-temple catalogue, prices | **Covered** (registry ID; per-temple items and tariffs) |
| Per-temple schedules and availability | Not built (slots slice) |
| Ministry publishes a statewide darshan or seva definition; temple offerings link to it; local tariffs and schedules stay temple-owned | **Next slice** |
| Executive Officer drafts and submits a temple-specific offering; a Ministry reviewer with jurisdiction over that temple approves it for that temple only | **Next slice.** Today an EO-created item is a staff draft with no offering approval |
| Offering approval and effective-dated tariff approval are separate decisions | Tariff approval exists (temple, independent person); offering approval is **next slice** |
| Pending or rejected offering is never public or bookable | Holds trivially today (no public surface). The next slice adds offering status and a single `bookable` rule = registry `live` + approved offering + approved effective tariff |
| Existing unapproved local offerings are not silently published | Holds. Existing items keep no approval, the backfill publishes nothing, and the next slice must start existing items as `unreviewed` |
| Proposal, decision and scope audited with existing RBAC | Covered for registry and tariffs; the same pattern applies to offerings |
