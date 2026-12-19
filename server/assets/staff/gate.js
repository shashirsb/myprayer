// Gate scanning in the temple drawer. Online: each scan is decided by the server at once (ADMIT / DO NOT ADMIT). Offline (the
// connection is lost, or the operator says so): scans are queued on this device as PENDING VERIFICATION and nobody is admitted;
// on reconnect the queue is replayed in device order and each scan gets the server's decision. Device id, sequence and queue live in
// this browser's storage so a reload does not lose pending scans.
const messages = {
  receipt_not_admission: 'This is a payment receipt, not a ticket. Ask for the printed ticket.',
  invalid_code: 'Not a valid ticket code.',
  foreign_temple: 'This ticket is for another temple.',
  superseded: 'This copy was replaced by a reprint. Only the newest copy admits.',
  already_admitted: 'This ticket has already been used.',
  refunded: 'This ticket was refunded.',
  too_early: 'Too early: this ticket admits only during its booked slot.',
  too_late: 'Too late: the booked slot for this ticket has ended.',
  scan_id_reused: 'This scan conflicts with an earlier one; check it manually.',
  too_early: 'Too early: this ticket admits only during its booked slot.',
  too_late: 'Too late: the booked slot for this ticket has ended.',
};
// Why a signed batch was not accepted (its scans stay pending; nobody is admitted).
const batchErrors = {
  device_revoked: 'This gate device has been revoked. Its batch was kept as quarantined evidence and nothing in it is decided. A supervisor resolves it; scan each visitor\'s current ticket again at a trusted gate.',
  unknown_device: 'This device is not enrolled at this temple. Enroll it with a code from device support.',
  device_gate_mismatch: 'This device is enrolled for another gate. Use it at its own gate or enroll it here.',
  invalid_signature: 'The batch signature did not verify. The scans stay pending; ask device support.',
  batch_out_of_order: 'An earlier batch from this device must be confirmed first.',
  batch_conflict: 'A different batch with the same ID was already received; check this device.',
  batch_in_progress: 'This batch is being confirmed; try again in a moment.',
  signed_batch_required: 'Offline scans can only be confirmed from an enrolled gate device.',
};
const store = {
  get(key, fallback) { try { const v = localStorage.getItem('myprayer.gate.' + key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem('myprayer.gate.' + key, JSON.stringify(value)); } catch { /* memory only */ } },
};
const id = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).replaceAll('-', '').slice(0, 32);
const deviceId = () => { let d = store.get('device', null); if (!d) { d = 'gate-' + id().slice(0, 20); store.set('device', d); } return d; };
// Offline sequence: numbers only the scans this device queues while offline, so the server can spot gaps and reordering.
const nextSeq = () => { const n = store.get('offlineSeq', 0) + 1; store.set('offlineSeq', n); return n; };

