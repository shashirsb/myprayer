// CR-1 (Shashi 2026-12-19): what is happening at a counter now, for the Counters page and for the Pause and Remove checks (src/device-admin.ts).
// A sale is "at" a counter when it was started by someone stationed there (holds do not record a counter) and still waits for payment:
// active and not past its expiry. A till is "not handed over" while it is open in src/counter-tills.ts (issued, opened or closing, until the
// cash is received or the float cancelled).
import type { CounterInUse, StaffAtStation } from './device-admin.ts';
import type { Hold } from './slots.ts';

type Till = { status: string; businessDay: string; number: string };
export function counterInUse(deps: { holds: (institution: string) => Promise<Hold[]>; staffAt?: (institution: string) => Promise<StaffAtStation[]>;
  tills?: (institution: string, counter: string) => Promise<Till[]> }): CounterInUse {
  return async (institution, counterId, at) => {
    const now = at.toISOString();
    const [holds, staff, tills] = await Promise.all([deps.holds(institution), deps.staffAt?.(institution) ?? Promise.resolve([]), deps.tills?.(institution, counterId) ?? Promise.resolve([])]);
    const people = new Set(staff.filter(s => s.station === counterId).map(s => s.personId));
    const waiting = holds.filter(h => h.status === 'active' && h.expiresAt > now && people.has(h.createdBy)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const till = tills[0];
    return { waiting: { count: waiting.length, totalMinor: waiting.reduce((s, h) => s + h.totalMinor, 0), ...(waiting[0] ? { since: waiting[0].createdAt } : {}) },
      ...(till ? { till: { status: till.status, businessDay: till.businessDay, number: till.number } } : {}) };
  };
}
