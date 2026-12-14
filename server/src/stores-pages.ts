import { guide } from './workflow.ts';
// Module 7 screens: the temple stores page (purchase requests, stores lots, issues) with right-drawer create, review, receive, issue and
// lineage drill-downs, and the Ministry stores oversight page (counts per temple in scope, lineage drawer). Forms submit through drawer.js;
// every action and read is authorized by src/stores.ts.
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { ministryStoresLineageUrl, ministryStoresUrl, storesLineageUrl, storesLotUrl, storesRequestUrl, storesUrl } from './hospitality-http.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import type { PurchaseRequest } from './hospitality-store.ts';
import { form, hidden, historyList, input, ist, key, reason, select } from './hospitality-view.ts';
import { chip, countLinks, section, table } from './layout.ts';
import { storesPolicy } from './stores-policy.ts';
import { balancesOf } from './stores.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel } | null;
type StoresView = Awaited<ReturnType<HospitalityServices['stores']['overview']>>;
type Lineage = Awaited<ReturnType<HospitalityServices['stores']['lineage']>>;
type MinistryView = Awaited<ReturnType<HospitalityServices['stores']['ministryView']>>;
export const newRequestUrl = storesUrl + '/requests/new';
const expiry = (d?: string) => !d || d === storesPolicy.noExpirySentinel ? 'No expiry' : d;
const statusChip = (s: PurchaseRequest['status'] | 'approved' | 'rejected') => s === 'pending' ? chip('Awaiting decision', 'warn') : s === 'approved' ? chip('Approved', 'ok')
  : s === 'partially_received' ? chip('Partially received', 'warn') : s === 'received' ? chip('Received in full', 'ok') : chip('Rejected', 'danger');
function kitchenStatus(i: StoresView['issues'][number]) {
  const ack = i.ack;
  const state = !ack ? 'awaiting_kitchen_confirmation' : ack.matches && ack.receivedQty === i.quantity ? 'closed_successfully' : 'discrepancy';
  const badge = !ack ? chip('Awaiting kitchen confirmation', 'warn') : state === 'closed_successfully'
    ? chip('Closed — Successfully', 'ok') : chip('Discrepancy — Review required', 'danger');
  const details = ack ? `<br><small data-issue-ack="${e(i.number)}:${ack.matches}">Received ${ack.receivedQty} of ${i.quantity} ${e(i.unit)} · ${e(ack.by)} · ${e(ist(ack.at))}${ack.note ? ' · ' + e(ack.note) : ''}</small>` : '';
  return `<span data-kitchen-issue-status="${e(i.number)}:${state}">${badge}${details}</span>`;
}
const okChip = (ok: boolean) => ok ? chip('Reconciled', 'ok') : chip('Does not reconcile', 'danger');
const pendingNote = (pending: { id: string; rule: string }[]) => `<details class="note" data-stores-pending><summary>Demo defaults awaiting departmental confirmation (${pending.map(p => p.id).join(', ')})</summary><ul>${
  pending.map(p => `<li><strong>${e(p.id)}</strong> ${e(p.rule)}</li>`).join('')}</ul></details>`;

