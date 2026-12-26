# Phase 6 Food and Prasada: traceability

ChatGPT's scope lists journeys J01 to J26. "J" below is a browser journey of this phase (`server/dev/red-team/phase6/`), "U" a unit test, "P5" an earlier-phase journey. Anything not done is said so.

| Scope item | Evidence | Status |
|---|---|---|
| J01 Activation (administrator, EO, DC) | J1 | Done |
| J02 Catalogue, Kannada names, tariffs, suspend, old price kept | J2, U prasada | Done. Tariffs use the existing rate approval (EO decides, above the limit the DC); ChatGPT asked administrator, EO, DC with a reference: see REPORT.md |
| J03 Free Annadanam, sittings, anonymous head count, optional tokens | J3, U kitchen-quality | Done |
| J04 Sponsored Annadanam through Fund Collection | DD-74 | **Not built**: recorded as an integration obligation |
| J05 Paid prasada at the counter, multi-item order, one payment | J4, U prasada-orders | Done |
| J06 Online paid prasada, per-item tick, EO pause | J5 | Done |
| J07 Kitchen plan, recipe scaling, stock | J3 | Done (existing stock structures reused; no competing ledger) |
| J08 Production, named batch, independent release, hold | J3, U kitchen-quality | Done |
| J09 Shelf life per item, expiry refusal | J2, U | Done |
| J10 Food registration, warn and block | J2, U | Done (recorded, never certified) |
| J11 Kitchen entry register (optional) | J2 | Done |
| J12 Cancellation by cause, versioned policy | J4, U prasada-orders | Done |
| J13 Service closure | J4 | Done |
| J14 Uncollected and one re-issue | J4 | Done |
| J15 Suspect batch: stop, list served coupons | U kitchen-quality, J4 | Done |
| J16 Reconciliation to the unit | J3, J6 | Done |
| J17 Reports (19), CSV, PDF English and Kannada | J6 | Done |
| J18 EO and DC dashboards | J3, J6 | Done |
| J19 Financial lineage: paid, free, refund, reprint | J4, J9, U | Paid and free and refund and repeat proven in the browser; sponsorship link and Stores acknowledgement are DD-74 obligations, not built |
| J20 Security and role refusals | J7 | Done |
| J21 Two-temple isolation | J8 | Done |
| J22 Restart and repeat requests | J9 | Done |
| J23 Simultaneous requests (last portions, two counters) | U capacity tests only | **Not run as a browser race** in this phase |
| J24 Payment outage, late callback, storage outage | Phase 5 payment machinery reused (basket siblings follow the lead coupon, U) | **Not re-run for food in a browser** |
| J25 First-time-user walkthrough per role | none | **Not done** |
| J26 Phases 1 to 5 regression | replay of Phase 1 to 5 activation journeys, all passing (REGRESSION.md) | Done for the activation journeys; not the whole of every earlier phase |
