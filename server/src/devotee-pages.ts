// Pre-GCP batch 6: temple staff pages of the devotee-services features (/temple/devotee/…). Every rule is enforced by the services; these
// only render what the service returned and the forms each person may use (the services refuse anything else and evidence the refusal).
import { randomBytes } from 'node:crypto';
import { escapeHtml as e, drawer as panel } from './drawer.ts';
import { chip, table } from './layout.ts';
import type { PublicTickets } from './public-tickets.ts';
import type { OfferingRevisions } from './offering-revisions.ts';
import type { TicketClosures } from './ticket-closures.ts';
import type { TicketWaitlistService } from './ticket-waitlist.ts';
import type { QueueTokens } from './queue-tokens.ts';
import type { ReceiptTemplates } from './receipt-templates.ts';
import type { OnlineGiving } from './online-giving.ts';
import type { DonationPrints } from './donation-print.ts';
import type { GuestDocuments } from './guest-documents.ts';
import type { StayOperations } from './stay-operations.ts';
import { assistanceLabels, closureCauseLabels, entitlementLabels, languageLabels, templateKindLabels } from './devotee-services-policy.ts';
import type { RuleSource } from './rituals-policy.ts';

export const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
export const hidden = (name: string, value: string) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
export const key = (prefix: string) => hidden('requestKey', prefix + '-' + randomBytes(12).toString('base64url'));
export const staffForm = (name: string, action: string, fields: string, label: string) =>
  `<form class="inline-form" data-drawer-form data-form="${e(name)}" action="${e(action)}" method="post">${fields}<button type="submit">${e(label)}</button><p role="alert" data-form-error></p></form>`;
export const input = (label: string, name: string, attrs = '') => `<label>${e(label)} <input name="${e(name)}" ${attrs}></label>`;
export const reasonField = (label = 'Reason') => `<label>${e(label)} <input name="reason" required minlength="5" maxlength="250"></label>`;
export const ruleNote = (sources: Record<string, RuleSource>, ids: string[]) => {
  const states = ids.map(id => `${id}: ${sources[id]?.state ?? 'demo-default'}`);
  return `<p class="note" data-rule-states="${e(states.join(','))}">Rules ${e(ids.join(', '))} are provisional (${e(states.join('; '))}). Demo defaults are proposals awaiting departmental approval and are never applied in production.</p>`;
};
const tone: Record<string, 'ok' | 'warn' | 'danger' | 'neutral'> = { confirmed: 'ok', awaiting_payment: 'warn', reserving: 'neutral', failed: 'danger', expired: 'neutral', cancelled: 'neutral' };

export function devoteeHubPage(templeName: string, code: string | null = null) {
  const links: [string, string, string][] = [
    ['/temple/devotee/tickets', 'Online and assisted ticket bookings', 'Public bookings, group and free places, online share per slot, assisted booking for devotees who need help (M03-01, M03-04).'],
    ['/temple/devotee/waitlist', 'Waitlist', 'Devotees waiting for places in full slots; offers in order, assisted first (M03-04).'],
    ['/temple/devotee/queue?area=tickets', 'Counter queue tokens', 'Issue and call tokens, assisted lane first; public call-out display (M03-04, M14-01).'],
    ['/temple/devotee/templates', 'Receipt templates', 'Header and footer lines of tickets, donation receipts, room slips and coupons; preview and approval (M04-01).'],
    ['/temple/devotee/giving', 'Online giving, pledges, endowments, sponsorships', 'E-hundi and designated gifts with receipts, pledges in parts, endowments with obligations, sponsorship dates (M05-01).'],
    ['/temple/devotee/closures', 'Emergency closure', 'Close ticketing for a period with a second person\'s confirmation; slots close, holds release, paid bookings are refunded (M03-03).'],
    ['/temple/devotee/guest-documents', 'Guest identity documents', 'Attach a picture of a guest\'s identity document at check-in, stored sealed and privately; viewing needs a reason; erased after retention (M06-02).'],
    ['/temple/devotee/stay-desk', 'Arrivals, deposits and linen', 'Today\'s and overdue arrivals (late notices, no-shows), caution deposits, linen returned, deductions approved by a supervisor (M06-03).'],
    ['/temple/devotee/meal-demand', 'Meal demand and dispatch', 'Places, coupons, plans, room guests and annadana sponsorships for a day; portions sent to distribution points and acknowledged (M06-03).'],
    ['/temple/devotee/revisions', 'Offering revisions and re-reviews', 'Propose a change to an approved local offering, answer a Ministry re-review request (M03-02).'],
  ];
  return panel({ id: 'page-title', title: 'Devotee services', subtitle: templeName, close: '/temple',
    body: '<p class="note">Pre-GCP batch 6 features. Each page shows which provisional rules (DS-1 … DS-12) apply.</p><ul class="link-list" data-devotee-links>' +
      links.map(([href, label, text]) => `<li><a href="${e(href)}">${e(label)}</a><br><span class="muted">${e(text)}</span></li>`).join('') + '</ul>' +
      (code ? '<h3>Public pages of this temple</h3><ul class="link-list" data-public-links>' + [['tickets', 'Darshan and seva tickets'], ['stays', 'Stay and prasada'], ['deity-visits', 'Deity at home'], ['giving', 'Give online'],
        ['amenity-booking', 'Tonsure and vehicle services'], ['queue?area=tickets', 'Counter call-out display'], ['queue?area=amenities', 'Amenity desks call-out display']]
        .map(([p, l]) => `<li><a href="/temples/${encodeURIComponent(code)}/${p}" data-public-link="${e(p)}">${e(l)}</a></li>`).join('') + '</ul>' : '') });
}

