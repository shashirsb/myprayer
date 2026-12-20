// Temple institutions (Module 19): the guided layer on top of the existing screens. Presentation only: it reads the same overviews the
// service pages already load, names the people who act next from the roster (access.roleHolders, read-only) and links to the same drawers
// and forms. Nothing here decides anything; every action still posts to the endpoint it always did and the services check every rule.
// The building blocks (person cards with Call and Copy, "Your turn" / "Waiting on" eyebrows, "Need help?", "More details") are the ones of
// the "Open e-ticketing" path (src/eticket-path.ts), reused.
import { escapeHtml } from './drawer.ts';
import { personCard, phoneText, roleEmptyCard } from './eticket-path.ts';
import type { People, Person } from './eticket-path.ts';
import { rupees } from './fund-policy.ts';
import type { Capability } from './institutional-policy.ts';

const e = escapeHtml;
export type { People, Person };
// A read-only lookup of who holds these roles at the viewer's own temple (name and work mobile).
export type Who = (roles: string[]) => Promise<People>;
export const noPeople: Who = async () => ({});

// The temple roles that act in this module (src/institutional-policy.ts permissions, engineering proposal): who prepares, who approves,
// who takes money, who takes applications and enrolments, who teaches. Under EO-final grants the module supervisor prepares and the EO approves.
export const instRoles = ['module-supervisor', 'executive-officer', 'appointed-administrator', 'accountant', 'helpdesk-operator', 'ritual-lead'] as const;
export const roleWords: Record<string, string> = {
  'module-supervisor': 'Sets things up and runs the day', 'executive-officer': 'Approves', 'appointed-administrator': 'Can also approve',
  accountant: 'Takes and pays out money', 'helpdesk-operator': 'Takes applications and enrolments', 'ritual-lead': 'Teaches and marks attendance',
};
export const approverRoles = ['executive-officer', 'appointed-administrator'];
export const preparerRoles = ['module-supervisor'];

