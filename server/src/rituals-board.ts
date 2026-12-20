// Calendar and rituals (module 11) pages in the mytemple look, the same shape as Donations, E-tickets, Prasada and Assets: "Ritual calendar today"
// is a list of jobs for the person, four numbers and the people; every other screen of the module is its own page in the menu. Presentation only:
// every link opens the same screens and every form posts the same fields to the same endpoints (src/rituals.ts authorizes and decides everything).
import { escapeHtml } from './drawer.ts';
import { chip } from './layout.ts';
import type { Rituals } from './rituals.ts';
import { roleLabel } from './module-milestones.ts';
import { dayLabel, longDay, nameOf } from './rituals-ux.ts';
import type { RitualPeople } from './rituals-ux.ts';

const e = escapeHtml;
type Overview = Awaited<ReturnType<Rituals['overview']>>;
type Row = Overview['occurrences'][number];

export const ritualsHome = '/temple/rituals';
export const calendarUrl = ritualsHome + '/calendar';
const occurrenceHref = (id: string) => ritualsHome + '/occurrences/' + encodeURIComponent(id);

// A div, not a section: the page-tabs script turns sibling sections with headings into tabs.
const card = (title: string, body: string, attr = '') => `<div class="pa-card"${attr ? ' ' + attr : ''}>${title ? `<h2>${e(title)}</h2>` : ''}${body}</div>`;
const btn = (label: string, href: string, primary = false, attrs = '') => `<a class="button${primary ? '' : ' btn-secondary'}"${attrs ? ' ' + attrs : ''} href="${e(href)}">${e(label)}</a>`;
const job = (title: string, text: string, action: string, attr = '') => `<div class="pa-job"${attr ? ' ' + attr : ''}><div><b>${e(title)}</b><span>${text}</span></div><div>${action}</div></div>`;
const tile = (label: string, value: number | string, note: string, href: string) => `<a class="pa-tile am-tile" href="${e(href)}"><small>${e(label)}</small><b>${e(String(value))}</b><span>${note ? e(note) : '&nbsp;'}</span></a>`;
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]!.toUpperCase()).join('');
const when = (o: Row, today: string) => `${dayLabel(o.day, today)} · ${o.start}–${o.end}${o.location ? ' · ' + o.location : ''}`;

export const statusWords = (o: Pick<Row, 'status' | 'overdue' | 'priestId'>) => o.status === 'fulfilled' ? chip('Performed', 'neutral') : o.status === 'cancelled' ? chip('Cancelled', 'neutral')
  : o.overdue ? chip('Not recorded yet', 'danger') : o.priestId ? chip('Priest assigned', 'ok') : chip('No priest yet', 'warn');

// The people of module 11 by what they do here, each person once.
const jobs: [string, string][] = [
  ['ritual-lead', 'Ritual lead: plans the rituals and gives each one a priest'], ['ritual-worker', 'Priest: performs rituals and records them'],
  ['module-supervisor', 'Keeps the calendar ready: closed days, festival dates, what each seva needs'], ['access-administrator', 'Records which priest can do which seva'],
  ['executive-officer', 'EO: adopts the panchanga, verifies priests, decides refunds'], ['accountant', 'Accountant: priest pay and refunds'],
];
const personTile = (name: string, what: string, role: string, you = false) => `<div class="am-person" data-person-role="${e(role)}"><span aria-hidden="true">${e(initials(name))}</span><div><b>${e(name)}${you ? ' (you)' : ''}</b><small>${e(what)}</small></div></div>`;
export function whoDoesWhat(people: RitualPeople, me: string) {
  const seen = new Set<string>([me]);
  const cards: string[] = [];
  for (const [role, what] of jobs) for (const p of people.roles[role] ?? []) {
    const id = p.personId ?? p.login ?? p.name;
    if (seen.has(id) || p.you) continue;
    seen.add(id);
    cards.push(personTile(p.name, what + (p.phone ? ' · ' + p.phone : ''), role));
  }
  const more = cards.length - 9;
  return cards.length ? `<div class="am-people">${cards.slice(0, 9).join('')}</div>${more > 0 ? `<p class="note">and ${more} more. The Org chart lists everyone.</p>` : ''}` : '';
}

