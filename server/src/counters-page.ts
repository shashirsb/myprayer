// MA-1 (src/module-administrators.ts) and CR-1 (mockup approved by Shashi 2026-12-19, https://claude.ai/artifact/GnXqWXRhuQEgMtBTKPiJJn):
// the E-ticket administrator's one Counters page. One row per counter (worker, what it sells, printer, what is happening now); Open shows a
// panel with everything about that counter: 1 who works here, 2 what it sells, 3 printer, 4 pause or remove. Every form posts to the same
// endpoints as before (/v1/counters/assign, /v1/devices/counters/offerings, /v1/devices/printers/assign, /v1/devices/status) plus the new
// /v1/devices/counters/remove; each rule is enforced there. Printers and gate phones keep their page (/temple/devices), shown as tabs here.
// The cash handed over when a worker closes a counter is still counted on this page (data-handovers).
import { drawer, escapeHtml as e } from './drawer.ts';
import type { makeDeviceAdmin } from './device-admin.ts';
import { allPrinters, gatesTab, gatesUrl, printersTab, printersUrl } from './printers-gates-page.ts';
import type { AgentStatus } from './printers-gates-page.ts';

type Overview = Awaited<ReturnType<ReturnType<typeof makeDeviceAdmin>['overview']>>;
type Counter = Overview['counters'][number];
export type CounterWorker = { personId: string; name: string; role: string; station: string | null };
export type Handover = { id: string; number: string; counter: string; cashier: { personId: string }; status: string; canReceive: boolean;
  close?: { at: string; countedMinor?: number } };

const money = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
// Seeded codes read as plain names: "syn-counter-01-special-darshan" is Counter 1, "syn-printer-02" is Printer 2 (also inside a longer name).
export const counterName = (name: string) => name.replace(/\b(?:syn-)?counter-0*(\d+)(?:-[a-z][a-z0-9-]*)?\b/gi, 'Counter $1');
const printerName = (name: string) => counterName(name.replace(/\b(?:syn-)?printer-0*(\d+)(?:-[a-z][a-z0-9-]*)?\b/gi, 'Printer $1'));
const roleName = (role: string) => role === 'gate-verifier' ? 'Gate checker' : role === 'cashier' ? 'Cashier' : 'Counter worker';
// One line per person stationed here, with every role they hold at this counter.
const grouped = (staff: { personId: string; role: string }[], nameOf: (id: string) => string) => [...staff.reduce((m, s) => m.set(s.personId, [...(m.get(s.personId) ?? []), s.role]), new Map<string, string[]>())]
  .map(([personId, roles]) => ({ personId, name: nameOf(personId), role: [...new Set(roles.map(roleName))].join(', ') }));
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
const notes = [500, 200, 100, 50, 20, 10, 5, 2, 1];
const chip = (text: string, tone: 'ok' | 'warn' | 'danger' | 'neutral' = 'neutral') => `<span class="chip chip-${tone}">${e(text)}</span>`;
const hidden = (name: string, value: string | number) => `<input type="hidden" name="${name}" value="${e(String(value))}">`;
const back = hidden('returnTo', 'counters');
const reason = (label: string, name = 'reason') => `<label class="ct-reason"><span class="sr-only">${e(label)}</span><input name="${name}" required minlength="5" maxlength="300" placeholder="${e(label)}" autocomplete="off"></label>`;
const form = (name: string, action: string, fields: string, button: string, extra = '') =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post"${extra}>${fields}<button type="submit">${button}</button><p role="alert" data-form-error></p></form>`;
const stationNames = (o: Overview) => Object.fromEntries(o.counters.map(c => [c.id, c.name]));
export const countersUrl = '/temple/counters';
const panelUrl = (id: string) => countersUrl + '?counter=' + encodeURIComponent(id);

function workerSelect(workers: CounterWorker[], name = 'person', required = true, stations: Record<string, string> = {}) {
  return `<label>Worker <select name="${name}"${required ? ' required' : ''}>${required ? '' : '<option value="">Nobody yet</option>'}` +
    workers.map(w => `<option value="${e(w.personId)}">${e(w.name)} · ${e(roleName(w.role))}${w.station ? ' (now at ' + e(counterName(stations[w.station] ?? w.station)) + ')' : ''}</option>`).join('') + '</select></label>';
}

