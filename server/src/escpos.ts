// ESC/POS ticket bytes for 80 mm thermal printers, using only the command subset of the Windows print pilot v0.1.0 and its thermal printer
// simulator (contracts/profiles.json "thermal-80mm"; golden vector tests/golden/escpos-vectors.json):
//   ESC @                 initialise                    GS v 0 m=0           raster band (1 bit per dot, MSB first)
//   ESC a 0|1             left | centre                 GS ( k  (QR model 2) model 50, module size n, ECC 48..51, store, print
//   LF / ESC d n          feed one line / n lines        GS V 66 n            feed n and partial cut
// Text is rasterised on the server with a built-in 5x7 dot font (ASCII letters, digits and ticket punctuation; letters are printed in
// capitals). Printers then need no code page or font: the same bytes print identically on any head that takes raster bands. Kannada text
// is not rendered here (the approved ticket artwork, pilot integration item 9, is pending); the gate-scannable QR is the printer's native
// QR of the exact server-issued payload, identical across adapters.
export const thermal80 = { dots: 576, allowedDots: [512, 576], qrModuleDots: 6, qrErrorCorrection: 'M' as const, bandRows: 128 };

const ESC = 0x1b, GS = 0x1d, LF = 0x0a;
export const init = () => Buffer.from([ESC, 0x40]);
export const align = (centre: boolean) => Buffer.from([ESC, 0x61, centre ? 1 : 0]);
export const feedLines = (n: number) => Buffer.from([ESC, 0x64, Math.max(0, Math.min(255, n))]);
export const lineFeed = () => Buffer.from([LF]);
export const partialCut = (feed = 0) => Buffer.from([GS, 0x56, 0x42, Math.max(0, Math.min(255, feed))]);
// GS v 0: one raster band. `packed` holds rows of `widthBytes` bytes.
export function rasterBand(packed: Buffer, widthBytes: number, rows: number) {
  if (packed.length !== widthBytes * rows) throw new Error('raster size mismatch');
  const head = Buffer.from([GS, 0x76, 0x30, 0x00, widthBytes & 0xff, widthBytes >> 8, rows & 0xff, rows >> 8]);
  return Buffer.concat([head, packed]);
}
const symbol = (fn: number, data: Buffer | number[]) => {
  const body = Buffer.concat([Buffer.from([0x31, fn]), Buffer.from(data)]);
  return Buffer.concat([Buffer.from([GS, 0x28, 0x6b, body.length & 0xff, body.length >> 8]), body]);
};
// Native QR (model 2): model, module size, error correction, store the payload, print. Payload: printable ASCII, 1–300 bytes.
export function qr(payload: string, moduleDots = thermal80.qrModuleDots, ecc: 'L' | 'M' | 'Q' | 'H' = thermal80.qrErrorCorrection) {
  if (!/^[\x20-\x7e]{1,300}$/.test(payload)) throw new Error('qr payload must be 1-300 printable ASCII characters');
  return Buffer.concat([symbol(0x41, [0x32, 0x00]), symbol(0x43, [moduleDots]), symbol(0x45, [0x30 + 'LMQH'.indexOf(ecc)]),
    symbol(0x50, Buffer.concat([Buffer.from([0x30]), Buffer.from(payload, 'latin1')])), symbol(0x51, [0x30])]);
}

