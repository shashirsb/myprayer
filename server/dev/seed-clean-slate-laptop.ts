// Executed only inside the local laptop staff container (dev/seed-clean-slate.command), after the temples and Ministry
// users were removed. Seeds one Ministry person per Ministry role and one temple with its Executive Officer (dev/clean-slate.ts).
import { readFile } from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { hashStaffPassword } from '../src/credentials.ts';
import { mongoDbish } from '../src/fixture.ts';
import { cleanSlateRoster, seedCleanSlate } from './clean-slate.ts';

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
  const roster = cleanSlateRoster(new Date());
  const seeded = await seedCleanSlate(db, roster, await hashStaffPassword(password));
  console.log('Seeded ' + seeded.temple.name + ' (' + seeded.temple.registryCode + ') and ' + seeded.users.length + ' people.');
  console.log(JSON.stringify(seeded.users.map(u => ({ login: u.staffLogin, name: u.displayName, roles: [...new Set(u.assignments.map(a => a.role))],
    institution: u.assignments[0].institution, ...u.contact })), null, 1));
} finally { await client.close(); }
