// Temple institutions (module 19) in the E-tickets and Donations look: "Temple institutions today" is a list of jobs for the person, the decisions that wait for
// them (with the name of whoever asked), who each of their own requests waits for (by name), four numbers, the six services and the people. Presentation only:
// every button opens a full page that holds the same form, and every form posts the same fields to the same endpoints (src/institutional*.ts authorize and decide
// everything). The same list feeds the bell (src/workload.ts), so the module page, the item page and the bell always agree on who must decide what.
//
// Approvals: whoever may decide an item (the EO of an EO-final temple, or the person holding the approval power) sees the decision on this page, on the item's own
// page and in the bell. The person who asked never decides their own request, except the Executive Officer, whose own request is approved at once and marked.
import { escapeHtml } from './drawer.ts';
import { chip } from './layout.ts';
import { card, btn, dark, job, tile, plural } from './amenities-board.ts';
import { phoneText } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import { roleLabel } from './module-milestones.ts';
import { instRoles, nameOf, roleWords, serviceName } from './institutional-guide.ts';
import type { WorkItem } from './institutional-guide.ts';

const e = escapeHtml;
export const institutionsHome = '/temple/institutions';
export type InstWork = { mine: WorkItem[]; waiting: WorkItem[] };

// The EO first, then whoever else holds the approving role, never the viewer: "Waiting for K. Rao (EO)".
export function approverWords(people: People, roles: string[] = ['executive-officer', 'appointed-administrator']) {
  const found = roles.flatMap(r => (people[r] ?? []).filter(p => !p.you).map(p => ({ p, r })));
  const names = [...new Map(found.map(x => [x.p.name, x])).values()].slice(0, 2);
  if (!names.length) return 'the Executive Officer';
  return names.map(({ p, r }) => p.name + (r === 'executive-officer' ? ' (EO)' : '')).join(' or ');
}
export const askedBy = (people: People, login?: string) => login ? nameOf(people, login) || 'a colleague' : '';
export const decisions = (w: InstWork) => w.mine.filter(i => i.decide);
export const jobsOf = (w: InstWork) => w.mine.filter(i => !i.decide);
export const workCount = (w: InstWork) => w.mine.length;

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]!.toUpperCase()).join('');
const personTile = (p: Person, what: string, role: string) => `<div class="am-person" data-person-role="${e(role)}"><span aria-hidden="true">${e(initials(p.name))}</span><div><b>${e(p.name)}</b><small>${e(what)}${p.phone ? ' · ' + e(phoneText(p.phone)) : ''}</small></div></div>`;
export function whoDoesWhat(people: People, me?: string) {
  const seen = new Set<string>(), cards: string[] = [];
  for (const role of instRoles) for (const p of (people[role] ?? []).slice(0, 3)) {
    const id = p.personId ?? p.login ?? p.name;
    if (seen.has(id) || p.you || id === me) continue;
    seen.add(id);
    cards.push(personTile(p, roleLabel(role) + ': ' + (roleWords[role] ?? ''), role));
  }
  const more = cards.length - 9;
  return cards.length ? `<div class="am-people">${cards.slice(0, 9).join('')}</div>${more > 0 ? `<p class="note">and ${more} more. The Org chart lists everyone.</p>` : ''}` : '<p class="pa-none">Nobody is on the roster for these services yet.</p>';
}

const row = (i: WorkItem, people: People) => {
  const by = i.by ? askedBy(people, i.by) : '';
  const text = [i.detail, by ? 'Asked by ' + by : ''].filter(Boolean).join(' · ');
  const action = i.decide ? `<span class="am-two-btn">${dark(i.decide[0], i.href)}${btn(i.decide[1], i.href)}</span>` : btn(i.action, i.href, i.kind === 'first');
  return job(`${serviceName(i.cap)} · ${i.title}`, text, action, `data-wait="${e(i.kind ?? i.cap)}" data-inst-work="${e(i.cap)}"${i.decide ? ' data-decide' : ''}`);
};
const waitRow = (i: WorkItem, people: People) => job(`${serviceName(i.cap)} · ${i.title}`, `Waiting for ${approverWords(people, i.waitingOn ?? undefined)}.${i.detail && !/^waiting/i.test(i.detail) ? ' ' + i.detail : ''}`, chip('Waiting', 'neutral'), `data-wait-for="${e(i.cap)}" data-inst-work="${e(i.cap)}"`);
const firstName = (name: string) => name.split(' ')[0] ?? name;

