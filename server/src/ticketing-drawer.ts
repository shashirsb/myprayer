import { drawer, escapeHtml } from './drawer.ts';
import { ticketingRefusal } from './registry.ts';
import type { TicketingSettings } from './registry.ts';
import type { CatalogueEntry, Tariff } from './ticketing.ts';
import { catalogueForm, eligibilityBlock, reviewHistory } from './catalogue-drawer.ts';
import { reviewOf } from './offerings.ts';
import { reviewLabel } from './catalogue-drawer.ts';
import { chip, icon, table } from './layout.ts';
import { readyCheck, type ReadyRow } from './ready-check.ts';
import { stateLabel } from './registry-drawer.ts';
import type { Definition, Eligibility } from './offerings.ts';

export const catalogueUrl = '/temple/catalogue';
export const itemUrl = (id: string) => catalogueUrl + '/items/' + encodeURIComponent(id);
const settingsUrl = '/temple/settings';
const link = (url: string, label: string) => `<a href="${escapeHtml(url)}">${escapeHtml(label)} ›</a>`;
const amount = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const reasonField = '<label>Reason <textarea name="reason" maxlength="250" required></textarea></label>';
const form = (endpoint: string, fields: string, label: string, reset = false) =>
  `<form data-drawer-form action="/v1/ticketing/${endpoint}" method="post">${fields}` +
  (reset ? `<div class="page-actions"><button type="submit">${label}</button><button type="reset" class="btn-secondary">Cancel</button></div>` :
    `<button type="submit">${label}</button>`) + '<p role="alert" data-form-error></p></form>';

const notices: Record<string, string> = {
  ticketing_not_registered: 'This temple has no registry record yet. Catalogue changes stay closed until the Ministry registry enables e-ticketing.',
  ticketing_disabled: 'E-ticketing has not been requested for this temple. Existing records stay visible; request the module from Registry and module settings.',
  ticketing_suspended: 'E-ticketing is suspended for this temple. Existing records stay visible; no changes can be made.',
  ticketing_not_configured: 'E-ticketing has been requested for this temple. Save the module setup before drafting the catalogue.',
  ticketing_retired: 'E-ticketing is retired for this temple. Existing records stay visible; no changes can be made.',
};
const kindLabel = (kind: string) => kind === 'darshan' ? 'Darshan' : 'Seva';
// "Image attachment required?" Yes/No; existing and new offerings default to No.
const imageQuestion = (current = false, name = 'imageAttachmentRequired') => `<fieldset class="yes-no" data-image-setting><legend>Image attachment required?</legend>` +
  `<label><input type="radio" name="${name}" value="no"${current ? '' : ' checked'}> No</label>` +
  `<label><input type="radio" name="${name}" value="yes"${current ? ' checked' : ''}> Yes</label>` +
  `<p class="note">Yes: the counter must attach one photo to each receipt before tickets are issued. It prints on the A4 receipt.</p></fieldset>`;
const yesNoLabel = (v?: boolean) => v ? 'Yes' : 'No';

