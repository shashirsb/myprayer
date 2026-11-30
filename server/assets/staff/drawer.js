// Right-drawer behaviour shared by the Temple and Ministry workspaces: focus on open, Escape to close, focus returns to the opener.
const key = 'myp-drawer-opener';
const drawer = document.querySelector('aside[data-drawer]');
document.addEventListener('click', event => {
  const link = event.target instanceof Element && event.target.closest('a[data-opens-drawer]');
  if (link) try { sessionStorage.setItem(key, link.getAttribute('href') ?? ''); } catch { /* optional convenience */ }
});
if (drawer) {
  const close = drawer.querySelector('a[data-drawer-close]');
  const heading = drawer.querySelector('h2');
  if (heading) { heading.tabIndex = -1; heading.focus(); }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && close) { event.preventDefault(); location.assign(close.href); }
    if (event.key === 'Tab') {
      const items = [...drawer.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')];
      if (!items.length) { event.preventDefault(); return; }
      const index = items.indexOf(document.activeElement);
      const next = event.shiftKey ? (index <= 0 ? items.length - 1 : index - 1) : (index === -1 || index === items.length - 1 ? 0 : index + 1);
      event.preventDefault();
      items[next].focus();
    }
  });
} else {
  try {
    const href = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    if (href) [...document.querySelectorAll('a[data-opens-drawer]')].find(link => link.getAttribute('href') === href)?.focus();
  } catch { /* nothing to restore */ }
}
