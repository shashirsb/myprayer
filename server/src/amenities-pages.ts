import { ministryCascade } from './ministry-line.ts';
import { districtName } from './district-name.ts';
import { templeIdentifier } from './temple-profile.ts';
// Module 14 screens (Pilgrim Amenities). Temple: the amenities board (points by kind, how full, custody, today's work), one point's page (its
// records, the day's collections, the audit trail) with right drawers for every action: register a point, details and opening, fees (propose,
// approve), deposits (new deposit, the issued claim slip, return on token and check code, lost token, unclaimed items and disposal), custody and
// handover (blind count, dispute, takeover), bathing and rest entries, tonsure appointments and the barber roster, parking, vehicle services and
// bookings, routes (draft, publish, withdraw) and Festival Control's shuttles (read only), and the barbers' and priests' own work. Ministry:
// read-only counts per temple in scope, module enablement (two Ministry people) and the AM-1 … AM-12 rules. The services authorize every read and
// action; these pages only decide what to show.
import { AccessError } from './access.ts';
import { drawer as basicDrawer, escapeHtml } from './drawer.ts';
import type { Panel, PanelOptions } from './drawer.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import { chip, table } from './layout.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import type { PilotRules } from './pilot-rules.ts';
import type { RuleSource } from './rituals-policy.ts';
import { amenityDefaults, amenityKindLabels, amenityRules, audienceLabels, disposalLabels, facilityLabels, paymentModeLabels, routeKindLabels, vehicleClassLabels } from './amenities-policy.ts';
import type { AmenitySettings } from './amenities-policy.ts';
import type { AmenityDeposit, AmenityHandover, AmenityRoute, AmenityService } from './hospitality-store.ts';
import { personCard } from './eticket-path.ts';
import { chairHome, counterHome, hoursText, nameOf, needHelp, setupBlock, setupStops } from './amenities-desk.ts';
import { amenitiesHome, btn, card, claimsUrl, countersUrl, dark, eoWords, job, personName, plural, pricesUrl, tile, todayPage, todoItems, unitWords, waitingOn } from './amenities-board.ts';
import type { AmenityView } from './amenities-desk.ts';
import type { People } from './eticket-path.ts';
// "Tuesday 15 December" from an IST day (YYYY-MM-DD).
const dayText = (day: string) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });

export const amenitiesUrl = '/temple/amenities';
export const newAmenityPointUrl = amenitiesUrl + '/new';
export const amenityServicesUrl = amenitiesUrl + '/services';
export const amenityRoutesUrl = amenitiesUrl + '/routes';
export const amenityWorkUrl = amenitiesUrl + '/work';
export const amenityPointUrl = (id: string) => amenitiesUrl + '/' + encodeURIComponent(id);
export const amenityPanelUrl = (id: string, panel: string, query?: Record<string, string>) => amenityPointUrl(id) + '/' + panel + (query ? '?' + new URLSearchParams(query).toString() : '');
export const ministryAmenitiesUrl = '/ministry/amenities';
export const ministryAmenityTempleUrl = (id: string) => ministryAmenitiesUrl + '/temples/' + encodeURIComponent(id);
export const ministryAmenityRulesUrl = ministryAmenitiesUrl + '/rules';
export const ministryAmenityRuleUrl = (id: string, jurisdiction?: string) => ministryAmenityRulesUrl + '/' + encodeURIComponent(id) + (jurisdiction ? '?jurisdiction=' + encodeURIComponent(jurisdiction) : '');

const e = escapeHtml;
// Every page of this module is a full page of white cards (the E-tickets and Assets look): a titled block is a card, never a tab or a drawer.
const section = (title: string, body: string, _options?: { id?: string }) => card(title, body);
const drawer = (o: PanelOptions) => basicDrawer({ ...o, body: `<div class="pa-page" data-am-page="amenities-page">${/class="pa-card/.test(o.body) ? o.body : card('', o.body)}</div>` });
type Routed = { main: Panel; drawer?: Panel; scripts?: string[] } | null;
type H = Pick<HospitalityServices, 'amenities' | 'amenityOps'>;
type Overview = Awaited<ReturnType<H['amenityOps']['overview']>>;
type View = Awaited<ReturnType<H['amenityOps']['point']>>;
type Choices = Awaited<ReturnType<H['amenityOps']['choices']>>;
type MinistryView = Awaited<ReturnType<H['amenityOps']['ministryView']>>;
type MinistryTemple = Awaited<ReturnType<H['amenityOps']['ministryTemple']>>;
type RulesView = Awaited<ReturnType<PilotRules['overview']>>;
// A point summary (the fields depend on its kind).
type Sum = Overview['points'][number] & { [k: string]: any };

const label = (pairs: [string, string][], v: string) => pairs.find(([x]) => x === v)?.[1] ?? v;
// A person's name for a person id on these pages (the roster names the page was given, src/http.ts); the id when nobody matches.
type Named = { people?: People };
const who = (x: Named, id?: string | null) => (id && nameOf(x.people ?? {}, id)) || id || '';
const rupees = (minor: number) => '₹' + (minor / 100).toFixed(minor % 100 ? 2 : 0);
const isDeposit = (k: string) => k === 'footwear' || k === 'baggage' || k === 'phone';
const isVisit = (k: string) => k === 'bathing' || k === 'rest';
const unitLabel = (u: string) => u === 'token' ? 'per token' : u === 'item' ? 'per item' : u === 'person' ? 'per person' : 'per ' + label(vehicleClassLabels, u).toLowerCase();
const statusChip = (s: string, openNow = true) => s === 'open' ? (openNow ? chip('Open', 'ok') : chip('Open (outside hours)', 'warn')) : s === 'retired' ? chip('Retired', 'neutral') : chip('Closed', 'neutral');
const fullness = (occupancy: number, capacity: number) => { const pc = capacity ? Math.round(occupancy * 100 / capacity) : 0; return `${occupancy} of ${capacity} ${pc >= 100 ? chip('Full', 'danger') : pc >= 80 ? chip(pc + '%', 'warn') : chip(pc + '%', 'ok')}`; };
const ruleChip = (s?: RuleSource) => !s || s.state === 'demo-default' ? chip('Demo default (not approved)', 'warn')
  : s.state === 'approved-synthetic-fixture' ? chip(`Approved synthetic fixture v${s.version} (local only)`, 'neutral') : chip(`Approved v${s.version} · ${s.orderReference ?? ''}`, 'ok');
