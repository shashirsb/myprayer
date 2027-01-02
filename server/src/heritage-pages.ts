import { ministryCascade } from './ministry-line.ts';
import { templeIdentifier } from './temple-profile.ts';
// Jewellery & Heritage (Module 15) screens: the temple register page (items, ritual issues, inspections, discrepancies, insurance cover, loss and
// damage incidents) with right-drawer flows for each, a recipient-only view for priests, and the Ministry page (counts and statuses per temple in
// scope, temple drill-down, module enablement and the JH rules). Every read and action is authorised by src/heritage.ts and src/heritage-ops.ts;
// these pages only decide what to show.
import { AccessError } from './access.ts';
import { drawer as basicDrawer, escapeHtml } from './drawer.ts';
import type { Panel, PanelOptions } from './drawer.ts';
import { rupees } from './fund-policy.ts';
import type { HeritageCoverage, HeritageDiscrepancy, HeritageIncident, HeritageInspection, HeritageIssue, Valuable } from './funds-store.ts';
import { grams, isAuto } from './heritage.ts';
import { conditionLabels, heritageDefaults, heritageKindLabels, heritageRules, incidentKindLabels, intakeSourceLabels, materialLabels, notifyEventLabels } from './heritage-policy.ts';
import type { HeritageSettings } from './heritage-policy.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import { approverRoles, authoriserRoles, holderCards, holders, needHelp, recordCard, dueText, issuePath, issueStops, issueWords, itemWords, nameOf, personByLogin, whoLine, workCard } from './heritage-path.ts';
import type { Directory, IssueForms, Turn, WorkRow } from './heritage-path.ts';
import { personCard, phoneText, roleEmptyCard } from './eticket-path.ts';
import { approverWords, none, registerUrl, outCard, priestPage, todayPage, todoItems } from './heritage-board.ts';
import type { Todo } from './heritage-board.ts';
import { btn, card, dark, job, plural } from './amenities-board.ts';
// A datetime-local value in IST, `hours` from now (pre-filled times; helper tweak B).
const istInput = (hours: number) => new Date(Date.now() + hours * 3_600_000 + 19_800_000).toISOString().slice(0, 16);
import { chip, countLinks, section, table } from './layout.ts';
import type { PilotRules } from './pilot-rules.ts';
import type { RuleSource } from './rituals-policy.ts';
import { districtName } from './district-name.ts';

const e = escapeHtml;
// The executive officer's own requests are approved on the spot; every such decision carries this mark (src/heritage.ts autoPrefix).
const autoChip = (reason?: string) => isAuto(reason) ? ' ' + chip('Auto-approved: own request of the EO', 'warn') : '';
type Routed = { main: Panel; drawer?: Panel; scripts?: string[] } | null;
// Every page of this module is a full page of white cards (the E-tickets and Donations look): a titled block is a card, never a tab or a drawer.
const drawer = (o: PanelOptions) => basicDrawer({ ...o, ...(o.back === undefined && o.close === '/temple/heritage' ? { back: '/temple/heritage', backLabel: 'Today' } : {}),
  body: /^<div class="pa-page"/.test(o.body) ? o.body : `<div class="pa-page" data-am-page="heritage-page">${/class="pa-card/.test(o.body) ? o.body : card('', o.body)}</div>` });
type H = Pick<HospitalityServices, 'heritage' | 'heritageOps'> & { heritage: NonNullable<HospitalityServices['heritage']>; heritageOps: NonNullable<HospitalityServices['heritageOps']> };
type Overview = Awaited<ReturnType<H['heritageOps']['overview']>>;
type ItemView = Awaited<ReturnType<H['heritageOps']['item']>>;
type DetailView = Awaited<ReturnType<H['heritageOps']['detail']>>;
type Choices = Awaited<ReturnType<H['heritageOps']['choices']>>;
type Inbox = Awaited<ReturnType<H['heritageOps']['notifications']>>;
type MinistryView = Awaited<ReturnType<H['heritageOps']['ministryView']>>;
type MinistryTemple = Awaited<ReturnType<H['heritageOps']['ministryTemple']>>;
type RulesView = Awaited<ReturnType<PilotRules['overview']>>;

function need(svc: HospitalityServices): H {
  if (!svc.heritage || !svc.heritageOps) throw new AccessError(404, 'not_found');
  return { heritage: svc.heritage, heritageOps: svc.heritageOps };
}
export const heritageUrl = '/temple/heritage';
export const newIntakeUrl = heritageUrl + '/new';
export const heritageItemUrl = (id: string) => heritageUrl + '/items/' + encodeURIComponent(id);
export const heritageIssueUrl = (id: string) => heritageUrl + '/issues/' + encodeURIComponent(id);
export const heritageInspectionUrl = (id: string) => heritageUrl + '/inspections/' + encodeURIComponent(id);
export const newInspectionUrl = heritageUrl + '/inspections/new';
export const heritageDiscrepancyUrl = (id: string) => heritageUrl + '/discrepancies/' + encodeURIComponent(id);
export const heritageCoverageUrl = (id: string) => heritageUrl + '/coverages/' + encodeURIComponent(id);
export const newCoverageUrl = heritageUrl + '/coverages/new';
export const heritageIncidentUrl = (id: string) => heritageUrl + '/incidents/' + encodeURIComponent(id);
export const heritageInboxUrl = heritageUrl + '/notifications';
export const ministryHeritageUrl = '/ministry/heritage';
export const ministryHeritageTempleUrl = (id: string) => ministryHeritageUrl + '/temples/' + encodeURIComponent(id);
export const ministryHeritageRulesUrl = ministryHeritageUrl + '/rules';
export const ministryHeritageRuleUrl = (id: string, jurisdiction?: string) => ministryHeritageRulesUrl + '/' + encodeURIComponent(id) + (jurisdiction ? '?jurisdiction=' + encodeURIComponent(jurisdiction) : '');

