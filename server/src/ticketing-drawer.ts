import { drawer, escapeHtml } from './drawer.ts';
import type { CatalogueEntry, Tariff } from './ticketing.ts';

const base = '/temple?area=tariff';
export const catalogueUrl = base + '&view=catalogue';
const itemUrl = (id: string) => catalogueUrl + '&item=' + encodeURIComponent(id);
const link = (url: string, label: string) => `<a data-drawer-link href="${escapeHtml(url)}">${escapeHtml(label)} ›</a>`;
const amount = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const reasonField = '<label>Reason <textarea name="reason" maxlength="250" required></textarea></label>';
const form = (endpoint: string, fields: string, label: string) =>
  `<form data-drawer-form action="/v1/ticketing/${endpoint}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;

export function ticketingDrawer(institution: string, permissions: string[], entries: CatalogueEntry[], view: string, id: string | null) {
  const propose = permissions.includes('tariff.propose');
  const close = '/temple';
  if (view === 'new' && propose) {
    const body = form('items', '<label>Item name <input name="name" maxlength="120" required></label>' +
      '<label>Service type <select name="kind"><option value="darshan">Darshan</option><option value="seva">Seva</option></select></label>', 'Create item');
    return drawer({ id: 'ticketing-title', title: 'New darshan or seva item', subtitle: institution, body, close, back: catalogueUrl });
  }
  if (view !== 'catalogue') return null;
  if (!id) {
    const list = entries.length ? `<ul class="links">${entries.map(item => `<li>${link(itemUrl(item.id), item.name + ' · ' + item.kind)}</li>`).join('')}</ul>`
      : '<p>No darshan or seva items yet.</p>';
    const body = (propose ? `<p>${link(base + '&view=new', 'Add item')}</p>` : '') + list + `<p>${link(base, 'Assigned permissions')}</p>`;
    return drawer({ id: 'ticketing-title', title: 'Darshan and seva catalogue', subtitle: institution, body, close });
  }

  const item = entries[0];
  if (!item) return null;
  const revision = (tariff: Tariff) => {
    const status = !tariff.approval ? 'Awaiting approval' : tariff.id === item.effectiveTariffId ? 'Effective' : 'Approved';
    const details = `<dt>Proposed by</dt><dd>${escapeHtml(tariff.proposedBy)}</dd><dt>Proposal reason</dt><dd>${escapeHtml(tariff.proposalReason)}</dd>` +
      (tariff.approval ? `<dt>Approved by</dt><dd>${escapeHtml(tariff.approval.by)}</dd><dt>Decision reason</dt><dd>${escapeHtml(tariff.approval.reason)}</dd>` : '');
    const approve = !tariff.approval && permissions.includes('tariff.approve') ? form('tariffs/approve',
      `<input type="hidden" name="tariff" value="${escapeHtml(tariff.id)}">${reasonField}`, 'Approve tariff') : '';
    return `<section class="tariff-revision"><h3>${amount(tariff.amountMinor)} · ${status}</h3><dl><dt>Effective from (IST)</dt><dd>${escapeHtml(tariff.effectiveOn)}</dd>${details}</dl>${approve}</section>`;
  };
  const proposal = propose ? '<h3>Propose tariff</h3>' + form('tariffs', `<input type="hidden" name="item" value="${escapeHtml(item.id)}">` +
    '<label>Amount (INR) <input name="amount" inputmode="decimal" pattern="[0-9]{1,9}(\\.[0-9]{1,2})?" required></label>' +
    '<label>Effective from (IST) <input name="effectiveOn" type="date" required></label>' + reasonField, 'Submit proposal') : '';
  const history = item.tariffs.length ? item.tariffs.map(revision).join('') : '<p>No tariffs proposed yet.</p>';
  return drawer({ id: 'ticketing-title', title: item.name, subtitle: `${institution} · ${item.kind}`,
    body: history + proposal, close, back: catalogueUrl });
}
