// The site uses black, white, red and yellow and their shades only (Shashi, 2026-12-19). A green, blue, purple or brown colour fails here.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const server = new URL('../', import.meta.url), files = (dir: string, kind: RegExp) => readdirSync(new URL(dir, server)).filter(f => kind.test(f)).map(f => dir + f);
export function family(hex: string) {
  const h = hex.length < 5 ? [...hex.slice(0, 3)].map(c => c + c).join('') : hex;
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)), max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (d <= 14) return 'grey';
  const hue = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  return hue >= 335 || hue <= 12 ? 'red' : hue >= 34 && hue <= 58 ? 'yellow' : 'off';
}
test('every colour in the staff, devotee and public pages is a shade of black, white, red or yellow', () => {
  const off: string[] = [];
  for (const f of [...files('assets/staff/', /\.(css|js|html)$/), ...files('assets/public/', /\.(css|js)$/), ...files('src/', /\.ts$/), ...files('../site/', /\.(css|html|js)$/), ...files('../docs/design/', /\.html$/), ...files('../docs/modules/', /\.html$/)]) {
    const text = readFileSync(new URL(f, server), 'utf8');
    for (const m of text.matchAll(/(?<=[:\s,('"=])#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi)) if (family(m[1]) === 'off') off.push(f + ' ' + m[0]);
    for (const m of text.matchAll(/rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/g)) if (family(m.slice(1, 4).map(n => Number(n).toString(16).padStart(2, '0')).join('')) === 'off') off.push(f + ' ' + m[0]);
    if (f.endsWith('.css')) for (const m of text.matchAll(/:[^;{}]*(?<![-\w])(green|blue|teal|navy|purple|orange|brown|olive|lime|aqua|cyan|indigo|violet|magenta)\b(?=[^;{}]*[;}])(?![-\w]|[^;{}]*\{)/g)) off.push(f + ' ' + m[0]);
  }
  assert.deepEqual(off, []);
});
test('the check itself tells the colours apart', () => {
  assert.deepEqual(['1f6b4a', '28405a', '7a2e5c', '9c5c25'].map(family), ['off', 'off', 'off', 'off']);
  assert.deepEqual(['c8102e', 'ffcd00', '1a1a1a', 'fff'].map(family), ['red', 'yellow', 'grey', 'grey']);
});
