// Reports & Analytics screens: /temple/reports (temple staff) and /ministry/reports (Ministry, collection summary of temples in scope).
// One form chooses the report (every transaction, or the collection summary), the module, its transaction types and the period; the result
// shows totals, the table, and PDF (print-ready) and CSV downloads of exactly the same report. src/reports.ts authorizes every read.
import { escapeHtml as e, drawer } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { reportModules, allModules, allOut, directionOf, directionOfQuery, moduleById, statusText, summaryCsv, transactionsCsv } from './reports.ts';
import type { Direction } from './reports.ts';
import type { ReportQuery, Reports, ReportRow, SummaryModule, Totals } from './reports.ts';
import { reportPdf } from './reports-pdf.ts';
import type { PdfRow, PdfReport } from './reports-pdf.ts';
import { section } from './layout.ts';
import { transactionSheet, reportSheet } from './reports-sheet.ts';
import { longDay as weekdayLong, ministryLanding, reportsHome, todayPage, viewInfo, viewUrl } from './reports-board.ts';
import type { View } from './reports-board.ts';

export const reportsUrl = '/temple/reports';
export const ministryReportsUrl = '/ministry/reports';
// The transaction list on screen stops here; the PDF and CSV carry every row.
const screenRows = 500;
type Kind = 'summary' | 'transactions';
type Summary = Awaited<ReturnType<Reports['summary']>>;
type Transactions = Awaited<ReturnType<Reports['transactions']>>;

