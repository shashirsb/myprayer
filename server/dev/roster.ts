// Synthetic test roster (isolated development only; excluded from the production image via .dockerignore and the Dockerfile).
// Pure data: no credentials live here. Passwords are generated at seed time and written to a gitignored local file.
import { moduleAdministrators } from '../src/module-administrators.ts';
import { allRoles, isAuthorityPermission, isMinistryRole, needsCase, needsStation, needsWorkOrder, roleTemplate } from '../src/roles.ts';
import type { Account, Assignment } from '../src/access.ts';
import type { TempleSummary } from '../src/oversight.ts';

export const fixtureId = 'myprayer-synthetic-v1';
export const superAccountId = 'development-tester';
export const state = 'syn-state';
// What one decision may be worth under a synthetic authority instrument. 2026-12-20: the EO of an EO-final temple is the last approver, with nobody
// above to take what is over the limit; at ₹50,000 the laptop EO could not even see a ₹1,00,000 monthly rent, a ₹90,000 purchase or a ₹60,000 refund.
// Every other synthetic seat keeps ₹50,000 so the "above your limit" refusals stay testable.
export const synthetic = { decisionLimitMinor: 5_000_000, eoFinalDecisionLimitMinor: 1_000_000_000 };
export const districts = ['syn-dist-1', 'syn-dist-2'] as const;
export const temples = [
  { institution: 'syn-temple-a', jurisdiction: 'syn-dist-1', name: 'Synthetic Temple A' },
  { institution: 'syn-temple-b', jurisdiction: 'syn-dist-1', name: 'Synthetic Temple B' },
  { institution: 'syn-temple-c', jurisdiction: 'syn-dist-2', name: 'Synthetic Temple C' },
] as const;

// Roles that start the action another role approves; used to give each approver a distinct requester persona.
const requesterRole: Record<string, string> = {
  'finance-approver': 'accountant', 'executive-officer': 'accountant', 'ticketing-supervisor': 'print-operator', 'grant-approver': 'access-administrator',
  'registry-approver': 'registry-operator', 'catalogue-reviewer': 'executive-officer', 'accommodation-supervisor': 'accommodation-worker', 'works-certifier': 'works-contractor',
  'procurement-sanctioner': 'procurement-officer', 'auditor': 'auditor', 'ministry-auditor': 'ministry-auditor',
  'hrice-commissioner': 'department-secretariat', 'deputy-commissioner': 'jurisdiction-reviewer', 'assistant-commissioner': 'jurisdiction-reviewer',
  'sanctioner': 'jurisdiction-reviewer', 'committee-chair': 'executive-officer', 'trustee': 'executive-officer', 'appointed-administrator': 'executive-officer',
};
// MA-1: a module administrator's requester is the one of the role it replaces (the accountant where none is named).
for (const [role, a] of Object.entries(moduleAdministrators)) requesterRole[role] = a.from.map(f => requesterRole[f]).find(Boolean) ?? 'accountant';

type Place = { institution: string; jurisdiction?: string };
// Every tenant in which a role can be exercised: ministry roles at state (and per district for jurisdictional ones), temple roles at each temple.
export function placesFor(role: string): Place[] {
  const permissions = roleTemplate(role);
  if (isMinistryRole(role)) {
    const jurisdictional = permissions.includes('oversight.jurisdiction.read') || ['sanctioner', 'inspector', 'jurisdiction-reviewer', 'district-parishat-member', 'catalogue-reviewer'].includes(role);
    return jurisdictional ? districts.map(jurisdiction => ({ institution: state, jurisdiction })) : [{ institution: state }];
  }
  return temples.map(({ institution, jurisdiction }) => ({ institution, jurisdiction }));
}

export function assignmentFor(role: string, place: Place, now = Date.now(), eoFinal = false, singleLine = false): Assignment {
  const permissions = [...roleTemplate(role,eoFinal,eoFinal && singleLine)];
  const suffix = place.institution.replace('syn-', '') + (place.jurisdiction && place.institution === state ? '@' + place.jurisdiction.replace('syn-', '') : '');
  return {
    id: role + '@' + suffix, role, ...place, ...(eoFinal ? {eoFinal} : {}), ...(eoFinal && singleLine ? { singleLine: true } : {}), permissions, validFrom: new Date(now - 86_400_000),
    ...(permissions.some(needsStation) ? { station: 'syn-counter-01' } : {}),
    ...(needsWorkOrder(role) ? { workOrderId: 'syn-wo-1' } : {}),
    // AL-1: at a one-line temple the EO's case work (tender award, audit finding closure) is not bound to one case at hiring; a bound seat saw no award button on any tender.
    ...(permissions.some(needsCase) && !(eoFinal && singleLine) ? { caseId: 'syn-case-1' } : {}),
    // Synthetic authority instruments for approval permissions (fictitious references, bounded amounts).
    ...(permissions.some(isAuthorityPermission) ? { authority: permissions.filter(isAuthorityPermission).map(permission => ({
      reference: 'SYN-AUTH-' + role + '-' + permission, permission, validFrom: new Date(now - 86_400_000), validUntil: new Date(now + 5 * 365 * 86_400_000),
      maximumAmountMinor: role === 'executive-officer' && eoFinal ? synthetic.eoFinalDecisionLimitMinor : synthetic.decisionLimitMinor,
      // Rule SA-1 (proposed, awaiting the department): a district officer's synthetic instrument for first hires covers its own district.
      ...(permission === 'staff.assignment.approve' && isMinistryRole(role) && place.jurisdiction ? { jurisdictions: [place.jurisdiction] } : {}),
    })) } : {}),
  };
}

export type Persona = { account: Account & { synthetic: true; fixtureId: string }; login: string; kind: 'role' | 'requester'; role: string; forRole?: string };
const account = (id: string, assignments: Assignment[]): Persona['account'] => ({
  id, personId: id, enabled: true, enrollment: null, synthetic: true, fixtureId, assignments,
});

export function buildRoster(now = Date.now()): { personas: Persona[]; superUser: Account & { synthetic: true; developmentTester: true; fixtureId: string }; temples: (TempleSummary & { synthetic: true; fixtureId: string })[] } {
  const personas: Persona[] = [];
  for (const role of allRoles()) {
    const place = placesFor(role)[0];
    const id = 'syn-' + role;
    personas.push({ account: account(id, [assignmentFor(role, place, now)]), login: id, kind: 'role', role });
    if (role in requesterRole && roleTemplate(role).some(isAuthorityPermission)) {
      // Distinct person who starts the action the approver decides; holds the initiating role at the same place.
      const rid = 'syn-' + role + '-requester';
      personas.push({ account: account(rid, [assignmentFor(requesterRole[role], place, now)]), login: rid, kind: 'requester', role: requesterRole[role], forRole: role });
    }
  }
  const superUser = {
    id: superAccountId, personId: superAccountId, enabled: true, enrollment: null, developmentTester: true as const, synthetic: true as const, fixtureId,
    assignments: allRoles().flatMap(role => placesFor(role).map(place => assignmentFor(role, place, now))),
  };
  return {
    personas, superUser,
    temples: temples.map((t, i) => ({
      id: 'syn-t' + (i + 1), name: t.name, institution: t.institution, jurisdiction: t.jurisdiction, stateScope: state,
      inspection: i === 0 ? 'Due' as const : 'Current' as const, exceptions: i, synthetic: true as const, fixtureId,
    })),
  };
}
