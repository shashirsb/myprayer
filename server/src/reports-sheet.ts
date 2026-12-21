// The A4 sheet of one transaction (Reports, Every transaction). Two formats, both black and white on A4 (Shashi, 2026-12-21):
//   receipt: what a devotee is given (the temple's receipt: logo and bar code of the number, Karnataka Government header, boxed title, number and date,
//            who paid, amount in figures and words, how it was paid, the attached photo, the Executive Officer's signature);
//   record:  every administrative paper of the temple (the hundi count sheet with its note and coin table, rent, payments): the same header and
//            boxed title, the fields of the entry, the amount in words and the Executive Officer's signature.
// The Kannada words are the department's own wording from its sample papers; nothing else is translated here.
import { escapeHtml as e } from './drawer.ts';
import type { PdfReport } from './reports-pdf.ts';
import type { ReportRow } from './reports.ts';

// Code 39 bar code (numbers like TR-X/ACM-2026/000001 use only characters it has). n = narrow, w = wide, bar-space-bar-space...
const c39: Record<string, string> = { 0: 'nnnwwnwnn', 1: 'wnnwnnnnw', 2: 'nnwwnnnnw', 3: 'wnwwnnnnn', 4: 'nnnwwnnnw', 5: 'wnnwwnnnn', 6: 'nnwwwnnnn', 7: 'nnnwnnwnw', 8: 'wnnwnnwnn', 9: 'nnwwnnwnn',
  A: 'wnnnnwnnw', B: 'nnwnnwnnw', C: 'wnwnnwnnn', D: 'nnnnwwnnw', E: 'wnnnwwnnn', F: 'nnwnwwnnn', G: 'nnnnnwwnw', H: 'wnnnnwwnn', I: 'nnwnnwwnn', J: 'nnnnwwwnn',
  K: 'wnnnnnnww', L: 'nnwnnnnww', M: 'wnwnnnnwn', N: 'nnnnwnnww', O: 'wnnnwnnwn', P: 'nnwnwnnwn', Q: 'nnnnnnwww', R: 'wnnnnnwwn', S: 'nnwnnnwwn', T: 'nnnnwnwwn',
  U: 'wwnnnnnnw', V: 'nwwnnnnnw', W: 'wwwnnnnnn', X: 'nwnnwnnnw', Y: 'wwnnwnnnn', Z: 'nwwnwnnnn', '-': 'nwnnnnwnw', '.': 'wwnnnnwnn', ' ': 'nwwnnnwnn', '*': 'nwnnwnwnn',
  $: 'nwnwnwnnn', '/': 'nwnwnnnwn', '+': 'nwnnnwnwn', '%': 'nnnwnwnwn' };
export function barcode(text: string, height = 46) {
  const chars = ('*' + text.toUpperCase().replace(/[^0-9A-Z\-. $/+%]/g, '-') + '*').split('');
  let x = 0; const bars: string[] = [];
  for (const [ci, ch] of chars.entries()) {
    const pat = c39[ch];
    for (let i = 0; i < 9; i++) { const w = pat[i] === 'w' ? 3 : 1; if (i % 2 === 0) bars.push(`<rect x="${x}" y="0" width="${w}" height="${height}"/>`); x += w; }
    if (ci < chars.length - 1) x += 1;
  }
  return `<svg class="rc-barcode" role="img" aria-label="Bar code of ${e(text)}" viewBox="0 0 ${x} ${height}" preserveAspectRatio="none" fill="#000">${bars.join('')}</svg>`;
}

const ones = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
const tens = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];
const below100 = (n: number) => n < 20 ? ones[n] : tens[Math.floor(n / 10)] + (n % 10 ? ' ' + ones[n % 10] : '');
const below1000 = (n: number) => [n >= 100 ? ones[Math.floor(n / 100)] + ' HUNDRED' : '', below100(n % 100)].filter(Boolean).join(' ');
// Indian grouping (crore, lakh, thousand), as on the department's receipts: "ONE HUNDRED ONE RUPEES ONLY".
export function rupeesInWords(minor: number) {
  const neg = minor < 0; const total = Math.abs(Math.round(minor));
  const rupees = Math.floor(total / 100), paise = total % 100;
  const parts: string[] = []; let n = rupees;
  for (const [size, name] of [[10_000_000, 'CRORE'], [100_000, 'LAKH'], [1000, 'THOUSAND']] as [number, string][]) { if (n >= size) { parts.push(below1000(Math.floor(n / size)) + ' ' + name); n %= size; } }
  if (n) parts.push(below1000(n));
  const words = (parts.join(' ') || 'ZERO') + ' RUPEES' + (paise ? ' AND ' + below100(paise) + ' PAISE' : '') + ' ONLY';
  return (neg ? 'MINUS ' : '') + words;
}

