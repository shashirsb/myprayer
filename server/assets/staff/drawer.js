import { installReferences, expand } from './references.js';
import { enhanceInputs, pricingValues } from './structured.js';
// Shell behaviour (docs/design/LAYOUT.md): the sidebar (240px, or the 64px icon rail), in-page forms, toasts, the centered confirm
// modal and the slide-over drawer. The drawer is a modal dialog with three width tiers, a sticky header and footer, a nested stack shown
// with depth, Back, Escape to close everything (guarded when there are unsaved edits), J/K to step through the rows of the list behind it,
// focus trapped inside and returned to the opener, and browser Back stepping through drawer levels without reloading the page; the page
// underneath keeps its filters, scroll position and focus, and is refreshed in place after an edit.
import { rememberReview, syncCash, resolutionForForm, guideWork, nextOnRecord, outcome, recovery, resumeWork, rememberOutcome, takeOutcome } from './journeys.js';

const find = selector => document.querySelector(selector);
let stack = [];
let dialog = null;
let opener = null;
let deepLinked = false;
let closeTo = '';
let ignorePop = 0;
let pendingBase = '';
let dirty = false;
let baseUrl = location.href;
let unsaved = false;
let loading = 0;

// ---- Toasts (bottom-right, polite). Other modules raise them with the `myp:toast` event. ----
export function toast(message, { tone = 'ok', action, timeout = 4200 } = {}) {
  const region = find('[data-toasts]');
  if (!region || !message) return;
  const item = document.createElement('div');
  item.className = 'toast';
  item.dataset.tone = tone;
  item.innerHTML = '<span class="toast-dot" aria-hidden="true"></span><p></p>';
  item.querySelector('p').textContent = message;
  const dismiss = () => { item.classList.add('leaving'); setTimeout(() => item.remove(), 200); };
  if (action) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = action.label;
    button.addEventListener('click', () => { dismiss(); action.run(); });
    item.append(button);
  }
  region.append(item);
  while (region.children.length > 3) region.firstElementChild.remove();
  setTimeout(dismiss, action ? timeout * 2 : timeout);
}
document.addEventListener('myp:toast', event => toast(event.detail?.message, event.detail ?? {}));

// ---- Centered confirmation modal: destructive or irreversible actions only. Resolves true when the person confirms. ----
const destructive = /^(reject|revoke|cancel|disable|withdraw|void|delete|remove|refuse|discard|terminate|end |close |suspend|deny|decline|quarantine|write off|forfeit|retire|dispose|blacklist|debar)/i;
// Opt-in only (data-confirm on the form): consequential actions keep the required reason and consequence sentence beside the button,
// with no second step (docs/design/LAYOUT.md §1), so every existing flow submits exactly as before.
export function needsConfirm(form, submit) {
  return !!form.dataset.confirm && form.dataset.confirm !== 'off' && (form.dataset.confirm !== 'auto' || destructive.test((submit?.textContent ?? '').trim()));
}
export function confirmModal({ title, body, confirm, danger = true, focusCancel = false }) {
  return new Promise(resolve => {
    const modal = document.createElement('dialog');
    modal.className = 'modal';
    modal.setAttribute('aria-labelledby', 'modal-title');
    modal.setAttribute('aria-describedby', 'modal-text');
    modal.innerHTML = '<div class="modal-body"><h2 id="modal-title"></h2><p id="modal-text"></p></div>' +
      '<div class="modal-actions"><button type="button" class="btn-secondary" data-modal-cancel>Go back</button><button type="button" data-modal-confirm></button></div>';
    modal.querySelector('h2').textContent = title;
    modal.querySelector('#modal-text').textContent = body;
    const ok = modal.querySelector('[data-modal-confirm]');
    ok.textContent = confirm;
    if (danger) ok.classList.add('btn-danger');
    const returnTo = document.activeElement;
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      modal.close();
      modal.remove();
      if (returnTo?.isConnected) returnTo.focus({ preventScroll: true });
      resolve(value);
    };
    modal.addEventListener('cancel', event => { event.preventDefault(); finish(false); });
    modal.addEventListener('click', event => { if (event.target === modal) finish(false); });
    modal.querySelector('[data-modal-cancel]').addEventListener('click', () => finish(false));
    ok.addEventListener('click', () => finish(true));
    (dialog ?? document.body).append(modal);
    modal.showModal();
    (focusCancel ? modal.querySelector('[data-modal-cancel]') : ok).focus();
  });
}

// ---- Sidebar: 240px, or the 64px icon rail on desktop (remembered); off-canvas below 960px ----
const app = document.body;
const menuButton = find('[data-menu-button]');
const narrow = () => matchMedia('(max-width: 959px)').matches;
const remember = value => { try { localStorage.setItem('myp-nav', value); } catch { /* storage unavailable */ } };
try { if (!narrow() && localStorage.getItem('myp-nav') === 'collapsed') app.classList.add('nav-collapsed'); } catch { /* storage unavailable */ }
// In the rail every group is a flyout: the groups are kept open (their links show on hover or focus) and restored when it expands.
function syncRail() {
  const rail = !narrow() && app.classList.contains('nav-collapsed');
  for (const group of document.querySelectorAll('#sidebar details.nav-group')) {
    if (rail && !group.dataset.rail) { group.dataset.rail = group.open ? 'open' : 'closed'; group.open = true; }
    else if (!rail && group.dataset.rail) { group.open = group.dataset.rail === 'open'; delete group.dataset.rail; }
  }
}
// A fixed flyout escapes the scrolling icon column. Align to the icon until the menu reaches the bottom edge.
function railPosition(row, pane, height) {
  if (row.bottom <= pane.top || row.top >= pane.bottom) return null;
  return { left: row.right - 1, top: Math.max(pane.top + 4, Math.min(row.top, pane.bottom - height - 4)) };
}
function installRail() {
  const selector = '.app.nav-collapsed #sidebar :is(.nav-group,.nav-single)';
  let active;
  function hide() {
    active?.removeAttribute('data-flyout');
    active = null;
  }
  function position() {
    if (!active) return;
    if (!active.isConnected || !active.matches(selector) || innerWidth < 960) return hide();
    const box = active.querySelector(':scope > ul, :scope > a > span');
    const row = active.firstElementChild.getBoundingClientRect();
    const pane = active.closest('#sidebar').getBoundingClientRect();
    const point = railPosition(row, pane, box.offsetHeight);
    if (!point) return hide();
    active.style.setProperty('--flyout-left', point.left + 'px');
    active.style.setProperty('--flyout-top', point.top + 'px');
  }
  function show(event) {
    const item = event.target.closest(selector);
    if (!item || innerWidth < 960 || item === active) return;
    if (event.type === 'pointerover' && active?.querySelector('ul :focus')) return;
    hide();
    active = item;
    if (event.type === 'focusin') item.firstElementChild.scrollIntoView({ block: 'nearest' });
    item.setAttribute('data-flyout', '');
    position();
  }
  document.addEventListener('pointerover', show);
  document.addEventListener('focusin', show);
  document.addEventListener('click', event => {
    if (event.target.closest(selector)) show(event);
    else hide();
  });
  document.addEventListener('pointerout', event => {
    if (active?.contains(event.target) && !active.contains(event.relatedTarget) && !active.matches(':focus-within')) hide();
  });
  document.addEventListener('focusout', event => {
    if (active?.contains(event.target) && !active.contains(event.relatedTarget)) hide();
  });
  document.addEventListener('keydown', event => {
    if (!active || event.key !== 'Escape' || document.querySelector('dialog[open]')) return;
    if (active.contains(event.target)) active.firstElementChild.focus({preventScroll:true});
    hide();
  });
  document.addEventListener('scroll', event => { if (event.target.id === 'sidebar') position(); }, true);
  window.addEventListener('resize', position);
  document.addEventListener('myp:toggle-nav', hide);
}
installRail();
// Keep the original role-scoped links and remember each group's state before filtering.
function filterMenu(pane, value) {
  const words = value.toLowerCase().trim().split(/\s+/).filter(Boolean);
  let count = 0;
  const all = pane.querySelector('.desk-all');
  if (all && words.length) all.open = true;
  for (const list of pane.querySelectorAll('.nav-list')) {
    let matches = 0;
    for (const row of list.children) {
      const group = row.querySelector('details');
      const label = group?.querySelector('summary').textContent ?? '';
      let found = 0;
      for (const link of row.querySelectorAll('a')) {
        const text = (label + ' ' + link.textContent).toLowerCase();
        const visible = words.every(word => text.includes(word));
        link.parentElement.hidden = !visible;
        if (visible) found++;
      }
      row.hidden = !found;
      if (group && words.length) {
        group.dataset.beforeFilter ??= String(group.open);
        group.open = !!found;
      } else if (group && group.dataset.beforeFilter !== undefined) {
        group.open = group.dataset.beforeFilter === 'true';
        delete group.dataset.beforeFilter;
      }
      matches += found;
    }
    list.hidden = !matches;
    count += matches;
  }
  pane.querySelector('[data-nav-status]').textContent = !words.length ? '' :
    count ? count + (count === 1 ? ' destination' : ' destinations') : 'No matches. Try another name.';
  pane.scrollTop = 0;
}
function mobileMenu(pane, open, close) {
  const input = pane.querySelector('[data-nav-filter]');
  if (!input) return;
  if (!input.dataset.ready) {
    input.dataset.ready = 'true';
    input.addEventListener('input', () => filterMenu(pane, input.value));
    pane.querySelector('[data-nav-close]').addEventListener('click', () => close());
    pane.addEventListener('keydown', event => {
      if (!document.body.classList.contains('nav-open') || event.isComposing) return;
      const shortcut = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k';
      if (shortcut || (event.key === '/' && event.target !== input)) {
        event.preventDefault();
        input.focus();
        input.select();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        if (input.value) { input.value = ''; filterMenu(pane, ''); input.focus(); }
        else close();
      } else if (event.target === input && ['Enter', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();
        const first = [...pane.querySelectorAll('a,summary')].find(el =>
          (el.matches('a') || !input.value.trim()) && el.getClientRects().length);
        if (event.key === 'Enter' && input.value.trim()) first?.click();
        else first?.focus();
      } else if (event.key === 'Tab') {
        const controls = [...pane.querySelectorAll('input,button,summary,a')].filter(el => el.getClientRects().length);
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey ? event.target === first : event.target === last) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }
    });
  }
  if (!open && input.value) { input.value = ''; filterMenu(pane, ''); }
  for (const el of document.querySelectorAll('.skip,.topbar,main#main,.footer,#previewBack')) {
    if (open && !el.inert) { el.dataset.navInert = ''; el.inert = true; }
    if (!open && el.hasAttribute('data-nav-inert')) { delete el.dataset.navInert; el.inert = false; }
  }
  if (open && !pane.contains(document.activeElement)) {
    pane.querySelector('[data-nav-close]').focus({preventScroll:true});
    pane.scrollTop = 0;
  }
}
function syncMenu() {
  const expanded = narrow() ? app.classList.contains('nav-open') : !app.classList.contains('nav-collapsed');
  menuButton?.setAttribute('aria-expanded', String(expanded));
  const sidebar = find('#sidebar');
  if (sidebar) {
    sidebar.inert = narrow() && !expanded;
    mobileMenu(sidebar, narrow() && expanded, closeNav);
  }
  syncRail();
}
// Scroll only the navigation pane, keeping the page and its focused control in place.
function revealCurrentLink() {
  const sidebar = find('#sidebar');
  const link = find('#sidebar [aria-current=page]');
  if (!sidebar || !link || (narrow() && !app.classList.contains('nav-open'))) return;
  revealInMenu(app.classList.contains('nav-collapsed') ? link.closest('.nav-group')?.querySelector('summary') ?? link : link);
}
function revealInMenu(target) {
  const sidebar = find('#sidebar'), pane = sidebar.getBoundingClientRect(), row = target.getBoundingClientRect();
  // The red block stays in view at the foot of the panel, so a link behind it counts as out of sight.
  const foot = sidebar.querySelector('.side-foot');
  const bottom = foot && getComputedStyle(foot).position === 'sticky' ? foot.getBoundingClientRect().top : pane.bottom;
  // Only as far as needed, so the menu hardly moves.
  if (row.bottom > bottom - 12) sidebar.scrollTop += row.bottom - bottom + 12;
  else if (row.top < pane.top + 12) sidebar.scrollTop += row.top - pane.top - 12;
}
function closeNav(focusButton = true) {
  if (!app.classList.contains('nav-open')) return;
  app.classList.remove('nav-open'); find('[data-scrim]')?.setAttribute('hidden', ''); syncMenu();
  if (focusButton) menuButton?.focus();
}
function toggleNav() {
  if (narrow()) {
    if (app.classList.contains('nav-open')) return closeNav();
    app.classList.add('nav-open');
    find('[data-scrim]')?.removeAttribute('hidden');
  } else {
    remember(app.classList.toggle('nav-collapsed') ? 'collapsed' : 'open');
  }
  syncMenu();
  revealCurrentLink();
}
menuButton?.addEventListener('click', toggleNav);
document.addEventListener('myp:toggle-nav', toggleNav);
document.addEventListener('click', event => {
  const summary = event.target instanceof Element ? event.target.closest('#sidebar summary') : null;
  if (summary && app.classList.contains('nav-collapsed') && !narrow()) event.preventDefault();
  // A group opened low in the menu would unfold behind the red block: bring its links into view, but never push its own name out.
  else if (summary?.closest('.nav-group')) requestAnimationFrame(() => {
    const group = summary.closest('.nav-group');
    if (!group.open) return;
    revealInMenu(group); if (summary.getBoundingClientRect().top < find('#sidebar').getBoundingClientRect().top) revealInMenu(summary);
  });
});
// Moving through the menu with the keyboard: the focused link is never left behind the red block.
document.addEventListener('focusin', event => {
  if (event.target instanceof Element && event.target.matches('#sidebar .nav-list :is(a,summary):focus-visible') && !app.classList.contains('nav-collapsed')) revealInMenu(event.target);
});
find('[data-scrim]')?.addEventListener('click', () => closeNav());
document.addEventListener('keydown', event => { if (!event.defaultPrevented && event.key === 'Escape' && app.classList.contains('nav-open') && !dialog) closeNav(); });
addEventListener('resize', () => { if (!narrow()) closeNav(false); syncMenu(); });
syncMenu();
revealCurrentLink();

async function fetchDoc(url) {
  try {
    const response = await fetch(url, { credentials: 'same-origin', headers: { accept: 'text/html' } });
    if (!response.ok) return null;
    return new DOMParser().parseFromString(await response.text(), 'text/html');
  } catch { return null; }
}
async function loadEntry(url) {
  const aside = (await fetchDoc(url))?.querySelector('aside[data-drawer]');
  return aside ? { html: aside.innerHTML, size: aside.dataset.size ?? '' } : null;
}
async function load(url) { return (await loadEntry(url))?.html ?? null; }
// Re-render the page in place (same URL): main and sidebar are replaced, scroll position and the focused control are kept.
async function refreshMain(url = location.href, message = '') {
  find('main#main')?.setAttribute('aria-busy', 'true');
  const doc = await fetchDoc(url);
  if (deferRefresh(find('main#main'))) return;
  const main = doc?.querySelector('main#main');
  if (!main) { location.assign(url); return; }
  const scroll = scrollY;
  const active = document.activeElement;
  const key = active && active !== document.body ? (active.getAttribute('href') ?? (active.name ? `[name="${active.name}"]` : null)) : null;
  const known = new Set([...document.querySelectorAll('main#main a[data-opens-drawer]')].map(a => a.getAttribute('href')));
  find('main#main').innerHTML = main.innerHTML;
  find('main#main').removeAttribute('aria-busy');
  // The date and module status shown in the top bar belong to the page, so they refresh with it.
  find('.topbar .topbar-details')?.remove();
  const details = doc.querySelector('.topbar .topbar-details');
  if (details) find('.topbar .topbar-account')?.before(details);
  const menuAt = find('#sidebar')?.scrollTop ?? 0;
  const nav = doc.querySelector('#sidebar'); if (nav && find('#sidebar')) { find('#sidebar').innerHTML = nav.innerHTML; syncMenu(); }
  scrollTo(0, scroll);
  const again = key && (find(`main#main a[href="${CSS.escape(key)}"]`) ?? (key.startsWith('[') ? find('main#main ' + key) : null));
  if (again) again.focus({ preventScroll: true });
  // A record the save just created is brought clear of the sticky top bar and marked for a moment.
  const added = message ? [...document.querySelectorAll('main#main a[data-opens-drawer]')].find(a => !known.has(a.getAttribute('href'))) : null;
  if (added) {
    const box = added.getBoundingClientRect(), top = (find('.topbar')?.getBoundingClientRect().bottom ?? 0) + 8;
    if (box.top < top) added.scrollIntoView({ block: 'center' });
    const row = added.closest('tr, li'); if (row) { row.classList.add('just-added'); setTimeout(() => row.classList.remove('just-added'), 2400); }
  }
  const status = find('[data-page-status]'); if (status && message) status.textContent = message;
  if (message) toast(message);
  document.dispatchEvent(new CustomEvent('myp:main-updated'));
  if (find('#sidebar') && !narrow()) find('#sidebar').scrollTop = menuAt;
}

// ---- Drawer width: the server's tier, or one chosen from the content density. ----
function sizeFor(entry, layer) {
  if (['compact', 'standard', 'wide'].includes(entry.size)) return entry.size;
  const body = layer.querySelector('.drawer-body');
  const wideTable = [...body.querySelectorAll('table')].some(t => t.querySelectorAll('thead th').length > 5);
  if (wideTable || body.querySelectorAll('form').length > 3) return 'wide';
  if (body.querySelector('table, .split, .grid-2') || body.querySelectorAll('form').length > 1 || body.textContent.length > 2400) return 'standard';
  return 'compact';
}
const skeleton = '<div class="drawer-top"><div class="drawer-head"><span></span><a data-drawer-close href="#" aria-label="Close drawer (Escape)">×</a></div>' +
  '<div class="skeleton" aria-hidden="true"><i class="h"></i><i class="s"></i></div></div><div class="skeleton" aria-hidden="true"><i class="m"></i><i></i><i class="s"></i><i class="b"></i><i class="m"></i><i></i></div>' +
  '<p class="sr-only" role="status">Loading…</p>';

