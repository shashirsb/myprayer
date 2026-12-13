import { registerWorkflows, handoffFor } from './workflows.js';

// Typical paths describe the work, not a record's history. Only a form the server
// offered for this assignment can be selected. No action is performed here.
const routes = new Map();
export const workflowIndex = new Map();
function path(name, hint, ...parts) {
  const stages = parts.map(([label]) => label);
  workflowIndex.set(name, { name, stages, hint });
  parts.forEach(([label, keys], index) => {
    if (!keys) return;
    const route = { name, stages, index, label, hint };
    for (const key of keys.split(' ')) {
      if (routes.has(key)) throw new Error('Duplicate workflow action ' + key);
      routes.set(key, route);
    }
  });
}
path('Module activation', 'Check the temple, requested service and dependencies. A different Ministry officer reviews the change.', ['Request or withdraw','module-request module-request-withdraw'], ['Ministry review','module-request-handle module-impact'], ['Decision','module-decision module-decide']);
path('Temple profile', 'Check the official names, temple identifier and location before publishing or restoring a profile.', ['Draft','identity-draft'], ['Submit','identity-submit'], ['Publication review','identity-decide identity-rollback']);
path('Staff access', 'Check the worker, role, location and dates. Each reviewer must use their own assignment.', ['Propose','roster-propose'], ['Confirm','roster-confirm roster-reroute'], ['Decision','roster-approve roster-reject']);
path('Access review', 'Compare the current assignment with the duties the worker still needs.', ['Start','access-review-start review-start'], ['Review','access-review-decide review-decide']);
path('Registry change', 'Check the temple and proposed values. The proposer cannot make the independent decision.', ['Propose','/v1/registry/changes /v1/registry/changes/withdraw'], ['Decision','/v1/registry/changes/approve /v1/registry/changes/reject']);
path('Department rules', 'Match the rule, effective date and authority reference to the issued order.', ['Proposal','rule-propose fv-rule-propose'], ['Review','rule-review fv-rule-review'], ['Decision','rule-decide fv-rule-decide']);
path('Temple policy', 'Compare the current policy with the proposed version and its effective date.', ['Propose','policy-propose-refund policy-propose-exception policy-propose-till'], ['Decision','policy-approve policy-reject']);
path('Counter setup', 'Check the station and printer identifiers. Test the assigned printer before issuing tickets.', ['Register counter','counter-register'], ['Register printer','printer-register'], ['Assign printer','printer-assign']);
path('Offering', 'Check the offering, effective price and approvals before opening slots.', ['Item','/v1/ticketing/items'], ['Price','/v1/ticketing/tariffs'], ['Rate review','/v1/ticketing/tariffs/approve'], ['Time slots','/v1/ticketing/slots']);
path('Cash handover', 'Count the cash at your assigned counter. Record any difference before the handover is accepted.', ['Issue or cancel float','till-issue till-cancel'], ['Count','till-accept'], ['Close shift','till-close'], ['Receive','till-receive'], ['Variance review if needed','till-decide']);
path('Reprint', 'Find the paid receipt and check the last print result. A reprint replaces the original ticket code.', ['Request','reprint-request slip-reprint-request'], ['Decision','reprint-approve reprint-reject slip-reprint-approve slip-reprint-reject'], ['Print if approved','reprint-print slip-reprint-print']);
path('Refund', 'Match the payment and refund amount. Check the last provider response before retrying.', ['Request','refund-request'], ['Decision','refund-approve refund-reject'], ['Payment if approved','refund-retry refund-pay amenity-refund-pay']);
path('Admission exception', 'Compare the scan time with the booked window. A held scan still needs a decision.', ['Review scan','exception-approve exception-reject'], ['Resolve held scan if needed','quarantine-resolve']);
path('Bank settlement', 'Compare the statement reference and amount with the movement before confirming or excluding a line.', ['Import','bank-import'], ['Match','bank-match bank-rematch bank-exclude'], ['Confirm','bank-confirm bank-reject']);
path('Donation', 'Match the receipt, fund and deposit reference. Check the remittance decision before closing the collection.', ['Receipt','donation-issue donation-print'], ['Deposit','remittance-record'], ['Review','remittance-accept remittance-reject']);
path('Receipt correction', 'Find the original receipt and check earlier corrections before replacing or voiding it.', ['Request','correction-reissue correction-void'], ['Decision','correction-approve correction-reject']);
path('Hundi', 'Check the box seal and opening reference. Confirm the witness status before finalising the count.', ['Open','box-open'], ['Count','hundi-count'], ['Witness','hundi-witness'], ['Finalise','hundi-finalize'], ['Deposit','hundi-remit']);
path('Valuables', 'Match the register entry to the item, custodian and latest valuation.', ['Custody','valuable-custody'], ['Value','valuable-value'], ['Verification','valuable-verify']);
path('Room setup', 'Check the facility, room capacity and nightly rate before making a room bookable.', ['Facility','facility-create'], ['Room type','roomtype-create roomtype-update'], ['Rooms','room-register']);
path('Rate', 'Compare the amount and effective date with the previous rate before reviewing the proposal.', ['Proposal','rate-propose'], ['Review','rate-approve rate-reject rate-decide']);
path('Stay', 'Check the guest, stay dates and booking status. Verify room readiness before check-in.', ['Booking','booking-create'], ['Check in','booking-checkin'], ['Check out','booking-checkout']);
path('Housekeeping', 'Match the task to the room. Cleaning must pass inspection before the room is released.', ['Assign','task-claim task-assign'], ['Start','task-start'], ['Clean','task-complete'], ['Inspect','task-pass task-fail'], ['Release','room-release']);
path('Meal service', 'Check the service date, remaining portions and coupon status before serving.', ['Issue coupon','coupon-issue'], ['Serve','coupon-serve coupon-fulfil']);
path('Kitchen', 'Compare the production plan with available ingredients. Reconcile waste and servings before closure.', ['Plan','plan-create'], ['Produce','batch-produce batch-waste'], ['Reconcile','plan-close']);
path('Supplies', 'Check the ingredient, unit and quantity. Only receive goods against an approved request.', ['Request','request-create'], ['Decision','request-approve request-reject'], ['Delivery','/v1/stores/receipts'], ['Kitchen issue','issue-record'], ['Confirm','issue-acknowledge']);
path('Purchase', 'Confirm budget and approval before ordering. Compare supplier quotations on the same quantities.', ['Request','indent-raise'], ['Review','indent-decide'], ['Quotes','quote-record'], ['Order','order-prepare'], ['Decision','order-decide']);
path('Invoice', 'Match the invoice with the order and accepted goods before releasing payment.', ['Record','invoice-record'], ['Review','invoice-decide'], ['Release if approved','invoice-release']);
path('Asset', 'Check the asset number, location and assigned custodian before verification.', ['Register','asset-register'], ['Custody','custody-assign'], ['Verify','asset-verify']);
path('Repair', 'Check the open work order, assigned worker and repair evidence before signing off.', ['Report','fault-report'], ['Assign','order-assign'], ['Repair','order-repair order-rework'], ['Sign off','order-sign-off']);
path('Property', 'Match the property and approved lease. Check the rent period and balance before recording payment.', ['Register','property-register'], ['Lease','lease-propose'], ['Decision','lease-approve lease-reject'], ['Rent due','demand-raise'], ['Receipt','/v1/estate/receipts']);
path('Complaint', 'Review the complaint, assigned officer, previous contact and response deadline.', ['Record','grievance-record'], ['Assign','grievance-assign'], ['Respond','grievance-respond grievance-note'], ['Resolve','grievance-resolve']);
path('Missing person', 'Check the report reference. Verify the handover before recording reunification or closing the report.', ['Report','missing-record'], ['Locate','missing-found'], ['Reunite','missing-reunite'], ['Close','missing-close']);
path('Ritual', 'Check the scheduled time, priest availability and qualification before recording the service.', ['Service profile','seva-profile'], ['Schedule or cancel','ritual-schedule ritual-reschedule ritual-cancel'], ['Assign priest','ritual-assign'], ['Record service','ritual-fulfil']);
path('Cleaning round', 'Check the area and approved checklist. Report missed items and verify follow-up work.', ['Schedule','sanitation-schedule sanitation-cancel sanitation-reopen'], ['Assign','sanitation-assign'], ['Submit','sanitation-submit'], ['Inspect','sanitation-inspect sanitation-reinspect']);
path('Festival', 'Confirm the festival dates, operating plan and approval before going live.', ['Plan','festival-create'], ['Submit','festival-submit'], ['Decision','festival-decide'], ['Go live','festival-live'], ['Close','festival-close']);
path('Incident', 'Check severity and immediate needs. Record what was done before resolving the incident.', ['Report','festival-incident-report'], ['Acknowledge','festival-incident-ack'], ['Resolve','festival-incident-resolve']);
path('Pilgrim service', 'Match the booking and service point before confirming completion.', ['Book or cancel','amenity-service-book amenity-booking-cancel'], ['Completion','amenity-service-complete']);
path('Item custody', 'Match the claim token and deposited item before returning it.', ['Deposit','amenity-deposit'], ['Return','amenity-return']);
path('Parking', 'Check the vehicle reference and entry time before recording exit.', ['Entry','amenity-park'], ['Exit','amenity-unpark']);
path('Heritage custody', 'Confirm the register entry, recipient and physical condition at each handover.', ['Request or cancel','heritage-issue-request heritage-issue-cancel'], ['Authorise','heritage-issue-authorise'], ['Hand over','heritage-issue-handover'], ['Acknowledge','heritage-issue-acknowledge'], ['Return','heritage-issue-return'], ['Receive','heritage-issue-receive']);
path('Heritage register', 'Match the item description and custody record to the valuation evidence.', ['Intake','heritage-intake'], ['Valuation','heritage-value heritage-revaluation-decide']);
path('Tender', 'Check the tender terms, approved value and closing date before moving to the next stage.', ['Draft','tender-create tender-revise'], ['Route','tender-route'], ['Sanction','tender-sanction'], ['Publish','tender-publish'], ['Open bids','tender-open'], ['Award','tender-award']);
path('Contract', 'Confirm the award reference and signed terms. Check outstanding work before closing.', ['Create','contract-create'], ['Accept','contract-accept'], ['Execute','contract-execute'], ['Complete','contract-complete'], ['Close','contract-close']);
path('Decision', 'Check the resolution text and voting window. Confirm the tally before signing.', ['Resolution','governance-resolution-new'], ['Vote','governance-vote'], ['Close vote','governance-close'], ['Sign','governance-sign']);
path('Government case', 'Check the case file, assigned authority and latest advice before recording a decision.', ['Open','governance-case-new governance-case-withdraw'], ['Route','governance-case-route'], ['Review','governance-case-review governance-case-advise'], ['Decide','governance-case-decide']);
path('Shift', 'Check the post, date and assigned staff. Confirm the actual times before saving attendance.', ['Schedule','staffing-shift-new'], ['Assign','staffing-assign'], ['Publish','staffing-publish'], ['Attendance','staffing-attendance staffing-attendance-correct']);
path('Payroll', 'Check the payroll period and attendance corrections before sending the approved version.', ['Prepare','staffing-payroll-new'], ['Decision','staffing-payroll-decide'], ['Export','payroll-send']);
path('Budget', 'Check the financial year and budget head before comparing approved amounts with actuals.', ['Propose','staffing-budget-new budget-record'], ['Decision','staffing-budget-decide budget-decide'], ['Actuals','staffing-budget-actual']);
path('Oversight', 'Check the flag, owner and deadline. Verify corrective evidence before closing.', ['Acknowledge','oversight-acknowledge'], ['Respond','oversight-respond'], ['Remediation','oversight-set-steps oversight-step-report'], ['Verify','oversight-close oversight-return']);
path('Visit', 'Confirm the temple and visit date. Record findings against the scheduled visit.', ['Schedule','oversight-visit-new'], ['Record findings','oversight-visit-record']);
path('Scholarship', 'Check eligibility and supporting documents. Confirm the award before disbursement.', ['Apply','application-create'], ['Verify','application-verify'], ['Decision','application-award application-decline'], ['Disburse if approved','application-disburse']);
path('Programme', 'Check hall availability, dates and payment status before confirming the programme.', ['Book','programme-book'], ['Payment','programme-payment'], ['Complete','programme-complete']);
path('Course', 'Check course dates, available places and enrolment before recording attendance.', ['Create','course-create'], ['Open','course-open'], ['Enrol','course-enrol'], ['Attendance','course-attendance'], ['Close','course-close']);
path('Publication', 'Check publication rights and expiry before clearance or withdrawal.', ['Create','publication-create'], ['Rights','publication-rights'], ['Review','publication-clear publication-reject publication-withdraw']);
path('Service closure', 'Check affected slots and bookings. Verify the closure status before reopening.', ['Propose','closure-propose closure-withdraw'], ['Confirm','closure-confirm'], ['Finish closure','closure-resume'], ['Reopen','closure-reopen closure-reopen-confirm']);
path('Evidence export', 'Check the authorised evidence scope and approval before downloading or revoking access.', ['Request','oversight-export-new export-request'], ['Decision','oversight-export-decide export-approve export-reject oversight-export-revoke']);

