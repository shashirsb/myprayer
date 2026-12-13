import { templeIdentifier } from './temple-profile.ts';
import { guide } from './workflow.ts';
// Fund collection screens: donation counter page, record-donation and receipt drawers, the printable donation receipt (A4, browser print,
// no physical printer dependency), the reconciliation page with remittance review drawers, the hundi page with box, opening and count
// drawers, the Ministry fund oversight page and the auditor's funds lineage. Forms submit through drawer.js (JSON, server-authorized).
import { randomBytes } from 'node:crypto';
import { drawer, escapeHtml } from './drawer.ts';
import type { EvidenceEvent } from './evidence.ts';
import { denominations, findCategories, pendingConfirmation, rupees } from './fund-policy.ts';
import type { FundPolicy } from './fund-policy.ts';
import type { makeFunds, traceFund } from './funds.ts';
import { donorPurposes } from './funds.ts';
import type { DonationReceipt, DonorDetail, HundiOpening, Remittance } from './funds-store.ts';
import { effectiveTotal } from './funds-store.ts';
import type { makeHundi } from './hundi.ts';
import { chip, countLinks, section, table } from './layout.ts';

export const donationsUrl = '/temple/donations';
export const newDonationUrl = '/temple/donations/new';
export const receiptUrl = (id: string) => '/temple/donations/receipts/' + encodeURIComponent(id);
export const receiptPrintUrl = (id: string) => receiptUrl(id) + '/print';
export const reconcileUrl = '/temple/donations/reconcile';
export const remittanceUrl = (id: string) => '/temple/donations/remittances/' + encodeURIComponent(id);
export const hundiUrl = '/temple/hundi';
export const newBoxUrl = '/temple/hundi/boxes/new';
export const openBoxUrl = (id: string) => '/temple/hundi/boxes/' + encodeURIComponent(id) + '/open';
export const openingUrl = (id: string) => '/temple/hundi/openings/' + encodeURIComponent(id);
export const ministryFundsUrl = '/ministry/funds';
export const fundsLineageUrl = '/audit/funds';

const ist = (iso?: string) => iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) + ' IST' : '';
const e = escapeHtml;
const key = () => randomBytes(12).toString('base64url');
const hidden = (name: string, value: string) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
const form = (action: string, name: string, fields: string, label: string, secondary = false) =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit"${secondary ? ' class="btn-secondary"' : ''}>${e(label)}</button><p role="alert" data-form-error></p></form>`;
const select = (name: string, label: string, options: [string, string][], required = true) =>
  `<label>${e(label)} <select name="${e(name)}"${required ? ' required' : ''}>${options.map(([v, l]) => `<option value="${e(v)}">${e(l)}</option>`).join('')}</select></label>`;
const modeLabel: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', cheque: 'Cheque', demand_draft: 'Demand draft', bank_transfer: 'Bank transfer' };
const moduleBanner = (state: string) => state === 'active' ? '' : `<p class="note" data-funds-module="${e(state)}">Fund collection is <strong>${e(state.replace('_', ' '))}</strong> for this temple: records can be read, but new receipts, counts and remittances are refused until the Ministry activates the module.</p>`;
const receiptState = (r: DonationReceipt) => r.status === 'voided' ? chip(r.replacedBy ? 'Voided · replaced' : 'Voided', 'neutral') : r.reconciledAt ? chip('Reconciled', 'ok') : r.remittanceId ? chip('In remittance review', 'warn') : chip('Not yet remitted', 'neutral');

