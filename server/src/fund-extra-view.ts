// Fund collection screens added after the first slice: photos on donation receipts and hundi counts (attach, preview, replace, print),
// the printable hundi count and remittance acknowledgement, corrections (void, void-and-reissue, count adjustment) and their decisions,
// hundi box modification, sample donation certificates, the valuables register with custody history, variance alerts, the journal with
// its trial balance, and the role-aware guidance shown while the fund module is not active. Forms go through drawer.js (JSON).
import { stateHeader, a4Foot } from './state-header.ts';
import { randomBytes } from 'node:crypto';
import { drawer, escapeHtml } from './drawer.ts';
import { denominations, findCategories, rupees } from './fund-policy.ts';
import type { FundPolicy } from './fund-policy.ts';
import type { Correction, DonationReceipt, DonorDetail, FundAlert, FundImage, HundiBox, HundiOpening, TaxCertificate, Valuable } from './funds-store.ts';
import { effectiveTotal } from './funds-store.ts';
import type { FundCertificates } from './fund-certificates.ts';
import type { FundCorrections } from './fund-corrections.ts';
import type { FundValuables } from './fund-valuables.ts';
import type { makeFundBooks } from './fund-books.ts';
import { chip, section, table } from './layout.ts';
import { custodianChoices, custodians, deciders, fold, jobCard, money, moreDetails, nameOf, needHelp, peopleCards, plainNumber, things, work, workCols, workQueue } from './fund-ux.ts';
import type { People, QueueItem } from './fund-ux.ts';

const e = escapeHtml;
const ist = (iso?: string) => iso ? new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) + ' IST' : '';
const key = () => randomBytes(12).toString('base64url');
const hidden = (name: string, value: string) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
const form = (action: string, name: string, fields: string, label: string, secondary = false) =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit"${secondary ? ' class="btn-secondary"' : ''}>${e(label)}</button><p role="alert" data-form-error></p></form>`;
const select = (name: string, label: string, options: [string, string][], selected?: string, required = true) =>
  `<label>${e(label)} <select name="${e(name)}"${required ? ' required' : ''}>${options.map(([v, l]) => `<option value="${e(v)}"${v === selected ? ' selected' : ''}>${e(l)}</option>`).join('')}</select></label>`;
const modeLabel: Record<string, string> = { cash: 'Cash', upi: 'UPI', card: 'Card', cheque: 'Cheque', demand_draft: 'Demand draft', bank_transfer: 'Bank transfer' };
const words = (s: string) => s.replaceAll('_', ' ');

export const donationImageUrl = (id: string, v: number) => `/temple/donations/receipts/${encodeURIComponent(id)}/image?v=${v}`;
export const openingImageUrl = (id: string, v: number) => `/temple/hundi/openings/${encodeURIComponent(id)}/image?v=${v}`;
export const acknowledgementUrl = (id: string) => `/temple/hundi/openings/${encodeURIComponent(id)}/acknowledgement`;
export const boxEditUrl = (id: string) => `/temple/hundi/boxes/${encodeURIComponent(id)}/edit`;
export const certificatesUrl = '/temple/donations/certificates';
export const certificatePrintUrl = (id: string) => `${certificatesUrl}/${encodeURIComponent(id)}/print`;
export const valuablesUrl = '/temple/hundi/valuables';
export const valuableUrl = (id: string) => `${valuablesUrl}/${encodeURIComponent(id)}`;
export const ledgerUrl = '/temple/donations/ledger';
export const correctionsUrl = '/temple/donations/corrections';

// ---------------- Module not active: role-aware guidance ----------------
// Who does what before fund collection can be used here, what this assignment will be able to do once it is active, and (local demo only)
// how to start the demo with sample data. The two-person Ministry activation itself is unchanged.
export function moduleGuidance(state: string, role: string, abilities: string[], demoSeedHint = false, people: People = {}) {
  if (state === 'active') return '';
  const eo = role === 'executive-officer';
  const title = state === 'not_requested' ? 'Donations and hundi are not switched on yet' : state === 'suspended' ? 'Donations and hundi are paused' : 'Donations and hundi are closed';
  const lead = state === 'not_requested'
    ? (eo ? 'The Ministry switches this on for the temple. There is no request button: call the registry operator below and ask them to propose it.' : 'The Ministry switches this on. Until then you can look at records but not issue receipts or count the hundi.')
    : 'Records stay readable. New receipts, counts and bank deposits wait until the Ministry switches it back on.';
  const you = abilities.length ? 'Once it is on you can: ' + abilities.map(e).join('; ') + '.' : 'Your role only reads fund records.';
  return `<section class="eticket-path fund-job" data-funds-module="${e(state)}" data-funds-guidance><span class="path-kicker">Donations and hundi</span><div class="path-open">` +
    `<span class="path-eyebrow">${eo ? 'Your turn: make a call' : 'Waiting on the Ministry'}</span><h3>${e(title)}</h3><p class="fund-lead">${e(lead)}</p>` +
    `<ol class="fund-steps"><li><b>Registry operator proposes</b> it for this temple.</li><li><b>A different registry approver</b> switches it on.</li><li><b>Staff start</b>: the counter records donations, the hundi is counted with a witness.</li></ol>` +
    peopleCards(people, ['registry-operator', 'registry-approver'], 'Who switches it on', [], 2) +
    (eo ? '' : peopleCards(people, ['executive-officer'], 'Who to ask at the temple', [], 1)) +
    `<p class="path-wait"><b>While you wait</b> ${e(you)}</p>` + needHelp(people, eo ? ['registry-operator', 'registry-approver'] : ['executive-officer'], 'if nothing has changed after a working day.') +
    (demoSeedHint ? `<p class="note" data-demo-seed-hint>Local demo only: start the demo with <code>MYPRAYER_DEMO_FUNDS_SEED=local</code> to have temple A switched on with sample records.</p>` : '') + `</div></section>`;
}
export function abilitiesFor(permissions: string[]) {
  const has = (p: string) => permissions.includes(p);
  return [
    ...(has('donation.receipt.issue') ? ['record donations and issue receipts', 'attach a receipt photo', 'request a void or a corrected receipt'] : []),
    ...(has('finance.reconcile') ? ['reconcile receipts against deposits and settlements', 'record hundi deposits', 'request sample donation certificates', 'request corrections'] : []),
    ...(has('adjustment.approve') ? ['decide variances, corrections, certificates and valuables disposals prepared by others'] : []),
    ...(has('hundi.count.record') ? ['register, modify and open hundi boxes', 'count, finalize and print acknowledgements', 'request count adjustments'] : []),
    ...(has('asset.custody.record') ? ['take hundi valuables into custody, transfer them and request disposal'] : []),
    ...(has('asset.valuation.record') ? ['value hundi valuables'] : []),
    ...(has('temple.operations.read') ? ['witness hundi counts', 'read fund records'] : []),
  ];
}