registerWorkflows(path);
workflowIndex.set('Module change', routeFor('guide-module-propose'));
export function routeFor(name, action) {
  if (/-module-(approve|propose|reject)$/.test(name)) {
    const index = name.endsWith('-propose') ? 0 : 1;
    const stages = ['Proposal','Independent decision'];
    return { name: 'Module change', stages, index, label: stages[index], hint: 'Check the temple and requested change. A different officer reviews the proposal.' };
  }
  return routes.get(action) ?? routes.get(name);
}

export function recovery(status, code) {
  if (status === 401) return 'Your session has ended. Sign in again and check the record before continuing.';
  if (/self_|independent|same_person|own_request/.test(code)) return 'A different authorised person must review this request. Share its reference with the reviewer.';
  if (status === 403) return 'Check your active assignment and scope. Use Who can help me? if another role needs to act.';
  if (status === 404 || status === 410) return 'Return to the list and check whether the record is still available for this assignment.';
  if (status === 409) return 'Check the latest record before retrying. Another action may have changed it.';
  if (status >= 500) return 'The result is uncertain. Check the record before trying again.';
  return 'Check the required fields and the current status. Your entries are still here.';
}

// Keep the next move separate from a decision. Following a shortcut focuses the
// existing form. It must never submit, change a value or choose approve/reject.
function element(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}
// Specialised forms retain their own submit handlers, including uploads and gate enrolment.
const controls = ['data-gate-enroll','data-gate-scan','data-gate-code-form','data-agent-code-form',
  'data-appraisal-details','data-media-upload','data-heritage-import','data-feed-register'];
