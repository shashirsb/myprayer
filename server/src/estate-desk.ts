// Property and leases, role first: what the person signed in should do today, with the people who act next named. Presentation only.
// Every number comes from the estate overview (src/estate.ts) and every form posts to the endpoint and fields it did before
// (/v1/estate/receipts via the month's drawer, /v1/estate/demands, /v1/estate/leases/decide). Nothing here decides: the lists repeat
// the checks the service already makes (who may raise, record or decide) from its own `can` flags and `pendingDecisions`.
import { escapeHtml } from './drawer.ts';
import { personCard, roleEmptyCard } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import type { Estate } from './estate.ts';
import { rupees } from './fund-policy.ts';
import { form, hidden, key } from './hospitality-view.ts';

const e = escapeHtml;
type Overview = Awaited<ReturnType<Estate['overview']>>;
type Lease = Overview['leases'][number];
type Demand = Overview['demands'][number];

// A drawer section that stays visible under the drawer's tabs (the tab bar only gathers <section class="section">): used for the
// audit trail, which every reader of a record should see without hunting for a tab.
export const alwaysShown = (html: string) => html.replace(/^<section /, '<div ').replace(/<\/section>$/, '</div>');
// An audit action in words: "estate.lease.propose" → "Lease proposed", "estate.demand.raise" → "Rent raised".
const nouns: Record<string, string> = { demand: 'Rent', receipt: 'Payment', lease: 'Lease', property: 'Property' };
const verbs: Record<string, string> = { register: 'registered', propose: 'proposed', approve: 'approved', reject: 'sent back', decide: 'decided', read: 'opened', raise: 'raised', record: 'recorded', print: 'printed' };
export const actionWords = (action: string) => { const [, noun = '', ...rest] = action.split('.'); const verb = rest.join(' ');
  const n = nouns[noun] ?? (noun.charAt(0).toUpperCase() + noun.slice(1)); return verb ? `${n} ${verbs[verb] ?? verb.replace(/_/g, ' ')}` : action; };
