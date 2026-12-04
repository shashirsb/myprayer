// Approved right-drawer interaction: a modal dialog with a nested stack, Back, Escape to close everything,
// focus returned to the opener, and browser Back stepping through drawer levels without reloading the page.
const find = selector => document.querySelector(selector);
let stack = [];
let dialog = null;
let opener = null;
let deepLinked = false;
let closeTo = '';
let ignorePop = 0;
let pendingBase = '';

async function load(url) {
  try {
    const response = await fetch(url, { credentials: 'same-origin', headers: { accept: 'text/html' } });
    if (!response.ok) return null;
    return new DOMParser().parseFromString(await response.text(), 'text/html').querySelector('aside[data-drawer]')?.innerHTML ?? null;
  } catch { return null; }
}
function render() {
  const top = stack.at(-1);
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.className = 'drawer';
    dialog.addEventListener('cancel', event => { event.preventDefault(); closeAll(); });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeAll();
    });
    document.body.append(dialog);
  }
  dialog.innerHTML = top.html;
  const heading = dialog.querySelector('h2');
  if (heading) { dialog.setAttribute('aria-labelledby', heading.id); heading.tabIndex = -1; }
  if (!dialog.open) dialog.showModal();
  heading?.focus();
}
function closeDom() {
  stack = [];
  dialog?.close();
  dialog?.remove();
  dialog = null;
  if (opener?.isConnected) opener.focus();
  else { const title = find('h1'); if (title) { title.tabIndex = -1; title.focus(); } }
  opener = null;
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
  const html = await load(url);
  if (!html) { location.assign(url); return; }
  if (!stack.length) opener = from ?? document.activeElement;
  stack.push({ url, html });
  history.pushState({ drawer: stack.length }, '', url);
  render();
}
async function back() {
  if (stack.length > 1) { history.back(); return; }
  const link = dialog?.querySelector('a[data-drawer-back]');
  const html = link && await load(link.href);
  if (html) { stack[0] = { url: link.href, html }; history.replaceState({ drawer: 1 }, '', link.href); render(); }
}
addEventListener('popstate', async event => {
  if (ignorePop) {
    ignorePop--;
    if (pendingBase) { history.replaceState(null, '', pendingBase); pendingBase = ''; }
    return;
  }
  const depth = event.state?.drawer ?? 0;
  if (depth < stack.length) {
    stack.length = depth;
    if (depth === 0) closeDom();
    else {
      const entry = stack.at(-1);
      if (entry.refresh) {
        const html = await load(entry.url);
        if (stack.at(-1) !== entry) return;
        if (!html) { location.assign(entry.url); return; }
        entry.html = html;
        entry.refresh = false;
      }
      render();
    }
  } else if (depth > stack.length) {
    const html = await load(location.href);
    if (html) { stack.push({ url: location.href, html }); render(); }
  }
});
document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target instanceof Element ? event.target.closest('a') : null;
  if (!link) return;
  if (link.matches('a[data-opens-drawer]')) { event.preventDefault(); open(link.href, link); }
  else if (dialog?.contains(link)) {
    event.preventDefault();
    if (link.matches('[data-drawer-link]')) open(link.href);
    else if (link.matches('[data-drawer-back]')) back();
    else if (link.matches('[data-drawer-close]')) closeAll();
    else location.assign(link.href);
  }
});
// A deep link arrives with the drawer already rendered; upgrade it in place.
const initial = find('aside[data-drawer]');
if (initial) {
  deepLinked = true;
  closeTo = initial.querySelector('a[data-drawer-close]')?.href ?? location.pathname;
  stack = [{ url: location.href, html: initial.innerHTML }];
  initial.remove();
  for (const part of document.querySelectorAll('header[inert], main[inert]')) part.removeAttribute('inert');
  history.replaceState({ drawer: 1 }, '', location.href);
  render();
}

const formErrors = {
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
  request_key_reused: 'This print form is out of date. Reopen the drawer and try again.',
  request_in_progress: 'This print request is already being processed. Reopen the drawer to check.',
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
  registry_changed_since_read: 'The temple record changed. Reopen the drawer and try again.',
  invalid_module_step: 'Choose at least one service type, give a reason and make a real change.',
  invalid_decision_reason: 'Enter a reason for the decision.',
  external_id_taken: 'That government code is already recorded for another temple.',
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
  hold_not_active: 'This hold is no longer active.',
  invalid_slot: 'Enter a date from today, a start before the end (IST) and a capacity from 1 to 10000.',
  slot_already_exists: 'A slot already starts at that time for this offering.',
  invalid_slot_change: 'Enter a capacity or a status change, and a reason.',
  capacity_below_held: 'Capacity cannot be lower than the places already held.',
  slot_changed: 'The slot changed since it was opened. Reopen it and try again.',
  offering_submission_changed: 'This offering was resubmitted after you opened it. Reopen it to review the current submission.',
  device_exists: 'That ID is already registered at this temple.',
  stale_version: 'Someone changed this device since you opened it. It has been refreshed; check it and try again.',
  counter_disabled: 'That counter is disabled. Re-enable it first.',
  printer_disabled: 'That printer is disabled. Re-enable it first.',
  already_assigned: 'The printer is already assigned to that counter.',
  no_change: 'It is already in that state.',
  invalid_id: 'Use 3–40 lowercase letters, digits or hyphens.',
  adapter_not_supported: 'Only the local test printer adapter is available.',
};

document.addEventListener('submit', async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('[data-drawer-form]')) return;
  event.preventDefault();
  const submit = form.querySelector('button[type=submit]');
  const error = form.querySelector('[data-form-error]');
  const current = stack.at(-1);
  if (!current || submit.disabled) return;
  error.textContent = '';
  submit.disabled = true;
  try {
    const response = await fetch(form.action, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(form))) });
    const result = await response.json();
    if (!response.ok) {
      error.textContent = formErrors[result.error] ?? 'The change could not be saved. Try again.';
      return;
    }
    for (const entry of stack) entry.refresh = true;
    const html = await load(result.drawerUrl);
    if (stack.at(-1) !== current) return;
    if (!html) { location.assign(result.drawerUrl); return; }
    stack[stack.length - 1] = { url: result.drawerUrl, html };
    history.replaceState({ drawer: stack.length }, '', result.drawerUrl);
    render();
  } catch {
    error.textContent = 'The result could not be confirmed. Reopen the drawer to check before retrying.';
  } finally {
    submit.disabled = false;
  }
});
