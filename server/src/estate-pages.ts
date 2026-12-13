import { templeIdentifier } from './temple-profile.ts';
// Module 9 screens: the temple estate page (property register, leases, rent demands and the reconciliation) with right-drawer flows for
// registering a property, proposing a lease, approving or rejecting it, raising a month's demand and recording rent receipts; and the Ministry
// estate page (arrears and reconciliation per temple in scope, temple drill-down drawer without lessee details). Every read and action is
// authorized by src/estate.ts; these pages only decide what to show.
import { AccessError } from './access.ts';
import { drawer, escapeHtml } from './drawer.ts';
import type { Panel } from './drawer.ts';
import type { Estate, Reconciliation } from './estate.ts';
import type { EstateLifecycle } from './estate-lifecycle.ts';
import { bankDrawer, leaseLifecycleSection, propertyLifecycleSection, receiptDrawer, recordDrawer, statementDrawer } from './estate-lifecycle-pages.ts';
import type { EstateRevenue } from './estate-revenue.ts';
import type { EstateRecord } from './hospitality-store.ts';
import { estatePolicy } from './estate-policy.ts';
import { rupees } from './fund-policy.ts';
import { form, hidden, historyList, input, ist, key, select } from './hospitality-view.ts';
import type { Lease, RentDemand } from './hospitality-store.ts';
import { chip, section, table } from './layout.ts';

const e = escapeHtml;
type Routed = { main: Panel; drawer?: Panel } | null;
type Overview = Awaited<ReturnType<Estate['overview']>>;
type PropertyDetail = Awaited<ReturnType<Estate['property']>>;
type LeaseDetail = Awaited<ReturnType<Estate['lease']>>;
type DemandDetail = Awaited<ReturnType<Estate['demand']>>;
type MinistryView = Awaited<ReturnType<Estate['ministryView']>>;
type MinistryTemple = Awaited<ReturnType<Estate['ministryTemple']>>;
type Events = LeaseDetail['events'];

export const estateUrl = '/temple/estate';
export const newPropertyUrl = estateUrl + '/new';
export const propertyUrl = (id: string) => estateUrl + '/properties/' + encodeURIComponent(id);
export const leaseUrl = (id: string) => estateUrl + '/leases/' + encodeURIComponent(id);
export const demandUrl = (id: string) => estateUrl + '/demands/' + encodeURIComponent(id);
export const estateRecordUrl = (id: string) => estateUrl + '/records/' + encodeURIComponent(id);
export const receiptUrl = (id: string) => estateUrl + '/receipts/' + encodeURIComponent(id);
export const estateBankUrl = estateUrl + '/bank';
export const statementUrl = (id: string) => estateBankUrl + '/' + encodeURIComponent(id);
export const estateExportsUrl = estateBankUrl;
export const ministryEstateUrl = '/ministry/estate';
export const ministryEstateTempleUrl = (id: string) => ministryEstateUrl + '/temples/' + encodeURIComponent(id);

const r = (minor: number) => rupees(minor);
const kindLabel = (k: string) => estatePolicy.kinds.find(([x]) => x === k)?.[1] ?? k;
const modeLabel = (m: string) => estatePolicy.receiptModes.find(([x]) => x === m)?.[1] ?? m;
const leaseChip = (s: Lease['status']) => s === 'active' ? chip('Active', 'ok') : s === 'proposed' ? chip('Proposed, awaiting approval', 'warn') : chip('Rejected', 'neutral');
const demandChip = (d: Pick<RentDemand, 'status'> & { overdue?: boolean; daysPastDue?: number }) => (d.status === 'paid' ? chip('Paid', 'ok') : d.status === 'part_paid' ? chip('Part paid', 'warn') : chip('Open', 'neutral'))
  + (d.overdue ? ' ' + chip(`Overdue ${d.daysPastDue} day${d.daysPastDue === 1 ? '' : 's'}`, 'danger') : '');