function show(box, kind, title, detail) {
  const result = box.querySelector('[data-gate-result]');
  result.hidden = false;
  result.dataset.gateOutcome = kind;
  result.replaceChildren(Object.assign(document.createElement('strong'), { textContent: title }), Object.assign(document.createElement('p'), { textContent: detail }));
}
const describe = r => r.ticket ? `${r.ticket.number} · ticket ${r.ticket.ticket} of ${r.ticket.of}${r.ticket.duplicate ? ' · duplicate copy ' + r.ticket.copy : ''} · ${r.ticket.date} ${r.ticket.start}–${r.ticket.end}` : '';
function renderQueue(box) {
  const queue = store.get('queue', []);
  const pending = box.querySelector('[data-gate-pending]');
  pending.hidden = queue.length === 0;
  box.querySelector('[data-gate-queue]').replaceChildren(...queue.map(s => {
    const li = document.createElement('li');
    li.dataset.pendingScan = s.scanId;
    li.textContent = `#${s.seq} · scanned ${new Date(s.scannedAt).toLocaleTimeString()} · Wait · do not let in yet`;
    return li;
  }));
}
// ---- This browser as a gate device: a non-extractable ECDSA P-256 private key in IndexedDB, enrolled with a one-time code. ----
function idb(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('myprayer-gate', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('keys', mode);
      const request = run(tx.objectStore('keys'));
      tx.oncomplete = () => resolve(request?.result);
      tx.onerror = () => reject(tx.error);
    };
  });
}
const enrolledHere = box => { const d = store.get('enrolled', null); return d && d.gate === box.dataset.station && d.institution === box.dataset.institution ? d : null; };
async function renderDevice(box) {
  const state = box.querySelector('[data-gate-device-state]'), form = box.querySelector('[data-gate-enroll]');
  if (!state) return;
  const d = enrolledHere(box), key = d ? await idb('readonly', s => s.get('device')).catch(() => null) : null;
  if (d && key) {
    state.dataset.enrolled = d.id;
    state.dataset.keyVersion = String(d.keyVersion ?? 1);
    state.textContent = `This device is enrolled as ${d.name} (${d.id}) for gate ${d.gate}. Offline batches are signed with its own key (version ${d.keyVersion ?? 1}).`;
    form.hidden = true;
    if (!box.querySelector('[data-gate-rotate]')) {
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: store.get('rotation', null) ? 'Finish key rotation' : 'Rotate this device\'s key' });
      button.dataset.gateRotate = '';
      const status = Object.assign(document.createElement('p'), { role: 'status' });
      status.dataset.gateRotateStatus = '';
      state.after(button, status);
    }
  } else {
    delete state.dataset.enrolled;
    const other = store.get('enrolled', null);
    state.textContent = other ? `This browser is enrolled for gate ${other.gate}, not this gate. Offline scans recorded here cannot be confirmed until it is enrolled here.`
      : 'This device is not enrolled. Online scans work; offline scans can only be confirmed after enrollment.';
    form.hidden = false;
  }
}
const b64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
// The exact message the server verifies (src/gate-devices.ts batchMessage).
const batchMessage = b => 'MPGB1\n' + JSON.stringify([b.institution, b.gate, b.deviceId, b.batchId, b.batchSeq, b.scans.map(s => [s.scanId, s.seq, s.qr, s.scannedAt])]);
async function signBatch(batch) {
  const key = await idb('readonly', s => s.get('device'));
  if (!key) throw Object.assign(new Error('not_enrolled'), { status: 0 });
  return b64url(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(batchMessage(batch))));
}

// Key rotation (src/gate-devices.ts rotationMessage). The new non-extractable key is kept as 'pending-key' until the server confirms, so a
// retry after a lost answer resends the same rotation; batches already signed (lower numbers) stay valid under the retired key.
const rotationMessage = r => 'MPGR1\n' + JSON.stringify([r.institution, r.gate, r.deviceId, r.rotationId, r.keyVersion, r.nextBatchSeq, [r.publicKey.x, r.publicKey.y]]);
const rotateErrors = { stale_version: 'The key was already rotated from another request. Reload the page.', device_revoked: 'This device is revoked.',
  invalid_signature: 'The rotation could not be verified with this device\'s current key.', device_gate_mismatch: 'This device is enrolled at another gate.',
  invalid_rotation: 'The rotation request was not valid. Try again.', key_reused: 'A key cannot be reused.' };
