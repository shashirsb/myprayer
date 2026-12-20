// Pre-GCP batch 6: Ministry pages of the devotee-services features (/ministry/devotee/…): offering revisions and re-reviews (M03-02) and the
// provisional rules DS-1 … DS-12. The services authorize and evidence; these pages only render and offer the forms a person may use.
import { drawer, escapeHtml as e } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { form, hidden, input, ist, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import type { PilotRules } from './pilot-rules.ts';
import type { OfferingRevisions } from './offering-revisions.ts';
import { devoteeDefaults, devoteeRules } from './devotee-services-policy.ts';
import { districtName } from './district-name.ts';

export const ministryDevoteeUrl = '/ministry/devotee';
export const ministryRevisionsUrl = ministryDevoteeUrl + '/revisions';
export const ministryDevoteeRulesUrl = ministryDevoteeUrl + '/rules';
export const ministryDevoteeRuleUrl = (id: string, jurisdiction?: string) => ministryDevoteeRulesUrl + '/' + encodeURIComponent(id) + (jurisdiction ? '?jurisdiction=' + encodeURIComponent(jurisdiction) : '');

type RulesView = Awaited<ReturnType<PilotRules['overview']>>;
type Spec = { label: string; type: string; min?: number; max?: number; options?: [string, string][] };
const textarea = (name: string, text: string, attrs = '', value = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs}>${e(value)}</textarea></label>`;
const checks = (name: string, legend: string, options: [string, string][], chosen: string[] = []) => `<fieldset><legend>${e(legend)}</legend>${options.map(([v, l]) => `<label class="inline"><input type="checkbox" name="${e(name)}[]" value="${e(v)}"${chosen.includes(v) ? ' checked' : ''}> ${e(l)}</label>`).join(' ')}</fieldset>`;
const settings = devoteeDefaults as unknown as Record<string, unknown>;
function paramFields(ruleId: string) {
  const rule = devoteeRules.find(r => r.id === ruleId)!;
  return Object.entries(rule.parameters as Record<string, Spec>).map(([k, spec]) => {
    const v = settings[k];
    if (spec.type === 'int') return input('parameters.' + k, `${spec.label} (${spec.min} to ${spec.max})`, `inputmode="numeric" pattern="\\d{1,7}" value="${e(String(v ?? ''))}"`);
    if (spec.type === 'bool') return select('parameters.' + k, spec.label, [['true', 'Yes'], ['false', 'No']], String(v));
    return checks('parameters.' + k, spec.label, spec.options!, Array.isArray(v) ? v as string[] : []);
  }).join('');
}

export function devoteeRulesDrawer(v: RulesView): Panel {
  const rows = v.rules.map(r => {
    const def = devoteeRules.find(x => x.id === r.id)!;
    const proposed = Object.keys(def.parameters).map(k => `${k}: ${JSON.stringify(settings[k])}`).join('; ');
    return [`<a data-opens-drawer href="${e(ministryDevoteeRuleUrl(r.id, v.scope.jurisdiction))}" data-rule="${e(r.id)}">${e(r.id)}</a><br><small>${e(def.title)}</small>`, `<small>${e(proposed)}</small>`, `<small>${e(def.rationale)}</small>`, `<small>${e(def.approver)}</small>`,
      `<span data-rule-status="${e(r.id)}:${r.approved ? (r.approved.synthetic ? 'synthetic' : 'approved') : 'pending'}">${r.approved ? (r.approved.synthetic ? chip(`Synthetic fixture v${r.approved.version}`, 'neutral') : chip(`Approved v${r.approved.version}`, 'ok')) : chip('Pending departmental decision', 'warn')}</span>`,
      r.open ? `v${r.open.version} ${e(r.open.status)}` : '—'];
  });
  return drawer({ id: 'page-title', title: 'Devotee services rules DS-1 to DS-12', subtitle: `${v.scope.stateScope} · ${districtName(v.scope.jurisdiction)}`, close: '/ministry',
    body: '<p class="note">Each value is a proposal until the department issues a decision. A Ministry operator proposes a version, a different reviewer recommends, and a third person with a current authority instrument records the department\'s decision with its order reference, date and issuing authority. Production use of the devotee services stays blocked until every rule is decided.</p>' +
      `<form class="filters filters-inline" method="get" action="${ministryDevoteeRulesUrl}"><label>District <input name="jurisdiction" value="${e(v.scope.jurisdiction)}" pattern="[a-z0-9\\-]{3,64}"></label><button type="submit" class="btn-secondary">Show</button></form>` +
      table({ caption: 'Rules', head: ['Rule', 'Proposed value (in effect where not decided)', 'Rationale', 'Required approver', 'Status', 'Open version'], attrs: 'data-devotee-rules', rows, empty: '' }) });
}

export function devoteeRuleDrawer(v: RulesView, ruleId: string): Panel {
  const r = v.rules.find(x => x.id === ruleId)!;
  const def = devoteeRules.find(x => x.id === ruleId)!;
  const open = r.open;
  const jur = hidden('jurisdiction', v.scope.jurisdiction);
  const propose = !open && v.can.propose ? section('Propose a version', form('/v1/hospitality/rules/propose', 'rule-propose', hidden('rule', ruleId) + jur +
    textarea('text', 'Rule text as the department should approve it', 'minlength="20" maxlength="1200" required', def.rule) + paramFields(ruleId) +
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
  return drawer({ id: 'page-title', title: `${ruleId} ${def.title}`, subtitle: r.approved ? `Approved version ${r.approved.version}${r.approved.synthetic ? ' (synthetic fixture, local only)' : ''}` : 'Pending departmental decision', close: ministryDevoteeRulesUrl + '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction),
    body: `<p><strong>Proposed rule:</strong> ${e(def.rule)}</p><p><strong>Rationale:</strong> ${e(def.rationale)}</p><p><strong>Required approver:</strong> ${e(def.approver)}</p>` + versions + propose + review + decide });
}

type Queue = Awaited<ReturnType<OfferingRevisions['ministryQueue']>>;
const diff = (b: { name: string; description?: string; durationMinutes?: number }, a: typeof b) => [
  b.name !== a.name ? `Name: “${e(b.name)}” → “${e(a.name)}”` : '', (b.description ?? '') !== (a.description ?? '') ? `Description: “${e(b.description ?? '')}” → “${e(a.description ?? '')}”` : '',
  (b.durationMinutes ?? 0) !== (a.durationMinutes ?? 0) ? `Duration: ${b.durationMinutes ?? '—'} → ${a.durationMinutes ?? '—'} min` : ''].filter(Boolean).join('<br>') || 'No change (confirmation)';
export function ministryRevisionsPage(q: Queue): Panel {
  const revisions = table({ caption: 'Revisions awaiting review', attrs: 'data-revision-queue', head: ['Revision', 'Temple', 'Change', 'Reason', 'Proposed by', 'Decide'],
    rows: q.revisions.map(r => [`<span data-revision="${e(r.number)}">${e(r.number)}</span>${r.answersReReview ? '<br>' + chip('answers re-review', 'neutral') : ''}`, e(r.temple), diff(r.before, r.after), e(r.reason), `${e(r.proposedBy)}<br><span class="muted">${e(ist(r.proposedAt))}</span>`,
      r.proposedBy === q.personId ? '<p>You proposed this revision; a different reviewer decides it.</p>'
        : form('/v1/catalogue/revisions/decide', 'revision-decide', hidden('revision', r.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) +
          input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Record decision')]), empty: 'No revisions are waiting.' });
  const reReviews = table({ caption: 'Open re-review requests', attrs: 'data-rereviews', head: ['Request', 'Temple', 'Offering', 'Due', 'Reason'],
    rows: q.reReviews.map(r => [e(r.number), e(r.temple), e(r.itemName), `${e(r.dueOn)}${r.overdue ? ' ' + chip('overdue', 'danger') : ''}`, e(r.reason)]), empty: 'No open re-review requests.' });
  const request = q.offerings.length ? section('Call an approved offering back for re-review', form('/v1/catalogue/rereviews/request', 'rereview-request',
    select('item', 'Offering', q.offerings.map(o => [o.id, `${o.temple}: ${o.name}`])) + input('dueOn', 'Due on', 'type="date" required') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Request re-review')) : '';
  return drawer({ id: 'page-title', title: 'Offering revisions and re-reviews', subtitle: 'Approved local offerings (DS-3)', close: '/ministry',
    body: '<p class="note">An approved offering stays on sale under its approved text while a revision waits. Rule DS-3 is provisional until the department decides it.</p>' + revisions + reReviews + request });
}

export async function devoteeMinistryPanel(h: { rules: PilotRules; offeringRevisions: OfferingRevisions }, session: string, b: string | undefined, c: string | undefined, query: URLSearchParams): Promise<Panel | null> {
  if (b === 'revisions' && !c) return ministryRevisionsPage(await h.offeringRevisions.ministryQueue(session));
  if (b === 'rules') {
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'DS' });
    if (!c) return devoteeRulesDrawer(rv);
    if (rv.rules.some(r => r.id === c)) return devoteeRuleDrawer(rv, c);
  }
  return null;
}
