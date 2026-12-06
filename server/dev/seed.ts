// Repeatable synthetic seed and safe reset. Development only. Never imported by the production entry point.
import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { hashStaffPassword } from '../src/credentials.ts';
import { looksSynthetic, mongoDbish } from '../src/fixture.ts';
import type { Dbish, Doc } from '../src/fixture.ts';
import { buildRoster } from './roster.ts';
import { fixtureTemples } from './registry.ts';

export const newPassword = () => randomBytes(18).toString('base64url');   // 24 characters; unique per persona

// Upserts by deterministic id, so repeating the seed never duplicates. Existing credentials are kept unless `rotate` is set.
export async function seedSynthetic(db: Dbish, options: { rotate?: boolean; hash?: (password: string) => Promise<string> } = {}) {
  const hash = options.hash ?? hashStaffPassword;
  const { personas, temples } = buildRoster();
  const existing = new Set((await db.collection('staff_credentials').find({}).toArray()).map(d => String(d.login)));
  const issued: Record<string, string> = {};
  for (const persona of personas) {
    await db.collection('staff_accounts').replaceOne({ id: persona.account.id }, persona.account as unknown as Doc, { upsert: true });
    if (options.rotate || !existing.has(persona.login)) {
      const password = newPassword();
      await db.collection('staff_credentials').replaceOne({ login: persona.login }, {
        accountId: persona.account.id, login: persona.login, passwordHash: await hash(password), synthetic: true, fixtureId: persona.account.fixtureId,
      }, { upsert: true });
      issued[persona.login] = password;
    }
  }
  for (const temple of temples) await db.collection('ministry_temple_summary').replaceOne({ id: temple.id, stateScope: temple.stateScope }, temple as unknown as Doc, { upsert: true });
  // Synthetic registry records (temple A in set-up, B and C disabled). Insert-only: a repeated seed never resets an approved change.
  const registered = new Set((await db.collection('temple_registry').find({}).toArray()).map(d => String(d.id)));
  let registry = 0;
  for (const record of fixtureTemples().filter(t => t.synthetic && !registered.has(t.id))) {
    await db.collection('temple_registry').replaceOne({ id: record.id }, record as unknown as Doc, { upsert: true });
    registry++;
  }
  return { personas: personas.length, temples: temples.length, registry, issued };
}

// Removes only documents that are provably synthetic. Evidence is never touched here.
export async function resetSynthetic(db: Dbish) {
  const names = await db.names();
  const accounts = names.includes('staff_accounts') ? (await db.collection('staff_accounts').find({}).toArray()).filter(d => looksSynthetic(d)) : [];
  const ids = new Set(accounts.map(a => String(a.id)));
  const removed: Record<string, number> = {};
  const drop = async (name: string, pick: (d: Doc) => boolean) => {
    if (!names.includes(name)) return;
    const docs = (await db.collection(name).find({}).toArray()).filter(pick);
    if (docs.length) await db.collection(name).deleteMany({ _id: { $in: docs.map(d => d._id) } });
    removed[name] = docs.length;
  };
  await drop('staff_sessions', d => ids.has(String(d.accountId)));
  await drop('staff_sign_in_attempts', d => ids.has(String(d.accountId)));
  await drop('staff_demo_otp', d => ids.has(String(d.accountId)));
  await drop('staff_credentials', d => ids.has(String(d.accountId)) || looksSynthetic(d));
  await drop('staff_accounts', d => looksSynthetic(d));
  await drop('ministry_temple_summary', d => looksSynthetic(d));
  await drop('temple_registry', d => looksSynthetic(d));
  await drop('temple_registry_changes', d => looksSynthetic(d));
  return removed;
}

export async function writeCredentialsFile(path: string, issued: Record<string, string>) {
  let current: Record<string, string> = {};
  try { current = JSON.parse(await readFile(path, 'utf8')) as Record<string, string>; } catch { /* first run */ }
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify({ ...current, ...issued }, null, 1), { mode: 0o600 });
  await chmod(path, 0o600);
}

if (import.meta.main) {
  const { MongoClient } = await import('mongodb');
  const refuse = (m: string) => { console.error('Refused: ' + m); process.exit(2); };
  if (process.env.MYPRAYER_ENVIRONMENT !== 'development' || process.env.NODE_ENV === 'production') refuse('development environment only');
  if (!process.env.MONGODB_URI || !process.env.MONGODB_DB) refuse('MONGODB_URI and MONGODB_DB required');
  const file = process.env.SYNTHETIC_CREDENTIALS_FILE ?? '.synthetic/credentials.json';
  const client = new MongoClient(process.env.MONGODB_URI!, { serverSelectionTimeoutMS: 8000 });
  try {
    await client.connect();
    const db = mongoDbish(client.db(process.env.MONGODB_DB!) as never);
    if (process.argv.includes('--reset')) console.log(JSON.stringify({ removed: await resetSynthetic(db) }));
    else {
      const result = await seedSynthetic(db, { rotate: process.argv.includes('--rotate') });
      await writeCredentialsFile(file, result.issued);
      // Counts and the file path only: never print credentials.
      console.log(JSON.stringify({ personas: result.personas, temples: result.temples, newCredentials: Object.keys(result.issued).length, credentialsFile: file }));
    }
  } catch { console.error('seed_failed'); process.exitCode = 1; } finally { await client.close(); }
}
