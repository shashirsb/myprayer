// Pre-GCP batch 6: HTTP surface of the devotee-services features. http.ts calls these at four points: public GET pages and reads, public POST
// actions (same portal origin, JSON only, anonymous), the staff POST routes (spread into hospitalityRoutes) and the temple pages under
// /temple/devotee. Every service authorizes and evidences; this file only maps paths to calls.
import { testOnlineAreas } from './test-switches.ts';
import type { HospitalityServices } from './hospitality-services.ts';
import type { Panel } from './drawer.ts';
import { localDay } from './ticketing.ts';
import { deityVisitsPage, amenityBookingPage, givingPage, queueDisplayPage, staysPage, ticketsPage } from './devotee-public.ts';
import { closuresPage, devoteeHubPage, guestDocsPage, guestDocPage, stayDeskPage, mealDemandPage, donationPrintPage, givingStaffPage, templatePage, templatesPage, queuePage, waitlistPage, onlineBookingsPage, revisionsPage } from './devotee-pages.ts';
import { devoteeMinistryPanel, ministryRevisionsUrl } from './devotee-ministry-pages.ts';

type Body = Record<string, unknown>;
type Reply = { status: number; body: Record<string, unknown> };
const ok = (status: number, body: object): Reply => ({ status, body: body as Record<string, unknown> });
export const devoteeUrl = '/temple/devotee';
export const onlineBookingsUrl = devoteeUrl + '/tickets';
export const revisionsUrl = devoteeUrl + '/revisions';
export const closuresUrl = devoteeUrl + '/closures';
export const waitlistUrl = devoteeUrl + '/waitlist';
export const givingUrl = devoteeUrl + '/giving';
export const queueUrl = devoteeUrl + '/queue';

// Online booking is item by item: an item (a ticket, a gift, a stay, a service) is offered online only when its own "Enable for online booking" tick was
// proposed, approved by the EO and approved by the DC. Tickets, giving (per fund) and stays (per kind of room, src/stay-governance.ts) have that tick so far. Until the others get theirs, the public giving, stays and
// amenity endpoints FAIL CLOSED: they refuse every new paid reservation, whatever the temple-wide switch says (Red Team Phase 3, ChatGPT 2026-12-23).
// Test code may arm more areas (src/test-switches.ts); no running server can.
const onlineItemAreas = { has: (area: string) => area === 'tickets' || area === 'giving' || area === 'stays' || area === 'deity-visits' || testOnlineAreas().includes(area) };
const notOnlineYet = (page: boolean) => page ? { status: 409, html: '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not available online yet</title><main style="font-family:system-ui;max-width:32rem;margin:3rem auto;padding:0 1rem"><h1>Not available online yet</h1><p>This is not offered for online booking at this temple yet. Please ask at the temple.</p></main>' } : { status: 409, json: { error: 'offering_not_online' } };

