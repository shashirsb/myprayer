// Buying with a budget, person first (UX phase 2): each purchase request (indent) as an eight-stop path from asking to paying the supplier,
// the viewer's own jobs as "Your work" cards and the rest as "Moving now". Presentation only: every action opens the drawer whose form posts
// to the same endpoint as before (src/procurement.ts); nothing here decides anything.
import { escapeHtml } from './drawer.ts';
import type { People } from './eticket-path.ts';
import { rupees } from './fund-policy.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { storesRequestUrl } from './hospitality-http.ts';
import { day, movingRow, nameOf, workCard } from './work-path.ts';
import type { WorkStop } from './work-path.ts';

const e = escapeHtml;
type Board = Awaited<ReturnType<HospitalityServices['procurement']['overview']>>;
type Indent = Board['indents'][number];
export const procurementRoles = ['kitchen-lead', 'procurement-administrator', 'executive-officer', 'appointed-administrator', 'procurement-officer', 'asset-custodian', 'accountant', 'finance-approver'];
const board = '/temple/procurement';
// Whoever may raise a request; the role shown beside the person who raised this one.
const raisers = ['kitchen-lead', 'procurement-administrator', 'executive-officer'];
const askerRole = (people: People, login: string) => raisers.find(role => people[role]?.some(p => p.login === login)) ?? 'executive-officer';
const money = (minor?: number | null) => minor === null || minor === undefined ? '—' : rupees(minor);
const open = (href: string, label: string, attr = '') => `<a class="button path-action" ${href.startsWith(board + '/orders/') || href.startsWith('/temple/stores/') || href.startsWith(board + '/') ? 'data-opens-drawer ' : ''}href="${e(href)}" ${attr}>${e(label)} →</a>`;

export function trailOfIndent(v: Board, i: Indent) {
  const order = v.orders.find(o => o.id === i.orderId) ?? v.orders.find(o => o.indentId === i.id && o.status !== 'rejected');
  const invoices = order ? v.invoices.filter(x => x.orderId === order.id) : [];
  const quotes = v.quotes.filter(q => q.indentId === i.id);
  return { order, invoices, quotes };
}

