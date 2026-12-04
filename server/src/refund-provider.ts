// Refund providers. Only a local synthetic provider exists: no money moves anywhere. It is idempotent by key (the refund ID): a
// repeated request returns the first result and never pays out twice. It can be told to decline or to lose its response after paying.
import { randomUUID } from 'node:crypto';

export type RefundRequest = { key: string; orderId: string; institution: string; amountMinor: number; currency: 'INR' };
export type RefundResult = { status: 'refunded'; providerRef: string } | { status: 'declined'; error: string };
export interface RefundProvider { refund(request: RefundRequest): Promise<RefundResult> }
export type ScriptedRefund = 'refunded' | 'decline' | 'timeout_after_payout';

export function localRefundProvider() {
  const payouts = new Map<string, { providerRef: string; amountMinor: number; orderId: string; calls: number }>();
  const next: ScriptedRefund[] = [];
  const provider: RefundProvider & { payouts: typeof payouts; script(outcome: ScriptedRefund): void; calls: number } = {
    payouts, calls: 0,
    script(outcome) { next.push(outcome); },
    async refund(request) {
      provider.calls++;
      const earlier = payouts.get(request.key);
      if (earlier) { earlier.calls++; return { status: 'refunded', providerRef: earlier.providerRef }; }   // idempotent replay
      const outcome = next.shift() ?? 'refunded';
      if (outcome === 'decline') return { status: 'declined', error: 'synthetic_decline' };
      const providerRef = 'synrf_' + randomUUID().replaceAll('-', '').slice(0, 20);
      payouts.set(request.key, { providerRef, amountMinor: request.amountMinor, orderId: request.orderId, calls: 1 });
      if (outcome === 'timeout_after_payout') throw new Error('provider response lost after payout');
      return { status: 'refunded', providerRef };
    },
  };
  return provider;
}