type Board = Awaited<ReturnType<PublicTickets['board']>>;
type SlotChoice = { id: string; label: string };
type VisitOptions = Awaited<ReturnType<PublicTickets['staffSlots']>>;
function visitNotice({ message, next }: VisitOptions) {
  const links = {
    counter: '<a href="/temple/counter">Go to Counter</a>',
    tickets: '<a href="/temple/devotee/tickets">Open assisted bookings</a>',
    waitlist: '<a href="/temple/devotee/waitlist">Open waitlist</a>',
  };
  return '<p class="notice" role="status">' + e(message) + (next ? ' ' + links[next] : '') + '</p>';
}
function chooseSlot(slots: SlotChoice[]) {
  return '<label>Visit date, time and service <select name="slot" required><option value="">Choose a visit</option>' +
    slots.map(s => `<option value="${e(s.id)}">${e(s.label)}</option>`).join('') + '</select></label>';
}

export function onlineBookingsPage(templeName: string, v: Board, visits: VisitOptions) {
  const rows = v.bookings.map(b => [`<span data-booking="${e(b.id)}">${e(b.number)}</span><br><span class="muted">${e(b.channel)}</span>`, `${e(b.offering)}<br><span class="muted">${e(b.date)} ${e(b.start)}</span>`,
    `${b.quantity}${b.free.length ? '<br><span class="muted">free: ' + e(b.free.map(f => f.category + '×' + f.count).join(', ')) + '</span>' : ''}${b.group ? '<br>' + chip('group of ' + b.group.size) : ''}`,
    money(b.amountMinor), `<span data-status="${e(b.status)}">${chip(b.status.replace(/_/g, ' '), tone[b.status] ?? 'neutral')}</span>${b.receiptNumber ? '<br>' + e(b.receiptNumber) : ''}`,
    e(b.contact), e(b.assistance.join(', ')), e(b.createdBy)]);
  const shares = table({ caption: 'Online share per slot (DS-1)', attrs: 'data-shares', head: ['Slot', 'Capacity', 'Online in use', 'Online limit'], numeric: [1, 2, 3],
    rows: v.shares.map(s => [e(s.date + ' ' + s.start), String(s.capacity), `<span data-online="${s.online}">${s.online}</span>`, String(s.limit)]), empty: 'No online bookings yet.' });
  const list = table({ caption: 'Online and assisted bookings', attrs: 'data-online-bookings', head: ['Booking', 'Offering and slot', 'Places', 'Amount', 'Status', 'Mobile', 'Assistance', 'By'],
    numeric: [2, 3], rows, empty: 'No online or assisted bookings.' });
  const assisted = '<h3>Assisted booking</h3>' + (visits.message ? visitNotice(visits) : '<p class="hint">Book on behalf of a devotee who needs help. Paid places are paid at this counter; free entitlement places are issued at once.</p>' +
    staffForm('assisted-book', '/v1/ticketing/assisted/book', key('assist') + chooseSlot(visits.slots) +
      input('Paid places', 'paid', 'type="number" min="0" max="30" value="1"') +
      v.settings.freeCategories.map(c => input('Free: ' + (entitlementLabels.find(([k]) => k === c)?.[1] ?? c), 'free.' + c, 'type="number" min="0" max="10" value="0"')).join('') +
      input('Devotee mobile', 'phone', 'required inputmode="numeric" pattern="[6-9][0-9]{9}"') +
      `<fieldset><legend>Assistance needed</legend>${assistanceLabels.filter(([k]) => v.settings.assistedNeeds.includes(k)).map(([k, l]) => `<label><input type="checkbox" name="assistance[]" value="${e(k)}"> ${e(l)}</label>`).join('')}</fieldset>`, 'Book for devotee'));
  return panel({ id: 'page-title', title: 'Online and assisted bookings', subtitle: templeName, close: '/temple/devotee',
    body: ruleNote(v.sources, ['DS-1', 'DS-2', 'DS-5']) + `<form class="filters" method="get"><label>Day <input type="date" name="day"></label><button type="submit">Show</button></form>` + shares + list + assisted });
}

type RevisionView = Awaited<ReturnType<OfferingRevisions['templeView']>>;
export function revisionsPage(templeName: string, v: RevisionView) {
  const rows = v.offerings.map(o => [`<span data-offering="${e(o.id)}">${e(o.name)}</span><br><span class="muted">${e(o.kind)}${o.revisionNumber ? ' · revised by ' + e(o.revisionNumber) : ''}</span>`,
    e(o.description ?? '—'), o.durationMinutes ? String(o.durationMinutes) + ' min' : '—', chip(o.review, o.review === 'approved' ? 'ok' : 'neutral'),
    o.openRevision ? `<span data-open-revision="${e(o.openRevision)}">${chip('revision ' + o.openRevision + ' waiting', 'warn')}</span>` : '—',
    o.reReview ? `<span data-rereview="${e(o.reReview.number)}">${e(o.reReview.number)} due ${e(o.reReview.dueOn)}${o.reReview.overdue ? ' ' + chip('overdue', 'danger') : ''}</span><br><span class="muted">${e(o.reReview.reason)}</span>` : '—']);
  const offerings = table({ caption: 'Approved local offerings', attrs: 'data-revisable-offerings', head: ['Offering', 'Public description', 'Duration', 'Review', 'Revision', 'Re-review'], rows, empty: 'No local offerings.' });
  const history = table({ caption: 'Revisions', attrs: 'data-revisions', head: ['Revision', 'Offering', 'Proposed', 'Status', 'Decision'],
    rows: v.revisions.map(r => [e(r.number), e(r.before.name) + (r.before.name !== r.after.name ? ' → ' + e(r.after.name) : '') + (r.confirmOnly ? '<br>' + chip('confirmation', 'neutral') : ''),
      `${e(r.proposedBy)}<br><span class="muted">${e(r.reason)}</span>`, `<span data-revision-status="${e(r.number)}:${e(r.status)}">${chip(r.status, r.status === 'approved' ? 'ok' : r.status === 'rejected' ? 'danger' : 'warn')}</span>`,
      r.decision ? `${e(r.decision.by)}: ${e(r.decision.reason)}` : '—']), empty: 'No revisions yet.' });
  const approved = v.offerings.filter(o => o.review === 'approved' && !o.openRevision);
  const propose = v.canPropose && approved.length ? '<h3>Propose a revision</h3><p class="hint">Leave a field empty to keep it. The offering stays on sale under its approved text until an independent Ministry reviewer decides. To answer a re-review without changes, tick “confirm unchanged”.</p>' +
    staffForm('revision-propose', '/v1/catalogue/revisions/propose', key('rev') + `<label>Offering <select name="item" required>${approved.map(o => `<option value="${e(o.id)}">${e(o.name)}</option>`).join('')}</select></label>` +
      input('New name', 'name', 'minlength="3" maxlength="80"') + input('New public description', 'description', 'minlength="5" maxlength="400"') + input('New duration (minutes)', 'durationMinutes', 'type="number" min="5" max="600"') +
      '<label><input type="checkbox" name="confirm" value="yes"> Confirm unchanged (answers a re-review)</label>' + reasonField(), 'Submit revision') : '';
  return panel({ id: 'page-title', title: 'Offering revisions and re-reviews', subtitle: templeName, close: '/temple/devotee', body: ruleNote(v.sources, ['DS-3']) + offerings + history + propose });
}

