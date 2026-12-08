// JSON endpoints for module 19 (institutional extensions). Each service authorizes, scopes and audits; this table only maps a path to a call
// and to the drawer to refresh afterwards.
import type { HospitalityServices } from './hospitality-services.ts';
import { instUrl, institutionsUrl } from './institutional-pages.ts';

type Body = Record<string, unknown>;
type Reply = { status: number; body: Record<string, unknown> };
type Handler = (h: HospitalityServices, session: string, body: Body) => Promise<Reply>;
const ok = (status: number, body: Record<string, unknown>): Reply => ({ status, body });
const created = (r: { replayed?: boolean }, extra: Record<string, unknown>) => ok(r.replayed ? 200 : 201, { ...r, ...extra });
const idOf = (x: unknown) => (x as { id: string }).id;

export const institutionalRoutes: Record<string, Handler> = {
  // Kalyana mantapa and programmes (IN-1, IN-2)
  '/v1/institutional/halls': async (h, s, b) => { const r = await h.mantapa.proposeHall(s, b); return created(r, { drawerUrl: instUrl('hall', idOf(r.hall)) }); },
  '/v1/institutional/halls/tariff': async (h, s, b) => { const r = await h.mantapa.proposeTariff(s, b); return ok(200, { ...r, drawerUrl: instUrl('hall', idOf(r.hall)) }); },
  '/v1/institutional/halls/decide': async (h, s, b) => { const r = await h.mantapa.decideHall(s, b); return ok(200, { ...r, drawerUrl: instUrl('hall', idOf(r.hall)) }); },
  '/v1/institutional/programmes': async (h, s, b) => { const r = await h.mantapa.book(s, b); return created(r, { drawerUrl: instUrl('programme', idOf(r.programme)) }); },
  '/v1/institutional/programmes/reschedule': async (h, s, b) => { const r = await h.mantapa.reschedule(s, b); return ok(200, { ...r, drawerUrl: instUrl('programme', idOf(r.programme)) }); },
  '/v1/institutional/programmes/cancel': async (h, s, b) => { const r = await h.mantapa.cancel(s, b); return ok(200, { ...r, drawerUrl: instUrl('programme', idOf(r.programme)) }); },
  '/v1/institutional/programmes/complete': async (h, s, b) => { const r = await h.mantapa.complete(s, b); return ok(200, { ...r, drawerUrl: instUrl('programme', idOf(r.programme)) }); },
  '/v1/institutional/programmes/payments': async (h, s, b) => { const r = await h.mantapa.recordPayment(s, b); return ok(200, { ...r, drawerUrl: instUrl('programme', idOf(r.programme)) }); },
  '/v1/institutional/programmes/refunds': async (h, s, b) => { const r = await h.mantapa.recordRefund(s, b); return ok(200, { ...r, drawerUrl: instUrl('programme', idOf(r.programme)) }); },
  // Publications and permitted media (IN-3)
  '/v1/institutional/publications': async (h, s, b) => { const r = await h.content.createPublication(s, b); return created(r, { drawerUrl: instUrl('publication', idOf(r.publication)) }); },
  '/v1/institutional/publications/rights': async (h, s, b) => { const r = await h.content.recordRights(s, b); return ok(200, { ...r, drawerUrl: instUrl('publication', idOf(r.publication)) }); },
  '/v1/institutional/publications/clear': async (h, s, b) => { const r = await h.content.clearPublication(s, b); return ok(200, { ...r, drawerUrl: instUrl('publication', idOf(r.publication)) }); },
  '/v1/institutional/publications/withdraw': async (h, s, b) => { const r = await h.content.withdrawPublication(s, b); return ok(200, { ...r, drawerUrl: instUrl('publication', idOf(r.publication)) }); },
  // Affiliated hospitals and charities (IN-10, IN-11): links only, no clinical data
  '/v1/institutional/affiliates': async (h, s, b) => { const r = await h.content.saveAffiliate(s, b); return typeof b.affiliate === 'string' ? ok(200, { ...r, drawerUrl: instUrl('affiliate', idOf(r.affiliate)) }) : created(r, { drawerUrl: instUrl('affiliate', idOf(r.affiliate)) }); },
  '/v1/institutional/affiliates/check': async (h, s, b) => { const r = await h.content.checkLink(s, b); return ok(200, { ...r, drawerUrl: instUrl('affiliate', idOf(r.affiliate)) }); },
  '/v1/institutional/affiliates/review': async (h, s, b) => { const r = await h.content.reviewAffiliate(s, b); return ok(200, { ...r, drawerUrl: instUrl('affiliate', idOf(r.affiliate)) }); },
  '/v1/institutional/affiliates/withdraw': async (h, s, b) => { const r = await h.content.withdrawAffiliate(s, b); return ok(200, { ...r, drawerUrl: instUrl('affiliate', idOf(r.affiliate)) }); },
  // Religious education (IN-4)
  '/v1/institutional/courses': async (h, s, b) => { const r = await h.education.createCourse(s, b); return created(r, { drawerUrl: instUrl('course', idOf(r.course)) }); },
  '/v1/institutional/courses/status': async (h, s, b) => { const r = await h.education.setCourseStatus(s, b); return ok(200, { ...r, drawerUrl: instUrl('course', idOf(r.course)) }); },
  '/v1/institutional/enrolments': async (h, s, b) => { const r = await h.education.enrol(s, b); return created(r, { drawerUrl: instUrl('course', (r.enrolment as { courseId: string }).courseId) }); },
  '/v1/institutional/enrolments/withdraw': async (h, s, b) => { const r = await h.education.withdraw(s, b); return ok(200, { ...r, drawerUrl: instUrl('course', (r.enrolment as { courseId: string }).courseId) }); },
  '/v1/institutional/attendance': async (h, s, b) => { const r = await h.education.recordAttendance(s, b); return ok(200, { ...r, drawerUrl: instUrl('course', (r.session as { courseId: string }).courseId) }); },
  '/v1/institutional/certificates': async (h, s, b) => { const r = await h.education.proposeCertificate(s, b); return ok(200, { ...r, drawerUrl: instUrl('course', (r.enrolment as { courseId: string }).courseId) }); },
  '/v1/institutional/certificates/decide': async (h, s, b) => { const r = await h.education.decideCertificate(s, b); return ok(200, { ...r, drawerUrl: instUrl('course', (r.enrolment as { courseId: string }).courseId) }); },
  // Goshala (IN-5, IN-6)
  '/v1/institutional/animals': async (h, s, b) => { const r = await h.goshala.register(s, b); return created(r, { drawerUrl: instUrl('animal', idOf(r.animal)) }); },
  '/v1/institutional/animals/events': async (h, s, b) => { const r = await h.goshala.recordEvent(s, b); return ok(200, { ...r, drawerUrl: instUrl('animal', idOf(r.animal)) }); },
  '/v1/institutional/animals/confirm': async (h, s, b) => { const r = await h.goshala.confirmEvent(s, b); return ok(200, { ...r, drawerUrl: instUrl('animal', idOf(r.animal)) }); },
  '/v1/institutional/feed': async (h, s, b) => { const r = await h.goshala.logFeed(s, b); return ok(201, { ...r, drawerUrl: instUrl('goshala') }); },
  '/v1/institutional/produce': async (h, s, b) => { const r = await h.goshala.logProduce(s, b); return ok(201, { ...r, drawerUrl: instUrl('goshala') }); },
  '/v1/institutional/sponsorships': async (h, s, b) => { const r = await h.goshala.sponsor(s, b); return created(r, { drawerUrl: instUrl('goshala') }); },
  // Scholarships (IN-7 to IN-9)
  '/v1/institutional/schemes': async (h, s, b) => { const r = await h.scholarships.proposeScheme(s, b); return created(r, { drawerUrl: instUrl('scheme', idOf(r.scheme)) }); },
  '/v1/institutional/schemes/decide': async (h, s, b) => { const r = await h.scholarships.decideScheme(s, b); return ok(200, { ...r, drawerUrl: instUrl('scheme', idOf(r.scheme)) }); },
  '/v1/institutional/schemes/close': async (h, s, b) => { const r = await h.scholarships.closeScheme(s, b); return ok(200, { ...r, drawerUrl: instUrl('scheme', idOf(r.scheme)) }); },
  '/v1/institutional/applications': async (h, s, b) => { const r = await h.scholarships.apply(s, b); return created(r, { drawerUrl: instUrl('application', idOf(r.application)) }); },
  '/v1/institutional/applications/verify': async (h, s, b) => { const r = await h.scholarships.verify(s, b); return ok(200, { ...r, drawerUrl: instUrl('application', idOf(r.application)) }); },
  '/v1/institutional/applications/award': async (h, s, b) => { const r = await h.scholarships.award(s, b); return ok(200, { ...r, drawerUrl: instUrl('application', idOf(r.application)) }); },
  '/v1/institutional/applications/disburse': async (h, s, b) => { const r = await h.scholarships.disburse(s, b); return ok(200, { ...r, drawerUrl: instUrl('application', idOf(r.application)) }); },
  // Public cards (IN-12): independent publication of a public summary
  '/v1/institutional/cards': async (h, s, b) => { const r = await h.institutional.draftCard(s, b); return created(r, { drawerUrl: instUrl('card', idOf(r.card)) }); },
  '/v1/institutional/cards/publish': async (h, s, b) => { const r = await h.institutional.publishCard(s, b); return ok(200, { ...r, drawerUrl: instUrl('card', idOf(r.card)) }); },
  '/v1/institutional/cards/withdraw': async (h, s, b) => { const r = await h.institutional.withdrawCard(s, b); return ok(200, { ...r, drawerUrl: instUrl('card', idOf(r.card)) }); },
};
export { institutionsUrl };
