// Remove every temple's synthetic records from a development database and keep the Ministry's.
// Development data only: refuses if any temple or account is not a synthetic fixture. Every record it removes or
// changes goes into a backup first, and restoreTemples() puts that backup back exactly.
//
// What goes: the temples in the registry, every account whose only roles are at a temple (staff, contractors,
// vendors), and every record in any collection that names a temple id, a temple registry code or a removed person.
// What stays: Ministry people (their temple-bound assignments are dropped), statewide rules and catalogue
// definitions, registry counters, and anything else that names no temple.
// The evidence chain is re-linked after temple events are removed so it still verifies.
import { genesis, hashEvent, toMartRow, verifyChain } from '../src/evidence.ts';
import type { EvidenceEvent } from '../src/evidence.ts';
import { looksSynthetic } from '../src/fixture.ts';
import type { Dbish, Doc } from '../src/fixture.ts';
import { isMinistryRole } from '../src/roles.ts';

type Assignment = { institution: string; role: string };
type Account = Doc & { id?: string; personId?: string; staffLogin?: string; enrollment?: string | null; homeInstitution?: string; developmentTester?: boolean; assignments?: Assignment[] };
type Temple = Doc & { id: string; name?: string; registryCode?: string };
export type Backup = { at: string; temples: string[]; removed: Record<string, Doc[]>; replaced: Record<string, Doc[]> };
export type Report = {
  temples: { id: string; name?: string; registryCode?: string }[];
  accountsRemoved: string[]; accountsTrimmed: string[]; enrollments: string[]; objectsDeleted: string[];
  removed: Record<string, number>; evidence: { removed: number; relinked: number };
};
export type Objects = { exists(key: string): Promise<boolean>; delete(key: string): Promise<void> };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ids = (docs: Doc[]) => docs.map(d => d._id);
// Object-store keys live in fields named key / *Key. Deleting a missing key is a no-op, so false positives are harmless.
function objectKeys(value: unknown, out = new Set<string>(), depth = 0): Set<string> {
  if (!value || typeof value !== 'object' || depth > 6) return out;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (typeof v === 'string' && /(^key$|Key$)/.test(k) && /^[A-Za-z0-9._\/-]{8,}$/.test(v)) out.add(v);
    else objectKeys(v, out, depth + 1);
  }
  return out;
}

