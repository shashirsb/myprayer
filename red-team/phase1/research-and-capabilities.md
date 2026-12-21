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
| Several deities and shrines | Onboarding mirrors ITMS: one normalized deity plus a free-text main swamy (the golden data puts both deities there). Temple identity (module 02-02, rule RG-2 provisional) holds names in several languages, campuses, shrines and presiding deities, published by version after Ministry approval. | Exists, reached from the EO Modules page. Not published in Phase 1 (publishing is a separate EO to DC flow); recommended as the next Phase 1b scenario. |
| Contact details, operating hours | Hours and landline are optional at onboarding. | Adequate. |
| Logo or image | Temple identity can hold a logo; it needs the object store, which this stack does not have. | Blocked by the open storage dependency; recorded, not fixed. |
| Duplicate prevention | Temple id and ITMS code (external id) must be unique; second request while one is pending is refused. | Tested (N05, N06). |
| Registration review and correction | The DC sees every detail on a review page with Approve, Reject and Withdraw. After approval the ITMS fields cannot be amended: no change kind exists for them. | **Gap G11 (Medium):** a real operational need (a wrong PIN or grade today needs a reset). Proposal: a DC-decided "temple particulars" change with before/after in the audit. Not built in this PR; needs a decision. |
| Downloadable registration acknowledgement | Only the officer handoff text file. It was out of date (spoke of a registry operator and a different approver) and is now accurate. No acknowledgement certificate for the registration itself. | Handoff fixed (RT1-D7). Acknowledgement: needs department-approved wording; not built. |
| EO appointment and authority documentation | Order reference, end date and limit are recorded on the appointment and shown to the EO on day one. The order document itself is not attached (reference only). | Adequate for Phase 1. |
| Organisation hierarchy | Org chart from the DC down to module administrators; shows the new EO. | Verified (J14). |
| Later amendments with audit | Names, deities, shrines and logo: draft by EO, published by the Ministry approver, versioned, never edited in place. ITMS particulars: see G11. Every registry step writes an audit event with actor and time. | Names/deities exist; ITMS particulars gap G11. |
| Can the profile change after creation, and does it need DC approval? | Identity content: yes, EO drafts and a Ministry approver (not the drafter) publishes. ITMS particulars: no way today. | Answer for ChatGPT's question. |
