// PR-1 (mockup approved by Shashi 2026-12-19, https://claude.ai/artifact/B1NqgeovM5Nke4dsL38Pas): the Printers and Gate phones tabs of the
// E-ticket administrator's Counters page (src/counters-page.ts), replacing the old Devices page (/temple/devices now opens these tabs).
// Every form posts to the same endpoints as before (/v1/devices/printers, /v1/devices/printers/assign, /v1/devices/status,
// /v1/devices/printers/agent-code via data-agent-code-form, /v1/gate-devices/codes via data-gate-code-form, /v1/gate-devices/revoke,
// /v1/gate-devices/codes/cancel) plus the new /v1/devices/printers/remove. Each rule is enforced there.
import { escapeHtml as e } from './drawer.ts';
import type { makeDeviceAdmin } from './device-admin.ts';
import type { makeGateDevices } from './gate-devices.ts';

type Overview = Awaited<ReturnType<ReturnType<typeof makeDeviceAdmin>['overview']>>;
type GateOverview = Awaited<ReturnType<ReturnType<typeof makeGateDevices>['overview']>>;
type Printer = Overview['unassigned'][number];
export type AgentStatus = { printerId: string; enrolledAt: string; enrolledBy: string; lastSeenAt?: string }[];

const pretty = (name: string) => name.replace(/\b(?:syn-)?printer-0*(\d+)(?:-[a-z][a-z0-9-]*)?\b/gi, 'Printer $1')
  .replace(/\b(?:syn-)?counter-0*(\d+)(?:-[a-z][a-z0-9-]*)?\b/gi, 'Counter $1');
const when = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
const pill = (text: string, tone: 'ok' | 'warn' | 'danger' | 'neutral' = 'neutral') => `<span class="chip chip-${tone}">${e(text)}</span>`;
const hidden = (name: string, value: string | number) => `<input type="hidden" name="${name}" value="${e(String(value))}">`;
const reason = (label = 'Why (at least 5 letters)') => `<label class="ct-reason"><span class="sr-only">${e(label)}</span><input name="reason" required minlength="5" maxlength="300" placeholder="${e(label)}" autocomplete="off"></label>`;
const form = (name: string, action: string, fields: string, button: string, buttonAttrs = '') =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit"${buttonAttrs}>${button}</button><p role="alert" data-form-error></p></form>`;
const base = '/temple/counters';
export const printersUrl = base + '?tab=printers', gatesUrl = base + '?tab=gates';
const shade = (url: string) => `<div class="ct-shade" data-ct-shade><a href="${url}" tabindex="-1" aria-hidden="true"></a></div>`;

export function allPrinters(o: Overview) {
  return [...o.counters.flatMap(c => c.printers), ...o.unassigned];
}

