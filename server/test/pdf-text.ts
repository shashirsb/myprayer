// Test helper: the Latin text drawn in a pdfkit PDF (one string per drawing call). pdfkit writes Helvetica text as hex pieces split at kerning pairs;
// text set in an embedded font (Kannada) appears only as glyph numbers, so it is not returned.
import { inflateSync } from 'node:zlib';
export function pdfLines(pdf: Buffer): string[] {
  const out: string[] = [];
  const s = pdf.toString('latin1');
  for (const m of s.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let t: string;
    try { t = inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch { continue; }
    for (const arr of t.matchAll(/\[([^\]]*)\]\s*TJ/g)) {
      const parts = [...arr[1].matchAll(/<([0-9a-f]*)>/g)].map(h => Buffer.from(h[1], 'hex'));
      // an embedded (Identity-H) font shows two-byte glyph numbers: those start with a zero byte
      if (parts.some(p => p.length && p[0] === 0)) continue;
      out.push(parts.map(p => p.toString('latin1')).join(''));
    }
  }
  return out;
}
export const pdfHas = (pdf: Buffer, text: string) => pdfLines(pdf).some(l => l.includes(text));
export const pdfFonts = (pdf: Buffer) => [...pdf.toString('latin1').matchAll(/\/FontName \/([A-Za-z0-9+-]+)/g)].map(m => m[1]);
