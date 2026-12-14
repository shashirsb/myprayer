// Local laptop stack only (https://localhost:9443, db myprayer_laptop). Adds the ten Sri Vishnuvardhana Temple staff from
// dev/clean-slate.ts (templeStaffRoster) after dev/seed-clean-slate.command. Refuses if any of them already exists.
import { readFile } from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { hashStaffPassword } from '../src/credentials.ts';
import { mongoDbish } from '../src/fixture.ts';
import { addTempleStaff, moreStaff, moreStaffRoster, templeStaff, templeStaffRoster } from './clean-slate.ts';

const env = process.env;
const uri = 'mongodb://myprayer-laptop-mongo:27017/?directConnection=true';
if (env.MYPRAYER_ENVIRONMENT !== 'development' || env.NODE_ENV !== 'development' || env.MONGODB_URI !== uri ||
    env.MONGODB_DB !== 'myprayer_laptop' || env.PORTAL_ORIGIN !== 'https://localhost:9443' ||
    env.MYPRAYER_DEV_SHARED_LOGIN !== 'enabled' || env.K_SERVICE || env.KUBERNETES_SERVICE_HOST)
  throw Error('Requires the dedicated local MyPrayer development stack');
const password = (await readFile('/tmp/myprayer-lotus-username-login', 'utf8')).trim();
if (password.length < 16) throw Error('Development login unavailable');
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const db = mongoDbish(client.db('myprayer_laptop'));
  // --second adds the second batch (moreStaff); without it, the first ten.
  const second = process.argv.includes('--second'), list = second ? moreStaff : templeStaff;
  const added = await addTempleStaff(db, (second ? moreStaffRoster : templeStaffRoster)(new Date()), await hashStaffPassword(password));
  console.log('Added ' + added.length + ' people for Sri Vishnuvardhana Temple.');
  console.log(JSON.stringify(added.map((u, i) => ({ login: u.staffLogin, name: u.displayName, title: list[i].title,
    roles: [...new Set(u.assignments.map(a => a.role))], ...u.contact })), null, 1));
} finally { await client.close(); }
