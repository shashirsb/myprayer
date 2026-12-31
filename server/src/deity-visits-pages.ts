// Deity Home Booking pages (Calendar & Rituals; Shashi 2026-12-18, from the approved mockups): the desk with "which deity is free" for the
// next 14 days, Book a deity visit, one page per visit (pay, send out, bring back, cancel, refund), and Deities and day rates. Classic layout
// in the accommodation page style (.acc-page). Presentation only: every button posts a server-checked endpoint (src/deity-visits.ts); a
// refusal is shown beside the button.
import { DEITY_PAYMENT_WORDS, deityPaymentState } from './deity-visits.ts';
import type { DeityVisit, DeityVisits, HomeDeity } from './deity-visits.ts';
import { drawer, escapeHtml as e } from './drawer.ts';
import { rupees } from './fund-policy.ts';
import { addDays } from './hospitality-core.ts';
import { key } from './hospitality-view.ts';
import type { People } from './eticket-path.ts';
import { qrSvg } from './qr-image.ts';
import { nameOf, plural } from './work-board.ts';

type Overview = Awaited<ReturnType<DeityVisits['overview']>>;
type VisitRead = Awaited<ReturnType<DeityVisits['visit']>>;

export const deityDeskUrl = '/temple/deity-visits';
export const deitiesUrl = '/temple/deity-visits/deities';
export const bookDeityUrl = (deity?: string) => '/temple/deity-visits/book' + (deity ? '?deity=' + encodeURIComponent(deity) : '');
export const deityVisitUrl = (id: string) => '/temple/deity-visits/visits/' + encodeURIComponent(id);
export const deityReceiptUrl = (id: string) => deityVisitUrl(id) + '/receipt';
// The roles whose holders' names show on these pages (who booked, who carried the deity, who approves).
export const deityRoles = ['rituals-administrator', 'ritual-lead', 'ritual-worker', 'executive-officer', 'cashier', 'module-supervisor', 'appointed-administrator', 'access-administrator'];

const page = (o: { title: string; subtitle: string; body: string; back?: string; backLabel?: string; status?: string }) =>
  drawer({ id: 'page-title', close: deityDeskUrl, ...o, body: `<div class="acc-page dhb-page">${o.body}</div>` });
const hidden = (name: string, value: string) => `<input type="hidden" name="${e(name)}" value="${e(value)}">`;
const post = (action: string, name: string, fields: string, label: string, o: { secondary?: boolean; leave?: boolean; confirm?: string } = {}) =>
  `<form class="acc-form" data-drawer-form${o.leave ? '' : ' data-stay-here'} data-form="${e(name)}" action="${e(action)}" method="post"${o.confirm ? ` data-confirm="${e(o.confirm)}"` : ''}>${fields}` +
  `<div class="acc-form-actions"><button type="submit"${o.secondary ? ' class="btn-secondary"' : ''}>${e(label)}</button></div><p role="alert" data-form-error></p></form>`;
const field = (name: string, label: string, attrs = '', hint = '') => `<label class="acc-field"><span>${e(label)}</span><input name="${e(name)}" ${attrs} autocomplete="off">${hint ? `<small>${e(hint)}</small>` : ''}</label>`;
const area = (name: string, label: string, attrs = '') => `<label class="acc-field"><span>${e(label)}</span><textarea name="${e(name)}" rows="3" ${attrs}></textarea></label>`;
const choose = (name: string, label: string, options: [string, string][], chosen?: string, attrs = 'required') =>
  `<label class="acc-field"><span>${e(label)}</span><select name="${e(name)}" ${attrs}>${options.map(([v, l]) => `<option value="${e(v)}"${v === chosen ? ' selected' : ''}>${e(l)}</option>`).join('')}</select></label>`;
const tag = (label: string, tone: 'ok' | 'warn' | 'info' | 'wait' | 'danger' | 'neutral') => `<span class="acc-tag" data-tone="${tone}">${e(label)}</span>`;
const card = (title: string, body: string, attr = '', lead = '') => `<section class="acc-card"${attr ? ' ' + attr : ''}>${title ? `<h2>${e(title)}</h2>` : ''}${lead ? `<p class="acc-lead">${e(lead)}</p>` : ''}${body}</section>`;
const button = (label: string, href: string, kind: 'primary' | 'secondary' = 'primary') => `<a class="acc-btn acc-btn-${kind}" href="${e(href)}">${e(label)}</a>`;
const day = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
const shortDay = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const weekday = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short' });
const when = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const span = (v: Pick<DeityVisit, 'from' | 'to' | 'days'>) => `${v.from === v.to ? day(v.from) : shortDay(v.from) + ' to ' + day(v.to)} (${plural(v.days.length, 'day')})`;
const who = (people: People, id: string | undefined, me: string) => id ? nameOf(people, id, me) : '';
const priestsOf = (people: People) => [...new Map(['ritual-worker', 'ritual-lead', 'rituals-administrator'].flatMap(r => people[r] ?? []).filter(p => p.login).map(p => [p.login!, p.name])).entries()];

