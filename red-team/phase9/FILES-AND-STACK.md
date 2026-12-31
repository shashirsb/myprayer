# Phase 9: files expected to be modified, shared-file ownership and stack isolation

## Expected modified files (Phase 9)
Module-owned (no clash expected): server/src/heritage*.ts, fund-valuables.ts, funds-store.ts (Valuable type additions only), new restoration/suspension files heritage-restoration*.ts, heritage report pages/pdf (new heritage-reports*.ts), server/test/heritage*.test.ts, server/dev/red-team/phase9/*, red-team/phase9/*.
Shared (touch minimally, announce to Phase 10 before): module-catalogue.ts (heritage entry only), permission definitions (new heritage.* permissions appended), staff role definitions (Heritage Custodian, Asset Verification Officer rows appended), notification centre (new event kinds appended), common report/PDF generator (reports-pdf.ts: only if a heritage-specific layout needs a hook), dashboards (heritage tiles inside heritage-board.ts, not the shared shell), db indexes (new heritage collections' indexes appended in heritage code), red-team replay harness (new phase9 entries appended, no restructuring), DEPARTMENTAL-DECISIONS.md (appended in range DD-130..DD-199).
Not touched: navigation/app shell, shared workflow engines.

## Stack isolation (Phase 9)
Own Mongo 27317, ClickHouse 8423, server 8431, TLS 8432, object store on its own port and bucket, state dir red-team/.local-phase9, evidence red-team/phase9/, golden DB rebuilt from Phase 0-8 journeys on the Phase 8 snapshot (not shared). Phase 9 never runs reset/stop scripts that act on Phase 10's ports. New synthetic staff: Heritage Custodian and Asset Verification Officer with logins prefixed syn-heritage-.
Decision IDs: Phase 9 DD-130..DD-199; Phase 10 to use DD-200 and up (to be confirmed).
