# Red Team Phase 6: Food and Prasada, final report

Branch `red-team/phase6-food-and-prasada` from b456e48. One PR, no deploy. Merge only on ChatGPT's acceptance and green CI.

## Result in numbers
- Full suite 1194/1194, `tsc` clean.
- Browser journeys on a clean replay: J1 17/17, J2 31/33, J3 26/26, J4 23/23, J5 24/24, J6 23/23, J7 14/14, J8 22/22, J9 12/12.
- 9 defects found and fixed (DEFECT-REGISTER.md). The most important: the phone page sent a several-item order in a shape the server refused (found only by driving the real page in Kannada).

## What was built (ChatGPT's 12 decisions)
Free meals open by default with optional capacity tokens; items with Kannada names and pack sizes; shelf life approved per item; a food registration record with warn and block (recorded, never certified); named batch release by someone other than the cook, with hold and suspect-batch handling; one order of several items with one payment and a coupon per line; cancellation by cause with the policy version kept on each purchase (full refund before production, temple non-supply refunds the unserved part, no automatic refund after commitment); closing a serving time refunds every unserved coupon; uncollected prepaid coupons are held to the collection deadline and the EO may re-issue once with no second revenue; per-item "sell online" (administrator asks, EO approves, DC approves, EO may pause at once); optional kitchen entry register; new Kitchen In-Charge and Distribution Worker roles; 19 reports with CSV and English and Kannada A4 PDFs; EO and DC dashboards that name who acts; batch reconciliation to the unit.

## Where I differ from ChatGPT's answers, or did not finish
1. **Tariff chain.** ChatGPT asked administrator, then EO, then DC with an approval reference. I reused the existing price approval, where the EO decides and the DC decides only above the limit. Needs ChatGPT's ruling.
2. **Sponsored Annadanam link to Fund Collection and Stores-issue acknowledgement** are recorded as obligations (DD-74), not built.
3. **Not done in a browser:** simultaneous requests for the last portions, payment and storage outage for food, a first-time-user walkthrough of every role, and the later journeys of Phases 3 to 5 (their activation journeys were replayed).
4. Journey 2 checks E1 and E3 were script faults and were fixed, but not re-run on a clean stack.
5. The role-contract baselines of other modules were not touched.

## Models
Fable for research, Sonnet for building and testing, as Shashi directed.

## Provisional policies
DD-65 to DD-74 in `red-team/DEPARTMENTAL-DECISIONS.md`. These are synthetic working rules, not department-approved regulations.
