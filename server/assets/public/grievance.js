// Public complaint page (module 10): posts the complaint or the status check as JSON to the same origin and shows only what the server
// returns. The request key stays the same until the server confirms, so a retried submission (network error, double click) is idempotent.
const S = JSON.parse(document.getElementById('grievance-strings').textContent);
const newKey = () => 'pub-' + (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const text = (tag, value, attrs = {}) => { const el = document.createElement(tag); el.textContent = value; for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
const when = iso => new Intl.DateTimeFormat(S.lang === 'kn' ? 'kn-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
function body(form) {
  const out = {};
  for (const el of form.elements) {
    if (!el.name || el.type === 'submit') continue;
    if (el.type === 'checkbox') { if (el.checked) out[el.name] = el.value; continue; }
    if (el.value !== '') out[el.name] = el.value;
  }
  return out;
}
async function post(form) {
  const response = await fetch(form.getAttribute('action'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body(form)) });
  return { ok: response.ok, result: await response.json().catch(() => ({})) };
}
const complaint = document.getElementById('grievance-form');
if (complaint) {
  complaint.elements.requestKey.value = newKey();
  complaint.addEventListener('submit', async event => {
    event.preventDefault();
    const error = complaint.querySelector('[data-error]'), button = complaint.querySelector('button');
    error.textContent = ''; button.disabled = true;
    try {
      const { ok, result } = await post(complaint);
      if (!ok) { error.textContent = S.errors[result.error] ?? S.errors.generic; return; }
      const box = document.querySelector('[data-result]');
      box.replaceChildren(text('p', S.received, { class: 'ok' }),
        Object.assign(document.createElement('dl'), {}),
        text('p', S.keep, { class: 'note' }));
      const dl = box.querySelector('dl');
      dl.append(text('dt', S.reference), text('dd', result.reference, { 'data-reference': result.reference }), text('dt', S.accessCode), text('dd', result.accessCode, { 'data-access-code': result.accessCode }),
        text('dt', S.dueBy), text('dd', when(result.responseDueAt)));
      box.hidden = false;
      complaint.reset();
      complaint.elements.requestKey.value = newKey();
      document.getElementById('reference').value = result.reference;
      box.querySelector('p').focus?.();
    } catch {
      error.textContent = S.errors.generic;   // same request key on retry: no duplicate complaint
    } finally { button.disabled = false; }
  });
}
const status = document.getElementById('status-form');
status.addEventListener('submit', async event => {
  event.preventDefault();
  const error = status.querySelector('[data-error]'), button = status.querySelector('button'), box = document.querySelector('[data-status-result]');
  error.textContent = ''; box.hidden = true; button.disabled = true;
  try {
    const { ok, result } = await post(status);
    if (!ok) { error.textContent = S.errors[result.error] ?? S.errors.not_found; return; }
    const dl = document.createElement('dl');
    dl.append(text('dt', S.reference), text('dd', result.reference), text('dt', S.category), text('dd', S.categories[result.category] ?? result.category),
      text('dt', S.status), text('dd', S.statusLabels[result.status] ?? result.status, { 'data-public-status-value': result.status }),
      text('dt', S.receivedOn), text('dd', when(result.receivedAt)), text('dt', S.dueBy), text('dd', when(result.responseDueAt)),
      text('dt', S.answer), result.response ? text('dd', result.response.text + ' (' + when(result.response.at) + ')', { 'data-public-response': '' }) : text('dd', S.noAnswer),
      ...(result.resolution ? [text('dt', S.resolution), text('dd', result.resolution.outcomeLabel + ': ' + result.resolution.summary, { 'data-public-resolution': result.resolution.outcome })] : []));
    box.replaceChildren(dl);
    box.hidden = false;
  } catch { error.textContent = S.errors.generic; } finally { button.disabled = false; }
});
