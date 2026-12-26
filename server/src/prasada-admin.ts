// Prasada administrator pages (mockup approved 2026-12-19 21:07 IST, boards A1 to A3): Today, Items and prices, Serving times. Presentation only:
// every form posts to the same /v1/prasada and /v1/hospitality/rates endpoints with the same fields and the same permission checks as before.
import { drawer, escapeHtml } from './drawer.ts';
import { rupees } from './fund-policy.ts';
import { randomUUID } from 'node:crypto';
import { chip, table } from './layout.ts';
import type { Prasada } from './prasada.ts';
import { hospitalityRoles } from './hospitality-boards.ts';
import type { Crew } from './hospitality-boards.ts';
import { form, hidden, input, reason, select } from './hospitality-view.ts';
import { dayWords, peopleCards } from './work-board.ts';

const e = escapeHtml;
type PrasadaView = Awaited<ReturnType<Prasada['overview']>>;
// Local copy of prasadaUrl: hospitality-view imports this file, so its constants are not ready when this one loads.
const prasadaUrl = '/temple/prasada';
export const itemsUrl = prasadaUrl + '/setup', timesUrl = prasadaUrl + '/times';

const priceOf = (v: PrasadaView, id: string) => v.prices.find(p => p.offering === id)?.rate ?? null;
const pending = (v: PrasadaView, id: string) => v.rates.find(r => r.target === id && r.status === 'pending');
// Where an item stands: free or priced items are on the counter; a paid item without an approved price waits for approval or for a price.
function standing(v: PrasadaView, o: PrasadaView['offerings'][number]) {
  if (o.status !== 'active') return { chip: chip('Stopped', 'neutral'), price: o.charge === 'free' ? 'Free' : '' , waiting: false };
  if (o.charge === 'free') return { chip: chip('✓ On the counter', 'neutral'), price: 'Free', waiting: false };
  const r = priceOf(v, o.id), p = pending(v, o.id);
  if (r) return { chip: chip('✓ On the counter', 'neutral'), price: rupees(r.amountMinor), waiting: false };
  if (p) return { chip: chip('Waiting for the approver', 'warn'), price: rupees(p.amountMinor) + ' asked', waiting: true };
  return { chip: chip('Needs a price', 'warn'), price: 'No price yet', waiting: true };
}
const className = (o: PrasadaView['offerings'][number]) => ({ free_annadanam: 'Free Annadanam', sponsored_annadanam: 'Sponsored Annadanam', free_prasada: 'Free prasada', seva_linked: 'Seva-linked prasada', paid_prasada: 'Paid prasada', complimentary: 'Complimentary' } as Record<string, string>)[o.serviceClass ?? ''] ?? (o.kind === 'meal' ? 'Meal' : 'Prasada');
const slotChip = (s: PrasadaView['slots'][number]) => s.status === 'open' ? chip('Open', 'ok') : chip('✓ Closed', 'neutral');
const left = (s: PrasadaView['slots'][number]) => Math.max(0, s.capacity - s.allocated);
// A div, not a section: the page-tabs script turns sibling sections with headings into tabs.
const card = (title: string, body: string, attr = '') => `<div class="pa-card"${attr ? ' ' + attr : ''}><h2>${e(title)}</h2>${body}</div>`;
const btn = (label: string, href: string, primary = false) => `<a class="button${primary ? '' : ' btn-secondary'}" href="${e(href)}">${e(label)}</a>`;

