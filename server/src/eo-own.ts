// The Executive Officer's own requests in Tenders, Contracts and Works (owner decision, Shashi 2026-12-20: "auto approved ... for EO"):
// when the person who raised a request also holds the Executive Officer seat at that temple, the approval step is done at once and marked,
// instead of being refused as "your own request". Everyone else is unchanged: the requester never approves their own request, and a requester
// who holds the approving role (but is not the EO) goes to the EO. The approval still needs the EO's current authority (limit, instrument).
import { placeSeatsFor } from './roles.ts';
import type { Assignment } from './roles.ts';

export const eoOwnReason = 'Asked by the Executive Officer, so it was approved automatically.';
export const eoOwnMark = 'Auto-approved: asked by the Executive Officer';

// The initiator stands in for "someone other than the decider" so the usual authority and limit checks still run; the decider is the EO.
export const ownMark = (op: { actor: { personId: string } }) => 'eo-own:' + op.actor.personId;

export const holdsEo = (actor: { assignment?: Assignment }, institution: string) =>
  !!actor.assignment && placeSeatsFor(actor.assignment).some(s => s.role === 'executive-officer' && s.institution === institution && !s.revoked);

// This decision is the EO's own request: the asker is the person deciding, and they hold the EO seat here.
export const isEoOwn = (_body: Record<string, unknown>, actor: { personId: string; assignment?: Assignment }, institution: string | undefined, requester: string | undefined) => 
  !!institution && !!requester && requester === actor.personId && holdsEo(actor, institution);

// Run the approval right after the request when the asker is the EO; anything the approval refuses (limit, state) simply stays pending for the normal route.
export async function autoApprove<T>(own: boolean, run: () => Promise<T>): Promise<T | undefined> {
  if (!own) return undefined;
  try { return await run(); } catch { return undefined; }
}
