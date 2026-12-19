// Festival Control, one card per role (UI only). The festival page leads with the one job the viewer has now:
//   crowd worker / volunteer: "Your shift" (check in, count, report a problem, who to call);
//   control room (module supervisor): by the plan's state: "Get the plan ready", "With the approver", "Go live", "Needs you now", "Write the review";
//   approver (Executive Officer): the plan or review to decide, on one card.
// Every form posts to the endpoint and fields the festival drawers already use (src/festival-pages.ts); the services decide everything.
// People show as name, role and work mobile (Call, Copy number) from the temple roster (src/access.ts roleHolders); logins stay out of sight.
import { escapeHtml } from './drawer.ts';
import { personCard, roleEmptyCard } from './eticket-path.ts';
import type { Person } from './eticket-path.ts';
import type { Festival, FestivalIncident, FestivalShift } from './hospitality-store.ts';
import { hidden, key } from './hospitality-view.ts';
import { roleLabel } from './module-milestones.ts';
import { incidentCategoryLabels, severityLabels, zoneKindLabels } from './festival-policy.ts';

const e = escapeHtml;
// The temple's people for festival screens: by person id (name, phone, roles) and by role.
export type FestivalPerson = Person & { personId: string; roles: string[] };
export type Directory = { byId: Map<string, FestivalPerson>; byRole: Record<string, FestivalPerson[]>; approverRoles: string[]; controlRoles: string[]; configureRoles: string[] };
export const emptyDirectory = (): Directory => ({ byId: new Map(), byRole: {}, approverRoles: ['executive-officer'], controlRoles: ['module-supervisor'], configureRoles: ['module-supervisor'] });
export function directoryOf(people: Record<string, { name: string; phone?: string; login?: string; personId?: string; you?: boolean }[]>, roles: { approve: string[]; control: string[]; configure: string[] }): Directory {
  const byId = new Map<string, FestivalPerson>();
  const byRole: Record<string, FestivalPerson[]> = {};
  for (const [role, list] of Object.entries(people)) for (const p of list) {
    const id = p.personId ?? p.login ?? p.name;
    const known = byId.get(id) ?? { ...p, personId: id, roles: [] };
    if (!known.roles.includes(role)) known.roles.push(role);
    byId.set(id, known);
    (byRole[role] ??= []).push(known);
  }
  return { byId, byRole, approverRoles: roles.approve, controlRoles: roles.control, configureRoles: roles.configure };
}
// A person id as a name (never a login on screen); unknown ids fall back to "a staff member".
export const nameOf = (dir: Directory, personId?: string) => personId ? dir.byId.get(personId)?.name ?? 'A staff member' : '';
export const holders = (dir: Directory, roles: string[]) => roles.flatMap(r => (dir.byRole[r] ?? []).map(p => ({ p, role: r })));
function cards(dir: Directory, roles: string[], heading: string, exceptMe?: string) {
  const list = holders(dir, roles).filter(({ p }) => p.personId !== exceptMe);
  const seen = new Set<string>();
  const out = list.filter(({ p }) => !seen.has(p.personId) && seen.add(p.personId)).slice(0, 3).map(({ p, role }) => personCard(p, role, heading)).join('');
  return out || roleEmptyCard(roles[0] ?? 'module-supervisor', heading);
}

