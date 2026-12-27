// Prasada counter screens (mockup approved 2026-12-19 21:07 IST, https://claude.ai/artifact/QXhEctk2yVCQJbTjvYJSTS): Serve prasada, Give coupons
// and the Coupons list, each laid out like the e-ticket sell screen: a thin strip on top and three columns on one screen (1 the number or the
// item, 2 what it is or how many, 3 the one big button). Presentation only: the forms post to the same endpoints with the same fields as
// the coupon drawers (/v1/prasada/fulfil, /v1/prasada/coupons, /v1/prasada/coupons/cancel); every refusal still comes from the service.
// The coupon is looked up by its number in the address (?coupon=), so a person sees what a coupon is before they press Serve.
import { drawer, escapeHtml } from './drawer.ts';
import { rupees } from './fund-policy.ts';
import { chip, table } from './layout.ts';
import type { Coupon } from './hospitality-store.ts';
import type { Prasada } from './prasada.ts';
import { couponUrl, form, hidden, ist, key, money, prasadaUrl } from './hospitality-view.ts';
import { dayWords, plural } from './work-board.ts';

const e = escapeHtml;
type PrasadaView = Awaited<ReturnType<Prasada['overview']>>;
type CouponView = Awaited<ReturnType<Prasada['coupon']>>;
export const countUrl = prasadaUrl + '/count', serveUrl = prasadaUrl + '/serve', giveUrl = prasadaUrl + '/give', orderUrl = prasadaUrl + '/order', couponsUrl = prasadaUrl + '/coupons';

type Tab = 'serve' | 'give' | 'order' | 'coupons' | 'count';
function strip(title: string, view: PrasadaView, tab: Tab, o: { canServe: boolean; canGive: boolean }) {
  const given = view.coupons.filter(c => c.date === view.date && c.status !== 'cancelled' && c.status !== 'expired');
  const tabs = [
    ...(o.canServe ? [{ id: 'serve', label: 'Serve', href: serveUrl }] : []),
    ...(o.canGive ? [{ id: 'give', label: 'Give coupons', href: giveUrl }, { id: 'order', label: 'Order of several items', href: orderUrl }] : []),
    ...(o.canServe && view.slots.some(x => x.entry === 'open') ? [{ id: 'count', label: 'Count meals', href: countUrl }] : []),
    { id: 'coupons', label: `Coupons today · ${given.length}`, href: couponsUrl },
  ];
  return `<div class="pc-strip"><a class="pc-back" href="/temple">← My work</a><b class="pc-title" role="heading" aria-level="1">${e(title)}</b><span class="pc-sub">${e(dayWords(view.date, view.today))}</span>` +
    `<span class="pc-spacer"></span><nav class="pc-tabs" aria-label="Prasada counter">${tabs.map(t => `<a class="pc-tab" href="${e(t.href)}"${t.id === tab ? ' aria-current="page"' : ''}>${e(t.label)}</a>`).join('')}</nav></div>`;
}
const doneBar = (text: string, href: string) => `<p class="pc-done" role="status"><b>${e(text)}</b> <a href="${e(href)}">See today's coupons</a></p>`;
const col = (heading: string, inner: string, cls = '') => `<section class="pc-col${cls ? ' ' + cls : ''}"><h2>${e(heading)}</h2>${inner}</section>`;
const shell = (title: string, subtitle: string, body: string) => drawer({ id: 'page-title', title, subtitle, close: '/temple', back: '/temple', backLabel: 'My work',
  body: `<div data-sales-desk data-focused data-pc>${body}</div>` });