// Money the temple gives a receipt for to a devotee; every other type (and the hundi count) is an administrative paper.
const devoteeModules = new Set(['donations', 'accommodation', 'prasada', 'amenities', 'deity-visits', 'festivals']);
const devoteeTypes = new Set(['donation', 'hall', 'goshala']);
export const isDevoteeReceipt = (r: ReportRow) => devoteeTypes.has(r.type) || (devoteeModules.has(r.module) && r.type !== 'hundi');

const dmy = (day: string) => day.split('-').reverse().join('-');
const money = (m: number) => 'Rs. ' + (m / 100).toLocaleString('en-IN', { minimumFractionDigits: m % 100 ? 2 : 0, maximumFractionDigits: 2 });
type Temple = { name: string; registryCode: string; place?: string };
const header = (temple: Temple, number: string, withBarcode: boolean) =>
  `<img class="rc-watermark" src="/staff/art/karnataka-emblem" alt="">` +
  `<div class="rc-head"><div class="rc-left"><img class="rc-logo" src="/temple/logo" alt="" width="70" height="70">${withBarcode ? barcode(number) + `<p class="rc-no-code">${e(number)}</p>` : ''}</div>` +
  `<div class="rc-mid"><p class="rc-kn rc-state"><b>ಕರ್ನಾಟಕ</b><img src="/staff/art/karnataka-emblem" alt="" width="34" height="34"><b>ಸರ್ಕಾರ</b></p><p class="rc-kn rc-dept">ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು ಮತ್ತು ಧರ್ಮಾದಾಯ ದತ್ತಿಗಳ ಇಲಾಖೆ</p>` +
  `<p class="rc-temple">${e(temple.name)}</p>${temple.place ? `<p class="rc-kn rc-place"><b>${e(temple.place)}</b></p>` : ''}<p class="rc-code">Registry code ${e(temple.registryCode)}</p></div></div><div class="rc-rule"></div>`;
const signBox = (kn: string, en: string) => `<div class="rc-sig"><span class="rc-sig-line"></span><p class="rc-kn"><b>${kn}</b></p><p>${en}</p></div>`;
// The department's footer: the donor's signature (receipts), the Executive Officer's signature block and the special notice.
const notice = `<p class="rc-special"><b>ವಿಶೇಷ ಸೂಚನೆ</b> ದೇವಸ್ಥಾನಕ್ಕೆ ನೀಡುವಂತಹ ನಗದು, ನಾಣ್ಯ ಹಾಗು ಯಾವುದೇ ಇನ್ನಿತರ ವಸ್ತುಗಳನ್ನು ಆಡಳಿತ ಕಚೇರಿಗೆ ನೀಡಿ ಸೂಕ್ತ ರಸೀದಿ ಪಡೆಯತಕ್ಕದು.</p>`;
const foot = (donor: boolean, temple: Temple, number: string, printed: string, by: string) =>
  `<div class="rc-bottom">${donor ? signBox('ದಾನಿಗಳ ಸಹಿ', 'Signature of the payer') : '<span></span>'}${signBox('ಕಾರ್ಯ ನಿರ್ವಾಹಕ ಅಧಿಕಾರಿಗಳ ಪರವಾಗಿ', 'Executive Officer')}</div>${notice}` +
  `<div class="rc-fine"><span>${e(temple.name)} · ${e(temple.registryCode)} · ${e(number)}</span><span>Printed ${e(printed)} by ${e(by)}</span></div>`;
const cell = (label: string, value: string, cls = '') => `<div class="rc-cell${cls ? ' ' + cls : ''}"><span>${label}</span><b>${value}</b></div>`;
const table = (rows: [string, string | undefined][]) => `<table class="rc-table"><tbody>${rows.filter(([, v]) => v).map(([k, v]) => `<tr><th scope="row">${e(k)}</th><td>${e(v!)}</td></tr>`).join('')}</tbody></table>`;
const amountPanel = (r: ReportRow, label: string) => `<div class="rc-amountbox"><span class="rc-kn">${label}</span><b>${e(money(r.netMinor))}</b><p class="rc-words">${e(rupeesInWords(r.netMinor))}</p></div>`;

