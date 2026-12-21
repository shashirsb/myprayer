# Reports & Analytics

Every money transaction of every module of a temple in one place, for a start and end date (IST days). Asked for by Shashi on 2026-12-15.

Screens (redesign, December 2026): `/temple/reports` is **Reports today** (the day in numbers, per-module lines, downloads); `/temple/reports/register`, `/tickets` (Seva and darshan apart), `/transactions` and `/payments` (money out) are full pages that run the same reports; the old addresses with a query still work. `/ministry/reports` lists the temples in the officer's area; `?temple=` opens one temple's summary. Code: `server/src/reports.ts` (sources, rules, CSV),
`server/src/reports-pages.ts` (screen and downloads), `server/src/reports-pdf.ts` (dependency-free PDF writer), `server/assets/staff/reports.js`.

## Two reports

1. **Every transaction**: choose a module, then one or more of its transaction types. Each receipt is one line: date and time, type, item,
   receipt number, first and last ticket number, quantity, amount, net, payment mode, counter, recorded by, status.
   Each line opens in the right drawer (click anywhere on the row): every field of the transaction, the fund and party where there is one, and a
   link to the source record or module page. **Print (A4)** in the drawer prints that one transaction on A4 paper (Save as PDF also works) for
   every type except seva and darshan, which keep their ticket printing.
2. **Collection summary** (Karnataka register format): one line per transaction type and item with the first and last ticket or receipt
   number of the period, number of transactions, tickets or items, collected, refunded and net; a subtotal per type and a module total
   (and an all-modules total).

Both download as a print-ready A4 landscape PDF (with signature lines for the preparer, accountant and Executive Officer) and as CSV.

## Modules and transaction types

| Module | Types | Source |
|---|---|---|
| E-tickets | Seva, Darshan (item = offering) | ticket receipts; ticket serials from the receipt's ticket range; payment mode from the settlement ledger |
| Donations and hundi | Donation receipts (item = fund), Hundi collection (item = box) | fund donations (business day), hundi openings with a count (effective total after adjustments) |
| Accommodation | Room bookings, Caution deposits | bookings (business day), room deposits |
| Prasada and meals | Prasada coupons, Meal coupons | coupons (business day) |
| Pilgrim amenities | Footwear, cloak room, phone deposits, bathing, rest hall, parking, tonsure, vehicle services | amenity deposits, visits, appointments, service bookings (fees) |
| Property and leases | Rent receipts (item = lease) | rent receipts (received on) |
| Festival control | Festival counter sales | festival sales (day) |
| Temple institutions | Hall (mantapa) payments, Goshala sponsorships | programme payments (advance, balance, refund), sponsorships |

### Money out

Chosen as "All money out" or one of the money-out modules; a report never mixes money in and money out. Bills and payouts are dated by
the day they were paid; unpaid or approved-but-unpaid bills are left out. Columns read Bill amount, Deductions (TDS, retention kept back)
and Paid.

| Module | Types | Source |
|---|---|---|
| Procurement: supplier payments | Supplier invoices paid (payee = vendor) | procurement invoices with status paid |
| Works and maintenance: contractor payments | Works bills paid, Maintenance bills paid | works bills (GST added, payable after TDS and retention), maintenance bills |
| Cleanliness: contractor payments | Cleaning invoices paid | sanitation invoices paid |
| Temple institutions: scholarship payouts | Scholarship payouts (item = scheme) | disbursements of scholarship applications |

Regular staff pay is paid by the government and is not reported here.

Rules: net = collected less refunds. Cancelled and voided transactions are counted (shown with their status) but a voided receipt collects
nothing; a cancelled booking keeps what was not refunded. Awaiting-payment and expired bookings or coupons are left out. Pending hundi
counts and booked-but-not-done appointments show as Pending.

## Access

- Temple: Executive Officer and appointed administrator (`temple.operations.read`), accountant (`finance.reconcile`), finance approver
  (`adjustment.approve`, read rule). Audit powers are case-bound and do not open this screen.
- Ministry (`oversight.state.read`, `oversight.jurisdiction.read`, `finance.oversight.read`): collection summary of a temple in their
  state or district only; never individual transactions.
- The module only reads: no Ministry activation, never gated by a module's state. Each read is evidenced with counts and totals only.

## Limits

- At most 366 days per report and 50,000 records per source; beyond that the report says it is incomplete.
- The PDF uses the standard Helvetica font: Kannada text prints as "?", and the registry code prefix is left off numbers (printed once in
  the header). Embedding a Kannada font is a follow-up.


## Added by the redesign (gap hunt)

- **Deity home visits** (money in): fee on the day it was paid, an approved refund on a cancelled visit nets against it; unpaid visits left out.
- **E-ticket refunds paid back** (money out, `refunds-paid`): from the ticket ledger, on the day they were paid back. The collection reports already take the refund off the original sale, so the two are two views of one refund, never added together.
- Not reported, decision for Shashi: tender earnest money and security deposits (held, not income); Kannada text in the PDF (needs a font file).