const rupees = (m: number) => (m < 0 ? '-₹' : '₹') + (Math.abs(m) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rs = (m: number) => (m < 0 ? '-' : '') + (Math.abs(m) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const time = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
const longDay = (d: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d + 'T00:00:00Z'));
const period = (from: string, to: string) => from === to ? longDay(from) : `${longDay(from)} to ${longDay(to)}`;
const range = (first: string, last: string) => first === last ? first : `${first} to ${last}`;
// In the PDF the temple's registry code (printed once in the header) is left off the front of each number, so numbers fit the page.
const shortNo = (code: string) => (n: string) => n.startsWith(code + '/') ? n.slice(code.length + 1) : n;
const shortRange = (first: string, last: string) => {
  if (first === last) return first;
  const cut = first.lastIndexOf('/') + 1;
  return cut > 0 && last.slice(0, cut) === first.slice(0, cut) ? `${first} to ${last.slice(cut)}` : `${first} to ${last}`;
};
const moduleName = (id: string) => id === allModules ? 'All money in (every module)' : id === allOut ? 'All money out (every module)' : moduleById(id)?.label ?? id;
// Words that change with the direction of the money: collections (in) or payments (out).
export const words = (d: Direction) => d === 'out'
  ? { collected: 'Bill amount', refunded: 'Deductions', net: 'Paid', netLong: 'paid out', item: 'Payee', number: 'Bill number', by: 'Released by', summary: 'Payments summary', list: 'Payments', unit: 'bills or payouts', qty: 'Quantity' }
  : { collected: 'Collected', refunded: 'Refunded or returned', net: 'Net collection', netLong: 'net collection', item: 'Item', number: 'Receipt number', by: 'Recorded by', summary: 'Collection summary', list: 'Transactions', unit: 'transactions', qty: 'Tickets or items' };

// A short page (register, tickets, transactions, money out) only changes what a query that says nothing opens with.
export function queryOf(q: URLSearchParams, view?: View): ReportQuery & { report: Kind } {
  const d = view ? viewInfo[view] : undefined;
  const report = q.get('report') ?? d?.report;
  return { report: report === 'transactions' ? 'transactions' : 'summary', module: q.get('module') ?? d?.module ?? null, types: q.getAll('type'), from: q.get('from'), to: q.get('to'), temple: q.get('temple') };
}
// The bare address of the screen is "Reports today"; any report, module, type or period in the address runs that report.
export const asksForReport = (q: URLSearchParams) => ['report', 'module', 'type', 'from', 'to'].some(k => q.has(k));
const queryString = (k: Kind, r: { module: string; types: string[]; from: string; to: string }, allTypes: boolean, temple?: string) => {
  const p = new URLSearchParams({ report: k, module: r.module, from: r.from, to: r.to });
  if (!allTypes) for (const t of r.types) p.append('type', t);
  if (temple) p.set('temple', temple);
  return p.toString();
};

function totalsStrip(t: Totals, d: Direction, tag = true) {
  const w = words(d);
  return `<div class="count-links report-totals"${tag ? ` data-report-totals="${t.receipts}:${t.netMinor}"` : ''}><div><strong>${t.receipts.toLocaleString('en-IN')}</strong> ${e(w.unit)}</div>` +
    `<div><strong>${t.quantity.toLocaleString('en-IN')}</strong> ${e(w.qty.toLowerCase())}</div><div><strong>${rupees(t.grossMinor)}</strong> ${e(w.collected.toLowerCase())}</div>` +
    `<div><strong>${rupees(t.refundMinor)}</strong> ${e(w.refunded.toLowerCase())}</div><div><strong>${rupees(t.netMinor)}</strong> ${e(w.netLong)}</div></div>`;
}

// The form: report, module, transaction types (grouped by module; reports.js shows only the chosen module's), period.
function filters(action: string, v: { report: Kind; module: string; types: string[]; from: string; to: string; today: string }, temples?: { id: string; name: string; registryCode: string }[], temple?: string, ministry = false) {
  const chosen = new Set(v.types);
  const all = v.types.length === 0;
  const reportChoice = ministry ? '<input type="hidden" name="report" value="summary">' : `<fieldset class="report-kind"><legend>Report</legend>` +
    `<label><input type="radio" name="report" value="summary"${v.report === 'summary' ? ' checked' : ''}> <span><strong>Collection summary</strong><br><small>One line per transaction type: first and last number, count and total</small></span></label>` +
    `<label><input type="radio" name="report" value="transactions"${v.report === 'transactions' ? ' checked' : ''}> <span><strong>Every transaction</strong><br><small>Each receipt or ticket on its own line</small></span></label></fieldset>`;
  const templeChoice = temples ? `<label>Temple <select name="temple" required>${temples.map(t => `<option value="${e(t.id)}"${t.id === temple ? ' selected' : ''}>${e(t.name)} (${e(t.registryCode)})</option>`).join('')}</select></label>` : '';
  const option = (id: string, label: string) => `<option value="${e(id)}"${id === v.module ? ' selected' : ''}>${e(label)}</option>`;
  const moduleChoice = `<label>Module <select name="module" data-report-module><optgroup label="Money in">${option(allModules, 'All money in (every module)')}${
    reportModules.filter(m => directionOf(m) === 'in').map(m => option(m.id, m.label)).join('')}</optgroup><optgroup label="Money out">${option(allOut, 'All money out (every module)')}${
    reportModules.filter(m => directionOf(m) === 'out').map(m => option(m.id, m.label)).join('')}</optgroup></select></label>`;
  const types = `<fieldset class="report-types"><legend>Transaction types <small>(none ticked means all types of the module)</small></legend>${reportModules.map(m =>
    `<div data-report-types="${m.id}" data-direction="${directionOf(m)}"${!((v.module === allModules && directionOf(m) === 'in') || (v.module === allOut && directionOf(m) === 'out') || v.module === m.id) ? ' hidden' : ''}><p><strong>${e(m.label)}</strong></p>${m.types.map(t =>
      `<label><input type="checkbox" name="type" value="${e(t.id)}"${!all && chosen.has(t.id) ? ' checked' : ''}> ${e(t.label)}</label>`).join('')}</div>`).join('')}</fieldset>`;
  const month = v.today.slice(0, 8) + '01';
  const prev = new Date(month + 'T00:00:00Z'); prev.setUTCMonth(prev.getUTCMonth() - 1);
  const prevFrom = prev.toISOString().slice(0, 10), prevTo = new Date(Date.parse(month + 'T00:00:00Z') - 86_400_000).toISOString().slice(0, 10);
  const quick = (label: string, from: string, to: string) => `<button type="button" class="btn-secondary" data-report-period="${from}|${to}">${e(label)}</button>`;
  return `<form class="filters report-filters" method="get" action="${e(action)}" data-report-form>${templeChoice}${reportChoice}${moduleChoice}${types}` +
    `<div class="report-period"><label>Start date <input type="date" name="from" value="${e(v.from)}" max="${e(v.today)}" required></label>` +
    `<label>End date <input type="date" name="to" value="${e(v.to)}" max="${e(v.today)}" required></label>` +
    `<p class="report-quick">${quick('Today', v.today, v.today)}${quick('This month', month, v.today)}${quick('Last month', prevFrom, prevTo)}</p></div>` +
    `<button type="submit">Show report</button></form>`;
}

function summaryTable(groups: SummaryModule[], numbering: string, all: Totals | null, d: Direction, moduleTotal = true) {
  const w = words(d);
  const head = ['Transaction type', w.item, 'First ' + numbering.toLowerCase(), 'Last ' + numbering.toLowerCase(), 'Transactions', w.qty, w.collected, w.refunded, w.net];
  const num = new Set([4, 5, 6, 7, 8]);
  const td = (cells: string[]) => cells.map((c, i) => `<td${num.has(i) ? ' class="num"' : ''}>${c}</td>`).join('');
  const body: string[] = [];
  for (const m of groups) {
    if (groups.length > 1) body.push(`<tr class="report-group"><th colspan="9" scope="rowgroup">${e(m.label)}</th></tr>`);
    for (const t of m.types) {
      if (!t.lines.length) body.push(`<tr data-summary-line="${e(t.type)}:none">${td([e(t.typeLabel), '<small>Nothing in this period</small>', '—', '—', '0', '0', rupees(0), rupees(0), rupees(0)])}</tr>`);
      for (const l of t.lines) body.push(`<tr data-summary-line="${e(t.type)}:${e(l.item)}:${l.receipts}:${l.netMinor}">${td([e(t.typeLabel), e(l.item), `<span data-first="${e(l.firstNumber)}">${e(l.firstNumber)}</span>`,
        `<span data-last="${e(l.lastNumber)}">${e(l.lastNumber)}</span>`, String(l.receipts), String(l.quantity), rupees(l.grossMinor), rupees(l.refundMinor), rupees(l.netMinor)])}</tr>`);
      if (t.lines.length > 1) body.push(`<tr class="report-subtotal" data-summary-type="${e(t.type)}:${t.netMinor}">${td([e(t.typeLabel) + ' subtotal', '', '', '', String(t.receipts), String(t.quantity), rupees(t.grossMinor), rupees(t.refundMinor), rupees(t.netMinor)])}</tr>`);
    }
    if (moduleTotal) body.push(`<tr class="report-total" data-summary-module="${e(m.module)}:${m.netMinor}">${td([e(m.label) + ' total', '', '', '', String(m.receipts), String(m.quantity), rupees(m.grossMinor), rupees(m.refundMinor), rupees(m.netMinor)])}</tr>`);
  }
  if (all && groups.length > 1) body.push(`<tr class="report-total report-grand" data-summary-all="${all.netMinor}">${td([d === 'out' ? 'All money out total' : 'All money in total', '', '', '', String(all.receipts), String(all.quantity), rupees(all.grossMinor), rupees(all.refundMinor), rupees(all.netMinor)])}</tr>`);
  return `<div class="table-wrap"><table class="report-table" data-report-summary><caption class="sr-only">${e(w.summary)}</caption><thead><tr>${head.map((h, i) => `<th scope="col"${num.has(i) ? ' class="num"' : ''}>${e(h)}</th>`).join('')}</tr></thead><tbody>${body.join('')}</tbody></table></div>`;
}

function transactionTable(rows: ReportRow[], showModule: boolean, d: Direction, openAt: (r: ReportRow) => string) {
  const w = words(d);
  const head = ['Date', 'Time', ...(showModule ? ['Module'] : []), 'Type', w.item, w.number, 'Ticket numbers', 'Qty', d === 'out' ? 'Bill' : 'Amount', d === 'out' ? 'Paid' : 'Net', 'Mode', 'Counter', w.by, 'Status'];
  const numeric = new Set(showModule ? [7, 8, 9] : [6, 7, 8]);
  const body = rows.slice(0, screenRows).map(r => {
    const cells = [e(r.day), e(time(r.at)), ...(showModule ? [e(moduleById(r.module)?.label ?? r.module)] : []), e(r.typeLabel), e(r.item) + (r.note ? `<br><small>${e(r.note)}</small>` : ''),
      `<a data-opens-drawer data-txn-open href="${e(openAt(r))}" aria-label="Open details of ${e(r.number)}">${e(r.number)}</a>`, r.firstNumber !== r.number || r.lastNumber !== r.number ? e(shortRange(r.firstNumber, r.lastNumber)) : '', String(r.quantity), rupees(r.amountMinor), rupees(r.netMinor), e(r.mode), e(r.counter), e(r.by),
      `<span class="chip chip-${r.status === 'completed' ? 'ok' : r.status === 'pending' ? 'warn' : 'neutral'}">${e(statusText(r.status))}</span>`];
    const itemAt = showModule ? 4 : 3;
    return `<tr data-transaction="${e(r.number)}:${r.status}" data-txn-row>${cells.map((c, i) => `<td${numeric.has(i) ? ' class="num"' : i === itemAt ? ' class="report-wrap"' : ''}>${c}</td>`).join('')}</tr>`;
  });
  return `<div class="table-wrap"><table class="report-table" data-report-transactions><caption class="sr-only">Transactions</caption><thead><tr>${head.map((h, i) => `<th scope="col"${numeric.has(i) ? ' class="num"' : ''}>${e(h)}</th>`).join('')}</tr></thead><tbody>${body.join('')}</tbody></table></div>` +
    (rows.length > screenRows ? `<p class="note" data-report-cut="${rows.length}">The first ${screenRows} of ${rows.length.toLocaleString('en-IN')} transactions are shown. The PDF and CSV have all of them.</p>` : '');
}


// ---- One transaction in the right drawer, with an A4 print for every type except seva and darshan (which keep their ticket printing). ----
const txnKey = (r: ReportRow) => [r.module, r.type, r.number].join('|');
const noA4 = new Set(['seva', 'darshan']);
// The module's own page, for the person who wants the source record (each page keeps its own access rules).
const sourcePage: Record<string, string> = { eticket: '/temple/counter', donations: '/temple/donations', accommodation: '/temple/accommodation', prasada: '/temple/prasada', amenities: '/temple/amenities',
  estate: '/temple/estate', festivals: '/temple/festivals', institutions: '/temple/institutions', 'deity-visits': '/temple/deity-visits', 'procurement-paid': '/temple/procurement',
  'works-paid': '/temple/tenders', 'sanitation-paid': '/temple/sanitation/contracts', 'scholarships-paid': '/temple/institutions', 'refunds-paid': '/temple/counter' };
const channelText = (c: string) => c === 'online' ? 'Online (devotee paid on the website)' : c === 'counter' ? 'Counter' : c;
const stamp = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) + ' IST';
// Every field of the row as label and value pairs, in reading order; the screen drawer and the A4 sheet show the same list.
function txnFields(r: ReportRow, t: { temple: { name: string; registryCode: string } }, out: boolean): [string, string][] {
  const w = words(out ? 'out' : 'in');
  const notes = r.note ? r.note.split(' · ').filter(Boolean) : [];
  const f: [string, string | undefined][] = [
    ['Date', longDay(r.day)], ['Time', time(r.at) + ' IST'], ['Module', moduleById(r.module)?.label ?? r.module], ['Type', r.typeLabel],
    [out ? 'Payee' : 'Item', r.item], ...(r.party ? [['Party', r.party] as [string, string]] : []), ...(r.fund ? [['Fund', r.fund] as [string, string]] : []),
    [w.number, r.number], ['Ticket or serial numbers', r.firstNumber !== r.number || r.lastNumber !== r.number ? range(r.firstNumber, r.lastNumber) : undefined], ['Quantity', String(r.quantity)],
    ['Money', out ? 'Money out (paid)' : 'Money in (collected)'], [out ? 'Bill amount' : 'Amount', rupees(r.amountMinor)], [out ? 'Deductions' : 'Refunded', rupees(r.refundMinor)], [out ? 'Paid' : 'Net', rupees(r.netMinor)],
    ['Payment mode', r.mode || undefined], ['Counter', r.counter || undefined], [w.by, r.by || undefined], ['Channel', r.channel ? channelText(r.channel) : undefined], ['Status', statusText(r.status)],
    ['Notes', notes.length ? notes.join('; ') : undefined], ['Temple', `${t.temple.name} (${t.temple.registryCode})`],
  ];
  return f.filter((x): x is [string, string] => !!x[1]);
}
function transactionDrawer(r: ReportRow, t: Transactions, closeTo: string, back: string) {
  const out = directionOfQuery(r.module) === 'out' || moduleById(r.module)?.direction === 'out';
  const fields = txnFields(r, t, out);
  const dl = `<dl class="txn-fields" data-txn-fields>${fields.map(([k, v]) => `<dt>${e(k)}</dt><dd>${e(v)}</dd>`).join('')}</dl>`;
  const a4 = !noA4.has(r.type);
  const sheet = transactionSheet(r, { temple: t.temple, printed: stamp(t.generatedAt), by: t.by, out, statusLabel: statusText(r.status), fields });
  const source = recordLink(r);
  const printBlock = a4
    ? `<p class="txn-actions"><button type="button" data-txn-print>Print (A4)</button> <small>Prints this transaction on one A4 page, or choose Save as PDF.</small></p>${sheet}`
    : `<p class="note txn-ticket-note" data-txn-ticket-print>Seva and darshan tickets keep their own ticket printing (counter printing and approved reprints). No A4 print is offered for them here.</p>`;
  const body = `<div class="txn-drawer" data-txn-drawer="${e(r.number)}"><p class="txn-big" data-txn-amount="${r.netMinor}"><span>${out ? 'Paid' : 'Net'}</span> ${rupees(r.netMinor)}</p>${printBlock}${r.photoHref ? `<figure class="txn-photo" data-txn-photo><img src="${e(r.photoHref)}" alt="Photo attached to ${e(r.number)}"><figcaption>Photo attached to this transaction</figcaption></figure>` : ''}${dl}${source}</div>`;
  return drawer({ id: 'txn-title', title: r.number, subtitle: `${r.typeLabel} · ${longDay(r.day)} ${time(r.at)}`, close: closeTo, back, backLabel: 'Every transaction', size: 'wide',
    status: `<span class="chip chip-${r.status === 'completed' ? 'ok' : r.status === 'pending' ? 'warn' : 'neutral'}">${e(statusText(r.status))}</span>`, body });
}
function recordLink(r: ReportRow) {
  const href = r.recordHref ?? sourcePage[r.module];
  if (!href) return '';
  return `<p class="txn-source"><a class="button btn-secondary" href="${e(href)}" data-txn-source>${r.recordHref ? 'Open the source record' : 'Open the ' + e(moduleById(r.module)?.label ?? 'module') + ' page'}</a> <small>${r.recordHref ? 'The receipt in its own module.' : 'Where this was recorded. It opens only for people who work in that module.'}</small></p>`;
}

