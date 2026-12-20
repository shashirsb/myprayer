// Asset lifecycle screens (M08-01, M08-02, M08-04; pre-GCP batch 7): /temple/assets/lifecycle with right drawers for an asset's lifecycle
// actions (valuation, disposal, transfer, preventive schedule, QR tag, legal hold), valuation, disposal and transfer decisions, spare part
// movements, a printable QR label, and the tag scan. src/assets-lifecycle.ts authorizes every read and action; these pages decide what to show.
import { aboveLimitNote } from './above-limit.ts';
import { AccessError } from './access.ts';
import type { AssetLifecycle } from './assets-lifecycle.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { form, hidden, input, ist, key, select } from './hospitality-view.ts';
import { qrSvg } from './qr-image.ts';
import { chip, section, table } from './layout.ts';
import { nameOf } from './assets-path.ts';
import type { AssetPeople } from './assets-path.ts';
import { disposalMethodLabels } from './assets-lifecycle-policy.ts';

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
// The four lifecycle pages of the menu (one view each instead of nine tabs on one page).
export const plannedUrl = lifecycleUrl + '/planned';
export const tagsUrl = lifecycleUrl + '/tags';
export const depreciationUrl = lifecycleUrl + '/depreciation';
export type LifecycleView = 'values' | 'planned' | 'tags' | 'depreciation';
// register: the viewer also opens the asset register (assets are opened from there); home: where "back" goes (null when the viewer cannot open
// Assets today, for example the accountant); bills: contractor bills for the accountant's page (mockup E2).
export type PageOptions = { register?: boolean; home?: string | null; bills?: { id: string; vendor: string; asset: string; order: string; payableMinor: number; status: string }[] };
export const tagPublicUrl = (code: string) => '/asset-tag/' + encodeURIComponent(code);
const rupees = (minor: number | null | undefined) => minor === null || minor === undefined ? '—' : '₹' + (minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const statusChip = (s: string) => s === 'in_service' ? chip('In service', 'ok') : s === 'under_maintenance' ? chip('Under maintenance', 'warn') : s === 'disposed' ? chip('Disposed', 'neutral') : chip('Transferred out', 'neutral');
const decisionChip = (s: string) => s === 'approved' || s === 'received' ? chip(s[0].toUpperCase() + s.slice(1), 'ok') : s === 'rejected' || s === 'lapsed' ? chip(s[0].toUpperCase() + s.slice(1), 'danger') : chip(s.replace('_', ' '), 'warn');
// An asset by name with its number underneath (numbers alone told people nothing, laptop audit 20 Dec).
const assetCell = (v: Overview, num: string) => { const a = v.assets.find(x => x.number === num); return a ? `${e(a.name)}<br><small>${e(num)}</small>` : e(num); };
const assetWord = (v: Overview, num: string) => v.assets.find(x => x.number === num)?.name ?? num;
const disposalLabel = (m: string) => disposalMethodLabels.find(([k]) => k === m)?.[1] ?? m;
// Short words for a removal (mockup A6, E1): "Write off", "Auction", "Sell as scrap", "Donate".
const disposalShort: Record<string, string> = { 'write-off': 'Write off', auction: 'Auction', scrap: 'Sell as scrap', donation: 'Donate' };
const disposalWord = (m: string) => disposalShort[m] ?? disposalLabel(m);
const lower = (name: string) => name.replace(/^./, c => c.toLowerCase());
const plainDay = (iso: string) => new Date(iso.length === 10 ? iso + 'T00:00:00+05:30' : iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
const templeOf = (v: Overview, id: string | null | undefined) => id ? (v as { templeNames?: Record<string, string> }).templeNames?.[id] ?? id : '';
// Where a value, removal or move stands, in words (mockup A6): who acts next instead of the record's status code.
function standing(v: Overview, people: AssetPeople | undefined, kind: 'valuation' | 'disposal' | 'transfer', status: string, t?: { toInstitution?: string | null; type?: string }) {
  if (status === 'approved' && kind === 'transfer' && t?.type === 'temple') return chip('On the way · ' + templeOf(v, t.toInstitution) + ' confirms', 'warn');
  if (status === 'approved' || status === 'received') return chip('✓ ' + (status === 'received' ? 'Arrived' : 'Approved'), 'neutral');
  if (status === 'rejected') return chip('Sent back', 'danger');
  if (status === 'lapsed') return chip('Lapsed', 'danger');
  if (status === 'in_transit') { const c = (people?.['asset-custodian'] ?? []).find(p => !p.you); return chip('On the way · ' + (c ? c.name.split(' ')[0] + ' confirms' : 'a custodian confirms'), 'warn'); }
  return chip('Waiting for the EO', 'warn');
}
const textarea = (name: string, label: string, attrs = '') => `<label>${e(label)} <textarea name="${e(name)}" ${attrs}></textarea></label>`;
const sourcesNote = (v: Overview) => `<details class="note" data-lifecycle-rules="${v.productionReady ? 'ready' : 'pending'}"><summary>Rules MA-9 to MA-14: ${v.productionReady ? 'decided by the department' : 'proposed values awaiting the department (' + e(v.missing.join(', ')) + ')'}</summary><ul>${
  Object.entries(v.sources).map(([id, s]) => `<li data-rule-source="${e(id)}:${e(s.state)}"><strong>${e(id)}</strong> ${e(s.state === 'demo-default' ? 'demo default (development only)' : s.state === 'approved-synthetic-fixture' ? 'approved synthetic fixture (never production)' : 'approved by order ' + (s.orderReference ?? ''))}</li>`).join('')}</ul></details>`;

// What waits for this viewer on the lifecycle page, in plain words, each with one button (src/assets-path.ts look).
export function lifecycleWaiting(v: Overview, people?: AssetPeople) {
  const me = v.personId;
  const rows: [string, string, string, string][] = [];
  if (v.can.approve) {
    for (const x of v.valuations.filter(x => x.status === 'pending' && x.by !== me && !v.above.includes(x.id))) rows.push([`Value of the ${lower(assetWord(v, x.assetNumber))}: ${rupees(x.amountMinor)}`, `Recorded by ${nameOf(people, x.by)} · ${x.basis}`, lifecycleValuationUrl(x.id), 'Decide']);
    for (const d of v.disposals.filter(d => d.status === 'proposed' && d.proposedBy !== me && !v.above.includes(d.id))) rows.push([`${disposalWord(d.method)} the ${lower(assetWord(v, d.assetNumber))} (book value ${rupees(d.bookValueMinor)})`, `Asked by ${nameOf(people, d.proposedBy)} · “${d.reason}”`, lifecycleDisposalUrl(d.id), 'Decide']);
    for (const t of v.transfers.filter(t => t.status === 'proposed' && t.type === 'temple' && t.proposedBy !== me && !v.above.includes(t.id))) rows.push([`Send the ${lower(assetWord(v, t.assetNumber))} to ${templeOf(v, t.toInstitution) || 'another temple'}`, `Asked by ${nameOf(people, t.proposedBy)} · ${t.reason}`, lifecycleTransferUrl(t.id), 'Decide']);
  }
  if (v.can.custody) {
    for (const t of v.incoming) rows.push([`${t.assetName} is coming from ${templeOf(v, t.fromInstitution) || 'another temple'}`, `Accept it by ${t.expiresOn ?? 'the deadline'}.`, lifecycleTransferUrl(t.id), 'Receive']);
    for (const t of v.transfers.filter(t => t.status === 'in_transit' && t.proposedBy !== me)) rows.push([`${assetWord(v, t.assetNumber)} arrived at ${t.toLocation}?`, `Moved by ${nameOf(people, t.proposedBy).split(' ')[0]} on ${plainDay(t.proposedAt).replace(/ \d{4}$/, '')}`, lifecycleTransferUrl(t.id), 'Receive']);
    for (const x of v.spares.filter(x => x.reorder)) rows.push([`${x.name} is running low`, `${x.onHand} ${x.unit} left (reorder at ${x.reorderLevel}).`, lifecycleSpareUrl(x.id), 'Open']);
  }
  if (v.can.supervise) for (const x of v.schedules.filter(x => x.active && (x.due || x.overdue))) rows.push([`${x.task} (${assetWord(v, x.assetNumber)})`, `Planned maintenance due ${plainDay(x.nextDueOn)}${x.overdue ? ', overdue' : ''}. Press “Make repairs that are due today” on Planned work.`, plannedUrl, 'Planned work']);
  return rows;
}
// The viewer's own values, removals and moves still open, with who acts next (mockup A1 card "Values and approvals").
export function lifecycleMine(v: Overview, people?: AssetPeople) {
  const me = v.personId;
  const rows: [string, string, string, string][] = [];
  for (const x of v.valuations.filter(x => x.status === 'pending' && x.by === me)) rows.push([`${assetWord(v, x.assetNumber)} value ${rupees(x.amountMinor)}`, 'You recorded it · EO decides', lifecycleValuationUrl(x.id), standing(v, people, 'valuation', x.status)]);
  for (const d of v.disposals.filter(d => d.status === 'proposed' && d.proposedBy === me)) rows.push([`${disposalWord(d.method)} the ${lower(assetWord(v, d.assetNumber))}`, 'You asked · EO decides', lifecycleDisposalUrl(d.id), standing(v, people, 'disposal', d.status)]);
  for (const t of v.transfers.filter(t => (t.status === 'proposed' || t.status === 'in_transit' || (t.status === 'approved' && t.type === 'temple')) && t.proposedBy === me))
    rows.push([`${assetWord(v, t.assetNumber)} moved to ${t.type === 'temple' ? templeOf(v, t.toInstitution) : t.toLocation}`, t.status === 'proposed' ? 'You asked · EO decides' : t.type === 'temple' ? 'The receiving temple must accept it' : 'A custodian must confirm it arrived', lifecycleTransferUrl(t.id), standing(v, people, 'transfer', t.status, t)]);
  return rows;
}
function mainPage(v: Overview, templeName: string, people?: AssetPeople, view: LifecycleView = 'values', opts: PageOptions = {}) {
  const assets = table({ caption: 'Asset lifecycle', head: ['Asset', 'Status', 'Book value', 'Tag', 'Hold'], numeric: [2], attrs: 'data-lifecycle-assets',
    rows: v.assets.map(a => [`<a data-opens-drawer href="${e(lifecycleAssetUrl(a.id))}" data-lifecycle-asset="${e(a.number)}">${e(a.number)}</a><br><small>${e(a.name)} · ${e(a.location)}${a.inTransitTo ? ' → ' + e(a.inTransitTo) : ''}</small>`,
      `<span data-lifecycle-status="${e(a.number)}:${a.status}">${statusChip(a.status)}</span>`, `<span data-book-value="${e(a.number)}:${a.bookValueMinor ?? 'none'}">${a.valuation ? rupees(a.bookValueMinor) : chip('Not valued', 'warn')}</span>`,
      a.tag ? `<code data-asset-tag="${e(a.number)}">${e(a.tag)}</code>` : '—', a.evidenceHold ? chip('Legal hold', 'warn') : '—']), empty: 'No assets registered yet.' });
  const newSpare = v.can.custody ? form('/v1/assets/spares', 'spare-register', input('code', 'Code (capitals, digits, hyphen)', 'required pattern="[A-Z0-9][A-Z0-9\\-]{1,23}"') + input('name', 'Name', 'required minlength="3" maxlength="80"') +
    input('unit', 'Unit', 'required maxlength="20" value="nos"') + input('reorderLevel', 'Reorder level', 'inputmode="numeric" value="0"'), 'Register spare part', true) : '';
  const runs = table({ caption: 'Depreciation runs', head: ['Financial year', 'Assets', 'Charge', 'Recorded'], numeric: [1, 2], attrs: 'data-depreciation-runs',
    rows: v.runs.map(r => [`<span data-run="${e(r.financialYear)}:${r.totalChargeMinor}">${e(r.financialYear)}</span>`, String(r.lines.length), rupees(r.totalChargeMinor), `${e(nameOf(people, r.by))} · ${e(ist(r.at))}`]), empty: 'No depreciation run yet.' });
  const startYear = Number(v.financialYear.label.slice(0, 4)) - 1, lastYear = `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
  const fy = (start: number) => `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
  const years = [0, 1, 2].map(n => fy(startYear - n)).filter(y => !v.runs.some(r => r.financialYear === y));
  const runForm = v.can.books ? (years.length ? form('/v1/assets/depreciation', 'depreciation-run', select('financialYear', 'Financial year', years.map(y => [y, y] as [string, string]), years[0]), `Run depreciation for ${years[0]}`)
    : '<p class="pa-none">Every finished year is already recorded.</p>') : '';
  // Old photos (mockup A7): one sentence and the button; the numbers and keeping periods in small print.
  const retention = `<p class="pa-lead">Photos older than the keeping period are cleared, except those you hold with a reason.</p><p class="am-small" data-retention="${v.retention.purgeable}|${v.retention.purged}|${v.retention.held}">${v.retention.purgeable} to clear now · ${v.retention.purged} cleared before · ${v.retention.held} asset(s) held · unused photos kept ${v.settings.unlinkedEvidenceDays} days, photos of removed assets ${v.settings.evidenceRetentionYears} years.</p>` +
    (v.can.custody ? form('/v1/assets/evidence/sweep', 'evidence-sweep', '', 'Clear old photos now', true) : '');
  const scan = form('/v1/assets/tags/scan', 'tag-scan', input('code', 'Tag code (MPT-XXXX-XXXX-XXXX)', 'required spellcheck="false" maxlength="20"'), 'Open tagged asset', true);
  const card = (title: string, body: string, attr = '') => `<div class="pa-card"${attr ? ' ' + attr : ''}><h2>${e(title)}</h2>${body}</div>`;
  const rules = `<details class="path-more"><summary>How this works and its rules</summary><div class="path-more-body"><p>Every decision is made by a different authorised person from the one who asked, and every step and refusal is recorded.</p>${view === 'planned' ? '<p>“Make repairs that are due today” opens one repair per due date for planned work due within the lead time. Planned work whose asset already has an open repair waits.</p>' : ''}${sourcesNote(v)}</div></details>`;
  // Back goes to Assets today only for people who can open it (the accountant could not, laptop check 20 Dec).
  const home = opts.home === undefined ? '/temple/assets' : opts.home;
  const back = home ? { close: home, back: home, backLabel: 'Assets today' } : { close: '/temple' };
  const sub = `${templeName} · financial year ${v.financialYear.label}`;
  const counts = (n: number) => n ? ` <span class="asset-count">${n}</span>` : '';
  if (view === 'planned') {
    // Mockup A7: planned work beside spare parts, then old photos. Same forms (labels in plain words).
    const name = (num: string) => v.assets.find(x => x.number === num)?.name ?? num;
    const plain = (head: string[], rows: string[][], attr: string, empty: string) => rows.length ? `<table class="am-plain" ${attr}><thead><tr>${head.map(h => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>` : `<p class="pa-none">${e(empty)}</p>`;
    const plans = plain(['Asset', 'Task', 'Every', 'Next'], v.schedules.map(x => [`<b>${e(name(x.assetNumber))}</b><br><small>${e(x.assetNumber)}</small>`, e(x.task), `${x.intervalDays} days`,
      `<span data-schedule-due="${e(x.number)}:${x.nextDueOn}:${x.active ? (x.overdue ? 'overdue' : x.due ? 'due' : 'later') : 'inactive'}">${e(new Date(x.nextDueOn + 'T00:00:00+05:30').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }))}</span>${!x.active ? ' ' + chip('Paused', 'neutral') : x.overdue ? ' ' + chip('Late', 'danger') : x.due ? ' ' + chip('Due', 'warn') : ''}` +
      (x.lastGenerated ? `<br><small>last repair <a href="/temple/assets/work-orders/${e(x.lastGenerated.workOrderId)}">${e(x.lastGenerated.workOrderNumber)}</a></small>` : '')]), 'data-schedules', 'No planned work yet. Add it from an asset page.');
    const parts = plain(['Part', 'In store', 'Reorder at', ''], v.spares.map(x => [`<b>${e(x.name)}</b><br><small>${e(x.code)}</small>`, `<span data-spare-onhand="${e(x.code)}:${x.onHand}">${x.onHand} ${e(x.unit)}</span>${x.reorder ? '<br>' + chip('Low', 'danger') : ''}`, String(x.reorderLevel),
      `<a class="button btn-secondary" data-opens-drawer href="${e(lifecycleSpareUrl(x.id))}" data-spare="${e(x.code)}">Open</a>`]), 'data-spares', 'No spare parts yet.');
    const gen = v.can.supervise ? form('/v1/assets/schedules/generate', 'schedules-generate', '', 'Make repairs that are due today') : '';
    const add = newSpare ? `<details class="am-do"><summary class="button">Add a spare part</summary><div class="am-do-body">${newSpare}</div></details>` : '';
    return drawer({ id: 'page-title', title: 'Planned work and spares', subtitle: sub, ...back,
      body: `<p class="assets-lead">Regular servicing that turns into repairs on time, and the parts store.</p>` +
        `<div class="pa-page" data-am-page="planned"><div class="am-half">${card('Planned work', `<p class="pa-lead">Add planned work from an asset page. Due tasks become repairs when you press the button.</p>` + plans + gen, 'id="preventive"')}` +
        `${card('Spare parts', `<p class="pa-lead">Record parts received and used. Low parts show in red.</p>` + parts + add, 'id="spares"')}</div>${card('Old photos', retention, 'id="old-photos"')}</div>` + rules });
  }
  if (view === 'tags') return drawer({ id: 'page-title', title: 'QR tags', subtitle: sub, ...back,
    body: `<p class="assets-lead">Scan a tag to open its asset, or open an asset to make, reissue or retire its tag.</p><div class="pa-page" data-am-page="tags">${card('Scan a tag', scan, 'id="scan"')}` +
      `${card('Tags', table({ caption: 'QR tags', head: ['Tag', 'Asset', 'Status'], attrs: 'data-tags', rows: v.tags.map(t => [`<a data-opens-drawer href="${e(lifecycleTagUrl(t.id))}"><code>${e(t.code)}</code></a>`, e(t.assetNumber), t.status === 'active' ? chip('Active', 'ok') : chip('Retired', 'neutral')]), empty: 'No tags yet. Open an asset below and press “Issue QR tag”.' }))}` +
      `${card('Assets', assets)}</div>` + rules });
  if (view === 'depreciation') {
    const statusWord: Record<string, string> = { submitted: 'Being checked', verified: 'Checked, waiting for approval', approved: 'Approved, ready to pay', payout_failed: 'Payment failed' };
    const bills = opts.bills?.filter(b => statusWord[b.status]) ?? [];
    const billCard = opts.bills ? card('Contractor bills to check', bills.length ? `<table class="am-plain" data-am-bills-to-check><thead><tr><th>Contractor</th><th>Repair</th><th>Amount</th><th></th></tr></thead><tbody>${bills.map(b =>
      `<tr><td>${e(b.vendor)}</td><td>${e(assetWord(v, b.asset))} · ${e(b.order)}<br><small>${e(statusWord[b.status]!)}</small></td><td>${rupees(b.payableMinor)}</td><td><a class="button" href="/temple/assets/bills">Check the bill</a></td></tr>`).join('')}</tbody></table>`
      : '<p class="pa-none">No contractor bill is waiting.</p>', 'id="bills"') : '';
    return drawer({ id: 'page-title', title: opts.bills ? 'Depreciation and bills' : 'Yearly depreciation', subtitle: sub, ...back,
      body: `<p class="assets-lead">${opts.bills ? 'Your two jobs in assets, both on the menu.' : 'Once a financial year is closed, record its depreciation. Each asset\'s book value then drops by its yearly charge.'}</p><div class="pa-page" data-am-page="depreciation">${card('Yearly depreciation', `<p class="pa-lead">Run once for each finished financial year. Last run: ${v.runs[0] ? e(v.runs[0].financialYear) : 'none'}.</p>` + runForm, 'id="depreciation"') + billCard + (v.runs.length ? card('Earlier runs', runs) : '')}</div>` + rules });
  }
  // Mockup A6: four short tabs, then values, removals and moves in plain words with who acts next. Each row opens the same decision drawer.
  const plain = (head: string[], rows: string[][], attr: string, empty: string) => rows.length ? `<table class="am-plain" ${attr}><thead><tr>${head.map(h => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>` : `<p class="pa-none">${e(empty)}</p>`;
  const nameCell = (num: string) => `<b>${e(assetWord(v, num))}</b><br><small>${e(num)}</small>`;
  const openBtn = (href: string, attr: string) => `<a class="button btn-secondary" data-opens-drawer href="${e(href)}" ${attr}>Open</a>`;
  const me = v.personId;
  const values = plain(['Asset', 'Value', 'Recorded by', 'Where it stands', ''], v.valuations.slice(0, 50).map(x => [nameCell(x.assetNumber), rupees(x.amountMinor), `${x.by === me ? 'You' : e(nameOf(people, x.by))} · ${e(plainDay(x.valuedOn).replace(/ \d{4}$/, ''))}`,
    `<span data-valuation-status="${e(x.number)}:${x.status}">${standing(v, people, 'valuation', x.status)}</span>`, openBtn(lifecycleValuationUrl(x.id), `data-valuation="${e(x.number)}"`)]), 'data-valuations', 'No values recorded yet.');
  const removals = plain(['Asset', 'How', 'Book value', 'Where it stands', ''], v.disposals.map(d => [nameCell(d.assetNumber), e(disposalWord(d.method)), rupees(d.bookValueMinor),
    `<span data-disposal-status="${e(d.number)}:${d.status}">${standing(v, people, 'disposal', d.status)}</span>`, openBtn(lifecycleDisposalUrl(d.id), `data-disposal="${e(d.number)}"`)]), 'data-disposals', 'Nothing is being removed.');
  const moves = plain(['Asset', 'To', 'Kind', 'Where it stands', ''], v.transfers.map(t => [nameCell(t.assetNumber), `${e(t.toLocation)}${t.toInstitution ? '<br><small>' + e(templeOf(v, t.toInstitution)) + '</small>' : ''}`,
    t.type === 'temple' ? 'To another temple' : 'Move inside the temple', `<span data-transfer-status="${e(t.number)}:${t.status}">${standing(v, people, 'transfer', t.status, t)}</span>`, openBtn(lifecycleTransferUrl(t.id), `data-transfer="${e(t.number)}"`)]), 'data-transfers', 'No moves or transfers.');
  const arriving = v.incoming.length ? card('Coming from another temple', plain(['Asset', 'From', 'Book value', 'Accept by', ''], v.incoming.map(t => [`<b>${e(t.assetName)}</b><br><small>${e(t.assetNumber)}</small>`, e(templeOf(v, t.fromInstitution)), rupees(t.bookValueMinor),
    e(t.expiresOn ? plainDay(t.expiresOn) : '—'), openBtn(lifecycleTransferUrl(t.id), `data-incoming="${e(t.number)}"`)]), 'data-incoming-transfers', ''), 'id="incoming"') : '';
  const tabs = `<nav class="am-filters am-tabs" aria-label="Show">${[['values', 'Values', v.valuations.length], ['removals', 'Removals', v.disposals.length], ['moves', 'Moves and transfers', v.transfers.length + v.incoming.length]]
    .map(([id, label, n], i) => `<a href="#${id}"${i === 0 ? ' aria-current="page"' : ''}>${e(String(label))}${n ? ` <b>${n}</b>` : ''}</a>`).join('')}${v.can.books ? `<a href="${depreciationUrl}">Yearly depreciation</a>` : ''}</nav>`;
  const valueLead = v.can.value ? 'You record what an asset is worth; the EO approves it before it counts. Start from an asset in the register: “Record value”.' : 'What each asset is worth. The EO or a finance approver approves each value before it counts.';
  return drawer({ id: 'page-title', title: 'Values and approvals', subtitle: sub, ...back,
    body: `<p class="assets-lead">Values, removals and transfers, each with who decides.</p><div class="pa-page" data-am-page="values">${tabs}` +
      card('Values', `<p class="pa-lead">${e(valueLead)}</p>` + values, 'id="values"') + card('Removals', removals, 'id="removals"') + arriving + card('Moves and transfers', moves, 'id="moves"') +
      (opts.register ? '' : card('Assets', `<p class="pa-lead">Open an asset to record its value, move it or ask to remove it.</p>` + assets, 'id="assets"')) + `</div>` + rules });
}

function assetDrawer(v: Overview, id: string, people?: AssetPeople) {
  const a = v.assets.find(x => x.id === id);
  if (!a) return null;
  const live = a.status === 'in_service' || a.status === 'under_maintenance';
  const parts: string[] = [`<dl data-lifecycle-detail="${e(a.number)}:${a.status}"><dt>Status</dt><dd>${statusChip(a.status)}</dd><dt>Location</dt><dd>${e(a.location)}${a.inTransitTo ? ' (moving to ' + e(a.inTransitTo) + ')' : ''}</dd>` +
    `<dt>Book value today</dt><dd>${a.valuation ? rupees(a.bookValueMinor) + `<br><small>${e(a.valuation.method)} from ${rupees(a.valuation.amountMinor)} on ${e(a.valuation.valuedOn)} · ${a.valuation.usefulLifeYears} years · ${a.valuation.residualPercent}% residual</small>` : 'Not valued'}</dd>` +
    `<dt>QR tag</dt><dd>${a.tag ? `<code>${e(a.tag)}</code>` : 'None'}</dd></dl>`];
  if (live && v.can.value) parts.push(section('Record a valuation', form('/v1/assets/valuations', 'valuation-record', hidden('asset', a.id) + hidden('requestKey', key('val')) + input('amount', 'Value (₹)', 'required inputmode="decimal"') +
    input('valuedOn', 'Valued on', `type="date" required max="${e(v.today)}"`) + input('basis', 'Basis (method, report)', 'required minlength="5" maxlength="200"') + input('reference', 'Report reference (optional)', 'maxlength="64"') +
    `<p class="consequence">${v.settings.valuationNeedsApproval ? 'The Executive Officer or a finance approver, never you, decides before it applies.' : 'Applies at once.'} You cannot value an asset you hold.</p>`, 'Record valuation')));
  if (live && v.can.custody) {
    parts.push(section('Move or transfer', form('/v1/assets/transfers', 'transfer-propose', hidden('asset', a.id) + hidden('requestKey', key('trf')) +
      (v.destinations.length ? select('type', 'Kind', [['location', 'Move within this temple'], ['temple', 'Transfer to another temple']]) +
        select('toTemple', 'Receiving temple', [['','Choose a temple'], ...v.destinations.map((t): [string,string] => [t.id, t.label])])
        : hidden('type', 'location') + '<p>' + (v.settings.interTempleTransfers
          ? 'No other registered temple is available. You can move this asset within this temple.'
          : 'Temple policy allows moves within this temple only.') + '</p>') +
      input('toLocation', 'New location', 'required minlength="3" maxlength="120"') + input('reason', 'Reason', 'required minlength="5" maxlength="200"') +
      '<p class="consequence">A move is received by another custodian. A transfer is approved here by the Executive Officer or a finance approver and accepted by a custodian of the receiving temple.</p>', 'Start move or transfer', true)));
    parts.push(section('QR tag', form('/v1/assets/tags', 'tag-issue', hidden('asset', a.id) + (a.tag ? hidden('reissue', 'true') + input('reason', 'Reason for reissue', 'required minlength="5" maxlength="200"') : ''),
      a.tag ? 'Reissue tag (retires the current one)' : 'Issue QR tag', true)));
  }
  if (live && v.can.supervise) parts.push(section('Preventive schedule', form('/v1/assets/schedules', 'schedule-create', hidden('asset', a.id) + hidden('requestKey', key('pms')) + input('task', 'Task', 'required minlength="5" maxlength="160"') +
    input('intervalDays', `Every (days, at least ${v.settings.minIntervalDays})`, 'required inputmode="numeric"') + input('firstDueOn', 'First due on', `type="date" required min="${e(v.today)}"`), 'Add schedule', true)));
  if (live && v.can.custody) parts.push(section('Remove from the register', form('/v1/assets/disposals', 'disposal-propose', hidden('asset', a.id) + hidden('requestKey', key('dsp')) +
      select('method', 'How', v.settings.disposalMethods.map(m => [m, disposalLabel(m)] as [string, string])) + textarea('reason', 'Why it must go (for example “Beyond repair after the 2026 flood”)', 'required minlength="10" maxlength="300"') + input('proceeds', 'Proceeds (₹, sales only)', 'inputmode="decimal"') +
      input('proceedsReference', 'Proceeds receipt reference (sales)', 'maxlength="64"') + '<p class="consequence">The Executive Officer or a finance approver whose authority covers the book value decides. An asset with an open work order cannot be disposed.</p>', 'Ask to remove it', true)));
  if (v.can.hold) parts.push(section('Legal hold on evidence', form('/v1/assets/evidence/hold', 'evidence-hold', hidden('asset', a.id) + hidden('hold', a.evidenceHold ? 'false' : 'true') + input('reason', 'Reason', 'required minlength="5" maxlength="200"'),
    a.evidenceHold ? 'Release hold' : 'Place legal hold', true)));
  const mine = <T extends { assetId: string }>(list: T[]) => list.filter(x => x.assetId === a.id);
  parts.splice(1, 0, section('Records', table({ caption: 'Records', head: ['Record', 'Status'], attrs: 'data-lifecycle-records',
    rows: [...mine(v.valuations).map(x => [`<a data-opens-drawer href="${e(lifecycleValuationUrl(x.id))}">${e(x.number)}</a> valuation ${rupees(x.amountMinor)}`, decisionChip(x.status)]),
      ...mine(v.disposals).map(x => [`<a data-opens-drawer href="${e(lifecycleDisposalUrl(x.id))}">${e(x.number)}</a> disposal (${e(x.method)})`, decisionChip(x.status)]),
      ...mine(v.transfers).map(x => [`<a data-opens-drawer href="${e(lifecycleTransferUrl(x.id))}">${e(x.number)}</a> ${x.type === 'temple' ? 'transfer' : 'move'} to ${e(x.toLocation)}`, decisionChip(x.status)]),
      ...v.tags.filter(t => t.assetId === a.id).map(t => [`<a data-opens-drawer href="${e(lifecycleTagUrl(t.id))}">${e(t.code)}</a> tag`, t.status === 'active' ? chip('Active', 'ok') : chip('Retired', 'neutral')])], empty: 'No lifecycle records.' })));
  return drawer({ id: 'lifecycle-asset-title', title: a.name, subtitle: a.number + ' · ' + a.location, close: lifecycleUrl, body: parts.join('') });
}
function decisionDrawer(kind: 'valuation' | 'disposal' | 'transfer', v: Overview, id: string, people?: AssetPeople) {
  const record = kind === 'valuation' ? v.valuations.find(x => x.id === id) : kind === 'disposal' ? v.disposals.find(x => x.id === id) : v.transfers.find(x => x.id === id) ?? v.incoming.find(x => x.id === id);
  if (!record) return null;
  const r = record as Record<string, any>;
  const facts = Object.entries({ Number: r.number, Asset: r.assetNumber, Amount: r.amountMinor !== undefined ? rupees(r.amountMinor) : undefined, 'Book value': r.bookValueMinor !== undefined ? rupees(r.bookValueMinor) : undefined,
    Method: r.method, Basis: r.basis, Reason: r.reason, From: r.fromLocation ?? r.fromInstitution, To: r.toLocation ? r.toLocation + (r.toInstitution ? ' (temple ' + r.toInstitution + ')' : '') : undefined, Status: r.status,
    'Asked by': nameOf(people, r.by ?? r.proposedBy), Decision: r.decision ? `${r.decision.outcome} by ${nameOf(people, r.decision.by)} · ${r.decision.note}` : undefined, Received: r.received ? `${nameOf(people, r.received.by)}${r.received.newAssetNumber ? ' as ' + r.received.newAssetNumber : ''}` : undefined })
    .filter(([, x]) => x !== undefined && x !== null).map(([k, x]) => `<dt>${e(k)}</dt><dd>${e(String(x))}</dd>`).join('');
  const field = kind === 'valuation' ? 'valuation' : kind === 'disposal' ? 'disposal' : 'transfer';
  const open = (kind === 'valuation' && r.status === 'pending') || (kind === 'disposal' && r.status === 'proposed') || (kind === 'transfer' && r.status === 'proposed');
  const endpoint = `/v1/assets/${kind === 'valuation' ? 'valuations' : kind === 'disposal' ? 'disposals' : 'transfers'}/decide`;
  const tooBig = open && v.can.approve && v.above.includes(r.id);
  const decide = tooBig ? `<div class="assets-path"><div class="path-act">${aboveLimitNote}<details class="decide-back"><summary>Not right? Send it back instead</summary>${form(endpoint, kind + '-decide', hidden(field, r.id) + hidden('decision', 'reject') + input('note', 'Why it goes back', 'required minlength="5" maxlength="250"'), 'Send back', true)}</details></div></div>`
    : open && v.can.approve ? `<div class="assets-path"><div class="path-act">` + form(endpoint, kind + '-decide', hidden(field, r.id) + hidden('decision', 'approve') +
    input('note', 'What you checked', 'required minlength="5" maxlength="250"') + '<p class="consequence">You cannot decide what you asked for; your authority must cover the amount.</p>', 'Approve') +
    `<details class="decide-back"><summary>Not right? Send it back instead</summary>${form(endpoint, kind + '-decide', hidden(field, r.id) + hidden('decision', 'reject') + input('note', 'Why it goes back', 'required minlength="5" maxlength="250"'), 'Send back', true)}</details></div></div>` : '';
  const receive = kind === 'transfer' && (r.status === 'in_transit' || (r.status === 'approved' && v.incoming.some(x => x.id === r.id))) && v.can.custody
    ? form('/v1/assets/transfers/receive', 'transfer-receive', hidden('transfer', r.id) + `<p class="consequence">${r.status === 'in_transit' ? 'Record that it arrived. The person who dispatched it cannot receive it.' : 'Register it in this temple under a new number with the book value.'}</p>`, 'Receive') : '';
  return drawer({ id: kind + '-title', title: r.number, subtitle: kind[0].toUpperCase() + kind.slice(1), close: lifecycleUrl, body: `<dl data-${kind}-detail="${e(r.number)}:${e(r.status)}">${facts}</dl>` + decide + receive });
}
function spareDrawer(v: Overview, id: string, people?: AssetPeople) {
  const s = v.spares.find(x => x.id === id);
  if (!s) return null;
  const moves = table({ caption: 'Movements', head: ['Movement', 'Kind', 'Quantity', 'Work order'], numeric: [2], attrs: 'data-spare-moves',
    rows: v.spareMoves.filter(m => m.spareId === s.id).map(m => [`${e(m.number)}<br><small>${e(nameOf(people, m.by))} · ${e(ist(m.at))}</small>`, e(m.type), String(m.quantity), e(m.workOrderNumber ?? '—')]), empty: 'No movements.' });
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
export async function assetLifecyclePage(life: AssetLifecycle, session: string, name: string, [c, d]: (string | undefined)[], people?: AssetPeople, opts: PageOptions = {}): Promise<{ main: Panel; drawer?: Panel } | null> {
  const v = await life.overview(session, c === 'assets' && !!d);
  const views: Record<string, LifecycleView> = { planned: 'planned', tags: 'tags', depreciation: 'depreciation' };
  if (c && !d && views[c]) return { main: mainPage(v, name, people, views[c], opts) };
  // A drawer opens over the page it belongs to.
  const main = mainPage(v, name, people, c === 'spares' ? 'planned' : c === 'tags' ? 'tags' : 'values', opts);
  if (!c) return { main };
  const found = c === 'assets' && d ? assetDrawer(v, d, people) : c === 'valuations' && d ? decisionDrawer('valuation', v, d, people) : c === 'disposals' && d ? decisionDrawer('disposal', v, d, people)
    : c === 'transfers' && d ? decisionDrawer('transfer', v, d, people) : c === 'spares' && d ? spareDrawer(v, d, people) : c === 'tags' && d ? tagDrawer(v, d) : null;
  return found ? { main, drawer: found } : null;
}
// Public page for a scanned tag: shows nothing about the asset or the temple (no lookup is made), only how staff open it.
export const publicTagPage = () => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>MyPrayer asset tag</title><link rel="stylesheet" href="/public/grievance.css"></head>` +
  `<body><main class="public"><h1>MyPrayer temple asset tag</h1><p data-public-tag>This tag identifies temple property. Temple staff: sign in and open Assets › Asset lifecycle › Scan a tag.</p></main></body></html>`;
export { optional };