// ---------------- Photos ----------------
export function imageSection(o: { kind: 'donation' | 'hundi'; id: string; number: string; image?: FundImage; canAttach: boolean; locked: string | null; canView: boolean; enabled: boolean; people?: People }) {
  if (!o.enabled && !o.image) return '';
  const url = o.kind === 'donation' ? donationImageUrl : openingImageUrl;
  const what = o.kind === 'donation' ? 'Receipt photo (optional)' : 'Count photo (optional)';
  const status = o.image ? `<p data-image-status-text>Photo attached (version ${o.image.version}).${o.locked ? ' Locked: ' + (o.kind === 'donation' ? 'the receipt is remitted, certified or voided.' : 'the count is finalized.') : ' You can replace it until it is locked.'}</p>`
    : `<p data-image-status-text>No photo yet. It is valid without one.</p>`;
  const figure = o.image && o.canView ? `<figure class="receipt-photo" data-image-current="${o.image.version}"><img src="${e(url(o.id, o.image.version))}" alt="Photo attached to ${e(o.number)}" width="${o.image.width}" height="${o.image.height}" loading="lazy">` +
    `<figcaption>${o.image.width} × ${o.image.height} · ${Math.round(o.image.size / 1024)} KB · attached ${e(ist(o.image.attachedAt))} by ${e(nameOf(o.people ?? {}, o.image.attachedBy))}</figcaption></figure>` : '';
  const upload = o.kind === 'donation' ? '/v1/funds/donations/image?receipt=' : '/v1/hundi/openings/image?opening=';
  const capture = o.canAttach && !o.locked && o.enabled ? `<div class="image-capture" data-image-capture data-upload-url="${e(upload + encodeURIComponent(o.id))}">` +
    `<div class="image-actions"><button type="button" data-image-camera>Take photo</button>` +
    `<label class="btn btn-secondary file-pick">Choose from gallery or files<input type="file" accept="image/jpeg,image/png,image/*" data-image-file></label>` +
    `<input type="file" accept="image/*" capture="environment" data-image-camera-fallback hidden></div>` +
    `<div class="image-live" data-image-live hidden><video data-image-video playsinline muted aria-label="Live camera preview"></video>` +
    `<div class="image-actions"><button type="button" data-image-shoot>Capture</button><button type="button" class="btn-secondary" data-image-cancel>Cancel</button></div></div>` +
    `<div class="image-preview" data-image-preview hidden><img data-image-preview-img alt="Preview of the photo to attach"><p data-image-preview-info></p>` +
    `<div class="image-actions"><button type="button" data-image-attach>${o.image ? 'Replace attached photo' : 'Attach photo'}</button><button type="button" class="btn-secondary" data-image-retake>Retake or choose another</button></div></div>` +
    `<p class="note">JPEG or PNG, up to 5 MB. Location and camera details are removed; only a resized copy is kept, privately.</p>` +
    `<p role="alert" data-image-error></p><p aria-live="polite" data-image-progress></p></div>` : '';
  return `<section class="receipt-image" data-fund-image="${o.kind}" data-image-state="${o.locked ? 'locked' : o.image ? 'attached' : 'missing'}"><h3>${e(what)}</h3>${status}${figure}${capture}</section>`;
}

// ---------------- Corrections ----------------
const correctionLabel: Record<Correction['kind'], string> = { donation_void: 'Cancel receipt', donation_reissue: 'Correct receipt', hundi_adjustment: 'Correct count', payment_return: 'Payment returned or reversed' };
const correctionChip = (c: Correction) => c.status === 'pending' ? chip('Waiting for a decision', 'warn') : c.status === 'approved' ? chip('Approved', 'ok') : chip('Rejected', 'neutral');
const returnWords: Record<string, string> = { returned_cheque: 'Returned cheque', payment_reversal: 'Payment reversal', chargeback: 'Card chargeback' };
const fieldWords: Record<string, string> = { returnedAmount: 'amount that came back', amount: 'amount', mode: 'payment', fund: 'fund', paymentReference: 'payment number', donorDetails: 'donor’s details', count: 'notes and coins', donorKind: 'name on the receipt', status: 'cancelled' };
function decideForms(c: Correction) {
  return `<div class="decide-act">` + form('/v1/funds/corrections/decide', 'correction-approve', hidden('correction', c.id) + hidden('decision', 'approve') + '<label>Your reason <input name="reason" minlength="5" maxlength="300" required placeholder="For example: checked with the donor’s slip"></label>', 'Approve the correction') +
    `<details class="decide-back"><summary>Reject it instead</summary>${form('/v1/funds/corrections/decide', 'correction-reject', hidden('correction', c.id) + hidden('decision', 'reject') + '<label>Why not <input name="reason" minlength="5" maxlength="300" required placeholder="Tell the person who asked what is wrong"></label>', 'Reject it', true)}</details></div>`;
}
export function correctionItem(c: Correction & { canDecide?: boolean }, personId: string, people: People = {}) {
  const change = c.payment ? `${e(returnWords[c.payment.type])}: ${money(c.payment.amountMinor)} on ${e(c.payment.effectiveOn)}, bank or provider reference ${e(c.payment.reference)}, evidence ${e(c.payment.evidenceRef)}${c.payment.replacement ? ', replaced by receipt ' + e(c.payment.replacement.number) : ''}`
    : c.donation ? `${e(c.donation.fund.name)}, ${money(c.donation.amountMinor)}, ${e(modeLabel[c.donation.mode])}, donor ${e(c.donation.donorDisplay)}`
    : c.hundi ? `${money(c.hundi.totalMinor)} (${c.hundi.deltaMinor > 0 ? '+' : ''}${money(c.hundi.deltaMinor)})${c.hundi.evidenceRefs.length ? ', evidence ' + c.hundi.evidenceRefs.map(e).join(', ') : ''}` : '';
  const row = (k: string, v: string) => v ? `<dt>${k}</dt><dd>${v}</dd>` : '';
  const detail = `<h3>${e(correctionLabel[c.kind])} ${e(plainNumber(c.targetNumber))}</h3><p class="work-state">${correctionChip(c)}</p><dl>${row('Number', e(c.targetNumber))}${row('What changes', e(c.changedFields.map(f => fieldWords[f] ?? words(f)).join(', ')))}${row(c.kind === 'donation_void' ? 'Receipt' : 'Change to', change)}${row('Reason given', e(c.reason))}${row('Asked by', `${e(nameOf(people, c.requestedBy))}, ${e(ist(c.requestedAt))}`)}` +
    (c.status !== 'pending' ? row('Decided by', `${e(nameOf(people, c.decidedBy ?? ''))}: ${e(c.decisionReason ?? '')}`) + (c.result && c.kind !== 'hundi_adjustment' ? row('New receipt', e(c.result.number)) : '') : '') + '</dl>';
  const own = c.status === 'pending' && c.requestedBy === personId ? '<p data-own-correction>You asked for this, so someone else decides it.</p>' + peopleCards(people, deciders(people), 'Waiting for', [personId], 2) : '';
  const act = own + (c.status === 'pending' && c.canDecide ? decideForms(c) : '');
  return `<li class="work-item work" data-work id="correction-${e(c.id)}" data-correction="${e(c.id)}" data-correction-kind="${c.kind}" data-correction-status="${c.status}">${act ? workCols(detail, act) : detail}</li>`;
}
export function correctionsPage(view: Awaited<ReturnType<FundCorrections['list']>>, templeName: string, people: People = {}) {
  const pending = view.corrections.filter(c => c.status === 'pending'), done = view.corrections.filter(c => c.status !== 'pending').slice(0, 30);
  const mine = pending.filter(c => c.canDecide && c.requestedBy !== view.personId);
  const queue = workQueue(things(mine.length, 'correction needs', 'corrections need'), mine.map(c => ({ title: `${correctionLabel[c.kind]} ${plainNumber(c.targetNumber)}`, note: 'Asked by ' + nameOf(people, c.requestedBy), href: '#correction-' + c.id, drawer: false })));
  const card = jobCard({ kicker: 'Corrections', eyebrow: mine.length ? 'Needs your decision' : pending.length ? 'Waiting on the approver' : 'Nothing waiting',
    title: mine.length ? `${mine.length} correction${mine.length === 1 ? '' : 's'} to decide` : pending.length ? `${pending.length} correction${pending.length === 1 ? ' is' : 's are'} waiting` : 'No correction is waiting',
    lead: mine.length ? 'Check each one against the receipt or count, then approve or reject it with a reason.' : 'A wrong receipt or count is never edited. Open the receipt or count, ask for a correction with a reason, and the finance approver decides.',
    people: mine.length ? '' : peopleCards(people, deciders(people), 'Who decides corrections', [view.personId], 2),
    help: needHelp(people, ['finance-approver', 'executive-officer'], 'if a correction has waited more than a working day.') });
  return drawer({ id: 'page-title', title: 'Corrections', subtitle: templeName + ' · cancelled receipts, reissues and count changes', close: '/temple', back: '/temple', backLabel: 'Overview',
    body: queue + (mine.length ? '' : card) + `<div class="fund-list"><h3>Waiting for a decision</h3>${pending.length ? `<ul class="links" data-corrections-pending>${pending.map(c => correctionItem(c, view.personId, people)).join('')}</ul>` : '<p class="empty">None.</p>'}</div>` +
      moreDetails(`<p class="note">Issued receipts and finished counts are never edited. The original stays on record with its replacement or change, and the journal records the reversal.</p><h4>Decided</h4>` +
        (done.length ? `<ul class="links" data-corrections-decided>${done.map(c => correctionItem(c, view.personId, people)).join('')}</ul>` : '<p class="empty">None.</p>'), 'More details: decided corrections') });
}
// The "Modify" part of the donation receipt drawer: request a void, or a corrected receipt (void and reissue).