const selector = ['data-drawer-form', ...controls].map(key => 'form[' + key + ']').join(',');
function available(root) {
  return [...root.querySelectorAll(selector)].filter(form =>
    !form.closest('[hidden],[inert],details:not([open])') &&
    (form.hasAttribute('data-appraisal-details') || form.querySelector('button[type=submit]:not(:disabled):not([hidden])')) &&
    form.getClientRects().length);
}
function labelOf(form) {
  const button = form.querySelector('button[type=submit]:not(:disabled):not([hidden])');
  return button?.textContent.trim().replace(/\s+/g, ' ').slice(0, 80) || 'Review form';
}
function goTo(form) {
  if (!form.isConnected || !form.getClientRects().length) return;
  const fields = [...form.querySelectorAll('input:not([type=hidden]),select,textarea')].filter(f =>
    !f.matches(':disabled') && !f.readOnly && f.getClientRects().length);
  const target = fields.find(f => !f.validity.valid) ?? fields[0] ?? form;
  if (target === form) form.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'center' });
}
function showRoute(parent, route) {
  const ol = element('ol', '', 'journey-path');
  ol.setAttribute('aria-label', route.name + ' · typical stages');
  for (const [i, text] of route.stages.entries()) {
    const item = element('li', text);
    if (i === route.index) item.setAttribute('aria-current', 'step');
    ol.append(item);
  }
  parent.append(ol);
}
function routeOf(form) {
  const route = routeFor(form.dataset.form ?? controls.find(key => form.hasAttribute(key)), form.getAttribute('action'));
  if (route) return route;
  const label = labelOf(form);
  return { name: label, stages: [label, 'Check the result'], index: 0, label };
}

