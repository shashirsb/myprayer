// Accommodation, classic view (Shashi, 2026-12-15, from the approved mockups): the front desk with a live room board, the Rooms and prices
// page (guest houses, kinds of room, room numbers, nightly prices in one place), the Book a room page, and ONE booking page that runs the whole
// stay: check in once the guest's ID is recorded and a ready room is chosen; during the stay send a named person to clean or repair the room;
// check out; send the room to cleaning, check it and put it back for the next guest. Presentation only: every button posts an existing
// server-checked endpoint (src/hospitality-http.ts, src/http.ts); a refusal is shown beside the button.
import type { Accommodation } from './accommodation.ts';
import { drawer, escapeHtml } from './drawer.ts';
import { rupees } from './fund-policy.ts';
import type { Housekeeping } from './housekeeping.ts';
import type { HousekeepingTask, Room, RoomBooking } from './hospitality-store.ts';
import { decisionsBoard, hospitalityRoles, waitingOnOthers } from './hospitality-boards.ts';
import type { Crew } from './hospitality-boards.ts';
import { blockDecisionForms, historyBlock, key, money, rateDecisionForms } from './hospitality-view.ts';
import { dayWords, nameOf, peopleCards, plural } from './work-board.ts';

const e = escapeHtml;
// Every accommodation page sits in one .acc-page wrapper: the page keeps its stacked cards (no section tabs, src/section-tabs.js) and the
// generic page furniture (picture, help pills, journey trail) is hidden for it in app.css, as on the e-ticket guide pages.
const accPage = (o: Parameters<typeof drawer>[0]) => drawer({ ...o, body: `<div class="acc-page">${o.body ?? ''}</div>` });
type View = Awaited<ReturnType<Accommodation['overview']>>;
type BookingRead = Awaited<ReturnType<Accommodation['booking']>>;
type HkView = Awaited<ReturnType<Housekeeping['overview']>>;
type StayWork = NonNullable<Awaited<ReturnType<Housekeeping['forBooking']>>>;
type GuestId = { record: { masked: string; status: string; retainUntil: string; docType?: string } | null; policy: { docTypes: string[]; purpose: string; retentionDays: number; fixture?: boolean } | null;
  can: { capture: boolean; reveal: boolean } } | null;
export type Seat = { id: string; role: string };

export const frontDeskUrl = '/temple/accommodation';
export const roomsSetupUrl = '/temple/accommodation/setup';
export const bookRoomUrl = (roomType?: string) => '/temple/accommodation/bookings/new' + (roomType ? '?roomType=' + encodeURIComponent(roomType) : '');
export const stayUrl = (id: string) => '/temple/accommodation/bookings/' + encodeURIComponent(id);
const housekeepingPageUrl = '/temple/accommodation/housekeeping';
const taskPageUrl = (id: string) => housekeepingPageUrl + '/tasks/' + encodeURIComponent(id);

