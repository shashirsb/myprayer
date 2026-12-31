// Public cleanliness report page (Phase 10): posts the report or the status check as JSON to the same origin and shows only what the server returns.
// The request key stays the same until the server confirms, so a retried submission (network error, double click) is idempotent.
const S = JSON.parse(document.getElementById('cleanliness-strings').textContent);
const newKey = () => 'clr-' + (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const text = (tag, value, attrs = {}) => { const el = document.createElement(tag); el.textContent = value; for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); return el; };
const when = iso => new Intl.DateTimeFormat(S.lang === 'kn' ? 'kn-IN' : 'en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
const fieldOf = { area_required: 'area', category_required: 'category', description_too_long: 'description', photo_type_not_allowed: 'photo', photo_too_large: 'photo' };
async function postJson(url, payload) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  return { ok: response.ok, result: await response.json().catch(() => ({})) };
}
function showError(form, code) {
  const error = form.querySelector('[data-error]');
  error.textContent = S.errors[code] ?? S.errors.generic;
  const field = document.getElementById(fieldOf[code] ?? '');
  if (field && form.contains(field)) { field.setAttribute('aria-invalid', 'true'); field.focus(); }
}
const clear = form => { form.querySelector('[data-error]').textContent = ''; for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid'); };
const toBase64 = file => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] ?? ''); r.onerror = reject; r.readAsDataURL(file); });
const report = document.getElementById('report-form');
let key = newKey();
if (report) report.addEventListener('submit', async event => {
  event.preventDefault(); clear(report);
  const payload = { requestKey: key, language: S.lang, area: report.elements.area.value, category: report.elements.category.value, description: report.elements.description.value };
  if (!payload.area) return showError(report, 'area_required');
  if (!payload.category) return showError(report, 'category_required');
  const file = report.elements.photo.files[0];
  if (file) { if (!['image/jpeg', 'image/png'].includes(file.type)) return showError(report, 'photo_type_not_allowed'); if (file.size > 262144) return showError(report, 'photo_too_large'); payload.photo = { contentType: file.type, base64: await toBase64(file) }; }
  let r; try { r = await postJson(report.action, payload); } catch { return showError(report, 'generic'); }
  if (!r.ok) return showError(report, r.result.error);
  key = newKey();
  const box = report.parentElement.querySelector('[data-result]');
  const kids = [text('p', S.received), text('p', `${S.reference}: ${r.result.reference}`, { 'data-reference': '' })];
  if (r.result.accessCode) { kids.push(text('p', `${S.accessCode}: ${r.result.accessCode}`, { 'data-access-code': '' }), text('p', S.keep)); }
  if (r.result.joined) kids.push(text('p', S.joined));
  box.replaceChildren(...kids); box.hidden = false; box.focus(); report.reset();
});
const status = document.getElementById('status-form');
status.addEventListener('submit', async event => {
  event.preventDefault(); clear(status);
  let r; try { r = await postJson(status.action, { reference: status.elements.reference.value, accessCode: status.elements.accessCode.value }); } catch { return showError(status, 'generic'); }
  if (!r.ok) return showError(status, r.result.error);
  const box = document.querySelector('[data-status-result]');
  box.replaceChildren(text('p', `${S.reference}: ${r.result.reference}`), text('p', `${S.place}: ${r.result.area}`), text('p', `${S.receivedOn}: ${when(r.result.receivedAt)}`),
    text('p', `${S.status}: ${S.statusLabels[r.result.status] ?? r.result.status}`, { 'data-status': r.result.status })); box.hidden = false; box.focus();
});