function guidance(routes, label) {
  const details = element('details', '', 'journey-help');
  details.dataset.journey = '';
  details.append(element('summary', label));
  const shown = new Set();
  for (const route of routes) {
    const key = route.name + '|' + route.index;
    if (shown.has(key)) continue;
    shown.add(key);
    details.append(element('strong', route.name));
    showRoute(details, route);
    if (route.hint) details.append(element('p', route.hint));
    const handoff = handoffFor(route.name);
    if (handoff) details.append(element('p', handoff));
  }
  return details;
}

// Group repeated row controls once per table. Use a disclosure so the same
// explanation is available by touch, mouse and keyboard without adding a column.
export function guideWork(root) {
  if (!root || root.querySelector('[data-module-milestones]')) return;
  const body = root.querySelector('.drawer-body,[data-page-body]');
  if (!body) return;
  if (!body.dataset.journeyBound) {
    body.dataset.journeyBound = '1';
    body.addEventListener('toggle', event => {
      if (event.target.matches('details') && event.target.querySelector(selector)) guideWork(root);
    }, true);
    // Dedicated controls report failures outside the shared drawer submit handler.
    new MutationObserver(changes => {
      for (const field of new Set(changes.map(change => change.target))) {
        if (!field.matches?.('[data-form-error],[data-image-error],[data-step-up-error],[data-media-status],[data-import-status]')) continue;
        if (field.matches('[data-form-error]') && field.closest('[data-drawer-form]')) continue;
        if (field.nextElementSibling?.matches('[data-recovery]')) field.nextElementSibling.remove();
        const message = field.textContent.trim();
        if (!message || /^(Uploading…|No face check|Already cleared)/.test(message)) continue;
        const code = field.matches('[data-image-error]') ? 'attachment' : field.matches('[data-step-up-error]') ? 'face_check' : '';
        const status = /could not be confirmed/i.test(message) ? 0 : Number(field.dataset.failureStatus) || 400;
        field.after(resolutionForForm(field.closest('form') || field, status, code));
      }
    }).observe(body, { childList: true, subtree: true });
    // Gate enrolment becomes available after the device check.
    body.querySelectorAll('form[data-gate-enroll]').forEach(form =>
      new MutationObserver(() => guideWork(root)).observe(form, { attributes: true, attributeFilter: ['hidden'] }));
  }
  body.querySelectorAll('[data-journey]').forEach(el => el.remove());
  const all = available(body);
  const forms = all.filter(f => !f.closest('tr'));
  const tables = new Map();
  for (const form of all.filter(f => f.closest('tr'))) {
    const table = form.closest('table');
    const route = routeOf(form);
    if (!tables.has(table)) tables.set(table, []);
    tables.get(table).push(route);
    const button = form.querySelector('button[type=submit]:not(:disabled):not([hidden])');
    if (button && !button.hasAttribute('aria-description')) button.setAttribute('aria-description', route.hint || route.stages.join(' → '));
  }
  for (const [table, routes] of tables) {
    table?.before(guidance(routes, 'How to use ' + (table.caption?.textContent.trim() || 'this table')));
  }
  if (!forms.length) return;
  const choice = element('section', '', 'journey');
  choice.dataset.journey = '';
  choice.setAttribute('aria-label', 'Available work');
  const routes = forms.map(routeOf);
  const same = routes.every(r => r.name === routes[0].name && r.index === routes[0].index);
  const guided = body.querySelector('.work-guide,[data-setup-progress]');
  if (same && !guided) {
    showRoute(choice, routes[0]);
    const help = element('details', '', 'journey-help');
    help.append(element('summary', 'What needs to happen if I’m blocked?'));
    help.append(stepList(resolutionSteps(routes[0], 409, '', body.querySelector('.work-help p')?.textContent)));
    choice.append(help);
    if (routes[0].hint && !forms.some(f => f.dataset.specificHint))
      choice.append(element('p', routes[0].hint, 'task-intro'));
  } else if (guided) {
    choice.append(guidance(routes, 'How these actions work'));
  }
  const unique = new Map();
  for (const form of forms) {
    const label = labelOf(form);
    unique.set(label, unique.has(label) ? null : form);
  }
  // Never silently select the first of several identically labelled records.
  const targets = [...unique].filter(([, f]) => f);
  if (forms.length > 1 && targets.length > 1) {
    const details = element('details');
    details.append(element('summary', 'Find an action on this record'));
    for (const [label, form] of targets) {
      const link = element('button', 'Go to ' + label, 'btn-secondary');
      link.type = 'button';
      link.addEventListener('click', () => { details.open = false; goTo(form); });
      details.append(link);
    }
    choice.append(details);
  }
  if (choice.childElementCount) {
    if (guided) guided.after(choice);
    else body.prepend(choice);
  }
  if (!same && !guided) {
    const seen = new Set();
    for (const form of forms) {
      const route = routeOf(form);
      const key = route.name + '|' + route.index;
      if (seen.has(key)) continue;
      seen.add(key);
      const tip = form.previousElementSibling;
      (tip?.matches('.task-tip') ? tip : form).before(guidance([route], route.name + ' · ' + route.label));
    }
  }
}

