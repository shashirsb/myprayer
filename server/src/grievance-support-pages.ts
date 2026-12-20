// Module 10 support screens (pre-GCP batch 5: M10-01 … M10-04): the help-desk support drawer (lost property, lost persons, helpline
// callbacks, exports, source blocks, feedback), one drawer per support record with the actions its reader may take, the support section of
// the case drawer (attachments, appeals, assisted recovery, blocking the public source) and the Kannada staff labels (GR-18, engineering
// draft awaiting language review). Every read and action is authorized by src/grievance-support.ts; these functions only decide what to show.
import { drawer, escapeHtml } from './drawer.ts';
import { categoryLabel } from './grievance-policy.ts';
import type { GrievanceSupport } from './grievance-support.ts';
import { callbackOutcomes, identityKinds, itemCategories, personKinds } from './grievance-support.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import { personCard, phoneText, roleEmptyCard } from './eticket-path.ts';
import type { People } from './eticket-path.ts';
import { personOf } from './grievance-path.ts';
import { card, btn } from './amenities-board.ts';

const e = escapeHtml;
export const supportUrl = '/temple/grievances/support';
export const supportRecordUrl = (id: string) => supportUrl + '/' + encodeURIComponent(id);
type Overview = Awaited<ReturnType<GrievanceSupport['overview']>>;
type RecordView = Awaited<ReturnType<GrievanceSupport['record']>>;
type CaseFacts = Awaited<ReturnType<GrievanceSupport['forCase']>>;
type Rec = { id: string; number?: string; status: string; at: string; by: string; restricted?: boolean; data: Record<string, any> };

// ---- Kannada staff labels (GR-18): statuses, priorities, actions and headings. Draft wording, flagged on the page. ----
export type StaffLang = 'en' | 'kn';
const kn: Record<string, string> = {
  'New, not triaged': 'ಹೊಸದು, ವಿಂಗಡಿಸಿಲ್ಲ', Assigned: 'ನಿಯೋಜಿಸಲಾಗಿದೆ', Responded: 'ಉತ್ತರಿಸಲಾಗಿದೆ', Resolved: 'ಪರಿಹರಿಸಲಾಗಿದೆ', Urgent: 'ತುರ್ತು', High: 'ಹೆಚ್ಚು', Normal: 'ಸಾಮಾನ್ಯ',
  'Open cases': 'ತೆರೆದ ದೂರುಗಳು', 'Overdue cases': 'ಗಡುವು ಮೀರಿದ ದೂರುಗಳು', 'Recently resolved': 'ಇತ್ತೀಚೆಗೆ ಪರಿಹರಿಸಿದವು', 'Devotee support and grievances': 'ಭಕ್ತರ ಸಹಾಯ ಮತ್ತು ದೂರುಗಳು',
  'Record a complaint for a devotee': 'ಭಕ್ತರ ಪರವಾಗಿ ದೂರು ದಾಖಲಿಸಿ', Assign: 'ನಿಯೋಜಿಸಿ', 'Send response': 'ಉತ್ತರ ಕಳುಹಿಸಿ', 'Resolve case': 'ದೂರು ಮುಕ್ತಾಯಗೊಳಿಸಿ', 'Add note': 'ಟಿಪ್ಪಣಿ ಸೇರಿಸಿ',
  Reference: 'ಉಲ್ಲೇಖ', Received: 'ಸ್ವೀಕರಿಸಿದ್ದು', Category: 'ವಿಷಯ', Priority: 'ಆದ್ಯತೆ', 'Response deadline': 'ಉತ್ತರದ ಗಡುವು', 'Assigned to': 'ನಿಯೋಜಿತರು', Status: 'ಸ್ಥಿತಿ',
  'Lost property, persons and helpline': 'ಕಳೆದುಹೋದ ವಸ್ತು, ವ್ಯಕ್ತಿಗಳು ಮತ್ತು ಸಹಾಯವಾಣಿ', 'Found items': 'ಸಿಕ್ಕ ವಸ್ತುಗಳು', 'Lost-item reports': 'ಕಳೆದುಹೋದ ವಸ್ತುಗಳ ದೂರುಗಳು',
  'Missing persons': 'ಕಾಣೆಯಾದ ವ್ಯಕ್ತಿಗಳು', 'Helpline callbacks': 'ಸಹಾಯವಾಣಿ ಮರುಕರೆಗಳು', Exports: 'ರಫ್ತುಗಳು', 'Blocked sources': 'ತಡೆಹಿಡಿದ ಮೂಲಗಳು', Feedback: 'ಪ್ರತಿಕ್ರಿಯೆ',
  stored: 'ಸಂಗ್ರಹದಲ್ಲಿದೆ', release_pending: 'ಎರಡನೇ ವ್ಯಕ್ತಿಗಾಗಿ ಕಾಯುತ್ತಿದೆ', handed_over: 'ಹಸ್ತಾಂತರಿಸಲಾಗಿದೆ', disposed: 'ವಿಲೇವಾರಿ', open: 'ತೆರೆದಿದೆ', matched: 'ಹೊಂದಿಕೆಯಾಗಿದೆ',
  found: 'ಪತ್ತೆಯಾಗಿದೆ', reunited: 'ಮರಳಿ ಸೇರಿಸಲಾಗಿದೆ', closed: 'ಮುಕ್ತಾಯ', requested: 'ವಿನಂತಿಸಲಾಗಿದೆ', approved: 'ಅನುಮೋದಿಸಲಾಗಿದೆ', rejected: 'ತಿರಸ್ಕರಿಸಲಾಗಿದೆ', proposed: 'ಪ್ರಸ್ತಾಪಿಸಲಾಗಿದೆ',
  active: 'ಜಾರಿಯಲ್ಲಿದೆ', lifted: 'ತೆಗೆದುಹಾಕಲಾಗಿದೆ', lodged: 'ಸಲ್ಲಿಸಲಾಗಿದೆ',
};
export const label = (lang: StaffLang, text: string) => lang === 'kn' && kn[text] ? `${kn[text]}` : text;
export const bilingual = (lang: StaffLang, text: string) => lang === 'kn' && kn[text] ? `${kn[text]} <small lang="en">(${e(text)})</small>` : e(text);
export const knNote = (lang: StaffLang) => lang === 'kn' ? '<p class="note" data-staff-kannada>ಕನ್ನಡ ಪದಗಳು ಎಂಜಿನಿಯರಿಂಗ್ ಕರಡು; ಇಲಾಖೆಯ ಭಾಷಾ ಪರಿಶೀಲನೆ ಬಾಕಿ ಇದೆ (GR-18).</p>' : '';

