// Module 10 screens: the temple grievance page (overdue cases for supervisors, the case queue) with right-drawer flows for recording a
// complaint on a devotee's behalf, triage and assignment, internal notes, the response shown to the devotee and the resolution; and the
// Ministry grievance page (counts and overdue cases per temple in scope, module enablement, a case drawer with the audit history and no
// personal data). Every read and action is authorized by src/grievances.ts; these pages only decide what to show.
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { Grievances } from './grievances.ts';
import { categoryLabel, grievancePolicy } from './grievance-policy.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import type { GrievanceSupport } from './grievance-support.ts';
import { caseSupportSection, knNote, label, supportDrawer, supportRecordDrawer, supportUrl } from './grievance-support-pages.ts';
import type { StaffLang } from './grievance-support-pages.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel } | null;
type Overview = Awaited<ReturnType<Grievances['overview']>>;
type Detail = Awaited<ReturnType<Grievances['caseDetail']>>;
type MinistryView = Awaited<ReturnType<Grievances['ministryView']>>;
type MinistryCase = Awaited<ReturnType<Grievances['ministryCase']>>;
type Row = Overview['cases'][number];

export const grievancesUrl = '/temple/grievances';
export const newGrievanceUrl = grievancesUrl + '/new';
export const grievanceUrl = (id: string, query = '') => grievancesUrl + '/cases/' + encodeURIComponent(id) + (query ? '?' + query : '');
export const ministryGrievancesUrl = '/ministry/grievances';
export const ministryGrievanceUrl = (id: string) => ministryGrievancesUrl + '/cases/' + encodeURIComponent(id);
export const publicGrievanceUrl = (code: string, lang?: string) => '/temples/' + encodeURIComponent(code) + '/grievances' + (lang ? '?lang=' + lang : '');

const G = grievancePolicy;
const channelLabel = (c: string) => G.channels.find(([x]) => x === c)?.[1] ?? c;
const outcomeLabel = (o: string) => G.outcomes.find(([x]) => x === o)?.[1] ?? o;
// GR-18: staff labels in Kannada with ?lang=kn (engineering draft awaiting language review).
let L: StaffLang = 'en';
const priorityChip = (p: string) => p === 'urgent' ? chip(label(L, 'Urgent'), 'danger') : p === 'high' ? chip(label(L, 'High'), 'warn') : chip(label(L, 'Normal'), 'neutral');
const statusChip = (s: string) => s === 'new' ? chip(label(L, 'New, not triaged'), 'warn') : s === 'assigned' ? chip(label(L, 'Assigned'), 'neutral') : s === 'responded' ? chip(label(L, 'Responded'), 'ok') : chip(label(L, 'Resolved'), 'ok');
type Deadline = { overdue: boolean; escalated: boolean; hoursOverdue: number; hoursLeft: number | null; missedDeadline: boolean; status: string };
const due = (r: Deadline) => r.status === 'resolved' || r.status === 'responded' ? (r.missedDeadline ? chip(`Answered ${r.hoursOverdue} h late`, 'warn') : chip('Answered in time', 'ok'))
  : r.overdue ? chip(`Overdue ${r.hoursOverdue} h`, 'danger') + (r.escalated ? ' ' + chip('Escalated to EO', 'danger') : '') : chip(`${r.hoursLeft} h left`, 'neutral');
const lang = (l: string) => l === 'kn' ? 'Kannada' : 'English';
const pendingNote = (pending: { id: string; rule: string }[]) => `<details class="note" data-grievance-pending><summary>Demo defaults awaiting departmental confirmation (${pending.map(p => p.id).join(', ')})</summary><ul>${
  pending.map(p => `<li><strong>${e(p.id)}</strong> ${e(p.rule)}</li>`).join('')}</ul></details>`;
