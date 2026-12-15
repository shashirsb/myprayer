// A small, dependency-free PDF writer for printable reports (Reports & Analytics). A4 landscape, the standard Helvetica fonts (no embedding),
// tables with a header row repeated on every page, subtotal and total rows, "Page x of y" footers and signature lines for the register.
// Text is WinAnsi (Latin-1): characters outside it print as "?", and the rupee sign is written "Rs.". Kannada text would need an embedded font.
export type PdfColumn = { label: string; width: number; align?: 'left' | 'right' };
export type PdfRow = { cells: string[]; style?: 'normal' | 'subtotal' | 'total' | 'group' };
export type PdfTable = { heading?: string; columns: PdfColumn[]; rows: PdfRow[] };
export type PdfReport = { title: string; lines: string[]; tables: PdfTable[]; notes?: string[]; signatures?: string[]; footer: string };

const W = 842, H = 595, M = 30, ROW = 15, FONT = 8;
// Helvetica advance widths (1/1000 em) for code points 32..126.
const widths = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const clean = (s: string) => s.replaceAll('₹', 'Rs.').replaceAll('–', '-').replaceAll('—', '-').replaceAll('×', 'x').replaceAll('·', '-').replace(/[^\x20-\x7e\xa0-\xff]/g, '?');
const textWidth = (s: string, size: number, bold = false) => [...s].reduce((w, c) => w + (widths[c.charCodeAt(0) - 32] ?? 556), 0) * size / 1000 * (bold ? 1.06 : 1);
function fit(s: string, width: number, size: number, bold = false) {
  let t = clean(s);
  if (textWidth(t, size, bold) <= width) return t;
  while (t.length > 1 && textWidth(t + '...', size, bold) > width) t = t.slice(0, -1);
  return t + '...';
}
const esc = (s: string) => s.replace(/[\\()]/g, c => '\\' + c);
const n = (v: number) => Number(v.toFixed(2)).toString();

type Op = string;
function text(x: number, y: number, s: string, size: number, bold = false): Op {
  return `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${n(x)} ${n(y)} Td (${esc(s)}) Tj ET`;
}
const rect = (x: number, y: number, w: number, h: number, gray: number) => `${gray} g ${n(x)} ${n(y)} ${n(w)} ${n(h)} re f 0 g`;
const line = (x1: number, y1: number, x2: number, y2: number, width = 0.5) => `${width} w ${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`;

// Lays the report out into pages of drawing operations.
function layout(r: PdfReport) {
  const pages: Op[][] = [];
  let ops: Op[] = [], y = 0;
  const newPage = (first: boolean) => {
    ops = []; pages.push(ops); y = H - M;
    if (first) {
      ops.push(text(M, y - 14, fit(r.title, W - 2 * M, 14, true), 14, true)); y -= 22;
      for (const l of r.lines) { ops.push(text(M, y - 9, fit(l, W - 2 * M, 9), 9)); y -= 12; }
      y -= 6;
    } else {
      ops.push(text(M, y - 9, fit(r.title + ' (continued)', W - 2 * M, 9, true), 9, true)); y -= 18;
    }
  };
  const header = (t: PdfTable) => {
    ops.push(rect(M, y - ROW, W - 2 * M, ROW, 0.88));
    let x = M;
    for (const c of t.columns) {
      const s = fit(c.label, c.width - 6, FONT, true);
      ops.push(text(c.align === 'right' ? x + c.width - 3 - textWidth(s, FONT, true) : x + 3, y - ROW + 4.5, s, FONT, true));
      x += c.width;
    }
    y -= ROW;
  };
  newPage(true);
  for (const t of r.tables) {
    if (y - (t.heading ? 18 : 0) - 3 * ROW < M + 20) newPage(false);
    if (t.heading) { ops.push(text(M, y - 12, fit(t.heading, W - 2 * M, 10, true), 10, true)); y -= 18; }
    header(t);
    if (!t.rows.length) { ops.push(text(M + 3, y - ROW + 4.5, 'Nothing in this period.', FONT)); y -= ROW; }
    for (const row of t.rows) {
      if (y - ROW < M + 20) { newPage(false); if (t.heading) { ops.push(text(M, y - 12, fit(t.heading + ' (continued)', W - 2 * M, 10, true), 10, true)); y -= 18; } header(t); }
      const bold = row.style === 'subtotal' || row.style === 'total' || row.style === 'group';
      if (row.style === 'total') ops.push(rect(M, y - ROW, W - 2 * M, ROW, 0.8));
      else if (row.style === 'subtotal') ops.push(rect(M, y - ROW, W - 2 * M, ROW, 0.94));
      let x = M;
      t.columns.forEach((c, i) => {
        // A left-aligned cell runs on over the empty cells after it (labels of subtotal and total rows).
        let width = c.width;
        if (c.align !== 'right') for (let j = i + 1; j < t.columns.length && !(row.cells[j] ?? '') && t.columns[j].align !== 'right'; j++) width += t.columns[j].width;
        const s = fit(row.cells[i] ?? '', width - 6, FONT, bold);
        if (s) ops.push(text(c.align === 'right' ? x + c.width - 3 - textWidth(s, FONT, bold) : x + 3, y - ROW + 4.5, s, FONT, bold));
        x += c.width;
      });
      ops.push('0.75 G', line(M, y - ROW, W - M, y - ROW, 0.3), '0 G');
      y -= ROW;
    }
    y -= 12;
  }
  for (const note of r.notes ?? []) {
    if (y - 12 < M + 20) newPage(false);
    ops.push(text(M, y - 9, fit(note, W - 2 * M, 8), 8)); y -= 11;
  }
  if (r.signatures?.length) {
    if (y - 60 < M + 20) newPage(false);
    y -= 40;
    const slot = (W - 2 * M) / r.signatures.length;
    r.signatures.forEach((s, i) => { const x = M + i * slot; ops.push(line(x, y, x + slot - 30, y, 0.6), text(x, y - 11, fit(s, slot - 30, 8), 8)); });
  }
  return pages;
}

export function reportPdf(r: PdfReport): Buffer {
  const pages = layout(r);
  const objects: string[] = [];
  const add = (body: string) => { objects.push(body); return objects.length; };
  const catalog = add(''), pagesId = add('');
  const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const kids: number[] = [];
  pages.forEach((ops, i) => {
    const footer = `${clean(r.footer)}   Page ${i + 1} of ${pages.length}`;
    const content = [...ops, '0.4 g', text(M, M - 12, fit(footer, W - 2 * M, 7), 7), '0 g'].join('\n');
    const stream = add(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${stream} 0 R >>`));
  });
  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${kids.map(k => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`;
  const info = add(`<< /Title (${esc(clean(r.title))}) /Producer (MyPrayer reports) >>`);
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => { offsets.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
