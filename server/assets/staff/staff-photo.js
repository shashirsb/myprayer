// Staff photo upload (PH-1, Shashi 2026-12-19). The chosen picture is shrunk here to a JPEG of at most 720 pixels, shown, and sent as the
// raw body to /v1/users/photo. On Add a person there is no account yet: the picture waits in this tab until the person is saved, then goes
// up from their page. The server checks the permission, one clear face and, when replacing, the reason.
const KEY = 'myp-staff-photo';
const say = {
  photo_no_face: 'No face found. Choose a clear, front-facing photo.',
  photo_many_faces: 'More than one face. Choose a photo of this person alone.',
  photo_unreadable: 'That picture could not be read. Choose a JPG or PNG photo.',
  invalid_photo: 'That picture could not be used. Choose a JPG or PNG photo up to 5 MB.',
  reason_required: 'Say why the photo is being replaced (at least 3 letters).',
  own_photo: 'You cannot add your own photo. Ask the Executive Officer.',
  photo_upload_unavailable: 'Photo upload is not available here. Record the photo desk reference instead.',
  permission_denied: 'You do not have access to add photos.',
};

async function shrink(file) {
  if (!file || !/^image\//.test(file.type) || file.size > 5 * 1024 * 1024) throw Error('invalid_photo');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.9));
  if (!blob) throw Error('invalid_photo');
  return { canvas, blob };
}
function show(box, canvas) {
  const frame = box.querySelector('[data-photo-frame]');
  if (!frame) return;
  canvas.setAttribute('aria-label', 'Chosen photo');
  frame.replaceChildren(canvas);
  frame.dataset.has = '';
}
async function send(account, blob, reason) {
  const url = '/v1/users/photo?' + new URLSearchParams({ account, ...(reason ? { reason } : {}) });
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, credentials: 'same-origin', body: blob });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(result.error || 'failed');
  return result;
}

document.addEventListener('change', async event => {
  const input = event.target.closest?.('[data-staff-photo] input[type=file]');
  if (!input) return;
  const box = input.closest('[data-staff-photo]'), status = box.querySelector('[data-photo-status]');
  try {
    const { canvas, blob } = await shrink(input.files[0]);
    show(box, canvas);
    box.photo = blob;
    status.textContent = box.hasAttribute('data-pending') ? 'Photo chosen. It is saved when you send this page.' : 'Photo chosen. Press Save photo.';
    const save = box.querySelector('[data-photo-save]'); if (save) save.disabled = false;
  } catch (error) { box.photo = null; status.textContent = say[error.message] ?? say.invalid_photo; }
});

document.addEventListener('click', async event => {
  const button = event.target.closest?.('[data-staff-photo] [data-photo-save]');
  if (!button) return;
  event.preventDefault();
  const box = button.closest('[data-staff-photo]'), status = box.querySelector('[data-photo-status]');
  if (!box.photo) { status.textContent = 'Choose a photo first.'; return; }
  button.disabled = true; status.textContent = 'Saving the photo…';
  try {
    await send(box.dataset.account, box.photo, box.querySelector('[name=photoReason]')?.value.trim() ?? '');
    location.reload();
  } catch (error) { button.disabled = false; status.textContent = say[error.message] ?? 'The photo could not be saved. Check your connection and try again.'; }
});

// Add a person: keep the chosen photo for this tab until the person exists.
document.addEventListener('submit', event => {
  const form = event.target.closest?.('form[data-form=user-add]');
  const box = form?.querySelector('[data-staff-photo][data-pending]');
  if (!box?.photo) return;
  const login = form.elements.login.value.trim().toLowerCase();
  const reader = new FileReader();
  reader.onload = () => { try { sessionStorage.setItem(KEY, JSON.stringify({ login, at: Date.now(), data: reader.result })); } catch { /* too large or blocked */ } };
  reader.readAsDataURL(box.photo);
}, true);

// The person's page right after Add a person: send the waiting photo once.
(async () => {
  const box = document.querySelector('[data-staff-photo][data-account]');
  let waiting = null;
  try { waiting = JSON.parse(sessionStorage.getItem(KEY) ?? 'null'); } catch { /* storage unavailable */ }
  if (!box || !waiting || Date.now() - waiting.at > 30 * 60_000 || waiting.login !== box.dataset.account || box.hasAttribute('data-has-photo')) return;
  sessionStorage.removeItem(KEY);
  const status = box.querySelector('[data-photo-status]');
  status.textContent = 'Saving the photo you chose…';
  try {
    const bytes = Uint8Array.from(atob(String(waiting.data).split(',')[1] ?? ''), c => c.charCodeAt(0));
    const blob = new Blob([bytes], { type: 'image/jpeg' });
    await send(box.dataset.account, blob, '');
    location.reload();
  } catch (error) { status.textContent = (say[error.message] ?? 'The photo could not be saved.') + ' Choose it again below.'; }
})();