// Compare with the browser's reset state. A single select often has no explicit selected attribute.
function changed(form) {
  return [...form.elements].some(el => {
    if (!el.matches?.('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]),select,textarea') ||
        el.matches(':disabled') || el.readOnly) return false;
    if (el.type === 'checkbox' || el.type === 'radio') return el.checked !== el.defaultChecked;
    if (el.tagName !== 'SELECT') return el.value !== el.defaultValue;
    const options = [...el.options];
    if (el.multiple) return options.some(option => option.selected !== option.defaultSelected);
    let initial = options.findLastIndex(option => option.defaultSelected);
    if (initial < 0 && el.size <= 1) initial = options.findIndex(option => !option.matches(':disabled'));
    return el.selectedIndex !== initial;
  });
}
function markDraft(form, edited) {
  const badge = form.querySelector('[data-edit-status]');
  if (!edited) {
    form.removeAttribute('data-edited');
    badge?.remove();
    return;
  }
  form.setAttribute('data-edited', '');
  if (badge) return;
  const submit = form.querySelector('button[type=submit]');
  if (!submit) return;
  const status = document.createElement('span');
  status.dataset.editStatus = '';
  status.textContent = 'Unsaved changes';
  submit.after(status);
}
function watchForms(update) {
  function track(event) {
    const form = event.target.closest?.('form[data-drawer-form]');
    if (!form) return;
    markDraft(form, changed(form));
    update(form);
  }
  document.addEventListener('input', track);
  document.addEventListener('change', track);
  document.addEventListener('reset', event => {
    queueMicrotask(() => { if (!event.defaultPrevented) track(event); });
  });
}
// Track edit revisions only. No field values are copied to storage.
const revisions = new WeakMap();
function savedForms(forms) {
  const sent = forms.map(form => [form, revisions.get(form)]);
  return () => {
    for (const [form, version] of sent) {
      if (version === revisions.get(form)) markDraft(form, false);
    }
    syncDrafts();
  };
}
function deferRefresh(root) {
  if (!root?.querySelector('form[data-edited]')) return false;
  root.removeAttribute('aria-busy');
  toast('Saved. Newer edits are still on this screen. Reload after finishing them.');
  return true;
}
function warnBeforeLeave(event) {
  if (!document.querySelector('form[data-edited]')) return;
  event.preventDefault();
  event.returnValue = true;
}
function syncDrafts() {
  unsaved = !!dialog?.querySelector('form[data-edited]');
  if (document.querySelector('form[data-edited]')) addEventListener('beforeunload', warnBeforeLeave);
  else removeEventListener('beforeunload', warnBeforeLeave);
}
watchForms(form => {
  revisions.set(form, (revisions.get(form) ?? 0) + 1);
  if (dialog?.contains(form)) {
    const pending = dialog.querySelector('.record-nav[aria-busy]');
    if (pending) { ++loading; pending.removeAttribute('aria-busy'); }
  }
  syncDrafts();
});
// Explain the form actually offered to this assignment. Never infer permission from a role name,
// create a submit control, copy a field value, or select a decision on the user's behalf.
const taskHints = new Map(Object.entries({
  '/v1/ticketing/items': 'Name the darshan or seva and choose its type. You can propose the price after saving.',
  '/v1/ticketing/tariffs': 'Enter the proposed price and the first day it should apply. Another authorised person must approve it.',
  '/v1/ticketing/tariffs/approve': 'Check the amount and effective date against the approved terms before recording your decision.',
  '/v1/ticketing/slots': 'Choose the date. The day runs 24 hours with no limit; set times or a limit only if the day needs them.',
  'module-request': 'Check the module name and requested change. Explain why the temple needs it. The Ministry reviews the request.',
  'module-request-handle': 'Check the dependencies. Forwarding creates a proposal for a different officer to review.',
  'module-decision': 'Check the proposed change and its impact on existing commitments before deciding.',
  'till-request': 'Ask the Ticketing Supervisor for change at your assigned counter.',
  'till-accept': 'Count the opening cash and enter the amount you actually received.',
  'till-issue': 'Confirm the counter and cashier before handing over the opening cash.',
  'till-close': 'Count the notes and coins by denomination. A different person will check the handover.',
  'refund-request': 'Check the payment and amount. Explain the reason for the refund so another person can review it.',
  'reprint-request': 'Check the ticket number. Explain why the original needs to be replaced.',
  'booking-create': 'Confirm the nights, room type and number of guests before reserving rooms.',
  'booking-checkin': 'Match the guest to the booking and confirm the assigned room numbers.',
  'booking-checkout': 'Check the stay and any outstanding charges before ending the booking.',
  'task-complete': 'Confirm what was cleaned. The room still needs inspection before release.',
  'donation-issue': 'Check the fund and amount already received. This creates a receipt and does not collect payment.',
  'box-open': 'Compare the physical seal with the seal on record before beginning the count.',
  'hundi-count': 'Count each denomination separately. A witness must verify the count.',
  'remittance-record': 'Match the deposit amount and bank reference to the collection.',
  'request-create': 'Choose the kind of purchase, then the item, quantity and date needed. A different officer reviews your request.',
  'indent-raise': 'An indent is a purchase request. List the items and estimated costs against an approved budget.',
  'quote-record': 'Match this supplier quotation to the approved purchase request.',
  'order-prepare': 'Check the supplier, quantities and prices before sending the order for approval.',
  'invoice-record': 'Compare the invoice with the order and the quantities actually received.',
  'plan-create': 'Choose the service date and meal. Check the expected portions before planning ingredients.',
  'batch-produce': 'Record what was made and which ingredient lots were used.',
  'coupon-serve': 'Check the service and remaining quantity before recording portions served.',
  'asset-register': 'Check for an existing tag first. Record where the asset is kept.',
  'fault-report': 'Identify the asset and describe the fault so the maintenance team can assign the repair.',
  'order-repair': 'Record the work completed and supporting evidence for sign-off.',
  'ritual-schedule': 'Check the service date and time against the calendar before scheduling.',
  'ritual-assign': 'Check the priest’s qualifications and availability for this service.',
  'ritual-fulfil': 'Confirm the service took place before marking it complete.',
  'governance-resolution-new': 'State the decision needed and include the supporting information for members.',
  'governance-vote': 'Read the resolution and supporting material before recording your vote.',
  'staffing-assign': 'Check the worker and shift times before assigning the duty.',
  'staffing-attendance': 'Record the actual attendance for this worker and shift.',
  'staffing-payroll-new': 'Choose a completed period and check attendance corrections before proposing payroll.',
  'sanitation-schedule': 'Choose the area, checklist and time for the cleaning round.',
  'sanitation-inspect': 'Compare each checklist item with the work completed and record any follow-up.',
  'hall-propose': 'Check the hall details and proposed charges before requesting approval.',
  'application-create': 'Check the application period and eligibility before entering applicant details.',
  'oversight-respond': 'Address the issue raised and explain what has been done and what remains.',
  'oversight-step-report': 'Describe the corrective work and provide evidence for the reviewing officer.',
  'oversight-visit-new': 'Check the temple and date, then explain what needs to be verified on site.',
  'tender-create': 'Describe the work and check the value and submission deadline before routing the draft.',
  'vendor-register': 'Check whether the supplier is already registered before adding its details.',
  'heritage-intake': 'Check the item description and custody details against the item received.',
  'heritage-value': 'Record the valuation date and basis for the amount.',
  'festival-create': 'Confirm the festival dates and location before planning staff and services.',
  'festival-submit': 'Check the draft plan and assigned responsibilities before requesting approval.',
  'amenity-point-create': 'Identify the service and location so staff can find the right point.',
  'amenity-return': 'Match the claim token and item before recording the return.',
  'property-register': 'Check the property reference and location against the register.',
  'lease-propose': 'Confirm the property, lease period and rent before requesting approval.',
  'grievance-record': 'Describe the issue and check for an existing complaint before creating a new reference.',
  'grievance-assign': 'Choose the person responsible for following up on this complaint.',
  'grievance-resolve': 'Record how the complaint was addressed and check the response before closing.',
  'closure-propose': 'Check which bookings and services would be affected during the closure.',
  'waitlist-assisted': 'Check the service date and party size. A waiting list entry does not guarantee a booking.',
  'counter-offerings': 'Only checked tickets can be sold at this counter in selected mode. Choose Pause sales to stop new sales.',
  'printer-assign': 'Match the printer to the correct counter before saving the assignment.',
  'policy-approve': 'Check the proposed values and the date they take effect before approving.',
}));

function explainTasks(root) {
  if (!root || root.querySelector('[data-module-milestones], .acc-page')) return;
  for (const form of root.querySelectorAll('form[data-drawer-form]')) {
    if (form.dataset.taskHelp || form.closest('tr, [hidden]') || !form.querySelector('button[type="submit"]:not(:disabled)')) continue;
    const hint = taskHints.get(form.dataset.form) ?? taskHints.get(form.getAttribute('action'));
    const fields = [...form.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(f => !f.disabled && !f.readOnly);
    if (hint) form.dataset.specificHint = '1';
    if (!hint && fields.length < 3) continue;
    form.dataset.taskHelp = 'true';
    const tip = document.createElement('div');
    tip.className = 'task-tip';
    tip.textContent = hint ?? '';
    if (fields.length >= 3) {
      const jump = document.createElement('button');
      jump.type = 'button';
      jump.className = 'btn-secondary';
      const incomplete = () => fields.filter(f => f.isConnected && f.willValidate && !f.validity.valid && f.getClientRects().length);
      const update = () => {
        const first = incomplete()[0];
        jump.hidden = !first;
        jump.textContent = first?.validity.valueMissing ? 'Go to next required field' : 'Check field';
        tip.hidden = !hint && !first;
      };
      jump.addEventListener('click', () => {
        const field = incomplete()[0];
        if (field) { field.focus({ preventScroll: true }); field.scrollIntoView({ block: 'center' }); }
        update();
      });
      form.addEventListener('input', update);
      form.addEventListener('change', update);
      form.addEventListener('reset', () => queueMicrotask(update));
      form.closest('details')?.addEventListener('toggle', update);
      tip.append(jump);
      requestAnimationFrame(update);
    }
    form.before(tip);
  }
}
explainTasks(find('main#main'));
document.addEventListener('myp:main-updated', () => explainTasks(find('main#main')));

// The drawer's single main form gets a sticky footer: its own submit button (moved, not copied, so it still submits), then Cancel.
// Save is never disabled for lack of changes: submitting the values as shown stays possible, exactly as before.
function enhanceForms(layer) {
  explainTasks(layer);
  const forms = [...layer.querySelectorAll('.drawer-body form[data-drawer-form]')];
  for (const form of forms) {
    const submit = form.querySelector('button[type=submit]');
    if (submit && !submit.querySelector('kbd') && forms.length === 1) submit.title = 'Save (Ctrl+Enter)';
  }
  if (forms.length !== 1) return;
  const form = forms[0];
  const submit = form.querySelector(':scope > button[type=submit]');
  if (!submit) return;
  form.classList.add('drawer-primary-form');
  const footer = document.createElement('div');
  footer.className = 'form-footer';
  const error = form.querySelector(':scope > [data-form-error]');
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'btn-secondary';
  cancel.dataset.drawerCancel = '';
  cancel.textContent = 'Cancel';
  const note = document.createElement('span');
  note.className = 'footer-note';
  note.innerHTML = '<kbd>Ctrl</kbd> <kbd>Enter</kbd> to save';
  submit.before(footer);
  if (error) footer.append(error);
  // Cancel comes after the submit button, so the form's first button is still the one that submits. A second action of the same form
  // (data-footer-extra, e.g. the hundi count's Save draft) sits between them.
  footer.append(note, submit, ...form.querySelectorAll(':scope > button[data-footer-extra]'), cancel);
}
// Add durable guidance alongside native browser validation. Keep existing hint IDs intact.
let fieldNoteId = 0;
function clearFieldNote(field) {
  const id = field.dataset.fieldNote;
  if (!id) return;
  document.getElementById(id)?.remove();
  const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(value => value && value !== id);
  if (ids.length) field.setAttribute('aria-describedby', ids.join(' '));
  else field.removeAttribute('aria-describedby');
  field.removeAttribute('aria-invalid');
  delete field.dataset.fieldNote;
}
function showFieldNote(field, message, source) {
  let note = field.dataset.fieldNote && document.getElementById(field.dataset.fieldNote);
  if (!note) {
    note = document.createElement('span');
    note.className = 'field-error';
    note.id = 'staff-field-note-' + ++fieldNoteId;
    const anchor = field.matches('[type=radio],[type=checkbox]') ? field.closest('label') : field.closest('.money-field');
    (anchor ?? field).insertAdjacentElement('afterend', note);
    field.dataset.fieldNote = note.id;
    field.setAttribute('aria-describedby', [field.getAttribute('aria-describedby'), note.id].filter(Boolean).join(' '));
    field.setAttribute('aria-invalid', 'true');
  }
  note.dataset.source = source;
  note.textContent = message;
}
function clearFormNotes(form) {
  form.querySelector('[data-recovery]')?.remove();
  for (const field of form.querySelectorAll('[data-field-note]')) clearFieldNote(field);
  const error = form.querySelector('[data-form-error]');
  if (error) error.textContent = '';
}
function noteTarget(field) {
  if (field.type !== 'radio' || !field.name) return field;
  return [...field.form.elements].find(other => other.type === 'radio' && other.name === field.name && other.willValidate) ?? field;
}
function validationText(field) {
  if (field.form?.dataset?.form === 'donation-issue' && field.validity.valueMissing) {
    if (field.name === 'reference') return 'Enter the reference from the payment confirmation before issuing a receipt.';
    if (field.name === 'donor.name') return 'Enter the donor’s name, or choose Anonymous to omit their details.';
  }
  if (field.validity.patternMismatch && field.name === 'amount' && field.closest('.money-field')) {
    return 'Enter up to 9 digits and 2 decimal places, for example 500.00.';
  }
  // A field that says its own rule (title) shows that rule, not the browser's "Please match the requested format".
  if (field.validity.patternMismatch && field.title) return field.title;
  return field.validationMessage;
}
document.addEventListener('invalid', event => {
  const field = event.target;
  if (!field.form?.matches('[data-drawer-form]') || !field.validationMessage) return;
  for (let parent = field.parentElement; parent; parent = parent.parentElement) {
    if (parent.matches('details')) parent.open = true;
  }
  showFieldNote(noteTarget(field), validationText(field), 'browser');
}, true);
function refreshFieldNote(event) {
  const control = event.target;
  if (!control.form?.matches('[data-drawer-form]')) return;
  const field = noteTarget(control);
  if (!field.dataset.fieldNote) return;
  const note = document.getElementById(field.dataset.fieldNote);
  if (note?.dataset.source === 'server') {
    const error = field.form.querySelector('[data-form-error]');
    if (error && error.textContent === note.textContent) {
      error.textContent = '';
      field.form.querySelector('[data-recovery]')?.remove();
    }
  }
  if (field.validationMessage) showFieldNote(field, validationText(field), 'browser');
  else clearFieldNote(field);
}
document.addEventListener('input', refreshFieldNote);
document.addEventListener('change', refreshFieldNote);
document.addEventListener('reset', event => {
  if (event.target.matches('[data-drawer-form]')) queueMicrotask(() => {
    if (!event.defaultPrevented) clearFormNotes(event.target);
  });
});
function revealFormError(error, field, status = 400, code = '') {
  const form = error.closest('form');
  if (form) {
    form.querySelector('[data-recovery]')?.remove();
    error.after(resolutionForForm(form, status, code));
  }
  if (!error.isConnected) return;
  let target = error;
  if (field?.matches('input:not([type=hidden]):enabled,select:enabled,textarea:enabled')) {
    for (let parent = field.parentElement; parent; parent = parent.parentElement) {
      if (parent.matches('details')) parent.open = true;
    }
    if (field.getClientRects().length) {
      showFieldNote(field, error.textContent, 'server');
      target = field;
    }
  }
  if (target === error) error.tabIndex = -1;
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'center', inline:'nearest'});
}

