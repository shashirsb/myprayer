// Procurement and stores, person first (UX phase 1): each purchase request as a path (ask, decide, receive, then send to the kitchen and the
// kitchen confirms, or for other goods hand out), the
// viewer's own jobs as "Your work" cards and everything else as "Moving now" with the person who holds it. Presentation only: every form
// posts to the endpoint the stores page used before (src/stores.ts, src/stores-ops.ts), with the same field names.
import { escapeHtml } from './drawer.ts';
import type { People } from './eticket-path.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import type { PurchaseRequest } from './hospitality-store.ts';
import { form, hidden, input, key, select } from './hospitality-view.ts';
import { storesLedgerUrl, storesLotUrl, storesRequestUrl } from './hospitality-http.ts';
import { amount, day, movingRow, nameOf, workCard, workPath } from './work-path.ts';
import type { WorkStop } from './work-path.ts';

const e = escapeHtml;
export type StoresView = Awaited<ReturnType<HospitalityServices['stores']['overview']>>;
// The temple roles that act in the stores loop (people are read from the roster for these only).
export const storesRoles = ['kitchen-lead', 'executive-officer', 'appointed-administrator', 'asset-custodian', 'procurement-administrator'];
const raisers = ['kitchen-lead', 'procurement-administrator', 'executive-officer'];
export const APPROVE_PURCHASE = 'Checked the quantity and the date. Approved.';
const prefilled = (name: string, label: string, value: string, attrs = 'minlength="5" maxlength="250" required') =>
  `<label>${e(label)} <input name="${e(name)}" value="${e(value)}" ${attrs} autocomplete="off"></label>`;

// Lots filled from a request, and issues sent to the kitchen from those lots.
export function trailOf(v: StoresView, r: PurchaseRequest) {
  const lots = v.lots.filter(l => l.receipts.some(x => x.requestId === r.id));
  const issues = v.issues.filter(i => lots.some(l => l.id === i.storesLotId));
  return { lots, issues };
}
// The role shown under the person who asked: the raiser role they hold (procurement administrator for other goods when unknown).
const askerRole = (people: People, r: PurchaseRequest) => raisers.find(role => people[role]?.some(p => p.login === r.requestedBy)) ?? (r.goods ? 'procurement-administrator' : 'kitchen-lead');
const holder = (people: People, login: string, role: string) => { const p = nameOf(people, login); return p ? { ...p, role } : undefined; };

