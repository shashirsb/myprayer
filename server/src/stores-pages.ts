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
import { goodsKinds } from './hospitality-store.ts';
import type { GoodsKind } from './hospitality-store.ts';
import { chip, countLinks, section, table } from './layout.ts';
import { storesPolicy } from './stores-policy.ts';
import { balancesOf } from './stores.ts';
import { personCard, roleEmptyCard } from './eticket-path.ts';
import { storesLedgerPage } from './stores-ledger-pages.ts';
import type { People } from './eticket-path.ts';
import { acknowledgeForm, movingNow, requestPath, yourWork } from './stores-path.ts';
import { amount, day, personName } from './work-path.ts';
import { districtName } from './district-name.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel } | null;
type StoresView = Awaited<ReturnType<HospitalityServices['stores']['overview']>>;
type Lineage = Awaited<ReturnType<HospitalityServices['stores']['lineage']>>;
type MinistryView = Awaited<ReturnType<HospitalityServices['stores']['ministryView']>>;
export const newRequestUrl = storesUrl + '/requests/new';
const expiry = (d?: string) => !d || d === storesPolicy.noExpirySentinel ? 'No expiry' : d;
const statusChip = (s: PurchaseRequest['status'] | 'approved' | 'rejected') => s === 'pending' ? chip('Awaiting decision', 'warn') : s === 'approved' ? chip('Approved', 'ok')
  : s === 'partially_received' ? chip('Partially received', 'warn') : s === 'received' ? chip('Received in full', 'ok') : chip('Rejected', 'danger');
// GK-1: what each kind of purchase is called on screen ("Kitchen ingredients" when the request has no goods kind).
export const kindLabel = (goods?: { kind: GoodsKind }) => goods ? goodsKinds[goods.kind].replace(/ \(.*\)$/, '') : 'Kitchen ingredients';
function kitchenStatus(i: StoresView['issues'][number], who: (login: string) => string = x => x) {
  if (i.destination === 'handout') return `<span data-kitchen-issue-status="${e(i.number)}:handed_out">${chip('Handed out', 'ok')}<br><small data-handed-to="${e(i.number)}">to ${e(i.handedTo ?? '')} · by ${e(who(i.issuedBy))}</small></span>`;
  const ack = i.ack;
  const state = !ack ? 'awaiting_kitchen_confirmation' : ack.matches && ack.receivedQty === i.quantity ? 'closed_successfully' : 'discrepancy';
  const badge = !ack ? chip('Awaiting kitchen confirmation', 'warn') : state === 'closed_successfully'
    ? chip('Closed — Successfully', 'ok') : chip('Discrepancy — Review required', 'danger');
  const details = ack ? `<br><small data-issue-ack="${e(i.number)}:${ack.matches}">Received ${ack.receivedQty} of ${i.quantity} ${e(i.unit)} · ${e(who(ack.by))} · ${e(ist(ack.at))}${ack.note ? ' · ' + e(ack.note) : ''}</small>` : '';
  return `<span data-kitchen-issue-status="${e(i.number)}:${state}">${badge}${details}</span>`;
}
// Unit as a word for a count ("40 / 38 / 2 pieces"); g and ml stay as they are.
const unitWord = (u: string) => amount(2, u).replace(/^2 /, '');
const okChip = (ok: boolean) => ok ? chip('Reconciled', 'ok') : chip('Does not reconcile', 'danger');
const pendingNote = (pending: { id: string; rule: string }[]) => `<details class="note" data-stores-pending><summary>Demo defaults awaiting departmental confirmation (${pending.map(p => p.id).join(', ')})</summary><ul>${
  pending.map(p => `<li><strong>${e(p.id)}</strong> ${e(p.rule)}</li>`).join('')}</ul></details>`;