type ClosureView = Awaited<ReturnType<TicketClosures['templeView']>>;
const closureTone: Record<string, 'ok' | 'warn' | 'danger' | 'neutral'> = { proposed: 'warn', confirmed: 'danger', reopening: 'warn', reopened: 'ok', withdrawn: 'neutral' };
export function closuresPage(templeName: string, v: ClosureView) {
  const act = (c: ClosureView['closures'][number]) => {
    const f: string[] = [];
    const id = hidden('closure', c.id);
    if (c.status === 'proposed' && v.canConfirm) f.push(c.proposedBy === v.personId && v.settings.closureSecondPerson ? '<p>You proposed this closure; a second person confirms it.</p>'
      : staffForm('closure-confirm', '/v1/ticketing/closures/confirm', id, 'Confirm closure'));
    if (c.status === 'proposed') f.push(staffForm('closure-withdraw', '/v1/ticketing/closures/withdraw', id + reasonField(), 'Withdraw'));
    if (c.status === 'confirmed' && !c.applied.complete) f.push(staffForm('closure-resume', '/v1/ticketing/closures/resume', id, 'Finish closing'));
    if (c.status === 'confirmed' && v.canPropose) f.push(staffForm('closure-reopen', '/v1/ticketing/closures/reopen/propose', id + reasonField('Why reopen'), 'Propose reopening'));
    if (c.status === 'reopening' && v.canConfirm) f.push(c.reopenProposedBy === v.personId && v.settings.closureSecondPerson ? '<p>You proposed reopening; a second person confirms it.</p>'
      : staffForm('closure-reopen-confirm', '/v1/ticketing/closures/reopen/confirm', id, 'Confirm reopening'));
    return f.join('');
  };
  const rows = v.closures.map(c => [`<span data-closure-number="${e(c.number)}" id="approval-${e(c.id)}">${e(c.number)}</span>`, `${e(c.from)} to ${e(c.to)}<br><span class="muted">${c.items.length ? e(c.items.map(i => v.items.find(x => x.id === i)?.name ?? i).join(', ')) : 'all offerings'}</span>`,
    `${e(closureCauseLabels.find(([k]) => k === c.cause)?.[1] ?? c.cause)}<br><span class="muted">${e(c.reason)}</span>`, `<span data-closure-status="${e(c.number)}:${e(c.status)}">${chip(c.status, closureTone[c.status] ?? 'neutral')}</span>`,
    `<span data-closure-applied="${c.applied.slots.length}:${c.applied.holdsReleased}:${c.applied.bookingsCancelled}:${c.applied.refunds.filter(r => r.refundId).length}">${c.applied.slots.length} slots closed, ${c.applied.holdsReleased} held places released, ${c.applied.bookingsCancelled} unpaid bookings cancelled, ${c.applied.refunds.filter(r => r.refundId).length} refunds requested${c.applied.refunds.some(r => r.error) ? ', ' + c.applied.refunds.filter(r => r.error).length + ' refund requests failed (' + e([...new Set(c.applied.refunds.filter(r => r.error).map(r => r.error))].join(', ')) + ')' : ''}${c.applied.reopenedSlots ? '; ' + c.applied.reopenedSlots.length + ' slots reopened' : ''}</span>`,
    `${e(c.proposedBy)}${c.confirmedBy ? ' · confirmed by ' + e(c.confirmedBy) : ''}`, act(c)]);
  const list = table({ caption: 'Closures', attrs: 'data-closures', head: ['Closure', 'Period', 'Cause', 'Status', 'Effect', 'People', 'Actions'], rows, empty: 'No closures.' });
  const propose = v.canPropose ? '<h3>Propose an emergency closure</h3><p class="hint">Whole days (IST), at most ' + v.settings.closureMaxDays + ' days. Leave offerings unticked to close all of them. ' +
    (v.settings.closureSecondPerson ? 'A second person confirms before anything changes.' : '') + '</p>' +
    staffForm('closure-propose', '/v1/ticketing/closures/propose', key('clo') + input('From', 'from', 'type="date" required') + input('To', 'to', 'type="date" required') +
      `<fieldset><legend>Offerings (none ticked = all)</legend>${v.items.map(i => `<label><input type="checkbox" name="items[]" value="${e(i.id)}"> ${e(i.name)}</label>`).join('')}</fieldset>` +
      `<label>Cause <select name="cause" required>${closureCauseLabels.map(([k, l]) => `<option value="${e(k)}">${e(l)}</option>`).join('')}</select></label>` + reasonField('Reason (staff)') +
      input('Message for devotees', 'publicMessage', 'required minlength="5" maxlength="200"'), 'Propose closure') : '';
  return panel({ id: 'page-title', title: 'Emergency closure', subtitle: templeName, close: '/temple/devotee', body: ruleNote(v.sources, ['DS-4']) + list + propose });
}

