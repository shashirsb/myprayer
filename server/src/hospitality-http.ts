// JSON endpoints for the module 6 operations added after the pilot (housekeeping, kitchen, online payments, accounts, guest ID, slips and
// the pilot rules). Each service authorizes; this table only maps a path to a call and to the drawer or page to refresh afterwards.
import type { HospitalityServices } from './hospitality-services.ts';
import { AccessError } from './access.ts';
import { bookingUrl, couponUrl, prasadaUrl } from './hospitality-view.ts';
import { assetUrl, workOrderUrl } from './assets-pages.ts';
import { demandUrl, leaseUrl, propertyUrl } from './estate-pages.ts';
import { institutionalRoutes } from './institutional-http.ts';
import { devoteeRoutes } from './devotee-http.ts';
import { estateRoutes } from './estate-http.ts';
import { supportRoutes } from './grievance-support-http.ts';
import { extraRoutes } from './extra-http.ts';
import { grievanceUrl } from './grievance-pages.ts';
export const staffUrl = '/temple/staffing';
// Staff & Budgets (UR-4): the budget form sends daily rates as rows (rate.label[], rate.daily[]). Each filled row becomes one rate whose
// code is made from the work's name; the service checks them exactly as before. A form that sends `rates` itself is passed through.
export function rateRows(body: Record<string, unknown>) {
  const rows = body.rate && typeof body.rate === 'object' && !Array.isArray(body.rate) ? body.rate as { label?: unknown; daily?: unknown } : null;
  if (body.rates !== undefined || !rows || !Array.isArray(rows.label) || !Array.isArray(rows.daily)) return body;
  const daily = rows.daily as unknown[];
  const rates = (rows.label as unknown[]).map((label, i) => ({ label: typeof label === 'string' ? label.trim() : '', daily: typeof daily[i] === 'string' ? (daily[i] as string).trim() : '' }))
    .filter(r => r.label || r.daily).map(r => ({ trade: r.label.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32) || 'X', label: r.label, daily: r.daily }));
  const { rate: _rows, ...rest } = body;
  return { ...rest, rates };
}
import { contractsUrl, invoiceUrl, itemUrl, sensorUrl, sensorsUrl, stockUrl } from './sanitation-ops-pages.ts';
import { actionUrl, areaUrl, checklistUrl, ministrySanitationRuleUrl, roundUrl, sanitationInboxUrl } from './sanitation-pages.ts';
import { ministryOversightRuleUrl } from './oversight-pages.ts';
import { festivalInboxUrl, festivalPanelUrl, festivalUrl, ministryFestivalRuleUrl } from './festival-pages.ts';
import { contractPanelUrl, contractUrl, newTenderUrl, tenderPanelUrl, tenderUrl, tendersUrl, vendorUrl as tenderVendorUrl, ministryTenderRuleUrl } from './tenders-pages.ts';
import { heritageCoverageUrl, heritageDiscrepancyUrl, heritageInboxUrl, heritageIncidentUrl, heritageInspectionUrl, heritageIssueUrl, heritageItemUrl, heritageUrl, ministryHeritageRuleUrl } from './heritage-pages.ts';
import { ministryDevoteeRuleUrl } from './devotee-ministry-pages.ts';
import { amenitiesUrl, amenityPanelUrl, amenityPointUrl, amenityRoutesUrl, amenityServicesUrl, ministryAmenityRuleUrl } from './amenities-pages.ts';
import { ritualMaterialsUrl } from './ritual-material-pages.ts';
import { deitiesUrl, deityVisitUrl } from './deity-visits-pages.ts';
import { blackoutsUrl, inboxUrl, ministryRuleUrl, ministrySourceUrl, occurrenceUrl, qualificationsUrl, ritualSourceUrl, ritualSourcesUrl, seriesUrl } from './rituals-pages.ts';

export const housekeepingUrl = '/temple/accommodation/housekeeping';
export const taskUrl = (id: string) => housekeepingUrl + '/tasks/' + encodeURIComponent(id);
export const roomUrl = (id: string) => housekeepingUrl + '/rooms/' + encodeURIComponent(id);
export const kitchenUrl = '/temple/kitchen';
export const kitchenStockUrl = '/temple/kitchen/stock';
export const planUrl = (id: string) => '/temple/kitchen/plans/' + encodeURIComponent(id);
export const newPlanUrl = (slot: string, day: string) => '/temple/kitchen/plans/new?slot=' + encodeURIComponent(slot) + '&day=' + encodeURIComponent(day);
export const hospitalityAccountsUrl = '/temple/hospitality-accounts';
export const pilotRulesUrl = '/ministry/hospitality/rules';
export const pilotRuleUrl = (rule: string, jurisdiction?: string) => pilotRulesUrl + '/' + encodeURIComponent(rule) + (jurisdiction ? '?jurisdiction=' + encodeURIComponent(jurisdiction) : '');
export const storesUrl = '/temple/stores';
export const storesLedgerUrl = storesUrl + '/ledger';
export const storesRequestUrl = (id: string) => storesUrl + '/requests/' + encodeURIComponent(id);
export const storesLotUrl = (id: string) => storesUrl + '/lots/' + encodeURIComponent(id);
export const storesLineageUrl = (ref: string) => storesUrl + '/lineage?ref=' + encodeURIComponent(ref);
export const ministryStoresUrl = '/ministry/stores';
// Pre-GCP batch 4: the temple procurement board.
export const procurementUrl = '/temple/procurement';
export const tenderMarketUrl = '/temple/tender-market';
export const ministryStoresLineageUrl = (temple: string, ref: string) => ministryStoresUrl + '/lineage?temple=' + encodeURIComponent(temple) + '&ref=' + encodeURIComponent(ref);
const targetUrl = (kind: string, id: string) => kind === 'coupon' ? couponUrl(id) : bookingUrl(id);

type Body = Record<string, unknown>;
type Reply = { status: number; body: Record<string, unknown> };
type Handler = (h: HospitalityServices, session: string, body: Body) => Promise<Reply>;
const ok = (status: number, body: Record<string, unknown>): Reply => ({ status, body });


function heritageOf(h: HospitalityServices): { heritage: NonNullable<HospitalityServices['heritage']>; heritageOps: NonNullable<HospitalityServices['heritageOps']> } {
  if (!h.heritage || !h.heritageOps) throw new AccessError(404, 'not_found');
  return { heritage: h.heritage, heritageOps: h.heritageOps };
}
function heritage9Of(h: HospitalityServices): NonNullable<HospitalityServices['heritage9']> {
  if (!h.heritage9) throw new AccessError(404, 'not_found');
  return h.heritage9;
}
function heritageReply(r: object): Reply {
  const x = r as Record<string, { id?: string } | boolean | undefined>;
  const id = (k: string) => { const v = x[k]; return v && typeof v === 'object' ? v.id : undefined; };
  const drawerUrl = id('issue') ? heritageIssueUrl(id('issue')!) : id('inspection') ? heritageInspectionUrl(id('inspection')!) : id('discrepancy') ? heritageDiscrepancyUrl(id('discrepancy')!)
    : id('coverage') ? heritageCoverageUrl(id('coverage')!) : id('incident') ? heritageIncidentUrl(id('incident')!) : id('valuable') ? heritageItemUrl(id('valuable')!) : x.notification ? heritageInboxUrl : heritageUrl;
  return ok(x.replayed === false ? 201 : 200, { ...(r as Record<string, unknown>), drawerUrl });
}

