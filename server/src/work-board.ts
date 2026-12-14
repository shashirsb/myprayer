// "Today board": the top of a module page for frontline staff, built from the "Open e-ticketing" parts (src/eticket-path.ts): a kicker and
// one plain sentence, one primary action, today's work as cards with one or two buttons each, the people who check or approve the work as
// person cards (name, role, Call and Copy), a "Need help?" call path, and the page as it was under "More details".
// Presentation only: every button opens an existing drawer or posts an existing form to the same endpoint with the same fields.
import { escapeHtml } from './drawer.ts';
import { personCard, phoneText, roleEmptyCard } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import { roleLabel } from './module-milestones.ts';

const e = escapeHtml;
export type Tone = 'ok' | 'warn' | 'wait' | 'neutral' | 'danger';
// One piece of work: what it is (title), the facts that identify it (meta), its state in words (status), and the button(s) for it.
export type WorkItem = { title: string; meta?: string; status?: { label: string; tone: Tone }; actions?: string; attr?: string; note?: string };
export type WorkGroup = { title: string; hint?: string; items: WorkItem[]; empty?: string; attr?: string; limit?: number };

export const statusTag = (s: { label: string; tone: Tone }) => `<span class="work-status" data-tone="${s.tone}">${e(s.label)}</span>`;
export function workItem(i: WorkItem) {
  return `<li class="work-item"${i.attr ? ' ' + i.attr : ''}><div class="work-item-main"><b>${e(i.title)}</b>${i.meta ? `<small>${e(i.meta)}</small>` : ''}` +
    `${i.note ? `<small class="work-note">${e(i.note)}</small>` : ''}</div>${i.status ? statusTag(i.status) : ''}${i.actions ? `<div class="work-actions">${i.actions}</div>` : ''}</li>`;
}
export function workGroup(g: WorkGroup) {
  const shown = g.limit ? g.items.slice(0, g.limit) : g.items;
  const rest = g.items.length - shown.length;
  return `<section class="work-group"${g.attr ? ' ' + g.attr : ''}><h3>${e(g.title)} <span class="work-count">${g.items.length}</span></h3>${g.hint ? `<p class="work-hint">${e(g.hint)}</p>` : ''}` +
    (shown.length ? `<ul class="work-list">${shown.map(workItem).join('')}</ul>` : `<p class="work-empty">${e(g.empty ?? 'Nothing here right now.')}</p>`) +
    (rest > 0 ? `<p class="work-hint">${rest} more under More details.</p>` : '') + '</section>';
}
// A link styled as the board's main button, or a secondary one. `drawer`: opens in the side drawer as the page's own links do.
export const workButton = (label: string, href: string, o: { secondary?: boolean; drawer?: boolean; attr?: string } = {}) =>
  `<a class="button work-button${o.secondary ? ' btn-secondary' : ''}" href="${e(href)}"${o.drawer === false ? '' : ' data-opens-drawer'}${o.attr ? ' ' + o.attr : ''}>${e(label)}</a>`;

// People who check, approve or help with this work: one card per holder (at most three per role), or "Nobody yet" for an empty role.
export function peopleCards(heading: string, roles: string[], people: People, o: { skipYou?: boolean } = {}) {
  const cards = [...new Set(roles)].flatMap(role => {
    const holders = (people[role] ?? []).filter(p => !(o.skipYou && p.you));
    return holders.length ? holders.slice(0, 3).map(p => personCard(p, role)) : (o.skipYou && people[role]?.length ? [] : [roleEmptyCard(role)]);
  });
  return cards.length ? `<div class="path-who work-people"><b>${e(heading)}</b><div class="person-grid">${cards.join('')}</div></div>` : '';
}
// Who to call when stuck: the first person (not the viewer) holding one of the roles, by name and phone.
export function needHelp(roles: string[], people: People, what: string) {
  const first = roles.map(r => ({ role: r, p: people[r]?.find(p => !p.you) })).find(x => x.p);
  const call = first ? `Call ${e(first.p!.name)} (${e(roleLabel(first.role))})${first.p!.phone ? ` on <a href="tel:+91${e(first.p!.phone.replace(/\D/g, '').slice(-10))}">${e(phoneText(first.p!.phone))}</a>` : ''}.`
    : 'Nobody holds the role that can help yet. Ask your Executive Officer who to call.';
  return `<details class="path-help work-help"><summary>Need help?</summary><p>${e(what)} ${call}</p><p>Say which temple you are calling about and what you were trying to do. There is no ticket desk for staff yet; a phone call is the way.</p></details>`;
}
// A one-line result or next step shown at the top of a drawer: done (green), next (gold), waiting (striped).
export function signpost(kind: 'done' | 'next' | 'wait' | 'stop', title: string, text?: string, extra = '') {
  return `<div class="work-signpost" data-signpost="${kind}"><b>${e(title)}</b>${text ? `<p>${e(text)}</p>` : ''}${extra}</div>`;
}
export const moreDetails = (label: string, html: string, attr = '') => html ? `<details class="path-more work-more"${attr ? ' ' + attr : ''}><summary>${e(label)}</summary><div class="path-more-body">${html}</div></details>` : '';

