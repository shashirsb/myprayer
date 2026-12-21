// Publication media upload (IN-16, pre-GCP batch 10): sends the chosen file's bytes with its own type, then reopens the publication drawer.
document.addEventListener('submit', async event => {
  const form = event.target.closest?.('[data-media-upload]');
  if (!form) return;
  event.preventDefault();
  const status = form.querySelector('[data-media-status]');
  delete status.dataset.failureStatus;
  const file = form.querySelector('input[type=file]').files[0];
  if (!file) { status.textContent = 'Choose a file first.'; return; }
  const u = new URL(form.action, location.href);
  u.searchParams.set('publication', form.elements.publication.value);
  u.searchParams.set('requestKey', form.elements.requestKey.value);
  u.searchParams.set('name', file.name.slice(0, 120));
  status.textContent = 'Uploading…';
  try {
    const response = await fetch(u.pathname + u.search, { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, credentials: 'same-origin', body: file });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.drawerUrl) {
      status.dataset.failureStatus = String(response.status);
      status.textContent = response.status >= 500 || response.ok ? 'The upload could not be confirmed.' :
        response.status === 403 ? 'You do not have access to upload here.' : 'Upload refused. Check the file type, size and selected publication.';
      return;
    }
    location.href = result.drawerUrl;
  } catch {
    status.textContent = 'The upload could not be confirmed. Check your connection.';
  }
});

// Temple logo upload (the executive officer's Modules page): the chosen picture is sent as it is, then the page reloads to show it.
document.addEventListener('submit', async event => {
  const form = event.target.closest?.('[data-logo-upload]');
  if (!form) return;
  event.preventDefault();
  const status = form.querySelector('[data-logo-status]');
  const file = form.querySelector('input[type=file]').files[0];
  if (!file) { status.textContent = 'Choose a file first.'; return; }
  if (file.size > 1024 * 1024) { status.textContent = 'The picture is larger than 1 MB.'; return; }
  status.textContent = 'Uploading…';
  try {
    const response = await fetch(form.getAttribute('action'), { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, credentials: 'same-origin', body: file });
    if (!response.ok) { status.textContent = response.status === 415 ? 'Use a PNG or JPEG picture.' : response.status === 403 ? 'Only the Executive Officer can change the logo.' : 'Upload refused. Check the file type and size.'; return; }
    location.reload();
  } catch { status.textContent = 'The upload could not be confirmed. Check your connection.'; }
});
