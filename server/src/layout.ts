// Shared page shell for every signed-in page (docs/design/LAYOUT.md §3): top bar, role-aware sidebar with expandable groups, page frame,
// footer, editorial hero, illustrated cards / work tiles, and the art registry. One stylesheet family (/staff/tokens.css, /staff/app.css).
import { escapeHtml } from './drawer.ts';

// ---- Art registry (§2): approved realistic grayscale editorial illustrations only. Served from /staff/art/<name>; decorative (alt="").
// The focal point of each image lives in app.css ([data-art=…]) so 3:1, 2:1 and 4:1 sources crop to their subject at 5:2.
export const art = {
  templeHero: 'temple-hero', ministryHero: 'ministry-hero', signIn: 'temple-login',
  eticketing: 'module-4', counter: 'print-counter', gate: 'ministry-performance', refunds: 'ministry-finance', audit: 'ministry-audit',
  registry: 'ministry-registry', inspections: 'ministry-inspections', governance: 'ministry-governance', performance: 'ministry-performance',
  finance: 'ministry-finance', catalogue: 'module-4',
} as const;

// ---- Functional icons (§2.3): stroke icons in currentColor, always paired with a text label.
const paths: Record<string, string> = {
  overview: 'M4 11 12 4l8 7M6 10v10h12V10M10 20v-5h4v5',
  ticketing: 'M4 8a2 2 0 0 0 0 4v0a2 2 0 0 1 0 4v2h16v-2a2 2 0 0 1 0-4 2 2 0 0 0 0-4V6H4zM14 6v12',
  counter: 'M3 10h18v10H3zM6 10V5h12v5M8 15h8',
  gate: 'M4 20V9a8 5 0 0 1 16 0v11M8 20v-8M16 20v-8M4 20h16',
  refunds: 'M4 12a8 8 0 1 0 3-6.2M4 4v5h5M10 9h5M10 12h5M12 12l-2 4',
  devices: 'M6 9V4h12v5M4 9h16v8H4zM7 17v3h10v-3M8 13h1',
  audit: 'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5M7 10h6',
  registry: 'M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM5 17a3 3 0 0 1 3-3h11M9 8h6',
  districts: 'M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11zM12 8v4',
  catalogue: 'M12 3c1.5 2 2 3.3 2 4.5a2 2 0 0 1-4 0C10 6.3 10.5 5 12 3zM6 14h12l-2 6H8zM12 10v4',
  identity: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 20a8 6 0 0 1 16 0',
  modules: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  menu: 'M4 6h16M4 12h16M4 18h16', close: 'M6 6l12 12M18 6 6 18', signout: 'M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10',
  finance: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  policy: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6zM9 12l2 2 4-4',
  bed: 'M3 18V7M3 13h18v5M21 18v-5a3 3 0 0 0-3-3h-7v3M7 11a1.5 1.5 0 1 0 0-.01',
  meal: 'M4 13h16a8 8 0 0 1-16 0zM12 5v3M8 6v2M16 6v2M3 21h18',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5M8 14h2M14 14h2M8 17h2',
  clean: 'M14 3l-4 9M7 12h8l2 9H5zM9 16v5M13 16v5',
};
export const icon = (name: string, size = 20) => `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${paths[name] ?? paths.modules}"/></svg>`;

// ---- Navigation model.
export type NavLink = { label: string; href: string; match?: string[] };
export type NavGroup = { id: string; label: string; icon: string; href?: string; links?: NavLink[]; match?: string[]; exact?: boolean };
const matches = (current: string, prefixes: string[]) => prefixes.some(p => current === p || current.startsWith(p + '/') || current.startsWith(p + '?'));
function sidebar(groups: NavGroup[], current: string, footer: NavGroup) {
  // A link is current on its own path, or under its match prefixes (its own path's prefix when it lists none).
  const linkHere = (l: NavLink) => current.split('?')[0] === l.href.split('?')[0] || matches(current, l.match ?? [l.href.split('?')[0]]);
  const linkHtml = (l: NavLink) => `<li><a href="${escapeHtml(l.href)}"${linkHere(l) ? ' aria-current="page"' : ''}>${escapeHtml(l.label)}</a></li>`;
  const group = (g: NavGroup) => {
    if (!g.links) {
      const here = g.exact ? current.split('?')[0] === g.href : matches(current, g.match ?? [g.href!]);
      return `<li class="nav-single"><a href="${escapeHtml(g.href!)}"${here ? ' aria-current="page"' : ''}>${icon(g.icon)}<span>${escapeHtml(g.label)}</span></a></li>`;
    }
    const open = g.links.some(linkHere) || matches(current, g.match ?? []);
    return `<li><details class="nav-group" data-nav-group="${g.id}"${open ? ' open' : ''}><summary>${icon(g.icon)}<span>${escapeHtml(g.label)}</span></summary><ul>${g.links.map(linkHtml).join('')}</ul></details></li>`;
  };
  return `<nav class="sidebar" id="sidebar" aria-label="Workspace"><ul class="nav-list">${groups.map(group).join('')}</ul>` +
    `<ul class="nav-list nav-footer">${group(footer)}</ul></nav>`;
}

