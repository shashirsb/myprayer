// Temple particulars page (G11): the current record, the two downloadable documents, the open amendment (current and proposed side by side with
// the decision buttons), the request form and the version history. Rendered for the Executive Officer (/temple/profile) and for the District
// Commissioner (/ministry/registry/profile/<temple>).
import { drawer, escapeHtml } from './drawer.ts';
import { amendmentCurrent, amendmentFieldRules, timingsText } from './registry.ts';
import type { AmendmentFields, RegistryChange, TempleRecord } from './registry.ts';
import { chip } from './layout.ts';

export const templeProfileUrl = '/temple/profile';
export const ministryProfileUrl = (id: string) => '/ministry/registry/profile/' + encodeURIComponent(id);
const e = escapeHtml;
const documentUrl = (kind: 'acknowledgement' | 'eo-appointment', id: string) => `/v1/registry/documents/${kind}?temple=${encodeURIComponent(id)}`;
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${e(value)}">`;
const reasonField = '<label>Reason <textarea name="reason" maxlength="250" required></textarea></label>';
const form = (endpoint: string, fields: string, label: string, name: string) =>
  `<form data-drawer-form data-form="${name}" action="/v1/registry/${endpoint}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
const shown = (key: keyof AmendmentFields, v: unknown) => key === 'timings' ? (v as { session: string; open: string; close: string }[] | undefined)?.map(t => `${t.session} ${t.open}–${t.close}`).join('; ') || 'None'
  : v === null || v === undefined || v === '' ? 'None' : String(v);
const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) + ' IST';
const status = { pending: ['Waiting for decision', 'warn'], approved: ['Approved and applied', 'ok'], rejected: ['Rejected, nothing changed', 'danger'], withdrawn: ['Withdrawn', 'neutral'],
  returned: ['Returned for correction, nothing changed', 'warn'] } as const;

const fieldKeys = Object.keys(amendmentFieldRules) as (keyof AmendmentFields)[];
function side(change: RegistryChange) {
  const keys = Object.keys(change.proposed.amendment ?? {}) as (keyof AmendmentFields)[];
  const rows = keys.map(k => `<tr><th scope="row">${e(amendmentFieldRules[k].label)}</th><td data-amend-current="${k}">${e(shown(k, change.before?.amendment?.[k]))}</td>` +
    `<td data-amend-proposed="${k}"><strong>${e(shown(k, change.proposed.amendment?.[k]))}</strong></td><td><small>${e(amendmentFieldRules[k].rule)}</small></td></tr>`).join('');
  return `<table class="data-table amend-side"><caption class="sr-only">Current and proposed values</caption><thead><tr><th>Field</th><th>Current</th><th>Proposed</th><th>Who decides</th></tr></thead><tbody>${rows}</tbody></table>`;
}
function changeCard(c: RegistryChange, v: { decide: boolean; withdraw: boolean }) {
  const [label, tone] = status[c.status];
  const decided = c.decision ? `<p data-amend-decision>${e(c.decision.outcome === 'returned' ? 'Returned' : c.decision.outcome[0].toUpperCase() + c.decision.outcome.slice(1))} by <strong>${e(c.decision.by)}</strong>, ${e(when(c.decision.at))}. ` +
    `Reason: ${e(c.decision.reason)}${c.decision.authorityReference ? ` (authority ${e(c.decision.authorityReference)})` : ''}</p>` : '';
  const controls = c.status !== 'pending' ? '' :
    (v.decide ? form('changes/approve', hidden('change', c.id) + hidden('back', 'profile') + reasonField, 'Approve and apply', 'amend-approve') +
      form('changes/reject', hidden('change', c.id) + hidden('back', 'profile') + reasonField, 'Reject', 'amend-reject') +
      form('amendments/return', hidden('change', c.id) + hidden('back', 'profile') + reasonField, 'Return for correction', 'amend-return') : '') +
    (v.withdraw ? form('changes/withdraw', hidden('change', c.id) + hidden('back', 'profile') + reasonField, 'Withdraw this request', 'amend-withdraw') : '');
  return `<section class="registry-change" data-amend-change="${c.id}" data-change-status="${c.status}"><h3>Change of temple details · ${chip(label, tone)}</h3>` +
    `<p>Asked by <strong>${e(c.proposedBy)}</strong>, ${e(when(c.proposedAt))}. Reason: ${e(c.reason)}</p>${side(c)}${decided}${controls}</section>`;
}
function requestForm(t: TempleRecord, ministry: boolean) {
  const cur = amendmentCurrent(t), profiled = !!t.temple_id;
  const input = (k: keyof AmendmentFields, extra = '') => `<label>${e(amendmentFieldRules[k].label)} <input name="${k}" value="${e(shown(k, cur[k]) === 'None' ? '' : String(cur[k] ?? ''))}"${extra}>` +
    `<small class="field-hint">${e(amendmentFieldRules[k].rule)}</small></label>`;
  const fields = input('name', ' maxlength="120"') + (profiled ? input('official_kn', ' maxlength="160" lang="kn"') + input('address_verified', ' maxlength="500"') + input('taluk') + input('revenue_village') +
    input('pincode', ' inputmode="numeric" maxlength="6"') + input('landline', ' type="tel" maxlength="40"') + input('muzrai_grade') +
    `<label>${e(amendmentFieldRules.timings.label)} (one session | opening HH:MM | closing HH:MM per line)<textarea name="timings">${e(timingsText(cur.timings))}</textarea><small class="field-hint">${e(amendmentFieldRules.timings.rule)}</small></label>` +
    input('itms', ' pattern="TM[0-9]{6}"') : '');
  return `<details data-amend-form open><summary>${ministry ? 'Start a correction' : 'Ask to change these details'}</summary><p class="hint">Change only what is wrong; fields you leave as they are stay as they are. ` +
    'The District Commissioner reads your request next to the current record and decides it. Nothing changes until he approves. The internal temple ID and the registry code can never be changed.</p>' +
    form('amendments', hidden('temple', t.id) + fields + reasonField, ministry ? 'Propose correction' : 'Send for approval', 'amend-propose') + '</details>';
}
function versions(t: TempleRecord) {
  const list = (t.amendments ?? []).slice().reverse();
  if (!list.length) return '<p data-amend-versions-empty>This record has not been amended since the temple was registered.</p>';
  return '<ol class="amend-versions" data-amend-versions>' + list.map(a => {
    const keys = Object.keys(a.next) as (keyof AmendmentFields)[];
    return `<li data-amend-version="${a.version}"><strong>Record version ${a.version}</strong> · ${e(when(a.at))}<br>Asked by ${e(a.proposedBy)}, approved by ${e(a.approvedBy)}. Reason: ${e(a.reason)}` +
      `<table class="data-table"><thead><tr><th>Field</th><th>Before this change</th><th>After</th></tr></thead><tbody>${keys.map(k =>
        `<tr><th scope="row">${e(amendmentFieldRules[k].label)}</th><td>${e(shown(k, a.previous[k]))}</td><td>${e(shown(k, a.next[k]))}</td></tr>`).join('')}</tbody></table></li>`;
  }).join('') + '</ol>';
}
function record(t: TempleRecord) {
  const cur = amendmentCurrent(t), rows = fieldKeys.filter(k => cur[k] !== undefined).map(k =>
    `<dt>${e(amendmentFieldRules[k].label)}</dt><dd data-profile-field="${k}">${e(shown(k, cur[k]))}</dd>`).join('');
  return `<dl class="registry-facts"><dt>Temple ID</dt><dd><code>${e(t.temple_id ?? '—')}</code></dd><dt>Registry code</dt><dd><code>${e(t.registryCode)}</code></dd>` +
    `<dt>District office</dt><dd>${e(t.jurisdiction)}</dd><dt>Record version</dt><dd data-record-version>${t.version}</dd>${rows}</dl>`;
}
export function templeProfileDrawer(options: { temple: TempleRecord; changes: RegistryChange[]; mode: 'temple' | 'ministry'; canRequest: boolean; canDecide: boolean; personId: string; hasOfficer?: boolean }) {
  const { temple: t, changes, mode, canRequest, canDecide, personId } = options;
  const amendments = changes.filter(c => c.kind === 'amendment');
  const open = amendments.find(c => c.status === 'pending');
  const mine = (c: RegistryChange) => c.proposedBy === personId;
  const docs = `<section class="profile-documents"><h3>Documents</h3><p>Records the system generated from the approved registry. They are not statutory certificates; each carries a verification reference.</p><ul>` +
    `<li><a data-download="acknowledgement" href="${documentUrl('acknowledgement', t.id)}">Temple registration acknowledgement (PDF)</a></li>` +
    (t.firstOfficer ? `<li><a data-download="eo-appointment" href="${documentUrl('eo-appointment', t.id)}">Executive Officer appointment record (PDF)</a></li>` : '<li>The Executive Officer appointment record is available once an Executive Officer is appointed.</li>') + '</ul></section>';
  const logo = `<p><img data-profile-logo src="/v1/registry/logo?temple=${encodeURIComponent(t.id)}" alt="Logo of ${e(t.name)}" width="96" height="96" style="object-fit:contain;border:1px solid #1a1a1a;border-radius:8px;padding:4px;background:#fff"></p>`;
  const pendingSection = `<section><h3>${open ? 'Change waiting for a decision' : 'Change these details'}</h3>` +
    (open ? changeCard(open, { decide: canDecide, withdraw: mine(open) }) + (canDecide && mine(open) ? '<p class="hint">You started this correction yourself. Approving it is a separate step, recorded in the audit.</p>' : '')
      : canRequest ? requestForm(t, mode === 'ministry') : '<p>Only the temple\'s Executive Officer or the District Commissioner can ask for a change.</p>') + '</section>';
  const identityLink = mode === 'temple' ? '<p><a data-identity-link href="/temple/modules">Temple logo, deities and shrines: publish or change them on the Modules page (bottom of the page)</a></p>' : `<p><a data-identity-link href="/ministry/modules?temple=${encodeURIComponent(t.id)}">Temple identity (deities and shrines) and publication decisions</a></p>`;
  const currentSection = `<section><h3>Current details</h3>${logo}${record(t)}${identityLink}</section>`;
  const earlier = `<section><h3>Earlier requests</h3>${amendments.filter(c => c.status !== 'pending').map(c => changeCard(c, { decide: false, withdraw: false })).join('') || '<p>No earlier requests.</p>'}</section>`;
  const history = `<section><h3>Previous versions of this record</h3>${versions(t)}</section>`;
  // A request waiting for a decision opens first, so the person who has to act sees it without looking for it.
  const body = (open ? pendingSection + currentSection + docs : currentSection + docs + pendingSection) + earlier + history;
  return drawer({ id: 'profile-title', title: 'Temple details', subtitle: t.name, close: mode === 'temple' ? '/temple' : '/ministry/registry',
    back: mode === 'ministry' ? '/ministry/registry/temples/' + encodeURIComponent(t.id) : '/temple', backLabel: mode === 'ministry' ? t.name : 'Temple home', size: 'wide', body });
}
