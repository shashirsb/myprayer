// Donations and hundi, redesigned for frontline staff (the e-ticket pattern of src/eticket-path.ts): one job card per screen with the
// next step, the people who act next as cards (name, role, Call, Copy number), "While you wait", "Need help?" and "More details".
// Presentation only: every form posts to the same endpoint with the same fields, and every rule stays in the fund services.
import { escapeHtml } from './drawer.ts';
import { personCard, phoneText, roleEmptyCard } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import { rupees } from './fund-policy.ts';
import { roleLabel } from './module-milestones.ts';
export type { People, Person };

const e = escapeHtml;
const phoneHref = (phone: string) => 'tel:' + (phone.startsWith('+') ? phone : '+91' + phone.replace(/\D/g, ''));

// The roles a temple page names: who records, counts, banks, decides, keeps valuables, witnesses and runs the temple.
export const fundTempleRoles = ['executive-officer', 'appointed-administrator', 'donation-counter-worker', 'cashier', 'hundi-counter', 'accountant', 'finance-approver', 'asset-custodian', 'asset-valuer', 'hundi-administrator', 'maintenance-administrator', 'heritage-administrator'];
// Who may witness a hundi count under the default policy's witness permissions (temple.operations.read, finance.reconcile, adjustment.approve).
export const witnessRoles = ['executive-officer', 'appointed-administrator', 'accountant', 'hundi-administrator', 'finance-approver'];
// The roles of a list that somebody at this temple holds, so a screen never sends people to an empty role; with nobody, the fallback role.
const held = (people: People, roles: string[], fallback: string) => { const some = roles.filter(r => people[r]?.length); return some.length ? some : [fallback]; };
export const witnessesAt = (people: People) => held(people, witnessRoles, 'executive-officer');
// Who banks a count or a deposit (finance.reconcile): the accountant, or the hundi administrator where the temple has no accountant; else the Executive Officer decides who.
export const bankersAt = (people: People) => held(people, ['accountant', 'hundi-administrator'], 'executive-officer');
// Who may take valuables into custody (asset.custody.record), and the people a custodian can hand an item to: never themselves or the person who recorded the find.
export const custodianRoles = ['asset-custodian', 'hundi-administrator', 'heritage-administrator', 'maintenance-administrator'];
export const custodians = (people: People) => held(people, custodianRoles, 'asset-custodian');
export function custodianChoices(people: People, except: (string | undefined)[]): [string, string][] {
  const out = new Map<string, string>();
  for (const role of custodianRoles) for (const p of people[role] ?? []) {
    const id = p.personId ?? p.login;
    if (id && !p.you && !except.includes(id) && !out.has(id)) out.set(id, `${p.name} (${roleLabel(role)})`);
  }
  return [...out];
}

// Who decides fund corrections and deposit differences: the finance approver or the Hundi administrator, or the Executive Officer where the temple runs
// EO-final decisions (the finance approver then only reviews and fundPeople leaves them out).
export const deciders = (people: People) => 'finance-approver' in people ? held(people, ['finance-approver', 'hundi-administrator'], 'executive-officer') : ['executive-officer'];

// Who records donations: counter staff (the donation counter worker today; the cashier at their own counter once that role is retired).
// Only roles somebody holds are named; with nobody, a single empty card for the cashier.
export const recorders = (people: People) => { const held = ['donation-counter-worker', 'cashier'].filter(r => people[r]?.length); return held.length ? held : ['cashier']; };

// A login as the person's name where the roster knows it; the login itself only when it does not.
export function nameOf(people: People, login?: string) {
  if (!login) return '';
  for (const list of Object.values(people)) { const p = list.find(x => x.login === login || x.personId === login); if (p) return p.name + (p.you ? ' (you)' : ''); }
  return login;
}

// Person cards for roles, people holding several roles shown once (first role wins); `except` drops people by login.
export function peopleCards(people: People, roles: string[], heading?: string, except: string[] = [], limit = 4) {
  const seen = new Set<string>(except);
  const cards: string[] = [];
  for (const role of roles) {
    const holders = (people[role] ?? []).filter(p => ![p.login, p.personId, p.name].some(x => x && seen.has(x)));
    if (!holders.length && !(people[role] ?? []).length) { cards.push(roleEmptyCard(role)); continue; }
    for (const p of holders) { for (const x of [p.login, p.personId]) if (x) seen.add(x); if (!p.login && !p.personId) seen.add(p.name); cards.push(personCard(p, role)); }
  }
  if (!cards.length) return '';
  return `<div class="path-who">${heading ? `<b>${e(heading)}</b>` : ''}<div class="person-grid">${cards.slice(0, limit).join('')}</div></div>`;
}

// "Need help?": who to call (first holder of the roles who is not the viewer), when, and what to say. There is no staff ticket desk yet.
export function needHelp(people: People, roles: string[], when: string) {
  const holder = roles.map(r => ({ role: r, p: people[r]?.find(x => !x.you) })).find(h => h.p);
  const call = holder?.p ? `Call <b>${e(holder.p.name)}</b> (${e(roleLabel(holder.role))})${holder.p.phone ? ` on <a href="${e(phoneHref(holder.p.phone))}">${e(phoneText(holder.p.phone))}</a>` : ''} ${e(when)}`
    : `Nobody holds the ${e(roles.map(roleLabel).join(' or '))} role yet. Ask your Executive Officer who to call.`;
  return `<details class="path-help fund-help" data-fund-help><summary>Need help?</summary><p>${call}</p>` +
    '<p>Say the temple, the receipt or count number on your screen, and what you tried. There is no ticket desk for staff yet; a phone call is the way. Nothing is lost while you wait: records you saved stay saved.</p></details>';
}