// Money that came back after a receipt was issued: the realised amount, the history, the replacement link and the request form.
function returnSection(r: DonationReceipt, corrections: Correction[], canRequest: boolean, personId: string, people: People) {
  const returned = r.returnedMinor ?? 0, left = r.amountMinor - returned;
  const returns = corrections.filter(c => c.payment);
  const pending = returns.find(c => c.status === 'pending') ?? corrections.find(c => c.status === 'pending');
  const summary = returned ? `<dl data-realised><dt>Received</dt><dd>${money(r.amountMinor)}</dd><dt>Came back</dt><dd data-returned-minor="${returned}">${money(returned)}</dd><dt>Realised</dt><dd data-realised-minor="${left}"><strong>${money(left)}</strong></dd></dl>`
    + `<ul data-return-history>${(r.returns ?? []).map(x => `<li>${e(returnWords[x.type])} of ${money(x.amountMinor)} on ${e(x.effectiveOn)}, reference ${e(x.reference)}${x.afterBanking ? ', after it was banked' : ''}. Approved by ${e(nameOf(people, x.approvedBy))}.</li>`).join('')}</ul>` : '';
  const afterReturn = r.afterReturn ? `<p data-after-return>This receipt is for a new payment after ${e(r.afterReturn.originalNumber)} came back.</p>` : '';
  const open = returns.filter(c => c.status === 'approved' && !c.payment!.replacement);
  const link = canRequest && open.length ? open.map(c => form('/v1/funds/returns/link', 'return-link', hidden('correction', c.id) + `<h3>The donor paid again</h3><label>Number of the new receipt <input name="number" required maxlength="80" autocomplete="off" placeholder="The full receipt number"></label>`, 'Link the new receipt')).join('') : '';
  const modes: Record<string, [string, string][]> = { cheque: [['returned_cheque', 'Cheque returned by the bank']], demand_draft: [['returned_cheque', 'Draft returned by the bank']], card: [['chargeback', 'Card payment charged back']],
    upi: [['payment_reversal', 'Payment reversed']], bank_transfer: [['payment_reversal', 'Payment reversed']] };
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const reasonBlocked = r.status === 'voided' || r.certificateId || left <= 0 || r.mode === 'cash' || !modes[r.mode] || pending;
  const formHtml = canRequest && !reasonBlocked ? `<details data-return-form><summary>Did the money come back?</summary>` + form('/v1/funds/returns', 'return-request', hidden('receipt', r.id)
    + select('type', 'What happened', modes[r.mode]) + `<label>Amount that came back (₹) <input name="amount" inputmode="decimal" required value="${(left / 100).toFixed(2)}"></label>`
    + `<label>Date the bank or provider returned it <input type="date" name="effectiveOn" required value="${today}" min="${e(r.businessDay)}"></label>`
    + `<label>Bank or provider reference <input name="reference" required maxlength="64" autocomplete="off" spellcheck="false"></label>`
    + `<label>Evidence (photo or scan number) <input name="evidenceRef" required maxlength="64" autocomplete="off" spellcheck="false"></label>`
    + `<label>What happened? <input name="reason" minlength="10" maxlength="300" required placeholder="At least 10 letters"></label>`, 'Ask the Executive Officer to record it')
    + `<p class="note">The receipt and its bank deposit stay on record. The Executive Officer decides, and the books show the money that came back as a separate entry.</p></details>` : '';
  return afterReturn + summary + link + formHtml;
}
export function donationCorrectionSection(r: DonationReceipt, policy: FundPolicy, corrections: Correction[], canRequest: boolean, personId: string, donor?: DonorDetail | null, people: People = {}) {
  const pending = corrections.find(c => c.status === 'pending');
  const history = corrections.length ? `<ul data-receipt-corrections>${corrections.map(c => correctionItem(c, personId, people)).join('')}</ul>` : '';
  const lineage = (r.replaces ? `<p data-replaces>Replaces voided receipt <strong>${e(r.replaces.number)}</strong>.</p>` : '') + (r.replacedBy ? `<p data-replaced-by>Voided and replaced by <strong>${e(r.replacedBy.number)}</strong>.</p>` : '')
    + (r.status === 'voided' && r.voided ? `<p data-voided>Voided ${e(ist(r.voided.at))} after approval: ${e(r.voided.reason)}</p>` : '');
  const blocked = r.status === 'voided' ? 'This receipt is cancelled.' : r.returnedMinor ? 'Part of this payment came back, so the receipt cannot be cancelled or reissued. Its history is below.' : r.certificateId ? 'A certificate was given for this receipt. It must be taken back before a correction.'
    : r.remittanceId && !r.reconciledAt ? 'Its bank deposit is being checked. Corrections wait for that decision.' : pending ? 'A correction is already waiting for a decision.' : '';
  const remitted = !!r.remittanceId;
  const reissue = form('/v1/funds/corrections', 'correction-reissue', hidden('receipt', r.id) + hidden('action', 'reissue') + '<h3>The details are wrong</h3>' +
      (remitted ? hidden('amount', (r.amountMinor / 100).toFixed(2)) + hidden('mode', r.mode) + `<p>The amount, ${money(r.amountMinor)}, and the payment, ${e(modeLabel[r.mode])}, cannot change: the money is already in a bank deposit.</p>`
        : `<label>Amount (₹) <input name="amount" inputmode="decimal" required value="${(r.amountMinor / 100).toFixed(2)}"></label>` + select('mode', 'Paid by', policy.donation.modes.map(m => [m, modeLabel[m]]), r.mode)) +
      `<label>Payment number (optional) <input name="reference" maxlength="64" value="${e(r.paymentReference ?? '')}" autocomplete="off" spellcheck="false"></label>` +
      select('fund', 'Fund', policy.funds.map(f => [f.id, f.name]), r.fund.id) +
      `<fieldset class="yes-no"><legend>Name on the receipt</legend><label><input type="radio" name="donorKind" value="named"${r.donorKind === 'named' ? ' checked' : ''}> Give a name</label><label><input type="radio" name="donorKind" value="anonymous"${r.donorKind === 'anonymous' ? ' checked' : ''}> Anonymous</label></fieldset>` +
      `<label>Donor’s name <input name="donor.name" maxlength="120" autocomplete="off" value="${e(donor?.name ?? '')}"></label><div class="work-pair"><label>Mobile (optional) <input name="donor.phone" maxlength="16" autocomplete="off" value="${e(donor?.phone ?? '')}"></label>` +
      `<label>Address (optional) <input name="donor.address" maxlength="200" autocomplete="off" value="${e(donor?.address ?? '')}"></label></div>` +
      (r.donorKind === 'named' && !donor ? '<p class="note">Show the donor’s details on this receipt first and they are filled in here. Otherwise type them again.</p>' : '') +
      `<label>What was wrong? <input name="reason" minlength="10" maxlength="300" required placeholder="At least 10 letters"></label>`, 'Ask for a corrected receipt');
  const cancel = !remitted ? form('/v1/funds/corrections', 'correction-void', hidden('receipt', r.id) + hidden('action', 'void') + `<h3>It should not exist</h3><label>Why cancel it? <input name="reason" minlength="10" maxlength="300" required placeholder="For example: entered twice by mistake"></label>`, 'Ask to cancel this receipt', true) : '';
  const rules = `<p class="note">The first receipt stays on record and its number is never used again. Someone else decides your request. ${remitted ? 'The corrected receipt stays in the same bank deposit.' : 'Once a receipt is banked, its amount and payment cannot change and it cannot be cancelled. Other details can still be corrected.'}</p>`;
  const forms = canRequest && !blocked ? `<details data-correction-forms open><summary>What went wrong?</summary>${workCols(reissue, cancel + rules)}</details>` : blocked && canRequest ? `<p data-correction-blocked>${e(blocked)}</p>` : '';
  return lineage + history + returnSection(r, corrections, canRequest, personId, people) + forms;
}
export function adjustmentSection(o: HundiOpening, corrections: Correction[], canRequest: boolean, personId: string, people: People = {}) {
  const adj = o.adjustments?.length ? `<h3>Approved corrections</h3><ul data-adjustments>${o.adjustments.map(a => `<li>${e(ist(a.at))}: total ${money(a.totalMinor)} (${a.deltaMinor > 0 ? '+' : ''}${money(a.deltaMinor)}). Asked by ${e(nameOf(people, a.requestedBy))}, approved by ${e(nameOf(people, a.approvedBy))}. ${e(a.reason)}</li>`).join('')}</ul>` +
    `<p data-effective-total="${effectiveTotal(o)}">Correct total: <strong>${money(effectiveTotal(o))}</strong>. The witnessed count of ${money(o.count?.totalMinor ?? 0)} stays on record.</p>` : '';
  const history = corrections.length ? `<ul data-opening-corrections>${corrections.map(c => correctionItem(c, personId, people)).join('')}</ul>` : '';
  const allowed = o.status === 'finalized' && (!o.remittance || o.remittance.status === 'variance_review') && !corrections.some(c => c.status === 'pending');
  const now = o.adjustments?.length ? o.adjustments[o.adjustments.length - 1].lines : o.count?.lines ?? {};
  const formHtml = canRequest && allowed ? `<details data-adjustment-form open><summary>Enter the correct count</summary>` +
    form('/v1/hundi/adjustments', 'hundi-adjustment', hidden('opening', o.id) +
      `<div class="work-a"><div class="work-pieces" data-adjust-denominations>${denominations.map(d => `<label>${e(d.label.replace(/ note$/, ''))} <input name="lines.${d.key}" inputmode="numeric" pattern="\\d{0,7}" size="7" data-paise="${d.paise}" value="${now[d.key] ?? ''}" aria-label="${e(d.label)} pieces"></label>`).join('')}</div></div>` +
      `<div class="work-b"><dl><dt>First count</dt><dd>${money(effectiveTotal(o))}</dd><dt>Correct count</dt><dd><strong data-adjust-total="${effectiveTotal(o)}">${money(effectiveTotal(o))}</strong></dd></dl>` +
      `<label>Photo or slip numbers (optional, separated by commas) <input data-rows="evidenceRefs" name="evidenceRefs" maxlength="400" spellcheck="false"></label><label>Why is it different? <input name="reason" minlength="10" maxlength="300" required placeholder="At least 10 letters"></label></div>`, 'Ask for the correction') +
    '<p class="note">The first count stays on record. Someone else decides. You cannot change a count after its bank deposit has matched.</p></details>' : '';
  return adj + history + formHtml;
}
export function boxEditDrawer(box: HundiBox, policy: FundPolicy, people: People = {}) {
  const history = box.history?.length ? fold('History of this box', `<ul data-box-history>${box.history.map(h => `<li>${e(ist(h.at))}, ${e(nameOf(people, h.by))}: ${e(h.from.location)} → ${e(h.to.location)}; ${e(h.from.fund)} → ${e(h.to.fund)}; ${h.to.status === 'retired' ? 'retired' : 'in use'}. “${e(h.reason)}”</li>`).join('')}</ul>`).replace('<details ', '<details open ') : '';
  const body = box.openOpeningId ? '<p>This box is being counted. You can change it after the count is closed.</p>' : box.status === 'retired' ? '<p>This box is no longer used.</p>'
    : form('/v1/hundi/boxes/update', 'box-update', hidden('box', box.id) + `<div class="work-a"><label>Where is it? <input name="location" required maxlength="120" value="${e(box.location)}"></label>` +
      select('fund', 'Money goes to', policy.funds.map(f => [f.id, f.name]), box.fund.id) + '</div><div class="work-b">' +
      `<fieldset class="yes-no"><legend>Is it still used?</legend><label><input type="radio" name="status" value="active" checked> In use</label><label><input type="radio" name="status" value="retired"> Retire it</label></fieldset>` +
      `<label>Why are you changing it? <input name="reason" minlength="10" maxlength="300" required placeholder="At least 10 letters"></label><p class="work-note">Earlier counts keep the fund they were counted for.</p></div>`, 'Save the change');
  return drawer({ id: 'box-edit-title', title: 'Change box ' + box.code, subtitle: 'Seal on record ' + box.seal.number, close: '/temple/hundi', body: work(body + history) });
}

