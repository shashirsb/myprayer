// Accommodation and prasada "today boards" (Shashi's UX brief, 2026-12-14): one job per screen for the front desk, housekeeping, the serving
// counter, the kitchen, setup and the approvers, with the people who check the work named (name, role, phone) and the page as it was under
// "More details". Presentation only: buttons open the existing drawers or post the existing forms (same endpoints, fields and checks).
import type { People } from './eticket-path.ts';
import type { RateRevision, RoomBlock, RoomBooking, HousekeepingTask, Room, Coupon } from './hospitality-store.ts';
import { rupees } from './fund-policy.ts';
import { templeRolesWith } from './module-milestones.ts';
import { isModuleAdministrator, moduleAdministrators } from './module-administrators.ts';
import { dayWords, nameOf, needHelp, peopleCards, plural, signpost, workBoard, workButton } from './work-board.ts';
import type { WorkItem } from './work-board.ts';
import { escapeHtml } from './drawer.ts';
import { chip, table } from './layout.ts';

const e = escapeHtml;
// The roles that act on each part of the module at a temple, from the role templates (EO-final temples prepare and decide differently).
// 'module' keeps the other modules' administrators out of the setup list: the E-ticket and Rituals administrators also hold slot.configure,
// but they set up their own slots, not the rooms or the serving times (PR-9).
export function hospitalityRoles(eoFinal = false, module?: 'accommodation' | 'prasada') {
  const w = (p: string) => templeRolesWith(p, eoFinal);
  const own = (roles: string[]) => module ? roles.filter(r => !isModuleAdministrator(r) || moduleAdministrators[r].module === module) : roles;
  return {
    desk: w('room.booking.write'), supervisor: w('room.ready.release'), housekeeper: w('room.task.complete'), setup: own(w('slot.configure')),
    rateMaker: w(eoFinal ? 'hospitality.rate.propose' : 'tariff.propose'), rateApprover: w('tariff.approve'), blockApprover: w('room.block.approve'),
    kitchen: w('meal.stock.record'), server: w('meal.fulfil'), issuer: w('ticket.issue'),
  };
}
export const hospitalityRoleList = (eoFinal = false) => [...new Set(Object.values(hospitalityRoles(eoFinal)).flat())];
export type Crew = { people: People; eoFinal: boolean };

const nights = (b: RoomBooking) => plural(b.nights.length, 'night');
const stayMeta = (b: RoomBooking, today: string) => `${b.roomTypeName} · ${plural(b.rooms, 'room')} · ${plural(b.guests, 'guest')} · ${dayWords(b.checkIn, today)} to ${dayWords(b.checkOut, today)} (${nights(b)}) · ${b.amountMinor ? rupees(b.amountMinor) : 'free'}`;

