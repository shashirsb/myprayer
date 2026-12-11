// Module 9 lifecycle and revenue-office screens (pre-GCP batch 5: M09-01 … M09-03): lifecycle sections inside the property and lease
// drawers (auctions, encroachments, deeds, deposits, renewals, revisions, closure, SAMPLE charges, notices), one drawer per lifecycle
// record with the actions its reader may take, the rent receipt drawer (QR verification code and simulated prints) and the bank
// reconciliation and journal export drawer. Every read and action is authorized by src/estate-lifecycle.ts and src/estate-revenue.ts;
// these functions only decide what to show.
import { drawer, escapeHtml } from './drawer.ts';
import type { EstateLifecycle } from './estate-lifecycle.ts';
import { closureKinds, dispatchModes, encroachmentOutcomes, noticeKinds } from './estate-lifecycle.ts';
import type { EstateRevenue } from './estate-revenue.ts';
import { estatePolicy } from './estate-policy.ts';
import { rupees } from './fund-policy.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import type { EstateRecord, Lease, EstateProperty } from './hospitality-store.ts';
import { chip, section, table } from './layout.ts';
import { qrSvg } from './qr-image.ts';

const e = escapeHtml;
const r = (minor: number | undefined) => rupees(minor ?? 0);
const recordUrl = (id: string) => '/temple/estate/records/' + encodeURIComponent(id);
const receiptLink = (id: string) => '/temple/estate/receipts/' + encodeURIComponent(id);
const bankUrl = '/temple/estate/bank';
const statementLink = (id: string) => bankUrl + '/' + encodeURIComponent(id);
const typeLabel: Record<string, string> = { auction: 'Auction', bid: 'Bid', deed: 'Lease deed', deposit: 'Security deposit', renewal: 'Renewal', revision: 'Rent revision',
  closure: 'Closure', charge: 'Charge (SAMPLE)', notice: 'Notice', encroachment: 'Encroachment', statement: 'Bank statement (mock)', export: 'Journal export', print: 'Printed copy' };
const tone = (s: string) => /^(awarded|approved|held|recorded|paid|refunded|settled|resolved|acknowledged|reconciled|sent|converted)$/.test(s) ? 'ok' as const
  : /^(failed|rejected|returned_undelivered|cancelled|exceptions)$/.test(s) ? 'danger' as const : /^(open|proposed|requested|demanded|refund_due|issued|dispatched|reported|notice_issued|part_paid)$/.test(s) ? 'warn' as const : 'neutral' as const;
// Audit trail of one record (allowed and refused), same markup as the property and lease drawers.
const recordTrail = (events: RecordView['events']) => !events ? '' : section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-estate-events',
  rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
    x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
