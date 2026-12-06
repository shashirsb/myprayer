// ESC/POS print agents: the server side of the Windows print pilot's pending integration (docs/modules/printer-agent.md; pilot
// INTEGRATION-PENDING items 1, 3, 4, 6 and 7). Printing rules stay in src/printing.ts (one-click print, counter/printer binding, the
// originals quota, reprint QR invalidation, printing while suspended); this module only moves one job attempt to one printer.
//
//   Enrollment   device support (device.register, own temple) issues a one-time code for one 'escpos-agent' printer (10 minutes). The
//                agent exchanges it for a bearer token (shown once; stored as a digest). One active agent per printer: a new enrollment
//                replaces the previous token.
//   Lease        the agent polls; the oldest queued attempt for its printer is leased with a fresh lease token (fencing token).
//   Dispatching  before writing any byte the agent records DISPATCHING (write-ahead, also in its own journal). The server accepts it only
//                while the lease is still current: once the server has given up on a lease, the agent is told not to print.
//   Report       printed | failed_before_send | unknown, with the agent's evidence (device status before/after, bytes written).
//
// The adapter's answer to printing.ts (PrinterAdapter):
//   not leased in time                 -> lease cancelled           -> failed, no paper (safe to retry the same job)
//   leased, no DISPATCHING in time     -> lease cancelled (fenced)  -> failed, no paper (the agent's DISPATCHING is refused)
//   DISPATCHING, no report in time     -> abandoned                 -> unknown (never retried; a replacement needs a reprint)
//   report printed | failed_before_send | unknown                  -> printed | failed no paper | unknown
// A report after the server gave up is recorded as late evidence and never changes the job's outcome. 'printed' from an agent means the
// device accepted every byte and reported no paper, cover or cutter fault after the cut; it is not a person's confirmation of paper.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { makeAccess } from './access.ts';
import type { DeviceStore, Printer } from './devices.ts';
import { ticketBytes } from './escpos.ts';
import type { TicketFace } from './escpos.ts';
import type { EvidenceInput } from './evidence.ts';
import type { PrinterAdapter, PrintRequest, PrintResult } from './printer-adapter.ts';
import { tenantEvent } from './registry.ts';
import { policyVersion, roleDecision } from './roles.ts';

export type AgentJobStatus = 'queued' | 'leased' | 'dispatching' | 'printed' | 'failed_before_send' | 'unknown' | 'cancelled' | 'abandoned';
export type AgentJob = {
  id: string; jobId: string; attempt: number; institution: string; printerId: string; payload: string; bytes: number; tickets: number;
  status: AgentJobStatus; createdAt: string; leaseToken?: string; leasedAt?: string; dispatchingAt?: string; closedAt?: string;
  report?: { outcome: 'printed' | 'failed_before_send' | 'unknown'; error?: string; evidence?: Record<string, string | number | boolean> ; at: string };
  lateReport?: AgentJob['report'];
};
export type AgentRecord = { institution: string; printerId: string; tokenDigest: string; status: 'active' | 'replaced'; enrolledAt: string; enrolledBy: string; lastSeenAt?: string };
export type AgentCode = { digest: string; institution: string; printerId: string; createdBy: string; expiresAt: string; usedAt?: string };
export interface PrintAgentStore {
  insertCode(code: AgentCode): Promise<void>;
  // Uses the code (unused, unexpired) and makes the token the printer's only active agent, in one step. Null if the code is not usable.
  enroll(digest: string, now: string, tokenDigest: string): Promise<AgentRecord | null>;
  agent(tokenDigest: string): Promise<AgentRecord | null>;
  agents(institution: string): Promise<AgentRecord[]>;
  touch(tokenDigest: string, at: string): Promise<void>;
  enqueue(job: AgentJob): Promise<void>;
  job(id: string): Promise<AgentJob | null>;
  queue(institution: string, printerId: string): Promise<AgentJob[]>;
  // Oldest queued job of the printer -> leased with this token, atomically. Null if none.
  lease(institution: string, printerId: string, leaseToken: string, at: string): Promise<AgentJob | null>;
  // Compare-and-set on status (and lease token when given).
  move(id: string, from: AgentJobStatus[], patch: Partial<AgentJob>, leaseToken?: string): Promise<AgentJob | null>;
  record(event: EvidenceInput): Promise<void>;
}
export const agentTimings = { leaseWaitMs: 8000, dispatchWaitMs: 8000, reportWaitMs: 25000, pollMs: 100, codeSeconds: 600 };
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const codePattern = /^[A-Z0-9]{10}$/, tokenPattern = /^[A-Za-z0-9_-]{40,64}$/, leasePattern = /^[A-Za-z0-9_-]{16,64}$/;
type Actor = Awaited<ReturnType<ReturnType<typeof makeAccess>['activeActor']>>;
type Operation = { actor: Actor; at: Date; action: string; correlation: string };