// ---- Ritual calendar today ----
export function todayBoard(v: Overview, people: RitualPeople) {
  const me = v.personId, today = v.today, can = v.can;
  const scheduled = v.occurrences.filter(o => o.status === 'scheduled' && !o.overdue);
  const noPriest = scheduled.filter(o => !o.priestId);
  const rows: string[] = [];
  const mine = (o: Row) => o.priestId === me;
  // 1. Rituals past their end with nothing recorded come first.
  for (const o of v.overdue) {
    const may = can.schedule || mine(o);
    rows.push(job(`${o.itemName}: record what happened`, `${e(when(o, today))} · ${e(o.priestId ? 'Priest ' + nameOf(people, o.priestId) : 'No priest was chosen')} · nothing recorded yet`,
      may ? btn('Record as performed', occurrenceHref(o.id), true) : btn('Open', occurrenceHref(o.id)), `data-rt-first="late:${e(o.number)}"`));
  }
  // 2. A priest's own rituals today and tomorrow.
  if (!v.full || (can.fulfil && !can.schedule)) for (const o of scheduled.filter(x => mine(x) && x.day <= addOne(today))) {
    rows.push(job(`${o.itemName}: yours to perform`, e(when(o, today)), btn(o.day === today ? 'Open to record' : 'Open', occurrenceHref(o.id), o.day === today), `data-rt-first="mine:${e(o.number)}"`));
  }
  // 3. The ritual lead: each ritual with no priest.
  if (can.schedule) for (const o of noPriest.slice(0, 6)) {
    rows.push(job(`${o.itemName}: give it to a priest`, e(when(o, today)), btn('Assign a priest', occurrenceHref(o.id), true), `data-rt-first="assign:${e(o.number)}"`));
  }
  if (can.schedule && noPriest.length > 6) rows.push(job(`${plural(noPriest.length - 6, 'more ritual')} without a priest`, 'The calendar lists them all.', btn('Open the calendar', calendarUrl)));
  // 4. Setup jobs and notices.
  if (can.configure && v.full && !v.adoption) rows.push(job('Adopt a panchanga edition', 'Until one is adopted, festival and tithi dates cannot be used to plan rituals.', btn('Festival dates', ritualsHome + '/sources', true)));
  if (v.attention) rows.push(job(`${plural(v.attention, 'cancelled ritual')} with devotee bookings`, 'Check that each booking was refunded.', btn('Open refunds', ritualsHome + '/reconciliation')));
  if (v.unread) rows.push(job(`${plural(v.unread, 'new notification')}`, 'Rituals given to you, moved or cancelled.', btn('Open notifications', ritualsHome + '/notifications')));
  const lead = can.schedule ? 'Plan the rituals, give each one a priest, and make sure each is recorded when it is done.'
    : !v.full ? 'These are the rituals given to you. Perform each one, then record it here.' : can.configure ? 'You keep the calendar ready. The ritual lead plans the rituals.' : 'Rituals planned at the temple and who performs them.';
  const empty = can.schedule ? 'Nothing needs you now. Plan the next seva when you are ready.' : !v.full ? 'No ritual is given to you in these days. You will see it here and in Notifications.' : 'Nothing needs you now.';
  const heading = !v.full ? 'Your rituals' : 'Ritual calendar jobs for you';
  const first = card(heading, `<p class="pa-lead">${e(lead)}</p>` + (rows.length ? rows.join('') : `<p class="pa-none">${e(empty)}</p>`) +
    (can.schedule ? `<p class="rt-plan">${btn('Plan a ritual', ritualsHome + '/new', true, 'data-new-ritual')}</p>` : ''), 'data-pa="first"' + (v.overdue.length ? ' id="overdue"' : ''));
  const tiles = v.full
    ? `<div class="pa-tiles" data-pa="tiles">${tile('Coming up', scheduled.length, plural(scheduled.filter(o => o.day <= addOne(today)).length, 'today or tomorrow', 'today or tomorrow'), calendarUrl)}` +
      `${tile('Without a priest', noPriest.length, '', calendarUrl)}${tile('Not recorded', v.overdue.length, v.overdue.length ? 'needs recording' : '', calendarUrl)}` +
      `${tile('Closed days ahead', v.blackouts.length, '', ritualsHome + '/blackouts')}</div>`
    : `<div class="pa-tiles" data-pa="tiles">${tile('Yours coming up', scheduled.filter(mine).length, '', calendarUrl)}${tile('Not recorded', v.overdue.length, v.overdue.length ? 'needs recording' : '', calendarUrl)}</div>`;
  const who = whoDoesWhat(people, me);
  const module = v.moduleState === 'active' ? '' : `<p class="note" data-ritual-module="${e(v.moduleState)}">The ritual calendar is <strong>${e(v.moduleState.replace('_', ' '))}</strong> for this temple: nothing can be scheduled until the module is open.</p>`;
  return `<div class="pa-page" data-am-page="today" data-ritual-today="${can.schedule ? 'lead' : !v.full ? 'priest' : can.configure ? 'setup' : 'reader'}">${module}${first}${tiles}${who ? card('Who does what', who) : ''}</div>`;
}
const addOne = (day: string) => new Date(Date.parse(day + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10);

// ---- A page around content that used to open in the right drawer ----
export const stripDrawerLinks = (html: string) => html.replaceAll(' data-opens-drawer', '');
export const pageBody = (html: string, name: string) => `<div class="pa-page" data-am-page="${e(name)}"><div class="pa-card am-form rt-card">${stripDrawerLinks(html)}</div></div>`;
export { longDay };
export const roleName = roleLabel;
