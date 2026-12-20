// Assets and maintenance (module 8) as guided cards, in the same shape as the "Open e-ticketing" path (src/eticket-path.ts): one stop open
// at a time, the person who acts next by name, role and work mobile (Call and Copy), what to do while waiting, a "Need help?" call path,
// and every fact, table and history under "More details". Presentation only: the forms inside are the same forms, posting the same fields
// to the same endpoints (src/assets.ts authorizes and decides everything); these helpers only choose what to show first.
import { escapeHtml } from './drawer.ts';
import { personCard, phoneText, roleEmptyCard } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import { roleLabel } from './module-milestones.ts';
import { allRoles, isMinistryRole } from './roles.ts';

const e = escapeHtml;
export type AssetPeople = Record<string, (Person & { personId?: string })[]>;
// The roles module 8 names on its cards (looked up once per page, read-only).
// Every temple role: custodians, reporters and assignees can hold any of them (roles listed first win the label on a card).
export const assetRoles = ['asset-custodian', 'asset-valuer', 'maintenance-supervisor', 'maintenance-worker', 'works-contractor', 'works-certifier', 'executive-officer',
  ...allRoles().filter(r => !isMinistryRole(r))].filter((r, i, all) => all.indexOf(r) === i);

const phoneHref = (phone: string) => 'tel:' + (phone.startsWith('+') ? phone : '+91' + phone.replace(/\D/g, ''));
// A person on the roster by their person id (login as a fallback for older records).
export function who(people: AssetPeople | undefined, personId: string | undefined | null): (Person & { role?: string }) | undefined {
  if (!people || !personId) return undefined;
  for (const [role, list] of Object.entries(people)) {
    const p = list.find(x => x.personId === personId || x.login === personId);
    if (p) return { ...p, role };
  }
  return undefined;
}
// Name for a person id in lists and sentences; the id itself only when the roster does not know the person.
// A worker or contractor without the roster (an empty lookup) sees "temple staff" instead of a sign-in id (laptop audit 20 Dec).
// `limited` marks a contractor's lookup: only the people who give out and sign off repairs are named; everyone else is "temple staff".
export const nameOf = (people: AssetPeople | undefined, personId: string | undefined | null) => personId ? who(people, personId)?.name ?? (people && (!Object.keys(people).length || 'limited' in people) ? 'temple staff' : personId) : '';
export function personOrId(people: AssetPeople | undefined, personId: string, role: string, heading?: string) {
  const p = who(people, personId);
  return p ? personCard(p, role, heading) : `<div class="person-card person-empty" data-person-role="${e(role)}">${heading ? `<b class="person-heading">${e(heading)}</b>` : ''}` +
    `<div class="person-row"><span class="person-avatar" aria-hidden="true">?</span><div><strong>${e(roleLabel(role))}</strong><small>Name not shown to you</small></div></div></div>`;
}
// The roles of a step that someone holds at this temple; the first role alone when nobody holds any (one "Nobody yet" card).
export function heldRoles(people: AssetPeople | undefined, roles: string[], skip?: string[]) {
  const held = roles.filter(r => (people?.[r] ?? []).some(p => !skip?.includes(p.personId ?? '') && !skip?.includes(p.login ?? '')));
  return held.length ? held : roles.slice(0, 1);
}
// Who gives out repairs: the maintenance administrator (MA-1), or a maintenance supervisor where one is still on the roster.
export const giverRoles = ['maintenance-administrator', 'maintenance-supervisor'];
function roleCards(people: AssetPeople | undefined, roles: string[], heading?: string, skip?: string) {
  return roles.flatMap(role => {
    const list = (people?.[role] ?? []).filter(p => !skip || (p.personId !== skip && p.login !== skip));
    return list.length ? list.slice(0, 2).map(p => personCard(p, role, heading)) : [roleEmptyCard(role, heading)];
  }).join('');
}

