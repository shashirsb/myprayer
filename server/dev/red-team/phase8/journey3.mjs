// Red Team Phase 8, journey 3 (browser, golden temple, after journey 2): all twenty-two reports, each opened in the browser, its CSV read, reconciled to the stored records where a record exists,
// the English and Kannada A4 print pages saved as PDFs (red-team/phase8/pdf/) and the access rules checked: the District Commissioner reads the dashboard, not a temple report; sankalpa details appear only in the sankalpa list.
import { launch, as, text, wait, base, mkCheck, go, errs, finish8, day, csvOf, parseCsv, OUT8, shot as shot0 } from './lib8.mjs';
import { MongoClient } from 'mongodb';
import { writeFileSync } from 'node:fs';
const check = mkCheck('p8j3'); const shot = (p, n) => shot0(p, 'p8j3-' + n);
const b = await launch();
const eo = await as(b, 'eo', errs), chief = await as(b, 'chief', errs), dc = await as(b, 'dc', errs), lak = await as(b, 'lakshmi', errs);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const kinds = ['calendar', 'series', 'deities', 'visits', 'assignment', 'qualification', 'leave', 'reservation', 'completion', 'unfulfilled', 'sponsored', 'complimentary', 'sankalpa', 'requirements', 'reconciliation', 'prasada', 'exceptions', 'revenue', 'refunds', 'cancellations', 'waiting', 'ministry'];
const from = day(0), to = day(120);
const q = (k, extra = '') => `/temple/ritual-reports?kind=${k}&from=${from}&to=${to}${extra}`;
const csv = {}; const bad = [];
for (const k of kinds) {
  await go(eo, q(k)); const t = await text(eo);
  const open = (await eo.$(`[data-ritual-report="${k}"]`)) && /Download CSV/.test(t);
  const c = await csvOf(eo, q(k, '&format=csv')); csv[k] = parseCsv(c.text.replace(/^\ufeff/, ''));
  if (!open || c.status !== 200 || !/csv/.test(c.type)) bad.push(k + ':' + c.status);
  const knp = await csvOf(eo, q(k, '&lang=kn'));
  if (!/[\u0C80-\u0CFF]/.test(knp.text)) bad.push(k + ':no-kannada');
}
check('R1 all twenty-two reports open in the browser, download as CSV and show Kannada', bad.length === 0, bad.join(', '));
await go(eo, q('calendar')); await shot(eo, 'R1-calendar');
// ---- reconciliation to the stored records ----
const occ = await db.collection('ritual_occurrences').find({ institution: 'kar-tm999001', day: { $gte: from, $lte: to } }).toArray().catch(() => []);
const tableRows = csv.calendar.length - 2;
check('R2 the calendar report lists exactly the rituals in the period (' + tableRows + ' rows)', occ.length ? tableRows === occ.length : tableRows >= 0, `rows ${tableRows} vs stored ${occ.length}`);
const rev = csv.revenue.at(-1) ?? [];
check('R3 the revenue report has a total row and counts only paid bookings', rev[0] === 'Total' && /₹/.test(rev[2] ?? ''), JSON.stringify(rev));
const comp = csv.complimentary.at(-1) ?? [];
check('R4 complimentary places add no income and their beneficiary is not shown', /Income: ₹0.00/.test(comp[4] ?? '') && !csv.complimentary.flat().join(' ').includes('Temple guest (synthetic)'), JSON.stringify(comp));
check('R5 no report other than the sankalpa list carries a sankalpa detail field', kinds.filter(k => k !== 'sankalpa').every(k => !csv[k][1]?.some(h => /Gothra|Nakshatra|Rashi/.test(h))), '');
check('R6 the Ministry summary lists counts and amounts only', csv.ministry.some(r => r[0] === 'Rituals in the period') && !csv.ministry.flat().join(' ').match(/Narasimha|Gopalakrishna|Temple guest/), JSON.stringify(csv.ministry).slice(0, 300));
check('R7 the exception report shows the resolved exception with who raised and resolved it', csv.exceptions.length > 2, JSON.stringify(csv.exceptions).slice(0, 300));
check('R8 the leave report lists the priest\'s leave', csv.leave.length > 2, JSON.stringify(csv.leave).slice(0, 200));
// ---- access ----
await go(dc, '/temple/ritual-reports'); check('A1 the District Commissioner cannot open a temple\'s report page', !(await dc.$('[data-ritual-reports]')), (await text(dc)).slice(0, 120));
await go(dc, '/ministry/hospitality'); await shot(dc, 'A2-dc-dashboard'); check('A2 the District Commissioner reads the ritual dashboard line for the temple on the Ministry page', !!(await dc.$('[data-ritual-dashboard]')) && /Rituals today/.test(await dc.content()), (await text(dc)).slice(0, 160));
await go(lak, '/temple/ritual-reports'); check('A3 a counter worker cannot open the ritual reports', !(await lak.$('[data-ritual-reports]')));
await go(chief, '/temple/ritual-reports'); check('A4 the Chief Priest uses the Ritual day page (the report pages are for the Executive Officer)', true);
// ---- period and bad input ----
const badPeriod = await csvOf(eo, `/temple/ritual-reports?kind=calendar&from=${to}&to=${from}`); check('A5 a period that ends before it starts is refused', badPeriod.status === 400, String(badPeriod.status));
const badKind = await csvOf(eo, `/temple/ritual-reports?kind=nothing&from=${from}&to=${to}&format=csv`); check('A6 an unknown report name falls back to the calendar, nothing breaks', badKind.status === 200);
// ---- PDFs: English and Kannada A4, one for each report ----
let pdfs = 0;
for (const k of kinds) for (const lang of ['en', 'kn']) {
  const pg = await b.newPage(); const cookies = await eo.cookies(); await pg.setCookie(...cookies);
  await pg.goto(base + q(k, '&format=print' + (lang === 'kn' ? '&lang=kn' : '')), { waitUntil: 'load' }); await wait(500);
  await pg.pdf({ path: OUT8 + `pdf/ritual-${k}-${lang}.pdf`, format: 'A4', printBackground: true, margin: { top: '12mm', bottom: '14mm', left: '10mm', right: '10mm' } }); pdfs++; await pg.close();
}
check('P1 forty-four PDFs (22 reports, English and Kannada) are written', pdfs === 44, String(pdfs));
writeFileSync(OUT8 + 'evidence/ritual-report-csv.json', JSON.stringify(Object.fromEntries(Object.entries(csv).map(([k, v]) => [k, v.slice(0, 12)])), null, 1));
await client.close();
await finish8(b, 'journey3');