// ---------------- Donations ----------------
type CounterView = Awaited<ReturnType<ReturnType<typeof makeFunds>['counterView']>>;
export function donationsPage(view: CounterView, templeName: string, guidance?: string) {
  const actions = view.canIssue && view.module.state === 'active' ? `<a class="button" data-opens-drawer href="${newDonationUrl}">Record donation</a>` : '';
  const filter = `<form class="filters filters-inline" method="get" action="${donationsUrl}"><label>Day (IST) <input type="date" name="day" value="${e(view.businessDay)}"></label><button type="submit" class="btn-secondary">Show</button></form>`;
  const rows = view.receipts.map(r => [`<a data-opens-drawer href="${e(receiptUrl(r.id))}" data-donation-receipt="${e(r.number)}">${e(r.number)}</a>`, e(ist(r.issuedAt)), e(r.fund.name),
    rupees(r.amountMinor), e(modeLabel[r.mode]), e(r.donorDisplay), e(r.counter), receiptState(r)]);
  const totals = (title: string, list: [string, number][]) => table({ caption: title, head: [title, 'Amount'], rows: list.map(([k, v]) => [e(modeLabel[k] ?? k), rupees(v)]), numeric: [1], empty: 'None.' });
  return drawer({ id: 'page-title', title: 'Donations', subtitle: `${templeName} · ${view.businessDay} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview', actions,
    body: (guidance ?? moduleBanner(view.module.state)) +
      (actions ? guide('Record a donation', 'First check the receipts for this day to avoid duplicates. Select Record donation only after you receive payment. Choose the fund, check the amount and issue the receipt.') :
        view.module.state === 'active' ? guide('Review donation receipts', 'Select a day and open a receipt number to check it. To record a new donation, choose a donation counter assignment with a counter under My assignment.', [], 0, ['/staff/sign-in?manage', 'My assignment']) : '') + `<div class="day-tools">${filter}` +
      `<dl class="settlement-totals" data-donation-total="${view.total}"><dt>Receipts</dt><dd>${view.counted}${view.receipts.length !== view.counted ? ` (+${view.receipts.length - view.counted} voided)` : ''}</dd><dt>Total</dt><dd><strong>${rupees(view.total)}</strong></dd></dl></div>` +
      `<p class="note">Receipts are numbered by temple and year. They have no QR code and do not grant admission. Donor details are masked. Viewing them requires a reason and is audited.</p>` +
      '<div class="paired-sections">' + section('By fund', totals('Fund', view.byFund)) + section('By payment mode', totals('Mode', view.byMode)) + '</div>' +
      section('Receipts', table({ caption: 'Donation receipts', head: ['Receipt', 'Issued', 'Fund', 'Amount', 'Mode', 'Donor', 'Counter', 'Status'], rows, numeric: [3], empty: 'No donation receipts on this day. Choose a different day and select Show to find earlier receipts.', attrs: 'data-donation-list' })) });
}
export function newDonationDrawer(view: CounterView) {
  const p = view.policy;
  const body = view.canIssue && view.module.state === 'active' ? form('/v1/funds/donations', 'donation-issue', hidden('requestKey', 'don-' + key()) +
    `<p class="donation-step"><strong>1 · Check the payment</strong> · ${e(view.station?.replace(/^syn-counter-0*/, 'Counter ') ?? '')}<br>Record only money already received. Select the fund requested by the donor.</p>` +
    select('fund', 'Fund', p.funds.map(f => [f.id, f.name + (f.kind === 'designated' ? ' (designated)' : ' (general)')])) +
    `<label>Amount (₹) <input name="amount" aria-describedby="donation-range" inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?" required autocomplete="off"><small id="donation-range">${rupees(p.donation.minAmountMinor)} to ${rupees(p.donation.maxAmountMinor)}</small></label>` +
    select('mode', 'Payment mode', p.donation.modes.map(m => [m, modeLabel[m]])) +
    `<label><span data-reference-label>Payment reference (leave blank for cash)</span> <input name="reference" data-required-modes="${e(p.donation.referenceRequired.join(','))}" maxlength="64" autocomplete="off" spellcheck="false"></label>` +
    `<fieldset class="yes-no"><legend>2 · Who should appear on the receipt?</legend><label><input type="radio" name="donorKind" value="named" checked> Named donor</label><label><input type="radio" name="donorKind" value="anonymous"> Anonymous (no details kept)</label></fieldset>` +
    `<label>Donor name <input name="donor.name" minlength="2" maxlength="120" autocomplete="off"></label><label>Donor phone${p.donation.donorPhoneRequired ? '' : ' (optional)'} <input name="donor.phone"${p.donation.donorPhoneRequired ? ' required' : ''} inputmode="tel" maxlength="16" autocomplete="off"></label>` +
    `<label>Donor address (optional) <input name="donor.address" maxlength="200" autocomplete="off"></label>` +
    `<div class="donation-review"><strong>3 · Check before issuing</strong><p data-donation-preview aria-live="polite">Confirm the fund, amount, payment method and donor choice.</p><small>The receipt number is final. After a network error, retry this same form to avoid a duplicate.</small></div>`, 'Issue donation receipt')
    : '<p data-cannot-issue>Recording donations needs the donation counter role at an assigned counter of this temple, with the fund module active.</p>';
  return drawer({ id: 'donation-new-title', title: 'Record donation', subtitle: 'Issues a numbered donation receipt (no admission)', close: donationsUrl, body });
}
type ReceiptView = Awaited<ReturnType<ReturnType<typeof makeFunds>['receipt']>>;
export function receiptDrawer(view: ReceiptView, donor?: { donor: DonorDetail | null; purpose: string }, extra = '') {
  const r = view.receipt;
  const purposes = donorPurposes.map(p => [p, p.replaceAll('_', ' ')] as [string, string]);
  const reveal = donor ? `<h3>Donor details</h3><dl data-donor-revealed="${e(donor.purpose)}">${donor.donor ? `<dt>Name</dt><dd>${e(donor.donor.name)}</dd>${donor.donor.phone ? `<dt>Phone</dt><dd>${e(donor.donor.phone)}</dd>` : ''}${donor.donor.address ? `<dt>Address</dt><dd>${e(donor.donor.address)}</dd>` : ''}` : '<dt>Donor</dt><dd>Anonymous: no details kept</dd>'}</dl><p class="note">Shown for: ${e(donor.purpose.replaceAll('_', ' '))}. This view was recorded in the audit trail.</p>`
    : view.canRevealDonor && r.donorKind === 'named' ? `<h3>Donor details</h3><form method="get" action="${e(receiptUrl(r.id))}" data-donor-reveal>${select('purpose', 'Purpose', purposes)}<button type="submit" class="btn-secondary">Show donor details</button></form><p class="note">Each view is audited with its purpose.</p>` : '';
  const remittance = view.remittance ? `<dt>Remittance</dt><dd>${e(view.remittance.reference)} · ${e(view.remittance.status.replace('_', ' '))}</dd>` : '';
  return drawer({ id: 'donation-receipt-title', title: 'Donation receipt', subtitle: r.number, close: donationsUrl,
    body: `<dl data-receipt-number="${e(r.number)}" data-receipt-amount="${r.amountMinor}"><dt>Number</dt><dd>${e(r.number)}</dd><dt>Fund</dt><dd>${e(r.fund.name)} (${e(r.fund.kind)})</dd>` +
      `<dt>Amount</dt><dd><strong>${rupees(r.amountMinor)}</strong></dd><dt>Mode</dt><dd>${e(modeLabel[r.mode])}${r.paymentReference ? ' · ref ' + e(r.paymentReference) : ''} (recorded offline)</dd>` +
      `<dt>Donor</dt><dd>${e(r.donorDisplay)}</dd><dt>Issued</dt><dd>${e(ist(r.issuedAt))} at ${e(r.counter)} · ${e(r.shift)} shift</dd><dt>Status</dt><dd>${receiptState(r)}</dd>${remittance}` +
      `<dt>Admission</dt><dd data-admission="none">None. This receipt is not a darshan or seva ticket.</dd></dl>` +
      (view.canRevealDonor ? `<p><a href="${e(receiptPrintUrl(r.id))}" data-receipt-print>Print receipt (A4, browser print)</a></p>` : '') + reveal + extra });
}
export function receiptPrintPage(r: DonationReceipt, donor: DonorDetail | null, printedBy: string, printedAt: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Donation receipt ${e(r.number)} · MyPrayer</title>` +
    `<link rel="stylesheet" href="/staff/receipt-a4.css"></head><body data-donation-print="${e(r.number)}">` +
    `<div class="toolbar"><p>Donation receipt for a regular A4 printer, or Save as PDF. No thermal or physical printer integration is needed.</p><button type="button" data-a4-print>Print donation receipt (A4)</button><a href="${e(donationsUrl)}">Back to donations</a></div>` +
    `<main class="sheet"><header><div><p class="temple">${e(r.templeName)}</p><p class="code">Registry code ${e(r.registryCode)}</p></div><div class="title"><h1>Donation receipt</h1><p class="number">${e(r.number)}</p></div></header>` +
    `<section class="details"><dl><dt>Received from</dt><dd>${donor ? e(donor.name) : r.donorKind === 'anonymous' ? 'Anonymous donor' : e(r.donorDisplay)}</dd>` +
    `<dt>Fund</dt><dd>${e(r.fund.name)}</dd><dt>Amount</dt><dd class="total">${rupees(r.amountMinor)}</dd><dt>Payment</dt><dd>${e(modeLabel[r.mode])}${r.paymentReference ? ' · ' + e(r.paymentReference) : ''}</dd>` +
    `<dt>Issued</dt><dd>${e(ist(r.issuedAt))} · counter ${e(r.counter)}</dd></dl></section>` +
    (r.status === 'voided' ? `<p class="sample" data-voided-print>VOIDED${r.replacedBy ? ' · REPLACED BY ' + e(r.replacedBy.number) : ''} · NOT VALID AS A RECEIPT</p>` : '') +
    (r.replaces ? `<p class="note">Replaces voided receipt ${e(r.replaces.number)}.</p>` : '') +
    (r.image ? `<figure class="photo"><img src="/temple/donations/receipts/${encodeURIComponent(r.id)}/image?v=${r.image.version}" alt="Photo attached to receipt ${e(r.number)}"><figcaption>Receipt photo, version ${r.image.version}</figcaption></figure>` : '') +
    `<p class="refunded" data-no-admission>This is a donation receipt. It confers no darshan, seva or any other admission.</p>` +
    `<footer><p>Printed ${e(ist(printedAt))} by ${e(printedBy)} · MyPrayer fund collection · synthetic local build</p></footer></main><script src="/staff/receipt-a4.js"></script></body></html>`;
}

// ---------------- Reconciliation ----------------
type Reconciliation = Awaited<ReturnType<ReturnType<typeof makeFunds>['reconciliation']>>;
type HundiSummary = Awaited<ReturnType<ReturnType<typeof makeHundi>['summary']>>;
const statusChip = (s: Remittance['status']) => s === 'matched' ? chip('Matched', 'ok') : s === 'variance_accepted' ? chip('Variance accepted', 'warn') : s === 'variance_review' ? chip('Variance in review', 'danger') : chip('Rejected', 'neutral');
export function reconcilePage(report: Reconciliation, hundi: HundiSummary, templeName: string, extra = '') {
  const range = `<form class="filters filters-inline" method="get" action="${reconcileUrl}"><label>From (IST) <input type="date" name="from" value="${e(report.from)}"></label><label>To (IST) <input type="date" name="to" value="${e(report.to)}"></label><button type="submit" class="btn-secondary">Show</button></form>`;
  const g = (title: string, rows: Reconciliation['byFund'], head: string[], split = (k: string) => [k]) => section(title, table({ caption: title, head: [...head, 'Receipts', 'Amount', 'Reconciled'],
    rows: rows.map(r => [...split(r.key).map(x => e(modeLabel[x] ?? x)), String(r.count), rupees(r.amountMinor), rupees(r.reconciledMinor)]), numeric: [head.length, head.length + 1, head.length + 2], empty: 'None.' }));
  const pick = report.unremitted.map(r => `<li><label class="check"><input type="checkbox" name="receipts[]" value="${e(r.id)}" data-remit-receipt="${e(r.number)}"> ${e(r.number)} · ${rupees(r.amountMinor)} · ${e(modeLabel[r.mode])} · ${e(r.businessDay)}</label></li>`).join('');
  const record = report.canRecord && report.module.state === 'active' && report.unremitted.length ? section('Record a remittance or settlement', form('/v1/funds/remittances', 'remittance-record',
    `<p class="note">Cash, cheques and demand drafts go in a bank deposit; UPI, card and transfers in a settlement. Each receipt joins one remittance only. Any difference between the amount and the receipts goes to an independent reviewer.</p>` +
    select('kind', 'Kind', [['bank_deposit', 'Bank deposit (cash, cheque, DD)'], ['settlement', 'Settlement (UPI, card, transfer)']]) +
    `<label>Reference (deposit slip or settlement ID) <input name="reference" required maxlength="64" spellcheck="false" autocomplete="off"></label>` +
    `<label>Deposited or settled on <input type="date" name="depositedOn" required></label><label>Amount deposited or settled (₹) <input name="amount" inputmode="decimal" required></label>` +
    `<fieldset><legend>Receipts</legend><ul class="links" data-unremitted>${pick}</ul></fieldset>`, 'Record remittance')) : '';
  const remRows = report.remittances.map(r => [`<a data-opens-drawer href="${e(remittanceUrl(r.id))}" data-remittance="${e(r.reference)}">${e(r.reference)}</a>`, e(r.kind.replace('_', ' ')), e(r.depositedOn),
    rupees(r.amountMinor), rupees(r.receiptsTotalMinor), `<span data-variance="${r.varianceMinor}">${rupees(r.varianceMinor)}</span>`, statusChip(r.status)]);
  const hundiRows = hundi.openings.map(o => [`<a href="${e(openingUrl(o.id))}">${e(o.number)}</a>`, e(o.boxCode), e(o.status), o.count ? rupees(effectiveTotal(o)) : '—',
    o.remittance ? rupees(o.remittance.amountMinor) : '—', o.remittance ? rupees(o.remittance.varianceMinor) : '—']);
  return drawer({ id: 'page-title', title: 'Donation reconciliation', subtitle: `${templeName} · ${report.from}${report.to !== report.from ? ' to ' + report.to : ''} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: moduleBanner(report.module.state) + range + extra +
      `<dl class="settlement-totals" data-reconcile-totals data-total="${report.total}" data-reconciled="${report.reconciled}" data-in-review="${report.inReview}" data-open="${report.open}"><dt>Donation receipts</dt><dd>${rupees(report.total)}</dd><dt>Reconciled</dt><dd>${rupees(report.reconciled)}</dd>` +
      `<dt>In variance review</dt><dd>${rupees(report.inReview)}</dd><dt>Not yet remitted</dt><dd>${rupees(report.open)}</dd></dl>` +
      `<p data-reconcile-check="${report.balanced ? 'balanced' : 'mismatch'}">${report.balanced ? 'Balanced: every receipt is reconciled, in review or not yet remitted.' : 'Mismatch between receipts and their reconciliation states.'}</p>` +
      record + section('Remittances and settlements', table({ caption: 'Remittances', head: ['Reference', 'Kind', 'Date', 'Amount', 'Receipts', 'Variance', 'Status'], rows: remRows, numeric: [3, 4, 5], empty: 'No remittances yet.', attrs: 'data-remittances' })) +
      g('By day, counter and shift', report.byDayCounterShift, ['Day', 'Counter', 'Shift'], k => k.split('|')) + g('By cashier', report.byCashier, ['Cashier']) + g('By fund', report.byFund, ['Fund']) + g('By mode', report.byMode, ['Mode']) +
      section('Hundi (anonymous box money, kept apart from donation receipts)', `<dl class="settlement-totals" data-hundi-totals data-counted="${hundi.countedMinor}" data-remitted="${hundi.remittedMinor}"><dt>Counted</dt><dd>${rupees(hundi.countedMinor)}</dd><dt>Remitted</dt><dd>${rupees(hundi.remittedMinor)}</dd><dt>Variance</dt><dd>${rupees(hundi.varianceMinor)}</dd></dl>` +
        table({ caption: 'Hundi openings', head: ['Opening', 'Box', 'Status', 'Counted', 'Deposited', 'Variance'], rows: hundiRows, numeric: [3, 4, 5], empty: 'No hundi openings in this range.' })) });
}
export function remittanceDrawer(r: Remittance, receipts: DonationReceipt[], canReview: boolean, personId: string) {
  const own = r.createdBy === personId;
  const actions = r.status === 'variance_review' && canReview ? (own ? '<p data-own-remittance>You recorded this remittance; a different authorized reviewer must decide the variance.</p>' : '') +
    form('/v1/funds/remittances/review', 'remittance-accept', hidden('remittance', r.id) + hidden('decision', 'accept') + '<label>Explanation <input name="reason" minlength="5" maxlength="300" required></label>', 'Accept variance (reconcile receipts)') +
    form('/v1/funds/remittances/review', 'remittance-reject', hidden('remittance', r.id) + hidden('decision', 'reject') + '<label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Reject (release receipts)', true) : '';
  return drawer({ id: 'remittance-title', title: 'Remittance ' + r.reference, subtitle: r.kind.replace('_', ' ') + ' · ' + r.depositedOn, close: reconcileUrl,
    body: `<dl data-remittance-status="${r.status}"><dt>Amount</dt><dd>${rupees(r.amountMinor)}</dd><dt>Receipts total</dt><dd>${rupees(r.receiptsTotalMinor)}</dd><dt>Variance</dt><dd><strong>${rupees(r.varianceMinor)}</strong></dd>` +
      `<dt>Status</dt><dd>${statusChip(r.status)}</dd><dt>Recorded</dt><dd>${e(ist(r.createdAt))}</dd>${r.review ? `<dt>Review</dt><dd>${e(r.review.decision)} · ${e(r.review.reason)} · ${e(ist(r.review.at))}</dd>` : ''}</dl>` +
      `<h3>Receipts (${receipts.length})</h3><ul>${receipts.map(x => `<li>${e(x.number)} · ${rupees(x.amountMinor)} · ${e(modeLabel[x.mode])}${x.replacedBy ? ' · replaced by ' + e(x.replacedBy.number) : ''}</li>`).join('')}</ul>` +
      (r.substitutions?.length ? `<h3>Substitutions</h3><ul data-substitutions>${r.substitutions.map(x => `<li>${e(x.fromNumber)} → ${e(x.toNumber)} · ${e(ist(x.at))} (approved correction)</li>`).join('')}</ul>` : '') + actions });
}

