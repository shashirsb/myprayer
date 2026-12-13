// Asset lifecycle screens (M08-01, M08-02, M08-04; pre-GCP batch 7): /temple/assets/lifecycle with right drawers for an asset's lifecycle
// actions (valuation, disposal, transfer, preventive schedule, QR tag, legal hold), valuation, disposal and transfer decisions, spare part
// movements, a printable QR label, and the tag scan. src/assets-lifecycle.ts authorizes every read and action; these pages decide what to show.
import { AccessError } from './access.ts';
import type { AssetLifecycle } from './assets-lifecycle.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { form, hidden, input, ist, key, select } from './hospitality-view.ts';
import { qrSvg } from './qr-image.ts';
import { chip, section, table } from './layout.ts';

const e = escapeHtml;
type Overview = Awaited<ReturnType<AssetLifecycle['overview']>>;
export const lifecycleUrl = '/temple/assets/lifecycle';
export const lifecycleAssetUrl = (id: string) => lifecycleUrl + '/assets/' + encodeURIComponent(id);
export const lifecycleValuationUrl = (id: string) => lifecycleUrl + '/valuations/' + encodeURIComponent(id);
export const lifecycleDisposalUrl = (id: string) => lifecycleUrl + '/disposals/' + encodeURIComponent(id);
export const lifecycleTransferUrl = (id: string) => lifecycleUrl + '/transfers/' + encodeURIComponent(id);
export const lifecycleSpareUrl = (id: string) => lifecycleUrl + '/spares/' + encodeURIComponent(id);
export const lifecycleTagUrl = (id: string) => lifecycleUrl + '/tags/' + encodeURIComponent(id);
export const lifecycleScanUrl = lifecycleUrl + '/scan';
export const tagPublicUrl = (code: string) => '/asset-tag/' + encodeURIComponent(code);
const rupees = (minor: number | null | undefined) => minor === null || minor === undefined ? '—' : '₹' + (minor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const statusChip = (s: string) => s === 'in_service' ? chip('In service', 'ok') : s === 'under_maintenance' ? chip('Under maintenance', 'warn') : s === 'disposed' ? chip('Disposed', 'neutral') : chip('Transferred out', 'neutral');
const decisionChip = (s: string) => s === 'approved' || s === 'received' ? chip(s[0].toUpperCase() + s.slice(1), 'ok') : s === 'rejected' || s === 'lapsed' ? chip(s[0].toUpperCase() + s.slice(1), 'danger') : chip(s.replace('_', ' '), 'warn');
const textarea = (name: string, label: string, attrs = '') => `<label>${e(label)} <textarea name="${e(name)}" ${attrs}></textarea></label>`;
const sourcesNote = (v: Overview) => `<details class="note" data-lifecycle-rules="${v.productionReady ? 'ready' : 'pending'}"><summary>Rules MA-9 to MA-14: ${v.productionReady ? 'decided by the department' : 'proposed values awaiting the department (' + e(v.missing.join(', ')) + ')'}</summary><ul>${
  Object.entries(v.sources).map(([id, s]) => `<li data-rule-source="${e(id)}:${e(s.state)}"><strong>${e(id)}</strong> ${e(s.state === 'demo-default' ? 'demo default (development only)' : s.state === 'approved-synthetic-fixture' ? 'approved synthetic fixture (never production)' : 'approved by order ' + (s.orderReference ?? ''))}</li>`).join('')}</ul></details>`;

function mainPage(v: Overview, templeName: string) {
  const assets = table({ caption: 'Asset lifecycle', head: ['Asset', 'Status', 'Book value', 'Tag', 'Hold'], numeric: [2], attrs: 'data-lifecycle-assets',
    rows: v.assets.map(a => [`<a data-opens-drawer href="${e(lifecycleAssetUrl(a.id))}" data-lifecycle-asset="${e(a.number)}">${e(a.number)}</a><br><small>${e(a.name)} · ${e(a.location)}${a.inTransitTo ? ' → ' + e(a.inTransitTo) : ''}</small>`,
      `<span data-lifecycle-status="${e(a.number)}:${a.status}">${statusChip(a.status)}</span>`, `<span data-book-value="${e(a.number)}:${a.bookValueMinor ?? 'none'}">${a.valuation ? rupees(a.bookValueMinor) : chip('Not valued', 'warn')}</span>`,
      a.tag ? `<code data-asset-tag="${e(a.number)}">${e(a.tag)}</code>` : '—', a.evidenceHold ? chip('Legal hold', 'warn') : '—']), empty: 'No assets registered yet.' });
  const pending = table({ caption: 'Valuations', head: ['Valuation', 'Asset', 'Amount', 'Status'], numeric: [2], attrs: 'data-valuations',
    rows: v.valuations.slice(0, 50).map(x => [`<a data-opens-drawer href="${e(lifecycleValuationUrl(x.id))}" data-valuation="${e(x.number)}">${e(x.number)}</a><br><small>${e(x.by)} · ${e(x.valuedOn)}</small>`, e(x.assetNumber), rupees(x.amountMinor),
      `<span data-valuation-status="${e(x.number)}:${x.status}">${decisionChip(x.status)}</span>`]), empty: 'No valuations recorded.' });
  const disposals = table({ caption: 'Disposals', head: ['Disposal', 'Asset', 'Method', 'Book value', 'Status'], numeric: [3], attrs: 'data-disposals',
    rows: v.disposals.map(d => [`<a data-opens-drawer href="${e(lifecycleDisposalUrl(d.id))}" data-disposal="${e(d.number)}">${e(d.number)}</a>`, e(d.assetNumber), e(d.method), rupees(d.bookValueMinor),
      `<span data-disposal-status="${e(d.number)}:${d.status}">${decisionChip(d.status)}</span>`]), empty: 'No disposals.' });
  const transfers = table({ caption: 'Transfers', head: ['Transfer', 'Asset', 'To', 'Status'], attrs: 'data-transfers',
    rows: v.transfers.map(t => [`<a data-opens-drawer href="${e(lifecycleTransferUrl(t.id))}" data-transfer="${e(t.number)}">${e(t.number)}</a>`, e(t.assetNumber), `${e(t.toLocation)}${t.toInstitution ? '<br><small>temple ' + e(t.toInstitution) + '</small>' : ''}`,
      `<span data-transfer-status="${e(t.number)}:${t.status}">${decisionChip(t.status)}</span>`]), empty: 'No transfers.' });
  const incoming = v.incoming.length ? section('Incoming transfers to accept', table({ caption: 'Incoming', head: ['Transfer', 'Asset', 'From temple', 'Book value', 'Accept by'], numeric: [3], attrs: 'data-incoming-transfers',
    rows: v.incoming.map(t => [`<a data-opens-drawer href="${e(lifecycleTransferUrl(t.id))}" data-incoming="${e(t.number)}">${e(t.number)}</a>`, `${e(t.assetNumber)}<br><small>${e(t.assetName)}</small>`, e(t.fromInstitution), rupees(t.bookValueMinor), e(t.expiresOn ?? '—')]), empty: '' })) : '';
  const schedules = table({ caption: 'Preventive schedules', head: ['Schedule', 'Asset', 'Task', 'Every', 'Next due', 'Last order'], attrs: 'data-schedules',
    rows: v.schedules.map(s => [e(s.number), e(s.assetNumber), e(s.task), `${s.intervalDays} days`, `<span data-schedule-due="${e(s.number)}:${s.nextDueOn}:${s.active ? (s.overdue ? 'overdue' : s.due ? 'due' : 'later') : 'inactive'}">${e(s.nextDueOn)} ${!s.active ? chip('Inactive', 'neutral') : s.overdue ? chip('Overdue', 'danger') : s.due ? chip('Due', 'warn') : ''}</span>`,
      s.lastGenerated ? `<a data-opens-drawer href="/temple/assets/work-orders/${e(s.lastGenerated.workOrderId)}">${e(s.lastGenerated.workOrderNumber)}</a>` : '—']), empty: 'No preventive schedules.' });
  const generate = v.can.supervise ? form('/v1/assets/schedules/generate', 'schedules-generate', '<p class="consequence">Opens one work order per due date for schedules due within the lead time. Schedules whose asset already has an open order wait.</p>', 'Generate due work orders') : '';
  const spares = table({ caption: 'Spare parts', head: ['Code', 'Name', 'On hand', 'Reorder at'], numeric: [2, 3], attrs: 'data-spares',
    rows: v.spares.map(s => [`<a data-opens-drawer href="${e(lifecycleSpareUrl(s.id))}" data-spare="${e(s.code)}">${e(s.code)}</a>`, e(s.name), `<span data-spare-onhand="${e(s.code)}:${s.onHand}">${s.onHand} ${e(s.unit)}</span>${s.reorder ? ' ' + chip('Reorder', 'danger') : ''}`, String(s.reorderLevel)]), empty: 'No spare parts registered.' });
  const newSpare = v.can.custody ? form('/v1/assets/spares', 'spare-register', input('code', 'Code (capitals, digits, hyphen)', 'required pattern="[A-Z0-9][A-Z0-9-]{1,23}"') + input('name', 'Name', 'required minlength="3" maxlength="80"') +
    input('unit', 'Unit', 'required maxlength="20" value="nos"') + input('reorderLevel', 'Reorder level', 'inputmode="numeric" value="0"'), 'Register spare part', true) : '';
  const runs = table({ caption: 'Depreciation runs', head: ['Financial year', 'Assets', 'Charge', 'Recorded'], numeric: [1, 2], attrs: 'data-depreciation-runs',
    rows: v.runs.map(r => [`<span data-run="${e(r.financialYear)}:${r.totalChargeMinor}">${e(r.financialYear)}</span>`, String(r.lines.length), rupees(r.totalChargeMinor), `${e(r.by)} · ${e(ist(r.at))}`]), empty: 'No depreciation run yet.' });
  const runForm = v.can.books ? form('/v1/assets/depreciation', 'depreciation-run', input('financialYear', 'Completed financial year (e.g. 2025-26)', 'required pattern="\\d{4}-\\d{2}"'), 'Record depreciation run', true) : '';
  const retention = `<p data-retention="${v.retention.purgeable}|${v.retention.purged}|${v.retention.held}">${v.retention.purgeable} evidence photo(s) are past retention · ${v.retention.purged} purged · ${v.retention.held} asset(s) under legal hold · unused uploads kept ${v.settings.unlinkedEvidenceDays} days, evidence of disposed assets ${v.settings.evidenceRetentionYears} years.</p>` +
    (v.can.custody ? form('/v1/assets/evidence/sweep', 'evidence-sweep', '<p class="consequence">Deletes the stored copies that are past retention; the records keep their digests. Held assets are skipped.</p>', 'Run retention sweep', true) : '');
  const scan = form('/v1/assets/tags/scan', 'tag-scan', input('code', 'Tag code (MPT-XXXX-XXXX-XXXX)', 'required spellcheck="false" maxlength="20"'), 'Open tagged asset', true);
  return drawer({ id: 'page-title', title: 'Asset lifecycle', subtitle: `${templeName} · ${v.today} (IST) · financial year ${v.financialYear.label}`, close: '/temple/assets', back: '/temple/assets', backLabel: 'Assets and maintenance',
    body: `<p class="note">Values, depreciation, disposals and transfers; planned maintenance and spare parts; QR tags and how long evidence is kept. Every decision is made by a different authorised person from the one who proposed it, and every step and refusal is recorded.</p>` +
      sourcesNote(v) + section('Scan a tag', scan) + section('Assets', assets) + incoming + section('Valuations', pending) + section('Depreciation', runs + runForm) + section('Disposals', disposals) +
      section('Transfers', transfers) + section('Preventive maintenance', schedules + generate) + section('Spare parts', spares + newSpare) + section('Evidence retention', retention) });
}

function assetDrawer(v: Overview, id: string) {
  const a = v.assets.find(x => x.id === id);
  if (!a) return null;
  const live = a.status === 'in_service' || a.status === 'under_maintenance';
  const parts: string[] = [`<dl data-lifecycle-detail="${e(a.number)}:${a.status}"><dt>Status</dt><dd>${statusChip(a.status)}</dd><dt>Location</dt><dd>${e(a.location)}${a.inTransitTo ? ' (moving to ' + e(a.inTransitTo) + ')' : ''}</dd>` +
    `<dt>Book value today</dt><dd>${a.valuation ? rupees(a.bookValueMinor) + `<br><small>${e(a.valuation.method)} from ${rupees(a.valuation.amountMinor)} on ${e(a.valuation.valuedOn)} · ${a.valuation.usefulLifeYears} years · ${a.valuation.residualPercent}% residual</small>` : 'Not valued'}</dd>` +
    `<dt>QR tag</dt><dd>${a.tag ? `<code>${e(a.tag)}</code>` : 'None'}</dd></dl>`];
  if (live && v.can.value) parts.push(section('Record a valuation', form('/v1/assets/valuations', 'valuation-record', hidden('asset', a.id) + hidden('requestKey', key('val')) + input('amount', 'Value (₹)', 'required inputmode="decimal"') +
    input('valuedOn', 'Valued on', `type="date" required max="${e(v.today)}"`) + input('basis', 'Basis (method, report)', 'required minlength="5" maxlength="200"') + input('reference', 'Report reference (optional)', 'maxlength="64"') +
    `<p class="consequence">${v.settings.valuationNeedsApproval ? 'A finance approver other than you decides before it applies.' : 'Applies at once.'} You cannot value an asset you hold.</p>`, 'Record valuation')));
  if (live && v.can.custody) {
    parts.push(section('Propose disposal', form('/v1/assets/disposals', 'disposal-propose', hidden('asset', a.id) + hidden('requestKey', key('dsp')) +
      select('method', 'Method', v.settings.disposalMethods.map(m => [m, m] as [string, string])) + textarea('reason', 'Reason', 'required minlength="10" maxlength="300"') + input('proceeds', 'Proceeds (₹, sales only)', 'inputmode="decimal"') +
      input('proceedsReference', 'Proceeds receipt reference (sales)', 'maxlength="64"') + '<p class="consequence">A finance approver whose instrument covers the book value decides. An asset with an open work order cannot be disposed.</p>', 'Propose disposal', true)));
    parts.push(section('Move or transfer', form('/v1/assets/transfers', 'transfer-propose', hidden('asset', a.id) + hidden('requestKey', key('trf')) +
      (v.destinations.length ? select('type', 'Kind', [['location', 'Move within this temple'], ['temple', 'Transfer to another temple']]) +
        select('toTemple', 'Receiving temple', [['','Choose a temple'], ...v.destinations.map((t): [string,string] => [t.id, t.label])])
        : hidden('type', 'location') + '<p>' + (v.settings.interTempleTransfers
          ? 'No other registered temple is available. You can move this asset within this temple.'
          : 'Temple policy allows moves within this temple only.') + '</p>') +
      input('toLocation', 'New location', 'required minlength="3" maxlength="120"') + input('reason', 'Reason', 'required minlength="5" maxlength="200"') +
      '<p class="consequence">A move is received by another custodian. A transfer is approved by a finance approver here and accepted by a custodian of the receiving temple.</p>', 'Start move or transfer', true)));
    parts.push(section('QR tag', form('/v1/assets/tags', 'tag-issue', hidden('asset', a.id) + (a.tag ? hidden('reissue', 'true') + input('reason', 'Reason for reissue', 'required minlength="5" maxlength="200"') : ''),
      a.tag ? 'Reissue tag (retires the current one)' : 'Issue QR tag', true)));
  }
  if (live && v.can.supervise) parts.push(section('Preventive schedule', form('/v1/assets/schedules', 'schedule-create', hidden('asset', a.id) + hidden('requestKey', key('pms')) + input('task', 'Task', 'required minlength="5" maxlength="160"') +
    input('intervalDays', `Every (days, at least ${v.settings.minIntervalDays})`, 'required inputmode="numeric"') + input('firstDueOn', 'First due on', `type="date" required min="${e(v.today)}"`), 'Add schedule', true)));
  if (v.can.hold) parts.push(section('Legal hold on evidence', form('/v1/assets/evidence/hold', 'evidence-hold', hidden('asset', a.id) + hidden('hold', a.evidenceHold ? 'false' : 'true') + input('reason', 'Reason', 'required minlength="5" maxlength="200"'),
    a.evidenceHold ? 'Release hold' : 'Place legal hold', true)));
  const mine = <T extends { assetId: string }>(list: T[]) => list.filter(x => x.assetId === a.id);
  parts.push(section('Lifecycle records', table({ caption: 'Records', head: ['Record', 'Status'], attrs: 'data-lifecycle-records',
    rows: [...mine(v.valuations).map(x => [`<a data-opens-drawer href="${e(lifecycleValuationUrl(x.id))}">${e(x.number)}</a> valuation ${rupees(x.amountMinor)}`, decisionChip(x.status)]),
      ...mine(v.disposals).map(x => [`<a data-opens-drawer href="${e(lifecycleDisposalUrl(x.id))}">${e(x.number)}</a> disposal (${e(x.method)})`, decisionChip(x.status)]),
      ...mine(v.transfers).map(x => [`<a data-opens-drawer href="${e(lifecycleTransferUrl(x.id))}">${e(x.number)}</a> ${x.type === 'temple' ? 'transfer' : 'move'} to ${e(x.toLocation)}`, decisionChip(x.status)]),
      ...v.tags.filter(t => t.assetId === a.id).map(t => [`<a data-opens-drawer href="${e(lifecycleTagUrl(t.id))}">${e(t.code)}</a> tag`, t.status === 'active' ? chip('Active', 'ok') : chip('Retired', 'neutral')])], empty: 'No lifecycle records.' })));
  return drawer({ id: 'lifecycle-asset-title', title: a.number, subtitle: a.name, close: lifecycleUrl, body: parts.join('') });
}
function decisionDrawer(kind: 'valuation' | 'disposal' | 'transfer', v: Overview, id: string) {
  const record = kind === 'valuation' ? v.valuations.find(x => x.id === id) : kind === 'disposal' ? v.disposals.find(x => x.id === id) : v.transfers.find(x => x.id === id) ?? v.incoming.find(x => x.id === id);
  if (!record) return null;
  const r = record as Record<string, any>;
  const facts = Object.entries({ Number: r.number, Asset: r.assetNumber, Amount: r.amountMinor !== undefined ? rupees(r.amountMinor) : undefined, 'Book value': r.bookValueMinor !== undefined ? rupees(r.bookValueMinor) : undefined,
    Method: r.method, Basis: r.basis, Reason: r.reason, From: r.fromLocation ?? r.fromInstitution, To: r.toLocation ? r.toLocation + (r.toInstitution ? ' (temple ' + r.toInstitution + ')' : '') : undefined, Status: r.status,
    'Proposed by': r.by ?? r.proposedBy, Decision: r.decision ? `${r.decision.outcome} by ${r.decision.by} · ${r.decision.note}` : undefined, Received: r.received ? `${r.received.by}${r.received.newAssetNumber ? ' as ' + r.received.newAssetNumber : ''}` : undefined })
    .filter(([, x]) => x !== undefined && x !== null).map(([k, x]) => `<dt>${e(k)}</dt><dd>${e(String(x))}</dd>`).join('');
  const field = kind === 'valuation' ? 'valuation' : kind === 'disposal' ? 'disposal' : 'transfer';
  const open = (kind === 'valuation' && r.status === 'pending') || (kind === 'disposal' && r.status === 'proposed') || (kind === 'transfer' && r.status === 'proposed');
  const decide = open && v.can.approve ? form(`/v1/assets/${kind === 'valuation' ? 'valuations' : kind === 'disposal' ? 'disposals' : 'transfers'}/decide`, kind + '-decide', hidden(field, r.id) +
    select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('note', 'Note', 'required minlength="5" maxlength="250"') + '<p class="consequence">You cannot decide what you proposed; your authority instrument must cover the amount.</p>', 'Record decision') : '';
  const receive = kind === 'transfer' && (r.status === 'in_transit' || (r.status === 'approved' && v.incoming.some(x => x.id === r.id))) && v.can.custody
    ? form('/v1/assets/transfers/receive', 'transfer-receive', hidden('transfer', r.id) + `<p class="consequence">${r.status === 'in_transit' ? 'Record that it arrived. The person who dispatched it cannot receive it.' : 'Register it in this temple under a new number with the book value.'}</p>`, 'Receive') : '';
  return drawer({ id: kind + '-title', title: r.number, subtitle: kind[0].toUpperCase() + kind.slice(1), close: lifecycleUrl, body: `<dl data-${kind}-detail="${e(r.number)}:${e(r.status)}">${facts}</dl>` + decide + receive });
}
function spareDrawer(v: Overview, id: string) {
  const s = v.spares.find(x => x.id === id);
  if (!s) return null;
  const moves = table({ caption: 'Movements', head: ['Movement', 'Kind', 'Quantity', 'Work order'], numeric: [2], attrs: 'data-spare-moves',
    rows: v.spareMoves.filter(m => m.spareId === s.id).map(m => [`${e(m.number)}<br><small>${e(m.by)} · ${e(ist(m.at))}</small>`, e(m.type), String(m.quantity), e(m.workOrderNumber ?? '—')]), empty: 'No movements.' });
  const orders = new Map<string, string>();
  for (const asset of v.assets) {
    if (asset.openWorkOrderId) orders.set(asset.openWorkOrderId, asset.number + ' · ' + asset.name);
  }
  for (const movement of v.spareMoves) {
    if (movement.spareId === s.id && movement.workOrderId && movement.workOrderNumber) {
      orders.set(movement.workOrderId, movement.workOrderNumber);
    }
  }
  const orderField = input('workOrder', 'Work order (issue and return)', 'list="spare-work-orders" maxlength="40" spellcheck="false"') +
    '<datalist id="spare-work-orders">' + [...orders].map(([id, label]) => `<option value="${e(id)}">${e(label)}</option>`).join('') + '</datalist>' +
    '<p>Choose an open order by asset, or enter the order ID. For receipts, leave this blank.</p>';
  const move = v.can.custody ? form('/v1/assets/spares/move', 'spare-move', hidden('spare', s.id) + hidden('requestKey', key('spm')) + select('type', 'Movement', [['receipt', 'Receipt into stock'], ['issue', 'Issue to a work order'], ['return', 'Return from a work order']]) +
    input('quantity', 'Quantity', 'required inputmode="numeric"') + orderField + input('supplierRef', 'Supplier reference (receipt, optional)', 'maxlength="64"') +
    '<p class="consequence">Spares go only to an assigned open work order, and never by the person it is assigned to.</p>', 'Record movement') : '';
  return drawer({ id: 'spare-title', title: s.code, subtitle: `${s.name} · ${s.onHand} ${s.unit} on hand`, close: lifecycleUrl, body: moves + move });
}
function tagDrawer(v: Overview, id: string) {
  const t = v.tags.find(x => x.id === id);
  if (!t) return null;
  const retire = t.status === 'active' && v.can.custody ? form('/v1/assets/tags/retire', 'tag-retire', hidden('tag', t.id) + input('reason', 'Reason', 'required minlength="5" maxlength="200"'), 'Retire tag', true) : '';
  return drawer({ id: 'tag-title', title: t.code, subtitle: `${t.assetNumber} · ${t.status}`, close: lifecycleUrl,
    body: `<div data-tag-qr="${e(t.code)}">${t.status === 'active' ? qrSvg(tagPublicUrl(t.code), 'QR tag ' + t.code, 4) : ''}</div><p>Issued by ${e(t.issuedBy)} · ${e(ist(t.issuedAt))}${t.retired ? `<br>Retired by ${e(t.retired.by)} · ${e(t.retired.reason)}` : ''}</p>` +
      `<p class="note">The QR holds only the tag code. Scanned without signing in it shows nothing about the asset; temple staff scan it from this page.</p>` + retire });
}
async function optional<T>(run: () => Promise<T>) {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 403 || error.status === 404)) return null; throw error; }
}
export async function assetLifecyclePage(life: AssetLifecycle, session: string, name: string, [c, d]: (string | undefined)[]): Promise<{ main: Panel; drawer?: Panel } | null> {
  const v = await life.overview(session, c === 'assets' && !!d);
  const main = mainPage(v, name);
  if (!c) return { main };
  const found = c === 'assets' && d ? assetDrawer(v, d) : c === 'valuations' && d ? decisionDrawer('valuation', v, d) : c === 'disposals' && d ? decisionDrawer('disposal', v, d)
    : c === 'transfers' && d ? decisionDrawer('transfer', v, d) : c === 'spares' && d ? spareDrawer(v, d) : c === 'tags' && d ? tagDrawer(v, d) : null;
  return found ? { main, drawer: found } : null;
}
// Public page for a scanned tag: shows nothing about the asset or the temple (no lookup is made), only how staff open it.
export const publicTagPage = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>MyPrayer asset tag</title><link rel="stylesheet" href="/public/grievance.css"></head>` +
  `<body><main class="public"><h1>MyPrayer temple asset tag</h1><p data-public-tag>This tag identifies temple property. Temple staff: sign in and open Assets › Asset lifecycle › Scan a tag.</p></main></body></html>`;
export { optional };
