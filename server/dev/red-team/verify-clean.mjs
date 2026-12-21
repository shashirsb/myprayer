// Red Team Phase 0 acceptance counts straight from the isolated database (127.0.0.1:27117, myprayer_local_redteam). Exits 1 unless the
// environment is exactly: 1 account, 1 Ministry officer (the Golden DC), no other people, no temples, no operational data, the seed audit event first.
// Usage: node dev/red-team/verify-clean.mjs [--fresh | --phase1]   (--fresh also requires that nobody has signed in yet: seed event is the only evidence event)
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
const templesNow = await db.collection('temple_registry').find({}).toArray();
await client.close();
const fresh = process.argv.includes('--fresh');
// --phase1: the Phase 1 acceptance counts (after onboarding): 1 temple, 1 DC, 1 EO, no administrators, no workers, no module enabled.
if (process.argv.includes('--phase1')) {
  const temple = templesNow;
  const phase1 = { temples: temple.length, dc: result.ministryOfficers, eo: result.executiveOfficers, administratorsAndWorkers: result.otherStaff - result.executiveOfficers,
    modulesEnabled: temple.filter(t => !['not_requested', 'retired'].includes(t.ticketing?.state)).length, syntheticFlagOnAll: result.syntheticFlagOnAll, seedEventFirst: result.seedEventFirst };
  const ok1 = phase1.temples === 1 && phase1.dc === 1 && phase1.eo === 1 && phase1.administratorsAndWorkers === 0 && phase1.modulesEnabled === 0 && phase1.syntheticFlagOnAll && phase1.seedEventFirst;
  console.log(JSON.stringify({ ok: ok1, ...phase1, evidenceEvents: result.evidenceEvents })); process.exit(ok1 ? 0 : 1);
}
// --phase2: the Phase 2 acceptance counts: 1 temple, 1 DC, 1 EO, 1 administrator, 2 workers, no module enabled, nobody else.
if (process.argv.includes('--phase2')) {
  const admins = accounts.filter(a => a.assignments.some(s => /-administrator$/.test(s.role) && s.role !== 'executive-officer')).length;
  const eoIds = new Set(accounts.filter(a => a.assignments.some(s => s.role === 'executive-officer')).map(a => a.id));
  const workers = accounts.filter(a => !eoIds.has(a.id) && !a.assignments.every(s => ministryRoles.has(s.role)) && !a.assignments.some(s => /-administrator$/.test(s.role))).length;
  const p2 = { temples: templesNow.length, dc: result.ministryOfficers, eo: result.executiveOfficers, administrators: admins, workers, people: result.staffAccounts,
    modulesEnabled: templesNow.filter(t => !['not_requested', 'retired'].includes(t.ticketing?.state)).length, syntheticFlagOnAll: result.syntheticFlagOnAll, seedEventFirst: result.seedEventFirst };
  const okp2 = p2.temples === 1 && p2.dc === 1 && p2.eo === 1 && p2.administrators === 1 && p2.workers === 2 && p2.people === 5 && p2.modulesEnabled === 0 && p2.syntheticFlagOnAll && p2.seedEventFirst;
  console.log(JSON.stringify({ ok: okp2, ...p2, evidenceEvents: result.evidenceEvents })); process.exit(okp2 ? 0 : 1);
}
const ok = result.staffAccounts === 1 && result.ministryOfficers === 1 && result.executiveOfficers === 0 && result.otherStaff === 0 && result.temples === 0 &&
  result.templeSummaries === 0 && result.operationalRecords === 0 && result.syntheticFlagOnAll && result.seedEventFirst && (!fresh || result.evidenceEvents === 1);
console.log(JSON.stringify({ ok, ...result }));
process.exitCode = ok ? 0 : 1;
