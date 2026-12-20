import { ministryCascade } from './ministry-line.ts';
import { templeIdentifier } from './temple-profile.ts';
// Module 16 screens (Tenders, Contracts & Works). Temple: the board (tenders, vendors, contracts), the tender page (timeline, sealed bids until the
// opening, evaluation, award signatures, the public notice) and the contract page (items, amendments, milestones, measurement book, bills,
// reconciliation, audit trail), with right drawers for every action. Ministry: read-only oversight per temple in scope, module enablement (two
// Ministry people) and the TW-1 … TW-12 rules (propose, review, record the department's decision). The services authorize every read and action;
// these pages only decide what to show.
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import { rupees } from './fund-policy.ts';
import type { Tender, TenderVendor, WorksBill, WorksContract } from './hospitality-store.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import { chip, countLinks, section, table } from './layout.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import type { PilotRules } from './pilot-rules.ts';
import type { RuleSource } from './rituals-policy.ts';
import { amendmentKindLabels, categoryLabels, tenderFormDefaults, tenderRules, unitLabels } from './tenders-policy.ts';
import { contractCard, nameOf, noDirectory, tenderCard, tenderLine, whoCards } from './tender-path.ts';
import type { Directory } from './tender-path.ts';
import { aboveLimitNote } from './above-limit.ts';
import { personCard } from './eticket-path.ts';
import type { People } from './eticket-path.ts';
import type { TenderSettings } from './tenders-policy.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel; scripts?: string[] } | null;
type H = Pick<HospitalityServices, 'tenders' | 'works'>;
type Overview = Awaited<ReturnType<H['tenders']['overview']>>;
type Detail = Awaited<ReturnType<H['tenders']['detail']>>;
type VendorView = Awaited<ReturnType<H['tenders']['vendor']>>;
type ContractView = Awaited<ReturnType<H['works']['contractView']>>;
type MinistryView = Awaited<ReturnType<H['tenders']['ministryView']>>;
type MinistryTemple = Awaited<ReturnType<H['tenders']['ministryTemple']>>;
type RulesView = Awaited<ReturnType<PilotRules['overview']>>;

export const tendersUrl = '/temple/tenders';
export const newTenderUrl = tendersUrl + '/new';
export const newVendorUrl = tendersUrl + '/vendors/new';
export const vendorUrl = (id: string) => tendersUrl + '/vendors/' + encodeURIComponent(id);
export const tenderUrl = (id: string) => tendersUrl + '/' + encodeURIComponent(id);
export const tenderPanelUrl = (id: string, panel: string, query?: Record<string, string>) => tenderUrl(id) + '/' + panel + (query ? '?' + new URLSearchParams(query).toString() : '');
export const contractUrl = (id: string) => tendersUrl + '/contracts/' + encodeURIComponent(id);
export const contractPanelUrl = (id: string, panel: string) => contractUrl(id) + '/' + panel;
export const ministryTendersUrl = '/ministry/tenders';
export const ministryTenderTempleUrl = (id: string) => ministryTendersUrl + '/temples/' + encodeURIComponent(id);
export const ministryTenderRulesUrl = ministryTendersUrl + '/rules';
export const ministryTenderRuleUrl = (id: string, jurisdiction?: string) => ministryTenderRulesUrl + '/' + encodeURIComponent(id) + (jurisdiction ? '?jurisdiction=' + encodeURIComponent(jurisdiction) : '');

const label = (pairs: [string, string][], v: string) => pairs.find(([x]) => x === v)?.[1] ?? v;
const statusLabels: Record<string, string> = { draft: 'Draft', routed: 'Awaiting sanction', sanctioned: 'Sanctioned', published: 'Open for bids', opened: 'Bids opened', evaluated: 'Evaluated', awarded: 'Awarded', cancelled: 'Cancelled',
  active: 'Active', completed: 'Completed', closed: 'Closed', pending: 'Pending', verified: 'Verified', rejected: 'Rejected' };
const statusChip = (s: string) => chip(statusLabels[s] ?? s, ['published', 'awarded', 'active', 'verified', 'closed', 'completed'].includes(s) ? 'ok' : s === 'cancelled' || s === 'rejected' ? 'neutral' : 'warn');
const ruleChip = (s?: RuleSource) => !s || s.state === 'demo-default' ? chip('Demo default (not approved)', 'warn')
  : s.state === 'approved-synthetic-fixture' ? chip(`Approved synthetic fixture v${s.version} (local only)`, 'neutral') : chip(`Approved v${s.version} · ${s.orderReference ?? ''}`, 'ok');
function rulesNote(rules: Record<string, RuleSource>, productionReady: boolean) {
  return `<details class="note" data-tender-pending><summary>Rules in effect (TW-1 to TW-12): ${productionReady ? 'all decided by the department' : 'not all decided by the department; production use is blocked'}</summary><ul>${
    tenderRules.map(r => `<li data-rule-state="${e(r.id)}:${e(rules[r.id]?.state ?? 'demo-default')}"><strong>${e(r.id)} ${e(r.title)}</strong> ${ruleChip(rules[r.id])}<br>${e(r.rule)}</li>`).join('')}</ul></details>`;
}
const textarea = (name: string, text: string, attrs = '', value = '') => `<label>${e(text)} <textarea name="${e(name)}" ${attrs}>${e(value)}</textarea></label>`;
const checkbox = (name: string, text: string, on = false) => `<label class="inline"><input type="checkbox" name="${e(name)}" value="true"${on ? ' checked' : ''}> ${e(text)}</label>`;
const checkboxes = (name: string, legend: string, options: [string, string][]) => `<fieldset><legend>${e(legend)}</legend>${options.map(([v, l]) => `<label class="inline"><input type="checkbox" name="${e(name)}[]" value="${e(v)}"> ${e(l)}</label>`).join(' ')}</fieldset>`;
const dayTime = (iso: string) => { const t = new Date(Date.parse(iso) + 19_800_000).toISOString(); return { day: t.slice(0, 10), time: t.slice(11, 16) }; };
const money = (minor: number | null | undefined) => minor === null || minor === undefined ? '—' : rupees(minor);
function trail(events: { seq: number; action: string; actor: string; at: string | Date; outcome: string; reason: string | null }[] | null) {
  if (!events) return '';
  return section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-tender-events',
    rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
      x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
}
const actionLink = (href: string, text: string, attr: string, secondary = true) => `<a class="button${secondary ? ' btn-secondary' : ''}" data-opens-drawer href="${e(href)}" ${attr}>${e(text)}</a> `;
// One plain line at the top of an action drawer: what this step does and who gets it next (src/tender-path.ts person cards).
const signpost = (dir: Directory, text: string, next: { personId?: string; role: string; label?: string }[] = [], heading = 'After you, it goes to') =>
  `<div class="tender-signpost" data-tender-signpost><p>${e(text)}</p>${next.length ? whoCards(dir, next, heading) : ''}</div>`;
