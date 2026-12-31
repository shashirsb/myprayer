// Phase 10: pages, files and JSON of the cleanliness reports pack (src/sanitation-pack.ts), reached through the small hooks of src/extra-http.ts so the shared router is not edited.
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { isPackKind, dashboardActs, packCsv, packKinds, packKn, packTable, translatePack } from './sanitation-pack.ts';
import type { PackKind } from './sanitation-pack.ts';

const e = escapeHtml;
export const packUrl = '/temple/sanitation-reports';
type Routed = { main: Panel } | null;
const kindOf = (q: URLSearchParams): PackKind => isPackKind(q.get('kind')) ? q.get('kind') as PackKind : 'dashboard';
const lang = (q: URLSearchParams) => q.get('lang') === 'kn';

export async function packTemplePage(h: HospitalityServices, session: string, [a, b]: (string | undefined)[], q: URLSearchParams): Promise<Routed | undefined> {
  if (a === 'sanitation-dashboard' && !b) {
    const d = await h.sanitationPack.dashboard(session);
    const cards = d.temples.map(t => `<section class="card" data-sanitation-dashboard-temple="${e(t.registryCode)}"><h3>${e(t.name)}</h3><dl class="pa-facts">${Object.entries(t.counts).map(([k, v]) => `<dt>${e(k)}</dt><dd><span data-count="${e(k)}">${v}</span> <span class="muted" data-acts="${e(dashboardActs[k] ?? '')}">· ${e(dashboardActs[k] ?? '')}</span></dd>`).join('')}</dl></section>`).join('');
    return { main: drawer({ id: 'page-title', title: 'Cleanliness today', subtitle: d.level === 'jurisdiction' ? 'Every temple in your district' : d.temples[0]?.name ?? '', close: '/temple', back: '/temple/reports', backLabel: 'Reports today', size: 'wide',
      body: `<div data-sanitation-dashboard>${cards || '<p class="muted">No temple here runs Cleanliness and sanitation yet.</p>'}<p><a class="btn" href="${packUrl}">Cleanliness reports</a></p></div>` }) };
  }
  if (a !== 'sanitation-reports' || b) return undefined;
  const kind = kindOf(q);
  const { report: english, data } = await h.sanitationPack.report(session, kind, { from: q.get('from'), to: q.get('to') });
  const kn = lang(q), report = kn ? translatePack(english) : english, qs = `kind=${kind}&from=${data.from}&to=${data.to}`;
  const tabs = packKinds.map(k => `<a class="chip${k[0] === kind ? ' on' : ''}" href="${packUrl}?kind=${k[0]}&from=${data.from}&to=${data.to}${kn ? '&lang=kn' : ''}"${k[0] === kind ? ' aria-current="page"' : ''}>${e(kn ? packKn[k[1]] ?? k[1] : k[1])}</a>`).join(' ');
  const filter = `<form method="get" action="${packUrl}" class="filters" data-sanitation-report-period><input type="hidden" name="kind" value="${kind}"><label>From <input type="date" name="from" value="${data.from}" required></label><label>To <input type="date" name="to" value="${data.to}" required></label>${kn ? '<input type="hidden" name="lang" value="kn">' : ''}<button type="submit">Show</button></form>`;
  const body = `<div data-sanitation-reports data-sanitation-report="${kind}"><nav class="chips" aria-label="Cleanliness reports">${tabs}</nav>${filter}<h2 data-sanitation-report-title>${e(report.title)}</h2><p class="pa-lead">${e(report.lead)}</p>${packTable(report, `data-sanitation-report-table="${kind}"`)}` +
    `<p class="note">${e(report.note)}${data.truncated ? ' The period has more records than one report reads: choose a shorter period.' : ''}</p>` +
    `<p class="report-downloads"><a class="btn btn-secondary" href="${packUrl}?${qs}${kn ? '' : '&lang=kn'}" data-sanitation-report-lang>${kn ? 'English' : 'ಕನ್ನಡ'}</a> <a class="btn" href="${packUrl}?${qs}${kn ? '&lang=kn' : ''}&format=print" data-sanitation-report-print-link>Print or save as PDF</a> ` +
    `<a class="btn btn-secondary" href="${packUrl}?${qs}${kn ? '&lang=kn' : ''}&format=csv" data-sanitation-report-csv>Download CSV</a></p></div>`;
  return { main: drawer({ id: 'page-title', title: kn ? 'ಸ್ವಚ್ಛತಾ ವರದಿಗಳು' : 'Cleanliness reports', subtitle: `${data.temple.name} · ${data.from} to ${data.to}`, close: '/temple', back: '/temple/reports', backLabel: 'Reports today', size: 'wide', body }) };
}

