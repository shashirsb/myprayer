import { ministryCascade } from './ministry-line.ts';
import { templeIdentifier } from './temple-profile.ts';
// Module 18 screens (Government oversight). Temple: /temple/oversight (the temple's red flags with responses due, remediation steps, scheduled
// visits, the inbox). Ministry: /ministry/oversight (the jurisdiction-scoped dashboard with drill-down lists, one flag with its evidence and the
// officer's actions, follow-up visits for inspectors, controlled exports, rules OV-1 to OV-10). Every action goes through the services, which
// authorize, scope and audit it; these pages only decide what to show. Forms and details open in the right drawer.
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { form, hidden, input, ist, key, select } from './hospitality-view.ts';
import { chip, countLinks, section, table } from './layout.ts';
import { exportKindLabels, flagKindLabels, flagStatusLabels, levelLabels, oversightDefaults, oversightRules } from './oversight-policy.ts';
import type { OversightSettings } from './oversight-policy.ts';
import type { PilotRules } from './pilot-rules.ts';
import { flagQueryKeys } from './oversight-views.ts';
import { oversightPacksPage, packsUrl } from './oversight-packs-pages.ts';
import { callLine, closerRoles, currentFlagStop, exportApproverRoles, exportRequesterRoles, factRows, flagCards, flagPathCard, flagStops, flagSummary, flagTitle, helpBox, holderLine, inspectorRoles, moreDetails, niceDay, officerRoles,
  oversightMinistryRoles, peopleCards, screenLead, statusWords, whoGrid } from './oversight-path.ts';
import type { FlagStop, FlagView, People } from './oversight-path.ts';
import { personCard, phoneText, roleEmptyCard } from './eticket-path.ts';
import { roleLabel } from './module-milestones.ts';
import { districtName } from './district-name.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel } | null;
type H = HospitalityServices;
export const oversightUrl = '/temple/oversight';
export const oversightInboxUrl = oversightUrl + '/inbox';
export const flagUrl = (id: string) => oversightUrl + '/flags/' + encodeURIComponent(id);
export const ministryOversightUrl = '/ministry/oversight';
export const ministryFlagsUrl = (query: Record<string, string | undefined> = {}) => {
  const q = Object.entries(query).filter(([, v]) => v).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v!)).join('&');
  return ministryOversightUrl + '/flags' + (q ? '?' + q : '');
};
export const ministryFlagUrl = (id: string) => ministryOversightUrl + '/flags/' + encodeURIComponent(id);
export const ministryVisitsUrl = ministryOversightUrl + '/visits';
export const ministryVisitUrl = (id: string) => ministryVisitsUrl + '/' + encodeURIComponent(id);
export const ministryExportsUrl = ministryOversightUrl + '/exports';
export const ministryExportUrl = (id: string) => ministryExportsUrl + '/' + encodeURIComponent(id);
export const ministryOversightRulesUrl = ministryOversightUrl + '/rules';
export const ministryOversightRuleUrl = (id: string, jurisdiction?: string) => ministryOversightRulesUrl + '/' + encodeURIComponent(id) + (jurisdiction ? '?jurisdiction=' + encodeURIComponent(jurisdiction) : '');
const k = (p: string) => hidden('requestKey', key(p));
const area = (name: string, label: string, hint = '', required = true) => `<label>${e(label)} <textarea name="${e(name)}" ${['members', 'directions', 'lines', 'findings', 'steps', 'results'].includes(name) ? 'data-rows="' + (name === 'lines' ? 'budget' : name) + '"' : ''} rows="3" ${required ? 'required ' : ''}placeholder="${e(hint)}"></textarea></label>`;
const kvs = (rows: [string, string][]) => `<dl>${rows.map(([a, b]) => `<dt>${e(a)}</dt><dd>${b}</dd>`).join('')}</dl>`;
const optional = async <T>(run: () => Promise<T>): Promise<T | null> => run().catch(error => { if (error instanceof AccessError && (error.status === 404 || error.status === 403)) return null; throw error; });
const sev = (s: string) => chip(s, s === 'high' ? 'danger' : 'warn');
const stat = (s: string) => chip(s.replaceAll('_', ' '), s === 'closed' || s === 'verified' || s === 'done' ? 'ok' : s === 'dismissed' || s === 'missed' ? 'neutral' : s === 'open' ? 'warn' : 'neutral');
const history = (rows: { at: string; by: string; action: string }[]) => table({ caption: 'History', head: ['When', 'By', 'What'], rows: rows.map(h => [e(ist(h.at)), e(h.by), e(h.action.replaceAll('_', ' '))]), empty: '' });
const link = (href: string, label: string, attr = '') => `<a data-opens-drawer href="${e(href)}" ${attr}>${e(label)}</a>`;
const button = (href: string, label: string, attr = '', secondary = true) => `<a class="button${secondary ? ' btn-secondary' : ''}" data-opens-drawer href="${e(href)}" ${attr}>${e(label)}</a> `;
const countLink = (n: number, href: string, attr = '') => `<a data-count ${attr} href="${e(href)}">${n}</a>`;
type Row = Awaited<ReturnType<H['oversightViews']['list']>>['flags'][number];
const flagTable = (rows: Row[], base: (id: string) => string, withTemple: boolean) => table({ caption: 'Red flags', attrs: 'data-oversight-flags', head: ['Flag', ...(withTemple ? ['Temple'] : []), 'Signal', 'Severity', 'Status', 'Level', 'Detected', 'Response due', 'Steps'],
  rows: rows.map(r => [link(base(r.id), r.number, `data-flag="${e(r.number)}"`), ...(withTemple ? [e(r.templeName)] : []), e(r.label), sev(r.severity), stat(r.status) + (r.cleared ? ' ' + chip('cleared', 'ok') : ''),
    r.level === undefined ? '' : `<span data-flag-level="${r.level}">${e(r.levelLabel ?? '')}</span>`, e(r.detectedOn), e(r.responseDueOn) + (r.overdueResponse ? ' ' + chip('Overdue', 'danger') : ''),
    r.steps.total ? `${r.steps.verified}/${r.steps.total} verified` + (r.steps.overdue ? ' ' + chip(r.steps.overdue + ' overdue', 'danger') : '') : '—']), empty: 'No flags to show.' });

