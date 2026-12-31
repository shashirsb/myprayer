// Reports & Analytics: every money transaction of every module of a temple in one place, for a start and end date (IST days).
//
// Two reports (Shashi, 2026-12-15):
//   1. Transactions: choose a module, then one or more of its transaction types; every individual transaction is listed (receipt or ticket
//      number, date and time, item, quantity, amount, payment mode, counter, recorded by, status).
//   2. Collection summary: choose a module (or all modules); one line per transaction type and item with the first and last ticket or receipt
//      number of the period, the number of receipts and tickets, gross collection, cancelled or refunded amount and net collection, with a
//      subtotal per transaction type and a module total. This is the Karnataka temple register format ("Seva X, tickets 101 to 480,
//      380 tickets, total ₹38,000").
//
// The module only reads: it never writes a business record, needs no Ministry activation and is never gated by a module's state (a closed or
// suspended module still reports its past transactions). Each read is evidenced (counts and totals only). Temple staff with an operations,
// finance or approval power read their own temple. Ministry officers see the collection summary of temples in their scope only, never
// individual transactions (the same aggregate-only rule as every other Ministry oversight view).
import { hospitalityCore } from './hospitality-core.ts';
import type { HospitalityOptions } from './hospitality-core.ts';
import type { FundAccess, Operation } from './fund-core.ts';
import type { HospitalityStore } from './hospitality-store.ts';
import type { FundStore } from './funds-store.ts';
import { effectiveTotal } from './funds-store.ts';
import { denominations } from './fund-policy.ts';
import type { BookingStore, Receipt } from './bookings.ts';
import { admissionTicketNumber } from './bookings.ts';
import type { LedgerEntry } from './settlement.ts';
import { istDay } from './settlement.ts';
import { amenityKindLabels } from './amenities-policy.ts';
import { assignmentWorkspace, grantedPermissions, roleDecision } from './roles.ts';
import type { TempleRecord } from './registry.ts';
import { buildFundReport } from './fund-reports.ts';
import { buildStayReport, buildDashTemple } from './stay-reports.ts';
import { buildFoodReport, buildFoodDash } from './food-reports.ts';
import type { FoodDash, FoodReport, FoodReportData, FoodReportKind } from './food-reports.ts';
import { buildStoresReport, buildStoresDash } from './stores-reports.ts';
import type { StoresDash, StoresReport, StoresReportData, StoresReportKind } from './stores-reports.ts';
import { buildRitualReport, buildRitualDash } from './ritual-reports.ts';
import type { RitualDash, RitualOrderLine, RitualReport, RitualReportData, RitualReportKind } from './ritual-reports.ts';
import type { RitualBookingLink } from './rituals.ts';
import type { DashTemple, StayReport, StayReportData, StayReportKind } from './stay-reports.ts';
import type { FundReport, FundReportData, FundReportKind } from './fund-reports.ts';

// Temple-side read powers: EO and administrator (operations), accountant (reconcile), finance approver (approval, read rule). Audit powers are
// case-bound in the role policy, so auditors read through their audit case, not here.
export const reportReadPermissions = ['temple.operations.read', 'finance.reconcile', 'adjustment.approve'];
const ministryReadPermissions = ['oversight.state.read', 'oversight.jurisdiction.read', 'finance.oversight.read'];
// One report reads at most this many records per source; beyond it the report says it is incomplete and asks for a shorter period.
export const sourceLimit = 50_000;
export const maxDays = 366;

export type ReportStatus = 'completed' | 'cancelled' | 'refunded' | 'voided' | 'pending';
// One transaction, the same shape for every module. Amounts in paise. `serialFrom`/`serialTo` are the numeric ticket serials (decimal strings)
// used to find the first and last ticket of a period; `firstNumber`/`lastNumber` are the printed numbers.
export type ReportRow = {
  module: string; type: string; typeLabel: string; item: string;
  number: string; firstNumber: string; lastNumber: string; serialFrom: string; serialTo: string;
  day: string; at: string; quantity: number; amountMinor: number; refundMinor: number; netMinor: number;
  mode: string; counter: string; by: string; status: ReportStatus; channel: string; note: string;
  // Shown in the transaction drawer only: the fund it went to, who paid (never a donor's name), and the source record's own page when it has one.
  fund?: string; party?: string; recordHref?: string; reference?: string; photoHref?: string; counted?: { label: string; paise: number; pieces: number }[]; place?: string; openedDay?: string;
};
export type TransactionType = { id: string; label: string };
// 'in': money collected (receipts, tickets, fees). 'out': money paid (supplier, contractor and works bills, scholarship payouts). A report never
// mixes the two: 'All money in' and 'All money out' are separate choices.
export type Direction = 'in' | 'out';
export type ReportModule = { id: string; label: string; types: TransactionType[]; numbering: string; direction?: Direction };

const amenityTypes: TransactionType[] = amenityKindLabels.map(([id, label]) => ({ id, label }));
export const reportModules: ReportModule[] = [
  { id: 'eticket', label: 'E-tickets', numbering: 'Ticket number', types: [{ id: 'seva', label: 'Seva' }, { id: 'darshan', label: 'Darshan' }] },
  { id: 'donations', label: 'Donations and hundi', numbering: 'Receipt number', types: [{ id: 'donation', label: 'Donation receipts' }, { id: 'hundi', label: 'Hundi collection' }] },
  { id: 'accommodation', label: 'Accommodation', numbering: 'Booking number', types: [{ id: 'room', label: 'Room bookings' }, { id: 'caution', label: 'Caution deposits' }] },
  { id: 'prasada', label: 'Prasada and meals', numbering: 'Coupon number', types: [{ id: 'prasada', label: 'Prasada coupons' }, { id: 'meal', label: 'Meal coupons' }] },
  { id: 'amenities', label: 'Pilgrim amenities', numbering: 'Token or booking number', types: amenityTypes },
  { id: 'estate', label: 'Property and leases', numbering: 'Rent receipt number', types: [{ id: 'rent', label: 'Rent receipts' }] },
  { id: 'festivals', label: 'Festival control', numbering: 'Sale number', types: [{ id: 'festival-sale', label: 'Festival counter sales' }] },
  { id: 'institutions', label: 'Temple institutions', numbering: 'Payment number', types: [{ id: 'hall', label: 'Hall (mantapa) payments' }, { id: 'goshala', label: 'Goshala sponsorships' }] },
  { id: 'deity-visits', label: 'Deity home visits', numbering: 'Visit number', types: [{ id: 'deity-visit', label: 'Deity home visit fees' }] },
  // Money out: bills and payouts on the day they were paid.
  { id: 'procurement-paid', label: 'Procurement: supplier payments', numbering: 'Invoice number', direction: 'out', types: [{ id: 'supplier-invoice', label: 'Supplier invoices paid' }] },
  { id: 'works-paid', label: 'Works and maintenance: contractor payments', numbering: 'Bill number', direction: 'out',
    types: [{ id: 'works-bill', label: 'Works bills paid' }, { id: 'maintenance-bill', label: 'Maintenance bills paid' }] },
  { id: 'sanitation-paid', label: 'Cleanliness: contractor payments', numbering: 'Invoice number', direction: 'out', types: [{ id: 'cleaning-invoice', label: 'Cleaning invoices paid' }] },
  { id: 'scholarships-paid', label: 'Temple institutions: scholarship payouts', numbering: 'Payout number', direction: 'out', types: [{ id: 'scholarship', label: 'Scholarship payouts' }] },
  { id: 'refunds-paid', label: 'E-tickets: refunds paid back to devotees', numbering: 'Receipt number', direction: 'out', types: [{ id: 'ticket-refund', label: 'E-ticket refunds paid' }] },
];
export const directionOf = (m: ReportModule): Direction => m.direction ?? 'in';
export const allModules = 'all';
export const allOut = 'all-out';
export const moduleById = (id: string) => reportModules.find(m => m.id === id);

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (v: unknown): v is string => typeof v === 'string' && dayPattern.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
// IST day bounds as UTC ISO strings (IST is UTC+05:30 all year).
export const istStart = (day: string) => new Date(Date.parse(day + 'T00:00:00+05:30')).toISOString();
export const istEnd = (day: string) => new Date(Date.parse(day + 'T23:59:59.999+05:30')).toISOString();
const dayOfIso = (iso: string) => istDay(new Date(iso));
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const firstOfMonth = (day: string) => day.slice(0, 8) + '01';

export type ReportQuery = { module?: string | null; types?: string[]; from?: string | null; to?: string | null; temple?: string | null };
type Parsed = { module: string; modules: ReportModule[]; types: string[]; from: string; to: string };
export const directionOfQuery = (module: string): Direction => module === allOut || moduleById(module)?.direction === 'out' ? 'out' : 'in';

// Builds one row with defaults. The net is gross less refunds; a cancelled or voided transaction that never collected money nets zero.
function row(r: Partial<ReportRow> & Pick<ReportRow, 'module' | 'type' | 'typeLabel' | 'item' | 'number' | 'at' | 'amountMinor'>): ReportRow {
  const refund = r.refundMinor ?? 0;
  const serial = (r.number.match(/(\d+)$/)?.[1] ?? '0').replace(/^0+(?=\d)/, '');
  return { firstNumber: r.number, lastNumber: r.number, serialFrom: serial, serialTo: serial, day: dayOfIso(r.at), quantity: 1, mode: '', counter: '', by: '', status: 'completed',
    channel: '', note: '', ...r, refundMinor: refund, netMinor: r.netMinor ?? (r.status === 'voided' || r.status === 'cancelled' ? 0 : r.amountMinor - refund) };
}
const cmpSerial = (a: string, b: string) => a.length === b.length ? a.localeCompare(b) : a.length - b.length;
const modeLabel = (m?: string) => !m ? '' : m === 'upi' || m === 'upi-sim' ? 'UPI' : m.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());

