// Ritual operations screens (pre-GCP batch 8, M11-02 and M11-03): /temple/ritual-operations with partial-day blackouts, seva rates and priest
// remuneration statements, endowment sevas, seva materials and the promised-versus-performed report (/temple/ritual-operations/report, CSV at
// /temple/ritual-operations/report.csv); a statement drawer at /temple/ritual-operations/statements/<id>; the Ministry counts at
// /ministry/ritual-operations. src/ritual-ops.ts authorizes every read and action; this page decides only what to show.
import { aboveLimitNote } from './above-limit.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { form, hidden, input, ist, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import type { RitualOps } from './ritual-ops.ts';
import { helpBox, moreDetails, nameOf, noPeople } from './rituals-ux.ts';
import type { RitualPeople } from './rituals-ux.ts';
// The roster names for this render (set per request in ritualOpsPage; pages render synchronously after it is set).
let names: RitualPeople = noPeople;
const who = (id: string) => e(nameOf(names, id));
import { blackoutCategoryLabels, cancelCategoryLabels } from './rituals-policy.ts';
import { districtName } from './district-name.ts';

const e = escapeHtml;
export const ritualOpsUrl = '/temple/ritual-operations';
export const ritualOpsReportUrl = ritualOpsUrl + '/report';
export const ritualOpsWindowUrl = (id: string) => ritualOpsUrl + '/windows/' + encodeURIComponent(id);
export const ritualOpsStatementUrl = (id: string) => ritualOpsUrl + '/statements/' + encodeURIComponent(id);
export const ministryRitualOpsUrl = '/ministry/ritual-operations';
const rupees = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const label = (list: [string, string][], k: string) => list.find(([x]) => x === k)?.[1] ?? k;
const tone = (s: string) => ['approved', 'paid', 'active', 'fulfilled', 'scheduled'].includes(s) ? chip(s, 'ok') : ['rejected', 'payout_failed', 'missed', 'not_scheduled', 'failed'].includes(s) ? chip(s.replace('_', ' '), 'danger') : chip(s.replace(/_/g, ' '), 'warn');
const textarea = (name: string, l: string, attrs = '') => `<label>${e(l)} <textarea name="${e(name)}" ${attrs}></textarea></label>`;
type View = Awaited<ReturnType<RitualOps['overview']>>;
type Report = Awaited<ReturnType<RitualOps['report']>>;

