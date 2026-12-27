# Phase 6 Food and Prasada: defect register

| ID | What was wrong | Found by | Fix |
|---|---|---|---|
| P6-D01 | A select with an empty "automatic" choice was marked required | Journey 2 | Optional only where a form asks for it |
| P6-D02 | The EO and the approver could not open the food registration page or shelf-life approval | Journey 2 | New capability for rate deciders |
| P6-D03 | On a phone, an order with several items sent its lines as an object and the server answered "invalid quantity" | Journey 5 | Endpoint accepts a list or a position-keyed object |
| P6-D04 | The phone page listed only the first 8 items | Journey 5 | Later 24, now every item in the cart is shown |
| P6-D05 | Development seed batches nobody had released | Full suite | Seed releases each batch through a second person |
| P6-D06 | New food forms lacked task words, workflow stages and guide steps | Full suite | Added |
| P6-D07 | Script sent a payment with a free item | Journey 9 | Script fixed |
| P6-D08 | Journey 2 read the wrong part of the page | Clean replay | Script fixed; clean re-run 33/33 |
| P6-D09 | Re-issue needed a power no demo person holds | Unit tests | Limited to the Executive Officer role |
| P6-D10 | Orders made only of free items could not be submitted: the default payment mode was refused with `payment_not_expected` | Journey 12 | Payment ignored for free-only orders |
| P6-D11 | A sponsored Annadanam item defaulted to coupon entry, so no head-count form existed | Journey 11 | Defaults to open entry |
| P6-D12 | A meal closed with meals served could not be reviewed by the EO (view hid the review) | Journey 11 | View logic fixed |
| P6-D13 | Counter order page capped at 24 items with no search | Journey 12 | Search and paging; phone basket no longer capped |
| P6-D14 | The batch history of a held, investigated or disposed batch was not visible on the kitchen page | Journey 15 | History list added |
| P6-D15 | The EO could not open the times page, the coupon reprint or the reversal forms (missing read mode) | Journeys 11, 16 | `readAs` mode for the EO added |
| P6-D16 | The refunds report did not include payments taken back after settlement | Journey 20 | Included, with its own cause wording |
| P6-D17 | Journey 9 restarted the server with cascade approvals on, so the DC had no Ministry permission for the rest of the replay (J10 and J18 failed) | First clean replay | Journey restarts the server without cascade; the whole list re-run from empty |
| P6-D18 | The DC card heading was renamed for food and broke the Phase 5 journey that expects "Accommodation changes waiting for you" | Phase 5 regression | Heading depends on the kinds of change waiting |

| P6-D19 | Thirty-six Kannada report column heads were English | Round 3 look at PDFs | Translated; J20 R23 checks every head |
| P6-D20 | English status, class and cause words inside Kannada reports | Round 3 look at PDFs | About seventy Kannada value words added |
| P6-D21 | Totals row repeated on every printed page | Round 3 look at PDFs | Totals print once at the end |
| P6-D22 | Footer text glued together in print | Round 3 look at PDFs | Footer spaced |
| P6-D23 | Kannada or bracketed hold reasons shown as "[redacted]" | Round 3 look at PDFs | Stored notes keep Kannada; only sensitive patterns hidden (DD-84) |
| P6-D24 | Real object store refused the food paper key (every upload a 503); the in-memory test store hides key rules | J24 | Key pattern allowed; unit test added |
| P6-D25 | A forged temple on item creation or a food request was ignored instead of refused | J23 | Refused 409 (DD-83); guard limited to food and accommodation paths after a first version broke governance routes (found by the suite) |
| P6-D26 | Phase 3 journey 6 expected stale totals | J6 investigation | Expected values derived from recorded sales; report was correct |

No defect from this list is left open. Open limits are in REPORT.md.
