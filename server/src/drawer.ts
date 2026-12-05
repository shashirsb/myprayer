// Content panels. A module view returns a Panel; the route decides whether it is a full page (primary workflows) or the right drawer
// (quick contextual actions, brief read-only details, compact edits; see docs/design/LAYOUT.md). Both render server-side and work without
// script; drawer.js upgrades a drawer to the approved dialog interaction and handles in-page forms.
export const escapeHtml = (value: string) => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

export type PanelOptions = { id: string; title: string; subtitle?: string; body: string; close: string; back?: string; backLabel?: string; actions?: string };
export class Panel {
  readonly options: PanelOptions;
  constructor(options: PanelOptions) { this.options = options; }
  // Drawer markup (an aside the page renders after its main content).
  drawer() {
    const { id, title, subtitle, body, close, back } = this.options;
    return `<aside data-drawer role="dialog" aria-modal="true" aria-labelledby="${id}"><div class="drawer-head">${
      back ? `<a data-drawer-back href="${escapeHtml(back)}">← Back</a>` : '<span></span>'
    }<a data-drawer-close href="${escapeHtml(close)}" aria-label="Close drawer (Escape)">×</a></div><header class="drawer-heading"><h2 id="${id}">${
      escapeHtml(title)}</h2>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}</header><div class="drawer-body">${body}</div></aside>`;
  }
  // Full-page content: page head (parent link, h1, subtitle, actions) and the body.
  page() {
    const { id, title, subtitle, body, back, backLabel, actions } = this.options;
    return `<header class="page-head">${back ? `<p class="crumb"><a href="${escapeHtml(back)}">← ${escapeHtml(backLabel ?? 'Back')}</a></p>` : ''}` +
      `<div class="page-title"><div><h1 id="${id}" tabindex="-1">${escapeHtml(title)}</h1>${subtitle ? `<p class="subtitle">${escapeHtml(subtitle)}</p>` : ''}</div>` +
      `${actions ? `<div class="page-actions">${actions}</div>` : ''}</div><p class="sr-only" role="status" data-page-status></p></header>` +
      // Views write drawer-level headings (h3 sections under an h2 title); on a page they sit under the h1, so they move up one level.
      `<div class="page-body" data-page-body>${body.replace(/<(\/?)h([34])\b/g, (_, slash: string, level: string) => `<${slash}h${Number(level) - 1}`)}</div>`;
  }
  toString() { return this.drawer(); }
}
export function drawer(options: PanelOptions) { return new Panel(options); }
