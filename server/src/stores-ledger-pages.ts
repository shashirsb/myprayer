// Red Team Phase 7 screens: the stock ledger page (balances, deliveries awaiting a count, catalogue, material requests from plans, disposals, Phase 6 stock recognition).
// Every action is authorised by src/stores-ledger.ts; the page only shows the forms the signed-in role can use.
import { emergencySection } from './emergency-pages.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { storesLedgerUrl } from './hospitality-http.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { form, hidden, input, key, reason, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import { storesUrl } from './hospitality-http.ts';

const e = escapeHtml;
type View = Awaited<ReturnType<HospitalityServices['storesLedger']['ledger']>>;
type Material = View['requests'][number];
const unitWord = (u: string) => u;

function balances(v: View) {
  const rows = v.rows.map(r => [`<a data-ledger-item="${e(r.name)}" href="${storesLedgerUrl}?ingredient=${e(r.ingredientId)}">${e(r.name)}</a>`,
    `<span data-ledger="${e(r.name)}:physical:${r.physical}">${r.physical}</span> ${e(unitWord(r.unit))}`, `<span data-ledger="${e(r.name)}:stores:${r.stores}">${r.stores}</span>`, `<span data-ledger="${e(r.name)}:kitchen:${r.kitchen}">${r.kitchen}</span>`,
    `<span data-ledger="${e(r.name)}:reserved:${r.reserved}">${r.reserved}</span>`, `<span data-ledger="${e(r.name)}:quarantined:${r.quarantined}">${r.quarantined}</span>`,
    `<span data-ledger="${e(r.name)}:available:${r.available}">${r.available}</span>`, r.avgCostMinor === null ? 'Not known' : '₹' + (r.avgCostMinor / 100).toFixed(4) + ' per ' + e(r.unit)]);
  const detail = v.detail ? section('Movements', table({ caption: 'Every movement with its running balance in stores custody', head: ['When', 'Movement', 'Reference', 'Supplier lot', 'Change', 'Balance'], numeric: [4, 5], attrs: 'data-ledger-movements',
    rows: v.detail.movements.map(m => [e(m.at.slice(0, 16).replace('T', ' ')), e(m.kind), e(m.ref), e(m.lot), (m.delta > 0 ? '+' : '') + m.delta, `<span data-running-balance="${m.balance}">${m.balance}</span>`]), empty: 'No movements.' })) : '';
  return table({ caption: 'Stock position: physical = reserved + quarantined + available (stores custody + kitchen custody)', head: ['Item', 'Physical', 'In stores', 'In kitchen', 'Reserved', 'Quarantined', 'Available to issue', 'Average cost'], numeric: [1, 2, 3, 4, 5, 6], attrs: 'data-ledger-table',
    rows, empty: 'No stock recorded yet.' }) + detail;
}
function verifications(v: View) {
  return table({ caption: 'Deliveries waiting for an independent count', head: ['Delivery', 'Item', 'Supplier lot', 'Accepted', 'Status', 'Action'], numeric: [3], attrs: 'data-verifications',
    rows: v.verifications.map(g => [`<span data-receipt="${e(g.number)}">${e(g.number)}</span>`, e(g.ingredientName), e(g.supplierLot), `${g.acceptedQty} ${e(g.unit)}`, `<span data-verification-status="${e(g.number)}:${g.status}">${g.status === 'pending' ? chip('Awaiting count', 'warn') : chip('Disputed: counted ' + g.counted, 'danger')}</span>`,
      g.status === 'pending' && g.receivedBy !== v.personId && (v.can.kitchen || v.can.approve) ? form('/v1/stores/receipts/verify', 'receipt-verify', hidden('receipt', g.id) + input('counted', 'Quantity you counted', 'type="number" min="0" required') + reason('Note'), 'Confirm count')
        : g.status === 'disputed' && v.can.approve ? form('/v1/stores/receipts/resolve', 'receipt-resolve', hidden('receipt', g.id) + reason('Resolution'), 'Write down and release') : '']), empty: 'Nothing waiting.' });
}
function catalogue(v: View) {
  const list = table({ caption: 'Item catalogue', head: ['Code', 'English', 'Kannada', 'Unit', 'Purchase units', 'Status', 'Action'], attrs: 'data-catalogue',
    rows: v.items.map(i => [`<span data-item="${e(i.code)}">${e(i.code)}</span>`, e(i.nameEn), e(i.nameKn ?? ''), e(i.baseUnit), i.purchaseUnits.map(u => `1 ${e(u.name)} = ${u.factor} ${e(i.baseUnit)}`).join('<br>') || '—',
      `<span data-item-status="${e(i.code)}:${i.status}">${i.status === 'pending' ? chip('Awaiting approval', 'warn') : i.status === 'active' ? chip(i.oneOff && !i.oneOff.promoted ? 'One-off item' : 'Active', 'ok') : chip(i.status, 'danger')}</span>`,
      i.status === 'pending' && v.can.approve && i.proposedBy !== v.personId ? form('/v1/stores/items/decide', 'item-approve', hidden('item', i.id) + hidden('decision', 'approve') + reason('Reason'), 'Approve')
        : i.status === 'active' && i.oneOff && !i.oneOff.promoted && v.can.approve ? form('/v1/stores/items/decide', 'item-promote', hidden('item', i.id) + hidden('decision', 'promote') + reason('Reason'), 'Make a regular item') : '']), empty: 'No items yet.' });
  const add = v.can.propose ? section('Propose an item', form('/v1/stores/items', 'item-propose', hidden('requestKey', key('itm')) + input('code', 'Code (capitals, digits, dash)', 'required pattern="[A-Za-z0-9-]{2,24}"') + input('nameEn', 'Name in English', 'required minlength="2" maxlength="80"') +
    input('nameKn', 'Name in Kannada (optional)', 'maxlength="80"') + input('category', 'Category', 'required maxlength="40" value="Kitchen ingredients"') + select('baseUnit', 'Base unit', [['g', 'gram'], ['ml', 'millilitre'], ['piece', 'piece'], ['packet', 'packet'], ['box', 'box'], ['kg', 'kg'], ['litre', 'litre']]) +
    input('purchaseUnits.0.name', 'Purchase unit name (optional)', 'maxlength="24"') + input('purchaseUnits.0.factor', 'Base units in one purchase unit', 'type="number" min="2"') +
    '<label><input type="checkbox" name="batchTracked" value="true"> Track batch numbers</label><label><input type="checkbox" name="expiryTracked" value="true"> Track expiry</label>' + input('minQty', 'Minimum stock (optional)', 'type="number" min="0"'), 'Send for approval')) : '';
  return list + add;
}
function materialCard(v: View, m: Material) {
  const status = m.status === 'closed' ? chip('Closed', 'ok') : m.status === 'cancelled' ? chip('Cancelled', 'neutral') : m.status === 'requested' ? chip('Waiting for the storekeeper', 'warn') : chip(m.status.replace('_', ' '), 'ok');
  const lines = m.lines.map(l => `<tr><td>${e(l.ingredientName)}</td><td>${l.required} ${e(l.unit)}</td><td data-mr-line="${e(m.number)}:${l.n}:reserved">${l.reserved.reduce((s, r) => s + r.quantity, 0)}</td><td data-mr-line="${e(m.number)}:${l.n}:issued">${l.issuedQty}</td><td data-mr-line="${e(m.number)}:${l.n}:returned">${l.returnedQty}</td><td data-mr-line="${e(m.number)}:${l.n}:waste">${l.wasteQty}</td></tr>`).join('');
  const open = ['requested', 'reserved', 'partly_issued'].includes(m.status);
  if (m.ritual) return `<article class="card" data-mr="${e(m.number)}:${m.status}"><h3>${e(m.number)} · ritual material</h3><p>${status} For ritual ${e(m.ritual.occurrenceNumber)}. <a href="/temple/ritual-materials/${encodeURIComponent(m.ritual.occurrenceId)}">Open the ritual materials page</a> to reserve, issue and check returns.</p></article>`;
  const reserve = open && v.can.issue ? form('/v1/stores/material/reserve', 'material-reserve', hidden('materialRequest', m.id), 'Check availability and reserve') : '';
  const issue = ['reserved', 'partly_issued'].includes(m.status) && v.can.issue ? m.lines.filter(l => l.reserved.length).map(l => l.reserved.map(r => form('/v1/stores/issues', 'material-issue', hidden('requestKey', key('iss')) + hidden('storesLot', r.storesLotId) + hidden('materialRequest', m.id) + hidden('line', String(l.n)) +
    input('quantity', `Issue from lot ${r.supplierLot} (up to ${r.quantity} ${l.unit})`, `type="number" min="1" max="${r.quantity}" value="${r.quantity}" required`), 'Issue to the kitchen')).join('')).join('') : '';
  const lotsFor = (n: number) => v.kitchenFromStores.filter(k => k.ingredientId === m.lines.find(l => l.n === n)?.ingredientId);
  const kitchenActions = ['partly_issued', 'issued'].includes(m.status) && v.can.kitchen ? m.lines.flatMap(l => lotsFor(l.n).map(k => form('/v1/stores/material/return', 'material-return', hidden('materialRequest', m.id) + hidden('requestKey', key('ret')) + hidden('line', String(l.n)) + hidden('kitchenLot', k.id) +
    input('quantity', `Return unused ${l.ingredientName} from lot ${k.lotCode} (${k.remaining} left)`, `type="number" min="1" max="${k.remaining}" required`), 'Return to stores') +
    form('/v1/stores/material/waste', 'material-waste', hidden('materialRequest', m.id) + hidden('line', String(l.n)) + hidden('kitchenLot', k.id) + input('quantity', `Waste from lot ${k.lotCode}`, `type="number" min="1" max="${k.remaining}" required`) + reason('What happened'), 'Record waste', true))).join('') : '';
  const returns = m.returns.map(r => `<li data-return="${e(r.number)}:${r.status}">${e(r.number)}: ${r.quantity} · ${e(r.status.replace('_', ' '))}${r.status === 'awaiting_quality' && v.can.quality && r.by !== v.personId ? form('/v1/stores/material/verify', 'material-verify', hidden('materialRequest', m.id) + hidden('return', r.id) +
    select('outcome', 'Quality result', [['restock', 'Suitable: back to stock'], ['quarantine', 'Keep quarantined'], ['discard', 'Unsuitable: discard']]) + reason('Note'), 'Record quality result') : ''}</li>`).join('');
  const close = ['partly_issued', 'issued'].includes(m.status) && v.can.kitchen ? form('/v1/stores/material/close', 'material-close', hidden('materialRequest', m.id), 'Close (issued = used + returned + waste)') : '';
  return `<article class="work-card" data-material="${e(m.number)}:${m.status}"><h3>${e(m.number)} · ${e(m.offeringName)} · ${e(m.planDate)}</h3><p>${status}</p><table><thead><tr><th>Item</th><th>Needed</th><th>Reserved</th><th>Issued</th><th>Returned</th><th>Waste</th></tr></thead><tbody>${lines}</tbody></table>${returns ? `<ul>${returns}</ul>` : ''}${reserve}${issue}${kitchenActions}${close}</article>`;
}
function material(v: View) {
  const make = v.can.kitchen && v.plans.length ? section('Ask stores for the ingredients of a planned meal', form('/v1/stores/material', 'material-create', hidden('requestKey', key('mr')) +
    select('plan', 'Production plan', v.plans.map(p => [p.id, `${p.offeringName} · ${p.date} · ${p.plannedQty}`])), 'Request ingredients')) : '';
  return make + (v.requests.length ? v.requests.map(m => materialCard(v, m)).join('') : '<p class="work-empty">No kitchen material requests yet.</p>');
}
const disposalPaper = (v: View, d: View['disposals'][number]) => {
  const files = v.emergency.files.filter(f => f.quoteId === d.id);
  const list = files.length ? `<ul class="hx-files-list" data-disposal-files>${files.map(f => `<li><a href="/temple/quotation-file/${e(f.id)}" target="_blank" rel="noopener">${e(f.name)}</a></li>`).join('')}</ul>` : '<span class="note" data-disposal-no-file>No photo or paper attached</span>';
  const add = v.can.receive && d.status === 'pending' ? `<form class="hx-add-file" data-hx-add data-form="stock-writeoff-attach" data-hx-done="Added to the write-off." action="/v1/stores/disposal-file"><fieldset class="receipt-image hx-files" data-hx-files data-endpoint="/v1/stores/disposal-file" data-disposal="${e(d.id)}"><legend>Attach a photo or paper</legend>` +
    `<div class="image-actions"><label class="btn btn-secondary file-pick">Choose photo or PDF<input type="file" accept="image/jpeg,image/png,application/pdf" multiple data-hx-file></label></div><ul class="hx-chosen" data-hx-chosen aria-live="polite"><li class="note" data-hx-none>Nothing added yet.</li></ul><p role="alert" data-hx-error></p></fieldset><button type="submit">Upload</button></form>` : '';
  return list + add;
};
function disposals(v: View) {
  const t = table({ caption: 'Damage, expiry, loss and disposal', head: ['Number', 'Kind', 'Supplier lot', 'Quantity', 'Reason', 'Status', 'Action'], numeric: [3], attrs: 'data-disposals',
    rows: v.disposals.map(d => [`<span data-disposal="${e(d.number)}">${e(d.number)}</span>`, e(d.kind), e(d.supplierLot), `${d.quantity} ${e(d.unit)}`, e(d.reason), `<span data-disposal-status="${e(d.number)}:${d.status}">${e(d.status)}</span>`,
      disposalPaper(v, d) + (d.status === 'pending' && v.can.approve && d.proposedBy !== v.personId ? form('/v1/stores/disposals/decide', 'stock-writeoff-approve', hidden('disposal', d.id) + hidden('decision', 'approve') + reason('Reason'), 'Approve') : '')]), empty: 'None yet.' });
  const f = v.can.receive && v.storesLots.length ? section('Record damage, expiry or loss', form('/v1/stores/disposals', 'stock-writeoff-propose', hidden('requestKey', key('dsp')) + select('storesLot', 'Stock batch', v.storesLots.map(l => [l.id, `${l.ingredientName} · ${l.supplierLot} · ${l.onHand} ${l.unit}`])) +
    select('kind', 'What happened', [['damage', 'Damaged'], ['expired', 'Expired'], ['loss', 'Lost or short'], ['disposal', 'Authorised disposal']]) + input('quantity', 'Quantity', 'type="number" min="1" required') + reason('Reason') + input('evidenceRef', 'Evidence reference (photo or note number, optional)', 'maxlength="64"'), 'Send for approval')) : '';
  return t + f;
}
function stocktakes(v: View) {
  const locs = [...new Set(['main', ...v.storesLots.flatMap(l => Object.keys(l.locations))])];
  const open = v.can.receive ? form('/v1/stores/stocktakes', 'stocktake-open', hidden('requestKey', key('stk')) + select('location', 'Store location to count', locs.map(l => [l, l])) + select('ingredient', 'What to count', [['', 'Every item in that location'], ...[...new Map(v.storesLots.map(l => [l.ingredientId, l.ingredientName])).entries()]]), 'Start a stocktake') : '';
  const list = v.stocktakes.map(st => {
    const rows = st.lines.map(l => { const c = l.counts[l.counts.length - 1]; return [String(l.n), e(l.ingredientName), e(l.supplierLot), `${l.expected} ${e(l.unit)}`, c ? `<span data-stocktake-counted="${st.number}:${l.n}:${c.qty}">${c.qty}</span>${l.counts.length > 1 ? ` (counted ${l.counts.length} times)` : ''}` : 'not counted', c ? `${c.qty - l.expected > 0 ? '+' : ''}${c.qty - l.expected}` : '']; });
    const t = table({ caption: `${st.number} · ${st.location} · counted against the book at ${st.referenceAt.slice(0, 16).replace('T', ' ')}`, head: ['Line', 'Item', 'Batch', 'Book', 'Counted', 'Difference'], numeric: [3, 5], rows, empty: 'No lines.', attrs: `data-stocktake="${e(st.number)}" data-stocktake-status="${st.status}"` });
    const count = st.status === 'counting' && v.can.receive ? form('/v1/stores/stocktakes/count', 'stocktake-count', hidden('stocktake', st.id) + select('line', 'Line', st.lines.map(l => [String(l.n), `${l.n} · ${l.ingredientName} · ${l.supplierLot}`])) + input('counted', 'Quantity counted on the shelf', 'type="number" min="0" required'), 'Record the count')
      + form('/v1/stores/stocktakes/submit', 'stocktake-submit', hidden('stocktake', st.id), 'Send for approval') : '';
    const dec = st.status === 'submitted' && v.can.approve && ![st.openedBy, ...st.lines.flatMap(l => l.counts.map(c => c.by))].includes(v.personId)
      ? form('/v1/stores/stocktakes/decide', 'stocktake-approve', hidden('stocktake', st.id) + select('decision', 'Decision', [['approve', 'Approve the adjustments'], ['recount', 'Send back for a recount'], ['reject', 'Reject']]) + reason('Reason'), 'Record decision') : '';
    const history = `<p data-stocktake-history="${e(st.number)}">${chip(st.status === 'approved' ? 'Approved' : st.status === 'rejected' ? 'Rejected' : st.status === 'submitted' ? 'Waiting for approval' : 'Being counted', st.status === 'rejected' ? 'danger' : st.status === 'approved' ? 'ok' : 'warn')}${(st.decisions ?? []).map(d => ` · ${e(d.outcome)}: ${e(d.reason)}`).join('')}</p>`;
    return history + t + count + dec;
  }).join('');
  return `<p>A stocktake fixes the book quantity of every batch in one store location at the moment it starts. Counters enter what is on the shelf, and any line can be counted again. A different person approves, and only then does the ledger change. Stock that moved after the start is not undone.</p>${open}${list || '<p class="work-empty">No stocktake yet.</p>'}`;
}
function opening(v: View) {
  const unpriced = v.openings.filter(o => o.valuation !== 'recorded' && o.recognisedBy !== v.personId);
  const cost = v.can.cost && unpriced.length ? form('/v1/stores/opening/cost', 'opening-cost', select('opening', 'Recognised kitchen lot', unpriced.map(o => [o.id, `${o.ingredientName} · ${o.lotCode} · ${o.recognisedQty} ${o.unit}`])) + input('unitCost', 'Cost per base unit in rupees (for example 0.45)', 'required inputmode="decimal"') + input('reference', 'Authority reference', 'required maxlength="40"') + reason('Why this cost'), 'Record the cost') : '';
  const run = v.can.approve ? form('/v1/stores/opening', 'opening-recognise', hidden('runRef', 'RUN-' + key('ob').slice(3, 12).toUpperCase()) , 'Recognise kitchen stock from before Stores') : '';
  return `<p>Stock that the kitchen received directly before Procurement and Stores was switched on is counted once in the ledger, with its own lot code, expiry and use history. Nothing is bought and no cost is invented.</p>
    <p data-opening-count="${v.openings.length}">${v.openings.length} kitchen lot${v.openings.length === 1 ? '' : 's'} recognised so far.</p>${run}
    <p data-opening-costless="${v.openings.filter(o => o.valuation !== 'recorded').length}">${v.openings.filter(o => o.valuation !== 'recorded').length} of them have no recorded cost, so the stock value is shown as incomplete (never as zero). <a href="/temple/stores-reports?kind=valuation">Open the stock valuation report</a>.</p>${cost}`;
}
type VendorView = Awaited<ReturnType<HospitalityServices['vendorPayments']['view']>>;
function vendorPayments(pv: VendorView | null) {
  if (!pv) return '<p class="work-empty">Supplier payment details are visible to purchasing and approval roles.</p>';
  const rows = pv.vendors.flatMap(v => (v.history.length ? v.history : [null]).map(h => [e(v.name), h ? `v${h.version} · ${e(h.account)} · ${e(h.ifsc)}<br><small>${e(h.holder)}</small>${h.reason ? `<br><small>Why: ${e(h.reason)}</small>` : ''}` : 'No payment details yet',
    h ? `<span data-vendor-payment="${e(v.number)}:${h.version}:${h.status}">${h.status === 'pending' ? chip('Awaiting approval', 'warn') : h.status === 'approved' ? chip('In force', 'ok') : chip(h.status, 'neutral')}</span>` : '',
    h && h.status === 'pending' && pv.can.approve && h.proposedBy !== pv.personId ? form('/v1/procurement/vendor-payments/decide', 'vendor-payment-approve', hidden('payment', h.id) + hidden('decision', 'approve') + reason('Reason'), 'Approve new destination') + form('/v1/procurement/vendor-payments/decide', 'vendor-payment-reject', hidden('payment', h.id) + hidden('decision', 'reject') + reason('Reason'), 'Do not approve') : '']));
  const add = pv.can.propose && pv.vendors.length ? form('/v1/procurement/vendor-payments', 'vendor-payment-propose', hidden('requestKey', key('vpd')) + select('vendor', 'Supplier', pv.vendors.map(v => [v.id, v.name])) +
    input('account', 'Account number (only the last four digits are kept)', 'required inputmode="numeric" pattern="\\d{9,18}"') + input('ifsc', 'IFSC', 'required maxlength="11"') + input('holder', 'Account holder name', 'required maxlength="80"') + reason('Why is it changing'), 'Send for independent approval') : '';
  return table({ caption: 'Supplier payment destinations (masked)', head: ['Supplier', 'Destination', 'Status', 'Action'], attrs: 'data-vendor-payments', rows, empty: 'No verified suppliers yet.' }) + add;
}
export function storesLedgerPage(v: View, templeName: string, pv: VendorView | null = null): Panel {
  const banner = v.storesActive ? '<p class="note" data-stores-active>Procurement and Stores is active: the kitchen receives stock only through stores issues.</p>' : '<p class="note" data-stores-inactive>Procurement and Stores is not yet active for this temple. The kitchen can still receive stock directly.</p>';
  const low = v.lowStock.length ? `<p class="note" data-low-stock>Below the minimum: ${v.lowStock.map(x => `${e(x.name)} (${x.onHand} of ${x.min})`).join(', ')}</p>` : '';
  return drawer({ id: 'page-title', title: 'Stock ledger', subtitle: `${templeName} · what is in stores and the kitchen, what is reserved, held and free to issue`, close: storesUrl, back: storesUrl, backLabel: 'Procurement and stores',
    body: banner + low + section('Stock position', balances(v)) + section('Deliveries waiting for an independent count', verifications(v), { id: 'verifications' }) + section('Item catalogue', catalogue(v), { id: 'catalogue' }) +
      section('Kitchen material requests', material(v), { id: 'material' }) + section('Stocktake', stocktakes(v), { id: 'stocktake' }) + section('Emergency purchase', emergencySection({ ...v.emergency, can: { raise: v.can.emergencyRaise, approve: v.can.emergencyApprove, review: v.can.emergencyReview }, personId: v.personId }), { id: 'emergency' }) + section('Damage, expiry, loss and disposal', disposals(v), { id: 'disposals' }) + section('Kitchen stock from before Stores', opening(v), { id: 'opening' }) + section('Supplier payment details', vendorPayments(pv), { id: 'vendor-payments' }) });
}