// ---- Accommodation front desk ----
type DeskView = {
  date: string; today: string; personId: string; module: { state: string }; roomTypes: { id: string; name: string; units: number; status: string; charge: string }[];
  grid: { roomType: { id: string; name: string; units: number }; nights: { date: string; available: number; blocked?: number; notReady?: number }[] }[];
  arrivals: RoomBooking[]; inHouse: RoomBooking[]; departures: RoomBooking[]; blocks: RoomBlock[]; rates: RateRevision[]; currentRates?: { roomType: string; rate: unknown }[];
  can: { configure: boolean; book: boolean; checkIn: boolean; checkOut: boolean; proposeRate: boolean; decideRate: boolean; approveBlock: boolean; guestDetails: boolean };
};
export function frontDeskBoard(v: DeskView, crew: Crew, urls: { booking: (id: string) => string; newBooking: string; lookup: string; housekeeping: string; setup: string }) {
  const r = hospitalityRoles(crew.eoFinal, 'accommodation');
  const tonight = v.grid.map(g => { const n = g.nights.find(x => x.date === v.today) ?? g.nights[0]; return { name: g.roomType.name, units: g.roomType.units, free: n?.available ?? 0, notReady: n?.notReady ?? 0, blocked: n?.blocked ?? 0 }; });
  const unpriced = (name: string) => { const t = v.roomTypes.find(x => x.name === name); return !!t && t.charge === 'paid' && !!v.currentRates && !v.currentRates.some(r => r.roomType === t.id && r.rate); };
  const roomsLine = tonight.length ? `<ul class="work-facts" data-rooms-tonight>${tonight.map(t => unpriced(t.name) ? `<li><b>${e(t.name)}</b> not bookable yet: its price is waiting for approval</li>` : `<li><b>${e(t.name)}</b> ${t.free} of ${t.units} free tonight` +
    (t.notReady ? ` · ${plural(t.notReady, 'room')} still being cleaned` : '') + (t.blocked ? ` · ${t.blocked} held back` : '') + '</li>').join('')}</ul>` : '';
  const leaving = v.inHouse.filter(b => b.checkOut <= v.today);
  const staying = v.inHouse.filter(b => b.checkOut > v.today);
  const arriving = v.arrivals.filter(b => b.status === 'confirmed' || b.status === 'awaiting_payment');
  const item = (b: RoomBooking, action?: string): WorkItem => ({ title: b.guestDisplay.split(' · ')[0] + ' · ' + b.number, meta: stayMeta(b, v.today), attr: `data-desk-booking="${e(b.number)}"`,
    status: b.status === 'awaiting_payment' ? { label: 'Waiting for online payment', tone: 'wait' } : b.status === 'checked_in' ? { label: 'Staying', tone: 'ok' } : { label: 'Booked', tone: 'neutral' },
    actions: action ? workButton(action, urls.booking(b.id), { secondary: action !== 'Check in' && action !== 'Check out' }) : '' });
  const noRooms = !v.roomTypes.some(t => t.status === 'active');
  const setupWho = peopleCards('Who sets up the rooms', r.setup, crew.people, { skipYou: true });
  const primary = noRooms ? '' : (v.can.book && v.module.state === 'active' ? workButton('Book a room', urls.newBooking) : '') +
    (v.can.guestDetails ? `<form class="work-find" method="get" action="${e(urls.lookup)}" role="search"><label>Find a booking <input name="q" maxlength="40" required spellcheck="false" placeholder="Booking number or last 4 digits of the phone"></label><button type="submit" class="btn-secondary">Find</button></form>` : '');
  const groups = noRooms ? [] : [
    { title: 'Arriving today', hint: 'Check the guest’s ID, then open the booking and press Check in.', items: arriving.map(b => item(b, b.status === 'confirmed' && v.can.checkIn ? 'Check in' : 'Open')), empty: 'No more arrivals today.', attr: 'data-desk-group="arrivals"' },
    { title: 'Leaving today', hint: 'Open the booking and press Check out when the guest returns the key.', items: leaving.map(b => item(b, v.can.checkOut ? 'Check out' : 'Open')), empty: 'Nobody else leaves today.', attr: 'data-desk-group="leaving"' },
    { title: 'Staying tonight', items: staying.map(b => item(b, 'Open')), empty: 'No guests are staying tonight.', attr: 'data-desk-group="staying"', limit: 8 },
  ];
  return workBoard({ kicker: 'Front desk · ' + dayWords(v.today, v.today), attr: 'data-work-board="front-desk"',
    lead: noRooms ? 'No rooms are set up yet, so nothing can be booked.' : 'Book rooms, and check guests in and out.',
    primary, top: noRooms ? `<p class="work-wait"><b>While you wait</b> Rooms, room types and prices are set up by the person below. Call them if guests are already asking.</p>` + setupWho : roomsLine, groups,
    people: noRooms ? '' : peopleCards('Your supervisor', r.supervisor, crew.people, { skipYou: true }),
    help: needHelp(noRooms ? r.setup : r.supervisor, crew.people, 'If a booking will not save, a room is not ready, or a guest disputes a charge:') });
}

// Prices and room blocks waiting for the viewer's decision (EO, or the appointed administrator at a temple without an EO-final grant).
export function decisionsBoard(o: { rates: RateRevision[]; blocks: RoomBlock[]; canRate: boolean; canBlock: boolean; personId: string; crew: Crew; today: string;
  rateForms: (r: RateRevision) => string; blockForms: (b: RoomBlock) => string; module: 'accommodation' | 'prasada' }) {
  const rates = o.canRate ? o.rates.filter(r => r.status === 'pending' && r.proposedBy !== o.personId && !r.aboveLimit) : [];
  const blocks = o.canBlock ? o.blocks.filter(b => b.status === 'pending' && b.requestedBy !== o.personId) : [];
  if (!rates.length && !blocks.length) return '';
  const items: WorkItem[] = [
    ...rates.map(r => ({ title: `Price for ${r.targetName}: ${rupees(r.amountMinor)}${o.module === 'accommodation' ? ' a night' : ''}`, attr: `data-decision="rate:${e(r.targetName)}"`,
      meta: `From ${dayWords(r.effectiveFrom, o.today)} · asked by ${nameOf(o.crew.people, r.proposedBy)}`, note: r.reason ? '“' + r.reason + '”' : undefined,
      status: { label: 'Needs your decision', tone: 'warn' as const }, actions: o.rateForms(r) })),
    ...blocks.map(b => ({ title: `Hold back ${plural(b.units, b.roomTypeName.toLowerCase())}`, attr: `data-decision="block:${e(b.roomTypeName)}"`,
      meta: `${dayWords(b.from, o.today)} to ${dayWords(b.to, o.today)} · asked by ${nameOf(o.crew.people, b.requestedBy)}`, note: '“' + b.reason + '”',
      status: { label: 'Needs your decision', tone: 'warn' as const }, actions: o.blockForms(b) })),
  ];
  return workBoard({ kicker: 'Needs your decision', lead: rates.length && blocks.length ? 'Prices and room holds are waiting for you.' : rates.length ? 'New prices are waiting for you. Nothing is charged at a new price until you approve it.' : 'A request to hold rooms back is waiting for you.',
    attr: 'data-work-board="decisions"', groups: [{ title: 'Waiting for you', items }] });
}

