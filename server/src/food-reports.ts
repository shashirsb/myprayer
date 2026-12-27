// Food and prasada reports (Red Team Phase 6): nineteen read-only reports built from coupons, serving times, batches, plans, items and the compliance records.
// Same shape as the accommodation reports (one page, one CSV, one A4 print). Devotee names and phone numbers are never read: coupons carry none. Amounts use Indian grouping.
import { escapeHtml } from './drawer.ts';
import type { Coupon, FoodCompliance, KitchenEntry, Offering, ProductionBatch, ProductionPlan, ServiceSlot } from './hospitality-store.ts';

export const foodReportKinds = [
  ['meals', 'Meals served, by day'], ['annadanam', 'Annadanam headcount'], ['sales', 'Prasada sales'], ['classes', 'By kind of service'], ['orders', 'Orders'], ['batches', 'Batch register'],
  ['reconciliation', 'Batch reconciliation'], ['quality', 'Quality releases and holds'], ['wastage', 'Wastage and disposal'], ['shelf', 'Shelf life and best before'], ['uncollected', 'Uncollected coupons'],
  ['refunds', 'Cancellations and refunds'], ['closures', 'Closed services'], ['online', 'Items sold online'], ['compliance', 'Food registration and licences'], ['kitchen', 'Kitchen entry register'],
  ['limits', 'Daily limits and capacity'], ['exceptions', 'Exceptions'], ['ministry', 'Ministry summary'],
] as const;
export type FoodReportKind = typeof foodReportKinds[number][0];
export const isFoodReportKind = (k: string | null): k is FoodReportKind => foodReportKinds.some(x => x[0] === k);

export type FoodReportData = {
  temple: { name: string; registryCode: string }; from: string; to: string; generatedAt: string; today: string;
  coupons: Coupon[]; slots: ServiceSlot[]; batches: ProductionBatch[]; plans: ProductionPlan[]; offerings: Offering[]; compliance: FoodCompliance[]; entries: KitchenEntry[];
  changes: { kind: string; status: string; subject: string; proposedAt: string }[]; truncated?: boolean;
};
export type FoodReport = { kind: FoodReportKind; title: string; lead: string; columns: { label: string; num?: boolean }[]; rows: string[][]; total?: string[]; note: string; empty: string; links?: (string | undefined)[] };

const inr = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (label: string) => ({ label, num: true });
const txt = (label: string) => ({ label });
const sum = <T>(l: T[], f: (x: T) => number) => l.reduce((s, x) => s + f(x), 0);
const dayOf = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const between = (d: FoodReportData, day: string) => day >= d.from && day <= d.to;
const live = (c: Coupon) => c.status !== 'cancelled' && c.status !== 'expired' && c.status !== 'awaiting_payment';
// Money taken: an online payment counts only once captured.
const takenMinor = (c: Coupon) => !c.payment || c.status === 'expired' || c.status === 'awaiting_payment' || (c.payment.mode === 'online' && !c.payment.capturedAt) ? 0 : c.amountMinor;
const refundMinor = (c: Coupon) => c.paymentReversed ? c.paymentReversed.amountMinor : c.cancelled?.refundDueMinor ?? 0;
const slotOf = (d: FoodReportData, id: string) => d.slots.find(s => s.id === id);
const headcountOf = (s: ServiceSlot) => sum(s.headcount ?? [], h => h.count);
const causeWords: Record<string, string> = { devotee: 'Devotee asked', temple_non_supply: 'Temple could not supply', suspect_batch: 'Suspect batch', duplicate_payment: 'Paid twice' };
const classWords: Record<string, string> = { free_annadanam: 'Free Annadanam', free_prasada: 'Free prasada', sponsored_annadanam: 'Sponsored Annadanam', paid_prasada: 'Paid prasada', seva_linked: 'Part of a seva', complimentary: 'Given free (approved concession)' };

// Where every unit of a batch went. `unexplained` is the difference between what the batch says it served and the draws recorded against it by coupons and head counts: it must be 0.
export function reconcileBatch(b: ProductionBatch, d: Pick<FoodReportData, 'coupons' | 'slots'>) {
  let paidServed = 0, freeServed = 0, headcount = 0;
  for (const c of d.coupons) for (const f of c.fulfilments) for (const x of f.batches ?? []) if (x.batchId === b.id) { if (c.charge === 'paid') paidServed += x.quantity; else freeServed += x.quantity; }
  for (const s of d.slots) for (const h of s.headcount ?? []) for (const x of h.batches ?? []) if (x.batchId === b.id) headcount += x.quantity;
  const served = paidServed + freeServed + headcount;
  const rejected = b.quality && (b.quality.status === 'rejected' || b.quality.status === 'disposed') ? Math.max(b.producedQty - b.servedQty - b.wastedQty, 0) : 0;
  const available = Math.max(b.producedQty - b.servedQty - b.wastedQty - rejected, 0);
  const awaiting = sum(d.coupons.filter(c => c.slotId === b.slotId && c.charge === 'paid' && (c.status === 'reserved' || c.status === 'partially_fulfilled')), c => c.quantity - c.fulfilledQuantity);
  return { produced: b.producedQty, paidServed, freeServed, headcount, wasted: b.wastedQty, rejected, available, paidAwaiting: awaiting, unexplained: b.servedQty - served };
}

