// The A4 sheet of one transaction (Reports, Every transaction). Two formats, both black and white on A4 (Shashi, 2026-12-21):
//   receipt: what a devotee is given (the temple's receipt: logo and bar code of the number, Karnataka Government header, boxed title, number and date,
//            who paid, amount in figures and words, how it was paid, the attached photo, the Executive Officer's signature);
//   record:  every administrative paper of the temple (the hundi count sheet with its note and coin table, rent, payments): the same header and
//            boxed title, the fields of the entry, the amount in words and the Executive Officer's signature.
// The Kannada words are the department's own wording from its sample papers; nothing else is translated here.
import { escapeHtml as e } from './drawer.ts';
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
const header = (temple: { name: string; registryCode: string; place?: string }, number: string, withBarcode: boolean) =>
  `<div class="rc-head"><div class="rc-left"><img src="/temple/logo" alt="" width="70" height="70">${withBarcode ? barcode(number) + `<p class="rc-no-code">${e(number)}</p>` : ''}</div>` +
  `<div class="rc-mid"><p class="rc-kn rc-state"><b>ಕರ್ನಾಟಕ</b><img src="/staff/art/karnataka-emblem" alt="" width="34" height="34"><b>ಸರ್ಕಾರ</b></p><p class="rc-kn">ಹಿಂದೂ ಧಾರ್ಮಿಕ ಸಂಸ್ಥೆಗಳು ಮತ್ತು ಧರ್ಮಾದಾಯ ದತ್ತಿಗಳ ಇಲಾಖೆ</p>` +
  `<p class="rc-temple">${e(temple.name)}</p>${temple.place ? `<p class="rc-kn rc-place"><b>${e(temple.place)}</b></p>` : ''}<p class="rc-code">Registry code ${e(temple.registryCode)}</p></div></div>`;
const sign = `<div class="rc-eo"><p class="rc-kn"><b>ಕಾರ್ಯ ನಿರ್ವಾಹಕ ಅಧಿಕಾರಿಗಳ ಪರವಾಗಿ</b></p><p>Executive Officer</p></div>`;
// The department's footer: the donor's signature (receipts), the Executive Officer's signature block and the special notice.
const notice = `<p class="rc-special"><b>ವಿಶೇಷ ಸೂಚನೆ</b> ದೇವಸ್ಥಾನಕ್ಕೆ ನೀಡುವಂತಹ ನಗದು, ನಾಣ್ಯ ಹಾಗು ಯಾವುದೇ ಇನ್ನಿತರ ವಸ್ತುಗಳನ್ನು ಆಡಳಿತ ಕಚೇರಿಗೆ ನೀಡಿ ಸೂಕ್ತ ರಸೀದಿ ಪಡೆಯತಕ್ಕದು.</p>`;
const foot = (donor: boolean) => `<div class="rc-bottom">${donor ? '<div class="rc-eo rc-donor"><p class="rc-kn"><b>ದಾನಿಗಳ ಸಹಿ</b></p></div>' : '<span></span>'}${sign}</div>${notice}`;