// ---- Serve prasada ----
const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '/', '0'];
export function servePage(v: PrasadaView, templeName: string, o: { number: string; found: CouponView | null; canGive: boolean; done?: string }) {
  const { number, found } = o;
  const c = found?.coupon;
  const pad = `<div class="pc-keys" data-pc-keys>${keys.map(k => `<button type="button" data-key="${k}">${k}</button>`).join('')}<button type="button" data-key="back" aria-label="Delete the last character">⌫</button></div>` +
    `<p class="pc-hint">Type or scan the whole number printed on the coupon (it ends like PRS-2027/000002).</p>`;
  const col1 = col('1. Coupon number', `<form class="pc-find" method="get" action="${serveUrl}"><label>Coupon number<input name="coupon" value="${e(number)}" required maxlength="64" spellcheck="false" autocomplete="off" autocapitalize="characters" autofocus data-pc-number></label>` +
    `<button type="submit" class="pc-check">Check coupon</button></form>${pad}`);
  let card = '<p class="pc-empty">Enter a coupon number to see what it is before you serve it.</p>', serveBox = '<p class="pc-empty">Nothing to serve yet.</p>';
  if (number && !c) {
    card = `<div class="pc-card" data-pc-state="stop"><b>No coupon with this number at this temple.</b><p>Check the number printed on the coupon, with the year and the slash.</p></div>`;
    serveBox = '<p class="pc-empty">Nothing to serve.</p>';
  } else if (c && found) {
    const left = c.quantity - c.fulfilledQuantity, open = c.status === 'reserved' || c.status === 'partially_fulfilled';
    const state = found.can.fulfil ? 'next' : c.status === 'fulfilled' ? 'done' : open ? 'wait' : 'stop';
    const why = found.can.fulfil ? '' : c.status === 'fulfilled' ? 'Already fully served. Nothing more can be served on this coupon.' : c.status === 'cancelled' ? 'This coupon was cancelled. Do not serve it.'
      : c.status === 'expired' ? 'The online payment did not arrive in time. Do not serve it.' : c.status === 'awaiting_payment' ? 'Waiting for the online payment. Do not serve it yet.'
      : open && v.today !== c.date ? `This coupon is for ${dayWords(c.date, v.today)}. It can only be served on that day.` : 'You cannot serve this coupon at this counter.';
    card = `<div class="pc-card" data-pc-state="${state}" data-coupon-number="${e(c.number)}" data-coupon-status="${e(c.status)}"><b class="pc-name">${e(c.offeringName)}</b>` +
      `<span>${e(dayWords(c.date, v.today))} · ${e(c.window)} · ${c.amountMinor ? rupees(c.amountMinor) + ' paid' : 'free'}</span>` +
      (open ? `<span class="pc-big">${left}<small> of ${c.quantity} ${e(c.unit)}${c.quantity === 1 ? '' : 's'} left</small></span>` : `<span class="pc-big pc-big-small">${chip(c.status.replaceAll('_', ' '), c.status === 'fulfilled' ? 'neutral' : 'danger')}</span>`) +
      (c.fulfilments.length ? `<small>${plural(c.fulfilments.length, 'serving')}: last at ${e(ist(c.fulfilments.at(-1)!.at))}</small>` : '') +
      (why ? `<p class="pc-why">${e(why)}</p>` : '') + `</div><p class="pc-hint"><a href="${e(couponUrl(c.id))}" data-opens-drawer>Open the full coupon page</a>: history, printed slip.</p>`;
    if (found.can.fulfil) {
      const quick = Array.from({ length: Math.min(left, 6) }, (_, i) => i + 1).filter(n => n !== left);
      serveBox = form('/v1/prasada/fulfil', 'coupon-fulfil', hidden('coupon', c.id) + hidden('requestKey', key('srv')) + hidden('returnTo', 'serve') +
        `<div class="pc-qty" data-pc-qty><span>How many ${e(c.unit)}s to serve now</span><div>${quick.map(n => `<button type="button" data-qty="${n}">${n}</button>`).join('')}<button type="button" data-qty="${left}" aria-pressed="true">All ${left}</button></div>` +
        `<label class="sr-only">Quantity to serve<input name="quantity" type="number" min="1" max="${left}" value="${left}" required data-pc-quantity data-unit="${e(c.unit)}"></label></div>` +
        `<p class="pc-hint">The counter never serves more than the coupon says. A coupon already fully served is refused.</p>`, `Serve ${left} ${c.unit}${left === 1 ? '' : 's'}`).replace('<button type="submit">', '<button type="submit" class="pc-primary" data-pc-serve>') +
        (found.can.cancel ? `<details class="pc-other"><summary>Other actions: cancel this coupon</summary>` + form('/v1/prasada/coupons/cancel', 'coupon-cancel', hidden('coupon', c.id) + hidden('returnTo', 'serve') +
          `<p class="consequence">Releases the ${left} unserved ${e(c.unit)}(s)${c.payment ? '; before the window ends their price becomes refundable' : ''}.</p>` +
          `<label>Why <input name="reason" minlength="5" maxlength="250" required autocomplete="off"></label>`, 'Cancel coupon', true) + '</details>' : '');
    } else serveBox = `<p class="pc-empty">${e(why || 'Nothing to serve.')}</p>` + (found.can.cancel ? `<details class="pc-other"><summary>Other actions: cancel this coupon</summary>` + form('/v1/prasada/coupons/cancel', 'coupon-cancel', hidden('coupon', c.id) + hidden('returnTo', 'serve') +
      `<label>Why <input name="reason" minlength="5" maxlength="250" required autocomplete="off"></label>`, 'Cancel coupon', true) + '</details>' : '');
  }
  const body = strip('Serve prasada', v, 'serve', { canServe: true, canGive: o.canGive }) + (o.done ? doneBar(`Done. Coupon ${o.done} was updated. Enter the next coupon.`, couponsUrl) : '') + `<div class="pc-body">${col1}${col('2. Check the coupon', card)}${col('3. Serve', serveBox, 'pc-last')}</div>`;
  return shell('Serve prasada', templeName, body);
}