// settings: the temple's registry module settings; registryOn: whether a registry is wired (always, outside isolated unit wiring).
type Contact = {name?:string; login?:string};
type OfferingTeam = { eoFinal?:boolean; supervisor?:Contact[]; officer: Contact[]; ministry: Contact[]; openSlots?:number };
function offeringProgress(item: CatalogueEntry, team: OfferingTeam, eligibility: Eligibility | undefined, current: Tariff | undefined,
  pending: Tariff | undefined, submit: string, open: boolean) {
  const review = reviewOf(item);
  const scheduled = !current && item.tariffs.filter(t=>t.approval).at(-1);
  const local = item.source !== 'statewide';
  const sent = review.status === 'submitted';
  const refused = review.status === 'rejected';
  const draft = local && !sent && review.status !== 'approved';
  const initial = !current && !scheduled;
  const step = initial ? pending ? 2 : 1 : draft ? 3 : sent ? 4 : 5;
  const rate = current ? amount(current.amountMinor)+' active' : scheduled ? 'Approved for '+escapeHtml(scheduled.effectiveOn) :
    pending ? 'Awaiting approval' : 'No active price';
  const states = [
    ['Item','Created',true],
    ['Tariff',rate,!!current || !!scheduled],
    ...(local ? [['Submission',draft ? refused ? 'Resubmit after corrections' : 'Not submitted' : 'Submitted',!draft],
      ['Ministry decision',refused ? 'Rejected' : sent ? 'Under review' : draft ? 'Waiting for submission' : 'Approved',review.status==='approved']] : []),
    ['Public listing',eligibility?.eligible ? 'Listed' : 'Not listed',eligibility?.eligible],
    ['Slots',team.openSlots===undefined ? 'Check availability' : team.openSlots+' open',!!team.openSlots],
  ];
  const contacts = (role:string, people:Contact[]) => '<div class="approval-contact"><strong>'+role+'</strong>'+
    (people.length ? people.map(p=>'<small>'+[p.name,p.login].filter(Boolean).map(x=>escapeHtml(x!)).join(' · ')+'</small>').join('') :
      '<small>Ask the access administrator to confirm the current contact.</small>')+'</div>';
  const maker = team.eoFinal ? contacts('Ticketing Supervisor',team.supervisor ?? []) : contacts('Executive Officer',team.officer);
  const officer = contacts('Executive Officer',team.officer);
  const ministry = contacts('Catalogue Reviewer · Ministry',team.ministry);
  let action = '';
  if (!open) action = '<strong>Check E-ticketing setup before continuing.</strong>';
  else if (initial) action = pending ? '<strong>Review the proposed price below.</strong> Approving a tariff does not submit the offering.' :
    '<strong>Propose a tariff.</strong> Enter a price and effective date below. The '+(team.eoFinal?'Executive Officer':'Appointed Administrator')+' reviews the price.'+maker;
  else if (draft) action = '<strong>'+(refused ? 'Check the rejection reason and resubmit.' : 'Tariff approved. The offering has not been submitted.')+'</strong>'+
    (refused ? '<p>'+escapeHtml(review.history.at(-1)?.reason ?? '')+'</p>' : '')+
    '<p>'+(submit ? 'Enter a reason below and select Submit for Ministry review.' :
      'Ask the Executive Officer to open E-ticketing → Setup and catalogue → '+escapeHtml(item.name)+' → Submit for Ministry review.')+'</p>'+officer;
  else if (sent) action = '<strong>Waiting for the Ministry to review the offering.</strong><p>Ministry → Catalogue → Review queue → '+escapeHtml(item.name)+' → Approve offering or Reject offering.</p>'+ministry;
  else if (!eligibility?.eligible) action = '<strong>Check the public listing requirements below.</strong> '+(scheduled ? 'The approved price is not in effect yet.' : 'Check the service and tariff status.');
  else action = '<strong>Publicly listed.</strong> '+(team.openSlots===0 ? 'No open slots. Ask the '+(team.eoFinal?'Ticketing Supervisor':'Executive Officer')+' to add one.' : 'Check the slot date and remaining places before selling.')+
    (team.openSlots===0 ? maker : '')+' '+link(itemUrl(item.id)+'/slots','Slots and capacity');
  const marker = local && open ? ' data-offering-step="'+step+'"' : '';
  return '<div class="offering-progress"'+marker+'><strong>Offering progress</strong><ol>'+
    states.map(([title,value,done])=>'<li><b>'+title+'</b>'+chip(String(value),done?'ok':'warn')+'</li>').join('')+
    '</ol><div class="offering-next">'+action+(open && draft ? submit : '')+'</div>'+
    (local ? '<small>The temple approves the price. The Ministry approves the offering separately. Both are needed for public listing.</small>' : '')+'</div>';
}

