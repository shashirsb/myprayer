import { drawer, escapeHtml } from './drawer.ts';
import { ticketingRefusal } from './registry.ts';
import type { TicketingSettings } from './registry.ts';
import type { CatalogueEntry, Tariff } from './ticketing.ts';

const base = '/temple?area=tariff';
export const catalogueUrl = base + '&view=catalogue';
const itemUrl = (id: string) => catalogueUrl + '&item=' + encodeURIComponent(id);
const link = (url: string, label: string) => `<a data-drawer-link href="${escapeHtml(url)}">${escapeHtml(label)} ›</a>`;
const amount = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const reasonField = '<label>Reason <textarea name="reason" maxlength="250" required></textarea></label>';
const form = (endpoint: string, fields: string, label: string) =>
  `<form data-drawer-form action="/v1/ticketing/${endpoint}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;

const notices: Record<string, string> = {
  ticketing_not_registered: 'This temple has no registry record yet. Catalogue changes stay closed until the Ministry registry enables e-ticketing.',
  ticketing_disabled: 'E-ticketing has not been requested for this temple. Existing records stay visible; request the module from Registry and module settings.',
  ticketing_suspended: 'E-ticketing is suspended for this temple. Existing records stay visible; no changes can be made.',
  ticketing_not_configured: 'E-ticketing has been requested for this temple. Save the module setup before drafting the catalogue.',
  ticketing_retired: 'E-ticketing is retired for this temple. Existing records stay visible; no changes can be made.',
};
const kindLabel = (kind: string) => kind === 'darshan' ? 'Darshan' : 'Seva';

// settings: the temple's registry module settings; registryOn: whether a registry is wired (always, outside isolated unit wiring).
export function ticketingDrawer(institution: string, permissions: string[], entries: CatalogueEntry[], view: string, id: string | null,
  settings: TicketingSettings | null = null, registryOn = false) {
  const closed = registryOn ? ticketingRefusal(settings && { ticketing: settings }) : null;
  const kinds = registryOn ? settings?.kinds ?? [] : ['darshan', 'seva'];
  const writable = (kind?: string) => !registryOn || !ticketingRefusal(settings && { ticketing: settings }, kind);
  const propose = permissions.includes('tariff.propose');
  const close = '/temple';
  const notice = closed ? `<p class="notice" data-module-notice="${closed}">${notices[closed]}</p>` : '';
  const settingsLink = registryOn ? `<p>${link(base + '&view=settings', 'Registry and module settings')}</p>` : '';
  if (view === 'new' && propose && writable() && kinds.length) {
    const body = form('items', '<label>Item name <input name="name" maxlength="120" required></label>' +
      `<label>Service type <select name="kind">${kinds.map(kind => `<option value="${kind}">${kindLabel(kind)}</option>`).join('')}</select></label>`, 'Create item');
    return drawer({ id: 'ticketing-title', title: 'New darshan or seva item', subtitle: institution, body, close, back: catalogueUrl });
  }
  if (view !== 'catalogue') return null;
  if (!id) {
    const list = entries.length ? `<ul class="links">${entries.map(item => `<li>${link(itemUrl(item.id), item.name + ' · ' + item.kind)}</li>`).join('')}</ul>`
      : '<p>No darshan or seva items yet.</p>';
    const body = notice + (propose && !closed ? `<p>${link(base + '&view=new', 'Add item')}</p>` : '') + list + settingsLink + `<p>${link(base, 'Assigned permissions')}</p>`;
    return drawer({ id: 'ticketing-title', title: 'Darshan and seva catalogue', subtitle: institution, body, close });
  }

  const item = entries[0];
  if (!item) return null;
  const open = writable(item.kind);
  const kindNotice = !closed && !open ? `<p class="notice" data-module-notice="service_kind_not_enabled">${kindLabel(item.kind)} is not enabled for this temple. Existing tariffs stay visible; changes stay closed.</p>` : '';
  const revision = (tariff: Tariff) => {
    const status = !tariff.approval ? 'Awaiting approval' : tariff.id === item.effectiveTariffId ? 'Effective' : 'Approved';
    const details = `<dt>Proposed by</dt><dd>${escapeHtml(tariff.proposedBy)}</dd><dt>Proposal reason</dt><dd>${escapeHtml(tariff.proposalReason)}</dd>` +
      (tariff.approval ? `<dt>Approved by</dt><dd>${escapeHtml(tariff.approval.by)}</dd><dt>Decision reason</dt><dd>${escapeHtml(tariff.approval.reason)}</dd>` : '');
    const approve = !tariff.approval && open && permissions.includes('tariff.approve') ? form('tariffs/approve',
      `<input type="hidden" name="tariff" value="${escapeHtml(tariff.id)}">${reasonField}`, 'Approve tariff') : '';
    return `<section class="tariff-revision"><h3>${amount(tariff.amountMinor)} · ${status}</h3><dl><dt>Effective from (IST)</dt><dd>${escapeHtml(tariff.effectiveOn)}</dd>${details}</dl>${approve}</section>`;
  };
  const proposal = propose && open ? '<h3>Propose tariff</h3>' + form('tariffs', `<input type="hidden" name="item" value="${escapeHtml(item.id)}">` +
    '<label>Amount (INR) <input name="amount" inputmode="decimal" pattern="[0-9]{1,9}(\\.[0-9]{1,2})?" required></label>' +
    '<label>Effective from (IST) <input name="effectiveOn" type="date" required></label>' + reasonField, 'Submit proposal') : '';
  const history = item.tariffs.length ? item.tariffs.map(revision).join('') : '<p>No tariffs proposed yet.</p>';
  return drawer({ id: 'ticketing-title', title: item.name, subtitle: `${institution} · ${item.kind}`,
    body: notice + kindNotice + history + proposal, close, back: catalogueUrl });
}