export function indentStops(v: Board, i: Indent, people: People): WorkStop[] {
  const me = v.personId;
  const { order, invoices, quotes } = trailOfIndent(v, i);
  const asker = nameOf(people, i.raisedBy);
  const holder = (login: string | undefined, role: string) => { const p = nameOf(people, login); return p ? { ...p, role } : undefined; };
  const approvedIndent = i.status === 'approved' || i.status === 'ordered';
  const orderApproved = order && (order.status === 'approved' || order.status === 'closed');
  const received = order ? order.lines.every(l => l.acceptedQty >= l.quantity) : false;
  const anyReceived = order ? order.lines.some(l => l.acceptedQty > 0) : false;
  const live = invoices.filter(x => x.status !== 'rejected' && x.status !== 'exception');
  const paid = live.length > 0 && live.every(x => x.status === 'paid');
  const toPay = live.filter(x => x.status === 'approved' || x.status === 'payout_failed');
  const matched = live.filter(x => x.status === 'matched');
  const exception = invoices.some(x => x.status === 'exception');
  const st = (done: boolean, ready: boolean, mine: boolean): WorkStop['state'] => done ? 'done' : !ready ? 'later' : mine ? 'now' : 'waiting';
  const stops: WorkStop[] = [
    { id: 'ask', title: 'Ask to buy', state: 'done', who: raisers, mine: false, holder: asker ? { ...asker, role: askerRole(people, i.raisedBy) } : undefined, detail: '',
      status: `${asker?.name ?? i.raisedBy} asked on ${day(i.raisedAt)} · estimate ${money(i.estimateMinor)}` },
  ];
  const mineApprove = i.status === 'pending' && v.can.approve && !v.above.includes(i.id) && i.raisedBy !== me;
  stops.push({ id: 'approve', title: 'Approve the request', who: ['appointed-administrator'], mine: mineApprove, state: i.status === 'rejected' ? 'done' : st(approvedIndent, i.status === 'pending', mineApprove),
    holder: i.decision ? holder(i.decision.by, 'appointed-administrator') : undefined,
    detail: `Check the purpose, the budget (${i.budgetHead}) and the estimate (${money(i.estimateMinor)}).`, status: i.status === 'rejected' ? 'Sent back' : approvedIndent ? 'Approved' : undefined,
    form: open(board + '/indents', 'Open requests and quotes', 'data-step="indent-decide"') });
  if (i.status === 'rejected') return stops;
  const mineQuote = approvedIndent && !order && v.can.buyer;
  stops.push({ id: 'quotes', title: 'Get quotations and prepare the order', who: ['procurement-officer'], mine: mineQuote, state: st(!!order, approvedIndent, mineQuote),
    detail: `Record each supplier's quotation (at least ${v.settings.minQuotes} above ${money(v.settings.singleQuoteBelowMinor)}), then prepare the order from the chosen one.`,
    status: order ? `${order.vendorName} · ${money(order.grossMinor)}` : quotes.length ? `${quotes.length} quotation${quotes.length > 1 ? 's' : ''} so far` : undefined,
    form: open(board + '/indents', 'Open requests and quotes', 'data-step="quote-record"') });
  const mineOrder = order?.status === 'pending' && v.can.approve && !v.above.includes(order.id) && order.preparedBy !== me && i.raisedBy !== me;
  stops.push({ id: 'order', title: 'Approve the order', who: ['appointed-administrator'], mine: !!mineOrder, state: st(!!orderApproved, order?.status === 'pending', !!mineOrder),
    detail: order ? `${order.vendorName}, ${money(order.grossMinor)} including tax. A different person from the one who prepared it approves.` : 'Approve the priced order once it is prepared.',
    status: orderApproved ? 'Approved' : order?.status === 'rejected' ? 'Sent back' : undefined, form: open(board + '/indents', 'Open requests and quotes', 'data-step="order-decide"') });
  const storesLine = order?.lines.find(l => l.requestId && l.acceptedQty < l.quantity);
  const mineReceive = !!orderApproved && !received && v.can.receive;
  stops.push({ id: 'receive', title: 'Receive the delivery', who: ['asset-custodian'], mine: mineReceive, state: st(received, !!orderApproved, mineReceive),
    detail: 'When the supplier delivers, the storekeeper records it against the order in Procurement and stores.', status: received ? 'All received' : anyReceived ? 'Part received' : undefined,
    form: storesLine ? open(storesRequestUrl(storesLine.requestId!), 'Record the delivery in Procurement and stores') : order ? open(board + '/orders/' + order.id, 'Open the order') : undefined });
  const mineBill = !!orderApproved && anyReceived && !live.length && v.can.invoice;
  stops.push({ id: 'bill', title: 'Record the supplier bill', who: ['accountant'], mine: mineBill, state: st(live.length > 0, !!orderApproved && anyReceived, mineBill),
    detail: 'Enter the bill line by line. It is matched against the order and what was accepted; a bill that does not match cannot be approved.',
    status: live.length ? live.map(x => x.vendorInvoiceRef).join(', ') : exception ? 'Last bill did not match the order' : undefined, form: open(board + '/invoices', 'Open supplier bills') });
  const mineFinance = matched.some(x => x.recordedBy !== me && !v.above.includes(x.id)) && v.can.pay;
  stops.push({ id: 'finance', title: 'Finance approves the bill', who: ['finance-approver'], mine: mineFinance, state: st(live.length > 0 && !matched.length, matched.length > 0, mineFinance),
    detail: `Check the bill matches the order and the delivery, then approve ${matched[0] ? money(matched[0].payableMinor) : 'the payable amount'}.`,
    status: live.length && !matched.length ? 'Approved' : undefined, form: open(board + '/invoices', 'Open supplier bills') });
  const minePay = toPay.length > 0 && v.can.release;
  stops.push({ id: 'pay', title: 'Pay the supplier', who: ['accountant'], mine: minePay, state: st(paid, toPay.length > 0, minePay),
    detail: 'Release the approved payment. The payment is simulated on this system.', status: paid ? 'Paid' : toPay.some(x => x.status === 'payout_failed') ? 'Payment failed: try again' : undefined,
    form: open(board + '/invoices', 'Open supplier bills') });
  return stops;
}