// ---------------- Hundi ----------------
type HundiOverview = Awaited<ReturnType<ReturnType<typeof makeHundi>['overview']>>;
const openingStatus: Record<HundiOpening['status'], string> = { counting: 'Counting', awaiting_witness: 'Awaiting witness', ready: 'Witnessed · ready to finalize', finalized: 'Finalized · awaiting remittance', remitted: 'Remitted' };
export function hundiPage(view: HundiOverview, templeName: string, extra = '', guidance?: string) {
  const actions = view.canRecord && view.moduleState === 'active' ? `<a class="button" data-opens-drawer href="${newBoxUrl}">Register box</a>` : '';
  const boxes = view.boxes.map(b => [e(b.code), e(b.location), e(b.fund.name), `<span data-seal="${e(b.seal.number)}">${e(b.seal.number)}</span>`,
    (b.status === 'retired' ? 'Retired' : b.openOpeningId ? `<a href="${e(openingUrl(b.openOpeningId))}" data-opens-drawer>Open count</a>` : view.canRecord && view.moduleState === 'active' ? `<a data-opens-drawer href="${e(openBoxUrl(b.id))}" data-open-box="${e(b.code)}">Open box</a>` : chip('Sealed', 'ok'))
      + (view.canRecord && view.moduleState === 'active' && b.status !== 'retired' ? ` · <a data-opens-drawer href="/temple/hundi/boxes/${encodeURIComponent(b.id)}/edit" data-edit-box="${e(b.code)}">Modify</a>` : '')]);
  const openings = view.openings.map(o => [`<a data-opens-drawer href="${e(openingUrl(o.id))}" data-opening="${e(o.number)}">${e(o.number)}</a>`, e(o.boxCode), e(ist(o.openedAt)),
    `<span data-opening-status="${o.status}">${chip(openingStatus[o.status], o.status === 'remitted' ? 'ok' : o.status === 'awaiting_witness' ? 'warn' : 'neutral')}</span>`, o.count ? rupees(effectiveTotal(o)) : '—', `${o.witnesses.length}/${view.policy.hundi.witnessesRequired}`,
    String(o.exceptions.filter(x => x.status === 'open').length), o.remittance ? rupees(o.remittance.varianceMinor) : '—']);
  const awaiting = view.valuables.filter(v => v.status === 'awaiting_custody');
  const custody = awaiting.map(v => `<li data-valuable="${e(v.id)}">${e(v.category.replace('_', ' '))} · ${e(v.description)} · qty ${v.quantity}${v.weightMilligrams !== undefined ? ' · ' + (v.weightMilligrams / 1000).toFixed(3) + ' g' : ''} · from ${e(v.openingNumber)}` +
    (view.canCustody ? form('/v1/hundi/valuables/custody', 'valuable-custody', hidden('valuable', v.id) + '<label>Valuables register reference <input name="registerRef" required maxlength="64"></label>', 'Take into custody') : '') + '</li>').join('');
  return drawer({ id: 'page-title', title: 'Hundi', subtitle: templeName + ' · anonymous offering boxes', close: '/temple', back: '/temple', backLabel: 'Overview', actions,
    body: (guidance ?? moduleBanner(view.moduleState)) + extra +
      (actions ? view.boxes.some(b => b.status !== 'retired') ?
        guide('Count a hundi', 'Find the box by its code and check the seal. Choose Open box to begin or Open count to continue.') :
        guide('Register your first box', 'Choose Register box and enter the location, fund and seal number.') : '') +
      countLinks('Hundi activity', [[view.boxes.filter(b => b.status !== 'retired').length, 'Active boxes', 'boxes'],
        [view.openings.filter(o => o.status === 'awaiting_witness').length, 'Awaiting witness', 'openings'],
        [view.openings.filter(o => o.status === 'finalized').length, 'Awaiting remittance', 'openings'],
        [awaiting.length, 'Awaiting custody', 'custody']]) +
      `<p class="note">Hundi money is anonymous: no donor receipt is issued for it and its totals are kept apart from donation receipts. Every count needs ${view.policy.hundi.witnessesRequired} independent witness${view.policy.hundi.witnessesRequired > 1 ? 'es' : ''} (never the counter) before it is finalized. Policy ${e(view.policy.version)} (${e(view.policy.source)}).</p>` +
      section('Boxes', table({ caption: 'Hundi boxes', head: ['Box', 'Location', 'Fund', 'Seal on record', ''], rows: boxes, empty: 'No boxes registered.', attrs: 'data-hundi-boxes' }), { id: 'boxes' }) +
      section('Openings and counts', table({ caption: 'Hundi openings', head: ['Opening', 'Box', 'Opened', 'Status', 'Counted', 'Witnesses', 'Open exceptions', 'Remittance variance'], rows: openings, numeric: [4, 7], empty: 'No openings yet.', attrs: 'data-hundi-openings' }), { id: 'openings' }) +
      section('Non-cash finds awaiting custody', (awaiting.length ? `<ul data-valuables>${custody}</ul>` : '<p class="empty">None.</p>') + `<p><a href="/temple/hundi/valuables" data-valuables-link>Open the valuables register</a> (custody history, transfers, valuation, verification, disposal).</p>`, { id: 'custody' }) });
}
export function newBoxDrawer(policy: FundPolicy) {
  return drawer({ id: 'box-new-title', title: 'Register hundi box', subtitle: 'Records the box and the seal applied to it', close: hundiUrl,
    body: form('/v1/hundi/boxes', 'box-register', `<label>Box code <input name="code" required maxlength="20" pattern="[A-Za-z0-9][A-Za-z0-9-]{1,19}" autocomplete="off"></label>` +
      `<label>Location <input name="location" required maxlength="120"></label>` + select('fund', 'Fund', policy.funds.map(f => [f.id, f.name])) +
      `<label>Seal number applied <input name="seal" required maxlength="40" autocomplete="off" spellcheck="false"></label>`, 'Register box') });
}
export function openBoxDrawer(box: { id: string; code: string; seal: { number: string; appliedAt: string } }) {
  return drawer({ id: 'box-open-title', title: 'Open box ' + box.code, subtitle: 'Check the seal before breaking it', close: hundiUrl,
    body: `<p>Seal on record: <strong data-expected-seal>${e(box.seal.number)}</strong> (applied ${e(ist(box.seal.appliedAt))}).</p>` +
      form('/v1/hundi/openings', 'box-open', hidden('box', box.id) + hidden('requestKey', 'hun-' + key()) +
        `<label>Seal number found on the box <input name="sealFound" required maxlength="40" autocomplete="off" spellcheck="false"></label>` +
        `<fieldset class="yes-no"><legend>Seal condition</legend><label><input type="radio" name="sealIntact" value="yes" checked> Intact</label><label><input type="radio" name="sealIntact" value="no"> Broken or tampered</label></fieldset>` +
        `<label>Evidence references (photo or video IDs; required for a discrepancy) <input name="evidenceRefs" maxlength="400" data-split="," spellcheck="false"></label>` +
        `<label>Note (required for a discrepancy) <input name="note" maxlength="300"></label>` +
        `<p class="consequence">A different seal number or a broken seal is recorded as a seal discrepancy. Counting can continue, but the count cannot be finalized until an independent reviewer decides it.</p>`, 'Open box and start count') });
}
type OpeningView = Awaited<ReturnType<ReturnType<typeof makeHundi>['opening']>>;
export function openingDrawer(view: OpeningView, stepUp?: { fresh: boolean; verifiedAt?: string }, extra = '') {
  const o = view.opening, c = view.can, p = view.policy;
  const exc = o.exceptions.map(x => `<li data-exception="${x.kind}" data-exception-status="${x.status}"><strong>${e(x.kind.replaceAll('_', ' '))}</strong> · ${e(x.status)} · ${e(x.detail)}` +
    `${x.evidenceRefs?.length ? ' · evidence ' + x.evidenceRefs.map(e).join(', ') : ''}${x.decisionReason ? ' · decision: ' + e(x.decisionReason) : ''}` +
    (x.status === 'open' && c.review ? x.kind === 'seal_discrepancy'
      ? form('/v1/hundi/exceptions/review', 'exception-accept', hidden('opening', o.id) + hidden('exception', x.id) + hidden('decision', 'accept') + '<label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Accept discrepancy (count may proceed)')
      : x.kind === 'witness_dispute'
        ? form('/v1/hundi/exceptions/review', 'exception-recount', hidden('opening', o.id) + hidden('exception', x.id) + hidden('decision', 'recount') + '<label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Order recount') +
          form('/v1/hundi/exceptions/review', 'exception-accept', hidden('opening', o.id) + hidden('exception', x.id) + hidden('decision', 'accept') + '<label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Count stands', true)
        : form('/v1/hundi/exceptions/review', 'exception-accept', hidden('opening', o.id) + hidden('exception', x.id) + hidden('decision', 'accept') + '<label>Explanation <input name="reason" minlength="5" maxlength="300" required></label>', 'Accept variance') +
          form('/v1/hundi/exceptions/review', 'exception-reject', hidden('opening', o.id) + hidden('exception', x.id) + hidden('decision', 'reject') + '<label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Reject deposit entry', true)
      : x.status === 'open' && c.self ? '<p>You prepared this count; an independent reviewer decides this exception.</p>' : '') + '</li>').join('');
  const countForm = o.status === 'counting' && c.count ? form('/v1/hundi/openings/count', 'hundi-count', hidden('opening', o.id) +
    `<div class="table-wrap"><table data-denominations><caption class="sr-only">Count by denomination</caption><thead><tr><th scope="col">Denomination</th><th scope="col">Pieces</th></tr></thead><tbody>` +
    denominations.map(d => `<tr><td>${e(d.label)}</td><td><input name="lines.${d.key}" inputmode="numeric" pattern="\\d{0,7}" size="7" aria-label="${e(d.label)} pieces"></td></tr>`).join('') + '</tbody></table></div>' +
    `<fieldset><legend>Non-cash finds (optional)</legend>${[1, 2].map(i => select(`finds.${i}.category`, `Find ${i} category`, [['', '—'], ...findCategories.map(f => [f, f.replaceAll('_', ' ')] as [string, string])], false) +
      `<label>Description <input name="finds.${i}.description" maxlength="160"></label><label>Quantity <input name="finds.${i}.quantity" inputmode="numeric" maxlength="4"></label>` +
      `<label>Weight (g, optional) <input name="finds.${i}.weightGrams" inputmode="decimal" maxlength="10"></label><label>Evidence reference <input name="finds.${i}.evidenceRef" maxlength="64"></label>`).join('')}</fieldset>`, 'Submit count for witnessing') : '';
  const lines = o.count ? Object.entries(o.count.lines).map(([k, n]) => { const d = denominations.find(x => x.key === k)!; return [e(d.label), String(n), rupees(n * d.paise)]; }) : [];
  const countSummary = o.count ? `<h3>Count</h3>` + table({ caption: 'Count', head: ['Denomination', 'Pieces', 'Value'], rows: lines, numeric: [1, 2], empty: 'No cash denominations recorded.' }) +
    `<p data-count-total="${o.count.totalMinor}">Total cash: <strong>${rupees(o.count.totalMinor)}</strong> · counted ${e(ist(o.count.countedAt))}</p>` +
    (o.count.finds.length ? `<ul data-finds>${o.count.finds.map(f => `<li>${e(f.category.replaceAll('_', ' '))} · ${e(f.description)} · qty ${f.quantity}</li>`).join('')}</ul>` : '') : '';
  const purpose = 'hundi-witness:' + o.id;
  const stepUpBox = p.hundi.witnessStepUp && stepUp && !stepUp.fresh ? `<div class="step-up" data-step-up data-purpose="${e(purpose)}" data-step-up-state="required"><p>A fresh face and liveness check is required before signing as witness (a development sign-in is exempt, as for every step-up except printing).</p>` +
    `<button type="button" data-step-up-start>Verify face to witness</button><div data-step-up-panel hidden><video data-step-up-preview playsinline muted aria-label="Live camera preview"></video><p data-step-up-instruction aria-live="polite"></p>` +
    `<button type="button" data-step-up-capture>Start camera</button></div><p role="alert" data-step-up-error></p></div>` : '';
  const witnessForm = o.status === 'awaiting_witness' && c.witness ? stepUpBox + form('/v1/hundi/openings/witness', 'hundi-witness', hidden('opening', o.id) +
    `<p class="note">Count the cash yourself and enter the total you observed. If it differs, dispute the count with a reason.</p>` +
    `<fieldset class="yes-no"><legend>Statement</legend><label><input type="radio" name="decision" value="attest" checked> I attest this count</label><label><input type="radio" name="decision" value="dispute"> I dispute this count</label></fieldset>` +
    `<label>Total I observed (₹) <input name="observedTotal" inputmode="decimal"></label><label>Reason (for a dispute) <input name="reason" maxlength="300"></label>`, 'Sign as witness') : '';
  const witnesses = `<h3>Witnesses (${o.witnesses.length} of ${p.hundi.witnessesRequired})</h3>` + (o.witnesses.length ? `<ul data-witnesses>${o.witnesses.map(w => `<li>${e(w.personId)} · ${e(w.role)} · ${e(ist(w.at))} · ${w.stepUp === 'verified' ? 'face verified' : 'development sign-in'}</li>`).join('')}</ul>` : '<p>None yet.</p>') +
    (o.status === 'awaiting_witness' && c.self ? '<p data-self-witness>You prepared or counted this box: a different person must witness it.</p>' : '') + witnessForm;
  const finalize = o.status === 'ready' && c.finalize ? form('/v1/hundi/openings/finalize', 'hundi-finalize', hidden('opening', o.id) + '<label>New seal number applied <input name="newSeal" required maxlength="40" autocomplete="off"></label>', 'Finalize count and reseal box') : '';
  const remit = o.status === 'finalized' && !o.remittance && c.remit ? form('/v1/hundi/openings/remit', 'hundi-remit', hidden('opening', o.id) +
    `<label>Bank deposit reference <input name="reference" required maxlength="64" spellcheck="false" autocomplete="off"></label><label>Deposited on <input type="date" name="depositedOn" required></label>` +
    `<label>Amount deposited (₹) <input name="amount" inputmode="decimal" required></label>`, 'Record remittance') : '';
  const remittance = o.remittance ? `<h3>Remittance</h3><dl data-hundi-remittance="${o.remittance.status}" data-variance="${o.remittance.varianceMinor}"><dt>Reference</dt><dd>${e(o.remittance.reference)}</dd><dt>Deposited</dt><dd>${rupees(o.remittance.amountMinor)} on ${e(o.remittance.depositedOn)}</dd>` +
    `<dt>Counted</dt><dd>${rupees(effectiveTotal(o))}</dd><dt>Variance</dt><dd><strong>${rupees(o.remittance.varianceMinor)}</strong></dd><dt>Status</dt><dd>${e(o.remittance.status.replace('_', ' '))}</dd></dl>` : '';
  const valuables = view.valuables.length ? `<h3>Non-cash finds</h3><ul>${view.valuables.map(v => `<li data-valuable-status="${v.status}">${e(v.category.replaceAll('_', ' '))} · ${e(v.description)} · ${v.status === 'in_custody' ? 'in custody (' + e(v.custodyRef ?? '') + ')' : 'awaiting custodian'}</li>`).join('')}</ul>` : '';
  return drawer({ id: 'opening-title', title: 'Hundi opening', subtitle: o.number + ' · box ' + o.boxCode, close: hundiUrl,
    body: `<dl data-opening-state="${o.status}"><dt>Status</dt><dd>${e(openingStatus[o.status])}</dd><dt>Opened</dt><dd>${e(ist(o.openedAt))} by ${e(o.preparedBy)}</dd>` +
      `<dt>Seal</dt><dd>expected ${e(o.expectedSeal)} · found ${e(o.sealFound)} · ${o.sealIntact ? 'intact' : 'broken'}</dd>${o.recounts ? `<dt>Recounts</dt><dd>${o.recounts}</dd>` : ''}${o.newSeal ? `<dt>New seal</dt><dd>${e(o.newSeal)}</dd>` : ''}</dl>` +
      (exc ? `<h3>Exceptions</h3><ul data-exceptions>${exc}</ul>` : '') + countForm + countSummary + (o.count ? witnesses : '') + finalize + remittance + remit + valuables +
      (o.acknowledgementNumber ? `<p><a href="/temple/hundi/openings/${encodeURIComponent(o.id)}/acknowledgement" data-ack-link="${e(o.acknowledgementNumber)}">Print count and remittance acknowledgement ${e(o.acknowledgementNumber)} (A4)</a></p>` : '') + extra });
}

