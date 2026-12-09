// Pre-GCP batch 6: temple staff pages of the devotee-services features (/temple/devotee/…). Every rule is enforced by the services; these
// only render what the service returned and the forms each person may use (the services refuse anything else and evidence the refusal).
import { randomBytes } from 'node:crypto';
import { escapeHtml as e, drawer as panel } from './drawer.ts';
import { chip, table } from './layout.ts';
import type { PublicTickets } from './public-tickets.ts';
import type { OfferingRevisions } from './offering-revisions.ts';
import { assistanceLabels, entitlementLabels } from './devotee-services-policy.ts';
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

export function devoteeHubPage(templeName: string) {
  const links: [string, string, string][] = [
    ['/temple/devotee/tickets', 'Online and assisted ticket bookings', 'Public bookings, group and free places, online share per slot, assisted booking for devotees who need help (M03-01, M03-04).'],
    ['/temple/devotee/revisions', 'Offering revisions and re-reviews', 'Propose a change to an approved local offering, answer a Ministry re-review request (M03-02).'],
  ];
  return panel({ id: 'page-title', title: 'Devotee services', subtitle: templeName, close: '/temple',
    body: '<p class="note">Pre-GCP batch 6 features. Each page shows which provisional rules (DS-1 … DS-12) apply.</p><ul class="link-list" data-devotee-links>' +
      links.map(([href, label, text]) => `<li><a href="${e(href)}">${e(label)}</a><br><span class="muted">${e(text)}</span></li>`).join('') + '</ul>' });
}

type Board = Awaited<ReturnType<PublicTickets['board']>>;
export function onlineBookingsPage(templeName: string, v: Board) {
  const rows = v.bookings.map(b => [`<span data-booking="${e(b.id)}">${e(b.number)}</span><br><span class="muted">${e(b.channel)}</span>`, `${e(b.offering)}<br><span class="muted">${e(b.date)} ${e(b.start)}</span>`,
    `${b.quantity}${b.free.length ? '<br><span class="muted">free: ' + e(b.free.map(f => f.category + '×' + f.count).join(', ')) + '</span>' : ''}${b.group ? '<br>' + chip('group of ' + b.group.size) : ''}`,
    money(b.amountMinor), `<span data-status="${e(b.status)}">${chip(b.status.replace(/_/g, ' '), tone[b.status] ?? 'neutral')}</span>${b.receiptNumber ? '<br>' + e(b.receiptNumber) : ''}`,
    e(b.contact), e(b.assistance.join(', ')), e(b.createdBy)]);
  const shares = table({ caption: 'Online share per slot (DS-1)', attrs: 'data-shares', head: ['Slot', 'Capacity', 'Online in use', 'Online limit'], numeric: [1, 2, 3],
    rows: v.shares.map(s => [e(s.date + ' ' + s.start), String(s.capacity), `<span data-online="${s.online}">${s.online}</span>`, String(s.limit)]), empty: 'No online bookings yet.' });
  const list = table({ caption: 'Online and assisted bookings', attrs: 'data-online-bookings', head: ['Booking', 'Offering and slot', 'Places', 'Amount', 'Status', 'Mobile', 'Assistance', 'By'],
    numeric: [2, 3], rows, empty: 'No online or assisted bookings.' });
  const assisted = '<h3>Assisted booking</h3><p class="hint">Book on behalf of a devotee who needs help. Paid places are paid at this counter; free entitlement places are issued at once.</p>' +
    staffForm('assisted-book', '/v1/ticketing/assisted/book', key('assist') + input('Slot ID', 'slot', 'required pattern="[0-9a-f-]{36}" autocomplete="off"') +
      input('Paid places', 'paid', 'type="number" min="0" max="30" value="1"') +
      v.settings.freeCategories.map(c => input('Free: ' + (entitlementLabels.find(([k]) => k === c)?.[1] ?? c), 'free.' + c, 'type="number" min="0" max="10" value="0"')).join('') +
      input('Devotee mobile', 'phone', 'required inputmode="numeric" pattern="[6-9][0-9]{9}"') +
      `<fieldset><legend>Assistance needed</legend>${assistanceLabels.filter(([k]) => v.settings.assistedNeeds.includes(k)).map(([k, l]) => `<label><input type="checkbox" name="assistance[]" value="${e(k)}"> ${e(l)}</label>`).join('')}</fieldset>`, 'Book for devotee');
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
