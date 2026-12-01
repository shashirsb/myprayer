// Minimal in-memory stand-in for the subset of MongoDB used by the synthetic seed and cutover code.
import type { Coll, Dbish, Doc } from '../src/fixture.ts';

let counter = 0;
const matches = (doc: Doc, filter: Record<string, unknown>): boolean => Object.entries(filter).every(([key, cond]) => {
  const value = doc[key];
  if (cond && typeof cond === 'object' && '$in' in (cond as object)) return ((cond as { $in: unknown[] }).$in).includes(value);
  return JSON.stringify(value) === JSON.stringify(cond);
});
export function fakeDb(): Dbish & { data: Map<string, Doc[]> } {
  const data = new Map<string, Doc[]>();
  const coll = (name: string): Coll => ({
    find: (filter) => ({ async toArray() { return (data.get(name) ?? []).filter(d => matches(d, filter as Record<string, unknown>)).map(d => structuredClone(d)); } }),
    async insertMany(docs) { const list = data.get(name) ?? []; for (const d of docs) list.push({ ...structuredClone(d), _id: d._id ?? ++counter }); data.set(name, list); },
    async deleteMany(filter) { const list = data.get(name) ?? []; const keep = list.filter(d => !matches(d, filter as Record<string, unknown>)); data.set(name, keep); return { deletedCount: list.length - keep.length }; },
    async updateMany(filter, update) { for (const d of data.get(name) ?? []) if (matches(d, filter as Record<string, unknown>)) Object.assign(d, (update as { $set: object }).$set); },
    async replaceOne(filter, doc) {
      const list = data.get(name) ?? []; const i = list.findIndex(d => matches(d, filter as Record<string, unknown>));
      if (i >= 0) list[i] = { ...structuredClone(doc), _id: list[i]._id }; else list.push({ ...structuredClone(doc), _id: ++counter });
      data.set(name, list);
    },
  });
  return { data, names: async () => [...data.entries()].filter(([, v]) => v.length > 0 || true).map(([k]) => k), collection: coll };
}