// ---------------- Hundi acknowledgement (A4) ----------------
export function acknowledgementPage(o: HundiOpening, templeName: string, registryCode: string, valuables: Valuable[], printedBy: string, printedAt: string, withImage: boolean, download: boolean) {
  const lines = Object.entries(o.count?.lines ?? {}).map(([k, n]) => { const d = denominations.find(x => x.key === k)!; return `<tr><td>${e(d.label)}</td><td>${n}</td><td>${rupees(n * d.paise)}</td></tr>`; }).join('');
  const r = o.remittance;
  const remittance = r ? `<dt>Deposit reference</dt><dd>${e(r.reference)} · ${e(r.depositedOn)}</dd><dt>Deposited</dt><dd>${rupees(r.amountMinor)}</dd><dt>Variance</dt><dd>${rupees(r.varianceMinor)} · ${e(words(r.status))}</dd>`
    : '<dt>Deposit</dt><dd>Not yet remitted</dd>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hundi acknowledgement ${e(o.acknowledgementNumber ?? o.number)} · mytemple</title>` +
    `<link rel="stylesheet" href="/staff/receipt-a4.css"></head><body data-hundi-acknowledgement="${e(o.acknowledgementNumber ?? '')}">` +
    (download ? '' : `<div class="toolbar"><p>Hundi count and remittance acknowledgement for a regular A4 printer, or Save as PDF.</p><button type="button" data-a4-print>Print acknowledgement (A4)</button><a href="${e(acknowledgementUrl(o.id))}?download=1" data-ack-download>Download (HTML)</a><a href="/temple/hundi">Back to hundi</a></div>`) +
    `<main class="sheet">${stateHeader}<header><div><p class="temple">${e(templeName)}</p><p class="code">Registry code ${e(registryCode)}</p></div><div class="title"><h1>Hundi count acknowledgement</h1><p class="number">${e(o.acknowledgementNumber ?? '')}</p></div></header>` +
    `<section><dl><dt>Opening</dt><dd>${e(o.number)} · box ${e(o.boxCode)} · ${e(o.fund.name)}</dd><dt>Opened</dt><dd>${e(ist(o.openedAt))} by ${e(o.preparedBy)}</dd>` +
    `<dt>Seal</dt><dd>expected ${e(o.expectedSeal)} · found ${e(o.sealFound)} (${o.sealIntact ? 'intact' : 'broken'}) · new seal ${e(o.newSeal ?? '')}</dd>` +
    `<dt>Counted</dt><dd>${rupees(o.count?.totalMinor ?? 0)} by ${e(o.count?.countedBy ?? '')} ${e(ist(o.count?.countedAt))}</dd>` +
    (o.adjustments?.length ? `<dt>Adjusted total</dt><dd class="total">${rupees(effectiveTotal(o))} (${o.adjustments.length} approved adjustment${o.adjustments.length > 1 ? 's' : ''})</dd>` : `<dt>Total</dt><dd class="total">${rupees(effectiveTotal(o))}</dd>`) +
    `<dt>Witnesses</dt><dd>${o.witnesses.map(w => `${e(w.personId)} (${e(words(w.role))}, ${w.stepUp === 'verified' ? 'face verified' : 'development sign-in'})`).join('; ') || 'None'}</dd>` +
    `<dt>Finalized</dt><dd>${e(ist(o.finalizedAt))} by ${e(o.finalizedBy ?? '')}</dd>${remittance}</dl></section>` +
    `<section><table><thead><tr><th>Denomination</th><th>Pieces</th><th>Value</th></tr></thead><tbody>${lines || '<tr><td colspan="3">Empty box</td></tr>'}</tbody></table></section>` +
    (valuables.length ? `<section><h2>Non-cash finds</h2><table><thead><tr><th>Register no.</th><th>Item</th><th>Qty</th><th>Status</th></tr></thead><tbody>${valuables.map(v => `<tr><td>${e(v.registerNumber ?? '')}</td><td>${e(words(v.category))} · ${e(v.description)}</td><td>${v.quantity}</td><td>${e(words(v.status))}</td></tr>`).join('')}</tbody></table></section>` : '') +
    (withImage && o.image ? `<figure class="photo"><img src="${e(openingImageUrl(o.id, o.image.version))}" alt="Count photo for ${e(o.number)}"><figcaption>Count photo, version ${o.image.version}</figcaption></figure>` : '') +
    `<p class="note">Anonymous hundi offerings: no donor receipt is issued for this money. Exceptions: ${o.exceptions.map(x => `${e(words(x.kind))} (${e(x.status)})`).join(', ') || 'none'}.</p>` +
    `${a4Foot(false)}<footer><p>Acknowledgement ${e(o.acknowledgementNumber ?? '')} · printed ${e(ist(printedAt))} by ${e(printedBy)} · mytemple fund collection · synthetic local build</p></footer></main>` +
    (download ? '' : `<script src="/staff/receipt-a4.js"></script>`) + `</body></html>`;
}