// ---- 5x7 dot font (drawn for this module; rows top to bottom, '#' = dot). Unknown characters print as '?'. ----
const glyphs: Record<string, string> = {
  ' ': '.....|.....|.....|.....|.....|.....|.....',
  '0': '.###.|#...#|#..##|#.#.#|##..#|#...#|.###.', '1': '..#..|.##..|..#..|..#..|..#..|..#..|.###.',
  '2': '.###.|#...#|....#|...#.|..#..|.#...|#####', '3': '#####|...#.|..#..|...#.|....#|#...#|.###.',
  '4': '...#.|..##.|.#.#.|#..#.|#####|...#.|...#.', '5': '#####|#....|####.|....#|....#|#...#|.###.',
  '6': '..##.|.#...|#....|####.|#...#|#...#|.###.', '7': '#####|....#|...#.|..#..|.#...|.#...|.#...',
  '8': '.###.|#...#|#...#|.###.|#...#|#...#|.###.', '9': '.###.|#...#|#...#|.####|....#|...#.|.##..',
  'A': '.###.|#...#|#...#|#####|#...#|#...#|#...#', 'B': '####.|#...#|#...#|####.|#...#|#...#|####.',
  'C': '.###.|#...#|#....|#....|#....|#...#|.###.', 'D': '###..|#..#.|#...#|#...#|#...#|#..#.|###..',
  'E': '#####|#....|#....|####.|#....|#....|#####', 'F': '#####|#....|#....|####.|#....|#....|#....',
  'G': '.###.|#...#|#....|#.###|#...#|#...#|.####', 'H': '#...#|#...#|#...#|#####|#...#|#...#|#...#',
  'I': '.###.|..#..|..#..|..#..|..#..|..#..|.###.', 'J': '..###|...#.|...#.|...#.|...#.|#..#.|.##..',
  'K': '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#', 'L': '#....|#....|#....|#....|#....|#....|#####',
  'M': '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#', 'N': '#...#|#...#|##..#|#.#.#|#..##|#...#|#...#',
  'O': '.###.|#...#|#...#|#...#|#...#|#...#|.###.', 'P': '####.|#...#|#...#|####.|#....|#....|#....',
  'Q': '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#', 'R': '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
  'S': '.####|#....|#....|.###.|....#|....#|####.', 'T': '#####|..#..|..#..|..#..|..#..|..#..|..#..',
  'U': '#...#|#...#|#...#|#...#|#...#|#...#|.###.', 'V': '#...#|#...#|#...#|#...#|#...#|.#.#.|..#..',
  'W': '#...#|#...#|#...#|#.#.#|#.#.#|#.#.#|.#.#.', 'X': '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
  'Y': '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..', 'Z': '#####|....#|...#.|..#..|.#...|#....|#####',
  '-': '.....|.....|.....|#####|.....|.....|.....', '/': '.....|....#|...#.|..#..|.#...|#....|.....',
  ':': '.....|.##..|.##..|.....|.##..|.##..|.....', '.': '.....|.....|.....|.....|.....|.##..|.##..',
  ',': '.....|.....|.....|.....|.##..|..#..|.#...', '(': '...#.|..#..|.#...|.#...|.#...|..#..|...#.',
  ')': '.#...|..#..|...#.|...#.|...#.|..#..|.#...', '#': '.#.#.|.#.#.|#####|.#.#.|#####|.#.#.|.#.#.',
  "'": '.##..|..#..|.#...|.....|.....|.....|.....', '&': '.##..|#..#.|#.#..|.#...|#.#.#|#..#.|.##.#',
  '+': '.....|..#..|..#..|#####|..#..|..#..|.....', '=': '.....|.....|#####|.....|#####|.....|.....',
  '?': '.###.|#...#|....#|...#.|..#..|.....|..#..', '!': '..#..|..#..|..#..|..#..|..#..|.....|..#..',
  '*': '.....|..#..|#.#.#|.###.|#.#.#|..#..|.....', '|': '..#..|..#..|..#..|..#..|..#..|..#..|..#..',
};
export const fontChars = Object.keys(glyphs).join('');
const glyph = (c: string) => (glyphs[c.toUpperCase()] ?? glyphs['?']).split('|');