export const tillsPageUrl = '/temple/counter/tills';
export const hospitalityRoutes: Record<string, Handler> = {
  // Pre-GCP batch 6: devotee services (src/devotee-http.ts).
  ...devoteeRoutes,
  // M04-02: ticket-counter cash tills (src/counter-tills.ts).
  '/v1/ticketing/tills/request': async (h, s) => ok(200, { ...await h.tills.requestFloat(s), drawerUrl: '/temple/counter/work' }),
  '/v1/ticketing/tills/issue': async (h, s, b) => { const r = await h.tills.issue(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: tillsPageUrl }); },
  '/v1/ticketing/tills/accept': async (h, s, b) => ok(200, { ...await h.tills.accept(s, b), drawerUrl: tillsPageUrl }),
  '/v1/ticketing/tills/cancel': async (h, s, b) => ok(200, { ...await h.tills.cancel(s, b), drawerUrl: tillsPageUrl }),
  '/v1/ticketing/tills/close': async (h, s, b) => ok(200, { ...await h.tills.close(s, b), drawerUrl: tillsPageUrl }),
  '/v1/ticketing/counter/close': async (h, s, b) => ok(201, { ...await h.tills.closeCounter(s, b), drawerUrl: '/temple/counter/work' }),
  '/v1/ticketing/tills/receive': async (h, s, b) => ok(200, { ...await h.tills.receive(s, b), drawerUrl: b.returnTo === 'counters' ? '/temple/counters' : tillsPageUrl }),
  '/v1/ticketing/tills/decide': async (h, s, b) => ok(200, { ...await h.tills.decide(s, b), drawerUrl: tillsPageUrl }),
  ...institutionalRoutes,
  // Pre-GCP batch 5: module 9 lease lifecycle and revenue office, module 10 devotee support (src/estate-http.ts, src/grievance-support-http.ts).
  ...estateRoutes,
  ...supportRoutes,
  // Pre-GCP batch 7 routes (src/extra-http.ts).
  ...extraRoutes,
  // Red Team Phase 5: stay changes and governance (src/stay-governance.ts, src/accommodation.ts).
  '/v1/accommodation/bookings/extend': async (h, s, b) => { const r = await h.accommodation.extend(s, b); return ok(200, { ...r, drawerUrl: bookingUrl(r.booking.id) }); },
  '/v1/accommodation/bookings/cancel-preview': async (h, s, b) => ok(200, { ...await h.accommodation.cancelPreview(s, String(b.booking ?? '')) }),
  '/v1/accommodation/bookings/move': async (h, s, b) => { const r = await h.accommodation.moveKind(s, b); return ok(200, { ...r, drawerUrl: bookingUrl(r.booking.id) }); },
  '/v1/accommodation/bookings/reassign-room': async (h, s, b) => { const r = await h.accommodation.reassignRoom(s, b); return ok(200, { ...r, drawerUrl: bookingUrl(r.booking.id) }); },
  '/v1/accommodation/bookings/temple-cancel': async (h, s, b) => { const r = await h.accommodation.templeCancel(s, b); return ok(200, { ...r, drawerUrl: bookingUrl(r.booking.id) }); },
  '/v1/accommodation/bookings/interrupt': async (h, s, b) => { const r = await h.accommodation.interruptStay(s, b); return ok(200, { ...r, drawerUrl: bookingUrl(r.booking.id) }); },
  '/v1/accommodation/governance/propose': async (h, s, b) => { const r = await h.stayGovernance.propose(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: b.returnTo === 'prasada' ? '/temple/prasada/setup' : '/temple/accommodation/governance' }); },
  '/v1/accommodation/governance/decide': async (h, s, b) => ok(200, { ...await h.stayGovernance.decide(s, b), drawerUrl: b.returnTo === 'ministry' ? '/ministry/modules' : b.returnTo === 'prasada' ? '/temple/prasada/setup' : '/temple/accommodation/governance' }),
  '/v1/accommodation/governance/withdraw': async (h, s, b) => ok(200, { ...await h.stayGovernance.withdraw(s, b), drawerUrl: '/temple/accommodation/governance' }),
  '/v1/accommodation/bookings/receipt-copy': async (h, s, b) => { const r = await h.accommodation.receiptCopy(s, b); return ok(200, { ...r, drawerUrl: '/temple/accommodation/bookings/' + String(b.booking) + '/receipt/' + encodeURIComponent(r.receipt.number) }); },
  '/v1/accommodation/bookings/deposit-collect': async (h, s, b) => { const r = await h.accommodation.depositCollect(s, b); return ok(200, { ...r, drawerUrl: bookingUrl(r.booking.id) }); },
  '/v1/accommodation/bookings/deposit-deduct': async (h, s, b) => { const r = await h.accommodation.depositDeduct(s, b); return ok(200, { ...r, drawerUrl: bookingUrl(r.booking.id) }); },
  '/v1/accommodation/bookings/deposit-decide': async (h, s, b) => { const r = await h.accommodation.depositDecide(s, b); return ok(200, { ...r, drawerUrl: bookingUrl(r.booking.id) }); },
  '/v1/accommodation/bookings/deposit-return': async (h, s, b) => { const r = await h.accommodation.depositReturn(s, b); return ok(200, { ...r, drawerUrl: bookingUrl(r.booking.id) }); },
  '/v1/accommodation/bookings/reschedule': async (h, s, b) => { const r = await h.accommodation.reschedule(s, b); return ok(200, { ...r, drawerUrl: bookingUrl(r.booking.id) }); },
  '/v1/accommodation/closures/view': async (h, s, b) => ok(200, await h.accommodation.closureView(s, b.change)),
  '/v1/accommodation/closures/resolve': async (h, s, b) => ok(200, { ...await h.accommodation.closureResolve(s, b), drawerUrl: '/temple/accommodation/governance' }),
  '/v1/accommodation/closures/notify': async (h, s, b) => ok(200, { ...await h.accommodation.closureNotify(s, b), drawerUrl: '/temple/accommodation/governance' }),
  '/v1/accommodation/closures/reopen': async (h, s, b) => ok(200, { ...await h.accommodation.closureReopen(s, b), drawerUrl: '/temple/accommodation/governance' }),
  '/v1/accommodation/governance/suspend-online': async (h, s, b) => ok(200, { ...await h.stayGovernance.suspendOnline(s, b), drawerUrl: '/temple/accommodation/governance' }),
  // Housekeeping
  '/v1/accommodation/rooms': async (h, s, b) => ok(201, { room: await h.housekeeping.registerRoom(s, b), drawerUrl: housekeepingUrl }),
  // Rooms and prices page: several room numbers of one kind at once ("101, 102, 103"). Each is registered on its own, with its own checks;
  // the first refusal stops the rest (the rooms before it are kept and shown on the page).
  '/v1/accommodation/rooms/bulk': async (h, s, b) => {
    const labels = typeof b.labels === 'string' ? [...new Set(b.labels.split(/[,\n]/).map(x => x.trim()).filter(Boolean))] : [];
    if (!labels.length || labels.length > 100) throw new AccessError(400, 'invalid_room_label');
    const rooms = [];
    for (const label of labels) rooms.push(await h.housekeeping.registerRoom(s, { roomType: b.roomType, label }));
    return ok(201, { rooms, drawerUrl: '/temple/accommodation/setup' });
  },
  // The booking page (one page for the whole stay): cleaning or a repair sent to a named person during the stay, recording that it is done,
  // and checking a cleaned room and putting it back for the next guest.
  '/v1/accommodation/stay/requests': async (h, s, b) => { const task = await h.housekeeping.stayRequest(s, b); return ok(201, { task, drawerUrl: bookingUrl(task.bookingId!) }); },
  '/v1/accommodation/stay/done': async (h, s, b) => { const task = await h.housekeeping.stayDone(s, b); return ok(200, { task, drawerUrl: task.bookingId ? bookingUrl(task.bookingId) : taskUrl(task.id) }); },
  '/v1/housekeeping/tasks/check-and-release': async (h, s, b) => { const r = await h.housekeeping.checkAndRelease(s, b); return ok(200, { ...r, drawerUrl: r.task.bookingId ? bookingUrl(r.task.bookingId) : taskUrl(r.task.id) }); },
  '/v1/housekeeping/tasks/assign': async (h, s, b) => { const task = await h.housekeeping.assign(s, b); return ok(200, { task, drawerUrl: taskUrl(task.id) }); },
  '/v1/housekeeping/tasks/start': async (h, s, b) => { const task = await h.housekeeping.start(s, b); return ok(200, { task, drawerUrl: taskUrl(task.id) }); },
  '/v1/housekeeping/tasks/complete': async (h, s, b) => { const task = await h.housekeeping.complete(s, b); return ok(200, { task, drawerUrl: taskUrl(task.id) }); },
  '/v1/housekeeping/tasks/inspect': async (h, s, b) => { const task = await h.housekeeping.inspect(s, b); return ok(200, { task, drawerUrl: taskUrl(task.id) }); },
  '/v1/housekeeping/rooms/release': async (h, s, b) => { const room = await h.housekeeping.release(s, b); return ok(200, { room, drawerUrl: roomUrl(room.id) }); },
  '/v1/housekeeping/rooms/fault': async (h, s, b) => { const task = await h.housekeeping.reportFault(s, b); return ok(201, { task, drawerUrl: roomUrl(task.roomId) }); },
  '/v1/housekeeping/rooms/out-of-service': async (h, s, b) => { const room = await h.housekeeping.outOfService(s, b); return ok(200, { room, drawerUrl: roomUrl(room.id) }); },
  '/v1/housekeeping/rooms/return': async (h, s, b) => { const room = await h.housekeeping.returnToService(s, b); return ok(200, { room, drawerUrl: roomUrl(room.id) }); },
  // Kitchen
  '/v1/kitchen/ingredients': async (h, s, b) => ok(201, { ingredient: await h.kitchen.createIngredient(s, b), drawerUrl: kitchenStockUrl }),
  '/v1/kitchen/lots': async (h, s, b) => ok(201, { lot: await h.kitchen.receiveLot(s, b), drawerUrl: kitchenStockUrl }),
  '/v1/kitchen/lots/acknowledge': async (h, s, b) => ok(200, { lot: await h.kitchen.acknowledgeLot(s, b), drawerUrl: kitchenStockUrl }),
  '/v1/kitchen/lots/discard': async (h, s, b) => ok(200, { lot: await h.kitchen.discardLot(s, b), drawerUrl: kitchenStockUrl }),
  '/v1/kitchen/plans': async (h, s, b) => { const plan = await h.kitchen.createPlan(s, b); return ok(201, { plan, drawerUrl: planUrl(plan.id) }); },
  '/v1/kitchen/batches': async (h, s, b) => { const batch = await h.kitchen.produce(s, b); return ok(201, { batch, drawerUrl: planUrl(batch.planId) }); },
  '/v1/kitchen/wastage': async (h, s, b) => { const batch = await h.kitchen.recordWastage(s, b); return ok(200, { batch, drawerUrl: planUrl(batch.planId) }); },
  '/v1/prasada/shelf-life': async (h, s, b) => ok(201, { offering: await h.prasada.proposeShelfLife(s, b), drawerUrl: '/temple/prasada/setup' }),
  '/v1/prasada/shelf-life/decide': async (h, s, b) => ok(200, { offering: await h.prasada.decideShelfLife(s, b), drawerUrl: '/temple/prasada/setup' }),
  '/v1/prasada/headcount': async (h, s, b) => { const r = await h.prasada.headcount(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: b.returnTo === 'count' ? '/temple/prasada/count?done=' + encodeURIComponent(String(b.count ?? '')) : '/temple/prasada' }); },
  '/v1/prasada/orders': async (h, s, b) => { const r = await h.prasada.issueOrder(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: b.returnTo === 'order' ? '/temple/prasada/order?done=' + encodeURIComponent(r.order.orderNumber) : '/temple/prasada' }); },
  '/v1/rituals/deity/online/suspend': async (h, s, b) => ok(200, await h.stayGovernance.suspendDeityOnline(s, b)),
  '/v1/prasada/online/suspend': async (h, s, b) => ok(200, { ...await h.stayGovernance.suspendMealOnline(s, b), drawerUrl: '/temple/prasada/setup' }),
  '/v1/prasada/slots/close': async (h, s, b) => ok(200, { ...await h.prasada.closeService(s, b), drawerUrl: '/temple/prasada/setup' }),
  '/v1/prasada/coupons/reprint': async (h, s, b) => { const r = await h.prasada.reprint(s, b); return ok(200, { ...r, drawerUrl: '/temple/prasada/coupons/' + r.coupon.id }); },
  '/v1/prasada/coupons/reverse': async (h, s, b) => { const r = await h.prasada.reversePayment(s, b); return ok(200, { ...r, drawerUrl: '/temple/prasada/coupons/' + r.coupon.id }); },
  '/v1/prasada/coupons/uncollected': async (h, s, b) => { const r = await h.prasada.markUncollected(s, b); return ok(200, { ...r, drawerUrl: '/temple/prasada/coupons/' + r.coupon.id }); },
  '/v1/prasada/coupons/reissue': async (h, s, b) => { const r = await h.prasada.reissue(s, b); return ok(201, { ...r, drawerUrl: '/temple/prasada/coupons/' + r.coupon.id }); },
  '/v1/kitchen/plans/raise': async (h, s, b) => { const plan = await h.kitchen.raisePlan(s, b); return ok(200, { plan, drawerUrl: planUrl(plan.id) }); },
  '/v1/food/compliance': async (h, s, b) => ok(201, { record: await h.foodCompliance.record(s, b), drawerUrl: '/temple/kitchen/compliance' }),
  '/v1/food/compliance/verify': async (h, s, b) => ok(200, { record: await h.foodCompliance.verify(s, b), drawerUrl: '/temple/kitchen/compliance' }),
  '/v1/food/settings': async (h, s, b) => ok(200, { settings: await h.foodCompliance.setRule(s, b), drawerUrl: '/temple/kitchen/compliance' }),
  '/v1/food/sponsor/link': async (h, s, b) => ok(201, { ...await h.foodSponsorship.link(s, b), drawerUrl: '/temple/prasada/times' }),
  '/v1/food/sponsor/review': async (h, s, b) => ok(200, { ...await h.foodSponsorship.review(s, b), drawerUrl: '/temple/prasada/times' }),
  '/v1/food/sponsor/move': async (h, s, b) => ok(200, { ...await h.foodSponsorship.move(s, b), drawerUrl: '/temple/prasada/times' }),
  '/v1/food/sponsor/release': async (h, s, b) => ok(200, { ...await h.foodSponsorship.release(s, b), drawerUrl: '/temple/prasada/times' }),
  '/v1/kitchen/entries': async (h, s, b) => ok(201, { entry: await h.foodCompliance.enter(s, b), drawerUrl: '/temple/kitchen/compliance' }),
  '/v1/kitchen/entries/exit': async (h, s, b) => ok(200, { entry: await h.foodCompliance.exit(s, b), drawerUrl: '/temple/kitchen/compliance' }),
  '/v1/kitchen/quality': async (h, s, b) => { const batch = await h.kitchen.quality(s, b); return ok(200, { batch, drawerUrl: planUrl(batch.planId) }); },
  '/v1/kitchen/plans/close': async (h, s, b) => { const plan = await h.kitchen.closePlan(s, b); return ok(200, { plan, drawerUrl: planUrl(plan.id) }); },
  // Online payments (staff side; the provider callback is a separate server-to-server route)
  '/v1/hospitality/payments/simulate': async (h, s, b) => {
    if (!h.payments?.simulatorEnabled) throw new AccessError(404, 'not_found');
    const result = await h.payments.simulate(s, b);
    const order = typeof b.order === 'string' ? await h.payments.order(s, b.order) : null;
    return ok(result.status, { ...result.body, ...(order ? { drawerUrl: targetUrl(order.target, order.targetId) } : {}) });
  },
  '/v1/hospitality/payments/refund-check': async (h, s, b) => {
    if (!h.payments) throw new AccessError(404, 'not_found');
    return ok(200, { order: await h.payments.checkRefund(s, b), drawerUrl: hospitalityAccountsUrl });
  },
  '/v1/hospitality/payments/refund-decide': async (h, s, b) => {
    if (!h.payments) throw new AccessError(404, 'not_found');
    return ok(200, { order: await h.payments.decideRefund(s, b), drawerUrl: hospitalityAccountsUrl });
  },
  '/v1/refund-approvals/check': async (h, s, b) => ok(200, { approval: await h.refundApprovals.check(s, b), drawerUrl: hospitalityAccountsUrl }),
  '/v1/refund-approvals/decide': async (h, s, b) => ok(200, { approval: await h.refundApprovals.decide(s, b), drawerUrl: hospitalityAccountsUrl }),
  '/v1/hospitality/payments/refund-retry': async (h, s, b) => {
    if (!h.payments) throw new AccessError(404, 'not_found');
    return ok(200, { order: await h.payments.retryRefund(s, b), drawerUrl: hospitalityAccountsUrl });
  },
  // Accounts
  '/v1/hospitality/accounts/deposits': async (h, s, b) => ok(201, { deposit: await h.accounts.recordDeposit(s, b), drawerUrl: hospitalityAccountsUrl }),
  '/v1/hospitality/accounts/settlements': async (h, s, b) => ok(201, { settlement: await h.accounts.recordSettlement(s, b), drawerUrl: hospitalityAccountsUrl }),
  '/v1/hospitality/accounts/exceptions/resolve': async (h, s, b) => ok(200, { exception: await h.accounts.resolveException(s, b), drawerUrl: hospitalityAccountsUrl }),
  '/v1/hospitality/accounts/refunds/pay': async (h, s, b) => ok(200, { ...(await h.accounts.payRefund(s, b)), drawerUrl: hospitalityAccountsUrl }),
  '/v1/hospitality/accounts/maps': async (h, s, b) => ok(201, { map: await h.accounts.proposeMap(s, b), drawerUrl: hospitalityAccountsUrl }),
  '/v1/hospitality/accounts/maps/decide': async (h, s, b) => ok(200, { map: await h.accounts.decideMap(s, b), drawerUrl: hospitalityAccountsUrl }),
  '/v1/hospitality/accounts/reverse': async (h, s, b) => { const r = await h.accounts.reverseEntry(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: hospitalityAccountsUrl }); },
  '/v1/hospitality/accounts/exports': async (h, s, b) => { const r = await h.accounts.exportEntries(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: hospitalityAccountsUrl }); },
  // Guest ID (the response never carries the number except the explicit reveal)
  '/v1/accommodation/guest-id': async (h, s, b) => { const r = await h.guestIds.capture(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: bookingUrl(String(b.booking)) }); },
  '/v1/accommodation/guest-id/reveal': async (h, s, b) => ok(200, { ...(await h.guestIds.reveal(s, b)) }),
  // Slips
  '/v1/hospitality/slips/print': async (h, s, b) => { const r = await h.slips.printOriginal(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: targetUrl(r.job.kind, r.job.targetId) }); },
  '/v1/hospitality/slips/retry': async (h, s, b) => { const r = await h.slips.retry(s, b); return ok(200, { ...r, drawerUrl: targetUrl(r.job.kind, r.job.targetId) }); },
  '/v1/hospitality/slips/reprints': async (h, s, b) => { const r = await h.slips.requestReprint(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: targetUrl(r.reprint.kind, r.reprint.targetId) }); },
  '/v1/hospitality/slips/reprints/decide': async (h, s, b) => { const r = await h.slips.decideReprint(s, b); return ok(200, { ...r, drawerUrl: targetUrl(r.reprint.kind, r.reprint.targetId) }); },
  '/v1/hospitality/slips/reprints/print': async (h, s, b) => { const r = await h.slips.printReprint(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: targetUrl(r.job.kind, r.job.targetId) }); },
  // Procurement and stores (module 7)
  '/v1/stores/requests': async (h, s, b) => { const r = await h.stores.createRequest(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: storesRequestUrl(r.request.id) }); },
  '/v1/stores/requests/decide': async (h, s, b) => { const request = await h.stores.decideRequest(s, b); return ok(200, { request, drawerUrl: storesRequestUrl(request.id) }); },
  '/v1/stores/receipts': async (h, s, b) => { const r = await h.stores.receive(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: storesRequestUrl(r.receipt.requestId) }); },
  '/v1/stores/issues': async (h, s, b) => { const r = await h.stores.issue(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: storesLotUrl(r.issue.storesLotId) }); },
  // M07-02: quality checks, returns, transfers, counts and issue acknowledgement.
  '/v1/stores/qc': async (h, s, b) => { const r = await h.storesOps.qualityCheck(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: storesLotUrl(r.movement.storesLotId) }); },
  '/v1/stores/returns': async (h, s, b) => { const r = await h.storesOps.returnToSupplier(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: storesLotUrl(r.movement.storesLotId) }); },
  '/v1/stores/transfers': async (h, s, b) => { const r = await h.storesOps.dispatchTransfer(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: storesLotUrl(r.movement.storesLotId) }); },
  '/v1/stores/transfers/receive': async (h, s, b) => { const r = await h.storesOps.receiveTransfer(s, b); return ok(200, { ...r, drawerUrl: storesLotUrl(r.movement.storesLotId) }); },
  '/v1/stores/transfers/reject': async (h, s, b) => ok(200, await h.storesOps.closeTransfer(s, b, 'reject')),
  '/v1/stores/transfers/cancel': async (h, s, b) => ok(200, await h.storesOps.closeTransfer(s, b, 'cancel')),
  '/v1/stores/transfers/resolve': async (h, s, b) => ok(200, await h.storesOps.resolveTransfer(s, b)),
  '/v1/stores/returns/credit': async (h, s, b) => ok(200, await h.storesOps.creditReturn(s, b)),
  '/v1/stores/stocktakes': async (h, s, b) => { const r = await h.storesStocktake.open(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/stores/stocktakes/count': async (h, s, b) => ok(200, await h.storesStocktake.count(s, b)),
  '/v1/stores/stocktakes/submit': async (h, s, b) => ok(200, await h.storesStocktake.submit(s, b)),
  '/v1/stores/stocktakes/decide': async (h, s, b) => ok(200, await h.storesStocktake.decide(s, b)),
  '/v1/stores/counts': async (h, s, b) => { const r = await h.storesOps.count(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: storesLotUrl(r.movement.storesLotId) }); },
  '/v1/stores/counts/decide': async (h, s, b) => { const r = await h.storesOps.decideCount(s, b); return ok(200, { ...r, drawerUrl: storesLotUrl(r.movement.storesLotId) }); },
  '/v1/stores/issues/acknowledge': async (h, s, b) => { const r = await h.storesOps.acknowledge(s, b); return ok(200, { ...r, drawerUrl: storesUrl }); },
  // Red Team Phase 7: catalogue, material requests, disposal, opening balance.
  '/v1/stores/items': async (h, s, b) => { const r = await h.storesLedger.proposeItem(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: storesLedgerUrl }); },
  '/v1/stores/items/decide': async (h, s, b) => ok(200, { item: await h.storesLedger.decideItem(s, b), drawerUrl: storesLedgerUrl }),
  '/v1/stores/items/conversion': async (h, s, b) => ok(200, { item: await h.storesLedger.changeConversion(s, b), drawerUrl: storesLedgerUrl }),
  '/v1/stores/material': async (h, s, b) => { const r = await h.storesLedger.createMaterialRequest(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: storesLedgerUrl }); },
  '/v1/stores/material/reserve': async (h, s, b) => ok(200, { ...await h.storesLedger.reserveMaterial(s, b), drawerUrl: storesLedgerUrl }),
  '/v1/stores/material/cancel': async (h, s, b) => ok(200, { request: await h.storesLedger.cancelMaterialRequest(s, b), drawerUrl: storesLedgerUrl }),
  '/v1/stores/material/return': async (h, s, b) => { const r = await h.storesLedger.returnMaterial(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: storesLedgerUrl }); },
  '/v1/stores/material/verify': async (h, s, b) => ok(200, { ...await h.storesLedger.verifyReturn(s, b), drawerUrl: storesLedgerUrl }),
  '/v1/stores/material/waste': async (h, s, b) => ok(200, { ...await h.storesLedger.recordWaste(s, b), drawerUrl: storesLedgerUrl }),
  '/v1/stores/material/close': async (h, s, b) => ok(200, { request: await h.storesLedger.closeMaterialRequest(s, b), drawerUrl: storesLedgerUrl }),
  '/v1/stores/receipts/verify': async (h, s, b) => ok(200, { ...await h.storesLedger.verifyReceipt(s, b), drawerUrl: storesLedgerUrl }),
  '/v1/stores/receipts/resolve': async (h, s, b) => ok(200, { ...await h.storesLedger.resolveDispute(s, b), drawerUrl: storesLedgerUrl }),
  '/v1/procurement/vendor-payments': async (h, s, b) => { const r = await h.vendorPayments.propose(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: storesLedgerUrl }); },
  '/v1/procurement/vendor-payments/decide': async (h, s, b) => ok(200, { payment: await h.vendorPayments.decidePayment(s, b), drawerUrl: storesLedgerUrl }),
  '/v1/stores/emergency': async (h, s, b) => { const r = await h.emergency.raise(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/stores/emergency/decide': async (h, s, b) => ok(200, await h.emergency.decide(s, b)),
  '/v1/stores/emergency/review': async (h, s, b) => ok(200, await h.emergency.review(s, b)),
  '/v1/stores/emergency/policy': async (h, s, b) => { const r = await h.emergency.proposePolicy(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/stores/emergency/policy/decide': async (h, s, b) => ok(200, await h.emergency.decidePolicy(s, b)),
  '/v1/stores/disposals': async (h, s, b) => { const r = await h.storesLedger.proposeDisposal(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: storesLedgerUrl }); },
  '/v1/stores/disposals/decide': async (h, s, b) => ok(200, { disposal: await h.storesLedger.decideDisposal(s, b), drawerUrl: storesLedgerUrl }),
  '/v1/stores/opening': async (h, s, b) => ok(200, { ...await h.storesLedger.recogniseKitchenStock(s, b), drawerUrl: storesLedgerUrl }),
  '/v1/stores/opening/cost': async (h, s, b) => ok(200, await h.storesLedger.recordOpeningCost(s, b)),
  // Pre-GCP batch 4: procurement (M07-01, M07-03, M12-02).
  '/v1/procurement/budgets': async (h, s, b) => { const r = await h.procurement.recordBudget(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: procurementUrl }); },
  '/v1/procurement/budgets/decide': async (h, s, b) => ok(200, { ...await h.procurement.decideBudget(s, b), drawerUrl: procurementUrl }),
  '/v1/procurement/indents': async (h, s, b) => { const r = await h.procurement.raiseIndent(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: procurementUrl }); },
  '/v1/procurement/indents/decide': async (h, s, b) => ok(200, { ...await h.procurement.decideIndent(s, b), drawerUrl: procurementUrl }),
  '/v1/procurement/quotes': async (h, s, b) => { const r = await h.procurement.recordQuote(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: procurementUrl }); },
  '/v1/procurement/orders': async (h, s, b) => { const r = await h.procurement.prepareOrder(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: procurementUrl }); },
  '/v1/procurement/orders/amend': async (h, s, b) => ok(200, { ...await h.procurement.proposeAmendment(s, b), drawerUrl: procurementUrl }),
  '/v1/procurement/orders/amend/decide': async (h, s, b) => ok(200, { ...await h.procurement.decideAmendment(s, b), drawerUrl: procurementUrl }),
  '/v1/procurement/orders/decide': async (h, s, b) => ok(200, { ...await h.procurement.decideOrder(s, b), drawerUrl: procurementUrl }),
  '/v1/procurement/consumables/receive': async (h, s, b) => { const r = await h.procurement.receiveConsumables(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: procurementUrl }); },
  '/v1/procurement/invoices': async (h, s, b) => { const r = await h.procurement.recordInvoice(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: procurementUrl }); },
  '/v1/procurement/invoices/decide': async (h, s, b) => ok(200, { ...await h.procurement.decideInvoice(s, b), drawerUrl: procurementUrl }),
  '/v1/procurement/invoices/exceptions/decide': async (h, s, b) => ok(200, { ...await h.procurement.decideException(s, b), drawerUrl: procurementUrl }),
  '/v1/procurement/invoices/release': async (h, s, b) => ok(200, { ...await h.procurement.releasePayment(s, b), drawerUrl: procurementUrl }),
  '/v1/procurement/onboarding': async (h, s, b) => { const r = await h.procurement.recordOnboarding(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: procurementUrl }); },
  '/v1/procurement/onboarding/decide': async (h, s, b) => ok(200, { ...await h.procurement.decideOnboarding(s, b), drawerUrl: procurementUrl }),
  // Pre-GCP batch 4 (M16-01): tender market.
  '/v1/tenders/envelopes': async (h, s, b) => ok(200, { ...await h.tenderMarket.setEnvelopes(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/bids/submit': async (h, s, b) => { const r = await h.tenderMarket.submitBid(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: tenderMarketUrl }); },
  '/v1/tenders/open-financial': async (h, s, b) => ok(200, { ...await h.tenderMarket.openFinancial(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/auction/start': async (h, s, b) => ok(200, { ...await h.tenderMarket.startAuction(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/auction/bid': async (h, s, b) => ok(200, { ...await h.tenderMarket.auctionBid(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/auction/close': async (h, s, b) => ok(200, { ...await h.tenderMarket.closeAuction(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/rate-contracts': async (h, s, b) => { const r = await h.tenderMarket.createRateContract(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: tenderMarketUrl }); },
  '/v1/tenders/rate-contracts/execute': async (h, s, b) => ok(200, { ...await h.tenderMarket.executeRateContract(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/concessions': async (h, s, b) => { const r = await h.tenderMarket.createConcession(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: tenderMarketUrl }); },
  '/v1/tenders/concessions/bid': async (h, s, b) => ok(200, { ...await h.tenderMarket.concessionBid(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/concessions/award': async (h, s, b) => ok(200, { ...await h.tenderMarket.awardConcession(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/clarifications': async (h, s, b) => { const r = await h.tenderControls.ask(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: tenderMarketUrl }); },
  '/v1/tenders/clarifications/answer': async (h, s, b) => ok(200, { ...await h.tenderControls.answer(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/challenges': async (h, s, b) => ok(201, { ...await h.tenderControls.challenge(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/challenges/decide': async (h, s, b) => ok(200, { ...await h.tenderControls.decideChallenge(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/securities/emd-release': async (h, s, b) => ok(200, { ...await h.tenderControls.releaseEmd(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/securities/emd-forfeit': async (h, s, b) => ok(200, { ...await h.tenderControls.forfeitEmd(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/securities/performance': async (h, s, b) => ok(201, { ...await h.tenderControls.recordPerformanceSecurity(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/securities/performance-release': async (h, s, b) => ok(200, { ...await h.tenderControls.releasePerformanceSecurity(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/tenders/retender': async (h, s, b) => ok(201, { ...await h.tenderControls.retender(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/works/defects': async (h, s, b) => { const r = await h.tenderControls.reportDefect(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: tenderMarketUrl }); },
  '/v1/works/defects/rectify': async (h, s, b) => ok(200, { ...await h.tenderControls.rectifyDefect(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/works/defects/verify': async (h, s, b) => ok(200, { ...await h.tenderControls.verifyDefect(s, b), drawerUrl: tenderMarketUrl }),
  '/v1/maintenance/bills': async (h, s, b) => { const r = await h.maintenanceBills.submit(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: procurementUrl + '/maintenance' }); },
  '/v1/maintenance/bills/verify': async (h, s, b) => ok(200, { ...await h.maintenanceBills.verify(s, b), drawerUrl: procurementUrl + '/maintenance' }),
  '/v1/maintenance/bills/decide': async (h, s, b) => ok(200, { ...await h.maintenanceBills.decide(s, b), drawerUrl: procurementUrl + '/maintenance' }),
  '/v1/maintenance/bills/release': async (h, s, b) => ok(200, { ...await h.maintenanceBills.release(s, b), drawerUrl: procurementUrl + '/maintenance' }),
  '/v1/maintenance/reworks': async (h, s, b) => { const r = await h.maintenanceBills.raiseRework(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: procurementUrl + '/maintenance' }); },
  '/v1/maintenance/reworks/rectify': async (h, s, b) => ok(200, { ...await h.maintenanceBills.rectifyRework(s, b), drawerUrl: procurementUrl + '/maintenance' }),
  '/v1/maintenance/reworks/accept': async (h, s, b) => ok(200, { ...await h.maintenanceBills.acceptRework(s, b), drawerUrl: procurementUrl + '/maintenance' }),
  // Temple asset register and maintenance (module 8)
  '/v1/assets/register': async (h, s, b) => { const r = await h.assets.register(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: assetUrl(r.asset.id) }); },
  '/v1/assets/custody': async (h, s, b) => { const r = await h.assets.assignCustody(s, b); return ok(200, { ...r, drawerUrl: assetUrl(r.asset.id) }); },
  '/v1/assets/verify': async (h, s, b) => { const r = await h.assets.verify(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: assetUrl(r.verification.assetId) }); },
  '/v1/assets/faults': async (h, s, b) => { const r = await h.assets.reportFault(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: workOrderUrl(r.workOrder.id) }); },
  '/v1/assets/work-orders/assign': async (h, s, b) => { const r = await h.assets.assign(s, b); return ok(200, { ...r, drawerUrl: workOrderUrl(r.workOrder.id) }); },
  '/v1/assets/work-orders/repair': async (h, s, b) => { const r = await h.assets.recordRepair(s, b); return ok(200, { ...r, drawerUrl: workOrderUrl(r.workOrder.id) }); },
  '/v1/assets/work-orders/sign-off': async (h, s, b) => { const r = await h.assets.signOff(s, b); return ok(200, { ...r, drawerUrl: workOrderUrl(r.workOrder.id) }); },
  // Temple property and lease revenue (module 9)
  '/v1/estate/properties': async (h, s, b) => { const r = await h.estate.registerProperty(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: propertyUrl(r.property.id) }); },
  '/v1/estate/leases': async (h, s, b) => { const r = await h.estate.proposeLease(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: leaseUrl(r.lease.id) }); },
  '/v1/estate/leases/decide': async (h, s, b) => { const r = await h.estate.decideLease(s, b); return ok(200, { ...r, drawerUrl: leaseUrl(r.lease.id) }); },
  '/v1/estate/demands': async (h, s, b) => { const r = await h.estate.raiseDemand(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: demandUrl(r.demand.id) }); },
  '/v1/estate/receipts': async (h, s, b) => { const r = await h.estate.recordReceipt(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: demandUrl(r.demand.id) }); },
  // Devotee support and grievances (module 10). The help desk receives the access code once, to hand to the devotee.
  '/v1/grievances/cases': async (h, s, b) => { const r = await h.grievances.recordForDevotee(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: grievanceUrl(r.case.id, 'issued=1') }); },
  '/v1/grievances/cases/assign': async (h, s, b) => { const r = await h.grievances.assign(s, b); return ok(200, { ...r, drawerUrl: grievanceUrl(r.case.id) }); },
  '/v1/grievances/cases/notes': async (h, s, b) => { const r = await h.grievances.addNote(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: grievanceUrl(r.case.id) }); },
  '/v1/grievances/cases/respond': async (h, s, b) => { const r = await h.grievances.respond(s, b); return ok(200, { ...r, drawerUrl: grievanceUrl(r.case.id) }); },
  '/v1/grievances/cases/resolve': async (h, s, b) => { const r = await h.grievances.resolve(s, b); return ok(200, { ...r, drawerUrl: grievanceUrl(r.case.id) }); },
  // Calendar and ritual fulfilment (module 11)
  '/v1/rituals/occurrences': async (h, s, b) => { const r = await h.rituals.schedule(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: r.occurrences.length === 1 ? occurrenceUrl(r.occurrences[0].id) : seriesUrl(r.series.id) }); },
  '/v1/rituals/assign': async (h, s, b) => { const r = await h.rituals.assign(s, b); return ok(200, { ...r, drawerUrl: occurrenceUrl(r.occurrence.id) }); },
  '/v1/rituals/fulfil': async (h, s, b) => { const r = await h.rituals.fulfil(s, b); return ok(200, { ...r, drawerUrl: occurrenceUrl(r.occurrence.id) }); },
  '/v1/rituals/cancel': async (h, s, b) => { const r = await h.rituals.cancel(s, b); try { await h.ritualPrasada.cancelPendingOf(s, r.occurrence.id, 'not_performed', 'The ritual was cancelled'); } catch { /* the ritual is cancelled either way; a retry of the cancel finishes this */ } return ok(200, { ...r, drawerUrl: occurrenceUrl(r.occurrence.id) }); },
  '/v1/rituals/blackouts': async (h, s, b) => { const r = await h.rituals.declareBlackout(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: blackoutsUrl }); },
  '/v1/rituals/blackouts/lift': async (h, s, b) => { const r = await h.rituals.liftBlackout(s, b); return ok(200, { ...r, drawerUrl: blackoutsUrl }); },
  '/v1/rituals/bookings/open': async (h, s, b) => { const r = await h.ritualLifecycle.openBookings(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: occurrenceUrl(r.occurrence.id) }); },
  '/v1/rituals/stage': async (h, s, b) => { const r = await h.ritualLifecycle.setStage(s, b); return ok(200, { ...r, drawerUrl: occurrenceUrl(r.occurrence.id) }); },
  '/v1/rituals/exception/resolve': async (h, s, b) => { const r = await h.ritualLifecycle.resolveException(s, b); return ok(200, { ...r, drawerUrl: occurrenceUrl(r.occurrence.id) }); },
  '/v1/rituals/bookings/resolve': async (h, s, b) => { const r = await h.ritualLifecycle.resolveBooking(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/rituals/outcomes': async (h, s, b) => {
    const r = await h.ritualLifecycle.recordOutcome(s, b);
    // A devotee who was absent, or a booking not performed, gets no seva prasada: its packets go back at once instead of staying pending for ever.
    const outcome = (b as { outcome?: unknown }).outcome;
    if ((outcome === 'absent' || outcome === 'unfulfilled') && typeof b.booking === 'string' && typeof b.requestKey === 'string') {
      try { await h.ritualPrasada.cancel(s, { booking: b.booking, cause: outcome === 'absent' ? 'absent' : 'not_performed', reason: typeof b.note === 'string' && b.note.trim().length >= 5 ? b.note : 'Recorded as ' + outcome + ' (no prasada)', requestKey: (b.requestKey as string).slice(0, 40) + '-pc' }); } catch { /* no entitlement for this booking, or already cancelled */ }
    }
    return ok(r.replayed ? 200 : 201, r);
  },
  '/v1/rituals/leave': async (h, s, b) => { const r = await h.ritualLeave.recordLeave(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/rituals/leave/cancel': async (h, s, b) => ok(200, await h.ritualLeave.cancelLeave(s, b)),
  '/v1/rituals/substitution': async (h, s, b) => { const r = await h.ritualLeave.propose(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/rituals/substitution/decide': async (h, s, b) => ok(200, await h.ritualLeave.decide(s, b)),
  '/v1/rituals/substitution/withdraw': async (h, s, b) => ok(200, await h.ritualLeave.withdraw(s, b)),
  '/v1/rituals/concession': async (h, s, b) => { const r = await h.ritualConcessions.propose(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/rituals/concession/decide': async (h, s, b) => ok(200, await h.ritualConcessions.decide(s, b)),
  '/v1/rituals/concession/cancel': async (h, s, b) => ok(200, await h.ritualConcessions.cancel(s, b)),
  '/v1/rituals/concession/complete': async (h, s, b) => ok(200, await h.ritualConcessions.complete(s, b)),
  '/v1/rituals/series/decide': async (h, s, b) => ok(200, await h.ritualLifecycle.decideSeries(s, b)),
  '/v1/rituals/prasada/grant': async (h, s, b) => { const r = await h.ritualPrasada.grant(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/rituals/prasada/release': async (h, s, b) => ok(200, await h.ritualPrasada.release(s, b)),
  '/v1/rituals/prasada/cancel': async (h, s, b) => ok(200, await h.ritualPrasada.cancel(s, b)),
  '/v1/rituals/prasada/move': async (h, s, b) => ok(200, await h.ritualPrasada.move(s, b)),
  // Phase 8: every step answers with the materials page of its occurrence (drawerUrl), so the browser lands where the next person acts.
  '/v1/rituals/materials/plan': async (h, s, b) => { const r = await h.ritualMaterials.plan(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: ritualMaterialsUrl(r.request!.ritual!.occurrenceId) }); },
  '/v1/rituals/materials/reserve': async (h, s, b) => { const r = await h.storesLedger.reserveMaterial(s, b); return ok(200, { ...r, drawerUrl: ritualMaterialsUrl(await h.ritualMaterials.occurrenceOf(s, b.materialRequest)) }); },
  '/v1/rituals/materials/issue': async (h, s, b) => { const r = await h.ritualMaterials.issue(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: ritualMaterialsUrl(r.request!.ritual!.occurrenceId) }); },
  '/v1/rituals/materials/acknowledge': async (h, s, b) => { const r = await h.ritualMaterials.acknowledge(s, b); return ok(200, { ...r, drawerUrl: ritualMaterialsUrl(r.issue.occurrenceId!) }); },
  '/v1/rituals/materials/consume': async (h, s, b) => { const r = await h.ritualMaterials.consume(s, b); return ok(200, { ...r, drawerUrl: ritualMaterialsUrl(r.request.ritual!.occurrenceId) }); },
  '/v1/rituals/materials/waste': async (h, s, b) => { const r = await h.ritualMaterials.waste(s, b); return ok(200, { ...r, drawerUrl: ritualMaterialsUrl(r.request.ritual!.occurrenceId) }); },
  '/v1/rituals/materials/return': async (h, s, b) => { const r = await h.ritualMaterials.returnUnused(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: ritualMaterialsUrl(r.request.ritual!.occurrenceId) }); },
  '/v1/rituals/materials/verify': async (h, s, b) => { const r = await h.ritualMaterials.verifyReturn(s, b); return ok(200, { ...r, drawerUrl: ritualMaterialsUrl(r.request.ritual!.occurrenceId) }); },
  '/v1/rituals/materials/close': async (h, s, b) => { const r = await h.ritualMaterials.close(s, b); return ok(200, { ...r, drawerUrl: ritualMaterialsUrl(r.request.ritual!.occurrenceId) }); },
  '/v1/rituals/reschedule': async (h, s, b) => { const r = await h.rituals.reschedule(s, b); return ok(200, { ...r, drawerUrl: occurrenceUrl(r.occurrence.id) }); },
  // Calendar sources: statewide panchanga editions (Ministry) and temple utsava calendars, two-person approval and temple adoption.
  '/v1/rituals/sources': async (h, s, b) => { const r = await h.rituals.config.proposeSource(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: r.source.scope === 'state' ? ministrySourceUrl(r.source.id) : ritualSourceUrl(r.source.id) }); },
  '/v1/rituals/sources/decide': async (h, s, b) => { const r = await h.rituals.config.decideSource(s, b); return ok(200, { ...r, drawerUrl: ministrySourceUrl(r.source.id) }); },
  '/v1/rituals/sources/adopt': async (h, s, b) => { const r = await h.rituals.config.adoptSource(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: ritualSourcesUrl }); },
  // Priest qualifications (recorded, verified by a different approver, revoked) and the qualifications each seva requires.
  '/v1/rituals/qualifications': async (h, s, b) => { const r = await h.rituals.config.recordQualification(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: qualificationsUrl }); },
  '/v1/rituals/qualifications/verify': async (h, s, b) => { const r = await h.rituals.config.verifyQualification(s, b); return ok(200, { ...r, drawerUrl: qualificationsUrl }); },
  '/v1/rituals/qualifications/revoke': async (h, s, b) => { const r = await h.rituals.config.revokeQualification(s, b); return ok(200, { ...r, drawerUrl: qualificationsUrl }); },
  '/v1/rituals/seva-profiles': async (h, s, b) => { const r = await h.rituals.config.setSevaProfile(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: qualificationsUrl }); },
  '/v1/rituals/notifications/read': async (h, s, b) => { const r = await h.rituals.markRead(s, b); return ok(200, { ...r, drawerUrl: inboxUrl }); },
  // Deity Home Booking (Calendar & Rituals): deities and day rates, visits from booking to return (src/deity-visits.ts).
  '/v1/deity-visits/deities': async (h, s, b) => { const r = await h.deityVisits.addDeity(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: deitiesUrl }); },
  '/v1/deity-visits/deities/rate': async (h, s, b) => { const r = await h.deityVisits.changeRate(s, b); return ok(200, { ...r, drawerUrl: deitiesUrl }); },
  '/v1/deity-visits/deities/decide': async (h, s, b) => { const r = await h.deityVisits.decideRate(s, b); return ok(200, { ...r, drawerUrl: deitiesUrl }); },
  '/v1/deity-visits/deities/status': async (h, s, b) => { const r = await h.deityVisits.setDeityStatus(s, b); return ok(200, { ...r, drawerUrl: deitiesUrl }); },
  '/v1/deity-visits': async (h, s, b) => { const r = await h.deityVisits.book(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: deityVisitUrl(r.visit.id) }); },
  '/v1/deity-visits/pay': async (h, s, b) => { const r = await h.deityVisits.pay(s, b); return ok(200, { ...r, drawerUrl: deityVisitUrl(r.visit.id) }); },
  '/v1/deity-visits/send': async (h, s, b) => { const r = await h.deityVisits.sendOut(s, b); return ok(200, { ...r, drawerUrl: deityVisitUrl(r.visit.id) }); },
  '/v1/deity-visits/return': async (h, s, b) => { const r = await h.deityVisits.bringBack(s, b); return ok(200, { ...r, drawerUrl: deityVisitUrl(r.visit.id) }); },
  '/v1/deity-visits/settle': async (h, s, b) => { const r = await h.deityVisits.settleIssue(s, b); return ok(200, { ...r, drawerUrl: deityVisitUrl(r.visit.id) }); },
  '/v1/deity-visits/cancel': async (h, s, b) => { const r = await h.deityVisits.cancel(s, b); return ok(200, { ...r, drawerUrl: deityVisitUrl(r.visit.id) }); },
  '/v1/deity-visits/refund': async (h, s, b) => { const r = await h.deityVisits.decideRefund(s, b); return ok(200, { ...r, drawerUrl: deityVisitUrl(r.visit.id) }); },
  // Staff & Governance, workforce side (module 17)
  '/v1/staffing/org/units': async (h, s, b) => { const r = await h.staffing.createUnit(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/org/positions': async (h, s, b) => { const r = await h.staffing.createPosition(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/org/reports-to': async (h, s, b) => { const r = await h.staffing.setReportsTo(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/org/hold': async (h, s, b) => { const r = await h.staffing.holdPosition(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/delegations': async (h, s, b) => { const r = await h.staffing.proposeDelegation(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/delegations/decide': async (h, s, b) => { const r = await h.staffing.decideDelegation(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/delegations/activate': async (h, s, b) => { const r = await h.staffing.activateDelegation(s, b); return ok(200, { ...r, staffUrl: '/temple/staffing' }); },
  '/v1/staffing/delegations/revoke': async (h, s, b) => { const r = await h.staffing.revokeDelegation(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/workers': async (h, s, b) => { const r = await h.staffing.registerWorker(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/workers/induct': async (h, s, b) => { const r = await h.staffing.recordInduction(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/workers/status': async (h, s, b) => { const r = await h.staffing.setWorkerStatus(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/shifts': async (h, s, b) => { const r = await h.staffing.createShift(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/shifts/assign': async (h, s, b) => { const r = await h.staffing.assignWorker(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/shifts/publish': async (h, s, b) => { const r = await h.staffing.publishShift(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/attendance': async (h, s, b) => { const r = await h.staffing.recordAttendance(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/attendance/correct': async (h, s, b) => { const r = await h.staffing.correctAttendance(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/payroll': async (h, s, b) => { const r = await h.staffing.proposePayroll(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/payroll/decide': async (h, s, b) => { const r = await h.staffing.decidePayroll(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/budgets': async (h, s, b) => { const r = await h.staffing.proposeBudget(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/budgets/decide': async (h, s, b) => { const r = await h.staffing.decideBudget(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  '/v1/staffing/budgets/actuals': async (h, s, b) => { const r = await h.staffing.recordActual(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  '/v1/contract-labour/budgets': async (h, s, b) => { const r = await h.staffing.proposeLabourBudget(s, rateRows(b)); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: staffUrl }); },
  '/v1/contract-labour/budgets/decide': async (h, s, b) => { const r = await h.staffing.decideLabourBudget(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  '/v1/contract-labour/engage': async (h, s, b) => { const r = await h.staffing.engageLabour(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: staffUrl }); },
  '/v1/contract-labour/close': async (h, s, b) => { const r = await h.staffing.closeLabour(s, b); return ok(200, { ...r, drawerUrl: staffUrl }); },
  // Staff & Governance (module 17)
  '/v1/governance/cases': async (h, s, b) => { const r = await h.governance.cases.draft(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: '@governance/cases/' + (r as any).case.id }); },
  '/v1/governance/cases/route': async (h, s, b) => { const r = await h.governance.cases.route(s, b); return ok(200, { ...r, drawerUrl: '@governance/cases/' + (r as any).case.id }); },
  '/v1/governance/cases/review': async (h, s, b) => { const r = await h.governance.cases.review(s, b); return ok(200, { ...r, drawerUrl: '@governance/cases/' + (r as any).case.id }); },
  '/v1/governance/cases/advise': async (h, s, b) => { const r = await h.governance.cases.advise(s, b); return ok(200, { ...r, drawerUrl: '@governance/cases/' + (r as any).case.id }); },
  '/v1/governance/cases/decide': async (h, s, b) => { const r = await h.governance.cases.decide(s, b); return ok(200, { ...r, drawerUrl: '@governance/cases/' + (r as any).case.id }); },
  '/v1/governance/cases/withdraw': async (h, s, b) => { const r = await h.governance.cases.withdraw(s, b); return ok(200, { ...r, drawerUrl: '@governance/cases/' + (r as any).case.id }); },
  '/v1/governance/court-orders': async (h, s, b) => { const r = await h.governance.cases.recordCourtOrder(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: '@governance/orders/' + (r as any).order.id }); },
  '/v1/governance/court-orders/change': async (h, s, b) => { const r = await h.governance.cases.changeCourtOrder(s, b); return ok(200, { ...r, drawerUrl: '@governance/orders/' + (r as any).order.id }); },
  '/v1/governance/court-orders/hearing': async (h, s, b) => { const r = await h.governance.cases.recordHearing(s, b); return ok(200, { ...r, drawerUrl: '@governance/orders/' + (r as any).order.id }); },
  '/v1/governance/court-orders/link': async (h, s, b) => { const r = await h.governance.cases.linkCourtOrder(s, b); return ok(200, { ...r, drawerUrl: '@governance/orders/' + (r as any).order.id }); },
  '/v1/governance/directions/report': async (h, s, b) => { const r = await h.governance.cases.report(s, b); return ok(200, { ...r, drawerUrl: '@governance/directions/' + (r as any).direction.id }); },
  '/v1/governance/directions/verify': async (h, s, b) => { const r = await h.governance.cases.verify(s, b); return ok(200, { ...r, drawerUrl: '@governance/directions/' + (r as any).direction.id }); },
  '/v1/governance/resolutions': async (h, s, b) => { const r = await h.governance.proposeResolution(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: '@governance/resolutions/' + (r as any).resolution.id }); },
  '/v1/governance/resolutions/vote': async (h, s, b) => { const r = await h.governance.vote(s, b); return ok(200, { ...r, drawerUrl: '@governance/resolutions/' + (r as any).resolution.id }); },
  '/v1/governance/resolutions/close': async (h, s, b) => { const r = await h.governance.closeVoting(s, b); return ok(200, { ...r, drawerUrl: '@governance/resolutions/' + (r as any).resolution.id }); },
  '/v1/governance/meetings': async (h, s, b) => { const r = await h.governance.scheduleMeeting(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: '@governance/meetings/' + (r as any).meeting.id }); },
  '/v1/governance/meetings/hold': async (h, s, b) => { const r = await h.governance.holdMeeting(s, b); return ok(200, { ...r, drawerUrl: '@governance/meetings/' + (r as any).meeting.id }); },
  '/v1/governance/meetings/minutes': async (h, s, b) => { const r = await h.governance.reviseMinutes(s, b); return ok(200, { ...r, drawerUrl: '@governance/meetings/' + (r as any).meeting.id }); },
  '/v1/governance/meetings/sign': async (h, s, b) => { const r = await h.governance.signMinutes(s, b); return ok(200, { ...r, drawerUrl: '@governance/meetings/' + (r as any).meeting.id }); },
  '/v1/governance/meetings/followups': async (h, s, b) => { const r = await h.governance.addFollowUp(s, b); return ok(200, { ...r, drawerUrl: '@governance/meetings/' + (r as any).meeting.id }); },
  '/v1/governance/meetings/followups/done': async (h, s, b) => { const r = await h.governance.completeFollowUp(s, b); return ok(200, { ...r, drawerUrl: '@governance/meetings/' + (r as any).meeting.id }); },
  '/v1/governance/resolutions/sign': async (h, s, b) => { const r = await h.governance.sign(s, b); return ok(200, { ...r, drawerUrl: '@governance/resolutions/' + (r as any).resolution.id }); },
  '/v1/governance/inspections': async (h, s, b) => { const r = await h.governance.recordInspection(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: '@governance/inspections/' + (r as any).inspection.id }); },
  '/v1/governance/inspections/recommend': async (h, s, b) => { const r = await h.governance.recommend(s, b); return ok(200, { ...r, drawerUrl: '@governance/inspections/' + (r as any).inspection.id }); },
  '/v1/governance/findings': async (h, s, b) => { const r = await h.governance.recordAuditFinding(s, b); return ok((r as { replayed?: boolean }).replayed ? 200 : 201, { ...r, drawerUrl: '@governance/findings/' + (r as any).finding.id }); },
  '/v1/governance/findings/respond': async (h, s, b) => { const r = await h.governance.respond(s, b); return ok(200, { ...r, drawerUrl: '@governance/findings/' + (r as any).finding.id }); },
  '/v1/governance/findings/close': async (h, s, b) => { const r = await h.governance.closeFinding(s, b); return ok(200, { ...r, drawerUrl: '@governance/findings/' + (r as any).finding.id }); },
  '/v1/governance/notifications/read': async (h, s, b) => { const r = await h.governance.markRead(s, b); return ok(200, { ...r, drawerUrl: '@governance/notifications/' + (r as any).notification.id }); },
  // Cleanliness and sanitation (module 12)
  '/v1/sanitation/areas': async (h, s, b) => { const r = await h.sanitation.createArea(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: areaUrl(r.area.id) }); },
  '/v1/sanitation/areas/update': async (h, s, b) => { const r = await h.sanitation.updateArea(s, b); return ok(200, { ...r, drawerUrl: areaUrl(r.area.id) }); },
  '/v1/sanitation/checklists': async (h, s, b) => { const r = await h.sanitation.draftChecklist(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: checklistUrl(r.checklist.id) }); },
  '/v1/sanitation/checklists/decide': async (h, s, b) => { const r = await h.sanitation.decideChecklist(s, b); return ok(200, { ...r, drawerUrl: checklistUrl(r.checklist.id) }); },
  '/v1/sanitation/rounds': async (h, s, b) => { const r = await h.sanitation.schedule(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: r.rounds.length === 1 ? roundUrl(r.rounds[0].id) : areaUrl(r.series.areaId) }); },
  '/v1/sanitation/rounds/assign': async (h, s, b) => { const r = await h.sanitation.assign(s, b); return ok(200, { ...r, drawerUrl: roundUrl(r.round.id) }); },
  '/v1/sanitation/rounds/cancel': async (h, s, b) => { const r = await h.sanitation.cancel(s, b); return ok(200, { ...r, drawerUrl: roundUrl(r.round.id) }); },
  '/v1/sanitation/rounds/submit': async (h, s, b) => { const r = await h.sanitation.submit(s, b); return ok(200, { ...r, drawerUrl: roundUrl(r.round.id) }); },
  '/v1/sanitation/rounds/inspect': async (h, s, b) => { const r = await h.sanitation.inspect(s, b); return ok(200, { ...r, drawerUrl: roundUrl(r.round.id) }); },
  '/v1/sanitation/rounds/reinspect': async (h, s, b) => { const r = await h.sanitation.reinspect(s, b); return ok(200, { ...r, drawerUrl: roundUrl(r.round.id) }); },
  '/v1/sanitation/rounds/reopen': async (h, s, b) => { const r = await h.sanitation.reopen(s, b); return ok(200, { ...r, drawerUrl: roundUrl(r.round.id) }); },
  '/v1/sanitation/actions/complete': async (h, s, b) => { const r = await h.sanitation.completeAction(s, b); return ok(200, { ...r, drawerUrl: actionUrl(r.action.id) }); },
  '/v1/sanitation/actions/reassign': async (h, s, b) => { const r = await h.sanitation.reassignAction(s, b); return ok(200, { ...r, drawerUrl: actionUrl(r.action.id) }); },
  '/v1/sanitation/notifications/read': async (h, s, b) => { const r = await h.sanitation.markRead(s, b); return ok(200, { ...r, drawerUrl: sanitationInboxUrl }); },
  // Contractor crews, invoices and simulated payouts (SN-13, SN-14).
  '/v1/sanitation/contracts': async (h, s, b) => { const r = await h.sanitationContracts.draft(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: contractsUrl }); },
  '/v1/sanitation/contracts/decide': async (h, s, b) => { const r = await h.sanitationContracts.decideContract(s, b); return ok(200, { ...r, drawerUrl: contractsUrl }); },
  '/v1/sanitation/contracts/status': async (h, s, b) => { const r = await h.sanitationContracts.setStatus(s, b); return ok(200, { ...r, drawerUrl: contractsUrl }); },
  '/v1/sanitation/invoices': async (h, s, b) => { const r = await h.sanitationContracts.recordInvoice(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: invoiceUrl(r.invoice.id) }); },
  '/v1/sanitation/invoices/decide': async (h, s, b) => { const r = await h.sanitationContracts.decideInvoice(s, b); return ok(200, { ...r, drawerUrl: invoiceUrl(r.invoice.id) }); },
  '/v1/sanitation/payouts': async (h, s, b) => { const r = await h.sanitationContracts.release(s, b); return ok(200, { ...r, drawerUrl: invoiceUrl(r.invoice.id) }); },
  // Cleaning consumables (SN-15).
  '/v1/sanitation/materials/request': async (h, s, b) => { const r = await h.sanitationMaterials.request(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/sanitation/materials/reserve': async (h, s, b) => ok(200, await h.storesLedger.reserveMaterial(s, b)),
  '/v1/sanitation/materials/issue': async (h, s, b) => { const r = await h.sanitationMaterials.issue(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/sanitation/materials/acknowledge': async (h, s, b) => ok(200, await h.sanitationMaterials.acknowledge(s, b)),
  '/v1/sanitation/materials/consume': async (h, s, b) => ok(200, await h.sanitationMaterials.consume(s, b)),
  '/v1/sanitation/materials/waste': async (h, s, b) => ok(200, await h.sanitationMaterials.waste(s, b)),
  '/v1/sanitation/materials/return': async (h, s, b) => { const r = await h.sanitationMaterials.returnUnused(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/sanitation/materials/verify': async (h, s, b) => ok(200, await h.sanitationMaterials.verifyReturn(s, b)),
  '/v1/sanitation/materials/close': async (h, s, b) => ok(200, await h.sanitationMaterials.close(s, b)),
  '/v1/sanitation/registers/waste': async (h, s, b) => { const r = await h.sanitationRegisters.waste(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/sanitation/registers/water': async (h, s, b) => { const r = await h.sanitationRegisters.water(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/sanitation/registers/water/release': async (h, s, b) => ok(200, await h.sanitationRegisters.releaseWater(s, b)),
  '/v1/sanitation/registers/pest': async (h, s, b) => { const r = await h.sanitationRegisters.pest(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/sanitation/registers/pest/resolve': async (h, s, b) => ok(200, await h.sanitationRegisters.resolvePest(s, b)),
  '/v1/sanitation/registers/pest/reopen': async (h, s, b) => ok(200, await h.sanitationRegisters.reopenPest(s, b)),
  '/v1/sanitation/registers/hazard': async (h, s, b) => { const r = await h.sanitationRegisters.hazard(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/sanitation/registers/hazard/close': async (h, s, b) => ok(200, await h.sanitationRegisters.closeHazard(s, b)),
  '/v1/sanitation/stock/migrate': async (h, s, b) => { const r = await h.sanitationStock.migrate(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/sanitation/stock/items': async (h, s, b) => { const r = await h.sanitationStock.createItem(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: itemUrl(r.item.id) }); },
  '/v1/sanitation/stock/receive': async (h, s, b) => { const r = await h.sanitationStock.receive(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: itemUrl(r.item.id) }); },
  '/v1/sanitation/stock/issue': async (h, s, b) => { const r = await h.sanitationStock.issue(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: stockUrl }); },
  '/v1/sanitation/stock/consume': async (h, s, b) => { const r = await h.sanitationStock.consume(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: r.move.roundId ? roundUrl(r.move.roundId) : stockUrl }); },
  '/v1/sanitation/stock/return': async (h, s, b) => { const r = await h.sanitationStock.returnStock(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: r.move.roundId ? roundUrl(r.move.roundId) : stockUrl }); },
  '/v1/sanitation/stock/adjust': async (h, s, b) => { const r = await h.sanitationStock.adjust(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: itemUrl(r.item.id) }); },
  // Sensors (SN-16): registration and changes by the executive officer (devices post to /v1/sanitation/sensors/readings with their own key).
  '/v1/sanitation/sensors': async (h, s, b) => { const r = await h.sanitationSensors.register(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: sensorUrl(r.sensor.id) }); },
  // Cleaning shifts, attendance and handover (Phase 10).
  '/v1/sanitation/shifts/plan': async (h, s, b) => { const r = await h.sanitationShifts.plan(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/sanitation/shifts/checkin': async (h, s, b) => ok(200, await h.sanitationShifts.checkIn(s, b)),
  '/v1/sanitation/shifts/checkout': async (h, s, b) => ok(200, await h.sanitationShifts.checkOut(s, b)),
  '/v1/sanitation/shifts/absent': async (h, s, b) => ok(200, await h.sanitationShifts.markAbsent(s, b)),
  '/v1/sanitation/shifts/replace': async (h, s, b) => { const r = await h.sanitationShifts.replace(s, b); return ok(r.replayed ? 200 : 201, r); },
  '/v1/sanitation/shifts/review': async (h, s, b) => ok(200, await h.sanitationShifts.review(s, b)),
  '/v1/sanitation/sensors/update': async (h, s, b) => { const r = await h.sanitationSensors.update(s, b); return ok(200, { ...r, drawerUrl: sensorUrl(r.sensor.id) }); },
  // Pilot rules (Ministry)
  '/v1/hospitality/rules/propose': async (h, s, b) => { const v = await h.rules.propose(s, b); return ok(201, { version: v, drawerUrl: ruleUrlOf(v.rule, v.jurisdiction) }); },
  '/v1/hospitality/rules/review': async (h, s, b) => { const v = await h.rules.review(s, b); return ok(200, { version: v, drawerUrl: ruleUrlOf(v.rule, v.jurisdiction) }); },
  '/v1/hospitality/rules/decide': async (h, s, b) => { const v = await h.rules.decide(s, b); return ok(200, { version: v, drawerUrl: ruleUrlOf(v.rule, v.jurisdiction) }); },
  // Jewellery and heritage (module 15)
  '/v1/heritage/intake': async (h, s, b) => heritageReply(await heritageOf(h).heritage.intake(s, b)),
  '/v1/heritage/valuation': async (h, s, b) => heritageReply({ valuable: await heritageOf(h).heritage.value(s, b) }),
  '/v1/heritage/revaluation/decide': async (h, s, b) => heritageReply({ valuable: await heritageOf(h).heritage.decideRevaluation(s, b) }),
  '/v1/heritage/issues': async (h, s, b) => heritageReply(await heritageOf(h).heritage.requestIssue(s, b)),
  '/v1/heritage/issues/authorise': async (h, s, b) => heritageReply({ issue: await heritageOf(h).heritage.authoriseIssue(s, b) }),
  '/v1/heritage/issues/cancel': async (h, s, b) => heritageReply({ issue: await heritageOf(h).heritage.cancelIssue(s, b) }),
  '/v1/heritage/issues/handover': async (h, s, b) => heritageReply({ issue: await heritageOf(h).heritage.handOver(s, b) }),
  '/v1/heritage/issues/acknowledge': async (h, s, b) => heritageReply({ issue: await heritageOf(h).heritage.acknowledge(s, b) }),
  '/v1/heritage/issues/return': async (h, s, b) => heritageReply({ issue: await heritageOf(h).heritage.offerReturn(s, b) }),
  '/v1/heritage/issues/receive': async (h, s, b) => heritageReply(await heritageOf(h).heritage.receiveReturn(s, b)),
  '/v1/heritage/inspections': async (h, s, b) => heritageReply(await heritageOf(h).heritageOps.startInspection(s, b)),
  '/v1/heritage/inspections/line': async (h, s, b) => heritageReply(await heritageOf(h).heritageOps.recordLine(s, b)),
  '/v1/heritage/inspections/submit': async (h, s, b) => heritageReply({ inspection: await heritageOf(h).heritageOps.submitInspection(s, b) }),
  '/v1/heritage/inspections/countersign': async (h, s, b) => heritageReply({ inspection: await heritageOf(h).heritageOps.countersignInspection(s, b) }),
  '/v1/heritage/discrepancies/respond': async (h, s, b) => heritageReply({ discrepancy: await heritageOf(h).heritageOps.respondDiscrepancy(s, b) }),
  '/v1/heritage/discrepancies/decide': async (h, s, b) => heritageReply({ discrepancy: await heritageOf(h).heritageOps.decideDiscrepancy(s, b) }),
  '/v1/heritage/coverages': async (h, s, b) => heritageReply(await heritageOf(h).heritageOps.proposeCoverage(s, b)),
  '/v1/heritage/coverages/renew': async (h, s, b) => heritageReply(await heritageOf(h).heritageOps.renewCoverage(s, b)),
  '/v1/heritage/coverages/decide': async (h, s, b) => heritageReply({ coverage: await heritageOf(h).heritageOps.decideCoverage(s, b) }),
  '/v1/heritage/coverages/bind': async (h, s, b) => heritageReply({ coverage: await heritageOf(h).heritageOps.bindCoverage(s, b) }),
  '/v1/heritage/incidents': async (h, s, b) => heritageReply(await heritageOf(h).heritageOps.reportIncident(s, b)),
  '/v1/heritage/incidents/note': async (h, s, b) => heritageReply({ incident: await heritageOf(h).heritageOps.investigate(s, b) }),
  '/v1/heritage/incidents/claim': async (h, s, b) => heritageReply({ incident: await heritageOf(h).heritageOps.lodgeClaim(s, b) }),
  '/v1/heritage/incidents/claim/decide': async (h, s, b) => heritageReply({ incident: await heritageOf(h).heritageOps.decideClaim(s, b) }),
  '/v1/heritage/incidents/recover': async (h, s, b) => heritageReply({ incident: await heritageOf(h).heritageOps.recoverItem(s, b) }),
  '/v1/heritage/incidents/repair': async (h, s, b) => heritageReply({ incident: await heritageOf(h).heritageOps.recordRepair(s, b) }),
  '/v1/heritage/incidents/close': async (h, s, b) => heritageReply({ incident: await heritageOf(h).heritageOps.closeIncident(s, b) }),
  // Phase 9: precious gifts from Fund Collection, asset suspension, restoration, custodian replacement
  '/v1/heritage/gifts': async (h, s, b) => heritageReply(await heritage9Of(h).recordGift(s, b)),
  '/v1/heritage/gifts/transfer': async (h, s, b) => heritageReply(await heritage9Of(h).transferGift(s, b)),
  '/v1/heritage/suspend': async (h, s, b) => heritageReply({ valuable: await heritage9Of(h).suspend(s, b) }),
  '/v1/heritage/reinstate': async (h, s, b) => heritageReply({ valuable: await heritage9Of(h).reinstate(s, b) }),
  '/v1/heritage/restorations': async (h, s, b) => heritageReply(await heritage9Of(h).proposeRestoration(s, b)),
  '/v1/heritage/restorations/decide': async (h, s, b) => heritageReply(await heritage9Of(h).decideRestoration(s, b)),
  '/v1/heritage/restorations/step': async (h, s, b) => heritageReply(await heritage9Of(h).advanceRestoration(s, b)),
  '/v1/heritage/custodians/replace': async (h, s, b) => heritageReply(await heritage9Of(h).replaceCustodian(s, b)),
  '/v1/heritage/notifications/read': async (h, s, b) => heritageReply(await heritageOf(h).heritageOps.markRead(s, b)),
  // Festival control (module 13)
  '/v1/festival/plans': async (h, s, b) => { const r = await h.festival.create(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: festivalUrl(r.festival.id) }); },
  '/v1/festival/plans/amend': async (h, s, b) => { const r = await h.festival.amend(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.festival.id, 'plan', typeof b.section === 'string' ? { section: b.section } : undefined) }); },
  '/v1/festival/plans/submit': async (h, s, b) => { const r = await h.festival.submit(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.festival.id, 'lifecycle') }); },
  '/v1/festival/plans/decide': async (h, s, b) => { const r = await h.festival.decidePlan(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.festival.id, 'lifecycle') }); },
  '/v1/festival/plans/live': async (h, s, b) => { const r = await h.festival.goLive(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.festival.id, 'lifecycle') }); },
  '/v1/festival/plans/close': async (h, s, b) => { const r = await h.festival.close(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.festival.id, 'lifecycle') }); },
  '/v1/festival/plans/cancel': async (h, s, b) => { const r = await h.festival.cancel(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.festival.id, 'lifecycle') }); },
  '/v1/festival/shifts': async (h, s, b) => { const r = await h.festivalOps.createShift(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: festivalPanelUrl(r.shift.festivalId, 'shifts') }); },
  '/v1/festival/shifts/assign': async (h, s, b) => { const r = await h.festivalOps.assign(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.shift.festivalId, 'shifts') }); },
  '/v1/festival/shifts/unassign': async (h, s, b) => { const r = await h.festivalOps.unassign(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.shift.festivalId, 'shifts') }); },
  '/v1/festival/shifts/cancel': async (h, s, b) => { const r = await h.festivalOps.cancelShift(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.shift.festivalId, 'shifts') }); },
  '/v1/festival/shifts/attend': async (h, s, b) => { const r = await h.festivalOps.attend(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.shift.festivalId, 'shifts') }); },
  '/v1/festival/counters': async (h, s, b) => { const r = await h.festivalOps.counter(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.festival.id, 'operations') }); },
  '/v1/festival/processions': async (h, s, b) => { const r = await h.festivalOps.procession(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.festival.id, 'operations') }); },
  '/v1/festival/counts': async (h, s, b) => { const r = await h.festivalOps.count(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: festivalPanelUrl(r.count.festivalId, 'crowd') }); },
  '/v1/festival/queue-actions': async (h, s, b) => { const r = await h.festivalOps.queueAction(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: festivalPanelUrl(r.action.festivalId, 'crowd') }); },
  '/v1/festival/incidents': async (h, s, b) => { const r = await h.festivalOps.reportIncident(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: festivalPanelUrl(r.incident.festivalId, 'incidents', { incident: r.incident.id }) }); },
  '/v1/festival/incidents/acknowledge': async (h, s, b) => { const r = await h.festivalOps.incidentStep(s, b, 'acknowledge'); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.incident.festivalId, 'incidents', { incident: r.incident.id }) }); },
  '/v1/festival/incidents/escalate': async (h, s, b) => { const r = await h.festivalOps.incidentStep(s, b, 'escalate'); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.incident.festivalId, 'incidents', { incident: r.incident.id }) }); },
  '/v1/festival/incidents/resolve': async (h, s, b) => { const r = await h.festivalOps.incidentStep(s, b, 'resolve'); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.incident.festivalId, 'incidents', { incident: r.incident.id }) }); },
  '/v1/festival/notices': async (h, s, b) => { const r = await h.festivalOps.draftNotice(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: festivalPanelUrl(r.notice.festivalId, 'notices') }); },
  '/v1/festival/notices/publish': async (h, s, b) => { const r = await h.festivalOps.publishNotice(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.notice.festivalId, 'notices') }); },
  '/v1/festival/sanitation': async (h, s, b) => { const r = await h.festivalOps.requestSanitation(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: festivalPanelUrl(r.request.festivalId, 'sanitation') }); },
  '/v1/festival/sanitation/link': async (h, s, b) => { const r = await h.festivalOps.linkSanitation(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.request.festivalId, 'sanitation') }); },
  '/v1/festival/sanitation/cancel': async (h, s, b) => { const r = await h.festivalOps.cancelRequest(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.request.festivalId, 'sanitation') }); },
  '/v1/festival/departures': async (h, s, b) => { const r = await h.festivalOps.departure(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.departure.festivalId, 'departures') }); },
  '/v1/festival/reviews': async (h, s, b) => { const r = await h.festivalReview.saveReview(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: festivalPanelUrl(r.review.festivalId, 'review') }); },
  '/v1/festival/reviews/submit': async (h, s, b) => { const r = await h.festivalReview.submitReview(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.review.festivalId, 'review') }); },
  '/v1/festival/reviews/decide': async (h, s, b) => { const r = await h.festivalReview.decideReview(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.review.festivalId, 'review') }); },
  '/v1/festival/reviews/findings': async (h, s, b) => { const r = await h.festivalReview.completeFinding(s, b); return ok(200, { ...r, drawerUrl: festivalPanelUrl(r.review.festivalId, 'review') }); },
  '/v1/festival/notifications/read': async (h, s, b) => { const r = await h.festivalOps.markRead(s, b); return ok(200, { ...r, drawerUrl: festivalInboxUrl }); },
  // Tenders, contracts and works (module 16)
  '/v1/tenders/vendors': async (h, s, b) => { const r = await h.tenders.registerVendor(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: tenderVendorUrl(r.vendor.id) }); },
  '/v1/tenders/vendors/verify': async (h, s, b) => { const r = await h.tenders.verifyVendor(s, b); return ok(200, { ...r, drawerUrl: tenderVendorUrl(r.vendor.id) }); },
  '/v1/tenders/vendors/debar': async (h, s, b) => { const r = await h.tenders.debarVendor(s, b); return ok(200, { ...r, drawerUrl: tenderVendorUrl(r.vendor.id) }); },
  '/v1/tenders/vendors/lift': async (h, s, b) => { const r = await h.tenders.liftDebarment(s, b); return ok(200, { ...r, drawerUrl: tenderVendorUrl(r.vendor.id) }); },
  '/v1/tenders': async (h, s, b) => { const r = await h.tenders.createTender(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: tenderUrl(r.tender.id) }); },
  '/v1/tenders/revise': async (h, s, b) => { const r = await h.tenders.reviseTender(s, b); return ok(200, { ...r, drawerUrl: tenderPanelUrl(r.tender.id, 'lifecycle') }); },
  '/v1/tenders/route': async (h, s, b) => { const r = await h.tenders.routeTender(s, b); return ok(200, { ...r, drawerUrl: tenderPanelUrl(r.tender.id, 'lifecycle') }); },
  '/v1/tenders/sanction': async (h, s, b) => { const r = await h.tenders.sanctionTender(s, b); return ok(200, { ...r, drawerUrl: tenderPanelUrl(r.tender.id, 'lifecycle') }); },
  '/v1/tenders/publish': async (h, s, b) => { const r = await h.tenders.publishTender(s, b); return ok(200, { ...r, drawerUrl: tenderPanelUrl(r.tender.id, 'lifecycle') }); },
  '/v1/tenders/corrigendum': async (h, s, b) => { const r = await h.tenders.corrigendum(s, b); return ok(200, { ...r, drawerUrl: tenderPanelUrl(r.tender.id, 'lifecycle') }); },
  '/v1/tenders/cancel': async (h, s, b) => { const r = await h.tenders.cancelTender(s, b); return ok(200, { ...r, drawerUrl: tenderPanelUrl(r.tender.id, 'lifecycle') }); },
  '/v1/tenders/bids': async (h, s, b) => { const r = await h.tenders.recordBid(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: tenderPanelUrl(r.bid.tenderId, 'bids') }); },
  '/v1/tenders/bids/withdraw': async (h, s, b) => { const r = await h.tenders.withdrawBid(s, b); return ok(200, { ...r, drawerUrl: tenderPanelUrl(r.bid.tenderId, 'bids') }); },
  '/v1/tenders/open': async (h, s, b) => { const r = await h.tenders.openBids(s, b); return ok(200, { ...r, drawerUrl: tenderPanelUrl(r.tender.id, 'bids') }); },
  '/v1/tenders/conflicts': async (h, s, b) => { const r = await h.tenders.declare(s, b); return ok(200, { ...r, drawerUrl: tenderPanelUrl(r.tender.id, 'evaluation') }); },
  '/v1/tenders/evaluations': async (h, s, b) => { const r = await h.tenders.evaluateBid(s, b); return ok(200, { ...r, drawerUrl: tenderPanelUrl(r.tender.id, 'evaluation') }); },
  '/v1/tenders/evaluations/finalise': async (h, s, b) => { const r = await h.tenders.finalise(s, b); return ok(200, { ...r, drawerUrl: tenderPanelUrl(r.tender.id, 'award') }); },
  '/v1/tenders/award': async (h, s, b) => { const r = await h.tenders.signAward(s, b); return ok(200, { ...r, drawerUrl: tenderPanelUrl(r.tender.id, 'award') }); },
  '/v1/works/contracts': async (h, s, b) => { const r = await h.works.createContract(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: contractUrl(r.contract.id) }); },
  '/v1/works/contracts/accept': async (h, s, b) => { const r = await h.works.accept(s, b); return ok(200, { ...r, drawerUrl: contractPanelUrl(r.contract.id, 'lifecycle') }); },
  '/v1/works/contracts/execute': async (h, s, b) => { const r = await h.works.execute(s, b); return ok(200, { ...r, drawerUrl: contractPanelUrl(r.contract.id, 'lifecycle') }); },
  '/v1/works/contracts/complete': async (h, s, b) => { const r = await h.works.complete(s, b); return ok(200, { ...r, drawerUrl: contractPanelUrl(r.contract.id, 'lifecycle') }); },
  '/v1/works/contracts/close': async (h, s, b) => { const r = await h.works.close(s, b); return ok(200, { ...r, drawerUrl: contractPanelUrl(r.contract.id, 'lifecycle') }); },
  '/v1/works/amendments': async (h, s, b) => { const r = await h.works.proposeAmendment(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: contractPanelUrl(r.amendment.contractId, 'amendments') }); },
  '/v1/works/amendments/decide': async (h, s, b) => { const r = await h.works.decideAmendment(s, b); return ok(200, { ...r, drawerUrl: contractPanelUrl(r.contract.id, 'amendments') }); },
  '/v1/works/milestones/progress': async (h, s, b) => { const r = await h.works.progress(s, b); return ok(200, { ...r, drawerUrl: contractPanelUrl(r.contract.id, 'milestones') }); },
  '/v1/works/milestones/claim': async (h, s, b) => { const r = await h.works.claim(s, b); return ok(200, { ...r, drawerUrl: contractPanelUrl(r.contract.id, 'milestones') }); },
  '/v1/works/milestones/certify': async (h, s, b) => { const r = await h.works.certifyMilestone(s, b); return ok(200, { ...r, drawerUrl: contractPanelUrl(r.contract.id, 'milestones') }); },
  '/v1/works/measurements': async (h, s, b) => { const r = await h.works.measure(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: contractPanelUrl(r.measurement.contractId, 'measurements') }); },
  '/v1/works/measurements/acknowledge': async (h, s, b) => { const r = await h.works.acknowledge(s, b); return ok(200, { ...r, drawerUrl: contractPanelUrl(r.measurement.contractId, 'measurements') }); },
  '/v1/works/measurements/check': async (h, s, b) => { const r = await h.works.check(s, b); return ok(200, { ...r, drawerUrl: contractPanelUrl(r.measurement.contractId, 'measurements') }); },
  '/v1/works/bills': async (h, s, b) => { const r = await h.works.recordBill(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: contractPanelUrl(r.bill.contractId, 'bills') }); },
  '/v1/works/bills/decide': async (h, s, b) => { const r = await h.works.decideBill(s, b); return ok(200, { ...r, drawerUrl: contractPanelUrl(r.bill.contractId, 'bills') }); },
  '/v1/works/bills/release': async (h, s, b) => { const r = await h.works.release(s, b); return ok(200, { ...r, drawerUrl: contractPanelUrl(r.bill.contractId, 'bills') }); },
  // Pilgrim amenities (module 14): points and fees, deposits with claim tokens and custody handover, bathing and rest, tonsure, parking, vehicle services, routes.
  '/v1/amenities/points': async (h, s, b) => { const r = await h.amenities.registerPoint(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: amenityPointUrl(r.point.id) }); },
  '/v1/amenities/points/update': async (h, s, b) => { const r = await h.amenities.updatePoint(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.point.id, 'settings') }); },
  '/v1/amenities/points/status': async (h, s, b) => { const r = await h.amenities.setStatus(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.point.id, 'settings') }); },
  '/v1/amenities/fees': async (h, s, b) => { const r = await h.amenities.proposeFee(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.point.id, 'fees') }); },
  '/v1/amenities/fees/decide': async (h, s, b) => { const r = await h.amenities.decideFee(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.point.id, 'fees') }); },
  '/v1/amenities/barbers': async (h, s, b) => { const r = await h.amenities.setBarbers(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.point.id, 'barbers') }); },
  '/v1/amenities/custody': async (h, s, b) => { const r = await h.amenities.takeCharge(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.point.id, 'custody') }); },
  '/v1/amenities/deposits': async (h, s, b) => { const r = await h.amenities.deposit(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: amenityPanelUrl(r.deposit.pointId, 'issued', { deposit: r.deposit.id }) }); },
  '/v1/amenities/deposits/return': async (h, s, b) => { const r = await h.amenities.reclaim(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.deposit.pointId, 'return') }); },
  '/v1/amenities/deposits/lost': async (h, s, b) => { const r = await h.amenities.claimLost(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.deposit.pointId, 'lost', { deposit: r.deposit.id }) }); },
  '/v1/amenities/deposits/lost/decide': async (h, s, b) => { const r = await h.amenities.decideLost(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.deposit.pointId, 'lost', { deposit: r.deposit.id }) }); },
  '/v1/amenities/deposits/disposal': async (h, s, b) => { const r = await h.amenities.proposeDisposal(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.deposit.pointId, 'unclaimed') }); },
  '/v1/amenities/deposits/disposal/decide': async (h, s, b) => { const r = await h.amenities.decideDisposal(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.deposit.pointId, 'unclaimed') }); },
  '/v1/amenities/handovers': async (h, s, b) => { const r = await h.amenities.handover(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: amenityPanelUrl(r.handover.pointId, 'custody') }); },
  '/v1/amenities/handovers/accept': async (h, s, b) => { const r = await h.amenities.acceptHandover(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.handover.pointId, 'custody') }); },
  '/v1/amenities/handovers/cancel': async (h, s, b) => { const r = await h.amenities.cancelHandover(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.handover.pointId, 'custody') }); },
  '/v1/amenities/handovers/takeover': async (h, s, b) => { const r = await h.amenities.takeover(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.handover.pointId, 'custody') }); },
  '/v1/amenities/handovers/resolve': async (h, s, b) => { const r = await h.amenities.resolveHandover(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.handover.pointId, 'custody') }); },
  '/v1/amenities/visits': async (h, s, b) => { const r = await h.amenityOps.visits.enter(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: amenityPanelUrl(r.visit.pointId, 'visits') }); },
  '/v1/amenities/visits/exit': async (h, s, b) => { const r = await h.amenityOps.visits.exit(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.visit.pointId, 'visits') }); },
  '/v1/amenities/tonsure': async (h, s, b) => { const r = await h.amenityOps.tonsure.book(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: amenityPanelUrl(r.appointment.pointId, 'tonsure', { day: r.appointment.day }) }); },
  '/v1/amenities/tonsure/check-in': async (h, s, b) => { const r = await h.amenityOps.tonsure.checkIn(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.appointment.pointId, 'tonsure', { day: r.appointment.day }) }); },
  '/v1/amenities/tonsure/complete': async (h, s, b) => { const r = await h.amenityOps.tonsure.complete(s, b); return ok(200, { ...r, drawerUrl: amenitiesUrl + '/work' }); },
  '/v1/amenities/tonsure/cancel': async (h, s, b) => { const r = await h.amenityOps.tonsure.cancel(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.appointment.pointId, 'tonsure', { day: r.appointment.day }) }); },
  '/v1/amenities/parking': async (h, s, b) => { const r = await h.amenityOps.parking.park(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: amenityPanelUrl(r.pass.pointId, 'parking') }); },
  '/v1/amenities/parking/exit': async (h, s, b) => { const r = await h.amenityOps.parking.unpark(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.pass.pointId, 'parking') }); },
  '/v1/amenities/parking/lost': async (h, s, b) => { const r = await h.amenityOps.parking.claimLostPass(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.pass.pointId, 'parking') }); },
  '/v1/amenities/parking/lost/decide': async (h, s, b) => { const r = await h.amenityOps.parking.decideLostPass(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.pass.pointId, 'parking') }); },
  '/v1/amenities/services': async (h, s, b) => { const r = await h.amenityOps.services.proposeService(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: amenityServicesUrl }); },
  '/v1/amenities/services/decide': async (h, s, b) => { const r = await h.amenityOps.services.decideService(s, b); return ok(200, { ...r, drawerUrl: amenityServicesUrl }); },
  '/v1/amenities/services/withdraw': async (h, s, b) => { const r = await h.amenityOps.services.withdrawService(s, b); return ok(200, { ...r, drawerUrl: amenityServicesUrl }); },
  '/v1/amenities/services/bookings/refund': async (h, s, b) => { const r = await h.amenityOps.refunds.pay(s, b); return ok(200, { ...r, drawerUrl: hospitalityAccountsUrl }); },
  '/v1/amenities/services/bookings': async (h, s, b) => { const r = await h.amenityOps.services.book(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: amenityPanelUrl(r.booking.pointId, 'vehicle') }); },
  '/v1/amenities/services/bookings/complete': async (h, s, b) => { const r = await h.amenityOps.services.complete(s, b); return ok(200, { ...r, drawerUrl: amenitiesUrl + '/work' }); },
  '/v1/amenities/services/bookings/cancel': async (h, s, b) => { const r = await h.amenityOps.services.cancel(s, b); return ok(200, { ...r, drawerUrl: amenityPanelUrl(r.booking.pointId, 'vehicle') }); },
  '/v1/amenities/routes': async (h, s, b) => { const r = await h.amenityOps.routes.draft(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: amenityRoutesUrl }); },
  '/v1/amenities/routes/publish': async (h, s, b) => { const r = await h.amenityOps.routes.publish(s, b); return ok(200, { ...r, drawerUrl: amenityRoutesUrl }); },
  '/v1/amenities/routes/withdraw': async (h, s, b) => { const r = await h.amenityOps.routes.withdraw(s, b); return ok(200, { ...r, drawerUrl: amenityRoutesUrl }); },
  // Government oversight (module 18): '@oversight/...' is turned into the temple or Ministry page of whoever acted (src/http.ts).
  '/v1/oversight/scan': async (h, s, b) => ok(200, { ...await h.oversight.scan(s, b), drawerUrl: '@oversight/' }),
  '/v1/oversight/flags/respond': async (h, s, b) => { const r = await h.oversight.respond(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: '@oversight/flags/' + r.flag.id }); },
  '/v1/oversight/flags/acknowledge': async (h, s, b) => { const r = await h.oversight.acknowledge(s, b); return ok(200, { ...r, drawerUrl: '@oversight/flags/' + r.flag.id }); },
  '/v1/oversight/flags/escalate': async (h, s, b) => { const r = await h.oversight.escalate(s, b); return ok(200, { ...r, drawerUrl: '@oversight/flags/' + r.flag.id }); },
  '/v1/oversight/flags/return': async (h, s, b) => { const r = await h.oversight.returnResponse(s, b); return ok(200, { ...r, drawerUrl: '@oversight/flags/' + r.flag.id }); },
  '/v1/oversight/flags/close': async (h, s, b) => { const r = await h.oversight.close(s, b); return ok(200, { ...r, drawerUrl: '@oversight/flags/' + r.flag.id }); },
  '/v1/oversight/remediations': async (h, s, b) => { const r = await h.oversight.setRemediation(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: '@oversight/flags/' + r.flag.id }); },
  '/v1/oversight/remediations/report': async (h, s, b) => { const r = await h.oversight.reportRemediation(s, b); return ok(200, { ...r, drawerUrl: '@oversight/flags/' + r.remediation.flagId }); },
  '/v1/oversight/visits': async (h, s, b) => { const r = await h.oversight.scheduleVisit(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: '@oversight/flags/' + r.flag.id }); },
  '/v1/oversight/visits/record': async (h, s, b) => { const r = await h.oversight.recordVisit(s, b); return ok(200, { ...r, drawerUrl: '@oversight/visits/' + r.visit.id }); },
  '/v1/oversight/exports': async (h, s, b) => { const r = await h.oversightExports.request(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: '@oversight/exports/' + r.export.id }); },
  '/v1/oversight/exports/decide': async (h, s, b) => { const r = await h.oversightExports.decide(s, b); return ok(200, { ...r, drawerUrl: '@oversight/exports/' + r.export.id }); },
  '/v1/oversight/exports/revoke': async (h, s, b) => { const r = await h.oversightExports.revoke(s, b); return ok(200, { ...r, drawerUrl: '@oversight/exports/' + r.export.id }); },
  '/v1/oversight/notifications/read': async (h, s, b) => { const r = await h.oversight.markRead(s, b); return ok(200, { ...r, drawerUrl: '@oversight/notifications/' + r.notification.id }); },
};
export { prasadaUrl };
// CR rules (module 11) open in the Ministry ritual calendar, SN rules (module 12) in Ministry sanitation; HX rules in the pilot rules page.
function ruleUrlOf(rule: string, jurisdiction?: string) { return rule.startsWith('CR-') ? ministryRuleUrl(rule, jurisdiction) : rule.startsWith('SN-') ? ministrySanitationRuleUrl(rule, jurisdiction) : rule.startsWith('FE-') ? ministryFestivalRuleUrl(rule, jurisdiction) : rule.startsWith('TW-') ? ministryTenderRuleUrl(rule, jurisdiction) : rule.startsWith('JH-') ? ministryHeritageRuleUrl(rule, jurisdiction) : rule.startsWith('AM-') ? ministryAmenityRuleUrl(rule, jurisdiction) : rule.startsWith('OV-') ? ministryOversightRuleUrl(rule, jurisdiction) : rule.startsWith('DS-') ? ministryDevoteeRuleUrl(rule, jurisdiction) : pilotRuleUrl(rule, jurisdiction); }
