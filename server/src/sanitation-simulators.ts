// Local simulators for module 12 follow-up work (development, demo and tests only; never wired in production):
//   - an SMS provider behind the existing notification outbox (src/rituals.ts deliver): idempotent by notification id, scripted transient and
//     permanent failures, a lost response after acceptance, and delivery receipts that arrive later;
//   - a payout provider for contractor payments (SN-14): idempotent by invoice, scripted failures, a lost response after the money moved.
// Nothing here talks to a network, holds a credential or uses a real phone number or bank account. Numbers and payment references are
// derived, clearly synthetic strings.
import { createHash } from 'node:crypto';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
// A synthetic, unroutable number for a person ID: "SIM+000-" and seven digits.
export const syntheticNumber = (personId: string) => 'SIM+000-' + String(Number.parseInt(sha('sms:' + personId).slice(0, 8), 16) % 10_000_000).padStart(7, '0');

export type SmsStep = 'transient' | 'permanent' | 'lose_response' | 'fail';   // 'fail' is the older name of 'transient' (module 11 tests)
export type SmsError = Error & { permanent?: boolean };
export type SmsMessage = { key: string; providerRef: string; to: string; recipient: string; institution: string; title: string; body: string; acceptedAt: string; calls: number;
  status: 'accepted' | 'delivered' | 'undelivered' | 'expired'; receiptAt?: string; receiptCode?: string };

export function localSmsProvider(clock: () => Date = () => new Date()) {
  const messages = new Map<string, SmsMessage>();
  const byRef = new Map<string, string>();
  let script: SmsStep[] = [];
  let calls = 0, rejected = 0;
  const fail = (message: string, permanent: boolean) => Object.assign(new Error(message), permanent ? { permanent: true } : {}) as SmsError;
  return {
    // Test and inspection aids.
    messages, get delivered() { return messages; }, get calls() { return calls; }, get rejected() { return rejected; },
    script(...steps: SmsStep[]) { script = steps; },
    // Messages in the order accepted, optionally of one temple (what a provider console would show).
    inspect(institution?: string) { return [...messages.values()].filter(m => !institution || m.institution === institution).sort((a, b) => a.acceptedAt.localeCompare(b.acceptedAt) || a.key.localeCompare(b.key)); },
    byProviderRef(providerRef: string) { const key = byRef.get(providerRef); return key ? messages.get(key) ?? null : null; },
    // The provider's delivery receipt for a message it accepted (arrives after the send call returned).
    receipt(providerRef: string, status: 'delivered' | 'undelivered' | 'expired', code?: string) {
      const message = this.byProviderRef(providerRef);
      if (!message) return null;
      if (message.status === 'accepted') Object.assign(message, { status, receiptAt: clock().toISOString(), ...(code ? { receiptCode: code } : {}) });
      return message;
    },
    // RitualDelivery: one message per notification key, however often it is sent.
    async send(m: { key: string; recipient: string; channel: string; title: string; body: string; institution: string }) {
      calls++;
      const step = script.shift();
      if (step === 'transient' || step === 'fail') throw fail('sms_provider_unavailable', false);
      if (step === 'permanent') { rejected++; throw fail('sms_number_rejected', true); }
      let message = messages.get(m.key);
      if (!message) {
        message = { key: m.key, providerRef: 'SIM-SMS-' + sha('sms-ref:' + m.key).slice(0, 12).toUpperCase(), to: syntheticNumber(m.recipient), recipient: m.recipient, institution: m.institution,
          title: m.title, body: m.body, acceptedAt: clock().toISOString(), calls: 0, status: 'accepted' };
        messages.set(m.key, message); byRef.set(message.providerRef, m.key);
      }
      message.calls++;
      if (step === 'lose_response') throw fail('sms_no_response', false);
      return { providerRef: message.providerRef };
    },
  };
}
export type SmsProvider = ReturnType<typeof localSmsProvider>;

export type PayoutStep = 'transient' | 'permanent' | 'lose_response';
export type PayoutError = Error & { permanent?: boolean };
export type PayoutRecord = { key: string; reference: string; amountMinor: number; currency: 'INR'; payee: string; narration: string; at: string; calls: number };

export function localPayoutProvider(clock: () => Date = () => new Date()) {
  const payments = new Map<string, PayoutRecord>();
  let script: PayoutStep[] = [];
  let calls = 0;
  const fail = (message: string, permanent: boolean) => Object.assign(new Error(message), permanent ? { permanent: true } : {}) as PayoutError;
  return {
    payments, get calls() { return calls; },
    script(...steps: PayoutStep[]) { script = steps; },
    get totalMinor() { return [...payments.values()].reduce((s, p) => s + p.amountMinor, 0); },
    // Idempotent by key: a repeated call returns the payment it already made (a different amount under one key is refused).
    async pay(input: { key: string; amountMinor: number; currency: 'INR'; payee: string; narration: string }) {
      calls++;
      const step = script.shift();
      if (step === 'transient') throw fail('payout_provider_unavailable', false);
      if (step === 'permanent') throw fail('payout_account_rejected', true);
      let record = payments.get(input.key);
      if (record && record.amountMinor !== input.amountMinor) throw fail('payout_key_conflict', true);
      if (!record) {
        record = { key: input.key, reference: 'SIM-PAY-' + sha('pay-ref:' + input.key).slice(0, 12).toUpperCase(), amountMinor: input.amountMinor, currency: input.currency, payee: input.payee,
          narration: input.narration, at: clock().toISOString(), calls: 0 };
        payments.set(input.key, record);
      }
      record.calls++;
      if (step === 'lose_response') throw fail('payout_no_response', false);
      return { reference: record.reference };
    },
  };
}
export type PayoutProvider = ReturnType<typeof localPayoutProvider>;
// What the services need of a payout provider (a real one would implement the same seam).
export type PayoutSeam = Pick<PayoutProvider, 'pay'> & { payments?: Map<string, PayoutRecord> };
