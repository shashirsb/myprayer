# Bank reconciliation across modules (SH-01, Batch 11)

One page per temple, `/temple/bank-reconciliation`, matches a bank statement against every bank movement the temple's modules have posted.
Synthetic statements only; no live bank feed.

## What it reads (BK-3)
Posted bank lines from the module journals listed in BK-3: hospitality (`journal`), amenities (`amenityJournal`), estate (`estateJournal`),
institutional extensions (`instJournal`), procurement and maintenance payments (`procJournal`), heritage claims (`heritageJournal`).
A bank line is one on a bank account code (`1110-DEMO`, the hospitality bank account, or an approved account map's bank code).
A reversal and the entry it reverses are shown as a reversed pair and are not expected on the statement.
Not read yet: the ticketing settlement ledger and the fund-collection ledger (they keep their own reconciliations).

## Import and matching
- `POST /v1/bank/statements` (finance.reconcile): CSV lines `date,CR|DR,amount,reference,bank txn id,narration`. Each statement has a
  number, a request key (replay safe) and a bank reference (imported once).
- Each line gets a transaction key (`txn:<bank id>` or a fingerprint). A repeated bank transaction is recorded as `duplicate` and never matched.
- Matching: reference and amount → `matched`; reference only → `amount_mismatch`; one movement with the same amount within BK-1's date
  window → `suggested`; else `unmatched`. A movement can be claimed by one line only (unique index on the claim).
- `POST /v1/bank/rematch` tries open lines again against movements posted since (late settlements, payouts).

## Review (BK-2)
`POST /v1/bank/lines/review`: confirm, reject, match to a chosen movement, or exclude (with a reason). The reviewer must be a different person
from the importer (finance.reconcile or adjustment.approve). Movements not on any statement after BK-2's days are listed as missing in bank.

## Rules (provisional, awaiting the department)
| Rule | Proposed value | Approver |
|---|---|---|
| BK-1 matching | exact amount (tolerance 0), suggest by amount and date, window 2 days | Finance (department) |
| BK-2 review | independent reviewer; missing after 3 days | Finance (department) |
| BK-3 journals | the six journals above | Finance (department) |

In production the actions refuse with `bank_rules_pending` until the BK rules are approved. Evidence records counts, keys and statuses only, never narration.

## Tests
`test/bank-settlement.test.ts`, `dev/mongo-batch11-check.ts` (checks 1-3, 5), `dev/browser/batch11-ui.mjs` check 1.
