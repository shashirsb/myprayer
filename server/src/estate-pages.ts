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
import type { RecordDecision } from './estate-desk.ts';
import { dayLabel, longDay, actionWords, alwaysShown, decisionCard, demandSummary, estateDesk, estateRoles, leaseWaiting, monthLabel, nameOf, peopleCards } from './estate-desk.ts';
import type { People } from './eticket-path.ts';
import { districtName } from './district-name.ts';

const e = escapeHtml;
// Drawer sections stay in one scroll, summary first, rather than behind the drawer tab bar (which would hide the form the
// summary points to). Same markup and data attributes; only the wrapper element differs.
const sec = (title: string, body: string, options?: Parameters<typeof section>[2]) => alwaysShown(section(title, body, options));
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
const pendingNote = (pending: { id: string; rule: string }[]) => `<details class="note" data-estate-pending><summary>${pending.length} pilot rule${pending.length === 1 ? '' : 's'} not yet confirmed by the department</summary><ul>${
  pending.map(p => `<li><strong>${e(p.id)}</strong> ${e(p.rule)}</li>`).join('')}</ul></details>`;
function trail(events: Events, people: People = {}) {
  if (!events) return '';
  return sec('Audit trail: who did what, including refused attempts', table({ caption: 'Evidence events', head: ['#', 'What happened', 'Outcome'], numeric: [0], attrs: 'data-estate-events',
    rows: events.map(x => [String(x.seq), `${e(actionWords(x.action))}<br><small>${e(nameOf(people, x.actor))} · ${e(ist(typeof x.at === 'string' ? x.at : new Date(x.at).toISOString()))}</small>`,
      x.outcome === 'allowed' ? `<span data-event-outcome="${e(x.action)}:allowed">${chip('allowed', 'ok')}</span>` : `<span data-event-outcome="${e(x.action)}:refused:${e(x.reason ?? '')}">${chip('refused: ' + (x.reason ?? ''), 'danger')}</span>`]), empty: 'No events.' }));
}
function reconciliationPanel(rec: Reconciliation, attr: string) {
  const ageing = rec.ageing.map(a => `${e(a.label)}: ${r(a.amountMinor)} (${a.demands})`).join(' · ');
  return `<dl ${attr}="${rec.demandedMinor}|${rec.receivedMinor}|${rec.outstandingMinor}|${rec.overdueMinor}|${rec.reconciled ? 'reconciled' : 'exceptions'}">` +
    `<dt>Rent asked for</dt><dd>${r(rec.demandedMinor)} (${rec.demands} month${rec.demands === 1 ? '' : 's'})</dd><dt>Paid</dt><dd>${r(rec.receivedMinor)} (${rec.receipts} payment${rec.receipts === 1 ? '' : 's'})</dd>` +
    `<dt>Still to collect</dt><dd>${r(rec.outstandingMinor)}</dd><dt>Late</dt><dd>${rec.overdueMinor ? chip(r(rec.overdueMinor), 'danger') : r(0)} · ${rec.overdueDemands} month${rec.overdueDemands === 1 ? '' : 's'}${rec.oldestDaysPastDue ? ` · oldest ${rec.oldestDaysPastDue} days` : ''}</dd>` +
    `<dt>How late</dt><dd>${ageing}</dd><dt>Accounts journal</dt><dd>receivable ${r(rec.books.receivableMinor)} · income ${r(rec.books.incomeMinor)} · cash and bank ${r(rec.books.cashAndBankMinor)}</dd>` +
    `<dt>Reconciliation</dt><dd>${rec.reconciled ? chip('Yes, rent, payments and accounts agree', 'ok') : chip(rec.exceptions.length + ' exception(s)', 'danger')}</dd></dl>` +
    (rec.exceptions.length ? table({ caption: 'Reconciliation exceptions', head: ['Kind', 'Record', 'Detail'], attrs: 'data-estate-exceptions', rows: rec.exceptions.map(x => [e(x.kind), e(x.ref), e(x.detail)]), empty: '' }) : '');
}

