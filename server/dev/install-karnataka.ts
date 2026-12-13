// Executed only inside the local laptop staff container, after the empty database check.
import { readFile } from 'node:fs/promises';
import { MongoClient } from 'mongodb';
import { hashStaffPassword } from '../src/credentials.ts';
import { s3ConfigFromEnv, s3ObjectStore } from '../src/object-store.ts';
import { karnatakaData } from './karnataka-data.ts';

const env = process.env;
const uri = 'mongodb://myprayer-laptop-mongo:27017/?directConnection=true';
if (env.MYPRAYER_ENVIRONMENT !== 'development' || env.NODE_ENV !== 'development' || env.MONGODB_URI !== uri ||
    env.MONGODB_DB !== 'myprayer_laptop' || env.PORTAL_ORIGIN !== 'https://localhost:9443' ||
    env.MYPRAYER_DEV_SHARED_LOGIN !== 'enabled' || env.MYPRAYER_FUNDS !== 'enabled' || env.MYPRAYER_HOSPITALITY !== 'enabled' ||
    !env.MYPRAYER_QR_SECRET || !env.MYPRAYER_PAYMENT_SECRET || env.MYPRAYER_OBJECT_STORE_ENDPOINT !== 'http://127.0.0.1:9010' ||
    env.MYPRAYER_OBJECT_STORE_BUCKET !== 'lotus-test-photos' || env.K_SERVICE || env.KUBERNETES_SERVICE_HOST)
  throw Error('Requires the dedicated local MyPrayer development stack');
const password = (await readFile('/tmp/myprayer-lotus-username-login','utf8')).trim();
if (password.length < 16) throw Error('Development login unavailable');
const config = s3ConfigFromEnv(env,true);
if(!config) throw Error('Local photo storage required');
const images = s3ObjectStore(config);
const client = new MongoClient(uri,{serverSelectionTimeoutMS:8000});
try {
  await client.connect();
  const db = client.db('myprayer_laptop');
  const {data,photos,users,temples} = await karnatakaData(new Date(), {paymentSecret:env.MYPRAYER_PAYMENT_SECRET,qrSecret:env.MYPRAYER_QR_SECRET});
  const passwordHash = await hashStaffPassword(password);
  data.set('staff_credentials',users.map(a=>({accountId:a.id,login:a.staffLogin,passwordHash,synthetic:true})));
  const names=new Set((await db.listCollections({},{nameOnly:true}).toArray()).map(c=>c.name));
  for(const name of data.keys()) {
    if(!names.has(name)) await db.createCollection(name);
    if(await db.collection(name).findOne({}, {projection:{_id:1}})) throw Error('Existing data in '+name+'. Nothing imported.');
  }
  for(const [key,file] of photos){
    await images.put(key,file.body,file.contentType);
    if(!(await images.get(key))?.body.equals(file.body)) throw Error('Photo read-back failed');
  }
  await client.withSession(session=>session.withTransaction(async()=>{
    for(const [name,rows] of data) {
      const col=db.collection(name);
      if(await col.findOne({},{session,projection:{_id:1}})) throw Error('Refusing to mix data in '+name);
      await col.insertMany(rows,{session,forceServerObjectId:true});
    }
    for(const temple of temples) {
      const count=await db.collection('staff_accounts').countDocuments({'assignments.institution':temple.id},{session});
      if(count!==10) throw Error('Incorrect number of temple users');
    }
  },{writeConcern:{w:'majority'}}));
  for(const [name,rows] of data) if(await db.collection(name).countDocuments()!==rows.length)
    throw Error('Import completed. Check counts for '+name);
  console.log('Verified '+temples.length+' temples, '+users.length+' accounts and '+photos.length+' development images.');
} finally { await client.close(); }
