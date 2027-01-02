// Reports and analytics in the E-tickets and Donations look: the "Reports today" board and the pieces the report pages share.
// Presentation only: src/reports.ts reads and authorizes everything; a button here opens a full page that runs the same report, and
// every download is the same PDF or CSV as before. Nothing on these pages writes a record.
import { escapeHtml } from './drawer.ts';
import { btn, card, job, plural, tile } from './amenities-board.ts';
import type { Reports, Totals } from './reports.ts';

const e = escapeHtml;
export const reportsHome = '/temple/reports';
export const ministryReportsHome = '/ministry/reports';
export type View = 'register' | 'tickets' | 'transactions' | 'payments';
export const views: View[] = ['register', 'tickets', 'transactions', 'payments'];
export const viewUrl = (v: View) => reportsHome + '/' + v;
export const rupees = (m: number) => (m < 0 ? '-₹' : '₹') + (Math.abs(m) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const longDay = (d: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d + 'T12:00:00Z'));
type Today = Awaited<ReturnType<Reports['today']>>;

// What each short page is for. The form on every page is the same; a page only decides the report, the money direction and the words it opens with.
export const viewInfo: Record<View, { title: string; menu: string; report: 'summary' | 'transactions'; module: string; lead: string }> = {
  register: { title: 'Collection register', menu: 'Collection register', report: 'summary', module: 'all',
    lead: 'The register of the period in the Karnataka format: for each seva, darshan and other type, the first and last ticket or receipt number, how many, and the total. Subtotals for every type and a total for every module.' },
  tickets: { title: 'Seva and darshan tickets', menu: 'Seva and darshan', report: 'summary', module: 'eticket',
    lead: 'Seva and darshan are kept apart. Each offering shows the first and last ticket number of the period, the number of receipts and tickets, and the total collected.' },
  transactions: { title: 'Every transaction', menu: 'Every transaction', report: 'transactions', module: 'all',
    lead: 'Each receipt, ticket, deposit or payment on its own line, with date and time, number, amount, how it was paid, the counter and who recorded it.' },
  payments: { title: 'Money out', menu: 'Money out', report: 'summary', module: 'all-out',
    lead: 'What the temple paid in the period: supplier invoices, works, maintenance and cleaning bills, and scholarship payouts, dated by the day they were paid. Regular staff pay is paid by the government and is not here.' },
};

const money = (t: Totals) => rupees(t.netMinor);
const count = (n: number, one: string, many = one + 's') => plural(n, one, many);
const dayQuery = (day: string, to = day) => `from=${day}&to=${to}`;

