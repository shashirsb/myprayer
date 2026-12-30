// Shared helpers for the Red Team Phase 8 (Calendar, rituals and seva) browser journeys. Evidence goes to red-team/phase8/.
import { mkdirSync, writeFileSync } from 'node:fs';
export * from '../phase7/lib7.mjs';
export { api, csvOf, parseCsv, money } from '../phase7/lib7b.mjs';
import { logins, pw, results, errs } from '../phase7/lib7.mjs';
export const OUT8 = process.env.OUT ?? new URL('../../../../red-team/phase8/', import.meta.url).pathname;
for (const d of ['shots', 'evidence', 'pdf']) mkdirSync(OUT8 + d, { recursive: true });
export const shot = (p, n) => p.screenshot({ path: OUT8 + 'shots/' + n + '.png' });
// The two employees the golden gets in Phase 8 (approved by ChatGPT): Chief Priest (ritual-lead) and Archaka (ritual-worker, the priest). Synthetic names only.
export const people8 = {
  chief: { name: 'Gopalakrishna Bhat', login: 'syn-gopalakrishna-bhat', mobile: '9000000081', temp: 'Saffron-Granite-Valley-4471!', pass: 'Tulsi-Marble-Harbor-9926!', roles: ['rituals-administrator'] },
  archaka: { name: 'Narasimha Joshi', login: 'syn-narasimha-joshi', mobile: '9000000082', temp: 'Conch-Willow-Ember-6038!', pass: 'Bilva-Copper-Stream-2753!', roles: ['ritual-worker'] },
};
for (const [k, v] of Object.entries(people8)) { logins[k] = v.login; pw[k] = v.pass; }
export const finish8 = async (b, name) => { writeFileSync(OUT8 + `evidence/${name}-report.json`, JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 40) }, null, 1));
  console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close(); setTimeout(() => process.exit(0), 500); };   // a journey's open database connection must not keep the process alive (it held the replay for 70 minutes)
