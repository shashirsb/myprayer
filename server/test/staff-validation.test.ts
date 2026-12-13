import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../assets/staff/drawer.js', import.meta.url), 'utf8');
function fixture() {
  const notes = new Map<string, {textContent:string}>();
  const listeners = new Map<string, (event:object)=>void>();
  const document = {
    addEventListener(name:string, handler:(event:object)=>void) { listeners.set(name,handler); },
    getElementById(id:string) { return notes.get(id); },
    createElement() { return {id:'',dataset:{},remove(){notes.delete(this.id);}}; },
  };
  let recovery: {remove():void} | null = null;
  const resolutionForForm = () => ({ remove() { recovery = null; } });
  const reveal = runInNewContext(source.slice(source.indexOf('let fieldNoteId'),source.indexOf('// The rows of the list')) + 'revealFormError', {document,queueMicrotask,resolutionForForm});
  const error = {closest: (): object => form, after(panel: {remove():void}) { recovery = panel; }, textContent:'',isConnected:true,focused:false,focus(){this.focused=true;},scrollIntoView(){}};
  const form = {matches:()=>true,querySelector:(key:string)=>key === '[data-recovery]' ? recovery : error,querySelectorAll:()=>form.elements,elements:[] as object[]};
  const attrs = new Map([['aria-describedby','amount-hint']]);
  const wrap = {insertAdjacentElement(_:string,note:{id:string,textContent:string}){notes.set(note.id,note);}};
  const field = {
    form, dataset:{}, type:'text',name:'amount',validity:{patternMismatch:true},validationMessage:'Bad format',
    willValidate:true, matches:(s:string)=>s.includes(':enabled'),closest:()=>wrap,
    getAttribute:(k:string)=>attrs.get(k),setAttribute:(k:string,v:string)=>attrs.set(k,v),removeAttribute:(k:string)=>attrs.delete(k),
    getClientRects:()=>[{}],focused:false,focus(){this.focused=true;},scrollIntoView(){},...wrap,
  };
  form.elements.push(field);
  const fire=(name:string,target:object=field)=>listeners.get(name)!({target});
  return {notes,error,form,attrs,field,fire,reveal};
}
test('tariff feedback stays linked with existing help and clears after correction', () => {
  const {notes,attrs,field,fire}=fixture();
  fire('invalid');
  fire('invalid');
  assert.equal(notes.size,1);
  assert.match([...notes.values()][0]!.textContent,/500\.00/);
  assert.match(attrs.get('aria-describedby')!,/^amount-hint staff-field-note-/);
  field.validationMessage='';
  fire('input');
  assert.equal(notes.size,0);
  assert.equal(attrs.get('aria-describedby'),'amount-hint');
  assert.ok(!attrs.has('aria-invalid'));
});
test('radio groups get one note and a reset removes it', async () => {
  const {notes,form,field,fire}=fixture();
  field.type='radio';
  field.name='policy';
  const second={...field,dataset:{}};
  form.elements.push(second);
  fire('invalid');
  fire('invalid',second);
  assert.equal(notes.size,1);
  fire('reset',form);
  await Promise.resolve();
  assert.equal(notes.size,0);
});
test('server feedback focuses the named field or falls back to the form alert', () => {
  const {notes,error,field,form,fire,reveal}=fixture();
  error.textContent='Check the amount.';
  reveal(error,field);
  assert.ok(field.focused);
  assert.ok(form.querySelector('[data-recovery]'));
  assert.equal(notes.size,1);
  field.validationMessage='';
  fire('change');
  assert.equal(error.textContent,'');
  assert.equal(form.querySelector('[data-recovery]'),null);
  assert.equal(notes.size,0);
  error.textContent='Please reload.';
  reveal(error);
  assert.ok(error.focused);
});
