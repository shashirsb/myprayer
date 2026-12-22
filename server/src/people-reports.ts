// People reports (Red Team Phase 2, IA-G9): who works at the temple, what each person may do, what is waiting, whose authority is ending, who is
// covering, what changed and who could not sign in. Read only; built from the staff records and the evidence log of one temple. Provisional
// wording and columns: the department confirms the register formats (red-team/DEPARTMENTAL-DECISIONS.md PR-1).
import { roleLabel } from './module-milestones.ts';
import { moduleAdministrators } from './module-administrators.ts';
import type { Account } from './access.ts';
import type { EvidenceEvent } from './evidence.ts';
import { grantedPermissions } from './roles.ts';

export type Report = { id: string; title: string; about: string; columns: string[]; rows: string[][]; note?: string };
export const reportKinds = [
  ['staff-register', 'Staff register', 'Everyone listed at the temple, with whether they can sign in.'],
  ['role-assignments', 'Role assignments', 'Who holds which responsibility, from when to when.'],
  ['approvals', 'Approvals', 'Access requests waiting, approved or refused.'],
  ['authority-expiry', 'Authority expiry', 'Decision powers that end within 90 days or have ended.'],
  ['delegations', 'Delegations', 'Who is covering for whom, why, and until when.'],
  ['access-review', 'Access review', 'Each person with their active, suspended and ended roles.'],
  ['lifecycle-history', 'Joining, changes and leaving', 'Every person added, role given or removed, suspension and reset, newest first.'],
  ['unassigned', 'Unassigned responsibilities', 'Module administrator roles that nobody holds at this temple.'],
  ['security-activity', 'Sign-in and security activity', 'Failed sign-ins, lockouts, password changes and resets, recoveries and ended sessions.'],
] as const;
export type ReportKind = typeof reportKinds[number][0];

export type RosterRow = { subjectAccountId: string; subjectPersonId: string; role: string; state: string; proposedBy: string; approvedBy?: string; rejectedBy?: string; createdAt: Date; validUntil: Date; correction?: string };
export type PeopleData = { institution: string; templeName: string; now: Date; accounts: Account[]; requests: RosterRow[]; events: EvidenceEvent[]; modulesOpen?: string[] };

const day = (d?: Date | string) => d ? new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric' }) : '';
const stamp = (d?: Date | string) => d ? new Date(d).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
const name = (a: Account) => a.displayName ?? a.personId;
const here = (a: Account, institution: string) => a.assignments.filter(x => x.institution === institution);
const statusOf = (a: Account, x: Account['assignments'][number], now: Date) => !a.enabled ? 'Cannot sign in' : a.suspended ? 'Suspended' : x.revoked ? 'Ended' : x.validFrom > now ? 'Scheduled' : x.validUntil && x.validUntil <= now ? 'Expired' : 'Active';

