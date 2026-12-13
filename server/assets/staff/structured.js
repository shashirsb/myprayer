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
  indent: ['Items to purchase', ';', ['Item','Quantity','Estimated rate (₹)']],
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

export function decodeRows(key, value) {
  const sep = schemas[key][1];
  return value.split(key in lists ? ',' : '\n').filter(s => s.trim()).map(line => {
    const parts = (key === 'invoice' ? line.split(/[=@+]/) : sep ? line.split(sep) : [line]).map(x => x.trim());
    if (key === 'checks') return [parts[0], parts.includes('critical'), parts.includes('photo')];
    if (key === 'bank' && parts.length > 6) return [...parts.slice(0,5), parts.slice(5).join(', ')];
    return parts;
  });
}

export function encodeRows(key, rows) {
  return rows.filter(row => row.some(Boolean)).map(row => {
    if (key === 'checks') return [row[0], row[1] && 'critical', row[2] && 'photo'].filter(Boolean).join('; ');
    if (key === 'invoice') return row[0] + '=' + row[1] + '@' + row[2] + '+' + row[3];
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
      const data = controls.map(c => c.type === 'checkbox' ? c.checked : c.value.trim());
      controls.forEach((c,i) => {
        c.required = !optional.includes(i) && (required || data.some(Boolean));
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
      const options = name === 'Item' ? items : choices[name];
      const c = element(options ? 'select' : 'input');
      const value = data[i] ?? '';
      if (options) {
        c.add(new Option('Choose…', ''));
        for (const [id,text] of options) c.add(new Option(text,id,id === value,id === value));
      } else if (key === 'checks' && i > 0) {
        c.type = 'checkbox';
        c.checked = c.defaultChecked = !!value;
      } else {
        if (/date$/i.test(name)) c.type = 'date';
        if (/time/i.test(name)) c.type = 'time';
        if (/₹|quantity|weight/i.test(name)) c.inputMode = 'decimal';
        if (/^(Days|Line number|Step number)$/.test(name)) c.inputMode = 'numeric';
        c.defaultValue = c.value = value;
      }
      const l = element('label', name + (optional.includes(i) && c.type !== 'checkbox' ? ' (optional)' : ''));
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

export function enhanceInputs(root) {
  if (!root) return;
  for (const c of root.querySelectorAll('[data-rows]')) if (!c.closest('[hidden]')) rowEditor(c);
  for (const c of root.querySelectorAll('input[pattern]:not([type])')) {
    if (c.pattern === String.raw`\d{4}-\d{2}-\d{2}` && (!c.value || /^\d{4}-\d{2}-\d{2}$/.test(c.value))) c.type = 'date';
  }
  for (const role of root.querySelectorAll('[data-form="roster-propose"] select[name="role"]')) {
    function update() {
      for (const c of role.form.querySelectorAll('[data-roles]')) {
        const allowed = c.dataset.roles.split(' ').includes(role.value);
        c.disabled = c.closest('label').hidden = !allowed;
        if (!allowed) c.checked = false;
      }
    }
    role.onchange = update;
    role.form.addEventListener('reset', () => queueMicrotask(update));
    update();
  }
}