export function procurementWork(v: Board, people: People) {
  const me = v.personId, cards: string[] = [];
  const from = (login: string, role: string, heading: string) => { const p = nameOf(people, login); return p ? { person: p, role, heading } : undefined; };
  for (const b of v.budgets) if (b.status === 'pending' && v.can.approve && !v.above.includes(b.id) && b.recordedBy !== me)
    cards.push(workCard({ eyebrow: 'Needs your decision', title: `Budget ${b.head} · ${b.name}: ${money(b.allottedMinor)} for ${b.fiscalYear}`, from: from(b.recordedBy, 'accountant', 'Recorded by'),
      action: open(board + '/budgets', 'Open budgets'), attr: `data-work="budget:${e(b.head)}"` }));
  if (v.moduleState === 'active' && v.can.budget && !v.budgets.some(b => b.status === 'approved' || b.status === 'pending'))
    cards.push(workCard({ eyebrow: 'Start here', title: 'Record this year’s budget head', detail: 'Purchases are asked for against an approved budget. Record one, for example KITCHEN · Kitchen provisions.', action: open(board + '/budgets', 'Open budgets'), attr: 'data-work="budget:new"' }));
  for (const i of v.indents) {
    const stops = indentStops(v, i, people);
    const now = stops.find(s => s.state === 'now' && s.mine);
    if (!now) continue;
    const titles: Record<string, string> = { approve: 'Needs your decision', quotes: 'Get quotations', order: 'Needs your decision', receive: 'Delivery to receive', bill: 'Supplier bill to record', finance: 'Needs your decision', pay: 'Payment to release' };
    cards.push(workCard({ eyebrow: titles[now.id] ?? 'Your turn', title: `${now.title}: ${i.purpose}`, detail: `${i.number} · ${now.status ?? now.detail}`,
      from: from(i.raisedBy, askerRole(people, i.raisedBy), 'Asked by'), action: now.form, attr: `data-work="${e(now.id)}:${e(i.number)}"` }));
  }
  for (const x of v.invoices) if (x.status === 'exception' && v.can.invoice)
    cards.push(workCard({ eyebrow: 'Bill does not match', tone: 'urgent', title: `${x.vendorName} bill ${x.vendorInvoiceRef} for order ${x.orderNumber}`, detail: x.exceptions.join(', '),
      action: open(board + '/invoices', 'Open supplier bills'), attr: `data-work="exception:${e(x.number)}"` }));
  for (const o of v.onboarding) if (o.status === 'pending' && v.can.approve && o.recordedBy !== me)
    cards.push(workCard({ eyebrow: 'Needs your decision', title: `Contractor papers: ${o.vendorName}`, from: from(o.recordedBy, 'procurement-officer', 'Recorded by'), action: open(board + '/onboarding', 'Open contractor papers'), attr: `data-work="onboarding:${e(o.number)}"` }));
  if (v.moduleState === 'active' && v.can.raise && v.budgets.some(b => b.status === 'approved') && !cards.length)
    cards.push(workCard({ eyebrow: 'Ready', title: 'Ask to buy something', detail: 'List the items, quantities and an estimated rate against an approved budget. A different person approves it.', action: open(board + '/indents', 'Open requests and quotes'), attr: 'data-work="raise"' }));
  return cards;
}

export function procurementMoving(v: Board, people: People) {
  const rows = v.indents.filter(i => i.status !== 'rejected').map(i => {
    const stops = indentStops(v, i, people);
    const current = stops.find(s => s.state === 'now' || s.state === 'waiting');
    if (!current) return '';
    const h = current.who.map(role => ({ role, person: (people[role] ?? []).find(p => p.login !== v.personId) ?? people[role]?.[0] })).find(x => x.person);
    const { order } = trailOfIndent(v, i);
    return movingRow({ title: `${i.purpose} · ${money(i.estimateMinor)} · ${i.number}`, href: order ? board + '/orders/' + order.id : board + '/indents',
      stop: (current.mine ? 'Your turn: ' : 'Next: ') + current.title.toLowerCase(), marks: stops.map(s => s.state),
      holder: current.mine || !h ? undefined : { person: h.person!, role: h.role }, waitingRole: current.mine ? undefined : current.who[0], attr: `data-moving="${e(i.number)}:${e(current.id)}"` });
  }).filter(Boolean);
  return rows.length ? `<ul class="moving-list">${rows.join('')}</ul>` : '<p class="empty">Nothing is being bought right now.</p>';
}