export function makePrintAgents(store: PrintAgentStore, devices: Pick<DeviceStore, 'printer'>, access: Pick<ReturnType<typeof makeAccess>, 'activeActor'>,
  options: { clock?: () => Date; timings?: Partial<typeof agentTimings> } = {}) {
  const clock = options.clock ?? (() => new Date());
  const t = { ...agentTimings, ...options.timings };
  const system = (a: { institution: string; printerId: string }, action: string, outcome: EvidenceInput['outcome'], record?: string, detail: EvidenceInput['detail'] = {}, reason?: string): EvidenceInput => ({
    actor: 'print-agent:' + a.printerId, institution: a.institution, action, outcome, record, at: clock(), policyVersion, detail: { printer: a.printerId, ...detail }, ...(reason ? { reason } : {}) });
  async function agentOf(token: unknown) {
    if (typeof token !== 'string' || !tokenPattern.test(token)) throw new AccessError(401, 'agent_unauthenticated');
    const digest = sha(token);
    const agent = await store.agent(digest);
    if (!agent || agent.status !== 'active') throw new AccessError(401, 'agent_unauthenticated');
    const printer = await devices.printer(agent.institution, agent.printerId);
    if (!printer || printer.adapter !== 'escpos-agent') throw new AccessError(401, 'agent_unauthenticated');
    await store.touch(digest, clock().toISOString());
    return { agent, printer };
  }

  // ---- PrinterAdapter used by printing.ts for 'escpos-agent' printers ----
  const adapter: PrinterAdapter = {
    async send(request: PrintRequest): Promise<PrintResult> {
      let payload: Buffer;
      try { payload = ticketBytes((request.tickets ?? []) as TicketFace[], { dots: request.dots ?? 576 }); }
      catch (error) { return { outcome: 'failed', paperProduced: false, error: 'render_failed:' + String((error as Error).message).slice(0, 60) }; }
      if (!request.tickets?.length) return { outcome: 'failed', paperProduced: false, error: 'render_failed:no_tickets' };
      const id = request.jobId + '#' + request.attempt;
      await store.enqueue({ id, jobId: request.jobId, attempt: request.attempt, institution: request.institution, printerId: request.printerId,
        payload: payload.toString('base64'), bytes: payload.length, tickets: request.tickets.length, status: 'queued', createdAt: clock().toISOString() });
      const started = Date.now();
      for (;;) {
        await sleep(t.pollMs);
        const job = (await store.job(id))!;
        const waited = Date.now() - started;
        if (job.status === 'printed') return { outcome: 'printed' };
        if (job.status === 'failed_before_send') return { outcome: 'failed', paperProduced: false, error: job.report?.error ?? 'printer_failed_before_send' };
        if (job.status === 'unknown') return { outcome: 'unknown', error: job.report?.error ?? 'printer_outcome_unknown' };
        if (job.status === 'cancelled') return { outcome: 'failed', paperProduced: false, error: 'agent_not_dispatched' };
        if (job.status === 'abandoned') return { outcome: 'unknown', error: 'agent_report_missing' };
        // Give up on a job nobody leased, or that was leased but never marked DISPATCHING: fenced, so it can never print later.
        if ((job.status === 'queued' && waited > t.leaseWaitMs) || (job.status === 'leased' && waited > t.leaseWaitMs + t.dispatchWaitMs)) {
          const moved = await store.move(id, [job.status], { status: 'cancelled', closedAt: clock().toISOString() });
          if (moved) {
            await store.record(system(job, 'ticketing.print_agent.cancel', 'denied', request.jobId, { attempt: request.attempt, after: job.status }, job.status === 'queued' ? 'agent_offline' : 'agent_not_dispatched'));
            return { outcome: 'failed', paperProduced: false, error: job.status === 'queued' ? 'agent_offline' : 'agent_not_dispatched' };
          }
          continue;
        }
        if (job.status === 'dispatching' && waited > t.leaseWaitMs + t.dispatchWaitMs + t.reportWaitMs) {
          const moved = await store.move(id, ['dispatching'], { status: 'abandoned', closedAt: clock().toISOString() });
          if (moved) {
            await store.record(system(job, 'ticketing.print_agent.abandon', 'denied', request.jobId, { attempt: request.attempt }, 'agent_report_missing'));
            return { outcome: 'unknown', error: 'agent_report_missing' };
          }
        }
      }
    },
  };

  return {
    adapter,
    // ---- Staff: one-time agent enrollment code (device support, own temple, an ESC/POS agent printer). ----
    async issueCode(session: string, body: Record<string, unknown>) {
      const op: Operation = { actor: await access.activeActor(session), at: clock(), action: 'ticketing.print_agent.enrollment_code', correlation: randomUUID() };
      const { assignment, personId } = op.actor;
      const own = assignment ? { id: assignment.institution, jurisdiction: assignment.jurisdiction } : undefined;
      const deny = async (reason: string, status: number, record?: string): Promise<never> => {
        await store.record({ ...tenantEvent(op.actor, { action: op.action, outcome: 'denied', record, correlation: op.correlation, at: op.at, policyVersion }, own), reason });
        throw new AccessError(status, status === 403 ? 'permission_denied' : reason);
      };
      if (!assignment || !roleDecision(assignment, 'device.register', { institution: assignment.institution, jurisdiction: assignment.jurisdiction }, personId, op.at)) return deny('permission_denied', 403);
      const printerId = typeof body.printer === 'string' ? body.printer.slice(0, 40) : '';
      const printer = printerId ? await devices.printer(assignment.institution, printerId) : null;
      if (!printer) return deny('not_found', 404);
      if (printer.adapter !== 'escpos-agent') return deny('adapter_not_agent', 409, printer.id);
      const code = randomBytes(9).toString('base64url').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10).padEnd(10, '7');
      const expiresAt = new Date(op.at.getTime() + t.codeSeconds * 1000).toISOString();
      await store.insertCode({ digest: sha(assignment.institution + ':' + code), institution: assignment.institution, printerId: printer.id, createdBy: personId, expiresAt });
      await store.record(tenantEvent(op.actor, { action: op.action, outcome: 'allowed', record: printer.id, correlation: op.correlation, at: op.at, policyVersion, detail: { printer: printer.id, expiresAt } }, own));
      return { code, printer: printer.id, institution: assignment.institution, expiresAt };
    },
    async status(institution: string) {
      const agents = await store.agents(institution);
      return agents.filter(a => a.status === 'active').map(a => ({ printerId: a.printerId, enrolledAt: a.enrolledAt, enrolledBy: a.enrolledBy, lastSeenAt: a.lastSeenAt }));
    },
    // ---- Agent API (bearer token; no staff session, no browser origin) ----
    async enroll(body: Record<string, unknown>) {
      const institution = typeof body.institution === 'string' ? body.institution.slice(0, 80) : '';
      const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
      if (!institution || !codePattern.test(code)) throw new AccessError(400, 'invalid_code');
      const token = randomBytes(36).toString('base64url');
      const agent = await store.enroll(sha(institution + ':' + code), clock().toISOString(), sha(token));
      if (!agent) {
        await store.record({ actor: 'print-agent:unenrolled', institution, action: 'ticketing.print_agent.enroll', outcome: 'denied', at: clock(), policyVersion, reason: 'invalid_code', detail: {} });
        throw new AccessError(400, 'invalid_code');
      }
      await store.record(system(agent, 'ticketing.print_agent.enroll', 'allowed', agent.printerId, { codeIssuedBy: agent.enrolledBy }));
      return { token, printer: agent.printerId, institution: agent.institution };
    },
    async lease(token: unknown) {
      const { agent, printer } = await agentOf(token);
      if (printer.status !== 'active') return { job: null, printerStatus: printer.status };
      const job = await store.lease(agent.institution, agent.printerId, randomBytes(18).toString('base64url'), clock().toISOString());
      if (!job) return { job: null };
      await store.record(system(agent, 'ticketing.print_agent.lease', 'allowed', job.jobId, { attempt: job.attempt, bytes: job.bytes }));
      return { job: { jobId: job.jobId, attempt: job.attempt, leaseToken: job.leaseToken!, payload: job.payload, bytes: job.bytes, tickets: job.tickets, dots: printer.dots ?? 576 } };
    },
    async dispatching(token: unknown, body: Record<string, unknown>) {
      const { agent } = await agentOf(token);
      const id = String(body.jobId ?? '') + '#' + Number(body.attempt);
      const leaseToken = typeof body.leaseToken === 'string' && leasePattern.test(body.leaseToken) ? body.leaseToken : '';
      const moved = leaseToken ? await store.move(id, ['leased'], { status: 'dispatching', dispatchingAt: clock().toISOString() }, leaseToken) : null;
      if (!moved || moved.printerId !== agent.printerId) {
        await store.record(system(agent, 'ticketing.print_agent.dispatching', 'denied', String(body.jobId ?? '').slice(0, 64), { attempt: Number(body.attempt) || 0 }, 'lease_not_current'));
        throw new AccessError(409, 'lease_not_current');      // do not print
      }
      await store.record(system(agent, 'ticketing.print_agent.dispatching', 'allowed', moved.jobId, { attempt: moved.attempt }));
      return { proceed: true };
    },
    async report(token: unknown, body: Record<string, unknown>) {
      const { agent } = await agentOf(token);
      const id = String(body.jobId ?? '') + '#' + Number(body.attempt);
      const leaseToken = typeof body.leaseToken === 'string' && leasePattern.test(body.leaseToken) ? body.leaseToken : '';
      const outcome = body.outcome === 'printed' || body.outcome === 'failed_before_send' || body.outcome === 'unknown' ? body.outcome as 'printed' | 'failed_before_send' | 'unknown' : null;
      if (!outcome || !leaseToken) throw new AccessError(400, 'invalid_report');
      const evidence = body.evidence && typeof body.evidence === 'object' ? Object.fromEntries(Object.entries(body.evidence as Record<string, unknown>).slice(0, 20)
        .filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [k.slice(0, 40), typeof v === 'string' ? v.slice(0, 120) : v])) as Record<string, string | number | boolean> : undefined;
      const report = { outcome, ...(typeof body.error === 'string' ? { error: body.error.slice(0, 80) } : {}), ...(evidence ? { evidence } : {}), at: clock().toISOString() };
      // failed_before_send is only credible before DISPATCHING was accepted or when the agent says no byte was written.
      const status: AgentJobStatus = outcome === 'failed_before_send' && evidence?.bytesWritten !== 0 ? 'unknown' : outcome;
      const moved = await store.move(id, ['dispatching', ...(outcome === 'failed_before_send' ? ['leased' as const] : [])], { status, report, closedAt: report.at }, leaseToken);
      if (!moved || moved.printerId !== agent.printerId) {
        const late = await store.job(id);
        if (late && late.printerId === agent.printerId && late.leaseToken === leaseToken) await store.move(id, [late.status], { lateReport: report }, leaseToken);
        await store.record(system(agent, 'ticketing.print_agent.report', 'denied', String(body.jobId ?? '').slice(0, 64), { attempt: Number(body.attempt) || 0, outcome, jobStatus: late?.status ?? 'none' }, 'report_too_late'));
        return { accepted: false, jobStatus: late?.status ?? 'none' };
      }
      await store.record(system(agent, 'ticketing.print_agent.report', status === 'printed' ? 'allowed' : 'denied', moved.jobId, { attempt: moved.attempt, outcome: status,
        ...(report.error ? { error: report.error } : {}), ...(evidence ?? {}) }, status === 'printed' ? undefined : status === 'unknown' ? 'printer_outcome_unknown' : 'printer_failed_before_send'));
      return { accepted: true, jobStatus: status };
    },
  };
}
export type PrinterLike = Pick<Printer, 'adapter' | 'dots'>;