export async function clearTemples(db: Dbish, options: { objects?: Objects } = {}): Promise<{ backup: Backup; report: Report }> {
  const temples = await db.collection('temple_registry').find({}).toArray() as Temple[];
  const notFixture = temples.find(t => !looksSynthetic(t));
  if (notFixture) throw new Error('Temple ' + notFixture.id + ' is not a synthetic fixture. Nothing changed.');
  const accounts = await db.collection('staff_accounts').find({}).toArray() as Account[];
  const real = accounts.find(a => !a.developmentTester && !looksSynthetic(a));
  if (real) throw new Error('Account ' + (real.id ?? real.personId) + ' is not a synthetic fixture. Nothing changed.');

  const templeIds = new Set(temples.map(t => t.id));
  const removedAccounts: Account[] = [], trimmed: { original: Account; next: Account }[] = [];
  for (const a of accounts) {
    const assignments = a.assignments ?? [];
    const ministry = assignments.some(x => isMinistryRole(x.role));
    const templeBound = assignments.filter(x => templeIds.has(x.institution));
    if (!ministry) { if (templeBound.length || assignments.length === 0 || (a.homeInstitution && templeIds.has(a.homeInstitution))) removedAccounts.push(a); }
    else if (templeBound.length) trimmed.push({ original: a, next: { ...a, assignments: assignments.filter(x => !templeIds.has(x.institution)) } });
  }
  const marks = new Set<string>();
  for (const t of temples) { marks.add(t.id); if (t.registryCode) marks.add(t.registryCode); }
  for (const a of removedAccounts) for (const v of [a.id, a.personId, a.staffLogin]) if (typeof v === 'string' && v.length >= 4) marks.add(v);
  const pattern = marks.size ? new RegExp([...marks].map(escape).join('|')) : null;
  const mentions = (d: Doc) => !!pattern && pattern.test(JSON.stringify(d));

  const backup: Backup = { at: new Date().toISOString(), temples: [...templeIds], removed: {}, replaced: {} };
  const report: Report = { temples: temples.map(t => ({ id: t.id, name: t.name, registryCode: t.registryCode })), accountsRemoved: [], accountsTrimmed: [],
    enrollments: [], objectsDeleted: [], removed: {}, evidence: { removed: 0, relinked: 0 } };
  const keys = new Set<string>();

  // 1. Every collection except the two handled below: drop each record that names a temple or a removed person.
  for (const name of await db.names()) {
    if (name.startsWith('system.') || name === 'staff_accounts' || name === 'staff_evidence') continue;
    const docs = await db.collection(name).find({}).toArray();
    const hits = docs.filter(mentions);
    if (!hits.length) continue;
    backup.removed[name] = hits;
    for (const h of hits) objectKeys(h, keys);
    await db.collection(name).deleteMany({ _id: { $in: ids(hits) } });
    report.removed[name] = hits.length;
  }
  // 2. Evidence: remove temple events, then re-link the remaining chain so it verifies again.
  const evidence = (await db.collection('staff_evidence').find({}).toArray()) as (Doc & EvidenceEvent & { outbox?: Doc })[];
  const gone = evidence.filter(mentions);
  if (gone.length) {
    backup.removed.staff_evidence = gone;
    const kept = evidence.filter(e => !gone.includes(e)).sort((a, b) => a.seq - b.seq);
    let prev = genesis;
    const relinked: Doc[] = [];
    const originals: Doc[] = [];
    for (const [i, doc] of kept.entries()) {
      const { _id, outbox, hash: _hash, ...body } = doc;
      const next = { ...body, seq: i + 1, prevHash: prev } as Omit<EvidenceEvent, 'hash'>;
      const event = { ...next, hash: hashEvent(next) } as EvidenceEvent;
      prev = event.hash;
      if (event.seq !== doc.seq || event.hash !== doc.hash) {
        originals.push(doc);
        relinked.push({ _id, ...event, ...(outbox ? { outbox: { ...outbox, row: toMartRow(event) } } : {}) });
      }
    }
    const check = verifyChain(kept.map((doc, i) => relinked.find(r => r._id === doc._id) as EvidenceEvent ?? doc).map(e => { const { _id, outbox, ...event } = e as Doc; return event as EvidenceEvent; }));
    if (!check.ok) throw new Error('Evidence chain would not verify (' + check.reason + ' at ' + check.brokenAt + '). Nothing changed.');
    await db.collection('staff_evidence').deleteMany({ _id: { $in: ids(gone) } });
    for (const doc of relinked) await db.collection('staff_evidence').replaceOne({ _id: doc._id }, doc, {});
    if (originals.length) backup.replaced.staff_evidence = originals;
    report.evidence = { removed: gone.length, relinked: relinked.length };
    report.removed.staff_evidence = gone.length;
  }
  // 3. People: temple-only accounts go; Ministry people keep only their Ministry assignments.
  if (removedAccounts.length) {
    backup.removed.staff_accounts = removedAccounts;
    await db.collection('staff_accounts').deleteMany({ _id: { $in: ids(removedAccounts) } });
    report.accountsRemoved = removedAccounts.map(a => a.id ?? a.personId ?? '').filter(Boolean);
    report.enrollments = removedAccounts.map(a => a.enrollment).filter((e): e is string => typeof e === 'string' && e.length > 0);
    report.removed.staff_accounts = removedAccounts.length;
  }
  if (trimmed.length) {
    backup.replaced.staff_accounts = trimmed.map(t => t.original);
    for (const t of trimmed) await db.collection('staff_accounts').replaceOne({ _id: t.original._id }, t.next, {});
    report.accountsTrimmed = trimmed.map(t => t.original.id ?? t.original.personId ?? '').filter(Boolean);
  }
  // 4. Stored images and documents that only the removed records pointed to.
  if (options.objects) for (const key of keys) {
    try { if (await options.objects.exists(key)) { await options.objects.delete(key); report.objectsDeleted.push(key); } } catch { /* best effort: the record is already gone */ }
  }
  return { backup, report };
}

// Put a backup back: every removed record is inserted again and every changed record is replaced by its original.
export async function restoreTemples(db: Dbish, backup: Backup): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const [name, docs] of [...Object.entries(backup.replaced), ...Object.entries(backup.removed)]) {
    if (!docs.length) continue;
    await db.collection(name).deleteMany({ _id: { $in: ids(docs) } });
    await db.collection(name).insertMany(docs);
    counts[name] = (counts[name] ?? 0) + docs.length;
  }
  return counts;
}