type PrinterView = { overview: Overview; agents: AgentStatus | null; nameOf: (id: string) => string; selected?: string | null };
export function printersTab(v: PrinterView) {
  const o = v.overview, list = allPrinters(o);
  const counterOf = new Map(o.counters.map(c => [c.id, c]));
  const kind = (p: Printer) => p.adapter === 'escpos-agent' ? 'Receipt printer' : 'Test printer';
  const status = (p: Printer) => p.status !== 'active' ? pill('Paused', 'neutral') + (p.disabledReason ? `<small>“${e(p.disabledReason)}”</small>` : '')
    : p.adapter === 'escpos-agent' && !v.agents?.some(a => a.printerId === p.id) ? pill('Not paired yet', 'warn') + '<span data-agent-status="none" hidden></span>'
    : pill('✓ Ready', 'ok') + (p.adapter === 'escpos-agent' ? '<span data-agent-status="enrolled" hidden></span>' : '');
  const at = (p: Printer) => {
    const c = p.counterId ? counterOf.get(p.counterId) : undefined;
    if (!c) return '<span class="ct-muted">Not at a counter</span>';
    const people = [...new Set(c.staff.map(s => v.nameOf(s.personId)))];
    return `${e(pretty(c.name))}${people.length ? `<small>${e(people.join(', '))}</small>` : ''}`;
  };
  const now = (p: Printer) => p.waiting ? pill(`${p.waiting} ticket${p.waiting === 1 ? '' : 's'} waiting to print`, 'warn') : '<span class="ct-muted">—</span>';
  const seen = new Map<string, number>(); for (const p of list) seen.set(pretty(p.name), (seen.get(pretty(p.name)) ?? 0) + 1);
  const label = (p: Printer) => pretty(p.name) + ((seen.get(pretty(p.name)) ?? 0) > 1 ? ' (' + p.id + ')' : '');
  const rows = list.map(p => `<tr data-printer="${e(p.id)}" data-printer-status="${p.status}" data-printer-counter="${e(p.counterId ?? '')}"${v.selected === p.id ? ' aria-current="true"' : ''}>` +
    `<td><strong>${e(label(p))}</strong><small>${e(p.id)}</small></td><td>${at(p)}</td><td>${kind(p)}</td><td>${status(p)}</td><td>${now(p)}</td>` +
    `<td><a class="btn btn-secondary" href="${printersUrl}&amp;printer=${encodeURIComponent(p.id)}" data-printer-open>Open</a></td></tr>`).join('');
  const atCounter = list.filter(p => p.counterId && counterOf.has(p.counterId)).length;
  const lead = `<p class="ct-lead">${list.length} printer${list.length === 1 ? '' : 's'} · ${atCounter} at a counter · ${list.length - atCounter} not at any counter. ` +
    'Open a printer to move it, pause it or remove it.</p>';
  const table = list.length ? `<table class="et-table ct-table" data-printers><caption class="sr-only">Printers</caption><thead><tr><th>Printer</th><th>At counter</th><th>Kind</th><th>Status</th><th>Now</th><th><span class="sr-only">Open</span></th></tr></thead><tbody>${rows}</tbody></table>`
    : '<p class="device-empty">No printers yet. Add the first one below.</p>';
  const add = o.canRegister ? '<section class="et-card" id="add-printer" data-printer-create><h2>Add a printer</h2>' +
    form('printer-register', '/v1/devices/printers', hidden('returnTo', 'printers') +
      '<label>Name <input type="text" name="name" minlength="3" maxlength="60" required placeholder="For example Counter 4 printer"></label>' +
      '<label>Printer ID <input type="text" name="id" pattern="[a-z0-9][a-z0-9\\-]{2,39}" required placeholder="for example counter-4-printer"><small>Small letters, numbers and dashes. It never changes.</small></label>' +
      (v.agents ? '<label>Kind <select name="adapter"><option value="local-test">Test printer (no device)</option><option value="escpos-agent">80 mm receipt printer (paired through the print agent)</option></select></label>' +
        '<label>Paper width (receipt printer only) <select name="dots"><option value="576">576 dots (72 mm printable)</option><option value="512">512 dots (64 mm printable)</option></select></label>'
        : '<p class="ct-note">Test printer: no device needed. Open Test printer output after printing.</p>'), 'Add the printer') + '</section>' : '';
  const removed = o.removedPrinters ? `<p class="ct-note">${o.removedPrinters} removed printer${o.removedPrinters === 1 ? ' is' : 's are'} not shown; tickets already printed keep ${o.removedPrinters === 1 ? 'its' : 'their'} name.</p>` : '';
  const chosen = v.selected ? list.find(p => p.id === v.selected) : undefined;
  const missing = v.selected && !chosen ? '<p class="ct-warn" role="note"><b>That printer is not in the list.</b>It may have been removed. Choose another printer.</p>' : '';
  return `${missing}${lead}${table}${removed}${add}${chosen ? printerPanel(v, chosen) : ''}`;
}

