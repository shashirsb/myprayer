import { slotTimeLabel, isWholeDay } from './slots.ts';
import { cashSteps } from './till-view.ts';
import type { CashCheck } from './counter-tills.ts';
import { guide } from './workflow.ts';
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
    `<dt>Offering</dt><dd>${escapeHtml(receipt.offeringName)}</dd><dt>Slot (IST)</dt><dd>${escapeHtml(receipt.slot.date)} ${escapeHtml(slotTimeLabel(receipt.slot))}</dd>` +
    `<dt>Quantity</dt><dd>${receipt.quantity}</dd><dt>Paid</dt><dd>${money(receipt.totalMinor)}</dd><dt>Issued</dt><dd>${escapeHtml(receipt.issuedAt)}</dd></dl>` +
    // The receipt QR proves payment; it is not an admission pass. Each printed ticket carries its own QR (src/printing.ts).
    `<figure class="qr-image" data-qr-image>${qrSvg(receipt.qr, 'QR code for ticket ' + receipt.number)}<figcaption>Scan to verify</figcaption></figure>` +
    `<p>Verification code (QR content)</p><code class="qr-token" data-qr>${escapeHtml(receipt.qr)}</code></section>`;
}

// Counter view of one hold of the caller's own temple: payment order, local simulator (development only) and the issued receipt.
export function holdDrawer(hold: Hold, order: Order | null, receipt: Receipt | null, events: PaymentEvent[], permissions: string[], simulator: boolean, printing = '', refund = '', expired = false, tills = false, contact?: string, cash?: CashCheck | null,
  upi?: { available: boolean; simulator?: boolean; link: { status: 'open' | 'paid'; amountMinor: number; closeBy: string } | null } | null) {
  const issue = permissions.includes('ticket.issue');
  const facts = `<dl><dt>Offering</dt><dd>${escapeHtml(hold.offering.name)}</dd><dt>Slot (IST)</dt><dd>${escapeHtml(hold.slot.date)} ${escapeHtml(slotTimeLabel(hold.slot))}</dd>` +
    (hold.offering.imageRequired ? `<dt>Receipt photo</dt><dd data-photo-required-hold>Required: attach one photo after payment, before tickets are printed</dd>` : '') +
    `<dt>Quantity</dt><dd>${hold.quantity}</dd><dt>Price</dt><dd>${hold.quantity} × ${money(hold.unit.amountMinor)} = ${money(hold.totalMinor)} (tariff from ${escapeHtml(hold.unit.effectiveOn)})</dd>` +
    `<dt>Reservation</dt><dd data-hold-status="${hold.status}">${hold.status === 'active' && expired ? 'Expired' : hold.status}${hold.status === 'active' && !expired ? ' · expires '+escapeHtml(new Date(hold.expiresAt).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}))+' IST' : ''}</dd>` +
    (order ? `<dt>Payment status</dt><dd data-order-status="${order.status}">${order.status}${order.reason ? ' · ' + escapeHtml(order.reason) : ''}</dd>` : '') +
    (order?.tender ? `<dt>Payment</dt><dd data-order-tender="${order.tender}">${order.tender === 'cash' ? 'Cash' : order.tender.toUpperCase()}${order.till ? ' · till ' + escapeHtml(order.till.slice(0, 8)) : ''}</dd>` : '') + '</dl>';
  const active = hold.status === 'active' && !expired;
  const stages = ['Places', 'Payment', 'Tickets'];
  const help = contact ? 'Contact ' + contact + ' first. ' : '';
  const guidance = order?.status === 'captured_unfulfilled' ? guide('Payment received without a booking', help + 'Ask finance to review this payment before starting another sale.')
    : order?.status === 'refunding' || order?.status === 'refunded' ? guide(order.status === 'refunded' ? 'Payment refunded' : 'Refund in progress', 'Review the payment history below.')
    : receipt ? guide('Payment received', printing ? 'Check the receipt and ticket status below.' : 'Keep the receipt number for this booking.', stages, 2,
        printing ? ['#ticket-output', 'View tickets'] : undefined)
    : order?.status === 'paid' ? guide('Payment received', 'Check the receipt status before taking any further payment.')
    : !active ? guide(expired ? 'Reservation expired' : 'Reservation closed', 'Check any outstanding payment before reserving places again.', [], 0, ['/temple/counter', 'Back to counter'])
    : !issue ? guide('Awaiting payment', 'A cashier can continue this sale using the sale reference.', stages, 1)
    : order ? guide(order.status === 'failed' ? 'Payment failed' : 'Waiting for payment', order.tender === 'cash' ? 'Count the cash, then select Received.' : simulator ? 'Use the simulator below to test a payment result.' : 'Check the payment result before collecting money again.', stages, 1)
    : guide('Choose how to pay', 'Confirm the quantity and amount, then continue to payment. ' +
        (cash?.blocker ? 'Cash is paused. Select Cash to see how to reopen it, or choose UPI or card if that is how the visitor will pay.' :
          cash?.till ? 'Your till is open for cash.' : cash === null ? 'Check your till before collecting cash. Its status is unavailable.' : 'Choose the payment method the visitor is using.'), stages, 1,
        tills ? ['/temple/counter/tills', 'Check cash till'] : undefined);
  const cashHelp = cash?.blocker && tills ? '<div data-cash-block role="status" hidden>' + cashSteps(cash.blocker, contact) + '</div>' : '';
  const create = !order && issue && active ? form('/v1/ticketing/orders', 'order-create', hidden('hold', hold.id) +
    // M04-02: how the devotee pays; cash goes into the cashier's open till (Counter cash tills).
    `<label>Payment <select name="tender"><option value="">Not recorded</option><option value="cash">Cash${cashHelp ? ' (till needed)' : cash?.till ? ' (into my open till)' : ''}</option><option value="upi">UPI</option><option value="card">Card</option></select></label>` + cashHelp, 'Continue to payment') : '';
  // UPI: a single-use QR for exactly this amount on the temple's own Razorpay account; the receipt is issued when the gateway confirms.
  const ist = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });
  const upiPay = !upi || !order || !issue || !active || order.status !== 'pending' ? ''
    : !upi.available ? '<section class="upi-pay" data-upi-pay="not_set_up"><h3>Pay by UPI</h3><p class="note">UPI is not set up for this temple yet. The Executive Officer sets it up on the UPI payments page. Take cash or card instead.</p></section>'
    : !upi.link ? '<section class="upi-pay" data-upi-pay="start"><h3>Pay by UPI</h3>' + form('/v1/upi/qr', 'upi-qr-start', hidden('kind', 'ticketing') + hidden('order', order.id) +
        `<p>Shows a QR code for exactly ${money(order.amountMinor)}. The money goes to this temple's own bank account.</p>`, 'Show UPI QR code') + '</section>'
    : upi.link.status === 'open' ? `<section class="upi-pay" data-upi-pay="open"><h3>Scan to pay ${money(upi.link.amountMinor)}</h3>` +
        `<figure class="qr-image"><img src="/temple/counter/upi-qr/${encodeURIComponent(order.id)}" alt="UPI QR code for ${money(upi.link.amountMinor)}" width="240" height="240"><figcaption>Any UPI app · valid until ${escapeHtml(ist(upi.link.closeBy))} IST · one payment only</figcaption></figure>` +
        '<p class="note">Ask the devotee to scan and pay, then select Check payment. Do not take cash for this order as well.</p>' +
        form('/v1/upi/check', 'upi-check', hidden('kind', 'ticketing') + hidden('order', order.id), 'Check payment') +
        (upi.simulator ? '<p class="note">Test gateway (development only): no real UPI app can pay this QR.</p>' + form('/v1/upi/simulate', 'upi-simulate', hidden('kind', 'ticketing') + hidden('order', order.id), 'Simulate: devotee pays by UPI') : '') + '</section>'
    : '';
  // Cash is not a gateway payment: the cashier counts the money and presses Received. Only UPI, card and orders with no recorded method keep the
  // development payment simulator.
  const payable = !!order && active && issue && (order.status === 'pending' || order.status === 'failed');
  const cashPay = payable && order!.tender === 'cash'
    ? `<section class="cash-pay" data-cash-pay><h3>Cash payment</h3><p class="note">Count ${money(order!.amountMinor)} from the visitor, then select Received.</p>` +
      form('/v1/ticketing/orders/cash-received', 'cash-received', hidden('order', order!.id), 'Received · ' + money(order!.amountMinor)) + '</section>' : '';
  const pay = payable && simulator && order!.tender !== 'cash'
    ? '<h3>Local payment simulator (synthetic, development only)</h3>' +
      form('/v1/dev/payment-simulator', 'simulate-captured', hidden('order', order!.id) + hidden('outcome', 'captured'), 'Simulate successful payment') +
      form('/v1/dev/payment-simulator', 'simulate-failed', hidden('order', order!.id) + hidden('outcome', 'failed'), 'Simulate failed payment') : '';
  const log = events.length ? '<details><summary>Payment history</summary><ul class="payment-events">' +
    events.map(e => `<li data-callback-outcome="${e.outcome}">${escapeHtml(e.receivedAt)} · ${escapeHtml(e.status ?? '')} · ${e.outcome}${e.reason ? ' · ' + escapeHtml(e.reason) : ''}</li>`).join('') + '</ul></details>' : '';
  return drawer({ id: 'booking-title', title: 'Sale · ' + hold.offering.name, subtitle: hold.slot.date + ' · ' + slotTimeLabel(hold.slot) + (isWholeDay(hold.slot) ? '' : ' IST'), close: '/temple/counter', back: '/temple/counter', backLabel: 'Counter',
    // Two columns on a wide page: the order and its payment on the left, the receipt and printing on the right.
    body: guidance + `<div class="split" data-sale-name="${escapeHtml(hold.offering.name)}" data-sale-time="${hold.slot.date} · ${slotTimeLabel(hold.slot)}" data-quantity="${hold.quantity}" data-unit="${hold.unit.amountMinor}" data-total="${hold.totalMinor}"><div>${facts + create + upiPay + cashPay + pay + refund}<details class="sale-reference"><summary>Sale reference and payment history</summary><p><code>${escapeHtml(hold.id)}</code></p>${log}</details></div>${receipt ? `<div id="ticket-output">${receiptSection(receipt) + printing}</div>` : ''}</div>` });
}
