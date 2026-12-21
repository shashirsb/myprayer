// Two generated records for a registered temple (G12): the temple registration acknowledgement and the Executive Officer appointment record.
// Both are A4 PDFs with the My Temple mark, a header and footer on every page, an English and Kannada temple name (Noto Sans Kannada, shaped by
// pdfkit's font layout), and a verification reference. They are NOT statutory certificates: the footer says so, and statutory wording is awaiting
// the department's confirmation. Colours: black, white, red and yellow only.
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import type { RegistryChange, TempleRecord } from './registry.ts';

const asset = (name: string) => fileURLToPath(new URL('../assets/' + name, import.meta.url));
const RED = '#B3171B', YELLOW = '#F2B705', BLACK = '#111111', GREY = '#555555', LIGHT = '#F7F1DC';
const KN = asset('fonts/NotoSansKannada-Regular.ttf'), KN_BOLD = asset('fonts/NotoSansKannada-Bold.ttf'), LOGO = asset('staff/art/mytemple-logo.png');
const ist = (iso: string, time = true) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'long', ...(time ? { timeStyle: 'short' } : {}) }) + (time ? ' IST' : '');
const hasKannada = (s: string) => /[ಀ-೿]/.test(s);

export type DocumentPeople = { approver: string; eo?: string };
export type DocumentFacts = { title: string; rows: [string, string][]; sections: { heading: string; rows: [string, string][] }[]; reference: string; generatedAt: string; subject: string };

// A short reference that changes whenever the facts it covers change: SHA-256 of the facts, shown in groups. It lets an official compare a
// printout with the current record; it is not a signature.
export function verificationReference(kind: string, facts: unknown) {
  const hex = createHash('sha256').update(kind + '\n' + JSON.stringify(facts)).digest('hex').slice(0, 20).toUpperCase();
  return `MT-${kind === 'acknowledgement' ? 'RA' : 'EO'}-${hex.slice(0, 5)}-${hex.slice(5, 10)}-${hex.slice(10, 15)}-${hex.slice(15, 20)}`;
}
const short = (id: string) => id.slice(0, 8).toUpperCase();

export function acknowledgementFacts(t: TempleRecord, onboarding: RegistryChange | undefined, people: DocumentPeople, now: Date): DocumentFacts {
  const core: [string, string][] = [
    ['Temple name', t.name], ['Temple name in Kannada', t.names?.official_kn ?? '—'], ['Temple ID', t.temple_id ?? '—'], ['ITMS code', t.itms ?? '—'], ['Registry code', t.registryCode],
    ['Main deity', t.names?.main_deity_normalized ?? '—'], ['Muzrai grade', t.source_system?.muzrai_grade ?? '—'],
  ];
  const place: [string, string][] = [
    ['Address', t.location?.address_verified ?? '—'], ['Taluk', t.location?.taluk ?? '—'], ['District', t.location?.district ?? '—'], ['PIN code', t.location?.pincode ?? '—'],
    ['District office (jurisdiction)', t.jurisdiction], ['State', t.location?.state ?? t.stateScope],
  ];
  const approval: [string, string][] = [
    ['Registration date', ist(t.createdAt, false)], ['Approved by', people.approver], ['Approval reference', onboarding ? short(onboarding.id) : '—'],
    ['Record version', String(t.version)],
  ];
  const reference = verificationReference('acknowledgement', { id: t.id, code: t.registryCode, version: t.version, core, place, at: t.createdAt });
  return { title: 'Temple Registration Acknowledgement', subject: t.name, rows: [], reference, generatedAt: now.toISOString(),
    sections: [{ heading: 'The temple', rows: core }, { heading: 'Address and jurisdiction', rows: place }, { heading: 'Registration', rows: approval }] };
}

export function appointmentFacts(t: TempleRecord, change: RegistryChange, people: DocumentPeople, now: Date): DocumentFacts {
  const order = change.decision?.order;
  const authority: [string, string][] = order ? [
    ['Department order reference', order.reference], ['Authority valid until', ist(order.validUntil, false)],
    ['Limit on each decision', order.maximumAmountMinor !== undefined ? 'Up to Rs. ' + (order.maximumAmountMinor / 100).toLocaleString('en-IN') : 'No amount limit recorded'],
  ] : [['Department order reference', 'None recorded: the Executive Officer cannot approve anything until an order is recorded'], ['Authority valid until', '—'], ['Limit on each decision', '—']];
  const appointment: [string, string][] = [
    ['Executive Officer', people.eo ?? change.proposed.nominee ?? '—'], ['Sign-in name', change.proposed.nominee ?? '—'], ['Temple', t.name], ['Temple ID', t.temple_id ?? t.registryCode],
    ['Appointment date', change.decision ? ist(change.decision.at, false) : '—'], ['Approved by', people.approver], ['Approval reference', short(change.id)],
  ];
  const history: [string, string][] = [
    ['Nominated', `${change.proposedBy}, ${ist(change.proposedAt)}. Reason: ${change.reason.replace(/[.\s]+$/, '')}`],
    ['Approved', change.decision ? `${change.decision.by}, ${ist(change.decision.at)}. Reason: ${change.decision.reason.replace(/[.\s]+$/, '')}${change.decision.authorityReference ? '. Authority: ' + change.decision.authorityReference : ''}` : '—'],
  ];
  const reference = verificationReference('eo-appointment', { id: t.id, change: change.id, appointment, authority, history });
  return { title: 'Executive Officer Appointment Record', subject: t.name, rows: [], reference, generatedAt: now.toISOString(),
    sections: [{ heading: 'Appointment', rows: appointment }, { heading: 'Authority and limits', rows: authority }, { heading: 'Approval history', rows: history }] };
}

