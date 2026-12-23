// Printable reports (Reports & Analytics) as a PDF: A4 landscape, tables with a header row repeated on every page, subtotal and total rows,
// "Page x of y" footers and signature lines for the register. pdfkit lays the text out; text with Kannada letters is set in Noto Sans Kannada
// (embedded and shaped), everything else in Helvetica, run by run, so a line may mix both. The rupee sign and the amount after it use the embedded font (Helvetica has no rupee sign).
// Every page carries the Kannada banner of the department's receipts (ಕರ್ನಾಟಕ ಸರ್ಕಾರ ...), as the print sheet does.
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

export type PdfColumn = { label: string; width: number; align?: 'left' | 'right' };
export type PdfRow = { cells: string[]; style?: 'normal' | 'subtotal' | 'total' | 'group' };
export type PdfTable = { heading?: string; columns: PdfColumn[]; rows: PdfRow[] };
export type PdfReport = { title: string; lines: string[]; tables: PdfTable[]; notes?: string[]; signatures?: string[]; footer: string };


const W = 842, H = 595, M = 30, ROW = 15, FONT = 8;
const asset = (name: string) => fileURLToPath(new URL('../assets/' + name, import.meta.url));
const KN = asset('fonts/NotoSansKannada-Regular.ttf'), KN_BOLD = asset('fonts/NotoSansKannada-Bold.ttf');
const hasKannada = (s: string) => /[\u0C80-\u0CFF]/.test(s);
const clean = (s: string) => s.replaceAll('–', '-').replaceAll('—', '-').replaceAll('×', 'x').replaceAll('·', '-').replace(/[^\x20-\x7e\xa0-\xff\u0C80-\u0CFF\u200c\u200d\u20b9]/g, '?');
// The banner of the department's receipts, in Kannada: state, department.
const BANNER = ['ಕರ್ನಾಟಕ ಸರ್ಕಾರ', 'ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು ಮತ್ತು ಧರ್ಮಾದಾಯ ದತ್ತಿಗಳ ಇಲಾಖೆ'];
const kannadaSignatures: Record<string, string> = { 'Prepared by (name, date)': 'ತಯಾರಿಸಿದವರು', 'Checked by accountant': 'ಲೆಕ್ಕಾಧಿಕಾರಿ ಪರಿಶೀಲನೆ', 'Executive Officer': 'ಕಾರ್ಯ ನಿರ್ವಾಹಕ ಅಧಿಕಾರಿ' };

type Doc = InstanceType<typeof PDFDocument>;
// Runs of text: Kannada letters (with the joiners and the marks inside a word) against everything else.
const runs = (s: string): { t: string; kn: boolean }[] => {
  const out: { t: string; kn: boolean }[] = [];
  // An amount ("₹1,250.00") is drawn whole in the embedded font, which has the rupee sign (Helvetica does not).
  for (const m of clean(s).matchAll(/\u20b9[\d,.\u00a0]*|[\u0C80-\u0CFF\u200c\u200d]+(?:[ ][\u0C80-\u0CFF\u200c\u200d]+)*|[^\u0C80-\u0CFF\u200c\u200d\u20b9]+/g)) out.push({ t: m[0], kn: hasKannada(m[0]) || m[0].startsWith('\u20b9') });
  return out;
};
const face = (kn: boolean, bold: boolean) => kn ? (bold ? 'kn-bold' : 'kn') : (bold ? 'Helvetica-Bold' : 'Helvetica');
function widthOf(pdf: Doc, s: string, size: number, bold: boolean) { let w = 0; for (const r of runs(s)) w += pdf.font(face(r.kn, bold)).fontSize(size).widthOfString(r.t); return w; }
function fit(pdf: Doc, s: string, width: number, size: number, bold = false) {
  let t = clean(s);
  if (widthOf(pdf, t, size, bold) <= width) return t;
  const chars = [...t];
  while (chars.length > 1 && widthOf(pdf, chars.join('') + '...', size, bold) > width) chars.pop();
  return chars.join('') + '...';
}
function put(pdf: Doc, s: string, x: number, top: number, size: number, bold = false, right = 0) {
  const total = widthOf(pdf, s, size, bold); let cx = right ? right - total : x;
  for (const r of runs(s)) { pdf.font(face(r.kn, bold)).fontSize(size).text(r.t, cx, top, { lineBreak: false }); cx += pdf.widthOfString(r.t); }
}
const rect = (pdf: Doc, x: number, top: number, w: number, h: number, gray: number) => { pdf.save().fillColor(String('#' + Math.round(gray * 255).toString(16).padStart(2, '0').repeat(3))).rect(x, top, w, h).fill().restore(); };
const rule = (pdf: Doc, x1: number, y1: number, x2: number, y2: number, width = 0.5, color = '#000000') => { pdf.save().lineWidth(width).strokeColor(color).moveTo(x1, y1).lineTo(x2, y2).stroke().restore(); };

