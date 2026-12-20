// Assets and maintenance (module 8) pages in the mytemple look (approved mockup, 20 Dec 2026): Assets today, the asset register, the repairs
// board and "Report a fault". Presentation only: every link opens the same drawers and every form posts the same fields to the same endpoints
// (src/assets.ts and src/assets-lifecycle.ts authorize and decide everything); these builders only choose what to show first.
import { escapeHtml } from './drawer.ts';
import { personCard } from './eticket-path.ts';
import { chip, table } from './layout.ts';
import type { Assets } from './assets.ts';
import { giverRoles, heldRoles, nameOf, who } from './assets-path.ts';
import type { AssetPeople } from './assets-path.ts';

const e = escapeHtml;
type Overview = Awaited<ReturnType<Assets['overview']>>;
type Order = Overview['workOrders'][number];
type Asset = Overview['assets'][number];
// Something waiting on the lifecycle side (values, removals, moves, spares, planned work): title, detail, link, button.
export type Waiting = [string, string, string, string];

export const assetsHome = '/temple/assets';
export const registerUrl = assetsHome + '/register';
export const repairsUrl = assetsHome + '/repairs';
export const reportUrl = assetsHome + '/report';
export const reportAssetUrl = (id: string) => reportUrl + '/' + encodeURIComponent(id);
const assetUrl = (id: string) => assetsHome + '/items/' + encodeURIComponent(id);
const orderUrl = (id: string) => assetsHome + '/work-orders/' + encodeURIComponent(id);
const lifecycle = assetsHome + '/lifecycle';

