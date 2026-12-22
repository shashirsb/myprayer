// Moving a person from one temple to another: one record, one reference (Phase 2 round 3). The Executive Officer of the temple the person leaves
// offers (that is the release, with the date it takes effect); the Executive Officer of the temple the person joins accepts or rejects.
import { drawer, escapeHtml as e } from './drawer.ts';
import { roleLabel } from './module-milestones.ts';
import { needsCase, needsStation, needsWorkOrder, roleTemplate } from './roles.ts';
import { roleGroups } from './users-page.ts';
import type { Transfer } from './access.ts';

type Ctx = { temple: string; institution: string; items: Transfer[]; people: { id: string; name: string }[]; isEo: boolean; today: string };
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${e(value)}">`;
const confirmField = '<label>Confirm with your own password <input name="confirm" type="password" autocomplete="current-password" maxlength="256" required></label>';
const stateWords: Record<string, string> = { offered: 'Waiting for the destination', accepting: 'Being completed', completed: 'Completed', rejected: 'Rejected', withdrawn: 'Withdrawn' };
const day = (d: string) => new Date(d + 'T00:00:00+05:30').toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' });

export function transfersPage(ctx: Ctx) {
  const outgoing = ctx.items.filter(t => t.fromInstitution === ctx.institution), incoming = ctx.items.filter(t => t.toInstitution === ctx.institution);
  const card = (t: Transfer, direction: 'out' | 'in') => {
    const other = direction === 'out' ? (t.toName ?? t.toInstitution) : (t.fromName ?? t.fromInstitution);
    const actions = t.state !== 'offered' ? '' : direction === 'out'
      ? `<form data-drawer-form data-form="transfer-withdraw" action="/v1/transfers/withdraw" method="post">${hidden('transfer', t.id)}${confirmField}<button type="submit">Withdraw the offer</button><p role="alert" data-form-error></p></form>`
      : (ctx.today >= t.effectiveDate
        ? `<form data-drawer-form data-form="transfer-accept" action="/v1/transfers/decide" method="post">${hidden('transfer', t.id)}${hidden('decision', 'accept')}${confirmField}<button type="submit">Accept: they join here, and leave ${e(t.fromName ?? 'the other temple')}</button><p role="alert" data-form-error></p></form>`
        : `<p class="note">It can be accepted from ${e(day(t.effectiveDate))}.</p>`) +
        `<details class="ap-more"><summary>Reject</summary><form data-drawer-form data-form="transfer-reject" action="/v1/transfers/decide" method="post">${hidden('transfer', t.id)}${hidden('decision', 'reject')}` +
        `<label>Why <input name="note" required minlength="5" maxlength="200" autocomplete="off"></label>${confirmField}<button type="submit">Reject</button><p role="alert" data-form-error></p></form></details>`;
    return `<article class="ur-card" data-transfer="${e(t.id)}" data-transfer-state="${e(t.state)}"><p class="ur-eyebrow">${e(t.id)} · ${e(stateWords[t.state] ?? t.state)}</p>` +
      `<h3>${e(t.person)} ${direction === 'out' ? 'to' : 'from'} ${e(other)}</h3>` +
      `<p>Roles there: ${e(t.roles.map(roleLabel).join(', '))}. Effective ${e(day(t.effectiveDate))}. Reason: ${e(t.reason)}</p>` +
      `<p class="muted">Offered by the Executive Officer of ${e(t.fromName ?? t.fromInstitution)} on ${e(t.offeredAt.toISOString().slice(0, 10))}${t.decidedAt && t.state !== 'offered' ? `; ${e(stateWords[t.state]?.toLowerCase() ?? t.state)} on ${e(t.decidedAt.toISOString().slice(0, 10))}` : ''}${t.decisionNote ? `: ${e(t.decisionNote)}` : ''}.</p>${actions}</article>`;
  };
  const section = (title: string, items: Transfer[], dir: 'out' | 'in', empty: string) => `<h3>${title}</h3>` + (items.length ? items.map(t => card(t, dir)).join('') : `<p class="empty">${empty}</p>`);
  const roles = roleGroups(true).flatMap(g => g.roles).filter(r => !roleTemplate(r).some(needsStation) && !needsWorkOrder(r) && !roleTemplate(r).some(needsCase));
  const offer = ctx.isEo ? `<details class="ap-more" data-offer-transfer><summary><b>Offer a person to another temple</b></summary>` +
    `<p class="hint">You release them from this temple on the date you choose. The Executive Officer of the other temple accepts or rejects. Nothing changes until they accept, and the person keeps one identity and their history. Decision powers are not carried over: the other temple records its own order.</p>` +
    `<form data-drawer-form data-form="transfer-offer" action="/v1/transfers/offer" method="post">` +
    `<label>Person <select name="account" required>${ctx.people.map(p => `<option value="${e(p.id)}">${e(p.name)}</option>`).join('')}</select></label>` +
    `<label>The other temple's registry code (for example TR-KARNATAKA-000002) <input name="toTemple" required maxlength="60" autocomplete="off" spellcheck="false"></label>` +
    `<fieldset><legend>Roles at the other temple</legend>${roles.map(r => `<label class="check"><input type="checkbox" name="roles[]" value="${e(r)}"> ${e(roleLabel(r))}</label>`).join('')}</fieldset>` +
    `<label>Effective from <input type="date" name="effectiveDate" required min="${e(ctx.today)}" value="${e(ctx.today)}"></label>` +
    `<label>Why <input name="reason" required minlength="5" maxlength="200" autocomplete="off" placeholder="For example: posted to the other temple from 1 January"></label>${confirmField}` +
    `<button type="submit">Offer</button><p role="alert" data-form-error></p></form></details>` : '';
  return drawer({ id: 'page-title', title: 'Transfers between temples', subtitle: ctx.temple, close: '/temple/users', back: '/temple/users', backLabel: 'Users & Roles',
    body: `<p class="task-start">A transfer has one reference. The temple the person leaves offers and the temple they join accepts. Pending, completed and rejected transfers stay listed.</p>` +
      offer + section('Leaving this temple', outgoing, 'out', 'No one is being offered to another temple.') + section('Joining this temple', incoming, 'in', 'No offers are waiting for this temple.') });
}