export function visitWord(v: DeityVisit, today: string): { label: string; tone: 'ok' | 'warn' | 'info' | 'wait' | 'danger' | 'neutral' } {
  if (v.status === 'booked') return { label: `Held, payment of ${rupees(v.amountMinor)} due at the temple`, tone: 'wait' };
  if (v.status === 'paid') return v.to < today ? { label: 'Paid, never sent out', tone: 'danger' } : { label: 'Paid, ready to send', tone: 'ok' };
  if (v.status === 'out') return v.to < today ? { label: 'Late: should be back', tone: 'danger' } : v.to === today ? { label: 'Comes back today', tone: 'warn' } : { label: "At the devotee's house", tone: 'warn' };
  if (v.status === 'returned') return v.returned?.issue && !v.returned.settled ? { label: 'Back, with a problem', tone: 'danger' } : { label: 'Back at the temple', tone: 'neutral' };
  const r = v.cancel?.refund;
  return { label: r ? (r.status === 'pending' ? 'Cancelled, refund waiting for EO' : r.status === 'approved' ? 'Cancelled, refund approved' : 'Cancelled, refund refused') : 'Cancelled', tone: r?.status === 'pending' ? 'wait' : 'neutral' };
}
const deityOptions = (deities: HomeDeity[]) => deities.filter(d => d.status === 'active' && d.rateMinor !== undefined)
  .map(d => [d.id, `${d.name}, ${rupees(d.rateMinor!)} a day (up to ${plural(d.maxDays!, 'day')})`] as [string, string]);