// The rows of the list behind the drawer (J/K or the arrow keys step through them).
// Only links in the same table or list as the record that is open count (not the page's other drawer links).
function recordLinks(current) {
  const list = current?.closest('tbody, ul, ol');
  if (!list) return current ? [current] : [];
  const seen = new Set();
  return [...list.querySelectorAll('a[data-opens-drawer]')].filter(link => {
    if (link.closest('tbody, ul, ol') !== list || link.closest('[hidden]') || seen.has(link.href)) return false;
    seen.add(link.href);
    return true;
  });
}
function recordControls(layer, list, url, move) {
  const keys = layer.querySelector('.drawer-keys');
  const index = list.findIndex(link => link.href === url);
  if (!keys || list.length < 2 || index < 0) return;
  const nav = document.createElement('nav');
  nav.className = 'record-nav';
  nav.setAttribute('aria-label', 'Browse records');
  const button = (delta, name, shortcut) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.disabled = !list[index + delta];
    el.title = name + ' record (' + shortcut + ')';
    el.setAttribute('aria-label', name + ' record');
    el.setAttribute('aria-keyshortcuts', shortcut);
    el.innerHTML = '<span aria-hidden="true">' + (delta < 0 ? '‹' : '›') + '</span>';
    el.addEventListener('click', () => move(delta));
    return el;
  };
  const position = document.createElement('span');
  position.textContent = (index + 1) + ' of ' + list.length;
  position.setAttribute('role', 'status');
  nav.append(button(-1, 'Previous', 'K'), position, button(1, 'Next', 'J'));
  keys.replaceWith(nav);
}
function siblings() {
  // A record can appear in multiple tables. Prefer the list the user actually opened.
  if (opener?.isConnected && opener.matches('a[data-opens-drawer]')) return recordLinks(opener);
  const url = stack[0] ? new URL(stack[0].url, location.href).href : '';
  const current = [...document.querySelectorAll('main#main a[data-opens-drawer]')].find(a => a.href === url && !a.closest('[hidden]'));
  return recordLinks(current);
}
function markRow(url) {
  for (const row of document.querySelectorAll('main#main tr[data-row-current]')) row.removeAttribute('data-row-current');
  const link = siblings().find(a => a.href === new URL(url, location.href).href);
  link?.closest('tr')?.setAttribute('data-row-current', '');
}
function render() {
  const top = stack.at(-1);
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.className = 'drawer';
    dialog.addEventListener('cancel', event => { event.preventDefault(); if (!dialog.querySelector('dialog.modal[open]')) requestClose(); });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) requestClose();
    });
    document.body.append(dialog);
  }
  const ghosts = stack.slice(0, -1).slice(-2).map(entry => {
    const title = new DOMParser().parseFromString(entry.html ?? '', 'text/html').querySelector('h2')?.textContent ?? '';
    const ghost = document.createElement('div');
    ghost.className = 'drawer-ghost';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.innerHTML = '<h2></h2>';
    ghost.querySelector('h2').textContent = title;
    return ghost;
  });
  const layer = document.createElement('div');
  layer.className = 'drawer-layer';
  const scroller = document.createElement('div');
  scroller.className = 'drawer-scroll';
  scroller.innerHTML = top.html ?? skeleton;
  layer.append(scroller);
  dialog.replaceChildren(...ghosts, layer);
  dialog.classList.toggle('stacked', stack.length > 1);
  syncDrafts();
  if (top.html) {
    dialog.dataset.size = sizeFor(top, layer);
    enhanceInputs(layer);
    enhanceForms(layer);
    if (stack.length === 1) recordControls(layer, siblings(), new URL(top.url, location.href).href, step);
    markRow(stack[0].url);
  } else dialog.dataset.size ||= 'compact';
  const heading = layer.querySelector('h2');
  if (heading?.id) { dialog.setAttribute('aria-labelledby', heading.id); heading.tabIndex = -1; }
  if (!dialog.open) dialog.showModal();
  if (top.html) {
    guideWork(layer);
    document.dispatchEvent(new CustomEvent('myp:record-open', { detail: top.url }));
  }
  (heading ?? layer.querySelector('[data-drawer-close]'))?.focus();
}
// Closing with unsaved edits asks first, inside the drawer (no browser prompt).
function guard(then) {
  if (!unsaved || !dialog) { then(); return; }
  const layer = dialog.querySelector('.drawer-layer');
  if (layer.querySelector('.discard-bar')) { layer.querySelector('.discard-bar [data-keep]')?.focus(); return; }
  const bar = document.createElement('div');
  bar.className = 'discard-bar';
  bar.setAttribute('role', 'alertdialog');
  bar.setAttribute('aria-label', 'Unsaved changes');
  bar.innerHTML = '<p>Discard your unsaved changes?</p><button type="button" class="btn-secondary" data-keep>Keep editing</button><button type="button" data-discard>Discard</button>';
  layer.prepend(bar);
  bar.querySelector('[data-keep]').addEventListener('click', () => { bar.remove(); dialog?.querySelector('h2')?.focus(); });
  bar.querySelector('[data-discard]').addEventListener('click', () => {
    for (const form of layer.querySelectorAll('form[data-edited]')) markDraft(form, false);
    syncDrafts();
    bar.remove();
    then();
  });
  bar.querySelector('[data-keep]').focus();
}
function requestClose() { guard(closeAll); }
function focusRecord(link) {
  if (!link?.isConnected || !link.getClientRects().length) return false;
  link.focus({ preventScroll: true });
  const rect = link.getBoundingClientRect();
  const top = (find('.topbar')?.getBoundingClientRect().bottom ?? 0) + 8;
  if (rect.top < top || rect.bottom > innerHeight - 8 || rect.left < 0 || rect.right > innerWidth) {
    link.scrollIntoView({ block: 'center', inline: 'nearest' });
  }
  return true;
}
function closeDom() {
  ++loading;
  stack = [];
  dialog?.close();
  document.dispatchEvent(new CustomEvent('myp:record-closed'));
  dialog?.remove();
  dialog = null;
  syncDrafts();
  for (const row of document.querySelectorAll('main#main tr[data-row-current]')) row.removeAttribute('data-row-current');
  const href = opener?.getAttribute?.('href');
  if (!focusRecord(opener)) { const title = find('main h1'); if (title) { title.tabIndex = -1; title.focus(); } }
  opener = null;
  // An edit in the drawer may change the page underneath: refresh it in place once the URL has settled, keeping scroll and focus.
  if (dirty) {
    dirty = false;
    setTimeout(() => refreshMain(baseUrl, 'Updated').then(() => {
      if (dialog) return;
      const again = href && [...document.querySelectorAll('main#main a[href]')].find(a => a.getAttribute('href') === href && a.getClientRects().length);
      if (!focusRecord(again)) focusRecord(find('main#main'));
    }), 50);
  }
}
function closeAll() {
  if (!stack.length) return;
  const pushed = stack.length - (deepLinked ? 1 : 0);
  closeDom();
  if (pushed > 0) {
    ignorePop++;
    if (deepLinked) pendingBase = closeTo;
    history.go(-pushed);
  } else if (deepLinked) history.replaceState(null, '', closeTo);
  deepLinked = false;
}
async function open(url, from) {
  // As before the modernisation: the drawer opens, and the URL moves, once its content has arrived (an opened drawer always has
  // its content). While it loads, the link that opened it is marked busy.
  const first = !stack.length;
  const ticket = ++loading;
  const trigger = from instanceof Element ? from : null;
  trigger?.setAttribute('aria-busy', 'true');
  const entry = await loadEntry(url).finally(() => trigger?.removeAttribute('aria-busy'));
  if (ticket !== loading) return;
  if (!entry) { location.assign(url); return; }
  if (first && !stack.length) { opener = from ?? document.activeElement; baseUrl = location.href; }
  stack.push({ url, ...entry });
  history.pushState({ drawer: stack.length }, '', url);
  render();
}
// J/K: replace the drawer with the next or previous row's record (same depth; the URL follows).
async function step(delta) {
  if (stack.length !== 1 || !dialog || dialog.querySelector('button[aria-busy=true]')) return;
  const list = siblings();
  const index = list.findIndex(a => a.href === new URL(stack[0].url, location.href).href);
  const next = index < 0 ? null : list[index + delta];
  if (!next) return;
  guard(async () => {
    const ticket = ++loading;
    const current = stack[0];
    const nav = dialog.querySelector('.record-nav');
    nav?.setAttribute('aria-busy', 'true');
    const entry = await loadEntry(next.href);
    if (ticket !== loading || !dialog || stack[0] !== current) return;
    nav?.removeAttribute('aria-busy');
    if (!entry) {
      for (const form of dialog.querySelectorAll('form[data-drawer-form]')) markDraft(form, changed(form));
      syncDrafts();
      const error = document.createElement('p');
      error.className = 'record-nav-error';
      error.setAttribute('role', 'alert');
      error.textContent = 'Could not load the record. Try again.';
      dialog.querySelector('.record-nav-error')?.remove();
      nav?.closest('.drawer-head')?.after(error);
      return;
    }
    stack[0] = { url: next.href, ...entry };
    history.replaceState({ drawer: 1 }, '', next.href);
    opener = next;
    render();
  });
}
async function back() {
  if (stack.length > 1) { guard(() => history.back()); return; }
  const link = dialog?.querySelector('a[data-drawer-back]');
  if (!link) return;
  guard(async () => {
    const entry = await loadEntry(link.href);
    if (entry) { stack[0] = { url: link.href, ...entry }; history.replaceState({ drawer: 1 }, '', link.href); render(); }
  });
}
// Browser Back/Forward already moved the URL. Return to the edited entry before asking,
// then replay the traversal only after discard so Keep editing also preserves Forward.
let restoreTraversal = 0;
addEventListener('popstate', async event => {
  if (restoreTraversal) {
    const delta = restoreTraversal;
    restoreTraversal = 0;
    guard(() => history.go(delta));
    return;
  }
  if (ignorePop) {
    ignorePop--;
    if (pendingBase) { history.replaceState(null, '', pendingBase); pendingBase = ''; }
    return;
  }
  ++loading;
  const depth = event.state?.drawer ?? 0;
  if (unsaved && depth !== stack.length) {
    restoreTraversal = depth - stack.length;
    history.go(-restoreTraversal);
    return;
  }
  if (depth < stack.length) {
    stack.length = depth;
    if (depth === 0) closeDom();
    else {
      const entry = stack.at(-1);
      if (entry.refresh) {
        const fresh = await loadEntry(entry.url);
        if (stack.at(-1) !== entry) return;
        if (!fresh) { location.assign(entry.url); return; }
        Object.assign(entry, fresh);
        entry.refresh = false;
      }
      render();
    }
  } else if (depth > stack.length) {
    const entry = await loadEntry(location.href);
    if (entry) { stack.push({ url: location.href, ...entry }); render(); }
  }
});
document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('button[data-drawer-cancel]') && dialog?.contains(target)) { requestClose(); return; }
  const link = target?.closest('a');
  if (!link) return;
  if (link.matches('a[data-opens-drawer]')) { event.preventDefault(); guard(() => open(link.href, link)); }
  else if (dialog?.contains(link)) {
    event.preventDefault();
    if (link.matches('[data-drawer-link]')) guard(() => open(link.href));
    else if (link.matches('[data-drawer-back]')) back();
    else if (link.matches('[data-drawer-close]')) requestClose();
    else guard(() => location.assign(link.href));
  }
});
document.addEventListener('keydown', event => {
  if (!dialog || event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || dialog.querySelector('dialog.modal[open]')) return;
  // Repeated native dialog cancel events may be non-cancelable after a prevented close.
  // Route Escape on an edited drawer through the same guard as its close link.
  if (unsaved && event.key === 'Escape' && !event.isComposing && !document.querySelector('dialog[open]:not(.drawer)')) {
    event.preventDefault();
    if (!event.repeat) requestClose();
    return;
  }
  const typing = event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable=true]');
  if (typing) return;
  if (event.key === 'j' || event.key === 'ArrowDown' && event.target === dialog.querySelector('h2')) { event.preventDefault(); step(1); }
  else if (event.key === 'k' || event.key === 'ArrowUp' && event.target === dialog.querySelector('h2')) { event.preventDefault(); step(-1); }
});
// Ctrl/Cmd+Enter submits the form being edited.
document.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
  const form = event.target instanceof Element ? event.target.closest('form') : null;
  const submit = form?.querySelector('button[type=submit]');
  if (form && submit && !submit.disabled) { event.preventDefault(); form.requestSubmit(submit); }
});
resumeWork();
function guideMain() {
  const main = find('main#main');
  enhanceInputs(main);
  guideWork(main);
}
guideMain();
installReferences();
document.addEventListener('myp:main-updated', guideMain);
const notice = takeOutcome();
if (notice) toast(notice, { timeout: 7000 });
// A deep link arrives with the drawer already rendered; upgrade it in place.
const initial = find('aside[data-drawer]');
if (initial) {
  deepLinked = true;
  closeTo = initial.querySelector('a[data-drawer-close]')?.href ?? location.pathname;
  opener = find(`main#main a[data-opens-drawer][href="${CSS.escape(location.pathname + location.search)}"]`);
  baseUrl = closeTo;
  stack = [{ url: location.href, html: initial.innerHTML, size: initial.dataset.size ?? '' }];
  initial.remove();
  for (const part of document.querySelectorAll('header[inert], main[inert]')) part.removeAttribute('inert');
  history.replaceState({ drawer: 1 }, '', location.href);
  render();
}

