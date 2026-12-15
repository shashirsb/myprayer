// Guest ID reveal (accommodation booking drawer): the full number is shown in place for 60 seconds and never stored by the page. The
// request carries the reason; the server records the reveal (without the number) on the evidence chain.
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || form.dataset.form !== 'guest-id-reveal') return;
  event.preventDefault();
  event.stopImmediatePropagation();
  const out = form.querySelector('[data-revealed-id]');
  const error = form.querySelector('[data-form-error]');
  const submit = form.querySelector('button[type=submit]');
  error.textContent = '';
  submit.disabled = true;
  try {
    const body = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v)]));
    const response = await fetch(form.getAttribute('action'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) { error.textContent = result.error === 'reason_required' ? 'Give a reason of at least 10 characters.' : 'The number could not be shown.'; return; }
    out.textContent = result.docType + ' ' + result.value;
    form.reset();
    setTimeout(() => { out.textContent = ''; }, 60_000);
  } catch {
    error.textContent = 'The number could not be shown. Try again.';
  } finally {
    submit.disabled = false;
  }
}, true);

// Booking page check-in (src/accommodation-pages.ts stayPage): Check in unlocks only when the guest's ID is recorded (or, where keeping ID
// numbers is off, the desk ticks that it saw the card) and exactly the booked number of ready rooms is chosen. The server checks the same
// again; this only keeps the button honest and says what is missing.
function checkinGate() {
  const form = document.querySelector('form[data-checkin-gate]');
  if (!form || form.dataset.gateReady) return;
  form.dataset.gateReady = '1';
  const button = form.querySelector('button[type=submit]');
  const why = form.querySelector('[data-checkin-why]');
  const labels = form.querySelector('input[name=roomLabels][type=hidden]');
  const card = form.closest('[data-stay-step]') ?? document;
  const pick = card.querySelector('[data-room-pick]');
  const seen = card.querySelector('[data-id-seen]');
  const roomStep = card.querySelector('[data-room-step]');
  const need = Number(form.dataset.rooms || 0);
  const update = () => {
    const chosen = pick ? [...pick.querySelectorAll('input[type=checkbox]:checked')].map(x => x.value) : [];
    if (labels) labels.value = chosen.join(', ');
    const idOk = form.dataset.needsId === 'done' || (form.dataset.needsId === 'seen' && !!seen?.checked);
    const roomOk = !need || chosen.length === need;
    if (roomStep) roomStep.dataset.done = String(roomOk && chosen.length > 0);
    seen?.closest('.acc-check')?.setAttribute('data-done', String(!!seen.checked));
    if (pick) for (const box of pick.querySelectorAll('input[type=checkbox]')) box.disabled = !box.checked && chosen.length >= need;
    const missing = [!idOk && (form.dataset.needsId === 'record' ? 'Save the guest\'s ID first.' : 'Tick that you have seen the guest\'s ID card.'),
      !roomOk && (pick ? `Choose ${need === 1 ? 'a room' : need + ' rooms'}.` : 'No ready room to give yet.')].filter(Boolean);
    button.disabled = missing.length > 0;
    why.textContent = missing.join(' ');
  };
  card.addEventListener('change', update);
  update();
}

// Book a room: a free room needs no payment; cash needs no reference. Fields that do not apply are switched off so they are not sent.
function bookingPayment() {
  const form = document.querySelector('form[data-form=booking-create]');
  if (!form || form.dataset.payReady) return;
  form.dataset.payReady = '1';
  const ref = form.querySelector('[data-pay-ref]');
  const update = () => {
    const free = form.querySelector('input[name=roomType]:checked')?.dataset.charge === 'free';
    const modes = [...form.querySelectorAll('input[name="payment.mode"]')];
    for (const m of modes) {
      m.disabled = free ? m.value !== '' : m.value === '';
      m.closest('label').hidden = m.disabled;
    }
    const checked = modes.find(m => m.checked && !m.disabled);
    if (!checked) { const first = modes.find(m => !m.disabled && (free || m.value === 'cash')) ?? modes.find(m => !m.disabled); if (first) first.checked = true; }
    const mode = modes.find(m => m.checked)?.value ?? '';
    const needsRef = !free && mode !== '' && mode !== 'cash' && mode !== 'online';
    const refInput = ref?.querySelector('input[name="payment.reference"]');
    if (refInput) { refInput.disabled = !needsRef; refInput.required = needsRef; refInput.closest('label').hidden = !needsRef; }
    const amount = ref?.querySelector('input[name="payment.amount"]');
    if (amount) { amount.disabled = free || mode === 'online'; amount.closest('label').hidden = amount.disabled; }
  };
  form.addEventListener('change', update);
  update();
}

// Pages refresh in place after a form is saved (drawer.js refreshMain), so the gate is set up again each time.
// A link to the front desk's #availability (the "Rooms" desk card) opens the folded 7-night table.
const openLinked = () => { const target = location.hash && document.getElementById(location.hash.slice(1)); if (target instanceof HTMLDetailsElement) target.open = true; };
const mountStay = () => { checkinGate(); bookingPayment(); openLinked(); };
window.addEventListener('hashchange', openLinked);
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountStay); else mountStay();
document.addEventListener('myp:main-updated', mountStay);
