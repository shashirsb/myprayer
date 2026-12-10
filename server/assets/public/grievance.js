// Public complaint page (module 10): posts the complaint or the status check as JSON to the same origin and shows only what the server
// returns. The request key stays the same until the server confirms, so a retried submission (network error, double click) is idempotent.
// Accessibility (M10-04, pre-GCP batch 5): results are announced (role=status) and receive focus; an error names its field, which is marked
// aria-invalid, described by the error and focused. Also: status by a one-time SMS code, access-code recovery, attachments, appeal, feedback.
const S = JSON.parse(document.getElementById('grievance-strings').textContent);
const newKey = () => 'pub-' + (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const text = (tag, value, attrs = {}) => { const el = document.createElement(tag); el.textContent = value; for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
const when = iso => new Intl.DateTimeFormat(S.lang === 'kn' ? 'kn-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
// Which field an error is about (the server names the rule that failed).
const fieldOf = { description_required: 'description', invalid_contact: 'contact', contact_consent_required: 'consent', invalid_name: 'name', invalid_category: 'category',
  reason_required: 'appeal-reason', invalid_rating: 'rating-1', attachment_type_not_allowed: 'attach-file', attachment_too_large: 'attach-file', attachment_required: 'attach-file', attachment_name_required: 'attach-file' };
function body(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.type === 'submit' || el.type === 'button' || el.type === 'file') continue;
    if (el.type === 'checkbox' || el.type === 'radio') { if (el.checked) out[el.name] = el.value; continue; }
    if (el.value !== '') out[el.name] = el.value;
  }
  return out;
}
async function postJson(url, payload) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  return { ok: response.ok, result: await response.json().catch(() => ({})) };
}
function clearErrors(form) {
  const error = form.querySelector('[data-error]');
  error.textContent = '';
  for (const el of form.querySelectorAll('[aria-invalid]')) { el.removeAttribute('aria-invalid'); el.setAttribute('aria-describedby', (el.getAttribute('aria-describedby') ?? '').split(' ').filter(x => x && x !== error.id).join(' ')); }
}
function showError(form, code, fallback) {
  const error = form.querySelector('[data-error]');
  error.textContent = S.errors[code] ?? fallback ?? S.errors.generic;
  const field = document.getElementById(fieldOf[code] ?? '') ?? (String(code).startsWith('code_') ? form.elements.code : null);
  if (field && form.contains(field)) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-describedby', [...(field.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean), error.id].join(' '));
    field.focus();
  }
}
function announce(box, ...children) { box.replaceChildren(...children); box.hidden = false; box.focus(); }

const complaint = document.getElementById('grievance-form');
if (complaint) {
  complaint.elements.requestKey.value = newKey();
  complaint.addEventListener('submit', async event => {
    event.preventDefault();
    const button = complaint.querySelector('button');
    clearErrors(complaint); button.disabled = true;
    try {
      const { ok, result } = await postJson(complaint.getAttribute('action'), body(complaint));
      if (!ok) { showError(complaint, result.error); return; }
      const dl = document.createElement('dl');
      dl.append(text('dt', S.reference), text('dd', result.reference, { 'data-reference': result.reference }), text('dt', S.accessCode), text('dd', result.accessCode, { 'data-access-code': result.accessCode }),
        text('dt', S.dueBy), text('dd', when(result.responseDueAt)));
      complaint.reset();
      complaint.elements.requestKey.value = newKey();
      document.getElementById('reference').value = result.reference;
      announce(document.querySelector('[data-result]'), text('p', S.received, { class: 'ok' }), dl, text('p', S.keep, { class: 'note' }));
    } catch {
      showError(complaint, 'generic');   // same request key on retry: no duplicate complaint
    } finally { button.disabled = false; }
  });
}

