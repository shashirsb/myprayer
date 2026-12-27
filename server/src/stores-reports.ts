// Procurement and Stores reports (Red Team Phase 7): twenty read-only reports built from the temple's own requests, orders, receipts, stock lots, issues, movements, disposals and invoices.
// Same shape as the food and accommodation reports (one page, one CSV, one A4 print). Supplier bank details are never read: vendors are shown by name and number only.
import { escapeHtml } from './drawer.ts';
import { valuate } from './stores-valuation.ts';
import type { GoodsReceipt, MaterialRequest, ProcBudget, ProcIndent, ProcInvoice, ProcOrder, ProcQuote, PurchaseRequest, StoreDisposal, StoreIssue, StoreItem, StoreMovement, StoreOpeningBalance, StoresLot, TenderVendor } from './hospitality-store.ts';

export const storesReportKinds = [
  ['requisitions', 'Requisition register'], ['approvals', 'Purchase approvals'], ['budget', 'Budget and commitment'], ['vendors', 'Vendor register'], ['quotations', 'Quotation comparison'],
  ['orders', 'Purchase order register'], ['outstanding', 'Outstanding orders'], ['receipts', 'Goods received'], ['items', 'Item stock register'], ['movements', 'Stock movement'],
  ['locations', 'Stock by location'], ['expiry', 'Batch and expiry'], ['reorder', 'Reorder'], ['consumption', 'Consumption by department'], ['kitchen', 'Kitchen issue reconciliation'],
  ['stocktake', 'Physical stock count'], ['disposal', 'Damage and disposal'], ['invoices', 'Supplier invoice reconciliation'], ['expenditure', 'Procurement expenditure'], ['valuation', 'Stock valuation'], ['ministry', 'Ministry oversight'],
] as const;
export type StoresReportKind = typeof storesReportKinds[number][0];
export const isStoresReportKind = (k: string | null): k is StoresReportKind => storesReportKinds.some(x => x[0] === k);

export type StoresReportData = {
  temple: { name: string; registryCode: string }; from: string; to: string; generatedAt: string; today: string;
  requests: PurchaseRequest[]; receipts: GoodsReceipt[]; lots: StoresLot[]; issues: StoreIssue[]; movements: StoreMovement[]; items: StoreItem[]; materials: MaterialRequest[]; disposals: StoreDisposal[];
  openings: StoreOpeningBalance[]; budgets: ProcBudget[]; indents: ProcIndent[]; quotes: ProcQuote[]; orders: ProcOrder[]; invoices: ProcInvoice[]; vendors: TenderVendor[]; truncated?: boolean;
};
export type StoresReport = { kind: StoresReportKind; title: string; lead: string; columns: { label: string; num?: boolean }[]; rows: string[][]; total?: string[]; note: string; empty: string; links?: (string | undefined)[] };

const inr = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (label: string) => ({ label, num: true });
const txt = (label: string) => ({ label });
const sum = <T>(l: T[], f: (x: T) => number) => l.reduce((s, x) => s + f(x), 0);
const dayOf = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const inPeriod = (d: StoresReportData, iso: string) => { const x = dayOf(iso); return x >= d.from && x <= d.to; };
const words = (s: string) => s.replaceAll('_', ' ');
const n0 = (v: number) => String(v);
const lotNumber = (l: StoresLot) => l.supplierLot;

