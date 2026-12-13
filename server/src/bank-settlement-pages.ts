// Bank reconciliation screen (SH-01, pre-GCP batch 11): /temple/bank-reconciliation with the statement import, the lines of one statement and
// their status, the review forms for another person, book movements by journal, movements missing in the bank, and the BK rule sources.
// src/bank-settlement.ts authorizes every read and action; this page decides only what to show.
import type { BankSettlement } from './bank-settlement.ts';
import { bankJournalLabels } from './bank-settlement-policy.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { form, hidden, ist } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';

const e = escapeHtml;
export const bankUrl = '/temple/bank-reconciliation';
export const bankStatementUrl = (id: string) => bankUrl + '/statements/' + encodeURIComponent(id);
const rupees = (m: number) => '₹' + (m / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const journalName = new Map(bankJournalLabels);
type View = Awaited<ReturnType<BankSettlement['overview']>>;
const tone: Record<string, 'ok' | 'warn' | 'danger' | 'neutral'> = { matched: 'ok', suggested: 'warn', unmatched: 'danger', amount_mismatch: 'danger', duplicate: 'neutral', excluded: 'neutral' };
const label: Record<string, string> = { matched: 'Matched', suggested: 'Suggested: needs a person', unmatched: 'Unmatched', amount_mismatch: 'Amount differs', duplicate: 'Duplicate', excluded: 'Excluded' };

function page(v: View) {
  const rules = `<details class="note" data-bk-rules="${v.productionReady ? 'ready' : 'pending'}"><summary>Rules BK-1 to BK-3: ${v.productionReady ? 'decided by the department' : 'proposed values awaiting the department (' + e(v.missing.join(', ')) + ')'}</summary><ul>${
    Object.entries(v.sources).map(([id, s]) => `<li data-rule-source="${e(id)}:${e(s.state)}"><strong>${e(id)}</strong> ${e(s.state === 'demo-default' ? 'proposed value, development only' : s.state === 'approved-synthetic-fixture' ? 'approved synthetic fixture (never production)' : 'approved by order ' + (s.orderReference ?? ''))}</li>`).join('')}</ul></details>`;
  const importForm = v.can.import ? form('/v1/bank/statements', 'bank-import', hidden('requestKey', 'bst-' + Date.now().toString(36)) +
    '<label>Statement reference <input name="statementRef" required maxlength="40" autocomplete="off"></label>' +
    '<label>Lines (date,CR|DR,amount,reference,bank txn id,narration; one per line) <textarea data-rows="bank" name="lines" required rows="6" maxlength="60000" spellcheck="false"></textarea></label>' +
    '<p class="consequence">Each line is matched to a posted bank movement of this temple by reference and amount; a repeated bank transaction is recorded as a duplicate and never matched twice. Synthetic statements only.</p>', 'Import statement') : '';
  const rematch = v.can.import ? form('/v1/bank/rematch', 'bank-rematch', '<p class="consequence">Tries the open lines again against movements recorded since (late settlements or payouts).</p>', 'Match open lines again', true) : '';
  const statements = table({ caption: 'Statements', head: ['Statement', 'Bank reference', 'Period', 'Lines', 'Credits', 'Debits', 'Imported'], numeric: [3, 4, 5], attrs: 'data-bank-statements',
    rows: v.statements.map(s => [`<a href="${e(bankStatementUrl(s.id))}" data-statement="${e(s.number)}">${e(s.number)}</a>`, e(s.statementRef), `${e(s.from)} to ${e(s.to)}`, String(s.lines), rupees(s.creditsMinor), rupees(s.debitsMinor), `${e(s.by)}<br><small>${e(ist(s.at))}</small>`]),
    empty: 'No statement imported yet.' });
  const options = v.unmatchedMovements.map(m => `<option value="${e(m.key)}">${e(m.businessDay)} · ${m.direction === 'credit' ? 'in' : 'out'} ${rupees(m.amountMinor)} · ${e(m.memo)}</option>`).join('');
  const reviewForms = (l: View['lines'][number]) => {
    if (!v.can.review || l.importedBy === v.me) return l.importedBy === v.me && (l.status !== 'matched' && l.status !== 'excluded') ? '<small>Another person reviews this line.</small>' : '';
    const reason = '<label>Reason <input name="reason" required minlength="5" maxlength="250"></label>';
    if (l.status === 'suggested') return form('/v1/bank/lines/review', 'bank-confirm', hidden('line', l.id) + hidden('action', 'confirm') + reason, 'Confirm match', true) +
      form('/v1/bank/lines/review', 'bank-reject', hidden('line', l.id) + hidden('action', 'reject') + reason, 'Reject suggestion', true);
    if (l.status === 'unmatched' || l.status === 'amount_mismatch' || l.status === 'duplicate') return (options ? form('/v1/bank/lines/review', 'bank-match', hidden('line', l.id) + hidden('action', 'match') +
      `<label>Book movement <select name="target">${options}</select></label>` + reason, 'Match by hand', true) : '') + form('/v1/bank/lines/review', 'bank-exclude', hidden('line', l.id) + hidden('action', 'exclude') + reason, 'Exclude', true);
    return '';
  };
  const lines = v.statement ? section(`Lines of ${v.statement.number}`, table({ caption: 'Lines', head: ['#', 'Date', 'In / out', 'Amount', 'Reference', 'Status', 'Book movement', ''], numeric: [3], attrs: 'data-bank-lines',
    rows: v.lines.map(l => [String(l.n), e(l.date), l.direction === 'credit' ? 'In' : 'Out', rupees(l.amountMinor), e(l.reference),
      `<span data-line-status="${l.n}:${l.status}">${chip(label[l.status] ?? l.status, tone[l.status] ?? 'neutral')}</span>${l.review ? `<br><small>${e(l.review.action)} by ${e(l.review.by)}</small>` : ''}`,
      l.match ? `${e(journalName.get(l.match.journal) ?? l.match.journal)}<br><small>${e(l.match.memo)} · ${rupees(l.match.amountMinor)} · ${e(l.match.how.replace('_', ' '))}</small>`
        : l.candidate ? `<small>Reference found on ${e(l.candidate.memo)} for ${rupees(l.candidate.amountMinor)}</small>` : l.duplicateOf ? '<small>Already on an earlier line</small>' : '—',
      reviewForms(l)]), empty: 'No lines.' })) : '';
  const journals = table({ caption: 'Bank movements by journal', head: ['Journal', 'Money in', 'Money out', 'Movements', 'Matched'], numeric: [1, 2, 3, 4], attrs: 'data-bank-journals',
    rows: v.byJournal.map(j => [e(journalName.get(j.journal) ?? j.journal), rupees(j.inMinor), rupees(j.outMinor), String(j.movements), `<span data-journal-matched="${e(j.journal)}:${j.matched}">${j.matched}</span>`]), empty: 'No journal read.' });
  const missing = table({ caption: 'In the books, not yet in the bank', head: ['Day', 'Journal', 'In / out', 'Amount', 'Entry'], numeric: [3], attrs: 'data-bank-missing',
    rows: v.missingInBank.map(m => [e(m.businessDay), e(journalName.get(m.journal) ?? m.journal), m.direction === 'credit' ? 'In' : 'Out', rupees(m.amountMinor), e(m.memo)]), empty: 'Nothing overdue.' });
  const summary = `<p data-bank-counts="${e(Object.entries(v.counts).map(([k, n]) => k + '=' + n).join(','))}">${Object.entries(v.counts).map(([k, n]) => `${e(label[k] ?? k)}: ${n}`).join(' · ') || 'No lines yet.'}${v.reversedPairs ? ` · ${v.reversedPairs} reversed movement(s) left out` : ''}</p>`;
  return drawer({ id: 'page-title', title: 'Bank reconciliation', subtitle: `${v.temple.name} · ${v.today} (IST) · synthetic statements only`, close: '/temple', back: '/temple', backLabel: 'Temple',
    body: '<p class="note">The temple bank account as a whole: every module\'s posted bank movements against the bank statement. Exceptions are reviewed by a person other than the one who imported the statement. Every action and refusal is recorded.</p>' +
      rules + summary + section('Import', importForm + rematch) + section('Statements', statements) + lines + section('Books', journals + missing) });
}
export async function bankPage(svc: BankSettlement, session: string, statement?: string | null): Promise<{ main: Panel }> {
  return { main: page(await svc.overview(session, { statement })) };
}
