# Institutional Extensions (Module 19)

Branch `institutional-extensions`, built locally from `main` (merged with Module 14 at b37a00b). Local only: synthetic fixtures, simulated integrations
(scholarship payout rail, link checker, SMS simulator), no live payment rails, no live outbound messages; media files only in private
local/test object storage (Pre-GCP Batch 10). Nothing here claims departmental
approval. (Numbering: Government Oversight is Module 18, built on another branch; this module is independent of it.)

Six opt-in capabilities per temple, each its own key on the existing hospitality module gate (two-person Ministry activation, strict gate for writes,
`<capability>_module_not_active`): `mantapa`, `publications`, `education`, `goshala`, `scholarships`, `affiliates`. Fourteen departmental rules,
**IN-1 … IN-16**, live in `server/src/institutional-policy.ts` and are decided through the Ministry pilot-rule path (family IN: propose, review, decide
by a third person with an authority instrument). A decision recorded by synthetic accounts is labelled `approved-synthetic-fixture` and is never
production eligible. In production the capability activation and every write are refused (`institutional_rules_pending`) until each rule has a
non-synthetic approved version for the temple's district. Demo defaults are never production policy.

## Scope built (numbered)

1. **Kalyana mantapa** (IN-1): halls proposed by the executive officer and approved by a different administrator within the amount authority; tariff
   changes approved the same way; bookings per hall, day and window with lead time, curfew, buffer, per-day limit, no overlap (hall-day version fence),
   reuse of Module 11 temple blackout days and Module 13 approved or live festival days; advance, balance, cancellation refund by rule, reschedule, completion;
   journal postings (demo account codes).
2. **Marriage and cultural programmes** (IN-2): kinds allowed by rule; a marriage is never public; family contacts masked and erased after retention.
3. **Publications and permitted media** (IN-3): catalogue; media described by name, type, size and checksum (no file stored); recorded permission with a
   holder, basis, evidence reference and expiry; independent clearing; lapsed permission withdraws the public card.
4. **Religious education** (IN-4): courses with a bound teacher, capacity fence, age and guardian rules, one live enrolment per student, teacher-bound
   attendance with audited corrections, certificates proposed on attendance and decided by someone other than the recorder, student data erased after retention.
5. **Goshala** (IN-5, IN-6): animal register with permanent tags, moves, deaths and transfers confirmed by a different person, daily feed and produce logs per
   shed with gap detection, sponsorship receipts by the accountant (masked, journal posting). Only an external veterinary reference is kept.
6. **Scholarships** (IN-7 to IN-9): schemes approved within authority and budget; applications in a window below an income ceiling with documents and
   guardian; verification by someone other than the recorder; awards by a third person with a budget fence and a per-year limit; simulated disbursement,
   bounded by the award.
7. **Affiliated hospitals and charities** (IN-10, IN-11): public links only (https, no localhost, IP or credentials), simulated link check, independent
   review with a periodic re-review; the sweep flags overdue reviews. **Clinical records stay in the designated health system**: any clinical field (or
   clinical wording in a service list) is refused with `clinical_data_not_accepted`, evidencing only the field names.
8. **Staff-to-public publishing** (IN-12): a public card is drafted by temple staff in Kannada and English and published by a different person; edits
   to the source (reschedule, cancel, link change, rights change, course close, scheme close) withdraw the card in the same transaction; the sweep
   withdraws stale cards; the public page (`/temples/{code}/institutions`, no script) and `GET /v1/public/temples/{code}/institutions` read only published
   cards re-checked against the live source.
9. **Personal data and retention** (IN-13): names and contacts are masked to read-only roles, kept out of the evidence chain, erased by the sweep after
   the retention period (numbers, counts and amounts stay).
10. **Ministry oversight** (IN-14): `/ministry/institutions`, `/v1/ministry/institutions*`: capability state and aggregate counts and amounts per temple in
    the reviewer's jurisdiction, never names, contacts or text; enablement by two Ministry people; the IN rules page.
11. **Notices** (IN-15, Pre-GCP Batch 10): the sweep queues staff notices (in-app, optional SMS simulator) for proposals waiting on another
    person (halls, tariffs, schemes, certificates, verified applications, awards to disburse), card drafts and automatic withdrawals,
    goshala deaths and transfers out, affiliate reviews falling due and lapsing media rights; the initiator is never notified. Devotees get
    SMS updates (programme confirmed, rescheduled, cancelled, refund; application decided; disbursement; certificate issued) only with
    recorded consent from the booking, enrolment or application form, rechecked at delivery, with an unsubscribe link. Page
    `/temple/notices/institutions`. Code `src/institutional-notices.ts`, `src/institutional-consent.ts`.