document.addEventListener('click', async event => {
  const button = event.target.closest?.('[data-gate-rotate]');
  if (!button) return;
  const box = button.closest('[data-gate]'), status = box.querySelector('[data-gate-rotate-status]'), d = enrolledHere(box);
  if (!d) return;
  button.disabled = true; status.textContent = 'Rotating the device key…';
  try {
    let pending = store.get('rotation', null);
    if (!pending) {
      if (store.get('outbox', null)) { status.textContent = 'Upload the pending batch first, then rotate the key.'; return; }
      const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
      const { kty, crv, x, y } = await crypto.subtle.exportKey('jwk', pair.publicKey);
      await idb('readwrite', s => s.put(pair.privateKey, 'pending-key'));
      pending = { rotationId: 'rot-' + id(), keyVersion: d.keyVersion ?? 1, nextBatchSeq: store.get('batchSeq', 0) + 1, publicKey: { kty, crv, x, y } };
      store.set('rotation', pending);
    }
    const message = new TextEncoder().encode(rotationMessage({ institution: box.dataset.institution, gate: d.gate, deviceId: d.id, ...pending }));
    const [oldKey, newKey] = await Promise.all([idb('readonly', s => s.get('device')), idb('readonly', s => s.get('pending-key'))]);
    const sign = key => crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, message).then(b64url);
    const [oldSignature, newSignature] = await Promise.all([sign(oldKey), sign(newKey)]);
    let device;
    try { ({ device } = await post('/v1/gate-devices/rotate', { device: d.id, ...pending, oldSignature, newSignature })); }
    catch (error) {
      // Refused (not a network failure): drop the pending key; a lost answer keeps it so the retry is the same rotation.
      if (error.status) { store.set('rotation', null); await idb('readwrite', s => s.delete('pending-key')); }
      status.textContent = rotateErrors[error.message] ?? (error.status ? 'The key could not be rotated.' : 'No answer. The rotation is kept; try again when online.');
      return;
    }
    await idb('readwrite', s => { s.put(newKey, 'device'); return s.delete('pending-key'); });
    store.set('enrolled', { ...d, keyVersion: device.keyVersion });
    store.set('rotation', null);
    status.dataset.rotated = String(device.keyVersion);
    status.textContent = `Key rotated to version ${device.keyVersion}. Batches from number ${device.keyFromSeq} are signed with the new key.`;
    button.textContent = 'Rotate this device\'s key';
    box.querySelector('[data-gate-device-state]').dataset.keyVersion = String(device.keyVersion);
  } catch {
    status.textContent = 'The key could not be rotated on this device.';
  } finally { button.disabled = false; }
});

async function post(url, body) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error ?? 'request_failed'), { status: response.status });
  return result;
}

document.addEventListener('submit', async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('[data-gate-scan]')) return;
  event.preventDefault();
  const box = form.closest('[data-gate]');
  const input = form.querySelector('[name=qr]');
  const qr = input.value.trim();
  if (!qr) return;
  input.value = '';
  const scan = { scanId: 'scan-' + id(), qr, scannedAt: new Date().toISOString() };
  const offline = box.querySelector('[data-gate-offline]').checked || !navigator.onLine;
  if (offline) {
    scan.seq = nextSeq();
    store.set('queue', [...store.get('queue', []), scan]);
    renderQueue(box);
    show(box, 'pending', 'Wait · do not let in yet', 'Offline: this scan is recorded and will be checked with the server when the connection returns.');
    input.focus();
    return;
  }
  try {
    const r = await post('/v1/admission/scan', { qr, scanId: scan.scanId, deviceId: deviceId() });
    if (r.outcome === 'admitted') show(box, 'admitted', 'Let in', describe(r));
    else {
      show(box, 'refused', 'Stop', (messages[r.reason] ?? r.reason) + (r.firstAdmission ? ` First admitted ${new Date(r.firstAdmission.at).toLocaleString()} at ${r.firstAdmission.gate}.` : '') + (describe(r) ? ' · ' + describe(r) : ''));
      // Only a ticket refused for its booked slot can go to a supervised exception; every other refusal stands.
      if (r.reason === 'too_early' || r.reason === 'too_late') offerException(box, qr);
    }
  } catch {
    // No answer from the server: never admit on an unconfirmed scan. Keep it pending for replay.
    scan.seq = nextSeq();
    store.set('queue', [...store.get('queue', []), scan]);
    renderQueue(box);
    show(box, 'pending', 'Wait · do not let in yet', 'No answer from the server. The scan is kept and will be confirmed on reconnect.');
  }
  input.focus();
});

