// Hundi opening schedule and banking deadline (src/hundi-schedule.ts): the section on the Hundi page. The administrator proposes, the Executive Officer approves or sends back.
import { escapeHtml } from './drawer.ts';
import { chip } from './layout.ts';
import { nameOf } from './fund-ux.ts';
import type { People } from './fund-ux.ts';
import type { HundiScheduleService } from './hundi-schedule.ts';
import { defaultBankingHours, scheduleRoles, scheduleWords } from './hundi-schedule.ts';
import type { FundSetting } from './funds-store.ts';

type View = Awaited<ReturnType<HundiScheduleService['view']>>;
const e = escapeHtml;
const hidden = (name: string, value: string) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
const form = (action: string, name: string, fields: string, label: string, secondary = false) =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit"${secondary ? ' class="btn-secondary"' : ''}>${e(label)}</button><p role="alert" data-form-error></p></form>`;
const reasonField = (label = 'Reason') => `<label>${e(label)} <input name="reason" required minlength="5" maxlength="250" autocomplete="off"></label>`;
const roleWords: Record<string, string> = { 'hundi-counter': 'Hundi counter', 'hundi-administrator': 'Hundi administrator', 'asset-custodian': 'Asset custodian', accountant: 'Accountant' };
const stateChip = (s: View['rows'][number]['status']['state']) => s === 'overdue' ? chip('Overdue', 'danger') : s === 'due' ? chip('Due today', 'warn') : s === 'on_schedule' ? chip('On schedule', 'ok') : s === 'in_progress' ? chip('Opening in progress', 'neutral') : chip('Not scheduled', 'neutral');
const valueWords = (s?: FundSetting) => s?.current?.enabled ? `Every ${s.current.intervalDays} day${s.current.intervalDays === 1 ? '' : 's'}, first on ${s.current.firstDue}, ${roleWords[s.current.custodianRole ?? ''] ?? s.current.custodianRole} responsible` : 'No schedule';
const bankingWords = (s?: FundSetting | null) => s?.current ? (s.current.sameDay ? 'The same day (by the end of the day the money was received)' : `Within ${s.current.hours} hours`) : `Within ${defaultBankingHours} hours (pilot value until the department decides)`;
const history = (s?: FundSetting | null) => s?.history.length ? `<details class="fund-quiet"><summary>History</summary><ul data-schedule-history>${s.history.slice(-6).reverse().map(h => `<li>${e(h.at.slice(0, 10))} · ${e(h.what)}${h.reason ? ': ' + e(h.reason) : ''}</li>`).join('')}</ul></details>` : '';
const pendingBlock = (s: FundSetting | null | undefined, v: View, people: People, what: (s: FundSetting) => string) => {
  if (!s?.pending) return '';
  const own = s.pending.proposedBy === v.personId;
  const who = nameOf(people, s.pending.proposedBy);
  return `<p class="fund-note" data-schedule-pending>Waiting for the Executive Officer: ${e(what(s))}. Asked by ${e(who)}: ${e(s.pending.reason)}. Until it is approved the schedule in force does not change.</p>` +
    (v.can.eo && !own ? form('/v1/hundi/schedule/decide', 'schedule-approve', hidden('id', s.id) + hidden('decision', 'approve') + reasonField('Note'), 'Approve') + form('/v1/hundi/schedule/decide', 'schedule-reject', hidden('id', s.id) + hidden('decision', 'reject') + reasonField('Why send back?'), 'Send back', true) : '');
};

export function scheduleSection(v: View, people: People) {
  const rows = v.rows.map(r => {
    const s = r.setting;
    const propose = v.can.propose && !s?.pending ? `<details><summary>${s?.current?.enabled ? 'Change the schedule' : 'Propose a schedule'}</summary>` +
      form('/v1/hundi/schedule', 'schedule-propose', hidden('scope', 'hundi_schedule') + hidden('box', r.box.id) +
        '<label>Schedule <select name="enabled"><option value="yes">Opening every few days</option><option value="no">No schedule</option></select></label>' +
        '<label>Opening interval in days <input name="intervalDays" inputmode="numeric" maxlength="3" value="' + e(String(s?.current?.intervalDays ?? 30)) + '"></label>' +
        '<label>First opening due on <input name="firstDue" type="date" value="' + e(s?.current?.firstDue ?? v.today) + '" min="' + e(v.today) + '"></label>' +
        '<label>Responsible <select name="custodianRole">' + scheduleRoles.map(x => `<option value="${x}"${x === (s?.current?.custodianRole ?? 'hundi-counter') ? ' selected' : ''}>${e(roleWords[x])}</option>`).join('') + '</select></label>' + reasonField('Why?') + (v.can.eo ? '<label class="yes-no"><input type="checkbox" name="confirmOwn" value="yes" required> I am the Executive Officer. I confirm this change myself, and it is recorded as my own approval.</label>' : ''),
        v.can.eo ? 'Set the schedule' : 'Send to the Executive Officer') + '</details>' : '';
    return `<li class="fund-box" data-schedule-box="${e(r.box.code)}" data-schedule-state="${r.status.state}"><div><b>Box ${e(r.box.code)}</b><small>${e(r.box.location)}</small><small>${e(valueWords(s ?? undefined))}</small>` +
      `<span class="fund-box-state">${e(scheduleWords(r.status))}</span>${r.status.lastOpened ? `<small>Last opened on ${e(r.status.lastOpened)}</small>` : ''}</div><div class="fund-box-act">${stateChip(r.status.state)}` +
      `${pendingBlock(s, v, people, x => 'opening schedule for box ' + r.box.code)}${propose}${history(s)}</div></li>`;
  }).join('');
  const b = v.banking;
  const bankForm = v.can.propose && !b?.pending ? '<details><summary>Change the banking deadline</summary>' + form('/v1/hundi/schedule', 'banking-propose', hidden('scope', 'banking') +
    '<label>Money must be banked <select name="sameDay"><option value="no"' + (b?.current?.sameDay ? '' : ' selected') + '>Within a number of hours</option><option value="yes"' + (b?.current?.sameDay ? ' selected' : '') + '>The same day</option></select></label>' +
    '<label>Hours (24 to 720) <input name="hours" inputmode="numeric" maxlength="3" value="' + e(String(b?.current?.hours ?? defaultBankingHours)) + '"></label>' + reasonField('Why?') + (v.can.eo ? '<label class="yes-no"><input type="checkbox" name="confirmOwn" value="yes" required> I am the Executive Officer. I confirm this change myself, and it is recorded as my own approval.</label>' : ''), v.can.eo ? 'Set the deadline' : 'Send to the Executive Officer') + '</details>' : '';
  return `<section class="fund-section" data-hundi-schedule><h2>Opening schedule and banking deadline</h2>` +
    `<p class="muted">A schedule says when a box should be opened. It never opens a box by itself. The administrator proposes, the Executive Officer approves. Boxes with no approved schedule are not checked.</p>` +
    (rows ? `<ul class="fund-boxes">${rows}</ul>` : '<p class="muted">No box yet.</p>') +
    `<div data-banking-deadline><h3>Banking deadline</h3><p>${e(bankingWords(b))}</p>${pendingBlock(b, v, people, () => 'banking deadline')}${bankForm}${history(b)}</div></section>`;
}
