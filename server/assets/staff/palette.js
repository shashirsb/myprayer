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

// ---- Recent pages (per browser, this workspace only) ----
const workspace = document.body.dataset.workspace ?? '';
const recentKey = 'myp-recent-' + workspace;
const pageTitle = () => (find('main h1')?.textContent ?? document.title.split(' · ')[0]).trim();
function recents() { try { return JSON.parse(localStorage.getItem(recentKey) ?? '[]'); } catch { return []; } }
try {
  if (workspace && find('main#main')) {
    const here = { label: pageTitle(), href: location.pathname + location.search };
    localStorage.setItem(recentKey, JSON.stringify([here, ...recents().filter(r => r.href !== here.href)].slice(0, 8)));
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
function items() {
  let routes = [];
  try { routes = JSON.parse(find('#app-commands')?.textContent ?? '[]'); } catch { routes = []; }
  const list = routes.map(r => ({ kind: 'go', label: r.label, meta: r.group, href: r.href, group: 'Go to' }));
  const seen = new Set(list.map(i => i.href));
  // Actions on this page: the page's own primary links and buttons, and the forms it offers.
  for (const el of document.querySelectorAll('main#main .page-actions a, main#main a.btn, main#main .section-head a')) {
    const label = el.textContent.trim();
    if (!label || seen.has(el.href + label)) continue;
    seen.add(el.href + label);
    list.push({ kind: 'action', label, meta: 'This page', el, group: 'Actions' });
  }
  for (const form of document.querySelectorAll('main#main form[data-drawer-form]')) {
    const heading = form.closest('section, .section, div')?.querySelector('h2, h3')?.textContent.trim();
    const button = form.querySelector('button[type=submit]')?.textContent.trim();
    const field = form.querySelector('input:not([type=hidden]), select, textarea');
    if (!button || !field || form.closest('tr')) continue;
    list.push({ kind: 'action', label: button + (heading && heading !== button ? ' — ' + heading : ''), meta: 'Form', focus: field, group: 'Actions' });
  }
  // Records listed on this page (the first link of each table row).
  for (const row of [...document.querySelectorAll('main#main .table-wrap tbody tr')].slice(0, 400)) {
    const link = row.querySelector('a[href]');
    if (!link) continue;
    const cells = [...row.cells].map(c => c.textContent.trim()).filter(Boolean);
    list.push({ kind: 'record', label: cells.slice(0, 3).join(' · ') || link.textContent.trim(), meta: link.matches('[data-opens-drawer]') ? 'Opens beside the list' : 'Record', el: link, group: 'On this page' });
  }
  const routeHrefs = new Set(routes.map(r => r.href));
  for (const r of recents()) if (r.href !== location.pathname + location.search && !routeHrefs.has(r.href)) list.push({ kind: 'recent', label: r.label, meta: r.href.split('?')[0], href: r.href, group: 'Recent' });
  list.push({ kind: 'key', label: 'Keyboard shortcuts', meta: '?', run: () => sheet(), group: 'Help' });
  list.push({ kind: 'key', label: 'Toggle sidebar', meta: '[', run: () => document.dispatchEvent(new CustomEvent('myp:toggle-nav')), group: 'Help' });
  return list;
}

// ---- The palette dialog (a combobox with a listbox, focus trapped by the modal dialog) ----
let palette = null;
function openPalette(initial = '') {
  if (palette) return;
  const returnTo = document.activeElement;
  palette = document.createElement('dialog');
  palette.className = 'palette';
  palette.setAttribute('aria-label', 'Search or jump to');
  palette.innerHTML = `<div class="palette-field">${svg('search')}<input type="text" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Search pages, actions and records…" aria-label="Search pages, actions and records"><kbd>Esc</kbd></div>` +
    '<ul class="palette-list" id="palette-list" role="listbox" aria-label="Results"></ul>' +
    '<div class="palette-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span><span><kbd>?</kbd> all shortcuts</span></div>';
  document.body.append(palette);
  const input = palette.querySelector('input');
  const listbox = palette.querySelector('ul');
  const all = items();
  let shown = [], active = 0;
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
    else if (item.href) location.assign(item.href);
  };
  const paint = () => {
    const query = input.value.trim();
    const order = ['Actions', 'Go to', 'On this page', 'Recent', 'Help'];
    shown = all.map(item => ({ item, hit: score(item.label + ' ' + (item.kind === 'go' ? item.meta : ''), query) }))
      .filter(x => x.hit && (query || x.item.kind !== 'record'))
      .sort((a, b) => query ? b.hit.score - a.hit.score : order.indexOf(a.item.group) - order.indexOf(b.item.group))
      .slice(0, query ? 40 : 60);
    if (!query) shown.sort((a, b) => order.indexOf(a.item.group) - order.indexOf(b.item.group));
    active = Math.min(active, Math.max(shown.length - 1, 0));
    if (!shown.length) {
      listbox.innerHTML = `<li class="palette-empty" role="presentation"><strong>Nothing matches “${esc(query)}”.</strong><span>Try fewer letters, or a module name such as “hundi” or “refunds”.</span></li>`;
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
  const move = delta => { if (!shown.length) return; active = (active + delta + shown.length) % shown.length; paint(); };
  input.addEventListener('input', () => { active = 0; paint(); });
  input.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n')) { event.preventDefault(); move(1); }
    else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p')) { event.preventDefault(); move(-1); }
    else if (event.key === 'Enter') { event.preventDefault(); choose(shown[active]?.item); }
    else if (event.key === 'Tab') event.preventDefault();
  });
  listbox.addEventListener('mousemove', event => {
    const option = event.target instanceof Element ? event.target.closest('[role=option]') : null;
    if (option && Number(option.dataset.index) !== active) { active = Number(option.dataset.index); paint(); }
  });
  listbox.addEventListener('click', event => {
    const option = event.target instanceof Element ? event.target.closest('[role=option]') : null;
    if (option) choose(shown[Number(option.dataset.index)]?.item);
  });
  palette.addEventListener('cancel', event => { event.preventDefault(); close(); });
  palette.addEventListener('click', event => { if (event.target === palette) close(); });
  palette.showModal();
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
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    if (palette) return;
    if (document.querySelector('dialog.modal[open]')) return;
    event.preventDefault();
    openPalette();
    return;
  }
  if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || typing(event.target) || anyDialogOpen()) return;
  const key = event.key;
  if (key === '?') { event.preventDefault(); sheet(); }
  else if (key === '/') {
    const filter = find('main#main .table-filter input') ?? find('main#main input[type=search]');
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
function setParam(name, value) {
  const url = new URL(location.href);
  if (value) url.searchParams.set(name, value); else url.searchParams.delete(name);
  history.replaceState(history.state, '', url);
}
const cellValue = cell => {
  const text = (cell?.dataset.sort ?? cell?.textContent ?? '').trim();
  const number = text.replace(/[₹,\s]/g, '').replace(/^\((.*)\)$/, '-$1');
  if (/^-?\d+(\.\d+)?%?$/.test(number)) return { n: parseFloat(number), t: text };
  const date = /^\d{4}-\d{2}-\d{2}/.test(text) ? Date.parse(text.slice(0, 19)) : NaN;
  return Number.isNaN(date) ? { n: null, t: text.toLowerCase() } : { n: date, t: text };
};
function enhanceTables() {
  const tables = [...document.querySelectorAll('main#main .table-wrap > table')];
  tables.forEach((table, t) => {
    if (table.dataset.enhanced) return;
    table.dataset.enhanced = '1';
    const body = table.tBodies[0];
    const head = table.tHead?.rows[0];
    if (!body || !head || body.rows.length < 2 || [...body.rows].some(r => [...r.cells].some(c => c.rowSpan > 1 || c.colSpan > 1))) { clickableRows(table); return; }
    const original = [...body.rows];
    // Sorting: header buttons (aria-sort on the header cell).
    [...head.cells].forEach((th, c) => {
      if (!th.textContent.trim() || th.querySelector('button, a, input')) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'sort';
      button.title = 'Sort by ' + th.textContent.trim();
      button.append(...th.childNodes);
      th.append(button);
      button.addEventListener('click', () => {
        const dir = th.getAttribute('aria-sort') === 'ascending' ? 'desc' : th.getAttribute('aria-sort') === 'descending' ? '' : 'asc';
        setParam('sort', dir ? `${t}.${c}.${dir}` : '');
        sortTable(table, original, c, dir);
      });
    });
    // Quick filter for longer tables.
    if (original.length >= 6) {
      const tools = document.createElement('div');
      tools.className = 'table-tools';
      const caption = table.caption?.textContent.trim() || 'rows';
      tools.innerHTML = `<label class="table-filter"><span class="sr-only">Filter ${esc(caption)}</span><svg class="icon" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="${icons.search}"/></svg><input type="search" placeholder="Filter ${esc(caption.toLowerCase())}…" autocomplete="off"><kbd aria-hidden="true">/</kbd></label><span class="table-count" aria-live="polite"></span>`;
      table.closest('.table-wrap').before(tools);
      const input = tools.querySelector('input');
      input.addEventListener('input', () => { setParam('find', input.value ? `${t}.${input.value}` : ''); filterTable(table, tools, input.value); });
      input.addEventListener('keydown', event => { if (event.key === 'Escape' && input.value) { event.preventDefault(); event.stopPropagation(); input.value = ''; input.dispatchEvent(new Event('input')); } });
      const found = params().get('find');
      if (found?.startsWith(t + '.')) { input.value = found.slice(String(t).length + 1); filterTable(table, tools, input.value); }
    }
    const sort = params().get('sort')?.split('.');
    if (sort && Number(sort[0]) === t) sortTable(table, original, Number(sort[1]), sort[2]);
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
function filterTable(table, tools, text) {
  const needle = text.trim().toLowerCase();
  let visible = 0;
  for (const row of table.tBodies[0].rows) {
    const hit = !needle || row.textContent.toLowerCase().includes(needle);
    row.hidden = !hit;
    if (hit) visible++;
  }
  tools.querySelector('.table-count').textContent = needle ? `${visible} of ${table.tBodies[0].rows.length}` : '';
  let empty = tools.nextElementSibling?.nextElementSibling;
  if (!empty?.matches('.empty-state[data-filter-empty]')) empty = null;
  if (needle && !visible) {
    if (!empty) {
      empty = document.createElement('div');
      empty.className = 'empty-state';
      empty.dataset.filterEmpty = '';
      empty.innerHTML = '<span class="empty-art" aria-hidden="true"></span><p class="empty-title"></p><p class="empty">The filter hides every row. Clear it to see them all.</p><div class="empty-actions"><button type="button" class="btn-secondary">Clear filter</button></div>';
      empty.querySelector('button').addEventListener('click', () => { const input = tools.querySelector('input'); input.value = ''; input.dispatchEvent(new Event('input')); input.focus(); });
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
  for (const empty of document.querySelectorAll('main#main p.empty')) {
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

function enhance() { hintCreate(); enhanceTables(); enhanceEmpty(); }
enhance();
document.addEventListener('myp:main-updated', enhance);
