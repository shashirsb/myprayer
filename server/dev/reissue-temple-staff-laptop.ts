// Local laptop stack only (https://localhost:9443, db myprayer_laptop). Re-issues the Sri Vishnuvardhana Temple assignments of the EO and
// the 13 staff from dev/clean-slate.ts after the roles and approvals simplification (retired roles dropped, moved powers added).
import { MongoClient } from 'mongodb';
import { mongoDbish } from '../src/fixture.ts';
import { reissueTempleStaff } from './clean-slate.ts';

const env = process.env;
const uri = 'mongodb://myprayer-laptop-mongo:27017/?directConnection=true';
if (env.MYPRAYER_ENVIRONMENT !== 'development' || env.NODE_ENV !== 'development' || env.MONGODB_URI !== uri ||
    env.MONGODB_DB !== 'myprayer_laptop' || env.PORTAL_ORIGIN !== 'https://localhost:9443' ||
    env.MYPRAYER_DEV_SHARED_LOGIN !== 'enabled' || env.K_SERVICE || env.KUBERNETES_SERVICE_HOST)
  throw Error('Requires the dedicated local MyPrayer development stack');
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
try {
  await client.connect();
  const done = await reissueTempleStaff(mongoDbish(client.db('myprayer_laptop')), new Date());
  console.log('Re-issued ' + done.length + ' people at Sri Vishnuvardhana Temple; they sign in again.');
  console.log(JSON.stringify(done, null, 1));
} finally { await client.close(); }
