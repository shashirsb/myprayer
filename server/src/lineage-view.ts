// Auditor page for one booking's lineage, in the right drawer of the audit workspace.
import { drawer, escapeHtml } from './drawer.ts';
import type { martTotals, traceReceipt } from './lineage.ts';

const stageNames: Record<string, string> = { catalogue: 'Catalogue approval', tariff: 'Tariff approval', slot: 'Slot', booking: 'Hold, order and receipt', payment: 'Payment',
  print: 'Printing', reprint: 'Reprint', gate: 'Gate scans', refund: 'Refund', settlement: 'Settlement payout', other: 'Other' };
export function lineagePage(institution: string, chainOk: boolean, trace: NonNullable<ReturnType<typeof traceReceipt>>, totals: ReturnType<typeof martTotals> | null) {
  const groups = trace.stages.map(stage => {
    const steps = trace.steps.filter(s => s.stage === stage);
    return `<h3 data-lineage-stage="${stage}">${escapeHtml(stageNames[stage] ?? stage)} (${steps.length})</h3><ol class="lineage">${steps.map(s =>
      `<li data-step-seq="${s.seq}" data-step-outcome="${s.outcome}"${s.inMart === false ? ' data-step-missing' : ''}><strong>#${s.seq} ${escapeHtml(s.action)}</strong> · ${s.outcome}` +
      `${s.reason ? ' · ' + escapeHtml(s.reason) : ''} · ${escapeHtml(s.at)} · ${escapeHtml(s.role ?? s.actor)} · hash ${escapeHtml(s.hash.slice(0, 12))}…` +
      `${s.intact ? '' : ' · <em>HASH MISMATCH</em>'}${s.inMart === null ? '' : s.inMart ? ' · in mart' : ' · <em>not in mart</em>'}</li>`).join('')}</ol>`;
  }).join('');
  const body = `<dl class="lineage-summary" data-lineage data-steps="${trace.steps.length}" data-refused="${trace.refused}" data-chain="${chainOk ? 'verified' : 'failed'}"` +
    ` data-mart="${trace.mart ? (trace.mart.consistent && !trace.mart.missing ? 'complete' : 'incomplete') : 'unavailable'}">` +
    `<dt>Receipt</dt><dd>${escapeHtml(trace.receiptNumber)}</dd><dt>Steps</dt><dd>${trace.steps.length} (${trace.refused} refused)</dd>` +
    `<dt>Evidence chain</dt><dd>${chainOk ? 'verified end to end' : 'FAILED verification'}; every step's hash ${trace.allIntact ? 'matches' : 'DOES NOT match'}</dd>` +
    `<dt>Reporting mart</dt><dd>${trace.mart ? `${trace.steps.length - trace.mart.missing} of ${trace.steps.length} steps delivered, ${trace.mart.altered} altered` : 'not connected'}</dd>` +
    (totals ? `<dt>Mart totals</dt><dd data-mart-totals="${totals.matches ? 'match' : 'mismatch'}">${totals.martEvents} events for this temple; counts by action and outcome ${totals.matches ? 'match' : 'DO NOT match'} the source (${totals.sourceEvents}); ${totals.notYetDelivered} newer event(s) not yet delivered</dd>` : '') +
    `</dl>${groups}`;
  return drawer({ id: 'page-title', title: 'Lineage of ' + trace.receiptNumber, subtitle: 'From catalogue and tariff approval to settlement, including refused actions · ' + institution,
    close: '/audit', back: '/audit/lineage', backLabel: 'Trace another receipt', body: lookupForm(trace.receiptNumber) + body });
}
// Receipt lookup (GET): the trace page for a receipt number of the auditor's own scope.
export const lookupForm = (value = '') => `<form class="filters filters-inline" method="get" action="/audit/lineage" data-lineage-lookup role="search" aria-label="Trace a receipt">` +
  `<label>Receipt number <input name="receipt" value="${escapeHtml(value)}" required maxlength="80" spellcheck="false"></label><button type="submit" class="btn-secondary">Trace</button></form>`;
export function lineageLookup(institution: string, notFound = false) {
  return drawer({ id: 'page-title', title: 'Trace a receipt', subtitle: institution, close: '/audit', back: '/audit', backLabel: 'Audit evidence',
    body: (notFound ? '<p class="notice" role="alert">No receipt with that number is in your scope.</p>' : '<p class="note">Enter a receipt number to trace its booking from catalogue and tariff approval through payment, printing, the gate, refunds and settlement.</p>') + lookupForm() });
}
