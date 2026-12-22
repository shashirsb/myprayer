// IA-G1: warns two minutes before the session ends and offers to stay signed in. Reading the timing never extends the session; pressing "Stay signed in" does.
(async () => {
  let timer;
  const bar = document.createElement('div');
  bar.id = 'session-warning'; bar.setAttribute('role', 'alert'); bar.hidden = true;
  bar.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9999;background:#111;color:#fff;border:2px solid #f5c400;border-radius:10px;padding:12px 16px;max-width:92vw;font:15px system-ui;display:flex;gap:12px;align-items:center';
  const text = document.createElement('span'); text.id = 'session-warning-text';
  const stay = document.createElement('button'); stay.type = 'button'; stay.id = 'session-stay'; stay.textContent = 'Stay signed in';
  stay.style.cssText = 'background:#f5c400;color:#111;border:0;border-radius:8px;padding:8px 12px;font-weight:600';
  bar.append(text, stay);
  document.body.append(bar);
  async function check() {
    clearTimeout(timer);
    let timing;
    try { const r = await fetch('/v1/session/timing', { cache: 'no-store', headers: { 'X-Session-Poll': '1' } }); if (r.status === 401) { location.href = '/staff/sign-in'; return; } if (!r.ok) return; timing = await r.json(); } catch { return; }
    const left = Math.round((new Date(timing.endsAt) - new Date(timing.now)) / 1000);
    if (left <= timing.warnSeconds) {
      bar.hidden = false;
      const tick = (n) => { text.textContent = n > 0 ? 'Your session ends in ' + Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0') + '. Save your work.' : 'Your session has ended. Sign in again to continue.'; if (n <= 0) { setTimeout(() => { location.href = '/staff/sign-in'; }, 4000); return; } timer = setTimeout(() => tick(n - 1), 1000); };
      tick(left);
    } else { bar.hidden = true; timer = setTimeout(check, Math.max(5, left - timing.warnSeconds) * 1000); }
  }
  stay.addEventListener('click', async () => { await fetch('/v1/session', { cache: 'no-store' }); bar.hidden = true; check(); });
  // Any real activity restarts the clock server-side; look again after a click or key press settles.
  let settle; for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => { clearTimeout(settle); settle = setTimeout(() => { if (bar.hidden) check(); }, 30000); }, { passive: true });
  check();
})();
