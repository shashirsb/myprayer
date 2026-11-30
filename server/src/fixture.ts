// Synthetic-data detection and the project-end cutover procedure. Lives in src/ so the production image can run `verify` and `execute`.
// It deletes only data it can prove is synthetic, never touches other collections, and archives (never deletes) synthetic audit evidence.
import { verifyChain } from './evidence.ts';
import type { EvidenceEvent, EvidenceInput } from './evidence.ts';

export type Doc = Record<string, unknown> & { _id?: unknown };
export interface Coll {
  find(filter: object): { toArray(): Promise<Doc[]> };
  insertMany(docs: Doc[]): Promise<unknown>;
  deleteMany(filter: object): Promise<{ deletedCount?: number }>;
  updateMany(filter: object, update: object): Promise<unknown>;
  replaceOne(filter: object, doc: Doc, options: object): Promise<unknown>;
}
export interface Dbish { names(): Promise<string[]>; collection(name: string): Coll }

// Adapter for the MongoDB driver's Db.
export function mongoDbish(db: { listCollections(f: object, o: object): { toArray(): Promise<{ name: string }[]> }; collection(n: string): unknown }): Dbish {
  return { names: async () => (await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name), collection: n => db.collection(n) as Coll };
}

export const archivePrefix = 'synthetic_archive_';
const sensitiveStrings = /^(syn-|development-tester$|demo-operator$|tester$)/i;
const flagKeys = ['synthetic', 'fixtureId', 'developmentTester', 'demoOtpPhone'];
// True if the document, at any depth, carries a fixture flag or an identifier in the synthetic namespace.
export function looksSynthetic(value: unknown, depth = 0): boolean {
  if (depth > 8) return false;
  if (typeof value === 'string') return sensitiveStrings.test(value);
  if (Array.isArray(value)) return value.some(item => looksSynthetic(item, depth + 1));
  if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (flagKeys.includes(key) && item !== false && item !== undefined && item !== null) return true;
      if (looksSynthetic(item, depth + 1)) return true;
    }
  }
  return false;
}

const sessionish = ['staff_sessions', 'staff_sign_in_attempts', 'staff_demo_otp'];
const evidenceish = ['staff_evidence', 'staff_access_events'];
const isArchive = (name: string) => name.startsWith(archivePrefix);

