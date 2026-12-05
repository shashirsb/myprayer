// Core of the MyPrayer reference print agent: RAW TCP printer session with ESC/POS real-time status, the per-job protocol (status before,
// DISPATCHING, write-ahead journal, write, status after the cut, report) and recovery of interrupted dispatches. No dependencies.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import net from 'node:net';

// ---- RAW TCP printer session with ESC/POS real-time status (DLE EOT n) ----
export function openPrinter(target, connectTimeoutMs) {
  const [host, port] = target.split(':');
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port: Number(port) });
    const timer = setTimeout(() => { socket.destroy(); reject(new Error('printer_connect_timeout')); }, connectTimeoutMs);
    socket.once('connect', () => { clearTimeout(timer); resolve(session(socket)); });
    socket.once('error', error => { clearTimeout(timer); reject(Object.assign(new Error('printer_unreachable'), { cause: error.code })); });
  });
}
function session(socket) {
  let waiting = null, closed = false;
  const inbox = [];
  socket.on('data', chunk => { for (const b of chunk) { if (waiting) { const w = waiting; waiting = null; w.resolve(b); } else inbox.push(b); } });
  const close = error => { closed = true; if (waiting) { const w = waiting; waiting = null; w.reject(error ?? new Error('printer_disconnected')); } };
  socket.on('error', error => close(Object.assign(new Error('printer_disconnected'), { cause: error.code })));
  socket.on('close', () => close());
  const write = bytes => new Promise((resolve, reject) => {
    if (closed) return reject(new Error('printer_disconnected'));
    socket.write(bytes, error => error ? reject(Object.assign(new Error('printer_disconnected'), { cause: error.code })) : resolve());
  });
  async function status(n, timeoutMs) {
    await write(Buffer.from([0x10, 0x04, n]));
    if (inbox.length) return inbox.shift();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiting = null; reject(new Error('status_timeout')); }, timeoutMs);
      waiting = { resolve: b => { clearTimeout(timer); resolve(b); }, reject: e => { clearTimeout(timer); reject(e); } };
    });
  }
  return { write, status, end: () => new Promise(r => { if (closed) return r(); socket.end(r); setTimeout(r, 500); }), get closed() { return closed; } };
}
// Status bytes (ESC/POS DLE EOT): 1 printer (0x08 offline), 2 offline cause (0x04 cover open, 0x20 paper end stop, 0x40 error),
// 3 error cause (0x08 auto-cutter error), 4 roll paper sensor (0x60 paper end).
export async function deviceFaults(printer, kinds, timeoutMs) {
  const faults = [];
  for (const n of kinds) {
    const b = await printer.status(n, timeoutMs);
    if ((b & 0x93) !== 0x12) faults.push('status_' + n + '_invalid');
    if (n === 1 && b & 0x08) faults.push('offline');
    if (n === 2 && b & 0x04) faults.push('cover_open');
    if (n === 2 && b & 0x20) faults.push('paper_end');
    if (n === 2 && b & 0x40) faults.push('error');
    if (n === 3 && b & 0x08) faults.push('cutter_error');
    if (n === 4 && (b & 0x60) === 0x60) faults.push('paper_end');
  }
  // Most specific cause first (a paper-out printer also reports itself offline).
  const order = ['paper_end', 'cover_open', 'cutter_error', 'error', 'offline'];
  return [...new Set(faults)].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
}


// Journal: one JSON line per state change; an attempt left at DISPATCHING is an interrupted dispatch.
export const journalAt = file => entry => appendFileSync(file, JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n', { mode: 0o600 });
export function openDispatches(file) {
  if (!existsSync(file)) return [];
  const open = new Map();
  for (const line of readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
    const e = JSON.parse(line), k = e.jobId + '#' + e.attempt;
    if (e.state === 'DISPATCHING') open.set(k, e); else open.delete(k);
  }
  return [...open.values()];
}
// Reports every interrupted dispatch as unknown (it may or may not have printed) and closes it in the journal.
export async function recover(api, journalFile, log = () => {}) {
  const journal = journalAt(journalFile);
  for (const open of openDispatches(journalFile)) {
    try { await api('/v1/print-agent/report', { jobId: open.jobId, attempt: open.attempt, leaseToken: open.leaseToken, outcome: 'unknown', error: 'agent_restarted_after_dispatching', evidence: { recovered: true } }); }
    catch (error) { log('recovery_report_failed', { jobId: open.jobId, error: error.message }); }
    journal({ state: 'DONE', jobId: open.jobId, attempt: open.attempt, outcome: 'unknown', recovered: true });
    log('recovered_unknown', { jobId: open.jobId, attempt: open.attempt });
  }
}
// One leased job. `api(path, body)` posts to the server with the agent's token; `options`: printer (HOST:PORT), journal file, timeouts.
export async function printJob(api, job, options) {
  const journal = journalAt(options.journal);
  const values = { printer: options.printer, 'status-timeout-ms': options.statusTimeoutMs ?? 1500, 'connect-timeout-ms': options.connectTimeoutMs ?? 3000 };
  const log = options.log ?? (() => {});
  const statusTimeout = Number(values['status-timeout-ms']);
  const report = (outcome, error, evidence) => api('/v1/print-agent/report', { jobId: job.jobId, attempt: job.attempt, leaseToken: job.leaseToken, outcome, ...(error ? { error } : {}), evidence });
  let printer;
  // Before anything is sent: reachable, and no offline, cover or paper fault.
  try {
    printer = await openPrinter(values.printer, Number(values['connect-timeout-ms']));
    const faults = await deviceFaults(printer, [1, 2, 4], statusTimeout);
    if (faults.length) { await printer.end(); return report('failed_before_send', faults[0], { bytesWritten: 0, faults: faults.join(',') }); }
  } catch (error) {
    await printer?.end();
    return report('failed_before_send', error.message, { bytesWritten: 0, ...(error.cause ? { cause: String(error.cause) } : {}) });
  }
  // The server must still hold this lease: otherwise it has given up on the attempt, and nothing may be printed.
  try { await api('/v1/print-agent/dispatching', { jobId: job.jobId, attempt: job.attempt, leaseToken: job.leaseToken }); }
  catch (error) { await printer.end(); log('dispatch_refused', { jobId: job.jobId, attempt: job.attempt, error: error.message }); return { accepted: false }; }
  journal({ state: 'DISPATCHING', jobId: job.jobId, attempt: job.attempt, leaseToken: job.leaseToken });
  const bytes = Buffer.from(job.payload, 'base64');
  let written = 0;
  try {
    // Written in chunks so a mid-job disconnect is detected with the count of bytes the socket accepted.
    for (let i = 0; i < bytes.length; i += 4096) { await printer.write(bytes.subarray(i, i + 4096)); written = Math.min(bytes.length, i + 4096); }
    const faults = await deviceFaults(printer, [1, 2, 3, 4], statusTimeout);
    await printer.end();
    const result = faults.length ? await report('unknown', faults[0], { bytesWritten: written, faults: faults.join(','), statusAfterCut: 'fault' })
      : await report('printed', undefined, { bytesWritten: written, statusAfterCut: 'ok', evidence: 'device_status_ok_after_cut' });
    journal({ state: 'DONE', jobId: job.jobId, attempt: job.attempt, outcome: faults.length ? 'unknown' : 'printed' });
    return result;
  } catch (error) {
    await printer.end();
    const result = await report('unknown', error.message, { bytesWritten: written, of: bytes.length, ...(error.cause ? { cause: String(error.cause) } : {}) });
    journal({ state: 'DONE', jobId: job.jobId, attempt: job.attempt, outcome: 'unknown' });
    return result;
  }
}

