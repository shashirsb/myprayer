import { drawer, escapeHtml } from './drawer.ts';
import { serviceKinds } from './registry.ts';
import type { RegistryChange, TempleRecord, TicketingSettings } from './registry.ts';

export const registryUrl = '/ministry?module=registry';
export const entryUrl = (id: string) => registryUrl + '&entry=' + encodeURIComponent(id);
export const changeUrl = (id: string) => registryUrl + '&change=' + encodeURIComponent(id);
export const templeSettingsUrl = '/temple?area=tariff&view=settings';
const catalogueUrl = '/temple?area=tariff&view=catalogue';

const link = (url: string, label: string) => `<a data-drawer-link href="${escapeHtml(url)}">${escapeHtml(label)} ›</a>`;
const reasonField = '<label>Reason <textarea name="reason" maxlength="250" required></textarea></label>';
const form = (endpoint: string, fields: string, label: string) =>
  `<form data-drawer-form action="/v1/registry/${endpoint}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
const stateLabel: Record<string, string> = { disabled: 'Disabled', setup: 'Set-up (staff catalogue only)', live: 'Live', suspended: 'Suspended', none: 'Not registered' };
export const describeSettings = (settings: TicketingSettings) =>
  `${stateLabel[settings.state]}${settings.kinds.length ? ' · ' + settings.kinds.join(', ') : ''}`;
const allowed: Record<string, string[]> = { disabled: ['setup'], setup: ['live', 'disabled'], live: ['suspended'], suspended: ['live', 'setup', 'disabled'] };

function changeSection(change: RegistryChange, canApprove: boolean) {
  const before = change.before ? describeSettings(change.before.ticketing) : 'No registry record';
  const after = change.kind === 'onboard' ? `New temple "${change.proposed.name}" · ${describeSettings(change.proposed.ticketing)}` : describeSettings(change.proposed.ticketing);
  const status = change.status === 'pending' ? 'Awaiting approval' : 'Approved';
  const decision = change.decision ? `<dt>Approved by</dt><dd>${escapeHtml(change.decision.by)}</dd><dt>Decision reason</dt><dd>${escapeHtml(change.decision.reason)}</dd>` +
    `<dt>Authority</dt><dd>${escapeHtml(change.decision.authorityReference)}</dd>` : '';
  const approve = change.status === 'pending' && canApprove
    ? form('changes/approve', `<input type="hidden" name="change" value="${escapeHtml(change.id)}">${reasonField}`, 'Approve change') : '';
  return `<section class="registry-change"><h3>${change.kind === 'onboard' ? 'Onboarding' : 'Ticketing module'} · ${status}</h3><dl>` +
    `<dt>Before</dt><dd>${escapeHtml(before)}</dd><dt>After</dt><dd>${escapeHtml(after)}</dd>` +
    `<dt>Proposed by</dt><dd>${escapeHtml(change.proposedBy)}</dd><dt>Proposed at</dt><dd>${escapeHtml(change.proposedAt)}</dd>` +
    `<dt>Proposal reason</dt><dd>${escapeHtml(change.reason)}</dd>${decision}</dl>${approve}</section>`;
}
function facts(temple: TempleRecord) {
  return `<dl class="registry-facts"><dt>Temple ID</dt><dd><code>${escapeHtml(temple.id)}</code></dd><dt>Jurisdiction</dt><dd>${escapeHtml(temple.jurisdiction)}</dd>` +
    `<dt>State scope</dt><dd>${escapeHtml(temple.stateScope)}</dd><dt>E-ticketing</dt><dd data-ticketing-state="${escapeHtml(temple.ticketing.state)}">${escapeHtml(describeSettings(temple.ticketing))}</dd>` +
    `<dt>Record version</dt><dd>${temple.version}</dd><dt>Record origin</dt><dd>${escapeHtml(temple.origin)}</dd></dl>`;
}

export function ministryRegistryDrawer(options: {
  permissions: string[]; view: string | null; temples: TempleRecord[]; pending: RegistryChange[]; jurisdictions: string[]; scopeLabel: string;
  temple?: { temple: TempleRecord; changes: RegistryChange[] }; change?: RegistryChange;
}) {
  const { permissions, view, temples, pending, jurisdictions, scopeLabel, temple, change } = options;
  const propose = permissions.includes('registry.propose');
  const approve = permissions.includes('registry.approve');
  const close = '/ministry';
  if (change) {
    return drawer({ id: 'registry-title', title: 'Onboarding ' + change.templeId, subtitle: change.jurisdiction, close, back: registryUrl,
      body: `<dl class="registry-facts"><dt>Temple ID</dt><dd><code>${escapeHtml(change.templeId)}</code></dd></dl>` + changeSection(change, approve) });
  }
  if (temple) {
    const open = temple.changes.some(item => item.status === 'pending');
    const current = temple.temple.ticketing;
    const options = [current.state, ...allowed[current.state]].filter((value, index, all) => all.indexOf(value) === index)
      .map(value => `<option value="${value}"${value === current.state ? ' selected' : ''}>${escapeHtml(stateLabel[value])}</option>`).join('');
    const kinds = serviceKinds.map(kind => `<label class="check"><input type="checkbox" name="${kind}"${current.kinds.includes(kind) ? ' checked' : ''}> ${kind === 'darshan' ? 'Darshan' : 'Seva'}</label>`).join('');
    const proposal = propose && !open ? '<h3>Propose ticketing change</h3>' + form('changes', `<input type="hidden" name="temple" value="${escapeHtml(temple.temple.id)}">` +
      `<label>Module state <select name="state">${options}</select></label><fieldset><legend>Service types offered</legend>${kinds}</fieldset>` + reasonField, 'Submit change')
      : propose ? '<p class="note">A change is awaiting approval. A new change can be proposed after it is decided.</p>' : '';
    const history = temple.changes.length ? temple.changes.map(item => changeSection(item, approve)).join('') : '<p>No registry changes yet.</p>';
    return drawer({ id: 'registry-title', title: temple.temple.name, subtitle: `${temple.temple.jurisdiction} · ${temple.temple.stateScope}`, close, back: registryUrl,
      body: facts(temple.temple) + proposal + '<h3>Change history</h3>' + history });
  }
  if (view === 'onboard') {
    if (!propose) return null;
    const choices = jurisdictions.map(j => `<option value="${escapeHtml(j)}">${escapeHtml(j)}</option>`).join('');
    const body = form('temples', '<label>Temple ID (permanent; lower-case letters, digits and hyphens) <input name="id" maxlength="64" pattern="[a-z0-9][a-z0-9-]{1,62}[a-z0-9]" required></label>' +
      '<label>Temple name <input name="name" maxlength="120" required></label>' +
      `<label>Jurisdiction <select name="jurisdiction">${choices}</select></label>` + reasonField, 'Submit onboarding');
    return drawer({ id: 'registry-title', title: 'Onboard a temple', subtitle: scopeLabel, close, back: registryUrl, body });
  }
  if (view) return null;
  const list = temples.length ? `<ul class="links">${temples.map(t => `<li>${link(entryUrl(t.id), `${t.name} · ${describeSettings(t.ticketing)}`)}</li>`).join('')}</ul>`
    : '<p>No temples are registered in this scope.</p>';
  const waiting = pending.length ? '<h3>Onboarding awaiting approval</h3><ul class="links">' +
    pending.map(c => `<li>${link(changeUrl(c.id), `${c.proposed.name} (${c.templeId})`)}</li>`).join('') + '</ul>' : '';
  return drawer({ id: 'registry-title', title: 'Temple registry', subtitle: scopeLabel, close,
    body: (propose ? `<p>${link(registryUrl + '&view=onboard', 'Onboard a temple')}</p>` : '') + list + waiting });
}

export function templeSettingsDrawer(temple: TempleRecord, changes: RegistryChange[]) {
  const recent = changes.filter(c => c.kind === 'ticketing' || c.kind === 'onboard').slice(0, 5).map(c => changeSection(c, false)).join('');
  return drawer({ id: 'registry-title', title: 'Temple registry and modules', subtitle: temple.name, close: '/temple', back: catalogueUrl,
    body: facts(temple) + '<p class="note">Module changes are proposed and approved in the Ministry registry.</p>' +
      '<h3>Recent changes</h3>' + (recent || '<p>No registry changes yet.</p>') });
}

