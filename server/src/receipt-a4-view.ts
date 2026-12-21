import { stateHeader, a4Foot } from './state-header.ts';
import { slotTimeLabel, isWholeDay } from './slots.ts';
// A4 receipt with the attached receipt image, for a regular laser/inkjet printer (browser print or Print to PDF). It carries the receipt's
// details and its payment-proof QR, the issued ticket numbers with their current copy, and the image. It never carries a ticket admission
// QR: admission stays with the printed ticket and its reprint rules. Thermal tickets keep their own path (src/print-view.ts, ESC/POS).
import { escapeHtml } from './drawer.ts';
import type { Receipt, ReceiptImage } from './bookings.ts';
import type { Ticket } from './printing.ts';
import { qrSvg } from './qr-image.ts';

const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const ist = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) + ' IST';
export const a4Url = (receiptId: string) => '/temple/receipts/' + encodeURIComponent(receiptId) + '/a4';
export const imageUrl = (receiptId: string, version: number) => '/v1/ticketing/receipts/' + encodeURIComponent(receiptId) + '/image?v=' + version;

export function a4ReceiptPage(input: { receipt: Receipt; image: ReceiptImage; tickets: Ticket[]; printedAt: string; printedBy: string }) {
  const { receipt, image, tickets } = input;
  const rows = tickets.map(t => `<tr data-a4-ticket="${escapeHtml(t.number)}" data-a4-copy="${t.copy}"><td>${escapeHtml(t.number)}</td><td>${t.index} of ${t.of}</td>` +
    `<td>${t.copy === 1 ? 'Original' : `Duplicate · copy ${t.copy}`}</td></tr>`).join('');
  const refunded = receipt.status === 'refunded' ? `<p class="refunded" data-a4-refunded>REFUNDED${receipt.refundedAt ? ' · ' + escapeHtml(ist(receipt.refundedAt)) : ''} · not valid for admission</p>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>Receipt ${escapeHtml(receipt.number)} with photo · mytemple</title><link rel="stylesheet" href="/staff/receipt-a4.css"></head>` +
    `<body data-a4-receipt="${escapeHtml(receipt.id)}">` +
    `<div class="toolbar" data-a4-toolbar><p>A4 receipt for a regular laser or inkjet printer. In the print dialog choose an A4 printer, or Save as PDF. Thermal tickets print from the counter as before.</p>` +
    `<button type="button" data-a4-print>Print receipt with photo (A4)</button><a href="/temple/counter">Back to counter</a></div>` +
    `<main class="sheet">${stateHeader}<header><div><p class="temple">${escapeHtml(receipt.templeName)}</p><p class="code">Registry code ${escapeHtml(receipt.registryCode)}</p></div>` +
    `<div class="title"><h1>Receipt</h1><p class="number" data-a4-number>${escapeHtml(receipt.number)}</p></div></header>${refunded}` +
    `<section class="details"><dl><dt>Offering</dt><dd>${escapeHtml(receipt.offeringName)} (${receipt.kind === 'darshan' ? 'Darshan' : 'Seva'})</dd>` +
    `<dt>Date and time</dt><dd>${escapeHtml(receipt.slot.date)} · ${escapeHtml(slotTimeLabel(receipt.slot))}${isWholeDay(receipt.slot) ? '' : ' IST'}</dd>` +
    `<dt>Quantity</dt><dd>${receipt.quantity}</dd><dt>Unit price</dt><dd>${money(receipt.unitAmountMinor)}</dd><dt>Total paid</dt><dd class="total">${money(receipt.totalMinor)}</dd>` +
    `<dt>Receipt issued</dt><dd>${escapeHtml(ist(receipt.issuedAt))}</dd></dl>` +
    `<figure class="qr" data-a4-qr data-qr-content="${escapeHtml(receipt.qr)}">${qrSvg(receipt.qr, 'Receipt QR code ' + receipt.number)}<figcaption>Receipt QR: proof of payment, not an admission pass</figcaption></figure></section>` +
    `<figure class="photo" data-a4-image="${image.version}"><img src="${escapeHtml(imageUrl(receipt.id, image.version))}" alt="Image attached to receipt ${escapeHtml(receipt.number)}" width="${image.width}" height="${image.height}">` +
    `<figcaption>Attached at the counter ${escapeHtml(ist(image.attachedAt))} · image version ${image.version}</figcaption></figure>` +
    `<section class="tickets"><h2>Tickets on this receipt</h2><table><thead><tr><th scope="col">Ticket number</th><th scope="col">Position</th><th scope="col">Copy in force</th></tr></thead>` +
    `<tbody>${rows || '<tr><td colspan="3">No tickets issued yet.</td></tr>'}</tbody></table>` +
    `<p class="note">Admission is by the printed ticket and its own QR. Replacement tickets need an approved reprint.</p></section>` +
    `${a4Foot(true)}<footer><p>Printed ${escapeHtml(ist(input.printedAt))} by ${escapeHtml(input.printedBy)} · mytemple temple ticketing</p></footer></main>` +
    `<script src="/staff/receipt-a4.js"></script></body></html>`;
}
