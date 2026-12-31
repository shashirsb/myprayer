# Phase 10 integration map
| With | Direction | Contract |
|---|---|---|
| Phase 1/2 identity, staff, assignments | read, governed writes | New employees only through the governed add-staff workflow; seat-level suspend; per-action temple binding. No new identity code. |
| Phase 3 e-ticketing | none | Footfall (sensor) is read-only context. |
| Phase 4 fund collection | none | Contractor payment stays simulated; no revenue. |
| Phase 5 accommodation | two-way, narrow | Critical failure sets a room hold (exists); room housekeeping keeps its own permission set; cleaner role split. |
| Phase 6 food and prasada | read | Kitchen and prasada counters are areas; hygiene records stay in Food. |
| Phase 7 procurement and stores | write through ledger | Consumables and PPE move on the Stores ledger (reserve, issue, acknowledge, return); hazardous contractor work is a Procurement/Tenders matter. |
| Phase 8 rituals | read | Cleaning round before a scheduled ritual may reference the occurrence; no authority over rituals. |
| Phase 9 heritage (parallel) | read-only reference | Shrine locations are Phase 9's; sanitation references them. Sanitation workers have no authority over heritage assets. |
| Module 10 devotee support | reference | A complaint may link to a grievance by reference; sanitation owns its own request. |
| Assets module | write | Repairs open an asset work order (exists). |
| Festival Control | reference field | Surge plan carries a festival reference only. |
| Ministry oversight | read | Counts and rates; no names or complaint contact. |
| Reports and PDF engine | extend | Sanitation reports added to reports.ts registry (shared file). |
