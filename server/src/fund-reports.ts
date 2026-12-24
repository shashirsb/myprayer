// Donation and hundi reports (Red Team Phase 4, round 2): the fourteen reports a temple office, the Executive Officer and the district office ask for, each built from the records the
// services already keep and read-only. Every report has the same shape (title, columns, rows, a total row where it adds up, a note) so one page, one CSV and one A4 print serve all of them.
// Amounts are in rupees with Indian grouping. A voided receipt is listed but never counted in money; money that came back is its own column; "net realised" is collected less returned.
import type { FundAlert, DonationReceipt, HundiBox, HundiOpening, Remittance, Valuable } from './funds-store.ts';
import { effectiveTotal } from './funds-store.ts';

export const fundReportKinds = [
  ['daily', 'Daily collections'], ['funds', 'By fund'], ['counters', 'By counter'], ['methods', 'By payment method'], ['receipts', 'Receipts: valid, cancelled, replaced, returned'],
  ['hundi', 'Hundi boxes'], ['counts', 'Hundi counts'], ['discrepancies', 'Differences and exceptions'], ['valuables', 'Valuables'], ['custody', 'Money and valuables in custody'],
  ['banking', 'Bank deposits'], ['settlement', 'Online settlements'], ['reconciliation', 'Reconciliation'], ['ministry', 'Ministry summary'],
] as const;
export type FundReportKind = typeof fundReportKinds[number][0];
export const isFundReportKind = (k: string | null): k is FundReportKind => fundReportKinds.some(x => x[0] === k);

export type FundReportData = {
  temple: { name: string; registryCode: string }; from: string; to: string; generatedAt: string; today: string;
  donations: DonationReceipt[]; openings: HundiOpening[]; boxes: HundiBox[]; remittances: Remittance[]; valuables: Valuable[]; alerts: FundAlert[];
  names: (idOrLogin: string) => string; counters: (id: string) => string; truncated?: boolean;
};
export type FundReport = { kind: FundReportKind; title: string; lead: string; columns: { label: string; num?: boolean }[]; rows: string[][]; total?: string[]; note: string; empty: string;
  // Where the first cell of each row opens its source record (same order as rows); only for people who work in that module.
  links?: (string | undefined)[] };

export const inr = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const modeWords: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', cheque: 'Cheque', demand_draft: 'Demand draft', bank_transfer: 'Bank transfer' };
const dayOf = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const when = (iso?: string) => iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)) : '';
const num = (label: string) => ({ label, num: true });
const txt = (label: string) => ({ label });
const returned = (d: DonationReceipt) => d.status === 'voided' ? 0 : d.returnedMinor ?? 0;
const counted = (d: DonationReceipt) => d.status === 'voided' ? 0 : d.amountMinor;
const status = (d: DonationReceipt) => d.status === 'voided' ? (d.replacedBy ? 'Cancelled, replaced by ' + d.replacedBy.number.split('/').pop() : 'Cancelled')
  : returned(d) >= d.amountMinor ? 'Payment reversed' : returned(d) ? 'Part of the payment returned' : d.replaces ? 'Valid (replaces ' + d.replaces.number.split('/').pop() + ')' : 'Valid';
const sumBy = <T>(list: T[], f: (x: T) => number) => list.reduce((s, x) => s + f(x), 0);
const group = <T>(list: T[], key: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of list) { const k = key(x); m.set(k, [...(m.get(k) ?? []), x]); } return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])); };

