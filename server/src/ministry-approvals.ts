// "Waiting for my approval" (ML-1, src/ministry-line.ts): with one Ministry officer, every Ministry decision waits in one list for the District
// Commissioner. Module requests carry their one-step Approve / Decline cards (src/module-path.ts); the other decisions link to the page that
// holds their form. Read-only aggregation of queues the services already serve; each decision is still authorized by its own service.
import { escapeHtml as e } from './drawer.ts';

export type ApprovalRow = { title: string; temple: string; kind: string; asked?: string; href: string; action: string };
export const ministryApprovalsUrl = '/ministry/approvals';

const day = (iso?: string | Date) => iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) : '';
export const askedOn = day;

export function ministryApprovalsPage(o: { name: string; scope: string; cards: string; cardCount: number; rows: ApprovalRow[]; incomplete: string[] }) {
  const total = o.cardCount + o.rows.length;
  const head = `<header class="approvals-head"><p class="eyebrow">${e(o.scope)}</p><h1>${total ? `${total} ${total === 1 ? 'thing waits' : 'things wait'} for your approval` : 'Nothing waits for your approval'}</h1>` +
    `<p>You are the only Ministry officer. Every temple request comes straight to you, and your decision is final.</p></header>`;
  const cards = o.cards ? `<section class="approvals-cards" aria-label="Module requests">${o.cards}</section>` : '';
  const table = o.rows.length ? `<section class="approvals-list" aria-label="Other decisions"><h2>Other decisions</h2><div class="table-wrap"><table class="data-table"><thead><tr><th scope="col">Request</th><th scope="col">Kind</th><th scope="col">Asked</th><th scope="col"><span class="visually-hidden">Decide</span></th></tr></thead><tbody>` +
    o.rows.map(r => `<tr data-approval-kind="${e(r.kind)}"><td><strong>${e(r.title)}</strong><br><small>${e(r.temple)}</small></td><td>${e(r.kind)}</td><td>${e(r.asked ?? '')}</td>` +
      `<td><a class="button" href="${e(r.href)}">${e(r.action)} →</a></td></tr>`).join('') + '</tbody></table></div></section>' : '';
  const empty = total ? '' : '<p class="empty">When a temple asks for something, it appears here.</p>';
  const gaps = o.incomplete.length ? `<p class="note">Could not check: ${e(o.incomplete.join(', '))}. Open those pages from the menu.</p>` : '';
  return `<div class="ministry-approvals" data-ministry-approvals="${total}">${head}${cards}${table}${empty}${gaps}</div>`;
}
