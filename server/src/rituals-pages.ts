import { templeIdentifier } from './temple-profile.ts';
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
import { personCard, phoneHref, phoneText, roleEmptyCard } from './eticket-path.ts';
import type { Person } from './eticket-path.ts';
import { chip, section, table, scheduleNav } from './layout.ts';
import type { PilotRules } from './pilot-rules.ts';
import type { Rituals } from './rituals.ts';
import type { RitualConfig } from './rituals-calendar.ts';
import { blackoutCategoryLabels, cancelCategoryLabels, channelLabels, notifyEventLabels, qualificationLabels, repeatLabels, ritualRules, sourceKindLabels, tithiNames, weekdayLabels } from './rituals-policy.ts';
import type { RitualSettings, RuleSource } from './rituals-policy.ts';
import { calendarUrl, pageBody, stripDrawerLinks, todayBoard } from './rituals-board.ts';
import { dayLabel, longDay, helpBox, moreDetails, nameOf, nextLine, noPeople, roleCard, todayCard, toolsGrid } from './rituals-ux.ts';
import type { RitualPeople } from './rituals-ux.ts';

const e = escapeHtml;
// panel: the same content as a drawer, for the Ministry's temple-administration console (src/http.ts), which shows it beside other temple modules.
type Routed = { main: Panel; drawer?: Panel; panel?: Panel } | null;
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
// Day as "Wed 16 Dec"; the ritual's reference number stays in its drawer under More details.
const occurrenceRows = (list: Shown[], people: RitualPeople = noPeople) => list.map(o => [e(longDay(o.day)), `${e(o.start)}–${e(o.end)}`,
  `<a data-opens-drawer href="${e(occurrenceUrl(o.id))}" data-occurrence="${e(o.number)}">${e(o.itemName)}</a>${o.calendarRef?.festival ? '<br><small>' + e(o.calendarRef.festival) + '</small>' : o.calendarRef?.tithi ? '<br><small>' + e(o.calendarRef.tithi) + '</small>' : ''}`,
  o.priestId ? `<span data-occurrence-priest="${e(o.number)}:${e(o.priestId)}">${e(nameOf(people, o.priestId))}</span>` : '<span class="muted">Not assigned</span>',
  `<span data-occurrence-status="${e(o.number)}:${o.status}${o.overdue ? ':overdue' : ''}">${statusChip(o)}</span>`]);
const optionalSelect = (name: string, text: string, options: [string, string][], chosen = '', empty = '—') =>
  `<label>${e(text)} <select name="${e(name)}"><option value="">${e(empty)}</option>${options.map(([v, l]) => `<option value="${e(v)}"${v === chosen ? ' selected' : ''}>${e(l)}</option>`).join('')}</select></label>`;
const checks = (name: string, legend: string, options: [string, string][], chosen: string[] = []) =>
  `<fieldset><legend>${e(legend)}</legend>${options.map(([v, l]) => `<label class="inline"><input type="checkbox" name="${e(name)}[]" value="${e(v)}"${chosen.includes(v) ? ' checked' : ''}> ${e(l)}</label>`).join(' ')}</fieldset>`;
