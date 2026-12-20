import { dayChecks, type Opening } from './day-plan.ts';
// Assignment-scoped counts and the same setup handoff as the destination.
// Only explicit, actionable decisions produce record links for the approval bell.
import { sanitationPolicy } from './sanitation-policy.ts';
import { AccessError } from './access.ts';
import type { NavGroup } from './layout.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import { handoff, moduleForPath, nextMilestone } from './module-milestones.ts';
import { moduleMeta } from './module-catalogue.ts';
import type { Readiness } from './module-milestones.ts';
import { bookingUrl, couponUrl, newBookingUrl } from './hospitality-view.ts';
import { rupees } from './fund-policy.ts';
import { refundModuleLabel } from './refund-approvals.ts';
import { qualificationLabels } from './rituals-policy.ts';
import { homeWork as institutionalWork } from './institutional-pages.ts';
import { serviceName as institutionName } from './institutional-guide.ts';

export const approvalLink = (path: string, id: string) => path + '#approval-' + encodeURIComponent(id);
// Verification stamps can be added by the storage adapter after a proposal.
export function decisionReady(record: object, person: string) {
  const check = (record as {workflowCheck?: {state:string; by?:string; maker?:string}}).workflowCheck;
  return !check || (check.state !== 'waiting' && check.by !== person && check.maker !== person);
}

type Priority = 'urgent' | 'due' | 'info';
export type WorkRow = { module: string; label: string; count: number; priority: Priority; href: string; action: string };
type Add = (count: number, label: string, priority?: Priority | 'closing', action?: string, target?: string, includeZero?: boolean) => void;
// A decision for the bell and the desk. `status`, `action` and `detail` are optional plain words for the desk ("Needs you to forward",
// "Forward for approval"); without them the desk uses its generic wording.
type Approval = { label: string; href: string; module: string; count: number; status?: string; action?: string; detail?: string };
type Notify = (label: string, href?: string, count?: number, extra?: { status?: string; action?: string; detail?: string }) => void;
type Reader = (add: Add, notify: Notify) => Promise<void>;

