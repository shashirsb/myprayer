// Policies page (temple workspace): the refund and gate-exception policy in effect, every version with its status, and the propose and
// decide forms. All rules (scope, independence, authority, bounds, effective dates, production sign-off) are in src/policy.ts.
import { randomBytes } from 'node:crypto';
import { escapeHtml, Panel, drawer as panel } from './drawer.ts';
import { chip, table } from './layout.ts';
import { pilotDefaults, policyBounds } from './policy.ts';
import type { makePolicies, PolicyVersion } from './policy.ts';

type View = Awaited<ReturnType<ReturnType<typeof makePolicies>['view']>>;
export const policiesUrl = '/temple/policies';
const ist = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) + ' IST';
const istLocal = (d: Date) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 16);
const kindLabel = { refund: 'Refunds', gate_exception: 'Gate exceptions', counter_till: 'Counter cash tills' } as const;
const rs = (minor: unknown) => '₹' + (Number(minor) / 100).toFixed(Number(minor) % 100 ? 2 : 0);
const describe = (kind: PolicyVersion['kind'], p: Record<string, unknown>) => kind === 'refund'
  ? `${p.requestCutoffMinutesBeforeStart === null ? 'No request window (until a ticket is admitted)' : Number(p.requestCutoffMinutesBeforeStart) >= 0
    ? `Requests close ${p.requestCutoffMinutesBeforeStart} min before the slot starts` : `Requests close ${-Number(p.requestCutoffMinutesBeforeStart)} min after the slot starts`}; ` +
    `${p.allowDuringSuspension ? 'continue' : 'stop'} while ticketing is suspended`
  : kind === 'counter_till' ? `Float up to ${rs(p.maxFloatMinor)} per counter; variance over ${rs(p.varianceToleranceMinor)} goes to a finance approver; ${p.blindCount ? 'blind counts' : 'counts see the expected figure'}; ${p.requireOpenTillForCash === false ? 'cash bookings do not need an open till' : 'cash bookings need the cashier\'s open till'}`
  : `Undecided requests expire after ${p.expiryMinutes} min; ${p.bookedDayOnly ? 'only on the booked IST day' : 'any day'}`;
const form = (name: string, action: string, fields: string, label: string) =>
  `<form class="inline-form" data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;

function proposeForms(view: View) {
  const start = istLocal(new Date(Date.parse(view.now) + 3600_000));
  const key = () => 'pol-' + randomBytes(12).toString('base64url');
  const common = (kind: string) => hidden('key', key()) + hidden('kind', kind) +
    `<label>Effective from (IST) <input type="datetime-local" name="effectiveFrom" required value="${start}"></label>` +
    `<label>Reason <input name="reason" required minlength="5" maxlength="300" autocomplete="off"></label>`;
  return `<section data-policy-propose="refund" id="propose-refund"><h4>Propose a refund policy version</h4><form data-drawer-form data-form="policy-propose-refund" action="/v1/policies/propose" method="post">${common('refund')}` +
    `<label>Request cut-off, minutes before the slot starts (blank = no window; negative = after the start) <input name="parameters.requestCutoffMinutesBeforeStart" type="number" ` +
    `min="${policyBounds.refund.cutoffMin}" max="${policyBounds.refund.cutoffMax}" step="1"></label>` +
    `<label class="check"><input type="checkbox" name="parameters.allowDuringSuspension" value="true" checked> Refunds continue while ticketing is suspended</label>` +
    `<button type="submit">Propose refund policy</button><p role="alert" data-form-error></p></form></section>` +
    `<section data-policy-propose="gate_exception" id="propose-gate_exception"><h4>Propose a gate-exception policy version</h4><form data-drawer-form data-form="policy-propose-exception" action="/v1/policies/propose" method="post">${common('gate_exception')}` +
    `<label>Expiry of an undecided request (minutes) <input name="parameters.expiryMinutes" type="number" required min="${policyBounds.gate_exception.expiryMin}" max="${policyBounds.gate_exception.expiryMax}" value="30"></label>` +
    `<label class="check"><input type="checkbox" name="parameters.bookedDayOnly" value="true" checked> Only on the ticket's booked IST day</label>` +
    `<button type="submit">Propose gate-exception policy</button><p role="alert" data-form-error></p></form></section>` +
    `<section data-policy-propose="counter_till" id="propose-counter_till"><h4>Propose a counter cash till policy version</h4><form data-drawer-form data-form="policy-propose-till" action="/v1/policies/propose" method="post">${common('counter_till')}` +
    `<label>Highest opening float per counter (paise) <input name="parameters.maxFloatMinor" type="number" required min="0" max="${policyBounds.counter_till.floatMax}" value="500000"></label>` +
    `<label>Variance tolerated without a finance approver (paise) <input name="parameters.varianceToleranceMinor" type="number" required min="0" max="${policyBounds.counter_till.toleranceMax}" value="0"></label>` +
    `<label class="check"><input type="checkbox" name="parameters.blindCount" value="true" checked> Blind counts (float acceptance and cash receipt)</label>` +
    `<label class="check"><input type="checkbox" name="parameters.requireOpenTillForCash" value="true"> Cash bookings need the cashier's open till at the counter</label>` +
    `<button type="submit">Propose till policy</button><p role="alert" data-form-error></p></form></section>`;
}

