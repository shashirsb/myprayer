// Module 10 screens: the temple grievance page (overdue cases for supervisors, the case queue) with right-drawer flows for recording a
// complaint on a devotee's behalf, triage and assignment, internal notes, the response shown to the devotee and the resolution; and the
// Ministry grievance page (counts and overdue cases per temple in scope, module enablement, a case drawer with the audit history and no
// personal data). Every read and action is authorized by src/grievances.ts; these pages only decide what to show.
import { districtName } from './district-name.ts';
import { ministryCascade } from './ministry-line.ts';
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { Grievances } from './grievances.ts';
import { categoryLabel, grievancePolicy } from './grievance-policy.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import type { GrievanceSupport } from './grievance-support.ts';
import { caseSupportSection, foundPage, helplinePage, knNote, label, listsPage, missingPage, supportHubPage, supportRecordDrawer } from './grievance-support-pages.ts';
import type { StaffLang } from './grievance-support-pages.ts';
import { casePathCard, caseStops, dayTime, dueWords, nameOf, personOf, statusWords, workCard, workGroups } from './grievance-path.ts';
import type { People } from './eticket-path.ts';
import { personCard, phoneText } from './eticket-path.ts';
import { roleLabel } from './module-milestones.ts';
import { card, btn, dark, job } from './amenities-board.ts';
import { casesUrl, grievancesUrl, grievanceUrl, grievanceWork, newGrievanceUrl, decisionsPage, todayPage } from './grievance-board.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel } | null;
type Overview = Awaited<ReturnType<Grievances['overview']>>;
type Detail = Awaited<ReturnType<Grievances['caseDetail']>>;
type MinistryView = Awaited<ReturnType<Grievances['ministryView']>>;
type MinistryCase = Awaited<ReturnType<Grievances['ministryCase']>>;
type Row = Overview['cases'][number];

export { grievancesUrl, newGrievanceUrl, grievanceUrl };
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
const caseRow = (r: Row) => [`<a href="${e(grievanceUrl(r.id))}" data-grievance="${e(r.number)}">${e(r.number)}</a>${r.mine ? ' ' + chip('Assigned to you', 'neutral') : ''}`,
  `${e(ist(r.receivedAt))}<br><small>${e(channelLabel(r.channel))} · ${lang(r.language)}</small>`, e(categoryLabel(r.category, L)), priorityChip(r.priority),
  `<span data-grievance-due="${e(r.number)}:${r.overdue ? 'overdue' : r.missedDeadline ? 'late' : 'ok'}${r.escalated ? ':escalated' : ''}">${due(r)}</span>`,
  r.assigneeRole ? `${e(r.assignee ?? '')}<br><small>${e(r.assigneeRole)}</small>` : '—', `<span data-grievance-status="${e(r.number)}:${r.status}">${statusChip(r.status)}</span>`];

