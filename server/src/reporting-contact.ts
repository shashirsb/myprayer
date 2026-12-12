import type { StaffOrg, StaffWorker } from './hospitality-store.ts';
import type { Assignment } from './roles.ts';
import { assignmentWorkspace } from './roles.ts';
import { current } from './governance.ts';

type Position = Pick<StaffOrg, 'institution' | 'id' | 'kind' | 'status' | 'holder' | 'reportsTo' | 'name'>;
type Worker = Pick<StaffWorker, 'institution' | 'personId' | 'status' | 'name' | 'positionId'>;
type Person = { personId: string; enabled: boolean; assignments: Assignment[] };

// Return only the viewer's nearest verified reporting contact. A supervisor can help
// escalate a blocker without holding the authority to approve it.
export function reportingContact(viewer: string, active: Assignment, at: Date, org: Position[], workers: Worker[], staff: Person[]) {
  const temple = active.institution;
  const valid = (a: Assignment) => a.institution === temple && assignmentWorkspace(a.role) === 'temple' && current(a, at)
    && (!a.contract || (a.contract.rosterActive && a.contract.endsOn > at && a.contract.sponsorInstitution === temple));
  if (!valid(active)) return;
  const positions = org.filter(o => o.institution === temple && o.kind === 'position' && o.status === 'active');
  const roster = workers.filter(w => w.institution === temple && w.status === 'active');
  const own = positions.filter(p => p.holder?.personId === viewer && p.holder.assignmentId === active.id);
  // Worker records without an assignment link are unambiguous only for a single assignment.
  if (!own.length && staff.filter(a => a.enabled && a.personId === viewer).flatMap(a => a.assignments.filter(valid)).length === 1) {
    const ids = roster.filter(w => w.personId === viewer).map(w => w.positionId);
    own.push(...positions.filter(p => !p.holder && ids.includes(p.id)));
  }
  if (own.length !== 1) return;
  const seen = new Set([own[0].id]);
  let id = own[0].reportsTo;
  while (id && !seen.has(id)) {
    seen.add(id);
    const boss = positions.find(p => p.id === id);
    if (!boss) return;
    const h = boss.holder;
    if (h && h.personId !== viewer && staff.some(a => a.enabled && a.personId === h.personId &&
      a.assignments.some(x => x.id === h.assignmentId && valid(x)))) {
      const names = roster.filter(w => w.personId === h.personId && (!w.positionId || w.positionId === boss.id));
      return names.length === 1 ? names[0].name + ' (' + boss.name + ')' : boss.name;
    }
    id = boss.reportsTo;
  }
}
