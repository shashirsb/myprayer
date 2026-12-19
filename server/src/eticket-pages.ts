// E-ticketing pages for every role, in the "Open e-ticketing" style (src/eticket-path.ts): one job per screen, the people who act
// next as cards with a phone, the primary form lifted to the top, and everything else under "More details". Presentation only:
// every form keeps its endpoint and fields; the guide lifts forms out of the existing panel body by their data-form name or action,
// never rewrites them. Nothing here decides anything: each guide repeats the state the services already report.
import { escapeHtml, Panel, drawer } from './drawer.ts';
import { personCard, roleEmptyCard, phoneText } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import { roleLabel } from './module-milestones.ts';
import { reviewOf } from './offerings.ts';
import type { Eligibility } from './offerings.ts';
import type { CatalogueEntry, Tariff } from './ticketing.ts';

const e = escapeHtml;
const phoneHref = (phone: string) => 'tel:' + (phone.startsWith('+') ? phone : '+91' + phone.replace(/\D/g, ''));
const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);

export type GuideState = 'now' | 'waiting' | 'done' | 'blocked';
export type GuideStep = { label: string; state: 'done' | 'now' | 'waiting' | 'later' };
export type Who = { heading: string; roles: string[]; people?: Person[] };
export type Guide = {
  id: string; kicker: string; state: GuideState; title: string; lead: string;
  eyebrow?: string; steps?: GuideStep[]; who?: Who[];
  // Forms lifted into the card: by data-form name (string) or by a regular expression on the <form> open tag. `back` forms sit behind
  // "Send it back instead". `sections` lifts whole <section class="…"> blocks (no nested sections) when a form alone would lose its words.
  forms?: (string | RegExp)[]; back?: (string | RegExp)[]; sections?: string[];
  action?: { href: string; label: string }; links?: { href: string; label: string }[]; wait?: { text: string; href?: string; label?: string }; help?: string;
  // Headings or notes that only introduced a lifted form; they would hang in the air without it.
  strip?: RegExp[];
  // What remains of the page: under a closed "More details" (default), an open one, or left in place as it was (queues, tables with forms).
  more?: 'closed' | 'open' | 'plain'; moreLabel?: string;
  // The page's own list first and the job card under it (mockup F02: the table of tickets leads).
  listFirst?: boolean;
  // The job card and the page's list side by side on a wide screen (mockup F05: add a day beside the days).
  side?: boolean;
};

// Lift matching <form …>…</form> blocks out of a body (forms do not nest). Returns the lifted forms and the rest.
export function liftForms(body: string, matchers: (string | RegExp)[]): { lifted: string[]; rest: string } {
  if (!matchers.length) return { lifted: [], rest: body };
  const lifted: string[] = [];
  const rest = body.replace(/<form\b[^>]*>[\s\S]*?<\/form>/g, block => {
    const open = block.slice(0, block.indexOf('>') + 1);
    const hit = matchers.some(m => typeof m === 'string' ? open.includes(`data-form="${m}"`) : m.test(open));
    if (!hit) return block;
    lifted.push(block);
    return '';
  });
  return { lifted, rest };
}
export function liftSections(body: string, classes: string[]): { lifted: string[]; rest: string } {
  const lifted: string[] = [];
  let rest = body;
  for (const cls of classes) {
    const re = new RegExp(`<section class="${cls}"[^>]*>[\\s\\S]*?<\\/section>`);
    rest = rest.replace(re, block => { lifted.push(block); return ''; });
  }
  return { lifted, rest };
}