// A revoked device's batch is quarantined evidence: nothing in it is decided. Gate staff may clear these pending scans from this device
// with a reason (audited; admits nobody); each visitor's current ticket is then scanned again online at a trusted gate.
function offerClear(box, batch) {
  const result = box.querySelector('[data-gate-result]');
  const form = document.createElement('form');
  form.dataset.gateClearQuarantine = '';
  form.innerHTML = '<label>Reason for clearing these pending scans <input name="reason" minlength="5" maxlength="300" required></label><button type="submit">Clear pending scans (no admission)</button><p role="alert" data-form-error></p>';
  form.dataset.device = batch.deviceId; form.dataset.batch = batch.batchId;
  result.append(form);
}
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('[data-gate-clear-quarantine]')) return;
  event.preventDefault();
  const box = form.closest('[data-gate]'), error = form.querySelector('[data-form-error]');
  try {
    const r = await post('/v1/gate-devices/quarantine/clear', { device: form.dataset.device, batch: form.dataset.batch, reason: form.querySelector('[name=reason]').value });
    const cleared = new Set(r.cleared);
    store.set('queue', store.get('queue', []).filter(s => !cleared.has(s.scanId)));
    store.set('outbox', null);
    renderQueue(box);
    delete box.querySelector('[data-gate-pending]').dataset.batchError;
    show(box, 'pending', `Cleared ${cleared.size} pending scan${cleared.size === 1 ? '' : 's'} · nobody admitted`, 'Scan each visitor\'s current ticket again online at a trusted gate. The quarantined batch stays on record for a supervisor.');
    box.querySelector('[data-gate-result]').dataset.cleared = String(cleared.size);
  } catch (e) {
    error.textContent = { reason_required: 'Give a reason (at least 5 characters).', already_cleared: 'Already cleared.', gate_scope_mismatch: 'This batch belongs to another gate.' }[e.message] ?? 'Could not clear the pending scans.';
  }
});

// Supervised exception request: a reason, then a separate authorized approver decides in the Gate exceptions drawer.
const exceptionQr = new WeakMap();
function offerException(box, qr) {
  const result = box.querySelector('[data-gate-result]');
  const form = document.createElement('form');
  form.dataset.gateException = '';
  form.innerHTML = '<label>Reason for a supervised exception <input name="reason" minlength="5" maxlength="300" required></label><button type="submit">Request supervised exception</button><p role="alert" data-form-error></p>';
  exceptionQr.set(form, qr);
  result.append(form);
}
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('[data-gate-exception]')) return;
  event.preventDefault();
  const box = form.closest('[data-gate]'), error = form.querySelector('[data-form-error]');
  try {
    const { exception } = await post('/v1/admission/exceptions', { qr: exceptionQr.get(form), reason: form.querySelector('[name=reason]').value });
    show(box, 'pending', 'EXCEPTION REQUESTED · do not admit yet', `Waiting for a separate authorized approver (Gate exceptions). Ticket ${exception.ticketNumber}; request expires ${new Date(exception.expiresAt).toLocaleTimeString()}.`);
    box.querySelector('[data-gate-result]').dataset.exceptionId = exception.id;
  } catch (e) {
    error.textContent = { exception_pending: 'An exception for this ticket is already waiting for a decision.', within_window: 'The booked slot is open now: scan the ticket again.',
      outside_booked_day: 'Exceptions are allowed only on the ticket\'s booked day (temple policy).', policy_not_signed_off: 'No signed-off exception policy is in effect.',
      reason_required: 'Give a reason (at least 5 characters).' }[e.message] ?? (messages[e.message] ? 'Not eligible: ' + messages[e.message] : 'The request could not be recorded.');
  }
});

