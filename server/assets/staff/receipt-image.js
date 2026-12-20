// Receipt photo at the counter: Take photo (live camera on phone or desktop, or the device's camera picker where live capture is not
// available) or Choose from gallery or files. The chosen image is redrawn on a canvas (applying its orientation, at most 2048 px on the
// long side) and re-encoded as JPEG, so camera metadata never leaves the device; the server validates and strips it again. A preview
// allows retake or replacement before upload. The server validates, resizes it to the A4 photo box and keeps only that copy, in private
// object storage. Nothing is kept in the page after the drawer reloads.
const maxSide = 2048;
const maxBytes = 5 * 1024 * 1024;
const messages = {
  image_missing: 'No image was received. Choose or take a photo again.',
  image_too_large: 'The image is larger than 5 MB. Take the photo again or choose a smaller one.',
  unsupported_image_type: 'Only JPEG or PNG images can be attached.',
  image_type_mismatch: 'The file is not the type it claims to be. Choose another image.',
  invalid_image: 'The image could not be read. Choose another image.',
  image_dimensions: 'The image is too small or too large in pixels. Take the photo again.',
  unsupported_image_encoding: 'This image format variant cannot be used. Take the photo again or choose another image.',
  image_budget_exceeded: 'The image could not be made small enough to store. Take the photo again.',
  image_storage_unavailable: 'The photo could not be stored right now. The order is safe; try again shortly.',
  receipt_image_locked: 'Tickets have already been printed with the attached photo; it can no longer be changed.',
  receipt_image_changed_meanwhile: 'The photo was changed at another counter. Reload to see it.',
  image_not_required: 'This receipt does not need a photo.',
  receipt_refunded: 'This receipt has been refunded.',
  permission_denied: 'You are not allowed to attach a photo to this receipt.',
  fund_image_locked: 'This record is locked (remitted, certified, voided or finalized); its photo can no longer be changed.',
  fund_image_changed_meanwhile: 'The photo was changed by someone else. Reload to see it.',
  image_not_enabled: 'Photos are not enabled for this record at this temple.',
  receipt_voided: 'This receipt is voided.',
  origin_denied: 'Reload the page and try again.',
};
let live = null;
let pending = null; // { blob, url }

function stopLive() { live?.stream.getTracks().forEach(t => t.stop()); live = null; }
function parts(box) {
  const q = s => box.querySelector(s);
  return { live: q('[data-image-live]'), video: q('[data-image-video]'), preview: q('[data-image-preview]'), img: q('[data-image-preview-img]'),
    info: q('[data-image-preview-info]'), error: q('[data-image-error]'), progress: q('[data-image-progress]'), actions: q('.image-actions') };
}
function reset(box) {
  const p = parts(box);
  stopLive();
  if (pending) URL.revokeObjectURL(pending.url);
  pending = null;
  p.live.hidden = true; p.preview.hidden = true; p.actions.hidden = false; p.img.removeAttribute('src');
}
function encode(source, width, height) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob(b => b ? resolve({ blob: b, width: canvas.width, height: canvas.height }) : reject(new Error('invalid_image')), 'image/jpeg', 0.88));
}
async function fromFile(file) {
  if (!file) throw new Error('image_missing');
  if (file.size > 40 * 1024 * 1024) throw new Error('image_too_large');
  let bitmap;
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error('invalid_image'); }
  try { return await encode(bitmap, bitmap.width, bitmap.height); } finally { bitmap.close?.(); }
}
function show(box, result) {
  const p = parts(box);
  if (result.blob.size > maxBytes) throw new Error('image_too_large');
  if (pending) URL.revokeObjectURL(pending.url);
  if (!box.isConnected) return;
  pending = { box, blob: result.blob, url: URL.createObjectURL(result.blob) };
  p.img.src = pending.url;
  p.info.textContent = `${result.width} × ${result.height} · ${Math.round(result.blob.size / 1024)} KB · JPEG`;
  p.live.hidden = true; p.actions.hidden = true; p.preview.hidden = false;
  p.preview.querySelector('[data-image-attach]').focus();
}
function fail(box, error) {
  const code = error?.code ?? error?.message;
  parts(box).error.textContent = messages[code] ?? (error?.name === 'NotAllowedError' ? 'Camera access was not allowed. Use Choose from gallery or files.'
    : error?.name === 'NotFoundError' ? 'No camera was found. Use Choose from gallery or files.' : 'The photo could not be attached. Try again.');
}

