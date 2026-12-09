// Opt-in local demo seed for temple property and lease revenue (module 9): synthetic property, leases, demands and receipts for two temples,
// created through the real services (registered and proposed by the estate clerk, activated by a different appointed administrator, demands
// raised by the clerk and receipts recorded by the accountant), so that temple A shows paid, part-paid and overdue months and temple B an
// unpaid overdue month. Never in tests or production: MYPRAYER_DEMO_ESTATE_SEED=local with the local demo flags.
import type { EstateOptions } from '../src/estate.ts';
import { addMonths, monthOf } from '../src/estate.ts';
import type { FundAccess } from '../src/fund-core.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityStore } from '../src/hospitality-store.ts';
import { istDay } from '../src/settlement.ts';
import { assignmentFor } from './roster.ts';

export function demoEstateSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_ESTATE_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}

type Temple = { id: string; stateScope: string; jurisdiction: string };
type People = { clerk: string; approver: string; accountant: string };
export async function seedEstate(store: HospitalityStore, options: EstateOptions, temples: Temple[], people: People) {
  const actors: Record<string, unknown> = {};
  for (const t of temples) {
    const place = { institution: t.id, jurisdiction: t.jurisdiction };
    actors['clerk@' + t.id] = { personId: people.clerk, assignment: assignmentFor('asset-custodian', place), synthetic: true };
    actors['approver@' + t.id] = { personId: people.approver, assignment: assignmentFor('appointed-administrator', place), synthetic: true };
    actors['accountant@' + t.id] = { personId: people.accountant, assignment: assignmentFor('accountant', place), synthetic: true };
    // Pre-GCP batch 5: the estate module is activated per temple by two different Ministry people (the real two-person path).
    actors['operator@' + t.stateScope] = { personId: 'demo-registry-operator', assignment: assignmentFor('registry-operator', { institution: t.stateScope }), synthetic: true };
    actors['registry-approver@' + t.jurisdiction] = { personId: 'demo-registry-approver', assignment: { ...assignmentFor('registry-approver', { institution: t.stateScope, jurisdiction: t.jurisdiction }), id: 'registry-approver@' + t.jurisdiction }, synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const month = monthOf(istDay((options.clock ?? (() => new Date()))()));
  const services = makeHospitalityServices(store, access, options);
  const h = services.estate;
  for (const t of temples.slice(0, 2)) {
    if ((await store.get('modules', t.id + '|estate'))?.state === 'active') continue;
    const change = await services.accommodation.core.proposeModule('operator@' + t.stateScope, { temple: t.id, module: 'estate', state: 'active', reason: 'Seeded: estate module for the local pilot' });
    await services.accommodation.core.decideModule('registry-approver@' + t.jurisdiction, { change: change.id, decision: 'approve', reason: 'Seeded: approved for the local pilot' });
  }
  let n = 0;
  const k = (p: string) => `demo-seed-${p}-${++n}`;
  type Plan = { reference: string; name: string; kind: string; location: string; area?: number;
    lease?: { lessee: string; kind?: string; rent: string; startBack: number; term: number; purpose: string; approve: boolean; months?: { back: number; pay?: string[] }[] } };
  const plan: Record<number, Plan[]> = {
    0: [
      { reference: 'SYN-KHATA-101/1', name: 'Shop No. 1, temple street', kind: 'shop', location: 'Car street, south side (synthetic)', area: 18,
        lease: { lessee: 'Synthetic Flowers and Pooja Stores', kind: 'organisation', rent: '4500', startBack: 3, term: 11, purpose: 'Flower and pooja articles shop', approve: true,
          months: [{ back: 3, pay: ['4500'] }, { back: 2, pay: ['2000', '1000'] }, { back: 1 }, { back: 0 }] } },
      { reference: 'SYN-SY-22/4', name: 'Kalyana mantapa annexe', kind: 'hall', location: 'North gate (synthetic)', area: 240 },
      { reference: 'SYN-SY-57/2', name: 'Arecanut garden, 1 acre', kind: 'agricultural-land', location: 'Synthetic village, survey 57/2', area: 4047,
        lease: { lessee: 'Synthetic Farmer Gowda', rent: '1200', startBack: 0, term: 12, purpose: 'Arecanut cultivation', approve: false } },
    ],
    1: [
      { reference: 'SYN-DOOR-7', name: 'Office room near the east gate', kind: 'building', location: 'East gate, first floor (synthetic)', area: 30,
        lease: { lessee: 'Synthetic Travel Desk', kind: 'organisation', rent: '3000', startBack: 2, term: 12, purpose: 'Pilgrim travel desk', approve: true, months: [{ back: 2, pay: ['3000'] }, { back: 1 }] } },
    ],
  };
  for (const [i, t] of temples.slice(0, 2).entries()) {
    if ((await store.find('properties', { institution: t.id })).length) continue;
    for (const item of plan[i]) {
      const { property } = await h.registerProperty('clerk@' + t.id, { requestKey: k('prp'), reference: item.reference, name: item.name, kind: item.kind, location: item.location, ...(item.area ? { areaSqm: item.area } : {}) });
      if (!item.lease) continue;
      const L = item.lease;
      const { lease } = await h.proposeLease('clerk@' + t.id, { property: property.id, requestKey: k('lse'), lesseeName: L.lessee, lesseeKind: L.kind ?? 'individual', rent: L.rent,
        startMonth: addMonths(month, -L.startBack), termMonths: L.term, dueDay: 5, purpose: L.purpose });
      if (!L.approve) continue;
      await h.decideLease('approver@' + t.id, { lease: lease.id, decision: 'approve', reason: 'Seeded: approved under the synthetic authority instrument' });
      for (const m of L.months ?? []) {
        const { demand } = await h.raiseDemand('clerk@' + t.id, { lease: lease.id, period: addMonths(month, -m.back), requestKey: k('dmd') });
        for (const amount of m.pay ?? []) await h.recordReceipt('accountant@' + t.id, { demand: demand.id, requestKey: k('rrc'), amount, mode: 'cash' });
      }
    }
  }
  return { temples: temples.slice(0, 2).map(t => t.id) };
}
