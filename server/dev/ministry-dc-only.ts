// One Ministry officer (ML-1, src/ministry-line.ts; Shashi 2026-12-15): the District Commissioner (deputy-commissioner seat) holds every
// Ministry decision and the other Ministry accounts are switched off, not deleted. Pure functions over synthetic accounts; the laptop runner
// (dev/ministry-dc-only-laptop.ts) keeps a copy of every account it changes so --restore puts the cascading Ministry back exactly.
import type { Account, Assignment } from '../src/access.ts';
import { isAuthorityPermission, isMinistryRole, roleTemplate } from '../src/roles.ts';
import { soleOfficerRole } from '../src/ministry-line.ts';

export const disabledReason = 'ML-1: one Ministry officer (District Commissioner)';
const ministryOnly = (u: Account) => u.assignments.length > 0 && u.assignments.every(a => isMinistryRole(a.role));

// The District Commissioner's grant with every Ministry permission and a synthetic authority instrument for each decision.
export function soleOfficerAssignment(a: Assignment, now = Date.now()): Assignment {
  const permissions = [...roleTemplate(soleOfficerRole, false, false, true)];
  return { ...a, soleOfficer: true, permissions,
    authority: permissions.filter(isAuthorityPermission).map(permission => ({
      reference: 'SYN-AUTH-ML1-' + permission, permission, validFrom: new Date(now - 86_400_000), validUntil: new Date(now + 5 * 365 * 86_400_000), maximumAmountMinor: 5_000_000,
      ...(permission === 'staff.assignment.approve' && a.jurisdiction ? { jurisdictions: [a.jurisdiction] } : {}) })) };
}

// Returns the accounts after the change and the ids of those it changed (the runner backs those up first).
export function dcOnly(users: Account[], now = Date.now()) {
  const changed: string[] = [];
  const out = users.map(u => {
    if (!ministryOnly(u)) return u;
    if (u.assignments.some(a => a.role === soleOfficerRole)) {
      changed.push(u.id);
      return { ...u, enabled: true, assignments: u.assignments.map(a => a.role === soleOfficerRole ? soleOfficerAssignment(a, now) : a) };
    }
    if (!u.enabled) return u;
    changed.push(u.id);
    return { ...u, enabled: false, disabledReason } as Account;
  });
  if (!out.some(u => u.enabled && u.assignments.some(a => a.soleOfficer))) throw Error('No District Commissioner (deputy-commissioner) account found. Nothing changed.');
  return { users: out, changed };
}
