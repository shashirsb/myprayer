// Online giving per fund (src/fund-online.ts): the section on the Funds page (administrator asks, EO approves or sends back, EO stops at once)
// and the District Commissioner's decision cards on the Ministry funds page. Forms post through drawer.js (JSON); every rule is in the service.
import { escapeHtml } from './drawer.ts';
import { chip, table } from './layout.ts';
import { nameOf } from './fund-ux.ts';
import type { People } from './fund-ux.ts';
import type { FundOnlineService } from './fund-online.ts';
import type { FundOnline } from './funds-store.ts';

type View = Awaited<ReturnType<FundOnlineService['view']>>;
const e = escapeHtml;
const hidden = (name: string, value: string) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
const form = (action: string, name: string, fields: string, label: string, secondary = false) =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit"${secondary ? ' class="btn-secondary"' : ''}>${e(label)}</button><p role="alert" data-form-error></p></form>`;
const reasonField = (label = 'Reason') => `<label>${e(label)} <input name="reason" required minlength="5" maxlength="250" autocomplete="off"></label>`;
const statusChip = (status: string, pending: View['funds'][number]['pending']) => status === 'on' ? chip('Online giving on', 'ok')
  : status === 'suspended' ? chip('Stopped by the EO', 'danger')
  : pending ? chip(pending.eo ? 'Waiting for the District Commissioner' : 'Waiting for the Executive Officer', 'warn') : chip('Counter only', 'neutral');

export function onlineSection(v: View, people: People) {
  const rows = v.funds.filter(f => f.state === 'active').map(f => {
    const act: string[] = [];
    if (v.can.propose && !f.pending) {
      if (f.status === 'off') act.push(form('/v1/funds/online', 'online-ask-on', hidden('fund', f.id) + hidden('enable', 'true') + reasonField('Why online?'), v.can.eo ? 'Turn on (goes to the DC)' : 'Ask to turn on'));
      if (f.status === 'on' && !v.can.eo) act.push(form('/v1/funds/online', 'online-ask-off', hidden('fund', f.id) + hidden('enable', 'false') + reasonField('Why stop?'), 'Ask to turn off'));
    }
    if (v.can.eo && !f.pending) {
      if (f.status === 'on') act.push(form('/v1/funds/online/suspend', 'online-suspend', hidden('fund', f.id) + reasonField('Why stop it now?'), 'Stop online giving now', true));
      if (f.status === 'suspended') act.push(form('/v1/funds/online/suspend', 'online-resume', hidden('fund', f.id) + hidden('resume', 'true') + reasonField('Why start again?'), 'Ask the DC to start again'));
    }
    if (v.can.eo && f.pending && !f.pending.eo && f.pending.proposedBy !== v.personId) {
      act.push(`<p data-online-ask><b>${f.pending.enable ? 'Wants online giving on' : 'Wants online giving off'}</b> · asked by ${e(nameOf(people, f.pending.proposedBy))}: ${e(f.pending.reason)}</p>` +
        form('/v1/funds/online/decide', 'online-eo-approve', hidden('fund', f.id) + hidden('decision', 'approve') + reasonField('Note'), 'Approve and send to the DC') +
        form('/v1/funds/online/decide', 'online-eo-reject', hidden('fund', f.id) + hidden('decision', 'reject') + reasonField('Why send back?'), 'Send back', true));
    }
    return [`<b>${e(f.name)}</b>`, statusChip(f.status, f.pending) + (f.suspended ? `<br><small>Stopped: ${e(f.suspended.reason)}</small>` : ''), act.join('') || '–'];
  });
  return `<section data-online-giving><h3>Online giving</h3><p class="fund-lead">A fund is offered to devotees on the temple website only when the temple's online booking is open and the District Commissioner has approved the fund for online giving. Every fund starts at the counter only. The Hundi administrator asks, the Executive Officer approves, the District Commissioner decides. The Executive Officer can stop one fund at once. Counter donations are never affected.</p>` +
    table({ caption: 'Online giving by fund', head: ['Fund', 'Online giving', 'Action'], rows, empty: 'No funds.', attrs: 'data-online-list' }) + '</section>';
}

// The District Commissioner's decisions (Ministry funds page): asks the Executive Officer has approved.
export function onlineDcCards(waiting: (FundOnline & { templeName?: string })[], people: People) {
  if (!waiting.length) return '';
  return `<section data-online-dc><h3>Online giving waiting for you</h3>` + waiting.map(o => {
    const p = o.pending!;
    return `<div class="job-card" data-online-request="${e(o.institution + ':' + o.fundId)}"><p><b>${e(o.templeName ?? o.institution)}</b> · fund ${e(o.fundId)} · ${p.resume ? 'start again after the EO stopped it' : p.enable ? 'turn online giving on' : 'turn online giving off'}</p>` +
      `<p>Asked by ${e(nameOf(people, p.proposedBy))}: ${e(p.reason)}${p.eo ? `<br>Executive Officer: ${e(p.eo.reason)}` : ''}</p>` +
      form('/v1/funds/online/decide', 'online-dc-approve', hidden('temple', o.institution) + hidden('fund', o.fundId) + hidden('decision', 'approve') + reasonField('Note'), 'Approve') +
      form('/v1/funds/online/decide', 'online-dc-reject', hidden('temple', o.institution) + hidden('fund', o.fundId) + hidden('decision', 'reject') + reasonField('Why send back?'), 'Send back', true) + '</div>';
  }).join('') + '</section>';
}