export function buildFoodReport(kind: FoodReportKind, d: FoodReportData): FoodReport {
  const title = foodReportKinds.find(k => k[0] === kind)![1];
  const base = { kind, title, note: 'Devotee names and phone numbers are not part of any food report. Amounts are in rupees.', empty: 'Nothing to show for this period.' };
  const couponLink = (c: Coupon) => '/temple/prasada/coupons/' + c.id;
  const inRange = d.coupons.filter(c => between(d, c.date));
  const slotsIn = d.slots.filter(s => between(d, s.date));
  if (kind === 'meals') {
    const rows = slotsIn.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start)).map(s => { const cs = d.coupons.filter(c => c.slotId === s.id && live(c));
      return [s.date, s.offeringName, s.start + '–' + s.end, String(sum(cs, c => c.fulfilledQuantity)), String(headcountOf(s)), String(sum(cs, c => c.quantity - c.fulfilledQuantity)), s.status === 'closed' ? 'Closed' : 'Open']; });
    return { ...base, lead: 'For each serving time: meals given against coupons, people counted at the door, coupons not yet used.', columns: [txt('Day'), txt('Item'), txt('Time'), num('Given on coupons'), num('Counted at the door'), num('Coupons not used'), txt('State')], rows,
      total: ['Total', '', '', String(sum(rows, r => Number(r[3]))), String(sum(rows, r => Number(r[4]))), String(sum(rows, r => Number(r[5]))), ''] };
  }
  if (kind === 'annadanam') {
    const list = slotsIn.filter(s => s.entry === 'open' || s.entry === 'token' || (s.headcount?.length ?? 0) > 0);
    const rows = list.map(s => [s.date, s.session ?? s.offeringName, s.entry ?? 'coupon', String(s.expectedDevotees ?? 0), String(headcountOf(s)), String(s.headcount?.length ?? 0)]);
    return { ...base, lead: 'Free Annadanam: people expected and people counted at each sitting. The count is anonymous: no names are kept.', columns: [txt('Day'), txt('Meal'), txt('Entry'), num('Expected'), num('Counted'), num('Counts entered')], rows,
      total: ['Total', '', '', String(sum(rows, r => Number(r[3]))), String(sum(rows, r => Number(r[4]))), String(sum(rows, r => Number(r[5])))] };
  }
  if (kind === 'sales') {
    const paid = inRange.filter(c => c.charge === 'paid');
    const rows = d.offerings.filter(o => o.charge === 'paid').map(o => { const cs = paid.filter(c => c.offeringId === o.id);
      return [o.name, String(sum(cs.filter(live), c => c.quantity)), inr(sum(cs, takenMinor)), inr(sum(cs, refundMinor)), inr(sum(cs, takenMinor) - sum(cs, refundMinor))]; }).filter(r => r[1] !== '0' || r[2] !== '₹0.00');
    return { ...base, lead: 'Paid prasada by item: how many were sold, the money taken, the money owed back, and the net. Free items never appear here.', columns: [txt('Item'), num('Sold'), num('Taken'), num('Owed back'), num('Net')], rows,
      total: ['Total', String(sum(rows, r => Number(r[1]))), inr(sum(paid, takenMinor)), inr(sum(paid, refundMinor)), inr(sum(paid, takenMinor) - sum(paid, refundMinor))] };
  }
  if (kind === 'classes') {
    const rows = Object.entries(classWords).map(([k, w]) => { const cs = inRange.filter(c => (d.offerings.find(o => o.id === c.offeringId)?.serviceClass ?? (c.charge === 'paid' ? 'paid_prasada' : 'free_prasada')) === k);
      return [w, String(cs.length), String(sum(cs.filter(live), c => c.quantity)), inr(sum(cs, takenMinor))]; }).filter(r => r[1] !== '0');
    return { ...base, lead: 'How each kind of food service is counted. Only paid prasada brings in money; free and sponsored service carry no sales.', columns: [txt('Kind of service'), num('Coupons'), num('Quantity'), num('Money taken')], rows };
  }
  if (kind === 'orders') {
    const orders = new Map<string, Coupon[]>();
    for (const c of inRange) if (c.basket) orders.set(c.basket.orderId, [...(orders.get(c.basket.orderId) ?? []), c]);
    const list = [...orders.values()].sort((a, b) => a[0]!.basket!.orderNumber.localeCompare(b[0]!.basket!.orderNumber));
    return { ...base, lead: 'Each order with several items: one number, one payment, a line for each item.', columns: [txt('Order'), num('Lines'), num('Total'), txt('How paid'), txt('State')],
      rows: list.map(l => [l[0]!.basket!.orderNumber, String(l.length), inr(l[0]!.basket!.totalMinor), l[0]!.payment?.mode ?? 'Free', l.every(c => c.status === l[0]!.status) ? l[0]!.status : 'mixed']) };
  }
  if (kind === 'batches' || kind === 'quality') {
    const list = d.batches.filter(b => between(d, dayOf(b.producedAt))).filter(b => kind === 'batches' || (b.quality && b.quality.status !== 'released'));
    return { ...base, lead: kind === 'batches' ? 'Every batch cooked: how much, who cooked it, who released it, and its best-before time.' : 'Batches that were held, rejected, disposed or are waiting for release.',
      columns: [txt('Batch'), txt('Cooked'), num('Made'), num('Served'), txt('Release'), txt('Released by'), txt('Best before')],
      rows: list.map(b => [b.batchCode, dayOf(b.producedAt), String(b.producedQty), String(b.servedQty), b.quality?.status ?? 'released', b.quality?.verifiedBy ?? '', dayOf(b.bestBefore) + ' ' + new Date(new Date(b.bestBefore).getTime() + 5.5 * 3600e3).toISOString().slice(11, 16)]) };
  }
  if (kind === 'reconciliation') {
    const list = d.batches.filter(b => between(d, dayOf(b.producedAt)));
    const rows = list.map(b => { const r = reconcileBatch(b, d); return [b.batchCode, String(r.produced), String(r.paidServed), String(r.paidAwaiting), String(r.freeServed + r.headcount), String(r.wasted + r.rejected), String(r.available), String(r.unexplained)]; });
    return { ...base, lead: 'Made = paid and served + free and counted + wasted or rejected + still available. Paid coupons not yet collected are shown beside it. Unexplained must be 0.',
      columns: [txt('Batch'), num('Made'), num('Paid, served'), num('Paid, not collected'), num('Free, served'), num('Wasted or rejected'), num('Available'), num('Unexplained')], rows,
      total: ['Total', ...[1, 2, 3, 4, 5, 6, 7].map(i => String(sum(rows, r => Number(r[i]))))] };
  }
  if (kind === 'wastage') {
    const rows = d.batches.flatMap(b => b.wastage.filter(w => between(d, dayOf(w.at))).map(w => [dayOf(w.at), b.batchCode, String(w.quantity), w.reason]));
    return { ...base, lead: 'Food thrown away or disposed, with the reason given.', columns: [txt('Day'), txt('Batch'), num('Quantity'), txt('Reason')], rows, total: ['Total', '', String(sum(rows, r => Number(r[2]))), ''] };
  }
  if (kind === 'shelf') {
    const rows = d.offerings.map(o => [o.name, o.shelfLife ? o.shelfLife.hours + ' hours' : 'Not set', o.shelfLife?.status ?? 'none', o.shelfLife?.reference ?? '']);
    const late = d.batches.filter(b => b.bestBefore < d.generatedAt && b.producedQty - b.servedQty - b.wastedQty > 0);
    return { ...base, lead: `Approved shelf life of each item. ${late.length} batch(es) are past their best-before time with food still in hand.`, columns: [txt('Item'), txt('Shelf life'), txt('State'), txt('Reference')], rows };
  }
  if (kind === 'uncollected') {
    const list = d.coupons.filter(c => c.uncollected && between(d, c.date));
    return { ...base, lead: 'Coupons not collected before the service ended. They are not refunded automatically. The Executive Officer may allow one re-issue.', columns: [txt('Coupon'), txt('Item'), txt('Day'), num('Not collected'), txt('Re-issued as')],
      rows: list.map(c => [c.number, c.offeringName, c.date, String(c.uncollected!.quantity), c.uncollected!.reissued?.number ?? '']), links: list.map(couponLink) };
  }
  if (kind === 'refunds') {
    const list = d.coupons.filter(c => (c.cancelled || c.paymentReversed) && between(d, dayOf((c.paymentReversed ?? c.cancelled!).at)));
    return { ...base, lead: 'Cancelled coupons and payments taken back by the bank or provider, the reason, and the money owed back.', columns: [txt('Coupon'), txt('Item'), txt('Cause'), num('Quantity released'), num('Owed back')],
      rows: list.map(c => [c.number, c.offeringName, c.paymentReversed ? 'Payment reversed' : causeWords[c.cancelled!.cause ?? 'devotee'] ?? '', String((c.paymentReversed ?? c.cancelled!).releasedQuantity), inr(refundMinor(c))]), total: ['Total', '', '', String(sum(list, c => (c.paymentReversed ?? c.cancelled!).releasedQuantity)), inr(sum(list, refundMinor))], links: list.map(couponLink) };
  }
  if (kind === 'closures') {
    const list = slotsIn.filter(s => s.status === 'closed');
    return { ...base, lead: 'Serving times that were closed, and what happened to the coupons.', columns: [txt('Day'), txt('Item'), txt('Time'), num('Coupons cancelled'), num('Owed back')],
      rows: list.map(s => { const cs = d.coupons.filter(c => c.slotId === s.id && c.cancelled); return [s.date, s.offeringName, s.start + '–' + s.end, String(cs.length), inr(sum(cs, refundMinor))]; }) };
  }
  if (kind === 'online') {
    const rows = d.offerings.filter(o => o.charge === 'paid').map(o => [o.name, o.online?.suspended ? 'Suspended' : o.online?.enabled ? 'On' : d.changes.some(c => c.kind === 'online_meal' && c.subject === o.id && (c.status === 'proposed' || c.status === 'eo_approved')) ? 'Waiting for approval' : 'Counter only',
      o.online?.suspended?.reason ?? '', o.online?.decidedAt ? dayOf(o.online.decidedAt) : '']);
    return { ...base, lead: 'Which paid items devotees can buy online. An item is online only after the Executive Officer and the District Commissioner approve it.', columns: [txt('Item'), txt('Online'), txt('Reason if stopped'), txt('Decided on')], rows };
  }
  if (kind === 'compliance') {
    const rows = d.compliance.filter(c => c.status === 'active').map(c => [c.kind, c.number, c.issuingAuthority, c.validTo ?? 'No end date', c.verification]);
    return { ...base, lead: 'What the temple holds as food registration or licence. This register records the papers; it does not certify them.', columns: [txt('Kind'), txt('Number'), txt('Issued by'), txt('Valid until'), txt('Checked')], rows };
  }
  if (kind === 'kitchen') {
    const list = d.entries.filter(e => between(d, e.day));
    return { ...base, lead: 'Who entered the kitchen, why, and who was responsible.', columns: [txt('Day'), txt('Person'), txt('Kind'), txt('Purpose'), txt('Left')], rows: list.map(e => [e.day, e.who, e.whoKind, e.purpose, e.exitedAt ? dayOf(e.exitedAt) : 'Still inside']) };
  }
  if (kind === 'limits') {
    const rows = d.offerings.filter(o => o.dailyLimit).map(o => { const used = sum(slotsIn.filter(s => s.offeringId === o.id && s.date === d.to), s => s.capacity); return [o.name, String(o.dailyLimit), String(used)]; });
    return { ...base, lead: 'Daily limit of each item and the places already offered on the last day of the period.', columns: [txt('Item'), num('Daily limit'), num('Places offered')], rows };
  }
  if (kind === 'exceptions') {
    const rows: string[][] = [];
    for (const b of d.batches) { const r = reconcileBatch(b, d); if (r.unexplained !== 0) rows.push(['Unexplained batch', b.batchCode, String(r.unexplained), 'Kitchen In-Charge', 'Check what was served']);
      if (b.quality?.status === 'pending_release' && Date.parse(d.generatedAt) - Date.parse(b.producedAt) > 2 * 3600e3) rows.push(['Batch waiting for release', b.batchCode, '', 'Quality verifier', 'Release or reject it']);
      if (b.quality?.status === 'held') rows.push(['Batch on hold', b.batchCode, b.quality.holdReason ?? '', 'Executive Officer', 'Record the investigation outcome']); }
    for (const c of d.coupons.filter(c => c.uncollected && !c.uncollected.reissued && c.status !== 'cancelled')) rows.push(['Uncollected coupon', c.number, String(c.uncollected!.quantity), 'Executive Officer', 'Re-issue once, or leave']);
    for (const c of d.compliance.filter(c => c.status === 'active' && c.verification === 'verified' && c.validTo && c.validTo < d.today)) rows.push(['Registration expired', c.number, c.validTo!, 'Food compliance approver', 'Record the renewal']);
    return { ...base, lead: 'Everything that needs a person to act, with who acts and what to do.', columns: [txt('Exception'), txt('Reference'), txt('Detail'), txt('Who acts'), txt('Next step')], rows };
  }
  // ministry
  const paid = inRange.filter(c => c.charge === 'paid'), free = inRange.filter(c => c.charge === 'free');
  const rows: string[][] = [['Serving times', String(slotsIn.length)], ['Meals given on coupons', String(sum(inRange, c => c.fulfilledQuantity))], ['People counted at the door', String(sum(slotsIn, headcountOf))],
    ['Free coupons', String(free.length)], ['Paid coupons', String(paid.length)], ['Money taken', inr(sum(paid, takenMinor))], ['Owed back to devotees', inr(sum(d.coupons.filter(c => c.cancelled && between(d, dayOf(c.cancelled.at))), refundMinor))],
    ['Batches cooked', String(d.batches.filter(b => between(d, dayOf(b.producedAt))).length)], ['Batches held or rejected', String(d.batches.filter(b => b.quality && ['held', 'rejected', 'disposed'].includes(b.quality.status)).length)],
    ['Food registration', d.compliance.some(c => c.status === 'active' && c.verification === 'verified' && (!c.validTo || c.validTo >= d.today)) ? 'Verified and valid' : 'Not valid or not verified']];
  return { ...base, lead: 'A summary for the district office. It has counts and amounts only: no devotee details.', columns: [txt('Measure'), num('Value')], rows };
}