// ---------------- The desk ----------------
export function deskPage(v: Overview, people: People) {
  const t = v.today, live = v.visits.filter(x => x.status !== 'cancelled');
  const out = live.filter(x => x.status === 'out'), goToday = live.filter(x => x.status === 'paid' && x.from <= addDays(t, 1) && x.to >= t);
  const back = out.filter(x => x.to <= t), unpaid = live.filter(x => x.status === 'booked' && x.to >= t);
  const stat = (label: string, n: number, line: string) => `<div class="acc-card dhb-stat"><small>${e(label)}</small><b>${n}</b><span>${e(line)}</span></div>`;
  const names = (xs: DeityVisit[], none: string) => xs.length ? xs.map(x => x.deityName).join(', ') : none;
  const stats = `<div class="dhb-stats">${stat('Out at homes now', out.length, names(out, 'All deities are at the temple'))}${stat('Go out today or tomorrow', goToday.length, names(goToday, 'Nothing to send'))}` +
    `${stat('Due back', back.length, names(back, 'Nothing due back today'))}${stat('Waiting for payment', unpaid.length, names(unpaid, 'Every booking is paid'))}</div>`;
  // EO decisions: rate changes, refunds, problems on return.
  const rates = v.can.approveRates ? v.deities.filter(d => d.pending && d.pending.by !== v.me) : [];
  const refunds = v.can.approveRefunds ? v.visits.filter(x => x.cancel?.refund?.status === 'pending' && x.cancel.by !== v.me) : [];
  const issues = v.can.approveRefunds ? v.visits.filter(x => x.returned?.issue && !x.returned.settled) : [];
  const decisions = rates.length + refunds.length + issues.length ? card('Waiting for you', '<ul class="acc-list">' +
    rates.map(d => `<li><a href="${deitiesUrl}">${e(d.name)}: new rate ${e(rupees(d.pending!.rateMinor))} a day</a> asked by ${e(who(people, d.pending!.by, v.me))}</li>`).join('') +
    refunds.map(x => `<li><a href="${e(deityVisitUrl(x.id))}">${e(x.number)}: refund ${e(rupees(x.amountMinor))} to ${e(x.devotee.name)}</a></li>`).join('') +
    issues.map(x => `<li><a href="${e(deityVisitUrl(x.id))}">${e(x.number)}: ${e(x.deityName)} came back with a problem</a></li>`).join('') + '</ul>', 'data-dhb-decisions') : '';
  const bookable = v.deities.filter(d => d.status === 'active' && d.rateMinor !== undefined);
  const days = Array.from({ length: 14 }, (_, i) => addDays(t, i));
  const cell = (d: HomeDeity, dd: string) => {
    const x = live.find(y => y.deityId === d.id && y.days.includes(dd));
    if (!x) return v.can.book ? `<a href="${e(bookDeityUrl(d.id))}&amp;from=${dd}" class="dhb-free" aria-label="Book ${e(d.name)} on ${e(day(dd))}">Free</a>` : '<span class="dhb-free">Free</span>';
    return `<a href="${e(deityVisitUrl(x.id))}" class="dhb-held" data-state="${x.status}" title="${e(x.devotee.name + ', ' + x.number)}">${x.status === 'out' ? 'Out' : x.status === 'returned' ? 'Back' : 'Booked'}</a>`;
  };
  const grid = bookable.length ? `<div class="acc-scroll"><table class="acc-table dhb-grid"><thead><tr><th scope="col">Deity</th>${days.map(dd => `<th scope="col">${e(weekday(dd))}<br>${e(shortDay(dd))}</th>`).join('')}</tr></thead><tbody>` +
    bookable.map(d => `<tr><th scope="row">${e(d.name)}<small>${e(rupees(d.rateMinor!))} a day</small></th>${days.map(dd => `<td>${cell(d, dd)}</td>`).join('')}</tr>`).join('') + '</tbody></table></div>'
    : `<p class="acc-empty">No deity can be booked yet. ${v.can.configure ? `Add one on <a href="${deitiesUrl}">Deities and day rates</a>.` : 'The rituals administrator adds the deities and their day rates, and the EO approves the rates.'}</p>`;
  const shown = v.visits.filter(x => x.to >= addDays(t, -30) || (x.status === 'out') || (x.returned?.issue && !x.returned.settled)).sort((a, b) => b.from.localeCompare(a.from));
  const list = shown.length ? `<div class="acc-scroll"><table class="acc-table" data-dhb-visits><thead><tr><th>Booking</th><th>Deity</th><th>Devotee</th><th>Days</th><th>Amount</th><th>Status</th></tr></thead><tbody>` +
    shown.map(x => { const w = visitWord(x, t); return `<tr><td><a href="${e(deityVisitUrl(x.id))}">${e(x.number)}</a></td><td>${e(x.deityName)}</td><td>${e(x.devotee.name)}</td><td>${e(span(x))}</td><td>${e(rupees(x.amountMinor))}</td><td>${tag(w.label, w.tone)}</td></tr>`; }).join('') +
    '</tbody></table></div>' : '<p class="acc-empty">No visits yet.</p>';
  const actions = `<div class="acc-toolbar">${v.can.book && bookable.length ? button('Book a deity visit', bookDeityUrl()) : ''}${button('Deities and day rates', deitiesUrl, 'secondary')}${button('Ritual calendar', '/temple/rituals', 'secondary')}</div>`;
  const closed = !v.moduleActive ? '<p class="acc-warn">Calendar &amp; Rituals is not open at this temple yet. The rituals administrator asks for it on the Modules page; the EO and then the District Commissioner approve.</p>' : '';
  return page({ title: 'Deity Home Booking', subtitle: `${v.temple.name} · Calendar & Rituals`,
    body: `<p class="acc-lead">Send a small utsava deity to a devotee's house for one or more days, charged per day.</p>${closed}${actions}${decisions}${stats}` +
      card('Which deity is free (next 14 days)', grid, 'data-dhb-free') + card('Visits', list) });
}