export function transactionSheet(r: ReportRow, ctx: { temple: { name: string; registryCode: string; place?: string }; printed: string; by: string; out: boolean; statusLabel: string; fields: [string, string][] }) {
  const flag = r.status !== 'completed' ? `<p class="rc-flag">${e(ctx.statusLabel.toUpperCase())}</p>` : '';
  const photo = r.photoHref ? `<figure class="rc-photo"><img src="${e(r.photoHref)}" alt="Photo attached to ${e(r.number)}"></figure>` : '';
  const words = `<p class="rc-words">${e(rupeesInWords(r.netMinor))}</p>`;
  const sheetOpen = (cls: string) => `<div class="txn-sheet rc-sheet ${cls}" data-txn-sheet="${e(r.number)}" data-txn-format="${cls}">`;
  if (isDevoteeReceipt(r)) {
    return sheetOpen('rc-receipt') + header(ctx.temple, r.number, true) + `<h2 class="rc-title">ಕಾಣಿಕೆ ರಸೀದಿ - Receipt</h2>` +
      `<div class="rc-line"><p>ರಸೀದಿ ನಂ: <b class="rc-num">${e(r.number)}</b></p><p>ದಿನಾಂಕ : ${e(dmy(r.day))}</p></div>` +
      `<div class="rc-body"><div class="rc-col"><hr><p>${r.party ? 'ಶ್ರೀಮತಿ/ಶ್ರೀ: ' + e(r.party) : ''}</p><p>${e(r.typeLabel)}: ${e(r.item)}${r.quantity > 1 ? ' × ' + r.quantity : ''}</p>` +
      (r.fund ? `<p>Fund: ${e(r.fund)}</p>` : '') + `<p class="rc-amount">ಮೊತ್ತ: ${e(money(r.netMinor))}</p><hr>` +
      `<p>ಪಾವತಿ ಪ್ರಕಾರ: ${e(r.mode || '—')}</p>${r.reference ? `<p>ಸಂಖ್ಯೆ: ${e(r.reference)}</p>` : ''}${words}</div>${photo}</div>` +
      (r.note ? `<p class="rc-note">${e(r.note)}</p>` : '') + flag + foot(true) + '</div>';
  }
  // Administrative paper: the hundi count sheet has its own table; every other entry lists its fields.
  const hundi = !!r.counted && r.type === 'hundi';
  const title = hundi ? 'ಹುಂಡಿ ಪರ್ಖಾವಣೆ ನಡವಳಿ' : ctx.out ? 'Payment record' : 'Transaction record';
  let body: string;
  if (hundi) {
    const notes = r.counted!.filter(c => /note$/.test(c.label)), coins = r.counted!.filter(c => /coin$/.test(c.label));
    const lines = (list: typeof notes) => list.map(c => `<p>Rs. ${c.paise / 100} x ${c.pieces} = Rs. ${(c.paise * c.pieces) / 100}</p>`).join('');
    const sum = (list: typeof notes) => list.reduce((n, c) => n + c.paise * c.pieces, 0);
    body = `<div class="rc-line"><p>ರಸೀದಿ ನಂ: <b class="rc-num">${e(r.reference ?? r.number)}</b></p><p>ದಿನಾಂಕ : ${e(dmy(r.day))}</p></div>` +
      `<div class="rc-line"><p>ಹುಂಡಿ ಇರಿಸಿದ ಸ್ಥಳ: ${e(ctx.temple.name)}<br>ಹುಂಡಿ ಇರಿಸಿದ ಸಂಖ್ಯೆ: ${e(r.place ?? r.item)}</p><p>ಹುಂಡಿ ತೆರೆದ ದಿನಾಂಕ: ${e(dmy(r.openedDay ?? r.day))}</p></div><hr>` +
      `<p>ಹುಂಡಿಯಲ್ಲಿ ದೊರೆತ ಹಣದ ವಿವರ</p><div class="rc-denoms"><div><h3>ನೋಟುಗಳು</h3>${lines(notes)}</div><div><h3>ನಾಣ್ಯಗಳು</h3>${lines(coins)}</div></div><hr>` +
      `<div class="rc-line"><p>ನೋಟುಗಳ ಒಟ್ಟು ${e(money(sum(notes)))}</p><p>ನಾಣ್ಯಗಳ ಒಟ್ಟು ${e(money(sum(coins)))}</p></div><hr>` +
      `<p class="rc-amount">ಒಟ್ಟು ಮೊತ್ತ ${e(money(r.netMinor))}</p>${r.note ? `<p>${e(r.note)}</p>` : ''}<p>ವಿವರಣೆ: ${e(rupeesInWords(r.netMinor))}</p>${photo}`;
  } else {
    body = `<div class="rc-line"><p>ರಸೀದಿ ನಂ: <b class="rc-num">${e(r.number)}</b></p><p>ದಿನಾಂಕ : ${e(dmy(r.day))}</p></div><hr>` +
      `<dl class="rc-fields">${ctx.fields.filter(([k]) => !['Date', 'Temple'].includes(k)).map(([k, v]) => `<dt>${e(k)}</dt><dd>${e(v)}</dd>`).join('')}</dl><hr>` +
      `<p class="rc-amount">ಮೊತ್ತ: ${e(money(r.netMinor))}</p><p>${e(rupeesInWords(r.netMinor))}</p>${photo}`;
  }
  return sheetOpen('rc-record') + header(ctx.temple, r.number, false) + `<h2 class="rc-title">${e(title)}</h2>` + body + flag + foot(false) + '</div>';
}