function printerPanel(v: PrinterView, p: Printer) {
  const o = v.overview, counter = p.counterId ? o.counters.find(c => c.id === p.counterId) : undefined;
  const people = counter ? [...new Set(counter.staff.map(s => v.nameOf(s.personId)))] : [];
  const back = hidden('returnTo', 'printers');
  const agent = v.agents?.find(a => a.printerId === p.id);
  const head = `<header class="ct-panel-head"><div><h2 id="ct-panel-title">${e(pretty(p.name))}</h2><p class="ct-sub">${e(p.id)} · ${p.adapter === 'escpos-agent' ? 'Receipt printer' : 'Test printer'} · ` +
    `${p.status === 'active' ? 'Ready' : 'Paused'} · ${counter ? 'at ' + e(pretty(counter.name)) : 'not at a counter'}</p></div><a class="btn btn-secondary" href="${printersUrl}" data-ct-close>Close ✕</a></header>`;
  const others = o.counters.filter(c => c.status === 'active' && c.id !== p.counterId);
  const move = `<section class="ct-step" data-ct-step="where"><h3>1. Which counter it prints for</h3>` +
    (!o.canManage ? '<p class="ct-note">Only the E-ticket administrator moves printers.</p>'
      : p.status !== 'active' ? '<p class="ct-note">Start the printer again before moving it.</p>'
      : others.length ? form('printer-assign', '/v1/devices/printers/assign', hidden('printer', p.id) + hidden('version', p.version) + back +
          `<label>Counter <select name="counter" required>${others.map(c => { const w = [...new Set(c.staff.map(s => v.nameOf(s.personId)))]; return `<option value="${e(c.id)}">${e(pretty(c.name))}${w.length ? ' (' + e(w.join(', ')) + ')' : ''}</option>`; }).join('')}</select></label>` +
          reason(), p.counterId ? 'Move printer' : 'Put on this counter') + '<p class="ct-note">A counter prints on its own printer. Moving one here takes over from the printer the counter has now.</p>'
      : '<p class="ct-note">No other counter is selling. Add a counter first.</p>') + '</section>';
  const pair = p.adapter === 'escpos-agent' ? `<section class="ct-step" data-ct-step="pair"><h3>Connection</h3><p class="ct-note">` +
    (agent ? `Paired ${e(when(agent.enrolledAt))}${agent.lastSeenAt ? ', last seen ' + e(when(agent.lastSeenAt)) : ', not seen yet'}.` : 'Not paired yet: printing fails before paper.') + '</p>' +
    (o.canRegister && v.agents ? `<details class="pair-guide"><summary>${agent ? 'Pair again (replaces the connection)' : 'Pair this printer'}</summary><ol><li>Turn on the printer and load paper.</li>` +
      '<li>On the counter computer, download the private pairing file below. It works for 10 minutes.</li><li>Use the print agent to check the printer and pair it. Reload this page to check.</li></ol>' +
      `<form data-agent-code-form>${hidden('printer', p.id)}<button type="submit">${agent ? 'New pairing file' : 'Create pairing file'}</button><output data-agent-code></output><p role="alert" data-form-error></p></form></details>` : '') + '</section>' : '';
  const waiting = p.waiting ?? 0;
  const warn = waiting ? `<div class="ct-warn" role="note"><b>Not now: ${waiting} ticket${waiting === 1 ? ' is' : 's are'} waiting to print</b>Let ${waiting === 1 ? 'it' : 'them'} print, or cancel ${waiting === 1 ? 'it' : 'them'}, then try again.</div>` : '';
  const toggle = p.status === 'active'
    ? `<div class="ct-box"><b>Pause</b><p class="ct-note">Stops printing on it until you start it again.</p>` +
      form('printer-disable', '/v1/devices/status', hidden('kind', 'printer') + hidden('id', p.id) + hidden('version', p.version) + hidden('status', 'disabled') + back + reason(), 'Pause printer') + '</div>'
    : `<div class="ct-box"><b>Paused</b><p class="ct-note">“${e(p.disabledReason ?? '')}”. Start it again when it is ready.</p>` +
      form('printer-enable', '/v1/devices/status', hidden('kind', 'printer') + hidden('id', p.id) + hidden('version', p.version) + hidden('status', 'active') + back + reason(), 'Start printing again') + '</div>';
  const remove = !o.canRemovePrinter ? '' : `<div class="ct-box" data-printer-remove><b>Remove</b><p class="ct-note">For a printer you no longer use. It leaves the lists for good; tickets already printed keep its name. To undo, add the printer again.</p>` +
    (counter && !waiting ? `<p class="ct-note" data-printer-leaves>${e(pretty(counter.name))} will have no printer after this${people.length ? ', so ' + e(people.join(', ')) + ' can’t print tickets' : ''} until you give it another one.</p>` : '') +
    form('printer-remove', '/v1/devices/printers/remove', hidden('printer', p.id) + hidden('version', p.version) + back + reason(), 'Remove printer', ` class="btn-danger"${waiting ? ' disabled' : ''}`) + '</div>';
  const end = o.canManage ? `<section class="ct-step" data-ct-step="pause"><h3>${p.adapter === 'escpos-agent' ? '3' : '2'}. Pause or remove this printer</h3>${warn}${toggle}${remove}</section>` : '';
  const steps = p.adapter === 'escpos-agent' ? move + pair.replace('<h3>Connection</h3>', '<h3>2. Connection</h3>') + end : move + end;
  return shade(printersUrl) + `<aside class="ct-panel" role="dialog" aria-labelledby="ct-panel-title" data-printer-panel="${e(p.id)}">${head}${steps}</aside>`;
}