const holdersOf = (dir: Directory, permission: string, except: (string | undefined)[] = []) => (dir.holders[permission] ?? []).filter(h => !except.includes(h.personId)).slice(0, 3);

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Temple board
function boardPage(v: Overview, templeName: string, dir: Directory = noDirectory, now = new Date()) {
  const full = v.mode === 'temple';
  const module = v.moduleState === 'active' ? '' : `<p class="note" data-tender-module="${e(v.moduleState)}">Tenders and works are <strong>${e(v.moduleState.replace('_', ' '))}</strong> for this temple: records can be prepared but nothing can be published, awarded or contracted until the Ministry activates the module.</p>`;
  const tenders = v.tenders.map(t => [`<a data-opens-drawer href="${e(tenderUrl(t.id))}" data-tender="${e(t.code)}">${e(t.title)}</a><br><small>${e(t.number)} · ${e(t.code)}</small>`, e(label(categoryLabels, t.category)),
    money(t.estimateMinor), e(ist(t.bidDueAt)), `<span data-tender-status="${e(t.code)}:${t.status}">${statusChip(t.status)}</span>`, v.mode === 'temple' ? String(t.bids) : '—']);
  const contracts = v.contracts.map(c => [`<a data-opens-drawer href="${e(contractUrl(c.id))}" data-contract="${e(c.workRef)}">${e(c.title)}</a><br><small>${e(c.number)} · ${e(c.vendorName)}</small>`, money(c.valueMinor),
    `${e(c.startDay)} to ${e(c.endDay)}`, `<span data-contract-status="${e(c.workRef)}:${c.status}">${statusChip(c.status)}</span>`, `${c.milestones.filter(m => m.status === 'certified').length} of ${c.milestones.length} certified`]);
  const vendors = v.vendors.map(x => [`<a data-opens-drawer href="${e(vendorUrl(x.id))}" data-vendor="${e(x.registrationRef)}">${e(x.name)}</a><br><small>${e(x.number)} · ${e(x.registrationRef)}</small>`,
    e(x.categories.map(c => label(categoryLabels, c)).join(', ')), `<span data-vendor-status="${e(x.registrationRef)}:${x.debarred ? 'debarred' : x.status}">${x.debarred ? chip('Debarred until ' + (x.debarment?.until ?? ''), 'danger') : statusChip(x.status)}</span>`]);
  const buttons = (v.can.draft ? actionLink(newTenderUrl, 'New tender', 'data-new-tender', false) + actionLink(newVendorUrl, 'Register a vendor', 'data-new-vendor') : '')
    // Pre-GCP batch 4: market and e-procurement controls, and the procurement board (src/procurement-pages.ts).
    + `<a class="button btn-secondary" href="/temple/tender-market" data-open-market>Market and controls</a> ` + (full ? `<a class="button btn-secondary" href="/temple/procurement" data-open-procurement>Procurement</a> ` : '');
  return drawer({ id: 'page-title', title: 'Tenders, contracts and works', subtitle: `${templeName} · today ${v.today} · Asia/Kolkata (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview', actions: buttons,
    body: module + boardGuide(v, dir, now) + `<details class="path-more board-more" data-board-more><summary>More details: counts, rules and full tables</summary><div class="path-more-body">` + ((full ? countLinks('Procurement records', [[tenders.length, 'Tenders', 'tenders'],
      [contracts.length, 'Works contracts', 'contracts'], [vendors.length, 'Registered vendors', 'vendors']]) : '') +
      `<p class="note">${full ? 'The procurement officer drafts and publishes tenders; a different person sanctions the estimate; vendors bid under seal; the panel opens, evaluates and ranks; sanctioners sign the award; then the contract, amendments, milestones, measurement book, bills and completion are tracked here.'
      : v.mode === 'case' ? 'You see the tenders you are assigned to (evaluation panel or sanctioner).' : 'You see the contract awarded to your company: acknowledge measurements and claim milestones.'}</p>` +
      rulesNote(v.sources, v.productionReady) +
      section('Tenders', table({ caption: 'Tenders', head: ['Tender', 'Category', 'Estimate', 'Bid due', 'Status', 'Bids'], attrs: 'data-tender-list', numeric: [2, 5], rows: tenders, empty: 'No tenders yet.' }), { id: 'tenders' }) +
      section('Works contracts', table({ caption: 'Contracts', head: ['Contract', 'Value', 'Period', 'Status', 'Milestones'], attrs: 'data-contract-list', numeric: [1], rows: contracts, empty: 'No contracts yet.' }), { id: 'contracts' }) +
      (full ? section('Vendor register', table({ caption: 'Vendors', head: ['Vendor', 'Categories', 'Status'], attrs: 'data-vendor-list', rows: vendors, empty: 'No vendors registered.' }), { id: 'vendors' }) : '')) + '</div></details>' });
}
// The top of the board: what needs the viewer now, then each tender and contract as one line with its stage and who has it.
function boardGuide(v: Overview, dir: Directory, now: Date) {
  const pending = new Set(v.pendingSanctions);
  const tenders = v.tenders.map(t => ({ t, ...tenderLine(t, dir, now, pending.has(t.id), v.can as Record<string, boolean>, v.personId) }));
  const line = (href: string, title: string, sub: string, text: string, holder: string, mine: boolean, attr: string) =>
    `<li class="board-line" ${attr}><a data-opens-drawer href="${e(href)}"><b>${e(title)}</b><small>${e(sub)}</small></a><span class="board-stage">${e(text)}${holder ? `<small>With ${e(holder)}</small>` : ''}</span>${mine ? '<span class="path-eyebrow">Your turn</span>' : ''}</li>`;
  const tenderRows = tenders.map(x => line(tenderUrl(x.t.id), x.t.title, `${x.t.number} · ${rupees(x.t.estimateMinor)}`, x.text, x.holder, x.mine, `data-board-tender="${e(x.t.code)}:${x.mine ? 'mine' : 'other'}"`));
  const contractRows = v.contracts.map(c => line(contractUrl(c.id), c.title, `${c.number} · ${c.vendorName} · ${money(c.valueMinor)}`,
    c.status === 'draft' ? 'Waiting for signatures' : c.status === 'active' ? `Work on site · ${c.milestones.filter(m => m.status === 'certified').length} of ${c.milestones.length} milestones certified` : c.status === 'completed' ? 'Completed, in defect liability' : 'Closed',
    '', false, `data-board-contract="${e(c.workRef)}"`));
  const mine = tenders.filter(x => x.mine);
  const needs = mine.length ? `<div class="board-needs" data-board-needs="${mine.length}"><h2>Needs you now</h2><ul class="board-lines">${mine.map(x => line(tenderUrl(x.t.id), x.t.title, x.t.number, x.text, '', true, `data-board-need="${e(x.t.code)}"`)).join('')}</ul></div>`
    : `<p class="board-clear" data-board-needs="0">${v.mode === 'contractor' ? 'Your contract is below. Open it to see what is waiting.' : 'Nothing on a tender needs you right now.'}${v.can.draft ? ' To start a new one, press New tender.' : ''}</p>`;
  return `<div class="board-guide">${needs}` +
    (tenderRows.length ? `<div class="board-section"><h2>Tenders</h2><ul class="board-lines">${tenderRows.join('')}</ul></div>` : v.mode === 'temple' ? `<p class="board-clear">No tenders yet.${v.can.draft ? ' Register the vendors who may bid first, then press New tender.' : ''}</p>` : '') +
    (contractRows.length ? `<div class="board-section"><h2>Works contracts</h2><ul class="board-lines">${contractRows.join('')}</ul></div>` : '') + '</div>';
}
function newTenderDrawer(v: Overview) {
  const s = v.settings;
  const body = !v.can.draft ? '<p>Tenders are drafted by the procurement officer.</p>' : form('/v1/tenders', 'tender-create', hidden('requestKey', key('tnd')) +
    input('code', 'Tender code (letters, digits, dashes)', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" maxlength="24"') + input('title', 'Title', 'required minlength="5" maxlength="120"') +
    select('category', 'Category', categoryLabels) + textarea('scope', 'Scope of work', 'required minlength="10" maxlength="1000"') +
    textarea('items', 'Bill of quantities (one item per line: code; description; unit; quantity; estimated rate in rupees)', 'required rows="5" placeholder="B1; Brick masonry; cum; 40; 6500"') +
    input('bidDueDay', 'Bids due on', 'required type="date"') + input('bidDueTime', 'Bids due at (IST)', 'required type="time" value="15:00"') +
    `<p class="consequence">The tender starts as a draft. The estimate is the sum of quantities times estimated rates; earnest money is ${s.emdPercent}% of it. ${s.sanctionRequired ? 'A different person with sanction power sanctions the estimate before publication.' : 'TW-1: no independent sanction required.'} ` +
    `The bid period must be at least ${s.minBidDays} days (${s.longBidDays} above ${rupees(s.longBidAboveMinor)}).</p>`, 'Create draft');
  return drawer({ id: 'tender-new-title', title: 'New tender', subtitle: 'Temple-unique code', close: tendersUrl, body });
}
function newVendorDrawer(v: Overview) {
  const body = !v.can.draft ? '<p>Vendors are registered by the procurement officer.</p>' : form('/v1/tenders/vendors', 'vendor-register', hidden('requestKey', key('ven')) +
    input('name', 'Vendor name', 'required minlength="3" maxlength="100"') + input('registrationRef', 'Registration reference', 'required pattern="[A-Za-z0-9][A-Za-z0-9\\/\\-]{3,31}" maxlength="32"') +
    input('city', 'City', 'required maxlength="60"') + checkboxes('categories', 'Categories the vendor may bid for', categoryLabels) +
    `<p class="consequence">${v.settings.vendorVerification ? 'A different person with sanction power verifies the registration before the vendor can bid.' : 'TW-2: no independent verification required.'}</p>`, 'Register vendor');
  return drawer({ id: 'vendor-new-title', title: 'Register a vendor', close: tendersUrl, body });
}
function vendorDrawer(x: VendorView, dir: Directory = noDirectory) {
  const v = x.vendor;
  const verify = v.status === 'pending' && x.can.sanction ? section('Verify the registration', v.registeredBy === x.personId ? '<p>You registered this vendor; a different person verifies it.</p>'
    : form('/v1/tenders/vendors/verify', 'vendor-verify', hidden('vendor', v.id) + select('outcome', 'Outcome', [['verified', 'Verified'], ['rejected', 'Rejected']]) + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Record outcome')) : '';
  const debar = v.status === 'verified' && !v.debarred && x.can.sanction ? section('Debar', form('/v1/tenders/vendors/debar', 'vendor-debar', hidden('vendor', v.id) + input('until', 'Debarred until', 'required type="date"') + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Debar vendor')) : '';
  const lift = v.debarred && x.can.sanction ? section('Lift the debarment', v.debarment?.by === x.personId ? '<p>You imposed this debarment; a different person lifts it.</p>'
    : form('/v1/tenders/vendors/lift', 'vendor-lift', hidden('vendor', v.id) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Lift debarment')) : '';
  return drawer({ id: 'vendor-title', title: v.name, subtitle: `${v.number} · ${v.registrationRef}`, close: tendersUrl,
    body: (v.status === 'pending' ? signpost(dir, `Registered by ${nameOf(dir, v.registeredBy)}. Before this vendor can bid, someone with sanction power who did not register it checks the papers and verifies it.`, holdersOf(dir, 'purchase.request.approve', [v.registeredBy]), 'Verified by') : '') + `<dl data-vendor-detail="${e(v.registrationRef)}:${v.debarred ? 'debarred' : v.status}"><dt>Status</dt><dd>${v.debarred ? chip('Debarred until ' + (v.debarment?.until ?? ''), 'danger') : statusChip(v.status)}</dd><dt>City</dt><dd>${e(v.city)}</dd>` +
      `<dt>Categories</dt><dd>${e(v.categories.map(c => label(categoryLabels, c)).join(', '))}</dd></dl>` + verify + debar + lift +
      section('Bids and contracts', table({ caption: 'Bids', head: ['Bid', 'Tender', 'Status'], rows: x.bids.map(b => [e(b.number), e(b.tenderNumber), e(b.status + ' · tender ' + b.tenderStatus)]), empty: 'No bids.' }) +
        table({ caption: 'Contracts', head: ['Contract', 'Status', 'Value'], rows: x.contracts.map(c => [e(c.number), e(c.status), money(c.valueMinor)]), empty: 'No contracts.' })) + section('History', historyList(v.history)) + trail(x.events) });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Temple: the tender page
const timeline = (t: Tender) => {
  const steps: [string, boolean, string][] = [['Drafted', true, t.draftedBy], ['Routed', !!t.routedAt, t.routedBy ?? ''], ['Sanctioned', !!t.sanction, t.sanction?.by ?? ''], ['Published', !!t.publication, t.publication?.by ?? ''],
    ['Opened', !!t.opening, t.opening?.by ?? ''], ['Evaluated', !!t.report, t.report?.by ?? ''], ['Awarded', t.award?.status === 'approved', t.award?.signatures.map(s => s.by).join(', ') ?? '']];
  return `<ol class="timeline" data-tender-timeline>${steps.map(([n, done, by]) => `<li data-step="${e(n)}:${done ? 'done' : 'todo'}">${done ? '✓' : '○'} ${e(n)}${done && by ? ' <small>' + e(by) + '</small>' : ''}</li>`).join('')}</ol>`;
};
function tenderPage(d: Detail, name: string, dir: Directory = noDirectory, now = new Date()) {
  const t = d.tender;
  const links = actionLink(tenderPanelUrl(t.id, 'lifecycle'), 'Lifecycle', 'data-tender-lifecycle', false) + actionLink(tenderPanelUrl(t.id, 'bids'), 'Bids', 'data-tender-bids') +
    (t.status === 'opened' || t.status === 'evaluated' || t.status === 'awarded' ? actionLink(tenderPanelUrl(t.id, 'evaluation'), 'Evaluation', 'data-tender-evaluation') : '') +
    (t.status === 'evaluated' || t.status === 'awarded' ? actionLink(tenderPanelUrl(t.id, 'award'), 'Award', 'data-tender-award') : '') +
    (t.contractId ? `<a class="button btn-secondary" data-opens-drawer href="${e(contractUrl(t.contractId))}" data-open-contract>Contract</a>` : '');
  const items = table({ caption: 'Bill of quantities', head: ['Item', 'Description', 'Unit', 'Quantity', 'Estimated rate'], numeric: [3, 4], attrs: 'data-tender-items',
    rows: t.items.map(i => [e(i.code), e(i.description), e(label(unitLabels, i.unit)), String(i.quantity), money(i.estimateRateMinor)]), empty: 'No items.' });
  return drawer({ id: 'page-title', title: t.title, subtitle: `${name} · ${t.number}`, close: tendersUrl, back: tendersUrl, backLabel: 'Tenders and works',
    body: tenderCard(d as never, dir, now, `<p class="path-links" data-tender-links><span>Every part of this tender:</span> ${links}</p>` + `<p><span data-tender-status="${e(t.code)}:${t.status}">${statusChip(t.status)}</span> · estimate ${money(t.estimateMinor)} · earnest money ${money(t.emdMinor)} · bids due <span data-bid-due>${e(ist(t.bidDueAt))}</span>` +
      `${t.publication?.portalReference ? ' · portal <span data-portal-reference>' + e(t.publication.portalReference) + '</span> (simulated)' : ''}</p>` + timeline(t) + `<p>${e(t.scope)}</p>` + items +
      (t.corrigenda.length ? section('Corrigenda', table({ caption: 'Corrigenda', head: ['#', 'Due date moved', 'Reason'], rows: t.corrigenda.map(c => [String(c.n), `${e(ist(c.previousDueAt))} → ${e(ist(c.newDueAt))}`, e(c.reason)]), empty: '' })) : '') +
      (t.report ? section('Evaluation report', `<p>Checksum <code data-report-checksum>${e(t.report.checksum)}</code>${t.report.lowCompetition ? ' · ' + chip('Fewer bids than the minimum', 'warn') : ''}</p>` +
        table({ caption: 'Ranking', head: ['Rank', 'Bid', 'Vendor', 'Total', 'Votes', 'Flags'], numeric: [3], attrs: 'data-tender-ranking',
          rows: t.report.ranking.map(r => [r.rank ? String(r.rank) : '—', e(r.bidNumber), e(r.vendorName), money(r.totalMinor), `${r.votes.qualified} qualified · ${r.votes.not} not`,
            (r.qualified ? '' : chip('Not qualified', 'neutral')) + (r.abnormallyLow ? ' ' + chip('Abnormally low', 'warn') : '')]), empty: '' })) : '') +
      (t.award ? section('Award', `<p data-award-status="${e(t.code)}:${t.award.status}:${t.award.signatures.length}/${t.award.required}">${t.award.number ? e(t.award.number) + ' · ' : ''}${e(t.award.vendorName)} · ${money(t.award.valueMinor)} · ${t.award.signatures.length} of ${t.award.required} signature(s) · ${e(t.award.status)}</p>`) : '') +
      section('History', historyList(t.history)) + trail(d.events)) });
}
const close = (id: string) => tenderUrl(id);
function lifecycleDrawer(d: Detail, dir: Directory = noDirectory, now = new Date()) {
  const t = d.tender, id = hidden('tender', t.id) + hidden('version', String(t.version));
  const due = dayTime(t.bidDueAt);
  const blocks: string[] = [];
  const closed = now.getTime() >= Date.parse(t.bidDueAt);
  const sanctioners = holdersOf(dir, 'purchase.request.approve', [t.draftedBy, t.routedBy]);
  const officers = holdersOf(dir, 'tender.route');
  const sign = t.status === 'draft' ? signpost(dir, d.settings.sanctionRequired ? 'Check the draft, then send it for sanction. Someone with sanction power who did not prepare it decides.' : 'Check the draft, then send it on. The current rules need no separate sanction.', d.settings.sanctionRequired ? sanctioners : officers)
    : t.status === 'routed' ? signpost(dir, `Sanctioning approves the estimate of ${money(t.estimateMinor)} so the notice can be published. Choose “Return to draft” if it needs changes, and say why.`, officers, 'After the decision, it goes back to')
    : t.status === 'sanctioned' ? signpost(dir, `Publishing puts the notice on the temple’s public tender page. Bids can then be recorded until ${ist(t.bidDueAt)}.`)
    : t.status === 'published' ? signpost(dir, closed ? `Bids closed at ${ist(t.bidDueAt)}. Tick the panel members who are here (at least ${d.settings.minPanelAtOpening}), then open the bids.` : `Bids close at ${ist(t.bidDueAt)}. The bids can be opened only after that time. A corrigendum can move the closing time later, never earlier.`, d.panel.map(personId => ({ personId, role: 'evaluation-panel-member' })), 'The panel')
    : '';
  if (t.status === 'draft' && d.can.route) blocks.push(section('Route for sanction', form('/v1/tenders/route', 'tender-route', id, d.settings.sanctionRequired ? 'Route for sanction' : 'Route (no independent sanction)')));
  if (t.status === 'draft' && d.can.draft) blocks.push(section('Revise the draft', form('/v1/tenders/revise', 'tender-revise', id + input('title', 'Title', `value="${e(t.title)}" minlength="5" maxlength="120"`) +
    textarea('scope', 'Scope', 'minlength="10" maxlength="1000"', t.scope) + textarea('items', 'Bill of quantities', 'rows="5"', t.items.map(i => [i.code, i.description, i.unit, i.quantity, (i.estimateRateMinor / 100).toFixed(2)].join('; ')).join('\n')) +
    input('bidDueDay', 'Bids due on', `type="date" value="${e(due.day)}"`) + input('bidDueTime', 'Bids due at (IST)', `type="time" value="${e(due.time)}"`) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Save revision')));
  if (t.status === 'routed' && d.can.sanction) blocks.push(section('Sanction the estimate', t.draftedBy === d.personId || t.routedBy === d.personId ? '<p>You prepared this tender; a different person with sanction power decides.</p>'
    : d.above.includes('sanction') ? aboveLimitNote : form('/v1/tenders/sanction', 'tender-sanction', id + select('decision', 'Decision', [['approve', 'Sanction'], ['return', 'Return to draft']]) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Record decision')));
  if (t.status === 'sanctioned' && d.can.route) blocks.push(section('Publish', form('/v1/tenders/publish', 'tender-publish', id, 'Publish tender')));
  if (t.status === 'published' && d.can.draft) blocks.push(section('Corrigendum (extends the due date only)', form('/v1/tenders/corrigendum', 'tender-corrigendum', id + input('bidDueDay', 'New due date', 'required type="date"') + input('bidDueTime', 'New due time (IST)', 'required type="time" value="15:00"') + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Issue corrigendum')));
  if (t.status === 'published' && d.can.route) blocks.push(section('Open the bids (after the due time)', form('/v1/tenders/open', 'tender-open', id + (d.panel.length ? `<fieldset><legend>Panel members present</legend>${d.panel.map(p => `<label class="inline"><input type="checkbox" name="present[]" value="${e(p)}"> ${e(nameOf(dir, p))}</label>`).join(' ')}</fieldset>` : `<p>No panel members are bound to this tender yet. Ask ${e(holdersOf(dir, 'staff.assignment.propose').map(h => nameOf(dir, h.personId)).join(' or ') || 'the access administrator')} to add evaluation panel members for tender ${e(t.code)} on the staff roster.</p>`), 'Open the bids')));
  if (!['awarded', 'cancelled'].includes(t.status) && d.can.route) blocks.push(section('Cancel the tender', form('/v1/tenders/cancel', 'tender-cancel', id + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Cancel tender', true)));
  return drawer({ id: 'tender-lifecycle-title', title: 'Lifecycle', subtitle: `${t.number} · ${statusLabels[t.status]}`, close: close(t.id), body: sign + (blocks.join('') || `<p>Nothing for you to do at this stage. ${e(t.status === 'routed' ? 'It is waiting for sanction.' : t.status === 'published' ? 'Bids are being collected.' : '')}</p>`) });
}
function bidsDrawer(d: Detail, dir: Directory = noDirectory) {
  const t = d.tender;
  const rows = d.bids.map(b => [`<span data-bid="${e(b.number)}:${b.sealed ? 'sealed' : 'open'}">${e(b.number)}</span><br><small>${e(b.vendorName)} · ${e(b.vendorRef)}</small>`,
    b.sealed ? chip('Sealed until opening', 'neutral') : money(b.totalMinor), e(b.status), e(ist(b.receivedAt)),
    t.status === 'published' && b.status === 'received' && d.can.route ? form('/v1/tenders/bids/withdraw', 'bid-withdraw-' + b.number, hidden('bid', b.id) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Withdraw', true) : '']);
  const record = t.status === 'published' && d.can.route ? section('Record a sealed bid', form('/v1/tenders/bids', 'bid-record', hidden('tender', t.id) + hidden('requestKey', key('bid')) +
    select('vendor', 'Vendor (verified, not debarred, of this category)', d.eligibleVendors.map(v => [v.id, `${v.name} (${v.number})`])) +
    textarea('rates', `Rates in rupees, one per line as CODE=rate (for example ${t.items[0]?.code ?? 'B1'}=${t.items[0] ? Math.round(t.items[0].estimateRateMinor / 100) : 6500})`, 'data-rows="bid" required rows="4"', t.items.map(i => i.code + '=').join('\n')) + input('emdReference', 'Earnest money reference', 'required maxlength="64"') +
    input('emdAmount', `Earnest money amount (₹, at least ${(t.emdMinor / 100).toFixed(2)})`, 'required inputmode="decimal"'), 'Record bid')) : '';
  return drawer({ id: 'tender-bids-title', title: 'Bids', subtitle: `${t.number} · ${d.sealed ? 'sealed: no quote is visible before the opening' : 'opened'}`, close: close(t.id),
    body: signpost(dir, d.sealed ? 'Record each sealed bid as it arrives, with its earnest money reference. Quotes stay hidden from everyone until the opening.' : 'The bids are open. Quotes are shown below; the panel checks them in Evaluation.') +
      table({ caption: 'Bids', head: ['Bid', 'Total', 'Status', 'Received', ''], attrs: 'data-bid-list', numeric: [1], rows, empty: 'No bids yet.' }) + record });
}
function evaluationDrawer(d: Detail, dir: Directory = noDirectory) {
  const t = d.tender, mine = t.conflicts.find(c => c.personId === d.personId);
  const signers = d.sanctioners.filter(p => ![t.draftedBy, t.routedBy, t.sanction?.by, t.publication?.by, t.opening?.by, ...t.evaluations.map(x => x.personId)].includes(p)).map(personId => ({ personId, role: 'procurement-sanctioner' }));
  const declare = t.status === 'opened' && d.can.evaluate && !mine ? section('Declare any conflict of interest', form('/v1/tenders/conflicts', 'tender-declare', hidden('tender', t.id) +
    select('conflicted', 'Do you have a conflict of interest with any bidder?', [['false', 'No conflict'], ['true', 'Yes: I recuse myself']]) + input('note', 'Note (for example: I have no link with any bidder)', 'required minlength="5" maxlength="250"'), 'Record my declaration')) : '';
  const evaluate = t.status === 'opened' && d.can.evaluate && mine && !mine.conflicted ? section('Technical evaluation', d.bids.map(b => b.status === 'received' && !t.evaluations.some(x => x.personId === d.personId && x.bidId === b.id)
    ? form('/v1/tenders/evaluations', 'tender-evaluate-' + b.number, hidden('tender', t.id) + hidden('bid', b.id) + `<p><strong>${e(b.number)}</strong> · ${e(b.vendorName)} · ${money(b.totalMinor)}</p>` +
      select('qualified', 'Technically', [['true', 'Qualified'], ['false', 'Not qualified']]) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Record evaluation', true) : '').join('') || '<p>Nothing left for you to evaluate.</p>') : '';
  const finalise = t.status === 'opened' && d.can.evaluate ? section('Finalise the report', form('/v1/tenders/evaluations/finalise', 'tender-finalise', hidden('tender', t.id) + hidden('version', String(t.version)), 'Finalise and seal the report')) : '';
  const done = t.evaluations.length ? table({ caption: 'Evaluations', head: ['Member', 'Bid', 'Result'], attrs: 'data-tender-evaluations',
    rows: t.evaluations.map(x => [e(nameOf(dir, x.personId)), e(d.bids.find(b => b.id === x.bidId)?.number ?? ''), x.qualified ? chip('Qualified', 'ok') : chip('Not qualified', 'neutral')]), empty: '' }) : '';
  return drawer({ id: 'tender-evaluation-title', title: 'Check the bids', subtitle: `${t.number} · panel: ${d.panel.map(p => nameOf(dir, p)).join(', ') || 'none bound to this tender'}`, close: close(t.id),
    body: (t.status === 'opened' ? signpost(dir, `First say whether you have any link with a bidder. Then mark every bid qualified or not, with a reason. When at least ${d.settings.minEvaluators} members have checked, one of you seals the report; the lowest qualified bid is recommended.`, signers, 'The sealed report goes to') : '') +
      (t.opening ? `<p data-opening>Opened ${e(ist(t.opening.at))} by ${e(nameOf(dir, t.opening.by))} in front of ${e(t.opening.present.map(p => nameOf(dir, p)).join(', '))}.</p>` : '') + declare + evaluate + finalise + done });
}
function awardDrawer(d: Detail, dir: Directory = noDirectory) {
  const t = d.tender, a = t.award, rec = t.report?.recommended;
  const mineSigned = !!a?.signatures.some(s => s.by === d.personId);
  const sign = t.status === 'evaluated' && d.can.award && !mineSigned ? section('Award decision', d.above.includes('award') ? aboveLimitNote : rec ? form('/v1/tenders/award', 'tender-award', hidden('tender', t.id) + hidden('version', String(t.version)) +
    `<p>Recommended: <strong>${e(rec.vendorName)}</strong> at ${money(rec.totalMinor)} (${rec.totalMinor > d.settings.twoSignersAboveMinor ? 'two signers' : 'one signer'} required).</p>` +
    select('decision', 'Decision', [['approve', 'Approve the award'], ['reject', 'Reject (the tender is cancelled for retender)']]) + input('reason', 'Reason', 'required minlength="5" maxlength="250"') +
    (t.report?.lowCompetition ? textarea('justification', 'Justification (fewer bids than the minimum)', 'minlength="10" maxlength="500"') : ''), 'Sign') : '<p>No qualified bid: the tender can only be cancelled.</p>') : '';
  const sigs = a ? table({ caption: 'Signatures', head: ['Signer', 'When', 'Reason'], attrs: 'data-award-signatures', rows: a.signatures.map(s => [e(nameOf(dir, s.by)), e(ist(s.at)), e(s.reason)]), empty: 'No signatures yet.' }) : '';
  const contract = t.status === 'awarded' && !t.contractId && d.can.draft ? section('Draft the works contract', form('/v1/works/contracts', 'contract-create', hidden('tender', t.id) + hidden('requestKey', key('wc')) +
    input('startDay', 'Start date', 'required type="date"') + input('endDay', 'End date', 'required type="date"') + input('securityReference', 'Performance security reference', 'required maxlength="40"') +
    input('securityAmount', 'Performance security (₹)', 'required inputmode="decimal"') + textarea('milestones', 'Milestones (one per line: name; due date; weight; weights total 100)', 'data-rows="milestones" required rows="4" placeholder="Foundation; 2027-02-20; 40"') +
    input('assetNumber', 'Temple asset number (optional)', 'maxlength="40"'), 'Draft contract')) : '';
  return drawer({ id: 'tender-award-title', title: 'Award', subtitle: `${t.number} · checksum ${t.report?.checksum.slice(0, 12) ?? ''}`, close: close(t.id),
    body: (t.status === 'evaluated' && rec ? signpost(dir, `Signing awards the work to ${rec.vendorName} at ${money(rec.totalMinor)}. Rejecting cancels the tender so it can be tendered again.`, holdersOf(dir, 'tender.draft'), 'After the award, the contract is drafted by')
      : t.status === 'awarded' && !t.contractId ? signpost(dir, 'The award is signed. Draft the works contract: dates, performance security and milestones. The contractor then accepts it.') : '') +
      (a ? `<p data-award-status="${e(t.code)}:${a.status}:${a.signatures.length}/${a.required}">${e(a.status)} · ${a.signatures.length} of ${a.required} signature(s)${a.number ? ' · ' + e(a.number) : ''}</p>` : '<p>No signature yet.</p>') + sigs + sign + contract });
}
export type { Detail as TenderDetail };

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Temple: the contract page
function contractPage(v: ContractView, name: string, dir: Directory = noDirectory) {
  const c = v.contract;
  const links = actionLink(contractPanelUrl(c.id, 'lifecycle'), 'Lifecycle', 'data-contract-lifecycle', false) + actionLink(contractPanelUrl(c.id, 'amendments'), 'Amendments', 'data-contract-amendments') +
    actionLink(contractPanelUrl(c.id, 'milestones'), 'Milestones', 'data-contract-milestones') + actionLink(contractPanelUrl(c.id, 'measurements'), 'Measurement book', 'data-contract-measurements') +
    (v.mode === 'temple' ? actionLink(contractPanelUrl(c.id, 'bills'), 'Bills and payment', 'data-contract-bills') : '');
  const items = table({ caption: 'Contract items', head: ['Item', 'Description', 'Unit', 'Quantity', 'Rate', 'Measured', 'Certified'], numeric: [3, 4, 5, 6], attrs: 'data-contract-items',
    rows: c.items.map(i => [e(i.code) + (i.extra ? ' ' + chip('Extra', 'warn') : ''), e(i.description), e(label(unitLabels, i.unit)), String(i.quantity), money(i.rateMinor),
      String(v.measurements.filter(m => m.itemCode === i.code && m.status !== 'rejected').reduce((n, m) => n + m.quantity, 0)),
      String(v.measurements.filter(m => m.itemCode === i.code && ['certified', 'billed'].includes(m.status)).reduce((n, m) => n + (m.certifiedQuantity ?? 0), 0))]), empty: '' });
  const r = v.reconciliation;
  return drawer({ id: 'page-title', title: c.title, subtitle: `${name} · ${c.number} · ${c.vendorName}`, close: tendersUrl, back: tenderUrl(c.tenderId), backLabel: 'Tender',
    body: contractCard(v as never, dir, `<p class="path-links" data-contract-links><span>Every part of this contract:</span> ${links}</p>` + `<p><span data-contract-status="${e(c.workRef)}:${c.status}">${statusChip(c.status)}</span> · value <span data-contract-value>${money(c.valueMinor)}</span> (original ${money(c.originalValueMinor)}) · ${e(c.startDay)} to ${e(c.endDay)}` +
      `${c.endDay !== c.originalEndDay ? ' (extended from ' + e(c.originalEndDay) + ')' : ''}${c.completion ? ' · defect liability until ' + e(c.completion.dlpUntil) : ''}</p>` + items +
      section('Milestones', table({ caption: 'Milestones', head: ['Milestone', 'Due', 'Weight', 'Progress', 'Status'], numeric: [2, 3], attrs: 'data-milestone-list', rows: c.milestones.map(m => [e(m.name), e(m.dueDay), String(m.weight) + '%', m.progress + '%',
        `<span data-milestone="${e(m.name)}:${m.status}${v.delayed.includes(m.id) ? ':delayed' : ''}">${v.delayed.includes(m.id) ? chip('Delayed', 'danger') : statusChip(m.status === 'open' ? 'pending' : m.status === 'claimed' ? 'routed' : 'verified')} ${e(m.status)}</span>`]), empty: '' })) +
      (v.mode === 'temple' ? section('Reconciliation', `<p data-reconciliation="${r.ok ? 'ok' : 'failed'}">${r.ok ? chip('Reconciled', 'ok') : chip('Does not reconcile', 'danger')} · certified ${money(r.certifiedMinor)} · billed ${money(r.billedGrossMinor)} · retention held ${money(r.retentionHeldMinor)} · paid ${money(r.paidMinor)}</p>`) : '') +
      section('History', historyList(c.history)) + trail(v.events)) });
}
function contractLifecycleDrawer(v: ContractView, dir: Directory = noDirectory) {
  const c = v.contract, id = hidden('contract', c.id) + hidden('version', String(c.version));
  const blocks: string[] = [];
  if (c.status === 'draft' && v.can.contractor && !c.acceptance) blocks.push(section('Vendor acceptance (simulated e-sign)', form('/v1/works/contracts/accept', 'contract-accept', id + input('signatory', 'Authorised signatory', 'required minlength="3" maxlength="80"') + input('signRef', 'E-sign reference', 'required maxlength="40"'), 'Accept contract')));
  if (c.status === 'draft' && c.acceptance && v.can.award) blocks.push(section('Execute the contract', c.draftedBy === v.personId ? '<p>You drafted this contract; a different sanctioner executes it.</p>' : v.above.includes('execute:' + c.id) ? aboveLimitNote : form('/v1/works/contracts/execute', 'contract-execute', id + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Execute contract')));
  if (c.status === 'active' && v.can.certify) blocks.push(section('Completion certificate', v.above.includes('complete:' + c.id) ? aboveLimitNote : form('/v1/works/contracts/complete', 'contract-complete', id + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Issue completion certificate')));
  if (c.status === 'completed' && v.can.certify) blocks.push(section('Close the contract (after the defect liability period)', form('/v1/works/contracts/close', 'contract-close', id + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Close contract')));
  return drawer({ id: 'contract-lifecycle-title', title: 'Contract lifecycle', subtitle: `${c.number} · ${statusLabels[c.status]}`, close: contractUrl(c.id), body: (c.status === 'draft' && !c.acceptance ? signpost(dir, `Accepting signs the contract for ${c.vendorName} (simulated e-sign). Then the temple’s procurement sanctioner signs it.`, holdersOf(dir, 'tender.award', [c.draftedBy]))
      : c.status === 'draft' ? signpost(dir, 'Signing for the temple starts the contract. The site engineer then records progress and measurements.', holdersOf(dir, 'work.order.assign'))
      : c.status === 'active' ? signpost(dir, 'Issue the completion certificate only when every milestone is certified. The defect liability period starts on that day.')
      : c.status === 'completed' ? signpost(dir, `Close the contract after the defect liability period (until ${c.completion?.dlpUntil ?? ''}). The final bill then releases the retention.`) : '') + (c.acceptance ? `<p data-acceptance>Accepted by ${e(c.acceptance.signatory)} (${e(c.acceptance.signRef)}).</p>` : '') + (blocks.join('') || '<p>Nothing to do for you at this stage.</p>') });
}
function amendmentsDrawer(v: ContractView, dir: Directory = noDirectory) {
  const c = v.contract;
  const rows = v.amendments.map(a => [`<span data-amendment="${e(a.number)}:${a.status}">${e(a.number)}</span><br><small>${e(amendmentKindLabels.find(([k]) => k === a.kind)?.[1] ?? a.kind)}${a.itemCode ? ' · ' + e(a.itemCode) : ''}</small>`,
    a.kind === 'time' ? `${a.extensionDays} day(s) → ${e(a.newEndDay ?? '')}` : money(a.deltaMinor), e(a.reason), statusChip(a.status === 'pending' ? 'pending' : a.status === 'approved' ? 'verified' : 'rejected') + ` <small>${e(nameOf(dir, a.proposedBy))}</small>`,
    a.status === 'pending' && v.can.award ? (a.proposedBy === v.personId ? '<small>You proposed this.</small>' : v.above.includes(a.id) ? aboveLimitNote : form('/v1/works/amendments/decide', 'amendment-decide-' + a.number, hidden('amendment', a.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Decide', true)) : '']);
  const propose = c.status === 'active' && v.can.draft ? section('Propose an amendment', form('/v1/works/amendments', 'amendment-propose', hidden('contract', c.id) + hidden('requestKey', key('amd')) +
    select('kind', 'Kind', amendmentKindLabels) + input('newEndDay', 'Extension of time: new end date', 'type="date"') + select('itemCode', 'Quantity change: item', c.items.map(i => [i.code, `${i.code} · ${i.description} (${i.quantity})`])) +
    input('quantity', 'New quantity (or quantity of the extra item)', 'inputmode="numeric"') + input('description', 'Extra item: description', 'maxlength="120"') + select('unit', 'Extra item: unit', unitLabels) + input('rate', 'Extra item: agreed rate (₹)', 'inputmode="decimal"') +
    input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Propose amendment')) : '';
  return drawer({ id: 'contract-amendments-title', title: 'Amendments', subtitle: `${c.number} · limit ${v.settings.maxVariationPercent}% of the original value, ${v.settings.maxExtensionDays} days`, close: contractUrl(c.id),
    body: signpost(dir, `A change of time, quantity or a new item. Changes stay within ${v.settings.maxVariationPercent}% of the original value and ${v.settings.maxExtensionDays} extra days. The procurement sanctioner, if they did not propose it, decides.`, holdersOf(dir, 'tender.award', [v.personId]), 'Decided by') +
      table({ caption: 'Amendments', head: ['Amendment', 'Effect', 'Reason', 'Status', ''], attrs: 'data-amendment-list', rows, empty: 'No amendments.' }) + propose });
}
function milestonesDrawer(v: ContractView, dir: Directory = noDirectory) {
  const c = v.contract;
  const blocks = c.milestones.map(m => {
    const act = c.status !== 'active' ? '' : [
      m.status === 'open' && v.can.engineer ? form('/v1/works/milestones/progress', 'milestone-progress-' + m.name, hidden('contract', c.id) + hidden('milestone', m.id) + input('progress', 'Progress (%)', `required inputmode="numeric" value="${m.progress}"`) + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Record progress', true) : '',
      m.status === 'open' && v.can.contractor && m.progress >= 100 ? form('/v1/works/milestones/claim', 'milestone-claim-' + m.name, hidden('contract', c.id) + hidden('milestone', m.id), 'Claim completion', true) : '',
      m.status === 'claimed' && v.can.certify ? (m.progressBy === v.personId ? '<small>You recorded the progress; another certifier certifies it.</small>' : v.above.includes(m.id) ? aboveLimitNote : form('/v1/works/milestones/certify', 'milestone-certify-' + m.name, hidden('contract', c.id) + hidden('milestone', m.id) +
        select('decision', 'Decision', [['certify', 'Certify'], ['return', 'Return for rework']]) + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Decide', true)) : ''].join('');
    return `<div data-milestone-block="${e(m.name)}"><h3>${e(m.name)} <small>${m.weight}% · due ${e(m.dueDay)} · ${m.progress}% · ${e(m.status)}</small></h3>${act}</div>`;
  }).join('');
  return drawer({ id: 'contract-milestones-title', title: 'Milestones', subtitle: `${c.number}`, close: contractUrl(c.id), body: signpost(dir, 'The site engineer records progress. At 100% the contractor claims the milestone, and a works certifier who did not record the progress certifies it or returns it.', holdersOf(dir, 'work.order.certify'), 'Certified by') + blocks });
}
function measurementsDrawer(v: ContractView, dir: Directory = noDirectory) {
  const c = v.contract;
  const rows = v.measurements.map(m => [`<span data-measurement="${e(m.number)}:${m.status}">${e(m.number)}</span><br><small>${e(m.day)} · ${e(m.location)}</small>`, `${e(m.itemCode)} · ${m.quantity}${m.certifiedQuantity !== undefined && m.status !== 'recorded' ? ' (certified ' + m.certifiedQuantity + ')' : ''}`, money(m.valueMinor), statusChip(m.status === 'recorded' ? 'pending' : m.status === 'acknowledged' ? 'routed' : m.status === 'rejected' ? 'rejected' : 'verified') + ' ' + e(m.status),
    m.status === 'recorded' && v.can.contractor ? form('/v1/works/measurements/acknowledge', 'measurement-ack-' + m.number, hidden('measurement', m.id), 'Acknowledge', true) : '',
    ['recorded', 'acknowledged'].includes(m.status) && v.can.certify ? (m.recordedBy === v.personId ? '<small>You recorded this.</small>' : v.above.includes(m.id) ? aboveLimitNote : form('/v1/works/measurements/check', 'measurement-check-' + m.number, hidden('measurement', m.id) +
      select('outcome', 'Check-measurement', [['certified', 'Certify'], ['rejected', 'Reject']]) + input('certifiedQuantity', 'Certified quantity (blank = as recorded)', 'inputmode="numeric"') + input('note', 'Note', 'required minlength="5" maxlength="250"'), 'Decide', true)) : '']);
  const record = c.status === 'active' && v.can.engineer ? section('Record a measurement', form('/v1/works/measurements', 'measurement-record', hidden('contract', c.id) + hidden('requestKey', key('mb')) +
    select('itemCode', 'Item', c.items.map(i => [i.code, `${i.code} · ${i.description}`])) + input('day', 'Date measured', `required type="date" max="${e(v.today)}"`) + input('location', 'Location', 'required maxlength="100"') + input('quantity', 'Quantity (in the item’s unit, for example 30)', 'required inputmode="numeric"'), 'Record measurement')) : '';
  return drawer({ id: 'contract-measurements-title', title: 'Measurement book', subtitle: `${c.number}`, close: contractUrl(c.id), body: signpost(dir, `The site engineer records what was measured on site.${v.settings.contractorAcknowledges ? ' The contractor confirms it,' : ''} then a works certifier who did not measure it checks it. Certified quantities can be billed.`, holdersOf(dir, 'work.order.certify'), 'Checked by') + table({ caption: 'Measurements', head: ['Entry', 'Item and quantity', 'Value', 'Status', '', ''], attrs: 'data-measurement-list', numeric: [2], rows, empty: 'No measurements yet.' }) + record });
}
function billsDrawer(v: ContractView, dir: Directory = noDirectory) {
  const c = v.contract;
  const rows = v.bills.map((b: WorksBill) => [`<span data-bill="${e(b.number)}:${b.status}">${e(b.number)}</span><br><small>${e(b.kind)} · ${b.measurementIds.length} measurement(s)</small>`, money(b.grossMinor), money(b.retentionMinor), money(b.netMinor),
    statusChip(b.status === 'recorded' ? 'pending' : b.status === 'approved' || b.status === 'paid' ? 'verified' : 'rejected') + ' ' + e(b.status) + (b.payout?.reference ? `<br><small data-payout-reference>${e(b.payout.reference)} (simulated)</small>` : ''),
    b.status === 'recorded' && v.can.billApprove ? (b.recordedBy === v.personId ? '<small>You recorded this bill.</small>' : v.above.includes(b.id) ? aboveLimitNote : form('/v1/works/bills/decide', 'bill-decide-' + b.number, hidden('bill', b.id) + select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Reject']]) + input('reason', 'Reason', 'required minlength="5" maxlength="250"'), 'Decide', true)) : '',
    ['approved', 'payout_failed'].includes(b.status) && v.can.billRelease ? form('/v1/works/bills/release', 'bill-release-' + b.number, hidden('bill', b.id), b.status === 'payout_failed' ? 'Retry payment' : 'Release payment', true) : '']);
  const record = v.can.billRecord ? section('Record a bill', form('/v1/works/bills', 'bill-record', hidden('contract', c.id) + hidden('requestKey', key('wb')) + select('kind', 'Kind', [['running', 'Running bill (certified measurements, less retention)'], ['final', 'Final bill (retention, after the defect liability period)']]), 'Record bill')) : '';
  return drawer({ id: 'contract-bills-title', title: 'Bills and payment', subtitle: `${c.number} · retention ${v.settings.retentionPercent}% · payment is simulated`, close: contractUrl(c.id),
    body: signpost(dir, `The accountant records a running bill from the certified measurements, holding back ${v.settings.retentionPercent}%. Someone with payment approval who did not record it approves it; then the accountant releases the payment.`, holdersOf(dir, 'contract.payment.approve', [v.personId]), 'Approved by') +
      table({ caption: 'Bills', head: ['Bill', 'Gross', 'Retention', 'Net', 'Status', '', ''], attrs: 'data-bill-list', numeric: [1, 2, 3], rows, empty: 'No bills yet.' }) + record });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
export async function tendersTemplePage(h: H, session: string, name: string, [b, c, d]: (string | undefined)[], dir: Directory = noDirectory): Promise<Routed> {
  const v = await h.tenders.overview(session);
  const main = boardPage(v, name, dir);
  if (!b) return { main };
  if (b === 'new' && !c) return { main, drawer: newTenderDrawer(v) };
  if (b === 'vendors' && c === 'new' && !d) return { main, drawer: newVendorDrawer(v) };
  if (b === 'vendors' && c && !d) { const x = await optional(() => h.tenders.vendor(session, c)); return x ? { main, drawer: vendorDrawer(x, dir) } : null; }
  if (b === 'contracts' && c) {
    const x = await optional(() => h.works.contractView(session, c));
    if (!x) return null;
    const page = contractPage(x, name, dir);
    if (!d) return { main: page };
    if (d === 'lifecycle') return { main: page, drawer: contractLifecycleDrawer(x, dir) };
    if (d === 'amendments') return { main: page, drawer: amendmentsDrawer(x, dir) };
    if (d === 'milestones') return { main: page, drawer: milestonesDrawer(x, dir) };
    if (d === 'measurements') return { main: page, drawer: measurementsDrawer(x, dir) };
    if (d === 'bills' && x.mode === 'temple') return { main: page, drawer: billsDrawer(x, dir) };
    return null;
  }
  const t = await optional(() => h.tenders.detail(session, b));
  if (!t) return null;
  const page = tenderPage(t, name, dir);
  if (!c) return { main: page };
  if (c === 'lifecycle') return { main: page, drawer: lifecycleDrawer(t, dir) };
  if (c === 'bids') return { main: page, drawer: bidsDrawer(t, dir) };
  if (c === 'evaluation') return { main: page, drawer: evaluationDrawer(t, dir) };
  if (c === 'award') return { main: page, drawer: awardDrawer(t, dir) };
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Ministry
function ministryPage(v: MinistryView, people: People = {}) {
  const named = (id: string) => Object.entries(people).flatMap(([role, list]) => list.map(p => ({ p, role }))).find(x => x.p.login === id || x.p.name === id);
  const rows = v.rows.map(x => [`<a data-opens-drawer href="${e(ministryTenderTempleUrl(x.temple.id))}" data-ministry-tender="${e(x.temple.id)}">${e(x.temple.name)}</a>`, e(x.temple.jurisdiction),
    `<span data-ministry-tender-module="${e(x.temple.id)}:${e(x.module)}">${x.module === 'active' ? chip('Active', 'ok') : chip(x.module.replace('_', ' '), 'neutral')}</span>`,
    `<span data-ministry-tenders="${e(x.temple.id)}:${x.tenders}:${x.open}:${x.awarded}">${x.tenders}</span> (${x.open} open, ${x.inEvaluation} in evaluation, ${x.awarded} awarded, ${x.cancelled} cancelled)`,
    money(x.awardedMinor) + (x.lowCompetitionAwards ? '<br>' + chip(x.lowCompetitionAwards + ' with few bids', 'warn') : ''),
    `${x.contractsActive} active · ${x.contractsCompleted} completed${x.variationsOver ? ' · ' + chip(x.variationsOver + ' with large variations', 'warn') : ''}`,
    `<span data-ministry-tender-delayed="${e(x.temple.id)}:${x.delayedMilestones}">${x.delayedMilestones ? chip(String(x.delayedMilestones), 'danger') : '0'}</span>`, money(x.paidMinor)]);
  const modules = v.canPropose || v.canDecide ? section('Switch Tenders and works on or off', table({ caption: 'Tenders module per temple', head: ['Temple', 'State', 'Change'], attrs: 'data-ministry-tender-modules',
    rows: v.rows.map(x => {
      const ch = x.pendingChange;
      const next = x.module === 'active' ? [['suspended', 'Pause (suspend)'], ['retired', 'Retire for good']] : [['active', 'Switch on']];
      const action = ch ? (v.canDecide && ch.proposedBy !== v.personId ? form('/v1/hospitality/module/decide', 'tender-module-approve', hidden('change', ch.id) + hidden('decision', 'approve') + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), `Approve: ${ch.from} → ${ch.to}`)
          : `<span data-module-pending>${e(ch.from)} → ${e(ch.to)} proposed by ${e(named(ch.proposedBy)?.p.name ?? ch.proposedBy)}; a different registry approver decides</span>` +
            ((people['registry-approver'] ?? []).filter(p => p.login !== ch.proposedBy).length ? `<div class="person-grid">${(people['registry-approver'] ?? []).filter(p => p.login !== ch.proposedBy).slice(0, 2).map(p => personCard(p, 'registry-approver', 'Decides')).join('')}</div>` : ''))
        : v.canPropose && ministryCascade() ? form('/v1/hospitality/module/propose', 'tender-module-propose', hidden('temple', x.temple.id) + hidden('module', 'tenders') + select('state', 'Change to', next as [string, string][]) + input('reason', 'Reason', 'minlength="5" maxlength="250" required'), 'Send for approval') : '—';
      return [e(x.temple.name), e(x.module), action];
    }), empty: 'No temples in your scope.' })) : '';
  const missing = [...new Set(v.rows.flatMap(x => x.rulesMissing))].sort((a, b) => Number(a.slice(3)) - Number(b.slice(3)));
  return drawer({ id: 'page-title', title: 'Temple tenders and works', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + v.scope.jurisdiction : ''} · ${v.today} (IST)`, close: '/ministry',
    actions: `<a class="button btn-secondary" data-opens-drawer href="${ministryTenderRulesUrl}${v.scope.jurisdiction ? '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction) : ''}" data-ministry-tender-rules>Rules TW-1 to TW-12</a>`,
    body: `<p class="ministry-lead">Read only: tenders, awards, contracts and payments at the temples in your scope. Open a temple to see each tender and contract. Quotes stay sealed until each opening.</p>` +
      `<p class="note" data-tender-rules-pending="${missing.length}">Rules without a departmental decision in your scope: ${e(missing.join(', ')) || 'none'}. Production use stays blocked until all are decided.</p>` +
      section('Temples', table({ caption: 'Tenders by temple', head: ['Temple', 'District', 'Module', 'Tenders', 'Awarded value', 'Contracts', 'Delayed milestones', 'Paid'], numeric: [7], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-tender-table' })) + modules });
}
function ministryTempleDrawer(t: MinistryTemple) {
  const tenders = t.tenders.map(x => [`<span data-ministry-tender-row="${e(x.code)}:${x.status}">${e(x.title)}</span><br><small>${e(x.number)} · ${e(label(categoryLabels, x.category))}</small>`, statusChip(x.status), money(x.estimateMinor),
    x.bids === null ? '—' : String(x.bids) + (x.lowCompetition ? ' ' + chip('few', 'warn') : ''), x.corrigenda ? String(x.corrigenda) : '0', x.required ? `${x.signatures} of ${x.required}` : '—',
    x.awardMinor !== null ? money(x.awardMinor) + (x.vendor ? '<br><small>' + e(x.vendor) + '</small>' : '') : '—', x.checksum ? `<small>${e(x.checksum.slice(0, 12))}</small>` : '—']);
  const contracts = t.contracts.map(x => [`${e(x.number)}<br><small>${e(x.tenderNumber)}${x.vendor ? ' · ' + e(x.vendor) : ''}</small>`, statusChip(x.status), money(x.originalValueMinor), money(x.valueMinor), `${x.certified} of ${x.milestones}`,
    x.delayed ? chip(String(x.delayed), 'danger') : '0', e(x.originalEndDay) + (x.endDay !== x.originalEndDay ? ' → ' + e(x.endDay) : ''), money(x.paidMinor)]);
  return drawer({ id: 'ministry-tender-temple-title', title: t.temple.name, subtitle: `${templeIdentifier(t.temple)} · ${t.temple.jurisdiction} · read only`, close: ministryTendersUrl,
    body: section('Tenders', table({ caption: 'Tenders', head: ['Tender', 'Status', 'Estimate', 'Bids', 'Corrigenda', 'Signatures', 'Award', 'Report'], attrs: 'data-ministry-tender-tenders', numeric: [2], rows: tenders, empty: 'No tenders.' })) +
      section('Contracts', table({ caption: 'Contracts', head: ['Contract', 'Status', 'Original value', 'Current value', 'Milestones', 'Delayed', 'End date', 'Paid'], attrs: 'data-ministry-tender-contracts', numeric: [2, 3, 7], rows: contracts, empty: 'No contracts.' })) });
}
type ParamSpec = { label: string; type: string; min?: number; max?: number; options?: [string, string][] };
function paramFields(ruleId: string, current: Record<string, unknown>) {
  const rule = tenderRules.find(r => r.id === ruleId)!;
  return Object.entries(rule.parameters as Record<string, ParamSpec>).map(([k, spec]) => {
    const v = current[k];
    if (spec.type === 'int') return input('parameters.' + k, `${spec.label} (${spec.min} to ${spec.max})`, `inputmode="numeric" pattern="\\d{1,10}" value="${e(String(v ?? ''))}"`);
    if (spec.type === 'bool') return select('parameters.' + k, spec.label, [['true', 'Yes'], ['false', 'No']], String(v));
    return select('parameters.' + k, spec.label, spec.options!, String(v));
  }).join('');
}
function ministryRulesDrawer(v: RulesView) {
  const rows = v.rules.map(r => {
    const def = tenderRules.find(x => x.id === r.id)!;
    const proposed = Object.keys(def.parameters).map(k => `${k}: ${JSON.stringify(tenderFormDefaults[k])}`).join('; ');
    return [`<a data-opens-drawer href="${e(ministryTenderRuleUrl(r.id, v.scope.jurisdiction))}" data-rule="${e(r.id)}">${e(r.id)}</a><br><small>${e(def.title)}</small>`, `<small>${e(proposed)}</small>`, `<small>${e(def.rationale)}</small>`, `<small>${e(def.approver)}</small>`,
      `<span data-rule-status="${e(r.id)}:${r.approved ? (r.approved.synthetic ? 'synthetic' : 'approved') : 'pending'}">${r.approved ? (r.approved.synthetic ? chip(`Synthetic fixture v${r.approved.version}`, 'neutral') : chip(`Approved v${r.approved.version}`, 'ok')) : chip('Pending departmental decision', 'warn')}</span>`,
      r.open ? `v${r.open.version} ${e(r.open.status)}` : '—'];
  });
  return drawer({ id: 'rules-title', title: 'Tender rules TW-1 to TW-12', subtitle: `${v.scope.stateScope} · ${v.scope.jurisdiction}`, close: ministryTendersUrl,
    body: '<p class="note">Each value is a proposal until the department issues a decision. Money values are in rupees. A Ministry operator proposes a version, a different reviewer recommends, and a third person with a current authority instrument records the department\'s decision with its order reference, date and issuing authority. Production use of the module stays blocked until every rule is decided.</p>' +
      `<form class="filters filters-inline" method="get" action="${ministryTenderRulesUrl}"><label>District <input name="jurisdiction" value="${e(v.scope.jurisdiction)}" pattern="[a-z0-9\\-]{3,64}"></label><button type="submit" class="btn-secondary">Show</button></form>` +
      table({ caption: 'Rules', head: ['Rule', 'Proposed value (in effect where not decided)', 'Rationale', 'Required approver', 'Status', 'Open version'], attrs: 'data-tender-rules', rows, empty: '' }) });
}
function ministryRuleDrawer(v: RulesView, ruleId: string) {
  const r = v.rules.find(x => x.id === ruleId)!;
  const def = tenderRules.find(x => x.id === ruleId)!;
  const open = r.open;
  const jur = hidden('jurisdiction', v.scope.jurisdiction);
  const propose = !open && v.can.propose ? section('Propose a version', form('/v1/hospitality/rules/propose', 'rule-propose', hidden('rule', ruleId) + jur +
    textarea('text', 'Rule text as the department should approve it', 'minlength="20" maxlength="1200" required', def.rule) + paramFields(ruleId, tenderFormDefaults) + input('reason', 'Why this version', 'minlength="5" maxlength="250" required'), 'Propose version')) : '';
  const review = open?.status === 'proposed' && v.can.review ? section('Review', open.proposedBy === v.personId ? '<p>You proposed this version; a different reviewer reviews it.</p>'
    : form('/v1/hospitality/rules/review', 'rule-review', hidden('version', open.id) + select('recommendation', 'Recommendation', [['approve', 'Recommend approval'], ['reject', 'Recommend rejection']]) + input('note', 'Review note', 'minlength="5" maxlength="500" required'), 'Record review')) : '';
  const decide = open?.status === 'reviewed' && v.can.decide ? section('Record the departmental decision', open.proposedBy === v.personId || open.review?.by === v.personId
    ? '<p>You proposed or reviewed this version; a third person records the decision.</p>'
    : '<p class="note">Enter only a decision the department has actually issued, exactly as in its order.</p>' + form('/v1/hospitality/rules/decide', 'rule-decide', hidden('version', open.id) +
      select('outcome', 'Department decided', [['approved', 'Approved'], ['rejected', 'Rejected']]) + input('orderReference', 'Order reference', 'minlength="3" maxlength="80" required') +
      input('orderDate', 'Order date', 'type="date" required') + input('authority', 'Issuing authority', 'minlength="3" maxlength="120" required') + input('note', 'Note', 'minlength="5" maxlength="500" required'), 'Record decision')) : '';
  const versions = table({ caption: 'Versions', head: ['Version', 'Status', 'Parameters', 'Proposed', 'Review', 'Decision'], attrs: 'data-rule-versions',
    rows: r.versions.map(x => [String(x.version), `<span data-rule-version="${x.version}:${e(x.status)}${x.synthetic ? ':synthetic' : ''}">${e(x.status)}${x.synthetic ? ' (synthetic)' : ''}</span>`, `<small>${e(JSON.stringify(x.parameters))}</small>`, `${e(x.proposedBy)} · ${e(ist(x.proposedAt))}`,
      x.review ? `${e(x.review.by)}: ${e(x.review.recommendation)}` : '—', x.decision ? `${e(x.decision.outcome)} · ${e(x.decision.orderReference)} (${e(x.decision.orderDate)}) · ${e(x.decision.authority)} · recorded by ${e(x.decision.by)}` : '—']), empty: 'No versions yet.' });
  return drawer({ id: 'rule-title', title: `${ruleId} ${def.title}`, subtitle: r.approved ? `Approved version ${r.approved.version}${r.approved.synthetic ? ' (synthetic fixture, local only)' : ''}` : 'Pending departmental decision', close: ministryTenderRulesUrl + '?jurisdiction=' + encodeURIComponent(v.scope.jurisdiction),
    body: `<p><strong>Proposed rule:</strong> ${e(def.rule)}</p><p><strong>Rationale:</strong> ${e(def.rationale)}</p><p><strong>Required approver:</strong> ${e(def.approver)}</p>` + versions + propose + review + decide });
}
export async function tendersMinistryPage(h: H & { rules: PilotRules }, session: string, [b, c]: (string | undefined)[], query: URLSearchParams = new URLSearchParams(), people: People = {}): Promise<Routed> {
  const v = await h.tenders.ministryView(session).catch(error => { if (error instanceof AccessError && error.status === 403) return null; throw error; });
  const main = v ? ministryPage(v, people) : drawer({ id: 'page-title', title: 'Temple tenders and works', subtitle: 'Tender rules', close: '/ministry',
    actions: `<a class="button btn-secondary" data-opens-drawer href="${ministryTenderRulesUrl}" data-ministry-tender-rules>Rules TW-1 to TW-12</a>`,
    body: '<p class="note">Your assignment does not include oversight of temple tenders; you can work on the tender rules.</p>' });
  if (!v && b === 'temples') return null;
  if (!b) return { main };
  if (b === 'temples' && c) return { main, drawer: ministryTempleDrawer(await h.tenders.ministryTemple(session, c)) };
  if (b === 'rules') {
    const rv = await h.rules.overview(session, { jurisdiction: query.get('jurisdiction'), family: 'TW' });
    if (!c) return { main, drawer: ministryRulesDrawer(rv) };
    if (rv.rules.some(r => r.id === c)) return { main, drawer: ministryRuleDrawer(rv, c) };
  }
  return null;
}
export type { TenderSettings, TenderVendor, WorksContract };
void checkbox;