// ======================== Temple ========================
// Names and work mobiles for the guided screens (src/oversight-path.ts): a read-only roster lookup the route passes in. Without it the
// screens show role titles instead of people, and every action works as before.
export type OversightPeople = { holders: (institution: string, roles: string[], jurisdiction?: string) => Promise<People>; stateScope?: string };
async function peopleFor(lookup: OversightPeople | undefined, place: { institution: string; jurisdiction: string; stateScope?: string }) {
  if (!lookup) return {} as People;
  const state = place.stateScope ?? lookup.stateScope;
  const [local, ministry] = await Promise.all([lookup.holders(place.institution, ['executive-officer', 'appointed-administrator']).catch(() => ({})),
    state ? lookup.holders(state, oversightMinistryRoles(), place.jurisdiction).catch(() => ({})) : {}]);
  return { ...ministry, ...local } as People;
}
export async function oversightTemplePage(h: H, session: string, name: string, [b, c]: (string | undefined)[], lookup?: OversightPeople): Promise<Routed> {
  const v = await h.oversightViews.board(session);
  const people = await peopleFor(lookup, { institution: v.temple.id, jurisdiction: v.temple.jurisdiction });
  const alert = v.module === 'active' ? '' : `<p class="note" data-oversight-module="${e(v.module)}">Government oversight is <strong>${e(v.module.replace('_', ' '))}</strong> for this temple; flags are not raised until the Ministry activates it.</p>`;
  const counts = '<div data-oversight-counts>' + countLinks('Flag status', [
    [v.counts.live, 'Live flags', 'red-flags'], [v.counts.open, 'Awaiting your response', 'red-flags'],
    [v.counts.overdueResponse, 'Overdue responses', 'red-flags'], [v.counts.closed, 'Closed flags', 'red-flags']]) + '</div>';
  // Your turn: flags to answer (nearest due first), then answered flags with corrective steps still to report.
  const toAnswer = v.flags.filter(r => r.status === 'open').sort((x, y) => x.responseDueOn.localeCompare(y.responseDueOn));
  const toReport = v.flags.filter(r => r.status === 'responded' && r.steps.open > 0);
  const withMinistry = v.flags.filter(r => r.status === 'responded' && r.steps.open === 0);
  const officersOf = (r: Row) => holderLine(officerRoles(r.level ?? 0), people);
  const mine = flagCards([
    ...toAnswer.map(r => ({ href: flagUrl(r.id), title: flagTitle(r.kind), summary: r.subject?.number ? 'Record ' + r.subject.number : undefined, severity: r.severity, overdue: r.overdueResponse,
      status: r.overdueResponse ? 'Answer overdue' : 'Waiting for your answer', due: (r.overdueResponse ? 'was due ' : 'due by ') + niceDay(r.responseDueOn), action: 'Answer this flag', attrs: `data-your-turn="${e(r.number)}"` })),
    ...toReport.map(r => ({ href: flagUrl(r.id), title: flagTitle(r.kind), summary: `${r.steps.open} corrective step${r.steps.open === 1 ? '' : 's'} to report`, severity: r.severity, overdue: r.steps.overdue > 0,
      status: 'Answered · steps to report', due: r.steps.overdue ? `${r.steps.overdue} overdue` : undefined, action: 'Report steps', attrs: `data-your-turn="${e(r.number)}"` }))], 'Nothing to answer right now.');
  const waiting = flagCards(withMinistry.map(r => ({ href: flagUrl(r.id), title: flagTitle(r.kind), severity: r.severity, status: r.steps.total ? `Answered · ${r.steps.verified} of ${r.steps.total} steps verified` : 'Answered · the officer is checking',
    who: 'With ' + officersOf(r), action: 'See where it is', attrs: `data-with-ministry="${e(r.number)}"` })), 'Nothing is waiting on the Ministry.');
  const next = toAnswer.length ? `<b>Next:</b> answer ${toAnswer.length === 1 ? 'the flag' : 'the ' + toAnswer.length + ' flags'} below, nearest due day first.`
    : toReport.length ? '<b>Next:</b> report the corrective steps you have done.' : v.counts.live ? '<b>Nothing for you to do now.</b> The officers are checking your answers.' : '<b>No red flags.</b> Nothing to do.';
  const help = helpBox(callLine(officerRoles(0), people, 'if a due day cannot be met, or a flag looks wrong.'));
  const more = moreDetails('More details: every flag, steps and visits', section('Red flags', flagTable(v.flags, flagUrl, false), { id: 'red-flags' }) +
    section('Remediation steps', `<p data-remediation-counts>Open <strong>${v.remediation.open}</strong> · reported, awaiting verification <strong>${v.remediation.reported}</strong> · overdue <strong>${v.remediation.overdue}</strong> · verified <strong>${v.remediation.verified}</strong></p>`, { id: 'remediation' }) +
    section('Follow-up visits scheduled', table({ caption: 'Visits', attrs: 'data-oversight-visits', head: ['Visit', 'Flag', 'On'], rows: v.visits.map(x => [e(x.number), e(x.flagNumber), e(x.scheduledOn)]), empty: 'No follow-up visit is scheduled.' })));
  const body = alert + screenLead(`Red flags the Ministry raised about ${name}. Answer each one by its due day. An unanswered flag goes up to the district officers, then the state officers.`, next) + counts +
    `<div class="oversight-group" data-oversight-your-turn><h3>Your turn</h3>${mine}</div>` +
    `<div class="oversight-group" data-oversight-with-ministry><h3>With the Ministry</h3>${waiting}</div>` + help + more;
  const main = drawer({ id: 'page-title', title: 'Government oversight', subtitle: name, close: '/temple', actions: button(oversightInboxUrl, 'Notifications', 'data-oversight-inbox'), body });
  if (!b) return { main };
  if (b === 'inbox') {
    const n = await h.oversight.inbox(session);
    return { main, drawer: drawer({ id: 'drawer-title', title: 'Oversight notifications', subtitle: `${n.unread} unread`, close: oversightUrl, body: table({ caption: 'Notifications', attrs: 'data-oversight-notifications',
      head: ['When', 'Notice', ''], rows: n.notifications.map(x => [e(ist(x.createdAt)), `<strong>${e(x.title)}</strong><br><small>${e(x.body)}</small>`, x.readAt ? 'Read' : form('/v1/oversight/notifications/read', 'oversight-notification-read', hidden('notification', x.id), 'Mark read', true)]), empty: 'No notifications.' }) }) };
  }
  if (b === 'flags' && c) { const d = await optional(() => h.oversightViews.detail(session, c)); return d ? { main, drawer: flagDrawer(d, name, oversightUrl, await peopleFor(lookup, d.flag)) } : null; }
  return null;
}

