// Server-rendered right drawer. Works without script; drawer.js upgrades it to the approved dialog interaction.
export const escapeHtml = (value: string) => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export function drawer(options: { id: string; title: string; subtitle?: string; body: string; close: string; back?: string }) {
  const { id, title, subtitle, body, close, back } = options;
  return `<aside data-drawer role="dialog" aria-modal="true" aria-labelledby="${id}"><div class="drawer-head">${
    back ? `<a data-drawer-back href="${escapeHtml(back)}">← Back</a>` : '<span></span>'
  }<a data-drawer-close href="${escapeHtml(close)}" aria-label="Close drawer (Escape)">×</a></div><header class="drawer-heading"><h2 id="${id}">${
    escapeHtml(title)}</h2>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}</header><div class="drawer-body">${body}</div></aside>`;
}
