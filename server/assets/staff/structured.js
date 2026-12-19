// Each entry describes the existing wire format, its visible columns and optional cells.
const lists = {
  aliases: 'Other name', 'contract.duties': 'Duty', evidenceRefs: 'Evidence reference',
  roomLabels: 'Room number', zones: 'Zone', classes: 'Eligible class', services: 'Non-clinical service',
  'parameters.docTypes': 'Document type', times: 'Start time (IST)',
};
const schemas = {
  ...Object.fromEntries(Object.entries(lists).map(([key,label]) => [key, [label, '', [label]]])),
  waypoints: ['Route', '', ['Waypoint']], route: ['Route (at least two stops)', '', ['Waypoint']],
  diversion: ['Accessible diversion', '', ['Waypoint']], stops: ['Shuttle route', '', ['Stop']],
  departures: ['Shuttle departures', '', ['Departure time']], present: ['Panel attendance', '', ['Member present']],
  timings: ['Darshan hours (IST)', '|', ['Session','Opening time','Closing time']],
  checks: ['Cleaning checklist', ';', ['Task','Critical','Photo required'], [1,2]],
  entries: ['Calendar entries', ';', ['Date','Tithi','Paksha','Festival'], [1,2,3]],
  // Name and unit are asked only for other goods (bulbs, pooja items...); the wire format keeps them last: item;quantity;rate[;name;unit].
  indent: ['Items to purchase', ';', ['Item','What exactly','Counted in','Quantity','Estimated rate (₹)'], [1,2]],
  invoice: ['Invoice items', '=@+', ['Line number','Quantity','Unit rate (₹)','Tax (₹)']],
  rates: ['Quotation', '=', ['Line number','Rate (₹)']],
  bid: ['Bid prices', '=', ['Item code','Rate (₹)']],
  contract: ['Contract items', '=', ['Line number','Item code']],
  ceilings: ['Quantity limits', '=', ['Item code','Maximum quantity']],
  milestones: ['Milestones (weights must total 100)', ';', ['Milestone','Due date','Weight (%)']],
  prices: ['Festival prices', '|', ['Item code','Name','Counter kind','Price (₹)']],
  bank: ['Statement transactions', ',', ['Date','Direction','Amount (₹)','Reference','Bank transaction number','Narration'], [4,5]],
  map: ['Budget accounts', '=', ['Budget line','Account codes (separate with commas)']],
  members: ['Committee members', '|', ['Person','Seat']],
  budget: ['Budget lines', '|', ['Code','Budget head','Amount (₹)']],
  directions: ['Directions', '|', ['Instruction','Days','Responsible office']],
  findings: ['Inspection findings', '|', ['Category','Severity','Finding']],
  review: ['Review findings', '|', ['Finding','Owner','Due date']],
  steps: ['Remediation steps', '|', ['Work to complete','Days']],
  results: ['Verification', '|', ['Step number','Decision','Note']],
};
const choices = {
  Direction: [['CR','Credit (money in)'],['DR','Debit (money out)']],
  Seat: [['chair','Chair'],['member','Member'],['trustee','Trustee']],
  'Responsible office': [['temple','Temple'],['ministry','Ministry']],
  Decision: [['verified','Verified'],['returned','Returned']],
};

const isGoods = item => String(item).startsWith('goods:');

export function decodeRows(key, value) {
  const sep = schemas[key][1];
  return value.split(key in lists ? ',' : '\n').filter(s => s.trim()).map(line => {
    const parts = (key === 'invoice' ? line.split(/[=@+]/) : sep ? line.split(sep) : [line]).map(x => x.trim());
    if (key === 'checks') return [parts[0], parts.includes('critical'), parts.includes('photo')];
    if (key === 'indent') return [parts[0], parts[3] ?? '', parts[4] ?? '', parts[1] ?? '', parts[2] ?? ''];
    if (key === 'bank' && parts.length > 6) return [...parts.slice(0,5), parts.slice(5).join(', ')];
    return parts;
  });
}