// ---------------- Book a deity visit ----------------
export function bookPage(v: Overview, people: People, chosen: { deity?: string | null; from?: string | null }) {
  const options = deityOptions(v.deities);
  if (!v.can.book) return page({ title: 'Book a deity visit', subtitle: v.temple.name, back: deityDeskUrl, backLabel: 'Deity Home Booking', body: '<p class="acc-empty">Your role cannot book deity visits.</p>' });
  if (!options.length) return page({ title: 'Book a deity visit', subtitle: v.temple.name, back: deityDeskUrl, backLabel: 'Deity Home Booking',
    body: `<p class="acc-empty">No deity can be booked yet. The rituals administrator adds deities on <a href="${deitiesUrl}">Deities and day rates</a> and the EO approves the rates.</p>` });
  const from = chosen.from && chosen.from >= v.today ? chosen.from : v.today;
  // The days already held for each deity, for the live "free / taken" check and the total (deity-visits.js).
  const held: Record<string, string[]> = {};
  for (const x of v.visits) if (x.status !== 'cancelled') (held[x.deityId] ??= []).push(...x.days);
  const rates = Object.fromEntries(v.deities.filter(d => d.rateMinor !== undefined).map(d => [d.id, { rate: d.rateMinor! / 100, max: d.maxDays! }]));
  const priests = priestsOf(people);
  const form = `<form class="acc-form dhb-book" data-drawer-form data-form="deity-book" action="/v1/deity-visits" method="post" data-dhb-held="${e(JSON.stringify(held))}" data-dhb-rates="${e(JSON.stringify(rates))}">${hidden('requestKey', key('dhb'))}` +
    `<div class="acc-two"><div class="acc-col">` +
    card('The visit', choose('deity', 'Deity', options, chosen.deity ?? undefined) +
      `<div class="acc-two">${field('from', 'From (goes out)', `type="date" required min="${v.today}" value="${from}"`)}${field('to', 'To (comes back)', `type="date" required min="${v.today}" value="${from}"`, 'Both days count.')}</div>` +
      '<p class="acc-note" data-dhb-check role="status"></p>') +
    card('The devotee', `<div class="acc-two">${field('name', 'Devotee name', 'required minlength="2" maxlength="80"')}${field('phone', 'Mobile number', 'required inputmode="tel" pattern="(\\+91|0)?[6-9][0-9 \\-]{9,12}" maxlength="16"', '10 digits')}</div>` +
      area('address', 'House address', 'required minlength="8" maxlength="300"') + field('occasion', 'Occasion (optional)', 'maxlength="80" placeholder="Griha pravesha, wedding, naming ceremony…"') +
      (priests.length ? choose('priest', 'Priest who goes with the deity (optional)', [['', 'Not decided yet'], ...priests], undefined, '') : '')) +
    `</div><div class="acc-col">` +
    card('Charges', '<p class="dhb-total" data-dhb-total>Choose the dates</p><p class="acc-note">Out on the first day and back on the last day: both days are charged.</p>') +
    card('Payment', `<fieldset class="acc-choices dhb-pay"><legend>How is it paid?</legend>` +
      [['cash', 'Cash'], ['upi', 'UPI'], ['later', 'Pay later']].map(([m, l], i) => `<label class="acc-choice"><input type="radio" name="payment.mode" value="${m}"${i === 0 ? ' checked' : ''}> ${l}</label>`).join('') +
      `</fieldset>${field('payment.reference', 'UPI transaction reference', 'maxlength="64" data-dhb-upi', 'Only for UPI')}<p class="acc-note">The days are held as soon as you book. The deity goes out only once it is paid.</p>`) +
    `<div class="acc-form-actions"><button type="submit" data-dhb-submit>Book the visit</button></div><p role="alert" data-form-error></p></div></div></form>`;
  return page({ title: 'Book a deity visit', subtitle: v.temple.name, back: deityDeskUrl, backLabel: 'Deity Home Booking', body: form });
}

// ---------------- One visit ----------------
// The devotee's receipt, in the layout of a printed e-ticket (src/print-view.ts, /staff/print.css): one A6 page with the booking number as a
// QR code, like the accommodation and prasada slips. It proves payment and is not an admission pass. Null until the visit is paid.
export function deityReceiptPage(d: VisitRead, people: People, printedAt: string) {
  const v = d.visit, r = v.payment;
  if (!r) return null;
  const refund = v.cancel?.refund;
  const cancelled = v.status === 'cancelled' ? `<p class="duplicate-label" data-receipt-cancelled>CANCELLED${refund ? ' · ' + (refund.status === 'approved' ? 'refund approved' : refund.status === 'pending' ? 'refund waiting for the Executive Officer' : 'refund refused') : ''}</p>` : '';
  const row = ([label, value, cls]: string[]) => `<dt>${e(label)}</dt><dd${cls ? ` class="${cls}"` : ''}>${e(value)}</dd>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Receipt ${e(v.number)} · mytemple</title>` +
    `<link rel="stylesheet" href="/staff/print.css"></head><body data-deity-receipt="${e(v.id)}">` +
    `<div class="toolbar"><a href="${e(deityVisitUrl(v.id))}">Back to the visit</a><button type="button" data-a4-print>Print receipt</button></div>` +
    `<article class="ticket receipt"><div class="ticket-content"><header><p class="temple">${e(d.temple.name)}</p><p class="code">${e(d.temple.registryCode)}</p></header>${cancelled}` +
    `<h1>${e(v.deityName)}</h1><dl>` +
    [['Receipt for', 'Deity Home Booking'], ['Dates', span(v)], ['Devotee', v.devotee.name], ['Address', v.devotee.address.length > 90 ? v.devotee.address.slice(0, 88).trimEnd() + '…' : v.devotee.address], ['Rate', `${rupees(v.rateMinor)} a day × ${plural(v.days.length, 'day')}`],
      ['Total paid', rupees(r.amountMinor), 'number'], ['Paid by', `${r.mode === 'upi' ? 'UPI' + (r.reference ? ' ' + r.reference : '') : 'Cash'} · ${when(r.at)}`], ['Received by', who(people, r.by, '')], ['Booking number', v.number, 'number']].map(row).join('') +
    `</dl><figure class="qr" data-qr-content="${e(v.number)}">${qrSvg(v.number, 'QR code for booking ' + v.number)}<figcaption>Proof of payment · printed ${e(when(printedAt))}</figcaption></figure></div></article>` +
    `<script src="/staff/receipt-a4.js"></script></body></html>`;
}

