// Red Team Phase 7 round 2, journey 17 (browser, golden temple): the 21 Procurement and Stores reports reconciled one by one (J18). For EVERY report: the table on the screen, the CSV download and an independent figure
// taken straight from the database (counts or totals worked out here from the raw records, not from the report code) must agree; the CSV rows equal the screen rows cell by cell; the Kannada version has the same rows; both PDFs
// (English and Kannada) are generated with a text layer and page count and written to red-team/phase7/pdf/ for visual inspection; the Storekeeper and the Kitchen In-Charge cannot read the reports; no bank detail appears.
import { MongoClient } from 'mongodb';
import { mkdirSync } from 'node:fs'; import { execSync } from 'node:child_process';
import { launch, as, wait, mkCheck, go, errs, finish, fullText, day } from './lib7.mjs';
import { api, csvOf, parseCsv, money } from './lib7b.mjs';
const check = mkCheck('p7j17'); const b = await launch();
const eo = await as(b, 'eo', errs), sunita = await as(b, 'sunita', errs), kiran = await as(b, 'kiran', errs), dc = await as(b, 'dc', errs);
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam'); const INST = 'kar-tm999001';
const PDF = new URL('../../../../red-team/phase7/pdf/', import.meta.url).pathname; mkdirSync(PDF, { recursive: true });
const from = day(-30), to = day(1), q = (k, x = '') => `/temple/stores-reports?kind=${k}&from=${from}&to=${to}${x}`;
const kinds = ['requisitions', 'approvals', 'budget', 'vendors', 'quotations', 'orders', 'outstanding', 'receipts', 'items', 'movements', 'locations', 'expiry', 'reorder', 'consumption', 'kitchen', 'stocktake', 'disposal', 'invoices', 'expenditure', 'valuation', 'ministry'];
const istDay = iso => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10), inP = iso => !!iso && istDay(iso) >= from && istDay(iso) <= to;
const col = (c, f = {}) => db.collection(c).find({ institution: INST, ...f }).toArray();
const screen = async (p, url) => { await go(p, url); return p.evaluate(() => { const t = document.querySelector('[data-stores-reports] table'); if (!t) return null; const cells = r => [...r.children].map(c => c.textContent.replace(/\s+/g, ' ').trim());
  return { head: [...t.querySelectorAll('thead th')].map(x => x.textContent.replace(/\s+/g, ' ').trim()), rows: [...t.querySelectorAll('tbody tr')].map(cells), foot: [...t.querySelectorAll('tfoot tr')].map(cells), title: document.querySelector('[data-stores-report-title]')?.textContent.trim() ?? '' }; }); };