const results = {
  'module-request': 'Request sent. The Ministry registry operator reviews it next.',
  'request-create': 'Purchase request recorded. A different approver reviews it next.',
  'indent-raise': 'Purchase request recorded. Check its approval status before gathering quotations.',
  'order-prepare': 'Order prepared. Check its approval before receiving goods.',
  'booking-checkout': 'Checkout recorded. Check room readiness before the next stay.',
  'task-complete': 'Cleaning recorded. The room still needs inspection.',
  'order-create': 'Order created. Wait for the payment result before issuing tickets.',
  'till-accept': 'Opening count recorded. Check that the till says Open before taking cash.',
  'till-receive': 'Handover recorded. Check the result. Finance reviews any dispute separately.',
  'till-issue': 'Opening cash issued. The cashier must count and accept it.',
  'till-close': 'Cash count submitted. A different person checks the handover.',
  'grievance-record': 'Complaint recorded. Check the reference and assigned officer.',
  'grievance-resolve': 'Resolution recorded. Check the response on the complaint.',
  'festival-submit': 'Festival plan submitted for review.',
  'staffing-payroll-new': 'Payroll proposal recorded. An independent officer must review it.',
  'ritual-schedule': 'Service scheduled. Check the priest assignment.',
  'fault-report': 'Fault recorded. Check who is assigned to the repair.',
  'sanitation-submit': 'Round submitted. Check the inspection status.',
  'governance-resolution-new': 'Resolution recorded. Check the voting status.',
  'lease-propose': 'Lease proposal saved. Check the approval before raising rent demands.',
  'tender-create': 'Draft saved. Review the details before routing the tender.',
  'hundi-count': 'Count saved. Check the witness status before finalising.',
  'oversight-step-report': 'Progress recorded. The reviewing officer verifies the evidence.',
  'reprint-request': 'Request saved. Wait for approval before printing a replacement.',
  'refund-request': 'Request recorded. Check the decision before taking further action.',
  '/v1/ticketing/tariffs': 'Price proposed. A different authorised person reviews it.',
};
export function outcome(name, action, result) {
  if (result.replayed) return 'This action was already recorded. Check the existing record.';
  if (result.error || result.ok === false || result.success === false || result.status === 'failed')
    return 'Check the result on the record before trying again.';
  if (Object.hasOwn(results, action)) return results[action];
  if (Object.hasOwn(results, name)) return results[name];
  const step = routeFor(name, action);
  if (!step) return 'Saved. Check the updated record.';
  return step.name + ' · ' + step.label + ' recorded. Check the updated status.';
}

