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
export async function oversightTemplePage(h: H, session: string, name: string, [b, c]: (string | undefined)[]): Promise<Routed> {
  const v = await h.oversightViews.board(session);
  const alert = v.module === 'active' ? '' : `<p class="note" data-oversight-module="${e(v.module)}">Government oversight is <strong>${e(v.module.replace('_', ' '))}</strong> for this temple; flags are not raised until the Ministry activates it.</p>`;
  const body = alert + '<div data-oversight-counts>' + countLinks('Flag status', [
    [v.counts.live, 'Live flags', 'red-flags'], [v.counts.open, 'Awaiting your response', 'red-flags'],
    [v.counts.overdueResponse, 'Overdue responses', 'red-flags'], [v.counts.closed, 'Closed flags', 'red-flags']]) + '</div>' +
    section('Red flags', flagTable(v.flags, flagUrl, false), { id: 'red-flags' }) +
    section('Remediation steps', `<p data-remediation-counts>Open <strong>${v.remediation.open}</strong> · reported, awaiting verification <strong>${v.remediation.reported}</strong> · overdue <strong>${v.remediation.overdue}</strong> · verified <strong>${v.remediation.verified}</strong></p>`, { id: 'remediation' }) +
    section('Follow-up visits scheduled', table({ caption: 'Visits', attrs: 'data-oversight-visits', head: ['Visit', 'Flag', 'On'], rows: v.visits.map(x => [e(x.number), e(x.flagNumber), e(x.scheduledOn)]), empty: 'No follow-up visit is scheduled.' }));
  const main = drawer({ id: 'page-title', title: 'Government oversight', subtitle: name, close: '/temple', actions: button(oversightInboxUrl, 'Notifications', 'data-oversight-inbox'), body });
  if (!b) return { main };
  if (b === 'inbox') {
    const n = await h.oversight.inbox(session);
    return { main, drawer: drawer({ id: 'drawer-title', title: 'Oversight notifications', subtitle: `${n.unread} unread`, close: oversightUrl, body: table({ caption: 'Notifications', attrs: 'data-oversight-notifications',
      head: ['When', 'Notice', ''], rows: n.notifications.map(x => [e(ist(x.createdAt)), `<strong>${e(x.title)}</strong><br><small>${e(x.body)}</small>`, x.readAt ? 'Read' : form('/v1/oversight/notifications/read', 'oversight-notification-read', hidden('notification', x.id), 'Mark read', true)]), empty: 'No notifications.' }) }) };
  }
  if (b === 'flags' && c) { const d = await optional(() => h.oversightViews.detail(session, c)); return d ? { main, drawer: flagDrawer(d, name, oversightUrl) } : null; }
  return null;
}

