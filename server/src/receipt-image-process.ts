// Receipt image processing on the server, with no third-party code: strict validation and full decoding of the upload (baseline JPEG or
// non-interlaced PNG), EXIF orientation applied, then downscaled (never upscaled) to fit the A4 receipt's image box at a modest print
// resolution and re-encoded as a baseline JPEG with no metadata, stepping quality down until it fits the byte budget. Only that output is
// kept; the upload (HD or not) is never stored. Pure TypeScript: no native image library parses untrusted bytes.
import { createHash } from 'node:crypto';
import { crc32, inflateSync } from 'node:zlib';

// The A4 receipt's image box (src/receipt-a4-view.ts, assets/staff/receipt-a4.css) and the print resolution the stored copy is sized for.
export const printBox = { widthMm: 168, heightMm: 105, dpi: 150 };
const mmToPx = (mm: number) => Math.round(mm / 25.4 * printBox.dpi);
export const receiptImageBudget = {
  maxWidth: mmToPx(printBox.widthMm),      // 992 px
  maxHeight: mmToPx(printBox.heightMm),    // 620 px
  maxStoredBytes: 180 * 1024,              // stored copy at most 180 KiB
  qualities: [82, 76, 70, 64, 58, 52],     // first that fits the byte budget
};
export const imageLimits = { maxBytes: 5 * 1024 * 1024, minSide: 64, maxSide: 8000, maxPixels: 24_000_000 };
export type ImageRefusal = 'image_missing' | 'image_too_large' | 'unsupported_image_type' | 'unsupported_image_encoding' | 'image_type_mismatch' | 'invalid_image'
  | 'image_dimensions' | 'image_budget_exceeded';
export type ProcessedImage = {
  contentType: 'image/jpeg'; bytes: Buffer; width: number; height: number; sha256: string; quality: number;
  source: { contentType: 'image/jpeg' | 'image/png'; size: number; width: number; height: number; orientation: number };
};
class Bad extends Error { reason: ImageRefusal; constructor(reason: ImageRefusal) { super(reason); this.reason = reason; } }
const fail = (reason: ImageRefusal = 'invalid_image'): never => { throw new Bad(reason); };
type Raster = { width: number; height: number; rgb: Uint8Array };

export function processReceiptImage(input: Buffer, declaredType: string): ProcessedImage | { refused: ImageRefusal } {
  try {
    if (!input.length) fail('image_missing');
    if (input.length > imageLimits.maxBytes) fail('image_too_large');
    const declared = declaredType.split(';')[0].trim().toLowerCase();
    if (declared !== 'image/jpeg' && declared !== 'image/png') fail('unsupported_image_type');
    const detected = input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff ? 'image/jpeg' : input.subarray(0, 8).equals(pngSignature) ? 'image/png' : null;
    if (!detected) fail('unsupported_image_type');
    if (detected !== declared) fail('image_type_mismatch');
    const decoded = detected === 'image/jpeg' ? decodeJpeg(input) : { raster: decodePng(input), orientation: 1 };
    const source = { contentType: detected as 'image/jpeg' | 'image/png', size: input.length, width: decoded.raster.width, height: decoded.raster.height, orientation: decoded.orientation };
    const upright = orient(decoded.raster, decoded.orientation);
    const scale = Math.min(1, receiptImageBudget.maxWidth / upright.width, receiptImageBudget.maxHeight / upright.height);
    const target = scale < 1 ? downscale(upright, Math.max(1, Math.round(upright.width * scale)), Math.max(1, Math.round(upright.height * scale))) : upright;
    for (const quality of receiptImageBudget.qualities) {
      const bytes = encodeJpeg(target, quality);
      if (bytes.length <= receiptImageBudget.maxStoredBytes) {
        return { contentType: 'image/jpeg', bytes, width: target.width, height: target.height, sha256: createHash('sha256').update(bytes).digest('hex'), quality, source };
      }
    }
    return fail('image_budget_exceeded');
  } catch (error) {
    if (error instanceof Bad) return { refused: error.reason };
    if (error instanceof RangeError || error instanceof TypeError) return { refused: 'invalid_image' };
    throw error;
  }
}
function checkSize(width: number, height: number) {
  if (!width || !height || width < imageLimits.minSide || height < imageLimits.minSide || width > imageLimits.maxSide || height > imageLimits.maxSide
    || width * height > imageLimits.maxPixels) fail('image_dimensions');
}

