import { drawer, escapeHtml } from './drawer.ts';
import { createHash } from 'node:crypto';
import { hashEvent, verifyChain } from './evidence.ts';
import type { EvidenceEvent, EvidenceLog } from './evidence.ts';
import type { makeAccess } from './access.ts';

// Lifecycle actions an auditor may expect. `implemented: false` is reported as a gap, never hidden.
export const lifecycleCoverage = [
  { action: 'first_factor', implemented: true, note: 'password and demo OTP outcomes are evidenced' },
  { action: 'photo', implemented: true, note: 'liveness and match outcome only; no biometric material' },
  { action: 'session', implemented: true, note: 'session creation with assignment snapshot when automatic' },
  { action: 'assignment', implemented: true, note: 'explicit role selection with scope, validity window and granted permissions' },
  { action: 'authorize:*', implemented: true, note: 'allowed and denied authorization with the assignment in force' },
  { action: 'logout', implemented: true, note: 'explicit logout' },
  { action: 'audit.read / audit.export', implemented: true, note: 'reads and exports of this evidence are evidenced' },
  { action: 'roster import (assignment grant)', implemented: true, note: 'roster_import per assignment, written once; the CLI import is not exercised against a real MongoDB' },
  { action: 'assignment revocation / expiry event', implemented: true, note: 'assignment_revoked on revocation; assignment_expired written once per ended assignment by a periodic sweep; use of a closed assignment is denied with the reason' },
  { action: 'session idle expiry', implemented: true, note: 'session_idle_expired once per session; applies only when an operator configures MYPRAYER_IDLE_SECONDS (unset = no idle limit). The proposed 900 seconds is not applied' },
  { action: 'roster workflow (propose, confirm, approve, reject, reroute, withdraw)', implemented: true, note: 'vendor sponsor or clerk, temple sponsor and grant approver are separate people; an unresolvable approval stays pending, grants nothing, and is owned by a fallback exception owner (an engineering default, not an approved rule)' },
  { action: 'delegation grant / revoke', implemented: true, note: 'acting assignments are evidenced; no maximum duration is applied unless configured (proposed 90 days is not applied)' },
  { action: 'session end (handover, transfer, offboarding)', implemented: true, note: 'sessions_ended with reason and subject' },
  { action: 'offboarding approval chain / delegation approval', implemented: false, note: 'the blueprint defines no approval step; revocation and delegation are single-step engineering defaults awaiting governance approval' },
] as const;

type Actor = { personId: string };
export function reconstruct(events: EvidenceEvent[], personId: string) {
  const mine = events.filter(e => e.actor === personId);
  const detail = (e: EvidenceEvent) => e.detail ?? {};
  return {
    personId,
    signIn: mine.filter(e => e.action === 'first_factor' || e.action === 'photo' || e.action === 'session')
      .map(e => ({ seq: e.seq, at: e.at, step: e.action, outcome: e.outcome, reason: e.reason ?? null })),
    roleSelections: mine.filter(e => e.action === 'assignment').map(e => ({ seq: e.seq, at: e.at, outcome: e.outcome, reason: e.reason ?? null,
      assignmentId: e.assignmentId ?? null, role: e.role ?? null, institution: e.institution ?? null, jurisdiction: e.jurisdiction ?? null,
      validFrom: detail(e).validFrom ?? null, validUntil: detail(e).validUntil ?? null, grantedPermissions: detail(e).grantedPermissions ?? [] })),
    denials: mine.filter(e => e.outcome === 'denied' && e.action.startsWith('authorize:')).map(e => ({ seq: e.seq, at: e.at, action: e.action,
      reason: e.reason ?? null, role: e.role ?? null, assignmentId: e.assignmentId ?? null, requested: detail(e).requestedInstitution ?? null })),
    delegationChanges: [] as never[],
    notImplemented: lifecycleCoverage.filter(item => !item.implemented),
  };
}
// Who held which authority at a point in time, from the assignment snapshot of the latest selection or session before it.
export function authorityAt(events: EvidenceEvent[], personId: string, at: Date) {
  const last = events.filter(e => e.actor === personId && (e.action === 'assignment' || e.action === 'session') && e.outcome === 'allowed' && e.assignmentId && new Date(e.at) <= at).at(-1);
  if (!last) return null;
  return { evidenceSeq: last.seq, assignmentId: last.assignmentId, role: last.role ?? null, institution: last.institution ?? null, jurisdiction: last.jurisdiction ?? null,
    validFrom: last.detail?.validFrom ?? null, validUntil: last.detail?.validUntil ?? null, grantedPermissions: last.detail?.grantedPermissions ?? [] };
}