export function foodReportCsv(r: FoodReport, d: Pick<FoodReportData, 'temple' | 'from' | 'to'>) {
  const q = (v: string) => '"' + (/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replaceAll('"', '""') + '"';
  const lines = [[r.title, d.temple.name, d.temple.registryCode, d.from + ' to ' + d.to], r.columns.map(c => c.label), ...r.rows, ...(r.total ? [r.total] : [])];
  return '\ufeff' + lines.map(l => l.map(q).join(',')).join('\r\n') + '\r\n';
}

// Kannada titles, column heads and the common words; names, numbers and amounts stay as they are.
export const foodReportKn: Record<string, string> = {
  'Meals served, by day': 'ದಿನವಾರು ನೀಡಿದ ಊಟ', 'Annadanam headcount': 'ಅನ್ನದಾನ ಜನಸಂಖ್ಯೆ', 'Prasada sales': 'ಪ್ರಸಾದ ಮಾರಾಟ', 'By kind of service': 'ಸೇವೆಯ ಪ್ರಕಾರ', 'Orders': 'ಆರ್ಡರ್‌ಗಳು', 'Batch register': 'ಬ್ಯಾಚ್ ನೋಂದಣಿ',
  'Batch reconciliation': 'ಬ್ಯಾಚ್ ತಾಳೆ', 'Quality releases and holds': 'ಗುಣಮಟ್ಟ ಬಿಡುಗಡೆ ಮತ್ತು ತಡೆ', 'Wastage and disposal': 'ವ್ಯರ್ಥ ಮತ್ತು ವಿಲೇವಾರಿ', 'Shelf life and best before': 'ಬಳಕೆಯ ಅವಧಿ', 'Uncollected coupons': 'ಪಡೆಯದ ಕೂಪನ್‌ಗಳು',
  'Cancellations and refunds': 'ರದ್ದತಿ ಮತ್ತು ಮರುಪಾವತಿ', 'Closed services': 'ಮುಚ್ಚಿದ ಸೇವೆಗಳು', 'Items sold online': 'ಆನ್‌ಲೈನ್ ಮಾರಾಟದ ವಸ್ತುಗಳು', 'Food registration and licences': 'ಆಹಾರ ನೋಂದಣಿ ಮತ್ತು ಪರವಾನಗಿ',
  'Kitchen entry register': 'ಅಡುಗೆಮನೆ ಪ್ರವೇಶ ನೋಂದಣಿ', 'Daily limits and capacity': 'ದೈನಂದಿನ ಮಿತಿ', 'Exceptions': 'ವಿನಾಯಿತಿಗಳು', 'Ministry summary': 'ಸಚಿವಾಲಯ ಸಾರಾಂಶ',
  'Day': 'ದಿನ', 'Item': 'ವಸ್ತು', 'Time': 'ಸಮಯ', 'Batch': 'ಬ್ಯಾಚ್', 'Total': 'ಒಟ್ಟು', 'Sold': 'ಮಾರಾಟ', 'Taken': 'ಸ್ವೀಕರಿಸಿದ್ದು', 'Owed back': 'ಮರುಪಾವತಿ ಬಾಕಿ', 'Net': 'ನಿವ್ವಳ', 'Coupon': 'ಕೂಪನ್', 'Coupons': 'ಕೂಪನ್‌ಗಳು',
  'Quantity': 'ಪ್ರಮಾಣ', 'Made': 'ತಯಾರಿಸಿದ್ದು', 'Served': 'ನೀಡಿದ್ದು', 'Available': 'ಲಭ್ಯ', 'Unexplained': 'ವಿವರಿಸಲಾಗದ್ದು', 'Reason': 'ಕಾರಣ', 'Measure': 'ಅಳತೆ', 'Value': 'ಮೌಲ್ಯ', 'Open': 'ತೆರೆದಿದೆ', 'Closed': 'ಮುಚ್ಚಿದೆ',
  'Number': 'ಸಂಖ್ಯೆ', 'Kind': 'ಪ್ರಕಾರ', 'Person': 'ವ್ಯಕ್ತಿ', 'Purpose': 'ಉದ್ದೇಶ', 'Expected': 'ನಿರೀಕ್ಷಿತ', 'Counted': 'ಎಣಿಸಿದ್ದು', 'Order': 'ಆರ್ಡರ್', 'Lines': 'ಸಾಲುಗಳು', 'Cause': 'ಕಾರಣ', 'Online': 'ಆನ್‌ಲೈನ್',
  // Phase 6 round 3 (found by looking at the Kannada PDFs): column heads that had no Kannada.
  'Best before': 'ಉತ್ತಮ ಬಳಕೆಯ ಅವಧಿ', 'Checked': 'ಪರಿಶೀಲನೆ', 'Cooked': 'ಅಡುಗೆ ಮಾಡಿದ ದಿನ', 'Counted at the door': 'ಬಾಗಿಲಲ್ಲಿ ಎಣಿಸಿದ್ದು', 'Counts entered': 'ದಾಖಲಿಸಿದ ಎಣಿಕೆಗಳು', 'Coupons cancelled': 'ರದ್ದಾದ ಕೂಪನ್‌ಗಳು', 'Coupons not used': 'ಬಳಸದ ಕೂಪನ್‌ಗಳು', 'Daily limit': 'ದೈನಂದಿನ ಮಿತಿ', 'Decided on': 'ತೀರ್ಮಾನಿಸಿದ ದಿನ', 'Detail': 'ವಿವರ', 'Entry': 'ಪ್ರವೇಶ', 'Exception': 'ವಿನಾಯಿತಿ', 'Free, served': 'ಉಚಿತ, ನೀಡಿದ್ದು', 'Given on coupons': 'ಕೂಪನ್ ಮೇಲೆ ನೀಡಿದ್ದು', 'How paid': 'ಪಾವತಿ ವಿಧಾನ', 'Issued by': 'ನೀಡಿದವರು', 'Kind of service': 'ಸೇವೆಯ ಪ್ರಕಾರ', 'Left': 'ನಿರ್ಗಮನ', 'Meal': 'ಊಟ', 'Money taken': 'ಸ್ವೀಕರಿಸಿದ ಹಣ', 'Next step': 'ಮುಂದಿನ ಹೆಜ್ಜೆ', 'Not collected': 'ಪಡೆಯದ್ದು', 'Paid, not collected': 'ಪಾವತಿಸಿದ, ಪಡೆಯದ್ದು', 'Paid, served': 'ಪಾವತಿಸಿದ, ನೀಡಿದ್ದು', 'Places offered': 'ನೀಡಿದ ಸ್ಥಾನಗಳು', 'Quantity released': 'ಬಿಡುಗಡೆಯಾದ ಪ್ರಮಾಣ', 'Re-issued as': 'ಮರು ನೀಡಿದ್ದು', 'Reason if stopped': 'ನಿಲ್ಲಿಸಿದ್ದರೆ ಕಾರಣ', 'Reference': 'ಉಲ್ಲೇಖ', 'Release': 'ಬಿಡುಗಡೆ', 'Released by': 'ಬಿಡುಗಡೆ ಮಾಡಿದವರು', 'Shelf life': 'ಬಳಕೆಯ ಅವಧಿ', 'State': 'ಸ್ಥಿತಿ', 'Valid until': 'ಮಾನ್ಯತೆ ಅವಧಿ', 'Wasted or rejected': 'ವ್ಯರ್ಥ ಅಥವಾ ತಿರಸ್ಕೃತ', 'Who acts': 'ಕ್ರಮ ಕೈಗೊಳ್ಳುವವರು',
  // Words that appear as values in the rows (found on looking at the Kannada PDFs).
  'lunch': 'ಮಧ್ಯಾಹ್ನದ ಊಟ', 'coupon': 'ಕೂಪನ್', 'token': 'ಟೋಕನ್', 'open': 'ತೆರೆದಿದೆ', 'released': 'ಬಿಡುಗಡೆ ಮಾಡಲಾಗಿದೆ', 'held': 'ತಡೆಹಿಡಿಯಲಾಗಿದೆ', 'pending_release': 'ಬಿಡುಗಡೆಗೆ ಕಾಯುತ್ತಿದೆ', 'disposed': 'ವಿಲೇವಾರಿ ಮಾಡಲಾಗಿದೆ', 'rejected': 'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ', 'registration': 'ನೋಂದಣಿ', 'licence': 'ಪರವಾನಗಿ', 'verified': 'ಪರಿಶೀಲಿಸಲಾಗಿದೆ', 'unverified': 'ಪರಿಶೀಲಿಸಿಲ್ಲ', 'approved': 'ಅನುಮೋದಿತ', 'none': 'ಇಲ್ಲ', 'Not set': 'ನಿಗದಿಯಾಗಿಲ್ಲ', 'Free': 'ಉಚಿತ', 'online': 'ಆನ್‌ಲೈನ್', 'cash': 'ನಗದು', 'fulfilled': 'ನೀಡಲಾಗಿದೆ', 'reserved': 'ಕಾಯ್ದಿರಿಸಲಾಗಿದೆ', 'expired': 'ಅವಧಿ ಮುಗಿದಿದೆ', 'cancelled': 'ರದ್ದಾಗಿದೆ', 'mixed': 'ಮಿಶ್ರ', 'partially_fulfilled': 'ಭಾಗಶಃ ನೀಡಲಾಗಿದೆ', 'On': 'ಚಾಲನೆಯಲ್ಲಿದೆ', 'Counter only': 'ಕೌಂಟರ್‌ನಲ್ಲಿ ಮಾತ್ರ', 'Suspended': 'ಸ್ಥಗಿತಗೊಂಡಿದೆ', 'Waiting for approval': 'ಅನುಮೋದನೆಗಾಗಿ ಕಾಯುತ್ತಿದೆ', 'Batch on hold': 'ತಡೆಹಿಡಿದ ಬ್ಯಾಚ್', 'Batch waiting for release': 'ಬಿಡುಗಡೆಗೆ ಕಾಯುತ್ತಿರುವ ಬ್ಯಾಚ್', 'Unexplained batch': 'ವಿವರಿಸಲಾಗದ ಬ್ಯಾಚ್', 'Uncollected coupon': 'ಪಡೆಯದ ಕೂಪನ್', 'Registration expired': 'ನೋಂದಣಿ ಅವಧಿ ಮುಗಿದಿದೆ', 'Executive Officer': 'ಕಾರ್ಯನಿರ್ವಹಣಾಧಿಕಾರಿ', 'Kitchen In-Charge': 'ಅಡುಗೆಮನೆ ಉಸ್ತುವಾರಿ', 'Quality verifier': 'ಗುಣಮಟ್ಟ ಪರಿಶೀಲಕ', 'Food compliance approver': 'ಆಹಾರ ನಿಯಮ ಅನುಮೋದಕ', 'Record the investigation outcome': 'ತನಿಖೆಯ ಫಲಿತಾಂಶವನ್ನು ದಾಖಲಿಸಿ', 'Release or reject it': 'ಬಿಡುಗಡೆ ಮಾಡಿ ಅಥವಾ ತಿರಸ್ಕರಿಸಿ', 'Check what was served': 'ನೀಡಿದ್ದನ್ನು ಪರಿಶೀಲಿಸಿ', 'Re-issue once, or leave': 'ಒಮ್ಮೆ ಮರು ನೀಡಿ, ಅಥವಾ ಬಿಡಿ', 'Record the renewal': 'ನವೀಕರಣವನ್ನು ದಾಖಲಿಸಿ', 'Free Annadanam': 'ಉಚಿತ ಅನ್ನದಾನ', 'Free prasada': 'ಉಚಿತ ಪ್ರಸಾದ', 'Sponsored Annadanam': 'ಪ್ರಾಯೋಜಿತ ಅನ್ನದಾನ', 'Paid prasada': 'ಪಾವತಿ ಪ್ರಸಾದ', 'Part of a seva': 'ಸೇವೆಯ ಭಾಗ', 'Given free (approved concession)': 'ಉಚಿತವಾಗಿ ನೀಡಿದ್ದು (ಅನುಮೋದಿತ ರಿಯಾಯಿತಿ)', 'Devotee asked': 'ಭಕ್ತರು ಕೇಳಿದ್ದು', 'Temple could not supply': 'ದೇವಾಲಯ ಒದಗಿಸಲಾಗಲಿಲ್ಲ', 'Suspect batch': 'ಸಂಶಯಾಸ್ಪದ ಬ್ಯಾಚ್', 'Paid twice': 'ಎರಡು ಬಾರಿ ಪಾವತಿ', 'Payment reversed': 'ಪಾವತಿ ಹಿಂಪಡೆಯಲಾಗಿದೆ', 'Still inside': 'ಇನ್ನೂ ಒಳಗಿದ್ದಾರೆ', 'Serving times': 'ಊಟದ ಸಮಯಗಳು', 'Meals given on coupons': 'ಕೂಪನ್ ಮೇಲೆ ನೀಡಿದ ಊಟ', 'People counted at the door': 'ಬಾಗಿಲಲ್ಲಿ ಎಣಿಸಿದ ಜನರು', 'Free coupons': 'ಉಚಿತ ಕೂಪನ್‌ಗಳು', 'Paid coupons': 'ಪಾವತಿ ಕೂಪನ್‌ಗಳು', 'Owed back to devotees': 'ಭಕ್ತರಿಗೆ ಮರುಪಾವತಿ ಬಾಕಿ', 'Batches cooked': 'ತಯಾರಿಸಿದ ಬ್ಯಾಚ್‌ಗಳು', 'Batches held or rejected': 'ತಡೆ ಅಥವಾ ತಿರಸ್ಕೃತ ಬ್ಯಾಚ್‌ಗಳು', 'Food registration': 'ಆಹಾರ ನೋಂದಣಿ', 'Verified and valid': 'ಪರಿಶೀಲಿತ ಮತ್ತು ಮಾನ್ಯ', 'Not valid or not verified': 'ಮಾನ್ಯವಲ್ಲ ಅಥವಾ ಪರಿಶೀಲಿಸಿಲ್ಲ',
  'visitor': 'ಸಂದರ್ಶಕ', 'employee': 'ನೌಕರ',
};
const knOf = (s: string) => foodReportKn[s] ?? s.replace(/^(\d+) hours$/, '$1 ಗಂಟೆಗಳು');
export function translateFoodReport(r: FoodReport): FoodReport {
  return { ...r, title: knOf(r.title), columns: r.columns.map(c => ({ ...c, label: knOf(c.label) })), rows: r.rows.map(row => row.map(knOf)), ...(r.total ? { total: r.total.map(knOf) } : {}),
    lead: 'ಈ ವರದಿಯು ದೇವಾಲಯದ ದಾಖಲೆಗಳಿಂದ ಮಾತ್ರ ತಯಾರಾಗಿದೆ. ಭಕ್ತರ ಹೆಸರು ಮತ್ತು ಫೋನ್ ಸಂಖ್ಯೆಗಳನ್ನು ಸೇರಿಸಲಾಗಿಲ್ಲ.', note: 'ಮೊತ್ತಗಳು ರೂಪಾಯಿಗಳಲ್ಲಿ.', empty: 'ಈ ಅವಧಿಗೆ ತೋರಿಸಲು ಏನೂ ಇಲ್ಲ.' };
}

// Dashboard line for one temple: what the Executive Officer (or the District Commissioner, one line per temple) must look at today. Every exception names who acts.
export type FoodDash = { id: string; name: string; servedToday: number; countedToday: number; soldTodayMinor: number; owedBackMinor: number; batchesWaiting: number; batchesHeld: number; uncollected: number; unexplained: number;
  registration: string; waitingEo: number; waitingDc: number; exceptions: { text: string; who: string; next: string; link?: string }[] };
export function buildFoodDash(d: FoodReportData): FoodDash {
  const todaySlots = d.slots.filter(s => s.date === d.today), todayCoupons = d.coupons.filter(c => c.date === d.today);
  const rec = d.batches.map(b => ({ b, r: reconcileBatch(b, d) }));
  const reg = d.compliance.some(c => c.status === 'active' && c.verification === 'verified' && (!c.validTo || c.validTo >= d.today)) ? 'valid' : d.compliance.length ? 'expired or unverified' : 'missing';
  const waitingEo = d.changes.filter(c => c.kind === 'online_meal' && c.status === 'proposed').length, waitingDc = d.changes.filter(c => c.kind === 'online_meal' && c.status === 'eo_approved').length;
  const exceptions: FoodDash['exceptions'] = buildFoodReport('exceptions', d).rows.map(r => ({ text: `${r[0]}: ${r[1]}`, who: r[3]!, next: r[4]! }));
  if (waitingEo) exceptions.push({ text: `${waitingEo} online-sale ask(s) wait for the Executive Officer`, who: 'Executive Officer', next: 'Decide on the governance page', link: '/temple/accommodation/governance' });
  if (waitingDc) exceptions.push({ text: `${waitingDc} online-sale ask(s) wait for the District Commissioner`, who: 'District Commissioner', next: 'Decide on the Ministry page' });
  return { id: d.temple.registryCode, name: d.temple.name, servedToday: sum(todayCoupons, c => c.fulfilledQuantity), countedToday: sum(todaySlots, headcountOf), soldTodayMinor: sum(todayCoupons.filter(c => c.charge === 'paid'), takenMinor),
    owedBackMinor: sum(d.coupons.filter(c => c.cancelled && dayOf(c.cancelled.at) === d.today), refundMinor), batchesWaiting: d.batches.filter(b => b.quality?.status === 'pending_release').length, batchesHeld: d.batches.filter(b => b.quality?.status === 'held').length,
    uncollected: d.coupons.filter(c => c.uncollected && !c.uncollected.reissued && c.status !== 'cancelled').length, unexplained: sum(rec, x => Math.abs(x.r.unexplained)), registration: reg, waitingEo, waitingDc, exceptions };
}

// The dashboard as HTML, one card per temple (the Executive Officer sees one; the District Commissioner sees one for each temple in the district).
export function foodDashHtml(temples: FoodDash[]): string {
  const money = (m: number) => '₹' + (m / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return temples.map(t => `<section class="card" data-food-dash="${escapeHtml(t.id)}"><h2>${escapeHtml(t.name)}</h2><dl class="facts"><dt>Meals given on coupons today</dt><dd data-food-served>${t.servedToday}</dd><dt>People counted at the door today</dt><dd>${t.countedToday}</dd>` +
    `<dt>Prasada sold today</dt><dd>${money(t.soldTodayMinor)}</dd><dt>Owed back today</dt><dd>${money(t.owedBackMinor)}</dd><dt>Batches waiting for release</dt><dd>${t.batchesWaiting}</dd><dt>Batches on hold</dt><dd>${t.batchesHeld}</dd>` +
    `<dt>Uncollected coupons</dt><dd>${t.uncollected}</dd><dt>Unexplained batch quantity</dt><dd data-food-unexplained>${t.unexplained}</dd><dt>Food registration</dt><dd>${escapeHtml(t.registration)}</dd></dl>` +
    (t.exceptions.length ? `<h3>Needs a person</h3><ul data-food-exceptions>${t.exceptions.map(x => `<li>${x.link ? `<a href="${escapeHtml(x.link)}">${escapeHtml(x.text)}</a>` : escapeHtml(x.text)} <span class="muted">Who: ${escapeHtml(x.who)}. Next: ${escapeHtml(x.next)}.</span></li>`).join('')}</ul>` : '<p class="muted" data-food-clear>Nothing needs a person today.</p>') + '</section>').join('');
}
