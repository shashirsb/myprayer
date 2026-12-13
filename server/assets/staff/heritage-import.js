// Staged heritage inventory import (M15-01): sends the chosen CSV file as text/csv with the batch reference, then opens the staged batch.
document.addEventListener('submit', async event => {
  const form = event.target.closest?.('[data-heritage-import]');
  if (!form) return;
  event.preventDefault();
  const status = form.querySelector('[data-import-status]');
  delete status.dataset.failureStatus;
  const file = form.querySelector('input[type=file]').files[0];
  if (!file) { status.textContent = 'Choose a CSV file first.'; return; }
  const u = new URL(form.action, location.href);
  u.searchParams.set('requestKey', form.elements.requestKey.value);
  u.searchParams.set('reference', form.elements.reference.value);
  status.textContent = 'Uploading…';
  try {
    const response = await fetch(u.pathname + u.search, { method: 'POST', headers: { 'Content-Type': 'text/csv' }, credentials: 'same-origin', body: await file.text() });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.drawerUrl) {
      status.dataset.failureStatus = String(response.status);
      status.textContent = response.status >= 500 || response.ok ? 'The upload could not be confirmed.' :
        response.status === 403 ? 'You do not have access to upload here.' : 'Upload refused. Check the CSV headings, rows and batch reference.';
      return;
    }
    location.href = result.drawerUrl;
  } catch {
    status.textContent = 'The upload could not be confirmed. Check your connection.';
  }
});
