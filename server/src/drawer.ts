// Content panels. A module view returns a Panel; the route decides whether it is a full page (primary workflows) or the right drawer
// (quick contextual actions, brief read-only details, compact edits; see docs/design/LAYOUT.md). Both render server-side and work without
// script; drawer.js upgrades a drawer to the approved dialog interaction and handles in-page forms.
export const escapeHtml = (value: string) => value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');

// size: the slide-over width tier (compact 480px, standard 680px, wide 85vw); left out, the client picks it from the content density.
// status: an already-rendered chip shown beside the title (record status at a glance).
export type PanelOptions = { id: string; title: string; subtitle?: string; body: string; close: string; back?: string; backLabel?: string; actions?: string;
  size?: 'compact' | 'standard' | 'wide'; status?: string };
function workHelp(help?: string, hint = '') {
  return help ? '<details class="work-help"><summary>Who can help me?</summary><p>' + escapeHtml(help) + '</p><b>What needs to happen</b><ol><li>' +
    escapeHtml(hint || 'Check the current status and the last recorded action.') +
    '</li><li>If an action is missing, check your role and location under My assignment. Look for pending setup or review.</li>' +
    '<li>Give the person responsible the reference and the message you see. Reopen the record to check the result before repeating a step.</li></ol></details>' : '';
}
export class Panel {
  readonly options: PanelOptions;
  constructor(options: PanelOptions) { this.options = options; }
  // Drawer markup (an aside the page renders after its main content).
  drawer(help?: string) {
    const { id, title, subtitle, body, close, back, actions, size, status } = this.options;
    return `<aside data-drawer role="dialog" aria-modal="true" aria-labelledby="${id}"${size ? ` data-size="${size}"` : ''}><div class="drawer-top"><div class="drawer-head">${
      back ? `<a data-drawer-back href="${escapeHtml(back)}">← Back</a>` : '<span></span>'
    }<span class="drawer-keys" aria-hidden="true"><kbd>Esc</kbd> close</span><a data-drawer-close href="${escapeHtml(close)}" aria-label="Close drawer (Escape)">×</a></div><header class="drawer-heading"><h2 id="${id}">${
      escapeHtml(title)}</h2>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ''}${status ? `<p class="drawer-status">${status}</p>` : ''}${actions ? `<div class="drawer-actions">${actions}</div>` : ''}</header></div><div class="drawer-body">${workHelp(help)}${body}</div></aside>`;
  }
  // Full-page content: page head (parent link, h1, subtitle, actions) and the body.
  page(help?: string, hint = '') {
    const { id, title, subtitle, body, back, backLabel, actions, status } = this.options;
    return `<header class="page-head">${back ? `<p class="crumb"><a href="${escapeHtml(back)}">← ${escapeHtml(backLabel ?? 'Back')}</a></p>` : ''}` +
      `<div class="page-title"><div><h1 id="${id}" tabindex="-1">${escapeHtml(title)}</h1>${status ? `<p class="page-status">${status}</p>` : ''}${subtitle ? `<p class="subtitle">${escapeHtml(subtitle)}</p>` : ''}</div>` +
      `${actions ? `<div class="page-actions">${actions}</div>` : ''}</div><p class="sr-only" role="status" data-page-status></p></header>` +
      // Views write drawer-level headings (h3 sections under an h2 title); on a page they sit under the h1, so they move up one level.
      `<div class="page-body" data-page-body>${hint && !/class="work-guide"|data-setup-progress|class="rate-decision"/.test(body) ? '<p class="task-intro">' + escapeHtml(hint) + '</p>' : ''}${workHelp(help, hint)}${body.replace(/<(\/?)h([34])\b/g, (_, slash: string, level: string) => `<${slash}h${Number(level) - 1}`)}</div>`;
  }
  toString() { return this.drawer(); }
}
export function drawer(options: PanelOptions) { return new Panel(options); }
