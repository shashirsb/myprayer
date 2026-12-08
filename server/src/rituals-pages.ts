// Module 11 screens: the temple ritual calendar (occurrences in a window, overdue rituals, blackout days and the temple's schedulable sevas)
// with right-drawer flows for scheduling a seva (once or a bounded recurrence), declaring and lifting blackout days, assigning a priest,
// recording fulfilment and cancelling; and the read-only Ministry calendar oversight (counts per temple in scope, a temple drill-down without
// priest identities). Every read and action is authorized by src/rituals.ts; these pages only decide what to show.
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import type { RitualOccurrence } from './hospitality-store.ts';
import { chip, section, table } from './layout.ts';
import type { Rituals } from './rituals.ts';
import { ritualsPolicy } from './rituals-policy.ts';
import { addDays } from './hospitality-core.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel } | null;
type Overview = Awaited<ReturnType<Rituals['overview']>>;
type OccurrenceDetail = Awaited<ReturnType<Rituals['occurrence']>>;
type SeriesDetail = Awaited<ReturnType<Rituals['series']>>;
type MinistryView = Awaited<ReturnType<Rituals['ministryView']>>;
type MinistryTemple = Awaited<ReturnType<Rituals['ministryTemple']>>;
type Events = OccurrenceDetail['events'];
type Shown = RitualOccurrence & { overdue: boolean };

export const ritualsUrl = '/temple/rituals';
export const newRitualUrl = ritualsUrl + '/new';
export const blackoutsUrl = ritualsUrl + '/blackouts';
export const occurrenceUrl = (id: string) => ritualsUrl + '/occurrences/' + encodeURIComponent(id);
export const seriesUrl = (id: string) => ritualsUrl + '/series/' + encodeURIComponent(id);
export const ministryRitualsUrl = '/ministry/rituals';
export const ministryRitualsTempleUrl = (id: string) => ministryRitualsUrl + '/temples/' + encodeURIComponent(id);

