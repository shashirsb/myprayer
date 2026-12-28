// A record's journey as a numbered path: the same stepper, person cards and help row as "Open e-ticketing" (src/eticket-path.ts), for
// any record that passes between people (a purchase request, an order, a supplier bill). Presentation only: a stop's form is the page's own
// form, posting to the same endpoint; nothing here decides anything.
import { escapeHtml } from './drawer.ts';
import { personCard, phoneText, roleEmptyCard } from './eticket-path.ts';
import type { People, Person, StopState } from './eticket-path.ts';
import { roleLabel } from './module-milestones.ts';

const e = escapeHtml;
export type WorkStop = {
  id: string; title: string; state: StopState; detail: string;
  // Roles that act here (people come from the roster); `mine`: the viewer acts here now; `holder`: the one person already known (who asked).
  who: string[]; mine: boolean; holder?: Person & { role: string };
  status?: string; form?: string; wait?: string; after?: string;
  // An optional stop (such as receiving a replacement) is offered but never keeps the work from being finished.
  optional?: boolean;
};
const phoneHref = (phone: string) => 'tel:' + (phone.startsWith('+') ? phone : '+91' + phone.replace(/\D/g, ''));

// Everyone named on the roster, by login and person id, so a record's "syn-kavya-gowda" reads "Kavya Gowda".
export function nameOf(people: People, login?: string) {
  if (!login) return undefined;
  return Object.values(people).flat().find(p => p.login === login || p.name === login);
}
export const personName = (people: People, login?: string) => nameOf(people, login)?.name ?? login ?? '';

// The people who hold a stop: the known holder first, else everyone in its roles (up to three each), else "Nobody yet".
export function holdersOf(stop: Pick<WorkStop, 'who' | 'holder'>, people: People, viewer?: string) {
  if (stop.holder) return [{ person: stop.holder as Person, role: stop.holder.role }];
  return stop.who.flatMap(role => (people[role] ?? []).filter(p => p.login !== viewer).slice(0, 3).map(person => ({ person, role })));
}
export function peopleCards(stop: Pick<WorkStop, 'who' | 'holder'>, people: People, heading?: string, viewer?: string) {
  const found = holdersOf(stop, people, viewer);
  const cards = found.length ? found.map(h => personCard(h.person, h.role, heading)).join('') : stop.who.slice(0, 1).map(r => roleEmptyCard(r, heading)).join('');
  return `<div class="person-grid">${cards}</div>`;
}
export function needHelp(stop: Pick<WorkStop, 'who' | 'holder'>, people: People, viewer?: string, fallback = 'the Executive Officer') {
  const first = holdersOf(stop, people, viewer)[0]?.person ?? people['executive-officer']?.find(p => p.login !== viewer);
  const call = first ? `Call ${e(first.name)}${first.phone ? ` on <a href="${e(phoneHref(first.phone))}">${e(phoneText(first.phone))}</a>` : ''}.`
    : `Nobody holds this role yet. Ask ${e(fallback)} who to call.`;
  return `<details class="path-help"><summary>Need help?</summary><p>${call} Say the number on this record and which step it is on.</p>` +
    '<p>There is no ticket desk for staff yet; a phone call is the way. Nothing you do here is lost: every step is recorded.</p></details>';
}