// "Download PDF" is now the A4 print of the report (ledger format, Kannada heading, Save as PDF in the print dialog): the old PDF writer had no Kannada font.
const downloads = (base: string, qs: string, sheet?: string, id = 'all') => `<p class="report-downloads">` +
  (sheet ? `<button type="button" class="btn" data-report-print="${e(id)}">Print or save as PDF (A4)</button>${sheet}` : `<a class="btn" href="${e(base)}/report.pdf?${e(qs)}" data-report-pdf>Download PDF (print)</a>`) +
  ` <a class="btn btn-secondary" href="${e(base)}/report.csv?${e(qs)}" data-report-csv>Download CSV (Excel)</a></p>`;

export async function reportsPage(svc: Reports, session: string, q: URLSearchParams, ministry = false, view?: View): Promise<{ main: Panel; drawer?: Panel; scripts: string[] }> {
  const start = await svc.start(session);
  // The bare address is "Reports today" (temple) or the list of temples in the area (Ministry); anything that names a report runs it.
  if (!view && !asksForReport(q) && (!ministry || !q.has('temple'))) {
    if (ministry) return { main: drawer({ id: 'page-title', title: 'Reports and analytics', subtitle: `Collection summaries · ${weekdayLong(start.today)}`, close: '/ministry', back: '/ministry', backLabel: 'Ministry', body: ministryLanding(start.temples, start.today) }), scripts: [] };
    const v = await svc.today(session);
    return { main: drawer({ id: 'page-title', title: 'Reports today', subtitle: `${v.temple.name} · ${weekdayLong(v.today)}`, close: '/temple', back: '/temple', backLabel: 'Overview', body: todayPage(v) }), scripts: [] };
  }
  const query = queryOf(q, view);
  const base = ministry ? ministryReportsUrl : reportsUrl;
  const action = view ? viewUrl(view) : base;
  const temple = ministry ? (query.temple ?? start.temples[0]?.id) : undefined;
  const kind: Kind = ministry ? 'summary' : query.report;
  let body = '';
  let asked: string | null = null;
  let detail: Panel | undefined;
  const intro = ministry
    ? '<p class="note">Collection summary of a temple in your area: one line per transaction type with the first and last receipt or ticket number, the count and the total. Individual transactions stay with the temple.</p>'
    : `<p class="note">${view ? viewInfo[view].lead : 'Every money transaction of the temple in one place. Choose <strong>Collection summary</strong> for the register (first and last ticket number, count and total for each seva, darshan and other type), or <strong>Every transaction</strong> for each receipt on its own line. Both download as a PDF for printing and as CSV for Excel.'}</p>`;
  const back = ministry ? { back: ministryReportsUrl, backLabel: 'Temples in my area' } : { back: reportsHome, backLabel: 'Reports today' };
  if (ministry && !temple) {
    body = intro + '<p class="empty">No temple is in your area yet.</p>';
    return { main: drawer({ id: 'page-title', title: 'Reports and analytics', subtitle: 'Collection summaries', close: '/ministry', back: '/ministry', backLabel: 'Ministry', body }), scripts: ['/staff/reports.js'] };
  }
  const result = kind === 'summary' ? await svc.summary(session, { ...query, temple }) : await svc.transactions(session, query);
  const allTypes = !query.types?.length;
  const qs = queryString(kind, result, allTypes, temple);
  const form = filters(action, { report: kind, module: result.module, types: allTypes ? [] : result.types, from: result.from, to: result.to, today: start.today }, ministry ? start.temples : undefined, temple, ministry);
  const label = moduleName(result.module);
  const dir = directionOfQuery(result.module), w = words(dir);
  const heading = `${kind === 'summary' ? w.summary : w.list}: ${label}, ${period(result.from, result.to)}`;
  const sheetCtx = { id: 'all', temple: result.temple, by: result.by, generated: stamp(result.generatedAt) };
  const cut = result.truncated ? '<p class="note" data-report-truncated>This period has more records than one report reads. Choose a shorter period for a complete report.</p>' : '';
  if (kind === 'summary') {
    const s = result as Summary;
    const numbering = s.module === allModules || s.module === allOut ? 'Number' : (moduleById(s.module)?.numbering ?? 'Number');
    // Seva and darshan are kept apart on their own page: one card per type, each with its own downloads.
    const split = view === 'tickets' && s.module === 'eticket' && s.groups[0]?.types.length > 1;
    const content = split ? s.groups[0].types.map(t => `<div class="report-type" data-ticket-type="${e(t.type)}"><h3>${e(t.typeLabel)}: ${t.quantity.toLocaleString('en-IN')} tickets, ${rupees(t.netMinor)}</h3>` +
      downloads(base, queryString(kind, { module: s.module, types: [t.type], from: s.from, to: s.to }, false, temple), reportSheet(summaryDoc({ ...s, groups: [{ ...s.groups[0], types: [t], receipts: t.receipts, quantity: t.quantity, grossMinor: t.grossMinor, refundMinor: t.refundMinor, netMinor: t.netMinor }], totals: t } as Summary), { ...sheetCtx, id: t.type }), t.type).replace('Print or save as PDF (A4)', `${t.typeLabel} print (A4)`).replace('Download CSV (Excel)', `${t.typeLabel} CSV (Excel)`) +
      summaryTable([{ ...t, label: t.typeLabel, types: [t] } as unknown as SummaryModule], numbering, null, dir, false) + '</div>').join('') : summaryTable(s.groups, numbering, s.totals, dir);
    body = intro + form + section(heading, totalsStrip(s.totals, dir) + downloads(base, qs, reportSheet(summaryDoc(s), { ...sheetCtx, id: 'all' })) + cut + content, { id: 'report-result' });
  } else {
    const t = result as Transactions;
    const listUrl = `${action}?${qs}`;
    const openAt = (r: ReportRow) => `${listUrl}&txn=${encodeURIComponent(txnKey(r))}`;
    body = intro + form + section(heading, totalsStrip(t.totals, dir) + downloads(base, qs, reportSheet(transactionsDoc(t), { ...sheetCtx, id: 'all' })) + cut +
      (t.rows.length ? transactionTable(t.rows, t.module === allModules || t.module === allOut, dir, openAt) : '<p class="empty">No transaction in this period for the types chosen.</p>'), { id: 'report-result' });
    asked = q.get('txn');
    if (asked) { const found = t.rows.find(r => txnKey(r) === asked); if (found) detail = transactionDrawer(found, t, listUrl, listUrl); }
  }
  const title = view ? viewInfo[view].title : kind === 'transactions' ? (dir === 'out' ? 'Payments, one by one' : 'Every transaction') : dir === 'out' ? 'Money out' : ministry ? 'Collection summary' : 'Collection register';
  return { main: drawer({ id: 'page-title', title, subtitle: `${result.temple.name} · ${period(result.from, result.to)}`, close: ministry ? '/ministry' : '/temple', ...back, body }), ...(detail ? { drawer: detail } : {}), scripts: ['/staff/reports.js'] };
}

