// Fund collection screens added after the first slice: photos on donation receipts and hundi counts (attach, preview, replace, print),
// the printable hundi count and remittance acknowledgement, corrections (void, void-and-reissue, count adjustment) and their decisions,
// hundi box modification, sample donation certificates, the valuables register with custody history, variance alerts, the journal with
// its trial balance, and the role-aware guidance shown while the fund module is not active. Forms go through drawer.js (JSON).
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
import { deciders, jobCard, moreDetails, nameOf, needHelp, peopleCards } from './fund-ux.ts';
import type { People } from './fund-ux.ts';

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
export function imageSection(o: { kind: 'donation' | 'hundi'; id: string; number: string; image?: FundImage; canAttach: boolean; locked: string | null; canView: boolean; enabled: boolean }) {
  if (!o.enabled && !o.image) return '';
  const url = o.kind === 'donation' ? donationImageUrl : openingImageUrl;
  const what = o.kind === 'donation' ? 'Receipt photo (optional)' : 'Count photo (optional)';
  const status = o.image ? `<p data-image-status-text>Photo attached (version ${o.image.version}).${o.locked ? ' Locked: ' + (o.kind === 'donation' ? 'the receipt is remitted, certified or voided.' : 'the count is finalized.') : ' You can replace it until it is locked.'}</p>`
    : `<p data-image-status-text>No photo attached. Existing receipts without a photo stay valid.</p>`;
  const figure = o.image && o.canView ? `<figure class="receipt-photo" data-image-current="${o.image.version}"><img src="${e(url(o.id, o.image.version))}" alt="Photo attached to ${e(o.number)}" width="${o.image.width}" height="${o.image.height}" loading="lazy">` +
    `<figcaption>${o.image.width} × ${o.image.height} · ${Math.round(o.image.size / 1024)} KB · attached ${e(ist(o.image.attachedAt))} by ${e(o.image.attachedBy)}</figcaption></figure>` : '';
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
const correctionLabel: Record<Correction['kind'], string> = { donation_void: 'Void receipt', donation_reissue: 'Void and reissue', hundi_adjustment: 'Count adjustment' };
const correctionChip = (c: Correction) => c.status === 'pending' ? chip('Awaiting decision', 'warn') : c.status === 'approved' ? chip('Approved', 'ok') : chip('Rejected', 'neutral');
function decideForms(c: Correction) {
  return `<div class="decide-act">` + form('/v1/funds/corrections/decide', 'correction-approve', hidden('correction', c.id) + hidden('decision', 'approve') + '<label>Why it is right <input name="reason" minlength="5" maxlength="300" required placeholder="e.g. Checked the cash register, amount was wrong"></label>', 'Approve correction') +
    `<details class="decide-back"><summary>Reject instead</summary>${form('/v1/funds/corrections/decide', 'correction-reject', hidden('correction', c.id) + hidden('decision', 'reject') + '<label>Why not <input name="reason" minlength="5" maxlength="300" required placeholder="Tell the person who asked what is wrong"></label>', 'Reject correction', true)}</details></div>`;
}
export function correctionItem(c: Correction & { canDecide?: boolean }, personId: string, people: People = {}) {
  const detail = c.donation ? ` · proposed ${e(c.donation.fund.name)} · ${rupees(c.donation.amountMinor)} · ${e(modeLabel[c.donation.mode])} · donor ${e(c.donation.donorDisplay)}`
    : c.hundi ? ` · adjusted total ${rupees(c.hundi.totalMinor)} (${c.hundi.deltaMinor > 0 ? '+' : ''}${rupees(c.hundi.deltaMinor)})${c.hundi.evidenceRefs.length ? ' · evidence ' + c.hundi.evidenceRefs.map(e).join(', ') : ''}` : '';
  const own = c.status === 'pending' && c.requestedBy === personId ? '<p data-own-correction>You asked for this, so someone else decides it.</p>' + peopleCards(people, deciders(people), 'Waiting for', [personId], 2) : '';
  return `<li data-correction="${e(c.id)}" data-correction-kind="${c.kind}" data-correction-status="${c.status}"><strong>${e(correctionLabel[c.kind])}</strong> of ${e(c.targetNumber)} · ${correctionChip(c)} · asked by ${e(nameOf(people, c.requestedBy))} ${e(ist(c.requestedAt))}` +
    ` · changed: ${e(c.changedFields.join(', '))} · reason: ${e(c.reason)}${detail}` +
    (c.status !== 'pending' ? ` · decided by ${e(nameOf(people, c.decidedBy ?? ''))}: ${e(c.decisionReason ?? '')}${c.result && c.kind !== 'hundi_adjustment' ? ' · new receipt ' + e(c.result.number) : ''}` : '') +
    own + (c.status === 'pending' && c.canDecide ? decideForms(c) : '') + '</li>';
}
export function correctionsPage(view: Awaited<ReturnType<FundCorrections['list']>>, templeName: string, people: People = {}) {
  const pending = view.corrections.filter(c => c.status === 'pending'), done = view.corrections.filter(c => c.status !== 'pending').slice(0, 30);
  const mine = pending.filter(c => c.canDecide && c.requestedBy !== view.personId);
  const card = jobCard({ kicker: 'Corrections', eyebrow: mine.length ? 'Needs your decision' : pending.length ? 'Waiting on the approver' : 'Nothing waiting',
    title: mine.length ? `${mine.length} correction${mine.length === 1 ? '' : 's'} to decide` : pending.length ? `${pending.length} correction${pending.length === 1 ? ' is' : 's are'} waiting` : 'No correction is waiting',
    lead: mine.length ? 'Check each one against the receipt or count, then approve or reject it with a reason.' : 'A wrong receipt or count is never edited. Open the receipt or count, ask for a correction with a reason, and the finance approver decides.',
    people: mine.length ? '' : peopleCards(people, deciders(people), 'Who decides corrections', [view.personId], 2),
    help: needHelp(people, ['finance-approver', 'executive-officer'], 'if a correction has waited more than a working day.') });
  return drawer({ id: 'page-title', title: 'Corrections', subtitle: templeName + ' · cancelled receipts, reissues and count changes', close: '/temple', back: '/temple', backLabel: 'Overview',
    body: card + `<div class="fund-list"><h3>Waiting for a decision</h3>${pending.length ? `<ul class="links" data-corrections-pending>${pending.map(c => correctionItem(c, view.personId, people)).join('')}</ul>` : '<p class="empty">None.</p>'}</div>` +
      moreDetails(`<p class="note">Issued receipts and finished counts are never edited. The original stays on record with its replacement or change, and the journal records the reversal.</p><h4>Decided</h4>` +
        (done.length ? `<ul class="links" data-corrections-decided>${done.map(c => correctionItem(c, view.personId, people)).join('')}</ul>` : '<p class="empty">None.</p>'), 'More details: decided corrections') });
}
// The "Modify" part of the donation receipt drawer: request a void, or a corrected receipt (void and reissue).
export function donationCorrectionSection(r: DonationReceipt, policy: FundPolicy, corrections: Correction[], canRequest: boolean, personId: string, donor?: DonorDetail | null) {
  const pending = corrections.find(c => c.status === 'pending');
  const history = corrections.length ? `<ul data-receipt-corrections>${corrections.map(c => correctionItem(c, personId)).join('')}</ul>` : '';
  const lineage = (r.replaces ? `<p data-replaces>Replaces voided receipt <strong>${e(r.replaces.number)}</strong>.</p>` : '') + (r.replacedBy ? `<p data-replaced-by>Voided and replaced by <strong>${e(r.replacedBy.number)}</strong>.</p>` : '')
    + (r.status === 'voided' && r.voided ? `<p data-voided>Voided ${e(ist(r.voided.at))} after approval: ${e(r.voided.reason)}</p>` : '');
  const blocked = r.status === 'voided' ? 'This receipt is voided.' : r.certificateId ? 'A sample certificate covers this receipt; it must be revoked before a correction.'
    : r.remittanceId && !r.reconciledAt ? 'Its remittance is under variance review; corrections wait for that decision.' : pending ? 'A correction is already awaiting decision.' : '';
  const remitted = !!r.remittanceId;
  const forms = canRequest && !blocked ? `<details data-correction-forms><summary>Modify this receipt</summary>` +
    `<p class="note">The receipt number is never reused or edited. Your request goes to an independent approver; on approval the original is voided (kept on record) ${remitted ? 'and a replacement with the same amount and mode is issued; it stays in the same remittance.' : 'and, for a correction, a replacement receipt is issued.'}</p>` +
    form('/v1/funds/corrections', 'correction-reissue', hidden('receipt', r.id) + hidden('action', 'reissue') +
      select('fund', 'Fund', policy.funds.map(f => [f.id, f.name]), r.fund.id) +
      (remitted ? hidden('amount', (r.amountMinor / 100).toFixed(2)) + hidden('mode', r.mode) + `<p>Amount ${rupees(r.amountMinor)} and mode ${e(modeLabel[r.mode])} are fixed: the money is already remitted.</p>`
        : `<label>Amount (₹) <input name="amount" inputmode="decimal" required value="${(r.amountMinor / 100).toFixed(2)}"></label>` + select('mode', 'Payment mode', policy.donation.modes.map(m => [m, modeLabel[m]]), r.mode)) +
      `<label>Payment reference <input name="reference" maxlength="64" value="${e(r.paymentReference ?? '')}" autocomplete="off" spellcheck="false"></label>` +
      `<fieldset class="yes-no"><legend>Donor</legend><label><input type="radio" name="donorKind" value="named"${r.donorKind === 'named' ? ' checked' : ''}> Named donor</label><label><input type="radio" name="donorKind" value="anonymous"${r.donorKind === 'anonymous' ? ' checked' : ''}> Anonymous</label></fieldset>` +
      `<label>Donor name <input name="donor.name" maxlength="120" autocomplete="off" value="${e(donor?.name ?? '')}"></label><label>Donor phone (optional) <input name="donor.phone" maxlength="16" autocomplete="off" value="${e(donor?.phone ?? '')}"></label>` +
      `<label>Donor address (optional) <input name="donor.address" maxlength="200" autocomplete="off" value="${e(donor?.address ?? '')}"></label>` +
      (r.donorKind === 'named' && !donor ? '<p class="note">To keep the donor, show the donor details above first (stated purpose), then they are filled in here; otherwise enter them again.</p>' : '') +
      `<label>Reason for the correction <input name="reason" minlength="10" maxlength="300" required></label>`, 'Request corrected receipt') +
    (!remitted ? form('/v1/funds/corrections', 'correction-void', hidden('receipt', r.id) + hidden('action', 'void') + `<label>Reason for voiding <input name="reason" minlength="10" maxlength="300" required></label>`, 'Request void', true) : '') +
    `</details>` : blocked && canRequest ? `<p data-correction-blocked>${e(blocked)}</p>` : '';
  return (lineage || history || forms) ? `<h3>Corrections</h3>${lineage}${history}${forms}` : '';
}
export function adjustmentSection(o: HundiOpening, corrections: Correction[], canRequest: boolean, personId: string) {
  const adj = o.adjustments?.length ? `<h3>Approved adjustments</h3><ul data-adjustments>${o.adjustments.map(a => `<li>${e(ist(a.at))} · total ${rupees(a.totalMinor)} (${a.deltaMinor > 0 ? '+' : ''}${rupees(a.deltaMinor)}) · requested by ${e(a.requestedBy)}, approved by ${e(a.approvedBy)} · ${e(a.reason)}</li>`).join('')}</ul>` +
    `<p data-effective-total="${effectiveTotal(o)}">Effective total after adjustments: <strong>${rupees(effectiveTotal(o))}</strong> (witnessed count ${rupees(o.count?.totalMinor ?? 0)} kept as recorded).</p>` : '';
  const history = corrections.length ? `<ul data-opening-corrections>${corrections.map(c => correctionItem(c, personId)).join('')}</ul>` : '';
  const allowed = o.status === 'finalized' && (!o.remittance || o.remittance.status === 'variance_review') && !corrections.some(c => c.status === 'pending');
  const formHtml = canRequest && allowed ? `<details data-adjustment-form><summary>Request a count adjustment</summary><p class="note">Enter the full corrected count. The witnessed count stays on record; an independent approver decides. Not possible once the deposit is matched or accepted.</p>` +
    form('/v1/hundi/adjustments', 'hundi-adjustment', hidden('opening', o.id) +
      `<div class="table-wrap"><table data-adjust-denominations><caption class="sr-only">Corrected count</caption><thead><tr><th scope="col">Denomination</th><th scope="col">Pieces</th></tr></thead><tbody>` +
      denominations.map(d => `<tr><td>${e(d.label)}</td><td><input name="lines.${d.key}" inputmode="numeric" pattern="\\d{0,7}" size="7" value="${(o.adjustments?.length ? o.adjustments[o.adjustments.length - 1].lines : o.count?.lines ?? {})[d.key] ?? ''}" aria-label="${e(d.label)} pieces"></td></tr>`).join('') + '</tbody></table></div>' +
      `<label>Evidence references (optional, comma separated) <input data-rows="evidenceRefs" name="evidenceRefs" maxlength="400" spellcheck="false"></label><label>Reason <input name="reason" minlength="10" maxlength="300" required></label>`, 'Request adjustment') + '</details>' : '';
  return adj + (history || formHtml ? '<h3>Corrections</h3>' + history + formHtml : '');
}
export function boxEditDrawer(box: HundiBox, policy: FundPolicy) {
  const history = box.history?.length ? `<h3>History</h3><ul data-box-history>${box.history.map(h => `<li>${e(ist(h.at))} by ${e(h.by)}: ${e(h.from.location)} → ${e(h.to.location)}; fund ${e(h.from.fund)} → ${e(h.to.fund)}; ${e(h.from.status)} → ${e(h.to.status)} · ${e(h.reason)}</li>`).join('')}</ul>` : '';
  const body = box.openOpeningId ? '<p>This box is open for counting; modify it after the count is finalized.</p>' : box.status === 'retired' ? '<p>This box is retired.</p>'
    : form('/v1/hundi/boxes/update', 'box-update', hidden('box', box.id) + `<label>Location <input name="location" required maxlength="120" value="${e(box.location)}"></label>` +
      select('fund', 'Fund (applies to future openings)', policy.funds.map(f => [f.id, f.name]), box.fund.id) +
      `<fieldset class="yes-no"><legend>Status</legend><label><input type="radio" name="status" value="active" checked> Keep in use</label><label><input type="radio" name="status" value="retired"> Retire this box</label></fieldset>` +
      `<label>Reason for the change <input name="reason" minlength="10" maxlength="300" required></label><p class="consequence">The previous values stay in the box history. Past openings keep the fund they were counted for.</p>`, 'Save box changes');
  return drawer({ id: 'box-edit-title', title: 'Modify box ' + box.code, subtitle: 'Seal on record ' + box.seal.number, close: '/temple/hundi', body: body + history });
}

// ---------------- Hundi acknowledgement (A4) ----------------
export function acknowledgementPage(o: HundiOpening, templeName: string, registryCode: string, valuables: Valuable[], printedBy: string, printedAt: string, withImage: boolean, download: boolean) {
  const lines = Object.entries(o.count?.lines ?? {}).map(([k, n]) => { const d = denominations.find(x => x.key === k)!; return `<tr><td>${e(d.label)}</td><td>${n}</td><td>${rupees(n * d.paise)}</td></tr>`; }).join('');
  const r = o.remittance;
  const remittance = r ? `<dt>Deposit reference</dt><dd>${e(r.reference)} · ${e(r.depositedOn)}</dd><dt>Deposited</dt><dd>${rupees(r.amountMinor)}</dd><dt>Variance</dt><dd>${rupees(r.varianceMinor)} · ${e(words(r.status))}</dd>`
    : '<dt>Deposit</dt><dd>Not yet remitted</dd>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hundi acknowledgement ${e(o.acknowledgementNumber ?? o.number)} · MyPrayer</title>` +
    `<link rel="stylesheet" href="/staff/receipt-a4.css"></head><body data-hundi-acknowledgement="${e(o.acknowledgementNumber ?? '')}">` +
    (download ? '' : `<div class="toolbar"><p>Hundi count and remittance acknowledgement for a regular A4 printer, or Save as PDF.</p><button type="button" data-a4-print>Print acknowledgement (A4)</button><a href="${e(acknowledgementUrl(o.id))}?download=1" data-ack-download>Download (HTML)</a><a href="/temple/hundi">Back to hundi</a></div>`) +
    `<main class="sheet"><header><div><p class="temple">${e(templeName)}</p><p class="code">Registry code ${e(registryCode)}</p></div><div class="title"><h1>Hundi count acknowledgement</h1><p class="number">${e(o.acknowledgementNumber ?? '')}</p></div></header>` +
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
    `<footer><p>Acknowledgement ${e(o.acknowledgementNumber ?? '')} · printed ${e(ist(printedAt))} by ${e(printedBy)} · MyPrayer fund collection · synthetic local build</p></footer></main>` +
    (download ? '' : `<script src="/staff/receipt-a4.js"></script>`) + `</body></html>`;
}

// ---------------- Sample certificates ----------------
const certChip = (c: TaxCertificate) => c.status === 'issued' ? chip('Issued (sample)', 'ok') : c.status === 'requested' ? chip('Awaiting decision', 'warn') : chip(c.status === 'revoked' ? 'Revoked' : 'Declined', 'neutral');
export function certificatesPage(view: Awaited<ReturnType<FundCertificates['list']>>, templeName: string, people: People = {}) {
  const t = view.policy.taxCertificate;
  const rows = view.certificates.map(c => [e(c.number ?? '—'), e(c.receiptNumber), rupees(c.amountMinor), e(c.financialYear), certChip(c) + `<span data-certificate-status="${c.status}" hidden></span>`,
    (c.status === 'requested' && c.canDecide ? form('/v1/funds/certificates/decide', 'certificate-issue', hidden('certificate', c.id) + hidden('decision', 'issue') + '<label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Issue sample certificate')
      + form('/v1/funds/certificates/decide', 'certificate-decline', hidden('certificate', c.id) + hidden('decision', 'decline') + '<label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Decline', true) : '')
    + (c.status === 'requested' && c.requestedBy === view.personId ? '<span>You requested it; an independent approver decides.</span>' : '')
    + (c.status === 'issued' ? `<a href="${e(certificatePrintUrl(c.id))}" data-certificate-print>Print sample</a>` + (c.canDecide ? form('/v1/funds/certificates/revoke', 'certificate-revoke', hidden('certificate', c.id) + '<label>Reason <input name="reason" minlength="10" maxlength="300" required></label>', 'Revoke', true) : '') : '')]);
  return drawer({ id: 'page-title', title: 'Donor certificates', subtitle: templeName, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: jobCard({ kicker: 'Donation certificates (sample)', eyebrow: view.certificates.some(c => c.status === 'requested' && c.canDecide && c.requestedBy !== view.personId) ? 'Needs your decision' : undefined,
        title: 'Certificates for donors', lead: 'Ask for one from the donation receipt. The people below issue or decline it. These are samples only until the department confirms the format.',
        people: peopleCards(people, deciders(people), 'Who issues them', [view.personId], 2), help: needHelp(people, ['accountant', 'finance-approver'], 'if a donor is waiting for a certificate.') }) +
      `<p class="notice" data-certificate-sample>Local sample output pending departmental confirmation (FC-6). These are not tax-exemption certificates and claim no tax eligibility. Scheme: ${e(t.scheme)}; registration ${e(t.registrationReference)}.</p>` +
      `<p class="note">Request a certificate from a reconciled, named donation receipt (receipt drawer). A different approver issues or declines it. One active certificate per receipt.</p>` +
      section('Certificates', table({ caption: 'Certificates', head: ['Certificate', 'Receipt', 'Amount', 'Financial year', 'Status', ''], rows, numeric: [2], empty: 'No certificates yet.', attrs: 'data-certificates' })) });
}
export function certificateSection(r: DonationReceipt, certs: TaxCertificate[], blocker: string | null, canRequest: boolean) {
  const list = certs.length ? `<ul data-receipt-certificates>${certs.map(c => `<li>${e(c.number ?? 'pending')} · ${certChip(c)} · FY ${e(c.financialYear)}${c.status === 'issued' ? ` · <a href="${e(certificatePrintUrl(c.id))}">print sample</a>` : ''}</li>`).join('')}</ul>` : '';
  const request = canRequest && !blocker ? form('/v1/funds/certificates', 'certificate-request', hidden('receipt', r.id), 'Request sample donation certificate', true)
    : canRequest && blocker && blocker !== 'certificate_already_active' ? `<p class="note" data-certificate-blocked="${e(blocker)}">No certificate: ${e(words(blocker))}.</p>` : '';
  return list || request ? `<h3>Donation certificate (sample)</h3>${list}${request}` : '';
}
export function certificatePrintPage(v: Awaited<ReturnType<FundCertificates['printable']>>) {
  const { cert, receipt: r, donor, policy } = v;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sample donation certificate ${e(cert.number ?? '')} · MyPrayer</title>` +
    `<link rel="stylesheet" href="/staff/receipt-a4.css"></head><body data-certificate-print="${e(cert.number ?? '')}">` +
    `<div class="toolbar"><p>Sample certificate for review only. Print on A4 or Save as PDF.</p><button type="button" data-a4-print>Print sample (A4)</button><a href="${e(certificatesUrl)}">Back to certificates</a></div>` +
    `<main class="sheet"><p class="sample" data-sample-banner>SAMPLE · LOCAL OUTPUT PENDING DEPARTMENTAL CONFIRMATION · NOT A TAX-EXEMPTION CERTIFICATE · NO TAX ELIGIBILITY IS CLAIMED</p>` +
    `<header><div><p class="temple">${e(r.templeName)}</p><p class="code">Registry code ${e(r.registryCode)} · registration ${e(policy.taxCertificate.registrationReference)}</p></div><div class="title"><h1>Donation certificate</h1><p class="number">${e(cert.number ?? '')}</p></div></header>` +
    `<section><dl><dt>Donor</dt><dd>${donor ? e(donor.name) : e(r.donorDisplay)}</dd>${donor?.address ? `<dt>Address</dt><dd>${e(donor.address)}</dd>` : ''}<dt>Donor identifier</dt><dd>Not collected (pending FC-6)</dd>` +
    `<dt>Receipt</dt><dd>${e(r.number)} · ${e(ist(r.issuedAt))}</dd><dt>Fund</dt><dd>${e(r.fund.name)}</dd><dt>Amount</dt><dd class="total">${rupees(r.amountMinor)}</dd><dt>Mode</dt><dd>${e(modeLabel[r.mode])}</dd>` +
    `<dt>Financial year</dt><dd>${e(cert.financialYear)}</dd><dt>Scheme</dt><dd>${e(policy.taxCertificate.scheme)}</dd><dt>Issued</dt><dd>${e(ist(cert.issuedAt))} by ${e(cert.issuedBy ?? '')} (requested by ${e(cert.requestedBy)})</dd></dl></section>` +
    `<p class="note">The format, wording, registration reference, eligible funds and modes and the cash limit are inputs awaiting departmental confirmation (policy ${e(cert.policy.version)}).</p>` +
    `<footer><p>Printed ${e(ist(v.printedAt))} by ${e(v.printedBy)} · MyPrayer fund collection · synthetic local build</p></footer></main><script src="/staff/receipt-a4.js"></script></body></html>`;
}

// ---------------- Valuables register ----------------
const valuableChip = (s: Valuable['status']) => s === 'in_custody' ? chip('In custody', 'ok') : s === 'disposed' ? chip('Disposed', 'neutral') : chip(words(s), 'warn');
export function valuablesPage(view: Awaited<ReturnType<FundValuables['register']>>, templeName: string, people: People = {}) {
  const rows = view.items.map(v => [`<a data-opens-drawer href="${e(valuableUrl(v.id))}" data-valuable-register="${e(v.registerNumber ?? v.id)}">${e(v.registerNumber ?? '(unnumbered)')}</a>`,
    e(words(v.category)) + ' · ' + e(v.description), String(v.quantity), v.weightMilligrams !== undefined ? (v.weightMilligrams / 1000).toFixed(3) + ' g' : '—', e(v.openingNumber),
    `<span data-valuable-status="${v.status}">${valuableChip(v.status)}</span>`, e(v.custodian ?? '—'), e(v.location ?? '—'), v.valuation ? rupees(v.valuation.valueMinor) : '—', v.verificationDue ? chip('Verification due', 'warn') : '']);
  return drawer({ id: 'page-title', title: 'Valuables', subtitle: templeName + ' · non-cash hundi finds', close: '/temple', back: '/temple/hundi', backLabel: 'Hundi',
    body: jobCard({ kicker: 'Valuables register', title: 'Gold, silver and other finds from the hundi',
        lead: `${view.items.filter(v => v.status === 'awaiting_custody').length} waiting to be taken into custody · ${view.items.filter(v => v.verificationDue).length} due for a check. Open an item to take it in, move it, value it or check it.`,
        people: peopleCards(people, ['asset-custodian', 'asset-valuer'], 'Who keeps and values them', [], 3), help: needHelp(people, ['asset-custodian', 'executive-officer'], 'if an item is missing or its seal or bag is damaged.') }) +
      `<p class="note">Every non-cash find gets a register number at finalization. Custody, transfers, valuations, physical verifications and disposals are recorded in each item's history; nothing is edited or removed. Verification is due every ${view.policy.valuables.verificationIntervalDays} days (pilot, FC-8).</p>` +
      section('Register', table({ caption: 'Valuables register', head: ['Register no.', 'Item', 'Qty', 'Weight', 'Hundi opening', 'Status', 'Custodian', 'Location', 'Valuation', ''], rows, numeric: [2, 8], empty: 'No valuables recorded.', attrs: 'data-valuables-register' })) });
}
export function valuableDrawer(view: Awaited<ReturnType<FundValuables['item']>>) {
  const v = view.valuable, c = view.can, p = view.policy;
  const history = (v.history ?? []).map(h => `<li data-history-action="${h.action}">${e(ist(h.at))} · <strong>${e(words(h.action))}</strong> by ${e(h.by)}${Object.keys(h.detail).length ? ' · ' + Object.entries(h.detail).map(([k, x]) => `${e(k)}: ${e(String(k === 'valueMinor' ? rupees(Number(x)) : x))}`).join(', ') : ''}</li>`).join('');
  const actions = [
    c.receive ? form('/v1/hundi/valuables/custody', 'valuable-custody', hidden('valuable', v.id) + '<label>Valuables register reference <input name="registerRef" required maxlength="64"></label><label>Location <input name="location" maxlength="120" value="Temple strongroom"></label>', 'Take into custody') : '',
    c.transfer ? `<details><summary>Transfer custody</summary><p>Choose another custodian assigned to this temple. The person who recorded the find cannot receive it.</p>` + form('/v1/hundi/valuables/transfer', 'valuable-transfer', hidden('valuable', v.id) + '<label>Receiving custodian (staff ID) <input name="to" required maxlength="80" spellcheck="false"></label><label>New location <input name="location" required maxlength="120"></label><label>Reason <input name="reason" minlength="10" maxlength="300" required></label>', 'Request transfer') + '</details>' : '',
    c.accept ? form('/v1/hundi/valuables/transfer/accept', 'valuable-accept', hidden('valuable', v.id) + hidden('decision', 'accept'), 'Accept custody') + form('/v1/hundi/valuables/transfer/accept', 'valuable-decline', hidden('valuable', v.id) + hidden('decision', 'decline'), 'Decline transfer', true) : '',
    c.value && v.valuation ? `<a href="/temple/heritage/items/${encodeURIComponent(v.id)}">Open revaluation</a>` : '',
    c.value && !v.valuation ? `<details><summary>Record valuation</summary>` + form('/v1/hundi/valuables/value', 'valuable-value', hidden('valuable', v.id) + '<label>Value (₹) <input name="value" inputmode="decimal" required></label><label>Basis (assay, weight × rate, appraisal) <input name="basis" minlength="5" maxlength="200" required></label>', 'Record valuation') + '</details>' : '',
    c.verify ? `<details><summary>Physical verification</summary>` + form('/v1/hundi/valuables/verify', 'valuable-verify', hidden('valuable', v.id) + `<fieldset class="yes-no"><legend>Outcome</legend><label><input type="radio" name="outcome" value="present" checked> Present and matches the register</label><label><input type="radio" name="outcome" value="missing"> Missing or not matching</label></fieldset><label>Note <input name="note" minlength="5" maxlength="300" required></label>`, 'Record verification') + '</details>' : '',
    c.requestDisposal ? `<details><summary>Request disposal</summary>` + form('/v1/hundi/valuables/disposal', 'valuable-disposal', hidden('valuable', v.id) + select('method', 'Method', p.valuables.dispositionMethods.map(m => [m, words(m)])) + '<label>Reason <input name="reason" minlength="10" maxlength="300" required></label>', 'Request disposal') + '</details>' : '',
    c.decideDisposal ? form('/v1/hundi/valuables/disposal/decide', 'valuable-disposal-approve', hidden('valuable', v.id) + hidden('decision', 'approve') + '<label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Approve disposal')
      + form('/v1/hundi/valuables/disposal/decide', 'valuable-disposal-reject', hidden('valuable', v.id) + hidden('decision', 'reject') + '<label>Reason <input name="reason" minlength="5" maxlength="300" required></label>', 'Reject disposal', true) : '',
  ].join('');
  return drawer({ id: 'valuable-title', title: 'Valuable ' + (v.registerNumber ?? ''), subtitle: words(v.category) + ' · ' + v.description, close: valuablesUrl,
    body: `<dl data-valuable-state="${v.status}"><dt>Status</dt><dd>${valuableChip(v.status)}</dd><dt>Quantity</dt><dd>${v.quantity}${v.weightMilligrams !== undefined ? ' · ' + (v.weightMilligrams / 1000).toFixed(3) + ' g' : ''}</dd>` +
      `<dt>Found in</dt><dd>${e(v.openingNumber)} · box ${e(v.boxCode)}</dd><dt>Recorded by</dt><dd>${e(v.recordedBy)} ${e(ist(v.recordedAt))}</dd><dt>Custodian</dt><dd>${e(v.custodian ?? '—')}${v.location ? ' · ' + e(v.location) : ''}</dd>` +
      `<dt>Valuation</dt><dd>${v.valuation ? rupees(v.valuation.valueMinor) + ' · ' + e(v.valuation.basis) + ' · ' + e(v.valuation.by) : '—'}</dd><dt>Last verified</dt><dd>${e(ist(v.lastVerifiedAt)) || '—'}${view.verificationDue ? ' ' + chip('Verification due', 'warn') : ''}</dd>` +
      (v.pendingTransfer ? `<dt>Pending transfer</dt><dd>to ${e(v.pendingTransfer.to)} · ${e(v.pendingTransfer.location)} · ${e(v.pendingTransfer.reason)}</dd>` : '') +
      (v.pendingDisposal ? `<dt>Pending disposal</dt><dd>${e(words(v.pendingDisposal.method))} · requested by ${e(v.pendingDisposal.requestedBy)} · ${e(v.pendingDisposal.reason)}</dd>` : '') +
      (v.disposal ? `<dt>Disposal</dt><dd>${e(words(v.disposal.method))} · approved by ${e(v.disposal.approvedBy)} ${e(ist(v.disposal.at))}</dd>` : '') + `</dl>` +
      `<h3>Custody history</h3><ol data-custody-history>${history || '<li>No history.</li>'}</ol>` + actions });
}

