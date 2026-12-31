# Phase 10 implementation plan
Model plan (Shashi): Fable research, Sonnet build and browser test; substitutions recorded in REPORT.md. One branch `red-team/phase10-cleanliness-and-sanitation` from 81c4afe8, one PR, no deploy. Merge after Phase 9 and a combined clean replay of Phases 1-10, and only on ChatGPT acceptance.

Order (each step: unit tests, then browser journeys on the Phase 10 stack):
1. Stack: own copy of scripts and guard on ports 27417/8523/8531/8532 (+S3 8733); golden snapshot restore (Phase 8 handover) and the two new employees.
2. Survey journeys J01-J08 against what exists; record defects in DEFECT-REGISTER.md before fixing.
3. Role separation (cleaning attendant, sanitation supervisor) and its tests.
4. Public devotee report path (migration: new collection `sanitationComplaints`, new indexes).
5. Attendance, shift roster, handover (new collections).
6. Consumables and PPE through the Phase 7 ledger.
7. Waste-stream record.
8. Reports (EN/KN PDF, CSV) and EO/DC dashboards.
9. Concurrency, outage, two-temple, authority journeys; fix.
10. REPORT, TRACEABILITY, RELIABILITY-REGISTER, DEPARTMENTAL-DECISIONS (DD-300..), replay.sh; wait for Phase 9 merge; rebase; combined clean replay; send to ChatGPT.

Deferred: payroll and wage compliance, Accounting posting, live SMS/payment, festival surge beyond a reference, water-quality/pest records (unless ChatGPT requests), device provisioning.