function sells(o: Overview, c: Counter) {
  if (c.offeringIds == null) return 'All tickets';
  if (!c.offeringIds.length) return 'Nothing (sales stopped)';
  const names = c.offeringIds.map(id => o.catalogue?.find(i => i.id === id)?.name).filter(Boolean) as string[];
  return names.length ? names.join(', ') : c.offeringIds.length + ' ticket' + (c.offeringIds.length === 1 ? '' : 's');
}

// What is happening at the counter now: a sale waiting for payment first (it blocks Pause and Remove), then the counter's cash.
function now(c: Counter) {
  const n = c.now;
  if (c.status !== 'active') return chip('Paused', 'neutral') + (c.disabledReason ? `<small>“${e(c.disabledReason)}”</small>` : '');
  if (n?.waiting.count) return chip(n.waiting.count === 1 ? '1 sale waiting for payment' : n.waiting.count + ' sales waiting for payment', 'warn') +
    `<small>${e(money(n.waiting.totalMinor))}${n.waiting.since ? ' · since ' + e(time(n.waiting.since)) : ''}</small>`;
  const till = n?.till;
  if (till) return till.status === 'closing' ? chip('Closed, cash to count', 'warn') + '<small>' + e(till.number) + '</small>'
    : till.status === 'open' ? chip('Selling', 'neutral') + '<small>cash till open</small>'
    : till.status === 'float_disputed' ? chip('Starting cash not accepted', 'danger') : chip('Starting cash given', 'warn') + '<small>worker to count it</small>';
  // Say exactly what is missing, who sets it right, and where (first-time administrators and cashiers).
  if (!c.staff.length) return chip('Needs a cashier', 'warn') + '<small>Missing: a worker. The E-ticket administrator opens this counter and picks a cashier; a new person is added by the Executive Officer first.</small>';
  return c.printers.some(p => p.status === 'active') ? chip('Ready to start', 'ok') + '<small>The cashier can sell now.</small>'
    : chip('Needs a printer', 'warn') + '<small>Missing: a printer. The E-ticket administrator adds one on the Printers tab, then picks it when this counter is opened.</small>';
}

function printerCell(c: Counter) {
  const active = c.printers.filter(p => p.status === 'active');
  if (active.length) return active.map(p => `${e(printerName(p.name))} ${chip('✓ Ready', 'ok')}`).join('<br>');
  return c.printers.length ? `${e(printerName(c.printers[0].name))} ${chip('Paused', 'danger')}` : chip('No printer', 'danger');
}