type GateView = { gates: GateOverview; selected?: string | null; adding?: boolean; nameOf: (id: string) => string };
export function gatesTab(v: GateView) {
  const g = v.gates, back = hidden('returnTo', 'gates');
  const live = g.devices.filter(d => d.status === 'active');
  const addButton = g.canRegister ? `<a class="btn btn-primary ct-add" href="${gatesUrl}&amp;add=1" data-gate-add>+ Add a gate phone</a>` : '';
  const codes = g.codes.map(c => `<div class="ct-code" data-enrollment-code="${e(c.ref)}"><b>Code waiting: ${e(c.name)} · ${e(pretty(c.gate))}</b>` +
    `<span>Given by ${e(v.nameOf(c.createdBy))}, works until ${e(when(c.expiresAt))}.</span>` +
    form('gate-code-cancel', '/v1/gate-devices/codes/cancel', hidden('code', c.ref) + back + reason('Why cancel (at least 5 letters)'), 'Cancel code') + '</div>').join('');
  const empty = !g.devices.length ? `<section class="et-card" data-no-gate-devices><h2>No gate phones yet</h2><p>A gate phone scans tickets at the entrance, and keeps working when the internet drops. ` +
    'Scans made offline can only be confirmed from a phone added here.</p><ol class="ct-howto"><li><b>Add a gate phone</b><span>Choose the gate and give the phone a name, for example “Main gate phone 1”.</span></li>' +
    '<li><b>Read out the code</b><span>You get a one-time code. It works for 10 minutes.</span></li><li><b>Type it on the phone</b><span>The gate checker opens the Gate page on the phone and types the code.</span></li></ol>' +
    (g.canRegister ? `<p><a class="btn btn-primary" href="${gatesUrl}&amp;add=1">+ Add a gate phone</a></p>` : '') + '</section>' : '';
  const rows = g.devices.map(d => `<tr data-gate-device="${e(d.id)}" data-gate-device-status="${d.status}" data-key-version="${d.keyVersion}"${v.selected === d.id ? ' aria-current="true"' : ''}><td><strong>${e(d.name)}</strong></td><td>${e(pretty(d.gate))}</td>` +
    `<td>${d.status === 'active' ? pill('✓ Working', 'ok') : pill('Removed', 'neutral') + (d.revokedReason ? `<small>“${e(d.revokedReason)}”</small>` : '')}</td>` +
    `<td>${d.lastBatchSeq ? 'Scans sent<small>batch ' + d.lastBatchSeq + '</small>' : '<span class="ct-muted">No scans sent yet</span>'}</td><td>${e(when(d.enrolledAt))}<small>${e(v.nameOf(d.enrolledBy))}</small></td>` +
    `<td><a class="btn btn-secondary" href="${gatesUrl}&amp;phone=${encodeURIComponent(d.id)}" data-gate-open>Open</a></td></tr>`).join('');
  const table = g.devices.length ? `<p class="ct-lead">${live.length} working gate phone${live.length === 1 ? '' : 's'}${g.devices.length > live.length ? ' · ' + (g.devices.length - live.length) + ' removed' : ''}. Open a phone to remove it.</p>` +
    `<table class="et-table ct-table" data-gate-devices><caption class="sr-only">Gate phones</caption><thead><tr><th>Phone</th><th>Gate</th><th>Status</th><th>Last used</th><th>Added</th><th><span class="sr-only">Open</span></th></tr></thead><tbody>${rows}</tbody></table>` : '';
  const chosen = v.selected ? g.devices.find(d => d.id === v.selected) : undefined;
  return `${addButton}${codes}${empty}${table}${v.adding && g.canRegister ? addPanel(g) : chosen ? phonePanel(g, chosen) : ''}`;
}

