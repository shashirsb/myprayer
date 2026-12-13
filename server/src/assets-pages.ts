import { templeIdentifier } from './temple-profile.ts';
// Module 8 screens: the temple assets page (register and work orders, or only the assigned work orders for a maintenance worker or contractor)
// with right-drawer flows for registering an asset, custody, independent verification, fault reports, work order assignment, repair with
// photos and sign-off; and the Ministry assets page (verification status and overdue work per temple in scope, temple drill-down drawer).
// Every read and action is authorized by src/assets.ts; these pages only decide what to show.
import { AccessError } from './access.ts';
import { assetsPolicy } from './assets-policy.ts';
import type { Assets } from './assets.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { AssetVerification, WorkOrder } from './hospitality-store.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import { chip, countLinks, section, table } from './layout.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel; scripts?: string[] } | null;
type Overview = Awaited<ReturnType<Assets['overview']>>;
type AssetDetail = Awaited<ReturnType<Assets['asset']>>;
type OrderDetail = Awaited<ReturnType<Assets['workOrder']>>;
type Choices = Awaited<ReturnType<Assets['choices']>>;
type MinistryView = Awaited<ReturnType<Assets['ministryView']>>;
type MinistryTemple = Awaited<ReturnType<Assets['ministryTemple']>>;
type Events = AssetDetail['events'];

export const assetsUrl = '/temple/assets';
export const newAssetUrl = assetsUrl + '/new';
export const assetUrl = (id: string) => assetsUrl + '/items/' + encodeURIComponent(id);
export const workOrderUrl = (id: string) => assetsUrl + '/work-orders/' + encodeURIComponent(id);
export const evidenceImageUrl = (id: string) => assetsUrl + '/evidence/' + encodeURIComponent(id);
export const ministryAssetsUrl = '/ministry/assets';
export const ministryAssetsTempleUrl = (id: string) => ministryAssetsUrl + '/temples/' + encodeURIComponent(id);
const scripts = ['/staff/receipt-image.js'];

const categoryLabel = (c: string) => assetsPolicy.categories.find(([k]) => k === c)?.[1] ?? c;
const conditionChip = (c: string) => c === 'good' ? chip('Good', 'ok') : c === 'fair' ? chip('Fair', 'neutral') : c === 'poor' ? chip('Poor', 'warn') : chip('Unserviceable', 'danger');
const verificationChip = (s: string, due?: string) => s === 'verified' ? chip('Verified' + (due ? ' · due ' + due : ''), 'ok') : s === 'due' ? chip('Verification due', 'warn')
  : s === 'discrepancy' ? chip('Discrepancy', 'danger') : chip('Not verified', 'warn');
const orderChip = (w: Pick<WorkOrder, 'status'> & { overdue?: boolean }) => (w.status === 'reported' ? chip('Reported, not assigned', 'warn') : w.status === 'assigned' ? chip('Assigned', 'neutral')
  : w.status === 'repaired' ? chip('Repaired, awaiting sign-off', 'warn') : chip('Closed', 'ok')) + (w.overdue ? ' ' + chip('Overdue', 'danger') : '');
const severityLabel = (s: string) => s === 'urgent' ? 'Urgent' : s === 'high' ? 'High' : 'Normal';
const conditionOptions = assetsPolicy.conditions.map(c => [c, c[0].toUpperCase() + c.slice(1)] as [string, string]);
const pendingNote = (pending: { id: string; rule: string }[]) => `<details class="note" data-assets-pending><summary>Demo defaults awaiting departmental confirmation (${pending.map(p => p.id).join(', ')})</summary><ul>${
  pending.map(p => `<li><strong>${e(p.id)}</strong> ${e(p.rule)}</li>`).join('')}</ul></details>`;
const textarea = (name: string, label: string, attrs = '') => `<label>${e(label)} <textarea name="${e(name)}" ${attrs}></textarea></label>`;

