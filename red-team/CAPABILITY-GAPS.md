# Red Team central register: capability gaps found by the browser journeys

Gaps are things no screen lets a person do, found when a journey had to reach a state the real product cannot reach. Each one is recorded separately; a gap is not fixed by seeding data. Where a journey needed the state, ChatGPT approved a narrow, named exception (written through the repo's seat builder and account store, never as an approved or paid state).

## CG-1 (ESSENTIAL): contractor onboarding is not end to end

Remediation: mandatory, in the "Tenders, Contracts and Works" phase. Contractor onboarding must not be described as proven end to end until these are closed.

| Ref | Defect | Found in | Exception used (approved by ChatGPT 2027-01-01) |
|---|---|---|---|
| CG-1a | No screen creates the first contract-backed vendor-roster-sponsor seat. The roster workflow only starts from a sponsor seat that already carries a contract. | Phase 10 journey 10 (J11) | One sponsor seat on the disposable temple Iso Seven (`syn-iso-sponsor7`), written through the seat builder (`assignmentFor`) and account store. No crew, engagement, invoice, authority instrument or payment state is seeded. |
| CG-1b | No screen creates the temple-sponsor seat that confirms a roster proposal (`roster.confirm`). | Phase 10 journey 10 (J11) | One confirmer seat (`syn-iso-confirmer7`), same method; sponsor, confirmer and Executive Officer are three different people. |
| CG-1c | A finance approver whom the Executive Officer grants directly can never receive a department order: the order fields appear only on a pending approval request. Such a person cannot approve an invoice. | Phase 10 journey 10 (J11) | None. The journey has the Executive Officer (who holds `contract.payment.approve`) approve the invoice; the accountant who records and releases is a different person. |

Defects closed in Phase 10 on the way (so the path is safe while the gaps remain): works-contractor added to the vendor sponsor's role list; a sponsor can nominate crew only inside its own contract (end date, duties, temple); the status text now says "Waiting for confirmation, then the EO".