// A div, not a section: the page-tabs script turns sibling sections with headings into tabs.
const card = (title: string, body: string, attr = '') => `<div class="pa-card"${attr ? ' ' + attr : ''}>${title ? `<h2>${e(title)}</h2>` : ''}${body}</div>`;
const btn = (label: string, href: string, primary = false, drawer = false) => `<a class="button${primary ? '' : ' btn-secondary'}"${drawer ? ' data-opens-drawer' : ''} href="${e(href)}">${e(label)}</a>`;
const job = (title: string, text: string, action: string, attr = '') => `<div class="pa-job"${attr ? ' ' + attr : ''}><div><b>${e(title)}</b><span>${e(text)}</span></div><div>${action}</div></div>`;
const tile = (label: string, value: number, note: string, href: string) => `<a class="pa-tile am-tile" href="${e(href)}"><small>${e(label)}</small><b>${value}</b><span>${e(note)}</span></a>`;
const severity = (s: string) => s === 'urgent' ? 'Urgent' : s === 'high' ? 'High' : 'Normal';
const day = (iso: string) => new Date(iso.length === 10 ? iso + 'T00:00:00+05:30' : iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
const due = (w: Order) => `due ${day(w.dueBy)}${w.overdue ? ' · overdue' : ''}`;
const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const open = (list: Order[]) => list.filter(w => w.status !== 'closed');

// Where a repair stands, in the words of the board columns.
export function repairState(w: Order) {
  return w.status === 'reported' ? chip('Not given yet', 'warn') : w.status === 'assigned' ? chip('Being repaired', 'neutral') : w.status === 'repaired' ? chip('Waiting for sign-off', 'warn') : chip('✓ Closed', 'neutral');
}
const checkChip = (a: Asset) => a.verificationState.state === 'verified' ? chip(`✓ Checked · next ${day(a.verificationState.dueOn)}`, 'neutral') : a.verificationState.state === 'due' ? chip('Check due', 'warn')
  : a.verificationState.state === 'discrepancy' ? chip('Problem found', 'danger') : chip('Never checked', 'warn');

// The people of module 8 by what they do here, each person once (a person with several jobs shows the first that applies).
const jobs: [string, string][] = [
  ['maintenance-administrator', 'Adds assets, gives repairs to a worker'], ['maintenance-supervisor', 'Gives repairs to a worker'],
  ['asset-custodian', 'Looks after assets, checks assets added by others, confirms moves'], ['asset-valuer', 'Records what assets are worth, checks assets'],
  ['maintenance-worker', 'Temple repairs'], ['works-contractor', 'Contractor repairs, sends bills'], ['works-certifier', 'Checks and signs off repairs'],
  ['executive-officer', 'Approves values, removals and transfers; signs off repairs the administrator gave out'], ['accountant', 'Yearly depreciation, contractor payments'],
];
export function whoDoesWhat(people: AssetPeople | undefined, me: string) {
  if (!people) return '';
  const seen = new Set<string>([me]);
  const cards: string[] = [];
  for (const [role, what] of jobs) for (const p of people[role] ?? []) {
    const id = p.personId ?? p.login ?? p.name;
    if (seen.has(id) || p.you) continue;
    seen.add(id);
    cards.push(personCard({ ...p, title: what }, role));
  }
  return cards.length ? `<div class="person-grid">${cards.join('')}</div>` : '';
}

// ---- Assets today, decider's view (mockup E1): the decisions first, then four numbers ----
export type Bills = { count: number; amountMinor: number };
const rupees = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const dark = (label: string, href: string, drawer = false) => `<a class="button am-dark"${drawer ? ' data-opens-drawer' : ''} href="${e(href)}">${e(label)}</a>`;
export function decisionsBoard(v: Overview, people: AssetPeople | undefined, waiting: Waiting[], bills?: Bills) {
  const me = v.personId, live = open(v.workOrders);
  const rows: string[] = [];
  for (const w of live.filter(x => x.status === 'repaired' && v.can.signOff && x.repair?.by !== me && x.assignee?.personId !== me && x.assignee?.assignedBy !== me))
    rows.push(job(`Sign off the ${w.assetName.replace(/^./, c => c.toLowerCase())} repair`, `Repaired by ${nameOf(people, w.repair?.by ?? w.assignee?.personId)}${w.repair ? ' on ' + day(w.repair.at) : ''} · ${plural(w.repair?.evidenceIds.length ?? 0, 'photo')}${w.assignee ? ' · given out by ' + nameOf(people, w.assignee.assignedBy) : ''}`,
      `<span class="am-two-btn">${dark('Sign off', orderUrl(w.id))}${btn('Send back', orderUrl(w.id))}</span>`, `data-am-first="sign:${e(w.number)}"`));
  for (const [t, d, href, label] of waiting) rows.push(job(t, d, label === 'Decide' ? `<span class="am-two-btn">${dark('Approve', href, true)}${btn('Send back', href, false, true)}</span>` : btn(label, href, false, !href.endsWith('/planned'))));
  const first = card('Assets decisions for you', `<p class="pa-lead">Each needs a short note. You never decide what you asked for yourself.</p>` + (rows.length ? rows.join('') : '<p class="pa-none">Nothing is waiting for your decision.</p>'), 'data-pa="first"');
  const checked = v.assets.filter(a => a.verificationState.state === 'verified').length;
  const tiles = `<div class="pa-tiles" data-pa="tiles">${tile('Assets', v.assets.length, 'on the register', registerUrl)}<a class="pa-tile am-tile" href="${registerUrl}?show=check"><small>Checked</small><b>${checked} of ${v.assets.length}</b><span>&nbsp;</span></a>` +
    `${tile('Repairs open', live.length, plural(live.filter(w => w.overdue).length, 'late', 'late'), repairsUrl)}` +
    (bills ? `<a class="pa-tile am-tile" href="${assetsHome}/bills"><small>Bills to pay</small><b>${bills.count}</b><span>${bills.count ? e(rupees(bills.amountMinor)) : 'none waiting'}</span></a>` : tile('Overdue', live.filter(w => w.overdue).length, 'repairs past due date', repairsUrl)) + '</div>';
  return `<div class="pa-page" data-am-page="today">${first}${tiles}</div>`;
}

// ---- Assets today ----
export function todayBoard(v: Overview, people: AssetPeople | undefined, waiting: Waiting[]) {
  const me = v.personId, live = open(v.workOrders);
  const first: string[] = [];
  if (v.can.assign) for (const w of live.filter(x => x.status === 'reported'))
    first.push(job(`${w.assetName}: give the repair to a worker`, `${w.location} · ${severity(w.fault.severity)} · ${due(w)} · reported by ${nameOf(people, w.fault.reportedBy)}`, btn('Give to a worker', orderUrl(w.id), true), `data-am-first="assign:${e(w.number)}"`));
  for (const w of live.filter(x => x.status === 'repaired')) {
    const mineToSign = v.can.signOff && w.repair?.by !== me && w.assignee?.personId !== me && w.assignee?.assignedBy !== me;
    if (mineToSign) first.push(job(`${w.assetName}: check the repair and sign off`, `Repaired by ${nameOf(people, w.repair?.by ?? w.assignee?.personId)} · ${w.location}`, btn('Check and sign off', orderUrl(w.id), true), `data-am-first="sign:${e(w.number)}"`));
    else if (w.assignee?.assignedBy === me) first.push(job(`${w.assetName}: repaired, waiting for the Executive Officer`, `Repaired by ${nameOf(people, w.repair?.by ?? w.assignee?.personId)}. You gave it out, so the Executive Officer signs it off.`, chip('Waiting for the EO', 'warn')));
  }
  for (const w of live.filter(x => x.overdue && x.status === 'assigned')) first.push(job(`${w.assetName}: repair is late`, `Given to ${nameOf(people, w.assignee?.personId)} · ${due(w)}`, btn('Open', orderUrl(w.id), false)));
  if (v.can.custody) for (const a of v.assets.filter(x => !x.custodian).slice(0, 5)) first.push(job(`${a.name}: nobody looks after it`, `${a.location} · choose its custodian`, btn('Choose who looks after it', assetUrl(a.id), true)));
  for (const [t, d, href, label] of waiting) first.push(job(t, d, href.startsWith('#') ? '' : btn(label, href, label !== 'Open', true)));
  const unchecked = v.assets.filter(a => a.verificationState.state !== 'verified');
  if (unchecked.length && v.can.register) first.push(job(`${plural(unchecked.length, 'asset')} not checked or due a check`, 'Someone other than the person who added it, or who looks after it, checks each one.', btn('See them', v.can.verify ? assetsHome + '/check' : registerUrl + '?show=check')));
  const doFirst = card('Do these first', first.length ? first.join('') : '<p class="pa-none">Nothing is waiting for you.</p>', 'data-pa="first"');

  const tiles = `<div class="pa-tiles" data-pa="tiles">${tile('Assets', v.assets.length, 'on the register', registerUrl)}${tile('To check', unchecked.length, 'not checked or due', registerUrl + '?show=check')}` +
    `${tile('Repairs open', live.length, plural(live.filter(w => w.status === 'repaired').length, 'waiting for sign-off', 'waiting for sign-off'), repairsUrl)}${tile('Overdue', live.filter(w => w.overdue).length, 'repairs past due date', repairsUrl)}</div>`;
  const repairs = table({ caption: 'Repairs now', head: ['Asset', 'State', 'With', ''], attrs: 'data-am-repairs-now',
    rows: live.slice(0, 8).map(w => [`<b>${e(w.assetName)}</b><br><small>${e(w.location)} · ${e(severity(w.fault.severity))} · ${e(due(w))}</small>`, repairState(w),
      w.assignee ? e(nameOf(people, w.assignee.personId)) : '—', btn('Open', orderUrl(w.id), false)]), empty: 'No repairs are open.' });
  const repairsCard = card('Repairs now', repairs + `<p class="pa-actions">${btn('All repairs', repairsUrl)}${v.can.report ? btn('Report a fault', reportUrl) : ''}</p>`, 'data-pa="repairs"');
  const valuesCard = card('Values and approvals', (waiting.length ? waiting.slice(0, 4).map(([t, d]) => job(t, d, '')).join('') : '<p class="pa-none">No value, removal or move is waiting for you.</p>') +
    `<p class="pa-actions"><a class="button btn-secondary" href="${lifecycle}" data-asset-lifecycle>Values and approvals</a></p>`, 'data-pa="values"');
  const lead = v.can.assign ? 'You add assets and give repairs to a worker. The Executive Officer signs off repairs you gave out.'
    : v.can.signOff ? 'You check finished repairs and sign them off.' : v.can.register ? 'You add assets and choose who looks after them.' : v.can.report ? 'Staff who look after kitchens, rooms or assets can report a fault.' : '';
  const team = whoDoesWhat(people, me);
  const who = team ? card('Who does what in assets', `${lead ? `<p class="pa-lead">${e(lead)}</p>` : ''}${team}`, 'data-pa="who"') : '';
  return `<div class="pa-page" data-am-page="today">${doFirst}${tiles}<div class="pa-two">${repairsCard}${valuesCard}</div>${who}</div>`;
}

// ---- Asset register ----
const filters: [string, string, (a: Asset) => boolean][] = [
  ['all', 'All', () => true], ['check', 'Not checked or due', a => a.verificationState.state !== 'verified'], ['problem', 'Problem found', a => a.verificationState.state === 'discrepancy'],
  ['nobody', 'Nobody looks after it', a => !a.custodian], ['repair', 'Under repair', a => !!a.openWorkOrderId],
];
export function registerBoard(v: Overview, people: AssetPeople | undefined, query: URLSearchParams, actions: { scan: boolean }) {
  const show = filters.find(([k]) => k === query.get('show')) ?? filters[0];
  const q = (query.get('q') ?? '').trim().toLowerCase().slice(0, 60);
  const list = v.assets.filter(show[2]).filter(a => !q || [a.name, a.number, a.location].some(x => x.toLowerCase().includes(q)));
  const chips = `<nav class="am-filters" aria-label="Show">${filters.map(([k, label, f]) => `<a href="${e(registerUrl + (k === 'all' ? '' : '?show=' + k))}"${k === show[0] ? ' aria-current="page"' : ''} data-am-filter="${k}">${e(label)} <b>${v.assets.filter(f).length}</b></a>`).join('')}</nav>`;
  const top = `<div class="am-bar">${v.can.register ? `<a class="button" href="${assetsHome}/new" data-new-asset>Add an asset</a>` : ''}${actions.scan ? btn('Scan a QR tag', lifecycle + '/tags') : ''}</div>`;
  const rows = list.map(a => [`<a href="${e(assetUrl(a.id))}" data-asset="${e(a.number)}"><b>${e(a.name)}</b></a><br><small>${e(a.number)}</small>`, e(a.location),
    a.custodian ? e(nameOf(people, a.custodian.personId)) : chip('Nobody yet', 'warn'), `<span data-asset-verification="${e(a.number)}:${a.verificationState.state}">${checkChip(a)}</span>`,
    a.openWorkOrderId ? `<a href="${e(orderUrl(a.openWorkOrderId))}">${chip('Under repair', 'warn')}</a>` : chip('In use', 'neutral'), btn('Open', assetUrl(a.id), false)]);
  const empty = !v.assets.length ? (v.can.register ? 'No assets yet. Press “Add an asset” to put the first one on the register.' : 'No assets on the register yet.') : 'No asset matches.';
  return `<div class="pa-page" data-am-page="register">${top}${chips}${card('', table({ caption: 'Asset register', head: ['Asset', 'Where', 'Looked after by', 'Last check', 'Now', ''], rows, empty, attrs: 'data-assets' }))}</div>`;
}

// ---- Repairs board: left to right ----
export function repairsBoard(v: Overview, people: AssetPeople | undefined, eoSigns: boolean) {
  const me = v.personId;
  const rc = (w: Order, line: string) => `<a class="am-rc" href="${e(orderUrl(w.id))}" data-row-order="${e(w.number)}:${w.status}"><b>${e(w.assetName)}</b><span>${e(w.location)} · ${e(severity(w.fault.severity))} · ${e(due(w))}</span><span>${e(line)}</span></a>`;
  const col = (title: string, list: Order[], line: (w: Order) => string, attr: string) => `<div class="am-col" data-am-col="${attr}"><div class="am-col-head"><b>${e(title)}</b>${chip(String(list.length), 'neutral')}</div>` +
    (list.length ? list.map(w => rc(w, line(w))).join('') : '<p class="pa-none">None</p>') + '</div>';
  const monthAgo = new Date(Date.parse(v.today + 'T00:00:00+05:30') - 30 * 86_400_000).toISOString().slice(0, 10);
  const closed = v.workOrders.filter(w => w.status === 'closed' && (w.dueBy >= monthAgo)).slice(0, 10);
  const signer = (w: Order) => w.assignee?.assignedBy === me && eoSigns ? 'You gave it out, so the EO signs off' : 'Repaired by ' + nameOf(people, w.repair?.by ?? w.assignee?.personId);
  const cols = `<div class="am-cols">${col('1 · Give to a worker', v.workOrders.filter(w => w.status === 'reported'), w => 'From ' + nameOf(people, w.fault.reportedBy), 'reported')}` +
    col('2 · Being repaired', v.workOrders.filter(w => w.status === 'assigned'), w => (w.assignee?.personId === me ? 'You' : nameOf(people, w.assignee?.personId)) + (w.assignee?.kind === 'contractor' ? ' · contractor' : ''), 'assigned') +
    col('3 · Check and sign off', v.workOrders.filter(w => w.status === 'repaired'), signer, 'repaired') + col('4 · Closed this month', closed, () => 'Signed off', 'closed') + '</div>';
  const late = open(v.workOrders).filter(w => w.overdue);
  const lateCard = card('Repairs late', late.length ? late.map(w => job(w.assetName, `${w.location} · ${due(w)} · ${w.assignee ? 'with ' + nameOf(people, w.assignee.personId) : 'not given yet'}`, btn('Open', orderUrl(w.id), false))).join('')
    : '<p class="pa-none">None late. When a repair passes its due date it shows here.</p>', 'data-pa="late"');
  const top = `<div class="am-bar">${v.can.report ? btn('Report a fault', reportUrl, true) : ''}${v.can.assign ? btn('Make planned repairs due today', lifecycle + '/planned#preventive') : ''}</div>`;
  return `<div class="pa-page" data-am-page="repairs">${top}${cols}${lateCard}</div>`;
}

// ---- Report a fault (mockup W1): choose the asset, then the same report form for it, then the faults you reported ----
export function reportBoard(v: Overview, people: AssetPeople | undefined, chosen: { id: string; form: string } | null) {
  const me = v.personId;
  const free = v.assets.filter(a => !a.openWorkOrderId || a.id === chosen?.id);
  const busy = v.assets.filter(a => a.openWorkOrderId && a.id !== chosen?.id);
  const pick = `<form class="am-pick-asset" method="get" action="${reportUrl}"><label>Which asset <select name="asset" data-am-asset-pick>${free.map(a => `<option value="${e(a.id)}"${a.id === chosen?.id ? ' selected' : ''}>${e(a.name)} · ${e(a.location)} · ${e(a.number)}</option>`).join('')}</select></label>` +
    `<button type="submit" class="btn-secondary">Choose</button><small>Only assets of this temple${busy.length ? '. Already being repaired: ' + busy.map(a => e(a.name)).join(', ') : ''}.</small></form>`;
  const main = card('', free.length ? pick + (chosen ? `<div class="am-act" data-report-asset="${e(chosen.id)}">${chosen.form}</div>` : '') : '<p class="pa-none">No asset can take a new fault report right now.</p>', 'data-pa="report"');
  const mine = v.workOrders.filter(w => w.fault.reportedBy === me);
  const now = (w: Order) => w.status === 'reported' ? chip(`Waiting for ${(people?.[heldRoles(people, giverRoles)[0]] ?? []).find(p => !p.you)?.name.split(' ')[0] ?? 'the administrator'} to give it to a worker`, 'warn') : repairState(w);
  const yours = card('Faults you reported', mine.length ? `<table class="am-plain" data-am-my-faults><thead><tr><th>Asset</th><th>When</th><th>Now</th></tr></thead><tbody>${mine.map(w => `<tr><td>${e(w.assetName)}</td><td>${e(day(w.fault.reportedAt))}</td><td>${now(w)}</td></tr>`).join('')}</tbody></table>`
    : '<p class="pa-none">You have not reported a fault yet.</p>', 'data-pa="mine"');
  return `<div class="pa-page" data-am-page="report">${main}${yours}</div>`;
}
export { who };
