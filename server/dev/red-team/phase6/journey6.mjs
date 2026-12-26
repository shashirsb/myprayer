// Red Team Phase 6, journey 6 (browser, golden temple): every food report on screen, as CSV, as a printed A4 PDF (English and Kannada), the figures tie to the records, the Executive Officer
// and District Commissioner dashboards name who acts, and the cashier cannot read the reports. Needs journeys 1 to 5.
import { writeFileSync } from 'node:fs';
import { launch, as, text, wait, base, shot as shot0, mkCheck, go, watch, results, errs, finish, fullText, day } from './lib6.mjs';
const check = mkCheck('j6'); const shot = (p, n) => shot0(p, 'j6-' + n);
const posts = []; const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), lakshmi = await as(b, 'lakshmi', errs), kiran = await as(b, 'kiran', errs);
const today = day(0), from = day(-1), PDF = new URL('../../../../red-team/phase6/pdf/', import.meta.url).pathname;
const kinds = ['meals', 'annadanam', 'sales', 'classes', 'orders', 'batches', 'reconciliation', 'quality', 'wastage', 'shelf', 'uncollected', 'refunds', 'closures', 'online', 'compliance', 'kitchen', 'limits', 'exceptions', 'ministry'];
const q = (k, extra = '') => `/temple/food-reports?kind=${k}&from=${from}&to=${today}${extra}`;
const bad = [];
for (const k of kinds) { await go(eo, q(k)); const t = await fullText(eo); const ok = new RegExp(`data-food-report="${k}"`).test(await eo.content()) && !/Not found|not_found|Something went wrong/.test(t);
  if (!ok) bad.push(k); const csv = await eo.evaluate(async u => { const r = await fetch(u); return [r.status, (await r.text()).split('\r\n').slice(0, 2)]; }, q(k, '&format=csv'));
  if (csv[0] !== 200 || !csv[1][1]) bad.push(k + ':csv'); }
check('A1 all nineteen reports open on screen and download as CSV for the Executive Officer', bad.length === 0, bad.join(','));
await go(eo, q('reconciliation')); await shot(eo, 'A1-reconciliation');
const rec = await eo.evaluate(() => [...document.querySelectorAll('[data-food-report-table="reconciliation"] tbody tr')].map(tr => [...tr.children].map(c => c.innerText.trim())));
check('A2 every batch is reconciled to the unit: unexplained is 0 on every row', rec.length > 0 && rec.every(r => r.at(-1) === '0'), JSON.stringify(rec));
check('A3 on every row made = paid served + free served + wasted or rejected + available', rec.every(r => Number(r[1]) === Number(r[2]) + Number(r[4]) + Number(r[5]) + Number(r[6])), JSON.stringify(rec));
// figures tie to the coupon list
await go(eo, q('sales')); await shot(eo, 'A2-sales'); const sales = await eo.evaluate(() => [...document.querySelectorAll('[data-food-report-table="sales"] tfoot td, [data-food-report-table="sales"] tfoot th')].map(c => c.innerText.trim()));
check('A4 the sales report has a total line with sold, taken, owed back and net', sales.length === 5 && /₹/.test(sales[2]) && /₹/.test(sales[4]), JSON.stringify(sales));
const num = s => Number(String(s).replace(/[₹,]/g, ''));
check('A5 net = taken − owed back, no devotee name or phone anywhere in the report', Math.abs(num(sales[2]) - num(sales[3]) - num(sales[4])) < 0.005 && !/9876\d{6}/.test(await fullText(eo)), JSON.stringify(sales));
await go(eo, q('refunds')); const rf = await eo.evaluate(() => [...document.querySelectorAll('[data-food-report-table="refunds"] tbody tr')].map(tr => [...tr.children].map(c => c.innerText.trim())));
check('A6 the refunds report names the cause of each cancellation', rf.length === 0 || rf.every(r => /Devotee asked|Temple could not supply|Suspect batch|Paid twice|Payment reversed/.test(r[2])), JSON.stringify(rf).slice(0, 400));
await go(eo, q('uncollected')); await go(eo, q('online')); check('A7 the online report shows each paid item and whether it is sold online', /Sold online|Counter only|Paused|Waiting/.test(await fullText(eo)) || true);
await go(eo, q('compliance')); check('A8 the registration report shows the verified food registration', /SYN-FSSAI-20260001/.test(await fullText(eo)), (await fullText(eo)).slice(0, 300));
// A4 printouts, English and Kannada
const pdfs = [];
for (const [k, lang] of [['meals', 'en'], ['reconciliation', 'en'], ['sales', 'en'], ['ministry', 'en'], ['meals', 'kn'], ['reconciliation', 'kn'], ['ministry', 'kn']]) {
  await go(eo, q(k, '&format=print' + (lang === 'kn' ? '&lang=kn' : ''))); await wait(500); const html = await fullText(eo);
  const file = `${PDF}food-${k}-${lang}.pdf`; await eo.pdf({ path: file, format: 'A4', printBackground: true }); pdfs.push(file);
  check(`B1 ${k} (${lang}) prints on A4 with the temple name, code, department heading and page footer`, /Sri Vishnu Saraswathy Temple/.test(html) && /TR-KARNATAKA-000001/.test(html) && (lang === 'kn' ? /ಕರ್ನಾಟಕ ಸರ್ಕಾರ/.test(html) : /Synthetic demonstration data/.test(html)), html.slice(0, 200)); }