const pendingNote = (pending: { id: string; rule: string }[]) => `<details class="note" data-estate-pending><summary>Demo defaults awaiting departmental confirmation (${pending.map(p => p.id).join(', ')})</summary><ul>${
  pending.map(p => `<li><strong>${e(p.id)}</strong> ${e(p.rule)}</li>`).join('')}</ul></details>`;
const outOfScope = '<p class="note" data-estate-out-of-scope>Not built: live payment collection, a live bank feed, registration of deeds with the sub-registrar and court filing. Auctions, deeds, deposits, revisions, SAMPLE late fees and taxes, notices, encroachments and mock bank reconciliation are recorded here with synthetic data; rates are provisional (LR-9 to LR-18).</p>';
function trail(events: Events) {
  if (!events) return '';
  return section('Audit trail (allowed and refused)', table({ caption: 'Evidence events', head: ['#', 'Action', 'Outcome'], numeric: [0], attrs: 'data-estate-events',
    rows: events.map(x => [String(x.seq), `${e(x.action)}<br><small>${e(x.actor)} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
      x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
}
function reconciliationPanel(rec: Reconciliation, attr: string) {
  const ageing = rec.ageing.map(a => `${e(a.label)}: ${r(a.amountMinor)} (${a.demands})`).join(' · ');
  return `<dl ${attr}="${rec.demandedMinor}|${rec.receivedMinor}|${rec.outstandingMinor}|${rec.overdueMinor}|${rec.reconciled ? 'reconciled' : 'exceptions'}">` +
    `<dt>Demanded</dt><dd>${r(rec.demandedMinor)} (${rec.demands} demand${rec.demands === 1 ? '' : 's'})</dd><dt>Received</dt><dd>${r(rec.receivedMinor)} (${rec.receipts} receipt${rec.receipts === 1 ? '' : 's'})</dd>` +
    `<dt>Outstanding</dt><dd>${r(rec.outstandingMinor)}</dd><dt>Overdue</dt><dd>${rec.overdueMinor ? chip(r(rec.overdueMinor), 'danger') : r(0)} · ${rec.overdueDemands} demand${rec.overdueDemands === 1 ? '' : 's'}${rec.oldestDaysPastDue ? ` · oldest ${rec.oldestDaysPastDue} days` : ''}</dd>` +
    `<dt>Ageing</dt><dd>${ageing}</dd><dt>Journal (demo codes, FX-1)</dt><dd>receivable ${r(rec.books.receivableMinor)} · income ${r(rec.books.incomeMinor)} · cash and bank ${r(rec.books.cashAndBankMinor)}</dd>` +
    `<dt>Reconciliation</dt><dd>${rec.reconciled ? chip('Demands, receipts and journal agree', 'ok') : chip(rec.exceptions.length + ' exception(s)', 'danger')}</dd></dl>` +
    (rec.exceptions.length ? table({ caption: 'Reconciliation exceptions', head: ['Kind', 'Record', 'Detail'], attrs: 'data-estate-exceptions', rows: rec.exceptions.map(x => [e(x.kind), e(x.ref), e(x.detail)]), empty: '' }) : '');
}

function templePage(v: Overview, templeName: string) {
  const properties = table({ caption: 'Property register', head: ['Property', 'Kind', 'Reference', 'Location', 'Status'], attrs: 'data-properties',
    rows: v.properties.map(p => [`<a data-opens-drawer href="${e(propertyUrl(p.id))}" data-property="${e(p.number)}">${e(p.number)}</a><br><small>${e(p.name)}</small>`, e(kindLabel(p.kind)), e(p.reference), e(p.location),
      `<span data-property-status="${e(p.number)}:${p.status}">${p.status === 'leased' ? chip('Leased', 'ok') : chip('Vacant', 'neutral')}</span>`]), empty: 'No property registered yet.' });
  const leases = table({ caption: 'Leases', head: ['Lease', 'Property', 'Lessee', 'Monthly rent', 'Term', 'Status'], numeric: [3], attrs: 'data-leases',
    rows: v.leases.map(l => [`<a data-opens-drawer href="${e(leaseUrl(l.id))}" data-lease="${e(l.number)}">${e(l.number)}</a>`, `${e(l.propertyNumber)}<br><small>${e(l.propertyName)}</small>`, e(l.lessee.name),
      r(l.rentMinor), `${e(l.startMonth)} to ${e(l.endMonth)}`, `<span data-lease-status="${e(l.number)}:${l.status}">${leaseChip(l.status)}</span>`]), empty: 'No leases yet.' });
  const demands = table({ caption: 'Rent demands', head: ['Demand', 'Lease', 'Period', 'Due', 'Demanded', 'Received', 'Outstanding', 'Status'], numeric: [4, 5, 6], attrs: 'data-demands',
    rows: v.demands.map(d => [`<a data-opens-drawer href="${e(demandUrl(d.id))}" data-demand="${e(d.number)}">${e(d.number)}</a>`, e(d.leaseNumber), e(d.period), e(d.dueOn), r(d.amountMinor), r(d.receivedMinor),
      r(d.outstandingMinor), `<span data-demand-status="${e(d.number)}:${d.status}${d.overdue ? ':overdue' : ''}">${demandChip(d)}</span>`]), empty: 'No demands raised yet.' });
  return drawer({ id: 'page-title', title: 'Temple property and leases', subtitle: `${templeName} · ${v.today} (IST)`, close: '/temple', back: '/temple', backLabel: 'Overview',
    actions: (v.can.register ? `<a class="button" data-opens-drawer href="${newPropertyUrl}" data-new-property>Register a property</a>` : '') + (v.can.receipt ? ` <a class="button secondary" data-opens-drawer href="${estateBankUrl}" data-estate-bank>Bank and exports</a>` : ''),
    body: section('Rent reconciliation', reconciliationPanel(v.reconciliation, 'data-estate-reconciliation')) +
      `<details class="note"><summary>Lease approvals and rent receipts</summary><p>Temple-owned property keeps a permanent number. The estate clerk proposes a lease and a different authorised approver activates it. Each month's rent is demanded once; receipts are recorded against the demand, part payments included, and never exceed what is outstanding. Every step and every refusal is recorded.</p></details>` +
      pendingNote(v.pending) + outOfScope +
      section('Property register', properties) + section('Leases', leases) + section('Rent demands', demands, { id: 'demands' }) });
}
function newPropertyDrawer(v: Overview) {
  const body = v.can.register ? form('/v1/estate/properties', 'property-register', hidden('requestKey', key('prp')) +
      input('reference', 'Temple property reference (survey, khata or door number)', 'required maxlength="40" spellcheck="false"') + input('name', 'Name', 'required minlength="3" maxlength="80"') +
      select('kind', 'Kind', estatePolicy.kinds) + input('location', 'Location', 'required minlength="3" maxlength="160"') + input('areaSqm', 'Area in square metres (optional)', 'inputmode="numeric" pattern="\\d{1,7}"') +
      '<p class="consequence">The property gets a permanent number that is never reused. Its reference must be unique in this temple.</p>', 'Register property')
    : '<p>Property is registered by the estate clerk.</p>';
  return drawer({ id: 'property-new-title', title: 'Register a property', subtitle: 'Temple-owned property', close: estateUrl, body });
}
function propertyDrawer(d: PropertyDetail, records: EstateRecord[] = []) {
  const p = d.property;
  const month = d.today.slice(0, 7);
  const proposeForm = d.can.propose ? form('/v1/estate/leases', 'lease-propose', hidden('property', p.id) + hidden('requestKey', key('lse')) +
      input('lesseeName', 'Lessee name', 'required minlength="3" maxlength="100"') + select('lesseeKind', 'Lessee is', [['individual', 'An individual'], ['organisation', 'An organisation']]) +
      input('lesseePhone', 'Lessee mobile (optional, 10 digits)', 'inputmode="numeric" pattern="[6-9]\\d{9}"') + input('purpose', 'Use of the property', 'required minlength="3" maxlength="120"') +
      input('rent', 'Agreed monthly rent (₹)', 'required inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"') + input('startMonth', 'First month of the term', `required type="month" value="${e(month)}"`) +
      input('termMonths', 'Term in months', 'required inputmode="numeric" pattern="\\d{1,2}" value="11"') + input('dueDay', 'Rent due on day of the month (1 to 28)', `inputmode="numeric" pattern="\\d{1,2}" value="${estatePolicy.dueDay.default}"`) +
      '<p class="consequence">The lease stays proposed until a different authorised approver activates it. No demand can be raised before that.</p>', 'Propose lease')
    : '';
  const leases = table({ caption: 'Leases of this property', head: ['Lease', 'Lessee', 'Rent', 'Term', 'Status'], numeric: [2], attrs: 'data-property-leases',
    rows: d.leases.map(l => [`<a data-opens-drawer href="${e(leaseUrl(l.id))}" data-lease="${e(l.number)}">${e(l.number)}</a>`, e(l.lessee.name), r(l.rentMinor), `${e(l.startMonth)} to ${e(l.endMonth)}`, leaseChip(l.status)]), empty: 'Never leased.' });
  return drawer({ id: 'property-title', title: p.number, subtitle: `${p.name} · ${kindLabel(p.kind)}`, close: estateUrl,
    body: `<dl data-property-detail="${e(p.number)}:${p.status}"><dt>Property number</dt><dd>${e(p.number)} (permanent)</dd><dt>Temple reference</dt><dd>${e(p.reference)}</dd><dt>Location</dt><dd>${e(p.location)}</dd>` +
      (p.areaSqm ? `<dt>Area</dt><dd>${p.areaSqm} m²</dd>` : '') + `<dt>Status</dt><dd>${p.status === 'leased' ? chip('Leased', 'ok') : chip('Vacant', 'neutral')}</dd><dt>Registered</dt><dd>${e(p.registeredBy)} · ${e(ist(p.registeredAt))}</dd></dl>` +
      section('Leases', leases + (proposeForm ? `<h3>Propose a lease</h3>${proposeForm}` : '')) + propertyLifecycleSection(p, records, d.can) + trail(d.events) + `<h3>History</h3>${historyList(p.history)}` });
}
function leaseDrawer(d: LeaseDetail, records: EstateRecord[] = []) {
  const l = d.lease;
  const schedule = table({ caption: 'Due schedule', head: ['Period', 'Due on', 'Demand', 'Outstanding'], numeric: [3], attrs: 'data-lease-schedule',
    rows: d.schedule.map(s => [e(s.period), e(s.dueOn), s.demand ? `<a data-opens-drawer href="${e(demandUrl(s.demand.id))}" data-schedule-demand="${e(s.period)}">${e(s.demand.number)}</a> ${demandChip(s.demand)}` : s.raisable ? chip('Not yet raised', 'warn') : '—',
      s.demand ? r(s.demand.outstandingMinor) : '']), empty: '' });
  const raisable = d.schedule.filter(s => s.raisable);
  const demandForm = d.can.demand ? (raisable.length ? form('/v1/estate/demands', 'demand-raise', hidden('lease', l.id) + hidden('requestKey', key('dmd')) +
      select('period', 'Period', raisable.map(s => [s.period, `${s.period} (due ${s.dueOn}) · ${r(l.rentMinor)}`] as [string, string])) +
      '<p class="consequence">One demand per month of the term, for the agreed rent. It is posted to the journal as rent receivable.</p>', 'Raise demand')
    : '<p>Every month that has begun already has its demand.</p>') : '';
  const decision = l.status === 'proposed' ? (d.can.decide
    ? section('Decision', form('/v1/estate/leases/decide', 'lease-approve', hidden('lease', l.id) + hidden('decision', 'approve') + input('reason', 'Approval note', 'required minlength="5" maxlength="250"') +
        '<p class="consequence">Activates the lease under your authority instrument; the property becomes leased.</p>', 'Approve and activate') +
      form('/v1/estate/leases/decide', 'lease-reject', hidden('lease', l.id) + hidden('decision', 'reject') + input('reason', 'Reason for rejecting', 'required minlength="5" maxlength="250"'), 'Reject', true))
    : d.can.decideHeld ? section('Decision', '<p data-decide-blocked>You proposed this lease; a different authorised approver must decide it.</p>') : '') : '';
  const receipts = table({ caption: 'Receipts on this lease', head: ['Receipt', 'Demand', 'Amount', 'Mode', 'Received on'], numeric: [2], attrs: 'data-lease-receipts',
    rows: d.receipts.map(x => [`<a data-opens-drawer href="${e(receiptUrl(x.id))}" data-receipt="${e(x.number)}">${e(x.number)}</a>`, e(x.demandNumber), r(x.amountMinor), e(modeLabel(x.mode)), e(x.receivedOn)]), empty: 'No receipts yet.' });
  return drawer({ id: 'lease-title', title: 'Lease ' + l.number, subtitle: `${l.propertyNumber} · ${l.propertyName}`, close: estateUrl,
    body: `<dl data-lease-detail="${e(l.number)}:${l.status}"><dt>Status</dt><dd>${leaseChip(l.status)}</dd><dt>Property</dt><dd><a data-opens-drawer href="${e(propertyUrl(l.propertyId))}">${e(l.propertyNumber)}</a> · ${e(l.propertyReference)}</dd>` +
      `<dt>Lessee</dt><dd>${e(l.lessee.name)} (${e(l.lessee.kind)})${l.lessee.phone ? ' · ' + e(l.lessee.phone) : ''}</dd><dt>Use</dt><dd>${e(l.purpose)}</dd><dt>Monthly rent</dt><dd>${r(l.rentMinor)}</dd>` +
      `<dt>Term</dt><dd>${e(l.startMonth)} to ${e(l.endMonth)} (${l.termMonths} months) · due on day ${l.dueDay}</dd><dt>Proposed</dt><dd>${e(l.proposedBy)} (${e(l.proposedRole)}) · ${e(ist(l.proposedAt))}</dd>` +
      (l.decision ? `<dt>Decision</dt><dd data-lease-decision="${e(l.decision.by)}:${l.decision.outcome}">${e(l.decision.outcome)} by ${e(l.decision.by)} (${e(l.decision.role)}) · ${e(ist(l.decision.at))} · ${e(l.decision.reason)}${l.decision.authorityReference ? ` · authority ${e(l.decision.authorityReference)}` : ''}</dd>` : '') + `</dl>` +
      decision + (l.status === 'active' ? section('Rent', reconciliationPanel(d.reconciliation, 'data-lease-reconciliation') + schedule + (demandForm ? `<h3>Raise a demand</h3>${demandForm}` : '') + receipts) : '') + (l.status === 'active' || l.status === 'closed' ? leaseLifecycleSection(l, records, d.can) : '') +
      trail(d.events) + `<h3>History</h3>${historyList(l.history)}` });
}
function demandDrawer(d: DemandDetail) {
  const x = d.demand;
  const lease = d.lease
    ? `<a data-opens-drawer href="${e(leaseUrl(x.leaseId))}">${e(x.leaseNumber)}</a> · ${e(d.lease.lessee.name)}`
    : `${e(x.leaseNumber)} <span class="note">Lease details unavailable. Check the lease register before recording a receipt.</span>`;
  const receiptForm = d.can.receipt ? form('/v1/estate/receipts', 'receipt-record', hidden('demand', x.id) + hidden('requestKey', key('rrc')) +
      input('amount', `Amount received (₹, up to ${r(x.outstandingMinor)})`, `required inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?" value="${(x.outstandingMinor / 100).toFixed(2)}"`) +
      select('mode', 'Mode', estatePolicy.receiptModes) + input('reference', 'UPI, bank or cheque reference (not for cash)', 'maxlength="64" spellcheck="false"') +
      input('receivedOn', 'Received on', `type="date" max="${e(d.today)}" value="${e(d.today)}"`) +
      '<p class="consequence">Recorded manually (synthetic in this demo); no payment is collected. A part payment leaves the rest outstanding; more than the outstanding amount is refused.</p>', 'Record receipt')
    : x.status === 'paid' ? '<p>This demand is fully received.</p>' : '';
  const receipts = table({ caption: 'Receipts', head: ['Receipt', 'Amount', 'Mode', 'Received on', 'Outstanding after'], numeric: [1, 4], attrs: 'data-demand-receipts',
    rows: d.receipts.map(y => [`${e(y.number)}<br><small>${e(y.recordedBy)} · ${e(ist(y.recordedAt))} · ${e(y.source)}</small>`, r(y.amountMinor), `${e(modeLabel(y.mode))}${y.reference ? `<br><small>${e(y.reference)}</small>` : ''}`, e(y.receivedOn), r(y.outstandingAfterMinor)]),
    empty: 'Nothing received yet.' });
  return drawer({ id: 'demand-title', title: 'Demand ' + x.number, subtitle: `${x.leaseNumber} · ${x.period}`, close: estateUrl,
    body: `<dl data-demand-detail="${e(x.number)}:${x.status}:${x.receivedMinor}:${x.outstandingMinor}${x.overdue ? ':overdue' : ''}"><dt>Status</dt><dd>${demandChip(x)}</dd>` +
      `<dt>Lease</dt><dd>${lease}</dd><dt>Period</dt><dd>${e(x.period)}, due ${e(x.dueOn)}</dd>` +
      `<dt>Demanded</dt><dd>${r(x.amountMinor)}</dd><dt>Received</dt><dd>${r(x.receivedMinor)}</dd><dt>Outstanding</dt><dd>${r(x.outstandingMinor)}</dd><dt>Raised</dt><dd>${e(x.raisedBy)} · ${e(ist(x.raisedAt))}</dd></dl>` +
      section('Receipts', receipts + (receiptForm ? `<h3>Record a receipt</h3>${receiptForm}` : '')) + trail(d.events) });
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
type EstateServices = { estate: Estate; estateLifecycle: EstateLifecycle; estateRevenue: EstateRevenue };
export async function estateTemplePage(h: EstateServices, session: string, name: string, [b, c]: (string | undefined)[]): Promise<Routed> {
  const estate = h.estate;
  const v = await estate.overview(session);
  const main = templePage(v, name);
  if (!b) return { main };
  if (b === 'new' && !c) return { main, drawer: newPropertyDrawer(v) };
  if (b === 'properties' && c) { const d = await optional(() => estate.property(session, c)); return d ? { main, drawer: propertyDrawer(d, await h.estateLifecycle.forProperty(d.property.institution, d.property.id)) } : null; }
  if (b === 'leases' && c) { const d = await optional(() => estate.lease(session, c)); return d ? { main, drawer: leaseDrawer(d, await h.estateLifecycle.forLease(d.lease.institution, d.lease.id)) } : null; }
  if (b === 'records' && c) { const d = await optional(() => h.estateLifecycle.record(session, c)); return d ? { main, drawer: recordDrawer(d, estateUrl) } : null; }
  if (b === 'receipts' && c) { const d = await optional(() => h.estateRevenue.receipt(session, c)); return d ? { main, drawer: receiptDrawer(d) } : null; }
  if (b === 'bank' && !c) { const d = await optional(() => h.estateRevenue.statements(session)); return d ? { main, drawer: bankDrawer(d) } : null; }
  if (b === 'bank' && c) { const d = await optional(() => h.estateRevenue.statement(session, c)); return d ? { main, drawer: statementDrawer(d) } : null; }
  if (b === 'demands' && c) { const d = await optional(() => estate.demand(session, c)); return d ? { main, drawer: demandDrawer(d) } : null; }
  return null;
}

function ministryPage(v: MinistryView) {
  const rows = v.rows.map(x => [`<a data-opens-drawer href="${e(ministryEstateTempleUrl(x.temple.id))}" data-ministry-estate="${e(x.temple.id)}">${e(x.temple.name)}</a>`, e(x.temple.jurisdiction), String(x.properties),
    String(x.activeLeases), r(x.demandedMinor), r(x.receivedMinor), `<span data-ministry-outstanding="${e(x.temple.id)}:${x.outstandingMinor}">${r(x.outstandingMinor)}</span>`,
    `<span data-ministry-overdue="${e(x.temple.id)}:${x.overdueMinor}">${x.overdueMinor ? chip(r(x.overdueMinor), 'danger') : r(0)}</span>`, x.oldestDaysPastDue ? String(x.oldestDaysPastDue) : '—',
    `<span data-ministry-reconciled="${e(x.temple.id)}:${x.reconciled}">${x.reconciled ? chip('Reconciled', 'ok') : chip(x.exceptions + ' exception(s)', 'danger')}</span>`]);
  return drawer({ id: 'page-title', title: 'Temple property and lease revenue', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + v.scope.jurisdiction : ''} · ${v.today} (IST)`, close: '/ministry',
    body: `<p class="note">Rent demanded, received, outstanding and overdue, and whether demands, receipts and the journal agree, for the temples in your scope only. Lessee names, phone numbers and receipt references stay with each temple.</p>` + pendingNote(v.pending) +
      section('Temples', table({ caption: 'Lease revenue by temple', head: ['Temple', 'District', 'Properties', 'Active leases', 'Demanded', 'Received', 'Outstanding', 'Overdue', 'Oldest days overdue', 'Reconciliation'],
        numeric: [2, 3, 4, 5, 6, 7, 8], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-estate-table' })) });
}
function ministryTempleDrawer(t: MinistryTemple) {
  const leases = table({ caption: 'Leases', head: ['Lease', 'Property', 'Rent', 'Term', 'Demanded', 'Received', 'Outstanding', 'Overdue', 'Status'], numeric: [2, 4, 5, 6, 7], attrs: 'data-ministry-temple-leases',
    rows: t.leases.map(l => [e(l.number), e(l.propertyNumber), r(l.rentMinor), `${e(l.startMonth)} to ${e(l.endMonth)}`, r(l.demandedMinor), r(l.receivedMinor), r(l.outstandingMinor),
      `<span data-ministry-lease-overdue="${e(l.number)}:${l.overdueMinor}">${l.overdueMinor ? chip(`${r(l.overdueMinor)} · ${l.oldestDaysPastDue} days`, 'danger') : r(0)}</span>`, leaseChip(l.status)]), empty: 'No leases.' });
  const ageing = table({ caption: 'Arrears by age', head: ['Days past due', 'Amount', 'Demands'], numeric: [1, 2], attrs: 'data-ministry-temple-ageing',
    rows: t.ageing.map(a => [e(a.label), r(a.amountMinor), String(a.demands)]), empty: '' });
  return drawer({ id: 'ministry-temple-title', title: t.temple.name, subtitle: `${templeIdentifier(t.temple)} · ${t.temple.jurisdiction}`, close: ministryEstateUrl,
    body: `<p data-ministry-temple-summary="${t.summary.properties}|${t.summary.activeLeases}|${t.summary.outstandingMinor}|${t.summary.overdueMinor}|${t.summary.reconciled}">${t.summary.properties} properties · ${t.summary.activeLeases} active leases · ${r(t.summary.outstandingMinor)} outstanding, of which ${r(t.summary.overdueMinor)} overdue · ${t.summary.reconciled ? 'reconciled' : t.summary.exceptions + ' reconciliation exception(s)'}</p>` +
      section('Arrears', ageing) + section('Leases (no lessee details)', leases) +
      section('Journal (demo account codes, FX-1)', `<p>Receivable ${r(t.books.receivableMinor)} · income ${r(t.books.incomeMinor)} · cash and bank ${r(t.books.cashAndBankMinor)}</p>`) +
      (t.exceptions.length ? section('Reconciliation exceptions', `<ul>${t.exceptions.map(x => `<li>${e(x.kind)} · ${e(x.ref)}</li>`).join('')}</ul>`) : '') });
}
export async function estateMinistryPage(estate: Estate, session: string, [b, c]: (string | undefined)[]): Promise<Routed> {
  const v = await estate.ministryView(session);
  const main = ministryPage(v);
  if (!b) return { main };
  if (b === 'temples' && c) return { main, drawer: ministryTempleDrawer(await estate.ministryTemple(session, c)) };
  return null;
}
