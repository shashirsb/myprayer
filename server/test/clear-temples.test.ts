import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeDb } from './fake-db.ts';
import { clearTemples, restoreTemples } from '../dev/clear-temples.ts';
import { genesis, hashEvent, verifyChain } from '../src/evidence.ts';
import type { EvidenceEvent } from '../src/evidence.ts';

function seed() {
  const db = fakeDb();
  const temples = [
    { id: 'syn-temple-a', registryCode: 'TR-SYN-STATE-000001', name: 'Nanjungudu Temple', synthetic: true },
    { id: 'syn-temple-b', registryCode: 'TR-SYN-STATE-000002', name: 'Kabballamma Temple', synthetic: true },
  ];
  const chain: EvidenceEvent[] = [];
  let prev = genesis;
  for (const [i, input] of [
    { action: 'registry.temple.create', actor: 'syn-kar-ops', institution: 'syn-state', temple: 'syn-temple-a' },
    { action: 'policy.approve', actor: 'syn-kar-lalitha', institution: 'syn-state' },
    { action: 'ticket.issue', actor: 'syn-nan-deepa', institution: 'syn-temple-a' },
    { action: 'catalogue.publish', actor: 'syn-kar-ops', institution: 'syn-state' },
  ].entries()) {
    const body = { ...input, at: '2026-12-01T00:00:0' + i + 'Z', id: 'evt-' + i, seq: i + 1, prevHash: prev } as Omit<EvidenceEvent, 'hash'>;
    const event = { ...body, hash: hashEvent(body) } as EvidenceEvent;
    prev = event.hash;
    chain.push(event);
  }
  const rows: Record<string, object[]> = {
    temple_registry: temples,
    staff_accounts: [
      { id: 'syn-kar-ops', personId: 'syn-kar-ops', synthetic: true, enrollment: null, assignments: [{ institution: 'syn-state', role: 'registry-operator' }] },
      { id: 'syn-kar-lalitha', personId: 'syn-kar-lalitha', synthetic: true, enrollment: null, assignments: [{ institution: 'syn-state', role: 'registry-approver' }, { institution: 'syn-temple-a', role: 'auditor' }] },
      { id: 'syn-nan-deepa', personId: 'syn-nan-deepa', staffLogin: 'syn-nan-deepa', synthetic: true, enrollment: 'nan-0123', assignments: [{ institution: 'syn-temple-a', role: 'cashier' }] },
      { id: 'syn-kab-ravi', personId: 'syn-kab-ravi', synthetic: true, enrollment: null, assignments: [{ institution: 'syn-temple-b', role: 'executive-officer' }] },
      { id: 'demo-account', personId: 'development-tester', developmentTester: true, assignments: [{ institution: 'syn-temple-a', role: 'cashier' }, { institution: 'syn-state', role: 'registry-operator' }] },
    ],
    staff_credentials: [{ login: 'syn-nan-deepa', accountId: 'syn-nan-deepa', synthetic: true }, { login: 'syn-kar-ops', accountId: 'syn-kar-ops', synthetic: true }],
    staff_sessions: [{ key: 's1', accountId: 'syn-nan-deepa' }, { key: 's2', accountId: 'syn-kar-ops' }],
    ministry_temple_summary: temples.map(t => ({ id: t.id, institution: t.id, name: t.name, synthetic: true })),
    ticketing_definitions: [{ id: 'def-1', stateScope: 'syn-state', title: 'Darshan', synthetic: true }],
    ticketing_items: [{ id: 'item-1', institution: 'syn-temple-a', synthetic: true, image: { key: 'images/item-1-cover' } }],
    policy_versions: [{ id: 'p1', institution: 'syn-state', synthetic: true }, { id: 'p2', institution: 'syn-temple-b', synthetic: true }],
    temple_registry_counters: [{ _id: 'syn-state', seq: 2 }],
    staff_evidence: chain.map(e => ({ ...e, outbox: { status: 'sent', attempts: 1, row: {} } })),
  };
  return { db, rows, chain };
}
async function load(db: ReturnType<typeof fakeDb>, rows: Record<string, object[]>) {
  for (const [name, docs] of Object.entries(rows)) await db.collection(name).insertMany(docs as never);
}
const snapshot = (db: ReturnType<typeof fakeDb>) =>
  JSON.stringify([...db.data.entries()].map(([k, v]) => [k, v.map(d => ({ ...d })).sort((a, b) => String(a._id).localeCompare(String(b._id)))]).sort());

