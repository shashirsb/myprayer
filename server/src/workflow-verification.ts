import { randomUUID } from 'node:crypto';
import { AccessError } from './access.ts';
import type { Assignment } from './roles.ts';
import { policyVersion, roleDecision } from './roles.ts';
import type { Workforce } from './assets.ts';
import type { FundAccess } from './fund-core.ts';
import type { HospitalityStore, HospitalityTx, Kind, Kinds } from './hospitality-store.ts';
import { byKind, checks, fundKinds, type Check } from './verification-rules.ts';
import { drawer, escapeHtml as e } from './drawer.ts';

// reason (combined only): 'checker_is_eo' when every possible checker is the Executive Officer who decides anyway, 'no_independent_checker'
// when nobody but the requester or the EO could check. Both pass the request straight to the EO (same-person rule, src/escalation.ts).
export type Stamp = { id:string; state:'waiting'|'combined'|'verified'; maker:string; by?:string; at:string; reason?:'checker_is_eo'|'no_independent_checker' };
type Row = Record<string,unknown> & {id:string; institution:string; jurisdiction?:string; status:string; workflowCheck?:Stamp};
const row = (r:object) => r as Row;
// Refunds end with the Executive Officer at every temple that has one (Shashi, 2026-12-14), so their first-level check is given
// under either template; every other check belongs to temples where the EO decides.
const everyTemple = (rule:Check) => rule.kind==='refunds';
export function eligible(a:Assignment,rule:Check,r:Row,person:string,now:Date) {
  return (!!a.eoFinal || everyTemple(rule)) && !a.contract && !a.delegation && !a.revoked && a.validFrom<=now && (!a.validUntil || a.validUntil>now)
    // A case binding (an appointed administrator's governance cases) limits case actions only; checks are not case actions.
    && !a.workOrderId && !a.station && !a.shift &&
    !!roleDecision(a,rule.permission,{institution:r.institution,jurisdiction:r.jurisdiction},person,now);
}

type Person = Awaited<ReturnType<Workforce>>[number];
const isEo = (p:Person,institution:string) => p.assignments.some(a=>a.institution===institution && a.role==='executive-officer' && !a.revoked);
const checkersOf = (rule:Check,r:Row,people:Person[],at:Date) => people.filter(p=>p.enabled && !('developmentTester' in p && p.developmentTester) &&
  p.assignments.some(a=>eligible(a,rule,r,p.personId,at)));
// People who can give the check on a request by `maker`: not the maker and not the Executive Officer (who makes the final decision).
export async function independentCheckers(rule:Check,institution:string,jurisdiction:string|undefined,maker:string,staff:Workforce,at:Date) {
  const r={id:'',institution,jurisdiction,status:String(rule.status)} as Row;
  return checkersOf(rule,r,await staff(institution),at).filter(p=>p.personId!==maker && !isEo(p,institution)).map(p=>p.personId);
}

// Routing is fixed at submission. Losing an assignment later cannot waive an outstanding check.
export async function routeCheck(rule:Check,r:Row,staff:Workforce,at:Date):Promise<Stamp|undefined> {
  const maker=r[rule.maker];
  if (typeof maker !== 'string' || !maker || r.status!==rule.status) return;
  const people=await staff(r.institution);
  const all=checkersOf(rule,r,people,at);
  // Same-person rule: a checker who is also the temple's Executive Officer decides anyway, so the check is not theirs to give.
  const holders=all.filter(p=>!isEo(p,r.institution));
  if (!holders.length) return all.length ? {id:randomUUID(),state:'combined',maker,at:at.toISOString(),reason:'checker_is_eo'} : undefined;
  const state=holders.some(p=>p.personId===maker)?'combined':'waiting';
  return {id:randomUUID(),state,maker,at:at.toISOString()};
}

export function evidence(rule:Check,r:Row,check:Stamp) {
  return {institution:r.institution,jurisdiction:r.jurisdiction,actor:check.by ?? check.maker,
    action:'workflow.verification.'+check.state,record:r.id,correlation:check.id,at:new Date(check.at),
    outcome:'allowed' as const,policyVersion,detail:{workflow:rule.kind,reason:check.state==='combined'?check.reason ?? 'maker_is_verifier':check.state}};
}

