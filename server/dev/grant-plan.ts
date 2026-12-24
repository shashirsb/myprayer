// The plan of a permission grant to seats granted before a role template gained the permission (used by dev/grant-sankalpa-read.ts, tested in
// test/grant-plan.test.ts). Pure: it only decides; the script writes. A seat gets a permission only if (a) it is live, (b) its role is one of the named roles
// and (c) its own role template (with its EO-final and single-line flags) allows the permission. Running it again over the updated rows plans nothing.
import type { Account } from '../src/access.ts';
import { roleTemplate } from '../src/roles.ts';

type Seat = Account['assignments'][number];
const live = (s: Seat, now: Date) => !s.revoked && s.validFrom <= now && (!s.validUntil || s.validUntil > now);

export function planGrant<T extends Account>(rows: T[], roles: string[], wanted: string[], now: Date) {
  return rows.map(row => {
    const seats = row.assignments.filter(s => live(s, now) && roles.includes(s.role)).map(s => {
      const allowed = roleTemplate(s.role, s.eoFinal, s.singleLine);
      return { id: s.id, add: wanted.filter(p => allowed.includes(p) && !s.permissions.includes(p)) };
    }).filter(s => s.add.length);
    return { row, seats };
  }).filter(p => p.seats.length);
}

export function applyPlan(row: Pick<Account, 'assignments'>, seats: { id: string; add: string[] }[]): Account['assignments'] {
  const adds = new Map(seats.map(s => [s.id, s.add]));
  return row.assignments.map(s => adds.has(s.id) ? { ...s, permissions: [...s.permissions, ...adds.get(s.id)!] } : s);
}
