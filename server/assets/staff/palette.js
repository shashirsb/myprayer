// Keyboard-first layer of the staff shell (docs/design/LAYOUT.md §10): the command palette (Ctrl/⌘+K), the shortcut sheet (?),
// single-key shortcuts (/ filter, C create, [ sidebar, G then O overview), sortable and filterable tables whose state lives in the URL,
// clickable rows, and actionable empty states. Everything here is an enhancement: every page still works without script.
const find = selector => document.querySelector(selector);
const mac = /Mac|iPhone|iPad/.test(navigator.platform);
for (const key of document.querySelectorAll('kbd[data-mod-key]')) key.textContent = mac ? '⌘K' : 'Ctrl K';
const typing = target => target instanceof Element && !!target.closest('input, textarea, select, [contenteditable=true]');
const anyDialogOpen = () => !!document.querySelector('dialog[open]');
const toast = (message, extra = {}) => document.dispatchEvent(new CustomEvent('myp:toast', { detail: { message, ...extra } }));
const icons = {
  search: 'M10 4a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5', go: 'M9 6l6 6-6 6', action: 'M12 5v14M5 12h14', record: 'M5 4h14v16H5zM8 8h8M8 12h8M8 16h5',
  recent: 'M12 7v5l3 2M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4', key: 'M3 7h18v10H3zM7 11h.01M11 11h.01M15 11h.01M7 14h10',
};
const svg = name => `<svg class="icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${icons[name] ?? icons.go}"/></svg>`;
const esc = value => String(value).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Remember only menu destinations in this tab. Labels and permissions always come from this page.
const workspace = document.body.dataset.workspace ?? '';
const recentKey = 'myp-menu-' + workspace;
function assignedRoutes() {
  try { return JSON.parse(find('#app-commands')?.textContent ?? '[]'); } catch { return []; }
}
function recentRoutes(routes) {
  try {
    const stored = JSON.parse(sessionStorage.getItem(recentKey) ?? '[]');
    return Array.isArray(stored) ? routes.filter(r => stored.includes(r.href) && r.href !== '/staff/sign-in?signout')
      .sort((a, b) => stored.indexOf(a.href) - stored.indexOf(b.href)) : [];
  } catch { return []; }
}
const onRoute = r => r.href === location.pathname + location.search || r.href === location.pathname;
try {
  if (workspace && find('main#main')) {
    const routes = assignedRoutes();
    const here = routes.find(r => r.href === location.pathname + location.search) ?? routes.find(onRoute);
    const history = recentRoutes(routes).filter(r => !onRoute(r));
    if (here) history.unshift(here);
    sessionStorage.setItem(recentKey, JSON.stringify(history.slice(0, 6).map(r => r.href)));
  }
} catch { /* storage unavailable */ }

// ---- Fuzzy matching: every query character in order; contiguous runs, word starts and early matches score higher. ----
function score(text, query) {
  if (!query) return { score: 1, marks: [] };
  const hay = text.toLowerCase(), needle = query.toLowerCase().replace(/\s+/g, ' ').trim();
  const direct = hay.indexOf(needle);
  if (direct >= 0) return { score: 1000 - direct + (direct === 0 || hay[direct - 1] === ' ' ? 200 : 0), marks: [...needle].map((_, i) => direct + i) };
  let at = 0, total = 0, run = 0;
  const marks = [];
  for (const ch of needle.replace(/ /g, '')) {
    const index = hay.indexOf(ch, at);
    if (index < 0) return null;
    run = index === at && marks.length ? run + 1 : 0;
    total += 10 + run * 8 + (index === 0 || hay[index - 1] === ' ' ? 15 : 0) - Math.min(index - at, 10);
    marks.push(index);
    at = index + 1;
  }
  return { score: total, marks };
}
const highlight = (text, marks) => [...text].map((c, i) => marks.includes(i) ? `<mark>${esc(c)}</mark>` : esc(c)).join('');