test('clearTemples removes temple records and people, keeps the Ministry, re-links evidence, and the backup restores exactly', async () => {
  const { db, rows } = seed();
  await load(db, rows);
  const before = snapshot(db);
  const deleted: string[] = [];
  const objects = { exists: async (key: string) => key === 'images/item-1-cover', delete: async (key: string) => { deleted.push(key); } };
  const { backup, report } = await clearTemples(db, { objects });
  const all = (name: string) => db.data.get(name) ?? [];
  assert.deepEqual(all('temple_registry'), []);
  assert.deepEqual(all('ministry_temple_summary'), []);
  assert.deepEqual(all('staff_accounts').map(a => a.id).sort(), ['demo-account', 'syn-kar-lalitha', 'syn-kar-ops']);
  assert.deepEqual((all('staff_accounts').find(a => a.id === 'syn-kar-lalitha') as { assignments: object[] }).assignments, [{ institution: 'syn-state', role: 'registry-approver' }]);
  assert.deepEqual((all('staff_accounts').find(a => a.id === 'demo-account') as { assignments: object[] }).assignments, [{ institution: 'syn-state', role: 'registry-operator' }]);
  assert.deepEqual(all('staff_credentials').map(c => c.login), ['syn-kar-ops']);
  assert.deepEqual(all('staff_sessions').map(s => s.key), ['s2']);
  assert.equal(all('ticketing_definitions').length, 1, 'statewide definitions stay');
  assert.deepEqual(all('policy_versions').map(p => p.id), ['p1']);
  assert.deepEqual(all('temple_registry_counters'), [{ _id: 'syn-state', seq: 2 }]);
  const events = all('staff_evidence').map(e => { const { _id, outbox, ...event } = e; return event as EvidenceEvent; }).sort((a, b) => a.seq - b.seq);
  assert.deepEqual(events.map(e => e.action), ['policy.approve', 'catalogue.publish']);
  assert.deepEqual(verifyChain(events), { ok: true });
  assert.deepEqual(report.accountsRemoved.sort(), ['syn-kab-ravi', 'syn-nan-deepa']);
  assert.deepEqual(report.accountsTrimmed.sort(), ['demo-account', 'syn-kar-lalitha']);
  assert.deepEqual(report.enrollments, ['nan-0123']);
  assert.deepEqual(report.objectsDeleted, ['images/item-1-cover']);
  assert.deepEqual(deleted, ['images/item-1-cover']);
  assert.equal(report.evidence.removed, 2);
  assert.deepEqual(report.temples.map(t => t.id), ['syn-temple-a', 'syn-temple-b']);
  const counts = await restoreTemples(db, JSON.parse(JSON.stringify(backup)));
  assert.ok(counts.staff_accounts >= 4 && counts.staff_evidence >= 2, JSON.stringify(counts));
  assert.equal(snapshot(db), before, 'restore puts every record back');
});

test('clearTemples refuses when a temple or an account is not a synthetic fixture, and changes nothing', async () => {
  const { db, rows } = seed();
  await load(db, { ...rows, temple_registry: [...rows.temple_registry, { id: 'real-temple', name: 'A real temple' }] });
  const before = snapshot(db);
  await assert.rejects(clearTemples(db), /real-temple is not a synthetic fixture/);
  assert.equal(snapshot(db), before);
  const other = seed();
  await load(other.db, { ...other.rows, staff_accounts: [...other.rows.staff_accounts, { id: 'someone', personId: 'someone', assignments: [] }] });
  await assert.rejects(clearTemples(other.db), /someone is not a synthetic fixture/);
});

test('clearTemples with no temples changes nothing', async () => {
  const { db, rows } = seed();
  const { temple_registry: _t, ministry_temple_summary: _m, ...ministryOnly } = rows;
  await load(db, { ...ministryOnly, staff_accounts: rows.staff_accounts.filter(a => (a as { id: string }).id.startsWith('syn-kar')) });
  const before = snapshot(db);
  const { report } = await clearTemples(db);
  assert.deepEqual(report.temples, []);
  assert.equal(snapshot(db), before);
});
