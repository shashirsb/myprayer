# Red Team Phase 2: Identity and access

Baseline: `main` 1ffb656 (Phase 1 merged). Branch `red-team/phase2-identity-and-access`, one PR, no merge until ChatGPT accepts, no deploy.
Everything here is synthetic. Where a rule is a Red Team assumption it is listed in `red-team/DEPARTMENTAL-DECISIONS.md` (DD-13 to DD-20) as provisional or pending. No departmental approval is invented.

## Golden workforce (acceptance counts)
After the journeys and the discard of the disposable people, `node dev/red-team/verify-clean.mjs --phase2` reports: 1 temple, 1 District Commissioner (Girish Bhat), 1 Executive Officer (Meera Rao), 1 administrator (Arjun Hegde: E-ticket administrator, Hundi administrator, Staff administrator; not a superuser), 2 workers (Lakshmi Gowda: Hundi counter; Ravi Kumar: Gate verifier and Crowd worker), 5 people in all, 0 operational modules enabled.

## Gaps found by reading the code, and what was done
| ID | Finding on main 1ffb656 | Result |
| --- | --- | --- |
| IA-G1 | Idle timeout was off by default; sessions lasted 4 hours | Fixed. 15 minutes idle, 12 hours absolute (`idleSessionSeconds`, set by `main.ts` and the Red Team stack). A warning appears 2 minutes before the end with "Stay signed in"; background polling never extends a session. Browser journey 3. |
| IA-G2 | Lockout was a per-minute counter; a global limit of 100 a minute let anyone block every sign-in | Fixed. Per login: 5 failures in 15 minutes lock it for 15 minutes, doubling up to 4 hours; the state is stored in the database and survives restarts; a known, unknown or locked login all show the same message. The global backstop is 1200 a minute. An EO's reset clears the lock. |
| IA-G3 | No password change, no reset flow, temporary password chosen by the administrator, never expired, never replaced | Fixed. A handed-over password works once, lapses after 24 hours and only leads to "Choose your own password". New pages: first sign-in, "My password and sign-in" (change, sign out everywhere). Reset, suspend and reinstate for people below you, each with a reason and your own password. The sign-in page now goes straight to the change page for a temporary password (it showed an error before). |
| IA-G4 | Password strength was length only | Fixed. 15 to 256 characters, no composition rules, local blocklist including product and temple words, refusal for the person's own sign-in name or name, repeated or sequence patterns, unchanged. Reasons are shown in plain words. |
| IA-G5 | Person-level separation of duties across joined seats | No defect found. Approvals are checked by person, not by seat (`roleDecision` refuses `initiatorPersonId === personId`; the same-person rule escalates to the EO). Browser: the administrator who sends a request has no Approve button and a direct call is refused (D03, D05); the EO decides. Unit tests: `one-menu`, `identity-governance`. |
| IA-G6 | An access administrator could remove the EO seat, and removal was immediate | Fixed. Permanent removal is the EO's (`eo_approval_required`), removing an EO is the District Commissioner's (`dc_approval_required`), a District Commissioner seat cannot be removed here. Urgent suspension is immediate, reversible, needs a reason. The administrator's page shows no removal. DD-17 records that this replaces the earlier "removals are immediate" rule. |
| IA-G7 | Delegation had no reason, no default limit, an unscoped target | Fixed. Reason mandatory and recorded in the evidence, default maximum 30 days (`maxDelegationDays`), the delegate must hold a job at the same temple, no redelegation, not to oneself, own password required. |
| IA-G8 | Transfers and people at two temples | Partly covered: cross-temple isolation is tested in the browser and unit tests (journey 6, X01 to X06). A person holding seats at two temples and a transfer between temples are NOT exercised in this phase (open item, needs a second temple with its own EO). |
| IA-G9 | No exportable staff reports | Built. Nine reports (staff register, role assignments, approvals, authority expiry, delegations, access review, joining/changes/leaving, unassigned responsibilities, sign-in and security activity) with a logo header, date, line count, CSV and print to PDF, for the EO and administrators of that temple only. |
| IA-G10 | Account enumeration | No enumeration found. Unknown login, wrong password and locked login give one message (journey 1); recovery-code failures give one answer (journey 4); unit tests compare the paths. |
| IA-G11 | Audit completeness | Every new action is evidenced with actor, subject, reason and time (sign-in failures and locks, password change, reset, suspension, reinstatement, recovery, sign-out everywhere, removal, delegation with reason). Shown in the Security activity and Joining/changes/leaving reports. |

Found while testing: the one-menu profile returned no assignments for a temporary-password session and the sign-in page failed with a 503 (fixed); staff photos could not be uploaded in the Red Team stack because the photo store was not wired (the stack now stores uploaded photos like production and uses the fixture verifier for the camera); a new session-ended page says "You were signed out" instead of a generic error; the Phase 1 journey now chooses the EO's permanent password at first sign-in, as the new rule requires.

