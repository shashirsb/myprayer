// Audit lineage (docs/modules/lineage.md): rebuilds the life of one booking from the evidence chain alone, the way an auditor would.
// Starting from a receipt number it follows the identifiers each event records: downstream through the order, payment callbacks,
// receipt, print runs and jobs, reprints, gate scans and refunds; upstream to the hold, the slot, the offering (catalogue approval) and
// the tariff (tariff approval). Refused actions on those records are part of the trace. Each step is checked against its own hash and,
// when a mart is given, against the row the mart holds (missing or altered rows are reported). Nothing here reads business tables.
import { hashEvent, reconcileMart } from './evidence.ts';
import type { EvidenceEvent, MartRow } from './evidence.ts';

export type Stage = 'catalogue' | 'tariff' | 'slot' | 'booking' | 'payment' | 'print' | 'reprint' | 'gate' | 'refund' | 'settlement' | 'other';
export const stageOf = (action: string): Stage =>
  action.startsWith('ticketing.item.') || action.startsWith('ticketing.offering.') ? 'catalogue'
  : action.startsWith('ticketing.tariff.') ? 'tariff'
  : action.startsWith('ticketing.slot.') ? 'slot'
  : action.startsWith('ticketing.hold.') || action.startsWith('ticketing.order.') || action === 'ticketing.receipt.issue' ? 'booking'
  : action.startsWith('payment.') ? 'payment'
  : action.startsWith('ticketing.ticket.reprint') ? 'reprint'
  : action.startsWith('ticketing.ticket.print') ? 'print'
  : action.startsWith('ticketing.admission.') ? 'gate'
  : action === 'refund.process' ? 'settlement'
  : action.startsWith('refund.') ? 'refund' : 'other';

// Identifier fields that carry a booking's lineage downstream. Slot, item and tariff identifiers are upstream anchors only: following
// them downstream would pull in every other booking of the same slot or offering.
const linkFields = ['orderId', 'holdId', 'bookingId', 'receiptId', 'ticketId', 'jobId', 'batchId', 'refundId', 'request'] as const;
const numberFields = ['number', 'ticketNumber', 'receiptNumber'] as const;
const str = (value: unknown) => typeof value === 'string' ? value : undefined;

export function traceReceipt(events: EvidenceEvent[], receiptNumber: string, mart?: MartRow[]) {
  const issue = events.find(e => e.action === 'ticketing.receipt.issue' && e.detail?.number === receiptNumber);
  if (!issue) return null;
  const ids = new Set<string>([issue.record!, ...['orderId', 'holdId', 'bookingId'].map(k => str(issue.detail?.[k])).filter((v): v is string => !!v)]);
  const numbers = new Set<string>([receiptNumber]);
  const included = new Map<number, EvidenceEvent>([[issue.seq, issue]]);
  const upstream = (e: EvidenceEvent) => ['catalogue', 'tariff', 'slot'].includes(stageOf(e.action));
  // Downstream: repeat until no new event links in.
  for (let changed = true; changed;) {
    changed = false;
    for (const e of events) {
      if (included.has(e.seq) || upstream(e)) continue;
      const d = e.detail ?? {};
      const linked = (e.record && ids.has(e.record)) || linkFields.some(k => { const v = str(d[k]); return !!v && ids.has(v); })
        || numberFields.some(k => { const v = str(d[k]); return !!v && numbers.has(v); })
        || (Array.isArray(d.numbers) && d.numbers.some(n => numbers.has(n)));
      if (!linked) continue;
      included.set(e.seq, e); changed = true;
      if (e.record) ids.add(e.record);
      for (const k of linkFields) { const v = str(d[k]); if (v) ids.add(v); }
      for (const k of ['ticketNumber'] as const) { const v = str(d[k]); if (v) numbers.add(v); }
      if (Array.isArray(d.numbers)) for (const n of d.numbers) numbers.add(n);
    }
  }
  // Upstream anchors from the hold: its slot, offering and tariff, with their approvals (and refusals) on record.
  const hold = events.find(e => e.action === 'ticketing.hold.create' && e.record === str(issue.detail?.holdId));
  const anchors = { slotId: str(hold?.detail?.slotId), itemId: str(hold?.detail?.itemId), tariffId: str(hold?.detail?.tariffId) ?? str(issue.detail?.tariffId) };
  for (const e of events) {
    const s = stageOf(e.action);
    if ((s === 'slot' && e.record === anchors.slotId) || (s === 'catalogue' && e.record === anchors.itemId) || (s === 'tariff' && e.record === anchors.tariffId)) included.set(e.seq, e);
  }
  const steps = [...included.values()].sort((a, b) => a.seq - b.seq);
  const intact = (e: EvidenceEvent) => { const { hash, ...rest } = e; return hashEvent(rest) === hash; };
  const delivery = mart ? reconcileMart(steps, mart.filter(r => steps.some(e => e.id === r.event_id))) : null;
  return {
    receiptNumber, receiptId: issue.record!, institution: issue.institution, anchors,
    steps: steps.map(e => ({ seq: e.seq, at: e.at, stage: stageOf(e.action), action: e.action, outcome: e.outcome, reason: e.reason ?? null, actor: e.actor,
      role: e.role ?? null, record: e.record ?? null, hash: e.hash, intact: intact(e), inMart: mart ? mart.some(r => r.event_id === e.id && r.hash === e.hash) : null })),
    stages: [...new Set(steps.map(e => stageOf(e.action)))],
    refused: steps.filter(e => e.outcome === 'denied').length,
    allIntact: steps.every(intact),
    mart: delivery && { missing: delivery.missing.length, altered: delivery.altered.length, consistent: delivery.consistent },
  };
}

// Reporting reconciliation for one temple: event counts by action and outcome in the mart (deduplicated by event_id, as ClickHouse FINAL
// reads it) against the source chain. The mart carries no amounts by contract; money totals reconcile in the settlement statement.
export function martTotals(events: EvidenceEvent[], mart: MartRow[], institution: string) {
  const key = (action: unknown, outcome: unknown) => `${action}|${outcome}`;
  const count = (list: { action: unknown; outcome: unknown }[]) => list.reduce((m, r) => m.set(key(r.action, r.outcome), (m.get(key(r.action, r.outcome)) ?? 0) + 1), new Map<string, number>());
  const deduped = [...new Map(mart.filter(r => r.institution === institution).map(r => [String(r.event_id), r])).values()];
  // Compare up to the mart's high-water mark (the latest sequence it holds); later events are reported as not yet delivered, while
  // a gap below the mark shows up as a mismatch.
  const mark = Math.max(0, ...mart.map(r => Number(r.seq)));
  const mine = events.filter(e => e.institution === institution);
  const source = count(mine.filter(e => e.seq <= mark));
  const reported = count(deduped.map(r => ({ action: r.action, outcome: r.outcome })));
  const keys = [...new Set([...source.keys(), ...reported.keys()])].sort();
  const rows = keys.map(k => ({ action: k.split('|')[0], outcome: k.split('|')[1], source: source.get(k) ?? 0, mart: reported.get(k) ?? 0 }));
  return { institution, rows, matches: rows.every(r => r.source === r.mart), deliveredUpToSeq: mark, notYetDelivered: mine.filter(e => e.seq > mark).length,
    sourceEvents: [...source.values()].reduce((a, b) => a + b, 0), martEvents: deduped.length };
}
