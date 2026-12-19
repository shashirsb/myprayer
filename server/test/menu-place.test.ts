// The side menu keeps its place when a page opens (b189dbf, Shashi 2026-12-19). It was lost once when an e-ticket change set the
// panel's scroll back to the top after its job list loaded (40d201d). Only assets/staff/menu.js may set the panel's scroll outright;
// other scripts may only shift it (+=) to hold the chosen row where it was, or put back the value they read just before (drawer.js menuAt).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../assets/staff/', import.meta.url);

test('menu.js puts the side menu back where it was before the first paint', () => {
  const menu = readFileSync(new URL('menu.js', dir), 'utf8');
  assert.match(menu, /sessionStorage\.getItem\(key\)/);
  assert.match(menu, /side\.scrollTop = Number\(saved\.top\)/);
  assert.match(menu, /addEventListener\('pagehide'/);
});

test('no other staff script sets the side menu scroll outright', () => {
  const bad: string[] = [];
  for (const name of readdirSync(dir).filter(f => f.endsWith('.js') && f !== 'menu.js')) {
    readFileSync(new URL(name, dir), 'utf8').split('\n').forEach((line, i) => {
      if (/scrollTop = menuAt;/.test(line)) return; // drawer.js: a saved form refreshes the menu and puts its own scroll back.
      if (/\b(side|sidebar|nav)\w*\??\.scrollTop\s*=(?!=)/.test(line) || /#sidebar['"]\)\??\.scrollTop\s*=(?!=)/.test(line) || /\.scrollTo\(\s*\{?\s*(top:\s*)?0/.test(line) && /side/.test(line)) bad.push(`${name}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(bad, []);
});

test('the e-ticket job list holds the chosen menu row in place when it is added', () => {
  const work = readFileSync(new URL('work.js', dir), 'utf8');
  const place = work.slice(work.indexOf('function place()'), work.indexOf('function current('));
  assert.match(place, /data-eticket-queue/);
  assert.match(place, /side\.scrollTop \+= row\.getBoundingClientRect\(\)\.top - was/);
});
