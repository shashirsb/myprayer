// The public receipt verification page (anonymous): temple, receipt number, issue date and status. No donor, amount or payment detail; nothing to download.
import { escapeHtml as e } from './drawer.ts';

export const receiptVerifyUrl = (ref: string) => '/verify/receipt/' + encodeURIComponent(ref);
export type Verified = { valid: true; temple: string; district: string; number: string; issuedOn: string; status: 'valid' | 'voided' | 'superseded' | 'reversed' | 'adjusted'; replaces: boolean; synthetic: boolean } | { valid: false } | { limited: true };
const words: Record<string, string> = { valid: 'Valid', voided: 'Cancelled', superseded: 'Replaced by a newer receipt', reversed: 'Not valid: payment reversed', adjusted: 'Valid, adjusted after a part of the payment came back' };
const shell = (title: string, body: string) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${e(title)}</title>`
  + `<link rel="stylesheet" href="/public/grievance.css"></head><body><main><h1>${e(title)}</h1>${body}</main></body></html>`;
export function receiptVerifyPage(v: Verified) {
  if ('limited' in v) return shell('Please wait a little', `<p data-receipt-verified="limited" role="status">Too many checks were made from this device. Please try again in a minute.</p>`);
  if (!v.valid) return shell('Receipt not verified', `<p data-receipt-verified="no" role="status"><strong>Not verified.</strong> No receipt with this reference is in the temple's records. Please contact the temple office.</p>`);
  return shell('Receipt verified', `<p data-receipt-verified="${e(v.status)}" role="status"><strong>${e(words[v.status])}.</strong> This donation receipt is in the temple's records.</p>`
    + `<dl><dt>Temple</dt><dd>${e(v.temple)}</dd><dt>Receipt</dt><dd>${e(v.number)}</dd><dt>Issue date</dt><dd>${e(v.issuedOn)}</dd><dt>Status</dt><dd>${e(words[v.status])}</dd></dl>`
    + (v.replaces ? '<p>This receipt replaces an earlier one that was cancelled.</p>' : '')
    + `<p>Donor and payment details are protected and are not shown here.</p>` + (v.synthetic ? '<p><strong>Synthetic demo record: not a real receipt.</strong></p>' : ''));
}

// Phase 5: the same check for a room booking receipt (no guest, phone or amount).
export type VerifiedStay = { valid: true; temple: string; number: string; checkIn: string; checkOut: string; status: 'valid' | 'cancelled' | 'expired' | 'completed' | 'unpaid'; synthetic: boolean; receipts?: { number: string; kind: string; valid: true }[] } | { valid: false } | { limited: true };
const stayWords: Record<string, string> = { valid: 'Valid booking', cancelled: 'Cancelled', expired: 'Expired: not paid in time', completed: 'Stay completed', unpaid: 'Not paid yet' };
export function stayVerifyPage(v: VerifiedStay) {
  if ('limited' in v) return shell('Please wait a little', `<p data-receipt-verified="limited" role="status">Too many checks were made from this device. Please try again in a minute.</p>`);
  if (!v.valid) return shell('Booking not verified', `<p data-receipt-verified="no" role="status"><strong>Not verified.</strong> No room booking with this reference is in the temple's records. Please contact the temple office.</p>`);
  return shell('Booking verified', `<p data-receipt-verified="${e(v.status)}" role="status"><strong>${e(stayWords[v.status])}.</strong> This room booking is in the temple's records.</p>`
    + `<dl><dt>Temple</dt><dd>${e(v.temple)}</dd><dt>Booking</dt><dd>${e(v.number)}</dd><dt>Check in</dt><dd>${e(v.checkIn)}</dd><dt>Check out</dt><dd>${e(v.checkOut)}</dd><dt>Status</dt><dd>${e(stayWords[v.status])}</dd></dl>`
    + (v.receipts?.length ? `<h2>Receipts</h2><ul data-verified-receipts>${v.receipts.map(r => `<li>${e(r.number)} · ${e(r.kind === 'refund' ? 'Refund' : 'Payment')} · valid</li>`).join('')}</ul>` : '')
    + `<p>Guest and payment details are protected and are not shown here.</p>` + (v.synthetic ? '<p><strong>Synthetic demo record: not a real booking.</strong></p>' : ''));
}

// Phase 6 round 2: the same check for a prasada coupon (no devotee, phone or amount).
export type VerifiedCoupon = { valid: true; temple: string; number: string; item: string; date: string; status: 'valid' | 'served' | 'cancelled' | 'expired' | 'unpaid' | 'reversed'; reprints: number; synthetic: boolean } | { valid: false } | { limited: true };
const couponWords: Record<string, string> = { valid: 'Valid coupon', served: 'Served', cancelled: 'Cancelled', expired: 'Expired: not paid in time', unpaid: 'Not paid yet', reversed: 'Not valid: payment reversed' };
export function couponVerifyPage(v: VerifiedCoupon) {
  if ('limited' in v) return shell('Please wait a little', `<p data-receipt-verified="limited" role="status">Too many checks were made from this device. Please try again in a minute.</p>`);
  if (!v.valid) return shell('Coupon not verified', `<p data-receipt-verified="no" role="status"><strong>Not verified.</strong> No prasada coupon with this reference is in the temple's records. Please contact the temple office.</p>`);
  return shell('Coupon verified', `<p data-receipt-verified="${e(v.status)}" role="status"><strong>${e(couponWords[v.status])}.</strong> This prasada coupon is in the temple's records.</p>`
    + `<dl><dt>Temple</dt><dd>${e(v.temple)}</dd><dt>Coupon</dt><dd>${e(v.number)}</dd><dt>Item</dt><dd>${e(v.item)}</dd><dt>Day</dt><dd>${e(v.date)}</dd><dt>Status</dt><dd>${e(couponWords[v.status])}</dd></dl>`
    + (v.reprints ? `<p>This coupon has been reprinted ${v.reprints} time${v.reprints === 1 ? '' : 's'}; the number is the same and nothing was charged again.</p>` : '')
    + `<p>Devotee and payment details are protected and are not shown here.</p>` + (v.synthetic ? '<p><strong>Synthetic demo record: not a real coupon.</strong></p>' : ''));
}
