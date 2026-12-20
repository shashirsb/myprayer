// Pilgrim amenities (module 14) pages in the E-tickets and Donations look: the Today board for the administrator, the EO and the supervisor, and the
// shared pieces of the Counters, Prices and Claims pages. Presentation only: every button opens a full page that holds the same form, and every
// form posts the same fields to the same endpoints (src/amenities.ts, src/amenities-ops.ts authorize and decide everything). Nothing here decides.
//
// Approvals: whoever may decide an item (the EO of an EO-final temple, or the person holding the approval power) sees Approve and Send back on this
// page, on the item's own page and in the bell. The person who asked never decides their own request: they see who it is waiting for, by name.
import { escapeHtml } from './drawer.ts';
import { chip } from './layout.ts';
import { amenityKindLabels, vehicleClassLabels } from './amenities-policy.ts';
import { hoursText, nameOf } from './amenities-desk.ts';
import type { AmenityView } from './amenities-desk.ts';
import type { People } from './eticket-path.ts';

const e = escapeHtml;
type Point = AmenityView['points'][number];
export const amenitiesHome = '/temple/amenities';
export const countersUrl = amenitiesHome + '/counters';
export const pricesUrl = amenitiesHome + '/prices';
export const claimsUrl = amenitiesHome + '/claims';
export const servicesUrl = amenitiesHome + '/services';
export const routesUrl = amenitiesHome + '/routes';
export const pointLink = (id: string, panel?: string) => amenitiesHome + '/' + encodeURIComponent(id) + (panel ? '/' + panel : '');

// ---- Small building blocks shared by every amenities page (the E-tickets and Assets cards) ----
export const card = (title: string, body: string, attr = '') => `<div class="pa-card"${attr ? ' ' + attr : ''}>${title ? `<h2>${e(title)}</h2>` : ''}${body}</div>`;
export const btn = (label: string, href: string, primary = false, attr = '') => `<a class="button${primary ? '' : ' btn-secondary'}" href="${e(href)}"${attr ? ' ' + attr : ''}>${e(label)}</a>`;
export const dark = (label: string, href: string, attr = '') => `<a class="button am-dark" href="${e(href)}"${attr ? ' ' + attr : ''}>${e(label)}</a>`;
export const job = (title: string, text: string, action: string, attr = '') => `<div class="pa-job"${attr ? ' ' + attr : ''}><div><b>${e(title)}</b><span>${e(text)}</span></div><div>${action}</div></div>`;
export const tile = (label: string, value: number | string, note: string, href: string) => `<a class="pa-tile am-tile" href="${e(href)}"><small>${e(label)}</small><b>${e(String(value))}</b><span>${note ? e(note) : '&nbsp;'}</span></a>`;
export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const rupees = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const label = (pairs: [string, string][], v: string) => pairs.find(([x]) => x === v)?.[1] ?? v;
const isDeposit = (k: string) => k === 'footwear' || k === 'baggage' || k === 'phone';
const isVisit = (k: string) => k === 'bathing' || k === 'rest';
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]!.toUpperCase()).join('');
const firstName = (name: string) => name.split(' ')[0] ?? name;
export const unitWords = (u: string) => u === 'token' ? 'per token' : u === 'item' ? 'per item' : u === 'person' ? 'per person' : 'per ' + label(vehicleClassLabels, u).toLowerCase();

// The people who act here, by name. "who" is a person id; the EO is named wherever a decision waits for one.
export const personName = (people: People, id?: string | null) => (id && nameOf(people, id)) || 'a colleague';
export const eoName = (people: People) => (people['executive-officer'] ?? []).find(p => !p.you)?.name ?? (people['executive-officer'] ?? [])[0]?.name;
export const adminNames = (people: People) => [...(people['amenities-administrator'] ?? []), ...(people['module-supervisor'] ?? [])].map(p => p.name).filter((n, i, a) => a.indexOf(n) === i);
// "Ramachandra Upadhyaya, the EO" (or a plain "The Executive Officer" when nobody holds the role yet).
export const eoWords = (people: People) => { const n = eoName(people); return n ? `${n} (EO)` : 'the Executive Officer'; };