export type ReportDeps = {
  funds?: FundStore;
  bookings?: Partial<Pick<BookingStore, 'receipts' | 'receiptsBetween'>>;
  // Phase 8: the link to the booking slots of rituals (orders and refunds of each occurrence).
  ritualBookings?: RitualBookingLink;
  ticketLedger?: (institution: string, fromDay: string, toDay: string) => Promise<LedgerEntry[]>;
  // Counter names (Counter 1) for the counter column; people are named from the temple's roster.
  devices?: { counter(institution: string, id: string): Promise<{ id: string; name: string } | null> };
};

export function makeReports(store: HospitalityStore, access: FundAccess, options: HospitalityOptions & ReportDeps) {
  const core = hospitalityCore(store, access, options);
  const { operation, refuse } = core;

  function parse(op: Operation, q: ReportQuery, place?: { id: string; jurisdiction?: string }): Parsed | Promise<never> {
    const today = istDay(op.at);
    const from = q.from ? q.from : firstOfMonth(today), to = q.to ? q.to : today;
    if (!realDay(from) || !realDay(to)) return refuse(op, 'invalid_date', 400, place);
    if (from > to) return refuse(op, 'start_after_end', 400, place);
    if (daysBetween(from, to) >= maxDays) return refuse(op, 'period_too_long', 400, place, undefined, { maxDays });
    const module = q.module || allModules;
    const modules = module === allModules ? reportModules.filter(m => directionOf(m) === 'in') : module === allOut ? reportModules.filter(m => directionOf(m) === 'out')
      : reportModules.filter(m => m.id === module);
    if (!modules.length) return refuse(op, 'unknown_module', 400, place);
    // A type of another module (a box ticked before the module changed) is left out; a type no module has is refused.
    const everyType = new Set(reportModules.flatMap(m => m.types.map(t => t.id)));
    const known = new Set(modules.flatMap(m => m.types.map(t => t.id)));
    const asked = [...new Set((q.types ?? []).filter(t => t))];
    if (asked.some(t => !everyType.has(t))) return refuse(op, 'unknown_transaction_type', 400, place);
    const wanted = asked.filter(t => known.has(t));
    return { module, modules, types: wanted.length ? wanted : [...known], from, to };
  }

  // ---- Sources: each module's transactions of one temple between two IST days, as report rows. ----
  async function eticket(institution: string, p: Parsed): Promise<{ rows: ReportRow[]; truncated: boolean }> {
    const b = options.bookings;
    if (!b?.receiptsBetween && !b?.receipts) return { rows: [], truncated: false };
    const all = b.receiptsBetween
      ? await b.receiptsBetween(institution, istStart(p.from), istEnd(p.to), sourceLimit)
      : (await b.receipts!(institution)).filter(r => r.issuedAt >= istStart(p.from) && r.issuedAt <= istEnd(p.to));
    const ledger = options.ticketLedger ? await options.ticketLedger(institution, p.from, p.to).catch(() => []) : [];
    const tender = new Map(ledger.filter(l => l.kind === 'collection' && l.receiptNumber).map(l => [l.receiptNumber!, l]));
    const rows = all.filter(r => p.types.includes(r.kind)).map((r: Receipt) => {
      const first = admissionTicketNumber(r, 1), last = admissionTicketNumber(r, Math.max(1, r.quantity));
      const from = r.ticketRange ? BigInt(r.ticketRange.first).toString() : String(r.seq), to = r.ticketRange ? (BigInt(r.ticketRange.first) + BigInt(Math.max(1, r.quantity) - 1)).toString() : String(r.seq);
      const l = tender.get(r.number);
      const free = (r.free ?? []).reduce((n, f) => n + f.count, 0);
      return row({ module: 'eticket', type: r.kind, typeLabel: r.kind === 'seva' ? 'Seva' : 'Darshan', item: r.offeringName, number: r.number, firstNumber: first, lastNumber: last,
        serialFrom: from, serialTo: to, at: r.issuedAt, quantity: r.quantity, amountMinor: r.totalMinor, refundMinor: r.status === 'refunded' ? r.totalMinor : 0,
        status: r.status === 'refunded' ? 'refunded' : 'completed', mode: r.channel === 'online' ? 'Online' : modeLabel(l?.tender), counter: l?.counter && l.counter !== 'unassigned' ? l.counter : '',
        by: l?.cashier ?? '', channel: r.channel ?? 'counter', note: [r.slot?.date ? 'Slot ' + r.slot.date + ' ' + (r.slot.start ?? '') : '', free ? free + ' free' : ''].filter(Boolean).join(' · ') });
    });
    return { rows, truncated: all.length >= sourceLimit };
  }

  async function donations(institution: string, p: Parsed) {
    const rows: ReportRow[] = [];
    let truncated = false;
    if (!options.funds) return { rows, truncated };
    if (p.types.includes('donation')) {
      const list = await options.funds.find('donations', { institution, businessDay: { $gte: p.from, $lte: p.to } }, sourceLimit);
      truncated ||= list.length >= sourceLimit;
      for (const d of list) rows.push(row({ module: 'donations', type: 'donation', typeLabel: d.status === 'voided' ? 'Donation receipts: voided (not counted in money)' : d.returnedMinor ? (d.returnedMinor >= d.amountMinor ? 'Donation receipts: payment reversed (not realised)' : 'Donation receipts: part of the payment returned') : d.replaces ? 'Donation receipts: reissued after a correction' : 'Donation receipts', item: d.fund.name, number: d.number, at: d.issuedAt, day: d.businessDay, amountMinor: d.amountMinor,
        refundMinor: d.status === 'voided' ? 0 : d.returnedMinor ?? 0, status: d.status === 'voided' ? 'voided' : d.returnedMinor && d.returnedMinor >= d.amountMinor ? 'refunded' : 'completed', mode: modeLabel(d.mode), counter: d.counter, by: d.cashier, channel: d.paymentSource === 'gateway' ? 'online' : 'counter',
        fund: d.fund.name, party: d.donorKind === 'anonymous' ? 'Anonymous donor' : d.donorDisplay, reference: d.paymentReference, photoHref: d.image ? '/temple/donations/receipts/' + encodeURIComponent(d.id) + '/image?v=' + d.image.version : undefined, recordHref: '/temple/donations/receipts/' + encodeURIComponent(d.id),
        note: [d.donorKind === 'anonymous' ? 'Anonymous' : '', d.voided ? 'Voided: ' + d.voided.reason : '', ...(d.returns ?? []).map(x => 'Returned ₹' + (x.amountMinor / 100).toFixed(2) + ' on ' + x.effectiveOn + ' (' + x.type.replace('_', ' ') + ', ref ' + x.reference + ')'), d.replaces ? 'Replaces ' + d.replaces.number : ''].filter(Boolean).join(' · ') }));
    }
    if (p.types.includes('hundi')) {
      const list = await options.funds.find('openings', { institution, openedAt: { $gte: istStart(p.from), $lte: istEnd(p.to) } }, sourceLimit);
      truncated ||= list.length >= sourceLimit;
      for (const o of list.filter(o => o.count)) rows.push(row({ module: 'donations', type: 'hundi', typeLabel: 'Hundi collection', item: 'Box ' + o.boxCode, number: o.number, at: o.openedAt,
        amountMinor: effectiveTotal(o), place: o.boxCode, openedDay: dayOfIso(o.openedAt), reference: o.acknowledgementNumber ?? o.remittance?.reference,
        counted: denominations.map(dn => ({ label: dn.label, paise: dn.paise, pieces: (o.adjustments?.length ? o.adjustments[o.adjustments.length - 1].lines : o.count!.lines)[dn.key] ?? 0 })),
        photoHref: o.image ? '/temple/hundi/openings/' + encodeURIComponent(o.id) + '/image?v=' + o.image.version : undefined, status: o.status === 'counting' || o.status === 'awaiting_witness' ? 'pending' : 'completed', mode: 'Cash', by: o.count?.countedBy ?? o.preparedBy,
        note: [o.status === 'remitted' && o.remittance ? 'Remitted ' + o.remittance.reference : o.status.replace('_', ' '), o.sealIntact ? '' : 'Seal not intact', o.adjustments?.length ? 'Adjusted after count' : ''].filter(Boolean).join(' · ') }));
    }
    return { rows, truncated };
  }

  async function accommodation(institution: string, p: Parsed) {
    const rows: ReportRow[] = [];
    let truncated = false;
    if (p.types.includes('room')) {
      const list = await store.find('bookings', { institution, businessDay: { $gte: p.from, $lte: p.to } }, sourceLimit);
      truncated ||= list.length >= sourceLimit;
      for (const b of list.filter(b => b.status !== 'expired' && b.status !== 'awaiting_payment' && !(b.payment?.mode === 'online' && !b.payment.capturedAt))) rows.push(row({ module: 'accommodation', type: 'room', typeLabel: 'Room bookings', item: b.roomTypeName,
        number: b.number, at: b.bookedAt, day: b.businessDay, quantity: b.rooms * Math.max(1, b.nights.length), amountMinor: b.charge === 'paid' ? b.payment?.amountMinor ?? b.amountMinor : 0,
        refundMinor: b.cancelled?.refundDueMinor ?? 0, status: b.status === 'cancelled' ? (b.cancelled?.refundDueMinor ? 'refunded' : 'cancelled') : 'completed',
        netMinor: b.status === 'cancelled' ? (b.charge === 'paid' ? (b.payment?.amountMinor ?? b.amountMinor) - (b.cancelled?.refundDueMinor ?? 0) : 0) : undefined,
        mode: b.charge === 'free' ? 'Free' : modeLabel(b.payment?.mode), counter: b.counter ?? '', by: b.bookedBy,
        note: `${b.rooms} room(s) × ${b.nights.length} night(s), ${b.checkIn} to ${b.checkOut}${b.cancelled ? ' · ' + b.cancelled.kind.replace('_', '-') : ''}` }));
    }
    if (p.types.includes('caution')) {
      const list = await store.find('roomDeposits', { institution, collectedAt: { $gte: istStart(p.from), $lte: istEnd(p.to) } }, sourceLimit);
      truncated ||= list.length >= sourceLimit;
      for (const d of list) rows.push(row({ module: 'accommodation', type: 'caution', typeLabel: 'Caution deposits', item: 'Caution deposit', number: d.bookingNumber, at: d.collectedAt, amountMinor: d.amountMinor,
        refundMinor: d.refundMinor ?? 0, status: d.status === 'refunded' ? 'refunded' : 'completed', mode: modeLabel(d.mode), by: d.collectedBy,
        note: d.status === 'settled' ? `Settled: ${((d.retainedMinor ?? 0) / 100).toFixed(2)} kept` : d.status.replace('_', ' ') }));
    }
    return { rows, truncated };
  }

  async function prasada(institution: string, p: Parsed) {
    const list = await store.find('coupons', { institution, businessDay: { $gte: p.from, $lte: p.to } }, sourceLimit);
    const rows = list.filter(c => p.types.includes(c.kind) && c.status !== 'expired' && c.status !== 'awaiting_payment').map(c => row({ module: 'prasada', type: c.kind,
      typeLabel: c.kind === 'meal' ? 'Meal coupons' : 'Prasada coupons', item: c.offeringName, number: c.number, at: c.issuedAt, day: c.businessDay, quantity: c.quantity,
      amountMinor: c.charge === 'paid' ? c.payment?.amountMinor ?? c.amountMinor : 0, refundMinor: c.cancelled?.refundDueMinor ?? 0,
      status: c.status === 'cancelled' ? (c.cancelled?.refundDueMinor ? 'refunded' : 'cancelled') : 'completed',
      netMinor: c.status === 'cancelled' ? (c.charge === 'paid' ? (c.payment?.amountMinor ?? c.amountMinor) - (c.cancelled?.refundDueMinor ?? 0) : 0) : undefined,
      mode: c.charge === 'free' ? 'Free' : modeLabel(c.payment?.mode), counter: c.counter ?? '', by: c.issuedBy, note: `${c.date} ${c.window}` }));
    return { rows, truncated: list.length >= sourceLimit };
  }

  async function amenities(institution: string, p: Parsed) {
    const rows: ReportRow[] = [];
    let truncated = false;
    const label = new Map(amenityKindLabels);
    const span = { $gte: istStart(p.from), $lte: istEnd(p.to) };
    const kinds = new Set(p.types);
    if (['footwear', 'baggage', 'phone'].some(k => kinds.has(k))) {
      const list = await store.find('amenityDeposits', { institution, depositedAt: span }, sourceLimit);
      truncated ||= list.length >= sourceLimit;
      for (const d of list.filter(d => kinds.has(d.kind))) rows.push(row({ module: 'amenities', type: d.kind, typeLabel: label.get(d.kind) ?? d.kind, item: d.pointCode, number: d.number,
        at: d.depositedAt, quantity: d.items, amountMinor: d.fee?.amountMinor ?? 0, mode: d.fee ? modeLabel(d.fee.mode) || 'Cash' : 'Free', by: d.depositedBy, note: 'Token ' + d.token + ' · ' + d.status }));
    }
    if (['bathing', 'rest', 'parking'].some(k => kinds.has(k))) {
      const list = await store.find('amenityVisits', { institution, enteredAt: span }, sourceLimit);
      truncated ||= list.length >= sourceLimit;
      for (const v of list.filter(v => kinds.has(v.kind))) rows.push(row({ module: 'amenities', type: v.kind, typeLabel: label.get(v.kind) ?? v.kind, item: v.pointCode, number: v.number,
        at: v.enteredAt, quantity: v.persons, amountMinor: v.fee?.amountMinor ?? 0, mode: v.fee ? modeLabel(v.fee.mode) || 'Cash' : 'Free', by: v.enteredBy, note: v.overstay ? 'Overstay' : '' }));
    }
    if (kinds.has('tonsure')) {
      const list = await store.find('amenityAppointments', { institution, bookedAt: span }, sourceLimit);
      truncated ||= list.length >= sourceLimit;
      for (const a of list) rows.push(row({ module: 'amenities', type: 'tonsure', typeLabel: label.get('tonsure')!, item: a.pointCode, number: a.number, at: a.bookedAt, quantity: a.persons,
        amountMinor: a.fee?.amountMinor ?? 0, status: a.status === 'cancelled' ? 'cancelled' : a.status === 'booked' || a.status === 'checked-in' ? 'pending' : 'completed',
        mode: a.fee ? modeLabel(a.fee.mode) || 'Cash' : 'Free', by: a.bookedBy, note: (a.walkIn ? 'Walk-in · ' : '') + a.day + ' ' + a.start + ' · ' + a.status }));
    }
    if (kinds.has('vehicle')) {
      const list = await store.find('amenityServiceBookings', { institution, bookedAt: span }, sourceLimit);
      truncated ||= list.length >= sourceLimit;
      for (const s of list) {
        const refund = s.refund?.status === 'paid' ? s.refund.amountMinor : 0;
        rows.push(row({ module: 'amenities', type: 'vehicle', typeLabel: label.get('vehicle')!, item: s.serviceName, number: s.number, at: s.bookedAt, amountMinor: s.fee?.amountMinor ?? 0,
          refundMinor: refund, status: refund ? 'refunded' : s.status === 'cancelled' ? 'cancelled' : s.status === 'booked' ? 'pending' : 'completed',
          netMinor: s.status === 'cancelled' ? (s.fee?.amountMinor ?? 0) - refund : undefined,
          mode: s.fee ? modeLabel(s.fee.mode) || 'Cash' : s.payAtCounter ? 'Pay at counter' : 'Free', by: s.bookedBy, note: s.vehicleClass + ' · ' + s.day }));
      }
    }
    return { rows, truncated };
  }

  async function estate(institution: string, p: Parsed) {
    const list = await store.find('rentReceipts', { institution, receivedOn: { $gte: p.from, $lte: p.to } }, sourceLimit);
    const leases = new Map((await store.find('leases', { institution }, 5000)).map(l => [l.id, l]));
    const rows = list.map(r => row({ module: 'estate', type: 'rent', typeLabel: 'Rent receipts', item: leases.get(r.leaseId)?.number ?? r.leaseNumber, number: r.number,
      at: r.recordedAt, day: r.receivedOn, amountMinor: r.amountMinor, mode: modeLabel(r.mode), by: r.recordedBy, party: 'Lease ' + r.leaseNumber, recordHref: '/temple/estate/receipts/' + encodeURIComponent(r.id), note: `Lease ${r.leaseNumber} · period ${r.period} · demand ${r.demandNumber}` }));
    return { rows, truncated: list.length >= sourceLimit };
  }

  async function festivals(institution: string, p: Parsed) {
    const list = await store.find('festivalSales', { institution, day: { $gte: p.from, $lte: p.to } }, sourceLimit);
    const rows = list.map(s => row({ module: 'festivals', type: 'festival-sale', typeLabel: 'Festival counter sales', item: s.counterKind, number: s.number, at: s.at, day: s.day,
      quantity: s.lines.reduce((n, l) => n + l.quantity, 0), amountMinor: s.totalMinor, status: s.status === 'voided' ? 'voided' : 'completed', mode: modeLabel(s.mode), counter: s.counter, by: s.by,
      note: s.lines.map(l => `${l.name} × ${l.quantity}`).join(', ') + (s.status === 'void-requested' ? ' · void requested' : '') }));
    return { rows, truncated: list.length >= sourceLimit };
  }

  async function institutions(institution: string, p: Parsed) {
    const rows: ReportRow[] = [];
    let truncated = false;
    if (p.types.includes('hall')) {
      const list = await store.find('instProgrammes', { institution }, sourceLimit);
      truncated ||= list.length >= sourceLimit;
      for (const prog of list) for (const pay of prog.payments) {
        if (pay.at < istStart(p.from) || pay.at > istEnd(p.to)) continue;
        const refund = pay.kind === 'refund';
        rows.push(row({ module: 'institutions', type: 'hall', typeLabel: 'Hall (mantapa) payments', item: prog.hallName, number: pay.number, at: pay.at,
          amountMinor: refund ? 0 : pay.amountMinor, refundMinor: refund ? pay.amountMinor : 0, netMinor: refund ? -pay.amountMinor : pay.amountMinor, status: refund ? 'refunded' : 'completed',
          mode: modeLabel(pay.mode), by: pay.by, note: `${pay.kind} · ${prog.number} ${prog.title} on ${prog.day}` }));
      }
    }
    if (p.types.includes('goshala')) {
      const list = await store.find('instSponsorships', { institution, recordedAt: { $gte: istStart(p.from), $lte: istEnd(p.to) } }, sourceLimit);
      truncated ||= list.length >= sourceLimit;
      for (const s of list) rows.push(row({ module: 'institutions', type: 'goshala', typeLabel: 'Goshala sponsorships', item: s.animalTag ? 'Animal ' + s.animalTag : 'General', number: s.number,
        at: s.recordedAt, quantity: s.months, amountMinor: s.amountMinor, mode: modeLabel(s.mode), by: s.recordedBy, note: `${s.months} month(s), ${s.from} to ${s.to}` }));
    }
    return { rows, truncated };
  }

  // Deity home visits: the fee is money in on the day it was paid; an approved refund on a cancelled visit nets against it.
  async function deityVisits(institution: string, p: Parsed) {
    const list = await store.find('deityHomeVisits', { institution }, sourceLimit);
    const rows = list.filter(v => v.payment && v.payment.at >= istStart(p.from) && v.payment.at <= istEnd(p.to)).map(v => {
      const refund = v.cancel?.refund?.status === 'approved' ? v.cancel.refund.amountMinor : 0;
      return row({ module: 'deity-visits', type: 'deity-visit', typeLabel: 'Deity home visit fees', item: v.deityName, number: v.number, at: v.payment!.at, quantity: v.days.length, amountMinor: v.amountMinor,
        refundMinor: refund, status: refund ? 'refunded' : v.status === 'cancelled' ? 'cancelled' : 'completed', netMinor: v.status === 'cancelled' ? v.amountMinor - refund : undefined,
        mode: modeLabel(v.payment!.mode), by: v.payment!.by, note: `${v.from} to ${v.to} · ${v.status}${v.cancel?.refund?.status === 'pending' ? ' · refund waiting for approval' : ''}` });
    });
    return { rows, truncated: list.length >= sourceLimit };
  }

  // ---- Money out: amount = the bill, refund column = deductions kept back (TDS, retention), net = what was paid. Dated by the payment. ----
  const paidIn = (p: Parsed, at?: string) => !!at && at >= istStart(p.from) && at <= istEnd(p.to);
  async function procurementPaid(institution: string, p: Parsed) {
    const list = await store.find('procInvoices', { institution, status: 'paid' }, sourceLimit);
    const rows = list.filter(i => paidIn(p, i.payout?.paidAt)).map(i => row({ module: 'procurement-paid', type: 'supplier-invoice', typeLabel: 'Supplier invoices paid', item: i.vendorName,
      number: i.number, at: i.payout!.paidAt!, amountMinor: i.grossMinor, refundMinor: i.tdsMinor, netMinor: i.payableMinor, mode: 'Bank transfer', by: i.payout!.releasedBy,
      note: `Order ${i.orderNumber} · vendor invoice ${i.vendorInvoiceRef}${i.payout?.reference ? ' · payment ' + i.payout.reference : ''}` }));
    return { rows, truncated: list.length >= sourceLimit };
  }
  async function worksPaid(institution: string, p: Parsed) {
    const rows: ReportRow[] = [];
    let truncated = false;
    if (p.types.includes('works-bill')) {
      const list = await store.find('worksBills', { institution, status: 'paid' }, sourceLimit);
      truncated ||= list.length >= sourceLimit;
      for (const b of list.filter(b => paidIn(p, b.payout?.paidAt))) {
        const net = b.tax?.payableMinor ?? b.netMinor;
        rows.push(row({ module: 'works-paid', type: 'works-bill', typeLabel: 'Works bills paid', item: b.vendorName, number: b.number, at: b.payout!.paidAt!, amountMinor: b.grossMinor + (b.tax?.gstMinor ?? 0),
          refundMinor: b.grossMinor + (b.tax?.gstMinor ?? 0) - net, netMinor: net, mode: 'Bank transfer', by: b.payout!.releasedBy,
          note: `Contract ${b.contractNumber} · ${b.kind} bill${b.retentionMinor ? ' · retention kept' : ''}${b.payout?.reference ? ' · payment ' + b.payout.reference : ''}` }));
      }
    }
    if (p.types.includes('maintenance-bill')) {
      const list = await store.find('maintBills', { institution, status: 'paid' }, sourceLimit);
      truncated ||= list.length >= sourceLimit;
      for (const b of list.filter(b => paidIn(p, b.payout?.paidAt))) rows.push(row({ module: 'works-paid', type: 'maintenance-bill', typeLabel: 'Maintenance bills paid', item: b.vendor, number: b.number,
        at: b.payout!.paidAt!, amountMinor: b.netMinor + b.taxMinor, refundMinor: b.tdsMinor, netMinor: b.payableMinor, mode: 'Bank transfer', by: b.payout!.releasedBy,
        note: `Work order ${b.workOrderNumber} · asset ${b.assetNumber} · invoice ${b.vendorInvoiceRef}` }));
    }
    return { rows, truncated };
  }
  async function sanitationPaid(institution: string, p: Parsed) {
    const list = await store.find('sanitationInvoices', { institution, status: 'paid' }, sourceLimit);
    const rows = list.filter(i => paidIn(p, i.payout?.paidAt)).map(i => row({ module: 'sanitation-paid', type: 'cleaning-invoice', typeLabel: 'Cleaning invoices paid', item: i.vendorName,
      number: i.number, at: i.payout!.paidAt!, amountMinor: i.amountMinor, netMinor: i.amountMinor, mode: 'Bank transfer', by: i.payout!.releasedBy,
      note: `Contract ${i.contractNumber} · invoice ${i.vendorInvoiceRef}${i.payout?.reference ? ' · payment ' + i.payout.reference : ''}` }));
    return { rows, truncated: list.length >= sourceLimit };
  }
  async function scholarshipsPaid(institution: string, p: Parsed) {
    const list = await store.find('instApplications', { institution }, sourceLimit);
    const rows = list.flatMap(a => a.disbursements.filter(d => paidIn(p, d.at)).map(d => row({ module: 'scholarships-paid', type: 'scholarship', typeLabel: 'Scholarship payouts',
      item: a.schemeCode, number: d.number, at: d.at, amountMinor: d.amountMinor, netMinor: d.amountMinor, mode: modeLabel(d.mode), by: d.by, note: `Application ${a.number}` })));
    return { rows, truncated: list.length >= sourceLimit };
  }

  // E-ticket refunds are money out on the day they were paid back (the collection reports already take them off the original sale).
  async function ticketRefundsPaid(institution: string, p: Parsed) {
    const ledger = options.ticketLedger ? await options.ticketLedger(institution, p.from, p.to).catch(() => []) : [];
    const rows = ledger.filter(l => l.kind === 'refund' && paidIn(p, l.at)).map(l => row({ module: 'refunds-paid', type: 'ticket-refund', typeLabel: 'E-ticket refunds paid', item: l.service || 'E-ticket',
      number: l.receiptNumber ?? l.refundId ?? l.id, at: l.at, amountMinor: l.amountMinor, netMinor: l.amountMinor, mode: 'Back to the payer', counter: l.counter && l.counter !== 'unassigned' ? l.counter : '', by: l.cashier,
      note: l.fulfilment === 'unfulfilled' ? 'Ticket never issued' : 'Ticket cancelled' }));
    return { rows, truncated: false };
  }

  const sources: Record<string, (institution: string, p: Parsed) => Promise<{ rows: ReportRow[]; truncated: boolean }>> = {
    eticket, donations, accommodation, prasada, amenities, estate, festivals, institutions, 'deity-visits': deityVisits,
    'procurement-paid': procurementPaid, 'works-paid': worksPaid, 'sanitation-paid': sanitationPaid, 'scholarships-paid': scholarshipsPaid, 'refunds-paid': ticketRefundsPaid };

  // Names instead of codes: the counter column shows the counter's name and "Recorded by" the person's name (never a login or a counter code).
  async function named(session: string, institution: string, rows: ReportRow[]) {
    const counters = new Map<string, string>();
    for (const id of new Set(rows.map(r => r.counter).filter(c => c && c !== 'online'))) {
      const c = await options.devices?.counter(institution, id).catch(() => null);
      if (c) counters.set(id, c.name.replace(/\b(?:syn-)?counter-0*(\d+)(?:-[a-z][a-z0-9-]*)?\b/gi, 'Counter $1'));
    }
    const holders = await access.roleHolders?.(session, institution, ['executive-officer', 'ticketing-administrator', 'ticketing-supervisor', 'cashier', 'gate-verifier', 'accountant', 'finance-approver',
      'appointed-administrator', 'hundi-counter', 'access-administrator']).catch(() => ({} as Record<string, { name: string; personId?: string; login?: string }[]>)) ?? {};
    const people = new Map<string, string>();
    for (const list of Object.values(holders)) for (const h of list) { if (h.personId) people.set(h.personId, h.name); if (h.login) people.set(h.login, h.name); }
    return rows.map(r => ({ ...r,
      counter: r.counter === 'online' ? 'Online booking' : counters.get(r.counter) ?? r.counter,
      by: r.by === 'public:online' ? 'Devotee (online)' : people.get(r.by) ?? r.by }));
  }

  // The name of the person who prepared a report (the sheet says "Prepared by"), from the temple's roster; the code only if not found.
  async function preparer(session: string, institution: string, personId: string) {
    const holders = await access.roleHolders?.(session, institution, ['executive-officer', 'ticketing-administrator', 'accountant', 'finance-approver', 'appointed-administrator', 'access-administrator']).catch(() => ({})) ?? {};
    for (const list of Object.values(holders)) for (const h of list as { name: string; personId?: string; login?: string }[]) if (h.personId === personId || h.login === personId) return h.name;
    return personId;
  }

  async function collect(institution: string, p: Parsed) {
    const parts = await Promise.all(p.modules.map(async m => {
      const mine = { ...p, types: p.types.filter(t => m.types.some(x => x.id === t)) };
      return mine.types.length ? sources[m.id](institution, mine) : { rows: [], truncated: false };
    }));
    const rows = parts.flatMap(x => x.rows).filter(r => r.day >= p.from && r.day <= p.to);
    rows.sort((a, b) => a.at === b.at ? cmpSerial(a.serialFrom, b.serialFrom) : a.at.localeCompare(b.at));
    return { rows, truncated: parts.some(x => x.truncated) };
  }

  async function temple(op: Operation, q: ReportQuery) {
    const a = op.actor.assignment;
    if (a && assignmentWorkspace(a.role) === 'ministry') {
      if (!grantedPermissions(a).some(x => ministryReadPermissions.includes(x))) return refuse(op, 'permission_denied', 403);
      const t = q.temple ? await options.registry.temple(q.temple) : null;
      if (!t || t.stateScope !== a.institution || (a.jurisdiction && a.jurisdiction !== t.jurisdiction)) return refuse(op, 'temple_scope_mismatch', 403);
      return { temple: t, place: { id: t.id, jurisdiction: t.jurisdiction }, ministry: true };
    }
    const own = await core.ownTemple(op, reportReadPermissions, true);
    return { temple: own.temple, place: own.place, ministry: false };
  }

  // Temples a Ministry officer may report on (their state, or their district).
  async function templesInScope(op: Operation): Promise<TempleRecord[]> {
    const a = op.actor.assignment;
    if (!a || assignmentWorkspace(a.role) !== 'ministry' || !options.registry.list) return [];
    const scope = { stateScope: a.institution, ...(a.jurisdiction ? { jurisdiction: a.jurisdiction } : {}) };
    return (await options.registry.list(scope)).filter(t => t.stateScope === a.institution && (!a.jurisdiction || a.jurisdiction === t.jurisdiction));
  }

  const foodData = async (t: { id: string; name: string; registryCode: string }, at: Date, from: string, to: string): Promise<FoodReportData> => {
    const inst = { institution: t.id };
    const [coupons, slots, batches, plans, offerings, compliance, entries, changes] = await Promise.all([store.find('coupons', inst, sourceLimit), store.find('slots', inst, sourceLimit), store.find('batches', inst, sourceLimit), store.find('plans', inst, sourceLimit),
      store.find('offerings', inst, 1000), store.find('foodCompliance', inst, 1000), store.find('kitchenEntries', inst, sourceLimit), store.find('stayChanges', inst, 2000)]);
    return { temple: { name: t.name, registryCode: t.registryCode }, from, to, generatedAt: at.toISOString(), today: istDay(at), coupons, slots, batches, plans, offerings, compliance, entries,
      changes: changes.filter(c => c.kind === 'online_meal').map(c => ({ kind: c.kind, status: c.status, subject: c.subject, proposedAt: c.proposedAt })), truncated: coupons.length >= sourceLimit };
  };
  const storesData = async (t: { id: string; name: string; registryCode: string }, at: Date, from: string, to: string): Promise<StoresReportData> => {
    const inst = { institution: t.id };
    const [requests, receipts, lots, issues, movements, items, materials, disposals, openings, budgets, indents, quotes, orders, invoices, vendors] = await Promise.all([
      store.find('purchaseRequests', inst, sourceLimit), store.find('goodsReceipts', inst, sourceLimit), store.find('storesLots', inst, sourceLimit), store.find('storeIssues', inst, sourceLimit), store.find('storeMovements', inst, sourceLimit),
      store.find('storeItems', inst, 2000), store.find('materialRequests', inst, sourceLimit), store.find('storeDisposals', inst, sourceLimit), store.find('storeOpeningBalances', inst, sourceLimit), store.find('procBudgets', inst, 1000),
      store.find('procIndents', inst, sourceLimit), store.find('procQuotes', inst, sourceLimit), store.find('procOrders', inst, sourceLimit), store.find('procInvoices', inst, sourceLimit), store.find('tenderVendors', inst, 2000)]);
    return { temple: { name: t.name, registryCode: t.registryCode }, from, to, generatedAt: at.toISOString(), today: istDay(at), requests, receipts, lots, issues, movements, items, materials, disposals, openings, budgets, indents, quotes, orders, invoices, vendors,
      truncated: requests.length >= sourceLimit || receipts.length >= sourceLimit };
  };
  // Calendar, rituals and seva (src/ritual-reports.ts): everything is read from the temple's own records. Sankalpa details are read only when `withSankalpa` is set.
  const ritualData = async (t: { id: string; name: string; registryCode: string }, at: Date, from: string, to: string, withSankalpa?: { jurisdiction?: string }): Promise<RitualReportData> => {
    const inst = { institution: t.id };
    const [occurrences, series, outcomes, entitlements, leaves, substitutions, concessions, qualifications, profiles, deities, visits, materialProfiles, materialIssues] = await Promise.all([
      store.find('ritualOccurrences', inst, sourceLimit), store.find('ritualSeries', inst, sourceLimit), store.find('ritualBookingOutcomes', inst, sourceLimit), store.find('ritualPrasadaEntitlements', inst, sourceLimit),
      store.find('ritualLeaves', inst, sourceLimit), store.find('ritualSubstitutions', inst, sourceLimit), store.find('ritualConcessions', inst, sourceLimit), store.find('ritualQualifications', inst, 5000), store.find('ritualSevaProfiles', inst, 2000),
      store.find('deityHomeDeities', inst, 1000), store.find('deityHomeVisits', inst, sourceLimit), store.find('ritualMaterialProfiles', inst, 2000), store.find('ritualMaterialIssues', inst, sourceLimit)]);
    // With Stores active the ritual's materials are issued on the Phase 7 ledger (storeIssues, destination 'ritual'), not in the earlier lot counter: both are read, so the reconciliation never misses a movement.
    const ledgerIssues = (await store.find('storeIssues', inst, sourceLimit)).filter(i => i.destination === 'ritual' && i.occurrenceId);
    if (ledgerIssues.length) {
      const reqs = (await store.find('materialRequests', inst, sourceLimit)).filter(r => r.ritual);
      for (const i of ledgerIssues) {
        const occ = occurrences.find(o => o.id === i.occurrenceId); if (!occ) continue;
        const standard = materialProfiles.find(p => p.itemId === occ.itemId)?.materials.find(m => m.ingredientId === i.ingredientId)?.perPerformance ?? 0;
        const asked = reqs.find(r => r.ritual?.occurrenceId === occ.id)?.lines.find(l => l.ingredientId === i.ingredientId)?.required ?? standard;
        materialIssues.push({ id: i.id, institution: i.institution, number: i.number, requestKey: i.requestKey, fingerprint: i.fingerprint, occurrenceId: occ.id, occurrenceNumber: occ.number, itemId: occ.itemId, ingredientId: i.ingredientId, name: i.ingredientName, unit: i.unit,
          storesLotId: i.storesLotId, supplierLot: i.supplierLot, location: i.location ?? 'main', quantity: i.quantity, standardQty: standard || asked, overStandard: i.quantity > (standard || asked), issuedBy: i.issuedBy, issuedRole: '', issuedAt: i.issuedAt });
      }
    }
    const orders: Record<string, RitualOrderLine[]> = {}, refunds: RitualReportData['refunds'] = [];
    const link = options.ritualBookings;
    if (link) {
      for (const o of occurrences) {
        if (o.day < from || o.day > to) continue;
        const found = await link.affected({ institution: t.id, itemId: o.itemId, day: o.day, start: o.start, end: o.end, occurrenceId: o.id }).catch(() => null);
        if (found?.orders.length) orders[o.id] = found.orders.map(x => ({ orderId: x.orderId, ...(x.receiptNumber ? { receiptNumber: x.receiptNumber } : {}), amountMinor: x.amountMinor, status: x.status, ...(x.refundId ? { refundId: x.refundId } : {}) }));
      }
      // A refund that has been asked for but not yet decided leaves the order 'paid' with no refund link: it is looked up for every order, so the booking is not counted as paid and the refund shows (found by the report reconciliation journey).
      const asked = Object.values(orders).flat().map(x => x.orderId);
      if (asked.length) refunds.push(...await link.refunds(t.id, asked).catch(() => []));
      for (const line of Object.values(orders).flat()) { const r = refunds.find(x => x.orderId === line.orderId); if (r && r.status !== 'rejected' && !line.refundId) line.refundId = r.refundId; }
    }
    const data: RitualReportData = { temple: { name: t.name, registryCode: t.registryCode }, from, to, generatedAt: at.toISOString(), today: istDay(at), occurrences, series, outcomes, entitlements, leaves, substitutions, concessions, qualifications, profiles, deities, visits,
      materialProfiles, materialIssues, orders, refunds, truncated: occurrences.length >= sourceLimit };
    if (withSankalpa) {
      data.sankalpaAllowed = true;
      const receipts = await options.bookings?.receiptsBetween?.(t.id, istStart(from), istEnd(to), sourceLimit).catch(() => []) ?? [];
      data.sankalpa = receipts.filter(r => r.sankalpa && r.status !== 'refunded' && r.slot.date >= from && r.slot.date <= to).sort((a, b) => a.slot.date.localeCompare(b.slot.date) || a.number.localeCompare(b.number))
        .map(r => ({ receipt: r.number, day: r.slot.date, offering: r.offeringName, ...(r.sankalpa!.name ? { name: r.sankalpa!.name } : {}), ...(r.sankalpa!.gothra ? { gothra: r.sankalpa!.gothra } : {}), ...(r.sankalpa!.nakshatra ? { nakshatra: r.sankalpa!.nakshatra } : {}),
          ...(r.sankalpa!.rashi ? { rashi: r.sankalpa!.rashi } : {}), ...(r.sankalpa!.onBehalf ? { onBehalf: true } : {}) }));
    }
    return data;
  };
  return {
    modules: reportModules,
    // The transaction list (report 1). Refused for Ministry officers: they read aggregates only.
    async transactions(session: string, q: ReportQuery) {
      const op = await operation(session, 'reports.transactions.read');
      const { temple: t, place, ministry } = await temple(op, q);
      if (ministry) return refuse(op, 'aggregates_only', 403, place, t.id);
      const p = await parse(op, q, place);
      const collected = await collect(t.id, p);
      const rows = await named(session, t.id, collected.rows), truncated = collected.truncated;
      const totals = totalsOf(rows);
      await store.record(core.event(op, 'allowed', place, t.id, { module: p.module, types: p.types.join(','), from: p.from, to: p.to, rows: rows.length, netMinor: totals.netMinor, truncated }));
      return { temple: { id: t.id, name: t.name, registryCode: t.registryCode, place: t.location ? [t.location.revenue_village && t.location.revenue_village + ' ಗ್ರಾಮ', t.location.taluk && t.location.taluk + ' ತಾಲ್ಲೂಕು', t.location.district && t.location.district + ' ಜಿಲ್ಲೆ'].filter(Boolean).join(', ') : '' }, generatedAt: op.at.toISOString(), by: await preparer(session, t.id, op.actor.personId), ...p, direction: directionOfQuery(p.module), modules: p.modules.map(m => m.id), rows, totals, truncated };
    },
    // The collection summary (report 2): one line per transaction type and item, subtotals per type and module, grand total.
    async summary(session: string, q: ReportQuery) {
      const op = await operation(session, 'reports.summary.read');
      const { temple: t, place, ministry } = await temple(op, q);
      const p = await parse(op, q, place);
      const { rows, truncated } = await collect(t.id, p);
      const groups = summarize(rows, p.modules, p.types);
      const totals = totalsOf(rows);
      await store.record(core.event(op, 'allowed', place, t.id, { module: p.module, types: p.types.join(','), from: p.from, to: p.to, lines: groups.lines.length, netMinor: totals.netMinor, truncated, ministry }));
      return { temple: { id: t.id, name: t.name, registryCode: t.registryCode, place: t.location ? [t.location.revenue_village && t.location.revenue_village + ' ಗ್ರಾಮ', t.location.taluk && t.location.taluk + ' ತಾಲ್ಲೂಕು', t.location.district && t.location.district + ' ಜಿಲ್ಲೆ'].filter(Boolean).join(', ') : '' }, generatedAt: op.at.toISOString(), by: await preparer(session, t.id, op.actor.personId), ministry, ...p, direction: directionOfQuery(p.module), modules: p.modules.map(m => m.id), ...groups, totals, truncated };
    },
    // Donation and hundi reports (src/fund-reports.ts): one read of the temple's own fund records for a period; temple staff only (the Ministry reads figures through its own page).
    async fundReport(session: string, kind: FundReportKind, from: string, to: string): Promise<{ report: FundReport; data: FundReportData; by: string }> {
      const op = await operation(session, 'reports.funds.read');
      const a = op.actor.assignment;
      if (a && assignmentWorkspace(a.role) === 'ministry') return refuse(op, 'temple_only', 403);
      const { temple: t, place } = await core.ownTemple(op, reportReadPermissions, true);
      const f = options.funds;
      if (!f) return refuse(op, 'not_available', 404, place);
      const inst = { institution: t.id };
      const [donations, openings, boxes, remittances, valuables, alerts] = await Promise.all([
        f.find('donations', { ...inst, businessDay: { $gte: from, $lte: to } }, sourceLimit), f.find('openings', { ...inst, openedAt: { $gte: istStart(from), $lte: istEnd(to) } }, sourceLimit),
        f.find('boxes', inst, 2000), f.find('remittances', { ...inst, depositedOn: { $gte: from, $lte: to } }, sourceLimit), f.find('valuables', inst, sourceLimit), f.find('alerts', inst, 5000)]);
      // Money that came back is counted in the period it took effect, whatever day the receipt was made (a later adjustment never rewrites an earlier period).
      const withReturns = await f.find('donations', { ...inst, returnedMinor: { $gte: 1 } }, sourceLimit);
      const adj = withReturns.flatMap(d => (d.returns ?? []).filter(r => r.effectiveOn >= from && r.effectiveOn <= to).map(r => ({ d, amountMinor: r.amountMinor, effectiveOn: r.effectiveOn })));
      // Names for people and counters (never a login or a counter code).
      const holders = await access.roleHolders?.(session, t.id, ['executive-officer', 'ticketing-administrator', 'hundi-administrator', 'cashier', 'accountant', 'finance-approver', 'hundi-counter', 'asset-custodian', 'access-administrator']).catch(() => ({} as Record<string, { name: string; personId?: string; login?: string }[]>)) ?? {};
      const people = new Map<string, string>();
      for (const list of Object.values(holders)) for (const h of list) { if (h.personId) people.set(h.personId, h.name); if (h.login) people.set(h.login, h.name); }
      const counterNames = new Map<string, string>();
      for (const id of new Set(donations.map(x => x.counter).filter(c => c && c !== 'online'))) {
        const c = await options.devices?.counter(t.id, id).catch(() => null);
        if (c) counterNames.set(id, c.name.replace(/\b(?:syn-)?counter-0*(\d+)(?:-[a-z][a-z0-9-]*)?\b/gi, 'Counter $1'));
      }
      const data: FundReportData = { temple: { name: t.name, registryCode: t.registryCode }, from, to, generatedAt: op.at.toISOString(), today: istDay(op.at), donations, adj, openings, boxes, remittances,
        valuables: valuables.filter(v => v.recordedAt >= istStart(from) && v.recordedAt <= istEnd(to) || ['in_custody', 'transfer_pending', 'awaiting_custody'].includes(v.status)), alerts,
        names: id => people.get(id) ?? 'A staff member', counters: id => id === 'online' ? 'Online booking' : counterNames.get(id) ?? id, truncated: donations.length >= sourceLimit };
      const report = buildFundReport(kind, data);
      await store.record(core.event(op, 'allowed', place, t.id, { kind, from, to, rows: report.rows.length }));
      return { report, data, by: people.get(op.actor.personId) ?? 'Staff' };
    },
    // Accommodation reports (src/stay-reports.ts): one read of the temple's own booking, room and housekeeping records for a period; temple staff only.
    async stayReport(session: string, kind: StayReportKind, from: string, to: string, facilityId?: string): Promise<{ report: StayReport; data: StayReportData; by: string; facilities: { id: string; name: string }[]; facility: { id: string; name: string } | null }> {
      const op = await operation(session, 'reports.stays.read');
      const a = op.actor.assignment;
      if (a && assignmentWorkspace(a.role) === 'ministry') return refuse(op, 'temple_only', 403);
      const { temple: t, place } = await core.ownTemple(op, reportReadPermissions, true);
      const inst = { institution: t.id };
      const facilityRows = await store.find('facilities', inst, 500);
      const [bookings0, roomTypes0, rooms0, tasks0, blocks0] = await Promise.all([store.find('bookings', inst, sourceLimit), store.find('roomTypes', inst, 1000), store.find('rooms', inst, 5000), store.find('tasks', inst, sourceLimit), store.find('blocks', inst, 2000)]);
      // One guest house only, when asked: its bookings, kinds of room, rooms and their tasks and holds (the figures of the whole temple stay the sum of its guest houses).
      const chosen = facilityId ? facilityRows.find(f => f.id === facilityId) ?? null : null;
      if (facilityId && !chosen) return refuse(op, 'facility_not_found', 404);
      const typeIds = new Set(roomTypes0.filter(r => !chosen || r.facilityId === chosen.id).map(r => r.id));
      const roomTypes = roomTypes0.filter(r => typeIds.has(r.id)), bookings = bookings0.filter(b => !chosen || b.facilityId === chosen.id);
      const rooms = rooms0.filter(r => typeIds.has(r.roomTypeId)), roomIds = new Set(rooms.map(r => r.id));
      const tasks = chosen ? tasks0.filter(x => !(x as { roomId?: string }).roomId || roomIds.has((x as { roomId?: string }).roomId!)) : tasks0, blocks = chosen ? blocks0.filter(x => typeIds.has((x as { roomTypeId?: string }).roomTypeId ?? '')) : blocks0;
      const holders = await access.roleHolders?.(session, t.id, ['executive-officer', 'accommodation-administrator', 'accommodation-supervisor', 'accommodation-worker', 'housekeeper', 'maintenance-worker', 'maintenance-supervisor']).catch(() => ({} as Record<string, { name: string; personId?: string; login?: string }[]>));
      const people = new Map<string, string>();
      for (const list of Object.values(holders ?? {})) for (const h of list) { if (h.personId) people.set(h.personId, h.name); if (h.login) people.set(h.login, h.name); }
      const data: StayReportData = { temple: { name: t.name, registryCode: t.registryCode }, from, to, generatedAt: op.at.toISOString(), today: istDay(op.at), bookings, roomTypes, rooms, tasks, blocks,
        names: id => people.get(id) ?? 'A staff member', truncated: bookings.length >= sourceLimit };
      const report = buildStayReport(kind, data);
      await store.record(core.event(op, 'allowed', place, t.id, { module: 'accommodation', kind, from, to, rows: report.rows.length }));
      return { report, data, by: people.get(op.actor.personId) ?? 'Staff', facilities: facilityRows.filter(f => f.status === 'active').map(f => ({ id: f.id, name: f.name })), facility: chosen ? { id: chosen.id, name: chosen.name } : null };
    },
    // Food and prasada reports (src/food-reports.ts): one read of the temple's own coupons, serving times, batches and registers for a period; temple staff only.
    async foodReport(session: string, kind: FoodReportKind, from: string, to: string): Promise<{ report: FoodReport; data: FoodReportData; by: string }> {
      const op = await operation(session, 'reports.food.read');
      const a = op.actor.assignment;
      if (a && assignmentWorkspace(a.role) === 'ministry') return refuse(op, 'temple_only', 403);
      const { temple: t, place } = await core.ownTemple(op, reportReadPermissions, true);
      const data = await foodData(t, op.at, from, to);
      const holders = await access.roleHolders?.(session, t.id, ['executive-officer', 'prasada-administrator', 'kitchen-lead', 'meal-worker', 'module-supervisor']).catch(() => undefined);
      const people = new Map<string, string>();
      for (const list of Object.values(holders ?? {})) for (const h of list) { if (h.personId) people.set(h.personId, h.name); if (h.login) people.set(h.login, h.name); }
      const report = buildFoodReport(kind, data);
      report.rows = report.rows.map(r => r.map(v => people.get(v) ?? v));
      await store.record(core.event(op, 'allowed', place, t.id, { module: 'prasada', kind, from, to, rows: report.rows.length }));
      return { report, data, by: people.get(op.actor.personId) ?? 'Staff' };
    },
    // Procurement and stores reports (src/stores-reports.ts): twenty read-only reports from the temple's own records; temple staff only. Supplier bank details are never read.
    async storesReport(session: string, kind: StoresReportKind, from: string, to: string): Promise<{ report: StoresReport; data: StoresReportData; by: string }> {
      const op = await operation(session, 'reports.stores.read');
      const a = op.actor.assignment;
      if (a && assignmentWorkspace(a.role) === 'ministry') return refuse(op, 'temple_only', 403);
      const { temple: t, place } = await core.ownTemple(op, reportReadPermissions, true);
      const data = await storesData(t, op.at, from, to);
      const holders = await access.roleHolders?.(session, t.id, ['executive-officer', 'asset-custodian', 'procurement-officer', 'procurement-administrator', 'storekeeper', 'kitchen-lead', 'module-supervisor', 'appointed-administrator', 'accountant']).catch(() => undefined);
      const people = new Map<string, string>();
      for (const list of Object.values(holders ?? {})) for (const h of list) { if (h.personId) people.set(h.personId, h.name); if (h.login) people.set(h.login, h.name); }
      const report = buildStoresReport(kind, data);
      report.rows = report.rows.map(r => r.map(v => people.get(v) ?? v));
      await store.record(core.event(op, 'allowed', place, t.id, { module: 'procurement', kind, from, to, rows: report.rows.length }));
      return { report, data, by: people.get(op.actor.personId) ?? 'Staff' };
    },
    async storesDashboard(session: string): Promise<{ level: 'temple' | 'jurisdiction'; today: string; generatedAt: string; temples: StoresDash[] }> {
      const op = await operation(session, 'reports.stores.dashboard');
      const a = op.actor.assignment, today = istDay(op.at);
      if (a && assignmentWorkspace(a.role) === 'ministry') {
        if (!grantedPermissions(a).some(x => [...ministryReadPermissions, 'registry.approve'].includes(x))) return refuse(op, 'permission_denied', 403);
        const lines: StoresDash[] = [];
        for (const t of await templesInScope(op)) if ((await core.moduleOf(t.id, 'procurement')).state === 'active') lines.push(buildStoresDash(await storesData(t, op.at, today, today)));
        await store.record(core.event(op, 'allowed', { id: a.institution ?? 'ministry', jurisdiction: a.jurisdiction } as never, a.institution ?? 'ministry', { module: 'procurement', dashboard: 'jurisdiction', temples: lines.length }));
        return { level: 'jurisdiction', today, generatedAt: op.at.toISOString(), temples: lines };
      }
      const { temple: t, place } = await core.ownTemple(op, reportReadPermissions, true);
      await store.record(core.event(op, 'allowed', place, t.id, { module: 'procurement', dashboard: 'temple' }));
      return { level: 'temple', today, generatedAt: op.at.toISOString(), temples: [buildStoresDash(await storesData(t, op.at, today, today))] };
    },
    // Calendar, rituals and seva reports (src/ritual-reports.ts): twenty-two read-only reports; temple staff only. Sankalpa details appear only in the sankalpa list and only for a role that holds sankalpa.read.
    async ritualReport(session: string, kind: RitualReportKind, from: string, to: string): Promise<{ report: RitualReport; data: RitualReportData; by: string }> {
      const op = await operation(session, 'reports.rituals.read');
      const a = op.actor.assignment;
      if (a && assignmentWorkspace(a.role) === 'ministry') return refuse(op, 'temple_only', 403);
      const { temple: t, place } = await core.ownTemple(op, [...reportReadPermissions, 'ritual.schedule.propose'], true);
      const sankalpaOk = !!a && roleDecision(a, 'sankalpa.read', { institution: a.institution, jurisdiction: a.jurisdiction } as never, op.actor.personId, op.at);
      if (kind === 'sankalpa' && !sankalpaOk) return refuse(op, 'permission_denied', 403, place);
      const data = await ritualData(t, op.at, from, to, kind === 'sankalpa' ? {} : undefined);
      const holders = await access.roleHolders?.(session, t.id, ['executive-officer', 'rituals-administrator', 'ritual-lead', 'ritual-worker', 'module-supervisor']).catch(() => undefined);
      const people = new Map<string, string>();
      for (const list of Object.values(holders ?? {})) for (const h of list) { if (h.personId) people.set(h.personId, h.name); if (h.login) people.set(h.login, h.name); }
      const report = buildRitualReport(kind, data);
      report.rows = report.rows.map(r => r.map(v => people.get(v) ?? v));
      await store.record(core.event(op, 'allowed', place, t.id, { module: 'rituals', kind, from, to, rows: report.rows.length }));
      return { report, data, by: people.get(op.actor.personId) ?? 'Staff' };
    },
    async ritualDashboard(session: string): Promise<{ level: 'temple' | 'jurisdiction'; today: string; generatedAt: string; temples: RitualDash[] }> {
      const op = await operation(session, 'reports.rituals.dashboard');
      const a = op.actor.assignment, today = istDay(op.at);
      if (a && assignmentWorkspace(a.role) === 'ministry') {
        if (!grantedPermissions(a).some(x => [...ministryReadPermissions, 'registry.approve'].includes(x))) return refuse(op, 'permission_denied', 403);
        const lines: RitualDash[] = [];
        for (const t of await templesInScope(op)) if ((await core.moduleOf(t.id, 'rituals')).state === 'active') lines.push(buildRitualDash(await ritualData(t, op.at, today, today)));
        await store.record(core.event(op, 'allowed', { id: a.institution ?? 'ministry', jurisdiction: a.jurisdiction } as never, a.institution ?? 'ministry', { module: 'rituals', dashboard: 'jurisdiction', temples: lines.length }));
        return { level: 'jurisdiction', today, generatedAt: op.at.toISOString(), temples: lines };
      }
      const { temple: t, place } = await core.ownTemple(op, [...reportReadPermissions, 'ritual.schedule.propose'], true);
      await store.record(core.event(op, 'allowed', place, t.id, { module: 'rituals', dashboard: 'temple' }));
      return { level: 'temple', today, generatedAt: op.at.toISOString(), temples: [buildRitualDash(await ritualData(t, op.at, today, today))] };
    },
    // Food dashboard: the Executive Officer sees the temple; the District Commissioner sees one line per temple in the jurisdiction. Read only.
    async foodDashboard(session: string): Promise<{ level: 'temple' | 'jurisdiction'; today: string; generatedAt: string; temples: FoodDash[] }> {
      const op = await operation(session, 'reports.food.dashboard');
      const a = op.actor.assignment, today = istDay(op.at);
      if (a && assignmentWorkspace(a.role) === 'ministry') {
        if (!grantedPermissions(a).some(x => [...ministryReadPermissions, 'registry.approve'].includes(x))) return refuse(op, 'permission_denied', 403);
        const lines: FoodDash[] = [];
        for (const t of await templesInScope(op)) if ((await core.moduleOf(t.id, 'prasada')).state === 'active') lines.push(buildFoodDash(await foodData(t, op.at, today, today)));
        await store.record(core.event(op, 'allowed', { id: a.institution ?? 'ministry', jurisdiction: a.jurisdiction } as never, a.institution ?? 'ministry', { module: 'prasada', dashboard: 'jurisdiction', temples: lines.length }));
        return { level: 'jurisdiction', today, generatedAt: op.at.toISOString(), temples: lines };
      }
      const { temple: t, place } = await core.ownTemple(op, reportReadPermissions, true);
      await store.record(core.event(op, 'allowed', place, t.id, { module: 'prasada', dashboard: 'temple' }));
      return { level: 'temple', today, generatedAt: op.at.toISOString(), temples: [buildFoodDash(await foodData(t, op.at, today, today))] };
    },
    // Accommodation dashboard (Phase 5 round 2): the temple's own picture for its Executive Officer, or one line per temple for the District Commissioner. Read only.
    async stayDashboard(session: string): Promise<{ level: 'temple' | 'jurisdiction'; today: string; generatedAt: string; temples: DashTemple[] }> {
      const op = await operation(session, 'reports.stays.dashboard');
      const a = op.actor.assignment, today = istDay(op.at);
      const load = async (t: { id: string; name: string }) => {
        const inst = { institution: t.id };
        const [bookings, roomTypes, tasks, changes] = await Promise.all([store.find('bookings', inst, sourceLimit), store.find('roomTypes', inst, 1000), store.find('tasks', inst, sourceLimit), store.find('stayChanges', inst, 1000)]);
        return buildDashTemple({ temple: t, today, bookings, roomTypes, tasks, changes });
      };
      if (a && assignmentWorkspace(a.role) === 'ministry') {
        if (!grantedPermissions(a).some(x => [...ministryReadPermissions, 'registry.approve'].includes(x))) return refuse(op, 'permission_denied', 403);
        const temples = (await templesInScope(op)).filter(t => true);
        const lines: DashTemple[] = [];
        for (const t of temples) if ((await core.moduleOf(t.id, 'accommodation')).state === 'active') lines.push(await load(t));
        await store.record(core.event(op, 'allowed', { id: a.institution ?? 'ministry', jurisdiction: a.jurisdiction } as never, a.institution ?? 'ministry', { module: 'accommodation', dashboard: 'jurisdiction', temples: lines.length }));
        return { level: 'jurisdiction', today, generatedAt: op.at.toISOString(), temples: lines };
      }
      const { temple: t, place } = await core.ownTemple(op, reportReadPermissions, true);
      const line = await load(t);
      await store.record(core.event(op, 'allowed', place, t.id, { module: 'accommodation', dashboard: 'temple' }));
      return { level: 'temple', today, generatedAt: op.at.toISOString(), temples: [line] };
    },
    // Reports today: what came in and went out today and so far this month, per module, with the seva and darshan tickets of the day. Temple staff only (a
    // Ministry officer reads the summary of one temple at a time, never the day's lines). One evidenced read with counts and totals.
    async today(session: string) {
      const op = await operation(session, 'reports.today.read');
      const a = op.actor.assignment;
      if (a && assignmentWorkspace(a.role) === 'ministry') return refuse(op, 'temple_only', 403);
      const { temple: t, place } = await core.ownTemple(op, reportReadPermissions, true);
      const today = istDay(op.at), from = firstOfMonth(today);
      const side = async (dir: Direction) => {
        const modules = reportModules.filter(m => directionOf(m) === dir);
        const { rows, truncated } = await collect(t.id, { module: dir === 'out' ? allOut : allModules, modules, types: modules.flatMap(m => m.types.map(x => x.id)), from, to: today });
        const day = rows.filter(r => r.day === today);
        return { rows: day, truncated, totals: totalsOf(day), month: totalsOf(rows),
          modules: modules.map(m => ({ module: m.id, label: m.label, direction: dir, today: totalsOf(day.filter(r => r.module === m.id)), month: totalsOf(rows.filter(r => r.module === m.id)) })) };
      };
      const [incoming, outgoing] = await Promise.all([side('in'), side('out')]);
      const tickets = (type: string) => totalsOf(incoming.rows.filter(r => r.module === 'eticket' && r.type === type));
      const truncated = incoming.truncated || outgoing.truncated;
      await store.record(core.event(op, 'allowed', place, t.id, { today, from, inReceipts: incoming.totals.receipts, inNetMinor: incoming.totals.netMinor, outReceipts: outgoing.totals.receipts, outNetMinor: outgoing.totals.netMinor, truncated }));
      return { temple: { id: t.id, name: t.name, registryCode: t.registryCode }, today, from, generatedAt: op.at.toISOString(), by: await preparer(session, t.id, op.actor.personId), truncated,
        incoming: { today: incoming.totals, month: incoming.month, modules: incoming.modules }, outgoing: { today: outgoing.totals, month: outgoing.month, modules: outgoing.modules },
        tickets: { seva: tickets('seva'), darshan: tickets('darshan') } };
    },
    // What the page needs before a report runs: the viewer's temple or the Ministry temple list, and the defaults.
    async start(session: string) {
      const op = await operation(session, 'reports.read');
      const a = op.actor.assignment;
      const today = istDay(op.at);
      if (a && assignmentWorkspace(a.role) === 'ministry') {
        if (!grantedPermissions(a).some(x => ministryReadPermissions.includes(x))) return refuse(op, 'permission_denied', 403);
        const temples = await templesInScope(op);
        return { ministry: true, temples: temples.map(t => ({ id: t.id, name: t.name, registryCode: t.registryCode, jurisdiction: t.jurisdiction })), today, from: firstOfMonth(today) };
      }
      const own = await core.ownTemple(op, reportReadPermissions, true);
      return { ministry: false, temples: [{ id: own.temple.id, name: own.temple.name, registryCode: own.temple.registryCode, jurisdiction: own.temple.jurisdiction }], today, from: firstOfMonth(today) };
    },
  };
}
export type Reports = ReturnType<typeof makeReports>;

