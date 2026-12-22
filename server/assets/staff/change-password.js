const form = document.querySelector('#change-form'), problem = document.querySelector('#problem'), status = document.querySelector('#status');
document.querySelector('[data-reveal]').addEventListener('change', event => { for (const input of form.querySelectorAll('input[type=password],input[data-shown]')) { input.type = event.target.checked ? 'text' : 'password'; input.dataset.shown = event.target.checked ? '1' : ''; } });
const words = {
  password_incorrect: 'That is not your current password. Check the temporary password you were given.',
  password_length: 'Use 15 to 256 characters. A sentence of several words is easiest to remember.',
  password_common: 'That password is too common or easy to guess. Choose a sentence that only you would use.',
  password_contains_identity: 'The password must not contain your sign-in name or your name.',
  password_repetitive: 'The password repeats itself or follows a simple pattern. Choose several unrelated words.',
  password_unchanged: 'Choose a password you have not used before for this account.',
  retry_later: 'Too many attempts. Wait a few minutes and try again.',
  staff_session_required: 'Your sign-in has ended. Sign in again with the temporary password.',
};
form.addEventListener('submit', async event => {
  event.preventDefault();
  problem.hidden = true;
  const data = Object.fromEntries(new FormData(form));
  if (data.next !== data.again) { problem.textContent = 'The two new passwords are not the same.'; problem.hidden = false; return; }
  const response = await fetch('/v1/password/change', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ current: data.current, next: data.next }) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) { problem.textContent = words[body.error] ?? 'Your password could not be saved. Try again, or ask your administrator.'; problem.hidden = false; return; }
  status.textContent = 'Your password is saved. Taking you to sign in…';
  form.hidden = true;
  setTimeout(() => { location.href = '/staff/sign-in?changed=1'; }, 800);
});
