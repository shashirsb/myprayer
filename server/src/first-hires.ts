// Ministry staff decisions are scoped to the approving district.
import { drawer as panel, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { chip, table } from './layout.ts';
import { roleLabel } from './module-milestones.ts';
import { roleOrderFields } from './staff-view.ts';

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

export function firstHiresPage(view: View, templeName: (id: string) => string): Panel {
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
      `<h3>Waiting for you (${waiting.length})</h3>` + table({ caption: 'Staff waiting for a decision', attrs: 'data-first-hires-waiting', head, rows: rows(waiting, true),
        empty: 'Nothing is waiting. Only requests marked for Ministry review appear after Executive Officer approval.' }) +
      `<h3>Decided</h3>` + table({ caption: 'Staff decisions', attrs: 'data-first-hires-decided', head, rows: rows(view.requests.filter(r => r.state !== 'ministry'), false), empty: 'None yet.' }) });
}