// Plain names and one sentence per service. The policy labels (capabilityLabels) stay as they are for the Ministry and the rules.
export const services: Record<Capability, { name: string; does: string; steps: [string, string[]][] }> = {
  mantapa: { name: 'Hall bookings', does: 'Rent the kalyana mantapa for weddings, cultural programmes and community functions.',
    steps: [['Add a hall and its price', preparerRoles], ['Approve the hall', approverRoles], ['Book a programme', preparerRoles], ['Take the advance and balance', ['accountant']], ['Mark as held', preparerRoles]] },
  publications: { name: 'Temple books and media', does: 'Keep a list of the temple’s books, recordings and photographs, and publish them with permission.',
    steps: [['Add a book or recording', preparerRoles], ['Record the permission to publish', preparerRoles], ['Clear it for publishing', approverRoles]] },
  education: { name: 'Classes', does: 'Run classes such as Vedic chanting: enrol students, mark attendance, give certificates.',
    steps: [['Create and open a class', preparerRoles], ['Enrol students', ['helpdesk-operator', 'module-supervisor']], ['Mark attendance each class day', ['ritual-lead']], ['Approve certificates', approverRoles]] },
  goshala: { name: 'Goshala', does: 'Keep the register of cows and other animals, their feed and produce, and sponsorships.',
    steps: [['Register an animal', preparerRoles], ['Log feed and produce each day', preparerRoles], ['Confirm a death or transfer', approverRoles], ['Record sponsorships', ['accountant']]] },
  scholarships: { name: 'Scholarships', does: 'Give scholarships to students: set up a scheme, take applications, check documents, award and pay.',
    steps: [['Set up a scheme', preparerRoles], ['Approve the scheme', approverRoles], ['Take applications', ['helpdesk-operator']], ['Check documents', preparerRoles], ['Award', approverRoles], ['Pay out', ['accountant']]] },
  affiliates: { name: 'Partner hospitals and charities', does: 'List the hospitals, schools and charities the temple supports, with links only.',
    steps: [['Add an institution', preparerRoles], ['Check its link', preparerRoles], ['Review it every few months', approverRoles]] },
};
export const serviceName = (c: string) => c === 'cards' ? 'Public notices' : services[c as Capability]?.name ?? c;
export const stateWords = (s: string) => s === 'active' ? 'Open' : s === 'suspended' ? 'Paused by the Ministry' : s === 'retired' ? 'Closed' : 'Not open yet';

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Work items: what is waiting for the viewer, and what the viewer started that waits for someone else.
// `decide` marks an approval the viewer takes (the labels of its two buttons); `by` is the login of the person who asked.
export type WorkItem = { cap: Capability | 'cards'; title: string; detail?: string; href: string; action: string; by?: string; waitingOn?: string[]; decide?: [string, string]; kind?: string };
type Lists = {
  me: string;
  mantapa?: { halls: { id: string; name: string; status: string; proposedBy: string; pendingTariff?: { proposedBy: string; amountMinor: number } | null }[];
    programmes: { id: string; title: string; status: string; day: string; receivedMinor: number; advanceDueMinor: number; tariffMinor: number; refundDueMinor?: number; refundedMinor?: number }[];
    can: { propose: boolean; decide: boolean; book: boolean; account: boolean; operate: boolean }; today: string; moduleState: string };
  publications?: { publications: { id: string; title: string; status: string; createdBy: string; media?: unknown; rights?: { recordedBy?: string } | null }[]; can: { create: boolean; clear: boolean }; moduleState: string };
  education?: { courses: { id: string; title: string; status: string; teacherPersonId?: string; createdBy: string; enrolled: number }[]; can: { create: boolean; enrol: boolean; teach: boolean; certify: boolean }; moduleState: string };
  goshala?: { animals: { id: string; tag: string; name?: string; pendingEvent: string | null; registeredBy: string; events?: { status: string; type: string; by?: string }[] }[]; can: { register: boolean; confirm: boolean; sponsor: boolean }; moduleState: string };
  scholarships?: { schemes: { id: string; name: string; status: string; proposedBy: string; received: number; verified: number; budgetMinor: number }[];
    applications: { id: string; number: string; status: string; schemeId: string; recordedBy: string; applicant?: { name: string }; award?: { amountMinor: number } | null; disbursedMinor?: number }[];
    can: { propose: boolean; decide: boolean; apply: boolean; verify: boolean; award: boolean; disburse: boolean }; moduleState: string };
  affiliates?: { affiliates: { id: string; name: string; status: string; reviewDue?: string; createdBy?: string }[]; can: { create: boolean; review: boolean }; moduleState: string };
  certificates?: { course: string; title: string; count: number; by?: string }[];
  cards?: { cards: { id: string; number: string; status: string; authoredBy: string; texts: { en?: { title: string } } }[]; can: { author: boolean; publish: boolean } };
};
const url = (b: string, c?: string) => '/temple/institutions/' + b + (c ? '/' + encodeURIComponent(c) : '');