// One line of text as a raster band: `scale` dots per font dot, one font dot of spacing between characters, a 1-dot margin top/bottom.
// Lines longer than the head are cut at the last whole character (callers wrap first).
export function textBand(text: string, options: { dots?: number; scale?: number; centre?: boolean; inverse?: boolean } = {}) {
  const dots = options.dots ?? thermal80.dots, scale = options.scale ?? 3;
  const cell = 6 * scale, rows = 9 * scale, widthBytes = dots / 8;
  const fit = Math.floor(dots / cell);
  const line = text.slice(0, fit);
  const used = line.length * cell - scale;
  const left = options.centre ? Math.max(0, Math.floor((dots - used) / 2)) : 0;
  const bits = new Uint8Array(dots * rows).fill(options.inverse ? 1 : 0);
  [...line].forEach((c, i) => {
    glyph(c).forEach((row, gy) => [...row].forEach((d, gx) => {
      if (d !== '#') return;
      for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) bits[(scale + gy * scale + y) * dots + left + i * cell + gx * scale + x] = options.inverse ? 0 : 1;
    }));
  });
  const packed = Buffer.alloc(widthBytes * rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < dots; x++) if (bits[y * dots + x]) packed[y * widthBytes + (x >> 3)] |= 0x80 >> (x & 7);
  return { band: rasterBand(packed, widthBytes, rows), fit };
}
// Word wrap to the characters per line at this scale.
export function wrap(text: string, perLine: number) {
  const out: string[] = [];
  let line = '';
  // A word longer than a line (a ticket number) is split into line-sized pieces rather than cut off.
  const words = text.replace(/\s+/g, ' ').trim().split(' ').flatMap(w => w.length <= perLine ? [w] : w.match(new RegExp(`.{1,${perLine}}`, 'g')) ?? []);
  for (const word of words) {
    if (!word) continue;
    if (!line) line = word.slice(0, perLine);
    else if (line.length + 1 + word.length <= perLine) line += ' ' + word;
    else { out.push(line); line = word.slice(0, perLine); }
  }
  if (line) out.push(line);
  return out;
}

export type TicketFace = { templeName: string; registryCode: string; offeringName: string; kind: string; date: string; start: string; end: string;
  number: string; index: number; of: number; copy: number; qr: string; amountMinor: number; issuedAt: string;
  // Hospitality slips (src/hospitality-slips.ts) replace the ticket wording: a kind label, a detail line and the footer.
  label?: string; detail?: string; footer?: string;
  // M04-01 (pre-GCP batch 6): the approved receipt template's header lines (under the registry code) and footer lines (after the footer),
  // and its version, recorded on the print. Absent: the built-in wording only.
  headerLines?: string[]; footerLines?: string[]; template?: string;
  // M05-03: a donation receipt admits nobody and carries no QR.
  noQr?: boolean };
// One printed ticket per face, each ending in a partial cut. A copy above 1 prints a reversed "DUPLICATE" banner (reprints replace the
// earlier copy, whose QR the gate then refuses as superseded).
export function ticketBytes(faces: TicketFace[], options: { dots?: number } = {}) {
  const dots = options.dots ?? thermal80.dots;
  if (!thermal80.allowedDots.includes(dots)) throw new Error('head width must be 512 or 576 dots');
  const parts: Buffer[] = [init()];
  const text = (t: string, scale = 3, centre = true, inverse = false) => {
    const per = Math.floor(dots / (6 * scale));
    for (const line of wrap(t, per)) parts.push(textBand(line, { dots, scale, centre, inverse }).band);
  };
  const rupees = (minor: number) => 'RS ' + (minor / 100).toFixed(2);
  for (const f of faces) {
    if (f.copy > 1) text(`DUPLICATE (COPY ${f.copy})`, 4, true, true);
    text(f.templeName, 3);
    text(f.registryCode, 2);
    for (const l of f.headerLines ?? []) text(l, 2);
    parts.push(feedLines(1));
    text(f.offeringName, 4);
    text(f.label ?? (f.kind === 'seva' ? 'SEVA' : 'DARSHAN'), 2);
    text(`${f.date}  ${f.start}-${f.end} IST`, 3);
    text(f.detail ? `${f.detail}  ${rupees(f.amountMinor)}` : `TICKET ${f.index} OF ${f.of}  ${rupees(f.amountMinor)}`, 3);
    if (!f.noQr) parts.push(align(true), qr(f.qr), lineFeed(), align(false));
    text(f.number, 3);
    text(f.footer ?? 'VALID ONLY IN THE BOOKED SLOT', 2);
    for (const l of f.footerLines ?? []) text(l, 2);
    parts.push(feedLines(4), partialCut(0));
  }
  return Buffer.concat(parts);
}
