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
import { cardsFor, guideCard, help, nameOf, personOrId, repairStops, taskCard } from './assets-path.ts';
import type { AssetPeople } from './assets-path.ts';
import { roleLabel } from './module-milestones.ts';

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

// A repair in plain words for lists: what state it is in and who has it now.
function orderNow(w: { status: string; overdue?: boolean; assignee?: { personId: string } | null }, people?: AssetPeople, me?: string, can?: { assign?: boolean; signOff?: boolean }) {
  const holder = w.assignee ? (w.assignee.personId === me ? 'You are' : nameOf(people, w.assignee.personId) + ' is') : '';
  if (w.status === 'reported' && can?.assign) return 'Needs you: give it to a worker';
  if (w.status === 'repaired' && can?.signOff && w.assignee?.personId !== me) return 'Needs you: check and sign off';
  return w.status === 'reported' ? 'Waiting for the supervisor to give it to a worker' : w.status === 'assigned' ? `${holder} repairing it` : w.status === 'repaired' ? (w.assignee?.personId === me ? 'You repaired it; waiting for sign-off' : `Repaired by ${nameOf(people, w.assignee?.personId)}, waiting for sign-off`) : 'Closed';
}
// One repair as a scannable row: asset and place first, its state and who has it, when it is due, one button.
function orderCards(list: Overview['workOrders'], people?: AssetPeople, empty = 'Nothing here.', me?: string, can?: { assign?: boolean; signOff?: boolean }) {
  if (!list.length) return `<p class="empty">${e(empty)}</p>`;
  return `<ul class="asset-rows">${list.map(w => `<li data-row-order="${e(w.number)}:${w.status}"><div><strong>${e(w.assetName)}</strong><small>${e(w.location)} · ${e(severityLabel(w.fault.severity))} · due ${e(w.dueBy)}${w.overdue ? ' · <b class="asset-late">overdue</b>' : ''}</small>` +
    `<span>${e(orderNow(w, people, me, can))}</span></div><a class="button btn-secondary" data-opens-drawer href="${e(workOrderUrl(w.id))}">Open</a></li>`).join('')}</ul>`;
}
// What needs this person on the register page, in the order they would do it.
function yourWork(v: Overview, people?: AssetPeople) {
  const open = v.workOrders.filter(w => w.status !== 'closed');
  const me = v.personId;
  const groups: [string, Overview['workOrders']][] = [];
  if (v.mode === 'assigned') groups.push(['Repairs given to you', open.filter(w => w.status === 'assigned')], ['Waiting for sign-off', open.filter(w => w.status === 'repaired')]);
  else {
    if (v.can.assign) groups.push(['Faults to give to a worker', open.filter(w => w.status === 'reported')]);
    if (v.can.signOff) groups.push(['Repairs to check and sign off', open.filter(w => w.status === 'repaired' && w.repair?.by !== me && w.assignee?.personId !== me)]);
    groups.push(['Overdue repairs', open.filter(w => w.overdue && !groups.some(([, l]) => l.includes(w)))]);
  }
  const shown = groups.filter(([, l]) => l.length);
  if (!shown.length) return '';
  return `<div class="asset-yours" data-assets-yours>${shown.map(([title, l]) => `<h3>${e(title)} <span class="asset-count">${l.length}</span></h3>${orderCards(l, people, undefined, v.personId, v.can)}`).join('')}</div>`;
}