// Keep the check on the same document as the request. The original conditional writes,
// authority limits, evidence and transaction rollback remain authoritative.
export function routedStore(source:HospitalityStore,staff:Workforce):HospitalityStore {
  return {...source,transact:run=>source.transact(async tx=>{
    const barred=new Set<string>(), actors=new Set<string>();
    const routed:HospitalityTx={...tx,
      async append(event) {
        if (event.outcome==='allowed') actors.add(event.actor);
        await tx.append(event);
      },
      async insert(kind,doc) {
        const rule=byKind.get(kind), r=row(doc);
        if (!rule || r.status!==rule.status) return tx.insert(kind,doc);
        const check=await routeCheck(rule,r,staff,tx.now());
        const result=await tx.insert(kind,check?{...doc,workflowCheck:check}:doc);
        if (check && result==='saved') await tx.append(evidence(rule,r,check));
        return result;
      },
      async update(kind,key,expect,set,unset) {
        const rule=byKind.get(kind);
        if (rule && [...Object.keys(set),...unset??[]].some(k=>k.split('.')[0]==='workflowCheck'))
          throw new AccessError(403,'permission_denied');
        if (!rule) return tx.update(kind,key,expect,set,unset);
        const found=await tx.get(kind,key);
        if (!found) return false;
        const old=row(found), next={...old,...set} as Row;
        const check=old.workflowCheck;
        if (old.status===rule.status && check && next.status!==old.status &&
          !['cancelled','withdrawn','lapsed','superseded'].includes(next.status)) {
          if (check.state==='waiting') throw new AccessError(409,'workflow_verification_required');
          barred.add(check.maker);
          if (check.by) barred.add(check.by);
        }
        // A correction after verification needs a fresh check, even when the same approver is still assigned.
        if (next.status===rule.status && (old.status!==next.status || check)) {
          const updated=old.status===next.status && check
            ? {...check,id:randomUUID(),at:tx.now().toISOString(),state:check.state==='combined'?'combined' as const:'waiting' as const,by:undefined}
            : await routeCheck(rule,next,staff,tx.now());
          if (updated) {
            const ok=await tx.update(kind,key,expect,{...set,workflowCheck:updated},unset);
            if(ok) await tx.append(evidence(rule,next,updated));
            return ok;
          }
        }
        return tx.update(kind,key,expect,set,unset);
      },
      async updateMany(kind,keys,expect,set,unset) {
        if (!byKind.has(kind)) return tx.updateMany(kind,keys,expect,set,unset);
        let n=0;
        for(const key of keys) if(await routed.update(kind,key,expect,set,unset)) n++;
        return n;
      }
    };
    const result=await run(routed);
    if (barred.size && (!actors.size || [...actors].some(id=>barred.has(id)))) throw new AccessError(403,'independent_approver_required');
    return result;
  })};
}

const summary=(r:Row)=>['number','code','ticketNumber','receiptNumber','kind','requestedEffectiveFrom','targetName','ingredientName','quantity','unit','effectiveFrom','period','amountMinor','estimateMinor','allottedMinor','grossMinor','payableMinor','totalMinor','bookValueMinor'].flatMap(k=>{
  const value=r[k];
  if(typeof value!=='string' && typeof value!=='number') return [];
  const label=k.replace(/Minor$/,'').replace(/[A-Z]/g,c=>' '+c.toLowerCase());
  return [label+' '+(k.endsWith('Minor') && typeof value==='number'?'₹'+(value/100).toFixed(2):String(value))];
}).join(' · ');

