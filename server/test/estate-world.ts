// Shared world for the Batch 5 estate tests (M09).
import { randomUUID } from 'node:crypto';
import { demoAssetCustodian, demoLogin, demoSanitationAccountant } from '../dev/demo.ts';
import { hospitalityWorld } from './hospitality-world.ts';

export async function lifecycleWorld() {
  const w = await hospitalityWorld({ activate: { accommodation: [], prasada: [], estate: ['a', 'b'] } });
  const h = w.h;
  w.minute();
  const clerk = { a: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-a'), b: await h.signIn(demoAssetCustodian, 'asset-custodian@temple-b') };
  const approver = w.rateApprover;
  const selfClerk = await h.signIn(demoLogin, 'asset-custodian@temple-a');           // demo-operator as estate clerk
  const selfApprover = w.selfRateApprover;                                             // demo-operator as appointed administrator of A
  const accountant = await h.signIn(demoLogin, 'accountant@temple-a');               // demo-operator as accountant
  w.minute();
  const accountant2 = await h.signIn(demoSanitationAccountant, 'accountant@temple-a');
  const accountantB = await h.signIn(demoLogin, 'accountant@temple-b');
  let ref = 0;
  const property = async (fields: Record<string, unknown> = {}, who = clerk.a) => (await w.ok(h.request('/v1/estate/properties', who, { requestKey: w.next('prp'), reference: 'SYN-LC-' + (++ref),
    name: 'Shop No. ' + ref + ', car street', kind: 'shop', location: 'Car street, south side', ...fields }))).property;
  const lease = async (fields: Record<string, unknown> = {}, who = clerk.a, by = approver.a) => {
    const p = await property({}, who);
    const l = (await w.ok(h.request('/v1/estate/leases', who, { property: p.id, requestKey: w.next('lse'), lesseeName: 'Synthetic Flower Stores', lesseeKind: 'organisation', purpose: 'Flower shop',
      rent: '4500', startMonth: '2026-11', termMonths: '12', dueDay: '5', ...fields }))).lease;
    await w.ok(h.request('/v1/estate/leases/decide', by, { lease: l.id, decision: 'approve', reason: 'Approved under the synthetic instrument' }), 200);
    return { p, l };
  };
  const post = (path: string, who: string, body: Record<string, unknown>) => h.request(path, who, { requestKey: w.next('k'), ...body });
  const demand = async (l: string, period: string) => (await w.ok(post('/v1/estate/demands', clerk.a, { lease: l, period }))).demand;
  const recon = async (who = accountant) => (await w.ok(h.request('/v1/estate/reconciliation', who), 200));
  const events = async () => (await h.events()).filter(e => e.action.startsWith('estate.'));
  return { w, h, clerk, approver, selfClerk, selfApprover, accountant, accountant2, accountantB, property, lease, post, demand, recon, events };
}
