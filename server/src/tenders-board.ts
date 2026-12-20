// Tenders, contracts and works (module 16) in the E-tickets and Donations look: the Today board and the pieces every page of the module shares.
// Presentation only: every button opens a full page that holds the same form, and every form posts the same fields to the same endpoints
// (src/tenders.ts and src/works.ts authorize and decide everything). Nothing here decides.
//
// Approvals: whoever may decide an item (the EO, or the person holding the approval power) sees the decision on this page, on the item's own page and
// in the bell. The person who asked never decides their own request: they see who it is waiting for, by name.
import { escapeHtml } from './drawer.ts';
import { chip } from './layout.ts';
import { btn, card, dark, job, plural, tile } from './amenities-board.ts';
import type { Directory } from './tender-path.ts';
import { tenderLine } from './tender-path.ts';
import type { Tender, TenderVendor, WorksContract } from './hospitality-store.ts';

const e = escapeHtml;
export { btn, card, dark, job, plural, tile };
export const tendersHome = '/temple/tenders';
export const vendorsUrl = tendersHome + '/vendors';
export const marketUrl = '/temple/tender-market';
export const tenderLink = (id: string, panel?: string) => tendersHome + '/' + encodeURIComponent(id) + (panel ? '/' + panel : '');
export const contractLink = (id: string, panel?: string) => tendersHome + '/contracts/' + encodeURIComponent(id) + (panel ? '/' + panel : '');
export const vendorLink = (id: string) => vendorsUrl + '/' + encodeURIComponent(id);
export const rupees = (minor: number) => '₹' + (minor / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' });
const dayTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const longDay = (isoDay: string) => new Date(isoDay + 'T12:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });

// ---- The people who act here, by name ----
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]!.toUpperCase()).join('');
const firstName = (name: string) => name.split(' ')[0] ?? name;
export const nameOf = (dir: Directory, id?: string | null) => (id && dir.people[id]?.name) || 'a colleague';
const holdersOf = (dir: Directory, permission: string) => (dir.holders[permission] ?? []).map(h => ({ ...h, name: dir.people[h.personId]?.name, phone: dir.people[h.personId]?.phone, you: dir.people[h.personId]?.you })).filter(h => h.name);
// The Executive Officer by name (someone other than the viewer when there is one): the person every decision above a lower role's limit reaches.
export function eoWords(dir: Directory) {
  const eos = holdersOf(dir, 'purchase.request.approve').filter(h => h.role === 'executive-officer');
  const eo = eos.find(h => !h.you) ?? eos[0];
  return eo ? `${eo.name} (EO)` : 'the Executive Officer';
}
// "Name, role" cards for the roles that do the work of a tender, from the roster (no more than three each).
export function whoDoesWhat(dir: Directory, v: { can: Record<string, boolean> }) {
  const seen = new Set<string>(), cards: string[] = [];
  const tile1 = (name: string, what: string, role: string, phone?: string) => `<div class="am-person" data-person-role="${e(role)}"><span aria-hidden="true">${e(initials(name))}</span><div><b>${e(name)}</b><small>${e(what)}${phone ? ' · ' + e(phone.replace(/^(\+91)?(\d{5})(\d{5})$/, '$2 $3')) : ''}</small></div></div>`;
  const add = (permission: string, role: string, what: string, max = 2) => {
    for (const h of holdersOf(dir, permission).filter(x => x.role === role).slice(0, max)) { const k = h.personId + ':' + role; if (seen.has(k) || h.you) continue; seen.add(k); cards.push(tile1(h.name!, what, role, h.phone)); }
  };
  add('tender.draft', 'tenders-administrator', 'Tenders administrator: prepares and publishes tenders, registers vendors, drafts contracts');
  add('tender.draft', 'procurement-officer', 'Procurement officer: prepares and publishes tenders, opens the bids');
  add('purchase.request.approve', 'appointed-administrator', 'Sanctions the estimate and verifies vendors');
  add('purchase.request.approve', 'executive-officer', 'EO: sanctions estimates and decides anything above ₹50,000', 1);
  add('tender.award', 'procurement-sanctioner', 'Signs the award, signs the contract, decides changes and challenges', 3);
  add('work.order.certify', 'works-certifier', 'Checks measurements, certifies milestones and completion', 2);
  add('work.order.assign', 'maintenance-supervisor', 'Site engineer: records progress and measurements', 2);
  add('contract.invoice.record', 'accountant', 'Accountant: records bills and releases payment', 2);
  add('contract.payment.approve', 'finance-approver', 'Approves bills (up to ₹50,000)', 2);
  void v;
  return cards.length ? `<div class="am-people">${cards.join('')}</div>` : '<p class="pa-none">Nobody is on the roster for tenders yet.</p>';
}

