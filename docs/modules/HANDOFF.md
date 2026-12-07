# Ticketing handoff: state of the local branch

> Module 5 (fund collection: donations and hundi, plus photos, corrections, acknowledgement, sample certificates, valuables register, alerts and journal) is on the local branch `fund-collection` from main `e6d8611`; see `docs/modules/fund-collection.md`. Departmental FC-1 … FC-10 and FX-1 … FX-3 decisions are held. Nothing pushed, merged or deployed.
>
> Module 6 (accommodation and food/prasada) is on the local branch `accommodation-food` from `fund-collection` cecf03f; see `docs/modules/accommodation-prasada.md`. All remaining workstreams are built and tested locally and go to `main` in one draft PR together with Fund Collection. Departmental HX-1 … HX-8 and FX-1 decisions, the live payment provider and physical printer validation are held; nothing is merged or deployed.

Branch `ticketing-tariff-slice`; local only. Nothing has been pushed, merged or deployed, and no GitHub Actions or production systems were used. All data is synthetic, and all services ran in the local workspace: the in-memory demo, MongoDB replica sets 8.3.7 and 7.0.34, and headless Chrome.

## Provenance of commit 9f34a17 (recorded at the owner's request, 2026-12-05)
| | |
|---|---|
| Commit | `9f34a17d8249fbcd5e6a46a2800f062c48a73fe5`, "Add supervised gate exceptions and quarantine for revoked-device batches" |
| Parent | `21397aa3c66fa08f62b46f7ae925cda27c4b922b`, "Add temple-scoped gate device registry and signed offline scan batches" |
| Made | 2026-12-04 22:52 IST, author "Claude", with the same `Claude-Session` trailer as the surrounding commits |
| How it was found | It was already on the branch when the owner's request for exactly this slice arrived (2026-12-04 23:04 IST). It was not made in the conversation that received that request, and it appeared while 21397aa's fresh-clone evidence run was still in progress. |
| What was done | Not trusted unseen. It was reviewed against every requirement of the request, kept, and validated from fresh clones like any new work. The gaps and one defect found were fixed in the follow-up commits below. |

**Follow-up fixes on top of 9f34a17:**
| Commit | Parent | Fix |
|---|---|---|
| `3750f0ce7be1f435f362d984dce471b81beee00b` | 9f34a17 | Gate staff can clear a revoked device's pending scans with an audited reason. 9f34a17 left them stuck on the gate browser. Also fixes a latent bookings-test date shift between 23:00 and 24:00 IST, which predates 9f34a17. |
| `f9758dd6b4d90768da33ec934c2ce6d6bd1751c7` | 3750f0c | A forced MongoDB interleaving of exception approval against reprint approval (9f34a17 tested only the two sequential orders); concurrent gate-side clears. |
| `0245b08c97b288542c4359c3de49609d1da9ebcc` | f9758dd | **Defect found in Chrome.** Exceptions took their jurisdiction from the requesting gate staff's assignment. In the local demo roster that assignment has none, so the supervisor's approval was refused. Exceptions and gate-device codes now take the temple's jurisdiction from the registry, with a regression test that fails without the fix. |

Validation of 0245b08 from a fresh clone: suite 182/182 ×3, MongoDB 8.3.7 48/48 ×4, MongoDB 7.0.34 48/48 ×3, Chrome 20/20 (report `claude/ticketing-gate-exceptions-validation.md` in the project).

## Later fix to earlier work
- **Gate-device batches (from 21397aa).** Concurrent uploads of one batch could each take the recovery path while it was still being processed, so all of them re-ran the decisions. Admission safety held: scans are idempotent by scan ID, so nobody was admitted twice. The "one decision per batch" contract did not hold. Found by a fresh-clone MongoDB 7.0.34 run; fixed by answering `batch_in_progress` for a minute and then allowing one atomic recovery claim; tests added.

- **ClickHouse read path (from the lineage slice).** `readMart` selected only `event_id, seq, hash`. The auditor's per-temple totals also need `institution, action, outcome`, so with a real ClickHouse the totals panel would always have shown a mismatch. The in-memory demo hid this because its mart holds full rows, and the lineage check used its own query. Found when the Chrome suite first ran over the local Docker stack; the query is fixed and a unit test added.

- **ClickHouse lineage check timing (first Mac run, 2026-12-05).** Against real ClickHouse 24.8.14.39 the check failed at "the re-sent batch is stored twice until merged". The raw count was taken after background merges had already collapsed the duplicates: the `FINAL` read (240 of 240, event for event) passed, so raw equalled 240. The check now stops merges on its scratch table until the explicit merge step. It asserts that exactly the rows of the request whose acknowledgement was lost are stored twice, then starts merges for `OPTIMIZE … FINAL`. Against a stand-in, the old check fails exactly as on the Mac, the new one passes, and the new one still fails when a retry doesn't insert. No product code changed.

