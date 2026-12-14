import assert from 'node:assert/strict';
import test from 'node:test';

const script = new URL('../assets/staff/section-tabs.js', import.meta.url);
const { counts } = await import(script.href);

function row(statuses: string[], explicit?: boolean, hidden = false) {
  return {
    closest: () => hidden,
    parentElement: { closest: () => null },
    querySelector: (s: string) => s === '[data-tab-attention]' && explicit !== undefined
      ? { dataset: { tabAttention: String(explicit) } } : null,
    querySelectorAll: () => statuses.map(textContent => ({ textContent, matches: () => false })),
  };
}
function board(rows: ReturnType<typeof row>[], table = true) {
  return { matches: () => false, querySelector: () => table, querySelectorAll: () => rows };
}

test('tab totals count each visible record once and follow filters', () => {
  const rows = [row(['Pending approval', 'Overdue']), row(['Approved']), row(['Unpaid'], undefined, true)];
  assert.deepEqual(counts(board(rows)), { green: 1, red: 1 });
  assert.deepEqual(counts(board([])), { green: 0, red: 0 });
  assert.equal(counts(board([], false)), null);
});

test('current workflow flags override historical warnings and neutral labels', () => {
  assert.deepEqual(counts(board([row(['Overdue'], false), row(['Authorised'], true), row(['Closed'])])), { green: 2, red: 1 });
});

test('waiting tasks need attention while other groups stay green', () => {
  const tasks = (group: string) => ({ matches: () => true, dataset: {group}, querySelectorAll: () => [{}, {}] });
  assert.deepEqual(counts(tasks('waiting')), {green: 0, red: 2});
  assert.deepEqual(counts(tasks('moving')), {green: 2, red: 0});
});

test('compact tables use the status column and ignore similar text in names', () => {
  const compact = (status: string) => ({
    ...row([]),
    closest: (selector: string) => selector === 'table' ? { tHead: {rows: [{cells: [{textContent:'Name'}, {textContent:'Status'}]}]} } : null,
    cells: ['Pending work', status].map((textContent, cellIndex) => ({textContent, cellIndex, dataset: {}, matches: () => false})),
  });
  assert.deepEqual(counts({...board([]), querySelectorAll: () => [compact('Approved'), compact('Awaiting approval')]}), {green: 1, red: 1});
});

test('a counter without a working printer needs attention even if it is active',()=>{
  const devices=[true,false].map(blocked=>({dataset:{counterStatus:'active'},closest:()=>null,querySelector:(s:string)=>blocked && s==='[data-print-setup]'}));
  assert.deepEqual(counts({matches:()=>false,querySelector:()=>null,querySelectorAll:(s:string)=>s.includes('counter-status')?devices:[]}),{green:1,red:1});
});

test('approval links locate the matching decision even when a different action mentions the same record', async () => {
  const { approvalControl } = await import(script.href);
  const form = (action:string, value:string) => ({getAttribute:()=>action, querySelectorAll:()=>[{value,action}]});
  const body = {querySelectorAll:()=>[form('/v1/roster/return','roster:1'),form('/v1/roster/approve','roster:2'),
    form('/v1/roster/approve','roster:1'),form('/v1/procurement/orders/decide','order:1')]};
  assert.equal(approvalControl(body,'roster:1').action,'/v1/roster/approve');
  assert.equal(approvalControl(body,'order:1').action,'/v1/procurement/orders/decide');
  assert.equal(approvalControl(body,'missing'),undefined);
});