export type StopState = 'done' | 'now' | 'waiting' | 'later';
export type GuideStop = {
  id: string; title: string; state: StopState; detail: string; status?: string;
  // Who acts: named people (person id + role) first, else every holder of the roles.
  people?: { personId: string; role: string }[]; roles?: string[]; mine: boolean;
  act?: string; wait?: string; heading?: string;
};
function helpLine(people: AssetPeople | undefined, roles: string[], me?: string) {
  const first = roles.map(r => (people?.[r] ?? []).find(p => p.personId !== me && !p.you)).find(Boolean);
  const call = first ? `Call ${e(first.name)}${first.phone ? ` on <a href="${e(phoneHref(first.phone))}">${e(phoneText(first.phone))}</a>` : ''} (${e(roleLabel(roles.find(r => people?.[r]?.includes(first)) ?? roles[0]))}).`
    : 'Nobody holds the maintenance administrator role yet. Ask your Executive Officer who to call.';
  return `<details class="path-help"><summary>Need help?</summary><p>${call} Say which asset and which step you are on.</p><p>There is no ticket desk for staff yet; a phone call is the way.</p></details>`;
}
// One guided card: a kicker, a plain lead sentence, the progress bar, the stops (only the current one open), and "More details".
export function guideCard(o: { kicker: string; lead: string; stops: GuideStop[]; people?: AssetPeople; me?: string; helpRoles?: string[]; more?: string; moreLabel?: string; attr: string }) {
  const { stops, people } = o;
  const current = stops.find(s => s.state === 'now' || s.state === 'waiting') ?? stops[stops.length - 1];
  const done = stops.filter(s => s.state === 'done').length;
  const bar = `<div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${stops.length}" aria-valuenow="${done}" aria-label="${done} of ${stops.length} steps done">` +
    stops.map(s => `<span data-mark="${s.state}"></span>`).join('') + '</div>';
  const items = stops.map((s, i) => {
    const mark = s.state === 'done' ? '✓' : s.state === 'waiting' ? '◷' : String(i + 1);
    const head = `<span class="path-mark" data-mark="${s.state}" aria-hidden="true">${mark}</span>`;
    if (s !== current) return `<li data-stop="${e(s.id)}:${s.state}">${head}<div class="path-row"><b>${e(s.title)}</b><small>${e(s.status ?? (s.state === 'later' ? (s.roles ?? []).map(roleLabel).join(' or ') : ''))}</small></div></li>`;
    const eyebrow = s.state === 'done' ? 'Done' : s.mine ? 'Your turn' : s.state === 'waiting' ? 'Waiting on' : 'Someone else’s turn';
    const body = [`<div class="path-head"><span class="path-eyebrow">${e(eyebrow)}</span><h3>${e(s.title)}</h3><p>${e(s.detail)}</p></div>`];
    const cards = (s.people ?? []).map(p => personOrId(people, p.personId, p.role)).join('') || (s.roles?.length ? roleCards(people, s.roles, undefined, s.mine ? o.me : undefined) : '');
    if (cards && (!s.mine || s.people?.length)) body.push(`<div class="path-who"><b>${e(s.heading ?? (s.mine ? 'With' : 'Whose turn'))}</b><div class="person-grid">${cards}</div></div>`);
    if (s.act) body.push(`<div class="path-act">${s.act}</div>`);
    if (s.wait) body.push(`<p class="path-wait"><b>While you wait</b> ${s.wait}</p>`);
    if (s.state !== 'done') body.push(helpLine(people, o.helpRoles ?? giverRoles, o.me));
    return `<li class="path-now" data-stop="${e(s.id)}:${s.state}" aria-current="step">${head}<div class="path-open">${body.join('')}</div></li>`;
  }).join('');
  const more = o.more ? `<details class="path-more"><summary>${e(o.moreLabel ?? 'More details')}</summary><div class="path-more-body">${o.more}</div></details>` : '';
  return `<section class="eticket-path assets-path" ${o.attr}="${e(current.id)}:${e(current.state)}"><header class="path-top"><div><span class="path-kicker">${e(o.kicker)}</span><p class="path-lead">${e(o.lead)}</p></div>` +
    `<span class="path-count"><strong>${done}</strong>/${stops.length} done</span></header>${bar}<ol class="path-stops">${items}</ol>${more}</section>`;
}
// A card with no stops: one sentence on what this is, the one action for the viewer, the people involved, and "More details".
export function taskCard(o: { kicker: string; title: string; detail: string; eyebrow: string; act?: string; cards?: string; cardsHeading?: string; wait?: string; help?: string; more?: string; moreLabel?: string; attr: string }) {
  const more = o.more ? `<details class="path-more"><summary>${e(o.moreLabel ?? 'More details')}</summary><div class="path-more-body">${o.more}</div></details>` : '';
  return `<section class="eticket-path assets-path assets-task" ${o.attr}><span class="path-kicker">${e(o.kicker)}</span><div class="path-open"><div class="path-head"><span class="path-eyebrow">${e(o.eyebrow)}</span>` +
    `<h3>${e(o.title)}</h3><p>${e(o.detail)}</p></div>${o.cards ? `<div class="path-who"><b>${e(o.cardsHeading ?? 'People')}</b><div class="person-grid">${o.cards}</div></div>` : ''}` +
    `${o.act ? `<div class="path-act">${o.act}</div>` : ''}${o.wait ? `<p class="path-wait"><b>While you wait</b> ${o.wait}</p>` : ''}${o.help ?? ''}</div>${more}</section>`;
}
export const help = (people: AssetPeople | undefined, roles: string[], me?: string) => helpLine(people, roles, me);
export const cardsFor = roleCards;

// The repair of one work order as four stops: report, give to someone, repair with photos, sign off by a different person.
type Order = { status: string; overdue?: boolean; dueBy: string; fault: { reportedBy: string; reportedRole: string; reportedAt: string; severity: string };
  assignee?: { personId: string; role: string; kind: string; assignedBy: string; at: string } | null; repair?: { by: string; at: string } | null; signOff?: { by: string; role: string } | null; reworks: unknown[] };