// ---------------------------------------------------------------- JPEG (baseline sequential, Huffman, 8-bit, 1 or 3 components)
const zigzag = Int32Array.from([0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
  35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63]);
type Huffman = { mincode: Int32Array; maxcode: Int32Array; valptr: Int32Array; values: Uint8Array };
type Component = { id: number; h: number; v: number; tq: number; bw: number; bh: number; blocks: Int16Array; pred: number; dc: number; ac: number; scanned: boolean };
function buildHuffman(counts: Uint8Array, symbols: Uint8Array): Huffman {
  const mincode = new Int32Array(17), maxcode = new Int32Array(18).fill(-1), valptr = new Int32Array(17);
  let code = 0, k = 0;
  for (let len = 1; len <= 16; len++) {
    valptr[len] = k; mincode[len] = code;
    code += counts[len - 1]; k += counts[len - 1];
    maxcode[len] = counts[len - 1] ? code - 1 : -1;
    if (code > 1 << len) fail();
    code <<= 1;
  }
  return { mincode, maxcode, valptr, values: symbols };
}
const cosTable = (() => { const t = new Float64Array(64); for (let x = 0; x < 8; x++) for (let u = 0; u < 8; u++) t[x * 8 + u] = (u === 0 ? Math.SQRT1_2 : 1) * Math.cos((2 * x + 1) * u * Math.PI / 16) / 2; return t; })();

function exifOrientation(seg: Buffer) {
  if (seg.length < 14 || seg.subarray(0, 6).toString('latin1') !== 'Exif\0\0') return 1;
  const t = seg.subarray(6);
  const le = t.toString('latin1', 0, 2) === 'II';
  if (!le && t.toString('latin1', 0, 2) !== 'MM') return 1;
  const u16 = (o: number) => o + 2 <= t.length ? (le ? t.readUInt16LE(o) : t.readUInt16BE(o)) : 0;
  const u32 = (o: number) => o + 4 <= t.length ? (le ? t.readUInt32LE(o) : t.readUInt32BE(o)) : 0;
  const ifd = u32(4);
  const n = u16(ifd);
  for (let i = 0; i < n && i < 200; i++) {
    const e = ifd + 2 + i * 12;
    if (u16(e) === 0x0112) { const v = u16(e + 8); return v >= 1 && v <= 8 ? v : 1; }
  }
  return 1;
}