const label = (pairs: [string, string][], v: string) => pairs.find(([x]) => x === v)?.[1] ?? v;
const weekdayName = (d: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
const statusChip = (o: Pick<Shown, 'status' | 'overdue'> & { priestId?: string; assigned?: boolean }) => o.status === 'fulfilled' ? chip('Fulfilled', 'ok') : o.status === 'cancelled' ? chip('Cancelled', 'neutral')
  : o.overdue ? chip('Overdue: no outcome recorded', 'danger') : (o.priestId || o.assigned) ? chip('Scheduled', 'ok') : chip('Scheduled, no priest', 'warn');
const pendingNote = (pending: { id: string; rule: string }[]) => `<details class="note" data-rituals-pending><summary>Demo defaults awaiting departmental confirmation (${pending.map(p => p.id).join(', ')})</summary><ul>${
  pending.map(p => `<li><strong>${e(p.id)}</strong> ${e(p.rule)}</li>`).join('')}</ul></details>`;
const outOfScope = '<p class="note" data-rituals-out-of-scope>Not part of this slice: panchanga or tithi-based dates, festival (utsava) programmes, priest qualifications by agama or sampradaya, priest pools across temples, devotee notifications, and changes to devotee bookings when a ritual is cancelled.</p>';
function trail(events: Events) {
  if (!events) return '';
  return section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-ritual-events',
    rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
      x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
}
const occurrenceRows = (list: Shown[]) => list.map(o => [`${e(o.day)} <small>${e(weekdayName(o.day))}</small>`, `${e(o.start)}–${e(o.end)}`,
  `<a data-opens-drawer href="${e(occurrenceUrl(o.id))}" data-occurrence="${e(o.number)}">${e(o.itemName)}</a><br><small>${e(o.number)}</small>`,
  o.priestId ? `<span data-occurrence-priest="${e(o.number)}:${e(o.priestId)}">${e(o.priestId)}</span>` : '<span class="muted">Not assigned</span>',
  `<span data-occurrence-status="${e(o.number)}:${o.status}${o.overdue ? ':overdue' : ''}">${statusChip(o)}</span>`]);

function templePage(v: Overview, templeName: string) {
  const prev = addDays(v.from, -v.days), next = addDays(v.from, v.days);
  const nav = `<p class="calendar-nav"><a href="${ritualsUrl}?from=${e(prev)}" data-calendar-prev>Earlier</a> · <a href="${ritualsUrl}" data-calendar-today>From today</a> · <a href="${ritualsUrl}?from=${e(next)}" data-calendar-next>Later</a></p>`;
  const calendar = table({ caption: `Rituals ${v.from} to ${v.to}`, head: ['Day', 'Time (IST)', 'Seva', 'Priest', 'Status'], attrs: 'data-ritual-calendar',
    rows: occurrenceRows(v.occurrences), empty: v.full ? 'Nothing scheduled in these days.' : 'No rituals are assigned to you in these days.' });
  const overdue = v.overdue.length ? section('Overdue: past their end with no outcome', table({ caption: 'Overdue rituals', head: ['Day', 'Time (IST)', 'Seva', 'Priest', 'Status'], attrs: 'data-ritual-overdue',
    rows: occurrenceRows(v.overdue), empty: '' })) : '';
  const blackouts = table({ caption: 'Temple blackout days', head: ['Day', 'Category'], attrs: 'data-blackout-days',
    rows: v.blackouts.map(d => [`<span data-blackout-day="${e(d.day)}:${e(d.blackout!.category)}">${e(d.day)} <small>${e(weekdayName(d.day))}</small></span>`, e(label(ritualsPolicy.blackoutCategories, d.blackout!.category))]),
    empty: 'No blackout days ahead.' });
  const sevas = v.full ? section('Temple sevas', table({ caption: 'Sevas in the temple catalogue', head: ['Seva', 'Source', 'Can be scheduled'], attrs: 'data-ritual-sevas',
    rows: v.sevas.map(s => [e(s.name), s.source === 'statewide' ? 'Statewide definition' : 'Local offering',
      `<span data-seva-eligible="${e(s.name)}:${s.eligible ? 'yes' : s.reason}">${s.eligible ? chip('Yes', 'ok') : chip(s.reason === 'seva_not_approved' ? 'Not approved in the catalogue' : String(s.reason), 'warn')}</span>`]),
    empty: 'This temple has no sevas in its catalogue yet.' })) : '';
  const actions = (v.can.schedule ? `<a class="button" data-opens-drawer href="${newRitualUrl}" data-new-ritual>Schedule a seva</a> ` : '') +
    (v.full ? `<a class="button btn-secondary" data-opens-drawer href="${blackoutsUrl}" data-blackouts>Blackout dates</a>` : '');
  return drawer({ id: 'page-title', title: 'Ritual calendar', subtitle: `${templeName} · today ${v.today} · Asia/Kolkata (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview', actions,
    body: `<p class="note">${v.full ? 'The ritual lead schedules the temple\'s approved sevas, once or as a bounded recurrence, and assigns an eligible priest who has no overlapping ritual. The assigned priest records the ritual as performed; the ritual lead can cancel it with a reason. No ritual can fall on a temple blackout day. Every step and every refusal is recorded.'
      : 'You see the rituals assigned to you. Record each one as performed after it starts.'}</p>` + pendingNote(v.pending) + outOfScope + overdue + nav + section('Calendar', calendar) +
      section('Blackout days', blackouts) + sevas });
}
function newRitualDrawer(v: Overview) {
  const eligible = v.sevas.filter(s => s.eligible);
  const weekdays = `<fieldset><legend>Weekdays (weekly only)</legend>${ritualsPolicy.weekdays.map(([n, l]) => `<label class="inline"><input type="checkbox" name="weekdays[]" value="${n}"> ${e(l)}</label>`).join(' ')}</fieldset>`;
  const D = ritualsPolicy.duration;
  const body = !v.can.schedule ? '<p>Rituals are scheduled by the ritual lead.</p>' : !eligible.length ? '<p data-no-sevas>No seva of this temple is approved in the catalogue yet, so nothing can be scheduled.</p>'
    : form('/v1/rituals/occurrences', 'ritual-schedule', hidden('requestKey', key('rit')) +
      select('seva', 'Seva', eligible.map(s => [s.id, s.name] as [string, string])) +
      input('date', 'Date (first date for a recurrence)', `required type="date" min="${e(v.today)}" max="${e(addDays(v.today, ritualsPolicy.horizonDays))}" value="${e(addDays(v.today, 1))}"`) +
      input('start', 'Start time (IST)', `required type="time" step="${ritualsPolicy.minuteStep * 60}" value="06:00"`) +
      input('durationMinutes', `Duration in minutes (${D.minimum} to ${D.maximum})`, `required inputmode="numeric" pattern="\\d{2,3}" value="${D.default}"`) +
      select('repeat', 'Repeat', ritualsPolicy.repeats) + input('until', 'Repeat until (inclusive, for daily or weekly)', `type="date" min="${e(v.today)}" max="${e(addDays(v.today, ritualsPolicy.horizonDays))}"`) + weekdays +
      input('location', 'Place in the temple (optional)', 'maxlength="80"') +
      `<p class="consequence">At most ${ritualsPolicy.maxOccurrencesPerSeries} occurrences within ${ritualsPolicy.horizonDays} days. Blackout days are skipped and listed. If this seva is already scheduled at the same start on any of the days, nothing is scheduled.</p>`, 'Schedule');
  return drawer({ id: 'ritual-new-title', title: 'Schedule a seva', subtitle: 'Asia/Kolkata (IST) dates and times', close: ritualsUrl, body });
}
function blackoutsDrawer(v: Overview) {
  const declare = v.can.blackout ? form('/v1/rituals/blackouts', 'blackout-declare', hidden('requestKey', key('blk')) +
      input('day', 'Day', `required type="date" min="${e(v.today)}" max="${e(addDays(v.today, ritualsPolicy.blackoutHorizonDays))}"`) + select('category', 'Category', ritualsPolicy.blackoutCategories) +
      input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
      '<p class="consequence">No ritual can be scheduled on a blackout day. If rituals are still scheduled that day, cancel them first.</p>', 'Declare blackout') : '';
  const rows = v.blackouts.map(d => [`${e(d.day)} <small>${e(weekdayName(d.day))}</small>`, e(label(ritualsPolicy.blackoutCategories, d.blackout!.category)), `${e(d.blackout!.reason)}<br><small>${e(d.blackout!.by)} · ${e(ist(d.blackout!.at))}</small>`,
    v.can.blackout ? form('/v1/rituals/blackouts/lift', 'blackout-lift-' + d.day, hidden('day', d.day) + hidden('requestKey', key('lft')) + input('reason', 'Reason for lifting', 'required minlength="5" maxlength="250"'), 'Lift', true) : '']);
  return drawer({ id: 'blackouts-title', title: 'Temple blackout days', subtitle: 'Whole days, Asia/Kolkata (IST)', close: ritualsUrl,
    body: table({ caption: 'Blackout days ahead', head: ['Day', 'Category', 'Reason', ''], attrs: 'data-blackout-list', rows, empty: 'No blackout days ahead.' }) + (declare ? `<h3>Declare a blackout day</h3>${declare}` : '') });
}
function occurrenceDrawer(d: OccurrenceDetail) {
  const o = d.occurrence;
  const assign = d.can.assign ? (d.priests.length ? form('/v1/rituals/assign', 'ritual-assign', hidden('occurrence', o.id) + hidden('requestKey', key('asg')) +
      select('priest', 'Priest', d.priests.map(p => [p.personId, `${p.personId} (${p.role})`] as [string, string]), o.priestId) +
      (o.priestId ? input('reason', 'Reason for replacing the priest', 'required minlength="5" maxlength="250"') : '') +
      '<p class="consequence">Only priests with a current ritual assignment at this temple are listed. A priest who already has an overlapping ritual here is refused.</p>', o.priestId ? 'Replace priest' : 'Assign priest')
    : '<p data-no-priests>No priest with a current ritual assignment at this temple.</p>') : '';
  const fulfil = d.can.fulfil ? form('/v1/rituals/fulfil', 'ritual-fulfil', hidden('occurrence', o.id) + hidden('requestKey', key('ful')) +
      input('note', d.can.onBehalf ? `Note (required: you record this for ${o.priestId})` : 'Note (optional)', `${d.can.onBehalf ? 'required ' : ''}minlength="5" maxlength="250"`) +
      '<p class="consequence">Records the ritual as performed. This cannot be changed afterwards.</p>', 'Record as performed') : '';
  const cancel = d.can.cancel ? form('/v1/rituals/cancel', 'ritual-cancel', hidden('occurrence', o.id) + hidden('requestKey', key('cnl')) +
      select('category', 'Category', ritualsPolicy.cancelCategories) + input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
      '<p class="consequence">The priest and the seva time are freed. Devotee bookings for this seva are not changed.</p>', 'Cancel ritual', true) : '';
  return drawer({ id: 'occurrence-title', title: o.itemName, subtitle: `${o.number} · ${o.day} ${o.start}–${o.end} IST`, close: ritualsUrl,
    body: `<dl data-occurrence-detail="${e(o.number)}:${o.status}:${e(o.priestId ?? 'none')}${o.overdue ? ':overdue' : ''}"><dt>Status</dt><dd>${statusChip(o)}</dd>` +
      `<dt>When</dt><dd>${e(o.day)} (${e(weekdayName(o.day))}) · ${e(o.start)} to ${e(o.end)} IST · ${o.durationMinutes} minutes</dd>` + (o.location ? `<dt>Place</dt><dd>${e(o.location)}</dd>` : '') +
      `<dt>Series</dt><dd>${d.full ? `<a data-opens-drawer href="${e(seriesUrl(o.seriesId))}">${e(o.seriesNumber)}</a>` : e(o.seriesNumber)} · occurrence ${o.seriesIndex}</dd>` +
      `<dt>Priest</dt><dd>${o.assignment ? `${e(o.assignment.priestId)} (${e(o.assignment.priestRole)}) · assigned by ${e(o.assignment.by)} · ${e(ist(o.assignment.at))}${o.assignment.reason ? ' · ' + e(o.assignment.reason) : ''}` : 'Not assigned'}</dd>` +
      (o.fulfilment ? `<dt>Fulfilment</dt><dd data-ritual-fulfilment="${e(o.fulfilment.by)}:${o.fulfilment.onBehalf ? 'on-behalf' : 'priest'}">Performed · recorded by ${e(o.fulfilment.by)} (${e(o.fulfilment.role)})${o.fulfilment.onBehalf ? ' on behalf of ' + e(o.priestId ?? '') : ''} · ${e(ist(o.fulfilment.at))}${o.fulfilment.note ? ' · ' + e(o.fulfilment.note) : ''}</dd>` : '') +
      (o.cancellation ? `<dt>Cancellation</dt><dd data-ritual-cancellation="${e(o.cancellation.category)}">${e(label(ritualsPolicy.cancelCategories, o.cancellation.category))} · ${e(o.cancellation.reason)} · ${e(o.cancellation.by)} · ${e(ist(o.cancellation.at))}</dd>` : '') +
      `<dt>Scheduled</dt><dd>${e(o.scheduledBy)} (${e(o.scheduledRole)}) · ${e(ist(o.scheduledAt))}</dd></dl>` +
      (assign ? section(o.priestId ? 'Replace the priest' : 'Assign a priest', assign) : '') + (fulfil ? section('Record fulfilment', fulfil) : '') +
      (o.status === 'scheduled' && !d.can.fulfil && o.priestId && d.startsLater ? '<p class="note" data-fulfil-later>Fulfilment can be recorded once the ritual has started.</p>' : '') +
      (cancel ? section('Cancel', cancel) : '') + trail(d.events) + `<h3>History</h3>${historyList(o.history)}` });
}
function seriesDrawer(d: SeriesDetail) {
  const s = d.series;
  const repeat = s.repeat === 'once' ? 'Once' : s.repeat === 'daily' ? `Every day until ${s.until}` : `Every ${s.weekdays.map(w => label(ritualsPolicy.weekdays, String(w))).join(', ')} until ${s.until}`;
  return drawer({ id: 'series-title', title: 'Series ' + s.number, subtitle: `${s.itemName} · ${repeat}`, close: ritualsUrl,
    body: `<dl data-series-detail="${e(s.number)}:${d.occurrences.length}:${s.skipped.length}"><dt>Seva</dt><dd>${e(s.itemName)}</dd><dt>Repeat</dt><dd>${e(repeat)} from ${e(s.startDay)}</dd>` +
      `<dt>Time</dt><dd>${e(s.start)} IST · ${s.durationMinutes} minutes</dd><dt>Created</dt><dd>${e(s.createdBy)} (${e(s.createdRole)}) · ${e(ist(s.createdAt))}</dd>` +
      `<dt>Skipped days</dt><dd data-series-skipped>${s.skipped.length ? s.skipped.map(x => `${e(x.day)} (${e(x.reason.replace('blackout:', 'blackout, '))})`).join('; ') : 'None'}</dd></dl>` +
      section('Occurrences', table({ caption: 'Occurrences of this series', head: ['Day', 'Time (IST)', 'Seva', 'Priest', 'Status'], attrs: 'data-series-occurrences', rows: occurrenceRows(d.occurrences), empty: 'None.' })) +
      trail(d.events) });
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
export async function ritualsTemplePage(rituals: Rituals, session: string, name: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams()): Promise<Routed> {
  const v = await rituals.overview(session, { from: query.get('from') ?? undefined });
  const main = templePage(v, name);
  if (!b) return { main };
  if (b === 'new' && !c) return { main, drawer: newRitualDrawer(v) };
  if (b === 'blackouts' && !c) return v.full ? { main, drawer: blackoutsDrawer(v) } : null;
  if (b === 'occurrences' && c) { const d = await optional(() => rituals.occurrence(session, c)); return d ? { main, drawer: occurrenceDrawer(d) } : null; }
  if (b === 'series' && c) { const d = await optional(() => rituals.series(session, c)); return d ? { main, drawer: seriesDrawer(d) } : null; }
  return null;
}

function ministryPage(v: MinistryView) {
  const rows = v.rows.map(x => [`<a data-opens-drawer href="${e(ministryRitualsTempleUrl(x.temple.id))}" data-ministry-rituals="${e(x.temple.id)}">${e(x.temple.name)}</a>`, e(x.temple.jurisdiction),
    `<span data-ministry-ahead="${e(x.temple.id)}:${x.scheduledAhead}:${x.unassignedAhead}">${x.scheduledAhead}${x.unassignedAhead ? ' · ' + chip(x.unassignedAhead + ' without priest', 'warn') : ''}</span>`,
    String(x.fulfilled30), String(x.cancelled30), `<span data-ministry-overdue="${e(x.temple.id)}:${x.overdue}">${x.overdue ? chip(String(x.overdue), 'danger') : '0'}</span>`, String(x.blackoutDays)]);
  return drawer({ id: 'page-title', title: 'Temple ritual calendars', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + v.scope.jurisdiction : ''} · ${v.today} (IST)`, close: '/ministry',
    body: `<p class="note">Read only. Scheduled, fulfilled, cancelled and overdue rituals and blackout days for the temples in your scope. Priest identities and free-text reasons stay with each temple; nothing can be scheduled or changed from here.</p>` + pendingNote(v.pending) +
      section('Temples', table({ caption: 'Ritual calendars by temple', head: ['Temple', 'District', 'Scheduled next 30 days', 'Fulfilled last 30 days', 'Cancelled last 30 days', 'Overdue', 'Blackout days ahead'],
        numeric: [3, 4, 5, 6], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-rituals-table' })) });
}
function ministryTempleDrawer(t: MinistryTemple) {
  const occurrences = table({ caption: 'Rituals from 30 days back to 30 days ahead', head: ['Day', 'Time (IST)', 'Seva', 'Priest assigned', 'Status'], attrs: 'data-ministry-temple-rituals',
    rows: t.occurrences.map(o => [e(o.day), `${e(o.start)}–${e(o.end)}`, `${e(o.seva)}<br><small>${e(o.number)}</small>`, o.assigned ? 'Yes' : 'No',
      `<span data-ministry-occurrence="${e(o.number)}:${o.status}${o.overdue ? ':overdue' : ''}">${statusChip(o)}${o.cancelCategory ? ' <small>' + e(label(ritualsPolicy.cancelCategories, o.cancelCategory)) + '</small>' : ''}</span>`]), empty: 'No rituals.' });
  const blackouts = table({ caption: 'Blackout days ahead', head: ['Day', 'Category'], attrs: 'data-ministry-temple-blackouts', rows: t.blackouts.map(b => [e(b.day), e(label(ritualsPolicy.blackoutCategories, b.category))]), empty: 'None.' });
  return drawer({ id: 'ministry-temple-title', title: t.temple.name, subtitle: `${t.temple.registryCode} · ${t.temple.jurisdiction} · read only`, close: ministryRitualsUrl,
    body: `<p data-ministry-temple-summary="${t.summary.scheduledAhead}|${t.summary.unassignedAhead}|${t.summary.fulfilled30}|${t.summary.cancelled30}|${t.summary.overdue}|${t.summary.blackoutDays}">${t.summary.scheduledAhead} scheduled in the next 30 days (${t.summary.unassignedAhead} without a priest) · ${t.summary.fulfilled30} fulfilled and ${t.summary.cancelled30} cancelled in the last 30 days · ${t.summary.overdue} overdue · ${t.summary.blackoutDays} blackout days ahead</p>` +
      section('Rituals (no priest identities)', occurrences) + section('Blackout days', blackouts) });
}
export async function ritualsMinistryPage(rituals: Rituals, session: string, [b, c]: (string | undefined)[]): Promise<Routed> {
  const v = await rituals.ministryView(session);
  const main = ministryPage(v);
  if (!b) return { main };
  if (b === 'temples' && c) return { main, drawer: ministryTempleDrawer(await rituals.ministryTemple(session, c)) };
  return null;
}
