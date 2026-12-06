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
