// M04-01 / M05-03 (pre-GCP batch 6): a digital preview of ESC/POS bytes exactly as an 80 mm head would print them. It decodes the command
// subset src/escpos.ts emits (ESC @, ESC a, ESC d, LF, GS v 0 raster bands, GS ( k QR store/print, GS V cut) into an SVG: raster bands
// become runs of dark dots, the native QR is drawn from its stored payload, cuts become dashed lines. Any other byte is reported, so the
// preview also checks that a job stays inside the pilot's command subset. Used for template previews and the local thermal stand-in.
import qrcode from 'qrcode-generator';
import { qrSvg } from './qr-image.ts';

type Item = { kind: 'band'; y: number; rows: number; widthBytes: number; data: Buffer } | { kind: 'qr'; y: number; size: number; centre: boolean; payload: string } | { kind: 'cut'; y: number };
export type EscposDecoded = { dots: number; height: number; items: Item[]; cuts: number; qrPayloads: string[]; unknown: number[] };

export function decodeEscpos(bytes: Buffer, dots = 576): EscposDecoded {
  const items: Item[] = [];
  const unknown: number[] = [];
  let i = 0, y = 0, centre = false, qrPayload = '', qrModule = 6;
  const lineHeight = 24;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b === 0x1b && bytes[i + 1] === 0x40) { i += 2; continue; }
    if (b === 0x1b && bytes[i + 1] === 0x61) { centre = bytes[i + 2] === 1; i += 3; continue; }
    if (b === 0x1b && bytes[i + 1] === 0x64) { y += lineHeight * bytes[i + 2]; i += 3; continue; }
    if (b === 0x0a) { y += lineHeight; i += 1; continue; }
    if (b === 0x1d && bytes[i + 1] === 0x76 && bytes[i + 2] === 0x30) {
      const widthBytes = bytes[i + 4] | (bytes[i + 5] << 8), rows = bytes[i + 6] | (bytes[i + 7] << 8);
      const data = bytes.subarray(i + 8, i + 8 + widthBytes * rows);
      items.push({ kind: 'band', y, rows, widthBytes, data });
      y += rows; i += 8 + widthBytes * rows; continue;
    }
    if (b === 0x1d && bytes[i + 1] === 0x28 && bytes[i + 2] === 0x6b) {
      const len = bytes[i + 3] | (bytes[i + 4] << 8);
      const body = bytes.subarray(i + 5, i + 5 + len);
      const fn = body[1];
      if (fn === 0x43) qrModule = body[2];
      if (fn === 0x50) qrPayload = body.subarray(3).toString('latin1');
      if (fn === 0x51) {
        const q = qrcode(0, 'M'); q.addData(qrPayload, 'Byte'); q.make();
        const modules = q.getModuleCount();
        const size = (modules + 8) * qrModule;
        items.push({ kind: 'qr', y, size, centre, payload: qrPayload });
        y += size;
      }
      i += 5 + len; continue;
    }
    if (b === 0x1d && bytes[i + 1] === 0x56) { items.push({ kind: 'cut', y: y + 8 }); y += 16; i += 4; continue; }
    unknown.push(i); i += 1;
  }
  return { dots, height: y + 8, items, cuts: items.filter(x => x.kind === 'cut').length, qrPayloads: items.filter(x => x.kind === 'qr').map(x => (x as { payload: string }).payload), unknown };
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
// The decoded stream as one SVG (1 dot = 1 px, white paper). `label` is the accessible name.
export function escposPreviewSvg(bytes: Buffer, label: string, dots = 576) {
  const d = decodeEscpos(bytes, dots);
  const parts: string[] = [];
  for (const it of d.items) {
    if (it.kind === 'band') {
      for (let r = 0; r < it.rows; r++) {
        let run = -1;
        for (let x = 0; x <= it.widthBytes * 8; x++) {
          const on = x < it.widthBytes * 8 && (it.data[r * it.widthBytes + (x >> 3)] & (0x80 >> (x & 7))) !== 0;
          if (on && run < 0) run = x;
          if (!on && run >= 0) { parts.push(`<rect x="${run}" y="${it.y + r}" width="${x - run}" height="1"/>`); run = -1; }
        }
      }
    } else if (it.kind === 'qr') {
      const x = it.centre ? Math.floor((d.dots - it.size) / 2) : 0;
      const full = qrSvg(it.payload, 'QR', 4);
      const inner = full.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
      const vb = /viewBox="([^"]+)"/.exec(full)?.[1] ?? '0 0 100 100';
      parts.push(`<svg x="${x}" y="${it.y}" width="${it.size}" height="${it.size}" viewBox="${vb}">${inner}</svg>`);
    } else {
      parts.push(`<line x1="0" x2="${d.dots}" y1="${it.y}" y2="${it.y}" stroke="#999" stroke-dasharray="8 6" fill="none"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(label)}" data-escpos-preview data-cuts="${d.cuts}" data-unknown="${d.unknown.length}" width="${d.dots}" height="${d.height}" viewBox="0 0 ${d.dots} ${d.height}"><title>${esc(label)}</title><rect width="100%" height="100%" fill="#fff"/><g fill="#000">${parts.join('')}</g></svg>`;
}
