// Temple institutions (module 19): the Executive Officer's own requests are approved at once and marked (owner decision, Shashi 2026-12-20, the same rule as
// Tenders, Heritage and Sanitation: src/eo-own.ts). A hall, a new hall price, a scholarship scheme, a public notice, a certificate, a goshala death or transfer,
// a partner institution whose link check passed, and a publication whose permission is recorded: when the person who asked is the Executive Officer of this temple
// and holds the approval power (an EO-final temple), the decision step follows the request in the same call, with the reason `eoOwnReason`.
// Anything the approval refuses (authority limit, state) simply stays waiting for the usual approver. Everyone else is unchanged: the person who asked never
// approves their own request, and an approver who is not the EO goes to the EO. The decision itself is the service's own, so every rule and audit still applies.
import { autoApprove, eoOwnReason, isEoOwn } from './eo-own.ts';
import { grantedPermissions } from './roles.ts';
import type { Ctx } from './institutional.ts';
import { P } from './institutional.ts';

type Body = Record<string, unknown>;
type Saved = { replayed?: boolean } & Record<string, unknown>;
export const isAutoNote = (note?: string) => !!note && note.startsWith(eoOwnReason);

export function eoOwn(ctx: Ctx) {
  const { operation } = ctx.core;
  // True when the actor asked for this record, is the Executive Officer here, and holds the approval power (otherwise the usual approver decides).
  const mine = async (session: string, institution: string, asked?: string) => {
    const { actor } = await operation(session, 'institutional.auto');
    return isEoOwn({}, actor, institution, asked) && !!actor.assignment && grantedPermissions(actor.assignment).includes(P.approve);
  };
  // Run `decide` after `save` when the saved record is the EO's own and still waiting; the decision's result replaces the saved one.
  async function after<R extends Saved>(session: string, saved: R, pick: (r: R) => { institution?: string; asked?: string; waiting: boolean } | undefined, decide: () => Promise<unknown>): Promise<R> {
    if (saved.replayed) return saved;
    const s = pick(saved);
    if (!s?.waiting || !s.institution || !(await mine(session, s.institution, s.asked))) return saved;
    const d = await autoApprove(true, decide);
    return d ? { ...saved, ...(d as object) } as R : saved;
  }
  return { after, reason: eoOwnReason };
}