// ---------------- Sample certificates ----------------
const certChip = (c: TaxCertificate) => c.status === 'issued' ? chip('Issued (sample)', 'ok') : c.status === 'requested' ? chip('Awaiting decision', 'warn') : chip(c.status === 'revoked' ? 'Revoked' : 'Declined', 'neutral');
export function certificatesPage(view: Awaited<ReturnType<FundCertificates['list']>>, templeName: string, people: People = {}) {
  const t = view.policy.taxCertificate;
  const decide = view.certificates.filter(c => c.status === 'requested' && c.canDecide);
  const waiting = decide.filter(c => c.requestedBy !== view.personId);
  const queue = workQueue(things(waiting.length, 'certificate needs', 'certificates need'), waiting.map(c => ({ title: 'Certificate', note: 'Receipt ' + plainNumber(c.receiptNumber), href: '#certificate-' + c.id, drawer: false })));
  const cards = decide.map(c => `<li class="work-item work" data-work id="certificate-${e(c.id)}">${workCols(`<h3>Give a certificate for receipt ${e(plainNumber(c.receiptNumber))}?</h3><dl><dt>Receipt</dt><dd>${e(c.receiptNumber)}</dd><dt>Amount</dt><dd>${money(c.amountMinor)}</dd><dt>Year</dt><dd>${e(c.financialYear)}</dd><dt>Asked by</dt><dd>${e(nameOf(people, c.requestedBy))}</dd></dl>`,
    (c.requestedBy === view.personId ? '<p>You asked for it, so someone else decides.</p>' : '') + '<div class="decide-act">' + form('/v1/funds/certificates/decide', 'certificate-issue', hidden('certificate', c.id) + hidden('decision', 'issue') + '<label>Your reason <input name="reason" minlength="5" maxlength="300" required placeholder="For example: receipt and donor checked"></label>', 'Give the certificate') +
      `<details class="decide-back"><summary>Decline it instead</summary>${form('/v1/funds/certificates/decide', 'certificate-decline', hidden('certificate', c.id) + hidden('decision', 'decline') + '<label>Why not? <input name="reason" minlength="5" maxlength="300" required></label>', 'Decline', true)}</details></div>`)}</li>`).join('');
  const rows = view.certificates.map(c => [e(c.number ?? 'Not numbered'), e(c.receiptNumber), money(c.amountMinor), e(c.financialYear), certChip(c) + `<span data-certificate-status="${c.status}" hidden></span>`,
    (c.status === 'requested' && !c.canDecide && c.requestedBy === view.personId ? '<span>You asked for it. Someone else decides.</span>' : '')
    + (c.status === 'issued' ? `<a href="${e(certificatePrintUrl(c.id))}" data-certificate-print>Print sample</a>` + (c.canDecide ? `<details class="decide-back"><summary>Take it back</summary>` + form('/v1/funds/certificates/revoke', 'certificate-revoke', hidden('certificate', c.id) + '<label>Why take it back? <input name="reason" minlength="10" maxlength="300" required></label>', 'Take it back', true) + '</details>' : '') : '')]);
  return drawer({ id: 'page-title', title: 'Donor certificates', subtitle: templeName, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: queue + (cards ? `<ul class="links" data-fund-work>${cards}</ul>` : jobCard({ kicker: 'Donation certificates (sample)',
        title: 'Certificates for donors', lead: 'Open a named donation receipt that is already banked and ask there. The people here give or decline it.',
        people: peopleCards(people, deciders(people), 'Who gives them', [view.personId], 2), help: needHelp(people, ['accountant', 'finance-approver'], 'if a donor is waiting for a certificate.') })) +
      section('All certificates', table({ caption: 'Certificates', head: ['Certificate', 'Receipt', 'Amount', 'Financial year', 'Status', ''], rows, numeric: [2], empty: 'No certificates yet.', attrs: 'data-certificates' })) +
      `<p class="notice" data-certificate-sample>Sample certificates only, until the department confirms the format (FC-6). They are not tax-exemption certificates and claim no tax eligibility. Scheme: ${e(t.scheme)}; registration ${e(t.registrationReference)}. One active certificate for each receipt.</p>` });
}
export function certificateSection(r: DonationReceipt, certs: TaxCertificate[], blocker: string | null, canRequest: boolean) {
  const list = certs.length ? `<ul data-receipt-certificates>${certs.map(c => `<li>${e(c.number ?? 'pending')} · ${certChip(c)} · FY ${e(c.financialYear)}${c.status === 'issued' ? ` · <a href="${e(certificatePrintUrl(c.id))}">print sample</a>` : ''}</li>`).join('')}</ul>` : '';
  const request = canRequest && !blocker ? form('/v1/funds/certificates', 'certificate-request', hidden('receipt', r.id), 'Ask for a certificate (sample)', true)
    : canRequest && blocker && blocker !== 'certificate_already_active' ? `<p class="note" data-certificate-blocked="${e(blocker)}">No certificate: ${e(words(blocker))}.</p>` : '';
  return list + request;
}
export function certificatePrintPage(v: Awaited<ReturnType<FundCertificates['printable']>>) {
  const { cert, receipt: r, donor, policy } = v;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sample donation certificate ${e(cert.number ?? '')} · mytemple</title>` +
    `<link rel="stylesheet" href="/staff/receipt-a4.css"></head><body data-certificate-print="${e(cert.number ?? '')}">` +
    `<div class="toolbar"><p>Sample certificate for review only. Print on A4 or Save as PDF.</p><button type="button" data-a4-print>Print sample (A4)</button><a href="${e(certificatesUrl)}">Back to certificates</a></div>` +
    `<main class="sheet">${stateHeader}<p class="sample" data-sample-banner>SAMPLE · LOCAL OUTPUT PENDING DEPARTMENTAL CONFIRMATION · NOT A TAX-EXEMPTION CERTIFICATE · NO TAX ELIGIBILITY IS CLAIMED</p>` +
    `<header><div><p class="temple">${e(r.templeName)}</p><p class="code">Registry code ${e(r.registryCode)} · registration ${e(policy.taxCertificate.registrationReference)}</p></div><div class="title"><h1>Donation certificate</h1><p class="number">${e(cert.number ?? '')}</p></div></header>` +
    `<section><dl><dt>Donor</dt><dd>${donor ? e(donor.name) : e(r.donorDisplay)}</dd>${donor?.address ? `<dt>Address</dt><dd>${e(donor.address)}</dd>` : ''}<dt>Donor identifier</dt><dd>Not collected (pending FC-6)</dd>` +
    `<dt>Receipt</dt><dd>${e(r.number)} · ${e(ist(r.issuedAt))}</dd><dt>Fund</dt><dd>${e(r.fund.name)}</dd><dt>Amount</dt><dd class="total">${rupees(r.amountMinor)}</dd><dt>Mode</dt><dd>${e(modeLabel[r.mode])}</dd>` +
    `<dt>Financial year</dt><dd>${e(cert.financialYear)}</dd><dt>Scheme</dt><dd>${e(policy.taxCertificate.scheme)}</dd><dt>Issued</dt><dd>${e(ist(cert.issuedAt))} by ${e(cert.issuedBy ?? '')} (requested by ${e(cert.requestedBy)})</dd></dl></section>` +
    `<p class="note">The format, wording, registration reference, eligible funds and modes and the cash limit are inputs awaiting departmental confirmation (policy ${e(cert.policy.version)}).</p>` +
    `${a4Foot(false)}<footer><p>Printed ${e(ist(v.printedAt))} by ${e(v.printedBy)} · mytemple fund collection · synthetic local build</p></footer></main><script src="/staff/receipt-a4.js"></script></body></html>`;
}

// ---------------- Valuables register ----------------
const valuableWords: Record<string, string> = { awaiting_custody: 'Waiting for a custodian', in_custody: 'In custody', transfer_pending: 'Being moved', disposal_pending: 'Leaving: waiting for a decision', disposed: 'Left the temple' };
const valuableChip = (s: Valuable['status']) => chip(valuableWords[s] ?? words(s), s === 'in_custody' ? 'ok' : s === 'disposed' ? 'neutral' : 'warn');
const methodWords: Record<string, string> = { deposited_to_treasury: 'Goes to the treasury', transferred_to_department: 'Goes to the department', returned_to_owner: 'Returned to the owner', auctioned_with_sanction: 'Auction, with sanction' };
const grams = (mg?: number) => mg !== undefined ? (mg / 1000).toFixed(3).replace(/\.?0+$/, '') + ' g' : '';
export function valuablesPage(view: Awaited<ReturnType<FundValuables['register']>>, templeName: string, people: People = {}, viewer: { login?: string; custody?: boolean; value?: boolean; decide?: boolean } = {}) {
  const rows = view.items.map(v => [`<a data-opens-drawer href="${e(valuableUrl(v.id))}" data-valuable-register="${e(v.registerNumber ?? v.id)}">${e(v.registerNumber?.split('/').slice(-2).join('/') ?? '(no number)')}</a>`,
    e(v.description) + `<small>${e(words(v.category))}, ${v.quantity}${v.weightMilligrams !== undefined ? ', ' + grams(v.weightMilligrams) : ''}</small>`, e(v.openingNumber.split('/').slice(-2).join('/')),
    `<span data-valuable-status="${v.status}">${valuableChip(v.status)}</span>${v.verificationDue ? ' ' + chip('Check is due', 'warn') : ''}`, v.custodian ? e(nameOf(people, v.custodian)) + (v.location ? `<small>${e(v.location)}</small>` : '') : 'Nobody yet', v.valuation ? money(v.valuation.valueMinor) : 'Not valued']);
  const mine: QueueItem[] = view.items.flatMap(v => {
    const at = (title: string, note: string) => [{ title, note, href: valuableUrl(v.id) }], what = v.description;
    return v.status === 'awaiting_custody' && viewer.custody ? at('Take: ' + what, 'From count ' + plainNumber(v.openingNumber)) : v.status === 'transfer_pending' && viewer.custody && viewer.login === v.pendingTransfer?.to ? at('Receive: ' + what, 'From ' + nameOf(people, v.custodian))
      : v.status === 'disposal_pending' && viewer.decide ? at('Decide: ' + what, 'It may leave the temple') : v.status === 'in_custody' && !v.valuation && viewer.value ? at('Value: ' + what, grams(v.weightMilligrams) || 'No value yet') : v.verificationDue && viewer.custody ? at('Check: ' + what, 'Check is due') : []; });
  return drawer({ id: 'page-title', title: 'Valuables', subtitle: templeName + ' · gold, silver and other finds from the hundi', close: '/temple', back: '/temple/hundi', backLabel: 'Hundi',
    body: (viewer.custody || viewer.value || viewer.decide ? workQueue(things(mine.length), mine) : '') +
      section('All valuables', table({ caption: 'Valuables register', head: ['Number', 'Item', 'Found in', 'Now', 'Kept by', 'Value'], rows, numeric: [5], empty: 'No valuables recorded.', attrs: 'data-valuables-register' })) +
      jobCard({ kicker: 'Valuables register', title: 'Who keeps and values them', lead: `${view.items.filter(v => v.status === 'awaiting_custody').length} waiting for a custodian. ${view.items.filter(v => v.verificationDue).length} due for a check.`,
        act: peopleCards(people, [...custodians(people), 'asset-valuer'], '', [], 3), help: needHelp(people, ['asset-custodian', 'executive-officer'], 'if an item is missing or its seal or bag is damaged.') }) +
      `<p class="note">Every item gets a register number when its count is closed. Each move, value and check is kept in its history; nothing is edited or removed. Each item is checked every ${view.policy.valuables.verificationIntervalDays} days (FC-8).</p>` });
}
export function valuableDrawer(view: Awaited<ReturnType<FundValuables['item']>>, people: People = {}) {
  const v = view.valuable, c = view.can, p = view.policy, who = (login?: string) => e(nameOf(people, login));
  const history = (v.history ?? []).map(h => `<li data-history-action="${h.action}">${e(ist(h.at))}: <strong>${e(words(h.action))}</strong>, ${who(h.by)}${Object.keys(h.detail).length ? '. ' + Object.entries(h.detail).map(([k, x]) => `${e(words(k.replace(/Minor$/, '').replace(/([A-Z])/g, ' $1').toLowerCase()))}: ${k === 'valueMinor' ? money(Number(x)) : e(String(k === 'method' ? methodWords[String(x)] ?? x : k === 'to' || k === 'from' ? nameOf(people, String(x)) : x))}`).join(', ') : ''}</li>`).join('');
  const step = (title: string, lead: string, body: string) => body ? `<section class="work-step"><h3>${title}</h3>${lead ? `<p>${lead}</p>` : ''}${body}</section>` : '';
  const main = step('Take it', 'The person who counted the box cannot take the item.', c.receive ? form('/v1/hundi/valuables/custody', 'valuable-custody', hidden('valuable', v.id) + '<label>Page or number in the valuables register <input name="registerRef" required maxlength="64"></label><label>Where will you keep it? <input name="location" maxlength="120" value="Temple strongroom"></label>', 'I have taken it') : '') +
    step('Receive it', '', c.accept ? form('/v1/hundi/valuables/transfer/accept', 'valuable-accept', hidden('valuable', v.id) + hidden('decision', 'accept'), 'I have received it') + form('/v1/hundi/valuables/transfer/accept', 'valuable-decline', hidden('valuable', v.id) + hidden('decision', 'decline'), 'I did not receive it', true) : '') +
    step('May it leave the temple?', '', c.decideDisposal ? '<div class="decide-act">' + form('/v1/hundi/valuables/disposal/decide', 'valuable-disposal-approve', hidden('valuable', v.id) + hidden('decision', 'approve') + '<label>Your reason <input name="reason" minlength="5" maxlength="300" required placeholder="For example: owner’s papers checked"></label>', 'Approve')
      + `<details class="decide-back"><summary>Reject it instead</summary>${form('/v1/hundi/valuables/disposal/decide', 'valuable-disposal-reject', hidden('valuable', v.id) + hidden('decision', 'reject') + '<label>Why not? <input name="reason" minlength="5" maxlength="300" required></label>', 'Reject', true)}</details></div>` : '');
  const open = main ? '' : ' open';
  const value = c.value && !v.valuation ? `<details class="work-fold"${open}><summary>What is it worth?</summary><div class="work-fold-body">` + form('/v1/hundi/valuables/value', 'valuable-value', hidden('valuable', v.id) + '<label class="work-amount">Value (₹) <input name="value" inputmode="decimal" required></label><label>How did you work it out? <input name="basis" minlength="5" maxlength="200" required placeholder="For example: 10 g at today’s gold rate"></label><p class="work-note">A value can be saved once. The keeper and the counter cannot value an item.</p>', 'Save the value') + '</div></details>' : '';
  const verify = c.verify ? `<details class="work-fold"${open && !value ? ' open' : ''}><summary>Check that it is there</summary><div class="work-fold-body">` + form('/v1/hundi/valuables/verify', 'valuable-verify', hidden('valuable', v.id) + `<fieldset class="yes-no"><legend>Is it there?</legend><label><input type="radio" name="outcome" value="present" checked> Yes, it matches the register</label><label><input type="radio" name="outcome" value="missing"> Missing or different</label></fieldset><label>What did you check? <input name="note" minlength="5" maxlength="300" required placeholder="At least 5 letters"></label><p class="work-note">Someone other than its keeper must check it. A missing item raises an alert.</p>`, 'Save the check') + '</div></details>' : '';
  const choices = custodianChoices(people, [v.custodian, v.recordedBy]);
  const others = [
    c.transfer ? `<details class="work-fold"><summary>Give it to another custodian</summary><div class="work-fold-body"><p>Choose someone who keeps valuables at this temple. The person who recorded the find cannot receive it.</p>` + form('/v1/hundi/valuables/transfer', 'valuable-transfer', hidden('valuable', v.id) + (choices.length ? select('to', 'Who will keep it?', [['', 'Choose a person'], ...choices]) : '<label>Staff ID of the custodian <input name="to" required maxlength="80" spellcheck="false"></label>') + '<label>New place <input name="location" required maxlength="120"></label><label>Why? <input name="reason" minlength="10" maxlength="300" required placeholder="At least 10 letters"></label>', 'Ask them to receive it') + '</div></details>' : '',
    c.value && v.valuation ? `<p><a href="/temple/heritage/items/${encodeURIComponent(v.id)}">Value it again</a></p>` : '',
    c.requestDisposal ? `<details class="work-fold"><summary>Ask for it to leave the temple</summary><div class="work-fold-body">` + form('/v1/hundi/valuables/disposal', 'valuable-disposal', hidden('valuable', v.id) + select('method', 'What happens to it?', p.valuables.dispositionMethods.map(m => [m, methodWords[m] ?? words(m)])) + '<label>Why? <input name="reason" minlength="10" maxlength="300" required placeholder="At least 10 letters"></label>', 'Ask for a decision') + '</div></details>' : '',
  ].join('');
  const actions = main + value + verify + others;
  const facts = `<dl data-valuable-state="${v.status}"><dt>Item</dt><dd>${e(v.description)}, ${v.quantity}${v.weightMilligrams !== undefined ? ', ' + grams(v.weightMilligrams) : ''}</dd><dt>Now</dt><dd>${valuableChip(v.status)}</dd>` +
      `<dt>Found in</dt><dd>Box ${e(v.boxCode)}, count ${e(v.openingNumber)}</dd><dt>Counted by</dt><dd>${who(v.recordedBy)}, ${e(ist(v.recordedAt))}</dd><dt>Kept by</dt><dd>${v.custodian ? who(v.custodian) : 'Nobody yet'}${v.location ? ', ' + e(v.location) : ''}</dd>` +
      `<dt>Value</dt><dd>${v.valuation ? money(v.valuation.valueMinor) + ', ' + e(v.valuation.basis) + ', ' + who(v.valuation.by) : 'Not valued yet'}</dd><dt>Last checked</dt><dd>${e(ist(v.lastVerifiedAt)) || 'Not yet'}${view.verificationDue ? ' ' + chip('Check is due', 'warn') : ''}</dd>` +
      (v.pendingTransfer ? `<dt>Being moved</dt><dd>to ${who(v.pendingTransfer.to)}, ${e(v.pendingTransfer.location)}. “${e(v.pendingTransfer.reason)}”</dd>` : '') +
      (v.pendingDisposal ? `<dt>Asked for</dt><dd>${e(methodWords[v.pendingDisposal.method] ?? words(v.pendingDisposal.method))}, asked by ${who(v.pendingDisposal.requestedBy)}. “${e(v.pendingDisposal.reason)}”</dd>` : '') +
      (v.disposal ? `<dt>Left the temple</dt><dd>${e(methodWords[v.disposal.method] ?? words(v.disposal.method))}, approved by ${who(v.disposal.approvedBy)}, ${e(ist(v.disposal.at))}</dd>` : '') + `</dl>`;
  return drawer({ id: 'valuable-title', title: v.description, subtitle: `${v.registerNumber ?? ''}${v.registerNumber ? ' · ' : ''}${words(v.category)}`, close: valuablesUrl,
    body: work(workCols(facts, actions || '<p>There is nothing for you to do on this item now.</p>') + `<section class="work-history"><h3>History</h3><ol data-custody-history>${history || '<li>No history.</li>'}</ol></section>`) });
}

// ---------------- Alerts ----------------
export const alertLabel: Record<FundAlert['source']['kind'], string> = { remittance_variance: 'A donation deposit has a difference', seal_discrepancy: 'A hundi seal was wrong', witness_dispute: 'The witness does not agree with the count',
  hundi_remittance_variance: 'A hundi deposit has a difference', valuable_missing: 'A valuable is missing', receipt_sequence_gap: 'A receipt number is missing', deposit_overdue: 'Money has not been banked in time', hundi_deposit_overdue: 'A counted hundi has not been banked in time', receipt_out_of_sequence: 'A receipt number is out of order', hundi_opening_overdue: 'A hundi has not been opened when it was due' };
export function alertsSection(alerts: FundAlert[], canAcknowledge: boolean) {
  // Pre-GCP batch 10 (M05-02): the notice inbox and delivery log of these alerts.
  const notices = '<p><a href="/temple/notices/funds" data-fund-notices-link>Alert notices and delivery log</a></p>';
  if (!alerts.length) return section('Alerts', notices + '<p class="empty" data-alerts-empty>No open variance or exception alerts.</p>');
  return section('Alerts', notices + `<ul class="links" data-fund-alerts>${alerts.map(a => `<li class="work-item work" data-work data-alert="${e(a.id)}" data-alert-level="${a.level}" data-alert-status="${a.status}"><div><h3>${e(alertLabel[a.source.kind])}${a.amountMinor !== undefined ? ': ' + money(a.amountMinor) : ''}</h3><p class="work-state">` +
    `${a.level === 'ministry' ? chip('Sent to the Ministry', 'danger') : chip('With the temple', 'warn')}${a.status === 'open' ? '' : ' ' + chip(words(a.status), 'neutral')}</p><p>${e(a.source.ref)}. Raised ${e(ist(a.raisedAt))}.${a.acknowledged ? ` Seen by ${e(a.acknowledged.by)}: “${e(a.acknowledged.note)}”` : ''}</p></div>` +
    (a.status === 'open' && canAcknowledge ? form('/v1/funds/alerts/acknowledge', 'alert-acknowledge', hidden('alert', a.id) + '<label>What are you doing about it? <input name="note" minlength="5" maxlength="300" required placeholder="For example: asked the bank branch"></label>', 'I have seen this', true) : '') + '</li>').join('')}</ul>` +
    '<p class="note">An alert closes by itself when the problem is decided.</p>');
}

// ---------------- Journal ----------------
export function ledgerPage(report: Awaited<ReturnType<ReturnType<typeof makeFundBooks>['ledger']>>, templeName: string) {
  const range = `<form class="filters filters-inline" method="get" action="${ledgerUrl}"><label>From (IST) <input type="date" name="from" value="${e(report.from)}"></label><label>To (IST) <input type="date" name="to" value="${e(report.to)}"></label><button type="submit" class="btn-secondary">Show</button></form>`;
  const tb = (t: typeof report.period, caption: string, attrs: string) => table({ caption, head: ['Account', 'Name', 'Fund', 'Debit', 'Credit', 'Balance'],
    rows: t.rows.map(r => [e(r.account), e(r.name), e(r.fund ?? ''), money(r.debitMinor), money(r.creditMinor), money(r.balanceMinor)]).concat([['', '<strong>Total</strong>', '', `<strong>${money(t.debitMinor)}</strong>`, `<strong>${money(t.creditMinor)}</strong>`, '']]),
    numeric: [3, 4, 5], empty: 'No entries.', attrs });
  const entries = report.entries.slice(-200).reverse().map(x => [e(ist(x.postedAt)), `<code>${e(x.kind)}</code>`, e(x.memo) + (x.reversalOf ? ' ' + chip('Reversal', 'neutral') : '') + (x.migrated ? ' ' + chip('Migrated', 'neutral') : ''),
    x.lines.map(l => `${e(l.account)} ${l.debitMinor ? 'Dr ' + money(l.debitMinor) : 'Cr ' + money(l.creditMinor)}`).join('<br>'), money(x.totalMinor)]);
  return drawer({ id: 'page-title', title: 'Accounts', subtitle: `${templeName} · ${report.from} to ${report.to} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: range + `<p data-ledger-check="${report.period.balanced && report.cumulative.balanced ? 'balanced' : 'unbalanced'}">${report.period.balanced && report.cumulative.balanced ? 'The books balance: money in and money out are equal.' : 'The books do not balance. Tell the finance approver.'}</p>` +
      `<p class="note">Every receipt, count and deposit is entered here by itself. A correction is a new entry, never an edit. The account codes are trial codes until the department confirms them (FC-1, FX-1).</p>` +
      section('Balance for these days', tb(report.period, 'Trial balance (period)', 'data-trial-balance')) + section('Balance up to ' + report.to, tb(report.cumulative, 'Trial balance (cumulative)', 'data-trial-balance-cumulative')) +
      section('Entries (latest 200)', table({ caption: 'Journal entries', head: ['Posted', 'Kind', 'Memo', 'Lines', 'Amount'], rows: entries, numeric: [4], empty: 'No entries in this range.', attrs: 'data-journal' })) });
}
export { findCategories };
