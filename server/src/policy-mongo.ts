import { transactionRunner } from './registry-mongo.ts';
import { MongoServerError } from 'mongodb';
import type { Db } from 'mongodb';
import type { EvidenceInput } from './evidence.ts';
import type { PolicyStore, PolicyVersion } from './policy.ts';

type Evidence = { append(input: EvidenceInput,session?:import('mongodb').ClientSession): Promise<unknown> };
const hidden = { projection: { _id: 0 } };
// Policy versions. Version numbers are unique per (temple, kind) and proposals unique per key; a concurrent insert that loses the
// version number retries with the next one. Decisions are a compare-and-set on status 'proposed'.
export async function mongoPolicies(db: Db, evidence: Evidence): Promise<PolicyStore> {
  const transaction=transactionRunner(db);
  const versions = db.collection<PolicyVersion>('policy_versions');
  await Promise.all([
    versions.createIndex({ institution: 1, kind: 1, version: 1 }, { unique: true, name: 'policy_version_once' }),
    versions.createIndex({ key: 1 }, { unique: true, name: 'policy_proposal_key' }),
    versions.createIndex({ id: 1 }, { unique: true, name: 'policy_id' }),
  ]);
  const duplicateOn = (error: unknown, index: string) => error instanceof MongoServerError && error.code === 11000 && String(error.message).includes(index);
  return {
    versions: (institution, kind) => versions.find({ institution, ...(kind ? { kind } : {}) }, hidden).sort({ version: -1 }).limit(200).toArray(),
    async insert(v) {
      for (let attempt = 0; attempt < 20; attempt++) {
        const existing = await versions.findOne({ key: v.key }, hidden);
        if (existing) return { version: existing, created: false };
        const last = await versions.find({ institution: v.institution, kind: v.kind }, { projection: { version: 1 } }).sort({ version: -1 }).limit(1).next();
        const saved = { ...v, version: (last?.version ?? 0) + 1 } as PolicyVersion;
        try { await versions.insertOne({ ...saved }); return { version: saved, created: true }; }
        catch (error) {
          if (duplicateOn(error, 'policy_proposal_key')) continue;      // the same key won meanwhile: answer with it
          if (duplicateOn(error, 'policy_version_once')) continue;      // another proposal took this number: try the next
          throw error;
        }
      }
      throw new Error('policy_version_contention');
    },
    decide: (id, patch) => versions.findOneAndUpdate({ id, status: 'proposed' }, { $set: patch }, { returnDocument: 'after', ...hidden }),
    pendingChecks: (institution,status)=>versions.find({institution,status:status as PolicyVersion['status'],'workflowCheck.state':'waiting'}).toArray(),
    markChecked: (r,check,event)=>transaction(async session=>{
      const result=await versions.updateOne({institution:r.institution,id:r.id,status:r.status as PolicyVersion['status'],
        'workflowCheck.id':check.id,'workflowCheck.state':'waiting'},{$set:{workflowCheck:check}},{session});
      if (!result.modifiedCount) return false;
      await evidence.append(event,session);
      return true;
    }),
    async record(event) { await evidence.append(event); },
  };
}
