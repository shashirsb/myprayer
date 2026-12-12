// Typical paths describe the work, not a record's history. Only a form the server
// offered for this assignment can be selected. No action is performed here.
const routes = new Map();
function path(name, ...parts) {
  const stages = parts.map(([label]) => label);
  parts.forEach(([label, keys], index) => {
    for (const key of keys.split(' ')) {
      if (routes.has(key)) throw new Error('Duplicate workflow action ' + key);
      routes.set(key, { name, stages, index, label });
    }
  });
}
path('Module activation', ['Request','module-request'], ['Ministry review','module-request-handle'], ['Decision','module-decision module-decide']);
path('Temple profile', ['Draft','identity-draft'], ['Submit','identity-submit'], ['Publication review','identity-decide']);
path('Staff access', ['Propose','roster-propose'], ['Confirm','roster-confirm'], ['Decision','roster-approve roster-reject']);
path('Access review', ['Start','access-review-start review-start'], ['Review','access-review-decide review-decide']);
path('Registry change', ['Propose','/v1/registry/changes'], ['Decision','/v1/registry/changes/approve /v1/registry/changes/reject']);
path('Department rules', ['Proposal','rule-propose fv-rule-propose'], ['Review','rule-review fv-rule-review'], ['Decision','rule-decide fv-rule-decide']);
path('Temple policy', ['Propose','policy-propose-refund policy-propose-exception policy-propose-till'], ['Decision','policy-approve policy-reject']);
path('Counter setup', ['Register counter','counter-register'], ['Register printer','printer-register'], ['Assign printer','printer-assign']);
path('Offering', ['Item','/v1/ticketing/items'], ['Price','/v1/ticketing/tariffs'], ['Rate review','/v1/ticketing/tariffs/approve'], ['Time slots','/v1/ticketing/slots']);
path('Cash handover', ['Issue cash','till-issue'], ['Count','till-accept'], ['Close shift','till-close'], ['Receive','till-receive'], ['Variance review if needed','till-decide']);
path('Reprint', ['Request','reprint-request slip-reprint-request'], ['Decision','reprint-approve reprint-reject slip-reprint-approve slip-reprint-reject'], ['Print if approved','reprint-print slip-reprint-print']);
path('Refund', ['Request','refund-request'], ['Decision','refund-approve refund-reject'], ['Payment if approved','refund-retry refund-pay amenity-refund-pay']);
path('Admission exception', ['Review scan','exception-approve exception-reject'], ['Resolve held scan if needed','quarantine-resolve']);
path('Bank settlement', ['Import','bank-import'], ['Match','bank-match bank-rematch'], ['Confirm','bank-confirm bank-reject']);
path('Donation', ['Receipt','donation-issue'], ['Deposit','remittance-record'], ['Review','remittance-accept remittance-reject']);
path('Receipt correction', ['Request','correction-reissue correction-void'], ['Decision','correction-approve correction-reject']);
path('Hundi', ['Open','box-open'], ['Count','hundi-count'], ['Witness','hundi-witness'], ['Finalise','hundi-finalize'], ['Deposit','hundi-remit']);
path('Valuables', ['Custody','valuable-custody'], ['Value','valuable-value'], ['Verification','valuable-verify']);
path('Room setup', ['Facility','facility-create'], ['Room type','roomtype-create'], ['Rooms','room-register']);
path('Rate', ['Proposal','rate-propose'], ['Review','rate-approve rate-reject rate-decide']);
path('Stay', ['Booking','booking-create'], ['Check in','booking-checkin'], ['Check out','booking-checkout']);
path('Housekeeping', ['Assign','task-claim task-assign'], ['Start','task-start'], ['Clean','task-complete'], ['Inspect','task-pass task-fail'], ['Release','room-release']);
path('Meal service', ['Issue coupon','coupon-issue'], ['Serve','coupon-serve coupon-fulfil']);
path('Kitchen', ['Plan','plan-create'], ['Produce','batch-produce'], ['Reconcile','plan-close']);
path('Supplies', ['Request','request-create'], ['Decision','request-approve request-reject'], ['Delivery','/v1/stores/receipts'], ['Kitchen issue','issue-record'], ['Confirm','issue-acknowledge']);
path('Purchase', ['Request','indent-raise'], ['Review','indent-decide'], ['Quotes','quote-record'], ['Order','order-prepare'], ['Decision','order-decide']);
path('Invoice', ['Record','invoice-record'], ['Review','invoice-decide'], ['Release if approved','invoice-release']);
path('Asset', ['Register','asset-register'], ['Custody','custody-assign'], ['Verify','asset-verify']);
path('Repair', ['Report','fault-report'], ['Assign','order-assign'], ['Repair','order-repair order-rework'], ['Sign off','order-sign-off']);
path('Property', ['Register','property-register'], ['Lease','lease-propose'], ['Decision','lease-approve lease-reject'], ['Rent due','demand-raise'], ['Receipt','/v1/estate/receipts']);
path('Complaint', ['Record','grievance-record'], ['Assign','grievance-assign'], ['Respond','grievance-respond'], ['Resolve','grievance-resolve']);
path('Missing person', ['Report','missing-record'], ['Locate','missing-found'], ['Reunite','missing-reunite'], ['Close','missing-close']);
path('Ritual', ['Schedule','ritual-schedule'], ['Assign priest','ritual-assign'], ['Record service','ritual-fulfil']);
path('Cleaning round', ['Schedule','sanitation-schedule'], ['Assign','sanitation-assign'], ['Submit','sanitation-submit'], ['Inspect','sanitation-inspect sanitation-reinspect']);
path('Festival', ['Plan','festival-create'], ['Submit','festival-submit'], ['Decision','festival-decide'], ['Go live','festival-live'], ['Close','festival-close']);
path('Incident', ['Report','festival-incident-report'], ['Acknowledge','festival-incident-ack'], ['Resolve','festival-incident-resolve']);
path('Pilgrim service', ['Booking','amenity-service-book'], ['Completion','amenity-service-complete']);
path('Item custody', ['Deposit','amenity-deposit'], ['Return','amenity-return']);
path('Parking', ['Entry','amenity-park'], ['Exit','amenity-unpark']);
path('Heritage custody', ['Request','heritage-issue-request'], ['Authorise','heritage-issue-authorise'], ['Hand over','heritage-issue-handover'], ['Return','heritage-issue-return'], ['Receive','heritage-issue-receive']);
path('Heritage register', ['Intake','heritage-intake'], ['Valuation','heritage-value']);
path('Tender', ['Draft','tender-create tender-revise'], ['Route','tender-route'], ['Sanction','tender-sanction'], ['Publish','tender-publish'], ['Open bids','tender-open'], ['Award','tender-award']);
path('Contract', ['Create','contract-create'], ['Accept','contract-accept'], ['Execute','contract-execute'], ['Complete','contract-complete'], ['Close','contract-close']);
path('Decision', ['Resolution','governance-resolution-new'], ['Vote','governance-vote'], ['Close vote','governance-close'], ['Sign','governance-sign']);
path('Government case', ['Open','governance-case-new'], ['Route','governance-case-route'], ['Review','governance-case-review governance-case-advise'], ['Decide','governance-case-decide']);
path('Shift', ['Schedule','staffing-shift-new'], ['Assign','staffing-assign'], ['Publish','staffing-publish'], ['Attendance','staffing-attendance']);
path('Payroll', ['Prepare','staffing-payroll-new'], ['Decision','staffing-payroll-decide'], ['Export','payroll-send']);
path('Budget', ['Propose','staffing-budget-new budget-record'], ['Decision','staffing-budget-decide budget-decide'], ['Actuals','staffing-budget-actual']);
path('Oversight', ['Acknowledge','oversight-acknowledge'], ['Respond','oversight-respond'], ['Remediation','oversight-set-steps oversight-step-report'], ['Verify','oversight-close oversight-return']);
path('Visit', ['Schedule','oversight-visit-new'], ['Record findings','oversight-visit-record']);
path('Scholarship', ['Apply','application-create'], ['Verify','application-verify'], ['Decision','application-award application-decline'], ['Disburse if approved','application-disburse']);
path('Programme', ['Book','programme-book'], ['Payment','programme-payment'], ['Complete','programme-complete']);
path('Course', ['Create','course-create'], ['Open','course-open'], ['Enrol','course-enrol'], ['Attendance','course-attendance'], ['Close','course-close']);
path('Publication', ['Create','publication-create'], ['Rights','publication-rights'], ['Review','publication-clear publication-reject']);
path('Service closure', ['Propose','closure-propose'], ['Confirm','closure-confirm'], ['Reopen','closure-reopen closure-reopen-confirm closure-resume']);
path('Evidence export', ['Request','oversight-export-new export-request'], ['Decision','oversight-export-decide export-approve export-reject']);