// ---- Today ----
export function todayBoard(v: PrasadaView, crew: Crew) {
  const r = hospitalityRoles(crew.eoFinal, 'prasada');
  const today = v.date === v.today;
  const active = v.module.state === 'active';
  const first: string[] = [];
  const row = (title: string, text: string, action: string) => `<div class="pa-job"><div><b>${e(title)}</b><span>${e(text)}</span></div><div>${action}</div></div>`;
  for (const o of v.offerings.filter(x => x.status === 'active' && x.charge === 'paid')) {
    if (priceOf(v, o.id)) continue;
    const p = pending(v, o.id);
    first.push(p ? row(`${o.name} has no price yet`, `Asked ${rupees(p.amountMinor)} per ${o.unit}. The approver decides. Coupons for it wait until then.`, chip('Waiting for approval', 'warn'))
      : row(`${o.name} has no price yet`, 'Coupons for it cannot be given until a price is approved.', v.can.proposeRate ? btn('Ask for a price', itemsUrl, true) : ''));
  }
  if (active && !v.slots.length && v.offerings.some(o => o.status === 'active') && (v.can.configure || v.can.stock))
    first.push(row(`${today ? 'Today' : dayWords(v.date, v.today)} has no serving times`, 'Add when each item is given out and how many.', btn('Add serving times', timesUrl + '?day=' + v.date, true)));
  if (active && !v.offerings.some(o => o.status === 'active') && v.can.configure) first.push(row('Nothing is set up to serve', 'Add the first item, for example Anna dana lunch.', btn('Add an item', itemsUrl, true)));
  const doFirst = card('Do these first', first.length ? first.join('') : '<p class="pa-none">Nothing is waiting for you.</p>', 'data-pa="first"');

  const slots = table({ caption: 'Today at the counter', head: ['Item', 'Time', 'Given', 'Served', 'Left', 'Status'], numeric: [2, 3, 4],
    rows: v.slots.map(s => { const o = v.offerings.find(x => x.id === s.offeringId);
      return [`<b>${e(s.offeringName)}</b><br><small>${o?.charge === 'free' ? 'free' : e(standing(v, o!).price)} · ${e(o?.unit ?? '')}</small>`, e(s.start + '–' + s.end), String(s.allocated), String(s.fulfilled), `<span data-remaining="${left(s)}">${left(s)}</span>`, slotChip(s)]; }),
    attrs: 'data-today-slots', empty: 'Nothing is being served on this day yet.' });
  const counterCard = card(today ? 'Today at the counter' : 'At the counter on ' + dayWords(v.date, v.today), slots + `<p class="pa-actions">${v.can.configure || v.can.stock ? btn('Serving times', timesUrl + '?day=' + v.date) : ''}${btn('Coupons', prasadaUrl + '/coupons?day=' + v.date)}</p>`, 'data-pa="counter"');

  const items = table({ caption: 'Items and prices', head: ['Item', 'Price', 'Where it stands'], numeric: [1],
    rows: v.offerings.map(o => { const s = standing(v, o); return [`<b>${e(o.name)}</b>`, e(s.price), s.chip]; }), attrs: 'data-today-items', empty: 'No items yet.' });
  const itemsCard = card('Items and prices', items + `<p class="pa-actions">${btn('Items and prices', itemsUrl)}${v.can.configure ? btn('Add an item', itemsUrl + '#new-item', true) : ''}</p>`, 'data-pa="items"');

  const who = card('Who does what in prasada', `<p class="pa-lead">${v.can.configure ? 'You add items and serving times and ask for prices. ' : ''}The people below do the rest.</p>` +
    peopleCards('Kitchen', r.kitchen, crew.people, { skipYou: true }) + peopleCards('Counter', r.server, crew.people, { skipYou: true }) + peopleCards('Cashier (paid coupons)', r.issuer.filter(x => !r.server.includes(x)), crew.people, { skipYou: true }) +
    peopleCards('Who approves prices', r.rateApprover, crew.people, { skipYou: true }), 'data-pa="who"');
  const live = v.coupons.filter(c => c.status !== 'cancelled' && c.status !== 'expired');
  const tile = (label: string, value: string) => `<div class="pa-tile"><small>${e(label)}</small><b>${e(value)}</b></div>`;
  const tiles = `<div class="pa-tiles" data-pa="tiles">${tile('Coupons given', String(live.length))}${tile('Served', String(v.slots.reduce((a, x) => a + x.fulfilled, 0)))}${tile('Collected', rupees(live.reduce((a, c) => a + c.amountMinor, 0)))}</div>`;
  return `<div class="pa-page">${doFirst}<div class="pa-card" data-pa="numbers"><h2>${today ? 'Prasada and meals today' : 'Prasada and meals on ' + e(dayWords(v.date, v.today))}</h2>${tiles}</div><div class="pa-two">${counterCard}${itemsCard}</div>${who}</div>`;
}

