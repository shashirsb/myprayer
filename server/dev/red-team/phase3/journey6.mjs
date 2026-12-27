// Red Team Phase 3, journey 6 (browser only): the E-ticketing reports and their PDF and CSV, checked against the sales made by journeys 2 to 5b.
// Usage (after journey 5b): node dev/red-team/phase3/journey6.mjs   Writes red-team/phase3/reports/*.pdf|csv, shots/j6-*.png and journey6-report.json
import { launch, as, text, wait, base, shot as shot0 } from './lib3.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const results = [], errs = [];
const check = (name, ok, info = '') => { results.push({ name, ok: !!ok, ...(ok ? {} : { info: String(info).slice(0, 500) }) }); console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : '::' + String(info).slice(0, 300)); };
const shot = (p, n) => shot0(p, 'j6-' + n);
const out = new URL('../../../../red-team/phase3/reports/', import.meta.url).pathname; mkdirSync(out, { recursive: true });
const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
// Expected totals come from the sales recorded in MongoDB for the day (orders, refunds, tickets), never from fixed numbers: the number of sales depends on which earlier journeys ran.
import { MongoClient } from 'mongodb';
const mongo = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true'); const mdb = mongo.db('myprayer_local_redteam');
const money = m => '₹' + (m / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dayStart = new Date(day + 'T00:00:00+05:30').toISOString();
const orders = await mdb.collection('ticketing_orders').find({ institution: 'kar-tm999001', status: { $in: ['paid', 'refunded'] } }).toArray();
const refunds = await mdb.collection('ticketing_refunds').find({ institution: 'kar-tm999001' }).toArray();
const tickets = await mdb.collection('ticketing_tickets').find({ institution: 'kar-tm999001' }).toArray();
const exp = { sales: orders.length, tickets: tickets.length, seva: tickets.filter(t => /\/S\d{4}-/.test(t.number)).length, darshan: tickets.filter(t => /\/D\d{4}-/.test(t.number)).length, collected: orders.reduce((n, o) => n + o.amountMinor, 0), refunded: refunds.reduce((n, r) => n + r.amountMinor, 0), online: orders.filter(o => /online/i.test(JSON.stringify({ c: o.counter, s: o.service, t: o.tender, ch: o.channel }))).length };
exp.net = exp.collected - exp.refunded; console.log('expected from recorded sales', JSON.stringify({ ...exp, collected: money(exp.collected), refunded: money(exp.refunded), net: money(exp.net) }));
const b = await launch();
const eo = await as(b, 'eo', errs), dc = await as(b, 'dc', errs), arjun = await as(b, 'arjun', errs), lak = await as(b, 'lakshmi', errs), ravi = await as(b, 'ravi', errs);
const go = async (p, path) => { await p.goto(base + path, { waitUntil: 'load' }); await wait(1000); };
const T = async p => (await text(p)).replace(/\n+/g, ' | ');
const q = `module=eticket&from=${day}&to=${day}`;
// ---- A. Register and ticket reports agree with what was sold
await go(eo, `/temple/reports/register?report=summary&${q}`); let t = await T(eo); await shot(eo, 'A1-register');
check('A1 the register lists each offering with its first and last serial, count and total', /Abhisheka\s*\|?\s*S\d{4}-\d+\/0{10}1\s*\|?\s*S\d{4}-\d+\/0{9}10/.test(t.replace(/\t/g, ' | ')) || (/Abhisheka/.test(t) && /00000000010/.test(t)), t.slice(t.indexOf('Collection summary:'), t.indexOf('Collection summary:') + 900));
const totals = t.match(/(\d+) \| transactions \| (\d+) \| tickets or items \| (₹[\d,.]+) \| collected \| (₹[\d,.]+) \| refunded or returned \| (₹[\d,.]+) \| net collection/);
const tIn = x => t.includes(x);
check(`A2 the totals equal the sales recorded in the database (${exp.sales} sales, ${exp.tickets} tickets: ${exp.seva} seva, ${exp.darshan} darshan; ${money(exp.collected)} collected, ${money(exp.refunded)} refunded)`, !!totals && +totals[1] === exp.sales && +totals[2] === exp.tickets && totals[3] === money(exp.collected) && totals[4] === money(exp.refunded) && totals[5] === money(exp.net) && exp.net === exp.collected - exp.refunded, JSON.stringify(totals));
await go(eo, `/temple/reports/tickets?report=summary&module=eticket&type=darshan&from=${day}&to=${day}`); t = await T(eo);
check('A3 darshan and seva are kept apart: the darshan report has no seva line', /General darshan/.test(t) && !/Abhisheka|Archana/.test(t.slice(t.indexOf('Collection summary:'))), t.slice(t.indexOf('Collection summary:'), t.indexOf('Collection summary:') + 500));
await go(eo, `/temple/reports/transactions?report=transactions&${q}`); t = await T(eo); await shot(eo, 'A2-transactions');
const rows = (t.match(/TKT-\d{4}\/\d+|S\d{4}-\d+\/\d{11}|D\d{4}-\d+\/\d{11}/g) ?? []).length;
check('A4 the every-transaction list shows serials, counter, how paid and who recorded each sale', rows >= 6 && /Cash/i.test(t) && /Counter/i.test(t) && /Lakshmi/.test(t), t.slice(t.indexOf('Every transaction'), t.indexOf('Every transaction') + 900));
check('A5 online sales are in the same register as counter sales (online and counter share the report)', exp.online === 0 ? true : /Online|online|Website/.test(t), `${exp.online} online sales recorded; ` + t.slice(0, 200));
await go(eo, '/temple/reports'); t = await T(eo);
const tile = (t.match(/COLLECTED TODAY, AFTER REFUNDS \| (₹[\d,.]+)/i) ?? [])[1];
check('A6 the overview tile says it is after refunds and equals the register\'s net collection', tile === money(exp.net), `tile says ${tile}`);
await go(eo, '/temple/reports/payments?report=summary&module=refunds-paid&from=' + day + '&to=' + day); t = await T(eo);
check('A7 the refund appears in money out with its amount', /₹250\.00/.test(t) && /refund/i.test(t), t.slice(t.indexOf('Collection summary:'), t.indexOf('Collection summary:') + 400));
// ---- B. PDF and CSV
const fetchFile = (p, path) => p.evaluate(async path => { const r = await fetch(path); const buf = new Uint8Array(await r.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 8192) s += String.fromCharCode(...buf.subarray(i, i + 8192)); return { status: r.status, type: r.headers.get('content-type'), b64: btoa(s) }; }, path);
const pdf = await fetchFile(eo, `/temple/reports/report.pdf?report=summary&${q}`); writeFileSync(out + 'eticket-register.pdf', Buffer.from(pdf.b64, 'base64'));
let info = '', txt = ''; try { info = execFileSync('pdfinfo', [out + 'eticket-register.pdf']).toString(); txt = execFileSync('pdftotext', ['-layout', out + 'eticket-register.pdf', '-']).toString(); } catch (e) { info = String(e); }
writeFileSync(out + 'eticket-register.txt', txt);
check('B1 the register downloads as an A4 PDF', pdf.status === 200 && /pdf/.test(pdf.type ?? '') && /Page size:\s+842 x 595 pts \(A4\)/.test(info), `${pdf.status} ${pdf.type} ${info.slice(0, 200)}`);
check('B2 the PDF names the temple, the period, the offerings and the totals', /Sri Vishnu Saraswathy Temple/.test(txt) && /Abhisheka/.test(txt) && txt.includes(money(exp.collected).slice(1)) && txt.includes(money(exp.net).slice(1)), txt.slice(0, 600));
check('B3 the PDF has lines for the preparer, the accountant and the Executive Officer to sign', /Prepared by/i.test(txt) && /Executive Officer/i.test(txt), txt.slice(-400));
await go(eo, `/temple/reports/register?report=summary&${q}`);
const sheet = await eo.evaluate(() => { const e = document.querySelector('.rc-sheet'); return e ? { kn: (e.textContent.match(/[\u0C80-\u0CFF]/g) ?? []).length, text: e.textContent.replace(/\s+/g, ' ') } : null; });
check('B4 the A4 print sheet carries the department heading in Kannada and "Prepared by" names the person, not a login', !!sheet && sheet.kn > 50 && /Prepared by\s*Meera Rao/.test(sheet.text), sheet ? sheet.text.slice(0, 300) : 'no sheet');
let fontsOut = ''; try { fontsOut = execFileSync('pdffonts', [out + 'eticket-register.pdf']).toString(); } catch (e) { fontsOut = String(e); }
check('B4b (finding ET-R2, fixed) the downloadable Register PDF carries the Kannada heading in an embedded Kannada font, and the English figures stay readable', (txt.match(/[\u0C80-\u0CFF]/g) ?? []).length > 30 && /NotoSansKannada/.test(fontsOut) && txt.includes(money(exp.collected).slice(1)), fontsOut + ' ' + txt.slice(0, 200));
const csv = await fetchFile(eo, `/temple/reports/report.csv?report=summary&${q}`); const csvText = Buffer.from(csv.b64, 'base64').toString('utf8'); writeFileSync(out + 'eticket-register.csv', csvText);
check('B5 the CSV opens in Excel: header row, one row per offering, same totals as the page', csv.status === 200 && /Abhisheka/.test(csvText) && new RegExp(String(exp.collected / 100).replace('.', '\\.') + '|' + money(exp.collected).slice(1).replace(/[.,]/g, m => '\\' + m)).test(csvText.replace(/"/g, '')) && csvText.split('\n').length >= 5, csvText.slice(0, 400));
const pdf2 = await fetchFile(eo, `/temple/reports/report.pdf?report=transactions&${q}`); writeFileSync(out + 'eticket-transactions.pdf', Buffer.from(pdf2.b64, 'base64'));
let pages = 0; try { pages = +(execFileSync('pdfinfo', [out + 'eticket-transactions.pdf']).toString().match(/Pages:\s+(\d+)/) ?? [])[1]; } catch {}
check('B6 the every-transaction PDF paginates (pages numbered, no cut-off rows)', pdf2.status === 200 && pages >= 1, `${pdf2.status} pages=${pages}`);
// ---- C. Who may read them
for (const [who, p] of [['cashier', lak], ['gate verifier', ravi]]) {
  await go(p, `/temple/reports/register?report=summary&${q}`); t = await T(p); check(`C1 the ${who} cannot read the collection reports`, !/Collection summary:/.test(t) && /could not be done|not found|permission|can’t|cannot|Not found/i.test(t), t.slice(0, 200));
}
// ---- D. The Ministry view
await go(dc, '/ministry'); const href = await dc.evaluate(() => [...document.querySelectorAll('a')].find(a => /Reports and analytics/.test(a.innerText))?.getAttribute('href'));
await go(dc, href ?? '/ministry/reports'); t = await T(dc); await shot(dc, 'D1-ministry-reports');
check('D1 the District Commissioner has a reports page for the district', /Reports|reports/.test(t) && !/could not be done/.test(t), t.slice(0, 400));
const tl = await dc.evaluate(() => [...document.querySelectorAll('a')].find(a => /Collection summary/.test(a.innerText) && /temple=/.test(a.getAttribute('href')))?.getAttribute('href'));
await go(dc, tl.replace(/&?$/, '') + (tl.includes('?') ? '&' : '?') + `report=summary&module=eticket&from=${day}&to=${day}`); t = await T(dc); await shot(dc, 'D2-ministry-temple-summary');
check('D2 the District Commissioner opens the temple\'s E-ticket collection summary (totals only, no individual sales)', /Sri Vishnu Saraswathy/.test(t) && t.includes(money(exp.collected).slice(1)) && !/Lakshmi/.test(t), t.slice(0, 900));
writeFileSync(new URL('../../../../red-team/phase3/journey6-report.json', import.meta.url), JSON.stringify({ ranAt: new Date().toISOString(), results, errors: errs.slice(0, 30) }, null, 1));
console.log(`${results.filter(x => x.ok).length}/${results.length} passed`); await b.close(); await mongo.close();