## Workflow inventory and test matrix (browser unless stated)
| Area | Cases | Evidence |
| --- | --- | --- |
| Create people through the EO's form (3 people, photo, roles) | weak temporary password refused; add three; list shows them; photo on the person's page | journey 1 |
| First sign-in | temporary password only leads to "choose your password"; same, short, name-containing passwords refused; new one accepted; old one dead | journey 1 |
| Lockout and recovery | 5 wrong tries lock even the right password; same message for unknown, wrong, locked; EO reset clears the lock | journey 1 |
| Reset, suspend, reinstate | wrong confirmation refused; common password refused; reset ends sessions; single-use; suspension ends the open session at once and blocks sign-in; reinstate | journey 2 |
| Separation of duties | administrator cannot reset or suspend the EO, cannot remove anyone, cannot reset oneself; a worker cannot suspend the administrator (direct calls too) | journey 2 |
| Sessions | four concurrent sessions; sign out everywhere ends the other browser; idle expiry; two-minute warning; "Stay signed in" | journeys 2, 3 |
| Role change | EO gives Arjun Staff administrator, active at once | journey 2 |
| Administrator proposes, EO approves, EO removes | button says "Send to the EO"; waiting request; direct approve refused; EO approves; removal needs the EO's own password; history stays | journey 5 (disposable person, discarded) |
| District Commissioner recovery | recovery codes shown once; same answer for unknown login and wrong code; weak password refused without using the code; one use only; password changed back | journey 4 |
| Acting arrangements | form requires reason and own password and limits to 30 days (browser); reason, same-temple, no chains, expiry (unit tests) | journey 4, `identity-governance.test.ts`, `lifecycle.test.ts` |
| Reports | nine reports open with header, total, print and CSV; staff register lists the five people; security activity shows failures and resets; worker and anonymous refused; CSV downloads | journey 6 |
| Cross-temple | person page, suspend, reset, role grant on another temple's person all refused; reports and lists never show another temple's people | journey 6 (with the Phase 1 disposable temples), unit tests |
| Regression | Phase 0 browser run, Phase 1 journeys A, B and C, restart persistence | see the results table |

