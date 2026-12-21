# Phase 1 research and capability classification

Everything here is synthetic data; no real government service was contacted. Model: Sonnet 5.5 (project default; the plan's Fable research and Opus build are substituted and recorded).

## What the research could and could not establish
Sources read: the Karnataka Hindu Religious Institutions and Charitable Endowments Act 1997 through a public summary page (advocatetanmoy.com; the official text is on indiacode.nic.in, Act 33 of 2001, and the Karnataka Legislative Assembly site), and its search results. I did not read the statute text itself end to end, so everything below is a reading to be confirmed by the department, not legal advice.

| Topic | What the sources say | Status for MyTemple |
| --- | --- | --- |
| Registration | The State notifies institutions district by district (s.23). There is no application form in the Act that this build should copy. The ITMS record (code TMnnnnnn, internal TID, grade, source URL) is the department's own identity for a temple. | Operational requirement: use ITMS identity. Whether MyTemple may onboard on its own authority or only mirror ITMS is a department decision. |
| Classification and income | Income thresholds decide who sanctions budgets and audits (s.36, s.37). The A/B/C grade shown in ITMS is not defined in the page read. | Needs department confirmation: how the Muzrai grade maps to approval limits. The form stores the grade as text only. |
| Executive Officer | For notified or declared institutions the Commissioner appoints a salaried EO with defined duties (s.44, s.45); the State may name the EO as ex-officio secretary of the committee (s.26(3)). | Statutory: who appoints. This build lets the District Commissioner appoint (owner decision ML-1, 2026-12-15, "awaiting the department"). Needs department confirmation before any real use. |
| Authority order | An appointment rests on a government order. | Built: the DC records an order reference, end date and optional limit; without one the EO can set up but cannot approve. |
| Amending particulars | No specific rule for amending an institution's particulars was found in the page read. | Needs department confirmation. |

## Capability check against the build
| Capability | In the build today | Phase 1 verdict |
| --- | --- | --- |
| Complete temple profile | ITMS profile: English and Kannada name, ITMS code, TID, source URL, grade, deity, main swamy, district, taluk, village, two addresses, PIN, optional hours, aliases, landline. Shown on the review page and the temple page. No e-mail or website for the temple. | Sufficient for onboarding. Temple e-mail/website: nice to have, not added. |
| Several deities and shrines | Onboarding mirrors ITMS (one normalized deity plus a free-text main swamy). Temple identity (rule RG-2 provisional) holds names in English and Kannada, campuses, shrines and presiding deities as a structured form, drafted by the EO and published by the DC; the published name must equal the registered name. | **Built and exercised (I01-I07)**: both deities and two shrines published; lives on Temple details, tab Temple identity. |
| Contact details, operating hours | Hours and landline are optional at onboarding. | Adequate. |
| Logo or image | Upload (PNG/JPEG, 1 MB), replacement with five earlier logos kept, invalid-file refusal; stored in the database; shown to the EO and the Ministry. The local private object store serves receipts, guest documents, heritage evidence and media. | **Built (L01-L05, S1-S9).** |
| Duplicate prevention | Temple ID and ITMS code must be unique across current AND former codes (`itmsCodes` with a unique index, enforced inside the write transaction, concurrent corrections allow one winner); a second request while one is pending is refused. | Tested (N05, N06, C02, C05, C08). |
| Registration review and correction | The DC sees every detail on a review page. After approval, particulars change through the amendment workflow: the EO asks (or the DC starts a correction), the DC approves, rejects or returns it, previous versions are kept, the ITMS code is a controlled correction. | **Gap G11 closed (A01-A16, C04).** |
| Downloadable registration acknowledgement | Registration acknowledgement and Executive Officer appointment record as A4 PDFs (English and Kannada), each with a verification reference, audited on download, checked by an authenticated verification facility (current, previous version, unknown, unauthorised). Not statutory certificates. | **Gap G12 closed (B01-B07, C09).** Statutory wording pending (DD-07). |
| EO appointment and authority documentation | Order reference, end date and limit are recorded on the appointment and shown to the EO on day one. The order document itself is not attached (reference only). | Adequate for Phase 1. |
| Organisation hierarchy | Org chart from the DC down to module administrators; shows the new EO. | Verified (J14). |
| Later amendments with audit | Particulars: amendment workflow with versions and audit. Names, deities, shrines and logo: draft by EO, published by the DC, versioned, never edited in place. Every step writes an audit event with actor and time. | Built. |
| Can the profile change after creation, and does it need DC approval? | Yes. Particulars: EO asks, DC decides (RG-3, provisional). Identity: EO drafts, DC publishes. Internal ID and registry code never change. | Answer for ChatGPT's question. |
