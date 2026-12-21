const form = document.querySelector('#recover-form'), problem = document.querySelector('#problem'), status = document.querySelector('#status');
// One answer for every refusal (wrong code, unknown sign-in name, locked): it must not tell a stranger which part was wrong.
const words = {
  password_length: 'Use 15 to 256 characters. A sentence of several words is easiest to remember.',
  password_common: 'That password is too common or easy to guess. Choose a sentence that only you would use.',
  password_contains_identity: 'The password must not contain your sign-in name or your name.',
  password_repetitive: 'The password repeats itself or follows a simple pattern.',
  password_unchanged: 'Choose a password you have not used before for this account.',
};
form.addEventListener('submit', async event => {
  event.preventDefault(); problem.hidden = true;
  const data = Object.fromEntries(new FormData(form));
  const response = await fetch('/v1/recovery/use', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: data.login, code: data.code.trim(), next: data.next }) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) { problem.textContent = words[body.error] ?? 'That did not work. Check the sign-in name and the code, or ask the Ministry office.'; problem.hidden = false; return; }
  status.textContent = 'Your new password is saved. Taking you to sign in…'; form.hidden = true;
  setTimeout(() => { location.href = '/staff/sign-in?changed=1'; }, 800);
});
