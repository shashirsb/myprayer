// Pre-GCP batch 6 (M06-02): writes the synthetic guest identity document samples used by tests, Chrome journeys and the demo
// (dev/samples/guest-docs/*.png). Each is a plain card reading "SYNTHETIC SAMPLE" and a fake SYN number, drawn with a tiny block font:
// no real document, person or number. Run: node dev/samples/make-guest-doc-samples.ts
import { writeFileSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';

const font: Record<string, string[]> = {
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'], Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'], T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'], E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'], C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'], M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'], L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'], '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'], '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'], '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
};
export function samplePng(lines: string[], ink: [number, number, number], width = 480, height = 300) {
  const px = new Uint8Array(width * height * 3).fill(245);
  const set = (x: number, y: number, c: [number, number, number]) => { if (x >= 0 && y >= 0 && x < width && y < height) px.set(c, (y * width + x) * 3); };
  for (let x = 0; x < width; x++) for (let t = 0; t < 6; t++) { set(x, t, ink); set(x, height - 1 - t, ink); }
  for (let y = 0; y < height; y++) for (let t = 0; t < 6; t++) { set(t, y, ink); set(width - 1 - t, y, ink); }
  lines.forEach((line, li) => {
    const scale = 4, top = 40 + li * 70;
    [...line].forEach((ch, ci) => (font[ch] ?? font[' ']).forEach((row, ry) => [...row].forEach((bit, rx) => {
      if (bit === '1') for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) set(24 + ci * 6 * scale + rx * scale + dx, top + ry * scale + dy, ink);
    })));
  });
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(px.subarray(y * width * 3, (y + 1) * width * 3)).copy(raw, y * (width * 3 + 1) + 1);
  const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
if (import.meta.url === 'file://' + process.argv[1]) {
  const dir = new URL('./guest-docs/', import.meta.url);
  writeFileSync(new URL('synthetic-id-card-a.png', dir), samplePng(['SYNTHETIC', 'SAMPLE', 'SYN1234'], [20, 70, 140]));
  writeFileSync(new URL('synthetic-id-card-b.png', dir), samplePng(['SYNTHETIC', 'SAMPLE', 'SYN4321'], [140, 40, 30]));
  console.log('wrote dev/samples/guest-docs/synthetic-id-card-{a,b}.png');
}
