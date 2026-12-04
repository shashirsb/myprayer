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
    li.textContent = `#${s.seq} · scanned ${new Date(s.scannedAt).toLocaleTimeString()} · PENDING VERIFICATION · do not admit`;
    return li;
  }));
}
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
    show(box, 'pending', 'PENDING VERIFICATION · do not admit yet', 'Offline: this scan is recorded and will be checked with the server when the connection returns.');
    input.focus();
    return;
  }
  try {
    const r = await post('/v1/admission/scan', { qr, scanId: scan.scanId, deviceId: deviceId() });
    if (r.outcome === 'admitted') show(box, 'admitted', 'ADMIT 1', describe(r));
    else show(box, 'refused', 'DO NOT ADMIT', (messages[r.reason] ?? r.reason) + (r.firstAdmission ? ` First admitted ${new Date(r.firstAdmission.at).toLocaleString()} at ${r.firstAdmission.gate}.` : '') + (describe(r) ? ' · ' + describe(r) : ''));
  } catch {
    // No answer from the server: never admit on an unconfirmed scan. Keep it pending for replay.
    scan.seq = nextSeq();
    store.set('queue', [...store.get('queue', []), scan]);
    renderQueue(box);
    show(box, 'pending', 'PENDING VERIFICATION · do not admit yet', 'No answer from the server. The scan is kept and will be confirmed on reconnect.');
  }
  input.focus();
});

document.addEventListener('click', async event => {
  const button = event.target.closest?.('[data-gate-replay]');
  if (!button) return;
  const box = button.closest('[data-gate]');
  const queue = store.get('queue', []);
  if (!queue.length) return;
  button.disabled = true;
  try {
    const { results } = await post('/v1/admission/replay', { deviceId: deviceId(), scans: queue });
    const decided = new Set(results.map(r => r.scanId));
    store.set('queue', queue.filter(s => !decided.has(s.scanId)));
    const list = box.querySelector('[data-gate-queue]');
    renderQueue(box);
    box.querySelector('[data-gate-pending]').hidden = false;
    list.replaceChildren(...results.map(r => {
      const li = document.createElement('li');
      li.dataset.replayOutcome = r.outcome;
      li.textContent = `#${r.seq ?? '?'} · ${r.outcome === 'admitted' ? 'CONFIRMED · ADMIT 1' : 'DO NOT ADMIT · ' + (messages[r.reason] ?? r.reason)}${describe(r) ? ' · ' + describe(r) : ''}${r.flags?.length ? ' · flags: ' + r.flags.join(', ') : ''}`;
      return li;
    }));
    show(box, results.every(r => r.outcome === 'admitted') ? 'admitted' : 'refused', `Confirmed ${results.length} pending scan${results.length === 1 ? '' : 's'}`,
      `${results.filter(r => r.outcome === 'admitted').length} admitted, ${results.filter(r => r.outcome !== 'admitted').length} refused. Flagged for review where marked.`);
  } catch {
    show(box, 'pending', 'Still offline', 'The pending scans are kept. Try again when the connection returns.');
  } finally {
    button.disabled = false;
  }
});

document.addEventListener('change', event => {
  const box = event.target.closest?.('[data-gate]');
  if (box && event.target.matches('[data-gate-offline]')) renderQueue(box);
});
const initial = document.querySelector('[data-gate]');
if (initial) renderQueue(initial);
new MutationObserver(() => { const box = document.querySelector('[data-gate]:not([data-gate-ready])'); if (box) { box.dataset.gateReady = '1'; renderQueue(box); } })
  .observe(document.body, { childList: true, subtree: true });
