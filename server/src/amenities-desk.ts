// Pilgrim amenities, the redesigned screens (UI only). One page per person's job, read from the same service reads as the classic board
// (src/amenities-ops.ts overview) and posting to the same endpoints (src/hospitality-http.ts /v1/amenities/*):
// - counterHome: "My counter" for attendants (cashiers bound to an amenity station): one card per counter, its state in plain words, one main
//   button and two or three others, all opening the existing drawers; the supervisor as a person card (name, role, Call, Copy number).
// - chairHome: barbers' and priests' "People in your chair" with the same Mark completed forms.
// - supervisorQueue: "Waiting for you" across all counters for the supervisor and the approver (Phase 2).
// - setupStops and counterCards: the officer's setup stops after the module is open, and the board as counter cards (Phase 3).
// Nothing here decides anything: every state shown is a field the service already returns, and every action is the classic form or drawer.
import { escapeHtml } from './drawer.ts';
import { form, hidden } from './hospitality-view.ts';
import { personCard, roleEmptyCard, phoneText } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import { amenityKindLabels, vehicleClassLabels } from './amenities-policy.ts';

const e = escapeHtml;
type Point = {
  id: string; code: string; kind: string; name: string; location: string; station: string; capacity: number; occupancy: number; status: string; openNow: boolean;
  opens: string; closes: string; classes: Record<string, number> | null; classOccupancy: Record<string, number> | null; custodian: { personId: string; since: string } | null;
  feeProposal: { unit: string; amountMinor: number; proposedBy: string; reason: string } | null; fees: { unit: string; amountMinor: number; version: number }[]; barbersToday: string[];
  held?: number; unclaimed?: number; lostPending?: number; lostPassPending?: number; locked?: number; handover?: { id: string; number: string; status: string } | null; inside?: number; overstays?: number;
  today?: { booked: number; checkedIn: number; completed: number; noShow: number }; parked?: number; services?: number; offered?: number;
};
type Service = { id: string; code: string; name: string; status: string; proposedBy: string; amountMinor: number };
export type AmenityView = {
  mode: 'temple' | 'counter' | 'performer'; personId: string; today: string; points: Point[]; moduleState: string; productionReady: boolean;
  work: { tonsure: { id: string; number: string; start: string; persons: number; pointCode: string }[]; vehicle: { id: string; number: string; serviceName: string; vehicleClass: string; plate: string }[] } | null;
  services: Service[]; routes: { status: string; current?: boolean; draftedBy: string; code: string; name: string }[];
  can: { configure: boolean; supervise: boolean; decide?: boolean; fee: boolean; approve: boolean; publish: boolean; perform: boolean; read: boolean };
};

export const amenitiesHome = '/temple/amenities';
const pointUrl = (id: string, panel?: string) => amenitiesHome + '/' + encodeURIComponent(id) + (panel ? '/' + panel : '');
const label = (pairs: [string, string][], v: string) => pairs.find(([x]) => x === v)?.[1] ?? v;
const isDeposit = (k: string) => k === 'footwear' || k === 'baggage' || k === 'phone';
const isVisit = (k: string) => k === 'bathing' || k === 'rest';
const rupees = (minor: number) => '₹' + (minor / 100).toFixed(minor % 100 ? 2 : 0);
// "05:00" → "5 am"; "22:30" → "10:30 pm"; a whole day reads "Open all day".
const clock = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); const ap = h! >= 12 ? 'pm' : 'am'; const h12 = ((h! + 11) % 12) + 1; return h12 + (m ? ':' + String(m).padStart(2, '0') : '') + ' ' + ap; };
export const hoursText = (p: Pick<Point, 'opens' | 'closes'>) => p.opens === '00:00' && p.closes === '23:59' ? 'Open all day' : `${clock(p.opens)} to ${clock(p.closes)}`;