function casesPage(v: Overview, templeName: string, people: People = {}) {
  const head = ['Reference', 'Received', 'Category', 'Priority', 'Response deadline', 'Assigned to', 'Status'].map(h => label(L, h));
  const open = v.cases.filter(c => c.status !== 'resolved');
  const resolved = v.cases.filter(c => c.status === 'resolved').slice(0, 50);
  const overdue = v.overdue.length ? section(label(L, 'Overdue cases'), `<p class="note">Unanswered past the response deadline. Supervisors follow these up; ${G.escalateAfterHours} hours past the deadline a case is shown as escalated to the executive officer (GR-4, demo default).</p>` +
      table({ caption: 'Overdue cases', head: [...head, 'Your follow-up'], rows: v.overdue.map(r => [...caseRow(r as Row), r.assignedByMe ? chip('You assigned this', 'warn') : '']), attrs: 'data-grievance-overdue', empty: '' }), { id: 'overdue-cases' })
    : (v.can.route || v.can.oversee ? section(label(L, 'Overdue cases'), '<p class="empty" data-grievance-overdue-none>No case is past its response deadline.</p>', { id: 'overdue-cases' }) : '');
  const c = v.counts;
  const moduleNote = v.module === 'active' ? '' : `<p class="note" data-grievance-module="${e(v.module)}">Devotee grievances are <strong>${e(v.module.replace('_', ' '))}</strong> for this temple: new complaints are not accepted until the Ministry activates the module. Existing cases can still be handled.</p>`;
  // One sentence per role: what this page is for (the help desk, the grievance officer, the temple's oversight readers).
  const lead = v.can.route ? 'Write down devotees’ complaints and send each one to a grievance officer. Follow up the late ones.'
    : v.can.officer ? 'Answer the complaints given to you before the date shown, then close them.'
    : 'See every complaint, who is answering it and which are late. The complaint text stays with the help desk and the officer.';
  const groups = workGroups(v.cases as Parameters<typeof workGroups>[0], { desk: v.can.route, officer: v.can.officer });
  const work = groups.length ? groups.map(g => `<div class="grv-group" id="grv-${e(g.id)}" data-grv-group="${e(g.id)}:${g.rows.length}"><h3>${e(g.title)} <span class="grv-group-count">${g.rows.length}</span></h3><p class="grv-hint">${e(g.hint)}</p>` +
      `<div class="grv-cards">${g.rows.slice(0, 30).map(r => workCard(r as Parameters<typeof workCard>[0], grievanceUrl(r.id), x => categoryLabel(x, L), people)).join('')}</div></div>`).join('')
    : `<p class="grv-empty" data-grv-empty>Nothing waiting. ${v.can.route ? 'When a devotee comes to the desk, press “Record a complaint”.' : v.can.officer ? 'Complaints the help desk sends you appear here.' : 'Open complaints appear here.'}</p>`;
  const names = (role: string) => (people[role] ?? []).map(p => p.name + (p.you ? ' (you)' : '')).join(', ');
  const desk = names('helpdesk-operator'), officers = names('grievance-officer');
  const team = desk || officers ? `<p class="grv-team" data-grv-team>${desk ? 'Help desk: ' + e(desk) + '. ' : ''}${officers ? 'Grievance officer' + ((people['grievance-officer'] ?? []).length > 1 ? 's' : '') + ': ' + e(officers) + '.' : 'No grievance officer on the roster yet: complaints cannot be sent on.'}</p>` : '';
  return drawer({ id: 'page-title', title: L === 'kn' ? 'ಭಕ್ತರ ಸಹಾಯ ಮತ್ತು ದೂರುಗಳು' : label(L, 'Complaints'), subtitle: `${templeName} · ${ist(v.now)}`, close: '/temple', back: grievancesUrl, backLabel: v.can.route || v.can.oversee ? 'Today' : 'My work',
    actions: (v.can.record ? `<a class="button" href="${newGrievanceUrl}" data-new-grievance>${e(L === 'kn' ? label(L, 'Record a complaint for a devotee') : 'Record a complaint')}</a>` : '') +
      ` <a class="button btn-secondary" href="${casesUrl}${L === 'kn' ? '' : '?lang=kn'}" data-staff-lang="${L === 'kn' ? 'en' : 'kn'}" lang="${L === 'kn' ? 'en' : 'kn'}">${L === 'kn' ? 'English' : 'ಕನ್ನಡ'}</a>` +
      ` <a class="button btn-secondary" href="${e(publicGrievanceUrl(v.temple.registryCode))}" data-public-page>Devotees’ complaint page</a>`,
    body: knNote(L) + moduleNote + `<p class="grv-lead" data-grv-lead>${e(lead)}</p>` + team +
      `<div class="count-links case-counts grv-counts" data-grievance-counts="${c.total}|${c.open}|${c.overdue}|${c.escalated}|${c.resolved}">` +
      `<a href="#grv-work"><strong>${c.open}</strong>${L === 'kn' ? e(label(L, 'Open cases')) : 'Open'}<small>${c.new} ${L === 'kn' ? 'ವರ್ಗೀಕರಿಸಿಲ್ಲ' : 'need an officer'}</small></a>` +
      `<a href="#grv-work"><strong>${c.overdue}</strong>${L === 'kn' ? e(label(L, 'Overdue cases')) : 'Late'}<small>${c.escalated} ${L === 'kn' ? 'ಮೇಲಧಿಕಾರಿಗೆ ಕಳುಹಿಸಲಾಗಿದೆ' : 'shown to the EO'}</small></a>` +
      `<div><strong>${c.responded}</strong>${L === 'kn' ? 'ಉತ್ತರಿಸಲಾಗಿದೆ' : 'Answered'}<small>${c.respondedInTime} ${L === 'kn' ? 'ಸಮಯಕ್ಕೆ' : 'in time'}</small></div>` +
      `<a href="#grv-all"><strong>${c.resolved}</strong>${L === 'kn' ? 'ಪರಿಹರಿಸಿದವು' : 'Closed'}<small>${L === 'kn' ? e(label(L, 'Recently resolved')) : 'See all'} →</small></a></div>` +
      `<div class="grv-work" id="grv-work">${work}</div>` +
      `<details class="path-more grv-all" id="grv-all"><summary>All complaints (table)</summary><div class="path-more-body">` +
      overdue + section(label(L, 'Open cases'), table({ caption: 'Open cases', head, rows: open.map(caseRow), attrs: 'data-grievance-open', empty: 'No open cases.' }), { id: 'open-cases' }) +
      section(label(L, 'Recently resolved'), table({ caption: 'Resolved cases', head, rows: resolved.map(caseRow), attrs: 'data-grievance-resolved', empty: 'Nothing resolved yet.' }), { id: 'resolved-cases' }) + '</div></details>' });
}

// The rules, privacy and what is not built: at the foot of the Today page.
function aboutDetails(v: Overview) {
  return `<details class="path-more grv-about"><summary>About this page: rules, privacy and what is not built</summary><div class="path-more-body">` + pendingNote(v.pending) +
    '<p>Devotees can submit complaints in Kannada or English online or through the help desk. Each case has a reference and a private access code. The help desk assigns an officer and a response deadline. Devotees see the response and resolution. Internal notes stay private.</p>' +
    outOfScope + '</div></details>';
}

