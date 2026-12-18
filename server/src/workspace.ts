import { escapeHtml as e } from './drawer.ts';
import type { NavGroup, ShellContext } from './layout.ts';
import { matchesTask, taskWords } from './workflow.ts';

// The current assignment's menu is the only source for the service directory and guides.
export function workspaceRoute(current: string, workspace: string) {
  const url = new URL(current, 'https://workspace.invalid');
  const root = '/' + workspace;
  const params = url.searchParams;
  const selected = workspace === 'ministry' && url.pathname === root ? params.get('manage') : null;
  const home = selected ? root + '?manage=' + encodeURIComponent(selected) : root;
  // My tasks is part of Today. Its old address still works and opens Today.
  const asked = url.pathname === root && !params.has('task') ? params.get('desk') : null;
  const desk = asked === 'tasks' && !selected ? null : asked;
  const href = (key: string) => home + (key ? (selected ? '&' : '?') + 'desk=' + key : '');
  const pages = [
    { id:'', label: selected ? 'Temple actions' : 'Today', icon:'overview' },
    { id:'services', label:'Services', icon:'modules' },
    { id:'guides', label:'How it works', icon:'help' },
  ].map(p => ({ ...p, href:href(p.id), active: url.pathname === root && !params.has('task') && (desk ?? '') === p.id }));
  return { pages, selected, home, desk, query:params.get('q')?.trim() ?? '' };
}

export function directory(current: string, context: ShellContext, groups: NavGroup[], scene: (path: string) => string | null) {
  const route = workspaceRoute(current, context.workspace);
  const guide = route.desk === 'guides';
  if (!guide && route.desk !== 'services') return '';
  const title = guide ? 'How it works' : 'Services';
  const tiles = groups.filter(g => g.id !== 'overview').map(g => {
    const links = (g.links ?? (g.href ? [{href:g.href,label:g.label}] : []))
      .filter(l => !l.href.includes('signout') && matchesTask(route.query, g.label, l.label, taskWords(l.href, context.issueTickets)));
    if (!links.length) return '';
    const image = scene(links[0].href) ?? 'temple-feature';
    const action = guide ? '<button type="button" class="desk-guide" data-open-guide="'+e(g.id)+'">Show steps →</button>' :
      links.map(l => '<a href="'+e(l.href)+'">'+e(l.label === g.label ? 'Open '+g.label : l.label)+' →</a>').join('');
    return '<article><img loading="lazy" alt="" src="/staff/art/'+e(image)+'"><h2>'+e(g.label)+'</h2>'+action+'</article>';
  }).join('');
  return '<section class="desk-directory"><p class="eyebrow">'+e(context.place)+' · '+e(context.role)+'</p><h1 id="page-title">'+title+'</h1><p>'+
    (guide ? 'Choose a service to see where to start, who is responsible and how to check the result.' : 'Find a task by name or choose a service below. These actions belong to your current assignment.')+
    '</p><form method="get" role="search" action="/'+context.workspace+'"><input type="hidden" name="desk" value="'+route.desk+'">'+
    (route.selected ? '<input type="hidden" name="manage" value="'+e(route.selected)+'">' : '')+
    '<input type="search" name="q" value="'+e(route.query)+'" aria-label="Search '+title+'" placeholder="Find a task or service"><button>Search</button>'+
    (route.query ? '<a href="'+e(route.pages.find(p=>p.active)!.href)+'">Clear search</a>' : '')+
    '</form><div class="desk-grid">'+(tiles || '<p>No matching services. Try a shorter phrase or <a href="/staff/sign-in?manage">check your assignment</a>.</p>')+ '</div>' + (!guide && !route.selected ? '<section data-other-tasks hidden></section>' : '') + '</section>';
}
