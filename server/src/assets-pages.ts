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
import { cardsFor, giverRoles, guideCard, heldRoles, help, nameOf, personOrId, repairStops, taskCard } from './assets-path.ts';
import { decisionsBoard, registerBoard, registerUrl, repairsBoard, repairsUrl, reportBoard, reportUrl, todayBoard } from './assets-board.ts';
import type { Bills, Waiting } from './assets-board.ts';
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
    rows: events.map(x => [String(x.seq), `${e(x.action.replace(/^assets\./, '').replace(/[._]/g, ' '))}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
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
  return `<ul class="asset-rows">${list.map(w => `<li data-row-order="${e(w.number)}:${w.status}"><div><strong>${e(w.assetName)}</strong><small>${e(w.location)} · ${e(severityLabel(w.fault.severity))} · due ${e(shortDay(w.dueBy))}${w.overdue ? ' · <b class="asset-late">overdue</b>' : ''}</small>` +
    `<span>${e(orderNow(w, people, me, can))}</span></div><a class="button btn-secondary" href="${e(workOrderUrl(w.id))}">Open</a></li>`).join('')}</ul>`;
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
    rows: v.workOrders.map(w => [`<a href="${e(workOrderUrl(w.id))}" data-work-order="${e(w.number)}">${e(w.number)}</a>`, `${e(w.assetName)}<br><small>${e(w.assetNumber)} · ${e(w.location)}</small>`,
      severityLabel(w.fault.severity), e(w.dueBy), `<span data-order-status="${e(w.number)}:${w.status}${w.overdue ? ':overdue' : ''}">${orderChip(w)}</span>`,
      w.assignee ? `${nameCell(w.assignee.personId)}<br><small>${w.assignee.kind === 'contractor' ? 'contractor' + (w.assignee.vendor ? ' · ' + e(w.assignee.vendor) : '') : 'temple staff'}</small>` : '—']),
    empty: v.mode === 'assigned' ? 'No work orders are assigned to you.' : 'No faults reported.' });
  if (v.mode === 'assigned') {
    const mine = v.workOrders.filter(w => w.status === 'assigned');
    const lead = mine.length ? `You have ${mine.length} repair${mine.length > 1 ? 's' : ''} to do. Open one, fix it, add a photo and say what you did.` : 'No repair is waiting for you. When the maintenance administrator gives you one, it appears here.';
    // Mockup W2: repairs given to you, then the ones waiting for sign-off, then who gives you repairs.
    const job = (w: Overview['workOrders'][number], right: string, line: string) => `<div class="pa-job" data-row-order="${e(w.number)}:${w.status}"><div><b>${e(w.assetName)} · ${e(w.location)}</b><span>${e(line)}</span></div><div>${right}</div></div>`;
    const given = mine.map(w => job(w, `<a class="button" href="${e(workOrderUrl(w.id))}">Do the repair</a>`, `${severityLabel(w.fault.severity)} · due ${shortDay(w.dueBy)}${w.overdue ? ' · overdue' : ''} · “${w.fault.description}”`)).join('');
    const waitingOn = v.workOrders.filter(w => w.status === 'repaired').map(w => job(w, chip('Waiting for sign-off', 'warn'), `You repaired it${w.repair ? ' on ' + shortDay(w.repair.at.slice(0, 10)) : ''} · someone who did not give it out signs off`)).join('');
    const givers = heldRoles(people, giverRoles);
    return drawer({ id: 'page-title', title: 'My repairs', subtitle: `${templeName} · ${dayLine(v.today)}`, close: '/temple', back: '/temple', backLabel: 'Overview',
      body: `<p class="assets-lead" data-assigned-only>${e(lead)}</p><div class="pa-page" data-am-page="my-repairs" data-assets-yours>` +
        `<div class="pa-card"><h2>Repairs given to you</h2>${given || '<p class="pa-none">No repairs are given to you right now.</p>'}</div>` +
        (waitingOn ? `<div class="pa-card"><h2>Waiting for sign-off</h2>${waitingOn}</div>` : '') +
        (people && givers.some(r => people[r]?.length) ? `<div class="pa-card"><h2>Who gives you repairs</h2><div class="person-grid">${cardsFor(people, givers)}</div></div>` : '') +
        `<details class="path-more"><summary>All my work orders (table)</summary><div class="path-more-body">${section('Work orders', orders)}<p class="note">You see only the work orders given to you. A different person signs off your repair.</p></div></details></div>` });
  }
  return todayPage(v, templeName, people, []);
}
const howItWorks = (v: Overview) => `<details class="path-more"><summary>How assets and repairs work</summary><div class="path-more-body"><p>Every fixed asset keeps a permanent number. One named person (the custodian) looks after it and a different person checks it is still there and in order. A fault becomes a repair (work order): the maintenance administrator gives it to a temple maintenance worker or a contractor, who fixes it and adds photos; then someone who neither did the work nor gave it out signs it off (the Executive Officer when the administrator gave it out). Every step is recorded.</p>${pendingNote(v.pending)}</div></details>`;
function todayPage(v: Overview, templeName: string, people: AssetPeople | undefined, waiting: Waiting[], decider = false, bills?: Bills) {
  if (decider) return drawer({ id: 'page-title', title: 'Assets and maintenance', subtitle: `${templeName} · ${dayLine(v.today)}`, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: `<p class="assets-lead">What waits for your decision, then how the temple's assets stand.</p>` + decisionsBoard(v, people, waiting, bills) + howItWorks(v) });
  return drawer({ id: 'page-title', title: 'Assets today', subtitle: `${templeName} · ${dayLine(v.today)}`, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: `<p class="assets-lead">Everything in assets that needs you, in the order to do it.</p>` + todayBoard(v, people, waiting) + howItWorks(v) });
}
function registerPage(v: Overview, templeName: string, people: AssetPeople | undefined, query: URLSearchParams, scan: boolean) {
  return drawer({ id: 'page-title', title: 'Asset register', subtitle: templeName, close: assetsUrl, back: assetsUrl, backLabel: 'Assets today',
    body: `<p class="assets-lead">Every asset of the temple. Open one to choose who looks after it, check it, report a fault, value, move or tag it.</p>` + registerBoard(v, people, query, { scan }) });
}
function repairsPage(v: Overview, templeName: string, people: AssetPeople | undefined, eoSigns: boolean) {
  return drawer({ id: 'page-title', title: 'Repairs', subtitle: templeName, close: assetsUrl, back: assetsUrl, backLabel: 'Assets today',
    body: `<p class="assets-lead">Every repair moves left to right: it is given to a worker, the worker repairs it with a photo, then someone who neither did it nor gave it out signs it off.</p>` + repairsBoard(v, people, eoSigns) });
}
function checkPage(v: Overview, templeName: string, people: AssetPeople | undefined, chosen: AssetDetail | null, moves: Waiting[]) {
  const me = v.personId;
  const list = v.assets.filter(a => a.verificationState.state !== 'verified');
  const rows = list.map(a => [`<b>${e(a.name)}</b><br><small>${e(a.number)}</small>`, e(a.location), a.verificationState.state === 'discrepancy' ? chip('Problem found', 'danger') : a.verificationState.state === 'due' ? chip('Due', 'warn') : chip('Never', 'warn'),
    !a.custodian ? '<small>Needs a custodian first</small>' : a.custodian.personId === me ? '<small>You look after it</small>' : `<a class="button" href="${checkUrl}?asset=${encodeURIComponent(a.id)}#check" data-check-asset="${e(a.number)}">Check it</a>`]);
  const table_ = rows.length ? `<table class="am-plain" data-am-to-check><thead><tr><th>Asset</th><th>Where</th><th>Last check</th><th></th></tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="pa-none">Every asset is checked. Nothing to do.</p>';
  const a = chosen?.asset;
  const blockedWhy = a && !chosen!.can.verify ? (!a.custodian ? 'Give the asset a custodian before it can be checked.' : a.custodian.personId === me ? 'You look after this asset, so a different person must check it.' : 'You added this asset or chose its custodian, so a different person must check it.') : '';
  const form_ = a ? `<div class="pa-card" id="check"><h2>Check: ${e(a.name)}</h2><p class="pa-lead">Added by ${e(nameOf(people, a.registeredBy))}${a.custodian ? ' · looked after by ' + e(nameOf(people, a.custodian.personId)) : ''}</p>${blockedWhy ? `<p data-verify-blocked>${e(blockedWhy)}</p>` : verifyFormFor(chosen!)}</div>` : '';
  const movesCard = moves.length ? `<div class="pa-card"><h2>Moves to confirm</h2>${moves.map(([t, d, href]) => `<div class="pa-job"><div><b>${e(t)}</b><span>${e(d)}</span></div><div><a class="button btn-secondary" data-opens-drawer href="${e(href)}">It arrived</a></div></div>`).join('')}</div>` : '';
  return drawer({ id: 'page-title', title: 'Check assets', subtitle: templeName, close: assetsUrl, back: assetsUrl, backLabel: 'Assets and maintenance',
    body: `<p class="assets-lead">Go to each asset, look at it, take a photo and record what you found.</p><div class="pa-page" data-am-page="check"><div class="pa-card"><h2>Assets to check</h2>${table_}</div>${form_}${movesCard}</div>` });
}
const checkUrl = assetsUrl + '/check';
function reportPage(v: Overview, templeName: string, people: AssetPeople | undefined, chosen: AssetDetail | null) {
  const giver = (people?.[heldRoles(people, giverRoles)[0]] ?? []).find(p => !p.you);
  return drawer({ id: 'page-title', title: 'Report a fault', subtitle: templeName, close: assetsUrl, back: assetsUrl, backLabel: 'Assets and maintenance',
    body: `<p class="assets-lead">Something broken? Tell the maintenance administrator${giver ? ', ' + e(giver.name) : ''}.</p>` + reportBoard(v, people, chosen && chosen.can.report ? { id: chosen.asset.id, form: reportFormFor(chosen) } : null) });
}
const shortDay = (iso: string) => new Date(iso + 'T00:00:00+05:30').toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
const dayLine = (iso: string) => new Date(iso + 'T00:00:00+05:30').toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const cardsBlock = (people: AssetPeople | undefined, roles: string[], heading: string) => people ? `<div class="path-who asset-people"><b>${e(heading)}</b><div class="person-grid">${cardsFor(people, roles)}</div></div>` : '';
function newAssetDrawer(v: Overview) {
  const body = v.can.register ? '<p class="assets-lead">Put one fixed asset on the temple register. It gets a permanent number. Next you choose who looks after it.</p>' +
    form('/v1/assets/register', 'asset-register', hidden('requestKey', key('ast')) + input('name', 'What is it? (for example “Kitchen steam boiler”)', 'required minlength="3" maxlength="80"') +
      select('category', 'Kind of asset', assetsPolicy.categories) + input('location', 'Where is it? (for example “Annadana kitchen”)', 'required minlength="3" maxlength="120"') + select('condition', 'Condition today', conditionOptions, 'good') +
      `<details class="asset-optional"><summary>More details (optional)</summary>` + input('make', 'Make and model', 'maxlength="60"') + input('serialNumber', 'Serial number (must be different from other assets here)', 'maxlength="40" spellcheck="false"') +
      input('acquiredOn', 'Bought or received on', `type="date" max="${e(v.today)}"`) + '</details>' +
      '<p class="consequence">After saving: choose its custodian. A different person then checks it.</p>', 'Add to the register')
    : '<p>Assets are added by the asset custodian (storekeeper or estate clerk).</p>';
  return drawer({ id: 'page-title', title: 'Add an asset', subtitle: 'It gets a number like AST/000013 that never changes.', close: registerUrl, back: registerUrl, backLabel: 'Asset register', body: `<div class="pa-page" data-am-page="new"><div class="pa-card am-form">${body}</div></div>` });
}
function verificationRows(list: AssetVerification[], people?: AssetPeople) {
  return table({ caption: 'Verifications', head: ['Check', 'Outcome', 'Seen', 'Evidence'], attrs: 'data-verifications',
    rows: list.map(v => [`${e(ist(v.verifiedAt))}<br><small>${e(nameOf(people, v.verifiedBy))} · ${e(v.number)}</small>`, `<span data-verification-outcome="${e(v.number)}:${v.outcome}">${v.outcome === 'verified' ? chip('Found as recorded', 'ok') : chip('Problem found', 'danger')}</span>`,
      `${e(v.conditionObserved)} · ${e(v.locationObserved)}<br><small>custodian ${e(nameOf(people, v.custodianAtTime))}</small>`, `${v.evidenceIds.length} photo${v.evidenceIds.length === 1 ? '' : 's'}${v.note ? `<br><small>${e(v.note)}</small>` : ''}`]),
    empty: 'Never checked.' });
}
// The independent check of one asset (same form on the asset page and on Check assets).
function verifyFormFor(d: AssetDetail) {
  const a = d.asset;
  return d.can.verify ? capture(`/v1/assets/evidence?purpose=verification&asset=${encodeURIComponent(a.id)}`, 'Photo of the asset', d.myVerificationPhotos, 'data-verification-photos') +
      form('/v1/assets/verify', 'asset-verify', hidden('asset', a.id) + hidden('requestKey', key('ver')) + select('outcome', 'What did you find?', [['verified', 'Found where it should be, as recorded'], ['discrepancy', 'Problem: missing, moved or not as recorded']]) +
        select('conditionObserved', 'Condition you saw', conditionOptions, a.condition) + input('locationObserved', 'Where you found it', `required minlength="3" maxlength="120" value="${e(a.location)}"`) +
        textarea('note', 'Note (needed if you have no photo, or found a problem)', 'maxlength="300"') +
        '<p class="consequence">Your photo above is kept with this check. No photo? Write why.</p>', 'Record the check')
    : '';
}
// The fault report for one asset (same form on the asset drawer and on "Report a fault").
function reportFormFor(d: AssetDetail) {
  return d.can.report ? capture(`/v1/assets/evidence?purpose=fault&asset=${encodeURIComponent(d.asset.id)}`, 'Photo of the fault (optional)', d.myFaultPhotos, 'data-fault-photos') +
    form('/v1/assets/faults', 'fault-report', hidden('asset', d.asset.id) + hidden('requestKey', key('wo')) + textarea('description', 'What is wrong? (for example “Valve leaking steam near the gauge”)', 'required minlength="10" maxlength="300"') +
      select('severity', 'How urgent?', [['normal', `Normal (fix within ${assetsPolicy.dueDays.normal} days)`], ['high', `High (fix within ${assetsPolicy.dueDays.high} days)`], ['urgent', `Urgent (fix within ${assetsPolicy.dueDays.urgent} day)`]]) +
      '<p class="consequence">The maintenance administrator gets it and gives it to a worker.</p>', 'Report the fault') : '';
}
function assetPage(d: AssetDetail, choices: Choices, people?: AssetPeople) {
  const a = d.asset, me = d.personId;
  const custodyForm = d.can.custody ? (() => {
    const options = choices.custodians.filter(c => c.personId !== me && c.personId !== a.custodian?.personId).map(c => [c.personId, `${nameOf(people, c.personId)} · ${roleLabel(c.role)}`] as [string, string]);
    return options.length ? form('/v1/assets/custody', 'custody-assign', hidden('asset', a.id) + hidden('version', String(a.version)) + select('custodian', a.custodian ? 'New custodian' : 'Who will look after it?', options) +
      input('reason', 'Why this person (for example “Works in the kitchen every day”)', 'required minlength="5" maxlength="200"') + '<p class="consequence">You cannot choose yourself. The custodian cannot check the asset; someone else does.</p>', a.custodian ? 'Change custodian' : 'Make them the custodian')
      : '<p>Nobody else at this temple can be the custodian yet. Ask the Executive Officer to add staff.</p>';
  })() : '';
  const verifyForm = verifyFormFor(d);
  const blocked = !d.can.verify && d.can.verifyHeld ? `<p data-verify-blocked>${!a.custodian ? 'Give the asset a custodian before it can be checked.' : a.custodian.personId === me ? 'You look after this asset, so a different person must check it.' : 'You added this asset or chose its custodian, so a different person must check it.'}</p>` : '';
  const reportForm = reportFormFor(d);
  const due = d.verificationState.state;
  const custodianCard = a.custodian ? personOrId(people, a.custodian.personId, a.custodian.role, 'Looked after by') : roleEmptyCardFor('asset-custodian', 'Looked after by');
  // The last check by name; with none yet, who may check it (a custodian or valuer who neither looks after it, added it nor chose its custodian, MA-3).
  const last = d.verifications[0];
  const barred = [a.custodian?.personId, a.registeredBy, a.custodian?.assignedBy].filter((x): x is string => !!x);
  const canCheck = people ? ['asset-custodian', 'asset-valuer'].flatMap(r => (people[r] ?? []).filter(p => !barred.includes(p.personId ?? '') && !barred.includes(p.login ?? '')).map(p => ({ p, r })))
    .filter((x, i, all) => all.findIndex(y => (y.p.personId ?? y.p.login) === (x.p.personId ?? x.p.login)) === i).slice(0, 2) : [];
  const checkers = last ? personOrId(people, last.verifiedBy, 'asset-custodian', 'Last checked by')
    : people ? (canCheck.length ? canCheck.map(x => personOrId(people, x.p.personId ?? x.p.login ?? '', x.r, 'Can check it')).join('') : roleEmptyCardFor('asset-custodian', 'Can check it')) : '';
  // The one job for this viewer, in order: a custodian first, then the check, then a fault report.
  const job = !a.custodian && custodyForm && d.can.custody ? { eyebrow: 'Your turn', title: 'Choose who looks after it', detail: 'Every asset needs one named custodian. Pick someone who works near it every day.', act: custodyForm, key: 'custody' }
    : d.can.verify && due !== 'verified' ? { eyebrow: 'Your turn', title: due === 'discrepancy' ? 'Check it again' : 'Check this asset', detail: `Go to ${a.location}, look at it, take a photo and record what you found.`, act: verifyForm, key: 'verify' }
    : d.can.report ? { eyebrow: 'If something is wrong', title: 'Report a fault', detail: 'Say what is broken. A photo helps the worker.', act: reportForm, key: 'report' }
    : a.openWorkOrderId ? { eyebrow: 'Under repair', title: 'A repair is open for this asset', detail: 'Open the repair to see who is working on it.', act: `<a class="button path-action" href="${e(workOrderUrl(a.openWorkOrderId))}">Open the repair →</a>`, key: 'repair' }
    : { eyebrow: 'Nothing for you now', title: a.status === 'in_service' ? 'In service' : 'Under repair', detail: due === 'verified' ? `Last checked; next check due ${d.verificationState.dueOn}.` : 'This asset is waiting for its check by a different person.', act: '', key: 'none' };
  const _others = [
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
      rows: d.workOrders.map(w => [`<a href="${e(workOrderUrl(w.id))}" data-work-order="${e(w.number)}">${e(w.number)}</a><br><small>due ${e(w.dueBy)}</small>`, `${severityLabel(w.fault.severity)} · ${e(w.fault.description)}`, orderChip(w)]),
      empty: 'No faults reported.' })) + (linked.length ? section('Photos', photos(linked, 'Evidence photo for ' + a.number, 'data-asset-photos')) : '') + trail(d.events) + `<h3>History</h3>${historyList(a.history)}`;
  // Page layout (approved mockup A3): status chips; "Next step for this asset" beside "About it"; "What you can do" as cards, each opening its form.
  const pill = (t: string, tone: 'ok' | 'warn' | 'danger' | 'neutral' = 'neutral') => chip(t, tone);
  const status = `<p class="asset-status am-chips" data-verification-state="${due}">${conditionChip(a.condition)} ${verificationChip(due)}${a.status === 'in_service' ? '' : ' ' + chip('Under repair', 'warn')}${due === 'unverified' ? '' : ' <small>next check ' + e(shortDay(d.verificationState.dueOn)) + '</small>'}</p>`;
  const checkerNames = canCheck.map(x => x.p.name);
  const why = a.custodian?.personId === me ? 'You look after it, so you cannot.' : a.registeredBy === me ? 'You added it, so you cannot.' : a.custodian?.assignedBy === me ? 'You chose its custodian, so you cannot.' : '';
  const steps: string[] = [];
  const row = (title: string, text: string, right: string, attr = '') => `<div class="pa-job"${attr}><div><b>${e(title)}</b><span>${e(text)}</span></div><div>${right}</div></div>`;
  if (!a.custodian) steps.push(row('Choose who looks after it', d.can.custody ? 'Every asset needs one named custodian. Pick someone who works near it every day.' : 'The asset custodian chooses one named person.', d.can.custody ? '' : pill('Waiting', 'warn')));
  if (due !== 'verified') steps.push(row(due === 'discrepancy' ? 'Check it again' : 'Check it', d.can.verify ? `Go to ${a.location}, look at it, take a photo and record what you found.`
    : `${checkerNames.length ? checkerNames.join(' or ') : 'Another custodian'} goes to ${a.location}, takes a photo and records what they found.${why ? ' ' + why : ''}`, d.can.verify ? '' : pill(checkerNames.length ? `${checkerNames[0].split(' ')[0]}'s turn` : 'Waiting', 'warn')));
  if (a.openWorkOrderId) { const w = d.workOrders.find(x => x.id === a.openWorkOrderId);
    steps.push(row(`Repair ${w?.number ?? ''} is open`, w ? `${w.fault.description} · reported by ${nameOf(people, w.fault.reportedBy)}` : 'Open the repair to see who has it.', `<a class="button btn-secondary" href="${e(workOrderUrl(a.openWorkOrderId))}">Open the repair</a>`)); }
  if (!steps.length) steps.push(row('Nothing waiting', due === 'verified' ? `Checked; next check due ${shortDay(d.verificationState.dueOn)}.` : 'In service.', ''));
  const nextAct = job.key === 'custody' || job.key === 'verify' ? `<div class="am-act">${job.act}</div>` : '';
  const nextCard = `<div class="pa-card" data-asset-detail="${e(a.number)}:${a.status}:${a.condition}" data-asset-job="${job.key}"><h2>Next step for this asset</h2>${steps.join('')}${nextAct}</div>`;
  const about = ((rows: string[][]) => `<table class="am-about" data-am-about><tbody>${rows.map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`).join('')}</tbody></table>`)([['Number', e(a.number)], ['Kind', e(categoryLabel(a.category))], ['Where', e(a.location)],
    ...(a.make || a.serialNumber ? [['Make and serial', e([a.make, a.serialNumber].filter(Boolean).join(' · '))]] : []), ...(a.acquiredOn ? [['Bought on', e(shortDay(a.acquiredOn))]] : []),
    ['Added by', e(nameOf(people, a.registeredBy))]]);
  const aboutCard = `<div class="pa-card"><h2>About it</h2>${about}</div>`;
  const open = (label: string, inner: string, attr = '') => `<details class="am-do"${attr}><summary class="button btn-secondary">${e(label)}</summary><div class="am-do-body">${inner}</div></details>`;
  const life = '/temple/assets/lifecycle/assets/' + encodeURIComponent(a.id);
  const tile = (title: string, text: string, act: string) => `<div class="pa-card am-can"><h3>${e(title)}</h3><p>${text}</p>${act}</div>`;
  const tiles = [
    tile('Who looks after it', `<span class="asset-custodian" data-custody="${e(a.custodian?.personId ?? 'none')}">${a.custodian ? e(nameOf(people, a.custodian.personId)) : 'Nobody yet'}</span>`,
      job.key !== 'custody' && custodyForm && d.can.custody ? open(a.custodian ? 'Change custodian' : 'Choose custodian', custodyForm) : ''),
    tile('Check it', last ? `Last checked by ${e(nameOf(people, last.verifiedBy))} on ${e(shortDay(last.verifiedAt.slice(0, 10)))}.` : 'Never checked.',
      job.key !== 'verify' && (verifyForm || blocked) ? (verifyForm ? open('Check it now', blocked + verifyForm) : blocked) : ''),
    tile('Report a fault', 'Kitchen, rooms and asset staff can. It goes to the maintenance administrator to give to a worker.', reportForm ? open('Report a fault', reportForm) : ''),
    tile('Value, move or remove', 'The Executive Officer or a finance approver, never the person who asked, decides.', `<a class="button btn-secondary" href="${e(life)}" data-opens-drawer>Record value, move or remove</a>`),
    tile('QR tag and planned work', 'Print a tag to stick on it; add regular servicing.', `<a class="button btn-secondary" href="${e(life)}" data-opens-drawer>QR tag and planned work</a>`),
    tile('History', `${d.events?.length ?? a.history.length} events · who did what and when`, open('See history', more)),
  ].join('');
  const people_ = `<div class="pa-card"><h2>People</h2><div class="person-grid">${custodianCard}${checkers}</div>${help(people, ['asset-custodian', ...giverRoles], me)}</div>`;
  return drawer({ id: 'page-title', title: a.name, subtitle: `${a.location} · ${categoryLabel(a.category)}`, close: registerUrl, back: registerUrl, backLabel: `Asset register · ${a.number}`,
    body: status + `<div class="pa-page" data-am-page="asset"><div class="pa-two">${nextCard}${aboutCard}</div><div class="pa-card"><h2>What you can do</h2><div class="am-grid">${tiles}</div></div>${people_}</div>` });
}
const roleEmptyCardFor = (role: string, heading: string) => `<div class="person-card person-empty" data-person-role="${e(role)}"><b class="person-heading">${e(heading)}</b><div class="person-row"><span class="person-avatar" aria-hidden="true">?</span><div><strong>Nobody yet</strong><small>${role === 'asset-custodian' && heading === 'Looked after by' ? 'No custodian chosen' : 'Nobody else can do this yet'}</small></div></div></div>`;
function orderPage(d: OrderDetail, choices: Choices, people?: AssetPeople) {
  const w = d.workOrder, me = d.personId;
  const assignOptions = d.can.assign ? choices.assignees.filter(x => x.personId !== me).map(x => [x.personId + '|' + x.assignmentId,
    `${nameOf(people, x.personId)} · ${x.kind === 'contractor' ? 'Contractor' + (x.vendor ? ' (' + x.vendor + ')' : '') : 'Temple maintenance worker'}`] as [string, string]) : [];
  const assignForm = d.can.assign ? (assignOptions.length ? form('/v1/assets/work-orders/assign', 'order-assign', hidden('workOrder', w.id) + select('assignee', w.assignee ? 'Give it instead to' : 'Who will fix it?', assignOptions) +
      '<p class="consequence">Only this person sees the repair and records it. Giving it to someone else removes the earlier person’s access.</p>', w.assignee ? 'Give it to them instead' : 'Give the repair')
      : '<p>Nobody at this temple can take repairs yet (a maintenance worker, or a contractor with a work binding). Ask the Executive Officer to add one.</p>') : '';
  const repairForm = d.can.repair ? capture(`/v1/assets/evidence?purpose=repair&workOrder=${encodeURIComponent(w.id)}`, `Photo of the finished work (at least ${assetsPolicy.repairPhotosRequired})`, d.myRepairPhotos, 'data-repair-photos') +
    form('/v1/assets/work-orders/repair', 'order-repair', hidden('workOrder', w.id) + textarea('summary', 'What did you do? (for example “Replaced the valve gasket and tested it”)', 'required minlength="10" maxlength="400"') +
      select('conditionAfter', 'Condition now', conditionOptions, 'good') + '<p class="consequence">Your photo above is kept with the repair. Someone who neither did it nor gave it out then checks and signs it off.</p>', 'Send the repair for sign-off') : '';
  const fault = d.evidence.filter(x => x.purpose === 'fault' && x.status === 'linked'), repaired = d.evidence.filter(x => x.purpose === 'repair' && x.status === 'linked' && w.repair?.evidenceIds.includes(x.id));
  const repairShown = w.repair ? `<p class="asset-repair-note"><b>What was done:</b> ${e(w.repair.summary)} <small>(condition now: ${e(w.repair.conditionAfter)})</small></p>` + (repaired.length ? photos(repaired, 'Repair photo for ' + w.number, 'data-repair-evidence') : '') : '';
  const signOffForm = w.status === 'repaired' && d.can.signOff ? repairShown + form('/v1/assets/work-orders/sign-off', 'order-sign-off', hidden('workOrder', w.id) + hidden('decision', 'approve') + input('note', 'What you checked (for example “Checked under pressure, no leak”)', 'required minlength="5" maxlength="300"'), 'Sign off and close') +
      `<details class="decide-back"><summary>Not right? Send it back for rework</summary>${form('/v1/assets/work-orders/sign-off', 'order-rework', hidden('workOrder', w.id) + hidden('decision', 'reject') + input('note', 'What must be redone', 'required minlength="5" maxlength="300"'), 'Send back for rework', true)}</details>` : undefined;
  const held = w.status === 'repaired' && !d.can.signOff && d.can.signOffHeld ? repairShown + `<p data-sign-off-blocked>${w.assignee?.assignedBy === me ? 'You gave this repair to the worker, so the Executive Officer signs it off.' : 'You did this repair or it was given to you, so a different person signs it off.'}</p>` : w.status === 'repaired' ? repairShown : undefined;
  const stops = repairStops(w, d.can, people, { assign: assignForm || undefined, reassign: d.can.assign && w.status === 'assigned' ? assignForm : undefined, repair: repairForm || undefined, signOff: signOffForm, held });
  const assetLine = d.view === 'reader' ? `<a href="${e(assetUrl(d.asset.id))}" data-order-asset>${e(d.asset.name)}</a> · ${e(d.asset.number)}` : `${e(d.asset.name)} · ${e(d.asset.number)}`;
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
  void 0; const lead = w.status === 'closed' ? 'Repaired, checked and closed. The asset is back in service.' : `${w.fault.description}${w.overdue ? ' · overdue' : ''}`;
  // Page layout (approved mockup A5): "Where this repair is" (the four steps) beside the current step with its form, then details.
  const current = stops.find(x => x.state === 'now' || x.state === 'waiting') ?? stops[stops.length - 1];
  const dot = (x: typeof stops[number], i: number) => `<span class="path-mark" data-mark="${x.state}" aria-hidden="true">${x.state === 'done' ? '✓' : x.state === 'waiting' ? '◷' : i + 1}</span>`;
  const later = (x: typeof stops[number]) => x.status ?? (x.mine ? 'You' : x.people?.length ? x.people.map(p => nameOf(people, p.personId)).join(', ') : (x.roles ?? []).map(r => (people?.[r] ?? []).map(p => p.name).join(' or ') || roleLabel(r)).join(' or '));
  const list = `<ol class="am-steps" data-repair-path="${e(current.id)}:${e(current.state)}">${stops.map((x, i) => `<li data-stop="${e(x.id)}:${x.state}"${x === current ? ' aria-current="step"' : ''}>${dot(x, i)}<div><b>${e(x.title)}</b><small>${e(later(x))}</small></div></li>`).join('')}</ol>`;
  const whoCards = (current.people ?? []).map(p => personOrId(people, p.personId, p.role)).join('') || (current.roles?.length && !current.mine ? cardsFor(people, current.roles) : '');
  const faultLine = `<p class="am-fault"><b>Fault:</b> ${e(w.fault.description)} · ${e(severityLabel(w.fault.severity))} · due ${e(shortDay(w.dueBy))}${w.overdue ? ' · <b class="asset-late">overdue</b>' : ''}</p>` +
    (fault.length && w.status === 'reported' ? photos(fault, 'Fault photo for ' + w.number, 'data-fault-evidence') : '');
  const right = `<div class="pa-card am-now"><span class="path-eyebrow">${e(current.state === 'done' ? 'Done' : current.mine ? 'Your turn' : current.state === 'waiting' ? 'Waiting on' : 'Someone else’s turn')}</span><h2>${e(current.title)}</h2><p class="pa-lead">${e(current.detail)}</p>` +
    (whoCards && (!current.mine || current.people?.length) ? `<div class="path-who"><b>${e(current.heading ?? 'Whose turn')}</b><div class="person-grid">${whoCards}</div></div>` : '') +
    (current.act ? `<div class="am-act">${current.act}</div>` : '') + (current.wait ? `<p class="path-wait"><b>While you wait</b> ${current.wait}</p>` : '') + faultLine +
    (current.state !== 'done' ? help(people, [...giverRoles, 'works-certifier'], me) : '') + '</div>';
  const top = `<div class="asset-order-state" data-order-detail="${e(w.number)}:${w.status}${w.overdue ? ':overdue' : ''}" data-order-assignee="${e(w.assignee?.personId ?? 'none')}">${orderChip(w)} <span>${e(orderNow(w, people, me, d.can))}</span></div>`;
  return drawer({ id: 'page-title', title: 'Repair of the ' + w.assetName.replace(/^./, c => c.toLowerCase()), subtitle: `${w.location} · reported by ${nameOf(people, w.fault.reportedBy)}`,
    close: d.view === 'reader' ? repairsUrl : assetsUrl, back: d.view === 'reader' ? repairsUrl : assetsUrl, backLabel: `${d.view === 'reader' ? 'Repairs' : 'My repairs'} · ${w.number}`,
    body: top + `<div class="pa-page" data-am-page="repair"><div class="am-split"><div class="pa-card"><h2>Where this repair is</h2>${list}</div>${right}</div>` +
      `<details class="path-more"><summary>More details</summary><div class="path-more-body">${more}</div></details></div>` });
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
// `people`: who holds module 8's roles at this temple, by name and work mobile (read-only roster lookup); without it pages show person ids.
// `extra`: what waits on the lifecycle side for "Assets today", whether the viewer may scan tags, and whether the EO signs off what they gave out.
export async function assetsTemplePage(assets: Assets, session: string, name: string, [b, c]: (string | undefined)[], people?: AssetPeople,
  query: URLSearchParams = new URLSearchParams(), extra: { waiting?: () => Promise<Waiting[]>; scan?: boolean; eoSigns?: boolean; decider?: boolean; bills?: () => Promise<Bills | undefined> } = {}): Promise<Routed> {
  const v = await assets.overview(session);
  const assigned = v.mode === 'assigned';
  const register = () => assigned ? templePage(v, name, people) : registerPage(v, name, people, query, !!extra.scan);
  const repairs = () => assigned ? templePage(v, name, people) : repairsPage(v, name, people, extra.eoSigns ?? true);
  // The Executive Officer (decides, neither adds assets nor gives out repairs) gets the decisions view (mockup E1).
  const decider = !!extra.decider && !v.can.register && !v.can.assign;
  if (!b) return { main: assigned ? templePage(v, name, people) : todayPage(v, name, people, extra.waiting ? await extra.waiting().catch(() => []) : [], decider,
    decider && extra.bills ? await extra.bills().catch(() => undefined) : undefined) };
  if (b === 'register' && !c && !assigned) return { main: register() };
  if (b === 'repairs' && !c && !assigned) return { main: repairs() };
  if (b === 'check' && !c && !assigned && v.can.verify) {
    const id = query.get('asset');
    const chosen = id ? await optional(() => assets.asset(session, id.slice(0, 64))) : null;
    const moves = extra.waiting ? (await extra.waiting().catch(() => [])).filter(w => w[3] === 'Receive') : [];
    return { main: checkPage(v, name, people, chosen, moves), scripts };
  }
  if (b === 'report' && !assigned && v.can.report) {
    const id = c ?? query.get('asset') ?? v.assets.find(a => !a.openWorkOrderId)?.id;
    const chosen = id ? await optional(() => assets.asset(session, id.slice(0, 64))) : null;
    if (c && !chosen) return null;
    return { main: reportPage(v, name, people, chosen), scripts };
  }
  if (b === 'new' && !c) return { main: assigned ? register() : newAssetDrawer(v) };
  if (b === 'items' && c) { const d = await optional(() => assets.asset(session, c)); return d ? { main: assetPage(d, await assets.choices(session), people), scripts } : null; }
  if (b === 'work-orders' && c) { const d = await optional(() => assets.workOrder(session, c)); return d ? { main: orderPage(d, await assets.choices(session), people), scripts } : null; }
  return null;
}
export { registerUrl, repairsUrl };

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
  // Mockup M1: counts only, one plain table that fits the screen, then who to call.
  const t = `<table class="am-plain" data-ministry-assets-table><thead><tr><th>Temple</th><th>Assets</th><th>Checked</th><th>Problem found</th><th>Repairs late</th><th></th></tr></thead><tbody>${v.rows.map(r =>
    `<tr><td><b>${e(r.temple.name)}</b><br><small>${r.unverified + r.due} not checked or due · ${r.openOrders} open repairs · ${r.awaitingSignOff} waiting for sign-off</small></td><td>${r.assets}</td><td><span data-ministry-verified="${e(r.temple.id)}:${r.verified}">${r.verified}</span></td><td>${r.discrepancy}</td>` +
    `<td><span data-ministry-overdue="${e(r.temple.id)}:${r.overdueOrders}">${r.overdueOrders ? chip(String(r.overdueOrders), 'danger') : '0'}</span></td><td><a class="button btn-secondary" data-opens-drawer href="${e(ministryAssetsTempleUrl(r.temple.id))}" data-ministry-assets="${e(r.temple.id)}">Open</a></td></tr>`).join('')}</tbody></table>`;
  return drawer({ id: 'page-title', title: 'Assets of temples', subtitle: `Temples in your area · ${dayLine(v.today)}`, close: '/ministry',
    body: `<p class="assets-lead">Counts only; you do not see inside a temple's records. ${e(lead)}</p><div class="pa-page" data-am-page="ministry">` +
      `<div class="pa-card"><h2>Temples in your area</h2>${v.rows.length ? t : '<p class="pa-none">No temples in your scope.</p>'}</div>` +
      (cards ? `<div class="pa-card"><h2>Follow up <span class="asset-count">${flagged.length}</span></h2><ul class="asset-rows asset-follow">${cards}</ul></div>` : '') +
      `<div class="pa-card"><h2>Open or close Assets and maintenance</h2><p class="pa-none">Asked by the temple's maintenance administrator, approved by its Executive Officer, then you decide (Modules).</p></div></div>` +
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
  const sentence = `${x.assets} assets: ${x.verified} checked, ${x.due + x.unverified} waiting for a check, ${x.discrepancy} with a problem found. ${x.openOrders} open repairs, ${x.overdueOrders} overdue${'awaitingSignOff' in x ? `, ${(x as { awaitingSignOff: number }).awaitingSignOff} waiting for sign-off` : ''}.`;
  return drawer({ id: 'ministry-temple-title', title: t.temple.name, subtitle: templeIdentifier(t.temple), close: ministryAssetsUrl,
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
