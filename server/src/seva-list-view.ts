// The priest's list for one day (Red Team Phase 3): the sankalpa details given by each devotee, grouped by seva, to read aloud.
// Read only. The gate scan, the Ministry reports and the public ticket check never carry these details (src/sankalpa.ts).
import { drawer, escapeHtml } from './drawer.ts';
import { table } from './layout.ts';
import { fieldLabels } from './sankalpa.ts';
import type { SankalpaEntry } from './sankalpa.ts';

export const sevaListUrl = '/temple/seva-list';
type Row = { receipt: string; offering: string; kind: string; quantity: number; slot: { date: string; start: string; end: string }; sankalpa: SankalpaEntry };
const cell = (entry: SankalpaEntry, f: 'gothra' | 'nakshatra' | 'rashi') => entry[f] ? escapeHtml(entry[f]!) : entry.unknown?.includes(f) ? '<em>not known</em>' : '—';

export function sevaListPanel(view: { date: string; rows: Row[] }, today: string) {
  const rows = view.rows.map(r => [escapeHtml(r.offering), `<code>${escapeHtml(r.receipt)}</code>`, String(r.quantity),
    r.sankalpa.name ? escapeHtml(r.sankalpa.name) : '—', cell(r.sankalpa, 'gothra'), cell(r.sankalpa, 'nakshatra'), cell(r.sankalpa, 'rashi'),
    (r.sankalpa.onBehalf ? 'Booked for another person. ' : '') + (r.sankalpa.family?.length ? escapeHtml(r.sankalpa.family.join(', ')) : '')]);
  const body = `<form method="get" action="${sevaListUrl}" class="inline-form"><label>Day <input type="date" name="date" value="${escapeHtml(view.date)}" required></label><button type="submit">Show</button>` +
    `<a class="btn-secondary" href="${sevaListUrl}?date=${escapeHtml(today)}">Today</a></form>` +
    '<p class="note">Personal and religious details. Use them for the sankalpa only; do not copy or share them. Use the browser’s Print for a paper copy.</p>' +
    table({ caption: 'Sankalpa details for the day', head: ['Seva', 'Receipt', 'People', fieldLabels.name.en, fieldLabels.gothra.en + ' · ' + fieldLabels.gothra.kn, fieldLabels.nakshatra.en + ' · ' + fieldLabels.nakshatra.kn, fieldLabels.rashi.en + ' · ' + fieldLabels.rashi.kn, 'Others'],
      numeric: [2], rows, empty: 'No paid seva on this day asked for sankalpa details.', attrs: 'data-seva-list' });
  return drawer({ id: 'seva-list-title', title: 'Seva list for the priest', subtitle: view.date, close: '/temple', back: '/temple', body });
}