type Detail = Awaited<ReturnType<H['oversightViews']['detail']>>;
function flagDrawer(d: Detail, name: string, closeTo: string, people: People = {}) {
  const f = d.flag, ministry = d.viewer === 'ministry';
  const steps = table({ caption: 'Remediation steps', attrs: 'data-flag-steps', head: ['Step', 'What', 'Due', 'Status'], rows: d.remediations.map(r => [e(r.number), e(r.text), e(r.dueOn) + (r.status === 'open' && r.dueOn < d.today ? ' ' + chip('Overdue', 'danger') : ''), stat(r.status) + (r.returns.length ? ` <small>returned ${r.returns.length}×</small>` : '')]), empty: 'No remediation steps.' });
  const visits = table({ caption: 'Follow-up visits', attrs: 'data-flag-visits', head: ['Visit', 'On', 'Status', 'Outcome', ''], rows: d.visits.map(x => [e(x.number), e(x.scheduledOn), stat(x.status), e(x.outcome ?? '—'),
    d.can.record || ministry ? link(ministryVisitUrl(x.id), 'Open', `data-visit="${e(x.number)}"`) : '']), empty: 'No follow-up visit.' });
  const responses = f.responses.length ? `<ol data-flag-responses>${f.responses.map(r => `<li><strong>${e(ist(r.at))}</strong> · ${e(r.role)}: ${e(r.text)}</li>`).join('')}</ol>` : '<p class="empty">No response yet.</p>';
  const returns = f.returns.length ? `<ol data-flag-returns>${f.returns.map(r => `<li>${e(ist(r.at))} · ${e(r.role)}: ${e(r.note)}</li>`).join('')}</ol>` : '';
  const trail = f.escalations.length ? `<ol data-flag-escalations>${f.escalations.map(x => `<li>${e(ist(x.at))}: level ${x.from} → ${x.to} (${e(x.reason.replace('_', ' '))})</li>`).join('')}</ol>` : '<p class="empty">Not escalated.</p>';
  const facts = factRows(f.facts as Record<string, unknown>).map(([a, b]) => [e(a), e(b)] as [string, string]);
  const lineage = d.lineage === null ? '<p class="empty">The evidence chain is not available here.</p>' : table({ caption: 'Evidence', attrs: 'data-flag-lineage', head: ['#', 'When', 'Action', 'Outcome', 'By'],
    rows: d.lineage.map(x => [String(x.seq), e(ist(x.at)), e(x.action), e(x.outcome + (x.reason ? ' · ' + x.reason : '')), e(x.actor)]), empty: 'No events.' });
  const integrity = d.integrity ? `<p data-evidence-integrity="${d.integrity.verified ? 'verified' : 'broken'}">${d.integrity.verified ? chip('Evidence chain verified', 'ok') : chip('Evidence chain broken at #' + d.integrity.brokenAt, 'danger')}</p>` : '';
  // The same forms as before, each placed inside the stop where it is used.
  const respond = d.can.respond ? form('/v1/oversight/flags/respond', 'oversight-respond', hidden('flag', f.id) + k('ovr') +
    area('text', 'Your answer: what was done, or what will be done and by when', 'For example: the tenant was served notice on 10 Dec and agreed to pay in two parts.') +
    '<label>Corrective steps, if work is still needed (optional): what to do | days to finish <textarea name="remediation" data-rows="steps" rows="3" placeholder="Collect the first instalment | 7"></textarea></label>' +
    '<p class="field-hint">Add one row per piece of work and the days it will take. An inspector checks each one. Leave it empty if nothing more needs doing.</p>', 'Send my answer') : '';
  const openSteps = d.remediations.filter(r => r.status === 'open');
  const report = d.can.report && openSteps.length ? `<ul class="flag-step-list">${openSteps.map(r => `<li><b>${e(r.text)}</b><small>${r.dueOn < d.today ? 'Overdue: was due ' : 'Due by '}${e(niceDay(r.dueOn))}</small>` +
    form('/v1/oversight/remediations/report', 'oversight-step-report', hidden('remediation', r.id) + area('text', 'What was done', 'For example: collected ₹2,250 on 14 Dec, receipt 0042'), 'Report done', true) + '</li>').join('')}</ul>` : '';
  const lastAnswer = f.responses.at(-1);
  const responded = f.status === 'responded' && !(lastAnswer && f.acknowledgements.some(a => a.at >= lastAnswer.at));
  const ack = form('/v1/oversight/flags/acknowledge', 'oversight-acknowledge', hidden('flag', f.id), responded ? 'Accept the answer' : 'Mark as seen', !responded);
  const tool = (summary: string, hint: string, body: string, attr = '') => `<details class="decide-back oversight-tool"${attr}><summary>${e(summary)}</summary><p class="field-hint">${e(hint)}</p>${body}</details>`;
  const officerTools = ministry && d.can.act ? `<div class="decide-act" data-officer-tools>` + (responded ? ack : '') +
    (d.can.return ? tool('Send the answer back', 'Use this when the answer is not enough. The temple sees your note and answers again.',
      form('/v1/oversight/flags/return', 'oversight-return', hidden('flag', f.id) + input('note', 'What is missing (the temple sees this)', 'minlength="5" maxlength="500" required'), 'Send back')) : '') +
    tool('Set corrective steps', 'Use this when work must be done and checked. One per line: what to do | days to finish.',
      form('/v1/oversight/remediations', 'oversight-set-steps', hidden('flag', f.id) + k('ovs') + area('steps', 'Corrective steps (one per line: what | days)', 'Whitewash the wall | 10'), 'Set steps', true)) +
    (d.can.schedule ? `<p class="oversight-tool-link">${button(ministryVisitUrl('new') + '?flag=' + encodeURIComponent(f.id), 'Book an inspector’s visit', `data-schedule-visit`)}</p>` : '') +
    (d.can.escalate ? tool('Raise to the next level', 'Use this when the temple is not acting. The flag goes to the ' + (f.level === 0 ? 'district' : 'state') + ' officers.',
      form('/v1/oversight/flags/escalate', 'oversight-escalate', hidden('flag', f.id) + input('note', 'Reason for escalating', 'minlength="5" maxlength="300" required'), 'Escalate to the next level', true)) : '') +
    (responded ? '' : tool('Mark as seen', 'Records that you have looked at this flag. It does not close it.', ack)) + '</div>' : '';
  const closeForm = ministry && d.can.close ? '<p class="field-hint">Closing needs every corrective step verified, and an officer other than the one who answered.</p>' +
    form('/v1/oversight/flags/close', 'oversight-close', hidden('flag', f.id) + select('outcome', 'Outcome', [['resolved', 'Resolved'], ['dismissed', 'Dismissed (not a problem)']]) + input('note', 'Note for the record', 'minlength="10" maxlength="1000" required'), 'Close the flag')
    : ministry && f.live ? `<p class="field-hint" data-close-blocked>You cannot close this flag now. ${d.remediations.some(r => r.status !== 'verified') ? 'Every corrective step must be verified first.' : 'An officer with closing power, other than the one who answered, closes it.'}</p>` : '';
  const view: FlagView = { viewer: d.viewer, flag: { ...f, kind: f.kind, level: f.level, closure: f.closure ?? null }, today: d.today, overdueResponse: d.overdueResponse, remediations: d.remediations, visits: d.visits, can: d.can };
  const stops = flagStops(view), current = currentFlagStop(stops);
  const forms: Partial<Record<FlagStop['id'], string>> = {};
  if (respond) forms.answer = whoGrid('When you send it, it goes to', peopleCards(officerRoles(f.level ?? 0), people)) + respond;
  if (report) forms.steps = report;
  if (officerTools) forms[current.id === 'close' || current.id === 'raised' ? 'check' : current.id] = officerTools;
  if (closeForm) forms.close = (forms.close ?? '') + closeForm;
  if (d.viewer === 'inspector' || (ministry && d.visits.length)) forms.verify = (forms.verify ?? '') + `<ul class="flag-step-list">${d.visits.map(x => `<li><b>Visit on ${e(niceDay(x.scheduledOn))}</b><small>${e(x.status)}${x.outcome ? ' · ' + e(x.outcome) : ''}</small>${link(ministryVisitUrl(x.id), d.can.record ? 'Open the visit to record it' : 'Open the visit')}</li>`).join('')}</ul>`;
  const temple = d.viewer === 'temple';
  const wait = temple ? 'Keep working on any corrective steps and keep receipts or photos. You get a notification when the officer acts.'
    : current.id === 'answer' ? 'If the temple does not answer by the due day, the flag rises to the next level by itself.'
    : current.id === 'steps' ? 'When the temple reports a step done, book an inspector to check it. Call the Executive Officer if a step is overdue.'
    : current.id === 'verify' ? 'The inspector records the visit here. You can close the flag once every step is verified.' : undefined;
  const help = temple ? callLine(officerRoles(f.level ?? 0), people, 'if the due day cannot be met or the flag looks wrong.') : callLine(['executive-officer'], people, 'to ask about the answer or the corrective steps.');
  const more = kvs([['Status', stat(f.status) + (f.closure ? ` (${e(f.closure.outcome)})` : '') + (f.clearedAt ? ' ' + chip('Condition cleared', 'ok') : '')], ['Severity', sev(f.severity)],
      ...(f.level === undefined ? [] : [['Level', `<span data-flag-level="${f.level}">${e(levelLabels[f.level] ?? String(f.level))}</span>`] as [string, string]]), ['Temple', e(d.temple.name)], ['Record', e(f.subject.number ?? f.subject.kind)],
      ['Detected', e(f.detectedOn) + ` · seen ${f.occurrences}×`], ['Response due', e(f.responseDueOn) + (d.overdueResponse ? ' ' + chip('Overdue', 'danger') : '')], ...(f.closure ? [['Closed', `${e(ist(f.closure.at))} · ${e(f.closure.role)}: ${e(f.closure.note)}`] as [string, string]] : [])]) +
    section('Why it was raised', `<p>${e(d.label)}</p>` + kvs(facts)) + section('Escalation', trail) + section('Responses', responses + returns) + section('Remediation', steps) + section('Follow-up visits', visits) +
    section('Evidence', integrity + lineage) + section('History', history(f.history));
  const body = flagPathCard(view, stops, people, { title: flagTitle(f.kind) + ' · ' + d.temple.name, summary: flagSummary(f.kind, f.facts as Record<string, unknown>), forms, wait, help, more });
  return drawer({ id: 'drawer-title', title: flagTitle(f.kind), subtitle: `${d.temple.name} · red flag ${f.number.split('/').slice(-2).join('/')}`, close: closeTo, body });
}