function storesPage(v: StoresView, templeName: string, people: People = {}) {
  const who = (login: string) => personName(people, login);
  const requests = table({ caption: 'Purchase requests', head: ['Number', 'Item', 'Approved', 'Required by', 'Received / accepted', 'Status'], numeric: [2, 4], attrs: 'data-requests',
    rows: v.requests.map(r => [`<a data-opens-drawer href="${e(storesRequestUrl(r.id))}" data-request="${e(r.number)}">${e(r.number)}</a>`, `${e(r.ingredientName)}<br><small data-request-kind="${e(r.number)}:${e(r.goods?.kind ?? 'kitchen')}">${e(kindLabel(r.goods))}</small>`, e(amount(r.quantity, r.unit)),
      e(r.requiredBy), `<span data-request-received="${e(r.number)}:${r.receivedQty}">${r.receivedQty}</span> / <span data-request-accepted="${e(r.number)}:${r.acceptedQty}">${r.acceptedQty}</span> ${e(unitWord(r.unit))}`, `<span data-request-status="${e(r.number)}:${r.status}">${statusChip(r.status)}</span>`]),
    empty: 'No purchase requests yet.' });
  const lots = table({ caption: 'Stores lots', head: ['Supplier lot', 'Item', 'Accepted', 'Issued', 'On hand', 'Expiry', 'Check'], numeric: [2, 3, 4], attrs: 'data-stores-lots',
    rows: v.recon.map(r => [`<a data-opens-drawer href="${e(storesLotUrl(r.lot.id))}" data-stores-lot="${e(r.lot.supplierLot)}">${e(r.lot.supplierLot)}</a>`, e(r.lot.ingredientName),
      `${r.accepted} ${e(unitWord(r.unit))}`, `${r.issued} ${e(unitWord(r.unit))}`, `<span data-on-hand="${e(r.lot.supplierLot)}:${r.onHand}">${r.onHand} ${e(unitWord(r.unit))}</span>`, e(expiry(r.lot.expiresOn)),
      `<span data-lot-reconciled="${e(r.lot.supplierLot)}:${r.ok}">${okChip(r.ok)}</span>`]), empty: 'Nothing received into stores yet.' });
  const ackCell = (i: StoresView['issues'][number]) => kitchenStatus(i, who) +
    (!i.ack && i.destination !== 'handout' && v.can.acknowledge && i.issuedBy !== v.personId ? form('/v1/stores/issues/acknowledge', 'issue-acknowledge', hidden('issue', i.id) + input('receivedQty', `Received (${i.unit})`, `type="number" min="0" max="${i.quantity}" value="${i.quantity}" required`) +
      input('note', 'Note (needed when short)', 'minlength="5" maxlength="200"'), 'Acknowledge') : '');
  const issues = table({ caption: 'Sent out from stores', head: ['Number', 'Batch', 'Item', 'Quantity', 'Sent out', 'Received by'], numeric: [3], attrs: 'data-issues',
    rows: v.issues.slice(0, 50).map(i => [`<a data-opens-drawer href="${e(storesLineageUrl(i.number))}" data-issue="${e(i.number)}">${e(i.number)}</a>`, e(i.supplierLot), e(i.ingredientName),
      `${i.quantity} ${e(unitWord(i.unit))}${i.location ? `<br><small>from ${e(i.location)}</small>` : ''}`, e(ist(i.issuedAt)), ackCell(i)]), empty: 'No issues yet.' });
  const movementLabel = { qc: 'Quality check', return: 'Return to supplier', transfer: 'Transfer', count: 'Stock count' } as const;
  const movementAction = (m: StoresView['movements'][number]) => m.status === 'in_transit' && v.can.receive && m.by !== v.personId
      ? form('/v1/stores/transfers/receive', 'transfer-receive', hidden('movement', m.id) + input('receivedQty', `Quantity that arrived (up to ${m.quantity}; leave empty if all of it)`, 'type="number" min="0" max="' + m.quantity + '"'), 'Receive at ' + m.toLocation)
        + form('/v1/stores/transfers/reject', 'stock-transfer-refuse', hidden('movement', m.id) + reason('Why it is refused'), 'Refuse and send back', true)
    : m.status === 'in_transit' && v.can.issue && m.by === v.personId ? form('/v1/stores/transfers/cancel', 'stock-transfer-cancel', hidden('movement', m.id) + reason('Why it is called back'), 'Cancel this transfer', true)
    : m.status === 'discrepancy' && v.can.approve && m.received?.by !== v.personId
      ? form('/v1/stores/transfers/resolve', 'stock-transfer-settle', hidden('movement', m.id) + select('outcome', `Missing ${m.shortfall} ${m.unit}`, [['return', 'It goes back to the sender'], ['write_off', 'It is lost in transit (written off)']]) + reason('Reason'), 'Settle the difference')
    : m.type === 'return' && !m.credit && v.can.credit && m.by !== v.personId
      ? form('/v1/stores/returns/credit', 'stock-return-credit', hidden('movement', m.id) + input('amount', 'Credit note amount (rupees)', 'required inputmode="decimal"') + input('reference', 'Credit note number', 'required maxlength="64" spellcheck="false"') + reason('Reason'), 'Record the credit note')
    : m.status === 'pending_approval' && v.can.approve && m.by !== v.personId
      ? form('/v1/stores/counts/decide', 'count-approve', hidden('movement', m.id) + hidden('decision', 'approve') + reason('Reason for approval'), 'Approve adjustment')
        + form('/v1/stores/counts/decide', 'count-reject', hidden('movement', m.id) + hidden('decision', 'reject') + reason('Reason for rejection'), 'Reject', true) : '';
  const movements = table({ caption: 'Quality checks, returns, transfers and counts', head: ['Number', 'Type', 'Supplier lot', 'Detail', 'Status', 'Action'], attrs: 'data-movements',
    rows: v.movements.slice(0, 50).map(m => [`<span data-movement="${e(m.number)}">${e(m.number)}</span><br><small>${e(who(m.by))} · ${e(ist(m.at))}</small>`, movementLabel[m.type], e(m.supplierLot),
      m.type === 'qc' ? `${e(m.qcResult ?? '')}: ${e(m.reason ?? '')}` : m.type === 'return' ? `${m.quantity} ${e(m.unit)} from ${e(m.location)}: ${e(m.reason ?? '')}${m.credit ? ` · <span data-return-credit="${e(m.number)}">credit note ${e(m.credit.reference)} for ₹${(m.credit.amountMinor / 100).toFixed(2)}</span>` : ''}${m.replacedBy ? ` · replaced by ${e(m.replacedBy.number)}` : ''}`
        : m.type === 'transfer' ? `${m.quantity} ${e(m.unit)} ${e(m.location)} → ${e(m.toLocation ?? '')}` : `${e(m.location)}: book ${m.bookQty}, counted ${m.countedQty} (${(m.deltaQty ?? 0) > 0 ? '+' : ''}${m.deltaQty})${m.reason ? ' · ' + e(m.reason) : ''}`,
      `<span data-movement-status="${e(m.number)}:${m.status}">${e(m.status.replace(/_/g, ' '))}</span>`, movementAction(m)]), empty: 'None yet.' });
  const x = v.exceptions;
  const exceptions = '<div data-stores-exceptions>' + countLinks('Stores exceptions', [
    [x.unacknowledged, 'kitchen deliveries to confirm', 'issues'], [x.short, 'received short', 'issues'],
    [x.countsPending, 'counts awaiting approval', 'movements'], [x.inTransit, 'transfers in transit', 'movements'],
    [x.qcBlocked, 'lots on QC hold or failed', 'lots'],
  ]) + '</div>';
  const lookup = `<form class="filters filters-inline" method="get" action="${storesUrl}/lineage" data-lineage-lookup><label>Trace a request, delivery, batch or hand-out number <input name="ref" required maxlength="80" spellcheck="false"></label><button type="submit" class="btn-secondary">Trace</button></form>`;
  const eo = people['executive-officer']?.[0];
  // GK-1: other goods are open while the prasada or the procurement module is active; kitchen ingredients only with prasada (PS-6).
  const open = v.moduleState === 'active' || v.goodsOpen;
  const banner = v.moduleState === 'active' ? '' : v.goodsOpen
    ? `<p class="note" data-stores-module="${e(v.moduleState)}" data-goods-open>Other goods can be bought now. Kitchen ingredients open with the Food and prasada module (now ${e(v.moduleState.replace('_', ' '))}).</p>`
    : `<div class="note work-blocked" data-stores-module="${e(v.moduleState)}"><p><strong>Procurement and stores is not open yet.</strong> It opens with the Food and prasada module or the Procurement module (Food and prasada is now ${e(v.moduleState.replace('_', ' '))}). Until the Ministry opens one, requests and deliveries are refused. The Executive Officer asks the Ministry under Modules.</p>${eo ? personCard(eo, 'executive-officer', 'Ask') : roleEmptyCard('executive-officer', 'Ask')}</div>`;
  const work = open ? yourWork(v, people) : [];
  const mine = `<div class="work-now" data-your-work="${work.length}"><h2>Your work</h2>${work.length ? `<div class="work-cards">${work.join('')}</div>`
    : `<p class="work-empty">Nothing is waiting for you right now.${v.can.raise && open ? ' To buy something, press New purchase request.' : ''}</p>`}</div>`;
  const moving = `<div class="work-moving" data-moving-now><h2>Moving now</h2>${movingNow(v, people)}</div>`;
  const old = (open && v.can.raise ? guide('Buy something', 'Choose New purchase request and pick what kind of purchase it is. Kitchen ingredients come from the kitchen list; anything else (bulbs, pooja items, cleaning supplies...) you name yourself. A different person reviews your request.') : '') + exceptions + lookup +
      `<details class="note"><summary>How purchase approval and batch tracking work</summary><p>Another authorised person reviews each purchase request. The storekeeper records deliveries against approved requests. Other goods are handed out to a named person or place. For kitchen ingredients, the batch number on the supplier’s sack follows the stock into the kitchen and into what the kitchen cooks. Every step and refusal is recorded.</p></details>` +
      pendingNote(v.pending) + section('Purchase requests', requests) + section('Stock batches in stores', lots, { id: 'lots' }) +
      section('Sent out from stores', issues, { id: 'issues' }) + section('Quality checks, returns, transfers and counts', movements, { id: 'movements' });
  return drawer({ id: 'page-title', title: 'Procurement and stores', subtitle: `${templeName} · buy what the temple needs, receive deliveries, send ingredients to the kitchen and hand out other goods`, close: '/temple', back: '/temple', backLabel: 'Overview',
    actions: (v.can.raise ? `<a class="button" data-opens-drawer href="${newRequestUrl}" data-new-request>New purchase request</a> ` : '') + `<a class="button btn-secondary" href="${storesUrl}/ledger" data-stock-ledger>Stock ledger</a>`,
    body: banner + mine + moving + `<details class="path-more stores-more" data-stores-more><summary>More details: counts, tracing, rules and every record</summary><div class="path-more-body">${old}</div></details>` });
}
function newRequestDrawer(v: StoresView, people: People = {}) {
  const approvers = (people['appointed-administrator'] ?? []).filter(p => p.login !== v.personId).slice(0, 2);
  const goesTo = `<div class="path-who"><b>Goes to</b><div class="person-grid">${approvers.length ? approvers.map(p => personCard(p, 'appointed-administrator')).join('') : roleEmptyCard('appointed-administrator')}</div></div>`;
  const soon = new Date(Date.parse(v.today + 'T00:00:00Z') + 3 * 86_400_000).toISOString().slice(0, 10);
  if (!v.can.raise) return drawer({ id: 'request-new-title', title: 'New purchase request', close: storesUrl, body: '<p>Purchase requests are raised by the kitchen lead, the procurement administrator or the executive officer.</p>' });
  // GK-1: the first question is the kind of purchase. Kitchen ingredients keep the ingredient list; every other kind names the item and its unit.
  // Only the chosen kind's fieldset is enabled (drawer.js [data-kind-switch]), so the form posts either `ingredient` or `item` + `unit`.
  const kitchenOpen = v.moduleState === 'active';
  // Kitchen ingredients are one kind among the others (listed before "Other goods").
  const general = v.goodsOpen ? Object.entries(goodsKinds) as [string, string][] : [];
  const kinds: [string, string][] = [...general.filter(k => k[0] !== 'other'), ...(kitchenOpen ? [['kitchen', 'Kitchen ingredients (rice, ghee, jaggery...)'] as [string, string]] : []),
    ...general.filter(k => k[0] === 'other')];
  if (!kinds.length) return drawer({ id: 'request-new-title', title: 'New purchase request', close: storesUrl, body: '<p>Procurement and stores is not open yet. The Executive Officer asks the Ministry under Modules.</p>' });
  // The kitchen lead (who confirms kitchen deliveries) starts on kitchen ingredients; everyone else on the first other kind.
  const chosen = kitchenOpen && v.ingredients.length && v.can.acknowledge ? 'kitchen' : kinds.find(k => k[0] !== 'kitchen')?.[0] ?? 'kitchen';
  const part = (kind: 'kitchen' | 'goods', inner: string) => {
    const on = kind === 'kitchen' ? chosen === 'kitchen' : chosen !== 'kitchen';
    return `<fieldset class="form-group" data-kind-only="${kind}"${on ? '' : ' hidden disabled'}>${inner}</fieldset>`;
  };
  const kitchen = kitchenOpen ? part('kitchen', (v.ingredients.length
    ? select('ingredient', 'Which ingredient', v.ingredients.map(i => [i.id, `${i.name} (counted in ${i.unit})`])) +
      input('quantity', 'How much, in the unit shown above (for example 50000 g = 50 kg)', 'type="number" min="1" required')
    : '<p data-no-ingredients>No kitchen ingredients are set up yet. The kitchen lead adds them first in Kitchen (Ingredients and stock), for example rice in grams. Then ask for it here.</p>') + '<p class="consequence">Goes to the kitchen when it arrives.</p>') : '';
  const units: [string, string][] = v.goodsUnits.map(u => [u, u === 'piece' ? 'pieces' : u === 'box' ? 'boxes' : u === 'kg' ? 'kg' : u + 's']);
  const goods = v.goodsOpen ? part('goods', input('item', 'What is needed (for example: LED bulb 9W, white)', 'required minlength="2" maxlength="80"') +
    input('quantity', 'How many', 'type="number" min="1" required') + select('unit', 'Counted in', units, 'piece') + '<p class="consequence">Kept in stores when it arrives, then handed out to a person or place.</p>') : '';
  const body = '<p class="drawer-lead">Say what is needed, how much and by when. A different person approves it, then the storekeeper records the delivery.</p>' + goesTo +
    form('/v1/stores/requests', 'request-create', hidden('requestKey', key('pr')) +
      `<label>What kind of purchase is this? <select name="kind" required data-kind-switch>${kinds.map(([k, l]) => `<option value="${e(k)}"${k === chosen ? ' selected' : ''}>${e(l)}</option>`).join('')}</select></label>` +
      kitchen + goods +
      select('department', 'Which department is it for?', [['kitchen', 'Kitchen'], ['housekeeping', 'Housekeeping'], ['accommodation', 'Accommodation'], ['maintenance', 'Maintenance'], ['pooja', 'Pooja and rituals'], ['office', 'Office'], ['other', 'Other']]) +
      input('purpose', 'What it is for (for example: replace fused bulbs in the main hall)', 'required minlength="5" maxlength="200"') +
      input('requiredBy', 'Needed by', `type="date" min="${e(v.today)}" value="${e(soon)}" required`) +
      '', 'Send for approval');
  return drawer({ id: 'request-new-title', title: 'New purchase request', subtitle: 'One item per request', close: storesUrl, body });
}
function requestDrawer(v: StoresView, r: PurchaseRequest, people: People = {}) {
  const who = (login: string) => personName(people, login);
  const receipts = v.receipts.filter(g => g.requestId === r.id);
  const own = r.status === 'pending' && v.can.approve && r.requestedBy === v.personId ? '<p data-own-request>You raised this request; a different approver decides it.</p>' : '';
  const list = table({ caption: 'Deliveries recorded', head: ['Delivery record', 'Batch number', 'Received / accepted / rejected'], attrs: 'data-receipts',
    rows: receipts.map(g => [`<a data-opens-drawer href="${e(storesLineageUrl(g.number))}" data-receipt="${e(g.number)}">${e(g.number)}</a><br><small>${e(ist(g.receivedAt))} · ${e(who(g.receivedBy))}</small>`,
      `${e(g.supplierLot)}<br><small>use by ${e(expiry(g.expiresOn))}</small>`, `${g.receivedQty} / ${g.acceptedQty} / ${g.rejectedQty} ${e(unitWord(g.unit))}` + (g.rejectionReason ? `<br><small>${e(g.rejectionReason)}</small>` : '')]), empty: 'Nothing received yet.' });
  const facts = `<dl data-request-detail="${e(r.number)}:${r.status}"><dt>Status</dt><dd>${statusChip(r.status)}</dd><dt>What it is for</dt><dd>${e(r.purpose)}</dd><dt>Needed by</dt><dd>${e(day(r.requiredBy))} (${e(r.requiredBy)})</dd>` +
      `<dt>Asked by</dt><dd>${e(who(r.requestedBy))} · ${e(ist(r.requestedAt))}</dd>` +
      (r.decision ? `<dt>Decision</dt><dd data-decision="${e(r.decision.outcome)}">${e(r.decision.outcome)} by ${e(who(r.decision.by))} · ${e(ist(r.decision.at))} · ${e(r.decision.reason)}${r.decision.authorityReference ? ` · authority ${e(r.decision.authorityReference)}` : ''}</dd>` : '') +
      `<dt>Received / accepted / rejected</dt><dd data-request-quantities="${r.receivedQty}|${r.acceptedQty}|${r.rejectedQty}">${r.receivedQty} / ${r.acceptedQty} / ${r.rejectedQty} ${e(unitWord(r.unit))} (${e(amount(r.acceptedQty, r.unit))} accepted)</dd></dl>`;
  const more = facts + list + `<p><a data-opens-drawer href="${e(storesLineageUrl(r.number))}" data-trace="${e(r.number)}">Trace this request forward</a></p><h3>History</h3>${historyList(r.history)}`;
  return drawer({ id: 'request-title', title: 'Purchase request ' + r.number, subtitle: `${r.ingredientName} · ${amount(r.quantity, r.unit)}`, close: storesUrl, status: statusChip(r.status),
    body: own + requestPath(v, r, people, more) });
}
function lotDrawer(v: StoresView, r: StoresView['recon'][number], people: People = {}) {
  const who = (login: string) => personName(people, login);
  const lot = r.lot;
  const balances = balancesOf(lot), places = Object.keys(balances);
  const where = select('location', 'Store location', places.map(p => [p, `${p} (${balances[p]} ${lot.unit})`]));
  const qcBlocked = lot.qc?.status === 'held' || lot.qc?.status === 'failed';
  // GK-1: the quality check is the kitchen's food check (meal.hygiene.record); other goods have none, except to lift a hold recorded earlier.
  const qc = (!lot.goods || qcBlocked) && v.can.qc && lot.qc?.status !== 'failed' ? section('Quality check', form('/v1/stores/qc', 'qc-record', hidden('storesLot', lot.id) + hidden('requestKey', key('qc')) +
    select('result', 'Result', [['passed', 'Passed: may be issued'], ['held', 'Hold: not issued until checked again'], ['failed', 'Failed: return to the supplier']]) +
    input('note', 'Note', 'required minlength="5" maxlength="200"') + input('certificateRef', 'Certificate or report reference (optional)', 'maxlength="64" spellcheck="false"'), 'Record check')) : '';
  const ret = v.can.receive && lot.onHand > 0 ? section('Return to the supplier', form('/v1/stores/returns', 'return-record', hidden('storesLot', lot.id) + hidden('requestKey', key('rts')) + where +
    input('quantity', `Quantity (${lot.unit})`, 'type="number" min="1" required') + input('reason', 'Reason', 'required minlength="5" maxlength="200"') +
    input('supplierRef', 'Supplier reference (optional)', 'maxlength="64" spellcheck="false"'), 'Record return')) : '';
  const transfer = v.can.issue && lot.onHand > 0 && lot.qc?.status !== 'failed' ? section('Transfer to another store location', form('/v1/stores/transfers', 'transfer-dispatch', hidden('storesLot', lot.id) + hidden('requestKey', key('trf')) +
    select('from', 'From', places.map(p => [p, `${p} (${balances[p]} ${lot.unit})`])) + input('to', 'To (location code)', 'required pattern="[a-z0-9][a-z0-9\\-]{1,23}" maxlength="24"') +
    input('quantity', `Quantity (${lot.unit})`, 'type="number" min="1" required') + '<p class="consequence">A different storekeeper receives it at the destination.</p>', 'Dispatch')) : '';
  const count = v.can.receive ? section('Stock count', form('/v1/stores/counts', 'count-record', hidden('storesLot', lot.id) + hidden('requestKey', key('cnt')) + where +
    input('counted', `Counted (${lot.unit})`, 'type="number" min="0" required') + input('reason', 'Reason for any difference', 'maxlength="200"') +
    '<p class="consequence">A difference is applied only when a different approver approves it, and only if nothing moved at that location since the count.</p>', 'Record count')) : '';
  // GK-1: other goods are handed out to a person or place instead of being sent to the kitchen.
  const handout = lot.goods && v.can.issue && lot.onHand > 0 && !qcBlocked ? section('Hand out', form('/v1/stores/issues', 'goods-handout', hidden('storesLot', lot.id) + hidden('requestKey', key('iss')) +
    (places.length > 1 ? where : '') + input('quantity', `How many to hand out (${amount(lot.onHand, lot.unit)} in stock)`, `type="number" min="1" max="${lot.onHand}" required`) +
    input('handedTo', 'Given to whom or where (for example: Electrician Ravi, main hall)', 'required minlength="3" maxlength="120"') +
    '<p class="consequence">The stock leaves stores and the hand-out is recorded with your name.</p>', 'Hand out')) : '';
  const issue = lot.goods ? handout : v.can.issue && lot.onHand > 0 && !qcBlocked ? section('Send to the kitchen', form('/v1/stores/issues', 'issue-record', hidden('storesLot', lot.id) + hidden('requestKey', key('iss')) +
    (places.length > 1 ? where : '') + input('quantity', `How much to send (${lot.unit}; ${lot.onHand} in stock = ${amount(lot.onHand, lot.unit)})`, `type="number" min="1" max="${lot.onHand}" required`) +
    '<p class="consequence">The kitchen receives it under the same supplier lot code; production batches consume it first-expiring first.</p>', 'Issue to kitchen')) : '';
  // GK-1: the kitchen checks say nothing about other goods (they never reach the kitchen), so they are not listed for them.
  const checks = Object.entries(r.checks).filter(([k]) => !lot.goods || !/kitchen/i.test(k)).map(([k, ok]) => `<li data-check="${e(k)}:${ok}">${ok ? '✓' : '✗'} ${e(k.replace(/([A-Z])/g, ' $1').toLowerCase())}</li>`).join('');
  // One primary job by role: the storekeeper sends stock to the kitchen, the kitchen lead checks quality; the rest stays one click away.
  const primary = issue || qc;
  const others = [issue ? qc : '', transfer, ret, count].filter(Boolean).join('');
  const lead = qcBlocked ? `On quality hold: ${lot.qc!.note}. ${lot.goods ? 'It cannot be handed out' : 'It cannot go to the kitchen'} until it is checked again.`
    : lot.onHand > 0 ? `${amount(lot.onHand, lot.unit)} in stock. ${issue ? (lot.goods ? 'Hand out what is needed.' : 'Send what the kitchen needs.') : qc ? 'Check the quality before it is used.' : ''}` : 'Nothing left in stock from this batch.';
  const handedOut = lot.goods ? v.issues.filter(i => i.storesLotId === lot.id) : [];
  const facts = `<dl data-lot-detail="${e(lot.supplierLot)}"><dt>Kind</dt><dd>${e(kindLabel(lot.goods))}</dd><dt>Accepted into stores</dt><dd>${e(amount(r.accepted, lot.unit))}</dd><dt>${lot.goods ? 'Handed out' : 'Sent to the kitchen'}</dt><dd>${e(amount(r.issued, lot.unit))}</dd><dt>In stock</dt><dd data-lot-on-hand="${r.onHand}">${e(amount(r.onHand, lot.unit))}</dd>` +
      `<dt>Use by</dt><dd>${e(expiry(lot.expiresOn))}</dd>` + (lot.goods ? '' : `<dt>In the kitchen</dt><dd data-kitchen="${r.kitchenReceived}|${r.kitchenRemaining}|${r.batchConsumption}">received ${r.kitchenReceived}, left ${r.kitchenRemaining}, cooked ${r.batchConsumption}${r.discarded ? `, thrown away ${r.discarded}` : ''}</dd>`) +
      `<dt>Where it is kept</dt><dd data-lot-locations="${e(places.map(p => p + ':' + balances[p]).join(','))}">${places.map(p => `${e(p)} ${balances[p]}`).join(' · ')}${lot.inTransitQty ? ` · on the way ${lot.inTransitQty}` : ''}</dd>` +
      (lot.goods ? '' : `<dt>Quality check</dt><dd data-lot-qc="${e(lot.qc?.status ?? 'none')}">${lot.qc ? `${e(lot.qc.status)} by ${e(who(lot.qc.by))} · ${e(lot.qc.note)}` : 'Not checked'}</dd>`) +
      (lot.returnedQty ? `<dt>Returned</dt><dd>${lot.returnedQty} ${e(unitWord(lot.unit))}</dd>` : '') + (lot.countAdjustedQty ? `<dt>Count adjustments</dt><dd>${lot.countAdjustedQty} ${e(unitWord(lot.unit))}</dd>` : '') +
      `<dt>Does it add up?</dt><dd>${okChip(r.ok)}<ul class="checks">${checks}</ul></dd></dl>` +
      table({ caption: 'Deliveries into this batch', head: ['Delivery record', 'Request', 'Bill or challan', 'Accepted'], numeric: [3], rows: lot.receipts.map(x => [e(x.number), e(x.requestNumber), e(x.supplierRef), String(x.quantity)]), empty: '' }) +
      (lot.goods ? table({ caption: 'Handed out from this batch', head: ['Record', 'Quantity', 'Given to', 'When'], numeric: [1], attrs: 'data-lot-issues',
        rows: handedOut.map(x => [e(x.number), String(x.quantity), `${e(x.handedTo ?? '')}<br><small>by ${e(who(x.issuedBy))}</small>`, e(ist(x.issuedAt))]), empty: 'Not handed out yet.' })
      : table({ caption: 'Sent to the kitchen from this batch', head: ['Record', 'Quantity', 'When'], numeric: [1], attrs: 'data-lot-issues', rows: lot.issues.map(x => [e(x.number), String(x.quantity), e(ist(x.at))]), empty: 'Not sent yet.' })) +
      `<p><a data-opens-drawer href="${e(storesLineageUrl(lot.supplierLot))}" data-trace="${e(lot.supplierLot)}">Trace this batch both ways</a></p>`;
  return drawer({ id: 'lot-title', title: `${lot.ingredientName}, batch ${lot.supplierLot}`, subtitle: `From ${lot.supplier} · ${amount(lot.onHand, lot.unit)} in stock`, close: storesUrl, status: okChip(r.ok),
    body: `<p class="drawer-lead" data-lot-lead>${e(lead)}</p>` + (primary ? `<div class="path-act lot-primary">${primary}</div>` : '') +
      (others ? `<details class="path-more lot-others"><summary>Other things you can do with this stock</summary><div class="path-more-body">${others}</div></details>` : '') +
      `<details class="path-more"><summary>More details: quantities, where it is kept, quality and records</summary><div class="path-more-body">${facts}</div></details>` });
}
// Lineage body as numbered steps that fit the drawer; links re-root the trace at another record (forward from a request, backward from a batch).
function lineageBody(l: Lineage, link: (ref: string) => string, who: (login: string) => string = x => x) {
  const a = (ref: string, attr: string) => `<a data-opens-drawer href="${e(link(ref))}" ${attr}="${e(ref)}">${e(ref)}</a>`;
  const step = (n: number, title: string, body: string) => `<section class="lineage-step"><h3>${n}. ${e(title)}</h3>${body}</section>`;
  const requests = l.requests.length ? l.requests.map(r => `<dl data-lineage-requests><dt>Request</dt><dd>${a(r.number, 'data-lineage-request')}</dd><dt>Item</dt><dd>${e(r.ingredientName)} (${e(kindLabel(r.goods))}) · approved ${r.quantity} · received ${r.receivedQty} · accepted ${r.acceptedQty} ${e(unitWord(r.unit))}</dd>` +
    `<dt>Asked by</dt><dd>${e(who(r.requestedBy))} · ${e(ist(r.requestedAt))}</dd><dt>Decision</dt><dd>${r.decision ? `<span data-lineage-decision="${e(r.number)}:${e(r.decision.outcome)}">${statusChip(r.decision.outcome)} by ${e(who(r.decision.by))} · ${e(ist(r.decision.at))} · “${e(r.decision.reason)}”${r.decision.authorityReference ? ` · authority ${e(r.decision.authorityReference)}` : ''}</span>` : 'waiting for a decision'}</dd></dl>`).join('') : '<p>This stock did not come from a purchase request.</p>';
  const receipts = table({ caption: 'Deliveries', head: ['Delivery', 'Supplier batch', 'Received / accepted / sent back'], attrs: 'data-lineage-receipts',
    rows: l.receipts.map(g => [a(g.number, 'data-lineage-receipt'), e(g.supplierLot), `${g.receivedQty} / ${g.acceptedQty} / ${g.rejectedQty} ${e(unitWord(g.unit))}`]), empty: 'None.' });
  const lots = l.storesLots.length ? l.storesLots.map(r => `<dl data-lineage-lots><dt>Supplier batch</dt><dd>${a(r.lot.supplierLot, 'data-lineage-lot')} · ${e(r.lot.supplier)} · expiry ${e(expiry(r.lot.expiresOn))}</dd>` +
    `<dt>Stores</dt><dd>accepted ${r.accepted}${r.countAdjustment ? ` ${r.countAdjustment < 0 ? "−" : "+"} count adjustment ${Math.abs(r.countAdjustment)}` : ""} = on hand ${r.onHand} + ${r.lot.goods ? 'handed out' : 'issued'} ${r.issued}${r.ritualIssued ? ` + issued to rituals ${r.ritualIssued}` : ""}${r.returned ? ` + returned to supplier ${r.returned}` : ""} (${e(amount(2, r.unit).replace(/^2 /, ''))})</dd>${r.lot.goods ? '' : `<dt>Kitchen</dt><dd>received ${r.kitchenReceived} = remaining ${r.kitchenRemaining} + used by batches ${r.batchConsumption}${r.discarded ? ` + discarded ${r.discarded}` : ''}</dd>`}` +
    `<dt>Adds up?</dt><dd><span data-lineage-reconciled="${e(r.lot.supplierLot)}:${r.ok}">${okChip(r.ok)}</span></dd></dl>`).join('') : '<p>None.</p>';
  // GK-1: a trace of other goods (bulbs, pooja items...) ends with who received them; it has no kitchen and no cooked batches.
  const goodsOnly = (l.requests.length + l.storesLots.length) > 0 && l.requests.every(r => r.goods) && l.storesLots.every(x => x.lot.goods);
  const issues = table({ caption: goodsOnly ? 'Handed out' : 'Sent to the kitchen', head: ['Record', 'Quantity', 'When', goodsOnly ? 'Given to' : 'Kitchen confirmed'], numeric: [1], attrs: 'data-lineage-issues',
    rows: l.issues.map(i => [a(i.number, 'data-lineage-issue'), e(amount(i.quantity, i.unit)), e(ist(i.issuedAt)), kitchenStatus(i, who)]), empty: goodsOnly ? 'Nothing handed out yet.' : 'Nothing sent yet.' });
  const batches = table({ caption: 'Cooked batches', head: ['Batch', 'Offering', 'Used from this stock'], numeric: [2], attrs: 'data-lineage-batches',
    rows: l.batches.map(b => [a(b.batch.batchCode, 'data-lineage-batch'), `${e(b.offering)} · ${e(b.serviceDate)} · produced ${b.batch.producedQty}${b.otherLots.length ? ` · also ${e(b.otherLots.join(', '))}` : ''}`,
      `<span data-batch-consumed="${e(b.batch.batchCode)}:${b.fromTheseLots}">${b.fromTheseLots}</span>`]), empty: 'Not consumed yet.' });
  const events = l.events ? step(goodsOnly ? 5 : 6, 'Every recorded step (allowed and refused)', table({ caption: 'Evidence', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-lineage-events',
    rows: l.events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(who(x.actor))} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
      x.outcome === 'allowed' ? chip('allowed', 'ok') : chip('refused: ' + (x.reason ?? ''), 'danger')]), empty: '' })) : '';
  const verdict = !l.reconciled ? 'Something does not add up. Look at step 3 for the batch that is off, and call the storekeeper.'
    : goodsOnly ? 'Everything is accounted for, from the request to the people who received it.' : 'Every gram is accounted for, from the request to the cooked batches.';
  return `<p class="drawer-lead" data-lineage-root="${e(l.root.kind)}:${e(l.root.label)}">Where <strong>${e(l.root.label)}</strong> came from and where it went. ${okChip(l.reconciled)}</p><p data-lineage-verdict>${verdict}</p>` +
    step(1, 'Who asked and who approved', requests) + step(2, 'Deliveries', receipts) + step(3, 'In stores', lots) +
    step(4, goodsOnly ? 'Handed out' : 'Sent to the kitchen', issues) + (goodsOnly ? '' : step(5, 'Cooked batches that used it', batches)) + events;
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
export async function storesTemplePage(h: HospitalityServices, session: string, name: string, [b, c]: (string | undefined)[], query: URLSearchParams, people: People = {}): Promise<Routed> {
  if (b === 'ledger' && !c) { const lv = await h.storesLedger.ledger(session, { ingredient: query.get('ingredient') }); const pv = await optional(() => h.vendorPayments.view(session)).catch(() => null) as Awaited<ReturnType<HospitalityServices['vendorPayments']['view']>> | null; return { main: storesLedgerPage(lv, name, pv) }; }
  const v = await h.stores.overview(session);
  const main = storesPage(v, name, people);
  if (!b) return { main };
  if (b === 'requests' && c === 'new') return { main, drawer: newRequestDrawer(v, people) };
  if (b === 'requests' && c) { const r = v.requests.find(x => x.id === c); return r ? { main, drawer: requestDrawer(v, r, people) } : null; }
  if (b === 'lots' && c) { const r = v.recon.find(x => x.lot.id === c); return r ? { main, drawer: lotDrawer(v, r, people) } : null; }
  if (b === 'lineage' && !c) {
    const ref = query.get('ref') ?? '';
    const l = await optional(() => h.stores.lineage(session, { ref }));
    return { main, drawer: drawer({ id: 'lineage-title', title: 'Trace ' + ref, subtitle: 'From the request to where it went', close: storesUrl,
      body: l ? lineageBody(l, storesLineageUrl, login => personName(people, login)) : '<p data-lineage-missing>No purchase request, receipt, issue, supplier lot or batch with this reference at this temple.</p>' }) };
  }
  return null;
}