// ---- What the palette can reach ----
function items(routes = assignedRoutes(), recent = recentRoutes(routes)) {
  const list = routes.filter(r => r.href !== '/staff/sign-in?signout').map(r => ({ kind: 'go', keywords: r.keywords, label: r.label, meta: r.group, href: r.href, group: 'Go to' }));
  const seen = new Set();
  // Actions on this page: the page's own primary links and buttons, and the forms it offers.
  for (const el of document.querySelectorAll('main#main .page-actions a, main#main a.btn, main#main .section-head a')) {
    if (!el.getClientRects().length) continue;
    const label = el.textContent.replace(/\s+/g, ' ').trim();
    if (!label || seen.has(el.href + label)) continue;
    seen.add(el.href + label);
    list.push({ kind: 'action', label, meta: 'This page', el, group: 'Actions' });
  }
  for (const form of document.querySelectorAll('main#main form[data-drawer-form]')) {
    const heading = form.closest('section, .section, div')?.querySelector('h2, h3')?.textContent.trim();
    const button = form.querySelector('button[type=submit]:enabled')?.textContent.trim();
    const field = [...form.querySelectorAll('input:not([type=hidden]), select, textarea')]
      .find(el => !el.disabled && el.getClientRects().length);
    if (!button || !field || form.closest('tr')) continue;
    list.push({ kind: 'action', label: button + (heading && heading !== button ? ' — ' + heading : ''), meta: 'Form', focus: field, group: 'Actions' });
  }
  // Jump within the current workspace without changing filters or navigating away.
  for (const heading of document.querySelectorAll('main#main h2')) {
    const panel = heading.closest('[role="tabpanel"][hidden]');
    if (!heading.getClientRects().length && (!panel || heading.closest('[hidden]') !== panel)) continue;
    list.push({ kind: 'go', label: heading.textContent.trim(), meta: 'Section', group: 'On this page', run: () => {
      if (panel) document.getElementById(panel.getAttribute('aria-labelledby'))?.click();
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      (panel?.parentElement.querySelector('.board-tabs') || heading).scrollIntoView({ block: 'start' });
    } });
  }
  // Records listed on this page (the first link of each table row).
  for (const row of document.querySelectorAll('main#main .table-wrap tbody tr')) {
    const link = row.querySelector('a[href]');
    if (!link || !link.getClientRects().length) continue;
    const cells = [...row.cells].map(c => c.textContent.trim()).filter(Boolean);
    const full = cells.slice(0, 3).join(' · ') || link.textContent.trim();
    list.push({ kind: 'record', label: row.querySelector('[data-full-reference]') ? [...row.cells].map(c => c.innerText.trim()).filter(Boolean).slice(0,3).join(' · ') : full, keywords: full.toLowerCase(), meta: link.matches('[data-opens-drawer]') ? 'Opens beside the list' : 'Record', el: link, group: 'On this page' });
  }
  for (const r of recent.filter(r => !onRoute(r)).slice(0, 4)) {
    list.push({ kind: 'recent', label: r.label, meta: r.group, href: r.href, group: 'Recent pages' });
  }
  list.push({ kind: 'key', label: 'Keyboard shortcuts', meta: '?', run: () => sheet(), group: 'Help' });
  list.push({ kind: 'key', label: 'Toggle sidebar', meta: '[', run: () => document.dispatchEvent(new CustomEvent('myp:toggle-nav')), group: 'Help' });
  return list;
}

