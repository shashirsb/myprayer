import { karnatakaRoster } from './karnataka.ts';
const {users,temples}=karnatakaRoster(new Date());
if(process.env.MYPRAYER_ENVIRONMENT!=='development' || process.env.PORTAL_ORIGIN!=='https://localhost:9443') throw Error('Local only');
for(const t of temples){
  const team=users.filter(u=>u.assignments.some(a=>a.institution===t.id));
  const officer=team.find(u=>u.assignments.some(a=>a.role==='executive-officer'))!;
  let cookie='';
  async function request(path:string, body?:object){
    const response=await fetch('http://127.0.0.1:8080'+path,{method:body?'POST':'GET',headers:{origin:'https://localhost:9443',cookie,'content-type':'application/json'},body:body?JSON.stringify(body):undefined,redirect:'manual'});
    const next=response.headers.getSetCookie().find(c=>c.startsWith('__Host-myp_session='));
    if(next) cookie=next.split(';')[0];
    if(!response.ok) throw Error('Local verification failed at '+path+' HTTP '+response.status);
    return response.text();
  }
  await request('/v1/dev/sign-in',{login:officer.staffLogin});
  await request('/v1/assignment',{assignment:officer.assignments.find(a=>a.role==='executive-officer')!.id});
  const page=await request('/temple/users');
  if(!page.includes(t.name) || !page.includes('10 active users') || team.some(u=>!page.includes(u.staffLogin!))) throw Error('Check the roster for '+t.name);
  await request('/v1/sign-out',{});
  console.log(t.name, '·', officer.staffLogin);
}