type WaitBoard = Awaited<ReturnType<TicketWaitlistService['board']>>;
export function waitlistPage(templeName: string, v: WaitBoard, visits: VisitOptions) {
  const list = table({ caption: 'Waitlist entries', attrs: 'data-waitlist', head: ['Entry', 'Offering and slot', 'Places', 'Status', 'Mobile', 'By'], numeric: [2],
    rows: v.entries.map(w => [e(w.number) + (w.assisted ? '<br>' + chip('assisted', 'neutral') : ''), `${e(w.offering)}<br><span class="muted">${e(w.date)} ${e(w.start)}</span>`, String(w.quantity),
      `<span data-waitlist-status="${e(w.number)}:${e(w.status)}">${chip(w.status, w.status === 'offered' ? 'warn' : w.status === 'booked' ? 'ok' : 'neutral')}</span>${w.offerExpiresAt ? '<br><span class="muted">offer ends ' + e(w.offerExpiresAt.slice(11, 16)) + ' UTC</span>' : ''}`,
      e(w.contact), e(w.createdBy)]), empty: 'Nobody is waiting.' });
  const add = '<h3>Add a devotee who needs assistance</h3>' + (visits.message ? visitNotice(visits)
    : '<p class="hint">Use the waitlist when the visitor needs more places than are available. If the group fits, book directly in Online and assisted bookings.</p>' +
    staffForm('waitlist-assisted', '/v1/ticketing/waitlist/assisted', key('wla') + chooseSlot(visits.slots) +
      input('Places', 'quantity', 'type="number" min="1" max="30" value="1" required') + input('Devotee mobile', 'phone', 'required inputmode="numeric" pattern="[6-9][0-9]{9}"') +
      `<fieldset><legend>Assistance needed</legend>${assistanceLabels.map(([k, l]) => `<label><input type="checkbox" name="assistance[]" value="${e(k)}"> ${e(l)}</label>`).join('')}</fieldset>`, 'Add to waitlist'));
  return panel({ id: 'page-title', title: 'Waitlist', subtitle: templeName, close: '/temple/devotee', body: list + add });
}

type QueueBoard = Awaited<ReturnType<QueueTokens['board']>>;
export function queuePage(templeName: string, v: QueueBoard) {
  const other = v.area === 'tickets' ? 'amenities' : 'tickets';
  const rows = v.tokens.map(t => [`<span data-token="${e(t.number)}">${e(t.number)}</span>`, e(t.lane) + (t.assistance?.length ? '<br><span class="muted">' + e(t.assistance.join(', ')) + '</span>' : ''),
    `<span data-token-status="${e(t.number)}:${e(t.status)}">${chip(t.status.replace('_', ' '), t.status === 'called' ? 'warn' : t.status === 'served' ? 'ok' : 'neutral')}</span>`, e(t.desk ?? '—'),
    t.status === 'called' ? staffForm('token-served', '/v1/queue/tokens/close', hidden('token', t.id) + hidden('outcome', 'served'), 'Served') + staffForm('token-noshow', '/v1/queue/tokens/close', hidden('token', t.id) + hidden('outcome', 'no_show'), 'No show') : '']);
  const list = table({ caption: `Tokens today (${v.day})`, attrs: 'data-tokens', head: ['Token', 'Lane', 'Status', 'Desk', ''], rows, empty: 'No tokens issued today.' });
  const area = hidden('area', v.area);
  const issue = '<h3>Issue a token</h3>' + staffForm('token-issue', '/v1/queue/tokens/issue', key('tok') + area +
    '<label>Lane <select name="lane"><option value="general">General</option><option value="assisted">Assisted</option></select></label>' +
    `<fieldset><legend>Assistance (assisted lane)</legend>${assistanceLabels.filter(([k]) => v.assistedNeeds.includes(k)).map(([k, l]) => `<label><input type="checkbox" name="assistance[]" value="${e(k)}"> ${e(l)}</label>`).join('')}</fieldset>`, 'Issue token');
  const call = '<h3>Call the next token</h3>' + staffForm('token-call', '/v1/queue/tokens/call', area + input('Desk', 'desk', 'required pattern="[A-Za-z0-9 \\-]{1,20}" value="Desk 1"'), 'Call next');
  return panel({ id: 'page-title', title: v.area === 'tickets' ? 'Ticket counter queue' : 'Amenity desks queue', subtitle: templeName, close: '/temple/devotee',
    body: ruleNote(v.sources, ['DS-5', 'DS-12']) + `<p>${v.priority ? 'Assisted-lane tokens are called first.' : 'Tokens are called in issue order.'} <a href="/temple/devotee/queue?area=${other}">Switch to ${other}</a></p>` + list + call + issue });
}

