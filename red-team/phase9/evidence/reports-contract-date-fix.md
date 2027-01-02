# reports-ui-contract: date dependence (D9-8)

Original failure, full suite run on 2027-01-01 (first of the month; same failure on main 81c4afe8 that day):
```
5550-# Subtest: reports: each role keeps every page, form, field, choice and link it had before the redesign
5551:not ok 912 - reports: each role keeps every page, form, field, choice and link it had before the redesign
5552-  ---
5553-  duration_ms: 2703.672021
5554-  type: 'test'
5555-  location: '/home/user/p9/server/test/reports-ui-contract.test.ts:71:1'
5556-  failureType: 'testCodeFailure'
5557-  error: |-
5558-    A role lost or gained a function (a decision for Shashi):
5559-    executive officer lost a link: /temple/reports/report.csv?report=summary&module=all&from={month}&to={today}
5560-    executive officer of another temple lost a link: /temple/reports/report.csv?report=summary&module=all&from={month}&to={today}
5561-    appointed administrator lost a link: /temple/reports/report.csv?report=summary&module=all&from={month}&to={today}
5562-    accountant lost a link: /temple/reports/report.csv?report=summary&module=all&from={month}&to={today}
5563-    accountant of another temple lost a link: /temple/reports/report.csv?report=summary&module=all&from={month}&to={today}
```

Root cause: the recorded addresses use {today} and {month}; on the 1st both are the same date so the test's normaliser collapsed {month} into {today} and the recorded links were 'lost'. The harness clock followed the real date. Fix: the test world's clock is pinned to a mid-month day (REPORTS_CONTRACT_DATE overrides); no assertion weakened, no production code changed.

After the fix (same day, 2027-01-01 = first of month and year boundary, real date): pass 1 fail 0 (run in this thread).
Overrides: override 2026-12-31: # pass 1 # fail 0 ;override 2027-06-17: # pass 1 # fail 0 ;override 2027-02-28: # pass 1 # fail 0 ;
Not a supported case: pinning the test to a 1st on purpose reproduces the collapse, by design of the recorded fixture.
