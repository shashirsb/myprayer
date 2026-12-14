import { verificationFor } from './verification-rules.ts';
import { isAuthorityPermission } from './roles.ts';
import { guideActions, relatedActions } from './guide-actions.ts';
import { allRoles, assignmentWorkspace, roleTemplate, permissionConditions } from './roles.ts';

function responsibility(workflow:string, label:string, kind:string, permissions:string[]) {
  if (workflow === 'Cash handover' && ['Count','Receive','Close shift'].includes(label)) return 'Reconciler';
  if (workflow === 'Staff access' && label === 'Confirm') return 'Verifier';
  if (workflow === 'Bank settlement' || /reconcil|settlement|balance|close shift|clear entry/i.test(label)) return 'Reconciler';
  if (kind === 'Review' && permissions.some(isAuthorityPermission) &&
      !/^(Verify|Inspect|Vote|Witness|Sign off|Review scan)$/.test(label)) return 'Approver';
  if (kind === 'Review' || /^(Inspect|Confirm|Count|Witness|Value|Vote|Verify.*|Verification|Sign off)$/.test(label)) return 'Verifier';
  if (kind === 'Create' || /^(Prepare|Draft|Proposal|Propose|Request|Apply)$/.test(label)) return 'Maker';
  return 'Executor';
}

export type MenuRoles = Map<string, string[]>;
export function describeRoles(group: string, name: string, menus: MenuRoles, active: {eoFinal?:boolean; role:string; permissions:string[]}) {
  if (!Object.hasOwn(guideActions, name)) return null;
  const moduleRoles = menus.get(group);
  if (!moduleRoles) return null;
  const roles = active.eoFinal || name==='Workflow verification' ? [...allRoles(),'workflow-verifier'] : allRoles();
  const steps = [...guideActions[name], ...(relatedActions[name] ?? [])].map(({ label, kind, anyOf }) => {
    if (name==='Workflow verification' && kind==='View') anyOf=['policy.approve',...roleTemplate('workflow-verifier',true)];
    if (name==='Workflow verification' && label==='Check details') anyOf=[...roleTemplate('workflow-verifier',true)];
    if (active.eoFinal && name === 'Rate' && kind === 'Create') anyOf = ['hospitality.rate.propose'];
    if (active.eoFinal && ['Offering','Ticket slot'].includes(name)) anyOf = anyOf.map(p=>p==='slot.configure'?'ticket.slot.configure':p);
    if (name === 'Printed slip' && kind === 'Review') anyOf = group === 'accommodation' ? ['room.block.approve'] : ['ticket.reprint.approve'];
    // Some journeys cross module and workspace boundaries. Do not limit the
    // responsible roles to the menu from which the guide was opened.
    const eligible = roles.filter(role => {
      if (name === 'Staff access') {
        if (label === 'EO approval') return role === 'executive-officer';
        if (label === 'Ministry if required') return role === 'deputy-commissioner';
        if (label === 'Add the person') return role === 'access-administrator';
        if (label === 'Propose') return role === 'access-administrator' || role === 'vendor-roster-sponsor';
      }
      if (name==='Workflow verification' && kind==='View') return moduleRoles.includes(role);
      if (name === 'Review and follow up') return moduleRoles.includes(role) && assignmentWorkspace(role) === 'ministry';
      if (name === 'Find a user or role') return moduleRoles.includes(role);
      if (name === 'Decision' && assignmentWorkspace(role) !== 'temple') return false;
      if (kind !== 'Review' && ['Printed slip','Test payment'].includes(name) && !moduleRoles.includes(role)) return false;
      return anyOf.some(permission => permission === '*' || roleTemplate(role,active.eoFinal).includes(permission));
    });
    const conditions = [...new Set(anyOf.flatMap(permissionConditions))];
    if (name === 'Festival changes') conditions.push('Module supervisors can only edit contacts. The festival record stays');
    if (name === 'Temporary access') conditions.push(kind === 'Create'
      ? 'Only delegate permissions you hold. Delegated access cannot be passed on'
      : 'The original delegator can also revoke their grant');
    if (name === 'Notifications' && kind === 'View') conditions.push('Only notices sent to you');
    if (name === 'Scholarship' && label === 'Verify') conditions.push('A separate person checks the documents when policy requires it. Otherwise a maker with verifier duties sends the application straight to the approver');
    if (name === 'Staff access' && label === 'Ministry if required') conditions.push('Only after EO approval, for requests marked for Ministry review in your district');
    if (name === 'Staff access' && label === 'Confirm') conditions.push('When the internal maker also holds this verifier assignment, the request goes straight to an independent approver. Vendor requests still need confirmation');
    const check=active.eoFinal && kind==='Review' ? verificationFor(name,label) : undefined;
    return { label, kind, ...(check?{verifierPermission:check.permission}:{}), permissions:anyOf, responsibility:responsibility(name,label,kind,anyOf), roles: eligible, conditions, allRoles: anyOf.includes('*'),
      current: eligible.includes(active.role) && (name === 'Review and follow up' ||
        anyOf.some(p => p === '*' || active.permissions.includes(p))) };
  });
  return { moduleRoles, steps, current: active.role, ministry: roles.filter(r => assignmentWorkspace(r) === 'ministry') };
}

// Use the same workflow order as the illustrated guide. This is role guidance,
// never an authorization check or a statement that a record is pending.
export function reviewStages(group: string, workflows: string[], menus: MenuRoles, active: {eoFinal?:boolean; role:string; permissions:string[]}) {
  return workflows.flatMap(workflow => {
    const guide = describeRoles(group, workflow, menus, active);

    return guide?.steps.flatMap((step,index) => step.kind === 'Review'
      ? [{ workflow, index, label:step.label, roles:step.roles, permissions:step.permissions }] : []) ?? [];
  });
}