function newCaseDrawer(v: Overview) {
  // Same fields and endpoint as before, in the order of a conversation with the devotee: what it is about, their words, then optional
  // name and contact. The category list is the demo list (GR-1); that note now sits under the field instead of in its label.
  const body = v.can.record ? `<p class="grv-lead">Write the complaint as the devotee tells it. Saving gives the devotee a reference and a private code to check the answer.</p>` +
    form('/v1/grievances/cases', 'grievance-record', hidden('requestKey', key('grv')) +
      `<fieldset class="grv-step"><legend>1. What is it about?</legend>` +
      select('category', 'What is the complaint about?', G.categories.map(([id, en, kn]) => [id, `${en} · ${kn}`] as [string, string])) +
      textarea('description', 'The complaint, in the devotee\'s words', `required minlength="${G.text.minimum}" maxlength="${G.text.maximum}" placeholder="For example: the prasada counter closed at 6 pm and we were turned away."`) +
      `<div class="grv-pair">${select('language', 'Language they used', [['kn', 'Kannada (ಕನ್ನಡ)'], ['en', 'English']])}${select('channel', 'How they reached us', G.channels.filter(([c]) => c !== 'public-web'))}</div></fieldset>` +
      `<fieldset class="grv-step"><legend>2. How to reach the devotee (optional)</legend>` +
      input('name', 'Devotee name', `maxlength="${G.name.maximum}"`) +
      `<div class="grv-pair">${select('contactKind', 'Reply to', [['none', 'No contact: they check with the reference and code'], ['phone', 'Mobile number'], ['email', 'E-mail']])}` +
      input('contact', 'Mobile number or e-mail', 'maxlength="120" spellcheck="false" placeholder="10-digit mobile, e.g. 98765 43210"') + '</div>' +
      `<label class="check"><input type="checkbox" name="consent" value="yes"> The devotee agrees that the name and contact are used only to answer this complaint (erased ${G.retention.contactDays} days after it is closed).</label></fieldset>` +
      '<p class="consequence">Next: you will see the reference and a private code once. Read them out or write them down for the devotee, then send the complaint to an officer.</p>', 'Save and give the devotee a code')
    : '<p>Complaints are recorded on a devotee\'s behalf by the temple help desk while the module is active.</p>';
  return drawer({ id: 'grievance-new-title', title: 'Record a complaint', subtitle: 'For a devotee at the desk, on the phone or by letter', close: '/temple', back: grievancesUrl, backLabel: v.can.route || v.can.oversee ? 'Today' : 'My work', body });
}