const onlineClosedPage = (code: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Online booking is not open</title><main style="font-family:system-ui;max-width:32rem;margin:3rem auto;padding:0 1rem"><h1>Online booking is not open</h1><p>This temple has not opened online booking yet. Please book at the temple counter.</p><p><small>${code.replace(/[<>&"]/g, '')}</small></p></main>`;
const codeOf = (path: string, prefix: string) => decodeURIComponent(path.slice(prefix.length).split('/')[0]);
const nextDays = (from: Date, n: number) => Array.from({ length: n }, (_, i) => localDay(new Date(from.getTime() + i * 86_400_000)));

// Public GET: HTML pages (/temples/{code}/…) and JSON reads (/v1/public/temples/{code}/…). Null when the path is not ours.
export async function devoteePublicGet(h: HospitalityServices, path: string, query: URLSearchParams): Promise<{ status: number; html?: string; json?: object } | null> {
  const page = /^\/temples\/([^/]+)\/(tickets|queue|giving|stays|amenity-booking|deity-visits)$/.exec(path);
  const api = /^\/v1\/public\/temples\/([^/]+)\/(tickets|queue|giving|stays|amenity-booking|deity-visits)$/.exec(path);
  const m = page ?? api;
  if (!m) return null;
  const code = decodeURIComponent(m[1]);
  // Online booking switch: tickets, giving, stays (deity and prasada) and amenity booking close with it; the queue display stays public.
  if (m[2] !== 'queue' && !onlineItemAreas.has(m[2])) return notOnlineYet(!!page);
  if (m[2] !== 'queue' && !(await h.onlineBookingOpen(code))) return { status: 409, ...(page ? { html: onlineClosedPage(code) } : { json: { error: 'online_booking_not_open' } }) };
  const now = h.publicTickets.ctx.clock();
  if (m[2] === 'tickets') {
    let date = query.get('date') ?? localDay(now);
    const days = page ? nextDays(now, 7) : undefined;
    let a = await h.publicTickets.availability(code, date, days);
    if (!a) return { status: 404, json: { error: 'not_found' } };
    // A devotee who just opens the page lands on the first day that has places, not on an empty today.
    if (page && !query.get('date') && !a.slots.length) { const next = a.scheduled?.find(d => d >= date); if (next && next !== date) { date = next; a = (await h.publicTickets.availability(code, date, days)) ?? a; } }
    return days ? { status: 200, html: ticketsPage(a, days, h.publicTickets.simulator(), query.get('lang') === 'kn' ? 'kn' : 'en') } : { status: 200, json: a };
  }
  if (m[2] === 'giving') {
    const g = await h.onlineGiving.publicInfo(code);
    if (!g) return { status: 404, json: { error: 'not_found' } };
    return page ? { status: 200, html: givingPage(g, localDay(now), query.get('lang') === 'kn' ? 'kn' : 'en') } : { status: 200, json: g };
  }
  if (m[2] === 'stays') {
    const st = await h.publicStays.info(code, query.get('from'));
    if (!st) return { status: 404, json: { error: 'not_found' } };
    return page ? { status: 200, html: staysPage(st, localDay(now), query.get('lang') === 'kn' ? 'kn' : 'en') } : { status: 200, json: st };
  }
  if (m[2] === 'deity-visits') {
    const d = await h.publicDeity.info(code);
    if (!d) return { status: 404, json: { error: 'not_found' } };
    return page ? { status: 200, html: deityVisitsPage(d, localDay(now), query.get('lang') === 'kn' ? 'kn' : 'en') } : { status: 200, json: d };
  }
  if (m[2] === 'amenity-booking') {
    const a = await h.amenityPrebooking.info(code, query.get('day'));
    if (!a) return { status: 404, json: { error: 'not_found' } };
    return page ? { status: 200, html: amenityBookingPage(a, localDay(now)) } : { status: 200, json: a };
  }
  if (m[2] === 'queue') {
    const d = await h.queueTokens.display(code, query.get('area') ?? 'tickets');
    if (!d) return { status: 404, json: { error: 'not_found' } };
    return page ? { status: 200, html: queueDisplayPage(d) } : { status: 200, json: d };
  }
  return null;
}

// Public POST actions. Null when the path is not ours.
export async function devoteePublicPost(h: HospitalityServices, path: string, body: Body): Promise<Reply | null> {
  const m = /^\/v1\/public\/temples\/([^/]+)\/([a-z-]+)\/([a-z-]+)$/.exec(path);
  if (!m) return null;
  const code = decodeURIComponent(m[1]), area = m[2], verb = m[3];
  // New reservations stop with the switch; paying or checking a reservation already made, recovering a receipt and leaving a waitlist keep working
  // (a payment already under way must settle, never be dropped).
  const opens = ['book', 'give', 'pledge', 'pledge-pay', 'sponsor', 'book-room', 'book-meal', 'tonsure', 'vehicle', 'join', 'accept'];
  if (opens.includes(verb) && !['join', 'accept'].includes(verb) && !onlineItemAreas.has(area)) return ok(409, { error: 'offering_not_online', message: 'This is not offered for online booking at this temple yet. Please ask at the temple.' });
  if (opens.includes(verb) && !(await h.onlineBookingOpen(code))) return ok(409, { error: 'online_booking_not_open', message: 'Online booking is not open at this temple. Please book at the temple counter.' });
  if (area === 'tickets') {
    if (verb === 'book') { const r = await h.publicTickets.publicBook(code, body); return ok(r.replayed ? 200 : 201, r); }
    if (verb === 'pay') return ok(200, await h.publicTickets.publicPay(code, body));
    if (verb === 'upi') return ok(200, await h.publicTickets.publicUpi(code, body));
    if (verb === 'status') return ok(200, await h.publicTickets.publicStatus(code, body));
    if (verb === 'recover') return ok(200, await h.publicTickets.recover(code, body));
  }
  if (area === 'giving') {
    if (verb === 'give') { const r = await h.onlineGiving.give(code, body); return ok(r.replayed ? 200 : 201, r); }
    if (verb === 'pay') return ok(200, await h.onlineGiving.pay(code, body));
    if (verb === 'upi') return ok(200, await h.onlineGiving.upi(code, body));
    if (verb === 'status') return ok(200, await h.onlineGiving.status(code, body));
    if (verb === 'pledge') { const r = await h.onlineGiving.pledge(code, body); return ok(r.replayed ? 200 : 201, r); }
    if (verb === 'pledge-pay') { const r = await h.onlineGiving.pledgePay(code, body); return ok(r.replayed ? 200 : 201, r); }
    if (verb === 'sponsor') { const r = await h.onlineGiving.sponsor(code, body); return ok(r.replayed ? 200 : 201, r); }
  }
  if (area === 'stays') {
    if (verb === 'book-room') { const r = await h.publicStays.bookRoom(code, body); return ok(r.replayed ? 200 : 201, r); }
    if (verb === 'book-meal') { const r = await h.publicStays.bookMeal(code, body); return ok(r.replayed ? 200 : 201, r); }
    if (verb === 'pay') return ok(200, await h.publicStays.pay(code, body));
    if (verb === 'upi') return ok(200, await h.publicStays.upi(code, body));
    if (verb === 'status') return ok(200, await h.publicStays.status(code, body));
    if (verb === 'late') return ok(200, await h.publicStays.lateNotice(code, body));
  }
  if (area === 'deity-visits') {
    if (verb === 'book') { const r = await h.publicDeity.book(code, body); return ok(r.replayed ? 200 : 201, r); }
    if (verb === 'status') return ok(200, await h.publicDeity.status(code, body));
  }
  if (area === 'amenity-booking') {
    if (verb === 'tonsure') { const r = await h.amenityPrebooking.bookTonsure(code, body); return ok(r.replayed ? 200 : 201, r); }
    if (verb === 'vehicle') { const r = await h.amenityPrebooking.bookService(code, body); return ok(r.replayed ? 200 : 201, r); }
    if (verb === 'status') return ok(200, await h.amenityPrebooking.status(code, body));
  }
  if (area === 'waitlist') {
    if (verb === 'join') { const r = await h.ticketWaitlist.publicJoin(code, body); return ok(r.replayed ? 200 : 201, r); }
    if (verb === 'status') return ok(200, await h.ticketWaitlist.publicStatus(code, body));
    if (verb === 'leave') return ok(200, await h.ticketWaitlist.publicLeave(code, body));
    if (verb === 'accept') { const r = await h.ticketWaitlist.publicAccept(code, body); return ok(r.replayed ? 200 : 201, r); }
  }
  return null;
}
void codeOf;

// Staff POST routes (spread into hospitalityRoutes; the services authorize).
type Handler = (h: HospitalityServices, session: string, body: Body) => Promise<Reply>;
export const devoteeRoutes: Record<string, Handler> = {
  // M03-04: assisted booking on a devotee's behalf.
  '/v1/ticketing/assisted/book': async (h, s, b) => { const r = await h.publicTickets.assistedBook(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: onlineBookingsUrl }); },
  // M03-04: waitlist on a devotee's behalf, counter queue tokens.
  '/v1/ticketing/waitlist/assisted': async (h, s, b) => { const r = await h.ticketWaitlist.assistedJoin(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: waitlistUrl }); },
  '/v1/queue/tokens/issue': async (h, s, b) => { const r = await h.queueTokens.issue(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: queueUrl + '?area=' + r.token.area }); },
  '/v1/queue/tokens/call': async (h, s, b) => { const r = await h.queueTokens.callNext(s, b); return ok(200, { ...r, drawerUrl: queueUrl + '?area=' + r.token.area }); },
  '/v1/queue/tokens/close': async (h, s, b) => { const r = await h.queueTokens.close(s, b); return ok(200, { ...r, drawerUrl: queueUrl + '?area=' + r.token.area }); },
  // M05-03: donation receipts at the counter printer.
  '/v1/donations/print': async (h, s, b) => { const r = await h.donationPrints.print(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: devoteeUrl + '/donation-prints/' + r.print.receiptId }); },
  // M05-01: endowments.
  '/v1/giving/endowments/propose': async (h, s, b) => { const r = await h.onlineGiving.proposeEndowment(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: givingUrl }); },
  '/v1/giving/endowments/decide': async (h, s, b) => ok(200, { ...await h.onlineGiving.decideEndowment(s, b), drawerUrl: givingUrl }),
  '/v1/giving/endowments/perform': async (h, s, b) => ok(200, { ...await h.onlineGiving.recordPerformance(s, b), drawerUrl: givingUrl }),
  '/v1/giving/endowments/pay': async (h, s, b) => ok(200, { ...await h.onlineGiving.payEndowment(s, b), drawerUrl: givingUrl }),
  // M06-02: viewing a guest document picture needs a stated reason (one read, one minute, this person).
  '/v1/accommodation/guest-documents/view': async (h, s, b) => { const r = await h.guestDocuments.requestView(s, b);
    return ok(200, { document: r.document, drawerUrl: devoteeUrl + '/guest-documents/' + r.document.id + '?grant=' + encodeURIComponent(r.grant) }); },
  // M06-03: deposits and linen, meal dispatch.
  '/v1/accommodation/deposits/collect': async (h, s, b) => { const r = await h.stayOperations.collectDeposit(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: devoteeUrl + '/stay-desk' }); },
  '/v1/accommodation/deposits/checkout': async (h, s, b) => ok(200, { ...await h.stayOperations.checkoutDeposit(s, b), drawerUrl: devoteeUrl + '/stay-desk' }),
  '/v1/accommodation/deposits/decide': async (h, s, b) => ok(200, { ...await h.stayOperations.decideDeduction(s, b), drawerUrl: devoteeUrl + '/stay-desk' }),
  '/v1/prasada/dispatches': async (h, s, b) => { const r = await h.stayOperations.dispatch(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: devoteeUrl + '/meal-demand?day=' + r.dispatch.date }); },
  '/v1/prasada/dispatches/acknowledge': async (h, s, b) => { const r = await h.stayOperations.acknowledge(s, b); return ok(200, { ...r, drawerUrl: devoteeUrl + '/meal-demand?day=' + r.dispatch.date }); },
  // M04-01: receipt templates.
  '/v1/receipts/templates/draft': async (h, s, b) => { const r = await h.receiptTemplates.draft(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: '/temple/devotee/templates/' + r.template.id }); },
  '/v1/receipts/templates/decide': async (h, s, b) => { const r = await h.receiptTemplates.decide(s, b); return ok(200, { ...r, drawerUrl: '/temple/devotee/templates/' + r.template.id }); },
  '/v1/receipts/templates/withdraw': async (h, s, b) => { const r = await h.receiptTemplates.withdraw(s, b); return ok(200, { ...r, drawerUrl: '/temple/devotee/templates' }); },
  // M03-03: emergency closure.
  '/v1/ticketing/closures/propose': async (h, s, b) => { const r = await h.ticketClosures.propose(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: closuresUrl }); },
  '/v1/ticketing/closures/confirm': async (h, s, b) => ok(200, { ...await h.ticketClosures.confirm(s, b), drawerUrl: closuresUrl }),
  '/v1/ticketing/closures/resume': async (h, s, b) => ok(200, { ...await h.ticketClosures.resume(s, b), drawerUrl: closuresUrl }),
  '/v1/ticketing/closures/withdraw': async (h, s, b) => ok(200, { ...await h.ticketClosures.withdraw(s, b), drawerUrl: closuresUrl }),
  '/v1/ticketing/closures/reopen/propose': async (h, s, b) => ok(200, { ...await h.ticketClosures.proposeReopen(s, b), drawerUrl: closuresUrl }),
  '/v1/ticketing/closures/reopen/confirm': async (h, s, b) => ok(200, { ...await h.ticketClosures.confirmReopen(s, b), drawerUrl: closuresUrl }),
  // M03-02: offering revisions and re-reviews.
  '/v1/catalogue/revisions/propose': async (h, s, b) => { const r = await h.offeringRevisions.propose(s, b); return ok(r.replayed ? 200 : 201, { ...r, drawerUrl: revisionsUrl }); },
  '/v1/catalogue/revisions/decide': async (h, s, b) => ok(200, { ...await h.offeringRevisions.decide(s, b), drawerUrl: ministryRevisionsUrl }),
  '/v1/catalogue/rereviews/request': async (h, s, b) => ok(201, { ...await h.offeringRevisions.requestReReview(s, b), drawerUrl: ministryRevisionsUrl }),
};

