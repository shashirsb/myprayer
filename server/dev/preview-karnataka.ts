// Local, ephemeral alternative for reviewing the synthetic data without Docker.
import { randomBytes } from 'node:crypto';
import { karnatakaData } from './karnataka-data.ts';
import { demoRefusals } from './guard.ts';
const port=19381;
const origin='http://localhost:'+port;
const password=randomBytes(12).toString('hex');
const refused=demoRefusals({...process.env,MYPRAYER_DEMO_MODE:'local',MYPRAYER_ENVIRONMENT:'development'});
if(refused.length) throw Error(refused.join(', '));
const {server}=await karnatakaData(new Date(),undefined,{origin,password});
server!.listen(port,'127.0.0.1',()=>console.log(origin+'/staff/sign-in',password));