const stateWord: Record<GuideState, string> = { now: 'Your turn', waiting: 'Waiting on someone else', done: 'Done', blocked: 'Not open yet' };
// Mockup F01..F31 (approved 2026-12-19): the people who act next as one grey line ("Ramachandra Upadhyaya (EO) approves it"), with a
// call link when the roster has a work mobile, instead of a grid of cards.
function whoCards(w: Who, people: People) {
  const list = w.people?.length ? w.people.slice(0, 3).map((p, i) => ({ p, role: w.roles[i] ?? w.roles[0] ?? 'staff' }))
    : w.roles.flatMap(role => (people[role] ?? []).slice(0, 3).map(p => ({ p, role })));
  const names = list.length ? list.map(({ p, role }) => `<span class="who-person" data-person-role="${e(role)}"><strong>${e(p.name)}${p.you ? ' (you)' : ''}</strong> (${e(p.title ?? roleLabel(role))})` +
      (p.phone ? ` · <a class="person-call" href="${e(phoneHref(p.phone))}">Call ${e(phoneText(p.phone))}</a>` : '') + '</span>').join('')
    : w.roles.map(role => `<span class="who-person person-empty" data-person-role="${e(role)}">Nobody holds ${e(roleLabel(role))} yet</span>`).join('');
  return `<div class="path-who"><b>${e(w.heading)}</b> ${names}</div>`;
}
function helpBlock(guide: Guide, people: People) {
  const roles = guide.who?.flatMap(w => w.roles) ?? [];
  const first = roles.map(r => people[r]?.find(p => !p.you)).find(Boolean);
  const call = guide.help ? e(guide.help) : first
    ? `Call ${e(first.name)}${first.phone ? ` on <a href="${e(phoneHref(first.phone))}">${e(phoneText(first.phone))}</a>` : ''} if you are stuck or nothing has changed after a working day.`
    : 'Call your Executive Officer if you are stuck. Say which temple and which step you are on.';
  return `<details class="path-help"><summary>Need help?</summary><p>${call}</p><p>Say which temple you are calling about and which step you are on. There is no ticket desk for staff yet; a phone call is the way.</p></details>`;
}
// The card itself (without the page's remaining content).
export function guideCard(guide: Guide, people: People, forms: string[] = [], back: string[] = []) {
  const done = guide.steps?.filter(s => s.state === 'done').length ?? 0, total = guide.steps?.length ?? 0;
  const bar = guide.steps?.length ? `<div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="${done} of ${total} steps done">` +
    guide.steps.map(s => `<span data-mark="${s.state}" title="${e(s.label)}"></span>`).join('') + '</div>' +
    `<ol class="guide-steps">${guide.steps.map(s => `<li data-mark="${s.state}"${s.state === 'now' ? ' aria-current="step"' : ''}>${e(s.label)}</li>`).join('')}</ol>` : '';
  const body = [`<div class="path-head"><span class="path-eyebrow" data-state="${guide.state}">${e(guide.eyebrow ?? stateWord[guide.state])}</span><h3>${e(guide.title)}</h3><p>${e(guide.lead)}</p></div>`];
  for (const w of guide.who ?? []) body.push(whoCards(w, people));
  if (forms.length) body.push(`<div class="path-act">${forms.join('')}</div>`);
  if (back.length) body.push(`<details class="decide-back"><summary>Send it back instead</summary>${back.join('')}</details>`);
  if (guide.action) body.push(`<div class="path-act"><a class="button path-action" href="${e(guide.action.href)}">${e(guide.action.label)} →</a></div>`);
  if (guide.links?.length) body.push(`<p class="path-links">${guide.links.map(l => `<a href="${e(l.href)}">${e(l.label)} ›</a>`).join('')}</p>`);
  if (guide.wait) body.push(`<p class="path-wait"><b>While you wait</b> ${e(guide.wait.text)}${guide.wait.href ? ` <a href="${e(guide.wait.href)}">${e(guide.wait.label ?? 'Open')}</a>` : ''}</p>`);
  body.push(helpBlock(guide, people));
  return `<section class="eticket-path guide-card" data-guide="${e(guide.id)}:${guide.state}">` +
    `<header class="path-top"><div><span class="path-kicker">${e(guide.kicker)}</span>${total ? `<p class="path-lead">Step ${Math.min(done + 1, total)} of ${total}</p>` : ''}</div>` +
    (total ? `<span class="path-count"><strong>${done}</strong>/${total} done</span>` : '') + `</header>${bar}<div class="path-open">${body.join('')}</div></section>`;
}

// Wrap an existing panel: lift its primary forms into the card and keep the rest under "More details" (or in place). Same title, same close.
export function guided(panel: Panel, guide: Guide, people: People): Panel {
  const o = panel.options;
  const f = liftForms(o.body, guide.forms ?? []);
  const b = liftForms(f.rest, guide.back ?? []);
  const s = liftSections(b.rest, guide.sections ?? []);
  const card = guideCard(guide, people, [...s.lifted, ...f.lifted], b.lifted);
  const rest = (guide.strip ?? []).reduce((acc, re) => acc.replace(re, ''), s.rest).trim();
  // Mockup: what stays on the page (tables, lists) is shown open; it can still be folded.
  const more = !rest ? '' : guide.more === 'plain' ? `<div class="guide-rest">${rest}</div>`
    : `<details class="path-more guide-more"${guide.more !== 'closed' ? ' open' : ''}${guide.side ? ' data-et-side' : ''}><summary>${e(guide.moreLabel ?? 'More details')}</summary><div class="path-more-body">${rest}</div></details>`;
  return drawer({ ...o, body: guide.listFirst ? more + card : card + more, actions: guide.more === 'plain' ? o.actions : undefined });
}

// ---- Tickets and prices (the catalogue): what the Executive Officer or the ticketing supervisor does next for each item. ----
export type CatalogueViewer = { role: string; eoFinal?: boolean; propose: boolean; approve: (t: Tariff) => boolean; submit: boolean; manageDevices?: boolean;
  // Active counters at the temple (src/device-admin.ts counts), when the viewer manages devices: with none, the next step is to register one.
  counters?: number };
export type ItemState = { item: CatalogueEntry; current?: Tariff; pending?: Tariff; review: string; listed: boolean; openSlots?: number;
  // Not listed only because e-ticketing is not switched on yet (offerings eligibility reason module_not_active).
  awaitingSwitchOn?: boolean };
export const itemState = (item: CatalogueEntry, today: string, eligibility?: Eligibility, openSlots?: number): ItemState => ({
  item, current: item.tariffs.find(t => t.id === item.effectiveTariffId) ?? eligibility?.tariff ?? undefined,
  pending: item.tariffs.find(t => !t.approval && t.effectiveOn >= today), review: reviewOf(item).status, listed: !!eligibility?.eligible, openSlots,
  awaitingSwitchOn: !!eligibility && !eligibility.eligible && eligibility.reasons.length === 1 && eligibility.reasons[0] === 'module_not_active' });
const itemUrl = (id: string) => '/temple/catalogue/items/' + encodeURIComponent(id);
const KICKER = 'E-ticketing · Tickets and prices';
const maker = (v: CatalogueViewer) => v.eoFinal ? 'ticketing-administrator' : 'executive-officer';
const approver = (v: CatalogueViewer) => v.eoFinal ? 'executive-officer' : 'appointed-administrator';
// The counter step after slots: with no counter registered yet the supervisor registers one first (/temple/devices), otherwise they choose
// what each counter sells.
export const counterStep = (v: CatalogueViewer, label = 'Choose which counter sells it') => !v.manageDevices ? undefined
  : v.counters === 0 ? { href: '/temple/counters', label: 'Create a counter' } : { href: '/temple/counter/tickets', label };
