// Evidence for the trusted roster import (provision-staff.ts): one event per assignment granted, written once even if the import is re-run.
import { policyVersion } from './roles.ts';
import type { Assignment } from './roles.ts';
import type { EvidenceLog } from './evidence.ts';

export async function recordRosterImport(evidence: EvidenceLog, row: { personId: string; assignments: Assignment[] }, operator: string, at: Date) {
  let written = 0;
  for (const a of row.assignments) {
    const correlation = 'import:' + row.personId + ':' + a.id;
    if (evidence.has && await evidence.has('roster_import', correlation)) continue;
    await evidence.append({
      actor: operator, actorType: 'service', action: 'roster_import', outcome: 'allowed', role: a.role, assignmentId: a.id, institution: a.institution, jurisdiction: a.jurisdiction,
      station: a.station, correlation, policyVersion, at,
      detail: { event: 'roster_import', subject: row.personId, validFrom: a.validFrom.toISOString(), ...(a.validUntil ? { validUntil: a.validUntil.toISOString() } : {}), grantedPermissions: [...a.permissions] },
    });
    written++;
  }
  return { written };
}