function caseDrawer(d: Detail, support = '', people: People = {}) {
  const c = d.case;
  const short = c.number.split('/').slice(-2).join('/');
  // The access code, once, as the first thing on the screen, with what to do next.
  const issued = d.accessCode ? `<div class="note grv-code" data-access-code="${e(d.accessCode)}"><p class="grv-code-title"><strong>Give these to the devotee now.</strong> The code is not shown again.</p>` +
    `<div class="grv-code-pair"><div><small>Reference</small><code>${e(c.number)}</code><button type="button" class="person-copy" data-copy-text="${e(c.number)}">Copy</button></div>` +
    `<div><small>Private access code</small><code class="grv-code-big">${e(d.accessCode)}</code><button type="button" class="person-copy" data-copy-text="${e(d.accessCode)}">Copy</button></div></div>` +
    `<p>With both, the devotee can check the answer on the temple's public page.</p>` +
    `<p class="grv-next">${d.can.assign ? '<a class="button" href="#grv-step">Send it to an officer ↓</a> ' : ''}<a class="button btn-secondary" href="${newGrievanceUrl}">Record another complaint</a></p></div>` : '';
  const text = d.textShown ? `<div class="grv-said" data-grievance-text-block><small>The devotee said</small><blockquote data-grievance-text lang="${c.language}">${e(c.description ?? '').replaceAll('\n', '<br>')}</blockquote>` +
      `<dl><dt>Devotee</dt><dd>${c.devoteeName ? e(c.devoteeName) : c.contactErased ? 'Erased under the retention rule (GR-5)' : 'Not given'}</dd>` +
      `<dt>Contact</dt><dd data-grievance-contact>${c.contact ? `${e(c.contact.kind === 'phone' ? 'Mobile' : 'E-mail')} ${e(c.contact.display)}${d.can.contact && /•/.test(c.contact.display) ? ` · <a href="${e(grievanceUrl(c.id, 'contact=1'))}" data-show-contact>Show the full ${c.contact.kind === 'phone' ? 'number' : 'address'} (noted in the record)</a>` : ''}` : c.contactErased ? 'Erased (GR-5)' : 'None'}</dd></dl></div>`
    : '<p class="grv-said" data-grievance-text-hidden>The complaint text and contact details are seen only by the help desk and the officer answering it.</p>';
  const officerLabel = (o: Detail['officers'][number]) => { const p = personOf(people, o.personId); return p ? `${p.name}${p.phone ? ' · ' + phoneText(p.phone) : ''}${p.you ? ' (you)' : ''}` : `${o.personId} (${o.role})`; };
  const assignForm = (again: boolean) => d.officers.length ? form('/v1/grievances/cases/assign', 'grievance-assign', hidden('case', c.id) + hidden('version', String(c.version)) +
      select('category', 'What is it about?', G.categories.map(([id, en]) => [id, en] as [string, string]), c.category) +
      select('priority', 'How urgent is it? (sets the answer-by date)', [['urgent', `Urgent: answer within ${G.responseHours.urgent} hours`], ['high', `High: answer within ${G.responseHours.high / 24} days`], ['normal', `Normal: answer within ${G.responseHours.normal / 24} days`]], c.priority) +
      select('assignee', 'Grievance officer who will answer', d.officers.map(o => [o.personId + '|' + o.assignmentId, officerLabel(o)] as [string, string]), c.assignee ? c.assignee.personId + '|' + c.assignee.assignmentId : undefined) +
      `<p class="consequence">${again ? 'Gives the complaint to the officer you pick; the previous officer can no longer answer it.' : 'The officer must answer the devotee by the date the priority sets. If it is late, it shows on your list and then to the EO.'}</p>`, again ? 'Save and send to this officer' : 'Send to the officer')
    : `<p data-no-officer>No grievance officer of this temple can take complaints right now. Ask the Executive Officer${(people['executive-officer'] ?? [])[0] ? ` (${e(people['executive-officer']![0]!.name)}${people['executive-officer']![0]!.phone ? ', ' + e(phoneText(people['executive-officer']![0]!.phone)) : ''})` : ''} to give someone the grievance officer role.</p>`;
  const respondForm = d.can.respond ? form('/v1/grievances/cases/respond', 'grievance-respond', hidden('case', c.id) + hidden('version', String(c.version)) + hidden('requestKey', key('grs')) +
      textarea('text', `Your answer to the devotee (in ${lang(c.language)})`, 'required minlength="10" maxlength="2000" placeholder="Say what was found and what the temple is doing about it."') +
      '<p class="consequence">The devotee reads this on the temple page with the reference and code. It cannot be changed afterwards.</p>', 'Send the answer to the devotee') : '';
  const resolveForm = d.can.resolve ? form('/v1/grievances/cases/resolve', 'grievance-resolve', hidden('case', c.id) + hidden('version', String(c.version)) + hidden('requestKey', key('grz')) +
      select('outcome', 'How did it end?', G.outcomes) + textarea('summary', 'Short summary for the devotee', 'required minlength="10" maxlength="1000"') +
      '<p class="consequence">Closes the complaint. The devotee sees the outcome and this summary.</p>', 'Close the complaint') : '';
  const notAssignee = !d.can.respond && !d.can.resolve && c.assignee && c.assignee.personId !== d.personId && (c.status === 'assigned' || c.status === 'responded')
    ? `<p data-not-assignee>Only ${e(nameOf(people, c.assignee.personId))} can answer or close this complaint.</p>` : '';
  const stops = caseStops(c as unknown as Parameters<typeof caseStops>[0], d.can, d.personId, people);
  const answered = c.response || c.resolution ? `<div class="grv-answered" data-grievance-public="${e(c.status)}"><small>What the devotee sees</small><dl><dt>Answer</dt><dd>${c.response ? `${e(c.response.text)}<br><small>${e(dayTime(c.response.at))} · ${c.response.withinDeadline ? 'in time' : 'after the answer-by date'}</small>` : 'Not answered yet.'}</dd>` +
      `<dt>Outcome</dt><dd>${c.resolution ? `${e(outcomeLabel(c.resolution.outcome))}: ${e(c.resolution.summary)}<br><small>${e(dayTime(c.resolution.at))}</small>` : '—'}</dd></dl></div>` : d.textShown ? `<span hidden data-grievance-public="${e(c.status)}"></span>` : '';
  const path = casePathCard(c as unknown as Parameters<typeof casePathCard>[0], stops, people, {
    viewerIsDesk: d.can.assign,
    forms: { assign: d.can.assign && !c.assignee ? assignForm(false) : undefined, answer: respondForm || notAssignee || undefined, close: resolveForm || notAssignee || undefined },
    wait: d.can.assign ? 'If the devotee calls or comes back, give them the officer’s name and the answer-by date. <a href="' + newGrievanceUrl + '">Record another complaint</a>' : undefined,
    more: (d.can.assign && c.assignee ? section('Change the officer or priority', assignForm(true)) : '') + support +
      `<h3>Record facts</h3><dl class="grv-facts"><dt>Category</dt><dd>${e(categoryLabel(c.category))} · ${lang(c.language)} · ${e(channelLabel(c.channel))}</dd><dt>Priority</dt><dd>${priorityChip(c.priority)}</dd>` +
      `<dt>Received</dt><dd>${e(ist(c.receivedAt))}${c.receivedBy === 'public' ? '' : ' · recorded by ' + e(nameOf(people, c.receivedBy))}</dd><dt>Answer by</dt><dd>${e(ist(c.responseDueAt))} · ${due(c)}</dd>` +
      `<dt>With</dt><dd>${c.assignee ? `${e(nameOf(people, c.assignee.personId))} (${e(c.assignee.role)}), sent by ${e(nameOf(people, c.assignee.assignedBy))} (${e(c.assignee.assignedByRole)}) · ${e(ist(c.assignee.at))}` : 'Not yet sent to an officer'}</dd></dl>` +
      trail(d.events) + `<h3>History</h3>${historyList(c.history)}`,
  });
  const notes = d.textShown ? `<div class="grv-notes"><h3>Notes for staff <small>(never shown to the devotee)</small></h3><ol class="history" data-grievance-notes>${(c.notes ?? []).map(n => `<li>${e(dayTime(n.at))} · ${e(nameOf(people, n.by))}: ${e(n.text)}</li>`).join('')}</ol>` +
      (d.can.note ? form('/v1/grievances/cases/notes', 'grievance-note', hidden('case', c.id) + hidden('requestKey', key('gnt')) + textarea('text', 'Add a note for staff', 'required minlength="3" maxlength="1000"'), 'Add note', true) : '') + '</div>' : '';
  const facts = `<p class="grv-facts-line" data-grievance-detail="${e(c.number)}:${c.status}:${c.version}">${priorityChip(c.priority)} <strong>${e(statusWords[c.status] ?? c.status)}</strong> · <span>${e(dueWords(c))}</span></p>`;
  return drawer({ id: 'grievance-title', title: `Complaint ${short}`, subtitle: `${categoryLabel(c.category)} · ${lang(c.language)} · ${channelLabel(c.channel)}`, close: '/temple', back: casesUrl, backLabel: 'Complaints',
    body: issued + facts + text + answered + `<div id="grv-step">${path}</div>` + notes });
}
function contactDrawer(d: Detail) {
  const c = d.case;
  return drawer({ id: 'grievance-contact-title', title: 'Devotee contact', subtitle: c.number, close: '/temple', back: grievanceUrl(c.id), backLabel: 'The complaint',
    body: `<p data-grievance-contact-full>${e(c.contact?.kind === 'phone' ? 'Mobile' : 'E-mail')}: <strong>${e(c.contact?.display ?? '')}</strong></p><p class="note">Use it only to answer this complaint. This view is recorded in the case's audit trail.</p>` });
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
// The support overview feeds the decisions and jobs on Today; a refusal is "nothing to show", never an error page.
async function soft<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError) return null; throw error; }
}
const moduleNoteOf = (v: Overview) => v.module === 'active' ? '' : `<p class="note" data-grievance-module="${e(v.module)}">Devotee grievances are <strong>${e(v.module.replace('_', ' '))}</strong> for this temple: new complaints are not accepted until the Ministry activates the module. Existing cases can still be handled.</p>`;
const leadOf = (v: Overview) => v.can.route ? 'Write down devotees’ complaints and send each one to a grievance officer. Follow up the late ones.'
  : v.can.officer ? 'Answer the complaints given to you before the date shown, then close them.'
  : 'See every complaint, who is answering it and which are late. The complaint text stays with the help desk and the officer.';

