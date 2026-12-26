import { ministryCascade } from './ministry-line.ts';
import { aboveLimitNote } from './above-limit.ts';
import { guide } from './workflow.ts';
// Accommodation and food/prasada screens: the accommodation front-desk page (availability, arrivals, in-house, departures, rates and blocks)
// with setup, new-booking and booking drawers; the prasada counter page (slots, coupons, counter fulfilment) with setup, issue and coupon
// drawers; the Ministry oversight page and the auditor's lineage page. Forms submit through drawer.js (JSON, server-authorized).
import { escalationNote } from './escalation.ts';
import { randomBytes } from 'node:crypto';
import type { Accommodation } from './accommodation.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { EvidenceEvent } from './evidence.ts';
import { rupees } from './fund-policy.ts';
import type { HospitalityCore } from './hospitality-core.ts';
import type { Coupon, RateRevision, RoomBlock, RoomBooking } from './hospitality-store.ts';
import { chip, countLinks, section, table } from './layout.ts';
import type { Prasada, traceHospitality } from './prasada.ts';
import { bookingSignpost, couponSignpost, hospitalityRoles, decisionsBoard, frontDeskBoard, servingBoard, waitingOnOthers } from './hospitality-boards.ts';
import type { Crew } from './hospitality-boards.ts';
import { todayBoard } from './prasada-admin.ts';
import { moreDetails, nameOf, needHelp, peopleCards, setupSteps, workBoard, workButton } from './work-board.ts';
import type { SetupStep, WorkItem } from './work-board.ts';
import { districtName } from './district-name.ts';
const housekeepingUrl = '/temple/accommodation/housekeeping';

export const accommodationUrl = '/temple/accommodation';
export const accommodationSetupUrl = '/temple/accommodation/setup';
export const newBookingUrl = (roomType?: string) => '/temple/accommodation/bookings/new' + (roomType ? '?roomType=' + encodeURIComponent(roomType) : '');
export const bookingUrl = (id: string) => '/temple/accommodation/bookings/' + encodeURIComponent(id);
export const prasadaUrl = '/temple/prasada';
export const prasadaSetupUrl = '/temple/prasada/setup';
export const issueCouponUrl = (slot: string, day: string) => '/temple/prasada/issue?slot=' + encodeURIComponent(slot) + '&day=' + encodeURIComponent(day);
export const couponUrl = (id: string) => '/temple/prasada/coupons/' + encodeURIComponent(id);
export const ministryHospitalityUrl = '/ministry/hospitality';
export const hospitalityLineageUrl = '/audit/hospitality';

const e = escapeHtml;
export const ist = (iso?: string) => iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) + ' IST' : '';
export const key = (prefix: string) => prefix + '-' + randomBytes(12).toString('base64url');
export const hidden = (name: string, value: string) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
export const form = (action: string, name: string, fields: string, label: string, secondary = false) =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit"${secondary ? ' class="btn-secondary"' : ''}>${e(label)}</button><p role="alert" data-form-error></p></form>`;
export const select = (name: string, label: string, options: [string, string][], chosen?: string, optional = false) =>
  `<label>${e(label)} <select name="${e(name)}"${optional ? '' : ' required'}>${options.map(([v, l]) => `<option value="${e(v)}"${v === chosen ? ' selected' : ''}>${e(l)}</option>`).join('')}</select></label>`;
export const input = (name: string, label: string, attrs = '') => `<label>${e(label)} <input name="${e(name)}" ${attrs} autocomplete="off"></label>`;
export const reason = (label = 'Reason') => input('reason', label, 'minlength="5" maxlength="250" required');
const modeLabel = (m: string) => m === 'upi' ? 'UPI' : m === 'online' ? 'Online (guest pays through the test payment provider)' : m[0].toUpperCase() + m.slice(1);
const paymentFields = (modes: string[]) => `<fieldset><legend>Payment (counter modes are recorded offline; leave empty for free items)</legend>` +
  `<label>Mode <select name="payment.mode"><option value="">None (free)</option>${modes.map(m => `<option value="${m}">${modeLabel(m)}</option>`).join('')}</select></label>` +
  input('payment.reference', 'UPI or card transaction reference (not for cash)', 'maxlength="64" spellcheck="false"') +
  input('payment.amount', 'Amount quoted to the guest (₹, optional check)', 'inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"') + '</fieldset>';
const moduleBanner = (label: string, state: string) => state === 'active' ? '' : `<p class="note" data-hospitality-module="${e(state)}">${e(label)} is <strong>${e(state.replace('_', ' '))}</strong> for this temple: ` +
  (state === 'suspended' ? 'existing guests can still check out and bookings can be cancelled, but nothing new is accepted.' : 'setup can be prepared, but nothing is booked or issued until the Ministry activates the module.') + '</p>';
const bookingState = (b: RoomBooking) => b.status === 'awaiting_payment' ? chip('Awaiting online payment', 'warn') : b.status === 'expired' ? chip('Payment expired', 'neutral') : b.status === 'confirmed' ? chip('Confirmed', 'ok') : b.status === 'checked_in' ? chip('Checked in', 'ok') : b.status === 'checked_out' ? chip('Checked out', 'neutral')
  : chip(b.cancelled?.kind === 'no_show' ? 'No-show' : 'Cancelled', 'danger');
const couponState = (c: Coupon) => c.status === 'awaiting_payment' ? chip('Awaiting online payment', 'warn') : c.status === 'expired' ? chip('Payment expired', 'neutral') : c.status === 'reserved' ? chip('Reserved', 'ok') : c.status === 'partially_fulfilled' ? chip('Partly served', 'warn') : c.status === 'fulfilled' ? chip('Served', 'neutral') : chip('Cancelled', 'danger');
export const money = (minor: number) => minor ? rupees(minor) : 'Free';
// With the crew known, history names people and folds away under "History" (it was always below the actions).
export const historyBlock = (entries: Parameters<typeof historyList>[0], crew?: Crew) => crew
  ? moreDetails('History: who did what, and when', historyList(entries, id => nameOf(crew.people, id)), 'data-history-more')
  : `<h3>History</h3>${historyList(entries)}`;
export const historyList = (entries: { at: string; by: string; action: string; detail?: Record<string, unknown> }[], who: (id: string) => string = id => id) => `<ol class="history" data-history>${entries.map(h =>
  `<li>${e(ist(h.at))} · ${e(h.action.replaceAll('_', ' '))} · ${e(who(h.by))}${h.detail ? ' · ' + e(Object.entries(h.detail).map(([k, v]) => k + ' ' + String(v)).join(', ')) : ''}</li>`).join('')}</ol>`;

function ratesSection(rates: RateRevision[], canDecide: boolean, personId: string) {
  const rows = rates.slice(0, 30).map(r => [e(r.targetName), rupees(r.amountMinor), e(r.effectiveFrom),
    r.status === 'pending' ? chip('Pending', 'warn') : r.status === 'approved' ? chip('Approved', 'ok') : chip('Rejected', 'neutral'),
    e(r.proposedBy) + (r.decidedBy ? ' → ' + e(r.decidedBy) : ''),
    r.status === 'pending' && canDecide ? (r.proposedBy === personId ? '<span data-own-rate>You proposed this; a different approver decides.</span>'
      : r.aboveLimit ? aboveLimitNote : form('/v1/hospitality/rates/decide', 'rate-approve', hidden('rate', r.id) + hidden('decision', 'approve') + reason('Approval reason'), 'Approve rate')
        + form('/v1/hospitality/rates/decide', 'rate-reject', hidden('rate', r.id) + hidden('decision', 'reject') + reason(), 'Reject', true)) : '']);
  return section('Rates (tariff approval)', `<p class="note">Paid rooms and offerings are priced only by an approved rate: proposed by the assigned maker, approved by a different authorized person, effective from one IST date.</p>` +
    table({ caption: 'Rate revisions', head: ['Item', 'Rate', 'From (IST)', 'Status', 'Proposed → decided', 'Decision'], rows, numeric: [1], empty: 'No rate revisions yet.', attrs: 'data-rates' }));
}

// The approve and send-back forms of a price or a room hold, as they stand on the decision card (same endpoints and fields as the tables).
const okReason = (text: string) => `<label>Reason (you can change it) <input name="reason" minlength="5" maxlength="250" required value="${e(text)}"></label>`;
export const rateDecisionForms = (r: RateRevision) => r.aboveLimit ? aboveLimitNote : `<div class="work-decide">${form('/v1/hospitality/rates/decide', 'rate-approve', hidden('rate', r.id) + hidden('decision', 'approve') + okReason('Checked the price. Approved.'), 'Approve price')}` +
  `<details class="decide-back"><summary>Send it back</summary>${form('/v1/hospitality/rates/decide', 'rate-reject', hidden('rate', r.id) + hidden('decision', 'reject') + '<label>What should change <input name="reason" minlength="5" maxlength="250" required></label>', 'Send back', true)}</details></div>`;
