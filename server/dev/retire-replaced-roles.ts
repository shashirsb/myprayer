// Laptop stack only (Shashi 2026-12-18, "i still see supervisor and other roles"): ends an old supervisor-type seat (MA-1,
// src/module-administrators.ts replacedByAdministrator) for a synthetic person who already holds its administrator role at the same temple,
// so nobody loses access. Dry run by default; `--apply` writes. Writes a JSON backup of every account it changes first.
// Usage (inside the staff container): node dev/retire-replaced-roles.ts [--apply] [--backup /tmp/retired-roles-backup.json]
import { writeFileSync } from 'node:fs';
import { MongoClient } from 'mongodb';
import type { Account } from '../src/access.ts';
import { replacedByAdministrator } from '../src/module-administrators.ts';

const env = process.env;
const uri = 'mongodb://myprayer-laptop-mongo:27017/?directConnection=true';
if (env.MYPRAYER_ENVIRONMENT !== 'development' || env.NODE_ENV !== 'development' ||
    env.MONGODB_URI !== uri || env.MONGODB_DB !== 'myprayer_laptop' ||
    env.PORTAL_ORIGIN !== 'https://localhost:9443' || env.K_SERVICE || env.KUBERNETES_SERVICE_HOST) {
  throw Error('Requires the dedicated local development stack');
}
const apply = process.argv.includes('--apply');
const at = process.argv.indexOf('--backup');
const backup = at > 0 ? process.argv[at + 1] : '/tmp/retired-roles-backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
const now = new Date();
const live = (s: Account['assignments'][number]) => !s.revoked && s.validFrom <= now && (!s.validUntil || s.validUntil > now);

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const accounts = client.db('myprayer_laptop').collection<Account>('staff_accounts');
  const rows = await accounts.find({ synthetic: true, 'assignments.role': { $in: Object.keys(replacedByAdministrator) } }).toArray();
  const plan = rows.map(row => {
    const seats = row.assignments.filter(live);
    const ending = seats.filter(s => replacedByAdministrator[s.role] && seats.some(x => x.institution === s.institution && x.role === replacedByAdministrator[s.role]));
    return { row, ending };
  }).filter(p => p.ending.length);
  for (const { row, ending } of plan)
    console.log(row.staffLogin ?? row.id, '→ ends', ending.map(s => s.role + ' (now ' + replacedByAdministrator[s.role] + ')').join(', '));
  if (!apply) { console.log('Dry run:', plan.length, 'people. Add --apply to end these seats.'); process.exit(0); }
  writeFileSync(backup, JSON.stringify(plan.map(p => p.row), null, 1), { mode: 0o600 });
  console.log('Backup:', backup);
  let changed = 0;
  for (const { row, ending } of plan) {
    const ids = new Set(ending.map(s => s.id));
    const assignments = row.assignments.map(s => ids.has(s.id) ? { ...s, revoked: true } : s);
    const result = await accounts.updateOne({ _id: row._id, assignments: row.assignments }, { $set: { assignments }, $inc: { sessionEpoch: 1 } });
    if (result.modifiedCount !== 1) throw Error('Account changed during the clean-up: ' + row.id);
    changed++;
  }
  console.log('Ended old seats for', changed, 'people. Restore: put the backup rows back with mongosh replaceOne by _id.');
} finally { await client.close(); }
