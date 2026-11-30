import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { approvalPhrase, archivePrefix, configProblems, execute, looksSynthetic, plan, scan, verify } from '../src/fixture.ts';
import { buildEvent, genesis, memoryEvidence, verifyChain } from '../src/evidence.ts';
import type { EvidenceEvent, EvidenceInput } from '../src/evidence.ts';
import { buildRoster } from '../dev/roster.ts';
import { seedSynthetic, writeCredentialsFile } from '../dev/seed.ts';
import { fakeDb } from './fake-db.ts';

const hash = async (p: string) => 'h' + p.length;
async function fixtureStore(opts: { realAccount?: boolean } = {}) {
  const db = fakeDb();
  const seeded = await seedSynthetic(db, { hash });
  const roster = buildRoster();
  await db.collection('staff_accounts').replaceOne({ id: 'development-tester' }, roster.superUser as never, { upsert: true });
  await db.collection('staff_credentials').replaceOne({ login: 'tester' }, { accountId: 'development-tester', login: 'tester', passwordHash: 'x', demoOtpPhone: 'demo-000001', synthetic: true, fixtureId: 'myprayer-synthetic-v1' }, { upsert: true });
  await db.collection('staff_sessions').insertMany([{ key: 'k1', accountId: 'development-tester' }, { key: 'k2', accountId: 'syn-cashier' }]);
  await db.collection('staff_sign_in_attempts').insertMany([{ key: 'a1', accountId: 'syn-cashier' }]);
  await db.collection('staff_demo_otp').insertMany([{ id: 'o1', accountId: 'development-tester' }]);
  await db.collection('staff_auth_limits').insertMany([{ _id: 'abc:1', count: 2 }]);
  await db.collection('staff_access_events').insertMany([{ attemptId: 'x', event: 'session', actor: 'syn-cashier' }]);
  const events: EvidenceEvent[] = [];
  for (let i = 0; i < 4; i++) events.push(buildEvent({ actor: 'development-tester', action: 'authorize:ticket.issue', outcome: 'allowed', policyVersion: 'p', at: new Date(), role: 'cashier' } as EvidenceInput, i + 1, events.at(-1)?.hash ?? genesis));
  await db.collection('staff_evidence').insertMany(events.map(e => ({ ...e, outbox: { status: 'sent', attempts: 1, row: {} } })));
  await db.collection('unrelated_business').insertMany([{ id: 'receipt-1', amount: 100 }]);
  if (opts.realAccount) await db.collection('staff_accounts').insertMany([{ id: 'p-123', personId: 'p-123', enabled: true, assignments: [] }]);
  return { db, seeded, events };
}
const db = (s: Awaited<ReturnType<typeof fixtureStore>>) => s.db;
const phrase = approvalPhrase('ci_cutover');
const opts = (extra = {}) => ({ database: 'ci_cutover', approval: phrase, inPlace: true, ...extra });

test('plan reports what exists and whether in-place cutover is allowed, without changing anything', async () => {
  const s = await fixtureStore(); const before = JSON.stringify([...s.db.data]);
  const p = await plan(db(s), 'ci_cutover');
  assert.equal(p.nonSyntheticAccounts, 0); assert.equal(p.inPlaceAllowed, true); assert.ok(p.syntheticAccounts > 50); assert.equal(p.evidenceEvents, 4);
  assert.equal(JSON.stringify([...s.db.data]), before);
  const real = await fixtureStore({ realAccount: true });
  assert.equal((await plan(db(real), 'ci_cutover')).inPlaceAllowed, false);
});

test('execute refuses without the exact approval, without --in-place, or when real accounts exist; nothing changes', async () => {
  for (const [name, o, store] of [
    ['no approval', opts({ approval: '' }), await fixtureStore()],
    ['wrong database approval', opts({ approval: approvalPhrase('production') }), await fixtureStore()],
    ['not in place', opts({ inPlace: false }), await fixtureStore()],
    ['real account present', opts(), await fixtureStore({ realAccount: true })],
  ] as const) {
    const before = JSON.stringify([...store.db.data]);
    await assert.rejects(execute(db(store), o as never), /approval_missing_or_wrong|in_place_flag_required|non_synthetic_accounts_present/, name);
    assert.equal(JSON.stringify([...store.db.data]), before, name);
  }
});