// What the person who proposed a price or a hold sees while it waits.
export function waitingOnOthers(o: { rates: RateRevision[]; blocks: RoomBlock[]; personId: string; crew: Crew; today: string; module: 'accommodation' | 'prasada' }) {
  const r = hospitalityRoles(o.crew.eoFinal);
  const rates = o.rates.filter(x => x.status === 'pending' && x.proposedBy === o.personId);
  const blocks = o.blocks.filter(x => x.status === 'pending' && x.requestedBy === o.personId);
  if (!rates.length && !blocks.length) return '';
  const items: WorkItem[] = [
    ...rates.map(x => ({ title: `Price for ${x.targetName}: ${rupees(x.amountMinor)}`, meta: `From ${dayWords(x.effectiveFrom, o.today)} · you asked`, status: { label: 'Waiting for approval', tone: 'wait' as const } })),
    ...blocks.map(x => ({ title: `Hold back ${plural(x.units, x.roomTypeName.toLowerCase())}`, meta: `${dayWords(x.from, o.today)} to ${dayWords(x.to, o.today)} · you asked`, status: { label: 'Waiting for approval', tone: 'wait' as const } })),
  ];
  const approvers = [...new Set([...(rates.length ? r.rateApprover : []), ...(blocks.length ? r.blockApprover : [])])];
  return workBoard({ kicker: 'Waiting on others', lead: 'You sent these for approval. Nothing changes for guests until they are approved.', attr: 'data-work-board="waiting"',
    groups: [{ title: 'Sent for approval', items }], top: '', people: peopleCards('Who decides', approvers, o.crew.people, { skipYou: true }) +
      `<p class="work-wait"><b>While you wait</b> Carry on with setup. If it is urgent, call them.</p>` });
}

// ---- Housekeeping ----
type HkView = { personId: string; rooms: Room[]; tasks: HousekeepingTask[]; counts: Record<string, number>; can: { work: boolean; supervise: boolean; release: boolean; register: boolean } };
const roomWords: Record<string, string> = { ready: 'ready for guests', occupied: 'guest staying', dirty: 'needs cleaning', cleaning: 'being cleaned', inspection: 'waiting for a check',
  maintenance: 'under repair', out_of_service: 'out of use' };