// Mean and spread of luma of a baseline JPEG (development camera fixture: tells a covered or blank camera from a live scene).
export function jpegLuma(b: Buffer): { mean: number; spread: number } | null {
  try {
    const { raster } = decodeJpeg(b);
    let sum = 0, sq = 0;
    const n = raster.width * raster.height;
    for (let i = 0; i < n; i++) { const y = 0.299 * raster.rgb[i * 3] + 0.587 * raster.rgb[i * 3 + 1] + 0.114 * raster.rgb[i * 3 + 2]; sum += y; sq += y * y; }
    const mean = sum / n;
    return { mean, spread: Math.sqrt(Math.max(sq / n - mean * mean, 0)) };
  } catch { return null; }
}
function decodeJpeg(b: Buffer): { raster: Raster; orientation: number } {
  const qt: (Int32Array | undefined)[] = [];
  const dcTables: (Huffman | undefined)[] = [], acTables: (Huffman | undefined)[] = [];
  let frame: { width: number; height: number; comps: Component[]; hmax: number; vmax: number; mcux: number; mcuy: number } | null = null;
  let restart = 0, orientation = 1, adobeTransform = -1, ended = false, scans = 0;
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) fail();
    while (b[i] === 0xff && i < b.length) i++;
    const marker = b[i++];
    if (marker === undefined) fail();
    if (marker === 0xd9) { ended = true; break; }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) fail();
    if (i + 2 > b.length) fail();
    const length = b.readUInt16BE(i);
    if (length < 2 || i + length > b.length) fail();
    const seg = b.subarray(i + 2, i + length);
    i += length;
    if (marker === 0xe1 && orientation === 1) orientation = exifOrientation(seg);
    else if (marker === 0xee && seg.length >= 12 && seg.subarray(0, 5).toString('latin1') === 'Adobe') adobeTransform = seg[11];
    else if (marker === 0xdb) {
      let p = 0;
      while (p < seg.length) {
        const pq = seg[p] >> 4, tq = seg[p] & 15; p++;
        if (tq > 3 || pq > 1 || p + 64 * (pq + 1) > seg.length) fail();
        const table = new Int32Array(64);
        for (let k = 0; k < 64; k++) { table[zigzag[k]] = pq ? seg.readUInt16BE(p + 2 * k) : seg[p + k]; if (!table[zigzag[k]]) fail(); }
        qt[tq] = table; p += 64 * (pq + 1);
      }
    } else if (marker === 0xc4) {
      let p = 0;
      while (p < seg.length) {
        const tc = seg[p] >> 4, th = seg[p] & 15;
        if (tc > 1 || th > 3 || p + 17 > seg.length) fail();
        const counts = Uint8Array.from(seg.subarray(p + 1, p + 17));
        const total = counts.reduce((s, c) => s + c, 0);
        if (total > 256 || p + 17 + total > seg.length) fail();
        const table = buildHuffman(counts, Uint8Array.from(seg.subarray(p + 17, p + 17 + total)));
        (tc ? acTables : dcTables)[th] = table; p += 17 + total;
      }
    } else if (marker === 0xdd) {
      if (seg.length !== 2) fail();
      restart = seg.readUInt16BE(0);
    } else if (marker === 0xc2 || marker === 0xc3 || (marker >= 0xc5 && marker <= 0xcf && marker !== 0xc8 && marker !== 0xcc)) {
      fail('unsupported_image_encoding');   // progressive, lossless, hierarchical or arithmetic coding
    } else if (marker === 0xc0 || marker === 0xc1) {
      if (frame || seg.length < 6) fail();
      if (seg[0] !== 8) fail('unsupported_image_encoding');
      const height = seg.readUInt16BE(1), width = seg.readUInt16BE(3), n = seg[5];
      if (n !== 1 && n !== 3) fail('unsupported_image_encoding');
      if (seg.length !== 6 + n * 3) fail();
      checkSize(width, height);
      const comps: Component[] = [];
      for (let k = 0; k < n; k++) {
        const id = seg[6 + k * 3], h = seg[7 + k * 3] >> 4, v = seg[7 + k * 3] & 15, tq = seg[8 + k * 3];
        if (h < 1 || h > 4 || v < 1 || v > 4 || tq > 3 || comps.some(c => c.id === id)) fail();
        comps.push({ id, h, v, tq, bw: 0, bh: 0, blocks: new Int16Array(0), pred: 0, dc: 0, ac: 0, scanned: false });
      }
      const hmax = Math.max(...comps.map(c => c.h)), vmax = Math.max(...comps.map(c => c.v));
      const mcux = Math.ceil(width / (8 * hmax)), mcuy = Math.ceil(height / (8 * vmax));
      for (const c of comps) { c.bw = mcux * c.h; c.bh = mcuy * c.v; c.blocks = new Int16Array(c.bw * c.bh * 64); }
      frame = { width, height, comps, hmax, vmax, mcux, mcuy };
    } else if (marker === 0xda) {
      if (!frame) fail();
      const f = frame!;
      const ns = seg[0];
      if (!ns || ns > 4 || seg.length !== 4 + ns * 2) fail();
      const scomps: Component[] = [];
      for (let k = 0; k < ns; k++) {
        const c = f.comps.find(x => x.id === seg[1 + k * 2]);
        if (!c || c.scanned || scomps.includes(c)) return fail();
        c.dc = seg[2 + k * 2] >> 4; c.ac = seg[2 + k * 2] & 15;
        if (!dcTables[c!.dc] || !acTables[c!.ac] || !qt[c!.tq]) fail();
        scomps.push(c!);
      }
      const ss = seg[1 + ns * 2], se = seg[2 + ns * 2], ahal = seg[3 + ns * 2];
      if (ss !== 0 || se !== 63 || ahal !== 0) fail('unsupported_image_encoding');
      i = decodeScan(b, i, f, scomps, dcTables as Huffman[], acTables as Huffman[], restart);
      for (const c of scomps) c.scanned = true;
      scans++;
    }
    // Every other segment (APPn, COM, JFIF, ICC, XMP...) is skipped: none of it is kept.
  }
  if (!ended || !frame || !scans || frame.comps.some(c => !c.scanned)) fail();
  return { raster: toRgb(frame!, qt as Int32Array[], adobeTransform), orientation };
}