// The people of the temple by role, and a name for a person id (logins on the roster are the person ids of synthetic accounts).
export function nameOf(people: People, personId: string | undefined | null) {
  if (!personId) return undefined;
  return Object.values(people).flat().find(p => p.login === personId)?.name;
}
const firstOf = (people: People, role: string) => people[role]?.find(p => !p.you) ?? people[role]?.[0];
// Who to call: the amenity supervisors (module supervisors), then the Executive Officer.
export function helpPeople(people: People) {
  const out: { role: string; person: Person }[] = [];
  for (const role of ['module-supervisor', 'executive-officer']) for (const p of (people[role] ?? []).filter(p => !p.you).slice(0, 2)) if (!out.some(x => x.person.login === p.login)) out.push({ role, person: p });
  return out;
}
function whoToCall(people: People, heading = 'Your supervisor') {
  const list = helpPeople(people);
  const cards = list.length ? list.slice(0, 2).map(x => personCard(x.person, x.role)).join('') : roleEmptyCard('module-supervisor');
  return `<div class="path-who amen-who"><b>${e(heading)}</b><div class="person-grid">${cards}</div></div>`;
}
export function needHelp(people: People, when: string) {
  const first = helpPeople(people)[0]?.person;
  const call = first ? `Call ${e(first.name)}${first.phone ? ` on <a href="tel:+91${e(first.phone.replace(/\D/g, '').slice(-10))}">${e(phoneText(first.phone))}</a>` : ''}` : 'Ask the Executive Officer';
  return `<details class="path-help amen-help"><summary>Need help?</summary><p>${call} ${e(when)}</p><p>Say which counter you are at and the token, pass or appointment number you see. There is no ticket desk for staff yet; a phone call is the way.</p></details>`;
}

// A button that opens one of the existing drawers.
const go = (href: string, text: string, attrs: string, primary = false) => `<a class="button${primary ? '' : ' btn-secondary'} amen-btn" data-opens-drawer href="${e(href)}" ${attrs}>${e(text)}</a>`;
const stat = (n: number | string, text: string) => `<span class="amen-stat"><strong>${e(String(n))}</strong> ${e(text)}</span>`;

// The state of one counter for the person working it, in one line, with the buttons that fit that state. Pure: from the overview only.
export function counterState(p: Point, me: string, people: People, custodyRequired = true) {
  const sup = firstOf(people, 'module-supervisor')?.name ?? 'your supervisor';
  if (p.status !== 'open') return { tone: 'stop', line: `Closed. ${sup} opens it.`, primary: '', more: [] as string[] };
  const outside = !p.openNow ? ` Outside its hours now (${hoursText(p)}).` : '';
  if (isDeposit(p.kind)) {
    const mine = p.custodian?.personId === me;
    const other = p.custodian && !mine ? nameOf(people, p.custodian.personId) ?? 'another attendant' : null;
    const stats = stat(p.held ?? 0, 'held now') + stat(Math.max(0, p.capacity - (p.held ?? 0)), 'racks free') + (p.unclaimed ? stat(p.unclaimed, 'not collected') : '');
    if (p.handover?.status === 'pending') return { tone: 'wait', line: `A handover is waiting${mine ? ' for the next attendant to count and accept' : ': count the racks, then accept'}.${outside}`, stats,
      primary: go(pointUrl(p.id, 'custody'), mine ? 'See your handover' : 'Count and accept', 'data-amenity-custody', true), more: [] };
    if (!p.custodian && custodyRequired) return { tone: 'start', line: `Nobody is in charge of this counter. Take charge to start taking deposits.${outside}`, stats,
      primary: form('/v1/amenities/custody', 'amenity-take-custody', hidden('point', p.id), 'Take charge of this counter'), more: [] };
    if (other) return { tone: 'wait', line: `${other} is in charge of this counter. They hand it over to you with a count before you start.${outside}`, stats,
      primary: go(pointUrl(p.id, 'custody'), 'See handover', 'data-amenity-custody', true), more: [] };
    return { tone: 'go', line: `You are in charge. Give a token and check code for every deposit.${outside}`, stats,
      primary: go(pointUrl(p.id, 'deposit'), 'New deposit', 'data-amenity-deposit', true),
      more: [go(pointUrl(p.id, 'return'), 'Return items', 'data-amenity-return'), go(pointUrl(p.id, 'lost'), 'Pilgrim lost the token', 'data-amenity-lost'),
        go(pointUrl(p.id, 'custody'), 'Hand over at end of shift', 'data-amenity-custody')] };
  }
  if (isVisit(p.kind)) return { tone: 'go', line: `Let people in and record when they leave.${outside}`, stats: stat(p.inside ?? 0, 'groups inside') + (p.overstays ? stat(p.overstays, 'over time') : ''),
    primary: go(pointUrl(p.id, 'visits'), 'Let people in', 'data-amenity-visits', true), more: [] };
  if (p.kind === 'tonsure') {
    const barbers = p.barbersToday.map(b => nameOf(people, b) ?? b);
    return { tone: barbers.length ? 'go' : 'wait', line: barbers.length ? `Barbers on duty today: ${barbers.join(', ')}. Add walk-ins and check people in to a barber.${outside}` : `No barber is on duty today. ${sup} puts barbers on duty.`,
      stats: stat(p.today?.booked ?? 0, 'waiting') + stat(p.today?.checkedIn ?? 0, 'in the chair') + stat(p.today?.completed ?? 0, 'done'),
      primary: go(pointUrl(p.id, 'tonsure'), 'Add walk-in or check in', 'data-amenity-tonsure', true), more: [] };
  }
  if (p.kind === 'parking') return { tone: 'go', line: `Give a pass for every vehicle. Let it out only when the pass and the number plate match.${outside}`,
    stats: Object.entries(p.classes ?? {}).map(([k, n]) => stat(`${p.classOccupancy?.[k] ?? 0} of ${n}`, label(vehicleClassLabels, k).toLowerCase())).join(''),
    primary: go(pointUrl(p.id, 'parking'), 'Vehicle in or out', 'data-amenity-parking', true), more: [] };
  return { tone: 'go', line: `Book services for today and later days.${outside}`, stats: stat(p.offered ?? 0, 'services offered'),
    primary: go(pointUrl(p.id, 'vehicle'), 'Book a service', 'data-amenity-vehicle', true), more: [] };
}
function counterCard(p: Point, me: string, people: People) {
  const s = counterState(p, me, people);
  return `<article class="amen-card" data-counter="${e(p.code)}:${e(s.tone)}"><header><span class="amen-kind">${e(label(amenityKindLabels, p.kind))}</span><h3>${e(p.name)}</h3>` +
    `<p class="amen-where">${e(p.location)} · ${e(hoursText(p))}</p></header><p class="amen-line" data-tone="${e(s.tone)}">${e(s.line)}</p>` +
    (s.stats ? `<p class="amen-stats">${s.stats}</p>` : '') + `<div class="amen-actions">${s.primary}${s.more.join('')}</div></article>`;
}

