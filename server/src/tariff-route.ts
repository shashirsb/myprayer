// Which way a prasada price is approved at a temple (Phase 6, ChatGPT ruling 2026-12-26). 'eo_final' is the existing route: the administrator proposes, the Executive Officer decides.
// 'eo_then_dc' is the governed pilot route: the administrator proposes, the Executive Officer reviews, the District Commissioner approves, with an approval reference. A temple is on
// 'eo_final' until the District Commissioner approves a 'tariff_route' change for it. Both routes keep the same rate records and history.
import type { HospitalityTx } from './hospitality-store.ts';
export type TariffRoute = 'eo_final' | 'eo_then_dc';
export async function activeTariffRoute(reader: Pick<HospitalityTx, 'find'>, institution: string): Promise<TariffRoute> {
  const approved = (await reader.find('stayChanges', { institution, kind: 'tariff_route', status: 'approved' })).reverse().sort((a, b) => (b.dc?.at ?? '').localeCompare(a.dc?.at ?? ''));
  return approved[0]?.payload.route === 'eo_then_dc' ? 'eo_then_dc' : 'eo_final';
}