export type CatalogueExtras = { team?: OfferingTeam; eligibility: Map<string, Eligibility>; definitions: Definition[] };
export function ticketingDrawer(institution: string, permissions: string[], entries: CatalogueEntry[], view: string, id: string | null,
  settings: TicketingSettings | null = null, registryOn = false, extras?: CatalogueExtras, today?: string,
  reviewers?: Map<string, {canApprove:boolean; contacts:{name?:string; login?:string}[]}>) {
  const closed = registryOn ? ticketingRefusal(settings && { ticketing: settings }) : null;
  const kinds = registryOn ? settings?.kinds ?? [] : ['darshan', 'seva'];
  const writable = (kind?: string) => !registryOn || !ticketingRefusal(settings && { ticketing: settings }, kind);
  const propose = permissions.includes('tariff.propose');
  const close = catalogueUrl;
  const notice = closed ? `<p class="notice" data-module-notice="${closed}">${notices[closed]}</p>` : '';
  const settingsLink = registryOn ? `<p>${link(settingsUrl, 'Registry and module settings')}</p>` : '';
  if (view === 'new' && propose && writable() && kinds.length) {
    const body = form('items', '<label>Item name <input name="name" maxlength="120" required></label>' +
      `<label>Service type <select name="kind">${kinds.map(kind => `<option value="${kind}">${kindLabel(kind)}</option>`).join('')}</select></label>` + imageQuestion(), 'Create item');
    return drawer({ id: 'ticketing-title', title: 'New darshan or seva item', subtitle: institution, body, close, back: catalogueUrl, backLabel: 'Setup and catalogue' });
  }
  if (view === 'statewide' && extras) {
    const adopted = new Set(entries.map(e => e.definitionId).filter(Boolean));
    const rows = extras.definitions.map(d => {
      const adopt = propose && !adopted.has(d.id) && writable(d.kind)
        ? catalogueForm('offerings/adopt', `<input type="hidden" name="definition" value="${escapeHtml(d.id)}">` + imageQuestion(), 'Adopt for this temple', 'adopt') : '';
      return `<section class="definition"><h3>${escapeHtml(d.name)}</h3><p><code>${escapeHtml(d.code)}</code> · ${escapeHtml(kindLabel(d.kind))} · v${d.version}${adopted.has(d.id) ? ' · adopted' : ''}</p>${adopt}</section>`;
    }).join('');
    return drawer({ id: 'ticketing-title', title: 'Statewide darshan and seva definitions', subtitle: institution, close, back: catalogueUrl, backLabel: 'Setup and catalogue',
      body: '<p class="note">Adopting creates this temple\'s own offering. Its prices are set and approved by this temple.</p>' + (rows || '<p>No statewide definitions are published for this state.</p>') });
  }
  if (view !== 'catalogue') return null;
  if (!id) {
    const listed = (itemId: string) => extras?.eligibility.get(itemId)?.eligible;
    // The tariff in effect today: from the item's tariffs when loaded, else from the eligibility rule (which resolves it for listing).
    const inEffect = (item: CatalogueEntry) => item.tariffs.find(x => x.id === item.effectiveTariffId) ?? extras?.eligibility.get(item.id)?.tariff ?? null;
    const amountOf = (item: CatalogueEntry) => { const t = inEffect(item); return t ? amount(t.amountMinor) : '—'; };
    const rows = entries.map(item => {
      const review = reviewOf(item).status;
      return [`<a href="${escapeHtml(itemUrl(item.id))}">${escapeHtml(item.name)}</a>`, escapeHtml(kindLabel(item.kind)), amountOf(item),
        chip(reviewLabel[review] ?? review, review === 'approved' || review === 'not_required' ? 'ok' : review === 'rejected' ? 'danger' : review === 'submitted' ? 'warn' : 'neutral'),
        extras ? (listed(item.id) ? chip('Publicly listed', 'ok') : chip('Not listed')) : '—',
        (extras && writable(item.kind) && item.source !== 'statewide' && review !== 'approved' ?
          link(itemUrl(item.id),review === 'submitted' ? 'Ministry review pending' : review === 'rejected' ? 'Check rejection' :
            inEffect(item) ? 'Submit for Ministry review · Executive Officer' : 'Check price and submission') + ' ' : '') +
        `<a href="${escapeHtml(itemUrl(item.id) + '/slots')}">Slots</a>`];
    });
    // Show measured progress. Slot availability is only loaded on each offering's own page.
    const state = settings?.state ?? (registryOn ? 'none' : 'active');
    const priced = entries.filter(e => inEffect(e)).length;
    const visible = entries.filter(e => listed(e.id)).length;
    const steps: { label: string; done?: boolean; text: string; href: string }[] = [];
    if (registryOn) steps.push({ label: 'E-ticketing activation', done: state === 'active', text: stateLabel[state] ?? state, href: settingsUrl });
    steps.push({ label: 'Active tariffs', done: priced > 0 && priced === entries.length, text: `${priced} of ${entries.length} items`, href: '#items' });
    if (extras) steps.push({ label: 'Public listings', done: visible > 0 && visible === entries.length, text: `${visible} of ${entries.length} listed`, href: '#items' });
    steps.push({ label: 'Booking slots', text: entries.length ? 'Choose an item' : 'No items yet', href: '#items' });
    const next = steps.findIndex(x => x.done === false);
    const progress = `<h2 class="sr-only">Setup progress</h2><ol class="steps" data-setup-progress>${steps.map((x, i) =>
      `<li${i === next ? ' data-step-next' : ''}${x.done === undefined ? '' : ` data-step-done="${x.done}"`}>` +
      `<a href="${escapeHtml(x.href)}"><strong>${escapeHtml(x.label)}</strong><span>${escapeHtml(x.text)}</span></a>` +
      (x.done ? chip('Done', 'ok') : i === next ? chip('Next', 'warn') : '') + '</li>').join('')}</ol>`;
    const actions = (propose && !closed ? `<a class="btn" href="${catalogueUrl}/new">Add item</a>` : '') + (extras ? `<a class="btn btn-secondary" href="${catalogueUrl}/statewide">Statewide definitions</a>` : '');
    const assignment = permissions.includes('device.manage')
      ? '<p class="note"><a href="/temple/counter/tickets">Assign tickets to a counter</a> · Choose which darshan and seva tickets appear in Sell tickets.</p>'
      : '<p class="note">To limit a counter to specific tickets, ask the Ticketing Supervisor to open Counter → Assign tickets.</p>';
    // One line per offering: can the counters sell it today, and if not, the single next step and who takes it.
    const sellable = (item: CatalogueEntry) => { const r = reviewOf(item).status; return !!inEffect(item) && (r === 'approved' || r === 'not_required' || !extras); };
    const readyRows: ReadyRow[] = state !== 'active' ? [{ ok: false, title: 'E-ticketing is not switched on for this temple', detail: stateLabel[state] ?? state, link: [settingsUrl, 'See module setup'] }]
      : entries.map(item => {
        const r = reviewOf(item).status;
        if (sellable(item)) return { ok: true, title: item.name, detail: 'Can be sold at ' + amountOf(item) + '. Make sure it has a slot today.' };
        if (!inEffect(item)) return { ok: false, title: item.name + ': no approved price for today', detail: 'Propose a price. A second person approves it before counters can sell.', who: propose ? 'You' : 'Executive Officer', link: [itemUrl(item.id), 'Set the price'] };
        if (r === 'submitted') return { ok: false, soft: true, title: item.name + ': waiting for the Ministry', detail: 'The Ministry is reviewing this offering. Nothing to do until they decide.', who: 'Ministry catalogue reviewer' };
        if (r === 'rejected') return { ok: false, title: item.name + ': the Ministry sent it back', detail: 'Read their reason, fix it and send it again.', who: 'You', link: [itemUrl(item.id), 'See why'] };
        return { ok: false, title: item.name + ': not sent to the Ministry yet', detail: 'The Ministry approves each offering once before it can be sold.', who: 'You', link: [itemUrl(item.id), 'Send for review'] };
      });
    const canSell = entries.filter(sellable).length;
    const ready = entries.length ? readyCheck({ id: 'catalogue', title: 'Can the counters sell today?', readyText: 'Every offering can be sold', doneHint: 'Check each has a slot today.',
      head: state !== 'active' ? 'Not yet' : canSell + ' of ' + entries.length + (entries.length === 1 ? ' offering' : ' offerings') + ' can be sold today', rows: readyRows }) : '';
    const body = notice + ready + progress + assignment + `<h2 id="items">Darshan and seva items</h2>` +
      table({ caption: 'Darshan and seva items', head: ['Name', 'Type', 'Tariff in effect', 'Offering review', 'Public listing', ''], rows, numeric: [2], empty: 'No darshan or seva items yet.', attrs: 'data-catalogue-items' }) +
      `<nav class="catalogue-links" aria-label="Catalogue settings">${settingsLink}<p>${link('/temple/access/tariff', 'Assigned permissions')}</p></nav>`;
    return drawer({ id: 'ticketing-title', title: 'Darshan and seva catalogue', subtitle: institution, body, close, actions });
  }

  const item = entries[0];
  if (!item) return null;
  const open = writable(item.kind);
  const kindNotice = !closed && !open ? `<p class="notice" data-module-notice="service_kind_not_enabled">${kindLabel(item.kind)} is not enabled for this temple. Existing tariffs stay visible; changes stay closed.</p>` : '';
  const current = item.tariffs.find(t => t.id === item.effectiveTariffId);
  const expired = (t: Tariff) => !t.approval && !!today && t.effectiveOn < today;
  const tariffState = (t: Tariff) => expired(t) ? 'Effective date passed' : !t.approval ? 'Awaiting approval' : t === current ? 'Effective' : 'Approved';
  const firstPending = item.tariffs.find(t => !t.approval && !expired(t));
  const rate = (t: Tariff, label?: string) =>
    `<div class="rate">${label ? '<span>' + label + '</span>' : ''}<strong title="${amount(t.amountMinor)} · ${tariffState(t)}">${amount(t.amountMinor)}</strong>` +
    `<time datetime="${escapeHtml(t.effectiveOn)}">Effective ${escapeHtml(t.effectiveOn)} · IST</time></div>`;
  const change = (t: Tariff) => {
    if (!current) return '';
    const delta = t.amountMinor - current.amountMinor;
    const percent = current.amountMinor ? ` (${(delta * 100 / current.amountMinor).toFixed(2)}%)` : '';
    return `<div class="rate-change">Change per ticket <strong>${delta > 0 ? '+' : delta < 0 ? '−' : ''}${amount(Math.abs(delta))}${percent}</strong></div>`;
  };
  const record = (t: Tariff) => `<dl><dt>Proposed by</dt><dd>${escapeHtml(t.proposedBy)}</dd>` +
    `<dt>Proposal reason</dt><dd>${escapeHtml(t.proposalReason)}</dd>` +
    (t.approval ? `<dt>Approved by</dt><dd>${escapeHtml(t.approval.by)}</dd><dt>Decision reason</dt><dd>${escapeHtml(t.approval.reason)}</dd>` : '') + '</dl>';
  const revision = (t: Tariff) => {
    const review = reviewers?.get(t.id);
    const waiting=t.workflowCheck?.state==='waiting';
    const canApprove = !waiting && !t.approval && open && (review?.canApprove ?? permissions.includes('tariff.approve'));
    const contact = waiting ? '<p class="note">A Workflow Verifier must check this price first. Open Services → Verification queue. The Executive Officer decides next.</p>' : !open || t.approval || canApprove ? '' :
      '<div class="approval-contact" data-tariff-review><strong>'+(extras?.team?.eoFinal?'Executive Officer':'Appointed Administrator')+'</strong>' +
      (review?.contacts.length ? review.contacts.map(p =>
        '<small>' + [p.name,p.login].filter(Boolean).map(v => escapeHtml(v!)).join(' · ') + '</small>').join('') +
        '<p>Ask them to open E-ticketing → Setup and catalogue → ' + escapeHtml(item.name) + ' → Approve tariff.</p>'
        : '<p>No eligible local reviewer could be confirmed. Ask the Access Administrator to check tariff approval authority and the amount limit.</p>') + '</div>';
    const date = escapeHtml(t.effectiveOn);
    const next = t.approval ? 'Scheduled rate' : canApprove ? 'Review the new rate' : 'Awaiting a decision';
    const instruction = t.approval ? `Approved for ${date} (IST).` : canApprove
      ? `Approval sets the rate to ${amount(t.amountMinor)} from ${date} (IST). Existing orders keep their original price.`
      : !open ? 'Rate changes are paused. Check the module status before requesting approval.'
      : 'A different person must approve this rate by ' + date + ' (IST).';
    const decision = canApprove ? form('tariffs/approve', `<input type="hidden" name="tariff" value="${escapeHtml(t.id)}">` +
      '<label>Decision reason<textarea name="reason" required maxlength="250" placeholder="Explain your decision…"></textarea></label>', 'Approve tariff') : '';
    const summary =
      '<section class="rate-summary"><div class="tariff-heading"><h4>Tariff comparison</h4>' +
      chip(t.approval ? 'Scheduled' : 'Awaiting approval', t.approval ? 'ok' : 'warn') + '</div>' +
      `<div class="rate-pair">${current ? rate(current, 'Current Effective Tariff') : '<div class="rate">No tariff in effect</div>'}` +
      rate(t, t.approval ? 'Approved Tariff' : 'Pending Proposal') + '</div>' + change(t) +
      `<div class="rate-note"><h4>Proposal reason</h4><p>${escapeHtml(t.proposalReason)}</p><small>Proposed by ${escapeHtml(t.proposedBy)}</small></div></section>`;
    const decisionCard = `<section class="rate-decision"><span class="eyebrow">${canApprove ? 'Your decision' : 'Next step'}</span><h4>${next}</h4><p>${instruction}</p>${contact}${decision}` +
      (t.approval ? record(t) : '') + '</section>';
    return { summary, decisionCard, anchor: t === firstPending ? ' id="pending-tariff"' : '' };
  };
  const proposal = propose && open ? '<section class="tariff-card"><h4>Propose New Tariff</h4><p class="note">Submit a revised tariff for approval.</p>' +
    form('tariffs', `<input type="hidden" name="item" value="${escapeHtml(item.id)}"><div class="tariff-fields">` +
      `<label>Amount (INR) <span class="money-field"><span aria-hidden="true">₹</span><input name="amount" placeholder="${current ? (current.amountMinor / 100).toFixed(2) : '0.00'}" inputmode="decimal" pattern="[0-9]{1,9}(\\.[0-9]{1,2})?" required></span></label>` +
      `<label>Effective from (IST) <input name="effectiveOn" type="date"${today ? ` min="${escapeHtml(today)}"` : ''} required></label></div>` +
      '<label>Reason <textarea name="reason" placeholder="Enter reason for tariff proposal…" maxlength="250" required></textarea></label>',
      'Submit proposal', true) + '</section>' : '';
  const changes = [...item.tariffs.filter(t => !t.approval && !expired(t)),
    ...item.tariffs.filter(t => t.approval && (!current || t.effectiveOn > current.effectiveOn))];
  // Keep each decision alongside its proposal. Let both columns flow below the last pair.
  const revisions = changes.map(revision);
  const last = revisions.pop();
  const passed = item.tariffs.find(expired);
  const pastNotice = passed && !firstPending && !changes.length && (!current || passed.proposedAt >= current.proposedAt)
    ? `<p class="notice">The ${amount(passed.amountMinor)} proposal for ${escapeHtml(passed.effectiveOn)} (IST) can no longer be approved. ${propose && open ? 'Submit a new proposal with a current or future date.' : 'Open the tariff history for details.'}</p>` : '';
  const activeRate = !current ? (changes.length ? '' : '<section>No tariff in effect.</section>') : changes.length
    ? `<details class="rate-evidence"><summary>Current tariff · approval details</summary>${record(current)}</details>`
    : `<section class="rate-summary"><div class="tariff-heading"><h4>Current Effective Tariff</h4>${chip('Active', 'ok')}</div>${rate(current)}${record(current)}</section>`;
  const history = item.tariffs.length ? `<details class="tariff-history"><summary>${icon('history', 15)}View History</summary>` +
    table({ caption: 'Tariff history', head: ['Amount', 'Status', 'Effective from (IST)', 'Proposed by', 'Proposal reason', 'Approved by', 'Decision reason'],
      rows: item.tariffs.map(t => [amount(t.amountMinor), tariffState(t), t.effectiveOn, t.proposedBy, t.proposalReason,
        t.approval?.by ?? '', t.approval?.reason ?? ''].map(escapeHtml)), empty: 'No tariffs proposed yet.' }) +
    `</details><button type="button" class="btn-secondary" data-export-tariffs hidden>${icon('download', 15)}Export</button>` : '';
  // Receipt photo setting: the value in effect, any pending change awaiting an independent approver, and the edit/decision forms.
  const pending = item.pendingSetting;
  const direct = item.source !== 'statewide' && (item.review?.status === 'draft' || item.review?.status === 'rejected');
  const settingEdit = propose && open && !pending ? form('items/setting', (direct ? '<span hidden data-direct-setting></span>' : '') +  `<input type="hidden" name="item" value="${escapeHtml(item.id)}">` + imageQuestion(!!item.imageAttachmentRequired) +
    '<label>Reason <textarea name="reason" maxlength="250" placeholder="Enter justification for change…" required></textarea></label>',
    direct ? 'Save setting' : 'Propose setting change') : '';
  const settingDecide = pending && open && permissions.includes('tariff.approve') ? ['approve', 'reject'].map(decision => form('items/setting/decide',
    `<input type="hidden" name="item" value="${escapeHtml(item.id)}"><input type="hidden" name="decision" value="${decision}">` + reasonField,
    decision === 'approve' ? 'Approve setting change' : 'Reject setting change')).join('') : '';
  const settingSection = `<section class="receipt-setting" data-receipt-setting><div class="tariff-heading"><h3>Receipt Photo Policy</h3><span data-image-required="${!!item.imageAttachmentRequired}">${chip(item.imageAttachmentRequired ? 'Required' : 'Not required', item.imageAttachmentRequired ? 'warn' : 'neutral')}</span></div><dl>` +
    (pending ? `<dt>Pending change</dt><dd data-image-pending="${pending.imageAttachmentRequired}">${yesNoLabel(pending.imageAttachmentRequired)} · proposed by ${escapeHtml(pending.proposedBy)} · ${escapeHtml(pending.reason)}</dd>` : '') + '</dl>' +
    `<p class="note">${direct ? 'This offering has not been approved for sale, so a change applies at once.' : extras?.team?.eoFinal ? 'A different person acting as Executive Officer must approve the change.' : 'A change needs approval by an appointed administrator other than the proposer.'} Existing orders and receipts keep the setting they were made under.</p>` +
    settingEdit + settingDecide + '</section>';
  const status = reviewOf(item).status;
  const submit = permissions.includes('catalogue.offering.submit') && (!extras?.team?.eoFinal || item.tariffs.some(t=>t.approval)) && open && item.source !== 'statewide' && ['draft', 'rejected', 'unreviewed'].includes(status)
    ? catalogueForm('offerings/submit', `<input type="hidden" name="item" value="${escapeHtml(item.id)}">` + reasonField, 'Submit for Ministry review', 'submit') : '';
  const progress = extras?.team ? offeringProgress(item,extras.team,extras.eligibility.get(item.id),current,firstPending,submit,open) : '';
  const offering = extras ? `<section class="offering"><h3>Offering &amp; Audit Status</h3><dl><dt>Category</dt><dd>${kindLabel(item.kind)}</dd></dl>${item.source === 'statewide' ? `<p>Adopted statewide definition (v${item.definitionVersion})</p>` : ''}` +
    reviewHistory(item, true) + (progress ? '' : submit) + eligibilityBlock(extras.eligibility.get(item.id)) + '</section>' : '';
  const badges = chip(institution, 'warn') + chip(kindLabel(item.kind)) +
    (extras ? chip(reviewLabel[status], status === 'approved' ? 'ok' : status === 'rejected' ? 'danger' : 'neutral') : '');
  return drawer({ id: 'ticketing-title', title: item.name, status: badges,
    body: notice + kindNotice + progress + `<div class="tariff-toolbar"><h3>Tariffs${firstPending && current ? ' (Current &amp; Pending)' : ''}</h3>${history}` +
      `<a href="${escapeHtml(itemUrl(item.id))}">${icon('refresh', 15)}Refresh</a></div>` +
      `<div class="tariff-grid">${pastNotice}${revisions.map(r => `<div class="rate-review"${r.anchor}>${r.summary}${r.decisionCard}</div>`).join('')}` +
      `<div class="rate-review"${last?.anchor ?? ''}><div class="rate-stack">${last?.summary ?? ''}` +
      `<div class="rate-followup">${activeRate}${proposal}<p>${link(itemUrl(item.id) + '/slots', 'Slots and capacity')}</p></div></div>` +
      `<div class="rate-stack">${last?.decisionCard ?? ''}<div class="rate-policies">${settingSection}${offering}</div></div></div></div>`,
    close, back: catalogueUrl, backLabel: 'Setup and catalogue' });
}