// ---- Downloads: the same report as CSV or a print-ready PDF. ----
export function summaryDoc(s: Summary): PdfReport {
  const dir = directionOfQuery(s.module), w = words(dir);
  const numbering = s.module === allModules || s.module === allOut ? 'number' : (moduleById(s.module)?.numbering ?? 'Number').toLowerCase();
  const sh = shortNo(s.temple.registryCode);
  const tables = s.groups.map(m => {
    const rows: PdfRow[] = [];
    for (const t of m.types) {
      if (!t.lines.length) rows.push({ cells: [t.typeLabel, 'Nothing in this period', '', '', '0', '0', rs(0), rs(0), rs(0)] });
      for (const l of t.lines) rows.push({ cells: [t.typeLabel, l.item, sh(l.firstNumber), sh(l.lastNumber), String(l.receipts), String(l.quantity), rs(l.grossMinor), rs(l.refundMinor), rs(l.netMinor)] });
      if (t.lines.length > 1) rows.push({ style: 'subtotal', cells: [t.typeLabel + ' subtotal', '', '', '', String(t.receipts), String(t.quantity), rs(t.grossMinor), rs(t.refundMinor), rs(t.netMinor)] });
    }
    rows.push({ style: 'total', cells: [m.label + ' total', '', '', '', String(m.receipts), String(m.quantity), rs(m.grossMinor), rs(m.refundMinor), rs(m.netMinor)] });
    return { heading: m.label, rows, columns: [{ label: 'Transaction type', width: 92 }, { label: w.item, width: 150 }, { label: 'First ' + numbering, width: 140 }, { label: 'Last ' + numbering, width: 140 },
      { label: 'Txns', width: 40, align: 'right' as const }, { label: 'Qty', width: 44, align: 'right' as const }, { label: w.collected, width: 62, align: 'right' as const },
      { label: w.refunded, width: 52, align: 'right' as const }, { label: w.net, width: 62, align: 'right' as const }] };
  });
  const grand = s.groups.length > 1 ? [{ heading: dir === 'out' ? 'All money out' : 'All money in', columns: [{ label: '', width: 562 }, { label: 'Txns', width: 40, align: 'right' as const }, { label: 'Qty', width: 44, align: 'right' as const },
    { label: w.collected, width: 62, align: 'right' as const }, { label: w.refunded, width: 52, align: 'right' as const }, { label: w.net, width: 62, align: 'right' as const }],
    rows: [{ style: 'total' as const, cells: [dir === 'out' ? 'All money out total' : 'All money in total', String(s.totals.receipts), String(s.totals.quantity), rs(s.totals.grossMinor), rs(s.totals.refundMinor), rs(s.totals.netMinor)] }] }] : [];
  return { title: `${s.temple.name}: ${w.summary.toLowerCase()}`, lines: [`Registry code ${s.temple.registryCode} (numbers below are shown without this prefix)`, `Module: ${moduleName(s.module)}`, `Period: ${period(s.from, s.to)} (IST). Amounts in rupees.`,
      `Generated ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(s.generatedAt))} IST by ${s.by}`],
      tables: [...tables, ...grand], notes: [dir === 'out' ? 'Paid = bill amount less deductions kept back (TDS, retention). Bills are dated by the day they were paid.' : 'Net collection = collected less refunds. Cancelled and voided receipts are counted but collect nothing.', ...(s.truncated ? ['This period has more records than one report reads; choose a shorter period for a complete report.'] : [])],
      signatures, footer: `${s.temple.name} (${s.temple.registryCode}) - ${w.summary.toLowerCase()} ${s.from} to ${s.to}` };
}

