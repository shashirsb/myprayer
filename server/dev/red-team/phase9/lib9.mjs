// Shared helpers for the Red Team Phase 9 (Jewellery and heritage) browser journeys. Evidence goes to red-team/phase9/. All dates are computed in IST at run time.
import { mkdirSync, writeFileSync } from 'node:fs';
import '../phase8/lib8.mjs';
export * from '../phase7/lib7.mjs';
export { api, csvOf, parseCsv, money } from '../phase7/lib7b.mjs';
import { logins, pw, results, errs } from '../phase7/lib7.mjs';
export const OUT9 = process.env.OUT ?? new URL('../../../../red-team/phase9/', import.meta.url).pathname;
for (const d of ['shots', 'evidence', 'pdf']) mkdirSync(OUT9 + d, { recursive: true });
export const shot = (p, n) => p.screenshot({ path: OUT9 + 'shots/' + n + '.png' });
// The employees the golden gets in Phase 9: a second Heritage Custodian (asset-custodian: the recorder never takes custody), and the Asset Verification Officer (asset-valuer: the independent checker). The Executive Officer (final seat at the golden temple) authorises. Synthetic names only.
export const people9 = {
  custodian: { name: 'Lalitha Hegde', login: 'syn-lalitha-hegde', mobile: '9000000091', temp: 'Peacock-Granite-Harbor-3341!', pass: 'Amethyst-Cedar-Valley-8820!', roles: ['asset-custodian'] },
  custodian3: { name: 'Devaraj Kamath', login: 'syn-devaraj-kamath', mobile: '9000000093', temp: 'Saffron-Harbor-Meadow-2281!', pass: 'Indigo-Temple-Lantern-6637!', roles: ['asset-custodian'] },
  verifier: { name: 'Mohan Prabhu', login: 'syn-mohan-prabhu', mobile: '9000000092', temp: 'Topaz-Willow-Summit-5517!', pass: 'Garnet-Marble-Stream-4406!', roles: ['asset-valuer'] },
};
for (const [k, v] of Object.entries(people9)) { logins[k] = v.login; pw[k] = v.pass; }
export const finish9 = async (b, name) => { writeFileSync(OUT9 + `evidence/${name}-report.json`, JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 40) }, null, 1));
  console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close(); setTimeout(() => process.exit(0), 500); };
