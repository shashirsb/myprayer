// Module 12 operations screens (right drawers on the sanitation page): contractor engagements, invoices and payouts with reconciliation (SN-13, SN-14),
// cleaning consumables and the consumables of one round (SN-15), and synthetic sensors with their readings and breach rounds (SN-16). The services
// authorize and audit every read and action; these pages only decide what to show.
import { AccessError } from './access.ts';
import { drawer as basicDrawer, escapeHtml } from './drawer.ts';
import type { Panel, PanelOptions } from './drawer.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import { chip, table } from './layout.ts';
import { rupees } from './sanitation-ops-util.ts';
import { breachActionLabels, severityLabels } from './sanitation-policy.ts';
import { holders, moreDetails, nameOf, noPeople, peopleCards } from './sanitation-guide.ts';
import type { SanitationPeople } from './sanitation-guide.ts';
import { btn, card, dark, decisionsOf, eoWords, job, plural, todoRow, waitingOn, whoApproves, wrap } from './sanitation-board.ts';
import type { ContractsView } from './sanitation-board.ts';

const e = escapeHtml;
// Every page of this module is a full page of white cards: a titled block is a card, never a tab or a drawer.
const section = (title: string, body: string, _options?: { id?: string }) => card(title, body);
const drawer = (o: PanelOptions) => basicDrawer({ ...o, body: wrap('ops', /class="pa-card/.test(o.body) ? o.body : card('', o.body)) });
export const sanitationBase = '/temple/sanitation';
export const contractsUrl = sanitationBase + '/contracts';
export const contractUrl = (id: string) => contractsUrl + '/' + encodeURIComponent(id);
export const invoiceUrl = (id: string) => sanitationBase + '/invoices/' + encodeURIComponent(id);
export const stockUrl = sanitationBase + '/stock';
export const itemUrl = (id: string) => stockUrl + '/' + encodeURIComponent(id);
export const sensorsUrl = sanitationBase + '/sensors';
export const sensorUrl = (id: string) => sensorsUrl + '/' + encodeURIComponent(id);
type Hs = Pick<HospitalityServices, 'sanitationContracts' | 'sanitationStock' | 'sanitationSensors' | 'sanitation'>;
type Contracts = Awaited<ReturnType<Hs['sanitationContracts']['overview']>>;
type InvoiceDetail = Awaited<ReturnType<Hs['sanitationContracts']['invoiceDetail']>>;
type Stock = Awaited<ReturnType<Hs['sanitationStock']['overview']>>;
type ItemDetail = Awaited<ReturnType<Hs['sanitationStock']['item']>>;
type Sensors = Awaited<ReturnType<Hs['sanitationSensors']['overview']>>;
type SensorDetail = Awaited<ReturnType<Hs['sanitationSensors']['detail']>>;
export type RoundStock = Awaited<ReturnType<Hs['sanitationStock']['roundStock']>>;

const textarea = (name: string, label: string, attrs = '') => `<label>${e(label)} <textarea name="${e(name)}" ${attrs}></textarea></label>`;
const statusChip = (s: string) => chip(s.replace('_', ' '), ['active', 'approved', 'paid', 'matched'].includes(s) ? 'ok' : ['rejected', 'payout_failed', 'ended', 'disabled'].includes(s) ? 'danger' : 'warn');
const trail = (events: { seq: number; action: string; actor: string; outcome: string; reason: string | null }[] | null) => events
  ? section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-ops-events',
    rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)}</small>`, x.outcome === 'allowed' ? chip('allowed', 'ok') : chip('refused: ' + (x.reason ?? ''), 'danger')]), empty: 'No events.' })) : '';

// ---- Contracts, invoices and payouts ----
type Contract = Contracts['contracts'][number];
type Invoice = Contracts['invoices'][number];
// The forms of an engagement and of a bill. Each lives on the item's own page; the list pages only link to them.
const decideContractForm = (c: Contract) => form('/v1/sanitation/contracts/decide', 'sanitation-contract-decide-' + c.code, hidden('contract', c.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record decision');
const statusContractForm = (c: Contract) => form('/v1/sanitation/contracts/status', 'sanitation-contract-status-' + c.code, hidden('contract', c.id) + select('status', 'Change', c.status === 'active' ? [['suspended', 'Suspend (crew access stops)'], ['ended', 'End']] : [['active', 'Resume'], ['ended', 'End']]) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Change', true);
const invoiceRecordForm = (c: Contract, v: Contracts) => form('/v1/sanitation/invoices', 'sanitation-invoice-record-' + c.code, hidden('contract', c.id) + hidden('requestKey', key('inv')) + input('vendorInvoiceRef', 'Vendor invoice number', 'required maxlength="40"') +
  input('amountMinor', `Invoice amount in paise (${c.unbilled} verified round(s) = ${c.unbilledMinor})`, 'required inputmode="numeric" pattern="[0-9]{1,9}"') +
  `<p class="consequence">Recorded only if the amount equals the rate times the verified rounds (tolerance ${v.settings.invoiceToleranceMinor} paise) and the rounds closed within ${v.settings.invoiceWindowDays} days.</p>`, 'Record invoice', true);
const decideInvoiceForm = (i: Invoice) => form('/v1/sanitation/invoices/decide', 'sanitation-invoice-decide-' + i.vendorInvoiceRef, hidden('invoice', i.id) + select('decision', 'Decision', [['approve', 'Approve for payment'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="300"') +
  '<p class="consequence">Your authority instrument and its amount limit are checked; the person who recorded the invoice cannot approve it.</p>', 'Record decision');
const releaseForm = (i: Invoice) => form('/v1/sanitation/payouts', 'sanitation-payout-release-' + i.vendorInvoiceRef, hidden('invoice', i.id), i.status === 'payout_failed' ? 'Retry payout (simulated)' : 'Release payout (simulated)', true);

// The contractors page: what waits for this person, every engagement and bill with a way to its own page, the new-engagement form and the reconciliation.
function contractsDrawer(v: Contracts, P: SanitationPeople = noPeople) {
  const toDo = decisionsOf(null, v as unknown as ContractsView, P);
  const record = v.contracts.filter(c => c.can.invoice && c.unbilled > 0);
  const mine = waitingOn(null, v as unknown as ContractsView, P);
  const yours = toDo.length || record.length ? card('Waiting for you', toDo.map(todoRow).join('') + record.map(c => job(`Record the bill of ${c.vendorName}`, `${plural(c.unbilled, 'passed round')} (${rupees(c.unbilledMinor)}) are not on a bill yet. Record the contractor's bill; it must match.`, dark('Record the bill', contractUrl(c.id)), 'data-wait="bill"')).join(''), `data-pa="first" data-ops-yours="${toDo.length + record.length}"`) : '';
  const waitingCard = mine.length ? card('Waiting for someone else', mine.map(([t, d]) => job(t, d, chip('Not yours to decide', 'neutral'))).join(''), 'data-pa="mine"') : '';
  const rows = v.contracts.map(c => [`<span data-contract="${e(c.code)}:${c.status}"><a href="${e(contractUrl(c.id))}"><b>${e(c.number)}</b></a></span><br><small>${e(c.code)} · ${e(c.vendorName)} (${e(c.vendorRef)})</small>`,
    `${e(c.areaCodes.join(', '))}<br><small>${e(c.validFrom)} to ${e(c.validTo)} · ${rupees(c.ratePerRoundMinor)} per verified round</small>`,
    statusChip(c.status) + (c.synthetic ? ' ' + chip('Synthetic fixture', 'neutral') : ''), `${c.crew.length} crew · ${c.unbilled} unbilled round(s) (${rupees(c.unbilledMinor)})`,
    c.can.decide ? `<span class="am-two-btn">${dark('Approve', contractUrl(c.id))}${btn('Send back', contractUrl(c.id))}</span>` : btn('Open', contractUrl(c.id))]);
  const draft = v.can.draft ? section('Add a cleaning contractor', form('/v1/sanitation/contracts', 'sanitation-contract-draft', hidden('requestKey', key('ctr')) +
    input('code', 'Engagement code (the crew assignments carry this as their work order)', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24"') + input('vendorName', 'Contractor name', 'required minlength="3" maxlength="80"') +
    input('vendorRef', 'Contractor reference (matches the crew roster)', 'required maxlength="40"') +
    `<fieldset><legend>Areas covered</legend>${v.areas.map(a => `<label class="inline"><input type="checkbox" name="areas[]" value="${e(a.id)}"> ${e(a.code)} ${e(a.name)}</label>`).join(' ')}</fieldset>` +
    input('ratePerRoundMinor', `Rate per verified round, paise (up to ${v.settings.maxRatePerRoundMinor})`, 'required inputmode="numeric" pattern="[0-9]{3,9}"') +
    `<label>Valid from <input type="date" name="validFrom" required></label><label>Valid to <input type="date" name="validTo" required></label>` + input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
    `<p class="consequence">${v.settings.contractApproval ? e(whoApproves(P, P.roles.approve, null, eoWords(P))) + ' approves the engagement before any crew member is assigned a round.' : 'Under SN-13 no independent approval is required: the engagement is active at once.'}</p>`, 'Draft engagement')) : '';
  const invRows = v.invoices.map(i => [`<a href="${e(invoiceUrl(i.id))}" data-invoice="${e(i.vendorInvoiceRef)}:${i.status}"><b>${e(i.number)}</b></a><br><small>${e(i.vendorName)} · ${e(i.vendorInvoiceRef)}</small>`,
    `${rupees(i.amountMinor)} INR<br><small>${i.roundIds.length} round(s)</small>`, `<span data-invoice-status="${e(i.vendorInvoiceRef)}:${i.status}">${statusChip(i.status)}</span>${i.payout?.reference ? '<br><small data-payout-ref="' + e(i.payout.reference) + '">' + e(i.payout.reference) + '</small>' : ''}${i.payout?.state === 'pending' && i.payout.lastError ? '<br><small>retrying: ' + e(i.payout.lastError) + '</small>' : ''}`,
    i.can.decide ? `<span class="am-two-btn">${dark('Approve', invoiceUrl(i.id))}${btn('Send back', invoiceUrl(i.id))}</span>` : i.can.release ? dark(i.status === 'payout_failed' ? 'Try the payment again' : 'Pay now', invoiceUrl(i.id)) : btn('Open', invoiceUrl(i.id))]);
  const r = v.reconciliation;
  const recon = section('Reconciliation: verified, invoiced, approved, paid', table({ caption: 'By engagement', head: ['Engagement', 'Verified rounds', 'Verified', 'Invoiced', 'Approved', 'Paid'], numeric: [1, 2, 3, 4, 5], attrs: 'data-sanitation-reconciliation',
    rows: r.contracts.map(c => [`${e(c.contract)}<br><small>${e(c.vendor)}</small>`, String(c.verifiedRounds), rupees(c.verifiedMinor), rupees(c.invoicedMinor), rupees(c.approvedMinor), rupees(c.paidMinor)]), empty: 'No engagements.' }) +
    `<p data-reconciliation-ok="${r.ok}">${r.ok ? chip('Reconciled', 'ok') : chip('Not reconciled', 'danger')} ${Object.entries(r.checks).map(([k, ok]) => `<span data-recon-check="${e(k)}:${ok}">${e(k)}: ${ok ? 'ok' : 'FAIL'}</span>`).join(' · ')}</p>`);
  const steps = `<ol class="san-steps"><li>The crew cleans and the supervisor passes the round.</li><li>Accounts records the contractor's bill. It must match the passed rounds.</li><li>${e(whoApproves(P, P.roles.payment, null, 'The finance approver'))} checks and approves it.</li><li>Accounts releases the payment.</li></ol>`;
  const about = card('How contractors are paid', `<p class="pa-lead">Contract crews are paid a fixed rate for each round that passed inspection.</p>` + steps +
    peopleCards(holders(P, P.roles.accounts), 'Who records bills and pays', 'Accountant') + peopleCards(holders(P, P.roles.payment), 'Who approves payments', 'Finance approver') +
    moreDetails(`<p class="note">Synthetic local payments only: no live financial rail is connected, and payment references are fake. Rules SN-13 and SN-14 are proposals until the department decides them.</p>`, 'About these payments and the rules'), 'data-pa="how"');
  return drawer({ id: 'sanitation-contracts-title', title: 'Cleaning contractors and payments', subtitle: v.temple.name, close: sanitationBase, back: sanitationBase, backLabel: 'Today',
    body: yours + waitingCard + card('Engagements', table({ caption: 'Engagements', head: ['Engagement', 'Areas and rate', 'Status', 'Crew and unbilled work', ''], attrs: 'data-contract-list', rows, empty: 'No engagements.' }), 'data-pa="engagements"') + draft +
      card('Bills', table({ caption: 'Invoices', head: ['Invoice', 'Amount', 'Status', ''], numeric: [], attrs: 'data-invoice-list', rows: invRows, empty: 'No invoices.' }), 'data-pa="bills"') + recon + about });
}
// One engagement: its terms and crew, the decision (with the person who may take it named), suspend or end, and recording the contractor's bill.
function contractPage(c: Contract, v: Contracts, P: SanitationPeople = noPeople) {
  const approvers = whoApproves(P, P.roles.approve, c.draftedBy, eoWords(P));
  const decide = c.can.decide ? card('Your decision', `<p class="pa-lead">${e(nameOf(P, c.draftedBy))} drafted this engagement. No crew member can be given a round until it is approved. Check the areas, the rate and the dates, then approve it or send it back with a note.</p>` + decideContractForm(c), 'data-pa="decide" data-contract-decide')
    : c.status === 'pending' ? card('Waiting for approval', `<p class="pa-lead" data-contract-self>${e(c.draftedBy === v.personId ? 'You drafted this engagement, so you cannot approve it yourself. ' : '')}${e(approvers)} approves it. Until then no crew member can be given a round.</p>`, 'data-pa="decide"') : '';
  const facts = `<dl data-contract-detail="${e(c.code)}:${c.status}"><dt>Engagement</dt><dd>${e(c.number)} · ${e(c.code)} ${statusChip(c.status)}${c.synthetic ? ' ' + chip('Synthetic fixture', 'neutral') : ''}</dd><dt>Contractor</dt><dd>${e(c.vendorName)} (${e(c.vendorRef)})</dd>` +
    `<dt>Areas</dt><dd>${e(c.areaCodes.join(', '))}</dd><dt>Valid</dt><dd>${e(c.validFrom)} to ${e(c.validTo)}</dd><dt>Rate</dt><dd>${rupees(c.ratePerRoundMinor)} INR for each round that passes inspection</dd>` +
    `<dt>Drafted by</dt><dd>${e(nameOf(P, c.draftedBy))}${c.reason ? ' · ' + e(c.reason) : ''}</dd>` +
    (c.decision ? `<dt>Decision</dt><dd${c.decision.auto ? ' data-auto-approved' : ''}>${e(c.decision.outcome)} · ${e(nameOf(P, c.decision.by))} · ${e(ist(c.decision.at))} · ${e(c.decision.note)}</dd>` : '') +
    `<dt>Crew</dt><dd>${c.crew.length ? plural(c.crew.length, 'crew member') + ': ' + e(c.crew.map(x => nameOf(P, x.personId)).join(', ')) : 'No crew member is on this engagement yet.'}</dd>` +
    `<dt>Not yet billed</dt><dd>${plural(c.unbilled, 'passed round')} (${rupees(c.unbilledMinor)} INR)</dd></dl>`;
  const bill = c.can.invoice ? card('Record the contractor\'s bill', `<p class="pa-lead">Enter the bill exactly as the contractor sent it. It is accepted only if it matches the passed rounds.</p>` + invoiceRecordForm(c, v), 'data-pa="bill"') : '';
  const status = c.can.status ? card('Suspend or end', statusContractForm(c), 'data-pa="status"') : '';
  const bills = v.invoices.filter(i => i.contractId === c.id);
  return drawer({ id: 'sanitation-contract-title', title: c.vendorName, subtitle: `${c.number} · ${c.status}`, close: contractsUrl, back: contractsUrl, backLabel: 'Contractors and payments',
    body: decide + card('The engagement', facts, 'data-pa="facts"') + bill + status + card('Bills of this engagement', table({ caption: 'Bills', head: ['Bill', 'Amount', 'Status'], attrs: 'data-contract-invoices',
      rows: bills.map(i => [`<a href="${e(invoiceUrl(i.id))}"><b>${e(i.number)}</b></a><br><small>${e(i.vendorInvoiceRef)}</small>`, `${rupees(i.amountMinor)} INR`, statusChip(i.status)]), empty: 'No bill recorded yet.' }), 'data-pa="bills"') });
}
function invoiceDrawer(d: InvoiceDetail, can: { decide: boolean; release: boolean } | undefined, P: SanitationPeople = noPeople) {
  const i = d.invoice;
  const full = { ...i, can: can ?? { decide: false, release: false } } as Invoice;
  const approvers = whoApproves(P, P.roles.payment, i.recordedBy, 'the finance approver');
  const decide = full.can.decide ? card('Your decision', `<p class="pa-lead">${e(nameOf(P, i.recordedBy))} recorded this bill. It matches ${plural(i.roundIds.length, 'passed round')}. Check it, then approve it for payment or send it back with a note.</p>` + decideInvoiceForm(full), 'data-pa="decide" data-invoice-decide')
    : i.status === 'matched' ? card('Waiting for approval', `<p class="pa-lead" data-invoice-waits>${e(approvers)} approves this bill for payment.</p>`, 'data-pa="decide"') : '';
  const pay = full.can.release ? card(i.status === 'payout_failed' ? 'The payment did not go through' : 'Ready to pay', `<p class="pa-lead">${i.status === 'payout_failed' ? 'The last attempt failed. Nothing was paid. Try again once the problem is sorted out.' : 'The bill was approved. Releasing sends the payment once; trying again never pays twice.'}</p>` + releaseForm(full), 'data-pa="pay"') : '';
  return drawer({ id: 'sanitation-invoice-title', title: i.number, subtitle: `${i.vendorName} · ${i.vendorInvoiceRef}`, close: contractsUrl, back: contractsUrl, backLabel: 'Contractors and payments',
    body: decide + pay + card('The bill', `<dl data-invoice-detail="${e(i.vendorInvoiceRef)}:${i.status}"><dt>Status</dt><dd>${statusChip(i.status)}</dd><dt>Amount</dt><dd>${rupees(i.amountMinor)} INR (expected ${rupees(i.expectedMinor)})</dd>` +
      `<dt>Recorded</dt><dd>${e(nameOf(P, i.recordedBy))} (${e(i.recordedRole)}) · ${e(ist(i.recordedAt))}</dd>` +
      (i.decision ? `<dt>Decision</dt><dd>${e(i.decision.outcome)} · ${e(nameOf(P, i.decision.by))} (${e(i.decision.role)}) · ${e(ist(i.decision.at))}${i.decision.authorityReference ? ' · instrument ' + e(i.decision.authorityReference) : ''}</dd>` : '') +
      (i.payout ? `<dt>Payout</dt><dd>${e(i.payout.state)} · attempt ${i.payout.attempts} of ${i.payout.maxAttempts}${i.payout.reference ? ' · ' + e(i.payout.reference) : ''}</dd>` : '') + '</dl>', 'data-pa="facts"') +
      section('Verified rounds', table({ caption: 'Invoice lines', head: ['Round', 'Area', 'Day', 'Verified', 'Amount'], numeric: [4], attrs: 'data-invoice-lines', rows: i.lines.map(l => [e(l.roundNumber), e(l.areaCode), e(l.day), e(ist(l.verifiedAt)), rupees(l.amountMinor)]), empty: '' })) +
      (i.payout?.log.length ? section('Payout attempts', table({ caption: 'Simulated provider calls', head: ['#', 'When', 'Outcome', 'Detail'], numeric: [0], attrs: 'data-payout-log', rows: i.payout.log.map(a => [String(a.n), e(ist(a.at)), e(a.outcome), e(a.reference ?? a.error ?? '') + (a.permanent ? ' (permanent)' : '')]), empty: '' })) : '') +
      moreDetails(trail(d.lineage) + `<h3>History</h3>${historyList(i.history)}`) });
}

// ---- Consumables ----
function stockDrawer(v: Stock, P: SanitationPeople = noPeople) {
  const rows = v.items.map(i => [`<a href="${e(itemUrl(i.id))}" data-item="${e(i.code)}">${e(i.code)}</a><br><small>${e(i.name)}</small>`, `<span data-item-onhand="${e(i.code)}:${i.onHand}">${i.onHand}</span> ${e(i.unit)}`,
    String(i.lowStockAt), i.low ? `<span data-item-low="${e(i.code)}">${chip('Low stock', 'danger')}</span>` : chip('OK', 'ok'), i.reconcile.ok ? chip('Reconciled', 'ok') : chip('Mismatch', 'danger')]);
  const receive = v.can.receive && v.items.length ? section('Receive stock', form('/v1/sanitation/stock/receive', 'sanitation-stock-receive', hidden('requestKey', key('rcv')) +
    select('item', 'Item', v.items.map(i => [i.id, `${i.code} ${i.name}`] as [string, string])) + input('quantity', 'Quantity', 'required inputmode="numeric" pattern="[0-9]{1,6}"') + input('supplierLot', 'Supplier lot or invoice reference', 'required maxlength="40"'), 'Receive')) : '';
  const issue = v.can.issue && v.items.length && v.rounds.length ? section('Issue to a round', form('/v1/sanitation/stock/issue', 'sanitation-stock-issue', hidden('requestKey', key('iss')) +
    select('item', 'Item', v.items.map(i => [i.id, `${i.code} ${i.name} (${i.onHand} on hand)`] as [string, string])) + select('round', 'Round', v.rounds.map(r => [r.id, `${r.number} · ${r.areaCode} ${r.day} ${r.start}`] as [string, string])) +
    input('quantity', 'Quantity', 'required inputmode="numeric" pattern="[0-9]{1,6}"'), 'Issue')) : '';
  const adjust = v.can.receive && v.items.length ? section('Correct a count', form('/v1/sanitation/stock/adjust', 'sanitation-stock-adjust', hidden('requestKey', key('adj')) +
    select('item', 'Item', v.items.map(i => [i.id, `${i.code} ${i.name}`] as [string, string])) + input('delta', `Change (negative to reduce, up to ${v.settings.maxAdjustmentQuantity})`, 'required inputmode="numeric" pattern="-?[0-9]{1,6}"') + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Record correction', true)) : '';
  const create = v.can.create ? section('New item', form('/v1/sanitation/stock/items', 'sanitation-stock-item', hidden('requestKey', key('itm')) + input('code', 'Item code', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24"') + input('name', 'Name', 'required minlength="3" maxlength="80"') +
    select('unit', 'Unit', v.units.map(u => [u, u] as [string, string])) + input('lowStockAt', 'Low-stock level', 'required inputmode="numeric" pattern="[0-9]{1,6}"'), 'Create item', true)) : '';
  const keeper = v.can.receive || v.can.issue ? '' : peopleCards(holders(P, P.roles.stock), 'Who keeps the supplies', 'Asset custodian');
  return drawer({ id: 'sanitation-stock-title', title: 'Cleaning supplies', subtitle: `${v.temple.name} · what is in the store and what each round used`, close: sanitationBase,
    body: `<p class="san-lead">Brooms, phenyl, bags and the like. The store keeper receives supplies and hands them out for a round; the cleaner says what was used and returns the rest.</p>` + keeper + (v.low.length ? `<p class="note" data-low-stock="${v.low.length}">${chip('Low stock', 'danger')} ${v.low.map(l => `${e(l.code)} ${l.onHand} ${e(l.unit)} (level ${l.lowStockAt})`).join(' · ')}</p>` : '') +
      table({ caption: 'Items', head: ['Item', 'On hand', 'Low at', 'Level', 'Counters'], numeric: [2], attrs: 'data-stock-items', rows, empty: 'No items yet.' }) + receive + issue + adjust + create +
      moreDetails(section('Recent moves', table({ caption: 'Stock moves', head: ['Move', 'Item', 'Type', 'Quantity', 'Round', 'On hand after'], numeric: [3, 5], attrs: 'data-stock-moves',
        rows: v.moves.slice(0, 30).map(m => [e(m.number), e(m.itemCode), e(m.type), String(m.quantity), e(m.roundNumber ?? '—'), String(m.onHandAfter)]), empty: 'No moves yet.' })), 'Every stock move') });
}
function itemDrawer(d: ItemDetail) {
  const i = d.item, r = d.reconcile;
  return drawer({ id: 'sanitation-item-title', title: `${i.code} ${i.name}`, subtitle: `${i.onHand} ${i.unit} on hand`, close: stockUrl,
    body: `<dl data-item-detail="${e(i.code)}:${i.onHand}"><dt>Received</dt><dd>${r.received}</dd><dt>Issued</dt><dd>${r.issued}</dd><dt>Consumed</dt><dd>${r.consumed}</dd><dt>Returned</dt><dd>${r.returned}</dd><dt>Adjusted</dt><dd>${r.adjusted}</dd>` +
      `<dt>Outstanding with rounds</dt><dd>${r.outstanding}</dd><dt>Reconciliation</dt><dd data-item-reconcile="${r.ok}">${r.ok ? chip('Counters match the moves', 'ok') : chip('Mismatch', 'danger')}</dd></dl>` +
      section('Issued to rounds', table({ caption: 'Per round', head: ['Round', 'Issued', 'Consumed', 'Returned', 'Outstanding'], numeric: [1, 2, 3, 4], attrs: 'data-item-lineage', rows: d.lineage.map(l => [e(l.roundNumber), String(l.issued), String(l.consumed), String(l.returned), String(l.outstanding)]), empty: '' })) +
      section('Moves', table({ caption: 'Moves in order', head: ['Move', 'When', 'Type', 'Qty', 'By', 'After'], numeric: [3, 5], attrs: 'data-item-moves', rows: d.moves.map(m => [e(m.number), e(ist(m.at)), e(m.type) + (m.supplierLot ? '<br><small>lot ' + e(m.supplierLot) + '</small>' : '') + (m.reason ? '<br><small>' + e(m.reason) + '</small>' : ''), String(m.quantity), e(m.by), String(m.onHandAfter)]), empty: '' })) +
      moreDetails(trail(d.events)) });
}
// The consumables section of a round drawer.
export function roundStockSection(rs: RoundStock) {
  if (!rs.enabled) return '';
  const out = rs.outstanding;
  const rows = out.map(o => [e(o.itemCode) + ' ' + e(o.name), String(o.issued), String(o.consumed), String(o.returned), `<span data-round-stock="${e(o.itemCode)}:${o.outstanding}">${o.outstanding}</span> ${e(o.unit)}`]);
  const options = out.filter(o => o.outstanding > 0).map(o => [o.itemId, `${o.itemCode} ${o.name} (${o.outstanding} outstanding)`] as [string, string]);
  const forms = (rs.can.consume && options.length ? form('/v1/sanitation/stock/consume', 'sanitation-stock-consume', hidden('requestKey', key('con')) + hidden('round', rs.round.id) + select('item', 'Used item', options) + input('quantity', 'Quantity used', 'required inputmode="numeric" pattern="[0-9]{1,6}"'), 'Record consumption') : '') +
    (rs.can.return && options.length ? form('/v1/sanitation/stock/return', 'sanitation-stock-return', hidden('requestKey', key('ret')) + hidden('round', rs.round.id) + select('item', 'Unused item returned', options) + input('quantity', 'Quantity returned', 'required inputmode="numeric" pattern="[0-9]{1,6}"'), 'Accept return', true) : '') +
    (rs.can.issue && rs.items.length ? form('/v1/sanitation/stock/issue', 'sanitation-stock-issue-round', hidden('requestKey', key('iss')) + hidden('round', rs.round.id) + select('item', 'Issue item', rs.items.map(i => [i.id, `${i.code} ${i.name} (${i.onHand} on hand)`] as [string, string])) + input('quantity', 'Quantity', 'required inputmode="numeric" pattern="[0-9]{1,6}"'), 'Issue to this round', true) : '');
  return section('Cleaning consumables', table({ caption: 'Issued to this round', head: ['Item', 'Issued', 'Consumed', 'Returned', 'Outstanding'], numeric: [1, 2, 3, 4], attrs: 'data-round-stock-table', rows, empty: 'Nothing issued to this round.' }) + forms);
}

// ---- Sensors ----
function sensorsDrawer(v: Sensors, P: SanitationPeople = noPeople) {
  const rows = v.sensors.map(s => [`<a href="${e(sensorUrl(s.id))}" data-sensor="${e(s.code)}">${e(s.code)}</a><br><small>${e(s.name)}</small>`, `${e(s.areaCode)} · ${e(s.kind)}`,
    `${s.op === 'gt' ? '>' : '<'} ${s.threshold} ${e(s.unit)}<br><small>${e(s.severity)} · ${e(s.action)}</small>`, s.lastValue === undefined ? '—' : `${s.lastValue} ${e(s.unit)}<br><small>#${s.lastSeq} · streak ${s.streak}</small>`,
    statusChip(s.status) + (s.openRound ? `<br><small data-sensor-round="${e(s.code)}:${e(s.openRound.status)}">${e(s.openRound.number)}</small>` : '')]);
  const register = v.can.configure ? section('Register a synthetic sensor', form('/v1/sanitation/sensors', 'sanitation-sensor-register', hidden('requestKey', key('sen')) + input('code', 'Sensor code', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24"') +
    input('name', 'Name', 'required minlength="3" maxlength="80"') + select('kind', 'Kind', v.kinds.map(([k, l]) => [k, l] as [string, string])) + select('area', 'Area', v.areas.map(a => [a.id, `${a.code} ${a.name}`] as [string, string])) +
    select('op', 'Breach when the reading is', [['gt', 'above the threshold'], ['lt', 'below the threshold']]) + input('threshold', 'Threshold', 'required inputmode="decimal"') + select('severity', 'Severity', severityLabels) +
    select('action', 'On a breach', breachActionLabels.filter(([k]) => v.settings.breachActions.includes(k))) +
    `<label>Owner of a corrective action <select name="owner"><option value="">—</option>${v.owners.map(o => `<option value="${e(o.personId + '|' + o.assignmentId)}">${e(nameOf(P, o.personId))} (${e(o.role)})</option>`).join('')}</select></label>` +
    `<p class="consequence">A device key is shown once. ${v.settings.breachSamples} consecutive readings past the threshold open the round; a person always closes it by independent inspection.</p>`, 'Register sensor')) : '';
  return drawer({ id: 'sanitation-sensors-title', title: 'Sensors', subtitle: `${v.temple.name} · synthetic local device feed`, close: sanitationBase,
    body: `<p class="san-lead">A sensor watches one place, for example a smell or water level. When it reads too high or too low a few times in a row, a cleaning round or a fix opens on its own. A person always checks and closes it.</p>` +
      moreDetails(`<p class="note">Synthetic devices only. A breach opens an inspection or corrective action; closure always needs a human inspection or reinspection.</p>`, 'About these sensors') +
      table({ caption: 'Sensors', head: ['Sensor', 'Area', 'Threshold', 'Latest', 'Status'], attrs: 'data-sensor-list', rows, empty: 'No sensors registered.' }) + register });
}
function sensorDrawer(d: SensorDetail) {
  const s = d.sensor;
  const toggle = form('/v1/sanitation/sensors/update', 'sanitation-sensor-status', hidden('sensor', s.id) + hidden('version', String(s.version)) + select('status', 'Status', [['active', 'Active'], ['disabled', 'Disabled']], s.status) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Save', true);
  return drawer({ id: 'sanitation-sensor-title', title: `${s.code} ${s.name}`, subtitle: `${s.areaCode} · ${s.kind}`, close: sensorsUrl,
    body: `<dl data-sensor-detail="${e(s.code)}:${s.status}"><dt>Threshold</dt><dd>${s.op === 'gt' ? 'above' : 'below'} ${s.threshold} ${e(s.unit)} · ${e(s.severity)} · ${e(s.action)}</dd><dt>Latest</dt><dd>${s.lastValue ?? '—'} (sequence ${s.lastSeq}, streak ${s.streak})</dd></dl>` +
      section('Readings', table({ caption: 'Latest readings', head: ['#', 'Measured', 'Value', 'Result'], numeric: [0, 2], attrs: 'data-sensor-readings', rows: d.readings.map(r => [String(r.seq), e(ist(r.measuredAt)), String(r.value),
        (r.breach ? chip('Breach', 'danger') : chip('Normal', 'ok')) + (r.outOfOrder ? ' ' + chip('Late arrival', 'warn') : '') + (r.routed ? ` <small data-reading-routed="${e(r.routed.roundNumber)}">${e(r.routed.action)} ${e(r.routed.roundNumber)}</small>` : '')]), empty: 'No readings yet.' })) +
      section('Rounds opened by this sensor', table({ caption: 'Breach rounds', head: ['Round', 'Action', 'Value', 'Status'], attrs: 'data-sensor-rounds', rows: d.rounds.map(r => [`<a href="${e(sanitationBase + '/rounds/' + encodeURIComponent(r.id))}">${e(r.number)}</a>`, e(r.action), String(r.value), e(r.status)]), empty: 'None.' })) +
      section('Change status', toggle) + moreDetails(trail(d.events) + `<h3>History</h3>${historyList(s.history)}`) });
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
// The drawer for /temple/sanitation/{contracts|invoices|stock|sensors}[/id]; null when the address is not one of these or the record is not visible.
export async function sanitationOpsDrawer(h: Hs, session: string, [b, c]: (string | undefined)[], P: SanitationPeople = noPeople): Promise<Panel | null | undefined> {
  if (b === 'contracts' && !c) return contractsDrawer(await h.sanitationContracts.overview(session), P);
  if (b === 'contracts' && c) { const v = await h.sanitationContracts.overview(session); const x = v.contracts.find(y => y.id === c); return x ? contractPage(x, v, P) : null; }
  if (b === 'invoices' && c) {
    const d = await optional(() => h.sanitationContracts.invoiceDetail(session, c));
    const can = d ? (await h.sanitationContracts.overview(session).catch(() => null))?.invoices.find(y => y.id === c)?.can : undefined;
    return d ? invoiceDrawer(d, can, P) : null;
  }
  if (b === 'stock' && !c) return stockDrawer(await h.sanitationStock.overview(session), P);
  if (b === 'stock' && c) { const d = await optional(() => h.sanitationStock.item(session, c)); return d ? itemDrawer(d) : null; }
  if (b === 'sensors' && !c) return sensorsDrawer(await h.sanitationSensors.overview(session), P);
  if (b === 'sensors' && c) { const d = await optional(() => h.sanitationSensors.detail(session, c)); return d ? sensorDrawer(d) : null; }
  return undefined;
}
export const isOpsPath = (b?: string) => b === 'contracts' || b === 'invoices' || b === 'stock' || b === 'sensors';
export { textarea };