12. **Media files** (IN-16, Pre-GCP Batch 10): a draft publication's file (PDF, JPEG, PNG, MP4, MP3, signature-checked, 5 MB cap) is
    uploaded from the publication drawer into private object storage under `institutional-media/v1/<uuid>.bin`, checksum and size
    checked against the catalogue entry, version-fenced and replay-safe. Staff downloads are audited; the public can download only from a
    published card, and only if IN-16 allows it. Withdrawn files are erased after the retention period. Code `src/institutional-media.ts`.

Reused: temple module settings and the two-person gate, pilot-rule path, Module 11 blackout days, Module 13 festival plans, draft-then-independent
publish pattern of festival notices, right drawer, audit lineage, evidence chain and outbox. No new roles or permissions.

## Role mapping (engineering proposal; blueprint not in repo)

| Who | Permission | Does |
|---|---|---|
| Executive officer | `slot.configure` | proposes halls, schemes, courses, affiliates, publications; books; drafts cards |
| Appointed administrator | `policy.approve` + authority instrument | approves halls, tariffs, schemes, awards, certificates, clearings, deaths and transfers, card publication |
| Module supervisor | `module.tasks.assign` | day-to-day operation, verifies applications, goshala logs |
| Teacher (ritual worker) | `ritual.fulfil` | attendance of the course they are bound to |
| Accountant | `finance.reconcile` | payments, refunds, sponsorships, disbursements |
| Help desk | `support.request.route` | enrols students and records applications |
| Ministry | `oversight.*`, `registry.propose/approve` | read only; enablement |

## Open departmental decisions (IN-1 … IN-16)

| Rule | Subject | Decision needed from |
|---|---|---|
| IN-1 | Halls: lead time, buffer, advance share, refund window and share, blackout and festival blocking | Commissioner (or named officer); executive officer within limits |
| IN-2 | Programme kinds, curfew hour, per-day limit, public listing of cultural programmes | same |
| IN-3 | Publication kinds, languages, media types and size, permission length | same |
| IN-4 | Course age rules, guardian age, batch size, certificate attendance share, student retention | Commissioner with School Education or the board |
| IN-5 | Species allowed, independent confirmation of deaths and transfers, vet reference only (locked) | Commissioner with Animal Husbandry |
| IN-6 | Sponsorship minimum, modes and period | Commissioner |
| IN-7 to IN-9 | Scheme budget and authority, income ceiling, window, documents, award limits, payee and disbursement modes | Commissioner |
| IN-10, IN-11 | Affiliate kinds, review interval, who operates; clinical boundary (locked on) | Commissioner with Health and Family Welfare |
| IN-12 | Independent publishing, public languages, republish on change | executive officer within limits |
| IN-13, IN-14 | Retention periods; Ministry view | Commissioner |
| IN-15 | Notice channels, staff and devotee notice kinds, retries, lookback | Commissioner |
| IN-16 | Media storage on or off, public download, file types and size, retention after withdrawal | Commissioner |

Other open points: whether "permitted media" also means filming or photography permits inside the temple (read here as rights-cleared publishable
media); the chart of accounts (demo codes `…-DEMO`); the role mapping above; the live payout rail; production media storage and a live SMS provider (local simulators only); whether a marriage may ever be listed with the family's consent (modelled as never).

## Where things are

`src/institutional-policy.ts` (rules), `institutional.ts` (cards, public view, Ministry, sweep), `institutional-mantapa.ts`, `-content.ts`
(publications and affiliates), `-education.ts`, `-goshala.ts`, `-scholarships.ts`, `-pages.ts` (drawers), `-public.ts`, `-http.ts`; store kinds
`inst*`, Mongo collections `institutional_*`. Demo: `MYPRAYER_DEMO_INSTITUTIONS=local` (with the local demo flags and `MYPRAYER_DEMO_ROSTER=synthetic`)
seeds six capabilities at temple A and mantapa and education at B; extra login `demo-institution-supervisor`. Tests `test/institutional-*.test.ts`;
`dev/mongo-institutional-check.ts`; `dev/browser/institutional-ui.mjs`.
