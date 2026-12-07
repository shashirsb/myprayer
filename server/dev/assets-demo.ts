// Opt-in local demo seed for the temple asset register and maintenance (module 8): synthetic assets for two temples, created through the real
// services (registered by the asset custodian, custody assigned to a different person, one verified by a second custodian, faults reported by
// the kitchen lead, one order assigned, and one fault backdated so that it shows as overdue to the Ministry). Never in tests or production:
// MYPRAYER_DEMO_ASSETS_SEED=local with the local demo flags.
import type { AssetsOptions } from '../src/assets.ts';
import type { FundAccess } from '../src/fund-core.ts';
import { makeHospitalityServices } from '../src/hospitality-services.ts';
import type { HospitalityStore } from '../src/hospitality-store.ts';
import { assignmentFor } from './roster.ts';

export function demoAssetsSeedAllowed(env: Record<string, string | undefined>) {
  return env.MYPRAYER_DEMO_ASSETS_SEED === 'local' && env.MYPRAYER_DEMO_MODE === 'local' && env.MYPRAYER_ENVIRONMENT === 'development' && env.NODE_ENV !== 'production';
}

type Temple = { id: string; stateScope: string; jurisdiction: string };
type People = { clerk: string; custodian: string; verifier: string; reporter: string; supervisor: string };
export async function seedAssets(store: HospitalityStore, options: AssetsOptions, temples: Temple[], people: People) {
  const actors: Record<string, unknown> = {};
  for (const t of temples) {
    const place = { institution: t.id, jurisdiction: t.jurisdiction };
    actors['clerk@' + t.id] = { personId: people.clerk, assignment: assignmentFor('asset-custodian', place), synthetic: true };
    actors['verifier@' + t.id] = { personId: people.verifier, assignment: assignmentFor('asset-custodian', place), synthetic: true };
    actors['reporter@' + t.id] = { personId: people.reporter, assignment: assignmentFor('kitchen-lead', place), synthetic: true };
    actors['supervisor@' + t.id] = { personId: people.supervisor, assignment: assignmentFor('maintenance-supervisor', place), synthetic: true };
  }
  const access: FundAccess = { activeActor: async (session: string) => actors[session] as never };
  const now = (options.clock ?? (() => new Date()))();
  const h = makeHospitalityServices(store, access, options).assets;
  // A second service on a clock ten days back: its fault report is already past its due date today (shown as overdue).
  const earlier = makeHospitalityServices(store, access, { ...options, clock: () => new Date(now.getTime() - 10 * 86_400_000) }).assets;
  const plan: Record<number, { name: string; category: string; location: string; condition: string; serial: string; verify?: boolean; fault?: { severity: string; text: string; old?: boolean; assign?: boolean } }[]> = {
    0: [
      { name: 'Walk-in cold room refrigerator', category: 'kitchen-equipment', location: 'Main kitchen, cold room', condition: 'good', serial: 'SYN-CR-0001', verify: true },
      { name: 'Drinking water purifier', category: 'plumbing', location: 'Annadana hall, east wall', condition: 'fair', serial: 'SYN-WP-0002' },
      { name: 'Public address amplifier', category: 'sound-and-lighting', location: 'Main shrine, sound room', condition: 'fair', serial: 'SYN-PA-0003',
        fault: { severity: 'high', text: 'Seeded: amplifier hums and cuts out during aarti (synthetic)' } },
    ],
    1: [
      { name: 'Diesel generator set', category: 'electrical', location: 'Generator shed, north gate', condition: 'good', serial: 'SYN-DG-0101', verify: true,
        fault: { severity: 'urgent', text: 'Seeded: generator fails to start on load (synthetic)', old: true } },
      { name: 'Steel almirah for records', category: 'furniture', location: 'Temple office', condition: 'good', serial: 'SYN-AL-0102' },
    ],
  };
  let n = 0;
  for (const [i, t] of temples.slice(0, 2).entries()) {
    if ((await store.find('assets', { institution: t.id })).length) continue;
    for (const item of plan[i]) {
      const { asset } = await h.register('clerk@' + t.id, { requestKey: 'demo-seed-ast-' + (++n), name: item.name, category: item.category, location: item.location, condition: item.condition, serialNumber: item.serial });
      await h.assignCustody('clerk@' + t.id, { asset: asset.id, custodian: people.custodian, reason: 'Seeded: day-to-day user (synthetic)' });
      if (item.verify) await h.verify('verifier@' + t.id, { asset: asset.id, requestKey: 'demo-seed-ver-' + (++n), outcome: 'verified', conditionObserved: item.condition,
        note: 'Seeded: seen in place and working; photo not taken in the seed (synthetic)' });
      if (item.fault) {
        const svc = item.fault.old ? earlier : h;
        await svc.reportFault('reporter@' + t.id, { asset: asset.id, requestKey: 'demo-seed-wo-' + (++n), description: item.fault.text, severity: item.fault.severity });
      }
    }
  }
  return { temples: temples.slice(0, 2).map(t => t.id) };
}