export function encodeRows(key, rows) {
  return rows.filter(row => row.some(Boolean)).map(row => {
    if (key === 'checks') return [row[0], row[1] && 'critical', row[2] && 'photo'].filter(Boolean).join('; ');
    if (key === 'invoice') return row[0] + '=' + row[1] + '@' + row[2] + '+' + row[3];
    if (key === 'indent') return [row[0], row[3], row[4], ...(isGoods(row[0]) ? [row[1], row[2]] : [])].join(';');
    return row.join(schemas[key][1]);
  }).join(key in lists ? ',' : '\n');
}

function element(tag, text) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  return el;
}

function rowEditor(source) {
  const key = source.dataset.rows;
  const label = source.closest('label');
  if (!label || !schemas[key] || source.disabled || source.readOnly) return;
  const [title, sep, columns, optional = []] = schemas[key];
  const items = source.dataset.options && JSON.parse(source.dataset.options);
  const units = source.dataset.units && JSON.parse(source.dataset.units).map(u => [u, u]);
  const required = source.required;
  const fieldset = element('fieldset');
  fieldset.className = 'staff-rows';
  const rows = element('div');
  const add = element('button', 'Add row');
  add.type = 'button';
  fieldset.append(element('legend', title + (required ? '' : ' (optional)')), rows, add);
  if (key === 'entries') fieldset.prepend(element('p','Enter a tithi or festival for each date.'));
  if (items && !items.length) fieldset.append(element('p','Ask the store manager to add an ingredient or consumable before raising a request.'));
  // Keep the original named control for the existing form serializer and draft detector.
  const initial = source.defaultValue;
  source.required = false;
  source.removeAttribute('pattern');
  label.hidden = true;
  label.after(fieldset);
  function sync() {
    const values = [...rows.children].map(row => {
      const controls = [...row.querySelectorAll('input,select')];
      const goods = key === 'indent' && isGoods(controls[0].value);
      if (key === 'indent') for (const c of [controls[1], controls[2]]) { c.disabled = !goods; c.closest('label').hidden = !goods; }
      const data = controls.map(c => c.type === 'checkbox' ? c.checked : c.value.trim());
      controls.forEach((c,i) => {
        c.required = (goods || !optional.includes(i)) && (required || data.some(Boolean));
        const delimiters = key in lists ? ',' : sep;
        const invalid = c.type !== 'checkbox' && !(key === 'bank' && i === 5) && [...delimiters].some(d => data[i].includes(d));
        c.setCustomValidity(invalid ? 'Remove the separator character (' + delimiters + ') from this field.'
          : key === 'entries' && i === 1 && data.some(Boolean) && !data[1] && !data[3] ? 'Enter a tithi or festival.' : '');
      });
      row.lastChild.disabled = required && rows.children.length === 1;
      return data;
    });
    source.value = encodeRows(key, values);
    if (source.maxLength > 0 && source.value.length > source.maxLength)
      rows.querySelector('input,select').setCustomValidity('Shorten these entries to ' + source.maxLength + ' characters in total.');
  }
  function append(data = []) {
    const row = element('div');
    row.className = 'staff-row';
    columns.forEach((name,i) => {
      // A column named Person takes its choices from data-options too (committee members picked by name and phone).
      const options = name === 'Item' || (name === 'Person' && items) ? items : name === 'Counted in' ? units : choices[name];
      const c = element(options ? 'select' : 'input');
      const value = data[i] ?? '';
      if (options) {
        c.add(new Option('Choose…', ''));
        for (const [id,text] of options) c.add(new Option(text,id,id === value,id === value));
      } else if (key === 'checks' && i > 0) {
        c.type = 'checkbox';
        c.checked = c.defaultChecked = !!value;
      } else {
        if (name === 'What exactly') { c.minLength = 2; c.maxLength = 80; c.placeholder = 'LED bulb 9W, white'; }
        if (/date$/i.test(name)) c.type = 'date';
        if (/time/i.test(name)) c.type = 'time';
        if (/₹|quantity|weight/i.test(name)) c.inputMode = 'decimal';
        if (/^(Days|Line number|Step number)$/.test(name)) c.inputMode = 'numeric';
        c.defaultValue = c.value = value;
      }
      const l = element('label', name + (optional.includes(i) && c.type !== 'checkbox' && key !== 'indent' ? ' (optional)' : ''));
      l.append(c);
      row.append(l);
    });
    const remove = element('button','Remove');
    remove.type = 'button';
    remove.onclick = () => { row.remove(); sync(); add.focus(); };
    row.append(remove);
    rows.append(row);
    return row;
  }
  function reset(value) {
    rows.replaceChildren();
    decodeRows(key,value).forEach(append);
    if (!rows.children.length) append();
    sync();
  }
  rows.oninput = rows.onchange = sync;
  add.onclick = () => { const row = append(); sync(); row.querySelector('input,select').focus(); };
  source.form?.addEventListener('reset', () => queueMicrotask(() => reset(initial)));
  reset(source.value);
}

