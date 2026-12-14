// "Ready to …?" card: one plain-language checklist of what must be true before a person can do their main task, who fixes each
// missing item, and a message they can copy and send. Rendering only: every rule stays with the module that enforces it.
import { escapeHtml as e } from './drawer.ts';

export type ReadyRow = {
  ok: boolean;
  title: string;
  detail?: string;
  // The role (and person, when known) who fixes a missing item. "You" for the signed-in person's own step.
  who?: string;
  // A short message the person can copy and send to whoever fixes the item. Copying never sends it.
  message?: string;
  link?: [string, string];
  // Tap to call the person who fixes this (their work phone, when the temple recorded one).
  call?: { name: string; phone: string };
  // Shown, but does not block the main task (for example, cash when UPI and card still work).
  soft?: boolean;
};

export function readyCheck(options: { id: string; title: string; readyText: string; rows: ReadyRow[]; doneHint?: string; head?: string }) {
  const { id, title, readyText, rows, doneHint } = options;
  if (!rows.length) return '';
  const blocking = rows.filter(r => !r.ok && !r.soft).length;
  const open = rows.filter(r => !r.ok).length;
  const ticks = rows.map(r => '<span class="ready-tick' + (r.ok ? '' : r.soft ? ' soft' : ' no') + '">' + (r.ok ? '✓' : r.soft ? '!' : '✕') + ' ' + e(r.title) + '</span>').join('');
  if (!open) {
    return '<section class="ready-check ready" data-ready-check="' + e(id) + '" aria-label="' + e(title) + '"><p><strong>✓ ' + e(readyText) + '</strong>' +
      (doneHint ? ' <span>' + e(doneHint) + '</span>' : '') + '</p><div class="ready-ticks">' + ticks + '</div></section>';
  }
  const items = rows.map((r, i) => {
    if (r.ok) return '<li class="ok"><span class="ready-mark" aria-hidden="true">✓</span><div><b>' + e(r.title) + '</b>' +
      (r.detail ? '<small>' + e(r.detail) + '</small>' : '') + '</div></li>';
    const ask = r.message ? '<div class="desk-request ready-message"><blockquote>' + e(r.message) + '</blockquote>' +
      '<button type="button" data-copy-request data-copied="Copied. Send it to ' + e(r.who ?? 'them') + ', then refresh this page.">Copy message</button> <span role="status"></span></div>' : '';
    return '<li class="' + (r.soft ? 'soft' : 'todo') + '" data-ready-row="' + i + '"><span class="ready-mark" aria-hidden="true">' + (r.soft ? '!' : '✕') + '</span><div><b>' + e(r.title) + '</b>' +
      (r.detail ? '<p>' + e(r.detail) + '</p>' : '') +
      (r.who ? '<p class="ready-who">' + (r.who === 'You' ? 'Your step' : 'Who fixes this: <strong>' + e(r.who) + '</strong>') + '</p>' : '') +
      (r.call ? '<a class="button ready-call" href="tel:' + e(r.call.phone.replace(/[^+\d]/g, '')) + '" data-call>Call ' + e(r.call.name.split(' ')[0]) + ' · ' + e(phoneText(r.call.phone)) + '</a>' : '') +
      ask + (r.link ? '<a class="button" href="' + e(r.link[0]) + '">' + e(r.link[1]) + '</a>' : '') + '</div></li>';
  }).join('');
  const head = options.head ?? (blocking ? 'Not ready yet · ' + blocking + ' of ' + rows.length + ' to fix' : readyText);
  return '<section class="ready-check' + (blocking ? '' : ' partly') + '" data-ready-check="' + e(id) + '" aria-label="' + e(title) + '"><div class="ready-top"><h2>' + e(title) + '</h2>' +
    '<p class="ready-head">' + e(head) + '</p></div><ol class="ready-list">' + items + '</ol></section>';
}

// "Sales have ended. Ask the Executive Officer to check X." → { who: Executive Officer, said: "Sales have ended.", ask: "Please check X." }
export function askFrom(reason: string) {
  const m = /^(.*?)\s*Ask the (Executive Officer|Ticketing Supervisor) (to |if )?(.*)$/.exec(reason);
  if (!m) return { who: undefined, said: reason, ask: reason };
  const rest = m[4];
  return { who: m[2], said: m[1], ask: 'Please ' + (m[3] === 'if ' ? 'check if ' : '') + rest.charAt(0).toLowerCase() + rest.slice(1) };
}

// +919845012345 → +91 98450 12345 (other numbers as stored).
export const phoneText = (phone: string) => /^\+91\d{10}$/.test(phone) ? phone.slice(0, 3) + ' ' + phone.slice(3, 8) + ' ' + phone.slice(8) : phone;