function templePage(v: Overview, templeName: string, people?: AssetPeople) {
  const nameCell = (id: string) => e(nameOf(people, id));
  const orders = table({ caption: v.mode === 'assigned' ? 'Work orders assigned to you' : 'Work orders', head: ['Work order', 'Asset', 'Severity', 'Due', 'Status', 'With'], attrs: 'data-work-orders',
    rows: v.workOrders.map(w => [`<a data-opens-drawer href="${e(workOrderUrl(w.id))}" data-work-order="${e(w.number)}">${e(w.number)}</a>`, `${e(w.assetName)}<br><small>${e(w.assetNumber)} · ${e(w.location)}</small>`,
      severityLabel(w.fault.severity), e(w.dueBy), `<span data-order-status="${e(w.number)}:${w.status}${w.overdue ? ':overdue' : ''}">${orderChip(w)}</span>`,
      w.assignee ? `${nameCell(w.assignee.personId)}<br><small>${w.assignee.kind === 'contractor' ? 'contractor' + (w.assignee.vendor ? ' · ' + e(w.assignee.vendor) : '') : 'temple staff'}</small>` : '—']),
    empty: v.mode === 'assigned' ? 'No work orders are assigned to you.' : 'No faults reported.' });
  if (v.mode === 'assigned') {
    const mine = v.workOrders.filter(w => w.status === 'assigned');
    const lead = mine.length ? `You have ${mine.length} repair${mine.length > 1 ? 's' : ''} to do. Open one, fix it, add a photo and say what you did.` : 'No repair is waiting for you. When the supervisor gives you one, it appears here.';
    return drawer({ id: 'page-title', title: 'My repairs', subtitle: `${templeName} · ${v.today} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview',
      body: `<p class="assets-lead" data-assigned-only>${e(lead)}</p>` + (yourWork(v, people) || orderCards([], people, 'No repairs are given to you right now.')) +
        cardsBlock(people, ['maintenance-supervisor'], 'Your supervisor') +
        `<details class="path-more"><summary>All my work orders (table)</summary><div class="path-more-body">${section('Work orders', orders)}<p class="note">You see only the work orders given to you. A different person signs off your repair.</p></div></details>` });
  }
  const assets = table({ caption: 'Asset register', head: ['Asset', 'Category', 'Location', 'Condition', 'Custodian', 'Verification', 'Work'], attrs: 'data-assets',
    rows: v.assets.map(a => [`<a data-opens-drawer href="${e(assetUrl(a.id))}" data-asset="${e(a.number)}">${e(a.name)}</a><br><small>${e(a.number)}</small>`, e(categoryLabel(a.category)), e(a.location),
      conditionChip(a.condition), a.custodian ? nameCell(a.custodian.personId) : chip('No custodian', 'warn'),
      `<span data-asset-verification="${e(a.number)}:${a.verificationState.state}">${verificationChip(a.verificationState.state, a.verificationState.state === 'verified' ? a.verificationState.dueOn : undefined)}</span>`,
      a.openWorkOrderId ? `<a data-opens-drawer href="${e(workOrderUrl(a.openWorkOrderId))}">${chip('Under repair', 'warn')}</a>` : chip('In service', 'ok')]),
    empty: v.can.register ? 'No assets yet. Press “Add an asset” to put the first one on the register.' : 'No assets registered yet.' });
  const lead = v.can.assign ? 'Faults reported here wait for you to give them to a worker. Finished repairs go to a works certifier.'
    : v.can.signOff ? 'Repairs that are finished wait here for your check and sign-off.'
    : v.can.register ? 'Every fixed asset of the temple, who looks after it and when it was last checked. Add new assets here.'
    : v.can.report ? 'Something broken? Open the asset and press “Report a fault”. The maintenance supervisor gives it to a worker.'
    : 'Temple assets, who looks after them, and repairs in progress.';
  const toCheck = v.assets.filter(a => a.verificationState.state !== 'verified').length;
  return drawer({ id: 'page-title', title: 'Assets and maintenance', subtitle: `${templeName} · ${v.today} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview',
    actions: (v.can.register ? `<a class="button" data-opens-drawer href="${newAssetUrl}" data-new-asset>Add an asset</a>` : '') + ` <a class="button btn-secondary" href="${assetsUrl}/lifecycle" data-asset-lifecycle>Values, moves and spares</a>`,
    body: `<p class="assets-lead">${e(lead)}</p>` + yourWork(v, people) +
      countLinks('Asset checks', [[v.assets.length, 'Assets on the register', 'assets'], [toCheck, 'Not checked or due a check', 'assets'],
        [v.workOrders.filter(w => w.status === 'repaired').length, 'Waiting for sign-off', 'orders'], [v.workOrders.filter(w => w.overdue).length, 'Overdue repairs', 'orders']]) +
      section('Assets', assets, { id: 'assets' }) + section('Repairs', orders, { id: 'orders' }) +
      `<details class="path-more"><summary>How assets and repairs work</summary><div class="path-more-body"><p>Every fixed asset keeps a permanent number. One named person (the custodian) looks after it and a different person checks it is still there and in order. A fault becomes a repair (work order): the maintenance supervisor gives it to a temple maintenance worker or a contractor, who fixes it and adds photos; then a works certifier who did not do the work signs it off. Every step is recorded.</p>${pendingNote(v.pending)}</div></details>` });
}
const cardsBlock = (people: AssetPeople | undefined, roles: string[], heading: string) => people ? `<div class="path-who asset-people"><b>${e(heading)}</b><div class="person-grid">${cardsFor(people, roles)}</div></div>` : '';
function newAssetDrawer(v: Overview) {
  const body = v.can.register ? '<p class="assets-lead">Put one fixed asset on the temple register. It gets a permanent number. Next you choose who looks after it.</p>' +
    form('/v1/assets/register', 'asset-register', hidden('requestKey', key('ast')) + input('name', 'What is it? (for example “Kitchen steam boiler”)', 'required minlength="3" maxlength="80"') +
      select('category', 'Kind of asset', assetsPolicy.categories) + input('location', 'Where is it? (for example “Annadana kitchen”)', 'required minlength="3" maxlength="120"') + select('condition', 'Condition today', conditionOptions, 'good') +
      `<details class="asset-optional"><summary>More details (optional)</summary>` + input('make', 'Make and model', 'maxlength="60"') + input('serialNumber', 'Serial number (must be different from other assets here)', 'maxlength="40" spellcheck="false"') +
      input('acquiredOn', 'Bought or received on', `type="date" max="${e(v.today)}"`) + '</details>' +
      '<p class="consequence">After saving: choose its custodian. A different person then checks it.</p>', 'Add to the register')
    : '<p>Assets are added by the asset custodian (storekeeper or estate clerk).</p>';
  return drawer({ id: 'asset-new-title', title: 'Add an asset', subtitle: 'Fixed asset', close: assetsUrl, body });
}
function verificationRows(list: AssetVerification[], people?: AssetPeople) {
  return table({ caption: 'Verifications', head: ['Check', 'Outcome', 'Seen', 'Evidence'], attrs: 'data-verifications',
    rows: list.map(v => [`${e(ist(v.verifiedAt))}<br><small>${e(nameOf(people, v.verifiedBy))} · ${e(v.number)}</small>`, `<span data-verification-outcome="${e(v.number)}:${v.outcome}">${v.outcome === 'verified' ? chip('Found as recorded', 'ok') : chip('Problem found', 'danger')}</span>`,
      `${e(v.conditionObserved)} · ${e(v.locationObserved)}<br><small>custodian ${e(nameOf(people, v.custodianAtTime))}</small>`, `${v.evidenceIds.length} photo${v.evidenceIds.length === 1 ? '' : 's'}${v.note ? `<br><small>${e(v.note)}</small>` : ''}`]),
    empty: 'Never checked.' });
}
function assetDrawer(d: AssetDetail, choices: Choices, people?: AssetPeople) {
  const a = d.asset, me = d.personId;
  const custodyForm = d.can.custody ? (() => {
    const options = choices.custodians.filter(c => c.personId !== me && c.personId !== a.custodian?.personId).map(c => [c.personId, `${nameOf(people, c.personId)} · ${roleLabel(c.role)}`] as [string, string]);
    return options.length ? form('/v1/assets/custody', 'custody-assign', hidden('asset', a.id) + hidden('version', String(a.version)) + select('custodian', a.custodian ? 'New custodian' : 'Who will look after it?', options) +
      input('reason', 'Why this person (for example “Works in the kitchen every day”)', 'required minlength="5" maxlength="200"') + '<p class="consequence">You cannot choose yourself. The custodian cannot check the asset; someone else does.</p>', a.custodian ? 'Change custodian' : 'Make them the custodian')
      : '<p>Nobody else at this temple can be the custodian yet. Ask the Executive Officer to add staff.</p>';
  })() : '';
  const verifyForm = d.can.verify ? capture(`/v1/assets/evidence?purpose=verification&asset=${encodeURIComponent(a.id)}`, 'Photo of the asset', d.myVerificationPhotos, 'data-verification-photos') +
      form('/v1/assets/verify', 'asset-verify', hidden('asset', a.id) + hidden('requestKey', key('ver')) + select('outcome', 'What did you find?', [['verified', 'Found where it should be, as recorded'], ['discrepancy', 'Problem: missing, moved or not as recorded']]) +
        select('conditionObserved', 'Condition you saw', conditionOptions, a.condition) + input('locationObserved', 'Where you found it', `required minlength="3" maxlength="120" value="${e(a.location)}"`) +
        textarea('note', 'Note (needed if you have no photo, or found a problem)', 'maxlength="300"') +
        '<p class="consequence">Your photo above is kept with this check. No photo? Write why.</p>', 'Record the check')
    : '';
  const blocked = !d.can.verify && d.can.verifyHeld ? `<p data-verify-blocked>${!a.custodian ? 'Give the asset a custodian before it can be checked.' : a.custodian.personId === me ? 'You look after this asset, so a different person must check it.' : 'You added this asset or chose its custodian, so a different person must check it.'}</p>` : '';
  const reportForm = d.can.report ? capture(`/v1/assets/evidence?purpose=fault&asset=${encodeURIComponent(a.id)}`, 'Photo of the fault (optional)', d.myFaultPhotos, 'data-fault-photos') +
    form('/v1/assets/faults', 'fault-report', hidden('asset', a.id) + hidden('requestKey', key('wo')) + textarea('description', 'What is wrong? (for example “Valve leaking steam near the gauge”)', 'required minlength="10" maxlength="300"') +
      select('severity', 'How urgent?', [['normal', `Normal (fix within ${assetsPolicy.dueDays.normal} days)`], ['high', `High (fix within ${assetsPolicy.dueDays.high} days)`], ['urgent', `Urgent (fix within ${assetsPolicy.dueDays.urgent} day)`]]) +
      '<p class="consequence">The maintenance supervisor gets it and gives it to a worker.</p>', 'Report the fault') : '';
  const due = d.verificationState.state;
  const custodianCard = a.custodian ? personOrId(people, a.custodian.personId, a.custodian.role, 'Looked after by') : roleEmptyCardFor('asset-custodian', 'Looked after by');
  const checkers = people ? cardsFor(people, ['asset-valuer'], 'Checked by', a.custodian?.personId) : '';
  // The one job for this viewer, in order: a custodian first, then the check, then a fault report.
  const job = !a.custodian && custodyForm && d.can.custody ? { eyebrow: 'Your turn', title: 'Choose who looks after it', detail: 'Every asset needs one named custodian. Pick someone who works near it every day.', act: custodyForm, key: 'custody' }
    : d.can.verify && due !== 'verified' ? { eyebrow: 'Your turn', title: due === 'discrepancy' ? 'Check it again' : 'Check this asset', detail: `Go to ${a.location}, look at it, take a photo and record what you found.`, act: verifyForm, key: 'verify' }
    : d.can.report ? { eyebrow: 'If something is wrong', title: 'Report a fault', detail: 'Say what is broken. A photo helps the worker.', act: reportForm, key: 'report' }
    : a.openWorkOrderId ? { eyebrow: 'Under repair', title: 'A repair is open for this asset', detail: 'Open the repair to see who is working on it.', act: `<a class="button path-action" data-opens-drawer href="${e(workOrderUrl(a.openWorkOrderId))}">Open the repair →</a>`, key: 'repair' }
    : { eyebrow: 'Nothing for you now', title: a.status === 'in_service' ? 'In service' : 'Under repair', detail: due === 'verified' ? `Last checked; next check due ${d.verificationState.dueOn}.` : 'This asset is waiting for its check by a different person.', act: '', key: 'none' };
  const others = [
    job.key !== 'custody' && custodyForm && d.can.custody ? section(a.custodian ? 'Change custodian' : 'Choose custodian', custodyForm) : '',
    job.key !== 'verify' && (verifyForm || blocked) ? section('Check this asset', blocked + verifyForm) : '',
    job.key !== 'report' && reportForm ? section('Report a fault', reportForm) : ''].join('');
  const linked = d.evidence.filter(x => x.status === 'linked');
  const facts = `<dl><dt>Asset number</dt><dd>${e(a.number)} (permanent)</dd><dt>Kind</dt><dd>${e(categoryLabel(a.category))}</dd><dt>Location</dt><dd>${e(a.location)}</dd><dt>Condition</dt><dd>${conditionChip(a.condition)}</dd>` +
    `<dt>Status</dt><dd>${a.status === 'in_service' ? chip('In service', 'ok') : chip('Under repair', 'warn')}</dd>` + (a.make ? `<dt>Make and model</dt><dd>${e(a.make)}</dd>` : '') + (a.serialNumber ? `<dt>Serial number</dt><dd>${e(a.serialNumber)}</dd>` : '') +
    (a.acquiredOn ? `<dt>Acquired</dt><dd>${e(a.acquiredOn)}</dd>` : '') + `<dt>Added by</dt><dd>${e(nameOf(people, a.registeredBy))} · ${e(ist(a.registeredAt))}</dd>` +
    (a.custodian ? `<dt>Custodian since</dt><dd>${e(ist(a.custodian.since))}<br><small>chosen by ${e(nameOf(people, a.custodian.assignedBy))} · ${e(a.custodian.reason)}</small></dd>` : '') + `</dl>`;
  const more = facts + (a.custodyHistory.length ? section('Earlier custodians', table({ caption: 'Earlier custodians', head: ['Custodian', 'From', 'Until'], rows: a.custodyHistory.map(c => [e(nameOf(people, c.personId)), e(ist(c.since)), e(ist(c.until))]), empty: '' })) : '') +
    section('Checks', verificationRows(d.verifications, people)) +
    section('Repairs on this asset', table({ caption: 'Work orders on this asset', head: ['Work order', 'Fault', 'Status'], attrs: 'data-asset-orders',
      rows: d.workOrders.map(w => [`<a data-opens-drawer href="${e(workOrderUrl(w.id))}" data-work-order="${e(w.number)}">${e(w.number)}</a><br><small>due ${e(w.dueBy)}</small>`, `${severityLabel(w.fault.severity)} · ${e(w.fault.description)}`, orderChip(w)]),
      empty: 'No faults reported.' })) + (linked.length ? section('Photos', photos(linked, 'Evidence photo for ' + a.number, 'data-asset-photos')) : '') + trail(d.events) + `<h3>History</h3>${historyList(a.history)}`;
  const status = `<p class="asset-status" data-verification-state="${due}">${conditionChip(a.condition)} ${verificationChip(due)}${due === 'unverified' ? '' : ' · next check ' + e(d.verificationState.dueOn)}</p>`;
  const card = taskCard({ kicker: a.name + ' · ' + a.location, eyebrow: job.eyebrow, title: job.title, detail: job.detail, act: job.act || undefined,
    cards: `<div class="asset-custodian" data-custody="${e(a.custodian?.personId ?? 'none')}">${custodianCard}</div>` + checkers, cardsHeading: 'People',
    help: help(people, ['asset-custodian', 'maintenance-supervisor'], me), more: others + more, moreLabel: 'More details and other actions',
    attr: `data-asset-detail="${e(a.number)}:${a.status}:${a.condition}" data-asset-job="${job.key}"` });
  return drawer({ id: 'asset-title', title: a.name, subtitle: `${a.number} · ${categoryLabel(a.category)}`, close: assetsUrl, body: status + card });
}
const roleEmptyCardFor = (role: string, heading: string) => `<div class="person-card person-empty" data-person-role="${e(role)}"><b class="person-heading">${e(heading)}</b><div class="person-row"><span class="person-avatar" aria-hidden="true">?</span><div><strong>Nobody yet</strong><small>No custodian chosen</small></div></div></div>`;
function orderDrawer(d: OrderDetail, choices: Choices, people?: AssetPeople) {
  const w = d.workOrder, me = d.personId;
  const assignOptions = d.can.assign ? choices.assignees.filter(x => x.personId !== me).map(x => [x.personId + '|' + x.assignmentId,
    `${nameOf(people, x.personId)} · ${x.kind === 'contractor' ? 'Contractor' + (x.vendor ? ' (' + x.vendor + ')' : '') : 'Temple maintenance worker'}`] as [string, string]) : [];
  const assignForm = d.can.assign ? (assignOptions.length ? form('/v1/assets/work-orders/assign', 'order-assign', hidden('workOrder', w.id) + select('assignee', w.assignee ? 'Give it instead to' : 'Who will fix it?', assignOptions) +
      '<p class="consequence">Only this person sees the repair and records it. Giving it to someone else removes the earlier person’s access.</p>', w.assignee ? 'Give it to them instead' : 'Give the repair')
      : '<p>Nobody at this temple can take repairs yet (a maintenance worker, or a contractor with a work binding). Ask the Executive Officer to add one.</p>') : '';
  const repairForm = d.can.repair ? capture(`/v1/assets/evidence?purpose=repair&workOrder=${encodeURIComponent(w.id)}`, `Photo of the finished work (at least ${assetsPolicy.repairPhotosRequired})`, d.myRepairPhotos, 'data-repair-photos') +
    form('/v1/assets/work-orders/repair', 'order-repair', hidden('workOrder', w.id) + textarea('summary', 'What did you do? (for example “Replaced the valve gasket and tested it”)', 'required minlength="10" maxlength="400"') +
      select('conditionAfter', 'Condition now', conditionOptions, 'good') + '<p class="consequence">Your photo above is kept with the repair. A works certifier then checks and signs it off.</p>', 'Send the repair for sign-off') : '';
  const fault = d.evidence.filter(x => x.purpose === 'fault' && x.status === 'linked'), repaired = d.evidence.filter(x => x.purpose === 'repair' && x.status === 'linked' && w.repair?.evidenceIds.includes(x.id));
  const repairShown = w.repair ? `<p class="asset-repair-note"><b>What was done:</b> ${e(w.repair.summary)} <small>(condition now: ${e(w.repair.conditionAfter)})</small></p>` + (repaired.length ? photos(repaired, 'Repair photo for ' + w.number, 'data-repair-evidence') : '') : '';
  const signOffForm = w.status === 'repaired' && d.can.signOff ? repairShown + form('/v1/assets/work-orders/sign-off', 'order-sign-off', hidden('workOrder', w.id) + hidden('decision', 'approve') + input('note', 'What you checked (for example “Checked under pressure, no leak”)', 'required minlength="5" maxlength="300"'), 'Sign off and close') +
      `<details class="decide-back"><summary>Not right? Send it back for rework</summary>${form('/v1/assets/work-orders/sign-off', 'order-rework', hidden('workOrder', w.id) + hidden('decision', 'reject') + input('note', 'What must be redone', 'required minlength="5" maxlength="300"'), 'Send back for rework', true)}</details>` : undefined;
  const held = w.status === 'repaired' && !d.can.signOff && d.can.signOffHeld ? repairShown + '<p data-sign-off-blocked>You did this repair or it was given to you, so a different works certifier signs it off.</p>' : w.status === 'repaired' ? repairShown : undefined;
  const stops = repairStops(w, d.can, people, { assign: assignForm || undefined, reassign: d.can.assign && w.status === 'assigned' ? assignForm : undefined, repair: repairForm || undefined, signOff: signOffForm, held });
  const assetLine = d.view === 'reader' ? `<a data-opens-drawer href="${e(assetUrl(d.asset.id))}" data-order-asset>${e(d.asset.name)}</a> · ${e(d.asset.number)}` : `${e(d.asset.name)} · ${e(d.asset.number)}`;
  const facts = `<dl><dt>Status</dt><dd>${orderChip(w)}</dd><dt>Asset</dt><dd>${assetLine}<br><small>${e(d.asset.location)}</small></dd>` +
    (w.source?.module === 'housekeeping' ? `<dt>Raised from</dt><dd data-work-order-source="housekeeping:${e(w.source.roomLabel)}">Accommodation room ${e(w.source.roomLabel)} (housekeeping maintenance task)</dd>` : '') +
    `<dt>Fault</dt><dd>${severityLabel(w.fault.severity)} · ${e(w.fault.description)}<br><small>reported by ${e(nameOf(people, w.fault.reportedBy))} (${e(roleLabel(w.fault.reportedRole))}) · ${e(ist(w.fault.reportedAt))}</small></dd><dt>Due</dt><dd>${e(w.dueBy)}</dd>` +
    `<dt>Given to</dt><dd>${w.assignee ? `${e(nameOf(people, w.assignee.personId))} · ${w.assignee.kind === 'contractor' ? 'contractor' + (w.assignee.vendor ? ' (' + e(w.assignee.vendor) + ')' : '') : 'temple staff'}<br><small>by ${e(nameOf(people, w.assignee.assignedBy))} · ${e(ist(w.assignee.at))} · work binding ${e(w.assignee.workOrderRef)}</small>` : 'Not yet'}</dd>` +
    (w.repair ? `<dt>Repair</dt><dd data-order-repair="${e(w.repair.by)}">${e(w.repair.summary)}<br><small>${e(nameOf(people, w.repair.by))} · ${e(ist(w.repair.at))} · condition after: ${e(w.repair.conditionAfter)} · ${w.repair.evidenceIds.length} photo(s)</small></dd>` : '') +
    (w.signOff ? `<dt>Sign-off</dt><dd data-order-sign-off="${e(w.signOff.by)}">${e(nameOf(people, w.signOff.by))} (${e(roleLabel(w.signOff.role))}) · ${e(ist(w.signOff.at))} · ${e(w.signOff.note)}${w.signOff.authorityReference ? ` · authority ${e(w.signOff.authorityReference)}` : ''}</dd>` : '') + `</dl>`;
  const more = facts + (fault.length ? section('Fault photos', photos(fault, 'Fault photo for ' + w.number, 'data-fault-evidence')) : '') +
    (repaired.length && w.status !== 'repaired' ? section('Repair photos', photos(repaired, 'Repair photo for ' + w.number, 'data-repair-evidence')) : '') +
    (w.reworks.length ? section('Sent back for rework', table({ caption: 'Earlier repairs not accepted', head: ['Repair', 'Sent back'], rows: w.reworks.map(r => [`${e(r.repair.summary)}<br><small>${e(nameOf(people, r.repair.by))} · ${e(ist(r.repair.at))}</small>`, `${e(nameOf(people, r.rejectedBy))} · ${e(r.note)}`]), empty: '' })) : '') +
    trail(d.events) + `<h3>History</h3>${historyList(w.history)}`;
  const lead = w.status === 'closed' ? 'Repaired, checked and closed. The asset is back in service.' : `${w.fault.description}${w.overdue ? ' · overdue' : ''}`;
  const card = guideCard({ kicker: `${severityLabel(w.fault.severity)} repair · ${w.assetName} · ${w.location}`, lead, stops, people, me, helpRoles: ['maintenance-supervisor', 'works-certifier'], more, attr: 'data-repair-path' });
  return drawer({ id: 'order-title', title: 'Repair of ' + w.assetName, subtitle: `${w.number} · ${w.location}`, close: assetsUrl,
    body: `<div class="asset-order-state" data-order-detail="${e(w.number)}:${w.status}${w.overdue ? ':overdue' : ''}" data-order-assignee="${e(w.assignee?.personId ?? 'none')}">${orderChip(w)} <span>${e(orderNow(w, people, me, d.can))}</span></div>` + card });
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
// `people`: who holds module 8's roles at this temple, by name and work mobile (read-only roster lookup); without it pages show person ids.
export async function assetsTemplePage(assets: Assets, session: string, name: string, [b, c]: (string | undefined)[], people?: AssetPeople): Promise<Routed> {
  const v = await assets.overview(session);
  const main = templePage(v, name, people);
  if (!b) return { main };
  if (b === 'new' && !c) return { main, drawer: newAssetDrawer(v) };
  if (b === 'items' && c) { const d = await optional(() => assets.asset(session, c)); return d ? { main, drawer: assetDrawer(d, await assets.choices(session), people), scripts } : null; }
  if (b === 'work-orders' && c) { const d = await optional(() => assets.workOrder(session, c)); return d ? { main, drawer: orderDrawer(d, await assets.choices(session), people), scripts } : null; }
  return null;
}

type EoLookup = (templeId: string) => Promise<AssetPeople>;
// A temple needs follow-up when work is overdue, a check found a problem, or assets were never checked.
const followUp = (r: MinistryView['rows'][number]) => [r.overdueOrders ? `${r.overdueOrders} overdue repair${r.overdueOrders > 1 ? 's' : ''}` : '', r.discrepancy ? `${r.discrepancy} check${r.discrepancy > 1 ? 's' : ''} found a problem` : '',
  r.unverified + r.due ? `${r.unverified + r.due} asset${r.unverified + r.due > 1 ? 's' : ''} not checked or due` : ''].filter(Boolean);
function ministryPage(v: MinistryView, eos: Map<string, AssetPeople>) {
  const rows = v.rows.map(r => [`<a data-opens-drawer href="${e(ministryAssetsTempleUrl(r.temple.id))}" data-ministry-assets="${e(r.temple.id)}">${e(r.temple.name)}</a>`, e(r.temple.jurisdiction), String(r.assets),
    `<span data-ministry-verified="${e(r.temple.id)}:${r.verified}">${r.verified}</span>`, String(r.due), String(r.unverified), String(r.discrepancy), String(r.openOrders),
    `<span data-ministry-overdue="${e(r.temple.id)}:${r.overdueOrders}">${r.overdueOrders ? chip(String(r.overdueOrders), 'danger') : '0'}</span>`, String(r.awaitingSignOff)]);
  const flagged = v.rows.filter(r => followUp(r).length);
  const cards = flagged.slice(0, 10).map(r => `<li data-follow-up="${e(r.temple.id)}"><div><strong>${e(r.temple.name)}</strong><span>${e(followUp(r).join(' · '))}</span>` +
    `<div class="person-grid">${eos.get(r.temple.id) ? cardsFor(eos.get(r.temple.id), ['executive-officer'], 'Executive Officer to call') : ''}</div></div>` +
    `<a class="button btn-secondary" data-opens-drawer href="${e(ministryAssetsTempleUrl(r.temple.id))}">See the temple</a></li>`).join('');
  const lead = flagged.length ? `${flagged.length} of ${v.rows.length} temple${v.rows.length > 1 ? 's' : ''} in your area ${flagged.length > 1 ? 'need' : 'needs'} a follow-up call. Overdue repairs come first.`
    : v.rows.length ? `All ${v.rows.length} temple${v.rows.length > 1 ? 's' : ''} in your area are up to date. Nothing to follow up today.` : 'No temples in your area yet.';
  return drawer({ id: 'page-title', title: 'Temple assets and maintenance', subtitle: `Temples in your area${v.scope.jurisdiction ? ' · district ' + v.scope.jurisdiction : ''} · ${v.today} (IST)`, close: '/ministry',
    body: `<p class="assets-lead">${e(lead)}</p>` + (cards ? `<div class="asset-yours"><h3>Follow up <span class="asset-count">${flagged.length}</span></h3><ul class="asset-rows asset-follow">${cards}</ul></div>` : '') +
      section('Temples', table({ caption: 'Assets by temple', head: ['Temple', 'District', 'Assets', 'Checked', 'Due a check', 'Never checked', 'Problem found', 'Open repairs', 'Overdue', 'Waiting for sign-off'],
        numeric: [2, 3, 4, 5, 6, 7, 8, 9], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-assets-table' })) +
      `<details class="path-more"><summary>What you see here</summary><div class="path-more-body"><p>Counts of checks and repairs for the temples in your area only. Photos and staff names stay with each temple; call its Executive Officer to follow up.</p>${pendingNote(v.pending)}</div></details>` });
}
function ministryTempleDrawer(t: MinistryTemple, eo?: AssetPeople) {
  const assets = table({ caption: 'Assets', head: ['Asset', 'Kind', 'Condition', 'Custodian', 'Check'], attrs: 'data-ministry-temple-assets',
    rows: t.assets.map(a => [`${e(a.name)}<br><small>${e(a.number)} · ${e(a.location)}</small>`, e(categoryLabel(a.category)), conditionChip(a.condition), a.custodyAssigned ? 'Chosen' : chip('None', 'warn'),
      `<span data-ministry-asset-verification="${e(a.number)}:${a.verification}">${verificationChip(a.verification)}</span>${a.lastVerified ? `<br><small>last ${e(ist(a.lastVerified))}</small>` : ''}`]), empty: 'No assets registered.' });
  const orders = table({ caption: 'Open work orders', head: ['Repair', 'Asset', 'How urgent', 'Due', 'Status'], attrs: 'data-ministry-temple-orders',
    rows: t.workOrders.map(w => [e(w.number), `${e(w.assetName)}<br><small>${e(w.assetNumber)}</small>`, severityLabel(w.severity), e(w.dueBy),
      `<span data-ministry-order="${e(w.number)}:${w.status}${w.overdue ? ':overdue' : ''}">${orderChip(w)}</span>`]), empty: 'No open repairs.' });
  const x = t.summary;
  const sentence = `${x.assets} assets: ${x.verified} checked, ${x.due + x.unverified} waiting for a check, ${x.discrepancy} with a problem found. ${x.openOrders} open repairs, ${x.overdueOrders} overdue.`;
  return drawer({ id: 'ministry-temple-title', title: t.temple.name, subtitle: `${templeIdentifier(t.temple)} · ${t.temple.jurisdiction}`, close: ministryAssetsUrl,
    body: `<p class="assets-lead" data-ministry-temple-summary="${x.assets}|${x.verified}|${x.overdueOrders}">${e(sentence)}</p>` +
      (eo ? `<div class="path-who asset-people"><b>Who to call</b><div class="person-grid">${cardsFor(eo, ['executive-officer'])}</div></div>` : '') +
      section('Open and overdue repairs', orders) + section('Checks of each asset', assets) });
}
// `eoOf`: the temple's Executive Officer by name and work mobile (read-only roster lookup) for the follow-up call.
export async function assetsMinistryPage(assets: Assets, session: string, [b, c]: (string | undefined)[], eoOf?: EoLookup): Promise<Routed> {
  const v = await assets.ministryView(session);
  const eos = new Map<string, AssetPeople>();
  if (eoOf) await Promise.all(v.rows.filter(r => followUp(r).length).slice(0, 10).map(async r => eos.set(r.temple.id, await eoOf(r.temple.id).catch(() => ({})))));
  const main = ministryPage(v, eos);
  if (!b) return { main };
  if (b === 'temples' && c) return { main, drawer: ministryTempleDrawer(await assets.ministryTemple(session, c), eoOf ? await eoOf(c).catch(() => undefined) : undefined) };
  return null;
}