export function buildFundReport(kind: FundReportKind, d: FundReportData): FundReport {
  const title = fundReportKinds.find(k => k[0] === kind)![1];
  const money = (list: DonationReceipt[]) => { const g = sumBy(list, counted), r = sumBy(list, returned); return { n: list.filter(x => x.status !== 'voided').length, g, r, net: g - r, v: sumBy(list.filter(x => x.status === 'voided'), x => x.amountMinor) }; };
  const split = (label: string, list: DonationReceipt[]) => { const m = money(list); return [label, String(m.n), inr(m.g), inr(m.r), inr(m.net)]; };
  const totalRow = (label: string, list: DonationReceipt[]) => split(label, list);
  const cols4 = [num('Receipts'), num('Collected'), num('Returned'), num('Net realised')];
  const base = { kind, title, note: '', empty: 'Nothing was recorded in this period.' };
  const nonVoid = d.donations;
  switch (kind) {
    case 'daily': {
      const days = group(nonVoid, x => x.businessDay), hundi = group(d.openings.filter(o => o.count), o => dayOf(o.openedAt));
      const all = [...new Set([...days.map(x => x[0]), ...hundi.map(x => x[0])])].sort();
      const rows = all.map(day => { const m = money(days.find(x => x[0] === day)?.[1] ?? []); const h = sumBy(hundi.find(x => x[0] === day)?.[1] ?? [], effectiveTotal); return [day, String(m.n), inr(m.g), inr(m.v), inr(m.r), inr(m.net), inr(h)]; });
      const m = money(nonVoid), h = sumBy(d.openings.filter(o => o.count), effectiveTotal);
      return { ...base, lead: 'For each day: valid donation receipts, what was collected, what was cancelled, what came back and the net realised, and the hundi counted that day.', columns: [txt('Day'), num('Receipts'), num('Collected'), num('Cancelled'), num('Returned'), num('Net realised'), num('Hundi counted')],
        rows, total: rows.length ? ['Total', String(m.n), inr(m.g), inr(m.v), inr(m.r), inr(m.net), inr(h)] : undefined, note: 'A cancelled receipt is not counted in the receipts or the money; its amount is shown in its own column and it is listed in the receipts report.' };
    }
    case 'funds': return { ...base, lead: 'Each fund: receipts, collected, returned and net realised.', columns: [txt('Fund'), ...cols4],
      rows: group(nonVoid, x => x.fund.name).map(([k, l]) => split(k, l)), total: nonVoid.length ? totalRow('Total', nonVoid) : undefined, note: 'Hundi money is counted by box, not by fund, in the hundi reports.' };
    case 'counters': return { ...base, lead: 'Each counter: receipts, collected, returned and net realised.', columns: [txt('Counter'), ...cols4],
      rows: group(nonVoid, x => d.counters(x.counter)).map(([k, l]) => split(k, l)), total: nonVoid.length ? totalRow('Total', nonVoid) : undefined, note: 'Online gifts are on the "Online booking" line.' };
    case 'methods': return { ...base, lead: 'Each way of paying: receipts, collected, returned and net realised.', columns: [txt('Paid by'), ...cols4],
      rows: group(nonVoid, x => modeWords[x.mode] ?? x.mode).map(([k, l]) => split(k, l)), total: nonVoid.length ? totalRow('Total', nonVoid) : undefined, note: 'Cash, cheques and drafts are banked as deposits; UPI, card and transfers are matched to settlements.' };
    case 'receipts': return { ...base, lead: 'Every receipt of the period with its state: valid, cancelled, replaced by a correction, or money returned.', columns: [txt('Receipt'), txt('Day'), txt('Fund'), txt('Paid by'), txt('Reference'), num('Amount'), txt('State'), num('Returned'), num('Realised'), txt('Counter')],
      links: [...nonVoid].sort((a, b) => a.number.localeCompare(b.number)).map(x => '/temple/donations/receipts/' + x.id),
      rows: [...nonVoid].sort((a, b) => a.number.localeCompare(b.number)).map(x => [x.number, x.businessDay, x.fund.name, modeWords[x.mode] ?? x.mode, x.paymentReference ?? '', inr(x.amountMinor), status(x), inr(returned(x)), inr(counted(x) - returned(x)), d.counters(x.counter)]),
      note: 'Receipt numbers are never reused. A cancelled receipt shows what replaced it.' };
    case 'hundi': return { ...base, lead: 'Every hundi box: where it is, which fund, its seal, how often it was opened in the period and what was counted.', columns: [txt('Box'), txt('Place'), txt('Fund'), txt('Seal'), txt('State'), num('Openings'), num('Counted'), txt('Last opened')],
      rows: d.boxes.sort((a, b) => a.code.localeCompare(b.code)).map(b => { const os = d.openings.filter(o => o.boxId === b.id && o.count); return [b.code, b.location, b.fund.name, b.seal.number, b.status === 'retired' ? 'Retired' : b.openOpeningId ? 'Open' : 'Sealed', String(os.length), inr(sumBy(os, effectiveTotal)), os.length ? when(os.map(o => o.openedAt).sort().pop()) : ''] ; }),
      note: 'Opening schedules and overdue boxes are on the hundi page.', empty: 'No hundi box is registered.' };
    case 'counts': return { ...base, lead: 'Each count: when, who counted and witnessed, the total, any later adjustment and where the money is.', columns: [txt('Count'), txt('Box'), txt('Opened'), txt('Counted by'), txt('Witnessed by'), num('Counted'), num('Adjusted to'), txt('State')],
      links: d.openings.filter(o => o.count).sort((a, b) => a.number.localeCompare(b.number)).map(o => '/temple/hundi/openings/' + o.id),
      rows: d.openings.filter(o => o.count).sort((a, b) => a.number.localeCompare(b.number)).map(o => [o.number, o.boxCode, when(o.openedAt), d.names(o.count!.countedBy), o.witnesses.map(w => d.names(w.personId)).join(', '), inr(o.count!.totalMinor), o.adjustments?.length ? inr(effectiveTotal(o)) : '',
        o.status === 'remitted' ? 'Banked' : o.status === 'finalized' ? (o.remittance ? 'Banked, difference to settle' : 'Counted, not yet banked') : o.status === 'awaiting_witness' ? 'Waiting for a witness' : 'Counting']),
      total: d.openings.some(o => o.count) ? ['Total', '', '', '', '', inr(sumBy(d.openings.filter(o => o.count), o => o.count!.totalMinor)), inr(sumBy(d.openings.filter(o => o.count), effectiveTotal)), ''] : undefined, note: 'The witnessed count stays as recorded; an adjustment is listed beside it.' };
    case 'discrepancies': {
      const ex = d.openings.flatMap(o => o.exceptions.map(x => [({ seal_discrepancy: 'Seal difference', witness_dispute: 'Witness disagreement', remittance_variance: 'Deposit difference' } as Record<string, string>)[x.kind] ?? x.kind, o.number + ' (' + o.boxCode + ')', when(x.raisedAt), x.amountMinor ? inr(x.amountMinor) : '', x.status, x.decidedBy ? d.names(x.decidedBy) : '', x.decisionReason ?? x.detail]));
      const dep = d.remittances.filter(r => r.varianceMinor).map(r => ['Bank deposit difference', r.reference, when(r.createdAt), inr(r.varianceMinor), r.status, r.review ? d.names(r.review.by) : '', r.review?.reason ?? '']);
      return { ...base, lead: 'Everything that did not match: seal differences, witness disagreements, deposits that differ and how each was decided.', columns: [txt('What'), txt('Reference'), txt('Raised'), num('Amount'), txt('State'), txt('Decided by'), txt('Reason or detail')], rows: [...ex, ...dep],
        note: 'An open line needs a decision from the Executive Officer.', empty: 'Nothing differed in this period.' };
    }
    case 'valuables': return { ...base, lead: 'Gold, silver, foreign currency and other items found in the hundi: where each is, who keeps it and when it was last checked.', columns: [txt('Register no.'), txt('Item'), txt('Kind'), num('How many'), num('Weight (g)'), txt('State'), txt('Kept by'), txt('Place'), txt('Last checked'), txt('Found in')],
      links: [...d.valuables].sort((a, b) => (a.registerNumber ?? '').localeCompare(b.registerNumber ?? '')).map(v => '/temple/hundi/valuables/' + v.id),
      rows: [...d.valuables].sort((a, b) => (a.registerNumber ?? '').localeCompare(b.registerNumber ?? '')).map(v => [v.registerNumber ?? 'Not yet in custody', v.description, v.category.replaceAll('_', ' '), String(v.quantity), v.weightMilligrams ? (v.weightMilligrams / 1000).toFixed(3) : '', v.status.replaceAll('_', ' '), v.custodian ? d.names(v.custodian) : '', v.location ?? '', when(v.lastVerifiedAt), v.openingNumber]),
      note: 'Items need a custodian before they count as in custody.', empty: 'No valuables were found in this period.' };
    case 'custody': {
      const cash = d.openings.filter(o => o.count && (o.status === 'finalized' && !o.remittance || o.status === 'awaiting_witness' || o.status === 'ready')).map(o => ['Hundi cash', o.number + ' (' + o.boxCode + ')', 'Counting team', when(o.finalizedAt ?? o.openedAt), inr(effectiveTotal(o))]);
      const items = d.valuables.filter(v => v.status === 'in_custody' || v.status === 'transfer_pending' || v.status === 'awaiting_custody').map(v => ['Valuable', (v.registerNumber ?? '') + ' ' + v.description, v.custodian ? d.names(v.custodian) : 'Waiting for a custodian', when(v.custodyAt ?? v.recordedAt), '']);
      const instr = d.donations.filter(x => x.status === 'issued' && !x.remittanceId && x.mode !== 'cash' && ['cheque', 'demand_draft'].includes(x.mode)).map(x => ['Cheque or draft in hand', x.number, d.counters(x.counter), when(x.issuedAt), inr(x.amountMinor - returned(x))]);
      const cashHand = d.donations.filter(x => x.status === 'issued' && !x.remittanceId && x.mode === 'cash');
      const hand = cashHand.length ? [['Counter cash not yet banked', cashHand.length + ' receipts', 'Cashiers', when(cashHand.map(x => x.issuedAt).sort()[0]), inr(sumBy(cashHand, x => x.amountMinor - returned(x)))]] : [];
      return { ...base, lead: 'What the temple holds and who holds it: counted hundi cash not yet banked, cheques and drafts in hand, counter cash not yet banked, and valuables.', columns: [txt('What'), txt('Reference'), txt('Held by'), txt('Since'), num('Amount')],
        rows: [...cash, ...hand, ...instr, ...items], note: 'Valuables have no money figure here: see the valuables report.', empty: 'Nothing is waiting in custody.' };
    }
    case 'banking': case 'settlement': {
      const want = kind === 'banking' ? 'bank_deposit' : 'settlement';
      const list = d.remittances.filter(r => r.kind === want && !r.source);
      const hundi = kind === 'banking' ? d.openings.filter(o => o.remittance).map(o => [o.remittance!.reference, o.remittance!.depositedOn, 'Hundi ' + o.number, '', inr(o.remittance!.amountMinor), inr(o.count ? effectiveTotal(o) : 0), inr(o.remittance!.varianceMinor), ({ matched: 'Matched', variance_review: 'Difference to decide', variance_accepted: 'Difference accepted' } as Record<string, string>)[o.remittance!.status] ?? o.remittance!.status, '']) : [];
      const rows = [...list.map(r => [r.reference, r.depositedOn, r.kind === 'settlement' ? 'Settlement' : 'Receipts', String(r.receiptIds.length), inr(r.amountMinor), inr(r.receiptsTotalMinor), inr(r.varianceMinor), r.status.replaceAll('_', ' '), r.adjustments?.length ? inr(sumBy(r.adjustments, a => a.amountMinor)) + ' came back' : '']), ...hundi];
      return { ...base, lead: kind === 'banking' ? 'Each bank deposit (cash, cheques, drafts and hundi): the slip, the day, what was banked, what the receipts add up to, the difference and what came back afterwards.' : 'Each settlement of UPI, card and transfer receipts: the reference, the day, what was settled, what the receipts add up to, the difference and what came back afterwards.',
        columns: [txt('Slip or reference'), txt('Day'), txt('Of'), num('Receipts'), num('In the bank'), num('Receipts total'), num('Difference'), txt('State'), txt('Returned after')], rows, note: 'A deposit is never edited. Money that comes back later is shown beside it.', empty: 'No deposit was recorded in this period.' };
    }
    case 'reconciliation': {
      const modes = group(d.donations.filter(x => x.status === 'issued'), x => modeWords[x.mode] ?? x.mode);
      const rows = modes.map(([k, l]) => { const g = sumBy(l, x => x.amountMinor), banked = sumBy(l.filter(x => x.remittanceId), x => x.amountMinor), r = sumBy(l, returned); return [k, String(l.length), inr(g), inr(banked), inr(g - banked), inr(r), inr(g - r)]; });
      const all = d.donations.filter(x => x.status === 'issued'), g = sumBy(all, x => x.amountMinor), b = sumBy(all.filter(x => x.remittanceId), x => x.amountMinor), r = sumBy(all, returned);
      return { ...base, lead: 'For each way of paying: what was receipted, what is in a deposit or settlement, what is still to be banked, what came back and the net realised. Cancelled receipts are left out.', columns: [txt('Paid by'), num('Receipts'), num('Receipted'), num('Banked or settled'), num('Not yet banked'), num('Returned'), num('Net realised')],
        rows, total: rows.length ? ['Total', String(all.length), inr(g), inr(b), inr(g - b), inr(r), inr(g - r)] : undefined, note: 'Hundi money is reconciled count by count in the counts and bank deposit reports.' };
    }
    case 'ministry': {
      const m = money(nonVoid), open = d.alerts.filter(a => a.status !== 'resolved'), exc = d.openings.flatMap(o => o.exceptions).filter(x => x.status === 'open').length + d.remittances.filter(r => r.status === 'variance_review').length;
      const rows = [['Receipts in the period', String(m.n)], ['Collected', inr(m.g)], ['Cancelled (not counted)', inr(m.v)], ['Returned or reversed', inr(m.r)], ['Net realised', inr(m.net)], ['Hundi counted', inr(sumBy(d.openings.filter(o => o.count), effectiveTotal))],
        ['Receipts not yet banked', String(d.donations.filter(x => x.status === 'issued' && !x.remittanceId).length)], ['Differences waiting for a decision', String(exc)], ['Open alerts', String(open.length)],
        ['Valuables in custody', String(d.valuables.filter(v => v.status === 'in_custody').length)], ['Valuables waiting for a custodian', String(d.valuables.filter(v => v.status === 'awaiting_custody').length)]];
      return { ...base, lead: 'The figures the district office and the Ministry see for this temple: collected, returned and net, hundi, what is not yet banked and what is open. No donor is named.', columns: [txt('Figure'), num('Value')], rows,
        note: 'Figures only: the Ministry sees no donor, phone or photo.' };
    }
  }
}

// CSV with a header line and the total row; every cell quoted, formulas defused.
export function fundReportCsv(r: FundReport, d: Pick<FundReportData, 'temple' | 'from' | 'to'>) {
  const q = (v: string) => '"' + (/^[=+\-@\t\r]/.test(v) ? "'" + v : v).replaceAll('"', '""') + '"';
  const lines = [[r.title, d.temple.name, d.temple.registryCode, d.from + ' to ' + d.to], r.columns.map(c => c.label), ...r.rows, ...(r.total ? [r.total] : [])];
  return '\ufeff' + lines.map(l => l.map(q).join(',')).join('\r\n') + '\r\n';
}
