// Assistive helpers screen (SH-05, pre-GCP batch 11): /temple/assistive-helpers with each provisional helper, its version and accuracy on the
// labelled synthetic set, how staff decided its suggestions, the open complaints to run it on, and the review forms. Every suggestion is
// labelled as a suggestion; nothing changes until a person decides. src/assistive-helpers.ts authorizes every read and action.
import type { AssistiveHelpers } from './assistive-helpers.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { categoryLabel, grievancePolicy } from './grievance-policy.ts';
import { form, hidden, ist } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';

const e = escapeHtml;
export const assistUrl = '/temple/assistive-helpers';
type View = Awaited<ReturnType<AssistiveHelpers['overview']>>;
const reasonField = (required: boolean) => `<label>Reason <input name="reason" ${required ? 'required ' : ''}minlength="5" maxlength="250"></label>`;
const options = (list: [string, string][], selected?: string) => list.map(([k, l]) => `<option value="${e(k)}"${k === selected ? ' selected' : ''}>${e(l)}</option>`).join('');

function page(v: View) {
  const rules = `<details class="note" data-ai-rules="${v.productionReady ? 'ready' : 'pending'}"><summary>Rules AI-1 to AI-3: ${v.productionReady ? 'decided by the department' : 'proposed values awaiting the department (' + e(v.missing.join(', ')) + ')'}</summary><ul>${
    Object.entries(v.sources).map(([id, s]) => `<li data-rule-source="${e(id)}:${e(s.state)}"><strong>${e(id)}</strong> ${e(s.state === 'demo-default' ? 'proposed value, development only' : s.state === 'approved-synthetic-fixture' ? 'approved synthetic fixture (never production)' : 'approved by order ' + (s.orderReference ?? ''))}</li>`).join('')}</ul></details>`;
  const helpers = table({ caption: 'Helpers', head: ['Helper', 'Version', 'Labelled set', 'Staff decisions'], attrs: 'data-helpers',
    rows: v.helpers.map(h => [`${e(h.label)} ${chip('Provisional', 'warn')}${h.enabled ? '' : ' ' + chip('Off', 'neutral')}`, `<code>${e(h.version)}</code>`,
      `<span data-helper-eval="${e(h.id)}:${h.evaluation.accuracyPercent}:${h.passes ? 'pass' : 'fail'}">${h.evaluation.accuracyPercent}% of ${h.evaluation.cases}</span> ${h.passes ? chip('Meets AI-1', 'ok') : chip('Below AI-1', 'danger')}`,
      `${h.accepted} accepted · ${h.overridden} overridden · ${h.dismissed} dismissed`]), empty: '' });
  const run = v.can.run ? table({ caption: 'Open complaints', head: ['Complaint', 'Recorded as', ''], attrs: 'data-assist-cases',
    rows: v.cases.map(c => [e(c.number), `${e(categoryLabel(c.category))} · ${e(c.priority)} · ${e(c.status)}`,
      form('/v1/assist/suggest', 'assist-triage', hidden('helper', 'grievance-triage') + hidden('case', c.id), 'Suggest triage', true) +
      form('/v1/assist/suggest', 'assist-duplicates', hidden('helper', 'grievance-duplicates') + hidden('case', c.id), 'Find look-alikes', true)]), empty: 'No open complaint.' }) : '';
  const cats = grievancePolicy.categories.map(([k, l]) => [k, l] as [string, string]);
  const decide = (s: View['suggestions'][number]) => {
    if (!v.can.run || s.status !== 'pending') {
      if (!s.decision) return '';
      const f = s.decision.final;
      const chosen = f?.category ? ` · chosen: ${e(categoryLabel(f.category))} · ${e(f.priority ?? '')}` : f?.duplicateOf ? ` · same as ${e(s.suggestion.duplicates?.find(d => d.id === f.duplicateOf)?.number ?? f.duplicateOf)}` : '';
      return `<small data-decision-final>${e(s.decision.outcome)} by ${e(s.decision.by)}${chosen}${s.decision.reason ? ': ' + e(s.decision.reason) : ''}. Apply it to the complaint through the grievance workflow.</small>`;
    }
    if (s.helper === 'grievance-triage') return form('/v1/assist/review', 'assist-accept', hidden('suggestion', s.id) + hidden('decision', 'accept'), 'Accept', true) +
      form('/v1/assist/review', 'assist-override', hidden('suggestion', s.id) + hidden('decision', 'override') + `<label>Category <select name="category">${options(cats, s.suggestion.category)}</select></label>` +
        `<label>Priority <select name="priority">${options([['urgent', 'Urgent'], ['high', 'High'], ['normal', 'Normal']], s.suggestion.priority)}</select></label>` + reasonField(true), 'Override', true) +
      form('/v1/assist/review', 'assist-dismiss', hidden('suggestion', s.id) + hidden('decision', 'dismiss') + reasonField(true), 'Dismiss', true);
    return (s.suggestion.duplicates?.length ? form('/v1/assist/review', 'assist-accept', hidden('suggestion', s.id) + hidden('decision', 'accept') +
      `<label>Same as <select name="duplicateOf">${options(s.suggestion.duplicates.map(d => [d.id, `${d.number} (${d.similarityPercent}%)`] as [string, string]))}</select></label>`, 'Mark as the same complaint', true) : '') +
      form('/v1/assist/review', 'assist-dismiss', hidden('suggestion', s.id) + hidden('decision', 'dismiss') + reasonField(true), 'Dismiss', true);
  };
  const suggestions = table({ caption: 'Suggestions', head: ['Complaint', 'Helper', 'Suggestion', 'Why', 'Status', ''], attrs: 'data-suggestions',
    rows: v.suggestions.map(s => [e(s.subjectNumber), `${e(s.helper)}<br><small>${e(s.helperVersion)} · ${e(ist(s.requestedAt))}</small>`,
      `<span class="suggestion" data-suggestion="${e(s.subjectNumber)}:${e(s.helper)}">${s.suggestion.category ? `${e(categoryLabel(s.suggestion.category))} · ${e(s.suggestion.priority ?? '')}` : s.suggestion.duplicates?.length ? s.suggestion.duplicates.map(d => `${e(d.number)} (${d.similarityPercent}%)`).join(', ') : 'No look-alike'}</span><br><small>Suggestion only · ${s.confidencePercent}%</small>`,
      `<small>${s.explanation.map(e).join('<br>')}</small>`, `<span data-suggestion-status="${e(s.subjectNumber)}:${e(s.helper)}:${s.status}">${chip(s.status, s.status === 'accepted' ? 'ok' : s.status === 'pending' ? 'warn' : 'neutral')}</span>`, decide(s)]),
    empty: 'No suggestion yet.' });
  return drawer({ id: 'page-title', title: 'Assistive helpers', subtitle: `${v.temple.name} · ${v.today} (IST) · provisional helpers, local model`, close: '/temple', back: '/temple', backLabel: 'Temple',
    body: '<p class="note" data-assist-note>These helpers only suggest. They run on this server, read only this temple\'s complaints with phone numbers and e-mail addresses removed, and change nothing until a person accepts, overrides or dismisses the suggestion. The list of helpers is provisional until the department confirms it.</p>' +
      rules + section('Helpers and their measured accuracy', helpers) + (run ? section('Run a helper', run) : '') + section('Suggestions and staff decisions', suggestions) });
}
export async function assistPage(svc: AssistiveHelpers, session: string): Promise<{ main: Panel }> {
  return { main: page(await svc.overview(session)) };
}