let closeUrl = '/temple/estate';
const withClose = <T,>(url: string, build: () => T): T => { closeUrl = url; try { return build(); } finally { closeUrl = '/temple/estate'; } };
type View = 'today' | 'properties' | 'leases' | 'rent';
const viewUrl: Record<View, string> = { today: estateUrl, properties: estateUrl + '/properties', leases: estateUrl + '/leases', rent: estateUrl + '/rent' };
const viewTitle: Record<View, string> = { today: 'Property today', properties: 'Properties', leases: 'Leases', rent: 'Rent and payments' };
const tile = (label: string, value: string, note: string, href: string) => `<a class="pa-tile am-tile" href="${e(href)}"><small>${e(label)}</small><b>${e(value)}</b><span>${e(note)}</span></a>`;
function templePage(v: Overview, templeName: string, people: People, view: View = 'today', decisions: RecordDecision[] = []) {
  const today = longDay(v.today);
  // The full register, in plain words: names first, months as "October 2026", the permanent numbers kept small beside them.
  const properties = table({ caption: 'Every property', head: ['Property', 'Kind', 'Where', 'Now'], attrs: 'data-properties',
    rows: v.properties.map(p => [`<a data-opens-drawer href="${e(propertyUrl(p.id))}" data-property="${e(p.number)}">${e(p.name)}</a><br><small>${e(p.number)} · ${e(p.reference)}</small>`, e(kindLabel(p.kind)), e(p.location),
      `<span data-property-status="${e(p.number)}:${p.status}">${p.status === 'leased' ? chip('Let', 'ok') : chip('Empty', 'neutral')}</span>`]), empty: 'No property registered yet.' });
  const leases = table({ caption: 'Every lease', head: ['Tenant', 'Property', 'Rent a month', 'From – to', 'Now'], numeric: [2], attrs: 'data-leases',
    rows: v.leases.map(l => [`<a data-opens-drawer href="${e(leaseUrl(l.id))}" data-lease="${e(l.number)}">${e(l.lessee.name)}</a><br><small>${e(l.number)}</small>`, e(l.propertyName),
      r(l.rentMinor), `${e(monthLabel(l.startMonth))} – ${e(monthLabel(l.endMonth))}`, `<span data-lease-status="${e(l.number)}:${l.status}">${leaseChip(l.status)}</span>`]), empty: 'No leases yet.' });
  const tenant = new Map(v.leases.map(l => [l.number, l.lessee.name]));
  const demands = table({ caption: 'Every month of rent', head: ['Month', 'Tenant', 'Due', 'Rent', 'Paid', 'Still owed', 'Now'], numeric: [3, 4, 5], attrs: 'data-demands',
    rows: v.demands.map(d => [`<a data-opens-drawer href="${e(demandUrl(d.id))}" data-demand="${e(d.number)}">${e(monthLabel(d.period))}</a><br><small>${e(d.number)}</small>`, e(tenant.get(d.leaseNumber) ?? d.leaseNumber), e(dayLabel(d.dueOn)), r(d.amountMinor), r(d.receivedMinor),
      r(d.outstandingMinor), `<span data-demand-status="${e(d.number)}:${d.status}${d.overdue ? ':overdue' : ''}">${demandChip(d)}</span>`]), empty: 'No rent raised yet.' });
  const owed = v.demands.reduce((n, d) => n + d.outstandingMinor, 0), lateCount = v.demands.filter(d => d.overdue && d.outstandingMinor > 0).length;
  const empty = (text: string, action: string) => `<p class="pa-none">${e(text)}</p>${action}`;
  const registerBtn = v.can.register ? `<a class="button" data-opens-drawer href="${newPropertyUrl}" data-new-property>Register a property</a>` : '';
  const tiles = `<div class="pa-tiles">${tile('Properties', String(v.properties.length), `${v.properties.filter(p => p.status === 'leased').length} let`, viewUrl.properties)}${tile('Leases', String(v.leases.length),
    `${v.leases.filter(l => l.status === 'proposed').length} waiting for a decision`, viewUrl.leases)}${tile('Rent owed', r(owed), lateCount ? `${lateCount} late` : 'none late', viewUrl.rent)}${tile('Books agree', v.reconciliation.reconciled ? 'Yes' : 'No',
    v.reconciliation.reconciled ? 'rent, payments, accounts' : `${v.reconciliation.exceptions.length} exception(s)`, viewUrl.rent + '#books')}</div>`;
  const nav = `<nav class="pa-actions" aria-label="Property and leases pages">${(Object.keys(viewUrl) as View[]).map(k => `<a class="button${k === view ? '' : ' btn-secondary'}" href="${e(viewUrl[k])}">${e(viewTitle[k])}</a>`).join('')}</nav>`;
  const body = view === 'today'
    ? tiles + estateDesk(v, people, { personId: v.personId }, { lease: leaseUrl, demand: demandUrl, property: propertyUrl }, '', decisions)
    : view === 'properties' ? nav + `<div class="pa-card">${v.properties.length ? sec('Properties', properties) : empty('No property is registered yet. Start with the shop, hall or land the temple lets.', registerBtn)}</div>`
    : view === 'leases' ? nav + `<div class="pa-card">${v.leases.length ? sec('Leases', leases) : empty('No lease yet. Open a property and propose a lease to a tenant.', `<a class="button" href="${viewUrl.properties}">Properties</a>`)}</div>`
    : nav + `<div class="pa-card">${v.demands.length ? sec('Rent', demands, { id: 'demands' }) : empty('No rent has been raised yet. Rent is raised from an approved lease, one month at a time.', `<a class="button" href="${viewUrl.leases}">Leases</a>`)}</div>` +
      `<div class="pa-card" id="books">${sec('Do the books agree?', reconciliationPanel(v.reconciliation, 'data-estate-reconciliation'))}</div>` + pendingNote(v.pending);
  return drawer({ id: 'page-title', title: viewTitle[view], subtitle: `${templeName} · ${today}`, close: '/temple', back: '/temple', backLabel: 'Overview',
    actions: (view === 'properties' || view === 'today' ? registerBtn : '') + (v.can.receipt ? ` <a class="button secondary" data-opens-drawer href="${estateBankUrl}" data-estate-bank>Bank and exports</a>` : ''),
    body: `<div class="pa-page" data-estate-view="${view}">${body}</div>` });
}
function newPropertyDrawer(v: Overview) {
  const body = v.can.register ? form('/v1/estate/properties', 'property-register', hidden('requestKey', key('prp')) +
      input('reference', 'Temple property reference (survey, khata or door number)', 'required maxlength="40" spellcheck="false"') + input('name', 'Name', 'required minlength="3" maxlength="80"') +
      select('kind', 'Kind', estatePolicy.kinds) + input('location', 'Location', 'required minlength="3" maxlength="160"') + input('areaSqm', 'Area in square metres (optional)', 'inputmode="numeric" pattern="\\d{1,7}"') +
      '<p class="consequence">The property gets a permanent number that is never reused. Its reference must be unique in this temple.</p>', 'Register property')
    : '<p>Property is registered by the estate clerk.</p>';
  const lead = v.can.register ? '<div class="estate-summary" data-estate-summary="step"><p class="estate-summary-head">Step 1 of 2: put the property on the register</p>' +
    '<p>Give it a name people use and the temple reference (survey, khata or door number). Step 2 is to open it and propose a lease to a tenant.</p></div>' : '';
  return drawer({ id: 'property-new-title', title: 'Register a property', subtitle: 'Temple-owned property', close: closeUrl, body: lead + body });
}
function propertyDrawer(d: PropertyDetail, records: EstateRecord[] = [], people: People = {}) {
  const p = d.property;
  const month = d.today.slice(0, 7);
  const proposeForm = d.can.propose ? form('/v1/estate/leases', 'lease-propose', hidden('property', p.id) + hidden('requestKey', key('lse')) +
      input('lesseeName', 'Tenant name', 'required minlength="3" maxlength="100"') + select('lesseeKind', 'Tenant is', [['individual', 'A person'], ['organisation', 'A shop, trust or company']]) +
      input('lesseePhone', 'Tenant mobile (optional, 10 digits)', 'inputmode="numeric" pattern="[6-9]\\d{9}"') + input('purpose', 'Use of the property', 'required minlength="3" maxlength="120"') +
      input('rent', 'Agreed monthly rent (₹)', 'required inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?"') + input('startMonth', 'First month of the term', `required type="month" value="${e(month)}"`) +
      input('termMonths', 'Term in months', 'required inputmode="numeric" pattern="\\d{1,2}" value="11"') + input('dueDay', 'Rent due on day of the month (1 to 28)', `inputmode="numeric" pattern="\\d{1,2}" value="${estatePolicy.dueDay.default}"`) +
      '<p class="consequence">The lease waits for a lease approver (not you). Rent can be raised once it is approved.</p>', 'Propose lease')
    : '';
  const leases = table({ caption: 'Leases of this property', head: ['Lease', 'Lessee', 'Rent', 'Term', 'Status'], numeric: [2], attrs: 'data-property-leases',
    rows: d.leases.map(l => [`<a data-opens-drawer href="${e(leaseUrl(l.id))}" data-lease="${e(l.number)}">${e(l.number)}</a>`, e(l.lessee.name), r(l.rentMinor), `${e(l.startMonth)} to ${e(l.endMonth)}`, leaseChip(l.status)]), empty: 'Never leased.' });
  const proposed = d.leases.find(l => l.status === 'proposed'), active = d.leases.find(l => l.status === 'active');
  const lead = active ? `<div class="estate-summary" data-estate-summary="paid"><p class="estate-summary-head">Let to ${e(active.lessee.name)}</p><p>${r(active.rentMinor)} a month, ${e(monthLabel(active.startMonth))} to ${e(monthLabel(active.endMonth))}. Rent is raised and collected from the lease.</p><p class="estate-more-link"><a data-opens-drawer href="${e(leaseUrl(active.id))}">Open the lease</a></p></div>`
    : proposed ? `<div class="estate-summary" data-estate-summary="waiting"><p class="estate-summary-head">Lease proposed to ${e(proposed.lessee.name)}, waiting for approval</p><p>${r(proposed.rentMinor)} a month from ${e(monthLabel(proposed.startMonth))}. A lease approver decides it.</p>` +
      `<div class="person-grid">${peopleCards(people, estateRoles.approvers, 'Waiting for', proposed.proposedBy)}</div></div>`
    : `<div class="estate-summary" data-estate-summary="step"><p class="estate-summary-head">Empty: no tenant yet</p><p>${d.can.propose ? 'Step 2 of 2: propose a lease below. A lease approver then decides it.' : 'The estate clerk proposes a lease when a tenant is found.'}</p>` +
      (d.can.propose ? `<div class="person-grid">${peopleCards(people, estateRoles.approvers, 'Approves the lease')}</div>` : '') + '</div>';
  return drawer({ id: 'property-title', title: p.name, subtitle: `${p.number} · ${kindLabel(p.kind)}`, close: closeUrl,
    body: lead + (proposeForm ? sec('Propose a lease', proposeForm) : '') + `<dl data-property-detail="${e(p.number)}:${p.status}"><dt>Property number</dt><dd>${e(p.number)} (permanent)</dd><dt>Temple reference</dt><dd>${e(p.reference)}</dd><dt>Location</dt><dd>${e(p.location)}</dd>` +
      (p.areaSqm ? `<dt>Area</dt><dd>${p.areaSqm} m²</dd>` : '') + `<dt>Now</dt><dd>${p.status === 'leased' ? chip('Let', 'ok') : chip('Empty', 'neutral')}</dd><dt>Registered</dt><dd>${e(nameOf(people, p.registeredBy))} · ${e(ist(p.registeredAt))}</dd></dl>` +
      sec('Leases', leases) + propertyLifecycleSection(p, records, d.can) + trail(d.events, people) + `<h3>History</h3>${historyList(p.history)}` });
}
function leaseDrawer(d: LeaseDetail, records: EstateRecord[] = [], people: People = {}) {
  const l = d.lease;
  const schedule = table({ caption: 'Month by month', head: ['Month', 'Due on', 'Rent', 'Still owed'], numeric: [3], attrs: 'data-lease-schedule',
    rows: d.schedule.map(s => [e(monthLabel(s.period)), e(dayLabel(s.dueOn)), s.demand ? `<a data-opens-drawer href="${e(demandUrl(s.demand.id))}" data-schedule-demand="${e(s.period)}">${e(s.demand.number)}</a> ${demandChip(s.demand)}` : s.raisable ? chip('Not yet raised', 'warn') : '—',
      s.demand ? r(s.demand.outstandingMinor) : '']), empty: '' });
  const raisable = d.schedule.filter(s => s.raisable);
  const demandForm = d.can.demand ? (raisable.length ? form('/v1/estate/demands', 'demand-raise', hidden('lease', l.id) + hidden('requestKey', key('dmd')) +
      select('period', 'Month', raisable.map(s => [s.period, `${monthLabel(s.period)} (due ${s.dueOn}) · ${r(l.rentMinor)}`] as [string, string])) +
      '<p class="consequence">Asks the tenant for one month\'s agreed rent. The accountant then records the payment.</p>', 'Raise rent')
    : '<p>Every month that has begun already has its rent raised.</p>') : '';
  // An active lease leads with where its rent stands and the one next step for the reader.
  const owed = d.schedule.filter(s => s.demand && s.demand.outstandingMinor > 0);
  const owedMinor = owed.reduce((n, s) => n + s.demand!.outstandingMinor, 0), lateCount = owed.filter(s => s.demand!.overdue).length;
  const standing = l.status !== 'active' ? '' : `<div class="estate-summary" data-estate-summary="${owedMinor ? (lateCount ? 'late' : 'due') : 'paid'}"><p class="estate-summary-head">${owedMinor ? `${r(owedMinor)} still owed` : 'Rent is up to date'}</p>` +
    `<p>${e(l.lessee.name)} · ${r(l.rentMinor)} a month · ${e(monthLabel(l.startMonth))} to ${e(monthLabel(l.endMonth))}${lateCount ? ` · ${lateCount} month${lateCount === 1 ? '' : 's'} late` : ''}` +
    `${l.lessee.phone ? ` · tenant mobile ending ${e(l.lessee.phone.slice(-4))}` : ''}.${owed.length && !d.can.demand ? ' Open a month below to record a payment.' : ''}</p></div>`;
  const decision = l.status === 'proposed' ? (d.can.decide
    ? `<section class="estate-decision" data-estate-decision>${decisionCard(l, people, { lease: leaseUrl, demand: demandUrl, property: propertyUrl }).replace(/<p class="estate-more-link">.*?<\/p><\/div>$/, '</div>')}</section>`
    : '') : '';
  // Everyone else sees who sent it and who decides; the proposer who also holds approval sees why they cannot (data-decide-blocked).
  const limitNote = d.can.overLimit ? `<section class="estate-summary" data-estate-summary="waiting" data-over-limit><p class="estate-summary-head">This rent is above your approval limit</p>` +
    `<p>The rent is ${r(l.rentMinor)} a month${d.can.limitMinor ? ` and your lease approval order allows up to ${r(d.can.limitMinor)} a month` : ''}. You cannot approve it until your authority order covers this amount. Ask whoever records authority orders to raise it, or ask the department.</p></section>` : '';
  const waiting = limitNote + (l.status === 'proposed' && !d.can.decide ? leaseWaiting(l, people, { personId: d.personId })
    .replace('data-estate-summary="waiting"', 'data-estate-summary="waiting"' + (d.can.decideHeld ? ' data-decide-blocked' : '')) : '');
  const receipts = table({ caption: 'Payments on this lease', head: ['Receipt', 'For', 'Amount', 'How', 'Paid on'], numeric: [2], attrs: 'data-lease-receipts',
    rows: d.receipts.map(x => [`<a data-opens-drawer href="${e(receiptUrl(x.id))}" data-receipt="${e(x.number)}">${e(x.number)}</a>`, e(x.demandNumber), r(x.amountMinor), e(modeLabel(x.mode)), e(x.receivedOn)]), empty: 'No receipts yet.' });
  return drawer({ id: 'lease-title', title: `${l.lessee.name} at ${l.propertyName}`, subtitle: `Lease ${l.number} · ${l.propertyNumber}`, close: closeUrl,
    // A lease waiting for a decision leads with it: the decision card for the approver, who sent it and who decides for everyone else.
    body: decision + waiting + standing + (l.status === 'active' && demandForm && raisable.length ? sec('Raise this month\'s rent', demandForm) : '') + `<dl data-lease-detail="${e(l.number)}:${l.status}"><dt>Status</dt><dd>${leaseChip(l.status)}</dd><dt>Property</dt><dd><a data-opens-drawer href="${e(propertyUrl(l.propertyId))}">${e(l.propertyNumber)}</a> · ${e(l.propertyReference)}</dd>` +
      `<dt>Tenant</dt><dd>${e(l.lessee.name)} (${l.lessee.kind === 'individual' ? 'a person' : 'a shop, trust or company'})${l.lessee.phone ? ' · mobile ending ' + e(l.lessee.phone.slice(-4)) : ''}</dd><dt>Use</dt><dd>${e(l.purpose)}</dd><dt>Monthly rent</dt><dd>${r(l.rentMinor)}</dd>` +
      `<dt>Term</dt><dd>${e(monthLabel(l.startMonth))} to ${e(monthLabel(l.endMonth))} (${l.termMonths} months) · due on day ${l.dueDay}</dd><dt>Proposed</dt><dd>${e(nameOf(people, l.proposedBy))} · ${e(ist(l.proposedAt))}</dd>` +
      (l.decision ? `<dt>Decision</dt><dd data-lease-decision="${e(l.decision.by)}:${l.decision.outcome}">${e(l.decision.outcome)} by ${e(nameOf(people, l.decision.by))} · ${e(ist(l.decision.at))} · ${e(l.decision.reason)}${l.decision.authorityReference ? ` · authority ${e(l.decision.authorityReference)}` : ''}</dd>` : '') + `</dl>` +
      (l.status === 'active' ? sec('Rent month by month', schedule + (demandForm && !raisable.length ? demandForm : '') + `<h3>Payments</h3>${receipts}` + `<h3>Do the books agree?</h3>${reconciliationPanel(d.reconciliation, 'data-lease-reconciliation')}`) : '') + (l.status === 'active' || l.status === 'closed' ? leaseLifecycleSection(l, records, d.can) : '') +
      trail(d.events, people) + `<h3>History</h3>${historyList(l.history)}` });
}
function demandDrawer(d: DemandDetail, people: People = {}) {
  const x = d.demand;
  const lease = d.lease
    ? `<a data-opens-drawer href="${e(leaseUrl(x.leaseId))}">${e(x.leaseNumber)}</a> · ${e(d.lease.lessee.name)}`
    : `${e(x.leaseNumber)} <span class="note">Lease details unavailable. Check the lease register before recording a receipt.</span>`;
  const receiptForm = d.can.receipt ? form('/v1/estate/receipts', 'receipt-record', hidden('demand', x.id) + hidden('requestKey', key('rrc')) +
      input('amount', `Amount paid now (₹, up to ${r(x.outstandingMinor)})`, `required inputmode="decimal" pattern="\\d{1,10}(\\.\\d{1,2})?" value="${(x.outstandingMinor / 100).toFixed(2)}"`) +
      select('mode', 'How they paid', estatePolicy.receiptModes) + input('reference', 'UPI, bank or cheque number (leave empty for cash)', 'maxlength="64" spellcheck="false"') +
      input('receivedOn', 'Paid on', `type="date" max="${e(d.today)}" value="${e(d.today)}"`) +
      '<p class="consequence">Check the cash or the reference before saving: a payment cannot be edited later. Part payments are fine; the rest stays owed. More than is owed is refused.</p>', 'Record payment')
    : x.status === 'paid' ? '<p>This demand is fully received.</p>' : '';
  const receipts = table({ caption: 'Receipts', head: ['Receipt', 'Amount', 'Mode', 'Received on', 'Outstanding after'], numeric: [1, 4], attrs: 'data-demand-receipts',
    rows: d.receipts.map(y => [`${e(y.number)}<br><small>${e(nameOf(people, y.recordedBy))} · ${e(ist(y.recordedAt))} · ${e(y.source)}</small>`, r(y.amountMinor), `${e(modeLabel(y.mode))}${y.reference ? `<br><small>${e(y.reference)}</small>` : ''}`, e(y.receivedOn), r(y.outstandingAfterMinor)]),
    empty: 'Nothing received yet.' });
  return drawer({ id: 'demand-title', title: 'Rent for ' + monthLabel(x.period), subtitle: `${d.lease ? d.lease.lessee.name + ' · ' + d.lease.propertyName : x.leaseNumber} · ${x.number}`, close: closeUrl,
    body: demandSummary(x, d.lease) + `<dl data-demand-detail="${e(x.number)}:${x.status}:${x.receivedMinor}:${x.outstandingMinor}${x.overdue ? ':overdue' : ''}"><dt>Status</dt><dd>${demandChip(x)}</dd>` +
      `<dt>Lease</dt><dd>${lease}</dd><dt>Period</dt><dd>${e(x.period)}, due ${e(dayLabel(x.dueOn))}</dd>` +
      `<dt>Demanded</dt><dd>${r(x.amountMinor)}</dd><dt>Received</dt><dd>${r(x.receivedMinor)}</dd><dt>Outstanding</dt><dd>${r(x.outstandingMinor)}</dd><dt>Raised</dt><dd>${e(nameOf(people, x.raisedBy))} · ${e(ist(x.raisedAt))}</dd></dl>` +
      (receiptForm ? sec('Record a payment', receiptForm) : '') + sec('Payments so far', receipts) + trail(d.events, people) });
}

