// Printing views: the printing section of the counter's hold drawer, the reprint approval drawer, and the one-time printable ticket page.
import { drawer, escapeHtml } from './drawer.ts';
import type { Receipt } from './bookings.ts';
import type { Counter, Printer } from './devices.ts';
import type { PrintBatch, PrintJob, ReprintRequest, Ticket } from './printing.ts';
import { qrSvg } from './qr-image.ts';

export const reprintsUrl = '/temple/reprints';
const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const ist = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) + ' IST';
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
const form = (action: string, name: string, fields: string, label: string) =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;

type Printing = {
  originalsPrinted: number; tickets: Ticket[]; batches: PrintBatch[]; reprints: ReprintRequest[]; jobs: PrintJob[]; counter: Counter | null; printers: Printer[];
  stepUp: { fresh: boolean; verifiedAt?: string; freshUntil?: string }; testPrinter: boolean; can: { print: boolean; request: boolean };
};
const jobLabels: Record<PrintJob['status'], string> = {
  sending: 'Sending to printer', printed: 'Printed', failed_no_paper: 'Failed before any paper was produced',
  uncertain: 'Outcome unknown: paper may have been produced',
};
const printerChoice = (printers: Printer[], selected?: string) => printers.length === 1
  ? `${hidden('printer', printers[0].id)}<p>Printer: <strong data-printer="${escapeHtml(printers[0].id)}">${escapeHtml(printers[0].name)}</strong></p>`
  : `<label>Printer <select name="printer" required>${printers.map(p => `<option value="${escapeHtml(p.id)}"${p.id === selected ? ' selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}</select></label>`;

// Counter: print originals on the counter's own printer after a fresh face check, follow each print job, retry a job that failed before
// any paper was produced, print approved duplicates, and request a reprint for an issued ticket.
export function printingSection(receipt: Receipt, printing: Printing, requestKey: string) {
  const remaining = receipt.quantity - printing.originalsPrinted;
  const status = `<p data-originals-printed="${printing.originalsPrinted}" data-originals-quantity="${receipt.quantity}">Originals printed: ${printing.originalsPrinted} of ${receipt.quantity}` +
    (remaining > 0 ? ` · ${remaining} left to print` : ' · all originals issued; a replacement needs an approved reprint') + '</p>';
  const ready = printing.can.print && !!printing.counter && printing.printers.length > 0;
  const place = !printing.counter ? '<p data-print-blocked="counter">This assignment has no counter at this temple, so it cannot print.</p>'
    : printing.counter.status !== 'active' ? `<p data-print-blocked="counter-disabled">${escapeHtml(printing.counter.name)} is disabled. Printing is not possible until a ticketing supervisor re-enables it.</p>`
    : !printing.printers.length ? `<p data-print-blocked="printer">No active printer is assigned to ${escapeHtml(printing.counter.name)}.</p>`
    : `<p data-counter="${escapeHtml(printing.counter.id)}">Counter: <strong>${escapeHtml(printing.counter.name)}</strong></p>`;
  const purpose = printing.counter ? 'print:' + printing.counter.id : '';
  const stepUp = ready ? `<div class="step-up" data-step-up data-purpose="${escapeHtml(purpose)}" data-step-up-state="${printing.stepUp.fresh ? 'fresh' : 'required'}">` +
    (printing.stepUp.fresh ? `<p>Face verified at ${escapeHtml(ist(printing.stepUp.verifiedAt!))}; valid for printing until ${escapeHtml(ist(printing.stepUp.freshUntil!))}.</p>`
      : `<p>A fresh face and liveness check at this counter is required before printing${printing.stepUp.verifiedAt ? ` (the last one, at ${escapeHtml(ist(printing.stepUp.verifiedAt))}, has expired)` : ''}.</p>`) +
    `<button type="button" data-step-up-start>${printing.stepUp.fresh ? 'Verify face again' : 'Verify face to print'}</button>` +
    `<div data-step-up-panel hidden><video data-step-up-preview playsinline muted aria-label="Live camera preview"></video><p data-step-up-instruction aria-live="polite"></p>` +
    `<button type="button" data-step-up-capture>Start camera</button></div><p role="alert" data-step-up-error></p></div>` : '';
  const print = ready && remaining > 0
    ? `<form data-drawer-form data-form="ticket-print" action="/v1/ticketing/prints" method="post">${hidden('receipt', receipt.id)}${hidden('requestKey', requestKey)}` +
      `<label>Number of tickets to print <input type="number" name="count" min="1" max="${remaining}" value="${remaining}" required></label>${printerChoice(printing.printers)}` +
      `<button type="submit">Print tickets</button><p role="alert" data-form-error></p></form>` : '';
  const duplicates = ready ? printing.reprints.filter(r => r.status === 'approved' && !r.dispatched).map(r =>
    form('/v1/ticketing/reprints/print', 'reprint-print', hidden('request', r.id) + `<p>Approved duplicate of ${escapeHtml(r.ticketNumber)} (copy ${r.toCopy}).</p>` + printerChoice(printing.printers),
      'Print approved duplicate')).join('') : '';
  const jobs = printing.jobs.slice().reverse().map(j => `<li data-print-job="${escapeHtml(j.id)}" data-print-job-kind="${j.kind}" data-print-job-status="${j.status}">` +
    `<strong>${j.kind === 'original' ? 'Originals' : 'Duplicate'}</strong> · ${j.numbers.map(escapeHtml).join(', ')}${j.kind === 'reprint' ? ` (copy ${j.copies[0]})` : ''} · ` +
    `${escapeHtml(jobLabels[j.status])}${j.lastError && j.status !== 'printed' ? ` (${escapeHtml(j.lastError)})` : ''} · attempt ${j.attempts.filter(a => a.phase === 'sent').length}` +
    (j.status === 'failed_no_paper' && ready ? form('/v1/ticketing/print-jobs/retry', 'print-retry', hidden('job', j.id) + printerChoice(printing.printers, j.printerId), 'Retry print (same tickets and QRs)') : '') +
    (j.status === 'uncertain' ? '<p>Do not retry: paper may exist. Replace a missing ticket through a reprint request.</p>' : '') +
    (j.status === 'printed' && printing.testPrinter ? ` · <a href="/v1/dev/test-printer/jobs/${escapeHtml(j.id)}" target="_blank" rel="noopener" data-test-printer-output>Test printer output</a>` : '') + '</li>').join('');
  const pendingFor = (t: Ticket) => printing.reprints.find(r => r.ticketId === t.id && r.status === 'pending');
  const rows = printing.tickets.map(t => {
    const pending = pendingFor(t);
    const action = pending ? `<span data-reprint-status="pending">Reprint requested · awaiting approval</span>`
      : printing.can.request ? `<details><summary>Request reprint</summary>${form('/v1/ticketing/reprints', 'reprint-request', hidden('ticket', t.id) +
        '<label>Reason <input type="text" name="reason" minlength="5" maxlength="300" required></label>', 'Request reprint')}</details>` : '';
    return `<tr data-ticket="${escapeHtml(t.number)}" data-ticket-copy="${t.copy}"><td>${escapeHtml(t.number)}</td><td>${t.index} of ${t.of}</td>` +
      `<td>${t.copy === 1 ? 'Original' : `Duplicate · copy ${t.copy}`}</td><td>${action}</td></tr>`;
  }).join('');
  return `<section class="printing" data-printing><h3>Ticket printing</h3>${status}${place}${stepUp}${print}${duplicates}` +
    (jobs ? `<h4>Print jobs</h4><ul class="print-jobs">${jobs}</ul>` : '') +
    (rows ? `<h4>Issued tickets</h4><div class="table-wrap"><table class="tickets"><caption class="sr-only">Issued tickets</caption><thead><tr><th scope="col">Ticket number</th><th scope="col">Position</th><th scope="col">Copy</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>` : '') + '</section>';
}

// Ticketing supervisor: pending reprint requests of the own temple; approve (optional note) or reject (reason required).
export function reprintsDrawer(queue: { pending: ReprintRequest[]; decided: ReprintRequest[]; personId: string }) {
  const pending = queue.pending.map(r => `<li data-reprint-request="${escapeHtml(r.id)}"><dl><dt>Ticket</dt><dd>${escapeHtml(r.ticketNumber)} (copy ${r.fromCopy} now valid)</dd>` +
    `<dt>Reason</dt><dd>${escapeHtml(r.reason)}</dd><dt>Requested</dt><dd>${escapeHtml(ist(r.requestedAt))}</dd></dl>` +
    (r.requestedBy === queue.personId ? '<p data-own-request>You requested this reprint; a different authorized person must decide it.</p>' : '') +
    form('/v1/ticketing/reprints/decide', 'reprint-approve', hidden('request', r.id) + hidden('decision', 'approve') +
      '<label>Note (optional) <input type="text" name="note" maxlength="300"></label>', 'Approve reprint (invalidates earlier QRs)') +
    form('/v1/ticketing/reprints/decide', 'reprint-reject', hidden('request', r.id) + hidden('decision', 'reject') +
      '<label>Reason for rejection <input type="text" name="note" minlength="5" maxlength="300" required></label>', 'Reject') + '</li>').join('');
  const decided = queue.decided.map(r => `<li data-reprint-decided="${r.status}">${escapeHtml(r.ticketNumber)} · ${r.status}${r.toCopy ? ' · copy ' + r.toCopy : ''} · ${escapeHtml(ist(r.decidedAt ?? r.requestedAt))}</li>`).join('');
  return drawer({ id: 'reprints-title', title: 'Reprint requests', subtitle: 'Approve or reject replacements for issued tickets', close: '/temple',
    body: (pending ? `<ul class="reprint-requests">${pending}</ul>` : '<p data-reprints-empty>No pending reprint requests.</p>') + (decided ? `<h3>Recent decisions</h3><ul>${decided}</ul>` : '') });
}

// The DUPLICATE watermark is a real SVG layer behind the ticket content (not a CSS background), so it prints even when the browser's
// "background graphics" option is off. The QR keeps its own white quiet zone on top, so the watermark never touches the code.
function watermark(copy: number, at: string) {
  const line = `DUPLICATE · COPY ${copy} · ${escapeHtml(ist(at)).toUpperCase()}`;
  const rows = Array.from({ length: 9 }, (_, i) => `<text x="-200" y="${i * 80 + 40}" transform="rotate(-30 200 300)">${line}</text>`).join('');
  return `<svg class="watermark" data-watermark aria-hidden="true" viewBox="0 0 400 600" preserveAspectRatio="xMidYMid slice"><g fill="#000" fill-opacity="0.13" font-family="sans-serif" font-size="26" font-weight="700" letter-spacing="2">${rows}</g></svg>`;
}
function ticketCard(t: Ticket) {
  const current = t.copies.find(c => c.copy === t.copy)!;
  const duplicate = t.copy > 1;
  return `<article class="ticket${duplicate ? ' duplicate' : ''}" data-print-ticket="${escapeHtml(t.number)}" data-print-copy="${t.copy}">${duplicate ? watermark(t.copy, current.issuedAt) : ''}` +
    `<div class="ticket-content"><header><p class="temple">${escapeHtml(t.templeName)}</p><p class="code">${escapeHtml(t.registryCode)}</p></header>` +
    (duplicate ? `<p class="duplicate-label" data-duplicate-label>DUPLICATE · copy ${t.copy} · reprinted ${escapeHtml(ist(current.issuedAt))} · earlier copies are void</p>` : '') +
    `<h1>${escapeHtml(t.offeringName)}</h1><dl><dt>Date and time</dt><dd>${escapeHtml(t.slot.date)} · ${escapeHtml(t.slot.start)}–${escapeHtml(t.slot.end)} IST</dd>` +
    `<dt>Admits</dt><dd>1 person · ticket ${t.index} of ${t.of}</dd><dt>Price</dt><dd>${money(t.unitAmountMinor)}</dd>` +
    `<dt>Ticket number</dt><dd class="number">${escapeHtml(t.number)}</dd><dt>Receipt</dt><dd>${escapeHtml(t.receiptNumber)}</dd></dl>` +
    `<figure class="qr" data-qr-content="${escapeHtml(t.qr)}">${qrSvg(t.qr, 'QR code for ticket ' + t.number)}<figcaption>Scan to verify · valid only for this copy</figcaption></figure></div></article>`;
}
// The document sent to the printer: one ticket per page (105 x 148 mm). In development the local test printer keeps it for viewing.
export function printPage(job: { kind: 'original' | 'reprint'; tickets: Ticket[]; printedAt: string; printer: string; jobId: string; attempt: number }) {
  const title = job.kind === 'original' ? `${job.tickets.length} ticket${job.tickets.length === 1 ? '' : 's'}` : 'Duplicate ticket';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · MyPrayer</title>` +
    `<link rel="stylesheet" href="/staff/print.css"></head><body data-print-document="${job.kind}">` +
    `<div class="toolbar"><p>Printer output · ${escapeHtml(job.printer)} · ${title} · job ${escapeHtml(job.jobId.slice(0, 8))} attempt ${job.attempt} · ${escapeHtml(ist(job.printedAt))}</p></div>` +
    `${job.tickets.map(ticketCard).join('')}</body></html>`;
}
