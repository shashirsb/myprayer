// Festival Control (module 13) pages in the E-tickets and Donations look: "Festival control today" is a list of jobs for the person, the decisions that
// wait for them (with named approvers), four numbers, the festivals and the people. Presentation only: every button opens a full page that holds the same
// form, and every form posts the same fields to the same endpoints (src/festival*.ts authorize and decide everything). The same list feeds the bell
// (src/workload.ts), so the module page, the item page and the bell always agree on who must decide what.
//
// Approvals: whoever may decide an item (the EO of an EO-final temple, or the person holding the approval power) sees Approve and Send back on this page,
// on the item's own page and in the bell. The person who asked never decides their own request: they see who it is waiting for, by name.
import { AccessError } from './access.ts';
import { escapeHtml } from './drawer.ts';
import { chip } from './layout.ts';
import { card, btn, dark, job, tile, plural } from './amenities-board.ts';
import { dayLabel, datesLabel, holders } from './festival-ux.ts';
import type { Directory } from './festival-ux.ts';
import { roleLabel } from './module-milestones.ts';
import { rupees } from './fund-policy.ts';
import type { HospitalityServices } from './hospitality-services.ts';

const e = escapeHtml;
export const festivalHome = '/temple/festivals';
const fUrl = (id: string, panel?: string, q?: Record<string, string>) => festivalHome + '/' + encodeURIComponent(id) + (panel ? '/' + panel : '') + (q ? '?' + new URLSearchParams(q) : '');
const extUrl = (id: string) => '/temple/festival-extensions/' + encodeURIComponent(id);
export type FestivalWorkHost = Pick<HospitalityServices, 'festival' | 'festivalOps' | 'festivalExtensions' | 'festivalPlanning' | 'festivalReview'>;
type Overview = Awaited<ReturnType<FestivalWorkHost['festival']['overview']>>;
const statusLabels: Record<string, string> = { draft: 'Draft', pending: 'Awaiting approval', approved: 'Approved', live: 'Live', closed: 'Closed', cancelled: 'Cancelled' };
export const festivalStatusChip = (s: string) => chip(statusLabels[s] ?? s, s === 'live' ? 'danger' : s === 'approved' || s === 'closed' ? 'ok' : s === 'cancelled' ? 'neutral' : 'warn');

// ---- What waits for this person ----
export type FestivalTodo = { kind: string; festival: string; title: string; detail: string; href: string; action: string; urgent?: boolean; decide?: [string, string]; count?: number; by?: string };
export type FestivalWork = { decisions: FestivalTodo[]; jobs: FestivalTodo[]; waiting: [string, string][] };
// A record that goes through the workflow check (src/workload.ts decisionReady): not yet waiting on a first check, never the person who made or checked it.
const ready = (record: object, person: string) => { const c = (record as { workflowCheck?: { state: string; by?: string; maker?: string } }).workflowCheck; return !c || (c.state !== 'waiting' && c.by !== person && c.maker !== person); };
const optional = async <T>(run: () => Promise<T>): Promise<T | null> => { try { return await run(); } catch (error) { if (error instanceof AccessError) return null; throw error; } };

// The people who decide: named, never a code. Everyone who holds the approving role except the viewer; the EO when nobody else does.
export function approverNames(dir: Directory, me: string) {
  const names = [...new Set(holders(dir, dir.approverRoles).filter(({ p }) => p.personId !== me && !p.you).map(({ p }) => p.name))];
  const eo = [...new Set(holders(dir, ['executive-officer']).filter(({ p }) => p.personId !== me && !p.you).map(({ p }) => p.name))];
  const list = names.length ? names : eo;
  return list.length ? list.slice(0, 2).join(' or ') + (list.length === 1 && eo[0] === list[0] ? ' (EO)' : '') : 'the Executive Officer';
}
const eoWords = (dir: Directory, me: string) => { const n = holders(dir, ['executive-officer']).find(({ p }) => p.personId !== me && !p.you)?.p.name; return n ? `${n} (EO)` : 'the Executive Officer'; };