// ---------------- Ministry ----------------
type MinistryView = Awaited<ReturnType<ReturnType<typeof makeFunds>['ministryView']>>;
export function ministryFundsPage(view: MinistryView, escalated: { temple: string; alerts: { id: string; source: { kind: string; ref: string }; amountMinor?: number; raisedAt: string; escalatedAt?: string; status: string }[] }[] = [], canAcknowledge = false) {
  const rows = view.rows.map(r => {
    const change = r.pendingChange;
    const pending = change ? `Pending: ${e(change.from)} → ${e(change.to)}` + (view.canDecide && change.proposedBy !== view.personId
      ? form('/v1/funds/module/decide', 'funds-module-approve', hidden('change', change.id) + hidden('decision', 'approve') + '<label>Reason <input name="reason" minlength="5" maxlength="250" required></label>', 'Approve')
        + form('/v1/funds/module/decide', 'funds-module-reject', hidden('change', change.id) + hidden('decision', 'reject') + '<label>Reason <input name="reason" minlength="5" maxlength="250" required></label>', 'Reject', true)
      : change.proposedBy === view.personId ? ' (you proposed it; an independent approver decides)' : '') : '';
    const next = r.module.state === 'active' ? [['suspended', 'Suspend'], ['retired', 'Retire']] : r.module.state === 'suspended' ? [['active', 'Reactivate'], ['retired', 'Retire']] : [['active', 'Activate']];
    const propose = !change && view.canPropose ? form('/v1/funds/module/propose', 'funds-module-propose', hidden('temple', r.temple.id) + select('state', 'Change to', next as [string, string][]) +
      '<label>Reason <input name="reason" minlength="5" maxlength="250" required></label>', 'Propose') : '';
    return [`<span data-funds-temple="${e(r.temple.id)}">${e(r.temple.name)}</span><br><small>${e(templeIdentifier(r.temple))} · ${e(r.temple.jurisdiction)}</small>`,
      `<span data-funds-state="${e(r.module.state)}">${e(r.module.state.replace('_', ' '))}</span>${pending}${propose}`,
      `${r.donations.count} · ${rupees(r.donations.totalMinor)}`, rupees(r.donations.reconciledMinor), rupees(r.donations.unremittedMinor), String(r.remittancesInReview),
      `${r.hundi.openings} · ${rupees(r.hundi.countedMinor)}`, rupees(r.hundi.remittedMinor), `${r.hundi.awaitingWitness} / ${r.hundi.openExceptions} / ${r.hundi.variances}`];
  });
  return drawer({ id: 'page-title', title: 'Fund collection oversight', subtitle: view.scope.stateScope + (view.scope.jurisdiction ? ' · ' + view.scope.jurisdiction : ''), close: '/ministry', back: '/ministry', backLabel: 'Overview',
    body: `<p class="note">Per-temple aggregates only: no donor details and no receipt rows. Module changes need a proposer and a different approver with jurisdiction.</p>` +
      section('Temples in scope', table({ caption: 'Fund collection by temple', head: ['Temple', 'Fund module', 'Donations', 'Reconciled', 'Not remitted', 'Variances in review', 'Hundi counted', 'Hundi remitted', 'Awaiting witness / open exceptions / variances'],
        rows, numeric: [2, 3, 4, 5, 6, 7], empty: 'No temples in scope.', attrs: 'data-funds-oversight' }), { id: 'fund-totals' }) +
      section('Escalated alerts', '<p><a href="/ministry/notices/funds" data-ministry-fund-notices-link>Your alert notices</a></p>' + (escalated.some(t => t.alerts.length) ? `<ul class="links" data-ministry-alerts>${escalated.flatMap(t => t.alerts.map(a => `<li data-alert="${e(a.id)}">${e(t.temple)} · ${e(a.source.kind.replaceAll('_', ' '))} · ${e(a.source.ref)}${a.amountMinor !== undefined ? ' · ' + rupees(a.amountMinor) : ''} · escalated ${e(ist(a.escalatedAt ?? a.raisedAt))} · ${e(a.status)}` +
        (canAcknowledge && a.status === 'open' ? form('/v1/funds/alerts/acknowledge', 'alert-acknowledge', hidden('alert', a.id) + '<label>Note <input name="note" minlength="5" maxlength="300" required></label>', 'Acknowledge', true) : '') + '</li>')).join('')}</ul>` : '<p class="empty" data-ministry-alerts-empty>No escalated alerts.</p>'), { id: 'fund-alerts' }) +
      section('Rules pending departmental confirmation', `<ul data-pending-confirmation>${view.pendingConfirmation.map(x => `<li><strong>${e(x.id)}</strong> ${e(x.rule)}</li>`).join('')}</ul>`) +
      section('Other pending external decisions', `<ul data-pending-external>${view.pendingExternal.map(x => `<li><strong>${e(x.id)}</strong> ${e(x.rule)}</li>`).join('')}</ul>`) });
}

