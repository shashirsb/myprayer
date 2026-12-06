// In-memory accommodation and food/prasada store for the isolated demo and tests: the same unique sets and conditional writes as the MongoDB
// store (same shape as dev/funds.ts).
// Each transaction runs on the registry's serial queue and commits all of its writes and evidence together, or none of them.
import type { EvidenceInput, EvidenceLog } from '../src/evidence.ts';
import { matches } from '../src/funds-store.ts';
import { keyField, uniqueSets } from '../src/hospitality-store.ts';
import type { Expect, Filter, HospitalityStore, HospitalityTx, Kind, Kinds } from '../src/hospitality-store.ts';

export function memoryHospitality(evidence: EvidenceLog, serial: <T>(run: () => Promise<T>) => Promise<T>, clock: () => Date = () => new Date(),
  // Test hook: runs inside each transaction just before it commits (forced interleavings).
  hooks: { beforeCommit?: (tx: HospitalityTx) => Promise<void> } = {}): HospitalityStore & { data: { [K in Kind]: Map<string, Kinds[K]> }; counters: Map<string, number> } {
  const data = Object.fromEntries((Object.keys(keyField) as Kind[]).map(k => [k, new Map()])) as { [K in Kind]: Map<string, Kinds[K]> };
  const counters = new Map<string, number>();
  const copy = <T>(value: T): T => structuredClone(value);
  const keyOf = <K extends Kind>(kind: K, doc: Kinds[K]) => String((doc as Record<string, unknown>)[keyField[kind]]);
  const clash = <K extends Kind>(kind: K, doc: Kinds[K], ignore?: string) => uniqueSets[kind].some(fields => {
    const d = doc as Record<string, unknown>;
    if (fields.some(f => d[f] === undefined || d[f] === null)) return false;
    return [...data[kind].values()].some(other => keyOf(kind, other) !== ignore && fields.every(f => (other as Record<string, unknown>)[f] === d[f]));
  });
  const apply = <K extends Kind>(kind: K, key: string, expect: Expect, set: Partial<Kinds[K]>, unset: string[] = []) => {
    const doc = data[kind].get(key);
    if (!doc || !matches(doc as Record<string, unknown>, expect)) return false;
    const next = { ...copy(doc), ...copy(set) } as Record<string, unknown>;
    for (const field of unset) delete next[field];
    if (clash(kind, next as Kinds[K], key)) throw Object.assign(new Error('duplicate key'), { code: 11000 });
    data[kind].set(key, next as Kinds[K]);
    return true;
  };
  const find = <K extends Kind>(kind: K, filter: Filter, limit = 5000) => [...data[kind].values()].filter(d => matches(d as Record<string, unknown>, filter)).slice(0, limit).map(copy);
  return {
    data, counters,
    transact: run => serial(async () => {
      const snapshot = Object.fromEntries(Object.entries(data).map(([k, m]) => [k, copy([...m.entries()])]));
      const counterSnapshot = new Map(counters);
      const staged: EvidenceInput[] = [];
      const tx: HospitalityTx = {
        now: clock,
        async get(kind, key) { const d = data[kind].get(key); return d ? copy(d) : null; },
        async find(kind, filter) { return find(kind, filter); },
        async insert(kind, doc) {
          if (clash(kind, doc)) return 'duplicate';
          data[kind].set(keyOf(kind, doc), copy(doc));
          return 'saved';
        },
        async update(kind, key, expect, set, unset) { return apply(kind, key, expect, set, unset); },
        async updateMany(kind, keys, expect, set, unset) { let n = 0; for (const key of keys) if (apply(kind, key, expect, set, unset)) n++; return n; },
        async nextNumber(institution, series) { const k = institution + '|' + series; const n = (counters.get(k) ?? 0) + 1; counters.set(k, n); return n; },
        async append(event) { staged.push(event); },
      };
      try {
        const result = await run(tx);
        await hooks.beforeCommit?.(tx);
        for (const event of staged) await evidence.append(event);
        return result;
      } catch (error) {
        for (const [k, m] of Object.entries(data) as [Kind, Map<string, unknown>][]) { m.clear(); for (const [key, value] of snapshot[k] as [string, unknown][]) m.set(key, value); }
        counters.clear(); for (const [k, v] of counterSnapshot) counters.set(k, v);
        throw error;
      }
    }),
    async get(kind, key) { const d = data[kind].get(key); return d ? copy(d) : null; },
    async find(kind, filter, limit) { return find(kind, filter, limit); },
    async record(event) { await evidence.append(event); },
  };
}
