# Refund policy defaults: carried forward for local acceptance, for production policy review

Owner instruction (2026-12-04): carry the refund defaults from commit 34f4db2 forward for local acceptance and document them for production policy review. None of these is a confirmed production policy. Each is enforced in code and covered by tests so that a change is a deliberate, reviewable edit.

| # | Default in 34f4db2 (unchanged) | Where enforced | Question for production review |
|---|---|---|---|
| 1 | Full refunds only; a refund covers the whole order | `src/refunds.ts` request | Allow per-ticket partial refunds? The ledger and refund records carry amounts, so this is an additive change. |
| 2 | No refund once any ticket of the order was admitted (request and approval refuse `ticket_already_admitted`) | `src/refunds.ts` request and decide; race with admission on the same conditional writes | Refund un-admitted tickets of a partly admitted order? Any exception route (e.g. temple closure)? |
| 3 | No refund window; requests allowed after the slot starts unless a ticket was admitted | `src/refunds.ts` | Set a cut-off (e.g. before slot start) or a sliding scale? |
| 4 | Places return to sale on refund | refund approval transaction | Keep, or hold refunded places back for walk-ins? |
| 5 | A refund counts on the IST day it is paid out, against the original order's counter, cashier, shift and service | `src/settlement.ts` | Confirm with accounts: payout day vs request day; original counter vs refunding counter. |
| 6 | Shift = the assignment's `shift`; otherwise morning before 12:00 IST, evening from 12:00 | `src/settlement.ts` `shiftOf` | Real shift timings per temple? |
| 7 | Business day = IST calendar day 00:00–24:00 | `src/settlement.ts` `istDay` | Does any temple close its day at another hour? |
| 8 | Refunds continue during ticketing suspension, with the same controls | `src/refunds.ts` | Confirm alongside the owner's 2026-12-04 decision for printing during suspension. |
| 9 | No fees or charges deducted | `src/refunds.ts` | Any cancellation fee or gateway charge retained? |
| 10 | Approver: an independent `refund.approve` holder of the same temple with an authority instrument covering the amount (synthetic limit 5,000,000 minor units) | `roleDecision` authority checks | Real approving roles and monetary limits per temple and department (authority rules are illustrative). |

Evidence for each default is in the refund tests (`test/refunds.test.ts`), the journey test and the replica-set checks. The lineage trace shows refused refunds (for example `refund.request` denied `ticket_already_admitted`) with their policy reason.