document.addEventListener('click', async event => {
  const button = event.target.closest?.('[data-gate-replay]');
  if (!button) return;
  const box = button.closest('[data-gate]');
  const queue = store.get('queue', []);
  if (!queue.length) return;
  button.disabled = true;
  try {
    // One signed batch at a time, kept until the server answers, so a retry resends exactly the same batch.
    let outbox = store.get('outbox', null);
    if (!outbox && store.get('rotation', null)) { show(box, 'pending', 'Pending scans kept', 'Finish the key rotation first, then confirm the pending scans.'); return; }
    if (!outbox) {
      const device = enrolledHere(box);
      if (!device) { show(box, 'pending', 'Pending scans kept', batchErrors.signed_batch_required + ' Enroll this device for this gate first.'); return; }
      const batchSeq = store.get('batchSeq', 0) + 1;
      store.set('batchSeq', batchSeq);
      const batch = { institution: box.dataset.institution, gate: box.dataset.station, deviceId: device.id, batchId: 'batch-' + id(), batchSeq,
        scans: queue.map(({ scanId, seq, qr, scannedAt }) => ({ scanId, seq, qr, scannedAt })) };
      outbox = { batch, signature: await signBatch(batch) };
      store.set('outbox', outbox);
    }
    let answer;
    try { answer = await post('/v1/admission/batches', outbox); }
    catch (error) {
      if (error.status) {
        show(box, 'refused', 'Batch not accepted · scans stay pending', batchErrors[error.message] ?? error.message);
        box.querySelector('[data-gate-pending]').dataset.batchError = error.message;
        if (error.message === 'device_revoked') offerClear(box, outbox.batch);
        return;
      }
      throw error;
    }
    store.set('outbox', null);
    const { results } = answer;
    const decided = new Set(results.map(r => r.scanId));
    store.set('queue', store.get('queue', []).filter(s => !decided.has(s.scanId)));
    const list = box.querySelector('[data-gate-queue]');
    renderQueue(box);
    box.querySelector('[data-gate-pending]').hidden = false;
    delete box.querySelector('[data-gate-pending]').dataset.batchError;
    list.replaceChildren(...results.map(r => {
      const li = document.createElement('li');
      li.dataset.replayOutcome = r.outcome;
      li.textContent = `#${r.seq ?? '?'} · ${r.outcome === 'admitted' ? 'Confirmed · Let in' : 'Stop · ' + (messages[r.reason] ?? r.reason)}${describe(r) ? ' · ' + describe(r) : ''}${r.flags?.length ? ' · flags: ' + r.flags.join(', ') : ''}`;
      return li;
    }));
    show(box, results.every(r => r.outcome === 'admitted') ? 'admitted' : 'refused', `Confirmed ${results.length} pending scan${results.length === 1 ? '' : 's'}${answer.replayed ? ' (already confirmed earlier)' : ''}`,
      `${results.filter(r => r.outcome === 'admitted').length} admitted, ${results.filter(r => r.outcome !== 'admitted').length} refused. Signed batch ${outbox.batch.batchSeq} from ${outbox.batch.deviceId}. Flagged for review where marked.`);
  } catch {
    show(box, 'pending', 'Still offline', 'The pending scans are kept. Try again when the connection returns.');
  } finally {
    button.disabled = false;
  }
});

