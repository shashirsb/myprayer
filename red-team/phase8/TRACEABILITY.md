# Phase 8 Calendar, Rituals and Seva: traceability

"J" is a browser journey (`server/dev/red-team/phase8/journeyN.mjs`), "U" a unit or API test in `server/test/`.

| Scope | Where it is proved | Status |
|---|---|---|
| Activation (administrator, EO, DC), golden grows to eleven | J1 | Built and run |
| Deities, locations, catalogue, tariff, recurring, special date, qualification, availability | Earlier Phase 3 journeys; U `rituals*.test.ts`, `ritual-ops.test.ts` | Covered earlier; no new Phase 8 journey |
| Counter booking, booking tied to one ritual, cutoff | J2 A, C0; U `ritual-lifecycle`, `ritual-cutoff` | Built and run |
| Stages, per-booking outcomes | J2 B; U `ritual-lifecycle` | Built and run |
| Sponsored and complimentary places | J2 C; U `ritual-concessions` | Complimentary in browser; sponsored by unit test |
| Priest leave | J2 D; U `ritual-leave` | Leave in browser; substitution by unit test |
| Recurring series approval | J2 E; U `ritual-series` | Built and run |
| Exception and per-booking settlement | J2 F; U `ritual-exception` | Built and run |
| Seva prasada, materials from Stores | U `ritual-prasada`, `ritual-materials` | No browser journey |
| Online deity booking | U `deity-online` | Governance built; no public page (DD-119) |
| Priest workspace | J2 G1; U `ritual-day-page` | Built and run |
| 22 reports, CSV, EN/KN, PDF, isolation | J3; U `ritual-reports` | Built and run |
| Dashboards (EO, DC) | J2 G2, G3; J3 A2 | Built and run |
| Phase 1 to 7 regression, final replay | `REGRESSION.md` | See there |
