// Staff notices through the shared notification outbox (pre-GCP batch 10). One helper for modules whose notices are derived by a sweep from the
// state of their records rather than written inside the change's own transaction (fund variance alerts live in the fund store, so their notices
// cannot share a transaction with the alert; institutional notices follow the records of six capabilities).
//
// Rules:
//   - One notification per module, kind, tag, recipient and channel (unique dedupe key), so a sweep that runs twice, or two sweeps racing, create it
//     once. The tag names the state change (for example `<alert id>:escalate`), never a time of the sweep.
//   - Channels: the in-app inbox is always written (delivered at once); SMS is queued only when a delivery adapter is configured (development and
//     tests: the local SMS simulator, which maps a person to a synthetic unroutable number). Delivery, retries, backoff and receipts are those of the
//     shared adapter (src/rituals.ts deliver / receipt).
//   - Recipients are people of the temple who currently hold one of the named permissions (assignment current, not revoked, temple workspace), or,
//     for Ministry notices, holders of a Ministry permission whose scope covers the temple's state and district.
import { randomUUID } from 'node:crypto';
import type { Account } from './access.ts';
import type { HospitalityTx, RitualNotification } from './hospitality-store.ts';
import type { TempleRecord } from './registry.ts';
import { assignmentWorkspace, grantedPermissions, roleDecision } from './roles.ts';
import type { Assignment } from './roles.ts';

export type Workforce = (institution: string) => Promise<Pick<Account, 'personId' | 'enabled' | 'assignments'>[]>;
export type NoticeModule = NonNullable<RitualNotification['module']>;
export type NoticeChannel = 'in-app' | 'sms';

const dateOf = (v: unknown) => { const d = v instanceof Date ? v : typeof v === 'string' ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d : null; };
export const currentAssignment = (a: Assignment, now: Date) => !a.revoked && (dateOf(a.validFrom) ?? now) <= now && (!a.validUntil || dateOf(a.validUntil)! > now);

// People of the temple who hold one of `permissions` today (temple workspace only; the role decision must allow it on this temple).
export async function templeHolders(workforce: Workforce | undefined, temple: Pick<TempleRecord, 'id' | 'jurisdiction'>, at: Date, permissions: readonly string[]) {
  const staff = workforce ? await workforce(temple.id) : [];
  const resource = { institution: temple.id, jurisdiction: temple.jurisdiction };
  const out = new Set<string>();
  for (const account of staff) {
    if (!account.enabled) continue;
    for (const a of account.assignments) {
      if (a.institution !== temple.id || !currentAssignment(a, at) || assignmentWorkspace(a.role) !== 'temple') continue;
      if (permissions.some(p => grantedPermissions(a).includes(p) && !!roleDecision(a, p, { ...resource, initiatorPersonId: 'holder-lookup:other', amountMinor: 0 }, account.personId, at))) out.add(account.personId);
    }
  }
  return [...out].sort();
}

// Ministry people whose assignment holds `permission` and whose scope (state, and district when set) covers the temple.
export async function ministryHolders(workforce: Workforce | undefined, temple: Pick<TempleRecord, 'stateScope' | 'jurisdiction'>, at: Date, permission: string) {
  const staff = workforce ? await workforce(temple.stateScope) : [];
  const out = new Set<string>();
  for (const account of staff) {
    if (!account.enabled) continue;
    for (const a of account.assignments) {
      if (a.institution !== temple.stateScope || !currentAssignment(a, at) || assignmentWorkspace(a.role) !== 'ministry') continue;
      if (a.jurisdiction && a.jurisdiction !== temple.jurisdiction) continue;
      if (grantedPermissions(a).includes(permission)) out.add(account.personId);
    }
  }
  return [...out].sort();
}

// Queues one notice per recipient and channel inside the caller's transaction. Returns how many were new (duplicates are ignored).
export async function queueStaffNotice(tx: HospitalityTx, n: { module: NoticeModule; kind: string; tag: string; institution: string; jurisdiction?: string; recipients: string[];
  channels: NoticeChannel[]; title: string; body: string; subject?: { id: string; number: string }; maxAttempts?: number; backoffSeconds?: number; synthetic?: boolean }) {
  const at = tx.now().toISOString();
  let created = 0;
  for (const recipient of [...new Set(n.recipients)]) for (const channel of [...new Set(n.channels)]) {
    const doc: RitualNotification = { id: randomUUID(), dedupeKey: [n.module, n.kind, n.tag, recipient, channel].join(':'), institution: n.institution, ...(n.jurisdiction ? { jurisdiction: n.jurisdiction } : {}),
      recipient, kind: n.kind, channel, module: n.module, ...(n.subject ? { subjectId: n.subject.id, subjectNumber: n.subject.number } : {}), title: n.title, body: n.body,
      status: channel === 'in-app' ? 'sent' : 'pending', attempts: channel === 'in-app' ? 1 : 0, nextAttemptAt: at, createdAt: at, maxAttempts: n.maxAttempts ?? 5, backoffSeconds: n.backoffSeconds ?? 60,
      ...(channel === 'in-app' ? { sentAt: at, providerRef: 'inbox' } : {}), ...(n.synthetic ? { synthetic: true } : {}) };
    if (await tx.insert('ritualNotifications', doc) === 'saved') created++;
  }
  return created;
}

// The delivery log view of a notification (no message body; the recipient is a person ID, or a masked number for a devotee SMS).
export const logRow = (n: RitualNotification) => ({ id: n.id, kind: n.kind, recipient: n.consentKey ? maskedRecipient(n.recipient) : n.recipient, channel: n.channel, status: n.status, attempts: n.attempts,
  subjectNumber: n.subjectNumber ?? null, createdAt: n.createdAt, sentAt: n.sentAt ?? null, lastError: n.lastError ?? null, receipt: n.receipt ?? null, permanentFailure: n.permanentFailure === true,
  providerRef: n.channel === 'sms' ? n.providerRef ?? null : null, devotee: !!n.consentKey });
const maskedRecipient = (r: string) => r.includes('•') ? r : r.slice(0, 2) + '••••••' + r.slice(-2);