const outOfScope = '<p class="note" data-grievance-out-of-scope>Not built: a live helpline or IVR (a simulator runs in development only), e-mail notices, and a live SMS gateway (the local simulator stands in). Complaint text and contact details never enter the audit trail or the reporting mart.</p>';
const textarea = (name: string, label: string, attrs = '') => `<label>${e(label)} <textarea name="${e(name)}" ${attrs} rows="5"></textarea></label>`;
type Events = Detail['events'];
function trail(events: Events) {
  if (!events) return '';
  return section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-grievance-events',
    rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actorType === 'anonymous' ? 'devotee (public page)' : x.actor)}${x.role ? ' · ' + e(x.role) : ''} · ${e(ist(x.at))}</small>`,
      x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
}
const caseRow = (r: Row) => [`<a data-opens-drawer href="${e(grievanceUrl(r.id))}" data-grievance="${e(r.number)}">${e(r.number)}</a>${r.mine ? ' ' + chip('Assigned to you', 'neutral') : ''}`,
  `${e(ist(r.receivedAt))}<br><small>${e(channelLabel(r.channel))} · ${lang(r.language)}</small>`, e(categoryLabel(r.category, L)), priorityChip(r.priority),
  `<span data-grievance-due="${e(r.number)}:${r.overdue ? 'overdue' : r.missedDeadline ? 'late' : 'ok'}${r.escalated ? ':escalated' : ''}">${due(r)}</span>`,
  r.assigneeRole ? `${e(r.assignee ?? '')}<br><small>${e(r.assigneeRole)}</small>` : '—', `<span data-grievance-status="${e(r.number)}:${r.status}">${statusChip(r.status)}</span>`];

function templePage(v: Overview, templeName: string) {
  const head = ['Reference', 'Received', 'Category', 'Priority', 'Response deadline', 'Assigned to', 'Status'].map(h => label(L, h));
  const open = v.cases.filter(c => c.status !== 'resolved');
  const resolved = v.cases.filter(c => c.status === 'resolved').slice(0, 50);
  const overdue = v.overdue.length ? section(label(L, 'Overdue cases'), `<p class="note">Unanswered past the response deadline. Supervisors follow these up; ${G.escalateAfterHours} hours past the deadline a case is shown as escalated to the executive officer (GR-4, demo default).</p>` +
      table({ caption: 'Overdue cases', head: [...head, 'Your follow-up'], rows: v.overdue.map(r => [...caseRow(r as Row), r.assignedByMe ? chip('You assigned this', 'warn') : '']), attrs: 'data-grievance-overdue', empty: '' }), { id: 'overdue-cases' })
    : (v.can.route || v.can.oversee ? section(label(L, 'Overdue cases'), '<p class="empty" data-grievance-overdue-none>No case is past its response deadline.</p>', { id: 'overdue-cases' }) : '');
  const c = v.counts;
  const moduleNote = v.module === 'active' ? '' : `<p class="note" data-grievance-module="${e(v.module)}">Devotee grievances are <strong>${e(v.module.replace('_', ' '))}</strong> for this temple: new complaints are not accepted until the Ministry activates the module. Existing cases can still be handled.</p>`;
  return drawer({ id: 'page-title', title: label(L, 'Devotee support and grievances'), subtitle: `${templeName} · ${ist(v.now)}`, close: '/temple', back: '/temple', backLabel: 'Overview',
    actions: (v.can.record ? `<a class="button" data-opens-drawer href="${newGrievanceUrl}" data-new-grievance>${e(label(L, 'Record a complaint for a devotee'))}</a>` : '') +
      (v.can.route || v.can.oversee ? ` <a class="button btn-secondary" data-opens-drawer href="${supportUrl}" data-support>${e(label(L, 'Lost property, persons and helpline'))}</a>` : '') +
      ` <a class="button btn-secondary" href="${grievancesUrl}${L === 'kn' ? '' : '?lang=kn'}" data-staff-lang="${L === 'kn' ? 'en' : 'kn'}" lang="${L === 'kn' ? 'en' : 'kn'}">${L === 'kn' ? 'English' : 'ಕನ್ನಡ'}</a>` +
      ` <a class="button btn-secondary" href="${e(publicGrievanceUrl(v.temple.registryCode))}" data-public-page>Public complaint page</a>`,
    body: knNote(L) + moduleNote +
      `<div class="count-links case-counts" data-grievance-counts="${c.total}|${c.open}|${c.overdue}|${c.escalated}|${c.resolved}">` +
      `<a href="#open-cases"><strong>${c.open}</strong>${e(label(L, 'Open cases'))}<small>${c.new} ${L === 'kn' ? 'ವರ್ಗೀಕರಿಸಿಲ್ಲ' : 'not triaged'}</small></a>` +
      `<a href="#${overdue ? 'overdue-cases' : 'open-cases'}"><strong>${c.overdue}</strong>${e(label(L, 'Overdue cases'))}<small>${c.escalated} ${L === 'kn' ? 'ಮೇಲಧಿಕಾರಿಗೆ ಕಳುಹಿಸಲಾಗಿದೆ' : 'escalated'}</small></a>` +
      `<div><strong>${c.responded}</strong>${L === 'kn' ? 'ಉತ್ತರಿಸಲಾಗಿದೆ' : 'Answered'}<small>${c.respondedInTime} ${L === 'kn' ? 'ಸಮಯಕ್ಕೆ' : 'in time'}</small></div>` +
      `<a href="#resolved-cases"><strong>${c.resolved}</strong>${L === 'kn' ? 'ಪರಿಹರಿಸಿದವು' : 'Resolved'}<small>${e(label(L, 'Recently resolved'))} →</small></a></div>` +
      pendingNote(v.pending) +
      '<details class="note"><summary>Complaint handling, privacy and unavailable channels</summary><p>Devotees can submit complaints in Kannada or English online or through the help desk. Each case has a reference and a private access code. The help desk assigns an officer and a response deadline. Devotees see the response and resolution. Internal notes stay private.</p>' +
      outOfScope + '</details>' +
      overdue + section(label(L, 'Open cases'), table({ caption: 'Open cases', head, rows: open.map(caseRow), attrs: 'data-grievance-open', empty: 'No open cases.' }), { id: 'open-cases' }) +
      section(label(L, 'Recently resolved'), table({ caption: 'Resolved cases', head, rows: resolved.map(caseRow), attrs: 'data-grievance-resolved', empty: 'Nothing resolved yet.' }), { id: 'resolved-cases' }) });
}

function newCaseDrawer(v: Overview) {
  const body = v.can.record ? form('/v1/grievances/cases', 'grievance-record', hidden('requestKey', key('grv')) +
      select('channel', 'How the devotee reached us', G.channels.filter(([c]) => c !== 'public-web')) + select('language', 'Language of the complaint', [['kn', 'Kannada (ಕನ್ನಡ)'], ['en', 'English']]) +
      select('category', 'Category (demo categories, GR-1)', G.categories.map(([id, en, kn]) => [id, `${en} · ${kn}`] as [string, string])) +
      textarea('description', 'Complaint, in the devotee\'s words', `required minlength="${G.text.minimum}" maxlength="${G.text.maximum}"`) +
      input('name', 'Devotee name (optional)', `maxlength="${G.name.maximum}"`) +
      select('contactKind', 'Reply to (optional)', [['none', 'No contact (the devotee checks with the reference and code)'], ['phone', 'Mobile number'], ['email', 'E-mail']]) +
      input('contact', 'Mobile number or e-mail (optional)', 'maxlength="120" spellcheck="false"') +
      `<label><input type="checkbox" name="consent" value="yes"> The devotee agrees that the name and contact are used only to answer this complaint (erased ${G.retention.contactDays} days after it is resolved, GR-5).</label>` +
      '<p class="consequence">Gives the devotee a reference and a private access code: read them out or write them down for the devotee. The code is shown to you once.</p>', 'Record complaint')
    : '<p>Complaints are recorded on a devotee\'s behalf by the temple help desk while the module is active.</p>';
  return drawer({ id: 'grievance-new-title', title: 'Record a complaint', subtitle: 'For a devotee at the help desk, on the telephone or by letter', close: grievancesUrl, body });
}

function caseDrawer(d: Detail, support = '') {
  const c = d.case;
  const issued = d.accessCode ? `<div class="note" data-access-code="${e(d.accessCode)}"><p><strong>Give these to the devotee now.</strong> Reference <code>${e(c.number)}</code> · access code <code>${e(d.accessCode)}</code>. ` +
    `With both, the devotee can check the status and read the response on the temple's public page. The code is not shown again.</p></div>` : '';
  const text = d.textShown ? section('Complaint', `<blockquote data-grievance-text lang="${c.language}">${e(c.description ?? '').replaceAll('\n', '<br>')}</blockquote>` +
      `<dl><dt>Devotee</dt><dd>${c.devoteeName ? e(c.devoteeName) : c.contactErased ? 'Erased under the retention rule (GR-5)' : 'Not given'}</dd>` +
      `<dt>Contact</dt><dd data-grievance-contact>${c.contact ? `${e(c.contact.kind === 'phone' ? 'Mobile' : 'E-mail')} ${e(c.contact.display)}${d.can.contact && /•/.test(c.contact.display) ? ` · <a data-opens-drawer href="${e(grievanceUrl(c.id, 'contact=1'))}" data-show-contact>Show (recorded in the audit trail)</a>` : ''}` : c.contactErased ? 'Erased (GR-5)' : 'None'}</dd></dl>`)
    : section('Complaint', '<p data-grievance-text-hidden>The complaint text and contact details are visible to the help desk and the assigned grievance officer only.</p>');
  const assign = d.can.assign ? (d.officers.length ? form('/v1/grievances/cases/assign', 'grievance-assign', hidden('case', c.id) + hidden('version', String(c.version)) +
      select('category', 'Category', G.categories.map(([id, en]) => [id, en] as [string, string]), c.category) +
      select('priority', 'Priority (sets the response deadline from intake, GR-2)', [['urgent', `Urgent: ${G.responseHours.urgent} h`], ['high', `High: ${G.responseHours.high} h`], ['normal', `Normal: ${G.responseHours.normal / 24} days`]], c.priority) +
      select('assignee', 'Grievance officer', d.officers.map(o => [o.personId + '|' + o.assignmentId, `${o.personId} (${o.role})`] as [string, string]), c.assignee ? c.assignee.personId + '|' + c.assignee.assignmentId : undefined) +
      `<p class="consequence">${c.assignee ? 'Reassigns the case; the previous officer can no longer respond.' : 'The officer must answer the devotee by the deadline. You are the supervisor this case is overdue for.'}</p>`, c.assignee ? 'Save triage and reassign' : 'Assign')
    : '<p>No grievance officer of this temple can take cases right now (a current, case-bound grievance officer assignment is needed).</p>') : '';
  const notes = d.textShown ? section('Internal notes (never shown to the devotee)', `<ol class="history" data-grievance-notes>${(c.notes ?? []).map(n => `<li>${e(ist(n.at))} · ${e(n.by)} (${e(n.role)}): ${e(n.text)}</li>`).join('')}</ol>` +
      (d.can.note ? form('/v1/grievances/cases/notes', 'grievance-note', hidden('case', c.id) + hidden('requestKey', key('gnt')) + textarea('text', 'Note', 'required minlength="3" maxlength="1000"'), 'Add note', true) : '')) : '';
  const shown = d.textShown ? section('What the devotee sees', `<dl data-grievance-public="${e(c.status)}"><dt>Response</dt><dd>${c.response ? `${e(c.response.text)}<br><small>${e(ist(c.response.at))} · ${c.response.withinDeadline ? 'within the deadline' : 'after the deadline'}</small>` : 'Not answered yet.'}</dd>` +
      `<dt>Resolution</dt><dd>${c.resolution ? `${e(outcomeLabel(c.resolution.outcome))}: ${e(c.resolution.summary)}<br><small>${e(ist(c.resolution.at))}</small>` : '—'}</dd></dl>` +
      (d.can.respond ? form('/v1/grievances/cases/respond', 'grievance-respond', hidden('case', c.id) + hidden('version', String(c.version)) + hidden('requestKey', key('grs')) +
        textarea('text', `Response to the devotee (in ${lang(c.language)})`, 'required minlength="10" maxlength="2000"') + '<p class="consequence">The devotee sees this with the reference and access code. It cannot be edited afterwards.</p>', 'Send response') : '') +
      (d.can.resolve ? form('/v1/grievances/cases/resolve', 'grievance-resolve', hidden('case', c.id) + hidden('version', String(c.version)) + hidden('requestKey', key('grz')) +
        select('outcome', 'Outcome', G.outcomes) + textarea('summary', 'Resolution summary for the devotee', 'required minlength="10" maxlength="1000"'), 'Resolve case') : '')) : '';
  const officerNote = !d.can.respond && !d.can.resolve && c.assignee && c.assignee.personId !== d.personId && (c.status === 'assigned' || c.status === 'responded')
    ? `<p data-not-assignee>Only the assigned officer (${e(c.assignee.personId)}) can respond to or resolve this case.</p>` : '';
  return drawer({ id: 'grievance-title', title: 'Complaint ' + c.number, subtitle: `${categoryLabel(c.category)} · ${lang(c.language)} · ${channelLabel(c.channel)}`, close: grievancesUrl,
    body: issued + `<dl data-grievance-detail="${e(c.number)}:${c.status}:${c.version}"><dt>Status</dt><dd>${statusChip(c.status)}</dd><dt>Priority</dt><dd>${priorityChip(c.priority)}</dd>` +
      `<dt>Received</dt><dd>${e(ist(c.receivedAt))} · ${e(channelLabel(c.channel))}${c.receivedBy === 'public' ? '' : ' · recorded by ' + e(c.receivedBy)}</dd>` +
      `<dt>Response deadline</dt><dd>${e(ist(c.responseDueAt))} · ${due(c)}</dd>` +
      `<dt>Assigned to</dt><dd>${c.assignee ? `${e(c.assignee.personId)} (${e(c.assignee.role)}) by ${e(c.assignee.assignedBy)} (${e(c.assignee.assignedByRole)}) · ${e(ist(c.assignee.at))}` : 'Not yet assigned'}</dd></dl>` +
      text + (assign ? section('Triage and assignment', assign) : '') + officerNote + shown + support + notes + trail(d.events) + `<h3>History</h3>${historyList(c.history)}` });
}
function contactDrawer(d: Detail) {
  const c = d.case;
  return drawer({ id: 'grievance-contact-title', title: 'Devotee contact', subtitle: c.number, close: grievancesUrl, back: grievanceUrl(c.id),
    body: `<p data-grievance-contact-full>${e(c.contact?.kind === 'phone' ? 'Mobile' : 'E-mail')}: <strong>${e(c.contact?.display ?? '')}</strong></p><p class="note">Use it only to answer this complaint. This view is recorded in the case's audit trail.</p>` });
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
export async function grievanceTemplePage(h: { grievances: Grievances; support: GrievanceSupport }, session: string, name: string, [b, c]: (string | undefined)[], query: URLSearchParams): Promise<Routed> {
  const g = h.grievances;
  const lang: StaffLang = query.get('lang') === 'kn' ? 'kn' : 'en';
  // Rendering is synchronous: the label language is set just for each render, so concurrent requests never share it.
  const render = <T>(f: () => T) => { L = lang; try { return f(); } finally { L = 'en'; } };
  const v = await g.overview(session);
  const main = render(() => templePage(v, name));
  if (!b) return { main };
  if (b === 'new' && !c) return { main, drawer: render(() => newCaseDrawer(v)) };
  if (b === 'support' && !c) { const s = await optional(() => h.support.overview(session)); return s ? { main, drawer: supportDrawer(s, lang) } : null; }
  if (b === 'support' && c) { const r = await optional(() => h.support.record(session, c)); return r ? { main, drawer: supportRecordDrawer(r) } : null; }
  if (b === 'cases' && c) {
    const contact = query.get('contact') === '1';
    const d = await optional(() => g.caseDetail(session, c, { contact, issued: query.get('issued') === '1' }));
    if (!d) return null;
    const facts = contact ? null : await optional(() => h.support.forCase(session, c)).catch(() => null);
    return { main, drawer: render(() => contact ? contactDrawer(d) : caseDrawer(d, facts ? caseSupportSection(facts) : '')) };
  }
  return null;
}

// ---------------- Ministry ----------------
function ministryPage(v: MinistryView) {
  const rows = v.rows.map(x => [e(x.temple.name), e(x.temple.jurisdiction), `<span data-ministry-grievance-module="${e(x.temple.id)}:${e(x.module)}">${x.module === 'active' ? chip('Active', 'ok') : chip(x.module.replace('_', ' '), 'neutral')}</span>`,
    String(x.counts.open), `<span data-ministry-grievance-overdue="${e(x.temple.id)}:${x.counts.overdue}">${x.counts.overdue ? chip(String(x.counts.overdue), 'danger') : '0'}</span>`, String(x.counts.escalated),
    `${x.counts.respondedInTime} of ${x.counts.responded}`, String(x.counts.resolved)]);
  const overdue = v.rows.flatMap(x => x.overdue.map(c => [`<a data-opens-drawer href="${e(ministryGrievanceUrl(c.id))}" data-ministry-grievance="${e(c.number)}">${e(c.number)}</a>`, e(x.temple.name),
    e(categoryLabel(c.category)), priorityChip(c.priority), e(ist(c.receivedAt)), `${e(ist(c.responseDueAt))}<br>${due(c)}`, e(c.assigneeRole ?? 'not assigned'), statusChip(c.status)]));
  const modules = v.canPropose || v.canDecide ? section('Module enablement (two Ministry people)', table({ caption: 'Grievance module per temple', head: ['Temple', 'State', 'Change'], attrs: 'data-ministry-grievance-modules',
    rows: v.rows.map(x => {
      const ch = x.pendingChange;
      const next = x.module === 'active' ? [['suspended', 'Suspend'], ['retired', 'Retire']] : [['active', 'Activate']];
      const action = ch ? (v.canDecide && ch.proposedBy !== v.personId ? form('/v1/hospitality/module/decide', 'grievance-module-approve', hidden('change', ch.id) + hidden('decision', 'approve') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), `Approve: ${ch.from} → ${ch.to}`)
          : `<span data-module-pending>${e(ch.from)} → ${e(ch.to)} proposed by ${e(ch.proposedBy)}; a different approver with jurisdiction decides</span>`)
        : v.canPropose ? form('/v1/hospitality/module/propose', 'grievance-module-propose', hidden('temple', x.temple.id) + hidden('module', 'grievances') + select('state', 'Change to', next as [string, string][]) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Propose') : '—';
      return [e(x.temple.name), e(x.module), action];
    }), empty: 'No temples in your scope.' })) : '';
  return drawer({ id: 'page-title', title: 'Devotee grievances', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + v.scope.jurisdiction : ''} · ${ist(v.now)}`, close: '/ministry',
    body: `<p class="note">Open, overdue and escalated devotee complaints for the temples in your scope only. Complaint text, devotee names and contact details, internal notes and responses stay with each temple; you see references, categories, dates, roles and the audit history.</p>` + pendingNote(v.pending) +
      section('Temples', table({ caption: 'Grievances by temple', head: ['Temple', 'District', 'Module', 'Open', 'Overdue', 'Escalated', 'Answered in time', 'Resolved'], numeric: [3, 4, 5, 7], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-grievance-table' })) +
      section('Overdue cases', table({ caption: 'Overdue cases', head: ['Reference', 'Temple', 'Category', 'Priority', 'Received', 'Deadline', 'Assigned role', 'Status'], rows: overdue, empty: 'No overdue cases in your scope.', attrs: 'data-ministry-grievance-overdue-list' })) + modules });
}
function ministryCaseDrawer(m: MinistryCase) {
  const c = m.case;
  return drawer({ id: 'ministry-grievance-title', title: 'Complaint ' + c.number, subtitle: `${m.temple.name} · ${m.temple.jurisdiction}`, close: ministryGrievancesUrl,
    body: `<dl data-ministry-grievance-detail="${e(c.number)}:${c.status}:${c.overdue ? 'overdue' : 'late'}"><dt>Category</dt><dd>${e(categoryLabel(c.category))}</dd><dt>Priority</dt><dd>${priorityChip(c.priority)}</dd>` +
      `<dt>Received</dt><dd>${e(ist(c.receivedAt))} · ${e(channelLabel(c.channel))} · ${lang(c.language)}</dd><dt>Response deadline</dt><dd>${e(ist(c.responseDueAt))} · ${due(c)}</dd>` +
      `<dt>Assigned</dt><dd>${c.assigneeRole ? `${e(c.assigneeRole)} (by ${e(c.assignedByRole ?? '')})` : 'Not assigned'}</dd><dt>Status</dt><dd>${statusChip(c.status)}</dd></dl>` +
      '<p class="note">Restricted view: no complaint text, devotee details, notes or responses.</p>' +
      section('Audit history', table({ caption: 'Audit history', head: ['#', 'When', 'Action', 'Role', 'Outcome'], numeric: [0], attrs: 'data-ministry-grievance-history',
        rows: m.history.map(h => [String(h.seq), e(ist(h.at)), e(h.action), e(h.role ?? ''), h.outcome === 'allowed' ? chip('allowed', 'ok') : chip('refused: ' + (h.reason ?? ''), 'danger')]), empty: 'No events.' })) });
}
export async function grievanceMinistryPage(g: Grievances, session: string, [b, c]: (string | undefined)[], onlyTemple?: string): Promise<Routed> {
  const all = await g.ministryView(session);
  const v = onlyTemple ? { ...all, rows: all.rows.filter(r=>r.temple.id===onlyTemple) } : all;
  if (onlyTemple && !v.rows.length) return null;
  const main = ministryPage(v);
  if (!b) return { main };
  if (b === 'cases' && c) return { main, drawer: ministryCaseDrawer(await g.ministryCase(session, c)) };
  return null;
}
