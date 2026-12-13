#!/bin/zsh
# Repair only the original synthetic statewide assignments. Never change a district grant.
set -euo pipefail
[[ "$(docker context inspect --format '{{.Endpoints.docker.Host}}')" == unix://* && "${DOCKER_HOST:-unix:///var/run/docker.sock}" == unix://* ]]
docker exec -i -w /app myprayer-laptop-11-staff-1 node --input-type=module <<'JS'
import { MongoClient } from 'mongodb';
import { karnatakaRoster } from './dev/karnataka.ts';
const e=process.env;
if(e.MYPRAYER_ENVIRONMENT!=='development' || e.NODE_ENV!=='development' || e.MONGODB_DB!=='myprayer_laptop' ||
   e.MONGODB_URI!=='mongodb://myprayer-laptop-mongo:27017/?directConnection=true' || e.PORTAL_ORIGIN!=='https://localhost:9443') throw Error('Local development only');
const client=new MongoClient(e.MONGODB_URI);
const roles=new Set(['ministry-finance-reviewer','registry-operator','ministry-auditor','state-oversight-reader',
  'department-secretariat','catalogue-publisher','hrice-commissioner','state-parishat-member']);
const people=karnatakaRoster(new Date()).users.filter(u=>u.staffLogin.startsWith('syn-kar-'));
const targets=people.flatMap(u=>u.assignments.filter(a=>a.institution==='syn-state' && roles.has(a.role) && a.jurisdiction===undefined).map(a=>({u,a})));
if(targets.length!==8) throw Error('Unexpected fixture version');
try {
  await client.connect();
  const accounts=client.db(e.MONGODB_DB).collection('staff_accounts');
  const changed=await client.withSession(session=>session.withTransaction(async()=>{
    let n=0;
    for(const {u,a} of targets){
      const target={id:u.id,personId:u.personId,staffLogin:u.staffLogin,synthetic:true};
      const match={id:a.id,institution:'syn-state',role:a.role};
      const result=await accounts.updateOne({...target,assignments:{$elemMatch:{...match,jurisdiction:{$type:10}}}},
        {$unset:{'assignments.$.jurisdiction':''}},{session});
      n+=result.modifiedCount;
      if(!await accounts.findOne({...target,assignments:{$elemMatch:{...match,jurisdiction:{$exists:false}}}},{session})) throw Error('Unexpected assignment '+a.id);
    }
    return n;
  }));
  console.log('Corrected '+changed+' statewide assignments.');
} finally { await client.close(); }
for(const u of people){
  let cookie='';
  const post=async(path,body)=>{
    const r=await fetch('http://127.0.0.1:8080'+path,{method:'POST',headers:{origin:e.PORTAL_ORIGIN,cookie,'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(!r.ok) throw Error(path+' '+r.status+' '+(body.assignment??u.id));
    const c=r.headers.getSetCookie().find(s=>s.startsWith('__Host-myp_session='));
    if(c) cookie=c.split(';')[0];
    await r.text();
  };
  await post('/v1/dev/sign-in',{login:u.staffLogin});
  try { for(const a of u.assignments) await post('/v1/assignment',{assignment:a.id}); }
  finally { await post('/v1/sign-out',{}); }
}
console.log('Verified every Ministry assignment. No temple records changed.');
JS
