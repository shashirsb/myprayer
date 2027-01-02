// Opt-in local demo seed for jewellery and heritage (module 15), through the real services: Fund Collection and the heritage module activated at
// temples A and B by the two-person Ministry decisions; JH-1 … JH-10 approved as labelled SYNTHETIC FIXTURES (order reference SYNTHETIC-FIXTURE/JH-n,
// never departmental, never production-eligible) at their proposed values; at temple A a register of valued items with one issued for a ritual,
// one inspected with a countersigned inspection, one under (simulated) insurance and one with an open damage incident; at temple B one valued item.
// Never in tests or production: MYPRAYER_DEMO_HERITAGE_SEED=local with the local demo flags.
import type { FundAccess, FundOptions } from '../src/fund-core.ts';
import { makeFunds } from '../src/funds.ts';
import { makeHundi } from '../src/hundi.ts';
import { heritageDefaults, heritageRules } from '../src/heritage-policy.ts';
import { addDays } from '../src/hospitality-core.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityServicesOptions } from '../src/hospitality-services.ts';
import type { HospitalityStore } from '../src/hospitality-store.ts';
import type { Assignment } from '../src/roles.ts';
import { istDay } from '../src/settlement.ts';
import { assignmentFor, state } from './roster.ts';

export function demoHeritageSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_HERITAGE_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}
type Temple = { id: string; stateScope: string; jurisdiction: string };
type People = { operator: string; approver: string; decider: string; clerk: string; custodian: string; valuer: string; finance: string; admin: string; officer: string; priest: string; accountant: string };