// Every decision and job of the viewer across the temple's festivals. One reader for the Today page and the bell.
export async function festivalWork(h: FestivalWorkHost, session: string, v: Overview, dir: Directory, only?: string): Promise<FestivalWork> {
  const out: FestivalWork = { decisions: [], jobs: [], waiting: [] };
  const me = v.personId, who = (id: string) => dir.byId.get(id)?.name ?? 'a colleague';
  const approvers = approverNames(dir, me), eo = eoWords(dir, me);
  if (v.mode !== 'temple') {
    for (const f of v.festivals.filter(x => x.status === 'live' || x.status === 'approved'))
      out.jobs.push({ kind: 'shift', festival: f.id, title: f.status === 'live' ? `${f.name} is live` : `${f.name}: your shifts`, detail: f.status === 'live' ? 'Check in at your post, count the crowd and report problems.' : 'The control room puts people on shifts. Your next shift shows here.', href: fUrl(f.id), action: f.status === 'live' ? 'Open your shift' : 'See your shifts', urgent: f.status === 'live' });
    return out;
  }
  for (const f of v.festivals) {
    if (f.status === 'cancelled' || (only && f.id !== only)) continue;
    if (f.status === 'draft') { if (v.can.configure) out.jobs.push({ kind: 'draft', festival: f.id, title: `Get the plan ready: ${f.name}`, detail: 'Add zones and phone numbers, then send it for approval.', href: fUrl(f.id), action: 'Get the plan ready' }); continue; }
    const initiator = f.submittedBy ?? f.draftedBy;
    if (f.status === 'pending') {
      if (v.can.approve && initiator !== me && ready(f, me)) out.decisions.push({ kind: 'plan', festival: f.id, by: who(initiator), title: `Festival plan · ${f.name}`, detail: `Sent by ${who(initiator)}. Approve it so the control room can roster shifts, or send it back with what to change.`, href: fUrl(f.id), action: 'Decide', decide: ['Approve the plan', 'Send back'] });
      else if (initiator === me) out.waiting.push([`Festival plan · ${f.name}`, `Waiting for ${approvers} to approve it.`]);
    }
    const d = await optional(() => h.festivalOps.detail(session, f.id));
    const ext = f.status === 'pending' ? null : await optional(() => h.festivalExtensions.overview(session, f.id));
    if (d && f.status !== 'pending') {
      const acts = d.can.configure || d.can.control || d.can.decide;
      if (d.settings.noticeIndependentPublish) for (const n of d.notices.filter(x => x.status === 'draft')) {
        if (acts && n.draftedBy !== me) out.decisions.push({ kind: 'notice', festival: f.id, by: who(n.draftedBy), title: `Festival notice · ${n.number}`, detail: `${f.name}: ${who(n.draftedBy)} drafted this notice. Publish it so devotees and staff see it.`, href: fUrl(f.id, 'notices'), action: 'Publish', decide: ['Publish the notice', 'Leave it as a draft'] });
        else if (n.draftedBy === me) out.waiting.push([`Notice ${n.number}: ${n.topic}`, `Waiting for ${approvers} to publish it.`]);
      }
      if (f.status === 'approved' && d.can.control) out.jobs.push({ kind: 'approved', festival: f.id, title: `${f.name} is approved`, detail: d.shifts.length ? `${d.shifts.length} shifts planned. Go live from ${dayLabel(f.startDay)}.` : 'Put crowd marshals and volunteers on shifts, then go live.', href: fUrl(f.id), action: 'Get people ready' });
      if (f.status === 'live' && d.can.control) {
        const open = d.incidents.filter(i => i.status === 'open'), red = d.board.filter(z => z.held || (z.last && !z.stale && z.last.level === 'red')), thin = d.shifts.filter(s => s.status === 'open' && s.day >= d.today && s.assignees.length < s.headcount);
        if (open.length) out.jobs.push({ kind: 'incident', festival: f.id, title: `${plural(open.length, 'problem')} not answered at ${f.name}`, detail: 'Someone reported it and is waiting. Acknowledge it, then escalate or resolve.', href: fUrl(f.id, 'incidents'), action: 'Open problems', urgent: true, count: open.length });
        if (red.length) out.jobs.push({ kind: 'zone', festival: f.id, title: `${plural(red.length, 'zone')} red or held at ${f.name}`, detail: red.map(z => z.zone.name).join(', ') + '. Take a queue action.', href: fUrl(f.id, 'crowd'), action: 'Take a queue action', urgent: true, count: red.length });
        if (thin.length) out.jobs.push({ kind: 'shifts', festival: f.id, title: `${plural(thin.length, 'shift')} not full at ${f.name}`, detail: 'Put people on them before the shift starts.', href: fUrl(f.id, 'shifts'), action: 'Put people on shifts', count: thin.length });
        const overdue = d.requests.filter(r => r.state === 'overdue');
        if (overdue.length) out.jobs.push({ kind: 'cleaning', festival: f.id, title: `${plural(overdue.length, 'cleaning request')} overdue at ${f.name}`, detail: 'Sanitation has not finished what you asked for.', href: fUrl(f.id, 'sanitation'), action: 'Open cleaning requests', count: overdue.length });
      } else if (f.status === 'live') out.jobs.push({ kind: 'live', festival: f.id, title: `${f.name} is live`, detail: 'Problems reported, red zones and empty shifts show on its page.', href: fUrl(f.id), action: 'Open the festival' });
    }
    if (ext && ext.mode === 'reader') {
      const base = extUrl(f.id);
      for (const a of ext.announcements.filter(x => x.status === 'awaiting-approval')) {
        if ((ext.can.control || ext.can.configure || ext.can.decide) && a.draftedBy !== me) out.decisions.push({ kind: 'announcement', festival: f.id, by: who(a.draftedBy), title: `Festival announcement · ${a.number}`, detail: `${f.name}: ${who(a.draftedBy)} wants it played on the loudspeakers. A second person approves a routine announcement first.`, href: base, action: 'Decide', decide: ['Approve', 'Reject'] });
        else if (a.draftedBy === me) out.waiting.push([`Announcement ${a.number}`, `Waiting for ${approvers} to approve it.`]);
      }
      for (const p of ext.priceLists.filter(x => x.status === 'draft')) {
        if (ext.can.approve && p.draftedBy !== me) out.decisions.push({ kind: 'prices', festival: f.id, by: who(p.draftedBy), title: `Counter prices ${p.number}`, detail: `${f.name}: ${who(p.draftedBy)} wants these prices used at the counters (${p.items.length} items). Nothing is sold until you approve.`, href: base, action: 'Decide', decide: ['Approve', 'Reject'] });
        else if (p.draftedBy === me) out.waiting.push([`Counter prices ${p.number}`, `Waiting for ${approvers} to approve them.`]);
      }
      for (const s of ext.sales.filter(x => x.status === 'void-requested')) {
        if ((ext.can.control || ext.can.decide) && s.by !== me && (!ext.settings.voidIndependent || s.void?.requestedBy !== me)) out.decisions.push({ kind: 'void', festival: f.id, by: who(s.by), title: `Counter void · ${s.number}`, detail: `${f.name}: the counter asks to cancel it. Void it or keep the sale.`, href: base, action: 'Decide', decide: ['Void the sale', 'Keep the sale'] });
        else if (s.void?.requestedBy === me) out.waiting.push([`Cancel sale ${s.number}`, `Waiting for ${eo} or the control room to decide.`]);
      }
      for (const c of ext.sessions) if (c.close?.status === 'variance-pending' && ext.can.control && c.close.declaredBy !== me)
        out.decisions.push({ kind: 'variance', festival: f.id, by: who(c.close.declaredBy), title: `Cash difference at counter ${c.counter} (${rupees(c.close.varianceMinor)})`, detail: `${f.name}: the cashier declared a different amount than the sales show. Accept the difference or ask for a recount.`, href: base, action: 'Decide', decide: ['Accept the difference', 'Ask for a recount'] });
      const plan = await optional(() => h.festivalPlanning.overview(session, f.id));
      if (plan) for (const r of plan.reviews.filter(x => x.status === 'awaiting-confirmation' && plan.can.approve && x.resolution?.by !== me))
        out.decisions.push({ kind: 'calendar', festival: f.id, title: `Calendar change ${r.number}`, detail: `${f.name}: the plan was kept although the calendar moved. Confirm keeping it, or return it for realignment.`, href: base, action: 'Decide', decide: ['Confirm', 'Return'] });
    }
    if (f.status === 'closed') {
      const r = await optional(() => h.festivalReview.review(session, f.id));
      const rv = r?.review;
      if (rv?.status === 'pending' && r?.can.decide) out.decisions.push({ kind: 'review', festival: f.id, title: `After-action review of ${f.name}`, detail: 'The review is written and sent. Read the findings, then approve it or send it back.', href: fUrl(f.id, 'review'), action: 'Decide', decide: ['Approve the review', 'Send back'] });
      else if (rv?.status === 'pending') out.waiting.push([`After-action review of ${f.name}`, `Waiting for ${approvers} to approve it.`]);
      else if (r?.can.save) out.jobs.push({ kind: 'review', festival: f.id, title: rv ? `Finish the review of ${f.name}` : `Write the review of ${f.name}`, detail: rv?.status === 'returned' ? 'It was sent back for changes.' : 'What went well, what did not, and who fixes each finding.', href: fUrl(f.id, 'review'), action: rv ? 'Open the review' : 'Write the review' });
    }
  }
  const rank = (t: FestivalTodo) => t.urgent ? 0 : 1;
  out.jobs.sort((a, b) => rank(a) - rank(b));
  return out;
}
export const workCount = (w: FestivalWork) => w.decisions.length + w.jobs.length;

