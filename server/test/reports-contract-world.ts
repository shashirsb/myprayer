// The Reports and analytics world shared by the role contract (test/reports-ui-contract.test.ts) and the local screen preview
// (dev/browser/reports-preview.ts): a test temple with money in and money out in every module a report reads, e-ticket sales, and a signed-in
// session for every role that opens the report pages. Synthetic data only.
import { demoApprover, demoFinanceApprover, demoGovAuditor, demoLogin, demoTicketingSupervisor } from '../dev/demo.ts';
import { bookingWorld } from './booking-world.ts';

type Rec = Record<string, unknown>;

export async function reportsContractWorld(options: { startAt?: number } = {}) {
  const w = await bookingWorld({ capacity: 40, ...options });
  const { h } = w;
  // E-tickets: two darshan sales (2 and 3 tickets), so the register has a first and a last ticket number.
  for (const quantity of [2, 3]) {
    const hold = await w.hold('a', quantity), order = await w.order('a', hold.id), paid = await w.capture('a', order);
    if (paid.status !== 200) throw new Error('sale failed: ' + JSON.stringify(paid.json()));
  }
  const data = h.hospitalityStore.data as unknown as Record<string, Map<string, Rec>>;
  const institution = 'syn-temple-a', today = w.day(0), at = h.clock().toISOString(), code = w.code('a');
  const put = (kind: string, doc: Rec) => data[kind].set(doc.id as string, { institution, ...doc });
  // Money in.
  put('bookings', { id: 'b1', number: code + '/ACC/000001', seq: 1, roomTypeName: 'Deluxe room', rooms: 1, nights: [today], checkIn: today, checkOut: today, charge: 'paid', amountMinor: 120000,
    payment: { mode: 'upi', amountMinor: 120000 }, status: 'checked_out', bookedBy: 'p1', bookedAt: at, businessDay: today });
  put('bookings', { id: 'b2', number: code + '/ACC/000002', seq: 2, roomTypeName: 'Deluxe room', rooms: 1, nights: [today], checkIn: today, checkOut: today, charge: 'paid', amountMinor: 120000,
    payment: { mode: 'cash', amountMinor: 120000 }, status: 'cancelled', cancelled: { kind: 'cancelled', refundDueMinor: 60000 }, bookedBy: 'p1', bookedAt: at, businessDay: today });
  put('coupons', { id: 'c1', number: code + '/PRS/000001', seq: 1, kind: 'prasada', offeringName: 'Laddu', quantity: 4, charge: 'paid', amountMinor: 10000, payment: { mode: 'cash', amountMinor: 10000 },
    status: 'fulfilled', issuedBy: 'p1', issuedAt: at, businessDay: today, date: today, window: '06:00-08:00' });
  put('amenityVisits', { id: 'v1', number: code + '/AVS/000001', seq: 1, kind: 'parking', pointCode: 'PK-1', persons: 1, enteredAt: at, enteredBy: 'p1', fee: { amountMinor: 3000, feeVersion: 1, mode: 'cash' } });
  put('rentReceipts', { id: 'r1', number: code + '/RNT/000001', seq: 1, leaseId: 'l1', leaseNumber: 'L-1', demandNumber: 'D-1', period: today.slice(0, 7), amountMinor: 500000, mode: 'bank_transfer',
    receivedOn: today, recordedBy: 'p1', recordedAt: at });
  put('festivalSales', { id: 's1', number: code + '/FSL/000001', seq: 1, counterKind: 'laddu', counter: 'F1', lines: [{ name: 'Laddu', quantity: 2 }], totalMinor: 4000, mode: 'upi', by: 'p1', at, day: today, status: 'completed' });
  put('instProgrammes', { id: 'm1', number: 'PRG-1', hallName: 'Kalyana mantapa', title: 'Wedding', day: today, payments: [
    { id: 'x', number: code + '/HPY/000001', kind: 'advance', amountMinor: 200000, mode: 'cash', by: 'p1', at }, { id: 'y', number: code + '/HPY/000002', kind: 'refund', amountMinor: 50000, mode: 'cash', by: 'p1', at }] });
  // Money out.
  const paid = { releasedBy: 'p2', releasedAt: at, attempts: 1, reference: 'NEFT-1', paidAt: at };
  put('procInvoices', { id: 'i1', number: code + '/PIN/000001', status: 'paid', vendorName: 'Sri Rice Traders', orderNumber: 'PO-1', vendorInvoiceRef: 'V-9', grossMinor: 118000, tdsMinor: 2000, payableMinor: 116000, payout: { ...paid, state: 'paid' } });
  put('worksBills', { id: 'w1', number: code + '/WBL/000001', status: 'paid', vendorName: 'Kaveri Builders', contractNumber: 'WC-1', kind: 'running', grossMinor: 1000000, retentionMinor: 50000, netMinor: 950000, payout: { ...paid, state: 'paid' } });
  put('sanitationInvoices', { id: 'sn1', number: code + '/SIN/000001', status: 'paid', vendorName: 'Clean Co', contractNumber: 'SC-1', vendorInvoiceRef: 'C-1', amountMinor: 75000, payout: { ...paid, state: 'paid' } });

  const officer = { a: w.officer.a, b: w.officer.b };
  const minute = () => h.advance(61_000);   // sign-in is throttled to 5 per login per minute
  minute();
  const sessions = {
    executiveOfficer: officer.a, executiveOfficerB: officer.b,
    administrator: await h.signIn(demoApprover, 'appointed-administrator@temple-a'),
    accountant: await h.signIn(demoLogin, 'accountant@temple-a'),
    accountantB: await h.signIn(demoLogin, 'accountant@temple-b'),
    ...(minute(), {}),
    financeApprover: await h.signIn(demoFinanceApprover, 'finance-approver@temple-a'),
    cashier: w.cashier.a,
    supervisor: await h.signIn(demoTicketingSupervisor, 'ticketing-supervisor@temple-a'),
    auditor: await h.signIn(demoGovAuditor, 'auditor@temple-a'),
    ministryFinance: await h.signIn(demoLogin, 'ministry-finance-reviewer@state'),
    ministryDistrict1: await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-1'),
    ministryDistrict2: await h.signIn(demoLogin, 'jurisdiction-reviewer@state@dist-2'),
  };
  return { ...w, today, sessions, code, records: { institution } };
}
export type ReportsWorld = Awaited<ReturnType<typeof reportsContractWorld>>;

export const reportsRoles = (s: ReportsWorld['sessions']): [string, string][] => [
  ['executive officer', s.executiveOfficer], ['executive officer of another temple', s.executiveOfficerB], ['appointed administrator', s.administrator], ['accountant', s.accountant], ['accountant of another temple', s.accountantB],
  ['finance approver', s.financeApprover], ['ticket cashier (no reports)', s.cashier], ['ticketing supervisor', s.supervisor], ['auditor', s.auditor],
  ['Ministry finance reviewer', s.ministryFinance], ['Ministry district reviewer (district 1)', s.ministryDistrict1], ['Ministry district reviewer (district 2)', s.ministryDistrict2],
];