const switchOnLead = (v: CatalogueViewer) => (v.manageDevices && v.counters === 0 ? 'Next, register a counter and its printer. ' : v.manageDevices ? 'Choose which counter sells it. ' : '') +
  'Selling starts when the Executive Officer sends e-ticketing for switch-on and the Ministry switches it on.';

function itemSteps(s: ItemState, local: boolean): GuideStep[] {
  const approved = !!s.current || s.item.tariffs.some(t => t.approval);
  const priced: GuideStep['state'] = approved ? 'done' : s.pending ? 'waiting' : 'now';
  const ministry: GuideStep['state'] = s.review === 'approved' || s.review === 'not_required' ? 'done' : s.review === 'submitted' ? 'waiting' : approved ? 'now' : 'later';
  const slots: GuideStep['state'] = s.openSlots ? 'done' : ministry === 'done' ? 'now' : 'later';
  const steps: GuideStep[] = [{ label: 'Item', state: 'done' }, { label: 'Price', state: priced }];
  if (local) steps.push({ label: 'Ministry approval', state: ministry });
  steps.push({ label: 'Time slots', state: slots }, { label: 'Selling', state: s.listed && s.openSlots ? 'done' : 'later' });
  // Only one step is "now".
  let seen = false;
  for (const st of steps) { if (st.state === 'now') { if (seen) st.state = 'later'; seen = true; } }
  return steps;
}

// The guide for one item's page. `canApprove`: this viewer may approve the pending tariff (the service decided; the page only repeats it).
export function itemGuide(s: ItemState, v: CatalogueViewer, open: boolean, submitShown: boolean): Guide {
  const name = s.item.name, local = s.item.source !== 'statewide';
  const steps = itemSteps(s, local);
  const base = { id: 'item', kicker: KICKER, steps, moreLabel: 'More details: prices, history, receipt photo setting and listing' };
  if (!open) return { ...base, state: 'blocked', title: `${name} is on hold`, lead: 'E-ticketing setup is not open for this service, so prices and slots cannot change.', action: { href: '/temple/settings', label: 'See e-ticketing status' }, who: [{ heading: 'Who can help', roles: ['executive-officer'] }] };
  const approved = !!s.current || s.item.tariffs.some(t => t.approval);
  if (!approved) {
    if (s.pending) {
      if (s.pending.workflowCheck?.state === 'waiting') return { ...base, state: 'waiting', title: `A verifier is checking the ${money(s.pending.amountMinor)} price for ${name}`, lead: 'The price is approved after the check. Nothing to do here until then.', who: [{ heading: 'Who checks it', roles: ['workflow-verifier'] }] };
      if (v.approve(s.pending)) return { ...base, state: 'now', eyebrow: 'Your decision', title: `Approve the ${money(s.pending.amountMinor)} price for ${name}`,
        lead: `Proposed for ${s.pending.effectiveOn} (IST): “${s.pending.proposalReason}”. Approving sets the price; it does not send the item to the Ministry yet.`,
        who: [{ heading: 'Proposed by', roles: [maker(v)] }], forms: [/action="\/v1\/ticketing\/tariffs\/approve"/], sections: [] };
      return { ...base, state: 'waiting', title: `Waiting for the ${money(s.pending.amountMinor)} price to be approved`, lead: `${roleLabel(approver(v))} approves the price of ${name}. Nothing to do here until then.`,
        who: [{ heading: 'Who approves it', roles: [approver(v)] }], wait: { text: 'You can add time slots now so the counter can open as soon as the item is approved.', href: itemUrl(s.item.id) + '/slots', label: 'Add time slots' } };
    }
    if (v.propose) return { ...base, state: 'now', title: `Set the price for ${name}`, lead: 'Enter the amount, the date it starts and a short reason. A different person approves it.',
      who: [{ heading: 'Who approves it', roles: [approver(v)] }], forms: [/action="\/v1\/ticketing\/tariffs"/] };
    return { ...base, state: 'waiting', title: `Waiting for a price for ${name}`, lead: `${roleLabel(maker(v))} proposes the price. You approve it here once it arrives.`, who: [{ heading: 'Who sets it', roles: [maker(v)] }] };
  }
  if (local && ['draft', 'rejected', 'unreviewed'].includes(s.review)) {
    const refused = s.review === 'rejected';
    const reason = refused ? reviewOf(s.item).history.at(-1)?.reason : undefined;
    if (submitShown) return { ...base, state: 'now', title: refused ? `Fix and resend ${name} to the Ministry` : `Send ${name} to the Ministry for approval`,
      lead: refused ? `The Ministry sent it back: “${reason ?? ''}”. Correct what they asked for, then send it again.` : 'The price is approved. The Ministry approves the item itself before it can be sold.',
      who: [{ heading: 'Who reviews it at the Ministry', roles: ['catalogue-reviewer'] }], forms: ['submit'] };
    return { ...base, state: 'waiting', title: refused ? `${name} was sent back by the Ministry` : `Waiting for ${name} to be sent to the Ministry`,
      lead: refused ? `“${reason ?? ''}”. The Executive Officer corrects and resends it.` : 'The Executive Officer sends it. Nothing to do here until then.',
      who: [{ heading: 'Who sends it', roles: ['executive-officer'] }], wait: { text: 'You can add time slots now.', href: itemUrl(s.item.id) + '/slots', label: 'Add time slots' } };
  }
  if (local && s.review === 'submitted') return { ...base, state: 'waiting', eyebrow: 'With the Ministry', title: `The Ministry is reviewing ${name}`, lead: 'Nothing to do here until they decide. The decision shows on this page.',
    who: [{ heading: 'Who has it now', roles: ['catalogue-reviewer'] }], wait: { text: 'Add time slots now so selling can start the day it is approved.', href: itemUrl(s.item.id) + '/slots', label: 'Add time slots' } };
  if (!s.listed && s.awaitingSwitchOn && s.openSlots) return { ...base, state: v.manageDevices ? 'now' : 'waiting', title: `${name} is ready for switch-on`, lead: switchOnLead(v),
    action: counterStep(v), who: [{ heading: 'Who sends it for switch-on', roles: ['executive-officer'] }] };
  if (!s.listed && !s.awaitingSwitchOn) return { ...base, state: 'waiting', title: `${name} is approved but not listed yet`, lead: s.current ? 'Check the listing requirements under More details.' : 'The approved price is not in effect yet. It lists on its start date.', who: [{ heading: 'Who can help', roles: ['executive-officer'] }] };
  if (!s.openSlots) {
    const mine = v.propose;
    return { ...base, state: mine ? 'now' : 'waiting', title: mine ? `Add time slots for ${name}` : `Waiting for time slots for ${name}`,
      lead: mine ? 'The counter sells only for a slot with places. Add the first date, time and capacity.' : `${roleLabel(maker(v))} adds the dates, times and capacity.`,
      who: mine ? [] : [{ heading: 'Who adds them', roles: [maker(v)] }], action: mine ? { href: itemUrl(s.item.id) + '/slots', label: 'Add time slots' } : undefined };
  }
  return { ...base, state: 'done', title: `${name} is ready to sell`, lead: `Listed at ${s.current ? money(s.current.amountMinor) : 'the approved price'} with ${s.openSlots} open slot${s.openSlots === 1 ? '' : 's'}. Cashiers can sell it once the counter is set up.`,
    action: counterStep(v) ?? { href: itemUrl(s.item.id) + '/slots', label: 'See the slots' } };
}