// ---- What waits for this person ----
export type Todo = { kind: string; title: string; detail: string; href: string; action: string; urgent?: boolean; decide?: [string, string] };
type OvTender = Tender & { bids: number };
export type Ov = { mode: 'temple' | 'case' | 'contractor'; today: string; moduleState: string; personId: string; can: Record<string, boolean>; tenders: OvTender[]; contracts: WorksContract[]; vendors: (TenderVendor & { debarred?: boolean })[];
  pendingSanctions: string[]; pendingAwards: string[]; pendingBills: { id: string; number: string; contractId: string; contractNumber: string; amountMinor: number }[]; pendingChanges: { id: string; number: string; contractId: string; contractNumber: string }[]; settings: { minBids: number } };
export type Market = { challenges: { id: string; number: string; tenderNumber: string; tenderTitle: string; vendorName: string; canDecide?: boolean; filedAt: string }[]; rateContracts: { id: string; number: string; vendorName: string; valueMinor: number; status: string; canExecute?: boolean; draftedBy?: string }[] } | null;

export function todoItems(v: Ov, market: Market, dir: Directory): Todo[] {
  const out: Todo[] = [], me = v.personId, who = (id: string) => nameOf(dir, id);
  const tender = (id: string) => v.tenders.find(t => t.id === id);
  if (v.mode === 'temple') {
    for (const id of v.pendingSanctions) { const t = tender(id); if (t) out.push({ kind: 'sanction', title: `Sanction the estimate: ${t.title}`, detail: `Estimate ${rupees(t.estimateMinor)}. Prepared by ${who(t.draftedBy)}. Check it, then sanction it or send it back to draft.`, href: tenderLink(t.id, 'lifecycle'), action: 'Sanction the estimate', decide: ['Sanction', 'Send back'] }); }
    for (const b of v.pendingBills) out.push({ kind: 'bill', title: `Bill ${b.number}: ${rupees(b.amountMinor)} to pay`, detail: `On contract ${b.contractNumber}. Check it against the certified measurements, then approve or reject it.`, href: contractLink(b.contractId, 'bills'), action: 'Decide the bill', decide: ['Approve', 'Reject'] });
    for (const a of v.pendingChanges) out.push({ kind: 'change', title: `Contract change ${a.number}`, detail: `A change to contract ${a.contractNumber} waits for your decision.`, href: contractLink(a.contractId, 'amendments'), action: 'Decide the change', decide: ['Approve', 'Reject'] });
    for (const c of market?.challenges ?? []) if (c.canDecide) out.push({ kind: 'challenge', title: `Award challenge ${c.number}`, detail: `${c.vendorName} challenges the award of ${c.tenderNumber}. No contract can be drafted until you decide.`, href: marketUrl + '/challenge/' + encodeURIComponent(c.id), action: 'Decide the challenge', urgent: true, decide: ['Dismiss', 'Uphold'] });
    for (const r of market?.rateContracts ?? []) if (r.canExecute) out.push({ kind: 'rate-contract', title: `Rate contract ${r.number}`, detail: `Drafted for ${r.vendorName}, up to ${rupees(r.valueMinor)}. Check the rates, then execute it.`, href: marketUrl + '/rate-contract/' + encodeURIComponent(r.id), action: 'Execute the rate contract' });
    if (v.can.sanction) for (const x of v.vendors) if (x.status === 'pending' && x.registeredBy !== me) out.push({ kind: 'vendor', title: `Check the vendor: ${x.name}`, detail: `Registered by ${who(x.registeredBy)}. Check the registration papers before this vendor can bid.`, href: vendorLink(x.id), action: 'Verify or reject', decide: ['Verify', 'Reject'] });
  }
  const signable = new Set(v.pendingAwards);
  for (const t of v.tenders) if (signable.has(t.id)) out.push({ kind: 'award', title: `Sign the award: ${t.title}`, detail: `The panel has finished checking the bids${t.report?.recommended ? `. Recommended: ${t.report.recommended.vendorName}, ${rupees(t.report.recommended.totalMinor)}` : ''}. Read the report, then approve the award or reject it.`, href: tenderLink(t.id, 'award'), action: 'Sign the award', urgent: true, decide: ['Approve the award', 'Reject'] });
  const rest = (kind: string, title: (t: OvTender) => string, detail: string, href: (t: OvTender) => string, action: string, pick: (t: OvTender) => boolean) => { for (const t of v.tenders.filter(pick)) out.push({ kind, title: title(t), detail, href: href(t), action }); };
  if (v.mode === 'case') {
    rest('check', t => `Check the bids: ${t.title}`, 'Say whether you have any link with a bidder, then mark every bid qualified or not, with a reason.', t => tenderLink(t.id, 'evaluation'), 'Check the bids', t => t.status === 'opened');
  } else if (v.mode === 'temple') {
    const now = Date.now();
    if (v.can.draft) {
      rest('draft', t => `Finish the draft: ${t.title}`, 'Check the quantities and the closing date, then send it for sanction.', t => tenderLink(t.id, 'lifecycle'), 'Open the draft', t => t.status === 'draft');
      rest('contract', t => `Draft the works contract: ${t.title}`, 'The award is signed. Set the dates, the performance security and the milestones.', t => tenderLink(t.id, 'award'), 'Draft the contract', t => t.status === 'awarded' && !t.contractId);
    }
    if (v.can.route) {
      rest('publish', t => `Publish the notice: ${t.title}`, 'The tender is sanctioned. Publishing puts the notice on the temple’s public tender page.', t => tenderLink(t.id, 'lifecycle'), 'Publish the notice', t => t.status === 'sanctioned');
      rest('open', t => `Open the bids: ${t.title}`, 'The closing time has passed. Open the bids in front of the panel.', t => tenderLink(t.id, 'lifecycle'), 'Open the bids', t => t.status === 'published' && Date.parse(t.bidDueAt) <= now);
    }
  }
  return out.sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent));
}
// What this person asked for and is waiting on someone else to decide.
export function waitingOn(v: Ov, dir: Directory): [string, string][] {
  const out: [string, string][] = [], eo = eoWords(dir), me = v.personId;
  for (const t of v.tenders) if (t.status === 'routed' && t.routedBy === me) out.push([`Estimate for ${t.title}`, `Waiting for ${eo} or another sanctioner to sanction it.`]);
  for (const t of v.tenders) if (t.status === 'evaluated' && t.report?.by === me) out.push([`Award of ${t.title}`, `Waiting for the procurement sanctioner to sign it.`]);
  for (const x of v.vendors) if (x.status === 'pending' && x.registeredBy === me) out.push([`Vendor ${x.name}`, `Waiting for ${eo} or another sanctioner to verify the papers.`]);
  return out;
}
export const todoRow = (t: Todo) => job(t.title, t.detail, t.decide ? `<span class="am-two-btn">${dark(t.decide[0], t.href)}${btn(t.decide[1], t.href)}</span>` : t.urgent ? dark(t.action, t.href) : btn(t.action, t.href), `data-wait="${e(t.kind)}"${t.urgent ? ' data-urgent' : ''}${t.decide ? ' data-decide' : ''}`);

