import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../assets/staff/drawer.js', import.meta.url), 'utf8');
const rail = source.slice(source.indexOf('function syncRail('), source.indexOf('function installRail('));
const pane = { top: 48, bottom: 600 };
const position = runInNewContext(rail + 'railPosition');
test('rail menus stay beside their row and clear the header and bottom edge', () => {
  for (const top of [30, 48, 180, 550, 590]) {
    for (const height of [28, 100, 390]) {
      const point = position({ top, bottom: top + 28, right: 56 }, pane, height);
      assert.equal(point.left, 55);
      assert.ok(point.top >= 52 && point.top + height <= 596);
      if (top >= 52 && top + height <= 596) assert.equal(point.top, top);
    }
  }
});
test('rail hides menus when the trigger scrolls out of view', () => {
  for (const top of [20, 600]) assert.equal(position({ top, bottom: top + 28, right: 56 }, pane, 140), null);
});
test('expanding or switching to mobile restores the previously open groups', () => {
  const groups = [true, false].map(open => ({ open, dataset: {} }));
  let collapsed = true, mobile = false;
  const sync = runInNewContext(rail + 'syncRail', {
    document: { querySelectorAll: () => groups }, app: { classList: { contains: () => collapsed } }, narrow: () => mobile,
  });
  for (const useMobile of [false, true]) {
    collapsed = true;
    sync();
    sync();
    assert.deepEqual(groups.map(g => g.open), [true, true]);
    mobile = useMobile;
    collapsed = useMobile;
    sync();
    assert.deepEqual(groups.map(g => g.open), [true, false]);
  }
});