// ---- What waits for this person ----
export type Todo = { kind: string; title: string; detail: string; href: string; action: string; urgent?: boolean; decide?: [string, string]; mine?: boolean };
// `decide`: the two buttons of a decision (approve, send back); both open the item's page, where the form with its short note is.
export function todoItems(v: AmenityView, people: People): Todo[] {
  const out: Todo[] = [];
  const who = (id: string) => personName(people, id);
  for (const p of v.points) {
    if (v.can.supervise || v.can.decide) {
      if (p.lostPending) out.push({ kind: 'lost', title: `${plural(p.lostPending, 'lost-token claim')} at ${p.name}`, detail: 'A pilgrim is waiting at the counter. Check what they describe, then release the items or reject the claim.', href: pointLink(p.id, 'lost'), action: 'Decide the claim', urgent: true, decide: ['Release the items', 'Reject the claim'] });
      if (p.handover?.status === 'disputed') out.push({ kind: 'dispute', title: `The two counts do not match at ${p.name}`, detail: 'Recount the racks with both attendants, then write down what you found.', href: pointLink(p.id, 'custody'), action: 'Resolve the count', urgent: true });
      if (p.kind === 'parking' && p.lostPassPending) out.push({ kind: 'lost-pass', title: `${plural(p.lostPassPending, 'lost-pass claim')} at ${p.name}`, detail: 'A driver is waiting at the exit. Check what was seen, then release the vehicle or reject the claim.', href: pointLink(p.id, 'parking'), action: 'Decide the claim', urgent: true, decide: ['Release the vehicle', 'Reject the claim'] });
    }
    if (v.can.supervise) {
      if (p.locked) out.push({ kind: 'locked', title: `${plural(p.locked, 'deposit')} locked at ${p.name}`, detail: 'Wrong check codes were tried too often. Only a lost-token claim can release them now.', href: pointLink(p.id, 'lost'), action: 'Open lost tokens', urgent: true });
      if (isDeposit(p.kind) && p.status === 'open' && !p.custodian && (p.held ?? 0) > 0) out.push({ kind: 'nobody', title: `Nobody is in charge of ${p.name}`, detail: `${p.held} deposits are on the racks. Give the counter to an attendant on duty.`, href: pointLink(p.id, 'custody'), action: 'Give custody' });
      if (p.kind === 'tonsure' && p.status === 'open' && !p.barbersToday.length) out.push({ kind: 'barbers', title: `No barber on duty today at ${p.name}`, detail: 'Walk-ins cannot be checked in until a barber is on duty.', href: pointLink(p.id, 'barbers'), action: 'Put barbers on duty' });
      if (p.status === 'closed') out.push({ kind: 'closed', title: `${p.name} is closed`, detail: `Open it when an attendant is ready. Hours: ${hoursText(p)}.`, href: pointLink(p.id, 'settings'), action: 'Open or close' });
      if (p.unclaimed && !p.disposalPending) out.push({ kind: 'unclaimed', title: `${plural(p.unclaimed, 'item')} not collected at ${p.name}`, detail: 'Kept for the keeping period. After it, propose how to dispose of them; the EO decides.', href: pointLink(p.id, 'unclaimed'), action: 'See uncollected items' });
    }
    if (v.can.approve && p.disposalPending) out.push({ kind: 'disposal', title: `${plural(p.disposalPending, 'disposal')} to decide at ${p.name}`, detail: 'Items nobody collected. Check the method and the reason, then approve or keep holding them.', href: pointLink(p.id, 'unclaimed'), action: 'Decide', decide: ['Approve', 'Keep holding'] });
    if (v.can.fee && p.feeProposal && p.feeProposal.proposedBy !== v.personId)
      out.push({ kind: 'fee', title: `Price for ${p.name}: ${rupees(p.feeProposal.amountMinor)} ${unitWords(p.feeProposal.unit)}`, detail: `Asked by ${who(p.feeProposal.proposedBy)}: “${p.feeProposal.reason}”. Nothing is charged until you approve.`, href: pointLink(p.id, 'fees'), action: 'Approve or reject', decide: ['Approve', 'Reject'] });
  }
  if (v.can.approve) for (const s of v.services.filter(s => s.status === 'pending' && s.proposedBy !== v.personId))
    out.push({ kind: 'service', title: `New vehicle service: ${s.name} (${s.amountMinor ? rupees(s.amountMinor) : 'free'})`, detail: `Asked by ${who(s.proposedBy)}. It is offered at the counter only after you approve.`, href: servicesUrl, action: 'Approve or send back', decide: ['Approve', 'Send back'] });
  if (v.can.publish) for (const r of v.routes.filter(r => r.status === 'draft' && r.draftedBy !== v.personId))
    out.push({ kind: 'route', title: `Route to publish: ${r.name}`, detail: `Drafted by ${who(r.draftedBy)}. Pilgrims see it on the public page once you publish.`, href: routesUrl, action: 'Publish or withdraw', decide: ['Publish', 'Withdraw'] });
  return out.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
}
// What this person asked for and is waiting on someone else to decide: the same items, from the asker's side (named approver, never a code).
export function waitingOn(v: AmenityView, people: People): [string, string][] {
  const out: [string, string][] = [], who = eoWords(people);
  for (const p of v.points) if (p.feeProposal?.proposedBy === v.personId) out.push([`Price for ${p.name}: ${rupees(p.feeProposal.amountMinor)} ${unitWords(p.feeProposal.unit)}`, `Waiting for ${who} to approve it.`]);
  for (const s of v.services.filter(s => s.status === 'pending' && s.proposedBy === v.personId)) out.push([`Vehicle service: ${s.name}`, `Waiting for ${who} to approve it.`]);
  for (const r of v.routes.filter(r => r.status === 'draft' && r.draftedBy === v.personId)) out.push([`Route: ${r.name}`, `Waiting for ${who} to publish it.`]);
  return out;
}
const todoRow = (t: Todo) => job(t.title, t.detail, t.decide ? `<span class="am-two-btn">${dark(t.decide[0], t.href)}${btn(t.decide[1], t.href)}</span>` : t.urgent ? dark(t.action, t.href) : btn(t.action, t.href), `data-wait="${e(t.kind)}"${t.urgent ? ' data-urgent' : ''}${t.decide ? ' data-decide' : ''}`);

