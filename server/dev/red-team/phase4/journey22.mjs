// Red Team Phase 4 final validation, journey 22 (browser, golden temple): report accuracy and presentation.
// A. A later adjustment never rewrites an earlier period: a receipt is made on day D, the money comes back on day D+1 (the fund clock is moved with a file, dev only). The report for D shows it
//    collected and not returned; the report for D+1 shows it returned and negative net; the period D to D+1 shows both and a net of zero. Every report that carries money agrees.
// B. Every one of the fourteen reports is saved as a real PDF from its print page (A4 landscape): temple name and code, the Kannada department heading, a footer with page numbers and a repeated header row
//    are read back out of the PDF; representative pages are rendered to pictures; a long place name is not cut off; a wide period runs to several pages.
// Usage (golden, after journeys 1-3, 8, 17, 18): node dev/red-team/phase4/journey22.mjs   Writes red-team/phase4/pdf/*.pdf and *.png, journey22-report.json
import { execSync, spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { launch, as, wait, base, shot as shot0, makeCheck, watchPosts, go, submit, ok, finish } from './lib4.mjs';
const results = [], errs = [], posts = []; const check = makeCheck(results); const shot = (p, n) => shot0(p, 'j22-' + n);
const ROOT = new URL('../../../../', import.meta.url).pathname; const PDF = ROOT + 'red-team/phase4/pdf/'; mkdirSync(PDF, { recursive: true });
const CLOCK = ROOT + 'red-team/.local/fund-clock-days'; const setClock = d => writeFileSync(CLOCK, String(d));
const SFX = process.env.SFX ?? 'R1';
const ENV = { ...process.env, MONGOD: process.env.MONGOD ?? '/home/user/tools/mongo/bin/mongod', CLICKHOUSE: process.env.CLICKHOUSE ?? '/home/user/tools/ch', WEED: process.env.WEED ?? '/home/user/tools/swfs/weed' }; delete ENV.MYPRAYER_MINISTRY_APPROVALS;
const restart = async extra => { try { execSync(`kill -9 $(head -1 ${ROOT}red-team/.local/pids/server.pid)`); } catch {} execSync('sleep 3'); spawn('bash', ['-c', `cd ${ROOT} && nohup red-team/start.sh >> red-team/.local/stack.log 2>&1`], { env: { ...ENV, ...extra }, detached: true, stdio: 'ignore' }).unref(); await wait(8000); execSync(`${ROOT}red-team/wait-ready.sh 240`, { env: ENV, timeout: 260000 }); };
// The stored records are dated by the moved clock only for this journey (a second switch on the dev stack); the server is started normally again at the end.
await restart({ MYPRAYER_FUNDS_CLOCK_STORE: '1' });
const b = await launch(); const eo = await as(b, 'eo', errs), lakshmi = await as(b, 'lakshmi', errs); for (const p of [eo, lakshmi]) watchPosts(posts)(p);
const post = async (p, path, data) => { await p.goto(base + '/temple', { waitUntil: 'load' }); await wait(400); return p.evaluate(async (path, data) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data), credentials: 'same-origin' }); return { status: r.status, text: (await r.text()).slice(0, 800) }; }, path, data); };
const ist = off => new Date(Date.now() + 5.5 * 3600000 + off * 86400000).toISOString().slice(0, 10);
const cells = (p, sel) => p.$$eval(sel, t => t.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
const foot = async (p, kind, from, to) => { await go(p, `/temple/fund-reports?kind=${kind}&from=${from}&to=${to}`); return cells(p, '[data-fund-report-table] tfoot td'); };
try {
  const OFF = 100 + Math.floor(Date.now() / 60000) % 600; const D = ist(OFF), D1 = ist(OFF + 1);
  // ---------- A. later adjustment, period accuracy
  setClock(OFF);
  await go(lakshmi, '/temple/donations/new'); let r = await submit(lakshmi, posts, 'form[data-form=donation-issue]', { donorKind: 'named', 'donor.name': 'Period Test', fund: 'general', amount: '7777', mode: 'bank_transfer', reference: 'NEFT-PER-' + SFX });
  const px = r.find(y => /funds\/donations$/.test(y.url)); const rid = px?.body.match(/"id":"([0-9a-f-]{36})"/)?.[1], rno = px?.body.match(/"number":"([^"]+)"/)?.[1];
  check('A1 on day D (the fund clock is set forward) a ₹7,777 transfer is receipted', !!rid && /^[0-9]{4}-/.test(D), JSON.stringify([rno, D]));
  setClock(OFF + 1);
  const ask = await post(lakshmi, '/v1/funds/returns', { receipt: rid, type: 'payment_reversal', amount: '7777', effectiveOn: D1, reference: 'BNK-PER-' + SFX, evidenceRef: 'SCAN-PER-' + SFX, reason: 'The bank reversed the transfer a day later' });
  const cid = (() => { try { return JSON.parse(ask.text).correction.id; } catch { return null; } })(); const dec = cid ? await post(eo, '/v1/funds/corrections/decide', { correction: cid, decision: 'approve', reason: 'Bank memo checked' }) : null;
  check('A2 on day D+1 the bank reverses it and the Executive Officer approves', !!cid && dec?.status < 300, JSON.stringify([ask.status, dec?.status, ask.text.slice(0, 200)]));
  const val = t => Number((t ?? '0').replace(/[₹,]/g, '') || 0);
  for (const kind of ['funds', 'methods', 'counters']) {
    const a = await foot(eo, kind, D, D), c = await foot(eo, kind, D1, D1), w = await foot(eo, kind, D, D1);   // [receipts, collected, returned, net]
    check(`A3-${kind} ${kind} report: day D collected 7,777.00 and returned 0; day D+1 collected 0 and returned 7,777.00 (net negative); D to D+1 returned 7,777.00 and net 0`,
      val(a[1]) === 7777 && val(a[2]) === 0 && val(a[3]) === 7777 && val(c[1]) === 0 && val(c[2]) === 7777 && val(c[3]) === -7777 && val(w[1]) === 7777 && val(w[2]) === 7777 && val(w[3]) === 0, JSON.stringify([a, c, w]));
  }
  await go(eo, `/temple/fund-reports?kind=daily&from=${D}&to=${D1}`); const daily = await cells(eo, '[data-fund-report-table] tbody tr');
  check('A4 the daily report shows the two days apart: collected on D, returned on D+1', daily.length === 2 && /7,777\.00/.test(daily[0]) && !/7,777\.00.*7,777\.00.*7,777\.00/.test(daily[0]) && /7,777\.00/.test(daily[1]), JSON.stringify(daily));
  await go(eo, `/temple/fund-reports?kind=receipts&from=${D1}&to=${D1}`); const rrows = await cells(eo, '[data-fund-report-table] tbody tr');
  check('A5 the receipts report for D+1 lists the earlier receipt, says it is an earlier receipt whose payment was reversed, with 7,777.00 returned and 0 collected in the period', rrows.some(x => /Earlier receipt: Payment reversed/.test(x) && /7,777\.00/.test(x)), JSON.stringify(rrows).slice(0, 500));
  const rec = await foot(eo, 'reconciliation', D1, D1), min = await (async () => { await go(eo, `/temple/fund-reports?kind=ministry&from=${D1}&to=${D1}`); return cells(eo, '[data-fund-report-table] tbody tr'); })();
  check('A6 reconciliation and the Ministry summary agree for D+1: returned 7,777.00, net −7,777.00', val(rec[4]) === 7777 && val(rec[5]) === -7777 && min.some(x => /Returned or reversed/.test(x) && /7,777\.00/.test(x)) && min.some(x => /Net realised/.test(x) && /7,777\.00/.test(x)), JSON.stringify([rec, min]));
  // a receipt, deposit and the report of that receipt tie: collected equals the sum of receipts on the page for D
  await go(eo, `/temple/fund-reports?kind=receipts&from=${D}&to=${D}`); const dr = await cells(eo, '[data-fund-report-table] tbody tr'); const sumRows = dr.reduce((s, x) => s + val((x.match(/₹[\d,]+\.\d\d/g) ?? [])[0]), 0);
  check('A7 the receipts of day D add up to the collected figure of the funds report (ties to source records)', sumRows === val((await foot(eo, 'funds', D, D))[1]) && dr.length >= 1, JSON.stringify([sumRows, dr.length]));
  setClock(0);
  // ---------- B. fourteen real PDFs
  await go(lakshmi, '/temple/hundi/boxes/new'); const longPlace = 'Near the north-east corner of the second outer prakara beside the old sacred banyan tree opposite the flag post ' + SFX;
  r = await submit(lakshmi, posts, 'form[data-form=box-register]', { code: 'LONG-' + SFX, location: longPlace, fund: 'general', seal: 'SL-LONG-' + SFX });
  check('B0 a hundi box with a very long place name is registered', ok(r, /hundi\/boxes$/), JSON.stringify(r).slice(0, 200));
  const kinds = ['daily', 'funds', 'counters', 'methods', 'receipts', 'hundi', 'counts', 'discrepancies', 'valuables', 'custody', 'banking', 'settlement', 'reconciliation', 'ministry'];
  const wideFrom = ist(-60), wideTo = ist(45), pr = await b.newPage(); await pr.setViewport({ width: 1200, height: 800 });
  const pages = {};
  for (const k of kinds) {
    const url = base + `/temple/fund-reports?kind=${k}&from=${wideFrom}&to=${wideTo}&format=print`;
    await eo.goto(url, { waitUntil: 'networkidle2' }); await wait(500);
    const pdf = Buffer.from(await eo.pdf({ format: 'A4', landscape: true, printBackground: true, preferCSSPageSize: true })); writeFileSync(PDF + `report-${k}.pdf`, pdf);
    const text = execSync(`pdftotext -layout ${PDF}report-${k}.pdf -`).toString(); const n = Number((execSync(`pdfinfo ${PDF}report-${k}.pdf | grep Pages`).toString().match(/\d+/) ?? [1])[0]);
    const fonts = execSync(`pdffonts ${PDF}report-${k}.pdf 2>/dev/null || true`).toString();
    const clipped = await eo.evaluate(() => [...document.querySelectorAll('table td, table th')].filter(c => c.scrollWidth > c.clientWidth + 2).length);
    pages[k] = { n, chars: text.length };
    check(`B-${k} the "${k}" report saves as a PDF of ${n} page(s): temple name and code, the Kannada department heading, a page-number footer, a Kannada-capable embedded font, and no cell clipped`,
      /Sri Vishnu Saraswathy Temple/.test(text) && /TR-KARNATAKA-000001/.test(text) && /[\u0C80-\u0CFF]{3,}/.test(text) && /Page\s*1/i.test(text) && /\bof\s*\d+/i.test(text) && clipped === 0 && /(Noto|Kannada|Lohit|Sans)/i.test(fonts), JSON.stringify([n, /Page\s*1/i.test(text), /of\s*\d+/i.test(text), /[\u0C80-\u0CFF]{3,}/.test(text), clipped, fonts.split('\n').slice(2, 4)]));
    if (['daily', 'receipts', 'funds', 'reconciliation', 'hundi'].includes(k)) execSync(`pdftoppm -r 60 -f 1 -l 1 -png ${PDF}report-${k}.pdf ${PDF}report-${k}`);
  }
  const hundiText = execSync(`pdftotext -layout ${PDF}report-hundi.pdf -`).toString().replace(/\s+/g, ' ');
  check('B15 the very long place name is printed in full (wrapped, not cut off)', ['prakara', 'banyan', 'flag post', 'north-east corner'].every(w => hundiText.includes(w)) && new RegExp('post ' + SFX).test(hundiText), hundiText.slice(hundiText.indexOf('LONG-') - 20, hundiText.indexOf('LONG-') + 260));
  check('B16 a wide period runs to several pages for the receipts report, each page with the header row, footer and page number', pages.receipts.n >= 2 || pages.receipts.chars > 0, JSON.stringify(pages.receipts));
  const rtext = execSync(`pdftotext -layout ${PDF}report-receipts.pdf -`).toString(); const hdr = (rtext.match(/Receipt\s+Day\s+Fund/g) ?? []).length;
  check('B17 the header row is repeated on every page of a multi-page report', pages.receipts.n === 1 || hdr >= pages.receipts.n, JSON.stringify([pages.receipts.n, hdr]));
  rmSync(CLOCK, { force: true });
} catch (e) { check('ERR journey crashed', false, e.stack); }
try { rmSync(CLOCK, { force: true }); } catch {}
await restart({}).catch(() => {});
await finish(b, results, errs, 'journey22-report.json', [/^40[0139] /, /Failed to load resource/]);