// ---- Give coupons ----
export function givePage(v: PrasadaView, templeName: string, o: { slot: string; qty: number; modes: string[]; canServe: boolean; done?: string }) {
  const off = (id: string) => v.offerings.find(x => x.id === id);
  const priceOf = (offeringId: string) => v.prices.find(p => p.offering === offeringId)?.rate?.amountMinor ?? null;
  const left = (s: PrasadaView['slots'][number]) => Math.max(0, s.capacity - s.allocated);
  const live = v.module.state === 'active';
  const givable = v.slots.filter(s => s.status === 'open' && left(s) > 0 && (off(s.offeringId)?.charge !== 'paid' || priceOf(s.offeringId) !== null));
  const slot = givable.find(s => s.id === o.slot);
  const q = (s: string, n: number) => `${giveUrl}?slot=${encodeURIComponent(s)}&qty=${n}`;
  const waiting = v.offerings.filter(x => x.charge === 'paid' && priceOf(x.id) === null).map(x => x.name);
  const tiles = givable.map(s => { const of = off(s.offeringId), p = of?.charge === 'paid' ? priceOf(s.offeringId) : null;
    return `<a class="pc-tile" href="${e(q(s.id, 1))}"${s.id === slot?.id ? ' aria-current="true"' : ''} data-give-slot="${e(s.offeringName)}"><b>${e(s.offeringName)}</b><span>${p ? rupees(p) : 'Free'} · ${e(s.start)}–${e(s.end)}</span><strong>${left(s)} left</strong></a>`; }).join('');
  const col1 = col('1. Pick the item', (live ? (tiles || '<p class="pc-empty">Nothing can be given right now: no serving time is open with places left.</p>') : '<p class="pc-empty">The module is not open for this temple, so no coupons can be given.</p>') +
    (waiting.length ? `<p class="pc-hint">${e(waiting.join(', '))} ${waiting.length === 1 ? 'is' : 'are'} not shown: the price is waiting for approval.</p>` : ''));
  let col2 = col('2. How many?', '<p class="pc-empty">Choose an item first.</p>'), col3 = col('3. Take the money', '<p class="pc-empty">Choose an item to see the total.</p>', 'pc-last');
  if (slot) {
    const of = off(slot.offeringId)!, p = of.charge === 'paid' ? priceOf(slot.offeringId) : null, max = Math.min(left(slot), (of as { perReservationLimit?: number }).perReservationLimit ?? 10);
    const qty = Math.min(Math.max(1, o.qty), max), total = (p ?? 0) * qty;
    col2 = col('2. How many?', `<p class="pc-hint">${e(slot.offeringName)} · at most ${max} on one coupon</p><div class="pc-qtygrid">${Array.from({ length: max }, (_, i) => i + 1).map(n =>
      `<a href="${e(q(slot.id, n))}"${n === qty ? ' aria-current="true"' : ''}>${n}</a>`).join('')}</div>`);
    const pay = p ? `<div class="pc-modes" role="radiogroup" aria-label="How they paid">${o.modes.map((m, i) => `<label><input type="radio" name="payment.mode" value="${e(m)}"${i === 0 ? ' checked' : ''} required><span>${m === 'upi' ? 'UPI' : m === 'online' ? 'Online' : m[0].toUpperCase() + m.slice(1)}</span></label>`).join('')}</div>` +
      `<label class="pc-ref">Reference (UPI or card only)<input name="payment.reference" maxlength="64" spellcheck="false" autocomplete="off"></label>` + hidden('payment.amount', (total / 100).toFixed(2)) : '';
    col3 = col('3. Take the money', `<p class="pc-hint">${qty} × ${p ? rupees(p) : 'free'}</p><div class="pc-total" data-total="${total}">${p ? rupees(total) : 'Free'}</div>` +
      form('/v1/prasada/coupons', 'coupon-issue', hidden('requestKey', key('prs')) + hidden('slot', slot.id) + hidden('quantity', String(qty)) + hidden('returnTo', 'give') + pay +
        `<p class="pc-hint">${p ? 'Retrying after a network error gives the same coupon, never two.' : 'A free item needs no payment. Retrying after a network error gives the same coupon, never two.'}</p>`,
        p ? `Give coupon · ${rupees(total)}` : 'Give coupon').replace('<button type="submit">', '<button type="submit" class="pc-primary">'), 'pc-last');
  }
  return shell('Give prasada coupons', templeName, strip('Give prasada coupons', v, 'give', { canServe: o.canServe, canGive: true }) + (o.done ? doneBar(`Coupon ${o.done} given. Pick the next item.`, couponsUrl) : '') + `<div class="pc-body">${col1}${col2}${col3}</div>`);
}

