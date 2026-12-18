// Deity Home Booking (src/deity-visits-pages.ts): on Book a deity visit, the number of days, the total and whether the chosen deity is free
// on every day are shown as the dates change; the UPI reference shows only for UPI. The server checks all of it again when booking.
const dayMs = 86_400_000;
const parse = d => Date.parse(d + 'T12:00:00Z');
const iso = t => new Date(t).toISOString().slice(0, 10);
const rupees = n => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const short = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' });

function update(form) {
  const held = JSON.parse(form.dataset.dhbHeld || '{}'), rates = JSON.parse(form.dataset.dhbRates || '{}');
  const deity = form.elements.namedItem('deity')?.value, from = form.elements.namedItem('from'), to = form.elements.namedItem('to');
  const check = form.querySelector('[data-dhb-check]'), total = form.querySelector('[data-dhb-total]'), submit = form.querySelector('[data-dhb-submit]');
  if (from.value) to.min = from.value;
  if (from.value && to.value && to.value < from.value) to.value = from.value;
  const r = rates[deity];
  let problem = '';
  if (!from.value || !to.value || !r) { total.textContent = 'Choose the dates'; check.textContent = ''; return; }
  const days = [];
  for (let t = parse(from.value); t <= parse(to.value); t += dayMs) days.push(iso(t));
  const taken = days.filter(d => (held[deity] || []).includes(d));
  if (taken.length) problem = 'Already booked on ' + taken.map(short).join(', ') + '. Choose other dates or another deity.';
  else if (days.length > r.max) problem = 'This deity can go out for at most ' + r.max + (r.max === 1 ? ' day' : ' days') + ' at a time.';
  check.textContent = problem || ('Free on ' + (days.length === 1 ? 'that day' : 'all ' + days.length + ' days') + '. Nobody else has this deity then.');
  check.dataset.tone = problem ? 'danger' : 'ok';
  total.innerHTML = '';
  const line = document.createElement('span');
  line.textContent = rupees(r.rate) + ' a day × ' + days.length + (days.length === 1 ? ' day' : ' days');
  const sum = document.createElement('b');
  sum.textContent = 'Total ' + rupees(r.rate * days.length);
  total.append(line, document.createElement('br'), sum);
  if (submit) submit.textContent = problem ? 'Book the visit' : 'Book the visit · ' + rupees(r.rate * days.length);
}
function upi(form) {
  const ref = form.querySelector('input[name="payment.reference"]');
  if (!ref) return;
  const mode = form.querySelector('input[name="payment.mode"]:checked')?.value;
  const label = ref.closest('label');
  if (label) label.hidden = mode !== 'upi';
  ref.required = mode === 'upi';
  if (mode !== 'upi') ref.value = '';
}
function arm() {
  for (const form of document.querySelectorAll('form[data-form="deity-book"]')) { update(form); upi(form); }
  for (const form of document.querySelectorAll('form[data-form="deity-pay"]')) upi(form);
}
document.addEventListener('input', event => { const form = event.target.closest?.('form[data-form="deity-book"]'); if (form) update(form); });
document.addEventListener('change', event => {
  const form = event.target.closest?.('form[data-form="deity-book"], form[data-form="deity-pay"]');
  if (!form) return;
  if (form.dataset.form === 'deity-book') update(form);
  upi(form);
});
document.addEventListener('myp:main-updated', arm);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', arm); else arm();
