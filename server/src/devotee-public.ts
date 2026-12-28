// Pre-GCP batch 6: public devotee pages (no sign-in). Server-rendered forms whose script (assets/public/devotee.js) posts JSON to the public
// endpoints and shows only what they return. The pages carry no personal data. English wording; a Kannada version awaits departmental
// language review like the complaint page (GR-8).
import { fieldLabels, isActive, mayBeUnknown, sankalpaFields } from './sankalpa.ts';
import type { SankalpaConfig } from './sankalpa.ts';
import { escapeHtml as e } from './drawer.ts';
import { slotTimeLabel } from './slots.ts';
// A real limit is at most 10,000 places; more means the day has no limit (src/slots.ts NO_LIMIT).
import { addDays } from './hospitality-core.ts';
import { entitlementLabels } from './devotee-services-policy.ts';

const money = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' }).format(paise / 100);
const services = [
  ['tickets', 'Tickets', 'ಟಿಕೆಟ್‌ಗಳು'], ['stays', 'Stay and prasada', 'ವಸತಿ ಮತ್ತು ಪ್ರಸಾದ'],
  ['giving', 'Donations', 'ದೇಣಿಗೆ'], ['deity-visits', 'Deity at home', 'ಮನೆಗೆ ದೇವರು'], ['amenity-booking', 'Amenities', 'ಸೌಲಭ್ಯಗಳು'],
  ['grievances', 'Help and complaints', 'ಸಹಾಯ ಮತ್ತು ದೂರುಗಳು'],
] as const;
type Service = typeof services[number][0];
export function serviceNav(code: string, active: Service, language: 'en' | 'kn' = 'en') {
  const base = '/temples/' + encodeURIComponent(code) + '/';
  const kn = language === 'kn';
  return `<nav class="service-nav" aria-label="${kn ? 'ದೇವಾಲಯದ ಸೇವೆಗಳು' : 'Temple services'}">` +
    services.map(([path, en, kannada]) => {
      const label = kn ? kannada : en;
      if (path === active) return `<span aria-current="page">${label}</span>`;
      return `<a href="${e(base + path)}${path === 'grievances' ? (kn ? '?lang=kn' : '?lang=en') : kn ? '?lang=kn' : ''}">${label}</a>`;
    }).join('') + '</nav>';
}
export function publicShell(title: string, templeName: string, body: string, page: number | [string, Service] | [string, Service, 'en' | 'kn']) {
  const refresh = typeof page === 'number' ? page : undefined;
  const nav = typeof page === 'number' ? '' : serviceNav(page[0], page[1], page[2]);
  const kn = typeof page !== 'number' && page[2] === 'kn';
  return `<!doctype html><html lang="${kn ? 'kn' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${e(title)}</title>` +
    `<link rel="stylesheet" href="/public/devotee.css"></head><body${refresh ? ` data-refresh="${refresh}"` : ''}><a class="public-skip" href="#service-content">Skip to content</a><header><p class="temple">${e(templeName)}</p><h1>${e(title)}</h1>${nav}</header>` +
    `<main id="service-content" tabindex="-1">${body}</main>${kn ? '<script src="/public/kn.js"></script>' : ''}<script src="/public/devotee.js"></script></body></html>`;
}
export const publicForm = (name: string, endpoint: string, fields: string, button: string, result = '[data-result]') =>
  `<form data-public data-form="${e(name)}" data-endpoint="${e(endpoint)}" data-result-target="${e(result)}">${fields}<button type="submit">${e(button)}</button><p role="alert" data-form-error></p></form>`;
export const field = (label: string, name: string, attrs = '') => `<label>${e(label)} <input name="${e(name)}" ${attrs}></label>`;
export const hiddenField = (name: string, value = '') => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
const pilot = (source: string) => source === 'approved' ? '' : '<p class="note" data-policy-note>Practice version: payments here are simulated and no money moves.</p>';

type Availability = { scheduled?: string[]; upiPay?: boolean; temple: { registryCode: string; name: string }; date: string; open: boolean; closures?: { cause: string; reason: string; from: string; to: string; offerings?: string }[];
  prices?: { name: string; kind: string; description?: string; durationMinutes?: number; amountMinor: number; effectiveOn: string; upcoming: { effectiveOn: string; amountMinor: number }[] }[];
  rules: { maxPerBooking: number; groupMax: number; freeCategories: string[]; maxFreePerBooking: number; holdMinutes: number; childAgeLimit: number; proofAtGate: boolean; policy: string };
  slots: { slot: string; name: string; kind: string; start: string; end: string; remaining: number; onlineRemaining: number; amountMinor: number; waitlist?: boolean; sankalpa?: SankalpaConfig }[] };

