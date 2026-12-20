// Laptop stack only (Shashi 2026-12-20, decision card in "Redesign Assets and maintenance", RS-1): the person who gave a repair to a worker
// does not sign it off; the Executive Officer does. At EO-final temples the EO role now carries work.order.certify (src/roles.ts). A seat granted
// before that change keeps its stored permission list, so this adds the permission to live EO seats of synthetic people where the seat's own
// template allows it, with an authority instrument copied from the department order already recorded on that seat (same reference and end
// date; no order is invented: a seat with no recorded order is listed and left alone). Dry run by default; `--apply` writes, backup first.
// Usage (inside the staff container): node dev/grant-eo-repair-signoff.ts [--apply] [--backup /tmp/eo-signoff-backup.json]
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
const backup = at > 0 ? process.argv[at + 1] : '/tmp/eo-signoff-backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
const now = new Date();
const wanted = 'work.order.certify';
type Seat = Account['assignments'][number];
const live = (s: Seat) => !s.revoked && s.validFrom <= now && (!s.validUntil || s.validUntil > now);

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const accounts = client.db('myprayer_laptop').collection<Account>('staff_accounts');
  const rows = await accounts.find({ synthetic: true, 'assignments.role': 'executive-officer' }).toArray();
  const skipped: string[] = [];
  const plan = rows.map(row => {
    const seats = row.assignments.filter(s => live(s) && s.role === 'executive-officer' && roleTemplate(s.role, s.eoFinal, s.singleLine).includes(wanted)).map(s => {
      const order = (s.authority ?? []).filter(g => new Date(g.validUntil) > now).sort((a, b) => +new Date(b.validUntil) - +new Date(a.validUntil))[0];
      const needsPermission = !s.permissions.includes(wanted), needsInstrument = !(s.authority ?? []).some(g => g.permission === wanted && new Date(g.validUntil) > now);
      if ((needsPermission || needsInstrument) && !order) { skipped.push((row.staffLogin ?? row.id) + ' (no department order recorded on the seat)'); return null; }
      return needsPermission || needsInstrument ? { id: s.id, needsPermission, instrument: needsInstrument ? { ...order!, permission: wanted, maximumAmountMinor: undefined } : null, reference: order!.reference } : null;
    }).filter((s): s is NonNullable<typeof s> => !!s);
    return { row, seats };
  }).filter(p => p.seats.length);
  for (const { row, seats } of plan) console.log(row.staffLogin ?? row.id, '→', seats.map(s => (s.needsPermission ? 'adds ' + wanted : '') + (s.instrument ? ' + instrument from order ' + s.reference : '')).join('; '));
  for (const s of skipped) console.log('Left alone:', s);
  if (!apply) { console.log('Dry run:', plan.length, 'people. Add --apply to write.'); process.exit(0); }
  writeFileSync(backup, JSON.stringify(plan.map(p => p.row), null, 1), { mode: 0o600 });
  console.log('Backup:', backup);
  for (const { row, seats } of plan) {
    const by = new Map(seats.map(s => [s.id, s]));
    const assignments = row.assignments.map(s => {
      const c = by.get(s.id);
      if (!c) return s;
      const { maximumAmountMinor: _m, ...instrument } = c.instrument ?? {} as Record<string, unknown>;
      return { ...s, permissions: c.needsPermission ? [...s.permissions, wanted] : s.permissions, authority: c.instrument ? [...(s.authority ?? []), instrument as NonNullable<Seat['authority']>[number]] : s.authority };
    });
    const result = await accounts.updateOne({ _id: row._id, assignments: row.assignments }, { $set: { assignments }, $inc: { sessionEpoch: 1 } });
    if (result.modifiedCount !== 1) throw Error('Account changed during the update: ' + row.id);
  }
  console.log('Updated', plan.length, 'people. They sign in again. Restore: put the backup rows back with mongosh replaceOne by _id.');
} finally { await client.close(); }
