// Settlement ledger: one entry per money movement, written in the same transaction as the movement itself (a captured payment, a
// completed refund). Each entry carries what reconciliation groups by: temple, counter, cashier, shift, service and IST business day
// (docs/modules/refunds.md). Policy defaults are flagged there: the shift schedule and refund attribution.
export type LedgerEntry = {
  id: string; institution: string; jurisdiction?: string; kind: 'collection' | 'refund'; amountMinor: number; currency: 'INR';
  orderId: string; refundId?: string; receiptNumber?: string; fulfilment: 'booked' | 'unfulfilled';
  counter: string; cashier: string; shift: string; service: string; businessDay: string; at: string; source: string;
  // M04-02: how the devotee paid at the counter, and for cash the cashier's till (absent: not recorded, treated as non-cash).
  tender?: 'cash' | 'upi' | 'card'; till?: string;
};
// IST business day: the calendar date in India (00:00-24:00 IST).
export const istDay = (at: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(at);
// Shift: the assignment's own shift when it has one; otherwise the default IST schedule (morning before 12:00, evening from 12:00).
export function shiftOf(assignmentShift: string | undefined, at: Date) {
  if (assignmentShift) return assignmentShift;
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(at));
  return hour < 12 ? 'morning' : 'evening';
}
