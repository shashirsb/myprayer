// A department order recorded by the person who approves an appointment: the Ministry approver for a new EO, the grant approver
// (or, for a first hire, the district Deputy Commissioner) for a temple role. It is what gives the role's decisions their authority
// instrument. Nothing here invents an order: the approver types the reference, and with no reference the decisions stay unusable.
import { redactText } from './evidence.ts';
import { escapeHtml } from './drawer.ts';
import type { Authority } from './roles.ts';

export type AuthorityOrder = { reference: string; validUntil: string; maximumAmountMinor?: number };
type Field = unknown;
const text = (v: Field) => typeof v === 'string' ? v.trim() : '';

// All or nothing: empty fields mean no order; any filled field means all of reference and end date must be valid.
export function readAuthorityOrder(body: { orderReference?: Field; orderUntil?: Field; orderLimit?: Field }, now: Date): { order?: AuthorityOrder; error?: string } {
  const reference = text(body.orderReference), untilText = text(body.orderUntil), limitText = text(body.orderLimit);
  if (!reference && !untilText && !limitText) return {};
  if (!/^[A-Za-z0-9][A-Za-z0-9 /._()-]{3,79}$/.test(reference)) return { error: 'invalid_authority_order' };
  const until = /^\d{4}-\d{2}-\d{2}$/.test(untilText) ? new Date(untilText + 'T23:59:59+05:30') : null;
  if (!until || Number.isNaN(until.getTime()) || until.getTime() <= now.getTime()) return { error: 'invalid_authority_order_end' };
  const limit = limitText ? Number(limitText) : undefined;
  if (limit !== undefined && !(Number.isFinite(limit) && limit >= 1 && limit <= 100_000_000)) return { error: 'invalid_authority_order_limit' };
  return { order: { reference: redactText(reference), validUntil: until.toISOString(), ...(limit !== undefined ? { maximumAmountMinor: Math.round(limit * 100) } : {}) } };
}

export function orderInstruments(order: AuthorityOrder, permissions: string[], validFrom: Date): Authority[] {
  return permissions.map(permission => ({ reference: order.reference, permission, validFrom, validUntil: new Date(order.validUntil),
    ...(order.maximumAmountMinor !== undefined ? { maximumAmountMinor: order.maximumAmountMinor } : {}) }));
}

export function orderFieldset(legend: string, hint: string) {
  return `<fieldset data-authority-order><legend>${escapeHtml(legend)}</legend><p class="hint">${escapeHtml(hint)}</p>` +
    `<label>Order reference (for example G.O. RD 45 MUZRAI 2026) <input name="orderReference" maxlength="80" autocomplete="off"></label>` +
    `<label>Valid until <input type="date" name="orderUntil"></label>` +
    `<label>Limit per decision in ₹ (optional; empty means no amount limit) <input name="orderLimit" inputmode="decimal" autocomplete="off"></label></fieldset>`;
}
