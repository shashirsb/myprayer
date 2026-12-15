// Donations and hundi, redesigned for frontline staff (the e-ticket pattern of src/eticket-path.ts): one job card per screen with the
// next step, the people who act next as cards (name, role, Call, Copy number), "While you wait", "Need help?" and "More details".
// Presentation only: every form posts to the same endpoint with the same fields, and every rule stays in the fund services.
import { escapeHtml } from './drawer.ts';
import { personCard, phoneText, roleEmptyCard } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import { roleLabel } from './module-milestones.ts';
export type { People, Person };

const e = escapeHtml;
const phoneHref = (phone: string) => 'tel:' + (phone.startsWith('+') ? phone : '+91' + phone.replace(/\D/g, ''));

// The roles a temple page names: who records, counts, banks, decides, keeps valuables, witnesses and runs the temple.
export const fundTempleRoles = ['executive-officer', 'appointed-administrator', 'donation-counter-worker', 'cashier', 'hundi-counter', 'accountant', 'finance-approver', 'asset-custodian', 'asset-valuer'];
// Who may witness a hundi count under the default policy's witness permissions (temple.operations.read, finance.reconcile, adjustment.approve).
export const witnessRoles = ['executive-officer', 'appointed-administrator', 'accountant', 'finance-approver'];

// Who decides fund corrections and deposit differences: the finance approver, or the Executive Officer where the temple runs
// EO-final decisions (the finance approver then only reviews and fundPeople leaves them out).
export const deciders = (people: People) => people['finance-approver']?.length ? ['finance-approver'] : ['executive-officer'];

// Who records donations: counter staff (the donation counter worker today; the cashier at their own counter once that role is retired).
// Only roles somebody holds are named; with nobody, a single empty card for the cashier.
export const recorders = (people: People) => { const held = ['donation-counter-worker', 'cashier'].filter(r => people[r]?.length); return held.length ? held : ['cashier']; };

// A login as the person's name where the roster knows it; the login itself only when it does not.
export function nameOf(people: People, login?: string) {
  if (!login) return '';
  for (const list of Object.values(people)) { const p = list.find(x => x.login === login); if (p) return p.name + (p.you ? ' (you)' : ''); }
  return login;
}

// Person cards for roles, people holding several roles shown once (first role wins); `except` drops people by login.
export function peopleCards(people: People, roles: string[], heading?: string, except: string[] = [], limit = 4) {
  const seen = new Set<string>(except);
  const cards: string[] = [];
  for (const role of roles) {
    const holders = (people[role] ?? []).filter(p => !seen.has(p.login ?? p.name));
    if (!holders.length && !(people[role] ?? []).length) { cards.push(roleEmptyCard(role)); continue; }
    for (const p of holders) { seen.add(p.login ?? p.name); cards.push(personCard(p, role)); }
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

// The one job card: kicker, eyebrow ("Your turn", "Waiting on ..."), title, one sentence, then the action, people, wait note and help.
export function jobCard(o: { kicker: string; eyebrow?: string; title: string; lead: string; act?: string; people?: string; wait?: string; help?: string; tail?: string; attrs?: string; tone?: 'now' | 'waiting' | 'done' }) {
  return `<section class="eticket-path fund-job" data-fund-job${o.tone ? ` data-tone="${o.tone}"` : ''}${o.attrs ? ' ' + o.attrs : ''}><span class="path-kicker">${e(o.kicker)}</span>` +
    `<div class="path-open">${o.eyebrow ? `<span class="path-eyebrow">${e(o.eyebrow)}</span>` : ''}<h3>${o.title}</h3><p class="fund-lead">${o.lead}</p>` +
    (o.act ? `<div class="path-act">${o.act}</div>` : '') + (o.people ?? '') +
    (o.wait ? `<p class="path-wait"><b>While you wait</b> ${o.wait}</p>` : '') + (o.tail ?? '') + (o.help ?? '') + '</div></section>';
}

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
