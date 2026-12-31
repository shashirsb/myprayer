// Jewellery and heritage reports and dashboards as pages (Red Team Phase 9): /temple/heritage-reports and /temple/heritage-dashboard. One hook in http.ts calls heritageReportRoute.
import type { ServerResponse } from 'node:http';
import { escapeHtml } from './drawer.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { heritageDashHtml, heritageReportCsv, heritageReportKinds, heritageReportKn, isHeritageReportKind, translateHeritageReport } from './heritage-reports.ts';
import type { HeritageReportKind } from './heritage-reports.ts';

export type HeritageRouteResult = { kind: 'done' } | { kind: 'page'; title: string; subtitle: string; body: string } | null;
const realDay = (v: string | null) => { if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false; const t = Date.parse(v + 'T00:00:00Z'); return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === v; };
const istDayOf = (d: Date) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);

export async function heritageReportRoute(a: string, hosp: HospitalityServices, session: string, query: URLSearchParams, res: ServerResponse, invalidPeriod: () => never): Promise<HeritageRouteResult> {
  const hr = hosp.heritageReports;
  if (!hr) return null;
  if (a === 'heritage-dashboard') {
    const dash = await hr.dashboard(session);
    return { kind: 'page', title: 'Jewellery and heritage today', subtitle: dash.level === 'jurisdiction' ? 'Every temple in your district' : dash.temples[0]?.name ?? '',
      body: `<div data-heritage-dashboard>${heritageDashHtml(dash.temples, dash.level) || '<p class="muted">No temple here runs Jewellery and heritage yet.</p>'}<p><a class="btn" href="/temple/heritage-reports">Jewellery and heritage reports</a></p></div>` };
  }
  if (a !== 'heritage-reports') return null;
  const kind = isHeritageReportKind(query.get('kind')) ? query.get('kind') as HeritageReportKind : 'register';
  const today = istDayOf(new Date());
  const to = realDay(query.get('to')) ? query.get('to')! : today, from = realDay(query.get('from')) ? query.get('from')! : to.slice(0, 8) + '01';
  if (from > to || Date.parse(to) - Date.parse(from) > 366 * 86400e3) invalidPeriod();
  const { report: english, data, by } = await hr.report(session, kind, from, to);
  const kn = query.get('lang') === 'kn';
  const report = kn ? translateHeritageReport(english) : english;
  const qs = `kind=${kind}&from=${from}&to=${to}${kn ? '&lang=kn' : ''}`;
  if (query.get('format') === 'csv') {
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="heritage-${kind}-${from}-to-${to}${kn ? '-kn' : ''}.csv"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(heritageReportCsv(report, data));
    return { kind: 'done' };
  }
  const cell = (v: string, num?: boolean) => `<td${num ? ' class="n"' : ''}>${escapeHtml(v)}</td>`;
  const table = report.rows.length ? `<div class="table-wrap"><table class="report-table" data-heritage-report-table="${kind}"><thead><tr>${report.columns.map(c => `<th scope="col"${c.num ? ' class="n"' : ''}>${escapeHtml(c.label)}</th>`).join('')}</tr></thead><tbody>` +
    report.rows.map((r, ri) => `<tr>${r.map((v, i) => i === 0 ? `<th scope="row">${report.links?.[ri] ? `<a href="${escapeHtml(report.links[ri]!)}" data-heritage-report-open>${escapeHtml(v)}</a>` : escapeHtml(v)}</th>` : cell(v, report.columns[i]?.num)).join('')}</tr>`).join('') + '</tbody>' +
    (report.total ? `<tfoot><tr class="report-total">${report.total.map((v, i) => i === 0 ? `<th scope="row">${escapeHtml(v)}</th>` : cell(v, report.columns[i]?.num)).join('')}</tr></tfoot>` : '') + '</table></div>' : `<p class="muted" data-heritage-report-empty>${escapeHtml(report.empty)}</p>`;
  const generated = new Date(data.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  const truncated = data.truncated ? ' The register has more records than one report reads: contact the department.' : '';
  if (query.get('format') === 'print') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(`<!doctype html><html lang="${kn ? 'kn' : 'en'}"><head><meta charset="utf-8"><title>${escapeHtml(report.title)} · ${escapeHtml(data.temple.name)}</title><link rel="stylesheet" href="/staff/report-print.css"></head><body data-report-print data-heritage-report-print="${kind}">` +
      `<p class="bar"><button type="button" data-print>Print or save as PDF</button></p>` +
      `<header><img src="/temple/logo" alt="" width="56" height="56"><div><p class="kn">ಕರ್ನಾಟಕ ಸರ್ಕಾರ · ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು ಮತ್ತು ಧರ್ಮಾದಾಯ ದತ್ತಿಗಳ ಇಲಾಖೆ</p><h1>${escapeHtml(report.title)}</h1><p>${escapeHtml(data.temple.name)} · ${escapeHtml(data.temple.registryCode)}</p><p>Period ${escapeHtml(from)} to ${escapeHtml(to)} · Prepared by ${escapeHtml(by)} · ${escapeHtml(generated)}</p><p class="muted">${escapeHtml(report.lead)}</p></div></header>` +
      table + `<p class="muted">${escapeHtml(report.note)}${truncated}</p>` +
      `<footer class="foot"><span>${escapeHtml(data.temple.name)} · ${escapeHtml(data.temple.registryCode)}</span><span>Confidential temple record</span></footer><script src="/staff/report-print.js"></script></body></html>`);
    return { kind: 'done' };
  }
  const tabs = heritageReportKinds.map(k => `<a class="chip${k[0] === kind ? ' on' : ''}" href="/temple/heritage-reports?kind=${k[0]}&from=${from}&to=${to}${kn ? '&lang=kn' : ''}"${k[0] === kind ? ' aria-current="page"' : ''}>${escapeHtml(kn ? (heritageReportKn[k[1]] ?? k[1]) : k[1])}</a>`).join(' ');
  const filter = `<form method="get" action="/temple/heritage-reports" class="filters" data-heritage-report-period><input type="hidden" name="kind" value="${kind}"><label>From <input type="date" name="from" value="${from}" required></label><label>To <input type="date" name="to" value="${to}" required></label>${kn ? '<input type="hidden" name="lang" value="kn">' : ''}<button class="btn" type="submit">Show</button></form>`;
  const body = `<div data-heritage-reports data-heritage-report="${kind}"><nav class="chips" aria-label="Jewellery and heritage reports">${tabs}</nav>${filter}<h2 data-heritage-report-title>${escapeHtml(report.title)}</h2><p class="pa-lead">${escapeHtml(report.lead)}</p>${table}<p class="note">${escapeHtml(report.note)}${truncated}</p>` +
    `<p class="report-downloads"><a class="btn btn-secondary" href="/temple/heritage-reports?kind=${kind}&from=${from}&to=${to}${kn ? '' : '&lang=kn'}" data-heritage-report-lang>${kn ? 'English' : 'ಕನ್ನಡ'}</a> <a class="btn" href="/temple/heritage-reports?${qs}&format=print" data-heritage-report-print-link>Print or save as PDF (A4)</a> <a class="btn btn-secondary" href="/temple/heritage-reports?${qs}&format=csv" data-heritage-report-csv>Download CSV (Excel)</a> <a class="btn btn-secondary" href="/temple/reports">Back to Reports</a></p></div>`;
  return { kind: 'page', title: kn ? 'ಆಭರಣ ಮತ್ತು ಪಾರಂಪರಿಕ ವರದಿಗಳು' : 'Jewellery and heritage reports', subtitle: `${data.temple.name} · ${from} to ${to}`, body };
}