type Detail = Awaited<ReturnType<H['oversightViews']['detail']>>;
function flagDrawer(d: Detail, name: string, closeTo: string) {
  const f = d.flag, ministry = d.viewer === 'ministry';
  const steps = table({ caption: 'Remediation steps', attrs: 'data-flag-steps', head: ['Step', 'What', 'Due', 'Status', ''], rows: d.remediations.map(r => [e(r.number), e(r.text), e(r.dueOn) + (r.status === 'open' && r.dueOn < d.today ? ' ' + chip('Overdue', 'danger') : ''), stat(r.status) + (r.returns.length ? ` <small>returned ${r.returns.length}×</small>` : ''),
    d.can.report && r.status === 'open' ? form('/v1/oversight/remediations/report', 'oversight-step-report', hidden('remediation', r.id) + area('text', 'What was done', 'Describe the work completed'), 'Report done', true) : ''] ), empty: 'No remediation steps.' });
  const visits = table({ caption: 'Follow-up visits', attrs: 'data-flag-visits', head: ['Visit', 'On', 'Status', 'Outcome', ''], rows: d.visits.map(x => [e(x.number), e(x.scheduledOn), stat(x.status), e(x.outcome ?? '—'),
    d.can.record || ministry ? link(ministryVisitUrl(x.id), 'Open', `data-visit="${e(x.number)}"`) : '']), empty: 'No follow-up visit.' });
  const responses = f.responses.length ? `<ol data-flag-responses>${f.responses.map(r => `<li><strong>${e(ist(r.at))}</strong> · ${e(r.role)}: ${e(r.text)}</li>`).join('')}</ol>` : '<p class="empty">No response yet.</p>';
  const returns = f.returns.length ? `<ol data-flag-returns>${f.returns.map(r => `<li>${e(ist(r.at))} · ${e(r.role)}: ${e(r.note)}</li>`).join('')}</ol>` : '';
  const trail = f.escalations.length ? `<ol data-flag-escalations>${f.escalations.map(x => `<li>${e(ist(x.at))}: level ${x.from} → ${x.to} (${e(x.reason.replace('_', ' '))})</li>`).join('')}</ol>` : '<p class="empty">Not escalated.</p>';
  const facts = Object.entries(f.facts).map(([a, b]) => [a.replace(/([A-Z])/g, ' $1').toLowerCase(), e(String(b))] as [string, string]);
  const lineage = d.lineage === null ? '<p class="empty">The evidence chain is not available here.</p>' : table({ caption: 'Evidence', attrs: 'data-flag-lineage', head: ['#', 'When', 'Action', 'Outcome', 'By'],
    rows: d.lineage.map(x => [String(x.seq), e(ist(x.at)), e(x.action), e(x.outcome + (x.reason ? ' · ' + x.reason : '')), e(x.actor)]), empty: 'No events.' });
  const integrity = d.integrity ? `<p data-evidence-integrity="${d.integrity.verified ? 'verified' : 'broken'}">${d.integrity.verified ? chip('Evidence chain verified', 'ok') : chip('Evidence chain broken at #' + d.integrity.brokenAt, 'danger')}</p>` : '';
  const respond = d.can.respond ? section('Respond', `<p class="note">State what was done or will be done. Add one remediation step per line as <code>what | days</code>; each must later be reported and verified by an inspector.</p>` +
    form('/v1/oversight/flags/respond', 'oversight-respond', hidden('flag', f.id) + k('ovr') + area('text', 'Response', 'What was done or will be done') + area('remediation', 'Remediation steps (optional)', 'Repair the leaking roof | 14', false), 'Send response')) : '';
  const actions = ministry && d.can.act ? section('Officer actions',
    form('/v1/oversight/flags/acknowledge', 'oversight-acknowledge', hidden('flag', f.id), 'Acknowledge', true) +
    (d.can.escalate ? form('/v1/oversight/flags/escalate', 'oversight-escalate', hidden('flag', f.id) + input('note', 'Reason for escalating', 'minlength="5" maxlength="300" required'), 'Escalate to the next level', true) : '') +
    (d.can.return ? form('/v1/oversight/flags/return', 'oversight-return', hidden('flag', f.id) + input('note', 'Why the response is returned', 'minlength="5" maxlength="500" required'), 'Return the response', true) : '') +
    form('/v1/oversight/remediations', 'oversight-set-steps', hidden('flag', f.id) + k('ovs') + area('steps', 'Remediation steps (one per line: what | days)', 'Whitewash the wall | 10'), 'Set remediation steps', true) +
    (d.can.schedule ? button(ministryVisitUrl('new') + '?flag=' + encodeURIComponent(f.id), 'Schedule a follow-up visit', `data-schedule-visit`) : '')) : '';
  const close = ministry && d.can.close ? section('Close or dismiss', '<p class="note">Closing needs every remediation step verified and an officer who did not answer the flag, under a current authority instrument.</p>' +
    form('/v1/oversight/flags/close', 'oversight-close', hidden('flag', f.id) + select('outcome', 'Outcome', [['resolved', 'Resolved'], ['dismissed', 'Dismissed (not a problem)']]) + input('note', 'Note', 'minlength="10" maxlength="1000" required'), 'Record closure')) : '';
  return drawer({ id: 'drawer-title', title: `Red flag ${f.number}`, subtitle: `${d.label} · ${name}`, close: closeTo,
    body: kvs([['Status', stat(f.status) + (f.closure ? ` (${e(f.closure.outcome)})` : '') + (f.clearedAt ? ' ' + chip('Condition cleared', 'ok') : '')], ['Severity', sev(f.severity)],
      ...(f.level === undefined ? [] : [['Level', `<span data-flag-level="${f.level}">${e(levelLabels[f.level] ?? String(f.level))}</span>`] as [string, string]]), ['Temple', e(d.temple.name)], ['Record', e(f.subject.number ?? f.subject.kind)],
      ['Detected', e(f.detectedOn) + ` · seen ${f.occurrences}×`], ['Response due', e(f.responseDueOn) + (d.overdueResponse ? ' ' + chip('Overdue', 'danger') : '')], ...(f.closure ? [['Closed', `${e(ist(f.closure.at))} · ${e(f.closure.role)}: ${e(f.closure.note)}`] as [string, string]] : [])]) +
      section('Why it was raised', kvs(facts)) + section('Escalation', trail) + section('Responses', responses + returns) + section('Remediation', steps) + section('Follow-up visits', visits) + respond + actions + close +
      section('Evidence', integrity + lineage) + section('History', history(f.history)) });
}

