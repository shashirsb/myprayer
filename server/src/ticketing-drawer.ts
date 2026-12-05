import { drawer, escapeHtml } from './drawer.ts';
import { ticketingRefusal } from './registry.ts';
import type { TicketingSettings } from './registry.ts';
import type { CatalogueEntry, Tariff } from './ticketing.ts';
import { catalogueForm, eligibilityBlock, reviewHistory } from './catalogue-drawer.ts';
import { reviewOf } from './offerings.ts';
import { reviewLabel } from './catalogue-drawer.ts';
import { chip, table } from './layout.ts';
import { stateLabel } from './registry-drawer.ts';
import type { Definition, Eligibility } from './offerings.ts';

export const catalogueUrl = '/temple/catalogue';
export const itemUrl = (id: string) => catalogueUrl + '/items/' + encodeURIComponent(id);
const settingsUrl = '/temple/settings';
const link = (url: string, label: string) => `<a href="${escapeHtml(url)}">${escapeHtml(label)} ›</a>`;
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
export type CatalogueExtras = { eligibility: Map<string, Eligibility>; definitions: Definition[] };
export function ticketingDrawer(institution: string, permissions: string[], entries: CatalogueEntry[], view: string, id: string | null,
  settings: TicketingSettings | null = null, registryOn = false, extras?: CatalogueExtras) {
  const closed = registryOn ? ticketingRefusal(settings && { ticketing: settings }) : null;
  const kinds = registryOn ? settings?.kinds ?? [] : ['darshan', 'seva'];
  const writable = (kind?: string) => !registryOn || !ticketingRefusal(settings && { ticketing: settings }, kind);
  const propose = permissions.includes('tariff.propose');
  const close = catalogueUrl;
  const notice = closed ? `<p class="notice" data-module-notice="${closed}">${notices[closed]}</p>` : '';
  const settingsLink = registryOn ? `<p>${link(settingsUrl, 'Registry and module settings')}</p>` : '';
  if (view === 'new' && propose && writable() && kinds.length) {
    const body = form('items', '<label>Item name <input name="name" maxlength="120" required></label>' +
      `<label>Service type <select name="kind">${kinds.map(kind => `<option value="${kind}">${kindLabel(kind)}</option>`).join('')}</select></label>`, 'Create item');
    return drawer({ id: 'ticketing-title', title: 'New darshan or seva item', subtitle: institution, body, close, back: catalogueUrl, backLabel: 'Setup and catalogue' });
  }
  if (view === 'statewide' && extras) {
    const adopted = new Set(entries.map(e => e.definitionId).filter(Boolean));
    const rows = extras.definitions.map(d => {
      const adopt = propose && !adopted.has(d.id) && writable(d.kind)
        ? catalogueForm('offerings/adopt', `<input type="hidden" name="definition" value="${escapeHtml(d.id)}">`, 'Adopt for this temple', 'adopt') : '';
      return `<section class="definition"><h3>${escapeHtml(d.name)}</h3><p><code>${escapeHtml(d.code)}</code> · ${escapeHtml(kindLabel(d.kind))} · v${d.version}${adopted.has(d.id) ? ' · adopted' : ''}</p>${adopt}</section>`;
    }).join('');
    return drawer({ id: 'ticketing-title', title: 'Statewide darshan and seva definitions', subtitle: institution, close, back: catalogueUrl, backLabel: 'Setup and catalogue',
      body: '<p class="note">Adopting creates this temple\'s own offering. Its prices are set and approved by this temple.</p>' + (rows || '<p>No statewide definitions are published for this state.</p>') });
  }
  if (view !== 'catalogue') return null;
  if (!id) {
    const listed = (itemId: string) => extras?.eligibility.get(itemId)?.eligible;
    // The tariff in effect today: from the item's tariffs when loaded, else from the eligibility rule (which resolves it for listing).
    const inEffect = (item: CatalogueEntry) => item.tariffs.find(x => x.id === item.effectiveTariffId) ?? extras?.eligibility.get(item.id)?.tariff ?? null;
    const amountOf = (item: CatalogueEntry) => { const t = inEffect(item); return t ? amount(t.amountMinor) : '—'; };
    const rows = entries.map(item => {
      const review = reviewOf(item).status;
      return [`<a href="${escapeHtml(itemUrl(item.id))}">${escapeHtml(item.name)}</a>`, escapeHtml(kindLabel(item.kind)), amountOf(item),
        chip(reviewLabel[review] ?? review, review === 'approved' || review === 'not_required' ? 'ok' : review === 'rejected' ? 'danger' : review === 'submitted' ? 'warn' : 'neutral'),
        extras ? (listed(item.id) ? chip('Publicly listed', 'ok') : chip('Not listed')) : '—',
        `<a href="${escapeHtml(itemUrl(item.id) + '/slots')}">Slots</a>`];
    });
    // Setup progress from existing data only (registry state, tariffs, Ministry review and public listing); the first open step is "Next".
    const state = settings?.state ?? (registryOn ? 'none' : 'active');
    const steps: { label: string; done: boolean; text: string; href: string }[] = registryOn ? [
      { label: 'Module approved by the Ministry', done: state === 'active', text: stateLabel[state] ?? state, href: settingsUrl },
    ] : [];
    steps.push({ label: 'Items with an approved tariff in effect', done: entries.some(e => inEffect(e)), text: `${entries.filter(e => inEffect(e)).length} of ${entries.length} items`, href: catalogueUrl + '#items' });
    if (extras) steps.push({ label: 'Offerings publicly listed', done: entries.some(e => listed(e.id)), text: `${entries.filter(e => listed(e.id)).length} listed`, href: catalogueUrl + '#items' });
    steps.push({ label: 'Slots open for booking', done: false, text: 'Add IST slots to each listed offering', href: entries.find(e => listed(e.id)) ? itemUrl(entries.find(e => listed(e.id))!.id) + '/slots' : catalogueUrl + '#items' });
    const next = steps.findIndex(x => !x.done);
    const progress = `<h2 class="sr-only">Setup progress</h2><ol class="steps" data-setup-progress>${steps.map((x, i) => `<li${i === next ? ' data-step-next' : ''} data-step-done="${x.done}"><strong>${escapeHtml(x.label)}</strong>` +
      `${x.done ? chip('Done', 'ok') : i === next ? chip('Next', 'warn') : chip('Open')} <a href="${escapeHtml(x.href)}">${escapeHtml(x.text)}</a></li>`).join('')}</ol>`;
    const actions = (propose && !closed ? `<a class="btn" href="${catalogueUrl}/new">Add item</a>` : '') + (extras ? `<a class="btn btn-secondary" href="${catalogueUrl}/statewide">Statewide definitions</a>` : '');
    const body = notice + progress + `<h2 id="items">Darshan and seva items</h2>` +
      table({ caption: 'Darshan and seva items', head: ['Name', 'Type', 'Tariff in effect', 'Offering review', 'Public listing', ''], rows, numeric: [2], empty: 'No darshan or seva items yet.', attrs: 'data-catalogue-items' }) +
      settingsLink + `<p>${link('/temple/access/tariff', 'Assigned permissions')}</p>`;
    return drawer({ id: 'ticketing-title', title: 'Darshan and seva catalogue', subtitle: institution, body, close, actions });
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
  const status = reviewOf(item).status;
  const submit = permissions.includes('catalogue.offering.submit') && open && item.source !== 'statewide' && ['draft', 'rejected', 'unreviewed'].includes(status)
    ? catalogueForm('offerings/submit', `<input type="hidden" name="item" value="${escapeHtml(item.id)}">` + reasonField, 'Submit for Ministry review', 'submit') : '';
  const offering = extras ? `<section class="offering"><h3>Offering</h3>${item.source === 'statewide' ? `<p>Adopted statewide definition (v${item.definitionVersion})</p>` : ''}` +
    reviewHistory(item) + submit + eligibilityBlock(extras.eligibility.get(item.id)) + '</section>' : '';
  return drawer({ id: 'ticketing-title', title: item.name, subtitle: `${institution} · ${item.kind}`,
    // Tariffs first (the temple's own pricing decision), then the separate offering decision and its public-listing status.
    body: notice + kindNotice + '<h3>Tariffs</h3>' + history + proposal + offering +
      `<p>${link(itemUrl(item.id) + '/slots', 'Slots and capacity')}</p>`, close, back: catalogueUrl, backLabel: 'Setup and catalogue' });
}