export const LEASE_APPROVE_NOTE = 'Checked the property, the tenant and the rent. Approved.';
// The roles that do the module's work, for "Who does what here" and the waiting cards. Lease approval is held by the appointed
// administrator, or by the Executive Officer where the EO holds final authority; both are looked up and only holders are shown.
export const estateRoles = { admin: 'property-administrator', clerk: 'asset-custodian', accountant: 'accountant', approvers: ['executive-officer', 'appointed-administrator'] } as const;
export const longDay = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${Number(day.slice(8))} ${monthNames[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}` : day;
export const estateRoleLabel: Record<string, string> = { 'property-administrator': 'Property administrator', 'asset-custodian': 'Estate clerk', accountant: 'Accountant', 'executive-officer': 'Lease approver', 'appointed-administrator': 'Lease approver' };

const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// "2026-10" → "October 2026"; anything else is shown as it is.
export const monthLabel = (period: string) => /^\d{4}-\d{2}$/.test(period) ? `${monthNames[Number(period.slice(5)) - 1]} ${period.slice(0, 4)}` : period;
export const dayLabel = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) ? `${Number(day.slice(8))} ${monthNames[Number(day.slice(5, 7)) - 1]!.slice(0, 3)}` : day;
export const lateWords = (d: Pick<Demand, 'overdue' | 'daysPastDue' | 'dueOn' | 'outstandingMinor'>) =>
  d.outstandingMinor <= 0 ? 'Paid' : d.overdue ? `${d.daysPastDue} day${d.daysPastDue === 1 ? '' : 's'} late` : `Due ${dayLabel(d.dueOn)}`;
const istDay = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

// The months of active leases that have begun and have no rent raised yet (the same rule the lease drawer's schedule uses).
export function monthsToRaise(v: Pick<Overview, 'leases' | 'demands' | 'today'>) {
  const month = v.today.slice(0, 7);
  const raised = new Set(v.demands.map(d => d.leaseId + '|' + d.period));
  return v.leases.filter(l => l.status === 'active').map(l => ({ lease: l, periods: l.schedule.map(s => s.period).filter(p => p <= month && !raised.has(l.id + '|' + p)) }))
    .filter(x => x.periods.length);
}
// Unpaid months, latest due first among the late ones, then the rest by due date.
export function rentToCollect(v: Pick<Overview, 'demands'>) {
  return v.demands.filter(d => d.outstandingMinor > 0).sort((a, b) => (b.daysPastDue - a.daysPastDue) || a.dueOn.localeCompare(b.dueOn));
}

type Links = { lease: (id: string) => string; demand: (id: string) => string; property: (id: string) => string; record?: (id: string) => string };
// A renewal, rent revision, closure, auction award or encroachment waiting for the viewer (estateLifecycle.decisions): the same list the approval bell counts.
export type RecordDecision = { id: string; type: string; number: string; leaseId: string | null; propertyId: string | null; status: string };
const decisionWords: Record<string, { title: string; hint: string }> = {
  renewal: { title: 'Lease renewal', hint: 'Someone else proposed a renewal of this lease. Read it, then decide.' },
  revision: { title: 'Rent revision', hint: 'Someone else proposed a new rent for this lease. Read it, then decide.' },
  closure: { title: 'Lease closure', hint: 'Someone else asked to close this lease. Read it, then decide.' },
  auction: { title: 'Auction', hint: 'Bids are in for this property. Read them, then decide who gets it.' },
  encroachment: { title: 'Encroachment', hint: 'Someone reported this encroachment. Read it, then decide what to do.' } };
function recordCard(x: RecordDecision, what: string, href: string) {
  const w = decisionWords[x.type] ?? { title: 'Decision', hint: 'Someone else started this. Read it, then decide.' };
  return `<div class="estate-decide" data-estate-decide-record="${e(x.number || x.id)}"><p class="estate-terms"><strong>${e(w.title)}${x.number ? ' ' + e(x.number) : ''}</strong>${what ? `<br>${e(what)}` : ''}</p>` +
    `<p>${e(w.hint)}</p><p class="estate-more-link"><a class="button" href="${e(href)}">Read and decide</a></p></div>`;
}
type Viewer = { personId: string };
const holders = (people: People, roles: readonly string[]) => roles.flatMap(r => (people[r] ?? []).map(p => ({ p, role: r })));
// A person by login among everyone looked up; a login nobody resolves stays a role, never a raw login.
export const personByLogin = (people: People, login: string) => Object.entries(people).flatMap(([role, list]) => list.map(p => ({ p, role }))).find(x => x.p.login === login);
const card = (p: Person, role: string, heading?: string, labels: Record<string, string> = estateRoleLabel) => personCard(p, role, heading).replace(/<small>[^<]*<\/small>/, `<small>${e(labels[role] ?? '')}</small>`);
// `labels` names the roles in the reader's words (the Ministry calls the EO "Executive Officer", not "Lease approver").
export function peopleCards(people: People, roles: readonly string[], heading: string, exceptLogin?: string, labels: Record<string, string> = estateRoleLabel) {
  const list = holders(people, roles).filter(x => x.p.login !== exceptLogin);
  return list.length ? list.slice(0, 3).map(x => card(x.p, x.role, heading, labels)).join('') : roleEmptyCard(roles[0]!, heading).replace(/<small>[^<]*<\/small>/, `<small>${e(labels[roles[0]!] ?? '')} · not on the roster</small>`);
}

function row(attrs: string, main: string, sub: string, amount: string, note: string, late: boolean, action: string) {
  return `<li class="estate-row" ${attrs}><div class="estate-row-main"><strong>${main}</strong><small>${sub}</small></div>` +
    `<div class="estate-row-amount"><strong>${amount}</strong><small${late ? ' class="estate-late"' : ''}>${note}</small></div><div class="estate-row-act">${action}</div></li>`;
}
function group(id: string, title: string, hint: string, body: string) {
  return `<section class="estate-group" data-estate-group="${id}"><h3>${e(title)}</h3><p class="estate-hint">${e(hint)}</p>${body}</section>`;
}

// The "Rent this month" card that opens the module page. `more` is everything the page showed before (registers, reconciliation, notes).
export function estateDesk(v: Overview, people: People, viewer: Viewer, links: Links, more: string, recordDecisions: RecordDecision[] = []) {
  const leaseById = new Map(v.leases.map(l => [l.id, l]));
  const tenant = (d: Demand) => leaseById.get(d.leaseId)?.lessee.name ?? 'Tenant';
  const placeOf = (d: Demand) => leaseById.get(d.leaseId)?.propertyName ?? d.propertyNumber;
  const unpaid = rentToCollect(v);
  const late = unpaid.filter(d => d.overdue);
  const owed = unpaid.reduce((n, d) => n + d.outstandingMinor, 0);
  const toRaise = monthsToRaise(v);
  const decisions = v.leases.filter(l => v.pendingDecisions.includes(l.id));
  const proposed = v.leases.filter(l => l.status === 'proposed');
  const mine = proposed.filter(l => l.proposedBy === v.personId);
  const groups: string[] = [];

  if (decisions.length) groups.push(group('decide', 'Needs your decision', 'Read the terms, then approve. The lease starts and rent can be raised from its first month.',
    decisions.map(l => decisionCard(l, people, links)).join('')));
  if (recordDecisions.length) {
    const propName = new Map(v.properties.map(p => [p.id, p.name]));
    groups.push(group('decide-records', 'Also needs your decision', 'Renewals, rent revisions, closures, auctions and encroachments that someone else started.',
      recordDecisions.map(x => { const l = x.leaseId ? leaseById.get(x.leaseId) : undefined;
        return recordCard(x, l ? l.propertyName + ' for ' + l.lessee.name : (x.propertyId ? propName.get(x.propertyId) ?? '' : ''), (links.record ?? ((id: string) => '/temple/estate/records/' + encodeURIComponent(id)))(x.id)); }).join('')));
  }
  if (v.can.receipt) groups.push(group('collect', 'Rent to collect', unpaid.length ? 'When a tenant pays, open their month and record the payment. Late months are at the top.' : 'Nothing is owed right now.',
    unpaid.length ? `<ul class="estate-rows">${unpaid.map(d => row(`data-estate-collect="${e(d.number)}:${d.overdue ? 'late' : 'due'}"`, e(tenant(d)), `${e(placeOf(d))} · rent for ${e(monthLabel(d.period))}`,
      e(rupees(d.outstandingMinor)), e(lateWords(d)) + (d.receivedMinor ? ` · ${e(rupees(d.receivedMinor))} paid` : ''), d.overdue,
      `<a class="button" data-opens-drawer href="${e(links.demand(d.id))}">Record payment →</a>`)).join('')}</ul>` : ''));
  if (v.can.demand) {
    groups.push(group('raise', 'Rent to raise', toRaise.length ? 'Each month of a lease needs its rent raised once. Raise it, then the accountant can record the payment.' : 'Every month that has begun already has its rent raised.',
      toRaise.length ? `<ul class="estate-rows">${toRaise.map(({ lease: l, periods }) => {
        const first = periods[0]!;
        const raise = form('/v1/estate/demands', 'demand-raise', hidden('lease', l.id) + hidden('requestKey', key('dmd')) + hidden('period', first), `Raise ${monthLabel(first)} rent`);
        return row(`data-estate-raise="${e(l.number)}:${e(first)}"`, e(l.lessee.name), `${e(l.propertyName)}${periods.length > 1 ? ` · ${periods.length} months to raise` : ''}`,
          e(rupees(l.rentMinor)), `for ${e(monthLabel(first))}`, false, raise);
      }).join('')}</ul>` : ''));
    if (!v.can.receipt && late.length) groups.push(group('late', 'Tenants who are late', 'The accountant records payments. You can remind a tenant with a notice from their lease.',
      `<ul class="estate-rows">${late.map(d => row(`data-estate-late="${e(d.number)}"`, e(tenant(d)), `${e(placeOf(d))} · rent for ${e(monthLabel(d.period))}`, e(rupees(d.outstandingMinor)), e(lateWords(d)), true,
        `<a class="button secondary" data-opens-drawer href="${e(links.lease(d.leaseId))}">Send a reminder</a>`)).join('')}</ul>`));
  }
  if (mine.length || (v.can.propose && proposed.length && !decisions.length)) {
    const list = mine.length ? mine : proposed;
    groups.push(group('waiting', 'Waiting for a decision', 'A different person approves each lease. Nothing to do until they decide; call them if it is urgent.',
      list.map(l => `<div class="estate-wait" data-estate-waiting="${e(l.number)}"><p><strong>${e(l.propertyName)}</strong> for ${e(l.lessee.name)} · ${e(rupees(l.rentMinor))} a month, ${e(plural(l.termMonths, 'month'))}. Sent ${e(dayLabel(istDay(l.proposedAt)))}.</p>` +
        `<div class="person-grid">${peopleCards(people, estateRoles.approvers, 'Waiting for', l.proposedBy)}</div>` +
        `<p class="path-wait"><b>While you wait</b> Collect the tenant's documents for the deed. <a data-opens-drawer href="${e(links.lease(l.id))}">Open the lease</a></p></div>`).join('')));
  }
  const over = v.leases.filter(l => v.overLimit.includes(l.id));
  if (over.length) groups.unshift(group('over-limit', 'Above your approval limit', `You hold lease approval, but ${over.length === 1 ? 'this rent is' : 'these rents are'} more than your authority order allows${v.approvalLimitMinor ? ` (${rupees(v.approvalLimitMinor)} a month)` : ''}. A higher limit is needed before you can approve.`,
    `<ul class="estate-rows">${over.map(l => row(`data-estate-over-limit="${e(l.number)}"`, e(l.lessee.name), e(l.propertyName), e(rupees(l.rentMinor)), 'a month', true,
      `<a class="button secondary" data-opens-drawer href="${e(links.lease(l.id))}">See why</a>`)).join('')}</ul>`));
  if (!groups.length) groups.push(group('read', late.length ? 'Tenants who are late' : 'Rent this month', late.length ? 'The accountant records payments; the estate clerk sends reminders.' : 'Nothing is late.',
    late.length ? `<ul class="estate-rows">${late.map(d => row(`data-estate-late="${e(d.number)}"`, e(tenant(d)), `${e(placeOf(d))} · rent for ${e(monthLabel(d.period))}`, e(rupees(d.outstandingMinor)), e(lateWords(d)), true,
      `<a class="button secondary" data-opens-drawer href="${e(links.demand(d.id))}">See the month</a>`)).join('')}</ul>` : ''));

  const parts = [unpaid.length ? `${plural(new Set(unpaid.map(d => d.leaseId)).size, 'tenant')} ${new Set(unpaid.map(d => d.leaseId)).size === 1 ? 'owes' : 'owe'} ${rupees(owed)}${late.length ? (late.length === unpaid.length ? ', all of it late' : `, ${rupees(late.reduce((n, d) => n + d.outstandingMinor, 0))} of it late`) : ''}.` : 'No rent is owed.',
    recordDecisions.length ? `${plural(recordDecisions.length, 'other decision')} waiting for you.` : '',
    decisions.length ? `${plural(decisions.length, 'lease')} ${decisions.length === 1 ? 'needs' : 'need'} your decision.` : proposed.length ? `${plural(proposed.length, 'lease')} waiting for a decision.` : '',
    v.can.demand && toRaise.length ? `${plural(toRaise.length, 'lease')} ${toRaise.length === 1 ? 'needs its' : 'need their'} rent raised.` : ''].filter(Boolean);
  const team = `<section class="estate-group estate-team" data-estate-group="team"><h3>Who does what here</h3><div class="person-grid">` +
    ((people[estateRoles.admin] ?? []).length ? peopleCards(people, [estateRoles.admin], 'Runs property and leases: registers, proposes, raises rent') : '') +
    peopleCards(people, [estateRoles.clerk], 'Registers property, proposes leases, raises rent', (people[estateRoles.admin] ?? [])[0]?.login) +
    peopleCards(people, [estateRoles.accountant], 'Records rent payments') +
    peopleCards(people, estateRoles.approvers, 'Approves leases') + '</div>' + helpBlock(people, viewer) + '</section>';
  return `<section class="eticket-path estate-desk" data-estate-desk="${e(groups.map(g => g.match(/data-estate-group="([a-z-]+)"/)?.[1]).join(' '))}">` +
    `<header class="path-top"><div><span class="path-kicker">Property and leases · rent this month</span><p class="path-lead">${e(parts.join(' '))}</p></div>` +
    `<span class="path-count"><strong>${e(rupees(owed))}</strong> to collect</span></header>` +
    groups.join('') + team +
    (more ? `<details class="path-more"><summary>More details: every property, lease and month, and the reconciliation</summary><div class="path-more-body">${more}</div></details>` : '') + '</section>';
}