export function routeFor(name, action) {
  if (/-module-(approve|propose|reject)$/.test(name)) {
    const index = name.endsWith('-propose') ? 0 : 1;
    const stages = ['Proposal','Independent decision'];
    return { name: 'Module change', stages, index, label: stages[index] };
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
function available(root) {
  return [...root.querySelectorAll('form[data-drawer-form]')].filter(form =>
    !form.closest('[hidden],[inert],details:not([open])') &&
    form.querySelector('button[type=submit]:not(:disabled):not([hidden])') && form.getClientRects().length);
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
  const route = routeFor(form.dataset.form ?? '', form.getAttribute('action'));
  if (route) return route;
  const label = labelOf(form);
  return { name: label, stages: [label, 'Check the result'], index: 0, label };
}

// On a record, show a single path only when all its available actions agree.
// On a list, keep the paths beside the relevant forms, outside repeated rows.
export function guideWork(root) {
  if (!root || root.querySelector('[data-module-milestones]')) return;
  const body = root.querySelector('.drawer-body,[data-page-body]');
  if (!body || body.querySelector('.work-guide,[data-setup-progress]')) return;
  if (!body.dataset.journeyBound) {
    body.dataset.journeyBound = '1';
    body.addEventListener('toggle', event => {
      if (event.target.matches('details') && event.target.querySelector('form[data-drawer-form]')) guideWork(root);
    }, true);
  }
  body.querySelectorAll('[data-journey]').forEach(el => el.remove());
  const all = available(body);
  const forms = all.filter(f => !f.closest('tr'));
  for (const form of all.filter(f => f.closest('tr'))) {
    const description = routeOf(form).stages.join(' → ');
    const button = form.querySelector('button[type=submit]:not(:disabled):not([hidden])');
    if (!button.title) button.title = description;
    if (!button.hasAttribute('aria-description')) button.setAttribute('aria-description', description);
  }
  if (!forms.length) return;
  const choice = element('section', '', 'journey');
  choice.dataset.journey = '';
  choice.setAttribute('aria-label', 'Available work');
  const routes = forms.map(routeOf);
  if (routes[0] && routes.every(r => r?.name === routes[0].name && r.index === routes[0].index)) {
    showRoute(choice, routes[0]);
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
      const link = element('button', label, 'btn-secondary');
      link.type = 'button';
      link.addEventListener('click', () => { details.open = false; goTo(form); });
      details.append(link);
    }
    choice.append(details);
  }
  if (choice.childElementCount) body.prepend(choice);
  if (forms.length > 1 && !choice.querySelector('ol')) {
    // Attach specific paths once, before interaction. Moving controls during
    // focus can cause a pointer click to land on a different action.
    const seen = new Set();
    for (const form of forms) {
      const route = routeFor(form.dataset.form, form.getAttribute('action'));
      if (!route || seen.has(route)) continue;
      seen.add(route);
      const local = element('div', '', 'journey-focus');
      local.dataset.journey = '';
      showRoute(local, route);
      const tip = form.previousElementSibling;
      (tip?.matches('.task-tip') ? tip : form).before(local);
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
  return step ? step.name + ' · ' + step.label + ' saved. Check the updated status.' : 'Saved. Check the updated record.';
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