export function housekeepingBoard(v: HkView, crew: Crew, o: { taskUrl: (id: string) => string; roomUrl: (id: string) => string; forms: { claim: (t: HousekeepingTask) => string; start: (t: HousekeepingTask) => string; done: (t: HousekeepingTask) => string; stayDone?: (t: HousekeepingTask) => string; pass: (t: HousekeepingTask) => string; release: (r: Room) => string } }) {
  const r = hospitalityRoles(crew.eoFinal);
  const facts = `<ul class="work-facts" data-room-words>${Object.entries(v.counts).filter(([, n]) => n).map(([k, n]) => `<li data-tone="${k === 'ready' ? 'ok' : k === 'occupied' ? 'neutral' : 'warn'}"><b>${n}</b> ${e(roomWords[k] ?? k)}</li>`).join('') || '<li>No rooms registered yet</li>'}</ul>`;
  const who = (t: HousekeepingTask) => t.assignedTo ? (t.assignedTo === v.personId ? 'You' : nameOf(crew.people, t.assignedTo)) : 'Nobody yet';
  const kind = (t: HousekeepingTask) => taskWords(t);
  const groups = [];
  if (v.can.work) {
    const mine = v.tasks.filter(t => t.assignedTo === v.personId && (t.status === 'assigned' || t.status === 'in_progress'));
    const open = v.tasks.filter(t => (t.status === 'open' || t.status === 'failed' || (t.status === 'assigned' && !t.assignedTo)) && t.kind === 'turnover');
    groups.push({ title: 'Your rooms', hint: 'Start cleaning when you go in; press Cleaning done when the room is ready to be checked.', attr: 'data-hk-group="mine"',
      items: mine.map(t => ({ title: 'Room ' + t.roomLabel, meta: kind(t), attr: `data-hk-task="${e(t.roomLabel)}:${t.status}"`, status: t.status === 'in_progress' ? { label: 'Cleaning', tone: 'warn' as const } : { label: 'Yours, not started', tone: 'neutral' as const },
        actions: (t.status === 'assigned' ? o.forms.start(t) : t.stay ? o.forms.stayDone?.(t) ?? o.forms.done(t) : o.forms.done(t)) + workButton('Details', o.taskUrl(t.id), { secondary: true }) })), empty: 'No rooms are with you right now.' });
    groups.push({ title: 'Rooms that need cleaning', hint: 'Take a room to make it yours. Each room is cleaned by one person.', attr: 'data-hk-group="open"',
      items: open.map(t => ({ title: 'Room ' + t.roomLabel, meta: kind(t) + (t.status === 'failed' ? ' · the check found something to redo' : ''), attr: `data-hk-task="${e(t.roomLabel)}:${t.status}"`,
        status: t.status === 'failed' ? { label: 'Clean again', tone: 'danger' as const } : { label: 'Waiting', tone: 'warn' as const }, actions: o.forms.claim(t) })), empty: 'All rooms are taken or clean.' });
  }
  if (v.can.supervise) {
    const toCheck = v.tasks.filter(t => t.status === 'cleaned');
    const ready = v.rooms.filter(x => x.status === 'inspection' && !v.tasks.some(t => t.roomId === x.id));
    const busy = v.tasks.filter(t => ['open', 'assigned', 'in_progress', 'failed'].includes(t.status));
    groups.push({ title: 'Rooms waiting for your check', hint: 'Look at the room. Pass it, or send it back with what to redo. The person who cleaned it cannot check it.', attr: 'data-hk-group="check"',
      items: toCheck.map(t => ({ title: 'Room ' + t.roomLabel, meta: `Cleaned by ${t.cleanedBy === v.personId ? 'you' : nameOf(crew.people, t.cleanedBy)}${t.note ? ' · “' + t.note + '”' : ''}`, attr: `data-hk-task="${e(t.roomLabel)}:${t.status}"`,
        status: { label: 'Cleaned, check it', tone: 'warn' as const }, actions: t.cleanedBy === v.personId ? '<small>You cleaned this room; someone else checks it.</small>' : o.forms.pass(t) + workButton('Clean again…', o.taskUrl(t.id), { secondary: true }) })),
      empty: 'No cleaned rooms are waiting for a check.' });
    if (v.can.release) groups.push({ title: 'Checked, ready to give back to guests', attr: 'data-hk-group="release"', items: ready.map(x => ({ title: 'Room ' + x.label, meta: x.roomTypeName, attr: `data-hk-room="${e(x.label)}"`,
      status: { label: 'Passed the check', tone: 'ok' as const }, actions: o.forms.release(x) })), empty: 'Nothing to release.' });
    groups.push({ title: 'Still being cleaned', attr: 'data-hk-group="busy"', items: busy.map(t => ({ title: 'Room ' + t.roomLabel, meta: `${kind(t)} · ${who(t)}`, attr: `data-hk-task="${e(t.roomLabel)}:${t.status}"`,
      status: t.status === 'in_progress' ? { label: 'Cleaning', tone: 'warn' as const } : t.assignedTo ? { label: 'Not started', tone: 'neutral' as const } : { label: 'Nobody has it', tone: 'danger' as const },
      actions: workButton(t.assignedTo ? 'Details' : 'Give to someone', o.taskUrl(t.id), { secondary: true }) })), empty: 'Nothing is being cleaned.', limit: 10 });
  }
  const lead = v.can.supervise && v.can.work ? 'Clean rooms, check rooms others cleaned, and give them back to guests.' : v.can.supervise ? 'Check cleaned rooms and give them back to guests.' : v.can.work ? 'Clean the rooms guests have left.' : 'Rooms and cleaning at a glance.';
  const checker = v.can.work && !v.can.supervise ? peopleCards('Who checks your rooms', r.supervisor, crew.people, { skipYou: true }) : '';
  const cleaners = v.can.supervise ? peopleCards('Who cleans', r.housekeeper, crew.people, { skipYou: true }) : '';
  return workBoard({ kicker: 'Housekeeping', lead, attr: 'data-work-board="housekeeping"', top: facts, groups, people: checker + cleaners,
    help: needHelp(v.can.supervise ? ['executive-officer'] : r.supervisor, crew.people, 'If a room is damaged, something is missing, or nobody has checked a room you cleaned:') });
}
// Signposts for the task and room drawers: what just happened, who has it now, what to do next.
// What a housekeeping task asks for, in plain words. Stay tasks (src/housekeeping.ts stayRequest) are sent from the booking page while the
// guest is in the room.
export const taskWords = (t: HousekeepingTask) => t.kind === 'turnover' ? 'Clean after the guest left' : t.kind === 'service' ? 'Clean now, the guest is staying' + (t.note ? ' · “' + t.note + '”' : '')
  : 'Repair: ' + (t.note ?? 'see the task') + (t.stay ? ' (guest is staying)' : '');
