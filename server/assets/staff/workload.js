import { approvalControl } from './section-tabs.js';
import { supervisorPlan, rolePlan, suggestedWork, reviewDirectory, reviewOptions, reviewPeople } from './journeys.js';

// Load after the home page so a slow reporting service cannot hold up navigation.
let current;
let overviewRequest;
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

function renderDesk(root, data) {
  const routes = [...document.querySelectorAll('#sidebar [data-nav-group] a[href^="/"]')].map(a=>a.pathname);
  const supervisor = data.role === 'ticketing-supervisor';
  const plan = supervisor ? supervisorPlan(data,routes) : rolePlan(data,routes);
  if (!plan) return;
  const {step, shortcuts} = plan;
  const name = plan.name ?? 'Ticketing supervisor';
  const desk = element('section','','cw-desk role-desk');
  desk.dataset.roleDesk = data.role;
  let image = document.querySelector('#assignment-card img')?.cloneNode();
  if (plan.art) {
    image = element('img');
    image.alt = '';
    image.src = '/staff/art/' + plan.art;
  }
  if (image) desk.append(image);
  const greeting = document.querySelector('#main > .today-head [data-greeting]')?.textContent;
  const state = element('div',step.status ?? (greeting?.startsWith('Welcome') ? greeting : name),'cw-state');
  if (step.ready) state.dataset.ready = 'true';
  // The page keeps its single h1 (the overview's, used by Classic view); the desk title is styled to match.
  desk.append(state,element('h2',step.title,'cw-title'),element('p',step.detail));
  if (step.owner && step.owner !== data.role) desk.append(duty(data,step.owner));
  function link(text,href,cls) {
    const a = element('a',text,cls);
    a.href = href;
    return a;
  }
  // Who has the step now, as a person card: initials, name, role, Call and Copy (from the server's path, src/eticket-path.ts).
  if (step.total) {
    const bar = element('div','','path-bar');
    bar.setAttribute('role','progressbar'); bar.setAttribute('aria-valuemin','0'); bar.setAttribute('aria-valuemax',String(step.total)); bar.setAttribute('aria-valuenow',String(Math.min(step.done,step.total)));
    bar.setAttribute('aria-label',step.done + ' of ' + step.total + ' steps done');
    for (let i = 0; i < step.total; i++) { const seg = element('span'); seg.dataset.mark = i < step.done ? 'done' : i === step.done ? (step.waiting ? 'waiting' : 'now') : 'later'; bar.append(seg); }
    const wrap = element('div','','cw-progress');
    wrap.append(bar, element('small','Step ' + Math.min(step.done + 1, step.total) + ' of ' + step.total));
    desk.append(wrap);
  }
  if (step.person) {
    const card = element('div','','person-card cw-person');
    card.append(element('b', step.personHeading || (step.waiting ? 'Who has this now' : 'Who acts next'),'person-heading'));
    const row = element('div','','person-row');
    const avatar = element('span', step.person.name.split(/\s+/).filter(Boolean).slice(0,2).map(w => w[0].toUpperCase()).join(''),'person-avatar');
    avatar.setAttribute('aria-hidden','true');
    const who = element('div'); who.append(element('strong', step.person.name), element('small', step.person.role));
    row.append(avatar, who); card.append(row);
    if (step.person.phone) {
      const actions = element('div','','person-actions');
      const call = link('☎ Call ' + (step.person.phoneText || step.person.phone), 'tel:' + (step.person.phone.startsWith('+') ? step.person.phone : '+91' + step.person.phone.replace(/\D/g,'')), 'person-call');
      const copy = element('button','Copy number','person-copy'); copy.type = 'button'; copy.dataset.copyText = step.person.phone;
      actions.append(call, copy); card.append(actions);
    } else card.append(element('p','No work mobile on the roster','person-nophone'));
    desk.append(card);
  }
  if (step.waiting && step.person) {
    const help = element('details','','cw-help');
    help.append(element('summary','Need help?'),
      element('p','Call ' + step.person.name + (step.person.phone ? ' (' + (step.person.phoneText || step.person.phone) + ')' : '') + ' if nothing has changed after a working day. Say which temple you are calling about and which step you are on.'));
    desk.append(help, link('Check again',location.pathname,'cw-check'), link(step.action,step.href,'cw-check'));
  } else if (step.waiting) {
    // Blocked: name who acts next and give a message to send them, as the cashier desk does.
    const who = data.names?.[step.owner] ?? ('your ' + (step.owner ?? '').split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' '));
    const help = element('details','','cw-help');
    const me = data.names?.[data.role];
    const place = document.querySelector('.topbar-place')?.textContent;
    help.append(element('summary','Request help'),element('p','Share this with '+who+'.'),
      element('blockquote',[me, place, name, step.help].filter(Boolean).join(' · ')));
    const share = element('button','Share or copy message');
    share.type = 'button';
    share.dataset.shareCounter = '';
    const status = element('p');
    status.setAttribute('role','status');
    help.append(share,status);
    const again = link('Check again',location.pathname,'cw-check');
    desk.append(help,again,link(step.action,step.href,'cw-check'));
  } else desk.append(link(step.action+' →',step.href,'cw-action'));
  if (data.incomplete || data.unavailable?.length) desk.append(element('p','Some queues are unavailable. Refresh to check again.'));
  const nav = element('nav');
  nav.setAttribute('aria-label',name+' tasks');
  function shortcut(item) {
    const a = link(item.label,item.href);
    if (item.note) {
      const note = element('small',item.note);
      if (item.blocked) note.dataset.blocked = '';
      a.append(note);
    }
    return a;
  }
  for (const item of shortcuts.slice(0,3)) nav.append(shortcut(item));
  // Ministry: the temple chooser is hidden behind the desk; keep one way to reach it.
  if (document.querySelector('#main .ministry-scope')) nav.append(link('Choose a temple','/ministry?desk=services#administration'));
  if (shortcuts.length>3) {
    const more = element('details');
    more.append(element('summary','More tasks ▾'));
    const list = element('ul');
    for (const item of shortcuts.slice(3)) {
      const li = element('li');
      li.append(shortcut(item),element('p',item.detail));
      list.append(li);
    }
    more.append(list);
    nav.append(more);
  }
  if (nav.childElementCount) desk.append(nav);
  root.before(desk);
}
function mount() {
  document.querySelector("main#main > .role-desk")?.remove();
  current?.abort();
  overviewRequest = null;
  // Today: the job to do first, the live queues on the left and the day's checklist on the right (src/role-view.ts todayWork).
  const root = document.querySelector('main#main > .overview.today');
  const panel = root?.querySelector('[data-today-work]');
  const scope = document.querySelector('meta[name=work-scope]')?.content;
  if (!panel || !scope || new URLSearchParams(location.search).get('q')?.trim()) return;
  const path = location.pathname.split('/')[1];
  if (!['temple','ministry'].includes(path)) return;
  const first = root.querySelector('.today-first');
  const body = panel.querySelector('[data-live=work]'), day = panel.querySelector('[data-live=day]');
  // Keep explicit recommendations (resume a sale, accept cash, finish setup)
  // intact. Only replace a generic starting point, and never move a focused link.
  const fallback = first?.querySelector(':is([data-default-action],[data-blocked-action])');
  const original = fallback?.cloneNode(true);
  // Live work can change the suggested service. Keep the adjacent guide in sync.
  const guide = first?.querySelector('[data-open-guide]');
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
    // A count reads as the job itself ("3 unremitted donations"); a duty keeps its service name and what to check.
    const label = /^[A-Z][a-z]/.test(row.label ?? '') ? row.label[0].toLowerCase() + row.label.slice(1) : row.label;
    const job = row.detail ? row.module : row.count > 1 || row.priority ? row.count.toLocaleString('en-IN') + ' ' + label : row.label;
    const link = element('a', row.action === 'View' ? 'Open ' + row.module : row.action, 'button');
    link.href = row.href;
    syncGuide(row.href);
    fallback.replaceChildren(element('strong', job), element('p', row.detail ?? row.module), link);
    return row;
  }
  const ending = new URLSearchParams(location.search).get('plan') === 'end';
  const focusedHome = !ending && !location.hash && !new URLSearchParams(location.search).has('desk') &&
    document.querySelector('main#main :is([data-ticket-supervisor],[data-role-desk])');
  if (focusedHome) {
    const loading = element('section','','cw-desk role-desk');
    loading.append(element('p','Checking your work…'));
    loading.setAttribute('role','status');
    root.before(loading);
  }
  panel.classList.add('workload');
  panel.dataset.plan = ending ? 'end' : 'start';
  const modes = element('nav', '', 'day-modes');
  modes.setAttribute('aria-label', 'Daily checklist');
  for (const end of [false, true]) {
    const url = new URL(location.href);
    url.hash = '';
    if (url.searchParams.get('desk') === 'tasks') url.searchParams.delete('desk');
    if (end) url.searchParams.set('plan', 'end');
    else url.searchParams.delete('plan');
    const link = element('a', end ? 'End my day' : 'Start my day');
    link.href = url.pathname + url.search;
    if (end === ending) link.setAttribute('aria-current', 'page');
    modes.append(link);
  }
  const head = element('div', '', 'work-head');
  const refresh = element('button', 'Refresh');
  refresh.type = 'button';
  const filter = element('select');
  filter.setAttribute('aria-label', 'Filter work by module');
  filter.hidden = true;
  const status = element('span');
  status.setAttribute('role', 'status');
  head.append(status, filter, refresh);
  panel.querySelectorAll(':scope > .work-head, .day-modes').forEach(old => old.remove());
  panel.append(head);
  day.before(modes);
  panel.querySelector('[data-work-title]').textContent = ending ? '1 · Finish or hand over open work' : 'Also waiting for you';
  // Single requests are listed by name on the page already. Their count is left out when it says nothing more.
  const listed = new Map();
  for (const a of panel.querySelectorAll('[data-group=waiting] [data-step=waiting] strong a')) listed.set(a.pathname, (listed.get(a.pathname) ?? 0) + 1);

  function show(data) {
    const reviews = data.reviews ?? [];
    let next = suggestedWork(data);
    // A service that is not open never stands in front of work this person can do now.
    const duty1 = fallback?.matches('[data-blocked-action]') && (!next || next.priority === 'info') && reviews.find(r => !r.secondary);
    if (duty1) next = { module: duty1.label, href: duty1.href, action: 'Open ' + duty1.label, detail: duty1.start };
    const shown = ending ? undefined : suggest(next);
    if (focusedHome) renderDesk(root,data);
    const work = ending ? [...data.rows.filter(r => r.priority !== 'info'), ...(data.closing ?? [])] : data.rows;
    // Each closed service is listed once, under "Services not open yet". Name the people who act next there.
    const places = [...root.querySelectorAll('[data-paths]')];
    const placeOf = entry => places.find(p => p.dataset.paths.split(' ').includes(entry.href.split(/[?#]/)[0]));
    root.querySelectorAll('[data-paths] .today-people').forEach(old => old.remove());
    for (const entry of data.setup) {
      const place = placeOf(entry), names = (entry.owners ?? []).filter(o => o !== data.role && data.names?.[o]);
      if (!place || !names.length || place.querySelector('.today-people')) continue;
      const people = element('div', '', 'today-people');
      people.append(...names.map(o => duty(data, o)));
      place.querySelector('details').append(people);
    }
    const selected = filter.value;
    const modules = [...new Set([...work.map(r => r.module), ...reviews.map(r => r.label), ...data.setup.map(r => r.label)])].sort();
    filter.replaceChildren(new Option('All modules', ''), ...modules.map(m => new Option(m, m)));
    filter.hidden = ending || modules.length < 2;
    if (!ending && modules.includes(selected)) filter.value = selected;
    function render() {
      const chosen = work.filter(r => !filter.value || r.module === filter.value);
      // The job at the top of the page is not repeated here, unless it also offers "Who can review?".
      const rows = chosen.filter(r => !(r === shown && !/approv|awaiting|for review/i.test(r.label)) &&
        !(r.priority !== 'info' && (listed.get(r.href.split(/[?#]/)[0]) ?? 0) >= r.count));
      const info = ending ? [] : rows.filter(r => r.priority === 'info');
      body.replaceChildren();
      day.replaceChildren();
      const steps = reviews.filter(r => !filter.value || r.label === filter.value);
      const setup = data.setup.filter(entry => !placeOf(entry) && (!filter.value || entry.label === filter.value));
      const pending = rows.some(r => r.priority !== 'info');
      const opening = !ending && data.opening;
      const primary = steps.filter(step => !step.secondary);
      if (data.role === 'executive-officer') {
        const order = ['activation','staffing','rituals','sanitation','eticketing','counter'];
        primary.sort((a,b) => order.indexOf(a.key) - order.indexOf(b.key));
      }
      const openingSteps = filter.value ? steps : primary.length || setup.length ? primary : steps;
      if (!ending) {
        day.append(element('h3', data.role === 'executive-officer' ? 'Before temple activities begin today' : 'Before you start work today'));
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
        // A long checklist (a Ministry officer's) shows the first six; the rest are one press away.
        const later = [...checks.children].slice(6);
        if (later.length > 1) {
          const rest = element('details'), list = element('div', '', 'day-reviews');
          list.append(...later);
          rest.append(element('summary', 'Show ' + later.length + ' more'), list);
          day.append(checks, rest);
        } else if (checks.childElementCount) day.append(checks);
        else if (data.setup.length) day.append(element('p','Check the services not open yet to see which need activation and who can help.'));
      }
      if (ending) body.append(element('p', 'Review urgent items first. If something must wait, tell the next person what is open, who owns it and when it is due.'));
      if (!pending && data.checked.length && !data.unavailable.length && !data.limited.length &&
          (!filter.value || data.checked.includes(filter.value))) {
        const none = element('p', '', 'today-none');
        const more = !ending && (shown || listed.size || panel.querySelector('.today-ask'));
        none.append(element('strong', more ? 'Nothing else is waiting' : 'Nothing is waiting for you'), element('small', 'No pending items reported by the queues checked.'));
        body.append(none);
      }
      if (!rows.length && !steps.length && !data.checked.length && !data.limited.length && !data.unavailable.length && !data.setup.length) {
        const access = element('a', 'Check your assignment'); access.className = 'tap';
        access.href = '/staff/sign-in?manage';
        body.append(element('p', 'No queues assigned to this role.'), access);
      }
      const more = element('details');
      more.append(element('summary'));
      let extraCount = 0;
      const item = (r, parent) => {
        const link = element('a', '', 'work-item');
        link.href = r.href;
        link.dataset.priority = r.priority;
        const detail = element('span');
        detail.append(element('small', r.module), element('strong', r.label));
        link.append(element('span', r.count.toLocaleString('en-IN'), 'work-number'), detail,
          element('small', { urgent: 'Urgent', due: 'Pending', info: '' }[r.priority]), element('span', (r.action === 'Open ' + r.module ? 'Open' : r.action) + ' →'));
        parent.append(link);
        queueReview(link,r);
      };
      rows.filter(r => !info.includes(r)).forEach((r, i) => {
        const keep = ending || i < 4 || r.priority === 'urgent';
        if (!keep) extraCount++;
        item(r, keep ? body : more);
      });
      if (extraCount) {
        more.firstChild.textContent = 'Show ' + extraCount + ' more';
        body.append(more);
      }
      if (info.length) {
        body.append(element('h2', 'Today so far'));
        const rest = element('details');
        rest.append(element('summary', 'Show ' + (info.length - 4) + ' more'));
        info.forEach((r, i) => item(r, i < 4 ? body : rest));
        if (info.length > 4) body.append(rest);
      }
      if (data.limited.length) body.append(element('p', 'Some counts are outside this assignment for ' + data.limited.join(', ') + '.'));
      for (const note of data.guidance) body.append(element('p', note));
      if (data.limited.length || data.unavailable.length) {
        const link = element('a', 'Check your assignment'); link.className = 'tap';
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
        if (ending) day.append(element('h3', '2 · Check before you leave'));
        const list = element('div', '', 'day-reviews');
        const other = element('div', '', 'day-reviews');
        const hasFocus = !ending || primary.length > 0;
        for (const step of remaining) {
          const link = element('a');
          link.href = step.href;
          link.append(element('strong', step.label + ' →'), element('span', ending ? step.end : step.start));
          (step.secondary && hasFocus ? other : list).append(link);
        }
        if (ending) day.append(element('p', 'Manual checks for your current assignment. Open a service to verify the details.'), list);
        if (other.childElementCount) {
          const details = element('details');
          details.append(element('summary', 'Other services you can check (' + other.childElementCount + ')'), other);
          day.append(details);
        }
      }
      if (ending) {
        const footer = element('div', '', 'day-finish');
        const exit = element('a', 'Sign out', 'button');
        exit.href = '/staff/sign-in?signout';
        footer.append(element('p', 'Refresh after making changes. Signing out leaves open work, tills and handovers unchanged.'), exit);
        day.append(footer);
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
      // The home page already reads these queues. Share its in-flight request with the bell.
      const job = overviewRequest = fetch('/' + path + '/workload', { headers: { 'X-Work-Scope': scope, ...(window.__mypPolling ? { 'X-Session-Poll': '1' } : {}) }, cache: 'no-store', signal: controller.signal })
        .then(res => { if (!res.ok) throw new Error(String(res.status)); return res.json(); });
      const data = await job;
      if (!panel.isConnected || controller.signal.aborted) return;
      document.querySelector('main#main > .role-desk')?.remove();
      show(data);
      status.textContent = 'Updated ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch (err) {
      if (controller.signal.aborted) return;
      body.replaceChildren();
      day.replaceChildren();
      document.querySelector('main#main > .role-desk')?.remove();
      if (!ending) suggest();
      filter.hidden = true;
      status.textContent = err.message === '409' ? 'Assignment changed. Reload this page.' : 'Counts unavailable. Try Refresh.';
    } finally {
      if (current === controller) overviewRequest = null;
      if (!controller.signal.aborted) refresh.removeAttribute('aria-disabled');
    }
  }
  refresh.onclick = () => { if (!refresh.hasAttribute('aria-disabled')) load(); };
  load();
}
document.addEventListener('myp:main-updated', mount);
window.addEventListener('pageshow', event => { if (event.persisted) mount(); });
mount();

// The server selects eligible decisions for this session and active assignment.
// Keep the list in memory only. Opening the bell never changes a decision.
function approvalCenter() {
  const bell = document.querySelector('.approval-bell');
  const panel = document.getElementById('approval-center');
  const scope = document.querySelector('meta[name=work-scope]')?.content;
  const workspace = document.body.dataset.workspace;
  if (!bell || !panel || !scope || !['temple','ministry'].includes(workspace)) return;
  const badge = bell.querySelector('span');
  const status = panel.querySelector('[role=status]');
  const list = panel.querySelector('.approval-items');
  let pending;
  function clear(message) {
    list.replaceChildren();
    badge.hidden = true;
    status.textContent = message;
    bell.setAttribute('aria-label', 'Pending approvals. ' + message);
  }
  async function refresh() {
    if (document.hidden || pending) return;
    const controller = pending = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const {approvals, incomplete} = await (overviewRequest || fetch('/' + workspace + '/workload?approvals=1', {
        headers: {'X-Work-Scope': scope, ...(window.__mypPolling ? {'X-Session-Poll': '1'} : {})}, cache: 'no-store', signal: controller.signal,
      }).then(res => { if (!res.ok) throw new Error(String(res.status)); return res.json(); }));
      if (pending !== controller || document.hidden) return;
      const fragment = document.createDocumentFragment();
      let count = 0;
      for (const item of approvals) {
        const url = new URL(item.href, location.origin);
        if (url.origin !== location.origin || !url.pathname.startsWith('/' + workspace + '/')) continue;
        const link = element('a');
        link.href = url.href;
        link.append(element('small', item.module), element('strong', item.label));
        fragment.append(link);
        count += item.count;
      }
      list.replaceChildren(fragment);
      const message = count ? count + (count === 1 ? ' decision' : ' decisions') + ' for this assignment' : 'No approvals waiting for you.';
      status.textContent = incomplete ? (count ? message + '. ' : '') + 'Some approvals could not be checked.' : message;
      badge.textContent = count ? count > 99 ? '99+' : String(count) : '!';
      badge.hidden = !count && !incomplete;
      bell.setAttribute('aria-label', 'Pending approvals. ' + status.textContent);
    } catch (error) {
      if (pending === controller) clear(error.message === '409' ? 'Assignment changed. Reload this page.' : 'Approvals unavailable. Reopen to retry.');
    } finally {
      clearTimeout(timer);
      if (pending === controller) pending = null;
    }
  }
  function reset() {
    pending?.abort();
    pending = null;
    clear('Checking your assignment…');
    refresh();
  }
  panel.addEventListener('toggle', () => { if (panel.matches(':popover-open')) refresh(); });
  list.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link) return;
    panel.hidePopover();
    if (link.href === location.href) requestAnimationFrame(focusApproval);
  });
  document.addEventListener('visibilitychange', reset);
  document.addEventListener('myp:main-updated', reset);
  window.addEventListener('pageshow', event => { if (event.persisted) reset(); });
  // A timed refresh is not the person using the page: it must not keep an idle session alive (IA-G1).
  window.setInterval(() => { window.__mypPolling = true; refresh(); setTimeout(() => { window.__mypPolling = false; }, 2000); }, 60000);
  refresh();
}
function focusApproval() {
  document.querySelectorAll('[data-approval-focus]').forEach(el => el.removeAttribute('data-approval-focus'));
  if (!location.hash.startsWith('#approval-')) return;
  let id;
  try { id = decodeURIComponent(location.hash.slice(10)); } catch { return; }
  if (!id) return;
  const root = document.querySelector('dialog.drawer[open]') || document.querySelector('main');
  const input = approvalControl(root, id);
  if (input?.tagName === 'OPTION' && !input.form?.hasAttribute('data-edited')) input.selected = true;
  const target = input?.closest('tr,li') || input?.form;
  if (!target) return;
  for (let el = target; el; el = el.parentElement) if (el.matches('details')) el.open = true;
  target.tabIndex = -1;
  target.dataset.approvalFocus = '';
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'center'});
}
window.addEventListener('hashchange', () => requestAnimationFrame(focusApproval));
document.addEventListener('myp:record-open', () => requestAnimationFrame(focusApproval));
window.addEventListener('load', () => requestAnimationFrame(focusApproval));
approvalCenter();

// Re-read the active seats on every open. A successful switch rotates the
// session, so all page controls and approval counts must be rendered again.
function assignmentPicker(card) {
  const scope = document.querySelector('meta[name=work-scope]')?.content;
  if (!card || !scope) return;
  document.addEventListener('click',event=>{
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
        !event.target.closest('a[href="/staff/sign-in?manage"]') || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    card.showPopover();
    card.querySelector('button')?.focus();
  });
  const list = card.querySelector('[data-assignment-list]');
  const status = card.querySelector('[role=status]');
  const search = card.querySelector('input[type=search]');
  const headers = {'X-Work-Scope':scope};
  let reading, switching = false;
  const label = role => role.replace(/[._-]/g,' ').replace(/^./,c=>c.toUpperCase());
  const refresh = message => {
    status.textContent = message;
    search.hidden = true;
    const retry = element('button','Reload workspace');
    retry.type = 'button';
    retry.onclick = () => location.reload();
    list.replaceChildren(retry);
  };
  async function switchTo(previous, seat) {
    if (switching) return;
    if (document.querySelector('form[data-edited],form [aria-busy=true]')) {
      status.textContent = 'Save or discard your changes before switching assignments.';
      return;
    }
    switching = true;
    search.hidden = true;
    list.replaceChildren();
    status.textContent = 'Switching to '+(seat.label || label(seat.role))+'…';
    try {
      const res = await fetch('/v1/assignment',{method:'POST',headers:{...headers,'Content-Type':'application/json'},
        body:JSON.stringify({assignment:seat.id})});
      if (!res.ok) throw new Error();
      const {active} = await res.json();
      if (active?.id !== seat.id) throw new Error();
      const home = active.workspace === 'ministry' ? '/ministry' :
        active.role === 'cashier' && active.permissions.includes('ticket.issue') ? '/temple/counter/work' :
        '/temple';
      let destination = home;
      if (previous.workspace === active.workspace && previous.institution === active.institution &&
          /^\/(temple|ministry|audit)(\/|$)/.test(location.pathname)) {
        // Check access as the newly selected role before retaining a record or filter.
        const page = await fetch(location.href,{cache:'no-store',redirect:'manual'});
        if (page.ok && page.headers.get('content-type')?.includes('text/html')) destination = location.href;
        await page.body?.cancel();
      }
      location.replace(destination);
    } catch {
      refresh('Could not confirm the switch. Reload to check your active assignment.');
    }
  }
  // Temple drop-down (Shashi 2026-12-22): a person who holds jobs at more than one temple gets a "Working temple" list in the top bar, made
  // automatically from their jobs. One temple: nothing is shown. The choice is the same switch as in the card and takes effect for the session.
  (async () => {
    try {
      const res = await fetch('/v1/session',{headers,cache:'no-store'});
      if (!res.ok) return;
      const {active,assignments,places,joined} = await res.json();
      const seats = joined ? (places||[]) : (assignments||[]);
      const temples = new Map();
      for (const seat of seats) if (seat.workspace === 'temple' && !temples.has(seat.institution)) temples.set(seat.institution, seat);
      if (temples.size < 2 || !active || document.querySelector('[data-temple-switcher]')) return;
      const nameOf = seat => (assignments||[]).find(a=>a.id===seat.id)?.displayName || seat.institution;
      const wrap = element('label','','temple-switcher');
      wrap.dataset.templeSwitcher = '';
      wrap.append(element('span','Working temple'));
      const select = document.createElement('select');
      select.setAttribute('aria-label','Working temple');
      for (const [institution,seat] of temples) {
        const option = document.createElement('option');
        option.value = seat.id; option.textContent = nameOf(seat); option.selected = institution === active.institution;
        select.append(option);
      }
      if (active.workspace !== 'temple') select.prepend(Object.assign(document.createElement('option'),{textContent:'Choose a temple',value:'',selected:true,disabled:true}));
      select.onchange = () => { const seat = seats.find(a=>a.id===select.value); if (seat) switchTo(active,seat); };
      wrap.append(select);
      document.querySelector('.topbar-account')?.prepend(wrap);
    } catch {}
  })();
  card.addEventListener('toggle', async event => {
    reading?.abort();
    if (event.newState !== 'open' || switching) return;
    const request = reading = new AbortController();
    card.scrollTop = 0;
    list.replaceChildren();
    search.hidden = true;
    search.value = '';
    status.textContent = 'Loading your jobs…';
    try {
      const res = await fetch('/v1/session',{headers,cache:'no-store',signal:request.signal});
      if (!res.ok) throw new Error();
      const {active,assignments,places,joined,seatIds,name} = await res.json();
      if (request.signal.aborted) return;
      // The person's own name and initials head the switcher.
      if (name) {
        const who = card.querySelector('[data-person-name]');
        const initials = card.querySelector('[data-person-initials]');
        if (who) who.textContent = name;
        if (initials && !initials.hasAttribute('data-has-avatar')) initials.textContent = name.split(/\s+/).filter(Boolean).map(w=>w[0]).slice(0,1).concat(name.split(/\s+/).filter(Boolean).slice(1).slice(-1).map(w=>w[0])).join('').toUpperCase();
      }
      // OM-1 (Shashi 2026-12-19): no switching between jobs. The jobs at this place are listed plainly; everything they allow is already in
      // the menu. Only a person who works at two places (a temple and the Ministry) gets a button to move to the other place.
      const here = a => (seatIds||[active.id]).includes(a.id);
      const counter = station => station?.replace(/^syn-/,'').replace(/^counter-0*(\d+)$/i,'Counter $1').replace(/^gate-0*(\d+)$/i,'Gate $1');
      const jobs = joined ? assignments.filter(here) : assignments.filter(a=>a.id===active.id);
      const rows = jobs.map(seat=>{
        const row = element('div','','job-row');
        const detail = [counter(seat.station),seat.shift,seat.caseId && 'Case '+seat.caseId,seat.workOrderId && 'Work order '+seat.workOrderId].filter(Boolean).join(' · ');
        row.append(element('b',seat.label || label(seat.role)));
        if (detail) row.append(element('small',detail));
        return row;
      });
      // A test persona that acts as one seat at a time (joined: false) can still move to each of its other seats.
      const placesElsewhere = joined ? (places||[]).filter(p=>!here(p)) : assignments.filter(a=>a.id!==active.id);
      const moves = placesElsewhere.map(seat=>{
        const button = element('button','','assignment-option');
        button.type = 'button';
        const text = element('span');
        const where = seat.workspace === 'ministry' ? 'Ministry office' : (assignments.find(a=>a.id===seat.id)?.displayName || seat.institution);
        text.append(element('b',joined ? where : (seat.label || label(seat.role))),
          element('small',joined ? [seat.workspace === 'ministry' ? [seat.institution,seat.jurisdiction].filter(Boolean).join(' · ') : 'Temple',counter(seat.station)].filter(Boolean).join(' · ')
            : [where,seat.jurisdiction,counter(seat.station),seat.shift,seat.caseId,seat.workOrderId].filter(Boolean).join(' · ')));
        button.append(text,element('em',joined ? 'Go there' : 'Switch'));
        button.onclick = () => switchTo(active,seat);
        return button;
      });
      list.append(...rows);
      if (moves.length) {
        const heading = element('p',joined ? 'Your other place'+(moves.length>1?'s':'') : 'Switch to','job-heading');
        list.append(heading,...moves);
      }
      status.textContent = jobs.length > 1 ? '' : 'This is your only job here.';
      search.hidden = rows.length < 8;
      search.oninput = () => {
        const query = search.value.trim().toLowerCase();
        let count = 0;
        for (const row of rows) {
          row.hidden = !row.textContent.toLowerCase().includes(query);
          if (!row.hidden) count++;
        }
        status.textContent = count ? '' : 'No matching jobs.';
      };
    } catch {
      if (!request.signal.aborted) refresh('Assignments could not be loaded. Check your session.');
    }
  });
}
assignmentPicker(document.getElementById('assignment-card'));
// The top bar shows a counter by its own name where the assignment carries a generated counter id.
(async () => {
  const small = document.querySelector('.job-pill [data-station-id]');
  const scope = document.querySelector('meta[name=work-scope]')?.content;
  if (!small || !scope) return;
  try {
    const res = await fetch('/v1/session',{headers:{'X-Work-Scope':scope},cache:'no-store'});
    const {stationName} = res.ok ? await res.json() : {};
    if (!stationName) return;
    const id = small.dataset.stationId.replace(/^syn-/,'');
    for (const node of [small, ...document.querySelectorAll('#assignment-card .job-current small')])
      node.textContent = node.textContent.replace(id, stationName);
    const trigger = small.closest('.assignment-trigger');
    trigger?.setAttribute('aria-label', trigger.getAttribute('aria-label').replace(id, stationName));
  } catch {}
})();
