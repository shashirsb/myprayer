// Reports & Analytics (src/reports.ts, src/reports-pages.ts, src/reports-pdf.ts): one place for every module's transactions, the Karnataka
// collection summary (first and last ticket number, count, total per type and item), PDF and CSV downloads, and who may read what.
import test from 'node:test';
import assert from 'node:assert/strict';
import { demoLogin } from '../dev/demo.ts';
import { admissionTicketNumber } from '../src/bookings.ts';
import { reportPdf } from '../src/reports-pdf.ts';
import { pdfHas, pdfFonts } from './pdf-text.ts';
import { summarize, istStart, istEnd, reportModules } from '../src/reports.ts';
import type { ReportRow } from '../src/reports.ts';
import { bookingWorld } from './booking-world.ts';
import { fundWorld } from './fund-world.ts';

const sell = async (w: Awaited<ReturnType<typeof bookingWorld>>, quantity: number) => {
  const hold = await w.hold('a', quantity);
  const order = await w.order('a', hold.id);
  const paid = await w.capture('a', order);
  assert.equal(paid.status, 200, JSON.stringify(paid.json()));
};

test('e-ticket collection summary gives the first and last ticket number, count and total per darshan; transactions list each receipt', async () => {
  const w = await bookingWorld({ capacity: 20 });
  await sell(w, 2);
  await sell(w, 3);
  const receipts = w.receipts('a');
  assert.equal(receipts.length, 2);
  const first = admissionTicketNumber(receipts[0], 1), last = admissionTicketNumber(receipts[1], 3);
  const day = w.day(0);

  const summary = await w.h.raw(`/temple/reports?report=summary&module=eticket&type=darshan&from=${day}&to=${day}`, w.officer.a);
  assert.equal(summary.status, 200, summary.text.slice(0, 400));
  assert.match(summary.text, /Reports and analytics/);
  assert.match(summary.text, /data-summary-line="darshan:Morning Darshan:2:15000"/, 'two receipts, ₹30 × 5 tickets');
  assert.ok(summary.text.includes(`data-first="${first}"`), 'first ticket number of the period');
  assert.ok(summary.text.includes(`data-last="${last}"`), 'last ticket number of the period');
  assert.match(summary.text, /data-summary-line="seva:none"|data-summary-module="eticket:15000"/);

  const list = await w.h.raw(`/temple/reports?report=transactions&module=eticket&from=${day}&to=${day}`, w.officer.a);
  assert.equal(list.status, 200);
  for (const r of receipts) assert.ok(list.text.includes(`data-transaction="${r.number}:completed"`), r.number);
  assert.match(list.text, /data-report-totals="2:15000"/);

  const csv = await w.h.raw(`/temple/reports/report.csv?report=summary&module=eticket&from=${day}&to=${day}`, w.officer.a);
  assert.equal(csv.status, 200);
  assert.match(String(csv.headers['content-type']), /text\/csv/);
  assert.ok(csv.text.includes(first) && csv.text.includes(last));
  assert.match(csv.text, /E-tickets total,,,,,,,2,5,150\.00,0,0\.00,150\.00/);

  const pdf = await w.h.raw(`/temple/reports/report.pdf?report=transactions&module=eticket&from=${day}&to=${day}`, w.officer.a);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.headers['content-type'], 'application/pdf');
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
  assert.match(pdf.body.subarray(-7).toString(), /%%EOF/);
  assert.ok(pdfHas(pdf.body, receipts[1].number.slice(w.code('a').length + 1)), 'the PDF lists the receipt (without the registry code prefix)');

  // Each read is evidenced with counts and totals only.
  const reads = (await w.h.events()).filter(e => e.action === 'reports.summary.read' && e.outcome === 'allowed');
  assert.ok(reads.length >= 1);
  assert.equal(reads.at(-1)!.detail?.netMinor, 15000);
});

