import { ministryCascade } from './ministry-line.ts';
import { templeIdentifier } from './temple-profile.ts';
// Module 12 screens, every one a full page of white cards (the E-tickets, Donations, Assets and Amenities look): Today (src/sanitation-board.ts) with
// its decisions, jobs and who-does-what, Rounds, Fixes, Areas, an area, checklists and one checklist version (draft, independent approval),
// scheduling, a round (assign, cancel, record item by item with photos, independent inspection that opens corrective actions, reinspection,
// reopening), a corrective action (complete with photos, reassign, its maintenance work order), the messages and the temple report. Ministry:
// read-only oversight per temple in scope, module enablement (two Ministry people) and the SN-1 … SN-12 rules (propose, review, record the
// department's decision). The services authorize every read and action; these pages only decide what to show.
import { AccessError } from './access.ts';
import { workOrderUrl } from './assets-pages.ts';
import { drawer as basicDrawer, escapeHtml } from './drawer.ts';
import type { Panel, PanelOptions } from './drawer.ts';
import { addDays } from './hospitality-core.ts';
import type { ChecklistItem, SanitationRound } from './hospitality-store.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import { chip, table } from './layout.ts';
import type { PilotRules } from './pilot-rules.ts';
import type { RuleSource } from './rituals-policy.ts';
import type { Sanitation } from './sanitation.ts';
import { rupees } from './sanitation-ops-util.ts';
import { isDeskPath, sanitationDeskDrawer } from './sanitation-desk-pages.ts';
import { contractsUrl, isOpsPath, roundStockSection, sanitationOpsDrawer, sensorsUrl, stockUrl } from './sanitation-ops-pages.ts';
import type { RoundStock } from './sanitation-ops-pages.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { areaCategoryLabels, cancelCategoryLabels, channelLabels, notifyEventLabels, reopenCategoryLabels, repeatLabels, sanitationDefaults, sanitationRules, severityLabels, weekdayLabels } from './sanitation-policy.ts';
import type { SanitationSettings } from './sanitation-policy.ts';
import { clockText, dayText, helpLine, holders, istClock, moreDetails, nameOf, noPeople, peopleCards, personOf, roundWords, setupPath, turnCard } from './sanitation-guide.ts';
import type { SanitationPeople, SetupStop } from './sanitation-guide.ts';
import { roleLabel } from './module-milestones.ts';
import { actionChip, actionRows, actionUrl, areaUrl, areasUrl, areasPage, btn, card, checklistUrl, checklistsUrl, dark, decisionsPage, decisionsUrl, eoWords, fixesPage, fixesUrl, job, plural, roundChip, roundRows,
  roundUrl, roundsPage, roundsUrl, severityChip, todayPage, whoApproves, workPage, wrap } from './sanitation-board.ts';
import type { ContractsView, Overdue } from './sanitation-board.ts';

const e = escapeHtml;
// Every page of this module is a full page of white cards: a titled block is a card, never a tab or a drawer.
const section = (title: string, body: string, _options?: { id?: string }) => card(title, body);
const drawer = (o: PanelOptions) => basicDrawer({ ...o, body: wrap('page', /class="pa-card/.test(o.body) ? o.body : card('', o.body)) });
type Routed = { main: Panel; drawer?: Panel; scripts?: string[] } | null;
const scripts = ['/staff/receipt-image.js'];
type Overview = Awaited<ReturnType<Sanitation['overview']>>;
type Choices = Awaited<ReturnType<Sanitation['choices']>>;
type AreaDetail = Awaited<ReturnType<Sanitation['area']>>;
type ChecklistDetail = Awaited<ReturnType<Sanitation['checklist']>>;
type RoundDetail = Awaited<ReturnType<Sanitation['round']>>;
type ActionDetail = Awaited<ReturnType<Sanitation['action']>>;
type Inbox = Awaited<ReturnType<Sanitation['notifications']>>;
type Report = Awaited<ReturnType<Sanitation['report']>>;
type MinistryView = Awaited<ReturnType<Sanitation['ministryView']>>;
type MinistryTemple = Awaited<ReturnType<Sanitation['ministryTemple']>>;
type RulesView = Awaited<ReturnType<PilotRules['overview']>>;
type Events = NonNullable<RoundDetail['events']>;
type Evidence = RoundDetail['evidence'];

export const sanitationUrl = '/temple/sanitation';
export const newAreaUrl = areasUrl + '/new';
export { areaUrl, checklistUrl, checklistsUrl };
export const scheduleUrl = (area?: string) => sanitationUrl + '/schedule' + (area ? '?area=' + encodeURIComponent(area) : '');
export { actionUrl, roundUrl };
export const sanitationInboxUrl = sanitationUrl + '/notifications';
export const sanitationReportUrl = sanitationUrl + '/report';
export const sanitationEvidenceUrl = (id: string) => sanitationUrl + '/evidence/' + encodeURIComponent(id);
export const ministrySanitationUrl = '/ministry/sanitation';
export const ministrySanitationTempleUrl = (id: string) => ministrySanitationUrl + '/temples/' + encodeURIComponent(id);
export const ministrySanitationRulesUrl = ministrySanitationUrl + '/rules';
export const ministrySanitationRuleUrl = (id: string, jurisdiction?: string) => ministrySanitationRulesUrl + '/' + encodeURIComponent(id) + (jurisdiction ? '?jurisdiction=' + encodeURIComponent(jurisdiction) : '');

// People are listed by name (the value posted stays the person id and assignment); an id without a name on the roster is shown as it is.
const assignable = (c: Choices, P: SanitationPeople = noPeople) => [...c.cleaners.map(x => [x.personId + '|' + x.assignmentId, `${nameOf(P, x.personId)} (${roleLabel(x.role)})`] as [string, string]),
  ...c.crew.map(x => [x.personId + '|' + x.assignmentId, `${nameOf(P, x.personId)} (contract crew of ${x.vendor})`] as [string, string])];
const label = (pairs: [string, string][], v: string) => pairs.find(([x]) => x === v)?.[1] ?? v;
const istTime = (iso: string) => new Date(Date.parse(iso) + 19_800_000).toISOString().slice(11, 16);
const ruleChip = (s?: RuleSource) => !s || s.state === 'demo-default' ? chip('Demo default (not approved)', 'warn')
  : s.state === 'approved-synthetic-fixture' ? chip(`Approved synthetic fixture v${s.version} (local only)`, 'neutral') : chip(`Approved v${s.version} · ${s.orderReference ?? ''}`, 'ok');
function rulesNote(rules: Record<string, RuleSource>, productionReady: boolean) {
  return `<details class="note" data-sanitation-pending><summary>Rules in effect (SN-1 to SN-12): ${productionReady ? 'all decided by the department' : 'not all decided by the department; production use is blocked'}</summary><ul>${
    sanitationRules.map(r => `<li data-rule-state="${e(r.id)}:${e(rules[r.id]?.state ?? 'demo-default')}"><strong>${e(r.id)} ${e(r.title)}</strong> ${ruleChip(rules[r.id])}<br>${e(r.rule)}</li>`).join('')}</ul></details>`;
}
function trail(events: Events | null) {
  if (!events) return '';
  return section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-sanitation-events',
    rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
      x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
}
const textarea = (name: string, text: string, attrs = '', value = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs}>${e(value)}</textarea></label>`;
const checks = (name: string, legend: string, options: [string, string][], chosen: string[] = []) => options.length
  ? `<fieldset><legend>${e(legend)}</legend>${options.map(([v, l]) => `<label class="inline"><input type="checkbox" name="${e(name)}[]" value="${e(v)}"${chosen.includes(v) ? ' checked' : ''}> ${e(l)}</label>`).join(' ')}</fieldset>` : '';
const optionalSelect = (name: string, text: string, options: [string, string][], chosen = '', empty = '—') =>
  `<label>${e(text)} <select name="${e(name)}"><option value="">${e(empty)}</option>${options.map(([v, l]) => `<option value="${e(v)}"${v === chosen ? ' selected' : ''}>${e(l)}</option>`).join('')}</select></label>`;
const itemFlags = (i: ChecklistItem) => (i.critical ? ' ' + chip('Critical', 'danger') : '') + (i.photo ? ' ' + chip('Photo', 'neutral') : '');

// Photo capture (the receipt-photo control, assets/staff/receipt-image.js). Uploads stay unused until the step is recorded.
function capture(uploadUrl: string, what: string, mine: Evidence, attr: string) {
  const thumbs = mine.map(p => `<figure class="receipt-photo" data-my-photo="${e(p.id)}"><img src="${e(sanitationEvidenceUrl(p.id))}" alt="Photo you attached, not yet recorded" width="${p.width}" height="${p.height}" loading="lazy"><figcaption>${p.width} × ${p.height} · ${Math.round(p.size / 1024)} KB · not yet recorded</figcaption></figure>`).join('');
  return `<section class="receipt-image" ${attr}="${mine.length}"><h4>${e(what)}</h4><p>${mine.length ? `${mine.length} photo${mine.length > 1 ? 's' : ''} attached by you, linked when you record this step.` : 'No photo attached yet.'}</p>${thumbs}` +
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
const photos = (list: Evidence, caption: string, attr: string) => list.length
  ? `<div class="photo-row" ${attr}="${list.length}">${list.map(p => `<figure class="receipt-photo" data-evidence="${e(p.id)}"><img src="${e(sanitationEvidenceUrl(p.id))}" alt="${e(caption)}" width="${p.width}" height="${p.height}" loading="lazy"><figcaption>${e(p.purpose)}${p.itemRef ? ' · ' + e(p.itemRef) : ''} · ${e(p.uploadedBy)} · ${e(ist(p.uploadedAt))}</figcaption></figure>`).join('')}</div>` : '';
const evidenceUpload = (q: Record<string, string>) => '/v1/sanitation/evidence?' + new URLSearchParams(q).toString();

type ShownRound = SanitationRound & { overdue: Overdue };

// The role paragraph, from what this person may actually do here (at an EO-decides temple the module supervisor drafts and the EO approves).
function roleLine(v: Overview) {
  if (v.mode !== 'temple') return 'You see only the rounds and corrective actions assigned to you. Record a round once it has started; attach photos where the checklist asks.';
  const parts = [v.can.configure ? 'add cleaning areas and write checklists' : '', v.can.approve ? 'approve checklists written by someone else' : '',
    v.can.schedule ? 'schedule rounds and give them to cleaners' : '', v.can.inspect ? 'inspect rounds you did not clean' : ''].filter(Boolean);
  return (parts.length ? 'Here you ' + parts.join(', ') + '. ' : '') + 'A cleaner records each round item by item, with photos where the checklist asks. A supervisor who did not clean inspects it; every failed item becomes a fix with an owner and a deadline, and repairs go to a maintenance work order. A recheck closes the round. Every step and every refusal is recorded.';
}
// "Get cleaning started" until the temple has an approved checklist, an area and its first round (Phase 2).
function setupStops(v: Overview, P: SanitationPeople): SetupStop[] | null {
  const anyChecklist = v.checklists.length > 0, approved = v.approvedChecklists.length > 0, areas = v.areas.some(a => a.status === 'active');
  if (v.mode !== 'temple' || (approved && areas && v.rounds.length)) return null;
  const pending = v.checklists.find(c => c.status === 'pending');
  const writers = holders(P, P.roles.configure), approvers = holders(P, P.roles.approve, [pending?.draftedBy]), schedulers = holders(P, P.roles.schedule);
  const button = (href: string, text: string, attr: string) => `<a class="button path-action" href="${e(href)}" ${attr}>${e(text)} →</a>`;
  return [
    { n: 1, title: 'Write the first cleaning checklist', whoRole: P.roles.configure[0] ?? 'sanitation-supervisor', who: writers, mine: v.can.configure,
      state: anyChecklist ? 'done' : 'now', status: anyChecklist ? 'Written by ' + nameOf(P, v.checklists[v.checklists.length - 1]!.draftedBy) : undefined,
      detail: 'List what a cleaner checks in one place, one line per item, for example “Floor swept and mopped”. Mark items that need a photo or are critical.',
      act: v.can.configure ? button(checklistsUrl, 'Write the checklist', 'data-setup-checklist') : undefined },
    { n: 2, title: 'Approve the checklist', whoRole: P.roles.approve[0] ?? 'executive-officer', who: approvers, mine: v.can.approve && !!pending && pending.draftedBy !== v.personId,
      state: approved ? 'done' : pending ? (v.can.approve && pending.draftedBy !== v.personId ? 'now' : 'waiting') : 'later',
      status: approved ? 'Approved' : pending ? 'Waiting on ' + (approvers[0]?.name ?? 'the approver') : undefined,
      detail: pending ? `“${pending.title}” waits for approval by someone who did not write it. Rounds can use it as soon as it is approved.` : 'Someone who did not write the checklist approves it.',
      act: pending && v.can.approve && pending.draftedBy !== v.personId ? button(checklistUrl(pending.id), 'Check and approve', 'data-setup-approve') : undefined },
    { n: 3, title: 'Add the first cleaning area', whoRole: P.roles.configure[0] ?? 'sanitation-supervisor', who: writers, mine: v.can.configure,
      state: areas ? 'done' : anyChecklist ? 'now' : 'later', status: areas ? v.areas.length + ' area' + (v.areas.length === 1 ? '' : 's') : undefined,
      detail: 'Name a place that is cleaned on a schedule, such as “North prakara”, and pick the checklist it uses.',
      act: v.can.configure ? button(newAreaUrl, 'Add an area', 'data-setup-area') : undefined },
    { n: 4, title: 'Schedule the first round with a cleaner', whoRole: P.roles.schedule[0] ?? 'sanitation-supervisor', who: schedulers, mine: v.can.schedule,
      state: v.rounds.length ? 'done' : approved && areas ? 'now' : 'later',
      detail: 'Pick the area, the time and the cleaner. The cleaner sees the round on their desk.',
      act: v.can.schedule && approved && areas ? button(scheduleUrl(), 'Schedule rounds', 'data-setup-schedule') : undefined },
  ];
}
// A picture-and-words link to another page of the module (the "More" card at the foot of Today).
const pick = (title: string, text: string, href: string, attr: string) => `<a class="pa-tile am-pick" href="${e(href)}" ${attr}><b>${e(title)}</b><span>${e(text)}</span></a>`;
function templePage(v: Overview, c: ContractsView | null, templeName: string, P: SanitationPeople = noPeople) {
  const full = v.mode === 'temple';
  const stops = setupStops(v, P);
  const pendingChecklists = v.checklists.filter(x => x.status === 'pending').length;
  const module = v.moduleState === 'active' ? '' : `<p class="note" data-sanitation-module="${e(v.moduleState)}">Cleanliness and sanitation is <strong>${e(v.moduleState.replace('_', ' '))}</strong> for this temple: nothing new can be scheduled until the Ministry activates it.</p>`;
  // Every other page of the module is one tap away: the same pages as the menu, with a line each.
  const picks = [
    [full, pick('Rounds', 'Every round, by day, with its status', roundsUrl, 'data-sanitation-rounds-link')],
    [true, pick('Fixes', full ? 'What failed inspection and who fixes it' : 'The fixes given to you', fixesUrl, 'data-sanitation-fixes-link')],
    [full, pick('Areas', 'Places that are cleaned on a schedule', areasUrl, 'data-sanitation-areas-link')],
    [full || v.can.approve, pick('Checklists' + (pendingChecklists ? ` (${pendingChecklists} awaiting approval)` : ''), 'What cleaners tick in each area', checklistsUrl, 'data-sanitation-checklists')],
    [v.can.schedule, pick('Schedule rounds', 'Pick the place, the days and the cleaner', scheduleUrl(), 'data-schedule-rounds')],
    [v.can.report, pick('Report', 'How clean the temple is, by area', sanitationReportUrl, 'data-sanitation-report')],
    [full, pick('Places that keep failing', 'The same item failing again and again', '/temple/sanitation-locations', 'data-sanitation-locations')],
    [v.ops.contracts, pick('Cleaning contractors and payments', 'Engagements, bills and payments', contractsUrl, 'data-sanitation-contracts')],
    [v.ops.stock, pick('Cleaning supplies', 'What is in the store and what each round used', stockUrl, 'data-sanitation-stock')],
    [v.can.report, pick('Cleanliness reports', 'Twelve reports with CSV and a Kannada print', '/temple/sanitation-reports', 'data-sanitation-pack-link')],
    [v.can.report, pick('Cleanliness today', 'The numbers the Executive Officer looks at today', '/temple/sanitation-dashboard', 'data-sanitation-dashboard-link')],
    [true, pick('Devotee reports', 'Unclean places reported through the QR page', '/temple/sanitation/reports', 'data-sanitation-reports-link')],
    [true, pick('Shifts', 'Who is on duty, check-in and handover', '/temple/sanitation/shifts', 'data-sanitation-shifts-link')],
    [true, pick('Cleaning materials', 'Consumables and protective equipment from Stores', '/temple/sanitation/materials', 'data-sanitation-materials-link')],
    [true, pick('Registers', 'Waste, drinking water, pests and hazards', '/temple/sanitation/registers', 'data-sanitation-registers-link')],
    [v.ops.sensors, pick('Sensors', 'Devices that open a round on their own', sensorsUrl, 'data-sanitation-sensors')],
    [true, pick('Messages', 'New rounds, inspections due, fixes and late work', sanitationInboxUrl, 'data-sanitation-inbox')],
  ].filter(([ok]) => ok).map(([, html]) => html as string).join('');
  const more = card('Everything else in cleaning', `<div class="pa-tiles">${picks}</div>`, 'data-pa="more"');
  const how = card('How this works and the rules in effect', `<p class="pa-lead">${e(roleLine(v))}</p>` + rulesNote(v.sources, v.productionReady), 'data-pa="rules"');
  const body = full ? todayPage(v, c, P, stops ? setupPath(stops) : '') : workPage(v, P);
  return basicDrawer({ id: 'page-title', title: full ? 'Cleanliness and sanitation' : 'My cleaning work', subtitle: `${templeName} · today ${v.today} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: module + body.replace(/<\/div>$/, more + how + '</div>') });
}

