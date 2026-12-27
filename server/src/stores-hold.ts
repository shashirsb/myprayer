// Phase 7 round 2: while a stocktake is being counted or waiting for approval, the batches on it do not move (ChatGPT J11: "control or reconcile"). A movement of such a batch is refused with the
// stocktake number, so the book quantity fixed at the reference time is still the book quantity when the counts are approved.
import { Refusal } from './hospitality-core.ts';
import type { HospitalityTx } from './hospitality-store.ts';
export async function assertNotUnderStocktake(tx: Pick<HospitalityTx, 'find'>, institution: string, lotId: string) {
  const active = (await tx.find('stocktakes', { institution })).find(s => (s.status === 'counting' || s.status === 'submitted') && s.lines.some(l => l.storesLotId === lotId));
  if (active) throw new Refusal('lot_under_stocktake', 409, { stocktake: active.number });
}