// ---- Who does what, as named people ----
const personTile = (name: string, what: string, role: string) => `<div class="am-person" data-person-role="${e(role)}"><span aria-hidden="true">${e(initials(name))}</span><div><b>${e(name)}</b><small>${e(what)}</small></div></div>`;
export function whoDoesWhat(people: People, me: string) {
  const seen = new Set<string>(), cards: string[] = [];
  const add = (role: string, what: string, max = 3) => { for (const p of (people[role] ?? []).slice(0, max)) { const id = p.login ?? p.name; if (seen.has(id) || p.you) continue; seen.add(id); cards.push(personTile(p.name, what, role)); } };
  add('amenities-administrator', 'Amenities administrator: sets up counters, prices, services and routes, opens counters');
  add('module-supervisor', 'Supervisor: opens counters, puts barbers on duty, decides lost tokens');
  add('executive-officer', 'EO: approves prices, services, routes and disposals; decides claims and count disagreements', 1);
  add('cashier', 'Counter staff: deposits, returns, entries, parking', 4);
  add('ritual-worker', 'Barber or priest: finishes the tonsure and vehicle services given to them', 4);
  void me;
  return cards.length ? `<div class="am-people">${cards.join('')}</div>` : '<p class="pa-none">Nobody is on the roster for amenities yet.</p>';
}

// ---- Counters now (a compact line per counter) ----
export function nowText(p: Point) {
  return isDeposit(p.kind) ? `${p.held ?? 0} held of ${p.capacity}` : isVisit(p.kind) ? `${p.inside ?? 0} ${(p.inside ?? 0) === 1 ? 'group' : 'groups'} inside` : p.kind === 'tonsure' ? `${p.today?.booked ?? 0} waiting · ${p.today?.checkedIn ?? 0} in the chair · ${p.today?.completed ?? 0} done`
    : p.kind === 'parking' ? Object.entries(p.classes ?? {}).map(([k, n]) => `${label(vehicleClassLabels, k)} ${p.classOccupancy?.[k] ?? 0}/${n}`).join(' · ') : `${p.offered ?? 0} ${(p.offered ?? 0) === 1 ? 'service' : 'services'} offered`;
}
export const stateChip = (p: Point) => p.status === 'open' ? (p.openNow ? chip('Open', 'ok') : chip('Open, outside hours', 'warn')) : p.status === 'retired' ? chip('Retired', 'neutral') : chip('Closed', 'warn');
function countersNow(v: AmenityView, people: People) {
  const rows = v.points.filter(p => p.status !== 'retired').map(p => `<tr data-tile="${e(p.code)}:${e(p.status)}"><td><a class="am-name" href="${e(pointLink(p.id))}"><b>${e(p.name)}</b></a><br><small>${e(label(amenityKindLabels, p.kind))} · ${e(hoursText(p))}</small></td>` +
    `<td>${stateChip(p)}<br><small>${e(nowText(p))}</small></td><td>${isDeposit(p.kind) ? (p.custodian ? e(personName(people, p.custodian.personId)) : '<small>Nobody in charge</small>') : '—'}</td><td>${btn('Open', pointLink(p.id))}</td></tr>`).join('');
  return rows ? `<table class="am-plain" data-counter-cards="${v.points.length}"><thead><tr><th>Counter</th><th>Now</th><th>In charge</th><th></th></tr></thead><tbody>${rows}</tbody></table>` : '<p class="pa-none">No counters yet.</p>';
}

