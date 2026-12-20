import { ministryCascade } from './ministry-line.ts';
import { districtName } from './district-name.ts';
import { templeIdentifier } from './temple-profile.ts';
// Module 13 screens (Festival Control). Temple: the festival board, the festival page (plan, zone board, shifts, counts and queue actions, incidents,
// notices, sanitation requests, departures, after-action review, audit trail) with right drawers for every action: a new plan, plan sections, the
// lifecycle (submit, approve or return, go live, close, cancel), shifts and assignments, counts and queue actions, incidents, notices, sanitation
// requests, counters, processions, shuttle departures, the review and the notification inbox. Ministry: read-only oversight per temple in scope, module
// enablement (two Ministry people) and the FE-1 … FE-13 rules (propose, review, record the department's decision). The services authorize every read
// and action; these pages only decide what to show.
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { Festival, FestivalIncident, FestivalShift } from './hospitality-store.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import type { PilotRules } from './pilot-rules.ts';
import type { RuleSource } from './rituals-policy.ts';
import { channelLabels, counterKindLabels, festivalDefaults, festivalRules, incidentCategoryLabels, languageLabels, notifyEventLabels, queueActionLabels, severityLabels, staffKindLabels, zoneKindLabels } from './festival-policy.ts';
import type { FestivalSettings } from './festival-policy.ts';
import { approvedCard, closedCard, datesLabel, emptyDirectory, liveSummaryCard, myShiftCard, needsYouNowCard, pendingCard, planReadyCard } from './festival-ux.ts';
import type { Directory } from './festival-ux.ts';
import { roleLabel } from './module-milestones.ts';
import { festivalPageWork, festivalWork, festivalsToday } from './festival-board.ts';
import { pageBody, stripDrawerLinks } from './rituals-board.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel; panel?: Panel; scripts?: string[] } | null;
type H = Pick<HospitalityServices, 'festival' | 'festivalOps' | 'festivalReview' | 'festivalExtensions' | 'festivalPlanning'>;
type Overview = Awaited<ReturnType<H['festival']['overview']>>;
type Choices = Awaited<ReturnType<H['festival']['choices']>>;
type Detail = Awaited<ReturnType<H['festivalOps']['detail']>>;
type Inbox = Awaited<ReturnType<H['festivalOps']['notifications']>>;
type ReviewView = Awaited<ReturnType<H['festivalReview']['review']>>;
type MinistryView = Awaited<ReturnType<H['festivalOps']['ministryView']>>;
type MinistryTemple = Awaited<ReturnType<H['festivalOps']['ministryTemple']>>;
type RulesView = Awaited<ReturnType<PilotRules['overview']>>;

export const festivalsUrl = '/temple/festivals';
export const newFestivalUrl = festivalsUrl + '/new';
export const festivalInboxUrl = festivalsUrl + '/notifications';
export const festivalUrl = (id: string) => festivalsUrl + '/' + encodeURIComponent(id);
export const festivalPanelUrl = (id: string, panel: string, query?: Record<string, string>) => festivalUrl(id) + '/' + panel + (query ? '?' + new URLSearchParams(query).toString() : '');
export const ministryFestivalsUrl = '/ministry/festivals';
export const ministryFestivalTempleUrl = (id: string) => ministryFestivalsUrl + '/temples/' + encodeURIComponent(id);
export const ministryFestivalRulesUrl = ministryFestivalsUrl + '/rules';
export const ministryFestivalRuleUrl = (id: string, jurisdiction?: string) => ministryFestivalRulesUrl + '/' + encodeURIComponent(id) + (jurisdiction ? '?jurisdiction=' + encodeURIComponent(jurisdiction) : '');

const label = (pairs: [string, string][], v: string) => pairs.find(([x]) => x === v)?.[1] ?? v;
const statusLabels: Record<string, string> = { draft: 'Draft', pending: 'Awaiting approval', approved: 'Approved', live: 'Live', closed: 'Closed', cancelled: 'Cancelled' };
const statusChip = (s: string) => chip(statusLabels[s] ?? s, s === 'live' ? 'danger' : s === 'approved' || s === 'closed' ? 'ok' : s === 'cancelled' ? 'neutral' : 'warn');
const levelChip = (l: string, stale = false) => stale ? chip('No recent count', 'neutral') : chip(l === 'red' ? 'Red' : l === 'amber' ? 'Amber' : 'Normal', l === 'red' ? 'danger' : l === 'amber' ? 'warn' : 'ok');
const severityChip = (s: string) => chip(s, s === 'critical' ? 'danger' : s === 'high' ? 'warn' : 'neutral');
const ruleChip = (s?: RuleSource) => !s || s.state === 'demo-default' ? chip('Demo default (not approved)', 'warn')
  : s.state === 'approved-synthetic-fixture' ? chip(`Approved synthetic fixture v${s.version} (local only)`, 'neutral') : chip(`Approved v${s.version} · ${s.orderReference ?? ''}`, 'ok');