// Both stores implement identical transaction operations. Keep fund-only keys inside the fund adapter.
import type { FundStore } from './funds-store.ts';
const originalFunds=new WeakMap<FundStore,FundStore>();
export function routedFunds<T extends FundStore>(store:T,staff:Workforce):T {
  const routed=routedStore(store as unknown as HospitalityStore,staff) as unknown as T;
  originalFunds.set(routed,store);
  return routed;
}
export function verificationDesk(base:HospitalityStore,access:FundAccess,clock:()=>Date,funds?:FundStore) {
  if(funds) funds=originalFunds.get(funds) ?? funds;
  const storeFor=(kind:string)=>fundKinds.has(kind)?funds as unknown as HospitalityStore|undefined:base;
  return {
    async list(session:string) {
      const {assignment:a,personId}=await access.activeActor(session);
      if(!a?.eoFinal || a.contract || a.delegation) throw new AccessError(403,'permission_denied');
      const rows:{kind:string;workflow:string;id:string;check:string;at:string;details:string;canVerify:boolean}[]=[];
      for(const rule of checks.filter(x=>a.permissions.includes(x.permission)||a.role==='executive-officer' && a.permissions.includes(x.decision))) {
        const source=storeFor(rule.kind);
        if(!source) continue;
        const pending=await source.find(rule.kind as Kind,{institution:a.institution,status:rule.status,'workflowCheck.state':'waiting'});
        for(const record of pending) {
          const r=row(record), check=r.workflowCheck!;
          if (a.jurisdiction && r.jurisdiction!==a.jurisdiction) continue;
          const canVerify=eligible(a,rule,r,personId,clock()) && personId!==check.maker;
          if (!canVerify && a.role!=='executive-officer') continue;
          rows.push({kind:rule.kind,workflow:rule.workflow,id:r.id,check:check.id,at:check.at,details:summary(r),canVerify});
        }
      }
      return rows.sort((a,b)=>a.at.localeCompare(b.at));
    },
    async verify(session:string,body:Record<string,unknown>) {
      const {assignment:a,personId}=await access.activeActor(session);
      const rule=byKind.get(String(body.kind));
      if (!a || !rule || typeof body.id!=='string' || typeof body.check!=='string') throw new AccessError(400,'invalid_request');
      const id=body.id;
      const source=storeFor(rule.kind);
      if(!source) throw new AccessError(404,'not_found');
      return source.transact(async tx=>{
        const found=await tx.get(rule.kind as Kind,id), at=tx.now();
        if (!found || !eligible(a,rule,row(found),personId,at)) throw new AccessError(403,'permission_denied');
        const r=row(found), prior=r.workflowCheck;
        if (!prior || prior.id!==body.check || prior.state!=='waiting' || r.status!==rule.status) throw new AccessError(409,'workflow_review_changed');
        if (prior.maker===personId) throw new AccessError(403,'self_review_refused');
        const check:Stamp={...prior,state:'verified',by:personId,at:at.toISOString()};
        const ok=await tx.update(rule.kind as Kind,id,{institution:a.institution,status:rule.status,'workflowCheck.id':prior.id,'workflowCheck.state':'waiting'},
          {workflowCheck:check} as Partial<Kinds[Kind]>);
        if(!ok) throw new AccessError(409,'workflow_review_changed');
        await tx.append({...evidence(rule,r,check),role:a.role,assignmentId:a.id});
        return {verified:true};
      });
    }
  };
}
type QueueRow=Awaited<ReturnType<ReturnType<typeof verificationDesk>['list']>>[number];
const queueDay=(iso:string)=>new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}).format(new Date(iso));
const queueChip=(text:string,tone:'ok'|'neutral')=>'<span class="chip chip-'+tone+'">'+e(text)+'</span>';
function queueCard(r:QueueRow,contacts:Map<string,string[]>) {
  const people=contacts.get(r.kind) ?? [];
  const head='<div class="verify-card-head"><h4>'+e(r.workflow)+'</h4>'+(r.canVerify?queueChip('Ready for you','ok'):queueChip('Waiting for a verifier','neutral'))+'</div>'+
    '<p class="verify-details">'+e(r.details)+'</p>'+
    '<p class="verify-meta"><span class="verify-ref">'+e(r.id)+'</span><span>Submitted '+e(queueDay(r.at))+'</span></p>';
  const action=r.canVerify ?
    '<form data-drawer-form data-form="workflow-verify" method="post" action="/v1/workflow/verify">'+
      ['kind','id','check'].map(k=>'<input type="hidden" name="'+k+'" value="'+e(r[k as 'id'|'kind'|'check'])+'">').join('')+
      '<button type="submit">I checked this request</button><p role="alert" data-form-error></p></form>' :
    '<div class="verify-contacts"><strong>Who can check it</strong>'+(people.length ?
      '<ul>'+people.map(p=>'<li>'+e(p)+'</li>').join('')+'</ul>' :
      '<p>No verifier is assigned for this workflow yet. Ask the access administrator to assign one.</p>')+'</div>';
  return '<li class="verify-card" data-verify-state="'+(r.canVerify?'ready':'waiting')+'">'+head+action+'</li>';
}
export function verificationPage(name:string,rows:QueueRow[],contacts:Map<string,string[]>=new Map()) {
  const ready=rows.filter(r=>r.canVerify), waiting=rows.filter(r=>!r.canVerify);
  const flow='<ol class="verify-flow" aria-label="How a shared request is decided">'+
    [['Maker','Submits the request'],['Verifier','One person checks it against the original record'],['Executive Officer','Approves or rejects it']]
      .map(([who,what],i)=>'<li'+(i===1?' aria-current="step"':'')+'><b>'+who+'</b><span>'+what+'</span></li>').join('')+'</ol>';
  const counts='<nav class="count-links" aria-label="Verification queue"><a href="#verify-ready"><strong>'+ready.length+'</strong> Ready for you to check</a>'+
    (waiting.length ? '<a href="#verify-waiting"><strong>'+waiting.length+'</strong> Waiting for another verifier</a>' : '')+'</nav>';
  const list=(id:string,title:string,hint:string,items:QueueRow[],none:string)=>
    '<section class="verify-group" id="'+id+'"><h3>'+e(title)+'</h3><p class="verify-hint">'+e(hint)+'</p>'+
    (items.length ? '<ul class="verify-list">'+items.map(r=>queueCard(r,contacts)).join('')+'</ul>' : '<p class="empty">'+e(none)+'</p>')+'</section>';
  const body=flow+'<p class="note">Compare the reference and details with the original record. If anything is wrong, do not check it: ask the maker to correct it. The maker and the verifier cannot decide the request.</p>'+
    (rows.length ? counts+
      list('verify-ready','Ready for you to check','Select I checked this request once you have compared it. A colleague may check it first; the queue then updates.',ready,'Nothing is waiting for your check.')+
      (waiting.length ? list('verify-waiting','Waiting for another verifier','You cannot check these yourself. The people listed can.',waiting,'') : '') :
      '<div class="empty-state"><p class="empty-title">No requests waiting for verification.</p><p class="empty">New shared requests appear here when a maker submits them.</p></div>');
  return drawer({id:'page-title',title:'Verification queue',subtitle:name,close:'/temple',body});
}