// Temple pages under /temple/devotee (b = sub-page). Null when not ours.
export async function devoteeTemplePage(h: HospitalityServices, session: string, name: string, b: string | undefined, c: string | undefined, query: URLSearchParams): Promise<Panel | null> {
  if (!b) return devoteeHubPage(name, await h.publicStays.codeFor(session));
  if (b === 'tickets' && !c) return onlineBookingsPage(name, await h.publicTickets.board(session, { day: query.get('day') }), await h.publicTickets.staffSlots(session));
  if (b === 'guest-documents' && !c) return guestDocsPage(name, await h.guestDocuments.board(session), query.get('booking'), query.get('docType'));
  if (b === 'guest-documents' && c) { const v = await h.guestDocuments.board(session, c); return v.documents.length ? guestDocPage(name, v.documents[0], v.can.view, query.get('grant')) : null; }
  if (b === 'stay-desk' && !c) return stayDeskPage(name, await h.stayOperations.deskBoard(session));
  if (b === 'meal-demand' && !c) return mealDemandPage(name, await h.stayOperations.mealBoard(session, { day: query.get('day') }));
  if (b === 'waitlist' && !c) return waitlistPage(name, await h.ticketWaitlist.board(session), await h.publicTickets.staffSlots(session, true));
  if (b === 'queue' && !c) return queuePage(name, await h.queueTokens.board(session, { area: query.get('area') }));
  if (b === 'templates' && !c) return templatesPage(name, await h.receiptTemplates.templeView(session));
  if (b === 'templates' && c && /^[0-9a-f-]{36}$/.test(c)) return templatePage(name, await h.receiptTemplates.preview(session, c), await h.receiptTemplates.templeView(session));
  if (b === 'giving' && !c) return givingStaffPage(name, await h.onlineGiving.templeView(session));
  if (b === 'donation-prints' && c && /^[0-9a-f-]{36}$/.test(c)) return donationPrintPage(name, await h.donationPrints.view(session, c));
  if (b === 'closures' && !c) return closuresPage(name, await h.ticketClosures.templeView(session));
  if (b === 'revisions' && !c) return revisionsPage(name, await h.offeringRevisions.templeView(session));
  return null;
}

// Ministry pages under /ministry/devotee (b = sub-page). Null when not ours.
export async function devoteeMinistryPage(h: HospitalityServices, session: string, b: string | undefined, c: string | undefined, query: URLSearchParams): Promise<Panel | null> {
  return devoteeMinistryPanel(h, session, b, c, query);
}