// ---- Temple institutions today ----
export type TodayInput = { personId: string; capabilities: { id: string; state: string }[]; can: { propose?: boolean; book?: boolean }; moduleNote: string; services: string; rules: string; people: People; publicLink: string; notices: string; teaches?: boolean; cardsWaiting?: number };
export function institutionsToday(work: InstWork, x: TodayInput) {
  const dec = decisions(work), other = jobsOf(work), { people } = x;
  const askers = [...new Set(dec.map(d => d.by ? askedBy(people, d.by) : '').filter(n => n && n !== 'a colleague'))].map(firstName);
  const lead = dec.length ? `Each opens on its own page with a short note. ${askers.length ? askers.slice(0, 2).join(' and ') + ' asked, so' : 'You were not the one who asked, so'} the decision is yours.` : '';
  const items = [...dec, ...other];
  const heading = dec.length ? 'Decisions for you' : x.teaches && !other.length ? 'My classes' : 'Do these first';
  const first = card(heading, (lead ? `<p class="pa-lead">${e(lead)}</p>` : '') + (items.length ? items.slice(0, 12).map(i => row(i, people)).join('') + (items.length > 12 ? `<p class="note">${items.length - 12} more in the services below.</p>` : '')
    : `<p class="pa-none" data-inst-work-empty>Nothing is waiting for you right now. New work shows up here as soon as someone sends it to you.</p>`), `data-pa="first" data-inst-waiting="${items.length}"`);
  const waiting = work.waiting.length ? card('Waiting for someone else', work.waiting.slice(0, 8).map(i => waitRow(i, people)).join(''), 'data-pa="mine"') : '';
  const open = x.capabilities.filter(c => c.state === 'active').length;
  const tiles = `<div class="pa-tiles" data-pa="tiles">${tile('Services open', `${open} of ${x.capabilities.length}`, open === x.capabilities.length ? 'all switched on' : 'the Ministry switches the rest on', institutionsHome + '#services')}`
    + `${tile('Decisions for you', dec.length, dec.length ? 'someone is waiting' : 'none', institutionsHome)}${tile('Other jobs', other.length, other.length ? plural(other.length, 'job') : 'none', institutionsHome)}`
    + `${tile('Waiting for others', work.waiting.length, work.waiting.length ? 'you asked' : 'none', institutionsHome)}</div>`;
  const buttons = `<p class="pa-actions">${btn('Public notices', institutionsHome + '/cards', false, 'data-public-cards')}${btn('Messages sent', '/temple/notices/institutions', false, 'data-institutional-notices-link')}${x.publicLink}</p>`;
  const services = card('Services', x.services + buttons, 'data-pa="services" id="services"');
  const lines = dec.length ? '' : 'The supervisor sets things up and runs the day. The Executive Officer approves what the supervisor sends, and an accountant takes and pays out money.';
  const who = card('Who does what in these services', (lines ? `<p class="pa-lead">${e(lines)}</p>` : '') + whoDoesWhat(people, x.personId), 'data-pa="who"');
  return `<div class="pa-page" data-am-page="institutions-today" data-institutions-board>${x.moduleNote}${first}${waiting}${tiles}${services}${who}${x.rules}</div>`;
}

// On a record's own page: what waits for this person on it, and what they asked for and wait on (the page itself holds the form below).
export function institutionPageWork(work: InstWork, people: People, href: string) {
  const mine = work.mine.filter(i => i.href === href), waits = work.waiting.filter(i => i.href === href);
  if (!mine.length && !waits.length) return '';
  const text = (i: WorkItem) => [i.detail, i.by ? 'Asked by ' + askedBy(people, i.by) : ''].filter(Boolean).join(' · ');
  return card(mine.length ? 'Decision for you here' : 'Waiting for someone else',
    mine.map(i => job(i.title, text(i), chip('Your decision', 'warn'), `data-wait="${e(i.kind ?? i.cap)}" data-decide`)).join('') + waits.map(i => waitRow(i, people)).join(''), 'data-pa="inst-work"');
}
