# Assistive helpers (SH-05, Batch 11, provisional)

Shashi chose (2026-12-10) a helper framework with two provisional helpers, pending his blueprint's helper list.
Page: `/temple/assistive-helpers` (help desk with `support.request.route` on the complaint's temple).

## Helpers
| Helper | Version | Labelled synthetic set | Measured |
|---|---|---|---|
| Grievance triage: suggested category and priority | `triage-lexicon-v1` (English + Kannada cue words) | 25 complaints | 96% (one honest miss) |
| Duplicate complaints: open cases that look the same | `dup-jaccard-v1` (word overlap) | 8 pairs | 100% at 50% similarity |

Both run on the server; no external model or service. Text is read with phone numbers and e-mail addresses removed.

## Staff review
- A suggestion changes nothing. A person accepts, overrides (with the chosen value and a reason) or dismisses it (reason required).
  The decided value is shown on the page and is applied to the complaint through the grievance workflow.
- One open suggestion per helper and complaint; undecided suggestions expire (AI-2). Resolved complaints are refused.
- A helper whose measured accuracy is below AI-1 is refused (`helper_below_accuracy`).
- Evidence records helper, version, decision and redacted reason, never the complaint text.

## Rules (provisional, awaiting the department)
| Rule | Proposed value |
|---|---|
| AI-1 | both helpers enabled; minimum accuracy 80% on the labelled set |
| AI-2 | suggestions expire after 7 days |
| AI-3 | duplicate similarity 50%, window 14 days |

In production the actions refuse with `assistive_rules_pending` until approved.

## Tests
`test/assistive-helpers.test.ts`, `dev/mongo-batch11-check.ts` check 4, `dev/browser/batch11-ui.mjs` check 2.
