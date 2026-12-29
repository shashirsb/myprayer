// Ritual materials page (Phase 8 Red Team): /temple/ritual-materials/<occurrence> is where the ritual lead plans the materials of one ritual, the storekeeper
// reserves and issues them from the Stores ledger, the assigned priest acknowledges what arrived, records what was used, returned or wasted, the storekeeper
// verifies returns, and the request closes only when every issued quantity is explained. Same lots and the same ledger as every other issue: no second inventory.
// The services authorise every read and write; this page decides only what to show. Colours: black, white, red and yellow only (the shared stylesheet).
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { form, hidden, input, key, select } from './hospitality-view.ts';
import { chip, section, table } from './layout.ts';
import { nameOf, noPeople } from './rituals-ux.ts';
import type { RitualPeople } from './rituals-ux.ts';

const e = escapeHtml;
export const ritualMaterialsUrl = (occurrenceId: string) => '/temple/ritual-materials/' + encodeURIComponent(occurrenceId);
type View = Awaited<ReturnType<HospitalityServices['ritualMaterials']['view']>>;
const statusLabel: Record<string, string> = { requested: 'Asked of Stores', reserved: 'Reserved', partly_issued: 'Partly issued', issued: 'Issued to the priest', closed: 'Closed', cancelled: 'Cancelled' };
const qty = (n: number, unit: string) => n.toLocaleString('en-IN') + ' ' + unit;
const textarea = (name: string, l: string, attrs = '') => `<label>${e(l)} <textarea name="${e(name)}" ${attrs}></textarea></label>`;