export const blockDecisionForms = (b: RoomBlock) => `<div class="work-decide">${form('/v1/accommodation/blocks/decide', 'block-approve', hidden('block', b.id) + hidden('decision', 'approve') + okReason('Checked the dates and the reason. Approved.'), 'Approve hold')}` +
  `<details class="decide-back"><summary>Send it back</summary>${form('/v1/accommodation/blocks/decide', 'block-reject', hidden('block', b.id) + hidden('decision', 'reject') + '<label>Why not <input name="reason" minlength="5" maxlength="250" required></label>', 'Send back', true)}</details></div>`;

// ---------------- Accommodation ----------------
type AccommodationView = Awaited<ReturnType<Accommodation['overview']>>;
export function accommodationPage(v: AccommodationView, templeName: string, crew?: Crew) {
  const active = v.module.state === 'active';
  // With the board shown, "Book a room" lives on the board, so the header keeps only setup (same drawer, plainer words).
  const actions = [v.can.book && active && !crew ? `<a class="button" data-opens-drawer href="${newBookingUrl()}">New booking</a>` : '', v.can.configure ? `<a class="button btn-secondary" data-opens-drawer href="${accommodationSetupUrl}">${crew ? 'Set up rooms and prices' : 'Setup'}</a>` : ''].join('');
  const filter = `<form class="filters filters-inline" method="get" action="${accommodationUrl}"><label>From (IST) <input type="date" name="day" value="${e(v.date)}"></label><button type="submit" class="btn-secondary">Show</button></form>` +
    (v.can.guestDetails ? `<form class="filters filters-inline" method="get" action="${accommodationUrl}/lookup" role="search"><label>Booking number or last 4+ phone digits <input name="q" maxlength="40" required spellcheck="false"></label><button type="submit" class="btn-secondary">Find booking</button></form>` : '');
  const dates = v.grid[0]?.nights.map(n => n.date) ?? [];
  const facility = (id: string) => v.facilities.find(f => f.id === id)?.name ?? '';
  const rate = (id: string) => v.currentRates.find(r => r.roomType === id)?.rate;
  const grid = table({ caption: 'Availability by night', head: ['Room type', 'Rate', ...dates.map(d => d.slice(5)), ''], attrs: 'data-availability',
    rows: v.grid.map(g => [`${e(g.roomType.name)}<br><small>${e(facility(g.roomType.facilityId))} · ${g.roomType.units} rooms · up to ${g.roomType.maxGuests} guests</small>`,
      g.roomType.charge === 'free' ? 'Free' : rate(g.roomType.id) ? rupees(rate(g.roomType.id)!.amountMinor) + '/night' : chip('No approved rate', 'warn'),
      ...g.nights.map(n => `<span data-night="${e(g.roomType.code)}|${n.date}" data-available="${n.available}">${n.available}/${g.roomType.units}</span>${n.blocked ? ` <small>(${n.blocked} blocked)</small>` : ''}${'notReady' in n && n.notReady ? ` <small data-not-ready="${n.notReady}">(${n.notReady} not ready)</small>` : ''}`),
      v.can.book && active ? `<a data-opens-drawer href="${e(newBookingUrl(g.roomType.id))}">Book</a>` : '']), empty: 'No room types yet. Use Setup to add a facility and its room types.' });
  const list = (title: string, items: RoomBooking[], attr: string) => section(title, table({ caption: title, head: ['Booking', 'Guest', 'Room type', 'Stay', 'Rooms', 'Amount', 'Status'], attrs: attr,
    rows: items.map(b => [`<a data-opens-drawer href="${e(bookingUrl(b.id))}" data-booking="${e(b.number)}">${e(b.number)}</a>`, e(b.guestDisplay), e(b.roomTypeName), `${e(b.checkIn)} → ${e(b.checkOut)}`, String(b.rooms), money(b.amountMinor), bookingState(b)]),
    numeric: [4, 5], empty: 'None.' }), { id: attr.slice(5) });
  const blocks = v.blocks.filter(b => b.status === 'pending' || b.status === 'active');
  const blockRows = blocks.map((b: RoomBlock) => [e(b.roomTypeName), `${e(b.from)} → ${e(b.to)}`, String(b.units), e(b.reason), b.status === 'pending' ? chip('Awaiting approval', 'warn') : chip('Active', 'ok'),
    b.status === 'pending' && b.escalation && b.requestedBy === v.personId ? escalationNote :
    b.status === 'pending' && v.can.approveBlock && v.decidesBlock?.[b.id] === false ? (b.escalation ? escalationNote : 'Your supervisor decides this block.') :
    b.status === 'pending' && v.can.approveBlock ? (b.requestedBy === v.personId ? 'You requested this; another approver decides.' :
      form('/v1/accommodation/blocks/decide', 'block-approve', hidden('block', b.id) + hidden('decision', 'approve') + reason(), 'Approve block') + form('/v1/accommodation/blocks/decide', 'block-reject', hidden('block', b.id) + hidden('decision', 'reject') + reason(), 'Reject', true))
      : b.status === 'active' && (v.can.configure || v.can.approveBlock) ? form('/v1/accommodation/blocks/release', 'block-release', hidden('block', b.id), 'Release', true) : '']);
  const page = (body: string) => drawer({ id: 'page-title', title: 'Accommodation', subtitle: `${templeName} · front desk`, close: '/temple', back: '/temple', backLabel: 'Overview', actions, body });
  const details = () => `<div class="day-tools">${filter}</div>` +
      countLinks('Front desk bookings', [[v.arrivals.length, 'Arrivals', 'arrivals'], [v.inHouse.length, 'In house now', 'in-house'],
        [v.departures.length, 'Departures', 'departures'], [blocks.length, 'Pending or active blocks', 'room-blocks']]) +
      `<p class="note">Rooms are held nightly until checkout. Cancellations and early departures release rooms immediately. Guest details are masked.</p>` +
      section('Availability (available / rooms)', grid, { id: 'availability' }) + list('Arrivals', v.arrivals, 'data-arrivals') + list('In house', v.inHouse, 'data-in-house') + list('Departures', v.departures, 'data-departures') +
      list('Recent bookings', v.recent, 'data-recent-bookings') +
      section('Room blocks', table({ caption: 'Room blocks', head: ['Room type', 'Nights', 'Rooms', 'Reason', 'Status', 'Action'], rows: blockRows, numeric: [2], empty: 'No pending or active blocks.', attrs: 'data-blocks' }), { id: 'room-blocks' }) +
      ratesSection(v.rates, v.can.decideRate, v.personId);
  if (crew) {
    // The today board for the viewer's job; the page as it was stays under More details.
    const decide = decisionsBoard({ rates: v.rates, blocks: v.blocks, canRate: v.can.decideRate, canBlock: v.can.approveBlock, personId: v.personId, crew, today: v.today,
      rateForms: rateDecisionForms, blockForms: blockDecisionForms, module: 'accommodation' });
    const waiting = waitingOnOthers({ rates: v.rates, blocks: v.blocks, personId: v.personId, crew, today: v.today, module: 'accommodation' });
    const desk = v.can.book || v.can.checkIn || v.can.checkOut || (!decide && !v.can.configure) ? frontDeskBoard(v, crew, { booking: bookingUrl, newBooking: newBookingUrl(), lookup: accommodationUrl + '/lookup', housekeeping: housekeepingUrl, setup: accommodationSetupUrl }) : '';
    return page(moduleBanner('Accommodation', v.module.state) + decide + desk + waiting +
      moreDetails(v.date === v.today ? 'More details: 7-night availability, all bookings, room holds and prices' : 'Details for ' + v.date, details(), v.date !== v.today ? 'open' : ''));
  }
  return page(moduleBanner('Accommodation', v.module.state) +
      (active && v.can.book ? v.grid.length ? guide('Book a room', 'Check availability for each night, then choose Book beside a room type. For check-in, open the booking number under Arrivals. For check-out, use Departures.') :
        guide('No room types yet', v.can.configure ? 'Open Setup to add a facility and room type.' : 'Ask the Executive Officer to set up rooms before booking.') : '') + `<div class="day-tools">${filter}</div>` +
      countLinks('Front desk bookings', [[v.arrivals.length, 'Arrivals', 'arrivals'], [v.inHouse.length, 'In house now', 'in-house'],
        [v.departures.length, 'Departures', 'departures'], [blocks.length, 'Pending or active blocks', 'room-blocks']]) +
      `<p class="note">Rooms are held nightly until checkout. Cancellations and early departures release rooms immediately. Guest details are masked.</p>` +
      section('Availability (available / rooms)', grid, { id: 'availability' }) + list('Arrivals', v.arrivals, 'data-arrivals') + list('In house', v.inHouse, 'data-in-house') + list('Departures', v.departures, 'data-departures') +
      list('Recent bookings', v.recent, 'data-recent-bookings') +
      section('Room blocks', table({ caption: 'Room blocks', head: ['Room type', 'Nights', 'Rooms', 'Reason', 'Status', 'Action'], rows: blockRows, numeric: [2], empty: 'No pending or active blocks.', attrs: 'data-blocks' }), { id: 'room-blocks' }) +
      ratesSection(v.rates, v.can.decideRate, v.personId));
}
export function accommodationSetupDrawer(v: AccommodationView, crew?: Crew) {
  const facilities = v.facilities.filter(f => f.status === 'active').map(f => [f.id, f.name] as [string, string]);
  const types = v.roomTypes.filter(t => t.status === 'active');
  const paid = types.filter(t => t.charge === 'paid').map(t => [t.id, t.name] as [string, string]);
  if (crew && (v.can.configure || v.can.proposeRate)) return accommodationSetupPath(v, crew, facilities, types, paid);
  const body = !v.can.configure && !v.can.proposeRate ? '<p>Open How it works and check who can set up rooms at this temple.</p>' :
    (v.can.configure ? section('Add a facility', form('/v1/accommodation/facilities', 'facility-create', input('code', 'Code (e.g. GH-A)', 'required maxlength="24" pattern="[A-Za-z0-9\\-]{2,24}"') +
      input('name', 'Name', 'required minlength="3" maxlength="80"') + input('location', 'Location', 'required minlength="3" maxlength="120"'), 'Add facility')) +
      (facilities.length ? section('Add a room type', form('/v1/accommodation/room-types', 'roomtype-create', select('facility', 'Facility', facilities) + input('code', 'Code: 2 to 24 letters, digits or dashes, no spaces (e.g. DBL-NAC)', 'required maxlength="24" pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" title="2 to 24 letters, digits or dashes. No spaces." autocapitalize="characters" spellcheck="false" autocomplete="off"') +
        input('name', 'Name', 'required minlength="3" maxlength="80"') + input('units', 'Rooms of this type', 'type="number" min="1" max="500" required') + input('maxGuests', 'Guests per room', 'type="number" min="1" max="20" required') +
        select('charge', 'Charge', [['paid', 'Paid (needs an approved rate)'], ['free', 'Free']]), 'Add room type')) : '') +
      (types.length ? section('Change rooms or capacity', form('/v1/accommodation/room-types/update', 'roomtype-update', select('roomType', 'Room type', types.map(t => [t.id, `${t.name} (${t.units} rooms, ${t.maxGuests} guests)`])) +
        input('units', 'Rooms of this type (empty: unchanged)', 'type="number" min="0" max="500"') + input('maxGuests', 'Guests per room (empty: unchanged)', 'type="number" min="1" max="20"') + reason(), 'Save change')) +
        section('Block rooms (needs independent approval)', form('/v1/accommodation/blocks', 'block-request', select('roomType', 'Room type', types.map(t => [t.id, t.name])) +
          input('from', 'From (IST)', 'type="date" required') + input('to', 'Until (IST, not included)', 'type="date" required') + input('units', 'Rooms', 'type="number" min="1" required') + reason(), 'Request block', true)) : '') : '') +
    (v.can.proposeRate && paid.length ? section('Propose a nightly rate', form('/v1/hospitality/rates', 'rate-propose', hidden('module', 'accommodation') + select('target', 'Room type', paid) +
      input('amount', 'Rate per room per night (₹)', 'inputmode="decimal" required') + input('effectiveFrom', 'Effective from (IST)', 'type="date" required') + reason(), 'Propose rate')) : '');
  return drawer({ id: 'accommodation-setup-title', title: 'Accommodation setup', subtitle: 'Facilities, room types, rates and blocks', close: accommodationUrl, body });
}
// The redesigned booking form: the same fields and checks, grouped in the order the guest answers them, departure starting at the next day,
// and the payment reference and amount check under "More payment details".
function guidedBookingForm(v: AccommodationView, roomType: string | null, modes: string[], label: (t: AccommodationView['roomTypes'][number]) => string) {
  const types = v.roomTypes.filter(t => t.status === 'active');
  const next = new Date(Date.parse(v.today + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
  const chosen = types.find(t => t.id === roomType) ?? types[0];
  return form('/v1/accommodation/bookings', 'booking-create', hidden('requestKey', key('acm')) +
    `<fieldset class="work-fields"><legend>1. Who is staying</legend>${input('guest.name', 'Guest name (as on their ID)', 'required minlength="2" maxlength="80"')}` +
    `${input('guest.phone', 'Guest mobile number', 'required inputmode="tel" maxlength="16" placeholder="10 digits, e.g. 98450 12345"')}${input('guests', 'How many people', 'type="number" min="1" value="1" required')}</fieldset>` +
    `<fieldset class="work-fields"><legend>2. When</legend>${input('checkIn', 'Arrives (IST)', `type="date" required value="${e(v.today)}"`)}${input('checkOut', 'Leaves (IST)', `type="date" required value="${e(next)}"`)}</fieldset>` +
    `<fieldset class="work-fields"><legend>3. Which room</legend>${select('roomType', 'Room type', types.map(t => [t.id, label(t)]), chosen?.id)}${input('rooms', 'How many rooms', 'type="number" min="1" max="4" value="1" required')}</fieldset>` +
    `<fieldset class="work-fields"><legend>4. Payment</legend><label>How the guest pays <select name="payment.mode"><option value=""${chosen?.charge === 'free' ? ' selected' : ''}>Nothing to pay (free room)</option>` +
    `${modes.map(m => `<option value="${m}"${chosen?.charge === 'paid' && m === 'cash' ? ' selected' : ''}>${modeLabel(m)}</option>`).join('')}</select></label>` +
    `<details class="work-other"><summary>More payment details (UPI or card)</summary>${input('payment.reference', 'UPI or card transaction reference (not for cash)', 'maxlength="64" spellcheck="false"')}` +
    `${input('payment.amount', 'Amount you told the guest (₹, optional check)', 'inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"')}</details></fieldset>` +
    `<p class="consequence">All nights are held at once, or none. If the network fails, press again: it never books twice.</p>`, 'Confirm booking');
}
export function newBookingDrawer(v: AccommodationView, roomType: string | null, modes: string[], crew?: Crew) {
  const types = v.roomTypes.filter(t => t.status === 'active');
  const rate = (id: string) => v.currentRates.find(r => r.roomType === id)?.rate;
  const label = (t: typeof types[number]) => `${t.name} · ${t.charge === 'free' ? 'free' : rate(t.id) ? rupees(rate(t.id)!.amountMinor) + '/night' : 'no approved rate'} · up to ${t.maxGuests} guests`;
  const body = crew && v.can.book && v.module.state === 'active' && types.length ? guidedBookingForm(v, roomType, modes, label) : v.can.book && v.module.state === 'active' && types.length ? form('/v1/accommodation/bookings', 'booking-create', hidden('requestKey', key('acm')) +
    select('roomType', 'Room type', types.map(t => [t.id, label(t)]), roomType ?? undefined) +
    input('checkIn', 'Arrival (IST)', `type="date" required value="${e(v.today)}"`) + input('checkOut', 'Departure (IST)', 'type="date" required') +
    input('rooms', 'Rooms', 'type="number" min="1" max="4" value="1" required') + input('guests', 'Guests', 'type="number" min="1" value="1" required') +
    input('guest.name', 'Guest name', 'required minlength="2" maxlength="80"') + input('guest.phone', 'Guest phone', 'required inputmode="tel" maxlength="16"') + paymentFields(modes) +
    `<p class="consequence">Rooms are held on every night of the stay at once, or not at all. Retrying after a network error returns the same booking; it never books twice.</p>`, 'Confirm booking')
    : '<p data-cannot-book>Booking needs the accommodation front-desk role at this temple, an active module and at least one room type.</p>';
  return drawer({ id: 'booking-new-title', title: crew ? 'Book a room' : 'New booking', subtitle: 'Front desk', close: accommodationUrl, body });
}
type BookingView = Awaited<ReturnType<Accommodation['booking']>>;
const paymentText = (p: RoomBooking['payment'] | Coupon['payment']) => !p ? '' : p.mode === 'online'
  ? ` · online (test provider)${'capturedAt' in p && p.capturedAt ? ' captured ' + e(ist(p.capturedAt)) : ' not yet captured'}`
  : ` · ${e(p.mode)}${p.reference ? ' ref ' + e(p.reference) : ''} (recorded offline)`;
export function bookingDrawer(v: BookingView, extra = '', crew?: Crew) {
  const b = v.booking;
  const nights = b.nightlyRates.length ? `<h3>Charges</h3><ul data-nightly>${b.nightlyRates.map(n => `<li>${e(n.date)} · ${rupees(n.amountMinor)}</li>`).join('')}</ul>` : '';
  const checkIn = v.can.checkIn ? form('/v1/accommodation/bookings/check-in', 'booking-checkin', hidden('booking', b.id) + input('roomLabels', crew ? 'Room numbers you give (optional, e.g. 101, 102)' : 'Room numbers (optional, comma separated)', 'data-rows="roomLabels" maxlength="80"'), 'Check in') : '';
  const cancel = v.can.cancel ? form('/v1/accommodation/bookings/cancel', 'booking-cancel', hidden('booking', b.id) + `<p class="consequence">${v.today < b.checkIn ? (b.payment ? `Before arrival: ${rupees(b.amountMinor)} becomes refundable.` : 'Before arrival.') : 'On or after the arrival date this is recorded as a no-show; nothing is refunded.'}</p>` + reason(), 'Cancel booking', true) : '';
  const checkOut = v.can.checkOut ? form('/v1/accommodation/bookings/check-out', 'booking-checkout', hidden('booking', b.id) + `<p class="consequence">${v.today < b.checkOut ? 'Early departure: nights from today are released for sale; no partial refund (pilot rule).' : 'Rooms are released.'}</p>`, 'Check out') : '';
  // With the crew known (the redesigned front desk): the result and next step on top, the one main action, cancelling under "Other actions".
  const guided = crew ? bookingSignpost(b, v.today, { checkIn: v.can.checkIn, checkOut: v.can.checkOut }, crew) + (checkIn || checkOut ? `<div class="work-act">${checkIn}${checkOut}</div>` : '') +
    (cancel ? `<details class="work-other"><summary>Other actions: cancel or no-show</summary>${cancel}</details>` : '') : '';
  const actions = crew ? '' : (v.can.checkIn ? form('/v1/accommodation/bookings/check-in', 'booking-checkin', hidden('booking', b.id) + input('roomLabels', 'Room numbers (optional, comma separated)', 'data-rows="roomLabels" maxlength="80"'), 'Check in') : '') +
    (v.can.checkOut ? form('/v1/accommodation/bookings/check-out', 'booking-checkout', hidden('booking', b.id) + `<p class="consequence">${v.today < b.checkOut ? 'Early departure: nights from today are released for sale; no partial refund (pilot rule).' : 'Rooms are released.'}</p>`, 'Check out') : '') +
    (v.can.cancel ? form('/v1/accommodation/bookings/cancel', 'booking-cancel', hidden('booking', b.id) + `<p class="consequence">${v.today < b.checkIn ? (b.payment ? `Before arrival: ${rupees(b.amountMinor)} becomes refundable.` : 'Before arrival.') : 'On or after the arrival date this is recorded as a no-show; nothing is refunded.'}</p>` + reason(), 'Cancel booking', true) : '');
  return drawer({ id: 'booking-title', title: crew ? `Booking for ${b.guest.name}` : 'Booking', subtitle: crew ? `Booking number ${b.number}` : b.number, close: accommodationUrl,
    body: guided + `<dl data-booking-number="${e(b.number)}" data-booking-status="${e(b.status)}"><dt>Status</dt><dd>${bookingState(b)}</dd><dt>Guest</dt><dd>${e(b.guest.name)}${v.guestDetails ? ' · ' + e(b.guest.phone) : ''}</dd>` +
      `<dt>Stay</dt><dd>${e(b.facilityName)} · ${e(b.roomTypeName)} · ${b.rooms} room(s) · ${b.guests} guest(s)</dd><dt>Nights</dt><dd>${e(b.checkIn)} → ${e(b.checkOut)} (${b.nights.length})</dd>` +
      `<dt>Amount</dt><dd><strong>${money(b.amountMinor)}</strong>${paymentText(b.payment)}</dd>` +
      `<dt>Booked</dt><dd>${e(ist(b.bookedAt))} by ${e(crew ? nameOf(crew.people, b.bookedBy) : b.bookedBy)}${b.counter ? ' at ' + e(b.counter) : ''}</dd>` +
      (b.checkedIn ? `<dt>Checked in</dt><dd>${e(ist(b.checkedIn.at))}${b.checkedIn.roomLabels.length ? ' · rooms ' + e(b.checkedIn.roomLabels.join(', ')) : ''}</dd>` : '') +
      (b.checkedOut ? `<dt>Checked out</dt><dd>${e(ist(b.checkedOut.at))}${b.checkedOut.early ? ` · early (${b.checkedOut.released.length} night(s) released)` : ''}${b.checkedOut.late ? ' · late' : ''}</dd>` : '') +
      (b.cancelled ? `<dt>Cancelled</dt><dd data-refund-due="${b.cancelled.refundDueMinor}">${e(ist(b.cancelled.at))} · ${e(b.cancelled.kind.replace('_', '-'))} · ${e(b.cancelled.reason)} · refund due ${rupees(b.cancelled.refundDueMinor)}</dd>` : '') +
      `</dl>${nights}${actions}${extra}${historyBlock(b.history, crew)}` });
}
export function lookupPage(results: RoomBooking[], query: string, templeName: string) {
  return drawer({ id: 'page-title', title: 'Find booking', subtitle: templeName, close: accommodationUrl, back: accommodationUrl, backLabel: 'Accommodation',
    body: `<form class="filters filters-inline" method="get" action="${accommodationUrl}/lookup" role="search"><label>Booking number or last 4+ phone digits <input name="q" value="${e(query)}" maxlength="40" required spellcheck="false"></label><button type="submit">Find booking</button></form>` +
      table({ caption: 'Matching bookings', head: ['Booking', 'Guest', 'Stay', 'Status'], rows: results.map(b => [`<a href="${e(bookingUrl(b.id))}" data-lookup-result="${e(b.number)}">${e(b.number)}</a>`, e(b.guestDisplay), `${e(b.checkIn)} → ${e(b.checkOut)}`, bookingState(b)]),
        empty: 'No booking matches.', attrs: 'data-lookup' }) });
}

// ---------------- Food / prasada ----------------
type PrasadaView = Awaited<ReturnType<Prasada['overview']>>;
export function prasadaPage(v: PrasadaView, templeName: string, crew?: Crew) {
  const active = v.module.state === 'active';
  const price = (offering: string) => v.prices.find(p => p.offering === offering)?.rate;
  const offering = (id: string) => v.offerings.find(o => o.id === id);
  const actions = v.can.configure || v.can.stock ? `<a class="button btn-secondary" data-opens-drawer href="${prasadaSetupUrl}">Items and prices</a>` : '';
  const filter = `<form class="filters filters-inline" method="get" action="${prasadaUrl}"><label>Service date (IST) <input type="date" name="day" value="${e(v.date)}"></label><button type="submit" class="btn-secondary">Show</button></form>`;
  const slots = table({ caption: 'Service slots', head: ['Offering', 'Window', 'Price', 'Capacity', 'Issued', 'Served', 'Remaining', ''], numeric: [3, 4, 5, 6], attrs: 'data-slots',
    rows: v.slots.map(s => { const o = offering(s.offeringId); const p = o?.charge === 'paid' ? price(o.id) : null;
      return [`${e(s.offeringName)}<br><small>${e(o?.kind ?? '')} · per ${e(o?.unit ?? '')} · limit ${o?.perReservationLimit ?? 0}</small>`, e(s.start + '–' + s.end) + (s.status === 'closed' ? ' ' + chip('Closed', 'neutral') : ''),
        o?.charge === 'free' ? 'Free' : p ? rupees(p.amountMinor) : chip('No approved rate', 'warn'), String(s.capacity), `<span data-allocated="${s.allocated}">${s.allocated}</span>`, String(s.fulfilled),
        `<span data-remaining="${s.capacity - s.allocated}">${s.capacity - s.allocated}</span>`, v.can.issue && active && s.status === 'open' ? `<a data-opens-drawer href="${e(issueCouponUrl(s.id, s.date))}" data-issue-slot="${e(s.offeringName)}">Issue coupon</a>` : ''];
    }), empty: 'No service slots on this date.' });
  const serve = v.can.fulfil && active ? section('Serve at this counter', form('/v1/prasada/fulfil', 'coupon-serve', hidden('requestKey', key('srv')) +
    input('coupon', 'Coupon number', 'required maxlength="64" spellcheck="false"') + input('quantity', 'Quantity to serve (empty: all remaining)', 'type="number" min="1"') +
    '<p class="consequence">A coupon is never served beyond its quantity; a fully served coupon is refused.</p>', 'Serve')) : '';
  const coupons = table({ caption: 'Coupons', head: ['Coupon', 'Offering', 'Window', 'Qty', 'Served', 'Amount', 'Status'], numeric: [3, 4, 5], attrs: 'data-coupons',
    rows: v.coupons.map(c => [`<a data-opens-drawer href="${e(couponUrl(c.id))}" data-coupon="${e(c.number)}">${e(c.number)}</a>`, e(c.offeringName), e(c.window), String(c.quantity), String(c.fulfilledQuantity), money(c.amountMinor), couponState(c)]),
    empty: 'No coupons for this date.' });
  if (crew) {
    // The serving counter first: the Serve box, today's services as cards, coupons still to serve; the page as it was under More details.
    const serveForm = v.can.fulfil && active ? form('/v1/prasada/fulfil', 'coupon-serve', hidden('requestKey', key('srv')) +
      input('coupon', 'Coupon number (printed on the coupon)', 'required maxlength="64" spellcheck="false" autofocus') + input('quantity', 'Portions to serve (leave empty to serve all that are left)', 'type="number" min="1"') +
      '<p class="consequence">The counter never serves more than the coupon says; a coupon already fully served is refused.</p>', 'Serve') : '';
    const decide = decisionsBoard({ rates: v.rates, blocks: [], canRate: v.can.decideRate, canBlock: false, personId: v.personId, crew, today: v.today,
      rateForms: rateDecisionForms, blockForms: blockDecisionForms, module: 'prasada' });
    const waiting = waitingOnOthers({ rates: v.rates, blocks: [], personId: v.personId, crew, today: v.today, module: 'prasada' });
    const board = active ? servingBoard(v, crew, { serveForm, issueUrl: (slot: string) => issueCouponUrl(slot, v.date), couponUrl }) : '';
    // The people who set up, price or decide get the Today board (mockup A1); the serving board with its Serve box and Give links stays under More details.
    if (v.can.configure || v.can.stock || v.can.proposeRate || v.can.decideRate) {
      return drawer({ id: 'page-title', title: 'Today', subtitle: `Prasada and meals · ${templeName} · ${v.date} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview', actions: '',
        body: moduleBanner('Food and prasada service', v.module.state) + decide + todayBoard(v, crew) + waiting + moreDetails('More details: serve or give a coupon here, other dates, all coupons and prices', board + filter +
          countLinks('Service for the selected date', [[v.slots.length, 'Service slots', 'service-slots'], [v.slots.filter(s => s.status === 'open' && s.capacity > s.allocated).length, 'Open slots with capacity', 'service-slots'], [v.coupons.length, 'Coupons', 'coupons']]) +
          section('Service slots', slots, { id: 'service-slots' }) + section('Coupons', coupons, { id: 'coupons' }) + ratesSection(v.rates, v.can.decideRate, v.personId), v.date !== v.today ? 'open' : '') });
    }
    return drawer({ id: 'page-title', title: 'Prasada and meals', subtitle: `${templeName} · ${v.date} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview', actions,
      body: moduleBanner('Food and prasada service', v.module.state) + decide + board + waiting + moreDetails('More details: other dates, all serving times, coupons and prices', filter +
        countLinks('Service for the selected date', [[v.slots.length, 'Service slots', 'service-slots'], [v.slots.filter(s => s.status === 'open' && s.capacity > s.allocated).length, 'Open slots with capacity', 'service-slots'], [v.coupons.length, 'Coupons', 'coupons']]) +
        section('Service slots', slots, { id: 'service-slots' }) + section('Coupons', coupons, { id: 'coupons' }) + ratesSection(v.rates, v.can.decideRate, v.personId), v.date !== v.today ? 'open' : '') });
  }
  return drawer({ id: 'page-title', title: 'Prasada and meals', subtitle: `${templeName} · ${v.date} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview', actions,
    body: moduleBanner('Food and prasada service', v.module.state) + filter +
      countLinks('Service for the selected date', [[v.slots.length, 'Service slots', 'service-slots'],
        [v.slots.filter(s => s.status === 'open' && s.capacity > s.allocated).length, 'Open slots with capacity', 'service-slots'],
        [v.coupons.length, 'Coupons', 'coupons']]) +
      serve + section('Service slots', slots, { id: 'service-slots' }) + section('Coupons', coupons, { id: 'coupons' }) + ratesSection(v.rates, v.can.decideRate, v.personId) });
}
export function prasadaSetupDrawer(v: PrasadaView, crew?: Crew) {
  const offerings = v.offerings.filter(o => o.status === 'active');
  const paid = offerings.filter(o => o.charge === 'paid').map(o => [o.id, o.name] as [string, string]);
  if (crew && (v.can.configure || v.can.stock || v.can.proposeRate)) return prasadaSetupPath(v, crew, offerings, paid);
  const body = (v.can.configure ? section('Add an offering', form('/v1/prasada/offerings', 'offering-create', input('code', 'Code: 2 to 24 letters, digits or dashes, no spaces (e.g. LADDU)', 'required maxlength="24" pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" title="2 to 24 letters, digits or dashes. No spaces." autocapitalize="characters" spellcheck="false" autocomplete="off"') + input('name', 'Name', 'required minlength="3" maxlength="80"') +
      select('kind', 'Kind', [['prasada', 'Prasada'], ['meal', 'Meal (anna dana)']]) + input('unit', 'Unit (packet, plate…)', 'required minlength="2" maxlength="20"') +
      select('charge', 'Charge', [['free', 'Free'], ['paid', 'Paid (needs an approved price)']]) + input('perReservationLimit', 'Most per coupon', 'type="number" min="1" max="20" required'), 'Add offering')) : '') +
    ((v.can.configure || v.can.stock) && offerings.length ? section('Add a service slot', form('/v1/prasada/slots', 'slot-create', select('offering', 'Offering', offerings.map(o => [o.id, o.name])) +
      input('date', 'Date (IST)', `type="date" required value="${e(v.date)}"`) + input('start', 'From', 'type="time" required') + input('end', 'Until', 'type="time" required') +
      input('capacity', 'Capacity (stock)', 'type="number" min="1" required'), 'Add slot')) : '') +
    ((v.can.stock || v.can.configure) && v.slots.length ? section('Record stock for a slot', form('/v1/prasada/stock', 'slot-stock', select('slot', 'Slot', v.slots.map(s => [s.id, `${s.offeringName} ${s.start}–${s.end} (capacity ${s.capacity}, issued ${s.allocated})`])) +
      input('capacity', 'Capacity (never below issued)', 'type="number" min="0"') + select('status', 'Slot', [['open', 'Open'], ['closed', 'Closed (no new coupons)']]) + reason(), 'Record stock')) : '') +
    (v.can.proposeRate && paid.length ? section('Propose a price', form('/v1/hospitality/rates', 'rate-propose', hidden('module', 'prasada') + select('target', 'Offering', paid) +
      input('amount', 'Price per unit (₹)', 'inputmode="decimal" required') + input('effectiveFrom', 'Effective from (IST)', 'type="date" required') + reason(), 'Propose price')) : '');
  return drawer({ id: 'prasada-setup-title', title: 'Items, prices and serving times', subtitle: v.date, close: prasadaUrl, back: prasadaUrl, backLabel: 'Today', body: body || '<p>Open How it works and check who can set up meals at this temple.</p>' });
}
export function issueCouponDrawer(v: PrasadaView, slotId: string, modes: string[]) {
  const slot = v.slots.find(s => s.id === slotId);
  const o = slot ? v.offerings.find(x => x.id === slot.offeringId) : null;
  const price = o?.charge === 'paid' ? v.prices.find(p => p.offering === o.id)?.rate : null;
  const body = slot && o && v.can.issue && v.module.state === 'active' ? form('/v1/prasada/coupons', 'coupon-issue', hidden('requestKey', key('prs')) + hidden('slot', slot.id) +
    `<p><strong>${e(o.name)}</strong> · ${e(slot.date)} ${e(slot.start + '–' + slot.end)} · ${o.charge === 'free' ? 'free' : price ? rupees(price.amountMinor) + ' per ' + e(o.unit) : 'no approved price'} · ${slot.capacity - slot.allocated} left</p>` +
    input('quantity', `Quantity (at most ${o.perReservationLimit})`, `type="number" min="1" max="${o.perReservationLimit}" value="1" required`) + (o.charge === 'paid' ? paymentFields(modes) : '') +
    `<p class="consequence">Retrying after a network error returns the same coupon; it never issues twice.</p>`, 'Issue coupon') : '<p data-cannot-issue>Issuing needs a counter or kitchen role at this temple, an open slot and an active module.</p>';
  return drawer({ id: 'coupon-new-title', title: 'Issue coupon', subtitle: slot ? slot.offeringName : '', close: prasadaUrl, body });
}
type CouponView = Awaited<ReturnType<Prasada['coupon']>>;
export function couponDrawer(v: CouponView, extra = '', crew?: Crew) {
  const c = v.coupon, remaining = c.quantity - c.fulfilledQuantity;
  const serveBox = (v.can.fulfil ? form('/v1/prasada/fulfil', 'coupon-fulfil', hidden('coupon', c.id) + hidden('requestKey', key('srv')) + input('quantity', crew ? `Portions to serve now (${remaining} left)` : `Quantity to serve (remaining ${remaining})`, `type="number" min="1" max="${remaining}" value="${remaining}" required`), 'Serve') : '');
  const cancelBox = (v.can.cancel ? `<details class="coupon-other"><summary>Other actions: cancel this coupon</summary>` + form('/v1/prasada/coupons/cancel', 'coupon-cancel', hidden('coupon', c.id) + `<p class="consequence">Releases the ${remaining} unserved ${e(c.unit)}(s)${c.payment ? '. A devotee who changes their mind is refunded only before cooking has started for this serving time. If the temple cannot supply, or a batch is suspect, or it was paid twice, the unserved part is always refunded' : ''}.</p>` +
    select('cause', 'Why is it cancelled?', [['devotee', 'The devotee asked'], ['temple_non_supply', 'The temple cannot supply it'], ['suspect_batch', 'The batch is suspect'], ['duplicate_payment', 'It was paid twice']]) + reason(), 'Cancel coupon', true) + '</details>' : '');
  const uncollectedBox = v.can.uncollected ? form('/v1/prasada/coupons/uncollected', 'coupon-uncollected', hidden('coupon', c.id) + `<p class="consequence">The service has ended and ${remaining} ${e(c.unit)}(s) were not collected. Marking it does not refund anything.</p>`, 'Mark as not collected') : '';
  const reissueBox = v.can.reissue ? (v.reissueSlots.length ? form('/v1/prasada/coupons/reissue', 'coupon-reissue', hidden('coupon', c.id) + `<p class="consequence">Only the Executive Officer can do this, once. It gives a new coupon for the same quantity with no new payment and no new revenue.</p>` +
    select('slot', 'New serving time', v.reissueSlots.map(x => [x.id, x.date + ' ' + x.window])) + reason(), 'Re-issue once') : '<p class="note" data-no-reissue-slot>There is no later serving time of this item with room. Add one first.</p>') : '';
  const reprintBox = v.can.reprint ? `<details class="coupon-other"><summary>Reprint this coupon (Executive Officer)</summary>` + form('/v1/prasada/coupons/reprint', 'coupon-reprint', hidden('coupon', c.id) + `<p class="consequence">Prints the same coupon again with the same number. Nothing is charged again and no income is recorded.</p>` + reason('Why it is reprinted'), 'Reprint', true) + '</details>' : '';
  const reverseBox = v.can.reverse ? `<details class="coupon-other"><summary>The payment was reversed by the bank or provider (Executive Officer)</summary>` + form('/v1/prasada/coupons/reverse', 'coupon-reverse', hidden('coupon', c.id) + `<p class="consequence">Records that the whole payment was taken back, releases what is not served yet and keeps what was served in the record. This cannot be undone.</p>` + reason('What the bank or provider reported'), 'Record the reversal', true) + '</details>' : '';
  const verifyLine = c.verifyRef ? `<p class="note" data-verify-link>Public check page: <a href="/verify/prasada/${e(c.verifyRef)}">/verify/prasada/${e(c.verifyRef)}</a> (shows the coupon number, item, day and status only)</p>` : '';
  const couponExtra = reprintBox + reverseBox + verifyLine + (c.reprints?.length ? `<p class="note" data-reprints="${c.reprints.length}">Reprinted ${c.reprints.length} time(s); the last one on ${e(ist(c.reprints.at(-1)!.at))}.</p>` : '') + (c.paymentReversed ? `<p class="note" data-payment-reversed>Payment reversed on ${e(ist(c.paymentReversed.at))}: ${rupees(c.paymentReversed.amountMinor)} taken back; ${c.paymentReversed.servedQuantity} served, ${c.paymentReversed.releasedQuantity} released.</p>` : '') + (c.entitlement ? `<p class="note" data-entitlement>${c.entitlement.kind === 'seva' ? 'Seva booking' : 'Concession order'} ${e(c.entitlement.reference)}${c.entitlement.valueMinor ? ' · value ' + rupees(c.entitlement.valueMinor) + ' (given free, not income)' : ''}</p>` : '');
  return drawer({ id: 'coupon-title', title: crew ? `Coupon for ${c.offeringName}` : 'Coupon', subtitle: crew ? `Coupon number ${c.number}` : c.number, close: prasadaUrl,
    body: (crew ? couponSignpost(c) + (serveBox ? `<div class="coupon-serve-first">${serveBox}</div>` : '') : '') + `<dl data-coupon-number="${e(c.number)}" data-coupon-status="${e(c.status)}" data-served="${c.fulfilledQuantity}"><dt>Status</dt><dd>${couponState(c)}</dd><dt>Offering</dt><dd>${e(c.offeringName)} (${e(c.kind)})</dd>` +
      `<dt>Service</dt><dd>${e(c.date)} · ${e(c.window)}</dd><dt>Quantity</dt><dd>${c.quantity} ${e(c.unit)}(s) · served ${c.fulfilledQuantity}</dd>` +
      `<dt>Amount</dt><dd>${money(c.amountMinor)}${paymentText(c.payment)}</dd>` +
      `<dt>Issued</dt><dd>${e(ist(c.issuedAt))} by ${e(crew ? nameOf(crew.people, c.issuedBy) : c.issuedBy)}${c.counter ? ' at ' + e(c.counter) : ''}</dd>` +
      (c.uncollected ? `<dt>Not collected</dt><dd data-uncollected="${c.uncollected.quantity}">${e(ist(c.uncollected.at))} · ${c.uncollected.quantity} not collected${c.uncollected.reissued ? ' · re-issued as ' + e(c.uncollected.reissued.number) : ''}</dd>` : '') + (c.reissueOf ? `<dt>Re-issued from</dt><dd>${e(c.reissueOf.number)} · ${e(c.reissueOf.reason)}</dd>` : '') +
      (c.cancelled ? `<dt>Cancelled</dt><dd data-refund-due="${c.cancelled.refundDueMinor}">${e(ist(c.cancelled.at))} · ${e(c.cancelled.reason)} · released ${c.cancelled.releasedQuantity} · refund due ${rupees(c.cancelled.refundDueMinor)}</dd>` : '') +
      `</dl>${c.fulfilments.length ? `<h3>Served</h3><ul data-fulfilments>${c.fulfilments.map(f => `<li>${e(ist(f.at))} · ${f.quantity} · ${e(crew ? nameOf(crew.people, f.by) : f.by)}${f.counter ? ' at ' + e(f.counter) : ''}${f.batches?.length ? ' · batch ' + e(f.batches.map(x => x.batchCode).join(', ')) : ''}</li>`).join('')}</ul>` : ''}` +
      (!v.can.fulfil && (c.status === 'reserved' || c.status === 'partially_fulfilled') && v.today !== c.date ? `<p class="note">Served only on ${e(c.date)} (IST).</p>` : '') + (crew ? '' : serveBox) + uncollectedBox + reissueBox + cancelBox + couponExtra + (crew && extra ? `<details class="coupon-other"><summary>Other actions: the printed slip</summary>${extra}</details>` : extra) + `${historyBlock(c.history, crew)}` });
}

// ---------------- Ministry and audit ----------------
type MinistryView = Awaited<ReturnType<HospitalityCore['ministryView']>>;
export function ministryHospitalityPage(v: MinistryView) {
  const moduleCell = (r: MinistryView['rows'][number], module: 'accommodation' | 'prasada') => {
    const state = r.modules[module].state, change = r.pending[module];
    const pending = change ? ` · pending ${e(change.from)} → ${e(change.to)}` + (v.canDecide && change.proposedBy !== v.personId
      ? form('/v1/hospitality/module/decide', module + '-module-approve', hidden('change', change.id) + hidden('decision', 'approve') + '<label>Reason <input name="reason" minlength="5" maxlength="250" required></label>', 'Approve')
        + form('/v1/hospitality/module/decide', module + '-module-reject', hidden('change', change.id) + hidden('decision', 'reject') + '<label>Reason <input name="reason" minlength="5" maxlength="250" required></label>', 'Reject', true)
      : change.proposedBy === v.personId ? ' (you proposed it; an independent approver decides)' : '') : '';
    const next = state === 'active' ? [['suspended', 'Suspend'], ['retired', 'Retire']] : state === 'suspended' ? [['active', 'Reactivate'], ['retired', 'Retire']] : [['active', 'Activate']];
    const propose = !change && v.canPropose && ministryCascade() ? form('/v1/hospitality/module/propose', module + '-module-propose', hidden('temple', r.temple.id) + hidden('module', module) + select('state', 'Change to', next as [string, string][]) +
      '<label>Reason <input name="reason" minlength="5" maxlength="250" required></label>', 'Propose') : '';
    return `<span data-module-state="${module}:${e(state)}">${e(state.replace('_', ' '))}</span>${pending}${propose}`;
  };
  const rows = v.rows.map(r => [`<span data-hospitality-temple="${e(r.temple.id)}">${e(r.temple.name)}</span><br><small>${e(r.temple.registryCode)} · ${e(districtName(r.temple.jurisdiction))}</small>`,
    moduleCell(r, 'accommodation'), `${r.accommodation.occupiedTonight}/${r.accommodation.units}${r.accommodation.blockedTonight ? ` (+${r.accommodation.blockedTonight} blocked)` : ''}`,
    `${r.accommodation.bookings} · ${r.accommodation.inHouse} in house · ${r.accommodation.cancelled} cancelled`, rupees(r.accommodation.collectedMinor), rupees(r.accommodation.refundDueMinor),
    moduleCell(r, 'prasada'), `${r.prasada.allocatedToday}/${r.prasada.capacityToday} · served ${r.prasada.fulfilledToday}`, rupees(r.prasada.collectedMinor)]);
  // One card per temple in plain words first; the table with the propose and decide forms (unchanged) under More details, opened when a
  // change is waiting so the decision is one click away.
  const stateWords = (st: string) => st === 'active' ? 'open' : st === 'suspended' ? 'paused' : st === 'retired' ? 'closed for good' : 'not open';
  const waiting = v.rows.some(r => r.pending.accommodation || r.pending.prasada);
  const cards: WorkItem[] = v.rows.map(r => {
    const ch = (['accommodation', 'prasada'] as const).filter(m => r.pending[m]);
    return { title: r.temple.name, attr: `data-oversight-card="${e(r.temple.id)}"`,
      meta: `Rooms ${stateWords(r.modules.accommodation.state)}: ${r.accommodation.occupiedTonight} of ${r.accommodation.units} taken tonight, ${rupees(r.accommodation.collectedMinor)} collected` +
        (r.accommodation.refundDueMinor ? `, ${rupees(r.accommodation.refundDueMinor)} to refund` : '') +
        ` · Prasada ${stateWords(r.modules.prasada.state)}: ${r.prasada.allocatedToday} of ${r.prasada.capacityToday} coupons today, ${r.prasada.fulfilledToday} served, ${rupees(r.prasada.collectedMinor)} collected`,
      status: ch.length ? { label: 'Change waiting', tone: 'warn' } : r.accommodation.refundDueMinor ? { label: 'Refunds due', tone: 'warn' } : { label: 'Nothing needs you', tone: 'ok' },
      note: ch.map(m => `${m === 'accommodation' ? 'Rooms' : 'Prasada'}: asked to change from ${stateWords(r.pending[m]!.from)} to ${stateWords(r.pending[m]!.to)}${r.pending[m]!.proposedBy === v.personId ? ' (you asked; a different officer decides)' : ''}`).join(' · ') || undefined,
      actions: ch.length && v.canDecide ? `<a class="button work-button" href="#temples-in-scope" data-section-link="temples-in-scope">Decide</a>` : '' };
  });
  const board = workBoard({ kicker: 'Rooms and prasada at your temples', attr: 'data-work-board="oversight"',
    lead: waiting ? 'A change is waiting for a decision.' : 'Totals for each temple. Guest names and phone numbers stay at the temple.',
    top: v.rows.length ? table({ caption: 'Temples you look after', head: ['Temple', 'Prasada', 'Coupons today', 'Served', 'Collected', 'Rooms', 'Asks'], numeric: [2, 3, 4], attrs: 'data-oversight-table', empty: '',
      rows: v.rows.map(r => { const ch = (['accommodation', 'prasada'] as const).filter(m => r.pending[m]);
        return [`<b data-oversight-card="${e(r.temple.id)}">${e(r.temple.name)}</b><br><small>${e(r.temple.registryCode)}</small>`, chip(stateWords(r.modules.prasada.state), 'neutral'),
          `${r.prasada.allocatedToday} of ${r.prasada.capacityToday}`, String(r.prasada.fulfilledToday), rupees(r.prasada.collectedMinor), chip(stateWords(r.modules.accommodation.state), 'neutral'),
          ch.length ? chip(ch.map(m => `Asks to ${stateWords(r.pending[m]!.to)} ${m === 'accommodation' ? 'rooms' : 'prasada'}`).join(', '), 'warn') + (v.canDecide ? ` <a href="#temples-in-scope" data-section-link="temples-in-scope">Decide</a>` : '') : r.accommodation.refundDueMinor ? chip(rupees(r.accommodation.refundDueMinor) + ' to refund', 'warn') : '—']; }) }) : '<p>No temples in your area have rooms or prasada yet.</p>',
    groups: [] });
  void cards;
  const details = section('Temples in scope', table({ caption: 'Accommodation and prasada by temple', head: ['Temple', 'Accommodation', 'Occupied tonight', 'Bookings', 'Collected', 'Refunds due', 'Prasada', 'Today issued / capacity', 'Collected'],
        rows, numeric: [4, 5, 8], empty: 'No temples in scope.', attrs: 'data-hospitality-oversight' }), { id: 'temples-in-scope' }) +
      section('Rules pending departmental confirmation', `<ul data-hospitality-pending>${v.pending.map(x => `<li><strong>${e(x.id)}</strong> ${e(x.rule)}</li>`).join('')}</ul>`);
  return drawer({ id: 'page-title', title: 'Accommodation and prasada oversight', subtitle: 'Temples you look after · ' + v.today + ' (IST)',
    close: '/ministry', back: '/ministry', backLabel: 'Overview',
    body: board + moreDetails(waiting ? 'Decide here: every temple, change requests and rules the department still has to confirm' : 'More details: every temple, change requests and rules the department still has to confirm',
      `<p class="note">Per-temple aggregates only: no guest details and no booking or coupon rows. Each module is activated per temple by a proposer and a different approver with jurisdiction.</p>` + details, waiting ? 'open' : '') });
}
export function hospitalityLineagePage(institution: string, chainOk: boolean, trace: ReturnType<typeof traceHospitality> | null, ref: string) {
  const lookup = `<form class="filters filters-inline" method="get" action="${hospitalityLineageUrl}" role="search"><label>Booking or coupon number <input name="ref" value="${e(ref)}" required maxlength="80" spellcheck="false"></label><button type="submit">Trace</button></form>`;
  const rows = ((trace?.events ?? []) as EvidenceEvent[]).map(x => [String(x.seq), e(ist(x.at)), `<code>${e(x.action)}</code>`, x.outcome === 'allowed' ? chip('allowed', 'ok') : chip(x.outcome + (x.reason ? ': ' + x.reason : ''), 'danger'), e(x.actor), e(x.role ?? '')]);
  return drawer({ id: 'page-title', title: 'Accommodation and prasada lineage', subtitle: institution, close: '/audit', back: '/audit', backLabel: 'Audit evidence',
    body: lookup + `<p data-chain="${chainOk ? 'ok' : 'broken'}">${chainOk ? 'Chain verified.' : 'Chain verification failed.'}</p>` +
      (ref ? trace ? section(`Trail of ${trace.ref} (${trace.kind})`, table({ caption: 'Lineage', head: ['Seq', 'At', 'Action', 'Outcome', 'Actor', 'Role'], rows, empty: 'No events.', attrs: 'data-hospitality-trail' }))
        : '<p class="empty" data-hospitality-trail-empty>No booking or coupon with that number in your scope.</p>' : '') });
}

// ---- Setup paths (crew known): the same forms in the order the work happens, each step saying what exists already and who approves. ----
const priceApprovers = (crew: Crew) => peopleCards('Who approves prices', hospitalityRoles(crew.eoFinal).rateApprover, crew.people, { skipYou: true });
const listWords = (names: string[]) => names.length > 4 ? names.slice(0, 4).join(', ') + ` and ${names.length - 4} more` : names.join(', ');
function accommodationSetupPath(v: AccommodationView, crew: Crew, facilities: [string, string][], types: AccommodationView['roomTypes'], paid: [string, string][]) {
  const priced = (id: string) => v.currentRates.some(r => r.roomType === id && r.rate);
  const pending = (id: string) => v.rates.some(r => r.target === id && r.status === 'pending');
  const unpriced = paid.filter(([id]) => !priced(id));
  const steps: SetupStep[] = [];
  if (v.can.configure) {
    steps.push({ title: 'Add the guest house or building', done: facilities.length > 0, summary: facilities.length ? listWords(facilities.map(f => f[1])) : 'Where guests stay, for example Yatri Nivas.',
      body: form('/v1/accommodation/facilities', 'facility-create', input('name', 'Name of the building', 'required minlength="3" maxlength="80"') + input('location', 'Where it is', 'required minlength="3" maxlength="120"') +
        input('code', 'Short code (letters, numbers or -, e.g. YN-1)', 'required maxlength="24" pattern="[A-Za-z0-9\\-]{2,24}"'), 'Add building') });
    steps.push({ title: 'Add the kinds of rooms', done: types.length > 0, summary: types.length ? listWords(types.map(t => `${t.name} (${t.units})`)) : 'For example Double room, Dormitory bed.',
      body: facilities.length ? form('/v1/accommodation/room-types', 'roomtype-create', select('facility', 'Building', facilities) + input('name', 'Kind of room', 'required minlength="3" maxlength="80"') +
        input('units', 'How many rooms of this kind', 'type="number" min="1" max="500" required') + input('maxGuests', 'Guests per room', 'type="number" min="1" max="20" required') +
        select('charge', 'Do guests pay?', [['paid', 'Yes, a nightly price (approved before use)'], ['free', 'No, free']]) + input('code', 'Short code: 2 to 24 letters, digits or dashes, no spaces (e.g. DBL)', 'required maxlength="24" pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" title="2 to 24 letters, digits or dashes. No spaces." autocapitalize="characters" spellcheck="false" autocomplete="off"'), 'Add kind of room') : '<p>Add the building first.</p>' });
    steps.push({ title: 'Number each room', done: false, optional: true,
      summary: 'Room numbers (101, D1…) are added on the Housekeeping page, so cleaning can be tracked room by room.',
      body: `<p>Open Housekeeping, then More details, then “Register a room”.</p>${workButton('Open Housekeeping', '/temple/accommodation/housekeeping', { secondary: true, drawer: false })}` });
  }
  if (v.can.proposeRate && paid.length) steps.push({ title: 'Set the nightly prices', done: unpriced.length === 0,
    summary: unpriced.length ? `${unpriced.length} still without an approved price: ${listWords(unpriced.map(([id, n]) => n + (pending(id) ? ' (waiting for approval)' : '')))}` : 'Every paid kind of room has an approved price.',
    body: form('/v1/hospitality/rates', 'rate-propose', hidden('module', 'accommodation') + select('target', 'Kind of room', unpriced.length ? unpriced : paid) +
      input('amount', 'Price per room per night (₹)', 'inputmode="decimal" required') + input('effectiveFrom', 'From (IST)', `type="date" required value="${e(v.today)}"`) +
      input('reason', 'Why this price', 'minlength="5" maxlength="250" required value="Price for the new rooms."'), 'Send price for approval') +
      '<p class="work-hint">A different person approves the price. Until then this kind of room cannot be booked.</p>' + priceApprovers(crew) });
  if (v.can.configure && types.length) steps.push({ title: 'Change the number of rooms', done: false, optional: true, summary: 'When rooms are added, closed or rebuilt.',
    body: form('/v1/accommodation/room-types/update', 'roomtype-update', select('roomType', 'Kind of room', types.map(t => [t.id, `${t.name} (${t.units} rooms, ${t.maxGuests} guests)`])) +
      input('units', 'Rooms of this kind (leave empty: no change)', 'type="number" min="0" max="500"') + input('maxGuests', 'Guests per room (leave empty: no change)', 'type="number" min="1" max="20"') + reason('Why'), 'Save change') });
  if (v.can.configure && types.length) steps.push({ title: 'Hold rooms back for a festival or repairs', done: false, optional: true, summary: 'Held rooms cannot be booked. Someone else approves the hold.',
    body: form('/v1/accommodation/blocks', 'block-request', select('roomType', 'Kind of room', types.map(t => [t.id, t.name])) + input('from', 'From (IST)', 'type="date" required') +
      input('to', 'Until (IST, this day not included)', 'type="date" required') + input('units', 'How many rooms', 'type="number" min="1" required') + reason('Why'), 'Ask to hold rooms', true) +
      peopleCards('Who approves a hold', hospitalityRoles(crew.eoFinal).blockApprover, crew.people, { skipYou: true }) });
  return drawer({ id: 'accommodation-setup-title', title: 'Set up rooms and prices', subtitle: 'Do these in order. Each step shows what is already there.', close: accommodationUrl,
    body: setupSteps(steps) + needHelp(hospitalityRoles(crew.eoFinal).rateApprover, crew.people, 'If a step refuses or a price waits too long:') });
}
function prasadaSetupPath(v: PrasadaView, crew: Crew, offerings: PrasadaView['offerings'], paid: [string, string][]) {
  const approved = (id: string) => v.prices.some(p => p.offering === id && p.rate);
  const pending = (id: string) => v.rates.some(r => r.target === id && r.status === 'pending');
  const unpriced = paid.filter(([id]) => !approved(id));
  const steps: SetupStep[] = [];
  if (v.can.configure) steps.push({ title: 'Add what is served', done: offerings.length > 0, summary: offerings.length ? listWords(offerings.map(o => o.name)) : 'For example Anna dana meal, Laddu.',
    body: form('/v1/prasada/offerings', 'offering-create', input('name', 'Name', 'required minlength="3" maxlength="80"') + select('kind', 'Kind', [['prasada', 'Prasada'], ['meal', 'Meal (anna dana)']]) +
      input('unit', 'Given as (packet, plate…)', 'required minlength="2" maxlength="20"') + select('charge', 'Do devotees pay?', [['free', 'No, free'], ['paid', 'Yes (price approved before use)']]) +
      input('perReservationLimit', 'Most on one coupon', 'type="number" min="1" max="20" required value="2"') + input('code', 'Short code: 2 to 24 letters, digits or dashes, no spaces (e.g. LADDU or ANNA-1)', 'required maxlength="24" pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" title="2 to 24 letters, digits or dashes. No spaces." autocapitalize="characters" spellcheck="false" autocomplete="off"'), 'Add') });
  if (v.can.proposeRate && paid.length) steps.push({ title: 'Set the prices', done: unpriced.length === 0,
    summary: unpriced.length ? `${unpriced.length} still without an approved price: ${listWords(unpriced.map(([id, n]) => n + (pending(id) ? ' (waiting for approval)' : '')))}` : 'Every paid item has an approved price.',
    body: form('/v1/hospitality/rates', 'rate-propose', hidden('module', 'prasada') + select('target', 'Item', unpriced.length ? unpriced : paid) + input('amount', 'Price for one (₹)', 'inputmode="decimal" required') +
      input('effectiveFrom', 'From (IST)', `type="date" required value="${e(v.today)}"`) + input('reason', 'Why this price', 'minlength="5" maxlength="250" required value="Price for the counter."'), 'Send price for approval') +
      '<p class="work-hint">A different person approves the price. Until then coupons for it cannot be given.</p>' + priceApprovers(crew) });
  if ((v.can.configure || v.can.stock) && offerings.length) steps.push({ title: 'Add serving times for ' + (v.date === v.today ? 'today' : v.date), done: v.slots.length > 0,
    summary: v.slots.length ? listWords(v.slots.map(s => `${s.offeringName} ${s.start}–${s.end}`)) : 'When and how many can be served.',
    body: form('/v1/prasada/slots', 'slot-create', select('offering', 'Item', offerings.map(o => [o.id, o.name])) + input('date', 'Date (IST)', `type="date" required value="${e(v.date)}"`) +
      input('start', 'From', 'type="time" required') + input('end', 'Until', 'type="time" required') + input('capacity', 'How many can be served', 'type="number" min="1" required'), 'Add serving time') });
  if ((v.can.stock || v.can.configure) && v.slots.length) steps.push({ title: 'Change how many can be served, or close a serving time', done: false, optional: true, summary: 'When food runs short or more is cooked.',
    body: form('/v1/prasada/stock', 'slot-stock', select('slot', 'Serving time', v.slots.map(s => [s.id, `${s.offeringName} ${s.start}–${s.end} (room for ${s.capacity}, ${s.allocated} given)`])) +
      input('capacity', 'How many can be served (never below what is already given)', 'type="number" min="0"') + select('status', 'Serving time', [['open', 'Open'], ['closed', 'Closed (no new coupons)']]) + reason('Why'), 'Save') });
  return drawer({ id: 'prasada-setup-title', title: 'Items, prices and serving times', subtitle: 'Do these in order. Each step shows what is already there.', close: prasadaUrl, back: prasadaUrl, backLabel: 'Today',
    body: setupSteps(steps) + needHelp(hospitalityRoles(crew.eoFinal).rateApprover, crew.people, 'If a step refuses or a price waits too long:') });
}