export function taskSignpost(t: HousekeepingTask, personId: string, crew: Crew) {
  const r = hospitalityRoles(crew.eoFinal);
  if (t.stay) {
    if (t.status === 'assigned') return t.assignedTo === personId ? signpost('next', 'Sent to you by the front desk', 'Knock, tell the guest who you are, then press Start.') : signpost('wait', `Sent to ${nameOf(crew.people, t.assignedTo)}`);
    if (t.status === 'in_progress') return t.assignedTo === personId ? signpost('next', 'You are in the room', 'Press Done when you finish. The front desk sees it at once.') : signpost('wait', `${nameOf(crew.people, t.assignedTo)} is in the room`);
    if (t.status === 'resolved') return signpost('done', 'Done', 'The front desk sees it on the booking page.');
    return '';
  }
  const sup = crew.people[r.supervisor[0] ?? '']?.find(p => !p.you)?.name;
  if (t.status === 'open') return signpost('next', 'Waiting for someone to clean it', 'Take this room to make it yours.');
  if (t.status === 'assigned') return t.assignedTo === personId ? signpost('next', 'This room is yours', 'Press Start cleaning when you go in.') : signpost('wait', `With ${nameOf(crew.people, t.assignedTo)}`, 'They start cleaning next.');
  if (t.status === 'in_progress') return t.assignedTo === personId ? signpost('next', 'You are cleaning this room', `Press Cleaning done when it is ready. ${sup ? sup + ' (supervisor)' : 'The supervisor'} checks it next.`) : signpost('wait', `${nameOf(crew.people, t.assignedTo)} is cleaning it`);
  if (t.status === 'cleaned') return t.cleanedBy === personId ? signpost('done', 'Cleaning done. Thank you.', `${sup ? sup + ' (supervisor)' : 'The supervisor'} checks the room next. You can take another room.`) : signpost('next', 'Cleaned. Check the room now.', 'Pass it, or send it back with what to redo.');
  if (t.status === 'failed') return signpost('stop', 'Sent back to clean again', t.note ? '“' + t.note + '”' : undefined);
  if (t.status === 'passed') return signpost('done', 'Passed the check', 'Release the room from the Housekeeping page to give it back to guests.');
  return '';
}

// ---- Booking drawer signpost ----
export function bookingSignpost(b: RoomBooking, today: string, can: { checkIn: boolean; checkOut: boolean }, crew: Crew) {
  const r = hospitalityRoles(crew.eoFinal);
  const hk = crew.people[r.supervisor[0] ?? '']?.find(p => !p.you)?.name;
  if (b.status === 'confirmed') return b.checkIn <= today
    ? signpost('next', can.checkIn ? 'Arrives today. Next: Check in' : 'Arrives today', can.checkIn ? 'Check the guest’s ID against the name below, write the room numbers you give, then press Check in.' : undefined)
    : signpost('wait', 'Booked. Arrives ' + dayWords(b.checkIn, today), 'Nothing to do until the guest arrives.');
  if (b.status === 'checked_in') return signpost(b.checkOut <= today ? 'next' : 'done', b.checkOut <= today ? 'Leaves today. Next: Check out' : 'Checked in. The guest is staying', b.checkOut <= today ? 'Press Check out when the guest returns the key.' : `They leave ${dayWords(b.checkOut, today)}. When they do, press Check out.`);
  if (b.status === 'checked_out') return signpost('done', 'Checked out', `The room now needs cleaning. Housekeeping cleans it and ${hk ? hk + ' (supervisor)' : 'the supervisor'} checks it before the next guest.`);
  if (b.status === 'awaiting_payment') return signpost('wait', 'Waiting for the guest’s online payment', 'The rooms are held until the payment window ends.');
  if (b.status === 'cancelled') return signpost('stop', b.cancelled?.kind === 'no_show' ? 'Marked as a no-show' : 'Cancelled', b.cancelled?.refundDueMinor ? `${rupees(b.cancelled.refundDueMinor)} is due back to the guest. It goes through the temple's refund approval before it is paid.` : undefined);
  if (b.status === 'expired') return signpost('stop', 'Online payment did not arrive in time', 'The rooms were released.');
  return '';
}

// ---- Prasada and meals ----
type PrasadaView = { date: string; today: string; personId: string; module: { state: string }; slots: { id: string; offeringId: string; offeringName: string; start: string; end: string; capacity: number; allocated: number; fulfilled: number; status: string }[];
  offerings: { id: string; name: string; charge: string; unit: string }[]; coupons: Coupon[]; prices: { offering: string; rate: { amountMinor: number } | null }[];
  can: { configure: boolean; issue: boolean; fulfil: boolean; stock: boolean; proposeRate: boolean; decideRate: boolean } };