function updateApprovalRoute(event) {
  const check = event.currentTarget;
  const form = check.form;
  form.querySelector('button[type="submit"]').textContent = check.checked ? 'Approve and send to Ministry' : 'Approve';
  const order = form.querySelector('[data-authority-order]');
  if (order) {
    order.disabled = check.checked;
    order.closest('details').hidden = check.checked;
  }
}

export function enhanceInputs(root) {
  if (!root) return;
  for (const check of root.querySelectorAll('[data-form="roster-approve"] input[name="ministryReview"]')) {
    check.addEventListener('change', updateApprovalRoute);
    updateApprovalRoute({ currentTarget: check });
  }
  for (const form of root.querySelectorAll("form[data-form]")) dependentChoices(form);
  for (const form of root.querySelectorAll('form:has([data-pricing-lines])')) pricingForm(form);
  for (const c of root.querySelectorAll('[data-rows]')) if (!c.closest('[hidden]')) rowEditor(c);
  for (const c of root.querySelectorAll('input[pattern]:not([type])')) {
    if (c.pattern === String.raw`\d{4}-\d{2}-\d{2}` && (!c.value || /^\d{4}-\d{2}-\d{2}$/.test(c.value))) c.type = 'date';
  }
  for (const role of root.querySelectorAll('[data-form="roster-propose"] select[name="role"]')) {
    const count = role.form.querySelector('[data-permission-count]');
    const review = role.form.querySelector('[name="ministryReview"]');
    function summary() {
      const eligible = [...role.form.querySelectorAll('[data-roles]:enabled')];
      if (count) count.textContent = '(' + eligible.filter(c => c.checked).length + ' of ' + eligible.length + ' selected)';
      const hint = role.form.querySelector('[data-review-path]');
      if (hint) hint.textContent = review?.checked
        ? 'After verification, the Executive Officer reviews first. Access waits for the District Commissioner.'
        : 'After verification, the Executive Officer decides unless they request Ministry review.';
    }
    role.form.addEventListener('change', summary);
    // Choosing another role ticks every permission it can hold (the officer unticks what the person should not hold).
    function update(chosen) {
      for (const c of role.form.querySelectorAll('[data-roles]')) {
        const allowed = c.dataset.roles.split(' ').includes(role.value);
        c.disabled = c.closest('label').hidden = !allowed;
        if (!allowed) c.checked = false;
        else if (chosen) c.checked = true;
      }
      for (const note of role.form.querySelectorAll('[data-role-note]')) note.hidden = note.dataset.roleNote !== role.value;
      // Job-bound roles ask for the work or case reference they cover.
      const counter = role.form.querySelector('[data-cashier-counter]');
      const station = role.form.querySelector('[data-station]');
      if (station) {
        const cashier = role.value==='cashier';
        if (counter) counter.hidden = counter.querySelector('select').disabled = !cashier;
        const manual = role.selectedOptions[0]?.hasAttribute('data-needs-station') && !(cashier && counter);
        station.hidden = station.querySelector('input').disabled = !manual;
        station.querySelector('input').required = !!manual && cashier;
      }
      summary();
      const needs = role.selectedOptions[0]?.dataset.needsRef || '';
      for (const box of role.form.querySelectorAll('[data-work-ref]')) {
        box.hidden = !needs;
        const input = box.querySelector('input');
        input.disabled = !needs; input.required = !!needs;
        for (const hint of box.querySelectorAll('[data-ref-kind]')) hint.hidden = hint.dataset.refKind !== needs;
      }
    }
    role.onchange = () => update(true);
    role.form.addEventListener('reset', () => queueMicrotask(() => update(false)));
    update(false);
  }
  // Add a staff member: contractor details only for a contractor's worker.
  for (const form of root.querySelectorAll('form[data-form="staff-add"]')) {
    const box = form.querySelector('[data-contractor-fields]');
    const sync = () => {
      const contractor = form.elements.kind.value === 'contractor';
      box.hidden = !contractor;
      for (const el of box.querySelectorAll('input')) el.disabled = !contractor;
      box.querySelector('[name="contractor.firm"]').required = contractor;
    };
    for (const r of form.querySelectorAll('[name=kind]')) r.addEventListener('change', sync);
    sync();
  }
  // "Propose a role" beside a person just added fills the propose form with their account ID.
  for (const link of root.querySelectorAll('[data-propose-for]')) {
    link.addEventListener('click', () => {
      const field = root.querySelector('form[data-form="roster-propose"] [name=account]');
      if (!field) return;
      field.value = link.dataset.proposeFor;
      queueMicrotask(() => field.form.querySelector('select[name=role]')?.focus());
    });
  }
}