// Field names to plain labels: "reserveMinor" → "Reserve", "propertyNumber" → "Property number".
const factLabel = (k: string) => { const t = k.replace(/Minor$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const statusChip = (s: string) => chip(s.replace(/_/g, ' '), tone(s));
const payFields = () => select('mode', 'Mode', estatePolicy.receiptModes) + input('reference', 'UPI, bank or cheque reference (not for cash)', 'maxlength="64" spellcheck="false"');
const recordsTable = (caption: string, attr: string, rows: EstateRecord[]) => table({ caption, head: ['Record', 'Kind', 'Summary', 'Status'], attrs: attr,
  rows: rows.map(x => [`<a data-opens-drawer href="${e(recordUrl(x.id))}" data-estate-record="${e(x.number ?? x.id)}">${e(x.number ?? x.id.slice(0, 8))}</a>`, e(typeLabel[x.type] ?? x.type), summary(x),
    `<span data-estate-record-status="${e(x.number ?? x.id)}:${e(x.status)}">${statusChip(x.status)}</span>`]), empty: 'Nothing recorded yet.' });

function summary(x: EstateRecord): string {
  const d = x.data;
  switch (x.type) {
    case 'auction': return `reserve ${r(d.reserveMinor)} · ${e(String(d.bids?.length ?? 0))} bid(s)${d.winner ? ' · won by ' + e(d.winner.name) + ' at ' + r(d.winner.amountMinor) : ''}`;
    case 'deed': return `deed ${e(d.deedNumber ?? '')} executed ${e(d.executedOn ?? '')}`;
    case 'deposit': return `${r(d.amountMinor)} demanded · held ${r((d.receivedMinor ?? 0) - (d.adjustedMinor ?? 0) - (d.refundedMinor ?? 0))}`;
    case 'renewal': case 'revision': return `${r(d.rentMinor)} a month from ${e(d.fromMonth ?? '')}`;
    case 'closure': return `${e(d.kind ?? '')}, last month ${e(d.lastMonth ?? '')}`;
    case 'charge': return `${d.kind === 'tax' ? 'SAMPLE tax' : 'Late fee (SAMPLE rate)'} on ${e(d.demandNumber ?? '')}: ${r(d.amountMinor)}, received ${r(d.receivedMinor)}`;
    case 'notice': return `${e(noticeKinds.find(([k]) => k === d.kind)?.[1] ?? d.kind ?? '')}`;
    case 'encroachment': return `${e(String(d.location ?? ''))}${d.evictionCase ? ' · case ' + e(d.evictionCase.number) : ''}`;
    default: return '';
  }
}

// ---- Sections inside the property and lease drawers ----
export function propertyLifecycleSection(p: EstateProperty, records: EstateRecord[], can: { clerk: boolean; openLease: boolean }) {
  const month = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 7);
  const auctionForm = can.clerk && !can.openLease && p.status === 'vacant' && !records.some(x => x.type === 'auction' && x.status === 'open')
    ? `<h3>Open an auction</h3>` + form('/v1/estate/auctions', 'auction-open', hidden('property', p.id) + hidden('requestKey', key('auc')) +
      input('reserveRent', 'Reserve monthly rent (₹)', 'required inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"') + input('purpose', 'Use offered', 'required minlength="3" maxlength="120"') +
      input('startMonth', 'First month of the term', `required type="month" value="${e(month)}"`) + input('termMonths', 'Term in months', 'required inputmode="numeric" pattern="\\d{1,2}" value="11"') +
      input('closesOn', 'Bids close on', 'required type="date"') +
      '<p class="consequence">Bids are recorded against the reserve and the minimum increment (LR-9, provisional). A different authorised approver closes the auction; the lease can then go only to the winner at no less than the winning bid.</p>', 'Open auction') : '';
  const encroachForm = can.clerk ? `<h3>Report an encroachment</h3>` + form('/v1/estate/encroachments', 'encroachment-report', hidden('property', p.id) + hidden('requestKey', key('enc')) +
      input('location', 'Where on the property', 'required minlength="3" maxlength="160"') + input('description', 'What was found', 'required minlength="5" maxlength="400"') +
      input('extentSqm', 'Approximate extent in m² (optional)', 'inputmode="numeric" pattern="\\d{1,6}"') + input('observedOn', 'Observed on', 'type="date"'), 'Report encroachment', true) : '';
  return section('Auctions and encroachments', recordsTable('Lifecycle records of this property', 'data-property-lifecycle', records.filter(x => x.type === 'auction' || x.type === 'encroachment')) + auctionForm + encroachForm);
}

export function leaseLifecycleSection(l: Lease, records: EstateRecord[], can: { clerk: boolean }) {
  const active = l.status === 'active';
  const has = (t: string, s?: string[]) => records.some(x => x.type === t && (!s || s.includes(x.status)));
  const forms: string[] = [];
  if (active && can.clerk) {
    if (!l.deed) forms.push(`<h3>Record the lease deed</h3>` + form('/v1/estate/deeds', 'deed-record', hidden('lease', l.id) + hidden('requestKey', key('ded')) +
      input('deedNumber', 'Deed number', 'required maxlength="40" spellcheck="false"') + input('executedOn', 'Executed on', 'required type="date"') +
      input('registrationOffice', 'Sub-registrar office (optional)', 'maxlength="80"') + input('registrationNumber', 'Registration number (optional)', 'maxlength="40" spellcheck="false"') +
      input('stampDuty', 'Stamp duty paid (₹, SAMPLE)', 'required inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?" value="0"') +
      input('documentHash', 'SHA-256 of the scanned deed (the scan itself stays in the records room)', 'required pattern="[0-9a-fA-F]{64}" spellcheck="false"'), 'Record deed'));
    if (!has('deposit')) forms.push(`<h3>Demand the security deposit</h3>` + form('/v1/estate/deposits', 'deposit-demand', hidden('lease', l.id) + hidden('requestKey', key('dep')) +
      '<p class="consequence">The amount is the provisional LR-11 number of months of rent; the deposit is a liability, never income.</p>', 'Demand deposit', true));
    if (!has('renewal', ['proposed'])) forms.push(`<h3>Propose a renewal</h3>` + form('/v1/estate/renewals', 'renewal-propose', hidden('lease', l.id) + hidden('requestKey', key('rnw')) +
      input('rent', 'Monthly rent for the renewed term (₹)', 'required inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"') + input('months', 'Months added', 'required inputmode="numeric" pattern="\\d{1,2}" value="11"') +
      input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Propose renewal', true));
    if (!has('revision', ['proposed'])) forms.push(`<h3>Propose a rent revision</h3>` + form('/v1/estate/revisions', 'revision-propose', hidden('lease', l.id) + hidden('requestKey', key('rev')) +
      input('rent', 'Revised monthly rent (₹)', 'required inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"') + input('fromMonth', 'Effective from month', 'required type="month"') +
      input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Propose revision', true));
    if (!has('closure', ['requested', 'approved'])) forms.push(`<h3>Request closure</h3>` + form('/v1/estate/closures', 'closure-request', hidden('lease', l.id) + hidden('requestKey', key('cls')) +
      select('kind', 'Kind of closure', closureKinds) + input('lastMonth', 'Last month of occupation', 'required type="month"') + input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
      '<p class="consequence">A different authorised approver decides. On approval the deposit first settles any arrears, the balance becomes refundable and the property becomes vacant.</p>', 'Request closure', true));
    forms.push(`<h3>Issue a notice</h3>` + form('/v1/estate/notices', 'notice-issue', hidden('lease', l.id) + hidden('requestKey', key('ntc')) +
      select('kind', 'Notice about', noticeKinds.filter(([k]) => k !== 'encroachment')) + input('note', 'Note (optional)', 'maxlength="250"'), 'Issue notice', true));
  }
  const deed = l.deed ? `<p data-lease-deed="${e(l.deed.number)}">Deed ${e(l.deed.number)} executed ${e(l.deed.executedOn)}</p>` : '';
  const closure = l.closure ? `<p data-lease-closure="${e(l.closure.kind)}">${statusChip('closed')} ${e(l.closure.kind)} on ${e(l.closure.closedOn)}</p>` : '';
  return section('Deed, deposit, renewal, revision, closure, charges and notices', deed + closure + recordsTable('Lifecycle records of this lease', 'data-lease-lifecycle', records) + forms.join(''));
}

// ---- One lifecycle record ----
type RecordView = Awaited<ReturnType<EstateLifecycle['record']>>;
export function recordDrawer(v: RecordView, back: string) {
  const x = v.record, d = x.data as Record<string, any>, c = v.can, id = x.id;
  const decideForms = (path: string, field: string, yes: [string, string], no: [string, string]) => c.decide ? section('Decision',
    form(path, field + '-approve', hidden(field, id) + hidden('decision', yes[0]) + input('reason', 'Note', 'required minlength="5" maxlength="250"'), yes[1]) +
    form(path, field + '-reject', hidden(field, id) + hidden('decision', no[0]) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), no[1], true))
    : c.decideHeld ? section('Decision', '<p data-decide-blocked>You started this; a different authorised approver must decide it.</p>') : '';
  const actions: string[] = [];
  if (x.type === 'auction') {
    const bids = table({ caption: 'Bids', head: ['#', 'Bidder', 'Monthly rent', 'Recorded'], numeric: [2], attrs: 'data-auction-bids',
      rows: (d.bids ?? []).map((b: { bidder: string; phone?: string; amountMinor: number; by: string; at: string }, i: number) => [String(i + 1), `${e(b.bidder)}${b.phone ? ' · ' + e(b.phone) : ''}`, r(b.amountMinor), `${e(b.by)} · ${e(ist(b.at))}`]), empty: 'No bids yet.' });
    actions.push(section('Bids', bids + (c.bid ? `<h3>Record a bid</h3>` + form('/v1/estate/auctions/bids', 'bid-record', hidden('auction', id) + hidden('requestKey', key('bid')) +
      input('bidderName', 'Bidder name', 'required minlength="3" maxlength="100"') + input('bidderPhone', 'Bidder mobile (optional)', 'inputmode="numeric" pattern="[6-9]\\d{9}"') +
      input('amount', 'Offered monthly rent (₹)', 'required inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"'), 'Record bid') : '')));
    if (x.status === 'open') actions.push(decideForms('/v1/estate/auctions/close', 'auction', ['close', 'Close and award'], ['cancel', 'Cancel auction']));
  }
  if ((x.type === 'renewal' || x.type === 'revision') && x.status === 'proposed') actions.push(decideForms(`/v1/estate/${x.type}s/decide`, x.type, ['approve', 'Approve'], ['reject', 'Reject']));
  if (x.type === 'closure' && x.status === 'requested') actions.push(decideForms('/v1/estate/closures/decide', 'closure', ['approve', 'Approve closure'], ['reject', 'Reject']));
  if (x.type === 'deposit' && c.accountant && x.status === 'demanded') actions.push(section('Receive', form('/v1/estate/deposits/receive', 'deposit-receive', hidden('deposit', id) + hidden('requestKey', key('dpr')) + payFields() +
    '<p class="consequence">Posted as a deposit liability (demo code), not as income.</p>', 'Record deposit received')));
  if (x.type === 'deposit' && c.accountant && x.status === 'refund_due') actions.push(section('Refund', form('/v1/estate/deposits/refund', 'deposit-refund', hidden('deposit', id) + hidden('requestKey', key('dpf')) + payFields() +
    `<p class="consequence">Refunds ${r(d.refundDueMinor)}. The person who requested the closure cannot pay the refund (LR-11).</p>`, 'Record refund paid')));
  if (x.type === 'charge' && c.accountant && x.status !== 'paid') actions.push(section('Payment', form('/v1/estate/charges/pay', 'charge-pay', hidden('charge', id) + hidden('requestKey', key('chp')) +
    input('amount', `Amount (₹, up to ${r(d.amountMinor - d.receivedMinor)})`, `required inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?" value="${((d.amountMinor - d.receivedMinor) / 100).toFixed(2)}"`) + payFields(), 'Record payment')));
  if (x.type === 'notice' && c.clerk && (x.status === 'issued' || x.status === 'dispatched')) actions.push(section('Delivery (simulated)', x.status === 'issued'
    ? form('/v1/estate/notices/delivery', 'notice-dispatch', hidden('notice', id) + hidden('step', 'dispatch') + select('mode', 'Dispatched by', dispatchModes) + input('reference', 'Dispatch reference', 'required maxlength="40" spellcheck="false"'), 'Record dispatch')
    : form('/v1/estate/notices/delivery', 'notice-ack', hidden('notice', id) + hidden('step', 'acknowledge'), 'Acknowledged') + form('/v1/estate/notices/delivery', 'notice-returned', hidden('notice', id) + hidden('step', 'returned'), 'Returned undelivered', true)));
  if (x.type === 'encroachment' && x.status !== 'resolved') {
    if (c.clerk) actions.push(section('Eviction or recovery case', form('/v1/estate/cases/link', 'case-link', hidden('record', id) + hidden('requestKey', key('lnk')) +
      input('caseNumber', 'Case number in the Staff and Governance case register', 'required maxlength="60" spellcheck="false"'), 'Link case', true)));
    if (c.clerk) actions.push(form('/v1/estate/notices', 'encroachment-notice', hidden('encroachment', id) + hidden('kind', 'encroachment') + hidden('requestKey', key('ntc')), 'Issue removal notice', true));
    if (c.decide) actions.push(section('Resolve', form('/v1/estate/encroachments/resolve', 'encroachment-resolve', hidden('encroachment', id) + select('outcome', 'Outcome', encroachmentOutcomes) +
      input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Resolve')));
  }
  const facts = Object.entries(d).filter(([k, v]) => !['bids', 'payments', 'history'].includes(k) && v !== null && v !== undefined && typeof v !== 'object')
    .map(([k, v]) => `<dt>${e(factLabel(k))}</dt><dd>${/Minor$/.test(k) && typeof v === 'number' ? r(v) : e(String(v))}</dd>`).join('');
  return drawer({ id: 'estate-record-title', title: `${typeLabel[x.type] ?? x.type} ${x.number ?? ''}`, subtitle: `${x.status.replace(/_/g, ' ')}${x.synthetic ? ' · synthetic' : ''}`, close: back,
    body: `<dl data-estate-record-detail="${e(x.number ?? x.id)}:${e(x.type)}:${e(x.status)}"><dt>Status</dt><dd>${statusChip(x.status)}</dd><dt>Started</dt><dd>${e(x.by)}${x.role ? ' (' + e(x.role) + ')' : ''} · ${e(ist(x.at))}</dd>${facts}${d.winner ? `<dt>Winner</dt><dd data-auction-winner>${e(d.winner.name)} at ${r(d.winner.amountMinor)} a month</dd>` : ''}</dl>` +
      (x.leaseId ? `<p><a data-opens-drawer href="/temple/estate/leases/${e(encodeURIComponent(x.leaseId))}">Open the lease</a></p>` : x.propertyId ? `<p><a data-opens-drawer href="/temple/estate/properties/${e(encodeURIComponent(x.propertyId))}">Open the property</a></p>` : '') +
      actions.join('') + recordTrail(v.events) + `<h3>History</h3>${historyList(x.history)}` });
}

// ---- Rent receipt: QR verification code and simulated prints ----
type ReceiptView = Awaited<ReturnType<EstateRevenue['receipt']>>;
export function receiptDrawer(v: ReceiptView) {
  const x = v.receipt;
  const prints = table({ caption: 'Printed copies (simulated printer)', head: ['Copy', 'Kind', 'By', 'Reason'], attrs: 'data-receipt-prints',
    rows: v.prints.map(p => [String(p.data.copy), p.data.duplicate ? chip('Duplicate', 'warn') : chip('Original', 'ok'), `${e(p.by)} · ${e(ist(p.at))}`, e(p.data.reason ?? '')]), empty: 'Not printed yet.' });
  const printForm = v.can.print ? form('/v1/estate/receipts/print', 'receipt-print', hidden('receipt', x.id) + hidden('requestKey', key('prt')) +
    (v.prints.length ? input('reason', 'Reason for a duplicate copy', 'required minlength="5" maxlength="200"') : '') +
    '<p class="consequence">The slip goes to the simulated printer and is marked SYNTHETIC. Later copies are marked DUPLICATE and need a reason.</p>', v.prints.length ? 'Print duplicate' : 'Print original') : '';
  const qr = v.qr ? `<section data-receipt-qr><figure class="qr-image">${qrSvg(v.qr, 'QR code for rent receipt ' + x.number)}<figcaption>Scan to verify</figcaption></figure>` +
    `<p>Verification link</p><code class="qr-token" data-qr>${e(v.qr)}</code></section>` : '<p>QR verification is off for this temple (LR-18).</p>';
  return drawer({ id: 'receipt-title', title: 'Rent receipt ' + x.number, subtitle: `${x.demandNumber} · ${rupees(x.amountMinor)}`, close: '/temple/estate',
    body: `<dl data-receipt-detail="${e(x.number)}:${x.amountMinor}"><dt>Demand</dt><dd><a data-opens-drawer href="/temple/estate/demands/${e(encodeURIComponent(x.demandId))}">${e(x.demandNumber)}</a></dd>` +
      `<dt>Amount</dt><dd>${rupees(x.amountMinor)}</dd><dt>Mode</dt><dd>${e(x.mode)}${x.reference ? ' · ' + e(x.reference) : ''}</dd><dt>Received on</dt><dd>${e(x.receivedOn)}</dd></dl>` +
      qr + section('Printing', prints + printForm) });
}

// ---- Bank reconciliation (mock statements) and journal export ----
type BankView = Awaited<ReturnType<EstateRevenue['statements']>>;
export function bankDrawer(v: BankView) {
  const statements = table({ caption: 'Imported statements (mock bank)', head: ['Statement', 'Lines', 'Total', 'Unmatched', 'Status'], numeric: [1, 2, 3], attrs: 'data-bank-statements',
    rows: v.statements.map(s => [`<a data-opens-drawer href="${e(statementLink(s.id))}" data-statement="${e(s.number ?? s.id)}">${e(s.number ?? '')}</a><br><small>${e(s.data.statementRef)} · ${e(s.by)}</small>`,
      String(s.data.lines.length), r(s.data.totalMinor), String(s.data.unmatched), `<span data-statement-status="${e(s.number ?? '')}:${e(s.status)}">${statusChip(s.status)}</span>`]), empty: 'No statement imported yet.' });
  const exports = table({ caption: 'Journal exports', head: ['Export', 'Entries', 'Total', 'Status'], numeric: [1, 2], attrs: 'data-estate-exports',
    rows: v.exports.map(x => [`${e(x.data.key)}<br><small>${e(x.by)} · ${e(ist(x.at))}${x.data.ref ? ' · ' + e(x.data.ref) : ''}</small>`, String(x.data.entryIds.length), r(x.data.totalMinor),
      `<span data-export-status="${e(x.status)}">${statusChip(x.status)}${x.data.error ? ' ' + e(x.data.error) : ''}</span>`]), empty: 'Nothing exported yet.' });
  const importForm = v.can.import ? `<h3>Import a statement (mock)</h3>` + form('/v1/estate/bank/statements', 'statement-import', hidden('requestKey', key('stm')) +
    input('statementRef', 'Statement reference', 'required maxlength="40" spellcheck="false"') +
    '<label>Lines, one per row: date, amount, reference, narration <textarea name="lines" rows="5" required maxlength="40000" spellcheck="false" placeholder="2027-01-05,4500.00,UPI-123456,Rent"></textarea></label>' +
    '<p class="consequence">Lines match receipts by reference and amount; cash is matched by its deposit date (CASH-YYYY-MM-DD). Anything left over must be cleared by a different person.</p>', 'Import statement') : '';
  const exportForm = v.can.export ? (!v.destination ? '<p data-export-unavailable>No accounts destination is configured.</p>'
    : v.unexported === 0 ? '<p>No journal entries are waiting to be exported.</p>'
    : `<h3>Export the estate journal</h3>` + form('/v1/estate/exports', 'estate-export', hidden('requestKey', key('exp')) +
    `<p class="consequence">${v.unexported} unexported entr${v.unexported === 1 ? 'y' : 'ies'} go to ${e(v.destination)} (demo codes, FX-1). Each entry is sent once; a failed send can be retried.</p>`, 'Export journal')) : '';
  return drawer({ id: 'estate-bank-title', title: 'Bank reconciliation and journal export', subtitle: `${v.today} (IST) · mock bank, local sandbox`, close: '/temple/estate',
    body: `<p class="note">Mock statements only. Nothing here talks to a bank or an accounting system.</p><dl data-bank-summary="${v.statements.length}|${v.exports.length}|${v.unexported}"><dt>Unexported journal entries</dt><dd>${v.unexported}</dd></dl>` +
      section('Statements', statements + importForm) + section('Exports', exports + exportForm) });
}
type StatementView = Awaited<ReturnType<EstateRevenue['statement']>>;
export function statementDrawer(v: StatementView) {
  const s = v.statement;
  const lines = table({ caption: 'Statement lines', head: ['#', 'Date', 'Amount', 'Reference', 'Status', 'Action'], numeric: [0, 2], attrs: 'data-statement-lines',
    rows: (s.data.lines as { n: number; date: string; amountMinor: number; reference?: string; status: string; match?: { number?: string; auto?: boolean }; clearedBy?: string; reason?: string }[]).map(l => [String(l.n), e(l.date), r(l.amountMinor), e(l.reference ?? ''),
      `<span data-line-status="${l.n}:${e(l.status)}">${statusChip(l.status)}</span>${l.match?.number ? `<br><small>${e(l.match.number)}${l.match.auto ? ' (automatic)' : ''}</small>` : ''}${l.clearedBy ? `<br><small>cleared by ${e(l.clearedBy)}: ${e(l.reason ?? '')}</small>` : ''}`,
      l.status === 'unmatched' && v.can.clear ? form('/v1/estate/bank/clear', 'line-clear-' + l.n, hidden('statement', s.id) + hidden('line', String(l.n)) + hidden('requestKey', key('clr')) +
        select('action', 'Action', [['match', 'Match to a receipt'], ['exclude', 'Exclude (not estate money)']]) + input('target', 'Receipt number (to match)', 'maxlength="120" spellcheck="false"') +
        input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Clear line', true) : '']), empty: 'No lines.' });
  return drawer({ id: 'statement-title', title: 'Statement ' + (s.number ?? ''), subtitle: `${s.data.statementRef} · imported by ${s.by}`, close: bankUrl,
    body: `<dl data-statement-detail="${e(s.number ?? '')}:${e(s.status)}:${s.data.unmatched}"><dt>Status</dt><dd>${statusChip(s.status)}</dd><dt>Total</dt><dd>${r(s.data.totalMinor)}</dd></dl>` +
      (v.can.clear ? '' : s.by === v.personId ? '<p data-clear-blocked>You imported this statement; a different person must clear its unmatched lines.</p>' : '') + lines + `<h3>History</h3>${historyList(s.history)}` });
}
export { receiptLink, recordUrl };