export function servingBoard(v: PrasadaView, crew: Crew, o: { serveForm: string; issueUrl: (slot: string) => string; couponUrl: (id: string) => string }) {
  const r = hospitalityRoles(crew.eoFinal, 'prasada');
  const off = (id: string) => v.offerings.find(x => x.id === id);
  const price = (id: string) => v.prices.find(p => p.offering === id)?.rate?.amountMinor;
  const items: WorkItem[] = v.slots.map(s => {
    const of = off(s.offeringId), left = Math.max(0, s.capacity - s.allocated);
    const paid = of?.charge === 'paid', p = price(s.offeringId);
    return { title: s.offeringName, meta: `${s.start}–${s.end} · ${paid ? (p ? rupees(p) + ' per ' + (of?.unit ?? 'item') : 'no approved price yet') : 'free'} · ${left} of ${s.capacity} left`,
      attr: `data-serving-slot="${e(s.offeringName)}"`, status: s.status !== 'open' ? { label: 'Closed', tone: 'neutral' } : left ? { label: 'Open', tone: 'ok' } : { label: 'All given out', tone: 'danger' },
      actions: v.can.issue && s.status === 'open' && left && (!paid || p) ? workButton('Give a coupon', o.issueUrl(s.id)) : '' };
  });
  const recent = v.coupons.filter(c => c.status === 'reserved' || c.status === 'partially_fulfilled').slice(0, 6).map(c => ({ title: c.number, meta: `${c.offeringName} · ${c.quantity - c.fulfilledQuantity} of ${c.quantity} still to serve`,
    status: { label: c.status === 'reserved' ? 'Not served yet' : 'Partly served', tone: 'warn' as const }, actions: workButton('Open', o.couponUrl(c.id), { secondary: true }) }));
  const serve = v.can.fulfil ? `<div class="work-act" data-serve-box><h3>Serve a coupon</h3>${o.serveForm}</div>` : '';
  const none = !v.slots.length;
  return workBoard({ kicker: 'Serving counter · ' + dayWords(v.date, v.today), attr: 'data-work-board="serving"',
    lead: none ? 'Nothing is being served on this day yet.' : v.can.fulfil && v.can.issue ? 'Give coupons, and serve what each coupon says.' : v.can.fulfil ? 'Serve what each coupon says.' : v.can.issue ? 'Give coupons for today’s prasada and meals.' : 'Today’s prasada and meals.',
    top: none ? `<p class="work-wait"><b>While you wait</b> Serving times and offerings are set up by the person below.</p>` + peopleCards('Who sets up serving', r.setup, crew.people, { skipYou: true }) : serve,
    groups: none ? [] : [{ title: 'Today’s services', items, attr: 'data-serving-group="services"' }, ...(v.can.fulfil ? [{ title: 'Coupons still to serve', items: recent, empty: 'Every coupon given today has been served.', attr: 'data-serving-group="coupons"' }] : [])],
    people: none ? '' : peopleCards('Kitchen', r.kitchen, crew.people, { skipYou: true }), help: needHelp(r.kitchen.concat(r.setup), crew.people, 'If food runs out, a coupon is refused, or a devotee disputes a coupon:') });
}
export function couponSignpost(c: Coupon) {
  const left = c.quantity - c.fulfilledQuantity;
  if (c.status === 'reserved') return signpost('next', `Ready to serve: ${plural(c.quantity, 'portion')}`, 'Hand over the portions, then press Serve.');
  if (c.status === 'partially_fulfilled') return signpost('next', `${plural(left, 'portion')} still to serve`, 'Serve the rest when the devotee comes back.');
  if (c.status === 'fulfilled') return signpost('done', 'Fully served', 'Nothing more can be served on this coupon.');
  if (c.status === 'awaiting_payment') return signpost('wait', 'Waiting for the online payment');
  if (c.status === 'cancelled') return signpost('stop', 'Cancelled');
  if (c.status === 'expired') return signpost('stop', 'Online payment did not arrive in time');
  return '';
}

// ---- Kitchen ----
type KitchenPlan = { plan: { id: string; offeringName: string; shift: string; plannedQty: number; status: string; slotId: string; closed?: { variance: number } | null }; produced: number; served: number; wasted: number; batches: { remaining: number; expired?: boolean }[] };
type KitchenBoardView = { date: string; today: string; plans: KitchenPlan[]; slots: { id: string; date: string; offeringName: string; start: string; end: string; capacity: number; allocated: number }[];
  lots: { ingredientName: string; lotCode: string; remaining: number; unit: string; expiresOn: string }[]; can: { stock: boolean; configure: boolean; plan: boolean; wastage: boolean } };
