# Phase 10 shared files: expected to modify, and proposed owner
Rule proposed: a file both phases touch is changed by one of them first; the other rebases. Edits are additive (new entries, no reformatting), each in its own block.

| Shared file | Phase 10 change | Overlap risk with Phase 9 | Proposed owner of first edit |
|---|---|---|---|
| server/src/module-catalogue.ts | adjust `sanitation` entry text and setup list | low (Phase 9 edits `heritage` entry) | each own entry; whoever merges second rebases |
| server/src/roles.ts | new `sanitation-attendant` permission set; move cleaner off `housekeeper`; new permission names `sanitation.*` | **medium** (Phase 9 adds heritage roles in the same maps) | Phase 9 first; Phase 10 rebases |
| server/src/module-administrators.ts, module-approvers.ts | sanitation entries only | low | each own entry |
| server/src/http.ts / hospitality-http.ts | new public complaint routes and routes for attendance, waste | medium (route tables) | additive; Phase 10 rebases |
| server/src/reports.ts, reports-pages.ts, reports-pdf.ts | register sanitation reports | **medium** (Phase 9 registers heritage reports) | Phase 9 first |
| server/src/workload.ts, day-plan.ts, role-view.ts, org-chart.ts | EO/DC dashboard items for sanitation | medium | additive |
| server/src/ministry.ts, ministry-admin.ts | Ministry sanitation counts | low | additive |
| server/src/hospitality-store.ts / hospitality-core.ts | new collections and indexes | **medium** (Phase 9 may add) | additive; indexes in separate block |
| server/src/layout.ts / nav | menu items only if needed | low | additive |
| Notification centre / sanitation notifications | new events | low | Phase 10 |
| Stores integration (stores*.ts) | consumables through ledger: caller added, ledger not changed | low | Phase 10 reads Phase 7 API; if a ledger change is needed, ask ChatGPT first |
| red-team/DEPARTMENTAL-DECISIONS.md | append DD-300..DD-349 rows at the end of file | **high** (both append) | append-only in separate row ranges; Phase 10 rebases and resolves by keeping both |
| red-team/README.md, lib.sh, start.sh, stop.sh, reset.sh, tls-proxy.mjs, server/dev/red-team/stack.ts | **not modified**: Phase 10 uses own copies under red-team/phase10/stack/ and server/dev/red-team/phase10/ | none | Phase 10 owns its copies |
| server/dev/red-team/discard-disposable.mjs, verify-clean.mjs | not modified; Phase 10 has own scripts with `--phase10` handled in its own files | none | Phase 10 |
| red-team/phase9, phase0..8 | never touched | none | n/a |

Sanitation-only files (Phase 10 owns): server/src/sanitation*.ts, new `sanitation-complaints.ts`, `sanitation-attendance.ts`, `sanitation-waste.ts`, their tests and journeys under server/dev/red-team/phase10/.
Files I would like Phase 9 to tell me before they touch: roles.ts, reports*.ts, hospitality-store.ts, http.ts, DEPARTMENTAL-DECISIONS.md.