// The catalogue list: the next thing to do across all items.
export function catalogueGuide(states: ItemState[], v: CatalogueViewer, moduleOpen: boolean): Guide {
  const g = catalogueState(states, v, moduleOpen);
  // A proposer can always add another item; the Classic module bar is the only other way there.
  return v.propose && moduleOpen && states.length && g.action?.href !== '/temple/catalogue/new' ? { ...g, links: [{ href: '/temple/catalogue/new', label: 'Add another darshan or seva' }] } : g;
}
function catalogueState(states: ItemState[], v: CatalogueViewer, moduleOpen: boolean): Guide {
  const base = { id: 'catalogue', kicker: KICKER, more: 'plain' as const };
  if (!moduleOpen) return { ...base, state: 'blocked', title: 'E-ticketing setup is not open yet', lead: 'Items and prices can be set up once the Ministry opens setup.', action: { href: '/temple/settings', label: 'Open e-ticketing' }, who: [{ heading: 'Who asks the Ministry', roles: ['executive-officer'] }] };
  if (!states.length) return v.propose
    ? { ...base, state: 'now', title: 'Add your first darshan or seva', lead: 'Name it and choose its type. You set the price right after.', action: { href: '/temple/catalogue/new', label: 'Add a darshan or seva' }, who: [{ heading: 'Who approves the prices', roles: [approver(v)] }] }
    : { ...base, state: 'waiting', title: 'Waiting for the first darshan or seva', lead: `${roleLabel(maker(v))} adds the items and proposes their prices. You approve each price here.`, who: [{ heading: 'Who adds them', roles: [maker(v)] }] };
  // The item that needs this person first; otherwise the first one waiting on someone else.
  const mine = states.find(s => (s.pending && !s.pending.approval && v.approve(s.pending)) || (!s.current && !s.pending && !s.item.tariffs.some(t => t.approval) && v.propose)
    || (v.submit && (s.current || s.item.tariffs.some(t => t.approval)) && s.item.source !== 'statewide' && ['draft', 'rejected', 'unreviewed'].includes(s.review)));
  if (mine) {
    const name = mine.item.name;
    if (mine.pending && v.approve(mine.pending)) return { ...base, state: 'now', eyebrow: 'Your decision', title: `Approve the ${money(mine.pending.amountMinor)} price for ${name}`, lead: 'Check the amount, the start date and the reason, then approve on the item’s page.', action: { href: itemUrl(mine.item.id) + '#pending-tariff', label: 'Review the price' }, who: [{ heading: 'Proposed by', roles: [maker(v)] }] };
    if (!mine.current && !mine.pending) return { ...base, state: 'now', title: `Set the price for ${name}`, lead: 'Enter the amount and the date it starts. A different person approves it.', action: { href: itemUrl(mine.item.id), label: 'Set the price' }, who: [{ heading: 'Who approves it', roles: [approver(v)] }] };
    return { ...base, state: 'now', title: `Send ${name} to the Ministry for approval`, lead: 'Its price is approved. The Ministry approves the item before it can be sold.', action: { href: itemUrl(mine.item.id), label: 'Send to the Ministry' }, who: [{ heading: 'Who reviews it at the Ministry', roles: ['catalogue-reviewer'] }] };
  }
  const waiting = states.find(s => !(s.listed && s.openSlots) && !(s.awaitingSwitchOn && s.openSlots));
  if (waiting) {
    const name = waiting.item.name;
    if (waiting.pending) return { ...base, state: 'waiting', title: `Waiting for the ${money(waiting.pending.amountMinor)} price of ${name} to be approved`, lead: `${roleLabel(approver(v))} approves it.`, who: [{ heading: 'Who approves it', roles: [approver(v)] }] };
    if (!waiting.current && !waiting.item.tariffs.some(t => t.approval)) return { ...base, state: 'waiting', title: `Waiting for a price for ${name}`, lead: `${roleLabel(maker(v))} proposes it.`, who: [{ heading: 'Who sets it', roles: [maker(v)] }] };
    if (waiting.review === 'submitted') return { ...base, state: 'waiting', eyebrow: 'With the Ministry', title: `The Ministry is reviewing ${name}`, lead: 'Nothing to do until they decide.', who: [{ heading: 'Who has it now', roles: ['catalogue-reviewer'] }], wait: { text: 'Add time slots now so selling can start the day it is approved.', href: itemUrl(waiting.item.id) + '/slots', label: 'Add time slots' } };
    if (['draft', 'rejected', 'unreviewed'].includes(waiting.review) && waiting.item.source !== 'statewide') return { ...base, state: 'waiting', title: `Waiting for ${name} to be sent to the Ministry`, lead: 'The Executive Officer sends it.', who: [{ heading: 'Who sends it', roles: ['executive-officer'] }] };
    if (!waiting.openSlots) return v.propose
      ? { ...base, state: 'now', title: `Add time slots for ${name}`, lead: 'The counter sells only for a slot with places.', action: { href: itemUrl(waiting.item.id) + '/slots', label: 'Add time slots' } }
      : { ...base, state: 'waiting', title: `Waiting for time slots for ${name}`, lead: `${roleLabel(maker(v))} adds them.`, who: [{ heading: 'Who adds them', roles: [maker(v)] }] };
    return { ...base, state: 'waiting', title: `${name} is approved but not listed yet`, lead: 'Open the item to see what is missing.', action: { href: itemUrl(waiting.item.id), label: 'Open the item' } };
  }
  const all = states.length === 1 ? states[0].item.name + ' is' : 'All ' + states.length + ' items are';
  if (states.some(s => !s.listed)) return { ...base, state: v.manageDevices ? 'now' : 'waiting', title: `${all} ready for switch-on`, lead: 'Prices approved, Ministry approval given, slots open. ' + switchOnLead(v),
    action: counterStep(v, 'Choose what each counter sells'), who: [{ heading: 'Who sends it for switch-on', roles: ['executive-officer'] }] };
  return { ...base, state: 'done', title: `${all} ready to sell`, lead: 'Prices approved, Ministry approval given, slots open.',
    action: counterStep(v, 'Choose what each counter sells') ?? (v.propose ? { href: '/temple/catalogue/new', label: 'Add another darshan or seva' } : undefined) };
}