function homePage(v: Overview, s: SupportOv | null, templeName: string, people: People, board: boolean) {
  const work = grievanceWork(v as never, s as never, people);
  const actions = (v.can.record ? `<a class="button" href="${newGrievanceUrl}" data-new-grievance>${e(L === 'kn' ? label(L, 'Record a complaint for a devotee') : 'Record a complaint')}</a>` : '') +
    ` <a class="button btn-secondary" href="${grievancesUrl}${L === 'kn' ? '' : '?lang=kn'}" data-staff-lang="${L === 'kn' ? 'en' : 'kn'}" lang="${L === 'kn' ? 'en' : 'kn'}">${L === 'kn' ? 'English' : 'ಕನ್ನಡ'}</a>` +
    ` <a class="button btn-secondary" href="${e(publicGrievanceUrl(v.temple.registryCode))}" data-public-page>Devotees’ complaint page</a>`;
  const body = todayPage(v as never, s as never, board ? work : { ...work, decisions: [], jobs: work.jobs.filter(j => j.kind === 'answer' || j.kind === 'close') }, people,
    { board, moduleNote: knNote(L) + moduleNoteOf(v), lead: leadOf(v), rules: aboutDetails(v) });
  return drawer({ id: 'page-title', title: L === 'kn' ? label(L, 'Devotee support and grievances') : board ? 'Devotee support today' : 'My work', subtitle: `${templeName} · ${ist(v.now)}`, close: '/temple', back: '/temple', backLabel: 'Overview', actions, body });
}
function decisionsPageOf(v: Overview, s: SupportOv | null, templeName: string, people: People) {
  const work = grievanceWork(v as never, s as never, people);
  return drawer({ id: 'page-title', title: 'Decisions', subtitle: `${templeName} · ${ist(v.now)}`, close: '/temple', back: grievancesUrl, backLabel: 'Today', body: decisionsPage(work, people, !!s && (s.can.decide || s.can.oversee || s.can.desk)) });
}
type SupportOv = Awaited<ReturnType<GrievanceSupport['overview']>>;

