// E-ticket operations report (Red Team Phase 3): what the money reports do not show. Admission and footfall by day, the places each day offered and used,
// counters against payment methods (reconciled to the collection register), gate exceptions, and reprints with the tickets they replaced.
// Read-only: it only reads what the services already keep; every figure is a count of records of the temple in the chosen period.
import { escapeHtml as e } from './drawer.ts';
import { isNoLimit } from './slots.ts';
import type { ReportRow } from './reports.ts';

export type OpsData = {
  temple: string; from: string; to: string;
  util: { date: string; offering: string; kind: string; capacity: number; booked: number; held: number; status: string }[];
  scans: { day: string; at: string; gate: string; mode: string; outcome: string; reason?: string; ticketNumber?: string }[];
  exceptions: { ticketNumber: string; gate: string; windowState: string; reason: string; requestedBy: string; requestedAt: string; status: string; decidedBy?: string; decidedAt?: string; note?: string }[];
  reprints: { ticketNumber: string; reason: string; requestedBy: string; requestedAt: string; status: string; decidedBy?: string; decidedAt?: string; note?: string; fromCopy: number; toCopy?: number; printed: boolean }[];
  rows: ReportRow[]; truncated?: boolean;
};
const money = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 });
const dayText = (day: string) => new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const timeText = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
const reasonText: Record<string, string> = { already_admitted: 'Already used', refunded: 'Refunded', superseded: 'Replaced by a reprint', too_early: 'Too early', too_late: 'Too late', invalid_code: 'Not a valid ticket',
  foreign_temple: 'Another temple', receipt_not_admission: 'Not an admission ticket', scan_id_reused: 'Scan repeated', rejected: 'Not accepted' };
const modeText: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', online: 'Online', '': 'Not recorded' };
const num = (n: number) => `<td class="num">${n}</td>`;
const th = (cols: string[]) => '<thead><tr>' + cols.map(c => `<th scope="col"${/^(Taken|Limit|Held|Left|Used|Admitted|Refused|Receipts|Tickets|Collected|Refunded|Net|Count)/.test(c) ? ' class="num"' : ''}>${e(c)}</th>`).join('') + '</tr></thead>';
const table = (id: string, cols: string[], body: string, empty: string) => body ? `<div class="table-wrap"><table class="et-table report-table" data-ops="${e(id)}">${th(cols)}<tbody>${body}</tbody></table></div>` : `<p class="pa-none" data-ops-empty="${e(id)}">${e(empty)}</p>`;
const card = (id: string, title: string, lead: string, inner: string) => `<section class="et-card" data-ops-section="${e(id)}"><h2>${e(title)}</h2><p class="note">${e(lead)}</p>${inner}</section>`;