// Only suggest a follow-up from the refreshed record. A typical stage is not
// proof that a role can act, or that an optional or destructive step is due.
export function nextOnRecord(root, name, action, result) {
  const step = routeFor(name, action);
  if (!step || result.replayed || result.error || result.ok === false || result.success === false || result.status === 'failed') return;
  if (/cancel|withdraw|revoke|decline|reject|failed|void|remove|decision|decide|disable|discard|override|dismiss|disposal|close|retire/.test((name ?? '') + ' ' + action)) return;
  const next = step.stages[step.index + 1];
  if (!next || /if |cancel|discard|withdraw|revoke|remove|restrict|retire|void|reject|dispos|reopen|end |replac|retry/i.test(next)) return;
  const body = root?.querySelector('.drawer-layer .drawer-body');
  if (!body || body.querySelector('.work-guide,[data-module-milestones]')) return;
  const matches = available(body).filter(form => {
    if (form.closest('tr')) return false;
    const candidate = routeOf(form);
    return candidate.name === step.name && candidate.index === step.index + 1;
  });
  if (matches.length !== 1) return;
  const form = matches[0];
  if (/cancel|withdraw|revoke|reject|decline|void|delete|remove|close|disable|discard|end |terminate|retire|dispose|reopen/i.test(labelOf(form))) return;
  const link = element('button', 'Go to ' + labelOf(form), 'btn-secondary');
  link.type = 'button';
  link.addEventListener('click', () => goTo(form));
  const panel = element('div', '', 'task-tip');
  panel.setAttribute('role', 'status');
  panel.append(element('span', 'Available on this record'), link);
  body.prepend(panel);
}

// Only a digest of a server-rendered link survives navigation. A shortcut must
// match a link the current assignment can still see. No field values or record
// URLs are written to storage or used to reconstruct a navigation target.
export function journeyMemory(scope, storage, digest) {
  const key = 'myp-work-v1:' + scope;
  let serial = 0;
  async function remember(href) {
    const version = ++serial;
    const stamp = await digest(href);
    if (version === serial) storage.setItem(key, stamp);
  }
  async function match(links) {
    const stamp = storage.getItem(key);
    if (!stamp) return;
    const candidates = [...new Set(links)];
    for (let i = 0; i < candidates.length; i += 32) {
      if (storage.getItem(key) !== stamp) return;
      const group = candidates.slice(i, i + 32);
      const hashes = await Promise.all(group.map(digest));
      const hit = hashes.indexOf(stamp);
      if (hit >= 0 && storage.getItem(key) === stamp) return group[hit];
    }
  }
  return { remember, match, clear() { serial++; storage.removeItem(key); } };
}

