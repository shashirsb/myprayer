// Tamper-evident, append-only evidence log with an outbox for the shared analytics mart.
// Working assumption (pending departmental review): hash-chaining satisfies the "write-once, append-only, tamper-evident" control.
import { createHash, randomUUID } from 'node:crypto';

export const genesis = '0'.repeat(64);
export type Outcome = 'allowed' | 'denied' | 'pending' | 'failed';
export type Detail = Record<string, string | number | boolean | string[] | undefined>;
export type EvidenceInput = {
  actor: string; actorType?: 'person' | 'service' | 'anonymous';
  action: string; outcome: Outcome; reason?: string;
  role?: string; assignmentId?: string; institution?: string; jurisdiction?: string; station?: string;
  record?: string; recordVersion?: number; approvals?: string[]; corrects?: string; correlation?: string;
  policyVersion: string; at: Date; detail?: Detail;
};
export type EvidenceEvent = Omit<EvidenceInput, 'at'> & { at: string; id: string; seq: number; prevHash: string; hash: string };
export type MartRow = Record<string, string | number | null>;
export type OutboxItem = { eventId: string; seq: number; row: MartRow; status: 'pending' | 'sent'; attempts: number };
export interface EvidenceLog {
  append(input: EvidenceInput): Promise<EvidenceEvent>;
  all(): Promise<EvidenceEvent[]>;
  // True when an event with this action and correlation exists. Lets importers write each event once even when re-run.
  has?(action: string, correlation: string): Promise<boolean>;
}
// Outbox access for the forwarder. Durable implementations keep the outbox state in the same record as the event.
export interface OutboxSource {
  pending(limit: number): Promise<OutboxItem[]>;
  settle(eventIds: string[], sent: boolean): Promise<void>;
}
export interface MartSink { write(rows: MartRow[]): Promise<void> }

// Credentials, government-ID values and biometric material must never enter evidence.
// Keys are checked everywhere. Value patterns are checked only in free text (reason, detail) because structured identifiers
// (UUID correlation ids, receipt numbers) legitimately contain digit runs; those are format-checked instead.
const forbiddenKey = /pass(word)?|otp|secret|token|biometric|template|photo|frame|face|aadhaar|aadhar|passport|licen[cs]e|govid|national.?id|pan.?card|enrol|credential|hmac|cookie/i;
const forbiddenValue = [/\/9j\/[A-Za-z0-9+/]{20,}/, /(?<![\w-])\d{4}[ -]?\d{4}[ -]?\d{4}(?![\w-])/, /(?<![\w-])[A-Z]{5}[0-9]{4}[A-Z](?![\w-])/];
const identifier = /^[\w.:@/-]{1,128}$/;
const identifierFields = ['actor', 'action', 'role', 'assignmentId', 'institution', 'jurisdiction', 'station', 'record', 'corrects', 'correlation', 'policyVersion'] as const;
const hasSensitiveText = (text: string) => forbiddenValue.some(pattern => pattern.test(text));
// For request-derived text that must be recorded but may carry a lookalike value: redact instead of failing the request.
// Free text that staff write into a business record (a hold reason, a closure reason, a concession reference) keeps its letters, Kannada included; only text that looks like an identifier, a card or a phone number is hidden.
export const redactNote = (text: string, max = 250) => hasSensitiveText(text) ? '[redacted]' : text.slice(0, max);
export const redactText = (text: string, max = 120) => hasSensitiveText(text) || !/^[\w.:@/ ,-]*$/.test(text) ? '[redacted]' : text.slice(0, max);
export function assertSafe(input: EvidenceInput) {
  const scan = (value: unknown, path: string, free: boolean) => {
    if (typeof value === 'string') {
      if (free && hasSensitiveText(value)) throw new Error('Evidence rejected: sensitive value in ' + path);
    } else if (Array.isArray(value)) value.forEach((item, i) => scan(item, path + '[' + i + ']', free));
    else if (value && typeof value === 'object' && !(value instanceof Date)) {
      for (const [key, item] of Object.entries(value)) {
        if (forbiddenKey.test(key)) throw new Error('Evidence rejected: sensitive field ' + path + '.' + key);
        scan(item, path + '.' + key, free || key === 'detail' || key === 'reason');
      }
    }
  };
  scan({ ...input, at: undefined }, 'evidence', false);
  for (const field of identifierFields) {
    const value = input[field];
    if (value !== undefined && (typeof value !== 'string' || !identifier.test(value) || value.startsWith('/9j/'))) throw new Error('Evidence rejected: malformed identifier ' + field);
  }
  for (const approval of input.approvals ?? []) if (!identifier.test(approval)) throw new Error('Evidence rejected: malformed identifier approvals');
}
const canonical = (value: unknown): string => Array.isArray(value) ? '[' + value.map(canonical).join(',') + ']'
  : value && typeof value === 'object' ? '{' + Object.keys(value).sort().filter(k => { const v = (value as Record<string, unknown>)[k]; return v !== undefined && v !== null; })
    .map(k => JSON.stringify(k) + ':' + canonical((value as Record<string, unknown>)[k])).join(',') + '}' : JSON.stringify(value);
