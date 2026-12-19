// Right-drawer page for counter and printer administration (temple workspace, area "device").
import { drawer, escapeHtml } from './drawer.ts';
import type { makeDeviceAdmin } from './device-admin.ts';
import type { makeGateDevices } from './gate-devices.ts';

export const devicesUrl = '/temple/devices';
type Overview = Awaited<ReturnType<ReturnType<typeof makeDeviceAdmin>['overview']>>;
type GateOverview = Awaited<ReturnType<ReturnType<typeof makeGateDevices>['overview']>>;
const ist = (iso: string) => new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) + ' IST';
const hidden = (name: string, value: string | number) => `<input type="hidden" name="${name}" value="${escapeHtml(String(value))}">`;
const form = (action: string, name: string, fields: string, label: string) =>
  `<form data-drawer-form data-form="${name}" action="${action}" method="post">${fields}<button type="submit">${label}</button><p role="alert" data-form-error></p></form>`;
const reasonField = (label = 'Reason') => `<label>${label} <input type="text" name="reason" minlength="5" maxlength="300" required></label>`;
const state = (s: string, why?: string) => s === 'active' ? 'Active' : 'Disabled' + (why ? ' · ' + escapeHtml(why) : '');

type AgentStatus = { printerId: string; enrolledAt: string; enrolledBy: string; lastSeenAt?: string }[];
export function devicesDrawer(o: Overview, g: GateOverview | null = null, agents: AgentStatus | null = null, contacts:string[] = []) {
  // ESC/POS printers: their agent (enrolled or not, last seen) and, for device support, a one-time agent enrollment code.
  const agentOf = (p: { id: string; adapter?: string; dots?: number }) => {
    if (p.adapter !== 'escpos-agent') return ' · local test adapter';
    const a = agents?.find(x => x.printerId === p.id);
    return ` · ESC/POS ${p.dots ?? 576} dots via print agent · <span data-agent-status="${a ? 'enrolled' : 'none'}">${a ? `agent enrolled ${escapeHtml(ist(a.enrolledAt))}` +
      (a.lastSeenAt ? `, last seen ${escapeHtml(ist(a.lastSeenAt))}` : ', not seen yet') : 'no agent enrolled: printing fails before paper'}</span>` +
      (o.canRegister && agents ? `<details class="pair-guide"><summary>${a ? 'Check or replace connection' : 'Pair printer'}</summary>
        <ol><li>Turn on the printer and load paper.</li><li>On the counter computer, download the private pairing file below. It expires in 10 minutes.</li>
        <li>Use the reference print agent to check the printer and pair it. Refresh Devices to check the connection.</li></ol>
        ${a ? '<p>Pairing again disconnects the previous agent. Only continue when replacing it.</p>' : ''}
        <form data-agent-code-form><input type="hidden" name="printer" value="${escapeHtml(p.id)}"><button type="submit">${a ? 'Replace agent (new code)' : 'Create pairing file'}</button>` +
        '<output data-agent-code></output><p role="alert" data-form-error></p></form></details>' : '');
  };
  const active = o.counters.filter(c => c.status === 'active');
  // Disabling sits behind its own small disclosure, so its reason box is not mistaken for the assign form's; re-enabling stays in view.
  const toggle = (kind: 'counter' | 'printer', d: { id: string; status: string; version: number }) => !o.canManage ? '' : (d.status === 'active' ? (f: string) => `<details class="device-disable"><summary>Disable this ${kind}…</summary>${f}</details>` : (f: string) => f)(
    form('/v1/devices/status', `${kind}-${d.status === 'active' ? 'disable' : 'enable'}`, hidden('kind', kind) + hidden('id', d.id) + hidden('version', d.version) +
      hidden('status', d.status === 'active' ? 'disabled' : 'active') + reasonField(), d.status === 'active' ? `Disable ${kind}` : `Re-enable ${kind}`));
  const assign = (p: { id: string; status: string; version: number; counterId?: string }) => !o.canManage || p.status !== 'active' ? '' :
    form('/v1/devices/printers/assign', 'printer-assign', hidden('printer', p.id) + hidden('version', p.version) +
      `<label>${p.counterId ? 'Move to counter' : 'Assign to counter'} <select name="counter" required>${active.filter(c => c.id !== p.counterId)
        .map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${escapeHtml(c.id)})</option>`).join('')}</select></label>` + reasonField(), p.counterId ? 'Move printer' : 'Assign printer');
  const responsible = (i:number) => '<strong>'+['Registers devices · E-ticket administrator','Assigns printers · E-ticket administrator'][i]+'</strong> <small>'+escapeHtml(contacts[i] ?? '')+'</small>';
  const unassigned = o.unassigned.some(p=>p.status==='active');
  const assignments = (c: Overview['counters'][number]) => {
    const summary = ticketSummary(o,c);
    return '<p>Tickets · '+summary+'</p>'+(o.canManage && o.catalogue
      ? '<a href="'+ticketUrl(c.id)+'">Assign tickets</a>' : '<p>Ask '+responsible(1)+' to open Counter → Assign tickets.</p>');
  };
  // One line per counter or printer, shown collapsed: name, ID, state and what it needs; the forms sit inside (src/assets/staff/devices.js
  // keeps the ones you opened open after a save). attention: the item needs someone (tab badges count them, src/assets/staff/section-tabs.js).
  const chip = (text: string, tone: 'ok' | 'warn' | 'danger' | '' = '') => `<span class="chip${tone ? ' chip-' + tone : ''}">${escapeHtml(text)}</span>`;
  const item = (attrs: string, attention: boolean, open: boolean, head: string, body: string) =>
    `<details class="device-item" data-device-item data-attention="${attention}"${attrs}${open ? ' open' : ''}><summary>${head}</summary><div class="device-item-body">${body}</div></details>`;
  const title = (name: string, id: string) => `<span class="device-name"><strong>${escapeHtml(name)}</strong>${name === id ? '' : ` <small>${escapeHtml(id)}</small>`}</span>`;
  const statusChip = (s: string) => s === 'active' ? chip('Active', 'ok') : chip('Disabled', 'danger');
  const blocked = (c: Overview['counters'][number]) => c.status === 'active' && !c.printers.some(p => p.status === 'active');
  const counters = o.counters.map(c => item(` id="station-${escapeHtml(c.id)}" data-counter="${escapeHtml(c.id)}" data-counter-status="${c.status}"`, blocked(c) || c.status !== 'active', false,
    title(c.name, c.id) + statusChip(c.status) + (blocked(c) ? chip('No active printer', 'warn') : '') +
      `<span class="device-meta">${escapeHtml(c.printers.filter(p => p.status === 'active').map(p => p.name).join(', ') || 'No printer')} · Tickets: ${ticketSummary(o, c)}</span>`,
    (c.status !== 'active' ? `<p>${state(c.status, c.disabledReason)}</p>` : '') + assignments(c) +
    `<h4>Printers</h4>${c.printers.length ? `<ul class="device-printers">${c.printers.map(p => `<li>${escapeHtml(p.name)} · ${state(p.status, p.disabledReason)}</li>`).join('')}</ul>` +
      '<p><a href="#printers">Manage printers in the Printers tab</a></p>' : '<p data-no-printer>No printer assigned: cashiers here cannot print.</p>'}` +
    (blocked(c) ?
      '<div class="approval-next" data-print-setup><b>Printing is blocked</b>' +
      (!unassigned && !c.printers.length ? '<p>'+responsible(0)+' · Printers tab › Register a printer. For a simulation, select Local test printer (no device).</p>' : '') +
      '<p>'+responsible(1)+' · Printers tab › '+(unassigned || !c.printers.length ?
        'Not assigned to a counter. Select '+escapeHtml(c.id)+', enter the reason and choose Assign printer.' :
        'Check the printer for this counter and enable it when ready.')+'</p></div>' : '') +
    `<h4>Staff stationed here</h4>${c.staff.length ? `<ul data-staff>${c.staff.map(s => `<li>${escapeHtml(s.personId)} · ${escapeHtml(s.role)}</li>`).join('')}</ul>` : '<p data-no-staff>None. Staff reach a counter through their staff assignment.</p>'}` +
    toggle('counter', c))).join('');
  const counterName = new Map(o.counters.map(c => [c.id, c.name]));
  const printerItem = (p: Overview['unassigned'][number]) => {
    const waiting = !p.counterId && p.status === 'active';
    return item(` data-printer="${escapeHtml(p.id)}" data-printer-status="${p.status}" data-printer-counter="${escapeHtml(p.counterId ?? '')}"`, waiting || p.status !== 'active', waiting && o.canManage,
      title(p.name, p.id) + statusChip(p.status) + (waiting ? chip('Not assigned', 'warn') : '') +
        `<span class="device-meta">${p.counterId ? 'At ' + escapeHtml(counterName.get(p.counterId) ?? p.counterId) : 'No counter'}</span>`,
      `<p>${escapeHtml(p.id)}${agentOf(p as { id: string; adapter?: string; dots?: number })} · ${state(p.status, p.disabledReason)}</p>${assign(p)}${toggle('printer', p)}`);
  };
  const assigned = o.counters.flatMap(c => c.printers);
  const tabHead = (heading: string, lead: string, n: number) => `<div class="section-head"><h2>${heading}</h2><p>${lead}</p></div>` +
    (n > 1 ? '<p class="device-tools"><button type="button" class="link-button" data-device-expand="open">Expand all</button> <button type="button" class="link-button" data-device-expand="close">Collapse all</button></p>' : '');
  const create = (label: string, open: boolean, inner: string) => `<details class="device-new"${open ? ' open' : ''}><summary>+ ${label}</summary>${inner}</details>`;
  const counterTab = `<section class="section device-tab" id="counters" data-device-tab="counters">` + tabHead(`Counters (${o.counters.length})`, 'Where a cashier sells. Open a counter to see its printer, tickets and staff.', o.counters.length) +
    (o.canRegister ? create('Register a counter', !o.counters.length,
      form('/v1/devices/counters', 'counter-register', '<label>Counter ID <input type="text" name="id" pattern="[a-z0-9][a-z0-9\\-]{2,39}" required></label><label>Name <input type="text" name="name" minlength="3" maxlength="60" required></label>', 'Register counter')) : '') +
    (counters ? `<div class="device-list">${counters}</div>` : '<p class="device-empty">No counters registered.</p>') + '</section>';
  const printerTab = `<section class="section device-tab" id="printers" data-device-tab="printers">` + tabHead(`Printers (${assigned.length + o.unassigned.length})`, 'Each counter needs an active printer before its cashier can print tickets.', assigned.length + o.unassigned.length) +
    (o.canRegister ? create('Register a printer', !assigned.length && !o.unassigned.length,
      form('/v1/devices/printers', 'printer-register', '<label>Printer ID <input type="text" name="id" pattern="[a-z0-9][a-z0-9\\-]{2,39}" required></label><label>Name <input type="text" name="name" minlength="3" maxlength="60" required></label>' + (agents ? '<label>Adapter <select name="adapter"><option value="local-test">Local test printer (no device)</option><option value="escpos-agent">80 mm ESC/POS thermal printer via print agent</option></select></label>' +
        '<label>Head width (ESC/POS only) <select name="dots"><option value="576">576 dots (72 mm printable)</option><option value="512">512 dots (64 mm printable)</option></select></label>'
        : '<p>Local test printer · No physical printer needed. Open Test printer output after printing.</p>'), 'Register printer')) : '') +
    (o.unassigned.length ? `<div data-unassigned><h3>Not assigned to a counter (${o.unassigned.length})</h3><div class="device-list">${o.unassigned.map(printerItem).join('')}</div></div>` : '') +
    (assigned.length ? `${o.unassigned.length ? `<h3>At a counter (${assigned.length})</h3>` : ''}<div class="device-list">${assigned.map(printerItem).join('')}</div>` : '') +
    (!assigned.length && !o.unassigned.length ? '<p class="device-empty">No printers registered.</p>' : '') + '</section>';
  // Gate devices: browsers enrolled at one gate with their own key; they sign the offline scan batches they upload.
  const gateTab = !g ? '' : `<section class="section device-tab" id="gate-devices" data-device-tab="gates" data-gate-devices>` +
    tabHead(`Gate devices (${g.devices.length})`, 'Phones or tablets enrolled at a gate to scan tickets, also offline.', g.devices.length) +
    (g.canRegister ? create('Enroll a gate device', !g.devices.length,
      `<form data-gate-code-form><label>Gate <input name="gate" pattern="[A-Za-z0-9_\\-]{3,64}" required></label><label>Device name <input name="name" minlength="3" maxlength="60" required></label>` +
      `<button type="submit">Issue one-time enrollment code</button><output data-gate-code></output><p role="alert" data-form-error></p></form>` +
      '<p>The code is shown once and expires in 10 minutes. Gate staff at that gate enter it on the device to enroll it.</p>') : '') +
    (g.devices.length ? `<div class="device-list">${g.devices.map(d => item(` data-gate-device="${escapeHtml(d.id)}" data-gate-device-status="${d.status}"`, d.status !== 'active', false,
      title(d.name, d.name) + (d.status === 'active' ? chip('Active', 'ok') : chip('Revoked', 'danger')) + `<span class="device-meta">Gate ${escapeHtml(d.gate)}</span>`,
      `<p>${d.status === 'active' ? 'Active' : 'Revoked · ' + escapeHtml(d.revokedReason ?? '')} · enrolled ${escapeHtml(ist(d.enrolledAt))} · <span data-key-version="${d.keyVersion}">key v${d.keyVersion} ${escapeHtml(d.keyDigest)}</span>` +
      `${d.retiredKeys ? ` (${d.retiredKeys} retired, accepted for their earlier batches during the grace period)` : ''} · last batch ${d.lastBatchSeq}</p>` +
      (g.canManage && d.status === 'active' ? form('/v1/gate-devices/revoke', 'gate-device-revoke', hidden('device', d.id) + hidden('version', d.version) + reasonField(), 'Revoke device') : ''))).join('')}</div>`
      : '<p class="device-empty" data-no-gate-devices>No gate devices enrolled. Offline scans can only be confirmed from an enrolled device.</p>') +
    // Outstanding one-time codes (the code itself is never stored: the reference is a digest prefix). Either device role can cancel one.
    `<h3>Enrollment codes not used yet (${g.codes.length})</h3>` + (g.codes.length ? `<div class="device-list" data-enrollment-codes>${g.codes.map(c => item(` data-enrollment-code="${escapeHtml(c.ref)}"`, false, false,
      title(c.name, c.name) + chip('Code issued', 'warn') + `<span class="device-meta">Gate ${escapeHtml(c.gate)} · expires ${escapeHtml(ist(c.expiresAt))}</span>`,
      `<p>Issued by ${escapeHtml(c.createdBy)} · ref ${escapeHtml(c.ref)}</p>` + form('/v1/gate-devices/codes/cancel', 'gate-code-cancel', hidden('code', c.ref) + reasonField('Reason for cancelling'), 'Cancel code'))).join('')}</div>`
      : '<p data-no-enrollment-codes>None outstanding.</p>') + '</section>';
  const body = `<div data-devices data-can-register="${o.canRegister}" data-can-manage="${o.canManage}">${counterTab}${printerTab}${gateTab}</div>`;
  return drawer({ id: 'devices-title', title: 'Counters and printers', subtitle: 'Register, assign and disable for this temple; every change is audited', close: '/temple', body });
}

const ticketUrl = (id:string) => '/temple/counter/tickets?counter='+encodeURIComponent(id);
function ticketSummary(o:Overview,c:Overview['counters'][number]) {
  if (c.offeringIds == null) return 'All current and future tickets';
  if (!c.offeringIds.length) return 'Sales paused';
  const selected = c.offeringIds;
  if (selected.length === 1) return escapeHtml(o.catalogue?.find(i=>i.id===selected[0])?.name ?? '1 selected');
  return selected.length+' tickets selected';
}

export function ticketAssignments(o:Overview, id:string|null) {
  const c = o.counters.find(x=>x.id===id) ?? (!id && o.counters.length===1 ? o.counters[0] : undefined);
  const counterName = (name:string) => escapeHtml(name.replace(/^syn-counter-0*(\d+)$/i,'Counter $1'));
  const stations = o.counters.map(x=>'<a href="'+ticketUrl(x.id)+'"'+(c===x?' aria-current="page"':'')+'><strong>'+
    counterName(x.name)+'</strong><small>'+(x.id===x.name?'':escapeHtml(x.id))+(x.status==='disabled'?' · Disabled':'')+'</small><span>'+ticketSummary(o,x)+'</span></a>').join('');
  let editor = id ? '<p>That counter is unavailable. Choose another counter or ask the E-ticket administrator to check registration.</p>' :
    '<p>Select a counter to see and change its tickets.</p>';
  if (c) {
    const selected = c.offeringIds;
    editor = '<h3>'+counterName(c.name)+'</h3><p>Currently assigned · <strong>'+ticketSummary(o,c)+'</strong></p>'+
      (c.status==='disabled' || !c.printers.some(p=>p.status==='active') ?
        '<p>'+(c.status==='disabled'?'This counter is disabled. Changing its tickets will not enable sales.':'This counter has no active printer.')+
        ' <a href="/temple/devices#station-'+encodeURIComponent(c.id)+'">Check counter and printer</a></p>' :
        !c.staff.some(s=>s.role==='cashier') ? '<p>Ask the staff administrator to assign a cashier to this counter.</p>' : '')+
      (o.catalogue ? form('/v1/devices/counters/offerings','counter-offerings',hidden('counter',c.id)+hidden('version',c.version)+
        '<label>Tickets available here<select name="mode"><option value="all">All current and future tickets</option>'+
        '<option value="selected"'+(selected?.length?' selected':'')+'>Selected tickets only</option>'+
        '<option value="paused"'+(selected?.length===0?' selected':'')+'>Pause sales</option></select></label>'+
        '<fieldset'+(selected?.length?'':' hidden')+'><legend>Choose one or more tickets</legend>'+
        (o.catalogue.map(i=>'<label><input type="checkbox" name="offerings[]" value="'+escapeHtml(i.id)+'"'+
          (selected?.includes(i.id)?' checked':'')+'> '+escapeHtml(i.name)+' · '+escapeHtml(i.kind)+'</label>').join('') ||
          '<p>No tickets yet. Ask the catalogue team to add a darshan or seva.</p>')+
        '</fieldset><p>Only this counter changes. Refresh Sell tickets after saving. A ticket appears for sale only after approval, with a valid price and an open slot today. Paid tickets can still be printed.</p>'+
        reasonField('Reason for assignment (at least 5 characters)'), 'Save ticket assignments') : '<p>Ticket catalogue unavailable.</p>');
  }
  return drawer({id:'page-title',title:'Assign tickets',subtitle:'Counter',close:'/temple',body:stations ?
    '<p class="classic-ticket-tip">To sell just one ticket, choose a counter, select <strong>Selected tickets only</strong> and tick that ticket.</p>'+
    '<div class="station-tickets"><nav aria-label="Choose a counter">'+stations+'</nav><div data-ticket-assign>'+editor+'</div></div>' :
    '<p>Ask the E-ticket administrator to register a counter in E-tickets › Counters and printers.</p>'});
}
