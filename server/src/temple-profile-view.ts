// Temple particulars page (G11): the current record, the two downloadable documents, the open amendment (current and proposed side by side with
// the decision buttons), the request form and the version history. Rendered for the Executive Officer (/temple/profile) and for the District
// Commissioner (/ministry/registry/profile/<temple>).
import { drawer, escapeHtml } from './drawer.ts';
import { amendmentCurrent, amendmentFieldRules, timingsText } from './registry.ts';
import type { AmendmentFields, RegistryChange, TempleRecord } from './registry.ts';
import { chip, section } from './layout.ts';
import { registeredNameMismatch } from './temple-identity.ts';
import type { IssuedDocument } from './registry.ts';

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
    'The District Commissioner reads your request next to the current record and decides it. Nothing changes until the District Commissioner approves. The internal temple ID and the registry code can never be changed.</p>' +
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
  const earlier = (t.itmsCodes ?? []).filter(c => c !== t.itms);
  return `<dl class="registry-facts"><dt>Platform ID (permanent)</dt><dd><code data-platform-id>${e(t.id)}</code><br><small>Never changes, even when the ITMS code is corrected. Every record in the system points to it.</small></dd>` +
    `<dt>Temple ID (from the ITMS code)</dt><dd><code data-temple-id>${e(t.temple_id ?? '—')}</code><br><small>Derived from the state and the current ITMS code, so it follows a correction of that code.</small></dd>` +
    (earlier.length ? `<dt>Former ITMS codes</dt><dd data-former-itms>${earlier.map(c => `<code>${e(c)}</code>`).join(', ')}<br><small>Kept for lookup. No other temple can ever use them.</small></dd>` : '') +
    `<dt>Registry code (permanent)</dt><dd><code>${e(t.registryCode)}</code></dd>` +
    `<dt>District office</dt><dd>${e(t.jurisdiction)}</dd><dt>Record version</dt><dd data-record-version>${t.version}</dd>${rows}</dl>`;
}
type Verification = { status: 'unknown' } | { status: 'current' | 'previous'; document: IssuedDocument; currentVersion: number; templeName: string };
type Lookup = { found: false } | { found: true; current: boolean; templeId: string; name: string; registryCode: string; templeIdDerived?: string; currentItms?: string; supersededAtVersion?: number };
export type ProfileExtras = {
  identityHtml?: string;
  // The published identity names, to show whether they agree with the registered names.
  identityNames?: Record<string, string> | null;
  organisation?: { dc?: string; eo?: { name: string; login?: string }; order?: { reference: string; validUntil: string }; eoAppointedOn?: string };
  verify?: { asked: string; result: Verification };
  itms?: { asked: string; result: Lookup };
};
const dateOnly = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium' });
function verificationResult(v: NonNullable<ProfileExtras['verify']>) {
  const r = v.result;
  if (r.status === 'unknown') return `<div class="verify-result" data-verify-result="unknown" role="status"><p><strong>No matching authorised record.</strong> The reference ${e(v.asked)} does not match a document issued for a temple you may read. ` +
    'Check the reference for typing mistakes. If it is right, the document may belong to a temple outside your office, or may not have been issued by this system.</p></div>';
  const d = r.document, current = r.status === 'current';
  const rows = d.sections.map(sec => `<h4>${e(sec.heading)}</h4><dl class="registry-facts">${sec.rows.map(([k, val]) => `<dt>${e(k)}</dt><dd>${e(val)}</dd>`).join('')}</dl>`).join('');
  return `<div class="verify-result" data-verify-result="${r.status}" role="status"><p>${current ? chip('Current', 'ok') : chip('Previous version', 'warn')} <strong>${e(d.title)}</strong> for ${e(r.templeName)}</p>` +
    `<p>${current ? 'This reference matches the temple record as it stands today.' : `This document describes version ${d.version} of the record. The record is now at version ${r.currentVersion}, so this document is a previous version. It stays valid as a record of what was registered at the time; the details below are exactly what it covered.`}</p>` +
    `<p>Issued ${e(when(d.issuedAt))} to ${e(d.issuedBy)}. Reference <code>${e(d.reference)}</code>.</p>${rows}</div>`;
}
function lookupResult(l: NonNullable<ProfileExtras['itms']>) {
  const r = l.result;
  if (!r.found) return `<div class="verify-result" data-itms-result="none" role="status"><p><strong>No temple you may read has used the ITMS code ${e(l.asked)}.</strong></p></div>`;
  return `<div class="verify-result" data-itms-result="${r.current ? 'current' : 'former'}" role="status"><p>${r.current ? chip('Current code', 'ok') : chip('Former code', 'warn')} ITMS code <code>${e(l.asked)}</code> ` +
    `${r.current ? 'is the current code of' : `belonged to ${e(r.name)} until its record version ${r.supersededAtVersion ?? ''}. It is held for that temple and can never be used by another. The temple is`} <strong>${e(r.name)}</strong>` +
    `${r.current ? '' : '; its current code is <code>' + e(r.currentItms ?? '') + '</code>'}. Platform ID <code>${e(r.templeId)}</code> (unchanged), registry code <code>${e(r.registryCode)}</code>.</p></div>`;
}
function consistency(t: TempleRecord, names: ProfileExtras['identityNames']) {
  if (!names) return '<p data-name-check="unpublished">No public identity is published yet. When one is published its name must match the registered name above.</p>';
  const field = registeredNameMismatch(t, { names });
  return field ? `<p data-name-check="differs">${chip('Names differ', 'danger')} The published name does not match the registered name (${e(field === 'name_en' ? 'English' : 'Kannada')}). Publish a new identity version, or correct the registry, so every page, document and report shows one name.</p>`
    : '<p data-name-check="same">' + chip('Names agree', 'ok') + ' The published public name is the registered name, so dashboards, public pages, documents and reports show the same name.</p>';
}
const isoToWhen = (iso?: string) => iso ? dateOnly(iso) : '';

