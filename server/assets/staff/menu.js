// The side menu stays where the person left it. Each page is a full load, so before leaving we note the menu's scroll and the link that was
// pressed; on the next page the same link is put back at the same height. Runs before the first paint (blocking=render), so nothing jumps.
const side = document.querySelector('#sidebar');
const key = 'myp-menu-place', scope = document.querySelector('meta[name=work-scope]')?.content ?? '';
const laptop = matchMedia('(min-width: 960px)');
const topOf = el => Math.round(el.getBoundingClientRect().top);
const shown = el => !!el && el.getClientRects().length > 0;
let pressed = null;

if (side && laptop.matches) {
  try { if (localStorage.getItem('myp-nav') === 'collapsed') document.body.classList.add('nav-collapsed'); } catch { /* storage unavailable */ }
  // The waiting work (assets/staff/work.js) sits at the head of the menu; it is moved here first so it cannot push the menu down later.
  const queue = document.querySelector('main#main [data-work-queue]');
  if (queue && !document.querySelector('#main [data-focused]')) side.querySelector('.mobile-menu-head')?.after(queue);
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(key) ?? 'null'); } catch { /* storage unavailable */ }
  if (saved && saved.scope === scope) {
    side.scrollTop = Number(saved.top) || 0;
    const row = saved.href && [...side.querySelectorAll('a')].find(a => a.getAttribute('href') === saved.href && shown(a));
    if (row) side.scrollTop += topOf(row) - saved.y;
  }
}

document.addEventListener('click', event => {
  const link = event.target instanceof Element ? event.target.closest('#sidebar a[href^="/"]') : null;
  pressed = link && !event.ctrlKey && !event.metaKey && !event.shiftKey ? link : null;
}, true);
addEventListener('pagehide', () => {
  if (!side || !laptop.matches) return;
  const row = pressed?.isConnected && shown(pressed) ? { href: pressed.getAttribute('href'), y: topOf(pressed) } : {};
  try { sessionStorage.setItem(key, JSON.stringify({ scope, top: side.scrollTop, ...row })); } catch { /* storage unavailable */ }
});

// Temple binding: every change this page sends names the temple the page was opened for. If the person switched temple in another tab,
// the server refuses the stale request (assignment_changed) instead of acting in the wrong temple.
{
  const opened = document.querySelector('meta[name=work-scope]')?.content;
  const original = window.fetch;
  if (opened && original) window.fetch = (input, init = {}) => {
    const method = String(init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (method === 'GET' || method === 'HEAD' || url.origin !== location.origin || !url.pathname.startsWith('/v1/') || /^\/v1\/assignment$/.test(url.pathname)) return original(input, init);
    const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has('x-work-scope')) headers.set('x-work-scope', opened);
    return original(input, { ...init, headers });
  };
}