// ---- Today, for the people who run the module (administrator, EO, supervisor, approver) ----
export function todayPage(v: AmenityView, people: People, setup: string) {
  const items = todoItems(v, people), decisions = items.filter(i => i.decide), jobs = items.filter(i => !i.decide);
  const mine = waitingOn(v, people);
  const eo = eoWords(people);
  const askers = [...new Set(decisions.map(d => /^(?:Asked|Drafted) by ([^:.]+?)[.:]/.exec(d.detail)?.[1]).filter((n): n is string => !!n && !n.startsWith('a colleague')))].map(firstName);
  const lead = decisions.length ? `Each needs a short note on its own page. ${askers.length ? askers.join(' and ') + ' asked, so' : 'You were not the one who asked, so'} the decision is yours.`
    : 'Nothing is waiting for your decision.';
  const first = card(decisions.length ? 'Decisions for you' : 'Do these first', (decisions.length ? `<p class="pa-lead">${e(lead)}</p>` : '') + (items.length ? [...decisions, ...jobs].map(todoRow).join('') : '<p class="pa-none" data-amenity-waiting="0">Nothing is waiting for you at the counters right now.</p>'), 'data-pa="first" data-amenity-waiting="' + items.length + '"');
  const waitingCard = mine.length ? card('Waiting for someone else', mine.map(([t, d]) => job(t, d, chip('Not yours to decide', 'neutral'))).join(''), 'data-pa="mine"') : '';
  const live = v.points.filter(p => p.status !== 'retired');
  const held = live.reduce((n, p) => n + (p.held ?? 0), 0);
  const claims = live.reduce((n, p) => n + (p.lostPending ?? 0) + (p.lostPassPending ?? 0) + (p.handover?.status === 'disputed' ? 1 : 0), 0);
  const tiles = `<div class="pa-tiles" data-pa="tiles">${tile('Counters open', `${live.filter(p => p.status === 'open').length} of ${live.length}`, 'now', countersUrl)}${tile('Items held', held, 'on the racks now', countersUrl)}` +
    `${tile('Claims and counts', claims, claims ? 'waiting for a decision' : 'none waiting', claimsUrl)}${tile('Decisions', decisions.length, decisions.length ? 'waiting for you' : 'none waiting', amenitiesHome)}</div>`;
  const buttons = `<p class="pa-actions">${v.can.configure ? btn('Add a counter', amenitiesHome + '/new', true, 'data-new-point') : ''}${btn('All counters', countersUrl)}</p>`;
  const counters = card('Counters now', countersNow(v, people) + buttons, 'data-pa="counters"');
  const lines = v.can.configure ? `You set up the counters, prices, vehicle services and routes. ${eo} approves what you ask for.`
    : v.can.supervise ? `You open counters, put barbers on duty and decide lost tokens. ${eo} approves prices, services, routes and disposals.`
    : `${eo} approves prices, vehicle services, routes and disposals, and decides lost tokens and count disagreements.`;
  const who = card('Who does what in amenities', `<p class="pa-lead">${e(lines)}</p>` + whoDoesWhat(people, v.personId), 'data-pa="who"');
  return `<div class="pa-page" data-am-page="amenities-today" data-amenity-board>${setup}${first}${waitingCard}${tiles}<div class="pa-two">${counters}${who}</div></div>`;
}