document.addEventListener('click', async event => {
  const box = event.target.closest?.('[data-image-capture]');
  if (!box) return;
  const p = parts(box);
  const is = name => event.target.closest(`[data-image-${name}]`);
  try {
    if (is('camera')) {
      p.error.textContent = '';
      reset(box);
      if (!navigator.mediaDevices?.getUserMedia) { box.querySelector('[data-image-camera-fallback]').click(); return; }
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false })
        .catch(error => { if (error?.name === 'NotAllowedError' || error?.name === 'NotFoundError') throw error; return null; });
      if (!stream) { box.querySelector('[data-image-camera-fallback]').click(); return; }
      if (!box.isConnected) { stream.getTracks().forEach(track => track.stop()); return; }
      live = { stream, box };
      p.video.srcObject = stream;
      p.live.hidden = false; p.actions.hidden = true;
      await p.video.play().catch(() => {});
      p.live.querySelector('[data-image-shoot]').focus();
    } else if (is('shoot')) {
      if (!live || !p.video.videoWidth) return;
      const result = await encode(p.video, p.video.videoWidth, p.video.videoHeight);
      stopLive();
      show(box, result);
    } else if (is('cancel') || is('retake')) {
      p.error.textContent = '';
      reset(box);
    } else if (is('attach')) {
      if (!pending) return;
      const button = is('attach');
      button.disabled = true; p.error.textContent = ''; p.progress.textContent = 'Uploading photo…';
      try {
        // Optional details form (for example an appraisal's reference and value): its fields travel as query parameters with the image.
        let uploadUrl = box.dataset.uploadUrl;
        const details = box.dataset.uploadForm ? document.getElementById(box.dataset.uploadForm) : null;
        if (details) {
          if (!details.reportValidity()) { button.disabled = false; p.progress.textContent = ''; return; }
          const u = new URL(uploadUrl, location.href);
          for (const [k, v] of new FormData(details)) u.searchParams.set(k, String(v));
          uploadUrl = u.pathname + u.search;
        }
        const response = await fetch(uploadUrl, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, credentials: 'same-origin', body: pending.blob });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw Object.assign(new Error(result.error ?? 'upload_failed'), { code: result.error });
        p.progress.textContent = result.replayed ? 'This photo is already attached.' : 'Photo attached.';
        reset(box);
        // The hundi count photo and the assets fault, check and repair photos sit inside their forms: refresh only the photo section, so what was typed stays on screen.
        const sectionSelector = /^\/v1\/(sanitation\/evidence|hundi\/openings\/image)\?/.test(box.dataset.uploadUrl) ? 'section.receipt-image' : '[data-repair-photos],[data-fault-photos],[data-verification-photos]';
        const photoSection = box.closest(sectionSelector);
        if (box.closest('[data-quick]')) {
          box.dispatchEvent(new CustomEvent('qp-result', { bubbles: true }));
          return;
        }
        if (!photoSection) { location.reload(); return; }
        // Keep the worker's draft and condition selection while refreshing the saved thumbnails.
        try {
          const page = await fetch(location.href, { credentials: 'same-origin', cache: 'no-store' });
          if (!page.ok) throw new Error('refresh_failed');
          const documentCopy = new DOMParser().parseFromString(await page.text(), 'text/html');
          const updated = Array.from(documentCopy.querySelectorAll(sectionSelector)).find(section =>
            section.querySelector('[data-upload-url]')?.dataset.uploadUrl === box.dataset.uploadUrl);
          if (!updated) throw new Error('order_changed');
          photoSection.replaceWith(updated);
          updated.querySelector('[data-image-camera]')?.focus();
        } catch {
          p.progress.textContent = 'Photo saved. The preview could not be refreshed. You can continue recording this step.';
        }
      } catch (error) {
        // The paid order and the preview stay as they are: the cashier can retry, retake or choose another image.
        p.progress.textContent = '';
        button.disabled = false;
        fail(box, error);
      }
    }
  } catch (error) {
    stopLive();
    p.live.hidden = true; p.actions.hidden = false;
    fail(box, error);
  }
});
document.addEventListener('change', async event => {
  const input = event.target.closest?.('[data-image-file], [data-image-camera-fallback]');
  const box = input?.closest('[data-image-capture]');
  if (!box) return;
  const p = parts(box);
  p.error.textContent = '';
  try { show(box, await fromFile(input.files?.[0])); } catch (error) { fail(box, error); } finally { input.value = ''; }
});
addEventListener('pagehide', stopLive);
new MutationObserver(() => {
  if (live && !live.box.isConnected) stopLive();
  if (pending && !pending.box.isConnected) {
    URL.revokeObjectURL(pending.url);
    pending = null;
  }
}).observe(document.body,{childList:true,subtree:true});

// Report a fault (Assets): choosing the asset opens its form at once; the Choose button stays for pages without scripts.
document.documentElement?.classList.add('am-js');
document.addEventListener?.('change', event => {
  const pick = event.target instanceof Element ? event.target.closest('[data-am-asset-pick]') : null;
  if (pick && pick.form) pick.form.requestSubmit ? pick.form.requestSubmit() : pick.form.submit();
});