export function decideForms(r: PurchaseRequest) {
  return form('/v1/stores/requests/decide', 'request-approve', hidden('request', r.id) + hidden('decision', 'approve') + prefilled('reason', 'Reason for approval (you can change it)', APPROVE_PURCHASE), 'Approve request') +
    `<details class="decide-back"><summary>Send it back instead</summary>${form('/v1/stores/requests/decide', 'request-reject', hidden('request', r.id) + hidden('decision', 'reject') +
      `<label>Why it goes back <input name="reason" minlength="5" maxlength="250" required placeholder="For example: quantity too large for one week" autocomplete="off"></label>`, 'Send back', true)}</details>`;
}
// The goods receipt, grouped into who delivered and how much; same fields and names as before. The live sum is a client-side hint only.
export function receiveForm(v: StoresView, r: PurchaseRequest) {
  const remaining = r.quantity - r.receivedQty, replacing = remaining <= 0;   // a fully received request can still take a replacement delivery
  return form('/v1/stores/receipts', 'receipt-record', hidden('request', r.id) + hidden('requestKey', key('grn')) +
    (() => { const done = new Set(v.receipts.map(g => g.replacementOf?.movementId).filter(Boolean)); const options: [string, string][] = [['', 'No, it is a normal delivery'],
      ...v.movements.filter(m => m.type === 'return' && !done.has(m.id) && v.lots.find(l => l.id === m.storesLotId)?.ingredientId === r.ingredientId).map(m => [m.id, `Return ${m.number}: ${m.quantity} ${m.unit} of ${m.ingredientName}`] as [string, string]),
      ...v.receipts.filter(g => g.rejectedQty > 0 && !done.has(g.id) && g.ingredientId === r.ingredientId).map(g => [g.id, `Rejected part of ${g.number}: ${g.rejectedQty} ${g.unit} of ${g.ingredientName}`] as [string, string])];
      return options.length > 1 ? select('replacementOf', 'This delivery replaces goods that went back or were rejected (optional)', options, undefined, true) : ''; })() +
    '<fieldset class="form-group"><legend>Who delivered</legend>' +
    input('supplier', 'Supplier name (for example: Mysuru Rice Traders)', 'required minlength="2" maxlength="80"') +
    input('supplierRef', 'Bill or delivery challan number', 'required maxlength="64" spellcheck="false"') +
    (r.goods ? input('supplierLot', 'Batch number on the box: 2 to 32 letters, digits or / . _ - (optional: the bill number is used when empty)', 'maxlength="32" spellcheck="false" pattern="[A-Za-z0-9][A-Za-z0-9\\/._\\-]{1,31}" title="2 to 32 letters, digits or / . _ - with no spaces." autocomplete="off" autocapitalize="characters"')
      : input('supplierLot', 'Batch number printed on the sack or box: 2 to 32 letters, digits or / . _ -', 'required maxlength="32" spellcheck="false" pattern="[A-Za-z0-9][A-Za-z0-9\\/._\\-]{1,31}" title="2 to 32 letters, digits or / . _ - with no spaces." autocomplete="off" autocapitalize="characters"')) + '</fieldset>' +
    `<fieldset class="form-group" data-receipt-sum><legend>How much (in ${e(r.unit)}; ${e(amount(remaining, r.unit))} still to come)</legend>` +
    input('receivedQty', replacing ? `Received (${r.unit}): the replacement` : `Received (${r.unit}, at most ${remaining} more of ${r.quantity} approved)`, replacing ? 'type="number" min="1" required' : `type="number" min="1" max="${remaining}" value="${remaining}" required`) +
    input('acceptedQty', `Accepted (${r.unit}): good to use`, replacing ? 'type="number" min="0" required' : `type="number" min="0" value="${remaining}" required`) +
    input('rejectedQty', `Rejected (${r.unit}): sent back to the supplier`, 'type="number" min="0" value="0" required') +
    input('rejectionReason', 'Why anything was rejected (needed when rejected is more than 0)', 'maxlength="200"') +
    '<p class="form-sum" data-sum-check aria-live="polite"></p></fieldset>' +
    input('expiresOn', 'Use-by date on the pack (leave empty if none)', `type="date" min="${e(v.today)}"`) +
    '<p class="consequence">Received must equal accepted plus rejected. Everything received, rejected included, counts toward the approved quantity.</p>', 'Record the delivery');
}
export function acknowledgeForm(i: StoresView['issues'][number]) {
  return form('/v1/stores/issues/acknowledge', 'issue-acknowledge', hidden('issue', i.id) + input('receivedQty', `How much arrived (${i.unit})`, `type="number" min="0" max="${i.quantity}" value="${i.quantity}" required`) +
    input('note', 'Note (needed only if less arrived)', 'minlength="5" maxlength="200" placeholder="For example: one bag short"'), 'Confirm it arrived');
}

