// Laptop stack only (Shashi 2026-12-20, PB-1 "should budget and payroll be approved by the EO, like assets? Yes, everything"): the Executive Officer
// approves staff budgets, contract-labour budgets and payroll, and the appointed administrator proposes the budgets. A seat granted before this change
// keeps its stored permission list, so this adds `staff.budget.approve` (with an authority instrument copied from the order already recorded on the
// seat for policy.approve: same reference and end date, no order invented) to live EO seats of synthetic people where the seat's own template allows
// it, and `staff.budget.propose` to live appointed-administrator seats. A seat with no recorded order is listed and left alone.
// Dry run by default; `--apply` writes, backup first. Usage (inside the staff container): node dev/grant-eo-budget-approval.ts [--apply] [--backup /tmp/file.json]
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
const backup = at > 0 ? process.argv[at + 1] : '/tmp/eo-budget-backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
const now = new Date();
const approve = 'staff.budget.approve', propose = 'staff.budget.propose';
type Seat = Account['assignments'][number];
const live = (s: Seat) => !s.revoked && s.validFrom <= now && (!s.validUntil || s.validUntil > now);

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const accounts = client.db('myprayer_laptop').collection<Account>('staff_accounts');
  const rows = await accounts.find({ synthetic: true, 'assignments.role': { $in: ['executive-officer', 'appointed-administrator'] } }).toArray();
  const skipped: string[] = [];
  const plan = rows.map(row => {
    const seats = row.assignments.filter(s => live(s) && (s.role === 'executive-officer' || s.role === 'appointed-administrator')).map(s => {
      const wanted = s.role === 'executive-officer' ? approve : propose;
      if (!roleTemplate(s.role, s.eoFinal, s.singleLine).includes(wanted)) return null;
      const needsPermission = !s.permissions.includes(wanted);
      if (wanted === propose) return needsPermission ? { id: s.id, wanted, needsPermission, instrument: null, reference: '' } : null;
      const order = (s.authority ?? []).filter(g => g.permission === 'policy.approve' && new Date(g.validUntil) > now).sort((a, b) => +new Date(b.validUntil) - +new Date(a.validUntil))[0]
        ?? (s.authority ?? []).filter(g => new Date(g.validUntil) > now).sort((a, b) => +new Date(b.validUntil) - +new Date(a.validUntil))[0];
      const needsInstrument = !(s.authority ?? []).some(g => g.permission === wanted && new Date(g.validUntil) > now);
      if ((needsPermission || needsInstrument) && !order) { skipped.push((row.staffLogin ?? row.id) + ' (no department order recorded on the seat)'); return null; }
      return needsPermission || needsInstrument ? { id: s.id, wanted, needsPermission, instrument: needsInstrument ? { ...order!, permission: wanted, maximumAmountMinor: undefined } : null, reference: order!.reference } : null;
    }).filter((s): s is NonNullable<typeof s> => !!s);
    return { row, seats };
  }).filter(p => p.seats.length);
  for (const { row, seats } of plan) console.log(row.staffLogin ?? row.id, '→', seats.map(s => (s.needsPermission ? 'adds ' + s.wanted : '') + (s.instrument ? ' + instrument from order ' + s.reference : '')).join('; '));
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
      return { ...s, permissions: c.needsPermission ? [...s.permissions, c.wanted] : s.permissions, authority: c.instrument ? [...(s.authority ?? []), instrument as NonNullable<Seat['authority']>[number]] : s.authority };
    });
    const result = await accounts.updateOne({ _id: row._id, assignments: row.assignments }, { $set: { assignments }, $inc: { sessionEpoch: 1 } });
    if (result.modifiedCount !== 1) throw Error('Account changed during the update: ' + row.id);
  }
  console.log('Updated', plan.length, 'people. They sign in again. Restore: put the backup rows back with mongosh replaceOne by _id.');
} finally { await client.close(); }
