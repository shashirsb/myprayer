// Phase 7 round 2 helpers: API calls from a signed-in page and a supply kit (new catalogue item, verified supplier, approved budget, request, order and a counted delivery with a known cost).
import { day } from './lib7.mjs';
export const api = (p, path, body) => p.evaluate(async (path, body) => { const r = await fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}); return { status: r.status, json: await r.json().catch(() => ({})) }; }, path, body);
export const csvOf = (p, url) => p.evaluate(async u => { const r = await fetch(u); return { status: r.status, type: r.headers.get('content-type'), text: await r.text() }; }, url);
export const parseCsv = text => text.trim().split(/\r?\n/).map(line => { const out = []; let cur = '', q = false; for (const ch of line) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cur); cur = ''; } else cur += ch; } out.push(cur); return out; });
export const money = s => Math.round(Number(String(s).replace(/[^0-9.]/g, '')) * 100);
export function kit({ pr, eo, sunita, kiran }, sfx, opts = {}) {
  const K = n => `p7k-${sfx}-${n}-0001`; let seq = 0, budget, vendor;
  const must = (r, what) => { if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.json).slice(0, 300)}`); return r.json; };
  const ready = async () => {
    if (!vendor) { const v = must(await api(pr, '/v1/tenders/vendors', { requestKey: K('ven'), name: 'Kit Supplier ' + sfx, registrationRef: 'SYN-KIT-' + sfx, categories: ['goods'], city: 'Mysuru' }), 'vendor').vendor;
      must(await api(eo, '/v1/tenders/vendors/verify', { vendor: v.id, outcome: 'verified', note: 'Synthetic documents seen and checked' }), 'verify vendor'); vendor = v; }
    if (!budget) { const head = 'K' + sfx.toUpperCase().slice(0, 5);
      const b = must(await api(pr, '/v1/procurement/budgets', { requestKey: K('bud'), head, name: 'Phase 7 kit ' + sfx, fiscalYear: '2026-27', amount: opts.budget ?? '2000000' }), 'budget').budget;
      must(await api(eo, '/v1/procurement/budgets/decide', { budget: b.id, decision: 'approve', reason: 'Synthetic allotment approved' }), 'approve budget'); budget = b; }
  };
  // A new catalogue item (grams), a request for qty at rate (rupees per gram), an order, and a delivery received and counted in by a different person.
  const ingredient = async (name, unit = 'g') => must(await api(kiran, '/v1/kitchen/ingredients', { code: name.slice(0, 3).toUpperCase() + sfx.toUpperCase().slice(0, 5) + (++seq), name: name + ' ' + sfx, unit }), 'ingredient').ingredient;
  const deliver = async (ing, { qty, rate, lot, expiry = day(200), accepted = qty, rejected = 0, receivedQty = qty + 0 }) => {
    await ready(); const n = ++seq;
    const ind = must(await api(pr, '/v1/procurement/indents', { requestKey: K('ind' + n), budget: budget.id, purpose: 'Phase 7 kit purchase ' + n, requiredBy: day(10), lines: `ingredient:${ing.id}; ${qty}; ${rate}` }), 'indent').indent;
    must(await api(eo, '/v1/procurement/indents/decide', { indent: ind.id, decision: 'approve', reason: 'Synthetic need confirmed' }), 'approve indent');
    const q = must(await api(pr, '/v1/procurement/quotes', { requestKey: K('q' + n), indent: ind.id, vendor: vendor.id, quoteRef: `Q-${sfx}-${n}`, validUntil: day(20), rates: '1=' + rate, conflict: 'none' }), 'quote').quote;
    const o = must(await api(pr, '/v1/procurement/orders', { requestKey: K('po' + n), indent: ind.id, source: 'quotes', quote: q.id }), 'order').order;
    must(await api(eo, '/v1/procurement/orders/decide', { order: o.id, decision: 'approve', reason: 'Synthetic order approved' }), 'approve order');
    const board = (await api(pr, '/v1/procurement')).json, order = board.orders.find(x => x.id === o.id);
    const g = must(await api(sunita, '/v1/stores/receipts', { request: order.lines[0].requestId, requestKey: K('grn' + n), supplier: vendor.name, supplierRef: `DC-${sfx}-${n}`, supplierLot: lot, receivedQty, acceptedQty: accepted, rejectedQty: rejected, ...(rejected ? { rejectionReason: 'Damaged in transit (synthetic)' } : {}), expiresOn: expiry }), 'receipt').receipt;
    if (g.verification?.status === 'pending') must(await api(kiran, '/v1/stores/receipts/verify', { receipt: g.id, counted: accepted, reason: 'Counted against the delivery note, seals intact' }), 'verify receipt');
    return { receipt: g, order, requestId: order.lines[0].requestId, storesLotId: g.storesLotId };
  };
  return { K, must, ready, ingredient, deliver, vendor: () => vendor, budget: () => budget };
}
// Index of the form with this data-form id inside the table row, list item or section whose text (hidden text too) matches the pattern.
export const formAt = (p, formId, re) => p.evaluate((formId, src) => { const r = new RegExp(src); return [...document.querySelectorAll(`form[data-form="${formId}"]`)].findIndex(f => r.test((f.closest('tr, li, section') ?? f).textContent)); }, formId, re.source);