export function todayPage(v: Today) {
  const inT = v.incoming.today, outT = v.outgoing.today;
  const tiles = `<div class="pa-tiles" data-pa="tiles" data-reports-today="${inT.receipts}:${inT.netMinor}:${outT.receipts}:${outT.netMinor}">` +
    tile('Collected today, after refunds', money(inT), count(inT.receipts, 'receipt'), `${viewUrl('register')}?report=summary&module=all&${dayQuery(v.today)}`) +
    tile('Seva tickets today', v.tickets.seva.quantity, `${rupees(v.tickets.seva.netMinor)} from ${count(v.tickets.seva.receipts, 'receipt')}`, `${viewUrl('tickets')}?report=summary&module=eticket&type=seva&${dayQuery(v.today)}`) +
    tile('Darshan tickets today', v.tickets.darshan.quantity, `${rupees(v.tickets.darshan.netMinor)} from ${count(v.tickets.darshan.receipts, 'receipt')}`, `${viewUrl('tickets')}?report=summary&module=eticket&type=darshan&${dayQuery(v.today)}`) +
    tile('Paid out today', money(outT), count(outT.receipts, 'bill or payout', 'bills and payouts'), `${viewUrl('payments')}?report=summary&module=all-out&${dayQuery(v.today)}`) +
    '</div>';
  const quiet = !inT.receipts && !outT.receipts ? '<p class="pa-lead" data-reports-quiet>Nothing has been collected or paid yet today. The numbers above fill in as counters and desks record money.</p>' : '';
  const jobs = card('Run a report', [
    job('Collection register', viewInfo.register.lead, btn('Open the register', viewUrl('register'), true, 'data-open-view="register"')),
    job('Seva and darshan tickets', viewInfo.tickets.lead, btn('Open the tickets', viewUrl('tickets'), false, 'data-open-view="tickets"')),
    job('Every transaction', viewInfo.transactions.lead, btn('Open the list', viewUrl('transactions'), false, 'data-open-view="transactions"')),
    job('Money out', viewInfo.payments.lead, btn('Open money out', viewUrl('payments'), false, 'data-open-view="payments"')),
    job('E-ticket operations', 'Admission and footfall by day, the places each day offered and used, counters against payment methods, gate exceptions, and reprints with the tickets they replaced.', btn('Open the operations report', '/temple/ticket-reports', false, 'data-open-view="ticket-ops"')),
    job('Donation and hundi reports', 'Fourteen reports: daily collections, by fund, counter and payment method, receipts (valid, cancelled, returned), hundi boxes and counts, differences, valuables, custody, bank deposits, settlements, reconciliation and the Ministry summary. Each prints on A4 and downloads for Excel.', btn('Open the donation and hundi reports', '/temple/fund-reports', false, 'data-open-view="fund-reports"')),
    job('Accommodation reports', 'Fifteen reports: rooms free by day, arrivals, departures, occupancy, booking and guest registers, housekeeping, repairs and closed rooms, collections, payment methods, unpaid and refunds due, cancellations, free stays, exceptions and the Ministry summary. Each prints on A4 and downloads for Excel.', btn('Open the accommodation reports', '/temple/stay-reports', false, 'data-open-view="stay-reports"')),
    job('Food and prasada reports', 'Nineteen reports: meals given by day, Annadanam head counts, prasada sales, orders, batches and their reconciliation, quality holds, wastage, shelf life, uncollected coupons, refunds, closed services, items sold online, food registration, kitchen entries, limits, exceptions and the Ministry summary. Kannada, A4 print and Excel download.', btn('Open the food reports', '/temple/food-reports', false, 'data-open-view="food-reports"') + ' ' + btn('Food and prasada today', '/temple/food-dashboard', false, 'data-open-view="food-dashboard"')),
    job('Procurement and stores reports', 'Twenty reports: purchase requests and approvals, budget and commitment, vendors, quotation comparison, purchase orders, goods received, item stock, stock movement, stock by location, batch and expiry, reorder, consumption, kitchen issue reconciliation, physical counts, damage and disposal, supplier invoices, expenditure and the Ministry summary. Kannada, A4 print and Excel download. Supplier bank details never appear.', btn('Open the stores reports', '/temple/stores-reports', false, 'data-open-view="stores-reports"') + ' ' + btn('Procurement and stores today', '/temple/stores-dashboard', false, 'data-open-view="stores-dashboard"')),
    job('Calendar, rituals and seva reports', 'Twenty-two reports: the ritual calendar, recurring series, deities and home visits, priest assignment, qualification and leave, reservations, completion, unfulfilled bookings, sponsored and complimentary places, the priest\'s sankalpa list, materials, seva prasada, exceptions, revenue, refunds, cancellations, decisions waiting and the Ministry summary. Kannada, A4 print and Excel download. A devotee\'s sankalpa details appear only in the priest\'s list.', btn('Open the ritual reports', '/temple/ritual-reports', false, 'data-open-view="ritual-reports"') + ' ' + btn('Rituals and seva today', '/temple/ritual-dashboard', false, 'data-open-view="ritual-dashboard"')),
    job('Jewellery and heritage reports', 'Twenty-three reports: the asset register by kind and shrine, gifts and hundi finds, provenance, valuation and history, custody and handovers, ritual issues and returns, overdue returns, inspections and discrepancies, missing and damaged items, incidents, restoration, insurance and renewals, decisions waiting and the full history. Values not recorded are never counted as zero. Kannada, A4 print and Excel download.', btn('Open the jewellery and heritage reports', '/temple/heritage-reports', false, 'data-open-view="heritage-reports"')),
  ].join(''), 'data-pa="run"');
  const rows = (list: Today['incoming']['modules']) => list.filter(m => m.month.receipts > 0 || m.today.receipts > 0).map(m => {
    const view = m.direction === 'out' ? 'payments' : 'register';
    return `<tr data-today-module="${e(m.module)}:${m.today.receipts}:${m.today.netMinor}"><th scope="row">${e(m.label)}</th><td class="num">${m.today.receipts}</td><td class="num">${rupees(m.today.netMinor)}</td>` +
      `<td class="num">${m.month.receipts}</td><td class="num">${rupees(m.month.netMinor)}</td><td>${btn('Open', `${viewUrl(view)}?report=summary&module=${encodeURIComponent(m.module)}&${dayQuery(v.from, v.today)}`, false, `data-open-module="${e(m.module)}"`)}</td></tr>`;
  }).join('');
  const modules = (title: string, list: Today['incoming']['modules'], total: { today: Totals; month: Totals }, none: string, attr: string) => card(title, rows(list)
    ? `<div class="table-wrap"><table class="report-table" ${attr}><caption class="sr-only">${e(title)}</caption><thead><tr><th scope="col">Module</th><th scope="col" class="num">Today</th><th scope="col" class="num">Net today</th><th scope="col" class="num">This month</th><th scope="col" class="num">Net this month</th><th scope="col"></th></tr></thead><tbody>${rows(list)}` +
      `<tr class="report-total" data-today-total="${total.today.receipts}:${total.today.netMinor}:${total.month.receipts}:${total.month.netMinor}"><th scope="row">Total</th><td class="num">${total.today.receipts}</td><td class="num">${rupees(total.today.netMinor)}</td><td class="num">${total.month.receipts}</td><td class="num">${rupees(total.month.netMinor)}</td><td></td></tr></tbody></table></div>`
    : `<p class="pa-none">${e(none)}</p>`, `data-pa="${e(attr.replace(/^data-/, ''))}"`);
  const q = (module: string, from = v.today) => `module=${module}&${dayQuery(from, v.today)}`;
  const file = (label: string, kind: 'summary' | 'transactions', module: string, from: string) => ['pdf', 'csv'].map(f =>
    `<a class="button btn-secondary" href="${e(`${reportsHome}/report.${f}?report=${kind}&${q(module, from)}`)}" data-today-${f}="${e(kind)}:${e(module)}:${from === v.today ? 'today' : 'month'}">${e(label)} (${f.toUpperCase()})</a>`).join(' ');
  const downloads = card('Download', `<p class="pa-lead">The PDF is ready to print with lines for the preparer, the accountant and the Executive Officer. The CSV opens in Excel.</p>` +
    `<div class="pa-job"><div><b>Today</b><span>Collection register and money out for ${e(longDay(v.today))}</span></div><div class="pa-actions">${file('Register', 'summary', 'all', v.today)} ${file('Money out', 'summary', 'all-out', v.today)}</div></div>` +
    `<div class="pa-job"><div><b>This month so far</b><span>From ${e(v.from)} to ${e(v.today)}</span></div><div class="pa-actions">${file('Register', 'summary', 'all', v.from)} ${file('Money out', 'summary', 'all-out', v.from)}</div></div>`, 'data-pa="downloads"');
  const cut = v.truncated ? '<p class="note" data-report-truncated>This month has more records than one report reads, so the month figures are incomplete. Choose a shorter period in the report pages.</p>' : '';
  const note = card('Who reads this', '<p class="pa-lead">The Executive Officer, the appointed administrator, the accountant and the finance approver read their own temple here. Reports only read: nothing on these pages changes a receipt, a ticket or a payment. Each read is kept in the audit trail with counts and totals only.</p>', 'data-pa="who"');
  return `<div class="pa-page" data-am-page="reports-today" data-reports-board>${tiles}${quiet}${cut}<div class="pa-two">${jobs}${note}</div>` +
    modules('Money in by module', v.incoming.modules, v.incoming, 'No collection in any module yet this month.', 'data-today-in') +
    modules('Money out by module', v.outgoing.modules, v.outgoing, 'No payment made yet this month.', 'data-today-out') + downloads + '</div>';
}

// Ministry: the temples in the officer's area. Each opens its collection summary (never its individual transactions).
export function ministryLanding(temples: { id: string; name: string; registryCode: string; jurisdiction?: string }[], today: string) {
  const rows = temples.map(t => `<div class="pa-job" data-ministry-report-temple="${e(t.id)}"><div><b>${e(t.name)}</b><span>${e(t.registryCode)}${t.jurisdiction ? ' · ' + e(t.jurisdiction) : ''}</span></div><div>${btn('Collection summary', `${ministryReportsHome}?temple=${encodeURIComponent(t.id)}`, false, `data-open-temple="${e(t.id)}"`)}</div></div>`).join('');
  return `<div class="pa-page" data-am-page="reports-ministry" data-reports-board>` +
    card('Temples in your area', `<p class="pa-lead">Collection summary of a temple in your area, for ${e(longDay(today))} and any period you choose: one line per transaction type with the first and last receipt or ticket number, the count and the total. Individual transactions stay with the temple.</p>` +
      (rows || '<p class="pa-none">No temple is in your area yet.</p>'), 'data-pa="temples"') + '</div>';
}
