// Sanitation location report screens (pre-GCP batch 8, M12-01): /temple/sanitation-locations (CSV at /temple/sanitation-locations/report.csv)
// and the Ministry view /ministry/sanitation-locations with a temple drill-down /ministry/sanitation-locations/<temple>. src/sanitation-insights.ts
// authorizes every read; this page decides only what to show.
import { drawer as basicDrawer, escapeHtml } from './drawer.ts';
import type { PanelOptions } from './drawer.ts';
import { card, wrap } from './sanitation-board.ts';
import type { Panel } from './drawer.ts';
import { input } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import type { SanitationInsights } from './sanitation-insights.ts';
const drawer = (o: PanelOptions) => basicDrawer({ ...o, body: wrap('locations', /class="pa-card/.test(o.body) ? o.body : card('', o.body)) });

const e = escapeHtml;
export const sanitationLocationsUrl = '/temple/sanitation-locations';
export const ministrySanitationLocationsUrl = '/ministry/sanitation-locations';
const pct = (x: number | null) => x === null ? '—' : x + '%';
type Report = Awaited<ReturnType<SanitationInsights['locations']>>;

function rules(v: { productionReady: boolean; missing: string[]; rules: Record<string, { state: string; orderReference?: string }> }) {
  return `<details class="note" data-sx-rules="${v.productionReady ? 'ready' : 'pending'}"><summary>Rules SX-1 and SX-2: ${v.productionReady ? 'decided by the department' : 'proposed values awaiting the department (' + e(v.missing.join(', ')) + ')'}</summary><ul>${
    Object.entries(v.rules).map(([id, s]) => `<li data-rule-source="${e(id)}:${e(s.state)}"><strong>${e(id)}</strong> ${e(s.state === 'demo-default' ? 'proposed value, development only' : s.state === 'approved-synthetic-fixture' ? 'approved synthetic fixture (never production)' : 'approved by order ' + (s.orderReference ?? ''))}</li>`).join('')}</ul></details>`;
}
export function locationsPanel(r: Report): Panel {
  const t = r.totals;
  const locations = r.locations.map(l => section(l.label || 'Location not named',
    `<p data-location="${e(l.label)}:${l.rounds}:${l.inspected}:${l.firstTimePass}:${l.repeats}">${l.activeAreas} area(s) · ${l.rounds} rounds · ${l.missed} missed · first-time pass ${pct(l.passRate)} · ${l.failedCritical} critical failures · ${l.actionsOverdue} actions overdue · ${l.roomsOnHold} rooms on hold · ${l.repeats ? chip(l.repeats + ' repeat failure(s)', 'danger') : '0 repeat failures'}</p>` +
    table({ caption: 'Areas', head: ['Area', 'Rounds', 'Submitted', 'Late', 'Missed', 'Inspected', 'Pass rate', 'Failed (C/M/m)', 'Reinspection fails', 'Actions open', 'Overdue', 'Repeats'], numeric: [1, 2, 3, 4, 5, 6, 8, 9, 10, 11], attrs: `data-location-areas="${e(l.label)}"`,
      rows: l.areas.map(a => [`${e(a.code)} <small>${e(a.name)}</small>`, String(a.rounds), String(a.submitted), String(a.late), a.missed ? chip(String(a.missed), 'danger') : '0', String(a.inspected), pct(a.passRate),
        `${a.failedCritical}/${a.failedMajor}/${a.failedMinor}`, String(a.reinspectionFails), String(a.actionsOpen), String(a.actionsOverdue), a.repeats ? `<span data-area-repeats="${e(a.code)}:${a.repeats}">${chip(String(a.repeats), 'danger')}</span>` : '0']), empty: '' }))).join('');
  const repeats = table({ caption: `Repeat failures (${r.repeatFrom} to ${r.to})`, head: ['Location', 'Area', 'Item', 'Failures', 'Rounds', 'Last'], numeric: [3], attrs: 'data-repeats',
    rows: r.repeats.map(x => [e(x.location), e(x.areaCode), `<span data-repeat="${e(x.areaCode)}:${e(x.ref)}:${x.failures}">${e(x.checklistCode)} ${e(x.ref)}: ${e(x.item)}</span>${x.critical ? ' ' + chip('critical', 'danger') : ''}`, String(x.failures),
      x.rounds.map(y => `${e(y.number)} (${e(y.day)}, ${e(y.severity)}${y.kind === 'reinspection' ? ', reinspection' : ''})`).join('<br>'), e(x.lastDay)]),
    empty: 'No item failed often enough to count as a repeat.' });
  return drawer({ id: 'page-title', title: 'Sanitation by location', subtitle: `${r.temple.name} · ${r.from} to ${r.to} (IST)`, close: '/temple/sanitation', back: '/temple/sanitation', backLabel: 'Cleanliness and sanitation',
    actions: `<a class="button btn-secondary" href="${sanitationLocationsUrl}/report.csv?from=${e(r.from)}&amp;to=${e(r.to)}" data-locations-csv download>Download CSV</a>`,
    body: `<form method="get" action="${sanitationLocationsUrl}" class="inline-form">${input('from', 'From', `type="date" value="${e(r.from)}"`)}${input('to', 'To', `type="date" value="${e(r.to)}"`)}<button type="submit" class="btn-secondary">Show</button></form>` +
      `<p data-locations-totals="${t.locations}:${t.rounds}:${t.inspected}:${t.firstTimePass}:${r.repeats.length}">${t.locations} location(s), ${t.rounds} rounds, ${t.missed} missed, first-time pass ${pct(t.passRate)}; ${r.repeats.length} repeat failure(s) among ${r.failingPairs} failing item(s) (${pct(r.repeatRate)}). A repeat is an item of one area failing in ${r.settings.repeatThreshold} or more rounds within ${r.settings.repeatWindowDays} days.</p>` +
      rules(r) + section('Repeat failures', repeats) + locations });
}
export async function sanitationLocationsPage(svc: SanitationInsights, session: string, query: URLSearchParams): Promise<{ main: Panel }> {
  return { main: locationsPanel(await svc.locations(session, { from: query.get('from'), to: query.get('to') })) };
}
export function ministryLocationsPanel(v: Awaited<ReturnType<SanitationInsights['ministry']>>): Panel {
  return drawer({ id: 'page-title', title: 'Sanitation by location', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + v.scope.jurisdiction : ''} · ${v.from} to ${v.today} (IST)`, close: '/ministry',
    body: '<p class="note">Read only. Counts per temple; open a temple for its locations and repeat failures (no names, notes or photos).</p>' +
      table({ caption: 'Temples', head: ['Temple', 'Locations', 'Rounds', 'Missed', 'Pass rate', 'Repeat failures', 'Critical repeats', 'Lowest pass rate', 'Rules'], numeric: [1, 2, 3, 5, 6], attrs: 'data-ministry-locations',
        rows: v.rows.map(r => [`<a data-ministry-location-temple="${e(r.temple.id)}:${r.repeats}" href="${ministrySanitationLocationsUrl}/${encodeURIComponent(r.temple.id)}">${e(r.temple.name)}</a>`, String(r.locations), String(r.rounds), String(r.missed), pct(r.passRate),
          r.repeats ? chip(String(r.repeats), 'danger') : '0', String(r.criticalRepeats), r.worstLocation ? `${e(r.worstLocation.label ?? 'withheld')} ${pct(r.worstLocation.passRate)}` : '—', r.rulesMissing.length ? chip('proposed values', 'warn') : chip('decided', 'ok')]),
        empty: 'No temple in your scope.' }) });
}
export function ministryLocationsTemplePanel(v: Awaited<ReturnType<SanitationInsights['ministryTemple']>>): Panel {
  return drawer({ id: 'page-title', title: v.temple.name + ': sanitation by location', subtitle: `${v.from} to ${v.today} (IST)`, close: ministrySanitationLocationsUrl, back: ministrySanitationLocationsUrl, backLabel: 'All temples',
    body: table({ caption: 'Locations', head: ['Location', 'Areas', 'Rounds', 'Missed', 'Pass rate', 'Critical failures', 'Actions overdue', 'Rooms on hold', 'Repeats'], numeric: [2, 3, 5, 6, 7, 8], attrs: 'data-ministry-temple-locations',
        rows: v.locations.map(l => [`<span data-ministry-location="${e(l.label)}:${l.repeats}">${e(l.label)}</span>`, l.areas.map(a => e(a.code)).join(', '), String(l.rounds), String(l.missed), pct(l.passRate), String(l.failedCritical), String(l.actionsOverdue), String(l.roomsOnHold), String(l.repeats)]), empty: 'No areas.' }) +
      table({ caption: 'Repeat failures', head: ['Location', 'Area', 'Checklist item', 'Failures', 'Critical', 'Last'], numeric: [3], attrs: 'data-ministry-repeats',
        rows: v.repeats.map(r => [e(r.location ?? ''), e(r.areaCode), `${e(r.checklistCode)} ${e(r.ref)}`, String(r.failures), r.critical ? 'yes' : 'no', e(r.lastDay)]), empty: 'No repeat failures.' }) });
}
