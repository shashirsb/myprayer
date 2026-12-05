// Scheduled audit outbox forwarder and its monitoring (docs/modules/outbox-forwarder.md). It drives the existing pipeline: forwardOutbox
// takes pending outbox rows in sequence order and writes them to the reporting mart sink (idempotent by event_id); rows that fail stay
// pending with their attempts counted.
//   - One forwarder at a time across processes: a lease (owner + expiry) in the state store. A run that cannot take the lease skips. The
//     lease is renewed after every batch; a run that loses it stops. A process that dies holding the lease is taken over after expiry.
//     Overlapping runs in one process join the run in flight. A paused former owner may still write rows after a takeover; the mart
//     collapses them by event_id and marking a row sent twice is harmless.
//   - Mart outages: a run that cannot deliver stops at once (rows stay pending) and the next attempt waits with exponential backoff
//     (jittered, capped). Failures and the next attempt time are kept in the state store, so a restart keeps the backoff.
//   - Monitoring: pending count, oldest pending age, last success, consecutive failures, lease holder, and a health state
//     (ok / lagging / stalled / failing / not_configured) with alert lines when the state changes. Aggregates only: no event content.
import { randomUUID } from 'node:crypto';
import { forwardOutbox } from './evidence.ts';
import type { MartSink, OutboxSource } from './evidence.ts';

export type OutboxStats = { pending: number; oldestPendingSeq?: number; oldestPendingAt?: string };
export interface StatsSource extends OutboxSource { stats(): Promise<OutboxStats> }
export type ForwarderState = {
  name: string; owner?: string; leaseUntil?: string;
  lastRunAt?: string; lastSuccessAt?: string; lastSent?: number; lastError?: string; consecutiveFailures: number; nextAttemptAt?: string;
  totalSent: number; runs: number;
};
export interface ForwarderStateStore {
  read(name: string): Promise<ForwarderState | null>;
  // Takes the lease if free, expired or already ours; returns false if another owner holds an unexpired lease.
  acquire(name: string, owner: string, now: string, until: string): Promise<boolean>;
  // Extends our lease; false if we no longer hold it.
  renew(name: string, owner: string, until: string): Promise<boolean>;
  // Records the outcome of a run, only while we hold the lease (fencing). Releases the lease when `release` is set.
  finish(name: string, owner: string, patch: Partial<ForwarderState>, release: boolean): Promise<boolean>;
}
export type Health = 'ok' | 'lagging' | 'stalled' | 'failing' | 'not_configured';
export type RunResult = { outcome: 'idle' | 'delivered' | 'failed' | 'skipped'; reason?: 'lease_held' | 'backing_off' | 'lease_lost'; sent: number; error?: string; nextAttemptAt?: string; joined?: boolean };

export const forwarderDefaults = {
  batch: 100, maxBatchesPerRun: 50, leaseMs: 30_000, baseBackoffMs: 5_000, maxBackoffMs: 5 * 60_000,
  lagWarnSeconds: 5 * 60, stallSeconds: 15 * 60, failureAlert: 3,
};

