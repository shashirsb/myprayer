// Discards the disposable Phase 1 scenario (journey3): the disposable temples and their records, their Executive Officer account, issued
// documents and the registry counter, so the golden environment again holds exactly one temple. It refuses to run against anything but
// the isolated Red Team database on port 27117, and only touches ids that start with kar-tm9997 or kar-tm9998. The audit trail is append-only
// and is kept: it still records what the scenario did.
import { MongoClient } from 'mongodb';
const confirm = process.argv.includes('--confirm-red-team-local');
const phase2 = process.argv.includes('--phase2');
const phase4 = process.argv.includes('--phase4');
const phase3 = process.argv.includes('--phase3') || phase4;
const DISP = phase4 ? ['kar-tm999807', 'kar-tm999808', 'kar-tm999809'] : ['kar-tm999806']; const DISPRE = phase4 ? /^syn-(iso|gov)-/ : /^syn-six-/;
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true');
const db = client.db('myprayer_local_redteam');
if (!confirm || db.databaseName !== 'myprayer_local_redteam') { console.error('Refusing: pass --confirm-red-team-local (isolated Red Team stack only).'); process.exit(2); }
if (phase3) {
  // Phase 3 (E-ticketing): disposable Temple Six (kar-tm999806): its people (syn-six-*), their credentials and limits, and every record of that temple except the append-only
  // audit trail. The golden temple is never touched.
  const gone = {}; const six = DISPRE;
  for (const [coll, filter] of [['staff_accounts', { id: six }], ['staff_credentials', { login: six }], ['staff_auth_limits', { _id: DISPRE }], ['temple_registry', { id: { $in: DISP } }]]) gone[coll] = (await db.collection(coll).deleteMany(filter).catch(() => ({ deletedCount: 0 }))).deletedCount;
  for (const n of (await db.listCollections().toArray()).map(x => x.name)) {
    if (/evidence|audit|event|outbox|^system\./i.test(n) || n === 'staff_accounts' || n === 'temple_registry') continue;
    const c = (await db.collection(n).deleteMany({ $or: [{ institution: { $in: DISP } }, { templeId: { $in: DISP } }, { subjectAccountId: six }, { requestedBy: six }, { personId: six }] }).catch(() => ({ deletedCount: 0 }))).deletedCount;
    if (c) gone[n] = c;
  }
  for (const n of (await db.listCollections().toArray()).map(x => x.name).filter(x => /counter/.test(x) && !/registry/.test(x))) { const c = (await db.collection(n).deleteMany({ _id: { $regex: '^(' + DISP.join('|') + ')\\|' } }).catch(() => ({ deletedCount: 0 }))).deletedCount; if (c) gone[n] = c; }
  const left = await db.collection('temple_registry').countDocuments(); await db.collection('temple_registry_counters').updateMany({ seq: { $gt: left } }, { $set: { seq: left } });
  console.log(JSON.stringify({ discarded: gone, templesLeft: left })); await client.close(); process.exit(0);
}
if (phase2) {
  // Phase 2 (journey5): the throwaway worker and its requests. Only the exact login syn-test-leaver; the audit trail is kept.
  const gone = {};
  for (const [coll, filter] of [['staff_accounts', { id: 'syn-test-leaver' }], ['staff_credentials', { login: 'syn-test-leaver' }], ['staff_auth_limits', { _id: /syn-test-leaver/ }]]) gone[coll] = (await db.collection(coll).deleteMany(filter).catch(() => ({ deletedCount: 0 }))).deletedCount;
  for (const n of (await db.listCollections().toArray()).map(x => x.name).filter(x => /roster|request/.test(x) && !/registry/.test(x))) gone[n] = (await db.collection(n).deleteMany({ $or: [{ subject: 'syn-test-leaver' }, { 'subject.accountId': 'syn-test-leaver' }, { personId: 'syn-test-leaver' }, { accountId: 'syn-test-leaver' }] })).deletedCount;
  console.log(JSON.stringify({ discarded: gone })); await client.close(); process.exit(0);
}
const ids = (await db.collection('temple_registry').find({ id: /^kar-tm999[78]/ }, { projection: { id: 1 } }).toArray()).map(t => t.id);
const logins = ['syn-xfer-eo-a', 'syn-xfer-eo-b', 'syn-xfer-w1', 'syn-xfer-w2', 'syn-xfer-w3', ...Array.from({ length: 45 }, (_, i) => 'syn-rep-p' + String(i + 1).padStart(2, '0')), 'syn-rep-eo', 'syn-disposable-eo', 'syn-lifecycle-eo-a', 'syn-lifecycle-eo-b', 'syn-lifecycle-admin', 'syn-lifecycle-worker', 'syn-lifecycle-pending', 'syn-deleg-eo', 'syn-deleg-admin', 'syn-deleg-acting', 'syn-deleg-pend1', 'syn-deleg-pend2', 'syn-deleg-pend3', 'syn-multi-eo', 'syn-multi-eo-five', 'syn-multi-worker', 'syn-multi-wrong'];
const r = {
  temples: (await db.collection('temple_registry').deleteMany({ id: { $in: ids } })).deletedCount,
  changes: (await db.collection('temple_registry_changes').deleteMany({ templeId: { $in: ids } })).deletedCount,
  documents: (await db.collection('registry_documents').deleteMany({ templeId: { $in: ids } })).deletedCount,
  requests: (await db.collection('staff_roster_requests').deleteMany({ $or: [{ subjectAccountId: { $in: logins } }, { institution: { $in: ids } }] }).catch(() => ({ deletedCount: 0 }))).deletedCount,
  transfers: (await db.collection('staff_transfers').deleteMany({ $or: [{ fromInstitution: { $in: ids } }, { toInstitution: { $in: ids } }] }).catch(() => ({ deletedCount: 0 }))).deletedCount,
  accounts: (await db.collection('staff_accounts').deleteMany({ id: { $in: logins } })).deletedCount,
  credentials: (await db.collection('staff_credentials').deleteMany({ login: { $in: logins } }).catch(() => ({ deletedCount: 0 }))).deletedCount,
  limits: (await db.collection('staff_auth_limits').deleteMany({ _id: { $regex: 'syn-lifecycle|syn-disposable' } }).catch(() => ({ deletedCount: 0 }))).deletedCount,
};
const left = await db.collection('temple_registry').countDocuments();
await db.collection('temple_registry_counters').updateMany({ seq: { $gt: left } }, { $set: { seq: left } });
const counters = await db.collection('temple_registry_counters').find().toArray();
console.log(JSON.stringify({ discarded: r, templesLeft: left, counters }));
await client.close();
