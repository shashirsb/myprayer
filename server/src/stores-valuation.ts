// Phase 7: provisional stock valuation by weighted-average cost, in whole paise (integer arithmetic only). It reads what the ledger already holds and never writes.
//   Cost known: a delivery against a purchase request that came from a priced purchase order (the order line rate is paise per base unit), or an opening balance whose cost an approver recorded.
//   Cost NOT known: everything else. Unknown cost is never treated as zero: the quantity is shown separately and the valuation says it is incomplete.
// Each item is replayed in time order: a delivery adds quantity and value to the pool; an issue, return to supplier, approved write-off or approved count shortage takes value out at the pool's current
// average (rounded to the paise); an approved count excess comes in at the average. A lot that is partly known takes out the known share only.
import type { StoresReportData } from './stores-reports.ts';

export type ValuationRow = { ingredientId: string; item: string; unit: string; onHand: number; knownQty: number; unknownQty: number; avgCostMinor: number; valueMinor: number; writtenOffMinor: number; incomplete: boolean };
export type Valuation = { rows: ValuationRow[]; totalValueMinor: number; incomplete: boolean; unknownItems: string[] };

type Ev = { at: string; ing: string; lot: string; delta: number; rate?: number; kind: 'in' | 'out' | 'loss' | 'adj' };

export function valuate(d: StoresReportData): Valuation {
  const rateOf = new Map<string, number>(d.requests.filter(r => r.order?.rateMinor !== undefined).map(r => [r.id, r.order!.rateMinor]));
  const ev: Ev[] = [];
  const knownShare = new Map<string, { known: number; total: number }>();
  for (const l of d.lots) {
    let known = 0, total = 0;
    for (const r of l.receipts) {
      const rate = rateOf.get(r.requestId);
      total += r.quantity; if (rate !== undefined) known += r.quantity;
      ev.push({ at: r.at, ing: l.ingredientId, lot: l.id, delta: r.quantity, rate, kind: 'in' });
    }
    knownShare.set(l.id, { known, total });
    for (const i of l.issues) ev.push({ at: i.at, ing: l.ingredientId, lot: l.id, delta: -i.quantity, kind: 'out' });
  }
  const lotOf = new Map(d.lots.map(l => [l.id, l]));
  for (const m of d.movements) {
    const l = lotOf.get(m.storesLotId); if (!l) continue;
    if (m.type === 'return') ev.push({ at: m.at, ing: l.ingredientId, lot: l.id, delta: -m.quantity, kind: 'out' });
    if (m.type === 'count' && m.status === 'approved' && m.deltaQty) ev.push({ at: m.decision?.at ?? m.at, ing: l.ingredientId, lot: l.id, delta: m.deltaQty, kind: m.deltaQty < 0 ? 'loss' : 'adj' });
  }
  for (const x of d.disposals) {
    const l = lotOf.get(x.storesLotId); if (!l || x.status !== 'approved') continue;
    ev.push({ at: x.decision?.at ?? x.proposedAt, ing: l.ingredientId, lot: l.id, delta: -x.quantity, kind: 'loss' });
  }
  ev.sort((a, b) => a.at.localeCompare(b.at));
  const pools = new Map<string, { qty: number; value: number; unknown: number; lost: number }>();
  for (const e of ev) {
    const p = pools.get(e.ing) ?? { qty: 0, value: 0, unknown: 0, lost: 0 }; pools.set(e.ing, p);
    const share = knownShare.get(e.lot)!; const f = share.total ? share.known / share.total : 0;
    if (e.kind === 'in' && e.delta > 0) {
      if (e.rate !== undefined) { p.qty += e.delta; p.value += e.delta * e.rate; }
      else if (share.known === 0 && share.total === 0) { p.unknown += e.delta; }
      else if (e.rate === undefined) p.unknown += e.delta;
      continue;
    }
    const q = Math.abs(e.delta);
    if (e.kind === 'adj') { if (f > 0 && p.qty > 0) { p.value += q * Math.round(p.value / p.qty); p.qty += q; } else p.unknown += q; continue; }
    const knownPart = Math.min(p.qty, Math.round(q * f)), unknownPart = q - knownPart;
    if (knownPart > 0 && p.qty > 0) { const cost = knownPart === p.qty ? p.value : Math.round(p.value * knownPart / p.qty); p.qty -= knownPart; p.value -= cost; if (e.kind === 'loss') p.lost += cost; }
    p.unknown = Math.max(0, p.unknown - unknownPart);
  }
  // opening balances: kitchen stock recognised once; costed only if an approver recorded a unit cost, otherwise unknown
  for (const o of d.openings) {
    const p = pools.get(o.ingredientId) ?? { qty: 0, value: 0, unknown: 0, lost: 0 }; pools.set(o.ingredientId, p);
    const c = (o as { unitCostMinor?: number }).unitCostMinor;
    if (c !== undefined) { p.qty += o.recognisedQty; p.value += o.recognisedQty * c; } else p.unknown += o.recognisedQty;
  }
  const names = new Map<string, { item: string; unit: string }>();
  for (const l of d.lots) names.set(l.ingredientId, { item: l.ingredientName, unit: l.unit });
  for (const o of d.openings) if (!names.has(o.ingredientId)) names.set(o.ingredientId, { item: o.ingredientName, unit: o.unit });
  const rows: ValuationRow[] = [...pools].map(([ing, p]) => ({ ingredientId: ing, ...names.get(ing)!, onHand: p.qty + p.unknown, knownQty: p.qty, unknownQty: p.unknown, avgCostMinor: p.qty ? Math.round(p.value / p.qty) : 0,
    valueMinor: p.value, writtenOffMinor: p.lost, incomplete: p.unknown > 0 })).sort((a, b) => a.item.localeCompare(b.item));
  return { rows, totalValueMinor: rows.reduce((s, r) => s + r.valueMinor, 0), incomplete: rows.some(r => r.incomplete), unknownItems: rows.filter(r => r.incomplete).map(r => r.item) };
}