function storesPage(v: StoresView, templeName: string) {
  const requests = table({ caption: 'Purchase requests', head: ['Number', 'Ingredient', 'Approved', 'Required by', 'Received / accepted', 'Status'], numeric: [2, 4], attrs: 'data-requests',
    rows: v.requests.map(r => [`<a data-opens-drawer href="${e(storesRequestUrl(r.id))}" data-request="${e(r.number)}">${e(r.number)}</a>`, e(r.ingredientName), `${r.quantity} ${e(r.unit)}`,
      e(r.requiredBy), `<span data-request-received="${e(r.number)}:${r.receivedQty}">${r.receivedQty}</span> / <span data-request-accepted="${e(r.number)}:${r.acceptedQty}">${r.acceptedQty}</span> ${e(r.unit)}`, `<span data-request-status="${e(r.number)}:${r.status}">${statusChip(r.status)}</span>`]),
    empty: 'No purchase requests yet.' });
  const lots = table({ caption: 'Stores lots', head: ['Supplier lot', 'Ingredient', 'Accepted', 'Issued', 'On hand', 'Expiry', 'Check'], numeric: [2, 3, 4], attrs: 'data-stores-lots',
    rows: v.recon.map(r => [`<a data-opens-drawer href="${e(storesLotUrl(r.lot.id))}" data-stores-lot="${e(r.lot.supplierLot)}">${e(r.lot.supplierLot)}</a>`, e(r.lot.ingredientName),
      `${r.accepted} ${e(r.unit)}`, `${r.issued} ${e(r.unit)}`, `<span data-on-hand="${e(r.lot.supplierLot)}:${r.onHand}">${r.onHand} ${e(r.unit)}</span>`, e(expiry(r.lot.expiresOn)),
      `<span data-lot-reconciled="${e(r.lot.supplierLot)}:${r.ok}">${okChip(r.ok)}</span>`]), empty: 'Nothing received into stores yet.' });
  const ackCell = (i: StoresView['issues'][number]) => kitchenStatus(i) +
    (!i.ack && v.can.acknowledge && i.issuedBy !== v.personId ? form('/v1/stores/issues/acknowledge', 'issue-acknowledge', hidden('issue', i.id) + input('receivedQty', `Received (${i.unit})`, `type="number" min="0" max="${i.quantity}" value="${i.quantity}" required`) +
      input('note', 'Note (needed when short)', 'minlength="5" maxlength="200"'), 'Acknowledge') : '');
  const issues = table({ caption: 'Issues to the kitchen', head: ['Number', 'Supplier lot', 'Ingredient', 'Quantity', 'Issued', 'Kitchen acknowledgement'], numeric: [3], attrs: 'data-issues',
    rows: v.issues.slice(0, 50).map(i => [`<a data-opens-drawer href="${e(storesLineageUrl(i.number))}" data-issue="${e(i.number)}">${e(i.number)}</a>`, e(i.supplierLot), e(i.ingredientName),
      `${i.quantity} ${e(i.unit)}${i.location ? `<br><small>from ${e(i.location)}</small>` : ''}`, e(ist(i.issuedAt)), ackCell(i)]), empty: 'No issues yet.' });
  const movementLabel = { qc: 'Quality check', return: 'Return to supplier', transfer: 'Transfer', count: 'Stock count' } as const;
  const movementAction = (m: StoresView['movements'][number]) => m.status === 'in_transit' && v.can.receive && m.by !== v.personId
      ? form('/v1/stores/transfers/receive', 'transfer-receive', hidden('movement', m.id), 'Receive at ' + m.toLocation)
    : m.status === 'pending_approval' && v.can.approve && m.by !== v.personId
      ? form('/v1/stores/counts/decide', 'count-approve', hidden('movement', m.id) + hidden('decision', 'approve') + reason('Reason for approval'), 'Approve adjustment')
        + form('/v1/stores/counts/decide', 'count-reject', hidden('movement', m.id) + hidden('decision', 'reject') + reason('Reason for rejection'), 'Reject', true) : '';
  const movements = table({ caption: 'Quality checks, returns, transfers and counts', head: ['Number', 'Type', 'Supplier lot', 'Detail', 'Status', 'Action'], attrs: 'data-movements',
    rows: v.movements.slice(0, 50).map(m => [`<span data-movement="${e(m.number)}">${e(m.number)}</span><br><small>${e(m.by)} · ${e(ist(m.at))}</small>`, movementLabel[m.type], e(m.supplierLot),
      m.type === 'qc' ? `${e(m.qcResult ?? '')}: ${e(m.reason ?? '')}` : m.type === 'return' ? `${m.quantity} ${e(m.unit)} from ${e(m.location)}: ${e(m.reason ?? '')}`
        : m.type === 'transfer' ? `${m.quantity} ${e(m.unit)} ${e(m.location)} → ${e(m.toLocation ?? '')}` : `${e(m.location)}: book ${m.bookQty}, counted ${m.countedQty} (${(m.deltaQty ?? 0) > 0 ? '+' : ''}${m.deltaQty})${m.reason ? ' · ' + e(m.reason) : ''}`,
      `<span data-movement-status="${e(m.number)}:${m.status}">${e(m.status.replace(/_/g, ' '))}</span>`, movementAction(m)]), empty: 'None yet.' });
  const x = v.exceptions;
  const exceptions = '<div data-stores-exceptions>' + countLinks('Stores exceptions', [
    [x.unacknowledged, 'issues awaiting the kitchen', 'issues'], [x.short, 'received short', 'issues'],
    [x.countsPending, 'counts awaiting approval', 'movements'], [x.inTransit, 'transfers in transit', 'movements'],
    [x.qcBlocked, 'lots on QC hold or failed', 'lots'],
  ]) + '</div>';
  const lookup = `<form class="filters filters-inline" method="get" action="${storesUrl}/lineage" data-lineage-lookup><label>Trace a request, receipt, issue, supplier lot or kitchen batch <input name="ref" required maxlength="80" spellcheck="false"></label><button type="submit" class="btn-secondary">Trace</button></form>`;
  const banner = v.moduleState === 'active' ? '' : `<p class="note" data-stores-module="${e(v.moduleState)}">The prasada module is <strong>${e(v.moduleState.replace('_', ' '))}</strong> for this temple; stores actions that feed the kitchen are refused until the Ministry activates it.</p>`;
  return drawer({ id: 'page-title', title: 'Procurement and stores', subtitle: `${templeName} · ${v.today} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview',
    actions: v.can.raise ? `<a class="button" data-opens-drawer href="${newRequestUrl}" data-new-request>New purchase request</a>` : '',
    body: banner + (v.moduleState === 'active' && v.can.raise ? v.ingredients.length ?
      guide('Buy ingredients', 'Choose New purchase request. Enter the ingredient, quantity and date needed. A different person reviews your request.') :
      guide('No ingredients yet', 'Ask the kitchen lead to add ingredients in Kitchen production before you request a purchase.') : '') + exceptions + lookup +
      `<details class="note"><summary>How purchase approval and lot tracking work</summary><p>Another authorised person reviews each purchase request. The storekeeper records deliveries against approved requests. The supplier’s lot code follows accepted stock through kitchen issues and production batches. Every step and refusal is recorded.</p></details>` +
      pendingNote(v.pending) + section('Purchase requests', requests) + section('Stores lots', lots, { id: 'lots' }) +
      section('Issues to the kitchen', issues, { id: 'issues' }) + section('Stores movements', movements, { id: 'movements' }) });
}
function newRequestDrawer(v: StoresView) {
  const body = v.can.raise && v.ingredients.length ? form('/v1/stores/requests', 'request-create', hidden('requestKey', key('pr')) + select('ingredient', 'Ingredient', v.ingredients.map(i => [i.id, `${i.name} (${i.unit})`])) +
      input('quantity', 'Quantity (in the ingredient unit)', 'type="number" min="1" required') + input('purpose', 'Purpose', 'required minlength="5" maxlength="200"') +
      input('requiredBy', 'Required by (IST)', `type="date" min="${e(v.today)}" required`) + '<p class="consequence">The request waits for a decision by a different authorized approver.</p>', 'Submit request')
    : v.can.raise ? '<p>Add the ingredient in Kitchen production → Ingredients and stock first.</p>' : '<p>Purchase requests are raised by the kitchen lead or the executive officer.</p>';
  return drawer({ id: 'request-new-title', title: 'New purchase request', subtitle: 'One ingredient', close: storesUrl, body });
}
function requestDrawer(v: StoresView, r: PurchaseRequest) {
  const receipts = v.receipts.filter(g => g.requestId === r.id);
  const remaining = r.quantity - r.receivedQty;
  const decision = r.status === 'pending' && v.can.approve ? section('Decision', r.requestedBy === v.personId ? '<p data-own-request>You raised this request; a different approver decides it.</p>'
    : form('/v1/stores/requests/decide', 'request-approve', hidden('request', r.id) + hidden('decision', 'approve') + reason('Reason for approval'), 'Approve request')
      + form('/v1/stores/requests/decide', 'request-reject', hidden('request', r.id) + hidden('decision', 'reject') + reason('Reason for rejection'), 'Reject', true)) : '';
  const receive = (r.status === 'approved' || r.status === 'partially_received') && v.can.receive ? section('Record a goods receipt', form('/v1/stores/receipts', 'receipt-record',
    hidden('request', r.id) + hidden('requestKey', key('grn')) + input('supplier', 'Supplier', 'required minlength="2" maxlength="80"') +
    input('supplierRef', 'Supplier reference (invoice or delivery challan)', 'required maxlength="64" spellcheck="false"') + input('supplierLot', 'Supplier lot code', 'required maxlength="32" spellcheck="false"') +
    input('receivedQty', `Received (${r.unit}, at most ${remaining} more of ${r.quantity} approved)`, `type="number" min="1" required`) + input('acceptedQty', `Accepted (${r.unit})`, 'type="number" min="0" required') +
    input('rejectedQty', `Rejected (${r.unit})`, 'type="number" min="0" value="0" required') + input('rejectionReason', 'Rejection reason (when anything is rejected)', 'maxlength="200"') +
    input('expiresOn', 'Expiry (IST, where applicable)', `type="date" min="${e(v.today)}"`) + '<p class="consequence">Received must equal accepted plus rejected, and everything received (rejected included) counts toward the approved quantity. Accepted quantity enters stores under this supplier lot.</p>', 'Record receipt')) : '';
  const list = table({ caption: 'Goods receipts', head: ['Receipt', 'Supplier lot', 'Received / accepted / rejected'], attrs: 'data-receipts',
    rows: receipts.map(g => [`<a data-opens-drawer href="${e(storesLineageUrl(g.number))}" data-receipt="${e(g.number)}">${e(g.number)}</a><br><small>${e(ist(g.receivedAt))}</small>`,
      `${e(g.supplierLot)}<br><small>expiry ${e(expiry(g.expiresOn))}</small>`, `${g.receivedQty} / ${g.acceptedQty} / ${g.rejectedQty} ${e(g.unit)}` + (g.rejectionReason ? `<br><small>${e(g.rejectionReason)}</small>` : '')]), empty: 'Nothing received yet.' });
  return drawer({ id: 'request-title', title: 'Purchase request ' + r.number, subtitle: `${r.ingredientName} · ${r.quantity} ${r.unit}`, close: storesUrl,
    body: `<dl data-request-detail="${e(r.number)}:${r.status}"><dt>Status</dt><dd>${statusChip(r.status)}</dd><dt>Purpose</dt><dd>${e(r.purpose)}</dd><dt>Required by</dt><dd>${e(r.requiredBy)}</dd>` +
      `<dt>Requested</dt><dd>${e(r.requestedBy)} · ${e(ist(r.requestedAt))}</dd>` +
      (r.decision ? `<dt>Decision</dt><dd data-decision="${e(r.decision.outcome)}">${e(r.decision.outcome)} by ${e(r.decision.by)} · ${e(ist(r.decision.at))} · ${e(r.decision.reason)}${r.decision.authorityReference ? ` · authority ${e(r.decision.authorityReference)}` : ''}</dd>` : '') +
      `<dt>Received / accepted / rejected</dt><dd data-request-quantities="${r.receivedQty}|${r.acceptedQty}|${r.rejectedQty}">${r.receivedQty} / ${r.acceptedQty} / ${r.rejectedQty} ${e(r.unit)}</dd></dl>` +
      decision + list + receive + `<p><a data-opens-drawer href="${e(storesLineageUrl(r.number))}" data-trace="${e(r.number)}">Trace this request forward</a></p><h3>History</h3>${historyList(r.history)}` });
}
function lotDrawer(v: StoresView, r: StoresView['recon'][number]) {
  const lot = r.lot;
  const balances = balancesOf(lot), places = Object.keys(balances);
  const where = select('location', 'Store location', places.map(p => [p, `${p} (${balances[p]} ${lot.unit})`]));
  const qcBlocked = lot.qc?.status === 'held' || lot.qc?.status === 'failed';
  const qc = v.can.qc && lot.qc?.status !== 'failed' ? section('Quality check', form('/v1/stores/qc', 'qc-record', hidden('storesLot', lot.id) + hidden('requestKey', key('qc')) +
    select('result', 'Result', [['passed', 'Passed: may be issued'], ['held', 'Hold: not issued until checked again'], ['failed', 'Failed: return to the supplier']]) +
    input('note', 'Note', 'required minlength="5" maxlength="200"') + input('certificateRef', 'Certificate or report reference (optional)', 'maxlength="64" spellcheck="false"'), 'Record check')) : '';
  const ret = v.can.receive && lot.onHand > 0 ? section('Return to the supplier', form('/v1/stores/returns', 'return-record', hidden('storesLot', lot.id) + hidden('requestKey', key('rts')) + where +
    input('quantity', `Quantity (${lot.unit})`, 'type="number" min="1" required') + input('reason', 'Reason', 'required minlength="5" maxlength="200"') +
    input('supplierRef', 'Supplier reference (optional)', 'maxlength="64" spellcheck="false"'), 'Record return')) : '';
  const transfer = v.can.issue && lot.onHand > 0 && lot.qc?.status !== 'failed' ? section('Transfer to another store location', form('/v1/stores/transfers', 'transfer-dispatch', hidden('storesLot', lot.id) + hidden('requestKey', key('trf')) +
    select('from', 'From', places.map(p => [p, `${p} (${balances[p]} ${lot.unit})`])) + input('to', 'To (location code)', 'required pattern="[a-z0-9][a-z0-9-]{1,23}" maxlength="24"') +
    input('quantity', `Quantity (${lot.unit})`, 'type="number" min="1" required') + '<p class="consequence">A different storekeeper receives it at the destination.</p>', 'Dispatch')) : '';
  const count = v.can.receive ? section('Stock count', form('/v1/stores/counts', 'count-record', hidden('storesLot', lot.id) + hidden('requestKey', key('cnt')) + where +
    input('counted', `Counted (${lot.unit})`, 'type="number" min="0" required') + input('reason', 'Reason for any difference', 'maxlength="200"') +
    '<p class="consequence">A difference is applied only when a different approver approves it, and only if nothing moved at that location since the count.</p>', 'Record count')) : '';
  const issue = v.can.issue && lot.onHand > 0 && !qcBlocked ? section('Issue to the kitchen', form('/v1/stores/issues', 'issue-record', hidden('storesLot', lot.id) + hidden('requestKey', key('iss')) +
    (places.length > 1 ? where : '') + input('quantity', `Quantity (${lot.unit}, ${lot.onHand} on hand)`, `type="number" min="1" required`) +
    '<p class="consequence">The kitchen receives it under the same supplier lot code; production batches consume it first-expiring first.</p>', 'Issue to kitchen')) : '';
  const checks = Object.entries(r.checks).map(([k, ok]) => `<li data-check="${e(k)}:${ok}">${ok ? '✓' : '✗'} ${e(k.replace(/([A-Z])/g, ' $1').toLowerCase())}</li>`).join('');
  return drawer({ id: 'lot-title', title: 'Stores lot ' + lot.supplierLot, subtitle: `${lot.ingredientName} · ${lot.supplier}`, close: storesUrl,
    body: `<dl data-lot-detail="${e(lot.supplierLot)}"><dt>Accepted</dt><dd>${r.accepted} ${e(lot.unit)}</dd><dt>Issued</dt><dd>${r.issued} ${e(lot.unit)}</dd><dt>On hand</dt><dd data-lot-on-hand="${r.onHand}">${r.onHand} ${e(lot.unit)}</dd>` +
      `<dt>Expiry</dt><dd>${e(expiry(lot.expiresOn))}</dd><dt>Kitchen</dt><dd data-kitchen="${r.kitchenReceived}|${r.kitchenRemaining}|${r.batchConsumption}">received ${r.kitchenReceived}, remaining ${r.kitchenRemaining}, consumed by batches ${r.batchConsumption}${r.discarded ? `, discarded ${r.discarded}` : ''}</dd>` +
      `<dt>Locations</dt><dd data-lot-locations="${e(places.map(p => p + ':' + balances[p]).join(','))}">${places.map(p => `${e(p)} ${balances[p]}`).join(' · ')}${lot.inTransitQty ? ` · in transit ${lot.inTransitQty}` : ''}</dd>` +
      `<dt>Quality check</dt><dd data-lot-qc="${e(lot.qc?.status ?? 'none')}">${lot.qc ? `${e(lot.qc.status)} by ${e(lot.qc.by)} · ${e(lot.qc.note)}` : 'Not checked'}</dd>` +
      (lot.returnedQty ? `<dt>Returned</dt><dd>${lot.returnedQty} ${e(lot.unit)}</dd>` : '') + (lot.countAdjustedQty ? `<dt>Count adjustments</dt><dd>${lot.countAdjustedQty} ${e(lot.unit)}</dd>` : '') +
      `<dt>Reconciliation</dt><dd>${okChip(r.ok)}<ul class="checks">${checks}</ul></dd></dl>` + qc + issue + transfer + ret + count +
      table({ caption: 'Receipts into this lot', head: ['Receipt', 'Request', 'Supplier reference', 'Accepted'], numeric: [3], rows: lot.receipts.map(x => [e(x.number), e(x.requestNumber), e(x.supplierRef), String(x.quantity)]), empty: '' }) +
      table({ caption: 'Issues from this lot', head: ['Issue', 'Quantity', 'When'], numeric: [1], attrs: 'data-lot-issues', rows: lot.issues.map(x => [e(x.number), String(x.quantity), e(ist(x.at))]), empty: 'Not issued yet.' }) +
      `<p><a data-opens-drawer href="${e(storesLineageUrl(lot.supplierLot))}" data-trace="${e(lot.supplierLot)}">Trace this lot both ways</a></p>` });
}
// Lineage body as numbered steps that fit the drawer; links re-root the trace at another record (forward from a request, backward from a batch).
function lineageBody(l: Lineage, link: (ref: string) => string) {
  const a = (ref: string, attr: string) => `<a data-opens-drawer href="${e(link(ref))}" ${attr}="${e(ref)}">${e(ref)}</a>`;
  const step = (n: number, title: string, body: string) => `<section class="lineage-step"><h3>${n}. ${e(title)}</h3>${body}</section>`;
  const requests = l.requests.length ? l.requests.map(r => `<dl data-lineage-requests><dt>Request</dt><dd>${a(r.number, 'data-lineage-request')}</dd><dt>Ingredient</dt><dd>${e(r.ingredientName)} · approved ${r.quantity} · received ${r.receivedQty} · accepted ${r.acceptedQty} ${e(r.unit)}</dd>` +
    `<dt>Raised</dt><dd>${e(r.requestedBy)} · ${e(ist(r.requestedAt))}</dd><dt>Decision</dt><dd>${r.decision ? `<span data-lineage-decision="${e(r.number)}:${e(r.decision.outcome)}">${statusChip(r.decision.outcome)} by ${e(r.decision.by)} · ${e(ist(r.decision.at))} · “${e(r.decision.reason)}”${r.decision.authorityReference ? ` · authority ${e(r.decision.authorityReference)}` : ''}</span>` : 'awaiting decision'}</dd></dl>`).join('') : '<p>No request in this lineage.</p>';
  const receipts = table({ caption: 'Goods receipts', head: ['Receipt', 'Supplier lot', 'Received / accepted / rejected'], attrs: 'data-lineage-receipts',
    rows: l.receipts.map(g => [a(g.number, 'data-lineage-receipt'), e(g.supplierLot), `${g.receivedQty} / ${g.acceptedQty} / ${g.rejectedQty} ${e(g.unit)}`]), empty: 'None.' });
  const lots = l.storesLots.length ? l.storesLots.map(r => `<dl data-lineage-lots><dt>Supplier lot</dt><dd>${a(r.lot.supplierLot, 'data-lineage-lot')} · ${e(r.lot.supplier)} · expiry ${e(expiry(r.lot.expiresOn))}</dd>` +
    `<dt>Stores</dt><dd>accepted ${r.accepted}${r.countAdjustment ? ` ${r.countAdjustment < 0 ? "−" : "+"} count adjustment ${Math.abs(r.countAdjustment)}` : ""} = on hand ${r.onHand} + issued ${r.issued}${r.ritualIssued ? ` + issued to rituals ${r.ritualIssued}` : ""}${r.returned ? ` + returned to supplier ${r.returned}` : ""} ${e(r.unit)}</dd><dt>Kitchen</dt><dd>received ${r.kitchenReceived} = remaining ${r.kitchenRemaining} + used by batches ${r.batchConsumption}${r.discarded ? ` + discarded ${r.discarded}` : ''}</dd>` +
    `<dt>Check</dt><dd><span data-lineage-reconciled="${e(r.lot.supplierLot)}:${r.ok}">${okChip(r.ok)}</span></dd></dl>`).join('') : '<p>None.</p>';
  const issues = table({ caption: 'Issues to the kitchen', head: ['Issue', 'Quantity', 'When', 'Kitchen acknowledgement'], numeric: [1], attrs: 'data-lineage-issues',
    rows: l.issues.map(i => [a(i.number, 'data-lineage-issue'), `${i.quantity} ${e(i.unit)}`, e(ist(i.issuedAt)), kitchenStatus(i)]), empty: 'None.' });
  const batches = table({ caption: 'Production batches', head: ['Batch', 'Offering', 'From this lineage'], numeric: [2], attrs: 'data-lineage-batches',
    rows: l.batches.map(b => [a(b.batch.batchCode, 'data-lineage-batch'), `${e(b.offering)} · ${e(b.serviceDate)} · produced ${b.batch.producedQty}${b.otherLots.length ? ` · also ${e(b.otherLots.join(', '))}` : ''}`,
      `<span data-batch-consumed="${e(b.batch.batchCode)}:${b.fromTheseLots}">${b.fromTheseLots}</span>`]), empty: 'Not consumed yet.' });
  const events = l.events ? step(6, 'Evidence (allowed and refused)', table({ caption: 'Evidence', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-lineage-events',
    rows: l.events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
      x.outcome === 'allowed' ? chip('allowed', 'ok') : chip('refused: ' + (x.reason ?? ''), 'danger')]), empty: '' })) : '';
  return `<p data-lineage-root="${e(l.root.kind)}:${e(l.root.label)}">Traced from <strong>${e(l.root.label)}</strong> (${e(l.root.kind.replace(/([A-Z])/g, ' $1').toLowerCase())}): upstream to the request and decision, downstream to the batches. ` +
    `${okChip(l.reconciled)}</p>` + step(1, 'Purchase request and decision', requests) + step(2, 'Goods receipts', receipts) + step(3, 'Stores lot', lots) +
    step(4, 'Issues to the kitchen', issues) + step(5, 'Production batches that consumed it', batches) + events;
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
export async function storesTemplePage(h: HospitalityServices, session: string, name: string, [b, c]: (string | undefined)[], query: URLSearchParams): Promise<Routed> {
  const v = await h.stores.overview(session);
  const main = storesPage(v, name);
  if (!b) return { main };
  if (b === 'requests' && c === 'new') return { main, drawer: newRequestDrawer(v) };
  if (b === 'requests' && c) { const r = v.requests.find(x => x.id === c); return r ? { main, drawer: requestDrawer(v, r) } : null; }
  if (b === 'lots' && c) { const r = v.recon.find(x => x.lot.id === c); return r ? { main, drawer: lotDrawer(v, r) } : null; }
  if (b === 'lineage' && !c) {
    const ref = query.get('ref') ?? '';
    const l = await optional(() => h.stores.lineage(session, { ref }));
    return { main, drawer: drawer({ id: 'lineage-title', title: 'Lineage ' + ref, subtitle: 'Request → decision → receipt → stores lot → issue → kitchen lot → batch', close: storesUrl,
      body: l ? lineageBody(l, storesLineageUrl) : '<p data-lineage-missing>No purchase request, receipt, issue, supplier lot or batch with this reference at this temple.</p>' }) };
  }
  return null;
}

function ministryPage(v: MinistryView) {
  const rows = v.rows.map(r => [`<span data-ministry-stores="${e(r.temple.id)}">${e(r.temple.name)}</span>`, e(r.temple.jurisdiction), String(r.requests.pending), String(r.requests.approved + r.requests.partial),
    String(r.requests.received), String(r.requests.rejected), String(r.receipts), String(r.issues), `${r.reconciledLots}/${r.lots}`,
    `<form method="get" action="${ministryStoresUrl}/lineage" class="filters-inline"><input type="hidden" name="temple" value="${e(r.temple.id)}"><label class="sr-only" for="ref-${e(r.temple.id)}">Reference</label><input id="ref-${e(r.temple.id)}" name="ref" required maxlength="80" placeholder="Request, lot or batch"><button type="submit" class="btn-secondary">Trace</button></form>`]);
  return drawer({ id: 'page-title', title: 'Procurement and stores', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + v.scope.jurisdiction : ''}`, close: '/ministry',
    body: `<p class="note">Counts and lot reconciliation for the temples in your scope only. Trace a request number, supplier lot or batch code to see its full lineage.</p>` + pendingNote(v.pending) +
      section('Temples', table({ caption: 'Stores by temple', head: ['Temple', 'District', 'Awaiting decision', 'Open', 'Received', 'Rejected', 'Receipts', 'Issues', 'Lots reconciled', 'Trace'],
        numeric: [2, 3, 4, 5, 6, 7], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-stores-table' })) });
}
export async function storesMinistryPage(h: HospitalityServices, session: string, [b]: (string | undefined)[], query: URLSearchParams, onlyTemple?: string): Promise<Routed> {
  const all = await h.stores.ministryView(session);
  const v = onlyTemple ? { ...all, rows: all.rows.filter(r=>r.temple.id===onlyTemple) } : all;
  if (onlyTemple && !v.rows.length) return null;
  const main = ministryPage(v);
  if (!b) return { main };
  if (b === 'lineage') {
    const temple = query.get('temple') ?? '', ref = query.get('ref') ?? '';
    const l = await optional(() => h.stores.lineage(session, { temple, ref }));
    return { main, drawer: drawer({ id: 'lineage-title', title: 'Lineage ' + ref, subtitle: v.rows.find(r => r.temple.id === temple)?.temple.name ?? '', close: ministryStoresUrl,
      body: l ? lineageBody(l, x => ministryStoresLineageUrl(temple, x)) : '<p data-lineage-missing>No record with this reference at this temple.</p>' }) };
  }
  return null;
}