// Match a phrase first, then words in any order across the label and its module.
function searchHit(item, query) {
  const text = item.label + (item.kind === 'go' && item.meta !== 'Go to' ? ' ' + item.meta : '');
  const raw = query.toLowerCase().trim().split(/[\s-]+/);
  const meaningful = raw.filter(w=>!['i','my','how','do','the','a','to','can','for','where','is'].includes(w));
  const words = meaningful.length ? meaningful : raw;
  const phrase = words.join(' ');
  const hay = text.toLowerCase();
  if (!phrase || hay.includes(phrase)) {
    const hit = score(text, phrase);
    if (phrase && item.label.toLowerCase() === phrase) hit.score += 500;
    return hit;
  }
  if (item.keywords && words.every(word => (hay + ' ' + item.keywords).includes(word))) {
    return { score: 850, marks: [] };
  }
  if (words.length > 1) {
    const indexes = words.map(word => hay.indexOf(word));
    if (indexes.some(index => index < 0)) return null;
    return { score: 800 - Math.min(...indexes), marks: words.flatMap((word, i) => Array.from(word, (_, j) => indexes[i] + j)) };
  }
  const hit = score(text, phrase);
  if (hit) hit.score = Math.min(600, hit.score);
  return hit;
}
function searchResults(all, query, scope) {
  const order = ['Recent pages', 'Actions', 'Go to', 'On this page', 'Help'];
  const recent = new Set(all.filter(item => item.kind === 'recent').map(item => item.href));
  return all.filter(item => {
    if (item.switchTask && !query) return false;
    if (item.kind === 'recent') return !query && scope === 'All';
    if (scope === 'Pages') return !!item.href;
    if (scope === 'Actions') return item.kind === 'action' || item.kind === 'key';
    if (scope === 'On this page') return item.group === scope;
    return !!query || (item.kind !== 'record' && !recent.has(item.href));
  }).map(item => ({ item, hit: searchHit(item, query) })).filter(x => x.hit)
    .sort((a, b) => query ? b.hit.score - a.hit.score : order.indexOf(a.item.group) - order.indexOf(b.item.group));
}

// Suggestions contain menu labels only. Switching always requires a separate confirmation.
async function otherTasks(query = '') {
  const scope = find('meta[name=work-scope]')?.content;
  if (!scope || new URLSearchParams(location.search).has('manage')) return;
  const response = await fetch('/v1/assignment-tasks' + (query ? '?q=' + encodeURIComponent(query) : ''),
    { headers: { 'X-Work-Scope': scope }, cache: 'no-store' });
  if (!response.ok) throw new Error('assignment unavailable');
  return { ...await response.json(), scope };
}
function switchTask(data, task, opener) {
  if (anyDialogOpen()) return;
  const box = document.createElement('dialog');
  box.className = 'task-switch';
  box.setAttribute('aria-labelledby', 'switch-heading');
  box.innerHTML = '<button type="button" class="btn-secondary" data-cancel>Cancel ×</button>' +
    '<p class="eyebrow">' + esc(data.place) + '</p><h2 id="switch-heading">Switch to ' + esc(task.role) + '?</h2>' +
    '<p>You are working as <strong>' + esc(data.current) + '</strong>. This changes the active assignment in this browser, including other tabs.</p>' +
    '<div class="switch-path"><strong>' + esc(task.role) + '</strong>' + (task.detail ? '<small>' + esc(task.detail) + '</small>' : '') +
    '<span>' + esc(task.module) + ' → ' + esc(task.task) + '</span></div>' +
    '<p>You’ll open the service to continue. You can switch back under My assignment.</p>' +
    '<p role="alert"></p><button type="button" data-continue>Switch and continue</button>';
  const confirm = box.querySelector('[data-continue]');
  const cancel = box.querySelector('[data-cancel]');
  const error = box.querySelector('[role=alert]');
  cancel.onclick = () => box.close();
  box.oncancel = event => { if (cancel.disabled) event.preventDefault(); };
  box.onkeydown = event => event.stopPropagation();
  box.onclose = () => { box.remove(); opener?.focus({ preventScroll: true }); };
  document.body.append(box);
  box.showModal();
  if (find('form[data-edited]')) {
    error.textContent = 'Save or discard your changes before switching roles.';
    confirm.disabled = true;
  }
  confirm.onclick = async () => {
    confirm.disabled = cancel.disabled = true;
    confirm.textContent = 'Switching…';
    try {
      const res = await fetch('/v1/assignment-task', { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Work-Scope': data.scope },
        body: JSON.stringify({ assignment: task.assignment, href: task.href, task: task.task }) });
      if (!res.ok || (await res.json()).destination !== task.href) throw new Error();
      location.assign(task.href);
    } catch {
      error.textContent = 'Could not confirm the switch. Refresh to check your current assignment before trying again.';
      cancel.disabled = false;
      confirm.textContent = 'Refresh workspace';
      confirm.disabled = false;
      confirm.onclick = () => location.reload();
    }
  };
}
async function showOtherTasks() {
  const target = find('[data-other-tasks]');
  if (!target || target.dataset.loaded) return;
  target.dataset.loaded = '1';
  const query = new URLSearchParams(location.search).get('q')?.trim();
  try {
    const data = await otherTasks(query);
    if (!target.isConnected || !data?.tasks.length) return;
    const empty = target.previousElementSibling?.querySelector(':scope > p');
    if (empty) empty.textContent = 'No matches in your current role. Choose a task below to switch roles.';
    target.innerHTML = '<h2>Available in your other roles</h2><p>Choose a task to review the role change before continuing.</p>';
    for (const role of new Set(data.tasks.map(t => t.role))) {
      const group = document.createElement('details');
      group.open = !!query;
      group.innerHTML = '<summary>' + esc(role) + '</summary><div></div>';
      for (const task of data.tasks.filter(t => t.role === role)) {
        const button = document.createElement('button');
        button.className = 'btn-secondary';
        button.type = 'button';
        button.setAttribute('aria-haspopup','dialog');
        button.textContent = [task.task, task.detail].filter(Boolean).join(' · ') + ' →';
        button.onclick = () => switchTask(data, task, button);
        group.lastChild.append(button);
      }
      target.append(group);
    }
    target.hidden = false;
  } catch {
    target.innerHTML = 'Other roles could not be loaded. <a href="/staff/sign-in?manage">Check my assignment</a>';
    target.hidden = false;
  }
}

