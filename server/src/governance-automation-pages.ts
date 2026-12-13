// Governance automation screen (M17-01..03, pre-GCP batch 7): /temple/governance-automation with budget actuals collected from the journals,
// evidence-to-mart reconciliation runs, payroll receiver transmissions and their exceptions, and records held by stayed court orders.
// src/governance-automation.ts authorizes every read and action; this page decides only what to show.
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { GovernanceAutomation } from './governance-automation.ts';
import { form, hidden, ist } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';

const e = escapeHtml;
export const automationUrl = '/temple/governance-automation';
const rupees = (m: number) => '₹' + (m / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const textarea = (name: string, label: string, attrs = '') => `<label>${e(label)} <textarea name="${e(name)}" ${attrs}></textarea></label>`;
type View = Awaited<ReturnType<GovernanceAutomation['overview']>>;

function page(v: View) {
  const rules = `<details class="note" data-ga-rules="${v.productionReady ? 'ready' : 'pending'}"><summary>Rules GA-1 to GA-4: ${v.productionReady ? 'decided by the department' : 'proposed values awaiting the department (' + e(v.missing.join(', ')) + ')'}</summary><ul>${
    Object.entries(v.sources).map(([id, s]) => `<li data-rule-source="${e(id)}:${e(s.state)}"><strong>${e(id)}</strong> ${e(s.state === 'demo-default' ? 'proposed value, development only' : s.state === 'approved-synthetic-fixture' ? 'approved synthetic fixture (never production)' : 'approved by order ' + (s.orderReference ?? ''))}</li>`).join('')}</ul></details>`;
  const budgets = v.budgets.map(b => section(`Budget ${b.number} (${b.period}, ${b.from} to ${b.to})`,
    table({ caption: 'Lines', head: ['Line', 'Budget', 'From journals', 'All actuals', 'Mapped accounts'], numeric: [1, 2, 3], attrs: `data-ga-budget="${e(b.number)}"`,
      rows: b.lines.map(l => [`${e(l.code)} · ${e(l.head)}`, rupees(l.amountMinor), `<span data-auto-actual="${e(b.number)}:${e(l.code)}:${l.autoMinor}">${rupees(l.autoMinor)}</span>`, rupees(l.actualMinor),
        e(b.map?.find(m => m.code === l.code)?.accounts.join(', ') ?? '—')]), empty: 'No lines.' }) +
    (v.can.map ? form('/v1/governance-automation/actuals/map', 'actual-map', hidden('budget', b.id) + textarea('map', 'Map lines to account codes (LINE=ACC1,ACC2; one per line)', 'data-rows="map" required maxlength="2000"') +
      '<p class="consequence">Posted journal entries of this temple in the budget period, on these accounts, become actuals on the line (net debits), once each.</p>', 'Save mapping', true) +
      (b.map ? form('/v1/governance-automation/actuals/collect', 'actual-collect', hidden('budget', b.id), 'Collect actuals now', true) : '') : ''))).join('');
  const runs = table({ caption: 'Reconciliation runs', head: ['When', 'By', 'Events', 'Missing', 'Altered', 'Result'], numeric: [2, 3, 4], attrs: 'data-mart-runs',
    rows: v.martRuns.map(r => [e(ist(r.at)), e(r.by), String(r.events), String(r.missing), String(r.altered), `<span data-mart-run="${r.status}">${r.status === 'consistent' ? chip('Consistent', 'ok') : chip('Exception', 'danger')}</span>`]), empty: 'No run yet.' });
  const reconcile = v.can.reconcile ? form('/v1/governance-automation/mart/reconcile', 'mart-reconcile', `<p class="consequence">Compares this temple's governance and staffing evidence with the reporting mart (${v.mart === 'configured' ? 'configured' : 'not configured'}).</p>`, 'Reconcile with the mart', true) : '';
  const sent = new Map(v.transmissions.map(t => [t.payrollId, t]));
  const payroll = table({ caption: 'Issued payroll exports', head: ['Export', 'Period', 'Receiver', 'Exceptions', ''], attrs: 'data-payroll-transmissions',
    rows: v.payroll.map(p => { const t = sent.get(p.id);
      return [e(p.number), `${e(p.periodFrom)} to ${e(p.periodTo)}`, t ? `<span data-transmission="${e(p.number)}:${t.status}">${t.status === 'reconciled' || t.status === 'resolved' ? chip(t.status, 'ok') : chip(t.status, t.status === 'failed' ? 'warn' : 'danger')}</span> <small>${t.attempts} attempt(s)${t.receiverRef ? ' · ' + e(t.receiverRef) : ''}</small>` : 'Not sent',
        t?.mismatches.length ? `<ul data-mismatches="${t.mismatches.length}">${t.mismatches.map(m => `<li>${e(m.kind.replace('_', ' '))}${m.code ? ' ' + e(m.code) : ''}: ${e(m.detail)}</li>`).join('')}</ul>${t.resolution ? `<small>Resolved by ${e(t.resolution.by)}: ${e(t.resolution.note)}</small>` : ''}` : '—',
        (!t || t.status === 'failed') && v.can.send ? form('/v1/governance-automation/payroll/send', 'payroll-send', hidden('payroll', p.id), t ? 'Send again' : 'Send to receiver', true)
          : t?.status === 'exception' && v.can.resolve && t.sentBy !== v.me ? form('/v1/governance-automation/payroll/resolve', 'payroll-resolve', hidden('transmission', t.id) + textarea('note', 'How the exception was settled', 'required minlength="10" maxlength="500"'), 'Resolve exception', true) : '']; }),
    empty: 'No issued payroll export, or payroll is not shown to your role.' });
  const holds = table({ caption: 'Records held by stayed court orders', head: ['Court order', 'Record', 'Enforced by'], attrs: 'data-court-holds',
    rows: v.holds.map(x => [e(x.order), `<span data-held="${e(x.kind)}:${e(x.ref)}">${e(x.kind)} ${e(x.ref)}</span>`, e(x.enforcedBy)]), empty: 'Nothing is held.' });
  return drawer({ id: 'page-title', title: 'Governance automation', subtitle: `${v.temple.name} · ${v.today} (IST) · payroll receiver: ${v.receiver === 'simulator' ? 'local simulator' : 'none configured'}`, close: '/temple/governance', back: '/temple/governance', backLabel: 'Governance',
    body: '<p class="note">Budget actuals read from the posted journals, the reconciliation of governance evidence with the reporting mart, payroll files sent to the receiver and reconciled row by row, and records held by court orders. Every action and refusal is recorded.</p>' +
      rules + (budgets || section('Budgets', '<p>No approved budget.</p>')) + section('Evidence and reporting mart', runs + reconcile) + section('Payroll receiver', payroll) + section('Court-order holds', holds) });
}
export async function governanceAutomationPage(svc: GovernanceAutomation, session: string): Promise<{ main: Panel }> {
  return { main: page(await svc.overview(session)) };
}