export function policiesPage(templeName: string, view: View): Panel {
  const current = (['refund', 'gate_exception', 'counter_till'] as const).map(kind => {
    const c = view.current[kind];
    return `<section class="policy-current" data-policy-current="${kind}"><h3>${kindLabel[kind]}</h3>` + (c
      ? `<p><strong data-policy-version="${c.applied.version}">${escapeHtml(c.applied.label)}</strong> ${c.applied.source === 'pilot_default' ? chip('Demo/pilot only · not production signed off', 'warn') : chip('Approved for this temple', 'ok')}</p>` +
        `<p>${escapeHtml(describe(kind, c.parameters as Record<string, unknown>))}</p>` + (c.applied.source === 'pilot_default' ? `<p class="note">${escapeHtml(pilotDefaults[kind].basis)}</p>` : '')
      : `<p>${chip('No production-signed-off version: requests are refused', 'danger')}</p>`) + (view.canPropose ? `<a href="#propose-${kind}">Propose a new version →</a>` : '') + '</section>';
  }).join('');
  const versions = table({
    caption: 'Policy versions of this temple', attrs: 'data-policy-versions',
    head: ['Policy', 'Version', 'Parameters', 'Effective', 'Status', 'Decision'],
    rows: view.versions.map(v => [kindLabel[v.kind], String(v.version), escapeHtml(describe(v.kind, v.parameters as Record<string, unknown>)) + `<br><span class="muted">${escapeHtml(v.reason)}</span>`,
      escapeHtml(ist(v.effectiveFrom ?? v.requestedEffectiveFrom)) + (v.effectiveFrom && v.effectiveFrom !== v.requestedEffectiveFrom ? '<br><span class="muted">from approval (requested earlier)</span>' : ''),
      `<span data-policy-status="${v.status}" data-policy="${escapeHtml(v.id)}">${chip(v.status, v.status === 'approved' ? 'ok' : v.status === 'rejected' ? 'danger' : 'neutral')}</span>` +
        `<br><span class="muted">proposed by ${escapeHtml(v.proposedBy)}${v.decidedBy ? ', decided by ' + escapeHtml(v.decidedBy) : ''}${v.note ? ': ' + escapeHtml(v.note) : ''}</span>` +
        (v.productionSignOff ? '' : '<br><span class="muted">not production signed off</span>'),
      v.status === 'proposed' && view.canApprove && v.proposedBy !== view.personId
        ? form('policy-approve', '/v1/policies/decide', hidden('policy', v.id) + hidden('decision', 'approve') + '<label><span class="sr-only">Note</span><input name="note" maxlength="300" placeholder="Note (optional)"></label>', 'Approve') +
          form('policy-reject', '/v1/policies/decide', hidden('policy', v.id) + hidden('decision', 'reject') + '<label><span class="sr-only">Reason for rejecting</span><input name="note" required minlength="5" maxlength="300" placeholder="Reason"></label>', 'Reject')
        : '']),
    empty: 'No temple versions yet. See the current policy for each service above.',
  });
  return panel({ id: 'page-title', title: 'Refund, gate-exception and counter till policies', subtitle: templeName, close: '/temple', back: '/temple', backLabel: 'Overview',
    body: `<p class="note">A version is prepared by the appointed administrator or the accountant (the executive officer where the temple has neither) and approved by an independent decider: the executive officer at a temple with one approval line, otherwise an appointed administrator with a current authority instrument. ` +
      `It takes effect at its start or at approval, whichever is later, and never retroactively. Requests keep the version they were made under. ` +
      `No version here is production signed off: that sign-off is a separate authorized decision.</p>` +
      `<div class="policy-grid">${current}</div><h3>Versions</h3>${versions}` + (view.canPropose ? `<h3>Propose a new version</h3>${proposeForms(view)}` : '') });
}
