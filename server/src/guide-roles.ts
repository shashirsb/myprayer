import { guideActions, relatedActions } from './guide-actions.ts';
import { allRoles, assignmentWorkspace, roleTemplate, permissionConditions } from './roles.ts';

export type MenuRoles = Map<string, string[]>;
export function describeRoles(group: string, name: string, menus: MenuRoles, active: {role:string; permissions:string[]}) {
  if (!Object.hasOwn(guideActions, name)) return null;
  const moduleRoles = menus.get(group);
  if (!moduleRoles) return null;
  const roles = allRoles();
  const steps = [...guideActions[name], ...(relatedActions[name] ?? [])].map(({ label, kind, anyOf }) => {
    if (name === 'Printed slip' && kind === 'Review') anyOf = group === 'accommodation' ? ['room.block.approve'] : ['ticket.reprint.approve'];
    // Some journeys cross module and workspace boundaries. Do not limit the
    // responsible roles to the menu from which the guide was opened.
    const eligible = roles.filter(role => {
      if (name === 'Review and follow up') return moduleRoles.includes(role) && assignmentWorkspace(role) === 'ministry';
      if (name === 'Find a user or role') return moduleRoles.includes(role);
      if (name === 'Decision' && assignmentWorkspace(role) !== 'temple') return false;
      if (kind !== 'Review' && ['Printed slip','Test payment'].includes(name) && !moduleRoles.includes(role)) return false;
      return anyOf.some(permission => permission === '*' || roleTemplate(role).includes(permission));
    });
    const conditions = [...new Set(anyOf.flatMap(permissionConditions))];
    if (name === 'Festival changes') conditions.push('Module supervisors can only edit contacts. The festival record stays');
    if (name === 'Temporary access') conditions.push(kind === 'Create'
      ? 'Only delegate permissions you hold. Delegated access cannot be passed on'
      : 'The original delegator can also revoke their grant');
    if (name === 'Notifications' && kind === 'View') conditions.push('Only notices sent to you');
    return { label, kind, roles: eligible, conditions, allRoles: anyOf.includes('*'),
      current: eligible.includes(active.role) && (name === 'Review and follow up' ||
        anyOf.some(p => p === '*' || active.permissions.includes(p))) };
  });
  return { moduleRoles, steps, current: active.role, ministry: roles.filter(r => assignmentWorkspace(r) === 'ministry') };
}

// Use the same workflow order as the illustrated guide. This is role guidance,
// never an authorization check or a statement that a record is pending.
export function reviewStages(group: string, workflows: string[], menus: MenuRoles, active: {role:string; permissions:string[]}) {
  return workflows.flatMap(workflow => {
    const guide = describeRoles(group, workflow, menus, active);
    const actions = [...(guideActions[workflow] ?? []), ...(relatedActions[workflow] ?? [])];
    return guide?.steps.flatMap((step,index) => step.kind === 'Review'
      ? [{ workflow, index, label:step.label, roles:step.roles, permissions:actions[index].anyOf }] : []) ?? [];
  });
}