// M03-01 / M03-04: the temple's public ticket page for one day: slots with places left, booking (paid, free entitlement and group places),
// payment through the simulator, status, ticket recovery and (when a slot is full) the waitlist.
export function ticketsPage(a: Availability, dates: string[], simulator: boolean, lang: 'en' | 'kn' = 'en') {
  const lq = lang === 'kn' ? '&lang=kn' : '';
  const code = a.temple.registryCode, base = `/v1/public/temples/${encodeURIComponent(code)}/tickets`;
  const closures = (a.closures ?? []).map(c => `<p class="banner" data-closure="${e(c.from)}:${e(c.to)}">${c.offerings === 'some' ? 'Some offerings are closed' : 'Ticketing is closed'} from ${e(c.from)} to ${e(c.to)} (${e(c.cause)}): ${e(c.reason)}. Paid bookings on closed slots are refunded in full.</p>`).join('');
  const locale = lang === 'kn' ? 'kn-IN' : 'en-IN';
  const format = new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const dateLabel = (day: string) => {
    const stamp = new Date(day + 'T00:00:00+05:30');
    return Number.isNaN(stamp.getTime()) ? e(day) : format.format(stamp);
  };
  const other = a.scheduled?.find(d => d > a.date) ?? a.scheduled?.find(d => d !== a.date);
  const empty = other ? `<p data-no-slots>No slots on this date. <a href="?date=${e(other)}${lq}">View slots on ${dateLabel(other)}</a></p>`
    : '<p data-no-slots>' + (a.scheduled && dates.includes(a.date) ? 'No slots scheduled for the next seven days. Please check again later.' : 'No open slots on this day. Choose another date above.') + '</p>';
  const prices = a.prices?.length ? `<section><h2>Offerings and prices on ${dateLabel(a.date)}</h2><table data-prices><thead><tr><th>Offering</th><th>Per person</th><th>Approved price changes</th></tr></thead><tbody>` +
    a.prices.map(p => `<tr data-price="${e(p.name)}"><td>${e(p.name)}${p.description ? `<br><span class="muted">${e(p.description)}</span>` : ''}${p.durationMinutes ? `<br><span class="muted">About ${p.durationMinutes} minutes</span>` : ''}</td>` +
      `<td class="num" data-amount="${p.amountMinor}">${money(p.amountMinor)}<br><span class="muted">since ${e(p.effectiveOn)}</span></td><td>${p.upcoming.map(u => `<span data-upcoming="${e(u.effectiveOn)}:${u.amountMinor}">${money(u.amountMinor)} from ${e(u.effectiveOn)}</span>`).join('<br>') || '—'}</td></tr>`).join('') +
    '</tbody></table></section>' : '';
  const rows = a.slots.map(s => `<tr data-slot-row="${e(s.slot)}"><td><label><input type="radio" name="slot" value="${e(s.slot)}" form="book" data-price-minor="${s.amountMinor}" ${s.onlineRemaining ? 'required' : 'disabled'}> ${e(s.name)}</label></td>` +
    `<td>${e(slotTimeLabel(s))}</td><td class="num" data-remaining="${s.remaining}">${s.remaining > 10000 ? 'No limit' : s.remaining}</td><td class="num" data-online-remaining="${s.onlineRemaining}">${s.onlineRemaining > 10000 ? 'No limit' : s.onlineRemaining}</td><td class="num">${money(s.amountMinor)}</td>` +
    `<td>${s.onlineRemaining ? '' : `<label><input type="radio" name="slot" value="${e(s.slot)}" form="waitlist" required> Join waitlist</label>`}</td></tr>`).join('');
  const table = a.slots.length ? `<table data-slots><thead><tr><th>Offering</th><th>Time (IST)</th><th>Places left</th><th>Online places left</th><th>Per person</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
    : empty;
  const freeFields = a.rules.freeCategories.length ? `<fieldset class="inline"><legend>Free places (up to ${a.rules.maxFreePerBooking}${a.rules.proofAtGate ? '; proof is checked at the gate' : ''})</legend>` +
    a.rules.freeCategories.map(c => `<label>${e(entitlementLabels.find(([k]) => k === c)?.[1] ?? c)}${c === 'child' ? ` (under ${a.rules.childAgeLimit})` : ''} <input name="free.${e(c)}" type="number" min="0" max="10" value="0" data-number></label>`).join('') + '</fieldset>' : '';
  // Sankalpa details: one block per offering that asks for them; the page shows the block of the chosen slot only.
  const kn = lang === 'kn';
  const skText = { legend: kn ? 'ಸಂಕಲ್ಪ ವಿವರಗಳು' : 'Sankalpa details', optional: kn ? 'ಐಚ್ಛಿಕ' : 'optional', unknown: kn ? 'ನನಗೆ ಗೊತ್ತಿಲ್ಲ' : 'I do not know',
    behalf: kn ? 'ಬೇರೆಯವರ ಪರವಾಗಿ ಬುಕ್ ಮಾಡುತ್ತಿದ್ದೇನೆ' : 'I am booking for another person', family: kn ? 'ಜೊತೆ ಬರುವ ಕುಟುಂಬದವರ ಹೆಸರುಗಳು (ಅಲ್ಪವಿರಾಮದಿಂದ ಬೇರ್ಪಡಿಸಿ)' : 'Family members who join (names separated by commas)',
    hint: kn ? 'ಪೂಜಾರಿಗಳು ಸಂಕಲ್ಪದಲ್ಲಿ ಇವನ್ನು ಹೇಳುತ್ತಾರೆ. ಗೊತ್ತಿಲ್ಲದಿದ್ದರೆ "ನನಗೆ ಗೊತ್ತಿಲ್ಲ" ಆಯ್ಕೆಮಾಡಿ.' : 'The priest says these in the sankalpa. If you do not know one, tick “I do not know”.' };
  const sankalpaBlocks = a.slots.filter(s => isActive(s.sankalpa)).map(s => {
    const c = s.sankalpa!;
    const fields = sankalpaFields.filter(f => c[f] !== 'off').map(f => {
      const label = fieldLabels[f][kn ? 'kn' : 'en'] + (c[f] === 'optional' ? ` (${skText.optional})` : '');
      return `<p data-sankalpa-field="${f}"><label>${e(label)} <input name="sk_${f}" maxlength="80" autocomplete="off" ${c[f] === 'mandatory' ? 'required data-required' : ''}></label>` +
        (mayBeUnknown(f) ? ` <label class="check"><input type="checkbox" name="sk_${f}_unknown" data-unknown-for="sk_${f}"> ${e(skText.unknown)}</label>` : '') + '</p>';
    }).join('');
    return `<fieldset data-sankalpa-for="${e(s.slot)}" hidden disabled><legend>${e(skText.legend)}</legend><p class="hint">${e(skText.hint)}</p>${fields}` +
      (c.onBehalf ? `<p class="check"><label><input type="checkbox" name="sk_behalf"> ${e(skText.behalf)}</label></p>` : '') +
      (c.family ? `<label>${e(skText.family)} <textarea name="sk_family" maxlength="400" rows="2"></textarea></label>` : '') + '</fieldset>';
  }).join('');
  const book = `<form id="book" data-public data-form="book" data-endpoint="${e(base)}/book" data-result-target="[data-result]">${hiddenField('requestKey')}` +
    `<p class="hint">Choose a slot above. Up to ${a.rules.maxPerBooking} places per booking; groups up to ${a.rules.groupMax} with a group leader. Unpaid places return after ${a.rules.holdMinutes} minutes.</p>` +
    `<label>Paid places <input name="paid" type="number" min="0" max="${a.rules.groupMax}" value="1" data-number></label>${freeFields}${sankalpaBlocks}` +
    `<p class="check"><label><input type="checkbox" name="group"> This is a group booking</label></p>${field('Group leader (for group bookings)', 'leader', 'maxlength="80" autocomplete="off"')}` +
    `${field('Mobile number (to find your ticket again)', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required autocomplete="tel"')}` +
    `<p class="check"><label><input type="checkbox" name="consent"> Send me SMS updates about this booking (optional)</label></p>` +
    '<output data-estimate aria-live="polite">Select a slot to see the estimated total.</output>' +
    `<button type="submit">Book</button><p role="alert" data-form-error></p></form>`;
  const pay = simulator ? publicForm('pay', base + '/pay', hiddenField('booking') + '<p class="hint">Local payment simulator (no money moves).</p>', 'Pay (simulated)') +
    publicForm('pay-fails', base + '/pay', hiddenField('booking') + hiddenField('outcome', 'failed'), 'Practice: make the payment fail') : '';
  // UPI: only where the temple has an approved set-up (its own Razorpay account).
  const upiPay = a.upiPay ? publicForm('pay-upi', base + '/upi', hiddenField('booking') + '<p class="hint">Pay with any UPI app. The money goes to the temple\'s own bank account.</p>', 'Pay by UPI') : '';
  const status = publicForm('status', base + '/status', hiddenField('booking'), 'Refresh status');
  const recover = publicForm('recover', base + '/recover', field('Booking number', 'number', 'required autocomplete="off" placeholder="TR-…/WEB/000001"') +
    field('Mobile number used', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required autocomplete="tel"'), 'Find my ticket', '[data-recovered]');
  const waitlist = `<form id="waitlist" data-public data-form="waitlist" data-endpoint="/v1/public/temples/${e(encodeURIComponent(code))}/waitlist/join" data-result-target="[data-waitlisted]">${hiddenField('requestKey')}` +
    `<p class="hint">When a slot is full you may wait for returned places. You will be offered them in order.</p><label>Places <input name="quantity" type="number" min="1" max="${a.rules.maxPerBooking}" value="1" data-number></label>` +
    `${field('Mobile number', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required')}<button type="submit">Join waitlist</button><p role="alert" data-form-error></p></form>`;
  const wl = `/v1/public/temples/${encodeURIComponent(code)}/waitlist`;
  const phoneAgain = field('Mobile number used', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required autocomplete="tel"');
  const waitFollow = '<div data-wait-actions hidden><p class="hint">Check your place with the mobile number you gave. When places are offered to you, take them before the offer ends; they then pass to the next devotee.</p>' +
    publicForm('waitlist-status', wl + '/status', hiddenField('entry') + phoneAgain, 'Check my place', '[data-waitlisted]') +
    publicForm('waitlist-accept', wl + '/accept', hiddenField('entry') + hiddenField('requestKey') + phoneAgain, 'Take the offered places', '[data-result]') +
    publicForm('waitlist-leave', wl + '/leave', hiddenField('entry') + phoneAgain, 'Leave the waitlist', '[data-waitlisted]') + '</div>';
  const dayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'Asia/Kolkata' });
  const dateFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  const days = dates.map(d => {
    const date = new Date(d + 'T00:00:00+05:30');
    const text = `<time datetime="${e(d)}"><span>${dayFormat.format(date)}</span>${dateFormat.format(date)}</time>`;
    const schedule = a.open && a.scheduled ? (a.scheduled.includes(d) ? '<small data-scheduled>Slots</small>' : '<small>No slots</small>') : '';
    return d === a.date ? `<strong aria-current="date">${text}${schedule}</strong>` : `<a href="?date=${e(d)}${lq}">${text}${schedule}</a>`;
  }).join('');
  const canBook = a.open && a.slots.some(slot => slot.onlineRemaining > 0);
  const canWait = a.open && a.slots.some(slot => slot.onlineRemaining === 0);
  const shortcuts = '<nav class="public-jumps" aria-label="Ticket services">' +
    (canBook ? '<a href="#book">Book tickets</a>' : '') +
    (canWait ? '<a href="#waitlist">Join waitlist</a>' : '') +
    '<a href="#recover">Find my ticket</a></nav>';
  return publicShell('Darshan and seva tickets', a.temple.name,
    '<div class="ticket-page">' + pilot(a.rules.policy) + closures +
    `<div class="ticket-tools"><h2>Choose a date (IST)</h2>${shortcuts}</div><nav data-days aria-label="Choose a date (IST)">${days}</nav>` +
    '<div class="ticket-columns"><div class="ticket-primary">' +
    `<section id="slots"><h2>Slots on ${dateLabel(a.date)}</h2>${a.open ? table : '<p class="banner" data-closed>Online booking is not open at this temple right now. Please book at the counter.</p>'}</section>` +
    (canBook ? `<section><h2>Book</h2>${book}</section>` : '') +
    (canWait ? `<section><h2>Waitlist for a full slot</h2>${waitlist}<div data-waitlisted hidden></div>${waitFollow}</section>` : '') +
    (canBook || canWait ? `<section class="ticket-result"><h2>Booking and payment</h2><div data-result hidden></div>${upiPay}${pay}${status}</section>` : '') +
    prices + `<p class="queue-link"><a href="/temples/${e(encodeURIComponent(code))}/queue?area=tickets">Ticket counter queue</a></p></div><section id="recover"><h2>Find my ticket</h2>${recover}<div data-recovered hidden></div></section></div>` +
    `<p class="lang-switch">${lang === 'kn' ? `<a href="?date=${e(a.date)}">English</a> · <strong>ಕನ್ನಡ</strong> <span class="muted">(ಕರಡು ಅನುವಾದ)</span>` : `<strong>English</strong> · <a href="?date=${e(a.date)}&lang=kn" lang="kn">ಕನ್ನಡ</a>`}</p></div>`, [code, 'tickets', lang]);

}

// M03-04 / M14-01: public call-out display (token numbers and desks only), refreshed every 5 seconds.
type Display = { temple: { registryCode: string; name: string }; area: string; day: string; priority: boolean; called: { number: string; desk: string; status: string }[]; serving?: { number: string; start: string }[];
  waiting: { general: number; assisted: number; nextGeneral: string | null; nextAssisted: string | null } };
export function queueDisplayPage(d: Display) {
  const now = d.called[0];
  const rows = d.called.slice(1).map(c => `<tr data-called="${e(c.number)}"><td class="token">${e(c.number)}</td><td>${e(c.desk)}</td></tr>`).join('');
  const lane = (name: string, count: number, next: string | null) =>
    `<div><h2>${name}</h2><strong>${count} waiting</strong>${next ? `<p>Next token <b>${e(next)}</b></p>` : ''}</div>`;
  return publicShell(d.area === 'tickets' ? 'Ticket counter queue' : 'Amenity desk queue', d.temple.name,
    `<div class="queue-board"><p class="queue-date">${e(d.day)} · Updates every 5 seconds</p>` +
    (now ? `<div class="callout" data-now="${e(now.number)}"><div>Now calling<strong>${e(now.number)}</strong></div><div>Desk<strong>${e(now.desk)}</strong></div></div>`
      : '<p class="callout" data-now="">No token has been called today.</p>') +
    (rows ? `<section><h2>Also called</h2><table data-callouts><thead><tr><th>Token</th><th>Desk</th></tr></thead><tbody>${rows}</tbody></table></section>` : '') +
    `<section data-waiting="${d.waiting.general}:${d.waiting.assisted}">${lane('General', d.waiting.general, d.waiting.nextGeneral)}${lane('Assisted', d.waiting.assisted, d.waiting.nextAssisted)}</section>` +
    (d.priority ? '<p>Assisted tokens (A-) are called first.</p>' : '') +
    (d.serving ? (d.serving.length ? `<h2>Tonsure appointments being served</h2><p data-serving="${e(d.serving.map(x => x.number).join(','))}">${d.serving.map(x => `<span class="token">${e(x.number)}</span> (${e(x.start)})`).join(', ')}</p>` : '<p>No tonsure appointment is being served now.</p>') : '') +
    '<p class="note">The display shows token and appointment numbers only.</p></div>', 5);
}

// M05-01: the temple's public giving page: e-hundi and designated funds, pledges and sponsorships, paid through the local simulator.
type GivingInfo = { temple: { registryCode: string; name: string }; open: boolean; funds: { id: string; name: string; kind: string }[];
  rules: { minRupees: number; maxRupees: number; pledgeMaxInstalments: number; policy: string }; sponsorshipKinds: { kind: string; label: string }[]; taken: { kind: string; on: string }[]; simulator: boolean; upiPay?: boolean };
function serviceDate(name: 'day' | 'from', day: string, today: string, lastDay?: string) {
  return `<div class="service-date"><label>Visit date (IST) <input type="date" data-service-date="${name}" required value="${e(day)}" min="${e(today)}"${lastDay ? ' max="' + e(lastDay) + '"' : ''}></label><button type="button" data-show-day>Check availability</button><p role="status" data-date-note hidden>Check availability to load the selected date, or restore the previous date to keep these options.</p></div>`;
}
export function givingPage(g: GivingInfo, today = '', lang: 'en' | 'kn' = 'en') {
  const base = `/v1/public/temples/${encodeURIComponent(g.temple.registryCode)}/giving`;
  const fundSelect = `<label>Fund <select name="fund">${g.funds.map(f => `<option value="${e(f.id)}">${e(f.name)}</option>`).join('')}</select></label>`;
  const donor = field('Your name (printed masked on lists)', 'name', 'maxlength="80" autocomplete="name"') + '<p class="check"><label><input type="checkbox" name="anonymous"> Give anonymously</label></p>';
  const amount = (label: string, name = 'amount') => field(`${label} (₹${g.rules.minRupees} to ₹${g.rules.maxRupees})`, name, `type="number" min="${g.rules.minRupees}" max="${g.rules.maxRupees}" required data-number`);
  const phone = field('Mobile number', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required autocomplete="tel"');
  const give = publicForm('give', base + '/give', hiddenField('requestKey') + fundSelect + amount('Amount in rupees') + donor, 'Give');
  const pledge = publicForm('pledge', base + '/pledge', hiddenField('requestKey') + fundSelect + amount('Total promised', 'total') +
    field(`Monthly parts (2 to ${g.rules.pledgeMaxInstalments})`, 'instalments', `type="number" min="2" max="${g.rules.pledgeMaxInstalments}" value="${Math.min(3,g.rules.pledgeMaxInstalments)}" required data-number`) + phone + donor, 'Make a pledge', '[data-pledged]');
  const pledgePay = publicForm('pledge-pay', base + '/pledge-pay', field('Pledge number', 'number', 'required autocomplete="off"') + phone + donor, 'Pay the next part');
  const sponsor = g.sponsorshipKinds.length ? publicForm('sponsor', base + '/sponsor', hiddenField('requestKey') +
    `<label>Sponsorship <select name="kind">${g.sponsorshipKinds.map(k => `<option value="${e(k.kind)}">${e(k.label)}</option>`).join('')}</select></label>` +
    field('Date', 'on', `type="date" ${today ? `min="${addDays(today, 1)}" max="${addDays(today, 366)}"` : ''} required`) + amount('Amount in rupees') + phone + donor, 'Book the sponsorship') +
    (g.taken.length ? `<p class="hint" data-taken>Dates already taken: ${g.taken.map(t => e(t.kind + ' ' + t.on)).join(', ')}</p>` : '') : '';
  const pay = (g.upiPay ? publicForm('giving-upi', base + '/upi', hiddenField('intent') + '<p class="hint">Pay with any UPI app. The money goes to the temple\'s own bank account.</p>', 'Pay by UPI') : '') +
    (g.simulator ? publicForm('giving-pay', base + '/pay', hiddenField('intent') + '<p class="hint">Local payment simulator (no money moves).</p>', 'Pay (simulated)') : '');
  const status = publicForm('giving-status', base + '/status', hiddenField('intent'), 'Refresh status');
  const pilotNote = g.rules.policy === 'approved' ? '' : '<p class="note" data-policy-note>Pilot version: the amounts and kinds shown are proposals awaiting departmental approval (rule DS-7). Payments are simulated; no money moves.</p>';
  const donation = g.funds.length ? `<section id="fund"><h2>Give to a fund</h2>${give}</section>` : '';
  const plan = g.funds.length ? `<section id="pledge"><h2>Make a monthly pledge</h2>${pledge}<div data-pledged hidden></div></section>` : '';
  const payment = `<section class="service-result" hidden><h2>Payment and receipt</h2><div data-result hidden></div>${pay}${status}</section>`;
  const noFund = g.open && !g.funds.length ? '<p class="banner" data-no-online-fund>No fund of this temple is open for online giving right now. Please give at the temple counter.</p>' : '';
  return publicShell('Give online', g.temple.name, pilotNote + noFund + (g.open ?
    `<div class="service-page"><nav class="public-jumps" aria-label="Giving options">${donation ? '<a href="#fund">Give to a fund</a><a href="#pledge">New pledge</a>' : ''}<a href="#instalment">Pay a pledge</a>${sponsor ? '<a href="#sponsor">Sponsor</a>' : ''}</nav>` +
    `<div class="service-grid">${donation}${plan}<section id="instalment"><h2>Pay an existing pledge</h2>${pledgePay}</section>` +
    (sponsor ? `<section id="sponsor"><h2>Sponsor</h2>${sponsor}</section>` : '') + `</div>${payment}</div>`
    : '<p class="banner" data-closed>Online giving is not open at this temple right now. Please give at the counter.</p>') +
    `<p class="lang-switch">${lang === 'kn' ? `<a href="?lang=en">English</a> · <strong>ಕನ್ನಡ</strong> <span class="muted">(ಕರಡು ಅನುವಾದ)</span>` : `<strong>English</strong> · <a href="?lang=kn">ಕನ್ನಡ</a>`}</p>`, [g.temple.registryCode, 'giving', lang]);
}

type StaysInfo = { temple: { registryCode: string; name: string };
  rooms: { from: string; roomTypes: { id: string; name: string; facility: string; maxGuests: number; charge: string; climate?: string | null; sold?: string; accessible?: boolean; amenities?: string | null; rateMinor: number | null; nights: { date: string; available: number }[] }[] } | null;
  meals: { date: string; slots: { slot: string; offering: string; offeringKn?: string; packageSize?: string; unit: string; charge: string; priceMinor: number | null; window: string; remaining: number; perCouponLimit: number }[] } | null;
  rules: { maxNights: number; maxRooms: number; maxCoupons: number; notices: boolean; policy: string }; simulator: boolean; upiPay?: boolean };

// M06-01: the temple's public stay and prasada page: room availability for seven nights, room booking, prasada coupons for a day, simulated
// payment and status (booking id kept in the page; status needs the same mobile number).
export function staysPage(s: StaysInfo, today = '', lang: 'en' | 'kn' = 'en') {
  const base = `/v1/public/temples/${encodeURIComponent(s.temple.registryCode)}/stays`;
  const phone = field('Mobile number', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required autocomplete="tel"');
  const consent = s.rules.notices ? '<p class="check"><label><input type="checkbox" name="consent"> Send me an SMS when it is confirmed (you can unsubscribe any time)</label></p>' : '';
  const pay = (kind: 'booking' | 'coupon', result: string) => (s.upiPay ? publicForm('stays-upi-' + kind, base + '/upi', hiddenField(kind) + phone + '<p class="hint">Pay with any UPI app. The money goes to the temple\'s own bank account.</p>', 'Pay by UPI', result) : '') + (s.simulator ? publicForm('stays-pay-' + kind, base + '/pay', hiddenField(kind) + phone + '<p class="hint">Local payment simulator (no money moves).</p>', 'Pay (simulated)', result) : '') +
    publicForm('stays-status-' + kind, base + '/status', hiddenField(kind) + phone, 'Refresh status', result) +
    (kind === 'booking' ? publicForm('stays-late', base + '/late', hiddenField(kind) + phone + field('Arriving late today, by (HH:MM)', 'arrivalBy', 'type="time" required'), 'Tell the temple', result) : '');
  let rooms = '<p class="banner" data-rooms-closed>Online room booking is not open at this temple. Please book at the front desk.</p>';
  if (s.rooms && !s.rooms.roomTypes.length) rooms = '<p class="hint">No room types are listed for online booking.</p>';
  if (s.rooms?.roomTypes.length) {
    const days = s.rooms.roomTypes[0]?.nights.map(n => n.date) ?? [];
    const grid = `<table data-rooms><thead><tr><th>Room type</th><th>Per night</th>${days.map(d => `<th>${e(d.slice(5))}</th>`).join('')}</tr></thead><tbody>` +
      s.rooms.roomTypes.map(t => `<tr data-room-type="${e(t.name)}"><td>${e(t.name)}<br><span class="muted">${e(t.facility)}, ${t.sold === 'bed' ? 'sold by the bed' : 'up to ' + t.maxGuests + ' guests'}${t.climate ? ' · ' + (t.climate === 'ac' ? 'AC' : 'Non-AC') : ''}${t.accessible ? ' · easy access' : ''}${t.amenities ? ' · ' + e(t.amenities) : ''}</span></td><td>${t.charge === 'free' ? 'Free' : t.rateMinor === null ? 'Not available' : money(t.rateMinor)}</td>` +
        t.nights.map(n => `<td>${n.available}</td>`).join('') + '</tr>').join('') + '</tbody></table>';
    const form = publicForm('stays-room', base + '/book-room', hiddenField('requestKey') +
      `<label>Room type <select name="roomType">${s.rooms.roomTypes.map(t => `<option value="${e(t.id)}">${e(t.name)}</option>`).join('')}</select></label>` +
      field('Check-in', 'checkIn', `type="date" required value="${e(s.rooms.from)}" min="${e(today || s.rooms.from)}" data-max-nights="${s.rules.maxNights}"`) + field('Check-out', 'checkOut', 'type="date" required') +
      field(`Rooms (up to ${s.rules.maxRooms})`, 'rooms', `type="number" min="1" max="${s.rules.maxRooms}" value="1" data-number`) + field('Guests', 'guests', 'type="number" min="1" value="1" data-number') +
      field('Guest name', 'name', 'required maxlength="80" autocomplete="name"') + phone + consent, 'Book the room', '[data-room-result]');
    rooms = '<div class="table-wrap" tabindex="0" role="region" aria-label="Room availability by night">' + grid + '</div>' + `<p class="hint">Up to ${s.rules.maxNights} nights. Please bring a photo identity at check-in.</p>` + form + '<div class="service-result" hidden><h3>Your stay</h3><div data-room-result hidden></div>' + pay('booking', '[data-room-result]') + '</div>';
  }
  let meals = '<p class="banner" data-meals-closed>Online prasada coupons are not available at this temple today.</p>';
  const availableMeals = s.meals?.slots.filter(m => m.remaining > 0 && m.perCouponLimit > 0 && (m.charge === 'free' || m.priceMinor !== null)) ?? [];
  if (s.meals && !availableMeals.length) meals = `<p class="hint">No prasada coupons available on ${e(s.meals.date)}.</p>`;
  if (s.meals && availableMeals.length) {
    const form = publicForm('stays-meal', base + '/book-meal', hiddenField('requestKey') +
      `<label>Prasada <select name="slot">${availableMeals.map(m => `<option value="${e(m.slot)}" data-meal="${e(m.offering)}" data-limit="${Math.min(m.remaining, m.perCouponLimit, s.rules.maxCoupons)}">${e(m.offering + ' ' + m.window + ' (' + m.remaining + ' left, ' + (m.charge === 'free' ? 'free' : m.priceMinor === null ? 'not available' : money(m.priceMinor) + ' each') + ')')}</option>`).join('')}</select></label>` +
      field(`Quantity (up to ${s.rules.maxCoupons})`, 'quantity', `type="number" min="1" max="${s.rules.maxCoupons}" value="1" required data-number`) + phone + consent, 'Get the coupon', '[data-meal-result]');
    // Several items in one order: one number against each item wanted, one payment for the whole order, a coupon for each item.
    const nameOf = (m: typeof availableMeals[number]) => lang === 'kn' && m.offeringKn ? m.offeringKn : m.offering;
    const basket = availableMeals.length > 1 ? publicForm('stays-basket', base + '/book-meal', hiddenField('requestKey') + '<p class="hint">Want more than one item? Put a number against each one (up to 8 different items in one order). You pay once for the whole order.</p>' +
      availableMeals.map((m, i) => `<div class="basket-row" data-basket-row="${e(m.offering)}">` + hiddenField(`lines.${i}.slot`, m.slot) + `<label><span lang="${lang === 'kn' && m.offeringKn ? 'kn' : 'en'}">${e(nameOf(m))}</span> <small>${e(m.window)} · ${m.charge === 'free' ? 'free' : m.priceMinor === null ? '' : money(m.priceMinor)}${m.packageSize ? ' · ' + e(m.packageSize) : ''}</small>` +
        `<input name="lines.${i}.quantity" type="number" min="0" max="${Math.min(m.remaining, m.perCouponLimit, s.rules.maxCoupons)}" value="0" data-number aria-label="${e(nameOf(m))}"></label></div>`).join('') + phone + consent, 'Get the order', '[data-meal-result]') : '';
    meals = `<p class="hint">For ${e(s.meals.date)}.</p>` + form + basket + '<div class="service-result" hidden><h3>Your coupon</h3><div data-meal-result hidden></div>' + pay('coupon', '[data-meal-result]') + '</div>';
  }
  return publicShell('Stay and prasada', s.temple.name, pilot(s.rules.policy) +
    `<div class="service-page" data-today="${e(today)}">` + (s.rooms || s.meals ? serviceDate('from', s.rooms?.from ?? s.meals!.date, today) : '') +
    `<nav class="public-jumps" aria-label="Stay and prasada"><a href="#rooms">Rooms</a><a href="#meals">Prasada coupons</a></nav><section id="rooms"><h2>Rooms</h2>${rooms}</section><section id="meals"><h2>Prasada coupons</h2>${meals}</section></div>` +
    `<p class="lang-switch">${lang === 'kn' ? `<a href="?lang=en">English</a> · <strong>ಕನ್ನಡ</strong> <span class="muted">(ಕರಡು ಅನುವಾದ)</span>` : `<strong>English</strong> · <a href="?lang=kn">ಕನ್ನಡ</a>`}</p>`, [s.temple.registryCode, 'stays', lang]);
}

// Phase 8: the deity home booking page. Only deities approved for online booking appear; the days already taken are listed; the devotee gives a name,
// a mobile number and the house address (where the deity goes) and nothing else. Payment is at the temple within the hold.
type DeityInfo = { temple: { registryCode: string; name: string }; today: string; lastDay: string; holdHours: number;
  deities: { id: string; name: string; note?: string; rateMinor: number; maxDays: number; takenDays: string[] }[] };
export function deityVisitsPage(d: DeityInfo, today = '', lang: 'en' | 'kn' = 'en') {
  const base = `/v1/public/temples/${encodeURIComponent(d.temple.registryCode)}/deity-visits`;
  const list = d.deities.length ? '<ul class="link-list" data-deities>' + d.deities.map(x => `<li data-deity="${e(x.name)}"><strong>${e(x.name)}</strong> · ${money(x.rateMinor)} per day · up to ${x.maxDays} days${x.note ? ' · ' + e(x.note) : ''}` +
    (x.takenDays.length ? `<br><span class="muted">Not available on: ${x.takenDays.slice(0, 20).map(e).join(', ')}${x.takenDays.length > 20 ? ' and more' : ''}</span>` : '') + '</li>').join('') + '</ul>'
    : '<p class="banner" data-deity-closed>No deity is offered for home visits online at this temple today. Please ask at the temple counter.</p>';
  const phone = field('Mobile number', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required autocomplete="tel"');
  const form = d.deities.length ? publicForm('deity-book', base + '/book', hiddenField('requestKey') +
    `<label>Deity <select name="deity">${d.deities.map(x => `<option value="${e(x.id)}">${e(x.name)}</option>`).join('')}</select></label>` +
    field('First day', 'from', `type="date" required min="${e(today || d.today)}" max="${e(d.lastDay)}"`) + field('Last day (counts as a day)', 'to', `type="date" required min="${e(today || d.today)}" max="${e(d.lastDay)}"`) +
    field('Your name', 'name', 'required maxlength="80" autocomplete="name"') + phone + field('House address where the deity will be taken', 'address', 'required maxlength="300" autocomplete="street-address"') +
    field('Occasion (optional)', 'occasion', 'maxlength="80"') +
    `<p class="hint">You pay at the temple. The days are held for you for ${d.holdHours} hours; if nothing is paid by then they are released. We ask only for what the visit needs.</p>`, 'Book the deity', '[data-deity-result]') : '';
  const status = publicForm('deity-status', base + '/status', field('Booking number', 'number', 'required maxlength="60"') + phone, 'Check my booking', '[data-deity-result]');
  return publicShell('Deity at home', d.temple.name, `<div class="service-page" data-today="${e(today)}"><section id="deities"><h2>Deities that can visit your home</h2>${list}${form}</section>` +
    `<section id="result" class="service-result"><h2>Your booking</h2><div data-deity-result hidden></div>${status}</section></div>` +
    `<p class="lang-switch">${lang === 'kn' ? `<a href="?lang=en">English</a> · <strong>ಕನ್ನಡ</strong> <span class="muted">(ಕರಡು ಅನುವಾದ)</span>` : `<strong>English</strong> · <a href="?lang=kn">ಕನ್ನಡ</a>`}</p>`, [d.temple.registryCode, 'deity-visits', lang]);
}

// M14-01: public pre-booking of tonsure appointments and vehicle services.
type AmenityInfo = { temple: { registryCode: string; name: string }; day: string; open: boolean; halls: { id: string; name: string; location: string; slots: { start: string; free: number }[] }[];
  services: { id: string; name: string; vehicleClasses: string[]; amountMinor: number; left: number }[]; rules: { maxPersons: number; lastDay: string; notices: boolean; policy: string } };
export function amenityBookingPage(a: AmenityInfo, today = '') {
  const base = `/v1/public/temples/${encodeURIComponent(a.temple.registryCode)}/amenity-booking`;
  const phone = field('Mobile number', 'phone', 'inputmode="numeric" pattern="[6-9][0-9]{9}" required autocomplete="tel"');
  const consent = a.rules.notices ? '<p class="check"><label><input type="checkbox" name="consent"> Send me an SMS confirmation (you can unsubscribe any time)</label></p>' : '';
  const name = field('Name', 'devoteeName', 'required maxlength="80" autocomplete="name"');
  const tonsure = a.halls.map(h => {
    const available = h.slots.filter(s => s.free > 0);
    const book = available.length ? publicForm('amenity-tonsure', base + '/tonsure', hiddenField('requestKey') + hiddenField('point', h.id) + hiddenField('day', a.day) +
      `<label>Time (IST) <select name="start" required>${available.map(s => `<option value="${e(s.start)}" data-slot-free="${e(s.start)}:${s.free}" data-limit="${Math.min(a.rules.maxPersons,s.free)}">${e(s.start)} · ${s.free} left</option>`).join('')}</select></label>` +
      field('Persons', 'persons', `type="number" min="1" max="${a.rules.maxPersons}" value="1" required data-number`) + name + phone + consent, 'Book the appointment')
      : '<p class="hint">No appointments left for this day. Choose another date.</p>';
    return `<section data-hall="${e(h.name)}"><h2>Tonsure · ${e(h.name)}</h2><p class="hint">${e(h.location)} · ${e(a.day)}</p>${book}</section>`;
  }).join('');
  const vehicle = a.services.map(v => {
    const book = v.left > 0 && v.vehicleClasses.length ? publicForm('amenity-vehicle', base + '/vehicle', hiddenField('requestKey') + hiddenField('service', v.id) + hiddenField('day', a.day) +
      `<label>Vehicle <select name="vehicleClass" required>${v.vehicleClasses.map(c => `<option value="${e(c)}">${e(c)}</option>`).join('')}</select></label>` +
      field('Registration number', 'plate', 'required maxlength="12" autocomplete="off"') + name + phone + consent, 'Book the service')
      : '<p class="hint">No online bookings available for this day.</p>';
    return `<section data-service="${e(v.name)}"><h2>${e(v.name)}</h2><p class="hint">${e(a.day)} · ${v.left} left · ${v.amountMinor ? money(v.amountMinor) + ' at the counter' : 'Free'}</p>${book}</section>`;
  }).join('');
  const status = '<section class="service-result" hidden><h2>Your booking</h2><div data-result hidden></div>' + publicForm('amenity-status', base + '/status', hiddenField('booking') + phone, 'Refresh status') + '</section>';
  const days = `<p><a href="/temples/${encodeURIComponent(a.temple.registryCode)}/queue?area=amenities">Amenity desk queue</a></p>`;
  const availability = a.day > a.rules.lastDay ? '<p class="hint">Choose a date within the booking window.</p>' :
    `<div class="service-grid">${tonsure}${vehicle}</div>${status}`;
  return publicShell('Tonsure and vehicle services', a.temple.name, pilot(a.rules.policy) + (a.open && (tonsure || vehicle)
    ? '<div class="service-page">' + serviceDate('day', a.day, today, a.rules.lastDay) + availability + '</div>'
    : '<p class="banner" data-closed>Online pre-booking is not open at this temple right now. Please book at the counter.</p>') + days, [a.temple.registryCode, 'amenity-booking']);
}