export async function scan(db: Dbish) {
  const found: Record<string, number> = {};
  for (const name of await db.names()) {
    if (isArchive(name) || name.startsWith('system.')) continue;
    const docs = await db.collection(name).find({}).toArray();
    const count = docs.filter(doc => looksSynthetic(doc)).length;
    if (count) found[name] = count;
  }
  return found;
}
// Env-file text (KEY=VALUE lines) must not carry any fixture or shortcut flag when cutting over.
export function configProblems(envText: string): string[] {
  const env = Object.fromEntries(envText.split('\n').map(line => line.trim()).filter(line => line && !line.startsWith('#') && line.includes('=')).map(line => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
  const problems: string[] = [];
  for (const name of ['MYPRAYER_DEV_SHARED_LOGIN', 'MYPRAYER_DEMO_MODE', 'CLICKHOUSE_ALLOW_INSECURE_HTTP', 'DEMO_PASSWORD']) if (env[name]) problems.push(name + ' is set');
  if (env.MYPRAYER_ENVIRONMENT === 'development') problems.push('MYPRAYER_ENVIRONMENT is development');
  if (env.NODE_ENV === 'development') problems.push('NODE_ENV is development');
  return problems;
}

export type CutoverOptions = { database: string; approval: string; inPlace: boolean; envText?: string; removeFiles?: (() => Promise<void>)[]; anchor?: (input: EvidenceInput) => Promise<unknown>; now?: () => Date };
export const approvalPhrase = (database: string) => 'I approve synthetic cutover of ' + database;

export async function plan(db: Dbish, database: string) {
  const accounts = await db.collection('staff_accounts').find({}).toArray();
  const synthetic = accounts.filter(a => looksSynthetic(a));
  const real = accounts.length - synthetic.length;
  const remaining = await scan(db);
  const evidence = (await db.names()).includes('staff_evidence') ? await db.collection('staff_evidence').find({}).toArray() : [];
  return { database, accounts: accounts.length, syntheticAccounts: synthetic.length, nonSyntheticAccounts: real, flagged: remaining,
    evidenceEvents: evidence.length, inPlaceAllowed: real === 0,
    note: real === 0 ? 'Every account is synthetic: in-place cutover is possible on a disposable store. A clean production store is still preferred.'
      : 'Non-synthetic accounts exist: in-place cleanup is refused. Cut over to a clean production store instead.' };
}

export async function verify(db: Dbish, envText?: string) {
  const flagged = await scan(db);
  const problems = envText === undefined ? [] : configProblems(envText);
  return { clean: Object.keys(flagged).length === 0 && problems.length === 0, flagged, configProblems: problems };
}

export async function execute(db: Dbish, opts: CutoverOptions) {
  if (opts.approval !== approvalPhrase(opts.database)) throw new Error('approval_missing_or_wrong');
  if (!opts.inPlace) throw new Error('in_place_flag_required');
  const names = await db.names();
  const p = await plan(db, opts.database);
  if (!p.inPlaceAllowed) throw new Error('non_synthetic_accounts_present');
  // Evidence from real activity must never be moved: every account is synthetic, so all existing evidence is test evidence by construction.
  const archived: Record<string, number> = {};
  const revoke = async () => {
    if (names.includes('staff_accounts')) await db.collection('staff_accounts').updateMany({}, { $set: { enabled: false } });
    for (const name of sessionish) if (names.includes(name)) {
      const docs = await db.collection(name).find({}).toArray();
      if (docs.length) await db.collection(name).deleteMany({ _id: { $in: docs.map(d => d._id) } });
    }
  };
  await revoke();
  let head: string | null = null;
  for (const name of evidenceish) {
    if (!names.includes(name)) continue;
    const docs = await db.collection(name).find({}).toArray();
    if (name === 'staff_evidence') {
      const events = docs.map(({ _id, outbox: _o, ...rest }) => rest as unknown as EvidenceEvent).sort((a, b) => a.seq - b.seq);
      if (!verifyChain(events).ok) throw new Error('evidence_chain_invalid_not_archived');
      head = events.at(-1)?.hash ?? null;
    }
    if (docs.length) {
      await db.collection(archivePrefix + name).insertMany(docs.map(d => ({ ...d })));
      const copied = (await db.collection(archivePrefix + name).find({}).toArray()).length;
      if (copied < docs.length) throw new Error('archive_incomplete_nothing_deleted');
      await db.collection(name).deleteMany({ _id: { $in: docs.map(d => d._id) } });
    }
    archived[name] = docs.length;
  }
  for (const name of names) {
    if (isArchive(name) || name.startsWith('system.') || evidenceish.includes(name) || sessionish.includes(name)) continue;
    const docs = await db.collection(name).find({}).toArray();
    const mine = docs.filter(d => looksSynthetic(d));
    if (name === 'staff_auth_limits') { if (docs.length) await db.collection(name).deleteMany({ _id: { $in: docs.map(d => d._id) } }); continue; }
    if (mine.length) await db.collection(name).deleteMany({ _id: { $in: mine.map(d => d._id) } });
  }
  for (const remove of opts.removeFiles ?? []) await remove();
  const after = await verify(db, opts.envText);
  // The live chain restarts empty; its first event anchors to the archived head so the break is explicit and checkable.
  if (after.clean && opts.anchor) await opts.anchor({
    actor: 'cutover-procedure', actorType: 'service', action: 'cutover.synthetic_removed', outcome: 'allowed', policyVersion: 'cutover-v1', at: (opts.now ?? (() => new Date()))(),
    record: 'archive:' + archivePrefix + 'staff_evidence', detail: { archivedEvents: archived.staff_evidence ?? 0, archivedAccessEvents: archived.staff_access_events ?? 0, archivedHead: head ?? 'none' },
  });
  return { archived, ...after };
}
