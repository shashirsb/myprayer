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
path('Module activation', 'The module administrator asks, the Executive Officer approves, then the District Commissioner approves and the module opens or closes.', ['Request or withdraw','module-request module-request-withdraw module-open-request module-close-request'], ['Executive Officer approves','module-request-eo-approve module-request-eo-back'], ['Ministry review','module-request-handle module-impact'], ['Decision','module-decision module-decide']);
path('Temple profile', 'Check the official names, temple identifier and location before publishing or restoring a profile.', ['Draft','identity-draft /v1/temple-identity/logo'], ['Submit','identity-submit'], ['Publication review','identity-decide identity-rollback']);
path('Workflow verification','If you hold both duties, submission goes directly to the Executive Officer. Mandatory checks still apply.', ['Find the request',''],['Check details','workflow-verify'],['Decide','']);
path('Users and roles', 'Users & Roles → Add a person, or Change roles on a person. Ticking a role asks the Executive Officer; unticking ends it at once. What the Executive Officer changes works at once.', ['Add or change','user-add user-roles user-remove user-bring transfer-offer transfer-withdraw transfer-accept transfer-reject'], ['Sign-in help','user-reset user-suspend user-reinstate seat-suspend seat-reinstate'], ['EO approval','user-approve user-return']);
path('Staff access', 'Staff and roster → Add a staff member → Create account. In People added, choose Propose a role. Select the counter when proposing a cashier assignment. Leave Ministry review off unless required. After verification the Executive Officer approves. If selected, the District Commissioner then decides under Ministry → Staff approvals.', ['Add the person','staff-add officer-person-add staff-enrollment'], ['Propose','roster-propose'], ['Confirm','roster-confirm roster-reroute'], ['EO approval','roster-approve roster-reject roster-return'], ['Ministry if required','first-hire-approve first-hire-reject']);
path('Access review', 'Compare the current assignment with the duties the worker still needs.', ['Start','access-review-start review-start'], ['Review','access-review-decide review-decide']);
path('Registry change', 'Check the temple and proposed values. With more than one Ministry officer a different officer decides; while the District Commissioner is the only Ministry officer he decides his own requests, and both steps are recorded.', ['Propose','/v1/registry/changes /v1/registry/changes/withdraw /v1/registry/amendments'], ['Decision','/v1/registry/changes/approve /v1/registry/changes/reject /v1/registry/amendments/return']);
path('Department rules', 'Match the rule, effective date and authority reference to the issued order.', ['Proposal','rule-propose fv-rule-propose'], ['Review','rule-review fv-rule-review'], ['Decision','rule-decide fv-rule-decide']);
path('UPI payment set-up', 'Use the temple’s own Razorpay account. The Executive Officer enters test keys and a different authorised person approves; secrets are never shown again.', ['Propose','upi-propose'], ['Test connection','upi-test-pending upi-test-active'], ['Decision','upi-decide']);
path('Collection report', 'Reports and analytics: choose the module, its transaction types and the dates. The summary gives the first and last number, the count and the total for each type; download the PDF to print and sign.', ['Choose module and dates',''], ['Check the totals',''], ['Download PDF or CSV','']);
path('Temple policy', 'Compare the current policy with the proposed version and its effective date.', ['Propose','policy-propose-refund policy-propose-exception policy-propose-till'], ['Decision','policy-approve policy-reject']);
path('Counter setup', 'Check the station and printer identifiers. Test the assigned printer before issuing tickets.', ['Register counter','counter-register counter-create counter-assign'], ['Register printer','printer-register'], ['Assign printer','printer-assign'], ['Assign tickets','counter-offerings']);
path('Offering', 'Check the offering, effective price and approvals before opening slots.', ['Item','/v1/ticketing/items'], ['Price','/v1/ticketing/tariffs'], ['Rate review','/v1/ticketing/tariffs/approve'], ['Submit offering','/v1/catalogue/offerings/submit'], ['Ministry decision','/v1/catalogue/offerings/review'], ['Time slots','/v1/ticketing/slots']);
path('Cash handover', 'Count the cash at your assigned counter. Record any difference before the handover is accepted.', ['Request opening cash','till-request'], ['Issue or cancel float','till-issue till-cancel'], ['Count','till-accept'], ['Close shift','till-close counter-close'], ['Receive','till-receive handover-receive'], ['Variance review if needed','till-decide']);
path('Reprint', 'Find the paid receipt and check the last print result. A reprint replaces the original ticket code.', ['Request','reprint-request slip-reprint-request'], ['Decision','reprint-approve reprint-reject slip-reprint-approve slip-reprint-reject'], ['Print if approved','reprint-print slip-reprint-print']);
path('Refund', 'Match the payment and refund amount. Every refund needs a finance check and then the Executive Officer’s final approval. Check the last provider response before retrying.', ['Request','refund-request'], ['Finance check','hospitality-refund-check refund-approval-check'], ['Decision','refund-approve refund-reject hospitality-refund-approve hospitality-refund-reject refund-approval-approve refund-approval-reject'], ['Payment if approved','refund-retry refund-pay amenity-refund-pay']);
path('Admission exception', 'Compare the scan time with the booked window. A held scan still needs a decision.', ['Review scan','exception-approve exception-reject'], ['Resolve held scan if needed','quarantine-resolve']);
path('Bank settlement', 'Compare the statement reference and amount with the movement before confirming or excluding a line.', ['Import','bank-import'], ['Match','bank-match bank-rematch bank-exclude'], ['Confirm','bank-confirm bank-reject']);
path('Donation', 'Match the receipt, fund and deposit reference. Check the remittance decision before closing the collection.', ['Receipt','donation-issue donation-print'], ['Deposit','remittance-record'], ['Review','remittance-accept remittance-reject']);
path('Receipt correction', 'Find the original receipt and check earlier corrections before replacing or voiding it.', ['Request','correction-reissue correction-void return-request'], ['Decision','correction-approve correction-reject return-link']);
path('Hundi', 'Check the box seal and opening reference. Confirm the witness status before finalising the count.', ['Open','box-open schedule-propose banking-propose schedule-approve schedule-reject'], ['Count','hundi-count'], ['Witness','hundi-witness'], ['Finalise','hundi-finalize'], ['Deposit','hundi-remit']);
path('Valuables', 'Match the register entry to the item, custodian and latest valuation.', ['Custody','valuable-custody'], ['Value','valuable-value'], ['Verification','valuable-verify']);
path('Room setup', 'Check the facility, room capacity and nightly rate before making a room bookable.', ['Facility','facility-create'], ['Room type','roomtype-create roomtype-update'], ['Rooms','room-register']);
path('Rate', 'Compare the amount and effective date with the previous rate before reviewing the proposal.', ['Proposal','rate-propose'], ['Review','rate-approve rate-reject rate-decide']);
path('Stay', 'Check the guest, stay dates and booking status. Verify room readiness before check-in.', ['Booking','booking-create'], ['Check in','booking-checkin'], ['Check out','booking-checkout']);
path('Housekeeping', 'Match the task to the room. Cleaning must pass inspection before the room is released.', ['Assign','task-claim task-assign'], ['Start','task-start'], ['Clean','task-complete'], ['Inspect','task-pass task-fail'], ['Release','room-release']);
path('Meal service', 'Check the service date, remaining portions and coupon status before serving.', ['Issue coupon','coupon-issue'], ['Serve','coupon-serve coupon-fulfil']);
path('Kitchen', 'Compare the production plan with available ingredients. Reconcile waste and servings before closure.', ['Plan','plan-create'], ['Produce','batch-produce batch-waste'], ['Reconcile','plan-close']);
path('Supplies', 'Check the item, unit and quantity. Only receive goods against an approved request.', ['Request','request-create'], ['Decision','request-approve request-reject'], ['Delivery','/v1/stores/receipts'], ['Send or hand out','issue-record goods-handout'], ['Confirm','issue-acknowledge']);
path('Purchase', 'Confirm budget and approval before ordering. Compare supplier quotations on the same quantities.', ['Request','indent-raise'], ['Review','indent-decide'], ['Quotes','quote-record quotation-attach /v1/procurement/quotation-file'], ['Order','order-prepare'], ['Decision','order-decide']);
path('Invoice', 'Match the invoice with the order and accepted goods before releasing payment.', ['Record','invoice-record'], ['Review','invoice-decide /v1/procurement/invoices/exceptions/decide'], ['Release if approved','invoice-release']);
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
path('Heritage gift', 'Match the gift lot to the donor, the receipt reference and each item before moving the lot into the register.', ['Record','heritage-gift'], ['Move into register','heritage-gift-transfer']);
path('Heritage hold', 'Check why the item is held. Only a different authoriser lifts the hold.', ['Suspend','heritage-suspend'], ['Reinstate','heritage-reinstate']);
path('Heritage restoration', 'Check the conservator, the Procurement reference and the condition before and after the work.', ['Propose','heritage-restoration-propose'], ['Decision','heritage-restoration-decide'], ['Start','heritage-restoration-start'], ['Complete','heritage-restoration-complete'], ['Verify','heritage-restoration-verify']);
path('Heritage custodian change', 'Check every item held by the outgoing custodian and who accepts each one.', ['Replace','heritage-custodian-replace'], ['Accept each item','heritage-transfer-accept']);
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
  if (form.dataset.form === 'slip-reprint-request') return {name:'Printed slip',index:1,label:'Request reprint',stages:['Print','Request reprint','Approve a reprint']};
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
  if (!root) return;
  const body = root.querySelector('.drawer-body,[data-page-body]');
  if (!body) return;
  // Accommodation pages (src/accommodation-pages.ts) name each step and person themselves; no generic journey help is added.
  if (body.querySelector('.acc-page')) return;
  void approvalHelp(body);
  if (root.querySelector('[data-module-milestones]')) return;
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
        if(field.dataset.cameraMessage) continue;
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
  'staff-enrollment': 'Photo enrollment recorded. The person can now sign in once a role is approved.',
  'staff-add': 'Person added. They cannot open anything yet. Next: choose their role.',
  'officer-person-add': 'Person added. Next: enter their sign-in name as the nominee and submit the nomination.',
  'first-hire-approve': 'Ministry approved. The role is active for that person now.',
  'first-hire-reject': 'Ministry declined. The temple can propose again.',
  'module-request': 'Request sent. The Ministry decides next; you will see the answer on this page.',
  'module-open-request': 'Request sent to the Executive Officer. The District Commissioner decides after the EO approves.',
  'module-close-request': 'Request sent to the Executive Officer. The District Commissioner decides after the EO approves.',
  'module-request-eo-approve': 'Approved and sent to the District Commissioner.',
  'module-request-eo-back': 'Sent back to the administrator with your note.',
  'counter-create': 'Counter created.',
  'counter-assign': 'Worker put on the counter. They sign in again to sell there.',
  'counter-remove': 'Counter removed. It no longer appears in any list; past sales keep its name.',
  'printer-remove': 'Printer removed. It no longer appears in any list; tickets already printed keep its name.',
  'counter-close': 'Counter closed. Hand the cash to the e-ticket administrator, who counts it again.',
  'handover-receive': 'Count recorded. A matching count closes the day; a difference goes to the EO.',
  'module-request-approve': 'Approved. The module is open at the temple now.',
  'request-create': 'Purchase request recorded. A different approver reviews it next.',
  'indent-raise': 'Purchase request recorded. Check its approval status before gathering quotations.',
  'order-prepare': 'Order prepared. Check its approval before receiving goods.',
  'booking-checkout': 'Checkout recorded. Check room readiness before the next stay.',
  'task-complete': 'Cleaning recorded. The room still needs inspection.',
  'order-create': 'Waiting for payment. Issue tickets only after payment is confirmed.',
  'till-request': 'Opening cash requested. The Ticketing Supervisor can now review it. Count the change when you receive it.',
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
  '/v1/ticketing/tariffs/approve': 'Tariff approved. This decision covers the price only. Check the offering status for the next step.',
  '/v1/catalogue/offerings/submit': 'Offering sent to the Ministry. The Catalogue Reviewer can now decide it in the review queue.',
  '/v1/temple-identity/logo': 'Temple logo saved. Receipts and records now print it.',
  '/v1/ticketing/tariffs': 'Price proposed. An independent Appointed Administrator reviews it. See Next step for the contact.',
};
export function outcome(name, action, result) {
  if (result.replayed) return 'This action was already recorded. Check the existing record.';
  if (name === 'hundi-count' && result.opening?.status === 'counting' && result.opening.draft) return 'Draft saved. You can close the drawer and carry on later with Continue the count.';
  if (result.error || result.ok === false || result.success === false || result.status === 'failed')
    return 'Check the result on the record before trying again.';
  if (name === 'issue-acknowledge' && result.issue?.ack) {
    const {ack, quantity} = result.issue;
    if (ack.matches === true && Number.isFinite(quantity) && ack.receivedQty === quantity)
      return 'Closed — Successfully. The kitchen received the full quantity. No further action is needed.';
    if (ack.matches === false) return 'Discrepancy — Review required. Check the shortage with Stores.';
  }
  if (['roster-propose', 'roster-confirm', 'roster-reroute'].includes(name)) {
    if (result.state === 'proposed') return 'Sent for a check. Another access administrator checks it next; the request card names them.';
    if (result.state === 'confirmed') return 'Checked. It now waits for the Executive Officer; the request card names them.';
    if (result.state === 'exception') return 'No eligible Executive Officer is available. Check the approval assignment before re-routing.';
  }
  if (name === 'user-add' || name === 'user-roles') {
    const asked = [result.state, ...(result.added ?? []).map(r => r.state)].filter(Boolean);
    const lead = name === 'user-add' ? 'Person added.' : 'Changes recorded.';
    if (!asked.length) return lead + (result.removed ? ' Removed roles stopped now.' : ' Add a role when you are ready.');
    if (asked.every(s => s === 'approved')) return lead + ' The roles work now.';
    return lead + (result.removed ? ' Removed roles stopped now.' : '') + ' New roles wait for the Executive Officer; this page shows Waiting for the EO.';
  }
  if (name === 'user-reset') return 'New temporary password set. The person was signed out. It works once, for 24 hours.';
  if (name === 'user-suspend') return 'Suspended. The person was signed out and cannot sign in until reinstated.';
  if (name === 'user-reinstate') return 'Reinstated. The person can sign in again.';
  if (name === 'user-bring') return 'Request sent. The person keeps their own account and other temples; the roles here wait for the Executive Officer.';
  if (name === 'seat-suspend') return 'That role is paused. The person keeps their other roles and temples.';
  if (name === 'transfer-offer') return 'Offered. Nothing changes until the other temple accepts; the offer has a reference you can follow here.';
  if (name === 'transfer-withdraw') return 'Offer withdrawn.';
  if (name === 'transfer-accept') return 'Accepted. The person now works here and has left the other temple.';
  if (name === 'transfer-reject') return 'Rejected. Nothing changed for the person.';
  if (name === 'seat-reinstate') return 'That role works again.';
  if (name === 'user-remove') return 'Person removed. Every role ended and they were signed out. Their history stays.';
  if (name === 'user-approve' && result.state === 'approved') return 'Approved. The role works from their next sign-in.';
  if (name === 'user-approve' && result.state === 'ministry') return 'Approved. The District Commissioner decides next.';
  if (name === 'user-return') return 'Sent back with your note. The role stays off until it is asked again.';
  if (name === 'roster-approve' && result.state === 'ministry') return 'Executive Officer approved. Access is pending the District Commissioner’s decision.';
  if (name === 'roster-approve' && result.state === 'approved') return 'Executive Officer approved. The role is now active.';
  if (name === 'roster-return' && result.state === 'returned') return 'Returned for correction. The role remains inactive.';
  if (action === '/v1/ticketing/tariffs') {
    const tariff = result.tariff ?? result;
    if (tariff.awaitingVerification) return 'Price proposed. The Workflow Verifier checks it before the Executive Officer decides.';
    if (tariff.approverRole === 'executive-officer') return 'Price proposed. The Executive Officer reviews it. See Next step for the contact.';
  }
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
    const target = main.querySelector('.page-body,.today-cols,.overview-actions');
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
  if (code === 'workflow_verification_required') return ['This request needs verification before the Executive Officer can decide.', 'Ask a Workflow Verifier to open Verification queue and check the request. Then refresh this record.', help];
  if (code === 'workflow_review_changed') return ['Someone already checked this request or the details changed.', 'Refresh the verification queue before continuing.', help];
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

// Read-only contacts. Never infer a specific pending decision from a badge or
// award authority based on a role. The service decides against the actual record.
export async function reviewDirectory(group, signal) {
  const scope = document.querySelector('meta[name=work-scope]')?.content;
  const response = await fetch('/v1/guide-roles?' + new URLSearchParams({group,reviews:'1'}),
    {headers:{'x-work-scope':scope || ''},cache:'no-store',signal});
  if (!response.ok || scope !== document.querySelector('meta[name=work-scope]')?.content) throw Error(String(response.status));
  return (await response.json()).stages;
}

export function reviewPeople(stage, independent = false) {
  const box = element('div','','approval-people');
  for (const {role, ministry, contacts} of stage.reviewers) {
    const person = element('div','','approval-contact');
    const title = role.replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
    person.append(element('strong',title + (ministry ? ' · Ministry' : '')));
    const others = contacts.filter(p=>!independent || !p.you);
    for (const p of others) {
      person.append(element('small',[p.name,p.login].filter(Boolean).join(' · ') + (p.you ? ' (you)' : '')));
    }
    if (!others.length) person.append(element('small', ministry ? 'Contact the Ministry office for this jurisdiction.' :
      'Ask the Access Administrator to confirm who is assigned.'));
    box.append(person);
  }
  return box;
}

// Only carry a workflow and stage across navigation. No record data, names or usernames.
export function rememberReview(form, result) {
  if (result.replayed || result.error || result.ok === false || result.success === false || result.status === 'failed') return;
  const route = routeOf(form);
  const action = (form.dataset.form || '') + ' ' + form.getAttribute('action');
  if (!workflowIndex.has(route.name)) return;
  const stop=/withdraw|reject|cancel|discard|decline|revoke|remove|void|delete|fail/.test(action);
  try {
    const key = noticeKey();
    if (!key) return;
    const saved=JSON.stringify({name:route.name,index:route.index,at:Date.now(),stop});
    sessionStorage.setItem(key+'-saved-stage',saved);
    if (!stop) sessionStorage.setItem(key+'-review',saved);
    else sessionStorage.removeItem(key+'-review');
  } catch { /* optional */ }
}
// A one-time confirmation for the action just submitted. Never bind this to a
// different row, infer an approval, or mark following stages complete.
export function takeSavedStage(names) {
  try {
    const key=noticeKey();
    if (!key) return;
    const raw=sessionStorage.getItem(key+'-saved-stage');
    if (!raw) return;
    sessionStorage.removeItem(key+'-saved-stage');
    const saved=JSON.parse(raw);
    if (!names.includes(saved.name) || Date.now()-saved.at>15000 || Date.now()<saved.at) return;
    const stage=workflowIndex.get(saved.name)?.stages[saved.index];
    if (stage) return {name:saved.name,stage,index:saved.index,stop:saved.stop};
  } catch { /* optional */ }
}
function recentReview(stages) {
  try {
    const key = noticeKey();
    if (!key) return;
    const saved = JSON.parse(sessionStorage.getItem(key+'-review') || 'null');
    if (!saved || Date.now()-saved.at>15000) return;
    const stage = stages.find(s=>s.workflow===saved.name && s.index===saved.index+1);
    if (stage) sessionStorage.removeItem(key+'-review');
    return stage;
  } catch { return; }
}

// Prefer a named workflow over a broad module. Never choose between unrelated
// approvals using the amount, free text or the order of roles on screen.
export function reviewOptions(stages, heading, nearby) {
  const words = heading.toLowerCase().replace(/[^a-z0-9 ]/g,' ').split(/ +/).map(w=>w.replace(/s$/,'')).join(' ');
  const alias = /purchase request/.test(words) ? 'Supplies' : /purchase order/.test(words) ? 'Purchase' :
    /reprint/.test(words) && stages.some(s=>s.workflow==='Printed slip') ? 'Printed slip' : '';
  const named = stages.filter(s=>alias ? s.workflow===alias :
    (' '+words+' ').includes(' '+s.workflow.toLowerCase().replace(/s$/,'')+' '));
  if (alias==='Purchase' && named.some(s=>s.label==='Decision')) return named.filter(s=>s.label==='Decision');
  const local = stages.filter(s=>nearby.includes(s.workflow));
  return named.length ? named : local.length ? local : stages;
}

export function waitingForReview(value) {
  const text = value.trim().replace(/\s+/g,' ');
  if (/\b(?:no|zero|0) (?:items? )?(?:pending|awaiting)\b/i.test(text)) return false;
  return /^(pending|submitted)$|\b(?:awaiting (?:a |an )?(?:decision|approval|review)|pending (?:approval|review|decision)|submitted for review|needs approval|awaiting [\w -]{1,40} approval)\b/i.test(text);
}

async function approvalHelp(body) {
  const nav = document.querySelector('#sidebar [data-nav-group] a[aria-current=page]')?.closest('[data-nav-group]') ??
    document.querySelector('#sidebar [data-nav-group][open]');
  if (!nav || body.dataset.approvalBound) return;
  body.dataset.approvalBound = '1';
  const panel = element('details','','approval-help');
  const title = element('summary','Who can approve or review?');
  panel.append(title);
  try {
    const stages = await reviewDirectory(nav.dataset.navGroup);
    if (!body.isConnected || !stages.length) return;
    const forms = [...body.querySelectorAll(selector)];
    const routes = forms.map(routeOf);
    const matches = stages.filter(s=>routes.some(r=>r.name===s.workflow));
    const list = element('div','','approval-grid');
    const show = selected => {
      list.replaceChildren();
      for (const stage of selected) {
        const card = element('div');
        card.append(element('b',stage.workflow + ' · ' + stage.label),reviewPeople(stage));
        list.append(card);
      }
    };
    panel.append(element('p','These are review contacts. The record determines who can act. A proposer cannot give their own independent approval.'));
    const order = [...matches,...stages.filter(s=>!matches.includes(s))];
    const workflows = [...new Set(order.map(s=>s.workflow))];
    if (workflows.length > 1) {
      const picker = element('select');
      picker.setAttribute('aria-label','Find reviewers by workflow');
      picker.add(new Option('All workflows',''));
      for (const name of workflows) picker.add(new Option(name,name));
      picker.onchange = () => show(order.filter(s=>!picker.value || s.workflow===picker.value));
      panel.append(picker);
    }
    show(order);
    panel.append(list);
    body.prepend(panel);
    const recent = recentReview(stages);
    if (recent && !body.querySelector('[data-tariff-review],[data-offering-step]')) {
      const follow = element('div','','approval-next');
      follow.setAttribute('role','status');
      follow.append(element('b',recent.workflow+' · '+recent.label),reviewPeople(recent,true),
        element('small','Confirm the request is pending before contacting a reviewer.'));
      panel.before(follow);
    }
    // Show the next review directly beside proposal forms, even in collapsed tabs.
    forms.forEach((form,i)=>{
      const route = routes[i];
      const next = matches.find(s=>s.workflow===route.name && s.index===route.index+1);
      if (form.querySelector('[data-direct-setting]')) return;
      if (!next || next===recent || form.closest('tr') || form.querySelector('.approval-next') ||
        /withdraw|reject|cancel|discard|decline|revoke|remove|void|delete/.test(form.dataset.form || '')) return;
      const hint = element('div','','approval-next');
      hint.append(element('b',next.workflow+' · '+next.label),reviewPeople(next,true));
      form.append(hint);
    });
    // A waiting record can be read-only, with no form to identify its stage.
    const shown = new Set();
    for (const badge of body.querySelectorAll('.chip, [data-status], .status, .notice, .work-help p, td, dd, h4, .note, .work-guide p')) {
      if (badge.matches('details') || badge.closest('a,button,form,summary,.rate-decision,.approval-help') || badge.querySelector('.chip,.approval-link,[data-status]')) continue;
      if (!waitingForReview(badge.textContent)) continue;
      const context = badge.closest('tr,section,article,dl') || badge.parentElement;
      if (shown.has(context)) continue;
      shown.add(context);
      const nearby = forms.flatMap((form,i)=>context.contains(form) ? [routes[i].name] : []);
      const heading = badge.closest('table')?.caption?.textContent ||
        badge.closest('section,article')?.querySelector('h2,h3')?.textContent || '';
      const options = reviewOptions(order,heading,nearby);
      if (options.length===1) {
        const details = element('details','','approval-inline');
        const stage = options[0];
        const roles = stage.reviewers.map(r=>r.role.replace(/-/g,' ').replace(/\b\w/g,c=>c.toUpperCase()));
        details.append(element('summary',roles.length===1 ? roles[0]+' · contact' : 'Who can review?'),reviewPeople(stage));
        details.open = !badge.closest('table') && stage.reviewers.length===1;
        if (badge.matches('td,dd')) badge.append(details);
        else badge.after(details);
        continue;
      }
      const link = element('button','Who can review?','approval-link');
      link.type = 'button';
      link.onclick = () => {
        const picker = panel.querySelector('select');
        if (picker) picker.value = new Set(options.map(s=>s.workflow)).size===1 ? options[0].workflow : '';
        show(picker?.value ? options : order);
        panel.open = true;
        title.focus({preventScroll:true});
        panel.scrollIntoView({block:'nearest'});
      };
      if (badge.matches('td,dd')) badge.append(link);
      else badge.after(link);
    }
  } catch (error) {
    if (!body.isConnected) return;
    panel.append(element('p',error.message==='409' ? 'Assignment changed. Reload this page.' :
      'Contacts unavailable. Open How it works to check the review roles.'));
    body.prepend(panel);
  }
}
// Ordered stages are a guide, not an audit log. Only persisted facts for this
// record may mark a stage complete. A visible action is an option, never proof.
const states = {
  'Staff access': { proposed:[2,2], confirmed:[3,3], exception:[3,3], ministry:[4,4], approved:[4,null], ministry_approved:[5,null], returned:[1,1] },
  'Cash handover': { issued:[2,2], open:[3,3], closing:[4,4], closed:[5,null], variance_review:[5,5], variance_accepted:[6,null], float_disputed:[1,1], handover_disputed:[4,null] },
  Stay: { confirmed:[1,1], checked_in:[2,2], checked_out:[3,null] },
  Housekeeping: { open:[0,0], assigned:[1,1], in_progress:[2,2], cleaned:[3,3], passed:[4,null] },
  Supplies: { pending:[1,1], approved:[2,2], partially_received:[2,2], received:[3,3], awaiting_kitchen_confirmation:[4,4], closed_successfully:[5,null], discrepancy:[4,null], handed_out:[5,null] },
  Payroll: { proposed:[1,1], issued:[2,2], rejected:[2,null] },
  Shift: { draft:[1,null] },
  'Government case': { draft:[1,1], routed:[2,2], reviewed:[3,null], decided:[4,null] },
  'Ticket sale': { paid:[2,2], printed:[3,null], check_jobs:[2,null] },
  'Counter setup': { registered:[1,1], unassigned:[2,2], assigned:[4,null], disabled:[1,null] },
  'Meal service': { reserved:[1,1], partially_fulfilled:[1,1], fulfilled:[2,null] },
  Hundi: { counting:[1,1], awaiting_witness:[2,2], ready:[3,3], finalized:[4,4], remitted:[5,null] },
  'Heritage custody': { requested:[1,1], authorised:[2,2], handed_over:[3,3], issued:[4,4], return_offered:[5,5], returned:[6,null] },
  'Receipt correction': { pending:[1,1], approved:[2,null], rejected:[2,null] },
  'Temple policy': { pending:[1,1], approved:[2,null], rejected:[2,null] },
  Reprint: { pending:[1,1], approved:[2,2], rejected:[2,null] },
  Refund: { pending:[1,1], processing:[3,null], refunded:[4,null], rejected:[3,null] },
  Repair: { reported:[1,1], assigned:[2,2], repaired:[3,3], closed:[4,null] },
  Complaint: { new:[1,1], assigned:[2,2], responded:[3,3], resolved:[4,null] },
  Tender: { draft:[1,1], routed:[2,2], sanctioned:[3,3], published:[4,4], opened:[5,null], evaluated:[5,5], awarded:[6,null] },
};
export function liveStages(name,status,available=[]) {
  const stages=workflowIndex.get(name)?.stages ?? [];
  const fact=Object.hasOwn(states,name) && Object.hasOwn(states[name],status) ? states[name][status] : null;
  const stopped=/^(rejected|declined|cancelled|withdrawn|voided|expired|refunded|failed)$/.test(status);
  return stages.map((label,index)=>({
    label,index,done:!!fact && index<fact[0],next:!!fact && index===fact[1],
    available:available.includes(index), stopped,
    optional:/\b(if |optional|as needed|when needed)/i.test(label),
  }));
}

// Each attribute is already rendered on the authorised row or detail view.
// Match by module and attribute together (e.g. orders also exist in ticketing).
const statusFields = {
  'Staff access':'request-state first-hire',
  'Court order':'court-order-status', 'Government case':'case-status', Payroll:'payroll-status', Shift:'shift-status',
  'Cash handover':'till-status', Stay:'booking-status', Housekeeping:'task-status', Supplies:'request-detail request-status kitchen-issue-status',
  'Ticket sale':'printing', 'Counter setup':'counter-status', 'Meal service':'coupon-status', Kitchen:'plan-status',
  'Temple policy':'policy-status', 'Receipt correction':'correction-status', 'Donation certificate':'certificate-status',
  Donation:'remittance-status', Hundi:'opening-status', Valuables:'valuable-status', 'Fund alerts':'alert-status',
  'Heritage custody':'issue-status', 'Heritage register':'heritage-status', 'Heritage inspection':'inspection-status',
  'Heritage discrepancy':'discrepancy-status', 'Admission exception':'exception-status quarantine-status', Reprint:'reprint-status',
  Refund:'refund-status', Complaint:'grievance-status grievance-detail ministry-grievance-detail', 'Lost property':'found-status',
  'Missing person':'missing-status', 'Cleaning round':'round-status round-detail', 'Cleaning invoice':'invoice-status invoice-detail',
  'Cleaning sensor':'sensor-detail', 'Cleaning setup':'area-detail', Repair:'order-status order-detail', Asset:'asset-detail',
  'Asset transfer':'transfer-status','Asset disposal':'disposal-status','Asset value':'valuation-status',
  'Service point':'point-status', Property:'property-status property-detail', 'Property accounts':'statement-status statement-detail',
  Ritual:'occurrence-status occurrence-detail', 'Service closure':'closure-status', Festival:'festival-status ministry-festival-status',
  Incident:'incident-detail', 'Hall setup':'hall-status', Programme:'programme-status', Publication:'publication-status',
  Course:'course-status', 'Animal register':'animal-status','Scholarship scheme':'scheme-status', Scholarship:'application-status',
  'Affiliate listing':'affiliate-status', 'Public card':'card-status', 'Queue token':'token-status', 'Receipt template':'template-status',
  'Offering revision':'revision-status', Endowment:'endowment-status', 'Vendor onboarding':'vendor-status vendor-detail',
  Tender:'tender-status', Contract:'contract-status', 'Evidence export':'export-status', 'Bank settlement':'statement-status statement-detail',
};
export function recordProgress(body,names) {
  const list=[];
  const rows=new Map();
  for(const name of names) for(const key of statusFields[name]?.split(' ') ?? []) {
    for(const el of body.querySelectorAll('[data-'+key+']')) {
      const row=el.closest('tr');
      const parts=el.getAttribute('data-'+key).split(':');
      let status=parts[1] || parts[0];
      let reference=row?.querySelector('[data-till]')?.textContent || el.dataset.bookingNumber || (parts.length>1 ? parts[0] : '');
      if(name==='Staff access') {
        status=parts.at(-1);
        reference=el.dataset.staffPerson || el.dataset.request || parts.slice(0,-1).join(':');
        if (status==='approved' && el.hasAttribute('data-ministry-approved')) status='ministry_approved';
      }
      if(key==='printing') {
        const count=el.querySelector('[data-originals-printed]')?.dataset;
        status=body.querySelector('[data-sale-complete]') ? 'printed' :
          count?.originalsPrinted===count?.originalsQuantity || el.querySelector('[data-print-job-kind="original"]:is([data-print-job-status="uncertain"],[data-print-job-status="sent"],[data-print-job-status="failed_no_paper"])') ? 'check_jobs' : 'paid';
      }
      if(key==='counter-status') {
        reference=el.dataset.counter;
        if(status==='active') status=el.querySelector('[data-printer-status="active"]') ? 'assigned' :
          body.querySelector('[data-unassigned] [data-printer-status="active"]') ? 'unassigned' :
          el.querySelector('[data-printer-status]') ? 'disabled' : 'registered';
      }
      if(!/^[a-z_-]{1,50}$/.test(status)) continue;
      const record={name,status,reference,row,actions:[],el};
      list.push(record);
      if(row) rows.set(row,record);
    }
  }
  const details=new Map();
  for(const r of list) if(!r.row && r.el.matches('dl,[data-printing]'))
    details.set(r.name,details.has(r.name) ? null : r);
  for(const table of body.querySelectorAll('table')) {
    const title=table.caption?.textContent.trim().toLowerCase();
    const alias={'resolutions':'Decision','payroll exports':'Payroll','directions':'Direction compliance','findings':'Inspection findings','follow-up actions':'Governance follow-up','ritual issues':'Heritage custody'};
    const name=names.find(n=>title===n.toLowerCase() || title===n.toLowerCase()+'s' || alias[title]===n);
    if(!name || !workflowIndex.has(name) || !table.tBodies[0]) continue;
    for(const row of table.tBodies[0].rows) {
      if(rows.has(row) || row.cells.length<2) continue;
      const record={name,row,reference:row.cells[0].textContent.trim().slice(0,72),status:'',actions:[]};
      list.push(record);
      rows.set(row,record);
    }
  }
  for (const form of body.querySelectorAll(selector)) {
    const route=routeOf(form);
    if (!names.includes(route.name) || !workflowIndex.has(route.name) || form.closest('[inert]')) continue;
    const row=form.closest('tr');
    let record=row ? rows.get(row) : details.get(route.name);
    if(record?.name!==route.name) record=null;
    if (!record) {
      record={name:route.name,row,form,actions:[],status:'',reference:row?.cells[0]?.textContent.trim().slice(0,72)};
      list.push(record);
      if(row) rows.set(row,record);
    }
    if (form.querySelector('button[type=submit]:not(:disabled):not([hidden])') && !form.closest('[hidden]'))
      record.actions.push({index:route.index,form,label:labelOf(form)});
  }
  return list;
}
export function focusRecordAction(form) {
  if (!form?.isConnected || form.closest('[hidden],[inert]')) return;
  for(let el=form.parentElement;el;el=el.parentElement) if(el.matches('details')) el.open=true;
  goTo(form);
}

// Layout is presentation only. Never remount the sale, re-request payment or restart printing.
// Classic view is the default for every workspace page (Shashi, 2026-12-15); the cashier's sale desk keeps opening focused (focusedFirst).
export function workLayout(desk, bar, toggle, scope, storage, focusedFirst = false) {
  const key = 'myprayer:sales-layout:' + scope;
  function apply(focused) {
    desk.toggleAttribute('data-focused', focused);
    toggle.textContent = focused ? 'Classic view' : 'Focused view';
  }
  let focused = focusedFirst;
  try { if (scope) { const saved = storage()?.getItem(key); if (saved) focused = saved === 'focused'; } } catch {}
  apply(focused);
  bar.hidden = false;
  toggle.addEventListener('click', () => {
    focused = !focused;
    apply(focused);
    try { if (scope) storage()?.setItem(key, focused ? 'focused' : 'classic'); } catch {}
  });
}

// "My work" for frontline roles: one state at a time, the same shape as the cashier desk.
// Each role names its main job (the Ready state) and its other tasks; links not granted to
// the assignment are dropped, so a desk never offers a page the person cannot open.
export const roleDesks = {
  'gate-verifier': { name: 'Gate verifier', art: 'ticketing-4', ready: ['Scan tickets', 'Scan each visitor’s ticket before letting them in. If a scan is refused, do not let them in.', 'Open scanner'],
    tasks: [['/temple/gate','Scan tickets','Check each ticket at the gate.'],['/temple/gate/exceptions','Gate exceptions','Tickets the supervisor needs to review.']] },
  'print-operator': { name: 'Print operator', art: 'print-counter', ready: ['Print tickets', 'Find the sale by its reference, then print or reprint its tickets.', 'Find a sale'],
    tasks: [['/temple/counter','Find a sale','Look up a sale to print or reprint it.'],['/temple/devotee','Devotee services','Visitor bookings and changes.']] },
  housekeeper: { name: 'Housekeeper', art: 'scene-housekeeping', core: 1, ready: ['Clean your rooms', 'Open the rooms given to you. Mark each one done when it is finished.', 'Start cleaning'],
    tasks: [['/temple/accommodation/housekeeping','Rooms to clean','Rooms to clean after guests leave.']] },
  'cleaning-attendant': { name: 'Cleaning attendant', art: 'scene-housekeeping', core: 1, ready: ['Clean your areas', 'Open the cleaning rounds given to you. Tick each item with a photo and submit the round.', 'Start cleaning'],
    tasks: [['/temple/sanitation','Cleaning rounds','Areas given to you today.']] },
  'sanitation-supervisor': { name: 'Sanitation supervisor', art: 'scene-housekeeping', core: 1, ready: ['Give out and inspect cleaning rounds', 'Give rounds to the cleaning attendants, then inspect what they cleaned.', 'Open cleaning'],
    tasks: [['/temple/sanitation','Cleaning rounds','Rounds to give out, inspect and follow up.']] },
  'accommodation-worker': { name: 'Accommodation desk', art: 'scene-accommodation', ready: ['Check guests in and out', 'Find the booking, check the guest’s identity, then check them in or out.', 'Open front desk'],
    tasks: [['/temple/accommodation','Front desk','Bookings, check-in and check-out.'],['/temple/accommodation/housekeeping','Room status','Which rooms are clean and ready.'],
      ['/temple/accommodation/setup','Rooms and rates','Rooms and prices set up for this temple.'],['/temple/devotee','Devotee services','Visitor bookings and changes.']] },
  'kitchen-lead': { name: 'Kitchen lead', art: 'scene-kitchen', core: 2, dueFrom: ['/temple/stores'], ready: ['Prepare today’s meals', 'Check the planned meals and stock, then record what the kitchen makes.', 'Open kitchen'],
    tasks: [['/temple/kitchen','Kitchen production','Today’s meals and what was made.'],['/temple/prasada','Serving counter','Serving times and portions.'],
      ['/temple/prasada/setup','Stock','Ingredients and stock levels.'],['/temple/stores','Procurement and stores','Ask for ingredients or other goods and confirm deliveries.'],['/temple/assets','Equipment repairs','Kitchen equipment that needs work.']] },
  'meal-worker': { name: 'Meal worker', art: 'scene-prasada', core: 2, ready: ['Serve prasada and meals', 'Check the serving time, then record each portion you hand out.', 'Open serving counter'],
    tasks: [['/temple/prasada','Serving counter','Serving times and portions.'],['/temple/kitchen','Kitchen production','What the kitchen is making today.'],['/temple/devotee','Devotee services','Visitor bookings and changes.']] },
  'donation-counter-worker': { name: 'Donation counter', art: 'scene-funds', ready: ['Record donations', 'Give a receipt for every donation you accept. Check the fund before you record it.', 'Record a donation'],
    tasks: [['/temple/donations','Donations','Record a donation and give a receipt.'],['/temple/donations/corrections','Corrections','Ask to fix a receipt that is wrong.'],['/temple/devotee','Devotee services','Visitor bookings and changes.']] },
  'hundi-counter': { name: 'Hundi counter', art: 'scene-funds', ready: ['Count the hundi', 'Check the box and its seal with the witnesses, then record the count.', 'Open hundi'],
    tasks: [['/temple/hundi','Hundi','Boxes, seals and counts.'],['/temple/hundi/valuables','Valuables register','Gold, silver and other valuables found.'],['/temple/donations/corrections','Corrections','Ask to fix a count that is wrong.']] },
  // Wave 2: floor roles.
  'ritual-lead': { name: 'Ritual lead', art: 'scene-rituals', ready: ['Run today’s rituals', 'Check who performs each ritual today, then make sure each one is recorded when it is done.', 'Open ritual calendar'],
    tasks: [['/temple/rituals','Ritual calendar','Today’s rituals and who performs them.'],['/temple/heritage','Jewellery for rituals','Jewellery issued for rituals and its return.']] },
  'ritual-worker': { name: 'Ritual worker', art: 'scene-rituals', core: 2, ready: ['Perform today’s rituals', 'Open the rituals given to you and record each one when it is done.', 'Open my rituals'],
    tasks: [['/temple/rituals','Ritual calendar','Today’s rituals and who performs them.'],['/temple/amenities','Tonsure chair','People checked in to your chair.'],['/temple/heritage','Jewellery for rituals','Jewellery issued for rituals and its return.']] },
  'helpdesk-operator': { name: 'Helpdesk', art: 'scene-grievances', ready: ['Help devotees', 'Record each devotee’s request or complaint and send it to the right officer.', 'Open grievances'],
    tasks: [['/temple/grievances','Devotee grievances','Complaints and requests from devotees.'],['/temple/devotee','Devotee services','Visitor bookings and changes.']] },
  'grievance-officer': { name: 'Grievance officer', art: 'scene-grievances', ready: ['Resolve grievances', 'Open each complaint given to you, act on it and record the outcome.', 'Open grievances'],
    tasks: [['/temple/grievances','Devotee grievances','Complaints and requests from devotees.'],['/temple/devotee','Devotee services','Visitor bookings and changes.']] },
  'crowd-worker': { name: 'Crowd worker', art: 'scene-festivals', quiet: /^Live festivals$/, ready: ['Manage the crowd', 'Check your post and queue for today’s festival. Report any incident at once.', 'Open festival control'],
    tasks: [['/temple/festivals','Festival control','Today’s posts, queues and incidents.']] },
  volunteer: { name: 'Volunteer', art: 'scene-festivals', quiet: /^Live festivals$/, ready: ['Guide visitors', 'Check where you are posted today and help visitors find their way.', 'Open festival control'],
    tasks: [['/temple/festivals','Festival control','Today’s posts and visitor directions.']] },
  'maintenance-supervisor': { name: 'Maintenance supervisor', art: 'scene-assets', ready: ['Assign repairs', 'Give each open work order to a worker and check finished work.', 'Open work orders'],
    tasks: [['/temple/assets','Work orders','Repairs open at this temple.'],['/temple/tenders','Tenders and works','Contracted works and their progress.'],['/temple/sanitation','Cleaning rounds','Cleaning areas and missed rounds.']] },
  'maintenance-worker': { name: 'Maintenance worker', art: 'scene-assets', ready: ['Finish your work order', 'Open the repair given to you, do the work, then mark it complete.', 'Open my work order'],
    tasks: [['/temple/assets','Work order','The repair given to you.']] },
  'works-contractor': { name: 'Works contractor', art: 'scene-tenders', core: 2, ready: ['Do your contracted work', 'Open the work given to you and submit it when it is done.', 'Open work orders'],
    tasks: [['/temple/assets','Work orders','Work given to your firm.'],['/temple/sanitation','Cleaning rounds','Areas your crew cleans.']] },
  'accommodation-supervisor': { name: 'Accommodation supervisor', art: 'scene-accommodation', core: 2, ready: ['Run the rooms today', 'Approve room blocks, assign cleaning and release clean rooms for guests.', 'Open front desk'],
    tasks: [['/temple/accommodation','Front desk','Bookings, check-in and check-out.'],['/temple/accommodation/housekeeping','Housekeeping','Assign cleaning and release clean rooms.'],
      ['/temple/accommodation/setup','Rooms and rates','Rooms and prices set up for this temple.'],['/temple/assets','Room repairs','Repairs open at this temple.'],['/temple/sanitation','Cleaning rounds','Cleaning areas and missed rounds.']] },
  'asset-custodian': { name: 'Asset custodian', art: 'scene-stores', dueFrom: ['/temple/stores'], ready: ['Look after temple property', 'Record what comes into and goes out of stores, and keep custody records up to date.', 'Open assets'],
    tasks: [['/temple/assets','Assets and custody','Temple property and who holds it.'],['/temple/stores','Procurement and stores','Receive deliveries, send ingredients to the kitchen and hand out other goods.'],['/temple/heritage','Jewellery and heritage','Jewellery, valuations and insurance.'],
      ['/temple/hundi/valuables','Valuables register','Valuables found in the hundi.'],['/temple/estate','Property and leases','Leases and rent due.'],['/temple/sanitation','Cleaning rounds','Cleaning areas and missed rounds.']] },
  // Wave 3: temple office.
  accountant: { name: 'Accountant', art: 'scene-funds', core: 4, ready: ['Reconcile today’s money', 'Match counter, donation and hundi cash with what reached the bank.', 'Open reconciliation'],
    tasks: [['/temple/donations/reconcile','Bank deposits','Donations not yet put in the bank.'],['/temple/counter/tills','Cash tills','Counter cash handed over today.'],
      ['/temple/finance','Finance','Accounts and bank statements.'],['/temple/refunds','Refunds','Refunds you asked for.'],['/temple/estate','Rent and leases','Rent due from temple property.'],
      ['/temple/hospitality-accounts','Room accounts','Room charges and payments.'],['/temple/donations/corrections','Corrections','Receipts that need fixing.']] },
  'finance-approver': { name: 'Finance approver', art: 'scene-funds', ready: ['Decide money requests', 'Check each refund, correction and payment waiting for an independent decision.', 'Open refunds'],
    tasks: [['/temple/refunds','Refunds','Refunds waiting for a decision.'],['/temple/donations/corrections','Corrections','Corrections waiting for a decision.'],
      ['/temple/donations/reconcile','Bank deposits','Donations not yet put in the bank.'],['/temple/counter/tills','Cash tills','Disputed till counts.'],['/temple/hospitality-accounts','Room accounts','Disputed room charges.']] },
  'procurement-officer': { name: 'Procurement officer', art: 'scene-tenders', ready: ['Run tenders', 'Draft each tender, send it for approval and follow it to award.', 'Open tenders'],
    tasks: [['/temple/tenders','Tenders and works','Tenders and their current stage.']] },
  'evaluation-panel-member': { name: 'Tender panel', art: 'scene-tenders', ready: ['Evaluate bids', 'Score each bid given to your panel. Keep scores within the panel.', 'Open tenders'],
    tasks: [['/temple/tenders','Tenders and works','Tenders waiting for your panel.']] },
  'procurement-sanctioner': { name: 'Sanctioning officer', art: 'scene-tenders', ready: ['Award tenders', 'Check the panel’s evaluation, then award the tender or send it back.', 'Open tenders'],
    tasks: [['/temple/tenders','Tenders and works','Tenders waiting for award.']] },
  'works-certifier': { name: 'Works certifier', art: 'scene-tenders', ready: ['Certify finished works', 'Inspect completed work, then certify it or send it back.', 'Open work orders'],
    tasks: [['/temple/assets','Work orders','Finished work waiting for your check.'],['/temple/tenders','Contracted works','Works under contract.']] },
  'asset-valuer': { name: 'Asset valuer', art: 'scene-heritage', ready: ['Value temple property', 'Record the value of jewellery and valuables waiting for valuation.', 'Open heritage register'],
    tasks: [['/temple/heritage','Jewellery and heritage','Jewellery, valuations and insurance.'],['/temple/hundi/valuables','Hundi valuables','Valuables found in the hundi.'],['/temple/assets','Assets','Temple property register.']] },
  'access-administrator': { name: 'Access administrator', art: 'scene-staffing', quiet: /^Published shifts today$/, ready: ['Keep staff access right', 'Add new staff, give them their roles and end access for people who have left.', 'Open staff'],
    tasks: [['/temple/staff','Staff and roles','Who works here and what they can do.'],['/temple/users','Active users','People signed in at this temple.'],['/temple/staffing','Shifts','Today’s shifts.']] },
  'grant-approver': { name: 'Grant approver', art: 'scene-staffing', quiet: /^Published shifts today$/, ready: ['Approve staff access', 'Check each role request and approve it only if the person should have it.', 'Open staff requests'],
    tasks: [['/temple/staff','Staff requests','Role requests waiting for your approval.'],['/temple/users','Active users','People signed in at this temple.'],['/temple/staffing','Shifts','Today’s shifts.']] },
  'photo-enrollment-operator': { name: 'Photo enrolment', art: 'scene-staffing', ready: ['Enrol staff photos', 'Take each new staff member’s photo so they can sign in at their counter.', 'Open photo enrolment'],
    tasks: [['/temple/staff','Photo enrolment','Staff waiting for a photo.']] },
  'device-support': { name: 'Device support', art: 'print-counter', ready: ['Keep devices working', 'Register new counters, printers and gate devices, and fix reported problems.', 'Open devices'],
    tasks: [['/temple/devices','Devices','Counters, printers and gate devices.']] },
  'module-supervisor': { name: 'Module supervisor', art: 'scene-staffing', core: 5, quiet: /^(Published shifts today|Live festivals)$/, ready: ['Plan today’s shifts', 'Put people on today’s shifts and check that everyone has arrived.', 'Open staffing'],
    tasks: [['/temple/staffing','Staffing','Today’s shifts and attendance.'],['/temple/festivals','Festival control','Festival posts and queues.'],['/temple/amenities','Pilgrim amenities','Service points open now.'],
      ['/temple/sanitation','Cleaning rounds','Cleaning areas and missed rounds.'],['/temple/institutions','Temple institutions','Programmes, goshala and schemes.']] },
  'vendor-roster-sponsor': { name: 'Vendor roster', art: 'scene-staffing', ready: ['Propose contract staff', 'Propose your vendor’s workers for the temple roster.', 'Open staff'],
    tasks: [['/temple/staff','Staff','Contract workers on the roster.']] },
  'temple-sponsor': { name: 'Roster confirmation', art: 'scene-staffing', ready: ['Confirm contract staff', 'Check each proposed vendor worker and confirm them for the roster.', 'Open staff'],
    tasks: [['/temple/staff','Staff','Contract workers waiting for confirmation.']] },
  // Wave 4: temple leadership. Leaders cover many modules, so their tasks are today's open items (leader: true).
  'executive-officer': { name: 'Executive Officer', art: 'scene-governance', leader: true, quiet: /^(Published shifts today|Live festivals)$/,
    ready: ['Nothing needs you right now', 'Every queue you can see is on time. Check again later or look over the temple.', 'Open temple overview'],
    tasks: [['/temple/policies','Policies','Rules waiting for review.'],['/temple/staffing','Staff and budgets','Shifts, staffing and budgets.']] },
  'appointed-administrator': { name: 'Appointed administrator', art: 'scene-governance', leader: true, quiet: /^(Published shifts today|Live festivals)$/,
    ready: ['Nothing needs your decision', 'No prices, policies, leases or purchases are waiting for you. Check again later.', 'Open temple overview'],
    tasks: [['/temple/policies','Policies','Rules waiting for approval.'],['/temple/governance','Governance','Cases waiting for your signature.']] },
  'committee-member': { name: 'Committee member', art: 'scene-governance', ready: ['Review committee cases', 'Read each case on the agenda, then cast your vote.', 'Open governance'],
    tasks: [['/temple/governance','Governance','Cases on the committee’s agenda.']] },
  'committee-chair': { name: 'Committee chair', art: 'scene-governance', ready: ['Lead committee cases', 'Check each case on the agenda, record the vote and sign the decision.', 'Open governance'],
    tasks: [['/temple/governance','Governance','Cases on the committee’s agenda.']] },
  trustee: { name: 'Trustee', art: 'scene-governance', ready: ['Review trust decisions', 'Read each case waiting for the trustees, then vote or sign.', 'Open governance'],
    tasks: [['/temple/governance','Governance','Cases waiting for the trustees.']] },
  auditor: { name: 'Auditor', art: 'scene-oversight', ready: ['Check the records in your scope', 'Look through the records you are auditing and record any finding.', 'Open audit trail'],
    tasks: [['/audit','Audit trail','Records and findings in your scope.',true],['/temple/stores','Procurement and stores','Receive deliveries, send ingredients to the kitchen and hand out other goods.'],['/temple/assets','Assets','Temple property and repairs.'],
      ['/temple/grievances','Devotee grievances','Complaints and how they were handled.'],['/temple/governance','Governance','Committee cases and decisions.']] },
  // Wave 5: Ministry. District and state officers are leaders over many temples; `scope` keeps a role to the
  // queues that are its own job, and `watch` marks read-only roles (they follow up, they do not act).
  'registry-operator': { name: 'Registry operator', art: 'temple-feature', leader: true, scope: ['/ministry/registry','/ministry/modules'], readyHref: '/ministry/modules',
    ready: ['Keep the temple registry up to date', 'Add new temples and forward each temple’s module requests for approval.', 'Open module requests'],
    tasks: [['/ministry/modules','Module requests','Temples asking to open a module.',true],['/ministry/registry/onboard','Add a temple','Register a new temple.'],['/ministry/registry','Temple registry','Temples and their officers.']] },
  'registry-approver': { name: 'Registry approver', art: 'temple-feature', leader: true, scope: ['/ministry/registry','/ministry/modules'], readyHref: '/ministry/modules',
    ready: ['Approve registry changes', 'Check each forwarded temple or module request, then approve it or send it back.', 'Open module requests'],
    tasks: [['/ministry/modules','Module requests','Requests forwarded for approval.',true],['/ministry/registry','Temple registry','Temples and their officers.']] },
  'catalogue-publisher': { name: 'Catalogue publisher', art: 'ticketing-2', ready: ['Publish darshan and seva types', 'Publish the statewide types temples can offer, after review.', 'Open publishing'],
    tasks: [['/ministry/catalogue/publish','Publish','Statewide darshan and seva types.'],['/ministry/catalogue','Catalogue','Everything temples offer.']] },
  'catalogue-reviewer': { name: 'Catalogue reviewer', art: 'ticketing-2', ready: ['Review temple offerings', 'Check each darshan or seva a temple submitted, then approve it or send it back.', 'Open catalogue'],
    tasks: [['/ministry/catalogue','Catalogue','Offerings waiting for review.'],['/ministry/devotee/revisions','Booking rule changes','Changes to booking rules.'],['/ministry/rituals','Rituals','Temple ritual calendars.']] },
  'deputy-commissioner': { name: 'District Commissioner', art: 'scene-oversight', leader: true, readyHref: '/ministry?desk=services',
    ready: ['Nothing needs you right now', 'Every queue in your district is on time. Check again later.', 'Open district overview'],
    tasks: [['/ministry/first-hires','First hires','First staff at temples without an approver.'],['/ministry/districts','Temples','Temples in your district.']] },
  'assistant-commissioner': { name: 'Assistant Commissioner', art: 'scene-oversight', leader: true, readyHref: '/ministry?desk=services',
    ready: ['Nothing needs you right now', 'Every queue in your district is on time. Check again later.', 'Open district overview'],
    tasks: [['/ministry/districts','Temples','Temples in your district.']] },
  'jurisdiction-reviewer': { name: 'Jurisdiction reviewer', art: 'scene-oversight', leader: true, readyHref: '/ministry?desk=services',
    ready: ['Nothing needs your review', 'No flags or cases in your area are waiting. Check again later.', 'Open district overview'],
    tasks: [['/ministry/oversight/flags','Flags','Red flags in your area.'],['/ministry/districts','Temples','Temples in your district.']] },
  sanctioner: { name: 'Sanctioner', art: 'scene-governance', ready: ['Decide government cases', 'Read each case sent to you, then sanction it or send it back with reasons.', 'Open governance'],
    tasks: [['/ministry/governance','Governance','Cases and inspections.'],['/ministry/modules/inspections','Inspections','Inspection reports.']] },
  inspector: { name: 'Inspector', art: 'scene-oversight', ready: ['Inspect temples', 'Visit the temples due for inspection and record what you find.', 'Open inspection schedule'],
    tasks: [['/ministry/governance','Inspection schedule','Temples due for inspection.'],['/ministry/oversight/visits','Visits','Visits you have recorded.'],['/ministry/modules/inspections','Inspection reports','Reports and recommendations.']] },
  'district-parishat-member': { name: 'District parishat', art: 'scene-governance', ready: ['Review governance matters', 'Read the cases before the parishat and give your view.', 'Open governance'],
    tasks: [['/ministry/governance','Governance','Cases before the parishat.']] },
  'state-parishat-member': { name: 'State parishat', art: 'scene-governance', ready: ['Review governance matters', 'Read the cases before the parishat and give your view.', 'Open governance'],
    tasks: [['/ministry/governance','Governance','Cases before the parishat.']] },
  'hrice-commissioner': { name: 'Commissioner', art: 'scene-oversight', leader: true, readyHref: '/ministry?desk=services',
    ready: ['Nothing needs you right now', 'Every queue in the state is on time. Check again later.', 'Open state overview'],
    tasks: [['/ministry/districts','Temples','Temples across the state.']] },
  'department-secretariat': { name: 'Department secretariat', art: 'scene-oversight', leader: true, readyHref: '/ministry?desk=services',
    ready: ['Nothing needs you right now', 'Every queue in the state is on time. Check again later.', 'Open state overview'],
    tasks: [['/ministry/devotee/rules','Rules awaiting a decision','Rules sent to the department.'],['/ministry/districts','Temples','Temples across the state.']] },
  'ministry-finance-reviewer': { name: 'Finance reviewer', art: 'scene-funds', leader: true, scope: ['/ministry/funds','/ministry/estate','/ministry/stores','/ministry/modules/finance','/ministry/hospitality'], readyHref: '/ministry/modules/finance',
    ready: ['Review temple finances', 'Check money not yet banked, rent due and purchases across temples.', 'Open finance'],
    tasks: [['/ministry/modules/finance','Finance','Money across temples.'],['/ministry/funds','Donations and hundi','Donations not yet banked.']] },
  'ministry-auditor': { name: 'Ministry auditor', art: 'scene-oversight', ready: ['Review the audit trail', 'Look through records in your scope and note any finding.', 'Open audit trail'],
    tasks: [['/audit','Audit trail','Records in your scope.'],['/ministry/oversight/exports','Evidence exports','Exports for review.'],['/ministry/governance','Governance','Cases and inspections.']] },
  'state-oversight-reader': { name: 'Oversight reader', art: 'scene-oversight', leader: true, watch: true, readyHref: '/ministry?desk=services',
    ready: ['Nothing to follow up', 'No temple in the state has overdue work. Check again later.', 'Open state overview'],
    tasks: [['/ministry/districts','Temples','Temples across the state.']] },
};

// Leaders: the main step is the most pressing item anywhere in their temple; the shortcuts are the
// other open items, each with its count, so "what is pending" is the desk itself.
function leaderPlan(desk, data, allowed, fixed) {
  const { rows = [], approvals = [], setup = [] } = data;
  const path = href => href.split(/[?#]/)[0];
  const reachable = href => [...allowed].some(r => path(href) === r || path(href).startsWith(r + '/'));
  const inScope = href => !desk.scope || desk.scope.some(p => path(href) === p || path(href).startsWith(p + '/'));
  const open = rows.filter(r => r.priority !== 'info' && !/notices/i.test(r.label) && !desk.quiet?.test(r.label) && reachable(r.href) && inScope(r.href));
  const mine = setup.filter(s => s.owners?.includes(data.role) && reachable(s.href));
  const items = [...open.filter(r => r.priority === 'urgent'), ...open.filter(r => r.priority === 'due')]
    .map(r => ({href:r.href, label:r.label, detail:r.module, note:(r.count ?? 1) + (r.priority === 'urgent' ? ' overdue' : ' waiting'), row:r}));
  const starts = mine.map(s => ({href:s.href, label:'Open ' + s.label, detail:s.next, note:'Needs you', setup:s}));
  const greeting = desk.name;
  let step, used;
  const decision = approvals.find(a => inScope(a.href));
  const urgent = items.find(i => i.row.priority === 'urgent');
  // A decision carries its own plain words when the server gives them (status, action, detail); otherwise the generic ones.
  if (decision) step = {status:decision.status ?? 'Needs your decision', title:decision.label, detail:decision.detail ?? 'Check the request and its details before you decide.', href:decision.href, action:decision.action ?? 'Review request'};
  else if (urgent) { used = urgent; step = {status:desk.watch ? 'To follow up' : 'Do this first', title:urgent.label, detail:urgent.detail + ' · ' + urgent.note, href:urgent.href, action:desk.watch ? 'View' : urgent.row.action ?? 'Open'}; }
  // The "Open e-ticketing" path (data.path, from the server) replaces the module's generic "not open yet" entry: one stop, one person.
  else if (data.path) { used = starts.find(s => s.setup.label === data.path.module); step = {...data.path, help:data.path.title + '. ' + data.path.detail}; }
  else if (starts.length) { used = starts[0]; step = {status:'Needs you to start', title:starts[0].setup.label + ' is not open yet', detail:starts[0].setup.next, href:starts[0].href, action:'Open setup steps'}; }
  else if (items.length) { used = items[0]; step = {status:'Work waiting', title:items[0].label, detail:items[0].detail + ' · ' + items[0].note, href:items[0].href, action:items[0].row.action ?? 'Open'}; }
  else { const [title, detail, action] = desk.ready; step = {status:greeting, ready:true, title, detail, href:desk.readyHref ?? '/temple?desk=services', action}; }
  const shortcuts = [...items, ...starts, ...fixed.filter(f => !items.some(i => path(i.href) === f.href))].filter(t => t !== used);
  return {name:desk.name, art:desk.art, step, shortcuts};
}

export function rolePlan(data, routes) {
  const desk = roleDesks[data.role];
  if (!desk) return null;
  const { rows = [], approvals = [], setup = [] } = data;
  const allowed = new Set(routes);
  const path = href => href.split(/[?#]/)[0];
  const owns = (task, href) => path(href) === task.href || path(href).startsWith(task.href + '/');
  const tasks = desk.tasks.filter(([href,,,always]) => always || allowed.has(href)).map(([href,label,detail]) => ({href,label,detail}));
  if (desk.leader) return leaderPlan(desk, data, allowed, tasks);
  if (!tasks.length) return null;
  const taskOf = href => tasks.filter(t => owns(t, href)).sort((a,b) => b.href.length - a.href.length)[0];
  // A module that is not open blocks every task inside it, not only the page the setup entry points to.
  const blockOf = task => setup.find(s => taskOf(s.href) === task || task.href.startsWith(path(s.href) + '/'));
  for (const task of tasks) {
    const block = blockOf(task);
    if (block) { task.blocked = block; task.note = 'Not open yet'; }
    const due = rows.filter(r => r.priority !== 'info' && !desk.quiet?.test(r.label) && taskOf(r.href) === task).reduce((n,r) => n + (r.count ?? 1), 0);
    if (due) task.note = due + ' waiting';
  }
  // Only the role's core jobs can become the main step. A side page (devotee services, corrections) never
  // stands in for a job that cannot start, so a blocked core job is shown as blocked.
  const core = tasks.filter(t => desk.tasks.slice(0, desk.core ?? 1).some(([href]) => href === t.href));
  // A closed module never stands ahead of real work in an open one: when every core job is closed, an open task with work waiting
  // becomes the day's job, and the closed module stays a "Not open yet" shortcut. A side page with nothing waiting still never stands in.
  const main = core.find(t => !t.blocked) ?? tasks.find(t => !t.blocked && / waiting$/.test(t.note ?? ''));
  const greeting = name => name ? 'Welcome, ' + name.split(/\s+/)[0] : desk.name;
  const decision = approvals.find(a => taskOf(a.href));
  // Reading notices is never the day's job; it stays a count on the shortcut.
  const work = rows.filter(r => !/notices/i.test(r.label) && !desk.quiet?.test(r.label));
  const urgent = work.find(r => r.priority === 'urgent' && core.includes(taskOf(r.href)) && !taskOf(r.href).blocked) ?? work.find(r => r.priority === 'urgent' && taskOf(r.href) && !taskOf(r.href).blocked);
  // dueFrom: side pages whose waiting work may lead the desk (the storekeeper's deliveries before the asset register).
  const due = work.find(r => r.priority === 'due' && taskOf(r.href) && taskOf(r.href) === main)
    ?? (desk.dueFrom ? work.find(r => r.priority === 'due' && desk.dueFrom.includes(taskOf(r.href)?.href) && !taskOf(r.href).blocked) : undefined);
  let step;
  if (decision) step = {status:'Needs your decision', title:decision.label, detail:'Check the request and its details before you decide.', href:decision.href, action:'Review request'};
  // A module's own next step for this person, worked out by the server (for example the cleaning round to do now, src/sanitation-guide.ts).
  else if (data.path) step = {...data.path, help:data.path.title + '. ' + data.path.detail};
  else if (urgent) step = {status:'Do this first', title:urgent.label, detail:urgent.module + ' · ' + urgent.count + ' waiting', href:urgent.href, action:urgent.action};
  else if (!main && (core[0] ?? tasks[0]).blocked) {
    const block = (core[0] ?? tasks[0]).blocked;
    step = {status:'You cannot start yet', title:block.label + ' is not open yet', detail:block.next, href:block.href, action:'View setup status',
      owner:block.owners?.[0], waiting:true, help:block.label + ' is not open yet. ' + block.next};
  } else if (due) step = {status:'Work waiting', title:due.label, detail:(taskOf(due.href) ?? main).label + ' · ' + due.count + ' waiting', href:due.href, action:due.action};
  else if (!main) return null;
  else {
    const [title, detail, action] = desk.ready;
    step = main === tasks[0] ? {status:greeting(data.names?.[data.role]), ready:true, title, detail, href:main.href, action}
      : {status:greeting(data.names?.[data.role]), ready:true, title:main.label, detail:main.detail, href:main.href, action:'Open ' + main.label.toLowerCase()};
  }
  return {name:desk.name, art:desk.art, step, shortcuts:tasks.filter(t => t !== taskOf(step.href) || step.waiting)};
}

// Only rank destinations already returned for the active assignment.
export function suggestedWork({ rows, reviews = [], approvals = [] }) {
  const first = rows[0];
  if (first?.priority === 'urgent') return first;
  if (approvals.length) return { ...approvals[0], action: 'Review' };
  if (!reviews.some(step => step.secondary)) return first;
  const duties = reviews.filter(step => !step.secondary);
  if (!duties.length) return first;
  const next = rows.find(row => row.priority !== 'info' && duties.some(step => step.label === row.module));
  const duty = duties[0];
  return next ?? { module: duty.label, href: duty.href, action: 'Open ' + duty.label, detail: duty.start };
}

// Use only links granted to the current assignment. A queue may contain
// unrelated services that are available to the same person.
export function supervisorPlan(data, routes) {
  const { rows = [], approvals = [], opening, setup = [] } = data;
  const allowed = new Set(routes);
  const tills = '/temple/counter/tills';
  const tasks = [
    [tills,'Cash handovers','Give starting cash or count a returned till.'],
    ['/temple/catalogue','Darshan and seva','Check prices and open slots before assigning tickets.'],
    ['/temple/devices','Counters and printers','Check that the counter has an active printer.'],
    ['/temple/counter/tickets','Assign tickets','Choose which tickets the cashier can sell at each counter.'],
    ['/temple/counter','Find a sale','Look up the receipt before starting a refund.'],
    ['/temple/refunds','Refund requests','Check whether a request already exists before starting another.'],
    ['/temple/reprints','Review reprints','Check the ticket and reason before authorising a replacement.'],
    ['/temple/gate/exceptions','Gate exceptions','Check the ticket and scan history before allowing entry.'],
  ].filter(([href])=>allowed.has(href)).map(([href,label,detail])=>({href,label,detail}));
  const relevant = href => tasks.some(t => href.split(/[?#]/)[0] === t.href || href.startsWith(t.href+'/'));
  const decision = approvals.find(a=>a.href.startsWith('/temple/gate/exceptions')) || approvals.find(a=>relevant(a.href));
  const pending = rows.find(r=>r.priority!=='info' && relevant(r.href));
  const blocked = setup.find(s=>relevant(s.href));
  const first = tasks.find(t=>t.href!==tills) ?? tasks[0];
  let step;
  if (decision) step = {title:decision.label,detail:'Check the request and supporting details before you decide.',href:decision.href,action:'Review request'};
  else if (pending) step = {title:pending.label,detail:pending.href===tills && pending.priority!=='urgent' ? 'Count the returned cash yourself before confirming the handover.' : pending.module+' · '+pending.count+' pending',
    action:pending.action,href:pending.href};
  // The "Open e-ticketing" path (data.path, from the server): the supervisor's own stop, with the person who acts next (src/eticket-path.ts).
  else if (data.path && data.path.status !== 'E-ticketing is on') step = {...data.path, help:data.path.title + '. ' + data.path.detail};
  else if (blocked) step = {title:blocked.label,detail:blocked.next,href:blocked.href,action:'Check setup',owner:blocked.owners?.[0]};
  else if (opening && allowed.has(opening.href)) step = {...opening,action:'Check cash handover'};
  else if (first) step = {title:first.label,detail:first.detail,href:first.href,action:'Open '+first.label.toLowerCase()};
  else return null;
  return {step, shortcuts:tasks.filter(t=>t.href!==step.href.split(/[?#]/)[0])};
}