export type ShellContext = { workspace: 'temple' | 'ministry'; workspaceLabel: string; place: string; role: string };
export function identityGroup(workspace: 'temple' | 'ministry', staff = false): NavGroup {
  return { id: 'identity', label: 'Identity & Access', icon: 'identity', links: [
    { label: 'Your access', href: '/' + workspace + '/access' },
    ...(staff ? [{ label: 'Staff and roster', href: '/' + workspace + '/staff' }] : []),
    { label: 'My assignment', href: '/staff/sign-in?manage' },
    { label: 'Sign out', href: '/staff/sign-in?signout' },
  ] };
}

// The page frame. `main` is already-rendered content; `drawer` an optional aside rendered after it (deep link).
export function shell(options: { title: string; context: ShellContext; nav: NavGroup[]; current: string; main: string; drawer?: string; scripts?: string[]; mainClass?: string; staff?: boolean }) {
  const { title, context, nav, current, main, drawer, scripts = [], mainClass, staff = false } = options;
  const home = '/' + context.workspace;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)} · ${escapeHtml(context.workspaceLabel)} · MyPrayer</title>
<link rel="stylesheet" href="/staff/tokens.css"><link rel="stylesheet" href="/staff/app.css"><script type="module" src="/staff/drawer.js"></script>${scripts.map(s => `<script type="module" src="${s}"></script>`).join('')}</head>
<body class="app" data-workspace="${context.workspace}"><a class="skip" href="#main">Skip to content</a>
<header class="topbar"><button type="button" class="menu-button" data-menu-button aria-controls="sidebar" aria-expanded="false">${icon('menu')}<span class="sr-only">Menu</span></button>
<a class="brand" href="${home}">pray<span class="brand-mark" aria-hidden="true"></span></a><span class="topbar-workspace">${escapeHtml(context.workspaceLabel)}</span>
<p class="topbar-context"><span class="topbar-place">${escapeHtml(context.place)}</span><span class="topbar-role">${escapeHtml(context.role)}</span></p>
<nav class="topbar-account" aria-label="Account"><a href="/staff/sign-in?manage">My assignment</a><a href="/staff/sign-in?signout">Sign out</a></nav></header>
<div class="frame">${sidebar(nav, current, identityGroup(context.workspace, staff))}<div class="scrim" data-scrim hidden></div>
<main id="main" class="workspace${mainClass ? ' ' + mainClass : ''}" tabindex="-1">${main}</main></div>
<footer class="footer"><p>MyPrayer · Karnataka HRI&amp;CE · local synthetic build</p></footer>
${drawer ?? ''}</body></html>`;
}

// Editorial hero (landing surfaces only, §2.2).
export function hero(options: { eyebrow: string; title: string; lines?: string[]; image: string; id?: string }) {
  return `<section class="hero"><div class="hero-copy"><p class="eyebrow">${escapeHtml(options.eyebrow)}</p><h1${options.id ? ` id="${options.id}"` : ''} tabindex="-1">${escapeHtml(options.title)}</h1>` +
    `${(options.lines ?? []).map(l => `<p class="hero-line">${l}</p>`).join('')}</div><img class="hero-art" data-art="${options.image}" src="/staff/art/${options.image}" alt=""></section>`;
}
// Overview card: approved art, or the work tile when no approved art exists (§2.4). A row is all art or all tiles (cardRow decides).
export type Card = { href: string; title: string; description: string; art?: string; icon: string; id?: string };
const cardHtml = (c: Card, tiles: boolean) => `<a class="card" href="${escapeHtml(c.href)}"${c.id ? ` data-card="${c.id}"` : ''}>` +
  (tiles || !c.art ? `<span class="card-tile" aria-hidden="true">${icon(c.icon, 40)}</span>` : `<img class="card-art" data-art="${c.art}" src="/staff/art/${c.art}" alt="">`) +
  `<span class="card-title">${escapeHtml(c.title)}</span><span class="card-text">${escapeHtml(c.description)}</span></a>`;
export function cardRow(cards: Card[]) {
  // Illustrated cards first, work tiles after them; both share the 5:2 frame so rows stay aligned at every width.
  const ordered = [...cards.filter(c => c.art), ...cards.filter(c => !c.art)];
  return `<div class="cards">${ordered.map(c => cardHtml(c, !c.art)).join('')}</div>`;
}
export const section = (title: string, body: string, options: { id?: string; actions?: string } = {}) =>
  `<section class="section"${options.id ? ` id="${options.id}"` : ''}><div class="section-head"><h2>${escapeHtml(title)}</h2>${options.actions ?? ''}</div>${body}</section>`;
export const chip = (text: string, tone: 'ok' | 'warn' | 'danger' | 'neutral' = 'neutral') => `<span class="chip chip-${tone}">${escapeHtml(text)}</span>`;
export function table(options: { caption: string; head: string[]; rows: string[][]; numeric?: number[]; empty: string; attrs?: string }) {
  if (!options.rows.length) return `<p class="empty">${escapeHtml(options.empty)}</p>`;
  const num = new Set(options.numeric ?? []);
  return `<div class="table-wrap"><table${options.attrs ? ' ' + options.attrs : ''}><caption class="sr-only">${escapeHtml(options.caption)}</caption><thead><tr>${options.head.map((h, i) => `<th scope="col"${num.has(i) ? ' class="num"' : ''}>${escapeHtml(h)}</th>`).join('')}</tr></thead>` +
    `<tbody>${options.rows.map(r => `<tr>${r.map((cell, i) => `<td${num.has(i) ? ' class="num"' : ''}>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}
