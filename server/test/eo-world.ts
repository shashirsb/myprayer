// The Executive Officer of an EO-final, one-line temple (the Sri Vishnu Sagara laptop shape): a person other than the demo operator, holding the EO-final
// seat that dev/roster.ts gives every synthetic EO, so approval tests see what the laptop EO sees (same permission list, same authority instruments).
// `eo` is a signed-in cookie for Synthetic Temple A. Everything else is the hospitality world.
import assert from 'node:assert/strict';
import { demoApprover } from '../dev/demo.ts';
import { assignmentFor } from '../dev/roster.ts';
import { hospitalityWorld } from './hospitality-world.ts';

type Options = Parameters<typeof hospitalityWorld>[0];
export async function eoWorld(options?: Options) {
  return withEo(await hospitalityWorld(options));
}
// The same, for a world that was already built on top of the hospitality world (ritual, estate, ...): pass its `w`.
export async function withEo(w: Awaited<ReturnType<typeof hospitalityWorld>>) {
  const account = (w.h as unknown as { accounts: Map<string, { assignments: unknown[] }> }).accounts.get(demoApprover);
  assert.ok(account, 'the second approver account exists');
  const seat = { ...assignmentFor('executive-officer', { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1' }, w.h.clock().getTime(), true, true), id: 'executive-officer-final@temple-a' };
  account.assignments.push(seat);
  w.minute();
  const eo = await w.h.signIn(demoApprover, seat.id);
  // What the approval bell lists for this person, and the page of a module's work.
  const bell = async (cookie = eo) => w.h.bell(cookie);
  const work = async (cookie = eo, path = '/temple') => {
    const scope = (await w.h.request(path, cookie)).text.match(/name="work-scope" content="([^"]+)"/)?.[1];
    assert.ok(scope);
    const r = await w.h.once(path + '/workload', cookie, undefined, { 'x-work-scope': scope });
    assert.equal(r.status, 200);
    return r.json() as { rows: { label: string; count: number; href: string }[]; approvals: { label: string; href: string; count: number }[]; unavailable: string[] };
  };
  return { ...w, eo, seat, bell, work };
}