export function workFor(l: Lists): { mine: WorkItem[]; waiting: WorkItem[] } {
  const mine: WorkItem[] = [], waiting: WorkItem[] = [], me = l.me;
  const m = l.mantapa;
  if (m && m.moduleState === 'active') {
    for (const h of m.halls) {
      const by = h.pendingTariff?.proposedBy ?? h.proposedBy;
      const open = h.status === 'proposed' || !!h.pendingTariff;
      if (!open) continue;
      const what = h.status === 'proposed' ? 'Approve the hall ' + h.name : 'Approve the new price for ' + h.name + ' (' + rupees(h.pendingTariff!.amountMinor) + ')';
      if (m.can.decide && by !== me) mine.push({ cap: 'mantapa', title: what, href: url('hall', h.id), action: 'Open and approve', by, decide: ['Approve', 'Send back'], kind: 'hall' });
      else if (by === me) waiting.push({ cap: 'mantapa', title: (h.status === 'proposed' ? 'Hall ' : 'New price for ') + h.name, detail: 'Waiting for approval', href: url('hall', h.id), action: 'Open', waitingOn: approverRoles });
    }
    if (m.can.propose && !m.halls.length) mine.push({ cap: 'mantapa', title: 'Add your first hall', detail: 'Bookings open once the hall and its price are approved.', href: url('new-hall'), action: 'Add a hall' });
    for (const p of m.programmes) {
      if (p.status === 'cancelled') continue;
      const due = p.advanceDueMinor - p.receivedMinor, balance = p.tariffMinor - p.receivedMinor, refund = (p.refundDueMinor ?? 0) - (p.refundedMinor ?? 0);
      if (m.can.account && p.status === 'requested' && due > 0) mine.push({ cap: 'mantapa', title: 'Take the advance of ' + rupees(due) + ' for ' + p.title, detail: 'Programme on ' + p.day, href: url('programme', p.id), action: 'Record payment' });
      else if (m.can.account && p.status === 'confirmed' && balance > 0 && p.day <= addDaysIso(m.today, 7)) mine.push({ cap: 'mantapa', title: 'Take the balance of ' + rupees(balance) + ' for ' + p.title, detail: 'Programme on ' + p.day, href: url('programme', p.id), action: 'Record payment' });
      if (m.can.account && refund > 0) mine.push({ cap: 'mantapa', title: 'Pay the refund of ' + rupees(refund) + ' for ' + p.title, href: url('programme', p.id), action: 'Record refund' });
      if (m.can.operate && p.status === 'confirmed' && p.day < m.today) mine.push({ cap: 'mantapa', title: 'Mark ' + p.title + ' as held', detail: 'It was on ' + p.day, href: url('programme', p.id), action: 'Open' });
    }
  }
  const pb = l.publications;
  if (pb && pb.moduleState === 'active') for (const p of pb.publications.filter(x => x.status === 'draft')) {
    const mineToClear = p.createdBy !== me && p.rights?.recordedBy !== me;
    if (pb.can.clear && mineToClear) mine.push({ cap: 'publications', title: 'Clear ' + p.title + ' for publishing', href: url('publication', p.id), action: 'Open and clear', by: p.createdBy, decide: ['Clear it', 'Send back'], kind: 'publication' });
    else if (p.createdBy === me) waiting.push({ cap: 'publications', title: p.title, detail: 'Waiting to be cleared', href: url('publication', p.id), action: 'Open', waitingOn: approverRoles });
  }
  const ed = l.education;
  if (ed && ed.moduleState === 'active') {
    for (const c of ed.courses) {
      if (c.status === 'draft' && ed.can.create) mine.push({ cap: 'education', title: 'Open ' + c.title + ' for enrolment', href: url('course', c.id), action: 'Open the class' });
      if (c.status === 'open' && ed.can.teach && (!c.teacherPersonId || c.teacherPersonId === me) && c.enrolled) mine.push({ cap: 'education', title: 'Mark attendance: ' + c.title, detail: c.enrolled + ' student' + (c.enrolled === 1 ? '' : 's'), href: url('course', c.id), action: 'Mark attendance' });
    }
    if (ed.can.create && !ed.courses.length) mine.push({ cap: 'education', title: 'Create your first class', href: url('new-course'), action: 'New class' });
    if (ed.can.enrol && !ed.can.create && ed.courses.some(c => c.status === 'open')) mine.push({ cap: 'education', title: 'Enrol a student', detail: ed.courses.filter(c => c.status === 'open').map(c => c.title).join(', '), href: url('education'), action: 'Choose a class' });
  }
  for (const c of l.certificates ?? []) {
    if (c.by !== me && ed?.can.certify) mine.push({ cap: 'education', title: 'Approve ' + (c.count === 1 ? 'a certificate' : c.count + ' certificates') + ': ' + c.title, href: url('course', c.course), action: 'Open and approve', by: c.by, decide: ['Approve', 'Send back'], kind: 'certificate' });
    else if (c.by === me) waiting.push({ cap: 'education', title: (c.count === 1 ? 'Certificate' : c.count + ' certificates') + ': ' + c.title, detail: 'Waiting for approval', href: url('course', c.course), action: 'Open', waitingOn: approverRoles });
  }
  const g = l.goshala;
  if (g && g.moduleState === 'active') {
    for (const a of g.animals.filter(x => x.pendingEvent)) {
      const who = a.events?.find(ev => ev.status === 'recorded' && (ev.type === 'death' || ev.type === 'transfer-out'))?.by;
      if (who === me) waiting.push({ cap: 'goshala', title: 'Confirm what you recorded for ' + (a.name ? a.name + ' (' + a.tag + ')' : a.tag), detail: 'Waiting for confirmation', href: url('animal', a.id), action: 'Open', waitingOn: approverRoles });
      else if (g.can.confirm) mine.push({ cap: 'goshala', title: 'Confirm what was recorded for ' + (a.name ? a.name + ' (' + a.tag + ')' : a.tag), href: url('animal', a.id), action: 'Open and confirm', by: who, decide: ['Confirm', 'Send back'], kind: 'animal' });
    }
    if (g.can.register && !g.animals.length) mine.push({ cap: 'goshala', title: 'Register the first animal', href: url('new-animal'), action: 'Register' });
  }
  const s = l.scholarships;
  if (s && s.moduleState === 'active') {
    for (const x of s.schemes) {
      if (x.status === 'proposed' && s.can.decide && x.proposedBy !== me) mine.push({ cap: 'scholarships', title: 'Approve the scheme ' + x.name, detail: 'Budget ' + rupees(x.budgetMinor), href: url('scheme', x.id), action: 'Open and approve', by: x.proposedBy, decide: ['Approve', 'Send back'], kind: 'scheme' });
      else if (x.status === 'proposed' && x.proposedBy === me) waiting.push({ cap: 'scholarships', title: 'Scheme ' + x.name, detail: 'Waiting for approval', href: url('scheme', x.id), action: 'Open', waitingOn: approverRoles });
      if (x.status === 'approved' && s.can.apply && !s.can.propose) mine.push({ cap: 'scholarships', title: 'Take an application for ' + x.name, href: url('scheme', x.id), action: 'New application' });
    }
    for (const a of s.applications) {
      if (a.status === 'received' && s.can.verify && a.recordedBy !== me) mine.push({ cap: 'scholarships', title: 'Check the documents of ' + (a.applicant?.name ?? a.number), href: url('application', a.id), action: 'Open and check' });
      if ((a.status === 'verified' || a.status === 'awaiting_approval') && s.can.award && a.recordedBy !== me) mine.push({ cap: 'scholarships', title: 'Decide the award for ' + (a.applicant?.name ?? a.number), href: url('application', a.id), action: 'Open and decide', by: a.recordedBy, decide: ['Award', 'Decline'], kind: 'application' });
      if (a.status === 'awarded' && s.can.disburse && (a.award?.amountMinor ?? 0) > (a.disbursedMinor ?? 0)) mine.push({ cap: 'scholarships', title: 'Pay ' + rupees((a.award?.amountMinor ?? 0) - (a.disbursedMinor ?? 0)) + ' to ' + (a.applicant?.name ?? a.number), href: url('application', a.id), action: 'Record payment' });
      if (a.status === 'received' && a.recordedBy === me) waiting.push({ cap: 'scholarships', title: 'Application of ' + (a.applicant?.name ?? a.number), detail: 'Waiting for the document check', href: url('application', a.id), action: 'Open', waitingOn: preparerRoles });
    }
    if (s.can.propose && !s.schemes.length) mine.push({ cap: 'scholarships', title: 'Set up your first scholarship scheme', href: url('new-scheme'), action: 'New scheme' });
  }
  const af = l.affiliates;
  if (af && af.moduleState === 'active') {
    for (const a of af.affiliates) if (a.status === 'active' && a.reviewDue && af.can.review && a.reviewDue <= todayOf(l)) mine.push({ cap: 'affiliates', title: 'Review ' + a.name, detail: 'Review was due on ' + a.reviewDue, href: url('affiliate', a.id), action: 'Open and review', decide: ['Approve', 'Send back'], kind: 'affiliate' });
    if (af.can.create && !af.affiliates.length) mine.push({ cap: 'affiliates', title: 'Add the first partner hospital or charity', href: url('new-affiliate'), action: 'Add' });
  }
  const cd = l.cards;
  if (cd) for (const c of cd.cards.filter(x => x.status === 'draft')) {
    if (cd.can.publish && c.authoredBy !== me) mine.push({ cap: 'cards', title: 'Publish the public notice ' + (c.texts.en?.title ?? c.number), href: url('card', c.id), action: 'Open and publish', by: c.authoredBy, decide: ['Publish', 'Leave as draft'], kind: 'card' });
    else if (c.authoredBy === me) waiting.push({ cap: 'cards', title: 'Public notice ' + (c.texts.en?.title ?? c.number), detail: 'Waiting to be published', href: url('card', c.id), action: 'Open', waitingOn: approverRoles });
  }
  return { mine, waiting };
}
const todayOf = (l: Lists) => l.mantapa?.today ?? new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
const addDaysIso = (day: string, n: number) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------------------------------------------------------------------------
// Rendering
const byLogin = (people: People, login?: string) => login ? Object.values(people).flat().find(p => p.login === login || p.personId === login) : undefined;
export const nameOf = (people: People, login?: string) => byLogin(people, login)?.name ?? login ?? '';
const firstOther = (people: People, roles: string[]) => roles.flatMap(r => (people[r] ?? []).filter(p => !p.you).map(p => ({ p, r })))[0];
// People for a set of roles as cards (nobody in a role says so); `skipYou` leaves the viewer out.
export function peopleCards(people: People, roles: string[], heading?: string, skipYou = true) {
  const cards = roles.flatMap(role => (people[role] ?? []).filter(p => !skipYou || !p.you).slice(0, 2).map(p => personCard(p, role, heading)));
  return cards.length ? cards.join('') : roleEmptyCard(roles[0]!, heading);
}
export function needHelp(people: People, roles: string[] = ['module-supervisor', 'executive-officer']) {
  const h = firstOther(people, roles);
  const call = h ? `Call ${e(h.p.name)}${h.p.phone ? ` on <a href="tel:+91${e(h.p.phone.replace(/\D/g, ''))}">${e(phoneText(h.p.phone))}</a>` : ''} if something does not work or you are not sure what to do.`
    : 'Nobody at this temple holds the supervisor role yet. Ask your Executive Officer.';
  return `<details class="path-help inst-help"><summary>Need help?</summary><p>${call}</p><p>Say which service and which record you are calling about. There is no ticket desk for staff yet; a phone call is the way.</p></details>`;
}
export const more = (label: string, body: string, attrs = '') => body ? `<details class="path-more inst-more"${attrs}><summary>${e(label)}</summary><div class="path-more-body">${body}</div></details>` : '';