type OrderCan = { assign: boolean; repair: boolean; signOff: boolean; signOffHeld: boolean };
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
export function repairStops(w: Order, can: OrderCan, people: AssetPeople | undefined, forms: { assign?: string; reassign?: string; repair?: string; signOff?: string; held?: string }): GuideStop[] {
  const st = w.status;
  const assigneeRole = w.assignee?.role ?? 'maintenance-worker';
  const assigneeName = nameOf(people, w.assignee?.personId);
  const report: GuideStop = { id: 'report', title: 'Fault reported', state: 'done', mine: false, detail: '', status: `${nameOf(people, w.fault.reportedBy)} · ${day(w.fault.reportedAt)}` };
  const assign: GuideStop = { id: 'assign', title: st === 'reported' ? 'Give the repair to a worker' : 'Repair given to ' + assigneeName, mine: can.assign && st === 'reported',
    state: st === 'reported' ? 'now' : 'done', roles: heldRoles(people, giverRoles), heading: 'Who gives out repairs',
    detail: 'The maintenance administrator picks a temple maintenance worker or a contractor. Only that person then sees this repair.',
    status: st === 'reported' || !w.assignee ? undefined : `By ${nameOf(people, w.assignee.assignedBy)} · ${day(w.assignee.at)}`, act: st === 'reported' ? forms.assign : undefined,
    wait: st === 'reported' && !can.assign ? 'Keep people away from the faulty equipment. If it is unsafe, call the maintenance administrator now.' : undefined };
  const repair: GuideStop = { id: 'repair', title: st === 'assigned' ? 'Do the repair and send photos' : st === 'reported' ? 'Repair it with a photo' : 'Repaired', mine: can.repair,
    state: st === 'assigned' ? 'now' : st === 'reported' ? 'later' : 'done', roles: ['maintenance-worker', 'works-contractor'],
    people: w.assignee ? [can.repair ? { personId: w.assignee.assignedBy, role: heldRoles(people, giverRoles)[0] } : { personId: w.assignee.personId, role: assigneeRole }] : undefined, heading: can.repair ? 'Given to you by' : 'Working on it',
    detail: can.repair ? `Fix it, take at least one photo of the finished work, and write what you did. Due by ${day(w.dueBy)}.`
      : `${assigneeName || 'The worker'} fixes it and records the work with photos. Due by ${day(w.dueBy)}${w.overdue ? ' (overdue)' : ''}.`,
    status: st === 'reported' ? undefined : st === 'assigned' ? (w.reworks.length ? 'Sent back for rework' : 'In progress') : `${nameOf(people, w.repair?.by)}${w.repair ? ' · ' + day(w.repair.at) : ''}`,
    act: st === 'assigned' ? (forms.repair ?? '') + (forms.reassign ? `<details class="decide-back"><summary>Give this repair to someone else</summary>${forms.reassign}</details>` : '') || undefined : undefined,
    wait: st === 'assigned' && !can.repair ? `Call ${e(assigneeName || 'the worker')} if nothing has changed by ${e(day(w.dueBy))}.` : undefined };
  // RS-1: a works certifier who neither repaired it nor gave it out; when none is left, the Executive Officer.
  const skip = [w.repair?.by, w.assignee?.personId, w.assignee?.assignedBy].filter((x): x is string => !!x);
  const certifiers = (people?.['works-certifier'] ?? []).filter(p => !skip.includes(p.personId ?? '') && !skip.includes(p.login ?? ''));
  const signRoles = certifiers.length ? ['works-certifier'] : ['executive-officer'];
  const sign: GuideStop = { id: 'sign', title: st === 'closed' ? 'Signed off and closed' : 'Check the repair and sign off', mine: can.signOff,
    state: st === 'repaired' ? (can.signOff ? 'now' : 'waiting') : st === 'closed' ? 'done' : 'later', roles: signRoles, heading: can.signOff ? 'Repaired by' : 'Waiting on',
    people: can.signOff && w.repair ? [{ personId: w.repair.by, role: assigneeRole }] : undefined,
    detail: st === 'closed' ? `Signed off by ${nameOf(people, w.signOff?.by)}. The asset is back in service.`
      : can.signOff ? 'Look at the repair and its photos. Sign off to close it, or send it back if it is not right. You cannot sign off your own repair.'
      : signRoles[0] === 'executive-officer' ? 'The Executive Officer checks it and signs it off, because the person who gave it out may not. Then the order closes and the asset is back in service.'
      : 'A works certifier who did not do the repair and did not give it out checks it and signs it off. Then the order closes and the asset is back in service.',
    status: st === 'closed' ? nameOf(people, w.signOff?.by) : undefined, act: st === 'repaired' ? (forms.signOff ?? forms.held) : undefined };
  return [report, assign, repair, sign];
}
