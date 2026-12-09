import { drawer, escapeHtml } from './drawer.ts';
import { qrSvg } from './qr-image.ts';
import type { Order, PaymentEvent, Receipt } from './bookings.ts';
import type { Hold } from './slots.ts';

export const holdUrl = (holdId: string) => '/temple/counter/holds/' + encodeURIComponent(holdId);
const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
const form = (action: string, name: string, fields: string, label: string) =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;

export function receiptSection(receipt: Receipt) {
  return `<section class="receipt" data-receipt="${escapeHtml(receipt.id)}"><h3>Ticket and receipt</h3><dl>` +
    `<dt>Number</dt><dd data-receipt-number>${escapeHtml(receipt.number)}</dd><dt>Temple</dt><dd>${escapeHtml(receipt.templeName)} (${escapeHtml(receipt.registryCode)})</dd>` +
    `<dt>Offering</dt><dd>${escapeHtml(receipt.offeringName)}</dd><dt>Slot (IST)</dt><dd>${escapeHtml(receipt.slot.date)} ${escapeHtml(receipt.slot.start)}–${escapeHtml(receipt.slot.end)}</dd>` +
    `<dt>Quantity</dt><dd>${receipt.quantity}</dd><dt>Paid</dt><dd>${money(receipt.totalMinor)}</dd><dt>Issued</dt><dd>${escapeHtml(receipt.issuedAt)}</dd></dl>` +
    // The receipt QR proves payment; it is not an admission pass. Each printed ticket carries its own QR (src/printing.ts).
    `<figure class="qr-image" data-qr-image>${qrSvg(receipt.qr, 'QR code for ticket ' + receipt.number)}<figcaption>Scan to verify</figcaption></figure>` +
    `<p>Verification code (QR content)</p><code class="qr-token" data-qr>${escapeHtml(receipt.qr)}</code></section>`;
}

// Counter view of one hold of the caller's own temple: payment order, local simulator (development only) and the issued receipt.
export function holdDrawer(hold: Hold, order: Order | null, receipt: Receipt | null, events: PaymentEvent[], permissions: string[], simulator: boolean, printing = '', refund = '') {
  const issue = permissions.includes('ticket.issue');
  const facts = `<dl><dt>Offering</dt><dd>${escapeHtml(hold.offering.name)}</dd><dt>Slot (IST)</dt><dd>${escapeHtml(hold.slot.date)} ${escapeHtml(hold.slot.start)}–${escapeHtml(hold.slot.end)}</dd>` +
    (hold.offering.imageRequired ? `<dt>Receipt photo</dt><dd data-photo-required-hold>Required: attach one photo after payment, before tickets are printed</dd>` : '') +
    `<dt>Quantity</dt><dd>${hold.quantity}</dd><dt>Price</dt><dd>${hold.quantity} × ${money(hold.unit.amountMinor)} = ${money(hold.totalMinor)} (tariff from ${escapeHtml(hold.unit.effectiveOn)})</dd>` +
    `<dt>Hold</dt><dd data-hold-status="${hold.status}">${hold.status} · expires ${escapeHtml(hold.expiresAt)}</dd>` +
    (order ? `<dt>Payment order</dt><dd data-order-status="${order.status}">${order.status}${order.reason ? ' · ' + escapeHtml(order.reason) : ''}</dd>` : '') +
    (order?.tender ? `<dt>Payment</dt><dd data-order-tender="${order.tender}">${order.tender === 'cash' ? 'Cash' : order.tender.toUpperCase()}${order.till ? ' · till ' + escapeHtml(order.till.slice(0, 8)) : ''}</dd>` : '') + '</dl>';
  const create = !order && issue && hold.status === 'active' ? form('/v1/ticketing/orders', 'order-create', hidden('hold', hold.id) +
    // M04-02: how the devotee pays; cash goes into the cashier's open till (Counter cash tills).
    '<label>Payment <select name="tender"><option value="">Not recorded</option><option value="cash">Cash (into my open till)</option><option value="upi">UPI</option><option value="card">Card</option></select></label>', 'Create payment order') : '';
  const pay = order && simulator && issue && (order.status === 'pending' || order.status === 'failed')
    ? '<h3>Local payment simulator (synthetic, development only)</h3>' +
      form('/v1/dev/payment-simulator', 'simulate-captured', hidden('order', order.id) + hidden('outcome', 'captured'), 'Simulate successful payment') +
      form('/v1/dev/payment-simulator', 'simulate-failed', hidden('order', order.id) + hidden('outcome', 'failed'), 'Simulate failed payment') : '';
  const log = events.length ? '<h3>Payment callbacks</h3><ul class="payment-events">' +
    events.map(e => `<li data-callback-outcome="${e.outcome}">${escapeHtml(e.receivedAt)} · ${escapeHtml(e.status ?? '')} · ${e.outcome}${e.reason ? ' · ' + escapeHtml(e.reason) : ''}</li>`).join('') + '</ul>' : '';
  return drawer({ id: 'booking-title', title: 'Hold ' + hold.id.slice(0, 8), subtitle: hold.offering.name, close: '/temple/counter', back: '/temple/counter', backLabel: 'Counter',
    // Two columns on a wide page: the order and its payment on the left, the receipt and printing on the right.
    body: `<div class="split"><div>${facts + create + pay + log + refund}</div>${receipt ? `<div>${receiptSection(receipt) + printing}</div>` : ''}</div>` });
}
