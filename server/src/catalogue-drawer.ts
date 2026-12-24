import { templeIdentifier, itmsIdentity } from './temple-profile.ts';
import { drawer, escapeHtml } from './drawer.ts';
import { currentSubmission, reviewOf } from './offerings.ts';
import type { Definition, DefinitionVersion, Eligibility } from './offerings.ts';
import type { TempleRecord } from './registry.ts';
import type { CatalogueItem } from './ticketing.ts';
import { chip, table } from './layout.ts';
import { configLine } from './sankalpa.ts';

const identifier = (t: TempleRecord) => templeIdentifier({ registryCode: t.registryCode, ...itmsIdentity(t) });
export const ministryCatalogueUrl = '/ministry/catalogue';
export const definitionUrl = (id: string) => ministryCatalogueUrl + '/definitions/' + encodeURIComponent(id);
export const offeringUrl = (id: string) => ministryCatalogueUrl + '/offerings/' + encodeURIComponent(id);
const link = (url: string, label: string) => `<a href="${escapeHtml(url)}">${escapeHtml(label)} ›</a>`;
const reasonField = '<label>Reason <textarea name="reason" maxlength="250" required></textarea></label>';
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
export const catalogueForm = (endpoint: string, fields: string, label: string, name: string) =>
  `<form data-drawer-form data-form="${name}" action="/v1/catalogue/${endpoint}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
export const reviewLabel: Record<string, string> = {
  draft: 'Draft (not submitted)', submitted: 'Submitted for Ministry review', approved: 'Approved by Ministry', rejected: 'Rejected by Ministry',
  unreviewed: 'Unreviewed (created before offering review)', not_required: 'Statewide definition (no local review)',
};
export const eligibilityLabel: Record<string, string> = {
  tenant_mismatch: 'Not this temple', module_not_active: 'E-ticketing is not active', kind_not_enabled: 'Service type not enabled',
  offering_not_approved: 'Offering not approved by the Ministry', definition_not_applicable: 'Statewide definition not published for this temple',
  no_effective_tariff: 'No approved tariff in effect',
};
export function eligibilityBlock(result: Eligibility | undefined) {
  if (!result) return '';
  return `<section class="eligibility" data-eligible="${result.eligible}"><h3>${result.eligible ? 'Publicly listed' : 'Not publicly listed'}</h3>` +
    (result.reasons.length ? `<ul>${result.reasons.map(r => `<li data-reason="${r}">${escapeHtml(eligibilityLabel[r] ?? r)}</li>`).join('')}</ul>` : '') + '</section>';
}
export function reviewHistory(item: CatalogueItem, compact = false) {
  const review = reviewOf(item);
  const rows = review.history.map(entry => `<li>${escapeHtml(entry.action)} · ${escapeHtml(entry.by)} · ${escapeHtml(entry.at)} · ${escapeHtml(entry.reason)}</li>`).join('');
  const history = rows ? `<ul class="review-history">${rows}</ul>` : '';
  const label = compact && review.status === 'approved' ? chip(reviewLabel[review.status], 'ok') : escapeHtml(reviewLabel[review.status]);
  return `<dl><dt>Offering</dt><dd data-review-status="${review.status}">${label}</dd></dl>` +
    (compact && history ? `<details class="review-log"><summary>Review history (${review.history.length})</summary>${history}</details>` : history);
}

// Ministry: statewide definitions (publisher) and the review queue for local offerings (reviewer). No temple tariffs are shown.
// The District Commissioner's decision on an offering's online-booking request (after the Executive Officer, or a resume asked by the EO).
const onlineRequest = (item: CatalogueItem) => {
  const po = item.pendingOnline;
  if (!po || !(po.eo || po.resume)) return '';
  const f = (decision: 'approve' | 'reject', label: string) => `<form data-drawer-form data-form="online-${decision}" action="/v1/ticketing/items/online/decide" method="post">` +
    hidden('item', item.id) + hidden('decision', decision) + reasonField + `<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
  return `<section data-online-request="${po.resume ? 'resume' : po.enable ? 'enable' : 'disable'}"><h3>Online booking request</h3><p>${po.resume ? 'Resume online booking' : po.enable ? 'Enable online booking' : 'Stop online booking'} · asked by ${escapeHtml(po.proposedBy)} · ${escapeHtml(po.reason)}` +
    (po.eo ? `<br>Approved by the Executive Officer (${escapeHtml(po.eo.by)}): ${escapeHtml(po.eo.reason)}` : '') + '</p>' + f('approve', 'Approve online booking') + f('reject', 'Reject online booking') + '</section>';
};
// The District Commissioner's decision on the sankalpa details an offering asks for (after the Executive Officer).
const sankalpaRequest = (item: CatalogueItem) => {
  const ps = item.pendingSankalpa;
  if (!ps?.eo) return '';
  const f = (decision: 'approve' | 'reject', label: string) => `<form data-drawer-form data-form="sankalpa-${decision}" action="/v1/ticketing/items/sankalpa/decide" method="post">` +
    hidden('item', item.id) + hidden('decision', decision) + reasonField + `<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
  return `<section data-sankalpa-request><h3>Sankalpa details request</h3><p>Asks for: ${escapeHtml(configLine(ps.config))} · asked by ${escapeHtml(ps.proposedBy)} · ${escapeHtml(ps.reason)}` +
    `<br>Approved by the Executive Officer (${escapeHtml(ps.eo.by)}): ${escapeHtml(ps.eo.reason)}</p>` + f('approve', 'Approve sankalpa details') + f('reject', 'Reject sankalpa details') + '</section>';
};
export function ministryCatalogueDrawer(options: {
  permissions: string[]; scopeLabel: string; view: string | null; definitions: Definition[];
  definition?: { definition: Definition; versions: DefinitionVersion[] }; queue: { item: CatalogueItem; temple: TempleRecord }[]; offering?: string | null;
}) {
  const { permissions, scopeLabel, view, definitions, definition, queue, offering } = options;
  const publisher = permissions.includes('catalogue.definition.publish');
  const reviewer = permissions.includes('catalogue.offering.review');
  const close = ministryCatalogueUrl;
  if (offering) {
    const entry = queue.find(q => q.item.id === offering);
    if (!entry || !reviewer) return null;
    const { item, temple } = entry;
    // The form names the exact submission on screen; a later resubmission makes it stale and the server refuses it.
    const submission = currentSubmission(item) ?? '';
    const decide = (decision: 'approve' | 'reject', label: string) =>
      catalogueForm('offerings/review', hidden('item', item.id) + hidden('submission', submission) + hidden('decision', decision) + reasonField, label, decision);
    return drawer({ id: 'catalogue-title', title: item.name, subtitle: `${temple.name} · ${identifier(temple)}`, close, back: ministryCatalogueUrl, backLabel: 'Catalogue',
      body: `<dl><dt>Temple</dt><dd>${escapeHtml(temple.name)} (${escapeHtml(identifier(temple))})</dd><dt>Jurisdiction</dt><dd>${escapeHtml(temple.jurisdiction)}</dd>` +
        `<dt>Service type</dt><dd>${escapeHtml(item.kind)}</dd><dt>Receipt photo</dt><dd>${item.imageAttachmentRequired ? 'Required before printing' : 'Not required'}</dd></dl>` + reviewHistory(item) +
        '<p class="note">This decision applies to this temple only. Its local prices are approved separately by the temple.</p>' +
        (reviewOf(item).status === 'submitted' ? decide('approve', 'Approve offering') + decide('reject', 'Reject offering') : '') + onlineRequest(item) + sankalpaRequest(item) });
  }
  if (definition) {
    const d = definition.definition;
    const rows = definition.versions.map(v => `<li>v${v.version} · ${escapeHtml(v.name)} · ${escapeHtml(v.publishedBy)} · ${escapeHtml(v.publishedAt)}</li>`).join('');
    const actions = publisher && d.status === 'published'
      ? '<h3>Publish a new version</h3>' + catalogueForm('definitions', hidden('definition', d.id) + `<label>Name <input name="name" maxlength="120" value="${escapeHtml(d.name)}" required></label>` + reasonField, 'Publish version', 'revise') +
        '<h3>Withdraw</h3>' + catalogueForm('definitions/withdraw', hidden('definition', d.id) + reasonField, 'Withdraw definition', 'withdraw') : '';
    return drawer({ id: 'catalogue-title', title: d.name, subtitle: `${d.code} · v${d.version} · ${d.status}`, close, back: ministryCatalogueUrl, backLabel: 'Catalogue',
      body: `<dl><dt>Code</dt><dd><code>${escapeHtml(d.code)}</code></dd><dt>Service type</dt><dd>${escapeHtml(d.kind)}</dd><dt>Status</dt><dd data-definition-status="${d.status}">${escapeHtml(d.status)}</dd></dl>` +
        `<h3>Versions</h3><ul>${rows}</ul>` + actions });
  }
  if (view === 'publish') {
    if (!publisher) return null;
    return drawer({ id: 'catalogue-title', title: 'Publish a statewide definition', subtitle: scopeLabel, close, back: ministryCatalogueUrl, backLabel: 'Catalogue',
      body: '<p class="note">A definition is common metadata. Each temple adopts it as its own offering and sets its own prices and schedules.</p>' +
        catalogueForm('definitions', '<label>Code (permanent; capitals, digits, hyphens) <input name="code" maxlength="40" pattern="[A-Z0-9][A-Z0-9\\-]{1,38}[A-Z0-9]" required></label>' +
          '<label>Name <input name="name" maxlength="120" required></label><label>Service type <select name="kind"><option value="darshan">Darshan</option><option value="seva">Seva</option></select></label>' + reasonField,
        'Publish definition', 'publish') });
  }
  if (view) return null;
  const defs = publisher ? `<section class="section"><div class="section-head"><h2>Statewide definitions</h2><a class="btn" href="${ministryCatalogueUrl}/publish">Publish a statewide definition</a></div>` +
    table({ caption: 'Statewide definitions', head: ['Code', 'Name', 'Type', 'Version', 'Status'], numeric: [3], empty: 'No statewide definitions yet.', attrs: 'data-definitions',
      rows: definitions.map(d => [`<a href="${escapeHtml(definitionUrl(d.id))}"><code>${escapeHtml(d.code)}</code></a>`, escapeHtml(d.name), escapeHtml(d.kind), 'v' + d.version,
        chip(d.status, d.status === 'published' ? 'ok' : 'neutral')]) }) + '</section>' : '';
  const pending = reviewer ? '<section class="section"><div class="section-head"><h2>Local offerings awaiting review</h2></div>' +
    table({ caption: 'Local offerings awaiting review', head: ['Offering', 'Type', 'Temple', 'Identifier'], empty: 'No offerings are awaiting review in your scope.', attrs: 'data-review-queue',
      rows: queue.map(q => [`<a href="${escapeHtml(offeringUrl(q.item.id))}">${escapeHtml(q.item.name)}</a>${q.item.pendingOnline && reviewOf(q.item).status !== 'submitted' ? ' · online booking request' : ''}${q.item.pendingSankalpa && reviewOf(q.item).status !== 'submitted' ? ' · sankalpa details request' : ''}`, escapeHtml(q.item.kind), escapeHtml(q.temple.name), `<code>${escapeHtml(identifier(q.temple))}</code>`]) }) + '</section>' : '';
  return drawer({ id: 'catalogue-title', title: 'Darshan and seva catalogue', subtitle: scopeLabel, close: '/ministry', body: defs + pending });
}
