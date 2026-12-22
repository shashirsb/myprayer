const $ = s => document.querySelector(s);
const words = {
  password_incorrect: 'That is not your current password.',
  password_length: 'Use 15 to 256 characters. A sentence of several words is easiest to remember.',
  password_common: 'That password is too common or easy to guess. Choose a sentence that only you would use.',
  password_contains_identity: 'The password must not contain your sign-in name or your name.',
  password_repetitive: 'The password repeats itself or follows a simple pattern.',
  password_unchanged: 'Choose a password you have not used before for this account.',
  retry_later: 'Too many attempts. Wait a few minutes and try again.',
};
(async () => {
  const r = await fetch('/v1/session', { cache: 'no-store' });
  if (r.status === 401) { location.href = '/staff/sign-in'; return; }
  const me = await r.json().catch(() => ({}));
  $('#who').textContent = me.name ? 'Signed in as ' + me.name + '.' : 'Signed in.';
  if ((me.active?.role ?? '') === 'deputy-commissioner') $('#recovery').hidden = false;
})();
$('#change-form').addEventListener('submit', async event => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.target)), problem = $('#problem');
  problem.hidden = true;
  if (data.next !== data.again) { problem.textContent = 'The two new passwords are not the same.'; problem.hidden = false; return; }
  const res = await fetch('/v1/password/change', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ current: data.current, next: data.next }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) { problem.textContent = words[body.error] ?? 'Your password could not be changed.'; problem.hidden = false; return; }
  $('#who').textContent = 'Password changed. Taking you to sign in…';
  setTimeout(() => { location.href = '/staff/sign-in?changed=1'; }, 800);
});
$('#end-all').addEventListener('click', async () => {
  const res = await fetch('/v1/session/end-all', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  $('#end-note').textContent = res.ok ? 'Signed out everywhere. Taking you to sign in…' : 'Could not sign out everywhere. Try again.';
  if (res.ok) setTimeout(() => { location.href = '/staff/sign-in'; }, 800);
});
$('#make-codes').addEventListener('click', async () => {
  const confirm = $('#codes-confirm').value;
  if (!confirm) { $('#codes').replaceChildren(Object.assign(document.createElement('li'), { textContent: 'Type your password first.' })); return; }
  const res = await fetch('/v1/recovery/codes', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ confirm }) });
  const body = await res.json().catch(() => ({}));
  const list = $('#codes'); list.replaceChildren();
  if (!res.ok) { const li = document.createElement('li'); li.textContent = 'Could not make codes.'; list.append(li); return; }
  for (const c of body.codes) { const li = document.createElement('li'); li.textContent = c.replace(/(.{4})/g, '$1 ').trim(); list.append(li); }
});
