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
  photo_enrollment_required: 'No staff photo is enrolled. Reload the receipt for enrollment instructions. The camera has not started.',
  NotAllowedError: 'Camera permission was denied. Allow Camera in site settings and in the computer’s privacy settings for this browser, then try again.',
  NotReadableError: 'The camera is busy or unavailable. Close other video applications, then try again.',
  NotFoundError: 'No camera was found. Connect a camera and try again.',
  camera_unavailable: 'The camera is unavailable. Open this page in a secure browser window with camera access.',
  photo_provider_unavailable: 'The face check service is unavailable. Try again shortly.',
};
let state = null;
function stop() {
  state?.stream?.getTracks().forEach(track => track.stop());
  if (state?.preview) state.preview.srcObject=null;
  state=null;
}
function reset(box) {
  stop();
  box.querySelector('[data-step-up-panel]').hidden=true;
  const start=box.querySelector('[data-step-up-start]');
  start.hidden=false;
  start.disabled=false;
}
window.addEventListener('pagehide',()=>{ if (state) reset(state.box); });
document.addEventListener('close',event=>{if(state && event.target.contains(state.box)) reset(state.box);},true);
new MutationObserver(()=>{if(state && !state.box.isConnected) stop();})
  .observe(document.body,{subtree:true,childList:true});

document.addEventListener('click', async event => {
  const start = event.target.closest?.('[data-step-up-start]');
  const capture = event.target.closest?.('[data-step-up-capture]');
  if (!start && !capture) return;
  const box = event.target.closest('[data-step-up]');
  const panel = box.querySelector('[data-step-up-panel]'), preview = box.querySelector('[data-step-up-preview]');
  const instruction = box.querySelector('[data-step-up-instruction]'), error = box.querySelector('[data-step-up-error]'), button = box.querySelector('[data-step-up-capture]');
  if (capture && state?.box!==box) return;
  let attempt=state;
  error.textContent = '';
  error.dataset.cameraMessage='true';
  try {
    if (start) {
      if(state) reset(state.box);
      start.disabled=true;
      attempt=state={box,preview,frames:[]};
      const challenge = await post('/v1/step-up/start', { purpose: box.dataset.purpose });
      if (attempt!==state) return;
      // Development shortcut sessions are not asked for a capture (never the case for printing): say so instead of opening the camera.
      if (challenge.satisfied) { stop(); start.hidden = true; error.textContent = 'No face check is needed for this development sign-in.'; return; }
      const hash = challenge.captureUrl ? new URL(challenge.captureUrl).hash : '';
      state.direction=hash === '#camera-left' ? 'left' : 'right';
      panel.hidden = false; start.hidden = true;
      button.textContent = 'Start camera';
      instruction.textContent = 'Allow camera access, then look directly at the camera.';
      if (!box.dataset.purpose.startsWith('print:')) return;
    }
    if (!state) return;
    if (!state.stream) {
      button.disabled=true;
      if(!navigator.mediaDevices?.getUserMedia) throw new Error('camera_unavailable');
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: 640, height: 480 }, audio: false });
      if (attempt!==state) { stream.getTracks().forEach(track=>track.stop()); return; }
      state.stream=stream;
      preview.srcObject = stream;
      await preview.play();
      if(attempt!==state) return;
      button.disabled=false;
      instruction.textContent='Look directly at the camera, then select Capture front view.';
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
    state.stream.getTracks().forEach(track=>track.stop());
    state.stream = null;
    preview.srcObject=null;
    button.disabled = true;
    instruction.textContent = 'Checking…';
    await post('/v1/step-up/complete', { purpose: box.dataset.purpose, frames });
    if(attempt!==state) return;
    stop();
    if (box.closest('[data-quick]')) box.dispatchEvent(new CustomEvent('qp-result', { bubbles: true }));
    else location.reload();
  } catch (failure) {
    if(attempt!==state) return;
    reset(box);
    button.disabled = false;
    error.textContent = messages[failure.code] ?? messages[failure.name] ?? messages[failure.message] ?? 'Face verification did not finish. Check camera access and try again.';
  }
});
