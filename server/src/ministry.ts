import type { TempleSummary } from './oversight.ts';
import { readFile } from 'node:fs/promises';
import { drawer, escapeHtml } from './drawer.ts';

const modules = [
  { id: 'registry', title: 'Temple registry', description: 'Review institutions and registry changes.', permission: /^(registry\.|oversight\.jurisdiction\.read$)/ },
  { id: 'inspections', title: 'Inspections', description: 'Review assigned inspections and follow-up.', permission: /^(inspection\.|government\.case\.review$)/ },
  { id: 'finance', title: 'Finance oversight', description: 'Review authorized finance evidence.', permission: /^finance\./ },
  { id: 'governance', title: 'Governance cases', description: 'Review assigned cases and decisions.', permission: /^(government\.case\.|governance\.case\.)/ },
  { id: 'performance', title: 'Service performance', description: 'See service indicators for your scope.', permission: /^oversight\./ },
  { id: 'audit', title: 'Reports & audit', description: 'Review authorized audit evidence.', permission: /^audit\./ },
  { id: 'catalogue', title: 'Darshan & seva catalogue', description: 'Publish statewide definitions or review temple offerings.', permission: /^catalogue\./ },
];
const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export async function ministryImage(id: string) {
  if (id !== 'hero' && !modules.some(module => module.id === id)) return null;
  // The catalogue card reuses the approved registry illustration until a dedicated one is supplied.
  const file = id === 'catalogue' ? 'registry' : id;
  return Buffer.from(await readFile(new URL('../assets/ministry/' + file + '.jpg.b64', import.meta.url), 'utf8'), 'base64');
}

type MinistryAssignment = { role: string; institution: string; jurisdiction?: string; permissions: string[] };

