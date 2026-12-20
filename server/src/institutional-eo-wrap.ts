// Applies the Executive Officer's own-request rule (src/institutional-eo.ts) to the institutions services: each request that needs a second person's decision
// is followed, for the EO of an EO-final temple, by that decision in the same call. Wrapped methods keep their names, bodies and results.
import type { Ctx } from './institutional.ts';
import { eoOwn } from './institutional-eo.ts';
import type { makeMantapa } from './institutional-mantapa.ts';
import type { makeContent } from './institutional-content.ts';
import type { makeEducation } from './institutional-education.ts';
import type { makeGoshala } from './institutional-goshala.ts';
import type { makeScholarships } from './institutional-scholarships.ts';

type Body = Record<string, unknown>;
const approve = (reason: string) => ({ decision: 'approve', reason, note: reason });

export const withEoOwn = {
  mantapa(ctx: Ctx, m: ReturnType<typeof makeMantapa>) {
    const { after, reason } = eoOwn(ctx);
    return { ...m,
      async proposeHall(session: string, body: Body) {
        const r = await m.proposeHall(session, body);
        return after(session, r, x => ({ institution: x.hall.institution, asked: x.hall.proposedBy, waiting: x.hall.status === 'proposed' }), () => m.decideHall(session, { hall: r.hall.id, ...approve(reason) }));
      },
      async proposeTariff(session: string, body: Body) {
        const r = await m.proposeTariff(session, body);
        return after(session, r as typeof r & { replayed?: boolean }, x => ({ institution: x.hall.institution, asked: x.hall.pendingTariff?.proposedBy, waiting: !!x.hall.pendingTariff }), () => m.decideHall(session, { hall: r.hall.id, ...approve(reason) }));
      } };
  },
  scholarships(ctx: Ctx, m: ReturnType<typeof makeScholarships>) {
    const { after, reason } = eoOwn(ctx);
    return { ...m,
      async proposeScheme(session: string, body: Body) {
        const r = await m.proposeScheme(session, body);
        return after(session, r, x => ({ institution: x.scheme.institution, asked: x.scheme.proposedBy, waiting: x.scheme.status === 'proposed' }), () => m.decideScheme(session, { scheme: r.scheme.id, ...approve(reason) }));
      } };
  },
  content(ctx: Ctx, m: ReturnType<typeof makeContent>) {
    const { after, reason } = eoOwn(ctx);
    return { ...m,
      async createPublication(session: string, body: Body) {
        const r = await m.createPublication(session, body);
        return after(session, r, x => ({ institution: x.publication.institution, asked: x.publication.createdBy, waiting: x.publication.status === 'draft' && !x.publication.media }), () => m.clearPublication(session, { publication: r.publication.id, decision: 'clear', reason }));
      },
      async recordRights(session: string, body: Body) {
        const r = await m.recordRights(session, body);
        return after(session, r as typeof r & { replayed?: boolean }, x => ({ institution: x.publication.institution, asked: x.publication.createdBy, waiting: x.publication.status === 'draft' && !!x.publication.rights }), () => m.clearPublication(session, { publication: r.publication.id, decision: 'clear', reason }));
      },
      async checkLink(session: string, body: Body) {
        const r = await m.checkLink(session, body);
        return after(session, r as typeof r & { replayed?: boolean }, x => ({ institution: x.affiliate.institution, asked: x.affiliate.createdBy, waiting: x.affiliate.status !== 'active' && x.affiliate.status !== 'withdrawn' && x.affiliate.linkCheck?.result === 'ok' }), () => m.reviewAffiliate(session, { affiliate: r.affiliate.id, ...approve(reason) }));
      } };
  },
  education(ctx: Ctx, m: ReturnType<typeof makeEducation>) {
    const { after, reason } = eoOwn(ctx);
    return { ...m,
      async proposeCertificate(session: string, body: Body) {
        const r = await m.proposeCertificate(session, body);
        return after(session, r as typeof r & { replayed?: boolean }, x => ({ institution: (x.enrolment as { institution: string }).institution, asked: x.enrolment.certificate?.proposedBy, waiting: x.enrolment.certificate?.status === 'proposed' }), () => m.decideCertificate(session, { enrolment: r.enrolment.id, ...approve(reason) }));
      } };
  },
  goshala(ctx: Ctx, m: ReturnType<typeof makeGoshala>) {
    const { after, reason } = eoOwn(ctx);
    return { ...m,
      async recordEvent(session: string, body: Body) {
        const r = await m.recordEvent(session, body);
        const open = (x: typeof r) => x.animal.events.find(ev => ev.status === 'recorded' && (ev.type === 'death' || ev.type === 'transfer-out'));
        return after(session, r as typeof r & { replayed?: boolean }, x => ({ institution: x.animal.institution, asked: open(x)?.by, waiting: !!open(x) }), () => m.confirmEvent(session, { animal: r.animal.id, decision: 'confirm', reason, note: reason }));
      } };
  },
};
