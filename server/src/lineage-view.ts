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
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Audit lineage · MyPrayer</title><link rel="stylesheet" href="/staff/temple.css"><link rel="stylesheet" href="/staff/drawer.css"><script type="module" src="/staff/drawer.js"></script></head><body>
  <header inert><a class="brand" href="/audit">pray<span></span></a><nav><a href="/audit">Audit evidence</a><a href="/staff/sign-in?manage">My assignment</a></nav></header>
  <main inert><p class="institution">${escapeHtml(institution)}</p><h1>Audit lineage</h1></main>
  ${drawer({ id: 'lineage-title', title: 'Lineage of ' + trace.receiptNumber, subtitle: 'From catalogue and tariff approval to settlement, including refused actions', close: '/audit', body })}</body></html>`;
}