// The path of one purchase request. `viewer` is the person looking; `can` their powers on the stores page.
export function requestStops(v: StoresView, r: PurchaseRequest, people: People): WorkStop[] {
  const { lots, issues } = trailOf(v, r);
  const me = v.personId;
  const asker = holder(people, r.requestedBy, askerRole(people, r));
  const rejected = r.status === 'rejected';
  const decided = r.status !== 'pending';
  const anyReceived = r.receivedQty > 0;
  const fullyReceived = r.status === 'received';
  const stock = lots.reduce((n, l) => n + l.onHand, 0);
  const sent = issues.reduce((n, i) => n + i.quantity, 0);
  const unconfirmed = issues.filter(i => !i.ack);
  const decider = r.decision ? holder(people, r.decision.by, 'appointed-administrator') : undefined;
  const stops: WorkStop[] = [
    { id: 'ask', title: 'Ask for ' + (r.goods ? r.ingredientName : r.ingredientName.toLowerCase()), state: 'done', who: raisers, mine: false, holder: asker,
      detail: '', status: `${asker?.name ?? r.requestedBy} asked for ${amount(r.quantity, r.unit)} on ${day(r.requestedAt)}` },
    { id: 'decide', title: 'Approve the request', who: ['appointed-administrator'], holder: decided ? decider : undefined,
      mine: !decided && v.can.approve && r.requestedBy !== me,
      state: decided ? 'done' : v.can.approve && r.requestedBy !== me ? 'now' : 'waiting',
      detail: `Check the quantity (${amount(r.quantity, r.unit)}), the purpose and the date it is needed (${day(r.requiredBy)}). A different person from the one who asked decides.`,
      status: rejected ? `Sent back by ${decider?.name ?? r.decision?.by}` : decided ? `Approved by ${decider?.name ?? r.decision?.by}` : undefined,
      form: decideForms(r), after: 'Once approved, the storekeeper records the delivery when the supplier brings it.',
      wait: r.requestedBy === me ? 'Nothing to do. Call the approver if it is needed sooner than the date you gave.' : undefined },
  ];
  if (rejected) return stops;
  // Phase 7 round 2: goods that were rejected at delivery or went back to the supplier can be replaced by a later delivery that names them (the approved quantity is not used up twice).
  const replaced = new Set(v.receipts.map(g => g.replacementOf?.movementId).filter(Boolean));
  const replaceable = v.receipts.filter(g => g.requestId === r.id && g.rejectedQty > 0 && !replaced.has(g.id)).length + v.movements.filter(m => m.type === 'return' && !replaced.has(m.id) && lots.some(l => l.id === m.storesLotId)).length;
  const replaceStop: WorkStop[] = replaceable && decided && v.can.receive ? [{ id: 'replace', title: 'Receive a replacement', who: ['asset-custodian'], mine: true, optional: true, state: 'now',
    detail: `${replaceable} part${replaceable === 1 ? '' : 's'} of this order went back or was rejected. When the supplier brings the replacement, record it and say which it replaces.`, form: receiveForm(v, r), after: 'The replacement is counted in by a different person before it can be used.' }] : [];
  // GK-1: other goods end with a hand-out to a person or place; there is no kitchen and no kitchen confirmation.
  if (r.goods) {
    const handedTo = [...new Set(issues.map(i => i.handedTo).filter(Boolean))].join(', ');
    stops.push(
      { id: 'receive', title: 'Receive the delivery', who: ['asset-custodian', 'procurement-administrator'], mine: decided && !fullyReceived && v.can.receive,
        state: fullyReceived ? 'done' : !decided ? 'later' : v.can.receive ? 'now' : 'waiting',
        detail: `When the supplier delivers, count what arrived and record it against this request. ${anyReceived ? amount(r.receivedQty, r.unit) + ' received so far.' : ''}`.trim(),
        status: fullyReceived ? `${amount(r.acceptedQty, r.unit)} accepted${r.rejectedQty ? `, ${amount(r.rejectedQty, r.unit)} rejected` : ''}` : anyReceived ? `${amount(r.receivedQty, r.unit)} of ${amount(r.quantity, r.unit)} received` : undefined,
        form: receiveForm(v, r), after: 'The accepted goods go into stores. The storekeeper then hands them out where they are needed.',
        wait: decided && !v.can.receive ? 'Tell the storekeeper the day the supplier will come.' : undefined },
      { id: 'handout', title: 'Hand it out', who: ['asset-custodian', 'procurement-administrator'], mine: v.can.issue && stock > 0,
        state: !anyReceived ? 'later' : stock === 0 && fullyReceived ? 'done' : stock > 0 ? (v.can.issue ? 'now' : 'waiting') : sent > 0 ? 'done' : 'later',
        detail: `In stores: ${amount(stock, r.unit)}. Open it and record who gets it, or where it goes.`,
        status: sent ? `${amount(sent, r.unit)} handed out${handedTo ? ' to ' + handedTo : ''}` : fullyReceived && stock === 0 ? 'Nothing in stores to hand out' : undefined,
        form: lots.filter(l => l.onHand > 0).map(l => `<a class="button path-action" data-opens-drawer href="${e(storesLotUrl(l.id))}" data-open-lot="${e(l.supplierLot)}">Open stock ${e(l.supplierLot)} (${e(amount(l.onHand, l.unit))} in stock) →</a>`).join(' ') },
    );
    stops.splice(stops.findIndex(x => x.id === 'receive') + 1, 0, ...replaceStop);
    return stops;
  }
  stops.push(
    { id: 'receive', title: 'Receive the delivery', who: ['asset-custodian'], mine: decided && !fullyReceived && v.can.receive,
      state: fullyReceived ? 'done' : !decided ? 'later' : v.can.receive ? 'now' : 'waiting',
      detail: `When the supplier delivers, count what arrived and record it against this request. ${anyReceived ? amount(r.receivedQty, r.unit) + ' received so far.' : ''}`.trim(),
      status: fullyReceived ? `${amount(r.acceptedQty, r.unit)} accepted${r.rejectedQty ? `, ${amount(r.rejectedQty, r.unit)} rejected` : ''}` : anyReceived ? `${amount(r.receivedQty, r.unit)} of ${amount(r.quantity, r.unit)} received` : undefined,
      form: receiveForm(v, r), after: 'The accepted stock goes into stores under the batch number. The storekeeper then sends it to the kitchen.',
      wait: decided && !v.can.receive ? 'Tell the storekeeper the day the supplier will come.' : undefined },
    { id: 'send', title: 'Send it to the kitchen', who: ['asset-custodian'], mine: v.can.issue && stock > 0,
      state: !anyReceived ? 'later' : sent > 0 && (stock === 0 || fullyReceived) ? 'done' : stock > 0 ? (v.can.issue ? 'now' : 'waiting') : 'later',
      detail: `${amount(stock, r.unit)} is in stores. Open the stock batch and send what the kitchen needs.`,
      status: sent ? `${amount(sent, r.unit)} sent` : undefined,
      form: lots.filter(l => l.onHand > 0).map(l => `<a class="button path-action" data-opens-drawer href="${e(storesLotUrl(l.id))}" data-open-lot="${e(l.supplierLot)}">Open batch ${e(l.supplierLot)} (${e(amount(l.onHand, l.unit))} in stock) →</a>`).join(' ') },
    { id: 'confirm', title: 'Kitchen confirms what arrived', who: ['kitchen-lead'], mine: v.can.acknowledge && unconfirmed.some(i => i.issuedBy !== me),
      state: !sent ? 'later' : unconfirmed.length ? (v.can.acknowledge && unconfirmed.some(i => i.issuedBy !== me) ? 'now' : 'waiting') : 'done',
      detail: 'Count what reached the kitchen and confirm it. If less arrived, say how much and why.',
      status: sent && !unconfirmed.length ? 'Confirmed' : undefined,
      form: unconfirmed.filter(i => i.issuedBy !== me).slice(0, 1).map(acknowledgeForm).join('') },
  );
  stops.splice(stops.findIndex(x => x.id === 'receive') + 1, 0, ...replaceStop);
  return stops;
}
export function requestPath(v: StoresView, r: PurchaseRequest, people: People, more: string) {
  return workPath(requestStops(v, r, people), people, { kicker: `Purchase request ${r.number} · ${r.ingredientName} · ${amount(r.quantity, r.unit)}`, viewer: v.personId,
    done: r.status === 'rejected' ? 'Sent back. Ask again with a new request if it is still needed.' : r.goods ? 'Done. Nothing from this request is left in stores.' : 'Done. The kitchen has confirmed everything that was sent.',
    more, moreLabel: 'More details: dates, deliveries, decision and history', attr: `data-request-path="${e(r.number)}"` });
}