// Purchases of any kind of goods (GK-1): these refusals mean something else in other modules, so the purchase forms say them in their own words.
const purchaseErrors = {
  invalid_kind: 'Choose the kind of purchase from the list.',
  item_required: 'Name what is needed, in 2 to 80 characters (for example LED bulb 9W).',
  goods_name_required: 'Say exactly what to buy on each "Other goods" row, in 2 to 80 characters (for example LED bulb 9W).',
  invalid_unit: 'Choose how it is counted (piece, box, litre...).',
  invalid_line: 'Enter a whole number for the quantity and a rate above zero on each row.',
  duplicate_line: 'The same item is on two rows. Put the whole quantity on one row.',
};
const formErrors = {
  governance_module_not_active: 'The Governance module must be active for this temple. Check its status in the Ministry module catalogue.',
  period_already_exported: 'This period overlaps an existing payroll proposal or export. Review the payroll register before choosing another period.',
  attendance_incomplete: 'Record attendance for every assigned worker on published shifts in this period before proposing payroll.',
  period_too_long: 'Choose a shorter payroll period. The end date must be within 92 days of the start date.',
  statement_already_imported: 'This statement reference has already been imported. Open the existing statement in the Statements table to review it.',
  estate_module_not_active: 'Property and leases must be active for this temple. Check its status in the module catalogue before continuing.',
  concession_still_open: 'Bidding is still open. You can award this concession after bidding closes.',
  bid_below_reserve: 'Enter a yearly fee at or above the concession reserve fee.',
  bid_not_above_highest_by_step: 'Increase the yearly fee by at least the minimum bid increase over the current highest bid.',
  // Festival Control extensions (pre-GCP batch 9, FV-1 … FV-7).
  broadcaster_not_independent: 'You drafted this notice. Another person of the control room sends it to devotees.',
  notice_already_broadcast: 'This notice revision was already sent to devotees.',
  broadcast_limit_reached: 'The broadcasts allowed for today have been sent.',
  devotee_sms_not_configured: 'Devotee SMS is not configured here, so nothing can be sent.',
  approver_not_independent: 'You wrote this announcement. Another person approves it.',
  invalid_zones: 'Choose zones of this festival.',
  price_list_draft_open: 'A price list draft is already open for this festival.',
  counter_kind_not_allowed: 'One of the items is for a counter kind that may not sell.',
  price_list_not_approved: 'No approved price list yet: sales cannot start.',
  counter_not_open: 'The counter is not open.',
  item_not_for_counter: 'That item is not sold at this counter.',
  sale_not_voidable: 'This sale cannot be voided.',
  void_window_passed: 'The time to void this sale has passed.',
  void_approver_not_independent: 'You made or asked to void this sale. Another person of the control room decides.',
  void_decision_pending: 'A void is waiting for a decision; decide it before closing.',
  counter_still_open: 'The control room closes the counter first.',
  counter_session_already_declared: 'The cash for this session was already declared.',
  acceptor_not_independent: 'You declared this cash. Another person of the control room accepts the difference.',
  feed_exists: 'A feed with this code already exists.',
  review_not_open: 'This review is no longer open.',
  realign_blocked_by_shifts: 'Shifts are planned for the old dates. Cancel them before moving the plan.',
  realign_into_past: 'The plan cannot move into the past.',
  invalid_shift: 'Enter how many days to move the plan, within the allowed range.',
  calendar_review_open: 'A calendar change review is still open for this plan.',
  forecast_required: 'Prepare a demand forecast before going live.',
  agency_not_allowed: 'Choose an allowed agency.',
  category_not_referable: 'Incidents of this category are not referred to outside agencies.',
  referral_already_open: 'This incident already has an open referral to that agency.',
  summary_required: 'Describe what the agency needs to know (no names or phone numbers).',
  summary_has_personal_data: 'Remove phone numbers, ID numbers and e-mail addresses from the summary.',
  simulator_unavailable: 'The agency simulator is not available here.',
  // Counter cash tills (M04-02).
  till_self_issue_refused: 'You cannot issue a float to yourself. Another supervisor issues it.',
  float_over_limit: 'This float is above the limit in the counter till policy.',
  till_already_live: 'This counter or cashier already has a till that has not been received back.',
  not_till_cashier: 'Only the cashier this till was issued to can do this.',
  till_receiver_not_independent: 'The cashier cannot receive their own cash. Another supervisor receives it.',
  till_not_open: 'There is no open till for this cashier at this counter.',
  till_not_issued: 'This float is no longer waiting to be accepted.',
  till_not_closing: 'This till is not waiting for its cash to be received.',
  till_not_in_review: 'This till has no variance waiting for a decision.',
  count_mismatch_denominations: 'The total does not match the notes and coins counted.',
  count_required: 'Enter the amount counted.',
  // Stores movements (M07-02).
  stores_lot_qc_hold: 'This lot is on quality-check hold and cannot be issued.',
  stores_lot_qc_failed: 'This lot failed its quality check. It can only be returned to the supplier.',
  transfer_not_in_transit: 'This transfer has already been received.',
  count_pending: 'A count of this lot is already waiting for approval.',
  count_stale: 'Stock has moved since this count. Reject it and count again.',
  count_already_decided: 'This count has already been decided.',
  issue_already_acknowledged: 'This issue has already been acknowledged.',
  more_than_issued: 'You cannot receive more than was issued.',
  same_location: 'Choose a different destination.',
  // Jewellery and heritage (module 15).
  revaluation_required: 'This item already has a valuation. Record a revaluation instead.',
  revaluation_pending: 'A revaluation of this item is waiting for approval.',
  authoriser_not_independent: 'The person who authorises cannot be the requester, the recipient or the custodian.',
  custodian_cannot_receive: 'The custodian who handed the item over cannot also be the recipient.',
  self_issue_refused: 'You cannot request an issue to yourself.',
  not_issue_recipient: 'Only the named recipient can do this.',
  not_inspector: 'Only the inspector can record this.',
  not_discrepancy_owner: 'Only the person it is assigned to can respond.',
  inspector_holds_items: 'The inspector cannot inspect items they hold.',
  recipient_not_eligible: 'The recipient must have a current ritual assignment at this temple.',
  heritage_rules_pending: 'The department has not yet approved the jewellery and heritage rules.',
  // Staff & Governance meetings (module 17).
  linked_record_not_found: 'This temple has no sanitation action or work order with that number.',
  linked_record_unresolved: 'The linked sanitation action or work order is not yet verified or closed.',
  signatory_restrained_by_court_order: 'A court order in force restrains you from signing for the temple.',
  only_delegator_activates: 'Only the delegator can activate the acting assignment.',
  delegation_not_approved: 'The delegation is not approved.',
  outside_delegation_dates: 'The acting assignment can be activated only within the delegation dates.',
  authority_not_delegable: 'Your authority instrument for that action does not allow delegation.',
  permission_not_held: 'You do not hold one of those permissions in this assignment.',
  redelegation_not_allowed: 'An acting officer cannot delegate again.',
  grant_not_withdrawn: 'The acting assignment could not be withdrawn; nothing was changed. Try again.',
  no_committee_in_force: 'There is no committee in force to hold a meeting.',
  committee_held_by_court_order: 'A stay order holds this committee; nothing can be recorded until it is lifted.',
  invalid_meeting_date: 'Use a date from today to 90 days ahead.',
  venue_required: 'Enter the venue.',
  invalid_agenda: 'Enter 1 to 20 agenda items of 3 to 160 characters.',
  agenda_resolution_not_found: 'An agenda item names a resolution number this temple does not have.',
  meeting_not_yet_held: 'The meeting date has not come yet.',
  meeting_already_recorded: 'This meeting has already been recorded.',
  not_committee_member: 'Only committee members can be recorded as present.',
  minutes_required: 'Minutes are required when the meeting has quorum (10 to 5000 characters).',
  minutes_signed: 'The minutes are signed and cannot be changed.',
  meeting_not_held: 'The meeting was not held with quorum.',
  owner_not_in_committee: 'The owner must be a committee member.',
  followup_text_required: 'Describe the action (5 to 300 characters).',
  owner_required: 'Enter the owner.',
  invalid_due_date: 'Use a due date from today to a year ahead.',
  // Tenders, contracts and works (module 16).
  acknowledgement_required: 'The contractor must acknowledge the measurement before it is checked.',
  already_declared: 'You have already declared your interest for this tender.',
  already_evaluated: 'You have already evaluated this bid.',
  already_signed: 'You have already signed this award; a different sanctioner signs next.',
  amendment_already_decided: 'This amendment has already been decided.',
  amendment_already_pending: 'Another amendment of this contract is waiting for a decision.',
  assignment_required: 'Choose an assignment first.',
  award_above_estimate_limit: 'The recommended bid is above the estimate by more than the rules allow; retender or revise.',
  award_bid_missing: 'The awarded bid could not be found.',
  award_decided: 'The award has already been decided.',
  award_signatures_in_progress: 'Signatures on the award have started; it can no longer be cancelled here.',
  bid_after_due_time: 'The bid due time has passed.',
  bid_already_received: 'This vendor already has a bid on this tender; withdraw it first.',
  bid_not_found: 'That bid is not on this tender.',
  bid_not_live: 'That bid is no longer live.',
  bid_period_too_short: 'The bid period is shorter than the rules require; move the due date later.',
  bill_already_decided: 'This bill has already been decided.',
  bill_not_approved: 'The bill is not approved for payment.',
  bills_unsettled: 'Some bills are not yet paid or rejected.',
  city_required: 'Enter the vendor\'s city.',
  contract_changed_meanwhile: 'The contract changed while you were working. Reload and try again.',
  contract_differs_from_award: 'The contract must match the award (items, rates and value).',
  contract_exists: 'This tender already has a contract.',
  contract_not_active: 'The contract is not active.',
  contract_not_awaiting_acceptance: 'The contract is not waiting for the vendor\'s acceptance.',
  contract_not_completed: 'The contract is not completed.',
  contract_not_draft: 'The contract is no longer a draft.',
  contract_not_found: 'That contract was not found.',
  corrigendum_must_extend: 'A corrigendum must move the due time later by at least the minimum notice.',
  declaration_required: 'Declare any conflict of interest before evaluating.',
  defect_liability_period_running: 'The defect liability period is still running.',
  // Accommodation stay (src/housekeeping.ts stayRequest, assign; src/accommodation-pages.ts).
  choose_who: 'Choose who goes to the room.',
  choose_a_person: 'Choose who goes to the room.',
  not_a_housekeeper: 'That person is not on the housekeeping or maintenance crew. Choose someone from the list.',
  cleaning_already_sent: 'A cleaner is already on the way to this room. Mark that done first.',
  repair_already_sent: 'A repair is already on the way to this room. Mark that done first.',
  guest_not_staying: 'The guest is not checked in, so nobody can be sent to the room.',
  room_not_in_this_stay: 'That room is not part of this booking.',
  not_stay_work: 'This is not work sent during a stay.',
  choose_a_room: 'Choose the room.',
  room_not_ready: 'Choose a room that is clean and ready.',
  emd_below_required: 'The earnest money is below the amount required for this tender.',
  emd_reference_required: 'Enter the earnest money reference (for example the demand draft number).',
  evaluations_incomplete: 'Every bid needs the minimum number of independent evaluations first.',
  evaluator_may_not_sign: 'A panel evaluator cannot sign the award of this tender.',
  exceeds_contract_quantity: 'The measurement would exceed the quantity in the contract; propose an amendment first.',
  extension_limit_exceeded: 'The extensions of time would exceed the limit in the rules.',
  final_bill_exists: 'A final bill has already been recorded.',
  invalid_acceptance: 'Enter the authorised signatory (3 to 80 characters) and an e-sign reference.',
  invalid_bid_due: 'Choose a due date and time in the future.',
  invalid_categories: 'Choose at least one valid category.',
  invalid_check: 'Choose certified or rejected and add a note; the certified quantity cannot exceed the measured quantity.',
  invalid_contract_period: 'Choose a start date from today and an end date after it.',
  invalid_day: 'Choose a date from the contract start up to today.',
  invalid_debarment_period: 'Choose an end date after today and within the longest debarment in the rules, and give a reason.',
  invalid_declaration: 'Choose whether you have a conflict and add a note (5 to 250 characters).',
  invalid_evaluation: 'Choose qualified or not and give a reason.',
  invalid_extension: 'The new end date must be after the current end date.',
  invalid_milestone: 'That milestone is not on this contract.',
  invalid_milestones: 'Enter milestones one per line (name; due date; weight), each due within the contract period.',
  invalid_progress: 'Enter a progress between 0 and 100 and a note.',
  invalid_registration_reference: 'Enter the vendor\'s registration reference (letters, digits, / and -).',
  invalid_tender_code: 'Use a tender code of capital letters, digits and hyphens (2 to 24 characters).',
  justification_required: 'Fewer bids were received than the minimum; record a justification (10 to 500 characters).',
  measurement_already_checked: 'This measurement has already been checked.',
  measurement_not_awaiting_acknowledgement: 'This measurement is not waiting for acknowledgement.',
  measurement_not_found: 'That measurement was not found.',
  measurements_awaiting_check: 'Some measurements are still waiting for acknowledgement or checking.',
  milestone_certified: 'This milestone is already certified.',
  milestone_not_claimed: 'The vendor has not claimed this milestone.',
  milestone_not_open: 'This milestone is not open.',
  milestones_not_certified: 'Every milestone must be certified first.',
  no_qualified_bid: 'No bid qualified; the tender can only be cancelled.',
  no_retention_held: 'No retention is held, so there is nothing for a final bill.',
  not_on_panel: 'A person you selected is not on the panel for this tender.',
  not_required: 'This is not required.',
  not_the_contractor: 'Only the contractor\'s own staff can do this.',
  nothing_to_bill: 'There are no certified measurements to bill.',
  opening_before_due_time: 'The bids cannot be opened before the due time.',
  panel_quorum_not_met: 'Not enough panel members are present to open the bids.',
  payout_not_configured: 'The payout provider is not configured.',
  performance_security_below_required: 'The performance security is below the required share of the contract value.',
  preparer_may_not_evaluate: 'Someone who prepared this tender cannot evaluate its bids.',
  preparer_may_not_sign: 'Someone who prepared or opened this tender cannot sign its award.',
  progress_cannot_decrease: 'Progress cannot go down.',
  progress_not_complete: 'The site progress is not yet 100 %.',
  quantity_below_measured: 'The new quantity is below what has already been measured.',
  recused: 'You declared a conflict of interest and cannot evaluate this tender.',
  retender_required: 'Fewer bids than the minimum were received; the rules require a retender.',
  retention_not_released: 'The retention has not been released by a final bill.',
  running_bills_unsettled: 'Some running bills are not yet paid or rejected.',
  scope_required: 'Describe the scope (10 to 1000 characters).',
  signed_award: 'The award is already signed.',
  tender_changed_meanwhile: 'The tender changed while you were working. Reload and try again.',
  tender_closed: 'The tender is already closed.',
  tender_code_exists: 'This temple already has a tender with that code.',
  tender_not_draft: 'The tender is no longer a draft.',
  tender_not_evaluated: 'The evaluation report is not final yet.',
  tender_not_found: 'That tender was not found.',
  tender_not_open_for_bids: 'The tender is not open for bids.',
  tender_not_opened: 'The bids have not been opened.',
  tender_not_published: 'The tender is not published.',
  tender_not_routed: 'The tender has not been routed for sanction.',
  tender_not_sanctioned: 'The estimate has not been sanctioned.',
  tender_rules_pending: 'The department has not yet decided the tender rules (TW-1 to TW-12) for this district.',
  tenders_module_not_active: 'The tenders module is not active for this temple.',
  value_above_authority: 'The value is above your authority instrument.',
  variation_limit_exceeded: 'The change would exceed the variation limit in the rules.',
  vendor_acceptance_required: 'The vendor has not accepted the contract yet.',
  vendor_already_debarred: 'The vendor is already debarred.',
  vendor_already_registered: 'A vendor with that registration reference is already registered.',
  vendor_category_mismatch: 'The vendor is not registered for this tender\'s category.',
  vendor_debarred: 'The vendor is debarred and cannot bid.',
  vendor_not_debarred: 'The vendor is not debarred.',
  vendor_not_found: 'That vendor was not found.',
  vendor_not_pending: 'The vendor is no longer waiting for verification.',
  vendor_not_verified: 'The vendor is not verified.',
  rates_required_for_every_item: 'Enter a rate for every item of the bill of quantities.',
  // Festival control (module 13).
  contacts_required: 'Add the required control-room contacts before submitting.',
  accessible_route_required: 'Add an accessible route before submitting.',
  accessible_shuttle_required: 'Add an accessible shuttle before submitting.',
  gate_zone_missing: 'Add at least one gate zone before submitting.',
  zones_required: 'Add at least one zone before submitting.',
  marshal_required: 'Assign the required marshals before submitting.',
  meal_over_capacity: 'The planned meals exceed the meal capacity.',
  lead_time: 'The plan is submitted too close to the festival start.',
  sanitation_area_missing: 'Link a sanitation area before submitting.',
  sanitation_rounds: 'Schedule the required sanitation rounds before submitting.',
  already_held: 'Entry at this zone is already on hold.',
  not_held: 'Entry at this zone is not on hold.',
  already_acknowledged: 'This incident is already acknowledged.',
  acknowledge_first: 'Acknowledge the incident first.',
  incident_resolved: 'This incident is already resolved.',
  already_checked_in: 'You are already checked in.',
  person_unavailable_elsewhere: 'This person is not available on that day.',
  rest_period_too_short: 'This would break the minimum rest period for this person.',
  shift_full: 'This shift already has its full headcount.',
  festival_not_draft: 'This festival plan is no longer a draft.',
  festival_not_approved: 'This festival plan is not approved.',
  festival_not_live: 'The festival is not live.',
  festival_not_running: 'The festival is not running.',
  festival_code_taken: 'Another festival at this temple already uses this code.',
  festival_changed_meanwhile: 'Someone else changed this festival meanwhile. Reload the drawer and try again.',
  festivals_module_not_active: 'Festival control is not active for this temple.',
  festival_rules_pending: 'The festival rules are awaiting departmental approval.',
  // Pilgrim amenities (module 14).
  amenities_module_not_active: 'Pilgrim amenities are not active for this temple.',
  amenity_rules_pending: 'The pilgrim amenity rules are awaiting departmental approval.',
  invalid_point_code: 'Use 2 to 12 letters, digits or dashes for the point code.',
  invalid_point_kind: 'Choose the kind of amenity point.',
  invalid_station: 'Enter the counter station the attendants are bound to (for example syn-amenity-01).',
  invalid_hours: 'Enter opening and closing times (HH:MM); closing must be later.',
  point_code_taken: 'Another amenity point at this temple already uses this code.',
  point_changed_meanwhile: 'Someone else changed this point meanwhile. Reload the drawer and try again.',
  point_closed: 'This point is closed or outside its hours.',
  point_full: 'This point is full.',
  point_in_use: 'The point still has items, people or vehicles in it.',
  point_retired: 'This point is retired.',
  point_not_found: 'This amenity point was not found.',
  capacity_below_occupancy: 'Capacity cannot go below what is in use now.',
  phones_not_accepted: 'Mobile phones are not accepted under rule AM-3.',
  invalid_fee_unit: 'Choose what the fee is charged for.',
  fee_above_limit: 'The amount is above the ceiling set by rule AM-1.',
  fee_proposal_pending: 'A fee proposal is already awaiting approval.',
  no_fee_proposal: 'There is no fee proposal to decide.',
  not_a_deposit_point: 'This is not a deposit counter.',
  custody_already_held: 'Another attendant holds custody of this counter.',
  handover_required: 'Items are on the racks: custody passes only by a handover or a supervisor takeover.',
  handover_in_progress: 'A handover is open: deposits and returns wait until it is accepted.',
  handover_already_open: 'A handover is already open for this counter.',
  handover_not_found: 'This handover was not found.',
  handover_not_pending: 'This handover is no longer open.',
  handover_not_independent: 'You offered this handover; the incoming attendant accepts it.',
  handover_not_disputed: 'This handover is not disputed.',
  handover_dispute_open: 'A disputed handover must be resolved first.',
  attendant_not_eligible: 'Choose an attendant assigned to this counter\'s station.',
  invalid_rack_count: 'Enter the number of deposits counted on the racks.',
  invalid_items: 'Enter the number of items (within the AM-2 limit).',
  seal_required: 'Enter the seal number on the phone pouch.',
  seal_check_required: 'Check the seal on the pouch and record whether it is intact.',
  seal_note_required: 'Describe the broken seal in a note.',
  deposit_not_found: 'No deposit with that token at this temple.',
  deposit_not_held: 'This deposit has already been returned.',
  deposit_locked: 'Too many wrong check codes: the deposit is locked. A supervisor can release it as a lost token.',
  check_code_mismatch: 'The check code does not match. Wrong codes are counted.',
  lost_token_claim_pending: 'A lost-token claim is waiting for a supervisor.',
  id_note_required: 'Record which identity document was seen (type only, never its number).',
  no_pending_claim: 'There is no pending claim to decide.',
  deposit_not_unclaimed: 'Only unclaimed items can be disposed of.',
  retention_not_over: 'The retention period under rule AM-5 is not over yet.',
  disposal_already_proposed: 'Disposal has already been proposed.',
  invalid_disposal_method: 'Choose a disposal method allowed by rule AM-5.',
  no_disposal_proposal: 'There is no disposal proposal to decide.',
  deposit_changed_meanwhile: 'The deposit changed meanwhile. Reload the drawer and try again.',
  not_a_facility: 'This is not a bathing ghat or rest hall.',
  invalid_persons: 'Enter the number of persons.',
  visit_not_found: 'This visit was not found.',
  visit_already_closed: 'This visit has already ended.',
  not_a_tonsure_hall: 'This is not a tonsure hall.',
  barber_not_eligible: 'Only ritual workers of this temple can be rostered as barbers.',
  more_barbers_than_chairs: 'More barbers than chairs.',
  barber_has_work: 'A barber with someone in the chair cannot be taken off the roster.',
  no_barbers_on_duty: 'No barber is on duty that day.',
  no_produced_stock: 'There are too few prepared portions to serve this quantity. Check available batches with the kitchen.',
  batch_expired: 'The remaining batch has passed its best-before time. Ask the kitchen for a fresh batch.',
  slot_full: 'This slot is full.',
  slot_in_the_past: 'That slot has already passed.',
  no_slot_now: 'The hall has no slot open right now.',
  invalid_day: 'Choose a day within the booking window.',
  invalid_phone: 'Enter a 10-digit mobile number or leave it empty.',
  appointment_not_found: 'This appointment was not found.',
  appointment_not_booked: 'This appointment is not waiting for check-in.',
  appointment_not_checked_in: 'This appointment is not checked in.',
  too_early_to_check_in: 'Check-in opens 30 minutes before the slot.',
  check_in_window_over: 'The check-in window has passed; it will be marked a no-show.',
  barber_not_on_duty: 'Choose a barber on duty that day.',
  barber_busy: 'That barber already has someone in the chair.',
  not_assigned_barber: 'Only the barber the person was checked in to can complete it.',
  not_a_parking_lot: 'This is not a parking lot.',
  invalid_vehicle_class: 'Choose a vehicle class allowed here.',
  invalid_vehicle_classes: 'Choose vehicle classes allowed by rule AM-9.',
  invalid_registration: 'Enter a valid registration number (for example KA 01 AB 1234).',
  parking_full: 'No free place for that vehicle class.',
  vehicle_already_parked: 'A vehicle with this registration is already parked here.',
  pass_not_found: 'No parking pass with that number at this temple.',
  vehicle_not_parked: 'That vehicle is not parked here.',
  registration_mismatch: 'The registration does not match the pass.',
  lost_pass_claim_pending: 'A lost-pass claim is waiting for a supervisor.',
  vehicle_changed_meanwhile: 'The record changed meanwhile. Reload the drawer and try again.',
  not_a_vehicle_desk: 'This is not a vehicle-service desk.',
  invalid_service_code: 'Use 2 to 16 letters, digits or dashes for the service code.',
  service_code_taken: 'Another service at this temple already uses this code.',
  service_not_found: 'This service was not found.',
  service_not_pending: 'This service is not awaiting a decision.',
  service_not_offered: 'This service is not offered.',
  service_withdrawn: 'This service has been withdrawn.',
  service_full: 'This service is fully booked that day.',
  booking_not_found: 'This booking was not found.',
  booking_not_open: 'This booking is no longer open.',
  not_the_booked_day: 'The service can be performed only on the booked day.',
  invalid_route_code: 'Use 2 to 16 letters, digits or dashes for the route code.',
  invalid_route_kind: 'Choose the kind of route.',
  route_ends_required: 'Enter where the route starts and ends.',
  invalid_facilities: 'Choose facilities from the list.',
  invalid_departures: 'Enter departure times as HH:MM, one per line.',
  departures_required: 'A shuttle needs at least one departure time.',
  route_draft_exists: 'A draft of this route already exists; publish or withdraw it first.',
  route_not_draft: 'Only a draft can be published.',
  route_not_current: 'This route is not current.',
  // Sanitation operations (module 12 follow-up: crews, invoices, payouts, consumables, sensors).
  crews_not_enabled: 'Contractor crews are not allowed under rule SN-13.',
  invalid_engagement_code: 'Use 2 to 24 letters, digits or dashes for the engagement code.',
  engagement_code_taken: 'That engagement code is already used at this temple.',
  vendor_required: 'Enter the contractor name (3 to 80 characters).',
  vendor_ref_required: 'Enter the contractor reference that matches the crew roster.',
  invalid_rate: 'The rate per round must be between 1.00 and the limit set by rule SN-13.',
  invalid_period: 'The end date must not be before the start date.',
  engagement_too_long: 'The engagement is longer than rule SN-13 allows.',
  engagement_not_active: 'The engagement is not active, so nothing can be assigned or invoiced under it now.',
  crew_not_scoped_to_area: 'This contractor\'s engagement does not cover that area.',
  crew_not_engaged: 'Your engagement is not active today, so you cannot use the sanitation screens.',
  invoice_ref_required: 'Enter the contractor\'s invoice number.',
  invoice_ref_taken: 'This invoice number has already been recorded for the engagement.',
  invalid_amount: 'Enter the invoice amount in paise as a whole number.',
  invoice_amount_mismatch: 'The invoice amount does not equal the rate times the verified rounds (within the tolerance), so it is not recorded.',
  round_already_invoiced: 'One of those rounds is already on another invoice.',
  round_not_invoiceable: 'One of those rounds is not a verified (closed) round of this engagement.',
  no_verified_rounds: 'There are no verified, unbilled rounds for this engagement.',
  invoice_window_passed: 'A round closed longer ago than rule SN-14 allows an invoice for.',
  invoice_already_decided: 'This invoice has already been decided.',
  invoice_round_changed: 'A round on this invoice was reopened or changed, so it cannot be approved.',
  invoice_not_approved: 'Only an approved invoice can be paid.',
  round_invoice_in_payment: 'This round is on an invoice that is approved or paid, so it cannot be reopened.',
  payout_not_available: 'No payout provider is connected here.',
  consumables_not_enabled: 'Cleaning consumables are not enabled under rule SN-15.',
  invalid_item_code: 'Use 2 to 24 letters, digits or dashes for the item code.',
  item_code_taken: 'That item code is already used at this temple.',
  invalid_unit: 'Choose a unit from the list.',
  invalid_quantity: 'Enter a whole quantity within the limit set by rule SN-15.',
  invalid_adjustment: 'Enter a non-zero change within the limit set by rule SN-15.',
  supplier_lot_required: 'Enter the supplier lot or invoice reference.',
  insufficient_stock: 'There is not enough stock on hand for that.',
  exceeds_issued_to_round: 'That is more than was issued to this round and not yet used or returned.',
  return_window_closed: 'The window for returning unused stock has passed.',
  round_finished: 'This round is already finished.',
  sensors_not_enabled: 'Sensors are not enabled under rule SN-16.',
  invalid_sensor_code: 'Use 2 to 24 letters, digits or dashes for the sensor code.',
  invalid_threshold: 'The threshold is outside the range this kind of sensor can report.',
  invalid_action: 'Choose what a breach opens, from the actions rule SN-16 allows.',
  owner_required: 'Choose who owns the corrective action.',
  owner_not_eligible: 'That person cannot own corrective actions at this temple.',
  // Devotee support and grievances (module 10).
  contact_consent_required: 'A name or contact is kept only with the devotee\'s agreement: tick the consent box, or leave them out.',
  invalid_contact: 'Enter a 10-digit mobile number or an e-mail address that matches "Reply to".',
  invalid_name: 'The name must be 2 to 80 characters.',
  description_required: 'Write the complaint in at least 10 characters.',
  invalid_channel: 'Choose how the devotee reached the help desk.',
  grievances_module_not_active: 'Devotee grievances are not active for this temple. The Ministry activates the module per temple.',
  case_changed: 'Someone changed this case after you opened it. Reopen it to see the latest status and try again.',
  case_resolved: 'This case is already resolved.',
  case_already_responded: 'This case has already been answered.',
  response_required_first: 'Record the response to the devotee before resolving the case.',
  not_case_assignee: 'Only the assigned grievance officer can respond to or resolve this case.',
  assignee_not_eligible: 'That officer cannot take cases at this temple now. Choose another grievance officer.',
  invalid_ticket_selection: 'Refresh Devices and choose tickets from this temple.',
  counter_ticket_unavailable: 'This ticket is unavailable here. Ask the Ticketing Supervisor to check Counter → Assign tickets.',
  request_key_reused: 'This form was already used for a different entry. Reopen the case and try again.',
  note_required: 'Write a note of at least 3 characters.',
  // Cleanliness and sanitation (module 12).
  action_already_open: 'This item already has an open corrective action.',
  action_not_open: 'This corrective action is no longer open. Reload the drawer.',
  action_reassigned: 'This corrective action was reassigned to someone else meanwhile.',
  actions_changed_meanwhile: 'The corrective actions of this round changed meanwhile. Reload the drawer and reinspect.',
  area_changed_meanwhile: 'Someone else changed this area meanwhile. Reload the drawer and try again.',
  area_code_taken: 'Another area of this temple already has this code.',
  area_retired: 'This area is retired and takes no new rounds.',
  asset_not_found: 'That asset is not registered at this temple.',
  asset_not_in_area: 'Choose an asset that is linked to this area.',
  asset_required: 'Choose the asset to repair for a repair action.',
  assignee_required: 'Choose a cleaner.',
  checklist_already_decided: 'This checklist version was already decided.',
  checklist_draft_already_open: 'A version of this checklist is already waiting for approval.',
  checklist_items_required: 'Enter at least one checklist item.',
  checklist_not_approved: "The area's checklist has no approved version yet, so no round can be scheduled.",
  cleaner_not_eligible: 'That person cannot clean at this temple now. Choose housekeeping staff with a current assignment.',
  duplicate_checklist_item: 'Each checklist item must be different.',
  evidence_or_note_required: 'For each failed item, attach a photo or write the finding.',
  inspector_not_independent: 'You cleaned this round, so a different supervisor must inspect it.',
  invalid_area_code: 'Enter an area code of 2 to 24 letters, digits or dashes.',
  invalid_checklist_code: 'Enter a checklist code of 2 to 24 letters, digits or dashes.',
  invalid_checklist_item: 'Each checklist item needs 3 to 160 characters.',
  invalid_due_minutes: 'Enter how many minutes after the start the round is due, within the allowed range.',
  invalid_links: 'Choose registered rooms and assets only.',
  invalid_times: 'Enter start times as HH:MM on the allowed minute steps, separated by commas.',
  item_required: 'Choose the checklist item this photo belongs to.',
  name_required: 'Enter a name of 3 to 80 characters.',
  not_action_owner: 'Only the owner of this corrective action can record it.',
  not_round_assignee: 'Only the cleaner assigned to this round can record it.',
  outside_scheduling_window: 'Choose dates from today up to the scheduling horizon, with a start that is still ahead.',
  owner_not_eligible: 'That person cannot own corrective actions at this temple now.',
  owner_required: 'Choose an owner for every failed item.',
  photo_required: 'Attach the photos this step needs before recording it.',
  reason_required_for_undone_item: 'For each item not done, write why.',
  reinspector_not_independent: 'You cleaned, owned or completed work on this round, so a different supervisor must reinspect it.',
  reopen_window_closed: 'This round closed too long ago to be reopened.',
  repairs_not_enabled: 'Repairs through maintenance work orders are not enabled by the rules in effect.',
  result_required: 'Choose a result for every item.',
  room_not_found: 'That room is not registered at this temple.',
  rooms_not_allowed_for_category: 'Only accommodation areas can be linked to rooms.',
  round_already_closed: 'This round is already closed.',
  round_already_recorded: 'This round was already recorded.',
  round_cancelled: 'This round was cancelled.',
  round_exists: 'This area already has a round at that start time.',
  round_not_assignable: 'Only a round not yet recorded can be assigned.',
  round_not_assigned: 'This round is not assigned to you.',
  round_not_awaiting_inspection: 'This round is not waiting for an inspection now. Reload the drawer.',
  round_not_awaiting_reinspection: 'This round is not waiting for a reinspection now. Reload the drawer.',
  round_not_closed: 'Only a closed round can be reopened.',
  round_not_recorded: 'The cleaner has not recorded this round yet.',
  round_not_started: 'This round has not started yet.',
  round_reassigned: 'This round was reassigned to another cleaner meanwhile.',
  sanitation_rules_pending: 'The sanitation rules SN-1 to SN-16 are not all decided by the department yet, so this cannot be used in production.',
  severity_required: 'Choose a severity for every failed item.',
  title_required: 'Enter a title of 3 to 120 characters.',
  too_many_checklist_items: 'This checklist has more items than the rules allow.',
  too_many_rounds: 'That would create more rounds than allowed in one request. Shorten the period or use fewer times.',
  window_too_long: 'Choose a report period of at most 92 days.',
  work_order_open: 'The maintenance work order is not signed off yet.',
  // Calendar and ritual fulfilment (module 11).
  all_days_blacked_out: 'Every chosen day is a temple blackout day, so nothing was scheduled.',
  already_blacked_out: 'This day is already a blackout day.',
  assignment_changed: 'You switched role or temple in another tab. Reload this page and try again.',
  assignment_changed_meanwhile: 'The priest was changed meanwhile. Reload the drawer and try again.',
  beyond_horizon: 'That is too far ahead for the scheduling horizon in effect (rules CR-2 and CR-4).',
  blackout_day: 'That day is a temple blackout day. Choose another day.',
  blackout_in_past: 'A blackout day cannot be in the past.',
  ends_after_midnight: 'The ritual must end on the day it starts.',
  fulfilment_window_closed: 'The time to record this ritual has passed (rule CR-7).',
  invalid_category: 'Choose a category.',
  invalid_duration: 'Enter a duration within the limits in effect (rule CR-2).',
  invalid_note: 'Enter a note of 5 to 250 characters, or leave it empty.',
  invalid_repeat: 'Choose how the ritual repeats.',
  invalid_start_time: 'Enter a start time on the minute step in effect (IST, rule CR-2).',
  invalid_until: 'Choose the last date of the recurrence, on or after the first date.',
  no_blackout: 'This day is not a blackout day.',
  no_matching_days: 'None of the chosen weekdays falls between the first and last date.',
  no_priest_assigned: 'Assign a priest before recording the ritual.',
  not_a_seva: 'Only sevas can be scheduled as rituals.',
  not_assigned_priest: 'This ritual is assigned to another priest.',
  not_started: 'The ritual has not started yet. Record it once it has started.',
  note_required_on_behalf: 'Add a note: you are recording this ritual for the assigned priest.',
  occurrence_ended: 'This ritual has already ended, so the priest cannot be changed.',
  occurrence_exists: 'This seva is already scheduled at that time on one of the days. Nothing was scheduled.',
  occurrence_not_scheduled: 'This ritual is no longer scheduled (it was performed or cancelled meanwhile). Reload the drawer.',
  priest_already_assigned: 'This priest is already assigned to this ritual.',
  priest_not_eligible: 'This person has no current ritual assignment at this temple for the whole ritual.',
  priest_required: 'Choose a priest.',
  priest_unavailable: 'This priest already has an overlapping ritual at that time. Choose another priest or time.',
  reassign_reason_required: 'Give a reason for replacing the assigned priest.',
  rituals_scheduled_on_day: 'Rituals are still scheduled on that day. Cancel them before declaring the blackout.',
  seva_not_approved: 'This seva is not approved in the temple catalogue yet.',
  seva_not_found: 'This seva is not in your temple catalogue.',
  start_in_past: 'The ritual cannot start in the past.',
  too_many_occurrences: 'That is more rituals than one recurrence may create (rule CR-3). Choose a shorter period or fewer weekdays.',
  weekdays_required: 'Choose at least one weekday for a weekly ritual.',
  adoption_changed_meanwhile: 'The adopted panchanga changed meanwhile. Reload the drawer and try again.',
  devotee_bookings_attached: 'Devotees have booked this seva time. Cancel the ritual (bookings are refunded) and schedule it again instead of moving it.',
  evidence_required: 'Enter the certificate or order reference (3 to 120 characters).',
  festival_required: 'Choose a festival from an approved calendar source.',
  invalid_edition: 'Enter the edition (for example the year and publisher edition).',
  invalid_entries: 'The calendar entries could not be read. Use one line per day: date; tithi; paksha; festival (dates inside the validity period).',
  invalid_publisher: 'Enter the publisher or compiling authority.',
  invalid_qualification: 'Choose a qualification from the list in effect (rule CR-5).',
  invalid_title: 'Enter a title of 3 to 120 characters.',
  invalid_valid_until: 'The validity date must be today or later.',
  invalid_validity: 'Choose a validity period whose end is on or after its start.',
  no_adopted_panchanga: 'This temple has not adopted an approved panchanga edition yet (rule CR-11).',
  not_a_temple_priest: 'This person has no current ritual assignment at this temple.',
  notification_not_found: 'This notification is not yours or no longer exists.',
  occurrence_started: 'This ritual has already started, so it cannot be moved.',
  on_behalf_not_allowed: 'Only the assigned priest may record this ritual (rule CR-7).',
  person_required: 'Choose a priest.',
  priest_not_qualified: 'This priest does not hold a verified qualification this seva requires (rule CR-5). Choose another priest or record and verify the qualification.',
  priest_unavailable_elsewhere: 'This priest is already serving at that time. Choose another priest or time.',
  profile_changed_meanwhile: 'The seva requirement changed meanwhile. Reload the drawer and try again.',
  qualification_already_revoked: 'This qualification is already revoked.',
  qualification_exists: 'This priest already has this qualification on record.',
  qualification_not_recorded: 'This qualification is no longer awaiting verification. Reload the drawer.',
  repeat_not_allowed: 'This kind of recurrence is not allowed by the rule in effect (CR-3).',
  ritual_rules_pending: 'The ritual rules CR-1 to CR-12 are not all decided by the department yet, so this cannot be used in production.',
  source_already_decided: 'This calendar source has already been decided.',
  source_already_open: 'A calendar source with this title is already open. Decide it before proposing another.',
  source_kind_not_allowed: 'This kind of calendar source is not allowed by the rule in effect (CR-11).',
  source_not_approved: 'Only an approved calendar source can be adopted.',
  source_not_available: 'This calendar source is not approved, adopted or in force for your temple.',
  source_not_found: 'This calendar source no longer exists.',
  statewide_seva_not_allowed: 'Statewide sevas cannot be scheduled here under the rule in effect (CR-1).',
  tithi_required: 'Choose a tithi.',
  ritual_self_assignment_refused: 'You cannot assign this ritual to yourself under the rule in effect (CR-5). Another ritual lead must assign it.',
  rituals_module_not_active: 'The ritual calendar module is not active at this temple. The Ministry activates it.',
  invalid_parameters: 'One of the rule parameters is not valid. Check the highlighted values.',
  // Temple property and lease revenue (module 9).
  authority_limit_exceeded: 'This is more than the Ministry\'s order lets you decide. Someone whose order has a higher limit must decide it, or the District Commissioner can raise the limit.',
  demand_already_paid: 'This demand is already fully received.',
  demand_already_raised: 'A demand for this month has already been raised for this lease.',
  invalid_due_day: 'Choose a due day from 1 to 28.',
  invalid_property_kind: 'Choose the kind of property.',
  invalid_property_reference: 'Enter the temple property reference (letters, digits, spaces, / . _ # -).',
  invalid_received_date: 'The receipt date cannot be in the future.',
  invalid_rent: 'Enter a monthly rent of at least ₹1.',
  invalid_start_month: 'The term must start within 12 months back or 6 months ahead.',
  invalid_term: 'Enter a term of 1 to 60 months.',
  lease_already_decided: 'This lease has already been decided.',
  lease_not_active: 'This lease is not active, so no demand can be raised.',
  lessee_required: 'Enter the lessee name.',
  over_allocation: 'This is more than is still outstanding on the demand. Record at most the outstanding amount.',
  period_not_started: 'That month has not begun yet.',
  period_outside_term: 'That month is outside the lease term.',
  property_has_open_lease: 'This property already has a proposed or active lease.',
  property_not_vacant: 'This property is no longer vacant.',
  property_reference_taken: 'Another property at this temple already has this reference.',
  purpose_required: 'Describe the use of the property.',
  // Temple assets and maintenance (module 8).
  already_custodian: 'This person is already the custodian of this asset.',
  asset_changed_meanwhile: 'Someone else changed this asset meanwhile. Reload the drawer and try again.',
  assignee_not_eligible: 'That person is not authorised to repair this work order. Choose authorised temple staff or an authorised contractor.',
  custodian_not_eligible: 'That person cannot hold custody of temple assets at this temple.',
  custodian_required: 'Assign a custodian before recording a verification.',
  evidence_or_reason_required: 'Attach a photo, or write a reason of at least 10 characters explaining why no photo was taken.',
  fault_already_open: 'This asset already has an open work order. Add to that order instead.',
  image_storage_unavailable: 'Photo storage is not available right now. Try again later.',
  location_differs_record_discrepancy: 'The location you found differs from the register. Record this as a discrepancy with a reason.',
  repair_evidence_required: 'Attach at least one photo of the repair before recording it.',
  repair_summary_required: 'Describe the repair that was done.',
  self_assignment_refused: 'You cannot assign a work order to yourself. Another person must assign it.',
  serial_number_taken: 'Another asset at this temple already has this serial number.',
  too_many_photos: 'This step already has the maximum number of photos.',
  verifier_not_independent: 'Verification must be done by someone independent: not the custodian, the person who registered the asset, or the person who assigned custody.',
  work_order_already_closed: 'This work order is already closed.',
  work_order_closed: 'This work order is closed.',
  work_order_not_assignable: 'This work order can no longer be reassigned.',
  work_order_not_assigned: 'This work order is not assigned to you.',
  work_order_not_open_for_repair: 'This work order is not waiting for a repair.',
  work_order_not_repaired: 'No repair has been recorded on this work order yet.',
  work_order_reassigned: 'This work order has been reassigned to someone else.',
  // Procurement and stores (module 7).
  request_already_decided: 'This request has already been decided. Reload the drawer.',
  request_not_approved: 'Goods can be received only against an approved request.',
  request_fully_received: 'The approved quantity has already been received in full (rejected goods included). A replacement needs a new request.',
  over_receipt: 'That would receive more than the approved quantity. Everything received, rejected goods included, counts toward the approved quantity.',
  quantities_do_not_add_up: 'Received must equal accepted plus rejected.',
  rejection_reason_required: 'Give a reason for the rejected quantity.',
  supplier_reference_required: 'Enter the supplier invoice or delivery challan reference.',
  invalid_supplier_lot: 'The batch number on the box needs 2 to 32 letters, digits or / . _ - (no spaces). A single character such as 2 is too short.',
  qc_by_receiver_refused: 'You received this delivery, so a different person must check its quality.',
  handout_not_confirmed: 'This was handed out, not sent to the kitchen, so there is nothing for the kitchen to confirm.',
  handed_to_required: 'Say who received it, or where it went.',
  lot_already_expired: 'That expiry date has already passed.',
  lot_supplier_mismatch: 'This supplier lot was received earlier from a different supplier. Check the lot code.',
  lot_expiry_mismatch: 'This supplier lot was received earlier with a different expiry. Check the lot code and expiry.',
  insufficient_stores_stock: 'Not enough on hand in stores for this lot. Reload to see the current quantity.',
  stores_lot_expired: 'This lot has passed its expiry and cannot be issued.',
  kitchen_lot_code_conflict: 'The kitchen already holds a lot with this code that was not issued from stores.',
  kitchen_lot_discarded: 'The kitchen discarded this lot; it cannot receive more under the same code.',
  request_key_reused: 'This form was already submitted with different values. Reload the drawer and try again.',
  ingredient_not_found: 'That ingredient is not available at this temple.',
  invalid_required_date: 'Choose a required date from today (IST).',
  required_date_too_far: 'That required date is too far ahead.',
  purpose_required: 'Describe the purpose (at least 5 characters).',
  // Accommodation and food/prasada.
  accommodation_module_not_active: 'Accommodation is not active for this temple. The Ministry must activate it first.',
  prasada_module_not_active: 'The prasada and meals service is not active for this temple. The Ministry must activate it first.',
  no_availability: 'Not enough left: someone else may have just taken the last places. Reload to see current availability.',
  rooms_not_ready: 'Not enough rooms are ready tonight. A room becomes available for tonight only after housekeeping cleans it, it passes inspection and it is released Ready. Later dates are not affected.',
  rate_not_approved: 'There is no approved rate for one of these dates. A rate must be proposed and approved first.',
  charge_changed: 'The price changed since the form was opened. Reload and confirm the new amount with the guest.',
  payment_mode_required: 'Choose how the payment was received.',
  payment_not_expected: 'This item is free: clear the payment fields.',
  invalid_dates: 'Choose an arrival date and a later departure date.',
  arrival_in_past: 'The arrival date is in the past (IST).',
  beyond_booking_window: 'That date is beyond the booking window for this temple.',
  too_many_nights: 'That stay is longer than allowed for one booking.',
  invalid_rooms: 'Choose between 1 and the allowed number of rooms.',
  guests_exceed_capacity: 'Too many guests for the rooms chosen.',
  guest_name_required: 'Enter the guest’s name.',
  invalid_guest_phone: 'Enter a 10 to 13 digit phone number for the guest.',
  room_type_not_found: 'That room type is not available at this temple.',
  invalid_booking_state: 'This booking has moved on. Reload the drawer.',
  too_early_for_checkin: 'Check-in opens on the arrival date (IST).',
  stay_dates_passed: 'The stay dates have passed. Cancel it as a no-show instead.',
  invalid_room_labels: 'Room numbers: letters, digits and dashes, comma separated, one per room at most.',
  units_below_reserved: 'Some nights already have more rooms booked or blocked than that.',
  code_taken: 'That code is already used at this temple.',
  invalid_code: 'The short code can only have letters, digits and dashes (2 to 24, no spaces). For example LADDU or ANNA-1.',
  invalid_name: 'Enter a name (at least 3 characters).',
  name_taken: 'That name is already in use here. Choose a different name.',
  invalid_units: 'Enter a whole number of rooms.',
  invalid_max_guests: 'Enter the number of guests per room (1 to 20).',
  invalid_charge: 'Choose free or paid.',
  facility_not_found: 'Choose an active facility of this temple.',
  free_target_has_no_rate: 'Free items have no rate.',
  invalid_effective_date: 'Choose a start date of today or later (IST).',
  rate_already_pending: 'A rate for this item is already awaiting approval.',
  rate_already_decided: 'This rate has already been decided.',
  block_already_decided: 'This block has already been decided.',
  block_not_active: 'This block is not active.',
  invalid_kind: 'Choose prasada or meal.',
  invalid_unit: 'Enter the unit (for example packet or plate).',
  invalid_limit: 'Enter the most that one coupon may hold (1 to 20).',
  offering_not_found: 'Choose an active offering of this temple.',
  invalid_date: 'Choose a service date from today within the booking window.',
  invalid_window: 'Choose a start time and a later end time.',
  invalid_capacity: 'Enter a whole number for the capacity.',
  slot_exists: 'A slot for this offering already starts at that time on that date.',
  capacity_below_allocated: 'More coupons are already issued than that capacity.',
  slot_not_found: 'That service slot is not available.',
  invalid_quantity: 'Enter a whole number of at least 1.',
  slot_closed: 'This slot is closed for new coupons.',
  service_window_passed: 'This service window has ended.',
  quantity_limit_exceeded: 'That is more than one coupon may hold for this offering.',
  already_fulfilled: 'This coupon has already been fully served.',
  refund_reference_unknown: 'No booking or coupon matches that number at this temple. Check the type and printed number.',
  refund_already_paid: 'The refund for this booking or coupon has already been recorded.',
  no_offline_refund_due: 'There is no counter refund due for this booking or coupon.',
  coupon_cancelled: 'This coupon is cancelled.',
  outside_service_date: 'Coupons are served only on their service date (IST).',
  quantity_exceeds_remaining: 'That is more than is left on this coupon.',
  request_key_reused: 'This request was already used with different details. Reload the form.',
  // Fund collection (donations, reconciliation, hundi).
  heritage_module_not_active: 'The Ministry must activate Jewellery and heritage for this temple before you can save this change.',
  funds_module_not_active: 'Fund collection is not active for this temple. The Ministry must activate it first.',
  counter_assignment_required: 'Your assignment has no counter at this temple, so it cannot issue donation receipts.',
  invalid_amount: 'Enter the amount in rupees, with at most two decimals (for example 1001 or 1001.50).',
  amount_out_of_range: 'The amount is outside the limits set for this temple.',
  payment_reference_required: 'Enter the UPI, card, cheque, DD or transfer reference for this payment.',
  // UPI through the temple's own QR (src/upi-collect.ts).
  upi_payment_required: 'Show the UPI QR code and wait until the payment is received before saving.',
  upi_payment_not_found: 'This UPI payment was not received at this temple. Show the UPI QR code again and wait for the payment.',
  upi_payment_already_used: 'This UPI payment is already recorded against another entry. Take a new UPI payment for this one.',
  upi_amount_mismatch: 'The UPI payment received is for a different amount than this charge. Take a new UPI payment for the exact amount.',
  upi_merchant_not_configured: 'UPI is not set up for this temple yet. The Executive Officer sets it up on the UPI payments page.',
  reference_not_expected_for_cash: 'Cash donations take no payment reference. Clear the reference field.',
  anonymous_with_donor_details: 'Anonymous donations keep no donor details. Clear the name, phone and address, or choose a named donor.',
  donor_name_required: 'Enter the donor’s name, or choose anonymous.',
  invalid_donor_phone: 'Enter a 10 to 13 digit phone number, or leave it empty.',
  donor_purpose_required: 'Choose why you need the donor’s details.',
  remittance_reference_required: 'Enter the deposit slip or settlement reference.',
  remittance_reference_used: 'That reference is already used by another remittance.',
  receipts_required: 'Select at least one receipt.',
  receipt_series_exhausted: 'This year\'s receipt numbers have run out. No receipt was issued. Tell the Executive Officer, who can ask the Ministry to open a new series.',
  receipt_already_remitted: 'One of these receipts is already in another remittance. Reload the page.',
  mode_not_in_remittance_kind: 'Bank deposits take cash, cheque and DD receipts; settlements take UPI, card and transfer receipts.',
  invalid_deposit_date: 'Choose the deposit or settlement date (not in the future).',
  remittance_not_in_review: 'This remittance has already been decided.',
  self_review_refused: 'You prepared or raised this; a different authorized reviewer must decide it.',
  assigner_sign_off_goes_to_eo: 'You gave this repair to the worker, so the Executive Officer signs it off.',
  box_code_taken: 'A box with this code already exists at this temple.',
  box_already_open: 'This box is already open for counting.',
  seal_number_required: 'Enter the seal number.',
  evidence_reference_required: 'Add an evidence reference.',
  discrepancy_note_required: 'Describe the seal discrepancy in the note.',
  invalid_evidence_reference: 'Evidence references are IDs of 3 to 64 letters, digits, dots, dashes or slashes, separated by commas.',
  invalid_denomination_count: 'Enter whole numbers of pieces for each denomination, and complete or clear each find row.',
  invalid_opening_state: 'This count has moved on since you opened it. Reload the drawer.',
  self_witness_refused: 'You opened or counted this box, so you cannot witness it. A different person must sign.',
  witness_not_eligible: 'Your role cannot witness hundi counts at this temple.',
  witness_already_signed: 'You have already signed this count.',
  invalid_decision: 'Choose a decision and give a reason (at least 5 characters).',
  observed_total_mismatch: 'Your total differs from the count. Check again, or dispute the count with a reason.',
  invalid_witness_statement: 'Attest with the total you observed, or dispute with a reason.',
  witnesses_required: 'More independent witnesses must sign before the count can be finalized.',
  open_exceptions: 'An exception on this count is still open. An independent reviewer must decide it first.',
  new_seal_required: 'Enter the number of the new seal applied to the box (it must differ from the old one).',
  exception_already_decided: 'This exception has already been decided.',
  register_reference_required: 'Enter the valuables register reference.',
  return_exceeds_issued: 'The return quantity exceeds the quantity still issued to this work order. Check its issue and return entries.',
  insufficient_spares: 'The issue quantity exceeds the stock on hand. Check the spare balance.',
  tag_not_found: 'No active asset tag matches this code at this temple. Check the code on the current label.',
  self_custody_refused: 'Choose a custodian who was independent of the original transaction.',
  valuable_already_in_custody: 'This find is already in custody.',
  // Corrections, certificates, valuables register and alerts.
  receipt_voided: 'This receipt is voided. Open its replacement instead.',
  certificate_issued: 'A sample certificate covers this receipt. It must be revoked before a correction.',
  receipt_in_review: 'This receipt’s remittance is under variance review. Corrections wait for that decision.',
  correction_reason_required: 'Give a reason of at least 10 characters.',
  remitted_receipt_amount_locked: 'The money for this receipt is already remitted: the amount and payment mode cannot change.',
  no_change: 'Nothing was changed. Change at least one detail, or close the form.',
  receipt_has_returns: 'Part of this payment already came back, so the receipt cannot be cancelled or reissued.',
  return_not_for_cash: 'Cash cannot be returned this way. If the receipt is wrong, ask for a correction instead.',
  return_type_not_for_payment: 'That kind of return does not fit how this was paid. Choose from the list.',
  bank_reference_required: 'Enter the bank or payment provider reference (3 to 64 letters and numbers).',
  evidence_required: 'Enter the number of the photo or scan that shows the return.',
  invalid_effective_date: 'Enter the date the bank or provider returned it: not in the future and not before the receipt.',
  exceeds_reversible_amount: 'That is more than the amount still left on this receipt.',
  duplicate_return_reference: 'This bank or provider reference was already used for this receipt.',
  return_not_approved: 'Only an approved return can be linked to a new receipt.',
  replacement_already_linked: 'A new receipt is already linked to this return.',
  replacement_receipt_not_found: 'No such valid receipt at this temple, or it is already linked.',
  eo_confirmation_required: 'Tick the box to confirm this change is yours. It is recorded as your own approval.',
  temple_mismatch: 'This request names a different temple from the one you are working in. Open the right temple and try again.',
  correction_already_pending: 'A correction for this record is already awaiting decision.',
  correction_already_decided: 'This correction has already been decided. Reload the page.',
  opening_changed_since_request: 'The count changed after this adjustment was requested. Reject it and request a new one.',
  remitted_opening_locked: 'The deposit for this count is matched or accepted; the count can no longer be adjusted.',
  adjustment_not_allowed: 'Only a finalized count can be adjusted.',
  box_not_active: 'This box is retired.',
  location_required: 'Enter the location (3 to 120 characters).',
  invalid_location: 'Enter the location (3 to 120 characters).',
  certificates_not_enabled: 'Sample certificates are not enabled for this temple.',
  certificate_needs_named_donor: 'Certificates need a named donor.',
  receipt_not_reconciled: 'Only reconciled receipts (money received in the bank) can be certified.',
  fund_not_eligible: 'This fund is not set up for certificates.',
  mode_not_eligible: 'This payment mode or cash amount is not set up for certificates.',
  certificate_already_active: 'This receipt already has a requested or issued certificate.',
  certificate_already_decided: 'This certificate has already been decided. Reload the page.',
  certificate_not_issued: 'This certificate is not issued.',
  not_current_custodian: 'Only the current custodian can do this.',
  invalid_transfer: 'Enter the receiving custodian’s staff ID, the new location and a reason of at least 10 characters.',
  self_transfer_refused: 'You cannot transfer custody to yourself.',
  not_transfer_recipient: 'Only the named receiving custodian can accept or decline this transfer.',
  self_valuation_refused: 'The custodian or the person who recorded the find cannot value it.',
  invalid_valuation: 'Enter the value in rupees and the basis of the valuation.',
  self_verification_refused: 'The custodian cannot verify their own custody.',
  invalid_verification: 'Choose the outcome and add a note.',
  invalid_disposal: 'Choose a disposal method and give a reason of at least 10 characters.',
  invalid_valuable_state: 'This item has moved on. Reload the drawer.',
  acknowledgement_note_required: 'Add a note of at least 5 characters.',
  alert_not_open: 'This alert is already acknowledged or resolved.',
  fresh_verification_required: 'A fresh face check at this counter is required before printing. Use “Verify face to print”.',
  stale_verification: 'The face check has expired (2 minutes). Verify your face again to print.',
  counter_not_assigned: 'Your assignment has no counter at this temple, so it cannot print.',
  printer_not_assigned: 'That printer is not assigned to your counter.',
  counter_mismatch: 'This print job belongs to another counter.',
  print_job_not_retryable: 'This print job cannot be retried.',
  print_outcome_unknown_use_reprint: 'The printer may have produced paper. Replace a missing ticket through a reprint request.',
  reprint_already_printed: 'This approved duplicate has already been printed.',
  reprint_not_approved: 'This reprint has not been approved.',
  printer_unavailable: 'No printer service is available.',
  receipt_refunded: 'This receipt was refunded; its tickets cannot be printed.',
  ticket_refunded: 'This ticket was refunded.',
  ticket_already_admitted: 'A ticket of this booking has already been used at the gate.',
  refund_exists: 'A refund for this order already exists.',
  order_not_refundable: 'Only a paid order or a captured payment without a booking can be refunded.',
  refund_not_pending: 'This refund has already been decided.',
  refund_already_completed: 'This refund has already been paid out.',
  refund_not_approved: 'This refund has not been approved.',
  print_cap_reached: 'All paid tickets have already been printed, or fewer are left than requested. Replace a ticket with a reprint.',
  invalid_count: 'Enter a number of tickets between 1 and the number left to print.',
  request_key_reused: 'This print form is out of date. Reload the page and try again.',
  slot_sold_out: 'Not enough places are left in this slot. Reload to see what remains.',
  slot_started: 'Advance booking has closed for this slot.',
  slot_ended: 'This slot has ended. Choose a later time.',
  slot_closed: 'This slot is closed.',
  invalid_hold: 'Choose between 1 and 10 places.',
  offering_not_eligible: 'This offering cannot be sold for that date (tariff, review or module state).',
  invalid_release: 'Give a reason for releasing the hold.',
  request_not_found: 'This request no longer exists. Reload the page.',
  role_retired: 'This role was merged into another. Choose cashier, ticketing supervisor or access administrator instead.',
  request_not_confirmed: 'The access administrator must confirm this request first.',
  request_expired: 'The requested end date has passed. Propose a new request.',
  independent_confirmer_required: 'A different person from the proposer must confirm.',
  independent_approver_required: 'A different person from the proposer and the confirmer must approve.',
  invalid_role_or_permissions: 'Choose a role and only permissions that role can hold.',
  invalid_end_date: 'Choose an end date in the future, within the allowed period.',
  invalid_subject: 'Choose a person added at this temple. The Executive Officer\'s own role is set by the Ministry.',
  own_active_role: 'You are signed in with this role, so you cannot remove it yourself. Ask the Executive Officer.',
  invalid_enrollment: 'Enter the reference exactly as the photo enrollment desk gave it (6 to 120 letters, numbers, dash or underscore).',
  enrollment_already_recorded: 'This person already has a photo enrollment. Ask the access administrator if it is wrong.',
  password_length: 'Use 15 to 256 characters. A sentence of several words is easiest to remember.',
  password_common: 'That password is too common or easy to guess. Choose a sentence that only you would use.',
  password_contains_identity: 'The password must not contain the sign-in name or the person\'s name.',
  password_repetitive: 'The password repeats itself or follows a simple pattern.',
  fresh_authentication_required: 'Type your own password in the confirm box to make this change.',
  fresh_authentication_failed: 'That is not your password. Type your own password to confirm.',
  eo_approval_required: 'Only the Executive Officer can remove a role permanently. Use Suspend for an urgent stop.',
  dc_approval_required: 'Only the District Commissioner can remove an Executive Officer.',
  reason_required: 'Write the reason (5 to 200 characters). It is kept in the record.',
  recovery_code_required: 'A District Commissioner recovers with a saved recovery code, not by a reset.',
  own_password_use_change: 'Change your own password under My password and sign-in.',
  login_taken: 'That sign-in name is already used. Choose another, for example by adding a number or initial.',
  invalid_login: 'Use 3 to 60 lowercase letters, numbers, dot, dash or underscore, starting with a letter or number.',
  invalid_name: 'Enter the full name (3 to 80 characters).',
  invalid_contractor: 'For a contractor, enter the firm and tick at least one duty.',
  invalid_temporary_password: 'The temporary password needs at least 15 characters.',
  counter_required: 'Choose an active counter at this temple. Ask the Ticketing Supervisor to register one if it is missing.',
  district_required: 'Ministry review needs the temple district. Ask the Access Administrator to check your assignment.',
  independent_proposer_required: 'Ask an Access Administrator to submit this request for the Executive Officer.',
  contractor_privileged_grant: 'A contractor cannot hold approval, verification, staff or roster permissions. Untick those permissions or choose another role.',
  temple_has_own_approver: 'This temple now has its own grant approver, so the decision stays at the temple.',
  request_key_required: 'This form is out of date. Reload the page and try again.',
  own_contract_required: 'Vendor proposals need your own active contract.',
  privileged_grant_not_proposable: 'A vendor cannot propose decision or staff-administration powers.',
  invalid_contract: 'Give the roster reference, duties and a contract end date after the assignment end.',
  target_not_in_scope: 'That person has no assignment at this temple.',
  assignment_not_found: 'That assignment no longer exists or is an acting assignment.',
  delegation_not_found: 'That acting assignment no longer exists.',
  invalid_reason: 'Choose a reason.',
  not_your_roster: 'Only workers on your own contract can be withdrawn.',
  redelegation_not_allowed: 'An acting assignment cannot be delegated again.',
  permission_not_held: 'You can only delegate permissions your assignment holds.',
  authority_not_delegable: 'Your authority instrument does not allow delegating this decision power.',
  instrument_required: 'Give the delegation instrument (order or letter reference).',
  invalid_delegate: 'Choose another enabled staff account (not yourself).',
  lifecycle_unavailable: 'Staff changes are not available in this environment.',
  invalid_policy: 'This form is out of date. Reload the page and try again.',
  invalid_policy_parameters: 'One of the values is outside the allowed range.',
  invalid_effective_from: 'Choose a start in the future (IST). Policies never apply retroactively.',
  policy_already_decided: 'This version has already been decided.',
  policy_not_signed_off: 'No production-signed-off policy is in effect: requests are refused.',
  refund_window_closed: 'The refund window for this booking has closed under the temple\'s refund policy.',
  refunds_suspended_by_policy: 'Refunds are paused while ticketing is suspended (temple refund policy).',
  outside_booked_day: 'Exceptions are allowed only on the ticket\'s booked day (temple gate-exception policy).',
  code_not_outstanding: 'That code was already used, cancelled or has expired.',
  request_in_progress: 'This print request is already being processed. Reload the page to check.',
  reason_required: 'Enter a reason (at least 5 characters).',
  reprint_pending: 'A reprint is already waiting for approval for this ticket.',
  reprint_not_pending: 'This reprint request has already been decided.',
  self_approval_refused: 'You requested this reprint. A different authorized person must decide it.',
  ticket_changed: 'This ticket changed since the request was made. Ask for a new reprint.',
  invalid_item: 'Enter a name and choose a service type.',
  invalid_tariff: 'Enter a valid amount, a reason and an effective date on or after today in India.',
  invalid_approval_reason: 'Enter a reason for the decision.',
  permission_denied: 'Your active assignment cannot perform this action. Approval requires a different authorized person at this temple.',
  effective_date_already_proposed: 'A tariff already exists for this effective date.',
  effective_date_passed: 'The proposed effective date has passed.',
  tariff_already_approved: 'This tariff is already approved.',
  staff_session_required: 'Your session has ended. Sign in again before submitting.',
  ticketing_not_registered: 'This temple has no registry record. The Ministry registry must enable e-ticketing first.',
  ticketing_disabled: 'E-ticketing is disabled for this temple.',
  ticketing_suspended: 'E-ticketing is suspended for this temple.',
  service_kind_not_enabled: 'This service type is not enabled for this temple.',
  invalid_onboarding: 'Enter a permanent temple ID, a name, a jurisdiction in your scope and a reason.',
  invalid_module_change: 'Choose an allowed module state, at least one service type unless retiring, a real change and a reason.',
  temple_id_taken: 'That temple ID is already registered. Temple IDs are permanent and unique.',
  change_already_pending: 'A change for this temple is already awaiting approval.',
  change_already_decided: 'This change has already been decided.',
  registry_changed_since_proposal: 'The temple record changed after this proposal. Propose the change again.',
  registry_changed_since_read: 'The temple record changed. Reload the page and try again.',
  invalid_module_step: 'Choose at least one service type, give a reason and make a real change.',
  invalid_decision_reason: 'Enter a reason for the decision.',
  too_many_roles: 'Too many roles ticked at once (more than 100). Untick some and save again.',
  invalid_authority_order: 'Enter the government order reference (4 to 80 letters, digits, spaces, / . _ ( ) -), or leave all three order fields empty.',
  invalid_authority_order_end: 'Choose the date the order is valid until (after today), or leave all three order fields empty.',
  invalid_authority_order_limit: 'Enter the limit in rupees (1 to 10,00,00,000), or leave it empty for no amount limit.',
  work_reference_required: 'This role works only on assigned jobs. Enter the work order or maintenance contract reference it covers.',
  case_reference_required: 'This role works only on an assigned case. Enter the case or assignment reference it covers.',
  invalid_work_reference: 'Use 3 to 40 letters, digits, / . _ or - for the reference.',
  external_id_taken: 'That government code is already recorded for another temple.',
  itms_code_taken: 'That ITMS code is already used, or was used before, by a temple. A code is never given to a second temple, even after a correction. Check the code, or look it up on Temple details.',
  identity_name_differs_from_registry: 'The public name must be the registered name of the temple, in English and in Kannada. Use the registered name, or ask the District Commissioner to correct the registry first (Temple details, Temple particulars).',
  not_the_proposer: 'Only the person who proposed this change can withdraw it.',
  ticketing_not_configured: 'E-ticketing has been requested but not set up for this temple yet.',
  ticketing_retired: 'E-ticketing is retired for this temple.',
  invalid_definition: 'Enter a permanent code (capitals, digits, hyphens), a name, a service type and a reason.',
  definition_code_taken: 'That statewide code is already used in this state.',
  definition_changed: 'The definition changed since it was opened. Reopen it and try again.',
  definition_not_found: 'That statewide definition is not available.',
  definition_already_adopted: 'This temple has already adopted that definition.',
  invalid_offering_submission: 'Only a draft, rejected or unreviewed local offering can be submitted, with a reason.',
  invalid_offering_decision: 'Enter a reason for the decision.',
  offering_not_submitted: 'This offering is not awaiting review.',
  offering_review_changed: 'The offering changed since it was opened. Reopen it and try again.',
  hold_not_active: 'This reservation has expired or closed. Check payment before starting another sale.',
  invalid_slot: 'Choose a date from today. If you set times, fill in both Start and End (IST), with Start before End and not already passed. A limit, if you enter one, is from 1 to 10000.',
  slot_already_exists: 'A slot already starts at that time for this offering.',
  invalid_slot_change: 'Enter a capacity or a status change, and a reason.',
  capacity_below_held: 'Capacity cannot be lower than the places already held.',
  slot_changed: 'The slot changed since it was opened. Reopen it and try again.',
  offering_submission_changed: 'This offering was resubmitted after you opened it. Reopen it to review the current submission.',
  device_exists: 'That ID is already registered at this temple.',
  stale_version: 'Someone changed this device since you opened it. It has been refreshed; check it and try again.',
  counter_disabled: 'That counter is disabled. Re-enable it first.',
  sale_waiting: 'Not now: a sale at this counter is waiting for payment. Ask the worker to finish or cancel it (Sell tickets › Pending sales), then try again.',
  cash_not_handed_over: 'Not now: the day’s cash at this counter is not handed over yet. Finish it in Cash handover first.',
  worker_on_counter: 'Someone still works at this counter. Put them on another counter first.',
  counter_removed: 'That counter was removed. Add a new counter instead.',
  printer_disabled: 'That printer is disabled. Re-enable it first.',
  already_assigned: 'The printer is already assigned to that counter.',
  no_change: 'It is already in that state.',
  invalid_id: 'Use 3–40 lowercase letters, digits or hyphens.',
  adapter_not_supported: 'Only the local test printer adapter is available.',
  // Deity Home Booking (src/deity-visits.ts).
  deity_already_booked: 'This deity is already booked on one of those days. Choose other dates or another deity.',
  deity_rate_not_approved: 'The EO has not approved this deity\'s rate yet.',
  deity_paused: 'Bookings for this deity are paused.',
  deity_name_taken: 'A deity with this name already exists.',
  too_many_days: 'This deity cannot go out for that many days at a time.',
  visit_in_past: 'The visit cannot start before today.',
  visit_too_far_ahead: 'Visits can be booked up to 180 days ahead.',
  invalid_devotee_phone: 'Enter a 10-digit mobile number.',
  invalid_address: 'Enter the full house address.',
  visit_not_paid: 'Take the payment first. The deity goes out only once the visit is paid.',
  too_early_to_send: 'The deity can be sent out from the day before the visit.',
  visit_days_over: 'The visit days are over. Cancel the visit instead.',
  problem_note_required: 'Say what is wrong: something is missing or damaged.',
  rate_change_waiting: 'A rate change is already waiting for the EO.',
  visit_status_changed: 'Someone has already moved this visit on. Reload the page.',
  second_person_required: 'Someone else must approve this.',
};

