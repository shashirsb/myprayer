import { dayChecks, type Opening } from './day-plan.ts';
// Assignment-scoped counts and the same setup handoff as the destination.
// No record details or roster lists reach the Overview.
import { sanitationPolicy } from './sanitation-policy.ts';
import { AccessError } from './access.ts';
import type { NavGroup } from './layout.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { handoff, moduleForPath, nextMilestone } from './module-milestones.ts';
import type { Readiness } from './module-milestones.ts';
import { newBookingUrl } from './hospitality-view.ts';

type Priority = 'urgent' | 'due' | 'info';
export type WorkRow = { module: string; label: string; count: number; priority: Priority; href: string; action: string };
type Add = (count: number, label: string, priority?: Priority | 'closing', action?: string, target?: string, includeZero?: boolean) => void;
type Reader = (add: Add) => Promise<void>;

export function workload(nav: NavGroup[], ready: Map<string, Readiness>, role = '') {
  const destinations = new Map<string, string>();
  for (const group of nav) {
    if (group.href) destinations.set(group.href, group.label);
    for (const link of group.links ?? []) destinations.set(link.href, group.id === 'modules' ? link.label : group.label);
  }
  let opening: Opening | undefined;
  const jobs: (() => Promise<void>)[] = [];
  const rows: WorkRow[] = [];
  const closing: WorkRow[] = [];
  const checked = new Set<string>();
  const registered = new Set<string>();
  const setup = new Map<string, { href: string; next: string; owners: string[] }>();
  const limited = new Set<string>();
  const guidance = new Set<string>();
  const unavailable = new Set<string>();
  const read = (href: string, reader: Reader) => {
    const module = destinations.get(href);
    if (!module) return;
    const key = moduleForPath(href);
    const state = key && ready.get(key);
    registered.add(module);
    if (state && !state.open) {
      if (!setup.has(module)) setup.set(module, { href, next: handoff(state, role), owners: nextMilestone(state)?.roles ?? [] });
      return;
    }
    jobs.push(async () => {
      const batch: WorkRow[] = [];
      const handovers: WorkRow[] = [];
      try {
        await reader((count, label, priority = 'due', action = 'Open ' + module, target = href, includeZero = false) => {
          if (Number.isSafeInteger(count) && (count > 0 || (count === 0 && includeZero))) {
            if (priority === 'closing') handovers.push({ module, count, label, priority: 'due', action, href: target });
            else batch.push({ module, count, label, priority, action, href: target });
          }
        });
        checked.add(module);
        rows.push(...batch);
        closing.push(...handovers);
      } catch (err) {
        if (err instanceof AccessError && err.status === 403) {
          limited.add(module);
          if (role === 'auditor') guidance.add('Ask the access administrator to check the audit case linked to your assignment.');
          if (href === '/temple/amenities' && role === 'cashier') guidance.add('Ask the Executive Officer to check the amenity point assigned to your counter.');
          if (err.message === 'crew_not_engaged') guidance.add('Choose an assignment with an active cleaning contract or ask the sanitation supervisor to check your engagement.');
          if (href === '/temple/tenders' && role === 'works-contractor') guidance.add('Ask the procurement officer to check your vendor and work order assignment.');
          return;
        }
        // A failed queue isn't an empty queue. Never echo service errors.
        unavailable.add(module);
      }
    });
  };
  async function collect() {
    // Bound parallel reads for multi-module assignments.
    const run = async () => { for (let job; (job = jobs.shift());) await job(); };
    await Promise.all(Array.from({ length: Math.min(3, jobs.length) }, run));
    const rank = { urgent: 0, due: 1, info: 2 };
    rows.sort((a, b) => rank[a.priority] - rank[b.priority] || a.module.localeCompare(b.module) || a.label.localeCompare(b.label));
    for (const group of nav.filter(g => g.id === 'modules')) {
      for (const link of group.links ?? []) if (!registered.has(link.label)) unavailable.add(link.label);
    }
    for (const g of nav) {
      if (['overview', 'modules'].includes(g.id) || registered.has(g.label)) continue;
      // The help desk uses the service directory for links. Its queue is in Grievances.
      if (g.id === 'devotee' && g.href === '/temple/devotee') {
        limited.add(g.label);
        guidance.add('Use Devotee grievances to see the cases assigned to your help desk.');
      } else unavailable.add(g.label);
    }
    const blocked = new Set([...setup.keys(), ...limited]);
    // Catalogue setup remains reachable while selling is disabled.
    const ticketing = ready.get('ticketing');
    const catalogue = nav.find(group => group.id === 'eticketing');
    if (ticketing && !ticketing.open && catalogue) {
      blocked.add(catalogue.label);
      const href = catalogue.links?.[0]?.href;
      if (href) setup.set(catalogue.label, { href, next: handoff(ticketing, role), owners: nextMilestone(ticketing)?.roles ?? [] });
    }
    return {
      role, opening, closing, reviews: dayChecks(nav, blocked, role),
      rows, guidance: [...guidance].sort(), checked: [...checked].sort(), limited: [...limited].sort(),
      setup: Array.from(setup, ([label, detail]) => ({ label, ...detail })), unavailable: [...unavailable].sort(),
    };
  }
  return { read, collect, setOpening(value: Opening) { opening = value; } };
}
export type WorkSummary = Awaited<ReturnType<ReturnType<typeof workload>['collect']>>;
type Read = ReturnType<typeof workload>['read'];