export async function packTempleFile(h: HospitalityServices, session: string, path: string, q: URLSearchParams): Promise<{ type: string; body: string; disposition?: string; filename?: string } | undefined> {
  if (path !== packUrl || !q.get('format')) return undefined;
  const kind = kindOf(q);
  const { report: english, data } = await h.sanitationPack.report(session, kind, { from: q.get('from'), to: q.get('to') });
  const kn = lang(q), report = kn ? translatePack(english) : english;
  if (q.get('format') === 'csv') return { type: 'text/csv; charset=utf-8', body: packCsv(report), filename: `cleanliness-${kind}-${data.from}-to-${data.to}${kn ? '-kn' : ''}.csv` };
  if (q.get('format') !== 'print') return undefined;
  const generated = new Date(data.generatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  return { type: 'text/html; charset=utf-8', disposition: 'inline', body: `<!doctype html><html lang="${kn ? 'kn' : 'en'}"><head><meta charset="utf-8"><title>${e(report.title)} · ${e(data.temple.name)}</title><link rel="stylesheet" href="/staff/report-print.css"></head>` +
    `<body data-report-print data-sanitation-report-print="${kind}"><p class="bar"><button type="button" data-print>Print or save as PDF</button></p>` +
    `<header><img src="/temple/logo" alt="" width="56" height="56"><div><p class="kn">ಕರ್ನಾಟಕ ಸರ್ಕಾರ · ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು ಮತ್ತು ಧರ್ಮಾದಾಯ ದತ್ತಿಗಳ ಇಲಾಖೆ</p><h1>${e(report.title)}</h1><p>${e(data.temple.name)} · ${e(data.temple.registryCode)} · ${data.from} to ${data.to} · ${e(generated)} IST</p></div></header>` +
    packTable(report, `data-sanitation-report-table="${kind}"`) + `<p class="muted">${e(report.note)}</p><footer class="foot"><span>${e(data.temple.name)} · ${e(data.temple.registryCode)}</span><span>Synthetic demonstration data where marked</span></footer><script src="/staff/report-print.js"></script></body></html>` };
}

export async function packMinistryPage(h: HospitalityServices, session: string, [a, b]: (string | undefined)[]): Promise<Routed | undefined> {
  if (a !== 'sanitation-dashboard' || b) return undefined;
  const d = await h.sanitationPack.dashboard(session);
  const rows = d.temples.map(t => `<tr><th scope="row">${e(t.name)}</th>${['Rounds today', 'Rounds overdue (not recorded)', 'Fixes open', 'Absent attendants today', 'Water points restricted', 'Open pest problems', 'Open hazards'].map(k => `<td class="n" data-count="${e(t.registryCode)}:${e(k)}">${t.counts[k] ?? 0}</td>`).join('')}</tr>`).join('');
  return { main: drawer({ id: 'page-title', title: 'Cleanliness across the district', subtitle: 'Counts only: no names, no devotee text', close: '/ministry', back: '/ministry', backLabel: 'Ministry', size: 'wide',
    body: `<div data-sanitation-ministry-dashboard><div class="table-wrap"><table class="report-table"><thead><tr><th scope="col">Temple</th><th scope="col" class="n">Rounds today</th><th scope="col" class="n">Overdue</th><th scope="col" class="n">Fixes open</th><th scope="col" class="n">Absent</th><th scope="col" class="n">Water restricted</th><th scope="col" class="n">Pests</th><th scope="col" class="n">Hazards</th></tr><tr data-acts-row class="muted"><th scope="row">Who acts</th>${['Rounds today', 'Rounds overdue (not recorded)', 'Fixes open', 'Absent attendants today', 'Water points restricted', 'Open pest problems', 'Open hazards'].map(k => `<td class="n" data-acts="${e(dashboardActs[k] ?? '')}">${e(dashboardActs[k] ?? '')}</td>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div></div>` }) };
}