// ---- Small building blocks ----
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]!.toUpperCase()).join('');
const personTile = (name: string, what: string, role: string, phone?: string) => `<div class="am-person" data-person-role="${e(role)}"><span aria-hidden="true">${e(initials(name))}</span><div><b>${e(name)}</b><small>${e(what)}${phone ? ' · ' + e(phone) : ''}</small></div></div>`;
export function whoDoesWhat(dir: Directory, me: string) {
  const seen = new Set<string>([me]), cards: string[] = [];
  const add = (roles: string[], what: string, max = 3) => { for (const { p, role } of holders(dir, roles).slice(0, max)) { if (seen.has(p.personId) || p.you) continue; seen.add(p.personId); cards.push(personTile(p.name, what, role, p.phone)); } };
  add(['festival-administrator'], 'Festival administrator: plans festivals, drafts notices and prices, writes the review');
  add(dir.configureRoles.filter(r => r !== 'executive-officer'), 'Plans the festival and writes the review');
  add(dir.controlRoles, 'Control room: rosters shifts, goes live, answers problems, takes queue actions');
  add(['executive-officer'], 'EO: approves plans, notices, announcements, prices and reviews; decides cancelled sales and large amounts', 1);
  add(['crowd-worker'], 'Crowd marshal: counts the crowd and reports problems at a post', 4);
  add(['volunteer'], 'Volunteer: helps at a post on a shift', 4);
  const more = cards.length - 9;
  return cards.length ? `<div class="am-people">${cards.slice(0, 9).join('')}</div>${more > 0 ? `<p class="note">and ${more} more. The Org chart lists everyone.</p>` : ''}` : '<p class="pa-none">Nobody is on the roster for festivals yet.</p>';
}
const todoRow = (t: FestivalTodo) => job(t.title, t.detail, t.decide ? `<span class="am-two-btn">${dark(t.decide[0], t.href)}${btn(t.decide[1], t.href)}</span>` : t.urgent ? dark(t.action, t.href) : btn(t.action, t.href), `data-wait="${e(t.kind)}"${t.urgent ? ' data-urgent' : ''}${t.decide ? ' data-decide' : ''}`);
const firstName = (name: string) => name.split(' ')[0] ?? name;

