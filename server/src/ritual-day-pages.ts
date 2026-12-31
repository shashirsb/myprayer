// Ritual day (Phase 8 Red Team): /temple/ritual-day is where a ritual lead, a priest and the Executive Officer run the day around the calendar:
// open bookings for an occurrence, move it through preparation, ready, in progress and exception, record what happened to each booking, settle a disrupted
// ritual booking by booking, release the prasada a seva carries, set aside complimentary places, record a priest's leave and its substitution, and decide what
// waits for the Executive Officer (recurring series, substitutions, concessions). The services authorise every read and write; this page decides only what to show.
// A priest sees only the rituals assigned to them. Colours: black, white, red and yellow only (the shared stylesheet).
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { form, hidden, input, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import { ritualMaterialsUrl } from './ritual-material-pages.ts';
import { stateOf } from './ritual-prasada.ts';
import { dayLabel, nameOf, noPeople } from './rituals-ux.ts';
import type { RitualPeople } from './rituals-ux.ts';

const e = escapeHtml;
export const ritualDayUrl = '/temple/ritual-day';
export const ritualDayOccurrenceUrl = (id: string) => ritualDayUrl + '/' + encodeURIComponent(id);
const rupees = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const textarea = (name: string, l: string, attrs = '') => `<label>${e(l)} <textarea name="${e(name)}" ${attrs}></textarea></label>`;
const stageLabel: Record<string, string> = { scheduled: 'Scheduled', preparation_required: 'Preparation needed', ready: 'Ready', in_progress: 'In progress', exception: 'Exception' };
const stageChip = (s: string) => s === 'exception' ? chip(stageLabel[s]!, 'danger') : s === 'in_progress' ? chip(stageLabel[s]!, 'warn') : s === 'ready' ? chip(stageLabel[s]!, 'ok') : chip(stageLabel[s] ?? s);
const outcomeLabel: Record<string, string> = { fulfilled_in_person: 'Performed, devotee present', fulfilled_proxy: 'Performed on behalf', absent: 'Devotee absent', unfulfilled: 'Not performed', unresolved: 'Not recorded yet' };
const reasonField = (name = 'reason', l = 'Reason') => textarea(name, l, 'required minlength="5" maxlength="250"');

type Overview = Awaited<ReturnType<HospitalityServices['rituals']['overview']>>;

function waiting(h: { series: Awaited<ReturnType<HospitalityServices['ritualLifecycle']['pendingSeries']>>; leave: Awaited<ReturnType<HospitalityServices['ritualLeave']['list']>>; concessions: Awaited<ReturnType<HospitalityServices['ritualConcessions']['list']>> }, names: RitualPeople) {
  const decideFields = (id: string, field: string) => hidden('requestKey', key('dec')) + hidden(field, id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + reasonField();
  const series = h.series.series.filter(s => s.approval?.status === 'awaiting_eo');
  const subs = h.leave.substitutions.filter(s => s.status === 'awaiting_approval');
  const cons = h.concessions.concessions.filter(c => c.status === 'awaiting_approval');
  const rows = [
    ...series.map(s => [e(s.number), 'Recurring series: ' + e(s.seva) + ' (' + e(s.repeat) + ', ' + e(s.startDay) + ' to ' + e(s.until) + ', ' + s.occurrences + ' rituals)', e(nameOf(names, s.createdBy)), h.series.canDecide ? form('/v1/rituals/series/decide', 'series-decide', decideFields(s.id, 'series'), 'Decide') : 'Waiting for the Executive Officer']),
    ...subs.map(s => [e(s.number), 'Another priest for ' + e(s.occurrenceNumber) + ': ' + e(nameOf(names, s.originalId)) + ' to ' + e(nameOf(names, s.replacementId)) + ' (' + s.confirmedBookings + ' confirmed booking(s)). ' + e(s.reason), e(nameOf(names, s.proposedBy)), h.leave.can.decide ? form('/v1/rituals/substitution/decide', 'substitution-decide', decideFields(s.id, 'substitution'), 'Decide') : 'Waiting for the Executive Officer']),
    ...cons.map(c => [e(c.number), (c.kind === 'sponsored' ? 'Sponsored place(s): ' : 'Complimentary place(s): ') + c.quantity + ' at ' + e(c.occurrenceNumber) + ' (ticket value ' + rupees(c.valueMinor) + ' each, no income) for ' + e(c.beneficiary) + (c.sponsor ? ', paid by receipt ' + e(c.sponsor.receiptNumber) : '') + '. ' + e(c.reason), e(nameOf(names, c.proposedBy)), h.concessions.canDecide ? form('/v1/rituals/concession/decide', 'concession-decide', decideFields(c.id, 'concession'), 'Decide') : 'Waiting for the Executive Officer'])];
  return section('Waiting for the Executive Officer', table({ caption: 'Decisions waiting', head: ['Reference', 'What', 'Asked by', 'Decision'], attrs: 'data-waiting', rows, empty: 'Nothing is waiting for a decision.' }));
}

function leaveSection(v: Awaited<ReturnType<HospitalityServices['ritualLeave']['list']>>, o: Overview, names: RitualPeople) {
  const priests = o.priests.map(p => [p.personId, nameOf(names, p.personId)] as [string, string]);
  const recordForm = v.can.record ? form('/v1/rituals/leave', 'leave-record', hidden('requestKey', key('lv')) + select('priest', 'Priest', priests) + input('from', 'From', `type="date" required min="${e(o.today)}"`) + input('to', 'To', `type="date" required min="${e(o.today)}"`) + reasonField('reason', 'Reason (no medical details)'), 'Record leave') : '';
  const rows = v.leaves.slice(0, 20).map(l => [e(l.number), e(nameOf(names, l.personId)), e(l.fromDay) + ' to ' + e(l.toDay), l.status === 'recorded' ? chip('on leave', 'warn') : chip('ended'),
    l.status === 'recorded' && v.can.record ? `<a href="${e(ritualDayUrl)}?leave=${e(l.id)}">Rituals affected</a> ` + form('/v1/rituals/leave/cancel', 'leave-cancel', hidden('requestKey', key('lc')) + hidden('leave', l.id) + reasonField(), 'End leave', true) : '']);
  return section('Priest leave', table({ caption: 'Leave', head: ['Reference', 'Priest', 'Days', 'State', ''], attrs: 'data-leaves', rows, empty: 'No leave recorded.' }) + recordForm);
}

function affectedSection(a: Awaited<ReturnType<HospitalityServices['ritualLeave']['affected']>>, names: RitualPeople, priests: [string, string][]) {
  const rows = a.occurrences.map(x => [e(x.number), e(x.seva), e(x.day) + ' ' + e(x.start), String(x.confirmedBookings) + (x.approvalNeeded ? ' (Executive Officer decides)' : ''),
    x.substitution ? e(x.substitution.status.replace('_', ' ')) + ' · ' + e(nameOf(names, x.substitution.replacement)) : form('/v1/rituals/substitution', 'substitution-propose', hidden('requestKey', key('sb')) + hidden('occurrence', x.id) + hidden('leave', a.leave.id) + select('replacement', 'Replacement', priests.filter(p => p[0] !== a.leave.personId)) + reasonField(), 'Ask for this priest')]);
  return section('Rituals affected by ' + a.leave.number, table({ caption: 'Affected rituals', head: ['Ritual', 'Seva', 'When', 'Confirmed bookings', 'Replacement'], attrs: 'data-affected', rows, empty: 'No scheduled ritual of this priest falls in the leave days.' }));
}

export function ritualDayPanel(x: { overview: Overview; waiting: Parameters<typeof waiting>[0]; leaves: Awaited<ReturnType<HospitalityServices['ritualLeave']['list']>>; affected?: Awaited<ReturnType<HospitalityServices['ritualLeave']['affected']>>; names: RitualPeople }): Panel {
  const { overview: o, names } = x;
  const upcoming = o.occurrences.filter(r => r.status === 'scheduled').slice(0, 40);
  const mine = !o.full;
  const rows = upcoming.map(r => [`<a data-opens-drawer href="${e(ritualDayOccurrenceUrl(r.id))}">${e(r.number)}</a>`, e(r.itemName), e(dayLabel(r.day, o.today)) + ' ' + e(r.start), stageChip(r.stage ?? 'scheduled'),
    r.priestId ? e(nameOf(names, r.priestId)) : chip('no priest', 'warn'), r.slotId ? chip('bookings open', 'ok') : chip('counter only')]);
  const priests = o.priests.map(p => [p.personId, nameOf(names, p.personId)] as [string, string]);
  const body = (mine ? '' : waiting(x.waiting, names)) +
    section(mine ? 'My rituals' : 'Rituals in the next two weeks', table({ caption: 'Rituals', head: ['Ritual', 'Seva', 'When', 'Stage', 'Priest', 'Bookings'], attrs: 'data-day-rituals', rows, empty: mine ? 'No ritual is assigned to you in the next two weeks.' : 'No scheduled ritual in the next two weeks.' })) +
    (mine ? '' : leaveSection(x.leaves, o, names) + (x.affected ? affectedSection(x.affected, names, priests) : ''));
  return drawer({ id: 'page-title', title: mine ? 'My rituals today' : 'Ritual day', subtitle: `${o.temple.name} · ${o.today} (IST)`, close: '/temple/rituals', back: '/temple/rituals', backLabel: 'Ritual calendar', body });
}

type Occ = { occurrence: Awaited<ReturnType<HospitalityServices['rituals']['occurrence']>>; bookings: Awaited<ReturnType<HospitalityServices['ritualLifecycle']['bookingsOfOccurrence']>>;
  prasada: Awaited<ReturnType<HospitalityServices['ritualPrasada']['ofOccurrence']>> | null; concessions: Awaited<ReturnType<HospitalityServices['ritualConcessions']['list']>> | null; names: RitualPeople };
export function occurrenceDrawer(x: Occ): Panel {
  const o = x.occurrence.occurrence, b = x.bookings, names = x.names, can = (x.occurrence as { can?: { cancel?: boolean } }).can?.cancel ?? false;
  const stage = b.occurrence.stage;
  const stages: [string, string][] = [['preparation_required', 'Preparation needed'], ['ready', 'Ready'], ['in_progress', 'Start (in progress)'], ['exception', 'Raise an exception']];
  const stageForm = o.status === 'scheduled' && stage !== 'exception' ? form('/v1/rituals/stage', 'stage-change', hidden('requestKey', key('stg')) + hidden('occurrence', o.id) + select('to', 'Move to', stages) + textarea('note', 'Note (needed for preparation or an exception)', 'maxlength="250"'), 'Change stage') : '';
  const resolveExc = stage === 'exception' && can ? form('/v1/rituals/exception/resolve', 'ritual-exception-resolve', hidden('requestKey', key('exc')) + hidden('occurrence', o.id) + reasonField('note', 'What was done'), 'Resolve the exception') : '';
  const openForm = can && !b.occurrence.slotId && o.status === 'scheduled' ? form('/v1/rituals/bookings/open', 'bookings-open', hidden('requestKey', key('opn')) + hidden('occurrence', o.id) + input('capacity', 'Places (blank = no limit)', 'type="number" min="1" max="10000"') + input('cutoffMinutes', 'Stop online booking this many minutes before the start (blank = at the start)', 'type="number" min="0" max="20160"'), 'Open bookings') : '';
  const me = (x.occurrence as { personId?: string }).personId, isEo = !!me && (names.roles['executive-officer'] ?? []).some(q => q.personId === me);
  const prasadaBy = new Map((x.prasada?.entitlements ?? []).map(p => [p.id, p]));
  const rows = b.bookings.map(r => {
    const p = prasadaBy.get(r.bookingId);
    const record = !(r.outcome !== 'unresolved') && o.status === 'scheduled' && stage === 'in_progress' ? form('/v1/rituals/outcomes', 'outcome-record', hidden('requestKey', key('out')) + hidden('occurrence', o.id) + hidden('booking', r.bookingId) +
      select('outcome', 'What happened', Object.entries(outcomeLabel).filter(([k]) => k !== 'unresolved' && (k !== 'fulfilled_proxy' || r.onBehalfAllowed)) as [string, string][]) + textarea('note', 'Note (needed if absent or not performed)', 'maxlength="250"'), 'Record') : '';
    const resolve = r.outcome === 'unresolved' && stage === 'exception' && can ? form('/v1/rituals/bookings/resolve', 'booking-resolve', hidden('requestKey', key('rsv')) + hidden('occurrence', o.id) + hidden('booking', r.bookingId) +
      select('resolution', 'Settle by', [['refund', 'Full refund'], ['alternative', 'Another day the devotee agreed to']]) + input('alternative', 'Alternative ritual number (id)', 'maxlength="64"') + select('how', 'How the devotee agreed', [['phone', 'Phone'], ['in_person', 'In person'], ['message', 'Message']], undefined, true) + textarea('agreement', 'What was agreed', 'maxlength="250"') + reasonField(), 'Settle this booking') : '';
    const prasada = p ? `${e(p.number)} · ${chip(p.displayState.replace('_', ' '), p.displayState === 'available' ? 'ok' : p.displayState === 'cancelled' ? 'danger' : 'neutral')}` + (p.displayState === 'pending' && can ? form('/v1/rituals/prasada/release', 'prasada-release', hidden('requestKey', key('rl')) + hidden('booking', r.bookingId), 'Release', true) : '') +
        (p.displayState === 'pending' && isEo ? form('/v1/rituals/prasada/release', 'prasada-release-early', hidden('requestKey', key('re')) + hidden('booking', r.bookingId) + hidden('basis', 'exception') + reasonField('reason', 'Reason for releasing before the ritual is recorded (Executive Officer)'), 'Release early', true) : '') : (can && o.status === 'scheduled' ? '—' : '—');
    return [e(r.receiptNumber ?? r.bookingId.slice(0, 8)), String(r.quantity), r.outcome === 'unresolved' ? chip('not recorded', 'warn') : chip(outcomeLabel[r.outcome] ?? r.outcome, r.outcome.startsWith('fulfilled') ? 'ok' : 'neutral'), prasada, record + resolve];
  });
  const concessions = x.concessions ? section('Complimentary and sponsored places', table({ caption: 'Places set aside', head: ['Reference', 'Kind', 'Places', 'State', ''], attrs: 'data-concessions',
    rows: x.concessions.concessions.map(c => [e(c.number), (c.kind === 'sponsored' ? 'Sponsored' : 'Complimentary') + ' · for ' + e(c.beneficiary) + (c.sponsor ? ' · receipt ' + e(c.sponsor.receiptNumber) : ''), String(c.quantity), e(c.status.replace('_', ' ')), c.status === 'approved' || c.status === 'awaiting_approval' ? form('/v1/rituals/concession/cancel', 'concession-cancel', hidden('requestKey', key('cx')) + hidden('concession', c.id) + reasonField(), 'Cancel', true) : '']),
    empty: 'None for this ritual.' }) + (can && o.status === 'scheduled' ? form('/v1/rituals/concession', 'concession-propose', hidden('requestKey', key('cn')) + hidden('occurrence', o.id) + select('kind', 'Kind', [['complimentary', 'Complimentary (Executive Officer authorises)'], ['sponsored', 'Sponsored by a donation']]) +
      input('quantity', 'Places', 'type="number" min="1" max="10" required') + input('beneficiary', 'Beneficiary (private to the temple)', 'required minlength="3" maxlength="80"') + input('receipt', 'Donation receipt number (sponsored only)', 'maxlength="64"') + reasonField(), 'Ask for places') : '')) : '';
  const grant = can && x.prasada && b.bookings.length ? section('Prasada with a seva booking', form('/v1/rituals/prasada/grant', 'prasada-grant', hidden('requestKey', key('gr')) + hidden('occurrence', o.id) + select('booking', 'Booking', b.bookings.filter(r => !prasadaBy.has(r.bookingId)).map(r => [r.bookingId, (r.receiptNumber ?? r.bookingId.slice(0, 8)) + ' · ' + r.quantity + ' place(s)'])) +
    input('offering', 'Seva-linked prasada item (id)', 'required maxlength="64"') + input('quantity', 'Quantity', 'type="number" min="1" max="50" required') + '<p class="consequence">Released after the ritual is performed for the booking. Included in the seva price: no extra income.</p>', 'Grant prasada')) : '';
  const materialsLink = `<p><a data-materials-link href="${e(ritualMaterialsUrl(o.id))}">Materials for this ritual</a></p>`;
  const body = materialsLink + `<p data-stage="${e(stage)}">${stageChip(stage)} ${o.priestId ? e(nameOf(names, o.priestId)) : chip('no priest', 'warn')}${b.occurrence.slotId ? ' · ' + b.summary.confirmed + ' place(s) booked' : ' · counter only'}</p>` + stageForm + resolveExc + openForm +
    section('Bookings', table({ caption: 'Bookings', head: ['Booking', 'Places', 'What happened', 'Prasada', ''], numeric: [1], attrs: 'data-bookings', rows, empty: 'No booking is attached to this ritual.' }) +
      (b.movedIn.length ? `<p data-moved-in>${b.movedIn.length} booking(s) moved here by the devotee's agreement.</p>` : '')) + grant + concessions;
  return drawer({ id: 'page-title', title: o.number + ' · ' + o.itemName, subtitle: o.day + ' ' + o.start + '–' + o.end + ' IST', close: ritualDayUrl, back: ritualDayUrl, backLabel: 'Ritual day', body });
}

export async function ritualDayPage(h: HospitalityServices, session: string, [b]: (string | undefined)[], query: URLSearchParams, people: RitualPeople = noPeople): Promise<{ main: Panel; drawer?: Panel } | null> {
  const overview = await h.rituals.overview(session, { days: '14' });
  const lead = overview.can.schedule;
  const [series, leaves, concessions] = lead || overview.full ? await Promise.all([h.ritualLifecycle.pendingSeries(session).catch(() => ({ series: [], awaiting: 0, canDecide: false })), h.ritualLeave.list(session).catch(() => ({ leaves: [], substitutions: [], awaitingApproval: 0, can: { record: false, decide: false } })), h.ritualConcessions.list(session).catch(() => ({ concessions: [], awaitingApproval: 0, totals: { complimentary: { places: 0, valueMinor: 0 }, sponsored: { places: 0, valueMinor: 0 }, incomeMinor: 0 }, canDecide: false }))])
    : [{ series: [], awaiting: 0, canDecide: false }, { leaves: [], substitutions: [], awaitingApproval: 0, can: { record: false, decide: false } }, { concessions: [], awaitingApproval: 0, totals: { complimentary: { places: 0, valueMinor: 0 }, sponsored: { places: 0, valueMinor: 0 }, incomeMinor: 0 }, canDecide: false }];
  const leaveId = query.get('leave');
  const affected = leaveId && lead ? await h.ritualLeave.affected(session, leaveId).catch(() => undefined) : undefined;
  const main = ritualDayPanel({ overview, waiting: { series: series as never, leave: leaves as never, concessions: concessions as never }, leaves: leaves as never, ...(affected ? { affected: affected as never } : {}), names: people });
  if (!b) return { main };
  const occurrence = await h.rituals.occurrence(session, b);
  const bookings = await h.ritualLifecycle.bookingsOfOccurrence(session, b);
  const prasada = await h.ritualPrasada.ofOccurrence(session, b).catch(() => null);
  const cons = lead ? await h.ritualConcessions.list(session, b).catch(() => null) : null;
  return { main, drawer: occurrenceDrawer({ occurrence, bookings, prasada, concessions: cons, names: people }) };
}
export { stateOf };