// The panel: everything about one counter, in the order an administrator sets it up.
function panel(o: Overview, c: Counter, v: Page) {
  const people = grouped(c.staff, v.nameOf);
  const waiting = c.now?.waiting.count ?? 0;
  const head = `<header class="ct-panel-head"><h2 id="ct-panel-title">${e(counterName(c.name))}</h2><a class="btn btn-secondary" href="${countersUrl}" data-ct-close>Close ✕</a></header>` +
    `<p class="ct-meta">${e(c.id)} · ${c.status === 'active' ? 'Active' : 'Paused'}${waiting ? ' · ' + (waiting === 1 ? '1 sale waiting for payment' : waiting + ' sales waiting for payment') : ''}</p>`;
  // 1. Who works here
  const who = `<section class="ct-step" data-ct-step="worker"><h3>1. Who works here</h3>` +
    (people.length ? `<ul class="ct-people">${people.map(p => `<li><b>${e(p.name)}</b> <small>${e(p.role)}</small></li>`).join('')}</ul>` : '<p class="ct-none">Nobody works here yet.</p>') +
    (v.canAssign && v.workers.length && c.status === 'active' ? form('counter-assign', '/v1/counters/assign', hidden('counter', c.id) + back + workerSelect(v.workers, 'person', true, stationNames(o)), people.length ? 'Put on this counter' : 'Give this worker') : '') +
    '<p class="ct-note">Moving a worker takes effect at their next sign-in. Removing the counter (step 4) also takes its workers off it.</p></section>';
  // 2. What it sells (same rules as What each counter sells: a reason, and the counter's version)
  const selected = c.offeringIds;
  const mode = selected == null ? 'all' : selected.length ? 'selected' : 'paused';
  const radio = (value: string, label: string) => `<label class="ct-radio"><input type="radio" name="mode" value="${value}"${mode === value ? ' checked' : ''}> ${e(label)}</label>`;
  const what = `<section class="ct-step" data-ct-step="tickets"><h3>2. What it sells</h3>` + (o.canManage && o.catalogue ? form('counter-offerings', '/v1/devices/counters/offerings',
      hidden('counter', c.id) + hidden('version', c.version) + back +
      `<fieldset class="ct-modes"><legend class="sr-only">Tickets sold here</legend>${radio('all', 'All tickets, now and future')}${radio('selected', 'Only these tickets')}` +
      `<div class="ct-tickets">${o.catalogue.map(i => `<label><input type="checkbox" name="offerings[]" value="${e(i.id)}"${selected?.includes(i.id) ? ' checked' : ''}> ${e(i.name)} <small>${e(i.kind)}</small></label>`).join('') ||
        '<p>No tickets yet. Add a darshan or seva under Tickets and prices.</p>'}</div>${radio('paused', 'Nothing (stop sales here)')}</fieldset>` +
      reason('Why the change (at least 5 letters)'), 'Save tickets') : `<p>${e(sells(o, c))}</p>`) + '</section>';
  // 3. Printer
  const free = o.unassigned.filter(p => p.status === 'active');
  const printer = `<section class="ct-step" data-ct-step="printer"><h3>3. Printer</h3><p>${printerCell(c)}</p>` +
    (o.canManage && c.status === 'active' && free.length ? `<details class="ct-more"><summary>${c.printers.length ? 'Change printer' : 'Give a printer'}</summary>` +
      form('printer-assign', '/v1/devices/printers/assign', hidden('counter', c.id) + back +
        `<label>Printer <select name="printer" required>${free.map(p => `<option value="${e(p.id)}">${e(printerName(p.name))}</option>`).join('')}</select></label>` +
        reason('Why (at least 5 letters)'), 'Use this printer') + '</details>' : '') +
    `<p class="ct-note"><a href="/temple/devices#printers">Printers</a>: register a new printer, pair it, or pause it.</p></section>`;
  // 4. Pause or remove. The server refuses both while a sale waits; Remove also while cash or a worker is still here.
  const till = c.now?.till;
  const blockers = [
    waiting ? `<b>Not now: ${waiting === 1 ? 'a sale is' : waiting + ' sales are'} waiting for payment</b>${people.length ? e(people.map(p => p.name).join(', ')) + ' started ' : 'Started '}` +
      `${e(money(c.now!.waiting.totalMinor))}${c.now!.waiting.since ? ' at ' + e(time(c.now!.waiting.since)) : ''}. Ask them to finish or cancel it (Sell tickets › Pending sales), then try again.` : '',
  ].filter(Boolean);
  const removeNeeds = [
    till ? `The day's cash is not handed over yet (${e(till.number)}). <a href="/temple/counter/tills">Cash handover</a>` : '',
  ].filter(Boolean);
  // CR-1b: workers no longer block Remove; it takes them off this counter (they keep their role and can be put on another counter).
  const freeNote = people.length ? `<p class="ct-note" data-ct-release>Removing also takes ${e(people.map(p => p.name).join(', '))} off this counter. ` +
    `They keep their role; put them on another counter when needed.</p>` : '';
  const off = (blocked: boolean) => blocked ? ' disabled' : '';
  const toggle = c.status === 'active'
    ? `<div class="ct-box"><b>Pause</b><p class="ct-note">Stops selling here until you start it again. The worker sees “Counter paused”.</p>` +
      form('counter-disable', '/v1/devices/status', hidden('kind', 'counter') + hidden('id', c.id) + hidden('version', c.version) + hidden('status', 'disabled') + back +
        reason('Why (at least 5 letters)'), 'Pause counter').replace('<button type="submit">', `<button type="submit"${off(!!waiting)}>`) + '</div>'
    : `<div class="ct-box"><b>Paused</b><p class="ct-note">“${e(c.disabledReason ?? '')}”. Start it again when it is ready.</p>` +
      form('counter-enable', '/v1/devices/status', hidden('kind', 'counter') + hidden('id', c.id) + hidden('version', c.version) + hidden('status', 'active') + back +
        reason('Why (at least 5 letters)'), 'Start selling again') + '</div>';
  const remove = !o.canRemove ? '' : `<div class="ct-box" data-ct-remove><b>Remove</b><p class="ct-note">For a counter you no longer use. It leaves the lists for good; past sales and receipts keep its name. ` +
    `To undo, add a new counter.</p>${removeNeeds.length ? '' : freeNote}${removeNeeds.length ? `<ul class="ct-needs">${removeNeeds.map(n => `<li>${n}</li>`).join('')}</ul>` : ''}` +
    form('counter-remove', '/v1/devices/counters/remove', hidden('counter', c.id) + hidden('version', c.version) + back + reason('Why (at least 5 letters)'), 'Remove counter')
      .replace('<button type="submit">', `<button type="submit" class="btn-danger"${off(!!waiting || removeNeeds.length > 0)}>`) + '</div>';
  const end = o.canManage ? `<section class="ct-step" data-ct-step="pause"><h3>4. Pause or remove this counter</h3>` +
    (blockers.length ? `<div class="ct-warn" role="note">${blockers.join('')}</div>` : '') + toggle + remove + '</section>' : '';
  return `<div class="ct-shade" data-ct-shade><a href="${countersUrl}" tabindex="-1" aria-hidden="true"></a></div>` +
    `<aside class="ct-panel" role="dialog" aria-labelledby="ct-panel-title" data-counter-panel="${e(c.id)}">${head}${who}${what}${printer}${end}</aside>`;
}