// Ticket and policy services use dedicated stores. Their proposals are immutable until decision.
import type { EvidenceInput } from './evidence.ts';
import { counterChecks } from './verification-rules.ts';
type Proposal={id:string;institution:string;jurisdiction?:string;status:string;workflowCheck?:Stamp;expiresAt?:string};
export interface ReviewStore {
  pendingChecks?(institution:string,status:string):Promise<Proposal[]>;
  markChecked?(r:Proposal,check:Stamp,event:EvidenceInput):Promise<boolean>;
}
// The same handoff is displayed on a work card, a queue and an individual decision.
export function counterWait(r: {requestedBy:string;workflowCheck?:Stamp}, person:string, authorized=true) {
  if (r.workflowCheck?.state === 'waiting') return 'Waiting for the Workflow Verifier. The Executive Officer decides next.';
  if (r.requestedBy === person) return 'You requested this. Another authorized person must decide.';
  if (r.workflowCheck?.by === person || r.workflowCheck?.maker === person) return 'An independent approver must decide after verification.';
  if (!authorized) return 'Waiting for an approver with authority for this request.';
  return '';
}

// A temple where the Executive Officer decides: an eoFinal assignment there and no active appointed administrator (a legacy
// appointed-administrator temple keeps its single independent approval until the owner decides otherwise).
export function eoFinalTemple(people:{assignments:{eoFinal?:boolean;institution:string;role:string;revoked?:string|boolean;validUntil?:string}[]}[],institution:string) {
  const here=people.flatMap(p=>p.assignments).filter(a=>a.institution===institution && !a.revoked);
  // An appointed administrator under the EO-final template prepares and checks (first-level refund check) and leaves the decision to the
  // EO, so only a non-EO-final appointed administrator makes the temple one where the administrator decides.
  return here.some(a=>a.eoFinal) && !here.some(a=>a.role==='appointed-administrator' && !a.eoFinal);
}
// Refunds: two levels ending with the Executive Officer wherever the temple has a current EO, whichever template it uses.
export function refundsEndWithEo(people:{assignments:{institution:string;role:string;revoked?:string|boolean;validUntil?:string}[]}[],institution:string,at=new Date()) {
  return people.flatMap(p=>p.assignments).some(a=>a.institution===institution && a.role==='executive-officer' && !a.revoked &&
    (!a.validUntil || a.validUntil>at.toISOString()));
}
// mandatory (refunds): at a temple with an Executive Officer (refundsEndWithEo), the check is always required and is
// never combined with the request, even when no verifier is assigned yet (the record then waits until one is).
export function counterReview(kind:string,store:ReviewStore,access:FundAccess & {verificationStaff?:Workforce},clock:()=>Date,opts:{mandatory?:boolean}={}) {
  const rule=counterChecks.find(x=>x.kind===kind)!;
  return {
    kind,
    async prepare(r:Proposal) {
      if (!access.verificationStaff || !store.markChecked || !store.pendingChecks) return;
      if (opts.mandatory) {
        const maker=row(r)[rule.maker];
        if (typeof maker!=='string' || !maker || r.status!==rule.status) return;
        const people=await access.verificationStaff(r.institution);
        if (refundsEndWithEo(people as never,r.institution,clock())) {
          // Two levels when someone other than the requester and the EO can check (a finance approver or an appointed administrator);
          // otherwise (a small temple, or the EO also holds the checking role) it passes straight to the EO, recorded as such.
          const others=await independentCheckers(rule as Check,r.institution,r.jurisdiction,maker,access.verificationStaff,clock());
          r.workflowCheck=others.length ? {id:randomUUID(),state:'waiting',maker,at:clock().toISOString()}
            : {id:randomUUID(),state:'combined',maker,at:clock().toISOString(),reason:'no_independent_checker'};
          return;
        }
      }
      const check=await routeCheck(rule,row(r),access.verificationStaff,clock());
      if(check) r.workflowCheck=check;
    },
    guard(r:Proposal,person:string) {
      const check=r.workflowCheck;
      if (check?.state==='waiting') throw new AccessError(409,'workflow_verification_required');
      if (check && (check.by===person || check.maker===person)) throw new AccessError(403,'independent_approver_required');
    },
    async list(session:string) {
      const {assignment:a,personId}=await access.activeActor(session);
      if(!(a?.eoFinal || a && everyTemple(rule)) || !store.pendingChecks || a.contract || a.delegation ||
        !(a.permissions.includes(rule.permission) || a.role==='executive-officer' && a.permissions.includes(rule.decision))) return [];
      const records=await store.pendingChecks(a.institution,rule.status);
      return records.flatMap(r=>{
        if(r.institution!==a.institution || a.jurisdiction && r.jurisdiction!==a.jurisdiction ||
          r.workflowCheck?.state!=='waiting' || r.expiresAt && r.expiresAt<=clock().toISOString()) return [];
        const canVerify=eligible(a,rule,row(r),personId,clock()) && personId!==r.workflowCheck.maker;
        if (!canVerify && a.role!=='executive-officer') return [];
        return [{kind,workflow:rule.workflow,id:r.id,check:r.workflowCheck.id,at:r.workflowCheck.at,details:summary(row(r)),canVerify}];
      });
    },
    async verify(session:string,body:Record<string,unknown>) {
      const {assignment:a,personId}=await access.activeActor(session);
      const at=clock();
      if(!a || !a.permissions.includes(rule.permission) || !store.pendingChecks || !store.markChecked) throw new AccessError(403,'permission_denied');
      const r=(await store.pendingChecks(a.institution,rule.status)).find(r=>r.id===body.id);
      if(!r || r.workflowCheck?.state!=='waiting' || r.workflowCheck.id!==body.check ||
         r.expiresAt && r.expiresAt<=at.toISOString()) throw new AccessError(409,'workflow_review_changed');
      if(!eligible(a,rule,row(r),personId,at) || personId===r.workflowCheck.maker) throw new AccessError(403,'permission_denied');
      const check:Stamp={...r.workflowCheck,state:'verified',by:personId,at:at.toISOString()};
      if(!await store.markChecked(r,check,{...evidence(rule,row(r),check),role:a.role,assignmentId:a.id}))
        throw new AccessError(409,'workflow_review_changed');
      return {verified:true};
    }
  };
}