function decodeScan(b: Buffer, start: number, f: NonNullable<Parameters<typeof toRgb>[0]>, scomps: Component[], dc: Huffman[], ac: Huffman[], restart: number) {
  let p = start, bits = 0, nbits = 0, hitMarker = false;
  const fill = () => {
    if (hitMarker) { nbits += 8; bits = (bits << 8) & 0xffffff; return; }
    if (p >= b.length) fail();
    let byte = b[p];
    if (byte === 0xff) {
      const next = b[p + 1];
      if (next === 0x00) p += 2;
      else { hitMarker = true; byte = 0; }
    } else p++;
    bits = ((bits << 8) | byte) & 0xffffff; nbits += 8;
  };
  const bit = () => { if (!nbits) fill(); nbits--; return (bits >> nbits) & 1; };
  const receive = (n: number) => { let v = 0; for (let k = 0; k < n; k++) v = (v << 1) | bit(); return v; };
  const extend = (v: number, n: number) => n === 0 ? 0 : v < 1 << (n - 1) ? v - (1 << n) + 1 : v;
  const symbol = (t: Huffman) => {
    let code = 0;
    for (let len = 1; len <= 16; len++) {
      code = (code << 1) | bit();
      if (code <= t.maxcode[len]) return t.values[t.valptr[len] + code - t.mincode[len]];
    }
    return fail();
  };
  const block = (c: Component, row: number, col: number) => {
    if (row >= c.bh || col >= c.bw) fail();
    const o = (row * c.bw + col) * 64;
    const t = symbol(dc[c.dc]);
    if (t > 11) fail();
    c.pred += extend(receive(t), t);
    if (c.pred < -32768 || c.pred > 32767) fail();
    c.blocks[o] = c.pred;
    for (let k = 1; k < 64;) {
      const rs = symbol(ac[c.ac]);
      const r = rs >> 4, s = rs & 15;
      if (!s) { if (r === 15) { k += 16; continue; } break; }
      k += r;
      if (k > 63 || s > 10) fail();
      c.blocks[o + zigzag[k]] = extend(receive(s), s);
      k++;
    }
  };
  const single = scomps.length === 1;
  const units = single ? Math.ceil(Math.ceil(f.width * scomps[0].h / f.hmax) / 8) * Math.ceil(Math.ceil(f.height * scomps[0].v / f.vmax) / 8) : f.mcux * f.mcuy;
  const perRow = single ? Math.ceil(Math.ceil(f.width * scomps[0].h / f.hmax) / 8) : f.mcux;
  for (const c of scomps) c.pred = 0;
  for (let n = 0; n < units; n++) {
    if (restart && n && n % restart === 0) {
      // Byte-align, then expect the next restart marker.
      nbits = 0; bits = 0;
      if (!hitMarker) { while (p < b.length && !(b[p] === 0xff && b[p + 1] !== 0)) p++; }
      if (!(b[p] === 0xff && b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7)) fail();
      p += 2; hitMarker = false;
      for (const c of scomps) c.pred = 0;
    }
    const my = Math.floor(n / perRow), mx = n % perRow;
    if (single) block(scomps[0], my, mx);
    else for (const c of scomps) for (let v = 0; v < c.v; v++) for (let h = 0; h < c.h; h++) block(c, my * c.v + v, mx * c.h + h);
  }
  // Skip to the next marker (padding bits and fill bytes).
  while (p < b.length - 1 && !(b[p] === 0xff && b[p + 1] !== 0x00 && !(b[p + 1] >= 0xd0 && b[p + 1] <= 0xd7))) p++;
  if (p >= b.length - 1) fail();
  return p;
}