function itemRow(i: WorkItem, people: People) {
  const by = i.by ? byLogin(people, i.by) : undefined;
  const who = i.waitingOn ? firstOther(people, i.waitingOn) : undefined;
  const sub = [i.detail, by ? 'Asked by ' + by.name : i.by ? 'Asked by ' + i.by : '', who ? 'With ' + who.p.name : ''].filter(Boolean).join(' · ');
  return `<li data-inst-work="${e(i.cap)}"><div><span class="inst-service">${e(i.cap === 'cards' ? 'Public notices' : serviceName(i.cap))}</span><b>${e(i.title)}</b>${sub ? `<small>${e(sub)}</small>` : ''}</div>` +
    `<a class="button${i.waitingOn ? ' btn-secondary' : ''}" data-opens-drawer href="${e(i.href)}">${e(i.action)}</a></li>`;
}
export function workBlock(work: { mine: WorkItem[]; waiting: WorkItem[] }, people: People) {
  const mine = work.mine.length ? `<ol class="inst-work">${work.mine.slice(0, 8).map(i => itemRow(i, people)).join('')}</ol>${work.mine.length > 8 ? `<p class="inst-note">${work.mine.length - 8} more in the services below.</p>` : ''}`
    : '<p class="inst-empty" data-inst-work-empty>Nothing is waiting for you right now. New work shows up here as soon as someone sends it to you.</p>';
  const waiting = work.waiting.length ? `<h3 class="inst-sub">Waiting on someone else</h3><ol class="inst-work inst-waiting">${work.waiting.slice(0, 6).map(i => itemRow(i, people)).join('')}</ol>` : '';
  return `<section class="eticket-path inst-guide" data-inst-home="${work.mine.length}"><span class="path-kicker">Your work here</span>` +
    `<p class="path-lead">${work.mine.length ? (work.mine.length === 1 ? 'One thing needs you.' : work.mine.length + ' things need you.') : 'You are up to date.'}</p>${mine}${waiting}</section>`;
}

