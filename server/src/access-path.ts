// "Give a person a role": the Staff and roster page as one guided path (Identity and Access, Phase 2). Presentation only: every form
// posts to the same endpoint with the same fields as before (src/staff-view.ts builds them), and every rule (who may confirm or approve,
// separation of duties, Ministry review) stays in src/access.ts. This file only names the people who act next, with their work mobile,
// and orders the page around the viewer's own next step. It reuses the person cards of the "Open e-ticketing" path (src/eticket-path.ts).
import { escapeHtml } from './drawer.ts';
import { personCard, phoneText, roleEmptyCard } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import { roleLabel } from './module-milestones.ts';

const e = escapeHtml;
export type Directory = Map<string, Person>;
// Everyone the page may name, by login and by person id: the temple's role holders and the district's Deputy Commissioners.
export function directory(people: People): Directory {
  const map: Directory = new Map();
  for (const list of Object.values(people)) for (const p of list) if (p.login && !map.has(p.login)) map.set(p.login, p);
  return map;
}
export const nameOf = (dir: Directory, id?: string) => id ? dir.get(id)?.name ?? id : '';
const day = (d?: Date) => d ? new Date(d).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' }) : '';
const phoneHref = (phone: string) => 'tel:' + (phone.startsWith('+') ? phone : '+91' + phone.replace(/\D/g, ''));

// The stops a role goes through, with the people who hold each step now. Rendered as a compact strip at the top of the page.
// Roles and approvals simplification (docs/design/Temple-approval-routing.md, RS-5): the access administrator asks and the Executive
// Officer approves an internal hire; no separate checker is named. A request that does wait for a check (a contractor's worker) says so on
// its own card, naming another access administrator.
export const stopsFor = (ministryNamed: boolean) => [
  { n: 1, title: 'Add the person', role: 'access-administrator', note: 'Name, sign-in name, temporary password' },
  { n: 2, title: 'Choose their role', role: 'access-administrator', note: 'Role, counter if needed, end date' },
  { n: 4, title: 'Approve', role: 'executive-officer', note: 'The Executive Officer decides' },
  { n: 5, title: 'District approval', role: 'deputy-commissioner', note: ministryNamed ? 'Only when the Executive Officer asks for it' : 'Only when asked' },
];
function holderLine(people: People, role: string) {
  const list = people[role] ?? [];
  if (!list.length) return `<small class="ap-nobody">Nobody holds this role yet</small>`;
  return list.slice(0, 2).map(p => `<small class="ap-holder">${e(p.name)}${p.you ? ' (you)' : ''}${p.phone ? ` · <a href="${e(phoneHref(p.phone))}">${e(phoneText(p.phone))}</a>` : ''}</small>`).join('');
}
export function stopsStrip(people: People, viewerRole: string) {
  const stops = stopsFor(true);
  return `<section class="access-path" data-access-path aria-label="How a person gets a role">` +
    `<header class="ap-top"><span class="path-kicker">Give a person a role</span><p class="ap-lead">The access administrator asks, the Executive Officer approves. Each step names who does it.</p></header>` +
    `<ol class="ap-stops">${stops.map((s, i) => `<li data-ap-stop="${s.n}"${s.role === viewerRole ? ' data-ap-mine' : ''}><span class="path-mark" data-mark="${s.role === viewerRole ? 'now' : 'later'}" aria-hidden="true">${i + 1}</span>` +
      `<div><b>${e(s.title)}</b><span class="ap-role">${e(roleLabel(s.role))}</span>${holderLine(people, s.role)}</div></li>`).join('')}</ol></section>`;
}

type Request = {
  id: string; state: string; subjectAccountId: string; subject: string; role: string; permissions: string[]; station?: string; validUntil: Date;
  ministryReview?: boolean; eoApprovedBy?: string; correction?: string; returnedBy?: string; proposedBy: string; confirmedBy?: string; approvedBy?: string;
  rejectedBy?: string; createdAt: Date; verificationSkipped?: string;
};
// Which step a request stands at, who holds it, and the one sentence that says so.
export function requestStep(r: Request): { n: number; role: string; label: string; open: boolean } {
  if (r.state === 'proposed') return { n: 3, role: 'access-administrator', label: 'Waiting for a check', open: true };
  if (r.state === 'confirmed' || r.state === 'exception') return { n: 4, role: 'executive-officer', label: r.state === 'exception' ? 'Needs the Executive Officer (no other approver)' : 'Waiting for the Executive Officer', open: true };
  if (r.state === 'ministry') return { n: 5, role: 'deputy-commissioner', label: 'Waiting for the district Deputy Commissioner', open: true };
  if (r.state === 'approved') return { n: 6, role: '', label: 'Approved. They can sign in with this role', open: false };
  if (r.state === 'returned') return { n: 2, role: 'access-administrator', label: 'Sent back for a correction', open: false };
  return { n: 6, role: '', label: r.state === 'rejected' ? 'Rejected' : r.state, open: false };
}
const whatTheyDo: Record<string, string> = {
  'executive-officer': 'approves the role, or sends it back with what to correct.',
  'deputy-commissioner': 'gives the district approval the Executive Officer asked for.',
  'access-administrator': 'proposes a corrected role.',
};

