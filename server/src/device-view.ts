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
  const toggle = (kind: 'counter' | 'printer', d: { id: string; status: string; version: number }) => !o.canManage ? '' :
    form('/v1/devices/status', `${kind}-${d.status === 'active' ? 'disable' : 'enable'}`, hidden('kind', kind) + hidden('id', d.id) + hidden('version', d.version) +
      hidden('status', d.status === 'active' ? 'disabled' : 'active') + reasonField(), d.status === 'active' ? `Disable ${kind}` : `Re-enable ${kind}`);
  const assign = (p: { id: string; status: string; version: number; counterId?: string }) => !o.canManage || p.status !== 'active' ? '' :
    form('/v1/devices/printers/assign', 'printer-assign', hidden('printer', p.id) + hidden('version', p.version) +
      `<label>${p.counterId ? 'Move to counter' : 'Assign to counter'} <select name="counter" required>${active.filter(c => c.id !== p.counterId)
        .map(c => `<option value="${escapeHtml(c.id)}">${escapeHtml(c.name)} (${escapeHtml(c.id)})</option>`).join('')}</select></label>` + reasonField(), p.counterId ? 'Move printer' : 'Assign printer');
  const printer = (p: Overview['unassigned'][number]) => `<li data-printer="${escapeHtml(p.id)}" data-printer-status="${p.status}" data-printer-counter="${escapeHtml(p.counterId ?? '')}">` +
    `<strong>${escapeHtml(p.name)}</strong> (${escapeHtml(p.id)})${agentOf(p as { id: string; adapter?: string; dots?: number })} · ${state(p.status, p.disabledReason)}${assign(p)}${toggle('printer', p)}</li>`;
  const responsible = (i:number) => '<strong>'+['Registers devices · Ticketing Supervisor','Assigns printers · Ticketing Supervisor'][i]+'</strong> <small>'+escapeHtml(contacts[i] ?? '')+'</small>';
  const unassigned = o.unassigned.some(p=>p.status==='active');
  const assignments = (c: Overview['counters'][number]) => {
    const summary = ticketSummary(o,c);
    return '<p>Tickets · '+summary+'</p>'+(o.canManage && o.catalogue
      ? '<a href="'+ticketUrl(c.id)+'">Assign tickets</a>' : '<p>Ask '+responsible(1)+' to open Counter → Assign tickets.</p>');
  };
  const counters = o.counters.map(c => `<section class="device-counter" id="station-${escapeHtml(c.id)}" data-counter="${escapeHtml(c.id)}" data-counter-status="${c.status}">` +
    `<h3>${escapeHtml(c.name)} <small>(${escapeHtml(c.id)})</small></h3><p>${state(c.status, c.disabledReason)}</p>` +
    assignments(c) + `<h4>Printers</h4>${c.printers.length ? `<ul>${c.printers.map(printer).join('')}</ul>` : '<p data-no-printer>No printer assigned: cashiers here cannot print.</p>'}` +
    (!c.printers.some(p=>p.status==='active') && c.status==='active' ?
      '<div class="approval-next" data-print-setup><b>Printing is blocked</b>' +
      (!unassigned && !c.printers.length ? '<p>'+responsible(0)+' · Services › Devices › Register › Register printer. For a simulation, select Local test printer (no device).</p>' : '') +
      '<p>'+responsible(1)+' · Services › Devices › '+(unassigned || !c.printers.length ?
        'Printers not assigned to a counter. Select '+escapeHtml(c.id)+', enter the reason and choose Assign printer.' :
        'Counters. Check the assigned printer and enable it when ready.')+'</p></div>' : '') +
    `<h4>Staff stationed here</h4>${c.staff.length ? `<ul data-staff>${c.staff.map(s => `<li>${escapeHtml(s.personId)} · ${escapeHtml(s.role)}</li>`).join('')}</ul>` : '<p data-no-staff>None. Staff reach a counter through their staff assignment.</p>'}` +
    `${toggle('counter', c)}</section>`).join('');
  const register = !o.canRegister ? '' : `<section data-device-register><h3>Register</h3>` +
    form('/v1/devices/counters', 'counter-register', '<label>Counter ID <input type="text" name="id" pattern="[a-z0-9][a-z0-9-]{2,39}" required></label><label>Name <input type="text" name="name" minlength="3" maxlength="60" required></label>', 'Register counter') +
    form('/v1/devices/printers', 'printer-register', '<label>Printer ID <input type="text" name="id" pattern="[a-z0-9][a-z0-9-]{2,39}" required></label><label>Name <input type="text" name="name" minlength="3" maxlength="60" required></label>' + (agents ? '<label>Adapter <select name="adapter"><option value="local-test">Local test printer (no device)</option><option value="escpos-agent">80 mm ESC/POS thermal printer via print agent</option></select></label>' +
      '<label>Head width (ESC/POS only) <select name="dots"><option value="576">576 dots (72 mm printable)</option><option value="512">512 dots (64 mm printable)</option></select></label>'
      : '<p>Local test printer · No physical printer needed. Open Test printer output after printing.</p>'), 'Register printer') + '</section>';
  // Gate devices: browsers enrolled at one gate with their own key; they sign the offline scan batches they upload.
  const gates = g ? `<section data-gate-devices><h3>Gate devices</h3>` +
    (g.devices.length ? `<ul>${g.devices.map(d => `<li data-gate-device="${escapeHtml(d.id)}" data-gate-device-status="${d.status}"><strong>${escapeHtml(d.name)}</strong> · gate ${escapeHtml(d.gate)} · ` +
      `${d.status === 'active' ? 'Active' : 'Revoked · ' + escapeHtml(d.revokedReason ?? '')} · enrolled ${escapeHtml(ist(d.enrolledAt))} · <span data-key-version="${d.keyVersion}">key v${d.keyVersion} ${escapeHtml(d.keyDigest)}</span>` +
      `${d.retiredKeys ? ` (${d.retiredKeys} retired, accepted for their earlier batches during the grace period)` : ''} · last batch ${d.lastBatchSeq}` +
      (g.canManage && d.status === 'active' ? form('/v1/gate-devices/revoke', 'gate-device-revoke', hidden('device', d.id) + hidden('version', d.version) + reasonField(), 'Revoke device') : '') + '</li>').join('')}</ul>`
      : '<p data-no-gate-devices>No gate devices enrolled. Offline scans can only be confirmed from an enrolled device.</p>') +
    // Outstanding one-time codes (the code itself is never stored: the reference is a digest prefix). Either device role can cancel one.
    `<h4>Outstanding enrollment codes</h4>` + (g.codes.length ? `<ul data-enrollment-codes>${g.codes.map(c => `<li data-enrollment-code="${escapeHtml(c.ref)}">` +
      `<strong>${escapeHtml(c.name)}</strong> · gate ${escapeHtml(c.gate)} · issued by ${escapeHtml(c.createdBy)} · expires ${escapeHtml(ist(c.expiresAt))} · ref ${escapeHtml(c.ref)}` +
      form('/v1/gate-devices/codes/cancel', 'gate-code-cancel', hidden('code', c.ref) + reasonField('Reason for cancelling'), 'Cancel code') + '</li>').join('')}</ul>`
      : '<p data-no-enrollment-codes>None outstanding.</p>') +
    (g.canRegister ? `<form data-gate-code-form><label>Gate <input name="gate" pattern="[A-Za-z0-9_-]{3,64}" required></label><label>Device name <input name="name" minlength="3" maxlength="60" required></label>` +
      `<button type="submit">Issue one-time enrollment code</button><output data-gate-code></output><p role="alert" data-form-error></p></form>` +
      '<p>The code is shown once and expires in 10 minutes. Gate staff at that gate enter it on the device to enroll it.</p>' : '') + '</section>' : '';
  const body = `<div data-devices data-can-register="${o.canRegister}" data-can-manage="${o.canManage}">${register}${gates}` +
    (o.unassigned.length ? `<section data-unassigned><h3>Printers not assigned to a counter</h3><ul>${o.unassigned.map(printer).join('')}</ul></section>` : '') +
    `<h3>Counters (${o.counters.length})</h3>${counters ? `<div class="device-counters">${counters}</div>` : '<p>No counters registered.</p>'}</div>`;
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
  let editor = id ? '<p>That counter is unavailable. Choose another counter or ask the Ticketing Supervisor to check registration.</p>' :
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
    '<p>Ask the Ticketing Supervisor to register a counter in Services → Devices → Register counter.</p>'});
}