// ---- The palette dialog (a combobox with a listbox, focus trapped by the modal dialog) ----
let palette = null;
function openPalette(initial = '', all = items(), navigate = href => location.assign(href)) {
  if (palette) return;
  const returnTo = document.activeElement;
  palette = document.createElement('dialog');
  palette.className = 'palette staff-search';
  palette.setAttribute('aria-label', 'Search or jump to');
  const scopes = ['All', 'Pages', 'Actions', 'On this page'];
  palette.innerHTML = `<div class="palette-field">${svg('search')}<input type="search" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Search pages, actions and records…" aria-label="Search pages, actions and records"><button type="button" data-close-search aria-label="Close search">×</button></div>` +
    `<div class="palette-tools" role="group" aria-label="Search in">${scopes.map((s,i) => `<button type="button" aria-pressed="${!i}" data-scope="${s}">${s}</button>`).join('')}<span role="status"></span></div>` +
    '<ul class="palette-list" id="palette-list" role="listbox" aria-label="Results"></ul>' +
    '<div class="palette-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span></div>';
  document.body.append(palette);
  const input = palette.querySelector('input');
  const listbox = palette.querySelector('ul');
  let shown = [], active = 0, scope = 'All';
  const count = palette.querySelector('[role=status]');
  const close = (restore = true) => {
    if (!palette) return;
    palette.close(); palette.remove(); palette = null;
    if (restore && returnTo instanceof HTMLElement && returnTo.isConnected) returnTo.focus({ preventScroll: true });
  };
  const choose = item => {
    if (!item) return;
    close(false);
    if (item.run) item.run();
    else if (item.focus) { item.focus.scrollIntoView({ block: 'center' }); item.focus.focus(); }
    else if (item.el) item.el.click();
    else if (item.href) navigate(item.href);
  };
  const paint = () => {
    const query = input.value.trim();
    shown = searchResults(all, query, scope);
    count.textContent = shown.length + (shown.length === 1 ? ' result' : ' results');
    active = 0;
    listbox.scrollTop = 0;
    if (!shown.length) {
      listbox.innerHTML = `<li class="palette-empty" role="presentation"><strong>${query ? `No matches for “${esc(query)}”` : `No results in ${scope}`}</strong><span>${scope === 'All' ? 'Try fewer words or a module name.' : 'Choose All to search across the workspace.'}</span></li>`;
      input.removeAttribute('aria-activedescendant');
      return;
    }
    let group = '';
    listbox.innerHTML = shown.map(({ item, hit }, i) => {
      const head = !query && item.group !== group ? `<li class="pgroup" role="presentation">${esc(group = item.group)}</li>` : '';
      const marks = hit.marks.filter(m => m < item.label.length);
      return head + `<li role="option" id="palette-${i}" aria-selected="${i === active}" data-index="${i}">${svg(item.kind)}<span class="pl">${highlight(item.label, marks)}</span><span class="pm">${esc(item.meta ?? '')}</span></li>`;
    }).join('');
    input.setAttribute('aria-activedescendant', 'palette-' + active);
    listbox.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  };
  const activate = (index, scroll) => {
    if (!shown.length || index === active) return;
    listbox.querySelector('#palette-' + active).setAttribute('aria-selected', 'false');
    active = index;
    const option = listbox.querySelector('#palette-' + active);
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
    if (scroll) option.scrollIntoView({ block: 'nearest' });
  };
  const move = delta => { if (shown.length) activate((active + delta + shown.length) % shown.length, true); };
  palette.querySelector('[data-close-search]').addEventListener('click', () => close());
  const buttons = palette.querySelectorAll('[data-scope]');
  for (const button of buttons) button.addEventListener('click', () => {
    scope = button.dataset.scope;
    for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
    paint();
    input.focus();
  });
  input.addEventListener('input', () => { active = 0; paint(); });
  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n')) { event.preventDefault(); move(1); }
    else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p')) { event.preventDefault(); move(-1); }
    else if (event.key === 'Enter') { event.preventDefault(); choose(shown[active]?.item); }
  });
  listbox.addEventListener('mousemove', event => {
    const option = event.target instanceof Element ? event.target.closest('[role=option]') : null;
    if (option && (event.movementX || event.movementY)) activate(Number(option.dataset.index), false);
  });
  listbox.addEventListener('click', event => {
    const option = event.target instanceof Element ? event.target.closest('[role=option]') : null;
    if (option) choose(shown[Number(option.dataset.index)]?.item);
  });
  palette.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing) { event.preventDefault(); event.stopPropagation(); close(); }
  });
  palette.addEventListener('cancel', event => { event.preventDefault(); close(); });
  palette.addEventListener('click', event => { if (event.target === palette) close(); });
  palette.showModal();
  const opened = palette;
  otherTasks().then(data => {
    if (!data || palette !== opened || !data.tasks.length) return;
    all = all.concat(data.tasks.map(t => ({
      kind: 'action', switchTask: true, group: 'Other roles', label: t.task,
      keywords: [t.role, t.module, t.keywords, t.detail].join(' ').toLowerCase(),
      meta: 'Switch to ' + t.role + (t.detail ? ' · ' + t.detail : ''),
      run: () => switchTask(data, t, returnTo),
    })));
    if (input.value.trim()) paint();
  }).catch(() => { /* Current assignment search remains available offline. */ });
  input.value = initial;
  paint();
  input.focus();
}
document.addEventListener('click', event => {
  if (event.target instanceof Element && event.target.closest('[data-palette-open]')) { event.preventDefault(); openPalette(); }
});

