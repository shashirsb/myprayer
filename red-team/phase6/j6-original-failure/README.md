# Phase 3 journey 6: why it failed, and what was wrong

The failed run is kept in `journey6-failed-run.log` (11 of 18 passed, tile showed ₹5,350.00, test expected ₹5,500.00).

Reconciliation against the recorded sales (MongoDB `ticketing_orders`, `ticketing_refunds`, `ticketing_tickets`, temple kar-tm999001):

| Source | Value |
|---|---|
| Paid or refunded orders | 4 (₹100 + ₹250 + ₹250 + ₹5,000 = ₹5,600.00 collected) |
| Refunds | 1 (₹250.00, "Devotee fell ill before the visit") |
| Tickets | 14 (12 seva, 2 darshan) |
| Net | ₹5,600.00 − ₹250.00 = ₹5,350.00 |

The report, the register page, the overview tile and the PDF all showed exactly these figures. The report was right. The test was wrong in three ways:
the expected figures (17 tickets, ₹5,750.00 collected, ₹5,500.00 net) were typed in from an older run that included online sales from journey 5b, which no longer run before journey 6 in the replay;
the totals pattern looked for the heading "refunded" while the page says "refunded or returned";
the online-sales check required the word "online" even when no online sale was recorded.

Fix: journey 6 now reads the recorded sales from the database and derives every expected total, ticket count and the seva/darshan split from them. Result: 18 of 18. The application was not changed.