// "My counter": the page an attendant opens. `more` is the classic board (kept whole under More details).
export function counterHome(v: AmenityView, people: People, more: string) {
  const mine = v.points.filter(p => p.status !== 'retired');
  const lead = mine.length === 1 ? 'Your counter today' : `Your ${mine.length} counters today`;
  return `<section class="counter-home" data-counter-home="${mine.length}"><p class="amen-kicker">Pilgrim amenities</p><p class="amen-lead">${e(lead)}. Start with the first button on each counter.</p>` +
    `<div class="amen-cards">${mine.map(p => counterCard(p, v.personId, people)).join('')}</div>` + whoToCall(people) +
    needHelp(people, 'if a pilgrim disputes a token or check code, the count does not match at handover, or a counter will not open.') +
    `<details class="path-more"><summary>More details: every counter, rules and records</summary><div class="path-more-body">${more}</div></details></section>`;
}

// Barbers and priests: the people checked in to them today, with the same completion forms.
export function chairHome(v: AmenityView, people: People, more: string) {
  const w = v.work ?? { tonsure: [], vehicle: [] };
  const chair = w.tonsure.map(a => `<article class="amen-card" data-chair="${e(a.number)}"><header><span class="amen-kind">Tonsure · ${e(a.pointCode)}</span><h3>${a.persons} ${a.persons === 1 ? 'person' : 'people'} in your chair</h3>` +
    `<p class="amen-where">Slot ${e(a.start)} · appointment ${e(a.number)}</p></header><p class="amen-line" data-tone="go">Finish the tonsure, then mark it done so the counter can send the next person.</p>` +
    `<div class="amen-actions">${form('/v1/amenities/tonsure/complete', 'amenity-tonsure-complete', hidden('appointment', a.id), 'Mark done')}</div></article>`).join('');
  const vehicle = w.vehicle.map(b => `<article class="amen-card" data-chair="${e(b.number)}"><header><span class="amen-kind">Vehicle service</span><h3>${e(b.serviceName)}</h3>` +
    `<p class="amen-where">${e(label(vehicleClassLabels, b.vehicleClass))} ${e(b.plate)} · booking ${e(b.number)}</p></header>` +
    `<div class="amen-actions">${form('/v1/amenities/services/bookings/complete', 'amenity-service-complete', hidden('booking', b.id), 'Mark performed')}</div></article>`).join('');
  const none = !chair && !vehicle;
  return `<section class="counter-home" data-chair-home="${w.tonsure.length + w.vehicle.length}"><p class="amen-kicker">Pilgrim amenities</p>` +
    `<p class="amen-lead">${none ? 'Nobody is waiting for you right now.' : 'People waiting for you now.'}</p>` +
    (none ? `<p class="amen-line" data-tone="wait">The tonsure counter checks each person in to a barber on duty. They appear here as soon as they are checked in to you. Refresh to check again.</p><p><a class="button btn-secondary" href="${amenitiesHome}">Check again</a></p>`
      : `<div class="amen-cards">${chair}${vehicle}</div>`) + whoToCall(people) + needHelp(people, 'if you are not on duty today but people are sent to you, or a person cannot be finished.') +
    (more ? `<details class="path-more"><summary>More details</summary><div class="path-more-body">${more}</div></details>` : '') + '</section>';
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Phase 2: what waits for the supervisor and the approver, across every counter. Each item opens the drawer that holds its form.
export type WaitItem = { kind: string; title: string; detail: string; href: string; action: string; urgent?: boolean };
export function waitingItems(v: AmenityView, people: People): WaitItem[] {
  const out: WaitItem[] = [];
  const who = (id: string) => nameOf(people, id) ?? 'a colleague';
  for (const p of v.points) {
    if (v.can.supervise || v.can.decide) {
      if (p.lostPending) out.push({ kind: 'lost', title: `${p.lostPending} lost-token claim${p.lostPending > 1 ? 's' : ''} at ${p.name}`, detail: 'A pilgrim is waiting at the counter. Check the description, then release the items or reject the claim.', href: pointUrl(p.id, 'lost'), action: 'Decide the claim', urgent: true });
      if (p.handover?.status === 'disputed') out.push({ kind: 'dispute', title: `Handover counts do not match at ${p.name}`, detail: 'Recount the racks with both attendants, then record what you found.', href: pointUrl(p.id, 'custody'), action: 'Resolve the count', urgent: true });
      if (p.kind === 'parking' && p.lostPassPending) out.push({ kind: 'lost-pass', title: `${p.lostPassPending} lost-pass claim${p.lostPassPending > 1 ? 's' : ''} at ${p.name}`, detail: 'A driver is waiting at the exit. Check what was seen, then release the vehicle or reject the claim.', href: pointUrl(p.id, 'parking'), action: 'Decide the claim', urgent: true });
    }
    if (v.can.supervise) {
      if (p.locked) out.push({ kind: 'locked', title: `${p.locked} deposit${p.locked > 1 ? 's' : ''} locked at ${p.name}`, detail: 'Wrong check codes were tried too often. Only a lost-token claim can release them now.', href: pointUrl(p.id, 'lost'), action: 'Open lost tokens', urgent: true });
      if (isDeposit(p.kind) && p.status === 'open' && !p.custodian && (p.held ?? 0) > 0) out.push({ kind: 'nobody', title: `Nobody is in charge of ${p.name}`, detail: `${p.held} deposits are on the racks. Give the counter to an attendant on duty.`, href: pointUrl(p.id, 'custody'), action: 'Give custody' });
      if (p.kind === 'tonsure' && p.status === 'open' && !p.barbersToday.length) out.push({ kind: 'barbers', title: `No barber on duty today at ${p.name}`, detail: 'Walk-ins cannot be checked in until a barber is on duty.', href: pointUrl(p.id, 'barbers'), action: 'Put barbers on duty' });
      if (p.status === 'closed') out.push({ kind: 'closed', title: `${p.name} is closed`, detail: `Open it when an attendant is ready. Hours: ${hoursText(p)}.`, href: pointUrl(p.id, 'settings'), action: 'Open or close' });
      if (p.unclaimed) out.push({ kind: 'unclaimed', title: `${p.unclaimed} item${p.unclaimed > 1 ? 's' : ''} not collected at ${p.name}`, detail: 'Kept for the keeping period. After it, propose how to dispose of them; another person decides.', href: pointUrl(p.id, 'unclaimed'), action: 'See uncollected items' });
    }
    if (v.can.fee && p.feeProposal && p.feeProposal.proposedBy !== v.personId)
      out.push({ kind: 'fee', title: `Price for ${p.name}: ${rupees(p.feeProposal.amountMinor)} ${p.feeProposal.unit === 'token' ? 'per token' : p.feeProposal.unit === 'item' ? 'per item' : p.feeProposal.unit === 'person' ? 'per person' : 'per ' + label(vehicleClassLabels, p.feeProposal.unit).toLowerCase()}`,
        detail: `Proposed by ${who(p.feeProposal.proposedBy)}: “${p.feeProposal.reason}”. Nothing is charged until you approve.`, href: pointUrl(p.id, 'fees'), action: 'Approve or reject' });
  }
  if (v.can.approve) for (const s of v.services.filter(s => s.status === 'pending' && s.proposedBy !== v.personId))
    out.push({ kind: 'service', title: `New vehicle service: ${s.name} (${s.amountMinor ? rupees(s.amountMinor) : 'free'})`, detail: `Proposed by ${who(s.proposedBy)}. It is offered at the counter only after you approve.`, href: amenitiesHome + '/services', action: 'Approve or return' });
  if (v.can.publish) for (const r of v.routes.filter(r => r.status === 'draft' && r.draftedBy !== v.personId))
    out.push({ kind: 'route', title: `Route to publish: ${r.name}`, detail: `Drafted by ${who(r.draftedBy)}. Pilgrims see it on the public page once you publish.`, href: amenitiesHome + '/routes', action: 'Publish or withdraw' });
  return out.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
}
export function waitingBlock(items: WaitItem[], heading = 'Waiting for you') {
  if (!items.length) return `<section class="amen-waiting" data-amenity-waiting="0"><h3>${e(heading)}</h3><p class="amen-line" data-tone="go">Nothing is waiting for you at the counters right now.</p></section>`;
  return `<section class="amen-waiting" data-amenity-waiting="${items.length}"><h3>${e(heading)} <span class="amen-count">${items.length}</span></h3><ol class="amen-list">${items.map(i =>
    `<li data-wait="${e(i.kind)}"${i.urgent ? ' data-urgent' : ''}><div><b>${e(i.title)}</b><small>${e(i.detail)}</small></div><a class="button${i.urgent ? '' : ' btn-secondary'}" data-opens-drawer href="${e(i.href)}">${e(i.action)}</a></li>`).join('')}</ol></section>`;
}

// ---------------------------------------------------------------------------------------------------------------------------------------
// Phase 3: the setup stops after the module is open (the shared "open a module" path covers asking the Ministry), and the counters as cards.
export type SetupStop = { id: string; title: string; done: boolean; who: string[]; detail: string; status: string; href?: string; action?: string };
// `attendantsByStation` is null when the viewer may not read the roster bindings (then the people stop follows the counters' opening).
export function setupStops(v: AmenityView, attendantsByStation: Record<string, number> | null): SetupStop[] {
  const pts = v.points.filter(p => p.status !== 'retired');
  const priced = pts.filter(p => p.kind !== 'vehicle');
  const decided = priced.filter(p => !p.feeProposal);
  const opened = pts.filter(p => p.status === 'open');
  const staffed = attendantsByStation ? pts.filter(p => (attendantsByStation[p.station] ?? 0) > 0) : null;
  return [
    { id: 'counters', title: 'Add your counters', done: pts.length > 0, who: ['module-supervisor'], detail: 'Footwear stand, cloak room, tonsure hall, parking: one entry per counter, with its hours and how many it holds.',
      status: pts.length ? `${pts.length} added` : 'None yet', href: amenitiesHome + '/new', action: 'Add a counter' },
    { id: 'prices', title: 'Set prices, or keep them free', done: pts.length > 0 && decided.length === priced.length, who: ['module-supervisor', 'executive-officer'], detail: 'Counters are free unless a price is proposed and approved by a different person.',
      status: priced.length ? `${decided.length} of ${priced.length} decided` : 'After the counters', href: undefined },
    { id: 'people', title: 'Give each counter a person', done: pts.length > 0 && (staffed ? staffed.length === pts.length : opened.length === pts.length), who: ['access-administrator', 'executive-officer'], detail: 'An attendant works a counter when their cashier role is bound to that counter’s station on the staff roster.',
      status: !pts.length ? 'After the counters' : staffed ? `${staffed.length} of ${pts.length} have an attendant` : 'See the staff roster', href: '/temple/staff', action: 'Open staff and roster' },
    { id: 'open', title: 'Open the counters', done: pts.length > 0 && opened.length === pts.length, who: ['module-supervisor'], detail: 'Counters are added closed. The supervisor opens each one when its attendant is ready.',
      status: pts.length ? `${opened.length} of ${pts.length} open` : 'After the counters' },
  ];
}
export function setupBlock(stops: SetupStop[], people: People) {
  if (stops.every(s => s.done)) return '';
  const current = stops.find(s => !s.done)!;
  const done = stops.filter(s => s.done).length;
  const items = stops.map((s, i) => {
    const mark = s.done ? '✓' : String(i + 1), state = s.done ? 'done' : s === current ? 'now' : 'later';
    const who = s.who.map(r => firstOf(people, r)).filter(Boolean) as Person[];
    if (s !== current) return `<li data-stop="${e(s.id)}:${state}"><span class="path-mark" data-mark="${state}" aria-hidden="true">${mark}</span><div class="path-row"><b>${e(s.title)}</b><small>${e(s.status)}</small></div></li>`;
    const cards = s.who.map(r => { const p = firstOf(people, r); return p ? personCard(p, r) : roleEmptyCard(r); }).join('');
    return `<li class="path-now" data-stop="${e(s.id)}:now" aria-current="step"><span class="path-mark" data-mark="now" aria-hidden="true">${mark}</span><div class="path-open"><div class="path-head">` +
      `<span class="path-eyebrow">${who.some(p => p.you) ? 'Your turn' : 'Next step'}</span><h3>${e(s.title)}</h3><p>${e(s.detail)}</p></div>` +
      `<div class="path-who"><b>Who does it</b><div class="person-grid">${cards}</div></div><p class="ministry-facts">${e(s.status)}</p>` +
      (s.href && s.action ? `<div class="path-act"><a class="button path-action"${s.href.startsWith(amenitiesHome) ? ' data-opens-drawer' : ''} href="${e(s.href)}">${e(s.action)} →</a></div>` : '') + '</div></li>';
  }).join('');
  return `<section class="eticket-path amen-setup" data-amenity-setup="${e(current.id)}"><header class="path-top"><div><span class="path-kicker">Get the counters ready</span>` +
    `<p class="path-lead">Step ${stops.indexOf(current) + 1} of ${stops.length}</p></div><span class="path-count"><strong>${done}</strong>/${stops.length} done</span></header>` +
    `<div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${stops.length}" aria-valuenow="${done}">${stops.map(s => `<span data-mark="${s.done ? 'done' : s === current ? 'now' : 'later'}"></span>`).join('')}</div>` +
    `<ol class="path-stops">${items}</ol></section>`;
}
// The board for readers: each counter as a short card (state and the person in charge), linking to its page.
export function counterCards(v: AmenityView, people: People) {
  const card = (p: Point) => {
    const inCharge = isDeposit(p.kind) ? (p.custodian ? 'In charge: ' + (nameOf(people, p.custodian.personId) ?? 'an attendant') : 'Nobody in charge') : '';
    const now = isDeposit(p.kind) ? `${p.held ?? 0} held of ${p.capacity}` : isVisit(p.kind) ? `${p.inside ?? 0} groups inside` : p.kind === 'tonsure' ? `${p.today?.booked ?? 0} waiting · ${p.today?.checkedIn ?? 0} in the chair · ${p.barbersToday.length} barber${p.barbersToday.length === 1 ? '' : 's'} on duty`
      : p.kind === 'parking' ? Object.entries(p.classes ?? {}).map(([k, n]) => `${label(vehicleClassLabels, k)} ${p.classOccupancy?.[k] ?? 0}/${n}`).join(' · ') : `${p.offered ?? 0} services offered`;
    const state = p.status === 'open' ? (p.openNow ? 'Open' : 'Open, outside hours') : p.status === 'closed' ? 'Closed' : 'Retired';
    return `<a class="amen-tile" href="${e(pointUrl(p.id))}" data-tile="${e(p.code)}:${e(p.status)}"><span class="amen-kind">${e(label(amenityKindLabels, p.kind))}</span><b>${e(p.name)}</b>` +
      `<small><span class="amen-dot" data-state="${e(p.status === 'open' ? 'open' : 'closed')}"></span>${e(state)} · ${e(hoursText(p))}</small><small>${e(now)}</small>${inCharge ? `<small>${e(inCharge)}</small>` : ''}</a>`;
  };
  return `<section class="amen-tiles" data-counter-cards="${v.points.length}"><h3>Counters</h3><div class="amen-tile-grid">${v.points.filter(p => p.status !== 'retired').map(card).join('') || '<p>No counters yet.</p>'}</div></section>`;
}