// The one job block: title, one sentence, the action, and beside it the people who act next, the wait note and help. An action that holds a
// list or a form takes the whole width, with the people below it.
export function jobCard(o: { kicker: string; eyebrow?: string; title: string; lead: string; act?: string; people?: string; wait?: string; help?: string; tail?: string; attrs?: string; tone?: 'now' | 'waiting' | 'done' }) {
  const side = (o.people ?? '') + (o.wait ? `<p class="path-wait"><b>While you wait</b> ${o.wait}</p>` : '') + (o.tail ?? '') + (o.help ?? '');
  return `<section class="eticket-path fund-job" data-fund-job${/<(form|ul)\b/.test(o.act ?? '') ? ' data-wide' : ''}${o.tone ? ` data-tone="${o.tone}"` : ''}${o.attrs ? ' ' + o.attrs : ''}><span class="path-kicker">${e(o.kicker)}</span>` +
    `<div class="path-open"><div class="fund-main">${o.eyebrow ? `<span class="path-eyebrow">${e(o.eyebrow)}</span>` : ''}<h3>${o.title}</h3><p class="fund-lead">${o.lead}</p>` +
    (o.act ? `<div class="path-act work" data-work>${o.act}</div>` : '') + `</div>${side ? `<div class="fund-side">${side}</div>` : ''}</div></section>`;
}

// ---- The work view of a record (opened over the page, beside the side panel): what it is on the left, what to do on the right. ----
export const workCols = (a: string, b: string) => `<div class="work-cols"><div class="work-a">${a}</div><div class="work-b">${b}</div></div>`;
export const work = (body: string) => `<div class="work" data-work>${body}</div>`;
export const fold = (label: string, body: string, attrs = '') => body ? `<details class="work-fold"${attrs ? ' ' + attrs : ''}><summary>${e(label)}</summary><div class="work-fold-body">${body}</div></details>` : '';
// Amounts on screen without empty paise: ₹1,001, and ₹1,001.50 when there are some. Printed papers keep the full form.
export const money = (minor: number) => rupees(minor).replace(/\.00$/, '');
// The whole number with a Copy button: the search in Audit needs it in full.
export const copyNumber = (n: string) => `${e(n)} <button type="button" class="person-copy" data-copy-text="${e(n)}" aria-label="Copy the number ${e(n)}">Copy</button>`;
// "No. 3" for SVS/DON-2026/000003.
export const plainNumber = (n: string) => 'No. ' + Number(n.split('/').pop());

// Waiting work for the side panel: cards built from what the page already shows, each opening the same record as its row on the page.
// assets/staff/work.js moves the block into the side panel on a laptop; on a phone it stays at the top of the page.
export type QueueItem = { title: string; note: string; href: string; drawer?: boolean };
export function workQueue(title: string, items: QueueItem[], limit = 6, records = false) {
  return `<div role="region" class="work-queue" data-work-queue${records ? ' data-records' : ''} data-count="${items.length}" aria-label="${e(title)}"><h2>${e(title)}</h2>` +
    (items.length ? `<ul>${items.slice(0, limit).map(i => `<li><a href="${e(i.href)}"${i.drawer === false ? '' : ' data-opens-drawer'}><strong>${e(i.title)}</strong><span>${e(i.note)}</span></a></li>`).join('')}</ul>` : '') +
    (items.length > limit ? `<p>${items.length - limit} more on this page</p>` : '') + '</div>';
}
export const things = (n: number, one = 'thing needs', many = 'things need') => n ? `${n} ${n === 1 ? one : many} you` : 'Nothing is waiting for you';

// Everything that used to stand on the page, folded.
export const moreDetails = (body: string, label = 'More details', attrs = '') => body ? `<details class="path-more fund-more"${attrs ? ' ' + attrs : ''}><summary>${e(label)}</summary><div class="path-more-body">${body}</div></details>` : '';

// A row of key facts as plain words: [label, value-html][].
export const facts = (rows: [string, string][]) => `<dl class="fund-facts">${rows.filter(([, v]) => v).map(([k, v]) => `<div><dt>${e(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`;

// A short stage strip (Open, Count, Witness, Reseal, Bank): done / now / later, with the current stage named.
export function stageStrip(stages: string[], current: number, label: string) {
  const mark = (i: number) => i < current ? 'done' : i === current ? 'now' : 'later';
  return `<div class="fund-stages" aria-label="${e(label)}"><div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${stages.length}" aria-valuenow="${Math.min(current, stages.length)}">` +
    stages.map((_, i) => `<span data-mark="${mark(i)}"></span>`).join('') + `</div><ol>${stages.map((s, i) => `<li data-mark="${mark(i)}">${e(s)}</li>`).join('')}</ol></div>`;
}
