// Laptop stack only (2026-12-20, "EO approvals not visible"): the Executive Officer of an EO-final temple is the last approver, yet every synthetic
// authority instrument was written with a Rs 50,000 limit per decision. A Rs 1,00,000 monthly rent, a Rs 90,000 purchase or a Rs 60,000 refund then
// showed the EO no Approve button and no bell entry. New synthetic EO seats get the higher limit from dev/roster.ts (synthetic.eoFinalDecisionLimitMinor);
// this raises the limit on the EO seats already stored, on the instruments the seat already holds (same reference, same end date). Also drops the one-hiring-case tie of a one-line EO seat (see dev/roster.ts). Nothing is added or
// removed: no permission, no instrument, no person, no other role's limit. Dry run by default; `--apply` writes, backup first, and ends the person's
// sessions so they sign in again and pick up the new limit.
// Usage (inside the staff container): node dev/raise-eo-limit.ts [--apply] [--backup /tmp/eo-limit-backup.json]
import { writeFileSync } from 'node:fs';
import { MongoClient } from 'mongodb';
import type { Account } from '../src/access.ts';
import { synthetic } from './roster.ts';

const env = process.env;
const uri = 'mongodb://myprayer-laptop-mongo:27017/?directConnection=true';
if (env.MYPRAYER_ENVIRONMENT !== 'development' || env.NODE_ENV !== 'development' ||
    env.MONGODB_URI !== uri || env.MONGODB_DB !== 'myprayer_laptop' ||
    env.PORTAL_ORIGIN !== 'https://localhost:9443' || env.K_SERVICE || env.KUBERNETES_SERVICE_HOST) {
  throw Error('Requires the dedicated local development stack');
}
const apply = process.argv.includes('--apply');
const at = process.argv.indexOf('--backup');
const backup = at > 0 ? process.argv[at + 1] : '/tmp/eo-limit-backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
const limit = synthetic.eoFinalDecisionLimitMinor;
type Seat = Account['assignments'][number];
// A one-line EO seat stored with a hiring case (caseId 'syn-case-1') signs tender awards and closes audit findings only for that one case: no real tender has it (AL-1).
const bound = (s: Seat) => s.role === 'executive-officer' && s.eoFinal && s.singleLine && !s.revoked && s.caseId === 'syn-case-1';
const raises = (s: Seat) => s.role === 'executive-officer' && s.eoFinal && !s.revoked ? (s.authority ?? []).filter(g => g.maximumAmountMinor !== undefined && g.maximumAmountMinor < limit) : [];

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const accounts = client.db('myprayer_laptop').collection<Account>('staff_accounts');
  const rows = (await accounts.find({ synthetic: true, 'assignments.role': 'executive-officer' }).toArray()).filter(r => r.assignments.some(s => raises(s).length || bound(s)));
  for (const row of rows) for (const s of row.assignments) if (raises(s).length)
    console.log(row.staffLogin ?? row.id, s.id, '→', raises(s).length, 'instruments from', [...new Set(raises(s).map(g => g.maximumAmountMinor! / 100))].map(r => 'Rs ' + r.toLocaleString('en-IN')).join(', '), 'to Rs', (limit / 100).toLocaleString('en-IN'));
  for (const row of rows) for (const s of row.assignments) if (bound(s)) console.log(row.staffLogin ?? row.id, s.id, '→ no longer tied to the one hiring case');
  if (!apply) { console.log('Dry run:', rows.length, 'people. Add --apply to write.'); process.exit(0); }
  writeFileSync(backup, JSON.stringify(rows, null, 1), { mode: 0o600 });
  console.log('Backup:', backup);
  for (const row of rows) {
    const assignments = row.assignments.map(s => {
      const { caseId: _c, ...rest } = s;
      const base = bound(s) ? rest as Seat : s;
      return raises(s).length ? { ...base, authority: s.authority!.map(g => raises(s).includes(g) ? { ...g, maximumAmountMinor: limit } : g) } : base;
    });
    const result = await accounts.updateOne({ _id: row._id, assignments: row.assignments }, { $set: { assignments }, $inc: { sessionEpoch: 1 } });
    if (result.modifiedCount !== 1) throw Error('Account changed during the update: ' + row.id);
  }
  console.log('Updated', rows.length, 'people. They sign in again. Restore: put the backup rows back with mongosh replaceOne by _id.');
} finally { await client.close(); }