// ---- Items and prices ----
export type OnlineGov = { personId: string; tariffRoute?: 'eo_final' | 'eo_then_dc'; changes: { id: string; kind: string; subject: string; status: string; proposedBy: string; reason: string; payload: Record<string, unknown>; effectiveFrom?: string; rejected?: { reason: string } }[]; can: { proposeMeal: boolean; eo: boolean; dc: boolean } };
export function itemsPage(v: PrasadaView, crew: Crew, templeName: string, chosen = '', gov: OnlineGov | null = null) {
  const r = hospitalityRoles(crew.eoFinal, 'prasada');
  const offerings = v.offerings.filter(o => o.status === 'active');
  const paid = offerings.filter(o => o.charge === 'paid').map(o => [o.id, o.name] as [string, string]);
  const unpriced = paid.filter(([id]) => !priceOf(v, id));
  const priceForm = v.can.proposeRate && paid.length ? card(chosen && paid.some(x => x[0] === chosen) ? `Price for ${paid.find(x => x[0] === chosen)![1]}` : unpriced.length ? `Set the price for ${unpriced.map(x => x[1]).join(', ')}` : 'Change a price',
    form('/v1/hospitality/rates', 'rate-propose', hidden('module', 'prasada') + select('target', 'Item', chosen && paid.some(x => x[0] === chosen) ? paid : unpriced.length ? unpriced : paid, chosen || undefined) + input('amount', 'Price for one (₹)', 'inputmode="decimal" required') +
      input('effectiveFrom', 'From (IST)', `type="date" required value="${e(v.today)}"`) + input('reason', 'Why this price', 'minlength="5" maxlength="250" required value="Price for the counter."'), 'Send price for approval') +
    '<p class="pa-lead">A different person approves the price. Until then coupons for it cannot be given.</p>' + peopleCards('Who approves it', r.rateApprover, crew.people, { skipYou: true }), 'data-pa="price" id="price"') : '';
  // Governed route (Phase 6 pilot, set by the District Commissioner): administrator proposes, Executive Officer reviews, District Commissioner approves, with a reference.
  const governed = gov?.tariffRoute === 'eo_then_dc';
  const tariffAsks = (gov?.changes ?? []).filter(c => c.kind === 'meal_tariff');
  const tariffDecide = (c: { id: string; status: string }) => ['approve', 'reject'].map(d => form('/v1/accommodation/governance/decide', 'tariff-' + d, hidden('change', c.id) + hidden('decision', d) + hidden('returnTo', 'prasada') +
    (d === 'approve' ? input('reference', c.status === 'eo_approved' ? 'Approval or departmental order reference' : 'Approval reference (optional)', `minlength="3" maxlength="60"${c.status === 'eo_approved' ? ' required' : ''}`) : '') +
    reason(d === 'approve' ? 'Why you approve' : 'Why you turn it down'), d === 'approve' ? 'Approve' : 'Turn down', d !== 'approve')).join('');
  const tariffRows = tariffAsks.filter(c => c.status === 'proposed' || c.status === 'eo_approved' || c.status === 'rejected').map(c => {
    const p = c.payload as { offeringName?: string; amountMinor?: number; reference?: string };
    const mine = c.proposedBy === gov?.personId;
    const act = c.status === 'proposed' && gov?.can.eo && !mine ? tariffDecide(c) : c.status === 'eo_approved' && gov?.can.dc && !mine ? tariffDecide(c) : c.status === 'rejected' ? '<small>Turned down. Ask again with the change needed.</small>' : '<small>Waiting for approval.</small>';
    return [`<b>${e(p.offeringName ?? '')}</b> ${rupees(Number(p.amountMinor ?? 0))} from ${e(c.effectiveFrom ?? '')}<br><small>Reference ${e(p.reference ?? '')}</small>`,
      c.status === 'proposed' ? chip('Waiting for the Executive Officer', 'warn') : c.status === 'eo_approved' ? chip('Waiting for the District Commissioner', 'warn') : chip('Turned down', 'danger'), act];
  });
  const governedForm = governed && gov?.can.proposeMeal && paid.length ? card('Ask for a price', form('/v1/accommodation/governance/propose', 'meal-tariff-ask', hidden('kind', 'meal_tariff') + hidden('returnTo', 'prasada') + hidden('requestKey', 'tariff-' + randomUUID()) +
    select('offering', 'Item', chosen && paid.some(x => x[0] === chosen) ? paid : paid, chosen || undefined) + input('amount', 'Price for one (₹)', 'inputmode="decimal" required') + input('effectiveFrom', 'From (IST)', `type="date" required value="${e(v.today)}"`) +
    input('reference', 'Approval or departmental order reference', 'minlength="3" maxlength="60" required') + input('reason', 'Why this price', 'minlength="5" maxlength="250" required'), 'Send price for approval') +
    '<p class="pa-lead">This temple approves prices in three steps: you ask, the Executive Officer reviews, the District Commissioner approves. A price already paid for keeps the price it was bought at.</p>', 'data-pa="governed-price" id="price"') : '';
  const governedList = governed && tariffRows.length ? card('Prices waiting', table({ caption: 'Prices in the three-step approval', head: ['Price', 'Where it stands', 'What you can do'], rows: tariffRows, attrs: 'data-tariff-asks', empty: '' }), 'data-pa="tariff-list"') : '';
  const routeAsk = (gov?.changes ?? []).find(c => c.kind === 'tariff_route' && (c.status === 'proposed' || c.status === 'eo_approved'));
  const routeNext = governed ? 'eo_final' : 'eo_then_dc';
  const routeCard = gov && (gov.can.eo || gov.can.dc) ? card('How prices are approved', `<p class="pa-lead" data-tariff-route="${e(gov.tariffRoute ?? 'eo_final')}">${governed ? 'Three steps: the administrator asks, the Executive Officer reviews, the District Commissioner approves, with a reference.' : 'Two steps: the administrator asks and the Executive Officer decides (the District Commissioner only above the limit).'}</p>` +
    (routeAsk ? `<p>${chip(routeAsk.status === 'proposed' ? 'Waiting for the Executive Officer' : 'Waiting for the District Commissioner', 'warn')} A change to ${(routeAsk.payload as { route?: string }).route === 'eo_then_dc' ? 'three steps' : 'two steps'}.</p>` +
      (routeAsk.status === 'eo_approved' && gov.can.dc ? tariffDecide(routeAsk) : routeAsk.status === 'proposed' && gov.can.eo && routeAsk.proposedBy !== gov.personId ? tariffDecide(routeAsk) : '')
      : gov.can.eo ? form('/v1/accommodation/governance/propose', 'tariff-route-ask', hidden('kind', 'tariff_route') + hidden('route', routeNext) + hidden('returnTo', 'prasada') + hidden('requestKey', 'route-' + randomUUID()) +
        input('reason', 'Why change it', 'minlength="5" maxlength="250" required'), routeNext === 'eo_then_dc' ? 'Ask for three-step price approval' : 'Ask to go back to two steps', true) : ''), 'data-pa="tariff-route"') : '';
  const all = table({ caption: 'All items', head: ['Item', 'Counted as', 'Given as', 'Most on one coupon', 'Price', 'Where it stands', 'Next step'], numeric: [3],
    rows: v.offerings.map(o => { const s = standing(v, o);
      const times = v.can.configure || v.can.stock ? `<a href="${e(timesUrl)}">Serving times</a>` : '';
      const next = o.status !== 'active' ? '' : o.charge === 'paid' && s.waiting && !pending(v, o.id) ? (v.can.proposeRate ? `<a href="${e(itemsUrl + '?item=' + o.id + '#price')}">Ask for a price</a>` : 'Waiting for a price')
        : o.charge === 'paid' && v.can.proposeRate ? `<a href="${e(itemsUrl + '?item=' + o.id + '#price')}">Change price</a>${times ? ' · ' + times : ''}` : times;
      return [`<b>${e(o.name)}</b>${o.nameKn ? `<br><span lang="kn">${e(o.nameKn)}</span>` : ''}<br><small>${e(o.code ?? '')}${o.packageSize ? ' · ' + e(o.packageSize) : ''}${o.dailyLimit ? ' · up to ' + o.dailyLimit + ' a day' : ''}</small>`, className(o), e(o.unit), String(o.perReservationLimit), e(s.price), s.chip, next]; }), attrs: 'data-items', empty: 'No items yet.' });
  const add = v.can.configure ? card('Add an item', form('/v1/prasada/offerings', 'offering-create', input('name', 'Name', 'required minlength="3" maxlength="80"') + select('kind', 'Kind', [['prasada', 'Prasada'], ['meal', 'Meal (anna dana)']]) +
    input('unit', 'Given as (packet, plate, cup…)', 'required minlength="2" maxlength="20"') + select('charge', 'Do devotees pay?', [['free', 'No, free'], ['paid', 'Yes (price approved before use)']]) +
    input('perReservationLimit', 'Most on one coupon', 'type="number" min="1" max="20" required value="2"') +
    input('nameKn', 'Name in Kannada (optional)', 'maxlength="80" lang="kn"') + input('packageSize', 'Pack size (optional, e.g. box of 4)', 'maxlength="40"') +
    input('dailyLimit', 'Most to make in a day, all serving times together (optional)', 'type="number" min="1"') +
    select('serviceClass', 'How is it counted?', [['', 'Automatic (free meal, free prasada or paid prasada)'], ['free_annadanam', 'Free Annadanam (free meal)'], ['sponsored_annadanam', 'Sponsored Annadanam (free meal paid for by donors)'],
      ['free_prasada', 'Free prasada'], ['seva_linked', 'Prasada that is part of a seva'], ['paid_prasada', 'Paid prasada (sold)'], ['complimentary', 'Priced item given free under an approved concession']], undefined, true) +
    '<label class="check"><input type="checkbox" name="labRequired" value="on"> A laboratory result must pass before a batch of this item is released</label>' +
    input('code', 'Short code: 2 to 24 letters, digits or dashes, no spaces (e.g. LADDU or ANNA-1)', 'required maxlength="24" pattern="[A-Za-z0-9][A-Za-z0-9\\-]{1,23}" title="2 to 24 letters, digits or dashes. No spaces." autocapitalize="characters" spellcheck="false" autocomplete="off"'), 'Add item'), 'data-pa="add" id="new-item"') : '';
  const shelf = (v.can.configure || v.can.decideRate) && offerings.length ? card('How long a batch stays good', `<p class="pa-lead">No shelf life is assumed. The administrator enters the figure from the item's own product or licence papers, and a different approver confirms it. Until then a batch is good only for its own serving time.</p>` +
    table({ caption: 'Shelf life', head: ['Item', 'Hours', 'Reference', 'Status'], numeric: [1], attrs: 'data-shelf-life', empty: 'No items.',
      rows: offerings.map(o => [`<b>${e(o.name)}</b>`, o.shelfLife ? String(o.shelfLife.hours) : '', e(o.shelfLife?.reference ?? ''), o.shelfLife ? chip(o.shelfLife.status === 'approved' ? 'Approved' : o.shelfLife.status === 'proposed' ? 'Waiting for the approver' : 'Not approved', o.shelfLife.status === 'approved' ? 'ok' : 'warn') : chip('None set', 'neutral')]) }) +
    (v.can.configure ? form('/v1/prasada/shelf-life', 'shelf-life-propose', select('offering', 'Item', offerings.map(o => [o.id, o.name])) + input('hours', 'Good for (hours after it is made)', 'type="number" min="1" required') +
      input('reference', 'Where the figure comes from (document or test)', 'minlength="5" maxlength="200" required'), 'Send for approval') : '') +
    (v.can.decideRate && offerings.some(o => o.shelfLife?.status === 'proposed') ? form('/v1/prasada/shelf-life/decide', 'shelf-life-decide', select('offering', 'Item', offerings.filter(o => o.shelfLife?.status === 'proposed').map(o => [o.id, `${o.name} (${o.shelfLife!.hours} h)`])) +
      select('decision', 'Decision', [['approve', 'Approve'], ['reject', 'Do not approve']]) + reason('Why'), 'Record the decision', true) : ''), 'data-pa="shelf-life"') : '';
  // Online sale of paid items: the administrator asks, the Executive Officer approves, the District Commissioner approves; the Executive Officer may pause at once.
  const mealAsks = (gov?.changes ?? []).filter(c => c.kind === 'online_meal');
  const decide = (id: string) => ['approve', 'reject'].map(d => form('/v1/accommodation/governance/decide', 'meal-online-' + d, hidden('change', id) + hidden('decision', d) + hidden('returnTo', 'prasada') + reason(d === 'approve' ? 'Why you approve' : 'Why you turn it down'), d === 'approve' ? 'Approve' : 'Turn down', d !== 'approve')).join('');
  const onlineRows = offerings.filter(o => o.charge === 'paid').map(o => {
    const open = mealAsks.find(c => c.subject === o.id && (c.status === 'proposed' || c.status === 'eo_approved'));
    const on = !!o.online?.enabled && !o.online.suspended, paused = !!o.online?.suspended;
    const state = open ? (open.status === 'proposed' ? chip('Waiting for the Executive Officer', 'warn') : chip('Waiting for the District Commissioner', 'warn')) : paused ? chip('Paused by the Executive Officer', 'warn') : on ? chip('Sold online', 'ok') : chip('Counter only', 'neutral');
    const ask = (enable: boolean, label: string) => form('/v1/accommodation/governance/propose', enable ? 'meal-online-ask' : 'meal-online-stop', hidden('kind', 'online_meal') + hidden('offering', o.id) + hidden('enable', String(enable)) + hidden('returnTo', 'prasada') + hidden('requestKey', 'meal-' + randomUUID()) +
      input('reason', enable ? 'Why sell it online' : 'Why stop selling it online', 'minlength="5" maxlength="250" required'), label, true);
    const actions = open ? (open.status === 'proposed' && gov?.can.eo && open.proposedBy !== gov.personId ? decide(open.id) : open.status === 'eo_approved' && gov?.can.dc && open.proposedBy !== gov.personId ? decide(open.id) : '<small>Waiting for approval.</small>')
      : on ? (gov?.can.eo ? form('/v1/prasada/online/suspend', 'meal-online-suspend', hidden('offering', o.id) + input('reason', 'Why pause it now', 'minlength="5" maxlength="250" required'), 'Pause at once', true) : '') + (gov?.can.proposeMeal ? ask(false, 'Ask to stop online') : '')
      : gov?.can.proposeMeal ? ask(true, paused ? 'Ask to sell again online' : 'Ask to sell online') : '';
    return [`<b>${e(o.name)}</b>`, state, actions];
  });
  const online = gov && (gov.can.proposeMeal || gov.can.eo || gov.can.dc) && onlineRows.length ? card('Selling paid items online', `<p class="pa-lead">A paid item is sold online only when the Executive Officer and then the District Commissioner have approved it, and the temple's Online Booking is open. The Executive Officer can pause it at once. Free meals and free prasada are never sold online.</p>` +
    table({ caption: 'Online sale', head: ['Item', 'Where it stands', 'What you can do'], rows: onlineRows, attrs: 'data-online-meals', empty: 'No paid items yet.' }), 'data-pa="online-meals"') : '';
  const body = `<div class="pa-page">${governed ? governedForm : priceForm}${governedList}${card('All items', all)}${routeCard}${online}${shelf}${add}</div>`;
  return drawer({ id: 'prasada-items-title', title: 'Items and prices', subtitle: 'Everything the counter gives out, and the one thing each needs next. ' + templeName, close: prasadaUrl, back: prasadaUrl, backLabel: 'Today', body });
}