test('reports are read only by operations, finance and audit roles of the own temple; another temple sees nothing; bad periods are refused', async () => {
  const w = await bookingWorld({ capacity: 20 });
  await sell(w, 1);
  const day = w.day(0);
  assert.equal((await w.h.raw(`/temple/reports?module=eticket&from=${day}&to=${day}`, w.cashier.a)).status, 403, 'a cashier has no report access');
  const other = await w.h.raw(`/temple/reports?report=transactions&module=eticket&from=${day}&to=${day}`, w.officer.b);
  assert.equal(other.status, 200);
  assert.match(other.text, /data-report-totals="0:0"/, 'temple B sees none of temple A');
  assert.equal((await w.h.raw(`/temple/reports?from=${day}&to=2020-01-01`, w.officer.a)).status, 400, 'start after end');
  assert.equal((await w.h.raw(`/temple/reports?from=2024-01-01&to=${day}`, w.officer.a)).status, 400, 'more than a year');
  assert.equal((await w.h.raw(`/temple/reports?module=nope`, w.officer.a)).status, 400);
  assert.equal((await w.h.raw(`/temple/reports?type=nope`, w.officer.a)).status, 400);
  // A type of another module (ticked before the module changed) is left out rather than refused.
  const mixed = await w.h.raw(`/temple/reports?module=eticket&type=darshan&type=hundi&from=${day}&to=${day}`, w.officer.a);
  assert.equal(mixed.status, 200);
  // The nav shows the module to the EO and not to the cashier.
  assert.match((await w.h.raw('/temple', w.officer.a)).text, /href="\/temple\/reports"/);
  assert.doesNotMatch((await w.h.raw('/temple', w.cashier.a)).text, /href="\/temple\/reports"/);
});

test('Ministry reads the collection summary of temples in scope only, never individual transactions', async () => {
  const w = await bookingWorld({ capacity: 20 });
  await sell(w, 2);
  const day = w.day(0);
  const ministry = await w.h.signIn(demoLogin, 'ministry-finance-reviewer@state');
  const page = await w.h.raw(`/ministry/reports?temple=syn-temple-a&module=eticket&from=${day}&to=${day}&report=transactions`, ministry);
  assert.equal(page.status, 200, page.text.slice(0, 300));
  assert.match(page.text, /data-summary-line="darshan:Morning Darshan:1:6000"/, 'summary only, even when transactions are asked for');
  assert.doesNotMatch(page.text, /data-transaction=/);
  const pdf = await w.h.raw(`/ministry/reports/report.pdf?temple=syn-temple-a&module=eticket&from=${day}&to=${day}`, ministry);
  assert.equal(pdf.status, 200);
  assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await w.h.raw(`/temple/reports`, ministry)).status, 403, 'the temple screen is for temple staff');
});

test('donations: donation receipts by fund with the first and last receipt number of the period', async () => {
  const f = await fundWorld({ activate: ['a'] });
  const one = await f.donate('a', { amount: '501' });
  assert.equal(one.status, 201, one.text);
  const two = await f.donate('a', { amount: '1001' });
  assert.equal(two.status, 201, two.text);
  const r = await f.h.raw(`/temple/reports?report=summary&module=donations&from=${f.today}&to=${f.today}`, f.accountant.a);
  assert.equal(r.status, 200, r.text.slice(0, 400));
  assert.match(r.text, /data-summary-line="donation:[^:]+:2:150200"/);
  assert.ok(r.text.includes(`data-first="${one.json().receipt.number}"`));
  assert.ok(r.text.includes(`data-last="${two.json().receipt.number}"`));
  const list = await f.h.raw(`/temple/reports/report.csv?report=transactions&module=donations&from=${f.today}&to=${f.today}`, f.accountant.a);
  assert.match(list.text, /Cash/);
  assert.match(list.text, /Total,,,,,2 transactions,,,2,1502\.00,0\.00,1502\.00/);
});