// One request as a card: who it is for, which step it is at, the person who has it now (Call, Copy), and the viewer's own action.
export function requestCard(r: Request, people: People, dir: Directory, subjectName: string, subjectPhone: string | undefined, action: string, viewer: string) {
  const step = requestStep(r);
  // A check is given by someone other than the person who asked.
  const holders = step.role ? (people[step.role] ?? []).filter(p => !(step.n === 3 && p.login === r.proposedBy)) : [];
  const checked = r.state === 'proposed' || (!!r.confirmedBy && !r.verificationSkipped);
  const mine = !!action;
  const marks = [2, ...(checked ? [3] : []), 4, ...(r.ministryReview || r.state === 'ministry' ? [5] : [])].map(n => {
    const state = !step.open && r.state === 'approved' ? 'done' : n < step.n ? 'done' : n === step.n ? (mine ? 'now' : 'waiting') : 'later';
    const label = n === 2 ? 'Asked' : n === 3 ? 'Checked' : n === 4 ? 'Approved' : 'District';
    return `<span class="ap-mini" data-mark="${state}">${state === 'done' ? '✓ ' : ''}${label}</span>`;
  }).join('');
  const by = [`Asked by ${e(nameOf(dir, r.proposedBy))} on ${e(day(r.createdAt))}`, r.confirmedBy ? `checked by ${e(nameOf(dir, r.confirmedBy))}` : '',
    r.eoApprovedBy ? `Executive Officer ${e(nameOf(dir, r.eoApprovedBy))} approved` : '', r.approvedBy ? `approved by ${e(nameOf(dir, r.approvedBy))}` : '',
    r.rejectedBy ? `rejected by ${e(nameOf(dir, r.rejectedBy))}` : ''].filter(Boolean).join(' · ');
  const role = `${e(roleLabel(r.role))}${r.station ? ` · counter or gate ${e(r.station)}` : ''}`;
  const head = `<header class="ap-card-head"><span class="person-avatar" aria-hidden="true">${e(subjectName.split(/\s+/).slice(0, 2).map(w => w[0] ?? '').join('').toUpperCase())}</span>` +
    `<div><h4>${e(subjectName)} <span class="ap-as">as ${role}</span></h4><p class="ap-by">${by}</p>` +
    (subjectPhone ? `<p class="ap-by"><a href="${e(phoneHref(subjectPhone))}">Call ${e(subjectName)} · ${e(phoneText(subjectPhone))}</a></p>` : '') + `</div></header>`;
  const status = `<p class="ap-status"><span class="ap-eyebrow" data-tone="${mine ? 'now' : step.open ? 'waiting' : r.state === 'approved' ? 'done' : 'stop'}">${mine ? 'Your turn' : e(step.label)}</span>${marks}</p>`;
  const correction = r.correction ? `<p class="ap-correction"><b>What to correct:</b> ${e(r.correction)}${r.returnedBy ? ` (${e(nameOf(dir, r.returnedBy))})` : ''}. Choose a role again for this person with the correction.</p>` : '';
  let who = '';
  if (step.open && !mine) {
    who = `<div class="path-who"><b>Who has it now</b><div class="person-grid">${holders.length ? holders.slice(0, 2).map(p => personCard(p, step.role)).join('') : roleEmptyCard(step.role)}</div></div>` +
      `<p class="path-wait"><b>What happens next</b> ${step.n === 3 ? 'Another access administrator checks that the person and the role are right, then it goes to the Executive Officer.'
        : `The ${e(roleLabel(step.role).toLowerCase())} ${e(whatTheyDo[step.role] ?? 'decides.')}`}` +
      (r.proposedBy === viewer ? ' Nothing for you to do until then. If nothing changes in a working day, call them.' : '') + '</p>';
  }
  const act = mine ? `<div class="path-act ap-act">${action}</div>` : '';
  const detail = `<details class="ap-more"><summary>More details</summary><p>Sign-in name <code>${e(r.subject)}</code> · ends ${e(day(r.validUntil))} · ` +
    `${r.permissions.length} permissions: ${e(r.permissions.map(p => p.replaceAll('.', ' ').replaceAll('_', ' ')).join(', '))}</p>` +
    (r.verificationSkipped ? '<p>The person who asked also holds the checking duty, so it went straight to the Executive Officer. The record says so.</p>' : '') + '</details>';
  // The request-state span keeps the markers the guides and desk read (data-staff-person, data-request-state, data-request).
  const marker = `<span hidden data-staff-person="${e(r.subject)}" ${r.state === 'approved' && r.eoApprovedBy ? 'data-ministry-approved ' : ''}data-request-state="${e(r.state)}" data-request="${e(r.id)}"></span>`;
  return `<article class="ap-card eticket-path" data-ap-request="${e(r.id)}:${e(r.state)}"${mine ? ' data-ap-mine' : ''}>${marker}${head}${status}${correction}${who}${act}${detail}</article>`;
}

// The help line every section ends with: who to call for this page's work.
export function helpLine(people: People, viewerRole: string) {
  const admin = (people['access-administrator'] ?? []).find(p => !p.you);
  const eo = (people['executive-officer'] ?? []).find(p => !p.you);
  const who = viewerRole === 'access-administrator' ? eo && { p: eo, role: 'executive-officer' } : admin ? { p: admin, role: 'access-administrator' } : eo && { p: eo, role: 'executive-officer' };
  const call = who ? `Call ${e(who.p.name)} (${e(roleLabel(who.role))})${who.p.phone ? ` on <a href="${e(phoneHref(who.p.phone))}">${e(phoneText(who.p.phone))}</a>` : ''}.`
    : 'Call the Ministry office for your district.';
  return `<details class="path-help ap-help"><summary>Need help?</summary><p>${call} Say who the request is for and which step it shows.</p>` +
    `<p>There is no ticket desk for staff yet; a phone call is the way.</p></details>`;
}