// Keep request line numbers and catalogue codes out of the buyer's typing path.
function pricingForm(form) {
  const box = form.querySelector('[data-pricing-lines]');
  if (!box || box.dataset.ready) return;
  box.dataset.ready = 'true';
  const { indent, source, quote, tender, rateContract, justification } = form.elements;
  const help = form.querySelector('[data-price-help]');
  const drafts = new Map();
  let previous, previousQuote;
  function display(control, visible) {
    control.disabled = !visible;
    control.closest('label').hidden = !visible;
  }
  function refresh() {
    const request = indent.value;
    const lines = JSON.parse(indent.selectedOptions[0]?.dataset.lines || '[]');
    const active = source && { quotes: quote, tender, rate_contract: rateContract }[source.value];
    if (source) {
      for (const field of [quote, tender, rateContract]) display(field, field === active && !!request);
      for (const opt of quote.options) {
        if (opt.value) opt.disabled = opt.hidden = opt.dataset.indent !== request;
      }
      if (quote.selectedOptions[0]?.disabled) quote.value = '';
      if (quote.value !== previousQuote) justification.value = '';
      previousQuote = quote.value;
      display(justification, active === quote && quote.selectedOptions[0]?.dataset.higher === 'true');
      const empty = ![...active.options].some(opt => opt.value && !opt.disabled);
      help.textContent = !request ? 'Choose a request to see its pricing options.' : !empty ? ''
        : active === quote ? 'No current quotation for this request. Record one above or choose another price source.'
        : active === tender ? 'No approved tender awards for this temple. Choose another price source.'
        : 'No active rate contracts for today. Choose another price source.';
      help.hidden = !help.textContent;
      form.querySelector('button[type=submit]').disabled = !!request && empty;
    }
    const key = JSON.stringify([request, source?.value, active?.value]);
    if (previous === key) return;
    if (previous) drafts.set(previous, [...box.querySelectorAll('[data-line]')].map(c => c.value));
    previous = key;
    box.replaceChildren(box.querySelector('legend'));
    box.hidden = !request || !!source && (active === quote || !active.value);
    if (box.hidden) return;
    const options = active && JSON.parse(active.selectedOptions[0].dataset.items);
    lines.forEach(([n, title], index) => {
      const label = element('label', title);
      const field = element(options ? 'select' : 'input');
      field.dataset.line = n;
      field.required = true;
      if (options) {
        field.add(new Option('Choose matching item', ''));
        for (const [code, text] of options) field.add(new Option(text,code));
      } else {
        field.inputMode = 'decimal';
        field.pattern = '[0-9]+([.][0-9]{1,2})?';
        field.placeholder = 'Rate in rupees';
      }
      field.value = drafts.get(key)?.[index] ?? '';
      label.append(field);
      box.append(label);
    });
  }
  form.addEventListener('change', e => {
    if ([indent, source, quote, tender, rateContract].includes(e.target)) refresh();
  });
  form.addEventListener('reset', () => queueMicrotask(() => { previous = undefined; drafts.clear(); refresh(); }));
  refresh();
}

