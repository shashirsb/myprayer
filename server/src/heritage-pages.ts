import { templeIdentifier } from './temple-profile.ts';
// Jewellery & Heritage (Module 15) screens: the temple register page (items, ritual issues, inspections, discrepancies, insurance cover, loss and
// damage incidents) with right-drawer flows for each, a recipient-only view for priests, and the Ministry page (counts and statuses per temple in
// scope, temple drill-down, module enablement and the JH rules). Every read and action is authorised by src/heritage.ts and src/heritage-ops.ts;
// these pages only decide what to show.
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { rupees } from './fund-policy.ts';
import type { HeritageCoverage, HeritageDiscrepancy, HeritageIncident, HeritageInspection, HeritageIssue, Valuable } from './funds-store.ts';
import { grams } from './heritage.ts';
import { conditionLabels, heritageDefaults, heritageKindLabels, heritageRules, incidentKindLabels, intakeSourceLabels, materialLabels, notifyEventLabels } from './heritage-policy.ts';
import type { HeritageSettings } from './heritage-policy.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import { chip, countLinks, section, table } from './layout.ts';
import type { PilotRules } from './pilot-rules.ts';
import type { RuleSource } from './rituals-policy.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel; scripts?: string[] } | null;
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
function registerPage(v: Overview, templeName: string) {
  const module = v.moduleState === 'active' ? '' : `<p class="note" data-heritage-module="${e(v.moduleState)}">Jewellery and heritage is <strong>${e(v.moduleState.replace('_', ' '))}</strong> for this temple: the register can be read, but nothing can be recorded until the Ministry activates the module.</p>`;
  const buttons = (v.can.intake ? `<a class="button" data-opens-drawer href="${newIntakeUrl}" data-new-intake>Record intake</a> ` : '') + (v.can.inspect ? `<a class="button btn-secondary" data-opens-drawer href="${newInspectionUrl}" data-new-inspection>Start inspection</a> ` : '')
    + (v.can.insure ? `<a class="button btn-secondary" data-opens-drawer href="${newCoverageUrl}" data-new-coverage>Insurance cover</a> ` : '') + `<a class="button btn-secondary" data-opens-drawer href="${heritageInboxUrl}" data-heritage-inbox>Notifications</a> <a class="button btn-secondary" href="/temple/heritage-records" data-heritage-records>Appraisals, imports and archives</a>`;
  if (v.mode === 'recipient') {
    const rows = v.issues.map(i => [`<a data-opens-drawer href="${e(heritageIssueUrl(i.id))}" data-heritage-issue="${e(i.number)}">${e(i.number)}</a><br><small>${e(i.registerNumber)}</small>`, e(i.occasion), e(ist(i.dueBack)), `<span data-tab-attention="${issueNeedsAttention(i)}" data-issue-status="${e(i.number)}:${i.status}">${statusChip(i.status)}</span>`]);
    return drawer({ id: 'page-title', title: 'Jewellery and heritage issued to you', subtitle: `${templeName} · ${v.today} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview', actions: `<a class="button btn-secondary" data-opens-drawer href="${heritageInboxUrl}" data-heritage-inbox>Notifications</a>`,
      body: '<p class="note" data-heritage-recipient-only>You see only the items issued to you. Acknowledge each handover, and hand the item back after the ritual; the custodian then receives it with its weight and condition.</p>' + module +
        section('Issued to you', table({ caption: 'Ritual issues to you', head: ['Issue', 'Occasion', 'Due back', 'Status'], attrs: 'data-heritage-issues', rows, empty: 'Nothing is issued to you.' })) });
  }
  const items = v.items.map(x => [`<a data-opens-drawer href="${e(heritageItemUrl(x.id))}" data-heritage-item="${e(x.registerNumber ?? x.id)}">${e(x.registerNumber ?? '(unnumbered)')}</a><br><small>${e(x.description)}</small>`,
    e(label(heritageKindLabels, x.heritage?.kind ?? '') === '' ? x.category : label(heritageKindLabels, x.heritage?.kind ?? x.category)), `<span data-tab-attention="${itemNeedsAttention(x, v)}" data-heritage-status="${e(x.registerNumber ?? x.id)}:${x.status}">${statusChip(x.status)}</span>${x.pendingRevaluation ? ' ' + chip('Revaluation pending', 'warn') : ''}${x.openIncident ? ' ' + chip(x.openIncident.kind, 'danger') : ''}`,
    x.condition ? e(label(conditionLabels, x.condition)) : '—', x.valuation ? e(money(x.valuation.valueMinor)) : chip('Not valued', 'warn'), x.custodian ? e(x.custodian) : '—',
    `<span data-heritage-cover="${e(x.registerNumber ?? x.id)}:${e(v.insurance[x.id]?.state ?? 'not_required')}">${insuranceChip(v.insurance[x.id]?.state ?? 'not_required')}</span>${x.inspectionDue ? ' ' + chip('Inspection due', 'warn') : ''}${x.revaluationDue ? ' ' + chip('Revaluation due', 'warn') : ''}`]);
  const issues = v.issues.map(i => [`<a data-opens-drawer href="${e(heritageIssueUrl(i.id))}" data-heritage-issue="${e(i.number)}">${e(i.number)}</a><br><small>${e(i.registerNumber)}</small>`, e(i.occasion), e(i.recipient), e(ist(i.dueBack)) + (i.overdueAt ? ' ' + chip('Overdue', 'danger') : ''), `<span data-tab-attention="${issueNeedsAttention(i)}" data-issue-status="${e(i.number)}:${i.status}">${statusChip(i.status)}</span>`]);
  const insp = v.inspections.map(i => [`<a data-opens-drawer href="${e(heritageInspectionUrl(i.id))}" data-heritage-inspection="${e(i.number)}">${e(i.number)}</a>`, e(i.inspector), `${i.lines.filter(l => l.outcome).length} of ${i.lines.length} recorded`, `<span data-tab-attention="${i.status !== 'countersigned'}" data-inspection-status="${e(i.number)}:${i.status}">${statusChip(i.status)}</span>`]);
  const disc = v.discrepancies.map(d => [`<a data-opens-drawer href="${e(heritageDiscrepancyUrl(d.id))}" data-heritage-discrepancy="${e(d.number)}">${e(d.number)}</a><br><small>${e(d.registerNumber)}</small>`, e(words(d.kind)), e(d.owner), `${e(d.dueDay)}${d.escalation ? ' ' + chip('Escalated: ' + d.escalation, 'danger') : ''}`, `<span data-tab-attention="${d.status !== 'closed'}" data-discrepancy-status="${e(d.number)}:${d.status}">${statusChip(d.status)}</span>`]);
  const cov = v.coverages.map(c => [`<a data-opens-drawer href="${e(heritageCoverageUrl(c.id))}" data-heritage-coverage="${e(c.number)}">${e(c.number)}</a>`, e(c.insurerName), `${e(c.startDay)} to ${e(c.endDay)}`, e(money(c.sumInsuredMinor)) + (v.underInsured.includes(c.id) ? ' ' + chip('Under-insured', 'warn') : ''),
    `<span data-tab-attention="${['proposed','approved'].includes(c.status) || (c.status === 'bound' && (v.underInsured.includes(c.id) || c.endDay < v.today))}" data-coverage-status="${e(c.number)}:${c.status}">${statusChip(c.status)}</span>`]);
  const inc = v.incidents.map(i => [`<a data-opens-drawer href="${e(heritageIncidentUrl(i.id))}" data-heritage-incident="${e(i.number)}">${e(i.number)}</a><br><small>${e(i.registerNumber)}</small>`, e(i.kind) + (i.lateReport ? ' ' + chip('Late report', 'warn') : ''), e(ist(i.reportedAt)), `<span data-tab-attention="${!['closed','written_off'].includes(i.status)}" data-incident-status="${e(i.number)}:${i.status}">${statusChip(i.status)}</span>`]);
  return drawer({ id: 'page-title', title: 'Jewellery and heritage', subtitle: `${templeName} · today ${v.today} · Asia/Kolkata (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview', actions: buttons,
    body: module + countLinks('Heritage register', [[v.items.length, 'Registered items', 'register'],
      [v.items.filter(x => x.inspectionDue).length, 'Inspection due', 'register'],
      [v.issues.filter(i => i.overdueAt).length, 'Issues marked overdue', 'issues'],
      [v.discrepancies.length, 'Discrepancies recorded', 'discrepancies']]) +
      '<details class="note"><summary>Custody, valuation and approvals</summary><p>The temple\'s register of jewellery, ornaments and heritage items: intake and custody (the same register as hundi finds), valuation history, authorised ritual issue and return, periodic inspections, insurance cover and loss or damage incidents. Every change names who did it, and the person who approves is never the person who asked.</p></details>' + rulesNote(v.sources, v.productionReady) +
      section('Register', table({ caption: 'Register', head: ['Item', 'Kind', 'Status', 'Condition', 'Value', 'Custodian', 'Cover and checks'], attrs: 'data-heritage-items', rows: items, empty: 'No items in the register.' }), { id: 'register' }) +
      section('Ritual issues', table({ caption: 'Ritual issues', head: ['Issue', 'Occasion', 'Recipient', 'Due back', 'Status'], attrs: 'data-heritage-issues', rows: issues, empty: 'No issues.' }), { id: 'issues' }) +
      section('Inspections', table({ caption: 'Inventory and condition inspections', head: ['Inspection', 'Inspector', 'Lines', 'Status'], attrs: 'data-heritage-inspections', rows: insp, empty: 'No inspections yet.' }), { id: 'inspections' }) +
      section('Discrepancies', table({ caption: 'Discrepancies', head: ['Discrepancy', 'Kind', 'Owner', 'Response due', 'Status'], attrs: 'data-heritage-discrepancies', rows: disc, empty: 'No discrepancies.' }), { id: 'discrepancies' }) +
      section('Insurance cover', table({ caption: 'Insurance cover (simulated insurer)', head: ['Cover', 'Insurer', 'Period', 'Sum insured', 'Status'], attrs: 'data-heritage-coverages', rows: cov, empty: 'No cover recorded.' }), { id: 'insurance-cover' }) +
      section('Loss and damage', table({ caption: 'Loss, theft and damage incidents', head: ['Incident', 'Kind', 'Reported', 'Status'], attrs: 'data-heritage-incidents', rows: inc, empty: 'No incidents.' }), { id: 'loss-and-damage' }) });
}

function intakeDrawer(v: Overview) {
  const s = v.settings;
  const body = !v.can.intake ? '<p>Intake is recorded by an asset custodian.</p>' : form('/v1/heritage/intake', 'heritage-intake', hidden('requestKey', key('jhi')) +
    select('source', 'Source', intakeSourceLabels) + input('reference', 'Source reference (gift receipt or deed, register page, or transfer order)', 'required minlength="3" maxlength="64"') +
    select('kind', 'Kind', heritageKindLabels.filter(([k]) => s.intakeKinds.includes(k))) + select('material', 'Material', materialLabels) +
    input('description', 'Description', 'required minlength="5" maxlength="200"') + input('quantity', 'Quantity', 'inputmode="numeric" pattern="\\d{1,3}" value="1"') +
    input('weight', `Weight in grams${s.weightRequired ? ' (required)' : ''}`, `inputmode="decimal" pattern="\\d{1,6}(\\.\\d{1,3})?"${s.weightRequired ? ' required' : ''}`) +
    input('purity', 'Purity or hallmark (optional)', 'maxlength="40"') + input('deity', 'Deity or shrine (optional)', 'maxlength="80"') +
    input('evidenceRef', `Evidence reference: photograph or register page${s.evidenceRefRequired ? ' (required)' : ''}`, `maxlength="64"${s.evidenceRefRequired ? ' required' : ''}`) +
    select('condition', 'Condition', conditionLabels) + input('assetNumber', 'Linked asset number (optional)', 'maxlength="64"') +
    '<p class="consequence">The item gets its register number now and waits for a different asset custodian to take it into custody; nothing else can happen to it first.</p>', 'Record intake');
  return drawer({ id: 'heritage-intake-title', title: 'Record intake', subtitle: 'Gift, existing inventory or transfer in (JH-1)', close: heritageUrl, body });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Item drawer
const valuationTable = (v: Valuable) => table({ caption: 'Valuation history', head: ['When', 'Value', 'Basis', 'By', 'Status'], numeric: [1], attrs: 'data-valuation-history',
  rows: (v.valuations ?? (v.valuation ? [{ ...v.valuation, kind: 'initial' as const, status: 'applied' as const }] : [])).map(x => [e(ist(x.at)), e(money(x.valueMinor)) + (x.previousMinor !== undefined ? `<br><small>was ${e(money(x.previousMinor))}, ${((x.changePermille ?? 0) / 10).toFixed(1)}% change</small>` : ''),
    e(x.basis), e(x.by), `<span data-valuation-status="${x.kind}:${x.status}">${statusChip(x.status)}</span>${'decidedBy' in x && x.decidedBy ? '<br><small>decided by ' + e(x.decidedBy) + '</small>' : ''}`]), empty: 'Not valued yet.' });
function itemDrawer(d: ItemView, c: Choices | null) {
  const v = d.valuable, k = d.can, s = d.settings;
  const facts = kv([['Register number', e(v.registerNumber ?? v.id)], ['Status', `<span data-item-status="${v.status}">${statusChip(v.status)}</span>`], ['Description', e(v.description)], ['Kind', e(label(heritageKindLabels, v.heritage?.kind ?? v.category))],
    ['Material', v.heritage ? e(label(materialLabels, v.heritage.material)) : ''], ['Quantity', String(v.quantity)], ['Weight', e(grams(v.weightMilligrams))], ['Condition', v.condition ? e(label(conditionLabels, v.condition)) : '—'], ['Custodian', e(v.custodian ?? '—')],
    ['Location', e(v.location ?? '—')], ['Recorded value', e(money(v.valuation?.valueMinor))], ['Insurance', `<span data-item-cover="${e(d.insurance.state)}">${insuranceChip(d.insurance.state)}</span>${d.insurance.coverNumber ? ' ' + e(d.insurance.coverNumber) + ' to ' + e(d.insurance.endDay ?? '') : ''}`],
    ['Last inspected', v.lastInspectedAt ? e(ist(v.lastInspectedAt)) : 'Never'], ['Origin', d.origin ? (d.origin.kind === 'hundi' ? `Hundi opening ${e(d.origin.number)}` : `Intake ${e(d.origin.number)} · ${e(label(intakeSourceLabels, d.origin.source))} · ${e(d.origin.reference)}`) : '—']]);
  const receive = k.receive ? section('Take into custody', form('/v1/hundi/valuables/custody', 'valuable-custody', hidden('valuable', v.id) + input('registerRef', 'Register reference', 'required maxlength="64"') + input('location', 'Location', 'maxlength="120" value="Temple strongroom"'), 'Take custody')
    + '<p class="consequence">A person other than the one who recorded the item takes custody.</p>') : '';
  const value = k.value ? section(v.valuation ? 'Revalue' : 'Value', form('/v1/heritage/valuation', 'heritage-value', hidden('valuable', v.id) + input('value', 'Value (₹)', 'required inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"') + input('basis', 'Basis (assay report, market rate, appraisal)', 'required minlength="5" maxlength="200"'),
    v.valuation ? 'Record revaluation' : 'Record value') + (v.valuation ? `<p class="consequence">A change of more than ${s.revaluationApprovalPercent}%${s.revaluationAlwaysApproved ? ' (every revaluation, by the rule in effect)' : ''} waits for a different approver.</p>` : '')) : '';
  const pending = v.pendingRevaluation ? section('Revaluation awaiting approval', k.decideRevaluation ? form('/v1/heritage/revaluation/decide', 'heritage-revaluation-decide', hidden('valuable', v.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Record decision')
    : '<p class="note" data-revaluation-pending>A person other than the valuer, the custodian and the recorder decides this.</p>') : '';
  const issueForm = k.requestIssue && c ? section('Request ritual issue', form('/v1/heritage/issues', 'heritage-issue-request', hidden('valuable', v.id) + hidden('requestKey', key('jis')) +
    select('recipient', 'Priest (current ritual assignment here)', c.recipients.filter(p => p !== v.custodian).map(p => [p, p] as [string, string])) + input('purpose', 'Purpose', 'required minlength="5" maxlength="200"') + input('occasion', 'Occasion', 'required minlength="3" maxlength="120"') +
    (c.occurrences.length ? select('occurrence', 'Scheduled ritual (optional)', [['', 'None'], ...c.occurrences.map(o => [o.number, `${o.number} · ${o.name} · ${o.day} ${o.start}`] as [string, string])]).replace(' required', '') : '') +
    input('outAt', 'Out from (IST)', 'required type="datetime-local"') + input('dueBack', `Back by (IST, at most ${s.maxIssueHours} hours later)`, 'required type="datetime-local"'), 'Request issue')) : '';
  const hand = k.handOver && d.issue ? section('Hand over', `<p>Issue <a data-opens-drawer href="${e(heritageIssueUrl(d.issue.id))}">${e(d.issue.number)}</a> is authorised for ${e(d.issue.recipient)}.</p>`) : '';
  const incident = k.report ? section('Report loss, theft or damage', form('/v1/heritage/incidents', 'heritage-incident-report', hidden('valuable', v.id) + hidden('requestKey', key('jld')) +
    select('kind', 'Kind', incidentKindLabels.filter(([x]) => s.incidentKinds.includes(x))) + input('discoveredAt', 'Discovered (IST)', 'required type="datetime-local"') + textarea('description', 'What happened', 'required minlength="10" maxlength="400"') +
    input('policeReference', `Police complaint reference${s.policeReferenceForTheft ? ' (required for theft)' : ''}`, 'maxlength="64"'), 'Report')) : '';
  const rel = (title: string, rows: string[][], head: string[], attr: string) => rows.length ? section(title, table({ caption: title, head, rows, attrs: attr, empty: '' })) : '';
  const related = rel('Ritual issues', d.issues.map(i => [`<a data-opens-drawer href="${e(heritageIssueUrl(i.id))}">${e(i.number)}</a>`, e(i.occasion), e(i.recipient), statusChip(i.status)]), ['Issue', 'Occasion', 'Recipient', 'Status'], 'data-item-issues')
    + rel('Inspections', d.inspections.map(i => [`<a data-opens-drawer href="${e(heritageInspectionUrl(i.id))}">${e(i.number)}</a>`, e(i.inspector), e(i.line.outcome ?? 'not yet recorded'), statusChip(i.status)]), ['Inspection', 'Inspector', 'Found', 'Status'], 'data-item-inspections')
    + rel('Discrepancies', d.discrepancies.map(x => [`<a data-opens-drawer href="${e(heritageDiscrepancyUrl(x.id))}">${e(x.number)}</a>`, e(words(x.kind)), e(x.owner), statusChip(x.status)]), ['Discrepancy', 'Kind', 'Owner', 'Status'], 'data-item-discrepancies')
    + rel('Insurance cover', d.coverages.map(x => [`<a data-opens-drawer href="${e(heritageCoverageUrl(x.id))}">${e(x.number)}</a>`, `${e(x.startDay)} to ${e(x.endDay)}`, e(money(x.sumInsuredMinor)), statusChip(x.status)]), ['Cover', 'Period', 'Sum insured', 'Status'], 'data-item-coverages')
    + rel('Incidents', d.incidents.map(x => [`<a data-opens-drawer href="${e(heritageIncidentUrl(x.id))}">${e(x.number)}</a>`, e(x.kind), e(ist(x.reportedAt)), statusChip(x.status)]), ['Incident', 'Kind', 'Reported', 'Status'], 'data-item-incidents');
  return drawer({ id: 'heritage-item-title', title: v.registerNumber ?? 'Item', subtitle: v.description, close: heritageUrl, body: facts + receive + pending + value + issueForm + hand + incident + section('Valuation history', valuationTable(v)) + related +
    section('Custody and change history', v.history?.length ? historyList(v.history) : '<p>No history.</p>') + trail(d.events) });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Detail drawers
function issueDrawer(d: DetailView) {
  const i = d.doc as unknown as HeritageIssue, k = d.can, me = d.personId, item = d.item;
  const custodian = item?.custodian;
  const sign = (action: string, name: string, fields: string, text: string, secondary = false) => form(action, name, hidden('issue', i.id) + fields, text, secondary);
  const authorise = i.status === 'requested' ? section('Authorisation', k.authorise && ![i.requestedBy, i.recipient, custodian].includes(me)
    ? sign('/v1/heritage/issues/authorise', 'heritage-issue-authorise', select('decision', 'Decision', [['authorise', 'Authorise'], ['reject', 'Reject']]) + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Record decision')
    : '<p class="note" data-issue-awaiting>A person with policy approval power who is not the requester, the custodian or the recipient authorises this.</p>') : '';
  const hand = i.status === 'authorised' && k.custody && custodian === me && i.recipient !== me ? section('Hand over', sign('/v1/heritage/issues/handover', 'heritage-issue-handover',
    input('weight', 'Weight handed over (g)', `inputmode="decimal" pattern="\\d{1,6}(\\.\\d{1,3})?"${item?.weightMilligrams !== undefined ? ' required' : ''}`) + select('condition', 'Condition', conditionLabels, item?.condition ?? 'good'), 'Hand over')) : '';
  const ack = i.status === 'handed_over' && i.recipient === me ? section('Acknowledge receipt', sign('/v1/heritage/issues/acknowledge', 'heritage-issue-acknowledge', '', 'I have received this item')) : '';
  const offer = i.status === 'issued' && i.recipient === me ? section('Hand back', sign('/v1/heritage/issues/return', 'heritage-issue-return', input('note', 'Note (optional)', 'maxlength="300"'), 'Hand back to the custodian')) : '';
  const receive = i.status === 'return_offered' && k.custody && custodian === me && i.recipient !== me ? section('Receive back', sign('/v1/heritage/issues/receive', 'heritage-issue-receive',
    input('weight', 'Weight now (g)', `inputmode="decimal" pattern="\\d{1,6}(\\.\\d{1,3})?"${i.handover?.weightMilligrams !== undefined ? ' required' : ''}`) + select('condition', 'Condition now', conditionLabels, item?.condition ?? 'good') + input('note', 'Note (optional)', 'maxlength="300"'), 'Receive')
    + `<p class="consequence">A weight outside ${d.settings.weightTolerancePermille}‰ of the handover weight, or a worse condition, raises a discrepancy at once.</p>`) : '';
  const cancel = ['requested', 'authorised'].includes(i.status) && (i.requestedBy === me || k.authorise) ? section('Cancel', sign('/v1/heritage/issues/cancel', 'heritage-issue-cancel', input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Cancel issue', true)) : '';
  return drawer({ id: 'heritage-issue-title', title: i.number, subtitle: `${i.registerNumber} · ${words(i.status)}`, close: heritageUrl, body: kv([['Item', `<a data-opens-drawer href="${e(heritageItemUrl(i.valuableId))}">${e(i.registerNumber)}</a>`], ['Status', `<span data-issue-state="${i.status}">${statusChip(i.status)}</span>`],
    ['Purpose', e(i.purpose)], ['Occasion', e(i.occasion)], ['Recipient', e(i.recipient)], ['Requested by', e(i.requestedBy)], ['Out from', e(ist(i.outAt))], ['Back by', e(ist(i.dueBack))], ['Overdue since', i.overdueAt ? e(ist(i.overdueAt)) : ''],
    ['Authorised by', i.authorisation ? e(i.authorisation.by) + (i.authorisation.authorityReference ? ' · ' + e(i.authorisation.authorityReference) : '') : ''], ['Handed over', i.handover ? `${e(i.handover.by)} · ${e(grams(i.handover.weightMilligrams))} · ${e(i.handover.condition)}` : ''],
    ['Acknowledged', i.acknowledgement ? e(i.acknowledgement.by) + ' · ' + e(ist(i.acknowledgement.at)) : ''], ['Received back', i.receipt ? `${e(i.receipt.by)} · ${e(grams(i.receipt.weightMilligrams))} · ${e(i.receipt.condition)}` : '']]) +
    authorise + hand + ack + offer + receive + cancel + section('History', historyList(i.history)) + trail(d.events) });
}
function inspectionDrawer(d: DetailView) {
  const i = d.doc as unknown as HeritageInspection, me = d.personId;
  const mine = i.inspector === me && i.status === 'open';
  const rows = i.lines.map(l => [`<a data-opens-drawer href="${e(heritageItemUrl(l.valuableId))}">${e(l.registerNumber)}</a><br><small>${e(words(l.expected.status))} · ${e(l.expected.location ?? 'no location')} · ${e(grams(l.expected.weightMilligrams))} · ${e(l.expected.condition ?? '')}</small>`,
    l.outcome ? `<span data-line-outcome="${e(l.registerNumber)}:${l.outcome}">${statusChip(l.outcome === 'present' ? 'in_custody' : 'lost').replace(/>[^<]*</, `>${e(words(l.outcome))}<`)}</span><br><small>${e(grams(l.weightMilligrams))} · ${e(l.condition ?? '')} · ${e(l.location ?? '')}${l.discrepancyIds?.length ? ' · ' + l.discrepancyIds.length + ' discrepancy' : ''}</small>`
      : mine ? `<details><summary>Record</summary>${form('/v1/heritage/inspections/line', 'heritage-inspection-line', hidden('inspection', i.id) + hidden('valuable', l.valuableId) + select('outcome', 'Found', [['present', 'Present'], ['missing', 'Missing'], ['out_on_issue', 'Out on issue']]) +
        input('weight', 'Weight (g)', 'inputmode="decimal" pattern="\\d{1,6}(\\.\\d{1,3})?"') + select('condition', 'Condition', conditionLabels, l.expected.condition ?? 'good') + input('location', 'Location', `maxlength="120" value="${e(l.expected.location ?? '')}"`) + input('note', 'Note (required if missing)', 'maxlength="300"'), 'Record line')}</details>` : '—']);
  const submit = mine ? section('Submit', form('/v1/heritage/inspections/submit', 'heritage-inspection-submit', hidden('inspection', i.id), 'Submit inspection') + `<p class="consequence">${i.lines.filter(l => !l.outcome).length} line(s) still to record.${d.settings.inspectionCountersign ? ' A different approver then countersigns.' : ''}</p>`) : '';
  const counter = i.status === 'submitted' ? section('Countersignature', d.can.authorise && i.inspector !== me ? form('/v1/heritage/inspections/countersign', 'heritage-inspection-countersign', hidden('inspection', i.id) + select('decision', 'Decision', [['countersign', 'Countersign'], ['return', 'Return']]) + input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record decision')
    : '<p class="note" data-inspection-awaiting>A person with policy approval power who is not the inspector countersigns.</p>') : '';
  return drawer({ id: 'heritage-inspection-title', title: i.number, subtitle: `Inspector ${i.inspector} · ${words(i.status)}`, close: heritageUrl, body: `<p data-inspection-state="${i.status}">${statusChip(i.status)}</p>` +
    table({ caption: 'Items in this inspection', head: ['Item (as expected)', 'Found'], attrs: 'data-inspection-lines', rows, empty: 'No lines.' }) + submit + counter + section('History', historyList(i.history)) + trail(d.events) });
}
function discrepancyDrawer(d: DetailView) {
  const x = d.doc as unknown as HeritageDiscrepancy, me = d.personId;
  const actions: [string,string][] = x.kind === 'missing' ? [] : [['explained', 'Explained'], ['corrected', 'Record corrected']];
  if (d.reports.length) actions.push(['incident', 'Reported as an incident']);
  const respond = x.status === 'open' && x.owner === me && d.can.custody ? section('Respond', !actions.length
    ? `<p>Report the loss or theft before responding. <a data-opens-drawer href="${e(heritageItemUrl(x.valuableId))}">Open ${e(x.registerNumber)}</a> and choose Report loss, theft or damage. Then return here to select the report.</p>`
    : form('/v1/heritage/discrepancies/respond', 'heritage-discrepancy-respond', hidden('discrepancy', x.id) + select('action', 'Action', actions) +
    textarea('explanation', 'Explanation', 'required minlength="10" maxlength="400"') + (d.reports.length
      ? select('incident', 'Incident for this item', [['', 'Choose a report'], ...d.reports.map((i): [string,string] => [i.id, i.number + ' · ' + words(i.kind) + ' · ' + words(i.status)])]) : ''), 'Record response') + (x.kind === 'missing' ? '<p class="consequence">A missing item needs a loss or theft report; it closes only when that incident is closed.</p>' : '')) : '';
  const decide = x.status === 'responded' ? section('Decision', d.can.approve && ![x.owner, x.response?.by].includes(me) ? form('/v1/heritage/discrepancies/decide', 'heritage-discrepancy-decide', hidden('discrepancy', x.id) + select('decision', 'Decision', [['close', 'Close'], ['send_back', 'Send back']]) + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Record decision')
    : '<p class="note" data-discrepancy-awaiting>A person with adjustment approval power who is neither the owner nor the responder decides.</p>') : '';
  return drawer({ id: 'heritage-discrepancy-title', title: x.number, subtitle: `${x.registerNumber} · ${words(x.kind)}`, close: heritageUrl, body: kv([['Item', `<a data-opens-drawer href="${e(heritageItemUrl(x.valuableId))}">${e(x.registerNumber)}</a>`], ['Status', `<span data-discrepancy-state="${x.status}">${statusChip(x.status)}</span>`], ['Source', e(x.source.number)],
    ['Facts', e(Object.entries(x.facts).map(([k, v]) => k + ' ' + v).join(', '))], ['Owner', e(x.owner)], ['Response due', e(x.dueDay)], ['Escalation', x.escalation ? chip(x.escalation, 'danger') : ''], ['Response', x.response ? e(x.response.by + ': ' + x.response.explanation) : ''],
    ['Closed by', x.closure ? e(x.closure.by) + ' · ' + e(x.closure.reason) : '']]) + respond + decide + section('History', historyList(x.history)) + trail(d.events) });
}
function coverageDrawer(d: DetailView) {
  const c = d.doc as unknown as HeritageCoverage, me = d.personId;
  const decide = c.status === 'proposed' ? section('Approval', d.can.approve && c.proposedBy !== me ? form('/v1/heritage/coverages/decide', 'heritage-coverage-decide', hidden('coverage', c.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Record decision')
    : '<p class="note" data-coverage-awaiting>A person with adjustment approval power other than the proposer approves.</p>') : '';
  const bind = c.status === 'approved' && d.can.insure ? section('Bind with the insurer', form('/v1/heritage/coverages/bind', 'heritage-coverage-bind', hidden('coverage', c.id), 'Bind (simulated insurer)') + '<p class="consequence">No real insurer is connected: this records a synthetic policy reference.</p>') : '';
  const renew = ['bound', 'renewed'].includes(c.status) && d.can.insure ? section('Renew', form('/v1/heritage/coverages/renew', 'heritage-coverage-renew', hidden('coverage', c.id) + hidden('requestKey', key('jcv')) + input('startDay', 'New start', 'required type="date"') + input('endDay', 'New end', 'required type="date"') +
    input('sumInsured', 'Sum insured (₹)', 'required inputmode="decimal"') + input('premium', 'Premium (₹)', 'required inputmode="decimal"'), 'Propose renewal')) : '';
  return drawer({ id: 'heritage-coverage-title', title: c.number, subtitle: `${c.insurerName} · ${words(c.status)}`, close: heritageUrl, body: kv([['Status', `<span data-coverage-state="${c.status}">${statusChip(c.status)}</span>`], ['Period', `${e(c.startDay)} to ${e(c.endDay)}`], ['Sum insured', e(money(c.sumInsuredMinor))], ['Premium', e(money(c.premiumMinor))],
    ['Proposed by', e(c.proposedBy)], ['Approved by', c.approval ? e(c.approval.by) : ''], ['Policy reference', c.binding ? e(c.binding.policyReference) + ' (simulated)' : ''], ['Renewal of', c.renewalOf ? e(c.renewalOf) : ''], ['Items', c.items.map(id => `<a data-opens-drawer href="${e(heritageItemUrl(id))}">${e(id.slice(0, 8))}</a>`).join(', ')]]) +
    decide + bind + renew + section('History', historyList(c.history)) + trail(d.events) });
}
function incidentDrawer(d: DetailView) {
  const i = d.doc as unknown as HeritageIncident, me = d.personId, k = d.can, open = i.open;
  const note = open && (k.custody || k.approve) ? section('Add an investigation note', form('/v1/heritage/incidents/note', 'heritage-incident-note', hidden('incident', i.id) + textarea('note', 'Note', 'required minlength="5" maxlength="400"'), 'Add note')) : '';
  const claim = open && k.insure && !i.claim ? section('Insurance claim', d.coverages.length ? form('/v1/heritage/incidents/claim', 'heritage-incident-claim', hidden('incident', i.id) + select('coverage', 'Cover', d.coverages.map(c => [c.id, `${c.number} · to ${c.endDay}`] as [string, string])), 'Lodge claim (simulated insurer)') : '<p class="note">No bound cover includes this item for the discovery date.</p>') : '';
  const decideClaim = i.claim?.status === 'lodged' && k.insure && !d.settings.ministryShowsValues === false ? '' : '';
  void decideClaim;
  const simulate = i.claim?.status === 'lodged' && k.insure ? section('Insurer decision (local simulator)', form('/v1/heritage/incidents/claim/decide', 'heritage-claim-decide', hidden('incident', i.id) + select('outcome', 'Insurer decides', [['settled', 'Settled in full'], ['repudiated', 'Repudiated']]), 'Record insurer decision', true)) : '';
  const recover = open && i.kind !== 'damage' && d.item?.status === 'lost' && k.custody ? section('Record recovery', form('/v1/heritage/incidents/recover', 'heritage-incident-recover', hidden('incident', i.id) + input('weight', 'Weight found (g)', 'inputmode="decimal" pattern="\\d{1,6}(\\.\\d{1,3})?"') + select('condition', 'Condition', conditionLabels) + textarea('note', 'How it was found', 'required minlength="5" maxlength="300"'), 'Record recovery')) : '';
  const repair = open && i.kind === 'damage' && ['reported', 'investigating'].includes(i.status) && k.custody ? section('Record repair', form('/v1/heritage/incidents/repair', 'heritage-incident-repair', hidden('incident', i.id) + select('condition', 'Condition after repair', conditionLabels.filter(([x]) => x !== 'damaged')) + input('workReference', 'Work order or invoice reference', 'required maxlength="64"') + textarea('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record repair')) : '';
  const outcomes: [string, string][] = i.status === 'recovered' ? [['recovered', 'Close as recovered'], ['written_off', 'Write off']] : i.status === 'repaired' ? [['repaired', 'Close as repaired'], ['written_off', 'Write off']]
    : [['no_loss', 'Close: no loss (reported in error)'], ['written_off', 'Write off']];
  const close = open ? section('Closure', k.approve && ![i.reportedBy, d.item?.custodian].includes(me) ? form('/v1/heritage/incidents/close', 'heritage-incident-close', hidden('incident', i.id) + select('outcome', 'Outcome', outcomes) + input('reason', 'Reason', 'required minlength="5" maxlength="300"'), 'Close incident')
    : '<p class="note" data-incident-awaiting>A person with adjustment approval power who neither reported it nor holds the item closes it.</p>') : '';
  return drawer({ id: 'heritage-incident-title', title: i.number, subtitle: `${i.registerNumber} · ${i.kind} · ${words(i.status)}`, close: heritageUrl, body: kv([['Item', `<a data-opens-drawer href="${e(heritageItemUrl(i.valuableId))}">${e(i.registerNumber)}</a>`], ['Status', `<span data-incident-state="${i.status}">${statusChip(i.status)}</span>`],
    ['Discovered', e(ist(i.discoveredAt))], ['Reported', `${e(i.reportedBy)} · ${e(ist(i.reportedAt))}${i.lateReport ? ' ' + chip('Late', 'warn') : ''}`], ['Description', e(i.description)], ['Police reference', i.policeReference ? e(i.policeReference) : ''],
    ['Escalation', i.escalation ? chip('Ministry', 'danger') : ''], ['Claim', i.claim ? `${e(i.claim.coverageNumber)} · ${e(i.claim.insurerRef)} · ${e(money(i.claim.amountMinor))} · ${e(i.claim.status)}${i.claim.settledMinor !== undefined ? ' · ' + e(money(i.claim.settledMinor)) : ''} (simulated)` : ''],
    ['Recovery', i.recovery ? `${e(i.recovery.by)} · ${e(i.recovery.condition)}` : ''], ['Repair', i.repair ? `${e(i.repair.by)} · ${e(i.repair.condition)} · ${e(i.repair.workReference)}` : ''], ['Closure', i.closure ? `${e(i.closure.by)} · ${e(i.closure.outcome)} · ${e(i.closure.reason)}` : '']]) +
    section('Notes', i.notes.length ? `<ul data-incident-notes>${i.notes.map(n => `<li>${e(ist(n.at))} · ${e(n.by)}: ${e(n.note)}</li>`).join('')}</ul>` : '<p>No notes.</p>') + note + claim + simulate + recover + repair + close + section('History', historyList(i.history)) + trail(d.events) });
}
function newInspectionDrawer(v: Overview) {
  return drawer({ id: 'heritage-inspection-new-title', title: 'Start an inspection', subtitle: `JH-5 · every ${v.settings.inspectionIntervalDays} days`, close: heritageUrl, body: !v.can.inspect ? '<p>Inspections are carried out by valuers and custodians who do not hold the items in scope.</p>' :
    form('/v1/heritage/inspections', 'heritage-inspection-start', hidden('requestKey', key('jin')) + select('scope', 'Scope', [['due', 'Items due for inspection'], ['all', 'Every item in the register']]), 'Start inspection') +
    `<p class="consequence">The inspection lists the items with their expected status, location, weight and condition.${v.settings.inspectorMayHoldItems ? '' : ' You cannot inspect while you hold any item in scope.'}${v.settings.inspectionCountersign ? ' A different approver countersigns it.' : ''}</p>` });
}
function newCoverageDrawer(v: Overview) {
  const options = v.items.filter(x => x.valuation && ['awaiting_custody', 'in_custody', 'transfer_pending', 'disposal_pending', 'issued', 'lost'].includes(x.status));
  return drawer({ id: 'heritage-coverage-new-title', title: 'Propose insurance cover', subtitle: 'JH-7 · simulated insurer', close: heritageUrl, body: !v.can.insure ? '<p>Cover is proposed by an accountant.</p>' : form('/v1/heritage/coverages', 'heritage-coverage-propose', hidden('requestKey', key('jcv')) +
    select('insurer', 'Insurer (simulated)', v.kinds.insurers) + input('startDay', 'Start', 'required type="date"') + input('endDay', 'End', 'required type="date"') + input('sumInsured', 'Sum insured (₹)', 'required inputmode="decimal"') + input('premium', 'Premium (₹)', 'required inputmode="decimal"') +
    `<fieldset><legend>Items covered (valued items only)</legend>${options.map(x => `<label class="inline"><input type="checkbox" name="items[]" value="${e(x.id)}"> ${e(x.registerNumber ?? x.id)} · ${e(money(x.valuation?.valueMinor))}${(v.insurance[x.id]?.needs ? ' · needs cover' : '')}</label>`).join(' ')}</fieldset>`, 'Propose cover') +
    '<p class="consequence">An accountant proposes; a different approver approves; binding records a synthetic policy reference from the simulated insurer.</p>' });
}
function inboxDrawer(v: Inbox) {
  const rows = v.notifications.map(n => [`<span data-heritage-notification="${e(n.kind)}${n.readAt ? ':read' : ':unread'}">${e(label(notifyEventLabels, n.kind))}</span><br><small>${e(ist(n.createdAt))}</small>`, `<strong>${e(n.title)}</strong><br>${e(n.body)}`,
    n.readAt ? chip('Read', 'neutral') : form('/v1/heritage/notifications/read', 'heritage-notification-read', hidden('notification', n.id), 'Mark read', true)]);
  return drawer({ id: 'heritage-inbox-title', title: 'Heritage notifications', subtitle: v.personId, close: heritageUrl, body: table({ caption: 'Your notifications', head: ['Event', 'Message', ''], attrs: 'data-heritage-inbox-list', rows, empty: 'No notifications.' }) });
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
export async function heritageTemplePage(svc: HospitalityServices, session: string, name: string, [b, c]: (string | undefined)[]): Promise<Routed> {
  const h = need(svc);
  const v = await h.heritageOps.overview(session);
  const main = registerPage(v, name);
  if (!b) return { main };
  if (b === 'new' && !c) return { main, drawer: intakeDrawer(v) };
  if (b === 'notifications' && !c) return { main, drawer: inboxDrawer(await h.heritageOps.notifications(session)) };
  if (b === 'inspections' && c === 'new') return { main, drawer: newInspectionDrawer(v) };
  if (b === 'coverages' && c === 'new') return { main, drawer: newCoverageDrawer(v) };
  if (!c) return null;
  if (b === 'items') {
    const d = await optional(() => h.heritageOps.item(session, c));
    if (!d) return null;
    const choices = d.can.requestIssue ? await optional(() => h.heritageOps.choices(session)) : null;
    return { main, drawer: itemDrawer(d, choices) };
  }
  const kinds = { issues: 'issue', inspections: 'inspection', discrepancies: 'discrepancy', coverages: 'coverage', incidents: 'incident' } as const;
  const kind = (kinds as Record<string, 'issue' | 'inspection' | 'discrepancy' | 'coverage' | 'incident'>)[b];
  if (!kind) return null;
  const d = await optional(() => h.heritageOps.detail(session, kind, c));
  if (!d) return null;
  return { main, drawer: kind === 'issue' ? issueDrawer(d) : kind === 'inspection' ? inspectionDrawer(d) : kind === 'discrepancy' ? discrepancyDrawer(d) : kind === 'coverage' ? coverageDrawer(d) : incidentDrawer(d) };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Ministry
function ministryPage(v: MinistryView) {
  const rows = v.rows.map(x => [`<a data-opens-drawer href="${e(ministryHeritageTempleUrl(x.temple.id))}" data-ministry-heritage="${e(x.temple.id)}">${e(x.temple.name)}</a>`, e(x.temple.jurisdiction),
    `<span data-ministry-heritage-module="${e(x.temple.id)}:${e(x.module)}">${x.module === 'active' ? chip('Active', 'ok') : chip(x.module.replace('_', ' '), 'neutral')}</span>`,
    `${x.total} items${x.valueMinor !== undefined ? ' · ' + e(money(x.valueMinor)) : ''}${x.unvalued ? ' · ' + x.unvalued + ' unvalued' : ''}`, `${x.out} out${x.overdueOut ? ' · ' + chip(x.overdueOut + ' overdue', 'danger') : ''}`, String(x.inspectionsDue),
    `<span data-ministry-heritage-discrepancies="${e(x.temple.id)}:${x.discrepanciesOpen}:${x.discrepanciesMinistry}">${x.discrepanciesOpen}</span> open · ${x.discrepanciesMinistry} at Ministry level`, `<span data-ministry-heritage-incidents="${e(x.temple.id)}:${x.incidentsOpen}">${x.incidentsOpen}</span> open · ${x.writtenOff} written off`,
    `${x.uninsured} uninsured · ${x.renewalsDue} renewals due${x.underInsured ? ' · ' + x.underInsured + ' under-insured' : ''}`]);
  const modules = v.canPropose || v.canDecide ? section('Module enablement (two Ministry people)', table({ caption: 'Jewellery and heritage module per temple', head: ['Temple', 'State', 'Change'], attrs: 'data-ministry-heritage-modules',
    rows: v.rows.map(x => {
      const ch = v.pendingChanges.find(p => p.templeId === x.temple.id);
      const next = x.module === 'active' ? [['suspended', 'Suspend'], ['retired', 'Retire']] : [['active', 'Activate']];
      const action = ch ? (v.canDecide && ch.proposedBy !== v.personId ? form('/v1/hospitality/module/decide', 'heritage-module-approve', hidden('change', ch.id) + hidden('decision', 'approve') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), `Approve: ${ch.from} → ${ch.to}`)
          : `<span data-module-pending>${e(ch.from)} → ${e(ch.to)} proposed by ${e(ch.proposedBy)}; a different approver with jurisdiction decides</span>`)
        : v.canPropose ? form('/v1/hospitality/module/propose', 'heritage-module-propose', hidden('temple', x.temple.id) + hidden('module', 'heritage') + select('state', 'Change to', next as [string, string][]) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Propose') : '—';
      return [e(x.temple.name), e(x.module), action];
    }), empty: 'No temples in your scope.' })) : '';
  const missing = v.rows.reduce((n, r) => Math.max(n, r.rulesMissing), 0);
  return drawer({ id: 'page-title', title: 'Temple jewellery and heritage', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + v.scope.jurisdiction : ''} · ${v.today} (IST)`, close: '/ministry',
    actions: `<a class="button btn-secondary" data-opens-drawer href="${ministryHeritageRulesUrl}${v.scope.jurisdiction ? '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction) : ''}" data-ministry-heritage-rules>Rules JH-1 to JH-10</a>`,
    body: '<p class="note">Read only. Register counts, recorded value (where the rule allows), items out on issue, inspections due, discrepancies, incidents and insurance status for the temples in your scope. Item descriptions, people\'s names and police references stay with each temple; nothing can be recorded or changed from here.</p>' +
      `<p class="note" data-heritage-rules-pending="${missing}">Rules without a departmental decision in your scope: ${missing ? 'up to ' + missing : 'none'} of 10. Production use stays blocked until all are decided.</p>` +
      section('Temples', table({ caption: 'Jewellery and heritage by temple', head: ['Temple', 'District', 'Module', 'Register', 'Out on issue', 'Inspections due', 'Discrepancies', 'Incidents', 'Insurance'], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-heritage-table' })) + modules });
}
function ministryTempleDrawer(t: MinistryTemple) {
  const items = t.items.map(x => [e(x.registerNumber) + ('description' in x && x.description ? '<br><small>' + e(String(x.description)) + '</small>' : ''), e(words(x.kind)), `<span data-ministry-item-status="${e(x.registerNumber)}:${x.status}">${statusChip(x.status)}</span>`, x.condition ? e(x.condition) : '—',
    'valueMinor' in x ? e(money(x.valueMinor as number)) : 'hidden', insuranceChip(x.insurance) + (x.inspectionDue ? ' ' + chip('Inspection due', 'warn') : '')]);
  return drawer({ id: 'ministry-heritage-temple-title', title: t.temple.name, subtitle: `${templeIdentifier(t.temple)} · ${t.temple.jurisdiction} · read only`, close: ministryHeritageUrl,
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
    return [`<a data-opens-drawer href="${e(ministryHeritageRuleUrl(r.id, v.scope.jurisdiction))}" data-rule="${e(r.id)}">${e(r.id)}</a><br><small>${e(def.title)}</small>`, `<small>${e(proposed)}</small>`, `<small>${e(def.rationale)}</small>`, `<small>${e(def.approver)}</small>`,
      `<span data-rule-status="${e(r.id)}:${r.approved ? (r.approved.synthetic ? 'synthetic' : 'approved') : 'pending'}">${r.approved ? (r.approved.synthetic ? chip(`Synthetic fixture v${r.approved.version}`, 'neutral') : chip(`Approved v${r.approved.version}`, 'ok')) : chip('Pending departmental decision', 'warn')}</span>`,
      r.open ? `v${r.open.version} ${e(r.open.status)}` : '—'];
  });
  return drawer({ id: 'rules-title', title: 'Jewellery and heritage rules JH-1 to JH-10', subtitle: `${v.scope.stateScope} · ${v.scope.jurisdiction}`, close: ministryHeritageUrl,
    body: '<p class="note">Each value is a proposal until the department issues a decision. A Ministry operator proposes a version, a different reviewer recommends, and a third person with a current authority instrument records the department\'s decision with its order reference, date and issuing authority. Production use of the module stays blocked until every rule is decided.</p>' +
      `<form class="filters filters-inline" method="get" action="${ministryHeritageRulesUrl}"><label>District <input name="jurisdiction" value="${e(v.scope.jurisdiction)}" pattern="[a-z0-9-]{3,64}"></label><button type="submit" class="btn-secondary">Show</button></form>` +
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
  return drawer({ id: 'rule-title', title: `${ruleId} ${def.title}`, subtitle: r.approved ? `Approved version ${r.approved.version}${r.approved.synthetic ? ' (synthetic fixture, local only)' : ''}` : 'Pending departmental decision', close: ministryHeritageRulesUrl + '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction),
    body: `<p><strong>Proposed rule:</strong> ${e(def.rule)}</p><p><strong>Rationale:</strong> ${e(def.rationale)}</p><p><strong>Required approver:</strong> ${e(def.approver)}</p>` + versions + propose + review + decide });
}
export async function heritageMinistryPage(svc: HospitalityServices, session: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams()): Promise<Routed> {
  const h = { ...need(svc), rules: svc.rules };
  // Registry operators and approvers without oversight permission reach the rules and module changes only.
  const v = await h.heritageOps.ministryView(session).catch(error => { if (error instanceof AccessError && error.status === 403) return null; throw error; });
  const main = v ? ministryPage(v) : drawer({ id: 'page-title', title: 'Temple jewellery and heritage', subtitle: 'Rules', close: '/ministry',
    actions: `<a class="button btn-secondary" data-opens-drawer href="${ministryHeritageRulesUrl}" data-ministry-heritage-rules>Rules JH-1 to JH-10</a>`, body: '<p class="note">Your assignment does not include oversight of temple jewellery and heritage; you can work on its rules.</p>' });
  if (!v && b === 'temples') return null;
  if (!b) return { main };
  if (b === 'temples' && c) return { main, drawer: ministryTempleDrawer(await h.heritageOps.ministryTemple(session, c)) };
  if (b === 'rules') {
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'JH' });
    if (!c) return { main, drawer: ministryRulesDrawer(rv, heritageDefaults) };
    if (rv.rules.some(r => r.id === c)) return { main, drawer: ministryRuleDrawer(rv, c, heritageDefaults) };
  }
  return null;
}
export { back };
export type { Choices as HeritageChoices };
