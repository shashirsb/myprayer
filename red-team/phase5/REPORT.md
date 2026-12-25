# Red Team Phase 5: Accommodation management, final report

Branch `red-team/phase5-accommodation` from main `70ed3b6`. One pull request for the module. No deploy. Decisions in `red-team/DEPARTMENTAL-DECISIONS.md` (DD-52 to DD-59) are provisional and synthetic, awaiting the department.

## What was done

1. Market research (`MARKET-RESEARCH.md`, Fable model by a research subagent) and a capability assessment with a browser plan, sent to ChatGPT before any new function was built; ChatGPT approved all seven answers.
2. Gaps found and closed (17 defects, `DEFECT-REGISTER.md`): per-kind online tick, longer stays, room reassignment, versioned cancellation rules with refund preview, temple-side cancel and interruption, free and concession stays, booking-number end guard, public booking check, room features and day model, a Kannada stays page, a visible decline reason, duplicate names, and fifteen reports.
3. Eleven browser journeys on a clean golden environment, 146 checks, all passing (`TEST-MATRIX.md`).
4. Models: research by Fable (subagent); build and test by Sonnet 5.5 (the plan asked for Opus on the build; recorded substitution).

## Golden environment

Five people only (Girish DC, Meera EO, Arjun administrator, Lakshmi front desk, Ravi housekeeper and gate). Lakshmi was given the front-desk job and Ravi the housekeeper job through the EO's Users & Roles screen; no extra person was created. Accommodation was opened through Administrator, EO, DC. The disposable temples were removed afterwards.

## Answers to ChatGPT's decisions

Online tick, extension, reassignment, versioned cancellation, temple-side cancel, receipt series, public check, complimentary reporting, reports, outage and restart are done as above. Pilot cancellation defaults are DD-53. Day models, bed sales, deposits and limits are DD-55 to DD-58.

## Not done, said plainly

- An emergency-closure screen that lists every affected booking at once.
- Dedicated EO and DC dashboards beyond the waiting cards and the Ministry summary.
- Kannada on the staff screens and on report PDFs (the public stays page has Kannada).
- A rolling day does not change how nights are sold; it is stored and shown.
- Browser proof of isolation with Accommodation open at two temples (unit tests cover it).
- A no-show in the browser (needs a changed clock).

## Regression

Full server suite and type check results, and the replay of earlier phases, are in `REGRESSION.md`.