export function eticketOpsPage(d: OpsData, base = '/temple/ticket-reports') {
  const form = `<form method="get" action="${e(base)}" class="filters" data-ops-period><label>From <input type="date" name="from" value="${e(d.from)}" required></label><label>To <input type="date" name="to" value="${e(d.to)}" required></label><button type="submit">Show</button></form>`;
  // 1. Admission and footfall, by the day of the scan.
  const days = [...new Set(d.scans.map(s => s.day))].sort();
  const foot = days.map(day => {
    const of = d.scans.filter(s => s.day === day), adm = of.filter(s => s.outcome === 'admitted'), ref = of.filter(s => s.outcome !== 'admitted');
    const why = [...new Set(ref.map(s => s.reason ?? 'rejected'))].map(r => `${e(reasonText[r] ?? r)} ${ref.filter(s => (s.reason ?? 'rejected') === r).length}`).join(', ');
    const gates = [...new Set(adm.map(s => s.gate))].map(g => `${e(g)}: ${adm.filter(s => s.gate === g).length}`).join(', ');
    return `<tr data-ops-day="${e(day)}"><th scope="row">${e(dayText(day))}</th>${num(adm.length)}${num(ref.length)}${num(adm.filter(s => s.mode === 'offline').length)}<td>${gates || '—'}</td><td>${why || '—'}</td></tr>`;
  }).join('');
  const admitted = d.scans.filter(s => s.outcome === 'admitted').length;
  const footfall = card('footfall', 'Admission and footfall', 'People let in at the gates, by the day of the scan. Refused scans show why. Offline means the gate device was off the network and the scan was confirmed later.',
    `<p class="pa-lead" data-ops-total="admitted:${admitted}">${admitted} let in, ${d.scans.length - admitted} refused in this period.</p>` + table('footfall', ['Day', 'Admitted', 'Refused', 'Admitted offline', 'By gate', 'Why scans were refused'], foot, 'No scans in this period.'));
  // 2. Places, day by day.
  const places = d.util.map(s => { const used = s.booked + s.held; const open = isNoLimit(s.capacity);
    return `<tr data-ops-slot="${e(s.offering)}:${e(s.date)}"><th scope="row">${e(dayText(s.date))}</th><td>${e(s.offering)}</td>${num(s.booked)}${num(s.held)}<td class="num">${open ? 'No limit' : s.capacity}</td><td class="num">${open ? '—' : Math.max(0, s.capacity - used)}</td><td class="num">${open ? '—' : Math.round(used * 100 / s.capacity) + '%'}</td><td>${e(s.status === 'closed' ? 'Closed' : 'Open')}</td></tr>`; }).join('');
  const slots = card('places', 'Days, places and how much was used', 'Each day an offering was open: the limit, the places taken by paid bookings, the places held for a sale in progress, and what is left.',
    table('places', ['Day', 'Offering', 'Taken', 'Held now', 'Limit', 'Left', 'Used', 'State'], places, 'No days were open in this period.'));
  // 3. Counters and payment methods, reconciled to the register.
  const sale = d.rows.filter(r => r.status !== 'cancelled' && r.status !== 'voided');
  const by = (key: (r: ReportRow) => string) => { const m = new Map<string, { n: number; qty: number; gross: number; refund: number; net: number }>(); for (const r of sale) { const k = key(r); const x = m.get(k) ?? { n: 0, qty: 0, gross: 0, refund: 0, net: 0 }; x.n++; x.qty += r.quantity; x.gross += r.amountMinor; x.refund += r.refundMinor; x.net += r.netMinor; m.set(k, x); } return [...m].sort((a, b) => a[0].localeCompare(b[0])); };
  const line = (label: string, x: { n: number; qty: number; gross: number; refund: number; net: number }, cls = '') => `<tr${cls}><th scope="row">${e(label)}</th>${num(x.n)}${num(x.qty)}<td class="num">${money(x.gross)}</td><td class="num">${money(x.refund)}</td><td class="num">${money(x.net)}</td></tr>`;
  const sum = (list: ReturnType<typeof by>) => list.reduce((t, [, x]) => ({ n: t.n + x.n, qty: t.qty + x.qty, gross: t.gross + x.gross, refund: t.refund + x.refund, net: t.net + x.net }), { n: 0, qty: 0, gross: 0, refund: 0, net: 0 });
  const byMode = by(r => modeText[(r.mode || '').toLowerCase()] ?? r.mode), byCounter = by(r => r.counter || 'Online or assisted'), total = sum(byMode);
  const cols = ['', 'Receipts', 'Tickets', 'Collected', 'Refunded', 'Net'];
  const methods = card('methods', 'Counters and payment methods', 'The same receipts as the collection register, split two ways. Both splits add up to the register total below.',
    `<h3>By payment method</h3>` + table('methods', cols, byMode.map(([k, x]) => line(k, x)).join('') + (byMode.length ? line('Total', total, ' class="report-total"') : ''), 'No ticket sales in this period.') +
    `<h3>By counter</h3>` + table('counters', cols, byCounter.map(([k, x]) => line(k, x)).join('') + (byCounter.length ? line('Total', sum(byCounter), ' class="report-total"') : ''), 'No ticket sales in this period.') +
    `<p class="note" data-ops-reconcile="${total.n}:${total.net}">Register total for the period: ${total.n} receipts, ${money(total.net)} after refunds.${d.truncated ? ' The period has more records than one report reads; choose a shorter period.' : ''}</p>`);
  // 4. Gate exceptions.
  const ex = d.exceptions.map(x => `<tr data-ops-exception="${e(x.ticketNumber)}"><th scope="row">${e(x.ticketNumber.split('/').slice(-2).join('/'))}</th><td>${e(reasonText[x.windowState] ?? x.windowState)}</td><td>${e(x.reason)}</td><td>${e(x.requestedBy)}<br><small>${e(timeText(x.requestedAt))}</small></td><td>${e(x.status[0].toUpperCase() + x.status.slice(1))}</td><td>${x.decidedBy ? e(x.decidedBy) + '<br><small>' + e(timeText(x.decidedAt ?? x.requestedAt)) + '</small>' : '—'}</td></tr>`).join('');
  const exceptions = card('exceptions', 'Gate exceptions', 'Tickets a gate asked to let in outside their booked time, and what was decided.', table('exceptions', ['Ticket', 'Why it was outside its time', 'Reason given', 'Asked by', 'Result', 'Decided by'], ex, 'No gate exceptions in this period.'));
  // 5. Reprints and replaced tickets.
  const rp = d.reprints.map(x => `<tr data-ops-reprint="${e(x.ticketNumber)}"><th scope="row">${e(x.ticketNumber.split('/').slice(-2).join('/'))}</th><td>${e(x.reason)}</td><td>${e(x.requestedBy)}<br><small>${e(timeText(x.requestedAt))}</small></td><td>${e(x.status[0].toUpperCase() + x.status.slice(1))}${x.decidedBy ? '<br><small>' + e(x.decidedBy) + '</small>' : ''}</td><td>${x.status === 'approved' && x.toCopy ? `Old copy ${x.fromCopy} no longer admits; copy ${x.toCopy}${x.printed ? ' printed' : ' not printed yet'}` : x.status === 'approved' ? 'Waiting to be printed' : '—'}</td></tr>`).join('');
  const reprints = card('reprints', 'Reprints and replaced tickets', 'Every reprint asked for, who decided, and the old code that stopped working when the new copy was approved.', table('reprints', ['Ticket', 'Reason', 'Asked by', 'Decision', 'What happened to the old copy'], rp, 'No reprints in this period.'));
  const body = `<div class="et-today" data-et-page data-eticket-ops>${form}${footfall}${slots}${methods}${exceptions}${reprints}` +
    `<p class="et-buttons"><a class="btn btn-secondary" href="/temple/reports/register?report=summary&module=eticket&from=${e(d.from)}&to=${e(d.to)}">Collection register for these days</a> <a class="btn btn-secondary" href="/temple/reports">Back to Reports today</a></p></div>`;
  return { title: 'E-ticket operations', subtitle: `${d.temple} · ${dayText(d.from)} to ${dayText(d.to)}`, body };
}
