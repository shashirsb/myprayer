// The Executive Officer's first day (Red Team RT1-D6): a new EO signs in to a temple with nothing open. This panel says, in plain words, which
// temple she looks after, what her authority rests on, which services are not open, who approves her requests, and what to do first.
// It is shown only while no service is open and disappears by itself once one is. It reads only what the caller passes in.
import { escapeHtml } from './drawer.ts';

export type EoFirstDay = {
  person?: string; templeName: string; templeId?: string; district?: string; registryCode?: string;
  dc?: { name: string; phone?: string };
  order?: { reference: string; validUntil: string; maximumAmountMinor?: number };
  closed: number;
};
const dateOf = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' });

export function eoFirstDay(d: EoFirstDay) {
  const e = escapeHtml;
  const where = [d.templeId, d.district ? d.district.replace(/^./, c => c.toUpperCase()) : '', d.registryCode].filter(Boolean).map(x => e(String(x))).join(' · ');
  const authority = d.order
    ? `You are this temple's final approver for prices, policies, purchases, leases, refunds, staff roles and tender awards. Your authority rests on the department order <strong>${e(d.order.reference)}</strong>, valid until ${e(dateOf(d.order.validUntil))}${d.order.maximumAmountMinor !== undefined ? `, up to ₹${(d.order.maximumAmountMinor / 100).toLocaleString('en-IN')} for each decision` : ', with no amount limit'}.`
    : 'You manage this temple. No department order is recorded for you yet, so you can set up and hire, but every approval waits until the District Commissioner records the order.';
  const approver = d.dc
    ? `<strong>${e(d.dc.name)}</strong>, District Commissioner${d.dc.phone ? ` · call ${e(d.dc.phone)}` : ''}`
    : 'The District Commissioner';
  return `<section class="first-welcome first-day" data-first-day aria-label="Your first day"><div class="first-welcome-head">` +
    `<h2>${d.person ? e('Welcome, ' + d.person) : 'Welcome'}</h2><p>Executive Officer · ${e(d.templeName)}</p>${where ? `<p class="hint">${where}</p>` : ''}</div>` +
    `<dl class="first-welcome-counts"><div><dt>Services open</dt><dd>0</dd></div><div><dt>Not open yet</dt><dd>${d.closed}</dd></div></dl>` +
    `<div class="first-welcome-next"><h3>Your authority</h3><p>${authority}</p>` +
    `<h3>Who approves your requests</h3><p>${approver}. Nothing is open yet: each service opens only after you ask and the District Commissioner approves.</p>` +
    `<h3>What to do first</h3><ol class="steps">` +
    `<li><a href="/temple/modules">Ask to open a service</a>. Start with the one your temple needs first.</li>` +
    `<li><a href="/temple/users">Add your administrators and workers</a>. Add the person first, then give a role at this temple; you approve the role.</li>` +
    `<li>Set up each service once the District Commissioner opens it.</li>` +
    `<li><a href="/temple/profile">Check your temple's details</a> and download the registration acknowledgement and your appointment record.</li></ol></div></section>`;
}
