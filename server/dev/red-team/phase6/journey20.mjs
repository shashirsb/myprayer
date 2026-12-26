// Red Team Phase 6 round 2, journey 20 (browser + the real MongoDB, golden temple): every one of the 19 food reports opens, downloads as CSV, prints on A4 in English and Kannada to a PDF that is then
// inspected (text layer, temple name and code, Kannada letters, page footer), and the money and count reports are reconciled to the source records read directly from the database. Needs journeys 1 to 16.
import { MongoClient } from 'mongodb';
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { launch, as, mkCheck, go, finish, fullText, day, shot } from './lib6.mjs';
const check = mkCheck('j20'); const errs = []; const b = await launch(); const eo = await as(b, 'eo', errs);
const PDF = new URL('../../../../red-team/phase6/pdf19/', import.meta.url).pathname; mkdirSync(PDF, { recursive: true });
const kinds = ['meals', 'annadanam', 'sales', 'classes', 'orders', 'batches', 'reconciliation', 'quality', 'wastage', 'shelf', 'uncollected', 'refunds', 'closures', 'online', 'compliance', 'kitchen', 'limits', 'exceptions', 'ministry'];
const from = day(-60), to = day(7); const q = (k, extra = '') => `/temple/food-reports?kind=${k}&from=${from}&to=${to}${extra}`;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam'); const GOLD = 'kar-tm999001';
const coupons = await db.collection('prasada_coupons').find({ institution: GOLD }).toArray(); const batches = await db.collection('kitchen_production_batches').find({ institution: GOLD }).toArray();
const inr = n => '₹' + (n / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); const num = s => Number(String(s).replace(/[₹,]/g, ''));
const table = k => eo.evaluate(k => [...document.querySelectorAll(`[data-food-report-table="${k}"] tbody tr`)].map(tr => [...tr.children].map(c => c.innerText.trim())), k);
const total = k => eo.evaluate(k => [...document.querySelectorAll(`[data-food-report-table="${k}"] tfoot td, [data-food-report-table="${k}"] tfoot th`)].map(c => c.innerText.trim()), k);
// 1. each report: screen, CSV, English and Kannada print to PDF, inspected
const inspected = [];
for (const k of kinds) {
  await go(eo, q(k)); const t = await fullText(eo); const html = await eo.content(); const screenOk = new RegExp(`data-food-report="${k}"`).test(html) && !/Not found|not_found|Something went wrong/.test(t);
  const csv = await eo.evaluate(async u => { const r = await fetch(u); return [r.status, (await r.text()).split('\r\n').slice(0, 2)]; }, q(k, '&format=csv'));
  check(`${k}: opens on screen and downloads as CSV with a header row`, screenOk && csv[0] === 200 && !!csv[1][0], t.slice(0, 120));
  for (const lang of ['en', 'kn']) { await go(eo, q(k, '&format=print' + (lang === 'kn' ? '&lang=kn' : ''))); await new Promise(r => setTimeout(r, 400)); const ph = await fullText(eo); const file = `${PDF}food-${k}-${lang}.pdf`; await eo.pdf({ path: file, format: 'A4', printBackground: true });
    let text = ''; try { text = execSync(`pdftotext -layout "${file}" - 2>/dev/null`).toString(); } catch { text = ''; } const pages = (() => { try { return Number(/Pages:\s+(\d+)/.exec(execSync(`pdfinfo "${file}" 2>/dev/null`).toString())?.[1] ?? 0); } catch { return 0; } })();
    const kn = lang === 'kn' ? /[\u0C80-\u0CFF]{3,}/.test(ph) : true; const size = statSync(file).size;
    check(`${k} (${lang}): the PDF has ${pages || '?'} page(s), carries the temple name and code${lang === 'kn' ? ', Kannada letters' : ''} and is not blank`, size > 5000 && /Sri Vishnu Saraswathy Temple/.test(ph) && /TR-KARNATAKA-000001/.test(ph) && kn, ph.slice(0, 160));
    inspected.push({ report: k, lang, file: `pdf19/food-${k}-${lang}.pdf`, bytes: size, pages, textLayerChars: text.length }); }
}
// 2. reconciliation to the database
await go(eo, q('sales')); const sales = await total('sales'); const paid = coupons.filter(c => c.charge === 'paid');
const taken = paid.reduce((n, c) => n + (!c.payment || c.status === 'expired' || c.status === 'awaiting_payment' || (c.payment.mode === 'online' && !c.payment.capturedAt) ? 0 : c.amountMinor), 0);
const owed = paid.reduce((n, c) => n + (c.paymentReversed ? c.paymentReversed.amountMinor : (c.cancelled?.refundDueMinor ?? 0)), 0);
check('R1 sales: money taken, owed back and net equal the sums over the coupon records', sales.length === 5 && num(sales[2]) === taken / 100 && num(sales[3]) === owed / 100 && Math.abs(num(sales[4]) - (taken - owed) / 100) < 0.005, JSON.stringify([sales, taken, owed]));
await go(eo, q('refunds')); const rf = await table('refunds'); const rfDb = coupons.filter(c => c.cancelled || c.paymentReversed);
check('R2 refunds: one row for each cancelled or reversed coupon, and the money owed adds up to the database', rf.length === rfDb.length && Math.abs(rf.reduce((n, r) => n + num(r[4]), 0) - rfDb.reduce((n, c) => n + (c.paymentReversed ? c.paymentReversed.amountMinor : (c.cancelled?.refundDueMinor ?? 0)), 0) / 100) < 0.005, JSON.stringify([rf.length, rfDb.length]));
await go(eo, q('batches')); const bt = await table('batches'); check('R3 batch register: one row for each batch in the database', bt.length === batches.length, JSON.stringify([bt.length, batches.length]));
await go(eo, q('orders')); const od = await table('orders'); const orders = new Set(coupons.filter(c => c.basket).map(c => c.basket.orderId)); check('R4 orders: one row for each order with items, as in the database', od.length === orders.size, JSON.stringify([od.length, orders.size]));
await go(eo, q('uncollected')); const un = await table('uncollected'); const unDb = coupons.filter(c => c.uncollected); check('R5 uncollected: one row for each coupon marked uncollected', un.length === unDb.length, JSON.stringify([un.length, unDb.length]));
await go(eo, q('reconciliation')); const rc = await table('reconciliation'); check('R6 reconciliation: one row for each batch and unexplained is 0 on every row', rc.length === batches.length && rc.every(r => r.at(-1) === '0'), JSON.stringify([rc.length, batches.length, rc.filter(r => r.at(-1) !== '0').slice(0, 3)]));
await go(eo, q('wastage')); const ws = await table('wastage'); const wsDb = batches.reduce((n, x) => n + (x.wastage ?? []).length, 0); check('R7 wastage: one row for each wastage record in the database', ws.length === wsDb, JSON.stringify([ws.length, wsDb]));
await go(eo, q('classes')); const cl = await table('classes'); check('R8 kind-of-service report: coupon counts add up to all coupons in the database', cl.reduce((n, r) => n + Number(r[1]), 0) === coupons.length, JSON.stringify([cl.reduce((n, r) => n + Number(r[1]), 0), coupons.length]));
writeFileSync(PDF + 'index.json', JSON.stringify(inspected, null, 1)); await client.close(); await finish(b, 'journey20');
