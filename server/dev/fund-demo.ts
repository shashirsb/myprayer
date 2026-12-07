// Local demo helpers for fund collection (development only; not part of the production image).
//  - syntheticCameraVerifier: an opt-in fixture for the demo's face/liveness step (MYPRAYER_DEMO_CAMERA=synthetic-content). It judges the
//    two captured frames by content only: both must decode as JPEG and show a lit, non-uniform scene (Chrome's synthetic camera pattern or a
//    real camera) to be "verified"; a covered, black or blank camera is "denied". No face recognition or biometric data is involved.
//  - seedFunds: the opt-in seeded demo (MYPRAYER_DEMO_FUNDS_SEED=local) for a quick hands-on check. It activates the fund module for
//    Synthetic Temple A through the real two-person Ministry decision (the synthetic registry operator proposes, the synthetic registry
//    approver decides; both evidenced), then records a few synthetic donations and registers a hundi box through the same services.
//    Temple B stays inactive, so the inactive guidance and the two-person activation remain visible; tests never set this option.
import { jpegLuma } from '../src/receipt-image-process.ts';
import type { FundAccess, FundOptions } from '../src/fund-core.ts';
import { makeFunds } from '../src/funds.ts';
import { makeHundi } from '../src/hundi.ts';
import type { FundStore } from '../src/funds-store.ts';
import { assignmentFor } from './roster.ts';

export async function syntheticCameraVerifier(_reference: string, _direction: string, frames: string[]) {
  const stats = frames.map(f => jpegLuma(Buffer.from(f, 'base64')));
  return stats.length === 2 && stats.every(s => !!s && s.mean >= 40 && s.spread >= 8);
}

export function demoFundSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_FUNDS_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}

export async function seedFunds(store: FundStore, options: FundOptions, temple: { id: string; stateScope: string; jurisdiction: string }, people: { operator: string; approver: string; counter: string; hundi: string }) {
  const actors: Record<string, unknown> = {
    operator: { personId: people.operator, assignment: assignmentFor('registry-operator', { institution: temple.stateScope }), synthetic: true },
    approver: { personId: people.approver, assignment: assignmentFor('registry-approver', { institution: temple.stateScope, jurisdiction: temple.jurisdiction }), synthetic: true },
    counter: { personId: people.counter, assignment: assignmentFor('donation-counter-worker', { institution: temple.id, jurisdiction: temple.jurisdiction }), synthetic: true },
    hundi: { personId: people.hundi, assignment: assignmentFor('hundi-counter', { institution: temple.id, jurisdiction: temple.jurisdiction }), synthetic: true },
  };
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const funds = makeFunds(store, access, options), hundi = makeHundi(store, access, options);
  if ((await funds.module(temple.id)).state !== 'active') {
    const change = await funds.proposeModule('operator', { temple: temple.id, state: 'active', reason: 'Local demo seed (synthetic)' });
    await funds.decideModule('approver', { change: change.id, decision: 'approve', reason: 'Local demo seed approval (synthetic)' });
  }
  const donations = [
    { fund: 'general', amount: '501', mode: 'cash', donorKind: 'named', donor: { name: 'Synthetic Donor One', phone: '9000000001' } },
    { fund: 'annadana', amount: '1116', mode: 'upi', reference: 'UPI-SEED-0001', donorKind: 'named', donor: { name: 'Synthetic Donor Two' } },
    { fund: 'goshala', amount: '251', mode: 'cash', donorKind: 'anonymous' },
  ];
  let n = 0;
  for (const d of donations) await funds.issueDonation('counter', { requestKey: 'demo-seed-donation-' + (++n), ...d });
  const boxes = await store.find('boxes', { institution: temple.id, code: 'HB-SEED-1' });
  if (!boxes.length) await hundi.registerBox('hundi', { code: 'HB-SEED-1', location: 'Synthetic main shrine entrance', fund: 'general', seal: 'SEAL-SEED-0001' });
  return { donations: n };
}