export function ritualMaterialsPanel(v: View, names: RitualPeople = noPeople): Panel {
  const o = v.occurrence, r = v.request, id = r?.id ?? '', c = v.can;
  const who = (p: string | null | undefined) => p ? nameOf(names, p) : 'nobody yet';
  const back = '/temple/ritual-day/' + encodeURIComponent(o.id);
  const stateLine = !v.storesActive ? '<p class="note" data-materials-legacy>Stores is not active at this temple, so ritual material is issued the older way from Ritual operations.</p>'
    : !r ? '<p class="ritual-sentence" data-materials-state="none">No materials have been planned for this ritual yet.</p>'
    : `<p class="ritual-sentence" data-materials-state="${e(r.status)}">${chip(statusLabel[r.status] ?? r.status, r.status === 'closed' ? 'ok' : 'warn')} Request ${e(r.number)} · priest ${e(who(o.priestId))}</p>`;
  const plan = v.storesActive && !r && c.plan && o.status === 'scheduled'
    ? (v.standard.length ? `<p data-standard-materials>Standard for this seva: ${v.standard.map(m => e(m.name) + ' ' + qty(m.perPerformance, m.unit)).join(', ')}.</p>` : '<p class="note" data-no-standard>This seva has no standard materials. Set them in Ritual operations first.</p>') +
      (v.standard.length ? form('/v1/rituals/materials/plan', 'ritual-material-plan', hidden('requestKey', key('mp')) + hidden('occurrence', o.id) + input('note', 'Note (optional)', 'maxlength="250"') +
        '<p class="consequence">Asks Stores for these materials. Nothing leaves Stores until the storekeeper issues it to the priest.</p>', 'Ask Stores for these materials') : '') : '';
  const reserve = r && r.status === 'requested' && c.reserve ? form('/v1/rituals/materials/reserve', 'ritual-material-reserve', hidden('materialRequest', id) + '<p class="consequence">Checks the stock and sets it aside for this ritual.</p>', 'Check stock and reserve') : '';
  const lotLabel = (x: View['lots'][number]) => `${x.supplierLot} · ${x.available.toLocaleString('en-IN')} available${x.expiresOn ? ' · expires ' + x.expiresOn : ''}`;
  const lineRows = (r?.lines ?? []).map(l => {
    const lots = v.lots.filter(x => x.ingredientId === l.ingredientId);
    const left = l.required - l.issuedQty;
    const issue = ['reserved', 'partly_issued'].includes(r!.status) && c.issue && left > 0 ? (lots.length ? form('/v1/rituals/materials/issue', 'ritual-material-issue', hidden('materialRequest', id) + hidden('requestKey', key('mi')) + hidden('line', String(l.n)) +
        select('storesLot', 'Lot', lots.map(x => [x.id, lotLabel(x)] as [string, string])) + input('quantity', `Quantity (${l.unit})`, `required inputmode="numeric" pattern="\\d{1,9}" value="${left}"`) +
        `<p class="consequence">Hands it to ${e(who(o.priestId))}, who must confirm what arrived.</p>`, 'Issue to the priest') : '<p class="note" data-no-lot>No lot has enough stock to issue.</p>') : '';
    return [String(l.n), e(l.ingredientName), `${l.required.toLocaleString('en-IN')} ${e(l.unit)}`, `${l.issuedQty.toLocaleString('en-IN')}`, issue];
  });
  const lines = r ? section('Materials', table({ caption: 'Materials', head: ['#', 'Material', 'Required', 'Issued', ''], numeric: [2, 3], attrs: 'data-material-lines', rows: lineRows, empty: 'No lines.' })) : '';
  const ackForm = (i: View['issues'][number]) => c.priest && !i.ack && i.issuedBy !== v.personId ? form('/v1/rituals/materials/acknowledge', 'ritual-material-ack', hidden('issue', i.id) +
    input('receivedQty', `Quantity you received (${i.unit})`, `required inputmode="numeric" pattern="\\d{1,9}" value="${i.quantity}"`) + input('note', 'Note (required if different)', 'maxlength="200"'), 'Confirm what arrived') : '';
  const issueRows = v.issues.map(i => [e(i.number), e(i.ingredientName), `${i.quantity.toLocaleString('en-IN')} ${e(i.unit)}`, e(i.supplierLot), e(who(i.issuedBy)),
    i.ack ? `<span data-ack="${e(i.number)}:${i.ack.matches ? 'match' : 'differs'}">${chip(i.ack.matches ? 'Received' : 'Received ' + i.ack.receivedQty + ' (differs)', i.ack.matches ? 'ok' : 'warn')} ${e(who(i.ack.by))}</span>` : ackForm(i) || chip('Waiting for the priest', 'warn')]);
  const issues = v.issues.length ? section('Issued to the priest', table({ caption: 'Issues', head: ['Issue', 'Material', 'Quantity', 'Lot', 'By', 'Priest'], numeric: [2], attrs: 'data-material-issues', rows: issueRows, empty: 'Nothing issued yet.' })) : '';
  const open = r && ['partly_issued', 'issued'].includes(r.status) && c.priest;
  const account = open ? v.lines.filter(l => l.withPriest > 0 && (r!.lines.find(x => x.n === l.n)?.issueIds ?? []).every(iid => v.issues.find(i => i.id === iid)?.ack)).map(l => {
    const lotsOf = v.issues.filter(i => (r!.lines.find(x => x.n === l.n)?.issueIds ?? []).includes(i.id)).map(i => i.storesLotId);
    const lotOpts = [...new Set(lotsOf)].map(x => [x, v.issues.find(i => i.storesLotId === x)!.supplierLot] as [string, string]);
    const base = hidden('materialRequest', id) + hidden('line', String(l.n));
    return `<h4>${e(l.ingredient)}: ${l.withPriest.toLocaleString('en-IN')} ${e(l.unit)} still with the priest</h4>` +
      form('/v1/rituals/materials/consume', 'ritual-material-consume', base + hidden('requestKey', key('mc')) + input('quantity', `Used (${l.unit})`, `required inputmode="numeric" pattern="\\d{1,9}"`), 'Record what was used') +
      form('/v1/rituals/materials/waste', 'ritual-material-waste', base + hidden('requestKey', key('mw')) + input('quantity', `Wasted (${l.unit})`, `required inputmode="numeric" pattern="\\d{1,9}"`) + textarea('reason', 'Reason', 'required minlength="5" maxlength="200"'), 'Record waste', true) +
      form('/v1/rituals/materials/return', 'ritual-material-return', base + hidden('requestKey', key('mr')) + select('storesLot', 'Lot', lotOpts) + input('quantity', `Return to Stores (${l.unit})`, `required inputmode="numeric" pattern="\\d{1,9}"`), 'Return unused material', true);
  }).join('') : '';
  const returnRows = (r?.returns ?? []).map(x => [e(x.number), `${x.quantity.toLocaleString('en-IN')}`, e(who(x.by)), x.status === 'awaiting_quality' ? (c.verify && x.by !== v.personId ? form('/v1/rituals/materials/verify', 'ritual-material-verify', hidden('materialRequest', id) + hidden('return', x.id) +
    select('outcome', 'Outcome', [['restock', 'Good: back to the main store'], ['discard', 'Not usable: discard']]) + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Record the check') : chip('Waiting for the storekeeper', 'warn'))
    : `<span data-return="${e(x.number)}:${e(x.status)}">${chip(x.status === 'restocked' ? 'Back in the main store' : 'Discarded', x.status === 'restocked' ? 'ok' : 'neutral')}</span>`]);
  const returns = r && r.returns.length ? section('Returns', table({ caption: 'Returns', head: ['Return', 'Quantity', 'By', 'Quality check'], numeric: [1], attrs: 'data-material-returns', rows: returnRows, empty: 'None.' })) : '';
  const recon = r && v.lines.length ? section('Reconciliation', table({ caption: 'Issued = used + returned + wasted', head: ['Material', 'Required', 'Issued', 'Used', 'Returned', 'Wasted', 'With the priest'], numeric: [1, 2, 3, 4, 5, 6], attrs: 'data-material-reconcile',
    rows: v.lines.map(l => [e(l.ingredient), String(l.required), String(l.issued), String(l.consumed), String(l.returned), String(l.waste), String(l.withPriest)]), empty: '' }) +
    (r.status === 'closed' ? `<p data-materials-closed>${chip('Closed: every issued quantity is explained', 'ok')}</p>` : v.canClose && c.close ? form('/v1/rituals/materials/close', 'ritual-material-close', hidden('materialRequest', id) + '<p class="consequence">Releases anything still reserved. This cannot be reopened.</p>', 'Close the request')
      : '<p class="note" data-materials-open>It closes when every issued quantity is used, returned or wasted and every return is checked.</p>')) : '';
  const history = r ? section('History', `<ol data-material-history>${r.history.map(h => `<li>${e(h.action.replace(/_/g, ' '))} · ${e(who(h.by))} · ${e(new Date(h.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }))}</li>`).join('')}</ol>`) : '';
  const body = stateLine + (plan ? section('Plan the materials', plan) : '') + (reserve ? section('Stores', reserve) : '') + lines + issues + (account ? section('What happened to the material', account) : '') + returns + recon + history;
  return drawer({ id: 'materials-title', title: 'Materials · ' + o.number, subtitle: `${o.itemName} · ${o.day} ${o.start} IST`, close: back, back, backLabel: 'Ritual', body });
}

export async function ritualMaterialsPage(h: HospitalityServices, session: string, [id]: (string | undefined)[], names: RitualPeople = noPeople): Promise<{ main: Panel } | null> {
  if (!id) return null;
  const v = await h.ritualMaterials.view(session, id);
  return { main: ritualMaterialsPanel(v, names) };
}