// Photo capture (same control as receipt photos: assets/staff/receipt-image.js). The upload is held unused until the step is recorded.
function capture(uploadUrl: string, what: string, mine: { id: string; width: number; height: number; size: number }[], attr: string) {
  const thumbs = mine.map(p => `<figure class="receipt-photo" data-my-photo="${e(p.id)}"><img src="${e(evidenceImageUrl(p.id))}" alt="Photo you attached, not yet recorded" width="${p.width}" height="${p.height}" loading="lazy"><figcaption>${p.width} × ${p.height} · ${Math.round(p.size / 1024)} KB · not yet recorded</figcaption></figure>`).join('');
  return `<section class="receipt-image" ${attr}="${mine.length}"><h3>${e(what)}</h3><p>${mine.length ? `${mine.length} photo${mine.length > 1 ? 's' : ''} attached by you, linked when you record this step.` : 'No photo attached yet.'}</p>${thumbs}` +
    `<div class="image-capture" data-image-capture data-upload-url="${e(uploadUrl)}"><div class="image-actions"><button type="button" data-image-camera>Take photo</button>` +
    `<label class="btn btn-secondary file-pick">Choose from gallery or files<input type="file" accept="image/jpeg,image/png,image/*" data-image-file></label>` +
    `<input type="file" accept="image/*" capture="environment" data-image-camera-fallback hidden></div>` +
    `<div class="image-live" data-image-live hidden><video data-image-video playsinline muted aria-label="Live camera preview"></video>` +
    `<div class="image-actions"><button type="button" data-image-shoot>Capture</button><button type="button" class="btn-secondary" data-image-cancel>Cancel</button></div></div>` +
    `<div class="image-preview" data-image-preview hidden><img data-image-preview-img alt="Preview of the photo to attach"><p data-image-preview-info></p>` +
    `<div class="image-actions"><button type="button" data-image-attach>Attach photo</button><button type="button" class="btn-secondary" data-image-retake>Retake or choose another</button></div></div>` +
    `<p class="note">JPEG or PNG, up to 5 MB. Location and camera details are removed; only a resized copy is kept, privately, for this temple.</p>` +
    `<p role="alert" data-image-error></p><p aria-live="polite" data-image-progress></p></div></section>`;
}
const photos = (list: { id: string; purpose: string; width: number; height: number; uploadedBy: string; uploadedAt: string; status: string }[], caption: string, attr: string) => list.length
  ? `<div class="photo-row" ${attr}="${list.length}">${list.map(p => `<figure class="receipt-photo" data-evidence="${e(p.id)}"><img src="${e(evidenceImageUrl(p.id))}" alt="${e(caption)}" width="${p.width}" height="${p.height}" loading="lazy"><figcaption>${e(p.purpose)} · ${e(p.uploadedBy)} · ${e(ist(p.uploadedAt))}</figcaption></figure>`).join('')}</div>` : '';
function trail(events: Events) {
  if (!events) return '';
  return section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-asset-events',
    rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
      x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
}