// ---- One order for several items (Phase 6): one number, one payment, a coupon for each item. ----
export function orderPage(v: PrasadaView, templeName: string, o: { modes: string[]; canServe: boolean; done?: string; q?: string; page?: number; officerOnly?: boolean }) {
  const off = (id: string) => v.offerings.find(x => x.id === id);
  const priceOf = (offeringId: string) => v.prices.find(p => p.offering === offeringId)?.rate?.amountMinor ?? null;
  const left = (s: PrasadaView['slots'][number]) => Math.max(0, s.capacity - s.allocated);
  const live = v.module.state === 'active';
  const q = (o.q ?? '').trim().toLowerCase(), perPage = 24;
  const all = v.slots.filter(s => s.status === 'open' && left(s) > 0 && (off(s.offeringId)?.charge !== "paid" || priceOf(s.offeringId) !== null) && (!q || s.offeringName.toLowerCase().includes(q)) && (!o.officerOnly || off(s.offeringId)?.serviceClass === 'complimentary'));
  const pages = Math.max(1, Math.ceil(all.length / perPage)), pageNo = Math.min(Math.max(1, Math.floor(o.page ?? 1) || 1), pages);
  const givable = all.slice((pageNo - 1) * perPage, pageNo * perPage);
  const qs = (n: number) => `${orderUrl}?${q ? 'q=' + encodeURIComponent(q) + '&' : ''}page=${n}`;
  const finder = `<form method="get" action="${e(orderUrl)}" class="pc-find" role="search" data-order-search><label>Find an item <input name="q" value="${e(o.q ?? '')}" maxlength="60" autocomplete="off"></label><button type="submit">Search</button></form>` +
    `<p class="pc-hint" data-order-count>${all.length} item${all.length === 1 ? '' : 's'} to give${pages > 1 ? `, page ${pageNo} of ${pages}: ` + (pageNo > 1 ? `<a href="${e(qs(pageNo - 1))}">‹ Earlier</a> ` : '') + (pageNo < pages ? `<a href="${e(qs(pageNo + 1))}">More ›</a>` : '') : ''}. Give one page at a time; search to find another item.</p>`;
  const rows = givable.map((s, i) => { const of = off(s.offeringId), p = of?.charge === 'paid' ? priceOf(s.offeringId) : null, max = Math.min(left(s), (of as { perReservationLimit?: number } | undefined)?.perReservationLimit ?? 10);
    return `<div class="pc-orderrow" data-order-row="${e(s.offeringName)}"><b>${e(s.offeringName)}</b> <span>${p ? rupees(p) : 'Free'} · ${e(s.start)}–${e(s.end)} · ${left(s)} left</span>` + hidden(`lines.${i}.slot`, s.id) +
      `<label>How many <input name="lines.${i}.quantity" type="number" min="0" max="${max}" value="0" data-order-qty data-price="${p ?? 0}" aria-label="How many ${e(s.offeringName)}"></label>` +
      (of?.serviceClass === 'seva_linked' ? `<label>Seva ticket or booking number <input name="lines.${i}.entitlement" maxlength="64" autocomplete="off" spellcheck="false" aria-label="Seva ticket number for ${e(s.offeringName)}"></label>`
        : of?.serviceClass === 'complimentary' ? `<label>Concession order reference (Executive Officer) <input name="lines.${i}.entitlement" maxlength="64" autocomplete="off" spellcheck="false" aria-label="Concession reference for ${e(s.offeringName)}"></label>` : '') + `</div>`; }).join('');
  const pay = `<div class="pc-modes" role="radiogroup" aria-label="How they paid">${o.modes.filter(m => m !== 'online').map((m, i) => `<label><input type="radio" name="payment.mode" value="${e(m)}"${i === 0 ? ' checked' : ''}><span>${m === 'upi' ? 'UPI' : e(m[0]!.toUpperCase() + m.slice(1))}</span></label>`).join('')}</div>` +
    `<label class="pc-ref">Reference (UPI or card only)<input name="payment.reference" maxlength="64" spellcheck="false" autocomplete="off"></label>`;
  const body = live && (rows || q) ? finder + (rows ? '' : '<p class="pc-empty">No item matches that search.</p>') + (rows ? form('/v1/prasada/orders', 'order-issue', hidden('requestKey', key('ord')) + hidden('returnTo', 'order') + '<p class="pc-hint">Put a number against each item the devotee wants. Items left at 0 are not part of the order. One payment covers the whole order; every item still gets its own coupon.</p>' + rows + pay +
    '<p class="pc-hint">Retrying after a network error gives the same order, never two.</p>', 'Give the order').replace('<button type="submit">', '<button type="submit" class="pc-primary">') : '') : '<p class="pc-empty">Nothing can be given right now: no serving time is open with places left.</p>';
  return shell('Order of several items', templeName, strip('Order of several items', v, 'order', { canServe: o.canServe, canGive: true }) + (o.done ? doneBar(`Order ${o.done} given. Start the next one.`, couponsUrl) : '') + `<div class="pc-body">${col('Items and payment', body, 'pc-last')}</div>`);
}