export function newItemGuide(v: CatalogueViewer): Guide {
  return { id: 'new-item', kicker: KICKER, state: 'now', title: 'Add a darshan or seva', lead: 'Name it and choose its type. You set the price on the next page.',
    forms: [/action="\/v1\/ticketing\/items"/], who: [{ heading: 'Who approves the price later', roles: [approver(v)] }], more: 'closed', moreLabel: 'More details' };
}
export function slotsGuide(itemName: string, count: number, canCreate: boolean, writable: boolean, v: CatalogueViewer): Guide {
  const base = { id: 'slots', kicker: KICKER, more: 'open' as const, moreLabel: 'Days', side: true };
  if (!writable) return { ...base, state: 'blocked', title: `Slots for ${itemName} are on hold`, lead: 'Check the item’s approval and the e-ticketing status.', who: [{ heading: 'Who can help', roles: ['executive-officer'] }] };
  if (canCreate) return { ...base, state: 'now', title: 'Add a day', lead: count ? 'The counter sells all day (24 hours) with no limit, unless you set times or a limit.' : `No day is open for ${itemName} yet. Add the first one; the counter sells all day with no limit.`,
    forms: ['slot-create'], action: count ? counterStep(v) : undefined };
  return { ...base, state: 'waiting', title: count ? `${count} slot${count === 1 ? '' : 's'} for ${itemName}` : `No time slots for ${itemName} yet`, lead: `${roleLabel(maker(v))} opens and changes slots.`, who: [{ heading: 'Who adds them', roles: [maker(v)] }] };
}

// ---- Ministry catalogue reviewer. ----
export function reviewGuide(itemName: string, templeName: string, submitted: boolean, decidedLabel: string): Guide {
  const base = { id: 'review', kicker: 'E-ticketing · Ministry review', moreLabel: 'More details: temple, service type, receipt photo and history' };
  if (submitted) return { ...base, state: 'now', eyebrow: 'Your decision', title: `Approve ${itemName} for ${templeName}`, lead: 'Check the item and its history. Approving lets the temple sell it at its own approved price.',
    who: [{ heading: 'Sent by', roles: ['executive-officer'] }, { heading: 'Who sets it up at the temple', roles: ['ticketing-administrator'] }], forms: ['approve'], back: ['reject'] };
  return { ...base, state: 'done', title: `${itemName} · ${decidedLabel}`, lead: 'Nothing to decide here. The temple sees the decision on the item’s page.', who: [{ heading: 'Temple contact', roles: ['executive-officer'] }] };
}
export function reviewQueueGuide(queue: { id: string; name: string; temple: string }[]): Guide {
  const base = { id: 'review-queue', kicker: 'E-ticketing · Ministry review', more: 'open' as const, moreLabel: 'Statewide definitions and the full queue' };
  if (!queue.length) return { ...base, state: 'done', title: 'Nothing waiting for your review', lead: 'New items appear here when a temple sends them.' };
  const first = queue[0];
  return { ...base, state: 'now', eyebrow: 'Your decision', title: queue.length === 1 ? `Review ${first.name} from ${first.temple}` : `${queue.length} items wait for your review`,
    lead: queue.length === 1 ? 'Approve it or send it back with a reason.' : 'Take them one at a time, oldest first.', action: { href: '/ministry/catalogue/offerings/' + encodeURIComponent(first.id), label: queue.length === 1 ? 'Review the item' : 'Review the first' } };
}