export type Board = { kicker: string; lead: string; primary?: string; groups?: WorkGroup[]; top?: string; people?: string; help?: string; attr?: string };
// The board itself. The page keeps its own body; callers put it under moreDetails() after the board.
export function workBoard(b: Board) {
  return `<section class="work-board"${b.attr ? ' ' + b.attr : ''}><header class="work-top"><span class="path-kicker">${e(b.kicker)}</span><p class="work-lead">${e(b.lead)}</p>` +
    (b.primary ? `<div class="work-primary">${b.primary}</div>` : '') + '</header>' + (b.top ?? '') + (b.groups ?? []).map(workGroup).join('') + (b.people ?? '') + (b.help ?? '') + '</section>';
}

// A person's name for a login or person id the page shows (proposed by, cleaned by, assigned to). Unknown ids read "a colleague": the id
// itself stays in the record under More details.
export function nameOf(people: People, id?: string | null, you?: string) {
  if (!id) return '';
  if (id === you) return 'you';
  const p = Object.values(people).flat().find(x => x.login === id);
  return p ? p.name : 'a colleague';
}
export function personFor(people: People, id?: string | null): { person: Person; role: string } | null {
  if (!id) return null;
  for (const [role, list] of Object.entries(people)) { const p = list.find(x => x.login === id); if (p) return { person: p, role }; }
  return null;
}
// A short date in words for staff: "Today", "Tomorrow", or "Wed 16 Dec".
export function dayWords(day: string, today: string) {
  if (day === today) return 'today';
  const t = new Date(today + 'T00:00:00Z'), d = new Date(day + 'T00:00:00Z');
  const diff = Math.round((d.getTime() - t.getTime()) / 86_400_000);
  if (diff === 1) return 'tomorrow';
  if (diff === -1) return 'yesterday';
  return d.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
}
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

// A setup path: numbered steps in the order the work has to happen. Each step says what exists already (summary) and holds the existing
// form; the first unfinished step is open. `optional` steps never block the ones after them.
export type SetupStep = { title: string; done: boolean; summary?: string; body: string; optional?: boolean; attr?: string };
export function setupSteps(steps: SetupStep[], intro?: string) {
  const now = steps.findIndex(s => !s.done && !s.optional);
  return `<section class="work-board work-setup" data-setup-steps>${intro ? `<p class="work-lead">${e(intro)}</p>` : ''}<ol class="setup-steps">${steps.map((s, i) =>
    `<li data-step-state="${s.done ? 'done' : i === now ? 'now' : s.optional ? 'optional' : 'later'}"${s.attr ? ' ' + s.attr : ''}><details${i === now ? ' open' : ''}>` +
    `<summary><span class="setup-mark">${s.done ? '✓' : i + 1}</span><span><b>${e(s.title)}</b>${s.optional ? ' <i class="setup-optional">(when needed)</i>' : ''}${s.summary ? `<small>${e(s.summary)}</small>` : ''}</span></summary>` +
    `<div class="setup-body">${s.body}</div></details></li>`).join('')}</ol></section>`;
}
