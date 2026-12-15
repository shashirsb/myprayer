// Ministry staff decisions are scoped to the approving district.
import { drawer as panel, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { chip, table } from './layout.ts';
import { roleLabel } from './module-milestones.ts';
import { roleOrderFields } from './staff-view.ts';
import { personCard } from './eticket-path.ts';
import type { People } from './eticket-path.ts';

export const firstHiresUrl = '/ministry/first-hires';
type View = {
  jurisdiction: string; me: string;
  requests: { id: string; institution: string; state: string; subject: string; name: string; contractor?: { firm: string; duties: string[] }; role: string; permissions: string[];
    station?: string; validUntil: Date; eoApprovedBy?:string; confirmedBy?:string; proposedBy: string; approvedBy?: string; rejectedBy?: string; createdAt: Date }[];
};
const e = escapeHtml;
const day = (d: Date) => new Date(d).toISOString().slice(0, 10);
const tone: Record<string, 'ok' | 'warn' | 'danger' | 'neutral'> = { approved: 'ok', ministry: 'warn', rejected: 'danger' };
const label: Record<string, string> = { ministry: 'waiting for you', approved: 'approved', rejected: 'rejected' };
const button = (action: 'approve' | 'reject', id: string, text: string, consequence: string, fields = '') =>
  `<form class="inline-form" data-drawer-form data-form="first-hire-${action}" action="/v1/roster/${action}" method="post"${action === 'reject' ? ' data-confirm' : ''}>` +
  `<input type="hidden" name="request" value="${e(id)}">${fields}<p class="consequence sr-only">${e(consequence)}</p><button type="submit"${action === 'reject' ? ' class="secondary"' : ''}>${text}</button><p role="alert" data-form-error></p></form>`;

// A waiting request as a card: who it is for, the temple, the people who asked, checked and approved it (Call), and Approve leading
// with Reject folded underneath. Same forms and endpoints as the table rows they replace.
function waitingCard(view: View, r: View['requests'][number], temple: string, people: People) {
  // Name each person by the job they did here: access administrator or Executive Officer first, never a retired role (RS-1 to RS-5).
  const retired = new Set(['temple-sponsor', 'photo-enrollment-operator', 'device-support', 'print-operator', 'donation-counter-worker']);
  const order = (role: string) => role === 'access-administrator' || role === 'executive-officer' ? 0 : 1;
  const find = (login?: string) => login ? Object.entries(people).filter(([role]) => !retired.has(role)).sort(([a], [b]) => order(a) - order(b))
    .flatMap(([role, list]) => list.map(p => ({ p, role }))).find(x => x.p.login === login) : undefined;
  const cards = [['Asked by', r.proposedBy], ['Checked by', r.confirmedBy], ['Executive Officer', r.eoApprovedBy]].map(([h, login]) => {
    const hit = find(login);
    return hit ? personCard(hit.p, hit.role, h) : login ? `<div class="person-card person-empty"><b class="person-heading">${e(h!)}</b><div class="person-row"><span class="person-avatar" aria-hidden="true">?</span><div><strong>${e(login)}</strong></div></div></div>` : '';
  }).join('');
  const decide = ![r.subject, r.proposedBy, r.confirmedBy, r.eoApprovedBy].includes(view.me)
    ? `<div class="path-act ap-act">${button('approve', r.id, 'Approve', `Gives ${r.name} the ${roleLabel(r.role)} role at ${temple}.`, roleOrderFields(r.role, r.permissions))}` +
      `<details class="decide-back"><summary>Reject instead</summary>${button('reject', r.id, 'Reject', `${r.name} does not get this role. The temple can propose again.`)}</details></div>`
    : '<p class="note">You took part in this request, so another District Commissioner decides it.</p>';
  return `<article class="ap-card eticket-path" data-ap-mine data-first-hire-card="${e(r.id)}">` +
    `<span hidden data-staff-person="${e(r.subject)}" data-first-hire="${e(r.id)}:${e(r.state)}"></span>` +
    `<header class="ap-card-head"><span class="person-avatar" aria-hidden="true">${e(r.name.split(/\s+/).slice(0, 2).map(w => w[0] ?? '').join('').toUpperCase())}</span>` +
    `<div><h4>${e(r.name)} <span class="ap-as">as ${e(roleLabel(r.role))} at ${e(temple)}</span></h4>` +
    `<p class="ap-by">${r.contractor ? 'Contractor · ' + e(r.contractor.firm) + ' · ' : ''}EO approved · ${e(find(r.eoApprovedBy)?.p.name ?? r.eoApprovedBy ?? '')} · asked ${e(day(r.createdAt))} · ends ${e(day(r.validUntil))}</p></div></header>` +
    `<p class="ap-status"><span class="ap-eyebrow" data-tone="now">Your turn</span><span class="ap-mini" data-mark="done">✓ Asked</span><span class="ap-mini" data-mark="done">✓ Checked</span><span class="ap-mini" data-mark="done">✓ EO approved</span><span class="ap-mini" data-mark="now">District</span></p>` +
    `<div class="person-grid">${cards}</div>${decide}` +
    `<details class="ap-more"><summary>More details</summary><p>Sign-in name <code>${e(r.subject)}</code>${r.station ? ' · counter or gate ' + e(r.station) : ''} · ${r.permissions.length} permissions: ${e(r.permissions.map(x => x.replaceAll('.', ' ')).join(', '))}</p></details></article>`;
}

export function firstHiresPage(view: View, templeName: (id: string) => string, people: Record<string, People> = {}): Panel {
  const waiting = view.requests.filter(r => r.state === 'ministry');
  const rows = (list: View['requests'], act: boolean) => list.map(r => [
    e(templeName(r.institution)),
    `${e(r.name)} <code>${e(r.subject)}</code>${r.contractor ? '<br>' + chip('Contractor', 'warn') + ` <span class="muted">${e(r.contractor.firm)}</span>` : ''}`,
    `${e(roleLabel(r.role))}${r.station ? ` <span class="muted">${e(r.station)}</span>` : ''}<details><summary>${r.permissions.length} permissions</summary><p>${r.permissions.map(e).join(', ')}</p></details>`,
    `${e(r.proposedBy)}<br>EO approved · ${e(r.eoApprovedBy ?? "")}<br><span class="muted">${e(day(r.createdAt))}, ends ${e(day(r.validUntil))}</span>`,
    `<span data-staff-person="${e(r.subject)}" ${r.state==='approved'?'data-ministry-approved ':''}data-first-hire="${e(r.id)}:${e(r.state)}">${chip(label[r.state] ?? r.state, tone[r.state] ?? 'neutral')}</span>${r.approvedBy ? `<br><span class="muted">by ${e(r.approvedBy)}</span>` : r.rejectedBy ? `<br><span class="muted">by ${e(r.rejectedBy)}</span>` : ''}`,
    act && r.state === 'ministry' && ![r.subject, r.proposedBy,r.confirmedBy,r.eoApprovedBy].includes(view.me)
      ? button('approve', r.id, 'Approve', `Gives ${r.name} the ${roleLabel(r.role)} role at ${templeName(r.institution)}.`, roleOrderFields(r.role, r.permissions)) + button('reject', r.id, 'Reject', `${r.name} does not get this role. The temple can propose again.`)
      : '—']);
  const head = ['Temple', 'Person', 'Role', 'Proposed by', 'State', 'Decision'];
  return panel({ id: 'page-title', title: 'Staff approvals', subtitle: 'District ' + view.jurisdiction, close: '/ministry',
    body: `<p class="note">The Executive Officer has approved these requests. Check the person, temple, role and permissions before granting access.</p>` +
      `<h3>Waiting for you (${waiting.length})</h3>` + (waiting.length ? `<div class="ap-requests" data-first-hires-waiting><p class="ap-intro">A temple's Executive Officer approved each of these and asked for your district approval. Check the person, the role and the temple, then decide.</p>${waiting.map(r => waitingCard(view, r, templeName(r.institution), people[r.institution] ?? {})).join('')}</div>`
        : table({ caption: 'Staff waiting for a decision', attrs: 'data-first-hires-waiting', head, rows: [], empty: 'Nothing is waiting. Only requests marked for Ministry review appear after Executive Officer approval.' })) +
      `<h3>Decided</h3>` + table({ caption: 'Staff decisions', attrs: 'data-first-hires-decided', head, rows: rows(view.requests.filter(r => r.state !== 'ministry'), false), empty: 'None yet.' }) });
}