type TemplateView = Awaited<ReturnType<ReceiptTemplates['templeView']>>;
type TemplatePreview = Awaited<ReturnType<ReceiptTemplates['preview']>>;
const kindLabel = (k: string) => templateKindLabels.find(([x]) => x === k)?.[1] ?? k;
export function templatesPage(templeName: string, v: TemplateView) {
  const rows = v.templates.map(t => [`<a href="/temple/devotee/templates/${e(t.id)}" data-template="${e(t.label)}">${e(t.label)}</a>`, e(kindLabel(t.kind)), e(t.language),
    `<span data-template-status="${e(t.label)}:${e(t.status)}">${chip(t.status + (t.current ? ' (current)' : ''), t.current ? 'ok' : t.status === 'submitted' ? 'warn' : 'neutral')}</span>`,
    `${t.header.length} + ${t.footer.length}`, `${e(t.draftedBy)}${t.decision ? ' · ' + e(t.decision.outcome) + ' by ' + e(t.decision.by) : ''}`]);
  const list = table({ caption: 'Template versions', attrs: 'data-templates', head: ['Version', 'Slip', 'Language', 'Status', 'Header + footer lines', 'People'], rows, empty: 'No templates yet: slips print the built-in wording.' });
  const draft = v.canDraft ? `<h3>Draft a version</h3><p class="hint">One line per row, at most ${v.settings.templateMaxLines} lines each, 40 characters, Latin letters (the thermal printer prints capitals). A different person approves after previewing.</p>` +
    staffForm('template-draft', '/v1/receipts/templates/draft', key('tpl') + `<label>Slip <select name="kind">${templateKindLabels.map(([k, l]) => `<option value="${e(k)}">${e(l)}</option>`).join('')}</select></label>` +
      `<label>Language <select name="language">${languageLabels.filter(([k]) => v.settings.templateLanguages.includes(k)).map(([k, l]) => `<option value="${e(k)}"${k === 'en' ? ' selected' : ''}>${e(l)}</option>`).join('')}</select></label>` +
      '<label>Header lines <textarea name="header" rows="3" maxlength="500"></textarea></label><label>Footer lines <textarea name="footer" rows="3" maxlength="500"></textarea></label>' + reasonField(), 'Submit for approval') : '';
  return panel({ id: 'page-title', title: 'Receipt templates', subtitle: templeName, close: '/temple/devotee', body: ruleNote(v.sources, ['DS-6']) + list + draft });
}
export function templatePage(templeName: string, p: TemplatePreview, v: TemplateView) {
  const t = p.template;
  const id = hidden('template', t.id);
  const decide = t.status === 'submitted' && v.canApprove ? (t.draftedBy === v.personId && v.settings.templateIndependentApproval ? '<p>You drafted this version; a different person approves it.</p>'
    : '<h3>Decide</h3>' + staffForm('template-decide', '/v1/receipts/templates/decide', id + '<label>Decision <select name="decision"><option value="approve">Approve</option><option value="reject">Reject</option></select></label>' + reasonField(), 'Record decision')) : '';
  const withdraw = t.status === 'submitted' && v.canDraft ? staffForm('template-withdraw', '/v1/receipts/templates/withdraw', id, 'Withdraw') : '';
  return panel({ id: 'page-title', title: t.label, subtitle: `${kindLabel(t.kind)} · ${templeName}`, close: '/temple/devotee/templates',
    body: `<p>Status: <span data-template-status="${e(t.label)}:${e(t.status)}">${e(t.status)}</span> · drafted by ${e(t.draftedBy)} · ${e(t.reason)}</p>` +
      `<div class="preview-pair"><figure data-preview="template" data-bytes="${p.bytes}" data-sha="${e(p.sha256)}"><figcaption>With this version (ESC/POS ${p.bytes} bytes, sample data)</figcaption>${p.svg}</figure>` +
      `<figure data-preview="built-in"><figcaption>Built-in wording</figcaption>${p.builtInSvg}</figure></div>` + decide + withdraw });
}

type GivingView = Awaited<ReturnType<OnlineGiving['templeView']>>;
export function givingStaffPage(templeName: string, v: GivingView) {
  const intents = table({ caption: 'Online gifts', attrs: 'data-gifts', head: ['Request', 'Purpose', 'Fund', 'Amount', 'Donor', 'Status', 'Receipt'], numeric: [3],
    rows: v.intents.map(g => [e(g.number), e(g.purpose), e(g.fund), money(g.amountMinor), e(g.donorMasked), `<span data-gift-status="${e(g.number)}:${e(g.status)}">${chip(g.status.replace('_', ' '), g.status === 'paid' ? 'ok' : g.status === 'awaiting_payment' ? 'warn' : 'neutral')}</span>`, e(g.receiptNumber ?? '—')]), empty: 'No online gifts yet.' });
  const pledges = table({ caption: 'Pledges', attrs: 'data-pledges', head: ['Pledge', 'Fund', 'Total', 'Parts paid', 'Status', 'Donor'], numeric: [2],
    rows: v.pledges.map(p => [e(p.number), e(p.fund), money(p.totalMinor), `${p.schedule.filter(x => x.status === 'paid').length} of ${p.schedule.length}`, `${chip(p.status, p.status === 'completed' ? 'ok' : 'neutral')}${p.overdue ? ' ' + chip('part overdue', 'warn') : ''}`, e(p.donorMasked)]), empty: 'No pledges.' });
  const endowmentRows = v.endowments.map(x => {
    const acts: string[] = [];
    if (x.status === 'proposed' && v.canAccept) acts.push(x.proposedBy === v.personId ? '<p>You recorded this endowment; a second person accepts it.</p>' : staffForm('endowment-decide', '/v1/giving/endowments/decide', hidden('endowment', x.id) + '<label>Decision <select name="decision"><option value="accept">Accept</option><option value="reject">Reject</option></select></label>' + reasonField(), 'Record decision'));
    if (x.status === 'accepted' && v.simulator) acts.push(staffForm('endowment-pay', '/v1/giving/endowments/pay', hidden('endowment', x.id), 'Receive corpus (simulated)'));
    if (x.status === 'funded' && v.canPropose) acts.push(staffForm('endowment-perform', '/v1/giving/endowments/perform', hidden('endowment', x.id) + input('Performed on', 'on', 'type="date" required') + input('Note', 'note', 'required minlength="5" maxlength="200"'), 'Record performance'));
    return [e(x.number), money(x.corpusMinor), `${e(x.obligation.text)}<br><span class="muted">every ${e(x.obligation.every)}${x.obligation.month ? ' on ' + x.obligation.day + '/' + x.obligation.month : ' on day ' + x.obligation.day}</span>`,
      `<span data-endowment-status="${e(x.number)}:${e(x.status)}">${chip(x.status, x.status === 'funded' ? 'ok' : 'neutral')}</span>${x.receiptNumber ? '<br>' + e(x.receiptNumber) : ''}`, String(x.performances.length), acts.join('')];
  });
  const endowments = table({ caption: 'Endowments', attrs: 'data-endowments', head: ['Endowment', 'Corpus', 'Obligation', 'Status', 'Performed', ''], numeric: [1], rows: endowmentRows, empty: 'No endowments.' });
  const propose = v.canPropose && v.funds.length ? `<h3>Record an endowment</h3><p class="hint">Corpus at least ₹${v.settings.endowmentMinRupees}. A second person accepts it before the corpus is received.</p>` +
    staffForm('endowment-propose', '/v1/giving/endowments/propose', key('end') + `<label>Fund <select name="fund">${v.funds.map(f => `<option value="${e(f.id)}">${e(f.name)}</option>`).join('')}</select></label>` +
      input('Corpus (rupees)', 'corpus', `type="number" min="${v.settings.endowmentMinRupees}" required`) + input('Donor name', 'donorName', 'required minlength="2" maxlength="80"') +
      input('Obligation', 'obligation', 'required minlength="5" maxlength="200"') + '<label>Every <select name="every"><option value="year">Year</option><option value="month">Month</option></select></label>' +
      input('Day', 'day', 'type="number" min="1" max="28" required') + input('Month (yearly)', 'month', 'type="number" min="1" max="12"'), 'Record endowment') : '';
  const sponsorships = table({ caption: 'Sponsorships', attrs: 'data-sponsorships', head: ['Sponsorship', 'Kind', 'Date', 'Amount', 'Status', 'Donor'], numeric: [3],
    rows: v.sponsorships.map(x => [e(x.number), e(x.kind), e(x.on), money(x.amountMinor), `<span data-sponsorship-status="${e(x.number)}:${e(x.status)}">${chip(x.status.replace('_', ' '), x.status === 'confirmed' ? 'ok' : 'neutral')}</span>`, e(x.donorMasked)]), empty: 'No sponsorships.' });
  return panel({ id: 'page-title', title: 'Online giving', subtitle: templeName, close: '/temple/devotee', body: ruleNote(v.sources, ['DS-7']) + intents + pledges + endowments + propose + sponsorships });
}

