// Tenders, Contracts & Works (module 16), guided screens: the tender as one path of eight stops, a contract as the short list of what is waiting
// now, and the board's "Needs you now". Presentation only. The stops and rows repeat the checks src/tenders.ts and src/works.ts already make
// (who may act, who may not because they prepared or evaluated, what waits for a due time); every button opens the same drawer and form as
// before, and every form posts to the same endpoint with the same fields. People come from the temple's own roster (access.staffDirectory) and
// the tender's own panel and award-signer lists (tenders.detail); a viewer without the directory (contract staff) sees role titles only.
import { aboveLimitWords } from './above-limit.ts';
import { escapeHtml } from './drawer.ts';
import { personCard, phoneText } from './eticket-path.ts';
import type { Person } from './eticket-path.ts';
import { rupees } from './fund-policy.ts';
import type { Tender, WorksBill, WorksContract, WorksMeasurement } from './hospitality-store.ts';
import { roleLabel } from './module-milestones.ts';

const e = escapeHtml;
export type Directory = { people: Record<string, { name: string; phone?: string; you?: boolean }>; holders: Record<string, { personId: string; role: string }[]> };
export const noDirectory: Directory = { people: {}, holders: {} };
// The permissions whose holders the guided screens name (src/tenders-policy.ts tendersPolicy.permissions).
export const pathPermissions = ['tender.draft', 'tender.route', 'purchase.request.approve', 'tender.award', 'work.order.assign', 'work.order.certify',
  'contract.invoice.record', 'contract.payment.approve', 'contract.payment.release', 'staff.assignment.propose'];

type Who = { personId?: string; role: string; label?: string };
type StopState = 'done' | 'now' | 'waiting' | 'later';
export type PathStop = { n: number; key: string; title: string; state: StopState; who: Who[]; mine: boolean; detail: string; status?: string;
  action?: { label: string; href: string }; wait?: string; block?: string };

export const nameOf = (dir: Directory, personId?: string) => personId ? dir.people[personId]?.name ?? personId : '';
const day = (iso?: string) => iso ? new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' }) : '';
const dayTime = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const holders = (dir: Directory, permission: string, except: (string | undefined)[] = []) =>
  (dir.holders[permission] ?? []).filter(h => !except.includes(h.personId)).map(h => ({ personId: h.personId, role: h.role }));
const people = (ids: string[], role: string, except: (string | undefined)[] = []) => ids.filter(id => !except.includes(id)).map(personId => ({ personId, role }));
const orRole = (list: Who[], role: string): Who[] => list.length ? list : [{ role }];

function card(dir: Directory, w: Who, heading?: string) {
  const p = w.personId ? dir.people[w.personId] : undefined;
  if (p) return personCard({ name: p.name, ...(p.phone ? { phone: p.phone } : {}), ...(p.you ? { you: true } : {}) } as Person, w.role, heading);
  const name = w.label ?? (w.personId ? 'Someone on the roster' : 'Nobody yet');
  const note = w.label ? roleLabel(w.role) : w.personId ? roleLabel(w.role) + ' · ask the temple office for the name' : roleLabel(w.role) + ' · nobody holds this yet';
  return `<div class="person-card person-empty" data-person-role="${e(w.role)}">${heading ? `<b class="person-heading">${e(heading)}</b>` : ''}` +
    `<div class="person-row"><span class="person-avatar" aria-hidden="true">${w.label ? e(w.label.slice(0, 1).toUpperCase()) : '?'}</span><div><strong>${e(name)}</strong><small>${e(note)}</small></div></div></div>`;
}
export function whoCards(dir: Directory, who: Who[], heading: string, skipSelf = false) {
  // On the viewer's own step their own card adds nothing: show the others who can also act, or nothing.
  if (skipSelf) who = who.filter(w => !(w.personId && dir.people[w.personId]?.you));
  if (!who.length) return '';
  return `<div class="path-who"><b>${e(heading)}</b><div class="person-grid">${who.slice(0, 4).map(w => card(dir, w)).join('')}</div></div>`;
}
function help(dir: Directory, who: Who[], office: Who[]) {
  const first = [...who, ...office].map(w => w.personId ? { w, p: dir.people[w.personId] } : null).find(x => x?.p && !x.p.you);
  const call = first ? `Call ${e(first.p!.name)}${first.p!.phone ? ` on <a href="tel:+91${e(first.p!.phone.replace(/\D/g, '').slice(-10))}">${e(phoneText(first.p!.phone))}</a>` : ''} if nothing has moved after a working day.`
    : 'Ask the temple office who to call.';
  return `<details class="path-help"><summary>Need help?</summary><p>${call}</p><p>Say the tender or contract number and which step it is on. There is no ticket desk for staff yet; a phone call is the way.</p></details>`;
}

