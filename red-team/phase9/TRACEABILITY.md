# Phase 9: traceability (requirement to decision, code, test)

| Requirement (research / ChatGPT) | Decision | Code | Proof |
|---|---|---|---|
| Asset master: Kannada name, dimensions, acquisition date, kind, material, deity; weight only where meaningful; unknown stays unknown | DD-130..133, DD-131 | `heritage-policy.ts` (`needsWeight`), `heritage.ts`, `heritage-pages.ts` | heritage-phase9 test 1; journey1 C1-C3, C9 |
| Precious gift lots: named or anonymous donor, several lines, exactly one asset per line, transfer twice creates nothing new | DD-134, DD-135 | `heritage-phase9.ts` (gifts), `funds-store.ts` | heritage-phase9 test 2; journey1 D1-D4; journey3 C1 |
| Recorder never takes custody of own intake; independent valuation; custody by second custodian | existing JH-1/JH-2 | `heritage.ts`, `fund-valuables.ts` | journey1 C4-C8 |
| Ritual issue tied to a scheduled ritual or a stated non-ritual reason; authoriser independent; double issue refused | DD-136, JH-3 | `heritage.ts` (`occurrence_required`, `nonRitualReason`) | journey2 S2-S7; journey5 A2 |
| Suspension holds an item; a different authoriser reinstates | DD-138 | `heritage-phase9.ts` (suspend, reinstate) | heritage-phase9 test 3; journey2 S13-S16; journey4 |
| Restoration: proposed, authorised by another, item held, verified by a third | DD-139..141 | `heritage-phase9.ts` (restorations) | heritage-phase9 test 4; journey2 S17-S24; journey4 A1-D2 |
| Temporary custody (max 90 days, end day recorded); custodian replacement | DD-142, DD-143 | `fund-valuables.ts`, `heritage-phase9.ts` (`replaceCustodian`) | heritage-phase9 test 5 |
| Inspection during an issue records "out on issue", not missing | DD-146 | `heritage-ops.ts` | journey2 S8-S10 |
| Loss kept in register; governed recovery keeps history | DD-144, DD-145 | `heritage-ops.ts` | journey2 S25-S27 |
| Disposal, sale, melting disabled until the department orders it | DD-139/JH-14 | `heritage-policy.ts` (`disposalEnabled`), `hospitality-services.ts` | funds tests; D9-1 |
| Photography restriction | DD-147 | `heritage.ts`, `heritage-records.ts` | heritage-phase9 test 6 |
| 23 reports (EN, KN, CSV, print), dashboards, DC counts only, donor names never shown | DD-148, DD-149 | `heritage-reports.ts`, `heritage-report-routes.ts`, `reports-board.ts` | heritage-reports tests; journey6; journey7 |
| Annual statement figures (HRCE Act s.31, s.41); statement itself not generated | DD-148 | reports register, valuation, inspections | HRCE-PRIMARY-SOURCES.md |
| Several temples: separate registers, forged ids refused | existing scope rules | `heritage.ts` scope checks | journey3 |
| EO replaced with decisions waiting | standing rule (approvals belong to the role) | registry officer change | journey4 |
| Concurrency and object-store outage | reliability | `heritage-records.ts` (`image_storage_unavailable`), unique inserts | journey5 |
