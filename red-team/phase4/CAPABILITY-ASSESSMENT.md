# Phase 4 Fund Collection: market research and capability assessment (first deliverable)

Model log: Sonnet 5.5 did this research and survey. The plan gave market research and gap analysis to Fable; Fable was not used in this thread, so this is a recorded substitution (standing rule: Sonnet default). Nothing here is a departmental rule. Code claims below come from reading the code only; none has been run yet, so each "gap" is a hypothesis to prove in the browser.

## Sources read (opened 2026-12-24)

| # | Source | Used for |
|---|---|---|
| S1 | [Deccan Herald, Karnataka SOP to tighten hundi security](https://www.deccanherald.com/india/karnataka/cctvs-to-monitor-donation-boxes-karnataka-issues-sops-for-temples-to-tighten-hundi-security-4072316) | Four-way CCTV linked to Muzrai HQ, district and police; counting on a fixed schedule under official supervision with full video; gold and silver to treasury the same day; UPI/QR promoted with inspections against fake QR codes. The article does not say who opens or witnesses. |
| S2 | [LiveLaw, Karnataka High Court protocol directions on temple finances](https://www.livelaw.in/high-court/karnataka-high-court/karnataka-high-court-issues-protocol-directions-managing-finances-hindu-temples-549342) | Tamper-evident seals; unique machine-generated sequential receipt numbers; reprints marked DUPLICATE; QR to verify receipts; no single employee may modify or reprint without another officer's authority; each gold or silver gift receipted singly; alerts for duplicate or out-of-sequence numbers and large cancellations; counter, cashier and shift-wise accounts; nothing kept outside official accounts; append-only audit logs; monthly audit reports; phased by revenue. Applies under the Karnataka HRCE Act, 1997. |
| S3 | [Deccan Chronicle, Andhra Pradesh SOP for hundi donations](https://www.deccanchronicle.com/southern-states/andhra-pradesh/ap-government-issues-sops-to-account-for-hundi-donations-at-temples-1922765) | Opening 7 am to 5 pm under video; fortnightly at eight major temples, monthly elsewhere; five days' notice to the district head; supervising officer, devotees, police and staff present; counting staff deposit phones and valuables first; same-day bank remittance with challan; separate counting register; copies of proceedings kept at least 30 days. Andhra practice, not Karnataka law. |
| S4 | Search results only (titles, not opened in full): TTD Parakamani reporting and Andhra Pradesh High Court remarks on manual counting and AI surveillance; Guruvayur and Sabarimala audit orders of the Kerala High Court | Direction of travel: video, technology-assisted counting, audit of valuables registers. Not claimed as practice here; Dharmasthala and Kukke official donation practice were not found in readable form and are not claimed. |

Limit: no temple's own system was available. Which rules bind a given temple is a departmental decision (register: red-team/DEPARTMENTAL-DECISIONS.md).

## Capability assessment (code survey, nothing run yet)

Class: E essential, R recommended, O optional, D subject to departmental approval, N not applicable.

| # | Capability | Market practice | My Temple today (from code) | Gap hypothesis | Class |
|---|---|---|---|---|---|
| 1 | Activation | Two-step approval | Funds module proposed by Ministry registry operator, decided by another (funds.ts). Phase 3 pattern is administrator, then EO, then DC | Activation path differs from the scope's administrator to EO to DC chain. Prove in the browser and align | E |
| 2 | Donation modes | Cash, UPI, card, cheque, DD, transfer | All six modes; reference required for non-cash; min and max amounts; anonymous keeps no donor details; request key makes issue idempotent | Failed or pending digital payment at the counter is not modelled; zero, negative and huge amounts and Kannada names need browser proof | R |
| 3 | Funds and categories | Configurable heads | Temple funds: hundi administrator proposes, EO decides, stopped funds keep their account (fund-heads.ts) | Check historical receipts keep the fund after rename; duplicate-name prevention; designated or corpus funds restricted; version history visible | E |
| 4 | Receipts | Sequential, DUPLICATE mark, QR verify, dual control on reprint | Numbered by temple and year; duplicate print needs a reason and shows a DUPLICATE banner; corrections void and reissue with lineage; no QR by design | Public receipt verification absent; out-of-sequence or duplicate-number alert absent; Kannada receipt not confirmed | R (verification D) |
| 5 | Hundi custody | Seals, schedule, witnesses, video | Box register, opening, denomination count, independent witnesses (pilot 1), face step-up, exceptions, remittance, acknowledgement number | Opening schedule or notice rule absent; seal replacement and relocation history to prove; interrupted count recovery to prove; no counting-staff exit rule (physical, not software) | E/D |
| 6 | Non-cash offerings | Receipt each gold or silver gift; same-day treasury | Valuables register with custody transfers, valuation, verification, disposal; foreign currency, cheque, gold, silver, jewellery categories | Foreign currency conversion and cheque clearance treatment; handover to Jewellery module is a boundary only | R/D |
| 7 | Online donations | Per-fund online switch, DC governed | Online giving gated by a per-temple settings flag (eHundi) and the funds module (online-giving.ts); NOT by the shared Online Booking module the e-tickets use, and no per-fund online tick | Largest gap and an outstanding Phase 3 obligation: add per-fund online tick (administrator proposes, EO approves, DC approves, EO may pause), require temple Online Booking active | E |
| 8 | Evidence images | Private storage | Receipt and count photos re-encoded, private S3, locked after remittance; deposit evidence image not seen | Local object storage never exercised for funds in the red-team stack; disguised file, oversize, cross-temple access, restart persistence to prove; deposit evidence | E |
| 9 | Reconciliation | Same-day deposit, challan, variance | Remittance with review and variance, journal with trial balance, bank reconciliation module exists (not enabled) | Chain donation to remittance to deposit visible in one view; partial settlement, reversal and duplicate deposit to prove | E |
| 10 | Reports | Daily, fund, mode, counter, register, discrepancy, custody, settlement, reconciliation, corrections, oversight, audit | Report screens exist across donations, hundi, journal, Ministry aggregates | Need the 14-report matrix: which exist, PDF/CSV, Kannada, Indian number format, drill-down, tie-out to source | E |
| 11 | Alerts | Out-of-sequence, threshold | Variance alerts and notices with escalation | Receipt sequence anomaly alert absent | R |
| 12 | Audit | Append-only | Evidence for every allowed and refused action; lineage page | Verify hash chain claim is not made; confirm refusals are logged | E |
| 13 | Tax eligibility | Separate confirmation | Local SAMPLE certificate only, no eligibility claim | Keep; do not claim tax benefit | D |

## Suspected gaps to prove first
1. Online donations are not tied to the temple Online Booking switch or a per-fund tick (item 7).
2. Activation chain differs from the Phase 3 pattern (item 1).
3. No public receipt verification and no sequence-anomaly alert (items 4, 11).
4. Funds never exercised against local object storage in the red-team stack (item 8).
5. Per-role UI (cashier, custodian, counter, verifier, accountant, administrator, EO, DC, devotee) and the first-time-user path have not been reviewed since the Donations redesign.

## Browser test plan
J01 to J20 as in the scope, in this order: J01 activation; J02 categories; J03 counter donations and receipts; J04 online eligibility approval; J05 devotee mobile; J06 hundi register; J07 opening and counting; J08 discrepancies; J09 evidence images; J10 handover; J11 deposit and reconciliation; J12 corrections; J13 reports; J14 Ministry; J15 multi-temple isolation; J16 concurrency and idempotency; J17 delegation, suspension, replacement; J18 first-time user; J19 restart; J20 regression of Phases 1 to 3. Risky and multi-tenant steps use a disposable second temple. Golden temple stays at five accounts; a sixth person only where independence demands it (a second counting witness).

## Approval requested from the Red Team Lead
- Confirm gaps 1 to 3 as essential build items, and gap 3 verification as recommended pending the department.
- Confirm the activation chain: should Fund Collection activation follow administrator, EO, DC (as in Phase 3) rather than the existing registry-operator route?
- Confirm that one extra person is allowed at the golden temple for an independent count witness (pilot policy needs one witness who is not the counter; Arjun, Lakshmi and Ravi may suffice).