function addPanel(g: GateOverview) {
  const gates = [...new Set([...g.devices.map(d => d.gate), ...g.codes.map(c => c.gate)])].sort();
  return shade(gatesUrl) + `<aside class="ct-panel" role="dialog" aria-labelledby="ct-panel-title" data-gate-add-panel><header class="ct-panel-head"><div><h2 id="ct-panel-title">Add a gate phone</h2>` +
    `<p class="ct-sub">You get a one-time code to type on the phone.</p></div><a class="btn btn-secondary" href="${gatesUrl}" data-ct-close>Close ✕</a></header>` +
    `<form data-gate-code-form class="ct-gate-form"><label>Gate <input name="gate" list="ct-gates" pattern="[A-Za-z0-9_\\-]{3,64}" required placeholder="for example main-gate"${gates[0] ? ` value="${e(gates[0])}"` : ''}><small>Pick a gate or type a new one (letters, numbers and dashes).</small></label>` +
    `<datalist id="ct-gates">${gates.map(x => `<option value="${e(x)}">${e(pretty(x))}</option>`).join('')}</datalist>` +
    '<label>Phone name <input name="name" minlength="3" maxlength="60" required placeholder="for example Main gate phone 2"></label>' +
    '<button type="submit">Get the code</button><output class="ct-gate-code" data-gate-code></output><p role="alert" data-form-error></p></form>' +
    '<p class="ct-note">The code is shown once and works for 10 minutes. On the phone, the gate checker opens the Gate page and types it.</p></aside>';
}

function phonePanel(g: GateOverview, d: GateOverview['devices'][number]) {
  const head = `<header class="ct-panel-head"><div><h2 id="ct-panel-title">${e(d.name)}</h2><p class="ct-sub">${e(pretty(d.gate))} · ${d.status === 'active' ? 'Working' : 'Removed'} · ` +
    `added ${e(when(d.enrolledAt))}</p></div><a class="btn btn-secondary" href="${gatesUrl}" data-ct-close>Close ✕</a></header>`;
  const facts = `<section class="ct-step"><h3>About this phone</h3><p class="ct-note">Scan batches sent: ${d.lastBatchSeq}. Key version ${d.keyVersion}` +
    `${d.retiredKeys ? ` (${d.retiredKeys} older key${d.retiredKeys === 1 ? '' : 's'} still accepted for earlier scans)` : ''}. The phone changes its own key; nothing to do here.</p></section>`;
  const remove = d.status !== 'active' ? `<section class="ct-step"><h3>Removed</h3><p class="ct-note">“${e(d.revokedReason ?? '')}”. To use it again, add it again.</p></section>`
    : g.canManage ? `<section class="ct-step" data-ct-step="pause"><h3>Remove this phone</h3><div class="ct-box"><b>Remove</b><p class="ct-note">For a lost or retired phone. It stops working at once. To use it again, add it again.</p>` +
      form('gate-device-revoke', '/v1/gate-devices/revoke', hidden('device', d.id) + hidden('version', d.version) + hidden('returnTo', 'gates') + reason(), 'Remove phone', ' class="btn-danger"') + '</div></section>' : '';
  return shade(gatesUrl) + `<aside class="ct-panel" role="dialog" aria-labelledby="ct-panel-title" data-gate-panel="${e(d.id)}">${head}${facts}${remove}</aside>`;
}