export function templeProfileDrawer(options: { temple: TempleRecord; changes: RegistryChange[]; mode: 'temple' | 'ministry'; canRequest: boolean; canDecide: boolean; personId: string; hasOfficer?: boolean; extras?: ProfileExtras }) {
  const { temple: t, changes, mode, canRequest, canDecide, personId } = options, x = options.extras ?? {};
  const amendments = changes.filter(c => c.kind === 'amendment');
  const open = amendments.find(c => c.status === 'pending');
  const mine = (c: RegistryChange) => c.proposedBy === personId;
  const here = mode === 'temple' ? templeProfileUrl : ministryProfileUrl(t.id);
  const lookup = `<form class="inline-lookup" method="get" action="${here}" data-itms-lookup><label>Look up an ITMS code (current or former) <input name="itms" value="${e(x.itms?.asked ?? '')}" pattern="TM[0-9]{6}" placeholder="TM999001" required></label> <button type="submit">Look up</button></form>${x.itms ? lookupResult(x.itms) : ''}`;
  const verify = `<form class="inline-lookup" method="get" action="${here}" data-verify-form><label>Verify a document reference <input name="verify" value="${e(x.verify?.asked ?? '')}" placeholder="MT-RA-XXXXX-XXXXX-XXXXX-XXXXX" required></label> <button type="submit">Verify</button></form>` +
    '<p class="hint">Only signed-in people who may read this temple can verify a reference. The reference covers the document\'s facts; it is not a digital signature and not a statutory certificate.</p>' + (x.verify ? verificationResult(x.verify) : '');
  const docs = `<p>Records the system generated from the approved registry. They are not statutory certificates; each carries a verification reference.</p><ul>` +
    `<li><a data-download="acknowledgement" href="${documentUrl('acknowledgement', t.id)}">Temple registration acknowledgement (PDF)</a></li>` +
    (t.firstOfficer ? `<li><a data-download="eo-appointment" href="${documentUrl('eo-appointment', t.id)}">Executive Officer appointment record (PDF)</a></li>` : '<li>The Executive Officer appointment record is available once an Executive Officer is appointed.</li>') + '</ul>' + verify;
  const logo = `<p><img data-profile-logo src="/v1/registry/logo?temple=${encodeURIComponent(t.id)}" alt="Logo of ${e(t.name)}" width="96" height="96" style="object-fit:contain;border:1px solid #1a1a1a;border-radius:8px;padding:4px;background:#fff"></p>`;
  const pending = open ? changeCard(open, { decide: canDecide, withdraw: mine(open) }) + (canDecide && mine(open) ? '<p class="hint">You started this correction yourself. Approving it is a separate step, recorded in the audit.</p>' : '')
    : canRequest ? requestForm(t, mode === 'ministry') : '<p>Only the temple\'s Executive Officer or the District Commissioner can ask for a change.</p>';
  const particulars = (open ? `<h3>Change waiting for a decision</h3>${pending}<h3>Current details</h3>` : '') + logo + record(t) + consistency(t, x.identityNames) +
    (open ? '' : `<h3>Change these details</h3>${pending}`) + lookup;
  const org = x.organisation ?? {};
  const organisation = `<ol class="org-line" data-org-line><li data-org-dc><strong>District Commissioner</strong>: ${e(org.dc ?? 'not recorded')}<br><small>Decides the temple's registry changes (rule ML-1, provisional).</small></li>` +
    `<li data-org-eo><strong>Executive Officer</strong>: ${e(org.eo ? org.eo.name + (org.eo.login ? ' (' + org.eo.login + ')' : '') : 'not appointed yet')}` +
    `${org.eoAppointedOn ? `<br><small>Appointed ${e(isoToWhen(org.eoAppointedOn))}${org.order ? `; department order ${e(org.order.reference)}, valid until ${e(isoToWhen(org.order.validUntil))}` : '; no department order recorded, so the Executive Officer cannot approve anything yet'}.</small>` : ''}</li>` +
    `<li data-org-staff><strong>Administrators and workers</strong>: ${mode === 'temple' ? '<a href="/temple/users">managed in Users &amp; Roles</a>' : 'created by the Executive Officer after appointment'}.</li></ol>` +
    '<p class="hint">Appointment details are visible only to people of this temple and its District Commissioner.</p>';
  const history = `<h3>Earlier requests</h3>${amendments.filter(c => c.status !== 'pending').map(c => changeCard(c, { decide: false, withdraw: false })).join('') || '<p>No earlier requests.</p>'}<h3>Previous versions of this record</h3>${versions(t)}`;
  const identity = x.identityHtml ?? '<p>The temple identity is not available to this assignment.</p>';
  // A request waiting for a decision puts the particulars tab first, where the person who has to act sees it.
  const body = section('Temple particulars', particulars) + section('Temple identity', identity) + section('Organisation', organisation) + section('Documents', docs) + section('Change history', history);
  return drawer({ id: 'profile-title', title: 'Temple details', subtitle: t.name, close: mode === 'temple' ? '/temple' : '/ministry/registry',
    back: mode === 'ministry' ? '/ministry/registry/temples/' + encodeURIComponent(t.id) : '/temple', backLabel: mode === 'ministry' ? t.name : 'Temple home', size: 'wide', body });
}