// Renders the facts. Text with Kannada letters is set in Noto Sans Kannada; everything else in Helvetica.
export function renderDocument(doc: DocumentFacts, templeKannada?: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const pdf = new PDFDocument({ size: 'A4', margins: { top: 120, bottom: 80, left: 56, right: 56 }, bufferPages: true,
      info: { Title: doc.title + ' - ' + doc.subject, Author: 'My Temple', Subject: 'Generated record, not a statutory certificate', Keywords: doc.reference } });
    const chunks: Buffer[] = [];
    pdf.on('data', c => chunks.push(c)); pdf.on('end', () => resolve(Buffer.concat(chunks))); pdf.on('error', reject);
    pdf.registerFont('kn', KN); pdf.registerFont('kn-bold', KN_BOLD);
    const font = (text: string, bold = false) => pdf.font(hasKannada(text) ? (bold ? 'kn-bold' : 'kn') : (bold ? 'Helvetica-Bold' : 'Helvetica'));
    const W = pdf.page.width, left = 56, right = W - 56, inner = right - left;
    const labelW = 150;

    if (templeKannada) {
      font(templeKannada, true).fontSize(17).fillColor(RED).text(templeKannada, left, pdf.y, { width: inner });
      pdf.moveDown(0.3);
    }
    pdf.font('Helvetica-Bold').fontSize(20).fillColor(BLACK).text(doc.subject, left, pdf.y, { width: inner });
    pdf.moveDown(0.4);
    pdf.font('Helvetica').fontSize(10).fillColor(GREY).text('This is a record generated by My Temple from the approved temple registry. It is not an official statutory certificate.', left, pdf.y, { width: inner });
    pdf.moveDown(1);

    for (const section of doc.sections) {
      if (pdf.y > pdf.page.height - 200) pdf.addPage();
      const top = pdf.y;
      pdf.rect(left, top, inner, 22).fill(LIGHT);
      pdf.rect(left, top, 4, 22).fill(RED);
      pdf.font('Helvetica-Bold').fontSize(11).fillColor(BLACK).text(section.heading, left + 12, top + 6, { width: inner - 16 });
      pdf.y = top + 28;
      for (const [label, value] of section.rows) {
        font(label, false);
        const labelHeight = pdf.font('Helvetica-Bold').fontSize(9.5).heightOfString(label, { width: labelW - 8 });
        font(value).fontSize(10);
        const valueHeight = pdf.heightOfString(value, { width: inner - labelW });
        const rowHeight = Math.max(labelHeight, valueHeight) + 8;
        if (pdf.y + rowHeight > pdf.page.height - 90) pdf.addPage();
        const y = pdf.y;
        pdf.font('Helvetica-Bold').fontSize(9.5).fillColor(GREY).text(label, left + 4, y, { width: labelW - 8 });
        font(value).fontSize(10).fillColor(BLACK).text(value, left + labelW, y, { width: inner - labelW });
        pdf.moveTo(left, y + rowHeight - 3).lineTo(right, y + rowHeight - 3).lineWidth(0.4).strokeColor('#D9D2BC').stroke();
        pdf.y = y + rowHeight;
      }
      pdf.moveDown(0.8);
    }

    // Verification box.
    if (pdf.y > pdf.page.height - 170) pdf.addPage();
    const vy = pdf.y + 6;
    pdf.rect(left, vy, inner, 76).lineWidth(1).strokeColor(YELLOW).stroke();
    pdf.font('Helvetica-Bold').fontSize(9.5).fillColor(BLACK).text('Verification reference', left + 10, vy + 8);
    pdf.font('Courier-Bold').fontSize(13).fillColor(RED).text(doc.reference, left + 10, vy + 22);
    pdf.font('Helvetica').fontSize(8.5).fillColor(GREY).text('The reference is computed from the facts in this document. If the record changes, a new document carries a different reference. Quote it when asking the District Commissioner\'s office to confirm a copy. Generated ' + ist(doc.generatedAt) + '.', left + 10, vy + 40, { width: inner - 20 });

    // Header and footer on every page.
    const range = pdf.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      pdf.switchToPage(i);
      pdf.page.margins.top = 0; pdf.page.margins.bottom = 0;
      pdf.rect(0, 0, W, 74).fill(BLACK);
      pdf.rect(0, 74, W, 5).fill(YELLOW);
      pdf.image(LOGO, left, 14, { width: 46, height: 46 });
      pdf.font('Helvetica-Bold').fontSize(18).fillColor('#FFFFFF').text('My Temple', left + 58, 20, { lineBreak: false });
      pdf.font('Helvetica').fontSize(10).fillColor(YELLOW).text(doc.title, left + 58, 44, { lineBreak: false });
      const h = pdf.page.height;
      pdf.moveTo(left, h - 62).lineTo(right, h - 62).lineWidth(0.8).strokeColor(RED).stroke();
      pdf.font('Helvetica').fontSize(8).fillColor(GREY).text('Generated by My Temple. Not a statutory certificate; statutory wording awaits the department\'s confirmation.', left, h - 54, { width: inner - 60, lineBreak: false });
      pdf.text(`Ref ${doc.reference}`, left, h - 42, { width: inner - 60, lineBreak: false });
      pdf.font('Helvetica-Bold').fontSize(9).fillColor(BLACK).text(`Page ${i + 1} of ${range.count}`, right - 80, h - 54, { width: 80, align: 'right', lineBreak: false });
    }
    pdf.end();
  });
}