// Status (reference and access code, or reference and a one-time code): the same rendering.
let current = null;   // { reference, accessCode } after a successful check with the access code
function statusView(result) {
  const dl = document.createElement('dl');
  dl.append(text('dt', S.reference), text('dd', result.reference), text('dt', S.category), text('dd', S.categories[result.category] ?? result.category),
    text('dt', S.status), text('dd', S.statusLabels[result.status] ?? result.status, { 'data-public-status-value': result.status }),
    text('dt', S.receivedOn), text('dd', when(result.receivedAt)), text('dt', S.dueBy), text('dd', when(result.responseDueAt)),
    text('dt', S.answer), result.response ? text('dd', result.response.text + ' (' + when(result.response.at) + ')', { 'data-public-response': '' }) : text('dd', S.noAnswer),
    ...(result.resolution ? [text('dt', S.resolution), text('dd', result.resolution.outcomeLabel + ': ' + result.resolution.summary, { 'data-public-resolution': result.resolution.outcome })] : []));
  return dl;
}
const status = document.getElementById('status-form');
status.addEventListener('submit', async event => {
  event.preventDefault();
  const button = status.querySelector('button'), box = document.querySelector('[data-status-result]');
  clearErrors(status); box.replaceChildren(); button.disabled = true;
  try {
    const { ok, result } = await postJson(status.getAttribute('action'), body(status));
    if (!ok) { showError(status, result.error, S.errors.not_found); return; }
    current = { reference: result.reference, accessCode: status.elements.accessCode.value };
    announce(box, statusView(result));
    const actions = document.getElementById('case-actions');
    actions.hidden = false;
    document.getElementById('support-appeal-form').hidden = !(result.status === 'resolved');
    document.getElementById('support-feedback-form').hidden = !(result.status === 'resolved');
  } catch { showError(status, 'generic'); } finally { button.disabled = false; }
});

// One-time code by SMS: step 1 sends the code (same answer whether or not the case has a mobile), step 2 verifies it.
for (const form of document.querySelectorAll('form[data-support-code]')) {
  const box = form.nextElementSibling, step = form.querySelector('[data-code-step]');
  const purpose = form.dataset.purpose;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    clearErrors(form);
    const { ok, result } = await postJson(form.getAttribute('action'), { reference: form.elements.reference.value, purpose }).catch(() => ({ ok: false, result: {} }));
    if (!ok) { showError(form, result.error); return; }
    step.hidden = false;
    announce(box, text('p', S.codeSent));
    form.elements.code.focus();
  });
  form.querySelector('[data-step="verify"]').addEventListener('click', async () => {
    clearErrors(form);
    const { ok, result } = await postJson(form.dataset.verify, { reference: form.elements.reference.value, code: form.elements.code.value, purpose }).catch(() => ({ ok: false, result: {} }));
    if (!ok) { showError(form, result.error); return; }
    form.elements.code.value = '';
    announce(box, purpose === 'status' ? statusView(result) : text('p', result.message ?? S.codeSent, { class: 'ok' }));
  });
}

// After a status check with the access code: attach a file, appeal or give feedback.
const actionsBox = document.querySelector('[data-actions-result]');
const caseForm = (id, payload, done) => {
  const form = document.getElementById(id);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!current) return;
    clearErrors(form);
    const button = form.querySelector('button[type=submit]'); button.disabled = true;
    try {
      const extra = await payload(form);
      if (extra.error) { showError(form, extra.error); return; }
      const { ok, result } = await postJson(form.getAttribute('action'), { ...current, ...extra });
      if (!ok) { showError(form, result.error); return; }
      form.reset();
      announce(actionsBox, text('p', done, { class: 'ok' }));
    } catch { showError(form, 'generic'); } finally { button.disabled = false; }
  });
};
const readFile = file => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] ?? ''); r.onerror = reject; r.readAsDataURL(file); });
caseForm('support-attach-form', async form => {
  const file = form.elements.file.files[0];
  if (!file) return { error: 'attachment_required' };
  return { requestKey: newKey(), name: file.name, content: await readFile(file) };
}, S.attached);
caseForm('support-appeal-form', async form => ({ requestKey: newKey(), reason: form.elements.reason.value }), S.appealed);
caseForm('support-feedback-form', async form => { const b = body(form); return b.rating ? b : { error: 'invalid_rating' }; }, S.thanks);
