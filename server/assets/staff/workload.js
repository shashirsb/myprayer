import { reviewDirectory, reviewOptions, reviewPeople } from './journeys.js';

// Load after the home page so a slow reporting service cannot hold up navigation.
let current;
function element(tag, text, className) {
  const el = document.createElement(tag);
  if (text) el.textContent = text;
  if (className) el.className = className;
  return el;
}

function duty(data, role) {
  const holder = element('div', '', 'duty-holder');
  holder.append(element('b', role.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')));
  if (data.names?.[role]) holder.append(element('small', data.names[role]));
  return holder;
}

function queueReview(link, row) {
  if (!/approv|awaiting .*review|awaiting .*decision|for review/i.test(row.label)) return;
  const target = link.pathname;
  const nav = [...document.querySelectorAll('#sidebar [data-nav-group] a[href^="/"]')]
    .filter(a=>a.pathname===target || target.startsWith(a.pathname+'/'))
    .sort((a,b)=>b.pathname.length-a.pathname.length)[0];
  const group = nav?.closest('[data-nav-group]')?.dataset.navGroup;
  if (!group) return;
  const details = element('details','','approval-inline');
  const summary = element('summary','Who can review?');
  const content = element('div','','approval-grid');
  details.append(summary,content);
  link.after(details);
  details.addEventListener('toggle',async ()=>{
    if (!details.open) return;
    content.replaceChildren(element('small','Checking review contacts…'));
    try {
      const stages = await reviewDirectory(group);
      if (!details.isConnected) return;
      const options = /tariffs/i.test(row.label) ? stages.filter(s=>s.label==='Rate review') :
        reviewOptions(stages, group === 'stores' && row.label === 'Requests awaiting another approver' ? 'Purchase requests' : row.label,[]);
      content.replaceChildren();
      for (const stage of options) {
        const card = element('div');
        card.append(element('b',stage.workflow+' · '+stage.label),reviewPeople(stage,/another approver/.test(row.label)));
        content.append(card);
      }
      if (!options.length) content.append(element('small','Open the record to check its approval stage.'));
    } catch {
      content.replaceChildren(element('small','Open the record to confirm the current reviewer.'));
    }
  });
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
  const ending = new URLSearchParams(location.search).get('plan') === 'end';
  const panel = element('section', '', 'workload');
  panel.dataset.plan = ending ? 'end' : 'start';
  const modes = element('nav', '', 'day-modes');
  modes.setAttribute('aria-label', 'Daily checklist');
  for (const end of [false, true]) {
    const url = new URL(location.href);
    url.hash = '';
    if (end) url.searchParams.set('plan', 'end');
    else url.searchParams.delete('plan');
    const link = element('a', end ? 'End my day' : 'Start my day');
    link.href = url.pathname + url.search;
    if (end === ending) link.setAttribute('aria-current', 'page');
    modes.append(link);
  }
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
  head.append(modes, status, filter, refresh);
  panel.append(head, body);
  hero.after(panel);

  function show(data) {
    if (!ending) suggest(data.rows[0]);
    const reviews = data.reviews ?? [];
    const work = ending ? [...data.rows.filter(r => r.priority !== 'info'), ...(data.closing ?? [])] : data.rows;
    const selected = filter.value;
    const modules = [...new Set([...work.map(r => r.module), ...reviews.map(r => r.label), ...data.setup.map(r => r.label)])].sort();
    filter.replaceChildren(new Option('All modules', ''), ...modules.map(m => new Option(m, m)));
    filter.hidden = ending || modules.length < 2;
    if (!ending && modules.includes(selected)) filter.value = selected;
    function render() {
      const rows = work.filter(r => !filter.value || r.module === filter.value);
      body.replaceChildren();
      const steps = reviews.filter(r => !filter.value || r.label === filter.value);
      const setup = data.setup.filter(entry => !filter.value || entry.label === filter.value);
      const pending = rows.some(r => r.priority !== 'info');
      const opening = !ending && data.opening;
      const primary = steps.filter(step => !step.secondary);
      if (data.role === 'executive-officer') {
        const order = ['activation','staffing','rituals','sanitation','eticketing','counter'];
        primary.sort((a,b) => order.indexOf(a.key) - order.indexOf(b.key));
      }
      const openingSteps = filter.value ? steps : primary.length || setup.length ? primary : steps;
      if (!ending) {
        const intro = element('div', '', 'day-intro');
        intro.append(duty(data, data.role), element('h2', data.role === 'executive-officer'
          ? 'Before temple activities begin today' : 'Before you start work today'));
        body.append(intro);
        const checks = element('div', '', 'day-reviews');
        for (const step of openingSteps) {
          const next = step.key === 'counter' && opening;
          const card = element('a');
          card.href = next ? next.href : step.href;
          card.append(element('strong', next ? next.title + ' →' : step.label + ' →'),
            element('span', next ? next.detail : step.start));
          const owner = next ? next.role : step.owner;
          if (owner !== data.role) card.append(duty(data, owner));
          checks.append(card);
        }
        if (checks.childElementCount) body.append(checks);
        else if (setup.length) body.append(element('p','Check setup below to see which services need activation and who can help.'));
      }
      body.append(element('h2', ending ? '1 · Finish or hand over open work' : 'What needs attention'));
      if (ending) body.append(element('p', 'Review urgent items first. If something must wait, tell the next person what is open, who owns it and when it is due.'));
      if (!pending && data.checked.length && !data.unavailable.length && !data.limited.length &&
          !setup.length && (!filter.value || data.checked.includes(filter.value))) {
        body.append(element('p', 'No pending items reported by the queues checked.'));
      }
      if (!rows.length && !steps.length && !data.checked.length && !data.limited.length && !data.unavailable.length && !setup.length) {
        const access = element('a', 'Check your assignment');
        access.href = '/staff/sign-in?manage';
        body.append(element('p', 'No queues assigned to this role.'), access);
      }
      const more = element('details');
      more.append(element('summary'));
      let extraCount = 0;
      rows.forEach((r, i) => {
        const link = element('a', '', 'work-item');
        link.href = r.href;
        link.dataset.priority = r.priority;
        const detail = element('span');
        detail.append(element('small', r.module), element('strong', r.label));
        link.append(element('span', r.count.toLocaleString('en-IN'), 'work-number'), detail,
          element('small', { urgent: 'Urgent', due: 'Pending', info: 'Status' }[r.priority]), element('span', r.action + ' →'));
        const parent = ending || i < 4 || r.priority === 'urgent' ? body : more;
        if (parent===more) extraCount++;
        parent.append(link);
        queueReview(link,r);
      });
      if (extraCount) {
        more.firstChild.textContent = 'Show ' + extraCount + ' more';
        body.append(more);
      }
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
      if (setup.length) {
        const group = element('details', '', 'work-links');
        group.open = true;
        group.append(element('summary', 'Check setup (' + setup.length + ')'));
        const list = element('ul');
        for (const entry of setup) {
          const link = element('a', entry.label);
          link.href = entry.href;
          const item = element('li');
          item.append(link, document.createTextNode(entry.next));
          for (const owner of entry.owners ?? []) {
            if (owner !== data.role && data.names?.[owner]) item.append(duty(data, owner));
          }
          list.append(item);
        }
        group.append(list);
        body.append(group);
      }
      const remaining = ending ? steps : steps.filter(step => !openingSteps.includes(step));
      if (remaining.length) {
        if (ending) body.append(element('h2', '2 · Check before you leave'));
        const list = element('div', '', 'day-reviews');
        const other = element('div', '', 'day-reviews');
        const hasFocus = !ending || primary.length > 0;
        for (const step of remaining) {
          const link = element('a');
          link.href = step.href;
          link.append(element('strong', step.label + ' →'), element('span', ending ? step.end : step.start));
          (step.secondary && hasFocus ? other : list).append(link);
        }
        if (ending) body.append(element('p', 'Manual checks for your current assignment. Open a service to verify the details.'), list);
        if (other.childElementCount) {
          const details = element('details');
          details.append(element('summary', 'Other services you can check (' + other.childElementCount + ')'), other);
          body.append(details);
        }
      }
      if (ending) {
        const footer = element('div', '', 'day-finish');
        const exit = element('a', 'Sign out', 'button');
        exit.href = '/staff/sign-in?signout';
        footer.append(element('p', 'Refresh after making changes. Signing out leaves open work, tills and handovers unchanged.'), exit);
        body.append(footer);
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
      if (!ending) suggest();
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