async function optional<T>(run: () => Promise<T>): Promise<T | null> {
  try { return await run(); } catch (error) { if (error instanceof AccessError && (error.status === 404 || error.status === 400)) return null; throw error; }
}
type EstateServices = { estate: Estate; estateLifecycle: EstateLifecycle; estateRevenue: EstateRevenue };
// `people`: who holds the module's roles at the temple, by name and work mobile (access.roleHolders), for the role-first card.
export async function estateTemplePage(h: EstateServices, session: string, name: string, [b, c]: (string | undefined)[], people: People = {}): Promise<Routed> {
  const estate = h.estate;
  const v = await estate.overview(session);
  const viewOf = (): View => b === 'properties' ? 'properties' : b === 'leases' ? 'leases' : b === 'rent' || b === 'demands' || b === 'receipts' || b === 'bank' ? 'rent' : b === 'new' ? 'properties' : 'today';
  const view = viewOf();
  const decisions = view === 'today' ? await h.estateLifecycle.decisions(session).catch(() => []) : [];
  const main = templePage(v, name, people, view, decisions);
  const back = viewUrl[view];
  if (!b || (!c && (b === 'properties' || b === 'leases' || b === 'rent'))) return { main };
  if (b === 'new' && !c) return { main, drawer: withClose(back, () => newPropertyDrawer(v)) };
  if (b === 'properties' && c) { const d = await optional(() => estate.property(session, c)); if (!d) return null; const rec = await h.estateLifecycle.forProperty(d.property.institution, d.property.id); return { main, drawer: withClose(back, () => propertyDrawer(d, rec, people)) }; }
  if (b === 'leases' && c) { const d = await optional(() => estate.lease(session, c)); if (!d) return null; const rec = await h.estateLifecycle.forLease(d.lease.institution, d.lease.id); return { main, drawer: withClose(back, () => leaseDrawer(d, rec, people)) }; }
  if (b === 'records' && c) { const d = await optional(() => h.estateLifecycle.record(session, c)); return d ? { main, drawer: recordDrawer(d, estateUrl, people) } : null; }
  if (b === 'receipts' && c) { const d = await optional(() => h.estateRevenue.receipt(session, c)); return d ? { main, drawer: receiptDrawer(d, people) } : null; }
  if (b === 'bank' && !c) { const d = await optional(() => h.estateRevenue.statements(session)); return d ? { main, drawer: bankDrawer(d, people) } : null; }
  if (b === 'bank' && c) { const d = await optional(() => h.estateRevenue.statement(session, c)); return d ? { main, drawer: statementDrawer(d) } : null; }
  if (b === 'demands' && c) { const d = await optional(() => estate.demand(session, c)); return d ? { main, drawer: withClose(back, () => demandDrawer(d, people)) } : null; }
  return null;
}