const textarea = (name: string, text: string, attrs = '', value = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs}>${e(value)}</textarea></label>`;

function calendarPage(v: Overview, templeName: string, people: RitualPeople = noPeople) {
  const prev = addDays(v.from, -v.days), next = addDays(v.from, v.days);
  const nav = scheduleNav(calendarUrl, 'calendar', v.from, v.to, prev, next);
  const calendar = table({ caption: `Rituals ${longDay(v.from)} to ${longDay(v.to)}`, head: ['Day', 'Time', 'Seva', 'Priest', 'Status'], attrs: 'data-ritual-calendar',
    rows: occurrenceRows(v.occurrences, people), empty: v.full ? 'Nothing scheduled in these days.' : 'No rituals are assigned to you in these days.' });
  const overdue = v.overdue.length ? section('Not recorded yet', table({ caption: 'Rituals past their end with nothing recorded', head: ['Day', 'Time', 'Seva', 'Priest', 'Status'], attrs: 'data-ritual-overdue',
    rows: occurrenceRows(v.overdue, people), empty: '' }), { id: 'overdue' }) : '';
  const blackouts = table({ caption: 'Temple blackout days', head: ['Day', 'Category'], attrs: 'data-blackout-days',
    rows: v.blackouts.map(d => [`<span data-blackout-day="${e(d.day)}:${e(d.blackout!.category)}">${e(longDay(d.day))}</span>`, e(label(blackoutCategoryLabels, d.blackout!.category))]),
    empty: 'No blackout days ahead.' });
  const festivals = v.full ? section('Festivals', table({ caption: 'Festivals ahead', head: ['Festival', 'Days', ''], attrs: 'data-ritual-festivals',
    rows: v.festivals.slice(0, 20).map(f => [`<span data-festival="${e(f.festival)}">${e(f.festival)}</span>`, f.days.map(d => e(longDay(d))).join(', '),
      v.can.schedule ? `<a data-opens-drawer href="${e(newRitualUrl + '?repeat=festival&source=' + encodeURIComponent(f.sourceId) + '&festival=' + encodeURIComponent(f.festival) + '&date=' + encodeURIComponent(f.days[0]))}" data-schedule-festival="${e(f.festival)}">Schedule a seva</a>` : '']),
    empty: v.adoption ? 'No festivals in the scheduling horizon.' : 'No panchanga edition adopted yet: festivals and tithis appear once the executive officer adopts an approved edition.' })
    + (v.adoption ? `<p class="note" data-adopted-panchanga="${e(v.adoption.sourceNumber)}">Festival and tithi dates come from the panchanga edition ${e(v.adoption.edition)} that the temple adopted.</p>` : '')) : '';
  const sevas = v.full ? section('Temple sevas', table({ caption: 'Sevas in the temple catalogue', head: ['Seva', 'Source', 'Required qualifications', 'Can be scheduled'], attrs: 'data-ritual-sevas',
    rows: v.sevas.map(s => [e(s.name), s.source === 'statewide' ? 'Statewide definition' : 'Local offering', s.required.length ? s.required.map(c => e(label(qualificationLabels, c))).join(', ') : '<span class="muted">None</span>',
      `<span data-seva-eligible="${e(s.name)}:${s.eligible ? 'yes' : s.reason}">${s.eligible ? chip('Yes', 'ok') : chip(s.reason === 'seva_not_approved' ? 'Not approved in the catalogue' : String(s.reason), 'warn')}</span>`]),
    empty: 'This temple has no sevas in its catalogue yet.' })) : '';
  // The one primary step stays in the header; every other screen of the module is listed under "More tools" with what it is for.
  const actions = '';
  const tools = [
    ...(v.full ? [
      { href: blackoutsUrl, label: 'Blackout days', does: v.can.blackout ? 'Close a whole day to rituals (eclipse, mourning, festival closure).' : 'Days closed to rituals.', attrs: 'data-blackouts' },
      { href: ritualSourcesUrl, label: 'Panchanga and festival dates', does: v.can.configure ? 'Adopt the approved panchanga so festivals and tithis can be scheduled.' : 'Where festival and tithi dates come from.', attrs: 'data-ritual-sources' },
      { href: qualificationsUrl, label: 'Priest qualifications', does: 'What each seva needs and which priest is verified for it.', attrs: 'data-ritual-qualifications' },
      { href: reconciliationUrl, label: 'Cancellations and refunds' + (v.attention ? ` (${v.attention} need a look)` : ''), does: 'Cancelled rituals with devotee bookings and their refunds.', attrs: 'data-ritual-reconciliation' },
    ] : []),
    { href: inboxUrl, label: 'Notifications' + (v.unread ? ` (${v.unread} new)` : ''), does: 'Rituals given to you, moved or cancelled.', attrs: `data-ritual-inbox="${v.unread}"` },
    { href: '/temple/ritual-day', label: v.full ? 'Ritual day' : 'My rituals today', does: v.full ? 'Open bookings, stages, what happened to each booking, prasada, free places, priest leave and what waits for the Executive Officer.' : 'Your rituals today: record what happened to each booking.', attrs: 'data-ritual-day' },
    { href: '/temple/ritual-operations', label: v.full ? 'Ritual operations' : 'My remuneration', does: v.full ? 'Part-day closures, seva rates, priest pay, endowments, materials, promised versus performed.' : 'What you are paid for the rituals you performed.', attrs: 'data-ritual-operations', drawer: false },
  ];
  const module = v.moduleState === 'active' ? '' : `<p class="note" data-ritual-module="${e(v.moduleState)}">The ritual calendar is <strong>${e(v.moduleState.replace('_', ' '))}</strong> for this temple: nothing new can be scheduled until the Ministry activates it.</p>`;
  const how = v.full ? '<details class="note ritual-how"><summary>How it works</summary>' +
      '<p>The ritual lead schedules approved sevas and assigns qualified priests. Priests cannot have overlapping rituals at any temple. Blackout dates are excluded. The assigned priest records completion. The ritual lead can reschedule or cancel. Cancellation closes matching booking slots and opens refunds for review. Every action and refusal is recorded.</p></details>'
    : '<p class="note">You see the rituals assigned to you. Record each one as performed after it starts.</p>';
  return drawer({ id: 'page-title', title: 'Calendar', subtitle: `${templeName} · today ${longDay(v.today)}`, close: ritualsUrl, back: ritualsUrl, backLabel: 'Ritual calendar today', actions,
    body: stripDrawerLinks(module + nav + overdue + section('Calendar', calendar) + festivals + section('Blackout days', blackouts) + sevas +
      moreDetails('More details: rules in effect and how it works', how + rulesNote(v.rules, v.productionReady))) });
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
      input('date', 'Date (the first day)', `required type="date" min="${e(v.today)}" max="${e(addDays(v.today, s.horizonDays))}" value="${e(q.get('date') ?? addDays(v.today, 1))}"`) +
      input('start', 'Start time (IST)', `required type="time" step="${s.minuteStep * 60}" value="06:00"`) +
      input('durationMinutes', `Duration in minutes (${s.minDuration} to ${s.maxDuration})`, `required inputmode="numeric" pattern="\\d{1,3}" value="${s.defaultDuration}"`) +
      `<div data-for="daily weekly festival tithi">${input('until', 'Repeat until (last day, inclusive)', `type="date" min="${e(v.today)}" max="${e(addDays(v.today, s.horizonDays))}"`)}</div><div data-for="weekly">${weekdays}</div>` +
      `<div data-for="festival">${festivalOptions.length ? optionalSelect('festivalPick', 'Festival', festivalOptions, q.get('source') && q.get('festival') ? q.get('source') + '|' + q.get('festival') : '') : '<p class="note">No festival from an approved calendar source in the horizon. Ask the module supervisor to adopt the panchanga.</p>'}</div>` +
      `<div data-for="tithi">${optionalSelect('tithi', 'Tithi (from the adopted panchanga)', tithiNames.map(t => [t, t] as [string, string]))}</div>` +
      input('location', 'Place in the temple (optional)', 'maxlength="80"') +
      `<p class="consequence">At most ${s.maxOccurrencesPerSeries} occurrences within ${s.horizonDays} days. Blackout days are skipped and listed. ${s.clash === 'refuse-series' ? 'If this seva is already scheduled at the same start on any of the days, nothing is scheduled.' : 'Days on which this seva is already scheduled at the same start are skipped.'} Festival and tithi dates keep their calendar source, edition and checksum.</p>`, 'Schedule') + nextLine('The rituals appear on the calendar without a priest. Open each one (or the first of a series) and assign a priest; the priest is told.');
  return drawer({ id: 'ritual-new-title', title: 'Schedule a seva', subtitle: 'Pick the seva, how often, the day and the time. Fields for other repeat types stay hidden.', close: ritualsUrl, body });
}
function blackoutsDrawer(v: Overview, people: RitualPeople = noPeople) {
  const s = v.settings;
  const declare = v.can.blackout ? form('/v1/rituals/blackouts', 'blackout-declare', hidden('requestKey', key('blk')) +
      input('day', 'Day', `required type="date" min="${e(v.today)}" max="${e(addDays(v.today, s.blackoutHorizonDays))}"`) + select('category', 'Category', blackoutCategoryLabels.filter(([k]) => s.blackoutCategories.includes(k))) +
      input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
      `<p class="consequence">No ritual can be scheduled on a blackout day.${s.refuseBlackoutWhenScheduled ? ' If rituals are still scheduled that day, cancel them first.' : ''}</p>`, 'Declare blackout') : '';
  const rows = v.blackouts.map(d => [`${e(d.day)} <small>${e(weekdayName(d.day))}</small>`, e(label(blackoutCategoryLabels, d.blackout!.category)), `${e(d.blackout!.reason)}<br><small>${e(d.blackout!.by)} · ${e(ist(d.blackout!.at))}</small>`,
    v.can.blackout ? form('/v1/rituals/blackouts/lift', 'blackout-lift-' + d.day, hidden('day', d.day) + hidden('requestKey', key('lft')) + input('reason', 'Reason for lifting', 'required minlength="5" maxlength="250"'), 'Lift', true) : '']);
  const top = `<div class="ritual-summary"><p class="ritual-sentence">${v.can.blackout ? 'Close a whole day to rituals, for example for an eclipse or a closure. Nothing can be scheduled on it.' : 'Days closed to rituals. The module supervisor declares and lifts them.'}</p>${v.can.blackout ? '' : `<div class="person-grid">${roleCard(people, 'module-supervisor')}</div>`}</div>`;
  return drawer({ id: 'blackouts-title', title: 'Temple blackout days', subtitle: 'Whole days, Asia/Kolkata (IST)', close: ritualsUrl,
    body: top + table({ caption: 'Blackout days ahead', head: ['Day', 'Category', 'Reason', ''], attrs: 'data-blackout-list', rows, empty: 'No blackout days ahead.' }) + (declare ? `<h3>Declare a blackout day</h3>${declare}` : '') });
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
function occurrenceDrawer(d: OccurrenceDetail, people: RitualPeople = noPeople) {
  const o = d.occurrence, s = d.settings;
  const who = (id: string) => { const p = people.byId.get(id); return p ? `${p.name}${p.phone ? ' · ' + p.phone.replace(/^(\+91)?(\d{5})(\d{5})$/, '$2 $3') : ''}` : id; };
  const priestLabel = (p: OccurrenceDetail['priests'][number]) => `${who(p.personId)}${p.personId === d.personId ? ' (you)' : ''}${p.missing.length ? ' · missing ' + p.missing.map(c => label(qualificationLabels, c)).join(', ') : ''}`;
  const assign = d.can.assign ? (d.priests.length ? form('/v1/rituals/assign', 'ritual-assign', hidden('occurrence', o.id) + hidden('requestKey', key('asg')) +
      select('priest', 'Priest', d.priests.map(p => [p.personId, priestLabel(p)] as [string, string]), o.priestId) +
      (o.priestId ? input('reason', 'Reason for replacing the priest', 'required minlength="5" maxlength="250"') : '') +
      `<p class="consequence">Only priests with a current ritual assignment at this temple are listed${d.required.length && s.requireQualifications ? `; this seva requires ${d.required.map(c => label(qualificationLabels, c)).join(', ')} (verified)` : ''}. A priest who already has an overlapping ritual, here or at another temple, is refused. The priest is notified.</p>`, o.priestId ? 'Replace priest' : 'Assign priest')
    : `<p data-no-priests>No priest with a current ritual assignment at this temple.</p>${roleCard(people, 'access-administrator', 'Ask to add a priest to the roster')}`) : '';
  // Helper tweak B: the note is prefilled so a priest only taps the button; the same length checks apply.
  const fulfil = d.can.fulfil ? form('/v1/rituals/fulfil', 'ritual-fulfil', hidden('occurrence', o.id) + hidden('requestKey', key('ful')) +
      input('note', d.can.onBehalf ? `Note (required: you record this for ${nameOf(people, o.priestId)})` : 'Note (optional, you can change it)', `${d.can.onBehalf ? 'required ' : ''}minlength="5" maxlength="250" value="${e(d.can.onBehalf ? 'Performed as scheduled; recorded for the priest.' : 'Performed as scheduled.')}"`) +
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
  const facts = `<dl data-occurrence-detail="${e(o.number)}:${o.status}:${e(o.priestId ?? 'none')}${o.overdue ? ':overdue' : ''}"><dt>Status</dt><dd>${statusChip(o)}</dd>` +
      `<dt>When</dt><dd>${e(o.day)} (${e(weekdayName(o.day))}) · ${e(o.start)} to ${e(o.end)} IST · ${o.durationMinutes} minutes</dd>` + (o.location ? `<dt>Place</dt><dd>${e(o.location)}</dd>` : '') +
      (ref ? `<dt>Calendar source</dt><dd data-calendar-ref="${e(ref.sourceNumber)}:${e(ref.entryRef)}">${e(ref.festival ?? ref.tithi ?? '')} · ${e(ref.sourceNumber)} (${e(ref.kind)}, edition ${e(ref.edition)}) · entry ${e(ref.entryRef)} · checksum ${e(ref.checksum.slice(0, 12))}…</dd>` : '') +
      `<dt>Series</dt><dd>${d.full ? `<a data-opens-drawer href="${e(seriesUrl(o.seriesId))}">${e(o.seriesNumber)}</a>` : e(o.seriesNumber)} · occurrence ${o.seriesIndex}</dd>` +
      `<dt>Priest</dt><dd>${o.assignment ? `${e(nameOf(people, o.assignment.priestId))} (${e(o.assignment.priestId)}, ${e(o.assignment.priestRole)}) · assigned by ${e(nameOf(people, o.assignment.by))} · ${e(ist(o.assignment.at))}${o.assignment.reason ? ' · ' + e(o.assignment.reason) : ''}${o.assignment.qualifications ? ' · qualified: ' + e(o.assignment.qualifications.join(', ')) : ''}` : 'Not assigned'}</dd>` +
      (o.reschedules?.length ? `<dt>Moved</dt><dd data-ritual-moved="${o.reschedules.length}">${o.reschedules.map(r => `${e(r.from.day)} ${e(r.from.start)} → ${e(r.to.day)} ${e(r.to.start)} · ${e(r.reason)} · ${e(nameOf(people, r.by))}`).join('<br>')}</dd>` : '') +
      (d.bookings ? `<dt>Devotee bookings</dt><dd data-ritual-bookings="${d.bookings.slots}:${d.bookings.paidOrders}">${d.bookings.slots} booking slot(s) of this seva at this time · ${d.bookings.paidOrders} paid booking(s) · ${money(d.bookings.amountMinor)}</dd>` : '') +
      (o.fulfilment ? `<dt>Fulfilment</dt><dd data-ritual-fulfilment="${e(o.fulfilment.by)}:${o.fulfilment.onBehalf ? 'on-behalf' : 'priest'}">Performed · recorded by ${e(nameOf(people, o.fulfilment.by))} (${e(o.fulfilment.role)})${o.fulfilment.onBehalf ? ' on behalf of ' + e(nameOf(people, o.priestId)) : ''} · ${e(ist(o.fulfilment.at))}${o.fulfilment.note ? ' · ' + e(o.fulfilment.note) : ''}</dd>` : '') +
      (o.cancellation ? `<dt>Cancellation</dt><dd data-ritual-cancellation="${e(o.cancellation.category)}">${e(label(cancelCategoryLabels, o.cancellation.category))} · ${e(o.cancellation.reason)} · ${e(nameOf(people, o.cancellation.by))} · ${e(ist(o.cancellation.at))}</dd>` : '') +
      `<dt>Scheduled</dt><dd>${e(nameOf(people, o.scheduledBy))} (${e(o.scheduledRole)}) · ${e(ist(o.scheduledAt))} · rules ${e(o.policy.source)}</dd></dl>`;
  // The answer to "where am I and what do I do": one sentence, the priest as a card, then the one step.
  const when = `${dayLabel(o.day, d.today) === longDay(o.day) ? longDay(o.day) : dayLabel(o.day, d.today).toLowerCase() + ' (' + longDay(o.day) + ')'}, ${o.start} to ${o.end}${o.location ? ' at ' + o.location : ''}`;
  const sentence = o.status === 'fulfilled' ? `Performed. ${o.fulfilment ? 'Recorded by ' + nameOf(people, o.fulfilment.by) + ' on ' + ist(o.fulfilment.at) + '.' : ''}`
    : o.status === 'cancelled' ? `Cancelled${o.cancellation ? ' by ' + nameOf(people, o.cancellation.by) + ': ' + o.cancellation.reason : ''}.`
    : o.overdue ? `This ritual has ended but nobody has recorded it yet. Planned for ${when}.`
    : !o.priestId ? `Planned for ${when}. No priest yet.` : `Planned for ${when}.`;
  const priestCard = o.priestId ? (() => { const p = people.byId.get(o.priestId!); return p ? personCard(p.personId === d.personId ? { ...p, you: true } : p, 'ritual-worker', o.status === 'fulfilled' ? 'Performed by' : 'Priest') : ''; })() : '';
  const leadCard = d.personId !== o.scheduledBy && people.byId.get(o.scheduledBy) ? personCard(people.byId.get(o.scheduledBy)!, 'ritual-lead', 'Planned by') : '';
  const summary = `<div class="ritual-summary" data-ritual-summary="${o.status}${o.overdue ? ':overdue' : ''}"><p class="ritual-sentence">${e(sentence)}</p>${priestCard || leadCard ? `<div class="person-grid">${priestCard}${leadCard}</div>` : ''}</div>`;
  const primary = !o.priestId && assign ? `<div class="path-act ritual-step"><h3>Assign a priest</h3>${assign}${nextLine('The priest is told in Notifications and sees this ritual on his list. He records it after it starts.')}</div>`
    : fulfil ? `<div class="path-act ritual-step"><h3>Record as performed</h3>${fulfil}${nextLine('The ritual shows as performed for the ritual lead, the Executive Officer and the Ministry. Nothing else to do.')}</div>`
    : o.status === 'scheduled' && !d.can.fulfil && o.priestId && d.startsLater ? `<p class="note ritual-wait" data-fulfil-later>${o.priestId === d.personId ? 'You can record it here once it has started.' : `${e(nameOf(people, o.priestId))} records it once it has started. Fulfilment can be recorded once the ritual has started.`}</p>` : '';
  const change = [o.priestId && assign ? section('Replace the priest', assign) : '', reschedule ? section('Move to another time', reschedule) : '', cancel ? section('Cancel', cancel) : ''].join('');
  const help = d.can.assign ? helpBox(people, ['executive-officer'], 'if no qualified priest is free, or a ritual with bookings must be cancelled.', d.personId)
    : helpBox(people, ['ritual-lead', 'executive-officer'], 'if you cannot perform this ritual or the time is wrong. The ritual lead can move it or give it to another priest.', d.personId);
  return drawer({ id: 'occurrence-title', title: o.itemName, subtitle: `${dayName(o.day, d.today)} · ${o.start}–${o.end} IST`, close: ritualsUrl,
    body: summary + primary + (change ? `<details class="ritual-change" data-ritual-change><summary>Need to change or cancel?</summary>${change}</details>` : '') +
      impactBlock(d) + help + moreDetails('More details: reference, calendar source, audit trail and history', facts + trail(d.events) + `<h3>History</h3>${historyList(o.history)}`) });
}
const dayName = (day: string, today: string) => dayLabel(day, today) === longDay(day) ? longDay(day) : dayLabel(day, today) + ', ' + longDay(day);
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
const entryLines = (example: string) => textarea('entries', 'Entries, one per line: date; tithi; paksha; festival (tithi or festival required)', 'data-rows="entries" required rows="8"', example);
function templeSourcesDrawer(v: Sources, people: RitualPeople = noPeople) {
  if (v.workspace !== 'temple') return null;
  // The one next step for festival and tithi dates, with the person who takes it.
  const step = v.adoption ? `In use: ${v.adoption.sourceNumber}, edition ${v.adoption.edition}. Festival and tithi sevas are scheduled from it.`
    : !v.statewide.length ? 'The Ministry has not approved a statewide panchanga yet. Daily and weekly sevas can be scheduled now; festival and tithi sevas wait for it.'
    : v.can.configure ? 'Adopt the approved statewide panchanga below. The ritual lead can then schedule sevas on festivals and tithis.'
    : 'An approved panchanga is ready. The module supervisor adopts it; then festivals and tithis can be scheduled.';
  const who = v.adoption ? '' : !v.statewide.length ? `<div class="path-who"><b>Who acts</b><div class="person-grid">${roleCard(people, 'registry-operator', 'Proposes it')}${roleCard(people, 'registry-approver', 'Approves it')}</div></div>`
    : !v.can.configure ? `<div class="path-who"><b>Who acts</b><div class="person-grid">${roleCard(people, 'module-supervisor')}</div></div>` : '';
  const top = `<div class="ritual-summary" data-sources-step="${v.adoption ? 'adopted' : v.statewide.length ? 'adopt' : 'ministry'}"><p class="ritual-sentence">${e(step)}</p>${who}</div>`;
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
  return drawer({ id: 'sources-title', title: 'Calendar sources', subtitle: `Panchanga and utsava dates · ${ruleText(v.settings.source)}`, close: ritualsUrl,
    body: top + `<p class="note">Tithi and festival dates come only from approved sources. ${v.settings.requireAdoption ? 'The temple uses one adopted statewide panchanga edition.' : 'Every approved statewide panchanga may be used.'} Each ritual scheduled from a source keeps the source number, edition, checksum and entry.</p>` +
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
function qualificationsDrawer(q: Qualifications, extra = '', people: RitualPeople = noPeople) {
  const status = (x: Qualifications['records'][number]) => x.status === 'verified' ? chip('Verified', 'ok') : x.status === 'revoked' ? chip('Revoked', 'neutral') : chip('Awaiting verification', 'warn');
  const n = (id?: string) => e(nameOf(people, id));
  const verifyForm = (x: Qualifications['records'][number]) => form('/v1/rituals/qualifications/verify', 'qualification-verify-' + x.id.slice(0, 8), hidden('qualification', x.id), 'Verify');
  const rows = q.records.map(x => [n(x.personId), e(label(qualificationLabels, x.code)), `${e(x.evidence)}${x.validUntil ? '<br><small>valid until ' + e(x.validUntil) + '</small>' : ''}`,
    `<span data-qualification="${e(x.personId)}:${e(x.code)}:${e(x.status)}">${status(x)}</span><br><small>recorded by ${n(x.recordedBy)}${x.verifiedBy ? ' · verified by ' + n(x.verifiedBy) : ''}${x.revokedBy ? ' · revoked by ' + n(x.revokedBy) : ''}</small>`,
    (x.status === 'recorded' && q.can.verify && x.recordedBy !== q.personId ? verifyForm(x) : '') +
    (x.status !== 'revoked' && (q.can.record || q.can.verify) ? form('/v1/rituals/qualifications/revoke', 'qualification-revoke-' + x.id.slice(0, 8), hidden('qualification', x.id) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Revoke', true) : '')]);
  // The step that is waiting, named: what a recorder waits for and who verifies; what a verifier must do now.
  const waiting = q.records.filter(x => x.status === 'recorded');
  const mine = waiting.filter(x => q.can.verify && x.recordedBy !== q.personId);
  const lead = mine.length ? `${mine.length} qualification${mine.length > 1 ? 's wait' : ' waits'} for you to verify. Check the certificate, then verify; the priest can then be given sevas that need it.`
    : q.can.record ? 'Record a priest\'s certificate here. A different person verifies it before it counts when a priest is assigned.'
    : 'Verified qualifications are checked when a priest is assigned to a seva that needs them.';
  const cards = waiting.map(x => `<li class="ritual-row" data-qualification-card="${e(x.personId)}:${e(x.code)}"><div class="ritual-what"><strong>${n(x.personId)}</strong><small>${e(label(qualificationLabels, x.code))} · ${e(x.evidence)}${x.validUntil ? ' · valid until ' + e(x.validUntil) : ''}</small>` +
    `<span class="ritual-priest">Recorded by ${n(x.recordedBy)}</span></div><div class="ritual-state">${mine.includes(x) ? verifyForm(x) : `<span class="ritual-tag" data-tag="open">Waiting for verification</span>`}</div></li>`).join('');
  const waitingFor = waiting.length && !mine.length ? `<div class="path-who"><b>Who verifies</b><div class="person-grid">${roleCard(people, 'executive-officer', undefined, q.personId)}</div></div>` : '';
  const top = `<div class="ritual-summary"><p class="ritual-sentence">${e(lead)}</p>${cards ? `<p class="ritual-h">Waiting for verification</p><ol class="ritual-rows">${cards}</ol>` : ''}${waitingFor}</div>`;
  const record = q.can.record ? `<div class="path-act ritual-step"><h3>Record a qualification</h3>${form('/v1/rituals/qualifications', 'qualification-record', hidden('requestKey', key('qal')) +
    select('person', 'Priest', q.priests.map(p => [p, nameOf(people, p)] as [string, string])) + select('code', 'Qualification', q.codes) + input('evidence', 'Evidence (certificate or order reference)', 'required minlength="3" maxlength="120" placeholder="For example: Agama certificate 2019/114"') +
    input('validUntil', 'Valid until (optional)', 'type="date"') + '<p class="consequence">A different staff-assignment approver verifies it before it counts.</p>', 'Record')}${nextLine('It waits for the Executive Officer to verify it. You will see it under "Waiting for verification" until then.')}</div>` : '';
  const profiles = section('Qualifications each seva requires', table({ caption: 'Seva requirements', head: ['Seva', 'Required', 'Version'], attrs: 'data-seva-profiles',
    rows: q.profiles.map(p => [e(p.itemName), `<span data-seva-required="${e(p.itemName)}:${e(p.required.join(','))}">${p.required.length ? p.required.map(c => e(label(qualificationLabels, c))).join(', ') : 'None'}</span>`, String(p.version)]), empty: 'No requirement set.' }));
  return drawer({ id: 'qualifications-title', title: 'Priest qualifications', subtitle: `${q.required ? 'Checked when a priest is assigned' : 'Not checked when a priest is assigned (rule CR-5)'} · ${ruleText(q.source)}`, close: ritualsUrl,
    body: top + record + section('All qualifications', table({ caption: 'Qualifications', head: ['Priest', 'Qualification', 'Evidence', 'Status', ''], attrs: 'data-qualifications', rows, empty: 'No qualification recorded.' })) + profiles + extra +
      helpBox(people, q.can.verify ? ['access-administrator'] : ['executive-officer', 'access-administrator'], 'if a priest is missing from the list or a certificate is in doubt.', q.personId) });
}
// The rule source in words, for subtitles (a subtitle is text, so the chip markup would show as code).
const ruleText = (src?: RuleSource) => !src || src.state === 'demo-default' ? 'Demo default (not approved)' : src.state === 'approved-synthetic-fixture' ? `Approved synthetic fixture v${src.version} (local only)` : `Approved v${src.version} · ${src.orderReference ?? ''}`;
function profileForm(v: Overview) {
  if (!v.can.configure) return '';
  return section('Set the qualifications a seva requires', form('/v1/rituals/seva-profiles', 'seva-profile', select('seva', 'Seva', v.sevas.map(s => [s.id, s.name] as [string, string])) +
    checks('required', 'Required qualifications', qualificationLabels.filter(([k]) => v.settings.qualificationCodes.includes(k))), 'Save requirement'));
}
function inboxDrawer(n: Inbox, people: RitualPeople = noPeople) {
  const rows = n.notifications.map(x => [`<span data-notification="${e(x.kind)}:${e(x.occurrenceNumber ?? '')}:${x.readAt ? 'read' : 'unread'}">${x.readAt ? '' : chip('New', 'warn') + ' '}${e(x.title)}</span><br><small>${e(x.body)}</small>`,
    e(ist(x.createdAt)), x.readAt ? '' : form('/v1/rituals/notifications/read', 'notification-read-' + x.id.slice(0, 8), hidden('notification', x.id), 'Mark read', true)]);
  const log = n.log ? section('Delivery log (this temple)', table({ caption: 'Notifications sent', head: ['Kind', 'Recipient', 'Channel', 'Status', 'Attempts', 'Ritual'], attrs: 'data-notification-log', numeric: [4],
    rows: n.log.map(x => [e(label(notifyEventLabels, x.kind)), e(x.recipient), e(label(channelLabels, x.channel)), `<span data-delivery="${e(x.kind)}:${e(x.recipient)}:${e(x.channel)}:${e(x.status)}">${e(x.status)}</span>${x.lastError ? ' <small>' + e(x.lastError) + '</small>' : ''}`, String(x.attempts), e(x.occurrenceNumber ?? '')]),
    empty: 'Nothing sent yet.' })) : '';
  const unread = n.notifications.filter(x => !x.readAt).length;
  const top = `<div class="ritual-summary"><p class="ritual-sentence">${unread ? `${unread} new. Read each one, open the ritual if it needs you, then mark it read.` : 'Nothing new. You are told here when a ritual is given to you, moved or cancelled, and when a refund waits for review.'}</p></div>`;
  return drawer({ id: 'inbox-title', title: 'Notifications', subtitle: 'Assignments, moves, cancellations and refunds to review', close: ritualsUrl,
    body: top + table({ caption: 'Your notifications', head: ['Notification', 'When', ''], attrs: 'data-inbox', rows, empty: 'No notifications.' }) + moreDetails('More details: delivery log', log) });
}
function reconciliationDrawer(r: Reconciliation, people: RitualPeople = noPeople) {
  const t = r.totals;
  const rows = r.rows.map(x => [`<a data-opens-drawer href="${e(occurrenceUrl(x.occurrence.id))}">${e(x.occurrence.itemName)}</a><br><small>${e(x.occurrence.number)} · ${e(x.occurrence.day)} ${e(x.occurrence.start)}</small>`,
    String(x.lines.length), money(x.lines.reduce((s, l) => s + l.amountMinor, 0)), x.lines.map(l => `${e(l.receiptNumber ?? l.orderId.slice(0, 8))}: ${e(l.refundStatus ?? l.outcome)}`).join('<br>') || '—',
    `<span data-reconciled="${e(x.occurrence.number)}:${x.reconciled ? 'yes' : 'no'}:${e(x.exceptions.join('|'))}">${x.reconciled ? chip('Reconciled', 'ok') : x.exceptions.length ? chip(x.exceptions.join(', '), 'danger') : chip('Refunds in progress', 'warn')}</span>`]);
  return drawer({ id: 'reconciliation-title', title: 'Cancellations and refunds', subtitle: `${r.from} to ${r.to} · reconciled against the refund workflow`, close: ritualsUrl,
    body: `<div class="ritual-summary"><p class="ritual-sentence">${t.rituals ? `${t.rituals} cancelled ritual${t.rituals > 1 ? 's' : ''} had paid bookings. ${t.pending + t.processing ? `${t.pending + t.processing} refund${t.pending + t.processing > 1 ? 's are' : ' is'} still with the refund approver.` : 'Every refund has been decided.'}` : 'No cancelled ritual had paid bookings in these days.'}</p>` +
      `<div class="path-who"><b>Who decides refunds</b><div class="person-grid">${roleCard(people, 'executive-officer')}</div></div></div>` +
      `<p class="note" data-reconciliation-totals="${t.rituals}|${t.orders}|${t.amountMinor}|${t.requested}|${t.refunded}|${t.refundedMinor}|${t.exceptions}">${t.rituals} cancelled ritual(s) with bookings · ${t.orders} paid booking(s), ${money(t.amountMinor)} · ${t.requested} refund(s) requested · ${t.refunded} refunded (${money(t.refundedMinor)}), ${t.pending} pending, ${t.processing} processing, ${t.rejected} rejected, ${t.failed} failed · ${t.exceptions} exception(s)</p>` +
      table({ caption: 'Cancelled rituals', head: ['Ritual', 'Bookings', 'Amount', 'Refunds', 'State'], numeric: [1, 2], attrs: 'data-reconciliation', rows, empty: 'No cancelled ritual with bookings.' }) });
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
export async function ritualsTemplePage(rituals: Rituals, session: string, name: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams(), people: RitualPeople = noPeople): Promise<Routed> {
  // Refund approvers who do not read the calendar reach only their notifications (refunds to review after a cancellation).
  const v0 = await rituals.overview(session, { from: query.get('from') ?? undefined }).catch(error => {
    if (error instanceof AccessError && error.status === 403 && (b === 'notifications' || b === 'qualifications') && !c) return null;
    throw error;
  });
  if (!v0) {
    if (b === 'notifications') {
      const inbox = await rituals.notifications(session);
      return { main: drawer({ id: 'page-title', title: 'Ritual notifications', subtitle: name, close: '/temple', body: '<p class="note">Refunds waiting for your review after a ritual cancellation appear here and in the refunds queue.</p>' }), drawer: inboxDrawer(inbox, people) };
    }
    // Staff-assignment approvers verify priest qualifications without reading the calendar.
    const q = await rituals.config.qualifications(session);
    return { main: drawer({ id: 'page-title', title: 'Priest qualifications', subtitle: name, close: '/temple', body: '<p class="note">Verify qualifications recorded by another person; verified qualifications are checked when a priest is assigned.</p>' }), drawer: qualificationsDrawer(q, '', people) };
  }
  const v = v0;
  // Every screen of the module is a page of its own (menu: Today, Calendar, Plan a ritual, Closed days, Festival dates, Priests, Refunds, Notifications).
  const page = (d: Panel, kind: string) => drawer({ ...d.options, close: ritualsUrl, back: d.options.back ?? ritualsUrl, backLabel: d.options.backLabel ?? 'Ritual calendar', body: pageBody(d.options.body, kind) });
  if (!b && query.has('from')) return { main: calendarPage(v, name, people) };
  if (!b) return { main: drawer({ id: 'page-title', title: 'Ritual calendar', subtitle: `${name} · today ${longDay(v.today)}`, close: '/temple', back: '/temple', backLabel: 'Overview', body: todayBoard(v, people) }) };
  if (b === 'calendar' && !c) return { main: calendarPage(v, name, people) };
  if (b === 'new' && !c) return { main: page(newRitualDrawer(v, query), 'new') };
  if (b === 'blackouts' && !c) return v.full ? { main: page(blackoutsDrawer(v, people), 'blackouts') } : null;
  if (b === 'sources' && !c) { const d = templeSourcesDrawer(await rituals.config.sources(session), people); return d && v.full ? { main: page(d, 'sources') } : null; }
  if (b === 'sources' && c) { const d = await optional(() => rituals.config.source(session, c)); return d ? { main: page(sourceDrawer(d, ritualSourcesUrl), 'source') } : null; }
  if (b === 'qualifications' && !c) {
    const q = await rituals.config.qualifications(session);
    return { main: page(qualificationsDrawer(q, profileForm(v), people), 'qualifications') };
  }
  if (b === 'notifications' && !c) return { main: page(inboxDrawer(await rituals.notifications(session), people), 'notifications') };
  if (b === 'reconciliation' && !c) return v.full ? { main: page(reconciliationDrawer(await rituals.reconciliation(session, { from: query.get('from'), to: query.get('to') }), people), 'reconciliation') } : null;
  if (b === 'occurrences' && c) { const d = await optional(() => rituals.occurrence(session, c)); return d ? { main: page(occurrenceDrawer(d, people), 'occurrence') } : null; }
  if (b === 'series' && c) { const d = await optional(() => rituals.series(session, c)); return d ? { main: page(seriesDrawer(d), 'series') } : null; }
  return null;
}

export type MinistryExtras = { eo?: (templeId: string) => Promise<Person | undefined>; roster?: RitualPeople; districts?: () => Promise<string[]> };
const eoLine = (p?: Person) => p ? `Executive Officer: ${e(p.name)}${p.phone ? ` <a class="ritual-call" href="${e(phoneHref(p.phone))}">☎ ${e(phoneText(p.phone))}</a>` : ''}`
  : 'The temple has no Executive Officer on its roster.';
const ministryTools = (jurisdiction?: string) => toolsGrid([
  { href: ministrySourcesUrl, label: 'Panchanga and festival dates', does: 'The statewide panchanga editions temples adopt for festival and tithi dates.', attrs: 'data-ministry-sources' },
  { href: ministryRulesUrl + (jurisdiction ? '?jurisdiction=' + encodeURIComponent(jurisdiction) : ''), label: 'Ritual rules', does: 'The twelve rules the ritual calendar follows and which ones the department has decided.', attrs: 'data-ministry-rules' },
]);
// Deputy commissioner: which temples need a call today, with the temple's Executive Officer to ring. Never the priests.
async function ministryPage(v: MinistryView, x: MinistryExtras = {}) {
  const rows = v.rows.map(x => [`<a data-opens-drawer href="${e(ministryRitualsTempleUrl(x.temple.id))}" data-ministry-rituals="${e(x.temple.id)}">${e(x.temple.name)}</a>`,
    `<span data-ministry-ahead="${e(x.temple.id)}:${x.scheduledAhead}:${x.unassignedAhead}">${x.scheduledAhead}${x.unassignedAhead ? ' · ' + chip(x.unassignedAhead + ' without priest', 'warn') : ''}</span>`,
    String(x.fulfilledWindow), String(x.cancelledWindow), `<span data-ministry-overdue="${e(x.temple.id)}:${x.overdue}">${x.overdue ? chip(String(x.overdue), 'danger') : '0'}</span>`, String(x.blackoutDays)]);
  const w = v.rows[0]?.windowDays ?? 30;
  const attention = v.rows.filter(t => t.overdue || t.unassignedAhead).sort((a, b) => b.overdue - a.overdue || b.unassignedAhead - a.unassignedAhead);
  const eos = await Promise.all(attention.map(t => x.eo ? x.eo(t.temple.id).catch(() => undefined) : undefined));
  const list = attention.map((t, i) => {
    const what = [t.overdue ? `${t.overdue} ritual${t.overdue > 1 ? 's' : ''} ended with nothing recorded` : '', t.unassignedAhead ? `${t.unassignedAhead} coming ritual${t.unassignedAhead > 1 ? 's have' : ' has'} no priest yet` : ''].filter(Boolean).join(' · ');
    return `<li class="ritual-row ritual-temple" data-ritual-row="${e(t.temple.id)}:${t.overdue ? 'late' : 'open'}"><div class="ritual-what"><strong>${e(t.temple.name)}</strong><small>${e(what)}</small><span class="ritual-priest">${eoLine(eos[i])}</span></div>` +
      `<div class="ritual-go"><a class="button" data-opens-drawer href="${e(ministryRitualsTempleUrl(t.temple.id))}">Open</a></div></li>`;
  }).join('');
  const sentence = !v.rows.length ? 'No temples in your scope have the ritual calendar.' : attention.length
    ? `${attention.length} of ${v.rows.length} temple${v.rows.length > 1 ? 's' : ''} need${attention.length > 1 ? '' : 's'} a look. Call the temple's Executive Officer; nothing can be changed from here.`
    : `All ${v.rows.length} temple${v.rows.length > 1 ? 's are' : ' is'} on track: every ritual ended so far is recorded and every coming one has a priest.`;
  const jobsHtml = attention.map((t, i) => {
    const what = [t.overdue ? `${t.overdue} ritual${t.overdue > 1 ? 's' : ''} ended with nothing recorded` : '', t.unassignedAhead ? `${t.unassignedAhead} coming ritual${t.unassignedAhead > 1 ? 's have' : ' has'} no priest yet` : ''].filter(Boolean).join(' · ');
    return `<div class="pa-job" data-ritual-row="${e(t.temple.id)}:${t.overdue ? 'late' : 'open'}"><div><b>${e(t.temple.name)}</b><span>${e(what)} · ${eoLine(eos[i])}</span></div>` +
      `<div><a class="button" href="${e(ministryRitualsTempleUrl(t.temple.id))}">Open</a></div></div>`;
  }).join('');
  const tile = (l: string, n: number, href: string) => `<a class="pa-tile am-tile" href="${e(href)}"><small>${e(l)}</small><b>${n}</b><span>&nbsp;</span></a>`;
  const sum = (f: (r: MinistryView['rows'][number]) => number) => v.rows.reduce((n, r) => n + f(r), 0);
  const card = `<div class="pa-page" data-am-page="today" data-ritual-today="ministry"><div class="pa-card" data-pa="first"><h2>Temples that need a look</h2><p class="pa-lead">${e(sentence)}</p>` +
    (jobsHtml || '<p class="pa-none">Nothing needs a call today.</p>') + '</div>' +
    `<div class="pa-tiles" data-pa="tiles">${tile('Temples', v.rows.length, ministryRitualsUrl)}${tile('Coming up', sum(r => r.scheduledAhead), ministryRitualsUrl)}${tile('Without a priest', sum(r => r.unassignedAhead), ministryRitualsUrl)}${tile('Not recorded', sum(r => r.overdue), ministryRitualsUrl)}</div></div>`;
  return drawer({ id: 'page-title', title: 'Temple ritual calendars', subtitle: `${v.rows.length} temple${v.rows.length === 1 ? '' : 's'} · today ${longDay(v.today)}`, close: '/ministry',
    body: card + `<div class="pa-page"><div class="pa-card">` + ministryTools(v.scope.jurisdiction) +
      section('Temples', table({ caption: 'Ritual calendars by temple', head: ['Temple', `Next ${w} days`, `Done, last ${w} days`, `Cancelled, last ${w} days`, 'Not recorded', 'Closed days ahead'],
        numeric: [2, 3, 4, 5], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-rituals-table' })) +
      moreDetails('More details: what this page shows', `<p class="note">Read only. Scheduled, fulfilled, cancelled and overdue rituals and blackout days for the temples in your scope (${e(v.scope.stateScope)}${v.scope.jurisdiction ? ' · ' + e(v.scope.jurisdiction) : ''}). Priest identities and free-text reasons stay with each temple; nothing can be scheduled or changed from here.</p>`) + '</div></div>' });
}
function ministryTempleDrawer(t: MinistryTemple, eo?: Person) {
  const w = t.summary.windowDays;
  const occurrences = table({ caption: `Rituals from ${w} days back to ${w} days ahead`, head: ['Day', 'Time', 'Seva', 'Priest assigned', 'Status'], attrs: 'data-ministry-temple-rituals',
    rows: t.occurrences.map(o => [e(longDay(o.day)), `${e(o.start)}–${e(o.end)}`, e(o.seva), o.assigned ? ('priest' in o && o.priest ? e(o.priest) : 'Yes') : 'No',
      `<span data-ministry-occurrence="${e(o.number)}:${o.status}${o.overdue ? ':overdue' : ''}">${statusChip(o)}${o.cancelCategory ? ' <small>' + e(label(cancelCategoryLabels, o.cancelCategory)) + '</small>' : ''}${'refundsOpened' in o && o.refundsOpened ? ' <small>' + o.refundsOpened + ' refund(s)</small>' : ''}</span>`]), empty: 'No rituals.' });
  const blackouts = table({ caption: 'Blackout days ahead', head: ['Day', 'Category'], attrs: 'data-ministry-temple-blackouts', rows: t.blackouts.map(b => [e(longDay(b.day)), e(label(blackoutCategoryLabels, b.category))]), empty: 'None.' });
  return drawer({ id: 'ministry-temple-title', title: t.temple.name, subtitle: `Read only · today ${longDay(t.today)}`, close: ministryRitualsUrl,
    body: `<div class="ritual-summary"><p class="ritual-sentence">${t.summary.overdue ? `${t.summary.overdue} ritual${t.summary.overdue > 1 ? 's' : ''} ended with nothing recorded. ` : ''}${t.summary.unassignedAhead ? `${t.summary.unassignedAhead} coming ritual${t.summary.unassignedAhead > 1 ? 's have' : ' has'} no priest yet. ` : ''}${!t.summary.overdue && !t.summary.unassignedAhead ? 'On track: nothing overdue and every coming ritual has a priest.' : 'The Executive Officer can sort it out.'}</p>` +
      `<div class="path-who"><b>Who to call</b><div class="person-grid">${eo ? personCard(eo, 'executive-officer') : roleEmptyCard('executive-officer')}</div></div></div>` +
      `<p class="note" data-ministry-temple-summary="${t.summary.scheduledAhead}|${t.summary.unassignedAhead}|${t.summary.fulfilledWindow}|${t.summary.cancelledWindow}|${t.summary.overdue}|${t.summary.blackoutDays}">${t.summary.scheduledAhead} scheduled in the next ${w} days (${t.summary.unassignedAhead} without a priest) · ${t.summary.fulfilledWindow} fulfilled and ${t.summary.cancelledWindow} cancelled in the last ${w} days · ${t.summary.overdue} overdue · ${t.summary.blackoutDays} blackout days ahead</p>` +
      section('Rituals', occurrences) + section('Blackout days', blackouts) +
      moreDetails('More details: temple identifiers', `<p class="note">${e(templeIdentifier(t.temple))} · ${e(t.temple.jurisdiction)}. Priest identities and free-text reasons stay with the temple.</p>`) });
}
function ministrySourcesDrawer(v: Sources, people: RitualPeople = noPeople) {
  if (v.workspace !== 'ministry') return null;
  const rows = v.sources.map(s => [`<a data-opens-drawer href="${e(ministrySourceUrl(s.id))}" data-source="${e(s.number)}">${e(s.number)}</a>`, e(label(sourceKindLabels, s.kind)), e(s.title), e(s.edition),
    `<span data-source-status="${e(s.number)}:${e(s.status)}">${sourceStatus(s)}</span>`, String(s.entryCount)]);
  const propose = v.can.propose ? section('Propose a statewide panchanga edition', form('/v1/rituals/sources', 'panchanga-propose', hidden('requestKey', key('src')) +
    input('title', 'Title', 'required minlength="5" maxlength="120"') + input('publisher', 'Published by', 'required minlength="3" maxlength="120"') + input('edition', 'Edition', 'required minlength="2" maxlength="60"') +
    input('validFrom', 'Valid from', 'required type="date"') + input('validTo', 'Valid to', 'required type="date"') + entryLines('') + input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
    '<p class="consequence">A different registry approver decides. Temples adopt an approved edition.</p>', 'Propose edition') + nextLine('A different registry approver checks it and approves or rejects it. Once approved, each temple\'s module supervisor adopts it and festival dates appear on their calendar.')) : '';
  const approved = v.sources.filter(s => s.status === 'approved').length, waiting = v.sources.filter(s => s.status === 'proposed').length;
  const sentence = waiting ? `${waiting} edition${waiting > 1 ? 's wait' : ' waits'} for a registry approver. Open ${waiting > 1 ? 'one' : 'it'} to approve or reject.`
    : approved ? `${approved} approved edition${approved > 1 ? 's' : ''}. Temples adopt one to get festival and tithi dates.`
    : 'No statewide panchanga yet. Until one is approved, temples cannot schedule sevas by festival or tithi.';
  const top = `<div class="ritual-summary"><p class="ritual-sentence">${sentence}</p><div class="path-who"><b>Who acts</b><div class="person-grid">${roleCard(people, 'registry-operator', 'Proposes an edition')}${roleCard(people, 'registry-approver', 'Approves it')}</div></div></div>`;
  return drawer({ id: 'sources-title', title: 'Panchanga and utsava sources', subtitle: 'Statewide festival and tithi dates', close: ministryRitualsUrl,
    body: top + (v.sources.length ? table({ caption: 'Calendar sources', head: ['Source', 'Kind', 'Title', 'Edition', 'Status', 'Dates'], attrs: 'data-ministry-source-list', rows, empty: 'No source yet.' }) : `<div data-ministry-source-list></div>`) + propose });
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
// Rules apply to one district: a statewide reader picks it here instead of meeting a refusal.
function districtPicker(districts: string[], current = '') {
  const form = `<form class="filters filters-inline" method="get" action="${ministryRulesUrl}"><label>District <input name="jurisdiction" value="${e(current)}" pattern="[a-z0-9\\-]{3,64}" required></label><button type="submit" class="btn-secondary">Show</button></form>`;
  return districts.length > 1 || (!current && districts.length) ? `<nav class="ministry-directory" aria-label="Districts">${districts.map(d => `<a data-opens-drawer href="${e(ministryRulesUrl + '?jurisdiction=' + encodeURIComponent(d))}"${d === current ? ' aria-current="page"' : ''}>${e(d)}</a>`).join('')}</nav>` : current ? '' : form;
}
function ministryRulesDrawer(v: RulesView, settings: RitualSettings, districts: string[] = []) {
  const rows = v.rules.map(r => {
    const def = ritualRules.find(x => x.id === r.id)!;
    const proposed = Object.keys(def.parameters).map(k => `${k}: ${JSON.stringify((settings as Record<string, unknown>)[k])}`).join('; ');
    return [`<a data-opens-drawer href="${e(ministryRuleUrl(r.id, v.scope.jurisdiction))}" data-rule="${e(r.id)}">${e(def.title)}</a><br><small>${e(r.id)}</small>`, `<small>${e(def.rule)}</small><details class="ritual-values"><summary>Values in effect</summary><small>${e(proposed)}</small></details>`,
      `<span data-rule-status="${e(r.id)}:${r.approved ? (r.approved.synthetic ? 'synthetic' : 'approved') : 'pending'}">${r.approved ? (r.approved.synthetic ? chip(`Synthetic fixture v${r.approved.version}`, 'neutral') : chip(`Approved v${r.approved.version}`, 'ok')) : chip('Not decided yet', 'warn')}</span>`,
      r.open ? `Version ${r.open.version} ${e(r.open.status)}` : '—'];
  });
  const decided = v.rules.filter(r => r.approved && !r.approved.synthetic).length;
  const picker = districtPicker(districts, v.scope.jurisdiction);
  return drawer({ id: 'rules-title', title: 'Ritual rules', subtitle: `District ${v.scope.jurisdiction}`, close: ministryRitualsUrl,
    body: `<div class="ritual-summary"><p class="ritual-sentence">${decided === v.rules.length ? 'The department has decided every rule. The ritual calendar can be used for real.' : `The department has decided ${decided} of ${v.rules.length} rules. Until all are decided, the ritual calendar runs on proposed values and cannot be used for real.`} Open a rule to propose, review or record a decision.</p></div>` + picker +
      table({ caption: 'Rules', head: ['Rule', 'What it says', 'Status', 'In progress'], attrs: 'data-ritual-rules', rows, empty: '' }) +
      moreDetails('More details: how a rule is decided', '<p class="note">Each value is a proposal until the department issues a decision. A Ministry operator proposes a version, a different reviewer recommends, and a third person with a current authority instrument records the department\'s decision with its order reference, date and issuing authority. Production use of the ritual calendar is refused until every rule has a departmental decision; versions recorded by synthetic demo accounts never count. Each rule\'s rationale and required approver are on its own page.</p>') });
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
export async function ritualsMinistryPage(h: { rituals: Rituals; rules: PilotRules }, session: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams(), x: MinistryExtras = {}): Promise<Routed> {
  // Registry operators and approvers, and catalogue reviewers, reach the sources and rules without oversight of temple calendars.
  const v = await h.rituals.ministryView(session).catch(error => { if (error instanceof AccessError && error.status === 403) return null; throw error; });
  const roster = x.roster ?? noPeople;
  const raw = v ? await ministryPage(v, x) : drawer({ id: 'page-title', title: 'Ritual calendar', subtitle: 'Statewide panchanga and ritual rules', close: '/ministry',
    body: '<div class="eticket-path ritual-today" data-ritual-today="ministry"><header class="path-top"><div><span class="path-kicker">Ritual calendar</span><p class="path-lead">You look after the statewide panchanga that temples use for festival dates, and the ritual rules. Temple calendars themselves are watched by the deputy commissioner.</p></div></header></div>' + ministryTools() });
  const main = drawer({ ...raw.options, body: stripDrawerLinks(raw.options.body) });
  if (!v && b === 'temples') return null;
  const asPage = (d: Panel, kind: string) => drawer({ ...d.options, close: ministryRitualsUrl, back: d.options.back ?? ministryRitualsUrl, backLabel: d.options.backLabel ?? 'Ritual calendars', body: pageBody(d.options.body, kind) });
  if (!b) return { main };
  if (b === 'temples' && c) { const d = ministryTempleDrawer(await h.rituals.ministryTemple(session, c), await x.eo?.(c).catch(() => undefined)); return { main: asPage(d, 'ministry-temple'), panel: d }; }
  if (b === 'sources' && !c) { const d = ministrySourcesDrawer(await h.rituals.config.sources(session), roster); return d ? { main: asPage(d, 'ministry-sources'), panel: d } : null; }
  if (b === 'sources' && c) { const d = await optional(() => h.rituals.config.source(session, c)); if (!d) return null; const p = sourceDrawer(d, ministrySourcesUrl); return { main: asPage(p, 'ministry-source'), panel: p }; }
  if (b === 'rules') {
    const districts = await x.districts?.().catch(() => []) ?? [];
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'CR' }).catch(error => {
      // A statewide reader without a district: ask for it instead of showing the refusal.
      if (!c && !query.get('jurisdiction') && error instanceof AccessError && error.status === 403) return null;
      throw error;
    });
    if (!rv) { const pick = drawer({ id: 'rules-title', title: 'Ritual rules', subtitle: 'Choose a district', close: ministryRitualsUrl,
      body: `<div class="ritual-summary"><p class="ritual-sentence">Rules apply to one district. Choose the district whose rules you want to see.</p></div>` + districtPicker(districts) }); return { main: asPage(pick, 'ministry-rules'), panel: pick }; }
    const settings = (await import('./rituals-policy.ts')).ritualDefaults;
    if (!c) { const d = ministryRulesDrawer(rv, settings, districts); return { main: asPage(d, 'ministry-rules'), panel: d }; }
    if (rv.rules.some(r => r.id === c)) { const d = ministryRuleDrawer(rv, c, settings); return { main: asPage(d, 'ministry-rule'), panel: d }; }
  }
  return null;
}