// Form fields to JSON. Plain names map to strings (as before); `name[]` collects every checked or filled value into an array;
// `a.b` nests into an object; `data-split=","` turns one text field into a trimmed list.
function formBody(form) {
  const body = pricingValues(form);
  const pair = form.querySelector('[data-till-pair]')?.selectedOptions[0];
  if (pair) {
    body.counter = pair.dataset.counter;
    body.cashier = pair.dataset.cashier;
  }
  for (const el of form.elements) {
    if (!el.name || el.matches(':disabled') || el.type === 'submit' || el.type === 'button') continue;
    const many = el.name.endsWith('[]');
    const path = el.name.replace(/\[\]$/, '').split('.');
    let target = body;
    for (const part of path.slice(0, -1)) target = target[part] ??= {};
    const last = path.at(-1);
    if (many) target[last] ??= [];
    if ((el.type === 'checkbox' || el.type === 'radio') && !el.checked) continue;
    const value = el.dataset.split ? el.value.split(el.dataset.split).map(v => v.trim()).filter(Boolean) : el.value;
    if (many) target[last].push(value); else target[last] = value;
  }
  const action = form.dataset.form;
  if (action === 'counter-offerings' && body.mode === 'paused') {
    body.mode = 'selected';
    body.offerings = [];
  }
  const field = action === 'coupon-serve' ? 'coupon'
    : action === 'refund-pay' || action?.startsWith('line-clear-') ? 'target' : null;
  if (field && typeof body[field] === 'string' && form.elements.namedItem(field)?.type === 'text') {
    const code = document.querySelector('meta[name="temple-registry-code"]')?.content;
    body[field] = expand(body[field].trim(), code);
  }
  return body;
}