export function transactionsDoc(t: Transactions): PdfReport {
  const tdir = directionOfQuery(t.module), tw = words(tdir);
  const sh = shortNo(t.temple.registryCode);
  const rows: PdfRow[] = t.rows.map(r => ({ cells: [r.day, time(r.at), r.typeLabel, r.item, sh(r.number), r.firstNumber !== r.number || r.lastNumber !== r.number ? shortRange(sh(r.firstNumber), sh(r.lastNumber)) : '', String(r.quantity),
    rs(r.amountMinor), rs(r.netMinor), r.mode, statusText(r.status)] }));
  rows.push({ style: 'total', cells: ['Total', '', `${t.totals.receipts} ${tw.unit}`, '', '', '', String(t.totals.quantity), rs(t.totals.grossMinor), rs(t.totals.netMinor), '', ''] });
  return { title: `${t.temple.name}: ${tw.list.toLowerCase()}`, lines: [`Registry code ${t.temple.registryCode} (numbers below are shown without this prefix)`, `Module: ${moduleName(t.module)}; types: ${t.types.map(x => reportModules.flatMap(m => m.types).find(y => y.id === x)?.label ?? x).join(', ')}`,
    `Period: ${period(t.from, t.to)} (IST). Amounts in rupees.`, `Generated ${new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(t.generatedAt))} IST by ${t.by}`],
    tables: [{ columns: [{ label: 'Date', width: 50 }, { label: 'Time', width: 28 }, { label: 'Type', width: 60 }, { label: tw.item, width: 104 }, { label: tw.number, width: 104 },
      { label: 'Ticket numbers', width: 182 }, { label: 'Qty', width: 28, align: 'right' }, { label: tdir === 'out' ? 'Bill' : 'Amount', width: 56, align: 'right' }, { label: tdir === 'out' ? 'Paid' : 'Net', width: 56, align: 'right' },
      { label: 'Mode', width: 44 }, { label: 'Status', width: 50 }], rows }],
    notes: [tdir === 'out' ? `Deductions kept back (TDS, retention): ₹ ${rs(t.totals.refundMinor)}. Paid = bill less deductions.` : `Refunded: ₹ ${rs(t.totals.refundMinor)}. Net = amount less refunds; cancelled and voided receipts collect nothing.`, ...(t.truncated ? ['This period has more records than one report reads; choose a shorter period for a complete report.'] : [])],
    signatures, footer: `${t.temple.name} (${t.temple.registryCode}) - ${tw.list.toLowerCase()} ${t.from} to ${t.to}` };
}