// ---- A line per tender and per contract ----
export function tenderRows(v: Ov, dir: Directory, now: Date) {
  const pending = new Set(v.pendingSanctions);
  return v.tenders.map(t => {
    const x = tenderLine(t as never, dir, now, pending.has(t.id), v.can, v.personId);
    return job(t.title, `${t.number} · ${rupees(t.estimateMinor)} · ${x.text}${x.holder ? ' · with ' + x.holder : ''}`, (x.mine ? chip('Your turn', 'warn') + ' ' : '') + btn('Open', tenderLink(t.id), false, `data-board-tender="${e(t.code)}:${x.mine ? 'mine' : 'other'}"`), `data-tender="${e(t.code)}"`);
  }).join('');
}
export function contractRows(v: Ov) {
  return v.contracts.map(c => {
    const done = c.milestones.filter(m => m.status === 'certified').length;
    const text = c.status === 'draft' ? (c.acceptance ? 'Waiting for the temple to sign' : 'Waiting for the contractor to accept') : c.status === 'active' ? `Work on site · ${done} of ${c.milestones.length} milestones certified` : c.status === 'completed' ? 'Completed, in defect liability' : 'Closed';
    const late = c.status === 'active' ? c.milestones.filter(m => m.status !== 'certified' && m.dueDay < v.today).length : 0;
    return job(c.title, `${c.number} · ${c.vendorName} · ${rupees(c.valueMinor)} · ${text}`, (late ? chip(plural(late, 'late milestone'), 'danger') + ' ' : '') + btn('Open', contractLink(c.id), false, `data-board-contract="${e(c.workRef)}"`), `data-contract="${e(c.workRef)}"`);
  }).join('');
}