// Temples whose rent is late or whose books disagree, most overdue first, with the temple's EO and accountant named so the
// Ministry reader knows whom to call. Read-only; the full table stays below under "More details".
function ministryCards(v: MinistryView, people: Record<string, People>) {
  const late = v.rows.filter(x => x.overdueMinor > 0 || !x.reconciled).sort((a, b) => b.overdueMinor - a.overdueMinor).slice(0, 6);
  if (!late.length) return `<div class="estate-summary" data-estate-summary="paid" data-ministry-estate-cards="0"><p class="estate-summary-head">No temple in your scope is late with rent</p><p>Every temple's demands, receipts and journal agree.</p></div>`;
  return `<section class="estate-desk" data-ministry-estate-cards="${late.length}"><p class="path-kicker">Property and leases · temples to follow up</p>` +
    `<p class="estate-hint">${late.length === 1 ? 'One temple needs' : late.length + ' temples need'} a call about rent. Ask the Executive Officer what is being done; the accountant knows each tenant's payments.</p>` +
    late.map(x => `<div class="estate-wait"><p class="estate-terms"><strong>${e(x.temple.name)}</strong> · ${e(districtName(x.temple.jurisdiction))}<br>` +
      `${x.overdueMinor ? `${r(x.overdueMinor)} late${x.oldestDaysPastDue ? `, oldest ${x.oldestDaysPastDue} days` : ''}` : 'No late rent'} · ${r(x.outstandingMinor)} still to collect` +
      `${x.reconciled ? '' : ` · ${x.exceptions} record(s) that do not agree`}</p>` +
      `<div class="person-grid">${ministryPeople(people[x.temple.id] ?? {})}</div>` +
      `<p class="estate-more-link"><a data-opens-drawer href="${e(ministryEstateTempleUrl(x.temple.id))}">See the temple's leases</a></p></div>`).join('') + '</section>';
}
const ministryLabels: Record<string, string> = { 'executive-officer': 'Executive Officer', accountant: 'Accountant' };
const ministryPeople = (p: People) => peopleCards(p, ['executive-officer'], 'Call first', undefined, ministryLabels) + peopleCards(p, [estateRoles.accountant], 'Knows the payments', undefined, ministryLabels);
function ministryPage(v: MinistryView, people: Record<string, People> = {}) {
  const rows = v.rows.map(x => [`<a data-opens-drawer href="${e(ministryEstateTempleUrl(x.temple.id))}" data-ministry-estate="${e(x.temple.id)}">${e(x.temple.name)}</a>`, e(districtName(x.temple.jurisdiction)), String(x.properties),
    String(x.activeLeases), r(x.demandedMinor), r(x.receivedMinor), `<span data-ministry-outstanding="${e(x.temple.id)}:${x.outstandingMinor}">${r(x.outstandingMinor)}</span>`,
    `<span data-ministry-overdue="${e(x.temple.id)}:${x.overdueMinor}">${x.overdueMinor ? chip(r(x.overdueMinor), 'danger') : r(0)}</span>`, x.oldestDaysPastDue ? String(x.oldestDaysPastDue) : '—',
    `<span data-ministry-reconciled="${e(x.temple.id)}:${x.reconciled}">${x.properties === 0 ? chip('No property yet', 'neutral') : x.reconciled ? chip('Reconciled', 'ok') : chip(x.exceptions + ' exception(s)', 'danger')}</span>`]);
  return drawer({ id: 'page-title', title: 'Temple property and lease revenue', subtitle: `${v.scope.stateScope}${v.scope.jurisdiction ? ' · ' + districtName(v.scope.jurisdiction) : ''} · ${longDay(v.today)}`, close: '/ministry',
    body: ministryCards(v, people) + `<details class="path-more" open><summary>More details: every temple's figures</summary><p class="note">Rent demanded, received, outstanding and overdue, and whether demands, receipts and the journal agree, for the temples in your scope only. Lessee names, phone numbers and receipt references stay with each temple.</p>` + pendingNote(v.pending) +
      sec('Temples', table({ caption: 'Lease revenue by temple', head: ['Temple', 'District', 'Properties', 'Leases', 'Asked', 'Paid', 'Owed', 'Late', 'Oldest (days)', 'Books'],
        numeric: [2, 3, 4, 5, 6, 7, 8], rows, empty: 'No temples in your scope.', attrs: 'data-ministry-estate-table' })) + '</details>' });
}
function ministryTempleDrawer(t: MinistryTemple) {
  const leases = table({ caption: 'Leases (no tenant details)', head: ['Lease', 'Property', 'Rent a month', 'From – to', 'Asked for', 'Paid', 'Still owed', 'Late', 'Now'], numeric: [2, 4, 5, 6, 7], attrs: 'data-ministry-temple-leases',
    rows: t.leases.map(l => [e(l.number), e(l.propertyNumber), r(l.rentMinor), `${e(l.startMonth)} to ${e(l.endMonth)}`, r(l.demandedMinor), r(l.receivedMinor), r(l.outstandingMinor),
      `<span data-ministry-lease-overdue="${e(l.number)}:${l.overdueMinor}">${l.overdueMinor ? chip(`${r(l.overdueMinor)} · ${l.oldestDaysPastDue} days`, 'danger') : r(0)}</span>`, leaseChip(l.status)]), empty: 'No leases.' });
  const ageing = table({ caption: 'Late rent by age', head: ['Days late', 'Amount', 'Months'], numeric: [1, 2], attrs: 'data-ministry-temple-ageing',
    rows: t.ageing.map(a => [e(a.label), r(a.amountMinor), String(a.demands)]), empty: '' });
  return drawer({ id: 'ministry-temple-title', title: t.temple.name, subtitle: `${templeIdentifier(t.temple)} · ${districtName(t.temple.jurisdiction)}`, close: ministryEstateUrl,
    body: `<div class="estate-summary" data-estate-summary="${t.summary.overdueMinor ? 'waiting' : 'paid'}"><p class="estate-summary-head">${t.summary.overdueMinor ? `${r(t.summary.overdueMinor)} of rent is late` : 'No rent is late'}</p>` +
      `<p data-ministry-temple-summary="${t.summary.properties}|${t.summary.activeLeases}|${t.summary.outstandingMinor}|${t.summary.overdueMinor}|${t.summary.reconciled}">${t.summary.properties} properties · ${t.summary.activeLeases} let · ${r(t.summary.outstandingMinor)} still to collect · ${t.summary.reconciled ? 'the books agree' : t.summary.exceptions + ' record(s) where the books do not agree'}. Tenant names and phones stay with the temple.</p></div>` +
      sec('Leases', leases) + sec('How late', ageing) +
      sec('Accounts journal', `<p>Receivable ${r(t.books.receivableMinor)} · income ${r(t.books.incomeMinor)} · cash and bank ${r(t.books.cashAndBankMinor)}</p>`) +
      (t.exceptions.length ? sec('Where the books do not agree', `<ul>${t.exceptions.map(x => `<li>${e(x.kind)} · ${e(x.ref)}</li>`).join('')}</ul>`) : '') });
}
export async function estateMinistryPage(estate: Estate, session: string, [b, c]: (string | undefined)[], lookup?: (temple: string) => Promise<People>): Promise<Routed> {
  const v = await estate.ministryView(session);
  const people: Record<string, People> = {};
  if (lookup) await Promise.all(v.rows.filter(x => x.overdueMinor > 0 || !x.reconciled).sort((a, b) => b.overdueMinor - a.overdueMinor).slice(0, 6)
    .map(async x => { people[x.temple.id] = await lookup(x.temple.id).catch(() => ({})); }));
  const main = ministryPage(v, people);
  if (!b) return { main };
  if (b === 'temples' && c) return { main, drawer: ministryTempleDrawer(await estate.ministryTemple(session, c)) };
  return null;
}