// ======================== Ministry ========================
type Dash = Awaited<ReturnType<H['oversightViews']['dashboard']>>;
// "Needs you" as count cards: each names what the officer does next and opens exactly the flags it counts.
function needsCards(rows: [number, string, string, string, string, string][]) {
  const live = rows.filter(([n]) => n > 0);
  if (!live.length) return '<p class="empty flag-empty" data-needs-none>Nothing needs an officer right now.</p>';
  return `<ul class="flag-cards">${live.map(([n, title, why, href, action, id]) => `<li class="flag-card" data-needs="${e(id)}"><div class="flag-card-main"><span class="flag-card-count">${n}</span><b>${e(title)}</b><small>${e(why)}</small></div>` +
    `<a class="button flag-card-go" href="${e(href)}">${e(action)} →</a></li>`).join('')}</ul>`;
}
function dashboardBody(v: Dash, can: { scan: boolean }) {
  const d = v.totals, drill = (q: Record<string, string | undefined>) => ministryFlagsUrl(q);
  const tiles = `<div class="tiles" data-oversight-totals>` + ([['Live flags', d.live, { status: 'live' }, 'live'], ['High severity', d.high, { status: 'live', severity: 'high' }, 'high'], ['Awaiting response', d.open, { status: 'open' }, 'open'],
    ['Responded', d.responded, { status: 'responded' }, 'responded'], ['Escalated', d.escalated, { status: 'live', escalated: 'yes' }, 'escalated'], ['Response overdue', d.overdueResponses, { status: 'live', overdue: 'yes' }, 'overdue']] as [string, number, Record<string, string | undefined>, string][])
    .map(([label, n, q, id]) => `<div class="tile"><span>${e(label)}</span> ${countLink(n, drill(q), `data-total="${id}"`)}</div>`).join('') + '</div>';
  const scanForm = can.scan ? `<details class="decide-back oversight-tool" data-oversight-scan><summary>Scan temples now</summary><p class="field-hint">Checks the records every temple in your area keeps and raises a flag for each new problem. Flags already raised are not repeated.</p>${form('/v1/oversight/scan', 'oversight-scan', '', 'Scan temples now', true)}</details>` : '';
  const where = v.scope.jurisdiction ? 'your district' : 'the whole state';
  const needs = needsCards([
    [d.responded, 'Answered by the temple', 'Read each answer. Accept it or send it back, book a visit for reported steps, and close the flag once the work is verified.', drill({ status: 'responded' }), 'Open the answered flags', 'responded'],
    [d.overdueResponses, 'Answers overdue', 'The temple has not answered by its due day. Call the Executive Officer, or raise the flag.', drill({ status: 'live', overdue: 'yes' }), 'See the late ones', 'overdue'],
    [d.escalated, 'Raised above the temple', 'These flags went up because the temple did not answer in time.', drill({ status: 'live', escalated: 'yes' }), 'See the raised flags', 'escalated'],
    [v.remediation.reported, 'Steps reported, not yet verified', `The temple says the work is done. ${v.visits.scheduled ? v.visits.scheduled + ' inspector visit' + (v.visits.scheduled === 1 ? ' is' : 's are') + ' booked.' : 'Book an inspector to check it on site.'}`, drill({ status: 'responded' }), 'Open them', 'reported']]);
  const tables = section('By signal', table({ caption: 'Flags by signal', attrs: 'data-oversight-by-kind', head: ['Signal', 'Live', 'High', 'All time'], numeric: [1, 2, 3], rows: v.byKind.filter(x => x.total).map(x => [e(x.label), countLink(x.live, drill({ kind: x.kind, status: 'live' }), `data-kind="${e(x.kind)}"`), countLink(x.high, drill({ kind: x.kind, status: 'live', severity: 'high' }), `data-kind-high="${e(x.kind)}"`), String(x.total)]), empty: 'No flags yet.' })) +
    section('By level', table({ caption: 'Flags by level', attrs: 'data-oversight-by-level', head: ['Level', 'Live'], numeric: [1], rows: v.byLevel.map(x => [e(x.label), countLink(x.live, drill({ status: 'live', level: String(x.level) }), `data-level="${x.level}"`)]), empty: '' })) +
    section('Age of live flags', table({ caption: 'Aging', head: ['Days open', 'Live'], numeric: [1], attrs: 'data-oversight-aging', rows: v.aging.map(x => [e(x.bucket), countLink(x.live, drill({ status: 'live', age: x.bucket }), `data-age="${e(x.bucket)}"`)]), empty: '' })) +
    (v.byDistrict.length ? section('By district', table({ caption: 'Districts', attrs: 'data-oversight-by-district', head: ['District', 'Temples', 'Watched', 'Live', 'High', 'Escalated'], numeric: [1, 2, 3, 4, 5],
      rows: v.byDistrict.map(x => [e(districtName(x.jurisdiction)), String(x.temples), String(x.watched), countLink(x.live, drill({ district: x.jurisdiction, status: 'live' }), `data-district="${e(x.jurisdiction)}"`), countLink(x.high, drill({ district: x.jurisdiction, status: 'live', severity: 'high' })), countLink(x.escalated, drill({ district: x.jurisdiction, status: 'live', escalated: 'yes' }))]), empty: '' })) : '') +
    section('By temple', table({ caption: 'Temples', attrs: 'data-oversight-by-temple', head: ['Temple', 'District', 'Watched', 'Live', 'High', 'Top level', 'Awaiting', 'Overdue', 'Steps unverified', 'Visits'], numeric: [3, 4, 5, 6, 7, 8, 9],
      rows: v.byTemple.map(x => [e(x.name), e(districtName(x.jurisdiction)), x.watched ? 'Yes' : 'No', countLink(x.live, drill({ temple: x.id, status: 'live' }), `data-temple="${e(x.id)}"`), countLink(x.high, drill({ temple: x.id, status: 'live', severity: 'high' })), String(x.topLevel), countLink(x.live - x.responded, drill({ temple: x.id, status: 'open' })), countLink(x.overdueResponses, drill({ temple: x.id, status: 'live', overdue: 'yes' })), String(x.remediationOpen), String(x.visitsScheduled)]), empty: 'No temples in scope.' })) +
    section('Remediation and visits', `<p data-oversight-remediation>Steps open ${v.remediation.open} · reported ${v.remediation.reported} · overdue ${v.remediation.overdue} · verified ${v.remediation.verified}. Visits scheduled ${v.visits.scheduled} · done ${v.visits.done} · missed ${v.visits.missed}.</p>`) +
    section(`Raised in the last ${v.windowDays} days`, table({ caption: 'Trend', head: ['Week starting', 'Raised'], numeric: [1], attrs: 'data-oversight-trend', rows: v.trend.map(x => [e(x.week), countLink(x.raised, drill({ week: x.week }), `data-week="${e(x.week)}"`)]), empty: 'Nothing raised in the window.' }));
  return screenLead(`Red flags about temples in ${where}. A flag is raised when a temple's own records show a problem, such as rent unpaid or a repair overdue.`, '<b>Start here:</b> the cards below, top first.') +
    `<div class="oversight-group" data-oversight-needs><h3>Needs an officer</h3>${needs}</div>` +
    `<p data-oversight-scope class="oversight-scope">${v.totals.temples} temple${v.totals.temples === 1 ? '' : 's'} in ${e(v.scope.jurisdiction ? districtName(v.scope.jurisdiction) : 'the whole state')}, ${v.totals.watched} with oversight on · ${d.flags} flags so far (${d.closed} closed, ${d.dismissed} dismissed)</p>` + tiles + scanForm +
    moreDetails('More details: flags by signal, level, age, temple and week', tables);
}
export async function oversightMinistryPage(h: H, session: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams(), lookup?: OversightPeople): Promise<Routed> {
  const v = await optional(() => h.oversightViews.dashboard(session));
  const mods = await optional(() => h.oversightViews.modules(session));
  const actions = `${button(ministryFlagsUrl(), 'All flags', 'data-oversight-all')}${button(ministryVisitsUrl, 'Follow-up visits', 'data-oversight-visits-link')}${button(ministryExportsUrl, 'Evidence exports', 'data-oversight-exports')}${button(packsUrl, 'Monthly packs and disclosures', 'data-oversight-packs')}${button(ministryOversightRulesUrl, 'Rules OV-1 to OV-10', 'data-oversight-rules')}`;
  const main = v ? drawer({ id: 'page-title', title: 'Government oversight', subtitle: 'Red flags, escalation and follow-up in your scope', close: '/ministry', actions, body: dashboardBody(v, { scan: true }) + (mods ? modulesSection(mods) : '') })
    : drawer({ id: 'page-title', title: 'Government oversight', subtitle: 'Follow-up, exports and rules', close: '/ministry', actions, body: screenLead('The red-flag dashboard is for district and state officers. Use the buttons above for the parts of oversight your role has: follow-up visits, evidence exports, monthly packs or rules.') + '<p class="note">Your assignment does not include the oversight dashboard; you can use the actions above that your role allows.</p>' + (mods ? modulesSection(mods) : '') });
  if (!b) return { main };
  if (b === 'flags' && !c) {
    const q = Object.fromEntries(flagQueryKeys.map(x => [x, query.get(x) ?? undefined]));
    const l = await h.oversightViews.list(session, q);
    const opt = (name: string, label: string, options: [string, string][], chosen = '') => `<label>${e(label)} <select name="${name}">${options.map(([v, t]) => `<option value="${e(v)}"${v === chosen ? ' selected' : ''}>${e(t)}</option>`).join('')}</select></label>`;
    const filters = `<form class="filters filters-inline" method="get" action="${ministryOversightUrl}/flags" data-oversight-filters>` + opt('status', 'Status', [['', 'Any'], ['live', 'Live'], ...flagStatusLabels as [string, string][]], q.status ?? '') +
      opt('kind', 'Signal', [['', 'Any'], ...flagKindLabels], q.kind ?? '') + opt('severity', 'Severity', [['', 'Any'], ['high', 'High'], ['medium', 'Medium']], q.severity ?? '') +
      (q.temple ? hidden('temple', q.temple) : '') + (q.district ? hidden('district', q.district) : '') + (q.level ? hidden('level', q.level) : '') + (['escalated', 'overdue', 'age', 'week', 'cleared'] as const).map(k => q[k] ? hidden(k, q[k]!) : '').join('') + `<button type="submit" class="btn-secondary">Filter</button></form>`;
    const cards = flagCards(l.flags.map(r => ({ href: ministryFlagUrl(r.id), title: flagTitle(r.kind), temple: r.templeName, severity: r.severity, overdue: r.overdueResponse,
      status: (statusWords[r.status] ?? r.status) + (r.level ? ' · ' + (levelLabels[r.level] ?? '') : ''), due: r.status === 'open' ? (r.overdueResponse ? 'answer was due ' : 'answer due by ') + niceDay(r.responseDueOn) : r.steps.total ? `${r.steps.verified} of ${r.steps.total} steps verified` : undefined,
      action: r.status === 'responded' ? 'Check the answer' : 'Open', attrs: `data-flag-card="${e(r.number)}"` })), 'No flags match.');
    return { main: drawer({ id: 'page-title', title: 'Red flags', subtitle: `${l.total} match${l.total === 1 ? '' : 'es'}${l.truncated ? `, first ${l.limit} shown` : ''}`, close: ministryOversightUrl,
      body: screenLead('Each card is one red flag. Open it to see whose turn it is and what to do.') + cards + moreDetails('Filter, or see them as a table', filters + flagTable(l.flags, ministryFlagUrl, true), (q.status || q.kind || q.severity) ? 'data-flags-table open' : 'data-flags-table') }) };
  }
  if (b === 'flags' && c) { const d = await optional(() => h.oversightViews.detail(session, c)); return d ? { main, drawer: flagDrawer(d, d.temple.name, ministryOversightUrl, await peopleFor(lookup, d.flag)) } : null; }
  if (b === 'visits') return visitsRoute(h, session, main, c, query, lookup);
  if (b === 'packs' || b === 'disclosures') return oversightPacksPage(h.oversightPacks, session, [b, c]);
  if (b === 'exports') return exportsRoute(h, session, main, c, v, lookup);
  if (b === 'rules') {
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'OV' });
    return !c ? { main, drawer: rulesDrawer(rv) } : rv.rules.some(r => r.id === c) ? { main, drawer: ruleDrawer(rv, c) } : null;
  }
  return null;
}
type Mods = Awaited<ReturnType<H['oversightViews']['modules']>>;
const moduleWords: Record<string, string> = { active: 'On', not_requested: 'Off', requested: 'Asked for', suspended: 'Paused', retired: 'Retired' };
function modulesSection(v: Mods) {
  if (!v.canPropose && !v.canDecide) return '';
  return section('Module enablement (two Ministry people)', table({ caption: 'Government oversight per temple', head: ['Temple', 'State', 'Rules without a departmental decision', 'Change'], attrs: 'data-oversight-modules',
    rows: v.rows.map(x => {
      const ch = x.pendingChange;
      const next = x.module === 'active' ? [['suspended', 'Suspend'], ['retired', 'Retire']] : [['active', 'Activate']];
      const action = ch ? (v.canDecide && ch.proposedBy !== v.personId ? form('/v1/hospitality/module/decide', 'oversight-module-approve', hidden('change', ch.id) + hidden('decision', 'approve') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), `Approve: ${ch.from} → ${ch.to}`)
          : `<span data-module-pending>${e(ch.from)} → ${e(ch.to)} proposed by ${e(ch.proposedBy)}; a different approver with jurisdiction decides</span>`)
        : v.canPropose && ministryCascade() ? form('/v1/hospitality/module/propose', 'oversight-module-propose', hidden('temple', x.temple.id) + hidden('module', 'oversight') + select('state', 'Change to', next as [string, string][]) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Propose') : '—';
      return [e(x.temple.name), `<span data-oversight-module="${e(x.temple.id)}:${e(x.module)}">${e(moduleWords[x.module] ?? x.module)}</span>`, `<small>${x.rulesMissing.length}</small>`, action];
    }), empty: 'No temples in your scope.' }));
}
// A person by login among the people already looked up (logins never shown when a name is known).
const byLogin = (people: People, login: string) => { for (const [role, list] of Object.entries(people)) { const p = list.find(x => x.login === login); if (p) return { p, role }; } return null; };
const nameOf = (people: People, login: string) => byLogin(people, login)?.p.name ?? login;
async function visitsRoute(h: H, session: string, main: Panel, c: string | undefined, query: URLSearchParams, lookup?: OversightPeople): Promise<Routed> {
  if (c === 'new') {
    const flag = query.get('flag') ?? '';
    const ch = await optional(() => h.oversightViews.choices(session, flag));
    if (!ch) return null;
    const d = await optional(() => h.oversightViews.detail(session, flag));
    const people = d ? await peopleFor(lookup, d.flag) : {};
    const today = d?.today ?? new Date().toISOString().slice(0, 10);
    const soon = new Date(Date.parse(today + 'T12:00:00Z') + 2 * 86_400_000).toISOString().slice(0, 10);
    const label = (login: string) => { const f = byLogin(people, login); return f ? `${f.p.name} · ${roleLabel(f.role)}${f.p.phone ? ' · ' + phoneText(f.p.phone) : ''}` : login; };
    const stepText = new Map((d?.remediations ?? []).map(r => [r.id, r.text]));
    return { main, drawer: drawer({ id: 'drawer-title', title: 'Book an inspector’s visit', subtitle: d ? `${flagTitle(d.flag.kind)} · ${d.temple.name}` : 'An inspector of the district visits and verifies', close: ministryFlagUrl(flag), body: ch.inspectors.length
      ? screenLead('An inspector goes to the temple and checks each corrective step on site. Pick the day and the inspector; both the inspector and the temple’s Executive Officer are told.') +
        form('/v1/oversight/visits', 'oversight-visit-new', hidden('flag', flag) + k('ovv') + input('scheduledOn', 'Visit day', `type="date" required min="${e(today)}" value="${e(soon)}" pattern="\\d{4}-\\d{2}-\\d{2}"`) +
        select('inspector', 'Inspector', ch.inspectors.map(i => [i, label(i)] as [string, string])) + `<fieldset><legend>Steps to check (leave all unticked to check every step not yet verified)</legend>${ch.steps.map(s => `<label class="inline"><input type="checkbox" name="remediations[]" value="${e(s.id)}"> ${e(stepText.get(s.id) ?? s.number)} · ${e(s.status === 'reported' ? 'reported done' : s.status)}</label>`).join(' ')}</fieldset>`, 'Book the visit')
      : '<p class="empty">No inspector holds the inspection power in this district.</p>' }) };
  }
  if (c) {
    const d = await optional(() => h.oversightViews.visit(session, c));
    if (!d) return null;
    const v = d.visit;
    const people = await peopleFor(lookup, v);
    const inspector = byLogin(people, v.inspector);
    const eo = people['executive-officer']?.[0];
    const whoBlock = whoGrid('People on this visit', (inspector ? personCard(inspector.p, inspector.role, 'Inspector') : '') + (eo ? personCard(eo, 'executive-officer', 'At the temple') : roleEmptyCard('executive-officer', 'At the temple')));
    const lines = d.remediations.map(r => `${r.number} | verified | `).join('\n');
    const results = d.remediations.length ? `<label>Result for each step <textarea name="results" data-rows="results" rows="${Math.max(3, d.remediations.length + 1)}" required placeholder="${e(lines)}">${e(lines)}</textarea></label>` +
      `<p class="field-hint">One row per step, already filled in as verified. Change a step to returned if the work is not done, and add a note on what you saw.</p>` : '';
    const stepList = d.remediations.length ? `<ol class="flag-step-list">${d.remediations.map(r => `<li><b>${e(r.text)}</b><small>${e(r.number)} · ${e(r.status === 'reported' ? 'temple says done' : r.status)} · due ${e(niceDay(r.dueOn))}</small></li>`).join('')}</ol>` : '<p class="empty">No steps are tied to this visit.</p>';
    const body = screenLead(`Visit on ${niceDay(v.scheduledOn)}: check each step below at the temple, then record what you found.`) + whoBlock +
      `<h3 class="oversight-sub">Steps to check</h3>` + stepList +
      (d.can.record ? section('Record the visit', form('/v1/oversight/visits/record', 'oversight-visit-record', hidden('visit', v.id) + select('outcome', 'Overall, the work is', [['satisfactory', 'Satisfactory'], ['partial', 'Partly satisfactory'], ['unsatisfactory', 'Unsatisfactory']]) +
        area('note', 'What you found', 'Findings on the ground') + results, 'Record the visit')) : `<p class="note">Status: ${e(v.status)}${v.outcome ? ' · ' + e(v.outcome) : ''}.</p>`) +
      moreDetails('More details', kvs([['Flag', link(ministryFlagUrl(v.flagId), v.flagNumber)], ['Scheduled', e(v.scheduledOn)], ['Inspector', e(inspector?.p.name ?? v.inspector)], ['Status', stat(v.status)], ['Outcome', e(v.outcome ?? '—')]]) +
        table({ caption: 'Steps', head: ['Step', 'What', 'Status', 'Due'], rows: d.remediations.map(r => [e(r.number), e(r.text), stat(r.status), e(r.dueOn)]), empty: 'No steps are tied to this visit.' }) + history(v.history));
    return { main, drawer: drawer({ id: 'drawer-title', title: `Visit on ${niceDay(v.scheduledOn)}`, subtitle: `Red flag ${v.flagNumber.split('/').slice(-2).join('/')}`, close: ministryVisitsUrl, body }) };
  }
  const l = await optional(() => h.oversightViews.myVisits(session));
  return { main, drawer: drawer({ id: 'drawer-title', title: 'Your follow-up visits', subtitle: 'Nearest day first', close: ministryOversightUrl, body: l ? screenLead('Visits an officer booked for you. Open one on the day, check each step at the temple, and record what you found.') +
    table({ caption: 'Visits', attrs: 'data-oversight-my-visits', head: ['Temple', 'Day', 'Status', ''],
    rows: l.visits.map(x => [`<b>${e(x.templeName)}</b><br><small>${x.steps} step${x.steps === 1 ? '' : 's'} to check</small>`, e(niceDay(x.scheduledOn)) + (x.due ? ' ' + chip('Due', 'warn') : ''), stat(x.status), link(ministryVisitUrl(x.id), x.status === 'scheduled' ? 'Open and record' : 'Open', `data-visit="${e(x.number)}"`)]), empty: 'No visits are booked for you.' })
    : '<p class="note">Your assignment has no follow-up visits.</p>' }) };
}
async function exportsRoute(h: H, session: string, main: Panel, c: string | undefined, view: Awaited<ReturnType<H['oversightViews']['dashboard']>> | null, lookup?: OversightPeople): Promise<Routed> {
  const people = lookup?.stateScope ? await lookup.holders(lookup.stateScope, [...exportApproverRoles(), ...exportRequesterRoles()], view?.scope.jurisdiction).catch(() => ({} as People)) : {} as People;
  const districts = view?.scope.jurisdiction ? [view.scope.jurisdiction] : view?.byDistrict.map(d => d.jurisdiction) ?? [];
  const districtField = districts.length ? select('jurisdiction', 'District', [
    ...(districts.length > 1 ? [['','Choose a district'] as [string,string]] : []),
    ...districts.map((d): [string,string] => [d,d]),
  ]) : input('jurisdiction', 'District (required for state-level officers)', 'pattern="[a-z0-9\\-]{3,64}"');
  const templeField = view ? '<label>Temple (optional)<select name="filters.temple"><option value="">All temples in this district</option>' +
    view.byTemple.map(t => `<option data-district="${e(t.jurisdiction)}" value="${e(t.id)}">${e(t.name)} · ${e(templeIdentifier(t))}</option>`).join('') +
    '</select></label>' : input('filters.temple', 'Temple reference (optional)', 'pattern="[a-z0-9\\-]{3,64}"');
  if (c === 'new') return { main, drawer: drawer({ id: 'drawer-title', title: 'Request an evidence export', subtitle: 'Needs approval by a different officer', close: ministryExportsUrl, body:
    screenLead('Ask for a file of oversight records for one district. A different officer approves it first; then only you can download it, for a limited time.') +
    whoGrid('Goes to one of', peopleCards(exportApproverRoles(), people)) +
    '<p class="note">An export names one district and carries record numbers, dates and role titles only. It is generated when you first download it and expires.</p>' + form('/v1/oversight/exports', 'oversight-export-new', k('ovx') +
      select('kind', 'What to export', exportKindLabels) + districtField + input('filters.from', 'Detected from (optional, YYYY-MM-DD)', 'pattern="\\d{4}-\\d{2}-\\d{2}"').replace(' required', '') +
      input('filters.to', 'Detected to (optional)', 'pattern="\\d{4}-\\d{2}-\\d{2}"') + templeField + area('purpose', 'Purpose of the export', 'Why this evidence is needed and who will receive it'), 'Request export') }) };
  if (c) {
    const d = await optional(() => h.oversightExports.detail(session, c));
    if (!d) return null;
    const x = d.export;
    const body = kvs([['Number', e(x.number)], ['Status', stat(x.status)], ['What', e(exportKindLabels.find(([a]) => a === x.exportKind)?.[1] ?? x.exportKind)], ['District', e(districtName(x.scopeJurisdiction))], ['Purpose', e(x.purpose)],
      ['Requested', `${e(ist(x.requestedAt))} · ${e(x.requestedRole)}`], ...(x.decision ? [['Decision', `${e(x.decision.outcome)} · ${e(x.decision.role)} · ${e(x.decision.note)}`] as [string, string]] : []),
      ...(x.expiresAt ? [['Available until', e(ist(x.expiresAt)) + ` · downloads ${x.downloads.length} of ${x.maxDownloads}`] as [string, string]] : []),
      ...(x.generated ? [['Content', `${x.generated.rows} rows${x.generated.truncated ? ' (row limit reached)' : ''} · sha256 <code data-export-sha>${e(x.generated.sha256)}</code>`] as [string, string]] : [])]) +
      (d.can.decide ? section('Decide', form('/v1/oversight/exports/decide', 'oversight-export-decide', hidden('export', x.id) + select('outcome', 'Your decision', [['approved', 'Approve: the requester can download it'], ['rejected', 'Reject: the requester sees your note']]) + input('note', 'Note (the requester sees this)', 'minlength="5" maxlength="500" required'), 'Record decision')) : '') +
      (d.can.download ? `<p><a class="button" data-export-download href="/v1/oversight/exports/download?id=${e(x.id)}" download>Download CSV</a></p>` : '') +
      (d.can.revoke ? form('/v1/oversight/exports/revoke', 'oversight-export-revoke', hidden('export', x.id) + input('note', 'Why it is withdrawn', 'minlength="5" maxlength="300" required'), 'Withdraw export', true) : '') + history(x.history);
    const asker = byLogin(people, x.requestedBy);
    const lead = d.can.decide ? screenLead(`${asker?.p.name ?? 'An officer'} asked for this file. Read the purpose, then approve or reject. You cannot download it yourself.`)
      : d.can.download ? screenLead('Approved. Download the file before it expires.') : x.status === 'requested' ? screenLead('Waiting for a different officer to approve it.') : '';
    const people2 = (asker ? personCard(asker.p, asker.role, 'Asked by') : '') + (x.status === 'requested' ? peopleCards(exportApproverRoles().filter(r => !asker || r !== asker.role || (people[r] ?? []).length > 1), people, 'Decides') : '');
    return { main, drawer: drawer({ id: 'drawer-title', title: `Evidence export ${x.number.split('/').slice(-2).join('/')}`, subtitle: `${exportKindLabels.find(([a]) => a === x.exportKind)?.[1] ?? x.exportKind} · ${districtName(x.scopeJurisdiction)}`, close: ministryExportsUrl, body: lead + (people2 ? whoGrid('People', people2) : '') + body }) };
  }
  const l = await optional(() => h.oversightExports.list(session));
  const rows = (list: NonNullable<typeof l>['mine']) => list.map(x => [link(ministryExportUrl(x.id), x.number, `data-export="${e(x.number)}"`), e(x.exportKind), e(districtName(x.scopeJurisdiction)), stat(x.status), e(ist(x.requestedAt))]);
  return { main, drawer: drawer({ id: 'drawer-title', title: 'Evidence exports', subtitle: 'Controlled, approved, expiring', close: ministryOversightUrl, actions: l?.can.request ? button(ministryExportsUrl + '/new', 'Request an export', 'data-export-new', false) : '',
    body: l ? screenLead('Files of oversight records, each for one district. One officer asks, a different officer approves, and only the one who asked can download it.') + section('Awaiting your decision', table({ caption: 'Requests to decide', attrs: 'data-exports-awaiting', head: ['Export', 'Kind', 'District', 'Status', 'Requested'], rows: rows(l.awaiting), empty: 'Nothing awaits your decision.' })) +
      section('Your exports', table({ caption: 'Your exports', attrs: 'data-exports-mine', head: ['Export', 'Kind', 'District', 'Status', 'Requested'], rows: rows(l.mine), empty: 'You have not requested an export.' })) : '<p class="note">Your assignment cannot use evidence exports.</p>' }) };
}