function rules(v: { productionReady: boolean; missing: string[]; rules: Record<string, { state: string; orderReference?: string }> }) {
  return `<details class="note" data-rx-rules="${v.productionReady ? 'ready' : 'pending'}"><summary>Rules RX-1 to RX-5: ${v.productionReady ? 'decided by the department' : 'proposed values awaiting the department (' + e(v.missing.join(', ')) + ')'}</summary><ul>${
    Object.entries(v.rules).map(([id, s]) => `<li data-rule-source="${e(id)}:${e(s.state)}"><strong>${e(id)}</strong> ${e(s.state === 'demo-default' ? 'proposed value, development only' : s.state === 'approved-synthetic-fixture' ? 'approved synthetic fixture (never production)' : 'approved by order ' + (s.orderReference ?? ''))}</li>`).join('')}</ul></details>`;
}
function statementsTable(v: View) {
  return table({ caption: 'Remuneration statements', head: ['Number', 'Priest', 'Month', 'Rituals', 'Amount', 'Status', ''], numeric: [3, 4], attrs: 'data-statements',
    rows: v.statements.map(s => [`<a data-opens-drawer href="${e(ritualOpsStatementUrl(s.id))}">${e(s.number)}</a>`, who(s.priestId), e(s.month), String(s.lines.length), rupees(s.amountMinor),
      `<span data-statement="${e(s.number)}:${e(s.status)}">${tone(s.status)}</span>${s.payout?.reference ? ' <small data-payout-ref>' + e(s.payout.reference) + '</small>' : ''}`,
      s.status === 'prepared' && v.can.rateApprove && s.preparedBy !== v.me && s.priestId !== v.me ? (v.above.includes(s.id) ? aboveLimitNote : form('/v1/ritual-ops/statements/decide', 'statement-decide', hidden('statement', s.id) + select('outcome', 'Decision', [['approved', 'Approve'], ['rejected', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Record decision', true))
        : (s.status === 'approved' && !s.payout || s.status === 'payout_failed') && v.can.release && s.priestId !== v.me ? form('/v1/ritual-ops/statements/release', 'statement-release', hidden('statement', s.id) + '<p class="consequence">Pays through the simulated payout rail (no real money moves) and posts one journal entry.</p>', s.status === 'payout_failed' ? 'Release again' : 'Release payout', true) : '']),
    empty: v.full ? 'No statements yet.' : 'No remuneration statements for you yet.' });
}

function page(v: View): Panel {
  const sevaOptions = v.sevas.map(s => [s.id, s.name] as [string, string]);
  if (!v.full) return drawer({ id: 'page-title', title: 'My remuneration', subtitle: `${v.temple.name} · ${v.today} (IST)`, close: '/temple/rituals', back: '/temple/rituals', backLabel: 'Ritual calendar',
    body: '<div class="ritual-summary"><p class="ritual-sentence">What you are paid for the rituals you performed. The accountant prepares a statement each month; a finance approver approves it.</p></div>' + statementsTable(v) +
      helpBox(names, ['accountant', 'ritual-lead'], 'if a ritual you performed is missing from a statement.') + moreDetails('More details: rules and payouts', '<p class="note">Payouts here are simulated: no real money moves in this environment.</p>' + rules(v)) });
  const windows = section('Partial-day blackouts', table({ caption: 'Windows', head: ['Day', 'From', 'To', 'Category', 'Reason', 'State', ''], attrs: 'data-windows',
    rows: v.windows.flatMap(d => d.windows.map(w => [e(d.day), e(w.from), e(w.to), e(label(blackoutCategoryLabels, w.category)), e(w.reason),
      `<span data-window="${e(d.day)}:${e(w.from)}-${e(w.to)}:${windowState(w)}">${windowChip(w)}</span>`,
      w.status === 'proposed' && !w.lifted && v.can.rateApprove && w.by !== v.me ? `<a data-opens-drawer href="${e(ritualOpsWindowUrl(w.id))}" data-window-open="${e(w.id)}">Decide</a>` + ' ' + windowDecideForm(d.day, w) : '',
      !w.lifted && w.status !== 'rejected' && v.can.windows ? form('/v1/ritual-ops/windows/lift', 'window-lift', hidden('requestKey', key('wlf')) + hidden('day', d.day) + hidden('window', w.id) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Lift', true) : ''])),
    empty: 'No partial-day blackouts ahead.' }) + (v.can.windows && v.settings.windowsAllowed ? form('/v1/ritual-ops/windows', 'window-declare', hidden('requestKey', key('win')) + input('day', 'Day', `type="date" required min="${e(v.today)}"`) +
      input('from', 'From (IST)', 'type="time" required step="300"') + input('to', 'To (IST)', 'type="time" required step="300"') + select('category', 'Category', blackoutCategoryLabels.filter(([k]) => v.settings.windowCategories.includes(k))) +
      textarea('reason', 'Reason', 'required minlength="5" maxlength="250"') + `<p class="consequence">No ritual can be scheduled or moved into this window. Refused while scheduled rituals overlap it; cancel or move them first. At least ${v.settings.windowMinMinutes} minutes.</p>`, 'Declare window') : ''));
  const rates = section('Seva rates (per performance)', table({ caption: 'Rates', head: ['Number', 'Seva', 'Amount', 'From', 'Status', ''], numeric: [2], attrs: 'data-rates',
    rows: v.rates.map(r => [e(r.number), e(r.itemName), rupees(r.amountMinor), e(r.effectiveFrom), `<span data-rate="${e(r.itemName)}:${e(r.status)}">${tone(r.status)}</span>`,
      r.status === 'pending' && v.can.rateApprove && r.proposedBy !== v.me ? (v.above.includes(r.id) ? aboveLimitNote : form('/v1/ritual-ops/rates/decide', 'rate-decide', hidden('rate', r.id) + select('outcome', 'Decision', [['approved', 'Approve'], ['rejected', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Record decision', true)) : '']),
    empty: 'No rates proposed yet.' }) + (v.can.rateDraft && v.settings.remunerationEnabled && sevaOptions.length ? form('/v1/ritual-ops/rates', 'rate-propose', hidden('requestKey', key('rrt')) + select('seva', 'Seva', sevaOptions) +
      input('amount', 'Rupees per performance', `required inputmode="decimal" pattern="[0-9]+(\\.[0-9]{1,2})?" max="${v.settings.maxRateRupees}"`) + input('effectiveFrom', 'From', 'type="date" required') + textarea('reason', 'Reason', 'required minlength="5" maxlength="250"') +
      '<p class="consequence">A finance approver other than you decides. Remuneration uses the approved rate in force on the ritual day.</p>', 'Propose rate', true) : ''));
  const prepare = v.can.prepare && v.settings.remunerationEnabled ? form('/v1/ritual-ops/statements', 'statement-prepare', hidden('requestKey', key('prm')) + select('priest', 'Priest', v.priests.map(p => [p, nameOf(names, p)])) +
    input('month', 'Month', `type="month" required max="${e(v.today.slice(0, 7))}"`) + '<p class="consequence">Takes every ritual the priest fulfilled in the month that is not already on a statement, at the rate in force on its day. A finance approver who is neither you nor the priest approves.</p>', 'Prepare statement', true) : '';
  const remuneration = section('Priest remuneration', statementsTable(v) + prepare + (v.journal.length ? table({ caption: 'Journal (synthetic account mapping)', head: ['Posted', 'Entry', 'Debit', 'Credit', 'Amount'], numeric: [4], attrs: 'data-ritual-journal',
    rows: v.journal.map(j => [e(ist(j.postedAt)), e(j.memo), e(j.lines[0].account + ' ' + j.lines[0].name), e(j.lines[1].account + ' ' + j.lines[1].name), rupees(j.totalMinor)]), empty: '' }) : '') +
    (v.payoutAvailable ? '' : '<p class="note" data-payout-unavailable>No payout rail is configured here: approved statements cannot be paid.</p>'));
  const endowments = section('Endowment sevas', table({ caption: 'Linked endowments', head: ['Number', 'Endowment', 'Seva', 'Obligation', 'Scheduled', 'Performed', 'State', ''], numeric: [4, 5], attrs: 'data-endowment-links',
    rows: v.links.map(l => [e(l.number), e(l.endowmentNumber), `${e(l.itemName)} at ${e(l.start)}`, e(l.obligation.every === 'year' ? `Every year on ${l.obligation.day}/${l.obligation.month}` : `Every month on day ${l.obligation.day}`),
      `<span data-link-scheduled="${e(l.number)}:${l.dues.filter(d => d.outcome === 'scheduled').length}">${l.dues.filter(d => d.outcome === 'scheduled').length}</span>${l.dues.some(d => d.outcome === 'not_scheduled') ? ' ' + chip(l.dues.filter(d => d.outcome === 'not_scheduled').length + ' not scheduled', 'danger') : ''}`,
      `<span data-link-performed="${e(l.number)}:${l.performed.length}">${l.performed.length}</span>`, tone(l.status),
      l.status === 'active' && v.can.endowment ? form('/v1/ritual-ops/endowments/generate', 'endowment-generate', hidden('link', l.id), 'Schedule due days', true) +
        form('/v1/ritual-ops/endowments/end', 'endowment-end', hidden('link', l.id) + input('reason', 'Reason to end', 'required minlength="10" maxlength="250"'), 'End link', true) : '']),
    empty: 'No endowment is linked to a seva yet.' }) + (v.can.endowment ? (v.endowments.length && sevaOptions.length ? form('/v1/ritual-ops/endowments', 'endowment-link', hidden('requestKey', key('esv')) +
      select('endowment', 'Funded endowment', v.endowments.map(x => [x.id, `${x.number} · ${x.obligation.text}`])) + select('seva', 'Seva', sevaOptions) + input('start', 'Start (IST)', 'type="time" required step="300"') +
      input('durationMinutes', 'Duration (minutes)', 'inputmode="numeric" pattern="[0-9]{1,3}"') + '<p class="consequence">Schedule the obligation days through the ritual calendar (blackouts and clashes apply). A fulfilled ritual is recorded as the endowment\'s performance.</p>', 'Link endowment', true)
      : '<p class="muted">No funded endowment to link.</p>') + form('/v1/ritual-ops/endowments/record', 'endowment-record', '', 'Record performances now', true) : ''));
  const ingredientOptions = v.ingredients.map(i => [i.id, `${i.name} (${i.unit})`] as [string, string]);
  const materials = section('Seva materials', table({ caption: 'Materials per performance', head: ['Seva', 'Materials'], attrs: 'data-material-profiles',
    rows: v.profiles.map(p => [e(p.itemName), p.materials.map(m => `<span data-material="${e(p.itemName)}:${e(m.name)}:${m.perPerformance}">${e(m.name)} ${m.perPerformance} ${e(m.unit)}</span>`).join(', ') || '—']), empty: 'No materials recorded for any seva.' }) +
    (v.can.materials && v.settings.materialsTracked && sevaOptions.length && ingredientOptions.length ? form('/v1/ritual-ops/materials', 'material-set', select('seva', 'Seva', sevaOptions) + select('ingredient', 'Stores item', ingredientOptions) +
      input('perPerformance', 'Quantity per performance (0 removes)', 'required inputmode="numeric" pattern="[0-9]{1,7}"'), 'Save material', true) : '') +
    table({ caption: 'Needed for the next 14 days', head: ['Material', 'Rituals', 'Needed', 'Issued', 'In stores', 'Short'], numeric: [1, 2, 3, 4, 5], attrs: 'data-material-forecast',
      rows: v.forecast.map(f => [e(f.name), String(f.rituals), `${f.required} ${e(f.unit)}`, String(f.issued), String(f.onHand), f.short ? `<span data-short="${e(f.name)}:${f.short}">${chip(String(f.short), 'danger')}</span>` : '0']), empty: 'No scheduled ritual needs recorded materials.' }) +
    (v.can.issue && v.upcoming.length && v.lots.length ? form('/v1/ritual-ops/materials/issue', 'material-issue', hidden('requestKey', key('rmi')) + select('occurrence', 'Ritual', v.upcoming.map(o => [o.id, `${o.number} · ${o.itemName} · ${o.day} ${o.start}`])) +
      select('ingredient', 'Material', ingredientOptions) + select('storesLot', 'Stores lot', v.lots.map(l => [l.id, `${l.supplierLot} · ${v.ingredients.find(i => i.id === l.ingredientId)?.name ?? ''} · ${l.onHand} on hand`])) +
      input('quantity', 'Quantity', 'required inputmode="numeric" pattern="[0-9]{1,7}"') + input('note', 'Note (needed above the standard)', 'maxlength="250"'), 'Issue to ritual', true) : '') +
    table({ caption: 'Recent issues', head: ['Number', 'Ritual', 'Material', 'Lot', 'Quantity', 'Standard', ''], numeric: [4, 5], attrs: 'data-material-issues',
      rows: v.issues.map(i => [e(i.number), e(i.occurrenceNumber), e(i.name), e(i.supplierLot), `${i.quantity} ${e(i.unit)}`, String(i.standardQty), i.overStandard ? `<span data-over-standard="${e(i.number)}">${chip('above standard', 'warn')}</span>` : '']), empty: 'No materials issued yet.' }));
  return drawer({ id: 'page-title', title: 'Ritual operations', subtitle: `${v.temple.name} · ${v.today} (IST)`, close: '/temple/rituals', back: '/temple/rituals', backLabel: 'Ritual calendar',
    actions: `<a class="button btn-secondary" href="${ritualOpsReportUrl}" data-promised-report>Promised versus performed</a>`,
    body: '<div class="ritual-summary"><p class="ritual-sentence">The less frequent work around rituals. Pick a tab: part-day closures, seva rates, priest pay, endowment sevas or materials.</p></div>' +
      windows + rates + remuneration + endowments + materials + moreDetails('More details: rules RX-1 to RX-5 and the evidence chain', '<p class="note">Partial-day blackouts, priest remuneration (simulated payouts only), endowment sevas and seva materials. Every action and refusal is recorded on the evidence chain.</p>' + rules(v)) });
}
// A closure of the temple to rituals for part of a day: in force, waiting for the Executive Officer (proposed by someone else), or turned down.
type WindowRow = { id: string; from: string; to: string; category: string; reason: string; by: string; at: string; lifted?: unknown; status?: 'proposed' | 'approved' | 'rejected';
  decision?: { by: string; at: string; outcome: string; note: string } };
const windowState = (w: WindowRow) => w.lifted ? 'lifted' : w.status === 'proposed' ? 'proposed' : w.status === 'rejected' ? 'rejected' : 'active';
const windowChip = (w: WindowRow) => w.lifted ? chip('lifted', 'neutral') : w.status === 'proposed' ? chip('waiting for the Executive Officer', 'warn') : w.status === 'rejected' ? chip('not approved', 'neutral') : chip('active', 'warn');
const windowDecideForm = (day: string, w: WindowRow) => form('/v1/ritual-ops/windows/decide', 'window-decide', hidden('day', day) + hidden('window', w.id) +
  select('outcome', 'Decision', [['approved', 'Approve the closure'], ['rejected', 'Do not approve']]) + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Record decision', true);
function windowDrawer(v: View, id: string): Panel | null {
  const found = v.windows.flatMap(d => d.windows.map(w => ({ day: d.day, w }))).find(x => x.w.id === id);
  if (!found) return null;
  const { day, w } = found;
  const act = w.status === 'proposed' && !w.lifted ? (w.by === v.me ? '<p class="note">You proposed this closure; the Executive Officer decides it.</p>' : v.can.rateApprove ? windowDecideForm(day, w) : '<p class="note">The Executive Officer decides this closure.</p>') : '';
  return drawer({ id: 'window-title', title: `Closure to rituals on ${day}`, subtitle: `${w.from} to ${w.to} (IST) · ${label(blackoutCategoryLabels, w.category)}`, close: ritualOpsUrl,
    body: `<p data-window-detail="${e(day)}:${e(w.from)}-${e(w.to)}:${windowState(w)}">${windowChip(w)} proposed by ${who(w.by)} on ${e(ist(w.at))}.</p><p>${e(w.reason)}</p>` +
      (w.decision ? `<p>${w.decision.outcome === 'approved' ? 'Approved' : 'Not approved'} by ${who(w.decision.by)}: ${e(w.decision.note)}</p>` : '') +
      (w.status === 'proposed' ? '<p class="note">No ritual is stopped from this time until the Executive Officer approves it.</p>' : '') + (act ? section('Decision', act) : '') });
}
function statementDrawer(r: Awaited<ReturnType<RitualOps['statement']>>): Panel {
  const s = r.statement;
  return drawer({ id: 'statement-title', title: `Statement ${s.number}`, subtitle: `${nameOf(names, s.priestId)} · ${s.month} · ${rupees(s.amountMinor)}`, close: ritualOpsUrl,
    body: `<p data-statement-detail="${e(s.number)}:${e(s.status)}">${tone(s.status)} prepared by ${who(s.preparedBy)} on ${e(ist(s.preparedAt))}${s.decision ? `; ${e(s.decision.outcome)} by ${who(s.decision.by)} (${e(s.decision.note)})` : ''}</p>` +
      table({ caption: 'Rituals paid', head: ['Ritual', 'Seva', 'Day', 'On behalf', 'Rate', 'Amount'], numeric: [5], attrs: 'data-statement-lines',
        rows: s.lines.map(l => [e(l.number), e(l.itemName), e(l.day), l.onBehalf ? 'yes' : 'no', e(l.rateNumber), rupees(l.amountMinor)]), empty: '' }) +
      (s.excluded.length ? table({ caption: 'Not included', head: ['Ritual', 'Why'], attrs: 'data-statement-excluded', rows: s.excluded.map(x => [e(x.number), e(x.reason.replace(/_/g, ' '))]), empty: '' }) : '') +
      (s.payout ? `<p data-payout="${e(s.payout.state)}">Payout ${e(s.payout.state)} after ${s.payout.attempts} attempt(s)${s.payout.reference ? ', reference ' + e(s.payout.reference) : ''} (simulated).</p>` : '') +
      (r.events.length ? table({ caption: 'Audit trail', head: ['When', 'Action', 'Outcome', 'By'], attrs: 'data-statement-events', rows: r.events.map(x => [e(ist(String(x.at))), e(x.action), e(x.outcome), e(x.actor)]), empty: '' }) : '') });
}
export function reportPanel(r: Report): Panel {
  const pct = (x: number | null) => x === null ? '—' : x + '%';
  const sevas = table({ caption: 'Per seva', head: ['Seva', 'Promised', 'Fulfilled', 'On behalf', 'Cancelled', 'Overdue', 'Missed', 'Upcoming', 'Performed'], numeric: [1, 2, 3, 4, 5, 6, 7, 8], attrs: 'data-report-sevas',
    rows: r.sevaRows.map(s => [`<span data-report-seva="${e(s.itemName)}:${s.promised}:${s.fulfilled}:${s.cancelled}:${s.missed}">${e(s.itemName)}</span>`, String(s.promised), String(s.fulfilled), String(s.onBehalf),
      s.cancelled ? `${s.cancelled} <small>(${Object.entries(s.cancelledBy).map(([k, n]) => `${e(label(cancelCategoryLabels, k))} ${n}`).join(', ')})</small>` : '0', String(s.overdue), s.missed ? chip(String(s.missed), 'danger') : '0', String(s.upcoming), pct(s.rate)]),
    empty: 'No rituals in this window.' });
  const endow = r.endowmentRows.map(x => table({ caption: `${x.endowmentNumber} · ${x.itemName} · ${x.obligation}`, head: ['Due', 'Ritual day', 'Ritual', 'State', 'Performance recorded'], attrs: `data-report-endowment="${e(x.endowmentNumber)}:${x.promised}:${x.fulfilled}:${x.missed}"`,
    rows: x.dues.map(d => [e(d.due), e(d.day ?? '—'), e(d.occurrenceNumber ?? '—'), `<span data-due="${e(d.due)}:${e(d.state)}">${tone(d.state)}</span>${d.reason ? ' <small>' + e(d.reason.replace(/_/g, ' ')) + '</small>' : ''}`, d.performanceRecorded ? 'yes' : 'no']),
    empty: 'No obligation day in this window.' })).join('');
  const unlinked = r.unlinked.length ? table({ caption: 'Funded endowments with no seva linked', head: ['Endowment', 'Obligation', 'Due days in window', 'Performances recorded'], numeric: [2, 3], attrs: 'data-report-unlinked',
    rows: r.unlinked.map(u => [e(u.endowmentNumber), e(u.obligation), String(u.duesInWindow), String(u.performancesInWindow)]), empty: '' }) : '';
  const t = r.totals;
  return drawer({ id: 'page-title', title: 'Promised versus performed', subtitle: `${r.temple.name} · ${r.from} to ${r.to} (IST)`, close: ritualOpsUrl, back: ritualOpsUrl, backLabel: 'Ritual operations',
    actions: `<a class="button btn-secondary" href="${ritualOpsUrl}/report.csv?from=${e(r.from)}&amp;to=${e(r.to)}" data-report-csv download>Download CSV</a>`,
    body: `<form method="get" action="${ritualOpsReportUrl}" class="inline-form">${input('from', 'From', `type="date" value="${e(r.from)}"`)}${input('to', 'To', `type="date" value="${e(r.to)}"`)}<button type="submit" class="btn-secondary">Show</button></form>` +
      `<p data-report-totals="${t.promised}:${t.fulfilled}:${t.cancelled}:${t.overdue}:${t.missed}:${t.upcoming}:${t.endowmentDues}:${t.endowmentMissed}">${t.promised} rituals promised: ${t.fulfilled} performed (${pct(t.rate)} of those due), ${t.cancelled} cancelled, ${t.overdue} overdue, ${t.missed} missed, ${t.upcoming} still ahead. Endowment obligation days: ${t.endowmentDues}, ${t.endowmentFulfilled} performed, ${t.endowmentMissed} missed or not scheduled${t.unlinkedEndowments ? `; ${t.unlinkedEndowments} funded endowment(s) not linked to a seva (${t.unlinkedDues} due days)` : ''}.</p>` +
      rules(r) + section('Sevas', sevas) + section('Endowment sevas', endow || '<p class="muted">No endowment is linked to a seva.</p>') + unlinked });
}
export async function ritualOpsPage(svc: RitualOps, session: string, [b, c]: (string | undefined)[], query: URLSearchParams, people: RitualPeople = noPeople): Promise<{ main: Panel; drawer?: Panel } | null> {
  // `names` is set only after the last await, right before rendering, so concurrent requests never see each other's roster.
  if (b === 'report' && !c) { const r = await svc.report(session, { from: query.get('from'), to: query.get('to') }); names = people; return { main: reportPanel(r) }; }
  const overview = await svc.overview(session);
  if (b === 'windows' && c) { names = people; const x = windowDrawer(overview, c); return x ? { main: page(overview), drawer: x } : null; }
  if (b === 'statements' && c) { const st = await svc.statement(session, c); names = people; return { main: page(overview), drawer: statementDrawer(st) }; }
  names = people;
  const main = page(overview);
  if (!b) return { main };
  return null;
}
export function ministryRitualOpsPanel(v: Awaited<ReturnType<RitualOps['ministry']>>): Panel {
  return drawer({ id: 'page-title', title: 'Rituals promised and performed', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + districtName(v.scope.jurisdiction) : ''} · ${v.today} (IST)`, close: '/ministry',
    body: '<p class="note">Counts per temple for the last 30 days (read only). Priests, donors and notes are never shown.</p>' +
      table({ caption: 'Temples', head: ['Temple', 'Promised', 'Performed', 'Cancelled', 'Overdue', 'Missed', 'Endowment days', 'Endowment days missed', 'Unlinked endowments', 'Rules'], numeric: [1, 2, 3, 4, 5, 6, 7, 8], attrs: 'data-ministry-ritual-ops',
        rows: v.rows.map(r => [`<span data-ministry-temple="${e(r.temple.id)}:${r.totals.promised}:${r.totals.fulfilled}:${r.totals.missed}">${e(r.temple.name)}</span>`, String(r.totals.promised), String(r.totals.fulfilled), String(r.totals.cancelled), String(r.totals.overdue),
          String(r.totals.missed), String(r.totals.endowmentDues), String(r.totals.endowmentMissed), String(r.totals.unlinkedEndowments), r.rulesMissing.length ? chip('proposed values', 'warn') : chip('decided', 'ok')]), empty: 'No temple in your scope.' }) +
      v.rows.filter(r => r.sevas.length).map(r => table({ caption: r.temple.name + ' by seva', head: ['Seva', 'Promised', 'Performed', 'Cancelled', 'Overdue', 'Missed'], numeric: [1, 2, 3, 4, 5],
        rows: r.sevas.map(s => [e(s.itemName), String(s.promised), String(s.fulfilled), String(s.cancelled), String(s.overdue), String(s.missed)]), empty: '' })).join('') });
}