export function resumeWork() {
  const scope = document.querySelector('meta[name=work-scope]')?.content;
  if (!scope || !globalThis.crypto?.subtle) return;
  let store;
  try { store = window.sessionStorage; } catch { return; }
  const encoder = new TextEncoder();
  const digest = async text => {
    const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(scope + '|' + text));
    return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
  };
  const entries = new Map();
  const memory = key => {
    if (!entries.has(key)) entries.set(key, journeyMemory(scope + ':' + key, store, digest));
    return entries.get(key);
  };
  const area = url => new URL(url, location.href).pathname.split('/').slice(0, 3).join('/');
  const live = () => [...document.querySelectorAll('main#main a[href]')].filter(a =>
    a.origin === location.origin && !a.closest('[data-resume-work]') &&
    (a.matches('[data-opens-drawer]') || a.closest('tbody,.thread-step')) &&
    !a.hasAttribute('download') && !a.target && /^\/(temple|ministry|audit)\//.test(a.pathname));
  let generation = 0;
  async function update() {
    const version = ++generation;
    const main = document.querySelector('main#main');
    main?.querySelector('[data-resume-work]')?.remove();
    if (!main || main.querySelector('[data-module-milestones],.resume-sale')) return;
    const links = live();
    const home = /^\/(temple|ministry)$/.test(location.pathname);
    const db = memory(home ? 'home' : area(location.href));
    const href = await db.match(links.map(a => a.href));
    let source = links.find(a => a.href === href);
    let moduleLabel;
    if (home && !source) {
      const commands = JSON.parse(document.getElementById('app-commands')?.textContent || '[]');
      const pages = commands.filter(c => c.href.startsWith(location.pathname + '/') && c.href === area(c.href));
      const path = await memory('workspace').match(pages.map(c => c.href));
      const page = pages.find(c => c.href === path);
      if (page) {
        moduleLabel = page.label;
        source = [...document.querySelectorAll('a[href]')].find(a => a.href === location.origin + page.href);
      }
    }
    if (!source?.isConnected || version !== generation || href === location.href) return;
    const banner = element('div', '', 'resume-sale');
    banner.dataset.resumeWork = '';
    const link = element('a', moduleLabel ? 'Continue in ' + moduleLabel : 'Return to last record');
    link.href = source.href;
    if (source.hasAttribute('data-opens-drawer')) link.dataset.opensDrawer = '';
    banner.append(link, element('span', moduleLabel ? 'Last workspace in this tab.' : 'Opens the saved record. Unsaved edits are not restored.'));
    const dismiss = element('button', 'Dismiss', 'btn-secondary');
    dismiss.type = 'button';
    dismiss.onclick = () => { banner.remove(); try { db.clear(); if (home) memory('workspace').clear(); } catch {} };
    banner.append(dismiss);
    const target = main.querySelector('.page-body,.overview-actions,.thread-group');
    if (target?.matches('.page-body')) target.prepend(banner);
    else if (target) target.before(banner);
    else main.prepend(banner);
  }
  const refresh = () => update().catch(() => {});
  const record = (href, fromDrawer = false) => {
    const url = new URL(href, location.href);
    if (url.origin !== location.origin || !/^\/(temple|ministry|audit)\/[^/]+\/./.test(url.pathname)) return;
    if (!fromDrawer && !live().some(a => a.href === url.href)) return;
    if (/\/(new|create|setup|new-[^/]+)\/?$/.test(url.pathname)) return;
    // A newly saved record may only appear on the list after the drawer closes.
    const key = area(url.href);
    Promise.all([memory(key).remember(url.href), memory('home').remember(url.href),
      memory('workspace').remember(key)]).then(refresh).catch(() => {});
  };
  document.addEventListener('myp:record-open', e => record(e.detail, true));
  window.addEventListener('popstate', refresh);
  document.addEventListener('myp:main-updated', refresh);
  document.addEventListener('myp:record-closed', () => queueMicrotask(refresh));
  document.addEventListener('click', e => {
    const a = e.target.closest?.('main#main a[href]');
    if (a && !e.defaultPrevented && !a.hasAttribute('data-opens-drawer') && !e.ctrlKey && !e.metaKey && !e.shiftKey) record(a.href);
  });
  refresh();
}

// Flash only static confirmation text on a full navigation, never the response,
// record, entered fields or destination URL. Role changes rotate the scope.
function noticeKey() {
  const id = document.querySelector('meta[name=work-scope]')?.content;
  return id && 'myp-notice:' + id;
}
export function rememberOutcome(target, message) {
  try {
    const key = noticeKey();
    if (key && target.origin === location.origin && /^\/(temple|ministry|audit)(\/|$)/.test(target.pathname))
      sessionStorage.setItem(key, JSON.stringify({ message, at: Date.now(), area: target.pathname.split('/')[2] }));
  } catch { /* storage is optional */ }
}
export function takeOutcome() {
  try {
    const key = noticeKey();
    if (!key) return;
    const raw = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    const item = raw && JSON.parse(raw);
    if (item && item.area === location.pathname.split('/')[2] && Date.now() - item.at < 15000 && typeof item.message === 'string')
      return item.message;
  } catch { /* ignore stale or unavailable storage */ }
}