export const planWords = (p: KitchenPlan) => {
  const onHand = p.produced - p.served - p.wasted, toCook = Math.max(0, p.plan.plannedQty - p.produced);
  if (p.plan.status === 'closed') return { label: p.plan.closed?.variance ? 'Closed, counts differ' : 'Closed', tone: (p.plan.closed?.variance ? 'warn' : 'ok') as 'warn' | 'ok', next: '' };
  if (toCook) return { label: `${toCook} still to cook`, tone: 'warn' as const, next: 'Record cooking' };
  if (onHand) return { label: `${onHand} on the counter`, tone: 'ok' as const, next: 'Open' };
  return { label: 'Ready to close', tone: 'warn' as const, next: 'Close for the day' };
};
export function kitchenBoard(v: KitchenBoardView, crew: Crew, o: { planUrl: (id: string) => string; newPlanUrl: (slot: string, day: string) => string; stockUrl: string; noExpiry: string }) {
  const r = hospitalityRoles(crew.eoFinal, 'prasada');
  const planned = new Set(v.plans.map(p => p.plan.slotId));
  const cook: WorkItem[] = v.plans.filter(p => p.plan.status !== 'closed').map(p => {
    const w = planWords(p);
    return { title: `${p.plan.offeringName} · ${p.plan.shift}`, meta: `Plan ${p.plan.plannedQty} · cooked ${p.produced} · served ${p.served}${p.wasted ? ' · wasted ' + p.wasted : ''}`,
      status: { label: w.label, tone: w.tone }, attr: `data-kitchen-plan="${e(p.plan.offeringName)}"`, actions: workButton(w.next || 'Open', o.planUrl(p.plan.id), { secondary: w.next === 'Open' }) };
  });
  const unplanned: WorkItem[] = v.slots.filter(s => !planned.has(s.id)).map(s => ({ title: s.offeringName, meta: `${s.start}–${s.end} · ${s.allocated} coupons given so far · room for ${s.capacity}`,
    status: { label: 'No plan yet', tone: 'warn' }, attr: `data-kitchen-unplanned="${e(s.offeringName)}"`, actions: v.can.plan ? workButton('Plan cooking', o.newPlanUrl(s.id, s.date)) : '' }));
  const soon = v.lots.filter(l => l.expiresOn !== o.noExpiry && l.expiresOn <= v.today).map(l => ({ title: `${l.ingredientName} · ${l.lotCode}`, meta: `${l.remaining} ${l.unit} left`,
    status: { label: l.expiresOn < v.today ? 'Past its use-by date' : 'Use today', tone: (l.expiresOn < v.today ? 'danger' : 'warn') as 'danger' | 'warn' } }));
  const closed = v.plans.filter(p => p.plan.status === 'closed').length;
  const facts = `<ul class="work-facts" data-kitchen-facts><li><b>${v.plans.length}</b> ${v.plans.length === 1 ? 'plan' : 'plans'} today</li>${closed ? `<li><b>${closed}</b> closed</li>` : ''}<li><b>${v.lots.length}</b> stock ${v.lots.length === 1 ? 'lot' : 'lots'} in the store</li></ul>`;
  const nothing = !v.plans.length && !v.slots.length;
  // Mockup A4: the day's cooking and the store as two small tables (the plan and stock links stay in the lists below).
  const cookingTable = table({ caption: 'Cooking today', head: ['Serving time', 'Shift', 'Plan', 'Cooked', 'Served', 'Wasted', 'On hand', 'Next'], numeric: [2, 3, 4, 5, 6], attrs: 'data-cooking-today', empty: 'Nothing to cook yet.',
    rows: [...v.plans.map(p => { const w = planWords(p);
      return [`<b>${e(p.plan.offeringName)}</b>`, e(p.plan.shift), String(p.plan.plannedQty), String(p.produced), String(p.served), String(p.wasted), String(p.produced - p.served - p.wasted),
        chip(w.label, w.tone === 'ok' ? 'neutral' : 'warn') + ` <a href="${e(o.planUrl(p.plan.id))}">${e(w.next || 'Open')}</a>`]; }),
      ...v.slots.filter(sl => !planned.has(sl.id)).map(sl => [`<b>${e(sl.offeringName)}</b> ${e(sl.start + '–' + sl.end)}`, '—', '—', '—', '—', '—', '—',
        chip('No plan yet', 'warn') + (v.can.plan ? ` <a href="${e(o.newPlanUrl(sl.id, sl.date))}">Plan cooking</a>` : '')])] });
  const stockTable = v.lots.length ? table({ caption: 'Stock in the store', head: ['Ingredient', 'Lot', 'Left', 'Best before'], numeric: [2], attrs: 'data-stock-store', empty: '',
    rows: v.lots.map(l => [`<b>${e(l.ingredientName)}</b>`, e(l.lotCode), `${l.remaining} ${e(l.unit)}`, l.expiresOn === o.noExpiry ? 'No date' : e(l.expiresOn)]) }) + (v.can.stock || v.can.configure ? `<p><a class="button btn-secondary" href="${e(o.stockUrl)}">Receive stock</a></p>` : '') : '';
  return workBoard({ kicker: 'Kitchen · ' + dayWords(v.date, v.today), attr: 'data-work-board="kitchen"',
    lead: nothing ? 'Nothing to cook on this day yet.' : 'Cook what the coupons need, and record each batch you make.',
    primary: v.can.stock || v.can.configure ? workButton('Receive stock', o.stockUrl, { secondary: true }) : '',
    top: nothing ? `<p class="work-wait"><b>While you wait</b> Serving times are set up by the person below; each one then needs a cooking plan here.</p>` : facts + cookingTable + stockTable,
    groups: nothing ? [] : [
      { title: 'Cook today', hint: 'Open a plan to record each batch you cook. Close it when everything is served or recorded as wasted.', items: cook, empty: 'No cooking plan is open.', attr: 'data-kitchen-group="cook"' },
      ...(unplanned.length ? [{ title: 'Serving times without a plan', items: unplanned, attr: 'data-kitchen-group="plan"' }] : []),
      ...(soon.length ? [{ title: 'Stock to use or throw away', hint: 'Stock past its use-by date cannot go into a batch.', items: soon, attr: 'data-kitchen-group="stock"' }] : []),
    ],
    people: peopleCards('Who sets up serving', r.setup, crew.people, { skipYou: true }) + peopleCards('Who serves', r.server, crew.people, { skipYou: true }),
    help: needHelp(r.setup.concat(r.kitchen), crew.people, 'If stock is short, a batch is refused, or the counts do not match:') });
}
export function planSignpost(p: KitchenPlan, can: { stock: boolean; plan: boolean }) {
  const w = planWords(p), onHand = p.produced - p.served - p.wasted;
  if (p.plan.status === 'closed') return signpost('done', 'Closed for the day', p.plan.closed?.variance ? `The counts differ by ${p.plan.closed.variance}; the accountant sees this.` : 'Cooked, served and wasted all match.');
  if (w.next === 'Record cooking') return signpost('next', w.label, can.stock ? 'After each pot or tray, write how many portions it made and press Record what was cooked. Ingredients are taken from the oldest stock first.' : undefined);
  if (onHand) return signpost('wait', `${plural(onHand, 'portion')} on the counter`, 'Serve them, or record what had to be thrown away. Then close the plan.');
  return signpost('next', 'Everything is served or recorded', can.plan ? 'Press Close for the day.' : 'The kitchen lead closes the plan.');
}