export async function grievanceTemplePage(h: { grievances: Grievances; support: GrievanceSupport }, session: string, name: string, [b, c]: (string | undefined)[], query: URLSearchParams,
  lookup: (institution: string) => Promise<People> = async () => ({}), reads = { support: true }): Promise<Routed> {
  const g = h.grievances;
  const lang: StaffLang = query.get('lang') === 'kn' ? 'kn' : 'en';
  // Rendering is synchronous: the label language is set just for each render, so concurrent requests never share it.
  const render = <T>(f: () => T) => { L = lang; try { return f(); } finally { L = 'en'; } };
  const v = await g.overview(session);
  const people = await lookup(v.temple.id).catch(() => ({}));
  // Whoever writes complaints down, decides or oversees sees Today; the officers see "My work" first.
  const board = v.can.route || v.can.oversee;
  // Lost property, missing people and lists are read by the help desk, the EO and the people who decide; an auditor is refused them, so they are not asked for.
  const support = () => h.support.overview(session);
  const fromSupport = () => reads.support ? soft(support) : Promise.resolve(null);
  if (!b) { const s = board ? await fromSupport() : null; return { main: render(() => homePage(v, s, name, people, board)) }; }
  if (b === 'work' && !c) { const s = board ? await fromSupport() : null; return { main: render(() => homePage(v, s, name, people, false)) }; }
  if (b === 'decisions' && !c) return { main: decisionsPageOf(v, board ? await fromSupport() : null, name, people) };
  if (b === 'cases' && !c) return { main: render(() => casesPage(v, name, people)) };
  if (b === 'new' && !c) return { main: render(() => newCaseDrawer(v)) };
  if (b === 'support' && !c) { const s = await optional(support); return s ? { main: supportHubPage(s, lang) } : null; }
  if (b === 'support' && c) { const r = await optional(() => h.support.record(session, c)); return r ? { main: supportRecordDrawer(r, people) } : null; }
  const lists: Record<string, (s: SupportOv, l: StaffLang) => Panel> = { missing: missingPage, found: foundPage, helpline: helplinePage, lists: listsPage };
  if (b && !c && lists[b]) { const s = await optional(support); return s ? { main: lists[b]!(s, lang) } : null; }
  if (b === 'cases' && c) {
    const contact = query.get('contact') === '1';
    const d = await optional(() => g.caseDetail(session, c, { contact, issued: query.get('issued') === '1' }));
    if (!d) return null;
    const facts = contact ? null : await optional(() => h.support.forCase(session, c)).catch(() => null);
    return { main: render(() => contact ? contactDrawer(d) : caseDrawer(d, facts ? caseSupportSection(facts) : '', people)) };
  }
  return null;
}

