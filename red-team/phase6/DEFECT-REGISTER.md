# Phase 6 Food and Prasada: defect register

| ID | What was wrong | Found by | Fix |
|---|---|---|---|
| P6-D01 | A select with an empty "automatic" choice was marked required, so forms could not be submitted without choosing | Journey 2 | Optional only where a form asks for it (`select(..., optional)`); other modules' forms unchanged |
| P6-D02 | The EO and the approver could not open the food registration page or shelf-life approval | Journey 2 | New `foodCompliance` capability and setup page opens for rate deciders |
| P6-D03 | On a phone, the order with several items sent its lines as an object and the server answered "invalid quantity" | Journey 5 | The public endpoint accepts a list or a position-keyed object |
| P6-D04 | The phone page listed only the first 8 items, hiding later ones | Journey 5 | Up to 24 |
| P6-D05 | Development seed data produced batches nobody had released, so later steps were refused | Full suite (Karnataka seed) | The seed releases each batch through a second person |
| P6-D06 | Counter order page lacked task-search words and workflow stages; new food forms had no guide steps | Full suite | Added to task words, workflows, guides and guide actions |
| P6-D07 | A free line given a payment was accepted nowhere: refused with `payment_not_expected` (correct); my script was wrong | Journey 9 | Script fixed |
| P6-D08 | Journey 2 checks E1 and E3 read the page text outside the side panel and failed on a clean run | Clean replay | Script now reads the whole page; screenshot shows the page is right |
| P6-D09 | Re-issue needed a power no demo person holds | Unit tests | Re-issue is limited to the Executive Officer role |

No defect from this list is left open. Open limits are in REPORT.md.