// "Your work": only what this viewer must do now, each with one action.
const storesUrlOf = () => storesLedgerUrl.replace(/\/ledger$/, '');
export function yourWork(v: StoresView, people: People) {
  const me = v.personId, cards: string[] = [];
  for (const r of v.requests) {
    const asker = nameOf(people, r.requestedBy);
    const from = asker ? { person: asker, role: askerRole(people, r), heading: 'Asked by' } : undefined;
    if (r.status === 'pending' && v.can.approve && r.requestedBy !== me)
      cards.push(workCard({ eyebrow: 'Needs your decision', title: `${amount(r.quantity, r.unit)} ${r.ingredientName} for ${r.purpose}`, detail: `Needed by ${day(r.requiredBy)} · ${r.number}`, from,
        action: `<a class="button" data-opens-drawer href="${e(storesRequestUrl(r.id))}">Review and decide</a>`, attr: `data-work="decide:${e(r.number)}"` }));
    if ((r.status === 'approved' || r.status === 'partially_received') && v.can.receive)
      cards.push(workCard({ eyebrow: 'Delivery to receive', title: `${amount(r.quantity - r.receivedQty, r.unit)} ${r.ingredientName}`, detail: `Approved request ${r.number} · needed by ${day(r.requiredBy)}`, from,
        action: `<a class="button" data-opens-drawer href="${e(storesRequestUrl(r.id))}">Record the delivery</a>`, attr: `data-work="receive:${e(r.number)}"` }));
  }
  for (const l of v.lots) {
    const blocked = l.qc?.status === 'held' || l.qc?.status === 'failed';
    if (l.goods && l.onHand > 0 && v.can.issue && !blocked && !l.issues.length)
      cards.push(workCard({ eyebrow: 'Hand out', title: `${amount(l.onHand, l.unit)} ${l.ingredientName} in stores`, detail: `From ${l.supplier} · ${l.supplierLot}`,
        action: `<a class="button" data-opens-drawer href="${e(storesLotUrl(l.id))}">Open and hand out</a>`, attr: `data-work="handout:${e(l.supplierLot)}"` }));
    else if (l.onHand > 0 && v.can.issue && !blocked && !l.issues.length)
      cards.push(workCard({ eyebrow: 'Send to the kitchen', title: `${amount(l.onHand, l.unit)} ${l.ingredientName} in stock`, detail: `Batch ${l.supplierLot} from ${l.supplier}`,
        action: `<a class="button" data-opens-drawer href="${e(storesLotUrl(l.id))}">Open the batch</a>`, attr: `data-work="send:${e(l.supplierLot)}"` }));
    if (l.qc?.status === 'held' && (v.can.qc || v.can.receive))
      cards.push(workCard({ eyebrow: 'On quality hold', tone: 'urgent', title: `${l.ingredientName}, batch ${l.supplierLot}`, detail: `Held: ${l.qc.note}. ${l.goods ? 'It cannot be handed out' : 'It cannot go to the kitchen'} until it is checked again.`,
        action: `<a class="button" data-opens-drawer href="${e(storesLotUrl(l.id))}">Open the batch</a>`, attr: `data-work="qc:${e(l.supplierLot)}"` }));
  }
  for (const i of v.issues) if (!i.ack && i.destination !== 'handout' && v.can.acknowledge && i.issuedBy !== me) {
    const by = nameOf(people, i.issuedBy);
    cards.push(workCard({ eyebrow: 'Confirm what arrived', title: `${amount(i.quantity, i.unit)} ${i.ingredientName} sent to the kitchen`, detail: `Sent ${day(i.issuedAt)} · batch ${i.supplierLot} · ${i.number}`,
      from: by ? { person: by, role: 'asset-custodian', heading: 'Sent by' } : undefined, action: acknowledgeForm(i), attr: `data-work="confirm:${e(i.number)}"` }));
  }
  for (const m of v.movements) {
    if (m.status === 'in_transit' && v.can.receive && m.by !== me)
      cards.push(workCard({ eyebrow: 'Transfer to receive', title: `${amount(m.quantity ?? 0, m.unit)} at ${m.toLocation ?? ''}`, detail: `Batch ${m.supplierLot} · ${m.number}`,
        action: form('/v1/stores/transfers/receive', 'transfer-receive', hidden('movement', m.id), 'Receive at ' + (m.toLocation ?? '')), attr: `data-work="transfer:${e(m.number)}"` }));
    if (m.status === 'discrepancy' && v.can.approve && m.received?.by !== me)
      cards.push(workCard({ eyebrow: 'Transfer difference to settle', tone: 'urgent', title: `${m.shortfall ?? 0} ${m.unit} missing from ${m.number}`, detail: `Batch ${m.supplierLot}: ${m.location} to ${m.toLocation ?? ''}`,
        action: form('/v1/stores/transfers/resolve', 'stock-transfer-settle', hidden('movement', m.id) + select('outcome', 'What happened', [['return', 'It goes back to the sender'], ['write_off', 'It is lost in transit (written off)']]) + input('reason', 'Reason', 'required minlength="5" maxlength="200"'), 'Settle the difference'), attr: `data-work="settle:${e(m.number)}"` }));
    if (m.type === 'return' && !m.credit && v.can.credit && m.by !== me)
      cards.push(workCard({ eyebrow: 'Credit note to record', title: `${m.quantity} ${m.unit} of ${m.ingredientName} went back to the supplier`, detail: `${m.number} · ${m.reason ?? ''}`,
        action: `<a class="button" data-opens-drawer href="${e(storesUrlOf())}">Open returns</a>`, attr: `data-work="credit:${e(m.number)}"` }));
    if (m.status === 'pending_approval' && v.can.approve && m.by !== me)
      cards.push(workCard({ eyebrow: 'Stock count to decide', title: `Batch ${m.supplierLot} at ${m.location}: book ${m.bookQty}, counted ${m.countedQty}`, detail: m.reason ?? '',
        from: nameOf(people, m.by) ? { person: nameOf(people, m.by)!, role: 'asset-custodian', heading: 'Counted by' } : undefined,
        action: form('/v1/stores/counts/decide', 'count-approve', hidden('movement', m.id) + hidden('decision', 'approve') + prefilled('reason', 'Reason (you can change it)', 'Count checked. Approved.'), 'Approve the count') +
          `<details class="decide-back"><summary>Reject instead</summary>${form('/v1/stores/counts/decide', 'count-reject', hidden('movement', m.id) + hidden('decision', 'reject') + input('reason', 'Why', 'minlength="5" maxlength="250" required'), 'Reject', true)}</details>`,
        attr: `data-work="count:${e(m.number)}"` }));
  }
  for (const g of v.receipts) if (g.verification?.status === 'pending' && v.can.verify && g.receivedBy !== me)
    cards.push(workCard({ eyebrow: 'Delivery to count', tone: 'urgent', title: `${amount(g.acceptedQty, g.unit)} ${g.ingredientName} delivered`, detail: `Counted by someone else before it can be used · ${g.number} · batch ${g.supplierLot}`,
      action: `<a class="button" data-opens-drawer href="${e(storesLedgerUrl)}#verifications">Count it</a>`, attr: `data-work="verify:${e(g.number)}"` }));
  for (const s of v.openStocktakes ?? []) if (v.can.receive || v.can.approve)
    cards.push(workCard({ eyebrow: s.status === 'counting' ? 'Stocktake to count' : 'Stocktake to approve', title: `${s.number} at ${s.location}`, detail: s.status === 'counting' ? 'Enter what is on the shelf for each batch' : 'Counted. A different person approves the adjustments.',
      action: `<a class="button" data-opens-drawer href="${e(storesLedgerUrl)}#stocktake">Open the stocktake</a>`, attr: `data-work="stocktake:${e(s.number)}"` }));
  return cards;
}

// "Moving now": every open request with its stop and the person holding it.
export function movingNow(v: StoresView, people: People) {
  const rows = v.requests.filter(r => r.status !== 'rejected').map(r => {
    const stops = requestStops(v, r, people);
    const current = stops.find(s => s.state === 'now' || s.state === 'waiting');
    if (!current) return '';
    const h = current.who.map(role => ({ role, person: (people[role] ?? []).find(p => p.login !== v.personId) ?? people[role]?.[0] })).find(x => x.person);
    return movingRow({ title: `${r.ingredientName} · ${amount(r.quantity, r.unit)} · ${r.number}`, href: storesRequestUrl(r.id), stop: (current.mine ? 'Your turn: ' : 'Next: ') + current.title.toLowerCase(),
      marks: stops.map(s => s.state), holder: current.mine || !h ? undefined : { person: h.person!, role: h.role }, waitingRole: current.mine ? undefined : current.who[0], attr: `data-moving="${e(r.number)}:${e(current.id)}"` });
  }).filter(Boolean);
  return rows.length ? `<ul class="moving-list">${rows.join('')}</ul>` : '<p class="empty">Nothing is moving right now.</p>';
}