// ---- Rules OV-1 to OV-10 (same pilot-rule path as the other modules). ----
type RulesView = Awaited<ReturnType<PilotRules['overview']>>;
type ParamSpec = { label: string; type: string; min?: number; max?: number; options?: [string, string][] };
const checks = (name: string, legend: string, options: [string, string][], chosen: string[] = []) => options.length
  ? `<fieldset><legend>${e(legend)}</legend>${options.map(([v, l]) => `<label class="inline"><input type="checkbox" name="${e(name)}[]" value="${e(v)}"${chosen.includes(v) ? ' checked' : ''}> ${e(l)}</label>`).join(' ')}</fieldset>` : '';
function paramFields(ruleId: string, current: Record<string, unknown>) {
  const rule = oversightRules.find(r => r.id === ruleId)!;
  return Object.entries(rule.parameters as Record<string, ParamSpec>).map(([key2, spec]) => {
    const v = current[key2];
    if (spec.type === 'int') return input('parameters.' + key2, `${spec.label} (${spec.min} to ${spec.max})`, `inputmode="numeric" pattern="\\d{1,6}" value="${e(String(v ?? ''))}"`);
    if (spec.type === 'bool') return select('parameters.' + key2, spec.label, [['true', 'Yes'], ['false', 'No']], String(v));
    return checks('parameters.' + key2, spec.label, spec.options!, Array.isArray(v) ? v as string[] : []);
  }).join('');
}
const textarea = (name: string, label: string, attrs: string, value: string) => `<label>${e(label)} <textarea name="${e(name)}" rows="4" ${attrs}>${e(value)}</textarea></label>`;
function rulesDrawer(v: RulesView) {
  const rows = v.rules.map(r => {
    const def = oversightRules.find(x => x.id === r.id)!;
    const proposed = Object.keys(def.parameters).map(x => `${x}: ${JSON.stringify((oversightDefaults as unknown as Record<string, unknown>)[x])}`).join('; ');
    return [`<a data-opens-drawer href="${e(ministryOversightRuleUrl(r.id, v.scope.jurisdiction))}" data-rule="${e(r.id)}">${e(r.id)}</a><br><small>${e(def.title)}</small>`, `<small>${e(proposed)}</small>`, `<small>${e(def.rationale)}</small>`, `<small>${e(def.approver)}</small>`,
      `<span data-rule-status="${e(r.id)}:${r.approved ? (r.approved.synthetic ? 'synthetic' : 'approved') : 'pending'}">${r.approved ? (r.approved.synthetic ? chip(`Synthetic fixture v${r.approved.version}`, 'neutral') : chip(`Approved v${r.approved.version}`, 'ok')) : chip('Pending departmental decision', 'warn')}</span>`,
      r.open ? `v${r.open.version} ${e(r.open.status)}` : '—'];
  });
  return drawer({ id: 'rules-title', title: 'Oversight rules OV-1 to OV-10', subtitle: `${v.scope.stateScope} · ${districtName(v.scope.jurisdiction)}`, close: ministryOversightUrl,
    body: '<p class="note">Each value is a proposal until the department issues a decision. A Ministry operator proposes a version, a different reviewer recommends, and a third person with a current authority instrument records the department\'s decision with its order reference, date and issuing authority. Production use of government oversight stays blocked until every rule is decided.</p>' +
      `<form class="filters filters-inline" method="get" action="${ministryOversightRulesUrl}"><label>District <input name="jurisdiction" value="${e(v.scope.jurisdiction)}" pattern="[a-z0-9\\-]{3,64}"></label><button type="submit" class="btn-secondary">Show</button></form>` +
      table({ caption: 'Rules', head: ['Rule', 'Proposed value (in effect where not decided)', 'Rationale', 'Required approver', 'Status', 'Open version'], attrs: 'data-oversight-rules', rows, empty: '' }) });
}
function ruleDrawer(v: RulesView, ruleId: string) {
  const r = v.rules.find(x => x.id === ruleId)!, def = oversightRules.find(x => x.id === ruleId)!, open = r.open;
  const jur = hidden('jurisdiction', v.scope.jurisdiction);
  const cur = { ...(oversightDefaults as unknown as Record<string, unknown>), ...(r.approved?.parameters ?? {}) } as OversightSettings & Record<string, unknown>;
  const propose = !open && v.can.propose ? section('Propose a version', form('/v1/hospitality/rules/propose', 'rule-propose', hidden('rule', ruleId) + jur + textarea('text', 'Rule text as the department should approve it', 'minlength="20" maxlength="1200" required', def.rule) +
    paramFields(ruleId, cur) + input('reason', 'Why this version', 'minlength="5" maxlength="250" required'), 'Propose version')) : '';
  const review = open?.status === 'proposed' && v.can.review ? section('Review', open.proposedBy === v.personId ? '<p>You proposed this version; a different reviewer reviews it.</p>'
    : form('/v1/hospitality/rules/review', 'rule-review', hidden('version', open.id) + select('recommendation', 'Recommendation', [['approve', 'Recommend approval'], ['reject', 'Recommend rejection']]) + input('note', 'Review note', 'minlength="5" maxlength="500" required'), 'Record review')) : '';
  const decide = open?.status === 'reviewed' && v.can.decide ? section('Record the departmental decision', open.proposedBy === v.personId || open.review?.by === v.personId ? '<p>You proposed or reviewed this version; a third person records the decision.</p>'
    : '<p class="note">Enter only a decision the department has actually issued, exactly as in its order.</p>' + form('/v1/hospitality/rules/decide', 'rule-decide', hidden('version', open.id) + select('outcome', 'Department decided', [['approved', 'Approved'], ['rejected', 'Rejected']]) +
      input('orderReference', 'Order reference', 'minlength="3" maxlength="80" required') + input('orderDate', 'Order date', 'type="date" required') + input('authority', 'Issuing authority', 'minlength="3" maxlength="120" required') + input('note', 'Note', 'minlength="5" maxlength="500" required'), 'Record decision')) : '';
  const versions = table({ caption: 'Versions', head: ['Version', 'Status', 'Parameters', 'Proposed', 'Review', 'Decision'], attrs: 'data-rule-versions',
    rows: r.versions.map(x => [String(x.version), `<span data-rule-version="${x.version}:${e(x.status)}${x.synthetic ? ':synthetic' : ''}">${e(x.status)}${x.synthetic ? ' (synthetic)' : ''}</span>`, `<small>${e(JSON.stringify(x.parameters))}</small>`, `${e(x.proposedBy)} · ${e(ist(x.proposedAt))}`,
      x.review ? `${e(x.review.by)}: ${e(x.review.recommendation)}` : '—', x.decision ? `${e(x.decision.outcome)} · ${e(x.decision.orderReference)} (${e(x.decision.orderDate)}) · ${e(x.decision.authority)} · recorded by ${e(x.decision.by)}` : '—']), empty: 'No versions yet.' });
  return drawer({ id: 'rule-title', title: `${ruleId} ${def.title}`, subtitle: r.approved ? `Approved version ${r.approved.version}${r.approved.synthetic ? ' (synthetic fixture, local only)' : ''}` : 'Pending departmental decision', close: ministryOversightRulesUrl + '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction),
    body: `<p><strong>Proposed rule:</strong> ${e(def.rule)}</p><p><strong>Rationale:</strong> ${e(def.rationale)}</p><p><strong>Required approver:</strong> ${e(def.approver)}</p>` + versions + propose + review + decide });
}
