// Laptop stack only (Red Team Phase 3, sankalpa details): the priest's seva list needs sankalpa.read (added to the E-ticket administrator, the
// Executive Officer and the ritual roles in src/roles.ts and src/module-administrators.ts). A seat granted before that change keeps its stored
// permission list, so this adds the permission to live seats of synthetic people with those roles, where the seat's own template allows it. Dry run by default; `--apply` writes. Writes a JSON backup of every account it changes first.
// Usage (inside the staff container): node dev/grant-sankalpa-read.ts [--apply] [--backup /tmp/sankalpa-read-backup.json]
import { writeFileSync } from 'node:fs';
import { MongoClient } from 'mongodb';
import type { Account } from '../src/access.ts';
import { roleTemplate } from '../src/roles.ts';

const env = process.env;
const uri = 'mongodb://myprayer-laptop-mongo:27017/?directConnection=true';
if (env.MYPRAYER_ENVIRONMENT !== 'development' || env.NODE_ENV !== 'development' ||
    env.MONGODB_URI !== uri || env.MONGODB_DB !== 'myprayer_laptop' ||
    env.PORTAL_ORIGIN !== 'https://localhost:9443' || env.K_SERVICE || env.KUBERNETES_SERVICE_HOST) {
  throw Error('Requires the dedicated local development stack');
}
const apply = process.argv.includes('--apply');
const at = process.argv.indexOf('--backup');
const backup = at > 0 ? process.argv[at + 1] : '/tmp/sankalpa-read-backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
const now = new Date();
const wanted = ['sankalpa.read'];
const roles = ['ticketing-administrator', 'executive-officer', 'ritual-lead', 'ritual-worker'];
const live = (s: Account['assignments'][number]) => !s.revoked && s.validFrom <= now && (!s.validUntil || s.validUntil > now);

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const accounts = client.db('myprayer_laptop').collection<Account>('staff_accounts');
  const rows = await accounts.find({ synthetic: true, 'assignments.role': { $in: roles } }).toArray();
  const plan = rows.map(row => {
    const seats = row.assignments.filter(s => live(s) && roles.includes(s.role)).map(s => {
      const allowed = roleTemplate(s.role, s.eoFinal, s.singleLine);
      return { id: s.id, add: wanted.filter(p => allowed.includes(p) && !s.permissions.includes(p)) };
    }).filter(s => s.add.length);
    return { row, seats };
  }).filter(p => p.seats.length);
  for (const { row, seats } of plan) console.log(row.staffLogin ?? row.id, '→ adds', seats.map(s => s.add.join(' ')).join('; '));
  if (!apply) { console.log('Dry run:', plan.length, 'people. Add --apply to write.'); process.exit(0); }
  writeFileSync(backup, JSON.stringify(plan.map(p => p.row), null, 1), { mode: 0o600 });
  console.log('Backup:', backup);
  for (const { row, seats } of plan) {
    const adds = new Map(seats.map(s => [s.id, s.add]));
    const assignments = row.assignments.map(s => adds.has(s.id) ? { ...s, permissions: [...s.permissions, ...adds.get(s.id)!] } : s);
    const result = await accounts.updateOne({ _id: row._id, assignments: row.assignments }, { $set: { assignments }, $inc: { sessionEpoch: 1 } });
    if (result.modifiedCount !== 1) throw Error('Account changed during the update: ' + row.id);
  }
  console.log('Updated', plan.length, 'people. They sign in again. Restore: put the backup rows back with mongosh replaceOne by _id.');
} finally { await client.close(); }