// ---------------- Alerts ----------------
const alertLabel: Record<FundAlert['source']['kind'], string> = { remittance_variance: 'Donation remittance variance', seal_discrepancy: 'Hundi seal discrepancy', witness_dispute: 'Hundi witness dispute',
  hundi_remittance_variance: 'Hundi deposit variance', valuable_missing: 'Valuable missing at verification' };
export function alertsSection(alerts: FundAlert[], canAcknowledge: boolean) {
  // Pre-GCP batch 10 (M05-02): the notice inbox and delivery log of these alerts.
  const notices = '<p><a href="/temple/notices/funds" data-fund-notices-link>Alert notices and delivery log</a></p>';
  if (!alerts.length) return section('Alerts', notices + '<p class="empty" data-alerts-empty>No open variance or exception alerts.</p>');
  return section('Alerts', notices + `<ul class="links" data-fund-alerts>${alerts.map(a => `<li data-alert="${e(a.id)}" data-alert-level="${a.level}" data-alert-status="${a.status}"><strong>${e(alertLabel[a.source.kind])}</strong> · ${e(a.source.ref)}` +
    `${a.amountMinor !== undefined ? ' · ' + rupees(a.amountMinor) : ''} · ${a.level === 'ministry' ? chip('Escalated to Ministry', 'danger') : chip('Temple reviewer', 'warn')} · ${e(a.status)} · raised ${e(ist(a.raisedAt))}` +
    `${a.acknowledged ? ' · acknowledged by ' + e(a.acknowledged.by) + ': ' + e(a.acknowledged.note) : ''}` +
    (a.status === 'open' && canAcknowledge ? form('/v1/funds/alerts/acknowledge', 'alert-acknowledge', hidden('alert', a.id) + '<label>Note <input name="note" minlength="5" maxlength="300" required></label>', 'Acknowledge', true) : '') + '</li>').join('')}</ul>` +
    '<p class="note">Alerts are delivered here and in the audit trail only (local build). They resolve when the variance or exception is decided.</p>');
}

