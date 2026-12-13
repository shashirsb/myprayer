// Local fixtures only. Do not import, wipe or rewrite historical business records.
import { isDeepStrictEqual } from 'node:util';
import { MongoClient } from 'mongodb';
import type { Account } from '../src/access.ts';
import { assignmentFor } from './roster.ts';
import { karnatakaRoster } from './karnataka.ts';

const env = process.env;
const uri = 'mongodb://myprayer-laptop-mongo:27017/?directConnection=true';
if (env.MYPRAYER_ENVIRONMENT !== 'development' || env.NODE_ENV !== 'development' ||
    env.MONGODB_URI !== uri || env.MONGODB_DB !== 'myprayer_laptop' ||
    env.PORTAL_ORIGIN !== 'https://localhost:9443' || env.K_SERVICE || env.KUBERNETES_SERVICE_HOST) {
  throw Error('Requires the dedicated local development stack');
}
const client = new MongoClient(uri, {serverSelectionTimeoutMS:8000});
const {users} = karnatakaRoster(new Date());
const apply = process.argv.includes('--apply');
try {
  await client.connect();
  const db = client.db('myprayer_laptop');
  const accounts = db.collection<Account>('staff_accounts');
  const changed = await client.withSession(session => session.withTransaction(async () => {
    let n = 0;
    for (const user of users) {
      const row = await accounts.findOne({id:user.id,personId:user.personId,synthetic:true,staffLogin:user.staffLogin},{session});
      if (!row || row.assignments.length !== user.assignments.length) throw Error('Unexpected roster for '+user.id);
      const assignments = row.assignments.map(seat => {
        const expected = user.assignments.find(x=>x.id===seat.id && x.institution===seat.institution && x.role===seat.role && x.jurisdiction===seat.jurisdiction);
        if (!expected) throw Error('Unexpected scope for '+seat.id);
        if (seat.institution==='syn-state') return {...seat,eoFinal:true};
        const place = {institution:seat.institution,jurisdiction:seat.jurisdiction};
        const now = seat.validFrom.getTime()+86400000;
        const before = assignmentFor(seat.role,place,now,seat.eoFinal);
        if (!isDeepStrictEqual(seat,before)) throw Error('Custom grant needs individual review for '+seat.id);
        return assignmentFor(seat.role,place,now,true);
      });
      if (isDeepStrictEqual(assignments,row.assignments)) continue;
      n++;
      if (apply) {
        const result = await accounts.updateOne({_id:row._id,assignments:row.assignments},
          {$set:{assignments},$inc:{sessionEpoch:1}},{session});
        if (result.modifiedCount!==1) throw Error('Roster changed during migration');
      }
    }
    return n;
  }));
  console.log(apply ? 'Updated' : 'Would update',changed,'synthetic accounts');
} finally { await client.close(); }
