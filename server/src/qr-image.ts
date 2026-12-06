import qrcode from 'qrcode-generator';

// Renders text as an inline SVG QR code (error correction M, 4-module quiet zone).
// The SVG is built here from the module matrix rather than taken from the library's HTML helpers,
// so the markup is fixed and contains no caller-provided text.
// Each module is a whole number of pixels (default 4) so the edges stay sharp on screen and in print.
export function qrSvg(text: string, label: string, modulePx = 4): string {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount(), quiet = 4, size = n + quiet * 2;
  let path = '';
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      if (qr.isDark(row, col)) path += `M${col + quiet} ${row + quiet}h1v1h-1z`;
    }
  }
  const safeLabel = label.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size * modulePx}" height="${size * modulePx}" role="img" aria-label="${safeLabel}" shape-rendering="crispEdges">` +
    `<rect width="${size}" height="${size}" fill="#fff"/><path fill="#000" d="${path}"/></svg>`;
}