function rulesNote(rules: Record<string, RuleSource>, productionReady: boolean) {
  return `<details class="note" data-amenity-pending><summary>${productionReady ? 'Rules: decided by the department' : 'Rules: demo values for now, not yet decided by the department'}</summary><ul>${
    amenityRules.map(r => `<li data-rule-state="${e(r.id)}:${e(rules[r.id]?.state ?? 'demo-default')}"><strong>${e(r.id)} ${e(r.title)}</strong> ${ruleChip(rules[r.id])}<br>${e(r.rule)}</li>`).join('')}</ul></details>`;
}
const textarea = (name: string, text: string, attrs = '', value = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs}>${e(value)}</textarea></label>`;
const checkbox = (name: string, text: string, on = false) => `<label class="inline"><input type="checkbox" name="${e(name)}" value="true"${on ? ' checked' : ''}> ${e(text)}</label>`;
const optional = (name: string, text: string, options: [string, string][], none = 'None') => `<label>${e(text)} <select name="${e(name)}"><option value="">${e(none)}</option>${options.map(([v, l]) => `<option value="${e(v)}">${e(l)}</option>`).join('')}</select></label>`;
// Counter payment (AM-1): recorded offline at the counter; only when an approved fee applies.
const payment = (modes: string[], due: string) => `<fieldset data-amenity-payment><legend>Payment: ${e(due)} (recorded offline)</legend>` +
  `<label>Mode <select name="payment.mode"><option value="">None (no fee)</option>${paymentModeLabels.filter(([m]) => modes.includes(m)).map(([m, l]) => `<option value="${e(m)}">${e(l)}</option>`).join('')}</select></label>` +
  input('payment.reference', 'UPI or card reference (not for cash)', 'maxlength="40" spellcheck="false"') + input('payment.amount', 'Amount quoted (₹, optional check)', 'inputmode="decimal" pattern="\\d{1,6}(\\.\\d{1,2})?"') + '</fieldset>';
const feeText = (p: Pick<Sum, 'fees'>, unit: string) => { const f = p.fees.filter(x => x.unit === unit).sort((a, b) => b.version - a.version)[0]; return f && f.amountMinor ? rupees(f.amountMinor) + ' ' + unitLabel(unit) : 'Free'; };
function trail(events: View['events']) {
  if (!events) return '';
  return section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-amenity-events',
    rows: events.slice(-200).reverse().map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
      x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
}
const moduleNote = (state: string) => state === 'active' ? '' : `<p class="note" data-amenity-module="${e(state)}">Pilgrim amenities are <strong>${e(state.replace('_', ' '))}</strong> for this temple: ` +
  (state === 'suspended' ? 'items can still be returned and visitors let out, but nothing new is accepted.' : 'points can be registered and fees proposed, but nothing opens until the Ministry activates the module.') + '</p>';

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Temple: the board
function where(p: Sum) {
  if (isDeposit(p.kind)) return `<span data-point-held="${e(p.code)}:${p.held}">${fullness(p.occupancy, p.capacity)}</span>${p.unclaimed ? '<br>' + chip(p.unclaimed + ' unclaimed', 'warn') : ''}${p.locked ? ' ' + chip(p.locked + ' locked', 'danger') : ''}${p.lostPending ? ' ' + chip(p.lostPending + ' lost-token claim(s)', 'warn') : ''}`;
  if (isVisit(p.kind)) return `<span data-point-inside="${e(p.code)}:${p.occupancy}">${fullness(p.occupancy, p.capacity)}</span>${p.overstays ? ' ' + chip(p.overstays + ' over time', 'warn') : ''}`;
  if (p.kind === 'tonsure') return `<span data-point-tonsure="${e(p.code)}:${p.today?.booked ?? 0}">${p.today?.booked ?? 0} booked · ${p.today?.checkedIn ?? 0} in chairs · ${p.today?.completed ?? 0} done</span><br><small>${p.barbersToday.length} barber(s) on duty</small>`;
  if (p.kind === 'parking') return `<span data-point-parked="${e(p.code)}:${p.occupancy}">${Object.entries(p.classes ?? {}).map(([k, n]) => `${e(label(vehicleClassLabels, k))} ${p.classOccupancy?.[k] ?? 0}/${n}`).join(' · ')}</span>${p.overstays ? ' ' + chip(p.overstays + ' over time', 'warn') : ''}`;
  return `${p.offered ?? 0} service(s) offered`;
}
// The attendants' table of their own counters, kept whole under "More details" on My counter.
function counterRows(v: Overview, people: People) {
  return (v.points as Sum[]).map(p => [`<a href="${e(amenityPointUrl(p.id))}" data-point="${e(p.code)}">${e(p.name)}</a><br><small>${e(label(amenityKindLabels, p.kind))} · ${e(p.location)}</small>`,
    `${e(hoursText(p))}${p.accessible ? ' ' + chip('Step free', 'ok') : ''}${p.audience !== 'all' ? '<br><small>' + e(label(audienceLabels, p.audience)) + '</small>' : ''}`,
    `<span data-point-status="${e(p.code)}:${p.status}">${statusChip(p.status, p.openNow)}</span>`, where(p),
    isDeposit(p.kind) ? (p.custodian ? `<span data-point-custodian="${e(p.code)}">${e(personName(people, p.custodian.personId))}</span>` : chip('Nobody in charge', 'warn')) + (p.handover ? '<br>' + chip('Handover ' + p.handover.status, 'warn') : '') : '—']);
}
const counterTable = (v: Overview, people: People) => table({ caption: 'Counters', head: ['Counter', 'Hours', 'Open or closed', 'Now', 'In charge'], attrs: 'data-amenity-points', rows: counterRows(v, people), empty: 'No counters registered yet.' });
// "Today": one page for each person's job. Attendants see their counters, barbers their chair, everyone else the decisions, the jobs and the counters.
function boardPage(v: Overview, templeName: string, people: People = {}, stations: Record<string, number> | null = null, showSetup = false) {
  const view = v as unknown as AmenityView;
  const day = dayText(v.today);
  const counters = counterTable(v, people);
  if (v.mode === 'counter') return drawer({ id: 'page-title', title: 'My counter', subtitle: `${templeName} · ${day}`, close: '/temple', back: '/temple', backLabel: 'Home',
    actions: v.can.perform ? btn('People in my chair', amenityWorkUrl, false, 'data-amenity-work') : '', body: counterHome(view, people, counters + rulesNote(v.sources, v.productionReady)) });
  if (v.mode === 'performer') return drawer({ id: 'page-title', title: 'People in your chair', subtitle: `${templeName} · ${day}`, close: '/temple', back: '/temple', backLabel: 'Home',
    body: chairHome(view, people, v.points.length ? counters : '') });
  const setup = showSetup ? setupBlock(setupStops(view, stations), people) : '';
  return drawer({ id: 'page-title', title: 'Pilgrim amenities', subtitle: `${templeName} · ${day}`, close: '/temple', back: '/temple', backLabel: 'Overview',
    actions: (v.can.configure ? btn('Add a counter', newAmenityPointUrl, true, 'data-new-point') : '') + btn('Counters', countersUrl), body: moduleNote(v.moduleState) + todayPage(view, people, setup) });
}
// Counters: every counter of the temple with its hours, how full it is and who is in charge; the rules and the routes below.
function countersPage(v: Overview, templeName: string, people: People, staff: Record<string, string[]> | null) {
  const full = v.mode === 'temple';
  const rows = (v.points as Sum[]).map(p => [`<a href="${e(amenityPointUrl(p.id))}" data-point="${e(p.code)}"><b>${e(p.name)}</b></a><br><small>${e(label(amenityKindLabels, p.kind))} · ${e(p.location)}</small>` + (p.accessible ? ' ' + chip('Step free', 'ok') : '') +
      (p.audience !== 'all' ? '<br><small>For ' + e(label(audienceLabels, p.audience).toLowerCase()) + '</small>' : ''),
    `<span data-point-status="${e(p.code)}:${p.status}">${statusChip(p.status, p.openNow)}</span><br><small>${e(hoursText(p))}</small>`, where(p),
    (isDeposit(p.kind) ? (p.custodian ? `<span data-point-custodian="${e(p.code)}">${e(personName(people, p.custodian.personId))}</span>` : chip('Nobody in charge', 'warn')) + (p.handover ? '<br>' + chip('Handover ' + p.handover.status, 'warn') : '') : '—') +
      (staff ? `<br><small>${staff[p.station]?.length ? 'Desk staff: ' + e(staff[p.station]!.join(', ')) : 'Nobody works this desk yet'}</small>` : ''),
    btn('Open', amenityPointUrl(p.id))]);
  const top = `<p class="pa-actions">${v.can.configure ? btn('Add a counter', newAmenityPointUrl, true, 'data-new-point') : ''}${full ? btn('Vehicle services', amenityServicesUrl, false, 'data-amenity-services') + btn('Routes and shuttles', amenityRoutesUrl, false, 'data-amenity-routes') : ''}</p>`;
  const table1 = card('', table({ caption: 'Counters', head: ['Counter', 'Open or closed', 'Now', 'In charge', ''], attrs: 'data-amenity-points', rows, empty: v.can.configure ? 'No counters yet. Press “Add a counter” to register the first one.' : 'No counters registered yet.' }), 'data-pa="counters"');
  const routes = full ? card('Routes and shuttles', table({ caption: 'Routes', head: ['Route', 'Kind', 'Status'], attrs: 'data-amenity-route-list', rows: v.routes.map(r => [`${e(r.name)}<br><small>revision ${r.revision}</small>`, e(label(routeKindLabels, r.kind)), routeChip(r)]), empty: 'No routes yet.' }) + festivalTransport(v.festivalTransport)) : '';
  return drawer({ id: 'page-title', title: 'Counters', subtitle: `${templeName} · ${dayText(v.today)}`, close: amenitiesUrl, back: amenitiesUrl, backLabel: 'Today',
    body: moduleNote(v.moduleState) + `<div class="pa-page" data-am-page="amenities-counters" data-amenity-counters>${top}${table1}${routes}${card('Rules', rulesNote(v.sources, v.productionReady), 'data-pa="rules"')}</div>` });
}
// Prices: what each counter charges, the new price waiting for approval, and who decides it.
function pricesPage(v: Overview, templeName: string, people: People) {
  const eo = eoWords(people);
  const list = (v.points as Sum[]).filter(p => p.kind !== 'vehicle' && p.status !== 'retired');
  const now = (p: Sum) => { const units = [...new Set(p.fees.map(f => f.unit))]; return units.length ? units.map(u => e(feeText(p, u))).join(' · ') : 'Free'; };
  const rows = list.map(p => {
    const fp = p.feeProposal, mine = fp?.proposedBy === v.personId;
    const state = !fp ? chip('Decided', 'neutral') : chip('Waiting for approval', 'warn');
    const ask = fp ? `${e(rupees(fp.amountMinor))} ${e(unitWords(fp.unit))}<br><small>Asked by ${e(personName(people, fp.proposedBy))}: ${e(fp.reason)}</small>` : '—';
    const action = fp && v.can.fee && !mine ? `<span class="am-two-btn">${dark('Approve', amenityPanelUrl(p.id, 'fees'))}${btn('Reject', amenityPanelUrl(p.id, 'fees'))}</span>`
      : fp ? `<small>${mine ? 'You asked, so ' + e(eo) + ' decides.' : e(eo) + ' decides.'}</small>` : v.can.configure ? btn('Change price', amenityPanelUrl(p.id, 'fees')) : btn('See prices', amenityPanelUrl(p.id, 'fees'));
    return [`<a href="${e(amenityPanelUrl(p.id, 'fees'))}"><b>${e(p.name)}</b></a><br><small>${e(label(amenityKindLabels, p.kind))}</small>`, `<span data-point-fees="${e(p.code)}">${now(p)}</span>`, ask, state, action];
  });
  const lead = `<p class="pa-lead">A counter is free until a price is asked for and approved. ${e(eo)} approves prices; nothing is charged before that.</p>`;
  return drawer({ id: 'page-title', title: 'Prices', subtitle: `${templeName} · ${dayText(v.today)}`, close: amenitiesUrl, back: amenitiesUrl, backLabel: 'Today',
    body: `<div class="pa-page" data-am-page="amenities-prices" data-amenity-prices>${card('', lead + table({ caption: 'Prices', head: ['Counter', 'Price now', 'New price asked', 'Where it stands', ''], attrs: 'data-amenity-price-list', rows, empty: 'No counters yet.' }))}</div>` });
}
// Claims and counts: everything at the counters that needs the supervisor or the EO to decide, with the page that holds each form.
function claimsPage(v: Overview, templeName: string, people: People) {
  const items = todoItems(v as unknown as AmenityView, people).filter(t => ['lost', 'lost-pass', 'dispute', 'locked', 'unclaimed', 'disposal'].includes(t.kind));
  const rows = items.map(t => job(t.title, t.detail, t.decide ? `<span class="am-two-btn">${dark(t.decide[0], t.href)}${btn(t.decide[1], t.href)}</span>` : dark(t.action, t.href), `data-wait="${e(t.kind)}"`));
  const who = v.can.decide || v.can.approve ? 'You decide these.' : `${eoWords(people)} decides lost tokens, lost passes and count disagreements with you.`;
  return drawer({ id: 'page-title', title: 'Claims and counts', subtitle: `${templeName} · ${dayText(v.today)}`, close: amenitiesUrl, back: amenitiesUrl, backLabel: 'Today',
    body: `<div class="pa-page" data-am-page="amenities-claims" data-amenity-claims>${card('Waiting for a decision', `<p class="pa-lead">Lost tokens, lost passes, counts that do not match and items nobody collected. ${e(who)}</p>` + (rows.length ? rows.join('') : '<p class="pa-none">Nothing is waiting at the counters.</p>'), 'data-pa="first"')}</div>` });
}
const routeChip = (r: Pick<AmenityRoute, 'code' | 'revision' | 'status' | 'current'>) => `<span data-route="${e(r.code)}:${r.revision}:${r.status}${r.current ? ':current' : ''}">${r.status === 'published' ? chip('Published', 'ok') : r.status === 'draft' ? chip('Draft', 'warn') : chip(r.status, 'neutral')}</span>`;
function festivalTransport(list: Overview['festivalTransport']) {
  if (!list.length) return '<p class="note" data-festival-transport="0">No approved or live festival has shuttles or accessible routes at present (Festival Control).</p>';
  return list.map(f => `<h3 data-festival-transport="${e(f.number)}">${e(f.festival)} <small>${e(f.startDay)} to ${e(f.endDay)} · ${e(f.status)} · from Festival Control (read only)</small></h3>` +
    table({ caption: 'Festival shuttles', head: ['Code', 'Shuttle', 'Stops', 'Departures'], attrs: 'data-festival-shuttles', rows: f.shuttles.map(s => [e(s.code), `${e(s.name)}${s.accessible ? ' ' + chip('Accessible', 'ok') : ''}`, e(s.stops.join(' → ')), e(s.departures.join(', '))]), empty: 'None.' }) +
    table({ caption: 'Festival accessible routes', head: ['Code', 'Route', 'Step free', 'Assistance point'], attrs: 'data-festival-routes', rows: f.routes.map(r => [e(r.code), `${e(r.name)}: ${e(r.from)} → ${e(r.to)}`, r.stepFree ? chip('Step free', 'ok') : chip('Not step free', 'warn'), e(r.assistancePoint)]), empty: 'None.' })).join('');
}
function newPointDrawer(v: Overview, stations: { station: string; people: string[] }[] = []) {
  const s = v.settings;
  const body = !v.can.configure ? '<p>Counters are added by the module supervisor.</p>' : form('/v1/amenities/points', 'amenity-point-create', hidden('requestKey', key('amp')) +
    input('code', 'Short code for the counter, e.g. FW-1', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,11}" maxlength="12"') + select('kind', 'What it is', amenityKindLabels.filter(([k]) => k !== 'phone' || s.phonesAccepted)) +
    input('name', 'Name pilgrims see, e.g. North gate footwear', 'required minlength="3" maxlength="80"') + input('location', 'Where it is', 'required minlength="3" maxlength="120"') +
    input('station', 'Which counter desk staffs it (choose from the list)', 'required list="amenity-stations" pattern="[a-z0-9][a-z0-9\\-]{2,39}"' + (stations.length === 1 ? ` value="${e(stations[0].station)}"` : '')) +
    (stations.length ? `<datalist id="amenity-stations">${stations.map(x => `<option value="${e(x.station)}">${e(x.people.join(', '))}</option>`).join('')}</datalist>` : '') +
    input('capacity', 'How many at once (racks, people or chairs; leave empty for parking)', 'inputmode="numeric" pattern="\\d{1,5}"') +
    input('classes', `Parking only: places per vehicle, e.g. car:40, bus:6 (${s.vehicleClasses.join(', ')})`, 'maxlength="200"') +
    input('opens', 'Opens at', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d" value="06:00"') + input('closes', 'Closes at', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d" value="21:00"') +
    select('audience', 'For', audienceLabels, 'all') + checkbox('accessible', 'Step free, with help available') + input('reason', 'Why you are adding it', 'required minlength="5" maxlength="250"') +
    '<p class="consequence">The counter is added closed. Next: set its price (a second person approves it), then open it.</p>', 'Add counter');
  return drawer({ id: 'amenity-new-title', title: 'Add a counter', subtitle: 'Step 1 of setting up pilgrim amenities', close: amenitiesUrl, back: amenitiesUrl, backLabel: 'Today', body });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Temple: one point
function pointButtons(d: View) {
  const p = d.point as Sum, k = p.kind, full = d.mode === 'temple', counter = d.mode === 'counter';
  const b = (panel: string, text: string, attr: string, secondary = true) => `<a class="button${secondary ? ' btn-secondary' : ''}" href="${e(amenityPanelUrl(p.id, panel))}" ${attr}>${e(text)}</a> `;
  const out: string[] = [];
  if (isDeposit(k)) {
    if (counter) out.push(b('deposit', 'New deposit', 'data-amenity-deposit', false), b('return', 'Return items', 'data-amenity-return'), b('lost', 'Pilgrim lost the token', 'data-amenity-lost'));
    out.push(b('custody', counter ? 'Take charge or hand over' : 'Who is in charge', 'data-amenity-custody'));
    if (full) out.push(b('lost', 'Lost-token claims', 'data-amenity-lost'), b('unclaimed', 'Not collected', 'data-amenity-unclaimed'));
  }
  if (isVisit(k)) out.push(b('visits', counter ? 'Let people in or out' : 'Inside now', 'data-amenity-visits', !counter));
  if (k === 'tonsure') { out.push(b('tonsure', counter ? 'Walk-ins and check-in' : 'Appointments', 'data-amenity-tonsure', !counter)); if (d.can.supervise) out.push(b('barbers', 'Barbers on duty', 'data-amenity-barbers')); }
  if (k === 'parking') out.push(b('parking', counter ? 'Vehicles in and out' : 'Vehicles', 'data-amenity-parking', !counter));
  if (k === 'vehicle') out.push(b('vehicle', 'Service bookings', 'data-amenity-vehicle', !counter));
  if (full || d.can.fee) out.push(b('fees', 'Prices', 'data-amenity-fees'));
  if (d.can.configure || d.can.supervise) out.push(b('settings', 'Open, close or edit', 'data-amenity-settings'));
  return out.join('');
}
function pointPage(d: View, name: string) {
  const p = d.point as Sum, raw = d.raw;
  const units = Object.keys(raw.classes ?? {}).length ? Object.keys(raw.classes ?? {}) : raw.kind === 'footwear' ? ['token'] : isDeposit(raw.kind) ? ['item'] : raw.kind === 'vehicle' ? [] : ['person'];
  const n = d as unknown as Named;
  const summary = `<dl class="amen-facts" data-point-summary="${e(p.code)}:${p.status}"><dt>Status</dt><dd>${statusChip(p.status, p.openNow)} · ${e(hoursText(p))}</dd><dt>Now</dt><dd>${where(p)}</dd>` +
    (units.length ? `<dt>Price</dt><dd data-point-fees="${e(p.code)}">${units.map(u => e(feeText(p, u))).join(' · ')}${p.feeProposal ? ' ' + chip('New price waiting for approval', 'warn') : ''}</dd>` : '') +
    (isDeposit(p.kind) ? `<dt>In charge</dt><dd data-custodian="${e(p.custodian?.personId ?? 'none')}">${p.custodian ? e(who(n, p.custodian.personId)) + ' since ' + e(ist(p.custodian.since)) : 'Nobody is in charge'}${d.custodian ? ' ' + chip('You', 'ok') : ''}</dd>` : '') + '</dl>';
  const collections = Object.entries(d.collections);
  const coll = collections.length ? section('Collected today', table({ caption: 'Collections by mode', head: ['Mode', 'Count', 'Amount'], numeric: [1, 2], attrs: 'data-amenity-collections',
    rows: collections.map(([m, c]) => [e(label(paymentModeLabels, m)), String(c.count), rupees(c.amountMinor)]), empty: '' })) : '';
  const records = isDeposit(p.kind) ? (d.blind ? '<p class="note" data-amenity-blind>The list of deposits stays hidden until you take charge: count the racks yourself first.</p>'
    : section('Deposits', depositTable(d.deposits, 'data-amenity-deposits'))) : isVisit(p.kind) ? section('Inside now and recent', visitTable(d)) : p.kind === 'tonsure' ? section('Today\'s slots', slotTable(d))
    : p.kind === 'parking' ? section('Vehicles', vehicleTable(d)) : section('Services and bookings', serviceTable(d.services) + bookingTable(d));
  // Counter code, station, rules, the day's collections, the audit trail and the history: kept whole, one click away.
  const facts = `<dl><dt>Counter code</dt><dd>${e(p.code)} · ${e(p.number)}</dd><dt>Counter station</dt><dd>${e(p.station)}</dd></dl>`;
  const extra = facts + rulesNote(d.sources, false) + coll + trail(d.events) + (d.mode === 'temple' ? `<h3>History</h3>${historyList(raw.history)}` : '');
  const decisions = pointDecisions(d);
  const what = pointButtons(d);
  return drawer({ id: 'page-title', title: p.name, subtitle: `${label(amenityKindLabels, p.kind)} · ${p.location} · ${name}`, close: amenitiesUrl, back: d.mode === 'counter' ? amenitiesUrl : countersUrl, backLabel: d.mode === 'counter' ? 'My counter' : 'Counters',
    body: `<div class="pa-page" data-am-page="amenities-point">${decisions ? card('Waiting for a decision', decisions, 'data-pa="first" data-amenity-decisions') : ''}${card('Now', summary, 'data-pa="now"')}` +
      (what ? card('What you can do here', `<p class="pa-actions">${what}</p>`, 'data-pa="jobs"') : '') + records + needHelp(n.people ?? {}, 'if something here looks wrong or a pilgrim disputes a record.') +
      `<details class="path-more amen-classic"><summary>More details: codes, rules, collections and the audit trail</summary><div class="path-more-body">${extra}</div></details></div>` });
}
// What this person may decide on this counter, as buttons that open the page holding the form (item page: fees, claims, disposals, counts).
function pointDecisions(d: View) {
  const p = d.point as Sum, n = d as unknown as Named, people = n.people ?? {}, eo = eoWords(people), rows: string[] = [];
  const two = (yes: string, no: string, href: string) => `<span class="am-two-btn">${dark(yes, href)}${btn(no, href)}</span>`;
  const fp = p.feeProposal;
  if (fp) {
    const mine = fp.proposedBy === d.personId;
    rows.push(job(`New price: ${rupees(fp.amountMinor)} ${unitWords(fp.unit)}`, `Asked by ${personName(people, fp.proposedBy)}: “${fp.reason}”. Nothing is charged until it is approved.`,
      d.can.fee && !mine ? two('Approve', 'Reject', amenityPanelUrl(p.id, 'fees')) : `<small>${mine ? 'You asked, so ' : ''}${e(eo)} decides.</small>`, 'data-decision="fee"'));
  }
  if (p.lostPending && (d.can.supervise || d.can.decide)) rows.push(job(plural(p.lostPending, 'lost-token claim'), 'A pilgrim is waiting. Check what they describe, then release the items or reject the claim.', two('Release the items', 'Reject the claim', amenityPanelUrl(p.id, 'lost')), 'data-decision="lost"'));
  if (p.lostPassPending && (d.can.supervise || d.can.decide)) rows.push(job(plural(p.lostPassPending, 'lost-pass claim'), 'A driver is waiting at the exit. Check what was seen, then release the vehicle or reject the claim.', two('Release the vehicle', 'Reject the claim', amenityPanelUrl(p.id, 'parking')), 'data-decision="lost-pass"'));
  if (p.disposalPending && d.can.approve) rows.push(job(plural(p.disposalPending, 'disposal') + ' to decide', 'Items nobody collected. Check the method and the reason, then approve or keep holding them.', two('Approve', 'Keep holding', amenityPanelUrl(p.id, 'unclaimed')), 'data-decision="disposal"'));
  if (p.handover?.status === 'disputed' && (d.can.supervise || d.can.decide)) rows.push(job('The two counts do not match', 'Recount the racks with both attendants, then write down what you found.', dark('Resolve the count', amenityPanelUrl(p.id, 'custody')), 'data-decision="dispute"'));
  return rows.join('');
}
const depositChip = (x: Pick<AmenityDeposit, 'status' | 'locked' | 'lostClaim' | 'disposal' | 'sealBroken'>) => x.locked ? chip('Locked (wrong codes)', 'danger')
  : x.lostClaim?.status === 'pending' ? chip('Lost-token claim', 'warn') : x.disposal?.status === 'proposed' ? chip('Disposal proposed', 'warn')
  : x.status === 'held' ? chip('Held', 'ok') : x.status === 'unclaimed' ? chip('Unclaimed', 'warn') : x.status === 'returned' ? chip(x.sealBroken ? 'Returned (seal broken)' : 'Returned', x.sealBroken ? 'warn' : 'neutral') : chip(x.status, 'neutral');
const depositTable = (list: View['deposits'], attrs: string) => table({ caption: 'Deposits', head: ['Token', 'Items', 'Rack', 'Deposited', 'Status'], numeric: [1, 2], attrs,
  rows: list.map(x => [`<span data-deposit="${e(x.token)}:${x.status}${x.locked ? ':locked' : ''}">${e(x.token)}</span><br><small>${e(x.number)}</small>`, `${x.items}<br><small>${e(x.description)}${x.seal ? ' · seal ' + e(x.seal) : ''}</small>`,
    x.held ? String(x.rack) : '—', `${e(ist(x.depositedAt))}<br><small>${e(x.depositedBy)}</small>`, depositChip(x)]), empty: 'Nothing held.' });
const visitTable = (d: View) => table({ caption: 'Visits', head: ['Visit', 'Persons', 'Entered', 'Due out', 'State'], numeric: [1], attrs: 'data-amenity-visits-list',
  rows: d.visits.map(v => [`${e(v.number)}`, String(v.persons), e(ist(v.enteredAt)), e(ist(v.dueAt)),
    `<span data-visit="${e(v.number)}:${v.inside ? 'inside' : 'out'}${v.overstay ? ':overstay' : ''}">${v.inside ? (v.overstay || Date.parse(v.dueAt) < Date.now() ? chip('Inside, over time', 'warn') : chip('Inside', 'ok')) : chip('Left ' + ist(v.exitedAt), 'neutral')}</span>` +
      (v.inside && d.mode === 'counter' ? form('/v1/amenities/visits/exit', 'amenity-visit-exit', hidden('visit', v.id), 'Record exit', true) : '')]), empty: 'Nobody inside.' });
const apptChip = (s: string) => s === 'completed' ? chip('Completed', 'ok') : s === 'checked-in' ? chip('In the chair', 'ok') : s === 'booked' ? chip('Booked', 'warn') : s === 'no-show' ? chip('No-show', 'danger') : chip('Cancelled', 'neutral');
const slotTable = (d: View) => table({ caption: 'Slots of ' + d.day, head: ['Slot', 'Appointments', 'Walk-ins', 'Places (appointments / all)'], numeric: [1, 2], attrs: 'data-amenity-slots',
  rows: d.slots.map(s => [`<span data-slot="${e(s.start)}:${s.booked}:${s.walkIns}">${e(s.start)}</span>`, String(s.booked), String(s.walkIns), `${s.appointments} / ${s.total}`]), empty: 'The hall has no slots in its hours.' });
const vehicleTable = (d: View) => table({ caption: 'Vehicles', head: ['Pass', 'Class', 'Registration', 'In', 'State'], attrs: 'data-amenity-vehicles',
  rows: d.vehicles.map(v => [`${e(v.number)}`, e(label(vehicleClassLabels, v.vehicleClass)), e(v.plate ?? v.plateMasked), e(ist(v.enteredAt)),
    `<span data-vehicle="${e(v.number)}:${v.status}${v.lostPass?.status === 'pending' ? ':lost' : ''}">${v.status === 'parked' ? (v.lostPass?.status === 'pending' ? chip('Lost pass claim', 'warn') : v.overstay ? chip('Parked, over time', 'warn') : chip('Parked', 'ok')) : chip('Left ' + ist(v.exitedAt), 'neutral')}</span>`]), empty: 'No vehicles.' });
const serviceChip = (s: Pick<AmenityService, 'status'>) => s.status === 'active' ? chip('Offered', 'ok') : s.status === 'pending' ? chip('Awaiting approval', 'warn') : chip(s.status, 'neutral');
const serviceTable = (list: AmenityService[]) => table({ caption: 'Services', head: ['Service', 'Vehicles', 'Per day', 'Fee', 'Status'], numeric: [2], attrs: 'data-amenity-service-list',
  rows: list.map(s => [`${e(s.code)} ${e(s.name)}<br><small>${e(s.number)} · ${s.durationMinutes} min</small>`, e(s.vehicleClasses.map(c => label(vehicleClassLabels, c)).join(', ')), String(s.dailyCapacity), s.amountMinor ? rupees(s.amountMinor) : 'Free',
    `<span data-service="${e(s.code)}:${s.status}">${serviceChip(s)}</span>`]), empty: 'No services.' });
const bookingTable = (d: View) => table({ caption: 'Bookings', head: ['Booking', 'Service', 'Day', 'Vehicle', 'Status'], attrs: 'data-amenity-bookings',
  rows: d.bookings.map(b => [e(b.number), e(b.serviceName), e(b.day), `${e(label(vehicleClassLabels, b.vehicleClass))} ${e(b.plateMasked)}`, `<span data-booking="${e(b.number)}:${b.status}">${e(b.status)}</span>` +
    (b.status === 'booked' && (d.mode === 'counter' || d.can.supervise) ? form('/v1/amenities/services/bookings/cancel', 'amenity-booking-cancel', hidden('booking', b.id) + input('reason', 'Reason', 'required minlength="5" maxlength="200"'), 'Cancel', true) : '')]), empty: 'No bookings.' });

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Temple: drawers of one point
const close = (id: string) => amenityPointUrl(id);
function depositDrawer(d: View) {
  const p = d.point as Sum, s = d.settings, unit = p.kind === 'footwear' ? 'token' : 'item';
  const can = d.mode === 'counter' && (d.custodian || !s.custodyRequired);
  const body = !can ? `<p class="note" data-amenity-need-custody>Take charge of this counter first: go back to My counter and press “Take charge of this counter”.</p>`
    : form('/v1/amenities/deposits', 'amenity-deposit', hidden('point', p.id) + hidden('requestKey', key('adp')) +
      input('items', `How many ${p.kind === 'footwear' ? 'pairs' : 'pieces'}? (1 to ${s.maxItemsPerToken})`, 'required inputmode="numeric" pattern="\\d{1,2}" value="1"') +
      input('description', 'What is it? Never write names or phone numbers', 'required minlength="3" maxlength="160" placeholder="' + (p.kind === 'footwear' ? 'Two pairs, brown sandals' : p.kind === 'phone' ? 'Black phone in a red cover' : 'Blue cloth bag') + '"') +
      (p.kind === 'phone' ? input('seal', 'Seal number on the pouch', (s.phoneSealRequired ? 'required ' : '') + 'pattern="[A-Za-z0-9\\-]{4,24}"') : '') +
      (p.fees.some(f => f.unit === unit && f.amountMinor) ? payment(s.paymentModes, feeText(p, unit)) : '') +
      `<p class="consequence">Next you see a token and a ${s.checkCodeDigits}-digit check code. Write both on the pilgrim’s slip. The code is shown only once.</p>`, 'Take deposit and show the code');
  return drawer({ id: 'amenity-deposit-title', title: 'New deposit', subtitle: `${p.code} · ${fullness(p.occupancy, p.capacity).replace(/<[^>]+>/g, '')}`, close: close(p.id), back: close(p.id), backLabel: p.name, body });
}
function issuedDrawer(d: View) {
  const p = d.point as Sum, x = d.issued;
  const body = !x ? '<p class="note" data-amenity-issued="expired">The check code is shown only to the attendant who issued it, for a few minutes. Use the token and the code written on the slip.</p>'
    : `<div class="claim-slip" data-claim-slip="${e(x.token)}"><p>Token</p><p class="claim-token" data-claim-token>${e(x.token)}</p><p>Check code</p><p class="claim-code" data-claim-code>${e(x.checkCode)}</p>` +
      `<p><small>${e(p.name)} · ${e(p.location)} · open ${e(p.opens)}–${e(p.closes)}. Items not collected within ${d.settings.unclaimedAfterHours} hours move to the unclaimed store.</small></p></div>` +
      '<p class="consequence amen-warn"><strong>Write the check code on the pilgrim’s slip now.</strong> It cannot be shown again. Without it the items come back only through a lost-token claim.</p>';
  return drawer({ id: 'amenity-issued-title', title: 'Claim slip', subtitle: p.code, close: close(p.id), back: close(p.id), backLabel: p.name, actions: `<a class="button" href="${e(amenityPanelUrl(p.id, 'deposit'))}" data-amenity-deposit>Next deposit</a> <a class="button btn-secondary" href="${amenitiesUrl}">Back to my counter</a>`, body });
}
function returnDrawer(d: View) {
  const p = d.point as Sum;
  const can = d.mode === 'counter' && (d.custodian || !d.settings.custodyRequired);
  const body = !can ? '<p class="note" data-amenity-need-custody>Only the attendant holding custody of this counter returns items.</p>'
    : form('/v1/amenities/deposits/return', 'amenity-return', input('token', 'Token number on the slip', 'required pattern="[A-Za-z0-9\\-]{3,24}" spellcheck="false" placeholder="' + e(p.code) + '-0001"') + input('checkCode', 'Check code on the slip', 'required inputmode="numeric" pattern="\\d{4,8}" autocomplete="off"') +
      (p.kind === 'phone' ? select('sealIntact', 'Seal on the pouch', [['yes', 'Intact'], ['no', 'Broken or tampered']]) + input('note', 'Note (required when the seal is broken)', 'maxlength="250"') : '') +
      `<p class="consequence">Hand the items back only when this says they are returned. After ${d.settings.maxCheckFailures} wrong codes the deposit locks and only the supervisor can release it.</p>`, 'Check and return items') +
      `<details class="path-more"><summary>Everything held now</summary>${depositTable(d.deposits.filter(x => x.status === 'held' || x.status === 'unclaimed'), 'data-amenity-held')}</details>`;
  return drawer({ id: 'amenity-return-title', title: 'Return items', subtitle: p.name + ' · match the token and the check code', close: close(p.id), back: close(p.id), backLabel: p.name, body });
}
function lostDrawer(d: View, depositId: string | null) {
  const p = d.point as Sum, s = d.settings;
  const pending = d.deposits.filter(x => x.lostClaim?.status === 'pending');
  const chosen = depositId ? d.deposits.find(x => x.id === depositId) : undefined;
  const claim = d.mode === 'counter' ? section('Record a lost-token claim', form('/v1/amenities/deposits/lost', 'amenity-lost-claim', select('deposit', 'Which deposit is it? Match what the pilgrim describes',
    d.deposits.filter(x => (x.status === 'held' || x.status === 'unclaimed') && x.lostClaim?.status !== 'pending').map(x => [x.id, `${x.token} · rack ${x.held ? x.rack : '—'} · ${x.description}`] as [string, string])) +
    input('description', 'What the pilgrim says they left', 'required minlength="5" maxlength="200" placeholder="Brown sandals, size 8, left at 7 am"') + input('idNote', 'Identity card seen: its type only, never its number', (s.lostTokenIdNoteRequired ? 'required ' : '') + 'minlength="5" maxlength="200" placeholder="Aadhaar card seen"') +
    `<p class="consequence">${s.lostTokenApproval ? 'Ask the pilgrim to wait. The supervisor checks the claim and releases the items; you do not hand anything over yet.' : 'The items can be released at once; the claim is recorded.'}</p>`, 'Send the claim to the supervisor')) : '';
  const decide = d.can.supervise || d.can.decide ? section('Claims awaiting a decision', pending.length ? pending.map(x => `<div data-lost-claim="${e(x.token)}"><p><strong>${e(x.token)}</strong> · ${e(x.description)}<br><small>Claim: ${e(x.lostClaim!.description)} · recorded by ${e(who(d as unknown as Named, x.lostClaim!.by))} · ${e(ist(x.lostClaim!.at))}</small></p>` +
    (x.lostClaim!.by === d.personId ? '<p class="note">You recorded this claim; another supervisor decides.</p>' : form('/v1/amenities/deposits/lost/decide', 'amenity-lost-decide', hidden('deposit', x.id) + select('decision', 'Decision', [['approve', 'Release the items'], ['reject', 'Reject the claim']]) +
      input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Record decision')) + '</div>').join('') : '<p>No pending claims.</p>') : '';
  const shown = chosen ? `<p data-lost-result="${e(chosen.token)}:${chosen.status}:${chosen.lostClaim?.status ?? ''}">${e(chosen.token)}: ${depositChip(chosen)}${chosen.lostClaim ? ' · claim ' + e(chosen.lostClaim.status) : ''}</p>` : '';
  return drawer({ id: 'amenity-lost-title', title: 'Pilgrim lost the token', subtitle: p.name, close: close(p.id), back: close(p.id), backLabel: p.name, body: shown + claim + decide });
}
function custodyDrawer(d: View, c: Choices) {
  const p = d.point as Sum, raw = d.raw;
  const pending = d.handovers.find(h => h.status === 'pending'), disputed = d.handovers.filter(h => h.status === 'disputed');
  const parts: string[] = [`<p data-custody="${e(raw.custodian?.personId ?? 'none')}">${raw.custodian ? `In charge: <strong>${e(who(d as unknown as Named, raw.custodian.personId))}</strong> since ${e(ist(raw.custodian.since))}` : 'Nobody is in charge of this counter.'}</p>`];
  if (d.mode === 'counter' && !raw.custodian && !pending) parts.push(section('Take charge', form('/v1/amenities/custody', 'amenity-take-custody', hidden('point', p.id), 'Take charge of this counter') + '<p class="consequence">Only an empty counter can be taken over this way. A counter with deposits is handed over with a count.</p>'));
  if (d.custodian && !pending) parts.push(section('Hand over at the end of your shift', form('/v1/amenities/handovers', 'amenity-handover', hidden('point', p.id) + hidden('requestKey', key('aho')) +
    input('count', 'Count the deposits on the racks yourself. How many?', 'required inputmode="numeric" pattern="\\d{1,5}"') + '<p class="consequence">Deposits and returns stop until the next attendant counts the racks and accepts.</p>', 'Hand over with this count')));
  if (pending && pending.from.personId === d.personId) parts.push(section('Your handover', `<p data-handover="${e(pending.number)}:pending">${e(pending.number)} awaiting the incoming attendant.</p>` + form('/v1/amenities/handovers/cancel', 'amenity-handover-cancel', hidden('handover', pending.id), 'Withdraw handover', true)));
  if (pending && pending.from.personId !== d.personId && d.mode === 'counter') parts.push(section('Accept custody', `<p data-handover="${e(pending.number)}:pending">${e(who(d as unknown as Named, pending.from.personId))} is handing this counter over to you.</p>` +
    form('/v1/amenities/handovers/accept', 'amenity-handover-accept', hidden('handover', pending.id) + input('count', 'Count the deposits on the racks yourself. How many?', 'required inputmode="numeric" pattern="\\d{1,5}"') +
      '<p class="consequence">Do not ask for the number; count the racks. If the counts differ, the supervisor recounts with you both.</p>', 'Accept with my count')));
  if (d.can.supervise) {
    const here = c.attendants.filter(a => a.station === raw.station);
    parts.push(section('Put someone else in charge (the person in charge is away)', here.length ? form('/v1/amenities/handovers/takeover', 'amenity-takeover', hidden('point', p.id) + hidden('requestKey', key('aho')) +
      select('person', 'Give custody to', here.map(a => [a.personId + '|' + a.assignmentId, who(d as unknown as Named, a.personId)] as [string, string])) + input('count', 'Your count of deposits on the racks', 'required inputmode="numeric" pattern="\\d{1,5}"') +
      input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Take over', true) : '<p>No one works at this counter\'s desk yet. Ask the access administrator to give a cashier this desk.</p>'));
  }
  if (d.can.supervise || d.can.decide) {
    parts.push(...disputed.map(h => section('Disputed ' + h.number, `<p data-handover="${e(h.number)}:disputed">Expected ${h.expected} · outgoing ${h.outgoingCount} · incoming ${h.incomingCount ?? '—'} · ${e(who(d as unknown as Named, h.from.personId))} → ${e(who(d as unknown as Named, h.to?.personId ?? ''))}</p>` +
      (h.from.personId === d.personId || h.to?.personId === d.personId ? '<p class="note">You were part of this handover; another supervisor resolves it.</p>'
        : form('/v1/amenities/handovers/resolve', 'amenity-handover-resolve', hidden('handover', h.id) + input('note', 'Resolution (what the recount found)', 'required minlength="5" maxlength="300"'), 'Resolve')))));
  }
  const rows = d.handovers.map((h: AmenityHandover) => [`<span data-handover-row="${e(h.number)}:${h.status}">${e(h.number)}</span><br><small>${e(h.kind)}</small>`, `${e(who(d as unknown as Named, h.from.personId))} → ${e(h.to ? who(d as unknown as Named, h.to.personId) : '…')}`,
    h.expected < 0 ? 'hidden' : `${h.expected} / ${h.outgoingCount} / ${h.incomingCount ?? '—'}`, e(h.status) + (h.resolution ? '<br><small>' + e(h.resolution.note) + '</small>' : '')]);
  parts.push(section('Handovers', table({ caption: 'Custody handovers', head: ['Handover', 'From → to', 'Expected / out / in', 'Status'], attrs: 'data-amenity-handovers', rows, empty: 'No handovers yet.' })));
  return drawer({ id: 'amenity-custody-title', title: 'Who is in charge', subtitle: p.name, close: close(p.id), back: close(p.id), backLabel: p.name, body: parts.join('') });
}
function unclaimedDrawer(d: View) {
  const p = d.point as Sum, s = d.settings;
  const list = d.deposits.filter(x => x.status === 'unclaimed');
  const rows = list.map(x => {
    const due = x.unclaimedAt ? new Date(Date.parse(x.unclaimedAt) + s.retentionDays * 86_400_000).toISOString() : '';
    const propose = d.can.supervise && (!x.disposal || x.disposal.status === 'rejected') ? (form('/v1/amenities/deposits/disposal', 'amenity-disposal-propose', hidden('deposit', x.id) + select('method', 'Disposal', disposalLabels.filter(([k]) => s.disposalMethods.includes(k))) +
      input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Propose disposal', true)) : '';
    const decide = x.disposal?.status === 'proposed' ? (d.can.approve && x.disposal.proposedBy !== d.personId ? form('/v1/amenities/deposits/disposal/decide', 'amenity-disposal-decide', hidden('deposit', x.id) +
      select('decision', 'Decision', [['approve', 'Approve disposal'], ['reject', 'Keep holding']]) + input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record decision') : `<small>${e(label(disposalLabels, x.disposal.method))} proposed by ${e(who(d as unknown as Named, x.disposal.proposedBy))}; a different approver decides.</small>`) : '';
    return [`<span data-unclaimed="${e(x.token)}">${e(x.token)}</span><br><small>${e(x.description)}</small>`, e(ist(x.unclaimedAt)), e(ist(due)), depositChip(x), propose + decide];
  });
  return drawer({ id: 'amenity-unclaimed-title', title: 'Unclaimed items', subtitle: `${p.code} · kept ${s.retentionDays} days`, close: close(p.id), back: close(p.id), backLabel: p.name,
    body: `<p class="note">Items not collected within ${s.unclaimedAfterHours} hours move here. They can still be returned on token and code. After ${s.retentionDays} days a supervisor may propose disposal; ${e(eoWords((d as unknown as Named).people ?? {}))} decides.</p>` +
      table({ caption: 'Unclaimed', head: ['Token', 'Unclaimed since', 'Disposal from', 'Status', ''], attrs: 'data-amenity-unclaimed-list', rows, empty: 'No unclaimed items.' }) });
}
function visitsDrawer(d: View) {
  const p = d.point as Sum, s = d.settings;
  const enter = d.mode === 'counter' ? section('Record an entry', form('/v1/amenities/visits', 'amenity-visit-enter', hidden('point', p.id) + hidden('requestKey', key('avs')) +
    input('persons', 'Persons entering', 'required inputmode="numeric" pattern="\\d{1,2}" value="1"') + (p.fees.some(f => f.unit === 'person' && f.amountMinor) ? payment(s.paymentModes, feeText(p, 'person')) : '') +
    `<p class="consequence">Allowed stay: ${p.kind === 'bathing' ? s.bathingMaxMinutes + ' minutes' : s.restMaxHours + ' hours'} (AM-7). Over-time visits are flagged, never charged extra.</p>`, 'Admit')) : '';
  return drawer({ id: 'amenity-visits-title', title: p.kind === 'bathing' ? 'Bathing ghat' : 'Rest hall', subtitle: `${p.code} · ${fullness(p.occupancy, p.capacity).replace(/<[^>]+>/g, '')}`, close: close(p.id), back: close(p.id), backLabel: p.name, body: enter + section('Visits', visitTable(d)) });
}
function tonsureDrawer(d: View) {
  const p = d.point as Sum, s = d.settings, raw = d.raw;
  const barbers = raw.barbers?.[d.day] ?? [];
  const counter = d.mode === 'counter';
  const book = counter ? `<details class="path-more"${d.day !== d.today ? ' open' : ''}><summary>Book for a later time or day</summary>` + form('/v1/amenities/tonsure', 'amenity-tonsure-book', hidden('point', p.id) + hidden('requestKey', key('atn')) +
    input('day', `Day (up to ${s.bookingWindowDays} days ahead)`, `required type="date" value="${e(d.day)}"`) + select('start', 'Slot', d.slots.map(x => [x.start, `${x.start} (${x.booked}/${x.appointments} booked)`] as [string, string])) +
    input('persons', `Persons (up to ${s.maxPersonsPerAppointment})`, 'required inputmode="numeric" pattern="\\d{1,2}" value="1"') + input('devoteeName', 'Name for the call-out', 'required minlength="2" maxlength="80"') +
    input('phone', 'Mobile (optional, erased after ' + s.contactRetentionDays + ' days)', 'pattern="[6-9]\\d{9}" inputmode="numeric"'), 'Book') + '</details>' : '';
  const walkIn = counter ? section('Someone is here now', form('/v1/amenities/tonsure', 'amenity-tonsure-walkin', hidden('point', p.id) + hidden('requestKey', key('atn')) + hidden('walkIn', 'true') +
      input('devoteeName', 'Name to call out', 'required minlength="2" maxlength="80"') + input('persons', 'How many people', 'required inputmode="numeric" pattern="\\d{1,2}" value="1"'), 'Add to the queue now') +
      '<p class="consequence">They join the current half-hour slot. Then check them in to a barber below.</p>') : '';
  const rows = d.appointments.map(a => [`<span data-appointment="${e(a.number)}:${a.status}">${e(a.start)}</span><br><small>${e(a.number)}${a.walkIn ? ' · walk-in' : ''}</small>`, `${e(a.devoteeName)} · ${a.persons}${a.phoneMasked ? '<br><small>' + e(a.phoneMasked) + '</small>' : ''}`,
    apptChip(a.status) + (a.barber ? '<br><small>' + e(who(d as unknown as Named, a.barber)) + '</small>' : ''),
    (counter && a.status === 'booked' ? form('/v1/amenities/tonsure/check-in', 'amenity-tonsure-checkin', hidden('appointment', a.id) + select('barber', 'Barber', barbers.map(b => [b, who(d as unknown as Named, b)] as [string, string])) +
      (p.fees.some(f => f.unit === 'person' && f.amountMinor) ? payment(s.paymentModes, feeText(p, 'person') + ' × ' + a.persons) : ''), 'Check in') : '') +
    ((counter || d.can.supervise) && a.status === 'booked' ? form('/v1/amenities/tonsure/cancel', 'amenity-tonsure-cancel', hidden('appointment', a.id) + input('reason', 'Reason', 'required minlength="5" maxlength="200"'), 'Cancel', true) : '')]);
  const days = [0, 1, 2].map(n => new Date(Date.parse(d.today + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10));
  const onDuty = barbers.length ? barbers.map(b => who(d as unknown as Named, b)).join(', ') : 'no barber on duty';
  return drawer({ id: 'amenity-tonsure-title', title: 'Tonsure', subtitle: `${p.name} · ${d.day} · ${onDuty}`, close: close(p.id), back: close(p.id), backLabel: p.name,
    body: `<p class="calendar-nav">${days.map(x => x === d.day ? `<strong>${e(x)}</strong>` : `<a href="${e(amenityPanelUrl(p.id, 'tonsure', { day: x }))}" data-tonsure-day="${e(x)}">${e(x)}</a>`).join(' · ')}</p>` +
      walkIn + section('Check in to a barber', table({ caption: 'Appointments', head: ['Time', 'Pilgrim', 'Status', ''], attrs: 'data-amenity-appointments', rows, empty: 'Nobody is booked for this day yet.' })) + book +
      `<details class="path-more"><summary>More details: every slot and the booking rules</summary><p class="note">One place per barber on duty in each half-hour slot; ${s.walkInPercent}% of places are kept for walk-ins. Check in from 30 minutes before the slot until ${s.noShowGraceMinutes} minutes after; after that the booking is marked as not come.</p>` +
      section('Slots', slotTable(d)) + '</details>' });
}
function barbersDrawer(d: View, c: Choices, day: string) {
  const p = d.point as Sum, raw = d.raw;
  const on = raw.barbers?.[day] ?? [];
  const body = !d.can.supervise ? '<p>The supervisor rosters barbers.</p>' : form('/v1/amenities/barbers', 'amenity-barbers', hidden('point', p.id) + input('day', 'Day', `required type="date" value="${e(day)}"`) +
    `<fieldset><legend>Barbers on duty (eligible ritual workers of this temple; at most ${raw.capacity} chairs)</legend>${c.performers.map(x => `<label class="inline"><input type="checkbox" name="barbers[]" value="${e(x)}"${on.includes(x) ? ' checked' : ''}> ${e(who(d as unknown as Named, x))}</label>`).join(' ') || 'Nobody eligible.'}</fieldset>` +
    '<p class="consequence">A barber with someone in the chair cannot be taken off the roster.</p>', 'Save roster');
  return drawer({ id: 'amenity-barbers-title', title: 'Barbers on duty', subtitle: `${p.code} · ${day}`, close: close(p.id), back: close(p.id), backLabel: p.name, body: `<p data-barbers="${e(day)}:${on.length}">On duty: ${e(on.join(', ') || 'nobody')}</p>` + body });
}
function parkingDrawer(d: View) {
  const p = d.point as Sum, s = d.settings, raw = d.raw;
  const counter = d.mode === 'counter';
  const classes = Object.keys(raw.classes ?? {}).filter(k => s.vehicleClasses.includes(k));
  const anyFee = raw.fees.some(f => f.amountMinor);
  const park = counter ? section('Vehicle in', form('/v1/amenities/parking', 'amenity-park', hidden('point', p.id) + hidden('requestKey', key('apk')) + select('vehicleClass', 'Class', classes.map(k => [k, `${label(vehicleClassLabels, k)} (${raw.classOccupancy?.[k] ?? 0}/${raw.classes![k]}) · ${feeText(p, k)}`] as [string, string])) +
    input('plate', 'Registration number', 'required minlength="6" maxlength="14" spellcheck="false" autocapitalize="characters"') + (anyFee ? payment(s.paymentModes, 'as per class') : ''), 'Issue pass')) : '';
  const out = counter ? section('Vehicle out', form('/v1/amenities/parking/exit', 'amenity-unpark', input('passNumber', 'Pass number', 'required minlength="8" maxlength="40" spellcheck="false"') + input('plate', 'Registration number on the vehicle', 'required minlength="6" maxlength="14"') +
    '<p class="consequence">The pass and the registration must match.</p>', 'Let out', true) +
    form('/v1/amenities/parking/lost', 'amenity-lost-pass', hidden('point', p.id) + input('plate', 'Registration number (lost pass)', 'required minlength="6" maxlength="14"') + input('note', 'What was checked (papers, keys; no numbers)', 'required minlength="5" maxlength="200"'), 'Record lost pass', true)) : '';
  const pending = d.vehicles.filter(v => v.lostPass?.status === 'pending');
  const decide = (d.can.supervise || d.can.decide) && pending.length ? section('Lost passes awaiting release', pending.map(v => `<div data-lost-pass="${e(v.number)}"><p>${e(v.number)} · ${e(v.plateMasked)} · recorded by ${e(who(d as unknown as Named, v.lostPass!.by))}: ${e(v.lostPass!.note)}</p>` +
    (v.lostPass!.by === d.personId ? '<p class="note">You recorded this; another supervisor decides.</p>' : form('/v1/amenities/parking/lost/decide', 'amenity-lost-pass-decide', hidden('pass', v.id) + select('decision', 'Decision', [['approve', 'Release the vehicle'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Record decision')) + '</div>').join('')) : '';
  return drawer({ id: 'amenity-parking-title', title: 'Parking', subtitle: `${p.code} · stay up to ${s.maxStayHours} hours`, close: close(p.id), back: close(p.id), backLabel: p.name, body: park + out + decide + section('Vehicles', vehicleTable(d)) });
}
function vehicleDrawer(d: View) {
  const p = d.point as Sum, s = d.settings;
  const offered = d.services.filter(x => x.status === 'active');
  const book = d.mode === 'counter' && offered.length ? section('Book a service', form('/v1/amenities/services/bookings', 'amenity-service-book', hidden('requestKey', key('avb')) +
    select('service', 'Service', offered.map(x => [x.id, `${x.code} ${x.name} · ${x.amountMinor ? rupees(x.amountMinor) : 'free'} · ${x.dailyCapacity} per day`] as [string, string])) +
    input('day', `Day (up to ${s.bookingWindowDays} days ahead)`, `required type="date" value="${e(d.today)}"`) + select('vehicleClass', 'Vehicle class', vehicleClassLabels.filter(([k]) => s.vehicleClasses.includes(k))) +
    input('plate', 'Registration number', 'required minlength="6" maxlength="14"') + input('devoteeName', 'Devotee name', 'required minlength="2" maxlength="80"') + payment(s.paymentModes, 'the service fee'), 'Book')) : '';
  return drawer({ id: 'amenity-vehicle-title', title: 'Vehicle service bookings', subtitle: p.code, close: close(p.id), back: close(p.id), backLabel: p.name, body: (offered.length ? '' : '<p class="note">No service is offered yet: the officer proposes one and a different approver approves it (Vehicle services).</p>') + book + section('Services', serviceTable(d.services)) + section('Bookings', bookingTable(d)) });
}
function feesDrawer(d: View) {
  const p = d.point as Sum, raw = d.raw, s = d.settings;
  const units = raw.kind === 'parking' ? Object.keys(raw.classes ?? {}) : raw.kind === 'footwear' ? ['token'] : isDeposit(raw.kind) ? ['item'] : raw.kind === 'vehicle' ? [] : ['person'];
  const fp = raw.feeProposal;
  const rows = raw.fees.slice().sort((a, b) => b.version - a.version).map(f => [`v${f.version}`, e(unitLabel(f.unit)), f.amountMinor ? rupees(f.amountMinor) : 'Free', `${e(who(d as unknown as Named, f.proposedBy))} → ${e(who(d as unknown as Named, f.approvedBy))}<br><small>${e(ist(f.approvedAt))} · ${e(f.approval)}${f.authorityReference ? ' · ' + e(f.authorityReference) : ''}</small>`]);
  const propose = d.can.configure && units.length && !fp ? section('Propose a fee', form('/v1/amenities/fees', 'amenity-fee-propose', hidden('point', p.id) + select('unit', 'Charged', units.map(u => [u, unitLabel(u)] as [string, string])) +
    input('amount', `Amount in ₹ (0 for free; at most ₹${s.maxFeeRupees})`, 'required inputmode="decimal" pattern="\\d{1,5}(\\.\\d{1,2})?"') + input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
    `<p class="consequence">${s.independentFeeApproval ? e(eoWords((d as unknown as Named).people ?? {})) + ' approves it before it is charged.' : 'It applies at once (no approval required).'}</p>`, 'Propose fee')) : '';
  const decide = fp ? section('Awaiting approval', `<p data-fee-proposal="${e(fp.unit)}:${fp.amountMinor}">${e(unitLabel(fp.unit))}: ${rupees(fp.amountMinor)} proposed by ${e(who(d as unknown as Named, fp.proposedBy))} · ${e(fp.reason)}</p>` +
    (d.can.fee && fp.proposedBy !== d.personId ? form('/v1/amenities/fees/decide', 'amenity-fee-decide', hidden('point', p.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="300"') +
      '<p class="consequence">Your current authority instrument is recorded with the decision.</p>', 'Record decision') : `<p class="note">${e(eoWords((d as unknown as Named).people ?? {}))} decides.</p>`)) : '';
  return drawer({ id: 'amenity-fees-title', title: 'Fees', subtitle: p.code, close: close(p.id), back: close(p.id), backLabel: p.name, body: table({ caption: 'Approved fees', head: ['Version', 'Unit', 'Amount', 'Proposed → approved'], attrs: 'data-amenity-fee-list', rows, empty: 'No fee: the amenity is free.' }) + decide + propose });
}
function settingsDrawer(d: View) {
  const p = d.point as Sum, raw = d.raw, v = String(raw.version);
  const update = d.can.configure && raw.status !== 'retired' ? section('Details', form('/v1/amenities/points/update', 'amenity-point-update', hidden('point', p.id) + hidden('version', v) +
    input('name', 'Name', `required minlength="3" maxlength="80" value="${e(raw.name)}"`) + input('location', 'Location', `required minlength="3" maxlength="120" value="${e(raw.location)}"`) +
    (raw.kind === 'parking' ? input('classes', 'Places per class (e.g. car:40, bus:6)', `required value="${e(Object.entries(raw.classes ?? {}).map(([k, n]) => k + ':' + n).join(', '))}"`)
      : raw.kind === 'vehicle' ? '' : input('capacity', 'Capacity', `required inputmode="numeric" pattern="\\d{1,5}" value="${raw.capacity}"`)) +
    input('opens', 'Opens', `required pattern="([01]\\d|2[0-3]):[0-5]\\d" value="${e(raw.opens)}"`) + input('closes', 'Closes', `required pattern="([01]\\d|2[0-3]):[0-5]\\d" value="${e(raw.closes)}"`) +
    checkbox('accessible', 'Accessible', raw.accessible) + input('reason', 'Reason', 'required minlength="5" maxlength="250"') + '<p class="consequence">Capacity never goes below what is in use now.</p>', 'Save details')) : '';
  const next: [string, string][] = raw.status === 'open' ? [['closed', 'Close'], ['retired', 'Retire']] : raw.status === 'closed' ? [['open', 'Open'], ['retired', 'Retire']] : [];
  const status = next.length && (d.can.supervise || d.can.configure) ? section('Open, close or retire', form('/v1/amenities/points/status', 'amenity-point-status', hidden('point', p.id) + hidden('version', v) + select('status', 'Change to', next) +
    input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Change status')) : '';
  return drawer({ id: 'amenity-settings-title', title: 'Details and opening', subtitle: `${p.code} · ${raw.status}`, close: close(p.id), back: close(p.id), backLabel: p.name, body: `<p data-point-state="${e(raw.code)}:${raw.status}">${statusChip(raw.status, p.openNow)}</p>` + status + update });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Temple: board-level drawers
function servicesDrawer(v: Overview) {
  const s = v.settings, people = (v as unknown as Named).people ?? {};
  const desks = (v.points as Sum[]).filter(p => p.kind === 'vehicle' && p.status !== 'retired');
  const propose = v.can.configure && desks.length ? section('Propose a service', form('/v1/amenities/services', 'amenity-service-propose', hidden('requestKey', key('avc')) + select('point', 'Vehicle-service desk', desks.map(p => [p.id, p.name] as [string, string])) +
    input('code', 'Service code', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,15}" maxlength="16"') + input('name', 'Name', 'required minlength="3" maxlength="80"') + input('description', 'Description', 'required minlength="5" maxlength="300"') +
    `<fieldset><legend>Vehicle classes</legend>${vehicleClassLabels.filter(([k]) => s.vehicleClasses.includes(k)).map(([k, l]) => `<label class="inline"><input type="checkbox" name="vehicleClasses[]" value="${e(k)}"> ${e(l)}</label>`).join(' ')}</fieldset>` +
    input('durationMinutes', 'Duration (minutes)', 'required inputmode="numeric" pattern="\\d{1,3}" value="20"') + input('dailyCapacity', `Bookings per day (up to ${s.maxServicesPerDay})`, 'required inputmode="numeric" pattern="\\d{1,4}"') +
    input('amount', `Fee in ₹ (0 or empty for free; at most ₹${s.maxFeeRupees})`, 'inputmode="decimal" pattern="\\d{1,5}(\\.\\d{1,2})?"') + input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
    `<p class="consequence">${s.serviceApproval ? e(eoWords(people)) + ' approves it before it is offered at a counter.' : 'It is offered at once.'}</p>`, 'Propose service'))
    : v.can.configure ? '<p class="note">Register a vehicle-service desk (kind: Vehicle services) first.</p>' : '';
  const rows = v.services.map(x => [`<b>${e(x.name)}</b><br><small>${e(x.code)} · ${x.durationMinutes} min · ${x.dailyCapacity}/day · ${x.amountMinor ? rupees(x.amountMinor) : 'free'}</small>`, `<span data-service="${e(x.code)}:${x.status}">${serviceChip(x)}</span>` + (x.decision ? `<br><small>${e(x.decision.outcome === 'approved' ? 'Approved' : 'Sent back')} by ${e(who(v as unknown as Named, x.decision.by))}</small>` : ''),
    (x.status === 'pending' && v.can.approve && x.proposedBy !== v.personId ? form('/v1/amenities/services/decide', 'amenity-service-decide', hidden('service', x.id) + select('decision', 'Decision', [['approve', 'Approve'], ['return', 'Return']]) + input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record decision') : x.status === 'pending' ? `<small>${x.proposedBy === v.personId ? 'You asked, so ' : ''}${e(eoWords(people))} decides.</small>` : '') +
    (v.can.configure && x.status !== 'withdrawn' ? form('/v1/amenities/services/withdraw', 'amenity-service-withdraw', hidden('service', x.id) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Withdraw', true) : '')]);
  return drawer({ id: 'amenity-services-title', title: 'Vehicle services', subtitle: 'Configured locally by this temple', close: amenitiesUrl, back: amenitiesUrl, backLabel: 'Today', body: table({ caption: 'Services', head: ['Service', 'Status', ''], attrs: 'data-amenity-services-list', rows, empty: 'No vehicle services.' }) + propose });
}
function routesDrawer(v: Overview) {
  const people = (v as unknown as Named).people ?? {};
  const draft = v.can.configure ? section('Draft a route or a revision', form('/v1/amenities/routes', 'amenity-route-draft', hidden('requestKey', key('art')) + input('code', 'Route code (an existing code is revised)', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,15}" maxlength="16"') +
    select('kind', 'Kind', routeKindLabels) + input('name', 'Name', 'required minlength="3" maxlength="80"') + input('from', 'From', 'required minlength="2" maxlength="80"') + input('to', 'To', 'required minlength="2" maxlength="80"') +
    textarea('waypoints', 'Waypoints, one per line', 'data-rows="waypoints" rows="3"') + input('distanceKm', 'Distance (km)', 'inputmode="decimal" pattern="\\d{1,4}(\\.\\d)?"') + checkbox('stepFree', 'Step free all the way') +
    `<fieldset><legend>Facilities on the way</legend>${facilityLabels.map(([k, l]) => `<label class="inline"><input type="checkbox" name="facilities[]" value="${e(k)}"> ${e(l)}</label>`).join(' ')}</fieldset>` +
    textarea('departures', 'Shuttle departures (HH:MM), one per line', 'data-rows="departures" rows="3"') + textarea('notes', 'Notes for pilgrims', 'maxlength="400" rows="2"') +
    `<p class="consequence">${e(eoWords(people))} publishes it. A published revision replaces the earlier one on the public page.</p>`, 'Save draft')) : '';
  const rows = v.routes.map(r => [`<b>${e(r.name)}</b><br><small>${e(r.code)} · revision ${r.revision}</small>`, `${e(label(routeKindLabels, r.kind))}<br><small>${e(r.from)} → ${e(r.to)}${r.distanceKm !== undefined ? ' · ' + r.distanceKm + ' km' : ''}${r.stepFree ? ' · step free' : ''}</small>`, routeChip(r),
    (r.status === 'draft' && v.can.publish && r.draftedBy !== v.personId ? form('/v1/amenities/routes/publish', 'amenity-route-publish', hidden('route', r.id), 'Publish') : r.status === 'draft' ? `<small>${r.draftedBy === v.personId ? 'You drafted it, so ' : ''}${e(eoWords(people))} publishes it.</small>` : '') +
    ((v.can.configure || v.can.publish) && (r.status === 'draft' || r.status === 'published') ? form('/v1/amenities/routes/withdraw', 'amenity-route-withdraw', hidden('route', r.id) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Withdraw', true) : '')]);
  return drawer({ id: 'amenity-routes-title', title: 'Routes and shuttles', subtitle: 'Pilgrimage routes and shuttle information', close: amenitiesUrl,
    body: table({ caption: 'Routes', head: ['Route', 'From and to', 'Status', ''], attrs: 'data-amenity-routes-list', rows, empty: 'No routes yet.' }) + draft + section('Festival shuttles and accessible routes', festivalTransport(v.festivalTransport)) });
}
function workDrawer(v: Overview) {
  const w = v.work;
  const body = !w ? '<p>Barbers and priests see their work here.</p>' : section('Tonsure: people in your chair', table({ caption: 'Tonsure', head: ['Appointment', 'Hall', 'Persons', ''], attrs: 'data-my-tonsure',
    rows: w.tonsure.map(a => [`<span data-my-appointment="${e(a.number)}">${e(a.number)}</span><br><small>${e(a.start)}</small>`, e(a.pointCode), String(a.persons), form('/v1/amenities/tonsure/complete', 'amenity-tonsure-complete', hidden('appointment', a.id), 'Mark completed')]), empty: 'Nobody is checked in to you.' })) +
    section('Vehicle services booked for today', table({ caption: 'Vehicle services', head: ['Booking', 'Service', 'Vehicle', ''], attrs: 'data-my-vehicle-services',
      rows: w.vehicle.map(b => [`<span data-my-booking="${e(b.number)}">${e(b.number)}</span>`, e(b.serviceName), `${e(label(vehicleClassLabels, b.vehicleClass))} ${e(b.plate)}`, form('/v1/amenities/services/bookings/complete', 'amenity-service-complete', hidden('booking', b.id), 'Mark performed')]), empty: 'None today.' }));
  return drawer({ id: 'amenity-work-title', title: 'My work today', subtitle: v.personId, close: amenitiesUrl, back: amenitiesUrl, backLabel: 'Today', body });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
async function optionalRead<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export async function amenityTemplePage(h: H, session: string, name: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams(), people: People = {}): Promise<Routed> {
  const v = await h.amenityOps.overview(session).catch(error => { if (error instanceof AccessError && error.status === 403) return null; throw error; });
  if (!v) {
    // A counter cashier without an amenity point at their station (the board is refused by the service).
    if (b) return null;
    return { main: drawer({ id: 'page-title', title: 'Pilgrim amenities', subtitle: name, close: '/temple', back: '/temple', backLabel: 'Overview',
      body: '<p class="note" data-amenity-no-counter>No amenity counter uses your desk yet. Ask the amenities administrator to add one for your desk.</p>' }) };
  }
  // Attendants bound to each station (setup stop "Give each counter a person"); only the officer and the supervisor may read them.
  const readsStaff = v.mode === 'temple' && (v.can.configure || v.can.supervise);
  const chosen = readsStaff ? await h.amenityOps.choices(session) : null;
  const stations = chosen ? chosen.attendants.reduce<Record<string, number>>((m, a) => (m[a.station] = (m[a.station] ?? 0) + 1, m), {}) : null;
  const stationList = chosen && v.can.configure ? Object.values(chosen.attendants.reduce<Record<string, { station: string; people: string[] }>>((m, a) => {
    const x = m[a.station] ??= { station: a.station, people: [] }; const n = who({ people }, a.personId); if (!x.people.includes(n)) x.people.push(n); return m; }, {})) : [];
  const staff = chosen ? Object.fromEntries(Object.values(chosen.attendants.reduce<Record<string, { station: string; people: string[] }>>((m, a) => {
    const x = m[a.station] ??= { station: a.station, people: [] }; const n = who({ people }, a.personId); if (!x.people.includes(n)) x.people.push(n); return m; }, {})).map(x => [x.station, x.people])) : null;
  Object.assign(v, { people });
  const main = boardPage(v, name, people, stations, v.mode === 'temple' && (v.can.configure || v.can.fee));
  if (!b) return { main };
  if (b === 'counters' && !c && v.mode !== 'performer') return { main: countersPage(v, name, people, staff) };
  if (b === 'prices' && !c && v.mode === 'temple') return { main: pricesPage(v, name, people) };
  if (b === 'claims' && !c && v.mode === 'temple' && (v.can.supervise || v.can.decide || v.can.approve)) return { main: claimsPage(v, name, people) };
  if (b === 'new' && !c) return { main: newPointDrawer(v, stationList) };
  if (b === 'services' && !c && v.mode === 'temple') return { main: servicesDrawer(v) };
  if (b === 'routes' && !c && v.mode === 'temple') return { main: routesDrawer(v) };
  if (b === 'work' && !c) return { main: workDrawer(v) };
  if (!uuid.test(b)) return null;
  const panelDay = query.get('day');
  const d = await optionalRead(() => h.amenityOps.point(session, b, { issued: c === 'issued' ? query.get('deposit') : null, day: c === 'tonsure' ? panelDay : null }));
  if (!d) return null;
  Object.assign(d, { people });
  const page = pointPage(d, name);
  if (!c) return { main: page };
  const k = d.raw.kind;
  const choices = () => h.amenityOps.choices(session);
  if (isDeposit(k)) {
    if (c === 'deposit') return { main: depositDrawer(d) };
    if (c === 'issued') return { main: issuedDrawer(d) };
    if (c === 'return') return { main: returnDrawer(d) };
    if (c === 'lost') return { main: lostDrawer(d, query.get('deposit')) };
    if (c === 'custody') return { main: custodyDrawer(d, await choices()) };
    if (c === 'unclaimed' && d.mode === 'temple') return { main: unclaimedDrawer(d) };
  }
  if (isVisit(k) && c === 'visits') return { main: visitsDrawer(d) };
  if (k === 'tonsure' && c === 'tonsure') return { main: tonsureDrawer(d) };
  if (k === 'tonsure' && c === 'barbers') return { main: barbersDrawer(d, await choices(), panelDay && /^\d{4}-\d{2}-\d{2}$/.test(panelDay) ? panelDay : d.today) };
  if (k === 'parking' && c === 'parking') return { main: parkingDrawer(d) };
  if (k === 'vehicle' && c === 'vehicle') return { main: vehicleDrawer(d) };
  if (c === 'fees') return { main: feesDrawer(d) };
  if (c === 'settings') return { main: settingsDrawer(d) };
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Ministry
function ministryPage(v: MinistryView, people: Record<string, People> = {}) {
  const rows = v.rows.map(x => [`<a href="${e(ministryAmenityTempleUrl(x.temple.id))}" data-ministry-amenity="${e(x.temple.id)}">${e(x.temple.name)}</a>`, e(districtName(x.temple.jurisdiction)),
    `<span data-ministry-amenity-module="${e(x.temple.id)}:${e(x.module)}">${x.module === 'active' ? chip('Active', 'ok') : chip(x.module.replace('_', ' '), 'neutral')}</span>`,
    `${x.open} open of ${x.points}`, `<span data-ministry-amenity-deposits="${e(x.temple.id)}:${x.held}:${x.unclaimed}">${x.held} held · ${x.unclaimed} unclaimed</span>${x.locked ? ' · ' + chip(x.locked + ' locked', 'danger') : ''}${x.lostPending ? ' · ' + x.lostPending + ' lost-token' : ''}`,
    `${x.disposed} disposed · ${x.lostReleases} lost-token releases · ${x.sealsBroken ? chip(x.sealsBroken + ' seals broken', 'warn') : '0 seals broken'} · ${x.handoverDisputes ? chip(x.handoverDisputes + ' handover disputes', 'danger') : '0 disputes'}`,
    `${x.inside} inside${x.visitOverstays ? ' · ' + x.visitOverstays + ' over time' : ''}`, `${x.tonsureToday} today · ${x.tonsureCompleted} done · ${x.noShows} no-show`, `${x.parked} parked${x.parkingOverstays ? ' · ' + x.parkingOverstays + ' over time' : ''} · ${x.vehicleServices} services`]);
  const modules = v.canPropose || v.canDecide ? section('Module enablement (two Ministry people)', table({ caption: 'Amenities module per temple', head: ['Temple', 'State', 'Change'], attrs: 'data-ministry-amenity-modules',
    rows: v.rows.map(x => {
      const ch = x.pendingChange;
      const next = x.module === 'active' ? [['suspended', 'Suspend'], ['retired', 'Retire']] : [['active', 'Activate']];
      const action = ch ? (v.canDecide && ch.proposedBy !== v.personId ? form('/v1/hospitality/module/decide', 'amenity-module-approve', hidden('change', ch.id) + hidden('decision', 'approve') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), `Approve: ${ch.from} → ${ch.to}`)
          : `<span data-module-pending>${e(ch.from)} → ${e(ch.to)} proposed by ${e(ch.proposedBy)}; a different approver with jurisdiction decides</span>`)
        : v.canPropose && ministryCascade() ? form('/v1/hospitality/module/propose', 'amenity-module-propose', hidden('temple', x.temple.id) + hidden('module', 'amenities') + select('state', 'Change to', next as [string, string][]) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Propose') : '—';
      return [e(x.temple.name), e(x.module), action];
    }), empty: 'No temples in your scope.' })) : '';
  const missing = [...new Set(v.rows.flatMap(x => x.rulesMissing))].sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
  const w = v.rows[0]?.window ?? amenityDefaults.ministryWindowDays;
  // Redesigned view: one card per temple with what needs a look first, the Executive Officer to call; the full table and enablement below.
  const cards = v.rows.map(x => {
    const flags: [number, string][] = [[x.locked, 'deposits locked after wrong check codes'], [x.handoverDisputes, 'handover counts that did not match'], [x.sealsBroken, 'phone pouches returned with a broken seal'],
      [x.unclaimed, 'items not collected'], [x.lostPending, 'lost-token claims waiting'], [x.visitOverstays, 'groups over time in bathing or rest halls'], [x.parkingOverstays, 'vehicles parked over time']];
    const shown = flags.filter(([n]) => n > 0);
    const eo = (people[x.temple.id]?.['executive-officer'] ?? [])[0];
    return `<article class="amen-card" data-ministry-temple-card="${e(x.temple.id)}:${shown.length}"><header><span class="amen-kind">${e(districtName(x.temple.jurisdiction))} · ${x.module === 'active' ? 'Open' : e(x.module.replace('_', ' '))}</span>` +
      `<h3><a href="${e(ministryAmenityTempleUrl(x.temple.id))}">${e(x.temple.name)}</a></h3><p class="amen-where">${x.open} of ${x.points} counters open · ${x.held} items held · ${x.tonsureToday} tonsures today · ${x.parked} vehicles parked</p></header>` +
      (shown.length ? `<p class="amen-line" data-tone="wait">Needs a look: ${shown.map(([n, t]) => `${n} ${e(t)}`).join(' · ')}</p>` : '<p class="amen-line" data-tone="go">Nothing unusual in the last ' + w + ' days.</p>') +
      (eo ? personCard(eo, 'executive-officer', 'Temple contact') : '') + '</article>';
  }).join('');
  const lead = `<section class="counter-home" data-ministry-amenity-cards="${v.rows.length}"><p class="amen-kicker">Read only · last ${w} days</p><p class="amen-lead">${v.rows.filter(x => x.locked || x.handoverDisputes || x.sealsBroken || x.unclaimed || x.lostPending).length} of ${v.rows.length} temples need a look.</p>` +
    `<p class="amen-line" data-tone="${missing.length ? 'wait' : 'go'}">${missing.length ? `Rules ${e(missing[0]!)} to ${e(missing.at(-1)!)}: ${missing.length} still need a departmental decision. Temples can only use demo values until then.` : 'All amenity rules are decided by the department.'} <a href="${ministryAmenityRulesUrl}${v.scope.jurisdiction ? '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction) : ''}">See the rules</a></p>` +
    `<div class="amen-cards">${cards || '<p>No temples in your scope.</p>'}</div></section>`;
  return drawer({ id: 'page-title', title: 'Temple pilgrim amenities', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + districtName(v.scope.jurisdiction) : ''} · ${v.today} (IST)`, close: '/ministry',
    actions: `<a class="button btn-secondary" href="${ministryAmenityRulesUrl}${v.scope.jurisdiction ? '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction) : ''}" data-ministry-amenity-rules>Rules AM-1 to AM-12</a>`,
    body: lead + `<details class="path-more amen-classic"><summary>More details: every count, by temple, and module changes</summary><div class="path-more-body"><p class="note">Read only. Counts per temple in your scope (${w} days back where a period applies). Claim tokens, check codes, registration numbers, devotee names, phone numbers and staff names stay with each temple; nothing can be changed from here.</p>` +
      `<p class="note" data-amenity-rules-pending="${missing.length}">Rules without a departmental decision in your scope: ${e(missing.join(', ')) || 'none'}. Production use stays blocked until all are decided.</p>` +
      section('Temples', table({ caption: 'Pilgrim amenities by temple', head: ['Temple', 'District', 'Module', 'Points', 'Deposits', 'Exceptions', 'Bathing and rest', 'Tonsure', 'Parking and vehicles'], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-amenity-table' })) + modules + '</div></details>' });
}
function ministryTempleDrawer(t: MinistryTemple) {
  const rows = t.points.map(p => [`${e(p.name)}<br><small>${e(p.number)} · ${e(p.code)}</small>`, e(label(amenityKindLabels, p.kind)), `<span data-ministry-point="${e(p.code)}:${p.status}">${e(p.status)}</span>`,
    `${p.occupancy} of ${p.capacity}`, p.held !== null ? `${p.held} held · ${p.unclaimed} unclaimed · ${p.lostPending} lost-token` : p.today ? `${p.today.booked} booked · ${p.today.completed} done · ${p.today.noShow} no-show` : p.parked !== null ? `${p.parked} parked · ${p.overstays} over time` : p.inside !== null ? `${p.inside} groups inside · ${p.overstays} over time` : '—',
    p.fees ? String(p.fees) + ' fee version(s)' : 'Free']);
  return drawer({ id: 'ministry-amenity-temple-title', title: t.temple.name, subtitle: `${templeIdentifier(t.temple)} · ${districtName(t.temple.jurisdiction)} · read only`, close: ministryAmenitiesUrl,
    body: table({ caption: 'Amenity points', head: ['Point', 'Kind', 'Status', 'Occupancy', 'Today', 'Fees'], attrs: 'data-ministry-amenity-points', rows, empty: 'No amenity points.' }) });
}
type Spec = { label: string; type: string; min?: number; max?: number; options?: [string, string][] };
// A rule parameter in plain words ("Yes", "6", "Cash, UPI") instead of JSON.
const plainValue = (v: unknown, spec: Spec) => typeof v === 'boolean' ? (v ? 'Yes' : 'No') : Array.isArray(v) ? v.map(x => spec.options?.find(([k]) => k === x)?.[1] ?? String(x)).join(', ') || 'None' : String(v ?? '—');
const checks = (name: string, legend: string, options: [string, string][], chosen: string[] = []) => `<fieldset><legend>${e(legend)}</legend>${options.map(([v, l]) => `<label class="inline"><input type="checkbox" name="${e(name)}[]" value="${e(v)}"${chosen.includes(v) ? ' checked' : ''}> ${e(l)}</label>`).join(' ')}</fieldset>`;
function paramFields(ruleId: string, current: Record<string, unknown>) {
  const rule = amenityRules.find(r => r.id === ruleId)!;
  return Object.entries(rule.parameters as Record<string, Spec>).map(([k, spec]) => {
    const v = current[k];
    if (spec.type === 'int') return input('parameters.' + k, `${spec.label} (${spec.min} to ${spec.max})`, `inputmode="numeric" pattern="\\d{1,6}" value="${e(String(v ?? ''))}"`);
    if (spec.type === 'bool') return select('parameters.' + k, spec.label, [['true', 'Yes'], ['false', 'No']], String(v));
    return checks('parameters.' + k, spec.label, spec.options!, Array.isArray(v) ? v as string[] : []);
  }).join('');
}
function ministryRulesDrawer(v: RulesView, settings: AmenitySettings) {
  const rows = v.rules.map(r => {
    const def = amenityRules.find(x => x.id === r.id)!;
    const proposed = Object.entries(def.parameters as Record<string, Spec>).map(([k, spec]) => `${spec.label}: ${plainValue((settings as unknown as Record<string, unknown>)[k], spec)}`).join('; ');
    return [`<a href="${e(ministryAmenityRuleUrl(r.id, v.scope.jurisdiction))}" data-rule="${e(r.id)}">${e(r.id)}</a><br><small>${e(def.title)}</small>`, `<small>${e(proposed)}</small>`, `<small>${e(def.rationale)}</small>`, `<small>${e(def.approver)}</small>`,
      `<span data-rule-status="${e(r.id)}:${r.approved ? (r.approved.synthetic ? 'synthetic' : 'approved') : 'pending'}">${r.approved ? (r.approved.synthetic ? chip(`Synthetic fixture v${r.approved.version}`, 'neutral') : chip(`Approved v${r.approved.version}`, 'ok')) : chip('Pending departmental decision', 'warn')}</span>`,
      r.open ? `v${r.open.version} ${e(r.open.status)}` : '—'];
  });
  return drawer({ id: 'rules-title', title: 'Pilgrim amenity rules AM-1 to AM-12', subtitle: `${v.scope.stateScope} · ${districtName(v.scope.jurisdiction)}`, close: ministryAmenitiesUrl,
    body: '<p class="note">Each value is a proposal until the department issues a decision. A Ministry operator proposes a version, a different reviewer recommends, and a third person with a current authority instrument records the department\'s decision with its order reference, date and issuing authority. Production use of the amenities module stays blocked until every rule is decided.</p>' +
      `<form class="filters filters-inline" method="get" action="${ministryAmenityRulesUrl}"><label>District <input name="jurisdiction" value="${e(v.scope.jurisdiction)}" pattern="[a-z0-9\\-]{3,64}"></label><button type="submit" class="btn-secondary">Show</button></form>` +
      table({ caption: 'Rules', head: ['Rule', 'Proposed value (in effect where not decided)', 'Rationale', 'Required approver', 'Status', 'Open version'], attrs: 'data-amenity-rules', rows, empty: '' }) });
}
function ministryRuleDrawer(v: RulesView, ruleId: string, settings: AmenitySettings) {
  const r = v.rules.find(x => x.id === ruleId)!;
  const def = amenityRules.find(x => x.id === ruleId)!;
  const open = r.open;
  const jur = hidden('jurisdiction', v.scope.jurisdiction);
  const propose = !open && v.can.propose ? section('Propose a version', form('/v1/hospitality/rules/propose', 'rule-propose', hidden('rule', ruleId) + jur +
    textarea('text', 'Rule text as the department should approve it', 'minlength="20" maxlength="1200" required', def.rule) + paramFields(ruleId, settings as unknown as Record<string, unknown>) +
    input('reason', 'Why this version', 'minlength="5" maxlength="250" required'), 'Propose version')) : '';
  const review = open?.status === 'proposed' && v.can.review ? section('Review', open.proposedBy === v.personId ? '<p>You proposed this version; a different reviewer reviews it.</p>'
    : form('/v1/hospitality/rules/review', 'rule-review', hidden('version', open.id) + select('recommendation', 'Recommendation', [['approve', 'Recommend approval'], ['reject', 'Recommend rejection']]) +
      input('note', 'Review note', 'minlength="5" maxlength="500" required'), 'Record review')) : '';
  const decide = open?.status === 'reviewed' && v.can.decide ? section('Record the departmental decision', open.proposedBy === v.personId || open.review?.by === v.personId
    ? '<p>You proposed or reviewed this version; a third person records the decision.</p>'
    : '<p class="note">Enter only a decision the department has actually issued, exactly as in its order.</p>' + form('/v1/hospitality/rules/decide', 'rule-decide', hidden('version', open.id) +
      select('outcome', 'Department decided', [['approved', 'Approved'], ['rejected', 'Rejected']]) + input('orderReference', 'Order reference', 'minlength="3" maxlength="80" required') +
      input('orderDate', 'Order date', 'type="date" required') + input('authority', 'Issuing authority', 'minlength="3" maxlength="120" required') + input('note', 'Note', 'minlength="5" maxlength="500" required'), 'Record decision')) : '';
  const versions = table({ caption: 'Versions', head: ['Version', 'Status', 'Parameters', 'Proposed', 'Review', 'Decision'], attrs: 'data-rule-versions',
    rows: r.versions.map(x => [String(x.version), `<span data-rule-version="${x.version}:${e(x.status)}${x.synthetic ? ':synthetic' : ''}">${e(x.status)}${x.synthetic ? ' (synthetic)' : ''}</span>`, `<small>${e(JSON.stringify(x.parameters))}</small>`, `${e(x.proposedBy)} · ${e(ist(x.proposedAt))}`,
      x.review ? `${e(x.review.by)}: ${e(x.review.recommendation)}` : '—', x.decision ? `${e(x.decision.outcome)} · ${e(x.decision.orderReference)} (${e(x.decision.orderDate)}) · ${e(x.decision.authority)} · recorded by ${e(x.decision.by)}` : '—']), empty: 'No versions yet.' });
  return drawer({ id: 'rule-title', title: `${ruleId} ${def.title}`, subtitle: r.approved ? `Approved version ${r.approved.version}${r.approved.synthetic ? ' (synthetic fixture, local only)' : ''}` : 'Pending departmental decision', close: ministryAmenityRulesUrl + '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction),
    body: `<p><strong>Proposed rule:</strong> ${e(def.rule)}</p><p><strong>Rationale:</strong> ${e(def.rationale)}</p><p><strong>Required approver:</strong> ${e(def.approver)}</p>` + versions + propose + review + decide });
}
export async function amenityMinistryPage(h: H & { rules: PilotRules }, session: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams(),
  contacts?: (templeIds: string[]) => Promise<Record<string, People>>): Promise<Routed> {
  // Registry operators and approvers without oversight permission reach the rules only.
  const v = await h.amenityOps.ministryView(session).catch(error => { if (error instanceof AccessError && error.status === 403) return null; throw error; });
  const main = v ? ministryPage(v, contacts ? await contacts(v.rows.map(x => x.temple.id)).catch(() => ({})) : {}) : drawer({ id: 'page-title', title: 'Temple pilgrim amenities', subtitle: 'Pilgrim amenity rules', close: '/ministry',
    actions: `<a class="button btn-secondary" href="${ministryAmenityRulesUrl}" data-ministry-amenity-rules>Rules AM-1 to AM-12</a>`,
    body: '<p class="note">Your assignment does not include oversight of temple amenities; you can work on the amenity rules.</p>' });
  if (!v && b === 'temples') return null;
  if (!b) return { main };
  if (b === 'temples' && c) return { main: ministryTempleDrawer(await h.amenityOps.ministryTemple(session, c)) };
  if (b === 'rules') {
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'AM' });
    if (!c) return { main: ministryRulesDrawer(rv, amenityDefaults) };
    if (rv.rules.some(r => r.id === c)) return { main: ministryRuleDrawer(rv, c, amenityDefaults) };
  }
  return null;
}