function toRgb(f: { width: number; height: number; comps: Component[]; hmax: number; vmax: number; mcux: number; mcuy: number }, qt: Int32Array[], adobe: number): Raster {
  // Dequantize and inverse DCT each component into a sample plane.
  const planes = f.comps.map(c => {
    const pw = c.bw * 8, plane = new Uint8ClampedArray(pw * c.bh * 8), q = qt[c.tq];
    const coef = new Float64Array(64), tmp = new Float64Array(64);
    for (let row = 0; row < c.bh; row++) for (let col = 0; col < c.bw; col++) {
      const o = (row * c.bw + col) * 64;
      for (let k = 0; k < 64; k++) coef[k] = c.blocks[o + k] * q[k];
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {   // rows: tmp[y][x] = sum_u C(x,u) coef[y][u]
        let s = 0; for (let u = 0; u < 8; u++) s += cosTable[x * 8 + u] * coef[y * 8 + u]; tmp[y * 8 + x] = s;
      }
      for (let x = 0; x < 8; x++) for (let y = 0; y < 8; y++) {
        let s = 0; for (let v = 0; v < 8; v++) s += cosTable[y * 8 + v] * tmp[v * 8 + x];
        plane[(row * 8 + y) * pw + col * 8 + x] = Math.round(s + 128);
      }
    }
    return { plane, pw, sx: c.h / f.hmax, sy: c.v / f.vmax };
  });
  const { width, height } = f;
  const rgb = new Uint8Array(width * height * 3);
  const clamp = (v: number) => v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
  const ycc = planes.length === 3 && adobe !== 0;
  const [p0, p1, p2] = planes;
  for (let y = 0; y < height; y++) {
    const r0 = Math.floor(y * p0.sy) * p0.pw, r1 = p1 ? Math.floor(y * p1.sy) * p1.pw : 0, r2 = p2 ? Math.floor(y * p2.sy) * p2.pw : 0;
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 3, a = p0.plane[r0 + Math.floor(x * p0.sx)];
      if (!p1) { rgb[o] = rgb[o + 1] = rgb[o + 2] = a; continue; }
      const b1 = p1.plane[r1 + Math.floor(x * p1.sx)], c2 = p2.plane[r2 + Math.floor(x * p2.sx)];
      if (!ycc) { rgb[o] = a; rgb[o + 1] = b1; rgb[o + 2] = c2; continue; }
      const cb = b1 - 128, cr = c2 - 128;
      rgb[o] = clamp(a + 1.402 * cr); rgb[o + 1] = clamp(a - 0.344136 * cb - 0.714136 * cr); rgb[o + 2] = clamp(a + 1.772 * cb);
    }
  }
  return { width, height, rgb };
}