export type Totals = { receipts: number; quantity: number; grossMinor: number; refundMinor: number; netMinor: number; cancelled: number };
export function totalsOf(rows: ReportRow[]): Totals {
  return rows.reduce((t, r) => ({ receipts: t.receipts + 1, quantity: t.quantity + r.quantity, grossMinor: t.grossMinor + (r.status === 'voided' ? 0 : r.amountMinor),
    refundMinor: t.refundMinor + r.refundMinor, netMinor: t.netMinor + r.netMinor, cancelled: t.cancelled + (r.status === 'cancelled' || r.status === 'voided' || r.status === 'refunded' ? 1 : 0) }),
  { receipts: 0, quantity: 0, grossMinor: 0, refundMinor: 0, netMinor: 0, cancelled: 0 });
}
export type SummaryLine = Totals & { module: string; type: string; typeLabel: string; item: string; firstNumber: string; lastNumber: string; firstDay: string; lastDay: string };
export type SummaryType = Totals & { module: string; type: string; typeLabel: string; lines: SummaryLine[] };
export type SummaryModule = Totals & { module: string; label: string; types: SummaryType[] };
// Groups rows by module, transaction type and item. Every selected type appears, with zeros when nothing happened in the period.
export function summarize(rows: ReportRow[], modules: ReportModule[], types: string[]) {
  const out: SummaryModule[] = [];
  const lines: SummaryLine[] = [];
  for (const m of modules) {
    const mine = rows.filter(r => r.module === m.id);
    const ts: SummaryType[] = [];
    for (const t of m.types.filter(t => types.includes(t.id))) {
      const ofType = mine.filter(r => r.type === t.id);
      const items = [...new Set(ofType.map(r => r.item))].sort((a, b) => a.localeCompare(b));
      const ls = items.map(item => {
        const list = ofType.filter(r => r.item === item);
        const first = list.reduce((a, b) => cmpSerial(b.serialFrom, a.serialFrom) < 0 ? b : a), last = list.reduce((a, b) => cmpSerial(b.serialTo, a.serialTo) > 0 ? b : a);
        return { module: m.id, type: t.id, typeLabel: t.label, item, firstNumber: first.firstNumber, lastNumber: last.lastNumber,
          firstDay: list.reduce((d, r) => r.day < d ? r.day : d, list[0].day), lastDay: list.reduce((d, r) => r.day > d ? r.day : d, list[0].day), ...totalsOf(list) };
      });
      lines.push(...ls);
      ts.push({ module: m.id, type: t.id, typeLabel: t.label, lines: ls, ...totalsOf(ofType) });
    }
    out.push({ module: m.id, label: m.label, types: ts, ...totalsOf(mine) });
  }
  return { groups: out, lines };
}