export function visitPage(d: VisitRead, people: People) {
  const v = d.visit, t = d.today, me = d.me, w = visitWord(v, t);
  const subtitle = `${v.number} · ${span(v)} · ${v.devotee.address} · ${v.devotee.phone}`;
  const steps = [['Booked', `${when(v.bookedAt)}, ${who(people, v.bookedBy, me)}`, true], ['Paid', v.payment ? `${rupees(v.amountMinor)} ${v.payment.mode === 'upi' ? 'UPI' : 'cash'}` : 'Waiting', !!v.payment],
    ['Sent out', v.sendOut ? `${when(v.sendOut.at)}, carried by ${v.sendOut.carriedBy}` : 'Waiting', !!v.sendOut], ['Back at the temple', v.returned ? when(v.returned.at) : 'Waiting', !!v.returned]] as const;
  const stepper = v.status === 'cancelled' ? '' : `<ol class="acc-stepper dhb-steps">${steps.map(([l, s, done], i) => `<li class="acc-step" data-done="${done}"><span class="acc-step-n">${i + 1}</span><b>${e(l)}</b><small>${e(s)}</small></li>`).join('')}</ol>`;
  const carriers = priestsOf(people).map(([, n]) => n);
  const datalist = `<datalist id="dhb-carriers">${carriers.map(n => `<option value="${e(n)}"></option>`).join('')}</datalist>`;
  const priestName = v.priest ? who(people, v.priest, '') : '';
  let main = '';
  if (v.status === 'booked') main = d.can.book ? card('Take the payment', `<p class="acc-lead">${e(rupees(v.amountMinor))} for ${e(plural(v.days.length, 'day'))}. The deity can go out only once it is paid.</p>` +
    post('/v1/deity-visits/pay', 'deity-pay', hidden('visit', v.id) + `<fieldset class="acc-choices"><legend>How is it paid?</legend><label class="acc-choice"><input type="radio" name="payment.mode" value="cash" checked> Cash</label><label class="acc-choice"><input type="radio" name="payment.mode" value="upi"> UPI</label></fieldset>` +
      field('payment.reference', 'UPI transaction reference', 'maxlength="64"', 'Only for UPI'), `Record ${rupees(v.amountMinor)} received`)) : card('Waiting for payment', '<p>The desk takes the payment before the deity goes out.</p>');
  if (v.status === 'paid') main = d.can.move ? card('Send the deity out', datalist +
    post('/v1/deity-visits/send', 'deity-send', hidden('visit', v.id) + `<div class="acc-two">${field('carriedBy', 'Carried by', `required minlength="2" maxlength="80" list="dhb-carriers" value="${e(priestName)}"`)}${field('vehicle', 'Vehicle (optional)', 'maxlength="30"')}</div>` +
      field('items', 'What goes with the deity', 'required minlength="2" maxlength="200" placeholder="Kavacha, prabhavali, lamps…"') + field('condition', 'Condition when it leaves', 'required minlength="2" maxlength="200" value="Good"'), 'Send out now'),
    '', v.from > t ? `Goes out on ${day(v.from)}. You can send it out from the day before.` : '') : card('Ready to send', '<p>A priest or the rituals administrator sends the deity out.</p>');
  if (v.status === 'out') main = d.can.move ? card('Bring the deity back', datalist +
    post('/v1/deity-visits/return', 'deity-return', hidden('visit', v.id) + field('receivedBy', 'Received back by', 'required minlength="2" maxlength="80" list="dhb-carriers"') +
      `<fieldset class="acc-choices"><legend>Is the deity in good condition?</legend><label class="acc-choice"><input type="radio" name="conditionOk" value="yes" required> Yes</label><label class="acc-choice"><input type="radio" name="conditionOk" value="no"> No, there is damage</label></fieldset>` +
      field('condition', 'Condition on return', 'required minlength="2" maxlength="200" value="Good"') +
      `<fieldset class="acc-choices"><legend>Did everything come back? (${e(v.sendOut?.items ?? '')})</legend><label class="acc-choice"><input type="radio" name="allBack" value="yes" required> Yes</label><label class="acc-choice"><input type="radio" name="allBack" value="no"> No, something is missing</label></fieldset>` +
      field('note', 'What is wrong (needed if there is damage or something is missing)', 'maxlength="300"'), 'Record the return'),
    '', `Due back ${day(v.to)}. Went out ${v.sendOut ? when(v.sendOut.at) : ''} with ${v.sendOut?.carriedBy ?? ''}: ${v.sendOut?.items ?? ''}.`) : card('At the devotee\'s house', `<p>Due back ${e(day(v.to))}.</p>`);
  if (v.status === 'returned') {
    const r = v.returned!;
    main = card(r.issue ? 'Back, with a problem' : 'Back at the temple', `<dl class="acc-facts"><dt>Received by</dt><dd>${e(r.receivedBy)}</dd><dt>Condition</dt><dd>${e(r.condition)}</dd><dt>Everything back</dt><dd>${r.allBack ? 'Yes' : 'No'}</dd>` +
      (r.note ? `<dt>Problem</dt><dd>${e(r.note)}</dd>` : '') + (r.settled ? `<dt>Settled</dt><dd>${e(r.settled.note)} (${e(who(people, r.settled.by, me))})</dd>` : '') + '</dl>' +
      (r.issue && !r.settled ? (d.can.approveRefunds ? post('/v1/deity-visits/settle', 'deity-settle', hidden('visit', v.id) + field('note', 'What was done about it', 'required minlength="5" maxlength="300"'), 'Mark the problem settled')
        : '<p class="acc-note">The EO has been told and settles it.</p>') : ''));
  }
  if (v.status === 'cancelled') {
    const c = v.cancel!, r = c.refund;
    main = card('Cancelled', `<p>${e(c.reason)} (${e(who(people, c.by, me))}, ${e(when(c.at))}). The days are free again.</p>` + (!v.payment ? '<p data-no-refund>No payment had been taken, so there is nothing to refund.</p>' : '') + (r ? `<p>Refund ${e(rupees(r.amountMinor))}: ${e(r.status === 'pending' ? 'waiting for the EO' : r.status === 'approved' ? 'approved, pay it back to the devotee' : 'refused')}${r.note ? ' (' + e(r.note) + ')' : ''}.</p>` : '') +
      (r?.status === 'pending' && d.can.approveRefunds && c.by !== me ? post('/v1/deity-visits/refund', 'deity-refund', hidden('visit', v.id) + hidden('outcome', 'approved') + field('note', 'Note (optional)', 'maxlength="200"'), `Approve the refund of ${rupees(r.amountMinor)}`) +
        post('/v1/deity-visits/refund', 'deity-refund-no', hidden('visit', v.id) + hidden('outcome', 'rejected') + field('note', 'Why not (optional)', 'maxlength="200"'), 'Refuse the refund', { secondary: true }) : ''));
  }
  const payState = deityPaymentState(v);
  const money = card('Money', `<p class="acc-lead" data-payment-state="${payState}">${e(DEITY_PAYMENT_WORDS[payState])}${payState === 'due_at_temple' ? ': ' + e(rupees(v.amountMinor)) + ' outstanding. This is a reservation, not a payment.' : ''}</p><dl class="acc-facts"><dt>${e(plural(v.days.length, 'day'))} × ${e(rupees(v.rateMinor))}</dt><dd>${e(rupees(v.amountMinor))}</dd>` +
    `<dt>Paid</dt><dd>${v.payment ? e(`${rupees(v.payment.amountMinor)} ${v.payment.mode === 'upi' ? 'UPI ' + (v.payment.reference ?? '') : 'cash'}`) : 'Not yet'}</dd>${v.payment ? `<dt>Receipt</dt><dd data-receipt-number>${e(v.number)} · ${e(when(v.payment.at))} · received by ${e(who(people, v.payment.by, me))}</dd>` : ''}</dl>` +
    (v.payment ? `<a class="acc-btn acc-btn-primary" href="${e(deityReceiptUrl(v.id))}" target="_blank" rel="noopener" data-dhb-receipt>Print receipt</a>` : ''));
  const change = (v.status === 'booked' || v.status === 'paid') && d.can.cancel ? card('Change of plan', post('/v1/deity-visits/cancel', 'deity-cancel', hidden('visit', v.id) +
    field('reason', 'Why is it cancelled?', 'required minlength="5" maxlength="250"'), 'Cancel the visit', { secondary: true, confirm: v.payment ? `The days are freed. The refund of ${rupees(v.amountMinor)} goes to the EO to approve.` : 'The days are freed for other devotees.' }),
    '', v.payment ? 'Cancelling a paid visit sends the refund to the EO to approve.' : '') : '';
  const facts = card('Devotee', `<dl class="acc-facts"><dt>Name</dt><dd>${e(v.devotee.name)}</dd><dt>Mobile</dt><dd>${e(v.devotee.phone)}</dd><dt>Address</dt><dd>${e(v.devotee.address)}</dd>` +
    (v.occasion ? `<dt>Occasion</dt><dd>${e(v.occasion)}</dd>` : '') + (priestName ? `<dt>Priest going</dt><dd>${e(priestName)}</dd>` : '') + '</dl>');
  const history = `<details class="acc-more"><summary>History: who did what, and when</summary><ul class="acc-list">${v.history.map(h => `<li>${e(when(h.at))} · ${e(h.action)} · ${e(who(people, h.by, me))}</li>`).join('')}</ul></details>`;
  return page({ title: `${v.deityName} to ${v.devotee.name}'s house`, subtitle, back: deityDeskUrl, backLabel: 'Deity Home Booking', status: tag(w.label, w.tone),
    body: stepper + `<div class="acc-two"><div class="acc-col">${main}${facts}</div><div class="acc-col">${money}${change}${history}</div></div>` });
}