// ======================== Ministry ========================
type Dash = Awaited<ReturnType<H['oversightViews']['dashboard']>>;
function dashboardBody(v: Dash, can: { scan: boolean }) {
  const d = v.totals, drill = (q: Record<string, string | undefined>) => ministryFlagsUrl(q);
  const tiles = `<div class="tiles" data-oversight-totals>` + ([['Live flags', d.live, { status: 'live' }, 'live'], ['High severity', d.high, { status: 'live', severity: 'high' }, 'high'], ['Awaiting response', d.open, { status: 'open' }, 'open'],
    ['Responded', d.responded, { status: 'responded' }, 'responded'], ['Escalated', d.escalated, { status: 'live', escalated: 'yes' }, 'escalated'], ['Response overdue', d.overdueResponses, { status: 'live', overdue: 'yes' }, 'overdue']] as [string, number, Record<string, string | undefined>, string][])
    .map(([label, n, q, id]) => `<div class="tile"><span>${e(label)}</span> ${countLink(n, drill(q), `data-total="${id}"`)}</div>`).join('') + '</div>';
  const scanForm = can.scan ? form('/v1/oversight/scan', 'oversight-scan', '', 'Scan temples now', true) : '';
  return `<p data-oversight-scope>Scope: <strong>${e(v.scope.jurisdiction ?? 'whole state')}</strong> · temples ${v.totals.temples} (watched ${v.totals.watched}) · all flags ${d.flags} (closed ${d.closed}, dismissed ${d.dismissed})</p>` + tiles + scanForm +
    section('By signal', table({ caption: 'Flags by signal', attrs: 'data-oversight-by-kind', head: ['Signal', 'Live', 'High', 'All time'], numeric: [1, 2, 3], rows: v.byKind.filter(x => x.total).map(x => [e(x.label), countLink(x.live, drill({ kind: x.kind, status: 'live' }), `data-kind="${e(x.kind)}"`), countLink(x.high, drill({ kind: x.kind, status: 'live', severity: 'high' }), `data-kind-high="${e(x.kind)}"`), String(x.total)]), empty: 'No flags yet.' })) +
    section('By level', table({ caption: 'Flags by level', attrs: 'data-oversight-by-level', head: ['Level', 'Live'], numeric: [1], rows: v.byLevel.map(x => [e(x.label), countLink(x.live, drill({ status: 'live', level: String(x.level) }), `data-level="${x.level}"`)]), empty: '' })) +
    section('Age of live flags', table({ caption: 'Aging', head: ['Days open', 'Live'], numeric: [1], attrs: 'data-oversight-aging', rows: v.aging.map(x => [e(x.bucket), countLink(x.live, drill({ status: 'live', age: x.bucket }), `data-age="${e(x.bucket)}"`)]), empty: '' })) +
    (v.byDistrict.length ? section('By district', table({ caption: 'Districts', attrs: 'data-oversight-by-district', head: ['District', 'Temples', 'Watched', 'Live', 'High', 'Escalated'], numeric: [1, 2, 3, 4, 5],
      rows: v.byDistrict.map(x => [e(x.jurisdiction), String(x.temples), String(x.watched), countLink(x.live, drill({ district: x.jurisdiction, status: 'live' }), `data-district="${e(x.jurisdiction)}"`), countLink(x.high, drill({ district: x.jurisdiction, status: 'live', severity: 'high' })), countLink(x.escalated, drill({ district: x.jurisdiction, status: 'live', escalated: 'yes' }))]), empty: '' })) : '') +
    section('By temple', table({ caption: 'Temples', attrs: 'data-oversight-by-temple', head: ['Temple', 'District', 'Watched', 'Live', 'High', 'Top level', 'Awaiting', 'Overdue', 'Steps unverified', 'Visits'], numeric: [3, 4, 5, 6, 7, 8, 9],
      rows: v.byTemple.map(x => [e(x.name), e(x.jurisdiction), x.watched ? 'Yes' : 'No', countLink(x.live, drill({ temple: x.id, status: 'live' }), `data-temple="${e(x.id)}"`), countLink(x.high, drill({ temple: x.id, status: 'live', severity: 'high' })), String(x.topLevel), countLink(x.live - x.responded, drill({ temple: x.id, status: 'open' })), countLink(x.overdueResponses, drill({ temple: x.id, status: 'live', overdue: 'yes' })), String(x.remediationOpen), String(x.visitsScheduled)]), empty: 'No temples in scope.' })) +
    section('Remediation and visits', `<p data-oversight-remediation>Steps open ${v.remediation.open} · reported ${v.remediation.reported} · overdue ${v.remediation.overdue} · verified ${v.remediation.verified}. Visits scheduled ${v.visits.scheduled} · done ${v.visits.done} · missed ${v.visits.missed}.</p>`) +
    section(`Raised in the last ${v.windowDays} days`, table({ caption: 'Trend', head: ['Week starting', 'Raised'], numeric: [1], attrs: 'data-oversight-trend', rows: v.trend.map(x => [e(x.week), countLink(x.raised, drill({ week: x.week }), `data-week="${e(x.week)}"`)]), empty: 'Nothing raised in the window.' }));
}
export async function oversightMinistryPage(h: H, session: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams()): Promise<Routed> {
  const v = await optional(() => h.oversightViews.dashboard(session));
  const mods = await optional(() => h.oversightViews.modules(session));
  const actions = `${button(ministryFlagsUrl(), 'All flags', 'data-oversight-all')}${button(ministryVisitsUrl, 'Follow-up visits', 'data-oversight-visits-link')}${button(ministryExportsUrl, 'Evidence exports', 'data-oversight-exports')}${button(packsUrl, 'Monthly packs and disclosures', 'data-oversight-packs')}${button(ministryOversightRulesUrl, 'Rules OV-1 to OV-10', 'data-oversight-rules')}`;
  const main = v ? drawer({ id: 'page-title', title: 'Government oversight', subtitle: 'Red flags, escalation and follow-up in your scope', close: '/ministry', actions, body: dashboardBody(v, { scan: true }) + (mods ? modulesSection(mods) : '') })
    : drawer({ id: 'page-title', title: 'Government oversight', subtitle: 'Follow-up, exports and rules', close: '/ministry', actions, body: '<p class="note">Your assignment does not include the oversight dashboard; you can use the actions above that your role allows.</p>' + (mods ? modulesSection(mods) : '') });
  if (!b) return { main };
  if (b === 'flags' && !c) {
    const q = Object.fromEntries(flagQueryKeys.map(x => [x, query.get(x) ?? undefined]));
    const l = await h.oversightViews.list(session, q);
    const opt = (name: string, label: string, options: [string, string][], chosen = '') => `<label>${e(label)} <select name="${name}">${options.map(([v, t]) => `<option value="${e(v)}"${v === chosen ? ' selected' : ''}>${e(t)}</option>`).join('')}</select></label>`;
    const filters = `<form class="filters filters-inline" method="get" action="${ministryOversightUrl}/flags" data-oversight-filters>` + opt('status', 'Status', [['', 'Any'], ['live', 'Live'], ...flagStatusLabels as [string, string][]], q.status ?? '') +
      opt('kind', 'Signal', [['', 'Any'], ...flagKindLabels], q.kind ?? '') + opt('severity', 'Severity', [['', 'Any'], ['high', 'High'], ['medium', 'Medium']], q.severity ?? '') +
      (q.temple ? hidden('temple', q.temple) : '') + (q.district ? hidden('district', q.district) : '') + (q.level ? hidden('level', q.level) : '') + (['escalated', 'overdue', 'age', 'week', 'cleared'] as const).map(k => q[k] ? hidden(k, q[k]!) : '').join('') + `<button type="submit" class="btn-secondary">Filter</button></form>`;
    return { main: drawer({ id: 'page-title', title: 'Red flags', subtitle: `${l.total} match${l.total === 1 ? '' : 'es'}${l.truncated ? `, first ${l.limit} shown` : ''}`, close: ministryOversightUrl, body: filters + flagTable(l.flags, ministryFlagUrl, true) }) };
  }
  if (b === 'flags' && c) { const d = await optional(() => h.oversightViews.detail(session, c)); return d ? { main, drawer: flagDrawer(d, d.temple.name, ministryOversightUrl) } : null; }
  if (b === 'visits') return visitsRoute(h, session, main, c, query);
  if (b === 'packs' || b === 'disclosures') return oversightPacksPage(h.oversightPacks, session, [b, c]);
  if (b === 'exports') return exportsRoute(h, session, main, c, v);
  if (b === 'rules') {
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'OV' });
    return !c ? { main, drawer: rulesDrawer(rv) } : rv.rules.some(r => r.id === c) ? { main, drawer: ruleDrawer(rv, c) } : null;
  }
  return null;
}
type Mods = Awaited<ReturnType<H['oversightViews']['modules']>>;
function modulesSection(v: Mods) {
  if (!v.canPropose && !v.canDecide) return '';
  return section('Module enablement (two Ministry people)', table({ caption: 'Government oversight per temple', head: ['Temple', 'State', 'Rules without a departmental decision', 'Change'], attrs: 'data-oversight-modules',
    rows: v.rows.map(x => {
      const ch = x.pendingChange;
      const next = x.module === 'active' ? [['suspended', 'Suspend'], ['retired', 'Retire']] : [['active', 'Activate']];
      const action = ch ? (v.canDecide && ch.proposedBy !== v.personId ? form('/v1/hospitality/module/decide', 'oversight-module-approve', hidden('change', ch.id) + hidden('decision', 'approve') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), `Approve: ${ch.from} → ${ch.to}`)
          : `<span data-module-pending>${e(ch.from)} → ${e(ch.to)} proposed by ${e(ch.proposedBy)}; a different approver with jurisdiction decides</span>`)
        : v.canPropose ? form('/v1/hospitality/module/propose', 'oversight-module-propose', hidden('temple', x.temple.id) + hidden('module', 'oversight') + select('state', 'Change to', next as [string, string][]) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Propose') : '—';
      return [e(x.temple.name), `<span data-oversight-module="${e(x.temple.id)}:${e(x.module)}">${e(x.module)}</span>`, `<small>${x.rulesMissing.length}</small>`, action];
    }), empty: 'No temples in your scope.' }));
}
async function visitsRoute(h: H, session: string, main: Panel, c: string | undefined, query: URLSearchParams): Promise<Routed> {
  if (c === 'new') {
    const flag = query.get('flag') ?? '';
    const ch = await optional(() => h.oversightViews.choices(session, flag));
    if (!ch) return null;
    return { main, drawer: drawer({ id: 'drawer-title', title: 'Schedule a follow-up visit', subtitle: 'An inspector of the district visits and verifies', close: ministryFlagUrl(flag), body: ch.inspectors.length
      ? form('/v1/oversight/visits', 'oversight-visit-new', hidden('flag', flag) + k('ovv') + input('scheduledOn', 'Visit date (YYYY-MM-DD)', 'required pattern="\\d{4}-\\d{2}-\\d{2}"') +
        select('inspector', 'Inspector', ch.inspectors.map(i => [i, i] as [string, string])) + `<fieldset><legend>Steps to verify (leave all unticked for every unverified step)</legend>${ch.steps.map(s => `<label class="inline"><input type="checkbox" name="remediations[]" value="${e(s.id)}"> ${e(s.number)} · ${e(s.status)}</label>`).join(' ')}</fieldset>`, 'Schedule visit')
      : '<p class="empty">No inspector holds the inspection power in this district.</p>' }) };
  }
  if (c) {
    const d = await optional(() => h.oversightViews.visit(session, c));
    if (!d) return null;
    const v = d.visit;
    const body = kvs([['Flag', link(ministryFlagUrl(v.flagId), v.flagNumber)], ['Scheduled', e(v.scheduledOn)], ['Inspector', e(v.inspector)], ['Status', stat(v.status)], ['Outcome', e(v.outcome ?? '—')]]) +
      table({ caption: 'Steps', head: ['Step', 'What', 'Status', 'Due'], rows: d.remediations.map(r => [e(r.number), e(r.text), stat(r.status), e(r.dueOn)]), empty: 'No steps are tied to this visit.' }) +
      (d.can.record ? section('Record the visit', form('/v1/oversight/visits/record', 'oversight-visit-record', hidden('visit', v.id) + select('outcome', 'Outcome', [['satisfactory', 'Satisfactory'], ['partial', 'Partly satisfactory'], ['unsatisfactory', 'Unsatisfactory']]) +
        area('note', 'What you found', 'Findings on the ground') + area('results', 'Result for each step, one per line: step number | verified or returned | note', d.remediations.map(r => `${r.number} | verified | `).join('\n'), d.remediations.length > 0), 'Record visit')) : '') + history(v.history);
    return { main, drawer: drawer({ id: 'drawer-title', title: `Visit ${v.number}`, subtitle: v.flagNumber, close: ministryVisitsUrl, body }) };
  }
  const l = await optional(() => h.oversightViews.myVisits(session));
  return { main, drawer: drawer({ id: 'drawer-title', title: 'Follow-up visits', subtitle: 'Assigned to you', close: ministryOversightUrl, body: l ? table({ caption: 'Visits', attrs: 'data-oversight-my-visits', head: ['Visit', 'Flag', 'Temple', 'On', 'Status'],
    rows: l.visits.map(x => [link(ministryVisitUrl(x.id), x.number, `data-visit="${e(x.number)}"`), e(x.flagNumber), e(x.templeName), e(x.scheduledOn), stat(x.status) + (x.due ? ' ' + chip('Due', 'warn') : '')]), empty: 'No visits are assigned to you.' })
    : '<p class="note">Your assignment has no follow-up visits.</p>' }) };
}
async function exportsRoute(h: H, session: string, main: Panel, c: string | undefined, view: Awaited<ReturnType<H['oversightViews']['dashboard']>> | null): Promise<Routed> {
  const districts = view?.scope.jurisdiction ? [view.scope.jurisdiction] : view?.byDistrict.map(d => d.jurisdiction) ?? [];
  const districtField = districts.length ? select('jurisdiction', 'District', [
    ...(districts.length > 1 ? [['','Choose a district'] as [string,string]] : []),
    ...districts.map((d): [string,string] => [d,d]),
  ]) : input('jurisdiction', 'District (required for state-level officers)', 'pattern="[a-z0-9-]{3,64}"');
  const templeField = view ? '<label>Temple (optional)<select name="filters.temple"><option value="">All temples in this district</option>' +
    view.byTemple.map(t => `<option data-district="${e(t.jurisdiction)}" value="${e(t.id)}">${e(t.name)} · ${e(templeIdentifier(t))}</option>`).join('') +
    '</select></label>' : input('filters.temple', 'Temple reference (optional)', 'pattern="[a-z0-9-]{3,64}"');
  if (c === 'new') return { main, drawer: drawer({ id: 'drawer-title', title: 'Request an evidence export', subtitle: 'Needs approval by a different officer', close: ministryExportsUrl, body:
    '<p class="note">An export names one district and carries record numbers, dates and role titles only. It is generated when you first download it and expires.</p>' + form('/v1/oversight/exports', 'oversight-export-new', k('ovx') +
      select('kind', 'What to export', exportKindLabels) + districtField + input('filters.from', 'Detected from (optional, YYYY-MM-DD)', 'pattern="\\d{4}-\\d{2}-\\d{2}"').replace(' required', '') +
      input('filters.to', 'Detected to (optional)', 'pattern="\\d{4}-\\d{2}-\\d{2}"') + templeField + area('purpose', 'Purpose of the export', 'Why this evidence is needed and who will receive it'), 'Request export') }) };
  if (c) {
    const d = await optional(() => h.oversightExports.detail(session, c));
    if (!d) return null;
    const x = d.export;
    const body = kvs([['Number', e(x.number)], ['Status', stat(x.status)], ['What', e(exportKindLabels.find(([a]) => a === x.exportKind)?.[1] ?? x.exportKind)], ['District', e(x.scopeJurisdiction ?? '')], ['Purpose', e(x.purpose)],
      ['Requested', `${e(ist(x.requestedAt))} · ${e(x.requestedRole)}`], ...(x.decision ? [['Decision', `${e(x.decision.outcome)} · ${e(x.decision.role)} · ${e(x.decision.note)}`] as [string, string]] : []),
      ...(x.expiresAt ? [['Available until', e(ist(x.expiresAt)) + ` · downloads ${x.downloads.length} of ${x.maxDownloads}`] as [string, string]] : []),
      ...(x.generated ? [['Content', `${x.generated.rows} rows${x.generated.truncated ? ' (row limit reached)' : ''} · sha256 <code data-export-sha>${e(x.generated.sha256)}</code>`] as [string, string]] : [])]) +
      (d.can.decide ? section('Decide', form('/v1/oversight/exports/decide', 'oversight-export-decide', hidden('export', x.id) + select('outcome', 'Decision', [['approved', 'Approve'], ['rejected', 'Reject']]) + input('note', 'Note', 'minlength="5" maxlength="500" required'), 'Record decision')) : '') +
      (d.can.download ? `<p><a class="button" data-export-download href="/v1/oversight/exports/download?id=${e(x.id)}" download>Download CSV</a></p>` : '') +
      (d.can.revoke ? form('/v1/oversight/exports/revoke', 'oversight-export-revoke', hidden('export', x.id) + input('note', 'Why it is withdrawn', 'minlength="5" maxlength="300" required'), 'Withdraw export', true) : '') + history(x.history);
    return { main, drawer: drawer({ id: 'drawer-title', title: `Export ${x.number}`, subtitle: d.viewer, close: ministryExportsUrl, body }) };
  }
  const l = await optional(() => h.oversightExports.list(session));
  const rows = (list: NonNullable<typeof l>['mine']) => list.map(x => [link(ministryExportUrl(x.id), x.number, `data-export="${e(x.number)}"`), e(x.exportKind), e(x.scopeJurisdiction ?? ''), stat(x.status), e(ist(x.requestedAt))]);
  return { main, drawer: drawer({ id: 'drawer-title', title: 'Evidence exports', subtitle: 'Controlled, approved, expiring', close: ministryOversightUrl, actions: l?.can.request ? button(ministryExportsUrl + '/new', 'Request an export', 'data-export-new', false) : '',
    body: l ? section('Awaiting your decision', table({ caption: 'Requests to decide', attrs: 'data-exports-awaiting', head: ['Export', 'Kind', 'District', 'Status', 'Requested'], rows: rows(l.awaiting), empty: 'Nothing awaits your decision.' })) +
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
  return drawer({ id: 'rules-title', title: 'Oversight rules OV-1 to OV-10', subtitle: `${v.scope.stateScope} · ${v.scope.jurisdiction}`, close: ministryOversightUrl,
    body: '<p class="note">Each value is a proposal until the department issues a decision. A Ministry operator proposes a version, a different reviewer recommends, and a third person with a current authority instrument records the department\'s decision with its order reference, date and issuing authority. Production use of government oversight stays blocked until every rule is decided.</p>' +
      `<form class="filters filters-inline" method="get" action="${ministryOversightRulesUrl}"><label>District <input name="jurisdiction" value="${e(v.scope.jurisdiction)}" pattern="[a-z0-9-]{3,64}"></label><button type="submit" class="btn-secondary">Show</button></form>` +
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
