// The E-ticket administrator's Today page (mockup F01, approved 2026-12-19): a greeting, a warning when nothing can be sold today, the
// counters with their worker, the tickets with their price and next open day, and who does what. Read-only: every action is a link to the
// page that already does it, so nothing here decides or changes anything.
import { escapeHtml as e } from './drawer.ts';

export type TodayTicket = { id: string; name: string; price?: number; asked?: number; nextDay?: string; onSale: boolean; review: string };
export type TodayCounter = { name: string; workers: string[]; printers: number };
export type EticketToday = { first?: string; date: string; tickets: TodayTicket[]; counters: TodayCounter[]; openToday: boolean; eo?: string; dc?: string };

const money = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const dayWords = (date: string) => new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const shortDay = (date: string) => new Date(date + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const counterName = (name: string) => name.replace(/^syn-counter-0*(\d+).*$/i, 'Counter $1');
const greeting = (hour: number) => hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

export function eticketTodayPage(v: EticketToday, hour: number) {
  const head = `<header class="et-today-head"><div><p class="et-eyebrow">${e(dayWords(v.date))}</p><h1 id="page-title" tabindex="-1">${e(greeting(hour))}${v.first ? ', ' + e(v.first) : ''}</h1>` +
    '<p class="et-lead">You look after e-tickets. Start with the first job on the left; each one opens on its own page.</p></div>' +
    '<img class="et-today-art" src="/staff/art/ticket-2" alt="" loading="eager" decoding="async"></header>';
  const warn = !v.openToday ? `<p class="et-alert" role="status"><strong>Nothing can be sold today.</strong> No day is open for ${e(shortDay(v.date))}. Add the days first, then the counters can sell.</p>` : '';
  const counters = `<section class="et-card" data-today-counters><h2>Today at the counters</h2>` + (v.counters.length
    ? `<table class="et-table"><thead><tr><th>Counter</th><th>Worker</th><th>Printer</th></tr></thead><tbody>${v.counters.map(c =>
        `<tr><td><strong>${e(counterName(c.name))}</strong></td><td>${c.workers.length ? e(c.workers.join(', ')) : 'Nobody'}</td><td>${c.printers ? 'Ready' : 'None'}</td></tr>`).join('')}</tbody></table>`
    : '<p>No counters yet.</p>') +
    '<p class="et-buttons"><a class="btn btn-secondary" href="/temple/counters">Counters and workers</a> <a class="btn btn-secondary" href="/temple/counter/tills">Cash handover</a></p></section>';
  const stands = (t: TodayTicket) => t.price === undefined ? (t.asked !== undefined ? 'Price first' : 'Ask for a price') : t.nextDay ? shortDay(t.nextDay) : 'None, add days';
  const tickets = `<section class="et-card" data-today-tickets><h2>Tickets on sale</h2>` + (v.tickets.length
    ? `<table class="et-table"><thead><tr><th>Ticket</th><th>Price</th><th>Next day open</th></tr></thead><tbody>${v.tickets.map(t =>
        `<tr><td><a href="/temple/catalogue/items/${encodeURIComponent(t.id)}"><strong>${e(t.name)}</strong></a></td>` +
        `<td>${t.price !== undefined ? money(t.price) : t.asked !== undefined ? money(t.asked) + ', waiting for approval' : 'None'}</td><td>${e(stands(t))}</td></tr>`).join('')}</tbody></table>`
    : '<p>No darshan or seva yet.</p>') +
    '<p class="et-buttons"><a class="btn" href="/temple/catalogue">Add days</a> <a class="btn btn-secondary" href="/temple/catalogue">Tickets and prices</a></p></section>';
  const who = '<section class="et-card"><h2>Who does what in e-tickets</h2><p>You set up tickets, days, counters and printers, and decide reprints and gate exceptions. ' +
    `<strong>${e(v.eo ?? 'The Executive Officer')}${v.eo ? ' (EO)' : ''}</strong> approves prices, rules and refunds. ` +
    `<strong>${e(v.dc ?? 'The District Commissioner')}${v.dc ? ' (District Commissioner)' : ''}</strong> approves opening or closing e-tickets.</p>` +
    '<p class="et-buttons"><a class="btn btn-secondary" href="/temple?desk=guides">How it works</a> <button type="button" class="btn-secondary" data-org-chart>Org chart</button></p></section>';
  return `<div class="et-today" data-et-page data-eticket-today>${head}${warn}<div class="et-cols">${counters}${tickets}</div>${who}</div>`;
}