// The receipt's title is chosen by the transaction type (each type of each module has its own); ಕಾಣಿಕೆ ("offering") is used for donations only.
const titles: Record<string, [string, string]> = {
  donation: ['ಕಾಣಿಕೆ ರಸೀದಿ', 'Donation Receipt'], room: ['ವಸತಿ ರಸೀದಿ', 'Room Booking Receipt'], caution: ['ಭದ್ರತಾ ಠೇವಣಿ ರಸೀದಿ', 'Caution Deposit Receipt'],
  meal: ['ಊಟದ ರಸೀದಿ', 'Meal Coupon Receipt'], prasada: ['ಪ್ರಸಾದ ರಸೀದಿ', 'Prasada Receipt'],
  footwear: ['ಪಾದರಕ್ಷೆ ನಿಲ್ದಾಣ ರಸೀದಿ', 'Footwear Stand Receipt'], baggage: ['ಸಾಮಾನು ಕೊಠಡಿ ರಸೀದಿ', 'Cloak Room Receipt'], phone: ['ಮೊಬೈಲ್ ಠೇವಣಿ ರಸೀದಿ', 'Mobile Phone Deposit Receipt'],
  bathing: ['ಸ್ನಾನಗೃಹ ರಸೀದಿ', 'Bathing Receipt'], rest: ['ವಿಶ್ರಾಂತಿ ಗೃಹ ರಸೀದಿ', 'Rest Hall Receipt'], parking: ['ವಾಹನ ನಿಲುಗಡೆ ರಸೀದಿ', 'Parking Receipt'],
  tonsure: ['ಮುಡಿ ಸೇವೆ ರಸೀದಿ', 'Tonsure Receipt'], vehicle: ['ವಾಹನ ಸೇವೆ ರಸೀದಿ', 'Vehicle Service Receipt'], 'festival-sale': ['ಉತ್ಸವ ರಸೀದಿ', 'Festival Counter Receipt'],
  hall: ['ಮಂಟಪ ರಸೀದಿ', 'Hall (Mantapa) Receipt'], goshala: ['ಗೋಶಾಲೆ ಪ್ರಾಯೋಜಕತ್ವ ರಸೀದಿ', 'Goshala Sponsorship Receipt'], 'deity-visit': ['ದೇವರ ಮನೆ ಭೇಟಿ ರಸೀದಿ', 'Deity Home Visit Receipt'],
};
export const receiptTitle = (r: ReportRow) => { const t = titles[r.type]; return t ? `${t[0]} - ${t[1]}` : `ರಸೀದಿ - ${r.typeLabel} Receipt`; };