test('execute revokes, archives evidence, removes synthetic data and leaves zero synthetic accounts, records or flags', async () => {
  const s = await fixtureStore();
  const dir = await mkdtemp(join(tmpdir(), 'cut-')); const credentialsFile = join(dir, 'credentials.json');
  await writeCredentialsFile(credentialsFile, { 'syn-cashier': 'never-logged' });
  assert.equal(((await stat(credentialsFile)).mode & 0o777).toString(8), '600');
  assert.deepEqual(Object.keys(await verify(db(s))).includes('flagged'), true);
  assert.equal((await verify(db(s))).clean, false);
  const anchors: EvidenceInput[] = [];
  const result = await execute(db(s), opts({ envText: 'MYPRAYER_ENVIRONMENT=production\nNODE_ENV=production\n', removeFiles: [async () => { await (await import('node:fs/promises')).rm(credentialsFile, { force: true }); }], anchor: async (i: EvidenceInput) => { anchors.push(i); } }));
  assert.equal(result.clean, true); assert.deepEqual(result.flagged, {}); assert.deepEqual(await scan(db(s)), {});
  for (const name of ['staff_accounts', 'staff_credentials', 'staff_sessions', 'staff_sign_in_attempts', 'staff_demo_otp', 'ministry_temple_summary', 'staff_auth_limits', 'staff_evidence', 'staff_access_events']) {
    assert.equal((await s.db.collection(name).find({}).toArray()).length, 0, name);
  }
  // Test evidence is retained in isolated archive collections with its chain intact; nothing else was touched.
  const archived = (await s.db.collection(archivePrefix + 'staff_evidence').find({}).toArray()).map(({ _id, outbox, ...e }) => e as unknown as EvidenceEvent);
  assert.equal(archived.length, 4); assert.deepEqual(verifyChain(archived), { ok: true });
  assert.equal((await s.db.collection(archivePrefix + 'staff_access_events').find({}).toArray()).length, 1);
  assert.deepEqual((await s.db.collection('unrelated_business').find({}).toArray()).map(d => d.id), ['receipt-1']);
  assert.equal(anchors.length, 1); assert.equal(anchors[0].detail?.archivedEvents, 4); assert.equal(anchors[0].detail?.archivedHead, s.events[3].hash);
  await assert.rejects(stat(credentialsFile), /ENOENT/);
  // Repeating is safe and still clean; archive is not re-scanned as synthetic leftovers.
  assert.equal((await execute(db(s), opts())).clean, true);
});

test('verify catches stragglers of every kind and unsafe configuration', async () => {
  for (const straggler of [{ id: 'x', fixtureId: 'myprayer-synthetic-v1' }, { id: 'y', developmentTester: true }, { id: 'z', login: 'a', demoOtpPhone: 'demo-000001' },
    { id: 'syn-anything' }, { id: 'n', assignments: [{ institution: 'syn-temple-a' }] }, { id: 'w', synthetic: true }]) {
    const s = await fixtureStore(); await execute(db(s), opts());
    await s.db.collection('staff_accounts').insertMany([straggler]);
    const r = await verify(db(s)); assert.equal(r.clean, false, JSON.stringify(straggler)); assert.equal(r.flagged.staff_accounts, 1);
  }
  assert.deepEqual(configProblems('MYPRAYER_ENVIRONMENT=production\nMYPRAYER_FULL_AUTH=enabled\n'), []);
  assert.equal(configProblems('MYPRAYER_DEV_SHARED_LOGIN=enabled\nMYPRAYER_DEMO_MODE=local\nMYPRAYER_ENVIRONMENT=development\n').length, 3);
  assert.equal(configProblems('# MYPRAYER_DEV_SHARED_LOGIN=enabled\n').length, 0);
  assert.equal(looksSynthetic({ id: 'real-person', login: 'asha.k' }), false);
  const s = await fixtureStore(); const r = await execute(db(s), opts({ envText: 'MYPRAYER_DEV_SHARED_LOGIN=enabled' }));
  assert.equal(r.clean, false); assert.deepEqual(r.configProblems, ['MYPRAYER_DEV_SHARED_LOGIN is set']);
});

test('an invalid evidence chain is never archived or deleted', async () => {
  const s = await fixtureStore();
  const list = s.db.data.get('staff_evidence')!; list[2].outcome = 'denied';          // tampered after the fact
  await assert.rejects(execute(db(s), opts()), /evidence_chain_invalid_not_archived/);
  assert.equal(s.db.data.get('staff_evidence')!.length, 4);
  assert.equal((s.db.data.get(archivePrefix + 'staff_evidence') ?? []).length, 0);
});

test('credentials and fixture flags stay out of production bundles, config and audit trails', async () => {
  const read = (p: string) => readFile(new URL(p, import.meta.url), 'utf8');
  const [docker, ignore, git, main, workflow, compose] = await Promise.all([read('../Dockerfile'), read('../.dockerignore'), read('../../.gitignore'), read('../src/main.ts'),
    read('../../.github/workflows/backend-release.yml').catch(() => ''), read('../../deploy/wave2/compose.yaml')]);
  assert.match(ignore, /^dev\/$/m); assert.match(ignore, /^\.synthetic\/$/m); assert.match(git, /^\.synthetic\/$/m);
  assert.doesNotMatch(docker, /COPY\s+dev|synthetic/i);
  assert.doesNotMatch(main + workflow + compose, /dev\/roster|dev\/seed|syn-|SYNTHETIC_CREDENTIALS/);
  const src = (await import('node:fs/promises')).readdir(new URL('../src/', import.meta.url));
  for (const file of await src) assert.doesNotMatch(await read('../src/' + file), /from '\.\.\/dev\/|from '\.\/dev\//, file);
  // A synthetic run leaves no password in its evidence.
  const log = memoryEvidence();
  await log.append({ actor: 'development-tester', action: 'dev_shortcut', outcome: 'allowed', policyVersion: 'p', at: new Date(), detail: { syntheticActor: true } });
  assert.ok(!JSON.stringify(log.events).match(/passw|hash:/i));
  await writeFile(join(await mkdtemp(join(tmpdir(), 'x-')), 'f'), 'x');
});
