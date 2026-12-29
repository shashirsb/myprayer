// Calendar and rituals, redesigned for frontline staff (UI only). These helpers turn what src/rituals.ts already returns into one guided card
// per screen: what the screen is for, the one next step, who has it (name, role, Call), and who to ring when stuck. Every form posts to the
// same endpoint with the same fields as before; nothing here decides or checks anything the services do not.
import { escapeHtml } from './drawer.ts';
import { personCard, phoneHref, phoneText, roleEmptyCard } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import { addDays } from './hospitality-core.ts';
import { roleLabel } from './module-milestones.ts';

const e = escapeHtml;
// People at the temple, by role (from the roster) and by person id (to turn a priest id into a name and phone).
export type RitualPeople = { roles: People; byId: Map<string, Person & { role: string }> };
export const noPeople: RitualPeople = { roles: {}, byId: new Map() };
export function ritualPeople(roles: People): RitualPeople {
  const byId = new Map<string, Person & { role: string }>();
  for (const [role, list] of Object.entries(roles)) for (const p of list) if (p.personId && !byId.has(p.personId)) byId.set(p.personId, { ...p, role });
  return { roles, byId };
}
// The roles this module's screens name: who schedules, who performs, who sets up the calendar, who records and verifies qualifications.
export const ritualRoles = ['rituals-administrator', 'ritual-lead', 'ritual-worker', 'executive-officer', 'module-supervisor', 'access-administrator', 'accountant'];
// Ministry roles a temple page may name (the temple's own registry officers): they propose and approve the statewide panchanga.
export const ritualMinistryRoles = ['registry-operator', 'registry-approver'];

export const nameOf = (people: RitualPeople, id?: string | null) => id ? people.byId.get(id)?.name ?? id : '';
// A person in one line: name, then a Call link when the roster has a work mobile.
export function personInline(people: RitualPeople, id: string, you?: string) {
  const p = people.byId.get(id);
  const name = e(p?.name ?? id) + (id === you ? ' (you)' : '');
  return p?.phone && id !== you ? `${name} <a class="ritual-call" href="${e(phoneHref(p.phone))}">☎ ${e(phoneText(p.phone))}</a>` : name;
}
const first = (people: RitualPeople, role: string, not?: string) => people.roles[role]?.find(p => p.personId !== not && !p.you) ?? null;
export function roleCard(people: RitualPeople, role: string, heading?: string, not?: string) {
  // Someone else first; the viewer's own card ("you") rather than "Nobody yet" when they hold the role alone.
  const p = first(people, role, not) ?? people.roles[role]?.find(x => x.you && x.personId !== not) ?? null;
  return p ? personCard(p, role, heading) : roleEmptyCard(role, heading);
}

export const longDay = (day: string) => new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'));
export const dayLabel = (day: string, today: string) => day === today ? 'Today' : day === addDays(today, 1) ? 'Tomorrow' : day === addDays(today, -1) ? 'Yesterday'
  : new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'));

// "Need help?": who to ring, when, and what to say. There is no ticket desk for staff yet, so the path is a phone call.
export function helpBox(people: RitualPeople, roles: string[], when: string, you?: string) {
  const holder = roles.map(r => ({ r, p: first(people, r, you) })).find(x => x.p);
  const who = holder?.p ? `Call <strong>${e(holder.p.name)}</strong> (${e(roleLabel(holder.r))})${holder.p.phone ? ` on <a href="${e(phoneHref(holder.p.phone))}">${e(phoneText(holder.p.phone))}</a>` : ''}`
    : `Ask the ${e(roleLabel(roles[0]))} (nobody holds the role on the roster yet; the Executive Officer can add one)`;
  return `<details class="path-help ritual-help"><summary>Need help?</summary><p>${who} ${e(when)}</p><p>Say the seva, the day and the time, and read out any message on the screen. There is no ticket desk for staff yet; a phone call is the way.</p></details>`;
}

type Row = { id: string; number: string; day: string; start: string; end: string; itemName: string; location?: string; status: string; overdue: boolean; priestId?: string };
type TodayView = { today: string; full: boolean; personId: string; occurrences: Row[]; overdue: Row[]; can: { schedule: boolean; blackout: boolean; fulfil: boolean; configure: boolean } };
export type Mode = 'lead' | 'priest' | 'setup' | 'reader';
export const modeOf = (v: Pick<TodayView, 'full' | 'can'>): Mode => v.can.schedule ? 'lead' : !v.full && v.can.fulfil ? 'priest' : v.can.configure ? 'setup' : v.can.fulfil ? 'priest' : 'reader';

