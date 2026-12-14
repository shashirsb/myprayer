// Gate drawer: scan (or type) a ticket QR, see ADMIT / DO NOT ADMIT, and, when the connection is lost, record scans as pending
// verification and confirm them with the server on reconnect (assets/staff/gate.js). Nobody is admitted on a pending scan.
import { drawer, escapeHtml } from './drawer.ts';
import type { Scan } from './admission.ts';

export const gateUrl = '/temple/gate';
const ist = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'medium' }).format(new Date(iso)) + ' IST';
export const reasonText: Record<string, string> = {
  receipt_not_admission: 'This is a payment receipt, not a ticket. Ask for the printed ticket.',
  invalid_code: 'Not a valid ticket code.',
  foreign_temple: 'This ticket is for another temple.',
  superseded: 'This copy was replaced by a reprint. Only the newest copy admits.',
  already_admitted: 'This ticket has already been used.',
  refunded: 'This ticket was refunded.',
  too_early: 'Too early: this ticket admits only during its booked slot.',
  too_late: 'Too late: the booked slot for this ticket has ended.',
};
export function gateDrawer(station: string, scans: Scan[], institution = '') {
  const rows = scans.map(s => `<li data-scan-outcome="${s.outcome}" data-scan-mode="${s.mode}"><strong>${s.outcome === 'admitted' ? 'Admitted' : 'Refused'}</strong>` +
    `${s.ticketNumber ? ' · ' + escapeHtml(s.ticketNumber) + (s.copy && s.copy > 1 ? ' (copy ' + s.copy + ')' : '') : ''}${s.reason ? ' · ' + escapeHtml(reasonText[s.reason] ?? s.reason) : ''}` +
    ` · ${escapeHtml(ist(s.receivedAt))} · gate ${escapeHtml(s.gate)}${s.flags.length ? ` · <span data-scan-flags>${s.flags.map(escapeHtml).join(', ')}</span>` : ''}</li>`).join('');
  return drawer({ id: 'gate-title', title: 'Gate', subtitle: 'Admit one person per ticket, once', close: '/temple', body:
    `<section class="gate" data-gate data-station="${escapeHtml(station)}" data-institution="${escapeHtml(institution)}">` +
    // The one job comes first: scan, then the answer in large type. Everything else sits below it.
    `<form data-gate-scan class="gate-scan"><label>Scan the ticket, or type its code <input name="qr" autocomplete="off" spellcheck="false" required autofocus placeholder="Point the scanner here"></label><button type="submit">Check ticket</button></form>` +
    `<div class="gate-result" data-gate-result aria-live="assertive" hidden></div>` +
    `<div data-gate-pending hidden><h3>Pending verification</h3><ul data-gate-queue></ul><button type="button" data-gate-replay>Reconnect and confirm pending scans</button></div>` +
    `<details class="gate-more"><summary>Internet down? Record scans offline</summary>` +
    `<label class="gate-offline"><input type="checkbox" data-gate-offline> Connection lost (offline): record scans as pending; admit nobody until confirmed</label></details>` +
    // This browser as a gate device: enrolled once with a one-time code from device support; it signs the offline batches it uploads.
    `<details class="gate-more"><summary>Set up this device (once, for offline scans)</summary><div data-gate-device-box><p data-gate-device-state>Checking this device…</p>` +
    `<form data-gate-enroll hidden><label>Enrollment code from device support <input name="code" autocomplete="off" spellcheck="false" required></label><button type="submit">Enroll this device</button><p role="alert" data-form-error></p></form></div></details>` +
    `<h3>Recent scans</h3>${rows ? `<ul class="gate-scans">${rows}</ul>` : '<p data-gate-empty>No scans yet.</p>'}` +
    `<p class="gate-exceptions-link"><a href="/temple/gate/exceptions">Someone has a problem ticket? Gate exceptions</a></p></section>` });
}