function rulesNote(rules: Record<string, RuleSource>, productionReady: boolean) {
  return `<details class="note" data-festival-pending><summary>Rules in effect (FE-1 to FE-13): ${productionReady ? 'all decided by the department' : 'not all decided by the department; production use is blocked'}</summary><ul>${
    festivalRules.map(r => `<li data-rule-state="${e(r.id)}:${e(rules[r.id]?.state ?? 'demo-default')}"><strong>${e(r.id)} ${e(r.title)}</strong> ${ruleChip(rules[r.id])}<br>${e(r.rule)}</li>`).join('')}</ul></details>`;
}
const textarea = (name: string, text: string, attrs = '', value = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs}>${e(value)}</textarea></label>`;
const checkbox = (name: string, text: string, on = false) => `<label class="inline"><input type="checkbox" name="${e(name)}" value="true"${on ? ' checked' : ''}> ${e(text)}</label>`;
const istTime = (iso: string) => new Date(Date.parse(iso) + 19_800_000).toISOString().slice(11, 16);
const days = (f: Pick<Festival, 'startDay' | 'endDay'>) => { const out: string[] = []; for (let d = f.startDay; d <= f.endDay && out.length < 40; d = new Date(Date.parse(d + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10)) out.push(d); return out; };
const dayOptions = (f: Pick<Festival, 'startDay' | 'endDay'>): [string, string][] => days(f).map(d => [d, d]);
function trail(events: Detail['events']) {
  if (!events) return '';
  return section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-festival-events',
    rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
      x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Temple: board
function festivalTable(v: Overview) {
  const rows = v.festivals.map(f => [`<a href="${e(festivalUrl(f.id))}" data-festival="${e(f.code)}">${e(f.name)}</a><br><small>${e(f.number)} · ${e(f.code)}${f.status === 'approved' || f.status === 'live' || f.status === 'closed' ? ` · <a href="/temple/festival-extensions/${e(encodeURIComponent(f.id))}">Messages, announcements and sales</a>` : ''}</small>`, `${e(f.startDay)} to ${e(f.endDay)}`,
    `<span data-festival-status="${e(f.code)}:${f.status}">${statusChip(f.status)}</span>`, `${f.zones.length} zone${f.zones.length === 1 ? '' : 's'} · ${f.processions.length} procession${f.processions.length === 1 ? '' : 's'} · ${f.counters.length} counter${f.counters.length === 1 ? '' : 's'}`,
    f.status === 'closed' ? `<span data-festival-review="${f.code}:${f.review?.status ?? 'not_started'}">${f.review ? e(f.review.status) : chip('Not started', 'warn')}</span>` : '—']);
  return table({ caption: 'Festival plans', head: ['Festival', 'Dates', 'Status', 'Plan', 'After-action review'], attrs: 'data-festival-list', rows, empty: 'No festival plans yet.' });
}
async function boardPage(h: H, session: string, v: Overview, templeName: string, dir: Directory) {
  const module = v.moduleState === 'active' ? '' : `<p class="note" data-festival-module="${e(v.moduleState)}">Festival control is <strong>${e(v.moduleState.replace('_', ' '))}</strong> for this temple: plans can be drafted but nothing can go live until the Ministry activates it.</p>`;
  const work = await festivalWork(h, session, v, dir);
  return drawer({ id: 'page-title', title: v.mode === 'temple' ? 'Festival control today' : 'My festival shifts', subtitle: `${templeName} · today ${v.today} · Asia/Kolkata (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: festivalsToday(v, work, dir, festivalTable(v), module, rulesNote(v.sources, v.productionReady)) });
}
function newFestivalDrawer(v: Overview, entries: { source: string; ref: string; day: string; label: string }[]) {
  const s = v.settings;
  const body = !v.can.configure ? '<p>Festival plans are drafted by the executive officer.</p>' : form('/v1/festival/plans', 'festival-create', hidden('requestKey', key('fes')) +
    input('code', 'Festival code (letters, digits, dashes)', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24"') + input('name', 'Name', 'required minlength="3" maxlength="100"') +
    input('startDay', 'First day', 'required type="date"') + input('endDay', `Last day (up to ${s.maxFestivalDays} days)`, 'required type="date"') +
    (entries.length ? hidden('utsavaSource', '') + hidden('utsavaEntry', '') +
      '<label>Approved calendar entry (optional)<select data-calendar-entry><option value="">No calendar link</option>' +
      entries.map((x,i) => `<option value="${i}" data-source="${e(x.source)}" data-ref="${e(x.ref)}" data-day="${e(x.day)}">${e(x.label)}</option>`).join('') +
      '</select></label><p data-choice-help role="status"></p>' : '<p>No approved calendar entries are available. You can create the plan without a calendar link.</p>') +
    input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
    `<p class="consequence">The plan starts as a draft. Add its sections, then submit it${s.planApproval ? '; a different person with policy approval power approves it' : ' (FE-1: no independent approval required)'}. ${e('Submit at least ' + s.minLeadDays + ' day(s) before the first day.')}</p>`, 'Create plan');
  return drawer({ id: 'festival-new-title', title: 'New festival plan', subtitle: 'Temple-unique code', close: festivalsUrl, body });
}
function inboxDrawer(v: Inbox) {
  const rows = v.notifications.map(n => [`<span data-festival-notification="${e(n.kind)}${n.readAt ? ':read' : ':unread'}">${e(label(notifyEventLabels, n.kind))}</span><br><small>${e(ist(n.createdAt))}</small>`, `<strong>${e(n.title)}</strong><br>${e(n.body)}`,
    n.readAt ? chip('Read', 'neutral') : form('/v1/festival/notifications/read', 'festival-notification-read', hidden('notification', n.id), 'Mark read', true)]);
  const log = v.log ? section('Delivery log (all recipients)', table({ caption: 'Notification delivery', head: ['Event', 'Recipient', 'Channel', 'Status', 'Attempts'], attrs: 'data-festival-delivery-log',
    rows: v.log.map(n => [e(n.kind) + (n.subjectNumber ? '<br><small>' + e(n.subjectNumber) + '</small>' : ''), e(n.recipient), e(label(channelLabels, n.channel)), e(n.status) + (n.lastError ? '<br><small>' + e(n.lastError) + '</small>' : ''), String(n.attempts)]), empty: 'Nothing sent.' })) : '';
  return drawer({ id: 'festival-inbox-title', title: 'Festival notifications', subtitle: v.personId, close: festivalsUrl,
    body: table({ caption: 'Your notifications', head: ['Event', 'Message', ''], attrs: 'data-festival-inbox-list', rows, empty: 'No notifications.' }) + log });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Temple: the festival page
// The page's tools, plainest first. Only the tools that can do something in the plan's present state show; every drawer stays reachable by its URL.
const lifecycleButtons = (d: Detail): { head: string; rest: string } => {
  const f = d.festival, id = f.id, st = f.status;
  const b = (panel: string, text: string, attr: string) => `<a class="button btn-secondary" data-opens-drawer href="${e(festivalPanelUrl(id, panel))}" ${attr}>${e(text)}</a> `;
  if (d.mode !== 'temple') return { head: b('shifts', 'All my shifts', 'data-festival-shifts'), rest: '' }; // check in, count and report sit on the shift card
  const steps = st === 'draft' ? 'Send or cancel' : st === 'pending' ? 'Decide or cancel' : st === 'approved' ? 'Go live or cancel' : st === 'live' ? 'Close or cancel' : 'Status';
  const t: Record<string, string> = {
    plan: d.can.configure || st !== 'closed' ? b('plan', st === 'draft' ? 'Edit the plan' : 'The plan', 'data-festival-plan') : '', lifecycle: b('lifecycle', steps, 'data-festival-lifecycle'),
    shifts: st === 'approved' || st === 'live' || st === 'closed' ? b('shifts', 'Shifts', 'data-festival-shifts') : '', crowd: st === 'live' ? b('crowd', 'Crowd and queues', 'data-festival-crowd') : '',
    incidents: st === 'live' || st === 'closed' ? b('incidents', 'Incidents', 'data-festival-incidents') : '',
    notices: st !== 'draft' && st !== 'pending' && st !== 'cancelled' ? b('notices', 'Notices', 'data-festival-notices') : '', sanitation: st !== 'draft' && st !== 'pending' && st !== 'cancelled' ? b('sanitation', 'Cleaning requests', 'data-festival-sanitation') : '',
    departures: f.shuttles.length && (st === 'live' || st === 'closed') ? b('departures', 'Shuttles', 'data-festival-departures') : '',
    operations: (f.counters.length || f.processions.length) && (st === 'live' || st === 'closed') ? b('operations', 'Counters and processions', 'data-festival-operations') : '',
    review: st === 'closed' ? b('review', 'After-action review', 'data-festival-review') : '' };
  // At most three in the header, by what the plan's state calls for; the rest sit under "More details".
  const first = st === 'live' ? ['crowd', 'incidents', 'shifts'] : st === 'approved' ? ['shifts', 'plan', 'lifecycle'] : st === 'closed' ? ['review', 'plan'] : ['plan', 'lifecycle'];
  return { head: first.map(k => t[k]).join(''), rest: Object.keys(t).filter(k => !first.includes(k)).map(k => t[k]).join('') };
};
// The one job the viewer has on this festival now (src/festival-ux.ts).
function roleCard(d: Detail, dir: Directory, review: { status: string } | null) {
  const f = d.festival;
  const onShift = d.shifts.some(s => s.status !== 'cancelled' && s.assignees.some(a => a.personId === d.personId));
  if (d.mode !== 'temple') return myShiftCard(d, dir);
  if (f.status === 'draft') return planReadyCard(d, dir);
  if (f.status === 'pending') return pendingCard(d, dir);
  if (f.status === 'approved') return approvedCard(d, dir);
  if (f.status === 'live') return d.can.control ? needsYouNowCard(d, dir) : onShift ? myShiftCard(d, dir) : liveSummaryCard(d, dir);
  if (f.status === 'closed') return closedCard(d, dir, review);
  return '';
}
const postLabel = (f: Festival, post: { kind: string; ref: string }) => post.kind === 'zone' ? f.zones.find(z => z.code === post.ref)?.name ?? post.ref : post.kind === 'counter' ? f.counters.find(c => c.code === post.ref)?.name ?? post.ref : post.kind === 'procession' ? f.processions.find(p => p.id === post.ref)?.name ?? 'Procession' : f.shuttles.find(x => x.code === post.ref)?.name ?? post.ref;
const who = (dir: Directory, id: string) => dir.byId.get(id)?.name ?? id;
const board = (d: Detail) => table({ caption: 'Zones', head: ['Zone', 'Kind', 'Capacity', 'Latest count', 'Level', 'Entry'], numeric: [2, 3], attrs: 'data-festival-board',
  rows: d.board.map(z => [`<span data-zone="${e(z.zone.code)}">${e(z.zone.code)}</span><br><small>${e(z.zone.name)}${z.zone.accessible ? ' · accessible' : ''}</small>`, e(label(zoneKindLabels, z.zone.kind)), String(z.zone.capacity),
    z.last ? `${z.last.count} (${z.last.percent}%)${z.last.waitMinutes !== undefined ? ' · wait ' + z.last.waitMinutes + ' min' : ''}<br><small>${e(ist(z.last.at))}</small>` : '—',
    `<span data-zone-level="${e(z.zone.code)}:${z.last ? z.last.level : 'none'}${z.stale ? ':stale' : ''}">${z.last ? levelChip(z.last.level, z.stale) : chip('No count', 'neutral')}</span>`,
    z.held ? `<span data-zone-held="${e(z.zone.code)}">${chip('Held', 'danger')}</span><br><small>${e(z.held.reason)}</small>` : 'Open']), empty: 'No zones in the plan yet.' });
const shiftRows = (list: FestivalShift[], me: string, dir: Directory, f: Festival) => list.map(s => [`${e(s.day)} ${e(s.start)}–${e(s.end)}`, e(postLabel(f, s.post)),
  e(label(staffKindLabels, s.staffKind)), `<span data-shift="${e(s.number)}:${s.assignees.length}/${s.headcount}${s.status === 'cancelled' ? ':cancelled' : ''}">${s.assignees.length} of ${s.headcount}</span>`,
  s.assignees.map(a => `${e(who(dir, a.personId))}${a.checkedInAt ? ' ' + chip(a.checkedOutAt ? 'Out' : a.late ? 'In (late)' : 'In', a.checkedOutAt ? 'neutral' : 'ok') : a.noShow ? ' ' + chip('No show', 'danger') : ''}`).join('<br>') || '<span class="muted">Nobody</span>',
  s.assignees.some(a => a.personId === me) ? `<a data-opens-drawer href="${e(festivalPanelUrl(s.festivalId, 'shifts', { shift: s.id }))}" data-my-shift="${e(s.number)}">Check in or out</a>` : '']);
function festivalPage(d: Detail, name: string, dir: Directory = emptyDirectory(), review: { status: string } | null = null, withCard = true, work = '') {
  const f = d.festival, full = d.mode === 'temple';
  const plan = full ? [
    section('Processions', table({ caption: 'Processions', head: ['Day', 'Procession', 'Time', 'Marshal', 'Status'], attrs: 'data-festival-processions', rows: f.processions.map(p => [e(p.day), `${e(p.name)}<br><small>${e(p.route.join(' → '))}</small>`, `${e(p.start)}–${e(p.end)}`, p.marshal ? e(who(dir, p.marshal)) : '—', `<span data-procession="${e(p.name)}:${p.status}">${e(p.status)}</span>`]), empty: 'None planned.' })),
    section('Gate and meal capacity', table({ caption: 'Gates', head: ['Day', 'Gate', 'Planned entries per hour'], numeric: [2], attrs: 'data-festival-gates', rows: f.gates.map(g => [e(g.day), e(g.zone), String(g.perHour)]), empty: 'No gate rates.' }) +
      table({ caption: 'Meals', head: ['Day', 'Offering', 'Planned'], numeric: [2], attrs: 'data-festival-meals', rows: f.meals.map(m => [e(m.day), e(m.offeringName), String(m.planned)]), empty: 'No meal plan.' })),
    section('Temporary counters', table({ caption: 'Counters', head: ['Code', 'Counter', 'Hours', 'Sessions'], attrs: 'data-festival-counters', rows: f.counters.map(c => [e(c.code), `${e(c.name)}<br><small>${e(label(counterKindLabels, c.kind))} · ${e(c.location)}</small>`, `${e(c.from)}–${e(c.to)}`, String(c.sessions.length)]), empty: 'None.' })),
    section('Shuttles and accessible routes', table({ caption: 'Shuttles', head: ['Code', 'Shuttle', 'Stops', 'Departures', 'Seats'], numeric: [4], attrs: 'data-festival-shuttles', rows: f.shuttles.map(s => [e(s.code), `${e(s.name)}${s.accessible ? ' ' + chip('Accessible', 'ok') : ''}`, e(s.stops.join(' → ')), e(s.departures.join(', ')), String(s.capacity)]), empty: 'None.' }) +
      table({ caption: 'Accessible routes', head: ['Code', 'Route', 'Step free', 'Wheelchairs', 'Assistance point'], numeric: [3], attrs: 'data-festival-routes', rows: f.routes.map(r => [e(r.code), `${e(r.name)}<br><small>${e(r.from)} → ${e(r.to)}</small>`, r.stepFree ? chip('Step free', 'ok') : chip('Not step free', 'warn'), String(r.wheelchairs), e(r.assistancePoint)]), empty: 'None.' })),
    section('Control-room contacts', table({ caption: 'Contacts', head: ['Desk', 'Name', 'Phone', 'Hours'], attrs: 'data-festival-contacts', rows: f.contacts.map(c => [e(c.desk), e(c.name), e(c.phone), e(c.hours)]), empty: 'None.' }))].join('') : '';
  const incidents = table({ caption: 'Incidents', head: ['Incident', 'Category', 'Severity', 'Status'], attrs: 'data-festival-incident-list', rows: d.incidents.map(i => [`<a data-opens-drawer href="${e(festivalPanelUrl(f.id, 'incidents', { incident: i.id }))}" data-incident="${e(i.number)}">${e(ist(i.reportedAt))}</a><br><small>reported by ${e(who(dir, i.reportedBy))}</small>`,
    e(label(incidentCategoryLabels, i.category)) + (i.zone ? ' · ' + e(f.zones.find(z => z.code === i.zone)?.name ?? i.zone) : ''), severityChip(i.severity), incidentChip(i)]), empty: 'No incidents.' });
  const decided = f.decision ? `<small>${e(f.decision.outcome === 'approved' ? 'Approved' : f.decision.outcome === 'returned' ? 'Sent back' : f.decision.outcome)} by ${e(who(dir, f.decision.by))} · ${e(ist(f.decision.at))}</small>` : '';
  // With a drawer open (a direct link to a panel) the page behind shows its details only, so the drawer is the one job on screen.
  const card = withCard ? roleCard(d, dir, review) : '';
  // Everything else stays one click away under "More details": the zone board, shifts, incidents, the plan's tables, the rules, extras, the audit trail and history.
  const tools = lifecycleButtons(d);
  const more = (tools.rest ? `<p class="fx-row fx-tools">${tools.rest}</p>` : '') + `<p data-festival-state="${e(f.code)}:${f.status}">${statusChip(f.status)} ${decided}</p>` + rulesNote(d.sources, d.productionReady) +
    `<p><a class="button btn-secondary" href="/temple/festival-extensions/${e(encodeURIComponent(f.id))}" data-festival-extensions>${full ? 'Devotee messages, announcements, sales, feeds, calendar, forecast and referrals' : 'Counter sales and devotee consent'}</a></p>` +
    section('Zones now', board(d)) + section(full ? 'Shifts' : 'Your shifts', table({ caption: 'Shifts', head: ['When', 'Post', 'Who', 'Filled', 'Assigned', ''], attrs: 'data-festival-shift-list', rows: shiftRows(d.shifts, d.personId, dir, f), empty: 'No shifts.' })) +
    section(full ? 'Incidents' : 'Problems you reported', incidents) + plan + trail(d.events) + `<h3>History</h3>${historyList(f.history)}`;
  return drawer({ id: 'page-title', title: f.name, subtitle: `${name} · ${datesLabel(f)} · ${statusLabels[f.status]}`, close: festivalsUrl, back: festivalsUrl, backLabel: 'Festival control', actions: stripDrawerLinks(tools.head),
    body: stripDrawerLinks(card + work + `<details class="path-more fx-more"${withCard && !card ? ' open' : ''}><summary>More details</summary><div class="path-more-body">${more}</div></details>`) });
}
function incidentChip(i: Pick<FestivalIncident, 'status' | 'escalation' | 'ack'>) {
  if (i.status === 'resolved') return chip('Resolved', 'ok');
  const esc = i.escalation?.level ? ' · escalated L' + i.escalation.level : '';
  return i.status === 'acknowledged' ? chip('Acknowledged' + esc, 'warn') : chip('Open: not acknowledged' + esc, 'danger');
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Temple: drawers of one festival
const close = (id: string) => festivalUrl(id);
function lifecycleDrawer(d: Detail) {
  const f = d.festival, v = String(f.version);
  const base = hidden('festival', f.id) + hidden('version', v);
  const submit = f.status === 'draft' && d.can.configure ? section('Submit for approval', form('/v1/festival/plans/submit', 'festival-submit', base, 'Submit plan') + '<p class="consequence">Readiness is checked first: zones, contacts, marshals, accessible route and lead time.</p>') : '';
  const decide = f.status === 'pending' ? section('Decision', d.can.approve ? form('/v1/festival/plans/decide', 'festival-decide', base + select('decision', 'Decision', [['approve', 'Approve'], ['return', 'Return for changes']]) + input('note', 'Note', 'required minlength="5" maxlength="300"')
    + '<p class="consequence">Your current authority instrument is recorded with the decision.</p>', 'Record decision')
    : d.can.approveHeld && f.submittedBy === d.personId ? '<p class="note" data-festival-self>You submitted this plan; a different approver decides.</p>' : '<p class="note">Awaiting an approver.</p>') : '';
  const live = f.status === 'approved' && d.can.control ? section('Go live', form('/v1/festival/plans/live', 'festival-live', base, 'Go live') + '<p class="consequence">Live readiness also checks meal plans against approved service slots, sanitation rounds per linked area and the accessible options.</p>') : '';
  const closeForm = f.status === 'live' && d.can.control ? section('Close the festival', form('/v1/festival/plans/close', 'festival-close', base + input('note', 'Closing note', 'required minlength="5" maxlength="300"') + checkbox('early', 'Close before the last day (value yes)', false).replace('value="true"', 'value="yes"') , 'Close festival') + '<p class="consequence">Open counter sessions close. The after-action review becomes due.</p>') : '';
  const cancel = ['draft', 'pending', 'approved', 'live'].includes(f.status) && d.can.configure ? section('Cancel the festival', form('/v1/festival/plans/cancel', 'festival-cancel', base + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Cancel festival', true)) : '';
  return drawer({ id: 'festival-lifecycle-title', title: 'Festival lifecycle', subtitle: `${f.number} · ${statusLabels[f.status]}`, close: close(f.id), body: `<p data-festival-state="${e(f.code)}:${f.status}">${statusChip(f.status)}</p>` + submit + decide + live + closeForm + cancel });
}

type Sec = { id: string; title: string; fields: (d: Detail, c: Choices, dir: Directory) => string; rows: (f: Festival) => { key: string; cells: string[] }[]; head: string[] };
const lineHint = 'one per line';
const planSections: Sec[] = [
  { id: 'zones', title: 'Zones', head: ['Code', 'Zone', 'Kind', 'Capacity', 'Sanitation area'], rows: f => f.zones.map(z => ({ key: z.code, cells: [e(z.code), e(z.name), e(label(zoneKindLabels, z.kind)), String(z.capacity), e(z.areaCode ?? '—')] })),
    fields: (_d, c) => input('code', 'Zone code', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24"') + input('name', 'Name', 'required minlength="3" maxlength="80"') + select('kind', 'Kind', zoneKindLabels) +
      input('capacity', 'Capacity (people at once)', 'required inputmode="numeric" pattern="\\d{2,6}"') + `<label>Linked sanitation area <select name="areaCode"><option value="">None</option>${c.areas.map(a => `<option value="${e(a.code)}">${e(a.code)} ${e(a.name)}</option>`).join('')}</select></label>` + checkbox('accessible', 'Accessible zone') },
  { id: 'processions', title: 'Processions', head: ['Day', 'Procession', 'Time', 'Marshal'], rows: f => f.processions.map(p => ({ key: p.id, cells: [e(p.day), e(p.name), `${e(p.start)}–${e(p.end)}`, p.marshal ? 'Assigned' : '—'] })),
    fields: (d, c, dir) => select('day', 'Day', dayOptions(d.festival)) + input('name', 'Name', 'required minlength="3" maxlength="80"') + input('start', 'Start (HH:MM)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d"') + input('end', 'End (HH:MM)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d"') +
      textarea('route', `Route waypoints, ${lineHint} (at least 2)`, 'data-rows="route" required rows="4"') + textarea('diversion', `Accessible diversion waypoints, ${lineHint}`, 'data-rows="diversion" rows="3"') +
      `<label>Marshal <select name="marshal"><option value="">None</option>${[...new Set(c.staff.map(x => x.personId))].map(p => `<option value="${e(p)}">${e(who(dir, p))}</option>`).join('')}</select></label>` +
      `<label>Calendar occurrence (optional) <select name="occurrence"><option value="">None</option>${c.occurrences.map(o => `<option value="${e(o.number)}">${e(o.number)} ${e(o.itemName)} ${e(o.day)}</option>`).join('')}</select></label>` },
  { id: 'gates', title: 'Gate capacity', head: ['Day', 'Gate zone', 'Entries per hour'], rows: f => f.gates.map(g => ({ key: g.zone + '|' + g.day, cells: [e(g.day), e(g.zone), String(g.perHour)] })),
    fields: d => select('day', 'Day', dayOptions(d.festival)) + select('zone', 'Gate zone', d.festival.zones.filter(z => z.kind === 'gate').map(z => [z.code, `${z.code} ${z.name}`] as [string, string])) + input('perHour', `Planned entries per hour (up to ${Math.floor(d.settings.maxGatePerHour * (100 - d.settings.headroomPercent) / 100)})`, 'required inputmode="numeric" pattern="\\d{1,6}"') },
  { id: 'meals', title: 'Meal capacity', head: ['Day', 'Offering', 'Planned'], rows: f => f.meals.map(m => ({ key: m.offeringId + '|' + m.day, cells: [e(m.day), e(m.offeringName), String(m.planned)] })),
    fields: (d, c) => select('day', 'Day', dayOptions(d.festival)) + select('offering', 'Offering (Food and prasada)', c.offerings.map(o => [o.id, o.name] as [string, string])) + input('planned', 'Planned meals', 'required inputmode="numeric" pattern="\\d{1,7}"') },
  { id: 'counters', title: 'Temporary counters', head: ['Code', 'Counter', 'Hours'], rows: f => f.counters.map(c => ({ key: c.code, cells: [e(c.code), `${e(c.name)} (${e(label(counterKindLabels, c.kind))})`, `${e(c.from)}–${e(c.to)}`] })),
    fields: d => input('code', 'Counter code', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24"') + input('name', 'Name', 'required minlength="3" maxlength="80"') + select('kind', 'Kind', counterKindLabels.filter(([k]) => d.settings.counterKinds.includes(k))) +
      input('location', 'Location', 'required minlength="3" maxlength="120"') + input('from', 'Opens (HH:MM)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d"') + input('to', 'Closes (HH:MM)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d"') + input('station', 'Station (Ticketing and counters, optional)', 'maxlength="40"') },
  { id: 'shuttles', title: 'Shuttles', head: ['Code', 'Shuttle', 'Departures'], rows: f => f.shuttles.map(s => ({ key: s.code, cells: [e(s.code), `${e(s.name)}${s.accessible ? ' (accessible)' : ''}`, e(s.departures.join(', '))] })),
    fields: () => input('code', 'Shuttle code', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24"') + input('name', 'Name', 'required minlength="3" maxlength="80"') + textarea('stops', `Stops in order, ${lineHint}`, 'data-rows="stops" required rows="3"') +
      textarea('departures', `Departure times each day (HH:MM), ${lineHint}`, 'data-rows="departures" required rows="3"') + input('capacity', 'Seats per departure', 'required inputmode="numeric" pattern="\\d{1,3}"') + checkbox('accessible', 'Accessible vehicle (ramp or lift)') },
  { id: 'routes', title: 'Accessible routes', head: ['Code', 'Route', 'Step free', 'Assistance point'], rows: f => f.routes.map(r => ({ key: r.code, cells: [e(r.code), `${e(r.name)}: ${e(r.from)} → ${e(r.to)}`, r.stepFree ? 'Yes' : 'No', e(r.assistancePoint)] })),
    fields: () => input('code', 'Route code', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24"') + input('name', 'Name', 'required minlength="3" maxlength="80"') + input('from', 'From', 'required minlength="2" maxlength="80"') + input('to', 'To', 'required minlength="2" maxlength="80"') +
      input('assistancePoint', 'Assistance point', 'required minlength="3" maxlength="100"') + input('wheelchairs', 'Wheelchairs available', 'inputmode="numeric" pattern="\\d{1,3}" value="0"') + checkbox('stepFree', 'Step free all the way') },
  { id: 'contacts', title: 'Control-room contacts', head: ['Desk', 'Name', 'Phone', 'Hours'], rows: f => f.contacts.map(c => ({ key: c.desk.toLowerCase() + '|' + c.name.toLowerCase(), cells: [e(c.desk), e(c.name), e(c.phone), e(c.hours)] })),
    fields: () => input('desk', 'Desk', 'required minlength="3" maxlength="60"') + input('name', 'Name', 'required minlength="3" maxlength="80"') + input('phone', 'Phone (10 digits)', 'required pattern="[6-9]\\d{9}" inputmode="numeric"') + input('hours', 'Hours', 'required minlength="3" maxlength="60"') }];
async function planDrawer(d: Detail, c: Choices, sectionId: string, dir: Directory = emptyDirectory()) {
  const f = d.festival;
  const chosen = planSections.find(x => x.id === sectionId) ?? planSections[0];
  const tabs = `<p class="calendar-nav">${planSections.map(x => x.id === chosen.id ? `<strong data-plan-current="${e(x.id)}">${e(x.title)}</strong>` : `<a data-opens-drawer href="${e(festivalPanelUrl(f.id, 'plan', { section: x.id }))}" data-plan-section="${e(x.id)}">${e(x.title)}</a>`).join(' · ')}</p>`;
  const editable = (f.status === 'draft' || f.status === 'approved' || f.status === 'pending' || (f.status === 'live' && chosen.id === 'contacts')) && (d.can.configure || (chosen.id === 'contacts' && d.can.control));
  const items = chosen.rows(f);
  const list = table({ caption: chosen.title, head: [...chosen.head, ...(editable ? [''] : [])], attrs: `data-plan-items="${chosen.id}"`, rows: items.map(r => [...r.cells, ...(editable ? [form('/v1/festival/plans/amend', 'festival-remove', hidden('festival', f.id) + hidden('section', chosen.id) + hidden('action', 'remove') + hidden('key', r.key) + hidden('version', String(f.version)), 'Remove', true)] : [])]), empty: 'Nothing added yet.' });
  const add = editable ? section('Add or replace an item', form('/v1/festival/plans/amend', 'festival-' + chosen.id, hidden('festival', f.id) + hidden('section', chosen.id) + hidden('version', String(f.version)) + chosen.fields(d, c, dir) +
    (f.status === 'approved' && chosen.id !== 'contacts' ? '<p class="consequence">An approved plan goes back to draft when it changes and needs approval again (FE-1).</p>' : ''), 'Save item')) : '<p class="note">This section cannot be changed in the plan\'s present state.</p>';
  return drawer({ id: 'festival-plan-title', title: 'Plan sections', subtitle: `${f.number} · ${statusLabels[f.status]} · version ${f.version}`, close: close(f.id), body: tabs + list + add });
}
function shiftsDrawer(d: Detail, c: Choices, shiftId: string | null, dir: Directory = emptyDirectory()) {
  const f = d.festival;
  const mine = d.shifts.filter(s => s.assignees.some(a => a.personId === d.personId));
  const create = d.can.control && (f.status === 'approved' || f.status === 'live') ? section('Create a shift', form('/v1/festival/shifts', 'festival-shift-create', hidden('festival', f.id) + hidden('requestKey', key('shf')) + select('day', 'Day', dayOptions(f)) +
    input('start', 'Start (HH:MM)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d"') + input('end', 'End (HH:MM)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d"') +
    select('postKind', 'Post', [['zone', 'Zone'], ['counter', 'Counter'], ['procession', 'Procession'], ['shuttle', 'Shuttle']]) +
    `<label>Post reference <select name="postRef" required>${[...f.zones.map(z => ['zone', z.code]), ...f.counters.map(x => ['counter', x.code]), ...f.processions.map(x => ['procession', x.id + '|' + x.name]), ...f.shuttles.map(x => ['shuttle', x.code])]
      .map(([k, v]) => `<option value="${e(v.split('|')[0])}">${e(k)} ${e(v.split('|').pop()!)}</option>`).join('')}</select></label>` +
    select('staffKind', 'Who may be assigned', staffKindLabels) + input('headcount', 'People needed', 'required inputmode="numeric" pattern="\\d{1,3}"') +
    '<p class="consequence">A person cannot hold overlapping or too-close shifts at this or any other temple (FE-5).</p>', 'Create shift')) : '';
  const people = [...new Map(c.staff.map(x => [x.personId + '|' + x.assignmentId, `${who(dir, x.personId)} · ${roleLabel(x.role)}`])).entries()] as [string, string][];
  const rows = (shiftId ? d.shifts.filter(s => s.id === shiftId) : d.shifts).map(s => [`${e(s.day)} ${e(s.start)}–${e(s.end)}<br><small>${e(postLabel(f, s.post))}</small>`, `${s.assignees.length} of ${s.headcount}`,
    s.assignees.map(a => `${e(who(dir, a.personId))} ${a.checkedInAt ? chip(a.checkedOutAt ? 'Out' : 'In', 'ok') : ''}` + (d.can.control && !a.checkedInAt && s.status === 'open' ? form('/v1/festival/shifts/unassign', 'festival-unassign', hidden('shift', s.id) + hidden('person', a.personId) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Remove', true) : '')).join('<br>') || '—',
    [d.can.control && s.status === 'open' && s.assignees.length < s.headcount && people.length ? form('/v1/festival/shifts/assign', 'festival-assign', hidden('shift', s.id) + select('person', 'Assign', people), 'Assign') : '',
      s.assignees.some(a => a.personId === d.personId && !a.checkedOutAt) ? form('/v1/festival/shifts/attend', 'festival-attend', hidden('shift', s.id) + select('direction', 'Record', [['in', 'Check in'], ['out', 'Check out']]), 'Record') : '',
      d.can.control && s.status === 'open' ? form('/v1/festival/shifts/cancel', 'festival-shift-cancel', hidden('shift', s.id) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Cancel shift', true) : ''].join('')]);
  void mine;
  return drawer({ id: 'festival-shifts-title', title: d.mode === 'temple' ? 'Shifts and assignments' : 'Your shifts', subtitle: f.number, close: close(f.id),
    body: table({ caption: 'Shifts', head: ['When', 'Filled', 'Assigned', 'Actions'], attrs: 'data-shifts-drawer', rows, empty: 'No shifts.' }) + create });
}
function crowdDrawer(d: Detail) {
  const f = d.festival, s = d.settings;
  const count = f.status === 'live' ? section('Record a count', form('/v1/festival/counts', 'festival-count', hidden('festival', f.id) + hidden('requestKey', key('cnt')) + select('zone', 'Zone', f.zones.map(z => [z.code, `${z.code} ${z.name}`] as [string, string])) +
    input('count', 'People counted now', 'required inputmode="numeric" pattern="\\d{1,7}"') + input('waitMinutes', 'Queue wait in minutes (optional)', 'inputmode="numeric" pattern="\\d{1,4}"') +
    `<p class="consequence">Amber at ${s.amberPercent}% and red at ${s.redPercent}% of capacity (or a wait of ${s.redWaitMinutes} minutes). Red notifies the control room. You must be checked in on a shift at the zone.</p>`, 'Record count')) : '<p class="note">Counts are recorded while the festival is live.</p>';
  const act = f.status === 'live' && d.can.control ? section('Queue action', form('/v1/festival/queue-actions', 'festival-queue-action', hidden('festival', f.id) + hidden('requestKey', key('qa')) + select('zone', 'Zone', f.zones.map(z => [z.code, `${z.code} ${z.name}`] as [string, string])) +
    select('action', 'Action', queueActionLabels.filter(([k]) => s.queueActions.includes(k))) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Record action')) : '';
  const history = d.mode === 'temple' ? section('Recent counts', table({ caption: 'Counts', head: ['When', 'Zone', 'Count', 'Level', 'By'], numeric: [2], attrs: 'data-festival-counts', rows: d.counts.map(c => [e(ist(c.at)), e(c.zone), `${c.count} (${c.percent}%)${c.overPlan ? ' ' + chip('Above gate plan', 'warn') : ''}`, levelChip(c.level), e(c.by)]), empty: 'No counts yet.' }) +
    table({ caption: 'Queue actions', head: ['When', 'Action', 'Zone', 'Reason', 'By'], attrs: 'data-festival-actions', rows: d.actions.map(a => [e(ist(a.at)), `<span data-queue-action="${e(a.action)}:${e(a.zone ?? '')}">${e(label(queueActionLabels, a.action))}</span>`, e(a.zone ?? '—'), e(a.reason), e(a.by)]), empty: 'None.' })) : '';
  return drawer({ id: 'festival-crowd-title', title: 'Crowd and queue', subtitle: f.number, close: close(f.id), body: section('Zone board', board(d)) + count + act + history });
}
function incidentsDrawer(d: Detail, incidentId: string | null, dir: Directory = emptyDirectory()) {
  const f = d.festival, s = d.settings;
  const chosen = incidentId ? d.incidents.find(i => i.id === incidentId) : null;
  const report = f.status === 'live' && d.can.report ? section('Report an incident', form('/v1/festival/incidents', 'festival-incident-report', hidden('festival', f.id) + hidden('requestKey', key('inc')) +
    select('category', 'Category', incidentCategoryLabels.filter(([k]) => s.incidentCategories.includes(k))) + select('severity', 'Severity', severityLabels) +
    `<label>Zone <select name="zone"><option value="">Not at a zone</option>${f.zones.map(z => `<option value="${e(z.code)}">${e(z.code)} ${e(z.name)}</option>`).join('')}</select></label>` + textarea('description', 'What happened (no names or contact details)', 'required minlength="10" maxlength="500" rows="4"') +
    `<p class="consequence">The control room is told at once. Acknowledgement is due in ${s.ackCriticalMinutes} (critical), ${s.ackHighMinutes} (high) or ${s.ackNormalMinutes} minutes; otherwise it escalates.</p>`, 'Report incident')) : '';
  const detail = chosen ? section(chosen.number, `<dl data-incident-detail="${e(chosen.number)}:${chosen.status}"><dt>Category</dt><dd>${e(label(incidentCategoryLabels, chosen.category))} · ${severityChip(chosen.severity)}</dd><dt>Status</dt><dd>${incidentChip(chosen)}</dd><dt>Reported</dt><dd>${e(who(dir, chosen.reportedBy))} · ${e(ist(chosen.reportedAt))}</dd>` +
    `<dt>Acknowledge by</dt><dd>${e(ist(chosen.ackDueAt))}</dd><dt>What happened</dt><dd>${e(chosen.description)}</dd></dl>` +
    (d.can.control && chosen.status !== 'resolved' ? (chosen.status === 'open' ? form('/v1/festival/incidents/acknowledge', 'festival-incident-ack', hidden('incident', chosen.id) + hidden('version', String(chosen.version)) + input('note', 'Note (optional)', 'maxlength="300"'), 'Acknowledge') : '') +
      form('/v1/festival/incidents/escalate', 'festival-incident-escalate', hidden('incident', chosen.id) + hidden('version', String(chosen.version)) + input('note', 'Reason', 'required minlength="5" maxlength="300"'), 'Escalate', true) +
      form('/v1/festival/incidents/resolve', 'festival-incident-resolve', hidden('incident', chosen.id) + hidden('version', String(chosen.version)) + input('note', 'Outcome', 'required minlength="5" maxlength="300"'), 'Resolve') : '') + historyList(chosen.history)) : '';
  const list = table({ caption: 'Incidents', head: ['Incident', 'Category', 'Severity', 'Status'], attrs: 'data-incidents-drawer', rows: d.incidents.map(i => [`<a data-opens-drawer href="${e(festivalPanelUrl(f.id, 'incidents', { incident: i.id }))}" data-incident="${e(i.number)}">${e(i.number)}</a><br><small>${e(ist(i.reportedAt))}</small>`, e(label(incidentCategoryLabels, i.category)) + (i.zone ? ' · ' + e(i.zone) : ''), severityChip(i.severity), incidentChip(i)]), empty: 'No incidents.' });
  return drawer({ id: 'festival-incidents-title', title: 'Incidents', subtitle: f.number, close: close(f.id), body: detail + report + list });
}
function noticesDrawer(d: Detail) {
  const f = d.festival, s = d.settings;
  const draft = (d.can.configure || d.can.control) && (f.status === 'approved' || f.status === 'live' || f.status === 'closed') ? section('Draft a notice or a revision', form('/v1/festival/notices', 'festival-notice-draft', hidden('festival', f.id) + hidden('requestKey', key('ntc')) +
    input('topic', 'Topic code (an existing topic is revised)', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24"') +
    languageLabels.filter(([l]) => s.noticeLanguages.includes(l)).map(([l, n]) => input('title_' + l, `${n} title`, 'required minlength="3" maxlength="120"') + textarea('body_' + l, `${n} text`, 'required minlength="10" maxlength="800" rows="3"')).join('') +
    input('reason', 'Reason for a revision (optional)', 'maxlength="250"') + '<p class="consequence">A different person publishes it. A published revision supersedes the earlier notice and staff on shift are told.</p>', 'Save draft')) : '';
  const rows = d.notices.map(n => [`${e(n.topic)} r${n.revision}<br><small>${e(n.number)}</small>`, Object.entries(n.texts).map(([l, t]) => `<strong>${e(l)}</strong> ${e(t.title)}`).join('<br>'),
    `<span data-notice="${e(n.topic)}:${n.revision}:${n.status}${n.current ? ':current' : ''}">${n.status === 'published' && n.current ? chip('Published: current', 'ok') : n.status === 'draft' ? chip('Draft', 'warn') : chip('Superseded', 'neutral')}</span>`,
    n.status === 'draft' && (d.can.configure || d.can.control || d.can.decide) ? form('/v1/festival/notices/publish', 'festival-notice-publish', hidden('notice', n.id), 'Publish') : '']);
  return drawer({ id: 'festival-notices-title', title: 'Notices', subtitle: f.number, close: close(f.id), body: table({ caption: 'Notices', head: ['Notice', 'Text', 'Status', ''], attrs: 'data-festival-notices-list', rows, empty: 'No notices.' }) + draft });
}
function sanitationDrawer(d: Detail, c: Choices) {
  const f = d.festival;
  const request = d.can.control && (f.status === 'approved' || f.status === 'live') ? section('Request extra cleaning', form('/v1/festival/sanitation', 'festival-sanitation-request', hidden('festival', f.id) + hidden('requestKey', key('san')) +
    select('area', 'Area', c.areas.map(a => [a.id, `${a.code} ${a.name}`] as [string, string])) + select('day', 'Needed on', dayOptions(f)) + input('time', 'Needed by (HH:MM)', 'required pattern="([01]\\d|2[0-3]):[0-5]\\d"') + input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
    '<p class="consequence">The sanitation supervisor links it to a scheduled round; the sanitation workflow cleans and inspects it.</p>', 'Send request')) : '';
  const rows = d.requests.map(r => [`${e(r.number)}<br><small>${e(ist(r.requestedAt))}</small>`, `${e(r.areaCode)} ${e(r.areaName)}<br><small>by ${e(ist(r.needBy))}</small>`, e(r.reason),
    `<span data-sanitation-request="${e(r.number)}:${r.state}">${r.state === 'completed' ? chip('Round closed', 'ok') : r.state === 'overdue' ? chip('Overdue', 'danger') : r.state === 'open' ? chip('Open', 'warn') : chip(r.state.replace('_', ' '), 'neutral')}</span>${r.round ? '<br><small>' + e(r.round.number) + '</small>' : ''}`,
    r.status === 'open' ? [form('/v1/festival/sanitation/link', 'festival-sanitation-link', hidden('request', r.id) + select('round', 'Link to scheduled round', c.rounds.filter(x => x.areaId === r.areaId).map(x => [x.id, `${x.number} ${x.day} ${x.start}`] as [string, string])), 'Link'),
      form('/v1/festival/sanitation/cancel', 'festival-sanitation-cancel', hidden('request', r.id) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Cancel request', true)].join('') : '']);
  return drawer({ id: 'festival-sanitation-title', title: 'Sanitation coordination', subtitle: f.number, close: close(f.id), body: table({ caption: 'Requests', head: ['Request', 'Area', 'Reason', 'State', ''], attrs: 'data-festival-sanitation-list', rows, empty: 'No requests.' }) + request });
}
function departuresDrawer(d: Detail) {
  const f = d.festival;
  const rec = f.status === 'live' && d.can.control ? section('Record a departure', form('/v1/festival/departures', 'festival-departure', hidden('festival', f.id) + select('shuttle', 'Shuttle', f.shuttles.map(x => [x.code, `${x.code} ${x.name}`] as [string, string])) +
    select('day', 'Day', dayOptions(f)) + select('time', 'Scheduled time', [...new Set(f.shuttles.flatMap(x => x.departures))].sort().map(t => [t, t] as [string, string])) + select('status', 'Outcome', [['run', 'Ran on time'], ['delayed', 'Delayed'], ['cancelled', 'Cancelled']]) +
    input('delayMinutes', 'Delay in minutes (when delayed)', 'inputmode="numeric" pattern="\\d{1,3}"') + input('note', 'Note (optional)', 'maxlength="250"'), 'Record')) : '';
  return drawer({ id: 'festival-departures-title', title: 'Shuttle departures', subtitle: f.number, close: close(f.id), body: table({ caption: 'Recorded departures', head: ['Day', 'Time', 'Shuttle', 'Outcome'], attrs: 'data-festival-departures-list',
    rows: d.departures.map(x => [e(x.day), e(x.time), e(x.shuttle), `<span data-departure="${e(x.shuttle)}:${e(x.time)}:${x.status}">${e(x.status)}${x.delayMinutes ? ' (' + x.delayMinutes + ' min)' : ''}</span>`]), empty: 'Nothing recorded.' }) + rec });
}
function operationsDrawer(d: Detail) {
  const f = d.festival;
  const live = f.status === 'live' && d.can.control;
  const counters = table({ caption: 'Counters', head: ['Counter', 'Hours', 'Sessions', ''], attrs: 'data-festival-counter-ops', rows: f.counters.map(c => { const open = c.sessions.find(x => !x.closedAt);
    return [`${e(c.code)} ${e(c.name)}`, `${e(c.from)}–${e(c.to)}`, `${c.sessions.length}${open ? ' · ' + chip('Open', 'ok') : ''}`,
      live ? form('/v1/festival/counters', 'festival-counter', hidden('festival', f.id) + hidden('counter', c.code) + hidden('version', String(f.version)) + hidden('direction', open ? 'close' : 'open'), open ? 'Close' : 'Open', !!open) : ''] }), empty: 'No counters in the plan.' });
  const procs = table({ caption: 'Processions', head: ['Procession', 'When', 'Status', ''], attrs: 'data-festival-procession-ops', rows: f.processions.map(p => [e(p.name), `${e(p.day)} ${e(p.start)}–${e(p.end)}`, `<span data-procession="${e(p.name)}:${p.status}">${e(p.status)}</span>`,
    p.status === 'planned' && (live || p.marshal === d.personId) && f.status === 'live' ? form('/v1/festival/processions', 'festival-procession-start', hidden('festival', f.id) + hidden('procession', p.id) + hidden('version', String(f.version)) + hidden('action', 'start'), 'Start') +
      (live ? form('/v1/festival/processions', 'festival-procession-cancel', hidden('festival', f.id) + hidden('procession', p.id) + hidden('version', String(f.version)) + hidden('action', 'cancel') + input('note', 'Reason', 'required minlength="5" maxlength="250"'), 'Cancel', true) : '') :
      p.status === 'started' && (live || p.marshal === d.personId) ? form('/v1/festival/processions', 'festival-procession-complete', hidden('festival', f.id) + hidden('procession', p.id) + hidden('version', String(f.version)) + hidden('action', 'complete') + input('note', 'Note (optional)', 'maxlength="250"'), 'Complete') : '']), empty: 'No processions in the plan.' });
  return drawer({ id: 'festival-operations-title', title: 'Counters and processions', subtitle: f.number, close: close(f.id), body: (f.status === 'live' ? '' : '<p class="note">Counters and processions are run while the festival is live.</p>') + counters + procs });
}
const ownerList = (dir: Directory) => dir.byId.size ? `<details class="fx-owners"><summary>Staff IDs to use for "who fixes it"</summary><ul>${[...dir.byId.values()].map(p => `<li>${e(p.name)} (${e(p.roles.map(roleLabel).join(', '))}): <code>${e(p.personId)}</code></li>`).join('')}</ul></details>` : '';
function reviewDrawer(d: Detail, r: ReviewView, dir: Directory = emptyDirectory()) {
  const f = d.festival, rv = r.review, fig = (rv?.figures ?? r.live ?? {}) as Record<string, number | string>;
  const figures = table({ caption: rv?.figures ? 'Figures fixed at submission' : 'Figures as they stand now', head: ['Measure', 'Value'], numeric: [1], attrs: 'data-festival-figures', rows: Object.entries(fig).map(([k, v]) => [e(k.replace(/([A-Z])/g, ' $1').toLowerCase()), `<span data-figure="${e(k)}:${e(String(v))}">${e(String(v))}</span>`]), empty: '' });
  const edit = r.can.save ? section(rv ? 'Revise the review' : 'Write the review', form('/v1/festival/reviews', 'festival-review-save', hidden('festival', f.id) + hidden('requestKey', key('rev')) + (rv ? hidden('version', String(rv.version)) : '') +
    textarea('summary', 'Summary (what went well, what did not)', 'required minlength="20" maxlength="2000" rows="5"', rv?.summary ?? '') + textarea('findings', 'Findings, one per line: what to fix | who fixes it (their staff ID from the list below) | due date (YYYY-MM-DD)', 'data-rows="review" rows="5" placeholder="Add a second marshal at the east gate | ' + e([...dir.byId.values()][0]?.personId ?? 'staff ID') + ' | 2027-02-01"', (rv?.findings ?? []).map(x => `${x.text} | ${x.owner} | ${x.dueDay}`).join('\n')) + ownerList(dir), 'Save draft')) : '';
  const submit = r.can.submit && rv ? section('Submit', form('/v1/festival/reviews/submit', 'festival-review-submit', hidden('review', rv.id), 'Submit for approval') + '<p class="consequence">The figures and the text are fixed at submission and checksummed.</p>') : '';
  const decide = rv?.status === 'pending' ? section('Decision', r.can.decide ? form('/v1/festival/reviews/decide', 'festival-review-decide', hidden('review', rv.id) + select('decision', 'Decision', [['approve', 'Approve'], ['return', 'Return']]) + input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record decision')
    : r.can.decideHeld ? '<p class="note" data-review-self>You submitted this review; a different approver decides.</p>' : '<p class="note">Awaiting an approver.</p>') : '';
  const findings = rv ? table({ caption: 'Findings', head: ['Finding', 'Owner', 'Due', 'Status'], attrs: 'data-festival-findings', rows: rv.findings.map(x => [e(x.text), e(who(dir, x.owner)), e(x.dueDay), `<span data-finding="${e(x.ref)}:${x.status}">${x.status === 'done' ? chip('Done', 'ok') : chip('Open', 'warn')}</span>` +
    (x.status === 'open' && x.owner === r.personId && rv.status === 'approved' ? form('/v1/festival/reviews/findings', 'festival-finding-done', hidden('review', rv.id) + hidden('finding', x.ref) + input('note', 'What was done', 'required minlength="5" maxlength="250"'), 'Mark done', true) : '')]), empty: 'No findings.' }) : '';
  // The one job first (write, send or decide), then the findings; the figures stay one click away.
  const reviewState: Record<string, string> = { draft: 'Draft', pending: 'With the approver', approved: 'Approved', returned: 'Sent back for changes' };
  return drawer({ id: 'festival-review-title', title: 'After-action review', subtitle: `${f.name} · ${rv ? reviewState[rv.status] ?? rv.status : 'not written yet'}`, close: close(f.id),
    body: (rv ? `<p data-review-state="${e(rv.status)}">${chip(reviewState[rv.status] ?? rv.status, rv.status === 'approved' ? 'ok' : 'warn')}</p><p>${e(rv.summary)}</p>` : '<p class="note">No review written yet. Write what went well, what did not, and who fixes each finding.</p>') +
      decide + edit + submit + findings + `<details class="path-more"><summary>Figures from the festival</summary><div class="path-more-body">${figures}</div></details>` });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
export async function festivalTemplePage(h: H, session: string, name: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams(), dir: Directory = emptyDirectory()): Promise<Routed> {
  const v = await h.festival.overview(session);
  if (!b) return { main: await boardPage(h, session, v, name, dir) };
  // Every screen of the module is a page of its own (menu: Today, New festival plan, Notifications); the forms are the ones the drawers held.
  const asPage = (d: Panel, kind: string, to = festivalsUrl, toLabel = 'Festival control') => drawer({ ...d.options, close: to, back: to, backLabel: toLabel, body: pageBody(d.options.body, kind) });
  if (b === 'new' && !c) return { main: asPage(newFestivalDrawer(v, await h.festival.calendarChoices(session)), 'new') };
  if (b === 'notifications' && !c) return { main: asPage(inboxDrawer(await h.festivalOps.notifications(session)), 'notifications') };
  const d = await optional(() => h.festivalOps.detail(session, b));
  if (!d) return null;
  const review = d.mode === 'temple' && d.festival.status === 'closed' ? (await optional(() => h.festivalReview.review(session, d.festival.id)))?.review ?? null : null;
  if (!c) return { main: festivalPage(d, name, dir, review, true, d.mode === 'temple' ? festivalPageWork(await festivalWork(h, session, v, dir, d.festival.id), d.festival.id) : '') };
  const choices = () => h.festival.choices(session);
  const to = festivalUrl(d.festival.id), toLabel = d.festival.name;
  const sub = (panel: Panel, kind: string) => ({ main: asPage(panel, kind, to, toLabel) });
  if (c === 'lifecycle') return sub(lifecycleDrawer(d), 'lifecycle');
  if (c === 'plan') return sub(await planDrawer(d, await choices(), query.get('section') ?? 'zones', dir), 'plan');
  if (c === 'shifts') return sub(shiftsDrawer(d, await choices(), query.get('shift'), dir), 'shifts');
  if (c === 'crowd') return sub(crowdDrawer(d), 'crowd');
  if (c === 'incidents') return sub(incidentsDrawer(d, query.get('incident'), dir), 'incidents');
  if (c === 'notices') return sub(noticesDrawer(d), 'notices');
  if (c === 'sanitation') return sub(sanitationDrawer(d, await choices()), 'sanitation');
  if (c === 'departures') return sub(departuresDrawer(d), 'departures');
  if (c === 'operations') return sub(operationsDrawer(d), 'operations');
  if (c === 'review' && d.mode === 'temple' && d.festival.status === 'closed') { const r = await optional(() => h.festivalReview.review(session, d.festival.id)); return r ? sub(reviewDrawer(d, r, dir), 'review') : null; }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Ministry
// Ministry: what needs attention across the temples in scope, first; one line per temple, worst first. Read only, like the table below it.
function ministryAttention(v: MinistryView) {
  const items = v.rows.map(x => {
    const why = [x.zonesRed ? `${x.zonesRed} red zone${x.zonesRed === 1 ? '' : 's'}` : '', x.incidentsCritical ? `${x.incidentsCritical} critical problem${x.incidentsCritical === 1 ? '' : 's'}` : '',
      x.incidentsEscalated ? `${x.incidentsEscalated} escalated` : '', x.incidentsLateAck ? `${x.incidentsLateAck} answered late` : '', x.sanitationRequestsOverdue ? `${x.sanitationRequestsOverdue} cleaning overdue` : '',
      x.reviewsOverdue ? `${x.reviewsOverdue} review${x.reviewsOverdue === 1 ? '' : 's'} overdue` : ''].filter(Boolean);
    const weight = x.zonesRed * 4 + x.incidentsCritical * 5 + x.incidentsEscalated * 3 + x.incidentsLateAck * 2 + x.sanitationRequestsOverdue + x.reviewsOverdue;
    return { x, why, weight };
  }).filter(i => i.why.length).sort((a, b) => b.weight - a.weight);
  const live = v.rows.reduce((n, x) => n + x.live, 0);
  const body = items.length ? `<ol class="fx-list">${items.map(({ x, why }) => `<li class="fx-item" data-need="temple"><div><b>${e(x.temple.name)}</b><small>${e(why.join(' · '))}</small></div>` +
    `<div class="fx-item-act"><a class="button btn-secondary" data-opens-drawer href="${e(ministryFestivalTempleUrl(x.temple.id))}">See the temple</a></div></li>`).join('')}</ol>`
    : `<p>No red zones, serious problems or overdue work across ${v.rows.length} temple${v.rows.length === 1 ? '' : 's'}.</p>`;
  return `<section class="eticket-path ministry-card fx-card" data-festival-card="ministry"><span class="path-kicker">${live ? `${live} festival${live === 1 ? '' : 's'} live now` : 'No festival live now'} · read only</span>` +
    `<h2>${items.length ? `${items.length} temple${items.length === 1 ? ' needs' : 's need'} attention` : 'All calm'}</h2>${body}<p class="path-hint">Temples run their own festivals. Call the temple's Executive Officer if something here worries you.</p></section>`;
}
function ministryPage(v: MinistryView) {
  const rows = v.rows.map(x => [`<a data-opens-drawer href="${e(ministryFestivalTempleUrl(x.temple.id))}" data-ministry-festival="${e(x.temple.id)}">${e(x.temple.name)}</a>`, e(districtName(x.temple.jurisdiction)),
    `<span data-ministry-festival-module="${e(x.temple.id)}:${e(x.module)}">${x.module === 'active' ? chip('Active', 'ok') : chip(x.module.replace('_', ' '), 'neutral')}</span>`,
    `${x.festivals} (${x.live} live, ${x.pendingApproval} awaiting approval)`, `<span data-ministry-festival-red="${e(x.temple.id)}:${x.zonesRed}">${x.zonesRed ? chip(String(x.zonesRed), 'danger') : '0'}</span> · ${x.zonesHeld} held`,
    `<span data-ministry-festival-incidents="${e(x.temple.id)}:${x.incidentsOpen}:${x.incidentsCritical}">${x.incidentsOpen}</span> open · ${x.incidentsCritical} critical · ${x.incidentsEscalated} escalated · ${x.incidentsLateAck} late`,
    `${x.sanitationRequestsOpen} open${x.sanitationRequestsOverdue ? ' · ' + chip(x.sanitationRequestsOverdue + ' overdue', 'danger') : ''}`, `${x.reviewsPending} pending${x.reviewsOverdue ? ' · ' + chip(x.reviewsOverdue + ' overdue', 'danger') : ''}`]);
  const modules = v.canPropose || v.canDecide ? section('Module enablement (two Ministry people)', table({ caption: 'Festival module per temple', head: ['Temple', 'State', 'Change'], attrs: 'data-ministry-festival-modules',
    rows: v.rows.map(x => {
      const ch = x.pendingChange;
      const next = x.module === 'active' ? [['suspended', 'Suspend'], ['retired', 'Retire']] : [['active', 'Activate']];
      const action = ch ? (v.canDecide && ch.proposedBy !== v.personId ? form('/v1/hospitality/module/decide', 'festival-module-approve', hidden('change', ch.id) + hidden('decision', 'approve') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), `Approve: ${ch.from} → ${ch.to}`)
          : `<span data-module-pending>${e(ch.from)} → ${e(ch.to)} proposed by ${e(ch.proposedBy)}; a different approver with jurisdiction decides</span>`)
        : v.canPropose && ministryCascade() ? form('/v1/hospitality/module/propose', 'festival-module-propose', hidden('temple', x.temple.id) + hidden('module', 'festivals') + select('state', 'Change to', next as [string, string][]) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Propose') : '—';
      return [e(x.temple.name), e(x.module), action];
    }), empty: 'No temples in your scope.' })) : '';
  const missing = [...new Set(v.rows.flatMap(x => x.rulesMissing))].sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
  const w = v.rows[0]?.window ?? festivalDefaults.ministryWindowDays;
  return drawer({ id: 'page-title', title: 'Temple festival control', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + districtName(v.scope.jurisdiction) : ''} · ${v.today} (IST)`, close: '/ministry',
    actions: `<a class="button btn-secondary" data-opens-drawer href="${ministryFestivalRulesUrl}${v.scope.jurisdiction ? '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction) : ''}" data-ministry-festival-rules>Rules FE-1 to FE-13</a> <a class="button btn-secondary" href="/ministry/festival-extensions${v.scope.jurisdiction ? '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction) : ''}" data-ministry-festival-extensions>Festival operations and rules FV-1 to FV-7</a>`,
    body: ministryAttention(v) + `<details class="path-more fx-more"><summary>More details: rules, how this page works, opening the module</summary><div class="path-more-body"><p class="note">Read only. Festivals, crowd levels, incidents, sanitation requests and after-action reviews for the temples in your scope (${w} days back and ahead). Notice text, contact numbers, staff names and incident descriptions stay with each temple; nothing can be planned or changed from here.</p>` +
      `<p class="note" data-festival-rules-pending="${missing.length}">Rules without a departmental decision in your scope: ${e(missing.join(', ')) || 'none'}. Production use stays blocked until all are decided.</p>` + modules + '</div></details>' +
      section('Temples', table({ caption: 'Festivals by temple', head: ['Temple', 'District', 'Module', 'Festivals', 'Red · held zones', 'Problems reported', 'Cleaning requests', 'Reviews'], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-festival-table' })) });
}
function ministryTempleDrawer(t: MinistryTemple) {
  const rows = t.festivals.map(f => [`${e(f.name)}<br><small>${e(f.number)} · ${e(f.startDay)} to ${e(f.endDay)}</small>`, `<span data-ministry-festival-status="${e(f.code)}:${f.status}">${statusChip(f.status)}</span>`, `${f.zones} (${f.zonesRed} red, ${f.zonesHeld} held)`,
    `<span data-ministry-incidents="${e(f.code)}:${f.incidents.total}:${f.incidents.open}">${f.incidents.total}</span> total · ${f.incidents.open} open · ${f.incidents.critical} critical · ${f.incidents.escalated} escalated · ${f.incidents.lateAck} late`,
    `${f.shifts.assigned} of ${f.shifts.headcount} assigned · ${f.shifts.checkedIn} checked in`, `${f.sanitationRequests.open} open of ${f.sanitationRequests.total}`, f.review ? e(f.review) : '—']);
  return drawer({ id: 'ministry-festival-temple-title', title: t.temple.name, subtitle: `${templeIdentifier(t.temple)} · ${districtName(t.temple.jurisdiction)} · read only`, close: ministryFestivalsUrl,
    body: table({ caption: 'Festivals', head: ['Festival', 'Status', 'Zones', 'Incidents', 'Shifts', 'Sanitation', 'Review'], attrs: 'data-ministry-festival-festivals', rows, empty: 'No festivals.' }) });
}
type ParamSpec = { label: string; type: string; min?: number; max?: number; options?: [string, string][] };
const checks = (name: string, legend: string, options: [string, string][], chosen: string[] = []) => options.length
  ? `<fieldset><legend>${e(legend)}</legend>${options.map(([v, l]) => `<label class="inline"><input type="checkbox" name="${e(name)}[]" value="${e(v)}"${chosen.includes(v) ? ' checked' : ''}> ${e(l)}</label>`).join(' ')}</fieldset>` : '';
function paramFields(ruleId: string, current: Record<string, unknown>) {
  const rule = festivalRules.find(r => r.id === ruleId)!;
  return Object.entries(rule.parameters as Record<string, ParamSpec>).map(([k, spec]) => {
    const v = current[k];
    if (spec.type === 'int') return input('parameters.' + k, `${spec.label} (${spec.min} to ${spec.max})`, `inputmode="numeric" pattern="\\d{1,6}" value="${e(String(v ?? ''))}"`);
    if (spec.type === 'bool') return select('parameters.' + k, spec.label, [['true', 'Yes'], ['false', 'No']], String(v));
    if (spec.type === 'enum') return select('parameters.' + k, spec.label, spec.options!, String(v));
    return checks('parameters.' + k, spec.label, spec.options!, Array.isArray(v) ? v as string[] : []);
  }).join('');
}
function ministryRulesDrawer(v: RulesView, settings: FestivalSettings) {
  const rows = v.rules.map(r => {
    const def = festivalRules.find(x => x.id === r.id)!;
    const proposed = Object.keys(def.parameters).map(k => `${k}: ${JSON.stringify((settings as unknown as Record<string, unknown>)[k])}`).join('; ');
    return [`<a data-opens-drawer href="${e(ministryFestivalRuleUrl(r.id, v.scope.jurisdiction))}" data-rule="${e(r.id)}">${e(r.id)}</a><br><small>${e(def.title)}</small>`, `<small>${e(proposed)}</small>`, `<small>${e(def.rationale)}</small>`, `<small>${e(def.approver)}</small>`,
      `<span data-rule-status="${e(r.id)}:${r.approved ? (r.approved.synthetic ? 'synthetic' : 'approved') : 'pending'}">${r.approved ? (r.approved.synthetic ? chip(`Synthetic fixture v${r.approved.version}`, 'neutral') : chip(`Approved v${r.approved.version}`, 'ok')) : chip('Pending departmental decision', 'warn')}</span>`,
      r.open ? `v${r.open.version} ${e(r.open.status)}` : '—'];
  });
  return drawer({ id: 'rules-title', title: 'Festival rules FE-1 to FE-13', subtitle: `${v.scope.stateScope} · ${districtName(v.scope.jurisdiction)}`, close: ministryFestivalsUrl,
    body: '<p class="note">Each value is a proposal until the department issues a decision. A Ministry operator proposes a version, a different reviewer recommends, and a third person with a current authority instrument records the department\'s decision with its order reference, date and issuing authority. Production use of the festival module stays blocked until every rule is decided.</p>' +
      `<form class="filters filters-inline" method="get" action="${ministryFestivalRulesUrl}"><label>District <input name="jurisdiction" value="${e(v.scope.jurisdiction)}" pattern="[a-z0-9\\-]{3,64}"></label><button type="submit" class="btn-secondary">Show</button></form>` +
      table({ caption: 'Rules', head: ['Rule', 'Proposed value (in effect where not decided)', 'Rationale', 'Required approver', 'Status', 'Open version'], attrs: 'data-festival-rules', rows, empty: '' }) });
}
function ministryRuleDrawer(v: RulesView, ruleId: string, settings: FestivalSettings) {
  const r = v.rules.find(x => x.id === ruleId)!;
  const def = festivalRules.find(x => x.id === ruleId)!;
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
  return drawer({ id: 'rule-title', title: `${ruleId} ${def.title}`, subtitle: r.approved ? `Approved version ${r.approved.version}${r.approved.synthetic ? ' (synthetic fixture, local only)' : ''}` : 'Pending departmental decision', close: ministryFestivalRulesUrl + '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction),
    body: `<p><strong>Proposed rule:</strong> ${e(def.rule)}</p><p><strong>Rationale:</strong> ${e(def.rationale)}</p><p><strong>Required approver:</strong> ${e(def.approver)}</p>` + versions + propose + review + decide });
}
export async function festivalMinistryPage(h: H & { rules: PilotRules }, session: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams()): Promise<Routed> {
  // Registry operators and approvers without oversight permission reach the rules only.
  const v = await h.festivalOps.ministryView(session).catch(error => { if (error instanceof AccessError && error.status === 403) return null; throw error; });
  const raw = v ? ministryPage(v) : drawer({ id: 'page-title', title: 'Temple festival control', subtitle: 'Festival rules', close: '/ministry',
    actions: `<a class="button btn-secondary" data-opens-drawer href="${ministryFestivalRulesUrl}" data-ministry-festival-rules>Rules FE-1 to FE-13</a>`,
    body: '<p class="note">Your assignment does not include oversight of temple festivals; you can work on the festival rules.</p>' });
  // Every Ministry screen is a page of its own; `panel` keeps the drawer for the Ministry admin console (src/http.ts, task=festivals).
  const main = drawer({ ...raw.options, body: stripDrawerLinks(raw.options.body), actions: raw.options.actions ? stripDrawerLinks(raw.options.actions) : raw.options.actions });
  const asPage = (d: Panel, kind: string, to = ministryFestivalsUrl) => drawer({ ...d.options, close: to, back: to, backLabel: 'Temple festival control', body: pageBody(d.options.body, kind) });
  if (!v && b === 'temples') return null;
  if (!b) return { main, panel: raw };
  if (b === 'temples' && c) { const d = ministryTempleDrawer(await h.festivalOps.ministryTemple(session, c)); return { main: asPage(d, 'ministry-temple'), panel: d }; }
  if (b === 'rules') {
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'FE' });
    if (!c) { const d = ministryRulesDrawer(rv, festivalDefaults); return { main: asPage(d, 'ministry-rules'), panel: d }; }
    if (rv.rules.some(r => r.id === c)) { const d = ministryRuleDrawer(rv, c, festivalDefaults); return { main: asPage(d, 'ministry-rule', ministryFestivalRulesUrl + '?jurisdiction=' + encodeURIComponent(rv.scope.jurisdiction)), panel: d }; }
  }
  return null;
}
export type { Choices as FestivalChoices };
void notifyEventLabels;