function ministryCard(r: MinistryView['rows'][number], people: People) {
  const offLots = r.lots - r.reconciledLots, waiting = r.requests.pending;
  const look = offLots > 0 ? `${offLots} stock batch${offLots === 1 ? ' does' : 'es do'} not add up` : waiting > 0 ? `${waiting} request${waiting === 1 ? '' : 's'} waiting for the temple's decision` : '';
  const eo = people['executive-officer']?.[0];
  const trace = `<form method="get" action="${ministryStoresUrl}/lineage" class="filters-inline"><input type="hidden" name="temple" value="${e(r.temple.id)}"><label for="mref-${e(r.temple.id)}">Trace a request, batch or delivery</label><input id="mref-${e(r.temple.id)}" name="ref" required maxlength="80" placeholder="For example SR/000001"><button type="submit" class="btn-secondary">Trace</button></form>`;
  return `<article class="ministry-card stores-temple-card" data-ministry-stores-card="${e(r.temple.id)}" data-tone="${look ? 'urgent' : 'calm'}">
    <p class="path-eyebrow">${look ? 'Needs a look' : 'All in order'}</p><h3>${e(r.temple.name)}</h3>
    <p>${look ? e(look) + '.' : 'Every stock batch adds up and nothing is waiting.'} ${r.requests.received} delivered, ${r.issues} sent out from stores, ${r.reconciledLots} of ${r.lots} batches add up.</p>
    ${eo ? personCard(eo, 'executive-officer', 'Temple contact') : roleEmptyCard('executive-officer', 'Temple contact')}${trace}</article>`;
}
function ministryPage(v: MinistryView, people: Record<string, People> = {}) {
  const cards = v.rows.length ? `<div class="work-cards ministry-stores-cards" data-ministry-stores-cards>${v.rows.map(r => ministryCard(r, people[r.temple.id] ?? {})).join('')}</div>` : '<p class="work-empty">No temples in your scope.</p>';
  const rows = v.rows.map(r => [`<span data-ministry-stores="${e(r.temple.id)}">${e(r.temple.name)}</span>`, e(districtName(r.temple.jurisdiction)), String(r.requests.pending), String(r.requests.approved + r.requests.partial),
    String(r.requests.received), String(r.requests.rejected), String(r.receipts), String(r.issues), `${r.reconciledLots}/${r.lots}`,
    `<form method="get" action="${ministryStoresUrl}/lineage" class="filters-inline"><input type="hidden" name="temple" value="${e(r.temple.id)}"><label class="sr-only" for="ref-${e(r.temple.id)}">Reference</label><input id="ref-${e(r.temple.id)}" name="ref" required maxlength="80" placeholder="Request, lot or batch"><button type="submit" class="btn-secondary">Trace</button></form>`]);
  return drawer({ id: 'page-title', title: 'Procurement and stores in your temples', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + districtName(v.scope.jurisdiction) : ''} · temples that need a look come first`, close: '/ministry',
    body: cards + `<details class="path-more work-more" data-ministry-stores-more><summary>More details: counts for every temple</summary><div class="path-more-body"><p class="note">Counts and lot reconciliation for the temples in your scope only. Trace a request number, supplier lot or batch code to see its full lineage.</p>` + pendingNote(v.pending) +
      section('Temples', table({ caption: 'Stores by temple', head: ['Temple', 'District', 'Awaiting decision', 'Open', 'Received', 'Rejected', 'Receipts', 'Issues', 'Lots reconciled', 'Trace'],
        numeric: [2, 3, 4, 5, 6, 7], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-stores-table' })) + '</div></details>' });
}
export async function storesMinistryPage(h: HospitalityServices, session: string, [b]: (string | undefined)[], query: URLSearchParams, onlyTemple?: string,
  lookup?: (temple: string) => Promise<People>): Promise<Routed> {
  const all = await h.stores.ministryView(session);
  const v0 = onlyTemple ? { ...all, rows: all.rows.filter(r=>r.temple.id===onlyTemple) } : all;
  if (onlyTemple && !v0.rows.length) return null;
  const needs = (r: MinistryView['rows'][number]) => (r.lots - r.reconciledLots > 0 ? 2 : 0) + (r.requests.pending > 0 ? 1 : 0);
  const v = { ...v0, rows: [...v0.rows].sort((x, y) => needs(y) - needs(x)) };
  const people: Record<string, People> = {};
  if (lookup && !b) for (const r of v.rows.slice(0, 50)) people[r.temple.id] = await lookup(r.temple.id).catch(() => ({}));
  const main = ministryPage(v, people);
  if (!b) return { main };
  if (b === 'lineage') {
    const temple = query.get('temple') ?? '', ref = query.get('ref') ?? '';
    const l = await optional(() => h.stores.lineage(session, { temple, ref }));
    return { main, drawer: drawer({ id: 'lineage-title', title: 'Lineage ' + ref, subtitle: v.rows.find(r => r.temple.id === temple)?.temple.name ?? '', close: ministryStoresUrl,
      body: l ? lineageBody(l, x => ministryStoresLineageUrl(temple, x)) : '<p data-lineage-missing>No record with this reference at this temple.</p>' }) };
  }
  return null;
}
