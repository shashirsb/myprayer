// In-memory slot and hold store for the isolated demo and tests. Shares the registry's serial queue, so its checks and writes are atomic
// with module transitions, and mirrors the MongoDB store's outcomes.
import type { EvidenceLog } from '../src/evidence.ts';
import { publicCutoff, slotStart, slotEnd } from '../src/slots.ts';
import type { Hold, HoldResult, Slot, SlotStore } from '../src/slots.ts';

export function memorySlots(evidence: EvidenceLog, serial: <T>(run: () => Promise<T>) => Promise<T>, guards: {
  writable(institution: string, kind: string): boolean; active(institution: string, kind: string): boolean; published(definitionId: string): boolean;
}): SlotStore & { slotsById: Map<string, Slot>; holdsById: Map<string, Hold> } {
  const slotsById = new Map<string, Slot>();
  const holdsById = new Map<string, Hold>();
  const copy = <T>(value: T) => structuredClone(value);
  return {
    slotsById, holdsById,
    async endedSlots(now, limit) { return [...slotsById.values()].filter(s => s.status === 'open' && slotEnd(s) <= now).slice(0, limit).map(copy); },
    closeEnded: (slot, now, event) => serial(async () => {
      const current = slotsById.get(slot.id);
      if (!current || current.status !== 'open' || slotEnd(current) > now) return false;
      await evidence.append(event);
      slotsById.set(slot.id, { ...current, status: 'closed', updatedAt: now, version: current.version + 1 });
      return true;
    }),
    async slots(institution, itemId) { return [...slotsById.values()].filter(s => s.institution === institution && (!itemId || s.itemId === itemId)).sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).map(copy); },
    async slot(id) { const s = slotsById.get(id); return s ? copy(s) : null; },
    async hold(id) { const h = holdsById.get(id); return h ? copy(h) : null; },
    async holds(institution, slotId) { return [...holdsById.values()].filter(h => h.institution === institution && (!slotId || h.slotId === slotId)).reverse().map(copy); },
    async holdByKey(institution, key) { const h = [...holdsById.values()].find(x => x.institution === institution && x.requestKey === key); return h ? copy(h) : null; },
    async dueHolds(now, limit, slotId) { return [...holdsById.values()].filter(h => h.status === 'active' && h.expiresAt <= now && (!slotId || h.slotId === slotId)).slice(0, limit).map(copy); },
    async record(event) { await evidence.append(event); },
    createSlot: (slot, event) => serial(async () => {
      if (!guards.writable(slot.institution, slot.kind)) return 'closed' as const;
      if ([...slotsById.values()].some(s => s.institution === slot.institution && s.itemId === slot.itemId && s.date === slot.date && s.start === slot.start)) return 'conflict' as const;
      await evidence.append(event);
      slotsById.set(slot.id, copy(slot));
      return 'saved' as const;
    }),
    updateSlot: (slot, change, event, at) => serial(async () => {
      if (!guards.writable(slot.institution, slot.kind)) return 'closed' as const;
      const current = slotsById.get(slot.id);
      if (!current || current.version !== slot.version) return 'conflict' as const;
      if (change.capacity !== undefined && current.held + (current.booked ?? 0) > change.capacity) return 'below_held' as const;
      await evidence.append(event);
      slotsById.set(slot.id, { ...current, ...change, version: current.version + 1, updatedAt: at });
      return 'saved' as const;
    }),
    createHold: (hold, event, clock, definitionId, channel) => serial(async (): Promise<HoldResult> => {
      const earlier = [...holdsById.values()].find(h => h.institution === hold.institution && h.requestKey === hold.requestKey);
      if (earlier) return { result: earlier.requestDigest === hold.requestDigest ? 'replay' : 'key_reused', hold: copy(earlier) };
      if (!guards.active(hold.institution, hold.offering.kind)) return { result: 'closed' };
      if (definitionId && !guards.published(definitionId)) return { result: 'definition_closed' };
      const slot = slotsById.get(hold.slotId);
      if (!slot || slot.status !== 'open') return { result: 'slot_closed' };
      const now = clock().toISOString();
      if (channel === 'counter' && slotEnd(slot) <= now) return { result: 'slot_ended' };
      if (channel !== 'counter' && publicCutoff(slot) <= now) return { result: 'slot_started' };
      if (slot.held + (slot.booked ?? 0) + hold.quantity > slot.capacity) return { result: 'sold_out' };
      await evidence.append(event);
      slotsById.set(slot.id, { ...slot, held: slot.held + hold.quantity });
      holdsById.set(hold.id, copy(hold));
      return { result: 'saved' };
    }),
    closeHold: (hold, status, event, at, by, reason) => serial(async () => {
      const current = holdsById.get(hold.id);
      if (!current || current.status !== 'active') return 'conflict' as const;
      const slot = slotsById.get(hold.slotId)!;
      if (slot.held < hold.quantity) throw new Error('slot_held_invariant');
      await evidence.append(event);
      holdsById.set(hold.id, { ...current, status, closedAt: at, closedBy: by, closedReason: reason });
      slotsById.set(slot.id, { ...slot, held: slot.held - hold.quantity });
      return 'saved' as const;
    }),
  };
}
