// Red Team Phase 9, journey 7 (browser session, golden): 46 A4 PDFs (23 reports, English and Kannada) written to red-team/phase9/pdf/ and a page-one screenshot of each to shots/pdf-*.png for visual inspection.
import { launch, as, mkCheck, errs, finish9, OUT9, wait } from './lib9.mjs';
import { heritageReportKinds } from '../../../src/heritage-reports.ts';
import { statSync } from 'node:fs';
const check = mkCheck('p9j7'); const b = await launch(); const eo = await as(b, 'eo', errs);
const day = n => new Date(Date.now() + 5.5 * 3600e3 - n * 86400e3).toISOString().slice(0, 10), from = day(90), to = day(0);
const base = eo.url().replace(/(https?:\/\/[^/]+).*/, '$1'); let n = 0, bad = [];
for (const [k] of heritageReportKinds) for (const lang of ['en', 'kn']) {
  const pg = await b.newPage(); await pg.setCookie(...await eo.cookies()); await pg.setViewport({ width: 1123, height: 794 });
  await pg.goto(`${base}/temple/heritage-reports?kind=${k}&from=${from}&to=${to}&format=print${lang === 'kn' ? '&lang=kn' : ''}`, { waitUntil: 'load' }); await wait(500);
  const f = OUT9 + `pdf/heritage-${k}-${lang}.pdf`; await pg.pdf({ path: f, format: 'A4', landscape: true, printBackground: true, margin: { top: '12mm', bottom: '14mm', left: '10mm', right: '10mm' } });
  await pg.screenshot({ path: OUT9 + `shots/pdf-${k}-${lang}.png` }); if (statSync(f).size > 5000) n++; else bad.push(f); await pg.close();
}
check('P1 forty-six PDFs are written, none empty', n === 46, JSON.stringify(bad)); await finish9(b, 'journey7');
