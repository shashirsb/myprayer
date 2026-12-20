// Pre-GCP batch 8 (M11-02, RX-1): partial-day blackout windows on a module 11 calendar day. A ritual [start, end) clashes with an active
// (not lifted) window [from, to) when the two overlap. Times are IST wall-clock "HH:MM" on the same day.
import type { RitualDay } from './hospitality-store.ts';

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
// In force: not lifted, and not waiting for the Executive Officer's approval or rejected by them.
export const activeWindows = (day: Pick<RitualDay, 'windows'> | null | undefined) => (day?.windows ?? []).filter(w => !w.lifted && w.status !== 'proposed' && w.status !== 'rejected');
// In force or waiting for approval: these hold their time against another closure on the same day.
export const heldWindows = (day: Pick<RitualDay, 'windows'> | null | undefined) => (day?.windows ?? []).filter(w => !w.lifted && w.status !== 'rejected');
export function windowClash(day: Pick<RitualDay, 'windows'> | null | undefined, start: string, end: string) {
  const s = minutes(start), e = minutes(end);
  return activeWindows(day).find(w => s < minutes(w.to) && minutes(w.from) < e) ?? null;
}
