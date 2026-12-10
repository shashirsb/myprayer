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
    if (!f.name || f.type === 'submit') continue;
    if (f.name.endsWith('[]')) { const n = f.name.slice(0, -2); out[n] ??= []; if (f.checked) out[n].push(f.value); continue; }
    if (f.type === 'checkbox') { put(f.name, f.checked); continue; }
    if (f.type === 'radio') { if (f.checked) put(f.name, f.value); continue; }
    if (f.value !== '') put(f.name, f.dataset.number !== undefined ? Number(f.value) : f.value);
  }
  return out;
}
const labels = { number: 'Booking number', status: 'Status', offering: 'Offering', date: 'Date', start: 'Starts', end: 'Ends', quantity: 'Places', paidCount: 'Paid places',
  amountMinor: 'Amount', expiresAt: 'Pay before', receiptNumber: 'Ticket number', reason: 'Reason', position: 'Place in the waitlist', token: 'Token', fund: 'Fund',
  nights: 'Nights', rooms: 'Rooms', coupons: 'Coupons', from: 'From', to: 'To', service: 'Service', callback: 'Payment', receipt: 'Receipt', instalments: 'Instalments', kind: 'Kind',
  roomType: 'Room type', facility: 'Guest house', checkIn: 'Check-in', checkOut: 'Check-out', guests: 'Guests', window: 'Time', paid: 'Paid', lateBy: 'Arriving by' };
function render(box, result) {
  const dl = el('dl');
  for (const [k, label] of Object.entries(labels)) {
    if (result[k] === undefined || result[k] === null || typeof result[k] === 'object') continue;
    const v = k.endsWith('Minor') ? money(result[k]) : k.endsWith('At') ? new Date(result[k]).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : String(result[k]);
    dl.append(el('dt', label), el('dd', v, { ['data-' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase())]: String(result[k]) }));
  }
  if (Array.isArray(result.free) && result.free.length) dl.append(el('dt', 'Free places'), el('dd', result.free.map(f => f.category + ' × ' + f.count).join(', '), { 'data-free': '' }));
  const parts = [dl];
  if (result.qrSvg) { const fig = el('figure', undefined, { class: 'qr', 'data-qr': '' }); fig.innerHTML = result.qrSvg; parts.push(fig); }
  box.replaceChildren(...parts);
  box.hidden = false;
}
for (const form of document.querySelectorAll('form[data-public]')) {
  const key = form.querySelector('input[name=requestKey]');
  if (key) key.value = newKey();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const error = form.querySelector('[data-form-error]'), button = form.querySelector('button[type=submit]');
    const box = document.querySelector(form.dataset.result ?? '[data-result]');
    error.textContent = ''; button.disabled = true;
    try {
      const response = await fetch(form.dataset.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body(form)) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) { error.textContent = result.error ?? 'It could not be sent. Please try again.'; error.dataset.error = result.error ?? 'failed'; return; }
      render(box, result);
      for (const id of ['booking', 'coupon', 'intent', 'entry', 'pledge']) if (result[id]) for (const f of document.querySelectorAll(`input[type=hidden][name=${id}]`)) f.value = result[id];
      if (key) key.value = newKey();
    } catch { error.textContent = 'It could not be sent. Please try again.'; }
    finally { button.disabled = false; }
  });
}
// Call-out display: refresh every 5 seconds (server-rendered page; no personal data on it).
if (document.body.dataset.refresh) setTimeout(() => location.reload(), Number(document.body.dataset.refresh) * 1000);
