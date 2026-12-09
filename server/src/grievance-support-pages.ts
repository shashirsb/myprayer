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
const link = (r: Rec, attr: string) => `<a data-opens-drawer href="${e(supportRecordUrl(r.id))}" ${attr}="${e(r.number ?? r.id)}">${e(r.number ?? r.id.slice(0, 8))}</a>`;
const itemLabel = (k: string) => itemCategories.find(([x]) => x === k)?.[1] ?? k;
const personLabel = (k: string) => personKinds.find(([x]) => x === k)?.[1] ?? k;
const textarea = (name: string, text: string, attrs = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs} rows="3"></textarea></label>`;
const check = (name: string, text: string) => `<label><input type="checkbox" name="${e(name)}" value="yes"> ${e(text)}</label>`;

export function supportDrawer(v: Overview, lang: StaffLang = 'en') {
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
  const forms = v.can.desk ? section('Record', `<h3>A found item</h3>` + form('/v1/grievances/support/found-items', 'found-record', hidden('requestKey', key('fnd')) +
      textarea('description', 'Description', 'required minlength="5" maxlength="300"') + select('category', 'Category', itemCategories.map(([k, en, knl]) => [k, `${en} · ${knl}`] as [string, string])) +
      input('foundAt', 'Where it was found', 'required minlength="3" maxlength="120"') + input('foundOn', 'Found on', 'type="date"') + input('storage', 'Kept at', 'required minlength="3" maxlength="120"') +
      input('estimatedRupees', `Estimated value in rupees (valuable from ${v.settings.valuableThresholdRupees}, GR-9)`, 'inputmode="numeric" pattern="\\d{1,7}"') + input('finderName', 'Finder (optional)', 'maxlength="80"'), 'Record found item') +
    `<h3>A lost-item report</h3>` + form('/v1/grievances/support/lost-reports', 'lost-record', hidden('requestKey', key('lst')) +
      textarea('description', 'Description', 'required minlength="5" maxlength="300"') + select('category', 'Category', itemCategories.map(([k, en]) => [k, en] as [string, string])) +
      input('lostAt', 'Where it was lost', 'required minlength="3" maxlength="120"') + input('lostOn', 'Lost on', 'required type="date"') + input('reporterName', 'Devotee name', 'required minlength="2" maxlength="80"') +
      input('reporterPhone', 'Mobile (optional)', 'inputmode="numeric" pattern="[6-9]\\d{9}"') + check('consent', 'The devotee agrees that the name and number are used only for this report.'), 'Record report', true) +
    `<h3>A missing person</h3>` + form('/v1/grievances/support/missing', 'missing-record', hidden('requestKey', key('msp')) +
      select('kind', 'Who is missing', personKinds.map(([k, l]) => [k, l] as [string, string])) + input('name', 'Name', 'required maxlength="80"') + input('ageYears', 'Age (years, optional)', 'inputmode="numeric" pattern="\\d{1,3}"') +
      textarea('description', 'Clothing and appearance', 'required minlength="5" maxlength="400"') + input('lastSeenAt', 'Last seen at', 'required minlength="3" maxlength="120"') +
      input('reporterName', 'Reported by', 'required minlength="2" maxlength="80"') + input('reporterPhone', 'Reporter mobile', 'required inputmode="numeric" pattern="[6-9]\\d{9}"') +
      check('consent', 'The reporter agrees that these details are used only to find the person.') +
      `<p class="consequence">Details of children, elderly and disabled people are shown to the help desk only. Unresolved reports escalate after ${v.settings.missingEscalateMinutes} minutes (GR-10, provisional).</p>`, 'Report missing person') +
    `<h3>An export of case metadata</h3>` + form('/v1/grievances/support/exports', 'export-request', hidden('requestKey', key('exp')) + input('from', 'From', 'required type="date"') + input('to', 'To', 'required type="date"') +
      `<p class="consequence">${v.settings.exportApproval ? 'A different person with oversight approves it before it can be downloaded (GR-14).' : 'No approval needed under GR-14.'} Complaint text and contacts are ${v.settings.exportIncludesText ? 'included' : 'never included'}.</p>`, 'Request export', true)) : '';
  return drawer({ id: 'support-title', title: label(lang, 'Lost property, persons and helpline'), subtitle: `${v.temple.name} · ${ist(v.now)}`, close: '/temple/grievances',
    body: knNote(lang) + `<p class="note" data-support-rules="${v.productionReady ? 'ready' : 'provisional'}">Rules GR-9 to GR-18 are provisional engineering values (${Object.values(v.sources).filter(s => s.state === 'demo-default').length} demo defaults); none is departmental policy.</p>` +
      section(label(lang, 'Missing persons'), missing) + section(label(lang, 'Found items'), found) + (lost ? section(label(lang, 'Lost-item reports'), lost) : '') + (callbacks ? section(label(lang, 'Helpline callbacks'), callbacks) : '') +
      section(label(lang, 'Exports'), exports) + section(label(lang, 'Blocked sources'), blocks) + section(label(lang, 'Feedback'), feedback) + forms });
}

// Field names to plain labels: "foundAt" → "Found at" (Kannada labels for staff stay on the main screens, GR-18 draft).
const factLabel = (k: string) => { const t = k.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
// Audit trail of one support record (allowed and refused), same markup as the case drawer.
const recordTrail = (events: RecordView['events']) => !events ? '' : section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-grievance-events',
  rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actorType === 'anonymous' ? 'devotee (public page)' : x.actor)}${x.role ? ' · ' + e(x.role) : ''} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
    x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
export function supportRecordDrawer(v: RecordView) {
  const r = v.record as Rec & { type: string }, d = r.data, c = v.can, id = r.id;
  const actions: string[] = [];
  const reason = () => input('reason', 'Reason', 'required minlength="5" maxlength="250"');
  if (r.type === 'found-item' && c.desk && r.status === 'stored') {
    actions.push(section('Hand over to a claimant', form('/v1/grievances/support/found-items/claim', 'found-claim', hidden('item', id) + input('claimantName', 'Claimant name', 'required minlength="2" maxlength="80"') +
      input('claimantPhone', 'Claimant mobile (optional)', 'inputmode="numeric" pattern="[6-9]\\d{9}"') + check('descriptionMatched', 'The claimant described the item correctly') +
      select('identityKind', 'Proof seen (the document number is never recorded)', identityKinds) + check('identityChecked', 'I checked the claimant\'s identity') +
      `<p class="consequence">${d.valuable ? 'A valuable: a second help-desk person must release it after your check.' : 'Hands the item over now.'}</p>`, 'Record claim')));
    actions.push(form('/v1/grievances/support/found-items/dispose', 'found-dispose', hidden('item', id) + reason() + `<p class="consequence">Allowed from ${e(d.unclaimedAfter)} (GR-9).</p>`, 'Dispose as unclaimed', true));
  }
  if (r.type === 'found-item' && r.status === 'release_pending') actions.push(c.release ? section('Release', form('/v1/grievances/support/found-items/release', 'found-release', hidden('item', id) +
    `<p class="consequence">Checked by ${e(d.claim?.by ?? '')}. You are the second person.</p>`, 'Release to the claimant')) : '<p data-release-blocked>A second help-desk person must release this valuable.</p>');
  if (r.type === 'lost-report' && c.desk && r.status === 'open') actions.push(section('Match to a found item', form('/v1/grievances/support/lost-reports/match', 'lost-match', hidden('report', id) +
    input('item', 'Found item record (from the found-items list)', 'required maxlength="40" spellcheck="false"'), 'Match', true)));
  if (r.type === 'missing' && c.desk && r.status === 'open') actions.push(section('Found', form('/v1/grievances/support/missing/found', 'missing-found', hidden('record', id) + input('foundAt', 'Found at', 'required minlength="3" maxlength="120"'), 'Mark found')));
  if (r.type === 'missing' && r.status === 'found') actions.push(c.reunite ? section('Reunite', form('/v1/grievances/support/missing/reunite', 'missing-reunite', hidden('record', id) +
    input('guardianName', 'Guardian or relative', 'required minlength="2" maxlength="80"') + input('relation', 'Relation', 'required minlength="2" maxlength="40"') +
    select('identityKind', 'Proof seen (number never recorded)', identityKinds) + check('identityChecked', 'I checked the guardian\'s identity'), 'Record reunion')) : '<p data-reunite-blocked>A second help-desk person hands over a child or vulnerable person.</p>');
  if (r.type === 'missing' && c.desk && (r.status === 'open' || r.status === 'found')) actions.push(form('/v1/grievances/support/missing/close', 'missing-close', hidden('record', id) + reason(), 'Close report', true));
  if (r.type === 'callback' && c.desk && r.status === 'requested') actions.push(section('Call back', `<p><a data-callback-number href="/v1/grievances/support/callback-number?id=${e(id)}">Show the number (recorded in the audit trail)</a></p>` +
    form('/v1/grievances/support/callbacks/close', 'callback-close', hidden('callback', id) + select('outcome', 'Outcome', callbackOutcomes) + input('case', 'Complaint recorded (case id, when one was)', 'maxlength="40" spellcheck="false"'), 'Close callback')));
  if (r.type === 'export' && r.status === 'requested') actions.push(c.decideExport ? section('Decision', form('/v1/grievances/support/exports/decide', 'export-approve', hidden('export', id) + hidden('decision', 'approve') + reason(), 'Approve export') +
    form('/v1/grievances/support/exports/decide', 'export-reject', hidden('export', id) + hidden('decision', 'reject') + reason(), 'Reject', true)) : '<p data-export-blocked>A different person with oversight (executive officer or auditor) approves exports.</p>');
  if (r.type === 'export' && r.status === 'approved') actions.push(`<p><a class="button" data-export-download href="/v1/grievances/support/export?id=${e(id)}" download>Download CSV</a></p>`);
  if (r.type === 'block' && r.status === 'proposed') actions.push(c.decideBlock ? section('Decision', form('/v1/grievances/support/blocks/decide', 'block-approve', hidden('block', id) + hidden('decision', 'approve') + reason(), 'Approve block') +
    form('/v1/grievances/support/blocks/decide', 'block-reject', hidden('block', id) + hidden('decision', 'reject') + reason(), 'Reject', true)) : '<p data-block-blocked>A second help-desk person approves a block.</p>');
  if (r.type === 'block' && r.status === 'active' && c.desk) actions.push(form('/v1/grievances/support/blocks/decide', 'block-lift', hidden('block', id) + hidden('decision', 'lift') + reason(), 'Lift block', true));
  const facts = Object.entries(d).filter(([, x]) => x !== null && x !== undefined && typeof x !== 'object').map(([k, x]) => `<dt>${e(factLabel(k))}</dt><dd>${e(typeof x === 'boolean' ? (x ? 'Yes' : 'No') : String(x))}</dd>`).join('');
  return drawer({ id: 'support-record-title', title: `${r.number ?? r.type}`, subtitle: `${r.type.replace(/-/g, ' ')} · ${r.status.replace(/_/g, ' ')}`, close: supportUrl, back: supportUrl,
    body: `<dl data-support-record="${e(r.number ?? r.id)}:${e(r.type)}:${e(r.status)}"><dt>Status</dt><dd>${status('en', r.status)}</dd><dt>Recorded</dt><dd>${e(r.by ?? '')} · ${e(ist(r.at))}</dd>${facts}</dl>` +
      (r.restricted && !c.desk ? '<p class="note" data-restricted>Details are restricted to the help desk.</p>' : '') + actions.join('') + recordTrail(v.events) + `<h3>History</h3>${historyList((r as unknown as { history: never[] }).history ?? [])}` });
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
