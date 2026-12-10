# Procurement, e-procurement, works tax and contractor bills (pre-GCP Batch 4)

Scope IDs: M07-01, M07-03, M16-01, M16-02, M16-03, M08-03, M12-02. Local and synthetic only: payouts, the e-procurement portal and e-sign are
simulators; tax rates and journal codes are demo defaults; nothing here is production policy.

## Gates

- **procurement** module (new key): two Ministry people activate it per temple. Budgets, indents, quotations, orders, invoices, payments and onboarding
  need it. When it is active, works bills carry tax and post to the journal (M16-02) and sanitation engagements need onboarding (M12-02).
  Without it those modules behave exactly as before.
- **maintenance** module (new key): the separate gate for maintenance contractor bills (M08-03).
- In production both modules refuse activation, and every procurement write refuses with `procurement_rules_pending`, until the department has
  decided every rule PX-1 to PX-13 (pilot-rules family PX: propose, review, decide).

## Flows

| Flow | Service | Routes | Screen |
|---|---|---|---|
| Budget heads, multi-line indents, quotations, priced orders (quotes, awarded tender or rate contract), approval within the authority instrument, budget hard stop | `src/procurement.ts` | `/v1/procurement/{budgets,indents,quotes,orders}` (+`/decide`) | `/temple/procurement` (budgets, indents drawers) |
| Receipt (stores path for ingredients; sanitation store for consumables), three-way matched invoice, exceptions, independent approval, simulated payment, journal | `src/procurement.ts` | `/v1/stores/receipts`, `/v1/procurement/consumables/receive`, `/v1/procurement/invoices{,/decide,/release}` | invoices drawer, order lineage drawer |
| Two envelopes, vendor-side sealed bids, financial opening (qualified only), reverse auction, rate contracts, concessions | `src/tenders-market.ts` | `/v1/tenders/{envelopes,bids/submit,open-financial,auction/*,rate-contracts*,concessions*}` | `/temple/tender-market` |
| Clarifications (published without the asker, also on the public notice), award challenges (standstill, independent decider; upheld cancels), EMD release/forfeit, performance security covering the DLP, retender, defects | `src/tenders-controls.ts`, hooks in `src/works.ts` | `/v1/tenders/{clarifications*,challenges*,securities/*,retender}`, `/v1/works/defects*` | `/temple/tender-market/tender/:id` |
| Works bill GST/TDS and postings | `src/works.ts` (procurement link) | existing `/v1/works/bills*` | existing contract pages |
| Maintenance contractor bills, verification, approval, simulated payout, warranty rework hold | `src/maintenance-bills.ts` | `/v1/maintenance/{bills,bills/verify,bills/decide,bills/release,reworks,reworks/rectify,reworks/accept}` | `/temple/procurement/maintenance` |
| Contractor onboarding gate for sanitation engagements; sanitation invoice and payout postings | `src/procurement.ts`, hooks in `src/sanitation-contracts.ts` | `/v1/procurement/onboarding{,/decide}` | onboarding drawer |

Journal: `procJournal` (Mongo `procurement_journal`), balanced entries unique per temple and source key, shown read-only on the accounts page.
Codes end in `-DEMO` (FX-1 pending).

## Separation of duties (server-enforced)

Indent raiser ≠ approver; order preparer ≠ approver; invoice recorder ≠ approver (finance); release by the accountant only; challenge decided by a
procurement sanctioner bound to the tender who neither drafted, sanctioned nor signed the award; defect reporter ≠ verifier; maintenance bill
submitter (the contractor's own staff, bound to the work) ≠ verifier (supervisor) ≠ approver (finance); rework raiser ≠ acceptor (certifier);
onboarding recorder ≠ approver.

## Checks

- Tests: `test/procurement*.test.ts`, `test/tenders-market.test.ts`, `test/tenders-eproc.test.ts`, `test/works-tax.test.ts`,
  `test/maintenance-bills.test.ts`, `test/sanitation-procurement.test.ts`.
- Mongo: `dev/mongo-procurement-check.ts` (8.0 and 7.0).
- Chrome: `dev/browser/procurement-ui.mjs` (own demo on port 8095).

## Decisions the department must make (PX-1 to PX-13)

Values, approvers and applicability (KTPP Act and Rules, GFR) for: indent lines and budget hard stop; budget approval; quotation thresholds; PO
approval; match tolerances; payment approval; GST/TDS treatment (tax adviser); journal posting and chart (FX-1); vendor-side bidding and auction
steps; rate contract and concession terms; clarification cut-off, standstill and security cover; maintenance warranty and bill ceiling (engineering
wing); sanitation onboarding (Labour Department).