const label = (pairs: [string, string][], v: string) => pairs.find(([x]) => x === v)?.[1] ?? v;
const words = (s: string) => s.replace(/[_-]/g, ' ');
const textarea = (name: string, text: string, attrs = '', value = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs}>${e(value)}</textarea></label>`;
const statusChip = (s: string) => ['in_custody', 'issued', 'countersigned', 'closed', 'bound', 'approved', 'returned', 'recovered', 'repaired'].includes(s) ? chip(words(s), 'ok')
  : ['lost', 'written_off', 'rejected', 'damaged'].includes(s) ? chip(words(s), 'danger') : chip(words(s), 'warn');
const insuranceChip = (s: string) => s === 'covered' ? chip('Covered', 'ok') : s === 'renewal_due' ? chip('Renewal due', 'warn') : s === 'expired' ? chip('Cover expired', 'danger') : s === 'uninsured' ? chip('Uninsured', 'danger') : chip('Not required', 'neutral');
const money = (m?: number) => m === undefined ? '—' : rupees(m);
const kv = (rows: [string, string][]) => `<dl class="facts">${rows.filter(([, v]) => v !== '').map(([k, v]) => `<dt>${e(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
const ruleChip = (s?: RuleSource) => !s || s.state === 'demo-default' ? chip('Demo default (not approved)', 'warn') : s.state === 'approved-synthetic-fixture' ? chip(`Synthetic fixture v${s.version}`, 'neutral') : chip(`Approved v${s.version}`, 'ok');
const rulesNote = (sources: Record<string, RuleSource>, ready: boolean) => `<details class="note" data-heritage-rules-note><summary>${ready ? 'All JH rules have departmental decisions' : 'Demo defaults awaiting departmental decisions (JH-1 to JH-10)'}</summary><ul>${
  heritageRules.map(r => `<li><strong>${e(r.id)}</strong> ${e(r.title)} ${ruleChip(sources[r.id])}</li>`).join('')}</ul></details>`;
function trail(events: ItemView['events']) {
  if (!events) return '';
  return section('Audit trail and lineage (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-heritage-events',
    rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
      x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
}
const back = (url = heritageUrl) => url;
// Pre-filled reason for the authoriser (helper tweak B in the redesign; editable, same length rules).
export const AUTHORISE_REASON = 'Checked the ritual, the ornament and the time it is out. Authorised.';

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Temple: the register page
function itemNeedsAttention(item: Overview['items'][number], view: Overview) {
  if (['disposed', 'written_off'].includes(item.status)) return false;
  return ['awaiting_custody', 'transfer_pending', 'disposal_pending', 'lost'].includes(item.status) ||
    !!item.pendingRevaluation || !!item.openIncident || !item.valuation || !item.custodian ||
    !!item.inspectionDue || !!item.revaluationDue ||
    ['expired', 'renewal_due', 'uninsured'].includes(view.insurance[item.id]?.state ?? '');
}
function issueNeedsAttention(issue: Overview['issues'][number]) {
  return ['requested', 'authorised', 'handed_over', 'return_offered', 'lost'].includes(issue.status) ||
    (issue.status === 'issued' && !!issue.overdueAt);
}
// ---------------------------------------------------------------------------------------------------------------------------------------------
// Temple: Today (or My work), then one short page per job. Every page is a full page of cards; the forms are the ones the record pages hold.
const valueForm = (id: string, hasValue: boolean) => form('/v1/heritage/valuation', 'heritage-value', hidden('valuable', id) + input('value', 'Value (₹)', 'required inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"') + input('basis', 'Basis (assay report, market rate, appraisal)', 'required minlength="5" maxlength="200"'), hasValue ? 'Record revaluation' : 'Record value');
const revaluationForm = (id: string) => form('/v1/heritage/revaluation/decide', 'heritage-revaluation-decide', hidden('valuable', id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Record decision');
function rowsOf(v: Overview, dir?: Directory) {
  const byId = new Map(v.items.map(x => [x.id, x]));
  const items = v.items.map(x => [`<a href="${e(heritageItemUrl(x.id))}" data-heritage-item="${e(x.registerNumber ?? x.id)}"><strong>${e(x.description)}</strong></a><br><small>${e(x.registerNumber ?? '(unnumbered)')} · ${e(label(heritageKindLabels, x.heritage?.kind ?? '') === '' ? x.category : label(heritageKindLabels, x.heritage?.kind ?? x.category))}${x.condition ? ' · ' + e(label(conditionLabels, x.condition)) : ''} · ${x.valuation ? e(money(x.valuation.valueMinor)) : 'not valued'}</small>`,
    `<span data-tab-attention="${itemNeedsAttention(x, v)}" data-heritage-status="${e(x.registerNumber ?? x.id)}:${x.status}">${e(itemWords[x.status] ?? words(x.status))}</span>${x.pendingRevaluation ? ' ' + chip('Revaluation waiting', 'warn') : ''}${x.openIncident ? ' ' + chip(words(x.openIncident.kind), 'danger') : ''}${x.valuation ? '' : ' ' + chip('Not valued', 'warn')}`,
    x.custodian ? e(nameOf(dir, x.custodian)) : '—',
    `<span data-heritage-cover="${e(x.registerNumber ?? x.id)}:${e(v.insurance[x.id]?.state ?? 'not_required')}">${insuranceChip(v.insurance[x.id]?.state ?? 'not_required')}</span>${x.inspectionDue ? ' ' + chip('Inspection due', 'warn') : ''}${x.revaluationDue ? ' ' + chip('Revaluation due', 'warn') : ''}`]);
  const issues = v.issues.map(i => [`<a href="${e(heritageIssueUrl(i.id))}" data-heritage-issue="${e(i.number)}">${e(byId.get(i.valuableId)?.description ?? i.number)}</a><br><small>${e(i.number)} · ${e(i.registerNumber)}</small>`, e(i.occasion), e(nameOf(dir, i.recipient)), e(ist(i.dueBack)) + (i.overdueAt ? ' ' + chip('Overdue', 'danger') : ''), `<span data-tab-attention="${issueNeedsAttention(i)}" data-issue-status="${e(i.number)}:${i.status}">${statusChip(i.status)}</span>`]);
  const insp = v.inspections.map(i => [`<a href="${e(heritageInspectionUrl(i.id))}" data-heritage-inspection="${e(i.number)}">${e(i.number)}</a>`, e(nameOf(dir, i.inspector)), `${i.lines.filter(l => l.outcome).length} of ${i.lines.length} recorded`, `<span data-tab-attention="${i.status !== 'countersigned'}" data-inspection-status="${e(i.number)}:${i.status}">${statusChip(i.status)}</span>`]);
  const disc = v.discrepancies.map(d => [`<a href="${e(heritageDiscrepancyUrl(d.id))}" data-heritage-discrepancy="${e(d.number)}">${e(byId.get(d.valuableId)?.description ?? d.number)}</a><br><small>${e(d.number)} · ${e(d.registerNumber)}</small>`, e(words(d.kind)), e(nameOf(dir, d.owner)), `${e(d.dueDay)}${d.escalation ? ' ' + chip('Escalated: ' + d.escalation, 'danger') : ''}`, `<span data-tab-attention="${d.status !== 'closed'}" data-discrepancy-status="${e(d.number)}:${d.status}">${statusChip(d.status)}</span>`]);
  const cov = v.coverages.map(c => [`<a href="${e(heritageCoverageUrl(c.id))}" data-heritage-coverage="${e(c.number)}">${e(c.number)}</a>`, e(c.insurerName), `${e(c.startDay)} to ${e(c.endDay)}`, e(money(c.sumInsuredMinor)) + (v.underInsured.includes(c.id) ? ' ' + chip('Under-insured', 'warn') : ''),
    `<span data-tab-attention="${['proposed','approved'].includes(c.status) || (c.status === 'bound' && (v.underInsured.includes(c.id) || c.endDay < v.today))}" data-coverage-status="${e(c.number)}:${c.status}">${statusChip(c.status)}</span>`]);
  const inc = v.incidents.map(i => [`<a href="${e(heritageIncidentUrl(i.id))}" data-heritage-incident="${e(i.number)}">${e(byId.get(i.valuableId)?.description ?? i.number)}</a><br><small>${e(i.number)} · ${e(i.registerNumber)}</small>`, e(words(i.kind)) + (i.lateReport ? ' ' + chip('Late report', 'warn') : ''), e(ist(i.reportedAt)), `<span data-tab-attention="${!['closed','written_off'].includes(i.status)}" data-incident-status="${e(i.number)}:${i.status}">${statusChip(i.status)}</span>`]);
  return { items, issues, insp, disc, cov, inc };
}
const t = (caption: string, head: string[], attrs: string, rows: string[][], empty: string) => table({ caption, head, attrs, rows, empty });
const todosOf = (v: Overview, dir: Directory | undefined, kinds: string[]) => todoItems(v, dir).filter(x => kinds.includes(x.kind));
const todoCard = (title: string, rows: Todo[], empty: string) => card(title, rows.length ? rows.map(x => job(x.title, x.detail, x.decide ? `<span class="am-two-btn">${dark(x.decide[0], x.href)}${btn(x.decide[1], x.href)}</span>` : x.urgent ? dark(x.action, x.href) : btn(x.action, x.href), `data-wait="${e(x.kind)}" data-heritage-work="${e(x.attr)}"${x.urgent ? ' data-urgent' : ''}${x.decide ? ' data-decide' : ''}`)).join('') : none(empty), 'data-pa="work"');
const inactive = (v: Overview) => v.moduleState === 'active' ? '' : card('', `<p class="note" data-heritage-module="${e(v.moduleState)}">Jewellery and heritage is <strong>${e(v.moduleState.replace('_', ' '))}</strong> for this temple: the register can be read, but nothing can be recorded until the Ministry activates the module.</p>`);
const page = (kind: string, inner: string) => `<div class="pa-page" data-am-page="heritage-${kind}">${inner}</div>`;
const head = (title: string, subtitle: string, body: string, actions?: string) => drawer({ id: 'page-title', title, subtitle, close: '/temple', back: heritageUrl, backLabel: 'Today', ...(actions ? { actions } : {}), body });

function homePage(v: Overview, templeName: string, dir: Directory | undefined, board: boolean) {
  if (v.mode === 'recipient') return drawer({ id: 'page-title', title: 'Ornaments with you', subtitle: `${templeName} · ${v.today}`, close: '/temple', back: '/temple', backLabel: 'Overview', actions: btn('Messages', heritageInboxUrl, false, 'data-heritage-inbox'), body: priestPage(v, dir) });
  return drawer({ id: 'page-title', title: board ? 'Jewellery and heritage today' : 'My work in jewellery and heritage', subtitle: `${templeName} · ${v.today}`, close: '/temple', back: '/temple', backLabel: 'Overview', body: todayPage(v, dir, board) });
}
function registerListPage(v: Overview, templeName: string, dir?: Directory) {
  const r = rowsOf(v, dir);
  const buttons = `<p class="pa-actions">${v.can.intake ? btn('Record a new ornament', newIntakeUrl, true, 'data-new-intake') : ''}${btn('Messages', heritageInboxUrl, false, 'data-heritage-inbox')}</p>`;
  return head('Ornaments', `${templeName} · ${v.items.length} in the register`, page('register', inactive(v) + card('Register', buttons + t('Register', ['Ornament', 'Where it is', 'Custodian', 'Cover and checks'], 'data-heritage-items', r.items, 'No items in the register yet. Record a new ornament to add the first one.'), 'data-pa="register" id="register"')));
}
// Valuation: the first value, a new value that waits for approval, values that are due, and every value ever recorded.
function valuationPage(v: Overview, templeName: string, dir?: Directory) {
  const me = v.personId, pending = new Set(v.pendingDecisions);
  const live = v.items.filter(x => !['disposed', 'written_off'].includes(x.status));
  const may = (x: Overview['items'][number]) => v.can.value && !x.pendingRevaluation && x.custodian !== me && x.recordedBy !== me;
  const first = live.filter(x => x.status === 'in_custody' && !x.valuation);
  const wait = live.filter(x => x.pendingRevaluation);
  const due = live.filter(x => x.revaluationDue && !x.pendingRevaluation);
  const line = (x: Overview['items'][number], extra: string) => job(x.description, `${x.registerNumber ?? ''} · ${x.valuation ? 'now ' + money(x.valuation.valueMinor) : 'not valued'} · held by ${nameOf(dir, x.custodian) || 'nobody yet'}`, `<a class="button btn-secondary" href="${e(heritageItemUrl(x.id))}">Open</a>`) + extra;
  const shown = (xs: typeof live) => xs.slice(0, 8).map(x => line(x, may(x) ? `<div class="pa-inline" data-heritage-turn="value">${valueForm(x.id, !!x.valuation)}</div>` : `<p class="pa-lead">${x.custodian === me || x.recordedBy === me ? 'You hold or recorded this, so someone else values it.' : v.can.value ? '' : 'The valuer records the value.'}</p>`)).join('') + (xs.length > 8 ? `<p class="pa-lead">${xs.length - 8} more are in the register.</p>` : '');
  const pend = wait.map(x => { const p = x.valuations?.findLast(y => y.status === 'pending');
    return job(x.description, `New value ${money(p?.valueMinor)}${x.valuation ? ` (now ${money(x.valuation.valueMinor)})` : ''} · “${p?.basis ?? ''}” · proposed by ${nameOf(dir, p?.by)}`, `<a class="button btn-secondary" href="${e(heritageItemUrl(x.id))}">Open</a>`) +
      (pending.has(x.id) ? `<div class="pa-inline" data-heritage-turn="revaluation">${revaluationForm(x.id)}</div>` : `<p class="pa-lead">Waiting for ${approverWords(dir, approverRoles(dir?.eoFinal), [me, x.custodian, x.recordedBy, p?.by])} to approve it.</p>`); }).join('');
  const history = v.items.flatMap(x => (x.valuations ?? (x.valuation ? [{ ...x.valuation, kind: 'initial' as const, status: 'applied' as const }] : [])).map(y => ({ x, y }))).sort((a, b) => b.y.at.localeCompare(a.y.at));
  const hist = t('Every value recorded', ['Ornament', 'When', 'Value', 'Basis', 'Status'], 'data-valuation-history', history.slice(0, 40).map(({ x, y }) => [`<a href="${e(heritageItemUrl(x.id))}">${e(x.description)}</a>`, e(ist(y.at)),
    e(money(y.valueMinor)) + (y.previousMinor !== undefined ? `<br><small>was ${e(money(y.previousMinor))}, ${((y.changePermille ?? 0) / 10).toFixed(1)}% change</small>` : ''), e(y.basis) + `<br><small>${e(nameOf(dir, y.by))}</small>`, `<span data-valuation-status="${y.kind}:${y.status}">${statusChip(y.status)}</span>`]), 'No value has been recorded yet.');
  return head('Valuation', `${templeName} · what each ornament is worth`, page('valuation', inactive(v) +
    card(`Waiting for a first value (${first.length})`, first.length ? shown(first) : none('Every ornament in custody has a value.'), 'data-pa="first"') +
    card(`New values waiting for approval (${wait.length})`, wait.length ? pend : none('No new value is waiting.'), 'data-pa="pending"') +
    card(`Due for a new value (${due.length})`, due.length ? shown(due) : none(`Every value is newer than ${v.settings.revaluationIntervalMonths} months.`), 'data-pa="due"') +
    card('Valuation history', hist, 'data-pa="history"')));
}
// Rituals: asking for an ornament, authorising, handing over, the priest's confirmation, and the return.
function ritualsPage(v: Overview, templeName: string, dir?: Directory) {
  const r = rowsOf(v, dir);
  const ready = v.items.filter(x => x.status === 'in_custody' && !x.openIncident && x.condition !== 'damaged');
  const give = v.can.requestIssue ? card('Give an ornament for a ritual', `<p class="pa-lead">Choose the ornament. Its page has the short form: the priest, the occasion and the times. Someone else authorises it, then the custodian hands it to the priest.</p>` +
    (ready.length ? ready.slice(0, 12).map(x => job(x.description, `${x.registerNumber ?? ''} · ${x.valuation ? money(x.valuation.valueMinor) : 'not valued'} · held by ${nameOf(dir, x.custodian)}`, btn('Give for a ritual', heritageItemUrl(x.id)), 'data-heritage-give')).join('') : none('No ornament is in the strongroom and ready to give.')), 'data-pa="give"') : '';
  return head('Rituals: giving and getting back', `${templeName} · ornaments that leave the strongroom for a ritual`, page('rituals', inactive(v) +
    todoCard('Waiting on you', todosOf(v, dir, ['authorise', 'handover', 'receive', 'overdue']), 'Nothing about a ritual waits on you.') + outCard(v, dir) + give +
    card('All ritual issues', t('Ritual issues', ['Ornament', 'Occasion', 'Priest', 'Due back', 'Status'], 'data-heritage-issues', r.issues, 'No issues.'), 'data-pa="issues" id="issues"')));
}
function inspectionsPage(v: Overview, templeName: string, dir?: Directory) {
  const r = rowsOf(v, dir);
  const due = v.items.filter(x => x.inspectionDue && !['disposed', 'written_off'].includes(x.status));
  const start = v.can.inspect ? `<p class="pa-actions">${btn('Start an inspection', newInspectionUrl, true, 'data-new-inspection')}</p>` : '';
  return head('Inspections', `${templeName} · every ornament is checked at least every ${v.settings.inspectionIntervalDays} days`, page('inspections', inactive(v) +
    todoCard('Waiting on you', todosOf(v, dir, ['inspection', 'countersign', 'inspect-due']), 'No inspection waits on you.') +
    card('Due for inspection', (due.length ? `<p class="pa-lead">${plural(due.length, 'ornament')} not checked in the last ${v.settings.inspectionIntervalDays} days.</p><ul>${due.slice(0, 12).map(x => `<li><a href="${e(heritageItemUrl(x.id))}">${e(x.description)}</a> <small>${e(x.registerNumber ?? '')}</small></li>`).join('')}</ul>` : none('Every ornament has been inspected in time.')) + start, 'data-pa="due"') +
    card('All inspections', t('Inventory and condition inspections', ['Inspection', 'Inspector', 'Lines', 'Status'], 'data-heritage-inspections', r.insp, 'No inspections yet.'), 'data-pa="inspections" id="inspections"')));
}
function insurancePage(v: Overview, templeName: string, dir?: Directory) {
  const r = rowsOf(v, dir);
  const propose = v.can.insure ? `<p class="pa-actions">${btn('Propose insurance cover', newCoverageUrl, true, 'data-new-coverage')}</p>` : '';
  const live = v.items.filter(x => x.valuation && !['disposed', 'written_off'].includes(x.status));
  const state = (x: typeof live[number]) => v.insurance[x.id]?.state ?? 'not_required';
  const bare = live.filter(x => ['uninsured', 'expired', 'renewal_due'].includes(state(x)));
  return head('Insurance', `${templeName} · cover for the ornaments (simulated insurer)`, page('insurance', inactive(v) +
    todoCard('Waiting on you', todosOf(v, dir, ['cover', 'bind', 'cover-needed']), 'No insurance decision waits on you.') +
    card('Ornaments without cover or with cover ending', (bare.length ? t('Cover that needs attention', ['Ornament', 'Value', 'Cover'], 'data-heritage-cover-gaps', bare.map(x => [`<a href="${e(heritageItemUrl(x.id))}">${e(x.description)}</a>`, e(money(x.valuation?.valueMinor)), insuranceChip(state(x))]), '') : none('Every valued ornament that needs cover has it.')) + propose, 'data-pa="gaps"') +
    card('All cover', t('Insurance cover (simulated insurer)', ['Cover', 'Insurer', 'Period', 'Sum insured', 'Status'], 'data-heritage-coverages', r.cov, 'No cover recorded.'), 'data-pa="cover" id="insurance-cover"')));
}
function incidentsPage(v: Overview, templeName: string, dir?: Directory) {
  const r = rowsOf(v, dir);
  return head('Problems: discrepancies, loss and damage', `${templeName} · what did not match, and what was lost, stolen or damaged`, page('incidents', inactive(v) +
    todoCard('Waiting on you', todosOf(v, dir, ['discrepancy', 'discrepancy-decide', 'incident-close', 'incident']), 'No discrepancy or report waits on you.') +
    card('Discrepancies', t('Discrepancies', ['Ornament', 'Kind', 'Answers', 'Response due', 'Status'], 'data-heritage-discrepancies', r.disc, 'No discrepancies.'), 'data-pa="discrepancies" id="discrepancies"') +
    card('Loss, theft and damage', `<p class="pa-lead">To report one, open the ornament in the <a href="${e(registerUrl)}">register</a> and choose Report loss, theft or damage.</p>` + t('Loss, theft and damage incidents', ['Ornament', 'Kind', 'Reported', 'Status'], 'data-heritage-incidents', r.inc, 'No incidents.'), 'data-pa="incidents" id="loss-and-damage"')));
}
function historyPage(v: Overview, templeName: string, dir?: Directory) {
  const byId = new Map(v.items.map(x => [x.id, x]));
  const done = v.issues.filter(i => ['returned', 'rejected', 'cancelled', 'lost'].includes(i.status));
  const closed = [...v.discrepancies.filter(d => d.status === 'closed').map(d => [`<a href="${e(heritageDiscrepancyUrl(d.id))}">${e(byId.get(d.valuableId)?.description ?? d.number)}</a>`, 'Discrepancy: ' + e(words(d.kind)), e(d.closure ? nameOf(dir, d.closure.by) : '')]),
    ...v.incidents.filter(i => !i.open).map(i => [`<a href="${e(heritageIncidentUrl(i.id))}">${e(byId.get(i.valuableId)?.description ?? i.number)}</a>`, 'Report: ' + e(words(i.kind)) + (i.closure ? ' · ' + e(words(i.closure.outcome)) : ''), e(i.closure ? nameOf(dir, i.closure.by) : '')])];
  const about = '<details class="path-more hx-about"><summary>About this register and its rules</summary><div class="path-more-body"><p>The temple\'s register of jewellery, ornaments and heritage items: intake and custody (the same register as hundi finds), valuation history, authorised ritual issue and return, periodic inspections, insurance cover and loss or damage incidents. Every change names who did it, and the person who approves is never the person who asked.</p>' + rulesNote(v.sources, v.productionReady) + '</div></details>';
  return head('History and records', `${templeName} · what is finished, and where the older records are`, page('history', inactive(v) +
    card('Records and messages', `<p class="pa-actions">${btn('Messages', heritageInboxUrl, false, 'data-heritage-inbox')}<a class="button btn-secondary" href="/temple/heritage-records" data-heritage-records>Appraisals, imports and archives</a></p>`, 'data-pa="records"') +
    card('Finished ritual issues', t('Finished ritual issues', ['Ornament', 'Occasion', 'Priest', 'Result'], 'data-heritage-issue-history', done.map(i => [`<a href="${e(heritageIssueUrl(i.id))}">${e(byId.get(i.valuableId)?.description ?? i.number)}</a><br><small>${e(i.number)}</small>`, e(i.occasion), e(nameOf(dir, i.recipient)), e(issueWords[i.status] ?? words(i.status))]), 'No finished issues yet.'), 'data-pa="finished"') +
    card('Closed discrepancies and reports', t('Closed discrepancies and reports', ['Ornament', 'What', 'Closed by'], 'data-heritage-closed', closed, 'Nothing has been closed yet.'), 'data-pa="closed"') + card('', about)));
}

function intakeDrawer(v: Overview, dir?: Directory) {
  const s = v.settings;
  const body = !v.can.intake ? '<p>Intake is recorded by an asset custodian.</p>' : form('/v1/heritage/intake', 'heritage-intake', hidden('requestKey', key('jhi')) +
    select('source', 'Source', intakeSourceLabels) + input('reference', 'Source reference (gift receipt or deed, register page, or transfer order)', 'required minlength="3" maxlength="64"') +
    select('kind', 'Kind', heritageKindLabels.filter(([k]) => s.intakeKinds.includes(k))) + select('material', 'Material', materialLabels) +
    input('nameEn', 'Name in English (optional)', 'maxlength="120" data-name-en') + input('nameKn', 'Name in Kannada (optional)', 'maxlength="120" lang="kn" data-name-kn') +
    input('description', 'Description', 'required minlength="5" maxlength="200"') + input('dimensions', 'Dimensions, for example 24 cm high (optional)', 'maxlength="120"') + input('acquiredOn', 'Date received or acquired (optional)', 'type="date"') + input('quantity', 'Quantity', 'inputmode="numeric" pattern="\\d{1,3}" value="1"') +
    input('weight', `Weight in grams${s.weightRequired ? ' (required for metals, gems and coins; leave blank for manuscripts, documents, stone, wood and textiles)' : ''}`, `inputmode="decimal" pattern="\\d{1,6}(\\.\\d{1,3})?"`) +
    input('purity', 'Purity or hallmark (optional)', 'maxlength="40"') + input('deity', 'Deity or shrine (optional)', 'maxlength="80"') +
    filePicker(s.evidenceRefRequired) + input('evidenceRef', 'Register page or other reference (optional)', 'maxlength="64"') +
    `<label class="pa-check"><input type="checkbox" name="photographyRestricted" value="on" data-photography-restricted> Photography of this item is restricted (religious or custom); documents only</label>` +
    select('condition', 'Condition', conditionLabels) + input('assetNumber', 'Linked asset number (optional)', 'maxlength="64"') +
    '<p class="consequence">The item gets its register number now and waits for a different asset custodian to take it into custody; nothing else can happen to it first.</p>', 'Record intake');
  // Who takes it into custody next (a different asset custodian). With nobody else in the role, say so before the custodian fills the form.
  const next = holders(dir, ['asset-custodian'], [v.personId]);
  const admin = holders(dir, ['access-administrator'], [v.personId])[0];
  const after = !v.can.intake || !dir ? '' : next.length ? `<div class="path-who"><b>Next, takes it into custody</b><div class="person-grid">${next.slice(0, 2).map(h => personCard(h.p, h.role)).join('')}</div></div>`
    : `<p class="path-wait" data-heritage-no-second-custodian><b>Before you start</b> Nobody else holds the asset custodian role here, so nobody can take a new item into custody yet. ${admin ? `Ask ${e(admin.p.name)}${admin.p.phone ? ' (' + e(phoneText(admin.p.phone)) + ')' : ''}, the access administrator, to add a second custodian.` : 'Ask the access administrator to add a second custodian.'}</p>`;
  return drawer({ id: 'heritage-intake-title', title: 'Record a new ornament', subtitle: 'A gift, old inventory or a transfer from another temple', close: heritageUrl,
    body: `<section class="eticket-path heritage-path hx-item"><p class="hx-lead">Fill in what is written on the gift receipt or old register, weigh it, and add a photo of it. Fields marked required must be filled.</p>${after}<div class="path-act">${body}</div></section>` });
}

// Photos and documents of an ornament: the picker in the intake form and the item drawer (assets/staff/drawer.js uploads the chosen files
// before the form is sent, then names them in evidenceFiles), and the files already attached to an item.
export const heritageFileUrl = (id: string) => `/temple/heritage-records/evidence/${encodeURIComponent(id)}/file`;
function filePicker(required: boolean, valuable?: string) {
  return `<fieldset class="receipt-image hx-files" data-hx-files${required ? ' data-required' : ''}${valuable ? ` data-valuable="${e(valuable)}"` : ''}>` +
    `<legend>${valuable ? 'Add a photo or document' : `Photo or document of the ornament${required ? ' (required)' : ''}`}</legend>` +
    (valuable ? '' : '<p>At least one: a clear photo of the ornament and, if you have it, the gift deed or old register page (photo or PDF).</p>') +
    `<div class="image-actions"><label class="btn file-pick">Take photo<input type="file" accept="image/*" capture="environment" data-hx-file></label>` +
    `<label class="btn btn-secondary file-pick">Choose photo or PDF from files<input type="file" accept="image/jpeg,image/png,image/*,application/pdf" multiple data-hx-file></label></div>` +
    `<ul class="hx-chosen" data-hx-chosen aria-live="polite"><li class="note" data-hx-none>Nothing added yet.</li></ul>` +
    `<p class="note">JPEG, PNG or PDF, up to 5 MB each, at most 4 files. Location and camera details are removed from photos.</p>` +
    `<p role="alert" data-hx-error></p>${valuable ? '' : '<input type="hidden" name="evidenceFiles" value="" data-hx-ids>'}</fieldset>`;
}
type FileView = ItemView['files'][number];
function fileList(files: FileView[], dir?: Directory) {
  if (!files.length) return '<p class="note" data-item-files="0">No photo or document yet.</p>';
  return `<ul class="hx-files-list" data-item-files="${files.length}">${files.map(f => `<li data-item-file="${e(f.id)}">` + (f.contentType === 'application/pdf'
    ? `<a class="hx-pdf" href="${e(heritageFileUrl(f.id))}" download="${e(f.name)}"><span aria-hidden="true">PDF</span>${e(f.name)}</a>`
    : `<a href="${e(heritageFileUrl(f.id))}" target="_blank" rel="noopener"><img src="${e(heritageFileUrl(f.id))}" alt="${e('Photo: ' + f.name)}" width="${f.width ?? 160}" height="${f.height ?? 120}" loading="lazy"></a>`) +
    `<small>${e(nameOf(dir, f.uploadedBy))} · ${e(ist(f.uploadedAt))}</small></li>`).join('')}</ul>`;
}
function filesSection(d: ItemView, dir?: Directory) {
  const add = d.can.addFile ? `<form class="hx-add-file" data-hx-add action="/v1/heritage/evidence">${filePicker(false, d.valuable.id)}<button type="submit">Upload</button></form>` : '';
  return `<section class="hx-photos" data-heritage-files><h3>Photos and documents</h3>${fileList(d.files, dir)}${add}</section>`;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Item drawer
const valuationTable = (v: Valuable) => table({ caption: 'Valuation history', head: ['When', 'Value', 'Basis', 'By', 'Status'], numeric: [1], attrs: 'data-valuation-history',
  rows: (v.valuations ?? (v.valuation ? [{ ...v.valuation, kind: 'initial' as const, status: 'applied' as const }] : [])).map(x => [e(ist(x.at)), e(money(x.valueMinor)) + (x.previousMinor !== undefined ? `<br><small>was ${e(money(x.previousMinor))}, ${((x.changePermille ?? 0) / 10).toFixed(1)}% change</small>` : ''),
    e(x.basis), e(x.by), `<span data-valuation-status="${x.kind}:${x.status}">${statusChip(x.status)}</span>${'decidedBy' in x && x.decidedBy ? '<br><small>decided by ' + e(x.decidedBy) + '</small>' : ''}`]), empty: 'Not valued yet.' });
function itemDrawer(d: ItemView, c: Choices | null, dir?: Directory) {
  const v = d.valuable, k = d.can, s = d.settings;
  const facts = kv([['Register number', e(v.registerNumber ?? v.id)], ['Status', `<span data-item-status="${v.status}">${statusChip(v.status)}</span>`], ['Hold', v.hold ? holdChip(v.hold.kind) + ' ' + e(v.hold.reason) : 'None'], ['Temporary custody', v.tempCustody ? `until ${e(v.tempCustody.until)} (original custodian ${e(nameOf(dir, v.tempCustody.from))})` : 'No'], ['Name', e(v.heritage?.nameEn ?? '—') + (v.heritage?.nameKn ? ` <span lang="kn" data-name-kn>${e(v.heritage.nameKn)}</span>` : '')], ['Description', e(v.description)], ['Dimensions', e(v.heritage?.dimensions ?? 'Not recorded')], ['Acquired', e(v.heritage?.acquiredOn ?? 'Not recorded')], ['Photography', v.heritage?.photographyRestricted ? 'Restricted' : 'Allowed'], ['Kind', e(label(heritageKindLabels, v.heritage?.kind ?? v.category))],
    ['Material', v.heritage ? e(label(materialLabels, v.heritage.material)) : ''], ['Quantity', String(v.quantity)], ['Weight', v.weightMilligrams === undefined ? 'Not recorded' : e(grams(v.weightMilligrams))], ['Condition', v.condition ? e(label(conditionLabels, v.condition)) : '—'], ['Custodian', e(v.custodian ? nameOf(dir, v.custodian) : '—')],
    ['Location', e(v.location ?? '—')], ['Recorded value', e(money(v.valuation?.valueMinor))], ['Insurance', `<span data-item-cover="${e(d.insurance.state)}">${insuranceChip(d.insurance.state)}</span>${d.insurance.coverNumber ? ' ' + e(d.insurance.coverNumber) + ' to ' + e(d.insurance.endDay ?? '') : ''}`],
    ['Last inspected', v.lastInspectedAt ? e(ist(v.lastInspectedAt)) : 'Never'], ['Origin', d.origin ? (d.origin.kind === 'hundi' ? `Hundi opening ${e(d.origin.number)}` : `Intake ${e(d.origin.number)} · ${e(label(intakeSourceLabels, d.origin.source))} · ${e(d.origin.reference)}`) : '—']]);
  const receive = k.receive ? section('Take into custody', form('/v1/hundi/valuables/custody', 'valuable-custody', hidden('valuable', v.id) + input('registerRef', 'Register reference', 'required maxlength="64"') + input('location', 'Location', 'maxlength="120" value="Temple strongroom"'), 'Take custody')
    + '<p class="consequence">A person other than the one who recorded the item takes custody.</p>') : '';
  const value = k.value ? section(v.valuation ? 'Revalue' : 'Value', form('/v1/heritage/valuation', 'heritage-value', hidden('valuable', v.id) + input('value', 'Value (₹)', 'required inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"') + input('basis', 'Basis (assay report, market rate, appraisal)', 'required minlength="5" maxlength="200"'),
    v.valuation ? 'Record revaluation' : 'Record value') + (v.valuation ? `<p class="consequence">A change of more than ${s.revaluationApprovalPercent}%${s.revaluationAlwaysApproved ? ' (every revaluation, by the rule in effect)' : ''} waits for a different approver.</p>` : '')) : '';
  const pending = v.pendingRevaluation ? section('Revaluation awaiting approval', k.decideRevaluation ? form('/v1/heritage/revaluation/decide', 'heritage-revaluation-decide', hidden('valuable', v.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Record decision')
    : '<p class="note" data-revaluation-pending>A person other than the valuer, the custodian and the recorder decides this.</p>') : '';
  const issueForm = k.requestIssue && c ? section('Give for a ritual', form('/v1/heritage/issues', 'heritage-issue-request', hidden('valuable', v.id) + hidden('requestKey', key('jis')) +
    select('recipient', 'Priest who will receive it', c.recipients.filter(p => p !== v.custodian).map(p => [p, nameOf(dir, p) === p ? p : `${nameOf(dir, p)}${dir?.byLogin.get(p)?.phone ? ' · ' + phoneText(dir.byLogin.get(p)!.phone) : ''}`] as [string, string])) + input('purpose', 'Purpose', 'required minlength="5" maxlength="200"') + input('occasion', 'Occasion', 'required minlength="3" maxlength="120"') +
    select('occurrence', 'Scheduled ritual it is for', [['', c.occurrences.length ? 'Not for a scheduled ritual (give the reason below)' : 'No ritual is scheduled (give the reason below)'], ...c.occurrences.map(o => [o.number, `${o.number} · ${o.name} · ${o.day} ${o.start}`] as [string, string])]).replace(' required', '') +
    input('nonRitualReason', 'Only if it is not for a scheduled ritual: why it is needed (recorded as an exception)', 'maxlength="200"') +
    input('outAt', 'Out from (filled in with now; change it if needed)', `required type="datetime-local" value="${istInput(0)}"`) + input('dueBack', `Back by (at most ${s.maxIssueHours} hours after it goes out)`, `required type="datetime-local" value="${istInput(Math.min(6, s.maxIssueHours))}"`) +
    `<p class="consequence">It goes to ${e(holders(dir, authoriserRoles(dir?.eoFinal), [d.personId, v.custodian]).map(h => h.p.name).join(' or ') || 'the person who authorises issues')} to authorise, then ${e(nameOf(dir, v.custodian) || 'the custodian')} hands it over.</p>`, 'Send for authorisation')) : '';
  const hand = k.handOver && d.issue ? section('Hand over', `<p>Issue <a href="${e(heritageIssueUrl(d.issue.id))}">${e(d.issue.number)}</a> is authorised for ${e(d.issue.recipient)}.</p>`) : '';
  const incident = k.report ? section('Report loss, theft or damage', form('/v1/heritage/incidents', 'heritage-incident-report', hidden('valuable', v.id) + hidden('requestKey', key('jld')) +
    select('kind', 'Kind', incidentKindLabels.filter(([x]) => s.incidentKinds.includes(x))) + input('discoveredAt', 'Discovered (IST)', 'required type="datetime-local"') + textarea('description', 'What happened', 'required minlength="10" maxlength="400"') +
    input('policeReference', `Police complaint reference${s.policeReferenceForTheft ? ' (required for theft)' : ''}`, 'maxlength="64"'), 'Report')) : '';
  const rel = (title: string, rows: string[][], head: string[], attr: string) => rows.length ? section(title, table({ caption: title, head, rows, attrs: attr, empty: '' })) : '';
  const related = rel('Ritual issues', d.issues.map(i => [`<a href="${e(heritageIssueUrl(i.id))}">${e(i.number)}</a>`, e(i.occasion), e(i.recipient), statusChip(i.status)]), ['Issue', 'Occasion', 'Recipient', 'Status'], 'data-item-issues')
    + rel('Inspections', d.inspections.map(i => [`<a href="${e(heritageInspectionUrl(i.id))}">${e(i.number)}</a>`, e(i.inspector), e(i.line.outcome ?? 'not yet recorded'), statusChip(i.status)]), ['Inspection', 'Inspector', 'Found', 'Status'], 'data-item-inspections')
    + rel('Discrepancies', d.discrepancies.map(x => [`<a href="${e(heritageDiscrepancyUrl(x.id))}">${e(x.number)}</a>`, e(words(x.kind)), e(x.owner), statusChip(x.status)]), ['Discrepancy', 'Kind', 'Owner', 'Status'], 'data-item-discrepancies')
    + rel('Insurance cover', d.coverages.map(x => [`<a href="${e(heritageCoverageUrl(x.id))}">${e(x.number)}</a>`, `${e(x.startDay)} to ${e(x.endDay)}`, e(money(x.sumInsuredMinor)), statusChip(x.status)]), ['Cover', 'Period', 'Sum insured', 'Status'], 'data-item-coverages')
    + rel('Incidents', d.incidents.map(x => [`<a href="${e(heritageIncidentUrl(x.id))}">${e(x.number)}</a>`, e(x.kind), e(ist(x.reportedAt)), statusChip(x.status)]), ['Incident', 'Kind', 'Reported', 'Status'], 'data-item-incidents');
  // The one or two things this person can do now come first, as path panels; every fact, list and history moves under More details.
  const turn = (title: string, detail: string, inner: string, attr: string) => `<div class="path-open hx-turn" data-heritage-turn="${attr}"><div class="path-head"><span class="path-eyebrow">Your turn</span><h3>${e(title)}</h3><p>${e(detail)}</p></div>${inner}</div>`;
  const strip = (html: string) => html.replace(/^<section[^>]*>\s*<h2[^>]*>[^<]*<\/h2>/, '').replace(/<\/section>$/, '');
  const turns = [
    receive && turn('Take it into custody', `Recorded by ${nameOf(dir, v.recordedBy)}. Check the ornament against the description and weight, then put it in the strongroom.`, `<div class="path-act">${strip(receive)}</div>`, 'custody'),
    pending && k.decideRevaluation && turn('Decide the new value', 'The valuer recorded a value that changed by more than the rule allows without a second person.', `<div class="path-act">${strip(pending)}</div>`, 'revaluation'),
    issueForm && turn('Give for a ritual', 'Ask for this ornament to go out for a ritual. Someone else authorises, then the custodian hands it to the priest.', `<div class="path-act">${strip(issueForm)}</div>`, 'issue'),
    value && turn(v.valuation ? 'Revalue' : 'Record its value', v.valuation ? `Recorded value ${money(v.valuation.valueMinor)}. Enter the new value and its basis.` : 'Enter the value and what it is based on (assay report, market rate or appraisal).', `<div class="path-act">${strip(value)}</div>`, 'value'),
  ].filter(Boolean).join('');
  const waiting = pending && !k.decideRevaluation ? `<div class="path-who hx-waiting"><b>Waiting: new value to be approved</b><div class="person-grid">${holders(dir, approverRoles(dir?.eoFinal), [v.custodian, v.recordedBy]).slice(0, 2).map(h => personCard({ ...h.p, you: h.p.login === d.personId }, h.role, 'Approves')).join('') || roleEmptyCard(approverRoles(dir?.eoFinal)[0]!, 'Approves')}</div></div>` : '';
  const out = d.issue ? `<p class="path-wait"><b>Out for a ritual</b> ${e(issueWords[d.issue.status] ?? '')}. <a href="${e(heritageIssueUrl(d.issue.id))}">Open the issue</a></p>` : '';
  const essentials = `<div class="hx-essentials"><div><span class="path-kicker">Where it is</span><p class="hx-big" data-item-place="${v.status}">${e(itemWords[v.status] ?? words(v.status))}</p><small>${e(v.location ?? '')}${v.weightMilligrams !== undefined ? ' · ' + e(grams(v.weightMilligrams)) : ''}${v.condition ? ' · ' + e(label(conditionLabels, v.condition)) : ''}${v.valuation ? ' · ' + e(money(v.valuation.valueMinor)) : ''}</small></div>${v.custodian ? personByLogin(dir, v.custodian, 'asset-custodian', 'Custodian') : ''}</div>`;
  const reportFold = incident ? `<details class="path-more hx-report"><summary>Report loss, theft or damage</summary><div class="path-more-body">${strip(incident)}</div></details>` : '';
  const more = facts + section('Valuation history', valuationTable(v)) + related + section('Custody and change history', v.history?.length ? historyList(v.history) : '<p>No history.</p>') + trail(d.events);
  return drawer({ id: 'heritage-item-title', title: v.description, subtitle: `${v.registerNumber ?? ''} · ${label(heritageKindLabels, v.heritage?.kind ?? v.category)}`, close: heritageUrl,
    body: `<section class="eticket-path heritage-path hx-item">${essentials}${out}${turns}${waiting}${hand}${filesSection(d, dir)}${reportFold}<details class="path-more"><summary>More details</summary><div class="path-more-body">${more}</div></details></section>` });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Detail drawers
function issueDrawer(d: DetailView, dir?: Directory) {
  const i = d.doc as unknown as HeritageIssue, k = d.can, me = d.personId, item = d.item;
  const custodian = item?.custodian;
  const sign = (action: string, name: string, fields: string, text: string, secondary = false) => form(action, name, hidden('issue', i.id) + fields, text, secondary);
  const weightHint = (mg?: number) => mg !== undefined ? ` (register: ${grams(mg)})` : '';
  // The same forms, fields and conditions as before; each is shown on the path stop of the person who acts.
  const forms: IssueForms = {
    authorise: i.status === 'requested' && k.authorise && (k.eo || ![i.requestedBy, i.recipient, custodian].includes(me))
      ? sign('/v1/heritage/issues/authorise', 'heritage-issue-authorise', select('decision', 'Decision', [['authorise', 'Authorise'], ['reject', 'Refuse']], 'authorise') +
        `<label>Reason (you can change it) <input name="reason" required minlength="5" maxlength="300" autocomplete="off" value="${e(AUTHORISE_REASON)}"></label>`, 'Record decision') : undefined,
    handover: i.status === 'authorised' && k.custody && custodian === me && i.recipient !== me ? sign('/v1/heritage/issues/handover', 'heritage-issue-handover',
      input('weight', 'Weight on the scale now, in grams' + weightHint(item?.weightMilligrams), `inputmode="decimal" pattern="\\d{1,6}(\\.\\d{1,3})?"${item?.weightMilligrams !== undefined ? ' required' : ''}`) + select('condition', 'Condition', conditionLabels, item?.condition ?? 'good'), 'Hand over to the priest') : undefined,
    acknowledge: i.status === 'handed_over' && i.recipient === me ? sign('/v1/heritage/issues/acknowledge', 'heritage-issue-acknowledge', '', 'I have received this item') : undefined,
    giveBack: i.status === 'issued' && i.recipient === me ? sign('/v1/heritage/issues/return', 'heritage-issue-return', input('note', 'Note (optional)', 'maxlength="300"'), 'Hand back to the custodian') : undefined,
    receive: i.status === 'return_offered' && k.custody && custodian === me && i.recipient !== me ? sign('/v1/heritage/issues/receive', 'heritage-issue-receive',
      input('weight', 'Weight on the scale now, in grams' + weightHint(i.handover?.weightMilligrams), `inputmode="decimal" pattern="\\d{1,6}(\\.\\d{1,3})?"${i.handover?.weightMilligrams !== undefined ? ' required' : ''}`) + select('condition', 'Condition now', conditionLabels, i.handover?.condition ?? item?.condition ?? 'good') + input('note', 'Note (optional)', 'maxlength="300"'), 'Receive back') : undefined,
  };
  const cancel = ['requested', 'authorised'].includes(i.status) && (i.requestedBy === me || k.authorise) ? sign('/v1/heritage/issues/cancel', 'heritage-issue-cancel', input('reason', 'Why it is cancelled', 'required minlength="5" maxlength="300"'), 'Cancel issue', true) : undefined;
  const facts = kv([['Ornament', i.recipient === me && k.recipient && !(k.custody || k.approve || k.authorise || k.insure || k.inspect) ? e(item?.description ?? i.registerNumber) : `<a href="${e(heritageItemUrl(i.valuableId))}">${e(item?.description ?? i.registerNumber)}</a>`], ['Register number', e(i.registerNumber)], ['Issue number', e(i.number)], ['Status', `<span data-issue-state="${i.status}">${statusChip(i.status)}</span> ${e(issueWords[i.status] ?? '')}`],
    ['Purpose', e(i.purpose)], ['Occasion', e(i.occasion)], ['Priest', e(nameOf(dir, i.recipient))], ['Asked by', e(nameOf(dir, i.requestedBy))], ['Out from', e(ist(i.outAt))], ['Back by', e(ist(i.dueBack))], ['Overdue since', i.overdueAt ? e(ist(i.overdueAt)) : ''],
    ['Authorised by', i.authorisation ? e(nameOf(dir, i.authorisation.by)) + autoChip(i.authorisation.reason) + (i.authorisation.authorityReference ? ' · ' + e(i.authorisation.authorityReference) : '') : ''], ['Handed over', i.handover ? `${e(nameOf(dir, i.handover.by))} · ${e(grams(i.handover.weightMilligrams))} · ${e(i.handover.condition)}` : ''],
    ['Acknowledged', i.acknowledgement ? e(nameOf(dir, i.acknowledgement.by)) + ' · ' + e(ist(i.acknowledgement.at)) : ''], ['Received back', i.receipt ? `${e(nameOf(dir, i.receipt.by))} · ${e(grams(i.receipt.weightMilligrams))} · ${e(i.receipt.condition)}` : '']]);
  const stops = issueStops(i, item, dir, forms, d.settings.weightTolerancePermille);
  const path = issuePath(i, item, stops, dir, { cancel, more: facts + section('History', historyList(i.history)) + trail(d.events) });
  return drawer({ id: 'heritage-issue-title', title: item?.description ?? i.number, subtitle: `For ${i.occasion} · ${issueWords[i.status] ?? words(i.status)}`, close: heritageUrl, body: path });
}
function inspectionDrawer(d: DetailView, dir?: Directory) {
  const i = d.doc as unknown as HeritageInspection, me = d.personId;
  const mine = i.inspector === me && i.status === 'open';
  const rows = i.lines.map(l => [`<a href="${e(heritageItemUrl(l.valuableId))}">${e(l.registerNumber)}</a><br><small>${e(itemWords[l.expected.status] ?? words(l.expected.status))} · ${e(l.expected.location ?? 'no location')} · ${e(grams(l.expected.weightMilligrams))} · ${e(l.expected.condition ?? '')}</small>`,
    l.outcome ? `<span data-line-outcome="${e(l.registerNumber)}:${l.outcome}">${statusChip(l.outcome === 'present' ? 'in_custody' : 'lost').replace(/>[^<]*</, `>${e(words(l.outcome))}<`)}</span><br><small>${e(grams(l.weightMilligrams))} · ${e(l.condition ?? '')} · ${e(l.location ?? '')}${l.discrepancyIds?.length ? ' · ' + l.discrepancyIds.length + ' discrepancy' : ''}</small>`
      : mine ? `<details><summary>Record what you found</summary>${form('/v1/heritage/inspections/line', 'heritage-inspection-line', hidden('inspection', i.id) + hidden('valuable', l.valuableId) + select('outcome', 'Found', [['present', 'Present'], ['missing', 'Missing'], ['out_on_issue', 'Out on issue']]) +
        input('weight', `Weight on the scale, in grams${l.expected.weightMilligrams !== undefined ? ' (register: ' + grams(l.expected.weightMilligrams) + ')' : ''}`, 'inputmode="decimal" pattern="\\d{1,6}(\\.\\d{1,3})?"') + select('condition', 'Condition', conditionLabels, l.expected.condition ?? 'good') + input('location', 'Location', `maxlength="120" value="${e(l.expected.location ?? '')}"`) + input('note', 'Note (required if missing)', 'maxlength="300"'), 'Record line')}</details>` : 'Not checked yet']);
  const lines = table({ caption: 'Items in this inspection', head: ['Item (as the register says)', 'Found'], attrs: 'data-inspection-lines', rows, empty: 'No lines.' });
  const left = i.lines.filter(l => !l.outcome).length;
  const canCounter = i.status === 'submitted' && d.can.authorise && i.inspector !== me;
  const turns: Turn[] = [];
  if (mine) turns.push({ title: 'Check each item', detail: `${i.lines.length - left} of ${i.lines.length} checked. Open "Record what you found" on each line, weigh it and note its condition.`, form: lines, attr: 'lines' },
    { title: 'Submit the inspection', detail: left ? `${left} line(s) still to record before you submit.` : 'All lines recorded.', form: form('/v1/heritage/inspections/submit', 'heritage-inspection-submit', hidden('inspection', i.id), 'Submit inspection') + (d.settings.inspectionCountersign ? `<p class="consequence">Then ${e(holders(dir, authoriserRoles(dir?.eoFinal), [me]).map(h => h.p.name).join(' or ') || 'a different approver')} countersigns.</p>` : ''), attr: 'submit' });
  if (canCounter) turns.push({ title: 'Countersign', detail: `${nameOf(dir, i.inspector)} checked ${i.lines.length} items. Read the lines under More details, then countersign or return it.`, form: form('/v1/heritage/inspections/countersign', 'heritage-inspection-countersign', hidden('inspection', i.id) + select('decision', 'Decision', [['countersign', 'Countersign'], ['return', 'Return to the inspector']]) + input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record decision'), attr: 'countersign' });
  const waiting = i.status === 'submitted' && !canCounter ? { heading: 'Waiting for countersignature', text: 'Someone with approval power who is not the inspector countersigns.', cards: holderCards(dir, authoriserRoles(dir?.eoFinal), [i.inspector], 'Countersigns') }
    : i.status === 'open' && !mine ? { heading: 'Inspection in progress', text: `${i.lines.length - left} of ${i.lines.length} items checked.`, cards: personByLogin(dir, i.inspector, 'asset-valuer', 'Inspector') } : undefined;
  return drawer({ id: 'heritage-inspection-title', title: 'Inspection ' + i.number, subtitle: `By ${nameOf(dir, i.inspector)} · ${i.lines.length} items`, close: heritageUrl,
    body: recordCard({ kicker: 'Inspection', attr: 'inspection:' + i.status, lead: i.status === 'countersigned' ? 'Countersigned. Nothing more to do.' : i.status === 'submitted' ? 'Submitted, waiting for countersignature.' : `${i.lines.length - left} of ${i.lines.length} items checked.`,
      top: `<p data-inspection-state="${i.status}">${statusChip(i.status)}</p>`, turns, waiting, help: needHelp('Call the person named above if the inspection has waited more than a day.'),
      more: (mine ? '' : lines) + section('History', historyList(i.history)) + trail(d.events) }) });
}
function discrepancyDrawer(d: DetailView, dir?: Directory) {
  const x = d.doc as unknown as HeritageDiscrepancy, me = d.personId;
  const actions: [string,string][] = x.kind === 'missing' ? [] : [['explained', 'Explained'], ['corrected', 'Record corrected']];
  if (d.reports.length) actions.push(['incident', 'Reported as an incident']);
  const canRespond = x.status === 'open' && x.owner === me && d.can.custody;
  const respondForm = !actions.length
    ? `<p>Report the loss or theft first. <a href="${e(heritageItemUrl(x.valuableId))}">Open ${e(d.item?.description ?? x.registerNumber)}</a> and choose Report loss, theft or damage, then come back here to pick the report.</p>`
    : form('/v1/heritage/discrepancies/respond', 'heritage-discrepancy-respond', hidden('discrepancy', x.id) + select('action', 'What happened', actions) +
    textarea('explanation', 'Explain in a few sentences', 'required minlength="10" maxlength="400"') + (d.reports.length
      ? select('incident', 'Incident for this item', [['', 'Choose a report'], ...d.reports.map((i): [string,string] => [i.id, i.number + ' · ' + words(i.kind) + ' · ' + words(i.status)])]) : ''), 'Send my answer') + (x.kind === 'missing' ? '<p class="consequence">A missing item needs a loss or theft report; it closes only when that incident is closed.</p>' : '');
  const canDecide = x.status === 'responded' && d.can.approve && ![x.owner, x.response?.by].includes(me);
  const turns: Turn[] = [];
  if (canRespond) turns.push({ title: 'Answer this discrepancy', detail: `Answer by ${x.dueDay}. After that it is escalated${x.escalation ? ' (already escalated to ' + x.escalation + ')' : ''}.`, form: respondForm, attr: 'respond' });
  if (canDecide) turns.push({ title: 'Decide', detail: `${nameOf(dir, x.response?.by ?? x.owner)} answered: "${x.response?.explanation ?? ''}"`, form: form('/v1/heritage/discrepancies/decide', 'heritage-discrepancy-decide', hidden('discrepancy', x.id) + select('decision', 'Decision', [['close', 'Close it'], ['send_back', 'Send it back']]) + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Record decision'), attr: 'decide' });
  const waiting = x.status === 'open' && !canRespond ? { heading: 'Waiting for an answer', text: `The custodian answers by ${x.dueDay}.`, cards: personByLogin(dir, x.owner, 'asset-custodian', 'Answers') }
    : x.status === 'responded' && !canDecide ? { heading: 'Waiting for a decision', text: 'Someone with approval power who neither owns nor answered it decides.', cards: holderCards(dir, approverRoles(dir?.eoFinal), [x.owner, x.response?.by], 'Decides') } : undefined;
  const facts = kv([['Ornament', `<a href="${e(heritageItemUrl(x.valuableId))}">${e(d.item?.description ?? x.registerNumber)}</a>`], ['Number', e(x.number)], ['Status', `<span data-discrepancy-state="${x.status}">${statusChip(x.status)}</span>`], ['Source', e(x.source.number)],
    ['Facts', e(Object.entries(x.facts).map(([k, v]) => k + ' ' + v).join(', '))], ['Answers', e(nameOf(dir, x.owner))], ['Response due', e(x.dueDay)], ['Escalation', x.escalation ? chip(x.escalation, 'danger') : ''], ['Response', x.response ? e(nameOf(dir, x.response.by) + ': ' + x.response.explanation) : ''],
    ['Closed by', x.closure ? e(nameOf(dir, x.closure.by)) + ' · ' + e(x.closure.reason) : '']]);
  return drawer({ id: 'heritage-discrepancy-title', title: d.item?.description ?? x.number, subtitle: `Discrepancy · ${words(x.kind)}`, close: heritageUrl,
    body: recordCard({ kicker: 'Discrepancy · ' + words(x.kind), attr: 'discrepancy:' + x.status, lead: x.status === 'closed' ? 'Closed.' : x.status === 'responded' ? 'Answered, waiting for a decision.' : `Something did not match: ${Object.entries(x.facts).map(([k, v]) => k + ' ' + v).join(', ')}.`,
      turns, waiting, help: needHelp('Call the person named above if the answer date is close.'), more: facts + section('History', historyList(x.history)) + trail(d.events) }) });
}
function coverageDrawer(d: DetailView, dir?: Directory) {
  const c = d.doc as unknown as HeritageCoverage, me = d.personId;
  const canDecide = c.status === 'proposed' && d.can.approve && c.proposedBy !== me;
  const turns: Turn[] = [];
  if (canDecide) turns.push({ title: 'Approve or refuse the cover', detail: `${nameOf(dir, c.proposedBy)} proposes ${money(c.sumInsuredMinor)} of cover with ${c.insurerName} from ${c.startDay} to ${c.endDay} for a premium of ${money(c.premiumMinor)}.`,
    form: form('/v1/heritage/coverages/decide', 'heritage-coverage-decide', hidden('coverage', c.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Refuse']]) + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Record decision'), attr: 'decide' });
  if (c.status === 'approved' && d.can.insure) turns.push({ title: 'Bind with the insurer', detail: 'Approved. Binding records the policy reference.', form: form('/v1/heritage/coverages/bind', 'heritage-coverage-bind', hidden('coverage', c.id), 'Bind (simulated insurer)') + '<p class="consequence">No real insurer is connected: this records a synthetic policy reference.</p>', attr: 'bind' });
  if (['bound', 'renewed'].includes(c.status) && d.can.insure) turns.push({ title: 'Propose a renewal', detail: `Cover ends on ${c.endDay}.`, fold: c.endDay > d.today, attr: 'renew',
    form: form('/v1/heritage/coverages/renew', 'heritage-coverage-renew', hidden('coverage', c.id) + hidden('requestKey', key('jcv')) + input('startDay', 'New start', 'required type="date"') + input('endDay', 'New end', 'required type="date"') +
    input('sumInsured', 'Sum insured (₹)', 'required inputmode="decimal"') + input('premium', 'Premium (₹)', 'required inputmode="decimal"'), 'Propose renewal') });
  const waiting = c.status === 'proposed' && !canDecide ? { heading: 'Waiting for approval', text: 'Someone with approval power other than the proposer approves.', cards: holderCards(dir, approverRoles(dir?.eoFinal), [c.proposedBy], 'Approves') }
    : c.status === 'approved' && !d.can.insure ? { heading: 'Approved, waiting to be bound', text: 'The accountant binds it with the insurer.', cards: holderCards(dir, ['accountant'], [], 'Binds') } : undefined;
  const facts = kv([['Number', e(c.number)], ['Status', `<span data-coverage-state="${c.status}">${statusChip(c.status)}</span>`], ['Period', `${e(c.startDay)} to ${e(c.endDay)}`], ['Sum insured', e(money(c.sumInsuredMinor))], ['Premium', e(money(c.premiumMinor))],
    ['Proposed by', e(nameOf(dir, c.proposedBy))], ['Approved by', c.approval ? e(nameOf(dir, c.approval.by)) : ''], ['Policy reference', c.binding ? e(c.binding.policyReference) + ' (simulated)' : ''], ['Renewal of', c.renewalOf ? e(c.renewalOf) : ''], ['Items', c.items.map(id => `<a href="${e(heritageItemUrl(id))}">${e(id.slice(0, 8))}</a>`).join(', ')]]);
  return drawer({ id: 'heritage-coverage-title', title: `Insurance cover with ${c.insurerName}`, subtitle: `${c.startDay} to ${c.endDay} · ${money(c.sumInsuredMinor)}`, close: heritageUrl,
    body: recordCard({ kicker: 'Insurance cover · ' + c.number, attr: 'coverage:' + c.status, lead: c.status === 'proposed' ? 'Proposed, waiting for approval.' : c.status === 'approved' ? 'Approved, not yet bound with the insurer.' : ['bound', 'renewed'].includes(c.status) ? `In force until ${c.endDay}.` : `Cover ${words(c.status)}.`,
      turns, waiting, help: needHelp('Call the person named above if the cover start date is close.'), more: facts + section('History', historyList(c.history)) + trail(d.events) }) });
}
function incidentDrawer(d: DetailView, dir?: Directory) {
  const i = d.doc as unknown as HeritageIncident, me = d.personId, k = d.can, open = i.open;
  const turns: Turn[] = [];
  if (open && i.kind === 'damage' && ['reported', 'investigating'].includes(i.status) && k.custody) turns.push({ title: 'Record the repair', detail: 'When the repair is done, record the work order and the condition now.', attr: 'repair',
    form: form('/v1/heritage/incidents/repair', 'heritage-incident-repair', hidden('incident', i.id) + select('condition', 'Condition after repair', conditionLabels.filter(([x]) => x !== 'damaged')) + input('workReference', 'Work order or invoice reference', 'required maxlength="64"') + textarea('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record repair') });
  if (open && i.kind !== 'damage' && d.item?.status === 'lost' && k.custody) turns.push({ title: 'Record that it was found', detail: 'Only when the ornament is back in your hands.', attr: 'recover',
    form: form('/v1/heritage/incidents/recover', 'heritage-incident-recover', hidden('incident', i.id) + input('weight', 'Weight found (g)', 'inputmode="decimal" pattern="\\d{1,6}(\\.\\d{1,3})?"') + select('condition', 'Condition', conditionLabels) + textarea('note', 'How it was found', 'required minlength="5" maxlength="300"'), 'Record recovery') });
  if (open && k.insure && !i.claim) turns.push({ title: 'Lodge an insurance claim', detail: d.coverages.length ? 'Pick the cover that includes this ornament.' : 'No bound cover includes this ornament for the discovery date.', attr: 'claim',
    form: d.coverages.length ? form('/v1/heritage/incidents/claim', 'heritage-incident-claim', hidden('incident', i.id) + select('coverage', 'Cover', d.coverages.map(c => [c.id, `${c.number} · to ${c.endDay}`] as [string, string])), 'Lodge claim (simulated insurer)') : '<p class="note">No cover to claim on.</p>' });
  if (i.claim?.status === 'lodged' && k.insure) turns.push({ title: 'Insurer decision (local simulator)', detail: 'Only for local testing: records what the simulated insurer decided.', fold: true, attr: 'claim-decide',
    form: form('/v1/heritage/incidents/claim/decide', 'heritage-claim-decide', hidden('incident', i.id) + select('outcome', 'Insurer decides', [['settled', 'Settled in full'], ['repudiated', 'Repudiated']]), 'Record insurer decision', true) });
  const outcomes: [string, string][] = i.status === 'recovered' ? [['recovered', 'Close as recovered'], ['written_off', 'Write off']] : i.status === 'repaired' ? [['repaired', 'Close as repaired'], ['written_off', 'Write off']]
    : [['no_loss', 'Close: no loss (reported in error)'], ['written_off', 'Write off']];
  const canClose = open && k.approve && ![i.reportedBy, d.item?.custodian].includes(me);
  if (canClose) turns.push({ title: 'Close the incident', detail: 'Read the notes under More details first. Writing off cannot be undone.', attr: 'close',
    form: form('/v1/heritage/incidents/close', 'heritage-incident-close', hidden('incident', i.id) + select('outcome', 'Outcome', outcomes) + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Close incident') });
  if (open && (k.custody || k.approve)) turns.push({ title: 'Add an investigation note', detail: 'Anything found out since the report.', fold: true, attr: 'note',
    form: form('/v1/heritage/incidents/note', 'heritage-incident-note', hidden('incident', i.id) + textarea('note', 'Note', 'required minlength="5" maxlength="400"'), 'Add note') });
  const waiting = open && !canClose && !turns.some(t => !t.fold) ? { heading: 'Waiting', text: i.kind === 'damage' && ['reported', 'investigating'].includes(i.status) ? 'The custodian records the repair; then someone with approval power closes it.' : 'Someone with approval power who neither reported it nor holds the ornament closes it.',
    cards: personByLogin(dir, d.item?.custodian, 'asset-custodian', 'Custodian') + holderCards(dir, approverRoles(dir?.eoFinal), [i.reportedBy, d.item?.custodian], 'Closes') } : undefined;
  const facts = kv([['Ornament', `<a href="${e(heritageItemUrl(i.valuableId))}">${e(d.item?.description ?? i.registerNumber)}</a>`], ['Number', e(i.number)], ['Status', `<span data-incident-state="${i.status}">${statusChip(i.status)}</span>`],
    ['Discovered', e(ist(i.discoveredAt))], ['Reported', `${e(nameOf(dir, i.reportedBy))} · ${e(ist(i.reportedAt))}${i.lateReport ? ' ' + chip('Late', 'warn') : ''}`], ['Description', e(i.description)], ['Police reference', i.policeReference ? e(i.policeReference) : ''],
    ['Escalation', i.escalation ? chip('Ministry', 'danger') : ''], ['Claim', i.claim ? `${e(i.claim.coverageNumber)} · ${e(i.claim.insurerRef)} · ${e(money(i.claim.amountMinor))} · ${e(i.claim.status)}${i.claim.settledMinor !== undefined ? ' · ' + e(money(i.claim.settledMinor)) : ''} (simulated)` : ''],
    ['Recovery', i.recovery ? `${e(nameOf(dir, i.recovery.by))} · ${e(i.recovery.condition)}` : ''], ['Repair', i.repair ? `${e(nameOf(dir, i.repair.by))} · ${e(i.repair.condition)} · ${e(i.repair.workReference)}` : ''], ['Closure', i.closure ? `${e(nameOf(dir, i.closure.by))} · ${e(i.closure.outcome)} · ${e(i.closure.reason)}` : '']]);
  return drawer({ id: 'heritage-incident-title', title: d.item?.description ?? i.number, subtitle: `${words(i.kind)} reported ${ist(i.reportedAt)}`, close: heritageUrl,
    body: recordCard({ kicker: 'Incident · ' + words(i.kind), attr: 'incident:' + i.status, lead: open ? `${words(i.kind)[0]!.toUpperCase() + words(i.kind).slice(1)}: ${i.description}` : `Closed: ${i.closure ? words(i.closure.outcome) : words(i.status)}.`,
      turns, waiting, help: needHelp('For theft, the police complaint comes first. Then call the Executive Officer.'),
      more: facts + section('Notes', i.notes.length ? `<ul data-incident-notes>${i.notes.map(n => `<li>${e(ist(n.at))} · ${e(nameOf(dir, n.by))}: ${e(n.note)}</li>`).join('')}</ul>` : '<p>No notes.</p>') + section('History', historyList(i.history)) + trail(d.events) }) });
}
function newInspectionDrawer(v: Overview) {
  return drawer({ id: 'heritage-inspection-new-title', title: 'Start an inspection', subtitle: `Every ornament is checked at least every ${v.settings.inspectionIntervalDays} days`, close: heritageUrl, body: !v.can.inspect ? '<p>Inspections are carried out by valuers and custodians who do not hold the items in scope.</p>' :
    form('/v1/heritage/inspections', 'heritage-inspection-start', hidden('requestKey', key('jin')) + select('scope', 'Scope', [['due', 'Items due for inspection'], ['all', 'Every item in the register']]), 'Start inspection') +
    `<p class="consequence">The inspection lists the items with their expected status, location, weight and condition.${v.settings.inspectorMayHoldItems ? '' : ' You cannot inspect while you hold any item in scope.'}${v.settings.inspectionCountersign ? ' A different approver countersigns it.' : ''}</p>` });
}
function newCoverageDrawer(v: Overview) {
  const options = v.items.filter(x => x.valuation && ['awaiting_custody', 'in_custody', 'transfer_pending', 'disposal_pending', 'issued', 'lost'].includes(x.status));
  return drawer({ id: 'heritage-coverage-new-title', title: 'Propose insurance cover', subtitle: 'Simulated insurer (no real policy is bought)', close: heritageUrl, body: !v.can.insure ? '<p>Cover is proposed by an accountant.</p>' : form('/v1/heritage/coverages', 'heritage-coverage-propose', hidden('requestKey', key('jcv')) +
    select('insurer', 'Insurer (simulated)', v.kinds.insurers) + input('startDay', 'Start', 'required type="date"') + input('endDay', 'End', 'required type="date"') + input('sumInsured', 'Sum insured (₹)', 'required inputmode="decimal"') + input('premium', 'Premium (₹)', 'required inputmode="decimal"') +
    `<fieldset><legend>Items covered (valued items only)</legend>${options.map(x => `<label class="inline"><input type="checkbox" name="items[]" value="${e(x.id)}"> ${e(x.description)} · ${e(x.registerNumber ?? x.id)} · ${e(money(x.valuation?.valueMinor))}${(v.insurance[x.id]?.needs ? ' · needs cover' : '')}</label>`).join(' ')}</fieldset>`, 'Propose cover') +
    '<p class="consequence">An accountant proposes; a different approver approves; binding records a synthetic policy reference from the simulated insurer.</p>' });
}
function inboxDrawer(v: Inbox, dir?: Directory) {
  const rows = v.notifications.map(n => [`<span data-heritage-notification="${e(n.kind)}${n.readAt ? ':read' : ':unread'}">${e(label(notifyEventLabels, n.kind))}</span><br><small>${e(ist(n.createdAt))}</small>`, `<strong>${e(n.title)}</strong><br>${e(n.body)}`,
    n.readAt ? chip('Read', 'neutral') : form('/v1/heritage/notifications/read', 'heritage-notification-read', hidden('notification', n.id), 'Mark read', true)]);
  return drawer({ id: 'heritage-inbox-title', title: 'Your jewellery and heritage messages', subtitle: nameOf(dir, v.personId) === 'you' ? 'For you' : nameOf(dir, v.personId), close: heritageUrl, body: table({ caption: 'Your notifications', head: ['Event', 'Message', ''], attrs: 'data-heritage-inbox-list', rows, empty: 'No notifications.' }) });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Red Team Phase 9 pages: precious gifts from Fund Collection, restoration, holds (suspension) and custody (temporary custody, replacement).
type View9 = Awaited<ReturnType<NonNullable<HospitalityServices['heritage9']>['view']>>;
const itemOptions = (v: View9, pick: (x: View9['items'][number]) => boolean) => v.items.filter(pick).map(x => [x.id, `${x.description} · ${x.registerNumber}`] as [string, string]);
const donorWords = (g: { donorKind: string; donorDisplay: string }) => g.donorKind === 'anonymous' ? 'Anonymous donor' : g.donorDisplay;
function giftsPage(v: View9, templeName: string, dir?: Directory) {
  const byId = new Map(v.items.map(x => [x.id, x]));
  const rows = v.gifts.map(g => [`<span data-heritage-gift="${e(g.number)}">${e(g.number)}</span><br><small>${e(ist(g.recordedAt))}</small>`, e(donorWords(g)) + (g.receiptRef ? `<br><small>Receipt ${e(g.receiptRef)}</small>` : ''), e(g.occasion),
    g.lines.map(l => `${l.line}. ${e(l.description)}${l.valuableId ? ` → <a href="${e(heritageItemUrl(l.valuableId))}">${e(byId.get(l.valuableId)?.registerNumber ?? l.registerNumber ?? '')}</a>` : ''}`).join('<br>'),
    `<span data-gift-status="${e(g.number)}:${g.status}">${g.status === 'transferred' ? chip('Transferred', 'ok') : chip('Recorded, not yet transferred', 'warn')}</span>` +
      (g.status === 'recorded' && v.can.recordGift ? form('/v1/heritage/gifts/transfer', 'heritage-gift-transfer', hidden('gift', g.id), 'Transfer to Jewellery and Heritage', true) : '')]);
  const record = !v.can.recordGift ? '' : card('Record a precious gift', form('/v1/heritage/gifts', 'heritage-gift', hidden('requestKey', key('jgl')) + select('donorKind', 'Donor', [['named', 'Named donor'], ['anonymous', 'Anonymous donor']]) +
    input('donorName', 'Donor name (named donors only)', 'maxlength="80"') + input('receiptRef', 'Fund Collection receipt number, if a money receipt was also issued (optional)', 'maxlength="64"') + input('occasion', 'Occasion or purpose of the gift', 'required minlength="3" maxlength="120"') +
    `<label class="field"><span>Items, one per line: kind | material | weight in grams | quantity | description</span><textarea name="lines" rows="5" required placeholder="deity-ornament | gold | 120.500 | 1 | Gold necklace with red stones"></textarea></label>` +
    `<p class="consequence">Kinds: ${e(heritageKindLabels.map(([k]) => k).join(', '))}. Materials: ${e(materialLabels.map(([k]) => k).join(', '))}. Weight and quantity may be left blank for items that are not weighed.</p>`, 'Record the gift') +
    '<p class="consequence">Recording keeps the donor and receipt reference. Transferring then creates one register entry for every line, once; a different custodian verifies and takes each item.</p>', 'data-pa="gift-record"');
  return head('Precious gifts', `${templeName} · gifts of jewellery and valuables, from the counter to the register`, page('gifts', inactive9(v) + record +
    card('Gifts recorded', t('Gifts recorded', ['Gift', 'Donor', 'Occasion', 'Items and their register entries', 'Status'], 'data-heritage-gifts', rows, 'No gift has been recorded.'), 'data-pa="gifts"')));
}
const inactive9 = (_v: View9) => '';
const holdChip = (h?: string) => h === 'restoration' ? chip('Under restoration', 'warn') : h === 'suspended' ? chip('Suspended', 'danger') : '';
function restorationsPage(v: View9, templeName: string, dir?: Directory) {
  const open = ['proposed', 'authorised', 'in_progress', 'returned'];
  const act = (r: View9['restorations'][number]) => {
    const base = hidden('valuable', r.valuableId) + hidden('restoration', r.id);
    if (r.status === 'proposed' && v.can.decide && r.proposedBy !== v.personId && r.custodian !== v.personId) return form('/v1/heritage/restorations/decide', 'heritage-restoration-decide', base + select('decision', 'Decision', [['authorise', 'Authorise'], ['reject', 'Reject']]) + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Record decision');
    if (r.status === 'authorised' && r.custodian === v.personId) return form('/v1/heritage/restorations/step', 'heritage-restoration-start', base + hidden('step', 'start') + select('condition', 'Condition as it leaves', conditionLabels) + input('weight', 'Weight in grams (optional)', 'inputmode="decimal"'), 'Start the work');
    if (r.status === 'in_progress' && r.custodian === v.personId) return form('/v1/heritage/restorations/step', 'heritage-restoration-complete', base + hidden('step', 'complete') + select('condition', 'Condition as it returns', conditionLabels) + input('weight', 'Weight in grams (optional)', 'inputmode="decimal"') + input('note', 'What was done', 'required minlength="5" maxlength="300"'), 'Record the return');
    if (r.status === 'returned' && v.can.verify && ![r.proposedBy, r.custodian, r.completed?.by].includes(v.personId)) return form('/v1/heritage/restorations/step', 'heritage-restoration-verify', base + hidden('step', 'verify') + input('note', 'What you checked', 'required minlength="5" maxlength="300"'), 'Verify and close');
    return '';
  };
  const rows = v.restorations.map(r => [`<span data-heritage-restoration="${e(r.number)}">${e(r.number)}</span><br><small>${e(r.kind === 'external' ? 'External: ' + (r.conservator ?? '') : 'Internal')}</small>`,
    `<a href="${e(heritageItemUrl(r.valuableId))}">${e(r.description)}</a><br><small>${e(r.registerNumber)}</small>`, e(r.reason) + (r.procurementRef ? `<br><small>Procurement ${e(r.procurementRef)}</small>` : ''),
    `<span data-restoration-status="${e(r.number)}:${r.status}">${chip(words(r.status), r.status === 'verified' ? 'ok' : open.includes(r.status) ? 'warn' : 'neutral')}</span>${r.dueBack && open.includes(r.status) && r.dueBack < v.today ? ' ' + chip('Overdue', 'danger') : ''}`,
    act(r) || '—']);
  const propose = !v.can.propose ? '' : card('Propose a restoration', form('/v1/heritage/restorations', 'heritage-restoration-propose', hidden('requestKey', key('jrs')) +
    select('valuable', 'Item you hold', itemOptions(v, x => x.status === 'in_custody' && !x.hold && x.custodian === v.personId)) + select('kind', 'Work done', [['internal', 'Inside the temple'], ['external', 'By an outside conservator']]) +
    input('conservator', 'Conservator (outside work)', 'maxlength="120"') + input('reason', 'Why it needs restoration, and what condition it is in', 'required minlength="10" maxlength="300"') + input('dueBack', 'Back by (optional)', 'type="date"') +
    input('procurementRef', 'Procurement order or request number, if money is spent (optional)', 'maxlength="64"'), 'Propose') +
    '<p class="consequence">A different person authorises. While a restoration is authorised or under way the item cannot be issued for a ritual. The cost stays in Procurement; only its number is linked here.</p>', 'data-pa="restoration-propose"');
  return head('Restoration and conservation', `${templeName} · care and repair of sacred items`, page('restorations', propose + card('Restorations', t('Restorations', ['Restoration', 'Item', 'Reason', 'Status', 'Next step'], 'data-heritage-restorations', rows, 'No restoration has been proposed.'), 'data-pa="restorations"')));
}
function custodyPage(v: View9, templeName: string, dir?: Directory) {
  const hold = v.holds.map(h => [`<a href="${e(heritageItemUrl(h.id))}">${e(h.description)}</a><br><small>${e(h.registerNumber)}</small>`, holdChip(h.hold.kind), e(h.hold.reason), e(nameOf(dir, h.hold.by)),
    h.hold.kind === 'suspended' && v.can.decide && h.hold.by !== v.personId ? form('/v1/heritage/reinstate', 'heritage-reinstate', hidden('valuable', h.id) + input('reason', 'Reason for reinstating', 'required minlength="10" maxlength="300"'), 'Reinstate') : '—']);
  const temp = v.temporary.map(x => [`<a href="${e(heritageItemUrl(x.id))}">${e(x.description)}</a><br><small>${e(x.registerNumber)}</small>`, e(nameOf(dir, x.holder)), e(nameOf(dir, x.from)), e(x.until) + (x.overdue ? ' ' + chip('Overdue', 'danger') : ''), e(x.reason)]);
  const load = v.holdings.map(x => [e(nameOf(dir, x.person)), String(x.count)]);
  const suspend = !v.can.suspend ? '' : card('Suspend an item', form('/v1/heritage/suspend', 'heritage-suspend', select('valuable', 'Item', itemOptions(v, x => ['awaiting_custody', 'in_custody', 'transfer_pending'].includes(x.status) && !x.hold)) +
    input('reason', 'Why the item may not be used for now', 'required minlength="10" maxlength="300"'), 'Suspend') + '<p class="consequence">A suspended item stays in the register and in custody but cannot be issued for a ritual. A different authoriser must reinstate it.</p>', 'data-pa="suspend"');
  const replace = !v.can.replace ? '' : card('Replace a custodian', form('/v1/heritage/custodians/replace', 'heritage-custodian-replace', select('from', 'Outgoing custodian', v.holdings.map(x => [x.person, nameOf(dir, x.person)] as [string, string])) +
    select('to', 'Incoming custodian', v.custodians.map(p => [p, nameOf(dir, p)] as [string, string])) + input('reason', 'Reason (leave, suspension, transfer)', 'required minlength="10" maxlength="300"'), 'Hand everything over') +
    '<p class="consequence">Every item the outgoing custodian holds is offered to the incoming one. Responsibility stays with the outgoing custodian until the incoming custodian accepts each item.</p>', 'data-pa="replace"');
  return head('Holds and custody', `${templeName} · suspended items, temporary custody and who holds what`, page('custody', suspend + replace +
    card('Items on hold', t('Items on hold', ['Item', 'Hold', 'Reason', 'By', 'Next step'], 'data-heritage-holds', hold, 'No item is on hold.'), 'data-pa="holds"') +
    card('Temporary custody', t('Temporary custody', ['Item', 'Holding now', 'Original custodian', 'Until', 'Reason'], 'data-heritage-temporary', temp, 'No item is in temporary custody.'), 'data-pa="temporary"') +
    card('Who holds how many', t('Custodians', ['Custodian', 'Items'], 'data-heritage-holdings', load, 'No custodian holds an item.'), 'data-pa="holdings"')));
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
export async function heritageTemplePage(svc: HospitalityServices, session: string, name: string, [b, c]: (string | undefined)[], people?: (templeId: string, me: string) => Promise<Directory | undefined>): Promise<Routed> {
  const h = need(svc);
  const v = await h.heritageOps.overview(session);
  const dir = people ? await people(v.temple.id, v.personId).catch(() => undefined) : undefined;
  // Whoever decides or runs the module sees Today; the people who do the work see My work first.
  const board = !!dir && ['heritage-administrator', 'executive-officer', 'appointed-administrator', 'finance-approver'].some(role => (dir.people[role] ?? []).some(p => (p.personId ?? p.login) === v.personId)) || v.can.approve || v.can.authorise;
  if (!b) return { main: homePage(v, name, dir, board) };
  if (b === 'notifications' && !c) return { main: inboxDrawer(await h.heritageOps.notifications(session), dir) };
  if (b === 'new' && !c) return { main: intakeDrawer(v, dir) };
  if (!c && ['gifts', 'restorations', 'custody'].includes(b) && svc.heritage9) {
    const v9 = await svc.heritage9.view(session);
    return { main: b === 'gifts' ? giftsPage(v9, name, dir) : b === 'restorations' ? restorationsPage(v9, name, dir) : custodyPage(v9, name, dir) };
  }
  if (b === 'inspections' && c === 'new') return { main: newInspectionDrawer(v) };
  if (b === 'coverages' && c === 'new') return { main: newCoverageDrawer(v) };
  if (!c) {
    if (b === 'work') return { main: homePage(v, name, dir, false) };
    if (v.mode === 'recipient') return null;
    const jobs: Record<string, (v: Overview, name: string, dir?: Directory) => Panel> = { register: registerListPage, valuation: valuationPage, rituals: ritualsPage, inspections: inspectionsPage, insurance: insurancePage, incidents: incidentsPage, history: historyPage };
    return jobs[b] ? { main: jobs[b]!(v, name, dir) } : null;
  }
  if (b === 'items') {
    const d = await optional(() => h.heritageOps.item(session, c));
    if (!d) return null;
    const choices = d.can.requestIssue ? await optional(() => h.heritageOps.choices(session)) : null;
    return { main: itemDrawer(d, choices, dir) };
  }
  const kinds = { issues: 'issue', inspections: 'inspection', discrepancies: 'discrepancy', coverages: 'coverage', incidents: 'incident' } as const;
  const kind = (kinds as Record<string, 'issue' | 'inspection' | 'discrepancy' | 'coverage' | 'incident'>)[b];
  if (!kind) return null;
  const d = await optional(() => h.heritageOps.detail(session, kind, c));
  if (!d) return null;
  return { main: kind === 'issue' ? issueDrawer(d, dir) : kind === 'inspection' ? inspectionDrawer(d, dir) : kind === 'discrepancy' ? discrepancyDrawer(d, dir) : kind === 'coverage' ? coverageDrawer(d, dir) : incidentDrawer(d, dir) };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Ministry
function ministryPage(v: MinistryView) {
  const rows = v.rows.map(x => [`<a href="${e(ministryHeritageTempleUrl(x.temple.id))}" data-ministry-heritage="${e(x.temple.id)}"><strong>${e(x.temple.name)}</strong></a><br><small><span data-ministry-heritage-module="${e(x.temple.id)}:${e(x.module)}">${x.module === 'active' ? 'switched on' : e(words(x.module))}</span></small>`,
    `${x.total} items${x.valueMinor !== undefined ? ' · ' + e(money(x.valueMinor)) : ''}${x.unvalued ? '<br><small>' + x.unvalued + ' not valued</small>' : ''}`, `${x.out} out${x.overdueOut ? ' ' + chip(x.overdueOut + ' overdue', 'danger') : ''}${x.inspectionsDue ? '<br><small>' + x.inspectionsDue + ' inspections due</small>' : ''}`,
    [`<span data-ministry-heritage-discrepancies="${e(x.temple.id)}:${x.discrepanciesOpen}:${x.discrepanciesMinistry}">${x.discrepanciesOpen} discrepancies</span>${x.discrepanciesMinistry ? ' ' + chip(x.discrepanciesMinistry + ' escalated to you', 'danger') : ''}`,
      `<span data-ministry-heritage-incidents="${e(x.temple.id)}:${x.incidentsOpen}">${x.incidentsOpen} open incidents</span>${x.writtenOff ? ' · ' + x.writtenOff + ' written off' : ''}`].join('<br>'),
    `${x.uninsured ? chip(x.uninsured + ' uninsured', 'danger') + ' ' : ''}${x.renewalsDue ? chip(x.renewalsDue + ' renewals due', 'warn') + ' ' : ''}${x.underInsured ? chip(x.underInsured + ' under-insured', 'warn') : ''}${!x.uninsured && !x.renewalsDue && !x.underInsured ? 'All covered' : ''}`]);
  const modules = v.canPropose || v.canDecide ? section('Switch the module on or off', `<p class="hx-lead">Two Ministry people: one proposes, a different one with jurisdiction approves. Fund Collection must already be on at the temple.</p>` + table({ caption: 'Jewellery and heritage module per temple', head: ['Temple', 'Now', 'Change'], attrs: 'data-ministry-heritage-modules',
    rows: v.rows.map(x => {
      const ch = v.pendingChanges.find(p => p.templeId === x.temple.id);
      const next = x.module === 'active' ? [['suspended', 'Suspend'], ['retired', 'Retire']] : [['active', 'Switch on']];
      const action = ch ? (v.canDecide && ch.proposedBy !== v.personId ? form('/v1/hospitality/module/decide', 'heritage-module-approve', hidden('change', ch.id) + hidden('decision', 'approve') + `<label>Reason (you can change it) <input name="reason" minlength="5" maxlength="250" required autocomplete="off" value="Checked the temple and its request. Approved."></label>`, ch.to === 'active' ? 'Approve switching it on' : `Approve: ${words(ch.from)} to ${words(ch.to)}`)
          : `<span data-module-pending>${e(words(ch.from))} to ${e(words(ch.to))}, proposed by ${e(ch.proposedBy)}. A different approver with jurisdiction decides.</span>`)
        : v.canPropose && ministryCascade() ? form('/v1/hospitality/module/propose', 'heritage-module-propose', hidden('temple', x.temple.id) + hidden('module', 'heritage') + select('state', 'Change to', next as [string, string][]) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Propose') : '—';
      return [e(x.temple.name), x.module === 'active' ? 'On' : e(words(x.module)), action];
    }), empty: 'No temples in your scope.' }), { id: 'module-enablement' }) : '';
  const missing = v.rows.reduce((n, r) => Math.max(n, r.rulesMissing), 0);
  // What needs a Ministry eye now: escalations, overdue returns, open incidents, missing cover, and module changes waiting for this person.
  const work: WorkRow[] = [
    ...v.pendingChanges.filter(ch => v.canDecide && ch.proposedBy !== v.personId).map(ch => ({ title: v.rows.find(r => r.temple.id === ch.templeId)?.temple.name ?? ch.templeId, sub: `Proposed: ${words(ch.from)} to ${words(ch.to)}`, href: '#module-enablement', action: 'Decide', attr: 'module:' + ch.templeId })),
    ...v.rows.filter(x => x.discrepanciesMinistry || x.overdueOut || x.incidentsOpen || x.uninsured).map(x => ({ title: x.temple.name, attr: 'temple:' + x.temple.id, href: ministryHeritageTempleUrl(x.temple.id), action: 'Open temple', tone: (x.discrepanciesMinistry || x.overdueOut ? 'urgent' : 'normal') as 'urgent' | 'normal',
      sub: [x.discrepanciesMinistry ? `${x.discrepanciesMinistry} discrepancy escalated to the Ministry` : '', x.overdueOut ? `${x.overdueOut} ornament(s) overdue from a ritual` : '', x.incidentsOpen ? `${x.incidentsOpen} open loss or damage incident(s)` : '', x.uninsured ? `${x.uninsured} item(s) uninsured` : ''].filter(Boolean).join(' · ') })),
  ];
  return drawer({ id: 'page-title', title: 'Temple jewellery and heritage', subtitle: `${v.scope.jurisdiction ? 'Temples in your district' : 'Temples in your state'} · ${v.today}`, close: '/ministry', back: '/ministry', backLabel: 'Ministry',
    actions: `<a class="button btn-secondary" href="${ministryHeritageRulesUrl}${v.scope.jurisdiction ? '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction) : ''}" data-ministry-heritage-rules>Rules for this module</a>`,
    body: workCard(work, 'Needs your attention', 'Nothing needs the Ministry right now: no escalations, overdue returns, open incidents or uninsured items in your temples.') +
      `<p class="note" data-heritage-rules-pending="${missing}">${missing ? `${missing} rule(s) still wait for a departmental decision. Until every rule is decided, temples can use this module only with test data.` : 'Every rule has a departmental decision.'} <a href="${ministryHeritageRulesUrl}${v.scope.jurisdiction ? '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction) : ''}">See the rules</a></p>` +
      section('Temples', table({ caption: 'Jewellery and heritage by temple', head: ['Temple', 'Register', 'Out for rituals', 'Problems', 'Insurance'], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-heritage-table' })) + modules +
      '<details class="path-more hx-about"><summary>What the Ministry sees here</summary><div class="path-more-body"><p>Read only. Register counts, recorded value (where the rule allows), items out on issue, inspections due, discrepancies, incidents and insurance status for the temples in your scope. Item descriptions, people\'s names and police references stay with each temple; nothing can be recorded or changed from here.</p></div></details>' });
}
function ministryTempleDrawer(t: MinistryTemple) {
  const items = t.items.map(x => [e(x.registerNumber) + ('description' in x && x.description ? '<br><small>' + e(String(x.description)) + '</small>' : ''), e(words(x.kind)), `<span data-ministry-item-status="${e(x.registerNumber)}:${x.status}">${statusChip(x.status)}</span>`, x.condition ? e(x.condition) : '—',
    'valueMinor' in x ? e(money(x.valueMinor as number)) : 'hidden', insuranceChip(x.insurance) + (x.inspectionDue ? ' ' + chip('Inspection due', 'warn') : '')]);
  return drawer({ id: 'ministry-heritage-temple-title', title: t.temple.name, subtitle: `${templeIdentifier(t.temple)} · ${districtName(t.temple.jurisdiction)} · read only`, close: ministryHeritageUrl, back: ministryHeritageUrl, backLabel: 'Heritage',
    body: table({ caption: 'Register', head: ['Item', 'Kind', 'Status', 'Condition', 'Value', 'Checks'], attrs: 'data-ministry-heritage-items', rows: items, empty: 'No items.' }) +
      section('Open discrepancies', table({ caption: 'Discrepancies', head: ['Number', 'Item', 'Kind', 'Status', 'Escalation'], attrs: 'data-ministry-heritage-discrepancy-list', rows: t.discrepancies.map(d => [e(d.number), e(d.registerNumber), e(words(d.kind)), e(d.status), d.escalation ? chip(d.escalation, 'danger') : '—']), empty: 'None.' })) +
      section('Incidents', table({ caption: 'Incidents', head: ['Number', 'Item', 'Kind', 'Status', 'Claim'], attrs: 'data-ministry-heritage-incident-list', rows: t.incidents.map(i => [e(i.number), e(i.registerNumber), e(i.kind) + (i.late ? ' ' + chip('late report', 'warn') : ''), e(i.status), i.claim ? e(i.claim) : '—']), empty: 'None.' })) +
      section('Insurance cover', table({ caption: 'Cover', head: ['Cover', 'Status', 'Period', 'Items'], attrs: 'data-ministry-heritage-cover-list', rows: t.coverages.map(c => [e(c.number), e(c.status), `${e(c.startDay)} to ${e(c.endDay)}`, String(c.items)]), empty: 'None.' })) });
}
type ParamSpec = { label: string; type: string; min?: number; max?: number; options?: [string, string][] };
const checks = (name: string, legend: string, options: [string, string][], chosen: string[] = []) => options.length
  ? `<fieldset><legend>${e(legend)}</legend>${options.map(([v, l]) => `<label class="inline"><input type="checkbox" name="${e(name)}[]" value="${e(v)}"${chosen.includes(v) ? ' checked' : ''}> ${e(l)}</label>`).join(' ')}</fieldset>` : '';
function paramFields(ruleId: string, current: Record<string, unknown>) {
  const rule = heritageRules.find(r => r.id === ruleId)!;
  return Object.entries(rule.parameters as Record<string, ParamSpec>).map(([k, spec]) => {
    const v = current[k];
    if (spec.type === 'int') return input('parameters.' + k, `${spec.label} (${spec.min} to ${spec.max})`, `inputmode="numeric" pattern="\\d{1,9}" value="${e(String(v ?? ''))}"`);
    if (spec.type === 'bool') return select('parameters.' + k, spec.label, [['true', 'Yes'], ['false', 'No']], String(v));
    return checks('parameters.' + k, spec.label, spec.options!, Array.isArray(v) ? v as string[] : []);
  }).join('');
}
function ministryRulesDrawer(v: RulesView, settings: HeritageSettings) {
  const rows = v.rules.map(r => {
    const def = heritageRules.find(x => x.id === r.id)!;
    const proposed = Object.keys(def.parameters).map(k => `${k}: ${JSON.stringify((settings as unknown as Record<string, unknown>)[k])}`).join('; ');
    return [`<a href="${e(ministryHeritageRuleUrl(r.id, v.scope.jurisdiction))}" data-rule="${e(r.id)}">${e(r.id)}</a><br><small>${e(def.title)}</small>`, `<small>${e(proposed)}</small>`, `<small>${e(def.rationale)}</small>`, `<small>${e(def.approver)}</small>`,
      `<span data-rule-status="${e(r.id)}:${r.approved ? (r.approved.synthetic ? 'synthetic' : 'approved') : 'pending'}">${r.approved ? (r.approved.synthetic ? chip(`Synthetic fixture v${r.approved.version}`, 'neutral') : chip(`Approved v${r.approved.version}`, 'ok')) : chip('Pending departmental decision', 'warn')}</span>`,
      r.open ? `v${r.open.version} ${e(r.open.status)}` : '—'];
  });
  return drawer({ id: 'rules-title', title: 'Jewellery and heritage rules JH-1 to JH-10', subtitle: `${v.scope.stateScope} · ${districtName(v.scope.jurisdiction)}`, close: ministryHeritageUrl, back: ministryHeritageUrl, backLabel: 'Heritage',
    body: '<p class="note">Each value is a proposal until the department issues a decision. A Ministry operator proposes a version, a different reviewer recommends, and a third person with a current authority instrument records the department\'s decision with its order reference, date and issuing authority. Production use of the module stays blocked until every rule is decided.</p>' +
      `<form class="filters filters-inline" method="get" action="${ministryHeritageRulesUrl}"><label>District <input name="jurisdiction" value="${e(v.scope.jurisdiction)}" pattern="[a-z0-9\\-]{3,64}"></label><button type="submit" class="btn-secondary">Show</button></form>` +
      table({ caption: 'Rules', head: ['Rule', 'Proposed value (in effect where not decided)', 'Rationale', 'Required approver', 'Status', 'Open version'], attrs: 'data-heritage-rules', rows, empty: '' }) });
}
function ministryRuleDrawer(v: RulesView, ruleId: string, settings: HeritageSettings) {
  const r = v.rules.find(x => x.id === ruleId)!;
  const def = heritageRules.find(x => x.id === ruleId)!;
  const open = r.open;
  const jur = hidden('jurisdiction', v.scope.jurisdiction);
  const propose = !open && v.can.propose ? section('Propose a version', form('/v1/hospitality/rules/propose', 'rule-propose', hidden('rule', ruleId) + jur +
    textarea('text', 'Rule text as the department should approve it', 'minlength="20" maxlength="1200" required', def.rule) + paramFields(ruleId, settings as unknown as Record<string, unknown>) +
    input('reason', 'Why this version', 'minlength="5" maxlength="250" required'), 'Propose version')) : '';
  const review = open?.status === 'proposed' && v.can.review ? section('Review', open.proposedBy === v.personId ? '<p>You proposed this version; a different reviewer reviews it.</p>'
    : form('/v1/hospitality/rules/review', 'rule-review', hidden('version', open.id) + select('recommendation', 'Recommendation', [['approve', 'Recommend approval'], ['reject', 'Recommend rejection']]) + input('note', 'Review note', 'minlength="5" maxlength="500" required'), 'Record review')) : '';
  const decide = open?.status === 'reviewed' && v.can.decide ? section('Record the departmental decision', open.proposedBy === v.personId || open.review?.by === v.personId
    ? '<p>You proposed or reviewed this version; a third person records the decision.</p>'
    : '<p class="note">Enter only a decision the department has actually issued, exactly as in its order.</p>' + form('/v1/hospitality/rules/decide', 'rule-decide', hidden('version', open.id) +
      select('outcome', 'Department decided', [['approved', 'Approved'], ['rejected', 'Rejected']]) + input('orderReference', 'Order reference', 'minlength="3" maxlength="80" required') +
      input('orderDate', 'Order date', 'type="date" required') + input('authority', 'Issuing authority', 'minlength="3" maxlength="120" required') + input('note', 'Note', 'minlength="5" maxlength="500" required'), 'Record decision')) : '';
  const versions = table({ caption: 'Versions', head: ['Version', 'Status', 'Parameters', 'Proposed', 'Review', 'Decision'], attrs: 'data-rule-versions',
    rows: r.versions.map(x => [String(x.version), `<span data-rule-version="${x.version}:${e(x.status)}${x.synthetic ? ':synthetic' : ''}">${e(x.status)}${x.synthetic ? ' (synthetic)' : ''}</span>`, `<small>${e(JSON.stringify(x.parameters))}</small>`, `${e(x.proposedBy)} · ${e(ist(x.proposedAt))}`,
      x.review ? `${e(x.review.by)}: ${e(x.review.recommendation)}` : '—', x.decision ? `${e(x.decision.outcome)} · ${e(x.decision.orderReference)} (${e(x.decision.orderDate)}) · ${e(x.decision.authority)} · recorded by ${e(x.decision.by)}` : '—']), empty: 'No versions yet.' });
  return drawer({ id: 'rule-title', title: `${ruleId} ${def.title}`, subtitle: r.approved ? `Approved version ${r.approved.version}${r.approved.synthetic ? ' (synthetic fixture, local only)' : ''}` : 'Pending departmental decision', back: ministryHeritageRulesUrl + '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction), backLabel: 'Rules', close: ministryHeritageRulesUrl + '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction),
    body: `<p><strong>Proposed rule:</strong> ${e(def.rule)}</p><p><strong>Rationale:</strong> ${e(def.rationale)}</p><p><strong>Required approver:</strong> ${e(def.approver)}</p>` + versions + propose + review + decide });
}
export async function heritageMinistryPage(svc: HospitalityServices, session: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams()): Promise<Routed> {
  const h = { ...need(svc), rules: svc.rules };
  // Registry operators and approvers without oversight permission reach the rules and module changes only.
  const v = await h.heritageOps.ministryView(session).catch(error => { if (error instanceof AccessError && error.status === 403) return null; throw error; });
  const main = v ? ministryPage(v) : drawer({ id: 'page-title', title: 'Temple jewellery and heritage', subtitle: 'Rules', close: '/ministry', back: '/ministry', backLabel: 'Ministry',
    actions: `<a class="button btn-secondary" href="${ministryHeritageRulesUrl}" data-ministry-heritage-rules>Rules JH-1 to JH-10</a>`, body: '<p class="note">Your assignment does not include oversight of temple jewellery and heritage; you can work on its rules.</p>' });
  if (!v && b === 'temples') return null;
  if (!b) return { main };
  if (b === 'temples' && c) return { main: ministryTempleDrawer(await h.heritageOps.ministryTemple(session, c)) };
  if (b === 'rules') {
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'JH' });
    if (!c) return { main: ministryRulesDrawer(rv, heritageDefaults) };
    if (rv.rules.some(r => r.id === c)) return { main: ministryRuleDrawer(rv, c, heritageDefaults) };
  }
  return null;
}
export { back };
export type { Choices as HeritageChoices };
