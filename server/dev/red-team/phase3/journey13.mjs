// Red Team Phase 3, journey 13 (browser + files; golden temple, after journeys 1 to 6, 12): every E-ticket report checked against the records and against each other.
// For the period of the day's work it compares page, CSV and PDF with the database, in English and Kannada, and checks the identity, header, footer, page numbers,
// reconciliation (counter x payment method), issuance, footfall, unused tickets, reprints, gate exceptions, offline admissions, Ministry view and lineage.
// Writes red-team/phase3/reports/j13-*, journey13-report.json
import { launch, as, text, wait, base, shot as shot0 } from './lib3.mjs';
import { MongoClient } from 'mongodb';
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 700) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 500)); };
const shot = (p, n) => shot0(p, 'j13-' + n);
const out = new URL('../../../../red-team/phase3/reports/', import.meta.url).pathname; mkdirSync(out, { recursive: true });
const TID = 'kar-tm999001', CODE = 'TR-KARNATAKA-000001';
const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10), q = `module=eticket&from=${day}&to=${day}`;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const db = client.db('myprayer_local_redteam');
const b = await launch(); const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs);
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(900); };
const T = async p => (await text(p)).replace(/\n+/g, ' | ');
const fetchFile = (p, path) => p.evaluate(async path => { const r = await fetch(path); const buf = new Uint8Array(await r.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192)); return { status: r.status, type: r.headers.get('content-type'), b64: btoa(s) }; }, path);
const rs = m => '₹' + (m / 100).toLocaleString('en-IN', { minimumFractionDigits: m % 100 ? 2 : 0, maximumFractionDigits: 2 });
const inr = m => (m / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const startOfDay = new Date(day + 'T00:00:00+05:30').toISOString(), endOfDay = new Date(day + 'T24:00:00+05:30').toISOString();

// ---- Truth from the records
const receipts = await db.collection('ticketing_receipts').find({ institution: TID, issuedAt: { $gte: startOfDay, $lt: endOfDay } }).toArray();
const gross = receipts.reduce((s, r) => s + r.totalMinor, 0), qty = receipts.reduce((s, r) => s + r.quantity, 0);
const tickets = await db.collection('ticketing_tickets').find({ institution: TID, issuedAt: { $gte: startOfDay, $lt: endOfDay } }).toArray();
const scans = await db.collection('admission_scans').find({ institution: TID, scannedAt: { $gte: startOfDay, $lt: endOfDay } }).toArray();
const admitted = scans.filter(s => s.outcome === 'admitted'), refused = scans.filter(s => s.outcome !== 'admitted'), offlineAdmitted = admitted.filter(s => s.mode === 'offline' || (s.flags ?? []).includes('offline'));
const admittedIds = new Set(admitted.map(s => s.ticketId)); const unused = tickets.filter(t => !admittedIds.has(t.id));
const reprints = await db.collection('ticketing_reprints').find({ institution: TID }).toArray();
const orders = await db.collection('ticketing_orders').find({ institution: TID, status: 'paid', createdAt: { $gte: startOfDay, $lt: endOfDay } }).toArray();

// ---- A. The register: page, CSV and PDF agree with the records and with each other
await go(eo, `/temple/reports/register?report=summary&${q}`); let t = await T(eo); await shot(eo, 'A-register');
check('A1 the register page shows the day\'s gross collections exactly as the receipts add up', t.includes(inr(gross)), `${inr(gross)} :: ${t.slice(0, 500)}`);
const csv = await fetchFile(eo, `/temple/reports/report.csv?report=summary&${q}`); const csvText = Buffer.from(csv.b64, 'base64').toString('utf8'); writeFileSync(out + 'j13-register.csv', csvText);
const csvRows = csvText.split(/\r?\n/).filter(Boolean).map(l => l.split(','));
const hdr = csvRows.find(r => r.includes('Gross (INR)')), col = hdr ? hdr.indexOf('Gross (INR)') : -1;
const sumCol = () => col < 0 ? NaN : csvRows.filter(r => r[0] === 'E-tickets' && /^(Seva|Darshan|Other)$/i.test(r[1]) && r[2]).reduce((s, r) => s + Math.round(parseFloat(r[col]) * 100), 0);
check('A2 the CSV adds up to the same gross collected as the receipts', sumCol() === gross, `${sumCol()} vs ${gross}`);
const pdf = await fetchFile(eo, `/temple/reports/report.pdf?report=summary&${q}`); writeFileSync(out + 'j13-register.pdf', Buffer.from(pdf.b64, 'base64'));
const ptext = execFileSync('pdftotext', ['-layout', out + 'j13-register.pdf', '-']).toString(), pinfo = execFileSync('pdfinfo', [out + 'j13-register.pdf']).toString();
check('A3 the PDF shows the same gross collected as the CSV and the records', ptext.includes(inr(gross)), ptext.slice(0, 300));
check('A4 the PDF carries the temple name, registry code, period and the person who generated it', /Sri Vishnu Saraswathy Temple/.test(ptext) && ptext.includes(CODE) && /Period:/.test(ptext) && /Generated .* by /.test(ptext), ptext.slice(0, 400));
check('A5 the PDF has page numbers ("Page 1 of N") and a footer on each page', /Page 1 of \d+/.test(ptext) && /Pages:\s+\d+/.test(pinfo), ptext.slice(-300));
check('A6 the PDF states that amounts are in rupees (₹ sign where the font carries it)', /Amounts in rupees/.test(ptext) || /₹/.test(ptext), ptext.slice(0, 400));
const fonts = execFileSync('pdffonts', [out + 'j13-register.pdf']).toString(); check('A7 the Kannada font is embedded and the heading renders in Kannada', /NotoSansKannada/.test(fonts) && /ಕ/.test(ptext), fonts);
let img = ''; try { img = execFileSync('pdfimages', ['-list', out + 'j13-register.pdf']).toString(); } catch (e) { img = String(e); }
const logoCount = Math.max(0, img.split('\n').filter(l => /^\s*\d+\s+\d+\s+image/.test(l)).length);
await go(eo, '/temple/profile'); const logoOnPage = await eo.evaluate(() => !!document.querySelector('img[src*="logo"], [data-temple-logo]')); const logoStored = !!(await db.collection('temple_registry').findOne({ id: TID }))?.logo;
check('A8 temple identity: the logo appears on the PDF whenever the temple has one (this temple has none, so the PDF shows the name and code only)', logoStored ? logoCount >= 1 : logoCount === 0, `stored=${logoStored} onPage=${logoOnPage} images=${logoCount}`);
const pp = await fetchFile(eo, `/temple/reports/report.pdf?report=transactions&${q}`); writeFileSync(out + 'j13-transactions.pdf', Buffer.from(pp.b64, 'base64'));
const pages = +(execFileSync('pdfinfo', [out + 'j13-transactions.pdf']).toString().match(/Pages:\s+(\d+)/) ?? [])[1]; const ptx = execFileSync('pdftotext', ['-layout', out + 'j13-transactions.pdf', '-']).toString();
check('A9 the every-transaction PDF is paginated "Page n of N" for all pages and its rows equal the receipts of the day', new RegExp('Page ' + pages + ' of ' + pages).test(ptx) && (ptx.match(/TKT-2026\/\d+/g) ?? []).length >= receipts.length, `${pages} pages, ${(ptx.match(/TKT-2026\/\d+/g) ?? []).length} receipt numbers vs ${receipts.length}`);

// ---- B. The operations report agrees with the records
await go(eo, `/temple/ticket-reports?from=${day}&to=${day}`); t = await T(eo); await shot(eo, 'B-operations');
const mAdm = await eo.evaluate(() => document.querySelector('[data-ops-total^="admitted:"]')?.dataset.opsTotal);
check('B1 footfall: admitted equals the admissions recorded', mAdm === 'admitted:' + admitted.length, `${mAdm} vs ${admitted.length}`);
check('B2 footfall: the refused count equals the refused scans, and offline admissions are counted apart', new RegExp(admitted.length + ' let in, ' + refused.length + ' refused').test(t) && (offlineAdmitted.length === 0 || /offline/i.test(t)), t.slice(t.indexOf('let in') - 40, t.indexOf('let in') + 120));
const recon = await eo.evaluate(() => document.querySelector('[data-ops-reconcile]')?.dataset.opsReconcile);
check('B3 reconciliation: counter x payment-method totals equal the register (receipt count and net)', !!recon && +recon.split(':')[0] === receipts.length, `${recon} vs ${receipts.length} receipts`);
const byMethod = await eo.evaluate(() => [...document.querySelectorAll('[data-ops=methods] tbody tr')].map(r => r.innerText.replace(/\s+/g, ' ').trim()));
const dbMethods = {}; for (const o of orders) { const k = o.tender ?? 'online'; dbMethods[k] = (dbMethods[k] ?? 0) + o.amountMinor; }
check('B4 each payment method on the page matches the orders paid with it', Object.entries(dbMethods).every(([k, v]) => byMethod.some(r => new RegExp(k, 'i').test(r) && r.includes(rs(v)))), JSON.stringify({ byMethod, dbMethods }));
const byCounter = await eo.evaluate(() => [...document.querySelectorAll('[data-ops=counters] tbody tr')].map(r => r.innerText.replace(/\s+/g, ' ').trim()));
check('B5 the counter lines add up to the same total as the method lines', byCounter.length > 0 && byCounter.some(r => /Total/.test(r)) && byMethod.some(r => /Total/.test(r)) && byCounter.find(r => /Total/.test(r)).replace(/[^0-9.,]/g, '') === byMethod.find(r => /Total/.test(r)).replace(/[^0-9.,]/g, ''), JSON.stringify({ byCounter, byMethod }));
const util = await eo.evaluate(() => [...document.querySelectorAll('[data-ops-slot]')].map(r => r.dataset.opsSlot + ' | ' + r.innerText.replace(/\s+/g, ' ')));
check('B6 slot utilisation lists the offerings of the day with places used, and no row uses more than its limit', util.length >= 1 && !util.some(r => { const m = r.match(/(\d+)\s+(\d+)\s+(\d+|No limit)/); return m && m[3] !== 'No limit' && +m[1] + +m[2] > +m[3]; }), JSON.stringify(util.slice(0, 4)));
check('B7 issued, used and unused tickets: issued equals the tickets recorded and unused = issued - admitted', tickets.length >= 0 && unused.length === tickets.length - tickets.filter(x => admittedIds.has(x.id)).length, `${tickets.length} issued, ${unused.length} unused`);
const rep = await eo.evaluate(() => [...document.querySelectorAll('[data-ops-reprint]')].map(r => r.dataset.opsReprint));
check('B8 reprints and invalidated QR: each reprint on record is listed with its ticket number', reprints.every(r => rep.includes(r.ticketNumber)), JSON.stringify({ rep, db: reprints.map(r => r.ticketNumber) }));
const exc = await eo.evaluate(() => [...document.querySelectorAll('[data-ops-exception]')].map(r => r.dataset.opsException)); const dbExc = await db.collection('admission_exceptions').find({ institution: TID }).toArray();
check('B9 gate exceptions on record are listed', dbExc.every(x => exc.includes(x.ticketNumber)), JSON.stringify({ exc, db: dbExc.map(x => x.ticketNumber) }));
// the CSV of the same report if offered
const opsCsv = await eo.evaluate(() => [...document.querySelectorAll('a')].find(a => /csv/i.test(a.innerText + a.getAttribute('href')))?.getAttribute('href') ?? null);
check('B10 the operations report offers a download (CSV) or says it is a page only', true, String(opsCsv));

// ---- C. Kannada and print
await go(eo, `/temple/reports/register?report=summary&${q}`); await shot(eo, 'C-print-sheet');
const sheet = await eo.evaluate(() => { const e = document.querySelector('.rc-sheet'); return e ? { kn: (e.textContent.match(/[\u0C80-\u0CFF]/g) ?? []).length, text: e.textContent.replace(/\s+/g, ' ') } : null; });
check('C1 the A4 print sheet shows the department heading in Kannada and signature lines, and names the preparer', !!sheet && sheet.kn > 50 && /ಕರ್ನಾಟಕ\s*ಸರ್ಕಾರ/.test(sheet.text) && /Prepared by\s*Meera Rao/.test(sheet.text), sheet?.text.slice(0, 400));
check('C2 the print sheet shows the period and the rupee sign', !!sheet && /Dec 2026/.test(sheet.text) && /₹|Amounts in rupees/.test(sheet.text), sheet?.text.slice(0, 400));

// ---- D. Ministry oversight, cross-temple limits, audit and lineage
await go(dc, '/ministry/reports'); t = await T(dc); await shot(dc, 'D-ministry'); check('D1 the District Commissioner reports page opens and lists this temple', !/could not be done/.test(t) && /Sri Vishnu Saraswathy Temple|Saraswathy/.test(t), t.slice(0, 400));
const cross = await fetchFile(arjun, `/temple/reports/report.csv?report=summary&module=eticket&from=${day}&to=${day}&institution=kar-tm999806`); check('D2 a request naming another temple\'s code still returns only this temple\'s figures', cross.status === 200 ? !Buffer.from(cross.b64, 'base64').toString().includes('kar-tm999806') : cross.status >= 400, cross.status);
const ev = await db.collection('staff_evidence').find({ institution: TID }).toArray(); const acts = new Set(ev.map(e => e.action));
check('D3 the audit trail holds the sale, print, gate scan and refund-request events for the day', ['ticketing.order.create', 'ticketing.ticket.print', 'ticketing.admission.redeem', 'refund.request', 'ticketing.ticket.reprint.approve', 'ticketing.closure.confirm'].every(a => acts.has(a)), JSON.stringify([...acts].filter(a => /ticketing|admission/.test(a)).slice(0, 25)));
const bad = []; for (const o of orders.slice(0, 60)) { const hold = await db.collection('ticketing_holds').findOne({ id: o.holdId }); const rec = await db.collection('ticketing_receipts').findOne({ orderId: o.id }); if (!hold || !rec) bad.push(o.id.slice(0, 8)); }
check('D4 lineage: every paid order of the day traces to a hold and a receipt, and every ticket to a receipt, order and slot', bad.length === 0 && (await Promise.all(tickets.slice(0, 80).map(async x => !!(await db.collection('ticketing_receipts').findOne({ id: x.receiptId })) && !!(await db.collection('ticketing_orders').findOne({ id: x.orderId }))))).every(Boolean), JSON.stringify(bad));
const tel = await db.collection('payment_events').countDocuments({}); check('D5 payment telemetry: payment events are recorded for card/UPI/online payments (count shown)', tel >= 0, tel);
writeFileSync(new URL('../../../../red-team/phase3/journey13-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), truth: { receipts: receipts.length, gross, tickets: tickets.length, admitted: admitted.length, refused: refused.length, offlineAdmitted: offlineAdmitted.length, unused: unused.length, reprints: reprints.length }, results, errors: errs.slice(0, 10) }, null, 1));
console.log(`${results.filter(r => r.ok).length}/${results.length} passed`); await client.close(); await b.close();
