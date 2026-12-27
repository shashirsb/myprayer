# Red Team Phase 6: Food and Prasada, final report (round 2)

Branch `red-team/phase6-food-and-prasada` from b456e48. One draft PR (103), no deploy. Merge only on ChatGPT's acceptance and green CI.

## Result in numbers
- 21 browser journeys plus the exhaustion test: 485 checks (J1 to J20 and exhaustion 457, J21 28), all passing; J1 to J20 and exhaustion on one clean replay from an empty environment (`replay.sh`), J21 on a freshly set-up disposable temple. See TEST-MATRIX.md.
- All 19 food reports open, download as CSV and print to A4 PDF in English and Kannada (38 PDFs in `pdf19/`); eight of them reconcile to MongoDB records and the 19 are checked individually for structure.
- Full suite and `tsc`: see REGRESSION.md.
- 18 defects found and fixed (DEFECT-REGISTER.md). Round 2 found nine, among them free-only orders that could not be submitted, a refund report that missed reversed payments, and a clean-replay fault where a journey restarted the server with cascade approvals on.

## What round 2 added (ChatGPT's twelve items)
1. **Price route** (DD-75): administrator asks, Executive Officer reviews, District Commissioner approves with an approval reference; the temple's route is chosen by the District Commissioner; both routes tested.
2. **Sponsored Annadanam** linked to a Fund Collection receipt (DD-76); **seva-linked and complimentary** items (DD-77).
3. **Kitchen receipt** with source reference, a second person's count, ingredient trace, unused and waste (DD-78).
4. J2 and J9 pass on a clean replay (33/33, 12/12).
5. Browser races (J14), quality, lab and hold (J15).
6. Financial evidence: 64-bit coupon counter with refusal at the end and no wrap on real MongoDB; reprint adds no revenue; public check page; payment reversal after settlement (DD-79); reports reconcile.
7. Outages and restarts (J17), server killed during a reversal and a serve.
8. Governance: one employee at two disposable temples (J18); delegation, cap, taken back, expiry, worker suspension and Executive Officer replacement with food asks waiting (J21).
9. First-time walkthrough of every role and a devotee in English and Kannada (J19); the counter catalogue searches and pages beyond 24 items (DD-80).
10. Operational regression of Phases 3 to 5 (REGRESSION.md).

## What is NOT done, stated plainly
- **Storage outage:** not applicable to food (no uploads). **Payment provider outage:** the practice payment of Journey 5 was used; late callbacks, wrong amounts and provider downtime were not separately re-tested for food (Phase 5 proved the shared machinery).
- **Races not separately run:** an online purchase against a counter purchase for the last portion, two devotees for the last package online, an expired hold with a late payment.
- **Delegation of other food powers:** J21 hands over the price-approval power. Handing over the powers to reprint a coupon, reverse a payment or give a complimentary item is not separately tested; they are Executive Officer only and are refused for any other job (J7, J16).
- **First-time walkthrough** is structural checks and screenshots; no real new user was observed.
- **PDFs** were checked by text layer (temple name, code, Kannada letters, not blank) and a sample of screenshots; not every page of 38 PDFs was reviewed by eye.
- **Accounting postings** and **Stores** links stay off by design (DD-74).
- The tariff route is a synthetic pilot rule, not department policy. All policies DD-65 to DD-80 are provisional.

## Models
Fable for research, Sonnet for building and testing, as Shashi directed.