export function templeWork(read: Read, h: HospitalityServices, session: string, permissions: string[]) {
  const desk = '/temple/accommodation';
  read(desk, async add => {
    const v = await h.accommodation.overview(session);
    if (v.module.state !== 'active') return;
    const nights = v.grid.map(g => g.nights.find(n => n.date === v.today));
    const available = v.grid.reduce((n, g, i) => n + (g.roomType.charge === 'free' || v.currentRates.some(r => r.roomType === g.roomType.id && r.rate)
      ? nights[i]?.available ?? 0 : 0), 0);
    add(v.arrivals.filter(b => b.status === 'confirmed').length, 'Arrivals awaiting check-in', 'due', v.can.checkIn ? 'Check in' : 'View arrivals', desk + '#arrivals');
    add(v.departures.filter(b => b.status === 'checked_in').length, 'Departures today', 'due', v.can.checkOut ? 'Check out' : 'View departures', desk + '#departures');
    add(nights.reduce((n, x) => n + (x?.notReady ?? 0), 0), 'Rooms not ready tonight', 'due', 'View availability', desk + '#availability');
    if (v.can.approveBlock) add(v.blocks.filter(b => b.status === 'pending' && b.requestedBy !== v.personId).length, 'Room blocks for review', 'due', 'Review blocks', desk + '#room-blocks');
    add(v.inHouse.length, 'Stays in house', 'info', 'View stays', desk + '#in-house');
    add(available, 'Rooms available tonight', 'info', available && v.can.book ? 'New booking' : 'Availability', available && v.can.book ? newBookingUrl() : desk + '#availability', true);
  });
  read(desk + '/housekeeping', async add => {
    const v = await h.housekeeping.overview(session);
    add(v.counts.inspection, 'Rooms awaiting inspection', 'due', v.can.release ? 'Inspect rooms' : 'View status');
    add(v.tasks.filter(t => t.status !== 'cleaned').length, 'Open housekeeping tasks', 'due', 'View tasks');
    add(v.counts.ready, 'Rooms marked ready', 'info');
  });
  read('/temple/prasada', async add => {
    const v = await h.prasada.overview(session);
    add(v.coupons.filter(c => ['reserved','partially_fulfilled'].includes(c.status)).length, 'Coupons awaiting service', 'due', 'View coupons', '/temple/prasada#coupons');
    add(v.slots.filter(s => s.status === 'open' && s.capacity > s.allocated).length, 'Meal slots with capacity', 'info', 'View slots', '/temple/prasada#service-slots');
  });
  read('/temple/kitchen', async add => {
    const v = await h.kitchen.overview(session);
    add(v.plans.filter(x => x.plan.status === 'planned').length, 'Open production plans', 'due', 'View kitchen');
    add(v.plans.reduce((n, x) => n + x.batches.length, 0), 'Kitchen batches', 'info');
  });
  read('/temple/hospitality-accounts', async add => {
    const v = await h.accounts.overview(session);
    add(v.exceptions.length, 'Account exceptions', 'urgent');
    add(v.unsettled.length, 'Unsettled entries');
    add(v.unexported, 'Entries awaiting export');
  });
  read('/temple/stores', async add => {
    const v = await h.stores.overview(session);
    const pending = v.requests.filter(r => r.status === 'pending');
    if (v.can.approve) add(pending.filter(r => r.requestedBy !== v.personId).length, 'Purchase requests for review', 'due', 'Review requests');
    add(pending.filter(r => !v.can.approve || r.requestedBy === v.personId).length, 'Requests awaiting another approver', 'info');
    if (v.can.receive) add(v.requests.filter(r => ['approved','partially_received'].includes(r.status)).length, 'Requests awaiting goods', 'due', 'View receipts');
    add(v.exceptions.qcBlocked, 'Lots blocked by quality checks', 'urgent', 'View lots', '/temple/stores#lots');
    add(v.exceptions.unacknowledged, 'Issues awaiting acknowledgement', 'due', 'View issues', '/temple/stores#issues');
  });
  read('/temple/assets', async add => {
    const v = await h.assets.overview(session);
    add(v.workOrders.filter(x => x.open && x.overdue).length, 'Overdue work orders', 'urgent', 'Review work orders', '/temple/assets#orders');
    add(v.workOrders.filter(x => x.open && !x.overdue).length, 'Other open work orders', 'due', 'Review work orders', '/temple/assets#orders');
  });
  read('/temple/estate', async add => {
    const v = await h.estate.overview(session);
    add(v.demands.filter(d => d.overdue).length, 'Overdue rent demands', 'urgent', 'Review demands', '/temple/estate#demands');
    add(v.demands.filter(d => !d.overdue && d.outstandingMinor > 0).length, 'Other unpaid demands', 'due', 'Review demands', '/temple/estate#demands');
  });
  read('/temple/grievances', async add => {
    const { counts } = await h.grievances.overview(session);
    add(counts.overdue, 'Overdue grievances', 'urgent', 'Review cases', '/temple/grievances#open-cases');
    add(counts.new, 'New grievances', 'due', 'Review cases', '/temple/grievances#open-cases');
    add(counts.open, 'Open grievances', 'info', 'Review cases', '/temple/grievances#open-cases');
  });
  read('/temple/rituals', async add => {
    const v = await h.rituals.overview(session);
    add(v.overdue.length, 'Overdue rituals', 'urgent', 'Review rituals', '/temple/rituals#overdue');
    add(v.attention, 'Calendar items needing attention');
    add(v.unread, 'Unread notices');
  });
  const sanitation = sanitationPolicy.permissions;
  const has = (p: string) => permissions.includes(p);
  // Finance and stores staff have their own screens without access to rounds.
  if ([sanitation.invoiceRecord, sanitation.paymentApprove, sanitation.paymentRelease, sanitation.approveChecklist].some(has)) {
    read('/temple/sanitation', async add => {
      const v = await h.sanitationContracts.overview(session);
      const url = '/temple/sanitation/contracts';
      add(v.contracts.filter(c => c.can.decide).length, 'Crew contracts awaiting approval', 'due', 'Review contracts', url);
      add(sum(v.contracts, c => c.can.invoice ? c.unbilled : 0), 'Verified rounds awaiting invoicing', 'due', 'Record invoice', url);
      add(v.invoices.filter(i => i.can.decide).length, 'Cleaning invoices for review', 'due', 'Review invoices', url);
      add(v.invoices.filter(i => i.can.release).length, 'Cleaning payments ready for release', 'due', 'Check payments', url);
    });
  }
  if ([sanitation.stockReceive, sanitation.stockIssue].some(has)) read('/temple/sanitation', async add => {
    const v = await h.sanitationStock.overview(session);
    add(v.low.length, 'Cleaning supplies low in stock', 'due', 'Review supplies', '/temple/sanitation/stock');
    add(v.items.length, 'Cleaning supply items', 'info', 'View stock', '/temple/sanitation/stock');
  });
  if ([...sanitation.read, ...sanitation.assigned].some(has)) read('/temple/sanitation', async add => {
    const v = await h.sanitation.overview(session);
    add(v.rounds.filter(r => r.overdue).length, 'Overdue rounds', 'urgent');
    add(v.rounds.filter(r => ['submitted','reinspection_due'].includes(r.status)).length, 'Rounds awaiting inspection', 'due', 'View rounds', '/temple/sanitation#rounds');
    add(v.rounds.filter(r => r.day === v.today && r.status === 'scheduled').length, 'Scheduled rounds today', 'due', 'View rounds', '/temple/sanitation#rounds');
  });
  read('/temple/governance', async add => {
    const v = await h.governance.overview(session);
    add(v.findings.filter(f => f.overdue).length, 'Overdue findings', 'urgent', 'Review findings', '/temple/governance#findings');
    add(v.cases.filter(c => ['routed','advice','reviewed'].includes(c.status)).length, 'Cases in review', 'due', 'View cases', '/temple/governance#cases');
    add(v.resolutions.length, 'Resolutions on file', 'info');
  });
  read('/temple/staffing', async add => {
    const v = await h.staffing.overview(session);
    add(v.shifts.filter(s => s.date === v.today && s.status === 'published').length, 'Published shifts today', 'due', 'View shifts');
    add(v.payroll.filter(p => p.status === 'proposed').length, 'Payroll proposals awaiting review', v.can.payrollApprove ? 'due' : 'info');
  });
  read('/temple/festivals', async add => {
    const v = await h.festival.overview(session);
    add(v.festivals.filter(f => f.status === 'live').length, 'Live festivals', 'due', 'Open festival plans', '/temple/festivals#plans');
    add(v.festivals.filter(f => f.status === 'pending').length, 'Festival plans awaiting approval', 'due', 'Open festival plans', '/temple/festivals#plans');
  });
  read('/temple/amenities', async add => {
    const v = await h.amenityOps.overview(session);
    add(v.work?.tonsure.length ?? 0, 'Tonsure service records', 'info');
    add(v.work?.vehicle.length ?? 0, 'Vehicle service records', 'info');
    add(v.points.filter(p => p.openNow).length, 'Service points open now', 'info');
  });
  read('/temple/tenders', async add => {
    const v = await h.tenders.overview(session);
    add(v.tenders.filter(t => t.status === 'routed').length, 'Tenders awaiting sanction', 'due', 'Review tenders', '/temple/tenders#tenders');
    add(v.tenders.filter(t => ['opened','evaluated'].includes(t.status)).length, 'Tenders under evaluation', 'due', 'Review tenders', '/temple/tenders#tenders');
    add(v.tenders.filter(t => t.status === 'published').length, 'Published tenders', 'info', 'Review tenders', '/temple/tenders#tenders');
  });
  read('/temple/heritage', async add => {
    if (!h.heritageOps) throw new Error();
    const v = await h.heritageOps.overview(session);
    add(v.underInsured.length, 'Underinsured items', 'urgent', 'Check cover', '/temple/heritage#register');
    add(v.issues.filter(i => i.status === 'requested').length, 'Custody requests', 'due', 'Review custody', '/temple/heritage#issues');
    add(v.issues.filter(i => i.status === 'return_offered').length, 'Returns awaiting receipt', 'due', 'Review custody', '/temple/heritage#issues');
  });
  read('/temple/oversight', async add => {
    const v = await h.oversightViews.board(session);
    add(v.counts.overdueResponse, 'Overdue flag responses', 'urgent', 'Review flags', '/temple/oversight#red-flags');
    add(v.remediation.overdue, 'Overdue corrective steps', 'urgent', 'Review corrective steps', '/temple/oversight#remediation');
    add(v.counts.open, 'Open flags', 'due', 'Review flags', '/temple/oversight#red-flags');
    add(v.visits.length, 'Scheduled visits', 'info');
  });
  read('/temple/institutions', async add => {
    const v = await h.institutional.overview(session);
    for (const c of v.capabilities) {
      const fields = { mantapa: ['upcoming','Upcoming programmes'], publications: ['items','Publications'],
        education: ['open','Open courses'], goshala: ['animals','Active animals'], scholarships: ['approved','Approved schemes'],
        affiliates: ['active','Active affiliates'] } as const;
      const [key, label] = fields[c.id];
      if (c.state === 'active') add(c.counts[key], label, 'info', 'Open ' + c.label, '/temple/institutions/' + c.id);
      else if (c.pending) add(1, c.label + ' change pending', 'info');
    }
    add(v.cards.draft, 'Draft public cards');
  });

  if (permissions.some(p => ['ticket.lookup','slot.configure','tariff.read'].includes(p))) {
    read('/temple/devotee', async add => {
      const v = await h.ticketWaitlist.counts(session);
      const target = '/temple/devotee/waitlist';
      add(v.waiting, 'Waitlist entries waiting for places', 'due', 'Review waitlist', target);
      add(v.offered, 'Waitlist offers awaiting acceptance', 'info', 'View offers', target);
    });
    read('/temple/devotee', async add => {
      const v = await h.publicTickets.board(session);
      add(v.bookings.length, 'Recent online and assisted bookings', 'info', 'View bookings', '/temple/devotee/tickets');
    });
  }
  if (permissions.includes('policy.approve')) read('/temple/devotee', async add => {
    const v = await h.receiptTemplates.templeView(session);
    add(v.templates.filter(t => t.open && t.draftedBy !== v.personId).length, 'Receipt templates for review', 'due', 'View templates', '/temple/devotee/templates');
  });
  if (permissions.includes('meal.shift.read')) read('/temple/devotee', async add => {
    const v = await h.stayOperations.mealBoard(session, {});
    add(v.dispatches.filter(d => !d.ack).length, 'Meal dispatches awaiting acknowledgement', 'due', 'View dispatches', '/temple/devotee/meal-demand');
  });
  if (permissions.includes('ticket.issue')) read('/temple/devotee', async add => {
    const v = await h.queueTokens.board(session, { area: 'tickets' });
    add(v.tokens.filter(x => x.open).length, 'Open ticket tokens', 'due', 'View queue', '/temple/devotee/queue?area=tickets');
  });
  if (permissions.includes('room.booking.read')) read('/temple/devotee', async add => {
    const v = await h.stayOperations.deskBoard(session);
    add(v.deposits.length, 'Guest deposits', 'info', 'View deposits', '/temple/devotee/stay-desk');
  });
  read('/temple/modules', async add => {
    const v = await h.moduleCatalogue.catalogue(session);
    add(v.requests.filter(r => r.status === 'requested').length, 'Requests with the Ministry', 'info');
    add(v.modules.filter(m => m.pendingChange).length, 'Pending module changes', 'info');
  });
  read('/temple/procurement', async add => {
    const { exceptions: x } = await h.procurement.overview(session);
    add(x.invoiceExceptions, 'Invoice exceptions', 'urgent');
    add(x.payoutFailed, 'Failed payouts', 'urgent');
    add(x.ordersAwaiting, 'Orders awaiting receipt');
  });
  if (permissions.some(p => ['donation.receipt.issue','finance.reconcile','temple.operations.read'].includes(p))) read('/temple/devotee', async add => {
    const v = await h.onlineGiving.templeView(session);
    add(v.pledges.filter(p => p.overdue).length, 'Overdue pledges', 'urgent', 'View pledges', '/temple/devotee/giving');
  });
  if (permissions.includes('catalogue.offering.submit')) read('/temple/devotee', async add => {
    const v = await h.offeringRevisions.templeView(session);
    add(v.revisions.filter(x => x.open).length, 'Open revisions', 'info', 'View revisions', '/temple/devotee/revisions');
  });
}

