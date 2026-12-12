import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
const source = readFileSync(new URL('../../site/portal.js', import.meta.url),'utf8');
function directory(searchTerm:string) {
  const functions = source.slice(source.indexOf('const esc='),source.indexOf('function togglePassword')) +
    source.slice(source.indexOf('function illustratedCard'),source.indexOf('function moduleCards')) +
    source.slice(source.indexOf('function directorySearch'),source.indexOf('function servicePage'));
  return runInNewContext(functions+'searchPage()', {searchTerm,temple:'Kabbalamma Temple'});
}
test('directory accepts words in any order and shows all available temples on empty search',()=>{
  for (const term of ['', '  ', 'KARNATAKA  kabba', 'temple Kabbalamma']) {
    assert.match(directory(term),/data-action="visitor-result"/);
  }
});
test('a non-matching query gives a clear way back and escapes the query',()=>{
  const html=directory('"><example>');
  assert.match(html,/No temples found/);
  assert.match(html,/data-action="clear-directory"/);
  assert.doesNotMatch(html,/data-action="visitor-result"|<example>/);
});
