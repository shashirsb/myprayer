# Phase 9 policy questions (proposed pilot answers) and browser plan

All answers are **provisional pilot decisions** (synthetic), to be recorded in red-team/DEPARTMENTAL-DECISIONS.md as DD-130 to DD-199 (Phase 10 uses DD-200 and up). None is confirmed Karnataka department policy.

| # | Question | Proposed pilot answer |
|---|---|---|
| 1 | Asset registration approval | Custodian records, independent verifier (Asset Verification Officer) checks, EO authorises. Existing JH-1 gives a two-person intake; EO authorisation added for permanent register entry. |
| 2 | Valuation approval | Valuer records with basis; verifier confirms; EO authorises when change exceeds the JH-2 percentage or always (configurable). |
| 3 | Revaluation frequency | Configurable months (default 36, not a statutory figure); overdue shown, never forced. |
| 4 | Jewellery issue | Only against a scheduled Phase 8 ritual occurrence; request names priest, purpose, due back; authorised by EO or delegate-free authoriser; acknowledged by the priest. |
| 5 | Return verification | Custodian receives and records weight and condition; verifier must differ from the person who handed it back; weight outside tolerance or worse condition opens a discrepancy and blocks availability. |
| 6 | Custody transfer | Originator requests, recipient accepts; originator stays accountable until accept; decline keeps custody; temporary custody has an end date and auto-reverts to a visible "overdue custody" exception, never silently. |
| 7 | Inspection schedule | Configurable per temple and per category (default 90 days from JH-5); no statutory interval claimed (Kerala annual rule noted only as a reference). |
| 8 | Serious discrepancies | EO sees at once; DC escalation after a configurable period or above a value threshold; inspection cannot close with unresolved discrepancies. |
| 9 | Insurance | Optional per asset or group; uninsured and partly insured listed; no provider integration. |
| 10 | External restoration | EO authorises; a configurable value above which DC authorises; Procurement order linked by reference only; item held as "in restoration" with named external custodian; before and after condition recorded; independent verification on receipt. |
| 11 | Asset disposal, sale, melting | **Disabled** until a departmental order is recorded through the Ministry pilot-rule path; the existing disposal request is hidden or refused otherwise. |
| 12 | Photography | Per-asset "photography restricted" flag; restricted items accept evidence documents but no photograph; viewing photographs needs asset read permission. |
| 13 | Delegation | Registration, valuation approval, issue authorisation, write-off, disposal and restoration authorisation are non-delegable; low-risk reads may be delegated. |
| 14 | Accounting integration | Estimated values are memo only, never revenue or journal lines; restoration cost stays in Procurement; the asset keeps references. |
| 15 | Ministry visibility | DC sees only own district; counts and values by default, descriptions and photographs restricted (existing JH-9). |
| 16 (added) | Reporting window for loss or damage | Within configurable hours (default 24, JH-8); late report still accepted and flagged. |
| 17 (added) | Evidence retention | Evidence and history are never deleted; archive keeps hash-sealed bundle (existing JH-13). |
| 18 (added) | Identifier rule | Register number issued once per temple, never reused, including after write-off or disposal. |

## Browser plan
Stack: isolated red-team stack with ports Mongo 27317, ClickHouse 8423, server 8431, TLS front 8432, own object storage and own state dir red-team/.local-phase9; golden = replay of Phases 0-8 on a Phase 8 snapshot (eleven accounts). Phase 10 uses 27417 / 8523 / 8531 / 8532 and its own copy.
Order: J01 activation, J02 roles and first sign-in, J03-J05 registration and Fund Collection transfers (first demonstrate current behaviour, record gaps in DEFECT-REGISTER.md), J06-J08 valuation and custody, J09-J12 ritual issue/return/concurrency, J13-J15 inspection, incidents, restoration, J16-J20 insurance, suspension, evidence, approval limits, EO replacement, J21 two temples, J22 first-time users en+kn, J23 all reports with PDF/CSV and visual check, J24 outages, J25 regression and one uninterrupted final replay.
Reliability (ChatGPT section 10): dates generated in IST at run time, guarded test clock only for expiry and overdue tests, no production bypass, no auto retry of business failures, readiness checks after every restart, restartable scripts with logs, no single wait above 60 minutes.
Models: Fable preferred for research (substituted by Sonnet per Shashi's standing rule), Sonnet for build and browser tests.
Not built before ChatGPT replies: any new feature. Allowed meanwhile: stack setup, demonstrating existing behaviour.
