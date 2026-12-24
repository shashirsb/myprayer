// Build a fresh synthetic snapshot before any database write. Never copy the demo's
// second tenant, credentials or sessions. Each participant is a local fixture user.
import { Long } from 'mongodb';
import type { Document } from 'mongodb';
import { hospitalityCollections } from '../src/hospitality-mongo.ts';
import { fundCollections } from '../src/funds-mongo.ts';
import { uniqueSets as constraints } from '../src/hospitality-store.ts';
import { hospitalityModules } from '../src/hospitality-store.ts';
import { hashEvent, genesis, toMartRow, verifyChain } from '../src/evidence.ts';
import { generateKarnataka } from './karnataka.ts';
import { syntheticDevices } from './devices.ts';
import { demoPersonas } from './demo.ts';

export async function karnatakaData(now: Date, secrets?: { paymentSecret: string; qrSecret: string }, preview?: {origin:string;password:string}) {
  const { d, users, temples, item, price, n } = await generateKarnataka(now,secrets,preview);
  const [live,empty] = temples;
  const data = new Map<string,Document[]>();
  const put = (name: string, rows: Document[]) => {
    if (!rows.length) return;
    if (data.has(name)) throw Error('Duplicate dataset '+name);
    data.set(name,rows);
  };
  const team = users.filter(u=>u.assignments.some(a=>a.institution===live.id));
  const state = users.filter(u=>u.assignments.some(a=>a.institution===live.stateScope));
  const members = new Map<string,string>();
  const originals = demoPersonas({MYPRAYER_DEMO_ROSTER:'synthetic'},()=>now).accounts;
  const holder = (role?:string) => users.find(u=>u.assignments.some(a=>a.role===role && a.institution!==empty.id));
  const overrides:Record<string,number> = {
    'demo-operator':0,'demo-second-custodian':2,'demo-second-priest':7,'demo-second-cleaner':8,
    'demo-committee-member-1':5,'demo-committee-member-2':4,'demo-gov-second-auditor':9,
    'demo-sanitation-inspector':9,'demo-second-marshal':2,'demo-parking-attendant':7,
    'demo-second-barber':8,'demo-barber':4,'demo-crew-1':6,'demo-crew-2':7,
  };
  for(const a of originals.values()){
    const local = a.assignments.filter(x=>x.institution===live.id || x.institution===live.stateScope);
    const u = team[overrides[a.personId]] ?? holder(local[0]?.role);
    if(u) members.set(a.personId,u.personId);
  }
  for(let i=1;i<=3;i++) members.set('demo-gov-parishat-'+i,state[i].personId);
  const replacements = new Map([...members, ['Synthetic Temple A',live.name], ['Synthetic Donor One','Sharada Rao'],
    ['Synthetic Donor Two','Kiran Bhat'],['Synthetic staff member',team[7].displayName!],
    ['Synthetic contract worker',team[6].displayName!],['Synthetic volunteer (inducted)','Shruthi Hegde'],
    ['Synthetic volunteer (not yet inducted)','Ajay Patil']] as [string,string][]);
  const project = <T>(row:T):T => JSON.parse(JSON.stringify(row,(_key,value)=>{
    if (typeof value!=='string') return value;
    if (replacements.has(value)) return replacements.get(value);
    return value.replace(/demo-[a-z0-9-]+/g,s=>members.get(s)??s).replaceAll('Synthetic Temple A',live.name);
  }));
  const other = (row: unknown) => /syn-temple-[bc]|@temple-[bc]\b|TR-SYN-STATE-00000[23]|Synthetic Temple [BC]/.test(JSON.stringify(row));
  const collect = (names:Record<string,string>, source:Record<string,Map<string,unknown>>) => {
    for(const [key,name] of Object.entries(names)) {
      const rows:Document[]=[];
      for (const doc of source[key].values()){
        const r=doc as Document;
        if(r.institution===empty.id || r.templeId===empty.id) continue;
        if(other(r)) {
          if(r.institution===live.id || r.templeId===live.id) throw Error('Mixed fixture '+key);
          continue;
        }
        const target=project(r);
        // One person can hold several original desks. Deliver each notice once.
        if(key==='ritualNotifications' && rows.some(x=>x.dedupeKey===target.dedupeKey)) continue;
        rows.push(target);
      }
      put(name,rows);
    }
  };
  collect(hospitalityCollections,d.hospitalityStore.data);
  collect(fundCollections,d.fundStore.data);
  // Online booking is switched on only by the Executive Officer's request and the District Commissioner's approval, so the fixtures leave it off.
  for (const m of hospitalityModules) if(m!=='onlinebooking' && !data.get(hospitalityCollections.modules)?.some(r=>r.module===m && r.state==='active' && r.templeId===live.id))
    throw Error('Inactive module '+m);
  for(const kind of Object.keys(constraints) as (keyof typeof constraints)[]){
    const rows=data.get(hospitalityCollections[kind])??[];
    for(const keys of constraints[kind]){
      const seen = new Set<string>();
      for(const row of rows){
        if(!keys.every(k=>k in row)) continue;
        const k=JSON.stringify(keys.map(field=>row[field]));
        if(seen.has(k)) throw Error('Duplicate fixture '+kind+' '+keys.join(','));
        seen.add(k);
      }
    }
  }
  const counters = (source:Map<string,number>) => [...source].filter(([id])=>!other(id)).map(([_id,seq])=>({_id,seq}));
  put('hospitality_number_counters',counters(d.hospitalityStore.counters));
  put('fund_receipt_counters',counters(d.fundStore.counters));
  put('ticketing_items',[d.ticketingStore.items.get(item.id)!]);
  put('ticketing_tariffs',[await d.ticketingStore.tariff(price.id) as Document]);
  put('ticketing_slots',[...d.slotStore.slotsById.values()]);
  put('ticketing_holds',[...d.slotStore.holdsById.values()]);
  const b=d.bookingStore, receipts=[...b.receiptsById.values()];
  if(receipts.length!==n || !receipts.length) throw Error('Historical ticket sales incomplete');
  put('ticketing_orders',[...b.orders.values()]);
  put('ticketing_bookings',[...b.bookingsById.values()]);
  put('payment_events',[...b.events.values()]);
  put('ticketing_receipts',receipts);
  put('settlement_ledger',[...b.ledger.values()]);
  const series = new Map<string,number>();
  for(const r of receipts) series.set(live.id+'|'+r.series,Math.max(series.get(live.id+'|'+r.series)??0,r.seq));
  put('ticketing_receipt_counters',counters(series));
  put('ticketing_offering_counters',[{_id:{institution:live.id,offeringId:item.id},code:receipts[0].ticketRange!.code,
    last:Long.fromNumber(receipts.reduce((total,r)=>total+r.quantity,0))}]);
  // Build the initial chain from synthetic inputs only, preserving IDs referenced by transactions.
  let prevHash=genesis;
  const events=d.evidence.events.filter(e=>!other(e)).sort((a,b)=>a.at.localeCompare(b.at)).map((event,i)=>{
    const {hash:_,...body}=project(event);
    if(event.actor?.startsWith('demo-') && event.role){
      const mapped = users.find(u=>u.personId===body.actor && u.assignments.some(a=>a.role===event.role)) ?? holder(event.role);
      if(mapped) {
        body.actor=mapped.personId;
        body.assignmentId=mapped.assignments.find(a=>a.role===event.role)!.id;
      }
    }
    body.seq=i+1; body.prevHash=prevHash;
    prevHash=hashEvent(body);
    return {...body,hash:prevHash};
  });
  if(!verifyChain(events).ok) throw Error('Invalid synthetic evidence');
  put('staff_evidence',events.map(e=>({...e,outbox:{status:'pending',attempts:0,row:toMartRow(e)}})));
  for(const [name,rows] of data) if(other(rows)) throw Error('Secondary temple data in '+name);
  const devices = syntheticDevices([live.id]);
  put('ticketing_counters',[devices.counters[0]]);
  put('ticketing_printers',[devices.printers[0]]);
  put('staff_accounts',users);
  put('temple_registry',temples);
  put('temple_registry_counters',[{_id:live.stateScope,seq:Math.max(...temples.map(t=>Number(t.registryCode.slice(-6))))}]);
  put('ministry_temple_summary',temples.map(t=>({id:t.id,institution:t.id,name:t.name,jurisdiction:t.jurisdiction,stateScope:t.stateScope,inspection:'Current',exceptions:0,synthetic:true})));
  const serialized=JSON.stringify([...data.values()]);
  const photos=[...d.imageObjects.objects].filter(([key])=>serialized.includes(key));
  if(preview){
    d.useDirectory(users,temples.map(t=>({id:t.id,institution:t.id,name:t.name,jurisdiction:t.jurisdiction,stateScope:t.stateScope,inspection:'Current',exceptions:0})));
    d.registryStore.temples.clear();
    for(const t of temples) d.registryStore.temples.set(t.id,t);
    for(const store of [d.hospitalityStore,d.fundStore]){
      for(const table of Object.values(store.data) as Map<string,Document>[]){
        for(const [key,row] of [...table]){
          if(other(row) || other(key)) table.delete(key);
          else { table.delete(key); table.set(project(key),project(row)); }
        }
      }
      for(const key of store.counters.keys()) if(other(key)) store.counters.delete(key);
    }
    const notices=new Set(data.get(hospitalityCollections.ritualNotifications)?.map(row=>row.id));
    for(const [key,row] of d.hospitalityStore.data.ritualNotifications) if(!notices.has(row.id)) d.hospitalityStore.data.ritualNotifications.delete(key);
    d.evidence.events.splice(0,d.evidence.events.length,...events);
    d.evidence.outbox.splice(0,d.evidence.outbox.length,...events.map(e=>({eventId:e.id,seq:e.seq,row:toMartRow(e),status:'pending' as const,attempts:0})));
    for(const key of d.imageObjects.objects.keys()) if(!serialized.includes(key)) d.imageObjects.objects.delete(key);
  }
  return {data,photos,users,temples,server:preview?d.server:undefined};
}
