// UPI payment set-up screens: /temple/upi-setup (the temple's own Razorpay account: enter keys, second-person approval, connection test, webhook
// address) and /ministry/upi-readiness (which temples in scope can take UPI). src/upi-setup.ts authorizes every read and action.
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { form, hidden, input, ist, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import type { UpiSetup } from './upi-setup.ts';
import { upiReadinessUrl, upiSetupUrl } from './upi-setup.ts';

const e = escapeHtml;
type View = Awaited<ReturnType<UpiSetup['view']>>;
type Setting = NonNullable<View['active']>;
const when = (at: string) => e(ist(at));

function testLine(s: Setting) {
  return s.test ? `<p data-upi-test="${s.test.ok ? 'ok' : 'failed'}">${s.test.ok ? chip('Connection test passed', 'ok') : chip('Connection test failed', 'danger')} ${when(s.test.at)}${s.test.detail ? ` · <small>${e(s.test.detail)}</small>` : ''}</p>`
    : '<p data-upi-test="none">' + chip('Not tested yet', 'warn') + '</p>';
}

function page(v: View) {
  const intro = '<p class="note">UPI payments at this temple go to <strong>this temple\'s own Razorpay account</strong>, which pays out to the temple\'s own bank account. ' +
    'MyPrayer never collects money centrally and never stores bank details: the temple opens its Razorpay account and completes KYC itself, then enters here only the keys MyPrayer needs to show QR codes and confirm payments. ' +
    'Secrets are kept in the secret store, not in the database, and are never shown again.</p>' +
    '<p class="note" data-upi-mode="test">This build accepts <strong>Razorpay test keys only</strong> (they start with rzp_test_). No real money moves. Live keys wait for the department\'s decision.</p>';
  const steps = '<ol class="steps"><li>The temple opens its own Razorpay account (in the temple\'s name, with its PAN, registration and bank account) and completes KYC.</li>' +
    '<li>In the Razorpay dashboard, in Test mode: Account &amp; Settings → API Keys → Generate Test Key. Copy the key ID and key secret.</li>' +
    `<li>In Razorpay → Webhooks, add the address below, choose a webhook secret of your own, and tick the events <code>qr_code.credited</code>, <code>payment.failed</code>, <code>refund.processed</code> and <code>refund.failed</code>.</li>` +
    '<li>The Executive Officer enters the key ID, key secret and webhook secret here. Another person with approval power approves.</li>' +
    '<li>Press <em>Test connection</em>. When it passes, counters at this temple can take UPI.</li></ol>';
  const webhook = `<p>Webhook address for this temple: <code data-upi-webhook>${e(v.webhookUrl)}</code></p>` +
    (v.webhookUrl.startsWith('https://') ? '' : '<p class="consequence">Razorpay can only deliver to a public https address. On this development server payments are confirmed by the background status check instead.</p>');

  const current = v.active
    ? `<div data-upi-active="${e(v.active.id)}"><p>${chip('Active', 'ok')} Razorpay key <code>${e(v.active.keyIdMasked)}</code> · approved by ${e(v.active.decision?.by ?? '')} ${v.active.decision ? when(v.active.decision.at) : ''}</p>${testLine(v.active)}` +
      ((v.can.propose || v.can.approve) && !v.production ? form('/v1/upi/setup/test', 'upi-test-active', hidden('setting', v.active.id) + '<p class="consequence">Creates a ₹1 single-use test QR on this account and closes it at once. Nobody pays it.</p>', 'Test connection', true) : '') + '</div>'
    : '<p data-upi-active="none">' + chip('Not set up', 'warn') + ' Counters at this temple cannot take UPI until a set-up is approved.</p>';

  let pending = '';
  if (v.pending) {
    const p = v.pending;
    const mine = p.proposedBy === v.me;
    pending = `<div data-upi-pending="${e(p.id)}"><p>${chip('Awaiting approval', 'warn')} Razorpay key <code>${e(p.keyIdMasked)}</code> · entered by ${e(p.proposedBy)} ${when(p.proposedAt)}</p>${testLine(p)}` +
      ((v.can.propose || v.can.approve) && !v.production ? form('/v1/upi/setup/test', 'upi-test-pending', hidden('setting', p.id) + '<p class="consequence">Check the keys before approving: creates and closes a ₹1 test QR.</p>', 'Test connection', true) : '') +
      (v.can.approve && !mine ? form('/v1/upi/setup/decide', 'upi-decide', hidden('setting', p.id) + select('decision', 'Decision', [['approve', 'Approve: use this account for UPI'], ['reject', 'Reject']]) +
        input('reason', 'Reason', 'required minlength="5" maxlength="250"') + '<p class="consequence">On approval, every new UPI QR at this temple is drawn on this account. A set-up already active is replaced.</p>', 'Record decision')
        : mine ? '<p><small>Another person with approval power decides. You entered these keys.</small></p>' : '<p><small>Waiting for a person with approval power.</small></p>') + '</div>';
  }

  const enter = v.can.propose && !v.pending && !v.production ? form('/v1/upi/setup/propose', 'upi-propose',
    input('keyId', 'Razorpay key ID', 'required maxlength="64" placeholder="rzp_test_…" spellcheck="false"') +
    '<label>Key secret <input name="keySecret" type="password" required maxlength="128" autocomplete="new-password" spellcheck="false"></label>' +
    '<label>Webhook secret (the one you chose in Razorpay → Webhooks) <input name="webhookSecret" type="password" required maxlength="128" autocomplete="new-password" spellcheck="false"></label>' +
    '<p class="consequence">The two secrets go to the secret store and are never displayed again. Another person must approve before this account is used.</p>',
    v.active ? 'Enter replacement keys' : 'Enter keys for approval') : v.production ? '<p class="note">UPI is not activated in production.</p>' : '';

  const history = table({ caption: 'Earlier set-ups', head: ['Key', 'Status', 'Entered', 'Decision'], attrs: 'data-upi-history',
    rows: v.history.map(s => [`<code>${e(s.keyIdMasked)}</code>`, e(s.status === 'replaced' ? 'Replaced' : 'Rejected'), `${e(s.proposedBy)}<br><small>${when(s.proposedAt)}</small>`,
      s.decision ? `${e(s.decision.outcome)} by ${e(s.decision.by)}<br><small>${e(s.decision.reason)}</small>` : '—']), empty: 'None.' });

  return drawer({ id: 'page-title', title: 'UPI payment set-up', subtitle: `${v.temple.name} · ${v.temple.registryCode}`, close: '/temple', back: '/temple', backLabel: 'Temple',
    body: intro + section('This temple\'s account', current + pending) + (enter ? section(v.active ? 'Replace keys' : 'Enter keys', enter) : '') +
      section('How to connect the temple\'s Razorpay account', steps + webhook) + section('History', history) });
}
export async function upiSetupPage(svc: UpiSetup, session: string): Promise<{ main: Panel }> { return { main: page(await svc.view(session)) }; }

const stateLabel: Record<string, [string, 'ok' | 'warn' | 'danger' | 'neutral']> = {
  ready: ['Ready: approved and tested', 'ok'], approved_not_tested: ['Approved, not tested', 'warn'], awaiting_approval: ['Keys entered, awaiting approval', 'warn'], not_set_up: ['Not set up', 'neutral'],
};
export async function upiReadinessPage(svc: UpiSetup, session: string): Promise<{ main: Panel }> {
  const v = await svc.readiness(session);
  const counts = Object.keys(stateLabel).map(k => `${stateLabel[k]![0]}: ${v.rows.filter(r => r.state === k).length}`).join(' · ');
  return { main: drawer({ id: 'page-title', title: 'UPI readiness', subtitle: 'Temples in your scope', close: '/ministry', back: '/ministry', backLabel: 'Ministry',
    body: '<p class="note">Each temple takes UPI on its own Razorpay account, paid into its own bank account. This page shows only whether a temple is ready; keys and secrets stay with the temple.</p>' +
      `<p data-upi-counts>${e(counts)}</p>` +
      table({ caption: 'Temples', head: ['Temple', 'Registry code', 'UPI', 'Last connection test'], attrs: 'data-upi-readiness',
        rows: v.rows.map(r => [e(r.temple), e(r.registryCode), `<span data-upi-state="${e(r.registryCode)}:${e(r.state)}">${chip(stateLabel[r.state]![0], stateLabel[r.state]![1])}</span>`,
          r.lastTest ? `${r.lastTest.ok ? 'Passed' : 'Failed'} · ${when(r.lastTest.at)}` : '—']), empty: 'No temples in your scope.' }) }) };
}
export { upiReadinessUrl, upiSetupUrl };