export const hashEvent = (event: Omit<EvidenceEvent, 'hash'>) => createHash('sha256').update(canonical(event)).digest('hex');

export function buildEvent(input: EvidenceInput, seq: number, prevHash: string): EvidenceEvent {
  assertSafe(input);
  const body = { ...input, at: input.at.toISOString(), id: randomUUID(), seq, prevHash };
  return { ...body, hash: hashEvent(body) };
}
export function verifyChain(events: EvidenceEvent[]): { ok: boolean; brokenAt?: number; reason?: string } {
  let prev = genesis;
  for (const [index, event] of events.entries()) {
    if (event.seq !== index + 1) return { ok: false, brokenAt: event.seq, reason: 'sequence_gap_or_reorder' };
    if (event.prevHash !== prev) return { ok: false, brokenAt: event.seq, reason: 'previous_hash_mismatch' };
    const { hash, ...rest } = event;
    if (hashEvent(rest) !== hash) return { ok: false, brokenAt: event.seq, reason: 'content_altered' };
    prev = hash;
  }
  return { ok: true };
}
export function toMartRow(event: EvidenceEvent): MartRow {
  return {
    event_id: event.id, seq: event.seq, occurred_at: event.at, actor: event.actor, actor_type: event.actorType ?? 'person',
    role: event.role ?? null, assignment_id: event.assignmentId ?? null, institution: event.institution ?? null,
    jurisdiction: event.jurisdiction ?? null, station: event.station ?? null, action: event.action, outcome: event.outcome,
    reason: event.reason ?? null, record: event.record ?? null, record_version: event.recordVersion ?? null,
    policy_version: event.policyVersion, prev_hash: event.prevHash, hash: event.hash, corrects: event.corrects ?? null,
    approvals: JSON.stringify(event.approvals ?? []), correlation_id: event.correlation ?? null,
  };
}

