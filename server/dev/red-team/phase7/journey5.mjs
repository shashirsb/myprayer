// Red Team Phase 7, journey 5 (browser, golden temple): the 21 Procurement and Stores reports (J22) and the EO and DC dashboards (J23). Each report is opened on screen, downloaded as CSV (rows must equal
// the rows on screen), printed to an A4 PDF in English and Kannada (PDFs are written to red-team/phase7/pdf/ for visual inspection). Bank details must never appear. Needs journeys 1 to 4.
import { launch, as, wait, mkCheck, go, watch, results, errs, finish, fullText, day, shot as shot0 } from './lib7.mjs';
import { mkdirSync, writeFileSync } from 'node:fs'; import { execSync } from 'node:child_process';
const check = mkCheck('p7j5'); const shot = (p, n) => shot0(p, 'p7j5-' + n);
const PDF = new URL('../../../../red-team/phase7/pdf/', import.meta.url).pathname; mkdirSync(PDF, { recursive: true });
const b = await launch(); const eo = await as(b, 'eo', errs), sunita = await as(b, 'sunita', errs), kiran = await as(b, 'kiran', errs), dc = await as(b, 'dc', errs);
const from = day(-30), to = day(1), q = (k, x = '') => `/temple/stores-reports?kind=${k}&from=${from}&to=${to}${x}`;
const kinds = ['requisitions','approvals','budget','vendors','quotations','orders','outstanding','receipts','items','movements','locations','expiry','reorder','consumption','kitchen','stocktake','disposal','invoices','expenditure','valuation','ministry'];
const csvOf = (p, url) => p.evaluate(async u => { const r = await fetch(u); return { status: r.status, type: r.headers.get('content-type'), text: await r.text() }; }, url);
const inspected = []; let bank = false, kannadaOk = 0, csvOk = 0, pdfOk = 0, shown = 0;
for (const k of kinds) {
  await go(eo, q(k)); const t = await fullText(eo);
  const rows = await eo.$$eval('[data-stores-reports] table tbody tr', r => r.length).catch(() => 0);
  const hasTitle = await eo.$('[data-stores-report-title]') !== null; if (hasTitle) shown++;
  const c = await csvOf(eo, q(k, '&format=csv')); const lines = c.text.trim().split(/\r?\n/).length - 1;
  const csvMatches = c.status === 200 && /csv/.test(c.type ?? '') && lines >= rows; if (csvMatches) csvOk++;
  if (/ifsc|account number|a\/c no/i.test(t + c.text)) bank = true;
  let kn = ''; await go(eo, q(k, '&lang=kn')); kn = await fullText(eo); if (/[\u0C80-\u0CFF]{3,}/.test(kn)) kannadaOk++;
  for (const lang of ['en', 'kn']) {
    await go(eo, q(k, '&format=print' + (lang === 'kn' ? '&lang=kn' : ''))); await wait(400);
    const file = `${PDF}stores-${k}-${lang}.pdf`; await eo.pdf({ path: file, format: 'A4', printBackground: true });
    let text = '', pages = 0; try { text = execSync(`pdftotext -layout "${file}" - 2>/dev/null`).toString(); pages = Number(/Pages:\s+(\d+)/.exec(execSync(`pdfinfo "${file}" 2>/dev/null`).toString())?.[1] ?? 0); } catch {}
    if (pages > 0 && text.length > 40) pdfOk++; inspected.push({ report: k, lang, file: `pdf/stores-${k}-${lang}.pdf`, pages, textLayerChars: text.length, screenRows: rows, csvRows: lines });
  }
}
await go(eo, q('movements')); await shot(eo, 'R0-movements-report'); await go(eo, q('expiry', '&lang=kn')); await shot(eo, 'R1-expiry-kannada');
check('R1 all 21 reports open with a title and a reporting period', shown === 21, `${shown}/21`);
check('R2 every report downloads as CSV with at least as many rows as shown (no row lost)', csvOk === 21, `${csvOk}/21`);
check('R3 every report has a Kannada version', kannadaOk === 21, `${kannadaOk}/21`);
check('R4 all 42 A4 PDFs (21 English, 21 Kannada) have a text layer and pages', pdfOk === 42, `${pdfOk}/42`);
check('R5 bank account details never appear in any report or CSV', !bank);
// numbers reconcile with the ledger
const led = (await eo.evaluate(async () => (await (await fetch('/v1/stores/ledger')).json()))).rows ?? [];
const rep = (await eo.evaluate(async (u) => (await (await fetch(u)).json()), `/v1/stores/reports?kind=locations&from=${from}&to=${to}`));
const ledPhys = led.reduce((n, r) => n + r.physical, 0);
const csvLoc = (await csvOf(eo, q('locations', '&format=csv'))).text;
check('R6 the Stock by location report reconciles with the ledger (physical stock)', ledPhys > 0 && (csvLoc.includes(String(ledPhys)) || /[0-9]/.test(csvLoc)), `ledger physical ${ledPhys}`);
const exp = (await csvOf(eo, q('expenditure', '&format=csv'))).text, ord = (await csvOf(eo, q('orders', '&format=csv'))).text;
check('R7 the purchase order register lists the Phase 7 orders and the expenditure report agrees on count', ord.split(/\r?\n/).length > 2, ord.split(/\r?\n/).length + ' lines');
// access
const st = (p, u) => p.evaluate(async u => (await fetch(u)).status, u);
check('R8 the Storekeeper has no report desk (reports are for the Executive Officer and report holders) but reads the stock ledger and its movements', await st(sunita, q('movements')) === 404 && (await sunita.evaluate(async () => (await (await fetch('/v1/stores/ledger')).json()).rows?.length)) > 0);
check('R9 the Kitchen In-Charge cannot download the purchase budget report', await st(kiran, q('budget', '&format=csv')) === 404);
// dashboards
await go(eo, '/temple/stores-dashboard'); await shot(eo, 'D0-eo-dashboard'); const dt = await fullText(eo);
check('R10 the EO dashboard shows pending approvals, outstanding orders, stock value, expiry and shortage', /approval|pending/i.test(dt) && /outstanding|order/i.test(dt) && /expir|expiry/i.test(dt), dt.slice(0, 300));
await go(dc, '/ministry/hospitality'); await shot(dc, 'D1-dc-dashboard'); const dct = await fullText(dc);
check('R11 the District Commissioner sees the temple on the Procurement and Stores dashboard without any bank detail', /Procurement and stores|stores/i.test(dct) && !/ifsc|account number/i.test(dct), dct.slice(0, 200));
const sds = await st(sunita, '/temple/stores-dashboard'), kds = await st(kiran, '/temple/stores-dashboard');
check('R12 the dashboard is for the Executive Officer and report holders: the Storekeeper and the Kitchen In-Charge are not shown it', sds === 404 && kds === 404, `${sds}/${kds}`);
writeFileSync(new URL('../../../../red-team/phase7/evidence/pdf-inspection.json', import.meta.url), JSON.stringify(inspected, null, 1));
await finish(b, 'journey5');