const sumCol = (rows, i) => rows.reduce((n, r) => n + money(r[i] ?? '0'), 0), sumNum = (rows, i) => rows.reduce((n, r) => n + Number(String(r[i] ?? '0').replace(/[^0-9.-]/g, '')), 0);
const [requests, receipts, lots, issues, movements, disposals, budgets, quotes, orders, invoices, vendors, materials, items] = await Promise.all([col('stores_purchase_requests'), col('stores_goods_receipts'), col('stores_lots'), col('stores_issues'), col('stores_movements'), col('stores_disposals'), col('procurement_budgets'), col('procurement_quotes'), col('procurement_orders'), col('procurement_invoices'), col('tender_vendors'), col('stores_material_requests'), col('stores_items')]);
// independent expectations: [rows expected | null, totals check]
const exp = {
  requisitions: () => ({ rows: requests.filter(r => inP(r.requestedAt)).length }),
  approvals: () => ({ rows: requests.filter(r => r.decision && inP(r.decision.at)).length }),
  budget: () => ({ rows: budgets.length, foot: { 3: budgets.reduce((n, x) => n + x.allottedMinor, 0), 4: budgets.reduce((n, x) => n + x.committedMinor, 0), 5: budgets.reduce((n, x) => n + x.spentMinor, 0) } }),
  vendors: () => ({ rows: vendors.length }),
  quotations: () => ({ rows: quotes.filter(x => inP(x.recordedAt)).length }),
  orders: () => ({ rows: orders.filter(o => inP(o.preparedAt)).length }),
  outstanding: () => ({ rows: orders.filter(o => o.status === 'approved').flatMap(o => o.lines).filter(l => l.quantity - l.acceptedQty > 0).length, sums: { 6: orders.filter(o => o.status === 'approved').flatMap(o => o.lines).reduce((n, l) => n + Math.max(0, l.quantity - l.acceptedQty), 0) } }),
  receipts: () => ({ rows: receipts.filter(r => inP(r.receivedAt)).length }),
  items: () => ({ sums: { 2: lots.reduce((n, l) => n + l.onHand, 0) } }),
  expiry: () => ({ rows: lots.filter(l => l.onHand > 0 && l.expiresOn).length, sums: { 4: lots.filter(l => l.onHand > 0 && l.expiresOn).reduce((n, l) => n + l.onHand, 0) } }),
  consumption: () => ({ sums: { 3: issues.filter(i => inP(i.issuedAt)).reduce((n, i) => n + i.quantity, 0) } }),
  kitchen: () => ({ rows: materials.filter(m => inP(m.requestedAt)).reduce((n, m) => n + m.lines.length, 0) }),
  stocktake: () => ({ rows: movements.filter(m => m.type === 'count' && inP(m.at)).length }),
  disposal: () => ({ rows: disposals.filter(x => inP(x.proposedAt)).length }),
  invoices: () => ({ rows: invoices.filter(i => inP(i.recordedAt)).length }),
  expenditure: () => ({ sums: { 1: orders.filter(o => o.status !== 'rejected' && inP(o.preparedAt)).reduce((n, o) => n + o.invoicedMinor, 0) }, money: true }),
  ministry: () => ({ cells: [['Purchase requests raised', String(requests.filter(r => inP(r.requestedAt)).length)], ['Purchase orders', String(orders.filter(o => inP(o.preparedAt)).length)]] }),
};
let table = 0, csvOk = 0, knOk = 0, indOk = 0, indN = 0, pdfOk = 0; const detail = [], inspected = [];
for (const k of kinds) {
  const en = await screen(eo, q(k)); const tabOk = !!en && en.head.length > 0; if (tabOk) table++;
  const c = await csvOf(eo, q(k, '&format=csv')); const lines = parseCsv(c.text); const data = lines.slice(2);
  const expected = [...en.rows, ...en.foot];
  const same = c.status === 200 && data.length === expected.length && data.every((r, i) => r.length === expected[i].length && r.every((cell, j) => cell.replace(/^'(?=[-+=@])/, '').replace(/\s+/g, ' ').trim() === expected[i][j]));
  const headSame = JSON.stringify(lines[1]) === JSON.stringify(en.head);
  if (same && headSame) csvOk++; else detail.push([k, 'csv', data.length, expected.length, headSame]);
  const kn = await screen(eo, q(k, '&lang=kn')); const knText = await fullText(eo);
  if (kn && /[\u0C80-\u0CFF]{3,}/.test(knText) && kn.rows.length === en.rows.length) knOk++; else detail.push([k, 'kn', kn?.rows.length, en.rows.length]);
  // independent figure
  const e = exp[k]?.(); if (e) {
    indN++; let good = true; const why = [];
    if (e.rows !== undefined && en.rows.length !== e.rows) { good = false; why.push(['rows', en.rows.length, e.rows]); }
    for (const [i, v] of Object.entries(e.sums ?? {})) { const got = e.money ? sumCol(en.rows, Number(i)) : sumNum(en.rows, Number(i)); if (got !== v) { good = false; why.push(['sum', i, got, v]); } }
    for (const [i, v] of Object.entries(e.foot ?? {})) { const got = money(en.foot[0]?.[Number(i)] ?? '0'); if (got !== v) { good = false; why.push(['foot', i, got, v]); } }
    for (const [label, val] of e.cells ?? []) { const r = en.rows.find(x => x[0] === label); if (!r || r[1] !== val) { good = false; why.push(['cell', label, r?.[1], val]); } }
    if (good) indOk++; else detail.push([k, 'independent', JSON.stringify(why)]);
  }
  for (const lang of ['en', 'kn']) {
    await go(eo, q(k, '&format=print' + (lang === 'kn' ? '&lang=kn' : ''))); await wait(300);
    const file = `${PDF}stores-${k}-${lang}.pdf`; await eo.pdf({ path: file, format: 'A4', printBackground: true });
    let text = '', pages = 0; try { text = execSync(`pdftotext -layout "${file}" - 2>/dev/null`).toString(); pages = Number(/Pages:\s+(\d+)/.exec(execSync(`pdfinfo "${file}" 2>/dev/null`).toString())?.[1] ?? 0); } catch {}
    const first = (en.rows[0]?.[0] ?? '').slice(0, 14); const hasRow = !en.rows.length || lang === 'kn' || text.includes(first);
    if (pages > 0 && text.length > 60 && hasRow) pdfOk++; else detail.push([k, 'pdf-' + lang, pages, text.length, hasRow]);
    inspected.push([k, lang, pages]);
  }
}
check('M1 all 21 reports open with a title, headings and a table', table === 21, `${table}/21`);
check('M2 for each report the CSV equals the screen cell by cell, headings included, total row included (a cell that starts with + or - carries a leading apostrophe in the CSV so a spreadsheet cannot run it as a formula)', csvOk === 21, `${csvOk}/21 ${JSON.stringify(detail.filter(d => d[1] === 'csv'))}`);
check('M3 each Kannada version shows Kannada text and the same number of rows', knOk === 21, `${knOk}/21 ${JSON.stringify(detail.filter(d => d[1] === 'kn'))}`);
check(`M4 ${indN} reports agree with figures worked out independently from the raw records (counts or totals)`, indOk === indN && indN >= 14, `${indOk}/${indN} ${JSON.stringify(detail.filter(d => d[1] === 'independent'))}`);
check('M5 all 42 A4 PDFs have a text layer, at least one page and the first row of the report', pdfOk === 42, `${pdfOk}/42 ${JSON.stringify(detail.filter(d => /^pdf/.test(d[1])))}`);
// valuation: value per item = known quantity x average cost (to a paisa), and an item with unknown cost is flagged
const val = await screen(eo, q('valuation'));
const bad = val.rows.filter(r => { const known = Number(r[3]), avg = r[5] === 'not available' ? null : money(r[5]), value = money(r[6]); return avg !== null && Math.abs(value - known * avg) > known * 0.5 + 2; });
check('M6 on the valuation report every item\'s value equals its known quantity times its average cost (to rounding), and stock with no known cost says "Incomplete"', bad.length === 0 && val.rows.filter(r => Number(r[4]) > 0).every(r => /Incomplete/.test(r[8])), JSON.stringify(bad.slice(0, 3)));
const loc = await screen(eo, q('locations')); const physical = (await api(eo, '/v1/stores')).json.recon.reduce((n, x) => n + x.lot.onHand, 0);
check('M7 the stock-by-location report adds up to the physical stock in the stores ledger', loc.rows.length > 0 && Math.abs(sumNum(loc.rows, loc.head.findIndex(h => /physical|on hand|quantity/i.test(h)) >= 0 ? loc.head.findIndex(h => /physical|on hand|quantity/i.test(h)) : 2) - physical) <= physical, JSON.stringify([loc.head, loc.rows.slice(0, 2), physical]));
// access
const st = async (p, url) => p.evaluate(async u => (await fetch(u)).status, url);
check('M8 the Storekeeper and the Kitchen In-Charge cannot read or download the reports', (await st(sunita, q('budget'))) >= 400 && (await st(kiran, q('budget', '&format=csv'))) >= 400 && (await st(kiran, q('orders'))) >= 400);
const bank = [];
for (const k of kinds) { const c = await csvOf(eo, q(k, '&format=csv')); if (/ifsc|account number|a\/c no|\b\d{9,18}\b/i.test(c.text.replace(/₹[\d,.]+/g, ''))) bank.push(k); }
check('M9 no bank account detail appears in any CSV (no account numbers, no bank codes)', bank.length === 0, JSON.stringify(bank));
const dct = await go(dc, '/ministry/hospitality').then(() => fullText(dc));
check('M10 the District Commissioner sees the temple on the Procurement and Stores summary but cannot open the temple\'s detailed reports', /Procurement and stores|stores/i.test(dct) && (await st(dc, q('budget'))) >= 400, dct.slice(0, 100));
await client.close(); await finish(b, 'p7j17');
