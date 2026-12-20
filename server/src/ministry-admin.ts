import { escapeHtml as e } from './drawer.ts';
import { icon, table } from './layout.ts';
import type { NavGroup } from './layout.ts';
import type { MinistryAssignment } from './ministry.ts';
import { districtName } from './district-name.ts';

export type AdminTemple = { id: string; name: string; jurisdiction: string; registryCode?: string; temple_id?: string; status?: string; ticketing?: {state:string} };
export type AdminTask = { id: string; label: string; icon: string };
export const adminUrl = (id: string, task = '') => '/ministry?manage=' + encodeURIComponent(id) + (task ? '&task=' + encodeURIComponent(task) : '');

// A scoped page has only links into services available to the active assignment.
// Rules and statewide publishing always stay in global administration.
export function templeTasks(a: MinistryAssignment, nav: NavGroup[], modules: boolean) {
  const has = (p: string) => a.permissions.includes(p);
  const registry = has('registry.propose') || has('registry.approve');
  const oversight = has('oversight.state.read') || has('oversight.jurisdiction.read');
  const finance = has('finance.oversight.read');
  const list: AdminTask[] = [];
  const add = (id: string, label: string, icon: string) => list.push({id,label,icon});
  if (nav.some(g=>g.id==='registry')) add('registry','Temple profile and ticketing','registry');
  if (registry && modules) add('modules','Module activation and requests','modules');
  for(const g of nav) {
    if (g.id==='catalogue' && has('catalogue.offering.review')) add(g.id,'Review local offerings',g.icon);
    if (g.id==='governance' && !registry) {
      add(g.id,'Governance and cases',g.icon);
      if(has('government.case.draft')) {
        add('case','Draft a case',g.icon);
        add('order','Record a court order',g.icon);
      }
      if(has('inspection.record')) add('inspection','Record an inspection','inspections');
    }
    if (['funds','hospitality'].includes(g.id) && (registry || oversight || finance)) add(g.id,g.label,g.icon);
    if (['stores','estate','heritage'].includes(g.id) && (oversight || finance)) add(g.id,g.label,g.icon);
    if (oversight && ['assets','rituals','institutions','tenders','amenities','sanitation','festivals'].includes(g.id)) add(g.id,g.label,g.icon);
    if (g.id==='grievances' && (oversight || registry)) add(g.id,g.label,g.icon);
    if (g.id==='oversight' && oversight) add('flags','Red flags and follow-up',g.icon);
  }
  return list;
}

export function administration(a: MinistryAssignment, places: AdminTemple[], tasks: AdminTask[], selected?: AdminTemple, current?: AdminTask, pending?: number, directoryView = false) {
  const sorted = [...places].sort((x,y)=>x.name.localeCompare(y.name) || x.id.localeCompare(y.id));
  const label = (t: AdminTemple) => [t.name,districtName(t.jurisdiction),t.temple_id || t.registryCode || t.id].join(' · ');
  const scope = a.jurisdiction ? 'District · '+districtName(a.jurisdiction) : 'All districts in your assignment';
  const restricted = a.permissions.includes('catalogue.offering.review');
  const picker = sorted.length ? '<form method="get" action="/ministry" class="admin-picker">' +
    '<label>Choose a temple<select name="manage" required><option value="">Select a temple</option>' +
    sorted.map(t=>'<option value="'+e(t.id)+'"'+(t===selected?' selected':'')+'>'+e(label(t))+'</option>').join('') +
    '</select></label><button type="submit">'+(selected?'Switch temple':'Open temple')+'</button></form>' :
    '<p>'+(restricted?'No temple offerings are waiting for review.':'No temples are available for this assignment. Check My assignment or contact your Ministry supervisor.')+'</p>';
  if (!selected) {
    const directory = sorted.length ? '<details class="admin-directory"><summary>Browse all temples in scope ('+sorted.length+')</summary>'+
      table({ caption:'Temple administration', head:['Temple','District','Identifier',...(pending===undefined?[]:['Registry status','E-ticketing']),''],
        rows:sorted.map(t=>[e(t.name),e(districtName(t.jurisdiction)),e(t.temple_id || t.registryCode || t.id),
          ...(pending===undefined?[]:[e(t.status || '—'),e((t.ticketing?.state || '—').replaceAll('_',' '))]),
          '<a href="'+e(adminUrl(t.id))+'" aria-label="Manage '+e(t.name)+'">Open temple →</a>']), empty:'No temples in scope.' })+'</details>' : '';
    return '<section class="ministry-scope" id="administration" aria-label="Global administration"><div class="admin-summary"><div>' +
      '<h2>Global administration</h2><p>'+e(scope)+'</p><strong>'+sorted.length+' '+(sorted.length===1?'temple':'temples')+
      (pending===undefined?'':' · '+pending+' pending registry changes')+'</strong></div>'+picker+'</div>' +
      '<p>Use the overview for work across temples. Choose one temple to review its records or take action.</p>'+directory+'</section>';
  }
  const url = adminUrl(selected.id);
  return '<section class="ministry-scope" id="administration" aria-label="Temple administration">' +
    '<nav aria-label="Administration path"><a href="/ministry">All temples</a> › <a href="'+e(url)+'">'+e(selected.name)+'</a>' +
    (current?' › '+e(current.label):'')+'</nav><div class="admin-summary"><div><h1>'+e(selected.name)+'</h1><p>' +
    e([districtName(selected.jurisdiction),selected.temple_id || selected.registryCode,selected.status].filter(Boolean).join(' · '))+'</p></div>'+picker+'</div>' +
    (current?'<a href="'+e(url)+'">← All actions for this temple</a>':'<p>Choose an action below. Use All temples to return to global administration.</p>')+'</section>' +
    (current || directoryView?'':'<nav class="ministry-directory admin-tasks" aria-label="Actions for this temple">'+tasks.map(task=>
      '<a href="'+e(adminUrl(selected.id,task.id))+'">'+icon(task.icon,20)+'<span>'+e(task.label)+'</span></a>').join('')+'</nav>');
}

export function templeNavigation(id: string, tasks: AdminTask[], nav: NavGroup[]): NavGroup[] {
  const parent: Record<string, string> = {
    case: 'governance', order: 'governance', inspection: 'governance', modules: 'registry', flags: 'oversight',
  };
  const groups: NavGroup[] = [{id:'overview',label:'All temples',icon:'overview',href:'/ministry',exact:true}];
  for (const group of nav) {
    const links = tasks.filter(t => (parent[t.id] ?? t.id) === group.id)
      .map(t => ({ label:t.label, href:adminUrl(id,t.id) }));
    if (links.length) groups.push({id:group.id, label:group.label, icon:group.icon, links});
  }
  return groups;
}