## Local Docker demo (`deploy/local-demo`)
- **What it is.** A laptop stack for the owner's own browser testing on Docker Desktop: MongoDB 9.0.4 (`mongodb/mongodb-atlas-local`, pinned by digest, with `mongot`), the cached ClickHouse 24.8-alpine, and the web app with the demo's accounts. Synthetic data only, everything on `127.0.0.1`, Compose project `myprayer-local`.
- **One command:** `deploy/local-demo/up.sh`. It also runs `$search` and `$vectorSearch` checks. See `deploy/local-demo/README.md`.
- **Same wiring as production, local fixtures.** The launcher (`dev/local-stack.ts`) uses `src/main.ts`'s module wiring, with the demo's fixture photo verifier, payment simulator, refund provider and test printer. A fail-closed guard (`dev/local-stack-guard.ts`) refuses anything but local hosts and a `myprayer_local_*` database.
- **Validated in the build workspace** over MongoDB 8.3.7, using a test-only ClickHouse HTTP stand-in: Chrome 20/20, the stack check, and the guard tests. Docker itself, MongoDB 9.0.4, `mongot` and the real ClickHouse are first exercised on the Mac.

## Owner decisions recorded
- **Admission window.** The exact booked slot is the local pilot window; there is no grace period (`admission.md`).
- **Exceptions.** The 30-minute expiry is kept for the local pilot. The booked-day limit is an open policy decision (`gate-exceptions.md`).
- **Evidence chain.** The shared chain is kept; the measured pilot limits are recorded; per-temple chains are deferred (`lineage.md`).
- **Refunds.** The 34f4db2 defaults are carried forward for local acceptance, for production policy review (`refund-policy-review.md`).
- **Printing.** Physical printer integration is the final phase. The local test printer adapter stays for acceptance, and the Mac thermal printer simulator waits until core ticketing is finished.
- **ClickHouse.** Local only, never cloud, staging or production. Local acceptance passed on 2026-12-05 (checklist below). In the build workspace the image pull is refused by the egress proxy, because `registry-1.docker.io` is not allowlisted.

## Remaining checklist
- [x] **Real ClickHouse acceptance (local): passed 2026-12-05 on Shashi's Mac.** `deploy/wave2/clickhouse-lineage-local.sh` at 394ebe0, against real ClickHouse 24.8.14.39 (cached pinned image), with MongoDB 9.0.4 (local atlas-local), synthetic data; exit 0, 6 of 6 steps:
  - 240-event burst
  - contract table `ReplacingMergeTree`, sorted by `event_id`, merges stopped
  - an injected outage left 160 pending; resumed after 49 requests
  - `FINAL` 240 of 240, event for event; raw 280, so exactly the 40 rows of the lost-acknowledgement request were stored twice
  - full replay: raw 520 before the merge, 240 after `OPTIMIZE … FINAL`
  - totals by temple, action and outcome equal MongoDB (8 groups; 120 and 120 per temple)
- [x] **Local Docker demo on the Mac: passed 2026-12-05** (`e984541`; its application code is identical to 394ebe0's). READY; MongoDB 9.0.4 with driver 6.21.0; 9 of 9 logins; 9 of 9 audit events in the real ClickHouse; `$search` top `syn-offering-1`; `$vectorSearch` order 1, 4, 3 (scores 1, 0.9969, 0.5).
- [~] **Booked-day limit for exceptions.** Implemented as a versioned, effective-dated temple policy. The conservative pilot default (booked IST day only) is checked at request and at approval (`docs/modules/policies.md`). The production decision is open.
- [~] **Pilot load test.** A local synthetic run passed on 2026-12-05 against real ClickHouse 24.8.14.39: two temples, steady and burst profiles, a mart outage, invariants and exact reconciliation (`docs/modules/pilot-load.md`, `dev/pilot-load.ts`). A run on representative pilot hardware is still open.
- [~] **Production refund policy decisions.** Refund policy is now versioned and enforced (cut-off, suspension rule). The pilot defaults are labelled and never production-active. The remaining choices for sign-off are listed in `docs/modules/policies.md`.
- [~] **Forwarder operations.** Alert rules, thresholds with rationale and routing were exercised on a local test sink (`docs/modules/pilot-load.md`). Wiring into the pilot's real monitoring is open.
- [x] **Gate devices.** Enrollment codes are listed and cancellable; audited key rotation with retired-key handling (`docs/modules/gate-devices.md`).
- [~] **Final phase, printing.** ESC/POS print agents on the Windows pilot contract, tested against the thermal printer simulator over TCP (`docs/modules/printer-agent.md`). No physical printer tested.
- [x] **Counter holds, roster and lifecycle pages** (`docs/modules/counter-and-roster.md`).
- [ ] **Owner review and acceptance** of the branch; any push or merge only on the owner's instruction.