// The stepper. `kicker` names the journey ("Purchase request PR/000001"); one stop is open, the others are one line each.
export function workPath(stops: WorkStop[], people: People, options: { kicker: string; done?: string; more?: string; moreLabel?: string; viewer?: string; attr?: string }) {
  const current = stops.find(s => !s.optional && (s.state === 'now' || s.state === 'waiting')) ?? stops.find(s => s.state === 'now' || s.state === 'waiting') ?? stops.find(s => s.state === 'later') ?? stops[stops.length - 1]!;
  const required = stops.filter(s => !s.optional), total = required.length, done = required.filter(s => s.state === 'done').length;
  const allDone = done === total;
  const waitingOn = holdersOf(current, people, options.viewer)[0];
  const n = stops.indexOf(current) + 1;
  const lead = allDone ? (options.done ?? 'Finished. Nothing more to do.')
    : current.state === 'waiting' ? `Step ${n} of ${total} · waiting on ${waitingOn ? e(waitingOn.person.name) : e(current.who.map(roleLabel).join(' or '))}`
    : `Step ${n} of ${total} · ${current.mine ? 'your turn' : 'your team’s turn'}`;
  const bar = `<div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="${done} of ${total} steps done">` +
    stops.map(s => `<span data-mark="${s.state}"></span>`).join('') + '</div>';
  const items = stops.map((stop, i) => {
    const mark = stop.state === 'done' ? '✓' : stop.state === 'waiting' ? '◷' : String(i + 1);
    const head = `<span class="path-mark" data-mark="${stop.state}" aria-hidden="true">${mark}</span>`;
    if (stop.optional && stop.state === 'now' && stop.mine && stop.form && stop !== current) {
      return `<li data-stop="${e(stop.id)}:${stop.state}">${head}<div class="path-row"><details><summary><b>${e(stop.title)}</b> <small>optional</small></summary><p>${e(stop.detail)}</p><div class="path-act">${stop.form}</div></details></div></li>`;
    }
    if (stop !== current || allDone) {
      const who = stop.holder ? stop.holder.name : stop.who.map(r => people[r]?.[0]?.name ?? roleLabel(r)).join(' or ');
      return `<li data-stop="${e(stop.id)}:${stop.state}">${head}<div class="path-row"><b>${e(stop.title)}</b><small>${e(stop.status ?? (stop.state === 'later' ? who : ''))}</small></div></li>`;
    }
    const eyebrow = stop.state === 'waiting' ? 'Waiting on ' + (waitingOn ? waitingOn.person.name : roleLabel(stop.who[0] ?? '')) : stop.mine ? 'Your turn' : 'Your team’s turn';
    const body = [`<div class="path-head"><span class="path-eyebrow">${e(eyebrow)}</span><h3>${e(stop.title)}</h3><p>${e(stop.detail)}</p></div>`];
    if (!stop.mine || stop.state === 'waiting') body.push(`<div class="path-who"><b>${stop.state === 'waiting' ? 'Who has this now' : 'Whose turn'}</b>${peopleCards(stop, people, undefined, options.viewer)}</div>`);
    if (stop.form && stop.mine) body.push(`<div class="path-act">${stop.form}</div>`);
    if (stop.after) body.push(`<p class="path-next"><b>What happens next</b> ${e(stop.after)}</p>`);
    if (stop.wait) body.push(`<p class="path-wait"><b>While you wait</b> ${e(stop.wait)}</p>`);
    body.push(needHelp(stop, people, options.viewer));
    return `<li class="path-now" data-stop="${e(stop.id)}:${stop.state}" aria-current="step">${head}<div class="path-open">${body.join('')}</div></li>`;
  }).join('');
  const more = options.more ? `<details class="path-more"><summary>${e(options.moreLabel ?? 'More details')}</summary><div class="path-more-body">${options.more}</div></details>` : '';
  return `<section class="eticket-path work-path" data-work-path="${e(current.id)}:${allDone ? 'done' : current.state}"${options.attr ? ' ' + options.attr : ''}>` +
    `<header class="path-top"><div><span class="path-kicker">${e(options.kicker)}</span><p class="path-lead">${lead}</p></div><span class="path-count"><strong>${done}</strong>/${total} done</span></header>${bar}` +
    `<ol class="path-stops">${items}</ol>${more}</section>`;
}

// A "Your work" card: one job, the person it came from, one action (a link to the drawer or an inline form).
export function workCard(o: { eyebrow: string; title: string; detail?: string; from?: { person: Person; role: string; heading: string }; action?: string; attr?: string; tone?: 'urgent' }) {
  return `<article class="work-card"${o.tone ? ` data-tone="${o.tone}"` : ''}${o.attr ? ' ' + o.attr : ''}><span class="path-eyebrow">${e(o.eyebrow)}</span><h3>${e(o.title)}</h3>` +
    (o.detail ? `<p>${e(o.detail)}</p>` : '') + (o.from ? personCard(o.from.person, o.from.role, o.from.heading) : '') + (o.action ? `<div class="work-card-act">${o.action}</div>` : '') + '</article>';
}
// A list of things in progress, each with its stop and the person holding it.
export function movingRow(o: { title: string; href?: string; stop: string; marks: StopState[]; holder?: { person: Person; role: string }; waitingRole?: string; attr?: string }) {
  const who = o.holder ? `<span class="moving-who">With <strong>${e(o.holder.person.name)}</strong> · ${e(roleLabel(o.holder.role))}${o.holder.person.phone ? ` · <a href="${e(phoneHref(o.holder.person.phone))}">${e(phoneText(o.holder.person.phone))}</a>` : ''}</span>`
    : o.waitingRole ? `<span class="moving-who">Waiting for a ${e(roleLabel(o.waitingRole).toLowerCase())} (nobody on the roster yet)</span>` : '';
  const bar = `<span class="path-bar" aria-hidden="true">${o.marks.map(m => `<span data-mark="${m}"></span>`).join('')}</span>`;
  const title = o.href ? `<a data-opens-drawer href="${e(o.href)}">${e(o.title)}</a>` : e(o.title);
  return `<li class="moving-row"${o.attr ? ' ' + o.attr : ''}><div><b>${title}</b><small>${e(o.stop)}</small>${who}</div>${bar}</li>`;
}
// Quantities as people say them: 50000 g reads "50 kg"; the stored unit is unchanged (inputs keep it).
export function amount(qty: number, unit: string) {
  if (unit === 'g' && qty >= 1000 && qty % 100 === 0) return `${qty / 1000} kg`;
  if (unit === 'ml' && qty >= 1000 && qty % 100 === 0) return `${qty / 1000} litres`;
  // GK-1: units of other goods read as words (40 packets, 2 boxes); g, ml and kg stay as symbols.
  const plural: Record<string, string> = { piece: 'pieces', packet: 'packets', box: 'boxes', set: 'sets', pair: 'pairs', roll: 'rolls', bundle: 'bundles', metre: 'metres', litre: 'litres' };
  return `${qty} ${plural[unit] ? (qty === 1 ? unit : plural[unit]) : unit}`;
}
export const day = (iso?: string) => iso ? new Date(iso.length === 10 ? iso + 'T00:00:00+05:30' : iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) : '';
