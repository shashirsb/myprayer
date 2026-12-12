import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

const source = readFileSync(new URL('../assets/staff/drawer.js', import.meta.url), 'utf8');
const changed = runInNewContext(source.slice(source.indexOf('function changed('),source.indexOf('function markDraft('))+'changed');
const matches = (selector:string) => selector !== ':disabled';
test('implicit select defaults, disabled first option, multiple selections and undo', () => {
  const options = [true,false,false].map(disabled=>({matches:()=>disabled,defaultSelected:false,selected:false}));
  const select = {tagName:'SELECT',matches,options,selectedIndex:1,size:0,multiple:false};
  const form = {elements:[select]};
  assert.equal(changed(form),false);
  select.selectedIndex=2;
  assert.equal(changed(form),true);
  options[2]!.defaultSelected=true;
  assert.equal(changed(form),false);
  select.multiple=true;
  assert.equal(changed(form),true);
  options[2]!.selected=true;
  assert.equal(changed(form),false);
});
test('reverting text and checkboxes clears the draft',()=>{
  const field={value:'',defaultValue:'',matches};
  const box={type:'checkbox',checked:true,defaultChecked:false,matches};
  const form={elements:[field,box]};
  assert.equal(changed(form),true);
  box.checked=false;
  field.value='Draft';
  assert.equal(changed(form),true);
  field.value='';
  assert.equal(changed(form),false);
});
test('only clear forms unchanged since a save began',()=>{
  const cleared:object[]=[];
  const {savedForms,revisions}=runInNewContext(source.slice(source.indexOf('const revisions ='),source.indexOf('function deferRefresh('))+'({savedForms,revisions})',
    {markDraft:(form:object)=>cleared.push(form),syncDrafts(){}});
  const first={id:1},second={id:2};
  const finish=savedForms([first,second]);
  revisions.set(second,1);
  finish();
  assert.deepEqual(cleared,[first]);
});
test('Back returns to the edited entry and only replays the move after discard',async()=>{
  const moves:number[]=[];
  let pop!:(event:object)=>Promise<void>;
  let discard!:()=>void;
  const stack=[{},{}];
  runInNewContext(source.slice(source.indexOf('let restoreTraversal'),source.indexOf("document.addEventListener('click'",source.indexOf('let restoreTraversal'))),{
    addEventListener:(_:string,cb:typeof pop)=>{pop=cb;},history:{go:(n:number)=>moves.push(n)},
    stack,unsaved:true,loading:0,ignorePop:0,guard:(cb:()=>void)=>{discard=cb;},
  });
  await pop({state:{drawer:1}});
  await pop({state:{drawer:2}});
  assert.deepEqual(moves,[1]);
  assert.equal(stack.length,2);
  discard();
  assert.deepEqual(moves,[1,-1]);
});