// Each action inherits its own workflow's checks. A refusal overrides the usual
// path when retrying would be unsafe or someone else must act first.
export function resolutionSteps(route, status, code = '', contact = '') {
  const check = route?.hint || 'Check the selected record, location and current status.';
  const help = contact || 'If you are still blocked, give your supervisor the record reference and the message shown here.';
  const handoff = handoffFor(route?.name) || help;
  const resume = 'Reopen the record and confirm the change before continuing.';
  if (status === 401) return ['Sign in again and select the same role and location.', 'Find the record and check whether the action was saved before repeating it.'];
  if (status >= 500 || status === 0) return ['Do not submit again yet. Check the latest record or receipt for this attempt.', 'If the result is unclear, ask for confirmation using the reference and time.', help];
  if (code === 'attachment') return ['Check whether the image is already attached before uploading again.', 'Choose a supported image within the size limit and check the preview before saving.', help];
  if (code === 'face_check') return ['Allow camera access and make sure your face is clearly visible.', 'If the check still fails, ask your supervisor to verify your enrolment before continuing.', help];
  if (code === 'till_not_open' || code === 'till_already_live') return [
    'Open Cash tills and check the cashier, counter and status. Do not take cash yet.',
    'If Closing, a different Ticketing Supervisor must receive the cash first. If no till is assigned, ask the supervisor to issue opening cash.',
    'Count the opening cash and select Accept float. Continue when your till says Open.', help];
  if (/self_|independent|same_person|own_request/.test(code)) return [
    'Give the record reference to another authorised reviewer. Switching your own role does not make you an independent reviewer.',
    'Wait for their decision and check the updated status before continuing.', help];
  if (/module_not_active|module_inactive|module_closed|not_activated|module_not_open|dependency|dependencies/.test(code)) return [
    'Open the module’s Milestones and find the first unfinished requirement.',
    'Follow the action marked Your part or ask the person listed under Who acts to finish it.',
    'Return when the required steps are complete.', help];
  if (status === 403 || /permission|assignment|jurisdiction|station_required/.test(code)) return [
    'Open My assignment and check the role, location and scope for this task.',
    'If the assignment is correct, ask the person responsible for access to verify your permission. Share the task and the error message.', help];
  if (status === 404 || status === 410) return ['Return to the module list and check your active assignment and filters.', 'Find the current record by its reference before creating a replacement.', help];
  if (/^rooms?_not_ready|housekeeping_required/.test(code)) return [
    'Check the stay dates and available rooms in Accommodation.',
    'Housekeeping must clean the room. An inspector must pass it and the room must be released as Ready.',
    'Refresh availability and select a ready room before checking in.', help];
  if (/^slot_(ended|closed|sold_out|started)|hold_not_active|hold_expired/.test(code)) return [
    'Check the original booking and payment status. If already paid, use the receipt instead of collecting again.',
    'For an unpaid reservation, check remaining capacity and choose another available time or quantity.', help];
  if (/qc_hold|qc_failed|insufficient_stock|insufficient_stores_stock|insufficient_spares/.test(code)) return [
    'Check the store, lot, available balance and quality status.',
    'Ask the storekeeper to verify the receipt and any inspection hold. Only use released stock.',
    'Check the available quantity again before recording an issue.', help];
  if (/step_up|face_required|liveness|photo_required/.test(code)) return [
    'Check the assigned counter and camera access. Complete the required verification on this record.',
    'Check the last result before trying the action again.', help];
  if (/duplicate|already_|_exists|key_reused|replay/.test(code)) return [
    'Find the original record by its reference. Compare its details and latest status.',
    'Continue from the existing record if it matches. Do not create a second copy.', help];
  if (/approval|not_approved|pending_review|pending_decision|not_signed_off/.test(code)) return [
    check, 'Find the pending request and give its reference to the authorised reviewer. Check the decision and effective date before continuing.', help];
  if (status === 409 || /stale|conflict|changed|locked/.test(code)) return [
    check, 'Keep a note of any unsaved changes. Reopen the record and check whether another person has already completed this step.',
    handoff, 'Continue only if the action is still available and needed.', ...(contact ? [contact] : [])];
  if (status === 400 || status === 422) return [check, 'Correct the highlighted entry or the value named in the message. Check the other fields before submitting again.'];
  return [check, handoff, ...(contact ? [contact] : []), resume];
}

function stepList(steps) {
  const list = element('ol');
  for (const step of new Set(steps)) list.append(element('li', step));
  return list;
}

export function resolutionForForm(form, status, code) {
  const contact = form.closest('.drawer-body,[data-page-body]')?.querySelector('.work-help p')?.textContent;
  const panel = element('div', '', 'resolution');
  panel.dataset.recovery = '';
  panel.append(element('b', 'What needs to happen'));
  panel.append(stepList(resolutionSteps(routeOf(form), status, code, contact)));
  return panel;
}

// A blocked cash method must leave other tenders usable. The server checks
// the till again on submission in case it changed while the sale was open.
export function syncCash(form) {
  const panel = form.querySelector('[data-cash-block]');
  if (!panel) return false;
  const blocked = form.elements.namedItem('tender')?.value === 'cash';
  panel.hidden = !blocked;
  const submit = form.querySelector('button[type=submit]');
  if (submit && !submit.hasAttribute('aria-busy')) submit.disabled = blocked;
  return blocked;
}
