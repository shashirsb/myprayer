# Production Readiness: Departmental Decisions Register

Everything below is a place where the Red Team build uses a **synthetic governance model** so the software can be exercised end to end. None of it
is confirmed production policy. A decision may stay pending without blocking the Red Team; it must be closed (confirmed or replaced) before any
real temple is onboarded. Keep this one register across all phases: add a row when a phase finds a new assumption, never delete a row.

Status words: **Pending** (needs the department), **Assumed** (built on an owner decision, department not yet confirmed), **Confirmed** (written
confirmation attached; none yet).

| ID | Area | What the build assumes today | What the department must confirm | Status | First seen |
|---|---|---|---|---|---|
| DD-01 | One Ministry officer (ML-1) | The District Commissioner is the sole Ministry officer and decides every registry request alone, as a separate recorded step. `MYPRAYER_MINISTRY_APPROVALS=cascade` restores two-person approval. | Whether one officer may approve alone in production, and when the cascade returns. | Assumed (Shashi, 2026-12-15) | Phase 0 |
| DD-02 | Who appoints an Executive Officer | The District Commissioner nominates and approves the first EO in this build. | Which authority appoints an EO under the Act (for example the Commissioner), and who may record the appointment. | Pending | Phase 1 |
| DD-03 | Authority order of the EO | A department order reference, an end date and an optional amount limit are recorded when the appointment is approved; without an order the EO cannot approve anything. | The order's real format, its mandatory fields, and who issues it. | Pending | Phase 1 |
| DD-04 | Muzrai grade to approval limits | The grade is stored as a particular of the temple; no limit is derived from it. | The mapping from Muzrai grade to the amounts an EO may approve. | Pending | Phase 1 |
| DD-05 | Field governance (RG-3) | Every change of temple particulars is the District Commissioner's decision, whoever asks. | Which fields need whom (name, address, ITMS code, grade, timings), and which may be changed by the EO alone. | Assumed | Phase 1 |
| DD-06 | ITMS code corrections | A corrected code is unique across all current and former codes; the former code is kept and reserved for ever; the platform ID and registry code never change; the Temple ID (KAR-TMxxxxxx) follows the current code. | Whether the ITMS code may be corrected in this system at all, or only by the source system; whether a retired code may ever be reused. | Assumed | Phase 1 |
| DD-07 | Wording of generated documents | The registration acknowledgement and the EO appointment record say they are generated records, not statutory certificates, and carry a SHA-256 based verification reference (not a digital signature). | Statutory wording, signatory, seal and whether a legal certificate is wanted; whether a digital signature (and which) is required. | Pending | Phase 1 |
| DD-08 | Document verification | Signed-in people who may read the temple can verify a reference; others get "no matching authorised record". Appointment details are never public. | Whether a public verification page is wanted, and what it may show. | Assumed | Phase 1 round 2 |
| DD-09 | Temple identity publication (RG-2) | The EO drafts the public name, deities, campuses and shrines; the District Commissioner publishes; the published name must equal the registered name in English and Kannada. | Who approves public identity, languages required, and who may change a registered name. | Assumed | Phase 1 |
| DD-10 | Logo | PNG or JPEG up to 1 MB, five earlier logos kept; no brand review step. | Whether a logo needs a department check, and size or format limits. | Pending | Phase 1 |
| DD-11 | Records retention for attachments | Attachments are kept for ever in a private bucket; replaced files stay readable by authorised people. | Retention periods and legal hold rules for each document type. | Pending | Phase 1 round 2 |
| DD-12 | Test data | All temples, people, codes, orders and contacts are fictional and carry synthetic markers. | Nothing: recorded so no synthetic record is ever mistaken for a real one. | Confirmed (by construction) | Phase 0 |

Each module thread adds its own decisions here (for example fund-collection rules, procurement thresholds, sanitation standards). The modules
already carry their own held decisions in their notes; the Red Team phases fold them into this register as they reach each module.