export function workload(nav: NavGroup[], ready: Map<string, Readiness>, role = '', approvalsOnly = false) {
  const destinations = new Map<string, string>();
  for (const group of nav) {
    if (group.href) destinations.set(group.href, group.label);
    for (const link of group.links ?? []) destinations.set(link.href, group.id === 'modules' ? link.label : group.label);
    // Prasada's first menu line is now the person's counter screen, and finance staff may see only Assets values or bills; the work count still reads the module's Today page.
    if (group.id === 'prasada' || group.id === 'assets') for (const m of group.match ?? []) if (!destinations.has(m)) destinations.set(m, group.label);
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
  const approvals: Approval[] = [];
  let incomplete = false;
  // Only decision readers run for the bell. Dashboard counts never imply authority.
  // `unlisted` names a module whose decisions also reach approvers without it in their menu (a finance approver and Calendar & Rituals).
  const read = (href: string, reader: Reader, decisions = false, unlisted?: string) => {
    if (approvalsOnly && !decisions) return;
    const listed = destinations.has(href);
    const module = destinations.get(href) ?? unlisted;
    if (!module) return;
    const key = moduleForPath(href);
    const state = key && ready.get(key);
    if (!listed && state && !state.open) return;
    registered.add(module);
    if (state && !state.open) {
      if (!setup.has(module)) setup.set(module, { href, next: handoff(state, role), owners: nextMilestone(state)?.roles ?? [] });
      return;
    }
    jobs.push(async () => {
      const alerts: Approval[] = [];
      const batch: WorkRow[] = [];
      const handovers: WorkRow[] = [];
      try {
        await reader((count, label, priority = 'due', action = 'Open ' + module, target = href, includeZero = false) => {
          if (Number.isSafeInteger(count) && (count > 0 || (count === 0 && includeZero))) {
            if (priority === 'closing') handovers.push({ module, count, label, priority: 'due', action, href: target });
            else batch.push({ module, count, label, priority, action, href: target });
          }
        }, (label, target = href, count = 1, extra) => {
          if (decisions && Number.isSafeInteger(count) && count > 0 && /^\/(temple|ministry)\//.test(target))
            alerts.push({ label, href: target, module, count, ...extra });
        });
        approvals.push(...alerts);
        checked.add(module);
        rows.push(...batch);
        closing.push(...handovers);
      } catch (err) {
        if (err instanceof AccessError && err.status === 403) {
          if (!listed) return;
          limited.add(module);
          if (role === 'auditor') guidance.add('Ask the access administrator to check the audit case linked to your assignment.');
          if (href === '/temple/amenities' && role === 'cashier') guidance.add('Ask the Executive Officer to check the amenity point assigned to your counter.');
          if (err.message === 'crew_not_engaged') guidance.add('Choose an assignment with an active cleaning contract or ask the sanitation supervisor to check your engagement.');
          if (href === '/temple/tenders' && role === 'works-contractor') guidance.add('Ask the procurement officer to check your vendor and work order assignment.');
          return;
        }
        if (decisions) incomplete = true;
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
      approvals: approvals.sort((a,b) => a.module.localeCompare(b.module) || a.label.localeCompare(b.label) || a.href.localeCompare(b.href)), incomplete,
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
  const has = (p: string) => permissions.includes(p);
  const desk = '/temple/accommodation';
  read(desk, async (add, notify) => {
    const v = await h.accommodation.overview(session);
    if (v.module.state !== 'active') return;
    const nights = v.grid.map(g => g.nights.find(n => n.date === v.today));
    const available = v.grid.reduce((n, g, i) => n + (g.roomType.charge === 'free' || v.currentRates.some(r => r.roomType === g.roomType.id && r.rate)
      ? nights[i]?.available ?? 0 : 0), 0);
    add(v.arrivals.filter(b => b.status === 'confirmed').length, 'Arrivals awaiting check-in', 'due', v.can.checkIn ? 'Check in' : 'View arrivals', desk + '#arrivals');
    add(v.departures.filter(b => b.status === 'checked_in').length, 'Departures today', 'due', v.can.checkOut ? 'Check out' : 'View departures', desk + '#departures');
    add(nights.reduce((n, x) => n + (x?.notReady ?? 0), 0), 'Rooms not ready tonight', 'due', 'View availability', desk + '#availability');
    if (v.can.decideRate) for (const r of v.rates.slice(0,30))
      if (r.status === 'pending' && r.proposedBy !== v.personId && !r.aboveLimit && decisionReady(r,v.personId))
        notify('Room rate · ' + r.targetName, approvalLink(desk,r.id));
    if (v.can.approveBlock) for (const b of v.blocks)
      if (b.status === 'pending' && b.requestedBy !== v.personId && v.decidesBlock?.[b.id] !== false && decisionReady(b,v.personId)) notify('Room block', approvalLink(desk, b.id));
    if (v.can.approveBlock) add(v.blocks.filter(b => b.status === 'pending' && b.requestedBy !== v.personId && v.decidesBlock?.[b.id] !== false).length, 'Room blocks for review', 'due', 'Review blocks', desk + '#room-blocks');
    // Reprints of printed room slips (room.block.approve) waiting for this person.
    if (v.can.approveBlock) for (const r of (await h.slips.waiting(session, 'booking').catch(() => ({ reprints: [] }))).reprints) notify('Room slip reprint · ' + r.number, approvalLink(bookingUrl(r.targetId), r.id));
    add(v.inHouse.length, 'Stays in house', 'info', 'View stays', desk + '#in-house');
    add(available, 'Rooms available tonight', 'info', available && v.can.book ? 'New booking' : 'Availability', available && v.can.book ? newBookingUrl() : desk + '#availability', true);
  }, has('room.block.approve') || has('tariff.approve'));
  read(desk + '/housekeeping', async add => {
    const v = await h.housekeeping.overview(session);
    add(v.counts.inspection, 'Rooms awaiting inspection', 'due', v.can.release ? 'Inspect rooms' : 'View status');
    add(v.tasks.filter(t => t.status !== 'cleaned').length, 'Open housekeeping tasks', 'due', 'View tasks');
    add(v.counts.ready, 'Rooms marked ready', 'info');
  });
  read('/temple/prasada', async (add, notify) => {
    const v = await h.prasada.overview(session);
    if (v.can.decideRate) for (const r of v.rates.slice(0,30))
      if (r.status === 'pending' && r.proposedBy !== v.personId && !r.aboveLimit && decisionReady(r,v.personId))
        notify('Meal rate · ' + r.targetName, approvalLink('/temple/prasada',r.id));
    // Reprints of printed meal coupons (ticket.reprint.approve) waiting for this person.
    for (const r of (await h.slips.waiting(session, 'coupon').catch(() => ({ reprints: [] }))).reprints) notify('Meal coupon reprint · ' + r.number, approvalLink(couponUrl(r.targetId), r.id));
    add(v.coupons.filter(c => ['reserved','partially_fulfilled'].includes(c.status)).length, 'Coupons awaiting service', 'due', 'View coupons', '/temple/prasada#coupons');
    add(v.slots.filter(s => s.status === 'open' && s.capacity > s.allocated).length, 'Meal slots with capacity', 'info', 'View slots', '/temple/prasada#service-slots');
  }, has('tariff.approve'));
  read('/temple/kitchen', async add => {
    const v = await h.kitchen.overview(session);
    add(v.plans.filter(x => x.plan.status === 'planned').length, 'Open production plans', 'due', 'View kitchen');
    add(v.plans.reduce((n, x) => n + x.batches.length, 0), 'Kitchen batches', 'info');
  });
  // Reports & Analytics has no queue; reading the start view confirms access (a refusal shows as limited, not unavailable).
  read('/temple/reports', async () => { await h.reports.start(session); });
  read('/temple/hospitality-accounts', async (add, notify) => {
    const v = await h.accounts.overview(session);
    const map = v.maps.find(x => x.status === 'proposed');
    if (v.can.approve && map && map.proposedBy !== v.personId && decisionReady(map,v.personId))
      notify('Account map · version ' + map.version, approvalLink('/temple/hospitality-accounts',map.id));
    // Held online and counter refunds: the Executive Officer's final decision, once the finance check is given (or passed up) and not by the requester or the checker.
    if (v.can.decideRefund) {
      for (const o of v.refundApprovals) if (o.approval && o.approval.check && o.approval.requestedBy !== v.personId && o.approval.check.by !== v.personId)
        notify('Refund · ' + rupees(o.approval.amountMinor), approvalLink('/temple/hospitality-accounts', o.id));
    }
    add(v.exceptions.length, 'Account exceptions', 'urgent');
    add(v.unsettled.length, 'Unsettled entries');
    add(v.unexported, 'Entries awaiting export');
  }, has('adjustment.approve'));
  // Counter, amenity, security deposit and hall refunds wait on the accounts page for the Executive Officer's final approval after the finance check (src/refund-approvals.ts).
  // That page is not in every approver's menu, so these reach the bell on their own (decisions only: the page's other counts stay where they are).
  if (has('refund.approve')) read('/temple/hospitality-accounts', async (_add, notify) => {
    const v = await h.accounts.overview(session);
    if (v.can.decideRefund) for (const a of v.gateApprovals) if (a.status === 'awaiting_eo' && a.requestedBy !== v.personId && a.check?.by !== v.personId)
      notify('Refund · ' + rupees(a.amountMinor) + ' · ' + refundModuleLabel[a.module], approvalLink('/temple/hospitality-accounts', a.id), 1, { status: 'Needs your decision', action: 'Approve or reject' });
  }, true, 'Money and refunds');
  // Officer replacements, offboarding requests and access reviews (src/identity-lifecycle.ts) wait for a staff-assignment approver, who is the EO at an EO-final temple.
  // The page is not in every approver's menu, so these reach the bell on their own (decisions only).
  if (has('staff.assignment.approve')) read('/temple/identity-lifecycle', async (_add, notify) => {
    const v = await h.identity.overview(session);
    if (!v.can.approve) return;
    const url = '/temple/identity-lifecycle';
    for (const x of v.successions) if (x.status === 'proposed' && ![x.proposedBy, x.outgoing.personId, x.incoming.personId].includes(v.me))
      notify('Officer replacement · ' + x.number, approvalLink(url, x.id), 1, { status: 'Needs your decision', action: 'Read and decide' });
    for (const x of v.offboardings) if (x.status === 'pending' && ![x.requestedBy, x.personId, ...x.approvals.map(a => a.by)].includes(v.me))
      notify('Ending of access · ' + x.number, approvalLink(url, x.id), 1, { status: 'Needs your decision', action: 'Read and decide' });
    for (const x of v.reviews) if (x.status === 'open' && x.items.some(i => !i.decision && i.personId !== v.me))
      notify('Access review · ' + x.number, approvalLink(url, x.id), 1, { status: 'Needs your decision', action: 'Review the access' });
  }, true, 'Users & Roles');
  read('/temple/stores', async (add, notify) => {
    const v = await h.stores.overview(session);
    const pending = v.requests.filter(r => r.status === 'pending');
    if (v.can.approve) {
      for (const r of pending) if (r.requestedBy !== v.personId && decisionReady(r,v.personId))
        notify('Purchase request · ' + r.number, '/temple/stores/requests/' + encodeURIComponent(r.id));
      for (const m of v.movements) if (m.status === 'pending_approval' && m.by !== v.personId && decisionReady(m,v.personId))
        notify('Stock adjustment · ' + m.number, approvalLink('/temple/stores', m.id));
    }
    if (v.can.approve) add(pending.filter(r => r.requestedBy !== v.personId).length, 'Purchase requests for review', 'due', 'Review requests');
    add(pending.filter(r => !v.can.approve || r.requestedBy === v.personId).length, 'Requests awaiting another approver', 'info');
    if (v.can.receive) add(v.requests.filter(r => ['approved','partially_received'].includes(r.status)).length, 'Deliveries to receive', 'due', 'Record a delivery');
    add(v.exceptions.qcBlocked, 'Lots blocked by quality checks', 'urgent', 'View lots', '/temple/stores#lots');
    add(v.exceptions.unacknowledged, 'Deliveries for the kitchen to confirm', 'due', 'Confirm what arrived', '/temple/stores');
  }, has('purchase.request.approve'));
  if (permissions.some(p => p === 'purchase.request.approve' || p === 'contract.payment.approve'))
    read('/temple/procurement', async (_add, notify) => {
      const v = await h.procurement.overview(session);
      if (v.moduleState !== 'active') return;
      for (const item of v.approvals)
        notify(item.label, approvalLink('/temple/procurement/' + item.page, item.id));
    }, true);
  // Module 8: each role sees its own part of a repair first (give it out, do it, sign it off, check an asset); one item opens directly.
  read('/temple/assets', async (add, notify) => {
    const v = await h.assets.overview(session);
    const me = v.personId;
    const open = v.workOrders.filter(x => x.status !== 'closed');
    const at = (list: { id: string }[], fallback: string) => list.length === 1 ? '/temple/assets/work-orders/' + encodeURIComponent(list[0]!.id) : fallback;
    const counted = new Set<string>();
    const put = (list: typeof open, label: string, priority: 'urgent' | 'due' | 'info', action: string, fallback = '/temple/assets') => {
      for (const w of list) counted.add(w.id);
      add(list.length, label, priority, action, at(list, fallback));
    };
    if (v.mode === 'assigned') {
      const mine = open.filter(w => w.status === 'assigned');
      put(mine.filter(w => w.overdue), 'Overdue repairs given to you', 'urgent', 'Open the repair');
      put(mine.filter(w => !w.overdue), mine.length === 1 ? 'A repair is given to you' : 'Repairs given to you', 'due', 'Open the repair');
      put(open.filter(w => w.status === 'repaired'), 'Your repairs waiting for sign-off', 'info', 'See repairs');
      return;
    }
    if (v.can.assign) put(open.filter(w => w.status === 'reported'), 'Faults to give to a worker', open.some(w => w.status === 'reported' && w.overdue) ? 'urgent' : 'due', 'Give out the repair');
    if (v.can.signOff) put(open.filter(w => w.status === 'repaired' && w.assignee?.personId !== me && w.repair?.by !== me), 'Repairs to check and sign off', 'due', 'Check the repair');
    // The bell carries each repair this person may sign off; the repair's own page says whether it is theirs (whoever gave a repair out never signs it off, except the EO: src/assets.ts signOff).
    if (v.can.signOff) for (const w of open) if (w.status === 'repaired' && w.assignee?.personId !== me && w.repair?.by !== me && (w.assignee?.assignedBy !== me || (await h.assets.workOrder(session, w.id).catch(() => null))?.can.signOff))
      notify('Repair sign-off · ' + w.number, '/temple/assets/work-orders/' + encodeURIComponent(w.id));
    if (v.can.verify) {
      const due = v.assets.filter(a => a.custodian && a.custodian.personId !== me && a.registeredBy !== me && a.custodian.assignedBy !== me && a.verificationState.state !== 'verified');
      add(due.length, 'Assets to check', 'due', 'Check an asset', due.length === 1 ? '/temple/assets/items/' + encodeURIComponent(due[0]!.id) : '/temple/assets#assets');
    }
    if (v.can.custody) {
      const none = v.assets.filter(a => !a.custodian);
      add(none.length, 'Assets with nobody looking after them', 'due', 'Choose a custodian', none.length === 1 ? '/temple/assets/items/' + encodeURIComponent(none[0]!.id) : '/temple/assets#assets');
    }
    put(open.filter(w => w.overdue && !counted.has(w.id)), 'Overdue repairs', 'urgent', 'See overdue repairs', '/temple/assets#orders');
    put(open.filter(w => !w.overdue && !counted.has(w.id)), 'Repairs in progress', 'info', 'See repairs', '/temple/assets#orders');
  }, has('work.order.certify'));
  // Values, removals, transfers and contractor bills wait for the same approvers on the Assets pages (src/assets-lifecycle-pages.ts lifecycleWaiting, src/procurement-pages.ts).
  read('/temple/assets', async (_add, notify) => {
    const life = await h.assetLifecycle.overview(session).catch(() => null);
    if (life?.can.approve) {
      const me = life.personId;
      for (const x of life.valuations) if (x.status === 'pending' && x.by !== me && !life.above.includes(x.id) && decisionReady(x, me))
        notify('Asset value · ' + x.number, '/temple/assets/lifecycle/valuations/' + encodeURIComponent(x.id));
      for (const d of life.disposals) if (d.status === 'proposed' && d.proposedBy !== me && !life.above.includes(d.id) && decisionReady(d, me))
        notify('Asset removal · ' + d.number, '/temple/assets/lifecycle/disposals/' + encodeURIComponent(d.id));
      for (const t of life.transfers) if (t.status === 'proposed' && t.type === 'temple' && t.proposedBy !== me && !life.above.includes(t.id) && decisionReady(t, me))
        notify('Asset transfer · ' + t.number, '/temple/assets/lifecycle/transfers/' + encodeURIComponent(t.id));
    }
    const bills = await h.maintenanceBills.view(session).catch(() => null);
    if (bills?.can.approve) for (const b of bills.bills) if (b.status === 'verified' && b.submittedBy !== bills.personId && b.verification?.by !== bills.personId && !bills.above.includes(b.id) && decisionReady(b, bills.personId))
      notify('Contractor bill · ' + b.number, approvalLink('/temple/assets/bills', b.id));
  }, has('adjustment.approve') || has('contract.payment.approve'));
  read('/temple/estate', async (add, notify) => {
    const v = await h.estate.overview(session);
    const eligible = new Set(v.pendingDecisions);
    // Plain words for the desk (src/estate-desk.ts): the property and tenant, not the lease number; the rows open the role-first rent list.
    for (const l of v.leases) if (eligible.has(l.id) && decisionReady(l,v.personId))
      notify('Approve lease: ' + l.propertyName + ' for ' + l.lessee.name, '/temple/estate/leases/' + encodeURIComponent(l.id), 1,
        { status: 'Needs your decision', action: 'Read and approve', detail: rupees(l.rentMinor) + ' a month for ' + l.termMonths + ' months. Rent can be raised once you approve.' });
    const words: Record<string, string> = { auction: 'Decide the auction', renewal: 'Decide the lease renewal', revision: 'Decide the rent revision', closure: 'Decide the lease closure', encroachment: 'Decide the encroachment' };
    for (const x of await h.estateLifecycle.decisions(session).catch(() => []))
      notify((words[x.type] ?? 'Decide') + ' ' + x.number, '/temple/estate/records/' + encodeURIComponent(x.id), 1, { status: 'Needs your decision', action: 'Read and decide', detail: 'Someone else started it, so you decide it.' });
    for (const l of v.leases) if (v.overLimit.includes(l.id))
      notify('Lease above your limit: ' + l.propertyName + ' for ' + l.lessee.name, '/temple/estate/leases/' + encodeURIComponent(l.id), 1,
        { status: 'Above your approval limit', action: 'See why', detail: rupees(l.rentMinor) + ' a month is more than your authority order allows' + (v.approvalLimitMinor ? ' (' + rupees(v.approvalLimitMinor) + ')' : '') + '. It needs a higher limit before you can approve it.' });
    add(v.demands.filter(d => d.overdue).length, 'Tenants late with rent', 'urgent', 'See who owes rent', '/temple/estate');
    add(v.demands.filter(d => !d.overdue && d.outstandingMinor > 0).length, 'Rent due, not yet paid', 'due', 'See who owes rent', '/temple/estate');
  }, has('estate.lease.approve'));
  // Plain words per role (src/grievance-path.ts): the officer sees their own complaints to answer or close, the help desk those that need
  // an officer, everyone the late ones. Same counts as before, read from the same overview.
  // Lost property that a second person must hand over, and a public source that a second person must block: the help desk, and the EO
  // of an EO-final one-line temple (support.request.decide). The person who checked the owner or proposed the block never decides it.
  if (has('support.request.decide')) read('/temple/grievances', async (add, notify) => {
    const v = await h.support.overview(session);
    const me = v.personId;
    const items = (v.found as { id: string; number?: string; status: string; data: { category?: string; claim?: { by: string } } }[]).filter(r => r.status === 'release_pending' && r.data.claim?.by !== me);
    const blocks = (v.blocks as { id: string; number?: string; status: string; by: string; data: { caseNumber?: string } }[]).filter(r => r.status === 'proposed' && r.by !== me);
    for (const r of items) notify('Lost property to hand over · ' + (r.number ?? ''), approvalLink('/temple/grievances/support/' + encodeURIComponent(r.id), r.id), 1,
      { status: 'Needs your decision', action: 'Hand it over', detail: 'A valuable found item was checked against its owner by a colleague. You are the second person.' });
    for (const r of blocks) notify('Block a public source · ' + (r.data.caseNumber ?? r.number ?? ''), approvalLink('/temple/grievances/support/' + encodeURIComponent(r.id), r.id), 1,
      { status: 'Needs your decision', action: 'Approve or reject the block', detail: 'The help desk asks to stop one public source from sending more complaints. Approve only if it is abuse.' });
    add(items.length + blocks.length, 'Lost property and blocks to decide', 'urgent', 'Review', '/temple/grievances/support');
  }, true);
  read('/temple/grievances', async add => {
    const { counts, cases, can } = await h.grievances.overview(session);
    const mine = cases.filter(c => c.mine);
    if (can.officer) {
      add(mine.filter(c => c.status === 'assigned' && c.overdue).length, 'Late complaints for you to answer', 'urgent', 'Answer now', '/temple/grievances#grv-to-answer');
      add(mine.filter(c => c.status === 'assigned' && !c.overdue).length, 'Complaints for you to answer', 'due', 'Answer now', '/temple/grievances#grv-to-answer');
      add(mine.filter(c => c.status === 'responded').length, 'Answered complaints for you to close', 'due', 'Close them', '/temple/grievances#grv-to-close');
    }
    if (can.route || can.oversee) add(counts.overdue, 'Late complaints', 'urgent', 'See who has them', '/temple/grievances#grv-late');
    if (can.route) add(counts.new, 'Complaints that need an officer', 'due', 'Send to an officer', '/temple/grievances#grv-needs-officer');
    add(counts.open, 'Open complaints', 'info', 'Open the list', '/temple/grievances#grv-work');
  });
  read('/temple/rituals', async add => {
    const v = await h.rituals.overview(session);
    add(v.overdue.length, 'Overdue rituals', 'urgent', 'Review rituals', '/temple/rituals#overdue');
    add(v.attention, 'Calendar items needing attention');
    add(v.unread, 'Unread notices');
  });
  // Seva rates and priest pay statements (Ritual operations) wait for an approver other than the person who prepared them.
  if (has('adjustment.approve')) read('/temple/rituals', async (_add, notify) => {
    const v = await h.ritualOps.overview(session);
    if (!v.can.rateApprove) return;
    for (const x of v.rates) if (x.status === 'pending' && x.proposedBy !== v.me && !v.above.includes(x.id) && decisionReady(x,v.me))
      notify('Seva rate · ' + rupees(x.amountMinor), approvalLink('/temple/ritual-operations', x.id));
    for (const d of v.windows) for (const w of d.windows) if (w.status === 'proposed' && !w.lifted && w.by !== v.me)
      notify('Closure to rituals · ' + d.day + ' ' + w.from + ' to ' + w.to, approvalLink('/temple/ritual-operations/windows/' + encodeURIComponent(w.id), w.id), 1,
        { status: 'Needs your decision', action: 'Decide the closure', detail: 'Proposed by someone else. No ritual is stopped for that time until you approve it.' });
    for (const x of v.statements) if (x.status === 'prepared' && x.preparedBy !== v.me && x.priestId !== v.me && !v.above.includes(x.id) && decisionReady(x,v.me))
      notify('Priest pay statement · ' + x.number, '/temple/ritual-operations/statements/' + encodeURIComponent(x.id));
  }, true, 'Calendar & Rituals');
  // Priest qualifications recorded by another person wait for a staff-assignment approver (the EO at an EO-final temple) to verify.
  if (has('staff.assignment.approve')) read('/temple/rituals', async (_add, notify) => {
    const q = await h.rituals.config.qualifications(session);
    if (!q.can.verify) return;
    for (const x of q.records) if (x.status === 'recorded' && x.recordedBy !== q.personId)
      notify('Priest qualification · ' + (qualificationLabels.find(([k]) => k === x.code)?.[1] ?? x.code), approvalLink('/temple/rituals/qualifications', x.id));
  }, true, 'Calendar & Rituals');
  // Deity Home Booking: day rates, refunds and return problems are the EO's; sending out and bringing back are the desk's.
  read('/temple/deity-visits', async (add, notify) => {
    const v = await h.deityVisits.overview(session);
    if (!v.moduleActive) return;
    const visitUrl = (id: string) => '/temple/deity-visits/visits/' + encodeURIComponent(id);
    if (v.can.approveRates) for (const d of v.deities) if (d.pending && d.pending.by !== v.me)
      notify('Deity day rate · ' + d.name, approvalLink('/temple/deity-visits/deities', d.id), 1,
        { status: 'Needs your decision', action: 'Approve or reject', detail: rupees(d.pending.rateMinor) + ' a day, up to ' + d.pending.maxDays + (d.pending.maxDays === 1 ? ' day' : ' days') + ' a visit.' + (d.rateMinor === undefined ? ' It cannot be booked until you approve.' : '') });
    if (v.can.approveRefunds) for (const x of v.visits) {
      if (x.cancel?.refund?.status === 'pending' && x.cancel.by !== v.me)
        notify('Deity visit refund · ' + rupees(x.cancel.refund.amountMinor), visitUrl(x.id), 1, { status: 'Needs your decision', action: 'Approve or refuse', detail: x.number + ' was cancelled after it was paid.' });
      if (x.returned?.issue && !x.returned.settled)
        notify('Problem on return · ' + x.deityName, visitUrl(x.id), 1, { status: 'Needs your decision', action: 'Settle the problem', detail: 'Something was missing or damaged when the deity came back.' });
    }
    if (v.can.move) {
      add(v.visits.filter(x => x.status === 'out' && x.to < v.today).length, 'Deities late coming back', 'urgent', 'View visits');
      add(v.visits.filter(x => x.status === 'paid' && x.from <= v.today && x.to >= v.today).length, 'Deities to send out today', 'due', 'View visits');
    }
  }, has('tariff.approve') || has('refund.approve'));
  const sanitation = sanitationPolicy.permissions;
  // Finance and stores staff have their own screens without access to rounds.
  if ([sanitation.invoiceRecord, sanitation.paymentApprove, sanitation.paymentRelease, sanitation.approveChecklist].some(has)) {
    read('/temple/sanitation', async (add, notify) => {
      const v = await h.sanitationContracts.overview(session);
      const url = '/temple/sanitation/contracts';
      for (const c of v.contracts) if (c.can.decide && decisionReady(c,v.personId)) notify('Cleaning contract · ' + c.number, '/temple/sanitation/contracts/' + encodeURIComponent(c.id));
      for (const i of v.invoices) if (i.can.decide && decisionReady(i,v.personId)) notify('Cleaning invoice · ' + i.number, '/temple/sanitation/invoices/' + encodeURIComponent(i.id));
      add(v.contracts.filter(c => c.can.decide).length, 'Crew contracts awaiting approval', 'due', 'Review contracts', url);
      add(sum(v.contracts, c => c.can.invoice ? c.unbilled : 0), 'Verified rounds awaiting invoicing', 'due', 'Record invoice', url);
      add(v.invoices.filter(i => i.can.decide).length, 'Cleaning invoices for review', 'due', 'Review invoices', url);
      add(v.invoices.filter(i => i.can.release).length, 'Cleaning payments ready for release', 'due', 'Check payments', url);
    }, has(sanitation.paymentApprove) || has(sanitation.approveChecklist));
  }
  if ([sanitation.stockReceive, sanitation.stockIssue].some(has)) read('/temple/sanitation', async add => {
    const v = await h.sanitationStock.overview(session);
    add(v.low.length, 'Cleaning supplies low in stock', 'due', 'Review supplies', '/temple/sanitation/stock');
    add(v.items.length, 'Cleaning supply items', 'info', 'View stock', '/temple/sanitation/stock');
  });
  if ([...sanitation.read, ...sanitation.assigned].some(has)) read('/temple/sanitation', async (add, notify) => {
    const v = await h.sanitation.overview(session);
    // A checklist version waiting for this approver (never its own writer) is a decision on the desk, in plain words.
    if (v.can.approve) for (const c of v.checklists) if (c.status === 'pending' && c.draftedBy !== v.personId)
      notify('Cleaning checklist · ' + c.title, '/temple/sanitation/checklists/' + encodeURIComponent(c.id), 1,
        { status: 'Needs your decision', action: 'Check and approve', detail: 'A new cleaning checklist is waiting for you. Cleaning rounds cannot start until you approve it.' });
    add(v.rounds.filter(r => r.overdue).length, 'Overdue rounds', 'urgent');
    // Cleaners see their recorded rounds as waiting on the supervisor, not as their own work.
    add(v.rounds.filter(r => ['submitted','reinspection_due'].includes(r.status)).length, 'Rounds awaiting inspection', v.mode === 'assigned' ? 'info' : 'due', 'View rounds', '/temple/sanitation#rounds');
    add(v.rounds.filter(r => r.day === v.today && r.status === 'scheduled').length, 'Scheduled rounds today', 'due', 'View rounds', '/temple/sanitation#rounds');
  }, has(sanitation.approveChecklist));
  read('/temple/governance', async (add, notify) => {
    const v = await h.governance.overview(session);
    add(v.findings.filter(f => f.overdue).length, 'Overdue findings', 'urgent', 'Review findings', '/temple/governance/objections#findings');
    add(v.cases.filter(c => ['routed','advice','reviewed'].includes(c.status)).length, 'Cases in review', 'due', 'View cases', '/temple/governance/objections#cases');
    add(v.resolutions.length, 'Resolutions on file', 'info');
    // An answered audit objection waits for whoever may close it (the auditor, or the EO where one line decides); the page decides per finding.
    if (has('audit.finding.close')) for (const f of v.findings.filter(f => f.status === 'answered').slice(0, 20)) {
      const d = await h.governance.finding(session, f.id).catch(() => null);
      if (d?.can?.close) notify('Audit objection to close · ' + f.number, '/temple/governance/findings/' + encodeURIComponent(f.id));
    }
  }, has('audit.finding.close'));
  read('/temple/staffing', async (add, notify) => {
    const v = await h.staffing.overview(session);
    add(v.shifts.filter(s => s.date === v.today && s.status === 'published').length, 'Published shifts today', 'due', 'View shifts');
    if (v.can.delegationApprove) for (const d of v.delegations) if (d.status === 'proposed' && d.proposedBy !== v.personId && decisionReady(d,v.personId))
      notify('Staff delegation · ' + d.number, '/temple/staffing/delegations/' + encodeURIComponent(d.id));
    if (v.can.budgetApprove) for (const b of v.budgets) if (b.status === 'proposed' && b.proposedBy !== v.personId && decisionReady(b,v.personId))
      notify('Budget · ' + b.number, '/temple/staffing/budgets/' + encodeURIComponent(b.id));
    if (v.can.payrollApprove) for (const p of v.payroll) if (p.status === 'proposed' && p.generatedBy !== v.personId && decisionReady(p,v.personId))
      notify('Payroll · ' + p.number, '/temple/staffing/payroll/' + encodeURIComponent(p.id));
    add(v.payroll.filter(p => p.status === 'proposed').length, 'Payroll proposals awaiting review', v.can.payrollApprove ? 'due' : 'info');
    // The contract-labour budget is decided on this module's page by the same approver (staff.budget.approve), so the bell carries it too.
    if (v.can.budgetApprove) {
      const labour = await h.staffing.labourView(session).catch(() => null);
      if (labour?.can.approve) for (const b of labour.budgets) if (b.status === 'proposed' && b.proposedBy !== labour.personId && decisionReady(b, labour.personId))
        notify('Contract-labour budget · ' + b.number, '/temple/staffing/labour/' + encodeURIComponent(b.id));
    }
    // A payroll file the pay office did not accept is settled by the same approver, on the money-checks page (a different person from the sender).
    if (v.can.payrollApprove) {
      const money = await h.governanceAutomation.overview(session).catch(() => null);
      if (money?.can.resolve) for (const t of money.transmissions) if (t.status === 'exception' && t.sentBy !== money.me)
        notify('Payroll file to settle · ' + t.payrollNumber, approvalLink('/temple/governance-automation', t.id));
    }
  }, has('staff.assignment.approve') || has('staff.budget.approve'));
  read('/temple/festivals', async (add, notify) => {
    const v = await h.festival.overview(session);
    add(v.festivals.filter(f => f.status === 'live').length, 'Live festivals', 'due', 'Open festival plans', '/temple/festivals#plans');
    if (v.can.approve) for (const f of v.festivals) if (f.status === 'pending' && (f.submittedBy ?? f.draftedBy) !== v.personId && decisionReady(f,v.personId))
      notify('Festival plan · ' + f.name, '/temple/festivals/' + encodeURIComponent(f.id), undefined, { status: 'Needs your decision', action: 'Approve the plan', detail: 'The control room sent it. Approve it, or send it back with what to change.' });
    // Festival Control UX: the live festival is the day's one job for everyone who works it; a draft is the planner's.
    for (const f of v.festivals.filter(f => f.status === 'live'))
      notify(f.name + ' is live', '/temple/festivals/' + encodeURIComponent(f.id), undefined, { status: 'Live now', action: v.mode === 'temple' ? 'Open the control room' : 'Open your shift', detail: v.mode === 'temple' ? 'Problems reported, red zones and empty shifts show first.' : 'Check in at your post, count the crowd and report problems.' });
    if (v.can.configure) for (const f of v.festivals.filter(f => f.status === 'draft'))
      notify('Festival plan · ' + f.name, '/temple/festivals/' + encodeURIComponent(f.id), undefined, { status: 'Draft', action: 'Get the plan ready', detail: 'Add zones and phone numbers, then send it for approval.' });
    add(v.festivals.filter(f => f.status === 'pending').length, 'Festival plans awaiting approval', 'due', 'Open festival plans', '/temple/festivals#plans');
  }, has('policy.approve'));
  // A PA announcement waiting for a second person, a notice draft that another person publishes, and a counter void a second person decides:
  // the festival control room, and the EO of an EO-final one-line temple (festival.decide). Whoever drafted or requested it never decides it.
  if (has('festival.decide')) read('/temple/festivals', async (add, notify) => {
    const v = await h.festival.overview(session);
    if (!v.can.decide) return;
    let waiting = 0;
    for (const f of v.festivals.filter(x => x.status === 'live')) {
      const ext = await h.festivalExtensions.overview(session, f.id), detail = await h.festivalOps.detail(session, f.id);
      const base = '/temple/festival-extensions/' + encodeURIComponent(f.id);
      for (const a of ext.announcements) if (a.status === 'awaiting-approval' && a.draftedBy !== ext.personId) {
        waiting++;
        notify('Festival announcement · ' + a.number, approvalLink(base, a.id), 1, { status: 'Needs your decision', action: 'Approve or reject', detail: f.name + ': a routine announcement waits for a second person before it plays on the loudspeakers.' });
      }
      for (const s of ext.sales) if (s.status === 'void-requested' && s.by !== ext.personId && (!ext.settings.voidIndependent || s.void?.requestedBy !== ext.personId)) {
        waiting++;
        notify('Counter void · ' + s.number, approvalLink(base, s.id), 1, { status: 'Needs your decision', action: 'Void or keep the sale', detail: f.name + ': the counter asks to cancel a sale of ' + rupees(s.totalMinor) + '.' });
      }
      if (detail.settings.noticeIndependentPublish) for (const n of detail.notices) if (n.status === 'draft' && n.draftedBy !== detail.personId) {
        waiting++;
        notify('Festival notice · ' + n.number, approvalLink('/temple/festivals/' + encodeURIComponent(f.id) + '/notices', n.id), 1, { status: 'Needs your decision', action: 'Publish the notice', detail: f.name + ': another person drafted this notice and you publish it.' });
      }
    }
    add(waiting, 'Festival notices, announcements and voids to decide', 'urgent', 'Review', '/temple/festivals');
  }, true);
  read('/temple/amenities', async (add, notify) => {
    const v = await h.amenityOps.overview(session);
    // Barbers and priests: people checked in to them come first on their desk (src/amenities-desk.ts chairHome).
    add(v.work?.tonsure.length ?? 0, 'People in your chair', 'urgent', 'Open my chair', '/temple/amenities');
    add(v.work?.vehicle.length ?? 0, 'Vehicle services booked for today', 'due', 'Open my chair', '/temple/amenities');
    // Counter attendants: their counters (the "My counter" page).
    if (v.mode === 'counter') add(v.points.filter(p => p.status === 'open').length, 'Your amenity counters open', 'due', 'Open my counter', '/temple/amenities');
    else add(v.points.filter(p => p.openNow).length, 'Service points open now', 'info');
    // Supervisor and approver: what waits for them at the counters (the same items as the board's "Waiting for you").
    const pts = v.points as (typeof v.points[number] & { barbersToday: unknown[]; disposalPending?: number })[];
    if (v.can.supervise) {
      add(pts.filter(p => p.kind === 'tonsure' && p.status === 'open' && !p.barbersToday.length).length, 'Tonsure halls with no barber on duty', 'due', 'Put barbers on duty', '/temple/amenities');
      add(pts.filter(p => p.status === 'closed').length, 'Amenity counters closed', 'due', 'Open counters', '/temple/amenities');
    }
    if (v.can.fee) for (const p of pts) if (p.feeProposal && p.feeProposal.proposedBy !== v.personId)
      notify('Price for ' + p.name, '/temple/amenities/' + p.id + '/fees', 1, { status: 'Needs your decision', action: 'Approve or reject', detail: 'Nothing is charged until you approve. Check the amount and the reason.' });
    if (v.can.approve) for (const x of v.services) if (x.status === 'pending' && x.proposedBy !== v.personId)
      notify('Vehicle service · ' + x.name, '/temple/amenities/services', 1, { status: 'Needs your decision', action: 'Approve or send back', detail: 'It is offered at the counter only after you approve.' });
    // Items nobody collected: the disposal a supervisor proposed waits for the approver (the EO at an EO-final temple).
    if (v.can.approve) for (const p of pts) if (p.disposalPending)
      notify('Items nobody collected at ' + p.name, '/temple/amenities/' + p.id + '/unclaimed', p.disposalPending, { status: 'Needs your decision', action: 'Approve or keep holding', detail: 'Check the method and the reason, then approve the disposal or keep holding the items.' });
    // Routes drafted by someone else wait for the person who publishes.
    if (v.can.publish) for (const r of v.routes) if (r.status === 'draft' && r.draftedBy !== v.personId)
      notify('Route to publish · ' + r.name, '/temple/amenities/routes', 1, { status: 'Needs your decision', action: 'Publish or withdraw', detail: 'Pilgrims see it on the public page once you publish.' });
  }, has('tariff.approve') || has('policy.approve') || has('temple.publish'), 'Pilgrim amenities');
  // Lost-token claims, lost-pass claims and disputed handover counts wait for the amenity supervisor, and for the EO of an EO-final one-line temple
  // (amenity.claim.decide). The person who recorded a claim, or took part in a handover, never decides it (the service refuses them).
  if (has('module.tasks.assign') || has('amenity.claim.decide')) read('/temple/amenities', async (add, notify) => {
    const v = await h.amenityOps.overview(session);
    if (!v.can.supervise && !v.can.decide) return;
    const pts = v.points as (typeof v.points[number] & { lostPending?: number; lostPassPending?: number; handover?: { status: string } | null })[];
    for (const p of pts) {
      if (p.lostPending) notify('Lost-token claim at ' + p.name, '/temple/amenities/' + p.id + '/lost', p.lostPending,
        { status: 'A pilgrim is waiting', action: 'Decide the claim', detail: 'Check what the pilgrim describes, then release the items or reject the claim.' });
      if (p.lostPassPending) notify('Lost-pass claim at ' + p.name, '/temple/amenities/' + p.id + '/parking', p.lostPassPending,
        { status: 'A driver is waiting', action: 'Decide the claim', detail: 'Check what was seen at the exit, then release the vehicle or reject the claim.' });
      if (p.handover?.status === 'disputed') notify('Handover counts do not match at ' + p.name, '/temple/amenities/' + p.id + '/custody', 1,
        { status: 'Needs your decision', action: 'Resolve the count', detail: 'Recount the racks with both attendants, then record what you found.' });
    }
    add(pts.reduce((n, p) => n + (p.lostPending ?? 0) + (p.lostPassPending ?? 0) + (p.handover?.status === 'disputed' ? 1 : 0), 0), 'Amenity claims and counts to decide', 'urgent', 'Decide', '/temple/amenities');
  }, true);
  read('/temple/tenders', async (add, notify) => {
    const v = await h.tenders.overview(session);
    const eligible = new Set(v.pendingSanctions);
    for (const t of v.tenders) if (eligible.has(t.id) && decisionReady(t,v.personId))
      notify('Sanction the estimate for ' + t.title, '/temple/tenders/' + encodeURIComponent(t.id) + '/lifecycle', 1,
        { status: 'Needs your decision', action: 'Sanction the estimate', detail: 'Check the estimate, then sanction it or send it back to draft. The procurement officer publishes it after you.' });
    for (const b of v.pendingBills) notify('Works bill · ' + b.number, approvalLink('/temple/tenders/contracts/' + encodeURIComponent(b.contractId) + '/bills', b.id), 1,
      { status: 'Needs your decision', action: 'Approve the bill', detail: rupees(b.amountMinor) + ' on contract ' + b.contractNumber + '. Check it against the certified measurements.' });
    for (const a of v.pendingChanges) notify('Contract change · ' + a.number, approvalLink('/temple/tenders/contracts/' + encodeURIComponent(a.contractId) + '/amendments', a.id), 1,
      { status: 'Needs your decision', action: 'Decide the change', detail: 'A change to contract ' + a.contractNumber + ' waits for your decision.' });
    const signable = new Set(v.pendingAwards);
    for (const t of v.tenders) if (signable.has(t.id))
      notify('Sign the award for ' + t.title, '/temple/tenders/' + encodeURIComponent(t.id) + '/award', 1,
        { status: 'Needs your decision', action: 'Sign the award', detail: 'The panel has finished checking the bids. Read the report, then approve the award or reject it.' });
    // Award challenges and draft rate contracts (the tender market page) wait for a sanctioner who did not prepare, sanction or sign the tender (the EO at an EO-final temple).
    const market = v.mode === 'temple' ? await h.tenderMarket.view(session).catch(() => null) : null;
    if (market) {
      for (const c of market.challenges) if (c.canDecide)
        notify('Award challenge · ' + c.number, approvalLink('/temple/tender-market/challenge/' + encodeURIComponent(c.id), c.id), 1,
          { status: 'Needs your decision', action: 'Decide the challenge', detail: c.vendorName + ' challenges the award of ' + c.tenderNumber + '. No contract can be drafted until it is decided.' });
      for (const r of market.rateContracts) if (r.canExecute)
        notify('Rate contract · ' + r.number, approvalLink('/temple/tender-market/rate-contract/' + encodeURIComponent(r.id), r.id), 1,
          { status: 'Needs your decision', action: 'Execute the rate contract', detail: 'Drafted for ' + r.vendorName + ', up to ' + rupees(r.valueMinor) + '. Check the rates, then execute it.' });
    }
    // A vendor registered by someone else waits for a person with sanction power to check the papers.
    if (v.can.sanction) for (const x of v.vendors) if (x.status === 'pending' && x.registeredBy !== v.personId)
      notify('Vendor check · ' + x.name, '/temple/tenders/vendors/' + encodeURIComponent(x.id), 1,
        { status: 'Needs your decision', action: 'Verify or reject', detail: 'Check the registration papers before this vendor can bid.' });
    // The viewer's own next steps first, each opening the drawer where the step is done when there is exactly one (src/tender-path.ts names the same steps).
    const now = Date.now(), at = (status: string) => v.tenders.filter(t => t.status === status);
    const one = (list: { id: string }[], panel: string, many = '/temple/tenders') => list.length === 1 ? '/temple/tenders/' + encodeURIComponent(list[0]!.id) + '/' + panel : many;
    if (v.can.draft) {
      add(at('draft').length, 'Tender drafts to finish and send for sanction', 'due', 'Open the draft', one(at('draft'), 'lifecycle'));
      const award = at('awarded').filter(t => !t.contractId);
      add(award.length, 'Awarded tenders waiting for a works contract', 'due', 'Draft the contract', one(award, 'award'));
    }
    if (v.can.route) {
      add(at('sanctioned').length, 'Sanctioned tenders to publish', 'due', 'Publish the notice', one(at('sanctioned'), 'lifecycle'));
      const ready = at('published').filter(t => Date.parse(t.bidDueAt) <= now);
      add(ready.length, 'Tenders whose bids can be opened now', 'due', 'Open the bids', one(ready, 'lifecycle'));
    }
    if (v.mode === 'case') {
      add(at('opened').length, 'Bids for you to check', 'due', 'Check the bids', one(at('opened'), 'evaluation'));
      add(at('evaluated').length, 'Awards waiting for a signature', 'due', 'Sign the award', one(at('evaluated'), 'award'));
    }
    if (v.mode === 'contractor' || v.can.engineer || v.can.certify || v.can.billRecord) {
      const live = v.contracts.filter(c => c.status === 'active' || c.status === 'draft');
      add(live.length, 'Works contracts in progress', 'info', 'Open the contract', live.length === 1 ? '/temple/tenders/contracts/' + encodeURIComponent(live[0]!.id) : '/temple/tenders');
    }
    add(v.tenders.filter(t => t.status === 'routed').length, 'Tenders awaiting sanction', 'due', 'Review tenders', one(at('routed'), 'lifecycle', '/temple/tenders#tenders'));
    if (v.mode !== 'case') add(v.tenders.filter(t => ['opened','evaluated'].includes(t.status)).length, 'Tenders under evaluation', 'due', 'Review tenders', '/temple/tenders#tenders');
    add(v.tenders.filter(t => t.status === 'published').length, 'Published tenders', 'info', 'Review tenders', '/temple/tenders#tenders');
  }, has('purchase.request.approve'));
  read('/temple/heritage', async (add, notify) => {
    if (!h.heritageOps) throw new Error();
    const v = await h.heritageOps.overview(session);
    const eligible = new Set(v.pendingDecisions);
    const byId = new Map(v.items.map(x => [x.id, x]));
    const base = '/temple/heritage/', nm = (id: string, fallback: string) => byId.get(id)?.description ?? fallback;
    const decide = (label: string, href: string, action: string, detail: string) => notify(label, href, 1, { status: 'Needs your decision', action, detail });
    // Every decision, whoever it waits for: the named approver finds the same list here, on the module's page and on the record's own page.
    for (const i of v.issues) if (i.status === 'requested' && eligible.has(i.id) && decisionReady(i, v.personId)) decide('Ritual issue · ' + nm(i.valuableId, i.number), base + 'issues/' + encodeURIComponent(i.id), 'Authorise or refuse', 'Nothing leaves the strongroom until you decide.');
    for (const x of v.items) if (eligible.has(x.id)) decide('New value · ' + x.description, base + 'items/' + encodeURIComponent(x.id), 'Approve or reject', 'The valuer proposed a value that needs a second person.');
    for (const c of v.coverages) if (c.status === 'proposed' && eligible.has(c.id) && decisionReady(c, v.personId)) decide('Insurance cover · ' + c.number, base + 'coverages/' + encodeURIComponent(c.id), 'Approve or refuse', 'It is bound with the insurer only after you approve.');
    for (const d of v.discrepancies) if (d.status === 'responded' && eligible.has(d.id) && decisionReady(d, v.personId)) decide('Discrepancy · ' + nm(d.valuableId, d.number), base + 'discrepancies/' + encodeURIComponent(d.id), 'Close it or send it back', 'Read the answer, then close it or send it back.');
    for (const i of v.inspections) if (eligible.has(i.id)) decide('Inspection · ' + i.number, base + 'inspections/' + encodeURIComponent(i.id), 'Countersign or return', 'Read the lines, then countersign or return it.');
    for (const i of v.incidents) if (eligible.has(i.id)) decide('Loss, theft or damage · ' + nm(i.valuableId, i.number), base + 'incidents/' + encodeURIComponent(i.id), 'Close or write off', 'Writing off cannot be undone.');
    add(v.underInsured.length, 'Underinsured items', 'urgent', 'Check cover', '/temple/heritage/insurance');
    add(v.issues.filter(i => i.status === 'requested').length, 'Custody requests', 'due', 'Review custody', '/temple/heritage/rituals');
    add(v.issues.filter(i => i.status === 'return_offered').length, 'Returns awaiting receipt', 'due', 'Review custody', '/temple/heritage/rituals');
  }, has('policy.approve') || has('adjustment.approve'));
  // The people who do the work: hand-overs and returns, custody, answers and a priest's confirmation.
  read('/temple/heritage', async add => {
    if (!h.heritageOps) throw new Error();
    const v = await h.heritageOps.overview(session);
    const me = v.personId, byId = new Map(v.items.map(x => [x.id, x]));
    add(v.issues.filter(i => i.status === 'authorised' && byId.get(i.valuableId)?.custodian === me).length, 'Ornaments to hand over for a ritual', 'due', 'Hand over', '/temple/heritage');
    add(v.items.filter(x => x.status === 'awaiting_custody' && v.can.intake && x.recordedBy !== me).length, 'Ornaments to take into custody', 'due', 'Take custody', '/temple/heritage');
    add(v.discrepancies.filter(d => d.status === 'open' && d.owner === me).length, 'Discrepancies to answer', 'due', 'Respond', '/temple/heritage/incidents');
    add(v.issues.filter(i => i.recipient === me && i.status === 'handed_over').length, 'Ornaments to confirm you have received', 'urgent', 'Confirm', '/temple/heritage');
    add(v.issues.filter(i => i.recipient === me && i.status === 'issued').length, 'Ornaments with you to hand back after the ritual', 'info', 'Hand back', '/temple/heritage');
  }, false, 'Jewellery and heritage');
  read('/temple/oversight', async add => {
    const v = await h.oversightViews.board(session);
    add(v.counts.overdueResponse, 'Overdue flag responses', 'urgent', 'Review flags', '/temple/oversight#red-flags');
    add(v.remediation.overdue, 'Overdue corrective steps', 'urgent', 'Review corrective steps', '/temple/oversight#remediation');
    add(v.counts.open, 'Open flags', 'due', 'Review flags', '/temple/oversight#red-flags');
    add(v.visits.length, 'Scheduled visits', 'info');
  });
  read('/temple/institutions', async (add, notify) => {
    const v = await h.institutional.overview(session);
    // Named work for this person (the same list as the institutions home): approvals, payments, attendance, checks.
    const work = await institutionalWork(h, session, v).catch(() => ({ mine: [] as { cap: string; title: string; detail?: string; href: string; action: string }[] }));
    for (const i of work.mine.filter(i => !/first|^Enrol a student$|^Take an application/.test(i.title)).slice(0, 6))
      notify((i.cap === 'cards' ? 'Public notices' : institutionName(i.cap)) + ' · ' + i.title, i.href, 1, { action: i.action, detail: i.detail });
    // Plain counts (animals, schemes, courses) are left to the institutions page; the desk lists only named work and Ministry changes in progress.
    for (const c of v.capabilities) if (c.state !== 'active' && c.pending) add(1, institutionName(c.id) + ': the Ministry is deciding', 'info');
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
  if (permissions.includes('policy.approve')) read('/temple/devotee', async (add, notify) => {
    const v = await h.receiptTemplates.templeView(session);
    for (const t of v.templates) if (t.status === 'submitted' && t.draftedBy !== v.personId && decisionReady(t,v.personId))
      notify('Receipt template · ' + t.label, '/temple/devotee/templates/' + encodeURIComponent(t.id));
    add(v.templates.filter(t => t.open && t.draftedBy !== v.personId).length, 'Receipt templates for review', 'due', 'View templates', '/temple/devotee/templates');
  }, true);
  // A closure of ticketing (and a reopening) waits for a second person, tariff.approve: the EO of an EO-final temple, whoever proposed it.
  if (permissions.includes('tariff.approve')) read('/temple/devotee', async (add, notify) => {
    const v = await h.ticketClosures.templeView(session);
    if (!v.canConfirm) return;
    const mine = (by: string | undefined) => by === v.personId && v.settings.closureSecondPerson;
    const waiting = v.closures.filter(c => (c.status === 'proposed' && !mine(c.proposedBy)) || (c.status === 'reopening' && !mine(c.reopenProposedBy)));
    for (const c of waiting) notify((c.status === 'reopening' ? 'Reopen ticketing · ' : 'Close ticketing · ') + c.from + (c.to !== c.from ? ' to ' + c.to : ''), approvalLink('/temple/devotee/closures', c.id));
    add(waiting.length, 'Closures to confirm', 'urgent', 'Review closures', '/temple/devotee/closures');
  }, true);
  // An endowment recorded by one person is accepted by a second (policy.approve): the EO of an EO-final temple.
  if (permissions.includes('policy.approve')) read('/temple/devotee', async (add, notify) => {
    const v = await h.onlineGiving.templeView(session);
    if (!v.canAccept) return;
    const waiting = v.endowments.filter(x => x.status === 'proposed' && x.proposedBy !== v.personId);
    for (const x of waiting) notify('Endowment · ' + x.number, approvalLink('/temple/devotee/giving', x.id));
    add(waiting.length, 'Endowments to accept', 'due', 'Review', '/temple/devotee/giving');
  }, true);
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
  // A room deposit deduction (linen lost, damage) waits for a decision by someone other than who took the deposit or checked the room out: the
  // accommodation supervisor, and the EO of an EO-final one-line temple.
  if (has('room.charge.dispute')) read('/temple/devotee', async (add, notify) => {
    const v = await h.stayOperations.deskBoard(session);
    const ids = new Set(v.decidable);
    for (const d of v.deposits) if (ids.has(d.id))
      notify('Deposit deduction · ' + d.bookingNumber, approvalLink('/temple/devotee/stay-desk', d.id), 1, { status: 'Needs your decision', action: 'Approve or refund in full',
        detail: rupees((d.checkout?.linenLostMinor ?? 0) + (d.checkout?.damageMinor ?? 0)) + ' for lost linen or damage, out of the ' + rupees(d.amountMinor) + ' deposit.' });
    add(ids.size, 'Deposit deductions to decide', 'urgent', 'Review deductions', '/temple/devotee/stay-desk');
  }, true);
  read('/temple/modules', async (add, notify) => {
    const v = await h.moduleCatalogue.catalogue(session);
    // A module administrator's request waits for the Executive Officer first (MA-1), never for the person who asked.
    if (v.eo) for (const q of v.requests) if (q.status === 'awaiting_eo' && q.requestedBy !== v.personId)
      notify((q.to === 'active' ? 'Open ' : 'Close ') + (v.modules.find(m => m.module === q.module)?.label ?? q.module), '/temple/modules#ma-eo-' + encodeURIComponent(q.module), 1,
        { status: 'Needs your decision', action: 'Approve or send back', detail: 'The District Commissioner decides after you approve.' });
    add(v.requests.filter(r => r.status === 'requested').length, 'Requests with the Ministry', 'info');
    add(v.modules.filter(m => m.pendingChange).length, 'Pending module changes', 'info');
  }, has('registry.module.request'));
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

export function ministryWork(read: Read, h: HospitalityServices, session: string, active: {permissions: string[]; jurisdiction?: string | null}, templeNames?: () => Promise<Map<string, string>>) {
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
    add(sum(rows, r => r.overdueDemands), 'Months of temple rent overdue', 'urgent');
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
  read('/ministry/modules/governance', async (add, notify) => {
    const w = await h.governance.caseWork(session);
    const target = '/ministry/governance/cases';
    add(w.toRoute.length, 'Cases to route', 'due', 'Route cases', target + '#route');
    add(w.toReview.length, 'Cases assigned to you', 'due', 'Review cases', target + '#review');
    add(w.toAdvise.length, 'Cases awaiting your advice', 'due', 'Give advice', target + '#advise');
    for (const c of w.toDecide) notify('Case decision · ' + c.number, target + '/' + encodeURIComponent(c.id));
    add(w.toDecide.length, 'Cases awaiting your decision', 'due', 'Decide cases', target + '#decide');
    add(w.toVerify.length, 'Directions awaiting verification', 'due', 'Verify directions', target + '#verify');
    add(w.inProgress.length, 'Cases in progress on your docket', 'info', 'Track cases', target + '#progress');
  }, true);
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
    read('/ministry/oversight/exports', async (add, notify) => {
      const v = await requests();
      if (has('oversight.export.approve')) for (const x of v.awaiting) notify('Evidence export', '/ministry/oversight/exports/' + encodeURIComponent(x.id));
      add(v.awaiting.length, 'Evidence exports awaiting review', 'due', 'Review exports');
      add(v.mine.length, 'Your export requests', 'info', 'Track requests');
    }, has('oversight.export.approve'));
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
  read('/ministry/devotee/revisions', async (add, notify) => {
    const v = await h.offeringRevisions.ministryQueue(session);
    add(v.reReviews.filter(r => r.overdue).length, 'Overdue re-reviews', 'urgent');
    if (has('catalogue.offering.review')) for (const r of v.revisions) if (r.open && r.proposedBy !== v.personId)
      notify('Offering revision · ' + r.number, approvalLink('/ministry/devotee/revisions', r.id));
    add(v.revisions.filter(r => r.open && r.proposedBy !== v.personId).length, 'Offering revisions for review');
  }, has('catalogue.offering.review'));
  // Module requests and changes in plain words (who acts, what it does), as the cards on /ministry/modules say them (src/module-path.ts).
  read('/ministry/modules', async (add, notify) => {
    const v = await changes();
    const names = templeNames ? await templeNames().catch(() => new Map<string, string>()) : new Map<string, string>();
    const label = (m: string) => moduleMeta[m as keyof typeof moduleMeta]?.label ?? m;
    const open = v.requests.filter(r => r.status === 'requested');
    add(open.length, 'Module requests');
    if (has('registry.propose')) for (const r of open) notify(`${names.get(r.institution) ?? r.institution} asks to open ${label(r.module)}`, '/ministry/modules', 1,
      { status: 'Needs you to forward', action: 'Forward for approval', detail: 'Check the temple and forward its request. A different registry approver decides.' });
    if (has('registry.approve')) for (const c of v.changes) if (c.status === 'pending' && c.proposedBy !== v.personId)
      notify(`${c.to === 'active' ? (c.from === 'not_requested' ? 'Open' : 'Reopen') : c.to === 'suspended' ? 'Pause' : 'Close'} ${label(c.module)} at ${names.get(c.templeId) ?? c.templeId}`, approvalLink('/ministry/modules', c.id), 1,
        { status: 'Needs your decision', action: 'Review and approve', detail: c.to === 'active' ? 'A registry operator forwarded the temple’s request. Approving opens the module from that moment.' : 'Check the dated commitments before you decide.' });
    add(v.changes.filter(r => r.status === 'pending' && r.proposedBy !== v.personId).length, 'Module changes awaiting review');
  }, has('registry.approve') || has('registry.propose'));
}
