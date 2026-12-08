# Tenders, Contracts & Works (Module 16)

Branch `tenders-works` from `main` 2e1ca94 (Module 15, Jewellery & Heritage, is another thread's work and is not touched here). Local only: synthetic
fixtures, a simulated e-procurement portal and a simulated payout provider; no credentials, no outbound calls. Nothing here claims departmental
approval, and no statute (for example the KTPP Act and Rules or the GFR) is assumed to apply: the rules are for the department to confirm.

Twelve departmental rules, **TW-1 … TW-12**, live in `server/src/tenders-policy.ts` and are decided through the Ministry pilot-rule path (family TW:
propose, review, decide). A decision recorded by synthetic accounts is labelled `approved-synthetic-fixture` and is never production eligible. In
production every tender write and the module activation are refused (`tender_rules_pending`) until each rule has a non-synthetic approved version.
The module key is `tenders` on the hospitality module gate (two-person Ministry activation; strict gate for operations, `tenders_module_not_active`).
Each rule carries a proposed value, a rationale and the approver the department would need to name.

| Rule | Subject |
|---|---|
| TW-1 | Sanction before publication, minimum bid period (longer above a value), portal publication above a value (simulated), corrigendum notice |
| TW-2 | Vendor register: verification by a second person, debarment and its longest period, lifting by someone else |
| TW-3 | Bids: earnest money share, minimum number of bids, what to do on low competition (justify or retender) |
| TW-4 | Opening: panel quorum present, bids sealed until then |
| TW-5 | Evaluation: independent evaluators per bid, conflict declaration and recusal, abnormally low bids flagged, checksummed report |
| TW-6 | Award: one signer or two above a value, signers distinct and not preparers or evaluators, award at most a share above the estimate |
| TW-7 | Contract: same vendor, items, rates and value as the award; period, performance security, milestones, vendor acceptance |
| TW-8 | Amendments: independent approval, cumulative variation and extension limits |
| TW-9 | Milestones: weights total 100, delay grace, claim then independent certification |
| TW-10 | Measurement book: contractor acknowledgement, check measurement by a certifier, quantity within the contract |
| TW-11 | Running and final bills, retention, independent approval, payment through the simulated provider once per bill |
| TW-12 | Completion certificate, defect liability period, closure, what Ministry oversight shows |

## Flow built

Vendor register → tender draft (bill of quantities) → routed → sanctioned by someone else → published (portal reference simulated) → sealed bids with
earnest money → opening with the panel quorum → conflict declarations → independent evaluations → finalised, checksummed report → award signatures
(distinct sanctioners, instrument limit) → contract drafted from the award → vendor acceptance (simulated e-sign) → execution by a different sanctioner →
amendments → milestones (progress, claim, certification) → measurement book → running bills with retention → approval → simulated payout →
completion certificate → defect liability period → final (retention) bill → closure. `reconcileContract` (pure) checks value, bills, measurements,
retention and payouts, on screen and in the Mongo check.

Reused: Procurement & Stores (`purchase.request.approve` for the sanction, the lineage pattern), Identity & Access roles and authority instruments
(procurement-officer, evaluation-panel-member and procurement-sanctioner bound to the tender code, works-contractor bound to the tender code and
linked to the vendor, maintenance-supervisor, works-certifier, accountant, finance-approver), the Module 12 payout seam, the audit and lineage flow, the
right drawer, the pilot-rule path. No new roles or permissions: the mapping is an engineering proposal listed with TW-1 … TW-12.

## Where

| Area | Where |
|---|---|
| Policy | `src/tenders-policy.ts`, family TW in `src/pilot-rules.ts`, gate in `src/hospitality-core.ts` |
| Vendors, tenders, bids, evaluation, award | `src/tenders.ts` |
| Contracts, amendments, milestones, measurement, bills, closure | `src/works.ts` |
| Pages and drawers (temple, Ministry) | `src/tenders-pages.ts`; nav in `temple.ts`, `ministry.ts` |
| JSON | `POST /v1/tenders/*`, `/v1/works/*`; `GET /v1/tenders`, `/detail`, `/vendor`, `/v1/works/contract`, `/v1/ministry/tenders*` |
| Public notice (no bids, no people) | `GET /v1/public/temples/{code}/tenders` |
| Seed (opt-in) | `MYPRAYER_DEMO_TENDERS_SEED=local`; logins `demo-tender-officer`, `demo-tender-panel-1..4`, `demo-tender-sanctioner-1..3`, `demo-tender-vendor-1..2`, `demo-tender-accountant` |

Panel and sanctioner assignments are bound to a tender code (case) and vendor staff to the tender code (work), one assignment per code
(`evaluation-panel-member@temple-a:TND-1`). The panel of a tender is the set of people holding a current assignment for its code.

## Checks

`server/test/tenders-*.test.ts`, `works-controls.test.ts` (lifecycle, controls, scope, pages, seed); `dev/mongo-tenders-check.ts` (replica set,
Mongo 7 and 8); `dev/browser/tenders-ui.mjs` (two-temple Chrome walkthrough).

## Open decisions and limits

TW-1 … TW-12 (all twelve) and the role mapping need the department; whether the KTPP Act or other procurement law binds each tender, e-procurement
portal integration, EMD and security instruments (references only), real e-sign, and bank payment rails are not built or decided. Tenders above a
sanctioner's instrument limit are refused, not escalated. Not built: online vendor bidding, two-envelope (technical and financial) bids, reverse
auctions, rate contracts, joint ventures, price variation clauses, GST and TDS in bills, accounting postings. Closure is tested; the browser
walkthrough stops before the defect liability period.
