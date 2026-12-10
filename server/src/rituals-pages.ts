// Module 11 screens. Temple: the ritual calendar (occurrences in a window, overdue rituals, blackout days, festivals from approved calendar
// sources, the temple's sevas and the CR rules in effect) with right drawers for scheduling (once, recurrence, festival or tithi), blackout
// days, an occurrence (assign a qualified priest, reschedule, record fulfilment, cancel with its booking and refund impact), a series and its
// provenance, calendar sources and panchanga adoption, priest qualifications and seva requirements, the notification inbox, and the
// cancellations-and-refunds reconciliation. Ministry: read-only calendar oversight, statewide panchanga sources (propose and decide) and the
// CR-1 … CR-12 rules (propose, review, record the department's decision). Every read and action is authorized by the services; these pages
// only decide what to show.
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { addDays } from './hospitality-core.ts';
import type { RitualOccurrence, RitualSource } from './hospitality-store.ts';
import { form, hidden, historyList, input, ist, key, money, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import type { PilotRules } from './pilot-rules.ts';
import type { Rituals } from './rituals.ts';
import type { RitualConfig } from './rituals-calendar.ts';
import { blackoutCategoryLabels, cancelCategoryLabels, channelLabels, notifyEventLabels, qualificationLabels, repeatLabels, ritualRules, sourceKindLabels, tithiNames, weekdayLabels } from './rituals-policy.ts';
import type { RitualSettings, RuleSource } from './rituals-policy.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel } | null;
type Overview = Awaited<ReturnType<Rituals['overview']>>;
type OccurrenceDetail = Awaited<ReturnType<Rituals['occurrence']>>;
type SeriesDetail = Awaited<ReturnType<Rituals['series']>>;
type MinistryView = Awaited<ReturnType<Rituals['ministryView']>>;
type MinistryTemple = Awaited<ReturnType<Rituals['ministryTemple']>>;
type Reconciliation = Awaited<ReturnType<Rituals['reconciliation']>>;
type Inbox = Awaited<ReturnType<Rituals['notifications']>>;
type Sources = Awaited<ReturnType<RitualConfig['sources']>>;
type SourceDetail = Awaited<ReturnType<RitualConfig['source']>>;
type Qualifications = Awaited<ReturnType<RitualConfig['qualifications']>>;
type RulesView = Awaited<ReturnType<PilotRules['overview']>>;
type Events = OccurrenceDetail['events'];
type Shown = RitualOccurrence & { overdue: boolean };

export const ritualsUrl = '/temple/rituals';
export const newRitualUrl = ritualsUrl + '/new';
export const blackoutsUrl = ritualsUrl + '/blackouts';
export const ritualSourcesUrl = ritualsUrl + '/sources';
export const ritualSourceUrl = (id: string) => ritualSourcesUrl + '/' + encodeURIComponent(id);
export const qualificationsUrl = ritualsUrl + '/qualifications';
export const inboxUrl = ritualsUrl + '/notifications';
export const reconciliationUrl = ritualsUrl + '/reconciliation';
export const occurrenceUrl = (id: string) => ritualsUrl + '/occurrences/' + encodeURIComponent(id);
export const seriesUrl = (id: string) => ritualsUrl + '/series/' + encodeURIComponent(id);
export const ministryRitualsUrl = '/ministry/rituals';
export const ministryRitualsTempleUrl = (id: string) => ministryRitualsUrl + '/temples/' + encodeURIComponent(id);
export const ministrySourcesUrl = ministryRitualsUrl + '/sources';
export const ministrySourceUrl = (id: string) => ministrySourcesUrl + '/' + encodeURIComponent(id);
export const ministryRulesUrl = ministryRitualsUrl + '/rules';
export const ministryRuleUrl = (id: string, jurisdiction?: string) => ministryRulesUrl + '/' + encodeURIComponent(id) + (jurisdiction ? '?jurisdiction=' + encodeURIComponent(jurisdiction) : '');

const label = (pairs: [string, string][], v: string) => pairs.find(([x]) => x === v)?.[1] ?? v;
const weekdayName = (d: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
const statusChip = (o: Pick<Shown, 'status' | 'overdue'> & { priestId?: string; assigned?: boolean }) => o.status === 'fulfilled' ? chip('Fulfilled', 'ok') : o.status === 'cancelled' ? chip('Cancelled', 'neutral')
  : o.overdue ? chip('Overdue: no outcome recorded', 'danger') : (o.priestId || o.assigned) ? chip('Scheduled', 'ok') : chip('Scheduled, no priest', 'warn');
const ruleChip = (s?: RuleSource) => !s || s.state === 'demo-default' ? chip('Demo default (not approved)', 'warn')
  : s.state === 'approved-synthetic-fixture' ? chip(`Approved synthetic fixture v${s.version} (local only)`, 'neutral') : chip(`Approved v${s.version} · ${s.orderReference ?? ''}`, 'ok');
function rulesNote(rules: Record<string, RuleSource>, productionReady: boolean) {
  return `<details class="note" data-rituals-pending><summary>Rules in effect (CR-1 to CR-12): ${productionReady ? 'all decided by the department' : 'not all decided by the department; production use is blocked'}</summary><ul>${
    ritualRules.map(r => `<li data-rule-state="${e(r.id)}:${e(rules[r.id]?.state ?? 'demo-default')}"><strong>${e(r.id)} ${e(r.title)}</strong> ${ruleChip(rules[r.id])}<br>${e(r.rule)}</li>`).join('')}</ul></details>`;
}
function trail(events: Events) {
  if (!events) return '';
  return section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-ritual-events',
    rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
      x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
}
const occurrenceRows = (list: Shown[]) => list.map(o => [`${e(o.day)} <small>${e(weekdayName(o.day))}</small>`, `${e(o.start)}–${e(o.end)}`,
  `<a data-opens-drawer href="${e(occurrenceUrl(o.id))}" data-occurrence="${e(o.number)}">${e(o.itemName)}</a><br><small>${e(o.number)}${o.calendarRef?.festival ? ' · ' + e(o.calendarRef.festival) : o.calendarRef?.tithi ? ' · ' + e(o.calendarRef.tithi) : ''}</small>`,
  o.priestId ? `<span data-occurrence-priest="${e(o.number)}:${e(o.priestId)}">${e(o.priestId)}</span>` : '<span class="muted">Not assigned</span>',
  `<span data-occurrence-status="${e(o.number)}:${o.status}${o.overdue ? ':overdue' : ''}">${statusChip(o)}</span>`]);
const optionalSelect = (name: string, text: string, options: [string, string][], chosen = '', empty = '—') =>
  `<label>${e(text)} <select name="${e(name)}"><option value="">${e(empty)}</option>${options.map(([v, l]) => `<option value="${e(v)}"${v === chosen ? ' selected' : ''}>${e(l)}</option>`).join('')}</select></label>`;
const checks = (name: string, legend: string, options: [string, string][], chosen: string[] = []) =>
  `<fieldset><legend>${e(legend)}</legend>${options.map(([v, l]) => `<label class="inline"><input type="checkbox" name="${e(name)}[]" value="${e(v)}"${chosen.includes(v) ? ' checked' : ''}> ${e(l)}</label>`).join(' ')}</fieldset>`;
const textarea = (name: string, text: string, attrs = '', value = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs}>${e(value)}</textarea></label>`;

function templePage(v: Overview, templeName: string) {
  const prev = addDays(v.from, -v.days), next = addDays(v.from, v.days);
  const nav = `<p class="calendar-nav"><a href="${ritualsUrl}?from=${e(prev)}" data-calendar-prev>Earlier</a> · <a href="${ritualsUrl}" data-calendar-today>From today</a> · <a href="${ritualsUrl}?from=${e(next)}" data-calendar-next>Later</a></p>`;
  const calendar = table({ caption: `Rituals ${v.from} to ${v.to}`, head: ['Day', 'Time (IST)', 'Seva', 'Priest', 'Status'], attrs: 'data-ritual-calendar',
    rows: occurrenceRows(v.occurrences), empty: v.full ? 'Nothing scheduled in these days.' : 'No rituals are assigned to you in these days.' });
  const overdue = v.overdue.length ? section('Overdue: past their end with no outcome', table({ caption: 'Overdue rituals', head: ['Day', 'Time (IST)', 'Seva', 'Priest', 'Status'], attrs: 'data-ritual-overdue',
    rows: occurrenceRows(v.overdue), empty: '' })) : '';
  const blackouts = table({ caption: 'Temple blackout days', head: ['Day', 'Category'], attrs: 'data-blackout-days',
    rows: v.blackouts.map(d => [`<span data-blackout-day="${e(d.day)}:${e(d.blackout!.category)}">${e(d.day)} <small>${e(weekdayName(d.day))}</small></span>`, e(label(blackoutCategoryLabels, d.blackout!.category))]),
    empty: 'No blackout days ahead.' });
  const festivals = v.full ? section('Festivals from approved calendar sources', table({ caption: 'Festivals ahead', head: ['Festival', 'Days', 'Source', ''], attrs: 'data-ritual-festivals',
    rows: v.festivals.slice(0, 20).map(f => [`<span data-festival="${e(f.festival)}">${e(f.festival)}</span>`, f.days.map(d => `${e(d)} <small>${e(weekdayName(d))}</small>`).join(', '), `${e(f.sourceNumber)} <small>${e(f.kind)}</small>`,
      v.can.schedule ? `<a data-opens-drawer href="${e(newRitualUrl + '?repeat=festival&source=' + encodeURIComponent(f.sourceId) + '&festival=' + encodeURIComponent(f.festival) + '&date=' + encodeURIComponent(f.days[0]))}" data-schedule-festival="${e(f.festival)}">Schedule a seva</a>` : '']),
    empty: v.adoption ? 'No festivals in the scheduling horizon.' : 'No panchanga edition adopted yet: festivals and tithis appear once the executive officer adopts an approved edition.' })
    + (v.adoption ? `<p class="note" data-adopted-panchanga="${e(v.adoption.sourceNumber)}">Panchanga in use: ${e(v.adoption.sourceNumber)} · edition ${e(v.adoption.edition)} · checksum ${e(v.adoption.checksum.slice(0, 12))}…</p>` : '')) : '';
  const sevas = v.full ? section('Temple sevas', table({ caption: 'Sevas in the temple catalogue', head: ['Seva', 'Source', 'Required qualifications', 'Can be scheduled'], attrs: 'data-ritual-sevas',
    rows: v.sevas.map(s => [e(s.name), s.source === 'statewide' ? 'Statewide definition' : 'Local offering', s.required.length ? s.required.map(c => e(label(qualificationLabels, c))).join(', ') : '<span class="muted">None</span>',
      `<span data-seva-eligible="${e(s.name)}:${s.eligible ? 'yes' : s.reason}">${s.eligible ? chip('Yes', 'ok') : chip(s.reason === 'seva_not_approved' ? 'Not approved in the catalogue' : String(s.reason), 'warn')}</span>`]),
    empty: 'This temple has no sevas in its catalogue yet.' })) : '';
  const actions = (v.can.schedule ? `<a class="button" data-opens-drawer href="${newRitualUrl}" data-new-ritual>Schedule a seva</a> ` : '') +
    (v.full ? `<a class="button btn-secondary" data-opens-drawer href="${blackoutsUrl}" data-blackouts>Blackout dates</a> <a class="button btn-secondary" data-opens-drawer href="${ritualSourcesUrl}" data-ritual-sources>Calendar sources</a> ` +
      `<a class="button btn-secondary" data-opens-drawer href="${qualificationsUrl}" data-ritual-qualifications>Priest qualifications</a> <a class="button btn-secondary" data-opens-drawer href="${reconciliationUrl}" data-ritual-reconciliation>Cancellations and refunds${v.attention ? ' (' + v.attention + ')' : ''}</a> ` : '') +
    `<a class="button btn-secondary" data-opens-drawer href="${inboxUrl}" data-ritual-inbox="${v.unread}">Notifications${v.unread ? ' (' + v.unread + ' new)' : ''}</a>` +
    // Pre-GCP batch 8: partial-day blackouts, remuneration, endowment sevas, materials and the promised-versus-performed report (src/ritual-ops-pages.ts).
    ` <a class="button btn-secondary" href="/temple/ritual-operations" data-ritual-operations>${v.full ? 'Ritual operations' : 'My remuneration'}</a>`;
  const module = v.moduleState === 'active' ? '' : `<p class="note" data-ritual-module="${e(v.moduleState)}">The ritual calendar is <strong>${e(v.moduleState.replace('_', ' '))}</strong> for this temple: nothing new can be scheduled until the Ministry activates it.</p>`;
  return drawer({ id: 'page-title', title: 'Ritual calendar', subtitle: `${templeName} · today ${v.today} · Asia/Kolkata (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview', actions,
    body: `<p class="note">${v.full ? 'The ritual lead schedules the temple\'s approved sevas (once, as a bounded recurrence, or on festival and tithi days from an approved calendar source) and assigns a qualified priest who has no overlapping ritual here or at another temple. The assigned priest records the ritual as performed; the ritual lead can reschedule or cancel it, and a cancellation closes the matching devotee booking slots and opens refunds for review. No ritual can fall on a temple blackout day. Every step and every refusal is recorded.'
      : 'You see the rituals assigned to you. Record each one as performed after it starts.'}</p>` + module + rulesNote(v.rules, v.productionReady) + overdue + nav + section('Calendar', calendar) +
      festivals + section('Blackout days', blackouts) + sevas });
}
function newRitualDrawer(v: Overview, q: URLSearchParams) {
  const s = v.settings;
  const eligible = v.sevas.filter(x => x.eligible);
  const weekdays = checks('weekdays', 'Weekdays (weekly only)', weekdayLabels);
  const repeat = q.get('repeat') ?? 'once';
  const festivalOptions = v.festivals.map(f => [f.sourceId + '|' + f.festival, `${f.festival} (${f.days.join(', ')}) · ${f.sourceNumber}`] as [string, string]);
  const body = !v.can.schedule ? '<p>Rituals are scheduled by the ritual lead.</p>' : !eligible.length ? '<p data-no-sevas>No seva of this temple is approved in the catalogue yet, so nothing can be scheduled.</p>'
    : form('/v1/rituals/occurrences', 'ritual-schedule', hidden('requestKey', key('rit')) +
      select('seva', 'Seva', eligible.map(x => [x.id, x.name + (x.required.length ? ` (needs ${x.required.join(', ')})` : '')] as [string, string])) +
      select('repeat', 'Repeat', repeatLabels.filter(([k]) => s.repeats.includes(k)), repeat) +
      input('date', 'Date (first date to consider)', `required type="date" min="${e(v.today)}" max="${e(addDays(v.today, s.horizonDays))}" value="${e(q.get('date') ?? addDays(v.today, 1))}"`) +
      input('start', 'Start time (IST)', `required type="time" step="${s.minuteStep * 60}" value="06:00"`) +
      input('durationMinutes', `Duration in minutes (${s.minDuration} to ${s.maxDuration})`, `required inputmode="numeric" pattern="\\d{1,3}" value="${s.defaultDuration}"`) +
      input('until', 'Until (inclusive; for daily, weekly, festival and tithi)', `type="date" min="${e(v.today)}" max="${e(addDays(v.today, s.horizonDays))}"`) + weekdays +
      (festivalOptions.length ? optionalSelect('festivalPick', 'Festival (festival only)', festivalOptions, q.get('source') && q.get('festival') ? q.get('source') + '|' + q.get('festival') : '') : '<p class="note">No festival from an approved calendar source in the horizon.</p>') +
      optionalSelect('tithi', 'Tithi (tithi only, from the adopted panchanga)', tithiNames.map(t => [t, t] as [string, string])) +
      input('location', 'Place in the temple (optional)', 'maxlength="80"') +
      `<p class="consequence">At most ${s.maxOccurrencesPerSeries} occurrences within ${s.horizonDays} days. Blackout days are skipped and listed. ${s.clash === 'refuse-series' ? 'If this seva is already scheduled at the same start on any of the days, nothing is scheduled.' : 'Days on which this seva is already scheduled at the same start are skipped.'} Festival and tithi dates keep their calendar source, edition and checksum.</p>`, 'Schedule');
  return drawer({ id: 'ritual-new-title', title: 'Schedule a seva', subtitle: 'Asia/Kolkata (IST) dates and times', close: ritualsUrl, body });
}
function blackoutsDrawer(v: Overview) {
  const s = v.settings;
  const declare = v.can.blackout ? form('/v1/rituals/blackouts', 'blackout-declare', hidden('requestKey', key('blk')) +
      input('day', 'Day', `required type="date" min="${e(v.today)}" max="${e(addDays(v.today, s.blackoutHorizonDays))}"`) + select('category', 'Category', blackoutCategoryLabels.filter(([k]) => s.blackoutCategories.includes(k))) +
      input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
      `<p class="consequence">No ritual can be scheduled on a blackout day.${s.refuseBlackoutWhenScheduled ? ' If rituals are still scheduled that day, cancel them first.' : ''}</p>`, 'Declare blackout') : '';
  const rows = v.blackouts.map(d => [`${e(d.day)} <small>${e(weekdayName(d.day))}</small>`, e(label(blackoutCategoryLabels, d.blackout!.category)), `${e(d.blackout!.reason)}<br><small>${e(d.blackout!.by)} · ${e(ist(d.blackout!.at))}</small>`,
    v.can.blackout ? form('/v1/rituals/blackouts/lift', 'blackout-lift-' + d.day, hidden('day', d.day) + hidden('requestKey', key('lft')) + input('reason', 'Reason for lifting', 'required minlength="5" maxlength="250"'), 'Lift', true) : '']);
  return drawer({ id: 'blackouts-title', title: 'Temple blackout days', subtitle: 'Whole days, Asia/Kolkata (IST)', close: ritualsUrl,
    body: table({ caption: 'Blackout days ahead', head: ['Day', 'Category', 'Reason', ''], attrs: 'data-blackout-list', rows, empty: 'No blackout days ahead.' }) + (declare ? `<h3>Declare a blackout day</h3>${declare}` : '') });
}
function impactBlock(d: OccurrenceDetail) {
  const o = d.occurrence;
  if (!o.impact && !o.impactPending) return '';
  const im = o.impact;
  const refundOf = (orderId: string) => d.refunds.find(r => r.orderId === orderId);
  return section('Devotee bookings and refunds', (o.impactPending && !im ? '<p class="note">Booking changes are being applied; this page updates once they complete.</p>' : '') + (im ? `<p data-ritual-impact="${e(im.state)}:${im.slots.length}:${im.orders.length}">${im.state === 'complete' ? chip('Applied', 'ok') : im.state === 'pending' ? chip('Retrying', 'warn') : chip('Needs attention', 'danger')} ${im.slots.length} booking slot(s), ${im.orders.length} paid booking(s).</p>` +
    table({ caption: 'Booking slots', head: ['Slot (IST)', 'Outcome'], attrs: 'data-impact-slots', rows: im.slots.map(x => [`${e(x.start)}–${e(x.end)}`, e(x.outcome.replace('_', ' '))]), empty: 'No booking slot of this seva at that time.' }) +
    table({ caption: 'Paid bookings', head: ['Receipt', 'Amount', 'Outcome', 'Refund status'], attrs: 'data-impact-orders', rows: im.orders.map(x => [e(x.receiptNumber ?? x.orderId.slice(0, 8)), money(x.amountMinor),
      e(x.outcome.replace(/_/g, ' ')) + (x.reason ? ` <small>${e(x.reason)}</small>` : ''), `<span data-refund-status="${e(x.receiptNumber ?? x.orderId)}:${e(refundOf(x.orderId)?.status ?? 'none')}">${e(refundOf(x.orderId)?.status ?? '—')}</span>`]), empty: 'No paid booking.' }) +
    '<p class="note">Refunds are decided by the temple\'s refund approver in Refunds (never by the person who cancelled) and paid through the payment adapter.</p>' : ''));
}
function occurrenceDrawer(d: OccurrenceDetail) {
  const o = d.occurrence, s = d.settings;
  const priestLabel = (p: OccurrenceDetail['priests'][number]) => `${p.personId} (${p.role})${p.missing.length ? ' · missing ' + p.missing.join(', ') : ''}`;
  const assign = d.can.assign ? (d.priests.length ? form('/v1/rituals/assign', 'ritual-assign', hidden('occurrence', o.id) + hidden('requestKey', key('asg')) +
      select('priest', 'Priest', d.priests.map(p => [p.personId, priestLabel(p)] as [string, string]), o.priestId) +
      (o.priestId ? input('reason', 'Reason for replacing the priest', 'required minlength="5" maxlength="250"') : '') +
      `<p class="consequence">Only priests with a current ritual assignment at this temple are listed${d.required.length && s.requireQualifications ? `; this seva requires ${d.required.map(c => label(qualificationLabels, c)).join(', ')} (verified)` : ''}. A priest who already has an overlapping ritual, here or at another temple, is refused. The priest is notified.</p>`, o.priestId ? 'Replace priest' : 'Assign priest')
    : '<p data-no-priests>No priest with a current ritual assignment at this temple.</p>') : '';
  const fulfil = d.can.fulfil ? form('/v1/rituals/fulfil', 'ritual-fulfil', hidden('occurrence', o.id) + hidden('requestKey', key('ful')) +
      input('note', d.can.onBehalf ? `Note (required: you record this for ${o.priestId})` : 'Note (optional)', `${d.can.onBehalf ? 'required ' : ''}minlength="5" maxlength="250"`) +
      '<p class="consequence">Records the ritual as performed. This cannot be changed afterwards.</p>', 'Record as performed') : '';
  const reschedule = d.can.reschedule ? form('/v1/rituals/reschedule', 'ritual-reschedule', hidden('occurrence', o.id) + hidden('requestKey', key('rsc')) +
      input('date', 'New date', `required type="date" min="${e(d.today)}" value="${e(o.day)}"`) + input('start', 'New start (IST)', `required type="time" step="${s.minuteStep * 60}" value="${e(o.start)}"`) +
      input('durationMinutes', 'Duration in minutes', `inputmode="numeric" pattern="\\d{1,3}" value="${o.durationMinutes}"`) + input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
      '<p class="consequence">Blackout days, the same seva at the same time and the priest\'s other rituals are checked again; the priest is notified.</p>', 'Move ritual', true)
    : (o.status === 'scheduled' && d.bookings?.paidOrders && !s.rescheduleWithBookings ? '<p class="note" data-reschedule-blocked>This ritual has paid devotee bookings, so it cannot be moved; cancel it to refund them.</p>' : '');
  const cancel = d.can.cancel ? form('/v1/rituals/cancel', 'ritual-cancel', hidden('occurrence', o.id) + hidden('requestKey', key('cnl')) +
      select('category', 'Category', cancelCategoryLabels.filter(([k]) => s.cancelCategories.includes(k))) + input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
      `<p class="consequence" data-cancel-consequence="${d.bookings?.paidOrders ?? 0}">The priest and the seva time are freed and the priest is notified.${d.bookings ? ` ${s.closeSlotsOnCancel ? `${d.bookings.slots} matching booking slot(s) close` : 'Booking slots stay open'}; ${s.refundOnCancel ? `${d.bookings.paidOrders} paid booking(s) (${money(d.bookings.amountMinor)}) get refund requests for the refund approver` : 'no refunds are opened'}.` : ''}</p>`, 'Cancel ritual', true) : '';
  const ref = o.calendarRef;
  return drawer({ id: 'occurrence-title', title: o.itemName, subtitle: `${o.number} · ${o.day} ${o.start}–${o.end} IST`, close: ritualsUrl,
    body: `<dl data-occurrence-detail="${e(o.number)}:${o.status}:${e(o.priestId ?? 'none')}${o.overdue ? ':overdue' : ''}"><dt>Status</dt><dd>${statusChip(o)}</dd>` +
      `<dt>When</dt><dd>${e(o.day)} (${e(weekdayName(o.day))}) · ${e(o.start)} to ${e(o.end)} IST · ${o.durationMinutes} minutes</dd>` + (o.location ? `<dt>Place</dt><dd>${e(o.location)}</dd>` : '') +
      (ref ? `<dt>Calendar source</dt><dd data-calendar-ref="${e(ref.sourceNumber)}:${e(ref.entryRef)}">${e(ref.festival ?? ref.tithi ?? '')} · ${e(ref.sourceNumber)} (${e(ref.kind)}, edition ${e(ref.edition)}) · entry ${e(ref.entryRef)} · checksum ${e(ref.checksum.slice(0, 12))}…</dd>` : '') +
      `<dt>Series</dt><dd>${d.full ? `<a data-opens-drawer href="${e(seriesUrl(o.seriesId))}">${e(o.seriesNumber)}</a>` : e(o.seriesNumber)} · occurrence ${o.seriesIndex}</dd>` +
      `<dt>Priest</dt><dd>${o.assignment ? `${e(o.assignment.priestId)} (${e(o.assignment.priestRole)}) · assigned by ${e(o.assignment.by)} · ${e(ist(o.assignment.at))}${o.assignment.reason ? ' · ' + e(o.assignment.reason) : ''}${o.assignment.qualifications ? ' · qualified: ' + e(o.assignment.qualifications.join(', ')) : ''}` : 'Not assigned'}</dd>` +
      (o.reschedules?.length ? `<dt>Moved</dt><dd data-ritual-moved="${o.reschedules.length}">${o.reschedules.map(r => `${e(r.from.day)} ${e(r.from.start)} → ${e(r.to.day)} ${e(r.to.start)} · ${e(r.reason)} · ${e(r.by)}`).join('<br>')}</dd>` : '') +
      (d.bookings ? `<dt>Devotee bookings</dt><dd data-ritual-bookings="${d.bookings.slots}:${d.bookings.paidOrders}">${d.bookings.slots} booking slot(s) of this seva at this time · ${d.bookings.paidOrders} paid booking(s) · ${money(d.bookings.amountMinor)}</dd>` : '') +
      (o.fulfilment ? `<dt>Fulfilment</dt><dd data-ritual-fulfilment="${e(o.fulfilment.by)}:${o.fulfilment.onBehalf ? 'on-behalf' : 'priest'}">Performed · recorded by ${e(o.fulfilment.by)} (${e(o.fulfilment.role)})${o.fulfilment.onBehalf ? ' on behalf of ' + e(o.priestId ?? '') : ''} · ${e(ist(o.fulfilment.at))}${o.fulfilment.note ? ' · ' + e(o.fulfilment.note) : ''}</dd>` : '') +
      (o.cancellation ? `<dt>Cancellation</dt><dd data-ritual-cancellation="${e(o.cancellation.category)}">${e(label(cancelCategoryLabels, o.cancellation.category))} · ${e(o.cancellation.reason)} · ${e(o.cancellation.by)} · ${e(ist(o.cancellation.at))}</dd>` : '') +
      `<dt>Scheduled</dt><dd>${e(o.scheduledBy)} (${e(o.scheduledRole)}) · ${e(ist(o.scheduledAt))} · rules ${e(o.policy.source)}</dd></dl>` +
      (assign ? section(o.priestId ? 'Replace the priest' : 'Assign a priest', assign) : '') + (fulfil ? section('Record fulfilment', fulfil) : '') +
      (o.status === 'scheduled' && !d.can.fulfil && o.priestId && d.startsLater ? '<p class="note" data-fulfil-later>Fulfilment can be recorded once the ritual has started.</p>' : '') +
      (reschedule ? section('Move to another time', reschedule) : '') + (cancel ? section('Cancel', cancel) : '') + impactBlock(d) + trail(d.events) + `<h3>History</h3>${historyList(o.history)}` });
}
function seriesDrawer(d: SeriesDetail) {
  const s = d.series;
  const repeat = s.repeat === 'once' ? 'Once' : s.repeat === 'daily' ? `Every day until ${s.until}` : s.repeat === 'weekly' ? `Every ${s.weekdays.map(w => label(weekdayLabels, String(w))).join(', ')} until ${s.until}`
    : s.repeat === 'festival' ? `On the days of ${s.festival} until ${s.until}` : `On every ${s.tithi} until ${s.until}`;
  const p = s.provenance;
  return drawer({ id: 'series-title', title: 'Series ' + s.number, subtitle: `${s.itemName} · ${repeat}`, close: ritualsUrl,
    body: `<dl data-series-detail="${e(s.number)}:${d.occurrences.length}:${s.skipped.length}"><dt>Seva</dt><dd>${e(s.itemName)}</dd><dt>Repeat</dt><dd>${e(repeat)} from ${e(s.startDay)}</dd>` +
      `<dt>Time</dt><dd>${e(s.start)} IST · ${s.durationMinutes} minutes</dd><dt>Created</dt><dd>${e(s.createdBy)} (${e(s.createdRole)}) · ${e(ist(s.createdAt))} · rules ${e(s.policy.source)}</dd>` +
      (p ? `<dt>Calendar source</dt><dd data-series-provenance="${e(p.sourceNumber)}:${p.entryRefs.length}">${e(p.title)} · ${e(p.publisher)} · ${e(p.sourceNumber)} (${e(p.kind)}, edition ${e(p.edition)}) · checksum ${e(p.checksum)} · entries ${e(p.entryRefs.join(', '))}</dd>` : '') +
      `<dt>Skipped days</dt><dd data-series-skipped>${s.skipped.length ? s.skipped.map(x => `${e(x.day)} (${e(x.reason.replace('blackout:', 'blackout, ').replace('clash:', 'already scheduled, '))})`).join('; ') : 'None'}</dd></dl>` +
      section('Occurrences', table({ caption: 'Occurrences of this series', head: ['Day', 'Time (IST)', 'Seva', 'Priest', 'Status'], attrs: 'data-series-occurrences', rows: occurrenceRows(d.occurrences), empty: 'None.' })) +
      trail(d.events) });
}
const sourceStatus = (s: Pick<RitualSource, 'status'>) => s.status === 'approved' ? chip('Approved', 'ok') : s.status === 'rejected' ? chip('Rejected', 'danger') : chip('Awaiting decision', 'warn');
const entryLines = (example: string) => textarea('entries', 'Entries, one per line: date; tithi; paksha; festival (tithi or festival required)', 'required rows="8"', example);
function templeSourcesDrawer(v: Sources) {
  if (v.workspace !== 'temple') return null;
  const adopt = v.can.configure ? v.statewide.map(s => form('/v1/rituals/sources/adopt', 'source-adopt-' + s.number.replace(/[^A-Za-z0-9]/g, '-'), hidden('source', s.id) + input('reason', 'Reason for adopting', 'required minlength="5" maxlength="250"'),
    v.adoption?.sourceId === s.id ? 'Adopted' : 'Adopt ' + s.number, true)).join('') : '';
  const statewide = table({ caption: 'Approved statewide panchanga editions', head: ['Number', 'Title', 'Edition', 'Valid', 'Entries'], attrs: 'data-statewide-sources',
    rows: v.statewide.map(s => [`<a data-opens-drawer href="${e(ritualSourceUrl(s.id))}" data-source="${e(s.number)}">${e(s.number)}</a>${v.adoption?.sourceId === s.id ? ' ' + chip('In use', 'ok') : ''}`, e(s.title), e(s.edition), `${e(s.validFrom)} to ${e(s.validTo)}`, String(s.entryCount)]),
    empty: 'No approved statewide panchanga yet.' });
  const own = table({ caption: 'Temple utsava calendars', head: ['Number', 'Title', 'Edition', 'Status', 'Entries'], attrs: 'data-temple-sources',
    rows: v.own.map(s => [`<a data-opens-drawer href="${e(ritualSourceUrl(s.id))}" data-source="${e(s.number)}">${e(s.number)}</a>`, e(s.title), e(s.edition), `<span data-source-status="${e(s.number)}:${e(s.status)}">${sourceStatus(s)}</span>`, String(s.entryCount)]),
    empty: 'No utsava calendar submitted.' });
  const propose = v.can.configure && v.settings.sourceKinds.includes('utsava') ? section('Submit a temple utsava calendar', form('/v1/rituals/sources', 'utsava-propose', hidden('requestKey', key('src')) +
    input('title', 'Title', 'required minlength="5" maxlength="120"') + input('publisher', 'Published by', 'required minlength="3" maxlength="120"') + input('edition', 'Edition', 'required minlength="2" maxlength="60"') +
    input('validFrom', 'Valid from', 'required type="date"') + input('validTo', 'Valid to', 'required type="date"') + entryLines('') + input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
    '<p class="consequence">The jurisdictional reviewer approves or rejects it. Entries are fixed and checksummed once submitted.</p>', 'Submit for approval')) : '';
  return drawer({ id: 'sources-title', title: 'Calendar sources', subtitle: `Panchanga and utsava dates · ${ruleChip(v.settings.source)}`, close: ritualsUrl,
    body: `<p class="note">Tithi and festival dates come only from approved sources. ${v.settings.requireAdoption ? 'The temple uses one adopted statewide panchanga edition.' : 'Every approved statewide panchanga may be used.'} Each ritual scheduled from a source keeps the source number, edition, checksum and entry.</p>` +
      (v.adoption ? `<p data-adoption="${e(v.adoption.sourceNumber)}">In use: ${e(v.adoption.sourceNumber)} · edition ${e(v.adoption.edition)} · adopted by ${e(v.adoption.adoptedBy)} · ${e(ist(v.adoption.adoptedAt))}</p>` : '<p data-adoption="none">No edition adopted.</p>') +
      section('Statewide panchanga', statewide + adopt) + section('Temple utsava calendars', own) + propose +
      section('Festivals in the next 120 days', table({ caption: 'Festivals', head: ['Festival', 'Days', 'Source'], rows: v.festivals.map(f => [e(f.festival), e(f.days.join(', ')), e(f.sourceNumber)]), empty: 'None.' })) });
}
function sourceDrawer(d: SourceDetail, close: string) {
  const s = d.source;
  const decide = d.can.decide ? section('Decision', form('/v1/rituals/sources/decide', 'source-decide', hidden('source', s.id) +
    select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="300"') +
    '<p class="consequence">An approved source can be used for scheduling (a statewide panchanga once a temple adopts it). The entries cannot be changed afterwards.</p>', 'Record decision')) : '';
  return drawer({ id: 'source-title', title: s.title, subtitle: `${s.number} · ${label(sourceKindLabels, s.kind)}`, close,
    body: `<dl data-source-detail="${e(s.number)}:${e(s.status)}:${s.entries.length}"><dt>Status</dt><dd>${sourceStatus(s)}</dd><dt>Publisher</dt><dd>${e(s.publisher)}</dd><dt>Edition</dt><dd>${e(s.edition)}</dd>` +
      `<dt>Valid</dt><dd>${e(s.validFrom)} to ${e(s.validTo)}</dd><dt>Checksum (SHA-256)</dt><dd><code>${e(s.checksum)}</code></dd><dt>Proposed</dt><dd>${e(s.proposedBy)} (${e(s.proposedRole)}) · ${e(ist(s.proposedAt))} · ${e(s.reason)}</dd>` +
      (s.decision ? `<dt>Decision</dt><dd>${e(s.decision.outcome)} by ${e(s.decision.by)} (${e(s.decision.role)}) · ${e(ist(s.decision.at))} · ${e(s.decision.note)}</dd>` : '') + '</dl>' + decide +
      section('Entries', table({ caption: 'Entries', head: ['Entry', 'Day', 'Tithi', 'Paksha', 'Festival'], attrs: 'data-source-entries',
        rows: s.entries.slice(0, 400).map(x => [e(x.ref), e(x.day), e(x.tithi ?? ''), e(x.paksha ?? ''), e(x.festival ?? '')]), empty: 'None.' })) });
}
function qualificationsDrawer(q: Qualifications, extra = '') {
  const status = (x: Qualifications['records'][number]) => x.status === 'verified' ? chip('Verified', 'ok') : x.status === 'revoked' ? chip('Revoked', 'neutral') : chip('Awaiting verification', 'warn');
  const rows = q.records.map(x => [e(x.personId), e(label(qualificationLabels, x.code)), `${e(x.evidence)}${x.validUntil ? '<br><small>valid until ' + e(x.validUntil) + '</small>' : ''}`,
    `<span data-qualification="${e(x.personId)}:${e(x.code)}:${e(x.status)}">${status(x)}</span><br><small>recorded by ${e(x.recordedBy)}${x.verifiedBy ? ' · verified by ' + e(x.verifiedBy) : ''}${x.revokedBy ? ' · revoked by ' + e(x.revokedBy) : ''}</small>`,
    (x.status === 'recorded' && q.can.verify && x.recordedBy !== q.personId ? form('/v1/rituals/qualifications/verify', 'qualification-verify-' + x.id.slice(0, 8), hidden('qualification', x.id), 'Verify') : '') +
    (x.status !== 'revoked' && (q.can.record || q.can.verify) ? form('/v1/rituals/qualifications/revoke', 'qualification-revoke-' + x.id.slice(0, 8), hidden('qualification', x.id) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Revoke', true) : '')]);
  const record = q.can.record ? section('Record a qualification', form('/v1/rituals/qualifications', 'qualification-record', hidden('requestKey', key('qal')) +
    select('person', 'Priest', q.priests.map(p => [p, p] as [string, string])) + select('code', 'Qualification', q.codes) + input('evidence', 'Evidence (certificate or order reference)', 'required minlength="3" maxlength="120"') +
    input('validUntil', 'Valid until (optional)', 'type="date"') + '<p class="consequence">A different staff-assignment approver verifies it before it counts.</p>', 'Record')) : '';
  const profiles = section('Qualifications each seva requires', table({ caption: 'Seva requirements', head: ['Seva', 'Required', 'Version'], attrs: 'data-seva-profiles',
    rows: q.profiles.map(p => [e(p.itemName), `<span data-seva-required="${e(p.itemName)}:${e(p.required.join(','))}">${p.required.length ? p.required.map(c => e(label(qualificationLabels, c))).join(', ') : 'None'}</span>`, String(p.version)]), empty: 'No requirement set.' }));
  return drawer({ id: 'qualifications-title', title: 'Priest qualifications', subtitle: `${q.required ? 'Checked at assignment' : 'Not checked (rule CR-5)'} · ${ruleChip(q.source)}`, close: ritualsUrl,
    body: table({ caption: 'Qualifications', head: ['Priest', 'Qualification', 'Evidence', 'Status', ''], attrs: 'data-qualifications', rows, empty: 'No qualification recorded.' }) + record + profiles + extra });
}
function profileForm(v: Overview) {
  if (!v.can.configure) return '';
  return section('Set the qualifications a seva requires', form('/v1/rituals/seva-profiles', 'seva-profile', select('seva', 'Seva', v.sevas.map(s => [s.id, s.name] as [string, string])) +
    checks('required', 'Required qualifications', qualificationLabels.filter(([k]) => v.settings.qualificationCodes.includes(k))), 'Save requirement'));
}
function inboxDrawer(n: Inbox) {
  const rows = n.notifications.map(x => [`<span data-notification="${e(x.kind)}:${e(x.occurrenceNumber ?? '')}:${x.readAt ? 'read' : 'unread'}">${x.readAt ? '' : chip('New', 'warn') + ' '}${e(x.title)}</span><br><small>${e(x.body)}</small>`,
    e(ist(x.createdAt)), x.readAt ? '' : form('/v1/rituals/notifications/read', 'notification-read-' + x.id.slice(0, 8), hidden('notification', x.id), 'Mark read', true)]);
  const log = n.log ? section('Delivery log (this temple)', table({ caption: 'Notifications sent', head: ['Kind', 'Recipient', 'Channel', 'Status', 'Attempts', 'Ritual'], attrs: 'data-notification-log', numeric: [4],
    rows: n.log.map(x => [e(label(notifyEventLabels, x.kind)), e(x.recipient), e(label(channelLabels, x.channel)), `<span data-delivery="${e(x.kind)}:${e(x.recipient)}:${e(x.channel)}:${e(x.status)}">${e(x.status)}</span>${x.lastError ? ' <small>' + e(x.lastError) + '</small>' : ''}`, String(x.attempts), e(x.occurrenceNumber ?? '')]),
    empty: 'Nothing sent yet.' })) : '';
  return drawer({ id: 'inbox-title', title: 'Notifications', subtitle: 'Assignments, moves, cancellations and refunds to review', close: ritualsUrl,
    body: table({ caption: 'Your notifications', head: ['Notification', 'When', ''], attrs: 'data-inbox', rows, empty: 'No notifications.' }) + log });
}
function reconciliationDrawer(r: Reconciliation) {
  const t = r.totals;
  const rows = r.rows.map(x => [`<a data-opens-drawer href="${e(occurrenceUrl(x.occurrence.id))}">${e(x.occurrence.itemName)}</a><br><small>${e(x.occurrence.number)} · ${e(x.occurrence.day)} ${e(x.occurrence.start)}</small>`,
    String(x.lines.length), money(x.lines.reduce((s, l) => s + l.amountMinor, 0)), x.lines.map(l => `${e(l.receiptNumber ?? l.orderId.slice(0, 8))}: ${e(l.refundStatus ?? l.outcome)}`).join('<br>') || '—',
    `<span data-reconciled="${e(x.occurrence.number)}:${x.reconciled ? 'yes' : 'no'}:${e(x.exceptions.join('|'))}">${x.reconciled ? chip('Reconciled', 'ok') : x.exceptions.length ? chip(x.exceptions.join(', '), 'danger') : chip('Refunds in progress', 'warn')}</span>`]);
  return drawer({ id: 'reconciliation-title', title: 'Cancellations and refunds', subtitle: `${r.from} to ${r.to} · reconciled against the refund workflow`, close: ritualsUrl,
    body: `<p data-reconciliation-totals="${t.rituals}|${t.orders}|${t.amountMinor}|${t.requested}|${t.refunded}|${t.refundedMinor}|${t.exceptions}">${t.rituals} cancelled ritual(s) with bookings · ${t.orders} paid booking(s), ${money(t.amountMinor)} · ${t.requested} refund(s) requested · ${t.refunded} refunded (${money(t.refundedMinor)}), ${t.pending} pending, ${t.processing} processing, ${t.rejected} rejected, ${t.failed} failed · ${t.exceptions} exception(s)</p>` +
      table({ caption: 'Cancelled rituals', head: ['Ritual', 'Bookings', 'Amount', 'Refunds', 'State'], numeric: [1, 2], attrs: 'data-reconciliation', rows, empty: 'No cancelled ritual with bookings.' }) });
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
export async function ritualsTemplePage(rituals: Rituals, session: string, name: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams()): Promise<Routed> {
  // Refund approvers who do not read the calendar reach only their notifications (refunds to review after a cancellation).
  const v0 = await rituals.overview(session, { from: query.get('from') ?? undefined }).catch(error => {
    if (error instanceof AccessError && error.status === 403 && (b === 'notifications' || b === 'qualifications') && !c) return null;
    throw error;
  });
  if (!v0) {
    if (b === 'notifications') {
      const inbox = await rituals.notifications(session);
      return { main: drawer({ id: 'page-title', title: 'Ritual notifications', subtitle: name, close: '/temple', body: '<p class="note">Refunds waiting for your review after a ritual cancellation appear here and in the refunds queue.</p>' }), drawer: inboxDrawer(inbox) };
    }
    // Staff-assignment approvers verify priest qualifications without reading the calendar.
    const q = await rituals.config.qualifications(session);
    return { main: drawer({ id: 'page-title', title: 'Priest qualifications', subtitle: name, close: '/temple', body: '<p class="note">Verify qualifications recorded by another person; verified qualifications are checked when a priest is assigned.</p>' }), drawer: qualificationsDrawer(q) };
  }
  const v = v0;
  const main = templePage(v, name);
  if (!b) return { main };
  if (b === 'new' && !c) return { main, drawer: newRitualDrawer(v, query) };
  if (b === 'blackouts' && !c) return v.full ? { main, drawer: blackoutsDrawer(v) } : null;
  if (b === 'sources' && !c) { const d = templeSourcesDrawer(await rituals.config.sources(session)); return d && v.full ? { main, drawer: d } : null; }
  if (b === 'sources' && c) { const d = await optional(() => rituals.config.source(session, c)); return d ? { main, drawer: sourceDrawer(d, ritualSourcesUrl) } : null; }
  if (b === 'qualifications' && !c) {
    const q = await rituals.config.qualifications(session);
    return { main, drawer: qualificationsDrawer(q, profileForm(v)) };
  }
  if (b === 'notifications' && !c) return { main, drawer: inboxDrawer(await rituals.notifications(session)) };
  if (b === 'reconciliation' && !c) return v.full ? { main, drawer: reconciliationDrawer(await rituals.reconciliation(session, { from: query.get('from'), to: query.get('to') })) } : null;
  if (b === 'occurrences' && c) { const d = await optional(() => rituals.occurrence(session, c)); return d ? { main, drawer: occurrenceDrawer(d) } : null; }
  if (b === 'series' && c) { const d = await optional(() => rituals.series(session, c)); return d ? { main, drawer: seriesDrawer(d) } : null; }
  return null;
}

function ministryPage(v: MinistryView) {
  const rows = v.rows.map(x => [`<a data-opens-drawer href="${e(ministryRitualsTempleUrl(x.temple.id))}" data-ministry-rituals="${e(x.temple.id)}">${e(x.temple.name)}</a>`, e(x.temple.jurisdiction),
    `<span data-ministry-ahead="${e(x.temple.id)}:${x.scheduledAhead}:${x.unassignedAhead}">${x.scheduledAhead}${x.unassignedAhead ? ' · ' + chip(x.unassignedAhead + ' without priest', 'warn') : ''}</span>`,
    String(x.fulfilledWindow), String(x.cancelledWindow), `<span data-ministry-overdue="${e(x.temple.id)}:${x.overdue}">${x.overdue ? chip(String(x.overdue), 'danger') : '0'}</span>`, String(x.blackoutDays)]);
  const w = v.rows[0]?.windowDays ?? 30;
  return drawer({ id: 'page-title', title: 'Temple ritual calendars', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + v.scope.jurisdiction : ''} · ${v.today} (IST)`, close: '/ministry',
    actions: `<a class="button btn-secondary" data-opens-drawer href="${ministrySourcesUrl}" data-ministry-sources>Panchanga sources</a> <a class="button btn-secondary" data-opens-drawer href="${ministryRulesUrl}${v.scope.jurisdiction ? '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction) : ''}" data-ministry-rules>Rules CR-1 to CR-12</a>`,
    body: `<p class="note">Read only. Scheduled, fulfilled, cancelled and overdue rituals and blackout days for the temples in your scope. Priest identities and free-text reasons stay with each temple; nothing can be scheduled or changed from here.</p>` +
      section('Temples', table({ caption: 'Ritual calendars by temple', head: ['Temple', 'District', `Scheduled next ${w} days`, `Fulfilled last ${w} days`, `Cancelled last ${w} days`, 'Overdue', 'Blackout days ahead'],
        numeric: [3, 4, 5, 6], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-rituals-table' })) });
}
function ministryTempleDrawer(t: MinistryTemple) {
  const w = t.summary.windowDays;
  const occurrences = table({ caption: `Rituals from ${w} days back to ${w} days ahead`, head: ['Day', 'Time (IST)', 'Seva', 'Priest assigned', 'Status'], attrs: 'data-ministry-temple-rituals',
    rows: t.occurrences.map(o => [e(o.day), `${e(o.start)}–${e(o.end)}`, `${e(o.seva)}<br><small>${e(o.number)}${o.source ? ' · ' + e(o.source) : ''}</small>`, o.assigned ? ('priest' in o && o.priest ? e(o.priest) : 'Yes') : 'No',
      `<span data-ministry-occurrence="${e(o.number)}:${o.status}${o.overdue ? ':overdue' : ''}">${statusChip(o)}${o.cancelCategory ? ' <small>' + e(label(cancelCategoryLabels, o.cancelCategory)) + '</small>' : ''}${'refundsOpened' in o && o.refundsOpened ? ' <small>' + o.refundsOpened + ' refund(s)</small>' : ''}</span>`]), empty: 'No rituals.' });
  const blackouts = table({ caption: 'Blackout days ahead', head: ['Day', 'Category'], attrs: 'data-ministry-temple-blackouts', rows: t.blackouts.map(b => [e(b.day), e(label(blackoutCategoryLabels, b.category))]), empty: 'None.' });
  return drawer({ id: 'ministry-temple-title', title: t.temple.name, subtitle: `${t.temple.registryCode} · ${t.temple.jurisdiction} · read only`, close: ministryRitualsUrl,
    body: `<p data-ministry-temple-summary="${t.summary.scheduledAhead}|${t.summary.unassignedAhead}|${t.summary.fulfilledWindow}|${t.summary.cancelledWindow}|${t.summary.overdue}|${t.summary.blackoutDays}">${t.summary.scheduledAhead} scheduled in the next ${w} days (${t.summary.unassignedAhead} without a priest) · ${t.summary.fulfilledWindow} fulfilled and ${t.summary.cancelledWindow} cancelled in the last ${w} days · ${t.summary.overdue} overdue · ${t.summary.blackoutDays} blackout days ahead</p>` +
      section('Rituals (no priest identities)', occurrences) + section('Blackout days', blackouts) });
}
function ministrySourcesDrawer(v: Sources) {
  if (v.workspace !== 'ministry') return null;
  const rows = v.sources.map(s => [`<a data-opens-drawer href="${e(ministrySourceUrl(s.id))}" data-source="${e(s.number)}">${e(s.number)}</a>`, e(label(sourceKindLabels, s.kind)), e(s.title), e(s.edition),
    `<span data-source-status="${e(s.number)}:${e(s.status)}">${sourceStatus(s)}</span>`, String(s.entryCount)]);
  const propose = v.can.propose ? section('Propose a statewide panchanga edition', form('/v1/rituals/sources', 'panchanga-propose', hidden('requestKey', key('src')) +
    input('title', 'Title', 'required minlength="5" maxlength="120"') + input('publisher', 'Published by', 'required minlength="3" maxlength="120"') + input('edition', 'Edition', 'required minlength="2" maxlength="60"') +
    input('validFrom', 'Valid from', 'required type="date"') + input('validTo', 'Valid to', 'required type="date"') + entryLines('') + input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
    '<p class="consequence">A different registry approver decides. Temples adopt an approved edition.</p>', 'Propose edition')) : '';
  return drawer({ id: 'sources-title', title: 'Panchanga and utsava sources', subtitle: `${v.stateScope}${v.jurisdiction ? ' · ' + v.jurisdiction : ''}`, close: ministryRitualsUrl,
    body: table({ caption: 'Calendar sources', head: ['Number', 'Kind', 'Title', 'Edition', 'Status', 'Entries'], attrs: 'data-ministry-source-list', rows, empty: 'No source yet.' }) + propose });
}
type ParamSpec = { label: string; type: string; min?: number; max?: number; options?: [string, string][] };
function paramFields(ruleId: string, current: Record<string, unknown>) {
  const rule = ritualRules.find(r => r.id === ruleId)!;
  return Object.entries(rule.parameters as Record<string, ParamSpec>).map(([k, spec]) => {
    const v = current[k];
    if (spec.type === 'int') return input('parameters.' + k, `${spec.label} (${spec.min} to ${spec.max})`, `inputmode="numeric" pattern="\\d{1,6}" value="${e(String(v ?? ''))}"`);
    if (spec.type === 'bool') return select('parameters.' + k, spec.label, [['true', 'Yes'], ['false', 'No']], String(v));
    if (spec.type === 'enum') return select('parameters.' + k, spec.label, spec.options!, String(v));
    return checks('parameters.' + k, spec.label, spec.options!, Array.isArray(v) ? v as string[] : []);
  }).join('');
}
function ministryRulesDrawer(v: RulesView, settings: RitualSettings) {
  const rows = v.rules.map(r => {
    const def = ritualRules.find(x => x.id === r.id)!;
    const proposed = Object.keys(def.parameters).map(k => `${k}: ${JSON.stringify((settings as Record<string, unknown>)[k])}`).join('; ');
    return [`<a data-opens-drawer href="${e(ministryRuleUrl(r.id, v.scope.jurisdiction))}" data-rule="${e(r.id)}">${e(r.id)}</a><br><small>${e(def.title)}</small>`, `<small>${e(proposed)}</small>`, `<small>${e(def.rationale)}</small>`, `<small>${e(def.approver)}</small>`,
      `<span data-rule-status="${e(r.id)}:${r.approved ? (r.approved.synthetic ? 'synthetic' : 'approved') : 'pending'}">${r.approved ? (r.approved.synthetic ? chip(`Synthetic fixture v${r.approved.version}`, 'neutral') : chip(`Approved v${r.approved.version}`, 'ok')) : chip('Pending departmental decision', 'warn')}</span>`,
      r.open ? `v${r.open.version} ${e(r.open.status)}` : '—'];
  });
  return drawer({ id: 'rules-title', title: 'Ritual calendar rules CR-1 to CR-12', subtitle: `${v.scope.stateScope} · ${v.scope.jurisdiction}`, close: ministryRitualsUrl,
    body: '<p class="note">Each value is a proposal until the department issues a decision. A Ministry operator proposes a version, a different reviewer recommends, and a third person with a current authority instrument records the department\'s decision with its order reference, date and issuing authority. Production use of the ritual calendar is refused until every rule has a departmental decision; versions recorded by synthetic demo accounts never count.</p>' +
      `<form class="filters filters-inline" method="get" action="${ministryRulesUrl}"><label>District <input name="jurisdiction" value="${e(v.scope.jurisdiction)}" pattern="[a-z0-9-]{3,64}"></label><button type="submit" class="btn-secondary">Show</button></form>` +
      table({ caption: 'Rules', head: ['Rule', 'Proposed value (in effect where not decided)', 'Rationale', 'Required approver', 'Status', 'Open version'], attrs: 'data-ritual-rules', rows, empty: '' }) });
}
function ministryRuleDrawer(v: RulesView, ruleId: string, settings: RitualSettings) {
  const r = v.rules.find(x => x.id === ruleId)!;
  const def = ritualRules.find(x => x.id === ruleId)!;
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
  return drawer({ id: 'rule-title', title: `${ruleId} ${def.title}`, subtitle: r.approved ? `Approved version ${r.approved.version}${r.approved.synthetic ? ' (synthetic fixture, local only)' : ''}` : 'Pending departmental decision', close: ministryRulesUrl + '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction),
    body: `<p><strong>Proposed rule:</strong> ${e(def.rule)}</p><p><strong>Rationale:</strong> ${e(def.rationale)}</p><p><strong>Required approver:</strong> ${e(def.approver)}</p>` + versions + propose + review + decide });
}
export async function ritualsMinistryPage(h: { rituals: Rituals; rules: PilotRules }, session: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams()): Promise<Routed> {
  // Registry operators and approvers, and catalogue reviewers, reach the sources and rules without oversight of temple calendars.
  const v = await h.rituals.ministryView(session).catch(error => { if (error instanceof AccessError && error.status === 403) return null; throw error; });
  const main = v ? ministryPage(v) : drawer({ id: 'page-title', title: 'Temple ritual calendars', subtitle: 'Calendar sources and ritual rules', close: '/ministry',
    actions: `<a class="button btn-secondary" data-opens-drawer href="${ministrySourcesUrl}" data-ministry-sources>Panchanga and utsava sources</a> <a class="button btn-secondary" data-opens-drawer href="${ministryRulesUrl}" data-ministry-rules>Rules CR-1 to CR-12</a>`,
    body: '<p class="note">Your assignment does not include oversight of temple calendars; you can work on calendar sources and the ritual rules.</p>' });
  if (!v && b === 'temples') return null;
  if (!b) return { main };
  if (b === 'temples' && c) return { main, drawer: ministryTempleDrawer(await h.rituals.ministryTemple(session, c)) };
  if (b === 'sources' && !c) { const d = ministrySourcesDrawer(await h.rituals.config.sources(session)); return d ? { main, drawer: d } : null; }
  if (b === 'sources' && c) { const d = await optional(() => h.rituals.config.source(session, c)); return d ? { main, drawer: sourceDrawer(d, ministrySourcesUrl) } : null; }
  if (b === 'rules') {
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'CR' });
    const settings = (await import('./rituals-policy.ts')).ritualDefaults;
    if (!c) return { main, drawer: ministryRulesDrawer(rv, settings) };
    if (rv.rules.some(r => r.id === c)) return { main, drawer: ministryRuleDrawer(rv, c, settings) };
  }
  return null;
}
