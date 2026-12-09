// Devotee SMS unsubscribe (SH-03). The link carries its token after '#', so it never reaches server logs or referrers; it is sent once, on the
// devotee's own press, to the anonymous unsubscribe endpoint. Using the link again only confirms that messages are already stopped.
(() => {
  const token = decodeURIComponent(location.hash.slice(1));
  const button = document.querySelector('[data-unsubscribe]');
  const status = document.querySelector('[data-unsubscribe-status]');
  const say = text => { status.textContent = text; };
  if (!/^[A-Za-z0-9_-]{8,160}\.[A-Za-z0-9_-]{22}$/.test(token)) { button.disabled = true; say('This link is not complete. Please open the full link from the message.'); return; }
  button.addEventListener('click', async () => {
    button.disabled = true;
    say('Stopping messages…');
    try {
      const r = await fetch('/v1/public/notices/unsubscribe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }) });
      const body = await r.json();
      if (body.withdrawn) { say(body.replayed ? 'Messages were already stopped for this number.' : 'Done. You will not get further messages from this temple, and your number has been removed.'); history.replaceState(null, '', location.pathname); }
      else { button.disabled = false; say(body.reason === 'invalid_link' ? 'This link is not valid.' : 'Could not stop messages just now. Please try again.'); }
    } catch { button.disabled = false; say('Could not reach the temple service. Please try again.'); }
  });
})();
