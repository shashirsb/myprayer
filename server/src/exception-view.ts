// Gate exceptions drawer (temple workspace, area "admission", view "exceptions"): supervised exceptions for tickets outside their booked
// window (request at the gate, decide here), and quarantined batches of revoked gate devices (resolve with a reason; never admits).
import { escalationNote } from './escalation.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { GateException } from './admission.ts';
import type { Quarantine } from './gate-devices.ts';

export const exceptionsUrl = '/temple/gate/exceptions';
const ist = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) + ' IST';
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
const form = (action: string, name: string, fields: string, label: string) =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
const stateText = { too_early: 'Before its booked slot', too_late: 'After its booked slot' };
const statusText: Record<GateException['status'], string> = { pending: 'Awaiting a separate approver', approved: 'Approved · admitted', rejected: 'Rejected',
  void: 'Void · ticket no longer eligible', expired: 'Expired (not decided within 30 minutes)' };

export function exceptionsDrawer(q: { personId: string; canApprove: boolean; canRequest: boolean; exceptions: (GateException & {waitingFor?:string})[] }, quarantines: Quarantine[] | null) {
  const item = (e: typeof q.exceptions[number]) => {
    const own = e.requestedBy === q.personId;
    const actions = e.status !== 'pending' ? '' : e.workflowCheck?.state === 'waiting' ? '<p>Waiting for the Workflow Verifier. Do not admit yet.</p>' :
      !q.canApprove ? '' : e.waitingFor && !own ? '<p>'+escapeHtml(e.waitingFor)+'</p>' : own ? '<p data-own-request>'+(e.escalation ? 'You also approve gate exceptions, so the Executive Officer decides this one.' : 'You requested this exception; a different authorized approver must decide it.')+'</p>' :
      (e.escalation ? '<p data-escalated>'+escapeHtml(escalationNote)+'</p>' : '') +
      form('/v1/admission/exceptions/decide', 'exception-approve', hidden('exception', e.id) + hidden('decision', 'approve') + '<label>Note (optional) <input type="text" name="note" maxlength="300"></label>', 'Approve and admit 1') +
      form('/v1/admission/exceptions/decide', 'exception-reject', hidden('exception', e.id) + hidden('decision', 'reject') + '<label>Reason for rejection <input type="text" name="note" minlength="5" maxlength="300" required></label>', 'Reject');
    return `<li data-exception="${escapeHtml(e.id)}" data-exception-status="${e.status}"><dl>` +
      `<dt>Ticket</dt><dd>${escapeHtml(e.ticketNumber)}${e.copy > 1 ? ' (copy ' + e.copy + ')' : ''}</dd>` +
      `<dt>Booked slot</dt><dd>${escapeHtml(ist(e.opensAt))} – ${escapeHtml(ist(e.closesAt))} · ${stateText[e.windowState]}</dd>` +
      `<dt>Gate</dt><dd>${escapeHtml(e.gate)}</dd><dt>Requested</dt><dd>${escapeHtml(e.requestedBy)} · ${escapeHtml(ist(e.requestedAt))}</dd>` +
      `${e.status === 'pending' ? '<dt>Decide before</dt><dd>'+escapeHtml(ist(e.expiresAt))+'</dd>' : ''}<dt>Reason</dt><dd>${escapeHtml(e.reason)}</dd><dt>Status</dt><dd>${escapeHtml(statusText[e.status])}${e.voidReason ? ' (' + escapeHtml(e.voidReason) + ')' : ''}` +
      `${e.decidedBy ? ' · by ' + escapeHtml(e.decidedBy) : ''}${e.note ? ' · ' + escapeHtml(e.note) : ''}</dd></dl>${actions}</li>`;
  };
  const pending = q.exceptions.filter(e => e.status === 'pending'), done = q.exceptions.filter(e => e.status !== 'pending');
  const quarantine = quarantines === null ? '' : `<section data-quarantine><h3>Quarantined offline batches (revoked devices)</h3>` +
    '<p>Kept as evidence only: nothing in them is decided. Resolving a record never admits anyone; scan the visitor\'s current ticket again at a trusted gate.</p>' +
    (quarantines.length ? `<ul>${quarantines.map(r => `<li data-quarantine-id="${escapeHtml(r.id)}" data-quarantine-status="${r.status}"><strong>${escapeHtml(r.deviceId)}</strong> · gate ${escapeHtml(r.gate)} · batch ${r.batchSeq} · received ${escapeHtml(ist(r.receivedAt))}` +
      `<ul>${r.scans.map(s => `<li>#${s.seq} · ${escapeHtml(s.ticketNumber ?? 'unreadable code')} · scanned ${escapeHtml(ist(s.scannedAt))} (device time)</li>`).join('')}</ul>` +
      (r.localClearedAt ? `<p data-local-cleared>Pending scans cleared on the device by ${escapeHtml(r.localClearedBy ?? '')} · ${escapeHtml(r.localClearReason ?? '')}</p>` : '') +
      (r.status === 'resolved' ? `<p data-resolved>Resolved by ${escapeHtml(r.resolvedBy ?? '')} · ${escapeHtml(r.resolution ?? '')}</p>`
        : form('/v1/gate-devices/quarantine/resolve', 'quarantine-resolve', hidden('quarantine', r.id) + '<label>Resolution <input type="text" name="reason" minlength="5" maxlength="300" required></label>', 'Resolve (no admission)')) + '</li>').join('')}</ul>`
      : '<p data-no-quarantine>Nothing quarantined.</p>') + '</section>';
  const body = `<div data-exceptions data-can-approve="${q.canApprove}"><h3>Pending (${pending.length})</h3>${pending.length ? `<ul>${pending.map(item).join('')}</ul>` : '<p data-no-pending>No pending exceptions.</p>'}` +
    (q.canRequest ? '<p>To request one, <a href="/temple/gate">scan the ticket at the gate</a>; a ticket refused only for its booked slot offers "Request supervised exception".</p>' : '') +
    `<h3>Decided</h3>${done.length ? `<ul>${done.map(item).join('')}</ul>` : '<p>None yet.</p>'}${quarantine}</div>`;
  return drawer({ id: 'exceptions-title', title: 'Gate exceptions', subtitle: 'Outside the booked slot only; a separate authorized approver decides', close: '/temple', body });
}
