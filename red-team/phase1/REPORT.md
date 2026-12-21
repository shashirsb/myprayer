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

## Second round (ChatGPT: "not yet accepted for merge"): what was added in this same PR
| Capability | What was built | Where |
| --- | --- | --- |
| G11 Temple particulars amendment | New change kind. The EO asks with a reason (or the DC starts a correction himself); the DC sees current and proposed side by side and approves, rejects or returns it for correction; approved values are applied and the previous values are kept as numbered versions (who asked, who approved, why). Field rules: name (English and Kannada), address, taluk, village, PIN, landline, Muzrai grade and darshan hours are EO-proposed and DC-approved; the ITMS code is a controlled correction (format, duplicate check against every temple, the old code kept as a superseded external ID so history stays traceable). The internal temple ID, registry code and Temple ID are never amendable (400 `immutable_field`). One pending change per temple (conflicting requests get 409); an approval after the record moved is refused as stale (version check). Sole-DC rule kept: his own correction still needs the explicit, audited Approve step. Cascade mode unchanged. | `src/registry.ts`, `registry-mongo.ts`, `dev/registry.ts`, `src/temple-profile-view.ts`, pages `/temple/profile` and `/ministry/registry/profile/<temple>` |
| G12 Documents | Two A4 PDFs: Temple registration acknowledgement and Executive Officer appointment record, with the My Temple mark, header and footer on every page, English and Kannada name (embedded Noto Sans Kannada, OFL, properly shaped), a verification reference (SHA-256 of the facts: a changed record gives a new reference), and the wording "not a statutory certificate". Each download is audited with its reference. | `src/temple-documents.ts`, `GET /v1/registry/documents/...`; new dependency `pdfkit` 0.17.2 (MIT) |
| G13 Identity and logo | The identity form is now structured (English and Kannada fields, campus, up to 8 shrines) instead of a JSON box. Both deities and two shrines were drafted by the EO, submitted, and published by the DC (the EO cannot publish her own). Logo upload, replacement (earlier logos kept and reachable) and invalid-file refusal; the Ministry and the EO see the same image. | `src/module-catalogue-pages.ts`, `extra-http.ts`, `temple-identity.ts`; original logos in `phase1/logo/` |
| G10 Object storage | Local private S3-compatible store (SeaweedFS, loopback 8333) started, stopped and reset with the stack; data persists across restarts; the stack refuses any endpoint but this one. `s3-check.mjs` proves write, read-back, anonymous refusal and survival across a restart. Note: the temple logo itself is stored in the database, so the store serves receipts, guest documents, heritage evidence and media. | `red-team/start.sh`, `stop.sh`, `reset.sh`, `dev/red-team/stack.ts` |

## Evidence (final code, run from a clean reset)
| Check | Result |
| --- | --- |
| Journey A (`phase1/journey.mjs`: 17 business steps, 9 negative scenarios) | 26 of 26 pass (`journey-report.json`) |
| Journey B (`phase1/journey2.mjs`: documents B01-B06, amendment A01-A16, identity I01-I06, logo L01-L05, object store S1, final counts and errors) | 36 of 36 pass (`journey2-report.json`); 40+ screenshots in `shots/`, PDFs in `docs/`, all viewed by eye |
| Acceptance counts after both journeys (`verify-clean.mjs --phase1`) | temples 1, DC 1, EO 1, administrators and workers 0, modules enabled 0, no pending change |
| Restart (`restart-check snapshot`, `stop.sh`, `start.sh`, `compare`) | unchanged: 2 accounts, 1 temple, 1205 evidence events before and after; `after-restart.mjs` 10 of 10 (both sign in again; amended record, two previous versions, logo, PDF download and published identity all survive; the S3 canary object survives) |
| Phase 0 browser regression | 10 of 10, no console or network errors |
| Server suite (`npm test`, cascade mode) | 1100 of 1100 pass, `tsc` clean (new: `test/temple-amendment.test.ts`, 4 tests incl. duplicate ITMS and unauthorised attempts) |