// ---------------------------------------------------------------- PNG (non-interlaced; any standard colour type and depth)
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const knownChunks = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
function decodePng(b: Buffer): Raster {
  let i = 8, width = 0, height = 0, depth = 0, colour = 0, ended = false;
  let palette: Buffer | null = null, trns: Buffer | null = null;
  const idat: Buffer[] = [];
  while (i + 12 <= b.length) {
    const length = b.readUInt32BE(i);
    const type = b.subarray(i + 4, i + 8).toString('latin1');
    if (!/^[A-Za-z]{4}$/.test(type) || i + 12 + length > b.length) fail();
    const data = b.subarray(i + 8, i + 8 + length);
    if ((crc32(b.subarray(i + 4, i + 8 + length)) >>> 0) !== b.readUInt32BE(i + 8 + length)) fail();
    if (i === 8 && type !== 'IHDR') fail();
    if (type === 'IHDR') {
      if (length !== 13 || width) fail();
      width = data.readUInt32BE(0); height = data.readUInt32BE(4); depth = data[8]; colour = data[9];
      const valid: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
      if (data[10] !== 0 || data[11] !== 0 || !valid[colour]?.includes(depth)) fail();
      if (data[12] !== 0) fail('unsupported_image_encoding');   // interlaced
      checkSize(width, height);
    } else if (type === 'PLTE') palette = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (!knownChunks.has(type) && type[0] === type[0].toUpperCase()) fail();   // unknown critical chunk
    i += 12 + length;
    if (type === 'IEND') { ended = true; break; }
  }
  if (!ended || !idat.length || !width) fail();
  if (colour === 3 && (!palette || palette.length % 3 || !palette.length)) fail();
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[colour];
  const bpp = Math.max(1, channels * depth / 8);
  const stride = Math.ceil(width * channels * depth / 8);
  const expected = (stride + 1) * height;
  let raw: Buffer;
  try { raw = inflateSync(Buffer.concat(idat), { maxOutputLength: expected + 1 }); } catch { return fail(); }
  if (raw.length !== expected) fail();
  const cur = new Uint8Array(stride), prev = new Uint8Array(stride);
  const rgb = new Uint8Array(width * height * 3);
  const sample = (row: Uint8Array, index: number) => {   // index-th sample of the row, scaled to 0..255
    if (depth === 8) return row[index];
    if (depth === 16) return row[index * 2];
    const perByte = 8 / depth, byte = row[Math.floor(index / perByte)], shift = 8 - depth * (index % perByte + 1);
    return (byte >> shift) & ((1 << depth) - 1);
  };
  const raw16 = (row: Uint8Array, index: number) => depth === 16 ? (row[index * 2] << 8) | row[index * 2 + 1] : sample(row, index);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? cur[x - bpp] : 0, up = prev[x], c = x >= bpp ? prev[x - bpp] : 0;
      let v = line[x];
      if (filter === 1) v += a; else if (filter === 2) v += up; else if (filter === 3) v += (a + up) >> 1;
      else if (filter === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      else if (filter !== 0) fail();
      cur[x] = v & 255;
    }
    for (let x = 0; x < width; x++) {
      let r: number, g: number, bl: number, alpha = 255;
      const scale = (v: number) => depth >= 8 ? v : Math.round(v * 255 / ((1 << depth) - 1));
      if (colour === 0) {
        const v = sample(cur, x); r = g = bl = scale(v);
        if (trns && trns.length >= 2 && raw16(cur, x) === trns.readUInt16BE(0)) alpha = 0;
      } else if (colour === 2) {
        r = sample(cur, x * 3); g = sample(cur, x * 3 + 1); bl = sample(cur, x * 3 + 2);
        if (trns && trns.length >= 6 && raw16(cur, x * 3) === trns.readUInt16BE(0) && raw16(cur, x * 3 + 1) === trns.readUInt16BE(2) && raw16(cur, x * 3 + 2) === trns.readUInt16BE(4)) alpha = 0;
      } else if (colour === 3) {
        const k = sample(cur, x);
        if (k * 3 + 2 >= palette!.length) fail();
        r = palette![k * 3]; g = palette![k * 3 + 1]; bl = palette![k * 3 + 2];
        if (trns && k < trns.length) alpha = trns[k];
      } else if (colour === 4) { r = g = bl = sample(cur, x * 2); alpha = sample(cur, x * 2 + 1); }
      else { r = sample(cur, x * 4); g = sample(cur, x * 4 + 1); bl = sample(cur, x * 4 + 2); alpha = sample(cur, x * 4 + 3); }
      // Transparency is flattened onto white paper.
      const o = (y * width + x) * 3, w = 255 * (255 - alpha);
      rgb[o] = Math.round((r * alpha + w) / 255); rgb[o + 1] = Math.round((g * alpha + w) / 255); rgb[o + 2] = Math.round((bl * alpha + w) / 255);
    }
    prev.set(cur);
  }
  return { width, height, rgb };
}

