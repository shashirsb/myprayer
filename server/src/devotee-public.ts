// Pre-GCP batch 6: public devotee pages (no sign-in). Server-rendered forms whose script (assets/public/devotee.js) posts JSON to the public
// endpoints and shows only what they return. The pages carry no personal data. English wording; a Kannada version awaits departmental
// language review like the complaint page (GR-8).
import { escapeHtml as e } from './drawer.ts';
import { entitlementLabels } from './devotee-services-policy.ts';

const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
export function publicShell(title: string, templeName: string, body: string, refresh?: number) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${e(title)}</title>` +
    `<link rel="stylesheet" href="/public/devotee.css"></head><body${refresh ? ` data-refresh="${refresh}"` : ''}><header><p class="temple">${e(templeName)}</p><h1>${e(title)}</h1></header>` +
    `<main>${body}</main><script src="/public/devotee.js"></script></body></html>`;
}
export const publicForm = (name: string, endpoint: string, fields: string, button: string, result = '[data-result]') =>
  `<form data-public data-form="${e(name)}" data-endpoint="${e(endpoint)}" data-result="${e(result)}">${fields}<button type="submit">${e(button)}</button><p role="alert" data-form-error></p></form>`;
export const field = (label: string, name: string, attrs = '') => `<label>${e(label)} <input name="${e(name)}" ${attrs}></label>`;
export const hiddenField = (name: string, value = '') => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
const pilot = (source: string) => source === 'approved' ? '' : '<p class="note" data-policy-note>Pilot version: the booking limits and entitlements shown are proposals awaiting departmental approval (DS rules). Payments are simulated; no money moves.</p>';

type Availability = { temple: { registryCode: string; name: string }; date: string; open: boolean; closures?: { cause: string; reason: string; from: string; to: string; offerings?: string }[];
  prices?: { name: string; kind: string; description?: string; durationMinutes?: number; amountMinor: number; effectiveOn: string; upcoming: { effectiveOn: string; amountMinor: number }[] }[];
  rules: { maxPerBooking: number; groupMax: number; freeCategories: string[]; maxFreePerBooking: number; holdMinutes: number; childAgeLimit: number; proofAtGate: boolean; policy: string };
  slots: { slot: string; name: string; kind: string; start: string; end: string; remaining: number; onlineRemaining: number; amountMinor: number; waitlist?: boolean }[] };

// M03-01 / M03-04: the temple's public ticket page for one day: slots with places left, booking (paid, free entitlement and group places),
// payment through the simulator, status, ticket recovery and (when a slot is full) the waitlist.
export function ticketsPage(a: Availability, dates: string[], simulator: boolean) {
  const code = a.temple.registryCode, base = `/v1/public/temples/${encodeURIComponent(code)}/tickets`;
  const closures = (a.closures ?? []).map(c => `<p class="banner" data-closure="${e(c.from)}:${e(c.to)}">${c.offerings === 'some' ? 'Some offerings are closed' : 'Ticketing is closed'} from ${e(c.from)} to ${e(c.to)} (${e(c.cause)}): ${e(c.reason)}. Paid bookings on closed slots are refunded in full.</p>`).join('');
  const prices = a.prices?.length ? `<section><h2>Offerings and prices on ${e(a.date)}</h2><table data-prices><thead><tr><th>Offering</th><th>Per person</th><th>Approved price changes</th></tr></thead><tbody>` +
    a.prices.map(p => `<tr data-price="${e(p.name)}"><td>${e(p.name)}${p.description ? `<br><span class="muted">${e(p.description)}</span>` : ''}${p.durationMinutes ? `<br><span class="muted">About ${p.durationMinutes} minutes</span>` : ''}</td>` +
      `<td class="num" data-amount="${p.amountMinor}">${money(p.amountMinor)}<br><span class="muted">since ${e(p.effectiveOn)}</span></td><td>${p.upcoming.map(u => `<span data-upcoming="${e(u.effectiveOn)}:${u.amountMinor}">${money(u.amountMinor)} from ${e(u.effectiveOn)}</span>`).join('<br>') || '—'}</td></tr>`).join('') +
    '</tbody></table></section>' : '';
  const rows = a.slots.map(s => `<tr data-slot-row="${e(s.slot)}"><td><label><input type="radio" name="slot" value="${e(s.slot)}" form="book" ${s.onlineRemaining ? '' : 'disabled'}> ${e(s.name)}</label></td>` +
    `<td>${e(s.start)}–${e(s.end)}</td><td class="num" data-remaining="${s.remaining}">${s.remaining}</td><td class="num" data-online-remaining="${s.onlineRemaining}">${s.onlineRemaining}</td><td class="num">${money(s.amountMinor)}</td>` +
    `<td>${s.onlineRemaining ? '' : `<label><input type="radio" name="slot" value="${e(s.slot)}" form="waitlist"> Join waitlist</label>`}</td></tr>`).join('');
  const table = a.slots.length ? `<table data-slots><thead><tr><th>Offering</th><th>Time</th><th>Places left</th><th>Online places left</th><th>Per person</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
    : '<p data-no-slots>No open slots on this day.</p>';
  const freeFields = a.rules.freeCategories.length ? `<fieldset class="inline"><legend>Free places (up to ${a.rules.maxFreePerBooking}${a.rules.proofAtGate ? '; proof is checked at the gate' : ''})</legend>` +
    a.rules.freeCategories.map(c => `<label>${e(entitlementLabels.find(([k]) => k === c)?.[1] ?? c)}${c === 'child' ? ` (under ${a.rules.childAgeLimit})` : ''} <input name="free.${e(c)}" type="number" min="0" max="10" value="0" data-number></label>`).join('') + '</fieldset>' : '';
  const book = `<form id="book" data-public data-form="book" data-endpoint="${e(base)}/book" data-result="[data-result]">${hiddenField('requestKey')}` +
    `<p class="hint">Choose a slot above. Up to ${a.rules.maxPerBooking} places per booking; groups up to ${a.rules.groupMax} with a group leader. Unpaid places return after ${a.rules.holdMinutes} minutes.</p>` +
    `<label>Paid places <input name="paid" type="number" min="0" max="${a.rules.groupMax}" value="1" data-number></label>${freeFields}` +
    `<p class="check"><label><input type="checkbox" name="group"> This is a group booking</label></p>${field('Group leader (for group bookings)', 'leader', 'maxlength="80" autocomplete="off"')}` +
    `${field('Mobile number (to find your ticket again)', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required autocomplete="tel"')}` +
    `<p class="check"><label><input type="checkbox" name="consent"> Send me SMS updates about this booking (optional)</label></p>` +
    `<button type="submit">Book</button><p role="alert" data-form-error></p></form>`;
  const pay = simulator ? publicForm('pay', base + '/pay', hiddenField('booking') + '<p class="hint">Local payment simulator (no money moves).</p>', 'Pay (simulated)') : '';
  const status = publicForm('status', base + '/status', hiddenField('booking'), 'Refresh status');
  const recover = publicForm('recover', base + '/recover', field('Booking number', 'number', 'required autocomplete="off" placeholder="TR-…/WEB/000001"') +
    field('Mobile number used', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required autocomplete="tel"'), 'Find my ticket', '[data-recovered]');
  const waitlist = `<form id="waitlist" data-public data-form="waitlist" data-endpoint="/v1/public/temples/${e(encodeURIComponent(code))}/waitlist/join" data-result="[data-waitlisted]">${hiddenField('requestKey')}` +
    `<p class="hint">When a slot is full you may wait for returned places. You will be offered them in order.</p><label>Places <input name="quantity" type="number" min="1" max="${a.rules.maxPerBooking}" value="1" data-number></label>` +
    `${field('Mobile number', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required')}<button type="submit">Join waitlist</button><p role="alert" data-form-error></p></form>`;
  const wl = `/v1/public/temples/${encodeURIComponent(code)}/waitlist`;
  const phoneAgain = field('Mobile number used', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required autocomplete="tel"');
  const waitFollow = '<p class="hint">Check your place with the mobile number you gave. When places are offered to you, take them before the offer ends; they then pass to the next devotee.</p>' +
    publicForm('waitlist-status', wl + '/status', hiddenField('entry') + phoneAgain, 'Check my place', '[data-waitlisted]') +
    publicForm('waitlist-accept', wl + '/accept', hiddenField('entry') + hiddenField('requestKey') + phoneAgain, 'Take the offered places', '[data-result]') +
    publicForm('waitlist-leave', wl + '/leave', hiddenField('entry') + phoneAgain, 'Leave the waitlist', '[data-waitlisted]');
  const days = dates.map(d => d === a.date ? `<strong>${e(d)}</strong>` : `<a href="?date=${e(d)}">${e(d)}</a>`).join(' · ');
  return publicShell('Darshan and seva tickets', a.temple.name,
    pilot(a.rules.policy) + closures + `<p data-days>${days}</p>` +
    prices + `<section><h2>Slots on ${e(a.date)}</h2>${a.open ? table : '<p class="banner" data-closed>Online booking is not open at this temple right now. Please book at the counter.</p>'}</section>` +
    (a.open ? `<section><h2>Book</h2>${book}<div data-result hidden></div>${pay}${status}</section>` : '') +
    `<section><h2>Waitlist for a full slot</h2>${waitlist}<div data-waitlisted hidden></div>${waitFollow}</section>` +
    `<section><h2>Find my ticket</h2>${recover}<div data-recovered hidden></div></section>`);
}

// M03-04 / M14-01: public call-out display (token numbers and desks only), refreshed every 5 seconds.
type Display = { temple: { registryCode: string; name: string }; area: string; day: string; priority: boolean; called: { number: string; desk: string; status: string }[]; serving?: { number: string; start: string }[];
  waiting: { general: number; assisted: number; nextGeneral: string | null; nextAssisted: string | null } };
export function queueDisplayPage(d: Display) {
  const now = d.called[0];
  const rows = d.called.map(c => `<tr data-called="${e(c.number)}"><td class="token">${e(c.number)}</td><td>${e(c.desk)}</td></tr>`).join('');
  return publicShell(d.area === 'tickets' ? 'Ticket counter queue' : 'Amenity desks queue', d.temple.name,
    (now ? `<p class="callout" data-now="${e(now.number)}">Now calling <strong>${e(now.number)}</strong> at ${e(now.desk)}</p>` : '<p class="callout" data-now="">No token called yet today.</p>') +
    `<table data-callouts><thead><tr><th>Token</th><th>Desk</th></tr></thead><tbody>${rows}</tbody></table>` +
    `<p data-waiting="${d.waiting.general}:${d.waiting.assisted}">Waiting: ${d.waiting.general} general${d.waiting.nextGeneral ? ' (next ' + e(d.waiting.nextGeneral) + ')' : ''}, ${d.waiting.assisted} assisted${d.waiting.nextAssisted ? ' (next ' + e(d.waiting.nextAssisted) + ')' : ''}.` +
    (d.priority ? ' Assisted tokens (A-) are called first.' : '') + '</p>' +
    (d.serving ? (d.serving.length ? `<h2>Tonsure appointments being served</h2><p data-serving="${e(d.serving.map(x => x.number).join(','))}">${d.serving.map(x => `<span class="token">${e(x.number)}</span> (${e(x.start)})`).join(', ')}</p>` : '<p data-serving="">No tonsure appointment being served now.</p>') : '') +
    '<p class="note">The display shows token and appointment numbers only.</p>', 5);
}

// M05-01: the temple's public giving page: e-hundi and designated funds, pledges and sponsorships, paid through the local simulator.
type GivingInfo = { temple: { registryCode: string; name: string }; open: boolean; funds: { id: string; name: string; kind: string }[];
  rules: { minRupees: number; maxRupees: number; pledgeMaxInstalments: number; policy: string }; sponsorshipKinds: { kind: string; label: string }[]; taken: { kind: string; on: string }[]; simulator: boolean };
export function givingPage(g: GivingInfo) {
  const base = `/v1/public/temples/${encodeURIComponent(g.temple.registryCode)}/giving`;
  const fundSelect = `<label>Fund <select name="fund">${g.funds.map(f => `<option value="${e(f.id)}">${e(f.name)}</option>`).join('')}</select></label>`;
  const donor = field('Your name (printed masked on lists)', 'name', 'maxlength="80" autocomplete="name"') + '<p class="check"><label><input type="checkbox" name="anonymous"> Give anonymously</label></p>';
  const amount = (label: string, name = 'amount') => field(`${label} (₹${g.rules.minRupees} to ₹${g.rules.maxRupees})`, name, `type="number" min="${g.rules.minRupees}" max="${g.rules.maxRupees}" required data-number`);
  const phone = field('Mobile number', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required autocomplete="tel"');
  const give = publicForm('give', base + '/give', hiddenField('requestKey') + fundSelect + amount('Amount in rupees') + donor, 'Give');
  const pledge = publicForm('pledge', base + '/pledge', hiddenField('requestKey') + fundSelect + amount('Total promised', 'total') +
    field(`Monthly parts (2 to ${g.rules.pledgeMaxInstalments})`, 'instalments', `type="number" min="2" max="${g.rules.pledgeMaxInstalments}" value="3" data-number`) + phone + donor, 'Make a pledge', '[data-pledged]');
  const pledgePay = publicForm('pledge-pay', base + '/pledge-pay', field('Pledge number', 'number', 'required autocomplete="off"') + phone + donor, 'Pay the next part');
  const sponsor = g.sponsorshipKinds.length ? publicForm('sponsor', base + '/sponsor', hiddenField('requestKey') +
    `<label>Sponsorship <select name="kind">${g.sponsorshipKinds.map(k => `<option value="${e(k.kind)}">${e(k.label)}</option>`).join('')}</select></label>` +
    field('Date', 'on', 'type="date" required') + amount('Amount in rupees') + phone + donor, 'Book the sponsorship') +
    (g.taken.length ? `<p class="hint" data-taken>Dates already taken: ${g.taken.map(t => e(t.kind + ' ' + t.on)).join(', ')}</p>` : '') : '';
  const pay = g.simulator ? publicForm('giving-pay', base + '/pay', hiddenField('intent') + '<p class="hint">Local payment simulator (no money moves).</p>', 'Pay (simulated)') : '';
  const status = publicForm('giving-status', base + '/status', hiddenField('intent'), 'Refresh status');
  const pilotNote = g.rules.policy === 'approved' ? '' : '<p class="note" data-policy-note>Pilot version: the amounts and kinds shown are proposals awaiting departmental approval (rule DS-7). Payments are simulated; no money moves.</p>';
  return publicShell('Give online', g.temple.name, pilotNote + (g.open ? `<section><h2>Give to a fund</h2>${give}<div data-result hidden></div>${pay}${status}</section>` +
    `<section><h2>Pledge in monthly parts</h2>${pledge}<div data-pledged hidden></div>${pledgePay}</section>` + (sponsor ? `<section><h2>Sponsor</h2>${sponsor}</section>` : '')
    : '<p class="banner" data-closed>Online giving is not open at this temple right now. Please give at the counter.</p>'));
}

type StaysInfo = { temple: { registryCode: string; name: string };
  rooms: { from: string; roomTypes: { id: string; name: string; facility: string; maxGuests: number; charge: string; rateMinor: number | null; nights: { date: string; available: number }[] }[] } | null;
  meals: { date: string; slots: { slot: string; offering: string; unit: string; charge: string; priceMinor: number | null; window: string; remaining: number; perCouponLimit: number }[] } | null;
  rules: { maxNights: number; maxRooms: number; maxCoupons: number; notices: boolean; policy: string }; simulator: boolean };

// M06-01: the temple's public stay and prasada page: room availability for seven nights, room booking, prasada coupons for a day, simulated
// payment and status (booking id kept in the page; status needs the same mobile number).
export function staysPage(s: StaysInfo) {
  const base = `/v1/public/temples/${encodeURIComponent(s.temple.registryCode)}/stays`;
  const phone = field('Mobile number', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required autocomplete="tel"');
  const consent = s.rules.notices ? '<p class="check"><label><input type="checkbox" name="consent"> Send me an SMS when it is confirmed (you can unsubscribe any time)</label></p>' : '';
  const pay = (kind: 'booking' | 'coupon', result: string) => (s.simulator ? publicForm('stays-pay-' + kind, base + '/pay', hiddenField(kind) + phone + '<p class="hint">Local payment simulator (no money moves).</p>', 'Pay (simulated)', result) : '') +
    publicForm('stays-status-' + kind, base + '/status', hiddenField(kind) + phone, 'Refresh status', result) +
    (kind === 'booking' ? publicForm('stays-late', base + '/late', hiddenField(kind) + phone + field('Arriving late today, by (HH:MM)', 'arrivalBy', 'type="time" required'), 'Tell the temple', result) : '');
  let rooms = '<p class="banner" data-rooms-closed>Online room booking is not open at this temple. Please book at the front desk.</p>';
  if (s.rooms) {
    const days = s.rooms.roomTypes[0]?.nights.map(n => n.date) ?? [];
    const grid = `<table data-rooms><thead><tr><th>Room type</th><th>Per night</th>${days.map(d => `<th>${e(d.slice(5))}</th>`).join('')}</tr></thead><tbody>` +
      s.rooms.roomTypes.map(t => `<tr data-room-type="${e(t.name)}"><td>${e(t.name)}<br><span class="muted">${e(t.facility)}, up to ${t.maxGuests} guests</span></td><td>${t.charge === 'free' ? 'Free' : t.rateMinor === null ? 'Not available' : money(t.rateMinor)}</td>` +
        t.nights.map(n => `<td>${n.available}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
    const form = publicForm('stays-room', base + '/book-room', hiddenField('requestKey') +
      `<label>Room type <select name="roomType">${s.rooms.roomTypes.map(t => `<option value="${e(t.id)}">${e(t.name)}</option>`).join('')}</select></label>` +
      field('Check-in', 'checkIn', `type="date" required min="${e(s.rooms.from)}"`) + field('Check-out', 'checkOut', 'type="date" required') +
      field(`Rooms (up to ${s.rules.maxRooms})`, 'rooms', `type="number" min="1" max="${s.rules.maxRooms}" value="1" data-number`) + field('Guests', 'guests', 'type="number" min="1" value="1" data-number') +
      field('Guest name', 'name', 'required maxlength="80" autocomplete="name"') + phone + consent, 'Book the room', '[data-room-result]');
    rooms = grid + `<p class="hint">Up to ${s.rules.maxNights} nights. Please bring a photo identity at check-in.</p>` + form + '<div data-room-result hidden></div>' + pay('booking', '[data-room-result]');
  }
  let meals = '<p class="banner" data-meals-closed>Online prasada coupons are not available at this temple today.</p>';
  if (s.meals && s.meals.slots.length) {
    const form = publicForm('stays-meal', base + '/book-meal', hiddenField('requestKey') +
      `<label>Prasada <select name="slot">${s.meals.slots.map(m => `<option value="${e(m.slot)}" data-meal="${e(m.offering)}">${e(m.offering + ' ' + m.window + ' (' + m.remaining + ' left, ' + (m.charge === 'free' ? 'free' : m.priceMinor === null ? 'not available' : money(m.priceMinor) + ' each') + ')')}</option>`).join('')}</select></label>` +
      field(`Quantity (up to ${s.rules.maxCoupons})`, 'quantity', `type="number" min="1" max="${s.rules.maxCoupons}" value="1" required data-number`) + phone + consent, 'Get the coupon', '[data-meal-result]');
    meals = `<p class="hint">For ${e(s.meals.date)}.</p>` + form + '<div data-meal-result hidden></div>' + pay('coupon', '[data-meal-result]');
  }
  return publicShell('Stay and prasada', s.temple.name, pilot(s.rules.policy) + `<section><h2>Rooms</h2>${rooms}</section><section><h2>Prasada coupons</h2>${meals}</section>`);
}

// M14-01: public pre-booking of tonsure appointments and vehicle services.
type AmenityInfo = { temple: { registryCode: string; name: string }; day: string; open: boolean; halls: { id: string; name: string; location: string; slots: { start: string; free: number }[] }[];
  services: { id: string; name: string; vehicleClasses: string[]; amountMinor: number; left: number }[]; rules: { maxPersons: number; lastDay: string; notices: boolean; policy: string } };
export function amenityBookingPage(a: AmenityInfo) {
  const base = `/v1/public/temples/${encodeURIComponent(a.temple.registryCode)}/amenity-booking`;
  const phone = field('Mobile number', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required autocomplete="tel"');
  const consent = a.rules.notices ? '<p class="check"><label><input type="checkbox" name="consent"> Send me an SMS confirmation (you can unsubscribe any time)</label></p>' : '';
  const name = field('Name', 'devoteeName', 'required maxlength="80" autocomplete="name"');
  const tonsure = a.halls.map(h => `<section data-hall="${e(h.name)}"><h2>Tonsure: ${e(h.name)}</h2><p class="hint">${e(h.location)}. Places free on ${e(a.day)}: ${h.slots.map(s => `<span data-slot-free="${e(s.start)}:${s.free}">${e(s.start)} (${s.free})</span>`).join(', ') || 'none'}.</p>` +
    publicForm('amenity-tonsure', base + '/tonsure', hiddenField('requestKey') + hiddenField('point', h.id) + hiddenField('day', a.day) +
      `<label>Time <select name="start">${h.slots.filter(s => s.free > 0).map(s => `<option value="${e(s.start)}">${e(s.start)}</option>`).join('')}</select></label>` +
      field(`Persons (up to ${a.rules.maxPersons})`, 'persons', `type="number" min="1" max="${a.rules.maxPersons}" value="1" required data-number`) + name + phone + consent, 'Book the appointment') + '</section>').join('');
  const vehicle = a.services.map(v => `<section data-service="${e(v.name)}"><h2>${e(v.name)}</h2><p class="hint">${v.left} place(s) left on ${e(a.day)}${v.amountMinor ? ', ' + money(v.amountMinor) + ' paid at the counter' : ', free'}.</p>` +
    publicForm('amenity-vehicle', base + '/vehicle', hiddenField('requestKey') + hiddenField('service', v.id) + hiddenField('day', a.day) +
      `<label>Vehicle <select name="vehicleClass">${v.vehicleClasses.map(c => `<option value="${e(c)}">${e(c)}</option>`).join('')}</select></label>` +
      field('Registration number', 'plate', 'required maxlength="12" autocomplete="off"') + name + phone + consent, 'Book the service') + '</section>').join('');
  const status = '<section><h2>Your booking</h2>' + publicForm('amenity-status', base + '/status', hiddenField('booking') + phone, 'Refresh status') + '</section>';
  const days = `<p><a href="/temples/${encodeURIComponent(a.temple.registryCode)}/queue?area=amenities">Call-out display</a></p>`;
  return publicShell('Tonsure and vehicle services', a.temple.name, pilot(a.rules.policy) + (a.open && (tonsure || vehicle) ? tonsure + vehicle + '<div data-result hidden></div>' + status
    : '<p class="banner" data-closed>Online pre-booking is not open at this temple right now. Please book at the counter.</p>') + days);
}
