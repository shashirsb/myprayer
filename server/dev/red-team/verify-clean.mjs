// Red Team Phase 0 acceptance counts straight from the isolated database (127.0.0.1:27117, myprayer_local_redteam). Exits 1 unless the
// environment is exactly: 1 account, 1 Ministry officer (the Golden DC), no other people, no temples, no operational data, the seed audit event first.
// Usage: node dev/red-team/verify-clean.mjs [--fresh]   (--fresh also requires that nobody has signed in yet: seed event is the only evidence event)
import { MongoClient } from 'mongodb';
const client = await MongoClient.connect('mongodb://127.0.0.1:27117/?directConnection=true');
const db = client.db('myprayer_local_redteam');
const count = (c, f = {}) => db.collection(c).countDocuments(f);
const accounts = await db.collection('staff_accounts').find({}, { projection: { id: 1, 'assignments.role': 1, synthetic: 1 } }).toArray();
const ministryRoles = new Set(['deputy-commissioner']);
const names = (await db.listCollections().toArray()).map(c => c.name);
const operational = ['temple_registry', 'ministry_temple_summary', 'ticketing_counters', 'ticketing_printers', 'ticketing_offerings', 'ticketing_receipts', 'bookings', 'fund_donations', 'hospitality_rooms'];
const result = {
  staffAccounts: accounts.length, ministryOfficers: accounts.filter(a => a.assignments.some(s => ministryRoles.has(s.role))).length,
  executiveOfficers: accounts.filter(a => a.assignments.some(s => s.role === 'executive-officer')).length,
  otherStaff: accounts.filter(a => !a.assignments.every(s => ministryRoles.has(s.role))).length,
  temples: await count('temple_registry'), templeSummaries: await count('ministry_temple_summary'),
  operationalRecords: (await Promise.all(operational.filter(n => names.includes(n)).map(n => count(n)))).reduce((x, y) => x + y, 0),
  syntheticFlagOnAll: accounts.every(a => a.synthetic === true),
  seedEventFirst: (await db.collection('staff_evidence').find({}).sort({ seq: 1 }).limit(1).next())?.action === 'redteam.golden_dc.seeded',
  evidenceEvents: await count('staff_evidence'),
};
await client.close();
const fresh = process.argv.includes('--fresh');
const ok = result.staffAccounts === 1 && result.ministryOfficers === 1 && result.executiveOfficers === 0 && result.otherStaff === 0 && result.temples === 0 &&
  result.templeSummaries === 0 && result.operationalRecords === 0 && result.syntheticFlagOnAll && result.seedEventFirst && (!fresh || result.evidenceEvents === 1);
console.log(JSON.stringify({ ok, ...result }));
process.exitCode = ok ? 0 : 1;