export function makeForwarder(options: {
  source: StatsSource; sink?: MartSink; store: ForwarderStateStore; name?: string; owner?: string; clock?: () => Date;
  log?: (line: Record<string, unknown>) => void; random?: () => number; settings?: Partial<typeof forwarderDefaults>;
}) {
  const s = { ...forwarderDefaults, ...options.settings };
  const name = options.name ?? 'audit-outbox', owner = options.owner ?? 'forwarder-' + randomUUID().slice(0, 8);
  const clock = options.clock ?? (() => new Date()), log = options.log ?? (() => undefined), random = options.random ?? Math.random;
  const iso = (ms: number) => new Date(ms).toISOString();
  let inFlight: Promise<RunResult> | null = null, lastHealth: Health | null = null, timer: ReturnType<typeof setTimeout> | null = null, stopped = true;
  // Exponential backoff: base × 2^(n−1), capped, with ±25% jitter so restarted processes do not retry in lock-step.
  const backoffMs = (failures: number) => Math.min(s.maxBackoffMs, s.baseBackoffMs * 2 ** Math.max(0, failures - 1)) * (0.75 + random() * 0.5);

  async function run(): Promise<RunResult> {
    if (!options.sink) return { outcome: 'skipped', sent: 0, error: 'no_sink' };
    const start = clock().getTime();
    const before = await options.store.read(name);
    if (before?.nextAttemptAt && Date.parse(before.nextAttemptAt) > start) return { outcome: 'skipped', reason: 'backing_off', sent: 0, nextAttemptAt: before.nextAttemptAt };
    if (!await options.store.acquire(name, owner, iso(start), iso(start + s.leaseMs))) return { outcome: 'skipped', reason: 'lease_held', sent: 0 };
    let sent = 0, error: string | undefined, lost = false;
    try {
      for (let i = 0; i < s.maxBatchesPerRun; i++) {
        const r = await forwardOutbox(options.source, options.sink, s.batch);
        sent += r.sent;
        if (r.failed) { error = (r as { error?: string }).error ?? 'mart_write_failed'; break; }
        if (r.sent < s.batch) break;   // drained
        if (!await options.store.renew(name, owner, iso(clock().getTime() + s.leaseMs))) { lost = true; break; }
      }
    } catch (e) { error = e instanceof Error ? e.message.slice(0, 120) : 'unknown'; }
    const at = clock().getTime();
    const current = await options.store.read(name);
    const failures = error ? (current?.consecutiveFailures ?? 0) + 1 : 0;
    const nextAttemptAt = error ? iso(at + backoffMs(failures)) : undefined;
    const patch: Partial<ForwarderState> = { lastRunAt: iso(at), lastSent: sent, consecutiveFailures: failures, totalSent: (current?.totalSent ?? 0) + sent, runs: (current?.runs ?? 0) + 1,
      lastError: error, nextAttemptAt, ...(error ? {} : { lastSuccessAt: iso(at) }) };
    const recorded = await options.store.finish(name, owner, patch, true);
    if (lost || !recorded) return { outcome: 'skipped', reason: 'lease_lost', sent, ...(error ? { error } : {}) };
    return error ? { outcome: 'failed', sent, error, nextAttemptAt } : { outcome: sent ? 'delivered' : 'idle', sent };
  }

  const forwarder = {
    owner,
    // One run now. Concurrent calls in this process join the run in flight; other processes are kept out by the lease.
    async runOnce(): Promise<RunResult> {
      if (inFlight) return { ...(await inFlight), joined: true };
      inFlight = run().finally(() => { inFlight = null; });
      const result = await inFlight;
      const status = await forwarder.status();
      log({ event: 'outbox_forward', owner, ...result, pending: status.pending, oldestPendingSeconds: status.oldestPendingSeconds, health: status.health });
      if (status.health !== lastHealth) {
        if (lastHealth !== null || status.health !== 'ok') log({ event: status.health === 'ok' ? 'outbox_recovered' : 'outbox_alert', health: status.health, pending: status.pending,
          oldestPendingSeconds: status.oldestPendingSeconds, consecutiveFailures: status.consecutiveFailures, lastError: status.lastError ?? null });
        lastHealth = status.health;
      }
      return result;
    },
    async status() {
      const now = clock().getTime();
      const [stats, state] = await Promise.all([options.source.stats(), options.store.read(name)]);
      const oldestPendingSeconds = stats.oldestPendingAt ? Math.max(0, Math.round((now - Date.parse(stats.oldestPendingAt)) / 1000)) : 0;
      const failures = state?.consecutiveFailures ?? 0;
      const health: Health = !options.sink ? 'not_configured' : failures >= s.failureAlert ? 'failing'
        : oldestPendingSeconds >= s.stallSeconds ? 'stalled' : oldestPendingSeconds >= s.lagWarnSeconds ? 'lagging' : 'ok';
      const leaseActive = !!state?.leaseUntil && Date.parse(state.leaseUntil) > now;
      return {
        name, health, pending: stats.pending, oldestPendingSeq: stats.oldestPendingSeq ?? null, oldestPendingAt: stats.oldestPendingAt ?? null, oldestPendingSeconds,
        lastRunAt: state?.lastRunAt ?? null, lastSuccessAt: state?.lastSuccessAt ?? null, lastSent: state?.lastSent ?? 0, totalSent: state?.totalSent ?? 0, runs: state?.runs ?? 0,
        consecutiveFailures: failures, lastError: state?.lastError ?? null, nextAttemptAt: state?.nextAttemptAt ?? null,
        lease: leaseActive ? { owner: state!.owner, until: state!.leaseUntil } : null,
        thresholds: { lagWarnSeconds: s.lagWarnSeconds, stallSeconds: s.stallSeconds, failureAlert: s.failureAlert },
      };
    },
    // Runs every `intervalMs` (each run starts after the previous one ends; no overlap). Errors never stop the schedule.
    start(intervalMs = 5000) {
      if (!stopped) return;
      stopped = false;
      const tick = async () => { if (stopped) return; await forwarder.runOnce().catch(() => undefined); if (!stopped) { timer = setTimeout(tick, intervalMs); timer.unref?.(); } };
      timer = setTimeout(tick, 0); timer.unref?.();
    },
    async stop() { stopped = true; if (timer) clearTimeout(timer); if (inFlight) await inFlight.catch(() => undefined); },
  };
  return forwarder;
}

// In-memory state store (tests and the local demo). Each check-and-write runs without an await in between, so it is atomic.
export function memoryForwarderState(): ForwarderStateStore & { states: Map<string, ForwarderState> } {
  const states = new Map<string, ForwarderState>();
  const get = (name: string) => states.get(name) ?? { name, consecutiveFailures: 0, totalSent: 0, runs: 0 };
  return {
    states,
    async read(name) { const st = states.get(name); return st ? structuredClone(st) : null; },
    async acquire(name, owner, now, until) {
      const st = get(name);
      if (st.owner && st.owner !== owner && st.leaseUntil && st.leaseUntil > now) return false;
      states.set(name, { ...st, owner, leaseUntil: until });
      return true;
    },
    async renew(name, owner, until) {
      const st = states.get(name);
      if (!st || st.owner !== owner) return false;
      st.leaseUntil = until;
      return true;
    },
    async finish(name, owner, patch, release) {
      const st = states.get(name);
      if (!st || st.owner !== owner) return false;
      Object.assign(st, patch, release ? { leaseUntil: undefined, owner: undefined } : {});
      for (const [k, v] of Object.entries(patch)) if (v === undefined) delete (st as Record<string, unknown>)[k];
      return true;
    },
  };
}
