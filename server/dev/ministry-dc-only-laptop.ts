// Executed only inside the local laptop staff container (dev/ministry-dc-only.command). Applies ML-1 (one Ministry officer) to the laptop
// database, or with --restore puts back the Ministry accounts exactly as they were before (from the copy this script keeps).
import { MongoClient } from 'mongodb';
import type { Document } from 'mongodb';
import type { Account } from '../src/access.ts';
import { dcOnly } from './ministry-dc-only.ts';

const env = process.env;
const uri = 'mongodb://myprayer-laptop-mongo:27017/?directConnection=true';
if (env.MYPRAYER_ENVIRONMENT !== 'development' || env.NODE_ENV !== 'development' || env.MONGODB_URI !== uri ||
    env.MONGODB_DB !== 'myprayer_laptop' || env.PORTAL_ORIGIN !== 'https://localhost:9443' || env.K_SERVICE || env.KUBERNETES_SERVICE_HOST)
  throw Error('Requires the dedicated local MyPrayer development stack');
const restore = process.argv.includes('--restore');
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const db = client.db('myprayer_laptop');
  const accounts = db.collection<Document>('staff_accounts'), backup = db.collection<Document>('ministry_line_backup');
  if (restore) {
    const saved = await backup.find({}).toArray();
    if (!saved.length) throw Error('No saved Ministry accounts. Nothing changed.');
    for (const doc of saved) { const { _id, ...rest } = doc; await accounts.replaceOne({ id: rest.id }, rest, { upsert: false }); }
    await backup.deleteMany({});
    console.log('Restored ' + saved.length + ' Ministry accounts: cascading Ministry approvals are back.');
  } else {
    if (await backup.countDocuments({})) throw Error('Already one Ministry officer (a saved copy exists). Run with --restore first to start again. Nothing changed.');
    const users = (await accounts.find({ synthetic: true }).toArray()) as unknown as (Account & Document)[];
    const { users: next, changed } = dcOnly(users);
    const before = users.filter(u => changed.includes(u.id));
    await backup.insertMany(before.map(u => { const { _id, ...rest } = u; return rest; }));
    for (const u of next.filter(x => changed.includes(x.id))) { const { _id, ...rest } = u as Document; await accounts.replaceOne({ id: rest.id }, rest); }
    const dc = next.filter(u => u.enabled && u.assignments.some(a => a.soleOfficer));
    console.log('One Ministry officer: ' + dc.map(u => u.displayName + ' (' + u.staffLogin + ')').join(', ') + ' is District Commissioner with every Ministry decision.');
    console.log('Switched off ' + (changed.length - dc.length) + ' other Ministry accounts (not deleted). Undo: dev/ministry-dc-only.command --restore');
  }
} finally { await client.close(); }