function templePage(v: Overview, templeName: string) {
  const orders = table({ caption: v.mode === 'assigned' ? 'Work orders assigned to you' : 'Work orders', head: ['Work order', 'Asset', 'Severity', 'Due', 'Status', 'Assignee'], attrs: 'data-work-orders',
    rows: v.workOrders.map(w => [`<a data-opens-drawer href="${e(workOrderUrl(w.id))}" data-work-order="${e(w.number)}">${e(w.number)}</a>`, `${e(w.assetName)}<br><small>${e(w.assetNumber)} · ${e(w.location)}</small>`,
      severityLabel(w.fault.severity), e(w.dueBy), `<span data-order-status="${e(w.number)}:${w.status}${w.overdue ? ':overdue' : ''}">${orderChip(w)}</span>`,
      w.assignee ? `${e(w.assignee.personId)}<br><small>${w.assignee.kind === 'contractor' ? 'contractor' + (w.assignee.vendor ? ' · ' + e(w.assignee.vendor) : '') : 'temple staff'}</small>` : '—']),
    empty: v.mode === 'assigned' ? 'No work orders are assigned to you.' : 'No faults reported.' });
  if (v.mode === 'assigned') {
    return drawer({ id: 'page-title', title: 'Assigned maintenance work', subtitle: `${templeName} · ${v.today} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview',
      body: `<p class="note" data-assigned-only>You see only the work orders assigned to you under your current assignment. Record the repair with photos; a different authorised person signs it off.</p>` + section('Work orders', orders) });
  }
  const assets = table({ caption: 'Asset register', head: ['Asset', 'Category', 'Location', 'Condition', 'Custodian', 'Verification', 'Work'], attrs: 'data-assets',
    rows: v.assets.map(a => [`<a data-opens-drawer href="${e(assetUrl(a.id))}" data-asset="${e(a.number)}">${e(a.number)}</a><br><small>${e(a.name)}</small>`, e(categoryLabel(a.category)), e(a.location),
      conditionChip(a.condition), a.custodian ? e(a.custodian.personId) : chip('No custodian', 'warn'),
      `<span data-asset-verification="${e(a.number)}:${a.verificationState.state}">${verificationChip(a.verificationState.state, a.verificationState.state === 'verified' ? a.verificationState.dueOn : undefined)}</span>`,
      a.openWorkOrderId ? `<a data-opens-drawer href="${e(workOrderUrl(a.openWorkOrderId))}">${chip('Under maintenance', 'warn')}</a>` : chip('In service', 'ok')]),
    empty: 'No assets registered yet.' });
  return drawer({ id: 'page-title', title: 'Assets and maintenance', subtitle: `${templeName} · ${v.today} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview',
    actions: (v.can.register ? `<a class="button" data-opens-drawer href="${newAssetUrl}" data-new-asset>Register an asset</a>` : '') + ` <a class="button btn-secondary" href="${assetsUrl}/lifecycle" data-asset-lifecycle>Asset lifecycle</a>`,
    body: countLinks('Asset checks', [[v.assets.length, 'Registered assets', 'assets'],
      [v.assets.filter(a => a.verificationState.state === 'due').length, 'Verification due', 'assets'],
      [v.workOrders.filter(w => w.status === 'repaired').length, 'Awaiting sign-off', 'orders'],
      [v.workOrders.filter(w => w.overdue).length, 'Overdue work orders', 'orders']]) +
      `<details class="note"><summary>Custody, verification and repair sign-off</summary><p>Fixed temple assets keep a permanent number. A named custodian looks after each asset and a different person verifies it. Faults become work orders that are assigned to temple maintenance staff or a contractor; the repair is recorded with photos and a different authorised person signs it off before the order closes. Every step and every refusal is recorded.</p></details>` +
      pendingNote(v.pending) + section('Asset register', assets, { id: 'assets' }) + section('Work orders', orders, { id: 'orders' }) });
}
function newAssetDrawer(v: Overview) {
  const body = v.can.register ? form('/v1/assets/register', 'asset-register', hidden('requestKey', key('ast')) + input('name', 'Name', 'required minlength="3" maxlength="80"') +
      select('category', 'Category', assetsPolicy.categories) + input('location', 'Location', 'required minlength="3" maxlength="120"') + select('condition', 'Condition', conditionOptions, 'good') +
      input('make', 'Make and model (optional)', 'maxlength="60"') + input('serialNumber', 'Serial number (optional, unique in this temple)', 'maxlength="40" spellcheck="false"') +
      input('acquiredOn', 'Acquired on (optional)', `type="date" max="${e(v.today)}"`) +
      '<p class="consequence">The asset gets a permanent number that is never reused. Assign its custodian next; another person verifies it.</p>', 'Register asset')
    : '<p>Assets are registered by the asset custodian or estate clerk.</p>';
  return drawer({ id: 'asset-new-title', title: 'Register an asset', subtitle: 'Fixed asset', close: assetsUrl, body });
}
function verificationRows(list: AssetVerification[]) {
  return table({ caption: 'Verifications', head: ['Verification', 'Outcome', 'Observed', 'Evidence'], attrs: 'data-verifications',
    rows: list.map(v => [`${e(v.number)}<br><small>${e(v.verifiedBy)} · ${e(ist(v.verifiedAt))}</small>`, `<span data-verification-outcome="${e(v.number)}:${v.outcome}">${v.outcome === 'verified' ? chip('Verified', 'ok') : chip('Discrepancy', 'danger')}</span>`,
      `${e(v.conditionObserved)} · ${e(v.locationObserved)}<br><small>custodian ${e(v.custodianAtTime)}</small>`, `${v.evidenceIds.length} photo${v.evidenceIds.length === 1 ? '' : 's'}${v.note ? `<br><small>${e(v.note)}</small>` : ''}`]),
    empty: 'Never verified.' });
}
function assetDrawer(d: AssetDetail, choices: Choices) {
  const a = d.asset, me = d.personId;
  const custodyForm = d.can.custody ? (() => {
    const options = choices.custodians.filter(c => c.personId !== me && c.personId !== a.custodian?.personId).map(c => [c.personId, `${c.personId} (${c.role})`] as [string, string]);
    return options.length ? form('/v1/assets/custody', 'custody-assign', hidden('asset', a.id) + hidden('version', String(a.version)) + select('custodian', a.custodian ? 'New custodian' : 'Custodian', options) +
      input('reason', 'Reason', 'required minlength="5" maxlength="200"') + '<p class="consequence">You cannot make yourself the custodian. The custodian cannot verify the asset.</p>', a.custodian ? 'Change custodian' : 'Assign custodian')
      : '<p>No other eligible person with a current assignment at this temple.</p>';
  })() : '';
  const custody = section('Custody', `<dl data-custody="${e(a.custodian?.personId ?? 'none')}"><dt>Custodian</dt><dd>${a.custodian ? `${e(a.custodian.personId)} (${e(a.custodian.role)}) since ${e(ist(a.custodian.since))}<br><small>assigned by ${e(a.custodian.assignedBy)} · ${e(a.custodian.reason)}</small>` : chip('No custodian', 'warn')}</dd></dl>` +
    (a.custodyHistory.length ? table({ caption: 'Earlier custodians', head: ['Custodian', 'From', 'Until'], rows: a.custodyHistory.map(c => [e(c.personId), e(ist(c.since)), e(ist(c.until))]), empty: '' }) : '') + custodyForm);
  const verifyForm = d.can.verify ? capture(`/v1/assets/evidence?purpose=verification&asset=${encodeURIComponent(a.id)}`, 'Verification photos', d.myVerificationPhotos, 'data-verification-photos') +
      form('/v1/assets/verify', 'asset-verify', hidden('asset', a.id) + hidden('requestKey', key('ver')) + select('outcome', 'Outcome', [['verified', 'Verified: found at the recorded location'], ['discrepancy', 'Discrepancy: not found, moved or not as recorded']]) +
        select('conditionObserved', 'Condition observed', conditionOptions, a.condition) + input('locationObserved', 'Location observed', `required minlength="3" maxlength="120" value="${e(a.location)}"`) +
        textarea('note', 'Reason or note (required without a photo, and for a discrepancy)', 'maxlength="300"') +
        '<p class="consequence">Your photos above are linked to this verification. Without a photo, write the reason.</p>', 'Record verification')
    : d.can.verifyHeld ? `<p data-verify-blocked>${!a.custodian ? 'Assign a custodian before verification.' : a.custodian.personId === me ? 'You are the custodian of this asset; a different person must verify it.' : 'You registered this asset or assigned its custody; a different person must verify it.'}</p>` : '';
  const verification = section('Verification', `<p data-verification-state="${d.verificationState.state}">${verificationChip(d.verificationState.state)} · ${d.verificationState.state === 'unverified' ? 'not yet verified' : 'next due ' + e(d.verificationState.dueOn)}</p>` +
    verificationRows(d.verifications) + verifyForm);
  const reportForm = d.can.report ? capture(`/v1/assets/evidence?purpose=fault&asset=${encodeURIComponent(a.id)}`, 'Fault photos (optional)', d.myFaultPhotos, 'data-fault-photos') +
    form('/v1/assets/faults', 'fault-report', hidden('asset', a.id) + hidden('requestKey', key('wo')) + textarea('description', 'What is wrong', 'required minlength="10" maxlength="300"') +
      select('severity', 'Severity', [['normal', `Normal (due in ${assetsPolicy.dueDays.normal} days)`], ['high', `High (due in ${assetsPolicy.dueDays.high} days)`], ['urgent', `Urgent (due in ${assetsPolicy.dueDays.urgent} day)`]]) +
      '<p class="consequence">A work order is opened; the maintenance supervisor assigns it.</p>', 'Report fault')
    : a.openWorkOrderId ? `<p>A work order is already open for this asset.</p>` : '';
  const work = section('Faults and work orders', table({ caption: 'Work orders on this asset', head: ['Work order', 'Fault', 'Status'], attrs: 'data-asset-orders',
    rows: d.workOrders.map(w => [`<a data-opens-drawer href="${e(workOrderUrl(w.id))}" data-work-order="${e(w.number)}">${e(w.number)}</a><br><small>due ${e(w.dueBy)}</small>`, `${severityLabel(w.fault.severity)} · ${e(w.fault.description)}`, orderChip(w)]),
    empty: 'No faults reported.' }) + reportForm);
  const linked = d.evidence.filter(x => x.status === 'linked');
  return drawer({ id: 'asset-title', title: a.number, subtitle: `${a.name} · ${categoryLabel(a.category)}`, close: assetsUrl,
    body: `<dl data-asset-detail="${e(a.number)}:${a.status}:${a.condition}"><dt>Asset number</dt><dd>${e(a.number)} (permanent)</dd><dt>Location</dt><dd>${e(a.location)}</dd><dt>Condition</dt><dd>${conditionChip(a.condition)}</dd>` +
      `<dt>Status</dt><dd>${a.status === 'in_service' ? chip('In service', 'ok') : chip('Under maintenance', 'warn')}</dd>` + (a.make ? `<dt>Make and model</dt><dd>${e(a.make)}</dd>` : '') + (a.serialNumber ? `<dt>Serial number</dt><dd>${e(a.serialNumber)}</dd>` : '') +
      (a.acquiredOn ? `<dt>Acquired</dt><dd>${e(a.acquiredOn)}</dd>` : '') + `<dt>Registered</dt><dd>${e(a.registeredBy)} · ${e(ist(a.registeredAt))}</dd></dl>` +
      custody + verification + work + (linked.length ? section('Evidence photos', photos(linked, 'Evidence photo for ' + a.number, 'data-asset-photos')) : '') + trail(d.events) + `<h3>History</h3>${historyList(a.history)}` });
}
function orderDrawer(d: OrderDetail, choices: Choices) {
  const w = d.workOrder, me = d.personId;
  const assignForm = d.can.assign ? (() => {
    const options = choices.assignees.filter(x => x.personId !== me).map(x => [x.personId + '|' + x.assignmentId, `${x.personId} · ${x.kind === 'contractor' ? 'contractor' + (x.vendor ? ' (' + x.vendor + ')' : '') : 'temple maintenance staff'} · work binding ${x.workOrderRef}`] as [string, string]);
    return options.length ? form('/v1/assets/work-orders/assign', 'order-assign', hidden('workOrder', w.id) + select('assignee', w.assignee ? 'Reassign to' : 'Assign to', options) +
      '<p class="consequence">Only the assignee sees this order and records the repair. Reassigning removes the earlier assignee\'s access.</p>', w.assignee ? 'Reassign' : 'Assign work order')
      : '<p>No maintenance worker or contractor with a current work assignment at this temple.</p>';
  })() : '';
  const repairForm = d.can.repair ? capture(`/v1/assets/evidence?purpose=repair&workOrder=${encodeURIComponent(w.id)}`, `Repair photos (at least ${assetsPolicy.repairPhotosRequired})`, d.myRepairPhotos, 'data-repair-photos') +
    form('/v1/assets/work-orders/repair', 'order-repair', hidden('workOrder', w.id) + textarea('summary', 'What was done', 'required minlength="10" maxlength="400"') +
      select('conditionAfter', 'Condition after the repair', conditionOptions, 'good') + '<p class="consequence">Your photos above are linked to the repair. A different authorised person signs it off.</p>', 'Record repair') : '';
  const signOff = w.status === 'repaired' ? (d.can.signOff
    ? section('Sign-off', form('/v1/assets/work-orders/sign-off', 'order-sign-off', hidden('workOrder', w.id) + hidden('decision', 'approve') + input('note', 'Sign-off note', 'required minlength="5" maxlength="300"'), 'Sign off and close') +
      form('/v1/assets/work-orders/sign-off', 'order-rework', hidden('workOrder', w.id) + hidden('decision', 'reject') + input('note', 'What must be redone', 'required minlength="5" maxlength="300"'), 'Send back for rework', true))
    : d.can.signOffHeld ? section('Sign-off', '<p data-sign-off-blocked>You did this repair or are its assignee; a different authorised person signs it off.</p>') : '') : '';
  const fault = d.evidence.filter(x => x.purpose === 'fault' && x.status === 'linked'), repaired = d.evidence.filter(x => x.purpose === 'repair' && x.status === 'linked' && w.repair?.evidenceIds.includes(x.id));
  const assetLine = d.view === 'reader' ? `<a data-opens-drawer href="${e(assetUrl(d.asset.id))}" data-order-asset>${e(d.asset.number)}</a> · ${e(d.asset.name)}` : `${e(d.asset.number)} · ${e(d.asset.name)}`;
  return drawer({ id: 'order-title', title: 'Work order ' + w.number, subtitle: `${w.assetName} · ${w.location}`, close: assetsUrl,
    body: `<dl data-order-detail="${e(w.number)}:${w.status}${w.overdue ? ':overdue' : ''}"><dt>Status</dt><dd>${orderChip(w)}</dd><dt>Asset</dt><dd>${assetLine}<br><small>${e(d.asset.location)}</small></dd>` +
      (w.source?.module === 'housekeeping' ? `<dt>Raised from</dt><dd data-work-order-source="housekeeping:${e(w.source.roomLabel)}">Accommodation room ${e(w.source.roomLabel)} (housekeeping maintenance task)</dd>` : '') +
      `<dt>Fault</dt><dd>${severityLabel(w.fault.severity)} · ${e(w.fault.description)}<br><small>reported by ${e(w.fault.reportedBy)} (${e(w.fault.reportedRole)}) · ${e(ist(w.fault.reportedAt))}</small></dd><dt>Due</dt><dd>${e(w.dueBy)}</dd>` +
      `<dt>Assignee</dt><dd data-order-assignee="${e(w.assignee?.personId ?? 'none')}">${w.assignee ? `${e(w.assignee.personId)} · ${w.assignee.kind === 'contractor' ? 'contractor' + (w.assignee.vendor ? ' (' + e(w.assignee.vendor) + ')' : '') : 'temple staff'} · work binding ${e(w.assignee.workOrderRef)}<br><small>assigned by ${e(w.assignee.assignedBy)} · ${e(ist(w.assignee.at))}</small>` : 'Not assigned'}</dd>` +
      (w.repair ? `<dt>Repair</dt><dd data-order-repair="${e(w.repair.by)}">${e(w.repair.summary)}<br><small>${e(w.repair.by)} · ${e(ist(w.repair.at))} · condition after: ${e(w.repair.conditionAfter)} · ${w.repair.evidenceIds.length} photo(s)</small></dd>` : '') +
      (w.signOff ? `<dt>Sign-off</dt><dd data-order-sign-off="${e(w.signOff.by)}">${e(w.signOff.by)} (${e(w.signOff.role)}) · ${e(ist(w.signOff.at))} · ${e(w.signOff.note)}${w.signOff.authorityReference ? ` · authority ${e(w.signOff.authorityReference)}` : ''}</dd>` : '') + `</dl>` +
      (fault.length ? section('Fault photos', photos(fault, 'Fault photo for ' + w.number, 'data-fault-evidence')) : '') +
      (repaired.length ? section('Repair photos', photos(repaired, 'Repair photo for ' + w.number, 'data-repair-evidence')) : '') +
      (w.reworks.length ? section('Sent back for rework', table({ caption: 'Earlier repairs not accepted', head: ['Repair', 'Sent back'], rows: w.reworks.map(r => [`${e(r.repair.summary)}<br><small>${e(r.repair.by)} · ${e(ist(r.repair.at))}</small>`, `${e(r.rejectedBy)} · ${e(r.note)}`]), empty: '' })) : '') +
      (assignForm ? section('Assignment', assignForm) : '') + (repairForm ? section('Record the repair', repairForm) : '') + signOff + trail(d.events) + `<h3>History</h3>${historyList(w.history)}` });
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
export async function assetsTemplePage(assets: Assets, session: string, name: string, [b, c]: (string | undefined)[]): Promise<Routed> {
  const v = await assets.overview(session);
  const main = templePage(v, name);
  if (!b) return { main };
  if (b === 'new' && !c) return { main, drawer: newAssetDrawer(v) };
  if (b === 'items' && c) { const d = await optional(() => assets.asset(session, c)); return d ? { main, drawer: assetDrawer(d, await assets.choices(session)), scripts } : null; }
  if (b === 'work-orders' && c) { const d = await optional(() => assets.workOrder(session, c)); return d ? { main, drawer: orderDrawer(d, await assets.choices(session)), scripts } : null; }
  return null;
}

function ministryPage(v: MinistryView) {
  const rows = v.rows.map(r => [`<a data-opens-drawer href="${e(ministryAssetsTempleUrl(r.temple.id))}" data-ministry-assets="${e(r.temple.id)}">${e(r.temple.name)}</a>`, e(r.temple.jurisdiction), String(r.assets),
    `<span data-ministry-verified="${e(r.temple.id)}:${r.verified}">${r.verified}</span>`, String(r.due), String(r.unverified), String(r.discrepancy), String(r.openOrders),
    `<span data-ministry-overdue="${e(r.temple.id)}:${r.overdueOrders}">${r.overdueOrders ? chip(String(r.overdueOrders), 'danger') : '0'}</span>`, String(r.awaitingSignOff)]);
  return drawer({ id: 'page-title', title: 'Temple assets and maintenance', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + v.scope.jurisdiction : ''} · ${v.today} (IST)`, close: '/ministry',
    body: `<p class="note">Verification status and overdue maintenance for the temples in your scope only. Evidence photos and names stay with each temple.</p>` + pendingNote(v.pending) +
      section('Temples', table({ caption: 'Assets by temple', head: ['Temple', 'District', 'Assets', 'Verified', 'Due', 'Not verified', 'Discrepancy', 'Open orders', 'Overdue', 'Awaiting sign-off'],
        numeric: [2, 3, 4, 5, 6, 7, 8, 9], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-assets-table' })) });
}
function ministryTempleDrawer(t: MinistryTemple) {
  const assets = table({ caption: 'Assets', head: ['Asset', 'Category', 'Condition', 'Custodian', 'Verification'], attrs: 'data-ministry-temple-assets',
    rows: t.assets.map(a => [`${e(a.number)}<br><small>${e(a.name)} · ${e(a.location)}</small>`, e(categoryLabel(a.category)), conditionChip(a.condition), a.custodyAssigned ? 'Assigned' : chip('None', 'warn'),
      `<span data-ministry-asset-verification="${e(a.number)}:${a.verification}">${verificationChip(a.verification)}</span>${a.lastVerified ? `<br><small>last ${e(ist(a.lastVerified))}</small>` : ''}`]), empty: 'No assets registered.' });
  const orders = table({ caption: 'Open work orders', head: ['Work order', 'Asset', 'Severity', 'Due', 'Status'], attrs: 'data-ministry-temple-orders',
    rows: t.workOrders.map(w => [e(w.number), `${e(w.assetNumber)}<br><small>${e(w.assetName)}</small>`, severityLabel(w.severity), e(w.dueBy),
      `<span data-ministry-order="${e(w.number)}:${w.status}${w.overdue ? ':overdue' : ''}">${orderChip(w)}</span>`]), empty: 'No open work orders.' });
  return drawer({ id: 'ministry-temple-title', title: t.temple.name, subtitle: `${templeIdentifier(t.temple)} · ${t.temple.jurisdiction}`, close: ministryAssetsUrl,
    body: `<p data-ministry-temple-summary="${t.summary.assets}|${t.summary.verified}|${t.summary.overdueOrders}">${t.summary.assets} assets · ${t.summary.verified} verified · ${t.summary.due + t.summary.unverified} awaiting verification · ${t.summary.discrepancy} discrepancies · ${t.summary.openOrders} open orders (${t.summary.overdueOrders} overdue)</p>` +
      section('Verification status', assets) + section('Open and overdue work', orders) });
}
export async function assetsMinistryPage(assets: Assets, session: string, [b, c]: (string | undefined)[]): Promise<Routed> {
  const v = await assets.ministryView(session);
  const main = ministryPage(v);
  if (!b) return { main };
  if (b === 'temples' && c) return { main, drawer: ministryTempleDrawer(await assets.ministryTemple(session, c)) };
  return null;
}
