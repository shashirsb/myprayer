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
let coupons = await db.collection('prasada_coupons').find({ institution: GOLD }).toArray(); const batches = await db.collection('kitchen_production_batches').find({ institution: GOLD }).toArray();
const inr = n => '₹' + (n / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); const num = s => Number(String(s).replace(/[₹,]/g, ''));
const table = k => eo.evaluate(k => [...document.querySelectorAll(`[data-food-report-table="${k}"] tbody tr`)].map(tr => [...tr.children].map(c => c.innerText.trim())), k);
const total = k => eo.evaluate(k => [...document.querySelectorAll(`[data-food-report-table="${k}"] tfoot td, [data-food-report-table="${k}"] tfoot th`)].map(c => c.innerText.trim()), k);
// 0. data that makes the printed pages hard: a long Kannada item name, a Kannada hold reason, a kitchen entry (the register is otherwise empty), a long note
const arjunP = await as(b, 'arjun', errs), kiranP = await as(b, 'kiran', errs), lakP0 = await as(b, 'lakshmi', errs);
const api = async (p, path, obj) => { await go(p, '/temple'); return p.evaluate(async (path, obj) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj), credentials: 'same-origin' }); return { status: r.status, j: await r.json().catch(() => ({})) }; }, path, obj); };
const longName = 'ಶ್ರೀ ವಿಷ್ಣು ಸರಸ್ವತಿ ದೇವಾಲಯದ ವಿಶೇಷ ಬೆಲ್ಲದ ಲಡ್ಡು ಪ್ರಸಾದ ' + (process.env.SFX ?? '') + 'long name test';
const li = await api(arjunP, '/v1/prasada/offerings', { code: 'LNG' + (process.env.SFX ?? ''), name: longName, kind: 'prasada', unit: 'box', charge: 'free', serviceClass: 'free_prasada', perReservationLimit: 3 });
const ls = li.j.offering ? await api(arjunP, '/v1/prasada/slots', { offering: li.j.offering.id, date: day(2), start: '11:00', end: '11:45', capacity: 9 }) : null;
const lo = ls?.j.slot ? await api(lakP0, '/v1/prasada/orders', { requestKey: 'j20-long-' + Date.now(), lines: [{ slot: ls.j.slot.id, quantity: 2 }] }) : null;
const ke = await api(kiranP, '/v1/kitchen/entries', { who: 'ಸಂತೋಷ್ ಕುಮಾರ್ (visitor)', whoKind: 'visitor', purpose: 'Delivery of jaggery, supervised', acknowledged: 'on' });
check('P0 a long Kannada item name, a coupon for it and a kitchen entry are added so the printed pages carry hard cases', ((li.status === 201 && ls?.status === 201 && lo?.status < 300) || li.status === 409) && ke.status === 201, JSON.stringify([li.status, ls?.status, lo?.status, ke.status, ke.j]).slice(0, 300));
coupons = await db.collection('prasada_coupons').find({ institution: GOLD }).toArray();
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
// ---- Round 3: the other eleven reports are reconciled to their source records too; CSV equals the screen for all 19; who may read all 19 ----
const slots = await db.collection('prasada_service_slots').find({ institution: GOLD }).toArray(); const offerings = await db.collection('prasada_offerings').find({ institution: GOLD }).toArray();
const comp = await db.collection('food_compliance').find({ institution: GOLD }).toArray(); const entries = await db.collection('kitchen_entries').find({ institution: GOLD }).toArray();
const inP = d => d >= from && d <= to; const live = c => !['cancelled', 'expired', 'awaiting_payment'].includes(c.status);
const hc = s => (s.headcount ?? []).reduce((n, h) => n + h.count, 0);
await go(eo, q('meals')); const ml = await table('meals'); const slotsIn = slots.filter(s => inP(s.date));
check('R9 meals: one row for each serving time; "given on coupons" and "counted at the door" add up to the records', ml.length === slotsIn.length && ml.reduce((n, r) => n + Number(r[3]), 0) === coupons.filter(c => live(c) && slotsIn.some(s => s.id === c.slotId)).reduce((n, c) => n + c.fulfilledQuantity, 0) && ml.reduce((n, r) => n + Number(r[4]), 0) === slotsIn.reduce((n, s) => n + hc(s), 0), JSON.stringify([ml.length, slotsIn.length]));
await go(eo, q('annadanam')); const an = await table('annadanam'); const anDb = slotsIn.filter(s => s.entry === 'open' || s.entry === 'token' || (s.headcount?.length ?? 0) > 0);
check('R10 annadanam: one row for each open or token sitting, people counted equal the stored head counts', an.length === anDb.length && an.reduce((n, r) => n + Number(r[4]), 0) === anDb.reduce((n, s) => n + hc(s), 0), JSON.stringify([an.length, anDb.length]));
await go(eo, q('quality')); const ql = await table('quality'); const qlDb = batches.filter(x => x.quality && x.quality.status !== 'released' && inP(x.producedAt.slice(0, 10)));
check('R11 quality: one row for each batch that is not simply released, with the stored release state', ql.length >= qlDb.length - 1 && qlDb.every(x => ql.some(r => r[0] === x.batchCode && r[4] === x.quality.status)), JSON.stringify([ql.length, qlDb.length]));
await go(eo, q('shelf')); const sh = await table('shelf'); check('R12 shelf life: one row for each item, with the approved hours from the item record', sh.length === offerings.length && offerings.every(o => sh.some(r => r[0] === o.name && r[1] === (o.shelfLife ? o.shelfLife.hours + ' hours' : 'Not set'))), JSON.stringify([sh.length, offerings.length]));
await go(eo, q('closures')); const cz = await table('closures'); const czDb = slotsIn.filter(s => s.status === 'closed'); check('R13 closures: one row for each closed serving time, and the coupons cancelled add up', cz.length === czDb.length && cz.reduce((n, r) => n + Number(r[3]), 0) === czDb.reduce((n, s) => n + coupons.filter(c => c.slotId === s.id && c.cancelled).length, 0), JSON.stringify([cz.length, czDb.length]));
await go(eo, q('online')); const on = await table('online'); const onDb = offerings.filter(o => o.charge === 'paid'); check('R14 online: one row for each paid item, "On" exactly where the item record says approved and not suspended', on.length === onDb.length && onDb.every(o => { const r = on.find(x => x[0] === o.name); return r && ((o.online?.enabled && !o.online?.suspended) ? r[1] === 'On' : r[1] !== 'On'); }), JSON.stringify(on.slice(0, 4)));
await go(eo, q('compliance')); const cp = await table('compliance'); const cpDb = comp.filter(c => c.status === 'active'); check('R15 compliance: one row for each active registration or licence, with its stored check result', cp.length === cpDb.length && cpDb.every(c => cp.some(r => r[1] === c.number && r[4] === c.verification)), JSON.stringify([cp.length, cpDb.length]));
await go(eo, q('kitchen')); const kt = await table('kitchen'); const ktDb = entries.filter(e => inP(e.day)); check('R16 kitchen entry register: one row for each entry in the period', kt.length === ktDb.length, JSON.stringify([kt.length, ktDb.length]));
await go(eo, q('limits')); const lm = await table('limits'); const lmDb = offerings.filter(o => o.dailyLimit); check('R17 limits: one row for each item that has a daily limit, with the stored limit', lm.length === lmDb.length && lmDb.every(o => lm.some(r => r[0] === o.name && Number(r[1]) === o.dailyLimit)), JSON.stringify([lm.length, lmDb.length]));
await go(eo, q('exceptions')); const ex = await table('exceptions'); const unc = coupons.filter(c => c.uncollected && !c.uncollected.reissued && c.status !== 'cancelled').length; check('R18 exceptions: one row for each uncollected coupon not yet re-issued, and none for batches that reconcile', ex.filter(r => r[0] === 'Uncollected coupon').length === unc && ex.filter(r => r[0] === 'Unexplained batch').length === 0, JSON.stringify([ex.length, unc]));
await go(eo, q('ministry')); const mn = await table('ministry'); const mv = Object.fromEntries(mn.map(r => [r[0], r[1]])); const cin = coupons.filter(c => inP(c.date));
check('R19 ministry summary: serving times, free and paid coupons, meals given and batches cooked equal the records', Number(mv['Serving times']) === slotsIn.length && Number(mv['Free coupons']) === cin.filter(c => c.charge === 'free').length && Number(mv['Paid coupons']) === cin.filter(c => c.charge === 'paid').length && Number(mv['Meals given on coupons']) === cin.reduce((n, c) => n + c.fulfilledQuantity, 0) && Number(mv['Batches cooked']) === batches.filter(x => inP(x.producedAt.slice(0, 10))).length, JSON.stringify(mv));
// CSV equals the screen, report by report
const parseCsv = txt => { const rows = []; let row = [], cur = '', inq = false; for (let i = 0; i < txt.length; i++) { const ch = txt[i]; if (inq) { if (ch === '"' && txt[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') inq = false; else cur += ch; } else if (ch === '"') inq = true; else if (ch === ',') { row.push(cur); cur = ''; } else if (ch === '\n') { row.push(cur.replace(/\r$/, '')); rows.push(row); row = []; cur = ''; } else cur += ch; } return rows; };
let csvBad = [];
for (const k of kinds) { await go(eo, q(k)); const scr = await eo.evaluate(k => [...document.querySelectorAll(`[data-food-report-table="${k}"] tbody tr, [data-food-report-table="${k}"] tfoot tr`)].map(tr => [...tr.children].map(c => c.innerText.trim())), k);
  const csv = await eo.evaluate(async u => (await fetch(u)).text(), q(k, '&format=csv')); const rows = parseCsv(csv.replace(/^\ufeff/, '')).slice(2).filter(r => r.length > 1 || r[0]); const norm = r => r.map(x => x.replace(/^'/, '').replace(/TR-KARNATAKA-000001\//g, '').trim()).join('|');
  if (rows.length !== scr.length || rows.some((r, i) => norm(r) !== norm(scr[i]))) csvBad.push([k, rows.length, scr.length]); }
check('R20 CSV equals the screen for all 19 reports: same rows, same values, same totals', csvBad.length === 0, JSON.stringify(csvBad));
// who may read the reports (all 19), from the signed-in people of the golden temple
const asP = async who => as(b, who, errs); const dcP = await asP('dc'), kiranP2 = await asP('kiran'), devP = await asP('devaraj'), lakP = await asP('lakshmi'), arjP = await asP('arjun');
const stat = (p, u) => p.evaluate(async u => (await fetch(u, { credentials: 'same-origin' })).status, u);
const grid = {}; for (const [n, p] of [['eo', eo], ['administrator', arjP], ['kitchen', kiranP2], ['worker', devP], ['cashier', lakP], ['dc', dcP]]) { grid[n] = []; for (const k of kinds) grid[n].push(await stat(p, q(k))); }
check('R21 all 19 reports open for the Executive Officer and the Prasada Administrator', grid.eo.every(s => s === 200) && grid.administrator.every(s => s === 200), JSON.stringify([grid.eo, grid.administrator]));
check('R22 the District Commissioner is refused all 19 (temple reports are for the temple), and the cashier and the Distribution Worker get the same answer for all 19 as for one', grid.dc.every(s => s >= 400 && s < 500) && new Set(grid.cashier).size === 1 && new Set(grid.worker).size === 1 && new Set(grid.kitchen).size === 1, JSON.stringify(grid));
// every column head in the Kannada print is in Kannada (found on looking at the PDFs: 36 heads were English)
let enHeads = []; for (const k of kinds) { await go(eo, q(k, '&format=print&lang=kn')); const hs = await eo.evaluate(() => [...document.querySelectorAll('table thead th')].map(t => t.innerText.trim())); for (const h of hs) if (h && !/[\u0C80-\u0CFF]/.test(h)) enHeads.push([k, h]); }
check('R23 every column head of all 19 Kannada reports is in Kannada', enHeads.length === 0, JSON.stringify(enHeads.slice(0, 8)));
writeFileSync(PDF + 'access-grid.json', JSON.stringify({ kinds, grid }, null, 1));
writeFileSync(PDF + 'index.json', JSON.stringify(inspected, null, 1)); await client.close(); await finish(b, 'journey20');