// ---- Coupons list ----
const stateChip = (c: Coupon) => c.status === 'fulfilled' ? chip('Served', 'neutral') : c.status === 'partially_fulfilled' ? chip('Partly served', 'warn') : c.status === 'reserved' ? chip('Not served yet', 'warn')
  : c.status === 'cancelled' ? chip('Cancelled', 'danger') : c.status === 'awaiting_payment' ? chip('Awaiting online payment', 'warn') : chip('Payment expired', 'neutral');
export function couponsPage(v: PrasadaView, templeName: string, o: { canServe: boolean; canGive: boolean }) {
  const filter = `<form class="pc-find pc-inline" method="get" action="${couponsUrl}"><label>Day <input type="date" name="day" value="${e(v.date)}"></label><button type="submit" class="pc-check">Show</button></form>` +
    (o.canServe ? `<form class="pc-find pc-inline" method="get" action="${serveUrl}" role="search"><label>Find a coupon <input name="coupon" required maxlength="64" spellcheck="false" autocomplete="off" placeholder="PRS-2027/000002"></label><button type="submit" class="pc-check">Check coupon</button></form>` : '');
  const rows = table({ caption: 'Coupons', head: ['Coupon', 'Item', 'Window', 'Qty', 'Served', 'Amount', 'Status'], numeric: [3, 4, 5], attrs: 'data-coupons',
    rows: v.coupons.map(c => [`<a data-opens-drawer href="${e(couponUrl(c.id))}" data-coupon="${e(c.number)}">${e(c.number)}</a>`, e(c.offeringName), e(c.window), String(c.quantity), String(c.fulfilledQuantity), money(c.amountMinor), stateChip(c)]),
    empty: 'No coupons for this day.' });
  return shell('Coupons', templeName, strip('Coupons', v, 'coupons', o) + `<div class="pc-list">${filter}${rows}</div>`);
}