const tone = (s: string) => /^(handed_over|reunited|approved|active|closed|given)$/.test(s) ? 'ok' as const : /^(rejected|disposed)$/.test(s) ? 'neutral' as const
  : /^(release_pending|open|requested|proposed|lodged)$/.test(s) ? 'warn' as const : 'neutral' as const;
const status = (lang: StaffLang, s: string) => chip(label(lang, s).replace(/_/g, ' '), tone(s));
const link = (r: Rec, attr: string) => `<a href="${e(supportRecordUrl(r.id))}" ${attr}="${e(r.number ?? r.id)}">${e(r.number ?? r.id.slice(0, 8))}</a>`;
const itemLabel = (k: string) => itemCategories.find(([x]) => x === k)?.[1] ?? k;
const personLabel = (k: string) => personKinds.find(([x]) => x === k)?.[1] ?? k;
const textarea = (name: string, text: string, attrs = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs} rows="3"></textarea></label>`;
const check = (name: string, text: string) => `<label><input type="checkbox" name="${e(name)}" value="yes"> ${e(text)}</label>`;

function supportParts(v: Overview, lang: StaffLang = 'en') {
  const found = table({ caption: 'Found items', head: ['Item', 'Category', 'Found', 'Status'], attrs: 'data-found-items',
    rows: (v.found as Rec[]).map(r => [link(r, 'data-found-item'), e(itemLabel(r.data.category)) + (r.data.valuable ? ' ' + chip('Valuable', 'warn') : ''), `${e(r.data.foundOn ?? '')}${r.data.foundAt ? '<br><small>' + e(r.data.foundAt) + '</small>' : ''}`,
      `<span data-found-status="${e(r.number ?? '')}:${e(r.status)}">${status(lang, r.status)}</span>`]), empty: 'No found items recorded.' });
  const lost = v.can.desk ? table({ caption: 'Lost-item reports', head: ['Report', 'Category', 'Lost', 'Status'], attrs: 'data-lost-reports',
    rows: (v.lost as Rec[]).map(r => [link(r, 'data-lost-report'), e(itemLabel(r.data.category)), `${e(r.data.lostOn)}<br><small>${e(r.data.lostAt)}</small>`, status(lang, r.status)]), empty: 'No lost-item reports.' }) : '';
  const missing = table({ caption: 'Missing persons', head: ['Report', 'Kind', 'Open for', 'Status'], attrs: 'data-missing',
    rows: (v.missing as (Rec & { escalated: boolean; minutesOpen: number })[]).map(r => [link(r, 'data-missing-report') + (r.restricted ? ' ' + chip('Restricted details', 'neutral') : ''), e(personLabel(r.data.kind)),
      r.status === 'open' ? `${r.minutesOpen} min${r.escalated ? ' ' + chip('Escalated to the control room', 'danger') : ''}` : '—', `<span data-missing-status="${e(r.number ?? '')}:${e(r.status)}${r.escalated ? ':escalated' : ''}">${status(lang, r.status)}</span>`]),
    empty: 'No missing-person reports.' });
  const callbacks = v.can.desk ? table({ caption: 'Helpline callbacks (simulated IVR)', head: ['Callback', 'Caller', 'Requested', 'Status'], attrs: 'data-callbacks',
    rows: (v.callbacks as Rec[]).map(r => [link(r, 'data-callback'), e(r.data.caller), e(ist(r.at)), status(lang, r.status)]), empty: 'No callback requests.' }) : '';
  const exports = table({ caption: 'Exports (case metadata only)', head: ['Export', 'Period', 'Requested by', 'Status'], attrs: 'data-exports',
    rows: (v.exports as Rec[]).map(r => [link(r, 'data-export'), `${e(r.data.from)} to ${e(r.data.to)}`, e(r.by), `<span data-export-status="${e(r.number ?? '')}:${e(r.status)}">${status(lang, r.status)}</span>`]), empty: 'No exports.' });
  const blocks = table({ caption: 'Blocked public sources', head: ['Block', 'Case', 'Source', 'Status'], attrs: 'data-blocks',
    rows: (v.blocks as Rec[]).map(r => [link(r, 'data-block'), e(r.data.caseNumber), `<code>${e(r.data.sourceDigest)}</code>`, status(lang, r.status)]), empty: 'No source blocked.' });
  const f = v.feedback;
  const feedback = `<p data-feedback-summary="${f.count}|${f.average ?? ''}">${f.count} rating${f.count === 1 ? '' : 's'}${f.average !== null ? ', average ' + f.average + ' of 5' : ''} · ${f.byRating.map((n, i) => `${i + 1}★ ${n}`).join(' · ')}</p>` +
    (f.comments.length ? table({ caption: 'Comments (help desk only)', head: ['Case', 'Rating', 'Comment'], rows: f.comments.map(c => [e(c.caseNumber), String(c.rating), e(c.comment)]), attrs: 'data-feedback-comments', empty: '' }) : '');
  // Each record form on its own, same endpoint and fields as before; offered one at a time as "What happened?" choices.
  const foundForm = form('/v1/grievances/support/found-items', 'found-record', hidden('requestKey', key('fnd')) +
      textarea('description', 'What is the item?', 'required minlength="5" maxlength="300" placeholder="For example: black leather purse with a temple receipt inside"') + select('category', 'Kind of item', itemCategories.map(([k, en, knl]) => [k, `${en} · ${knl}`] as [string, string])) +
      input('foundAt', 'Where it was found', 'required minlength="3" maxlength="120"') + input('foundOn', 'Found on', 'type="date"') + input('storage', 'Where you are keeping it', 'required minlength="3" maxlength="120"') +
      input('estimatedRupees', `Rough value in rupees (${v.settings.valuableThresholdRupees} or more counts as valuable)`, 'inputmode="numeric" pattern="\\d{1,7}"') + input('finderName', 'Who found it (optional)', 'maxlength="80"') +
      '<p class="consequence">A valuable item needs a second help-desk person to hand it over later.</p>', 'Save the found item');
  const lostForm = form('/v1/grievances/support/lost-reports', 'lost-record', hidden('requestKey', key('lst')) +
      textarea('description', 'What did they lose?', 'required minlength="5" maxlength="300"') + select('category', 'Kind of item', itemCategories.map(([k, en]) => [k, en] as [string, string])) +
      input('lostAt', 'Where they lost it', 'required minlength="3" maxlength="120"') + input('lostOn', 'Lost on', 'required type="date"') + input('reporterName', 'Devotee name', 'required minlength="2" maxlength="80"') +
      input('reporterPhone', 'Mobile (optional)', 'inputmode="numeric" pattern="[6-9]\\d{9}"') + check('consent', 'The devotee agrees that the name and number are used only for this report.'), 'Save the lost-item report');
  const missingForm = form('/v1/grievances/support/missing', 'missing-record', hidden('requestKey', key('msp')) +
      select('kind', 'Who is missing', personKinds.map(([k, l]) => [k, l] as [string, string])) + input('name', 'Their name', 'required maxlength="80"') + input('ageYears', 'Age in years (optional)', 'inputmode="numeric" pattern="\\d{1,3}"') +
      textarea('description', 'Clothes and how they look', 'required minlength="5" maxlength="400" placeholder="For example: girl, about 7, yellow frock, two plaits"') + input('lastSeenAt', 'Where they were last seen', 'required minlength="3" maxlength="120"') +
      input('reporterName', 'Who is reporting', 'required minlength="2" maxlength="80"') + input('reporterPhone', 'Reporter’s mobile', 'required inputmode="numeric" pattern="[6-9]\\d{9}"') +
      check('consent', 'The reporter agrees that these details are used only to find the person.') +
      `<p class="consequence">Details of children, elderly and disabled people are seen by the help desk only. If not found in ${v.settings.missingEscalateMinutes} minutes, it goes to the control room.</p>`, 'Report the missing person now');
  const exportForm = form('/v1/grievances/support/exports', 'export-request', hidden('requestKey', key('exp')) + input('from', 'From', 'required type="date"') + input('to', 'To', 'required type="date"') +
      `<p class="consequence">${v.settings.exportApproval ? 'The EO or the auditor approves it before it can be downloaded.' : 'No approval needed.'} Complaint text and contacts are ${v.settings.exportIncludesText ? 'included' : 'never included'}.</p>`, 'Ask for the list', true);
  // Open work, plain words, one card per record: what needs the help desk (or a second person) now.
  const words: Record<string, string> = { stored: 'Kept safely', release_pending: 'Needs a second person to hand over', open: 'Still open', matched: 'Matched to a found item', found: 'Found: waiting for family',
    reunited: 'Back with family', requested: 'Waiting', approved: 'Approved', proposed: 'Needs a second person', active: 'In force', handed_over: 'Handed over', disposed: 'Disposed', closed: 'Closed', rejected: 'Rejected', lifted: 'Lifted' };
  type Card = { r: Rec; title: string; tone: 'late' | 'new' | 'ok'; note: string };
  const cardsOf: Card[] = [
    ...(v.missing as (Rec & { escalated: boolean; minutesOpen: number })[]).filter(r => r.status === 'open' || r.status === 'found').map(r => ({ r, title: 'Missing: ' + personLabel(r.data.kind) + (r.data.name ? ' · ' + r.data.name : ''),
      tone: r.escalated ? 'late' as const : 'new' as const, note: r.status === 'open' ? `${words.open} for ${r.minutesOpen} min${r.escalated ? ' · sent to the control room' : ''}` : words.found })),
    ...(v.found as Rec[]).filter(r => r.status === 'release_pending').map(r => ({ r, title: 'Found item: ' + itemLabel(r.data.category), tone: 'new' as const, note: words.release_pending })),
    ...(v.found as Rec[]).filter(r => r.status === 'stored').map(r => ({ r, title: 'Found item: ' + itemLabel(r.data.category), tone: 'ok' as const, note: `Kept at ${r.data.storage ?? 'the help desk'}${r.data.valuable ? ' · valuable' : ''}` })),
    ...(v.callbacks as Rec[]).filter(r => r.status === 'requested').map(r => ({ r, title: 'Call back: ' + (r.data.caller ?? 'a devotee'), tone: 'new' as const, note: 'Asked for a call ' + ist(r.at) })),
    ...(v.exports as Rec[]).filter(r => r.status === 'requested').map(r => ({ r, title: `Complaint list ${r.data.from} to ${r.data.to}`, tone: 'new' as const, note: 'Waiting for the EO or auditor to approve' })),
    ...(v.blocks as Rec[]).filter(r => r.status === 'proposed').map(r => ({ r, title: 'Block a public source · ' + (r.data.caseNumber ?? ''), tone: 'new' as const, note: words.proposed })),
    ...(v.lost as Rec[]).filter(r => r.status === 'open').map(r => ({ r, title: 'Lost: ' + itemLabel(r.data.category), tone: 'ok' as const, note: `Lost ${r.data.lostOn ?? ''} at ${r.data.lostAt ?? ''}` })),
  ];
  const work = cardsOf.length ? `<h3 class="grv-h">Still open</h3><div class="grv-cards">${cardsOf.map(x => `<a class="grv-card" data-grv-card="${e(x.r.number ?? x.r.id)}:${e(x.r.status)}:${x.tone}" href="${e(supportRecordUrl(x.r.id))}">` +
      `<span class="grv-card-main"><b>${e(x.title)}</b><small>${e(x.r.number ?? '')} · ${e(ist(x.r.at))}</small></span><span class="grv-card-who">${e(words[x.r.status] ?? x.r.status)}</span>` +
      `<span class="grv-card-due" data-tone="${x.tone}">${e(x.note)}</span><span class="grv-card-go" aria-hidden="true">›</span></a>`).join('')}</div>`
    : '<p class="grv-empty" data-grv-empty>Nothing open: no missing person, no item waiting to be handed over, no call to return.</p>';
  return { found, lost, missing, callbacks, exports, blocks, feedback, foundForm, lostForm, missingForm, exportForm, work, cardsOf };
}
type Parts = ReturnType<typeof supportParts>;
const rulesNote = (v: Overview) => `<details class="path-more grv-about"><summary>About these rules</summary><div class="path-more-body"><p class="note" data-support-rules="${v.productionReady ? 'ready' : 'provisional'}">Rules GR-9 to GR-18 are provisional engineering values (${Object.values(v.sources).filter(s => s.state === 'demo-default').length} demo defaults); none is departmental policy.</p></div></details>`;
const page = (kind: string, body: string) => `<div class="pa-page" data-am-page="grievance-${kind}">${body}</div>`;
const shell = (id: string, title: string, v: Overview, body: string, back = hubUrl, backLabel = 'Lost items and missing people') => drawer({ id, title, subtitle: `${v.temple.name} · ${ist(v.now)}`, close: '/temple', back, backLabel, body });
const hubUrl = supportUrl;
const pageLinks = (v: Overview) => `<p class="pa-actions">${v.can.desk ? btn('Report a missing person', missingPath + '#new', true, 'data-start="missing"') + btn('A found item', foundPath + '#new-found') + btn('A lost item', foundPath + '#new-lost') + btn('Complaint lists', listsPath) : ''}${btn('Missing people', missingPath)}${btn('Found and lost items', foundPath)}${v.can.desk ? btn('Helpline calls', helplinePath) : ''}</p>`;
const missingPath = '/temple/grievances/missing', foundPath = '/temple/grievances/found', helplinePath = '/temple/grievances/helpline', listsPath = '/temple/grievances/lists';

// The hub: what is still open, and the short pages for each job.
export function supportHubPage(v: Overview, lang: StaffLang = 'en') {
  const x = supportParts(v, lang);
  const all = section(label(lang, 'Missing persons'), x.missing) + section(label(lang, 'Found items'), x.found) + (x.lost ? section(label(lang, 'Lost-item reports'), x.lost) : '') + (x.callbacks ? section(label(lang, 'Helpline callbacks'), x.callbacks) : '') +
    section(label(lang, 'Exports'), x.exports) + section(label(lang, 'Blocked sources'), x.blocks) + section(label(lang, 'Feedback'), x.feedback);
  return shell('support-title', lang === 'kn' ? label(lang, 'Lost property, persons and helpline') : 'Lost items and missing people', v, page('support',
    knNote(lang) + `<p class="grv-lead" data-grv-lead>${v.can.desk ? 'Help a devotee who has lost someone or something. Start with what happened.' : 'Missing persons, found items and lists asked for at the help desk.'}</p>` +
    card('Start something', pageLinks(v), 'data-pa="jobs"') + card('', x.work, 'data-pa="open"') +
    `<details class="path-more grv-all"><summary>All records (tables), helpline calls, feedback</summary><div class="path-more-body">${all}</div></details>` + rulesNote(v)), '/temple/grievances', 'Today');
}
// A missing person is the first job: the report form, then every open report.
export function missingPage(v: Overview, lang: StaffLang = 'en') {
  const x = supportParts(v, lang);
  return shell('missing-title', 'Missing people', v, page('missing', (v.can.desk ? card('Report a missing person', `<p class="pa-lead">Do this first, before anything else. Children, elderly and disabled people go to the control room if they are not found in ${v.settings.missingEscalateMinutes} minutes.</p>` + x.missingForm, 'data-pa="new" id="new"') : '') +
    card('Reports', x.missing, 'data-pa="list"')));
}
export function foundPage(v: Overview, lang: StaffLang = 'en') {
  const x = supportParts(v, lang);
  return shell('found-title', 'Found and lost items', v, page('found', (v.can.desk ? card('Someone handed in an item', `<p class="pa-lead">Write down what it is and where you are keeping it.</p>` + x.foundForm, 'data-pa="new-found" id="new-found"') +
    card('A devotee lost an item', `<p class="pa-lead">Take their details so a found item can be matched later.</p>` + x.lostForm, 'data-pa="new-lost" id="new-lost"') : '') +
    card('Found items', x.found, 'data-pa="found"') + (x.lost ? card('Lost-item reports', x.lost, 'data-pa="lost"') : '')));
}
export function helplinePage(v: Overview, lang: StaffLang = 'en') {
  const x = supportParts(v, lang);
  return shell('helpline-title', 'Helpline calls', v, page('helpline', card('Calls to return', `<p class="pa-lead">Devotees who pressed the helpline asked for a call back. Open a call, show the number (it is noted in the record), call, then write what happened.</p>` + (x.callbacks || '<p class="pa-none">Only the help desk sees helpline calls.</p>'), 'data-pa="calls"')));
}
export function listsPage(v: Overview, lang: StaffLang = 'en') {
  const x = supportParts(v, lang);
  return shell('lists-title', 'Complaint lists and ratings', v, page('lists', (v.can.desk ? card('Ask for a list of complaints', `<p class="pa-lead">A list for the office: dates, categories and status only.</p>` + x.exportForm, 'data-pa="new" id="new"') : '') +
    card('Lists asked for', x.exports, 'data-pa="exports"') + card('Blocked public sources', x.blocks, 'data-pa="blocks"') + card('How devotees rated the answers', x.feedback, 'data-pa="feedback"')));
}

// Field names to plain labels: "foundAt" → "Found at" (Kannada labels for staff stay on the main screens, GR-18 draft).
const factLabel = (k: string) => { const t = k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
// Audit trail of one support record (allowed and refused), same markup as the case drawer.
const recordTrail = (events: RecordView['events']) => !events ? '' : section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-grievance-events',
  rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actorType === 'anonymous' ? 'devotee (public page)' : x.actor)}${x.role ? ' · ' + e(x.role) : ''} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
    x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
// Plain title of one support record, for the drawer heading and the "Still open" cards.
const recordTitle = (r: Rec & { type: string }) => r.type === 'missing' ? `Missing: ${personLabel(r.data.kind)}${r.data.name ? ' · ' + r.data.name : ''}`
  : r.type === 'found-item' ? `Found item: ${itemLabel(r.data.category)}` : r.type === 'lost-report' ? `Lost item: ${itemLabel(r.data.category)}`
  : r.type === 'callback' ? 'Call back a devotee' : r.type === 'export' ? `Complaint list ${r.data.from ?? ''} to ${r.data.to ?? ''}` : r.type === 'block' ? 'Block a public source' : r.type.replace(/-/g, ' ');
const recordWords: Record<string, string> = { stored: 'Kept safely, waiting for the owner', release_pending: 'Checked, a second person hands it over', handed_over: 'Handed over', disposed: 'Disposed as unclaimed',
  open: 'Still open', matched: 'Matched to a found item', found: 'Found, waiting for family', reunited: 'Back with family', closed: 'Closed', requested: 'Waiting for a decision',
  approved: 'Approved', rejected: 'Rejected', proposed: 'Waiting for a second person', active: 'In force', lifted: 'Lifted', lodged: 'Lodged', given: 'Given' };
// Second-person cards: help-desk people other than the one who did the first step (and other than you); when there is nobody else, the EO to call.
function secondPerson(people: People, notLogins: (string | undefined)[], heading: string) {
  const others = (people['helpdesk-operator'] ?? []).filter(p => !p.you && !notLogins.includes(p.login));
  if (others.length) return `<div class="path-who"><b>${e(heading)}</b><div class="person-grid">${others.slice(0, 3).map(p => personCard(p, 'helpdesk-operator')).join('')}</div></div>`;
  const eo = people['executive-officer'] ?? [];
  return `<div class="path-who" data-no-second-person><b>Nobody else is on the help desk</b><p>A second help-desk person must do this step. Ask the EO to give the help-desk role to one more person.</p>` +
    `<div class="person-grid">${eo.length ? eo.slice(0, 1).map(p => personCard(p, 'executive-officer')).join('') : roleEmptyCard('executive-officer')}</div></div>`;
}
const roleCards = (people: People, roles: string[], heading: string) => {
  const cards = roles.flatMap(role => (people[role] ?? []).filter(p => !p.you).slice(0, 2).map(p => personCard(p, role)));
  return cards.length ? `<div class="path-who"><b>${e(heading)}</b><div class="person-grid">${cards.join('')}</div></div>` : '';
};
const quiet = (title: string, body: string) => `<details class="path-more grv-later"><summary>${e(title)}</summary><div class="path-more-body">${body}</div></details>`;
export function supportRecordDrawer(v: RecordView, people: People = {}) {
  const r = v.record as Rec & { type: string }, d = r.data, c = v.can, id = r.id;
  // One job on top ("now"), anything secondary (dispose, close, lift) below it, facts and trails under More details. Same forms and fields as before.
  let job = '', jobTitle = '', lead = '', wait = '';
  const later: string[] = [];
  const reason = () => input('reason', 'Reason', 'required minlength="5" maxlength="250"');
  const named = (login?: string) => login ? (personOf(people, login)?.name ?? login) : '';
  if (r.type === 'found-item' && c.desk && r.status === 'stored') {
    jobTitle = 'Hand it over to the owner';
    lead = 'When someone comes for this item, ask them to describe it first, then check their identity.';
    job = form('/v1/grievances/support/found-items/claim', 'found-claim', hidden('item', id) + input('claimantName', 'Owner’s name', 'required minlength="2" maxlength="80"') +
      input('claimantPhone', 'Owner’s mobile (optional)', 'inputmode="numeric" pattern="[6-9]\\d{9}"') + check('descriptionMatched', 'They described the item correctly') +
      select('identityKind', 'Proof you saw (the document number is never recorded)', identityKinds) + check('identityChecked', 'I checked their identity') +
      `<p class="consequence">${d.valuable ? 'This is a valuable item: after your check, a second help-desk person hands it over.' : 'Hands the item over now.'}</p>`, d.valuable ? 'Save the check' : 'Hand it over');
    later.push(quiet('Nobody came for it', form('/v1/grievances/support/found-items/dispose', 'found-dispose', hidden('item', id) + reason() + `<p class="consequence">Allowed from ${e(d.unclaimedAfter)} (GR-9).</p>`, 'Dispose as unclaimed', true)));
  }
  if (r.type === 'found-item' && r.status === 'release_pending') {
    jobTitle = 'Hand the valuable to its owner';
    if (c.release) { lead = `${named(d.claim?.by)} checked the owner. You are the second person: look at the owner once more and hand it over.`;
      job = form('/v1/grievances/support/found-items/release', 'found-release', hidden('item', id) + `<p class="consequence">Checked by ${e(named(d.claim?.by))}. You are the second person.</p>`, 'Hand it over to the owner'); }
    else { lead = 'For safety, the person who checked the owner does not hand over a valuable. Call a second help-desk person.';
      job = '<p data-release-blocked>A second help-desk person must release this valuable.</p>' + secondPerson(people, [d.claim?.by], 'Ask one of them to hand it over');
      wait = 'Keep the item locked away and ask the owner to wait at the help desk.'; }
  }
  if (r.type === 'lost-report' && c.desk && r.status === 'open') {
    jobTitle = 'Match it to a found item';
    lead = 'Look in the found items for something like this. When you find it, enter that item’s number here.';
    job = form('/v1/grievances/support/lost-reports/match', 'lost-match', hidden('report', id) + input('item', 'Found item number (from the found items list)', 'required maxlength="40" spellcheck="false"'), 'Match', true);
  }
  if (r.type === 'missing' && c.desk && r.status === 'open') {
    jobTitle = 'Mark the person found';
    lead = 'Keep looking and tell the volunteers. As soon as the person is found, write where.';
    job = form('/v1/grievances/support/missing/found', 'missing-found', hidden('record', id) + input('foundAt', 'Where they were found', 'required minlength="3" maxlength="120"'), 'Mark found');
  }
  if (r.type === 'missing' && r.status === 'found') {
    jobTitle = 'Hand them back to family';
    if (c.reunite) { lead = 'Check who the guardian or relative is before you hand the person over.';
      job = form('/v1/grievances/support/missing/reunite', 'missing-reunite', hidden('record', id) +
        input('guardianName', 'Guardian or relative', 'required minlength="2" maxlength="80"') + input('relation', 'Relation', 'required minlength="2" maxlength="40"') +
        select('identityKind', 'Proof you saw (number never recorded)', identityKinds) + check('identityChecked', 'I checked the guardian’s identity'), 'Hand them back'); }
    else { lead = 'For safety, the person who found them does not hand them over. Call a second help-desk person.';
      job = '<p data-reunite-blocked>A second help-desk person hands over a child or vulnerable person.</p>' + secondPerson(people, [d.found?.by], 'Ask one of them to do the handover');
      wait = 'Stay with the person at the help desk until the handover.'; }
  }
  if (r.type === 'missing' && c.desk && (r.status === 'open' || r.status === 'found')) later.push(quiet('Close without a handover', form('/v1/grievances/support/missing/close', 'missing-close', hidden('record', id) + reason(), 'Close report', true)));
  if (r.type === 'callback' && c.desk && r.status === 'requested') {
    jobTitle = 'Call the devotee back';
    lead = 'Open the number, call, then write what happened. Opening the number is noted in the record.';
    job = `<p><a class="button" data-callback-number href="/v1/grievances/support/callback-number?id=${e(id)}">Show the number (recorded in the audit trail)</a></p>` +
      form('/v1/grievances/support/callbacks/close', 'callback-close', hidden('callback', id) + select('outcome', 'What happened on the call', callbackOutcomes) + input('case', 'Complaint number, if you recorded one', 'maxlength="40" spellcheck="false"'), 'Close the call');
  }
  if (r.type === 'export' && r.status === 'requested') {
    jobTitle = 'Approve the complaint list';
    if (c.decideExport) { lead = `${named(r.by)} asked for this list. It has dates, categories and status only.`;
      job = form('/v1/grievances/support/exports/decide', 'export-approve', hidden('export', id) + hidden('decision', 'approve') + reason(), 'Approve export') +
        form('/v1/grievances/support/exports/decide', 'export-reject', hidden('export', id) + hidden('decision', 'reject') + reason(), 'Reject', true); }
    else { lead = 'The EO or the auditor approves this list before anyone can download it.';
      job = '<p data-export-blocked>A different person with oversight (executive officer or auditor) approves exports.</p>' + roleCards(people, ['executive-officer', 'auditor'], 'Who approves it');
      wait = 'Nothing to do: this page shows the download button once it is approved.'; }
  }
  if (r.type === 'export' && r.status === 'approved') { jobTitle = 'Download the list'; lead = 'Approved. The file has no complaint text or contacts.';
    job = `<p><a class="button" data-export-download href="/v1/grievances/support/export?id=${e(id)}" download>Download CSV</a></p>`; }
  if (r.type === 'block' && r.status === 'proposed') {
    jobTitle = 'Decide on the block';
    if (c.decideBlock) { lead = `${named(r.by)} asked to block this public source. Approve only if it is abuse.`;
      job = form('/v1/grievances/support/blocks/decide', 'block-approve', hidden('block', id) + hidden('decision', 'approve') + reason(), 'Approve block') +
        form('/v1/grievances/support/blocks/decide', 'block-reject', hidden('block', id) + hidden('decision', 'reject') + reason(), 'Reject', true); }
    else { lead = 'A second help-desk person approves a block.'; job = '<p data-block-blocked>A second help-desk person approves a block.</p>' + secondPerson(people, [r.by], 'Ask one of them to decide'); }
  }
  if (r.type === 'block' && r.status === 'active' && c.desk) later.push(quiet('Lift the block', form('/v1/grievances/support/blocks/decide', 'block-lift', hidden('block', id) + hidden('decision', 'lift') + reason(), 'Lift block', true)));
  if (!job) lead = r.restricted && !c.desk ? 'Details are restricted to the help desk.' : `${recordWords[r.status] ?? r.status}. Nothing more to do here.`;
  const facts = Object.entries(d).filter(([, x]) => x !== null && x !== undefined && typeof x !== 'object').map(([k, x]) => `<dt>${e(factLabel(k))}</dt><dd>${e(typeof x === 'boolean' ? (x ? 'Yes' : 'No') : String(x))}</dd>`).join('');
  const desk = people['helpdesk-operator']?.filter(p => !p.you) ?? [], eo = people['executive-officer'] ?? [];
  const help = [...desk.slice(0, 1).map(p => `Call ${e(p.name)} (help desk) on ${e(phoneText(p.phone))}`), ...eo.slice(0, 1).map(p => `Call ${e(p.name)} (EO) on ${e(phoneText(p.phone))}`)].filter(x => !x.endsWith(' on '));
  return drawer({ id: 'support-record-title', title: recordTitle(r), subtitle: `${r.number ?? ''} · ${recordWords[r.status] ?? r.status.replace(/_/g, ' ')}`, close: '/temple', back: supportUrl, backLabel: 'Lost items and missing people',
    body: `<p class="grv-lead" data-grv-lead>${e(lead)}</p>` +
      (r.restricted && !c.desk ? '<p class="note" data-restricted>Details are restricted to the help desk.</p>' : '') +
      (job ? `<div class="grv-job" id="approval-${e(id)}"><h3 class="grv-h">${e(jobTitle)}</h3><div class="path-act">${job}</div>${wait ? `<p class="path-wait"><b>While you wait</b> ${e(wait)}</p>` : ''}</div>` : '') +
      (help.length ? `<p class="path-help"><b>Need help?</b> ${help.join(' · ')}</p>` : '') + later.join('') +
      `<details class="path-more"><summary>More details: what was written, who did what</summary><div class="path-more-body">` +
      `<dl class="grv-facts" data-support-record="${e(r.number ?? r.id)}:${e(r.type)}:${e(r.status)}"><dt>Status</dt><dd>${status('en', r.status)}</dd><dt>Recorded</dt><dd>${e(named(r.by))} · ${e(ist(r.at))}</dd>${facts}</dl>` +
      recordTrail(v.events) + `<h3>History</h3>${historyList((r as unknown as { history: never[] }).history ?? [])}</div></details>` });
}

// Support section of the case drawer: attachments (list and download for those who may open them), appeals, feedback, recovery, block.
export function caseSupportSection(f: CaseFacts) {
  const id = f.case.id;
  const attachments = f.attachments.length ? table({ caption: 'Attachments', head: ['File', 'Type', 'Size', 'Added'], attrs: 'data-case-attachments',
    rows: f.attachments.map(a => [`<a data-attachment href="/v1/grievances/support/attachment?id=${e(a.id)}" download>${e(a.name)}</a>`, e(a.contentType), `${Math.ceil(a.sizeBytes / 1024)} KB`, `${e(a.by)} · ${e(ist(a.at))}`]), empty: '' })
    : `<p data-case-attachment-count="${f.attachmentCount}">${f.attachmentCount ? f.attachmentCount + ' attachment(s): only the help desk and the assigned officer can open them.' : 'No attachments.'}</p>`;
  const appeals = f.appeals.length ? table({ caption: 'Appeals', head: ['Appeal', 'Lodged', 'Reason'], attrs: 'data-case-appeals',
    rows: f.appeals.map(a => [e(a.number ?? ''), `${e(ist(a.at))} · ${e(a.channel)}`, e((a as { reason?: string }).reason ?? '—')]), empty: '' }) : '';
  const reopened = f.case.reopenedAt ? `<p class="note" data-case-reopened>Reopened on appeal ${e(ist(f.case.reopenedAt))}. ${f.case.excludedOfficers.length ? 'Not to be assigned to ' + e(f.case.excludedOfficers.join(', ')) + ' (GR-12).' : ''}</p>` : '';
  const forms = [
    f.can.appeal ? form('/v1/grievances/support/appeals', 'case-appeal', hidden('case', id) + hidden('requestKey', key('apl')) + textarea('reason', 'The devotee\'s reason for appealing', 'required minlength="10" maxlength="1000"') +
      '<p class="consequence">Reopens the case for a different officer with a fresh deadline (GR-12).</p>', 'Lodge appeal for the devotee', true) : '',
    f.can.recover ? form('/v1/grievances/support/recovery', 'case-recovery', hidden('case', id), 'Send a code to recover the access code', true) +
      form('/v1/grievances/support/recovery/verify', 'case-recovery-verify', hidden('case', id) + input('code', 'Code the devotee reads out', 'required inputmode="numeric" pattern="\\d{4,8}" autocomplete="one-time-code"') +
        '<p class="consequence">The access code then goes by SMS to the number on the case; it is never shown here (GR-17).</p>', 'Verify and resend access code', true) : '',
    f.can.block ? form('/v1/grievances/support/blocks', 'case-block', hidden('case', id) + hidden('requestKey', key('blk')) + input('reason', 'Why block this source', 'required minlength="10" maxlength="250"') +
      '<p class="consequence">Proposes blocking the public source of this complaint (a keyed hash, never an address); a second help-desk person approves (GR-15).</p>', 'Propose source block', true) : '',
  ].join('');
  const feedback = f.feedback.length ? `<p data-case-feedback>${f.feedback.map(x => `${x.rating}★${(x as { comment?: string }).comment ? ': ' + e((x as { comment?: string }).comment!) : ''}`).join(' · ')}</p>` : '';
  return section('Attachments, appeals and recovery', reopened + attachments + appeals + feedback + forms);
}
export { categoryLabel };