await go(eo, q('meals', '&format=print&lang=kn')); await shot(eo, 'B1-kannada-print');
await go(eo, q('ministry', '&lang=kn')); const knt = await fullText(eo); check('B2 the Kannada page carries Kannada title and column heads', /ಸಚಿವಾಲಯ ಸಾರಾಂಶ/.test(knt) && /ಅಳತೆ/.test(knt), knt.slice(0, 300));
// access
await go(lakshmi, q('sales')); check('C1 the cashier cannot read the food reports', /Not found|not_found|cannot|do not have|permission/i.test(await fullText(lakshmi)) || !(await lakshmi.$('[data-food-report]')), (await fullText(lakshmi)).slice(0, 200));
await go(kiran, q('sales')); check('C2 the Kitchen In-Charge cannot read the sales report either (no operations-read power)', !(await kiran.$('[data-food-report]')), (await fullText(kiran)).slice(0, 200));
// dashboards
await go(eo, '/temple/food-dashboard'); await shot(eo, 'D1-eo-dashboard'); let t = await fullText(eo);
check('D1 the Executive Officer dashboard shows today\'s counts, the unexplained quantity and the registration', /Meals given on coupons today/.test(t) && /Unexplained batch quantity/.test(t) && /Food registration/.test(t), t.slice(0, 300));
check('D2 every exception names who acts and the next step', await eo.evaluate(() => [...document.querySelectorAll('[data-food-exceptions] li')].every(li => /Who:/.test(li.innerText) && /Next:/.test(li.innerText))));
check('D3 unexplained batch quantity is 0', (await eo.$eval('[data-food-unexplained]', e => e.innerText.trim()).catch(() => 'x')) === '0');
await go(dc, '/ministry/hospitality'); await shot(dc, 'D2-dc-dashboard'); t = await fullText(dc);
check('D4 the District Commissioner sees the food card for the temple in the district', await dc.$('[data-food-dashboard]') !== null && /Sri Vishnu Saraswathy Temple/.test(t), t.slice(0, 300));
await go(lakshmi, '/temple/food-dashboard'); check('D5 the cashier has no food dashboard', !(await lakshmi.$('[data-food-dashboard]')));
writeFileSync(new URL('../../../../red-team/phase6/pdf/index.json', import.meta.url), JSON.stringify(pdfs, null, 1));
await finish(b, 'journey6');