const longDay = (day: string) => new Date(day + 'T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
const shortDay = (day: string) => new Date(day + 'T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const time = (iso?: string) => iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : '';
const button = (label: string, href: string, kind: 'primary' | 'secondary' = 'primary', attr = '') => `<a class="acc-btn acc-btn-${kind}" href="${e(href)}"${attr ? ' ' + attr : ''}>${e(label)}</a>`;
// A form that posts JSON (drawer.js) and refreshes this same page, so the next step shows where the person is.
// `leave`: the server's answer names the next page (e.g. switching seats, which changes the session).
const post = (action: string, name: string, fields: string, label: string, o: { secondary?: boolean; attr?: string; cls?: string; buttonAttr?: string; leave?: boolean } = {}) =>
  `<form class="acc-form${o.cls ? ' ' + o.cls : ''}" data-drawer-form${o.leave ? '' : ' data-stay-here'} data-form="${e(name)}" action="${e(action)}" method="post"${o.attr ? ' ' + o.attr : ''}>${fields}` +
  `<div class="acc-form-actions"><button type="submit"${o.secondary ? ' class="btn-secondary"' : ''}${o.buttonAttr ? ' ' + o.buttonAttr : ''}>${e(label)}</button></div><p role="alert" data-form-error></p></form>`;
const hidden = (name: string, value: string) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
const field = (name: string, label: string, attrs = '', hint = '') => `<label class="acc-field"><span>${e(label)}</span><input name="${e(name)}" ${attrs} autocomplete="off">${hint ? `<small>${e(hint)}</small>` : ''}</label>`;
const choose = (name: string, label: string, options: [string, string][], chosen?: string, attrs = 'required') =>
  `<label class="acc-field"><span>${e(label)}</span><select name="${e(name)}" ${attrs}>${options.map(([v, l]) => `<option value="${e(v)}"${v === chosen ? ' selected' : ''}>${e(l)}</option>`).join('')}</select></label>`;
const tag = (label: string, tone: 'ok' | 'warn' | 'info' | 'wait' | 'danger' | 'neutral') => `<span class="acc-tag" data-tone="${tone}">${e(label)}</span>`;
const card = (title: string, body: string, attr = '', lead = '') => `<section class="acc-card"${attr ? ' ' + attr : ''}>${title ? `<h2>${e(title)}</h2>` : ''}${lead ? `<p class="acc-lead">${e(lead)}</p>` : ''}${body}</section>`;
const person = (crew: Crew, id?: string) => id ? nameOf(crew.people, id) : '';
const roomOrder = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, undefined, { numeric: true });

// ---------------- Room states in plain words (front desk board, booking page) ----------------
type RoomWord = { label: string; tone: 'ok' | 'warn' | 'info' | 'wait' | 'danger' | 'neutral'; who?: string };
function roomWord(r: Room, tasks: HousekeepingTask[], crew: Crew, guest?: string): RoomWord {
  const open = tasks.filter(t => t.roomId === r.id && !['passed', 'resolved', 'cancelled'].includes(t.status));
  const repair = open.find(t => t.kind === 'maintenance');
  const turn = open.find(t => t.kind === 'turnover');
  if (r.status === 'occupied') return { label: guest ? guest + ' staying' : 'Guest staying', tone: 'info', who: repair ? 'Repair: ' + (repair.note ?? '') : open.find(t => t.kind === 'service') ? 'Cleaning asked' : undefined };
  if (r.sanitationHold) return { label: 'On a sanitation hold', tone: 'danger' };
  if (repair) return { label: 'Repair: ' + (repair.note ?? 'see the task'), tone: 'danger', who: person(crew, repair.assignedTo) || 'Nobody sent yet' };
  if (r.status === 'out_of_service') return { label: 'Out of use', tone: 'neutral', who: r.outOfService ? 'Until ' + shortDay(r.outOfService.to) : undefined };
  if (r.status === 'ready') return { label: 'Ready', tone: 'ok' };
  if (turn?.status === 'cleaned') return { label: 'Cleaned, check it', tone: 'wait', who: 'Then put it back' };
  if (turn?.status === 'in_progress') return { label: 'Being cleaned', tone: 'warn', who: person(crew, turn.assignedTo) };
  if (turn?.status === 'assigned' && turn.assignedTo) return { label: 'Sent to cleaning', tone: 'warn', who: person(crew, turn.assignedTo) };
  if (turn) return { label: 'Needs cleaning', tone: 'warn', who: 'Nobody sent yet' };
  if (r.status === 'inspection') return { label: 'Checked, put it back', tone: 'wait' };
  return { label: 'Needs cleaning', tone: 'warn' };
}

// ---------------- Front desk ----------------
export function frontDeskPage(v: View, hk: HkView | null, crew: Crew, templeName: string, o: { canSetup: boolean }) {
  const active = v.module.state === 'active';
  const types = v.roomTypes.filter(t => t.status === 'active');
  const priced = (id: string) => v.currentRates.some(r => r.roomType === id && r.rate);
  const actions = [v.can.book && active && types.length ? button('+ Book a room', bookRoomUrl(), 'primary', 'data-book-room') : '',
    o.canSetup ? button('Rooms and prices', roomsSetupUrl, 'secondary') : '', hk ? button('Housekeeping', housekeepingPageUrl, 'secondary') : '', button('Online rooms and rules', governanceUrl, 'secondary', 'data-governance-link'), button('Closures', closuresUrl, 'secondary', 'data-closures-link'), button('Today', '/temple/accommodation/dashboard', 'secondary', 'data-dashboard-link')].join('');
  const decide = decisionsBoard({ rates: v.rates, blocks: v.blocks, canRate: v.can.decideRate, canBlock: v.can.approveBlock, personId: v.personId, crew, today: v.today,
    rateForms: rateDecisionForms, blockForms: blockDecisionForms, module: 'accommodation' });
  const waiting = waitingOnOthers({ rates: v.rates, blocks: v.blocks, personId: v.personId, crew, today: v.today, module: 'accommodation' });
  const banner = active ? '' : `<p class="acc-banner" data-hospitality-module="${e(v.module.state)}">Accommodation is ${v.module.state === 'suspended' ? 'paused for this temple: guests already staying can still check out, nothing new is booked' : 'not open yet for this temple: rooms can be set up, but nothing is booked until the Ministry opens it'}.</p>`;
  if (!types.length) {
    const r = hospitalityRoles(crew.eoFinal);
    const body = o.canSetup ? `<p>Add the guest house, the kinds of room, the room numbers and the prices. It takes a few minutes.</p>${button('Set up rooms and prices', roomsSetupUrl)}`
      : `<p>Rooms, kinds of room and prices are set up by the person below. Call them if guests are already asking.</p>${peopleCards('Who sets up the rooms', r.setup, crew.people, { skipYou: true })}`;
    return accPage({ id: 'page-title', title: 'Front desk', subtitle: `${templeName} · ${longDay(v.today)}`, close: '/temple', back: '/temple', backLabel: 'Today', actions,
      body: banner + decide + waiting + card('No rooms are set up yet', body, 'data-acc-empty id="availability"') });
  }
  const rooms = (hk?.rooms ?? []).filter(r => types.some(t => t.id === r.roomTypeId)).sort(roomOrder);
  const tasks = hk?.tasks ?? [];
  const guestOf = (r: Room) => v.inHouse.find(b => b.id === r.bookingId)?.guestDisplay.split(' · ')[0];
  const readyNow = rooms.filter(r => r.status === 'ready' && !r.sanitationHold).length;
  const arriving = v.arrivals.filter(b => b.checkIn === v.today && (b.status === 'confirmed' || b.status === 'awaiting_payment'));
  const leaving = v.inHouse.filter(b => b.checkOut <= v.today);
  const staying = v.inHouse.filter(b => b.checkOut > v.today);
  const counts = `<div class="acc-counts" data-acc-counts>` + [[arriving.length, 'Arriving today'], [staying.length, 'Staying tonight'], [leaving.length, 'Leaving today']]
    .map(([n, l]) => `<div><b>${n}</b><span>${l}</span></div>`).join('') +
    (rooms.length ? `<div><b>${readyNow} <small>of ${rooms.length}</small></b><span>Rooms ready for a guest now</span></div>` : '') + '</div>';
  const find = v.can.guestDetails ? `<form class="acc-find" method="get" action="${frontDeskUrl}/lookup" role="search"><label><span class="sr-only">Find a booking</span>` +
    `<input name="q" maxlength="40" required spellcheck="false" placeholder="Booking number or last 4 digits of phone"></label><button type="submit" class="btn-secondary">Find</button></form>` : '';
  const tileHref = (r: Room) => {
    if (r.status === 'occupied' && r.bookingId) return stayUrl(r.bookingId);
    const t = tasks.find(x => x.roomId === r.id && !['passed', 'resolved', 'cancelled'].includes(x.status));
    if (t?.bookingId) return stayUrl(t.bookingId);
    if (t) return taskPageUrl(t.id);
    return r.status === 'ready' && v.can.book && active ? bookRoomUrl(r.roomTypeId) : housekeepingPageUrl + '/rooms/' + encodeURIComponent(r.id);
  };
  const board = rooms.length ? card('Rooms right now', `<div class="acc-rooms" data-room-board>${rooms.map(r => {
    const w = roomWord(r, tasks, crew, guestOf(r));
    return `<a class="acc-room" data-tone="${w.tone}" href="${e(tileHref(r))}" data-room-tile="${e(r.label)}:${e(r.status)}"><b>${e(r.label)}</b><small>${e(r.roomTypeName)}</small>` +
      `<strong>${e(w.label)}</strong>${w.who ? `<small>${e(w.who)}</small>` : ''}</a>`;
  }).join('')}</div>`, '', 'Click a room to open its booking or its cleaning.') : '';
  const unnumbered = types.filter(t => !rooms.some(r => r.roomTypeId === t.id));
  const numberNote = hk && unnumbered.length ? `<p class="acc-note">${e(unnumbered.map(t => t.name).join(', '))} ${unnumbered.length === 1 ? 'has' : 'have'} no room numbers yet. ` +
    (o.canSetup ? `<a href="${roomsSetupUrl}#room-numbers">Add room numbers</a> so the front desk gives a room at check-in and cleaning is tracked room by room.` : 'Ask the administrator to add them in Rooms and prices.') + '</p>' : '';
  const stayItem = (b: RoomBooking, action: string, primary: boolean) => `<a class="acc-item" href="${e(stayUrl(b.id))}" data-desk-booking="${e(b.number)}">` +
    `<b>${e(b.guestDisplay.split(' · ')[0])}${b.checkedIn?.roomLabels.length ? ' · room ' + e(b.checkedIn.roomLabels.join(', ')) : ''}</b>` +
    `<small>${e(b.roomTypeName)} · ${plural(b.guests, 'guest')} · ${plural(b.nights.length, 'night')} · ${b.amountMinor ? rupees(b.amountMinor) + (b.payment ? ' paid' : '') : 'free'}` +
    `${b.status === 'checked_in' && b.checkOut > v.today ? ' · leaves ' + e(dayWords(b.checkOut, v.today)) : ''}</small>` +
    `<span class="acc-btn acc-btn-${primary ? 'primary' : 'secondary'}">${e(action)}</span></a>`;
  const column = (title: string, items: string[], empty: string, attr: string, foot = '') => `<section class="acc-card acc-col" ${attr}><h2>${e(title)}</h2>${items.join('') || `<p class="acc-empty">${e(empty)}</p>`}${foot}</section>`;
  const lists = `<div class="acc-cols">` +
    column('Arriving today', arriving.map(b => stayItem(b, b.status === 'awaiting_payment' ? 'Waiting for payment' : v.can.checkIn ? 'Check in' : 'Open booking', b.status === 'confirmed' && v.can.checkIn)), 'No more arrivals today.', 'data-desk-group="arrivals"') +
    column('Staying tonight', staying.map(b => stayItem(b, 'Open booking', false)), 'No guests are staying tonight.', 'data-desk-group="staying"') +
    column('Leaving today', leaving.map(b => stayItem(b, v.can.checkOut ? 'Check out' : 'Open booking', v.can.checkOut)), 'Nobody else leaves today.', 'data-desk-group="leaving"',
      '<p class="acc-note">After check-out the room goes to cleaning. You choose who cleans it on the booking page.</p>') + '</div>';
  const dates = v.grid[0]?.nights.map(n => n.date) ?? [];
  const rate = (id: string) => v.currentRates.find(r => r.roomType === id)?.rate;
  const week = `<div class="acc-scroll"><table class="acc-table" data-availability><caption class="sr-only">Free rooms on the next 7 nights</caption><thead><tr><th>Kind of room</th><th>Price</th>${dates.map(d => `<th>${e(shortDay(d))}</th>`).join('')}</tr></thead><tbody>` +
    v.grid.map(g => `<tr><th scope="row">${e(g.roomType.name)}</th><td>${g.roomType.charge === 'free' ? 'Free' : rate(g.roomType.id) ? rupees(rate(g.roomType.id)!.amountMinor) : 'No approved price'}</td>` +
      g.nights.map(n => `<td><span data-night="${e(g.roomType.code)}|${n.date}" data-available="${n.available}">${n.available}</span>/${g.roomType.units}</td>`).join('') + '</tr>').join('') + '</tbody></table></div>';
  const recent = v.recent.slice(0, 12).map(b => `<li><a href="${e(stayUrl(b.id))}" data-booking="${e(b.number)}">${e(b.guestDisplay.split(' · ')[0])}</a> · ${e(b.roomTypeName)} · ${e(shortDay(b.checkIn))} to ${e(shortDay(b.checkOut))} · ${e(statusWords(b))}</li>`).join('');
  const notPriced = types.filter(t => t.charge === 'paid' && !priced(t.id));
  const priceNote = notPriced.length ? `<p class="acc-note">${e(notPriced.map(t => t.name).join(', '))} cannot be booked yet: ${notPriced.length === 1 ? 'its price is' : 'their prices are'} waiting for the EO's approval.</p>` : '';
  return accPage({ id: 'page-title', title: 'Front desk', subtitle: `${templeName} · ${longDay(v.today)}`, close: '/temple', back: '/temple', backLabel: 'Today', actions,
    body: banner + decide + waiting + `<div class="acc-toolbar">${counts}${find}</div>` + priceNote + numberNote + board + lists +
      `<details class="acc-more" id="availability"><summary>Rooms free on the next 7 nights</summary>${week}</details>` +
      (recent ? `<details class="acc-more"><summary>Recent bookings</summary><ul class="acc-recent" data-recent-bookings>${recent}</ul></details>` : '') });
}
const statusWords = (b: RoomBooking) => b.status === 'confirmed' ? 'booked' : b.status === 'checked_in' ? 'staying' : b.status === 'checked_out' ? 'left' : b.status === 'awaiting_payment' ? 'waiting for online payment'
  : b.status === 'expired' ? 'payment did not arrive' : b.cancelled?.kind === 'no_show' ? 'no-show' : 'cancelled';

// ---------------- Rooms and prices ----------------
export function roomsSetupPage(v: View, hk: HkView | null, crew: Crew, templeName: string, o: { switchTo?: Seat | null }) {
  const facilities = v.facilities.filter(f => f.status === 'active');
  const types = v.roomTypes.filter(t => t.status === 'active');
  const rooms = hk?.rooms ?? [];
  const r = hospitalityRoles(crew.eoFinal);
  const head = { id: 'page-title', title: 'Rooms and prices', subtitle: `${templeName} · set up once, change any time`, close: frontDeskUrl, back: frontDeskUrl, backLabel: 'Front desk' };
  if (!v.can.configure && !v.can.proposeRate) {
    const body = o.switchTo ? card('You set up rooms from your module supervisor role', `<p>You hold that role too. Switch to it to add guest houses, rooms and prices; switch back from My assignment when you are done.</p>` +
      post('/v1/assignment', 'assignment-switch', hidden('assignment', o.switchTo.id) + hidden('next', roomsSetupUrl), 'Switch and set up rooms', { leave: true }), 'data-acc-switch')
      : card('Rooms are set up by someone else', `<p>Call them if a room, a kind of room or a price needs to change.</p>${peopleCards('Who sets up the rooms', r.setup, crew.people, { skipYou: true })}`);
    return accPage({ ...head, body });
  }
  const step = (n: number, title: string, done: boolean, now: boolean, body: string, id = '') => `<section class="acc-card acc-step" data-done="${done}" data-now="${now}"${id ? ` id="${id}"` : ''}>` +
    `<h2><span class="acc-step-n" aria-hidden="true">${done ? '✓' : n}</span>${n}. ${e(title)}${done ? '<span class="sr-only"> (done)</span>' : ''}</h2>${body}</section>`;
  const facilityName = (id: string) => facilities.find(f => f.id === id)?.name ?? '';
  const numbered = (id: string) => rooms.filter(x => x.roomTypeId === id).sort(roomOrder);
  const roomsDone = types.length > 0 && types.every(t => numbered(t.id).length >= t.units);
  const paid = types.filter(t => t.charge === 'paid');
  const rateOf = (id: string) => v.currentRates.find(x => x.roomType === id)?.rate;
  const pendingOf = (id: string) => v.rates.find(x => x.target === id && x.status === 'pending');
  const pricesDone = paid.every(t => rateOf(t.id));
  const nowStep = !facilities.length ? 1 : !types.length ? 2 : !roomsDone ? 3 : !pricesDone ? 4 : 0;
  const s1 = step(1, 'Guest house', facilities.length > 0, nowStep === 1,
    (facilities.length ? `<ul class="acc-list">${facilities.map(f => `<li><b>${e(f.name)}</b> · ${e(f.location)}</li>`).join('')}</ul>` : '<p class="acc-lead">Where guests stay, for example Yatri Nivas.</p>') +
    (v.can.configure ? (facilities.length ? '<details class="acc-inline"><summary>Add another guest house</summary>' : '') +
      post('/v1/accommodation/facilities', 'facility-create', `<div class="acc-row">${field('name', 'Name', 'required minlength="3" maxlength="80" placeholder="e.g. Yatri Nivas"')}${field('location', 'Where it is', 'required minlength="3" maxlength="120" placeholder="e.g. Near the north gate"')}</div>` +
        `<div class="acc-row">${choose('dayModel.mode', 'How a day is counted', [['fixed', 'Fixed: check in and out at set times'], ['rolling', 'Rolling: 24 hours from check in']], 'fixed')}${field('dayModel.checkInTime', 'Check in from', 'type="time" value="12:00" required')}${field('dayModel.checkOutTime', 'Check out by', 'type="time" value="12:00" required')}${field('dayModel.turnaroundMinutes', 'Cleaning gap (minutes)', 'type="number" min="0" max="480" value="60" required')}</div>`, 'Add guest house') +
      (facilities.length ? '</details>' : '') : ''));
  const typeRows = types.length ? `<table class="acc-table"><thead><tr><th>Kind of room</th><th>Guest house</th><th>Rooms</th><th>Guests each</th><th>Guests pay?</th><th>Features</th></tr></thead><tbody>${types.map(t =>
    `<tr><td>${e(t.name)}</td><td>${e(facilityName(t.facilityId))}</td><td>${t.units}</td><td>${t.maxGuests}</td><td>${t.charge === 'free' ? 'Free' : 'Yes'}</td><td>${[t.climate === 'ac' ? 'AC' : t.climate === 'non_ac' ? 'Non-AC' : '', t.sold === 'bed' ? 'Sold by the bed' : '', t.accessible ? 'Accessible' : '', t.amenities ?? ''].filter(Boolean).map(e).join(' · ')}</td></tr>`).join('')}</tbody></table>` : '';
  const s2 = step(2, 'Kinds of room', types.length > 0, nowStep === 2, typeRows + (v.can.configure ? facilities.length ? (types.length ? '<details class="acc-inline"><summary>+ Add a kind of room</summary>' : '') +
    post('/v1/accommodation/room-types', 'roomtype-create', `<div class="acc-row">${facilities.length > 1 ? choose('facility', 'Guest house', facilities.map(f => [f.id, f.name])) : hidden('facility', facilities[0].id)}` +
      field('name', 'Kind of room', 'required minlength="3" maxlength="80" placeholder="e.g. Double room"') + field('units', 'How many rooms (or beds)', 'type="number" min="1" max="500" required') +
      field('maxGuests', 'Guests in each room', 'type="number" min="1" max="20" required') + choose('charge', 'Do guests pay?', [['paid', 'Yes, a nightly price'], ['free', 'No, free']]) + '</div>' +
      `<div class="acc-row">${choose('climate', 'Air conditioning', [['', 'Not said'], ['ac', 'AC'], ['non_ac', 'Non-AC']], '', '')}${choose('sold', 'Sold by', [['room', 'The room'], ['bed', 'The bed (dormitory: one guest per bed, "how many" means beds)']], 'room', '')}${choose('accessible', 'Easy for wheelchairs and the elderly', [['false', 'No'], ['true', 'Yes']], 'false', '')}${field('amenities', 'What is in the room', 'maxlength="200" placeholder="e.g. geyser, extra bed"')}</div>`, 'Add kind of room') +
    (types.length ? '</details>' : '') : '<p class="acc-lead">Add the guest house first.</p>' : ''));
  const s3 = step(3, 'Room numbers', roomsDone, nowStep === 3, `<p class="acc-lead">The front desk gives guests these rooms at check-in, and cleaning is tracked room by room.</p>` +
    (types.length ? `<ul class="acc-list" data-room-numbers>${types.map(t => { const list = numbered(t.id); const missing = t.units - list.length;
      return `<li><b>${e(t.name)}</b> ${list.length ? e(list.map(x => x.label).join(', ')) : ''} ${missing > 0 ? tag(plural(missing, 'room') + ' still without a number', 'warn') : tag('All ' + t.units + ' numbered', 'ok')}</li>`; }).join('')}</ul>` : '<p class="acc-lead">Add a kind of room first.</p>') +
    (v.can.configure && types.some(t => numbered(t.id).length < t.units) ? post('/v1/accommodation/rooms/bulk', 'rooms-add', `<div class="acc-row">` +
      choose('roomType', 'Kind of room', types.filter(t => numbered(t.id).length < t.units).map(t => [t.id, `${t.name} (${t.units - numbered(t.id).length} to number)`])) +
      field('labels', 'Room numbers, separated by commas', 'required maxlength="400" placeholder="e.g. 101, 102, 103"') + '</div>', 'Add rooms') : ''), 'room-numbers');
  const priceLine = (t: typeof types[number]) => { const rate = rateOf(t.id), pending = pendingOf(t.id);
    return `<li data-price="${e(t.name)}"><b>${e(t.name)}</b> ${rate ? rupees(rate.amountMinor) + ' a night ' + tag('Approved', 'ok') : ''}` +
      (pending ? ` ${rupees(pending.amountMinor)} from ${e(dayWords(pending.effectiveFrom, v.today))} ${tag('Waiting for approval', 'warn')}` : rate ? '' : ' ' + tag('No price yet', 'danger')) + '</li>'; };
  const proposable = paid.filter(t => !pendingOf(t.id));
  const s4 = step(4, 'Nightly prices', paid.length > 0 && pricesDone, nowStep === 4, paid.length ? `<ul class="acc-list">${paid.map(priceLine).join('')}</ul>` +
    `<p class="acc-lead">A price is used only after it is approved. Until then that kind of room cannot be booked.</p>` + peopleCards('Who approves prices', r.rateApprover, crew.people, { skipYou: true }) +
    (v.can.proposeRate && proposable.length ? (pricesDone ? '<details class="acc-inline"><summary>Change a price</summary>' : '') + post('/v1/hospitality/rates', 'rate-propose', hidden('module', 'accommodation') + `<div class="acc-row">` +
      choose('target', 'Kind of room', proposable.map(t => [t.id, t.name]), proposable.find(t => !rateOf(t.id))?.id) + field('amount', 'Price per room per night (₹)', 'inputmode="decimal" required pattern="\\d{1,7}(\\.\\d{1,2})?"') +
      field('effectiveFrom', 'From', `type="date" required value="${e(v.today)}"`) + field('reason', 'Why this price', 'minlength="5" maxlength="250" required value="Price for the rooms."') + '</div>', 'Send price for approval') +
      (pricesDone ? '</details>' : '') : '') : '<p class="acc-lead">Free rooms need no price. Kinds of room that guests pay for show here.</p>');
  // Less often: room counts, holds for a festival or repairs (approved by someone else), holds in force.
  const holds = v.blocks.filter(b => b.status === 'pending' || b.status === 'active');
  const less = types.length && v.can.configure ? `<details class="acc-more"><summary>Less often: change the number of rooms, hold rooms back</summary><div class="acc-two">` +
    card('Change the number of rooms', post('/v1/accommodation/room-types/update', 'roomtype-update', choose('roomType', 'Kind of room', types.map(t => [t.id, `${t.name} (${t.units} rooms, ${t.maxGuests} guests)`])) +
      field('units', 'Rooms of this kind (leave empty: no change)', 'type="number" min="0" max="500"') + field('maxGuests', 'Guests in each room (leave empty: no change)', 'type="number" min="1" max="20"') +
      field('reason', 'Why', 'minlength="5" maxlength="250" required'), 'Save change')) +
    card('Hold rooms back for a festival or repairs', post('/v1/accommodation/blocks', 'block-request', choose('roomType', 'Kind of room', types.map(t => [t.id, t.name])) +
      `<div class="acc-row">${field('from', 'From', 'type="date" required')}${field('to', 'Until (this day not included)', 'type="date" required')}</div>` + field('units', 'How many rooms', 'type="number" min="1" required') +
      field('reason', 'Why', 'minlength="5" maxlength="250" required'), 'Ask to hold rooms', { secondary: true }) + peopleCards('Who approves a hold', r.blockApprover, crew.people, { skipYou: true }) +
      (holds.length ? `<ul class="acc-list" data-blocks>${holds.map(b => `<li>${e(b.roomTypeName)} · ${plural(b.units, 'room')} · ${e(shortDay(b.from))} to ${e(shortDay(b.to))} · ${b.status === 'pending' ? tag('Waiting for approval', 'warn') : tag('In force', 'ok')}` +
        (b.status === 'active' ? post('/v1/accommodation/blocks/release', 'block-release', hidden('block', b.id), 'Release', { secondary: true, cls: 'acc-inline-form' }) : '') + '</li>').join('')}</ul>` : '')) +
    '</div></details>' : '';
  return accPage({ ...head, body: `<p class="acc-lead">Four steps. Each one shows what is already there.</p><div class="acc-two">${s1}${s2}${s3}${s4}</div>${less}` });
}

// ---------------- Book a room ----------------
export function bookRoomPage(v: View, crew: Crew, templeName: string, roomType: string | null, modes: string[]) {
  const types = v.roomTypes.filter(t => t.status === 'active');
  const head = { id: 'page-title', title: 'Book a room', subtitle: `${templeName} · front desk`, close: frontDeskUrl, back: frontDeskUrl, backLabel: 'Front desk' };
  if (!v.can.book || v.module.state !== 'active' || !types.length) return accPage({ ...head,
    body: card('Booking is not possible here', `<p data-cannot-book>${!v.can.book ? 'Bookings are made by the front desk.' : v.module.state !== 'active' ? 'Accommodation is not open for this temple yet.' : 'No rooms are set up yet.'}</p>`) });
  const rateOf = (id: string) => v.currentRates.find(x => x.roomType === id)?.rate;
  const tonight = (id: string) => { const g = v.grid.find(x => x.roomType.id === id); return g?.nights.find(n => n.date === v.today)?.available ?? g?.nights[0]?.available ?? 0; };
  const bookable = (t: typeof types[number]) => t.charge === 'free' || !!rateOf(t.id);
  const chosen = types.find(t => t.id === roomType && bookable(t)) ?? types.find(bookable);
  const next = new Date(Date.parse(v.today + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
  const typeCards = types.map(t => { const ok = bookable(t);
    return `<label class="acc-choice${ok ? '' : ' acc-choice-off'}"><input type="radio" name="roomType" value="${e(t.id)}" data-charge="${t.charge}" required${t.id === chosen?.id ? ' checked' : ''}${ok ? '' : ' disabled'}>` +
      `<span class="acc-choice-main"><b>${e(t.name)}</b> · ${t.sold === 'bed' ? 'sold by the bed, one guest in each' : 'up to ' + plural(t.maxGuests, 'guest')}${t.climate ? ' · ' + (t.climate === 'ac' ? 'AC' : 'Non-AC') : ''}${t.accessible ? ' · easy access' : ''}</span><span>${t.charge === 'free' ? 'Free' : ok ? rupees(rateOf(t.id)!.amountMinor) + (t.sold === 'bed' ? ' a bed a night' : ' a night') : 'Price waiting for approval'}</span>` +
      (ok ? tag(tonight(t.id) + ' free tonight', tonight(t.id) ? 'ok' : 'neutral') : tag('Not bookable', 'neutral')) + '</label>'; }).join('');
  const pay = `<div class="acc-pay" data-pay-modes><label class="acc-choice acc-choice-small"><input type="radio" name="payment.mode" value=""${chosen?.charge === 'free' ? ' checked' : ''}> Nothing to pay (free room)</label>` +
    modes.map(m => `<label class="acc-choice acc-choice-small"><input type="radio" name="payment.mode" value="${e(m)}"${chosen?.charge === 'paid' && m === 'cash' ? ' checked' : ''}> ${e(m === 'upi' ? 'UPI' : m === 'online' ? 'Online (guest pays through the test payment provider)' : m[0].toUpperCase() + m.slice(1))}</label>`).join('') + '</div>' +
    `<div class="acc-row" data-pay-ref>${field('payment.reference', 'UPI or card transaction reference', 'maxlength="64" spellcheck="false"', 'Not needed for cash.')}${field('payment.amount', 'Amount you told the guest (₹, optional check)', 'inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"')}</div>`;
  const form = `<form class="acc-form acc-card acc-book" data-drawer-form data-form="booking-create" action="/v1/accommodation/bookings" method="post">${hidden('requestKey', key('acm'))}` +
    `<fieldset><legend>1. Who is staying</legend><div class="acc-row">${field('guest.name', 'Guest name (as on their ID)', 'required minlength="2" maxlength="80"')}` +
    `${field('guest.phone', 'Mobile number', 'required inputmode="tel" maxlength="16" placeholder="10 digits"')}${field('guests', 'People', 'type="number" min="1" max="20" value="1" required')}</div></fieldset>` +
    `<fieldset><legend>2. When</legend><div class="acc-row">${field('checkIn', 'Arrives', `type="date" required value="${e(v.today)}" min="${e(v.today)}"`)}${field('checkOut', 'Leaves', `type="date" required value="${e(next)}" min="${e(next)}"`)}${field('arrivalTime', 'Arrival time (only for guest houses that count 24 hours from check in; empty uses the usual time)', 'type="time"')}</div></fieldset>` +
    `<fieldset><legend>3. Which room</legend><div class="acc-choices">${typeCards}</div><div class="acc-row">${field('rooms', 'How many rooms or beds', 'type="number" min="1" max="4" value="1" required')}</div></fieldset>` +
    `<fieldset><legend>4. Payment</legend>${pay}</fieldset>` +
    `<p class="acc-note">All nights are held at once, or none. If the network fails, press again: it never books twice. The booking page opens next, where you check the guest in.</p>` +
    `<div class="acc-form-actions"><button type="submit">Confirm booking</button></div><p role="alert" data-form-error></p></form>`;
  return accPage({ ...head, body: form });
}

// ---------------- The booking page: the whole stay ----------------
const stages = ['Booked', 'Checked in', 'Checked out', 'Room cleaned', 'Back for the next guest'];
function stepper(at: number) {
  return `<ol class="acc-stepper" aria-label="Stay progress" data-stay-stage="${at}">${stages.map((s, i) => `<li data-state="${i < at ? 'done' : i === at ? 'now' : 'later'}"><span aria-hidden="true">${i < at ? '✓' : i + 1}</span>${e(s)}${i < at ? '<span class="sr-only"> (done)</span>' : i === at ? '<span class="sr-only"> (now)</span>' : ''}</li>`).join('')}</ol>`;
}
const taskWords = (t: HousekeepingTask, crew: Crew) => {
  const who = person(crew, t.assignedTo);
  if (t.status === 'cancelled') return { label: 'Not needed any more', tone: 'neutral' as const };
  if (t.status === 'resolved' || t.status === 'passed') return { label: 'Done', tone: 'ok' as const };
  if (t.status === 'in_progress') return { label: (who || 'Someone') + (t.kind === 'maintenance' ? ' is repairing' : ' is cleaning'), tone: 'warn' as const };
  if (t.status === 'cleaned') return { label: 'Cleaned, check it', tone: 'wait' as const };
  if (t.status === 'assigned' && who) return { label: 'Sent to ' + who + ', not started', tone: 'warn' as const };
  return { label: 'Nobody sent yet', tone: 'danger' as const };
};
export function stayPage(d: BookingRead, hk: StayWork | null, gid: GuestId, extras: string, crew: Crew, templeName: string) {
  const b = d.booking;
  const today = d.today;
  const guest = b.guest.name;
  const roomLabels = b.checkedIn?.roomLabels ?? [];
  const tasks = hk?.tasks ?? [];
  const workerList = (ids: string[]) => ids.map((id): [string, string] => [id, nameOf(crew.people, id) + (hk?.busy[id] ? ` (${plural(hk.busy[id], 'job')} now)` : ' (free now)')]);
  const stage = b.status === 'checked_in' ? 1 : b.status === 'checked_out' ? (hk && hk.rooms.length && hk.rooms.every(r => r.status === 'ready' || r.status === 'occupied') ? 5
    : tasks.some(t => t.kind === 'turnover' && ['cleaned', 'passed'].includes(t.status)) ? 4 : 3) : 0;
  const status = b.status === 'confirmed' ? (b.checkIn <= today ? tag('Booked, arrives today', 'info') : tag('Booked', 'info')) : b.status === 'checked_in' ? tag('Staying', 'info')
    : b.status === 'checked_out' ? tag('Checked out', 'neutral') : b.status === 'awaiting_payment' ? tag('Waiting for online payment', 'wait') : b.status === 'expired' ? tag('Payment did not arrive', 'neutral')
    : tag(b.cancelled?.kind === 'no_show' ? 'No-show' : 'Cancelled', 'danger');
  const title = b.status === 'confirmed' ? (b.checkIn <= today ? `${guest} arrives today` : `${guest} arrives ${dayWords(b.checkIn, today)}`)
    : b.status === 'checked_in' ? `${guest} is staying${roomLabels.length ? ' in room ' + roomLabels.join(', ') : ''}`
    : b.status === 'checked_out' ? (stage === 5 ? `${guest} has left. The room is ready again` : `${guest} has left${roomLabels.length ? '. Room ' + roomLabels.join(', ') + (stage === 4 ? ' is cleaned: check it' : ' needs cleaning') : ''}`)
    : b.status === 'awaiting_payment' ? `Waiting for ${guest}'s online payment` : b.status === 'expired' ? 'The online payment did not arrive in time' : `Booking ${b.cancelled?.kind === 'no_show' ? 'marked as a no-show' : 'cancelled'}`;
  const main: string[] = [];
  if (b.rolling) {
    const at = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
    main.push(card('24-hour stay', `<p class="acc-lead" data-rolling-window>From ${e(at(b.rolling.startAt))} to ${e(at(b.rolling.endAt))} (India time). The room is held for ${e(String(b.rolling.turnaroundMinutes))} more minutes for cleaning, then it can be given to the next guest.</p>`));
  }
  // 1. Check in: ID recorded (or seen, where ID capture is not switched on) and a ready room chosen; the button unlocks when both are done.
  if (b.status === 'confirmed') {
    if (!d.can.checkIn) main.push(card(b.checkIn > today ? 'Check in opens on the day of arrival' : 'Check in', `<p class="acc-lead">${b.checkIn > today ? `${e(guest)} arrives on ${e(longDay(b.checkIn))}. Nothing to do until then.` : 'The front desk checks the guest in.'}</p>`));
    else {
      const idDone = !!gid?.record && gid.record.status === 'held';
      const idStep = idDone ? `<div class="acc-check" data-done="true" data-id-done><span aria-hidden="true">✓</span><div><b>1. Guest's ID checked</b><small>${e(gid!.record!.masked)} · kept until ${e(shortDay(gid!.record!.retainUntil))}</small></div></div>`
        : gid?.can.capture && gid.policy ? `<div class="acc-check" data-done="false"><span aria-hidden="true">1</span><div><b>1. Record the guest's ID</b>` +
          post('/v1/accommodation/guest-id', 'guest-id-capture', hidden('booking', b.id) + (gid.policy.fixture ? '<p class="acc-note">Test setup: only test ID numbers starting with SYN are accepted.</p>' : '') + `<div class="acc-row">` +
            choose('docType', 'ID card', gid.policy.docTypes.map(x => [x, x.replace(/^synthetic-/, 'Test ').replaceAll('-', ' ')])) + field('number', 'ID number', 'required maxlength="24" spellcheck="false" placeholder="As printed on the card"') + '</div>' +
            `<label class="acc-tick"><input type="checkbox" name="purposeAcknowledged" value="yes" required> I told the guest why we keep it and that it is kept until ${gid.policy.retentionDays} days after check-out.</label>`, 'Save ID') + '</div></div>'
        : `<div class="acc-check" data-done="false"><span aria-hidden="true">1</span><div><b>1. Check the guest's ID card</b><small>Keeping ID numbers is not switched on for this temple yet. Look at the card and match the name.</small>` +
          `<label class="acc-tick"><input type="checkbox" data-id-seen> I have seen the guest's ID card and the name matches</label></div></div>`;
      const ready = hk?.readyRooms ?? [];
      const roomStep = hk && hk.registered ? `<div class="acc-check" data-done="false" data-room-step><span aria-hidden="true">2</span><div><b>2. Give ${b.rooms === 1 ? 'a room' : b.rooms + ' rooms'}</b>` +
        (ready.length ? `<small>Only rooms that are clean and ready are shown. Choose ${b.rooms}.</small><div class="acc-pick" data-room-pick="${b.rooms}">${ready.map(r =>
          `<label class="acc-choice acc-choice-small"><input type="checkbox" value="${e(r.label)}"> Room ${e(r.label)}</label>`).join('')}</div>`
          : `<small class="acc-warn" data-no-ready-room>No ${e(b.roomTypeName.toLowerCase())} is clean and ready right now. Open the front desk to see which rooms are being cleaned.</small>`) + '</div></div>'
        : `<div class="acc-check" data-done="true"><span aria-hidden="true">2</span><div><b>2. Room numbers (optional)</b><small>Room numbers are not set up for this kind of room. You can write the room you give.</small></div></div>`;
      const checkin = post('/v1/accommodation/bookings/check-in', 'booking-checkin', hidden('booking', b.id) +
        (hk && hk.registered ? hidden('roomLabels', '') : field('roomLabels', 'Room numbers you give (optional)', 'maxlength="80" placeholder="e.g. 12"')) +
        `<p class="acc-gate" data-checkin-why aria-live="polite"></p>`, 'Check in', { attr: `data-checkin-gate data-needs-id="${idDone ? 'done' : gid?.can.capture && gid.policy ? 'record' : 'seen'}" data-rooms="${hk && hk.registered ? b.rooms : 0}"`, cls: 'acc-checkin' });
      main.push(card('Check in', idStep + roomStep + checkin, 'data-stay-step="checkin"', 'Do these two things. Check in unlocks when both are done.'));
    }
  }
  // 2. During the stay: cleaning the guest asked for, a repair, each sent to a named person; then check out.
  if (b.status === 'checked_in') {
    const stay = tasks.filter(t => t.stay);
    if (hk?.can.dispatch) {
      const roomField = hk.rooms.length > 1 ? choose('room', 'Room', hk.rooms.map(r => [r.id, 'Room ' + r.label])) : hk.rooms.length ? hidden('room', hk.rooms[0].id) : '';
      const openKind = (k: string) => stay.some(t => t.kind === k && !['resolved', 'cancelled'].includes(t.status)) && hk.rooms.length === 1;
      const clean = hk.rooms.length ? (openKind('service') ? '<p class="acc-lead">A cleaner is already on the way (below).</p>' : hk.workers.length
        ? post('/v1/accommodation/stay/requests', 'stay-cleaning', hidden('booking', b.id) + hidden('kind', 'cleaning') + hidden('requestKey', key('stay')) + roomField +
          choose('to', 'Send', workerList(hk.workers)) + field('note', 'Anything to tell them (optional)', 'maxlength="200"'), 'Send cleaner')
        : '<p class="acc-warn">Nobody on the housekeeping crew yet. Ask the administrator to add housekeeping staff.</p>') : '<p class="acc-lead">No room numbers were given at check-in, so nobody can be sent to a room.</p>';
      const repair = hk.rooms.length ? (openKind('maintenance') ? '<p class="acc-lead">A repair is already on the way (below).</p>' : hk.repairers.length
        ? post('/v1/accommodation/stay/requests', 'stay-repair', hidden('booking', b.id) + hidden('kind', 'repair') + hidden('requestKey', key('stay')) + roomField +
          field('note', 'What is wrong', 'required minlength="5" maxlength="200" placeholder="e.g. Bathroom tap leaking"') + choose('to', 'Send', workerList(hk.repairers)), 'Send for repair', { secondary: true })
        : '<p class="acc-warn">Nobody on the maintenance or housekeeping crew yet.</p>') : '';
      main.push(card('During the stay', `<div class="acc-two"><div class="acc-sub" data-stay-send="cleaning"><h3>Guest asked for cleaning</h3>${clean}</div><div class="acc-sub" data-stay-send="repair"><h3>Something needs repair</h3>${repair}</div></div>` +
        stayRequests(stay, hk, crew), 'data-stay-step="during"'));
    } else if (stay.length) main.push(card('During the stay', stayRequests(stay, hk, crew)));
    if (d.can.checkOut) {
      const leavingToday = b.checkOut <= today;
      main.push(card('Check out', `<p class="acc-lead">${leavingToday ? 'Leaves today.' : `Leaves ${e(/\d/.test(dayWords(b.checkOut, today)) ? dayWords(b.checkOut, today) : dayWords(b.checkOut, today) + ', ' + shortDay(b.checkOut))}.`} Press when the guest hands back the key. ${roomLabels.length ? 'Room ' + e(roomLabels.join(', ')) + ' then goes to cleaning.' : ''}</p>` +
        post('/v1/accommodation/bookings/check-out', 'booking-checkout', hidden('booking', b.id) + `<p class="consequence">${leavingToday ? 'The room goes to cleaning.' : 'Leaving early: the unused nights are freed for other guests; nothing is refunded (temple rule).'}</p>`,
          leavingToday ? 'Check out' : 'Check out now (leaving early)', { secondary: !leavingToday }), 'data-stay-step="checkout"'));
    }
  }
  // 3. After check-out: send the room to cleaning, see who is cleaning it, check it and put it back for the next guest.
  if (b.status === 'checked_out' && hk) {
    const turn = (roomId: string) => tasks.filter(t => t.kind === 'turnover' && t.roomId === roomId && t.bookingId === b.id).sort((x, y) => y.createdAt.localeCompare(x.createdAt))[0];
    const blocks = hk.rooms.map(r => {
      const t = turn(r.id);
      const repairs = tasks.filter(x => x.roomId === r.id && x.kind === 'maintenance' && !['resolved', 'cancelled'].includes(x.status));
      const done = (label: string, text: string) => `<div class="acc-check" data-done="true"><span aria-hidden="true">✓</span><div><b>${e(label)}</b><small>${e(text)}</small></div></div>`;
      const now = (label: string, body: string) => `<div class="acc-check acc-check-now" data-done="false"><span aria-hidden="true">●</span><div><b>${e(label)}</b>${body}</div></div>`;
      const steps: string[] = [];
      if (r.status === 'ready') steps.push(done(`Room ${r.label} is back for the next guest`, 'It shows as Ready on the front desk.'));
      else if (!t) steps.push(now(`Room ${r.label}`, `<small>${e(roomWord(r, tasks, crew).label)}</small>`));
      else {
        if (t.status === 'open' || (t.status === 'assigned' && !t.assignedTo)) steps.push(now(`Send room ${r.label} to cleaning`, hk.can.dispatch && hk.workers.length
          ? post('/v1/housekeeping/tasks/assign', 'task-send', hidden('task', t.id) + choose('to', 'Who cleans it', workerList(hk.workers)), 'Send to cleaning') : `<small>Waiting for someone to take it.</small>`));
        else steps.push(done('Sent to cleaning', `${person(crew, t.assignedTo) || 'A housekeeper'}${t.history.find(h => h.action === 'assigned') ? ', at ' + time(t.history.find(h => h.action === 'assigned')!.at) : ''}`));
        if (t.status === 'assigned' && t.assignedTo) steps.push(now(`${person(crew, t.assignedTo)} has not started yet`, hk.can.dispatch && hk.workers.length ? '<details class="acc-inline"><summary>Send someone else</summary>' +
          post('/v1/housekeeping/tasks/assign', 'task-send', hidden('task', t.id) + choose('to', 'Who cleans it', workerList(hk.workers.filter(w => w !== t.assignedTo))), 'Send', { secondary: true }) + '</details>' : ''));
        if (t.status === 'in_progress') steps.push(now(`${person(crew, t.assignedTo)} is cleaning room ${r.label}`, '<small>You can check it when they press Done.</small>'));
        if (['cleaned', 'passed'].includes(t.status)) steps.push(done('Cleaned', `${person(crew, t.cleanedBy)}${t.note ? ': “' + t.note + '”' : ''}`));
        if (t.status === 'cleaned') steps.push(now('Look at the room, then put it back for the next guest', t.cleanedBy === hk.personId ? '<small>You cleaned this room, so someone else checks it.</small>'
          : hk.can.inspect ? post('/v1/housekeeping/tasks/check-and-release', 'task-check-release', hidden('task', t.id) + hidden('result', 'pass') + field('note', 'What you saw', 'required minlength="3" maxlength="200" value="Clean and ready"'), 'Room is clean: put it back') +
            `<details class="acc-inline"><summary>Not clean: send it back to ${e(person(crew, t.cleanedBy) || 'the cleaner')}</summary>` + post('/v1/housekeeping/tasks/inspect', 'task-fail', hidden('task', t.id) + hidden('result', 'fail') +
              field('note', 'What must be redone', 'required minlength="3" maxlength="200"'), 'Send back to clean again', { secondary: true }) + '</details>' + '<small>The person who cleaned the room cannot check it.</small>' : '<small>The supervisor checks it next.</small>'));
        if (t.status === 'passed' && r.status === 'inspection') steps.push(now('Checked. Put the room back for the next guest', hk.can.release && !repairs.length
          ? post('/v1/housekeeping/rooms/release', 'room-release', hidden('room', r.id), 'Put it back') : `<small>${repairs.length ? 'A repair is still open on this room.' : 'The supervisor puts it back.'}</small>`));
      }
      for (const x of repairs) steps.push(now(`Repair: ${x.note ?? ''}`, `<small>${e(taskWords(x, crew).label)}. The room stays off sale until the repair is done.</small>` + (hk.can.dispatch && x.stay && ['assigned', 'in_progress'].includes(x.status)
        ? post('/v1/accommodation/stay/done', 'stay-done', hidden('task', x.id), 'Repair is done', { secondary: true }) : '')));
      return `<div class="acc-flow" data-room-flow="${e(r.label)}">${steps.join('')}</div>`;
    });
    main.push(card(hk.rooms.length > 1 ? 'The rooms: clean, check, put back' : `Room ${hk.rooms[0]?.label ?? ''}: clean it, check it, put it back`,
      blocks.join('') || '<p class="acc-lead">No room numbers were recorded for this stay, so there is nothing to track here.</p>', 'data-stay-step="after"'));
  }
  if (b.status === 'awaiting_payment') main.push(card('Waiting for the online payment', '<p class="acc-lead">The rooms are held until the payment window ends. The payment details are on the right.</p>'));
  if (b.status === 'cancelled') main.push(card(b.cancelled?.kind === 'no_show' ? 'Marked as a no-show' : 'Cancelled', `<p class="acc-lead">${b.cancelled?.refundDueMinor ? `${rupees(b.cancelled.refundDueMinor)} is due back to the guest. It goes through the temple's refund approval before it is paid.` : 'Nothing is due back to the guest.'}</p>`));
  // The stay at a glance, with less used actions (ID reveal, payment, slip, cancel, history) folded away.
  const cancel = d.can.cancel ? `<details class="acc-inline"><summary>Cancel or no-show</summary>` + post('/v1/accommodation/bookings/cancel', 'booking-cancel', hidden('booking', b.id) +
    `<p class="consequence" data-refund-preview="${d.refund.refundMinor}">${b.payment ? `${e(d.refund.rule)}. ${d.refund.refundMinor ? rupees(d.refund.refundMinor) + ' becomes refundable' : 'Nothing is refundable'} (${d.refund.percent}% of ${rupees(b.amountMinor)}, policy version ${d.refund.policyVersion || 'built-in'}).` : e(d.refund.rule) + '. Nothing was paid.'}</p>` +
    field('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Cancel booking', { secondary: true }) + '</details>' : '';
  // Phase 5: later check-out, another kind of room at the same price, another ready room during the stay, and the temple's own cancellation or interruption.
  const moveRooms = (hk?.readyRooms ?? []);
  const nextDay = (day: string) => new Date(Date.parse(day + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10);
  const changes = [
    d.can.reschedule ? `<details class="acc-inline" data-stay-change="reschedule"><summary>Change the dates</summary>` + post('/v1/accommodation/bookings/reschedule', 'booking-reschedule', hidden('booking', b.id) +
      `<p class="consequence">The same rooms on other dates, at the same total. If the new dates cost differently, cancel and book again.</p>` + field('checkIn', 'New check in', `type="date" required min="${d.today}"`) + field('checkOut', 'New check out', `type="date" required min="${d.today}"`) +
      field('reason', 'Why', 'required minlength="5" maxlength="250"'), 'Change the dates', { secondary: true }) + '</details>' : '',
    d.can.extend ? `<details class="acc-inline" data-stay-change="extend"><summary>Stay longer</summary>` + post('/v1/accommodation/bookings/extend', 'booking-extend', hidden('booking', b.id) +
      `<p class="consequence">The new check-out date must have the rooms free for every added night and an approved price. The added amount is paid now${b.payment || b.amountMinor ? '' : ' (nothing to pay for a free stay)'}.</p>` +
      field('checkOut', 'New check-out date', `type="date" required min="${nextDay(b.checkOut)}" value="${nextDay(b.checkOut)}"`) + (b.charge === 'paid' ? choose('payment.mode', 'Paid by', [['cash', 'Cash'], ['upi', 'UPI'], ['card', 'Card']]) + field('payment.reference', 'UPI or card reference (not for cash)', 'maxlength="40"') : ''), 'Stay longer', { secondary: true }) + '</details>' : '',
    d.can.move ? `<details class="acc-inline" data-stay-change="move"><summary>Move to another kind of room</summary>` + post('/v1/accommodation/bookings/move', 'booking-move', hidden('booking', b.id) +
      `<p class="consequence">Only kinds of room at the same total price are listed. For a different price, cancel and book again.</p>` + choose('roomType', 'Move to', d.moveTargets.map(t => [t.id, `${t.name} · ${t.facility}`])) + field('reason', 'Why', 'required minlength="5" maxlength="250"'), 'Move', { secondary: true }) + '</details>' : '',
    d.can.reassign && moveRooms.length ? `<details class="acc-inline" data-stay-change="reassign"><summary>Give another room</summary>` + post('/v1/accommodation/bookings/reassign-room', 'booking-reassign', hidden('booking', b.id) +
      `<p class="consequence">The room the guest leaves goes to cleaning.</p>` + choose('from', 'Guest leaves room', roomLabels.map(l => [l, l])) + choose('to', 'Guest moves to room', moveRooms.map(r => [r.label, r.label])) + field('reason', 'Why', 'required minlength="5" maxlength="250"'), 'Move the guest', { secondary: true }) + '</details>' : '',
    d.can.templeCancel ? `<details class="acc-inline" data-stay-change="temple-cancel"><summary>The temple cancels this booking</summary>` + post('/v1/accommodation/bookings/temple-cancel', 'booking-temple-cancel', hidden('booking', b.id) +
      `<p class="consequence">The temple cancelled before arrival: ${b.payment ? rupees(b.amountMinor) + ' is refunded in full' : 'nothing was paid'}. The rooms are released.</p>` + field('reason', 'Reason (for example closure or repair)', 'required minlength="5" maxlength="250"'), 'Cancel for the temple', { secondary: true }) + '</details>' : '',
    d.can.interrupt ? `<details class="acc-inline" data-stay-change="interrupt"><summary>The temple ends this stay today</summary>` + post('/v1/accommodation/bookings/interrupt', 'booking-interrupt', hidden('booking', b.id) +
      `<p class="consequence">The guest leaves today. The nights not used are refunded and the rooms go to cleaning.</p>` + field('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'End the stay', { secondary: true }) + '</details>' : '',
  ].join('');
  const aside = `<aside class="acc-card acc-facts" data-booking-number="${e(b.number)}" data-booking-status="${e(b.status)}"><h2>Stay details</h2><dl>` +
    `<dt>Guest</dt><dd><b>${e(guest)}</b>${d.guestDetails && b.guest.phone ? ' · ' + e(b.guest.phone) : ''}</dd>` +
    `<dt>Room</dt><dd>${e(b.roomTypeName)} · ${e(b.facilityName)}${roomLabels.length ? ' · <b>' + e(roomLabels.join(', ')) + '</b>' : ''}</dd>` +
    `<dt>Dates</dt><dd>${e(shortDay(b.checkIn))} to ${e(shortDay(b.checkOut))} · ${plural(b.nights.length, 'night')} · ${plural(b.guests, 'person', 'people')}${b.rooms > 1 ? ' · ' + b.rooms + ' rooms' : ''}</dd>` +
    `<dt>Amount</dt><dd><b>${money(b.amountMinor)}</b>${b.payment ? ' · ' + e(b.payment.mode === 'online' ? 'online' : b.payment.mode) + (b.payment.reference ? ' ref ' + e(b.payment.reference) : '') : ''}</dd>` +
    `<dt>Booked</dt><dd>${e(nameOf(crew.people, b.bookedBy))}, ${e(shortDay(b.bookedAt.slice(0, 10)))} ${e(time(b.bookedAt))}</dd>` +
    (b.verifyRef ? `<dt>Check</dt><dd><a data-verify-link href="/verify/stay/${e(b.verifyRef)}">Public check of this booking</a></dd>` : '') + (gid?.record ? `<dt>ID</dt><dd data-guest-id="${e(gid.record.status)}">${e(gid.record.masked)}</dd>` : '') + '</dl>' +
    depositBlock(b, d) + receiptsBlock(b) + changes + cancel + (extras ? `<details class="acc-inline"><summary>ID, payment and printed slip</summary>${extras}</details>` : '') + historyBlock(b.history, crew) + '</aside>';
  return accPage({ id: 'page-title', title, subtitle: `Booking ${b.number} · ${templeName}`, status, close: frontDeskUrl, back: frontDeskUrl, backLabel: 'Front desk',
    body: stepper(stage) + `<div class="acc-split"><div class="acc-main">${main.join('')}</div>${aside}</div>` });
}
function stayRequests(stay: HousekeepingTask[], hk: StayWork | null, crew: Crew) {
  if (!stay.length) return '';
  return `<h3 class="acc-h3">Sent for this stay</h3><ul class="acc-requests" data-stay-requests>${stay.slice().reverse().map(t => {
    const w = taskWords(t, crew);
    const what = t.kind === 'service' ? 'Cleaning' : 'Repair: ' + (t.note ?? '');
    const sent = t.history[0];
    const finished = ['resolved', 'cancelled'].includes(t.status) ? t.history.at(-1) : undefined;
    const phone = Object.values(crew.people).flat().find(p => p.login === t.assignedTo)?.phone;
    return `<li data-stay-request="${e(t.kind)}:${e(t.status)}"><div><b>${e(what)}</b><small>Room ${e(t.roomLabel)} · sent to ${e(person(crew, t.assignedTo) || 'nobody')} at ${e(time(sent?.at))}${finished ? ' · ' + (t.status === 'cancelled' ? 'closed' : 'done') + ' at ' + e(time(finished.at)) : ''}</small></div>` +
      (phone && !finished ? `<a class="acc-call" href="tel:${e(phone.startsWith('+') ? phone : '+91' + phone.replace(/\D/g, ''))}">Call ${e(person(crew, t.assignedTo).split(' ')[0])}</a>` : '') + tag(w.label, w.tone) +
      (hk?.can.dispatch && ['assigned', 'in_progress'].includes(t.status) ? post('/v1/accommodation/stay/done', 'stay-done', hidden('task', t.id), 'Mark done', { secondary: true, cls: 'acc-inline-form' }) : '') + '</li>';
  }).join('')}</ul>`;
}
// Points a task drawer at the booking page when the work belongs to a stay.

// ---------------- Governance: online rooms, cancellation policy, complimentary stays (Phase 5) ----------------
type GovView = Awaited<ReturnType<import('./stay-governance.ts').StayGovernance['view']>>;
type GovChange = GovView['changes'][number];
export const governanceUrl = '/temple/accommodation/governance';
export const closuresUrl = '/temple/accommodation/closures';
const changeState = (c: GovChange) => c.status === 'proposed' ? tag('Waiting for the Executive Officer', 'wait') : c.status === 'eo_approved' ? tag('Waiting for the District Commissioner', 'wait')
  : c.status === 'approved' ? tag('Approved', 'ok') : c.status === 'rejected' ? tag('Turned down', 'danger') : c.status === 'used' ? tag('Used for a booking', 'info') : tag(c.status === 'withdrawn' ? 'Withdrawn' : 'Replaced', 'neutral');
const ruleWords = (r: GovView['policy']['rules']) => [`Before the arrival day: ${r.beforeArrivalDay === 'full' ? 'full refund' : 'no refund'}`, `On the arrival day: ${r.arrivalDay === 'full' ? 'full refund' : 'no refund'}`,
  `No-show: ${r.noShow === 'full' ? 'full refund' : 'no refund'}`, 'Temple cancels before check-in: full refund', 'Temple ends a stay early: unused nights refunded',
  r.ladderEnabled ? 'Refund ladder: ' + r.ladder.map(l => `${l.minDaysBefore}+ days before ${l.refundPercent}%`).join(', ') : 'No refund ladder'];
const decideForms = (c: GovChange, returnTo?: string) => ['approve', 'reject'].map(d => post('/v1/accommodation/governance/decide', `stay-change-${d}`, hidden('change', c.id) + hidden('decision', d) + (returnTo ? hidden('returnTo', returnTo) : '') +
  (c.kind === 'meal_tariff' && d === 'approve' ? field('reference', c.status === 'eo_approved' ? 'Approval or departmental order reference' : 'Approval reference (optional)', c.status === 'eo_approved' ? 'required minlength="3" maxlength="60"' : 'minlength="3" maxlength="60"') : '') +
  field('reason', d === 'approve' ? 'Why you approve' : 'Why you turn it down', 'required minlength="5" maxlength="250"'), d === 'approve' ? 'Approve' : 'Turn down', { secondary: d === 'reject' })).join('');
const changeLine = (c: GovChange, crew: Crew, name: string) => {
  const p = c.payload as Record<string, unknown>;
  const what = c.kind === 'online' ? `${p.enable ? (p.resume ? 'Open again for online booking' : 'Open for online booking') : 'Stop online booking'}: ${name}`
    : c.kind === 'online_meal' ? `${p.enable ? (p.resume ? 'Sell again online' : 'Sell online') : 'Stop selling online'}: ${name}`
    : c.kind === 'online_deity' ? `${p.enable ? (p.resume ? 'Offer the deity at home online again' : 'Offer the deity at home online') : 'Stop offering the deity at home online'}: ${name}`
    : c.kind === 'meal_tariff' ? `New price for ${p.offeringName}: ${rupees(Number(p.amountMinor))} from ${c.effectiveFrom} (reference ${p.reference})`
    : c.kind === 'tariff_route' ? (p.route === 'eo_then_dc' ? 'Approve prasada prices in three steps: administrator, Executive Officer, District Commissioner' : 'Approve prasada prices at the Executive Officer')
    : c.kind === 'cancel_policy' ? `New cancellation rules from ${c.effectiveFrom}` : c.kind === 'comp_limits' ? `Limits for free stays: ${p.maxNights} nights, ${rupees(Number(p.maxValueMinor))}`
    : c.kind === 'channel_limits' ? `Front desk limits: ${p.maxNights} nights and ${p.maxRooms} rooms in one booking`
    : c.kind === 'deposits' ? (p.enabled ? `Take guest deposits of ${rupees(Number(p.amountMinor))} a room` : 'Stop taking guest deposits')
    : c.kind === 'closure' ? `Close ${p.facilityName}${p.whole ? '' : ' (' + (p.roomTypeNames as string[]).join(', ') + ')'} from ${p.from} to ${p.to}`
    : `${p.concessionKind === 'concession' ? 'Concession' : 'Free'} stay for ${p.guestName}: ${name}, ${p.checkIn} to ${p.checkOut}`;
  return `<li data-stay-change="${e(c.kind)}" data-status="${e(c.status)}"><b>${e(what)}</b> ${changeState(c)}<br><small>Asked by ${e(person(crew, c.proposedBy))}: ${e(c.reason)}` +
    (c.rejected ? ` · Turned down by ${e(person(crew, c.rejected.by))}: "${e(c.rejected.reason)}". Fix what was asked and ask again.` : '') + '</small></li>';
};
export function dcStayCards(changes: { id: string; kind: string; status: string; payload: Record<string, unknown>; reason: string; proposedBy: string; effectiveFrom?: string; templeName: string; subjectName: string }[], crew: Crew) {
  if (!changes.length) return '';
  const foodKinds = ['online_meal', 'meal_tariff', 'tariff_route']; const title = changes.every(c => foodKinds.includes(c.kind)) ? 'Food and prasada changes waiting for you' : changes.some(c => foodKinds.includes(c.kind)) ? 'Accommodation and food changes waiting for you' : 'Accommodation changes waiting for you';
  return card(title, `<ul class="acc-list" data-dc-stay-changes>` + changes.map(c => `<li><b>${e(c.templeName)}</b>: ${e(changeLine(c as unknown as GovChange, crew, c.subjectName).replace(/<[^>]+>/g, ''))}` +
    decideForms(c as unknown as GovChange, 'ministry') + '</li>').join('') + '</ul>');
}
export function governancePage(v: GovView, crew: Crew, templeName: string) {
  const rt = (id: string) => v.roomTypes.find(r => r.id === id)?.name ?? '';
  const online = v.roomTypes.map(t => {
    const st = t.online.enabled ? (t.online.suspended ? 'Paused by the Executive Officer' : 'Open online') : 'Counter only';
    const forms = !t.online.enabled || t.online.suspended
      ? (v.can.propose ? post('/v1/accommodation/governance/propose', 'stay-online-open', hidden('kind', 'online') + hidden('roomType', t.id) + hidden('enable', 'true') + hidden('requestKey', key('stay')) +
        field('reason', t.online.suspended ? 'Why open it again' : 'Why open it online', 'required minlength="5" maxlength="250"'), t.online.suspended ? 'Ask to open again' : 'Ask to open online', { secondary: true }) : '')
      : (v.can.eo ? post('/v1/accommodation/governance/suspend-online', 'stay-online-suspend', hidden('roomType', t.id) + field('reason', 'Why pause it now', 'required minlength="5" maxlength="250"'), 'Pause at once', { secondary: true }) : '') +
        (v.can.propose ? post('/v1/accommodation/governance/propose', 'stay-online-close', hidden('kind', 'online') + hidden('roomType', t.id) + hidden('enable', 'false') + hidden('requestKey', key('stay')) +
        field('reason', 'Why stop online booking', 'required minlength="5" maxlength="250"'), 'Ask to stop online', { secondary: true }) : '');
    return `<li data-online-kind="${e(t.id)}"><b>${e(t.name)}</b> · ${e(t.facility)} ${tag(st, t.online.enabled && !t.online.suspended ? 'ok' : 'neutral')}${forms}</li>`; }).join('');
  const pending = v.changes.filter(c => c.status === 'proposed' || c.status === 'eo_approved');
  const mine = (c: GovChange) => c.proposedBy === v.personId;
  const waiting = pending.map(c => `${changeLine(c, crew, rt(c.kind === 'online' ? c.subject : String((c.payload as { roomType?: string }).roomType ?? '')))}` +
    ((c.status === 'proposed' && v.can.eo && !mine(c)) || (c.status === 'eo_approved' && v.can.dc && !mine(c)) ? decideForms(c) : '') +
    (mine(c) ? post('/v1/accommodation/governance/withdraw', 'stay-change-withdraw', hidden('change', c.id), 'Withdraw this ask', { secondary: true }) : '')).join('');
  const history = v.changes.filter(c => !pending.includes(c)).slice(0, 20).map(c => changeLine(c, crew, rt(c.kind === 'online' ? c.subject : String((c.payload as { roomType?: string }).roomType ?? '')))).join('');
  const r = v.policy.rules;
  const choice = (name: string, label: string, cur: string) => choose(name, label, [['full', 'Full refund'], ['none', 'No refund']], cur);
  const policy = card('Cancellation rules', `<p data-policy-version="${v.policy.version}">In force now: ${v.policy.version ? 'version ' + v.policy.version : 'the starting rules (nothing approved yet)'}. A booking keeps the rules it was made under.</p><ul class="acc-list">${ruleWords(r).map(x => `<li>${e(x)}</li>`).join('')}</ul>` +
    (v.can.propose ? `<details class="acc-inline" data-propose-policy><summary>Ask for new rules</summary>` + post('/v1/accommodation/governance/propose', 'stay-policy', hidden('kind', 'cancel_policy') + hidden('requestKey', key('stay')) +
      choice('rules.beforeArrivalDay', 'Cancelled before the arrival day', r.beforeArrivalDay) + choice('rules.arrivalDay', 'Cancelled on the arrival day', r.arrivalDay) + choice('rules.noShow', 'Guest does not come', r.noShow) +
      choose('rules.earlyDeparture', 'Guest leaves early', [['none', 'No refund'], ['unused', 'Unused nights refunded']], r.earlyDeparture) + hidden('rules.templeBeforeCheckIn', 'full') + hidden('rules.templeInterrupt', 'unused') + hidden('rules.ladderEnabled', 'false') +
      field('effectiveFrom', 'Starts on', `type="date" required min="${v.today}"`) + field('reason', 'Why', 'required minlength="5" maxlength="250"'), 'Ask for approval', { secondary: true }) + '</details>' : ''));
  const comp = card('Free and concession stays', `<p data-comp-limits>The Executive Officer can approve a free stay up to ${v.limits.maxNights} nights and ${rupees(v.limits.maxValueMinor)}. Above this, or for the Executive Officer's own ask, the District Commissioner decides.</p>` +
    (v.can.propose ? `<details class="acc-inline" data-propose-limits><summary>Ask to change these limits</summary>` + post('/v1/accommodation/governance/propose', 'stay-limits', hidden('kind', 'comp_limits') + hidden('requestKey', key('stay')) +
      field('maxNights', 'Most nights', `type="number" min="1" max="30" required value="${v.limits.maxNights}"`) + field('maxValueRupees', 'Most value (rupees)', `type="number" min="0" required value="${v.limits.maxValueMinor / 100}"`) +
      field('reason', 'Why', 'required minlength="5" maxlength="250"'), 'Ask for approval', { secondary: true }) + '</details>' : '') +
    (v.can.propose && v.roomTypes.length ? `<details class="acc-inline" data-propose-comp><summary>Ask for a free or concession stay</summary>` + post('/v1/accommodation/governance/propose', 'stay-complimentary', hidden('kind', 'complimentary') + hidden('requestKey', key('stay')) +
      choose('roomType', 'Kind of room', v.roomTypes.map(t => [t.id, `${t.name} · ${t.facility}`])) + field('checkIn', 'Check in', `type="date" required min="${v.today}"`) + field('checkOut', 'Check out', `type="date" required min="${v.today}"`) +
      field('rooms', 'Rooms', 'type="number" min="1" max="4" value="1" required') + field('guests', 'Guests', 'type="number" min="1" required') + field('guestName', 'Guest name', 'required maxlength="80"') + field('guestPhone', 'Guest phone', 'required') +
      choose('concessionKind', 'Kind', [['free', 'Free'], ['concession', 'Concession']]) + field('concessionPercent', 'Concession percent (if concession)', 'type="number" min="1" max="99"') +
      field('beneficiary', 'Who benefits and why', 'required minlength="3" maxlength="120"') + field('reason', 'Why', 'required minlength="5" maxlength="250"'), 'Ask for approval', { secondary: true }) + '</details>' : ''));
  const limitsCard = card('How long and how many', `<p data-channel-limits>At the front desk one booking can be up to ${v.channelLimits.counter.maxNights} nights and ${v.channelLimits.counter.maxRooms} rooms, up to ${v.channelLimits.counter.advanceDays} days ahead. Devotees booking online have their own, smaller limits, shown to them on the booking page: they are set in the department's devotee services settings, not here, so that a crowd cannot book out the house online.</p>` +
    (v.can.propose ? `<details class="acc-inline" data-propose-channel><summary>Ask to change the front desk limits</summary>` + post('/v1/accommodation/governance/propose', 'stay-channel', hidden('kind', 'channel_limits') + hidden('requestKey', key('stay')) +
      field('maxNights', 'Most nights in one booking', `type="number" min="1" max="30" required value="${v.channelLimits.counter.maxNights}"`) + field('maxRooms', 'Most rooms in one booking', `type="number" min="1" max="20" required value="${v.channelLimits.counter.maxRooms}"`) +
      field('reason', 'Why', 'required minlength="5" maxlength="250"'), 'Ask for approval', { secondary: true }) + '</details>' : ''));
  const depositCard = card('Guest deposits', `<p data-deposit-setting>${v.deposit.enabled ? `On: ${rupees(v.deposit.amountMinor)} a room, held apart from the income. The front desk takes it at the booking page.` : 'Off. Guests pay only for the stay.'}</p>` +
    (v.can.propose ? `<details class="acc-inline" data-propose-deposits><summary>${v.deposit.enabled ? 'Ask to change or switch off deposits' : 'Ask to take deposits'}</summary>` + post('/v1/accommodation/governance/propose', 'stay-deposits', hidden('kind', 'deposits') + hidden('requestKey', key('stay')) +
      choose('enabled', 'Deposits', [['true', 'On'], ['false', 'Off']]) + field('amountRupees', 'Amount per room (₹)', `type="number" min="1" value="${v.deposit.amountMinor / 100 || ''}"`) + field('reason', 'Why', 'required minlength="5" maxlength="250"'), 'Ask for approval', { secondary: true }) + '</details>' : ''));
  const approvedComps = v.changes.filter(c => c.kind === 'complimentary' && c.status === 'approved');
  const compBook = approvedComps.length ? card('Approved free and concession stays, ready to book', `<ul class="acc-list" data-approved-comps>${approvedComps.map(c => { const q = c.payload as Record<string, unknown>;
    return `<li><b>${e(String(q.guestName ?? ''))}</b> · ${e(rt(String(q.roomType ?? '')))} · ${e(String(q.checkIn))} to ${e(String(q.checkOut))} · ${e(String(q.concessionKind ?? 'free'))}` +
      post('/v1/accommodation/bookings', 'booking-complimentary', hidden('requestKey', key('acm')) + hidden('complimentary', c.id) + hidden('roomType', String(q.roomType)) + hidden('checkIn', String(q.checkIn)) + hidden('checkOut', String(q.checkOut)) +
        hidden('rooms', String(q.rooms ?? 1)) + hidden('guests', String(q.guests)) + hidden('guest.name', String(q.guestName)) + hidden('guest.phone', String(q.guestPhone)), 'Book this stay', { secondary: true, leave: true }) + '</li>'; }).join('')}</ul>`) : '';
  return accPage({ id: 'page-title', title: 'Online rooms and rules', subtitle: templeName, close: frontDeskUrl, back: frontDeskUrl, backLabel: 'Front desk',
    body: compBook + card('Waiting for a decision', pending.length ? `<ul class="acc-list" data-stay-waiting>${waiting}</ul>` : '<p data-stay-none>Nothing is waiting.</p>') +
      card('Which rooms devotees can book online', v.roomTypes.length ? `<p>Every kind of room starts as counter only. Opening one online is asked by the administrator, approved by the Executive Officer, then the District Commissioner. The Executive Officer can pause it at once.</p><ul class="acc-list" data-online-list>${online}</ul>` : '<p>No kinds of room yet.</p>') +
      policy + comp + limitsCard + depositCard + (history ? card('Earlier decisions', `<ul class="acc-list">${history}</ul>`) : '') });
}

// ---------------- Closures: close a guest house, see every affected stay, resolve each one (Phase 5 round 2) ----------------
type ClosureView = Awaited<ReturnType<import('./accommodation.ts').Accommodation['closureView']>>;
export function closuresPage(v: GovView, closures: ClosureView[], crew: Crew, templeName: string) {
  const ask = v.can.propose && v.facilities.length ? card('Close a guest house', `<p>Use this when a building is unsafe or being repaired. Nothing is cancelled when you ask. The Executive Officer decides first; then every affected stay appears below and is dealt with one by one.</p>` +
    post('/v1/accommodation/governance/propose', 'stay-closure', hidden('kind', 'closure') + hidden('requestKey', key('stay')) + hidden('returnTo', closuresUrl) + choose('facility', 'Guest house', v.facilities.map(f => [f.id, f.name])) +
      field('from', 'Closed from', `type="date" required min="${v.today}"`) + field('to', 'Open again on', `type="date" required min="${v.today}"`) + field('reason', 'Why', 'required minlength="5" maxlength="250"'), 'Ask to close', { secondary: true })) : '';
  const rupee = (n: number) => rupees(n);
  const each = closures.map(cv => {
    const c = cv.change, closed = c.status === 'approved' && !c.reopened;
    const cases = cv.cases.map(k => `<li data-closure-case="${e(k.id)}" data-case-status="${e(k.status)}"><b>${e(k.number)}</b> · ${e(k.guest)} · ${e(k.roomType)} · ${e(k.checkIn)} to ${e(k.checkOut)} · ${e(k.status.replace('_', ' '))}` +
      (k.paidMinor ? ` · paid ${rupee(k.paidMinor)}` : '') + (k.notified ? ' ' + tag('Told', 'ok') : '') +
      (closed && v.can.propose ? (k.status === 'confirmed' && k.alternatives.length ? post('/v1/accommodation/closures/resolve', 'closure-reassign', hidden('change', c.id) + hidden('booking', k.id) + hidden('action', 'reassign') + hidden('returnTo', closuresUrl) +
        choose('roomType', 'Move to', k.alternatives.map(a => [a.id, `${a.name} · ${a.facility}${a.sameTotal ? '' : ' (price differs: ' + (a.priceMinor === null ? 'no rate' : rupee(a.priceMinor)) + ')'}`])) + field('reason', 'Note', 'required minlength="5" maxlength="200"'), 'Move this stay', { secondary: true }) : '') +
        (k.status === 'checked_in' ? post('/v1/accommodation/closures/resolve', 'closure-interrupt', hidden('change', c.id) + hidden('booking', k.id) + hidden('action', 'interrupt') + hidden('returnTo', closuresUrl) + field('reason', 'Note', 'required minlength="5" maxlength="200"'), `End the stay (refund ${rupee(k.refundIfCancelledMinor)})`, { secondary: true })
          : post('/v1/accommodation/closures/resolve', 'closure-cancel', hidden('change', c.id) + hidden('booking', k.id) + hidden('action', 'cancel') + hidden('returnTo', closuresUrl) + field('reason', 'Note', 'required minlength="5" maxlength="200"'), `Cancel and refund ${rupee(k.refundIfCancelledMinor)}`, { secondary: true })) : '') + '</li>').join('');
    return card(`${closed ? 'Closed' : c.status === 'approved' ? 'Reopened' : 'Waiting'}: ${e(String(c.facility))}, ${e(c.from)} to ${e(c.to)}`,
      `<p data-closure="${e(c.id)}" data-closure-status="${closed ? 'active' : c.reopened ? 'reopened' : c.status}">${e(c.reason)} ${changeState({ status: c.status } as GovChange)}</p>` +
      `<p data-closure-summary>${cv.summary.open} stay(s) still affected · refunds if all are cancelled ${rupee(cv.summary.refundMinor)} · ${cv.summary.notified} guest(s) told</p>` +
      (cv.cases.length ? `<ul class="acc-list" data-closure-cases>${cases}</ul>` : '<p data-closure-clear>No stay is affected now.</p>') +
      (closed && v.can.eo ? post('/v1/accommodation/closures/notify', 'closure-notify', hidden('change', c.id) + hidden('returnTo', closuresUrl), 'Tell affected guests (simulated SMS)', { secondary: true }) +
        post('/v1/accommodation/closures/reopen', 'closure-reopen', hidden('change', c.id) + hidden('returnTo', closuresUrl) + field('reason', 'Why open again', 'required minlength="5" maxlength="250"'), 'Open again', { secondary: true }) : '') +
      (c.status === 'proposed' || c.status === 'eo_approved' ? (c.status === 'proposed' && v.can.eo ? decideForms(v.changes.find(x => x.id === c.id)!, closuresUrl) : '') : ''));
  }).join('');
  return accPage({ id: 'page-title', title: 'Closures', subtitle: templeName, close: frontDeskUrl, back: frontDeskUrl, backLabel: 'Front desk', body: ask + (each || card('Closures', '<p data-no-closures>No guest house is closed or waiting to close.</p>')) });
}

// ---------------- Dashboards (Phase 5 round 2) ----------------
type Dash = Awaited<ReturnType<import('./reports.ts').Reports['stayDashboard']>>;
const dashExceptions = (list: Dash['temples'][number]['exceptions']) => list.length
  ? `<ul class="acc-list" data-dash-exceptions>${list.map(x => `<li data-exception="${e(x.kind)}">${x.link ? `<a href="${e(x.link)}">${e(x.text)}</a>` : e(x.text)}<br><small>${e(x.who)}: ${e(x.next)}</small></li>`).join('')}</ul>`
  : '<p data-dash-clear>Nothing needs attention.</p>';
export function dashboardPage(d: Dash, templeName: string) {
  const t = d.temples[0];
  const stat = (label: string, value: string, attr: string) => `<div class="acc-stat" ${attr}><b>${e(value)}</b><small>${e(label)}</small></div>`;
  return accPage({ id: 'page-title', title: 'Today at the guest houses', subtitle: templeName, close: frontDeskUrl, back: frontDeskUrl, backLabel: 'Front desk',
    body: card('Rooms', `<div class="acc-stats">${stat('Rooms tonight (booked or staying)', `${t.occupied} of ${t.units} (${t.occupancyPercent}%)`, 'data-dash="occupancy"')}${stat('Arriving today', String(t.arrivalsToday), 'data-dash="arrivals"')}${stat('Leaving today', String(t.departuresToday), 'data-dash="departures"')}${stat('Overdue departures', String(t.overdueDepartures), 'data-dash="overdue"')}</div>`) +
      card('Money', `<div class="acc-stats">${stat('Collected today', rupees(t.collectedTodayMinor), 'data-dash="today"')}${stat('Collected this month', rupees(t.collectedMonthMinor), 'data-dash="month"')}${stat('Waiting for payment', rupees(t.outstandingMinor), 'data-dash="outstanding"')}${stat('Owed back to guests this month', rupees(t.owedBackMinor), 'data-dash="owed"')}${stat('Free and concession stays this month', `${t.freeStaysMonth} (${rupees(t.freeValueMonthMinor)} given)`, 'data-dash="free"')}</div>`) +
      card('Needs attention', dashExceptions(t.exceptions)) });
}
export function dcStayDashboard(d: Dash) {
  if (!d.temples.length) return '';
  return card('Accommodation across your temples', `<ul class="acc-list" data-dc-dashboard>${d.temples.map(t => `<li data-dash-temple="${e(t.id)}"><b>${e(t.name)}</b> · rooms ${t.occupied} of ${t.units} (${t.occupancyPercent}%) · collected this month ${rupees(t.collectedMonthMinor)} · free stays ${t.freeStaysMonth} (${rupees(t.freeValueMonthMinor)})` +
    ` · waiting for you ${t.waitingDc} · closures open ${t.closuresOpen} (${t.closureCasesOpen} stays) · owed back ${rupees(t.owedBackMinor)}${t.exceptions.length ? dashExceptions(t.exceptions.filter(x => x.kind !== 'waiting_eo')) : ''}</li>`).join('')}</ul>`);
}

const receiptWords: Record<string, string> = { payment: 'Payment received', extension: 'Longer stay paid', refund: 'Refund paid' };
const receiptsBlock = (b: { id: string; receipts?: { number: string; kind: string; amountMinor: number; mode: string; copies: number }[] }) => (b.receipts?.length
  ? `<h3 class="acc-h3">Receipts</h3><ul class="acc-list" data-receipts>${b.receipts.map(r => `<li data-receipt="${e(r.number)}"><b>${e(r.number)}</b> · ${e(receiptWords[r.kind] ?? r.kind)} · ${rupees(r.amountMinor)} · ${e(r.mode)}${r.copies ? ` · ${r.copies} copy(ies) printed` : ''}` +
    post('/v1/accommodation/bookings/receipt-copy', 'booking-receipt-copy', hidden('booking', b.id) + hidden('receipt', r.number), r.copies ? 'Print another copy' : 'Print a copy', { secondary: true, leave: true }) + '</li>').join('')}</ul>` : '');
// A4 receipt for one payment or refund: the first print is the original, every later one is marked as a copy. A copy posts nothing.
export function receiptPage(b: { number: string; templeName: string; registryCode: string; guestDisplay: string; roomTypeName: string; facilityName: string; checkIn: string; checkOut: string; verifyRef?: string; synthetic?: boolean },
  r: { number: string; kind: string; amountMinor: number; mode: string; at: string; copies: number; reference?: string }) {
  const when = new Date(r.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Receipt ${e(r.number)}</title><link rel="stylesheet" href="/staff/report-print.css"></head><body class="sheet"><main data-stay-receipt="${e(r.number)}" data-receipt-copy="${r.copies}">` +
    `<p class="bar"><button type="button" data-print>Print</button></p><header><img src="/temple/logo" alt="" width="56" height="56"><div><h1>${e(b.templeName)}</h1><p>${e(receiptWords[r.kind] ?? r.kind)} · ${e(b.registryCode)}</p></div></header>` +
    (r.copies > 1 ? `<p data-copy-mark><b>COPY ${r.copies - 1}</b>: not a new payment</p>` : '<p data-copy-mark>Original</p>') +
    `<dl><dt>Receipt</dt><dd>${e(r.number)}</dd><dt>Booking</dt><dd>${e(b.number)}</dd><dt>Guest</dt><dd>${e(b.guestDisplay.split(' · ')[0])}</dd><dt>Room</dt><dd>${e(b.roomTypeName)} · ${e(b.facilityName)}</dd><dt>Dates</dt><dd>${e(b.checkIn)} to ${e(b.checkOut)}</dd>` +
    `<dt>Amount</dt><dd><b>${rupees(r.amountMinor)}</b> (${e(r.mode)}${r.reference ? ' ref ' + e(r.reference) : ''})</dd><dt>On</dt><dd>${e(when)}</dd></dl>` +
    (b.verifyRef ? `<p>Check this receipt: /verify/stay/${e(b.verifyRef)}</p>` : '') + (b.synthetic ? '<p><strong>Synthetic demo record: not a real receipt.</strong></p>' : '') +
    `<footer class="foot"><span>${e(b.templeName)} · ${e(b.registryCode)}</span></footer><script src="/staff/report-print.js"></script></main></body></html>`;
}

const depositState: Record<string, string> = { held: 'Held', disputed: 'Disputed: waiting for the Executive Officer', returned: 'Returned' };
function depositBlock(b: { id: string; deposit?: { amountMinor: number; status: string; deductedMinor: number; returnedMinor: number; deductions: { id: string; amountMinor: number; reason: string; status: string }[] } },
  d: { depositSetting?: { enabled: boolean; amountMinor: number }; can: Record<string, boolean> }) {
  if (!b.deposit && !d.can.depositCollect) return '';
  const modes = [['cash', 'Cash'], ['upi', 'UPI'], ['card', 'Card']] as [string, string][];
  if (!b.deposit) return `<h3 class="acc-h3">Deposit</h3><div data-deposit="none">` + post('/v1/accommodation/bookings/deposit-collect', 'booking-deposit-collect', hidden('booking', b.id) + choose('payment.mode', 'Paid by', modes) +
    field('payment.reference', 'UPI or card reference (not for cash)', 'maxlength="64" spellcheck="false"'), `Take the deposit (${rupees((d.depositSetting?.amountMinor ?? 0))} a room)`, { secondary: true }) + '</div>';
  const dep = b.deposit;
  return `<h3 class="acc-h3">Deposit</h3><div data-deposit="${e(dep.status)}"><p><b>${rupees(dep.amountMinor)}</b> · ${e(depositState[dep.status] ?? dep.status)} · kept ${rupees(dep.deductedMinor)}${dep.returnedMinor ? ` · returned ${rupees(dep.returnedMinor)}` : ''}</p>` +
    (dep.deductions.length ? `<ul class="acc-list" data-deposit-deductions>${dep.deductions.map(x => `<li data-deduction="${e(x.status)}">${rupees(x.amountMinor)} · ${e(x.reason)} · ${e(x.status)}` +
      (d.can.depositDecide && (x.status === 'pending' || x.status === 'disputed') ? ['approve', 'reject', ...(x.status === 'pending' ? ['dispute'] : [])].map(v => post('/v1/accommodation/bookings/deposit-decide', 'booking-deposit-' + v, hidden('booking', b.id) + hidden('deduction', x.id) + hidden('decision', v) +
        field('reason', v === 'approve' ? 'Why keep this part' : v === 'reject' ? 'Why return it' : 'What the guest says', 'required minlength="5" maxlength="250"'), v === 'approve' ? 'Keep this part' : v === 'reject' ? 'Do not keep it' : 'Guest disputes', { secondary: true })).join('') : '') + '</li>').join('')}</ul>` : '') +
    (d.can.depositDeduct ? `<details class="acc-inline" data-deposit-deduct><summary>Keep part of the deposit (for damage)</summary>` + post('/v1/accommodation/bookings/deposit-deduct', 'booking-deposit-deduct', hidden('booking', b.id) + field('amountRupees', 'Amount to keep (₹)', 'type="number" min="1" required') +
      field('reason', 'What was damaged', 'required minlength="5" maxlength="250"'), 'Ask for a decision', { secondary: true }) + '</details>' : '') +
    (d.can.depositReturn ? post('/v1/accommodation/bookings/deposit-return', 'booking-deposit-return', hidden('booking', b.id), `Return ${rupees(dep.amountMinor - dep.deductedMinor)} to the guest`, { secondary: true }) : '') + '</div>';
}