Scenarios requested: successful amendment (A10), rejected leaves profile unchanged (A07), returned (A08), withdrawn (A09), invalid PIN (A01), invalid ITMS format, Kannada rule, no-change, landline, hours (A02), duplicate ITMS (unit test `ITMS code is a controlled correction`, because a second temple must not exist in the golden state), conflicting amendments (A04), unauthorised and self-approval (A05, A15, unit tests), immutable identifiers (A13), DC-initiated correction with separate approval (A14), both deities and shrines published (I03-I06), logo upload, replacement, invalid files (L01-L04), previous versions accessible (A11, L03), both documents (B03-B05), identity consistent in Ministry and EO workspaces (L01-L02), restart preserves original and amended records (RS6-RS10), EO permissions unaffected (A16).

Negative scenarios of Phase 1: N01 to N09 as before (journey A).

## Defects found and fixed in this PR
| ID | Severity | Finding | Fix |
| --- | --- | --- | --- |
| RT1-D1 | High (environment) | The Red Team MongoDB was standalone but the product writes in transactions: the first Onboard failed with 503. | One-member replica set `rs0`, initiated idempotently by `start.sh`. |
| RT1-D2 | Medium | For the sole DC the onboarding page said he cannot approve his own request and named a non-existent approver. | Sole-officer wording; the explicit Approve/Reject step kept; cascade wording unchanged. |
| RT1-D3 | Medium | The EO's mobile and e-mail could not be recorded. | Optional validated fields on the add-officer form. |
| RT1-D4 | Low | The EO showed initials, not an avatar. | Fictional avatar; synthetic persona art picked up in isolated development only. |
| RT1-D5 | Medium | False "Could not load counts" banner on the EO's first page. | Not-set-up refusals are nothing to count; module 15 wired in the local stack. |
| RT1-D6 | Medium | A new EO got no first-day explanation. | First-day panel (now also links to Temple details and the documents). |
| RT1-D7 | Low | Officer handoff text named a registry operator and a different approver. | Accurate text for the sole DC. |
| RT1-D8 | Medium | The temple identity form was a JSON text box (a person must type code to publish deities and shrines). | Structured English/Kannada form with campus and shrine rows. |
| RT1-D9 | Medium | Replacing the temple logo destroyed the earlier image. | Up to five earlier logos kept and reachable; new `logoOf` route lets the Ministry see the same image. |
| RT1-D10 | High (found in browser) | Approving an amendment returned 503 on MongoDB (a replace tried to change the immutable `_id`), while the in-memory test store passed. | `_id` kept out of the replacement; the browser run on real MongoDB is what caught it. |
| RT1-D11 | Low | The stack's pid file for the object store pointed at a wrapper, so `stop.sh` could not stop it. | `cd` and `nohup` are separate steps; pid is the real process. |
| RT1-D12 | Low | A waiting amendment was in a hidden tab behind "Current details" for the DC. | A waiting request opens first. |

## Open items (need a decision, not built)
| ID | Item | Proposal |
| --- | --- | --- |
| Dept-1 | Who appoints an EO (the Act's Commissioner) versus the District Commissioner doing it in this build; Muzrai grade to approval limits; the wording of any acknowledgement or order. | Department to confirm. The documents say they are not statutory certificates. See `research-and-capabilities.md`. |
| Dept-2 | Field governance table (which fields need whom) is rule RG-3, provisional: every amendment is the DC's decision. | Department to confirm per field. |
| Dev-1 | Physical printing of the documents is out of scope; the public verification page for the reference (a way for a third party to check a printout) is not built. | Decide if wanted. |
| Dev-2 | The temple identity page is still at the bottom of the Modules page (linked from Temple details). | Move to its own page if UX review wants it. |
| Dev-3 | ITMS correction path is tested in unit tests, not in the browser golden journey (it would change the golden identifier). | Optional second temple in a later phase. |

Not production policy: the one-officer rule (ML-1) is an owner decision awaiting the department; all names, codes, orders and contacts are synthetic.

## Model log
| Activity | Model | Note |
| --- | --- | --- |
| Research, gap analysis | Sonnet 5.5 | plan said Fable where available; not available to this thread |
| Implementation of fixes and the second-round features | Sonnet 5.5 | plan said Opus; project default is Sonnet |
| Browser journeys, regression, PDF and screen review | Sonnet 5.5 | as planned |