export function transactionSheet(r: ReportRow, ctx: { temple: Temple; printed: string; by: string; out: boolean; statusLabel: string; fields: [string, string][] }) {
  const flag = r.status !== 'completed' ? `<p class="rc-flag">${e(ctx.statusLabel.toUpperCase())}</p>` : '';
  const photo = r.photoHref ? `<figure class="rc-photo"><img src="${e(r.photoHref)}" alt="Photo attached to ${e(r.number)}"><figcaption>Attached photo</figcaption></figure>` : '';
  const sheetOpen = (cls: string) => `<div class="txn-sheet rc-sheet ${cls}" data-txn-sheet="${e(r.number)}" data-txn-format="${cls}">`;
  const meta = `<div class="rc-meta">${cell('ರಸೀದಿ ನಂ / Number', `<span class="rc-num">${e(r.number)}</span>`, 'rc-wide')}${cell('ದಿನಾಂಕ / Date', e(dmy(r.day)))}${cell('Time', e(r.at ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(r.at)) + ' IST' : ''))}</div>`;
  if (isDevoteeReceipt(r)) {
    return sheetOpen('rc-receipt') + header(ctx.temple, r.number, true) + `<h2 class="rc-title">${e(receiptTitle(r))}</h2>` + meta +
      `<div class="rc-body"><div class="rc-col">${table([['ಶ್ರೀಮತಿ/ಶ್ರೀ (Received from)', r.party], ['Type', r.typeLabel], ['Item', r.item + (r.quantity > 1 ? ' × ' + r.quantity : '')], ['Fund', r.fund],
        ['ಪಾವತಿ ಪ್ರಕಾರ (Paid by)', r.mode || undefined], ['ಸಂಖ್ಯೆ (Reference)', r.reference], ['Counter', r.counter || undefined]])}${amountPanel(r, 'ಮೊತ್ತ / Amount')}</div>${photo}</div>` +
      (r.note ? `<p class="rc-note"><b>Note</b> ${e(r.note)}</p>` : '') + flag + foot(true, ctx.temple, r.number, ctx.printed, ctx.by) + '</div>';
  }
  // Administrative paper: the ledger statement (compact header with a document box, dark-headed table, total row, stamp).
  const hundi = !!r.counted && r.type === 'hundi';
  const title = hundi ? 'ಹುಂಡಿ ಪರ್ಖಾವಣೆ ನಡವಳಿ' : ctx.out ? 'Payment record' : 'Transaction record';
  const time = r.at ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(r.at)) + ' IST' : '';
  const box = `<div class="rc-box"><div><span>DOCUMENT</span><span>${ctx.out ? 'PAYMENT' : 'RECORD'}</span></div><div><span>No.</span><b>${e(r.number.split('/').slice(1).join('/') || r.number)}</b></div><div><span>Date</span><b>${e(dmy(r.day))}</b></div><div><span>Time</span><b>${e(time)}</b></div></div>`;
  const top = `<img class="rc-watermark" src="/staff/art/karnataka-emblem" alt=""><div class="rc-top"><img class="rc-logo" src="/temple/logo" alt="" width="70" height="70"><div class="rc-mid"><p class="rc-kn rc-state"><b>ಕರ್ನಾಟಕ</b><img src="/staff/art/karnataka-emblem" alt="" width="34" height="34"><b>ಸರ್ಕಾರ</b></p><p class="rc-kn rc-dept">ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು ಮತ್ತು ಧರ್ಮಾದಾಯ ದತ್ತಿಗಳ ಇಲಾಖೆ</p><p class="rc-temple">${e(ctx.temple.name)}</p>${ctx.temple.place ? `<p class="rc-kn rc-place"><b>${e(ctx.temple.place)}</b></p>` : ''}</div>${box}</div>` +
    `<h3 class="rc-h3"><span class="rc-kn">${e(title)}</span><em>${ctx.out ? 'Voucher copy' : 'Office copy'} · ${e(ctx.statusLabel)}</em></h3>`;
  const stamp = `<div class="rc-stamp">${e(ctx.statusLabel.toUpperCase())}</div>`;
  const total = (label: string) => `<tfoot><tr><td colspan="3">${label}</td><td class="n">${e((r.netMinor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))}</td></tr></tfoot>`;
  const words = `<p class="rc-wordsbox"><b>In words:</b> ${e(rupeesInWords(r.netMinor))}</p>`;
  let body: string;
  if (hundi) {
    const notes = r.counted!.filter(c => /note$/.test(c.label)), coins = r.counted!.filter(c => /coin$/.test(c.label));
    const sum = (list: typeof notes) => list.reduce((n, c) => n + c.paise * c.pieces, 0);
    const lines = (list: typeof notes) => `<table class="rc-ledger rc-denom"><thead><tr><th>Denomination</th><th class="n">Pieces</th><th class="n">Rs.</th></tr></thead><tbody>${list.map(c => `<tr><td>Rs. ${c.paise / 100}</td><td class="n">${c.pieces}</td><td class="n">${(c.paise * c.pieces) / 100}</td></tr>`).join('')}</tbody></table>`;
    body = `<table class="rc-ledger"><thead><tr><th>ಹುಂಡಿ ಇರಿಸಿದ ಸ್ಥಳ</th><th>ಹುಂಡಿ ಇರಿಸಿದ ಸಂಖ್ಯೆ</th><th>ಹುಂಡಿ ತೆರೆದ ದಿನಾಂಕ</th><th>Reference</th></tr></thead><tbody><tr><td>${e(ctx.temple.name)}</td><td>${e(r.place ?? r.item)}</td><td>${e(dmy(r.openedDay ?? r.day))}</td><td>${e(r.reference ?? '')}</td></tr></tbody></table>` +
      `<p class="rc-sub">ಹುಂಡಿಯಲ್ಲಿ ದೊರೆತ ಹಣದ ವಿವರ</p><div class="rc-denoms"><div><h3>ನೋಟುಗಳು</h3>${lines(notes)}<p class="rc-subtotal">ನೋಟುಗಳ ಒಟ್ಟು <b>${e(money(sum(notes)))}</b></p></div>` +
      `<div><h3>ನಾಣ್ಯಗಳು</h3>${lines(coins)}<p class="rc-subtotal">ನಾಣ್ಯಗಳ ಒಟ್ಟು <b>${e(money(sum(coins)))}</b></p></div></div>` +
      `<table class="rc-ledger rc-totalonly">${total('ಒಟ್ಟು ಮೊತ್ತ / Total counted')}</table>${words}${r.note ? `<p class="rc-note">${e(r.note)}</p>` : ''}${photo}`;
  } else {
    const rows = ctx.fields.filter(([k]) => !['Date', 'Time', 'Temple', 'Notes', 'Amount', 'Item'].includes(k) && !/number$/i.test(k) || k === 'Ticket or serial numbers') as [string, string][];
    body = `<table class="rc-ledger"><thead><tr><th>Particulars</th><th>Details</th><th class="n">Qty</th><th class="n">Amount (Rs.)</th></tr></thead><tbody>` +
      `<tr><td>${e(r.typeLabel)}</td><td>${e(r.item)}</td><td class="n">${r.quantity}</td><td class="n">${e((r.netMinor / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))}</td></tr>` +
      rows.filter(([, v]) => v).map(([k, v]) => `<tr><td>${e(k)}</td><td colspan="3">${e(v)}</td></tr>`).join('') + `</tbody>${total('ಒಟ್ಟು ಮೊತ್ತ / Total')}</table>${words}` + (r.note ? `<p class="rc-note"><b>Note</b> ${e(r.note)}</p>` : '') + photo;
  }
  return sheetOpen('rc-record') + top + body + stamp + flag + foot(false, ctx.temple, r.number, ctx.printed, ctx.by) + '</div>';
}