export function buildStoresReport(kind: StoresReportKind, d: StoresReportData): StoresReport {
  const title = storesReportKinds.find(k => k[0] === kind)![1];
  const base = { kind, title, note: 'Counts and amounts come from the temple\'s own records for the period shown. Values are provisional (weighted average, whole paise); a cost that is not known is shown as "not available".', empty: 'Nothing was recorded in this period.' };
  const rep = (lead: string, columns: StoresReport['columns'], rows: string[][], extra: Partial<StoresReport> = {}): StoresReport => ({ ...base, lead, columns, rows, ...extra });
  switch (kind) {
    case 'requisitions': {
      const l = d.requests.filter(r => inPeriod(d, r.requestedAt));
      return rep('Every purchase request raised in the period, whoever raised it.', [txt('Number'), txt('Item'), txt('Unit'), num('Quantity'), txt('Needed by'), txt('Department'), txt('Status'), txt('Raised by')], l.map(r => [r.number, r.ingredientName, r.unit, n0(r.quantity), r.requiredBy, r.department ?? 'kitchen', words(r.status), r.requestedBy]));
    }
    case 'approvals': {
      const l = d.requests.filter(r => r.decision && inPeriod(d, r.decision.at));
      return rep('Decisions on purchase requests, with who decided and the authority reference recorded.', [txt('Number'), txt('Item'), txt('Decision'), txt('Decided by'), txt('Authority reference'), txt('Reason')], l.map(r => [r.number, r.ingredientName, r.decision!.outcome, r.decision!.by, r.decision!.authorityReference, r.decision!.reason]));
    }
    case 'budget': {
      const l = d.budgets;
      return rep('Each budget head: what was allotted, what is committed to approved orders and what has been spent.', [txt('Budget'), txt('Head'), txt('Year'), num('Allotted'), num('Committed'), num('Spent'), num('Free'), txt('Status')],
        l.map(b => [b.number, b.head, b.fiscalYear, inr(b.allottedMinor), inr(b.committedMinor), inr(b.spentMinor), inr(b.allottedMinor - b.committedMinor - b.spentMinor), words(b.status)]),
        { total: ['Total', '', '', inr(sum(l, b => b.allottedMinor)), inr(sum(l, b => b.committedMinor)), inr(sum(l, b => b.spentMinor)), inr(sum(l, b => b.allottedMinor - b.committedMinor - b.spentMinor)), ''] });
    }
    case 'vendors': {
      return rep('Suppliers known to the temple. Bank details are never shown on a report.', [txt('Number'), txt('Name'), txt('Registration'), txt('City'), txt('Status'), txt('Barred until')],
        d.vendors.map(v => [v.number, v.name, v.registrationRef, v.city, words(v.status), v.debarment && !v.debarment.liftedAt && v.debarment.until >= d.today ? v.debarment.until : '']));
    }
    case 'quotations': {
      const l = d.quotes.filter(q => inPeriod(d, q.recordedAt)).sort((a, b) => a.indentNumber.localeCompare(b.indentNumber) || a.netMinor - b.netMinor);
      const lowest = new Map<string, number>(); for (const q of l) lowest.set(q.indentId, Math.min(lowest.get(q.indentId) ?? Infinity, q.netMinor));
      return rep('Quotations received for each indent, lowest first. A comparison of quotations is not a formal tender.', [txt('Indent'), txt('Vendor'), txt('Quotation'), txt('Valid until'), num('Total'), txt('Lowest')],
        l.map(q => [q.indentNumber, q.vendorName, q.quoteRef, q.validUntil, inr(q.netMinor), lowest.get(q.indentId) === q.netMinor ? 'Yes' : 'No']));
    }
    case 'orders': {
      const l = d.orders.filter(o => inPeriod(d, o.preparedAt));
      return rep('Purchase orders prepared in the period.', [txt('Number'), txt('Vendor'), txt('Budget'), txt('Basis'), num('Net'), num('Tax'), num('Total'), txt('Status')],
        l.map(o => [o.number, o.vendorName, o.budgetHead, o.source.kind === 'quotes' ? 'Quotations' : o.source.kind === 'tender' ? 'Tender' : 'Rate contract', inr(o.netMinor), inr(o.taxMinor), inr(o.grossMinor), words(o.status)]),
        { total: ['Total', '', '', '', inr(sum(l, o => o.netMinor)), inr(sum(l, o => o.taxMinor)), inr(sum(l, o => o.grossMinor)), ''] });
    }
    case 'outstanding': {
      const rows: string[][] = [];
      for (const o of d.orders.filter(x => x.status === 'approved')) for (const ln of o.lines) { const left = ln.quantity - ln.acceptedQty; if (left > 0) rows.push([o.number, o.vendorName, ln.name, ln.unit, n0(ln.quantity), n0(ln.acceptedQty), n0(left)]); }
      return rep('Approved orders that have not been received in full.', [txt('Order'), txt('Vendor'), txt('Item'), txt('Unit'), num('Ordered'), num('Received'), num('Still to come')], rows);
    }
    case 'receipts': {
      const l = d.receipts.filter(r => inPeriod(d, r.receivedAt));
      return rep('Every delivery counted in, with what was accepted and rejected and whether a second person has counted it.', [txt('Number'), txt('Item'), txt('Supplier'), txt('Batch'), num('Received'), num('Accepted'), num('Rejected'), txt('Counted by a second person')],
        l.map(r => [r.number, r.ingredientName, r.supplier, r.supplierLot, n0(r.receivedQty), n0(r.acceptedQty), n0(r.rejectedQty), r.verification ? words(r.verification.status) : 'not required']),
        { total: ['Total', '', '', '', n0(sum(l, r => r.receivedQty)), n0(sum(l, r => r.acceptedQty)), n0(sum(l, r => r.rejectedQty)), ''] });
    }
    case 'items': {
      const rows = byItem(d).map(x => [x.name, x.unit, n0(x.physical), n0(x.reserved), n0(x.quarantined), n0(x.available)]);
      return rep('Each item: what is physically held, what is set aside for kitchen requests, what is held back until counted, and what is free to issue.', [txt('Item'), txt('Unit'), num('Physical'), num('Reserved'), num('Held back'), num('Available')], rows);
    }
    case 'valuation': {
      const v = valuate(d); const inrp = (m: number) => inr(m);
      const rows = v.rows.map(r => [r.item, r.unit, n0(r.onHand), n0(r.knownQty), n0(r.unknownQty), r.knownQty ? inrp(r.avgCostMinor) : 'not available', inrp(r.valueMinor), inrp(r.writtenOffMinor), r.incomplete ? 'Incomplete: cost not known for part of the stock' : 'Complete']);
      return rep('Provisional value of stock by weighted-average cost in whole paise. Stock whose cost is not known is counted but never valued at zero; the line says it is incomplete until an authorised cost is recorded.', [txt('Item'), txt('Unit'), num('On hand'), num('Cost known'), num('Cost not known'), num('Average cost'), num('Value'), num('Written off'), txt('Valuation')], rows,
        { total: ['Total', '', '', '', '', '', inrp(v.totalValueMinor), inrp(sum(v.rows, r => r.writtenOffMinor)), v.incomplete ? 'Incomplete' : 'Complete'] });
    }
    case 'movements': {
      const rows: { at: string; r: string[] }[] = [];
      for (const r of d.receipts) if (r.acceptedQty > 0 && inPeriod(d, r.receivedAt)) rows.push({ at: r.receivedAt, r: [dayOf(r.receivedAt), 'Received', r.ingredientName, r.supplierLot, '+' + r.acceptedQty, r.number] });
      for (const i of d.issues) if (inPeriod(d, i.issuedAt)) rows.push({ at: i.issuedAt, r: [dayOf(i.issuedAt), i.destination === 'kitchen' ? 'Issued to the kitchen' : 'Handed out', i.ingredientName, i.supplierLot, '-' + i.quantity, i.number] });
      for (const m of d.movements) if (inPeriod(d, m.at)) rows.push({ at: m.at, r: [dayOf(m.at), words(m.type), m.ingredientName, m.supplierLot, String(m.type === 'count' ? m.deltaQty ?? 0 : m.quantity), m.number] });
      for (const x of d.disposals) if (x.status === 'approved' && x.decision && inPeriod(d, x.decision.at)) rows.push({ at: x.decision.at, r: [dayOf(x.decision.at), 'Written off (' + x.kind + ')', x.ingredientName, x.supplierLot, '-' + x.quantity, x.number] });
      return rep('Every movement of stock in the period, oldest first.', [txt('Day'), txt('Movement'), txt('Item'), txt('Batch'), num('Quantity'), txt('Document')], rows.sort((a, b) => a.at.localeCompare(b.at)).map(x => x.r));
    }
    case 'locations': {
      const rows: string[][] = [];
      for (const l of d.lots) { const loc = l.locations ?? (l.onHand ? { main: l.onHand - (l.inTransitQty ?? 0) } : {}); for (const [k, q] of Object.entries(loc)) if (q) rows.push([k, l.ingredientName, lotNumber(l), l.unit, n0(q)]); if (l.inTransitQty) rows.push(['in transit', l.ingredientName, lotNumber(l), l.unit, n0(l.inTransitQty)]); }
      return rep('Stock by store location, including what is on its way between locations.', [txt('Location'), txt('Item'), txt('Batch'), txt('Unit'), num('Quantity')], rows.sort((a, b) => a[0]!.localeCompare(b[0]!) || a[1]!.localeCompare(b[1]!)));
    }
    case 'expiry': {
      const rows = d.lots.filter(l => l.onHand > 0 && l.expiresOn).sort((a, b) => a.expiresOn!.localeCompare(b.expiresOn!)).map(l => [l.ingredientName, lotNumber(l), l.expiresOn!, l.expiresOn! < d.today ? 'Expired' : days(d.today, l.expiresOn!) <= 30 ? 'Within 30 days' : 'In date', n0(l.onHand), l.unit]);
      return rep('Stock that has a best-before date, soonest first. Expired stock must be written off, not issued.', [txt('Item'), txt('Batch'), txt('Best before'), txt('State'), num('On hand'), txt('Unit')], rows);
    }
    case 'reorder': {
      const rows = d.items.filter(i => i.status === 'active' && i.minQty).map(i => { const have = byItem(d).find(x => x.id === i.ingredientId || x.name === i.nameEn); const avail = have?.available ?? 0; return { i, avail }; }).filter(x => x.avail <= x.i.minQty!)
        .map(x => [x.i.nameEn, x.i.baseUnit, n0(x.avail), n0(x.i.minQty!), n0(x.i.reorderQty ?? 0)]);
      return rep('Items whose available quantity is at or below the minimum the temple set.', [txt('Item'), txt('Unit'), num('Available'), num('Minimum'), num('Suggested order')], rows);
    }
    case 'consumption': {
      const m = new Map<string, number>();
      for (const i of d.issues.filter(x => inPeriod(d, x.issuedAt))) { const k = (i.destination === 'kitchen' ? 'Kitchen' : i.handedTo ?? 'Hand-out') + '|' + i.ingredientName + '|' + i.unit; m.set(k, (m.get(k) ?? 0) + i.quantity); }
      return rep('What each department took from stores in the period.', [txt('Department'), txt('Item'), txt('Unit'), num('Quantity')], [...m].sort().map(([k, q]) => [...k.split('|'), n0(q)]));
    }
    case 'kitchen': {
      const rows = d.materials.filter(r => inPeriod(d, r.requestedAt)).flatMap(r => r.lines.map(ln => [r.number, r.offeringName, ln.ingredientName, n0(ln.required), n0(ln.issuedQty), n0(ln.returnedQty), n0(ln.wasteQty), n0(ln.issuedQty - ln.returnedQty - ln.wasteQty)]));
      return rep('For each kitchen material request: what was needed, issued, returned and wasted, and what was used or is still with the kitchen.', [txt('Request'), txt('Item made'), txt('Ingredient'), num('Needed'), num('Issued'), num('Returned'), num('Wasted'), num('Used or remaining')], rows);
    }
    case 'stocktake': {
      const l = d.movements.filter(m => m.type === 'count' && inPeriod(d, m.at));
      return rep('Physical counts: the book balance, what was counted and the difference. A difference is applied only when a different person approves it.', [txt('Number'), txt('Item'), txt('Location'), num('Book'), num('Counted'), num('Difference'), txt('Status')],
        l.map(m => [m.number, m.ingredientName, m.location, n0(m.bookQty ?? 0), n0(m.countedQty ?? 0), n0(m.deltaQty ?? 0), words(m.status)]));
    }
    case 'disposal': {
      const l = d.disposals.filter(x => inPeriod(d, x.proposedAt));
      return rep('Damage, expiry write-off, loss and disposal, with the approval.', [txt('Number'), txt('Item'), txt('Kind'), num('Quantity'), txt('Reason'), txt('Status'), txt('Decided by')], l.map(x => [x.number, x.ingredientName, x.kind, n0(x.quantity), x.reason, x.status, x.decision?.by ?? '']));
    }
    case 'invoices': {
      const l = d.invoices.filter(i => inPeriod(d, i.recordedAt));
      return rep('Supplier invoices checked against the order and what was received.', [txt('Number'), txt('Order'), txt('Vendor'), txt('Their invoice'), num('Total'), txt('Match'), txt('Status')],
        l.map(i => [i.number, i.orderNumber, i.vendorName, i.vendorInvoiceRef, inr(i.grossMinor), i.exceptions.length ? i.exceptions.map(words).join(', ') : 'Matched', words(i.status)]), { total: ['Total', '', '', '', inr(sum(l, i => i.grossMinor)), '', ''] });
    }
    case 'expenditure': {
      const m = new Map<string, number>(); for (const o of d.orders.filter(x => x.status !== 'rejected' && inPeriod(d, x.preparedAt))) m.set(o.budgetHead, (m.get(o.budgetHead) ?? 0) + o.invoicedMinor);
      const rows = [...m].sort().map(([k, v]) => [k, inr(v)]);
      return rep('Invoiced spend by budget head. No payment is made from this system.', [txt('Budget head'), num('Invoiced')], rows, { total: ['Total', inr(sum([...m.values()], x => x))] });
    }
    case 'ministry': {
      const rows: string[][] = [['Purchase requests raised', n0(d.requests.filter(r => inPeriod(d, r.requestedAt)).length)], ['Purchase orders', n0(d.orders.filter(o => inPeriod(d, o.preparedAt)).length)], ['Order value', inr(sum(d.orders.filter(o => o.status === 'approved' && inPeriod(d, o.preparedAt)), o => o.grossMinor))],
        ['Deliveries counted in', n0(d.receipts.filter(r => inPeriod(d, r.receivedAt)).length)], ['Deliveries waiting for a second count', n0(d.receipts.filter(r => r.verification?.status === 'pending').length)], ['Invoices with a mismatch', n0(d.invoices.filter(i => i.exceptions.length).length)],
        ['Stock written off', n0(sum(d.disposals.filter(x => x.status === 'approved' && x.decision && inPeriod(d, x.decision.at)), x => x.quantity))], ['Stock past its best-before date', n0(d.lots.filter(l => l.onHand > 0 && l.expiresOn && l.expiresOn < d.today).length)],
        ['Kitchen stock brought under stores', n0(d.openings.length)]];
      return rep('A summary for the district office: counts and amounts only, no supplier bank details and no personal data.', [txt('Measure'), num('Value')], rows);
    }
  }
}
const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400e3);

