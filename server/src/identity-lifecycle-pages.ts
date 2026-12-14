// Identity lifecycle screen (M01-01, M01-02, M17-02; pre-GCP batch 7): /temple/identity-lifecycle with officer replacements and the pending
// work they move, privileged access reviews with conflicts, and offboarding requests awaiting approvals. src/identity-lifecycle.ts
// authorizes every read and action; this page decides only what to show.
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { IdentityLifecycle } from './identity-lifecycle.ts';
import { form, hidden, input, ist, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import { roleLabel } from './module-milestones.ts';
import type { People } from './eticket-path.ts';

const e = escapeHtml;
export const identityUrl = '/temple/identity-lifecycle';
const textarea = (name: string, label: string, attrs = '') => `<label>${e(label)} <textarea name="${e(name)}" ${attrs}></textarea></label>`;
const state = (s: string) => ['applied', 'completed', 'approved'].includes(s) ? chip(s, 'ok') : ['rejected'].includes(s) ? chip(s, 'danger') : chip(s, 'warn');
type View = Awaited<ReturnType<IdentityLifecycle['overview']>>;

// Names first: every person shows by name (sign-in name kept in the hidden data attributes and option values the forms post).
type Names = Map<string, { name: string; phone?: string }>;
const namesOf = (people: People): Names => { const m: Names = new Map(); for (const list of Object.values(people)) for (const p of list) if (p.login) m.set(p.login, { name: p.name, ...(p.phone ? { phone: p.phone } : {}) }); return m; };
function page(v: View, names: Names = new Map()) {
  const n = (id: string) => names.get(id)?.name ?? id;
  const r = (role: string) => roleLabel(role);
  const rules = `<details class="note" data-ia-rules="${v.productionReady ? 'ready' : 'pending'}"><summary>Rules IA-1 to IA-4: ${v.productionReady ? 'decided by the department' : 'proposed values awaiting the department (' + e(v.missing.join(', ')) + ')'} · offboarding needs ${v.settings.offboardingApprovals} approval(s) · reviews every ${v.settings.reviewIntervalDays} days</summary><ul>${
    Object.entries(v.sources).map(([id, s]) => `<li data-rule-source="${e(id)}:${e(s.state)}"><strong>${e(id)}</strong> ${e(s.state === 'demo-default' ? 'proposed value, development only' : s.state === 'approved-synthetic-fixture' ? 'approved synthetic fixture (never production)' : 'approved by order ' + (s.orderReference ?? ''))}</li>`).join('')}</ul></details>`;
  const pending = new Map(v.pending.map(p => [p.id, p.work]));
  const successions = table({ caption: 'Officer replacements', head: ['Number', 'Office', 'Outgoing → successor', 'Effective', 'Status', 'Pending work', ''], attrs: 'data-successions',
    rows: v.successions.map(s => [e(s.number), e(r(s.outgoing.role)), `${e(n(s.outgoing.personId))} → ${e(n(s.incoming.personId))}`, e(s.effectiveOn), `<span data-succession="${e(s.number)}:${s.status}">${state(s.status)}</span>`,
      s.applied ? `<span data-succession-moved="${e(s.number)}:${Object.values(s.applied.moved).reduce((n, x) => n + x, 0)}:${s.applied.manual}">${Object.entries(s.applied.moved).map(([k, n]) => `${n} ${e(k)}`).join(', ') || 'nothing'} moved${s.applied.manual ? `; ${s.applied.manual} to route by hand` : ''}</span>` : `${pending.get(s.id)?.length ?? s.pendingAtProposal} item(s)`,
      s.status === 'proposed' && v.can.approve && ![s.proposedBy, s.outgoing.personId, s.incoming.personId].includes(v.me) ? form('/v1/identity/successions/decide', 'succession-decide', hidden('succession', s.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record decision', true)
        : s.status === 'approved' && v.can.propose && s.effectiveOn <= v.today ? form('/v1/identity/successions/apply', 'succession-apply', hidden('succession', s.id), 'Apply replacement', true) : '']), empty: 'No replacements.' });
  const offices = v.staff.flatMap(a => a.available.map(x =>
    `<option value="${e(x.id)}" data-person="${e(a.person)}" data-role="${e(x.role)}">${e(n(a.person))} · ${e(r(x.role))}${x.station ? ' · ' + e(x.station) : ''}</option>`));
  const propose = !v.can.propose ? '' : !offices.length
    ? '<p>No other active assignments are available to replace. Check pending replacements and the temple staff roster.</p>'
    : form('/v1/identity/successions', 'succession-propose', hidden('requestKey', key('suc')) + hidden('outgoing', '') +
    '<label>Person and role to replace<select name="assignment" required><option value="">Choose an assignment</option>' + offices.join('') + '</select></label>' +
    '<label>Successor<select name="incoming" required><option value="">Choose a successor</option>' +
    v.staff.map(a => `<option value="${e(a.person)}" data-held="${e(JSON.stringify(a.roles))}">${e(n(a.person))}</option>`).join('') +
    '</select></label><p data-choice-help role="status"></p>' + select('kind', 'Why', [['staff_transfer', 'Transfer'], ['retirement', 'Retirement'], ['suspension', 'Suspension'], ['offboarding', 'Leaving']]) + input('effectiveOn', 'Effective from', `type="date" required min="${e(v.today)}"`) +
    input('orderReference', 'Government order reference', 'required maxlength="64"') + textarea('reason', 'Reason', 'required minlength="10" maxlength="300"') + '<p class="consequence">A grant approver other than you approves. On the effective day the successor takes the office and its pending work.</p>', 'Propose replacement', true);
  const reviews = v.reviews.map(rv => section(`Access review ${rv.number} (${rv.status}, due ${rv.dueOn})`, table({ caption: 'Privileged assignments', head: ['Person', 'Role', 'Privileged permissions', 'Conflicts', 'Decision'], attrs: `data-review="${e(rv.number)}"`,
    rows: rv.items.map(i => [e(n(i.personId)), e(r(i.role)), e(i.privileged.join(', ')), i.conflicts.length ? `<span data-conflicts="${e(i.personId)}:${i.conflicts.length}">${i.conflicts.map(c => chip(c, 'danger')).join(' ')}</span>` : '—',
      i.decision ? `<span data-review-decision="${e(i.ref)}:${i.decision.outcome}">${e(i.decision.outcome)} · ${e(n(i.decision.by))}</span>` : rv.status === 'open' && v.can.review && i.personId !== v.me ? form('/v1/identity/reviews/decide', 'review-decide', hidden('review', rv.id) + hidden('item', i.ref) +
        select('outcome', 'Outcome', [['keep', 'Keep'], ['end', 'End (offboarding)']]) + input('reason', 'Reason', 'required minlength="10" maxlength="300"'), 'Record', true) : '—']), empty: 'No privileged assignments.' }))).join('');
  const start = v.can.review ? form('/v1/identity/reviews', 'review-start', hidden('requestKey', key('rev')) + '<p class="consequence">Lists every privileged assignment at this temple with the conflicts found.</p>', 'Start access review', true) : '';
  const offboardings = table({ caption: 'Offboarding requests', head: ['Number', 'Person', 'Role', 'Reason', 'Approvals', 'Status', ''], attrs: 'data-offboardings',
    rows: v.offboardings.map(o => [e(o.number), e(n(o.personId)), e(r(o.role)), e(o.reason), `${o.approvals.filter(a => a.decision === 'approve').length + 1} of ${o.needed}`, `<span data-offboarding="${e(o.number)}:${o.status}">${state(o.status)}</span>`,
      o.status === 'pending' && ![o.requestedBy, o.personId, ...o.approvals.map(a => a.by)].includes(v.me) && (v.can.offboard || v.can.approve) ? form('/v1/identity/offboardings/approve', 'offboarding-approve', hidden('offboarding', o.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="300"'), 'Record', true) : '']), empty: 'No offboarding requests.' });
  return drawer({ id: 'page-title', title: 'Identity lifecycle', subtitle: `${v.temple.name} · ${v.today} (IST)`, close: '/temple/staff', back: '/temple/staff', backLabel: 'Staff',
    body: '<p class="task-start" data-lifecycle-start>Use this page when someone leaves or changes office: hand their office and open work to a successor, check who has powerful access, or end a person\'s access. Another person always approves.</p>' +
      section('Officer replacements', successions + propose) + (reviews || '') + section('Access reviews', start) + section('Offboarding', offboardings) +
      '<details class="path-more"><summary>More details: rules in force</summary><p class="note">Every action and refusal is recorded; authority instruments are never inherited.</p>' + rules + '</details>' });
}
export async function identityLifecyclePage(svc: IdentityLifecycle, session: string, people: People = {}): Promise<{ main: Panel }> {
  return { main: page(await svc.overview(session), namesOf(people)) };
}
void ist;