test('summary groups by type and item, every chosen type appears, and numbers order numerically', () => {
  const at = '2026-12-10T05:00:00.000Z';
  const rows: ReportRow[] = [9, 10, 100].map((n, i) => ({ module: 'eticket', type: 'seva', typeLabel: 'Seva', item: 'Kumkumarchane', number: 'R/' + n, firstNumber: 'T/' + n, lastNumber: 'T/' + n,
    serialFrom: String(n), serialTo: String(n), day: '2026-12-10', at, quantity: 1, amountMinor: 10000, refundMinor: i === 2 ? 10000 : 0, netMinor: i === 2 ? 0 : 10000, mode: 'Cash', counter: '', by: '',
    status: i === 2 ? 'refunded' : 'completed', channel: 'counter', note: '' }));
  const { groups } = summarize(rows, [reportModules[0]], ['seva', 'darshan']);
  const seva = groups[0].types.find(t => t.type === 'seva')!;
  assert.equal(seva.lines[0].firstNumber, 'T/9');
  assert.equal(seva.lines[0].lastNumber, 'T/100');
  assert.equal(seva.lines[0].netMinor, 20000);
  assert.equal(seva.lines[0].cancelled, 1);
  assert.equal(groups[0].types.find(t => t.type === 'darshan')!.lines.length, 0);
  assert.equal(istStart('2026-12-01'), '2026-11-30T18:30:00.000Z');
  assert.equal(istEnd('2026-12-01'), '2026-12-01T18:29:59.999Z');
});

test('the PDF writer makes a valid multi-page document with the Kannada font embedded for Kannada text', async () => {
  const rows = Array.from({ length: 120 }, (_, i) => ({ cells: ['2026-12-' + String(1 + (i % 28)).padStart(2, '0'), 'Seva (Kannada: ಸೇವೆ) ₹', 'R/' + i, String(i * 10)] }));
  const pdf = await reportPdf({ title: 'Test (report)', lines: ['Line'], tables: [{ heading: 'Rows', columns: [{ label: 'Day', width: 100 }, { label: 'Item', width: 300 }, { label: 'No', width: 200 }, { label: 'Amt', width: 182, align: 'right' }], rows }],
    signatures: ['Prepared', 'Checked'], footer: 'Footer' });
  const s = pdf.toString('latin1');
  assert.equal(s.slice(0, 5), '%PDF-');
  const pages = Number(/\/Count (\d+)/.exec(s)![1]);
  assert.ok(pages >= 3, 'rows flow onto further pages');
  assert.ok(pdfHas(pdf, 'Page 1 of ' + pages), 'every page has its number out of the total');
  assert.ok(pdfFonts(pdf).some(f => /NotoSansKannada-Regular/.test(f)), 'the Kannada font is embedded (the banner and Kannada text)');
  assert.ok(pdfFonts(pdf).some(f => /NotoSansKannada-Bold/.test(f)));
  const xref = Number(/startxref\n(\d+)/.exec(s)![1]);
  assert.equal(s.slice(xref, xref + 4), 'xref');
  const offsets = [...s.slice(xref).matchAll(/^(\d{10}) 00000 n ?$/gm)].map(m => Number(m[1]));
  assert.ok(offsets.length > 5);
  offsets.slice(1).forEach(o => assert.match(s.slice(o, o + 20), /^\d+ 0 obj/));
});