export function ministryPage(assignment: MinistryAssignment, selectedId: string | null, districts: boolean, temples: TempleSummary[] = [], templeId: string | null = null, detail: string | null = null, moduleOverride?: string) {
  const allowed = modules.filter(module => assignment.permissions.some(permission => module.permission.test(permission)));
  const selected = allowed.find(module => module.id === selectedId);
  if (selectedId && !selected) return null;
  const temple = temples.find(item => item.id === templeId);
  if (templeId && (!districts || !temple)) return null;
  if (detail && (!temple || !['inspection', 'exceptions'].includes(detail))) return null;
  const jurisdictionRaw = assignment.jurisdiction ?? assignment.institution;
  const jurisdiction = escape(jurisdictionRaw);
  const title = districts ? 'District oversight' : 'Ministry oversight';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Pray</title><link rel="stylesheet" href="/staff/drawer.css"><script type="module" src="/staff/drawer.js"></script>
  <style>
  :root{color:#151515;background:#fdfdfd;font:16px Georgia,serif}*{box-sizing:border-box}
  body{margin:0}a{color:inherit}header{height:56px;border-bottom:1px solid #bbb;display:flex;align-items:center;gap:24px;padding:0 clamp(18px,3vw,44px)}header a{text-decoration:none}header .active{border-bottom:3px solid #f4c700;padding-block:15px}
  .brand{font-size:30px;font-weight:bold;margin-right:12px}.mark{display:inline-block;width:23px;height:13px;background:linear-gradient(#ffd900 50%,#db1624 50%);margin-left:6px}
  main{max-width:1440px;margin:auto;padding:0 clamp(18px,3vw,44px) 32px}.hero{position:relative;isolation:isolate;display:grid;align-content:center;min-height:235px;border-bottom:1px solid #bcbcbc}
  .hero img{position:absolute;right:0;top:0;width:64%;height:100%;object-fit:cover;z-index:-1;mask-image:linear-gradient(90deg,transparent,#000 42%)}h1,h2,h3,p{margin:0}
  h1{font-size:clamp(32px,4vw,58px);margin:5px 0}h2{font-size:25px;margin-bottom:10px}.note{color:#565656}.scope{margin-top:15px}
  .queues{display:grid;grid-template-columns:1fr 1fr;gap:28px;margin:18px 0}.queues p{padding:8px 0;border-bottom:1px solid #ddd}
  .cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:13px}.card{display:block;border:1px solid #ccc;border-radius:10px;padding:7px;text-decoration:none;background:white}
  .card img{width:100%;height:clamp(88px,12vw,154px);object-fit:cover;border-radius:5px}.card h3{font-size:20px;margin:4px 3px}.card p{margin:0 3px 4px;color:#555}
  a:focus-visible{outline:3px solid #886600;outline-offset:3px}.district{margin-top:18px}
  table{width:100%;border-collapse:collapse;margin-bottom:16px;text-align:left}th,td{border-bottom:1px solid #ddd;padding:9px 6px}
  @media(max-width:640px){header{gap:14px}.brand{font-size:24px}.queues{grid-template-columns:1fr;gap:14px}.cards{grid-template-columns:repeat(2,minmax(0,1fr))}.hero img{opacity:.38}.hero{min-height:190px}}
  </style></head><body>
  <header${temple || selected ? ' inert' : ''}><a class="brand" href="/ministry">pray<span class="mark" aria-hidden="true"></span></a>
  <a class="${districts ? '' : 'active'}" href="/ministry">Overview</a><a class="${districts ? 'active' : ''}" href="/ministry?view=districts">Districts</a>
  <a href="/ministry#modules">Modules</a><a href="/staff/sign-in?manage">My assignment</a></header>
  <main${temple || selected ? ' inert' : ''}><section class="hero"><img src="/ministry/art/hero" alt=""><p>Karnataka · HRI&amp;CE</p><h1>${title}</h1>
  <p class="note">Staging preview</p><p class="scope"><strong>Assigned scope:</strong> ${jurisdiction}</p></section>
  ${districts ? `<section class="district"><h2>Temples in scope</h2>${temples.length ? `<table><thead><tr><th scope="col">Temple</th><th scope="col">Inspection</th><th scope="col">Exceptions</th></tr></thead><tbody>${temples.map(item =>
    `<tr><td><a data-opens-drawer href="/ministry?view=districts&amp;temple=${encodeURIComponent(item.id)}">${escape(item.name)}</a></td><td>${escape(item.inspection)}</td><td>${escape(String(item.exceptions))}</td></tr>`).join('')}</tbody></table>` : '<p class="note">No temples are available in this assignment.</p>'}</section>` :
    '<div class="queues"><section><h2>Needs attention</h2><p class="note">No review feed is connected.</p></section><section><h2>Upcoming reviews</h2><p class="note">No review schedule is connected.</p></section></div>'}
  <section id="modules"><h2>Oversight modules</h2>
  <div class="cards">${allowed.map(module => `<a class="card" data-opens-drawer href="/ministry?${districts ? 'view=districts&amp;' : ''}module=${module.id}"><img src="/ministry/art/${module.id}" alt=""><h3>${escape(module.title)}</h3><p>${escape(module.description)}</p></a>`).join('')}</div></section></main>
  ${temple ? templeDrawer(temple, detail, jurisdictionRaw) : selected ? moduleOverride ?? moduleDrawer(selected, districts, jurisdictionRaw) : ''}
  </body></html>`;
}

function moduleDrawer(module: { id: string; title: string }, districts: boolean, scope: string) {
  return drawer({ id: 'detail-title', title: module.title, subtitle: scope, close: districts ? '/ministry?view=districts' : '/ministry',
    body: `<img src="/ministry/art/${module.id}" alt=""><p class="note">Records will appear here when connected.</p>` });
}
function templeDrawer(temple: TempleSummary, detail: string | null, scope: string) {
  const base = '/ministry?view=districts';
  const own = base + '&temple=' + encodeURIComponent(temple.id);
  if (detail) {
    const text = detail === 'inspection' ? 'Inspection status: ' + temple.inspection : 'Open exceptions: ' + temple.exceptions;
    return drawer({ id: 'temple-detail-title', title: detail === 'inspection' ? 'Inspection' : 'Exceptions', subtitle: temple.name, close: base, back: own,
      body: `<p>${escapeHtml(text)}</p><p class="note">Inspection and exception records appear here when the registry feed is connected.</p>` });
  }
  return drawer({ id: 'temple-title', title: temple.name, subtitle: temple.jurisdiction, close: base,
    body: `<ul class="links"><li><a data-drawer-link href="${escapeHtml(own + '&detail=inspection')}">Inspection status: ${escapeHtml(temple.inspection)} ›</a></li>` +
      `<li><a data-drawer-link href="${escapeHtml(own + '&detail=exceptions')}">Open exceptions: ${escapeHtml(String(temple.exceptions))} ›</a></li></ul>` });
}
