# Red Team Phase 6: Food and Prasada, final report (round 3)

Branch `red-team/phase6-food-and-prasada` from b456e48. One draft PR (103), no deploy. Merge only on ChatGPT's acceptance and green CI.

## Result in numbers
- 25 browser journeys plus the exhaustion test. Round 3 results: J20 81/81, J21 32/32, J22 19/19, J23 18/18, J24 16/16, J25 11/11, J18 14/14; Phase 3 journey 6 18/18. Earlier journeys J1 to J19 pass as in round 2 (TEST-MATRIX.md).
- Full server suite 1198/1198 on the final code; `tsc --noEmit` clean (REGRESSION.md).
- All 19 food reports: each one reconciled to the stored records by its own check (J20 R1 to R19), the CSV equals the screen for all 19 (R20), role access checked for all 19 (R21, R22, `pdf19/access-grid.json`), every Kannada column head is in Kannada (R23). All 38 PDFs were rendered to images and looked at in sheets of four pages; what that found is in DEFECT-REGISTER.md.
- 25 defects found and fixed in total (DEFECT-REGISTER.md); round 3 found seven more.

## What round 3 added (ChatGPT's verdict of 27 December)
- **A. Races (J22):** counter against online for the last portion, two online devotees for the last package, an expired hold followed by a late payment (goes to a refund-payable account, never to income), a batch put on hold while it was being served. No oversell, no duplicate coupon.
- **B. Payment provider outage (J22):** through the real prasada checkout: pending, failed, retry with a new key, late confirmation, repeated messages, wrong amount, a basket of several items; no duplicate revenue and no duplicate stock movement.
- **C. Two temples with Food open (J23):** both disposable temples open, one employee with food jobs at both, separate items, batches, stock and orders, switching, reports for all 19 kinds at each temple, queues, forged temple ids refused (409), not redirected. This found that a forged temple on item creation was silently ignored; now refused (DD-83).
- **D. Coupon reprint, payment reversal, complimentary (J21 N27 to N30):** an acting (delegated) seat is refused with 403 and the coupon is untouched; the Executive Officer's own seat succeeds (DD-82). The refusal reason seen is `permission_denied` from the permission layer; the guard in `prasada.ts` is the second line.
- **E. Paper behind a food registration (J24, DD-81):** attach a photo or PDF, upload through the browser, invalid file refused, other temple refused, object store stopped (upload refused with a clear message), restarted (retry succeeds, one copy), verification refused without paper. This found that the real object store rejected the key shape (every upload was a 503); fixed.
- **Phase 3 journey 6:** the report was right. The test had stale totals (17 tickets, ₹5,500). Expected values are now derived from MongoDB: 4 sales, 14 tickets, ₹5,600 collected, ₹250 refunded, net ₹5,350. Original failure kept in `j6-original-failure/`.
- **Golden and documents:** J25 leaves the golden temple on the Administrator, Executive Officer, District Commissioner price route with Kitchen In-Charge and Distribution Worker, earlier modules open; disposable temples discarded. TRACEABILITY.md rewritten.
- **Looking at PDFs** found: untranslated Kannada column heads and values, totals repeated on every page, footer text glued together, Kannada or bracketed reasons replaced by "[redacted]" (DD-84). All fixed and the PDFs regenerated.

## What is NOT done, stated plainly
- The final order of runs was not one uninterrupted replay: fixes were re-run on the same stack (J24, J18, J23, J20, J25). The long replay was done earlier on the code before these fixes; the changes since are covered by the full suite and the re-runs above.
- Live payment-provider and SMS certification, physical printing and real face recognition are outside this phase.
- **First-time walkthrough** is structural checks and screenshots; no real new user was observed.
- **Accounting postings** and **Stores** links stay off by design (DD-74); Stores integration is Phase 7.
- The tariff route and all policies DD-65 to DD-84 are synthetic pilot rules, not department policy.

## Models
Fable for research, Sonnet for building and testing, as Shashi directed.