test('all modules: accommodation, prasada, amenities, rent, festival sales and institution payments are reported with refunds and cancellations', async () => {
  const f = await fundWorld({ activate: ['a'] });
  const data = f.h.hospitalityStore.data as unknown as Record<string, Map<string, Record<string, unknown>>>;
  const inst = 'syn-temple-a', day = f.today, at = f.h.clock().toISOString(), code = f.code('a');
  const put = (kind: string, doc: Record<string, unknown>) => data[kind].set(doc.id as string, { institution: inst, ...doc });
  put('bookings', { id: 'b1', number: code + '/ACC/000001', seq: 1, roomTypeName: 'Deluxe room', rooms: 1, nights: [day], checkIn: day, checkOut: day, charge: 'paid', amountMinor: 120000,
    payment: { mode: 'upi', amountMinor: 120000 }, status: 'checked_out', bookedBy: 'p1', bookedAt: at, businessDay: day });
  put('bookings', { id: 'b2', number: code + '/ACC/000002', seq: 2, roomTypeName: 'Deluxe room', rooms: 1, nights: [day], checkIn: day, checkOut: day, charge: 'paid', amountMinor: 120000,
    payment: { mode: 'cash', amountMinor: 120000 }, status: 'cancelled', cancelled: { kind: 'cancelled', refundDueMinor: 60000 }, bookedBy: 'p1', bookedAt: at, businessDay: day });
  put('coupons', { id: 'c1', number: code + '/PRS/000001', seq: 1, kind: 'prasada', offeringName: 'Laddu', quantity: 4, charge: 'paid', amountMinor: 10000, payment: { mode: 'cash', amountMinor: 10000 },
    status: 'fulfilled', issuedBy: 'p1', issuedAt: at, businessDay: day, date: day, window: '06:00-08:00' });
  put('amenityVisits', { id: 'v1', number: code + '/AVS/000001', seq: 1, kind: 'parking', pointCode: 'PK-1', persons: 1, enteredAt: at, enteredBy: 'p1', fee: { amountMinor: 3000, feeVersion: 1, mode: 'cash' } });
  put('rentReceipts', { id: 'r1', number: code + '/RNT/000001', seq: 1, leaseId: 'l1', leaseNumber: 'L-1', demandNumber: 'D-1', period: day.slice(0, 7), amountMinor: 500000, mode: 'bank_transfer',
    receivedOn: day, recordedBy: 'p1', recordedAt: at });
  put('festivalSales', { id: 's1', number: code + '/FSL/000001', seq: 1, counterKind: 'laddu', counter: 'F1', lines: [{ name: 'Laddu', quantity: 2 }], totalMinor: 4000, mode: 'upi', by: 'p1', at, day, status: 'completed' });
  put('instProgrammes', { id: 'm1', number: 'PRG-1', hallName: 'Kalyana mantapa', title: 'Wedding', day, payments: [{ id: 'x', number: code + '/HPY/000001', kind: 'advance', amountMinor: 200000, mode: 'cash', by: 'p1', at },
    { id: 'y', number: code + '/HPY/000002', kind: 'refund', amountMinor: 50000, mode: 'cash', by: 'p1', at }] });
  const r = await f.h.raw(`/temple/reports?report=summary&module=all&from=${day}&to=${day}`, f.officer);
  assert.equal(r.status, 200, r.text.slice(0, 400));
  assert.match(r.text, /data-summary-line="room:Deluxe room:2:180000"/, 'a cancelled booking keeps what was not refunded');
  assert.match(r.text, /data-summary-line="prasada:Laddu:1:10000"/);
  assert.match(r.text, /data-summary-line="parking:PK-1:1:3000"/);
  assert.match(r.text, /data-summary-line="rent:L-1:1:500000"/);
  assert.match(r.text, /data-summary-line="festival-sale:laddu:1:4000"/);
  assert.match(r.text, /data-summary-line="hall:Kalyana mantapa:2:150000"/, 'a hall refund nets against the advance');
  assert.match(r.text, /data-summary-all="847000"/);
  const list = await f.h.raw(`/temple/reports?report=transactions&module=accommodation&type=room&from=${day}&to=${day}`, f.officer);
  assert.match(list.text, new RegExp(`data-transaction="${code}/ACC/000002:refunded"`));
  const pdf = await f.h.raw(`/temple/reports/report.pdf?report=summary&module=all&from=${day}&to=${day}`, f.officer);
  assert.equal(pdf.status, 200);
  assert.ok(pdfHas(pdf.body, 'All money in total'));
});

