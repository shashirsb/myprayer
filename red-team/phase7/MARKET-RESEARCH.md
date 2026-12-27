# Phase 7 Procurement and Stores: market and regulatory research

Research date 2026-12-27. Model substitution (recorded as required): Sonnet 5.5 did this research; ChatGPT's plan named Fable. Only the sources fetched during this session are cited; nothing is claimed that was not read. Statutory thresholds are NOT adopted into the product; each is recorded as "confirmed from source" (a fact about the source) or "awaiting departmental confirmation" (whether it governs a Karnataka temple).

## 1. What the sources say

| # | Source | What was read | Status |
|---|---|---|---|
| S1 | Karnataka Transparency in Public Procurements Act 1999 (India Code, Act 29 of 2000), s.4, 5, 9, 10, 13, 18A | s.5: procurement only by inviting tenders. s.4 exempts emergencies declared by Government, single-source goods (confirmed by a three-expert committee), standardisation re-orders, rate-contract purchases, and purchases by listed local bodies not above Rs 1 lakh (goods/services) or Rs 5 lakh (works). s.9: tender accepting authority may be a committee. s.13: acceptance order with comparative analysis and reasons; negotiation only with the lowest tenderer. s.18A: unified e-procurement platform. | Confirmed as text of the Act. Whether a temple under the HR&CE Act is a "procurement entity" and which exemption applies: AWAITING DEPARTMENTAL CONFIRMATION. |
| S2 | Karnataka High Court, Rajesh Nayak v. Commissioner, WP 6653/2025 (LiveLaw report of 9 Sep 2026, 2026 LiveLaw (Kar) 344) | Directions for institutions under the Karnataka HR&CE Act as summarised by the report: transparent e-procurement norms and tender committees; three-way matching of purchase order, goods-received record and invoice; a digital inventory of saleable articles and prasada with unique batch numbers; periodic security audits and surprise inspections of valuables and stores; unique sequential receipts, segregation of duties, append-only audit logs. The report says compliance is listed for 02.11.2026. | Confirmed only as a news summary; the order PDF itself was NOT read. Treat as strong direction of travel, not as a statutory threshold. Order PDF to be obtained: AWAITING DEPARTMENTAL CONFIRMATION. |
| S3 | General Financial Rules 2017 (Central Government; IIT Kanpur copy amended to 31 Jan 2023), r.149, 150, 151, 154, 160, 162 | r.149: items on GeM bought on GeM, tiered by value (up to Rs 25,000 any suitable seller; Rs 25,000 to 5 lakh lowest of at least three manufacturers; above 5 lakh online bidding or reverse auction). r.154: up to Rs 25,000 per occasion without quotations on a recorded certificate of quality and reasonable price. r.162: limited tender enquiry up to Rs 25 lakh. r.160: e-procurement. r.150 supplier registration 1 to 3 years; r.151 debarment. | Confirmed as central rules. NOT binding on a state temple; recorded as a reference only. Karnataka equivalents: AWAITING DEPARTMENTAL CONFIRMATION. |
| S4 | Tirumala Tirupati Devasthanams, online tender system for raw materials (inkl report) | E-tendering with registered suppliers; technical then financial evaluation; FSSAI/Agmark licences checked; L1 invited to a reverse auction above Rs 1 crore (state rule); goods stored after testing; food analysis lab tests materials BEFORE payment; ghee supplier plant inspected before award; rejections more likely for dry fruit, spices; annual quantities by commodity. | Confirmed as a press report. Shows market practice: quality test before payment, supplier-licence check, rejections are routine. |
| S5 | Existing MyPrayer pilot rules (this repository: procurement-policy.ts PX-1..PX-13, stores-policy.ts PS-1..PS-11, tenders-policy.ts) | Already encode a configurable approver chain, quotation minimums, three-way match tolerance, vendor verification and debarment, store QC, returns, transfers and counts. | All values are pilot defaults flagged "awaiting departmental confirmation". |

Not reached in this session (stated so nobody assumes it was done): Dharmasthala, Kukke Subrahmanya, Udupi Krishna Matha, Shirdi, Mantralayam supply practice; the Karnataka KTPP Rules 2000 schedule of thresholds (searched, but the fetched summary did not state them); Muzrai circulars on temple purchases; the Karnataka Stores Purchase Department rate contracts; GeM seller onboarding; FSSAI schedule 4 storage rules. These go to ChatGPT as open research items and, where it prefers, to the department.

## 2. Answers to the 15 questions in the brief

1. How requirements start: department request (kitchen plan, housekeeping, maintenance); in S2 and S4 the stock/consumption record drives it. Practice recorded; no source gives a statutory form.
2. Approval by expenditure level: S1 and S3 both tier by value; the Karnataka tiers for a temple are AWAITING CONFIRMATION. Product: configurable value bands, each with a named approver role.
3. Budget/fund control: S3 and S2 expect commitment control; existing PX-2 (hard stop on budget head) already does this.
4. Quotations/bids: S1 s.5 says tenders; S3 says quotations/limited tender by value; existing PX-3 stores minQuotes=3 as a pilot default. Awaiting confirmation.
5. Vendor registration: S3 r.150 registration with validity; S4 licence checks; existing vendor verification and debarment (TenderVendor).
6. Conflicts of interest: S3 r.151 debarment, S1 s.9 committees. Product: purchaser, receiver, verifier and approver are different people; a vendor declaration that no staff member is related.
7. Emergency purchases: S1 s.4 exempts only emergencies declared by Government; temple-level emergency is NOT confirmed. Product: an explicit authorised exception, reason recorded, reviewed after the fact; threshold awaiting confirmation.
8. PO / delivery / invoice matching: S2 requires three-way matching. Already built (matchLine, PX-5).
9. Partial deliveries/rejects: S4 shows rejections are routine; existing receipts cap received at ordered and track rejected.
10. Batch and expiry: S2 requires batch numbers for prasada; S4 tests before payment.
11. Issue to kitchens/departments: S2 inventory, existing issue + kitchen acknowledgement.
12. Physical counts: S2 surprise inspections of stores; existing count with independent approval.
13. Reports: S2 monthly automated audit reports (as summarised); assessment lists the 20 reports in the brief.
14. Integrations: GeM, state e-procurement portal, FSSAI: external, recorded as obligations only.
15. Regulatory obligations: see DEPARTMENTAL-DECISIONS additions in CAPABILITY-ASSESSMENT.md section 3.

## 3. Simple community-kitchen inventory practice
Not separately sourced beyond S4 and the High Court summary. Common practice (stated as practice, not law): one receiving register signed by a second person, first-expiring-first-out, weekly counts, daily kitchen issue slip, returns of unused material the same day. The product keeps the same shape but must not force a small temple through every step.