// ---------------- Audit lineage ----------------
export function fundsLineagePage(institution: string, chainOk: boolean, trace: ReturnType<typeof traceFund> | null, ref: string) {
  const lookup = `<form class="filters filters-inline" method="get" action="${fundsLineageUrl}" role="search"><label>Donation receipt or hundi opening number <input name="ref" value="${e(ref)}" required maxlength="80" spellcheck="false"></label><button type="submit">Trace</button></form>`;
  const rows = (trace?.events ?? []).map((x: EvidenceEvent) => [String(x.seq), e(ist(x.at)), `<code>${e(x.action)}</code>`, x.outcome === 'allowed' ? chip('allowed', 'ok') : chip(x.outcome + (x.reason ? ': ' + x.reason : ''), 'danger'), e(x.actor), e(x.role ?? '')]);
  return drawer({ id: 'page-title', title: 'Funds lineage', subtitle: institution, close: '/audit', back: '/audit', backLabel: 'Audit evidence',
    body: lookup + `<p data-chain="${chainOk ? 'ok' : 'broken'}">${chainOk ? 'Chain verified.' : 'Chain verification failed.'}</p>` +
      (ref ? trace ? section(`Trail of ${trace.ref} (${trace.kind})`, table({ caption: 'Funds lineage', head: ['Seq', 'At', 'Action', 'Outcome', 'Actor', 'Role'], rows, empty: 'No events.', attrs: 'data-funds-trail' }))
        : '<p class="empty" data-funds-trail-empty>No donation receipt or hundi opening with that number in your scope.</p>' : '') });
}
export { pendingConfirmation };