// One row per item, derived from the lots: physical = stores on hand; reserved = set aside for kitchen requests; held back = counted-in but not yet verified; available = what can be issued.
export function byItem(d: Pick<StoresReportData, 'lots' | 'items'>) {
  const m = new Map<string, { id: string; name: string; unit: string; physical: number; reserved: number; quarantined: number; available: number }>();
  for (const l of d.lots) { const x = m.get(l.ingredientId) ?? { id: l.ingredientId, name: l.ingredientName, unit: l.unit, physical: 0, reserved: 0, quarantined: 0, available: 0 };
    const held = (l.unverifiedQty ?? 0) + (l.qc?.status === 'held' || l.qc?.status === 'failed' ? l.onHand : 0), res = l.reservedQty ?? 0;
    x.physical += l.onHand; x.reserved += res; x.quarantined += Math.min(l.onHand, held); x.available += Math.max(0, l.onHand - res - Math.min(l.onHand, held)); m.set(l.ingredientId, x); }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function storesReportCsv(r: StoresReport, d: Pick<StoresReportData, 'temple' | 'from' | 'to'>) {
  const q = (v: string) => '"' + (/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replaceAll('"', '""') + '"';
  const lines = [[r.title, d.temple.name, d.temple.registryCode, d.from + ' to ' + d.to], r.columns.map(c => c.label), ...r.rows, ...(r.total ? [r.total] : [])];
  return '\ufeff' + lines.map(l => l.map(q).join(',')).join('\r\n') + '\r\n';
}

export const storesReportKn: Record<string, string> = {
  'Requisition register': 'ಖರೀದಿ ಕೋರಿಕೆ ನೋಂದಣಿ', 'Purchase approvals': 'ಖರೀದಿ ಅನುಮೋದನೆಗಳು', 'Budget and commitment': 'ಬಜೆಟ್ ಮತ್ತು ಬದ್ಧತೆ', 'Vendor register': 'ಪೂರೈಕೆದಾರರ ನೋಂದಣಿ', 'Quotation comparison': 'ದರಪಟ್ಟಿ ಹೋಲಿಕೆ',
  'Purchase order register': 'ಖರೀದಿ ಆದೇಶ ನೋಂದಣಿ', 'Outstanding orders': 'ಬಾಕಿ ಆದೇಶಗಳು', 'Goods received': 'ಸ್ವೀಕರಿಸಿದ ಸರಕು', 'Stock valuation': 'ಸ್ಟಾಕ್ ಮೌಲ್ಯಮಾಪನ', 'Written off': 'ಬರೆದು ಹಾಕಿದ್ದು', 'Average cost': 'ಸರಾಸರಿ ವೆಚ್ಚ', 'Valuation': 'ಮೌಲ್ಯಮಾಪನ', 'Complete': 'ಪೂರ್ಣ', 'Incomplete': 'ಅಪೂರ್ಣ', 'Cost known': 'ವೆಚ್ಚ ತಿಳಿದಿದೆ', 'Cost not known': 'ವೆಚ್ಚ ತಿಳಿದಿಲ್ಲ', 'not available': 'ಲಭ್ಯವಿಲ್ಲ', 'Incomplete: cost not known for part of the stock': 'ಅಪೂರ್ಣ: ಸ್ಟಾಕ್‌ನ ಒಂದು ಭಾಗದ ವೆಚ್ಚ ತಿಳಿದಿಲ್ಲ', 'Item stock register': 'ವಸ್ತುವಾರು ದಾಸ್ತಾನು', 'Stock movement': 'ದಾಸ್ತಾನು ಚಲನೆ',
  'Stock by location': 'ಸ್ಥಳವಾರು ದಾಸ್ತಾನು', 'Batch and expiry': 'ಬ್ಯಾಚ್ ಮತ್ತು ಅವಧಿ ಮುಕ್ತಾಯ', 'Reorder': 'ಮರು ಆದೇಶ', 'Consumption by department': 'ವಿಭಾಗವಾರು ಬಳಕೆ', 'Kitchen issue reconciliation': 'ಅಡುಗೆಮನೆ ವಿತರಣೆ ತಾಳೆ',
  'Physical stock count': 'ದಾಸ್ತಾನು ಎಣಿಕೆ', 'Damage and disposal': 'ಹಾನಿ ಮತ್ತು ವಿಲೇವಾರಿ', 'Supplier invoice reconciliation': 'ಪೂರೈಕೆದಾರ ಬಿಲ್ ತಾಳೆ', 'Procurement expenditure': 'ಖರೀದಿ ವೆಚ್ಚ', 'Ministry oversight': 'ಸಚಿವಾಲಯ ಮೇಲ್ವಿಚಾರಣೆ',
  'Number': 'ಸಂಖ್ಯೆ', 'Item': 'ವಸ್ತು', 'Unit': 'ಮಾನ', 'Quantity': 'ಪ್ರಮಾಣ', 'Needed by': 'ಬೇಕಾದ ದಿನ', 'Status': 'ಸ್ಥಿತಿ', 'Raised by': 'ಕೋರಿದವರು', 'Decision': 'ನಿರ್ಧಾರ', 'Decided by': 'ನಿರ್ಧರಿಸಿದವರು',
  'Authority reference': 'ಅಧಿಕಾರ ಉಲ್ಲೇಖ', 'Reason': 'ಕಾರಣ', 'Budget': 'ಬಜೆಟ್', 'Head': 'ಶೀರ್ಷಿಕೆ', 'Year': 'ವರ್ಷ', 'Allotted': 'ಹಂಚಿಕೆ', 'Committed': 'ಬದ್ಧ', 'Spent': 'ವೆಚ್ಚ', 'Free': 'ಉಳಿದ', 'Total': 'ಒಟ್ಟು',
  'Name': 'ಹೆಸರು', 'Registration': 'ನೋಂದಣಿ', 'City': 'ನಗರ', 'Barred until': 'ನಿಷೇಧ ಅವಧಿ', 'Indent': 'ಬೇಡಿಕೆ', 'Vendor': 'ಪೂರೈಕೆದಾರ', 'Quotation': 'ದರಪಟ್ಟಿ', 'Valid until': 'ಮಾನ್ಯತೆ', 'Lowest': 'ಕನಿಷ್ಠ',
  'Basis': 'ಆಧಾರ', 'Net': 'ನಿವ್ವಳ', 'Tax': 'ತೆರಿಗೆ', 'Order': 'ಆದೇಶ', 'Ordered': 'ಆದೇಶಿಸಿದ್ದು', 'Received': 'ಸ್ವೀಕರಿಸಿದ್ದು', 'Still to come': 'ಬರಬೇಕಾದದ್ದು', 'Supplier': 'ಪೂರೈಕೆದಾರ', 'Batch': 'ಬ್ಯಾಚ್',
  'Accepted': 'ಒಪ್ಪಿದ್ದು', 'Rejected': 'ತಿರಸ್ಕೃತ', 'Counted by a second person': 'ಎರಡನೇ ವ್ಯಕ್ತಿ ಎಣಿಕೆ', 'Physical': 'ಭೌತಿಕ', 'Reserved': 'ಕಾಯ್ದಿರಿಸಿದ್ದು', 'Held back': 'ತಡೆಹಿಡಿದದ್ದು', 'Available': 'ಲಭ್ಯ',
  'Day': 'ದಿನ', 'Movement': 'ಚಲನೆ', 'Document': 'ದಾಖಲೆ', 'Location': 'ಸ್ಥಳ', 'Best before': 'ಉತ್ತಮ ಬಳಕೆಯ ಅವಧಿ', 'State': 'ಸ್ಥಿತಿ', 'On hand': 'ಕೈಯಲ್ಲಿರುವುದು', 'Minimum': 'ಕನಿಷ್ಠ', 'Suggested order': 'ಸೂಚಿತ ಆದೇಶ',
  'Department': 'ವಿಭಾಗ', 'Request': 'ಕೋರಿಕೆ', 'Item made': 'ತಯಾರಿಸಿದ ವಸ್ತು', 'Ingredient': 'ಪದಾರ್ಥ', 'Needed': 'ಬೇಕಾದದ್ದು', 'Issued': 'ವಿತರಿಸಿದ್ದು', 'Returned': 'ಹಿಂತಿರುಗಿದ್ದು', 'Wasted': 'ವ್ಯರ್ಥ',
  'Used or remaining': 'ಬಳಸಿದ್ದು ಅಥವಾ ಉಳಿದದ್ದು', 'Book': 'ಪುಸ್ತಕ', 'Counted': 'ಎಣಿಸಿದ್ದು', 'Difference': 'ವ್ಯತ್ಯಾಸ', 'Kind': 'ಪ್ರಕಾರ', 'Their invoice': 'ಅವರ ಬಿಲ್', 'Match': 'ತಾಳೆ', 'Budget head': 'ಬಜೆಟ್ ಶೀರ್ಷಿಕೆ',
  'Invoiced': 'ಬಿಲ್ ಮಾಡಿದ್ದು', 'Measure': 'ಅಳತೆ', 'Value': 'ಮೌಲ್ಯ', 'Yes': 'ಹೌದು', 'No': 'ಇಲ್ಲ', 'Issued to the kitchen': 'ಅಡುಗೆಮನೆಗೆ ವಿತರಣೆ', 'Handed out': 'ಹಸ್ತಾಂತರ', 'Kitchen': 'ಅಡುಗೆಮನೆ',
  'approved': 'ಅನುಮೋದಿತ', 'rejected': 'ತಿರಸ್ಕೃತ', 'pending': 'ಬಾಕಿ', 'received': 'ಸ್ವೀಕೃತ', 'Matched': 'ತಾಳೆಯಾಗಿದೆ', 'verified': 'ಪರಿಶೀಲಿತ', 'Expired': 'ಅವಧಿ ಮುಗಿದಿದೆ', 'In date': 'ಅವಧಿಯಲ್ಲಿದೆ', 'Within 30 days': '30 ದಿನಗಳೊಳಗೆ',
  'not required': 'ಅಗತ್ಯವಿಲ್ಲ', 'confirmed': 'ದೃಢೀಕರಿಸಲಾಗಿದೆ', 'damage': 'ಹಾನಿ', 'expired': 'ಅವಧಿ ಮುಗಿದಿದೆ', 'loss': 'ನಷ್ಟ', 'disposal': 'ವಿಲೇವಾರಿ', 'Quotations': 'ದರಪಟ್ಟಿಗಳು', 'Tender': 'ಟೆಂಡರ್', 'Rate contract': 'ದರ ಒಪ್ಪಂದ',
};
const knOf = (s: string) => storesReportKn[s] ?? s;
export function translateStoresReport(r: StoresReport): StoresReport {
  return { ...r, title: knOf(r.title), columns: r.columns.map(c => ({ ...c, label: knOf(c.label) })), rows: r.rows.map(row => row.map(knOf)), ...(r.total ? { total: r.total.map(knOf) } : {}),
    lead: 'ಈ ವರದಿಯು ದೇವಾಲಯದ ದಾಖಲೆಗಳಿಂದ ಮಾತ್ರ ತಯಾರಾಗಿದೆ. ಪೂರೈಕೆದಾರರ ಬ್ಯಾಂಕ್ ವಿವರಗಳನ್ನು ಎಂದಿಗೂ ತೋರಿಸಲಾಗುವುದಿಲ್ಲ.', note: 'ಮೌಲ್ಯಗಳು ತಾತ್ಕಾಲಿಕ. ವೆಚ್ಚ ತಿಳಿಯದಿದ್ದರೆ "ಲಭ್ಯವಿಲ್ಲ" ಎಂದು ತೋರಿಸಲಾಗುತ್ತದೆ.', empty: 'ಈ ಅವಧಿಯಲ್ಲಿ ಏನೂ ದಾಖಲಾಗಿಲ್ಲ.' };
}

// Dashboard line for one temple: what the Executive Officer (or the District Commissioner, one line per temple) must look at. Every exception names who acts. No bank details are ever carried.
export type StoresDash = { id: string; name: string; awaitingCount: number; pendingRequests: number; pendingDisposals: number; pendingItems: number; belowMinimum: number; expired: number; invoiceMismatch: number; outstandingOrders: number; committedMinor: number;
  exceptions: { text: string; who: string; next: string; link?: string }[] };
export function buildStoresDash(d: StoresReportData): StoresDash {
  const awaitingCount = d.receipts.filter(r => r.verification?.status === 'pending' || r.verification?.status === 'disputed').length, pendingRequests = d.requests.filter(r => r.status === 'pending').length;
  const pendingDisposals = d.disposals.filter(x => x.status === 'pending').length, pendingItems = d.items.filter(i => i.status === 'pending').length;
  const belowMinimum = buildStoresReport('reorder', d).rows.length, expired = d.lots.filter(l => l.onHand > 0 && l.expiresOn && l.expiresOn < d.today).length, invoiceMismatch = d.invoices.filter(i => i.exceptions.length && ['exception', 'matched'].includes(i.status) && i.status === 'exception').length;
  const outstandingOrders = buildStoresReport('outstanding', d).rows.length, ex: StoresDash['exceptions'] = [];
  if (awaitingCount) ex.push({ text: `${awaitingCount} delivery(ies) wait for a second person to count them`, who: 'Storekeeper (a different person from the one who received)', next: 'Count the delivery on the Stock ledger page', link: '/temple/stores/ledger' });
  if (pendingRequests) ex.push({ text: `${pendingRequests} purchase request(s) wait for a decision`, who: 'Executive Officer', next: 'Decide on Procurement and stores', link: '/temple/stores' });
  if (pendingDisposals) ex.push({ text: `${pendingDisposals} write-off(s) wait for approval`, who: 'Executive Officer', next: 'Approve or reject on the Stock ledger page', link: '/temple/stores/ledger' });
  if (pendingItems) ex.push({ text: `${pendingItems} new item(s) wait for approval`, who: 'Executive Officer', next: 'Approve the catalogue entry', link: '/temple/stores/ledger' });
  if (expired) ex.push({ text: `${expired} stock lot(s) are past their best-before date`, who: 'Storekeeper', next: 'Propose a write-off' });
  if (belowMinimum) ex.push({ text: `${belowMinimum} item(s) are at or below their minimum`, who: 'Procurement Officer', next: 'Raise a purchase request' });
  if (invoiceMismatch) ex.push({ text: `${invoiceMismatch} supplier invoice(s) do not match the order and receipt`, who: 'Procurement Officer', next: 'Resolve the invoice exception' });
  return { id: d.temple.registryCode, name: d.temple.name, awaitingCount, pendingRequests, pendingDisposals, pendingItems, belowMinimum, expired, invoiceMismatch, outstandingOrders, committedMinor: sum(d.budgets, b => b.committedMinor), exceptions: ex };
}
export function storesDashHtml(temples: StoresDash[]): string {
  const money = (m: number) => '₹' + (m / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return temples.map(t => `<section class="card" data-stores-dash="${escapeHtml(t.id)}"><h2>${escapeHtml(t.name)}</h2><dl class="facts"><dt>Deliveries waiting for a second count</dt><dd data-stores-awaiting>${t.awaitingCount}</dd><dt>Purchase requests waiting</dt><dd>${t.pendingRequests}</dd>` +
    `<dt>Write-offs waiting</dt><dd>${t.pendingDisposals}</dd><dt>Items at or below minimum</dt><dd>${t.belowMinimum}</dd><dt>Lots past best-before</dt><dd>${t.expired}</dd><dt>Invoices that do not match</dt><dd>${t.invoiceMismatch}</dd><dt>Orders not fully received</dt><dd>${t.outstandingOrders}</dd><dt>Committed to orders</dt><dd>${money(t.committedMinor)}</dd></dl>` +
    (t.exceptions.length ? `<h3>Needs a person</h3><ul data-stores-exceptions>${t.exceptions.map(x => `<li>${x.link ? `<a href="${escapeHtml(x.link)}">${escapeHtml(x.text)}</a>` : escapeHtml(x.text)} <span class="muted">Who: ${escapeHtml(x.who)}. Next: ${escapeHtml(x.next)}.</span></li>`).join('')}</ul>` : '<p class="muted">Nothing needs a person today.</p>') + '</section>').join('');
}
