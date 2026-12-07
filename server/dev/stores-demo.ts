// Opt-in local demo seed for procurement and stores (module 7): synthetic data for two temples, created through the real services (the
// two-person Ministry activation of prasada, ingredients, requests raised by the kitchen lead, decided by a different approver, received by the
// storekeeper and partly issued to the kitchen). Never in tests or production: MYPRAYER_DEMO_STORES_SEED=local with the local demo flags.
import type { FundAccess } from '../src/fund-core.ts';
import type { HospitalityOptions } from '../src/hospitality-core.ts';
import { addDays } from '../src/hospitality-core.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityStore } from '../src/hospitality-store.ts';
import { istDay } from '../src/settlement.ts';
import { assignmentFor } from './roster.ts';

export function demoStoresSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_STORES_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}

type Temple = { id: string; stateScope: string; jurisdiction: string };
export async function seedStores(store: HospitalityStore, options: HospitalityOptions, temples: Temple[], people: { operator: string; approver: string; requester: string; decider: string; keeper: string }) {
  const actors: Record<string, unknown> = {};
  for (const t of temples) {
    const place = { institution: t.id, jurisdiction: t.jurisdiction };
    actors['operator'] = { personId: people.operator, assignment: assignmentFor('registry-operator', { institution: t.stateScope }), synthetic: true };
    actors['approver@' + t.jurisdiction] = { personId: people.approver, assignment: assignmentFor('registry-approver', { institution: t.stateScope, jurisdiction: t.jurisdiction }), synthetic: true };
    actors['kitchen@' + t.id] = { personId: people.requester, assignment: assignmentFor('kitchen-lead', place), synthetic: true };
    actors['decider@' + t.id] = { personId: people.decider, assignment: assignmentFor('appointed-administrator', place), synthetic: true };
    actors['keeper@' + t.id] = { personId: people.keeper, assignment: assignmentFor('asset-custodian', place), synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const h = makeHospitalityServices(store, access, options);
  const today = istDay((options.clock ?? (() => new Date()))());
  const plan: Record<number, { ingredients: [string, string, 'g' | 'ml'][]; lot: string; supplier: string }> = {
    0: { ingredients: [['GHEE', 'Ghee', 'ml'], ['SUGAR', 'Sugar', 'g']], lot: 'GH-SEED-A1', supplier: 'Synthetic Dairy Co-op' },
    1: { ingredients: [['JAGGERY', 'Jaggery', 'g'], ['RICE', 'Rice', 'g']], lot: 'JG-SEED-B1', supplier: 'Synthetic Jaggery Traders' },
  };
  let n = 0;
  for (const [i, t] of temples.slice(0, 2).entries()) {
    if ((await h.accommodation.core.moduleOf(t.id, 'prasada')).state !== 'active') {
      const change = await h.accommodation.core.proposeModule('operator', { temple: t.id, module: 'prasada', state: 'active', reason: 'Local demo seed (synthetic)' });
      await h.accommodation.core.decideModule('approver@' + t.jurisdiction, { change: change.id, decision: 'approve', reason: 'Local demo seed approval (synthetic)' });
    }
    const existing = await store.find('ingredients', { institution: t.id });
    const ids: string[] = [];
    for (const [code, name, unit] of plan[i].ingredients) {
      const found = existing.find(x => x.code === code);
      ids.push(found ? found.id : (await h.kitchen.createIngredient('kitchen@' + t.id, { code, name, unit })).id);
    }
    if ((await store.find('purchaseRequests', { institution: t.id })).length) continue;
    // One request approved, partly received and partly issued; one awaiting a decision.
    const r1 = (await h.stores.createRequest('kitchen@' + t.id, { requestKey: 'demo-seed-pr-' + (++n), ingredient: ids[0], quantity: 5000, purpose: 'Seeded: festival prasada (synthetic)', requiredBy: addDays(today, 2) })).request;
    await h.stores.decideRequest('decider@' + t.id, { request: r1.id, decision: 'approve', reason: 'Seeded approval (synthetic)' });
    const g = (await h.stores.receive('keeper@' + t.id, { request: r1.id, requestKey: 'demo-seed-grn-' + (++n), supplier: plan[i].supplier, supplierRef: 'SYN-INV-' + (100 + i),
      supplierLot: plan[i].lot, receivedQty: 3000, acceptedQty: 3000, rejectedQty: 0, expiresOn: addDays(today, 60) })).receipt;
    await h.stores.issue('keeper@' + t.id, { storesLot: g.storesLotId, quantity: 1000, requestKey: 'demo-seed-iss-' + (++n) });
    await h.stores.createRequest('kitchen@' + t.id, { requestKey: 'demo-seed-pr-' + (++n), ingredient: ids[1], quantity: 2000, purpose: 'Seeded: daily anna dana (synthetic)', requiredBy: addDays(today, 5) });
  }
  return { temples: temples.slice(0, 2).map(t => t.id) };
}
