// Executed only inside the local laptop staff container (dev/vishnu-sagara.command), after dev/clear-karnataka-temples.command removed the
// previous temple and its staff. Seeds Sri Vishnu Sagara Temple: EO, one administrator, 18 workers and contract workers (dev/vishnu-sagara.ts).
import { readFile } from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { hashStaffPassword } from '../src/credentials.ts';
import { mongoDbish } from '../src/fixture.ts';
import { seedVishnuSagara, vishnuSagaraRoster } from './vishnu-sagara.ts';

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
  const seeded = await seedVishnuSagara(db, vishnuSagaraRoster(new Date()), await hashStaffPassword(password));
  console.log('Seeded ' + seeded.temple.name + ' (' + seeded.temple.registryCode + ', one approval line) and ' + seeded.users.length + ' people.');
  console.log(JSON.stringify(seeded.users.map(u => ({ login: u.staffLogin, name: u.displayName, roles: [...new Set(u.assignments.map(a => a.role))],
    ...(u.contractor ? { contractor: u.contractor.firm } : {}), ...u.contact })), null, 1));
} finally { await client.close(); }
