// Phase 7 round 2: screens for emergency procurement (the temple's section in the stock ledger drawer and the District Commissioner's inbox). The services authorize each action.
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { form, hidden, input, key, reason, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import type { EmergencyPolicy, EmergencyPurchase } from './hospitality-store.ts';
import type { EmergencyProcurement } from './emergency-procurement.ts';

const e = escapeHtml;
const money = (m: number) => '₹' + (m / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
type Purchase = EmergencyPurchase & { overdue: boolean };
export type EmergencyView = { policies: EmergencyPolicy[]; purchases: Purchase[]; files: { id: string; quoteId: string; name: string }[]; can: { raise: boolean; approve: boolean; review: boolean }; personId: string };

const paper = (v: EmergencyView, p: Purchase) => {
  const files = v.files.filter(f => f.quoteId === p.id);
  const list = files.length ? `<ul class="hx-files-list" data-emergency-files>${files.map(f => `<li><a href="/temple/quotation-file/${e(f.id)}" target="_blank" rel="noopener">${e(f.name)}</a></li>`).join('')}</ul>` : '<span class="note" data-emergency-no-file>No paper attached</span>';
  const add = v.can.raise && p.status === 'pending' ? `<form class="hx-add-file" data-hx-add data-form="emergency-attach" data-hx-done="Added to the purchase." action="/v1/procurement/emergency-file"><fieldset class="receipt-image hx-files" data-hx-files data-endpoint="/v1/procurement/emergency-file" data-emergency="${e(p.id)}"><legend>Attach the bill or quotation</legend>` +
    `<div class="image-actions"><label class="btn btn-secondary file-pick">Choose photo or PDF<input type="file" accept="image/jpeg,image/png,application/pdf" multiple data-hx-file></label></div><ul class="hx-chosen" data-hx-chosen aria-live="polite"><li class="note" data-hx-none>Nothing added yet.</li></ul><p role="alert" data-hx-error></p></fieldset><button type="submit">Upload</button></form>` : '';
  return list + add;
};
export function emergencySection(v: EmergencyView) {
  const live = v.policies.find(p => p.status === 'approved'), proposed = v.policies.find(p => p.status === 'proposed');
  const state = live ? `<p data-emergency-policy="on">${chip('On under a provisional policy', 'warn')} The Executive Officer decides up to ${money(live.eoLimitMinor)}, the District Commissioner above that up to ${money(live.dcLimitMinor)}. Purchases to one supplier within ${live.splitWindowDays} days are added together. Every purchase is reviewed by another person within ${live.reviewDays} days. This is not a legal exemption: the department has not confirmed these limits.</p>`
    : `<p data-emergency-policy="off">${chip('Off', 'neutral')} No emergency policy is approved for this temple. Use the normal purchase request.</p>`;
  const propose = v.can.approve && !proposed ? form('/v1/stores/emergency/policy', 'emergency-policy-propose', hidden('requestKey', key('pol')) + input('eoLimit', 'Executive Officer can decide up to (rupees)', 'required inputmode="decimal"') + input('dcLimit', 'District Commissioner can decide up to (rupees)', 'required inputmode="decimal"') +
    input('reviewDays', 'Days allowed before the review', 'required type="number" min="0" max="60"') + input('splitWindowDays', 'Days in which purchases to one supplier are added together', 'required type="number" min="1" max="60" value="7"') + reason('Why (this stays provisional until the department confirms)'), 'Send to the District Commissioner') : '';
  const waiting = proposed ? `<p data-emergency-proposed>${chip('Waiting for the District Commissioner', 'warn')} Proposed limits ${money(proposed.eoLimitMinor)} and ${money(proposed.dcLimitMinor)}.</p>` : '';
  const raise = live && v.can.raise ? form('/v1/stores/emergency', 'emergency-raise', hidden('requestKey', key('emg')) + input('item', 'What is needed', 'required minlength="3" maxlength="120"') + input('vendor', 'Supplier', 'required minlength="3" maxlength="80"') + input('amount', 'Amount (rupees)', 'required inputmode="decimal"') + reason('Why it cannot wait (at least 10 characters)'), 'Record the emergency purchase') : '';
  const rows = v.purchases.map(p => {
    const status = p.status === 'pending' ? chip(p.route === 'dc' ? 'Waiting for the District Commissioner' : 'Waiting for the Executive Officer', 'warn') : p.status === 'rejected' ? chip('Not approved', 'danger') : p.review ? chip(p.review.finding === 'justified' ? 'Reviewed: justified' : 'Reviewed: not justified', p.review.finding === 'justified' ? 'ok' : 'danger') : p.overdue ? chip('Review overdue', 'danger') : chip('Review due ' + p.reviewDueOn, 'warn');
    const decide = p.status === 'pending' && p.route === 'eo' && v.can.approve && p.raisedBy !== v.personId ? form('/v1/stores/emergency/decide', 'emergency-decide', hidden('purchase', p.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Do not approve']]) + reason('Why'), 'Record') : '';
    const review = p.status === 'approved' && !p.review && v.can.review && ![p.raisedBy, p.decidedBy].includes(v.personId) ? form('/v1/stores/emergency/review', 'emergency-review', hidden('purchase', p.id) + select('finding', 'Finding', [['justified', 'It was justified'], ['not_justified', 'It was not justified']]) + reason('Why'), 'Record the review') : '';
    return [e(p.number), `${e(p.item)}<br><span class="note">${e(p.vendor)} · ${e(p.reason)}</span>`, money(p.amountMinor) + (p.splitSuspected ? ` <span data-emergency-split>${chip('Adds up with earlier purchases', 'warn')}</span>` : ''), status, paper(v, p) + decide + review];
  });
  return state + waiting + propose + raise + table({ caption: 'Emergency purchases', head: ['Number', 'What', 'Amount', 'Status', 'Paper and next step'], numeric: [2], rows, empty: 'No emergency purchase yet.', attrs: 'data-emergency-list' });
}
export async function emergencyMinistryPage(svc: EmergencyProcurement, session: string): Promise<{ main: Panel }> {
  const v = await svc.ministryBoard(session);
  const body = v.temples.length ? v.temples.map(t => section(t.temple, t.policies.map(p => `<p data-emergency-policy-waiting="${e(p.id)}">Proposed limits: Executive Officer ${money(p.eoLimitMinor)}, District Commissioner ${money(p.dcLimitMinor)}, review in ${p.reviewDays} days, purchases to one supplier added over ${p.splitWindowDays} days. ${e(p.reason)}</p>` +
    form('/v1/stores/emergency/policy/decide', 'emergency-policy-decide', hidden('policy', p.id) + select('decision', 'Decision', [['approve', 'Approve as a provisional policy'], ['reject', 'Do not approve']]) + reason('Why'), 'Record')).join('') +
    t.purchases.map(p => p.status === 'approved'
      ? `<p data-emergency-review-waiting="${e(p.number)}"><b>${e(p.number)}</b> ${e(p.item)} · ${e(p.vendor)} · ${money(p.amountMinor)} · approved, ${p.overdue ? chip('Review overdue', 'danger') + ' since' : 'review due by'} ${e(p.reviewDueOn)} · ${p.files} file(s) attached</p>` +
        form('/v1/stores/emergency/review', 'emergency-review', hidden('purchase', p.id) + select('finding', 'Was it justified?', [['justified', 'Justified'], ['not_justified', 'Not justified']]) + reason('Why'), 'Record the review')
      : `<p data-emergency-waiting="${e(p.number)}"><b>${e(p.number)}</b> ${e(p.item)} · ${e(p.vendor)} · ${money(p.amountMinor)}${p.splitSuspected ? ' (adds up with earlier purchases)' : ''} · ${p.files} file(s) attached · ${e(p.reason)}</p>` +
        form('/v1/stores/emergency/decide', 'emergency-decide', hidden('purchase', p.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Do not approve']]) + reason('Why'), 'Record')).join(''))).join('')
    : '<p class="work-empty" data-emergency-empty>Nothing is waiting for you.</p>';
  return { main: drawer({ id: 'page-title', title: 'Emergency purchases', subtitle: 'Policies, purchases above a temple Executive Officer limit, and approved purchases waiting for their review', close: '/ministry', back: '/ministry', backLabel: 'Ministry', body }) };
}