type DonationPrintView = Awaited<ReturnType<DonationPrints['view']>>;
export function donationPrintPage(templeName: string, v: DonationPrintView) {
  const r = v.receipt;
  const rows = v.prints.map(p => [String(p.copy), `<span data-print-status="${p.copy}:${e(p.status)}">${chip(p.status.replace(/_/g, ' '), p.status === 'printed' ? 'ok' : p.status === 'uncertain' ? 'warn' : 'neutral')}</span>`,
    e(p.printerId), String(p.attempts.length), e(p.layoutVersion ?? 'built-in'), `<code>${e((p.sha256 ?? '').slice(0, 16))}</code>`, e(p.reason ?? '')]);
  const list = table({ caption: 'Prints', attrs: 'data-donation-prints', head: ['Copy', 'Status', 'Printer', 'Attempts', 'Layout', 'Bytes hash', 'Reason'], rows, empty: 'Not printed yet.' });
  const form = r.status === 'issued' ? staffForm('donation-print', '/v1/donations/print', key('dpr') + hidden('receipt', r.id) + input('Printer', 'printer', 'required pattern="[A-Za-z0-9_\\-]{1,64}"') +
    (v.next.copy > 1 ? reasonField('Why a duplicate') : ''), v.next.copy > 1 ? 'Print duplicate' : 'Print receipt') : '<p>This receipt is voided and is not printed.</p>';
  return panel({ id: 'page-title', title: 'Print donation receipt ' + r.number, subtitle: templeName, close: '/temple/donations',
    body: `<p>${e(r.fund)} · ${money(r.amountMinor)} · ${e(r.donor)}</p>` + list + `<figure data-preview="donation" data-bytes="${v.next.bytes}"><figcaption>Copy ${v.next.copy} as the 80 mm printer would print it (no QR: a donation receipt admits nobody)</figcaption>${v.next.svg}</figure>` + form });
}