document.addEventListener('input', event => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || input.type !== 'date') return;
  const form = input.form;
  if (!form || form.getAttribute('action') !== '/temple/sanitation/report') return;
  const from = form.elements.namedItem('from');
  const to = form.elements.namedItem('to');
  if (from instanceof HTMLInputElement && to instanceof HTMLInputElement) to.min = from.value;
});

document.addEventListener('change', event => {
  if (event.target.matches('form[data-form="counter-offerings"] select[name=mode]')) event.target.form.querySelector('fieldset').hidden = event.target.value !== 'selected';
});
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('[data-drawer-form]')) return;
  event.preventDefault();
  const submit = event.submitter instanceof HTMLButtonElement ? event.submitter : form.querySelector('button[type=submit]');
  const error = form.querySelector('[data-form-error]');
  const inDrawer = !!dialog?.contains(form);
  const current = stack.at(-1);
  if (form.dataset.form === 'counter-offerings' && form.elements.namedItem('mode').value === 'selected' &&
      !form.querySelector('input[type=checkbox]:checked')) {
    error.textContent = 'Select at least one ticket. To stop new sales, choose Pause sales.';
    return;
  }
  if (syncCash(form)) return;
  if ((inDrawer && !current) || submit.disabled || submit.getAttribute('aria-busy') === 'true') return;
  if (inDrawer) {
    const pending = dialog.querySelector('.record-nav[aria-busy]');
    if (pending) { ++loading; pending.removeAttribute('aria-busy'); }
  }
  // Saving refreshes the surrounding workspace. Explain what happens to other drafts before posting.
  const otherDrafts = [...document.querySelectorAll('form[data-edited]')].filter(other => other !== form);
  if (otherDrafts.length && !await confirmModal({
    title: 'Save only this form?',
    body: 'Other forms have unsaved changes. Saving this form will discard those edits when the workspace refreshes.',
    confirm: 'Save this form only', focusCancel: true,
  })) return;
  // Destructive or irreversible actions are confirmed in a centered modal that repeats the consequence written beside the button.
  if (needsConfirm(form, submit)) {
    const label = submit.textContent.trim();
    const consequence = form.querySelector('.consequence')?.textContent.trim() || form.dataset.confirm || 'This cannot be undone from here.';
    if (!await confirmModal({ title: label + '?', body: consequence, confirm: label })) return;
  }
  // Jewellery and heritage intake: chosen photos and documents are uploaded first and named in the form (see heritageFiles below).
  if (form.querySelector('[data-hx-files] [data-hx-ids]') && !heritageFilesReady(form)) return;
  const finishSave = savedForms([form, ...otherDrafts]);
  clearFormNotes(form);
  submit.disabled = true;
  submit.setAttribute('aria-busy', 'true');
  try {
    if (form.querySelector('[data-hx-files] [data-hx-ids]') && !await uploadHeritageFiles(form.querySelector('[data-hx-files]'))) return;
    const response = await fetch(form.getAttribute('action'), { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...formBody(form), ...(submit.name ? { [submit.name]: submit.value } : {}) }) });
    const result = await response.json();
    if (!response.ok) {
      if (form.dataset.form === 'staffing-payroll-new' && result.error === 'invalid_period') {
        error.textContent = 'Use YYYY-MM-DD for both dates. The end date must be on or after the start date and before today.';
        revealFormError(error);
        return;
      }
      const tenderItems = result.error === 'invalid_items' && ['tender-create', 'tender-revise'].includes(form.dataset.form);
      error.textContent = tenderItems ? 'Check each bill-of-quantities line. Enter code; description; unit; quantity; rate. Use nos for individual items. Other units: cum, sqm, rm, kg, ls, day.' : (['request-create', 'indent-raise'].includes(form.dataset.form) && purchaseErrors[result.error]) || (form.dataset.form === 'hundi-witness' && /^(fresh|stale)_verification/.test(result.error) && 'Show your face to the camera first: press Start camera above, look at the camera and turn your head slowly. Then press Sign as witness again. You do not need to reload the page.') || (formErrors[result.error] ?? recovery(response.status, result.error));
      // Field-level: when the server names the field, mark it and say it beside the field as well.
      // Some services name the refusal instead of the field (field: 'invalid_code'): the field is then the name after "invalid_".
      const named = name => form.querySelector(`[name="${CSS.escape(name)}"]`);
      const field = typeof result.field === 'string' ? named(result.field) ?? (result.field.startsWith('invalid_') ? named(result.field.slice(8)) : null) : null;
      revealFormError(error, field, response.status, result.error);
      return;
    }
    if (form.dataset.form === 'box-open' && result.opening?.id) await uploadOpenPhoto(form, result.opening.id);
    finishSave();
    if (form.closest('[data-quick]')) {
      form.dispatchEvent(new CustomEvent('qp-result', { bubbles: true, detail: result }));
      return;
    }
    rememberReview(form,result);
    const message = outcome(form.dataset.form, form.getAttribute('action'), result);
    if (!inDrawer) {
      if (deferRefresh(find('main#main'))) return;
      // Full page: the same page is refreshed in place (scroll kept, "Saved" announced); another page is navigated to.
      const scope = new URLSearchParams(location.search);
      const stayAtTemple = location.pathname === '/ministry' && scope.has('manage') &&
        ['registry', 'modules', 'funds', 'hospitality', 'grievances'].includes(scope.get('task'));
      if (form.closest('.cashier-home') && ['till-accept','till-close','till-request'].includes(form.dataset.form)) {
        location.assign('/temple/counter/work');
        return;
      }
      // A guided path's form (data-stay-here, src/module-path.ts) refreshes the page it is on, so the person sees the next step there.
      const target = new URL(stayAtTemple || form.hasAttribute('data-stay-here') ? location.href : result.drawerUrl ?? location.href, location.href);
      if (form.dataset.form === 'roster-propose' && result.requestId && target.pathname === '/temple/staff') {
        target.hash = 'roster-requests';
      }
      if (form.dataset.form === 'schedules-generate' && target.pathname + target.search === location.pathname + location.search) {
        const reasons = {
          work_order_open: 'Close the existing work order before generating another.',
          already_generated: 'An order already exists for this due date.',
          not_due: 'The schedule is no longer due.',
          asset_not_in_register: 'The asset is no longer in service.'
        };
        const details = result.waiting.map(item => item.schedule + ' — ' + (reasons[item.reason] ?? 'Skipped.'));
        const message = ['Work orders created: ' + result.created.length + '.', ...details].join(' ');
        await refreshMain(target.href);
        const panel = find('[data-form="schedules-generate"]');
        if (panel) {
          const status = document.createElement('p');
          status.setAttribute('role', 'status');
          panel.append(status);
          status.textContent = message;
        }
      } else if (target.pathname + target.search === location.pathname + location.search) {
        await refreshMain(target.href, message);
        // Staff and roster: after adding a person or choosing a role, open the section that holds the next step (its tab).
        if (['staff-add', 'roster-propose'].includes(form.dataset.form) && target.hash && target.hash !== location.hash) location.hash = target.hash;
      }
      else { rememberOutcome(target, message); location.assign(target.href); }
      return;
    }
    dirty = true;
    for (const entry of stack) entry.refresh = true;
    const nextUrl = new URL(result.drawerUrl ?? current.url, location.href);
    const html = await load(nextUrl.href);
    if (stack.at(-1) !== current || deferRefresh(dialog)) return;
    if (!html) { rememberOutcome(nextUrl, message); location.assign(nextUrl.href); return; }
    stack[stack.length - 1] = { url: nextUrl.href, html, size: current.size };
    history.replaceState({ drawer: stack.length }, '', nextUrl.href);
    render();
    nextOnRecord(dialog, form.dataset.form, form.getAttribute('action'), result);
    toast(message, { timeout: 7000 });
  } catch {
    error.textContent = 'The result could not be confirmed. Reload the page to check before retrying.';
    revealFormError(error, null, 0);
    toast('The result could not be confirmed. Reload to check before retrying.', { tone: 'error', action: { label: 'Reload', run: () => location.reload() } });
  } finally {
    submit.removeAttribute('aria-busy');
    submit.disabled = false;
    syncCash(form);
  }
});