function newAreaDrawer(v: Overview, c: Choices, P: SanitationPeople = noPeople) {
  const s = v.settings;
  const codes = [...new Set(v.checklists.map(x => x.code))];
  const lead = `<p class="san-lead">A place that is cleaned on a schedule. Give it a short code and a name people know, say where it is, and pick the checklist it uses.</p>`;
  const body = !v.can.configure ? '<p>Areas are added by ' + e(holders(P, P.roles.configure).map(p => p.name).join(' or ') || roleLabel(P.roles.configure[0] ?? 'sanitation-supervisor')) + '.</p>' : lead + (codes.length ? `<datalist id="san-checklist-codes">${codes.map(x => `<option value="${e(x)}">`).join('')}</datalist>` : '') + form('/v1/sanitation/areas', 'sanitation-area-create', hidden('requestKey', key('area')) +
    input('code', 'Short code (letters, digits and dashes, for example PRAKARA-N)', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24" placeholder="PRAKARA-N"') + input('name', 'Name people know (for example North prakara)', 'required minlength="3" maxlength="80" placeholder="North prakara"') +
    select('category', 'Category', areaCategoryLabels.filter(([k]) => s.areaCategories.includes(k))) + input('location', 'Where it is in the temple (for example Outer corridor, north side)', 'required minlength="3" maxlength="120" placeholder="Outer corridor, north side"') +
    input('checklistCode', codes.length ? 'Checklist it uses (pick: ' + codes.join(', ') + ')' : 'Checklist code (the code of a checklist you wrote)', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24"' + (codes.length ? ' list="san-checklist-codes" value="' + e(codes[0]!) + '"' : '')) +
    checks('rooms', `Rooms in this block (only for ${s.roomLinkCategories.map(k => label(areaCategoryLabels, k)).join(', ') || 'no category'})`, c.rooms.map(r => [r.id, `${r.label} (${r.roomTypeName})`] as [string, string])) +
    checks('assets', 'Registered assets in this area', c.assets.map(a => [a.id, `${a.number} ${a.name}`] as [string, string])) +
    `<p class="consequence">The area uses the latest approved version of its checklist. Linked rooms are held out of use when an inspection finds a critical failure${s.holdRoomsOnCritical ? '' : ' (off under SN-10)'}; repairs to linked assets open maintenance work orders.</p>`, 'Add area');
  return drawer({ id: 'sanitation-area-new-title', title: 'Add a cleaning area', subtitle: 'Each area has its own short code', close: sanitationUrl, back: areasUrl, backLabel: 'Areas', body });
}
function areaDrawer(d: AreaDetail, c: Choices, P: SanitationPeople = noPeople) {
  const a = d.area;
  const update = d.can.configure ? section('Change the area', form('/v1/sanitation/areas/update', 'sanitation-area-update', hidden('area', a.id) + hidden('version', String(a.version)) +
    input('checklistCode', 'Checklist code', `pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24" value="${e(a.checklistCode)}"`) +
    checks('rooms', 'Rooms in this block', c.rooms.map(r => [r.id, `${r.label} (${r.roomTypeName})`] as [string, string]), a.roomIds) +
    checks('assets', 'Registered assets in this area', c.assets.map(x => [x.id, `${x.number} ${x.name}`] as [string, string]), a.assetIds) +
    select('status', 'Status', [['active', 'Active'], ['retired', 'Retired (no new rounds)']], a.status) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Save changes', true)) : '';
  const rooms = d.rooms.length ? table({ caption: 'Linked rooms', head: ['Room', 'Status', 'Sanitation hold'], attrs: 'data-area-rooms',
    rows: d.rooms.map(r => [e(r.label), e(r.status), r.hold ? `<span data-room-hold="${e(r.label)}:${e(r.hold.roundNumber)}">${chip('Held: ' + r.hold.roundNumber, 'danger')}</span>` : '—']), empty: '' }) : '';
  const assets = d.assets.length ? table({ caption: 'Linked assets', head: ['Asset', 'Status', 'Open work order'], attrs: 'data-area-assets',
    rows: d.assets.map(x => [`${e(x.number)} ${e(x.name)}`, e(x.status), x.openWorkOrderId ? `<a href="${e(workOrderUrl(x.openWorkOrderId))}">open</a>` : '—']), empty: '' }) : '';
  return drawer({ id: 'sanitation-area-title', title: a.name, subtitle: `${a.code} · ${label(areaCategoryLabels, a.category)} · ${a.location}`, close: sanitationUrl, back: areasUrl, backLabel: 'Areas',
    actions: d.can.schedule ? `<a class="button" href="${e(scheduleUrl(a.id))}" data-schedule-area="${e(a.code)}">Schedule rounds</a>` : '',
    body: `<dl data-area-detail="${e(a.code)}:${a.status}:${a.roomIds.length}:${a.assetIds.length}"><dt>Checklist</dt><dd>${e(a.checklistCode)} · ${d.checklists.find(x => x.status === 'approved') ? 'v' + d.checklists.find(x => x.status === 'approved')!.version + ' approved' : 'no approved version'}</dd>` +
      `<dt>Added by</dt><dd>${e(nameOf(P, a.createdBy))} · ${e(ist(a.createdAt))} · rules ${e(a.policy.source)}</dd></dl>` + rooms + assets +
      section('Recent rounds', table({ caption: 'Rounds of this area', head: ['When (IST)', 'Area', 'Cleaner', 'Status'], attrs: 'data-area-rounds', rows: roundRows(d.rounds as ShownRound[], true, P), empty: 'No rounds yet.' })) +
      update + trail(d.events) + `<h3>History</h3>${historyList(a.history)}` });
}
const checklistStatus = (s: string) => s === 'approved' ? chip('Approved: in use', 'ok') : s === 'pending' ? chip('Awaiting approval', 'warn') : s === 'rejected' ? chip('Rejected', 'danger') : chip('Superseded', 'neutral');
function checklistsDrawer(v: Overview, P: SanitationPeople = noPeople) {
  const rows = v.checklists.map(c => [`<a href="${e(checklistUrl(c.id))}" data-checklist="${e(c.code)}:${c.version}">${e(c.code)} v${c.version}</a>`, e(c.title), String(c.items.length),
    `<span data-checklist-status="${e(c.code)}:${c.version}:${c.status}">${checklistStatus(c.status)}</span>`, `${e(nameOf(P, c.draftedBy))}${c.decision ? '<br><small' + (c.decision.auto ? ' data-auto-approved' : '') + '>' + e(c.decision.outcome) + (c.decision.auto ? ' automatically' : '') + ' by ' + e(nameOf(P, c.decision.by)) + '</small>' : ''}`]);
  const approvers = holders(P, P.roles.approve);
  const draft = v.can.configure ? section('Draft a checklist version', form('/v1/sanitation/checklists', 'sanitation-checklist-draft', hidden('requestKey', key('chk')) +
    input('code', 'Short code (for example PRAKARA; the same code makes a new version)', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24" placeholder="PRAKARA"') + input('title', 'Name (for example Prakara daily clean)', 'required minlength="3" maxlength="120" placeholder="Prakara daily clean"') +
    textarea('items', `What the cleaner checks, one line per item (up to ${v.settings.maxChecklistItems}). End a line with "; photo" if it needs a photo, "; critical" if a failure is serious`, 'data-rows="checks" required rows="8"', 'Floor swept and mopped; photo\nNo standing water; critical\nWaste bins emptied') +
    input('reason', 'Why (for example First checklist for the outer corridor)', 'required minlength="5" maxlength="250"') +
    `<p class="consequence">${v.settings.checklistApproval ? 'A different person with policy approval power approves the version before rounds use it.' : 'Under SN-2 no independent approval is required: the version is in use at once.'} Items and checksum cannot change afterwards.</p>`, 'Send for approval')) : '';
  return drawer({ id: 'sanitation-checklists-title', title: 'Checklists', subtitle: 'What cleaners check in each area', close: sanitationUrl, back: sanitationUrl, backLabel: 'Today',
    body: `<p class="san-lead">A checklist is the list a cleaner ticks in an area. ${v.settings.checklistApproval ? 'Someone who did not write it approves it before rounds use it.' : ''}</p>` +
      (v.settings.checklistApproval ? peopleCards(approvers, 'Who approves checklists', approvers.length ? undefined : P.roles.approve[0]) : '') + draft +
      moreDetails(`<p>Checklist approval rule · ${ruleChip(v.sources['SN-2'])}</p>`, 'Rule in effect') + table({ caption: 'Checklist versions', head: ['Version', 'Title', 'Items', 'Status', 'Drafted / decided'], attrs: 'data-checklist-list', rows, empty: 'No checklist yet.' }) });
}
function checklistDrawer(d: ChecklistDetail, P: SanitationPeople = noPeople) {
  const c = d.checklist;
  const writer = personOf(P, c.draftedBy);
  const items = `<ol data-checklist-items="${c.items.length}">${c.items.map(i => `<li>${e(i.text)}${itemFlags(i)}</li>`).join('')}</ol>`;
  const approvers = holders(P, P.roles.approve, [c.draftedBy]);
  const decide = d.can.decide ? turnCard({ eyebrow: 'Your turn', title: 'Check and approve this checklist', attr: 'checklist-decide',
    lead: `${e(writer?.name ?? nameOf(P, c.draftedBy))} wrote these ${c.items.length} item(s) for cleaners to tick. Read them below. Approve to let rounds use them, or send it back with a note.`,
    act: form('/v1/sanitation/checklists/decide', 'sanitation-checklist-decide', hidden('checklist', c.id) +
    select('decision', 'Your decision', [['approve', 'Approve for use'], ['reject', 'Send back']]) + input('note', 'Note for the writer', 'required minlength="5" maxlength="300" placeholder="For example: Looks right for the main hall"') +
    '<p class="consequence">Rounds scheduled from now use this version; rounds already scheduled keep the one they had.</p>', 'Record decision'),
    who: writer ? peopleCards([writer], 'Written by') : '' })
    : d.can.decideHeld && c.draftedBy === d.personId ? turnCard({ eyebrow: 'Waiting on', tone: 'waiting', title: 'Someone else approves this checklist', attr: 'checklist-self',
      lead: '<span data-checklist-self>You drafted this version; a different approver decides.</span>', who: peopleCards(approvers, 'Who approves it next', 'Executive Officer'),
      wait: 'Add your cleaning areas. You can schedule rounds once the checklist is approved.' }) : '';
  return drawer({ id: 'sanitation-checklist-title', title: c.title, subtitle: `Checklist ${c.code}, version ${c.version} · ${checklistStatusText(c.status)}`, close: checklistsUrl, back: checklistsUrl, backLabel: 'Checklists',
    body: decide + `<dl data-checklist-detail="${e(c.code)}:${c.version}:${c.status}"><dt>Status</dt><dd>${checklistStatus(c.status)}</dd><dt>Written by</dt><dd>${e(nameOf(P, c.draftedBy))} (${e(roleLabel(c.draftedRole))}) · ${e(ist(c.draftedAt))} · ${e(c.reason)}</dd>` +
      (c.decision ? `<dt>Decision</dt><dd${c.decision.auto ? ' data-auto-approved' : ''}>${e(c.decision.outcome)} · ${e(nameOf(P, c.decision.by))} (${e(roleLabel(c.decision.role))}) · ${e(ist(c.decision.at))} · ${e(c.decision.note)}${c.decision.authorityReference ? ' · instrument ' + e(c.decision.authorityReference) : ''}</dd>` : '') +
      `</dl>` +
      section('Items', items) +
      section('Versions', table({ caption: 'All versions', head: ['Version', 'Status'], rows: d.versions.map(x => [`<a href="${e(checklistUrl(x.id))}">v${x.version}</a>`, checklistStatus(x.status)]), empty: '' })) + moreDetails(`<p>Checksum (SHA-256) <code>${e(c.checksum)}</code></p>` + trail(d.events)) });
}
const checklistStatusText = (s: string) => s === 'pending' ? 'waiting for approval' : s === 'approved' ? 'approved' : s === 'superseded' ? 'replaced by a newer version' : s === 'rejected' ? 'sent back' : s;
function scheduleDrawer(v: Overview, c: Choices, areaId: string | null, P: SanitationPeople = noPeople) {
  const s = v.settings;
  const areas = v.areas.filter(a => a.status === 'active');
  const schedulers = holders(P, P.roles.schedule);
  const body = !v.can.schedule ? `<p>Rounds are scheduled by the sanitation supervisor.</p>${peopleCards(schedulers, 'Who schedules rounds', 'Sanitation supervisor')}` : !areas.length ? '<p data-no-areas>No active area yet. Add an area first, then come back here.</p>'
    : form('/v1/sanitation/rounds', 'sanitation-schedule', hidden('requestKey', key('sch')) +
      select('area', 'Area', areas.map(a => [a.id, `${a.code} ${a.name}`] as [string, string]), areaId ?? undefined) +
      select('repeat', 'Repeat', repeatLabels) +
      input('date', 'First date', `required type="date" min="${e(v.today)}" max="${e(addDays(v.today, s.horizonDays))}" value="${e(v.today)}"`) +
      input('until', 'Until (inclusive; daily and weekly)', `type="date" min="${e(v.today)}" max="${e(addDays(v.today, s.horizonDays))}"`) +
      checks('weekdays', 'Weekdays (weekly only)', weekdayLabels) +
      input('times', `Start times (IST, every ${s.minuteStep} minutes from midnight, comma separated)`, `data-rows="times" required pattern="\\s*\\d{2}:\\d{2}(\\s*,\\s*\\d{2}:\\d{2})*\\s*" value="06:00"`) +
      input('dueMinutes', `Due within minutes of the start (${s.minDueMinutes} to ${s.maxDueMinutes})`, `required inputmode="numeric" pattern="\\d{1,4}" value="${Math.max(s.minDueMinutes, 60)}"`) +
      optionalSelect('assignee', 'Cleaner', assignable(c, P), '', 'Assign later') +
      `<p class="consequence">Each round freezes the area's approved checklist version. At most ${s.maxRoundsPerSeries} rounds within ${s.horizonDays} days; one live round per area and start time. The cleaner is notified.</p>`, 'Schedule');
  const lead = v.can.schedule && areas.length ? '<p class="san-lead">Pick the place, the days and the start times, and who cleans it. The cleaner sees each round on their phone and gets a message.</p>' : '';
  return drawer({ id: 'sanitation-schedule-title', title: 'Schedule cleaning rounds', subtitle: 'Times are India time (IST)', close: sanitationUrl, back: sanitationUrl, backLabel: 'Today', body: lead + body });
}

function roundDrawer(d: RoundDetail, c: Choices, stock: RoundStock | null = null, P: SanitationPeople = noPeople) {
  const r = d.round, s = d.settings, me = d.personId;
  const mine = (purpose: string, item?: string) => d.evidence.filter(x => x.status === 'unlinked' && x.uploadedBy === me && x.purpose === purpose && (!item || x.itemRef === item));
  const linked = d.evidence.filter(x => x.status === 'linked');
  const sub = r.submission;
  const lastInspection = r.inspections.filter(i => i.kind === 'inspection').at(-1);
  const itemsTable = table({ caption: `Checklist ${r.checklistCode} v${r.checklistVersion}`, head: ['#', 'Item', 'Cleaner', 'Inspection'], attrs: 'data-round-items',
    rows: r.items.map(i => {
      const done = sub?.items.find(x => x.ref === i.ref);
      const res = lastInspection?.results.find(x => x.ref === i.ref);
      return [e(i.ref), e(i.text) + itemFlags(i), done ? (done.done ? chip('Done', 'ok') : chip('Not done', 'warn')) + (done.note ? `<br><small>${e(done.note)}</small>` : '') + (done.evidenceIds.length ? ` <small>${done.evidenceIds.length} photo(s)</small>` : '') : '—',
        res ? `<span data-item-result="${e(i.ref)}:${res.result}">${res.result === 'pass' ? chip('Pass', 'ok') : res.result === 'na' ? chip('N/A', 'neutral') : chip('Fail', 'danger') + ' ' + severityChip(res.severity ?? '')}</span>${res.note ? `<br><small>${e(res.note)}</small>` : ''}` : '—'];
    }), empty: '' });
  const assign = d.can.assign ? section(r.assignee ? 'Give it to another cleaner' : 'Give it to a cleaner', assignable(c, P).length ? form('/v1/sanitation/rounds/assign', 'sanitation-assign', hidden('round', r.id) +
    select('assignee', 'Cleaner', assignable(c, P), r.assignee ? r.assignee.personId + '|' + r.assignee.assignmentId : undefined) +
    '<p class="consequence">Only housekeeping staff with a current assignment at this temple are listed. The cleaner is notified.</p>', r.assignee ? 'Reassign' : 'Assign') : '<p data-no-cleaners>No cleaner with a current assignment at this temple.</p>') : '';
  const cancel = d.can.cancel ? section('Cancel', form('/v1/sanitation/rounds/cancel', 'sanitation-cancel', hidden('round', r.id) +
    select('category', 'Category', cancelCategoryLabels) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Cancel round', true)) : '';
  const photoItems = r.items.filter(i => i.photo);
  // The cleaner's form: one row per item (Done ticked), a photo control beside items that ask for one. Same fields as before.
  const submitBody = d.can.submit ? photoItems.map(i => capture(evidenceUpload({ purpose: 'completion', round: r.id, item: i.ref }), `Photo for ${i.ref}: ${i.text}${s.photoItemsRequirePhoto ? ' (required)' : ''}`, mine('completion', i.ref), 'data-completion-photos-' + i.ref)).join('') +
    form('/v1/sanitation/rounds/submit', 'sanitation-submit', hidden('round', r.id) + hidden('requestKey', key('sub')) +
      r.items.map(i => `<fieldset data-submit-item="${e(i.ref)}"><legend>${e(i.ref)}. ${e(i.text)}${itemFlags(i)}</legend><label class="inline"><input type="checkbox" name="done.${e(i.ref)}" value="yes" checked> Done</label>` +
        input('itemNote.' + i.ref, 'If not done, say why', 'maxlength="200"') + '</fieldset>').join('') + input('note', 'Anything else? (optional)', 'maxlength="300"') +
      `<p class="consequence">${Date.parse(r.dueAt) + s.completionGraceMinutes * 60_000 < Date.now() ? 'The due time has passed: this record is marked late. ' : ''}Your photos above are linked to this record. A supervisor who did not clean inspects it.</p>`, 'Send for inspection') : '';
  const notStarted = r.status === 'scheduled' && r.assignee?.personId === me && !d.can.submit && Date.parse(r.startsAt) > Date.now();
  const areaAssets = c.assets.filter(a => d.area?.assetIds.includes(a.id));
  const owners = c.owners.map(o => [o.personId + '|' + o.assignmentId, `${nameOf(P, o.personId)} (${roleLabel(o.role)})`] as [string, string]);
  // Inspection: Pass is chosen for every item; the questions for a failed item (how serious, who fixes it, what was wrong) open only when Fail is chosen.
  const inspectBody = d.can.inspect ? `<details class="note"><summary>Inspection photos (${s.failEvidence === 'photo' ? 'required for each failed item' : 'a photo or a note for each failed item'})</summary>` +
    r.items.map(i => capture(evidenceUpload({ purpose: 'inspection', round: r.id, item: i.ref }), `Photo for ${i.ref}: ${i.text}`, mine('inspection', i.ref), 'data-inspection-photos-' + i.ref)).join('') + '</details>' +
    form('/v1/sanitation/rounds/inspect', 'sanitation-inspect', hidden('round', r.id) + hidden('requestKey', key('ins')) +
      r.items.map(i => `<fieldset data-inspect-item="${e(i.ref)}" class="san-inspect-item"><legend>${e(i.ref)}. ${e(i.text)}${itemFlags(i)}</legend>` + select('result.' + i.ref, 'Result', [['pass', 'Pass'], ['fail', 'Fail'], ['na', 'Not applicable']]) +
        `<div class="san-if-fail"><p class="san-if-fail-head">Failed: tell us more</p>` +
        (i.critical ? '<p class="note">A failure of this item is critical.</p>' : optionalSelect('severity.' + i.ref, 'How serious?', severityLabels)) +
        optionalSelect('owner.' + i.ref, 'Who fixes it?', owners) +
        (areaAssets.length && s.maintenanceViaWorkOrder ? select('kind.' + i.ref, 'Fix by', [['cleaning', 'Cleaning'], ['repair', 'Repair (maintenance work order)']]) + optionalSelect('asset.' + i.ref, 'Asset to repair', areaAssets.map(a => [a.id, `${a.number} ${a.name}`] as [string, string])) : '') +
        input('itemNote.' + i.ref, 'What was wrong?', 'maxlength="200"') + '</div></fieldset>').join('') + input('note', 'Anything else? (optional)', 'maxlength="300"') +
      `<p class="consequence">Each failed item becomes a fix for the person you choose, with a deadline (critical ${s.criticalHours} h, major ${s.majorHours} h, minor ${s.minorHours} h). ${s.holdRoomsOnCritical && d.area?.roomIds.length ? 'A critical failure holds the area\'s rooms out of use until the round closes. ' : ''}The round closes now only if nothing fails.</p>`, 'Record inspection') : '';
  const doneActions = d.actions.filter(a => a.status === 'done');
  const reinspectBody = d.can.reinspect ? doneActions.filter(a => a.severity === 'critical').map(a => capture(evidenceUpload({ purpose: 'reinspection', round: r.id, item: a.itemRef }), `Photo for ${a.itemRef}: ${a.itemText}${s.reinspectionPhotoRequired ? ' (required for a critical item)' : ''}`, mine('reinspection', a.itemRef), 'data-reinspection-photos-' + a.itemRef)).join('') +
    form('/v1/sanitation/rounds/reinspect', 'sanitation-reinspect', hidden('round', r.id) + hidden('requestKey', key('rei')) +
      doneActions.map(a => `<fieldset data-reinspect-item="${e(a.itemRef)}"><legend>${e(a.itemRef)}. ${e(a.itemText)} ${severityChip(a.severity)}</legend><p><small>Fixed by ${e(nameOf(P, a.completion?.by))}: ${e(a.completion?.note ?? '')}</small></p>` +
        select('result.' + a.itemRef, 'Result', [['pass', 'Fixed'], ['fail', 'Not fixed']]) + input('itemNote.' + a.itemRef, 'What is still wrong? (required if not fixed)', 'maxlength="200"') + '</fieldset>').join('') +
      input('note', 'Anything else? (optional)', 'maxlength="300"') + '<p class="consequence">If every item is fixed the round closes (room holds are released). Otherwise those fixes go back to their owners with a new deadline.</p>', 'Record recheck') : '';
  const reopen = d.can.reopen ? section('Reopen', form('/v1/sanitation/rounds/reopen', 'sanitation-reopen', hidden('round', r.id) + hidden('requestKey', key('reo')) +
    select('category', 'Category', reopenCategoryLabels.filter(([k]) => s.reopenCategories.includes(k))) + input('reason', 'Reason', 'required minlength="10" maxlength="300"') +
    '<p class="consequence">A fresh independent inspection is due; supervisors are notified.</p>', 'Reopen round', true)) : '';
  const actions = d.actions.length ? section('Fixes', table({ caption: 'Corrective actions of this round', head: ['Fix', 'Item', 'Who fixes it', 'Due', 'Status'], attrs: 'data-round-actions', rows: actionRows(d.actions, P, a => a.owner.personId === d.personId || d.can.assign || d.can.cancel || d.can.reopen || d.can.inspectHeld || d.can.reinspect), empty: '' })) : '';
  const inspections = r.inspections.length ? section('Inspections', table({ caption: 'Inspections and reinspections', head: ['Kind', 'By', 'When', 'Outcome'], attrs: 'data-round-inspections',
    rows: r.inspections.map(i => [e(i.kind), `${e(nameOf(P, i.by))} (${e(roleLabel(i.role))})`, e(ist(i.at)), `<span data-inspection="${e(i.kind)}:${i.outcome}:${e(i.by)}">${i.outcome === 'pass' ? chip('Pass', 'ok') : chip('Fail', 'danger')}</span>${i.note ? '<br><small>' + e(i.note) + '</small>' : ''}`]), empty: '' })) : '';
  // The "Your turn" card: the one thing this person does on this round, and who has it next.
  const cleaner = r.assignee?.personId, cleanedBy = sub?.by ?? cleaner;
  const inspectors = holders(P, P.roles.inspect, [cleanedBy]);
  const finish = `Finish by ${istClock(r.dueAt)}`;
  const turn = d.can.submit ? turnCard({ eyebrow: 'Your turn', title: 'Clean and tick each item', lead: e(`${d.area?.location ? d.area.location + '. ' : ''}${finish}. Untick anything you could not do and say why. Items marked Photo need a photo.`),
      act: submitBody, who: peopleCards(inspectors, 'Who checks it after you'), help: helpLine(inspectors, 'if you cannot finish in time or something is broken.'), attr: 'record' })
    : d.can.inspect ? turnCard({ eyebrow: 'Your turn', title: r.status === 'reopened' ? 'Inspect again (round reopened)' : 'Inspect this round', attr: 'inspect',
      lead: e(`${nameOf(P, cleanedBy)} cleaned it${sub ? ' at ' + istClock(sub.at) : ''}. Pass or fail each item; a failed item asks how serious it is and who fixes it.`),
      act: inspectBody, who: peopleCards(cleanedBy && personOf(P, cleanedBy) ? [personOf(P, cleanedBy)!] : [], 'Who cleaned it') })
    : d.can.reinspect ? turnCard({ eyebrow: 'Your turn', title: 'Recheck the fixed items', attr: 'reinspect', lead: 'Check each fixed item again. When all are fixed, the round closes.', act: reinspectBody })
    : notStarted ? turnCard({ eyebrow: 'Not started yet', tone: 'waiting', title: `Starts ${dayText(r.day, istDayOf(r.startsAt))} at ${clockText(r.start)}`, attr: 'later',
      lead: e(`You can tick the items from ${clockText(r.start)}. ${finish}.`), who: peopleCards(inspectors, 'Who checks it after you') })
    : r.status === 'closed' ? turnCard({ eyebrow: 'Done', tone: 'done', title: 'Cleaned, inspected and closed', attr: 'closed', lead: e(r.closed ? `Closed by ${nameOf(P, r.closed.by)} at ${istClock(r.closed.at)}.` : 'Nothing more to do.') })
    : r.status === 'cancelled' ? turnCard({ eyebrow: 'Cancelled', tone: 'done', title: 'This round was cancelled', attr: 'cancelled', lead: e(r.cancellation ? `${label(cancelCategoryLabels, r.cancellation.category)}: ${r.cancellation.reason}` : '') })
    : r.status === 'action_required' ? turnCard({ eyebrow: 'Waiting for fixes', tone: 'waiting', title: 'Failed items are being fixed', attr: 'fixing',
      lead: 'Each failed item has a person and a deadline. When they mark it fixed, a supervisor rechecks it.',
      who: peopleCards(d.actions.filter(a => a.status === 'open').map(a => personOf(P, a.owner.personId)).filter((p): p is NonNullable<typeof p> => !!p), 'Who is fixing it') })
    : r.status === 'submitted' || r.status === 'reinspection_due' || r.status === 'reopened' ? turnCard({ eyebrow: 'Waiting on a supervisor', tone: 'waiting', title: r.status === 'reinspection_due' ? 'Fixed, waiting for a recheck' : 'Cleaned, waiting for inspection', attr: 'waiting-inspection',
      lead: e(d.can.inspectHeld ? 'You cleaned this round, so a different supervisor inspects it.' : d.can.reinspectHeld ? 'You worked on this round, so a different supervisor rechecks it.' : 'Nothing for the cleaner to do unless a problem is found.'),
      who: peopleCards(inspectors, 'Who checks it'), help: helpLine(inspectors, 'if it has not been inspected by the end of the shift.') })
    : turnCard({ eyebrow: r.overdue ? 'Running late' : 'Not cleaned yet', tone: 'waiting', title: cleaner ? `With ${nameOf(P, cleaner)}` : 'Nobody has this round yet', attr: 'scheduled',
      lead: e(`${clockText(r.start)}, ${finish.toLowerCase()}.${cleaner ? '' : ' Give it to a cleaner below.'}`), who: peopleCards(cleaner && personOf(P, cleaner) ? [personOf(P, cleaner)!] : [], 'Who has it') });
  const facts = `<dl class="san-facts"><dt>Where</dt><dd>${e(r.areaName)}${d.area?.location ? ' · ' + e(d.area.location) : ''}</dd><dt>When</dt><dd>${e(dayText(r.day, istDayOf(new Date().toISOString())))} ${e(clockText(r.start))}, ${e(finish.toLowerCase())}</dd>` +
    `<dt>Cleaner</dt><dd>${r.assignee ? e(nameOf(P, r.assignee.personId)) : 'Not given to anyone yet'}</dd><dt>Status</dt><dd>${e(roundWords(r))}</dd></dl>`;
  const record = `<dl data-round-detail="${e(r.number)}:${r.status}:${e(r.assignee?.personId ?? 'none')}${r.overdue ? ':overdue-' + r.overdue.kind : ''}"><dt>Status</dt><dd>${roundChip(r)}${r.escalation?.level ? ' · escalated level ' + r.escalation.level + ' (' + e(r.escalation.kind) + ')' : ''}</dd>` +
      `<dt>Area</dt><dd>${d.view === 'reader' && d.area ? `<a href="${e(areaUrl(d.area.id))}">${e(r.areaCode)}</a>` : e(r.areaCode)} · ${e(label(areaCategoryLabels, r.category))}${d.area ? ' · ' + e(d.area.location) : ''}</dd>` +
      `<dt>Cleaner</dt><dd>${r.assignee ? `${e(nameOf(P, r.assignee.personId))} (${e(r.assignee.personId)}, ${e(roleLabel(r.assignee.role))}) · given by ${e(nameOf(P, r.assignee.assignedBy))}` : 'Not assigned'}</dd>` +
      (sub ? `<dt>Recorded</dt><dd data-round-submission="${e(sub.by)}:${sub.late ? 'late' : 'on-time'}">${e(nameOf(P, sub.by))} · ${e(ist(sub.at))}${sub.late ? ' · ' + chip('late', 'warn') : ''}${sub.note ? ' · ' + e(sub.note) : ''}</dd>` : '') +
      (r.hold ? `<dt>Rooms held</dt><dd data-round-hold="${r.hold.roomIds.length}">${r.hold.roomIds.length} room(s) out of use since ${e(ist(r.hold.since))}</dd>` : '') +
      (r.closed ? `<dt>Closed</dt><dd data-round-closed="${e(r.closed.via)}:${e(r.closed.by)}">${e(nameOf(P, r.closed.by))} · ${e(ist(r.closed.at))} · after ${e(r.closed.via)}</dd>` : '') +
      (r.reopenings.length ? `<dt>Reopened</dt><dd data-round-reopened="${r.reopenings.length}">${r.reopenings.map(x => `${e(label(reopenCategoryLabels, x.category))} · ${e(x.reason)} · ${e(nameOf(P, x.by))} · ${e(ist(x.at))}`).join('<br>')}</dd>` : '') +
      (r.cancellation ? `<dt>Cancelled</dt><dd>${e(label(cancelCategoryLabels, r.cancellation.category))} · ${e(r.cancellation.reason)} · ${e(nameOf(P, r.cancellation.by))}</dd>` : '') +
      `<dt>Round</dt><dd>${e(r.number)}</dd><dt>Checklist</dt><dd>${e(r.checklistCode)} v${r.checklistVersion} · checksum ${e(r.checksum.slice(0, 12))}…</dd><dt>Scheduled</dt><dd>${e(nameOf(P, r.createdBy))} · ${e(ist(r.createdAt))}${r.seriesNumber ? ' · series ' + e(r.seriesNumber) : ''} · rules ${e(r.policy.source)}</dd></dl>` +
      (r.engagement ? `<p class="note" data-round-engagement="${e(r.engagement.number)}">Contractor crew round under ${e(r.engagement.number)} (${e(r.engagement.vendorName)}), rate ${e(String(r.engagement.rateMinor / 100))} per verified round${r.invoiceNumber ? ' · invoiced on ' + e(r.invoiceNumber) : ''}.</p>` : '') +
      (r.trigger ? `<p class="note" data-round-trigger="${e(r.trigger.sensorCode)}">Opened by sensor ${e(r.trigger.sensorCode)}: reading ${e(String(r.trigger.value))}. A person closes this round by independent inspection.</p>` : '') +
      (r.report ? `<p class="note" data-round-report="${e(r.report.reference)}">Opened by a devotee report (${e(r.report.reference)}): ${e(String(r.report.count))} report${r.report.count === 1 ? '' : 's'} of this area while this inspection is open. A person closes it by independent inspection.</p>` : '');
  return drawer({ id: 'sanitation-round-title', title: r.areaName, subtitle: `${dayText(r.day, istDayOf(new Date().toISOString()))} ${clockText(r.start)} · ${roundWords(r)}`, close: sanitationUrl, back: d.view === 'reader' ? roundsUrl : sanitationUrl, backLabel: d.view === 'reader' ? 'Rounds' : 'My cleaning work',
    body: turn + facts + itemsTable + actions + (stock ? roundStockSection(stock) : '') + inspections + reopen + assign + cancel +
      (linked.length ? section('Photos', photos(linked, 'Evidence photo for ' + r.number, 'data-round-photos')) : '') +
      moreDetails(record + trail(d.events) + `<h3>History</h3>${historyList(r.history)}`) });
}
const istDayOf = (iso: string) => new Date(Date.parse(iso) + 19_800_000).toISOString().slice(0, 10);
function actionDrawer(d: ActionDetail, c: Choices, P: SanitationPeople = noPeople) {
  const a = d.action, me = d.personId;
  const mine = d.evidence.filter(x => x.status === 'unlinked' && x.uploadedBy === me);
  const linked = d.evidence.filter(x => x.status === 'linked');
  const completeBody = d.can.complete ? (a.kind === 'cleaning' ? capture(evidenceUpload({ purpose: 'corrective', action: a.id }), 'Photo of the fixed item (required)', mine, 'data-corrective-photos') : '') +
    form('/v1/sanitation/actions/complete', 'sanitation-action-complete', hidden('action', a.id) + input('note', 'What did you do?', 'required minlength="5" maxlength="300" placeholder="For example: Emptied the bin and replaced the liner"') +
      '<p class="consequence">When every fix of the round is done, a supervisor rechecks it.</p>', 'Mark fixed') : '';
  const waitsWorkOrder = !d.can.complete && a.status === 'open' && a.kind === 'repair' && a.owner.personId === me;
  const reassign = d.can.reassign ? section('Give it to someone else', form('/v1/sanitation/actions/reassign', 'sanitation-action-reassign', hidden('action', a.id) +
    select('owner', 'New owner', c.owners.map(o => [o.personId + '|' + o.assignmentId, `${nameOf(P, o.personId)} (${roleLabel(o.role)})`] as [string, string])) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Reassign', true)) : '';
  const inspectors = holders(P, P.roles.inspect, [a.owner.personId]);
  const owner = personOf(P, a.owner.personId);
  const due = `by ${istClock(a.dueAt)} on ${new Date(Date.parse(a.dueAt) + 19_800_000).toISOString().slice(0, 10)}`;
  const turn = d.can.complete ? turnCard({ eyebrow: a.overdue ? 'Running late' : 'Your turn', title: 'Fix: ' + a.itemText, attr: 'fix',
      lead: e(`Found at ${a.areaCode}: “${a.description}”. Fix it ${due}${a.kind === 'cleaning' ? ', take a photo of it fixed,' : ''} then press Mark fixed.`),
      act: completeBody, who: peopleCards(inspectors, 'Who rechecks it'), help: helpLine(inspectors, 'if you cannot fix it in time or need materials.') })
    : waitsWorkOrder ? turnCard({ eyebrow: 'Waiting on maintenance', tone: 'waiting', title: 'Repair through work order ' + (a.workOrderNumber ?? ''), attr: 'work-order',
      lead: `<span data-action-waits-work-order>This repair is done once work order ${e(a.workOrderNumber ?? '')} is signed off in Assets and maintenance${d.workOrder ? ' (now ' + e(d.workOrder.status) + ')' : ''}.</span>`,
      who: peopleCards(holders(P, P.roles.repair), 'Who handles repairs') })
    : a.status === 'open' ? turnCard({ eyebrow: a.overdue ? 'Running late' : 'Being fixed', tone: 'waiting', title: owner ? `With ${owner.name}` : 'Fix: ' + a.itemText, attr: 'open',
      lead: e(`“${a.itemText}” at ${a.areaCode}: ${a.description}. Due ${due}.`), who: peopleCards(owner ? [owner] : [], 'Who has it') })
    : a.status === 'done' ? turnCard({ eyebrow: 'Waiting on a supervisor', tone: 'waiting', title: 'Fixed, waiting for a recheck', attr: 'done',
      lead: e(a.completion ? `${nameOf(P, a.completion.by)} marked it fixed: ${a.completion.note}` : 'Marked fixed.'), who: peopleCards(inspectors, 'Who rechecks it') })
    : turnCard({ eyebrow: 'Done', tone: 'done', title: 'Fixed and rechecked', attr: 'verified', lead: e(a.verified ? `Rechecked by ${nameOf(P, a.verified.by)} at ${istClock(a.verified.at)}.` : '') });
  const record = `<dl data-action-detail="${e(a.number)}:${a.status}:${e(a.owner.personId)}${a.overdue ? ':overdue' : ''}"><dt>Status</dt><dd>${actionChip(a)}</dd><dt>Item</dt><dd>${e(a.itemRef)}. ${e(a.itemText)} ${severityChip(a.severity)}</dd>` +
      `<dt>Finding</dt><dd>${e(a.description)}</dd><dt>Owner</dt><dd>${e(nameOf(P, a.owner.personId))} (${e(a.owner.personId)}, ${e(roleLabel(a.owner.role))}) · given by ${e(nameOf(P, a.owner.assignedBy))}</dd><dt>Due</dt><dd>${e(ist(a.dueAt))}</dd>` +
      `<dt>Round</dt><dd>${d.view === 'reader' ? `<a href="${e(roundUrl(a.roundId))}">${e(a.roundNumber)}</a>` : e(a.roundNumber)}</dd><dt>Fix number</dt><dd>${e(a.number)}</dd>` +
      (a.kind === 'repair' ? `<dt>Maintenance</dt><dd data-action-work-order="${e(a.workOrderNumber ?? '')}:${e(d.workOrder?.status ?? 'none')}">${e(a.assetNumber ?? '')} · work order ${d.view === 'reader' && a.workOrderId ? `<a href="${e(workOrderUrl(a.workOrderId))}">${e(a.workOrderNumber ?? '')}</a>` : e(a.workOrderNumber ?? '')} · ${e(d.workOrder?.status ?? '')}</dd>` : '') +
      (a.completion ? `<dt>Done</dt><dd>${e(nameOf(P, a.completion.by))} · ${e(ist(a.completion.at))} · ${e(a.completion.note)}</dd>` : '') +
      (a.reworks.length ? `<dt>Sent back</dt><dd data-action-reworks="${a.reworks.length}">${a.reworks.map(x => `${e(nameOf(P, x.rejectedBy))} · ${e(ist(x.rejectedAt))} · ${e(x.note)}`).join('<br>')}</dd>` : '') +
      (a.verified ? `<dt>Verified</dt><dd>${e(nameOf(P, a.verified.by))} · ${e(ist(a.verified.at))}</dd>` : '') + '</dl>';
  return drawer({ id: 'sanitation-action-title', title: 'Fix: ' + a.itemText, subtitle: `${a.areaCode} · ${a.status === 'open' ? 'due ' + istClock(a.dueAt) : a.status === 'done' ? 'waiting for a recheck' : 'rechecked'}`, close: sanitationUrl, back: d.view === 'reader' ? fixesUrl : sanitationUrl, backLabel: d.view === 'reader' ? 'Fixes' : 'My cleaning work',
    body: turn + reassign + (linked.length ? section('Photos', photos(linked, 'Corrective photo for ' + a.number, 'data-action-photos')) : '') +
      moreDetails(record + trail(d.events) + `<h3>History</h3>${historyList(a.history)}`) });
}
function inboxDrawer(n: Inbox, P: SanitationPeople = noPeople) {
  const rows = n.notifications.map(x => [`<span data-notification="${e(x.kind)}:${e(x.subjectNumber ?? '')}:${x.readAt ? 'read' : 'unread'}">${x.readAt ? '' : chip('New', 'warn') + ' '}${e(x.title)}</span><br><small>${e(x.body)}</small>`,
    e(ist(x.createdAt)), x.readAt ? '' : form('/v1/sanitation/notifications/read', 'sanitation-notification-read-' + x.id.slice(0, 8), hidden('notification', x.id), 'Mark read', true)]);
  const log = n.log ? section('Delivery log (this temple)', table({ caption: 'Notifications sent', head: ['Kind', 'Recipient', 'Channel', 'Status', 'Attempts', 'Record'], attrs: 'data-sanitation-notification-log', numeric: [4],
    rows: n.log.map(x => [e(label(notifyEventLabels, x.kind)), e(nameOf(P, x.recipient)), e(label(channelLabels, x.channel)), `<span data-delivery="${e(x.kind)}:${e(x.recipient)}:${e(x.channel)}:${e(x.status)}">${e(x.status)}</span>${x.permanentFailure ? ' ' + chip('permanent failure', 'danger') : ''}${x.receipt ? ` <span data-receipt="${e(x.kind)}:${e(x.recipient)}:${e(x.receipt.status)}">${chip('receipt: ' + x.receipt.status, x.receipt.status === 'delivered' ? 'ok' : 'danger')}</span>` : ''}${x.providerRef && x.channel === 'sms' ? ' <small>' + e(x.providerRef) + '</small>' : ''}${x.lastError ? ' <small>' + e(x.lastError) + '</small>' : ''}`, String(x.attempts), e(x.subjectNumber ?? '')]),
    empty: 'Nothing sent yet.' })) : '';
  return drawer({ id: 'sanitation-inbox-title', title: 'Messages about cleaning', subtitle: 'New rounds, inspections due, fixes and late work', close: sanitationUrl, back: sanitationUrl, backLabel: 'Today',
    body: table({ caption: 'Your messages', head: ['Message', 'When', ''], attrs: 'data-sanitation-inbox-list', rows, empty: 'No messages.' }) + (log ? moreDetails(log, 'Which messages were sent, and whether they arrived') : '') });
}
function summaryLine(s: Report['summary'], attr: string) {
  return `<p ${attr}="${s.rounds}|${s.submitted}|${s.submittedLate}|${s.missed}|${s.inspected}|${s.firstTimePass}|${s.failedCritical}|${s.actionsOpen}|${s.actionsOverdue}|${s.closed}|${s.reopened}|${s.escalatedRounds + s.escalatedActions}|${s.roomsOnHold}">` +
    `${s.rounds} round(s) · ${s.submitted} recorded (${s.submittedLate} late) · ${s.missed} missed · ${s.inspected} inspected, ${s.firstTimePass} passed first time · failures: ${s.failedCritical} critical, ${s.failedMajor} major, ${s.failedMinor} minor · ` +
    `${s.actionsOpen} action(s) not verified (${s.actionsOverdue} overdue) · ${s.closed} closed · ${s.reopened} reopened · ${s.escalatedRounds + s.escalatedActions} escalated · ${s.roomsOnHold} room(s) on hold</p>`;
}
function reportDrawer(r: Report, P: SanitationPeople = noPeople) {
  void P;
  const rows = r.byArea.map(x => [`${e(x.area.code)} ${e(x.area.name)}`, String(x.rounds), String(x.submitted), String(x.late), String(x.missed), String(x.inspected), String(x.firstTimePass), String(x.failedItems), String(x.actions), String(x.actionsOverdue), String(x.closed)]);
  return drawer({ id: 'sanitation-report-title', title: 'How clean is the temple?', subtitle: `${r.from} to ${r.to}`, close: sanitationUrl, back: sanitationUrl, backLabel: 'Today',
    body: `<p class="san-lead">Each place, how many rounds were done on time, and what keeps failing. Change the dates to look at another week.</p><form class="filters filters-inline" method="get" action="${sanitationReportUrl}" data-drawer-filter><label>From <input type="date" name="from" value="${e(r.from)}"></label><label>To <input type="date" name="to" value="${e(r.to)}"></label><button type="submit" class="btn-secondary">Show</button></form>` +
      summaryLine(r.summary, 'data-sanitation-summary') +
      table({ caption: 'By area', head: ['Area', 'Rounds', 'Recorded', 'Late', 'Missed', 'Inspected', 'First-time pass', 'Failed items', 'Actions', 'Overdue actions', 'Closed'], numeric: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], attrs: 'data-sanitation-report-areas', rows, empty: 'No areas.' }) +
      section('Most frequent failures', table({ caption: 'Failed checklist items', head: ['Item', 'Failures'], numeric: [1], attrs: 'data-sanitation-top-failures', rows: r.topFailures.map(f => [e(f.item), String(f.count)]), empty: 'No failures in this window.' })) });
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
// A short list page of the module: its own heading and a way back to Today.
const listPanel = (id: string, title: string, subtitle: string, body: string) => basicDrawer({ id: 'page-title', title, subtitle, close: sanitationUrl, back: sanitationUrl, backLabel: 'Today', body });
export async function sanitationTemplePage(sanitation: Sanitation, session: string, name: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams(), ops?: Pick<HospitalityServices, 'sanitationReports' | 'sanitationShifts' | 'sanitationMaterials' | 'sanitationRegisters' | 'storesLedger' | 'sanitationContracts' | 'sanitationStock' | 'sanitationSensors' | 'sanitation'>, P: SanitationPeople = noPeople): Promise<Routed> {
  // Accounts, finance and stores staff reach only the operations screens (each one a full page); they may not read the board itself.
  if (ops && isDeskPath(b)) {
    const panel = await sanitationDeskDrawer(ops, session, [b, c], query);
    return panel ? { main: panel } : null;
  }
  if (ops && isOpsPath(b)) {
    const panel = await sanitationOpsDrawer(ops, session, [b, c], P);
    return panel ? { main: panel } : null;
  }
  const readOverview = () => sanitation.overview(session, { from: query.get('from') ?? undefined });
  const contractsOf = () => ops ? ops.sanitationContracts.overview(session).catch(error => { if (error instanceof AccessError && error.status === 403) return null; throw error; }) : Promise.resolve(null);
  // The decisions page also opens for the people who hold only an approval or a payment (no board).
  if (b === 'decisions' && !c) {
    const [v, cv] = await Promise.all([readOverview().catch(error => { if (error instanceof AccessError && error.status === 403) return null; throw error; }), contractsOf()]);
    return v || cv ? { main: listPanel('sanitation-decisions-title', 'Decisions', `${name} · what waits for you`, decisionsPage(v, cv, P)) } : null;
  }
  const v = await readOverview().catch(error => {
    if (error instanceof AccessError && error.status === 403 && error.message === 'crew_not_engaged') return null;
    throw error;
  });
  if (!v) return { main: drawer({ id: 'page-title', title: 'Cleanliness and sanitation', subtitle: name, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: '<p>This assignment has no active sanitation contract. Choose an assignment with an active cleaning contract to view rounds.</p><p><a href="/staff/sign-in?manage">My assignment</a> · <a href="/temple">Temple workspace</a></p>' }) };
  const choices = () => sanitation.choices(session);
  if (!b) return { main: templePage(v, v.ops.contracts ? await contractsOf() : null, name, P) };
  const full = v.mode === 'temple';
  if (b === 'areas' && !c) return full ? { main: listPanel('sanitation-areas-title', 'Areas', `${name} · places that are cleaned on a schedule`, areasPage(v, x => label(areaCategoryLabels, x))) } : null;
  if (b === 'areas' && c === 'new') return { main: newAreaDrawer(v, await choices(), P) };
  if (b === 'areas' && c) { const d = await optional(() => sanitation.area(session, c)); return d ? { main: areaDrawer(d, await choices(), P) } : null; }
  if (b === 'rounds' && !c) return { main: listPanel('sanitation-rounds-title', full ? 'Rounds' : 'My rounds', `${name} · ${v.from} to ${v.to} (IST)`, roundsPage(v, P)) };
  if (b === 'actions' && !c) return { main: listPanel('sanitation-fixes-title', full ? 'Fixes' : 'My fixes', `${name} · what failed inspection`, fixesPage(v, P)) };
  if (b === 'checklists' && !c) return { main: checklistsDrawer(v, P) };
  if (b === 'checklists' && c) { const d = await optional(() => sanitation.checklist(session, c)); return d ? { main: checklistDrawer(d, P) } : null; }
  if (b === 'schedule' && !c) return { main: scheduleDrawer(v, await choices(), query.get('area'), P) };
  if (b === 'rounds' && c) { const d = await optional(() => sanitation.round(session, c)); const stock = d && ops ? await optional(() => ops.sanitationStock.roundStock(session, c)).catch(() => null) : null; return d ? { main: roundDrawer(d, await choices(), stock, P), scripts } : null; }
  if (b === 'actions' && c) { const d = await optional(() => sanitation.action(session, c)); return d ? { main: actionDrawer(d, await choices(), P), scripts } : null; }
  if (b === 'notifications' && !c) return { main: inboxDrawer(await sanitation.notifications(session), P) };
  if (b === 'report' && !c) return full ? { main: reportDrawer(await sanitation.report(session, { from: query.get('from'), to: query.get('to') }), P) } : null;
  return null;
}

function ministryPage(v: MinistryView) {
  const rows = v.rows.map(x => [`<a href="${e(ministrySanitationTempleUrl(x.temple.id))}" data-ministry-sanitation="${e(x.temple.id)}">${e(x.temple.name)}</a>`, e(x.temple.jurisdiction),
    `<span data-ministry-sanitation-module="${e(x.temple.id)}:${e(x.module)}">${x.module === 'active' ? chip('Active', 'ok') : chip(x.module.replace('_', ' '), 'neutral')}</span>`,
    String(x.rounds), `${x.submitted} (${x.submittedLate} late)`, `<span data-ministry-sanitation-missed="${e(x.temple.id)}:${x.missed}">${x.missed ? chip(String(x.missed), 'danger') : '0'}</span>`,
    `${x.firstTimePass} of ${x.inspected}`, String(x.failedCritical), `<span data-ministry-sanitation-actions="${e(x.temple.id)}:${x.actionsOpen}:${x.actionsOverdue}">${x.actionsOpen}${x.actionsOverdue ? ' · ' + chip(x.actionsOverdue + ' overdue', 'danger') : ''}</span>`, String(x.roomsOnHold)]);
  const modules = v.canPropose || v.canDecide ? section('Module enablement (two Ministry people)', table({ caption: 'Sanitation module per temple', head: ['Temple', 'State', 'Change'], attrs: 'data-ministry-sanitation-modules',
    rows: v.rows.map(x => {
      const ch = x.pendingChange;
      const next = x.module === 'active' ? [['suspended', 'Suspend'], ['retired', 'Retire']] : [['active', 'Activate']];
      const action = ch ? (v.canDecide && ch.proposedBy !== v.personId ? form('/v1/hospitality/module/decide', 'sanitation-module-approve', hidden('change', ch.id) + hidden('decision', 'approve') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), `Approve: ${ch.from} → ${ch.to}`)
          : `<span data-module-pending>${e(ch.from)} → ${e(ch.to)} proposed by ${e(ch.proposedBy)}; a different approver with jurisdiction decides</span>`)
        : v.canPropose && ministryCascade() ? form('/v1/hospitality/module/propose', 'sanitation-module-propose', hidden('temple', x.temple.id) + hidden('module', 'sanitation') + select('state', 'Change to', next as [string, string][]) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Propose') : '—';
      return [e(x.temple.name), e(x.module), action];
    }), empty: 'No temples in your scope.' })) : '';
  const w = v.rows[0]?.window ?? sanitationDefaults.ministryWindowDays;
  // The first thing on the page: a decision for this person, else the temples that need a look, in plain words.
  const toDecide = v.canDecide ? v.rows.filter(x => x.pendingChange && x.pendingChange.proposedBy !== v.personId) : [];
  const worry = v.rows.filter(x => x.missed || x.actionsOverdue || x.failedCritical);
  const top = toDecide.length ? turnCard({ eyebrow: 'Your turn', title: toDecide.length === 1 ? `Approve cleaning for ${toDecide[0].temple.name}` : `Approve cleaning for ${toDecide.length} temples`, attr: 'ministry-decide',
      lead: `${toDecide.map(x => e(x.temple.name)).join(', ')} asked to change the cleaning module (${toDecide.map(x => e(x.pendingChange!.from) + ' to ' + e(x.pendingChange!.to)).join(', ')}). Write a short reason and approve in the list below.`,
      act: '<a class="button" href="#san-modules">Go to the approval</a>' })
    : card(worry.length ? 'Temples that need a look' : 'Temples', `<div data-ministry-sanitation-cards="${worry.length}">${(worry.length ? worry : v.rows).slice(0, 6).map(x => {
      const late = x.missed || x.actionsOverdue || x.failedCritical;
      const words = x.module !== 'active' ? 'Cleaning module not open' : late ? [x.missed ? x.missed + ' missed round(s)' : '', x.actionsOverdue ? x.actionsOverdue + ' late fix(es)' : '', x.failedCritical ? x.failedCritical + ' serious failure(s)' : ''].filter(Boolean).join(' · ') : `${x.submitted} of ${x.rounds} rounds done, nothing late`;
      return job(x.temple.name, words, btn('Open', ministrySanitationTempleUrl(x.temple.id), false), late ? 'data-urgent' : '');
    }).join('') || '<p class="pa-none">No temples in your scope.</p>'}</div>`);
  const modulesSection = modules.replace('<section class="section"', '<section class="section" id="san-modules"');
  return drawer({ id: 'page-title', title: 'Temple cleanliness and sanitation', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + v.scope.jurisdiction : ''} · ${v.today} (IST)`, close: '/ministry',
    actions: `<a class="button btn-secondary" href="${ministrySanitationRulesUrl}${(v.scope.jurisdiction ?? v.rows[0]?.temple.jurisdiction) ? '?jurisdiction=' + encodeURIComponent((v.scope.jurisdiction ?? v.rows[0]?.temple.jurisdiction)!) : ''}" data-ministry-sanitation-rules>Cleaning rules</a>`,
    body: top +
      (toDecide.length ? modulesSection : '') +
      moreDetails(`<p class="note">Read only. Rounds, inspections, corrective actions and escalations for the temples in your scope (${w} days back and ahead). Cleaner and owner identities, photos and free-text findings stay with each temple; nothing can be scheduled or changed from here.</p>` +
      (() => { const missing = [...new Set(v.rows.flatMap(x => x.rulesMissing))].sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
        return `<p class="note" data-sanitation-rules-pending="${missing.length}">Rules without a departmental decision in your scope: ${e(missing.join(', ')) || 'none'}. Production use stays blocked until all are decided.</p>`; })(), 'What you can see here, and the rules') +
      section('Temples', table({ caption: 'Sanitation by temple', head: ['Temple', 'District', 'Module', 'Rounds', 'Recorded', 'Missed', 'First-time pass', 'Critical failures', 'Actions not verified', 'Rooms on hold'],
        numeric: [3, 5, 7, 9], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-sanitation-table' })) + (toDecide.length ? '' : modules) });
}
function operations(o: MinistryTemple['operations']) {
  const inv = o.invoices;
  return section('Contractors, consumables, sensors and SMS (counts only)', `<p data-ministry-sanitation-operations="${o.contractsActive}|${inv.paid}|${inv.payoutFailed}|${o.itemsLow}|${o.sensorRounds}|${o.smsFailed}">` +
    `${o.contractsActive} active engagement(s) · ${o.crewRounds} crew round(s), ${o.crewRoundsInvoiced} invoiced · invoices: ${inv.matched} awaiting approval, ${inv.approved} approved, ${inv.paid} paid (${rupees(inv.paidMinor)} INR), ${inv.payoutFailed} payout failed, ${inv.rejected} rejected · ` +
    `${o.itemsActive} consumable item(s), ${o.itemsLow} low · ${o.sensorsActive} active sensor(s), ${o.sensorRounds} breach round(s) (${o.sensorRoundsOpen} open) · SMS: ${o.smsSent} sent, ${o.smsFailed} failed (${o.smsPermanentFailures} permanent), ${o.smsUndelivered} undelivered by receipt</p>`);
}
function ministryTempleDrawer(t: MinistryTemple) {
  const areas = table({ caption: 'Areas', head: ['Area', 'Category', 'Rounds', 'Missed', 'Failed inspection', 'Open'], numeric: [2, 3, 4, 5], attrs: 'data-ministry-sanitation-areas',
    rows: t.areas.map(a => [e(a.code), e(label(areaCategoryLabels, a.category)), String(a.rounds), String(a.missed), String(a.failed), String(a.open)]), empty: 'No areas.' });
  const overdue = table({ caption: 'Overdue rounds', head: ['Round', 'Area', 'When (IST)', 'Overdue for', 'Escalation', 'Cleaner'], attrs: 'data-ministry-sanitation-overdue',
    rows: t.overdueRounds.map(r => [`<span data-ministry-overdue-round="${e(r.number)}:${e(r.overdue)}">${e(r.number)}</span>`, e(r.areaCode), `${e(r.day)} ${e(r.start)}`, e(r.overdue), r.escalation ? 'L' + r.escalation : '—', r.cleaner ? e(r.cleaner) : '<span class="muted">withheld</span>']), empty: 'None.' });
  const actions = table({ caption: 'Corrective actions not verified', head: ['Action', 'Area', 'Severity', 'Kind', 'Due', 'Status', 'Owner'], attrs: 'data-ministry-sanitation-open-actions',
    rows: t.openActions.map(a => [e(a.number), e(a.areaCode), severityChip(a.severity), e(a.kind) + (a.workOrderNumber ? ' · ' + e(a.workOrderNumber) : ''), e(ist(a.dueAt)), `<span data-ministry-action="${e(a.number)}:${a.status}${a.overdue ? ':overdue' : ''}">${actionChip({ ...a, escalation: { level: a.escalation } })}</span>`, a.owner ? e(a.owner) : '<span class="muted">withheld</span>']), empty: 'None.' });
  return drawer({ id: 'ministry-sanitation-temple-title', title: t.temple.name, subtitle: `${templeIdentifier(t.temple)} · ${t.temple.jurisdiction} · read only`, close: ministrySanitationUrl, back: ministrySanitationUrl, backLabel: 'All temples',
    body: summaryLine(t.summary as Report['summary'], 'data-ministry-sanitation-summary') + operations(t.operations) + section('Areas', areas) + section('Overdue rounds', overdue) + section('Corrective actions', actions) });
}
type ParamSpec = { label: string; type: string; min?: number; max?: number; options?: [string, string][] };
function paramFields(ruleId: string, current: Record<string, unknown>) {
  const rule = sanitationRules.find(r => r.id === ruleId)!;
  return Object.entries(rule.parameters as Record<string, ParamSpec>).map(([k, spec]) => {
    const v = current[k];
    if (spec.type === 'int') return input('parameters.' + k, `${spec.label} (${spec.min} to ${spec.max})`, `inputmode="numeric" pattern="\\d{1,6}" value="${e(String(v ?? ''))}"`);
    if (spec.type === 'bool') return select('parameters.' + k, spec.label, [['true', 'Yes'], ['false', 'No']], String(v));
    if (spec.type === 'enum') return select('parameters.' + k, spec.label, spec.options!, String(v));
    return checks('parameters.' + k, spec.label, spec.options!, Array.isArray(v) ? v as string[] : []);
  }).join('');
}
function ministryRulesDrawer(v: RulesView, settings: SanitationSettings) {
  const rows = v.rules.map(r => {
    const def = sanitationRules.find(x => x.id === r.id)!;
    const proposed = Object.keys(def.parameters).map(k => `${k}: ${JSON.stringify((settings as unknown as Record<string, unknown>)[k])}`).join('; ');
    return [`<a href="${e(ministrySanitationRuleUrl(r.id, v.scope.jurisdiction))}" data-rule="${e(r.id)}">${e(r.id)}</a><br><small>${e(def.title)}</small>`, `<small>${e(proposed)}</small>`, `<small>${e(def.rationale)}</small>`, `<small>${e(def.approver)}</small>`,
      `<span data-rule-status="${e(r.id)}:${r.approved ? (r.approved.synthetic ? 'synthetic' : 'approved') : 'pending'}">${r.approved ? (r.approved.synthetic ? chip(`Synthetic fixture v${r.approved.version}`, 'neutral') : chip(`Approved v${r.approved.version}`, 'ok')) : chip('Pending departmental decision', 'warn')}</span>`,
      r.open ? `v${r.open.version} ${e(r.open.status)}` : '—'];
  });
  return drawer({ id: 'rules-title', title: 'Sanitation rules SN-1 to SN-12', subtitle: `${v.scope.stateScope} · ${v.scope.jurisdiction}`, close: ministrySanitationUrl, back: ministrySanitationUrl, backLabel: 'Cleaning by temple',
    body: '<p class="note">Each value is a proposal until the department issues a decision. A Ministry operator proposes a version, a different reviewer recommends, and a third person with a current authority instrument records the department\'s decision with its order reference, date and issuing authority. Production use of the sanitation module is refused until every rule has a departmental decision; versions recorded by synthetic demo accounts never count.</p>' +
      `<form class="filters filters-inline" method="get" action="${ministrySanitationRulesUrl}"><label>District <input name="jurisdiction" value="${e(v.scope.jurisdiction)}" pattern="[a-z0-9\\-]{3,64}"></label><button type="submit" class="btn-secondary">Show</button></form>` +
      table({ caption: 'Rules', head: ['Rule', 'Proposed value (in effect where not decided)', 'Rationale', 'Required approver', 'Status', 'Open version'], attrs: 'data-sanitation-rules', rows, empty: '' }) });
}
function ministryRuleDrawer(v: RulesView, ruleId: string, settings: SanitationSettings) {
  const r = v.rules.find(x => x.id === ruleId)!;
  const def = sanitationRules.find(x => x.id === ruleId)!;
  const open = r.open;
  const jur = hidden('jurisdiction', v.scope.jurisdiction);
  const propose = !open && v.can.propose ? section('Propose a version', form('/v1/hospitality/rules/propose', 'rule-propose', hidden('rule', ruleId) + jur +
    textarea('text', 'Rule text as the department should approve it', 'minlength="20" maxlength="1200" required', def.rule) + paramFields(ruleId, settings as unknown as Record<string, unknown>) +
    input('reason', 'Why this version', 'minlength="5" maxlength="250" required'), 'Propose version')) : '';
  const review = open?.status === 'proposed' && v.can.review ? section('Review', open.proposedBy === v.personId ? '<p>You proposed this version; a different reviewer reviews it.</p>'
    : form('/v1/hospitality/rules/review', 'rule-review', hidden('version', open.id) + select('recommendation', 'Recommendation', [['approve', 'Recommend approval'], ['reject', 'Recommend rejection']]) +
      input('note', 'Review note', 'minlength="5" maxlength="500" required'), 'Record review')) : '';
  const decide = open?.status === 'reviewed' && v.can.decide ? section('Record the departmental decision', open.proposedBy === v.personId || open.review?.by === v.personId
    ? '<p>You proposed or reviewed this version; a third person records the decision.</p>'
    : '<p class="note">Enter only a decision the department has actually issued, exactly as in its order.</p>' + form('/v1/hospitality/rules/decide', 'rule-decide', hidden('version', open.id) +
      select('outcome', 'Department decided', [['approved', 'Approved'], ['rejected', 'Rejected']]) + input('orderReference', 'Order reference', 'minlength="3" maxlength="80" required') +
      input('orderDate', 'Order date', 'type="date" required') + input('authority', 'Issuing authority', 'minlength="3" maxlength="120" required') + input('note', 'Note', 'minlength="5" maxlength="500" required'), 'Record decision')) : '';
  const versions = table({ caption: 'Versions', head: ['Version', 'Status', 'Parameters', 'Proposed', 'Review', 'Decision'], attrs: 'data-rule-versions',
    rows: r.versions.map(x => [String(x.version), `<span data-rule-version="${x.version}:${e(x.status)}${x.synthetic ? ':synthetic' : ''}">${e(x.status)}${x.synthetic ? ' (synthetic)' : ''}</span>`, `<small>${e(JSON.stringify(x.parameters))}</small>`, `${e(x.proposedBy)} · ${e(ist(x.proposedAt))}`,
      x.review ? `${e(x.review.by)}: ${e(x.review.recommendation)}` : '—', x.decision ? `${e(x.decision.outcome)} · ${e(x.decision.orderReference)} (${e(x.decision.orderDate)}) · ${e(x.decision.authority)} · recorded by ${e(x.decision.by)}` : '—']), empty: 'No versions yet.' });
  return drawer({ id: 'rule-title', title: `${ruleId} ${def.title}`, subtitle: r.approved ? `Approved version ${r.approved.version}${r.approved.synthetic ? ' (synthetic fixture, local only)' : ''}` : 'Pending departmental decision', close: ministrySanitationRulesUrl + '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction), back: ministrySanitationRulesUrl + '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction), backLabel: 'Cleaning rules',
    body: `<p><strong>Proposed rule:</strong> ${e(def.rule)}</p><p><strong>Rationale:</strong> ${e(def.rationale)}</p><p><strong>Required approver:</strong> ${e(def.approver)}</p>` + versions + propose + review + decide });
}
export async function sanitationMinistryPage(h: { sanitation: Sanitation; rules: PilotRules }, session: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams()): Promise<Routed> {
  // Registry operators and approvers without oversight permission reach the rules only.
  const v = await h.sanitation.ministryView(session).catch(error => { if (error instanceof AccessError && error.status === 403) return null; throw error; });
  const main = v ? ministryPage(v) : drawer({ id: 'page-title', title: 'Temple cleanliness and sanitation', subtitle: 'Sanitation rules', close: '/ministry',
    actions: `<a class="button btn-secondary" href="${ministrySanitationRulesUrl}" data-ministry-sanitation-rules>Cleaning rules</a>`,
    body: '<p class="note">Your assignment does not include oversight of temple sanitation; you can work on the sanitation rules.</p>' });
  if (!v && b === 'temples') return null;
  if (!b) return { main };
  if (b === 'temples' && c) return { main, drawer: ministryTempleDrawer(await h.sanitation.ministryTemple(session, c)) };
  if (b === 'rules') {
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'SN' });
    if (!c) return { main, drawer: ministryRulesDrawer(rv, sanitationDefaults) };
    if (rv.rules.some(r => r.id === c)) return { main, drawer: ministryRuleDrawer(rv, c, sanitationDefaults) };
  }
  return null;
}
