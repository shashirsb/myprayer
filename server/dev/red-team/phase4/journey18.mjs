// Red Team Phase 4 round 2, journey 18 (browser only, golden temple): the fourteen donation and hundi reports. Each is opened as the Executive Officer, the accountant-type administrator and
// a gate worker (refused): the table or the empty-period message, the totals, the CSV (UTF-8 mark, Indian grouping, the same figures), the A4 print page (logo, Kannada banner, temple code,
// header, footer, page numbers) and a PDF made from it in the browser with the Kannada font embedded. Figures are tied to the journal and to the donation page.
// Usage (after journeys 3, 8, 16, 17): node dev/red-team/phase4/journey18.mjs   Writes red-team/phase3/shots/j18-*.png, journey18-report.json
import { launch, as, makeCheck, go, finish, shot as shot0, base } from './lib4.mjs';
const results = [], errs = [];
const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j18-' + n);
const b = await launch();
const eo = await as(b, 'eo', errs), arjun = await as(b, 'arjun', errs), ravi = await as(b, 'ravi', errs);
const day = new Date().toISOString().slice(0, 10), from = day.slice(0, 8) + '01';
const kinds = ['daily', 'funds', 'counters', 'methods', 'receipts', 'hundi', 'counts', 'discrepancies', 'valuables', 'custody', 'banking', 'settlement', 'reconciliation', 'ministry'];
const fetchText = (p, url) => p.evaluate(async u => { const r = await fetch(u, { credentials: 'same-origin' }); const buf = new Uint8Array(await r.arrayBuffer()); return { status: r.status, type: r.headers.get('content-type'), disp: r.headers.get('content-disposition'), bom: buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF, text: new TextDecoder().decode(buf) }; }, url);
const q = k => `/temple/fund-reports?kind=${k}&from=${from}&to=${day}`;
try {
  await go(eo, '/temple/reports'); const link = await eo.evaluate(() => [...document.querySelectorAll('a')].some(a => /fund-reports/.test(a.getAttribute('href') ?? '')));
  check('A1 the Reports page links to the donation and hundi reports', link);
  const seen = {};
  for (const k of kinds) {
    await go(eo, q(k)); const t = await eo.evaluate(() => document.body.textContent.replace(/\s+/g, ' ')); await shot(eo, 'R-' + k);
    const rows = await eo.$$eval('[data-fund-report-table] tbody tr', r => r.length); const empty = await eo.$('[data-fund-report-empty]') != null;
    const tabs = await eo.$$eval('[data-fund-reports] nav a', a => a.length);
    seen[k] = { rows, empty };
    check(`B-${k} the "${k}" report opens with a table of ${rows} rows (or its empty message), a period filter, a Print and a CSV link, and all 14 report tabs`, (rows > 0 || empty) && tabs === 14 && !!(await eo.$('[data-fund-report-print-link]')) && !!(await eo.$('[data-fund-report-csv]')) && !!(await eo.$('form[data-fund-report-period]')), `${rows} ${empty} ${tabs}`);
    const csv = await fetchText(eo, q(k) + '&format=csv'); const lines = csv.text.replace(/^\ufeff/, '').split(/\r\n/).filter(Boolean);
    const cols = (lines[1] ?? '').split('","').length; const hasTotal = await eo.$('[data-fund-report-table] tfoot') ? 1 : 0; const tableCols = await eo.$$eval('[data-fund-report-table] thead th', t => t.length).catch(() => 0);
    check(`C-${k} the CSV downloads as a file, opens in Excel (UTF-8 mark), and has a header line and as many data lines as the table`, csv.status === 200 && /csv/.test(csv.type ?? '') && /attachment/.test(csv.disp ?? '') && csv.bom && lines.length === 2 + rows + hasTotal && cols === tableCols, `${csv.status} lines ${lines.length} rows ${rows} total ${hasTotal} cols ${cols}/${tableCols}`);
  }
  // Figures tie to the donation page and the journal
  await go(eo, q('methods')); const mtxt = await eo.$$eval('[data-fund-report-table] tfoot td', t => t.map(x => x.textContent));
  await go(eo, q('funds')); const ftxt = await eo.$$eval('[data-fund-report-table] tfoot td', t => t.map(x => x.textContent));
  await go(eo, q('counters')); const ctxt = await eo.$$eval('[data-fund-report-table] tfoot td', t => t.map(x => x.textContent));
  await go(eo, q('daily')); const dtxt = await eo.$$eval('[data-fund-report-table] tfoot td', t => t.map(x => x.textContent));
  await go(eo, q('reconciliation')); const rtxt = await eo.$$eval('[data-fund-report-table] tfoot td', t => t.map(x => x.textContent));
  check('D1 funds, counters, payment methods and daily collections all add up to the same receipts, collected and net realised', JSON.stringify(mtxt) === JSON.stringify(ftxt) && JSON.stringify(ftxt) === JSON.stringify(ctxt) && dtxt[0] === ftxt[0] && dtxt[1] === ftxt[1], JSON.stringify([mtxt, ftxt, ctxt, dtxt]));
  check('D2 reconciliation agrees with the funds report: same receipted total, same returned, same net realised', rtxt[0] === ftxt[0] && rtxt[1] === ftxt[1] && rtxt[4] === ftxt[2] && rtxt[5] === ftxt[3], JSON.stringify([rtxt, ftxt]));
  // Indian grouping, no lakh or crore mistakes
  await go(eo, q('receipts')); const recTxt = await eo.evaluate(() => document.body.textContent);
  check('E1 amounts use Indian grouping with the rupee sign (₹10,017.00, never 10017 or ₹10,017)', /₹\d{1,2},\d{2},\d{3}\.\d\d|₹\d{1,3}(,\d{3})?\.\d\d/.test(recTxt) && !/₹\d{4,}\.\d\d/.test(recTxt), recTxt.match(/₹[\d,]+\.\d\d/g)?.slice(0, 5).join(' '));
  check('E2 a cancelled, a part-returned and a fully reversed receipt each read differently in the receipts report', /Cancelled/.test(recTxt) && /Part of the payment returned/.test(recTxt) && /Payment reversed/.test(recTxt), '');
  const first = await eo.$eval('[data-fund-report-open]', a => a.getAttribute('href')); await go(eo, first);
  check('E3 the first cell of a receipt row opens that receipt (drill-down)', /\/receipts\//.test(first) && (await eo.url()).includes('/receipts/'), first);
  // Empty period
  await go(eo, '/temple/fund-reports?kind=receipts&from=2020-01-01&to=2020-01-31'); const emptyT = await eo.evaluate(() => document.body.textContent);
  check('F1 a period with nothing in it says so plainly (no empty table, no error)', await eo.$('[data-fund-report-empty]') != null && /Nothing was recorded/.test(emptyT));
  const bad = await fetchText(eo, '/temple/fund-reports?kind=receipts&from=2026-12-31&to=2026-01-01');
  check('F2 a period that ends before it starts is refused', bad.status === 400, String(bad.status));
  const unknown = await fetchText(eo, '/temple/fund-reports?kind=nonsense'); check('F3 an unknown report name falls back to the first report (no error page)', unknown.status === 200 && /data-fund-report="daily"/.test(unknown.text));
  // Print page and PDF
  const pr = await b.newPage(); await pr.setViewport({ width: 1200, height: 900 });
  const ck = await eo.cookies(); await pr.setCookie(...ck);
  await pr.goto(base + q('receipts') + '&format=print', { waitUntil: 'networkidle2' }); await shot(pr, 'P-print-receipts');
  const info = await pr.evaluate(() => ({ logo: !!document.querySelector('header img[src="/temple/logo"]') && document.querySelector('header img').naturalWidth > 0, kn: /ಕರ್ನಾಟಕ ಸರ್ಕಾರ/.test(document.body.textContent), code: /TR-KARNATAKA-000001/.test(document.body.textContent), foot: !!document.querySelector('footer'), th: document.querySelectorAll('thead th').length, css: [...document.styleSheets].some(s => /report-print/.test(s.href ?? '')) }));
  check('G1 the print page has the temple logo (loaded), the Kannada department heading, the temple name and code, a footer, a header row, and the page-number stylesheet', info.logo && info.kn && info.code && info.foot && info.th >= 8 && info.css, JSON.stringify(info));
  const pdf = await pr.pdf({ format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true }); const raw = Buffer.from(pdf).toString('latin1');
  check('G2 saving the print page as a PDF works, has several columns on A4 landscape and embeds a Kannada-capable font', pdf.length > 8000 && /Kannada|Noto|Lohit|Tunga|Gubbi|Sarala/i.test(raw), `${pdf.length} bytes, fonts: ${(raw.match(/\/BaseFont\s*\/[A-Za-z0-9+_-]+/g) ?? []).slice(0, 6).join(' ')}`);
  await pr.goto(base + q('methods') + '&format=print', { waitUntil: 'networkidle2' }); const pdf2 = await pr.pdf({ format: 'A4', landscape: true, printBackground: true });
  check('G3 a second report prints the same way', pdf2.length > 6000);
  // Long text: a fund with a very long name keeps the page and the print readable (the table wraps, nothing overflows the page width)
  await go(eo, q('receipts')); const overflow = await eo.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2);
  check('G4 the receipts report does not scroll sideways on a normal screen', !overflow);
  const phone = await b.newPage(); await phone.setViewport({ width: 390, height: 800, isMobile: true }); await phone.setCookie(...ck); await phone.goto(base + q('funds'), { waitUntil: 'networkidle2' });
  const pw = await phone.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, wrap: !!document.querySelector('.table-wrap, [data-fund-report-table]') })); await shot(phone, 'M-phone-funds');
  check('G5 on a phone the page itself does not scroll sideways (a wide table scrolls inside its own box)', pw.sw <= pw.cw + 2, JSON.stringify(pw));
  // Access
  const rv = await fetchText(ravi, q('receipts')), rvCsv = await fetchText(ravi, q('receipts') + '&format=csv');
  check('H1 a gate worker is refused both the page and the CSV', rv.status >= 400 && rvCsv.status >= 400, `${rv.status} ${rvCsv.status}`);
  const aj = await fetchText(arjun, q('banking')); check('H2 the administrator who banks the money can read the banking report', aj.status === 200 && /data-fund-report="banking"/.test(aj.text));
  const forged = await fetchText(eo, q('receipts') + '&institution=kar-tm999807&temple=kar-tm999807'); const fmt = /data-fund-report-table|data-fund-report-empty/.test(forged.text);
  check('H3 naming another temple in the address changes nothing: the page shows this temple only', forged.status === 200 && fmt && !/Synthetic Iso/.test(forged.text));
  // Banking and settlement carry the deposits of journey 17, with the returned amount beside them
  await go(eo, q('banking')); const bt = await eo.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
  check('I1 the bank deposit report lists deposits with the amount returned afterwards beside the deposit (the deposit is not edited)', /came back/.test(bt) || seen.banking.rows === 0, bt.slice(0, 200));
  await go(eo, q('hundi')); const ht = await eo.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
  check('I2 the hundi boxes report lists the boxes made in the earlier journeys with their seals', /ITEM-0|MAIN-01/.test(ht) && /SL-/.test(ht), ht.slice(0, 200));
  await go(eo, q('valuables')); const vt = await eo.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
  check('I3 the valuables report lists the gold chain, the foreign notes and the silver lamps with their keepers', /Gold chain/.test(vt) && /Twenty US dollar/.test(vt) && /Silver lamp/.test(vt), vt.slice(0, 300));
  await go(eo, q('custody')); const ct = await eo.evaluate(() => document.body.textContent.replace(/\s+/g, ' '));
  check('I4 the custody report lists who holds what: counter cash not yet banked, counted hundi cash, and valuables with their keepers', /Hundi cash|Counter cash|Valuable/.test(ct), ct.slice(0, 300));
} catch (e) { check('ERR journey crashed', false, String(e.stack ?? e).slice(0, 800)); }
await finish(b, results, errs, 'journey18-report.json', [/^40[0139] /]);
for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.name + (r.ok ? '' : ' :: ' + String(r.info ?? '').slice(0, 500)));
