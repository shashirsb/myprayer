// Heritage records screens (M15-01..03, pre-GCP batch 7): /temple/heritage-records with drawers for an item's appraisals, a staged import
// batch, a journal posting, a notice and an archive bundle. src/heritage-records.ts authorizes every read and action.
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { HeritageRecords } from './heritage-records.ts';
import { importColumns } from './heritage-records.ts';
import { form, hidden, input, ist, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import { workCard } from './heritage-path.ts';
import type { WorkRow } from './heritage-path.ts';

const e = escapeHtml;
type Overview = Awaited<ReturnType<HeritageRecords['overview']>>;
export const recordsUrl = '/temple/heritage-records';
export const recordsItemUrl = (id: string) => recordsUrl + '/items/' + encodeURIComponent(id);
export const recordsImportUrl = (id: string) => recordsUrl + '/imports/' + encodeURIComponent(id);
export const recordsArchiveUrl = (id: string) => recordsUrl + '/archives/' + encodeURIComponent(id);
export const appraisalImageUrl = (id: string) => recordsUrl + '/appraisals/' + encodeURIComponent(id) + '/image';
export const recordsScripts = ['/staff/receipt-image.js', '/staff/heritage-import.js'];
const rupees = (m?: number | null) => m === null || m === undefined ? '—' : '₹' + (m / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const state = (s: string) => ['sent', 'applied', 'approved', 'attached'].includes(s) ? chip(s, 'ok') : ['failed', 'rejected'].includes(s) ? chip(s, 'danger') : chip(s.replace('_', ' '), 'warn');
const textarea = (name: string, label: string, attrs = '') => `<label>${e(label)} <textarea name="${e(name)}" ${attrs}></textarea></label>`;
const rules = (v: Overview) => `<details class="note" data-records-rules="${v.productionReady ? 'ready' : 'pending'}"><summary>Rules JH-11 to JH-13: appraisal above ${rupees(v.settings.appraisalAboveRupees * 100)} (no older than ${v.settings.appraisalMaxAgeDays} days),
 imports up to ${v.settings.importMaxRows} rows${v.settings.importReviewIndependent ? ' reviewed by someone else' : ''}, write-offs ${v.settings.postWriteOffs ? 'posted' : 'not posted'}, notices to ${e(v.settings.noticeRecipients.join(', '))} (${v.settings.noticeMaxAttempts} attempts),
 archive after ${v.settings.archiveAfterDays} days, kept ${v.settings.archiveRetentionYears} years.</summary><ul>${['JH-11', 'JH-12', 'JH-13'].map(id => { const s = (v.sources as Record<string, { state: string; orderReference?: string }>)[id];
  return `<li data-rule-source="${id}:${e(s?.state ?? 'demo-default')}"><strong>${id}</strong> ${e(!s || s.state === 'demo-default' ? 'proposed value, development only' : s.state === 'approved-synthetic-fixture' ? 'approved synthetic fixture (never production)' : 'approved by order ' + (s.orderReference ?? ''))}</li>`; }).join('')}</ul></details>`;

function mainPage(v: Overview) {
  const items = table({ caption: 'Register items', head: ['Item', 'Value in force', 'Appraisals'], numeric: [1], attrs: 'data-records-items',
    rows: v.valuables.slice(0, 200).map(x => [`<a data-opens-drawer href="${e(recordsItemUrl(x.id))}" data-records-item="${e(x.registerNumber)}"><strong>${e(x.description)}</strong></a><br><small>${e(x.registerNumber)}</small>`, rupees(x.valueMinor),
      String(v.appraisals.filter(a => a.valuableId === x.id && a.status === 'attached').length)]), empty: 'No heritage intake items are available for appraisal. Hundi finds are listed in the Jewellery and heritage register.' });
  const imports = table({ caption: 'Inventory imports', head: ['Batch', 'Rows', 'Status'], attrs: 'data-imports',
    rows: v.imports.map(b => [`<a data-opens-drawer href="${e(recordsImportUrl(b.id))}" data-import="${e(b.number)}">${e(b.number)}</a><br><small>${e(b.reference)} · ${e(b.stagedBy)}</small>`, `${b.validRows} valid · ${b.invalidRows} with errors`,
      `<span data-import-status="${e(b.number)}:${b.status}">${state(b.status)}</span>`]), empty: 'No imports.' });
  const stage = v.can.stage ? `<form method="post" action="/v1/heritage/imports" data-heritage-import>${hidden('requestKey', key('imp'))}${input('reference', 'Legacy register reference', 'required maxlength="64"')}
    <label>CSV file (columns ${e(importColumns.join(', '))}) <input type="file" name="file" accept=".csv,text/csv" required></label><p class="consequence">Rows are checked and staged; nothing enters the register until a different custodian or valuer approves and you apply the batch.</p>
    <p role="status" data-import-status></p><button type="submit">Stage import</button></form>` : '';
  const journal = table({ caption: 'Heritage journal', head: ['Posted', 'Kind', 'Debit', 'Credit', 'Amount'], numeric: [4], attrs: 'data-heritage-journal',
    rows: v.journal.map(j => [`${e(ist(j.postedAt))}<br><small>${e(j.refs.incident ?? '')} · ${e(j.refs.registerNumber ?? '')}</small>`, `<span data-journal="${e(j.sourceKey)}:${j.totalMinor}">${e(j.kind.replace(/_/g, ' '))}</span>`,
      e(j.lines[0].account), e(j.lines[1].account), rupees(j.totalMinor)]), empty: 'Nothing posted yet.' });
  const notices = table({ caption: 'External notices', head: ['Incident', 'To', 'Why', 'Status', ''], attrs: 'data-heritage-notices',
    rows: v.notices.map(n => [e(n.incidentNumber), e(n.recipient), e(n.trigger.replace('_', ' ')), `<span data-notice="${e(n.incidentNumber)}:${n.recipient}:${n.trigger}:${n.status}">${state(n.status)}</span> <small>${n.attempts} attempt(s)${n.providerRef ? ' · ' + e(n.providerRef) : ''}${n.simulated ? ' · simulated' : ''}</small>`,
      n.status === 'failed' ? form('/v1/heritage/notices/retry', 'notice-retry', hidden('notice', n.id), 'Retry', true) : '']), empty: 'No notices.' });
  const archives = table({ caption: 'Archives', head: ['Bundle', 'Records', 'Sealed', 'Keep until'], attrs: 'data-heritage-archives',
    rows: v.archives.map(a => [`<a data-opens-drawer href="${e(recordsArchiveUrl(a.id))}" data-archive="${e(a.number)}">${e(a.number)}</a>`, String(a.records), `${e(a.sealedBy)} · ${e(ist(a.sealedAt))}`, e(a.retainUntil)]), empty: 'No archives.' });
  const seal = !v.can.seal ? '' : v.archivable === 0
    ? `<p data-archivable="0">No records are eligible to seal. Only closed records finished on or before ${e(v.cutoffDay)} qualify.</p>`
    : form('/v1/heritage/archives', 'archive-seal', hidden('requestKey', key('arc')) + `<p class="consequence" data-archivable="${v.archivable}">${v.archivable} closed record(s) finished on or before ${e(v.cutoffDay)} will be sealed with a SHA-256 hash each and a chained root. The live records stay; the bundle proves and restores them.</p>`, 'Seal archive bundle', true);
  // What waits on this person here: appraisal photos for valuable items, imports staged by someone else to review, failed notices to retry.
  const attached = new Set(v.appraisals.filter(a => a.status === 'attached').map(a => a.valuableId));
  const work: WorkRow[] = [
    ...(v.can.appraise ? v.valuables.filter(x => (x.valueMinor ?? 0) > v.settings.appraisalAboveRupees * 100 && !attached.has(x.id)).map(x => ({ title: x.description, sub: `Worth ${rupees(x.valueMinor)}: needs a photo of its appraisal report`, href: recordsItemUrl(x.id), action: 'Add appraisal photo', attr: 'appraisal:' + x.registerNumber })) : []),
    ...(v.can.review ? v.imports.filter(b => b.status === 'staged' && b.stagedBy !== v.me).map(b => ({ title: 'Inventory import ' + b.number, sub: `${b.validRows} rows ready, ${b.invalidRows} with errors · from ${b.reference}`, href: recordsImportUrl(b.id), action: 'Review', attr: 'import-review:' + b.number })) : []),
    ...v.imports.filter(b => b.status === 'approved' && b.stagedBy === v.me).map(b => ({ title: 'Inventory import ' + b.number, sub: 'Approved. Apply it to add the rows to the register.', href: recordsImportUrl(b.id), action: 'Apply', attr: 'import-apply:' + b.number })),
    ...v.notices.filter(n => n.status === 'failed').map(n => ({ title: `Notice to ${n.recipient} not delivered`, sub: `About incident ${n.incidentNumber} · ${n.attempts} attempt(s)`, href: '#notices', action: 'See notices', attr: 'notice:' + n.id, tone: 'urgent' as const })),
  ];
  return drawer({ id: 'page-title', title: 'Appraisals, imports and archives', subtitle: `${v.temple.name} · ${v.today}`, close: '/temple/heritage', back: '/temple/heritage', backLabel: 'Jewellery and heritage',
    body: workCard(work, 'Your work here', 'Nothing waits on you here. Appraisal photos, old-register imports and sealed archives are kept on this page.') +
      `<details class="path-more hx-about"><summary>About this page and its rules</summary><div class="path-more-body"><p>Appraisal documents, staged inventory imports, write-off and claim postings, notices to the police, insurer and Ministry (channel: ${v.channel === 'simulator' ? 'local simulator' : 'none configured'}), and sealed archives. Every action and refusal is recorded.</p>${rules(v)}</div></details>` + section('Items and appraisals', items) + section('Inventory import', imports + stage) + section('Journal', journal) + section('Notices', notices) + section('Archives', archives + seal) });
}
function itemDrawer(v: Overview, id: string) {
  const item = v.valuables.find(x => x.id === id);
  if (!item) return null;
  const mine = v.appraisals.filter(a => a.valuableId === id);
  const list = mine.length ? `<div class="photo-row" data-appraisals="${mine.length}">${mine.map(a => `<figure class="receipt-photo" data-appraisal="${e(a.number)}"><img src="${e(appraisalImageUrl(a.id))}" alt="Appraisal ${e(a.number)}" width="${a.width}" height="${a.height}" loading="lazy"><figcaption>${e(a.number)} · ${rupees(a.valueMinor)} · ${e(a.appraiser)} · ${e(a.appraisedOn)}</figcaption></figure>`).join('')}</div>` : '<p>No appraisal attached.</p>';
  const formId = 'appraisal-details-' + id.slice(0, 8);
  const upload = v.can.appraise ? `<form id="${formId}" data-appraisal-details>${hidden('requestKey', key('apr'))}${input('appraiser', 'Appraiser (firm or registered valuer)', 'required minlength="3" maxlength="80"')}
    ${input('reference', 'Report reference', 'required maxlength="64"')}${input('appraisedOn', 'Appraised on', `type="date" required max="${e(v.today)}"`)}${input('value', 'Appraised value (₹)', 'required inputmode="decimal"')}</form>
    <div class="image-capture" data-image-capture data-upload-form="${formId}" data-upload-url="/v1/heritage/appraisals?valuable=${encodeURIComponent(id)}"><div class="image-actions"><button type="button" data-image-camera>Take photo</button>
    <label class="button secondary">Choose from gallery or files <input type="file" accept="image/jpeg,image/png" data-image-file hidden></label><input type="file" accept="image/*" capture="environment" data-image-camera-fallback hidden></div>
    <div data-image-live hidden><video playsinline muted></video><button type="button" data-image-shoot>Capture</button><button type="button" data-image-cancel>Cancel</button></div>
    <div data-image-preview hidden><img alt="Preview of the appraisal page"><p data-image-info></p><button type="button" data-image-attach>Attach appraisal</button><button type="button" data-image-retake>Retake</button></div>
    <p role="status" data-image-progress></p><p role="alert" data-image-error></p></div><p class="consequence">You cannot appraise an item you recorded or hold. Location and camera details are removed from the image.</p>` : '';
  return drawer({ id: 'records-item', title: item.registerNumber, subtitle: item.description, close: recordsUrl, body: `<dl><dt>Value in force</dt><dd>${rupees(item.valueMinor)}</dd></dl>` + section('Appraisals', list + upload) });
}
function importDrawer(v: Overview, id: string) {
  const b = v.imports.find(x => x.id === id);
  if (!b) return null;
  const rows = table({ caption: 'Rows', head: ['Line', 'Item', 'Checks', 'Outcome'], attrs: 'data-import-rows',
    rows: b.rows.map(r => [String(r.line), `${e(r.fields.description ?? '')}<br><small>${e(r.fields.kind ?? '')} · ${e(r.fields.material ?? '')} · ${e(r.fields.weight ?? '')}</small>`,
      r.errors.length ? `<span data-row-errors="${r.line}:${e(r.errors.join(','))}">${chip('Fix: ' + r.errors.join(', '), 'danger')}</span>` : chip('Valid', 'ok'),
      r.outcome ? `<span data-row-outcome="${r.line}:${r.outcome}">${e(r.registerNumber ?? r.refusal ?? r.outcome)}</span>` : '—']), empty: 'No rows.' });
  const review = b.status === 'staged' && v.can.review && b.stagedBy !== v.me ? form('/v1/heritage/imports/review', 'import-review', hidden('batch', b.id) + select('decision', 'Decision', [['approve', 'Approve valid rows'], ['reject', 'Reject the batch']]) +
    textarea('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Record review') : b.status === 'staged' ? '<p class="note" data-import-awaiting-review>Awaiting review by a different custodian or valuer.</p>' : '';
  const apply = (b.status === 'approved' || b.status === 'applied') && b.stagedBy === v.me ? form('/v1/heritage/imports/apply', 'import-apply', hidden('batch', b.id), b.status === 'applied' ? 'Apply again (already-taken rows are skipped)' : `Take ${b.validRows} row(s) into the register`) : '';
  return drawer({ id: 'records-import', title: b.number, subtitle: `${b.reference} · staged by ${b.stagedBy} · ${ist(b.stagedAt)}`, close: recordsUrl,
    body: `<p data-import-detail="${e(b.number)}:${b.status}">${state(b.status)} ${b.review ? `reviewed by ${e(b.review.by)}: ${e(b.review.reason)}` : ''} ${b.applied ? ` · applied: ${b.applied.intaken} new, ${b.applied.replayed} already in, ${b.applied.refused} refused` : ''}</p>` + rows + review + apply });
}
function archiveDrawer(v: Overview, id: string, verified?: { intact: boolean; mismatches: string[] }) {
  const a = v.archives.find(x => x.id === id);
  if (!a) return null;
  const entries = table({ caption: 'Sealed records', head: ['Kind', 'Record', 'SHA-256'], attrs: 'data-archive-entries', rows: a.entries.slice(0, 300).map(x => [e(x.kind), e(x.number), `<code>${e(x.sha256.slice(0, 16))}…</code>`]), empty: 'Empty.' });
  const check = verified ? `<p data-archive-verify="${verified.intact ? 'intact' : 'tampered'}">${verified.intact ? chip('Bundle verifies', 'ok') : chip('Bundle does not verify: ' + verified.mismatches.length + ' record(s)', 'danger')}</p>` : '';
  const restore = v.can.seal ? form('/v1/heritage/archives/restore', 'archive-restore', hidden('archive', a.id) + select('kind', 'Restore', [['', 'Every missing record'], ['heritageIncidents', 'Incidents'], ['heritageDiscrepancies', 'Discrepancies'], ['heritageInspections', 'Inspections'], ['heritageIssues', 'Ritual issues'], ['workOrders', 'Maintenance work orders'], ['assetEvidence', 'Maintenance evidence records']]) +
    '<p class="consequence">Only a bundle that verifies can restore. Records still in the live store are left untouched.</p>', 'Restore missing records', true) : '';
  return drawer({ id: 'records-archive', title: a.number, subtitle: `Sealed by ${a.sealedBy} · ${ist(a.sealedAt)} · records finished by ${a.cutoffDay} · keep until ${a.retainUntil}`, close: recordsUrl,
    body: check + `<p>Root <code data-archive-root>${e(a.root.slice(0, 32))}…</code></p>` + entries + (a.restores.length ? `<p data-archive-restores="${a.restores.length}">${a.restores.map(r => `${e(r.by)} restored ${r.restored} (present ${r.present}) · ${e(ist(r.at))}`).join('<br>')}</p>` : '') + restore });
}
export async function heritageRecordsPage(r: HeritageRecords, session: string, [b, c]: (string | undefined)[]): Promise<{ main: Panel; drawer?: Panel; scripts?: string[] } | null> {
  const v = await r.overview(session);
  const main = mainPage(v);
  if (!b) return { main, scripts: recordsScripts };
  const panel = b === 'items' && c ? itemDrawer(v, c) : b === 'imports' && c ? importDrawer(v, c) : b === 'archives' && c ? archiveDrawer(v, c, await r.verifyArchive(session, c).catch(() => undefined)) : null;
  return panel ? { main, drawer: panel, scripts: recordsScripts } : null;
}