type Scope = { role: string; institution: string; jurisdiction?: string };
// Working assumption (pending departmental review): unscoped platform events (sign-in) are visible only to the statewide auditor.
export function inScope(event: EvidenceEvent, scope: Scope) {
  if (!event.institution) return scope.role === 'ministry-auditor';
  return event.institution === scope.institution && (!scope.jurisdiction || !event.jurisdiction || event.jurisdiction === scope.jurisdiction);
}

type Access = ReturnType<typeof makeAccess>;
export async function auditRead(access: Access, evidence: EvidenceLog, session: string, kind: 'audit.read' | 'audit.export') {
  const { active } = await access.profile(session);
  if (!active) throw Object.assign(new Error('assignment_required'), { status: 403 });
  const { actor, assignment } = await access.authorize(session, kind, { institution: active.institution, jurisdiction: active.jurisdiction, caseId: active.caseId });
  const all = await evidence.all();
  const visible = all.filter(event => inScope(event, assignment));
  const chain = verifyChain(all);
  // Auditing the auditors: the read itself becomes evidence (and fails closed if it cannot be written).
  await evidence.append({ actor, action: kind, outcome: 'allowed', role: assignment.role, assignmentId: assignment.id, institution: assignment.institution,
    jurisdiction: assignment.jurisdiction, record: 'evidence-chain', policyVersion: 'audit-access-v1', at: new Date(),
    detail: { returned: visible.length, chainOk: chain.ok, filterHash: createHash('sha256').update(JSON.stringify({ i: assignment.institution, j: assignment.jurisdiction ?? '' })).digest('hex').slice(0, 16) } });
  return { active, visible, chain, headHash: all.at(-1)?.hash ?? null, totalInChain: all.length };
}
// Policy values and routes the blueprints do not settle. State vocabulary:
//   unset                        - no value configured; the behaviour is off or unbounded as stated, nothing is granted by default
//   configured-not-approved      - an operator set a value; it is in force but no governance body has approved it
//   engineering-default          - built-in behaviour chosen by engineering; in force, awaiting governance approval
//   awaiting-governance-decision - not built, or built only as the pending/no-grant fallback, until a decision exists
export type EffectivePolicy = { idleSeconds?: number; maxDelegationDays?: number; exceptionOwnerPermission: string };
export function policyDecisions(effective: EffectivePolicy) {
  const configured = (value: number | undefined, unit: string) => value === undefined ? { state: 'unset' as const, configuredValue: null } : { state: 'configured-not-approved' as const, configuredValue: value + ' ' + unit };
  return [
    { id: 'idle-timeout', reference: 'roles blueprint s.5 item 3 (silent)', ...configured(effective.idleSeconds, 'seconds'), proposedValue: '900 seconds', proposedApplied: false, effect: 'unset: sessions end only at their 4-hour lifetime' },
    { id: 'max-delegation-days', reference: 's.1 Administrator, s.4 Authority, s.6 (silent)', ...configured(effective.maxDelegationDays, 'days'), proposedValue: '90 days', proposedApplied: false, effect: 'unset: bounded only by the delegator\'s own end date and the instrument validity' },
    { id: 'exception-owner', reference: 's.3 "exception owner" (no owner rule given)', state: 'engineering-default' as const, configuredValue: 'holder of ' + effective.exceptionOwnerPermission + ', else the department authority register', proposedValue: null, proposedApplied: false, effect: 'fallback only: the request stays pending and nothing is granted' },
    { id: 'session-end and offboarding permissions', reference: 's.2 admin row, s.3 (no approval step defined)', state: 'engineering-default' as const, configuredValue: 'single step by staff.session.end / staff.offboard', proposedValue: null, proposedApplied: false, effect: 'in force; an approval chain, if governance defines one, is not built' },
    { id: 'offboarding approval chain / delegation approval', reference: 's.2, s.3 (not defined)', state: 'awaiting-governance-decision' as const, configuredValue: null, proposedValue: null, proposedApplied: false, effect: 'not built' },
  ];
}
export function auditPack(read: Awaited<ReturnType<typeof auditRead>>, generatedAt = new Date(), policy?: EffectivePolicy) {
  const contentIntact = read.visible.every(event => { const { hash, ...rest } = event; return hashEvent(rest) === hash; });
  return {
    manifest: { generatedAt: generatedAt.toISOString(), scope: { institution: read.active!.institution, jurisdiction: read.active!.jurisdiction ?? null, role: read.active!.role },
      events: read.visible.length, fullChainVerified: read.chain.ok, scopedContentIntact: contentIntact, chainHeadAtExport: read.headHash,
      note: 'Scoped packs omit out-of-scope events. Chain continuity is verified over the whole chain by the custodian; each included event is individually verifiable.' },
    lifecycleGaps: lifecycleCoverage.filter(item => !item.implemented),
    ...(policy ? { policyDecisions: policyDecisions(policy) } : {}),
    events: read.visible,
  };
}