// In-memory log: the evidence append and its outbox entry happen together or not at all.
export function memoryEvidence(options: { failOutboxFor?: (input: EvidenceInput) => boolean } = {}) {
  const events: EvidenceEvent[] = [];
  const outbox: OutboxItem[] = [];
  const log: EvidenceLog & { events: EvidenceEvent[]; outbox: OutboxItem[] } = {
    events, outbox,
    async append(input) {
      if (options.failOutboxFor?.(input)) throw new Error('Outbox unavailable');
      const event = buildEvent(input, events.length + 1, events.at(-1)?.hash ?? genesis);
      events.push(event);
      outbox.push({ eventId: event.id, seq: event.seq, row: toMartRow(event), status: 'pending', attempts: 0 });
      return event;
    },
    async all() { return [...events]; },
    async has(action: string, correlation: string) { return events.some(e => e.action === action && e.correlation === correlation); },
  };
  return Object.assign(log, {
    async pending(limit: number) { return outbox.filter(i => i.status === 'pending').sort((a, b) => a.seq - b.seq).slice(0, limit); },
    async settle(ids: string[], sent: boolean) {
      for (const item of outbox) if (ids.includes(item.eventId)) { item.attempts++; if (sent) item.status = 'sent'; }
    },
    // Monitoring: how many rows wait for the mart and since when (the oldest pending event's time).
    async stats() {
      const pending = outbox.filter(i => i.status === 'pending');
      const oldest = pending.reduce<OutboxItem | undefined>((a, b) => !a || b.seq < a.seq ? b : a, undefined);
      const at = oldest ? events.find(e => e.id === oldest.eventId)?.at : undefined;
      return { pending: pending.length, ...(oldest ? { oldestPendingSeq: oldest.seq, oldestPendingAt: at } : {}) };
    },
  });
}
// Forward pending rows in sequence order. A failing sink leaves them pending for replay; the sink must be idempotent by event_id.
export async function forwardOutbox(source: OutboxSource | OutboxItem[], sink: MartSink, batch = 50) {
  const src: OutboxSource = Array.isArray(source) ? {
    async pending(limit) { return source.filter(i => i.status === 'pending').sort((a, b) => a.seq - b.seq).slice(0, limit); },
    async settle(ids, sent) { for (const item of source) if (ids.includes(item.eventId)) { item.attempts++; if (sent) item.status = 'sent'; } },
  } : source;
  const pending = await src.pending(batch);
  if (!pending.length) return { sent: 0, failed: 0 };
  const ids = pending.map(item => item.eventId);
  let error: string | undefined;
  try {
    await sink.write(pending.map(item => item.row));
  } catch (first) {
    error = first instanceof Error ? first.message.slice(0, 80) : 'unknown';
    // One bad row must not block the rest of the batch: retry row by row; failures stay pending (attempts counted) for the next pass.
    // Two consecutive failures mean the mart is down, so the rest of the batch is left pending without more requests.
    let sent = 0, streak = 0;
    for (const item of pending) {
      if (streak >= 2) { await src.settle([item.eventId], false); continue; }
      try { await sink.write([item.row]); await src.settle([item.eventId], true); sent++; streak = 0; }
      catch (each) { streak++; await src.settle([item.eventId], false); error = each instanceof Error ? each.message.slice(0, 80) : 'unknown'; }
    }
    return { sent, failed: pending.length - sent, error };
  }
  await src.settle(ids, true);
  return { sent: pending.length, failed: 0 };
}
// Compare the source chain with what the mart holds: missing, duplicate, out-of-order and altered rows.
export function reconcileMart(events: EvidenceEvent[], received: MartRow[]) {
  const byId = new Map<string, MartRow[]>();
  for (const row of received) byId.set(String(row.event_id), [...(byId.get(String(row.event_id)) ?? []), row]);
  const missing = events.filter(e => !byId.has(e.id)).map(e => e.seq);
  const duplicates = [...byId.values()].filter(rows => rows.length > 1).length;
  const altered = events.filter(e => byId.get(e.id)?.some(r => r.hash !== e.hash)).map(e => e.seq);
  const seqs = received.map(r => Number(r.seq));
  const outOfOrder = seqs.some((value, i) => i > 0 && value < seqs[i - 1]);
  return { missing, duplicates, altered, outOfOrder, consistent: !missing.length && !altered.length };
}
export function memoryMart(): MartSink & { rows: Map<string, MartRow>; arrivals: MartRow[]; failNext: number } {
  const mart = {
    rows: new Map<string, MartRow>(), arrivals: [] as MartRow[], failNext: 0,
    async write(rows: MartRow[]) {
      if (mart.failNext > 0) { mart.failNext--; throw new Error('Mart unavailable'); }
      for (const row of rows) { mart.arrivals.push(row); mart.rows.set(String(row.event_id), row); }
    },
  };
  return mart;
}
