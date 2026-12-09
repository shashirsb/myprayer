// Imagery and right-drawer browser checks against the local demo launcher (isolated development only).
//
// This used to be a separate copy of the drawer checks. It stopped being maintained when the staff portal layout was redesigned (5cc926b:
// full-page workflows, contextual drawers, docs/design/LAYOUT.md); that commit rewrote the checks in deploy/wave2/test-ui.mjs, which is what CI
// runs, and this copy kept asserting the removed /temple area drawers (4 of 8 checks failed from then on). It now runs the maintained checks
// from deploy/wave2/test-ui.mjs so there is one source of truth, with the same assertions CI uses.
//
// Usage: DEMO_URL=http://localhost:8090 CHROME_BIN=... node dev/browser/test-ui.mjs        the 8 imagery and drawer checks (desktop and mobile
//        sign-in, temple workspace drawer, deep link, Ministry drill-down, auditor lineage)
//        FULL=1 node dev/browser/test-ui.mjs                                              every check in the maintained suite (long: real windows)
// The script is copied next to this file for the run so that puppeteer-core resolves from server/node_modules, then removed.
import { spawnSync } from 'node:child_process';
import { copyFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../../deploy/wave2/test-ui.mjs', import.meta.url));
const copy = fileURLToPath(new URL('./.wave2-test-ui.run.mjs', import.meta.url));
const drawerChecks = ['sign-in imagery', 'temple workspace', 'deep link renders', 'ministry: district view', 'auditor: evidence list'];
copyFileSync(source, copy);
try {
  const env = { ...process.env, ...(process.env.FULL ? {} : { ONLY: process.env.ONLY ?? drawerChecks.join('|') }) };
  const run = spawnSync(process.execPath, [copy], { stdio: 'inherit', env });
  process.exitCode = run.status ?? 1;
} finally { rmSync(copy, { force: true }); }