export function auditPage(read: Awaited<ReturnType<typeof auditRead>>, selected: number | null) {
  const rows = [...read.visible].reverse().slice(0, 200);
  const event = selected === null ? null : read.visible.find(item => item.seq === selected);
  if (selected !== null && !event) return null;
  const index = event ? read.visible.indexOf(event) : -1;
  const link = (e: EvidenceEvent | undefined, label: string) => e ? `<li><a data-drawer-link href="/audit?event=${e.seq}">${label}: #${e.seq} ${escapeHtml(e.action)} ›</a></li>` : `<li class="note">${label}: none in your scope</li>`;
  const field = (name: string, value: unknown) => value === undefined || value === null || value === '' ? '' : `<dt>${name}</dt><dd>${escapeHtml(Array.isArray(value) ? value.join(', ') : String(value))}</dd>`;
  const body = event ? `<dl>${field('Actor', event.actor)}${field('Time', event.at)}${field('Outcome', event.outcome)}${field('Reason', event.reason)}${field('Role', event.role)}${field('Assignment', event.assignmentId)}${field('Institution', event.institution)}${field('Jurisdiction', event.jurisdiction)}${field('Station', event.station)}${field('Record', event.record)}${field('Policy', event.policyVersion)}${field('Corrects', event.corrects)}${field('Hash', event.hash)}${field('Previous hash', event.prevHash)}${Object.entries(event.detail ?? {}).map(([k, v]) => field(k, v)).join('')}</dl><h3>Lineage</h3><ul class="links">${link(read.visible[index - 1], 'Previous')}${link(read.visible[index + 1], 'Next')}</ul>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Audit evidence · MyPrayer</title><link rel="stylesheet" href="/staff/temple.css"><link rel="stylesheet" href="/staff/drawer.css"><script type="module" src="/staff/drawer.js"></script></head><body>
  <header${event ? ' inert' : ''}><a class="brand" href="/audit">pray<span></span></a><nav><a href="/audit">Audit evidence</a><a href="/staff/sign-in?manage">My assignment</a></nav></header>
  <main${event ? ' inert' : ''}><p class="institution">${escapeHtml(read.active!.institution)}</p><h1>Audit evidence</h1>
  <p>Chain ${read.chain.ok ? 'verified' : 'FAILED verification'} · ${read.visible.length} events in your scope · <a href="/v1/audit/pack">Export audit pack</a></p>
  <section class="areas">${rows.map(e => `<a data-opens-drawer href="/audit?event=${e.seq}"><strong>#${e.seq} ${escapeHtml(e.action)}</strong><small>${escapeHtml(e.outcome)} · ${escapeHtml(e.actor)}</small></a>`).join('')}</section></main>
  ${event ? drawer({ id: 'event-title', title: '#' + event.seq + ' ' + event.action, subtitle: event.at, close: '/audit', body }) : ''}</body></html>`;
}
export type { Actor };