test('money out: supplier, works, maintenance and cleaning bills paid in the period, and scholarship payouts, never mixed with collections', async () => {
  const f = await fundWorld({ activate: ['a'] });
  const data = f.h.hospitalityStore.data as unknown as Record<string, Map<string, Record<string, unknown>>>;
  const inst = 'syn-temple-a', day = f.today, at = f.h.clock().toISOString(), code = f.code('a');
  const put = (kind: string, doc: Record<string, unknown>) => data[kind].set(doc.id as string, { institution: inst, ...doc });
  const paid = { releasedBy: 'p2', releasedAt: at, attempts: 1, reference: 'NEFT-1', paidAt: at };
  put('procInvoices', { id: 'i1', number: code + '/PIN/000001', status: 'paid', vendorName: 'Sri Rice Traders', orderNumber: 'PO-1', vendorInvoiceRef: 'V-9', grossMinor: 118000, tdsMinor: 2000, payableMinor: 116000, payout: paid });
  put('procInvoices', { id: 'i2', number: code + '/PIN/000002', status: 'approved', vendorName: 'Sri Rice Traders', orderNumber: 'PO-2', vendorInvoiceRef: 'V-10', grossMinor: 50000, tdsMinor: 0, payableMinor: 50000 });
  put('worksBills', { id: 'w1', number: code + '/WBL/000001', status: 'paid', vendorName: 'Kaveri Builders', contractNumber: 'WC-1', kind: 'running', grossMinor: 1000000, retentionMinor: 50000, netMinor: 950000, payout: paid });
  put('maintBills', { id: 'm1', number: code + '/MBL/000001', status: 'paid', vendor: 'Fixit', workOrderNumber: 'WO-1', assetNumber: 'A-1', vendorInvoiceRef: 'F-1', netMinor: 10000, taxMinor: 1800, tdsMinor: 200, payableMinor: 11600, payout: paid });
  put('sanitationInvoices', { id: 's1', number: code + '/SIN/000001', status: 'paid', vendorName: 'Clean Co', contractNumber: 'SC-1', vendorInvoiceRef: 'C-1', amountMinor: 75000, payout: { ...paid, state: 'paid' } });
  put('instApplications', { id: 'a1', number: 'APP-1', schemeCode: 'VIDYA', disbursements: [{ id: 'd', number: code + '/SPY/000001', amountMinor: 20000, mode: 'bank_transfer', payee: 'x', reference: 'r', by: 'p2', at, simulated: true }] });
  const r = await f.h.raw(`/temple/reports?report=summary&module=all-out&from=${day}&to=${day}`, f.officer);
  assert.equal(r.status, 200, r.text.slice(0, 400));
  assert.match(r.text, /Payments summary/);
  assert.match(r.text, /data-summary-line="supplier-invoice:Sri Rice Traders:1:116000"/, 'only the paid invoice');
  assert.match(r.text, /data-summary-line="works-bill:Kaveri Builders:1:950000"/, 'retention kept back');
  assert.match(r.text, /data-summary-line="maintenance-bill:Fixit:1:11600"/);
  assert.match(r.text, /data-summary-line="cleaning-invoice:Clean Co:1:75000"/);
  assert.match(r.text, /data-summary-line="scholarship:VIDYA:1:20000"/);
  assert.match(r.text, /data-summary-all="1172600"/);
  assert.doesNotMatch(r.text, /data-summary-module="donations/, 'collections are not in a money-out report');
  const incoming = await f.h.raw(`/temple/reports?report=summary&module=all&from=${day}&to=${day}`, f.officer);
  assert.doesNotMatch(incoming.text, /data-summary-module="procurement-paid/, 'payments are not in a money-in report');
  const csv = await f.h.raw(`/temple/reports/report.csv?report=transactions&module=works-paid&from=${day}&to=${day}`, f.officer);
  assert.match(csv.text, /Bill amount \(INR\),Deductions \(INR\),Paid \(INR\)/);
  const pdf = await f.h.raw(`/temple/reports/report.pdf?report=summary&module=all-out&from=${day}&to=${day}`, f.officer);
  assert.ok(pdfHas(pdf.body, 'All money out total'));
});
