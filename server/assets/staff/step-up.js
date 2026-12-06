// Face/liveness step-up inside the temple drawer (counter printing). Same capture as sign-in: a front frame, then a frame with the head
// turned the way the challenge asks; both go to the identity service's /v1/step-up endpoints for the drawer's purpose. On success the
// drawer is reloaded so the server shows the verified state. Nothing is stored in the page.
const post = async (url, body) => {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error ?? 'step_up_failed'), { code: result.error });
  return result;
};
const messages = {
  photo_verification_failed: 'The face check did not match. Try again.',
  photo_enrollment_required: 'This account has no enrolled photo. Ask the access administrator.',
  photo_provider_unavailable: 'The face check service is unavailable. Try again shortly.',
};
let state = null;
function stop() { state?.stream?.getTracks().forEach(track => track.stop()); state = null; }

document.addEventListener('click', async event => {
  const start = event.target.closest?.('[data-step-up-start]');
  const capture = event.target.closest?.('[data-step-up-capture]');
  if (!start && !capture) return;
  const box = event.target.closest('[data-step-up]');
  const panel = box.querySelector('[data-step-up-panel]'), preview = box.querySelector('[data-step-up-preview]');
  const instruction = box.querySelector('[data-step-up-instruction]'), error = box.querySelector('[data-step-up-error]'), button = box.querySelector('[data-step-up-capture]');
  error.textContent = '';
  try {
    if (start) {
      stop();
      const challenge = await post('/v1/step-up/start', { purpose: box.dataset.purpose });
      // Development shortcut sessions are not asked for a capture (never the case for printing): say so instead of opening the camera.
      if (challenge.satisfied) { start.hidden = true; error.textContent = 'No face check is needed for this development sign-in.'; return; }
      const hash = challenge.captureUrl ? new URL(challenge.captureUrl).hash : '';
      state = { direction: hash === '#camera-left' ? 'left' : 'right', frames: [] };
      panel.hidden = false; start.hidden = true;
      button.textContent = 'Start camera';
      instruction.textContent = 'Allow camera access, then look directly at the camera.';
      return;
    }
    if (!state) return;
    if (!state.stream) {
      state.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false });
      preview.srcObject = state.stream;
      await preview.play();
      button.textContent = 'Capture front view';
      return;
    }
    if (!preview.videoWidth) throw new Error('camera_unavailable');
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 640 / Math.max(preview.videoWidth, preview.videoHeight));
    canvas.width = Math.round(preview.videoWidth * scale); canvas.height = Math.round(preview.videoHeight * scale);
    canvas.getContext('2d').drawImage(preview, 0, 0, canvas.width, canvas.height);
    state.frames.push(canvas.toDataURL('image/jpeg', 0.78).split(',')[1]);
    if (state.frames.length === 1) {
      instruction.textContent = 'Turn your head slightly to your ' + state.direction + ' and hold still.';
      button.textContent = 'Verify my face';
      return;
    }
    const frames = state.frames;
    stop();
    button.disabled = true;
    instruction.textContent = 'Checking…';
    await post('/v1/step-up/complete', { purpose: box.dataset.purpose, frames });
    location.reload();
  } catch (failure) {
    stop();
    panel.hidden = true;
    box.querySelector('[data-step-up-start]').hidden = false;
    button.disabled = false;
    error.textContent = messages[failure.code] ?? 'Face verification did not finish. Check camera access and try again.';
  }
});