// Gate staff enroll this browser with a one-time code: the key pair is generated here; only the public key is sent.
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('[data-gate-enroll]')) return;
  event.preventDefault();
  const box = form.closest('[data-gate]'), error = form.querySelector('[data-form-error]');
  error.textContent = '';
  try {
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
    const { kty, crv, x, y } = await crypto.subtle.exportKey('jwk', pair.publicKey);
    const { device } = await post('/v1/gate-devices/enroll', { code: form.querySelector('[name=code]').value, publicKey: { kty, crv, x, y } });
    await idb('readwrite', s => s.put(pair.privateKey, 'device'));
    store.set('enrolled', { id: device.id, gate: device.gate, institution: box.dataset.institution, name: device.name, keyVersion: device.keyVersion ?? 1 });
    store.set('rotation', null);
    store.set('batchSeq', 0); store.set('outbox', null);
    form.reset();
    await renderDevice(box);
  } catch (e) {
    error.textContent = { invalid_code: 'That code is not valid (wrong, used or expired).', gate_mismatch: 'That code is for another gate.' }[e.message] ?? 'Enrollment failed. Try again.';
  }
});
// Device support issues a one-time enrollment code (shown once) in the counters and printers drawer.
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('[data-gate-code-form]')) return;
  event.preventDefault();
  const out = form.querySelector('[data-gate-code]'), error = form.querySelector('[data-form-error]');
  error.textContent = ''; out.textContent = '';
  try {
    const r = await post('/v1/gate-devices/codes', { gate: form.querySelector('[name=gate]').value, name: form.querySelector('[name=name]').value });
    out.dataset.code = r.code;
    out.textContent = `Code for ${r.name} at gate ${r.gate}: ${r.code} (expires ${new Date(r.expiresAt).toLocaleTimeString()}). It is shown only once.`;
    // PR-1: on the Gate phones tab the code is shown large, to read out.
    if (out.classList.contains('ct-gate-code')) {
      const big = document.createElement('b'); big.textContent = r.code;
      out.replaceChildren(`Type this on ${r.name} (Gate page). Works until ${new Date(r.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}. Shown once.`, big);
    }
  } catch (e) { error.textContent = e.message === 'invalid_gate' ? 'Enter the gate ID, e.g. gate-demo-01.' : 'The code could not be issued.'; }
});

// Device support issues a one-time print agent enrollment code for an ESC/POS printer (shown once, 10 minutes).
document.addEventListener('submit', async event => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.matches('[data-agent-code-form]')) return;
  event.preventDefault();
  const out = form.querySelector('[data-agent-code]'), error = form.querySelector('[data-form-error]');
  error.textContent = ''; out.textContent = '';
  try {
    const r = await post('/v1/devices/printers/agent-code', { printer: form.querySelector('[name=printer]').value });
    const file = new Blob([JSON.stringify({server:location.origin, ...r})], {type:'application/json'});
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'pair-'+r.printer+'.json';
    link.textContent = 'Download private pairing file';
    const command = document.createElement('pre');
    command.textContent = 'node agent/print-agent.mjs pair --server '+location.origin+' --pairing '+link.download;
    const fallback = document.createElement('details');
    const label = document.createElement('summary');
    label.textContent = 'Use an older agent';
    fallback.append(label, 'Temple '+r.institution+' · One-time code '+r.code);
    out.replaceChildren(link, ' · Expires '+new Date(r.expiresAt).toLocaleTimeString()+
      '. Keep this file private. From the project folder, use the downloaded file path in this command. For a network printer add --printer HOST:PORT. The default is the local simulator on port 9100.', command, fallback);
    setTimeout(() => {
      URL.revokeObjectURL(url);
      if (out.contains(link)) out.textContent = 'Pairing file expired. Check the connection before generating another.';
    }, Math.max(0,Date.parse(r.expiresAt)-Date.now()));
  } catch (e) { error.textContent = e.message === 'adapter_not_agent' ? 'This printer uses the local test adapter.' : 'The code could not be issued.'; }
});

document.addEventListener('change', event => {
  const box = event.target.closest?.('[data-gate]');
  if (box && event.target.matches('[data-gate-offline]')) renderQueue(box);
});
const initial = document.querySelector('[data-gate]');
if (initial) { initial.dataset.gateReady = '1'; renderQueue(initial); renderDevice(initial); }
new MutationObserver(() => { const box = document.querySelector('[data-gate]:not([data-gate-ready])'); if (box) { box.dataset.gateReady = '1'; renderQueue(box); renderDevice(box); } })
  .observe(document.body, { childList: true, subtree: true });