type Page = { temple: string; overview: Overview; workers: CounterWorker[]; handovers: Handover[]; canCreate: boolean; canAssign: boolean;
  nameOf: (personId: string) => string; selected?: string | null; gatePhones?: number | null;
  // PR-1: the Printers and Gate phones tabs (src/printers-gates-page.ts).
  tab?: 'counters' | 'printers' | 'gates'; agents?: AgentStatus | null; gates?: Parameters<typeof gatesTab>[0]['gates'] | null; printer?: string | null; phone?: string | null; addPhone?: boolean };

export function countersPage(v: Page) {
  const o = v.overview;
  const counters = o.counters;
  const waiting = v.handovers.filter(h => h.status === 'closing');
  const handovers = waiting.length ? '<section class="ma-card" data-handovers><h2>Cash to count</h2><p>A worker closed their counter. Count the cash they hand you. ' +
    'If your count matches theirs, the day is closed. If not, the EO looks at the difference.</p>' +
    waiting.map(h => `<article class="ma-card" data-handover="${e(h.id)}"><h3>${e(counterName(stationNames(o)[h.counter] ?? h.counter))} · ${e(v.nameOf(h.cashier.personId))}</h3>` +
      `<p>Closed ${h.close ? e(time(h.close.at)) + ' IST' : ''} · ${e(h.number)}</p>` +
      (h.canReceive ? `<form data-drawer-form data-form="handover-receive" action="/v1/ticketing/tills/receive" method="post"><input type="hidden" name="till" value="${e(h.id)}"><input type="hidden" name="returnTo" value="counters">` +
        `<fieldset class="denominations"><legend>Cash you counted, by note</legend>${notes.map(n => `<label>₹${n} × <input name="denominations.${n}" type="number" min="0" max="99999" value="0"></label>`).join('')}</fieldset>` +
        '<button type="submit">Confirm the count</button><p role="alert" data-form-error></p></form>' : '<p>Someone other than the worker counts this cash.</p>') + '</article>').join('') + '</section>' : '';
  const done = v.handovers.filter(h => h.status !== 'closing' && h.close);
  const today = done.length ? '<details class="path-more"><summary>Counters closed today</summary><ul>' + done.map(h => `<li>${e(counterName(stationNames(o)[h.counter] ?? h.counter))} · ${e(v.nameOf(h.cashier.personId))} · ` +
    `${h.close?.countedMinor !== undefined ? e(money(h.close.countedMinor)) : ''} · ${e(h.status === 'closed' ? 'Count matched' : h.status === 'handover_disputed' || h.status === 'variance_review' ? 'Difference with the EO' : h.status.replace(/_/g, ' '))}</li>`).join('') + '</ul></details>' : '';
  const rows = counters.map(c => {
    const people = grouped(c.staff, v.nameOf);
    return `<tr data-counter="${e(c.id)}"${v.selected === c.id ? ' aria-current="true"' : ''}><td><strong>${e(counterName(c.name))}</strong><small>${e(c.id)}</small></td>` +
      `<td>${people.length ? '<span class="sr-only">Worker: </span>' + people.map(p => `${e(p.name)}<small>${e(p.role)}</small>`).join('') : '<b class="ct-nobody">Nobody</b><small>Give a worker</small>'}</td>` +
      `<td>${e(sells(o, c))}</td><td>${printerCell(c)}</td><td class="ct-now">${now(c)}</td>` +
      `<td><a class="btn btn-secondary" href="${panelUrl(c.id)}" data-counter-open>Open</a></td></tr>`;
  }).join('');
  const busy = counters.filter(c => c.now?.waiting.count).length, selling = counters.filter(c => c.now?.till?.status === 'open').length;
  const lead = `<p class="ct-lead">${counters.length} counter${counters.length === 1 ? '' : 's'}${selling ? ' · ' + selling + ' selling today' : ''}${busy ? ' · ' + busy + ' with a sale waiting for payment' : ''}. ` +
    'Open a counter to change its worker, tickets or printer, or to pause or remove it.</p>';
  const printers = allPrinters(o).length, tab = v.tab ?? 'counters';
  const cur = (t: string) => tab === t ? ' aria-current="page"' : '';
  const tabs = `<nav class="ct-tabs" aria-label="Counters, printers and gate phones"><a href="${countersUrl}"${cur('counters')}>Counters · ${counters.length}</a>` +
    `<a href="${printersUrl}"${cur('printers')}>Printers · ${printers}</a>${v.gatePhones == null ? '' : `<a href="${gatesUrl}"${cur('gates')}>Gate phones · ${v.gatePhones}</a>`}</nav>`;
  if (tab === 'printers' || (tab === 'gates' && v.gates)) {
    const body = tab === 'printers'
      ? (o.canRegister ? '<a class="btn btn-primary ct-add" href="#add-printer">+ Add a printer</a>' : '') + tabs + printersTab({ overview: o, agents: v.agents ?? null, nameOf: v.nameOf, selected: v.printer })
      : tabs + gatesTab({ gates: v.gates!, selected: v.phone, adding: v.addPhone, nameOf: v.nameOf });
    return drawer({ id: 'page-title', title: 'Counters', subtitle: tab === 'printers' ? 'Every printer: where it is, whether it is ready, and what is happening now.' : 'Phones at the gates that scan tickets, also offline.', close: '/temple',
      body: `<div class="ct-page" data-ct-page data-ct-tab="${tab}">${body}</div>` });
  }
  const table = counters.length ? `<table class="et-table ct-table" data-counters><caption class="sr-only">Counters</caption><thead><tr><th>Counter</th><th>Worker</th><th>Sells</th><th>Printer</th><th>Now</th><th><span class="sr-only">Open</span></th></tr></thead><tbody>${rows}</tbody></table>`
    : '<p>No counters yet. Add the first one below.</p>';
  const create = v.canCreate ? '<section class="et-card" id="add-counter" data-counter-create><h2>Add a counter</h2>' +
    '<form data-drawer-form data-form="counter-create" action="/v1/counters/create" method="post">' +
    '<label>Counter name <input name="name" required minlength="3" maxlength="60" placeholder="For example Counter 4"></label>' +
    (v.workers.length ? workerSelect(v.workers, 'person', false, stationNames(o)) : '') +
    '<button type="submit">Add the counter</button><p role="alert" data-form-error></p></form>' +
    // PR-1: the old Devices page's "Register counter" (an ID you choose) stays available here.
    '<details class="path-more"><summary>Choose the counter ID yourself</summary><form data-drawer-form data-form="counter-register" action="/v1/devices/counters" method="post">' +
    '<label>Counter ID <input type="text" name="id" pattern="[a-z0-9][a-z0-9\\-]{2,39}" required placeholder="for example counter-north"></label>' +
    '<label>Name <input type="text" name="name" minlength="3" maxlength="60" required></label><button type="submit">Register counter</button><p role="alert" data-form-error></p></form></details></section>' : '';
  const workerless = !v.workers.length && v.canAssign ? '<p>No counter workers yet. Ask the EO to add a cashier on the Staff page, then put them on a counter here.</p>' : '';
  const removed = o.removedCount ? `<p class="ct-note">${o.removedCount} removed counter${o.removedCount === 1 ? ' is' : 's are'} not shown; past sales and receipts keep ${o.removedCount === 1 ? 'its' : 'their'} name.</p>` : '';
  const chosen = v.selected ? counters.find(c => c.id === v.selected) : undefined;
  const missing = v.selected && !chosen ? '<p class="ct-warn" role="note"><b>That counter is not in the list.</b>It may have been removed. Choose another counter.</p>' : '';
  const add = v.canCreate ? '<a class="btn btn-primary ct-add" href="#add-counter">+ Add a counter</a>' : '';
  return drawer({ id: 'page-title', title: 'Counters', subtitle: 'Who works at each counter, what it sells, its printer, and what is happening now.', close: '/temple',
    body: `<div class="ct-page" data-ct-page data-ct-tab="counters">${add}${lead}${tabs}${missing}${handovers}${table}${removed}${workerless}${create}${today}${chosen ? panel(o, chosen, v) : ''}</div>` });
}