// A service page's guide: what the service is, the next step for this person (or who can take it), how it works, who runs it.
export function serviceGuide(cap: Capability, state: string, next: { title: string; detail: string; href?: string; label?: string; mine: boolean; roles?: string[] } | null, people: People) {
  const sv = services[cap];
  const steps = `<ol class="inst-steps">${sv.steps.map(([t, roles], i) => {
    const p = roles.flatMap(r => people[r] ?? [])[0];
    return `<li><span class="path-mark" data-mark="later" aria-hidden="true">${i + 1}</span><div><b>${e(t)}</b><small>${e(p ? p.name + (p.you ? ' (you)' : '') : 'Nobody on the roster yet')}</small></div></li>`;
  }).join('')}</ol>`;
  if (state !== 'active') return `<section class="eticket-path inst-guide" data-inst-guide="${e(cap)}:closed"><span class="path-kicker">${e(sv.name)}</span><p class="path-lead">${e(sv.does)}</p>` +
    `<div class="path-open"><span class="path-eyebrow">Not open yet</span><h3>The Ministry has not switched this on</h3><p>Two Ministry people switch each service on. Until then nothing can be recorded here and nothing shows on the public page.</p>` +
    `<div class="path-who"><b>Ask</b><div class="person-grid">${peopleCards(people, ['executive-officer'], undefined)}</div></div></div>${more('How this service works', steps)}</section>`;
  let open = '';
  if (next) {
    const eyebrow = next.mine ? 'Your next step' : 'Next step · someone else';
    const act = next.mine && next.href ? `<div class="path-act"><a class="button path-action" data-opens-drawer href="${e(next.href)}">${e(next.label ?? 'Start')} →</a></div>` : '';
    const who = !next.mine && next.roles ? `<div class="path-who"><b>Who does this</b><div class="person-grid">${peopleCards(people, next.roles)}</div></div>` : '';
    open = `<div class="path-open" data-inst-next="${next.mine ? 'mine' : 'others'}"><span class="path-eyebrow">${e(eyebrow)}</span><h3>${e(next.title)}</h3><p>${e(next.detail)}</p>${who}${act}</div>`;
  }
  return `<section class="eticket-path inst-guide" data-inst-guide="${e(cap)}:open"><span class="path-kicker">${e(sv.name)}</span><p class="path-lead">${e(sv.does)}</p>${open}` +
    `${more('How it works and who does each step', steps)}</section>`;
}

// The top of a record drawer: whose turn it is, in words, with the people.
export function turnBlock(t: { mine: boolean; title: string; detail?: string; roles?: string[]; done?: boolean }, people: People) {
  const eyebrow = t.done ? 'Done' : t.mine ? 'Your turn' : 'Waiting on';
  const who = !t.mine && !t.done && t.roles?.length ? `<div class="person-grid">${peopleCards(people, t.roles)}</div>` : '';
  return `<div class="inst-turn" data-inst-turn="${t.done ? 'done' : t.mine ? 'mine' : 'waiting'}"><span class="path-eyebrow">${e(eyebrow)}</span><b>${e(t.title)}</b>${t.detail ? `<p>${e(t.detail)}</p>` : ''}${who}</div>`;
}
// Secondary actions, one disclosure each, so the drawer has one primary action.
export const otherAction = (label: string, body: string) => body ? `<details class="inst-other"><summary>${e(label)}</summary>${body}</details>` : '';
export const callLink = (name: string, phone: string) => /^[6-9]\d{9}$/.test(phone) ? `${e(name)} · <a class="person-call inst-call" href="tel:+91${e(phone)}">☎ Call ${e(phoneText(phone))}</a>` : `${e(name)} · ${e(phone)}`;