// ---------------------------------------------------------------- orientation and downscaling
function orient(src: Raster, orientation: number): Raster {
  if (orientation === 1) return src;
  const swap = orientation >= 5;
  const width = swap ? src.height : src.width, height = swap ? src.width : src.height;
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    // (x, y) in the upright image -> (sx, sy) in the stored image, per the EXIF orientation tag.
    let sx: number, sy: number;
    switch (orientation) {
      case 2: sx = src.width - 1 - x; sy = y; break;
      case 3: sx = src.width - 1 - x; sy = src.height - 1 - y; break;
      case 4: sx = x; sy = src.height - 1 - y; break;
      case 5: sx = y; sy = x; break;
      case 6: sx = y; sy = src.height - 1 - x; break;
      case 7: sx = src.width - 1 - y; sy = src.height - 1 - x; break;
      default: sx = src.width - 1 - y; sy = x; break;   // 8
    }
    const s = (sy * src.width + sx) * 3, o = (y * width + x) * 3;
    rgb[o] = src.rgb[s]; rgb[o + 1] = src.rgb[s + 1]; rgb[o + 2] = src.rgb[s + 2];
  }
  return { width, height, rgb };
}
// Area-averaging downscale (each output pixel is the exact coverage-weighted mean of the source pixels under it): no aliasing, no upscaling.
function downscale(src: Raster, dw: number, dh: number): Raster {
  const weights = (sn: number, dn: number) => {
    const ratio = sn / dn, out: { start: number; w: Float64Array }[] = [];
    for (let d = 0; d < dn; d++) {
      const a = d * ratio, z = (d + 1) * ratio, start = Math.floor(a), end = Math.min(sn, Math.ceil(z));
      const w = new Float64Array(end - start);
      for (let s = start; s < end; s++) w[s - start] = (Math.min(z, s + 1) - Math.max(a, s)) / ratio;
      out.push({ start, w });
    }
    return out;
  };
  const wx = weights(src.width, dw), wy = weights(src.height, dh);
  const mid = new Float64Array(dw * src.height * 3);
  for (let y = 0; y < src.height; y++) for (let x = 0; x < dw; x++) {
    const { start, w } = wx[x]; let r = 0, g = 0, bl = 0;
    for (let k = 0; k < w.length; k++) { const s = (y * src.width + start + k) * 3; r += src.rgb[s] * w[k]; g += src.rgb[s + 1] * w[k]; bl += src.rgb[s + 2] * w[k]; }
    const o = (y * dw + x) * 3; mid[o] = r; mid[o + 1] = g; mid[o + 2] = bl;
  }
  const rgb = new Uint8Array(dw * dh * 3);
  for (let y = 0; y < dh; y++) {
    const { start, w } = wy[y];
    for (let x = 0; x < dw; x++) {
      let r = 0, g = 0, bl = 0;
      for (let k = 0; k < w.length; k++) { const s = ((start + k) * dw + x) * 3; r += mid[s] * w[k]; g += mid[s + 1] * w[k]; bl += mid[s + 2] * w[k]; }
      const o = (y * dw + x) * 3; rgb[o] = Math.min(255, Math.round(r)); rgb[o + 1] = Math.min(255, Math.round(g)); rgb[o + 2] = Math.min(255, Math.round(bl));
    }
  }
  return { width: dw, height: dh, rgb };
}

// ---------------------------------------------------------------- baseline JPEG encoder (4:2:0, standard Annex K tables, no metadata)
const stdLuma = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const stdChroma = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
  99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99];
const dcLumaCounts = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], dcLumaValues = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const dcChromaCounts = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0], dcChromaValues = dcLumaValues;
const acLumaCounts = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
const acLumaValues = [0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71, 0x14, 0x32, 0x81, 0x91, 0xa1, 0x08,
  0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72, 0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x34, 0x35,
  0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69,
  0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3,
  0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4,
  0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa];
const acChromaCounts = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
const acChromaValues = [0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22, 0x32, 0x81, 0x08, 0x14, 0x42, 0x91,
  0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0, 0x15, 0x62, 0x72, 0xd1, 0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26, 0x27, 0x28, 0x29, 0x2a,
  0x35, 0x36, 0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68,
  0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a,
  0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2,
  0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa];
function codes(counts: number[], values: number[]) {
  const table = new Map<number, [number, number]>(); let code = 0, k = 0;
  for (let len = 1; len <= 16; len++) { for (let i = 0; i < counts[len - 1]; i++) table.set(values[k++], [code++, len]); code <<= 1; }
  return table;
}
const enc = { dcY: codes(dcLumaCounts, dcLumaValues), acY: codes(acLumaCounts, acLumaValues), dcC: codes(dcChromaCounts, dcChromaValues), acC: codes(acChromaCounts, acChromaValues) };