## Results
| Run (from `reset.sh`, in this order) | Result |
| --- | --- |
| Phase 0 `verify-clean --fresh`, `phase0-browser.mjs` | clean; browser run all pass, no errors |
| Phase 1 journey A / B | 26 of 26 / 38 of 38 (A now includes the EO's forced first password change) |
| Phase 2 journey 1 (workforce, first sign-in, lockout, recovery) | 30 of 30 |
| Phase 2 journey 2 (reset, suspend, separation of duties, sessions) | rerun in round 2: 24 of 24; earlier: S00 to S21 all 22 checks pass (`journey2-run.log`); the script then stopped on a test-script fault in S22 (page navigated while being read). Fixed, and S21 to S23 re-run as journey 2b: 3 of 3 |
| Phase 2 journey 4 (DC recovery codes, acting-arrangement form) | 12 of 12 |
| Phase 2 journey 5 (disposable person: propose, approve, remove) | 9 of 9, then discarded; `verify-clean --phase2` = 1 temple, 1 DC, 1 EO, 1 administrator, 2 workers, 5 people, 0 modules |
| Phase 1 journey C (disposable temples) | 11 of 11 (after adapting it to the first-password rule) |
| Phase 2 journey 6 (nine reports, cross-temple) | 22 of 22 |
| Round 2: journey 2b (S21 to S23) | 3 of 3 |
| Round 2: journey 6b (reports against the database, real A4 PDFs read back as text, CSV, cross-temple, worker refused) | 11 of 11 |
| Round 2: journey 7 (DISPOSABLE temple: officer replacement, rehire, approvals following the role) | 24 of 24, then discarded; `verify-clean --phase2` again 1 temple, 1 DC, 1 EO, 1 administrator, 2 workers, 5 people, 0 modules |
| Round 2: evidence check (`dev/red-team/check-evidence.mjs`) | clean: no recovery codes, keys, tokens or DC password in `red-team/` |
| Restart persistence (`restart-check`) | no problems, 5 accounts, 1 temple, evidence unchanged |
| Phase 2 journey 3 (idle expiry, 75 s) | 5 of 5. The first run failed and found a real defect: the notification bell's 60 s refresh counted as activity and kept idle sessions alive. Fixed (`workload.js` sends the poll header) |
| Server unit and integration suite | 1131 of 1131 pass (round 3 final run: 1130, then one workflow-coverage test named three new forms; fixed and that file rerun: 5 of 5) (`MYPRAYER_MINISTRY_APPROVALS=cascade node --test test/*.test.ts`) |
| `tsc --noEmit` | clean |

## Not done in Phase 2 (stated plainly)
- Real multi-factor, face recognition and live SMS delivery are deferred by decision; password sign-in and the simulated camera were tested and nothing here claims a live integration.
- EO replacement and rehire are exercised in the browser (journey 7). A person with seats at several temples is built in round 3 (journey 8, DD-23). a linked transfer (one reference, effective date, destination acceptance, origin release, states) was added in the last round and is tested in journey 11.
- Delegation in the browser (journey 9) covers the grant from the Staff access page, limits, no pass-on, take-back at once, expiry in an open session and the Delegations report. It stops short of the delegate making an actual decision: no module is enabled in a disposable temple and role approvals are, by rule, never handed over. The amount limit, own-request and expiry rules for a delegated decision are tested at server level (`test/identity-governance.test.ts`); each module's regression must repeat the browser step once that module is enabled.
- The "protocol-level" tests (direct calls) ran against the isolated Red Team stack, never in place of a browser workflow.
- Recovery for the District Commissioner uses saved codes as an interim mechanism (DD-15).

## Model log
| Activity | Model | Note |
| --- | --- | --- |
| Research | Fable (via a research sub-agent), brief in `/mnt/project-files/red-team/phase2/research-brief.md` | as instructed by Shashi |
| Implementation | Sonnet 5.5 | Shashi's instruction (overrides the earlier Opus plan) |
| Browser testing | Sonnet 5.5 | as instructed |

## How to run
```sh
node dev/red-team/phase2/journey.mjs    # create the workforce, first sign-in, lockout and recovery
node dev/red-team/phase2/journey2.mjs   # reset, suspend, separation of duties, sessions
node dev/red-team/phase2/journey4.mjs   # District Commissioner recovery codes, acting-arrangement form
node dev/red-team/phase2/journey5.mjs   # DISPOSABLE: administrator proposes, EO approves and removes
node dev/red-team/discard-disposable.mjs --phase2 --confirm-red-team-local
node dev/red-team/phase1/journey3.mjs   # Phase 1 disposable temples, then:
node dev/red-team/phase2/journey6.mjs   # nine reports and cross-temple isolation
node dev/red-team/discard-disposable.mjs --confirm-red-team-local
node dev/red-team/verify-clean.mjs --phase2
# journey3.mjs (idle expiry) needs the stack started with MYPRAYER_IDLE_SECONDS=75
```

## Review round 2 (ChatGPT findings on PR 99 commit b1adc71)
| Finding | What was done |
| --- | --- |
| RT2-SEC-01 concurrent lockout | Lockout counter is a compare-and-set record; concurrent failures cannot lose a count; fails closed after 12 collisions (unit tests with 10 parallel failures) |
| RT2-SEC-02 recovery code, temporary password and password change concurrency | Recovery code redemption is one atomic update (code removed and password set together); password change is conditional on the old hash; a lapsed temporary password is refused (unit tests) |
| RT2-SEC-03 temporary password lifecycle | Single use, 24 hours, forced change at first sign-in, visible in the browser (journey 1) |
| RT2-SEC-04 compromised-password screening and Unicode | 10,000 most common passwords (SecLists, MIT) checked whole and without digits; Kannada and other scripts are not rejected as repetitive |
| RT2-SEC-05 sensitive evidence | The unmasked recovery-code screenshot was removed from history; the journey now masks the codes; `check-evidence.mjs` scans `red-team/` |
| Lifecycle (rehire, EO replacement, approvals) | Built and tested in a disposable temple through the browser (journey 7). On approval of a replacement the outgoing officer's seat and sessions end, the new officer holds the post, waiting requests are decided by the new officer, and the first officer's appointment record is unchanged (DD-21, DD-22) |
| Lifecycle not built | Seats at two temples, transfer, full delegation through the browser, assignment-specific suspension: department decisions DD-23 and DD-16, stated plainly above |
| Reports | Journey 6b checks lines against the database, multi-role counting, CSV, cross-temple isolation, worker refusal and real PDFs. The old print button did nothing (the page's security policy blocks inline scripts) and printed the whole app; it now opens a clean A4 landscape page with logo, title, temple, date, repeated table header and page numbers. Unassigned responsibilities now carry links to give the role or add a person. Kannada rendering inside PDFs was NOT separately tested: the reports show people's names and roles as stored |
| Regression obligations for disabled modules | No module is enabled in the golden environment (0). Each module phase must rerun journeys 1, 2 and 7 after enabling its module, because module administrator roles and the Unassigned report change with it |

Model log for round 2: Sonnet 5.5 for implementation and browser testing; research for round 2 reused the Fable brief.

## Round 3 (Shashi's multi-temple requirement and ChatGPT's remaining items)
Shashi's requirement of 2026-12-22, shared with ChatGPT first and approved by it: a person, an EO or anybody, can hold seats at several temples; everything is assigned to the role; a temple drop-down appears automatically for such a person.

| Item | What was done | Evidence |
| --- | --- | --- |
| Seats at several temples | One account and one identity, one seat per temple. Sign-in asks which temple to work in; a "Working temple" drop-down appears automatically for people with seats at two or more temples and disappears when only one is left. Switching moves the menu, roles, approvals, reports and branding. | journey 8 (22 checks), `test/identity-governance.test.ts` |
| Two tabs | Every change sent from a page carries the temple it was opened for; the server refuses it with guidance if the session has since moved to another temple. | journey 8, M11 |
| Bringing an existing person | The destination's officer finds the person by sign-in name (only the name is shown), chooses roles, the usual approval applies, authority is not carried over. | journey 8, M06-M08 |
| Pausing or ending one role | Pause or reinstate one seat (reason and own password); removal of one seat keeps the other temple's seat and live sessions. Who may act follows DD-24. | journey 8, M12-M20, unit tests |
| Whole-account actions | Reset or suspend of a person with seats at more than one temple needs a District Commissioner covering every district (`identity_authority_required`). | journey 8 M16, unit tests |
| Authentication write failures | Lockout recording, temporary-password setting, recovery-code issue and redemption now fail closed when the store refuses a write or loses a race; fault-injection and concurrency tests added. | `test/password-credentials.test.ts` |
| Delegation | The department's order for an EO carries a "may be handed over" tick, off by default. Browser journey: grant, limits, no pass-on, take-back at once, expiry in an open session, report, audit. Role approvals can never be handed over (server refuses). | journey 9 (26 checks), unit test for limit, own request, expiry |
| Kannada PDFs | The print page now serves the Noto Sans Kannada font itself, so Kannada renders on any machine. Nine reports run over 45 people with Kannada names, one very long mixed name and several roles each: Kannada text present and font embedded, logo and heading, "page n of N" on every page, heading row repeated, no cell clipped. PDFs and page images are kept in `red-team/phase2/pdf/`. | journey 10, `pdf/summary.json` |
| Concurrent grants | Existing server tests cover two approvals of one request at the same moment (one seat only) and the rule that nobody decides a request they started. A new browser test for two people granting at once was not written. | `test/lifecycle-roster.test.ts` |
| Not covered | Module enabled at one temple only and notifications scoped to the selected temple are not separately exercised, because no module is enabled in this phase; each module's regression must include them. The single transfer screen is a pending department decision (DD-23). | |

Final regression (one run, from `reset.sh`): Phase 0 clean and browser all pass; Phase 1 journeys 26/26, 38/38, 11/11; Phase 2 journeys 1 (30/30), 2 (24/24), 2b (3/3), 3 idle (5/5), 4 (12/12), 5 (9/9), 6 (22/22), 6b (11/11), 7 (24/24), 8 (22/22), 9 (26/26); journey 10 (Kannada PDFs) 15/15 in a separate rerun after fixing my test name, which was longer than the form's 80-letter limit. Restart check clean; `verify-clean --phase2` after every disposable journey: 1 temple, 1 DC, 1 EO, 1 administrator, 2 workers, 5 people, 0 modules; evidence check clean. The Fable research brief is in `red-team/phase2/research-brief.md`.

## Round 3b (ChatGPT's conditions for merge)
| Item | What was done | Evidence |
| --- | --- | --- |
| Linked transfer | New page "Transfers between temples" (Users & Roles). The origin's EO offers: person, the other temple's registry code, roles there, effective date (up to 60 days ahead), reason, own password. The destination's EO accepts from that date, or rejects with a reason; the origin can withdraw while it waits. One reference (TR-…) is shown on both sides; states offered, completed, rejected, withdrawn stay listed. On acceptance the new seats start and the old ones end together; the person keeps one identity and history; the old temple's open session stops working and nothing else is signed out. Nobody decides their own transfer; the origin cannot accept its own offer; accepting early and two accepts at once are refused by the server; one open transfer per person (database-enforced). | journey 11 (X00-X16), `test/identity-governance.test.ts` |
| Two grants at the same moment | The browser test found a real defect: two tabs giving the same person the same role at the same moment made two identical seats. Fixed on the server: the same person cannot hold the same role at the same place twice (checked before, and enforced atomically in the database when the seat is added); the losing request is closed as a duplicate. | journey 11, X17 |
| Test change | The browser suite's devices check now looks at the devices list instead of the whole page, because the demo supervisor holds seats at several temples and the top-bar drop-down correctly names them. | `deploy/wave2/test-ui.mjs` |

Obligations passed to the E-ticketing review (and every later module): see `red-team/phase2/E-TICKETING-HANDOVER.md`.