function helpBlock(people: People, viewer: Viewer) {
  const first = holders(people, ['executive-officer', 'appointed-administrator', 'accountant']).find(x => x.p.login !== viewer.personId && x.p.phone);
  const call = first ? `Call ${e(first.p.name)} (${e(estateRoleLabel[first.role] ?? '')}) on <a href="tel:+91${e(first.p.phone!.replace(/\D/g, '').slice(-10))}">${e(first.p.phone!.replace(/^(\d{5})(\d{5})$/, '$1 $2'))}</a>.`
    : 'Ask your Executive Officer.';
  return `<details class="path-help"><summary>Need help?</summary><p>If a tenant disputes an amount, or a payment does not show after saving, ${call}</p>` +
    '<p>Say which property and which month you are calling about. There is no ticket desk for staff yet; a phone call is the way.</p></details>';
}

// One lease waiting for the viewer's decision, with the same approve and reject forms as the lease drawer.
export function decisionCard(l: Lease, people: People, links: Links) {
  const by = personByLogin(people, l.proposedBy);
  const proposer = by ? card(by.p, by.role, 'Proposed by') : roleEmptyCard('asset-custodian', 'Proposed by').replace(/<strong>Nobody yet<\/strong><small>[^<]*<\/small>/, '<strong>Estate clerk</strong><small>Proposed it</small>');
  const approve = form('/v1/estate/leases/decide', 'lease-approve', hidden('lease', l.id) + hidden('decision', 'approve') +
    `<label>Note (you can change it) <textarea name="reason" minlength="5" maxlength="250" required>${e(LEASE_APPROVE_NOTE)}</textarea></label>`, 'Approve lease');
  const reject = form('/v1/estate/leases/decide', 'lease-reject', hidden('lease', l.id) + hidden('decision', 'reject') +
    '<label>Why it goes back <textarea name="reason" minlength="5" maxlength="250" required placeholder="Tell the estate clerk what to fix"></textarea></label>', 'Send back', true);
  return `<div class="estate-decide" data-estate-decide="${e(l.number)}"><p class="estate-terms"><strong>${e(l.propertyName)}</strong> for <strong>${e(l.lessee.name)}</strong><br>` +
    `${e(rupees(l.rentMinor))} a month · ${e(monthLabel(l.startMonth))} to ${e(monthLabel(l.endMonth))} (${e(plural(l.termMonths, 'month'))}) · rent due on day ${l.dueDay} · use: ${e(l.purpose)}</p>` +
    `<div class="person-grid">${proposer}</div><p>Approving starts the lease under your authority; the property shows as leased and rent can be raised from ${e(monthLabel(l.startMonth))}.</p>` +
    `<div class="path-act decide-act">${approve}<details class="decide-back"><summary>Send it back instead</summary>${reject}</details></div>` +
    `<p class="estate-more-link"><a data-opens-drawer href="${e(links.lease(l.id))}">Open the full lease</a></p></div>`;
}

