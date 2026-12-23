// The colour and readability audit of dev/browser/palette-ui.mjs, as a function a browser journey can run on any page (copied unchanged).
export function look() {
  const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), seen = new Map();
  const rgba = c => { if (!seen.has(c)) { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; seen.set(c, [d[0], d[1], d[2], d[3] / 255]); } return seen.get(c); };
  const off = ([r, g, b, a]) => { const max = Math.max(r, g, b), d = max - Math.min(r, g, b); if (a < .04 || d <= 16) return false; const h = 60 * (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4); return !(h >= 333 || h <= 13 || (h >= 33 && h <= 59)); };
  const lin = v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, lum = c => .2126 * lin(c[0]) + .7152 * lin(c[1]) + .0722 * lin(c[2]);
  const found = {}, add = (kind, e, detail) => { const key = kind + ' ' + detail + ' ' + e.tagName.toLowerCase() + '.' + String(e.getAttribute('class') ?? '').trim().split(/\s+/).slice(0, 3).join('.'); found[key] ??= (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40); };
  for (const e of document.querySelectorAll('body, body *')) {
    if (!e.getClientRects().length) continue;
    for (const pseudo of [null, '::before', '::after']) {
      const s = getComputedStyle(e, pseudo); if (pseudo && (s.content === 'none' || s.content === 'normal')) continue;
      const list = [['color', s.color], ['background', s.backgroundColor], ['outline', s.outlineStyle === 'none' ? '' : s.outlineColor], ['fill', e instanceof SVGElement ? s.fill : ''], ['stroke', e instanceof SVGElement ? s.stroke : '']];
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) if (parseFloat(s['border' + side + 'Width'])) list.push(['border', s['border' + side + 'Color']]);
      for (const c of (s.backgroundImage + ' ' + s.boxShadow).match(/rgba?\([^)]+\)/g) ?? []) list.push(['shade', c]);
      for (const [k, c] of list) if (c && c !== 'none' && !c.startsWith('url') && off(rgba(c))) add('OFF', e, k + (pseudo ?? '') + ' ' + c);
    }
    if (![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) || e.closest('[disabled],[aria-disabled=true],.sr-only')) continue;
    let bg = null, under = []; for (let p = e; p; p = p.parentElement) { const s = getComputedStyle(p); if (s.backgroundImage !== 'none') { bg = null; under = null; break; } const c = rgba(s.backgroundColor); if (c[3] > 0) under.push(c); if (c[3] >= .99) break; }
    if (!under) continue; bg = [255, 255, 255]; for (const c of under.reverse()) bg = bg.map((v, i) => c[i] * c[3] + v * (1 - c[3]));
    const s = getComputedStyle(e), f = rgba(s.color); if (f[3] < .04 || s.opacity === '0' || s.visibility === 'hidden') continue; const ink = bg.map((v, i) => f[i] * f[3] + v * (1 - f[3])), [a, b] = [lum(ink), lum(bg)].sort((x, y) => y - x), ratio = (a + .05) / (b + .05), size = parseFloat(s.fontSize), large = size >= 24 || (size >= 18.6 && +s.fontWeight >= 700);
    if (ratio < (large ? 3 : 4.5) - .02) add('FAINT', e, ratio.toFixed(1) + ' ' + s.color + ' on ' + bg.map(Math.round).join(','));
  }
  return found;
}
