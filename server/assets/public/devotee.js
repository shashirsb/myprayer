// Public devotee pages (pre-GCP batch 6: tickets, giving, stays and meals, amenity pre-booking, call-out display). Each form posts its fields
// as JSON to its own endpoint and shows only what the server returns. Field names with a dot nest ("free.child" -> {free: {child}}); a
// checkbox group whose name ends in "[]" becomes a list. The request key stays the same until the server confirms, so a retried submission
// (network error, double click) is idempotent. A result carrying `booking` (or `intent`) fills the hidden field of the follow-up forms
// (pay, status) on the same page. A QR image arrives as server-built SVG markup and is placed as is.
const newKey = () => 'pub-' + (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const el = (tag, text, attrs = {}) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const money = paise => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
function body(form) {
  const out = {};
  const put = (name, value) => {
    const parts = name.split('.');
    let at = out;
    for (const p of parts.slice(0, -1)) at = at[p] ??= {};
    at[parts.at(-1)] = value;
  };
  for (const f of form.elements) {
    if (!f.name || f.matches(':disabled') || f.type === 'submit' || (f.name === 'leader' && f.closest('label')?.hidden)) continue;
    if (f.name.endsWith('[]')) { const n = f.name.slice(0, -2); out[n] ??= []; if (f.checked) out[n].push(f.value); continue; }
    if (f.type === 'checkbox') { put(f.name, f.checked); continue; }
    if (f.type === 'radio') { if (f.checked) put(f.name, f.value); continue; }
    if (f.value !== '') put(f.name, f.dataset.number !== undefined ? Number(f.value) : f.value);
  }
  return out;
}
const labels = { persons: 'Persons', vehicleClass: 'Vehicle class', sponsorship: 'Sponsorship', instalment: 'Instalment', offerExpiresAt: 'Accept before', number: 'Booking number', status: 'Status', offering: 'Offering', date: 'Date', start: 'Starts', end: 'Ends', quantity: 'Places', paidCount: 'Paid places',
  amountMinor: 'Amount', expiresAt: 'Pay before', receiptNumber: 'Ticket number', reason: 'Reason', position: 'Place in the waitlist', token: 'Token', fund: 'Fund',
  nights: 'Nights', rooms: 'Rooms', coupons: 'Coupons', from: 'From', to: 'To', service: 'Service', callback: 'Payment', receipt: 'Receipt', instalments: 'Instalments', kind: 'Kind',
  roomType: 'Room type', facility: 'Guest house', checkIn: 'Check-in', checkOut: 'Check-out', guests: 'Guests', window: 'Time', paid: 'Paid', lateBy: 'Arriving by', upi: 'Pay by UPI', deity: 'Deity', days: 'Days', holdUntil: 'Held until', paymentStatus: 'Payment', amountDueMinor: 'Due at the temple', paymentNote: 'Note' };
function render(box, result) {
  const dl = el('dl');
  const numberLabel = result.entry ? 'Waitlist number' : result.intent ? 'Payment reference' :
    result.pledge ? 'Pledge number' : result.coupon ? 'Coupon number' : 'Booking number';
  for (const [k, label] of Object.entries(labels)) {
    if (result[k] === undefined || result[k] === null || typeof result[k] === 'object') continue;
    if (k === 'expiresAt' && (result.booking || result.intent) && result.status !== 'awaiting_payment') continue;
    const v = k.endsWith('Minor') ? money(result[k]) : k.endsWith('At') ? new Date(result[k]).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : String(result[k]);
    dl.append(el('dt', k === 'number' ? numberLabel : label), el('dd', k === 'status' ? v.replaceAll('_', ' ') : v, { ['data-' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())]: String(result[k]) }));
  }
  if (Array.isArray(result.free) && result.free.length) dl.append(el('dt', 'Free places'), el('dd', result.free.map(f => f.category + ' × ' + f.count).join(', '), { 'data-free': '' }));
  // The sankalpa details the devotee gave, shown back so they can check them (text only).
  const sk = result.sankalpa;
  if (sk && typeof sk === 'object') {
    const lines = [sk.name, sk.gothra && 'Gothra: ' + sk.gothra, sk.nakshatra && 'Nakshatra: ' + sk.nakshatra, sk.rashi && 'Rashi: ' + sk.rashi,
      ...(sk.unknown ?? []).map(f => f[0].toUpperCase() + f.slice(1) + ': not known'), sk.family?.length && 'With: ' + sk.family.join(', ')].filter(Boolean);
    dl.append(el('dt', 'Sankalpa'), el('dd', lines.join(' · '), { 'data-sankalpa-shown': '' }));
  }
  const parts = [dl];
  // Plain words for the three things a devotee most needs to be told: it failed, it is held, it ran out.
  const plain = result.callback && result.callback !== 'booked' && result.status === 'awaiting_payment' ? 'Payment did not go through. No money was taken. You can pay again below, or book again.' :
    result.status === 'awaiting_payment' && (result.booking || result.number) ? 'Your places are held. Pay before the time shown, or they go back for others.' :
    result.paymentStatus === 'due_at_temple' ? 'Your days are held, but you have not paid yet. Pay at the temple counter before the held-until time, or the days are released.' :
    result.serviceCancelled ? 'The temple has cancelled this service. Your payment will be refunded in full; the temple will confirm the refund.' :
    result.status === 'expired' ? 'These places were not paid for in time and have been released. Please book again.' : '';
  if (plain) parts.unshift(el('p', plain, { 'data-plain-status': '', role: 'status', class: 'plain-status' }));
  if (Array.isArray(result.schedule)) {
    const list = el('ol');
    for (const part of result.schedule) list.append(el('li', money(part.amountMinor) + ' · ' + part.dueOn + ' · ' + part.status));
    parts.push(el('h3', 'Instalments'), list);
  }
  if (result.qrSvg) { const fig = el('figure', undefined, { class: 'qr', 'data-qr': '' }); fig.innerHTML = result.qrSvg; parts.push(fig); }
  box.replaceChildren(...parts);
  box.hidden = false;
}
// The receipt returned by the server remains authoritative.
function ticketEstimate(root) {
  const book = root.querySelector('#book[data-form="book"]');
  if (!book) return;
  const estimate = book.querySelector('[data-estimate]');
  const group = book.elements.namedItem('group'), leader = book.elements.namedItem('leader');
  const refresh = () => {
    leader.closest('label').hidden = !group.checked;
    const slot = root.querySelector('input[form="book"]:checked');
    // The sankalpa block of the chosen offering only (its fields are not sent for any other).
    for (const fs of book.querySelectorAll('[data-sankalpa-for]')) { const on = !!slot && fs.dataset.sankalpaFor === slot.value; fs.hidden = !on; fs.disabled = !on; }
    const count = book.elements.namedItem('paid').valueAsNumber;
    estimate.textContent = !slot ? 'Select a slot to see the estimated total.' :
      !Number.isSafeInteger(count) || count < 0 || count > Number(book.elements.namedItem('paid').max) ? 'Check the number of paid places.' :
      'Estimated total · ' + money(Number(slot.dataset.priceMinor) * count);
  };
  // "I do not know" clears the field and stops it being required.
  book.addEventListener('change', event => {
    const box = event.target;
    if (!(box instanceof HTMLInputElement) || !box.dataset.unknownFor) return;
    const input = book.elements.namedItem(box.dataset.unknownFor);
    if (box.checked) { input.value = ''; input.removeAttribute('required'); } else if (input.hasAttribute('data-required')) input.setAttribute('required', '');
    input.disabled = box.checked;
  });
  root.addEventListener('input', refresh);
  refresh();
}
const ticketPage = document.querySelector('.ticket-page');
if (ticketPage) ticketEstimate(ticketPage);
function updateTicketActions(form, box, result) {
  const actions = ticketPage.querySelector('[data-wait-actions]');
  if (actions && result.entry) {
    actions.hidden = !['waiting', 'offered'].includes(result.status);
    actions.querySelector('[data-form="waitlist-accept"]').hidden = result.status !== 'offered';
  }
  if (actions && form.dataset.form === 'waitlist-accept') {
    actions.hidden = true;
    ticketPage.querySelector('[data-waitlisted]').hidden = true;
  }
  if (box.matches('[data-result]')) {
    for (const pay of ticketPage.querySelectorAll('[data-form="pay"],[data-form="pay-upi"]')) pay.hidden = result.status !== 'awaiting_payment' || (!!result.upi && pay.dataset.form === 'pay-upi');
  }
}
// Keep local defaults and limits in sync with the selected service.
function serviceFields(root) {
  const day = root.querySelector('[data-service-date]');
  if (day) {
    const note = root.querySelector('[data-date-note]');
    const syncDay = () => {
      const changed = day.value !== day.defaultValue;
      note.hidden = !changed;
      for (const form of root.querySelectorAll('form[data-public]:not(.service-result form)')) {
        form.toggleAttribute('data-date-stale', changed);
        const button = form.querySelector('button[type=submit]');
        if (button && !form.hasAttribute('aria-busy')) button.disabled = changed;
      }
    };
    day.addEventListener('input', syncDay);
    day.addEventListener('change', syncDay);
    syncDay();
  }
  for (const check of root.querySelectorAll('input[name=anonymous]')) {
    const name = check.form.elements.namedItem('name');
    const sync = () => {
      name.disabled = check.checked;
      name.required = !check.checked;
      name.minLength = 2;
    };
    check.addEventListener('change', sync);
    sync();
  }
  for (const select of root.querySelectorAll('select:has(option[data-limit])')) {
    const amount = select.form.querySelector('[name=persons],[name=quantity]');
    const sync = () => { amount.max = select.selectedOptions[0].dataset.limit; };
    select.addEventListener('change', sync);
    sync();
  }
  const arrival = root.querySelector('[data-max-nights]');
  if (arrival) {
    const departure = arrival.form.elements.namedItem('checkOut');
    const sync = () => {
      if (!arrival.value) { departure.min = departure.max = ''; return; }
      const after = n => new Date(arrival.valueAsNumber + n * 86400000).toISOString().slice(0, 10);
      departure.min = after(1);
      departure.max = after(Number(arrival.dataset.maxNights));
    };
    arrival.addEventListener('change', sync);
    sync();
  }
}
const services = document.querySelector('.service-page');
if (services) {
  serviceFields(services);
  const day = services.querySelector('[data-service-date]');
  services.querySelector('[data-show-day]')?.addEventListener('click', () => {
    if (day.reportValidity()) location.assign('?' + new URLSearchParams({ [day.dataset.serviceDate]: day.value }));
  });
}
function updateServiceActions(box, result) {
  const panel = box.closest('.service-result');
  if (panel) {
    panel.hidden = false;
    for (const pay of panel.querySelectorAll('[data-form="giving-pay"],[data-form^="stays-pay-"],[data-form="giving-upi"],[data-form^="stays-upi-"]'))
      pay.hidden = result.status !== 'awaiting_payment' || (!!result.upi && /upi/.test(pay.dataset.form));
    const late = panel.querySelector('[data-form="stays-late"]');
    if (late) late.hidden = result.status !== 'confirmed' || result.checkIn !== services.dataset.today;
  }
  if (result.pledge && result.number && !result.intent) {
    const number = services.querySelector('[data-form="pledge-pay"] [name=number]');
    if (number && !number.value) number.value = result.number;
  }
}
// Keep support codes on the element and give visitors a concrete correction.
const issues = {
  phone_required: ['Enter the 10-digit mobile number used for this service.', 'phone'],
  invalid_phone: ['Enter a 10-digit mobile number.', 'phone'],
  invalid_recovery: ['Check the booking number and the mobile number on your booking.', 'number'],
  no_match: ['The booking number and mobile number do not match. Check both and try again.', 'number'],
  recovery_locked: ['Ticket recovery is temporarily locked. Please try again later.'],
  booking_not_found: ['Check the mobile number used for this booking.', 'phone'],
  entry_not_found: ['Check the mobile number used to join the waitlist.', 'phone'],
  invalid_quantity: ['Check the number of places or coupons requested.', 'quantity', 'paid'],
  group_booking_required: ['Select group booking and enter the group leader’s name.', 'group'],
  group_leader_required: ['Enter the group leader’s name.', 'leader'],
  too_many_free_places: ['Reduce the free places to the limit shown above.', 'free.child', 'free.disabled'],
  escort_without_disabled: ['Each escort needs a corresponding disability entitlement.', 'free.escort'],
  donor_name_required: ['Enter the donor name or select anonymous giving.', 'name'],
  guest_name_required: ['Enter the guest’s full name.', 'name'],
  amount_out_of_range: ['Check the amount limits. For a pledge, each instalment must meet the minimum.', 'amount', 'total'],
  pledge_not_found: ['Check the pledge number and the mobile number used to create it.', 'number'],
  invalid_dates: ['Choose a check-out date after check-in.', 'checkOut'],
  arrival_in_past: ['Choose today or a future check-in date.', 'checkIn'],
  beyond_booking_window: ['Choose a check-in date closer to today.', 'checkIn'],
  guests_exceed_capacity: ['Choose more rooms or reduce the guest count to fit the room capacity.', 'guests'],
  invalid_registration: ['Check the vehicle registration number.', 'plate'],
  name_required: ['Enter the name of the person using this service.', 'devoteeName'],
  invalid_persons: ['Reduce the group size or choose a different time.', 'persons'],
  invalid_date: ['Choose a date within the available range.', 'on', 'checkIn'],
  too_many_nights: ['Shorten your stay to the maximum number of nights shown above.', 'checkOut'],
  too_many_rooms: ['Reduce the number of rooms to the limit shown above.', 'rooms'],
  deity_already_booked: ['The deity is already booked on one of these days. Choose other days.', 'from'],
  deity_not_online: ['This deity is not offered for online booking. Please book at the temple counter.', 'deity'],
  deity_not_found: ['Choose a deity from the list.', 'deity'], deity_paused: ['This deity cannot be booked just now.', 'deity'],
  invalid_from: ['Choose the first day of the visit.', 'from'], invalid_to: ['Choose a last day on or after the first day.', 'to'], visit_in_past: ['Choose today or a later day.', 'from'],
  visit_too_far_ahead: ['Choose days closer to today.', 'to'], too_many_days: ['Shorten the visit to the most days shown for this deity.', 'to'],
  invalid_name: ['Enter your name.', 'name'], invalid_devotee_phone: ['Enter a 10-digit mobile number.', 'phone'], invalid_address: ['Enter the house address where the deity will be taken.', 'address'],
  booking_not_found: ['Check the booking number and the mobile number used when booking.', 'number'],
  offer_expired: ['This offer has expired. Check your waitlist status.'],
  public_booking_closed: ['Online booking is closed. Please contact the temple counter.'],
  request_key_reused: ['A previous request used different details. Check its status before starting a new request.'],
};
function showIssue(form, error, code, status) {
  const unavailable = ['no_availability','rooms_not_ready','slot_full','slot_sold_out','slot_started','slot_in_the_past','slot_closed','online_share_full'].includes(code);
  const fallback = unavailable ? 'Availability has changed. Check the date and choose another time or a smaller quantity.' :
    status === 429 ? 'Too many attempts. Wait before trying again.' :
    !status || status >= 500 ? 'We could not confirm the result. Check the status or retry with the same details.' :
    'This request could not be completed. Check your details or contact the temple counter.';
  const [message, ...names] = Object.hasOwn(issues, code) ? issues[code] : [fallback];
  error.textContent = message;
  error.dataset.error = code;
  const field = names.map(name => form.elements.namedItem(name)).find(el => el && !el.disabled && el.getClientRects().length);
  const label = field?.closest('label');
  if (label) label.after(error);
  else form.append(error);
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-errormessage', error.id);
    field.focus();
  } else error.focus();
}
for (const [index, form] of document.querySelectorAll('form[data-public]').entries()) {
  const error = form.querySelector('[data-form-error]');
  error.id = 'public-error-' + index;
  error.tabIndex = -1;
  const clearIssue = () => {
    error.textContent = '';
    delete error.dataset.error;
    for (const field of form.querySelectorAll('[aria-errormessage]')) {
      field.removeAttribute('aria-invalid');
      field.removeAttribute('aria-errormessage');
    }
  };
  form.addEventListener('input', clearIssue);
  const key = form.querySelector('input[name=requestKey]');
  if (key) key.value = newKey();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (form.hasAttribute('aria-busy')) return;
    if (form.hasAttribute('data-date-stale')) { services.querySelector('[data-show-day]').focus(); return; }
    const button = form.querySelector('button[type=submit]');
    const box = document.querySelector(form.dataset.resultTarget ?? '[data-result]');
    clearIssue();
    form.setAttribute('aria-busy', 'true');
    button.disabled = true;
    try {
      const response = await fetch(form.dataset.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body(form)) });
      const result = await response.json();
      if (!response.ok) { showIssue(form, error, result.error ?? 'failed', response.status); return; }
      render(box, result);
      if (ticketPage) updateTicketActions(form, box, result);
      if (services) updateServiceActions(box, result);
      for (const id of ['booking', 'coupon', 'intent', 'entry', 'pledge']) if (result[id] && !(ticketPage && id === 'booking' && !box.matches('[data-result]'))) for (const f of document.querySelectorAll(`input[type=hidden][name=${id}]`)) f.value = result[id];
      if (key) key.value = newKey();
      box.tabIndex = -1;
      box.focus({ preventScroll: true });
      box.scrollIntoView({ block: 'nearest' });
    } catch { showIssue(form, error, 'unconfirmed', 0); }
    finally {
      form.removeAttribute('aria-busy');
      button.disabled = form.hasAttribute('data-date-stale');
    }
  });
}
// Call-out display: refresh every 5 seconds (server-rendered page; no personal data on it).
if (document.body.dataset.refresh) setTimeout(() => location.reload(), Number(document.body.dataset.refresh) * 1000);
