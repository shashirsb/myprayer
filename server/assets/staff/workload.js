// Load after the home page so a slow reporting service cannot hold up navigation.
let current;
function element(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function mount() {
  current?.abort();
  const hero = document.querySelector('main#main :is(.temple-overview,.ministry-overview) > .hero, main#main .role-home > .role-hero');
  const scope = document.querySelector('meta[name=work-scope]')?.content;
  if (!hero || !scope || new URLSearchParams(location.search).get('q')?.trim()) return;
  const path = location.pathname.split('/')[1];
  if (!['temple','ministry'].includes(path)) return;
  hero.parentElement.querySelector('.workload')?.remove();
  // Keep explicit recommendations (resume a sale, accept cash, finish setup)
  // intact. Only replace a generic starting point, and never move a focused link.
  const fallback = hero.querySelector('[data-default-action]');
  const original = fallback?.cloneNode(true);
  // Live work can change the suggested service. Keep the adjacent guide in sync.
  const guide = hero.querySelector('[data-open-guide]');
  const originalGroup = guide?.dataset.openGuide;
  function syncGuide(href) {
    if (!guide) return;
    const target = href && new URL(href, location.href).pathname;
    const links = [...document.querySelectorAll('#sidebar [data-nav-group] a[href^="/"]')];
    const match = target && links.filter(a => target === a.pathname || target.startsWith(a.pathname + '/'))
      .sort((a,b) => b.pathname.length - a.pathname.length)[0];
    const group = href ? match?.closest('[data-nav-group]')?.dataset.navGroup : originalGroup;
    guide.hidden = !group;
    if (group) guide.dataset.openGuide = group;
  }
  function suggest(row) {
    if (!fallback || fallback.matches(':focus-within, :hover')) return;
    if (!row || row.priority === 'info') {
      syncGuide();
      fallback.replaceChildren(...original.cloneNode(true).childNodes);
      return;
    }
    const link = element('a', row.action === 'View' ? 'Open ' + row.module : row.action, 'button');
    link.href = row.href;
    syncGuide(row.href);
    fallback.replaceChildren(element('strong', row.module), element('p', row.label + ' · ' + row.count.toLocaleString('en-IN')), link);
  }
  const panel = element('section', '', 'workload');
  panel.setAttribute('aria-label', 'Work by module');
  const head = element('div', '', 'work-head');
  const refresh = element('button', 'Refresh');
  refresh.type = 'button';
  const filter = element('select');
  filter.setAttribute('aria-label', 'Filter work by module');
  filter.hidden = true;
  const status = element('span');
  status.setAttribute('role', 'status');
  const body = element('div');
  head.append(element('h2', path === 'temple' ? 'Work at your temple' : 'Across your jurisdiction'), status, filter, refresh);
  panel.append(head, body);
  hero.after(panel);

  function show(data) {
    suggest(data.rows[0]);
    const selected = filter.value;
    const modules = [...new Set(data.rows.map(r => r.module))].sort();
    filter.replaceChildren(new Option('All modules', ''), ...modules.map(m => new Option(m, m)));
    filter.hidden = modules.length < 2;
    if (modules.includes(selected)) filter.value = selected;
    function render() {
      const rows = data.rows.filter(r => !filter.value || r.module === filter.value);
      body.replaceChildren();
      if (!hero.querySelector('[data-home-action]:not([data-default-action])') && data.checked.length && !data.unavailable.length && !rows.some(r => r.priority !== 'info')) {
        body.append(element('p', 'No pending work in the queues checked.'));
      }
      const more = element('details');
      more.append(element('summary', 'Show ' + (rows.length - 4) + ' more'));
      rows.forEach((r, i) => {
        const link = element('a', '', 'work-item');
        link.href = r.href;
        link.dataset.priority = r.priority;
        const detail = element('span');
        detail.append(element('small', r.module), element('strong', r.label));
        link.append(element('span', r.count.toLocaleString('en-IN'), 'work-number'), detail,
          element('small', { urgent: 'Urgent', due: 'Pending', info: 'Status' }[r.priority]), element('span', r.action + ' →'));
        (i < 4 ? body : more).append(link);
      });
      if (rows.length > 4) body.append(more);
      if (data.limited.length) body.append(element('p', 'Some counts are outside this assignment for ' + data.limited.join(', ') + '.'));
      for (const note of data.guidance) body.append(element('p', note));
      if (data.limited.length || data.unavailable.length) {
        const link = element('a', 'Check your assignment');
        link.href = '/staff/sign-in?manage';
        body.append(link);
      }
      if (data.unavailable.length) body.append(element('p', 'Could not load counts for ' + data.unavailable.join(', ') + '. Try Refresh.'));
      if (data.checked.length) {
        const checked = element('details');
        checked.append(element('summary', 'Modules checked (' + data.checked.length + ')'), element('p', data.checked.join(', ')));
        body.append(checked);
      }
      if (!body.childElementCount && !data.setup.length) {
        const access = element('a', 'Check your assignment');
        access.href = '/staff/sign-in?manage';
        body.append(element('p', 'No queues assigned to this role.'), access);
      }
      if (data.setup.length) {
        const group = element('details', '', 'work-links');
        group.append(element('summary', 'Check setup (' + data.setup.length + ')'));
        const list = element('ul');
        for (const entry of data.setup) {
          const link = element('a', entry.label);
          link.href = entry.href;
          const item = element('li');
          item.append(link, document.createTextNode(entry.next));
          list.append(item);
        }
        group.append(list);
        body.append(group);
      }
    }
    filter.onchange = render;
    render();
  }
  async function load() {
    current?.abort();
    const controller = current = new AbortController();
    refresh.setAttribute('aria-disabled', 'true');
    status.textContent = 'Checking…';
    try {
      const res = await fetch('/' + path + '/workload', { headers: { 'X-Work-Scope': scope }, cache: 'no-store', signal: controller.signal });
      if (!res.ok) throw new Error(String(res.status));
      const data = await res.json();
      if (!panel.isConnected || controller.signal.aborted) return;
      show(data);
      status.textContent = 'Updated ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (err) {
      if (controller.signal.aborted) return;
      body.replaceChildren();
      suggest();
      filter.hidden = true;
      status.textContent = err.message === '409' ? 'Assignment changed. Reload this page.' : 'Counts unavailable. Try Refresh.';
    } finally {
      if (!controller.signal.aborted) refresh.removeAttribute('aria-disabled');
    }
  }
  refresh.onclick = () => { if (!refresh.hasAttribute('aria-disabled')) load(); };
  load();
}
document.addEventListener('myp:main-updated', mount);
window.addEventListener('pageshow', event => { if (event.persisted) mount(); });
mount();
