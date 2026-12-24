import { slotTimeLabel, isWholeDay } from './slots.ts';
// Printing views: the printing section of the counter's hold drawer, the reprint approval drawer, and the one-time printable ticket page.
import { fieldLabels } from './sankalpa.ts';
import { escalationNote } from './escalation.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Receipt, ReceiptImage } from './bookings.ts';
import { a4Url, imageUrl } from './receipt-a4-view.ts';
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
  stepUp: { enrollmentRequired?: boolean; localCashier?: boolean; fresh: boolean; verifiedAt?: string; freshUntil?: string }; testPrinter: boolean; can: { print: boolean; request: boolean };
  image?: { required: boolean; current: ReceiptImage | null; locked: boolean };
};

// Receipt photo (offering marked "Image attachment required?"): one image per receipt, attached before the first original is printed.
// Take photo (live camera on phone or desktop; the device's camera picker when live capture is unavailable) or choose from the gallery
// or files; the browser shows a preview to retake or replace before uploading. The server validates, strips metadata and keeps it private.
export function receiptImageSection(receipt: Receipt, image: NonNullable<Printing['image']>, canAttach: boolean, originalsPrinted: number) {
  if (!image.required) return '';
  const current = image.current;
  const state = image.locked ? 'locked' : current ? 'attached' : 'missing';
  const status = state === 'missing' ? '<p class="notice" data-image-status-text>A photo is required for this receipt. Attach one before printing tickets. Payment is complete; this order stays open until then.</p>'
    : state === 'attached' ? `<p data-image-status-text>Photo attached (version ${current!.version}). You can still replace it until tickets are printed.</p>`
    : `<p data-image-status-text>${current ? `Photo locked: tickets were issued with version ${current.version}.` : 'No photo was attached.'}</p>`;
  const figure = current ? `<figure class="receipt-photo" data-image-current="${current.version}"><img src="${escapeHtml(imageUrl(receipt.id, current.version))}" alt="Photo attached to receipt ${escapeHtml(receipt.number)}" width="${current.width}" height="${current.height}" loading="lazy">` +
    `<figcaption>${current.width} × ${current.height} · ${Math.round(current.size / 1024)} KB · attached ${escapeHtml(ist(current.attachedAt))} by ${escapeHtml(current.attachedBy)}</figcaption></figure>` : '';
  const capture = canAttach && !image.locked ? `<div class="image-capture" data-image-capture data-upload-url="/v1/ticketing/receipts/image?receipt=${encodeURIComponent(receipt.id)}">` +
    `<div class="image-actions"><button type="button" data-image-camera>Take photo</button>` +
    `<label class="btn btn-secondary file-pick">Choose from gallery or files<input type="file" accept="image/jpeg,image/png,image/*" data-image-file></label>` +
    `<input type="file" accept="image/*" capture="environment" data-image-camera-fallback hidden></div>` +
    `<div class="image-live" data-image-live hidden><video data-image-video playsinline muted aria-label="Live camera preview"></video>` +
    `<div class="image-actions"><button type="button" data-image-shoot>Capture</button><button type="button" class="btn-secondary" data-image-cancel>Cancel</button></div></div>` +
    `<div class="image-preview" data-image-preview hidden><img data-image-preview-img alt="Preview of the photo to attach"><p data-image-preview-info></p>` +
    `<div class="image-actions"><button type="button" data-image-attach>${current ? 'Replace attached photo' : 'Attach photo'}</button><button type="button" class="btn-secondary" data-image-retake>Retake or choose another</button></div></div>` +
    `<p class="note">JPEG or PNG, up to 5 MB. Location and camera details are removed before it is stored.</p>` +
    `<p role="alert" data-image-error></p><p aria-live="polite" data-image-progress></p></div>` : '';
  const a4 = current && originalsPrinted > 0
    ? `<p><a class="btn" href="${escapeHtml(a4Url(receipt.id))}" target="_blank" rel="noopener" data-a4-link>Print receipt with photo (A4)</a> <span class="muted">Regular A4 printer or Save as PDF. Thermal tickets are unaffected.</span></p>` : '';
  return `<section class="receipt-image" data-receipt-image data-image-state="${state}"><h3>Receipt photo</h3>${status}${figure}${capture}${a4}</section>`;
}
const jobLabels: Record<PrintJob['status'], string> = {
  sending: 'Sending to printer', printed: 'Printed', failed_no_paper: 'Failed before any paper was produced',
  uncertain: 'Outcome unknown: paper may have been produced',
};
const printerChoice = (printers: Printer[], selected?: string) => printers.length === 1
  ? `${hidden('printer', printers[0].id)}<p>Printer: <strong data-printer="${escapeHtml(printers[0].id)}">${escapeHtml(printers[0].name)}</strong></p>`
  : `<label>Printer <select name="printer" required>${printers.map(p => `<option value="${escapeHtml(p.id)}"${p.id === selected ? ' selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}</select></label>`;

// Counter: print originals on the counter's own printer after a fresh face check, follow each print job, retry a job that failed before
// any paper was produced, print approved duplicates, and request a reprint for an issued ticket.
export function printingSection(receipt: Receipt, printing: Printing, requestKey: string, station?: string, contacts: string[] = []) {
  const remaining = receipt.quantity - printing.originalsPrinted;
  const status = `<p data-originals-printed="${printing.originalsPrinted}" data-originals-quantity="${receipt.quantity}">Originals printed: ${printing.originalsPrinted} of ${receipt.quantity}` +
    (remaining > 0 ? ` · ${remaining} left to print` : ' · all originals issued; a replacement needs an approved reprint') + '</p>';
  const configured = printing.can.print && printing.counter?.status === 'active' && printing.printers.length > 0;
  const ready = configured && !printing.stepUp.enrollmentRequired;
  const simulated = configured && printing.testPrinter && printing.printers.some(p=>p.adapter==='local-test');
  const sample = simulated && remaining > 0 && receipt.status!=='refunded' ?
    '<details class="sample-ticket" data-sample-ticket><summary>Preview sample ticket · no camera or printer needed</summary>' +
    '<p>This preview does not send a print job or use a paid ticket.</p>' +
    '<div><strong>SAMPLE · NOT VALID FOR ENTRY</strong>' +
    `<p>${escapeHtml(receipt.templeName)}</p><b>${escapeHtml(receipt.offeringName)}</b>` +
    `<p>${escapeHtml(receipt.slot.date)} · ${escapeHtml(slotTimeLabel(receipt.slot))}${isWholeDay(receipt.slot) ? '' : ' IST'}</p>` +
    `<p>1 person · ${money(receipt.unitAmountMinor)}</p><small>No admission code issued</small></div></details>` : '';
  const enroll = configured && printing.stepUp.enrollmentRequired && (remaining>0 || printing.reprints.some(r=>r.status==='approved' && !r.dispatched) || printing.jobs.some(j=>j.status==='failed_no_paper')) ?
    // PH-1 (2026-12-19): the photo is added by the Staff administrator in Users & Roles; the retired photo enrolment operator is not named.
    '<section class="approval-next" data-print-blocked="enrollment"><b>Your photo is needed before printing</b>' +
    '<p>Payment is recorded. Do not collect it again. A cashier photo is required for the identity check, even with a test printer.</p>' +
    '<p>Ask the Staff administrator to add your photo in Users &amp; Roles.</p>' +
    '<p>Sign in again as Cashier. Reopen this receipt, select Verify face to print and follow the camera instructions. Then select Print tickets once.</p></section>' : '';
  const role = (name:string,i:number) => '<strong>'+name+'</strong>'+(contacts[i] ? ' <small>'+escapeHtml(contacts[i])+'</small>' : '');
  const help = !remaining || !printing.can.print || printing.printers.length || !station ? '' :
    '<div class="approval-next"><b>Payment received. Keep this receipt and do not charge again.</b>' +
    '<p>An open till lets you take cash. Printing also needs a registered counter and an active printer.</p>' +
    (!printing.counter || printing.counter.status==='active' ? '<p>'+role('E-ticket administrator',0)+' · E-tickets › Counters › Printers tab › Register. Check counter <b>'+escapeHtml(station)+'</b> and its printer. Register only missing devices.</p>' : '') +
    '<p>'+role('E-ticket administrator',1)+' · E-tickets › Counters › Open this counter. Check that the counter is not paused and its printer is ready; choose Change printer (Assign printer) if needed.</p>' +
    '<p>Cashier · Refresh this receipt, complete any required checks and select Print tickets once.</p></div>';
  const place = !printing.counter ? '<p data-print-blocked="counter">'+(station ? 'Counter '+escapeHtml(station)+' is missing from the temple device register.' : 'No counter on this assignment. Check My assignment or ask the access administrator to assign a station.')+'</p>'
    : printing.counter.status !== 'active' ? `<p data-print-blocked="counter-disabled">${escapeHtml(printing.counter.name)} is disabled. Printing is not possible until the E-ticket administrator switches it on again.</p>`
    : !printing.printers.length ? `<p data-print-blocked="printer">No active printer is assigned to ${escapeHtml(printing.counter.name)}.</p>`
    : `<p data-counter="${escapeHtml(printing.counter.id)}">Counter: <strong>${escapeHtml(printing.counter.name)}</strong></p>`;
  const purpose = printing.counter ? 'print:' + printing.counter.id : '';
  const stepUp = ready ? `<div class="step-up" data-step-up data-purpose="${escapeHtml(purpose)}" data-step-up-state="${printing.stepUp.fresh ? 'fresh' : 'required'}">` +
    (printing.stepUp.fresh ? `<p>Face verified at ${escapeHtml(ist(printing.stepUp.verifiedAt!))}; valid for printing until ${escapeHtml(ist(printing.stepUp.freshUntil!))}.</p>`
      : `<p>Select Verify face to print to open the camera. Complete the identity check before printing${printing.stepUp.verifiedAt ? ` (the last one, at ${escapeHtml(ist(printing.stepUp.verifiedAt))}, has expired)` : ''}.</p>`) +
    `<button type="button" data-step-up-start>${printing.stepUp.fresh ? 'Verify face again' : 'Verify face to print'}</button>` +
    `<div data-step-up-panel hidden><video data-step-up-preview playsinline muted aria-label="Live camera preview"></video><p data-step-up-instruction aria-live="polite"></p>` +
    `<button type="button" data-step-up-capture>Start camera</button></div><p role="alert" data-step-up-error></p></div>` : '';
  const imageMissing = !!printing.image?.required && !printing.image.current && remaining > 0;
  const verified = ready && printing.stepUp.fresh;
  const print = ready && remaining > 0 && imageMissing
    ? `<p class="notice" data-print-blocked="image">Attach the receipt photo above before printing tickets.</p><button type="button" disabled>Print tickets</button>`
    : verified && remaining > 0
    ? `<form data-drawer-form data-form="ticket-print" action="/v1/ticketing/prints" method="post">${hidden('receipt', receipt.id)}${hidden('requestKey', requestKey)}` +
      `<label>Number of tickets to print <input type="number" name="count" min="1" max="${remaining}" value="${remaining}" required></label>${printerChoice(printing.printers)}` +
      `<button type="submit">Print tickets</button><p role="alert" data-form-error></p></form>` : '';
  const duplicates = verified ? printing.reprints.filter(r => r.status === 'approved' && !r.dispatched).map(r =>
    form('/v1/ticketing/reprints/print', 'reprint-print', hidden('request', r.id) + `<p>Approved duplicate of ${escapeHtml(r.ticketNumber)} (copy ${r.toCopy}).</p>` + printerChoice(printing.printers),
      'Print approved duplicate')).join('') : '';
  const jobs = printing.jobs.slice().reverse().map(j => `<li data-print-job="${escapeHtml(j.id)}" data-print-job-kind="${j.kind}" data-print-job-status="${j.status}">` +
    `<strong>${j.kind === 'original' ? 'Originals' : 'Duplicate'}</strong> · ${j.numbers.map(escapeHtml).join(', ')}${j.kind === 'reprint' ? ` (copy ${j.copies[0]})` : ''} · ` +
    `${escapeHtml(jobLabels[j.status])}${j.lastError && j.status !== 'printed' ? ` (${escapeHtml(j.lastError)})` : ''} · attempt ${j.attempts.filter(a => a.phase === 'sent').length}` +
    (j.status === 'failed_no_paper' && verified ? form('/v1/ticketing/print-jobs/retry', 'print-retry', hidden('job', j.id) + printerChoice(printing.printers, j.printerId), 'Retry print (same tickets and QRs)') : '') +
    (j.status === 'uncertain' ? '<p>Do not retry: paper may exist. Replace a missing ticket through a reprint request.</p>' : '') +
    (j.status === 'printed' && printing.testPrinter ? ` · <a href="/v1/dev/test-printer/jobs/${escapeHtml(j.id)}" target="_blank" rel="noopener" data-test-printer-output>Test printer output</a>` : '') + '</li>').join('');
  const pendingFor = (t: Ticket) => printing.reprints.find(r => r.ticketId === t.id && r.status === 'pending');
  const rows = printing.tickets.map(t => {
    const pending = pendingFor(t);
    const action = pending ? `<span data-reprint-status="pending">${pending.workflowCheck?.state === 'waiting' ? 'Reprint requested · awaiting verification' : 'Reprint requested · awaiting approval'}</span>`
      : printing.can.request ? `<details><summary>Request reprint</summary>${form('/v1/ticketing/reprints', 'reprint-request', hidden('ticket', t.id) +
        '<label>Reason <input type="text" name="reason" minlength="5" maxlength="300" required></label>', 'Request reprint')}</details>` : '';
    return `<tr data-ticket="${escapeHtml(t.number)}" data-ticket-copy="${t.copy}"><td>${escapeHtml(t.number)}</td><td>${t.index} of ${t.of}</td>` +
      `<td>${t.copy === 1 ? 'Original' : `Duplicate · copy ${t.copy}`}</td><td>${action}</td></tr>`;
  }).join('');
  const photo = printing.image ? receiptImageSection(receipt, printing.image, printing.can.print, printing.originalsPrinted) : '';
  const originals = printing.jobs.filter(j => j.kind === 'original');
  const completed = remaining === 0 && originals.length > 0 && originals.every(j => j.status === 'printed');
  const result = completed ? '<p class="note" data-sale-complete><strong>All original tickets printed.</strong> <a href="/temple/counter">Start another sale</a></p>' : '';
  return result + photo + `<section class="printing" data-printing><h3>Ticket printing</h3>${status}${place}${help}${sample}${enroll}${stepUp}${print}${duplicates}` +
    (jobs ? `<h4>Print jobs</h4><ul class="print-jobs">${jobs}</ul>` : '') +
    (rows ? `<h4>Issued tickets</h4><div class="table-wrap"><table class="tickets"><caption class="sr-only">Issued tickets</caption><thead><tr><th scope="col">Ticket number</th><th scope="col">Position</th><th scope="col">Copy</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>${rows}</tbody></table></div>` : '') + '</section>';
}

// Ticketing supervisor: pending reprint requests of the own temple; approve (optional note) or reject (reason required).
export function reprintsDrawer(queue: { pending: (ReprintRequest & {waitingFor?:string})[]; decided: ReprintRequest[]; personId: string }) {
  const pending = queue.pending.map(r => `<li data-reprint-request="${escapeHtml(r.id)}"><dl><dt>Ticket</dt><dd>${escapeHtml(r.ticketNumber)} (copy ${r.fromCopy} now valid)</dd>` +
    `<dt>Reason</dt><dd>${escapeHtml(r.reason)}</dd><dt>Requested</dt><dd>${escapeHtml(ist(r.requestedAt))}</dd></dl>` +
    (r.escalation ? '<p data-escalated>'+escapeHtml(escalationNote)+'</p>' : '') +
    (r.waitingFor || r.requestedBy === queue.personId ? '<p data-own-request>'+escapeHtml(r.waitingFor || (r.escalation ? 'The Executive Officer decides your reprint.' : 'Another authorized person must decide your reprint.'))+'</p>' :
    form('/v1/ticketing/reprints/decide', 'reprint-approve', hidden('request', r.id) + hidden('decision', 'approve') +
      '<label>Note (optional) <input type="text" name="note" maxlength="300"></label>', 'Approve reprint (invalidates earlier QRs)') +
    form('/v1/ticketing/reprints/decide', 'reprint-reject', hidden('request', r.id) + hidden('decision', 'reject') +
      '<label>Reason for rejection <input type="text" name="note" minlength="5" maxlength="300" required></label>', 'Reject')) + '</li>').join('');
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
// Sankalpa lines for a seva ticket (both languages for the labels; the devotee's own words are printed as given).
function sankalpaBlock(t: Ticket) {
  const k = t.sankalpa;
  if (!k) return '';
  const row = (label: string, value: string) => `<dt>${label}</dt><dd>${escapeHtml(value)}</dd>`;
  const f = (key: 'gothra' | 'nakshatra' | 'rashi') => k[key] ? row(`${fieldLabels[key].en} · ${fieldLabels[key].kn}`, k[key]!) : k.unknown?.includes(key) ? row(`${fieldLabels[key].en} · ${fieldLabels[key].kn}`, 'not known') : '';
  return `<dl class="sankalpa" data-ticket-sankalpa>${k.name ? row('Sankalpa · ಸಂಕಲ್ಪ', k.name) : ''}${f('gothra')}${f('nakshatra')}${f('rashi')}` +
    (k.onBehalf ? row('Booked on behalf', 'Yes') : '') + (k.family?.length ? row('With · ಜೊತೆ', k.family.join(', ')) : '') + '</dl>';
}
function ticketCard(t: Ticket) {
  const current = t.copies.find(c => c.copy === t.copy)!;
  const duplicate = t.copy > 1;
  return `<article class="ticket${duplicate ? ' duplicate' : ''}" data-print-ticket="${escapeHtml(t.number)}" data-print-copy="${t.copy}">${duplicate ? watermark(t.copy, current.issuedAt) : ''}` +
    `<div class="ticket-content"><header><p class="temple">${escapeHtml(t.templeName)}</p><p class="code">${escapeHtml(t.registryCode)}</p></header>` +
    (duplicate ? `<p class="duplicate-label" data-duplicate-label>DUPLICATE · copy ${t.copy} · reprinted ${escapeHtml(ist(current.issuedAt))} · earlier copies are void</p>` : '') +
    `<h1>${escapeHtml(t.offeringName)}</h1><dl><dt>Date and time</dt><dd>${escapeHtml(t.slot.date)} · ${escapeHtml(slotTimeLabel(t.slot))}${isWholeDay(t.slot) ? '' : ' IST'}</dd>` +
    `<dt>Admits</dt><dd>1 person · ticket ${t.index} of ${t.of}</dd><dt>Price</dt><dd>${money(t.unitAmountMinor)}</dd>` +
    `<dt>Ticket number</dt><dd class="number">${escapeHtml(t.number)}</dd><dt>Receipt</dt><dd>${escapeHtml(t.receiptNumber)}</dd></dl>` + sankalpaBlock(t) +
    `<figure class="qr" data-qr-content="${escapeHtml(t.qr)}">${qrSvg(t.qr, 'QR code for ticket ' + t.number)}<figcaption>Scan to verify · valid only for this copy</figcaption></figure></div></article>`;
}
// The document sent to the printer: one ticket per page (105 x 148 mm). In development the local test printer keeps it for viewing.
export function printPage(job: { kind: 'original' | 'reprint'; tickets: Ticket[]; printedAt: string; printer: string; jobId: string; attempt: number }) {
  const title = job.kind === 'original' ? `${job.tickets.length} ticket${job.tickets.length === 1 ? '' : 's'}` : 'Duplicate ticket';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · mytemple</title>` +
    `<link rel="stylesheet" href="/staff/print.css"></head><body data-print-document="${job.kind}">` +
    `<div class="toolbar"><p>Printer output · ${escapeHtml(job.printer)} · ${title} · job ${escapeHtml(job.jobId.slice(0, 8))} attempt ${job.attempt} · ${escapeHtml(ist(job.printedAt))}</p></div>` +
    `${job.tickets.map(ticketCard).join('')}</body></html>`;
}