export function reportPdf(r: PdfReport): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: [W, H], margin: 0, bufferPages: true, info: { Title: clean(r.title), Producer: 'MyTemple reports' } });
    const chunks: Buffer[] = [];
    pdf.on('data', c => chunks.push(c)); pdf.on('end', () => resolve(Buffer.concat(chunks))); pdf.on('error', reject);
    pdf.registerFont('kn', KN); pdf.registerFont('kn-bold', KN_BOLD);
    // Positions below are from the TOP of the page (pdfkit's y axis).
    let y = M;
    const newPage = (first: boolean) => {
      if (!first) pdf.addPage();
      y = M;
      if (first) {
        pdf.fillColor('#000000');
        for (const [i, line] of BANNER.entries()) { const w = widthOf(pdf, line, i ? 9 : 12, true); put(pdf, line, (W - w) / 2, y, i ? 9 : 12, true); y += i ? 14 : 17; }
        y += 4; rule(pdf, M, y, W - M, y, 1.2, '#B3171B'); y += 8;
        put(pdf, fit(pdf, r.title, W - 2 * M, 14, true), M, y, 14, true); y += 22;
        for (const l of r.lines) { put(pdf, fit(pdf, l, W - 2 * M, 9), M, y, 9); y += 12; }
        y += 6;
      } else { put(pdf, fit(pdf, r.title + ' (continued)', W - 2 * M, 9, true), M, y, 9, true); y += 18; }
    };
    const header = (t: PdfTable) => {
      rect(pdf, M, y, W - 2 * M, ROW, 0.88); pdf.fillColor('#000000');
      let x = M;
      for (const c of t.columns) { const s = fit(pdf, c.label, c.width - 6, FONT, true); if (c.align === 'right') put(pdf, s, 0, y + 3.5, FONT, true, x + c.width - 3); else put(pdf, s, x + 3, y + 3.5, FONT, true); x += c.width; }
      y += ROW;
    };
    const room = (needed: number) => y + needed > H - M - 20;
    newPage(true);
    for (const t of r.tables) {
      if (room((t.heading ? 18 : 0) + 3 * ROW + 3)) newPage(false);
      if (t.heading) { put(pdf, fit(pdf, t.heading, W - 2 * M, 10, true), M, y, 10, true); y += 18; }
      header(t);
      if (!t.rows.length) { put(pdf, 'Nothing in this period.', M + 3, y + 3.5, FONT); y += ROW; }
      for (const row of t.rows) {
        if (room(ROW)) { newPage(false); if (t.heading) { put(pdf, fit(pdf, t.heading + ' (continued)', W - 2 * M, 10, true), M, y, 10, true); y += 18; } header(t); }
        const bold = row.style === 'subtotal' || row.style === 'total' || row.style === 'group';
        if (row.style === 'total') rect(pdf, M, y, W - 2 * M, ROW, 0.8); else if (row.style === 'subtotal') rect(pdf, M, y, W - 2 * M, ROW, 0.94);
        pdf.fillColor('#000000');
        let x = M;
        t.columns.forEach((c, i) => {
          // A left-aligned cell runs on over the empty cells after it (labels of subtotal and total rows).
          let width = c.width;
          if (c.align !== 'right') for (let j = i + 1; j < t.columns.length && !(row.cells[j] ?? '') && t.columns[j].align !== 'right'; j++) width += t.columns[j].width;
          const s = fit(pdf, row.cells[i] ?? '', width - 6, FONT, bold);
          if (s) { if (c.align === 'right') put(pdf, s, 0, y + 3.5, FONT, bold, x + c.width - 3); else put(pdf, s, x + 3, y + 3.5, FONT, bold); }
          x += c.width;
        });
        rule(pdf, M, y + ROW, W - M, y + ROW, 0.3, '#BFBFBF');
        y += ROW;
      }
      y += 12;
    }
    for (const note of r.notes ?? []) { if (room(12)) newPage(false); put(pdf, fit(pdf, note, W - 2 * M, 8), M, y, 8); y += 11; }
    if (r.signatures?.length) {
      if (room(60)) newPage(false);
      y += 40;
      const slot = (W - 2 * M) / r.signatures.length;
      r.signatures.forEach((s, i) => { const x = M + i * slot; rule(pdf, x, y, x + slot - 30, y, 0.6); put(pdf, fit(pdf, s, slot - 30, 8), x, y + 3, 8); if (kannadaSignatures[s]) put(pdf, kannadaSignatures[s], x, y + 14, 8); });
    }
    const range = pdf.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      pdf.switchToPage(range.start + i); pdf.fillColor('#666666');
      put(pdf, fit(pdf, `${r.footer}   Page ${i + 1} of ${range.count}`, W - 2 * M, 7), M, H - M + 6, 7); pdf.fillColor('#000000');
    }
    pdf.end();
  });
}
