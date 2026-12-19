// MA-1 (src/module-administrators.ts): the e-ticket administrator's Counters page. Three things only: create a counter, put a worker on it,
// and count the cash a worker hands over when the counter closes. No tills, opening cash, holds or device set-up on this path; a counter
// created here gets the built-in test printer outside production so the worker can sell straight away.
import { drawer, escapeHtml as e } from './drawer.ts';

export type CounterRow = { id: string; name: string; status: string; printers: { id: string; status: string }[] };
export type CounterWorker = { personId: string; name: string; role: string; station: string | null };
export type Handover = { id: string; number: string; counter: string; cashier: { personId: string }; status: string; canReceive: boolean;
  close?: { at: string; countedMinor?: number } };

const money = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const counterName = (name: string) => name.replace(/^syn-counter-0*(\d+)$/i, 'Counter $1');
const roleName = (role: string) => role === 'gate-verifier' ? 'Gate checker' : 'Counter worker';
const notes = [500, 200, 100, 50, 20, 10, 5, 2, 1];

function workerSelect(workers: CounterWorker[], name = 'person', required = true) {
  return `<label>Worker <select name="${name}"${required ? ' required' : ''}>${required ? '' : '<option value="">Nobody yet</option>'}` +
    workers.map(w => `<option value="${e(w.personId)}">${e(w.name)} · ${e(roleName(w.role))}${w.station ? ' (now at ' + e(counterName(w.station)) + ')' : ''}</option>`).join('') + '</select></label>';
}

export function countersPage(v: { temple: string; counters: CounterRow[]; workers: CounterWorker[]; handovers: Handover[]; canCreate: boolean; canAssign: boolean;
  nameOf: (personId: string) => string }) {
  const at = (id: string) => v.workers.filter(w => w.station === id);
  const waiting = v.handovers.filter(h => h.status === 'closing');
  const handovers = waiting.length ? '<section class="ma-card" data-handovers><h2>Cash to count</h2><p>A worker closed their counter. Count the cash they hand you. ' +
    'If your count matches theirs, the day is closed. If not, the EO looks at the difference.</p>' +
    waiting.map(h => `<article class="ma-card" data-handover="${e(h.id)}"><h3>${e(counterName(h.counter))} · ${e(v.nameOf(h.cashier.personId))}</h3>` +
      `<p>Closed ${h.close ? e(new Date(h.close.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })) + ' IST' : ''} · ${e(h.number)}</p>` +
      (h.canReceive ? `<form data-drawer-form data-form="handover-receive" action="/v1/ticketing/tills/receive" method="post"><input type="hidden" name="till" value="${e(h.id)}"><input type="hidden" name="returnTo" value="counters">` +
        `<fieldset class="denominations"><legend>Cash you counted, by note</legend>${notes.map(n => `<label>₹${n} × <input name="denominations.${n}" type="number" min="0" max="99999" value="0"></label>`).join('')}</fieldset>` +
        '<button type="submit">Confirm the count</button><p role="alert" data-form-error></p></form>' : '<p>Someone other than the worker counts this cash.</p>') + '</article>').join('') + '</section>' : '';
  const done = v.handovers.filter(h => h.status !== 'closing' && h.close);
  const today = done.length ? '<details class="path-more"><summary>Counters closed today</summary><ul>' + done.map(h => `<li>${e(counterName(h.counter))} · ${e(v.nameOf(h.cashier.personId))} · ` +
    `${h.close?.countedMinor !== undefined ? e(money(h.close.countedMinor)) : ''} · ${e(h.status === 'closed' ? 'Count matched' : h.status === 'handover_disputed' || h.status === 'variance_review' ? 'Difference with the EO' : h.status.replace(/_/g, ' '))}</li>`).join('') + '</ul></details>' : '';
  // Mockup F10 (approved 2026-12-19): one table of counters (worker now, printer) with "Give a worker" or "Move worker" opening the same
  // assign form on the row, and "Add a counter" as a card below.
  const rows = v.counters.map(c => {
    const people = at(c.id);
    const printer = c.printers.length ? c.printers.map(p => e(p.id.replace(/^syn-printer-0*(\d+)$/i, 'Printer $1'))).join(', ') : 'None';
    const assign = v.canAssign && v.workers.length && c.status === 'active' ? `<details class="et-row-form"><summary>${people.length ? 'Move worker' : 'Give a worker'}</summary>` +
      `<form data-drawer-form data-form="counter-assign" action="/v1/counters/assign" method="post"><input type="hidden" name="counter" value="${e(c.id)}">` +
      workerSelect(v.workers) + '<button type="submit">Put on this counter</button><p role="alert" data-form-error></p></form></details>' : '';
    return `<tr data-counter="${e(c.id)}"><td><strong>${e(counterName(c.name))}</strong>${c.status !== 'active' ? ' <small>(' + e(c.status) + ')</small>' : ''}</td>` +
      `<td>${people.length ? '<span class="sr-only">Worker: </span>' + people.map(p => e(p.name)).join(', ') : 'Nobody'}</td><td>${printer}</td><td>${assign}</td></tr>`;
  }).join('');
  const cards = v.counters.length ? `<table class="et-table" data-counters><caption class="sr-only">Counters</caption><thead><tr><th>Counter</th><th>Worker now</th><th>Printer</th><th></th></tr></thead><tbody>${rows}</tbody></table>`
    : '<p>No counters yet. Create the first one below.</p>';
  const create = v.canCreate ? '<section class="et-card" data-counter-create><h2>Add a counter</h2>' +
    '<form data-drawer-form data-form="counter-create" action="/v1/counters/create" method="post">' +
    '<label>Counter name <input name="name" required minlength="3" maxlength="60" placeholder="For example Counter 4"></label>' +
    (v.workers.length ? workerSelect(v.workers, 'person', false) : '') +
    '<button type="submit">Add the counter</button><p role="alert" data-form-error></p></form></section>' : '';
  const workerless = !v.workers.length ? '<p>No counter workers yet. Ask the EO to add a cashier on the Staff page, then put them on a counter here.</p>' : '';
  return drawer({ id: 'page-title', title: 'Counters and workers', subtitle: 'Each counter has one worker at a time. Moving a worker takes effect at their next sign-in.', close: '/temple',
    body: handovers + cards + workerless + `<div class="et-cols">${create}<section class="et-card"><h2>Printers and tickets</h2><p>Register a printer for a counter, or choose which tickets a counter sells.</p>` +
      '<p class="et-buttons"><a class="btn btn-secondary" href="/temple/devices">Counters and printers</a> <a class="btn btn-secondary" href="/temple/counter/tickets">What each counter sells</a></p></section></div>' + today });
}