const csvCell = (v: string | number) => { const s = String(v); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? '"' + (/^[=+\-@]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"' : s; };
const amount = (m: number) => (m / 100).toFixed(2);
const statusLabel: Record<ReportStatus, string> = { completed: 'Completed', cancelled: 'Cancelled', refunded: 'Refunded', voided: 'Voided', pending: 'Pending' };
export const statusText = (s: ReportStatus) => statusLabel[s];
const moduleLabel = (id: string) => moduleById(id)?.label ?? id;
export function transactionsCsv(r: { temple: { name: string; registryCode: string }; from: string; to: string; rows: ReportRow[]; totals: Totals; direction?: Direction }) {
  const out = r.direction === 'out';
  const head = ['Date', 'Time (IST)', 'Module', 'Transaction type', out ? 'Payee' : 'Item', out ? 'Bill number' : 'Receipt number', 'First ticket', 'Last ticket', 'Quantity', out ? 'Bill amount (INR)' : 'Amount (INR)', out ? 'Deductions (INR)' : 'Refund (INR)', out ? 'Paid (INR)' : 'Net (INR)', 'Payment mode', 'Counter', out ? 'Released by' : 'Recorded by', 'Status', 'Notes'];
  const time = (iso: string) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
  const lines = r.rows.map(x => [x.day, time(x.at), moduleLabel(x.module), x.typeLabel, x.item, x.number, x.firstNumber, x.lastNumber, x.quantity, amount(x.amountMinor), amount(x.refundMinor), amount(x.netMinor), x.mode, x.counter, x.by, statusText(x.status), x.note]);
  lines.push(['Total', '', '', '', '', String(r.totals.receipts) + ' transactions', '', '', r.totals.quantity, amount(r.totals.grossMinor), amount(r.totals.refundMinor), amount(r.totals.netMinor), '', '', '', '', '']);
  return [`${r.temple.name} (${r.temple.registryCode}) ${out ? 'payments' : 'transactions'} ${r.from} to ${r.to}`, head.join(','), ...lines.map(l => l.map(csvCell).join(','))].join('\n') + '\n';
}
export function summaryCsv(r: { temple: { name: string; registryCode: string }; from: string; to: string; groups: SummaryModule[]; totals: Totals; direction?: Direction }) {
  const out = r.direction === 'out';
  const head = ['Module', 'Transaction type', out ? 'Payee' : 'Item', 'First number', 'Last number', 'First day', 'Last day', 'Transactions', 'Quantity', out ? 'Bill amount (INR)' : 'Gross (INR)', 'Cancelled or refunded', out ? 'Deductions (INR)' : 'Refund (INR)', out ? 'Paid (INR)' : 'Net collection (INR)'];
  const lines: (string | number)[][] = [];
  for (const m of r.groups) {
    for (const t of m.types) {
      for (const l of t.lines) lines.push([m.label, t.typeLabel, l.item, l.firstNumber, l.lastNumber, l.firstDay, l.lastDay, l.receipts, l.quantity, amount(l.grossMinor), l.cancelled, amount(l.refundMinor), amount(l.netMinor)]);
      lines.push([m.label, t.typeLabel + ' subtotal', '', '', '', '', '', t.receipts, t.quantity, amount(t.grossMinor), t.cancelled, amount(t.refundMinor), amount(t.netMinor)]);
    }
    lines.push([m.label + ' total', '', '', '', '', '', '', m.receipts, m.quantity, amount(m.grossMinor), m.cancelled, amount(m.refundMinor), amount(m.netMinor)]);
  }
  if (r.groups.length > 1) lines.push([out ? 'All money out total' : 'All money in total', '', '', '', '', '', '', r.totals.receipts, r.totals.quantity, amount(r.totals.grossMinor), r.totals.cancelled, amount(r.totals.refundMinor), amount(r.totals.netMinor)]);
  return [`${r.temple.name} (${r.temple.registryCode}) ${out ? 'payments summary' : 'collection summary'} ${r.from} to ${r.to}`, head.join(','), ...lines.map(l => l.map(csvCell).join(','))].join('\n') + '\n';
}