// ---- Shortcut sheet ----
function sheet() {
  if (anyDialogOpen()) return;
  const box = document.createElement('dialog');
  box.className = 'palette';
  box.setAttribute('aria-labelledby', 'sheet-title');
  const rows = [[mac ? '⌘ K' : 'Ctrl K', 'Search pages, actions and records'], ['/', 'Filter the table on this page'], ['C', 'Create: the page’s first add or new action'],
    ['[', 'Collapse or expand the sidebar'], ['G then O', 'Go to the workspace overview'], ['J / K', 'Next or previous record while a drawer is open'],
    ['Ctrl Enter', 'Save the form you are editing'], ['Esc', 'Close the drawer, dialog or menu'], ['?', 'This list']];
  box.innerHTML = `<div class="palette-field">${svg('key')}<h2 id="sheet-title" tabindex="-1">Keyboard shortcuts</h2></div><dl class="shortcut-list">${rows.map(([k, d]) => `<dt>${k.split(' ').map(p => `<kbd>${esc(p)}</kbd>`).join(' ')}</dt><dd>${esc(d)}</dd>`).join('')}</dl>` +
    '<div class="palette-foot"><span><kbd>Esc</kbd> close</span></div>';
  document.body.append(box);
  const returnTo = document.activeElement;
  const close = () => { box.close(); box.remove(); if (returnTo instanceof HTMLElement && returnTo.isConnected) returnTo.focus({ preventScroll: true }); };
  box.addEventListener('cancel', event => { event.preventDefault(); close(); });
  box.addEventListener('click', event => { if (event.target === box) close(); });
  box.showModal();
  box.querySelector('h2').focus();
}