// ---------------- Deities and day rates ----------------
// Phase 8: what the temple's governance says about offering a deity online: the asks still waiting and what this person may decide.
export type OnlineGov = { changes: { id: string; kind: string; subject: string; status: string; proposedBy: string; reason: string }[]; can: { eo: boolean } };
export function deitiesPage(v: Overview, people: People, gov?: OnlineGov | null) {
  const onlineCell = (d: Overview['deities'][number]) => {
    const pending = gov?.changes.find(c => c.kind === 'online_deity' && c.subject === d.id && (c.status === 'proposed' || c.status === 'eo_approved'));
    const on = !!d.online?.enabled && !d.online.suspended;
    const reason = (label: string) => field('reason', label, 'required minlength="5" maxlength="250"');
    if (pending) return tag(pending.status === 'proposed' ? 'Online: waiting for the EO' : 'Online: waiting for the District Commissioner', 'wait') + `<small>Asked by ${e(who(people, pending.proposedBy, v.me))}: ${e(pending.reason)}</small>` +
      (pending.status === 'proposed' && gov?.can.eo && pending.proposedBy !== v.me ? `<div class="acc-inline">` +
        post('/v1/accommodation/governance/decide', 'deity-online-approve', hidden('change', pending.id) + hidden('decision', 'approve') + reason('Why you approve'), 'Approve online') +
        post('/v1/accommodation/governance/decide', 'deity-online-reject', hidden('change', pending.id) + hidden('decision', 'reject') + reason('Why you turn it down'), 'Turn down', { secondary: true }) + '</div>' : '');
    if (on) return tag('Offered online', 'ok') + (gov?.can.eo ? post('/v1/rituals/deity/online/suspend', 'deity-online-suspend', hidden('deity', d.id) + reason('Why pause it now'), 'Pause online booking now', { secondary: true }) : '') +
      (v.can.configure ? post('/v1/accommodation/governance/propose', 'deity-online-close', hidden('kind', 'online_deity') + hidden('deity', d.id) + hidden('enable', 'false') + hidden('requestKey', key('dol')) + reason('Why stop offering it online'), 'Ask to stop online booking', { secondary: true }) : '');
    if (d.rateMinor === undefined || d.status !== 'active') return tag('Counter only', 'neutral');
    return tag(d.online?.suspended ? 'Online paused by the EO' : 'Counter only', 'neutral') + (v.can.configure ? post('/v1/accommodation/governance/propose', 'deity-online-open', hidden('kind', 'online_deity') + hidden('deity', d.id) + hidden('enable', 'true') + hidden('requestKey', key('dol')) +
      reason(d.online?.suspended ? 'Why it can open again' : 'Why devotees should book it online'), d.online?.suspended ? 'Ask to open online again' : 'Ask to offer online (EO, then District Commissioner)') : '');
  };
  const rows = v.deities.map(d => {
    const status = d.status === 'paused' ? tag('Paused', 'neutral') : d.rateMinor === undefined ? tag('Rate waiting for EO', 'wait') : d.pending ? tag('New rate waiting for EO', 'wait') : tag('Bookable', 'ok');
    const pend = d.pending ? ` <small>(new: ${e(rupees(d.pending.rateMinor))}, up to ${e(plural(d.pending.maxDays, 'day'))}, asked by ${e(who(people, d.pending.by, v.me))})</small>` : '';
    const decide = d.pending && v.can.approveRates && d.pending.by !== v.me ? `<div class="acc-inline">` +
      post('/v1/deity-visits/deities/decide', 'deity-rate-approve', hidden('deity', d.id) + hidden('outcome', 'approved'), 'Approve') +
      post('/v1/deity-visits/deities/decide', 'deity-rate-reject', hidden('deity', d.id) + hidden('outcome', 'rejected'), 'Reject', { secondary: true }) + '</div>' : '';
    const edit = v.can.configure ? `<details class="acc-more"><summary>Change rate or pause</summary>` +
      post('/v1/deity-visits/deities/rate', 'deity-rate', hidden('deity', d.id) + `<div class="acc-two">${field('rate', 'Rate per day (₹)', `required inputmode="decimal" value="${d.pending ? d.pending.rateMinor / 100 : (d.rateMinor ?? 0) / 100}"`)}${field('maxDays', 'Most days per visit', `type="number" min="1" max="30" required value="${d.pending?.maxDays ?? d.maxDays ?? 3}"`)}</div>`,
        v.can.approveRates ? 'Save the new rate' : 'Send the new rate to the EO') +
      post('/v1/deity-visits/deities/status', 'deity-status', hidden('deity', d.id) + hidden('status', d.status === 'paused' ? 'active' : 'paused'), d.status === 'paused' ? 'Make bookable again' : 'Pause bookings', { secondary: true }) + '</details>' : '';
    return `<tr><th scope="row">${e(d.name)}${d.note ? `<small>${e(d.note)}</small>` : ''}</th><td>${d.rateMinor !== undefined ? e(rupees(d.rateMinor)) : '–'}${pend}</td><td>${d.maxDays ?? d.pending?.maxDays ?? '–'}</td><td>${status}${decide}</td><td>${onlineCell(d)}</td><td>${edit}</td></tr>`;
  }).join('');
  const table = v.deities.length ? `<div class="acc-scroll"><table class="acc-table" data-dhb-deities><thead><tr><th>Deity</th><th>Rate per day</th><th>Most days per visit</th><th>Status</th><th>Online booking</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
    : '<p class="acc-empty">No deities yet.</p>';
  const add = v.can.configure ? card('Add a deity', post('/v1/deity-visits/deities', 'deity-add', hidden('requestKey', key('dhd')) + field('name', 'Name', 'required minlength="3" maxlength="60" placeholder="Utsava Srinivasa"') +
    `<div class="acc-two">${field('rate', 'Rate per day (₹)', 'required inputmode="decimal" placeholder="1500"')}${field('maxDays', 'Most days per visit', 'type="number" min="1" max="30" required value="3"')}</div>` +
    field('note', 'Notes for the priest (optional)', 'maxlength="200" placeholder="Travels in the wooden mantapa box"'), v.can.approveRates ? 'Add the deity' : 'Send to the EO for approval'), 'data-dhb-add',
    v.can.approveRates ? 'As the EO, the rate you enter applies at once.' : 'The deity can be booked once the EO approves its rate.') : '';
  return page({ title: 'Deities and day rates', subtitle: `${v.temple.name} · Deity Home Booking`, back: deityDeskUrl, backLabel: 'Deity Home Booking',
    body: `<p class="acc-lead">The rituals administrator adds a deity and its rate per day. It can be booked once the EO approves the rate. Bookings keep the rate they were made at.</p>` + card('', table) + add });
}
