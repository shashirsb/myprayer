import { MongoServerError } from 'mongodb';
import type { Db } from 'mongodb';
import type { EvidenceInput } from './evidence.ts';
import type { AgentCode, AgentJob, AgentRecord, PrintAgentStore } from './print-agent.ts';
import { transactionRunner } from './registry-mongo.ts';

type Evidence = { append(input: EvidenceInput): Promise<unknown> };
const hidden = { projection: { _id: 0 } };
// Print agents (token digests), one-time agent codes and the per-attempt job queue. Enrollment (code used + previous agent replaced +
// new agent) is one transaction; lease and every status change are single conditional updates (compare-and-set on status and lease token).
export async function mongoPrintAgents(db: Db, evidence: Evidence): Promise<PrintAgentStore> {
  const agents = db.collection<AgentRecord>('print_agents');
  const codes = db.collection<AgentCode & { expires: Date }>('print_agent_codes');
  const jobs = db.collection<AgentJob>('print_agent_jobs');
  await Promise.all([
    agents.createIndex({ tokenDigest: 1 }, { unique: true, name: 'agent_token' }),
    agents.createIndex({ institution: 1, printerId: 1, status: 1 }),
    codes.createIndex({ digest: 1 }, { unique: true, name: 'agent_code' }),
    codes.createIndex({ expires: 1 }, { expireAfterSeconds: 86400, name: 'agent_code_cleanup' }),
    jobs.createIndex({ id: 1 }, { unique: true, name: 'agent_job_attempt' }),
    jobs.createIndex({ institution: 1, printerId: 1, status: 1, createdAt: 1 }),
  ]);
  const transaction = transactionRunner(db);
  return {
    async insertCode(c) { await codes.insertOne({ ...c, expires: new Date(c.expiresAt) }); },
    enroll: (digest, now, tokenDigest) => transaction(async session => {
      const used = await codes.findOneAndUpdate({ digest, usedAt: { $exists: false }, expiresAt: { $gt: now } }, { $set: { usedAt: now } }, { session, returnDocument: 'after' });
      if (!used) return null;
      await agents.updateMany({ institution: used.institution, printerId: used.printerId, status: 'active' }, { $set: { status: 'replaced' } }, { session });
      const agent: AgentRecord = { institution: used.institution, printerId: used.printerId, tokenDigest, status: 'active', enrolledAt: now, enrolledBy: used.createdBy };
      await agents.insertOne({ ...agent }, { session });
      return agent;
    }),
    agent: d => agents.findOne({ tokenDigest: d }, hidden),
    agents: institution => agents.find({ institution }, hidden).limit(200).toArray(),
    async touch(d, at) { await agents.updateOne({ tokenDigest: d }, { $set: { lastSeenAt: at } }); },
    async enqueue(job) {
      try { await jobs.insertOne({ ...job }); } catch (error) { if (!(error instanceof MongoServerError && error.code === 11000)) throw error; }
    },
    job: id => jobs.findOne({ id }, hidden),
    queue: (institution, printerId) => jobs.find({ institution, printerId }, hidden).sort({ createdAt: -1 }).limit(100).toArray(),
    lease: (institution, printerId, leaseToken, at) => jobs.findOneAndUpdate({ institution, printerId, status: 'queued' }, { $set: { status: 'leased', leaseToken, leasedAt: at } },
      { sort: { createdAt: 1 }, returnDocument: 'after', ...hidden }),
    move: (id, from, patch, leaseToken) => jobs.findOneAndUpdate({ id, status: { $in: from }, ...(leaseToken !== undefined ? { leaseToken } : {}) }, { $set: patch }, { returnDocument: 'after', ...hidden }),
    async record(event) { await evidence.append(event); },
  };
}