// ---- Global keys ----
let chord = 0;
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || (document.body.classList.contains('nav-open') && event.key !== '[')) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    if (palette) { event.preventDefault(); palette.querySelector('input').focus(); return; }
    if (document.querySelector('dialog.modal[open]')) return;
    event.preventDefault();
    openPalette();
    return;
  }
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || typing(event.target) || anyDialogOpen()) return;
  const key = event.key;
  if (key === '?') { event.preventDefault(); sheet(); }
  else if (key === '/') {
    const filters = [...document.querySelectorAll('main#main .table-filter input')].filter(el => el.getClientRects().length);
    const filter = filters.find(el => {
      const box = el.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= innerHeight;
    }) ?? filters[0] ?? find('main#main input[type=search]');
    if (filter) { event.preventDefault(); filter.focus(); filter.select(); }
  } else if (key === '[') { event.preventDefault(); document.dispatchEvent(new CustomEvent('myp:toggle-nav')); }
  else if (key === 'g') { chord = Date.now(); }
  else if (key === 'o' && Date.now() - chord < 1200) { chord = 0; location.assign('/' + (workspace || 'temple')); }
  else if (key === 'c') {
    const create = createAction();
    if (create) { event.preventDefault(); create instanceof HTMLAnchorElement ? create.click() : (create.scrollIntoView({ block: 'center' }), create.focus()); }
  }
});
// The page's create action: a link or button whose label starts with Add, New, Create, Record, Register, Report, Raise, Open, Propose
// or Schedule; otherwise the first field of the page's first form.
const createWords = /^(\+\s*)?(add|new|create|record|register|report|raise|open a|propose|schedule|issue|book)\b/i;
function createAction() {
  const links = [...document.querySelectorAll('main#main .page-actions a, main#main a.btn, main#main .section-head a')];
  const link = links.find(a => createWords.test(a.textContent.trim()));
  if (link) return link;
  const form = [...document.querySelectorAll('main#main form[data-drawer-form]')].find(f => !f.closest('tr') && createWords.test(f.querySelector('button[type=submit]')?.textContent.trim() ?? ''));
  return form?.querySelector('input:not([type=hidden]), select, textarea') ?? null;
}
function hintCreate() {
  const create = createAction();
  // The hint is drawn by CSS (a[data-kbd]::after), so the link's text and accessible name stay exactly as written.
  if (create instanceof HTMLAnchorElement && create.classList.contains('btn')) { create.dataset.kbd = 'C'; create.setAttribute('aria-keyshortcuts', 'C'); }
}

