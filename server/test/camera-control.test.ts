import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync(new URL('../assets/staff/step-up.js',import.meta.url),'utf8');
function camera(failure='') {
  type Listener=(event:unknown)=>Promise<void>;
  const events:Record<string,Listener>={};
  const controls=new Map<string,{hidden:boolean;disabled:boolean;textContent:string;dataset:Record<string,string>;play:()=>Promise<void>}>();
  function get(selector:string) {
    if(!controls.has(selector)) controls.set(selector,{hidden:false,disabled:false,textContent:'',dataset:{},play:async()=>{}});
    return controls.get(selector)!;
  }
  let calls=0,stopped=0;
  const box={querySelector:get,dataset:{purpose:'print:syn-counter-01'},isConnected:true};
  runInNewContext(source,{
    URL, window:{addEventListener(){}}, MutationObserver:class{observe(){}},
    document:{addEventListener:(name:string,fn:Listener)=>{events[name]=fn;}},
    fetch:async()=>({ok:failure!=='enroll',json:async()=>failure==='enroll'?{error:'photo_enrollment_required'}:{captureUrl:'https://localhost/#camera-left'}}),
    navigator:{mediaDevices:{getUserMedia:async()=>{
      calls++;
      if(failure) throw {name:failure};
      return {getTracks:()=>[{stop(){stopped++;}}]};
    }}},
  });
  const start=()=>events.click({target:{closest:(selector:string)=>selector==='[data-step-up]'?box:selector==='[data-step-up-start]'?get(selector):null}});
  return {start,get,calls:()=>calls,stopped:()=>stopped,close:()=>events.close({target:{contains:()=>true}})};
}
test('print verification opens the camera after the challenge and stops it on drawer close',async()=>{
  const c=camera();
  await c.start();
  assert.equal(c.calls(),1);
  assert.equal(c.get('[data-step-up-capture]').textContent,'Capture front view');
  await c.close();
  assert.equal(c.stopped(),1);
});
test('missing enrollment and browser camera denial give separate guidance',async()=>{
  for(const [reason,calls,text] of [['enroll',0,/No staff photo/],['NotAllowedError',1,/permission was denied/],['NotReadableError',1,/busy/],['NotFoundError',1,/No camera/]] as const) {
    const c=camera(reason);
    await c.start();
    assert.equal(c.calls(),calls);
    assert.match(c.get('[data-step-up-error]').textContent,text);
    assert.equal(c.get('[data-step-up-start]').disabled,false);
  }
});
