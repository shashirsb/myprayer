// Festival gate-counter feed registration (pre-GCP batch 9, FV-4): posts the form and shows the device key once, in this page only.
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('[data-feed-register]')) return;
  event.preventDefault();
  const error = form.querySelector('[data-form-error]'), out = form.querySelector('[data-feed-key]'), submit = form.querySelector('button[type=submit]');
  error.textContent = ''; submit.disabled = true;
  try {
    const body = Object.fromEntries(new FormData(form).entries());
    const response = await fetch(form.getAttribute('action'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const result = await response.json();
    if (!response.ok) { error.textContent = result.error === 'feed_exists' ? 'A feed with this code already exists.' : 'The feed could not be registered.'; return; }
    out.hidden = false;
    out.textContent = 'Feed ' + result.feed.code + ' registered. Device key (shown once, copy it now): ' + result.token;
    out.setAttribute('data-feed-registered', result.feed.code);
  } catch { error.textContent = 'The result could not be confirmed. Reload the page to check before retrying.'; }
  finally { submit.disabled = false; }
});
