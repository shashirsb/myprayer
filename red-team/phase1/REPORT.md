# Red Team Phase 1 report: onboard the first temple

Starting point: `main` cfa2aa3 (PR 97, Phase 0). Branch `red-team/phase1-temple-onboarding`. Local, synthetic, no deployment. Model for all activity: Sonnet 5.5 (project default; the plan's Fable research and Opus build are substituted and recorded).

## Result
The District Commissioner (Girish Bhat) created **Sri Vishnu Saraswathy Temple** (KAR-TM999001, registry code TR-KARNATAKA-000001, Mysuru) and appointed **Meera Rao** (`syn-meera-rao`) as its first Executive Officer, entirely through the application's own pages in headless Chrome, starting from one Golden DC, zero temples, zero other staff.

| Acceptance count | Target | Measured (`verify-clean.mjs --phase1`) |
| --- | --- | --- |
| Temples | 1 | 1 |
| District Commissioners | 1 | 1 |
| Executive Officers | 1 | 1 |
| Administrators and workers | 0 | 0 |
| Operational modules enabled | 0 | 0 |

## Evidence (final code, run from a clean reset)
| Check | Result |
| --- | --- |
| Phase 1 browser journey (`dev/red-team/phase1/journey.mjs`: 17 business steps and 9 negative scenarios) | 26 of 26 pass, report `journey-report.json`, 14 screenshots in `shots/` (reviewed by eye) |
| Phase 0 browser regression (`phase0-browser.mjs`) | 10 of 10 pass |
| Full server suite (`npm test`, cascade mode as in CI) | 1096 of 1096 pass (4 new tests in `test/red-team-phase1.test.ts`); `tsc` clean |
| Restart after onboarding (`restart-check snapshot` then `stop.sh`, `start.sh`, `compare`) | unchanged: 2 accounts, 1 temple, 411 evidence events before and after; both people sign in again and see their workspaces (`after-restart.mjs`, 5 of 5) |
| Reset and reseed | `reset.sh` + `start.sh`, `verify-clean.mjs --fresh`: 1 DC, 0 temples, seed event only (done before every run) |

Negative scenarios: N01 missing mandatory fields (browser names each, nothing sent), N02 invalid ITMS code (form pattern and server 400), N03 jurisdiction outside Mysuru (select offers only mysuru; server refuses 403), N04 rejected request creates no temple, N05 duplicate submission refused (409, one pending, no temple), N06 same temple id again refused, N07 EO before appointment has no operational access and cannot write to the registry, N08 four invalid authority orders refused with plain messages and the appointment stays pending, N09 EO cannot reach the Ministry (page and API).

## Defects found and fixed in this PR
| ID | Severity | Finding | Fix |
| --- | --- | --- | --- |
| RT1-D1 | High (environment) | The Red Team MongoDB was a standalone server, but the product writes in transactions. Phase 0 never wrote anything, so the first real action (Onboard a temple) failed with a 503 "Something went wrong". | One-member replica set `rs0`, initiated once and idempotently (`server/dev/red-team/rs-init.mjs`, called by `start.sh`); URI uses `replicaSet=rs0`. Initialise, restart and reset still behave as in Phase 0. |
| RT1-D2 | Medium | For the sole District Commissioner the onboarding page said "You cannot approve your own onboarding", showed an empty "Goes to" card (himself), and the nomination, handoff and guide texts said a different registry approver decides. | Sole-officer wording: he decides it himself in two separate recorded steps (send, then Approve or Reject on the review page). The explicit Approve/Reject step is kept; with more than one Ministry officer (cascade) the old wording and behaviour are unchanged. |
| RT1-D3 | Medium | The EO's mobile and e-mail could not be recorded when adding the person. | Optional, validated mobile and e-mail fields on the add-officer form; stored in the account contact. |
| RT1-D4 | Low | The EO showed initials instead of an avatar (only the DC had one). | New fictional avatar `avatar-meera-rao.svg` (black, white, red, yellow). In isolated development only, a synthetic person whose persona art ships in the build gets it without hand setting. |
| RT1-D5 | Medium | The EO's first page said "Could not load counts for Devotee services, Jewellery and heritage" although nothing was wrong: e-ticketing not set up yet was counted as a failed queue, and module 15 was not wired in the local stack. | "E-ticketing not set up" refusals are nothing to count; a genuine failure is still reported (unit test). The local stack wires module 15 as `src/main.ts` does in development. |
| RT1-D6 | Medium | A new EO got no explanation of her temple, authority, approver or first steps. | First-day panel on the EO's Today page while nothing is open: temple, ids, department order and limit, who approves (DC with phone), three first steps with links. |
| RT1-D7 | Low | The officer handoff download described a "registry operator" and "different registry approver". | Accurate text for the sole DC; cascade text kept. |

## Open items (need a decision, not built)
| ID | Item | Proposal |
| --- | --- | --- |
| G11 | ITMS particulars (address, PIN, grade, code) cannot be corrected after approval. | A DC-decided "temple particulars" change with before/after in the audit. |
| G12 | No registration acknowledgement certificate, only the officer handoff. | Printable acknowledgement once the department approves the wording. |
| G13 | Temple identity (several deities and shrines, names in other languages, logo, versioned publishing with Ministry approval) exists but was not published in Phase 1. | Phase 1b scenario: EO drafts, DC publishes; the logo needs object storage. |
| G10 | Receipt-image object storage is still unconfigured. | Resolve before Fund Collection or any image attachment (unchanged). |
| Dept | Who appoints an EO and how the Muzrai grade maps to approval limits are statutory points the department must confirm. See `research-and-capabilities.md`. | |

Not production policy: the one-officer rule (ML-1) is an owner decision awaiting the department; all names, codes, orders and contacts are synthetic.

## Model log
| Activity | Model | Note |
| --- | --- | --- |
| Research, gap analysis | Sonnet 5.5 | plan said Fable where available; not available to this thread |
| Implementation of fixes | Sonnet 5.5 | plan said Opus; project default is Sonnet |
| Browser journeys, regression | Sonnet 5.5 | as planned |