function sum<T>(rows: T[], count: (row: T) => number) {
  return rows.reduce((n, row) => n + count(row), 0);
}

export function ministryWork(read: Read, h: HospitalityServices, session: string, active: {permissions: string[]; jurisdiction?: string | null}) {
  const has = (p: string) => active.permissions.includes(p);
  const oversight = has('oversight.state.read') || has('oversight.jurisdiction.read');
  const registry = has('registry.propose') || has('registry.approve');
  // Registry assignments see configuration, never the operational dashboard.
  let queue: ReturnType<typeof h.moduleCatalogue.ministryQueue> | undefined;
  const changes = () => queue ??= h.moduleCatalogue.ministryQueue(session);
  if (registry && !oversight) {
    for (const key of ['sanitation', 'governance', 'tenders', 'oversight']) {
      read('/ministry/' + key, async add => {
        const v = await changes();
        add(v.requests.filter(r => r.module === key).length, 'Requests for activation or changes', 'info', 'View requests', '/ministry/modules');
      });
    }
  }
  read('/ministry/assets', async add => {
    const { rows } = await h.assets.ministryView(session);
    add(sum(rows, r => r.overdueOrders), 'Overdue work orders', 'urgent');
    add(sum(rows, r => r.awaitingSignOff), 'Orders awaiting sign-off');
  });
  read('/ministry/estate', async add => {
    const { rows } = await h.estate.ministryView(session);
    add(sum(rows, r => r.overdueDemands), 'Overdue rent demands', 'urgent');
    add(sum(rows, r => r.proposedLeases), 'Proposed leases');
  });
  read('/ministry/grievances', async add => {
    const { rows } = await h.grievances.ministryView(session);
    add(sum(rows, r => r.counts.overdue), 'Overdue grievances', 'urgent');
    add(sum(rows, r => r.counts.open), 'Open grievances');
  });
  read('/ministry/rituals', async add => {
    if (!oversight) {
      const v = await h.rituals.config.sources(session);
      if (v.workspace !== 'ministry') throw new Error();
      add(v.sources.filter(r => r.open).length, 'Calendar sources awaiting approval', 'info', 'View sources', '/ministry/rituals/sources');
      return;
    }
    const { rows } = await h.rituals.ministryView(session);
    add(sum(rows, r => r.overdue), 'Overdue rituals', 'urgent');
    add(sum(rows, r => r.unassignedAhead), 'Upcoming rituals without a priest');
  });
  if (oversight) read('/ministry/sanitation', async add => {
    const { rows } = await h.sanitation.ministryView(session);
    add(sum(rows, r => r.missed), 'Missed rounds', 'urgent');
    add(sum(rows, r => r.actionsOverdue), 'Overdue corrective actions', 'urgent');
    add(sum(rows, r => r.awaitingInspection), 'Rounds awaiting inspection');
  });
  // Cache only within this assignment's request.
  let figures: ReturnType<typeof h.governance.ministryView> | undefined;
  const governance = () => figures ??= h.governance.ministryView(session);
  read('/ministry/modules/inspections', async add => {
    const { rows } = await governance();
    add(rows.filter(r => r.module === 'active' && r.inspections.due).length, 'Temples due for a governance inspection', 'due', 'Find temples', '/ministry/governance#inspection-schedule');
    add(sum(rows, r => r.inspections.count), 'Recorded inspections', 'info', 'View schedule', '/ministry/governance#inspection-schedule');
  });
  read('/ministry/modules/governance', async add => {
    const w = await h.governance.caseWork(session);
    const target = '/ministry/governance/cases';
    add(w.toRoute.length, 'Cases to route', 'due', 'Route cases', target + '#route');
    add(w.toReview.length, 'Cases assigned to you', 'due', 'Review cases', target + '#review');
    add(w.toAdvise.length, 'Cases awaiting your advice', 'due', 'Give advice', target + '#advise');
    add(w.toDecide.length, 'Cases awaiting your decision', 'due', 'Decide cases', target + '#decide');
    add(w.toVerify.length, 'Directions awaiting verification', 'due', 'Verify directions', target + '#verify');
    add(w.inProgress.length, 'Cases in progress on your docket', 'info', 'Track cases', target + '#progress');
  });
  if (!registry || oversight) read('/ministry/governance', async add => {
    const { rows } = await governance();
    add(sum(rows, r => r.cases.overdueReview), 'Overdue case reviews', 'urgent');
    add(sum(rows, r => r.cases.overdueDecision), 'Overdue case decisions', 'urgent');
    add(sum(rows, r => r.findings.overdue), 'Overdue findings', 'urgent');
    add(sum(rows, r => r.cases.open), 'Open cases');
  });
  read('/ministry/festivals', async add => {
    const { rows } = await h.festivalOps.ministryView(session);
    add(sum(rows, r => r.incidentsCritical), 'Critical incidents', 'urgent');
    add(sum(rows, r => r.reviewsOverdue), 'Overdue festival reviews', 'urgent');
    add(sum(rows, r => r.pendingApproval), 'Festival plans awaiting approval');
  });
  read('/ministry/amenities', async add => {
    const { rows } = await h.amenityOps.ministryView(session);
    add(sum(rows, r => r.handoverDisputes), 'Handover disputes', 'urgent');
    add(sum(rows, r => r.lostPending), 'Pending lost property cases');
    add(sum(rows, r => r.parkingOverstays), 'Parking overstays');
  });
  read('/ministry/institutions', async add => {
    const { rows } = await h.institutional.ministryView(session);
    add(sum(rows, r => r.affiliates.overdueReview), 'Overdue affiliate reviews', 'urgent');
    add(sum(rows, r => r.publications.mediaPermissionsLapsed), 'Lapsed media permissions', 'urgent');
    add(sum(rows, r => r.mantapa.requested), 'Hall requests');
    add(sum(rows, r => r.goshala.pendingConfirmations), 'Goshala confirmations pending');
    add(sum(rows, r => r.scholarships.received), 'Scholarship applications received');
    add(sum(rows, r => r.education.open), 'Open courses', 'info');
  });
  if (oversight) read('/ministry/tenders', async add => {
    const { rows } = await h.tenders.ministryView(session);
    add(sum(rows, r => r.delayedMilestones), 'Delayed milestones', 'urgent');
    add(sum(rows, r => r.inEvaluation), 'Tenders under evaluation');
  });
  read('/ministry/heritage', async add => {
    if (!h.heritageOps) throw new Error();
    const { rows } = await h.heritageOps.ministryView(session);
    add(sum(rows, r => r.overdueOut), 'Overdue returns', 'urgent');
    add(sum(rows, r => r.discrepanciesOpen), 'Open discrepancies', 'urgent');
    add(sum(rows, r => r.inspectionsDue), 'Inspections due');
  });
  read('/ministry/stores', async add => {
    const { rows } = await h.stores.ministryView(session);
    add(sum(rows, r => r.requests.pending), 'Pending purchase requests');
    add(sum(rows, r => r.requests.partial), 'Partially received orders');
  });
  read('/ministry/hospitality', async add => {
    const { rows } = await h.accommodation.core.ministryView(session);
    add(sum(rows, r => r.accommodation.blockedTonight), 'Rooms blocked tonight', 'info');
    add(sum(rows, r => r.accommodation.inHouse), 'Stays in house', 'info');
    add(sum(rows, r => Math.max(0, r.prasada.allocatedToday - r.prasada.fulfilledToday)), 'Meals outstanding today');
  });
  let dashboard: ReturnType<typeof h.oversightViews.dashboard> | undefined;
  const signals = () => dashboard ??= h.oversightViews.dashboard(session);
  if (oversight) read('/ministry/modules/performance', async add => {
    const { totals, byTemple } = await signals();
    add(totals.escalated, 'Escalated service flags', 'urgent', 'Review escalations', '/ministry/oversight/flags?status=live&escalated=yes');
    add(sum(byTemple, t => t.remediationOpen), 'Open corrective actions', 'due', 'Review by temple', '/ministry/oversight');
    add(totals.watched, 'Temples monitored', 'info', 'View dashboard', '/ministry/oversight');
  });
  if (oversight) read('/ministry/oversight', async add => {
    const { totals } = await signals();
    add(totals.overdueResponses, 'Overdue flag responses', 'urgent', 'Review flags', '/ministry/oversight/flags?status=live&overdue=yes');
    add(totals.open, 'Open flags');
  });
  if (has('inspection.record')) {
    let visits: ReturnType<typeof h.oversightViews.myVisits> | undefined;
    const assigned = () => visits ??= h.oversightViews.myVisits(session);
    read('/ministry/modules/inspections', async add => {
      const v = await assigned();
      add(v.visits.filter(x => x.due).length, 'Your follow-up visits due', 'urgent', 'Record visit', '/ministry/oversight/visits');
    });
    read('/ministry/oversight/visits', async add => {
      const v = await assigned();
      add(v.visits.filter(x => x.status === 'scheduled' && !x.due).length, 'Upcoming visits assigned to you', 'info', 'View visits');
    });
  }
  if (has('oversight.export.request') || has('oversight.export.approve')) {
    let exports: ReturnType<typeof h.oversightExports.list> | undefined;
    const requests = () => exports ??= h.oversightExports.list(session);
    read('/ministry/oversight/exports', async add => {
      const v = await requests();
      add(v.awaiting.length, 'Evidence exports awaiting review', 'due', 'Review exports');
      add(v.mine.length, 'Your export requests', 'info', 'Track requests');
    });
    if (!oversight) read('/ministry/modules/performance', async add => {
      const v = await requests();
      add(v.mine.filter(x => x.status === 'requested').length, 'Your evidence requests awaiting a decision', 'info', 'Track requests', '/ministry/oversight/exports');
    });
  }
  read('/ministry/devotee/rules', async add => {
    if (!active.jurisdiction || !(registry || oversight)) return;
    const v = await h.rules.overview(session, { family: 'DS' });
    add(v.rules.filter(r => !r.approved).length, 'Rules awaiting a departmental decision', 'info', 'View rules');
  });
  read('/ministry/devotee/revisions', async add => {
    const v = await h.offeringRevisions.ministryQueue(session);
    add(v.reReviews.filter(r => r.overdue).length, 'Overdue re-reviews', 'urgent');
    add(v.revisions.filter(r => r.open && r.proposedBy !== v.personId).length, 'Offering revisions for review');
  });
  read('/ministry/modules', async add => {
    const v = await changes();
    add(v.requests.filter(r => r.status === 'requested').length, 'Module requests');
    add(v.changes.filter(r => r.status === 'pending' && r.proposedBy !== v.personId).length, 'Module changes awaiting review');
  });
}
