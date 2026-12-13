// In-memory policy versions for the isolated demo and tests. Each check-and-write runs without an await in between, so it is atomic.
import type { EvidenceLog } from '../src/evidence.ts';
import type { PolicyStore, PolicyVersion } from '../src/policy.ts';

const copy = <T>(v: T): T => structuredClone(v);
export function memoryPolicies(evidence?: EvidenceLog): PolicyStore & { byId: Map<string, PolicyVersion> } {
  let tail=Promise.resolve();
  const serial=<T>(run:()=>Promise<T>)=>{ const result=tail.then(run); tail=result.then(()=>{},()=>{});return result; };
  const byId = new Map<string, PolicyVersion>();
  return {
    byId,
    async versions(institution, kind) { return [...byId.values()].filter(v => v.institution === institution && (!kind || v.kind === kind)).map(copy); },
    async insert(v) {
      const same = [...byId.values()].find(x => x.key === v.key);
      if (same) return { version: copy(same), created: false };
      const version = 1 + Math.max(0, ...[...byId.values()].filter(x => x.institution === v.institution && x.kind === v.kind).map(x => x.version));
      const saved = { ...copy(v), version } as PolicyVersion;
      byId.set(saved.id, saved);
      return { version: copy(saved), created: true };
    },
    async decide(id, patch) {
      const v = byId.get(id);
      if (!v || v.status !== 'proposed') return null;
      Object.assign(v, copy(patch));
      return copy(v);
    },
    async pendingChecks(institution,status) {
      return [...byId.values()].filter(r=>r.institution===institution && r.status===status && r.workflowCheck?.state==='waiting').map(copy);
    },
    markChecked: (r,check,event)=>serial(async()=>{
      const current=byId.get(r.id);
      if (!current || current.institution!==r.institution || current.status!==r.status ||
        current.workflowCheck?.id!==check.id || current.workflowCheck.state!=='waiting') return false;
      await evidence?.append(event);
      current.workflowCheck=check;
      return true;
    }),
    async record(event) { await evidence?.append(event); },
  };
}
