import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

// Load the same browser code the staff shell serves. Use a minimal document for the
// startup hooks and supply the individual table and controls to the functions below.
const source = readFileSync(new URL('../assets/staff/palette.js', import.meta.url), 'utf8');
function controls() {
  const title = { textContent: '' };
  const empty = { dataset: {}, querySelector: () => title, matches: () => true, remove() { wrap.nextElementSibling = null; } };
  const wrap = { nextElementSibling: null as typeof empty | null, after(el: typeof empty) { this.nextElementSibling = el; } };
  const document = { body: { dataset: {} }, querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, createElement: () => empty };
  const api = runInNewContext(source + '\n({tableParam, updateTableParam, sortTable, filterTable})', {
    document, navigator: { platform: '' }, location: { href: 'https://example.test/temple' }, URL, HTMLAnchorElement: class {},
  });
  const original = [['Lotus', '₹1,25,000', 'Pending'], ['Hill', '₹500', 'Active'], ['River', '₹2,100', 'Pending']]
    .map(values => ({ hidden: false, cells: values.map(textContent => ({ textContent, dataset: {} })) }));
  const body = { rows: [...original], append(...rows: typeof original) { this.rows = rows; } };
  const cells = original[0].cells.map(() => ({ sort: '', setAttribute(_: string, v: string) { this.sort = v; }, removeAttribute() { this.sort = ''; } }));
  const table = { tBodies: [body], tHead: { rows: [{ cells }] }, closest: () => wrap };
  const count = { textContent: '' }, clear = { hidden: false };
  const tools = { nextElementSibling: wrap, querySelector: (s: string) => s === '.table-count' ? count : s === 'kbd' ? {} : clear };
  return { api, original, body, cells, count, clear, title, wrap, sort: (dir: string) => api.sortTable(table, original, 1, dir),
    filter: (query: string) => api.filterTable(table, tools, query) };
}

test('sorting and filtering keep independent URL entries for each table and preserve the page filters', () => {
  const { api } = controls();
  const state = new URLSearchParams('day=2026-12-12&sort=0.1.asc&find=0.100.50');
  api.updateTableParam(state, 'find', 1, 'room A & B');
  api.updateTableParam(state, 'sort', 1, '2.desc');
  const restored = new URLSearchParams(state.toString());
  assert.equal(api.tableParam(restored, 'find', 0), '100.50');
  assert.equal(api.tableParam(restored, 'find', 1), 'room A & B');
  assert.equal(api.tableParam(restored, 'sort', 0), '1.asc');
  api.updateTableParam(restored, 'sort', 0, '');
  api.updateTableParam(restored, 'find', 0, '');
  assert.equal(restored.get('sort'), '1.2.desc');
  assert.equal(restored.get('find'), '1.room A & B');
  assert.equal(restored.get('day'), '2026-12-12');
});

test('currency sorts numerically, keeps the active filter and cycles back to the initial order', () => {
  const { filter, sort, body, cells, original, count } = controls();
  filter('pending');
  sort('asc');
  assert.deepEqual(body.rows, [original[1], original[2], original[0]]);
  assert.equal(body.rows[0].hidden, true);
  assert.equal(count.textContent, '2 of 3 rows');
  assert.equal(cells[1].sort, 'ascending');
  sort('desc');
  assert.deepEqual(body.rows, [original[0], original[2], original[1]]);
  sort('');
  assert.equal(cells[1].sort, '');
  assert.deepEqual(body.rows, original);
});

test('filter accepts words across columns, handles Indian digit grouping and clears a no-match state', () => {
  const { filter, original, count, clear, title, wrap } = controls();
  filter('125000 LOTUS pending');
  assert.equal(count.textContent, '1 of 3 rows');
  assert.equal(original[0].hidden, false);
  filter('Unknown');
  assert.equal(count.textContent, '0 of 3 rows');
  assert.match(title.textContent, /Unknown/);
  assert.equal(clear.hidden, false);
  filter('');
  assert.equal(clear.hidden, true);
  assert.equal(count.textContent, '3 rows');
  assert.equal(wrap.nextElementSibling, null);
  assert.ok(original.every(row => !row.hidden));
});
