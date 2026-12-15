// Counters and printers (src/device-view.ts): each counter, printer and gate device is a collapsed row. This keeps the rows someone
// opened open when the page refreshes after a save, opens the row a link points at (#station-…), and runs Expand all / Collapse all.
const KEY = 'myprayer.devices.open';
const rows = () => [...document.querySelectorAll('main#main [data-devices] details.device-item')];
const keyOf = row => row.id || row.dataset.printer || row.dataset.gateDevice || row.dataset.enrollmentCode || '';
function remember() {
  try { sessionStorage.setItem(KEY, JSON.stringify(rows().filter(r => r.open).map(keyOf))); } catch {}
}
function restore() {
  if (!rows().length) return;
  let open = [];
  try { open = JSON.parse(sessionStorage.getItem(KEY) ?? '[]'); } catch {}
  for (const row of rows()) if (open.includes(keyOf(row))) row.open = true;
  reveal();
}
function reveal() {
  let id = '';
  try { id = decodeURIComponent(location.hash.slice(1)); } catch {}
  const target = id ? document.getElementById(id) : null;
  if (target?.matches('details.device-item')) {
    target.open = true;
    requestAnimationFrame(() => target.scrollIntoView({ block: 'nearest' }));
  }
}
document.addEventListener('toggle', event => {
  if (event.target.matches?.('details.device-item')) remember();
}, true);
document.addEventListener('click', event => {
  const button = event.target.closest('[data-device-expand]');
  if (!button) return;
  const open = button.dataset.deviceExpand === 'open';
  for (const row of button.closest('.device-tab').querySelectorAll('details.device-item')) row.open = open;
  remember();
});
document.addEventListener('myp:main-updated', restore);
window.addEventListener('hashchange', reveal);
restore();