// ---- Hospitality accounts (accountant and finance approver) ----
type AccountsBoardView = { from: string; to: string; personId: string; period: { rows: { account: string; name: string; balanceMinor: number }[]; balanced: boolean };
  accounts: Record<string, string>; exceptions: { status: string; kind: string; amountMinor: number; detail: string; raisedBy?: string }[]; unexported: number; destination?: string | null;
  can: { record: boolean; approve: boolean } };
// The accounts pages check finance.reconcile (record) and adjustment.approve (resolve, approve maps): src/hospitality-policy.ts.
export const accountsRoles = (eoFinal = false) => ({ record: templeRolesWith('finance.reconcile', eoFinal), approve: templeRolesWith('adjustment.approve', eoFinal) });
const shortDay = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' });
export function accountsBoard(v: AccountsBoardView, crew: Crew, o: { refundsDue: number; amenityDue: number }) {
  const roles = accountsRoles(crew.eoFinal);
  const bal = (key: string) => v.period.rows.find(r => r.account === v.accounts[key])?.balanceMinor ?? 0;
  const cash = bal('cashOnHand'), rooms = -bal('accommodationIncome'), food = -bal('prasadaIncome');
  const open = v.exceptions.filter(x => x.status === 'open');
  const facts = `<ul class="work-facts" data-accounts-facts><li><b>${rupees(cash)}</b> counter cash not yet banked</li><li><b>${rupees(rooms)}</b> from rooms</li><li><b>${rupees(food)}</b> from prasada and meals</li>` +
    `<li>${v.period.balanced ? 'Totals balance' : '<b>Totals do not balance</b>'}</li></ul>`;
  const link = (label: string, id: string, secondary = true) => `<a class="button work-button${secondary ? ' btn-secondary' : ''}" href="#${id}" data-section-link="${id}">${e(label)}</a>`;
  const todo: WorkItem[] = [
    ...(v.can.record && cash > 0 ? [{ title: 'Bank the counter cash', meta: `${rupees(cash)} is with the counters. Deposit it, then record the bank slip number.`, status: { label: 'To do', tone: 'warn' as const }, actions: link('Record a bank deposit', 'bank-deposit', false) }] : []),
    ...(v.can.record && o.refundsDue ? [{ title: 'Refunds to pay at the counter', meta: `${plural(o.refundsDue, 'cancelled booking or coupon')} with money due back to the devotee.`, status: { label: 'To do', tone: 'warn' as const }, actions: link('Pay a refund', 'refund-pay') }] : []),
    ...(o.amenityDue ? [{ title: 'Amenity refunds due', meta: plural(o.amenityDue, 'cancelled vehicle service'), status: { label: 'To do', tone: 'warn' as const }, actions: link('Open', 'amenity-refunds') }] : []),
    ...open.map(x => ({ title: x.kind === 'settlement_mismatch' ? 'Bank settlement does not match' : x.kind === 'refund_failed' ? 'An online refund failed' : x.kind.replaceAll('_', ' '),
      meta: `${rupees(x.amountMinor)} · ${x.detail}`, status: { label: x.raisedBy === v.personId ? 'Another person decides' : 'Needs a decision', tone: 'danger' as const }, actions: link('Open', 'exceptions') })),
    ...(v.can.record && v.unexported && v.destination ? [{ title: 'Send entries to the accounts system', meta: `${plural(v.unexported, 'entry', 'entries')} not sent yet.`, status: { label: 'To do', tone: 'neutral' as const }, actions: link('Send', 'export') }] : []),
  ];
  return workBoard({ kicker: `Rooms and prasada money · ${shortDay(v.from)} to ${shortDay(v.to)}`, attr: 'data-work-board="accounts"',
    lead: v.can.record ? 'Bank the counter cash, pay refunds, and clear anything that does not match.' : 'Check the money from rooms and prasada.',
    top: facts, groups: [{ title: 'To do', items: todo, empty: 'Nothing to do for this period. Every rupee is banked and matched.', attr: 'data-accounts-group="todo"' }],
    people: peopleCards(v.can.approve ? 'Who records the money' : 'Who decides when money does not match', v.can.approve ? roles.record : roles.approve, crew.people, { skipYou: true }),
    help: needHelp(roles.approve.concat(['executive-officer']), crew.people, 'If the cash does not match the counter, or the bank slip is lost:') });
}