// ---- Serving times ----
export type SponsorView = { today: string; slots: { id: string; offeringName: string; date: string; start: string; end: string; status: string; served: number }[];
  links: { id: string; slotId: string; offeringName: string; date: string; receiptNumber: string; amountMinor: number; donorKind: string; donorDisplay?: string; status: string; service: string; served: number; needsAttention: boolean; linkedBy: string }[];
  can: { link: boolean; review: boolean } };
// Sponsored Annadanam: the donation stays in Fund Collection; here the administrator says which serving it paid for and the Executive Officer reviews what was served.
function sponsorsCard(sp: SponsorView | null, crew: Crew) {
  if (!sp || (!sp.can.link && !sp.can.review)) return '';
  const open = sp.slots.filter(x => x.status === 'open');
  const label = (x: SponsorView['slots'][number]) => `${x.offeringName} ${x.date} ${x.start}–${x.end}`;
  const link = sp.can.link && open.length ? form('/v1/food/sponsor/link', 'sponsor-link', hidden('requestKey', 'spn-' + randomUUID()) + select('slot', 'Sponsored serving', open.map(x => [x.id, label(x)])) +
    input('receipt', 'Donation receipt number (Annadana fund)', 'required minlength="4" maxlength="64"') + input('reason', 'Note', 'minlength="5" maxlength="250" required value="Sponsor of this serving."'), 'Link the donation to this serving') : '';
  const later = sp.slots.filter(x => x.status === 'open');
  const rows = sp.links.map(l => {
    const who = l.donorKind === 'named' ? e(l.donorDisplay ?? 'Named sponsor') : 'Anonymous';
    const stateChip = l.status === 'reviewed' ? chip('Reviewed', 'ok') : l.status === 'moved' ? chip('Moved to another serving', 'neutral') : l.status === 'released' ? chip('Released', 'neutral')
      : l.needsAttention ? chip('Serving cancelled: move or release', 'danger') : l.service === 'ended' ? chip('Served: waiting for review', 'warn') : chip('Waiting for the serving', 'warn');
    const release = form('/v1/food/sponsor/release', 'sponsor-release', hidden('sponsorship', l.id) + reason('Why it is released'), 'Release', true);
    const act = sp.can.review && l.status === 'linked' ? (l.needsAttention
      ? form('/v1/food/sponsor/move', 'sponsor-move', hidden('sponsorship', l.id) + select('slot', 'Move to', later.filter(x => x.id !== l.slotId).map(x => [x.id, label(x)])) + reason('Why it moves'), 'Move to another serving', true) + release
      : (l.service === 'ended' ? form('/v1/food/sponsor/review', 'sponsor-review', hidden('slot', l.slotId) + reason('What you checked'), 'Record that it was served') : '') + release) : '';
    return [`${e(l.offeringName)}<br><small>${e(l.date)}</small>`, `${e(l.receiptNumber)}<br><small>${who} · ${rupees(l.amountMinor)}</small>`, String(l.served), stateChip, act];
  });
  return card('Sponsors', `<p class="pa-lead">A donation to the Annadana fund keeps its receipt and its income in Fund Collection. Here you only say which serving it paid for. One receipt is linked to one serving at a time.</p>${link}` +
    table({ caption: 'Sponsored servings', head: ['Serving', 'Donation', 'Meals served', 'Where it stands', 'What you can do'], numeric: [2], rows, attrs: 'data-sponsors', empty: 'No sponsored serving is linked yet.' }), 'data-pa="sponsors"');
}
export function timesPage(v: PrasadaView, crew: Crew, o: { slot: string; prev: string; next: string }, sponsors: SponsorView | null = null) {
  const offerings = v.offerings.filter(x => x.status === 'active');
  const chosen = v.slots.find(s => s.id === o.slot);
  const nav = `<p class="pa-actions"><span>Day</span><a class="button btn-secondary" href="${e(timesUrl + '?day=' + o.prev)}">‹ ${e(dayWords(o.prev, v.today))}</a><span class="pa-day">${e(dayWords(v.date, v.today))}</span><a class="button btn-secondary" href="${e(timesUrl + '?day=' + o.next)}">${e(dayWords(o.next, v.today))} ›</a></p>`;
  const rows = table({ caption: 'Serving times', head: ['Item', 'Time', 'Room for', 'Given', 'Served', 'Left', 'Status', ''], numeric: [2, 3, 4, 5],
    rows: v.slots.map(s => [`<b>${e(s.offeringName)}</b>`, e(s.start + '–' + s.end), String(s.capacity), String(s.allocated), String(s.fulfilled), String(left(s)), slotChip(s),
      v.can.stock || v.can.configure ? `<a href="${e(timesUrl + '?day=' + v.date + '&slot=' + s.id)}#change">${s.status === 'open' ? 'Change' : 'Reopen'}</a>` : '']), attrs: 'data-times', empty: 'No serving times on this day.' });
  const change = (v.can.stock || v.can.configure) && v.slots.length ? `<div class="pa-card pa-soft" id="change"><h2>${chosen ? `Change: ${e(chosen.offeringName)} ${e(chosen.start)}–${e(chosen.end)}` : 'Change how many can be served, or close a serving time'}</h2>` +
    form('/v1/prasada/stock', 'slot-stock', select('slot', 'Serving time', v.slots.map(s => [s.id, `${s.offeringName} ${s.start}–${s.end} (room for ${s.capacity}, ${s.allocated} given)`]), chosen?.id) +
      input('capacity', 'How many can be served (never below what is already given)', 'type="number" min="0"' + (chosen ? ` value="${chosen.capacity}"` : '')) +
      select('status', 'Serving time', [['open', 'Open'], ['closed', 'Closed (no new coupons)']], chosen?.status) + reason('Why'), 'Save') + '</div>' : '';
  const add = (v.can.configure || v.can.stock) && offerings.length ? card('Add a serving time', form('/v1/prasada/slots', 'slot-create', select('offering', 'Item', offerings.map(x => [x.id, x.name])) +
    input('date', 'Day (IST)', `type="date" required value="${e(v.date)}"`) + input('start', 'From', 'type="time" required') + input('end', 'Until', 'type="time" required') +
    input('capacity', 'How many can be served', 'type="number" min="1" required') + input('session', 'Meal (breakfast, lunch, dinner… optional)', 'maxlength="30"') +
    input('expectedDevotees', 'How many people you expect (optional)', 'type="number" min="1"') +
    select('entry', 'How people are let in', [['', 'Automatic (open for free meals, coupons otherwise)'], ['open', 'Open: count heads, no coupon needed'], ['token', 'Free token for each person'], ['coupon', 'Coupon for each person']], undefined, true), 'Add serving time'), 'data-pa="add-time"') : '';
  const closeSvc = v.can.configure && v.slots.some(s => s.status === 'open') ? card('Close a serving time and cancel its coupons', `<p class="pa-lead">Use this when the temple cannot give the food (kitchen fault, shortage, emergency). Every coupon not yet served is cancelled. Paid coupons are refunded in full; free coupons carry no money. This cannot be undone.</p>` +
    form('/v1/prasada/slots/close', 'slot-close', select('slot', 'Serving time', v.slots.filter(s => s.status === 'open').map(s => [s.id, `${s.offeringName} ${s.start}–${s.end} (${s.allocated} coupons)`])) +
      select('cause', 'Why', [['temple_non_supply', 'The temple cannot supply'], ['suspect_batch', 'The batch is suspect']]) + reason('What happened'), 'Close and cancel coupons', true), 'data-pa="close-service"') : '';
  const none = !offerings.length ? `<p class="pa-lead">Add an item first on <a href="${e(itemsUrl)}">Items and prices</a>.</p>` : '';
  return drawer({ id: 'prasada-times-title', title: 'Serving times', subtitle: 'When each item is given out, and how many. A closed time gives no new coupons.', close: prasadaUrl, back: prasadaUrl, backLabel: 'Today',
    body: `<div class="pa-page">${nav}${card(dayWords(v.date, v.today).replace(/^./, (c: string) => c.toUpperCase()), rows)}${change}${closeSvc}${sponsorsCard(sponsors, crew)}${add}${none}</div>` });
}