// ---- Queues: reprints, refunds, gate exceptions, verification, policies. ----
type QueueGuideInput = { id: string; kicker: string; pending: number; canDecide: boolean; ownPending?: number; what: string; whats: string; decider: string; asker: string[]; emptyAction?: { href: string; label: string }; more?: Guide['more']; moreLabel?: string; note?: string; checker?: string[] };
// Same-person rule (src/escalation.ts): a request raised by someone who also approves it goes straight to the Executive Officer.
export function escalatedNote(pending: { escalation?: unknown }[]): string | undefined {
  const n = pending.filter(r => r.escalation).length;
  return n ? (n === 1 ? 'One request' : `${n} requests`) + ' raised by someone who also approves them went straight to the Executive Officer.' : undefined;
}
export function queueGuide(q: QueueGuideInput): Guide {
  const base = { id: q.id, kicker: q.kicker, more: q.more ?? 'plain' as const, moreLabel: q.moreLabel };
  if (q.canDecide && q.pending) return { ...base, state: 'now', eyebrow: 'Your decision', title: q.pending === 1 ? `Decide one ${q.what}` : `Decide ${q.pending} ${q.whats}`,
    lead: 'Check each request and its reason below, then approve or reject it. The person who asked cannot decide it.' + (q.note ? ' ' + q.note : ''), who: [{ heading: 'Who asked', roles: q.asker }] };
  const check = q.checker?.length ? [{ heading: 'Who checks first', roles: q.checker }] : [];
  if (q.pending) return { ...base, state: 'waiting', title: q.pending === 1 ? `One ${q.what} waits for a decision` : `${q.pending} ${q.whats} wait for a decision`, lead: `${roleLabel(q.decider)} decides. You will see the result below.` + (q.note ? ' ' + q.note : ''), who: [...check, { heading: 'Who decides', roles: [q.decider] }] };
  return { ...base, state: 'done', title: `No ${q.whats} waiting`, lead: (q.canDecide ? 'New requests appear here as soon as someone asks.' : `Requests go to the ${roleLabel(q.decider)}.`) + (q.note ? ' ' + q.note : ''), action: q.emptyAction, who: q.canDecide ? [] : [...check, { heading: 'Who decides', roles: [q.decider] }] };
}

