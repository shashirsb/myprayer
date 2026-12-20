// Laptop stack only (Shashi 2026-12-20, "the EO decides everything"): at an EO-final, one-line temple the EO also decides room deposit deductions,
// lost property releases and support restrictions, amenity claims and disputes, and festival announcements, notices and counter voids. The EO role now
// carries room.charge.dispute, support.request.decide, amenity.claim.decide and festival.decide there (src/roles.ts, oneLineEoDecisions). A seat granted
// before that change keeps its stored permission list, so this adds each missing permission to live EO seats of synthetic people where the seat's own
// template allows it. None of these is an authority action, so no instrument is added; if one ever becomes one, the instrument is copied from the
// department order already recorded on that seat (same reference and end date) and a seat with no recorded order is listed and left alone.
// Dry run by default; `--apply` writes, backup first.
// Usage (inside the staff container): node dev/grant-eo-decisions.ts [--apply] [--backup /tmp/eo-decisions-backup.json]
import { writeFileSync } from 'node:fs';
import { MongoClient } from 'mongodb';
import type { Account } from '../src/access.ts';
import { isAuthorityPermission, oneLineEoDecisions, roleTemplate } from '../src/roles.ts';

const env = process.env;
const uri = 'mongodb://myprayer-laptop-mongo:27017/?directConnection=true';
if (env.MYPRAYER_ENVIRONMENT !== 'development' || env.NODE_ENV !== 'development' ||
    env.MONGODB_URI !== uri || env.MONGODB_DB !== 'myprayer_laptop' ||
    env.PORTAL_ORIGIN !== 'https://localhost:9443' || env.K_SERVICE || env.KUBERNETES_SERVICE_HOST) {
  throw Error('Requires the dedicated local development stack');
}
const apply = process.argv.includes('--apply');
const at = process.argv.indexOf('--backup');
const backup = at > 0 ? process.argv[at + 1] : '/tmp/eo-decisions-backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
const now = new Date();
type Seat = Account['assignments'][number];
type Instrument = NonNullable<Seat['authority']>[number];
const live = (s: Seat) => !s.revoked && s.validFrom <= now && (!s.validUntil || s.validUntil > now);

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const accounts = client.db('myprayer_laptop').collection<Account>('staff_accounts');
  const rows = await accounts.find({ synthetic: true, 'assignments.role': 'executive-officer' }).toArray();
  const skipped: string[] = [];
  const plan = rows.map(row => {
    const seats = row.assignments.filter(s => live(s) && s.role === 'executive-officer').flatMap(s => {
      const template = roleTemplate(s.role, s.eoFinal, s.singleLine);
      // Only the wanted permissions the seat's own template carries (an EO-final, one-line seat), and the seat does not hold yet.
      const missing = oneLineEoDecisions.filter(p => template.includes(p) && !s.permissions.includes(p));
      const instruments = oneLineEoDecisions.filter(p => template.includes(p) && isAuthorityPermission(p) && !(s.authority ?? []).some(g => g.permission === p && new Date(g.validUntil) > now));
      if (!missing.length && !instruments.length) return [];
      const order = (s.authority ?? []).filter(g => new Date(g.validUntil) > now).sort((a, b) => +new Date(b.validUntil) - +new Date(a.validUntil))[0];
      if (instruments.length && !order) { skipped.push((row.staffLogin ?? row.id) + ' (no department order recorded on the seat)'); return []; }
      return [{ id: s.id, missing, instruments: instruments.map(permission => ({ ...order!, permission, maximumAmountMinor: undefined }) as Instrument), reference: order?.reference }];
    });
    return { row, seats };
  }).filter(p => p.seats.length);
  for (const { row, seats } of plan) console.log(row.staffLogin ?? row.id, '→', seats.map(s => 'adds ' + s.missing.join(', ') + (s.instruments.length ? ' + instrument from order ' + s.reference : '')).join('; '));
  for (const s of skipped) console.log('Left alone:', s);
  if (!apply) { console.log('Dry run:', plan.length, 'people. Add --apply to write.'); process.exit(0); }
  writeFileSync(backup, JSON.stringify(plan.map(p => p.row), null, 1), { mode: 0o600 });
  console.log('Backup:', backup);
  for (const { row, seats } of plan) {
    const by = new Map(seats.map(s => [s.id, s]));
    const assignments = row.assignments.map(s => {
      const c = by.get(s.id);
      if (!c) return s;
      return { ...s, permissions: [...s.permissions, ...c.missing], authority: c.instruments.length ? [...(s.authority ?? []), ...c.instruments.map(({ maximumAmountMinor: _m, ...i }) => i as Instrument)] : s.authority };
    });
    const result = await accounts.updateOne({ _id: row._id, assignments: row.assignments }, { $set: { assignments }, $inc: { sessionEpoch: 1 } });
    if (result.modifiedCount !== 1) throw Error('Account changed during the update: ' + row.id);
  }
  console.log('Updated', plan.length, 'people. They sign in again. Restore: put the backup rows back with mongosh replaceOne by _id.');
} finally { await client.close(); }