// ---------------- Ministry ----------------
// Plain module states for the Ministry (never "not_requested → active").
const moduleWords: Record<string, string> = { active: 'Open', not_requested: 'Not asked for', requested: 'Asked for', suspended: 'Paused', retired: 'Closed for good', configuring: 'Being set up' };
const moduleWord = (s: string) => moduleWords[s] ?? s.replace(/_/g, ' ');
const callLine = (p?: { name: string; phone?: string }, role = 'EO') => p ? `${e(p.name)} (${e(role)})${p.phone ? ` · <a href="tel:+91${e(p.phone.replace(/\D/g, '').slice(-10))}">Call ${e(phoneText(p.phone))}</a>` : ''}` : '';
// The Ministry's page: late complaints first, each with the temple and the person to call there; then one card per temple; the numbers
// and the module change forms stay, under "More details". Restricted fields only, exactly as before.
function ministryPage(v: MinistryView, people: Record<string, People> = {}) {
  const rows = v.rows.map(x => [e(x.temple.name), e(districtName(x.temple.jurisdiction)), `<span data-ministry-grievance-module="${e(x.temple.id)}:${e(x.module)}">${x.module === 'active' ? chip('Open', 'ok') : chip(moduleWord(x.module), 'neutral')}</span>`,
    String(x.counts.open), `<span data-ministry-grievance-overdue="${e(x.temple.id)}:${x.counts.overdue}">${x.counts.overdue ? chip(String(x.counts.overdue), 'danger') : '0'}</span>`, String(x.counts.escalated),
    `${x.counts.respondedInTime} of ${x.counts.responded}`, String(x.counts.resolved)]);
  const overdue = v.rows.flatMap(x => x.overdue.map(c => [`<a href="${e(ministryGrievanceUrl(c.id))}" data-ministry-grievance="${e(c.number)}">${e(c.number)}</a>`, e(x.temple.name),
    e(categoryLabel(c.category)), priorityChip(c.priority), e(ist(c.receivedAt)), `${e(ist(c.responseDueAt))}<br>${due(c)}`, e(c.assigneeRole ?? 'not assigned'), statusChip(c.status)]));
  const late = v.rows.flatMap(x => x.overdue.map(c => ({ x, c })));
  const lateCards = late.length ? `<div class="grv-group" data-grv-group="late:${late.length}"><h3 class="grv-h" id="grv-late">Late complaints <span class="grv-group-count">${late.length}</span></h3><p class="grv-hint">Past the answer deadline. Call the temple’s EO if one stays late.</p><div class="grv-cards">` +
    late.map(({ x, c }) => {
      const holder = c.assigneeRole ? (people[x.temple.id]?.[c.assigneeRole] ?? []) : [];
      const who = c.assigneeRole ? (holder.length === 1 ? `With ${holder[0].name}` : `With the ${roleLabel(c.assigneeRole).toLowerCase()}`) : 'Nobody has it yet';
      return `<a class="grv-card" href="${e(ministryGrievanceUrl(c.id))}" data-ministry-grievance="${e(c.number)}"><span class="grv-card-main"><b>${e(x.temple.name)} · ${e(categoryLabel(c.category))}</b>` +
        `<small>${e(c.number.split('/').slice(-2).join('/'))} · received ${e(dayTime(c.receivedAt))}</small></span><span class="grv-card-who">${e(who)}</span>` +
        `<span class="grv-card-due" data-tone="late">${e(dueWords(c as never))}</span><span class="grv-card-go" aria-hidden="true">›</span></a>`;
    }).join('') + '</div></div>' : `<p class="grv-empty" data-grv-empty>No late complaints in your scope. Every temple is answering on time.</p>`;
  const temples = v.rows.length ? `<div class="grv-group"><h3 class="grv-h">Temples</h3><div class="grv-temples">` + v.rows.map(x => {
    const eo = people[x.temple.id]?.['executive-officer']?.[0];
    return `<div class="grv-temple" data-grv-temple="${e(x.temple.id)}"><b>${e(x.temple.name)}</b><small>${x.module === 'active' ? '' : `Complaints module: ${e(moduleWord(x.module))} · `}${x.counts.open} open · ` +
      `<span${x.counts.overdue ? ' class="grv-bad"' : ''}>${x.counts.overdue} late</span>${x.counts.responded ? ` · ${x.counts.respondedInTime} of ${x.counts.responded} answered in time` : ''}</small>` +
      (eo ? `<span class="grv-temple-eo">${callLine(eo)}</span>` : '') + '</div>';
  }).join('') + '</div></div>' : '<p class="grv-empty">No temples in your scope.</p>';
  const modules = v.canPropose || v.canDecide ? section('Open, pause or close the complaints module', table({ caption: 'Complaints module per temple', head: ['Temple', 'Now', 'Change'], attrs: 'data-ministry-grievance-modules',
    rows: v.rows.map(x => {
      const ch = x.pendingChange;
      const next = x.module === 'active' ? [['suspended', 'Pause'], ['retired', 'Close for good']] : [['active', 'Open']];
      const asked = ch ? `${moduleWord(ch.from)} → ${moduleWord(ch.to)}` : '';
      const action = ch ? (v.canDecide && ch.proposedBy !== v.personId ? form('/v1/hospitality/module/decide', 'grievance-module-approve', hidden('change', ch.id) + hidden('decision', 'approve') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), `Approve: ${asked}`)
          : `<span data-module-pending>${e(asked)} asked for; a different Ministry approver decides</span>`)
        : v.canPropose && ministryCascade() ? form('/v1/hospitality/module/propose', 'grievance-module-propose', hidden('temple', x.temple.id) + hidden('module', 'grievances') + select('state', 'Change to', next as [string, string][]) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Propose') : '—';
      return [e(x.temple.name), e(moduleWord(x.module)), action];
    }), empty: 'No temples in your scope.' }), { id: 'module-enablement' }) : '';
  // The module changes that wait for this person: the proposer never decides their own change.
  const toDecide = v.canDecide ? v.rows.filter(x => x.pendingChange && x.pendingChange.proposedBy !== v.personId) : [];
  const decisions = toDecide.length ? card('Decisions for you', `<p class="pa-lead">A Ministry colleague proposed each change below, so the decision is yours. Each opens the form with its reason.</p>` +
    toDecide.map(x => job(`${x.temple.name}: ${moduleWord(x.pendingChange!.from)} to ${moduleWord(x.pendingChange!.to)}`, 'Open, pause or close the complaints module for this temple.', dark('Decide', '#module-enablement'), `data-wait="module" data-decide data-ministry-decision="${e(x.temple.id)}"`)).join(''), 'data-pa="first"') : '';
  const lead = late.length ? `${late.length} late complaint${late.length === 1 ? '' : 's'} across ${new Set(late.map(l => l.x.temple.id)).size} temple${new Set(late.map(l => l.x.temple.id)).size === 1 ? '' : 's'} in your scope.` : 'Devotee complaints at the temples in your scope.';
  return drawer({ id: 'page-title', title: 'Devotee complaints', subtitle: `${v.rows.length} temple${v.rows.length === 1 ? '' : 's'} in your scope · ${ist(v.now)}`, close: '/ministry',
    body: `<p class="grv-lead" data-grv-lead>${e(lead)}</p>${decisions ? `<div class="pa-page" data-am-page="grievance-ministry">${decisions}</div>` : ''}<div class="grv-ministry grv-work">` + lateCards + temples + '</div>' + modules +
      `<details class="path-more grv-all"><summary>All numbers (tables)</summary><div class="path-more-body">` +
      section('Temples', table({ caption: 'Complaints by temple', head: ['Temple', 'District', 'Module', 'Open', 'Late', 'Told the EO', 'Answered in time', 'Closed'], numeric: [3, 4, 5, 7], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-grievance-table' })) +
      section('Late complaints', table({ caption: 'Late complaints', head: ['Reference', 'Temple', 'Category', 'Priority', 'Received', 'Deadline', 'Who has it', 'Status'], rows: overdue, empty: 'No late complaints in your scope.', attrs: 'data-ministry-grievance-overdue-list' })) + '</div></details>' +
      `<details class="path-more grv-about"><summary>What you can see here</summary><div class="path-more-body"><p class="note">Complaint text, devotee names and contact details, internal notes and responses stay with each temple; you see references, categories, dates, roles and the audit history.</p>${pendingNote(v.pending)}</div></details>` });
}
function ministryCaseDrawer(m: MinistryCase, people: People = {}, rest = '') {
  const c = m.case;
  const eo = people['executive-officer']?.[0];
  const holder = c.assigneeRole ? (people[c.assigneeRole] ?? []) : [];
  const cards = [...(holder.length ? holder.slice(0, 2).map(p => personCard(p, c.assigneeRole!)) : []), ...(eo ? [personCard(eo, 'executive-officer')] : [])].join('');
  return drawer({ id: 'ministry-grievance-title', title: `${categoryLabel(c.category)} complaint`, subtitle: `${m.temple.name} · ${c.number}`, close: ministryGrievancesUrl, back: ministryGrievancesUrl, backLabel: 'Devotee complaints',
    body: `<p class="grv-lead" data-grv-lead>${e(dueWords(c as never))}. ${e(c.assigneeRole ? `It is with the ${roleLabel(c.assigneeRole).toLowerCase()}.` : 'Nobody at the temple has it yet.')}</p>` +
      (cards ? `<div class="path-who"><b>Who to call at the temple</b><div class="person-grid">${cards}</div></div>` : '') +
      `<p class="path-wait"><b>What you can do</b> Call the temple. You cannot answer or close the complaint here: the temple does.</p>` +
      `<details class="path-more"><summary>More details: dates, roles and the audit history</summary><div class="path-more-body">` +
      `<dl data-ministry-grievance-detail="${e(c.number)}:${c.status}:${c.overdue ? 'overdue' : 'late'}"><dt>Reference</dt><dd>${e(c.number)}</dd><dt>Category</dt><dd>${e(categoryLabel(c.category))}</dd><dt>Priority</dt><dd>${priorityChip(c.priority)}</dd>` +
      `<dt>Received</dt><dd>${e(ist(c.receivedAt))} · ${e(channelLabel(c.channel))} · ${lang(c.language)}</dd><dt>Answer deadline</dt><dd>${e(ist(c.responseDueAt))} · ${due(c)}</dd>` +
      `<dt>With</dt><dd>${c.assigneeRole ? `${e(roleLabel(c.assigneeRole))} (sent by the ${e(roleLabel(c.assignedByRole ?? '').toLowerCase())})` : 'Nobody yet'}</dd><dt>Status</dt><dd>${statusChip(c.status)}</dd></dl>` +
      '<p class="note">Restricted view: no complaint text, devotee details, notes or responses.</p>' +
      section('Audit history', table({ caption: 'Audit history', head: ['#', 'When', 'Action', 'Role', 'Outcome'], numeric: [0], attrs: 'data-ministry-grievance-history',
        rows: m.history.map(h => [String(h.seq), e(ist(h.at)), e(h.action), e(h.role ?? ''), h.outcome === 'allowed' ? chip('allowed', 'ok') : chip('refused: ' + (h.reason ?? ''), 'danger')]), empty: 'No events.' })) + '</div></details>' +
      (rest ? '<div class="grv-rest">' + rest + '</div>' : '') });
}
export async function grievanceMinistryPage(g: Grievances, session: string, [b, c]: (string | undefined)[], onlyTemple?: string,
  lookup: (temple: string) => Promise<People> = async () => ({})): Promise<Routed> {
  const all = await g.ministryView(session);
  const v = onlyTemple ? { ...all, rows: all.rows.filter(r=>r.temple.id===onlyTemple) } : all;
  if (onlyTemple && !v.rows.length) return null;
  const people: Record<string, People> = Object.fromEntries(await Promise.all(v.rows.map(async x => [x.temple.id, await lookup(x.temple.id).catch(() => ({}))] as const)));
  const main = ministryPage(v, people);
  if (!b) return { main };
  if (b === 'cases' && c) { const m = await g.ministryCase(session, c); return { main: ministryCaseDrawer(m, people[m.temple.id] ?? await lookup(m.temple.id).catch(() => ({})), main.options.body) }; }
  return null;
}