type GuestDocBoard = Awaited<ReturnType<GuestDocuments['board']>>;
type GuestDocView = GuestDocBoard['documents'][number];
const docTone = (s: string) => s === 'held' ? chip('held, sealed', 'ok') : chip('erased', 'neutral');
// M06-02: guest documents of the temple (metadata only) and the attach control for one booking.
export function guestDocsPage(templeName: string, v: GuestDocBoard, booking: string | null, docType: string | null) {
  const rows = v.documents.map(d => [`<a href="/temple/devotee/guest-documents/${e(d.id)}" data-guest-doc="${e(d.bookingNumber)}">${e(d.bookingNumber)}</a>`, e(d.docType),
    `<span data-guest-doc-status="${e(d.bookingNumber)}:${e(d.status)}">${docTone(d.status)}</span>`, e(d.retainUntil), String(d.views), e(d.capturedBy)]);
  const list = table({ caption: 'Guest documents', attrs: 'data-guest-docs', head: ['Booking', 'Document', 'Status', 'Kept until', 'Views', 'Attached by'], numeric: [4], rows, empty: 'No guest documents attached.' });
  const policy = v.idPolicy;
  const pick = policy ? `<h3>Attach for a booking</h3><form method="get" action="/temple/devotee/guest-documents" class="inline-form" data-form="guest-doc-pick">` +
    '<label>Booking <select name="booking" required><option value="">Choose a stay</option>' +
    v.bookings.map(b => `<option value="${e(b.id)}"${booking === b.id ? ' selected' : ''}>${e(b.number)} · ${e(b.facility)} · ${e(b.checkIn)}</option>`).join('') +
    '</select></label>' + (v.bookings.length ? '' : '<p>Confirm a stay before attaching a document.</p>') +
    `<label>Document <select name="docType">${policy.docTypes.map(t => `<option value="${e(t)}"${t === docType ? ' selected' : ''}>${e(t)}</option>`).join('')}</select></label><button type="submit">Choose</button></form>`
    : '<p class="note" data-guest-id-pending>The guest identity rule (HX-3) has no approved version for this district, so no document can be attached.</p>';
  const upload = policy && booking && docType && /^[0-9a-f-]{36}$/.test(booking) ? `<section class="receipt-image" data-guest-doc-capture><h3>Picture of the ${e(docType)} for booking ${e(v.bookings.find(b => b.id === booking)?.number ?? 'selected')}</h3>` +
    (policy.fixture ? '<p class="note" data-fixture-only>Development: only the synthetic samples in dev/samples/guest-docs may be attached (synthetic fixture policy).</p>' : '') +
    `<div class="image-capture" data-image-capture data-upload-url="${e('/v1/accommodation/guest-documents?booking=' + encodeURIComponent(booking) + '&docType=' + encodeURIComponent(docType) + (policy.fixture ? '&sample=synthetic' : ''))}">` +
    `<div class="image-actions"><button type="button" data-image-camera>Take photo</button><label class="btn btn-secondary file-pick">Choose from files<input type="file" accept="image/jpeg,image/png" data-image-file></label>` +
    `<input type="file" accept="image/*" capture="environment" data-image-camera-fallback hidden></div>` +
    `<div class="image-live" data-image-live hidden><video data-image-video playsinline muted aria-label="Live camera preview"></video><div class="image-actions"><button type="button" data-image-shoot>Capture</button><button type="button" class="btn-secondary" data-image-cancel>Cancel</button></div></div>` +
    `<div class="image-preview" data-image-preview hidden><img data-image-preview-img alt="Preview of the picture to attach"><p data-image-preview-info></p><div class="image-actions"><button type="button" data-image-attach>Attach picture</button><button type="button" class="btn-secondary" data-image-retake>Choose another</button></div></div>` +
    `<p class="note">Up to ${v.rules.maxKb} KB. Camera details are removed; the picture is sealed and stored privately, never shown in lists, and erased ${v.rules.retentionDays} days after check-out.</p>` +
    `<p role="alert" data-image-error></p><p aria-live="polite" data-image-progress></p></div></section>` : '';
  return panel({ id: 'page-title', title: 'Guest identity documents', subtitle: templeName, close: '/temple/devotee', body: ruleNote(v.sources, ['DS-9']) + list + pick + upload });
}
// One guest document: metadata, the reason form, and (with a fresh grant) the picture, read once.
export function guestDocPage(templeName: string, d: GuestDocView, canView: boolean, grant: string | null) {
  const facts = `<dl class="facts" data-guest-doc-facts><dt>Booking</dt><dd>${e(d.bookingNumber)}</dd><dt>Document</dt><dd>${e(d.docType)}</dd><dt>Status</dt><dd>${docTone(d.status)}</dd>` +
    `<dt>Kept until</dt><dd>${e(d.retainUntil)}</dd><dt>Views</dt><dd data-views="${d.views}">${d.views}</dd><dt>Attached by</dt><dd>${e(d.capturedBy)}</dd></dl>`;
  const picture = grant && d.status === 'held' ? `<figure class="receipt-photo" data-guest-doc-image><img src="/temple/devotee/guest-documents/${e(d.id)}/image?grant=${encodeURIComponent(grant)}" alt="Guest identity document" width="${d.width}" height="${d.height}"><figcaption>Shown once; reload needs a new reason.</figcaption></figure>` : '';
  const form = canView && d.status === 'held' && !grant ? '<h3>View the picture</h3>' + staffForm('guest-doc-view', '/v1/accommodation/guest-documents/view', hidden('document', d.id) +
    '<label>Reason for viewing <input name="reason" required minlength="10" maxlength="200"></label>', 'View once') : '';
  return panel({ id: 'page-title', title: 'Guest document', subtitle: templeName, close: '/temple/devotee/guest-documents', body: facts + picture + form });
}

