// In-memory print agent store for the isolated demo and tests. Each check-and-write runs without an await in between, so it is atomic.
import type { EvidenceLog } from '../src/evidence.ts';
import type { AgentCode, AgentJob, AgentRecord, PrintAgentStore } from '../src/print-agent.ts';

const copy = <T>(v: T): T => structuredClone(v);
export function memoryPrintAgents(evidence?: EvidenceLog): PrintAgentStore & { jobs: Map<string, AgentJob>; agentsByDigest: Map<string, AgentRecord>; codes: Map<string, AgentCode> } {
  const jobs = new Map<string, AgentJob>(), agentsByDigest = new Map<string, AgentRecord>(), codes = new Map<string, AgentCode>();
  return {
    jobs, agentsByDigest, codes,
    async insertCode(code) { codes.set(code.digest, copy(code)); },
    async enroll(digest, now, tokenDigest) {
      const c = codes.get(digest);
      if (!c || c.usedAt || c.expiresAt <= now) return null;
      c.usedAt = now;
      for (const a of agentsByDigest.values()) if (a.institution === c.institution && a.printerId === c.printerId) a.status = 'replaced';
      const agent: AgentRecord = { institution: c.institution, printerId: c.printerId, tokenDigest, status: 'active', enrolledAt: now, enrolledBy: c.createdBy };
      agentsByDigest.set(tokenDigest, agent);
      return copy(agent);
    },
    async agent(d) { return copy(agentsByDigest.get(d) ?? null); },
    async agents(institution) { return [...agentsByDigest.values()].filter(a => a.institution === institution).map(copy); },
    async touch(d, at) { const a = agentsByDigest.get(d); if (a) a.lastSeenAt = at; },
    async enqueue(job) { if (!jobs.has(job.id)) jobs.set(job.id, copy(job)); },
    async job(id) { return copy(jobs.get(id) ?? null); },
    async queue(institution, printerId) { return [...jobs.values()].filter(j => j.institution === institution && j.printerId === printerId).map(copy); },
    async lease(institution, printerId, leaseToken, at) {
      const next = [...jobs.values()].filter(j => j.institution === institution && j.printerId === printerId && j.status === 'queued').sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
      if (!next) return null;
      Object.assign(next, { status: 'leased', leaseToken, leasedAt: at });
      return copy(next);
    },
    async move(id, from, patch, leaseToken) {
      const j = jobs.get(id);
      if (!j || !from.includes(j.status) || (leaseToken !== undefined && j.leaseToken !== leaseToken)) return null;
      Object.assign(j, copy(patch));
      return copy(j);
    },
    async record(event) { await evidence?.append(event); },
  };
}