// One ritual as a scannable row: when, what, who performs it, its state in words, and at most one button.
function row(o: Row, v: TodayView, people: RitualPeople, mode: Mode, href: (id: string) => string) {
  const mine = o.priestId === v.personId;
  const past = o.day < v.today;
  const state = o.status === 'fulfilled' ? ['done', 'Performed'] : o.status === 'cancelled' ? ['off', 'Cancelled'] : o.overdue ? ['late', 'Not recorded yet']
    : !o.priestId ? ['open', 'No priest yet'] : ['ok', mine && mode === 'priest' ? 'Yours' : 'Priest assigned'];
  let action = '';
  if (o.status === 'scheduled') {
    if (mode === 'lead' && !o.priestId) action = `<a class="button ritual-go" data-opens-drawer href="${e(href(o.id))}" data-ritual-action="assign">Assign a priest</a>`;
    else if ((mode === 'lead' || mine) && (o.overdue || past)) action = `<a class="button ritual-go" data-opens-drawer href="${e(href(o.id))}" data-ritual-action="record">Record as performed</a>`;
    else if (mine && o.day === v.today) action = `<a class="button ritual-go" data-opens-drawer href="${e(href(o.id))}" data-ritual-action="record">Open to record</a>`;
    else action = `<a class="ritual-open" data-opens-drawer href="${e(href(o.id))}">Open</a>`;
  } else action = `<a class="ritual-open" data-opens-drawer href="${e(href(o.id))}">Open</a>`;
  const priest = o.priestId ? `<span class="ritual-priest">${o.status === 'fulfilled' ? 'Performed by' : 'Priest'}: ${personInline(people, o.priestId, v.personId)}</span>`
    : '<span class="ritual-priest muted">Priest: not chosen yet</span>';
  return `<li class="ritual-row" data-ritual-row="${e(o.number)}:${state[0]}"><div class="ritual-when"><b>${e(dayLabel(o.day, v.today))}</b><span>${e(o.start)}–${e(o.end)}</span></div>` +
    `<div class="ritual-what"><strong>${e(o.itemName)}</strong>${o.location ? `<small>${e(o.location)}</small>` : ''}${priest}</div>` +
    `<div class="ritual-state"><span class="ritual-tag" data-tag="${state[0]}">${e(state[1])}</span>${action}</div></li>`;
}

// The top of the ritual calendar: what this page is for, the counts that matter, and the next rituals, each with its one step.
export function todayCard(v: TodayView, people: RitualPeople, href: (id: string) => string, scheduleHref: string) {
  const mode = modeOf(v);
  const horizon = addDays(v.today, 1);
  const shown = v.occurrences.filter(o => o.status === 'scheduled' && !o.overdue);
  const soon = shown.filter(o => o.day <= horizon);
  const list = [...v.overdue, ...(soon.length ? soon : shown.slice(0, 3))].filter((o, i, all) => all.findIndex(x => x.id === o.id) === i);
  const noPriest = shown.filter(o => !o.priestId).length;
  const lead = mode === 'lead' ? 'Plan the rituals, give each one a priest, and make sure each is recorded when it is done.'
    : mode === 'priest' ? 'These are the rituals given to you. Perform each one, then record it here.'
    : mode === 'setup' ? 'You keep the calendar ready: blackout days, the panchanga and what each seva needs. The ritual lead plans the rituals.'
    : 'Rituals planned at the temple and who performs them.';
  const counts = [
    v.overdue.length ? `<span data-count="late"><b>${v.overdue.length}</b> not recorded yet</span>` : '',
    `<span data-count="soon"><b>${soon.length}</b> today and tomorrow</span>`,
    mode !== 'priest' && noPriest ? `<span data-count="open"><b>${noPriest}</b> without a priest</span>` : '',
    `<span data-count="ahead"><b>${shown.length}</b> still to come</span>`,
  ].filter(Boolean).join('');
  const heading = v.overdue.length ? 'Needs you first' : soon.length ? 'Today and tomorrow' : list.length ? 'Coming up' : '';
  const empty = mode === 'lead' ? 'Nothing planned yet. Schedule the first seva; you can repeat it daily, weekly, on a festival or on a tithi.'
    : mode === 'priest' ? 'No ritual is given to you in these days. The ritual lead will give you one; you will see it here and in Notifications.'
    : 'Nothing planned in these days.';
  const next = mode === 'lead' ? `<a class="button ritual-primary" data-opens-drawer href="${e(scheduleHref)}" data-new-ritual>Schedule a seva</a>` : '';
  const help = mode === 'priest' ? helpBox(people, ['ritual-lead', 'executive-officer'], 'if a ritual looks wrong, clashes with another, or you cannot perform it.', v.personId)
    : mode === 'lead' ? helpBox(people, ['executive-officer'], 'if a seva you need is missing, a priest is not on the roster, or a ritual must be cancelled with bookings.', v.personId)
    : helpBox(people, ['ritual-lead', 'executive-officer'], 'about a ritual or a priest.', v.personId);
  return `<div class="eticket-path ritual-today" data-ritual-today="${mode}"><header class="path-top"><div><span class="path-kicker">Ritual calendar</span><p class="path-lead">${e(lead)}</p></div>${next}</header>` +
    `<p class="ritual-counts">${counts}</p>` + (list.length ? `<p class="ritual-h">${e(heading)}</p><ol class="ritual-rows">${list.map(o => row(o, v, people, mode, href)).join('')}</ol>` : `<p class="ritual-empty">${e(empty)}</p>`) +
    help + '</div>';
}

// "More tools": every other screen of the module, as plain words with one line on what it is for. Links keep their data attributes.
export function toolsGrid(tools: { href: string; label: string; does: string; attrs: string; drawer?: boolean }[]) {
  if (!tools.length) return '';
  return `<div class="ritual-tools" role="navigation" aria-label="More tools"><p class="ritual-h">More tools</p><ul>${tools.map(t =>
    `<li><a ${t.drawer === false ? '' : 'data-opens-drawer '}href="${e(t.href)}" ${t.attrs}><b>${e(t.label)}</b><small>${e(t.does)}</small></a></li>`).join('')}</ul></div>`;
}

// The "after it is saved, who has it" line under a form.
export const nextLine = (text: string) => `<p class="ritual-next"><b>What happens next</b> ${text}</p>`;
export const moreDetails = (label: string, body: string, attrs = '') => body ? `<details class="path-more ritual-more"${attrs}><summary>${e(label)}</summary><div class="path-more-body">${body}</div></details>` : '';
