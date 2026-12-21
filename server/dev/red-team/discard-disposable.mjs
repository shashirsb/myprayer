// Discards the disposable Phase 1 scenario (journey3): the disposable temples and their records, their Executive Officer account, issued
// documents and the registry counter, so the golden environment again holds exactly one temple. It refuses to run against anything but
// the isolated Red Team database on port 27117, and only touches ids that start with kar-tm9997 or kar-tm9998. The audit trail is append-only
// and is kept: it still records what the scenario did.
import { MongoClient } from 'mongodb';
const confirm = process.argv.includes('--confirm-red-team-local');
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true');
const db = client.db('myprayer_local_redteam');
if (!confirm || db.databaseName !== 'myprayer_local_redteam') { console.error('Refusing: pass --confirm-red-team-local (isolated Red Team stack only).'); process.exit(2); }
const ids = (await db.collection('temple_registry').find({ id: /^kar-tm999[78]/ }, { projection: { id: 1 } }).toArray()).map(t => t.id);
const logins = ['syn-disposable-eo'];
const r = {
  temples: (await db.collection('temple_registry').deleteMany({ id: { $in: ids } })).deletedCount,
  changes: (await db.collection('temple_registry_changes').deleteMany({ templeId: { $in: ids } })).deletedCount,
  documents: (await db.collection('registry_documents').deleteMany({ templeId: { $in: ids } })).deletedCount,
  accounts: (await db.collection('staff_accounts').deleteMany({ id: { $in: logins } })).deletedCount,
};
const left = await db.collection('temple_registry').countDocuments();
await db.collection('temple_registry_counters').updateMany({ seq: { $gt: left } }, { $set: { seq: left } });
const counters = await db.collection('temple_registry_counters').find().toArray();
console.log(JSON.stringify({ discarded: r, templesLeft: left, counters }));
await client.close();