// ---------------- Journal ----------------
export function ledgerPage(report: Awaited<ReturnType<ReturnType<typeof makeFundBooks>['ledger']>>, templeName: string) {
  const range = `<form class="filters filters-inline" method="get" action="${ledgerUrl}"><label>From (IST) <input type="date" name="from" value="${e(report.from)}"></label><label>To (IST) <input type="date" name="to" value="${e(report.to)}"></label><button type="submit" class="btn-secondary">Show</button></form>`;
  const tb = (t: typeof report.period, caption: string, attrs: string) => table({ caption, head: ['Account', 'Name', 'Fund', 'Debit', 'Credit', 'Balance'],
    rows: t.rows.map(r => [e(r.account), e(r.name), e(r.fund ?? ''), rupees(r.debitMinor), rupees(r.creditMinor), rupees(r.balanceMinor)]).concat([['', '<strong>Total</strong>', '', `<strong>${rupees(t.debitMinor)}</strong>`, `<strong>${rupees(t.creditMinor)}</strong>`, '']]),
    numeric: [3, 4, 5], empty: 'No postings.', attrs });
  const entries = report.entries.slice(-200).reverse().map(x => [e(ist(x.postedAt)), `<code>${e(x.kind)}</code>`, e(x.memo) + (x.reversalOf ? ' ' + chip('Reversal', 'neutral') : '') + (x.migrated ? ' ' + chip('Migrated', 'neutral') : ''),
    x.lines.map(l => `${e(l.account)} ${l.debitMinor ? 'Dr ' + rupees(l.debitMinor) : 'Cr ' + rupees(l.creditMinor)}`).join('<br>'), rupees(x.totalMinor)]);
  return drawer({ id: 'page-title', title: 'Journal', subtitle: `${templeName} · ${report.from} to ${report.to} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: range + `<p data-ledger-check="${report.period.balanced && report.cumulative.balanced ? 'balanced' : 'unbalanced'}">${report.period.balanced && report.cumulative.balanced ? 'Balanced: every entry and both trial balances have equal debits and credits.' : 'Unbalanced: report this to the finance approver.'}</p>` +
      `<p class="note">Double-entry postings in integer paise; corrections appear as reversals, never edits. Account codes are pilot codes pending the departmental chart of accounts (FC-1, FX-1).</p>` +
      section('Trial balance for the period', tb(report.period, 'Trial balance (period)', 'data-trial-balance')) + section('Cumulative trial balance to ' + report.to, tb(report.cumulative, 'Trial balance (cumulative)', 'data-trial-balance-cumulative')) +
      section('Entries (latest 200)', table({ caption: 'Journal entries', head: ['Posted', 'Kind', 'Memo', 'Lines', 'Amount'], rows: entries, numeric: [4], empty: 'No entries in this range.', attrs: 'data-journal' })) });
}
export { findCategories };