export function pricingValues(form) {
  const rows = [...form.querySelectorAll('[data-pricing-lines] [data-line]')];
  if (!rows.length) return {};
  const field = form.dataset.form === 'quote-record' ? 'rates' : 'items';
  return { [field]: rows.map(row => row.dataset.line + '=' + row.value.trim()).join('\n') };
}

// Dependent choices keep using the same named request fields and server-side checks.
function dependentChoices(form) {
  if (form.dataset.dependent) return;
  const get = name => form.elements.namedItem(name);
  const help = form.querySelector('[data-choice-help]');
  function visible(field, show) {
    field.disabled = !show;
    field.closest('label').hidden = !show;
  }
  function filter(select, allowed) {
    let available = 0;
    for (const option of select.options) {
      if (!option.value) continue;
      option.disabled = option.hidden = !allowed(option);
      if (!option.disabled) available++;
    }
    if (select.selectedOptions[0]?.disabled) select.value = '';
    return available;
  }
  const calendar = form.querySelector('[data-calendar-entry]');
  const temple = get('filters.temple');
  let sync;
  if (calendar) {
    sync = () => {
      const first = get('startDay').value, last = get('endDay').value;
      const ready = first && last && first <= last;
      const count = filter(calendar, o => ready && o.dataset.day >= first && o.dataset.day <= last);
      calendar.disabled = !count;
      const selected = calendar.selectedOptions[0]?.dataset;
      get('utsavaSource').value = selected?.source || '';
      get('utsavaEntry').value = selected?.ref || '';
      help.textContent = !ready ? 'Choose the first and last day to see matching calendar entries.'
        : !count ? 'No approved entry matches these dates. You can continue without a calendar link.' : '';
      help.hidden = !help.textContent;
    };
  } else if (form.dataset.form === 'succession-propose') {
    sync = () => {
      const assignment = get('assignment').selectedOptions[0]?.dataset;
      get('outgoing').value = assignment?.person || '';
      const count = filter(get('incoming'), o => assignment?.person && o.value !== assignment.person &&
        !JSON.parse(o.dataset.held).includes(assignment.role));
      get('incoming').disabled = !count;
      form.querySelector('button[type=submit]').disabled = !count;
      help.textContent = !assignment?.person ? 'Choose the person and role first.'
        : !count ? 'No eligible successor. Ask the staff administrator to check that another person is enrolled here and does not already hold this role.' : '';
      help.hidden = !help.textContent;
    };
  } else if (form.dataset.form === 'oversight-export-new' && temple?.tagName === 'SELECT') {
    sync = () => {
      const district = get('jurisdiction').value;
      filter(temple, o => o.dataset.district === district);
      temple.disabled = !district;
    };
  } else if (form.dataset.form === 'transfer-propose' && get('toTemple')) {
    sync = () => visible(get('toTemple'), get('type').value === 'temple');
  } else if (form.dataset.form === 'heritage-discrepancy-respond' && get('incident')) {
    sync = () => visible(get('incident'), get('action').value === 'incident');
  }
  if (!sync) return;
  form.dataset.dependent = 'true';
  form.addEventListener('change', sync);
  form.addEventListener('reset', () => queueMicrotask(sync));
  sync();
}