// A login as the person's name and role where the roster knows them (drawers show names, not logins).
export const nameOf = (people: People, login: string) => { const x = personByLogin(people, login); return x ? `${x.p.name} (${estateRoleLabel[x.role] ?? x.role})` : login; };

// The top of a month's drawer: what is owed, by whom, for what, in words.
export function demandSummary(d: Demand, l: { lessee: { name: string; phone?: string }; propertyName: string } | null) {
  const state = d.outstandingMinor <= 0 ? 'paid' : d.overdue ? 'late' : 'due';
  const head = d.outstandingMinor <= 0 ? `Rent for ${monthLabel(d.period)} is paid` : `${rupees(d.outstandingMinor)} still owed for ${monthLabel(d.period)}`;
  return `<div class="estate-summary" data-estate-summary="${state}"><p class="estate-summary-head">${e(head)}</p>` +
    `<p>${l ? `${e(l.lessee.name)} · ${e(l.propertyName)}` : 'Tenant details unavailable'} · rent ${e(rupees(d.amountMinor))}, ${e(rupees(d.receivedMinor))} paid · ${e(lateWords(d))}` +
    `${l?.lessee.phone ? ` · tenant mobile ending ${e(l.lessee.phone.slice(-4))}` : ''}</p></div>`;
}

// The top of a lease drawer that waits for a decision: who sent it and who decides, so nobody is left with "a different approver".
export function leaseWaiting(l: Lease, people: People, viewer: Viewer) {
  const by = personByLogin(people, l.proposedBy);
  const proposer = by ? card(by.p, by.role, 'Proposed by') : '';
  const you = l.proposedBy === viewer.personId;
  return `<div class="estate-summary" data-estate-summary="waiting"><p class="estate-summary-head">Waiting for a decision</p>` +
    `<p>${you ? 'You proposed this lease, so a different person approves it.' : 'A lease approver decides this lease.'} Rent cannot be raised until it is approved.</p>` +
    `<div class="person-grid">${proposer}${peopleCards(people, estateRoles.approvers, 'Waiting for', l.proposedBy)}</div></div>`;
}
