// Red Team Phase 4, journey 14: restart persistence. `node journey14.mjs save` records what the golden temple shows (receipts, totals, counts, deposits, a photo, public check, online funds);
// restart the stack (red-team/stop.sh, start.sh); `node journey14.mjs check` signs in again and compares everything.
import { launch, as, base, makeCheck, go, finish } from './lib4.mjs';
import { writeFileSync, readFileSync } from 'node:fs';
const mode = process.argv[2] ?? 'save'; const file = new URL('../../../../red-team/phase4/restart-snapshot.json', import.meta.url);
const results = [], errs = []; const check = makeCheck(results);
const b = await launch();
const eo = await as(b, 'eo', errs), lakshmi = await as(b, 'lakshmi', errs), arjun = await as(b, 'arjun', errs);
const body = p => p.evaluate(() => document.body.innerText);
const snap = async () => {
  await go(lakshmi, '/temple/donations'); const t = await body(lakshmi);
  const rid = await lakshmi.evaluate(() => [...document.querySelectorAll('a[href*="/receipts/"]')].map(a => a.getAttribute('href').split('/').pop())[0]);
  await go(lakshmi, `/temple/donations/receipts/${rid}`); const verifyHref = await lakshmi.evaluate(() => document.querySelector('[data-verify-ref] a')?.getAttribute('href') ?? '');
  const ver = verifyHref ? await lakshmi.evaluate(async h => (await fetch('/v1/public/receipts/verify?ref=' + h.split('/').pop())).json(), verifyHref) : null;
  await go(arjun, '/temple/hundi'); const hundi = await body(arjun);
  const open = await arjun.evaluate(() => [...new Set([...document.querySelectorAll('a[href*="/openings/"]')].map(a => a.getAttribute('href').split('/').pop().split('#')[0]))]);
  let photo = null; for (const id of open) { const r = await arjun.evaluate(async id => { const r = await fetch(`/temple/hundi/openings/${id}/image`, { cache: 'no-store' }); return { id, status: r.status, size: (await r.arrayBuffer()).byteLength }; }, id); if (r.status === 200) { photo = r; break; } }
  await go(arjun, '/temple/donations/reconcile'); const rec = await body(arjun);
  await go(eo, '/temple/donations/funds'); const funds = await body(eo);
  await go(eo, '/temple/donations/ledger'); const jr = await body(eo);
  const schedule = (await arjun.evaluate(() => document.querySelector('[data-hundi-schedule]')?.textContent ?? '')).replace(/\s+/g, ' ');
  const day = new Date().toISOString().slice(0, 10), fr = {};
  for (const k of ['receipts', 'methods', 'reconciliation', 'valuables', 'banking', 'ministry']) { await go(eo, `/temple/fund-reports?kind=${k}&from=${day.slice(0, 8)}01&to=${day}`); fr[k] = (await eo.evaluate(() => document.querySelector('[data-fund-report-table]')?.textContent ?? '')).replace(/\s+/g, ' ').slice(0, 4000); }
  return { schedule, fundReports: fr, count: (t.match(/(\d+) receipts?/) ?? [])[1], total: (t.match(/Total\s*₹([\d,.]+)/) ?? [])[1], verify: ver && { status: ver.status, number: ver.number, valid: ver.valid }, openings: open.length, photo, hundiBoxes: (hundi.match(/Box [A-Z0-9-]+/g) ?? []).length,
    unbanked: (rec.match(/not banked yet|Bank \d+ donations/g) ?? []).join('|'), onlineOn: (funds.match(/Online[^\n]*\n[^\n]*/g) ?? []).length, balanced: /The books balance/.test(jr) };
};
const now = await snap();
if (mode === 'save') { writeFileSync(file, JSON.stringify(now, null, 1)); console.log('saved', JSON.stringify(now)); check('R0 snapshot saved with receipts, counts, a photo and a verifiable receipt', Number(now.count) > 0 && now.openings > 0 && !!now.photo && now.verify?.valid === true && now.balanced, JSON.stringify(now)); }
else { const before = JSON.parse(readFileSync(file, 'utf8')); for (const k of Object.keys(before)) check(`R1 after the restart "${k}" is the same`, JSON.stringify(before[k]) === JSON.stringify(now[k]), JSON.stringify({ before: before[k], now: now[k] })); }
await finish(b, results, errs, `journey14-${mode}-report.json`, [/404 .*openings\/.*\/image/]);
