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

function page(v: View, governanceOpens = true) {
  const rules = `<details class="note" data-ga-rules="${v.productionReady ? 'ready' : 'pending'}"><summary>How these checks are set: ${v.productionReady ? 'decided by the department' : 'proposed values, still waiting for the department (' + e(v.missing.join(', ')) + ')'}</summary><ul>${
    Object.entries(v.sources).map(([id, s]) => `<li data-rule-source="${e(id)}:${e(s.state)}"><strong>${e(id)}</strong> ${e(s.state === 'demo-default' ? 'proposed value, development only' : s.state === 'approved-synthetic-fixture' ? 'approved synthetic fixture (never production)' : 'approved by order ' + (s.orderReference ?? ''))}</li>`).join('')}</ul></details>`;
  const budgets = v.budgets.map(b => section(`Budget for ${b.period}: planned and spent`,
    table({ caption: 'Lines', head: ['Line', 'Planned', 'Spent (from the accounts)', 'Spent in total', 'Account codes used'], numeric: [1, 2, 3], attrs: `data-ga-budget="${e(b.number)}"`,
      rows: b.lines.map(l => [`${e(l.code)} · ${e(l.head)}`, rupees(l.amountMinor), `<span data-auto-actual="${e(b.number)}:${e(l.code)}:${l.autoMinor}">${rupees(l.autoMinor)}</span>`, rupees(l.actualMinor),
        e(b.map?.find(m => m.code === l.code)?.accounts.join(', ') ?? '—')]), empty: 'No lines.' }) +
    (v.can.map ? form('/v1/governance-automation/actuals/map', 'actual-map', hidden('budget', b.id) + textarea('map', 'Which account codes count for each line (LINE=ACC1,ACC2; one per line)', 'data-rows="map" required maxlength="2000"') +
      '<p class="consequence">Payments posted on these account codes during the budget period are counted as spent on the line, once each.</p>', 'Save account codes', true) +
      (b.map ? form('/v1/governance-automation/actuals/collect', 'actual-collect', hidden('budget', b.id), 'Update spent amounts now', true) : '') : ''))).join('');
  const runs = table({ caption: 'Checks run', head: ['When', 'By', 'Records checked', 'Missing', 'Changed', 'Result'], numeric: [2, 3, 4], attrs: 'data-mart-runs',
    rows: v.martRuns.map(r => [e(ist(r.at)), e(r.by), String(r.events), String(r.missing), String(r.altered), `<span data-mart-run="${r.status}">${r.status === 'consistent' ? chip('All match', 'ok') : chip('Needs a look', 'danger')}</span>`]), empty: 'No run yet.' });
  const reconcile = v.can.reconcile ? form('/v1/governance-automation/mart/reconcile', 'mart-reconcile', `<p class="consequence">Checks that every governance and staff record of this temple also reached the Ministry’s reports (${v.mart === 'configured' ? 'reports connected' : 'reports not connected yet'}).</p>`, 'Run the check now', true) : '';
  const sent = new Map(v.transmissions.map(t => [t.payrollId, t]));
  const payroll = table({ caption: 'Approved payroll files', head: ['Payroll', 'Period', 'Sent to the pay office', 'Problems', ''], attrs: 'data-payroll-transmissions',
    rows: v.payroll.map(p => { const t = sent.get(p.id);
      return [e(p.number), `${e(p.periodFrom)} to ${e(p.periodTo)}`, t ? `<span data-transmission="${e(p.number)}:${t.status}">${t.status === 'reconciled' || t.status === 'resolved' ? chip(t.status, 'ok') : chip(t.status, t.status === 'failed' ? 'warn' : 'danger')}</span> <small>${t.attempts} attempt(s)${t.receiverRef ? ' · ' + e(t.receiverRef) : ''}</small>` : 'Not sent yet',
        t?.mismatches.length ? `<ul data-mismatches="${t.mismatches.length}">${t.mismatches.map(m => `<li>${e(m.kind.replace('_', ' '))}${m.code ? ' ' + e(m.code) : ''}: ${e(m.detail)}</li>`).join('')}</ul>${t.resolution ? `<small>Settled by ${e(t.resolution.by)}: ${e(t.resolution.note)}</small>` : ''}` : '—',
        (!t || t.status === 'failed') && v.can.send ? form('/v1/governance-automation/payroll/send', 'payroll-send', hidden('payroll', p.id), t ? 'Send again' : 'Send to the pay office', true)
          : t?.status === 'exception' && v.can.resolve && t.sentBy !== v.me ? form('/v1/governance-automation/payroll/resolve', 'payroll-resolve', hidden('transmission', t.id) + textarea('note', 'How the problem was settled', 'required minlength="10" maxlength="500"'), 'Mark as settled', true) : '']; }),
    empty: 'No approved payroll yet, or payroll is not shown to your role.' });
  const holds = table({ caption: 'Records frozen by a court order', head: ['Court order', 'Record', 'Frozen by'], attrs: 'data-court-holds',
    rows: v.holds.map(x => [e(x.order), `<span data-held="${e(x.kind)}:${e(x.ref)}">${e(x.kind)} ${e(x.ref)}</span>`, e(x.enforcedBy)]), empty: 'Nothing is frozen.' });
  return drawer({ id: 'page-title', title: 'Money checks and payroll sending', subtitle: `${v.temple.name} · pay office: ${v.receiver === 'simulator' ? 'practice only, nothing is really paid' : 'not connected'}`, close: governanceOpens ? '/temple/governance' : '/temple', back: governanceOpens ? '/temple/governance' : '/temple', backLabel: governanceOpens ? 'Governance' : 'Overview',
    body: '<p class="gov-text gov-page">Four checks in one place: how much of each budget line is spent, whether the records reached the Ministry’s reports, sending approved payroll to the pay office, and records a court order has frozen.</p>' +
      (budgets || section('Budget: planned and spent', '<p>No approved budget yet. The accountant proposes it on Staff and budgets.</p>')) + section('Records reached the Ministry’s reports', runs + reconcile) + section('Payroll to the pay office', payroll) + section('Frozen by a court order', holds) + rules });
}
export async function governanceAutomationPage(svc: GovernanceAutomation, session: string, governanceOpens = true): Promise<{ main: Panel }> {
  return { main: page(await svc.overview(session), governanceOpens) };
}