export function encodeJpeg(img: Raster, quality: number) {
  const q = Math.max(1, Math.min(100, quality));
  const scaleFactor = q < 50 ? 5000 / q : 200 - q * 2;
  const table = (base: number[]) => base.map(v => Math.max(1, Math.min(255, Math.floor((v * scaleFactor + 50) / 100))));
  const qy = table(stdLuma), qc = table(stdChroma);
  const out: number[] = [];
  const u16 = (v: number) => out.push(v >> 8, v & 255);
  const marker = (m: number, body: number[]) => { out.push(0xff, m); u16(body.length + 2); out.push(...body); };
  out.push(0xff, 0xd8);
  // JFIF: version 1.01, density in dots per inch = the print resolution the copy was sized for. No other metadata.
  marker(0xe0, [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, printBox.dpi >> 8, printBox.dpi & 255, printBox.dpi >> 8, printBox.dpi & 255, 0, 0]);
  marker(0xdb, [0, ...Array.from(zigzag, k => qy[k]), 1, ...Array.from(zigzag, k => qc[k])]);
  marker(0xc0, [8, img.height >> 8, img.height & 255, img.width >> 8, img.width & 255, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1]);
  marker(0xc4, [0x00, ...dcLumaCounts, ...dcLumaValues, 0x10, ...acLumaCounts, ...acLumaValues, 0x01, ...dcChromaCounts, ...dcChromaValues, 0x11, ...acChromaCounts, ...acChromaValues]);
  marker(0xda, [3, 1, 0x00, 2, 0x11, 3, 0x11, 0, 63, 0]);
  let acc = 0, n = 0;
  const put = (code: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      acc = (acc << 1) | ((code >> i) & 1); n++;
      if (n === 8) { out.push(acc); if (acc === 0xff) out.push(0); acc = 0; n = 0; }
    }
  };
  const category = (v: number) => { let a = Math.abs(v), c = 0; while (a) { c++; a >>= 1; } return c; };
  const bitsOf = (v: number, c: number) => v < 0 ? v + (1 << c) - 1 : v;
  const coef = new Float64Array(64), tmp = new Float64Array(64);
  const encodeBlock = (samples: Float64Array, qt: number[], dc: Map<number, [number, number]>, ac: Map<number, [number, number]>, pred: number) => {
    for (let u = 0; u < 8; u++) for (let y = 0; y < 8; y++) { let s = 0; for (let x = 0; x < 8; x++) s += cosTable[x * 8 + u] * samples[y * 8 + x]; tmp[y * 8 + u] = s; }
    for (let v = 0; v < 8; v++) for (let u = 0; u < 8; u++) { let s = 0; for (let y = 0; y < 8; y++) s += cosTable[y * 8 + v] * tmp[y * 8 + u]; coef[v * 8 + u] = s; }
    const zz = new Int32Array(64);
    for (let k = 0; k < 64; k++) zz[k] = Math.round(coef[zigzag[k]] / qt[zigzag[k]]);
    const diff = zz[0] - pred, c = category(diff), d = dc.get(c)!;
    put(d[0], d[1]); if (c) put(bitsOf(diff, c), c);
    let run = 0;
    for (let k = 1; k < 64; k++) {
      if (!zz[k]) { run++; continue; }
      while (run > 15) { const z = ac.get(0xf0)!; put(z[0], z[1]); run -= 16; }
      const s = category(zz[k]), a = ac.get((run << 4) | s)!;
      put(a[0], a[1]); put(bitsOf(zz[k], s), s); run = 0;
    }
    if (run) { const e = ac.get(0x00)!; put(e[0], e[1]); }
    return zz[0];
  };
  const { width, height, rgb } = img;
  const px = (x: number, y: number) => (Math.min(height - 1, y) * width + Math.min(width - 1, x)) * 3;
  const Y = new Float64Array(64), Cb = new Float64Array(64), Cr = new Float64Array(64);
  let py = 0, pcb = 0, pcr = 0;
  for (let my = 0; my < height; my += 16) for (let mx = 0; mx < width; mx += 16) {
    for (let by = 0; by < 2; by++) for (let bx = 0; bx < 2; bx++) {
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const o = px(mx + bx * 8 + x, my + by * 8 + y);
        Y[y * 8 + x] = 0.299 * rgb[o] + 0.587 * rgb[o + 1] + 0.114 * rgb[o + 2] - 128;
      }
      py = encodeBlock(Y, qy, enc.dcY, enc.acY, py);
    }
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      let cb = 0, cr = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const o = px(mx + x * 2 + dx, my + y * 2 + dy);
        cb += -0.168736 * rgb[o] - 0.331264 * rgb[o + 1] + 0.5 * rgb[o + 2];
        cr += 0.5 * rgb[o] - 0.418688 * rgb[o + 1] - 0.081312 * rgb[o + 2];
      }
      Cb[y * 8 + x] = cb / 4; Cr[y * 8 + x] = cr / 4;
    }
    pcb = encodeBlock(Cb, qc, enc.dcC, enc.acC, pcb);
    pcr = encodeBlock(Cr, qc, enc.dcC, enc.acC, pcr);
  }
  if (n) put((1 << (8 - n)) - 1, 8 - n);   // pad with 1-bits
  out.push(0xff, 0xd9);
  return Buffer.from(out);
}