const signatures = ['Prepared by (name, date)', 'Checked by accountant', 'Executive Officer'];
export async function reportFile(svc: Reports, session: string, q: URLSearchParams, format: 'csv' | 'pdf', ministry = false) {
  const query = queryOf(q);
  const kind: Kind = ministry ? 'summary' : query.report;
  if (kind === 'summary') {
    const s = await svc.summary(session, query);
    const dir = directionOfQuery(s.module), w = words(dir);
    const name = `${dir === 'out' ? 'payments-summary' : 'collection-summary'}-${s.module}-${s.from}-${s.to}`;
    if (format === 'csv') return { type: 'text/csv; charset=utf-8', body: '﻿' + summaryCsv(s), filename: name + '.csv' };
    const body = await reportPdf(summaryDoc(s));
    return { type: 'application/pdf', body, filename: name + '.pdf' };
  }
  const t = await svc.transactions(session, query);
  const tdir = directionOfQuery(t.module), tw = words(tdir);
  const name = `${tdir === 'out' ? 'payments' : 'transactions'}-${t.module}-${t.from}-${t.to}`;
  if (format === 'csv') return { type: 'text/csv; charset=utf-8', body: '﻿' + transactionsCsv(t), filename: name + '.csv' };
  const body = await reportPdf(transactionsDoc(t));
  return { type: 'application/pdf', body, filename: name + '.pdf' };
}