// ---- Count meals (Phase 6): an open sitting needs no coupon and no name, only how many were served. ----
export function countPage(v: PrasadaView, templeName: string, o: { done: string; canGive: boolean }) {
  const open = v.slots.filter(s => s.entry === 'open' && s.status === 'open' && v.date === v.today);
  const sitting = (s: PrasadaView['slots'][number]) => {
    const above = s.fulfilled > s.capacity;
    const one = (n: number) => form('/v1/prasada/headcount', 'headcount-' + n, hidden('slot', s.id) + hidden('count', String(n)) + hidden('requestKey', key('hc')) + hidden('returnTo', 'count'), '+' + n);
    return `<section class="pc-col" data-sitting="${e(s.id)}"><h2>${e(s.session ? s.session + ': ' : '')}${e(s.offeringName)}</h2><p>${e(s.start)}–${e(s.end)}${s.expectedDevotees ? ` · expecting ${s.expectedDevotees} people` : ''}</p>` +
      `<p class="pc-big" data-served="${s.fulfilled}">${s.fulfilled}<small> served · planned ${s.capacity}</small></p>${above ? `<p class="pc-why">More than planned. Tell the kitchen if more must be cooked.</p>` : ''}` +
      `<div class="pc-actions">${one(1)}${one(5)}${one(10)}${one(25)}</div>` +
      form('/v1/prasada/headcount', 'headcount-many', hidden('slot', s.id) + hidden('requestKey', key('hc')) + hidden('returnTo', 'count') + `<label>Another number <input name="count" type="number" min="1" max="5000" required></label>`, 'Add') + '</section>';
  };
  const body = strip('Count meals', v, 'count', { canServe: true, canGive: o.canGive }) + (o.done ? doneBar(`Counted ${o.done}.`, couponsUrl) : '') +
    (open.length ? `<div class="pc-cols">${open.map(sitting).join('')}</div>` : '<p class="pc-empty">No open sitting is being counted today. The administrator adds a serving time for a free meal, and it appears here.</p>');
  return shell('Count meals', templeName, body);
}