// One card: lead line, progress bar, numbered stops with one open. Same look as the "Open e-ticketing" path (assets/staff/app.css .eticket-path).
export function guidedCard(dir: Directory, stops: PathStop[], options: { kicker: string; lead?: string; office?: Who[]; more?: string; moreLabel?: string; attr?: string }) {
  const current = stops.find(s => s.state === 'now' || s.state === 'waiting') ?? stops.at(-1)!;
  const done = stops.filter(s => s.state === 'done').length, total = stops.length;
  const lead = options.lead ?? (done === total ? 'All steps are done.' : current.state === 'waiting' ? `Step ${current.n} of ${total} · waiting` : `Step ${current.n} of ${total} · ${current.mine ? 'your turn' : 'your team’s turn'}`);
  const bar = `<div class="path-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="${done} of ${total} steps done">` +
    stops.map(s => `<span data-mark="${s.state}"></span>`).join('') + '</div>';
  const items = stops.map(stop => {
    const mark = stop.state === 'done' ? '✓' : stop.state === 'waiting' ? '◷' : String(stop.n);
    const head = `<span class="path-mark" data-mark="${stop.state}" aria-hidden="true">${mark}</span>`;
    if (stop !== current || done === total) return `<li data-stop="${e(stop.key)}:${stop.state}">${head}<div class="path-row"><b>${e(stop.title)}</b><small>${e(stop.status ?? (stop.state === 'later' ? stop.who.map(w => roleLabel(w.role)).filter((x, i, a) => a.indexOf(x) === i).join(' or ') : ''))}</small></div></li>`;
    const eyebrow = stop.block ? 'Stuck: needs someone else first' : stop.state === 'waiting' ? 'Waiting' : stop.mine ? 'Your turn' : 'Your team’s turn';
    const body = [`<div class="path-head"><span class="path-eyebrow">${e(eyebrow)}</span><h3>${e(stop.title)}</h3><p>${e(stop.detail)}</p></div>`];
    if (stop.block) body.push(`<p class="path-wait path-block"><b>What is missing</b> ${stop.block}</p>`);
    body.push(whoCards(dir, stop.who, stop.mine ? 'Others who can also do this' : stop.state === 'waiting' ? 'Who has this now' : 'Whose turn', stop.mine));
    if (stop.action && stop.mine && !stop.block) body.push(`<div class="path-act"><a class="button path-action" data-opens-drawer href="${e(stop.action.href)}">${e(stop.action.label)} →</a></div>`);
    else if (stop.action) body.push(`<p class="path-look"><a data-opens-drawer href="${e(stop.action.href)}">See this step</a></p>`);
    if (stop.wait) body.push(`<p class="path-wait"><b>While you wait</b> ${e(stop.wait)}</p>`);
    body.push(help(dir, stop.who, options.office ?? []));
    return `<li class="path-now" data-stop="${e(stop.key)}:${stop.state}" aria-current="step">${head}<div class="path-open">${body.join('')}</div></li>`;
  }).join('');
  const more = options.more ? `<details class="path-more"><summary>${e(options.moreLabel ?? 'More details')}</summary><div class="path-more-body">${options.more}</div></details>` : '';
  return `<section class="eticket-path"${options.attr ? ' ' + options.attr : ''}><header class="path-top"><div><span class="path-kicker">${e(options.kicker)}</span><p class="path-lead">${e(lead)}</p></div>` +
    `<span class="path-count"><strong>${done}</strong>/${total} done</span></header>${bar}<ol class="path-stops">${items}</ol>${more}</section>`;
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// The tender: eight stops from draft to contract.
type TenderView = { above?: string[]; tender: Tender; can: Record<string, boolean>; personId: string; panel: string[]; sanctioners: string[]; settings: { sanctionRequired: boolean; minPanelAtOpening: number; minEvaluators: number };
  bids: { status: string }[]; today: string };
export const tenderDrawer = (id: string, panel: string) => '/temple/tenders/' + encodeURIComponent(id) + '/' + panel;

export function tenderStops(d: TenderView, dir: Directory, now: Date): PathStop[] {
  const t = d.tender, me = d.personId, order = ['draft', 'routed', 'sanctioned', 'published', 'opened', 'evaluated', 'awarded'];
  const at = (status: string) => order.indexOf(t.status) >= order.indexOf(status);
  const preparers = [t.draftedBy, t.routedBy, t.sanction?.by, t.publication?.by, t.opening?.by];
  const officers = orRole(holders(dir, 'tender.draft'), 'procurement-officer');
  const routers = orRole(holders(dir, 'tender.route'), 'procurement-officer');
  const access = orRole(holders(dir, 'staff.assignment.propose'), 'access-administrator');
  const accessName = access[0]?.personId ? nameOf(dir, access[0].personId) + ' (access administrator)' : 'the access administrator';
  const panel = people(d.panel, 'evaluation-panel-member');
  const signers = people(d.sanctioners, 'procurement-sanctioner', [...preparers, ...t.evaluations.map(x => x.personId), t.report?.by]);
  const due = Date.parse(t.bidDueAt), closed = now.getTime() >= due;
  const daysLeft = Math.max(0, Math.ceil((due - now.getTime()) / 86_400_000));
  const liveBids = d.bids.filter(b => b.status === 'received').length;
  const mineDone = (k: string) => t.evaluations.filter(x => x.personId === me).length;
  const stops: PathStop[] = [
    { n: 1, key: 'prepare', title: 'Prepare the tender', who: officers, mine: d.can.draft || d.can.route, state: at('routed') ? 'done' : 'now',
      detail: 'Write what the work is, list the quantities with estimated rates, and set the closing date for bids. When it is ready, send it for sanction.',
      status: at('routed') ? 'Done by ' + nameOf(dir, t.draftedBy) : undefined, action: { label: 'Send for sanction', href: tenderDrawer(t.id, 'lifecycle') } },
    { n: 2, key: 'sanction', title: 'Sanction the estimate', who: orRole(holders(dir, 'purchase.request.approve', [t.draftedBy, t.routedBy]), 'executive-officer'),
      mine: d.can.sanction && !d.above?.includes('sanction') && !preparers.slice(0, 2).includes(me), state: at('sanctioned') ? 'done' : t.status === 'routed' ? (d.can.sanction && !d.above?.includes('sanction') && !preparers.slice(0, 2).includes(me) ? 'now' : 'waiting') : 'later',
      detail: `The Executive Officer, never the person who prepared it, checks the estimate of ${rupees(t.estimateMinor)} and sanctions it or sends it back to draft.`,
      status: t.sanction ? 'Sanctioned by ' + nameOf(dir, t.sanction.by) : undefined, action: { label: 'Sanction the estimate', href: tenderDrawer(t.id, 'lifecycle') },
      wait: t.status === 'routed' && d.above?.includes('sanction') ? aboveLimitWords : t.status === 'routed' && !d.can.sanction ? 'Nothing to do until it is sanctioned. You will see it here the moment it is.' : undefined },
    { n: 3, key: 'publish', title: 'Publish the notice', who: routers, mine: d.can.route, state: at('published') ? 'done' : t.status === 'sanctioned' ? (d.can.route ? 'now' : 'waiting') : 'later',
      detail: 'Publishing puts the notice on the temple’s public tender page. Bids can be recorded from then until the closing time.',
      status: t.publication ? 'Published ' + day(t.publication.at) : undefined, action: { label: 'Publish the notice', href: tenderDrawer(t.id, 'lifecycle') } },
    { n: 4, key: 'bids', title: closed || at('opened') ? 'Collect sealed bids' : `Collect sealed bids until ${dayTime(t.bidDueAt)}`, who: routers, mine: d.can.route && !closed,
      state: at('opened') || (t.status === 'published' && closed) ? 'done' : t.status === 'published' ? (d.can.route ? 'now' : 'waiting') : 'later',
      detail: `Record each sealed bid as it arrives, with its earnest money. Quotes stay hidden from everyone until the opening. ${t.status === 'published' && !closed ? `Bids close in ${daysLeft} day${daysLeft === 1 ? '' : 's'}.` : ''}`.trim(),
      status: at('opened') || (t.status === 'published') ? `${t.opening?.bids ?? liveBids} bid${(t.opening?.bids ?? liveBids) === 1 ? '' : 's'}` + (t.status === 'published' && !closed ? ' so far' : '') : undefined,
      action: { label: 'Record a sealed bid', href: tenderDrawer(t.id, 'bids') } },
    { n: 5, key: 'open', title: 'Open the bids in front of the panel', who: [...routers, ...panel].slice(0, 4), mine: d.can.route, state: at('opened') ? 'done' : t.status === 'published' && closed ? (d.can.route ? 'now' : 'waiting') : 'later',
      detail: `After the closing time the procurement officer opens the bids with at least ${d.settings.minPanelAtOpening} panel members present, and ticks who was there.`,
      status: t.opening ? `Opened ${day(t.opening.at)} with ${t.opening.present.map(p => nameOf(dir, p)).join(', ')}` : undefined, action: { label: 'Open the bids', href: tenderDrawer(t.id, 'lifecycle') },
      block: t.status === 'published' && panel.length < d.settings.minPanelAtOpening ? `This tender needs ${d.settings.minPanelAtOpening} evaluation panel members and has ${panel.length}. Ask ${e(accessName)} to add panel members for tender ${e(t.code)} on the staff roster.` : undefined },
    { n: 6, key: 'evaluate', title: 'Panel checks each bid', who: orRole(panel, 'evaluation-panel-member'), mine: d.can.evaluate, state: at('evaluated') ? 'done' : t.status === 'opened' ? (d.can.evaluate ? 'now' : 'waiting') : 'later',
      detail: `Each panel member first says whether they have a link with any bidder, then marks every bid qualified or not with a reason. When at least ${d.settings.minEvaluators} have checked, one of them seals the report; the lowest qualified bid is recommended.`,
      status: t.report ? `Report sealed by ${nameOf(dir, t.report.by)}` : t.status === 'opened' ? `${new Set(t.evaluations.map(x => x.personId)).size} of ${panel.length} panel members have checked` + (d.can.evaluate ? ` · you: ${mineDone('')} of ${liveBids}` : '') : undefined,
      action: { label: 'Check the bids', href: tenderDrawer(t.id, 'evaluation') } },
    { n: 7, key: 'award', title: 'Sign the award', who: orRole(signers, 'procurement-sanctioner'), mine: d.can.award && !d.above?.includes('award') && signers.some(s => s.personId === me),
      state: t.status === 'awarded' ? 'done' : t.status === 'evaluated' ? (d.can.award && !d.above?.includes('award') && signers.some(s => s.personId === me) ? 'now' : 'waiting') : 'later',
      detail: t.report?.recommended ? `Recommended: ${t.report.recommended.vendorName} at ${rupees(t.report.recommended.totalMinor)}. The procurement sanctioner for this tender, who did not prepare, sanction, open or check it, signs or rejects.`
        : 'The procurement sanctioner for this tender, who did not prepare, sanction, open or check it, signs the award or rejects it.',
      status: t.award?.status === 'approved' ? `Awarded to ${t.award.vendorName}, ${rupees(t.award.valueMinor)}` : t.award ? `${t.award.signatures.length} of ${t.award.required} signatures` : undefined,
      action: { label: 'Sign the award', href: tenderDrawer(t.id, 'award') },
      wait: t.status === 'evaluated' && d.above?.includes('award') ? aboveLimitWords : undefined,
      block: t.status === 'evaluated' && !signers.length ? `Nobody can sign: the procurement sanctioners for tender ${e(t.code)} either prepared, sanctioned, opened or checked it, or none is bound to it. Ask ${e(accessName)} to add a procurement sanctioner for tender ${e(t.code)}.` : undefined },
    { n: 8, key: 'contract', title: 'Draft the works contract', who: officers, mine: d.can.draft, state: t.contractId ? 'done' : t.status === 'awarded' ? (d.can.draft ? 'now' : 'waiting') : 'later',
      detail: 'Set the start and end dates, the performance security and the milestones. The contractor then accepts it and the procurement sanctioner signs it.',
      status: t.contractId ? 'Contract drafted' : undefined,
      action: t.contractId ? { label: 'Open the contract', href: '/temple/tenders/contracts/' + encodeURIComponent(t.contractId) } : { label: 'Draft the works contract', href: tenderDrawer(t.id, 'award') } },
  ];
  if (!d.settings.sanctionRequired) stops[1] = { ...stops[1]!, title: 'Sanction (not needed under the current rules)', state: at('routed') ? 'done' : 'later', mine: false };
  if (t.status === 'cancelled') return stops.map(s => ({ ...s, state: s.state === 'done' ? 'done' : 'later' }));
  return stops;
}
export function tenderCard(d: TenderView, dir: Directory, now: Date, more: string) {
  const t = d.tender;
  const stops = tenderStops(d, dir, now);
  if (t.status === 'cancelled') return guidedCard(dir, stops, { kicker: 'Tender ' + t.number, lead: `Cancelled ${day(t.cancelled?.at)}${t.cancelled ? ' by ' + nameOf(dir, t.cancelled.by) + ': “' + t.cancelled.reason + '”' : ''}`, more, moreLabel: 'More details: the tender, bids, history', attr: `data-tender-path="cancelled"` });
  const current = stops.find(s => s.state === 'now' || s.state === 'waiting');
  return guidedCard(dir, stops, { kicker: 'Tender ' + t.number + ' · ' + t.code, more, moreLabel: 'More details: the tender, bids, history',
    lead: t.contractId ? 'Awarded and contracted. The works continue on the contract page.' : undefined, attr: `data-tender-path="${e(current?.key ?? 'done')}:${e(current?.state ?? 'done')}"` });
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// A contract: its stage, and the list of what is waiting now and who has it.
type ContractView = { above?: string[]; contract: WorksContract; measurements: WorksMeasurement[]; bills: WorksBill[]; amendments: { id: string; number: string; status: string; proposedBy: string; kind: string; reason: string }[];
  can: Record<string, boolean>; personId: string; mode: string; settings: { contractorAcknowledges: boolean }; delayed: string[]; today: string };
export const contractDrawer = (id: string, panel: string) => '/temple/tenders/contracts/' + encodeURIComponent(id) + '/' + panel;
export type WaitRow = { key: string; title: string; detail: string; who: Who[]; mine: boolean; href: string; action: string; late?: boolean };

export function contractRows(v: ContractView, dir: Directory): WaitRow[] {
  const c = v.contract, me = v.personId, rows: WaitRow[] = [];
  const vendor: Who = { role: 'works-contractor', label: c.vendorName };
  const signers = orRole(holders(dir, 'tender.award', [c.draftedBy]), 'procurement-sanctioner');
  const certifiers = (except?: string) => orRole(holders(dir, 'work.order.certify', [except]), 'works-certifier');
  const engineers = orRole(holders(dir, 'work.order.assign'), 'maintenance-supervisor');
  const accountants = orRole(holders(dir, 'contract.invoice.record'), 'accountant');
  const releasers = orRole(holders(dir, 'contract.payment.release'), 'accountant');
  const officers = orRole(holders(dir, 'tender.draft'), 'procurement-officer');
  const item = (code: string) => c.items.find(i => i.code === code)?.description ?? code;
  if (c.status === 'draft' && !c.acceptance) rows.push({ key: 'accept', title: 'Contractor accepts the contract', detail: `${c.vendorName} signs the contract (simulated e-sign).`, who: [vendor], mine: !!v.can.contractor, href: contractDrawer(c.id, 'lifecycle'), action: 'Accept the contract' });
  if (c.status === 'draft' && c.acceptance) rows.push({ key: 'execute', title: 'Sign the contract for the temple', detail: `Accepted by ${c.acceptance.signatory}. The procurement sanctioner, who did not draft it, now signs it; work can start once it is signed.`, who: signers,
    mine: !!v.can.award && c.draftedBy !== me && !v.above?.includes('execute:' + c.id), href: contractDrawer(c.id, 'lifecycle'), action: 'Sign the contract' });
  if (c.status === 'active') {
    for (const m of v.measurements) {
      if (m.status === 'recorded' && v.settings.contractorAcknowledges) rows.push({ key: 'ack:' + m.number, title: `Measurement ${m.number}: ${m.quantity} of ${item(m.itemCode)}`, detail: `${m.location}, measured ${m.day} by ${nameOf(dir, m.recordedBy)}. The contractor confirms the quantity.`,
        who: [vendor], mine: !!v.can.contractor, href: contractDrawer(c.id, 'measurements'), action: 'Acknowledge the measurement' });
      if (m.status === 'acknowledged' || (m.status === 'recorded' && !v.settings.contractorAcknowledges)) rows.push({ key: 'check:' + m.number, title: `Measurement ${m.number}: ${m.quantity} of ${item(m.itemCode)}`,
        detail: `${m.location}. A works certifier, not the person who measured, checks it on site and certifies or rejects it.`, who: certifiers(m.recordedBy), mine: !!v.can.certify && m.recordedBy !== me && !v.above?.includes(m.id), href: contractDrawer(c.id, 'measurements'), action: 'Check the measurement' });
    }
    for (const m of c.milestones) {
      const late = v.delayed.includes(m.id);
      if (m.status === 'open' && m.progress < 100) rows.push({ key: 'progress:' + m.name, title: `Milestone “${m.name}”: ${m.progress}% done`, detail: `Due ${m.dueDay}${late ? ', and late' : ''}. The site engineer records progress.`, who: engineers, mine: !!v.can.engineer, href: contractDrawer(c.id, 'milestones'), action: 'Record progress', late });
      if (m.status === 'open' && m.progress >= 100) rows.push({ key: 'claim:' + m.name, title: `Milestone “${m.name}” is 100% done`, detail: 'The contractor claims it as complete.', who: [vendor], mine: !!v.can.contractor, href: contractDrawer(c.id, 'milestones'), action: 'Claim completion', late });
      if (m.status === 'claimed') rows.push({ key: 'certify:' + m.name, title: `Milestone “${m.name}” claimed`, detail: 'A works certifier, not the person who recorded the progress, inspects it and certifies it or returns it.', who: certifiers(m.progressBy), mine: !!v.can.certify && m.progressBy !== me && !v.above?.includes(m.id), href: contractDrawer(c.id, 'milestones'), action: 'Certify the milestone', late });
    }
    const billable = v.measurements.filter(m => m.status === 'certified');
    if (billable.length && v.mode === 'temple') rows.push({ key: 'bill', title: `${billable.length} certified measurement${billable.length === 1 ? '' : 's'} not billed yet`, detail: 'The accountant records a running bill; the retention is held back.', who: accountants, mine: !!v.can.billRecord, href: contractDrawer(c.id, 'bills'), action: 'Record a running bill' });
    const done = c.milestones.length && c.milestones.every(m => m.status === 'certified');
    if (done) rows.push({ key: 'complete', title: 'Every milestone is certified', detail: 'A works certifier issues the completion certificate. The defect liability period starts then.', who: certifiers(), mine: !!v.can.certify && !v.above?.includes('complete:' + c.id), href: contractDrawer(c.id, 'lifecycle'), action: 'Issue the completion certificate' });
  }
  for (const b of v.bills) {
    if (b.status === 'recorded') rows.push({ key: 'approve:' + b.number, title: `Bill ${b.number}: ${rupees(b.netMinor)} to pay`, detail: `Recorded by ${nameOf(dir, b.recordedBy)}. Someone with payment approval, not the person who recorded it, approves or rejects it.`,
      who: orRole(holders(dir, 'contract.payment.approve', [b.recordedBy]), 'finance-approver'), mine: !!v.can.billApprove && b.recordedBy !== me && !v.above?.includes(b.id), href: contractDrawer(c.id, 'bills'), action: 'Approve the bill' });
    if (b.status === 'approved' || b.status === 'payout_failed') rows.push({ key: 'release:' + b.number, title: `Bill ${b.number} approved: ${rupees(b.netMinor)}`, detail: b.status === 'payout_failed' ? 'The last payment attempt failed. The accountant tries again.' : 'The accountant releases the payment (simulated).',
      who: releasers, mine: !!v.can.billRelease, href: contractDrawer(c.id, 'bills'), action: b.status === 'payout_failed' ? 'Try the payment again' : 'Release the payment' });
  }
  for (const a of v.amendments.filter(x => x.status === 'pending')) rows.push({ key: 'amend:' + a.number, title: `Change ${a.number} proposed`, detail: `“${a.reason}” Proposed by ${nameOf(dir, a.proposedBy)}. The procurement sanctioner, if they did not propose it, approves or rejects it.`,
    who: orRole(holders(dir, 'tender.award', [a.proposedBy]), 'procurement-sanctioner'), mine: !!v.can.award && a.proposedBy !== me && !v.above?.includes(a.id), href: contractDrawer(c.id, 'amendments'), action: 'Decide the change' });
  if (c.status === 'completed') rows.push({ key: 'close', title: 'Close the contract', detail: `After the defect liability period (until ${c.completion?.dlpUntil ?? ''}) a works certifier closes the contract and the final bill releases the retention.`,
    who: certifiers(), mine: !!v.can.certify && (c.completion?.dlpUntil ?? '9999') <= v.today, href: contractDrawer(c.id, 'lifecycle'), action: 'Close the contract' });
  void officers;
  return rows.sort((a, b) => Number(b.mine) - Number(a.mine));
}

export function contractCard(v: ContractView, dir: Directory, more: string) {
  const c = v.contract, rows = contractRows(v, dir);
  const stages: [string, boolean][] = [['Accepted', !!c.acceptance], ['Signed', !!c.execution || c.status !== 'draft'], ['Work on site', c.status !== 'draft'], ['Completion certificate', !!c.completion], ['Closed', c.status === 'closed']];
  const at = stages.findIndex(([, ok]) => !ok);
  const strip = `<ol class="works-stages" aria-label="Contract stage">${stages.map(([label, ok], i) => `<li data-stage="${ok ? 'done' : i === at ? 'now' : 'later'}">${ok ? '✓ ' : ''}${e(label)}</li>`).join('')}</ol>`;
  const mine = rows.filter(r => r.mine), others = rows.filter(r => !r.mine);
  const row = (r: WaitRow) => `<li class="works-row" data-works-row="${e(r.key)}:${r.mine ? 'mine' : 'waiting'}"><div class="works-row-head"><span class="path-eyebrow">${r.mine ? 'Your turn' : 'Waiting'}${r.late ? ' · late' : ''}</span><b>${e(r.title)}</b><p>${e(r.detail)}</p></div>` +
    whoCards(dir, r.who, r.mine ? 'Others who can also do this' : 'Who has this now', r.mine) +
    (r.mine ? `<a class="button path-action" data-opens-drawer href="${e(r.href)}">${e(r.action)} →</a>` : `<a class="works-look" data-opens-drawer href="${e(r.href)}">See it</a>`) + '</li>';
  const lead = c.status === 'closed' ? 'This contract is closed.' : mine.length ? `${mine.length} thing${mine.length === 1 ? '' : 's'} for you to do` : rows.length ? `Nothing for you now · ${rows.length} with others` : c.status === 'active' ? 'Work is on site. Nothing is waiting on anyone right now.' : 'Nothing is waiting right now.';
  const office = orRole(holders(dir, 'tender.draft'), 'procurement-officer');
  const helpBlock = help(dir, rows[0]?.who ?? [], office);
  const moreBlock = more ? `<details class="path-more"><summary>More details: items, milestones, money, history</summary><div class="path-more-body">${more}</div></details>` : '';
  return `<section class="eticket-path works-card" data-works-card="${mine.length}:${rows.length}"><header class="path-top"><div><span class="path-kicker">Contract ${e(c.number)} · ${e(c.vendorName)}</span><p class="path-lead">${e(lead)}</p></div>` +
    `<span class="path-count"><strong>${rupees(c.valueMinor)}</strong></span></header>${strip}` +
    (rows.length ? `<ol class="works-rows">${[...mine, ...others].map(row).join('')}</ol>` : '') + helpBlock + moreBlock + '</section>';
}

// ---------------------------------------------------------------------------------------------------------------------------------------------
// The board: what needs the viewer, then one line per tender and contract with its stage and who has it.
type BoardTender = Tender & { bids: number };
export function tenderLine(t: BoardTender, dir: Directory, now: Date, pendingSanction: boolean, can: Record<string, boolean>, me: string) {
  const closed = now.getTime() >= Date.parse(t.bidDueAt);
  const who = (permission: string, except: (string | undefined)[] = []) => holders(dir, permission, except).map(h => nameOf(dir, h.personId)).slice(0, 2).join(' or ');
  const stage: Record<string, [string, string, boolean]> = {
    draft: ['Being prepared', who('tender.draft'), !!can.draft],
    routed: ['Waiting for sanction', who('purchase.request.approve', [t.draftedBy, t.routedBy]), pendingSanction],
    sanctioned: ['Sanctioned, ready to publish', who('tender.route'), !!can.route],
    published: closed ? ['Bids closed, ready to open', who('tender.route'), !!can.route] : [`Open for bids until ${dayTime(t.bidDueAt)} · ${t.bids} so far`, who('tender.route'), false],
    opened: ['Panel is checking the bids', 'the evaluation panel', !!can.evaluate],
    evaluated: ['Waiting for the award signature', 'the procurement sanctioner', !!can.award],
    awarded: [t.contractId ? 'Awarded and contracted' : 'Awarded, contract to draft', t.contractId ? '' : who('tender.draft'), !t.contractId && !!can.draft],
    cancelled: ['Cancelled', '', false],
  };
  const [text, holder, mine] = stage[t.status] ?? [t.status, '', false];
  void me;
  return { text, holder, mine };
}