// Export only the rows rendered for this offering and assignment.
const exportTariffs = document.querySelector('[data-export-tariffs]');
if (exportTariffs) {
  exportTariffs.hidden = false;
  exportTariffs.addEventListener('click', () => {
    const quote = cell => {
      const value = cell.textContent;
      const safe = /^\s*[=+@-]/.test(value) ? "'" + value : value;
      return '"' + safe.replaceAll('"', '""') + '"';
    };
    const rows = document.querySelectorAll('.tariff-history tr');
    const csv = Array.from(rows, row => Array.from(row.cells, quote).join(',')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    link.download = 'tariffs.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
}

// Quantity is constrained by the server's remaining capacity. The hold endpoint recalculates the actual total.
document.addEventListener('change', event => {
  const select = event.target;
  if (!select.matches('form[data-form="hold-create"] select[name="quantity"]')) return;
  const total = select.form.querySelector('[data-unit-minor]');
  if (total) total.value = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' })
    .format(Number(total.dataset.unitMinor) * Number(select.value) / 100);
});

// Keep an idle counter from offering an expired reservation. The server rechecks
// its own clock in the capacity transaction, including after a suspended tab resumes.
async function mountCounter() {
  const desk = document.querySelector('[data-sales-desk]');
  if (!desk || !document.querySelector('[data-sale-board]')) return;
  try {
    const { mountSales } = await import('./quick-print.js');
    if (desk.isConnected) mountSales(desk);
  } catch {
    toast('Use the ticket list below while the sales screen reloads.', {tone:'error'});
  }
}
document.addEventListener('myp:main-updated',mountCounter);
mountCounter();
let counterEndTimer;
let counterRefreshing = false;

function scheduleCounterEnd() {
  clearTimeout(counterEndTimer);
  let next = Infinity;
  const now = Date.now();
  for (const form of document.querySelectorAll('form[data-sale-end]')) {
    const end = Date.parse(form.dataset.saleEnd);
    if (!Number.isFinite(end)) continue;
    if (end > now) { next = Math.min(next, end); continue; }
    form.querySelectorAll('button, select').forEach(control => { control.disabled = true; });
    form.querySelector('button[type=submit]').textContent = 'Sales closed';
    form.closest('tr')?.querySelector('.chip-ok')?.remove();
  }
  // Refresh an idle counter at the next IST midnight, even on a sold-out day.
  // Leave payment drawers and unfinished edits alone.
  const day = document.querySelector('main [data-counter-day]')?.dataset.counterDay;
  if (day) {
    const midnight = Date.parse(day + 'T00:00:00+05:30') + 86400000;
    if (midnight > now) next = Math.min(next, midnight);
    else if (Number.isFinite(midnight)) {
      next = now + 30000;
      if (!counterRefreshing && !document.hidden && location.pathname === '/temple/counter' && !new URL(location.href).searchParams.has('sale') &&
          !document.querySelector('dialog[open], form[data-edited], [aria-busy=true]')) {
        counterRefreshing = true;
        refreshMain().finally(() => { counterRefreshing = false; });
      }
    }
  }
  if (Number.isFinite(next)) counterEndTimer = setTimeout(scheduleCounterEnd, next - now);
}
document.addEventListener('myp:main-updated', scheduleCounterEnd);
window.addEventListener('pageshow', scheduleCounterEnd);
document.addEventListener('visibilitychange', scheduleCounterEnd);
scheduleCounterEnd();

document.addEventListener('change', event => {
  const control = event.target;
  if (control.matches('select[name=tender]') && control.form?.querySelector('[data-cash-block]')) {
    clearFormNotes(control.form);
    syncCash(control.form);
  }
});
function syncPayments() {
  document.querySelectorAll('form[data-form="order-create"]').forEach(syncCash);
}
window.addEventListener('pageshow', syncPayments);
document.addEventListener('myp:main-updated', syncPayments);
document.addEventListener('myp:record-open', syncPayments);
document.addEventListener('reset', event => queueMicrotask(() => syncCash(event.target)));
syncPayments();

// Hand the text to the cashier. Copying a request never sends it or changes a till.
document.addEventListener('click', async event => {
  const button = event.target.closest?.('[data-copy-request]');
  if (!button) return;
  const request = button.closest('.desk-request');
  const status = request.querySelector('[role=status]');
  try {
    await navigator.clipboard.writeText(request.querySelector('blockquote').textContent);
    status.textContent = 'Copied. Send the message to your ticketing supervisor, then refresh this page after they issue the cash.';
  } catch {
    status.textContent = 'Select and copy the message above, then share it with your ticketing supervisor.';
  }
});

// The receipt policy comes from the server. Disabled fields are omitted from the request.
function mountDonation(form) {
  if (form.dataset.donationReady) return;
  const field = name => form.elements.namedItem(name);
  const reference = field('reference');
  const summary = form.querySelector('[data-donation-preview]');
  if (!reference || !summary) return;
  form.dataset.donationReady = '1';
  const required = reference.dataset.requiredModes.split(',');
  const phoneRequired = field('donor.phone').required;
  function visible(input, show, mandatory) {
    input.disabled = !show;
    input.required = show && mandatory;
    input.closest('label').hidden = !show;
    if (!show) clearFieldNote(input);
  }
  function update() {
    const mode = field('mode').value;
    const named = field('donorKind').value === 'named';
    const label = field('mode').selectedOptions[0]?.textContent ?? '';
    visible(reference, mode !== 'cash', required.includes(mode));
    form.querySelector('[data-reference-label]').textContent = label + ' reference' + (reference.required ? ' (required)' : ' (optional)');
    visible(field('donor.name'),named,true);
    visible(field('donor.phone'),named,phoneRequired);
    visible(field('donor.address'),named,false);
    const amount = field('amount');
    const price = amount.value && amount.validity.valid && Number(amount.value) > 0
      ? Number(amount.value).toLocaleString('en-IN',{style:'currency',currency:'INR'}) : 'Enter the amount';
    summary.textContent = [field('fund').selectedOptions[0]?.textContent, price, label, named ? 'Named donor' : 'Anonymous'].join(' · ');
  }
  form.addEventListener('input',update);
  form.addEventListener('change',update);
  form.addEventListener('reset',()=>queueMicrotask(update));
  update();
}
function syncDonationForms() {
  document.querySelectorAll('form[data-form="donation-issue"]').forEach(mountDonation);
}
document.addEventListener('myp:record-open',syncDonationForms);
document.addEventListener('myp:main-updated',syncDonationForms);
window.addEventListener('pageshow',syncDonationForms);
syncDonationForms();

// ---------------- UPI at any counter form (src/upi-collect.ts) ----------------
// A form with a payment mode of UPI gets "Show UPI QR code": a QR for the amount on the temple's own UPI account. When the gateway confirms the
// payment, its reference fills the form and the form can be saved. Temples without an approved UPI set-up type the reference as before.
let upiReady;
const upiModeSelector = 'select[name="mode"], select[name="payment.mode"]';
const upiRupees = minor => '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: minor % 100 ? 2 : 0 });
async function upiPost(path, body) {
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(formErrors[result.error] ?? 'Could not reach UPI. Try again.');
  return result;
}
function upiField(form, select) {
  const name = select.name === 'payment.mode' ? 'payment.reference' : 'reference';
  let input = form.querySelector(`[name="${name}"]`);
  if (!input) {
    input = document.createElement('input');
    input.type = 'hidden'; input.name = name; input.dataset.upiAdded = '';
    form.append(input);
  }
  return input;
}
function upiAmountOf(form, select) {
  const field = form.querySelector(select.name === 'payment.mode' ? '[name="payment.amount"]' : '[name="amount"]');
  if (field?.value) return field.value;
  return form.dataset.upiAmount ?? '';
}
async function upiChange(select) {
  const form = select.form;
  if (!form || !select.querySelector('option[value=upi]')) return;
  upiReady ??= upiPost('/v1/upi/collect/ready', {}).catch(() => ({ available: false, forms: [] }));
  const ready = await upiReady;
  // Only the counter forms whose UPI payments the server verifies (not corrections or refunds).
  if (!(ready.forms ?? []).includes(form.getAttribute('action'))) return;
  form.querySelector('.upi-collect')?.remove();
  const input = upiField(form, select);
  const label = input.closest('label');
  if (select.value !== 'upi') {
    if (input.dataset.upiLocked !== undefined) { input.readOnly = false; input.value = ''; delete input.dataset.upiLocked; }
    if (label) label.hidden = false;
    return;
  }
  const box = document.createElement('div');
  box.className = 'upi-collect';
  box.dataset.upiCollect = ready.available ? 'start' : 'not_set_up';
  (select.closest('label') ?? select).after(box);
  if (!ready.available) {
    if (input.type === 'hidden' && input.dataset.upiAdded !== undefined) { input.type = 'text'; input.placeholder = 'UPI reference'; input.setAttribute('aria-label', 'UPI reference'); }
    box.innerHTML = '<p class="note">UPI is not set up for this temple yet, so type the UPI reference from the payment.</p>';
    return;
  }
  if (label) label.hidden = true;
  input.readOnly = true; input.value = ''; input.dataset.upiLocked = '';
  const amount = document.createElement('input');
  amount.inputMode = 'decimal'; amount.value = upiAmountOf(form, select); amount.setAttribute('aria-label', 'Amount for the UPI QR (₹)');
  amount.placeholder = 'Amount in ₹';
  const start = document.createElement('button');
  start.type = 'button'; start.textContent = 'Show UPI QR code';
  const error = document.createElement('p');
  error.className = 'form-error'; error.setAttribute('role', 'alert');
  const row = document.createElement('div'); row.className = 'upi-collect-row';
  row.append(Object.assign(document.createElement('label'), { textContent: 'UPI amount (₹)' }), amount, start);
  box.append(Object.assign(document.createElement('strong'), { textContent: 'Pay by UPI' }), row, error);
  let timer;
  const stop = () => clearTimeout(timer);
  const show = c => {
    box.dataset.upiCollect = c.status;
    if (c.status === 'paid' || c.status === 'claimed') {
      stop();
      input.value = c.reference;
      const amountField = form.querySelector(select.name === 'payment.mode' ? '[name="payment.amount"]' : '[name="amount"]');
      if (amountField && !amountField.value) amountField.value = (c.amountMinor / 100).toFixed(2);
      box.replaceChildren(Object.assign(document.createElement('p'), { className: 'upi-paid', textContent: `✓ ${upiRupees(c.amountMinor)} received by UPI · ${c.reference}. Now save this form.` }));
      return;
    }
    if (c.status === 'expired') { stop(); error.textContent = 'This QR code has expired. Show a new UPI QR code.'; return; }
    const until = new Date(c.expiresAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
    const figure = document.createElement('figure');
    figure.className = 'qr-image';
    figure.innerHTML = `<img src="/temple/upi-collect/${encodeURIComponent(c.id)}/qr" alt="UPI QR code for ${upiRupees(c.amountMinor)}" width="220" height="220"><figcaption>Any UPI app · valid until ${until} IST</figcaption>`;
    const check = document.createElement('button');
    check.type = 'button'; check.textContent = 'Check payment';
    check.onclick = () => upiPost('/v1/upi/collect/check', { collection: c.id }).then(r => show(r.collection), e => { error.textContent = e.message; });
    const parts = [Object.assign(document.createElement('strong'), { textContent: 'Scan to pay ' + upiRupees(c.amountMinor) }), figure,
      Object.assign(document.createElement('p'), { className: 'note', textContent: 'Ask the devotee to scan and pay. The form fills in by itself when the payment arrives. Do not take cash as well.' }), check];
    if (ready.simulator) {
      const sim = document.createElement('button');
      sim.type = 'button'; sim.className = 'btn-secondary'; sim.textContent = 'Simulate: devotee pays by UPI';
      sim.onclick = () => upiPost('/v1/upi/collect/simulate', { collection: c.id }).then(r => show(r.collection), e => { error.textContent = e.message; });
      parts.push(Object.assign(document.createElement('p'), { className: 'note', textContent: 'Test gateway (development only): no real UPI app can pay this QR.' }), sim);
    }
    box.replaceChildren(...parts, error);
    stop();
    timer = setTimeout(function poll() {
      if (!box.isConnected) return;
      upiPost('/v1/upi/collect/check', { collection: c.id }).then(r => r.collection.status === 'open' ? (timer = setTimeout(poll, 5000)) : show(r.collection), () => { timer = setTimeout(poll, 10000); });
    }, 5000);
  };
  start.onclick = () => {
    error.textContent = '';
    start.disabled = true;
    upiPost('/v1/upi/collect', { amount: amount.value.trim(), for: form.getAttribute('action') ?? '' }).then(r => show(r.collection), e => { error.textContent = e.message; start.disabled = false; });
  };
}
document.addEventListener('change', event => { if (event.target.matches?.(upiModeSelector)) upiChange(event.target); });
// Hundi opening: the optional seal photo chosen in the Open box drawer is attached to the new opening once the box is opened (the server
// validates it, strips camera details and keeps a resized copy). A failed upload does not undo the opening: the count drawer offers it again.
async function uploadOpenPhoto(form, opening) {
  const file = form.querySelector('[data-open-photo-file]')?.files?.[0];
  if (!file) return;
  try {
    const response = await fetch('/v1/hundi/openings/image?opening=' + encodeURIComponent(opening), { method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': file.type || 'image/jpeg' }, body: file });
    if (!response.ok) throw new Error('upload_failed');
  } catch {
    toast('The box is open, but the photo was not attached. Add it again in the count drawer.', { tone: 'error', timeout: 9000 });
  }
}
document.addEventListener('change', event => {
  const input = event.target.closest?.('[data-open-photo-file]');
  if (!input) return;
  const out = input.closest('[data-open-photo]')?.querySelector('[data-open-photo-name]');
  if (out) out.textContent = input.files?.[0] ? 'Photo chosen: ' + input.files[0].name + '. It is attached when the box is opened.' : '';
});
// Amount in words, Indian style (lakh, crore), for whole rupees: "Fifty six lakh twenty four thousand three hundred forty rupees only".
const ones = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen',
  'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const below100 = n => n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
const below1000 = n => (n >= 100 ? ones[Math.floor(n / 100)] + ' hundred' + (n % 100 ? ' ' : '') : '') + (n % 100 ? below100(n % 100) : '');
export function rupeesInWords(rupees) {
  if (!Number.isSafeInteger(rupees) || rupees < 0) return '';
  if (rupees === 0) return 'Zero rupees';
  const parts = [];
  const crore = Math.floor(rupees / 10_000_000), lakh = Math.floor(rupees / 100_000) % 100, thousand = Math.floor(rupees / 1000) % 100, rest = rupees % 1000;
  if (crore) parts.push((crore >= 1000 ? rupeesInWords(crore).replace(/ rupees only$/, '').toLowerCase() : below1000(crore)) + ' crore');
  if (lakh) parts.push(below100(lakh) + ' lakh');
  if (thousand) parts.push(below100(thousand) + ' thousand');
  if (rest) parts.push(below1000(rest));
  const words = parts.join(' ');
  return words[0].toUpperCase() + words.slice(1) + ' rupees only';
}
// Hundi count: each row's amount, the notes and coins totals, the grand total and the amount in words while pieces are typed (browser
// only; the server computes the count it records).
function syncCountTotals() {
  document.querySelectorAll('form[data-form="hundi-count"]').forEach(form => {
    const out = form.querySelector('[data-count-running] strong');
    if (!out || form.dataset.countReady) return;
    form.dataset.countReady = '1';
    const money = paise => (paise / 100).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });
    const update = () => {
      let paise = 0;
      const totals = { notes: 0, coins: 0 };
      form.querySelectorAll('input[data-paise]').forEach(input => {
        const n = Number(input.value);
        const line = Number.isInteger(n) && n > 0 ? n * Number(input.dataset.paise) : 0;
        paise += line;
        const kind = input.closest('table')?.dataset.denominations;
        if (kind in totals) totals[kind] += line;
        const cell = input.closest('tr')?.querySelector('[data-line-amount]');
        if (cell) cell.textContent = money(line);
      });
      for (const kind of Object.keys(totals)) { const cell = form.querySelector(`[data-${kind}-total] strong`); if (cell) cell.textContent = money(totals[kind]); }
      out.textContent = money(paise);
      const words = form.querySelector('[data-count-words]');
      if (words) words.textContent = paise ? rupeesInWords(Math.floor(paise / 100)) : '';
    };
    form.addEventListener('input', update);
    update();
  });
}
// CR-2: closing a counter, the count by note is compared with what should be in the drawer as the cashier types (data-count-against).
function syncCountAgainst() {
  document.querySelectorAll('[data-count-against]').forEach(box => {
    if (box.dataset.countAgainstReady) return;
    box.dataset.countAgainstReady = '1';
    const expected = Number(box.dataset.countAgainst), out = box.querySelector('[data-count-result]'), form = box.querySelector('form');
    if (!out || !form) return;
    const fmt = paise => '₹' + (paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
    const update = () => {
      let paise = 0, counted = false;
      form.querySelectorAll('input[name^="denominations."]').forEach(input => {
        const n = Number(input.value), note = Number(input.name.split('.')[1]);
        if (Number.isInteger(n) && n > 0) { paise += n * note * 100; counted = true; }
      });
      const known = box.dataset.countAgainst !== '' && Number.isFinite(expected);
      const diff = paise - expected;
      out.dataset.state = !counted ? 'empty' : !known ? 'counted' : diff === 0 ? 'match' : 'differs';
      out.textContent = !counted ? '' : 'You counted ' + fmt(paise) + '.' + (!known ? '' : diff === 0 ? ' ✓ Matches what should be in the drawer.'
        : ' It should be ' + fmt(expected) + ': ' + fmt(Math.abs(diff)) + (diff < 0 ? ' short.' : ' over.') + ' Check the drawer and Paid today before you send.');
    };
    form.addEventListener('input', update);
    update();
  });
}
document.addEventListener('myp:main-updated', syncCountAgainst);
window.addEventListener('pageshow', syncCountAgainst);
syncCountAgainst();
document.addEventListener('myp:record-open', syncCountTotals);
document.addEventListener('myp:main-updated', syncCountTotals);
window.addEventListener('pageshow', syncCountTotals);
syncCountTotals();

// Sharing a counter request is explicit. Never claim delivery on clipboard copy.
document.addEventListener('click', async event => {
  const button = event.target.closest?.('[data-share-counter]');
  if (!button) return;
  const panel = button.closest('.cw-help');
  const status = panel.querySelector('[role=status]');
  const text = panel.querySelector('blockquote').textContent;
  if (navigator.share) {
    try {
      await navigator.share({ text });
      status.textContent = 'Check again once the issue is resolved.';
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = 'Copied. Paste the message into your chat and send it.';
  } catch {
    status.textContent = 'Select the message above and share it directly.';
  }
});
// Copy a phone number from a person card. Never claims more than "Copied".
document.addEventListener('click', async event => {
  const button = event.target.closest?.('[data-copy-text]');
  if (!button) return;
  const label = button.textContent;
  try { await navigator.clipboard.writeText(button.dataset.copyText); button.textContent = 'Copied'; }
  catch { button.textContent = 'Select and copy: ' + button.dataset.copyText; }
  setTimeout(() => { button.textContent = label; }, 2500);
});
// Delivery form: show "accepted + rejected = received" as the storekeeper types (a hint only; the server still checks it).
document.addEventListener('input', event => {
  const group = event.target.closest?.('[data-receipt-sum]');
  if (!group) return;
  const value = name => Number(group.querySelector(`[name="${name}"]`)?.value || 0);
  const out = group.querySelector('[data-sum-check]');
  if (!out) return;
  const received = value('receivedQty'), accepted = value('acceptedQty'), rejected = value('rejectedQty');
  const ok = accepted + rejected === received;
  out.textContent = ok ? `${accepted} accepted + ${rejected} rejected = ${received} received. Adds up.` : `${accepted} accepted + ${rejected} rejected = ${accepted + rejected}, but received is ${received}. Change one of them.`;
  out.toggleAttribute('data-off', !ok);
});
if (location.hash === '#find-sale') {
  const lookup = document.querySelector('details[data-find-sale]');
  if (lookup) {
    lookup.open = true;
    lookup.querySelector('input')?.focus();
  }
}

// GK-1 (procurement of any kind of goods): the purchase request's "What kind of purchase" select shows the kitchen ingredient fields or the
// other-goods fields. The hidden fieldset is disabled, so its fields are neither required nor sent.
function applyKindSwitch(select) {
  const form = select.form;
  if (!form) return;
  const kind = select.value === 'kitchen' ? 'kitchen' : 'goods';
  for (const part of form.querySelectorAll('[data-kind-only]')) {
    const on = part.dataset.kindOnly === kind;
    part.hidden = !on;
    part.disabled = !on;
  }
}
document.addEventListener('change', event => {
  const select = event.target.closest?.('select[data-kind-switch]');
  if (select) applyKindSwitch(select);
});

// Jewellery and heritage: photos and documents of an ornament. The picker keeps the chosen files (at most 4) with a preview and a Remove
// button. Photos are redrawn on a canvas (orientation applied, at most 2048 px, JPEG) so camera details never leave the device and phone
// photos fit the 5 MB limit; PDFs are sent as they are. In the intake form the files are uploaded when the form is sent and their ids go in
// evidenceFiles; in the item drawer, Upload attaches them to the item at once.
const hxChosen = new WeakMap();
const hxMessages = {
  file_too_large: 'A file is larger than 5 MB. Choose a smaller file.', image_too_large: 'A photo is larger than 5 MB. Take it again or choose a smaller one.',
  file_type_mismatch: 'A file is not a real PDF. Choose another file.', unsupported_image_type: 'Only photos (JPEG or PNG) and PDF documents can be added.',
  invalid_image: 'A photo could not be read. Choose another one.', image_type_mismatch: 'A file is not the type it claims to be.', too_many_files: 'This ornament already has the most files allowed.',
  image_storage_unavailable: 'Files cannot be stored right now. Nothing was saved. Try again shortly.', permission_denied: 'You are not allowed to add files here.', item_closed: 'This ornament is closed; no files can be added.',
};
const hxList = box => { let list = hxChosen.get(box); if (!list) hxChosen.set(box, list = []); return list; };
function hxRender(box) {
  const ul = box.querySelector('[data-hx-chosen]');
  for (const li of ul.querySelectorAll('[data-hx-item]')) { const img = li.querySelector('img'); if (img) URL.revokeObjectURL(img.src); li.remove(); }
  const list = hxList(box);
  ul.querySelector('[data-hx-none]').hidden = list.length > 0;
  list.forEach((entry, i) => {
    const li = document.createElement('li');
    li.dataset.hxItem = entry.file.name;
    if (entry.file.type === 'application/pdf') li.append(Object.assign(document.createElement('span'), { className: 'hx-pdf', textContent: 'PDF' }));
    else li.append(Object.assign(document.createElement('img'), { src: URL.createObjectURL(entry.file), alt: 'Chosen photo ' + entry.file.name, width: 96, height: 72 }));
    li.append(Object.assign(document.createElement('span'), { textContent: `${entry.file.name} (${Math.max(1, Math.round(entry.file.size / 1024))} KB)${entry.id ? ' · uploaded' : ''}` }));
    const remove = Object.assign(document.createElement('button'), { type: 'button', className: 'btn-secondary', textContent: 'Remove' });
    remove.onclick = () => { list.splice(i, 1); hxSync(box); hxRender(box); };
    li.append(remove);
    ul.append(li);
  });
}
function hxSync(box) { const ids = box.querySelector('[data-hx-ids]'); if (ids) ids.value = hxList(box).map(x => x.id).filter(Boolean).join(','); }
document.addEventListener('change', event => {
  const input = event.target.closest?.('[data-hx-file]');
  if (!input) return;
  const box = input.closest('[data-hx-files]'), list = hxList(box), error = box.querySelector('[data-hx-error]');
  error.textContent = '';
  for (const file of input.files ?? []) {
    if (list.length >= 4) { error.textContent = 'At most 4 files. Remove one to add another.'; break; }
    if (file.type !== 'application/pdf' && !file.type.startsWith('image/')) { error.textContent = hxMessages.unsupported_image_type; continue; }
    if (file.type === 'application/pdf' && file.size > 5 * 1024 * 1024) { error.textContent = hxMessages.file_too_large; continue; }
    list.push({ file });
  }
  input.value = '';
  hxSync(box); hxRender(box);
});
function heritageFilesReady(form) {
  const box = form.querySelector('[data-hx-files]');
  if (box.hasAttribute('data-required') && !hxList(box).length && !form.elements.namedItem('evidenceRef')?.value.trim()) {
    box.querySelector('[data-hx-error]').textContent = 'Add a photo or document of the ornament.';
    box.scrollIntoView({ block: 'center' });
    return false;
  }
  return true;
}
async function hxPrepare(file) {
  if (file.type === 'application/pdf') return file;
  let bitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error('invalid_image'); }
  try {
    const scale = Math.min(1, 2048 / Math.max(bitmap.width, bitmap.height));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) });
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('invalid_image')), 'image/jpeg', 0.88));
    if (blob.size > 5 * 1024 * 1024) throw new Error('image_too_large');
    return blob;
  } finally { bitmap.close?.(); }
}
// Uploads every chosen file not yet uploaded. True when all are stored (their ids are then in the form).
async function uploadHeritageFiles(box) {
  const error = box.querySelector('[data-hx-error]');
  error.textContent = '';
  for (const entry of hxList(box)) {
    if (entry.id) continue;
    try {
      const body = await hxPrepare(entry.file);
      const q = new URLSearchParams({ name: entry.file.name.slice(0, 80) });
      if (box.dataset.valuable) q.set('valuable', box.dataset.valuable);
      if (box.dataset.record) q.set('record', box.dataset.record);
      if (box.dataset.quotation) q.set('quotation', box.dataset.quotation);
      if (box.dataset.emergency) q.set('emergency', box.dataset.emergency);
      if (box.dataset.disposal) q.set('disposal', box.dataset.disposal);
      const response = await fetch((box.dataset.endpoint || '/v1/heritage/evidence') + '?' + q, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': entry.file.type === 'application/pdf' ? 'application/pdf' : 'image/jpeg' }, body });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.file?.id) throw new Error(result.error || 'upload_failed');
      entry.id = result.file.id;
    } catch (e) {
      error.textContent = `${entry.file.name}: ${hxMessages[e.message] ?? 'The file could not be uploaded. Check your connection and try again.'}`;
      hxSync(box); hxRender(box);
      revealFormError(error);
      return false;
    }
  }
  hxSync(box); hxRender(box);
  return true;
}
// Item drawer: Upload attaches the chosen files to the ornament, then shows the drawer again.
document.addEventListener('submit', async event => {
  const form = event.target.closest?.('[data-hx-add]');
  if (!form) return;
  event.preventDefault();
  const box = form.querySelector('[data-hx-files]'), button = form.querySelector('button[type=submit]');
  if (!hxList(box).length) { box.querySelector('[data-hx-error]').textContent = 'Choose a photo or document first.'; return; }
  button.disabled = true; button.setAttribute('aria-busy', 'true');
  try {
    if (!await uploadHeritageFiles(box)) return;
    toast(form.dataset.hxDone || 'Added to the ornament.');
    location.reload();
  } finally { button.disabled = false; button.removeAttribute('aria-busy'); }
});