// ---- A whole report (collection register, every transaction, money out) on A4 landscape, in the ledger statement format. ----
// Built from the same document the old PDF writer took, so the figures cannot differ. Printed from the report page (data-report-print).
export function reportSheet(doc: PdfReport, ctx: { id: string; temple: { name: string; registryCode: string; place?: string }; by: string; generated: string }) {
  const sum = (w: number[]) => w.reduce((a, b) => a + b, 0);
  const tables = doc.tables.map(t => {
    const total = sum(t.columns.map(c => c.width));
    const head = `<tr>${t.columns.map(c => `<th class="${c.align === 'right' ? 'n' : ''}" style="width:${(c.width / total * 100).toFixed(1)}%">${e(c.label)}</th>`).join('')}</tr>`;
    const body = t.rows.map(r => `<tr class="${r.style ? 'rc-' + r.style : ''}">${r.cells.map((c, i) => `<td class="${t.columns[i]?.align === 'right' ? 'n' : ''}">${e(c)}</td>`).join('')}</tr>`).join('');
    return `${t.heading ? `<h3 class="rc-sub">${e(t.heading)}</h3>` : ''}<table class="rc-ledger rc-listing"><thead>${head}</thead><tbody>${body}</tbody></table>`;
  }).join('');
  const box = `<div class="rc-box"><div><span>DOCUMENT</span><span>REPORT</span></div><div><span>Prepared by</span><b>${e(ctx.by)}</b></div><div><span>Generated</span><b>${e(ctx.generated)}</b></div></div>`;
  const top = `<img class="rc-watermark" src="/staff/art/karnataka-emblem" alt=""><div class="rc-top"><img class="rc-logo" src="/temple/logo" alt="" width="70" height="70"><div class="rc-mid"><p class="rc-kn rc-state"><b>ಕರ್ನಾಟಕ</b><img src="/staff/art/karnataka-emblem" alt="" width="34" height="34"><b>ಸರ್ಕಾರ</b></p><p class="rc-kn rc-dept">ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು ಮತ್ತು ಧರ್ಮಾದಾಯ ದತ್ತಿಗಳ ಇಲಾಖೆ</p><p class="rc-temple">${e(ctx.temple.name)}</p>${ctx.temple.place ? `<p class="rc-kn rc-place"><b>${e(ctx.temple.place)}</b></p>` : ''}</div>${box}</div>`;
  const title = doc.title.includes(':') ? doc.title.slice(doc.title.indexOf(':') + 1).trim() : doc.title;
  const meta = `<h3 class="rc-h3"><span>${e(title.charAt(0).toUpperCase() + title.slice(1))}</span><em>${e(doc.lines.find(l => l.startsWith('Period')) ?? '')}</em></h3><p class="rc-reportmeta">${doc.lines.filter(l => !l.startsWith('Period') && !l.startsWith('Generated')).map(e).join(' · ')}</p>`;
  const sigRow = `<div class="rc-bottom rc-sigs">${(doc.signatures ?? []).map(sg => `<div class="rc-sig"><span class="rc-sig-line"></span><p>${e(sg)}</p></div>`).join('')}</div>`;
  return `<div class="txn-sheet rc-sheet rc-record rc-report" data-report-sheet="${e(ctx.id)}" data-txn-page="rpt">${top}${meta}${tables}${(doc.notes ?? []).map(n => `<p class="rc-note">${e(n)}</p>`).join('')}${sigRow}${notice}` +
    `<div class="rc-fine"><span>${e(ctx.temple.name)} · ${e(ctx.temple.registryCode)}</span><span>${e(doc.footer)}</span></div></div>`;
}
