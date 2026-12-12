import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../assets/staff/drawer.js', import.meta.url), 'utf8');
const filterMenu = runInNewContext(source.slice(source.indexOf('function filterMenu('), source.indexOf('function mobileMenu(')) + 'filterMenu');

function menu() {
  const status = { textContent: '' };
  function section(title: string, labels: string[], open: boolean) {
    const group = { open, dataset: {}, querySelector: () => ({textContent: title}) };
    const links = labels.map(textContent => ({textContent, parentElement: {hidden:false}}));
    return { hidden:false, group, links, querySelector: () => title ? group : null, querySelectorAll: () => links };
  }
  const overview = section('', ['Overview'], false);
  const tickets = section('E-ticketing', ['Setup and catalogue', 'Add item'], false);
  const access = section('Identity & Access', ['Staff assignments'], true);
  const lists = [{children:[overview, tickets],hidden:false},{children:[access],hidden:false}];
  const pane = {scrollTop:200,querySelectorAll:()=>lists,querySelector:()=>status};
  return { pane, overview, tickets, access, lists, status };
}
test('mobile menu combines group and destination words across assigned links', () => {
  const {pane, overview, tickets, lists, status} = menu();
  filterMenu(pane, '  ITEM   ticket ');
  assert.equal(status.textContent, '1 destination');
  assert.equal(overview.hidden, true);
  assert.equal(tickets.group.open, true);
  assert.deepEqual(tickets.links.map(a=>a.parentElement.hidden),[true,false]);
  assert.equal(lists[1].hidden,true);
  filterMenu(pane,'access');
  assert.equal(lists[1].hidden,false);
  assert.equal(pane.scrollTop,0);
});
test('clearing a menu search restores open sections after multiple queries and no results', () => {
  const {pane, overview, tickets, access, lists, status} = menu();
  filterMenu(pane,'ticket');
  assert.equal(status.textContent,'2 destinations');
  filterMenu(pane,'unknown');
  assert.match(status.textContent,/No matches/);
  assert.ok(lists.every(list=>list.hidden));
  filterMenu(pane,' ');
  assert.equal(status.textContent,'');
  assert.equal(overview.hidden,false);
  assert.equal(tickets.group.open,false);
  assert.equal(access.group.open,true);
  assert.ok(lists.every(list=>!list.hidden));
  assert.ok(tickets.links.every(link=>!link.parentElement.hidden));
});