// ---- Festival control today ----
export function festivalsToday(v: Overview, work: FestivalWork, dir: Directory, listTable: string, moduleNote: string, rules: string) {
  const full = v.mode === 'temple', { decisions, jobs, waiting } = work;
  const askers = [...new Set(decisions.map(d => d.by).filter((n): n is string => !!n && n !== 'a colleague'))].map(firstName);
  const lead = decisions.length ? `Each opens on its own page with a short note. ${askers.length ? askers.slice(0, 2).join(' and ') + ' asked, so' : 'You were not the one who asked, so'} the decision is yours.` : 'Nothing is waiting for your decision.';
  const items = [...decisions, ...jobs];
  const first = card(decisions.length ? 'Decisions for you' : full ? 'Do these first' : 'Your shifts', (decisions.length ? `<p class="pa-lead">${e(lead)}</p>` : '') +
    (items.length ? items.map(todoRow).join('') : `<p class="pa-none" data-festival-waiting="0">${full ? 'Nothing is waiting for you right now.' : 'You have no shift in a live festival right now. The control room puts people on shifts.'}</p>`), 'data-pa="first" data-festival-waiting="' + items.length + '"');
  const mine = waiting.length ? card('Waiting for someone else', waiting.map(([t, d]) => job(t, d, chip('Not yours to decide', 'neutral'))).join(''), 'data-pa="mine"') : '';
  const live = v.festivals.filter(f => f.status === 'live'), pending = v.festivals.filter(f => f.status === 'pending'), planning = v.festivals.filter(f => f.status === 'draft' || f.status === 'approved');
  const closedNoReview = v.festivals.filter(f => f.status === 'closed' && (!f.review || f.review.status !== 'approved'));
  const tiles = full ? `<div class="pa-tiles" data-pa="tiles">${tile('Live now', live.length, live.length ? live[0].name : 'no festival live', festivalHome + '#plans')}${tile('Plans in preparation', planning.length, planning.length ? 'draft or approved' : 'none', festivalHome + '#plans')}` +
    `${tile('Awaiting approval', pending.length, pending.length ? 'with the approver' : 'none', festivalHome + '#plans')}${tile('Reviews to finish', closedNoReview.length, closedNoReview.length ? 'after the festival' : 'none', festivalHome + '#plans')}</div>` : '';
  const buttons = `<p class="pa-actions">${v.can.configure ? btn('New festival plan', festivalHome + '/new', true, 'data-new-festival') : ''}${btn('Notifications', festivalHome + '/notifications', false, 'data-festival-inbox')}</p>`;
  const festivals = card('Festivals', listTable + buttons, 'data-pa="festivals" id="plans"');
  const lines = v.can.configure ? 'You plan the festival, draft notices and prices, and write the review. The EO approves what you send.'
    : v.can.control ? 'You roster shifts, go live, answer problems and take queue actions. The EO approves plans, notices and reviews.'
      : v.can.approve || v.can.decide ? `${eoWords(dir, v.personId).replace(/^the /, 'The ')} approves plans, notices, announcements, prices and reviews, and decides cancelled sales.` : '';
  const who = full ? card('Who does what in festivals', (lines ? `<p class="pa-lead">${e(lines)}</p>` : '') + whoDoesWhat(dir, v.personId), 'data-pa="who"') : '';
  return `<div class="pa-page" data-am-page="festival-today" data-festival-board>${moduleNote}${first}${mine}${tiles}${festivals}${who}${rules}</div>`;
}
export { datesLabel, roleLabel, dayLabel };

// On a festival's own page: what waits for this person on this festival, and what they asked for and wait on (the plan itself has its own card).
export function festivalPageWork(work: FestivalWork, festival: string) {
  const mine = work.decisions.filter(d => d.festival === festival && d.kind !== 'plan');
  const waits = work.waiting.filter(([t]) => !/^Plan for /.test(t));
  if (!mine.length && !waits.length) return '';
  return card(mine.length ? 'Decisions for you on this festival' : 'Waiting for someone else', mine.map(todoRow).join('') + waits.map(([t, d]) => job(t, d, chip('Not yours to decide', 'neutral'))).join(''), 'data-pa="festival-work"');
}
