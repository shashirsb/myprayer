// Shared helpers for the Red Team Phase 10 (Cleanliness and sanitation) browser journeys. Evidence goes to red-team/phase10/.
import { mkdirSync, writeFileSync } from 'node:fs';
export * from '../phase8/lib8.mjs';
import { logins, pw, results, errs, wait, newPage, signIn, go, fullText, api } from '../phase8/lib8.mjs';
export const OUT10 = process.env.OUT ?? new URL('../../../../red-team/phase10/', import.meta.url).pathname;
for (const d of ['shots', 'evidence', 'pdf']) mkdirSync(OUT10 + d, { recursive: true });
export const shot = (p, n) => p.screenshot({ path: OUT10 + 'shots/' + n + '.png' });
// The employees the golden gets in Phase 10 (approved by ChatGPT: distinct employees, own role each). Synthetic names only.
export const people10 = {
  supervisor: { name: 'Rangaswamy Naik', login: 'syn-rangaswamy-naik', mobile: '9000000101', temp: 'Neem-Granite-Harbor-5521!', pass: 'Jasmine-Copper-Stream-8836!', roles: ['sanitation-administrator'] },
  attendant: { name: 'Savitha Poojary', login: 'syn-savitha-poojary', mobile: '9000000102', temp: 'Lotus-Willow-Ember-7013!', pass: 'Tulsi-Marble-River-4468!', roles: ['cleaning-attendant'] },
  attendant2: { name: 'Manjula Devi', login: 'syn-manjula-devi', mobile: '9000000103', temp: 'Banyan-Slate-Valley-2294!', pass: 'Peepal-Amber-Forest-6651!', roles: ['cleaning-attendant'] },
};
for (const [k, v] of Object.entries(people10)) { logins[k] = v.login; pw[k] = v.pass; }
export const must = (r, w) => { if (r.status >= 300) throw new Error(`${w}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json; };
export const finish10 = async (b, name) => { writeFileSync(OUT10 + `evidence/${name}-report.json`, JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 40) }, null, 1));
  console.log(`${results.filter(x => x.ok).length}/${results.length} passed; ${errs.length} unexpected console/network errors`); await b.close(); setTimeout(() => process.exit(0), 500); };
export const mongo = async () => { const { MongoClient } = await import('mongodb'); const c = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); return { c, db: c.db('myprayer_local_redteam') }; };
export const TEMPLE = 'TR-KARNATAKA-000001'; // the registry (public) code of the golden temple; its id is kar-tm999001
export { logins, pw, results, errs, wait, newPage, signIn, go, fullText, api };
// A synthetic JPEG made in the page (a coloured canvas, no real person), uploaded to the sanitation evidence route.
export const uploadPhoto = (p, query, seed = 1) => p.evaluate(async (query, seed) => {
  const c = document.createElement('canvas'); c.width = 640; c.height = 480; const x = c.getContext('2d');
  x.fillStyle = `hsl(${(seed * 47) % 360},40%,60%)`; x.fillRect(0, 0, 640, 480); x.fillStyle = '#fff'; for (let i = 0; i < 12; i++) x.fillRect((i * 53 + seed * 17) % 600, (i * 37) % 440, 30, 30);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  const r = await fetch('/v1/sanitation/evidence?' + new URLSearchParams(query), { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: blob });
  return { status: r.status, json: await r.json().catch(() => ({})) };
}, query, seed);
// The next quarter-hour (IST) at least 2 minutes away, as HH:MM, and the wait in ms until it has started.
export const nextSlot = () => { const ist = new Date(Date.now() + 5.5 * 3600e3); let m = ist.getUTCHours() * 60 + ist.getUTCMinutes() + 2; m = Math.ceil(m / 15) * 15;
  const wait = (m - (ist.getUTCHours() * 60 + ist.getUTCMinutes())) * 60e3 - ist.getUTCSeconds() * 1e3 + 5e3; return { time: String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'), wait }; };
export const sfx = Date.now().toString(36).slice(-5);
export const key = n => `p10-${n}-${sfx}`.slice(0, 40);