export function buildReport(kind: ReportKind, d: PeopleData): Report {
  const meta = reportKinds.find(k => k[0] === kind)!;
  const base = { id: kind, title: meta[1], about: meta[2] };
  const people = d.accounts.filter(a => here(a, d.institution).length || a.homeInstitution === d.institution);
  const byPerson = new Map(people.map(a => [a.personId, a]));
  const who = (personId?: string) => personId ? (byPerson.get(personId) ? name(byPerson.get(personId)!) : personId) : '';
  switch (kind) {
    case 'staff-register': return { ...base, columns: ['Name', 'Sign-in name', 'Status', 'Roles now', 'Added by', 'Added on'],
      rows: people.map(a => { const open = here(a, d.institution).filter(x => statusOf(a, x, d.now) === 'Active');
        return [name(a), a.staffLogin ?? '', !a.enabled ? 'Cannot sign in' : a.suspended ? 'Suspended' : open.length ? 'Active' : here(a, d.institution).length ? 'No active role' : 'No role yet',
          [...new Set(open.map(x => roleLabel(x.role)))].join(', '), who(a.addedBy), day(a.addedAt)]; }).sort((x, y) => x[0].localeCompare(y[0])) };
    case 'role-assignments': return { ...base, columns: ['Person', 'Role', 'Station', 'From', 'Until', 'Status', 'Acting for'],
      rows: people.flatMap(a => here(a, d.institution).map(x => [name(a), roleLabel(x.role), x.station ?? '', day(x.validFrom), day(x.validUntil), statusOf(a, x, d.now), x.delegation ? who(x.delegation.fromPersonId) : '']))
        .sort((x, y) => x[0].localeCompare(y[0]) || x[1].localeCompare(y[1])) };
    case 'approvals': return { ...base, columns: ['Person', 'Role asked', 'Asked by', 'Asked on', 'State', 'Decided by', 'Note'],
      rows: d.requests.map(r => [who(r.subjectPersonId), roleLabel(r.role), who(r.proposedBy), day(r.createdAt),
        ({ proposed: 'Waiting', confirmed: 'Waiting for the EO', exception: 'Waiting', ministry: 'Waiting for the District Commissioner', returned: 'Sent back', approved: 'Approved', rejected: 'Refused' } as Record<string, string>)[r.state] ?? r.state,
        who(r.approvedBy ?? r.rejectedBy), r.correction ?? '']).sort((x, y) => y[3].localeCompare(x[3])) };
    case 'authority-expiry': { const soon = new Date(d.now.getTime() + 90 * 86400000);
      return { ...base, columns: ['Person', 'Role', 'Decision power', 'Order or letter', 'Ends', 'State'],
        rows: people.flatMap(a => here(a, d.institution).filter(x => !x.revoked).flatMap(x => (x.authority ?? []).filter(g => g.validUntil <= soon).map(g =>
          [name(a), roleLabel(x.role), g.permission, g.reference, day(g.validUntil), g.validUntil <= d.now ? 'Ended' : 'Ends soon']))).sort((x, y) => x[4].localeCompare(y[4])),
        note: 'Instruments ending within 90 days, and those already ended.' }; }
    case 'delegations': return { ...base, columns: ['Acting person', 'Acting for', 'Role', 'From', 'Until', 'Why', 'Order or letter', 'Status'],
      rows: people.flatMap(a => here(a, d.institution).filter(x => x.delegation).map(x => [name(a), who(x.delegation!.fromPersonId), roleLabel(x.role), day(x.validFrom), day(x.validUntil), x.delegation!.reason ?? '', x.delegation!.instrument, statusOf(a, x, d.now)])) };
    case 'access-review': return { ...base, columns: ['Person', 'Active roles', 'Suspended or ended roles', 'Powers that approve or handle cash', 'Last sign-in problem'],
      rows: people.map(a => { const mine = here(a, d.institution); const act = mine.filter(x => statusOf(a, x, d.now) === 'Active'); const other = mine.filter(x => statusOf(a, x, d.now) !== 'Active');
        const heavy = [...new Set(act.flatMap(x => grantedPermissions(x)).filter(p => /approve|decide|cash|offboard|account\.create|reconcile/.test(p)))];
        const last = d.events.filter(e => e.actor === a.personId && e.action === 'first_factor' && e.outcome === 'denied').at(-1);
        return [name(a), act.map(x => roleLabel(x.role)).join(', '), other.map(x => roleLabel(x.role) + ' (' + statusOf(a, x, d.now).toLowerCase() + ')').join(', '), heavy.length + ' powers', last ? stamp(last.at) : '']; }) };
    case 'lifecycle-history': { const wanted = new Set(['staff_account_added', 'assignment_granted', 'assignment_revoked', 'account_suspended', 'account_reinstated', 'password_reset', 'delegation_granted', 'delegation_revoked', 'officer_replaced', 'roster_approved', 'roster_proposed', 'photo_enrollment_recorded']);
      return { ...base, columns: ['When', 'What', 'Person', 'Done by', 'Why', 'Result'],
        rows: d.events.filter(e => wanted.has(e.action) || wanted.has(String(e.detail?.event ?? ''))).filter(e => byPerson.has(String(e.detail?.subject ?? '')) || byPerson.has(e.actor)).reverse()
          .map(e => [stamp(e.at), String(e.action).replace(/_/g, ' '), who(String(e.detail?.subject ?? '')), who(e.actor), e.reason ?? '', e.outcome]) }; }
    case 'unassigned': { const held = new Set(people.flatMap(a => here(a, d.institution).filter(x => statusOf(a, x, d.now) === 'Active').map(x => x.role)));
      return { ...base, columns: ['Module', 'Administrator role', 'Module open', 'Holder', 'What to do'], rows: Object.entries(moduleAdministrators).filter(([role]) => role !== 'staff-administrator').map(([role, m]) => {
        const holders = people.filter(a => here(a, d.institution).some(x => x.role === role && statusOf(a, x, d.now) === 'Active')).map(name);
        return [m.label.replace(/ administrator$/i, ''), roleLabel(role), d.modulesOpen ? (d.modulesOpen.includes(m.module) ? 'Open' : 'Closed') : 'Not known', holders.join(', ') || 'Nobody yet', 'Give this role to a person']; }).filter(r => r[3] === 'Nobody yet'),
        note: held.size ? 'Every line is a module whose administrator role nobody holds here. Open the person\'s page in Users & Roles and tick the role, or add a new person with it; the Executive Officer decides.' : 'Nobody holds any role yet.' }; }
    case 'security-activity': { const mine = new Set(people.map(a => a.personId));
      const wanted = new Set(['first_factor', 'session_idle_expired', 'password_changed', 'password_reset', 'password_recovery', 'sessions_ended', 'recovery_codes_issued', 'account_suspended', 'account_reinstated']);
      return { ...base, columns: ['When', 'What', 'Person', 'Outcome', 'Reason'],
        rows: d.events.filter(e => wanted.has(e.action) && (mine.has(e.actor) || mine.has(String(e.detail?.subject ?? '')))).reverse()
          .map(e => [stamp(e.at), String(e.action).replace(/_/g, ' '), who(String(e.detail?.subject ?? e.actor)), e.outcome, e.reason ?? '']),
        note: 'Sign-in attempts for names that are not on this temple\'s staff list are not shown here.' }; }
  }
}

const quote = (v: string) => /[",\n]/.test(v) ? '"' + v.replaceAll('"', '""') + '"' : v;
export const reportCsv = (r: Report) => '\uFEFF' + [[r.title], [], r.columns, ...r.rows].map(row => row.map(quote).join(',')).join('\r\n') + '\r\n';