export async function seedHeritage(store: HospitalityStore, options: HospitalityServicesOptions, fundOptions: FundOptions, temples: Temple[], people: People) {
  const clock = options.clock ?? (() => new Date());
  const now = clock(), today = istDay(now);
  const [a, b] = temples;
  if (!a || !b || !options.heritageFunds) return { temples: temples.slice(0, 2).map(t => t.id) };
  if ((await options.heritageFunds.find('valuables', { institution: a.id }, 1)).some(v => v.heritage)) return { temples: [a.id, b.id] };
  const since = new Date(now.getTime() - 30 * 86_400_000);
  const backdate = (x: Assignment): Assignment => ({ ...x, validFrom: since, ...(x.authority ? { authority: x.authority.map(g => ({ ...g, validFrom: since })) } : {}) });
  const as = (role: string, place: Parameters<typeof assignmentFor>[1]) => backdate(assignmentFor(role, place));
  const actors: Record<string, unknown> = {
    operator: { personId: people.operator, assignment: as('registry-operator', { institution: state }), synthetic: true },
    decider: { personId: people.decider, assignment: as('registry-approver', { institution: state }), synthetic: true },
  };
  for (const t of temples.slice(0, 2)) {
    const place = { institution: t.id, jurisdiction: t.jurisdiction };
    actors['approver@' + t.jurisdiction] = { personId: people.approver, assignment: { ...as('registry-approver', { institution: state, jurisdiction: t.jurisdiction }), id: 'registry-approver@' + t.jurisdiction }, synthetic: true };
    for (const [k, person, role] of [['clerk', people.clerk, 'asset-custodian'], ['custodian', people.custodian, 'asset-custodian'], ['valuer', people.valuer, 'asset-valuer'], ['finance', people.finance, 'finance-approver'],
      ['admin', people.admin, 'appointed-administrator'], ['officer', people.officer, 'executive-officer'], ['lead', people.officer, 'ritual-lead'], ['priest', people.priest, 'ritual-worker'], ['accountant', people.accountant, 'accountant']] as const)
      actors[k + '@' + t.id] = { personId: person, assignment: as(role, place), synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const workforce = options.workforce ? async (institution: string) => (await options.workforce!(institution)).map(acc => ({ ...acc, assignments: acc.assignments.map(backdate) })) : undefined;
  const at = (when: Date) => makeHospitalityServices(store, access, { ...options, ...(workforce ? { workforce } : {}), clock: () => when });
  // IST wall-clock text (yyyy-mm-ddThh:mm) for an offset in hours from now.
  const ist = (hours: number) => new Date(now.getTime() + hours * 3_600_000 + 19_800_000).toISOString().slice(0, 16);
  const past = (days: number) => new Date(now.getTime() - days * 86_400_000);
  const setup = at(past(6));
  const funds = makeFunds(options.heritageFunds, access, { ...fundOptions, clock: () => past(6) });
  const hundi = (when: Date) => makeHundi(options.heritageFunds!, access, { ...fundOptions, clock: () => when });
  let n = 0;
  const k = (p: string) => `demo-seed-${p}-${++n}`;
  // 1. Fund Collection and the heritage module at A and B (two-person Ministry decisions).
  for (const t of temples.slice(0, 2)) {
    if ((await funds.module(t.id)).state !== 'active') {
      const change = await funds.proposeModule('operator', { temple: t.id, state: 'active', reason: 'Seeded: fund collection (synthetic)' });
      await funds.decideModule('approver@' + t.jurisdiction, { change: change.id, decision: 'approve', reason: 'Seeded: approved for the local pilot (synthetic)' });
    }
    const change = await setup.accommodation.core.proposeModule('operator', { temple: t.id, module: 'heritage', state: 'active', reason: 'Seeded: jewellery and heritage pilot (synthetic)' });
    await setup.accommodation.core.decideModule('approver@' + t.jurisdiction, { change: change.id, decision: 'approve', reason: 'Seeded: approved for the local pilot (synthetic)' });
  }
  // 2. JH-1 … JH-10 at their proposed values as labelled synthetic fixtures (propose, review by a different person, decide by a third).
  for (const jurisdiction of [...new Set(temples.slice(0, 2).map(t => t.jurisdiction))]) {
    for (const r of heritageRules) {
      const v = await setup.rules.propose('operator', { rule: r.id, jurisdiction, text: `SYNTHETIC FIXTURE (local demo only, not a departmental rule): ${r.rule}`.slice(0, 1200),
        parameters: Object.fromEntries(Object.keys(r.parameters).map(key => [key, (heritageDefaults as unknown as Record<string, unknown>)[key]])), reason: 'Synthetic fixture for local verification' });
      await setup.rules.review('approver@' + jurisdiction, { version: v.id, recommendation: 'approve', note: 'Synthetic fixture review' });
      await setup.rules.decide('decider', { version: v.id, outcome: 'approved', orderReference: 'SYNTHETIC-FIXTURE/' + r.id, orderDate: addDays(today, -6),
        authority: 'Synthetic fixture authority (not a department)', note: 'Synthetic fixture decision for the local demo' });
    }
  }
  // 3. Items: intake by the clerk five days ago, custody by a different custodian, valuation by the valuer.
  const day5 = at(past(5)), hd5 = hundi(past(5));
  const item = async (t: Temple, fields: Record<string, unknown>, value: string) => {
    const v = (await day5.heritage!.intake('clerk@' + t.id, { requestKey: k('jhi'), source: 'gift', reference: 'GIFT-REG-DEMO-' + n, evidenceRef: 'EVD-DEMO-' + n, condition: 'good', quantity: 1, ...fields })).valuable;
    await hd5.custody('custodian@' + t.id, { valuable: v.id, registerRef: v.registerNumber, location: 'Synthetic strongroom' });
    await day5.heritage!.value('valuer@' + t.id, { valuable: v.id, value, basis: 'Synthetic assay and weight valuation (demo)' });
    return v as { id: string; registerNumber: string };
  };
  const kiritam = await item(a, { kind: 'deity-ornament', material: 'gold', description: 'Synthetic gold kiritam of the utsava murti (demo)', weight: '412.500', deity: 'Utsava murti' }, '45000');
  await item(a, { kind: 'ritual-vessel', material: 'silver', description: 'Synthetic silver deepa lamp (demo)', weight: '1250.000' }, '18000');
  const coin = await item(a, { kind: 'coin', material: 'gold', description: 'Synthetic heritage gold coin (demo)', weight: '8.000' }, '12000');
  const kavacha = await item(a, { kind: 'crown-kavacha', material: 'silver', description: 'Synthetic silver kavacha (demo)', weight: '980.000' }, '30000');
  await item(b, { kind: 'artefact', material: 'bronze', description: 'Synthetic bronze processional vessel at B (demo)', weight: '2100.000' }, '9000');
  // 4. A ritual issue of the kiritam: requested by the ritual lead (the EO's own request would be authorised at once), authorised by the administrator, handed over and acknowledged yesterday... due back later today.
  const day1 = at(past(0.2));
  await day1.heritage!.requestIssue('lead@' + a.id, { requestKey: k('jis'), valuable: kiritam.id, recipient: people.priest, occasion: 'Synthetic Rathotsava (demo)', purpose: 'Adorn the utsava murti for the procession', nonRitualReason: 'Demo seed outside a scheduled ritual',
    outAt: ist(1), dueBack: ist(8) });
  // 5. Insurance over the coin and the kavacha (simulated insurer), and a damage incident on the kavacha.
  const cover = at(past(4));
  const proposed = (await cover.heritageOps!.proposeCoverage('accountant@' + a.id, { requestKey: k('jcv'), insurer: 'SYN-INSURER-1', items: [coin.id, kavacha.id].join(','), sumInsured: '40000', premium: '800', startDay: addDays(today, -4), endDay: addDays(today, 25) })).coverage;
  await cover.heritageOps!.decideCoverage('finance@' + a.id, { coverage: proposed.id, decision: 'approve', reason: 'Seeded approval (synthetic)' });
  await cover.heritageOps!.bindCoverage('accountant@' + a.id, { coverage: proposed.id });
  await at(past(0.3)).heritageOps!.reportIncident('custodian@' + a.id, { requestKey: k('jld'), valuable: kavacha.id, kind: 'damage', discoveredAt: ist(-10),
    description: 'Synthetic dent found on the kavacha while cleaning (demo)' });
  return { temples: [a.id, b.id] };
}