// ---- Gate, tills, devices, counter assignments, settlement. ----
export function gateGuide(station: string, scans: number): Guide {
  return { id: 'gate', kicker: 'E-ticketing · Gate', state: 'now', title: `Who helps at gate ${station}`, lead: 'Admit only when the screen says Let in. A refused ticket outside its day can be sent for an exception.',
    who: [{ heading: 'Who decides exceptions', roles: ['ticketing-administrator'] }, { heading: 'Scanner or device problems', roles: ['ticketing-administrator'] }], more: 'plain', listFirst: true, help: scans ? undefined : 'Nothing scanned yet today. If the scanner does not read, type the code under the QR.' };
}
export function tillsGuide(view: { canIssue: boolean; canDecide: boolean; ownStatus?: string; openCount: number; issueAvailable: boolean; waitingReceive: number; waitingReview: number }, station?: string): Guide {
  const base = { id: 'tills', kicker: 'E-ticketing · Cash tills', more: 'plain' as const };
  if (station) {
    const status = view.ownStatus;
    if (status === 'open') return { ...base, state: 'done', title: 'Your cash till is open', lead: 'You can take cash at this counter. Close the shift from the till row below when you finish.', action: { href: '/temple/counter', label: 'Sell tickets' }, who: [{ heading: 'Who settles your shift', roles: ['ticketing-administrator'] }] };
    if (status === 'issued') return { ...base, state: 'now', title: 'Count your opening cash', lead: 'Count the money you were given, enter the amount in the till row below and accept it. The till opens when the amounts match.', who: [{ heading: 'Who gave it', roles: ['ticketing-administrator'] }] };
    if (status === 'closing') return { ...base, state: 'waiting', title: 'Cash handover in progress', lead: 'Your count is recorded. The E-ticket administrator receives and counts the cash. No cash sales until a new till is open.', who: [{ heading: 'Who receives it', roles: ['ticketing-administrator'] }] };
    if (status === 'float_disputed') return { ...base, state: 'waiting', title: 'Your count did not match', lead: 'The E-ticket administrator cancels the float and gives it again. Count once more when it arrives.', who: [{ heading: 'Who re-issues it', roles: ['ticketing-administrator'] }] };
    return { ...base, state: 'waiting', title: 'Ask for your opening cash', lead: 'The E-ticket administrator gives you the starting cash for this counter. Copy the request below and call them.', who: [{ heading: 'Who gives it', roles: ['ticketing-administrator'] }] };
  }
  if (view.canDecide && view.waitingReview) return { ...base, state: 'now', eyebrow: 'Your decision', title: view.waitingReview === 1 ? 'Decide one till difference' : `Decide ${view.waitingReview} till differences`, lead: 'A count differed from the expected amount. Check the row below, then accept the variance with a reason or leave it for review.', who: [{ heading: 'Who handled the cash', roles: ['ticketing-administrator'] }] };
  if (view.canIssue && view.waitingReceive) return { ...base, state: 'now', title: view.waitingReceive === 1 ? 'Receive a cashier’s cash' : `Receive cash from ${view.waitingReceive} cashiers`, lead: 'Count the money yourself, enter the amount in the till row and select Receive cash. The cashier’s count stays hidden.', who: [{ heading: 'If the counts differ', roles: ['finance-approver'] }] };
  if (view.canIssue && view.issueAvailable) return { ...base, state: 'now', title: 'Give a cashier starting cash', lead: 'Choose the counter and cashier, count the change you hand over and issue it. The cashier accepts it before selling.', forms: ['till-issue'], who: [{ heading: 'Who counts it next', roles: ['cashier'] }],
    strip: [/<h3>Give a cashier starting cash<\/h3><p>[^<]*<\/p>/] };
  if (view.canIssue) return { ...base, state: 'done', title: view.openCount ? `${view.openCount} till${view.openCount === 1 ? '' : 's'} open` : 'No cashier to give cash to yet', lead: view.openCount ? 'Every assigned cashier has a till. Receive the cash when a shift closes.' : 'A cashier needs a counter assignment first.', who: view.openCount ? [] : [{ heading: 'Who assigns cashiers', roles: ['access-administrator'] }] };
  return { ...base, state: 'done', title: 'Cash tills of the day', lead: 'Floats, counts and variances for each counter.', who: [{ heading: 'Who runs the tills', roles: ['ticketing-administrator'] }] };
}
// registrars: the people who hold device.register now, each with the role that gives it (a grant issued before the roles were simplified
// may still carry it on device support, and a ticketing supervisor's older grant may lack it). role: the viewer's active role.
export function devicesGuide(o: { counters: number; activePrinters: number; unassignedActive: number; countersWithoutPrinter: string[]; canRegister: boolean; canManage: boolean;
  registrars?: (Person & { role: string })[]; role?: string }): Guide {
  // The page below the card is tabbed (Counters, Printers, Gate devices; src/device-view.ts), so it stays in place rather than under "More details".
  const base = { id: 'devices', kicker: 'E-ticketing · Counters and printers', more: 'plain' as const, strip: [/<details class="device-new"[^>]*><summary>[^<]*<\/summary><\/details>/] };
  if (!o.counters && o.canRegister) return { ...base, state: 'now', title: 'Register the first counter', lead: 'A counter is where a cashier sells. Give it a short ID and a name.', forms: ['counter-register'], who: [{ heading: 'Who sells there', roles: ['cashier'] }] };
  if (!o.counters) {
    const others = (o.registrars ?? []).filter(p => !p.you);
    const who: Who[] = others.length ? [{ heading: 'Who can register them now', roles: others.map(p => p.role), people: others }] : [];
    // A supervisor whose grant predates device registration moving to their role: say so, and who can reissue it.
    if (o.role === 'ticketing-supervisor') return { ...base, state: 'blocked', title: 'Your grant cannot register counters yet',
      lead: 'Registering counters and printers is part of the E-ticket administrator role now, but your assignment was issued before that change. Ask the access administrator to reissue it' + (others.length ? ', or ask the person below to register the counter.' : '.'),
      who: [...who, { heading: 'Who reissues your assignment', roles: ['access-administrator'] }] };
    return { ...base, state: 'waiting', title: 'No counter registered yet', lead: 'The E-ticket administrator registers counters and printers.', who: who.length ? who : [{ heading: 'Who registers them', roles: ['ticketing-administrator'] }] };
  }
  if (!o.activePrinters && !o.unassignedActive) return o.canRegister ? { ...base, state: 'now', title: 'Register a printer', lead: 'Cashiers cannot print tickets until a printer is registered and assigned to their counter.', forms: ['printer-register'], who: [{ heading: 'Who prints there', roles: ['cashier'] }] }
    : { ...base, state: 'waiting', title: 'No printer registered yet', lead: 'The E-ticket administrator registers the printer and assigns it to a counter.', who: [{ heading: 'Who registers it', roles: ['ticketing-administrator'] }] };
  // The assign form stays beside its printer in the Printers tab (several printers can wait at once); waiting printers are shown open there.
  if (o.unassignedActive) return o.canManage ? { ...base, state: 'now', title: o.unassignedActive === 1 ? 'Assign the printer to a counter' : `Assign ${o.unassignedActive} printers to counters`, lead: 'In the Printers tab below, open the printer, choose the counter and give a reason. Cashiers there can print right after.', action: { href: '#printers', label: 'Open the Printers tab' }, who: [{ heading: 'Who prints there', roles: ['cashier'] }] }
    : { ...base, state: 'waiting', title: 'A printer waits to be assigned', lead: 'The E-ticket administrator assigns printers to counters.', who: [{ heading: 'Who assigns it', roles: ['ticketing-administrator'] }] };
  if (o.countersWithoutPrinter.length) return { ...base, state: o.canRegister ? 'now' : 'waiting', title: `${o.countersWithoutPrinter.join(', ')} ${o.countersWithoutPrinter.length === 1 ? 'has' : 'have'} no printer`, lead: 'Register another printer or move one, so that counter can print tickets.', forms: o.canRegister ? ['printer-register'] : [], who: [{ heading: o.canRegister ? 'Who prints there' : 'Who registers it', roles: [o.canRegister ? 'cashier' : 'ticketing-administrator'] }] };
  return { ...base, state: 'done', title: 'Counters and printers are ready', lead: `${o.counters} counter${o.counters === 1 ? '' : 's'}, each with an active printer.`, action: o.canManage ? { href: '/temple/counter/tickets', label: 'Choose what each counter sells' } : undefined, who: [{ heading: 'Device problems', roles: ['ticketing-administrator'] }] };
}
export function assignTicketsGuide(counter: string | null, summary: string | null, counters: number, canRegister = false): Guide {
  const base = { id: 'assign-tickets', kicker: 'E-ticketing · Counters', more: 'plain' as const };
  if (!counters) return canRegister
    ? { ...base, state: 'now', title: 'Register your first counter', lead: 'A counter is the desk where a cashier sells. Create it on the Counters page, then come back here to choose what it sells.',
      action: { href: '/temple/counters', label: 'Create a counter' }, who: [{ heading: 'Who sells there', roles: ['cashier'] }] }
    : { ...base, state: 'waiting', title: 'No counter registered yet', lead: 'The E-ticket administrator registers the counters first, under Counters and printers.', who: [{ heading: 'Who registers them', roles: ['ticketing-administrator'] }] };
  if (!counter) return { ...base, state: 'now', title: 'Choose a counter', lead: 'Pick the counter below to see and change which tickets it sells.' };
  return { ...base, state: 'now', title: `Choose what ${counter} sells`, lead: `Now: ${summary ?? 'all tickets'}. All tickets, selected ones, or pause sales; give a reason and save.`, forms: ['counter-offerings'], who: [{ heading: 'Who sells here', roles: ['cashier'] }] };
}
export function settlementGuide(balanced: boolean, day: string, openRefunds: number, unresolved: number): Guide {
  const base = { id: 'settlement', kicker: 'E-ticketing · Settlement', more: 'plain' as const };
  if (!balanced) return { ...base, state: 'now', title: `The statement for ${day} does not balance`, lead: 'Ledger collections or refunds differ from the payments captured. Check the figures and exceptions below before closing the day.', who: [{ heading: 'Who can explain a difference', roles: ['ticketing-administrator'] }, { heading: 'Who decides refunds', roles: ['finance-approver'] }] };
  if (unresolved || openRefunds) return { ...base, state: 'waiting', title: `${day} balances; ${unresolved ? unresolved + ' payment' + (unresolved === 1 ? '' : 's') + ' without a booking' : openRefunds + ' refund' + (openRefunds === 1 ? '' : 's') + ' open'}`, lead: 'The totals match. The exceptions below still need a refund decision.', who: [{ heading: 'Who decides refunds', roles: ['finance-approver'] }] };
  return { ...base, state: 'done', title: `${day} balances`, lead: 'Collections match captured payments and refunds match payouts.' };
}
export function policiesGuide(view: { canPropose: boolean; canApprove: boolean; proposed: number; missing: string[]; eoFinal?: boolean }): Guide {
  const base = { id: 'policies', kicker: 'E-ticketing · Policies', more: 'plain' as const };
  const approver = view.eoFinal ? 'executive-officer' : 'appointed-administrator';
  const proposer = view.eoFinal ? 'accountant' : 'executive-officer';
  if (view.canApprove && view.proposed) return { ...base, state: 'now', eyebrow: 'Your decision', title: view.proposed === 1 ? 'Decide one proposed policy version' : `Decide ${view.proposed} proposed policy versions`, lead: 'Check the parameters and the start date in the Versions table below, then approve or reject with a note.', who: [{ heading: 'Who proposed it', roles: [proposer] }] };
  if (view.proposed) return { ...base, state: 'waiting', title: view.proposed === 1 ? 'One policy version waits for approval' : `${view.proposed} policy versions wait for approval`, lead: `${roleLabel(approver)} decides it; the proposer cannot.`, who: [{ heading: 'Who approves it', roles: [approver] }] };
  if (view.canPropose) return { ...base, state: view.missing.length ? 'now' : 'done', title: view.missing.length ? `Propose a policy for ${view.missing.join(', ')}` : 'Refund, gate-exception and till policies are set', lead: view.missing.length ? 'Without a temple version the pilot default applies. Propose one below; a different person approves it.' : 'Propose a new version below only when the rules change.', who: [{ heading: 'Who approves a version', roles: [approver] }] };
  return { ...base, state: 'done', title: 'Policies in effect', lead: 'The refund, gate-exception and till rules this temple works under.', who: [{ heading: 'Who proposes a change', roles: [proposer] }] };
}
export function verificationGuide(ready: number, waiting: number): Guide {
  const base = { id: 'verification', kicker: 'E-ticketing · Verification', more: 'plain' as const };
  if (ready) return { ...base, state: 'now', title: ready === 1 ? 'Check one request' : `Check ${ready} requests`, lead: 'Compare each with the original record, then confirm you checked it. The Executive Officer decides after your check.', who: [{ heading: 'Who decides next', roles: ['executive-officer'] }] };
  if (waiting) return { ...base, state: 'waiting', title: waiting === 1 ? 'One request waits for another verifier' : `${waiting} requests wait for another verifier`, lead: 'You cannot check these yourself.', who: [{ heading: 'Who can', roles: ['workflow-verifier'] }] };
  return { ...base, state: 'done', title: 'Nothing to check', lead: 'New shared requests appear here when a maker submits them.' };
}