// ---- Today ----
export function todayPage(v: Ov, market: Market, dir: Directory, now = new Date(), extra = '') {
  const items = todoItems(v, market, dir), decisions = items.filter(i => i.decide || i.kind === 'rate-contract'), jobs = items.filter(i => !decisions.includes(i));
  const mine = waitingOn(v, dir), eo = eoWords(dir);
  const askers = [...new Set(decisions.map(d => /(?:Prepared|Registered) by ([^.]+?)\./.exec(d.detail)?.[1]).filter((n): n is string => !!n && !n.startsWith('a colleague')))].map(firstName);
  const lead = decisions.length ? `Each needs a short reason on its own page. ${askers.length ? askers.join(' and ') + ' prepared or asked, so' : 'You were not the one who prepared it, so'} the decision is yours.` : 'Nothing is waiting for your decision.';
  const heading = v.mode === 'contractor' ? 'Your contract' : decisions.length ? 'Decisions for you' : 'Do these first';
  const first = v.mode === 'contractor' ? '' : card(heading, (decisions.length ? `<p class="pa-lead">${e(lead)}</p>` : '') + (items.length ? [...decisions, ...jobs].map(todoRow).join('') : `<p class="pa-none" data-tender-waiting="0">Nothing on a tender needs you right now.${v.can.draft ? ' To start a new one, press New tender.' : ''}</p>`), `data-pa="first" data-board-needs="${items.length}" data-tender-waiting="${items.length}"`);
  const waitingCard = mine.length ? card('Waiting for someone else', mine.map(([t, d]) => job(t, d, chip('Not yours to decide', 'neutral'))).join(''), 'data-pa="mine"') : '';
  const live = v.tenders.filter(t => !['cancelled', 'awarded'].includes(t.status));
  const active = v.contracts.filter(c => c.status === 'active');
  const late = active.reduce((n, c) => n + c.milestones.filter(m => m.status !== 'certified' && m.dueDay < v.today).length, 0);
  const tiles = v.mode === 'temple' ? `<div class="pa-tiles" data-pa="tiles">${tile('Decisions', decisions.length, decisions.length ? 'waiting for you' : 'none waiting', tendersHome)}${tile('Tenders in progress', live.length, `${v.tenders.filter(t => t.status === 'published').length} open for bids`, tendersHome + '#tenders')}` +
    `${tile('Works on site', active.length, `${v.contracts.length} contract${v.contracts.length === 1 ? '' : 's'} in all`, tendersHome + '#contracts')}${tile('Late milestones', late, late ? 'behind their due date' : 'none late', tendersHome + '#contracts')}</div>` : '';
  const buttons = `<p class="pa-actions">${v.can.draft ? btn('New tender', tendersHome + '/new', true, 'data-new-tender') + btn('Register a vendor', tendersHome + '/vendors/new', false, 'data-new-vendor') : ''}${v.mode === 'temple' ? btn('Vendors', vendorsUrl, false, 'data-open-vendors') : ''}${btn('Market and controls', marketUrl, false, 'data-open-market')}${v.mode === 'temple' ? btn('Procurement', '/temple/procurement', false, 'data-open-procurement') : ''}</p>`;
  const tenders = v.tenders.length ? tenderRows(v, dir, now) : `<p class="pa-none">${v.mode === 'temple' ? 'No tenders yet.' + (v.can.draft ? ' Register the vendors who may bid first, then press New tender.' : '') : 'No tender is assigned to you.'}</p>`;
  const tendersCard = v.mode === 'contractor' ? '' : card('Tenders', tenders + (v.mode === 'temple' ? buttons : ''), 'data-pa="tenders" id="tenders"');
  const contractsCard = v.contracts.length ? card(v.mode === 'contractor' ? 'Your contract' : 'Works contracts', contractRows(v) + (v.mode === 'contractor' ? buttons : ''), 'data-pa="contracts" id="contracts"') : v.mode === 'contractor' ? card('Your contract', '<p class="pa-none">No contract is assigned to you yet. Ask the procurement officer to check your vendor and work order assignment.</p>' + buttons) : '';
  const lines = v.can.draft ? `You prepare tenders, publish them, open the bids and draft the contracts. ${eo} sanctions the estimates and decides anything above ₹50,000.`
    : v.can.sanction || v.can.award ? `You decide what the officer prepares. ${eo} decides anything above ₹50,000.`
    : `${eo} sanctions estimates, signs large awards and decides anything above ₹50,000.`;
  const who = v.mode === 'temple' ? card('Who does what in tenders and works', `<p class="pa-lead">${e(lines)}</p>` + whoDoesWhat(dir, v), 'data-pa="who"') : '';
  const body = v.mode === 'temple' ? `<div class="pa-two">${tendersCard}${who}</div>${contractsCard}` : tendersCard + contractsCard;
  return `<div class="pa-page" data-am-page="tenders-today" data-tender-board>${extra}${first}${waitingCard}${tiles}${body}</div>`;
}
export const dayText = (iso: string) => day(iso);
export const dayTimeText = (iso: string) => dayTime(iso);