type Detail = {
  festival: Festival; personId: string; today: string; mode: 'temple' | 'assigned';
  settings: { amberPercent: number; redPercent: number; redWaitMinutes: number; ackCriticalMinutes: number; ackHighMinutes: number; ackNormalMinutes: number; minLeadDays: number; minContacts: number; marshalRequired: boolean; accessibleRouteRequired: boolean; accessibleShuttleRequired: boolean; goLiveEarlyDays: number; planApproval: boolean };
  board: { zone: Festival['zones'][number]; last?: { count: number; percent: number; level: string; waitMinutes?: number; at: string } | null; stale?: boolean; held?: { reason: string } | null }[];
  shifts: FestivalShift[]; incidents: FestivalIncident[]; requests: { number: string; areaName: string; state: string }[];
  can: { configure: boolean; approve: boolean; approveHeld: boolean; control: boolean; report: boolean };
};
const url = (f: Festival, panel?: string, q?: Record<string, string>) => '/temple/festivals/' + encodeURIComponent(f.id) + (panel ? '/' + panel : '') + (q ? '?' + new URLSearchParams(q) : '');
const label = (pairs: [string, string][], v: string) => pairs.find(([x]) => x === v)?.[1] ?? v;
export const dayLabel = (day: string, today?: string) => day === today ? 'today' : new Date(day + 'T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
export const datesLabel = (f: Pick<Festival, 'startDay' | 'endDay'>) => f.startDay === f.endDay ? dayLabel(f.startDay) : `${dayLabel(f.startDay)} to ${dayLabel(f.endDay)}`;
const time = (iso: string) => new Date(Date.parse(iso) + 19_800_000).toISOString().slice(11, 16);
const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
export const zoneName = (f: Festival, code: string) => f.zones.find(z => z.code === code)?.name ?? code;
export function postName(f: Festival, post: { kind: string; ref: string }) {
  if (post.kind === 'zone') return zoneName(f, post.ref);
  if (post.kind === 'counter') return f.counters.find(c => c.code === post.ref)?.name ?? post.ref;
  if (post.kind === 'procession') return f.processions.find(p => p.id === post.ref)?.name ?? 'Procession';
  return f.shuttles.find(s => s.code === post.ref)?.name ?? post.ref;
}
export const levelWords = (level: string, percent?: number) => level === 'red' ? `Red: ${percent ?? ''}% full` : level === 'amber' ? `Amber: ${percent ?? ''}% full` : `Normal: ${percent ?? ''}% full`;
const levelChip = (level: string, text: string) => `<span class="fx-level" data-level="${e(level)}">${e(text)}</span>`;
const postForm = (action: string, name: string, fields: string, button: string, secondary = false) =>
  `<form data-drawer-form data-stay-here data-form="${e(name)}" action="${e(action)}" method="post">${fields}<button type="submit"${secondary ? ' class="btn-secondary"' : ''}>${e(button)}</button><p role="alert" data-form-error></p></form>`;
const card = (kind: string, eyebrow: string, title: string, body: string) =>
  `<section class="eticket-path ministry-card fx-card" data-festival-card="${e(kind)}"><span class="path-kicker">${e(eyebrow)}</span><h2>${title}</h2>${body}</section>`;
function help(dir: Directory, me: string) {
  const first = holders(dir, dir.controlRoles).find(({ p }) => p.personId !== me) ?? holders(dir, ['executive-officer']).find(({ p }) => p.personId !== me);
  const up = holders(dir, ['executive-officer']).find(({ p }) => p.personId !== me && p.personId !== first?.p.personId);
  const tel = (p: Person) => p.phone ? ` on <a href="tel:+91${e(p.phone.replace(/\D/g, '').slice(-10))}">${e(p.phone.replace(/^(\d{5})(\d{5})$/, '$1 $2'))}</a>` : '';
  return `<details class="path-help"><summary>Need help?</summary>` + (first ? `<p>Call ${e(first.p.name)} (${e(roleLabel(first.role))})${tel(first.p)}.</p>` : '<p>Ask your Executive Officer who runs the control room.</p>') +
    (up ? `<p>Still stuck? Call ${e(up.p.name)} (${e(roleLabel(up.role))})${tel(up.p)}.</p>` : '') + '<p>Say which festival and which post you are calling about. There is no ticket desk for staff yet; a phone call is the way.</p></details>';
}

// ---- Crowd worker and volunteer: "Your shift" ---------------------------------------------------------------------------------------------
function currentShift(d: Detail) {
  const mine = d.shifts.filter(s => s.status !== 'cancelled' && s.assignees.some(a => a.personId === d.personId)).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const me = (s: FestivalShift) => s.assignees.find(a => a.personId === d.personId)!;
  return mine.find(s => me(s).checkedInAt && !me(s).checkedOutAt) ?? mine.find(s => !me(s).checkedOutAt && s.day >= d.today) ?? null;
}
export function myShiftCard(d: Detail, dir: Directory) {
  const f = d.festival, s = currentShift(d);
  const callList = f.contacts.length ? `<div class="fx-desks" data-festival-call>${f.contacts.map(c => `<a class="fx-desk" href="tel:+91${e(c.phone)}"><b>${e(c.desk)}</b><span>${e(c.name)} · ☎ ${e(c.phone.replace(/^(\d{5})(\d{5})$/, '$1 $2'))}</span><small>${e(c.hours)}</small></a>`).join('')}</div>` : '';
  const control = `<div class="path-who"><b>Control room</b><div class="person-grid">${cards(dir, dir.controlRoles, '', d.personId)}</div></div>${callList}`;
  if (!s) {
    const upcoming = d.shifts.filter(x => x.assignees.some(a => a.personId === d.personId && a.checkedOutAt)).length;
    return card('no-shift', f.status === 'live' ? 'Festival is live' : 'Your shifts', upcoming ? 'Your shifts here are done' : 'You have no shift in this festival yet',
      `<p>${upcoming ? 'Thank you. If you are asked to stay on, the control room puts you on a new shift.' : 'The control room puts people on shifts. Call them if you expected one.'}</p>${control}${help(dir, d.personId)}`);
  }
  const a = s.assignees.find(x => x.personId === d.personId)!;
  const where = postName(f, s.post);
  const zone = s.post.kind === 'zone' ? d.board.find(z => z.zone.code === s.post.ref) : undefined;
  const inNow = !!a.checkedInAt && !a.checkedOutAt;
  const status = inNow ? `You checked in at ${time(a.checkedInAt!)}${a.late ? ' (late)' : ''}.` : s.day > d.today ? 'Check in when you reach your post on the day.' : 'Check in as soon as you reach your post.';
  const attend = postForm('/v1/festival/shifts/attend', 'festival-attend', hidden('shift', s.id) + hidden('direction', inNow ? 'out' : 'in'), inNow ? 'I am leaving (check out)' : 'I have arrived (check in)', inNow);
  const level = zone?.last ? `<p class="fx-now">${levelChip(zone.last.level, levelWords(zone.last.level, zone.last.percent))} ${zone.last.count} people at ${time(zone.last.at)}${zone.last.waitMinutes !== undefined ? ` · wait ${zone.last.waitMinutes} min` : ''}</p>` : '';
  const counting = inNow && f.status === 'live' && s.post.kind === 'zone' && s.staffKind === 'crowd-worker'
    ? `<div class="path-act">${postForm('/v1/festival/counts', 'festival-count', hidden('festival', f.id) + hidden('requestKey', key('cnt')) + hidden('zone', s.post.ref) +
      `<label>How many people are at ${e(where)} now? <input name="count" required inputmode="numeric" pattern="\\d{1,7}" placeholder="For example 450" autocomplete="off"></label>` +
      `<label>Queue wait in minutes (if there is a queue) <input name="waitMinutes" inputmode="numeric" pattern="\\d{1,4}" placeholder="For example 20" autocomplete="off"></label>` +
      `<p class="path-hint">Over ${d.settings.amberPercent}% full shows amber; over ${d.settings.redPercent}% (or a ${d.settings.redWaitMinutes}-minute wait) shows red and tells the control room at once.</p>`, 'Save the count')}</div>` : '';
  const report = d.can.report && f.status === 'live' ? `<a class="button btn-secondary" data-opens-drawer href="${e(url(f, 'incidents'))}" data-festival-report>Report a problem</a>` : '';
  return card('my-shift', inNow ? 'You are on shift' : 'Your next shift', `${e(where)} · ${e(dayLabel(s.day, d.today))} ${e(s.start)} to ${e(s.end)}`,
    `<p>${e(status)}</p>${level}<div class="path-act fx-attend">${attend}</div>${counting}${report ? `<p class="fx-row">${report}<small>Lost person, medical help, crowding, a fight, a lost item. The control room answers within ${d.settings.ackCriticalMinutes} to ${d.settings.ackNormalMinutes} minutes.</small></p>` : ''}${control}${help(dir, d.personId)}`);
}

// ---- Control room ------------------------------------------------------------------------------------------------------------------------
export function needsYouNowCard(d: Detail, dir: Directory) {
  const f = d.festival;
  const items: string[] = [];
  for (const i of d.incidents.filter(x => x.status === 'open').sort((a, b) => a.ackDueAt.localeCompare(b.ackDueAt))) {
    items.push(`<li class="fx-item" data-need="incident"><div><b>${e(label(incidentCategoryLabels, i.category))}${i.zone ? ' at ' + e(zoneName(f, i.zone)) : ''}</b>` +
      `<small>${e(label(severityLabels, i.severity))} · reported by ${e(nameOf(dir, i.reportedBy))} at ${time(i.reportedAt)} · answer by ${time(i.ackDueAt)}</small><p>${e(i.description)}</p></div>` +
      `<div class="fx-item-act">${postForm('/v1/festival/incidents/acknowledge', 'festival-incident-ack', hidden('incident', i.id) + hidden('version', String(i.version)) + hidden('note', 'Seen in the control room. Help is on the way.'), 'I have seen it (acknowledge)')}` +
      `<a href="${e(url(f, 'incidents', { incident: i.id }))}" data-opens-drawer>Open, escalate or resolve</a></div></li>`);
  }
  for (const z of d.board.filter(x => x.held || (x.last && !x.stale && x.last.level !== 'green'))) {
    items.push(`<li class="fx-item" data-need="zone"><div><b>${e(z.zone.name)}${z.held ? ' is held' : ' is ' + (z.last!.level === 'red' ? 'red' : 'amber')}</b>` +
      `<small>${z.last ? `${z.last.count} people (${z.last.percent}% of ${z.zone.capacity})${z.last.waitMinutes !== undefined ? ' · wait ' + z.last.waitMinutes + ' min' : ''} · counted at ${time(z.last.at)}` : ''}${z.held ? ' · ' + e(z.held.reason) : ''}</small></div>` +
      `<div class="fx-item-act"><a class="button" data-opens-drawer href="${e(url(f, 'crowd'))}">Take a queue action</a></div></li>`);
  }
  for (const s of d.shifts.filter(x => x.status === 'open' && x.day >= d.today && x.assignees.length < x.headcount).slice(0, 5)) {
    items.push(`<li class="fx-item" data-need="shift"><div><b>${e(postName(f, s.post))} needs ${s.headcount - s.assignees.length} more ${s.headcount - s.assignees.length === 1 ? 'person' : 'people'}</b>` +
      `<small>${e(dayLabel(s.day, d.today))} ${e(s.start)} to ${e(s.end)} · ${s.assignees.length} of ${s.headcount} on it</small></div>` +
      `<div class="fx-item-act"><a class="button btn-secondary" data-opens-drawer href="${e(url(f, 'shifts', { shift: s.id }))}">Put people on it</a></div></li>`);
  }
  for (const r of d.requests.filter(x => x.state === 'overdue')) items.push(`<li class="fx-item" data-need="cleaning"><div><b>Cleaning at ${e(r.areaName)} is overdue</b><small>${e(r.number)}</small></div><div class="fx-item-act"><a class="button btn-secondary" data-opens-drawer href="${e(url(f, 'sanitation'))}">Open cleaning requests</a></div></li>`);
  const body = items.length ? `<ol class="fx-list">${items.join('')}</ol>` : '<p>Nothing needs you right now. New incidents, red zones and empty shifts appear here as they come in.</p>';
  return card('needs-you', 'Festival is live · control room', items.length ? `${items.length} ${items.length === 1 ? 'thing needs' : 'things need'} you now` : 'All calm', body + zoneCards(d));
}
export function zoneCards(d: Detail) {
  if (!d.board.length) return '';
  return `<div class="fx-zones">${d.board.map(z => {
    const lvl = z.held ? 'red' : z.last && !z.stale ? z.last.level : 'none';
    const words = z.held ? 'Held: entry stopped' : z.last && !z.stale ? levelWords(z.last.level, z.last.percent) : z.last ? 'No recent count' : 'No count yet';
    return `<div class="fx-zone" data-level="${e(lvl)}"><b>${e(z.zone.name)}</b><small>${e(label(zoneKindLabels, z.zone.kind))} · holds ${z.zone.capacity}</small>${levelChip(lvl, words)}` +
      `<span>${z.last ? `${z.last.count} people · ${time(z.last.at)}${z.last.waitMinutes !== undefined ? ' · wait ' + z.last.waitMinutes + ' min' : ''}` : '&nbsp;'}</span></div>`;
  }).join('')}</div>`;
}

// ---- Plan: get it ready, send it, approve it, go live -------------------------------------------------------------------------------------
// The checks repeat the service's own submit checks (src/festival.ts readiness), so problems show before Submit; the service still decides.
export function planChecks(d: Detail) {
  const f = d.festival, s = d.settings;
  const lead = addDays(d.today, s.minLeadDays) <= f.startDay;
  const missingMarshal = f.processions.filter(p => !p.marshal);
  return [
    { id: 'zones', done: f.zones.length > 0, title: 'Add the zones', detail: f.zones.length ? f.zones.map(z => z.name).join(', ') : 'Gates, queues, halls and grounds people stand in, with how many each holds.', section: 'zones' },
    { id: 'contacts', done: f.contacts.length >= s.minContacts, title: 'Add control-room phone numbers', detail: f.contacts.length ? `${f.contacts.length} listed (at least ${s.minContacts})` : `At least ${s.minContacts}: the control room, medical aid.`, section: 'contacts' },
    ...(s.accessibleRouteRequired ? [{ id: 'routes', done: f.routes.some(r => r.stepFree), title: 'Add a step-free route', detail: f.routes.some(r => r.stepFree) ? f.routes.filter(r => r.stepFree).map(r => r.name).join(', ') : 'From a gate to the sanctum, for wheelchairs and the elderly.', section: 'routes' }] : []),
    ...(s.marshalRequired && f.processions.length ? [{ id: 'marshal', done: !missingMarshal.length, title: 'Give each procession a marshal', detail: missingMarshal.length ? 'No marshal yet: ' + missingMarshal.map(p => p.name).join(', ') : f.processions.map(p => p.name).join(', '), section: 'processions' }] : []),
    ...(s.accessibleShuttleRequired && f.shuttles.length ? [{ id: 'shuttle', done: f.shuttles.some(x => x.accessible), title: 'Make one shuttle accessible', detail: '', section: 'shuttles' }] : []),
    { id: 'lead', done: lead, title: `Send at least ${s.minLeadDays} days before the first day`, detail: lead ? `Send by ${dayLabel(addDays(f.startDay, -s.minLeadDays))}` : `Too late for ${dayLabel(f.startDay)}: move the dates, or ask the Executive Officer.`, section: '' },
  ];
}
export function planReadyCard(d: Detail, dir: Directory) {
  const f = d.festival, checks = planChecks(d), open = checks.filter(c => !c.done);
  const rows = checks.map(c => `<li data-check="${e(c.id)}:${c.done ? 'done' : 'todo'}"><span class="path-mark" data-mark="${c.done ? 'done' : 'now'}" aria-hidden="true">${c.done ? '✓' : '!'}</span>` +
    `<div><b>${e(c.title)}</b><small>${e(c.detail)}</small></div>${c.section && !c.done ? `<a class="button btn-secondary" data-opens-drawer href="${e(url(f, 'plan', { section: c.section }))}">Add</a>` : ''}</li>`).join('');
  const optional = `<p class="fx-optional">Optional: <a data-opens-drawer href="${e(url(f, 'plan', { section: 'processions' }))}">processions</a> · <a data-opens-drawer href="${e(url(f, 'plan', { section: 'gates' }))}">gate entry rates</a> · <a data-opens-drawer href="${e(url(f, 'plan', { section: 'meals' }))}">meals</a> · <a data-opens-drawer href="${e(url(f, 'plan', { section: 'counters' }))}">extra counters</a> · <a data-opens-drawer href="${e(url(f, 'plan', { section: 'shuttles' }))}">shuttles</a></p>`;
  const approvers = d.settings.planApproval ? `<div class="path-who"><b>Goes to</b><div class="person-grid">${cards(dir, dir.approverRoles, '', d.personId)}</div></div>` : '';
  const send = d.can.configure ? `<div class="path-act">${postForm('/v1/festival/plans/submit', 'festival-submit', hidden('festival', f.id) + hidden('version', String(f.version)), d.settings.planApproval ? 'Send the plan for approval' : 'Mark the plan ready')}</div>` : '';
  return card('plan-ready', 'Draft plan · ' + (open.length ? `${open.length} thing${open.length === 1 ? '' : 's'} left` : 'ready to send'), 'Get the plan ready',
    `<ol class="fx-checks">${rows}</ol>${optional}${approvers}${send}${help(dir, d.personId)}`);
}
export function pendingCard(d: Detail, dir: Directory) {
  const f = d.festival, by = f.submittedBy ?? f.draftedBy;
  const summary = `<p class="ministry-facts">${e(datesLabel(f))} · ${f.zones.length} zones · ${f.processions.length} processions · ${f.contacts.length} control-room numbers · ${f.routes.filter(r => r.stepFree).length} step-free routes</p>`;
  const sender = dir.byId.get(by ?? '');
  const senderCard = sender ? personCard(sender, sender.roles[0] ?? 'module-supervisor', 'Sent by') : '';
  if (d.can.approve && by !== d.personId) {
    return card('approve', 'Festival plan · needs your decision', `Approve the plan for ${e(f.name)}`, `<div class="person-grid">${senderCard}</div>${summary}` +
      `<p>Approving lets the control room put people on shifts and go live from ${e(dayLabel(addDays(f.startDay, -d.settings.goLiveEarlyDays)))}.</p>` +
      `<div class="path-act decide-act">${postForm('/v1/festival/plans/decide', 'festival-plan-approve', hidden('festival', f.id) + hidden('version', String(f.version)) + hidden('decision', 'approve') +
        '<label>Note (you can change it) <input name="note" required minlength="5" maxlength="300" value="Plan checked. Approved." autocomplete="off"></label>', 'Approve the plan')}` +
      `<details class="decide-back"><summary>Send it back for changes instead</summary>${postForm('/v1/festival/plans/decide', 'festival-plan-return', hidden('festival', f.id) + hidden('version', String(f.version)) + hidden('decision', 'return') +
        '<label>What should change <input name="note" required minlength="5" maxlength="300" placeholder="For example: add a second medical aid number" autocomplete="off"></label>', 'Send back', true)}</details></div>` +
      `<p><a data-opens-drawer href="${e(url(f, 'plan', { section: 'zones' }))}">See the whole plan</a></p>`);
  }
  return card('waiting', 'Festival plan · with the approver', 'Waiting for approval', `${summary}<div class="path-who"><b>Who has it now</b><div class="person-grid">${cards(dir, dir.approverRoles, '', by)}</div></div>` +
    `<p class="path-wait"><b>While you wait</b> You can still fix the plan; a change sends it back to draft. Draft notices so they are ready to publish.</p>${help(dir, d.personId)}`);
}
export function approvedCard(d: Detail, dir: Directory) {
  const f = d.festival, from = addDays(f.startDay, -d.settings.goLiveEarlyDays), ready = d.today >= from;
  const unfilled = d.shifts.filter(s => s.status === 'open' && s.assignees.length < s.headcount).length;
  const live = d.can.control ? `<div class="path-act">${ready ? postForm('/v1/festival/plans/live', 'festival-live', hidden('festival', f.id) + hidden('version', String(f.version)), 'Go live now') : `<p>Go live opens on ${e(dayLabel(from))}.</p>`}</div>` : '';
  const shifts = d.can.control ? `<p class="fx-row"><a class="button btn-secondary" data-opens-drawer href="${e(url(f, 'shifts'))}">Put people on shifts</a><small>${d.shifts.length ? `${d.shifts.length} shifts · ${unfilled} not full yet` : 'No shifts yet. Crowd workers and volunteers see their post once they are on a shift.'}</small></p>` : '';
  return card('approved', 'Plan approved', d.can.control ? (ready ? 'Ready to go live' : 'Get the people ready') : 'Plan approved',
    `<p>${e(datesLabel(f))}. Approved by ${e(nameOf(dir, f.decision?.by))}.</p>${shifts}${live}${d.can.control ? '' : `<div class="path-who"><b>Runs the control room</b><div class="person-grid">${cards(dir, dir.controlRoles, '')}</div></div>`}${help(dir, d.personId)}`);
}
export function liveSummaryCard(d: Detail, dir: Directory) {
  const red = d.board.filter(z => z.last && !z.stale && z.last.level === 'red').length, open = d.incidents.filter(i => i.status !== 'resolved').length;
  return card('live', 'Festival is live', red || open ? `${red} red zone${red === 1 ? '' : 's'} · ${open} open incident${open === 1 ? '' : 's'}` : 'All calm',
    `<div class="path-who"><b>Runs the control room</b><div class="person-grid">${cards(dir, dir.controlRoles, '')}</div></div>${zoneCards(d)}`);
}
export function closedCard(d: Detail, dir: Directory, review: { status: string } | null) {
  const f = d.festival;
  const state = !review ? 'Not written yet' : review.status === 'pending' ? 'With the approver' : review.status === 'approved' ? 'Approved' : review.status === 'returned' ? 'Sent back for changes' : 'Draft';
  const who = !review || review.status === 'draft' || review.status === 'returned' ? dir.configureRoles : dir.approverRoles;
  return card('closed', 'Festival closed · after-action review', `Review: ${e(state)}`,
    `<p>Write what went well and what did not, with findings and who fixes each. ${d.settings.planApproval ? 'A different person approves it.' : ''}</p>` +
    `<div class="path-who"><b>${review?.status === 'pending' ? 'Who has it now' : 'Who writes it'}</b><div class="person-grid">${cards(dir, who, '')}</div></div>` +
    `<div class="path-act"><a class="button path-action" data-opens-drawer href="${e(url(f, 'review'))}" data-festival-review>${review ? 'Open the review' : 'Write the review'} →</a></div>${help(dir, d.personId)}`);
}