type DeskBoard = Awaited<ReturnType<StayOperations['deskBoard']>>;
const arrivalTone: Record<string, 'ok' | 'warn' | 'danger' | 'neutral'> = { expected: 'neutral', late: 'warn', late_notified: 'ok', overdue: 'danger' };
// M06-03: the desk's arrivals (late, overdue → no-show through cancellation) and deposits with linen.
export function stayDeskPage(templeName: string, v: DeskBoard) {
  const arrivals = table({ caption: `Arrivals up to ${v.day}`, attrs: 'data-arrivals', head: ['Booking', 'Room', 'Dates', 'State', ''], rows: v.arrivals.map(a => [
    `<span data-arrival="${e(a.number)}">${e(a.number)}</span>`, `${e(a.roomType)}<br><span class="muted">${a.rooms} room(s), ${a.guests} guest(s)</span>`, `${e(a.checkIn)} → ${e(a.checkOut)}`,
    `<span data-arrival-state="${e(a.number)}:${e(a.state)}">${chip(a.state.replace('_', ' '), arrivalTone[a.state])}</span>${a.lateBy ? '<br><span class="muted">arriving by ' + e(a.lateBy) + '</span>' : ''}`,
    (v.can.collect ? staffForm('deposit-collect', '/v1/accommodation/deposits/collect', key('dep') + hidden('booking', a.id) + '<label>Deposit <select name="mode"><option value="cash">Cash</option><option value="upi">UPI</option></select></label>' + input('UPI reference', 'reference', 'pattern="[A-Za-z0-9\\/\\-]{4,40}"'), 'Take deposit') : '') +
    (a.state === 'overdue' && v.can.cancel ? staffForm('no-show', '/v1/accommodation/bookings/cancel', hidden('booking', a.id) + hidden('reason', 'Guest did not arrive (no-show)'), 'Mark no-show') : '')]),
    empty: 'No arrivals due.' });
  const deposits = table({ caption: 'Caution deposits', attrs: 'data-deposits', head: ['Booking', 'Deposit', 'Linen', 'Status', ''], numeric: [1], rows: v.deposits.map(d => [
    `<span id="approval-${e(d.id)}">${e(d.bookingNumber)}</span>`, money(d.amountMinor) + '<br><span class="muted">' + e(d.mode) + '</span>', `${d.linenIssued} issued${d.checkout ? ', ' + d.checkout.linenReturned + ' returned' : ''}`,
    `<span data-deposit-status="${e(d.bookingNumber)}:${e(d.status)}">${chip(d.status.replace('_', ' '), d.status === 'deduction_pending' ? 'warn' : d.status === 'held' ? 'neutral' : 'ok')}</span>` +
      (d.checkout && (d.checkout.linenLostMinor || d.checkout.damageMinor) ? `<br><span class="muted">deduction ${money(d.checkout.linenLostMinor + d.checkout.damageMinor)}</span>` : '') + (d.refundMinor !== null ? `<br><span class="muted">refunded ${money(d.refundMinor)}</span>` : ''),
    d.status === 'held' && v.can.checkout ? staffForm('deposit-checkout', '/v1/accommodation/deposits/checkout', hidden('booking', d.booking) + input('Linen returned', 'linenReturned', `type="number" min="0" max="${d.linenIssued}" value="${d.linenIssued}" required`) +
      input('Damage (rupees)', 'damage', 'type="number" min="0" step="0.01"') + input('Note', 'note', 'maxlength="200"'), 'Record check-out')
    : d.status === 'deduction_pending' && v.can.decide && v.decidable.includes(d.id) ? staffForm('deposit-decide', '/v1/accommodation/deposits/decide', hidden('deposit', d.id) + '<label>Decision <select name="decision"><option value="approve">Approve deduction</option><option value="reject">Refund in full</option></select></label>' + input('Note', 'note', 'required minlength="5" maxlength="200"'), 'Decide') : '']),
    empty: 'No deposits taken.' });
  const rules = `<p class="hint">Deposit ${money(v.rules.depositRupees * 100)} per room; ${v.rules.linenSetsPerRoom} linen set(s) per room; ${money(v.rules.linenLossRupees * 100)} per set not returned; deductions ${v.rules.approval ? 'need a supervisor other than the person who recorded them' : 'are applied at once'}. Arrivals after ${'18:00'} IST show as late.</p>`;
  return panel({ id: 'page-title', title: 'Arrivals, deposits and linen', subtitle: templeName, close: '/temple/devotee', body: ruleNote(v.sources, ['DS-10']) + rules + arrivals + deposits });
}
type MealBoard = Awaited<ReturnType<StayOperations['mealBoard']>>;
export function mealDemandPage(templeName: string, v: MealBoard) {
  const slots = table({ caption: `Meal demand on ${v.day}`, attrs: 'data-meal-demand', head: ['Service', 'Places', 'Reserved', 'Served', 'Planned', 'Dispatched', 'Received'], numeric: [1, 2, 3, 4, 5, 6],
    rows: v.slots.map(s => [`<span data-demand="${e(s.offering)}">${e(s.offering)}</span><br><span class="muted">${e(s.window)}</span>`, String(s.capacity), String(s.reserved), String(s.served), s.planned === null ? '—' : String(s.planned), String(s.dispatched), String(s.received)]),
    empty: 'No service slots on this day.' });
  const sponsors = `<p data-room-guests="${v.roomGuests}">Room guests staying this night: ${v.roomGuests}.</p>` + (v.sponsorships.length ? `<ul data-meal-sponsors>${v.sponsorships.map(s => `<li>Annadana sponsored by ${e(s.donor)} (${money(s.amountMinor)}, ${e(s.number)})</li>`).join('')}</ul>` : '<p class="muted">No annadana sponsorship for this day.</p>');
  const dispatches = table({ caption: 'Dispatches to distribution points', attrs: 'data-dispatches', head: ['Number', 'Service', 'Point', 'Portions', 'Status', ''], numeric: [3], rows: v.dispatches.map(d => [
    e(d.number), e(d.offering), e(d.point), String(d.portions),
    `<span data-dispatch-status="${e(d.number)}:${e(d.status)}">${chip(d.status, d.status === 'discrepancy' ? 'danger' : d.status === 'received' ? 'ok' : 'warn')}</span>${d.ack ? '<br><span class="muted">received ' + d.ack.received + ' by ' + e(d.ack.by) + '</span>' : ''}`,
    d.status === 'sent' && v.can.acknowledge ? staffForm('dispatch-ack', '/v1/prasada/dispatches/acknowledge', hidden('dispatch', d.id) + input('Portions received', 'received', `type="number" min="0" value="${d.portions}" required`) + input('Note (if different)', 'note', 'maxlength="200"'), 'Acknowledge') : '']),
    empty: 'Nothing dispatched.' });
  const send = v.can.dispatch && v.slots.length ? '<h3>Send portions</h3>' + staffForm('dispatch-send', '/v1/prasada/dispatches', key('mds') + `<label>Service <select name="slot">${v.slots.map(s => `<option value="${e(s.slot)}">${e(s.offering + ' ' + s.window)}</option>`).join('')}</select></label>` +
    input('Distribution point', 'point', 'required maxlength="60"') + input('Portions', 'portions', `type="number" min="1" max="${v.rules.maxPortions}" required`), 'Dispatch') : '';
  return panel({ id: 'page-title', title: 'Meal demand and dispatch', subtitle: templeName, close: '/temple/devotee', body: ruleNote(v.sources, ['DS-11']) + slots + sponsors + dispatches + send });
}