// ---- Tables: sort and quick filter (state in the URL: ?sort=<table>.<column>.<asc|desc>&find=<table>.<text>), clickable rows ----
const params = () => new URL(location.href).searchParams;
function tableParam(state, name, index) {
  const prefix = index + '.';
  return state.getAll(name).find(value => value.startsWith(prefix))?.slice(prefix.length) ?? '';
}
function updateTableParam(state, name, index, value) {
  const prefix = index + '.';
  const others = state.getAll(name).filter(entry => !entry.startsWith(prefix));
  state.delete(name);
  for (const entry of others) state.append(name, entry);
  if (value) state.append(name, prefix + value);
}
function saveTableParam(name, index, value) {
  const url = new URL(location.href);
  updateTableParam(url.searchParams, name, index, value);
  history.replaceState(history.state, '', url);
}
const cellValue = cell => {
  const text = (cell?.dataset.sort ?? cell?.textContent ?? '').trim();
  const number = text.replace(/[₹,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
  if (/^-?\d+(\.\d+)?%?$/.test(number)) return { n: parseFloat(number), t: text };
  const date = /^\d{4}-\d{2}-\d{2}/.test(text) ? Date.parse(text.slice(0, 19)) : NaN;
  return Number.isNaN(date) ? { n: null, t: text.toLowerCase() } : { n: date, t: text };
};
// A single table keeps links, filters and row order intact when switching phone layouts.
document.addEventListener('click', event => {
  const toggle = event.target.closest?.('.record-toggle');
  if (toggle) toggle.setAttribute('aria-pressed', String(toggle.getAttribute('aria-pressed') !== 'true'));
});
function enhanceTables(state = params(), save = saveTableParam) {
  for (const toggle of document.querySelectorAll('main#main .record-toggle')) toggle.hidden = false;
  const tables = [...document.querySelectorAll('main#main .table-wrap > table')];
  tables.forEach((table, t) => {
    if (table.dataset.enhanced) return;
    table.dataset.enhanced = '1';
    const body = table.tBodies[0];
    const head = table.tHead?.rows[0];
    if (!body || !head || body.rows.length < 2 || [...body.rows].some(r => [...r.cells].some(c => c.rowSpan > 1 || c.colSpan > 1))) { clickableRows(table); return; }
    const original = [...body.rows];
    const wrap = table.closest('.table-wrap');
    const caption = table.caption?.textContent.trim() || 'rows';
    const tools = document.createElement('div');
    tools.className = 'table-tools';
    const picker = document.createElement('select');
    picker.className = 'table-order';
    picker.setAttribute('aria-label', 'Sort ' + caption);
    picker.add(new Option('Original order', ''));
    function applyOrder(value) {
      const [column, dir] = value.split('.');
      sortTable(table, original, Number(column), dir);
      picker.value = value;
    }
    function changeOrder(value) {
      applyOrder(value);
      save('sort', t, value);
    }
    // Headers and the mobile picker operate on the same rows and ordering.
    [...head.cells].forEach((th, c) => {
      const label = th.textContent.trim();
      if (!label || th.querySelector('button, a, input')) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sort';
      button.title = 'Sort by ' + label;
      button.append(...th.childNodes);
      th.append(button);
      picker.add(new Option(label + ' · Ascending', c + '.asc'));
      picker.add(new Option(label + ' · Descending', c + '.desc'));
      button.addEventListener('click', () => {
        const dir = th.getAttribute('aria-sort') === 'ascending' ? 'desc' : th.getAttribute('aria-sort') === 'descending' ? '' : 'asc';
        changeOrder(dir ? c + '.' + dir : '');
      });
    });
    if (original.length >= 6) {
      tools.innerHTML = `<label class="table-filter"><span class="sr-only">Filter ${esc(caption)}</span>${svg('search')}<input type="search" placeholder="Filter ${esc(caption.toLowerCase())}…" autocomplete="off"><kbd aria-hidden="true">/</kbd></label><span class="table-count" role="status"></span><button type="button" class="clear-table-filter" hidden>Clear filter</button>`;
      wrap.before(tools);
      const input = tools.querySelector('input');
      const clear = tools.querySelector('.clear-table-filter');
      const reset = () => {
        input.value = '';
        input.dispatchEvent(new Event('input'));
        input.focus();
      };
      clear.addEventListener('click', reset);
      input.addEventListener('input', () => {
        filterTable(table, tools, input.value);
        save('find', t, input.value.trim() ? input.value : '');
      });
      input.addEventListener('keydown', event => {
        if (event.key === 'Escape' && input.value) { event.preventDefault(); event.stopPropagation(); reset(); }
        if (event.key === 'Enter' && !event.isComposing) event.preventDefault();
      });
      input.value = tableParam(state, 'find', t);
      filterTable(table, tools, input.value);
    }
    if (wrap.querySelector('.record-toggle') && picker.options.length > 1) {
      picker.addEventListener('change', () => changeOrder(picker.value));
      tools.append(picker);
      if (!tools.isConnected) { tools.classList.add('order-only'); wrap.before(tools); }
    }
    const order = tableParam(state, 'sort', t);
    if (order && [...picker.options].some(option => option.value === order)) applyOrder(order);
    clickableRows(table);
  });
}
function sortTable(table, original, column, dir) {
  const body = table.tBodies[0];
  for (const th of table.tHead.rows[0].cells) th.removeAttribute('aria-sort');
  if (!dir) { body.append(...original); return; }
  table.tHead.rows[0].cells[column]?.setAttribute('aria-sort', dir === 'asc' ? 'ascending' : 'descending');
  const rows = [...original].sort((a, b) => {
    const x = cellValue(a.cells[column]), y = cellValue(b.cells[column]);
    const result = x.n !== null && y.n !== null ? x.n - y.n : String(x.t).localeCompare(String(y.t), 'en', { numeric: true });
    return dir === 'asc' ? result : -result;
  });
  body.append(...rows);
}
// Search words across separate columns; allow amounts with or without digit grouping.
const tableText = text => text.toLowerCase().replace(/(\d),(?=\d)/g, '$1');
function filterTable(table, tools, text) {
  const terms = tableText(text).trim().split(/\s+/).filter(Boolean);
  const rows = table.tBodies[0].rows;
  let visible = 0;
  for (const row of rows) {
    const content = tableText([...row.cells].map(cell => cell.textContent.trim()).join(' '));
    const hit = terms.every(term => content.includes(term));
    row.hidden = !hit;
    if (hit) visible++;
  }
  tools.querySelector('.table-count').textContent = terms.length ? `${visible} of ${rows.length} rows` : `${rows.length} rows`;
  tools.querySelector('.clear-table-filter').hidden = !terms.length;
  tools.querySelector('kbd').hidden = !!text;
  let empty = tools.nextElementSibling?.nextElementSibling;
  if (!empty?.matches('.empty-state[data-filter-empty]')) empty = null;
  if (terms.length && !visible) {
    if (!empty) {
      empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.dataset.filterEmpty = '';
      empty.innerHTML = '<p class="empty-title"></p><p class="empty">Try fewer words or clear the filter to see all rows.</p>';
      table.closest('.table-wrap').after(empty);
    }
    empty.querySelector('.empty-title').textContent = `No rows match “${text.trim()}”.`;
  } else empty?.remove();
}
// A row with one link (or one drawer link) can be clicked anywhere; the link stays the keyboard target.
function clickableRows(table) {
  for (const row of table.tBodies[0]?.rows ?? []) {
    const links = [...row.querySelectorAll('a[href]')];
    if (!links.length || row.querySelector('form, button, input, select, textarea')) continue;
    const primary = links.find(a => a.matches('[data-opens-drawer]')) ?? (links.length === 1 ? links[0] : null);
    if (!primary) continue;
    row.dataset.rowLink = '';
    row.addEventListener('click', event => {
      if (event.target instanceof Element && event.target.closest('a, button, input, label, summary')) return;
      if (getSelection()?.toString()) return;
      primary.click();
    });
  }
}

// ---- Empty states: a reason is already written by the page; add the one action that resolves it. ----
function enhanceEmpty() {
  const create = createAction();
  const filtered = [...params().keys()].some(k => !['sort', 'find'].includes(k)) && find('main#main form.filters, main#main form[method=get]');
  // A page-level action may be unrelated to an individual empty table.
  const states = document.querySelectorAll('main#main p.empty');
  if (document.querySelectorAll('main#main .section').length > 1 || states.length > 1) return;
  for (const empty of states) {
    if (empty.dataset.enhanced) continue;
    empty.dataset.enhanced = '1';
    if (filtered) {
      const clear = document.createElement('a');
      clear.className = 'btn btn-secondary';
      clear.href = location.pathname;
      clear.textContent = 'Clear filters';
      empty.after(wrapActions(clear));
    } else if (create && !empty.closest('form')) {
      const action = document.createElement(create instanceof HTMLAnchorElement ? 'a' : 'button');
      action.className = create instanceof HTMLAnchorElement ? 'btn' : 'btn-secondary';
      if (create instanceof HTMLAnchorElement) action.href = create.href;
      else { action.type = 'button'; action.addEventListener('click', () => { create.scrollIntoView({ block: 'center' }); create.focus(); }); }
      action.textContent = create instanceof HTMLAnchorElement ? create.textContent.trim() : (create.form?.querySelector('button[type=submit]')?.textContent.trim() ?? 'Start');
      empty.after(wrapActions(action));
    }
  }
}
const wrapActions = el => { const div = document.createElement('div'); div.className = 'empty-actions'; div.append(el); return div; };

function enhance() { showOtherTasks(); hintCreate(); enhanceTables(); enhanceEmpty(); }
enhance();
document.addEventListener('myp:main-updated', enhance);
