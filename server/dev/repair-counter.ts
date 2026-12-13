// One-time additive fixture repair. Never move a printer or re-enable a device.
import { MongoClient } from 'mongodb';
import { syntheticDevices } from './devices.ts';

const e = process.env;
if (e.MYPRAYER_ENVIRONMENT !== 'development' || e.NODE_ENV !== 'development' || e.MONGODB_DB !== 'myprayer_laptop' ||
    e.MONGODB_URI !== 'mongodb://myprayer-laptop-mongo:27017/?directConnection=true' || e.PORTAL_ORIGIN !== 'https://localhost:9443' ||
    e.MYPRAYER_TEST_PRINTER !== 'local' || e.K_SERVICE || e.KUBERNETES_SERVICE_HOST) throw Error('Local test printer only');
const client = new MongoClient(e.MONGODB_URI, {serverSelectionTimeoutMS:8000});
try {
  const db = client.db(e.MONGODB_DB);
  const institution = 'syn-temple-a';
  const { counters:[counter], printers:[printer] } = syntheticDevices([institution]);
  const result = await client.withSession(session => session.withTransaction(async () => {
    if (!await db.collection('temple_registry').findOne({id:institution,name:'Nanjungudu Temple'}, {session}) ||
        !await db.collection('staff_accounts').findOne({synthetic:true,enabled:true,staffLogin:'syn-nan-deepa-kulkarni',
          assignments:{$elemMatch:{institution,role:'cashier',station:counter.id}}},{session})) return 'Not the Nanjungudu fixture. Skipped.';
    const stations = db.collection('ticketing_counters'), devices = db.collection('ticketing_printers');
    const current = await stations.findOne({institution,id:counter.id},{session});
    if ((current && current.status!=='active') || await devices.findOne({institution},{session}))
      return 'Existing device configuration preserved. Check Devices for unassigned printers.';
    if (!current) await stations.insertOne(counter,{session});
    await devices.insertOne(printer,{session});
    return 'Local test printer assigned to Nanjungudu counter '+counter.id;
  }));
  console.log(result);
} finally { await client.close(); }
